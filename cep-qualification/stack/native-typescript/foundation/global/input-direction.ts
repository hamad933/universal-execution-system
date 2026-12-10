import {NO_PLATFORM_INPUT_DIRECTION_BRIDGE,PLATFORM_INPUT_DIRECTION_BRIDGE_CONTRACT} from '../contracts/platform-input-direction-bridge.js';
import type {PlatformInputDirectionBridge} from '../contracts/platform-input-direction-bridge.js';
import {renderedInlineText} from './rendered-text.js';

export const INPUT_DIRECTION_RESOLVER_CONTRACT = Object.freeze({
  id:'InputDirectionResolver',version:'1.0.1',compatibility:'SEMVER',owner:'Global Input Direction',policyRevision:'input-direction-w4c-r2'
});

export const INPUT_DIRECTION_POLICY = Object.freeze({
  revision:'input-direction-w4c-policy-r2',
  fallbackDirection:'rtl',
  admittedDirections:Object.freeze(['rtl','ltr']),
  autoToken:'auto',
  semanticDomainLanguageInference:'FORBIDDEN',
  bridgeContractId:PLATFORM_INPUT_DIRECTION_BRIDGE_CONTRACT.id
});

const admitted=(value,policy)=>policy.admittedDirections.includes(String(value||'').toLowerCase());
const normalized=(value,policy)=>admitted(value,policy)?String(value).toLowerCase():null;
export function firstStrongTextDirection(content,format='text'){
  const source=String(content??''),scan=text=>{for(const character of text){if(character==='\u200f')return 'rtl';if(character==='\u200e')return 'ltr';if(!/\p{L}/u.test(character))continue;return /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u.test(character)?'rtl':'ltr';}return null;};
  if(format!=='html')return scan(source);
  // Direction needs the first strong rendered character, not a DOM containing
  // every byte of a huge paragraph. Grow losslessly if the prefix is neutral.
  for(let end=Math.min(256,source.length);;end=Math.min(source.length,Math.max(end+1,end*2))){
    let prefix=source.slice(0,end);
    // An incomplete entity can look Latin before its final ';' turns it into
    // an Arabic character or direction mark. Wait for the complete token.
    if(end<source.length){const open=prefix.lastIndexOf('<');if(open>prefix.lastIndexOf('>')&&/^<\/?[a-z!]/i.test(prefix.slice(open)))prefix=prefix.slice(0,open);const amp=prefix.lastIndexOf('&');if(amp>=0&&/^&[^\s<&;]*$/.test(prefix.slice(amp)))prefix=prefix.slice(0,amp);}
    const direction=scan(renderedInlineText(prefix));if(direction||end===source.length)return direction;
  }
}
const languageDirection=language=>/^(ar|he|fa|ur|ps|dv|syr|ug)(-|_|$)/i.test(String(language||''))?'rtl':/^[a-z]{2,3}(-|_|$)/i.test(String(language||''))?'ltr':null;

export class InputDirectionResolver {
  owner: string;
  contract: typeof INPUT_DIRECTION_RESOLVER_CONTRACT;
  policy: typeof INPUT_DIRECTION_POLICY;
  bridge: Pick<PlatformInputDirectionBridge,'read'|'capability'>;
  private _cachedBridgeEpoch = 0;
  private _cachedBridgeRead: any = null;
  private _cachedBridgeContext = '';

  constructor({bridge=NO_PLATFORM_INPUT_DIRECTION_BRIDGE,policy=INPUT_DIRECTION_POLICY}:{bridge?:Pick<PlatformInputDirectionBridge,'read'|'capability'>;policy?:typeof INPUT_DIRECTION_POLICY}={}){
    this.owner='InputDirectionResolver';this.contract=INPUT_DIRECTION_RESOLVER_CONTRACT;this.policy=policy;this.bridge=bridge||NO_PLATFORM_INPUT_DIRECTION_BRIDGE;
  }
  descriptor(){return {owner:this.owner,contract:this.contract,policy:this.policy,bridge:this.bridge.capability?.()||{available:false,code:'PLATFORM_DIRECTION_BRIDGE_INVALID'},semanticDomainLanguageInference:false};}
  resolve({persistedDirection=null,authoredLanguage=null,documentLanguage=null,fallbackDirection=null,content='',contentFormat='text',surface='structured',blockId=null}={}){
    const persisted=normalized(persistedDirection,this.policy);
    const explicitFallback=normalized(fallbackDirection,this.policy);
    const policyFallback=normalized(this.policy.fallbackDirection,this.policy)||'ltr';
    const fallback=languageDirection(documentLanguage)||explicitFallback||policyFallback;
    const empty=String(content??'').length===0;
    if(persisted)return {direction:persisted,source:'PERSISTED_EXPLICIT_DIRECTION',persistedWon:true,fallbackUsed:false,bridgeUsed:false,bridgeCapability:this.bridge.capability?.()||{available:false,code:'PLATFORM_DIRECTION_BRIDGE_INVALID'},semanticInference:false,contentInspectedForLanguage:false,empty,surface,blockId,owner:this.owner,policyRevision:this.policy.revision};
    const authored=languageDirection(authoredLanguage||documentLanguage),strong=authored?null:firstStrongTextDirection(content,contentFormat);
    if(authored||strong)return {direction:authored||strong,source:authored?'AUTHORED_LANGUAGE':'CONTENT_FIRST_STRONG',persistedWon:false,fallbackUsed:false,bridgeUsed:false,bridgeCapability:this.bridge.capability?.()||{available:false},semanticInference:false,contentInspectedForLanguage:!authored,empty,surface,blockId,owner:this.owner,policyRevision:this.policy.revision};
    const bridgeRead=this.bridge.read?.({surface,blockId,empty,contentLength:String(content??'').length})||{available:false,recognized:false,code:'PLATFORM_DIRECTION_BRIDGE_INVALID',hint:null};
    if(bridgeRead.available&&bridgeRead.recognized&&normalized(bridgeRead.hint,this.policy))return {direction:normalized(bridgeRead.hint,this.policy),source:'PLATFORM_OS_KEYBOARD_HINT',persistedWon:false,fallbackUsed:false,bridgeUsed:true,bridgeCapability:bridgeRead,semanticInference:false,contentInspectedForLanguage:false,empty,surface,blockId,owner:this.owner,policyRevision:this.policy.revision};
    return {direction:fallback,source:explicitFallback?'EXPLICIT_FALLBACK':'POLICY_FALLBACK',persistedWon:false,fallbackUsed:true,bridgeUsed:false,bridgeCapability:bridgeRead,semanticInference:false,contentInspectedForLanguage:false,empty,surface,blockId,owner:this.owner,policyRevision:this.policy.revision};
  }
  initializeEmptyStructuredBlock(block,{fallbackDirection=null}={}){
    const next=structuredClone(block||{}),content=next.html??next.title??'';
    const resolution=this.resolve({persistedDirection:next.dir,fallbackDirection,content,surface:'structured',blockId:next.id||null});
    // Resolved defaults remain presentation hints; only an explicit user choice persists direction.
    return {block:next,resolution};
  }
  initializeEmptyNoteContent(noteContent,{fallbackDirection=null}={}){
    const next=structuredClone(noteContent||{}),content=next.html??next.text??'';
    const resolution=this.resolve({persistedDirection:next.dir,fallbackDirection,content,surface:'note-content',blockId:next.id||null});
    // Resolved defaults remain presentation hints; only an explicit user choice persists direction.
    return {content:next,resolution};
  }
}
