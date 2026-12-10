import {hasActiveStructuredHTML} from './sanitization-policy.js';
import {losslessJson,stringifyDeepJson} from './json-text.js';
import {hasStructuredNativeCustody,readBoundClipboardWire,recoverClipboardFallback} from '../global/clipboard-custody.js';
import {reseedStructuredBlocks,tableIdentities,validTableCellStyle,projectSelectedTable} from './table.js';
import {planStructuredClipboardInsertion,collectStructuredCutRoots} from './clipboard-placement.js';
import {clearCellClipboard,pasteCellClipboard,moveCellClipboard,cellClipboardTable,rebaseCellCutBefore} from './cell-clipboard.js';
import type {StructuredDocument,StructuredTreeKernel,StructuredMutationKernel,StructuredTransactionHistoryRecoveryOwner,StructuredCommandAvailabilityOwner,StructuredDocumentDomainAdapter} from '../structured.js';
import type {StructuredSelectionKernel} from './selection-kernel.js';
import type {StructuredRichContentOwner} from './rich-content.js';
import {CLIPBOARD_TRUST_CONTRACT,CLIPBOARD_TRUST_POLICY,compatibleStructuredMoveDomains} from './clipboard-contract.js';

interface ClipboardMutationContext {
  mode?:string;
  current?:()=>boolean;
  reuseSettledMove?:boolean;
  portableMove?:boolean;
  allocateId?:(context:{sourceId:string;created:string[];attempt:number})=>string;
  inlinePlacement?:{blockId:string;prefix:string;suffix:string};
}

export const CEP_STRUCTURED_CLIPBOARD_MIME='application/x-cep-structured+json';

/** Browser ClipboardItem web custom types and native event MIME are both valid ingress. */
export function readStructuredClipboardPortable(data){return readStructuredClipboardWire(data).portable;}
function readStructuredClipboardWire(data){
  let portable=null,wire=null;
  if(!data)return {portable,wire};
  for(const type of [CEP_STRUCTURED_CLIPBOARD_MIME,'web '+CEP_STRUCTURED_CLIPBOARD_MIME]){
    let parsed,raw;
    try{raw=data.getData(type);if(!raw||raw===wire)continue;parsed=JSON.parse(raw);}catch{continue;/* Preserve the admitted malformed-representation fallback. */}
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))continue;
    if(portable&&stringifyDeepJson(portable,{canonical:true})!==stringifyDeepJson(parsed,{canonical:true}))throw Error('STRUCTURED_CLIPBOARD_NATIVE_FORMAT_CONFLICT');
    portable=parsed;wire=raw;
  }
  return {portable,wire};
}

// MIME representations are alternatives of one ClipboardItem, not a
// license to construct a new fragment out of unrelated clipboard items.
export const STRUCTURED_CLIPBOARD_TEXT_FORMATS=['text/plain','text/html',CEP_STRUCTURED_CLIPBOARD_MIME,'web '+CEP_STRUCTURED_CLIPBOARD_MIME,'text/markdown','web text/markdown','text/csv','text/tab-separated-values'];
export async function readCoherentStructuredClipboardItem(items){
  const matching=items.filter(item=>STRUCTURED_CLIPBOARD_TEXT_FORMATS.some(type=>item.types.includes(type)));
  if(matching.length>1)throw Error('STRUCTURED_CLIPBOARD_MULTIPLE_ITEMS_AMBIGUOUS');
  const item=matching[0],data=new DataTransfer();
  if(item){
    const formats=STRUCTURED_CLIPBOARD_TEXT_FORMATS.filter(type=>item.types.includes(type));
    const parts=await Promise.all(formats.map(type=>item.getType(type).then(blob=>blob.text())));
    formats.forEach((type,index)=>data.setData(type,parts[index]));
  }
  return {data,item};
}
const structuredClipboardTokenValid=token=>typeof token==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(token);

/** The real Chrome paste event may omit ClipboardItem's web custom MIME.
 * Recover only the exact marked clipboard operation, never trust HTML as data. */
export async function recoverStructuredClipboardPortable(html,doc){
  const template=doc.createElement('template');template.innerHTML=html;
  const markers=[...template.content.querySelectorAll('[data-cep-structured-move],[data-cep-structured-copy]')],marker=markers[0];
  const move=marker?.hasAttribute('data-cep-structured-move'),copy=marker?.hasAttribute('data-cep-structured-copy'),field=move?'moveToken':'copyToken';
  const code=move?'STRUCTURED_MOVE_NATIVE_FORMAT_REQUIRED':'STRUCTURED_COPY_NATIVE_FORMAT_REQUIRED',token=marker?.getAttribute(move?'data-cep-structured-move':'data-cep-structured-copy');
  const clipboard=doc.defaultView?.navigator.clipboard;
  if(markers.length!==1||move===copy||!structuredClipboardTokenValid(token)||typeof clipboard?.read!=='function')throw Error(code);
  let data:DataTransfer;
  for(let attempt=0;;attempt++){
    try{({data}=await readCoherentStructuredClipboardItem(await clipboard.read()));break;}
    catch(error){
      // Windows can replace the item while stripping browser attribution.
      // This route still requires the original event's exact move/copy token.
      if(attempt>=2||error?.name!=='DataError')throw error;
    }
  }
  let intent=inspectStructuredClipboardIntent(data,doc);
  if(!intent.portable&&(move?intent.markedMove:intent.markedCopy)){
    const wire=await recoverClipboardFallback(data.getData('text/html'),data.getData('text/plain'),doc,CEP_STRUCTURED_CLIPBOARD_MIME,token);
    if(wire){
      // The system item must still carry the exact same marker when the
      // asynchronous origin-local lookup completes.
      const current=await readCoherentStructuredClipboardItem(await clipboard.read());
      const currentHtml=current.data.getData('text/html');
      if(currentHtml!==data.getData('text/html')||current.data.getData('text/plain')!==data.getData('text/plain'))throw Error('STRUCTURED_CLIPBOARD_CUSTODY_CHANGED');
      current.data.setData('web '+CEP_STRUCTURED_CLIPBOARD_MIME,wire);
      intent=inspectStructuredClipboardIntent(current.data,doc);
    }
  }
  const portable=intent.portable;
  if(!portable)throw Error(code);
  if(portable.source?.[field]!==token||move&&!intent.nativeMove||copy&&!intent.nativeCopy)throw Error(move?'STRUCTURED_MOVE_CLIPBOARD_CHANGED':'STRUCTURED_COPY_CLIPBOARD_CHANGED');
  return portable;
}
export const recoverStructuredMovePortable=recoverStructuredClipboardPortable;

// A visible HTML marker is a witness, never an authorization. Check it even
// when native custom MIME is already available; do not accept contradictory
// clipboard formats or mistake literal marker text for a real element.
const admittedClipboardIntents=new WeakMap();
export function retainStructuredClipboardIntent(data,doc){
  const intent=inspectStructuredClipboardIntent(data,doc);
  if(intent.portable)admittedClipboardIntents.set(data,intent);
  return intent;
}
export function inspectStructuredClipboardIntent(data,doc){
  const admitted=admittedClipboardIntents.get(data);
  if(admitted)return admitted;
  const html=data?.getData('text/html')||'',{portable:native,wire:nativeWire}=readStructuredClipboardWire(data);
  let marker=null,template=null;
  if(/data-cep-structured-(?:move|copy)\b/i.test(html)||html.includes('data-cep-clipboard-custody')){
    template=doc.createElement('template');template.innerHTML=html;
    const markers=[...template.content.querySelectorAll('[data-cep-structured-move],[data-cep-structured-copy]')];
    if(markers.length>1||markers[0]?.hasAttribute('data-cep-structured-move')&&markers[0]?.hasAttribute('data-cep-structured-copy'))throw Error('STRUCTURED_CLIPBOARD_MARKER_AMBIGUOUS');
    if(markers.length){const move=markers[0].hasAttribute('data-cep-structured-move');marker={move,token:markers[0].getAttribute(move?'data-cep-structured-move':'data-cep-structured-copy')};}
  }
  const valid=structuredClipboardTokenValid;
  const boundWire=readBoundClipboardWire(html,doc,CEP_STRUCTURED_CLIPBOARD_MIME,valid(marker?.token)?marker.token:null,template?.content);
  // The exact same immutable native wire needs neither another parse nor two
  // canonical serializations. Differing encodings still undergo the original
  // full semantic conflict check.
  const bound=boundWire?(native&&boundWire===nativeWire?native:JSON.parse(boundWire)):null;
  if(native&&bound&&native!==bound&&stringifyDeepJson(native,{canonical:true})!==stringifyDeepJson(bound,{canonical:true}))throw Error('STRUCTURED_CLIPBOARD_NATIVE_FORMAT_CONFLICT');
  const portable=native||bound,source=portable?.source||{};
  const nativeMove=Object.hasOwn(source,'moveToken'),nativeCopy=Object.hasOwn(source,'copyToken');
  if(nativeMove&&nativeCopy)throw Error('STRUCTURED_CLIPBOARD_MARKER_AMBIGUOUS');
  if(nativeMove&&(!valid(source.moveToken)||source.blockBoundary!==true))throw Error('INVALID_PORTABLE_MOVE');
  if(nativeCopy&&!valid(source.copyToken))throw Error('INVALID_PORTABLE_COPY');
  if(marker&&!valid(marker.token))throw Error('STRUCTURED_CLIPBOARD_MARKER_INVALID');
  if(marker&&portable&&(marker.move?source.moveToken:source.copyToken)!==marker.token)throw Error('STRUCTURED_CLIPBOARD_MARKER_MISMATCH');
  return {portable,markedMove:marker?.move===true,markedCopy:marker?.move===false,nativeMove,nativeCopy};
}

const clone=value=>{
  try{return structuredClone(value);}
  catch(error){if(!(error instanceof RangeError))throw error;return JSON.parse(losslessJson(value));}
};
const HTML_FIELDS=new Set(['html','titleHtml','contentHtml']);
const DANGEROUS_URL=/^\s*(?:javascript|vbscript)\s*:|^\s*data\s*:\s*text\/html/i;
const URL_FIELDS=new Set(['href','src','url']);

function clipboardError(code,reason=code){return Object.assign(new Error(code),{code,reason});}
type ClipboardPath={parent:ClipboardPath|null;segment:string};
const rootPath:ClipboardPath={parent:null,segment:'payload'};
const clipboardIssue=(code:string,path:ClipboardPath,reason:string)=>{
  const segments:string[]=[];
  for(let current:ClipboardPath|null=path;current;current=current.parent)segments.push(current.segment);
  return {code,path:segments.reverse().join(''),reason};
};
const childPath=(parent:ClipboardPath,key:string,array:boolean)=>({parent,segment:array?'['+key+']':'.'+key});
function plainDataIssue(value:any){
  const active=new Set<object>(),pending=[{value,path:rootPath,exit:false}];
  while(pending.length){
    const frame=pending.pop()!,{value,path}=frame;
    if(frame.exit){active.delete(value);continue;}
    if(value===null||['string','number','boolean'].includes(typeof value))continue;
    if(value===undefined)return clipboardIssue('NON_CANONICAL_CLIPBOARD_VALUE',path,'Undefined clipboard values are not canonical');
    if(typeof value!=='object')return clipboardIssue('NON_CANONICAL_CLIPBOARD_VALUE',path,'Clipboard payload must contain plain data only');
    if(typeof value.nodeType==='number'&&typeof value.nodeName==='string')return clipboardIssue('DOM_NODE_FORBIDDEN',path,'DOM-like nodes cannot be canonical clipboard identity');
    if(active.has(value))return clipboardIssue('CYCLIC_CLIPBOARD_PAYLOAD',path,'Clipboard payload cannot be cyclic');
    const array=Array.isArray(value),prototype=Object.getPrototypeOf(value);
    if(!array&&prototype!==Object.prototype&&prototype!==null)return clipboardIssue('NON_CANONICAL_CLIPBOARD_OBJECT',path,'Clipboard payload must contain plain objects only');
    active.add(value);pending.push({...frame,exit:true});
    const keys=array?Array.from({length:value.length},(_,index)=>String(index)):Object.keys(value);
    for(let index=keys.length-1;index>=0;index--){
      const key=keys[index];pending.push({value:value[key],path:childPath(path,key,array),exit:false});
    }
  }
  return null;
}
function inspectTrust(value:any){
  const issue=(path:ClipboardPath,reason:string)=>clipboardIssue('UNSAFE_CLIPBOARD_CONTENT',path,reason);
  const pending=[{value,path:rootPath,key:null as string|null,depth:null as number|null,nextDepth:0 as number|null,address:false}];
  while(pending.length){
    const frame=pending.pop()!,{value,path,key}=frame;
    if(key!==null){
      if(/^on[a-z0-9_-]+$/i.test(key))return issue(path,'Event-handler fields are not trusted clipboard content');
      const typedStyle=key==='style'&&frame.address&&validTableCellStyle(value);
      if(key.toLowerCase()==='srcdoc'||key.toLowerCase()==='style'&&!typedStyle)return issue(path,'Active HTML fields are not trusted clipboard content');
      if(typeof value==='string'&&HTML_FIELDS.has(key)&&hasActiveStructuredHTML(value))return issue(path,'Unsafe HTML crossed the Structured clipboard trust boundary');
      if(typeof value==='string'&&URL_FIELDS.has(key.toLowerCase())&&DANGEROUS_URL.test(value))return issue(path,'Unsafe URL crossed the Structured clipboard trust boundary');
    }
    if(!value||typeof value!=='object')continue;
    const array=Array.isArray(value),keys=Object.keys(value);
    const isCell=frame.depth!==null&&frame.depth>0&&value.type==='table-cell';
    for(let index=keys.length-1;index>=0;index--){
      const key=keys[index];
      pending.push({value:value[key],path:childPath(path,key,array),key:array?null:key,depth:array?frame.nextDepth:null,
        nextDepth:!array&&key==='children'&&frame.depth!==null?frame.depth+1:null,address:array?false:frame.key==='cell'?frame.address:isCell&&key==='cell'});
    }
  }
  return null;
}

// At most one successfully settled native move per application realm. The
// immutable wire is reused from move admission, not cloned or reserialized on
// completion. A reserved/failed move never enters this copy-only cache.
let settledNativeMove=null;
const settledCellReferenceSources=new WeakMap();
function settledMoveWitness(portable,wire,cellReferenceSource=null){
  return {cellReferenceSource,token:portable.source.moveToken,source:losslessJson(portable.source),kind:portable.kind,version:portable.version,wire};
}
function settledMoveCopy(portable,domainKind,context){
  const source=portable?.source,settled=settledNativeMove;
  if(context.reuseSettledMove!==true||!settled||source?.moveToken!==settled.token)return null;
  if(!compatibleStructuredMoveDomains(source.domainKind,domainKind))throw clipboardError('STRUCTURED_MOVE_SCOPE_MISMATCH');
  if(portable.kind!==settled.kind||portable.version!==settled.version||losslessJson(source)!==settled.source||losslessJson(portable.blocks)!==settled.wire)throw clipboardError('STRUCTURED_MOVE_PAYLOAD_MISMATCH');
  const {moveToken,...copySource}=source;
  const copy={...portable,source:copySource};
  if(settled.cellReferenceSource)settledCellReferenceSources.set(copy,settled.cellReferenceSource);
  return copy;
}

export class StructuredClipboardTrustOwner{
  #cellProjections=new WeakMap();
  #preparedCellCut=null;
  #activeCellCuts=new Map();
  #settledCellMoves=new Map();
  #settledBlockMoves=new Map();
  #cellRecoveryBoundary=null;
  bindCellRecoveryBoundary(boundary){if(typeof boundary?.capture!=='function'||typeof boundary?.resume!=='function')throw Error('TABLE_CUT_RECOVERY_PROVIDER_REQUIRED');this.#cellRecoveryBoundary=boundary;}
  prepareCellCut(projection){
    const target=projection?.target,portable=JSON.parse(projection.customData||'null'),state=this.transactionOwner.descriptor(),before=this.transactionOwner.readonlySnapshot();
    if(!target?.tableCellIds?.length||!portable?.source?.cellSelection||!projection.html||projection.customMime!==CEP_STRUCTURED_CLIPBOARD_MIME)throw clipboardError('TABLE_CUT_REQUIRES_PORTABLE_CLIPBOARD');
    const issued=this.#cellProjections.get(projection);
    if(!issued||issued.snapshot!==before||issued.activation!==this.transactionOwner.activeDocumentGeneration||issued.workingRevision!==state.workingRevision||issued.wire!==projection.customData||issued.html!==projection.html||issued.tableId!==target.blockId||issued.cellIds!==losslessJson(target.tableCellIds)||!this._mutationModeGuard({mode:'edit'}).enabled)throw clipboardError('TABLE_CUT_TARGET_CHANGED');
    const token=crypto.randomUUID(),meta={token,domainKind:this.domainKind,tableId:target.blockId,cellIds:[...target.tableCellIds],blankIds:target.tableCellIds.map(()=>crypto.randomUUID())};
    const after=clearCellClipboard(before.blocks,meta),validation=this.treeKernel.validate(after);if(!validation.ok)throw clipboardError(validation.issues[0]?.code||'TABLE_CUT_INVALID');
    const plan={token,meta,documentId:before.id,before,after,wire:losslessJson(portable.blocks),workingRevision:state.workingRevision,baseRevisionId:state.committedRevision,activation:this.transactionOwner.activeDocumentGeneration};
    portable.source={...portable.source,moveToken:token,blockBoundary:true};
    this.#preparedCellCut=plan;
    return {...projection,moveToken:token,customData:losslessJson(portable),html:'<div data-cep-structured-move="'+token+'">'+projection.html+'</div>'};
  }
  abandonCellCut(projection){if(this.#preparedCellCut?.token===projection?.moveToken)this.#preparedCellCut=null;}
  async completeCellCut(projection,receipt,context:ClipboardMutationContext={}){
    const plan=this.#preparedCellCut;
    const current=()=>plan&&this.#preparedCellCut===plan&&plan.token===projection?.moveToken&&this.transactionOwner.activeDocumentGeneration===plan.activation&&this.transactionOwner.descriptor().workingRevision===plan.workingRevision&&this.transactionOwner.readonlySnapshot()===plan.before&&context.current?.()!==false&&this._mutationModeGuard(context).enabled;
    try{
      if(!hasStructuredNativeCustody(projection,receipt)||!receipt.types.includes('text/html'))throw clipboardError('TABLE_NATIVE_CLIPBOARD_UNCONFIRMED');
      if(!current())throw clipboardError('TABLE_CUT_TARGET_CHANGED');
      if(this.#cellRecoveryBoundary){
        const recovery=await this.#cellRecoveryBoundary.capture('before',plan.before,{...plan.meta,wire:plan.wire,baseRevisionId:plan.baseRevisionId,workingRevision:plan.workingRevision});
        if(!recovery?.ok)throw clipboardError(recovery?.code||'TABLE_CUT_RECOVERY_UNCONFIRMED');
        plan.recoveryId=recovery.recoveryId;
      }
      if(!current())throw clipboardError('TABLE_CUT_TARGET_CHANGED');
      const tx=this.transact('table.cellCut',document=>{document.blocks=plan.after},{source:this.owner});
      if(tx?.ok!==true||!tx.changed)throw clipboardError('TABLE_CUT_NOT_COMMITTED');
      plan.workingRevision=this.transactionOwner.descriptor().workingRevision;
      this.#activeCellCuts.set(plan.documentId,plan);this.#preparedCellCut=null;
      return {ok:true,token:plan.token,cellIds:plan.meta.cellIds,recoveryId:plan.recoveryId||null};
    }catch(error){this.abandonCellCut(projection);throw error;}
  }
  async pasteTableCells(portable,target,context:ClipboardMutationContext={}){
    const guard=this._mutationModeGuard(context);if(!guard.enabled)throw clipboardError(guard.code);
    const settled=settledMoveCopy(portable,this.domainKind,context);
    if(settled)portable=settled;
    const policy=this.richContentOwner.sanitizationPolicy,source=portable?.source||{},move=Object.hasOwn(source,'moveToken'),selection=source.cellSelection,state=this.transactionOwner.descriptor(),snapshot=this.transactionOwner.readonlySnapshot(),activation=this.transactionOwner.activeDocumentGeneration;
    const current=()=>this.transactionOwner.activeDocumentGeneration===activation&&this.transactionOwner.readonlySnapshot()===snapshot&&this.transactionOwner.descriptor().workingRevision===state.workingRevision&&context.current?.()!==false&&this._mutationModeGuard(context).enabled;
    if(!current())throw clipboardError('TABLE_PASTE_TARGET_CHANGED');
    if(portable?.kind!==policy.portableKind||portable.version!==policy.portableVersion||portable.blocks?.length!==1||portable.blocks[0].type!=='table'||source.blockBoundary===false)throw clipboardError('TABLE_NATIVE_FRAGMENT_REQUIRED');
    if(selection&&(selection.tableId!==portable.blocks[0].id||!Array.isArray(selection.cellIds)||!selection.cellIds.length))throw clipboardError('TABLE_CELL_SELECTION_INVALID');
    if(move&&context.reuseSettledMove===true&&this.#settledMoveBoundary&&this.#activeCellCuts.get(state.documentId)?.token!==source.moveToken){
      const copy=await this._confirmSettledMoveCopy(portable,'cells',state,current,context);
      if(copy)return this.pasteTableCells(copy,target,{...context,reuseSettledMove:false});
    }
    let result,plan=null,witness=null,rebaseWitness=null;
    if(move){
      const token=source.moveToken;
      if(!selection||!compatibleStructuredMoveDomains(source.domainKind,this.domainKind)||source.documentId===state.documentId&&source.domainKind!==this.domainKind)throw clipboardError('TABLE_MOVE_SCOPE_MISMATCH');
      if(this.#consumedMoves.has(token))throw clipboardError('STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED');
      if(source.documentId!==state.documentId)return this._crossDocumentMove(portable,target,context,'cells',current);
      plan=this.#activeCellCuts.get(state.documentId);
      if(plan?.token!==token){
        if(!this.#cellRecoveryBoundary||plan)throw clipboardError('STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED');
        const recovered=await this.#cellRecoveryBoundary.resume(portable,{current});
        if(!current())throw clipboardError('TABLE_PASTE_TARGET_CHANGED');
        if(!recovered?.ok)throw clipboardError(recovered?.code||'TABLE_CUT_RECOVERY_UNCONFIRMED');
        plan={...recovered,token,documentId:state.documentId,workingRevision:state.workingRevision,activation,wire:losslessJson(portable.blocks)};
      }
      if(plan.rebased||plan.workingRevision!==state.workingRevision||stringifyDeepJson(plan.after,{canonical:true})!==stringifyDeepJson(snapshot.blocks,{canonical:true})){
        const restored=rebaseCellCutBefore(plan.before.blocks,snapshot.blocks,plan.meta);
        if(!restored)throw clipboardError('TABLE_MOVE_SOURCE_CHANGED');
        plan={...plan,before:{...snapshot,blocks:restored},after:snapshot.blocks,rebased:true};
        rebaseWitness=snapshot;
      }
      if(plan.wire!==losslessJson(portable.blocks)||plan.meta.tableId!==selection.tableId||stringifyDeepJson(plan.meta.cellIds,{canonical:true})!==stringifyDeepJson(selection.cellIds,{canonical:true}))throw clipboardError('TABLE_MOVE_PAYLOAD_MISMATCH');
      witness=settledMoveWitness(portable,plan.wire,cellClipboardTable(plan.before.blocks,plan.meta.tableId));
      result=moveCellClipboard(plan.before.blocks,plan.meta,target.tableId,target.cellIds,{gap:target.gap||null});
    }else{
      const converted=this.richContentOwner.canonicalClipboardFromPortable(portable,{documentId:'portable-rich-source',domainKind:this.domainKind}),table=converted.payload.blocks[0];
      const admitted=this.compatibility(converted.payload);if(!admitted.enabled)throw clipboardError(admitted.code,admitted.reason);
      const occupied=this._occupiedIds(snapshot.blocks),allocateId=()=>{let value;do{value=crypto.randomUUID();}while(occupied.has(value));occupied.add(value);return value;};
      const sameTable=source.documentId===snapshot.id&&table.id===target.tableId,referenceSource=sameTable?settledCellReferenceSources.get(portable):null;
      result=pasteCellClipboard(snapshot.blocks,referenceSource||table,selection?.cellIds||table.children.map(cell=>cell.id),target.tableId,target.cellIds,{allocateId,gap:target.gap||null,sameTable,localReferenceSource:!!referenceSource,referenceScope:{source,target:{documentId:snapshot.id,domainKind:this.domainKind}},origin:referenceSource?{rowOffset:0,columnOffset:0}:{rowOffset:selection?.rowOffset??0,columnOffset:selection?.columnOffset??0}});
    }
    const validation=this.treeKernel.validate(result.blocks);if(!validation.ok)throw clipboardError(validation.issues[0]?.code||'TABLE_PASTE_INVALID');
    if(move&&this.#cellRecoveryBoundary){
      const recovery=await this.#cellRecoveryBoundary.capture('result',{...snapshot,blocks:result.blocks},{...plan.meta,wire:plan.wire,...(rebaseWitness?{postCutSnapshot:rebaseWitness}:{}),targetTableId:target.tableId,targetCellIds:target.cellIds,placementPolicy:'lossless-v2',...(target.gap?{targetGap:target.gap}:{}),baseRevisionId:state.committedRevision,workingRevision:state.workingRevision+1});
      if(!recovery?.ok){if(recovery?.consumed)this.#consumedMoves.add(plan.token);throw clipboardError(recovery?.code||'TABLE_MOVE_RECOVERY_UNCONFIRMED');}
      if(!current()){this.#consumedMoves.add(plan.token);this.#activeCellCuts.delete(state.documentId);throw clipboardError('TABLE_PASTE_TARGET_CHANGED');}
    }
    if(!current())throw clipboardError('TABLE_PASTE_TARGET_CHANGED');
    const tx=this.transact(move?'table.cellMovePaste':'table.cellCopyPaste',document=>{document.blocks=result.blocks},{source:this.owner});
    if(tx?.ok!==true||!tx.changed)throw clipboardError('TABLE_PASTE_NOT_COMMITTED');
    if(move){
      this.#consumedMoves.add(plan.token);this.#activeCellCuts.delete(state.documentId);
      if(this.#cellRecoveryBoundary)this.#settledCellMoves.set(state.documentId,{token:plan.token,workingRevision:this.transactionOwner.descriptor().workingRevision,baseRevisionId:state.committedRevision});
    }
    if(witness)settledNativeMove=witness;
    return {ok:true,cellIds:result.cellIds,move,tableId:target.tableId};
  }
  #settledMoveBoundary=null;
  bindSettledMoveBoundary(boundary){if(typeof boundary!=='function')throw Error('STRUCTURED_TRANSFER_PROVIDER_REQUIRED');this.#settledMoveBoundary=boundary;}
  async _confirmSettledMoveCopy(portable,kind,state,current,context){
    const source=portable.source;
    if(!compatibleStructuredMoveDomains(source.domainKind,this.domainKind)||!structuredClipboardTokenValid(source.moveToken))throw clipboardError('STRUCTURED_MOVE_SCOPE_MISMATCH');
    if(!current())throw clipboardError('STRUCTURED_MOVE_TARGET_CHANGED');
    const wire=losslessJson(portable.blocks),reply=await this.#settledMoveBoundary({portable,kind,state,wire});
    if(!current())throw clipboardError('STRUCTURED_MOVE_TARGET_CHANGED');
    if(reply?.ok!==true)throw clipboardError(reply?.code||'STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');
    if(reply.settledCopy!==true)return null;
    settledNativeMove=settledMoveWitness(portable,wire,reply.cellReferenceSource||null);
    return settledMoveCopy(portable,this.domainKind,context);
  }
  #crossDocumentMoveBoundary=null;
  bindCrossDocumentMoveBoundary(boundary){if(typeof boundary!=='function')throw Error('STRUCTURED_TRANSFER_PROVIDER_REQUIRED');this.#crossDocumentMoveBoundary=boundary;}
  async _crossDocumentMove(portable,target,context,kind,current){
    const source=portable.source,state=this.transactionOwner.descriptor();
    if(!compatibleStructuredMoveDomains(source.domainKind,this.domainKind)||!this.#crossDocumentMoveBoundary)throw clipboardError('STRUCTURED_MOVE_SCOPE_MISMATCH');
    if(!current())throw clipboardError('STRUCTURED_MOVE_TARGET_CHANGED');
    const inline=context.inlinePlacement,ref=inline&&this.treeKernel.findRef(this.transactionOwner.readonlySnapshot().blocks,inline.blockId);
    if(inline&&(kind!=='blocks'||!ref))throw clipboardError('INVALID_INLINE_PASTE_TARGET');
    const inlinePlacement=inline?{...inline,sourceHtml:ref.block.html||''}:null;
    const wire=losslessJson(portable.blocks),witness=settledMoveWitness(portable,wire);
    const result=await this.#crossDocumentMoveBoundary({portable,target,kind,current,state,inlinePlacement,wire});
    if(result?.ok!==true){if(result?.providerCommitted&&!result?.reconciliationRequired||result?.code==='STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED')this.#consumedMoves.add(source.moveToken);throw clipboardError(result?.code||'STRUCTURED_MOVE_COMMIT_FAILED');}
    this.#consumedMoves.add(source.moveToken);settledNativeMove=witness;
    const inserted=result.inserted||[];
    if(kind==='cells')return {ok:true,move:true,cellIds:result.cellIds,tableId:target.tableId,providerCommitted:true,presentationCurrent:result.presentationCurrent!==false};
    if(result.presentationCurrent!==false&&this.transactionOwner.descriptor().documentId===state.documentId)this.selection.select(inserted,{mode:'replace',anchor:inserted[0]||null,focus:inserted.at(-1)||null});
    this._receipt('document.paste',{documentId:state.documentId,inserted,movedIdentities:result.movedIdentities,createdIdentities:[],atomic:true,crossDocument:true,providerCommitted:true});
    return {inserted,createdIdentities:[],movedIdentities:result.movedIdentities,identityMap:Object.fromEntries(result.movedIdentities.map(id=>[id,id])),selection:this.selection.descriptor(),document:result.presentationCurrent===false?result.targetDocument:this.readDocument(),providerCommitted:true,presentationCurrent:result.presentationCurrent!==false};
  }
  #preparedMove=null;
  #activeMoves=new Map();
  #cutRecoveryBoundary=null;
  #moveRecoveryBoundary=null;
  #resumeMoveBoundary=null;
  #consumedMoves=new Set();
  owner:string;contract:typeof CLIPBOARD_TRUST_CONTRACT;policy:typeof CLIPBOARD_TRUST_POLICY;readDocument:()=>StructuredDocument;schema:{id:string;version:number;maxDepth?:number|null;blockTypes?:readonly string[]};domainKind:string;consumerOwner:string;treeKernel:StructuredTreeKernel;mutationKernel:StructuredMutationKernel;transactionOwner:StructuredTransactionHistoryRecoveryOwner;selection:StructuredSelectionKernel;commandAvailabilityOwner:StructuredCommandAvailabilityOwner;readOnly:()=>boolean;transact:StructuredDocumentDomainAdapter['transact'];sequence:number;identitySequence:number;_receipts:Array<{sequence:number;kind:string;owner:string}>;richContentOwner:StructuredRichContentOwner|null;

  constructor({readDocument,schema,domainKind,consumerOwner,treeKernel,mutationKernel,transactionOwner,selection,commandAvailabilityOwner,readOnly=()=>false,transact,policy=CLIPBOARD_TRUST_POLICY}:{readDocument?:()=>StructuredDocument;schema?:StructuredClipboardTrustOwner['schema'];domainKind?:string;consumerOwner?:string;treeKernel?:StructuredTreeKernel;mutationKernel?:StructuredMutationKernel;transactionOwner?:StructuredTransactionHistoryRecoveryOwner;selection?:StructuredSelectionKernel;commandAvailabilityOwner?:StructuredCommandAvailabilityOwner;readOnly?:()=>boolean;transact?:StructuredDocumentDomainAdapter['transact'];policy?:typeof CLIPBOARD_TRUST_POLICY}={}){
    if(typeof readDocument!=='function'||typeof transact!=='function')throw Error('STRUCTURED_CLIPBOARD_DOCUMENT_BOUNDARY_REQUIRED');
    if(!treeKernel?.walk||!treeKernel?.validate||!mutationKernel?.apply)throw Error('STRUCTURED_CLIPBOARD_STRUCTURED_OWNERS_REQUIRED');
    if(!selection?.fragment||!selection?.descriptor||!selection?.select)throw Error('STRUCTURED_CLIPBOARD_SELECTION_OWNER_REQUIRED');
    if(transactionOwner?.owner!=='StructuredTransactionHistoryRecoveryOwner')throw Error('STRUCTURED_CLIPBOARD_TRANSACTION_OWNER_REQUIRED');
    if(commandAvailabilityOwner?.owner!=='StructuredCommandAvailabilityOwner')throw Error('STRUCTURED_CLIPBOARD_AVAILABILITY_OWNER_REQUIRED');
    this.owner='StructuredClipboardTrustOwner';this.contract=CLIPBOARD_TRUST_CONTRACT;this.policy=policy;this.readDocument=readDocument;this.schema=clone(schema);this.domainKind=domainKind;this.consumerOwner=consumerOwner;this.treeKernel=treeKernel;this.mutationKernel=mutationKernel;this.transactionOwner=transactionOwner;this.selection=selection;this.commandAvailabilityOwner=commandAvailabilityOwner;this.readOnly=readOnly;this.transact=transact;this.sequence=0;this.identitySequence=0;this._receipts=[];this.richContentOwner=null;
  }
  descriptor(){return {owner:this.owner,contract:this.contract,policy:clone(this.policy),dependencies:{treeOwner:this.treeKernel.owner,mutationOwner:this.mutationKernel.owner,transactionOwner:this.transactionOwner.owner,selectionOwner:this.selection.owner,availabilityOwner:this.commandAvailabilityOwner.owner,richContentOwner:this.richContentOwner?.owner||null},canonicalPayloadState:'NONE',semanticProjectionRole:'CANONICAL_CLIPBOARD_PROJECTION_AND_SERIALIZATION',transportRole:'PRESENTATION_CAPABILITY_BRIDGE_ONLY'};}
  bindRichContentOwner(owner){if(!owner||owner.owner!=='StructuredRichContentOwner'||owner.clipboardOwner!==this)throw Error('STRUCTURED_CLIPBOARD_RICH_CONTENT_OWNER_REQUIRED');if(this.richContentOwner&&this.richContentOwner!==owner)throw Error('SECOND_STRUCTURED_RICH_CONTENT_OWNER_DETECTED');this.richContentOwner=owner;return this;}
  bindCutRecoveryBoundary(boundary){if(typeof boundary!=='function')throw Error('CUT_RECOVERY_PROVIDER_REQUIRED');if(this.#cutRecoveryBoundary!==boundary){this.#preparedMove=null;this.#cutRecoveryBoundary=boundary;}}
  bindDurableMoveBoundaries({resume,complete}){if(typeof resume!=='function'||typeof complete!=='function')throw Error('DURABLE_MOVE_BOUNDARIES_REQUIRED');this.#resumeMoveBoundary=resume;this.#moveRecoveryBoundary=complete;}
  cutCommitRequestId(context){const cell=this.#activeCellCuts.get(context.documentId);if(cell?.recoveryId&&cell.workingRevision<=context.workingRevision&&cell.baseRevisionId===context.expectedRevision&&rebaseCellCutBefore(cell.before.blocks,this.transactionOwner.readonlySnapshot(context.documentId).blocks,cell.meta))return 'cep.structured.cell-cut.commit.v1:'+cell.token;const settled=this.#settledCellMoves.get(context.documentId);if(settled&&settled.workingRevision===context.workingRevision&&settled.baseRevisionId===context.expectedRevision)return 'cep.structured.cell-move.commit.v2:'+settled.token;const blockResult=this.#settledBlockMoves.get(context.documentId);if(blockResult&&blockResult.workingRevision===context.workingRevision&&blockResult.baseRevisionId===context.expectedRevision)return 'cep.structured.block-move.commit.v2:'+blockResult.token;const plan=this.#activeMoves.get(context.documentId);if(!plan?.recoveryId||plan.documentId!==context.documentId||plan.workingRevision>context.workingRevision||plan.baseRevisionId!==context.expectedRevision)return null;const snapshot=this.transactionOwner.readonlySnapshot(context.documentId),occupied=this._occupiedIds(snapshot.blocks);return [...this._occupiedIds(plan.payload.blocks)].some(id=>occupied.has(id))?null:'cep.structured.cut.commit.v1:'+plan.token;}
  receipts(){return clone(this._receipts);}
  _receipt(command,extra={}){const receipt={sequence:++this.sequence,command,owner:this.owner,policyRevision:this.contract.policyRevision,...clone(extra)};this._receipts.push(receipt);return clone(receipt);}
  _normalize(payload){
    let value=payload;
    if(typeof value==='string'){try{value=JSON.parse(value)}catch{throw clipboardError('INVALID_PAYLOAD','Clipboard payload is not valid JSON')}}
    const issue=plainDataIssue(value);if(issue)throw clipboardError(issue.code,issue.reason);
    return clone(value);
  }
  compatibility(payload){
    let value;try{value=this._normalize(payload)}catch(error){return {enabled:false,code:error.code||'INVALID_PAYLOAD',reason:error.reason||error.message,owner:this.owner,policyRevision:this.contract.policyRevision};}
    if(value?.kind!==this.contract.payloadKind||value?.version!==this.contract.payloadVersion||!Array.isArray(value.blocks))return {enabled:false,code:'INVALID_PAYLOAD',reason:'Clipboard payload is not a supported structured fragment',owner:this.owner,policyRevision:this.contract.policyRevision};
    if(value.blocks.length>this.policy.maxPayloadRoots)return {enabled:false,code:'PAYLOAD_ROOT_LIMIT',reason:'Clipboard fragment exceeds the admitted root limit',owner:this.owner,policyRevision:this.contract.policyRevision};
    if(value.schema?.id!==this.schema.id||value.schema?.version!==this.schema.version)return {enabled:false,code:'INCOMPATIBLE_SCHEMA',reason:'Clipboard schema is incompatible with this structured consumer',owner:this.owner,policyRevision:this.contract.policyRevision};
    const tree=this.treeKernel.validate(value.blocks);
    if(!tree.ok){
      const issue=tree.issues[0]?.code||'INVALID_STRUCTURED_TREE';
      const code=({DUPLICATE_BLOCK_ID:'DUPLICATE_CLIPBOARD_IDENTITY',BLOCK_ID_REQUIRED:'INVALID_BLOCK_ID'})[issue]||issue;
      return {enabled:false,code,reason:'Clipboard fragment violates the Structured tree schema',issues:clone(tree.issues),owner:this.owner,policyRevision:this.contract.policyRevision};
    }
    const trust=inspectTrust(value.blocks);if(trust)return {enabled:false,...trust,owner:this.owner,policyRevision:this.contract.policyRevision,trustBoundary:this.policy.htmlTrustPolicy};
    return {enabled:true,code:'AVAILABLE',reason:'',payload:value,owner:this.owner,policyRevision:this.contract.policyRevision,trust:{state:'VALIDATED_ON_INGRESS',boundary:this.owner,policy:this.policy.htmlTrustPolicy}};
  }
  _mutationModeGuard(context:{mode?:string}={}){
    if(this.readOnly())return {enabled:false,code:'READ_ONLY',reason:'Structured document is read only',owner:this.commandAvailabilityOwner.owner,policyRevision:this.commandAvailabilityOwner.contract.policyRevision};
    const mode=context.mode||'edit';if(mode==='edit')return {enabled:true,code:'AVAILABLE',reason:'',owner:this.commandAvailabilityOwner.owner,policyRevision:this.commandAvailabilityOwner.contract.policyRevision};
    const promoted=this.commandAvailabilityOwner.inspect('block.delete',{mode});
    return {enabled:false,code:promoted.code||'EDIT_MODE_REQUIRED',reason:promoted.reason||'Edit mode is required',owner:promoted.owner||this.commandAvailabilityOwner.owner,policyRevision:promoted.policyRevision||this.commandAvailabilityOwner.contract.policyRevision};
  }
  availability(command,context:{mode?:string;payload?:unknown}={}){
    const selection=this.selection.descriptor();
    if(command==='document.copy')return selection.count?{enabled:true,code:'AVAILABLE',reason:'',owner:this.owner,policyRevision:this.contract.policyRevision}:{enabled:false,code:'SELECTION_REQUIRED',reason:'Select at least one structured block',owner:this.owner,policyRevision:this.contract.policyRevision};
    if(command==='document.cut'){
      const mode=this._mutationModeGuard(context);if(!mode.enabled)return mode;
      return selection.count&&!['focus','inline'].includes(selection.mode)?{enabled:true,code:'AVAILABLE',reason:'',owner:this.owner,policyRevision:this.contract.policyRevision}:{enabled:false,code:'SELECTION_REQUIRED',reason:'Select at least one whole structured block',owner:this.owner,policyRevision:this.contract.policyRevision};
    }
    if(command==='document.paste'){
      const mode=this._mutationModeGuard(context);if(!mode.enabled)return mode;
      const admitted=this.compatibility(context.payload);
      if(!admitted.enabled||!Object.hasOwn(admitted.payload.source||{},'moveToken'))return admitted;
      try{this._admitMove(admitted.payload.source,admitted.payload.blocks,false);return admitted;}
      catch(error){return {enabled:false,code:error.code||error.message,reason:error.reason||error.message,owner:this.owner,policyRevision:this.contract.policyRevision};}
    }
    return {enabled:false,code:'UNKNOWN_COMMAND',reason:'Unknown structured clipboard command',owner:this.owner,policyRevision:this.contract.policyRevision};
  }
  copy(context:{mode?:string}={}){
    const available=this.availability('document.copy',context);if(!available.enabled)throw clipboardError(available.code,available.reason);
    const document=this.readDocument(),selection=this.selection.descriptor(),payload={kind:this.contract.payloadKind,version:this.contract.payloadVersion,schema:{id:this.schema.id,version:this.schema.version},source:{documentId:document.id,domainKind:this.domainKind,owner:this.consumerOwner},selection,trust:{boundary:this.owner,policyRevision:this.contract.policyRevision,state:'CANONICAL_SOURCE_VALIDATED',htmlPolicy:this.policy.htmlTrustPolicy},blocks:this.selection.fragment()};
    const validation=this.compatibility(payload);if(!validation.enabled)throw clipboardError(validation.code,validation.reason);
    const result=validation.payload;this._receipt('document.copy',{documentId:document.id,rootCount:result.blocks.length,coveredCount:selection.coveredCount,trustBoundary:this.policy.htmlTrustPolicy});return result;
  }
  _systemTarget({inlineDescriptor=null,explicitTarget=null}={}){
    const document=this.readDocument(),inline=inlineDescriptor&&typeof inlineDescriptor.blockId==='string'?inlineDescriptor:null;
    if(inline){const ref=this.treeKernel.findRef(document.blocks,inline.blockId),start=Math.max(0,Number(inline.start??inline.anchorOffset)||0),end=Math.max(start,Number(inline.end??inline.focusOffset)||0);if(ref&&end>start)return {kind:'inline',blockId:inline.blockId,start,end};}
    if(explicitTarget?.tableCellIds&&explicitTarget.blockId)return {kind:'explicit',blockId:explicitTarget.blockId,tableCellIds:explicitTarget.tableCellIds};
    if(explicitTarget?.wholeBlock&&explicitTarget.blockId&&this.treeKernel.findRef(document.blocks,explicitTarget.blockId))return {kind:'explicit',blockId:explicitTarget.blockId,subtree:explicitTarget.subtree===true};
    const selected=this.selection.descriptor();
    const explicit=explicitTarget?.blockId?this.treeKernel.findRef(document.blocks,explicitTarget.blockId):null;
    const blockSelection=selected.count&&!['focus','inline'].includes(selected.mode);
    if(blockSelection)return {kind:'blocks',selection:selected};
    if(explicit)return {kind:'explicit',blockId:explicitTarget.blockId,start:explicitTarget.start,end:explicitTarget.end};
    return {kind:'unavailable',code:'SELECTION_REQUIRED'};
  }
  _fragmentPayload(target,{document:domDocument=null,cellCutProjection=false}={}){
    const document=this.readDocument(),ref=this.treeKernel.findRef(document.blocks,target.blockId);if(!ref)throw clipboardError('UNKNOWN_BLOCK','Clipboard target block no longer exists');
    const source=ref.block,{children,...fields}=source,block=target.tableCellIds?projectSelectedTable(source,target.tableCellIds,undefined,{forCut:cellCutProjection}):clone(source.type==='table'||target.subtree?source:fields);
    if(source.type==='table'){
      target={...target,start:undefined,end:undefined};
    }else if(source.type==='code'){
      const raw=String(source.codeText??source.html??''),start=Math.max(0,Math.min(raw.length,target.start==null?0:Number(target.start)||0)),end=Math.max(start,Math.min(raw.length,target.end==null?raw.length:Number(target.end)||0));block.codeText=raw.slice(start,end);delete block.html;block.annotations=(source.annotations||[]).filter(item=>item?.end>start&&item?.start<end&&['color','highlight'].includes(item.kind)).map(item=>({...clone(item),start:Math.max(start,item.start)-start,end:Math.min(end,item.end)-start}));target={...target,start,end};
    }else{
      const html=this.richContentOwner.projectBlock(source).html;const selected=this.richContentOwner.projectInlineSelection(html,{start:target.start,end:target.end??Infinity},{document:domDocument});if(block.type==='toggle'){block.titleHtml=selected.html;block.title=selected.text;delete block.html;}else block.html=selected.html;target={...target,start:selected.start,end:selected.end};
    }
    const coveredBlockIds:string[]=[];
    this.treeKernel.walk([block],item=>{coveredBlockIds.push(item.id);});
    const selection={mode:target.kind,blockIds:[block.id],coveredBlockIds,coveredCount:coveredBlockIds.length,count:1,anchorBlockId:block.id,focusBlockId:block.id,inlineRange:source.type==='table'?null:{blockId:block.id,start:target.start,end:target.end}};
    const payload={kind:this.contract.payloadKind,version:this.contract.payloadVersion,schema:{id:this.schema.id,version:this.schema.version},source:{documentId:document.id,domainKind:this.domainKind,owner:this.consumerOwner},selection,trust:{boundary:this.owner,policyRevision:this.contract.policyRevision,state:'CANONICAL_SOURCE_VALIDATED',htmlPolicy:this.policy.htmlTrustPolicy},blocks:[block]};
    const admitted=this.compatibility(payload);if(!admitted.enabled)throw clipboardError(admitted.code,admitted.reason);return {payload:admitted.payload,target};
  }
  projectSystemClipboard({inlineDescriptor=null,explicitTarget=null,clipboardMode='formatted',preferences={},document=null,cellCutProjection=false}={}){
    if(!this.richContentOwner)throw clipboardError('STRUCTURED_RICH_CONTENT_OWNER_REQUIRED','Canonical clipboard serialization requires the bound StructuredRichContentOwner');let target=this._systemTarget({inlineDescriptor,explicitTarget});if(target.kind==='unavailable')throw clipboardError(target.code,'Select content or provide an explicit canonical command target');let payload;
    if(target.kind==='blocks')payload=this.copy({mode:'read'});else{const fragmented=this._fragmentPayload(target,{document,cellCutProjection});payload=fragmented.payload;target=fragmented.target;this._receipt('document.copy',{documentId:payload.source.documentId,rootCount:1,coveredCount:1,targetKind:target.kind,semanticProjection:true});}
    const portable=this.richContentOwner.portableFromCanonicalClipboard(payload);
    const original=target.blockId?this.treeKernel.findRef(this.readDocument().blocks,target.blockId)?.block:null;
    (portable.source as any).blockBoundary=target.kind!=='inline'||original?.type==='code'&&(target.start===0&&target.end===String(original.codeText??'').length||String(portable.blocks?.[0]?.codeText??'').includes('\n'));
    if(target.tableCellIds){const table=portable.blocks[0].table;Object.assign(portable.source,{cellSelection:{tableId:target.blockId,cellIds:[...target.tableCellIds],rowOffset:original.table.rows.findIndex(row=>row.id===table.rows[0].id),columnOffset:original.table.columns.findIndex(column=>column.id===table.columns[0].id)}});}
    const system=this.richContentOwner.systemClipboardFromPortable(portable,{clipboardMode,preferences,document});
    const customData=clipboardMode==='plain'||clipboardMode==='markdown'?'':losslessJson(portable);
    if(clipboardMode!=='plain'&&clipboardMode!=='markdown'&&original?.type==='code'&&target.kind==='inline')
      system.html=this.richContentOwner.codeSelectionHTML(original,{start:target.start,end:target.end},preferences);
    const projection={...system,canonicalPayload:payload,target,customMime:CEP_STRUCTURED_CLIPBOARD_MIME,customData,serializerOwner:this.owner,semanticOwner:this.owner,transportOwner:'PRESENTATION_BRIDGE'};
    if(target.tableCellIds)this.#cellProjections.set(projection,{snapshot:this.transactionOwner.readonlySnapshot(),workingRevision:this.transactionOwner.descriptor().workingRevision,activation:this.transactionOwner.activeDocumentGeneration,wire:customData,html:projection.html,tableId:target.blockId,cellIds:losslessJson(target.tableCellIds)});
    return projection;
  }
  _transportWrite(transport,payload){
    if(!transport)return null;const write=typeof transport==='function'?transport:transport?.write;if(typeof write!=='function')throw clipboardError('INVALID_CLIPBOARD_TRANSPORT','Clipboard transport bridge must expose write(payload)');
    let result;try{result=write(clone(payload));}catch(error){throw clipboardError('CLIPBOARD_TRANSPORT_FAILED',String(error?.message||error));}
    if(result&&typeof result.then==='function')throw clipboardError('ASYNC_CLIPBOARD_TRANSPORT_UNSUPPORTED','Canonical Structured cut requires a synchronous capability acknowledgement; async system transport stays in presentation');
    if(result===false||result?.ok===false)throw clipboardError('CLIPBOARD_TRANSPORT_FAILED',result?.reason||'Clipboard transport rejected payload');return result??{ok:true};
  }
  /** A structural cut has one owner-issued, revision-bound, one-use receipt.
   * The OS payload is only a witness, never authority for original IDs. */
  _prepareMove(payload,wireBlocks=null){
    const before=this.readDocument(),revision=this.transactionOwner.descriptor().workingRevision;
    const roots=payload.blocks.map(block=>block.id);
    if(!roots.length||new Set(roots).size!==roots.length)throw clipboardError('INVALID_MOVE_FRAGMENT');
    const selected=collectStructuredCutRoots(before.blocks,roots,this.treeKernel);if(!selected)throw clipboardError('STRUCTURED_CUT_TARGET_CHANGED');
    const originals=selected.map(block=>clone(block));
    const planned=this.mutationKernel.apply(before.blocks,{type:'removeMany',blockIds:roots});
    if(!planned.ok||(planned.meta as {removedCount?:number})?.removedCount!==roots.length)throw clipboardError(planned.code||'INVALID_MOVE_FRAGMENT',planned.reason);
    const token=crypto.randomUUID(),source={...payload.source,documentId:before.id,domainKind:this.domainKind,moveToken:token};
    const canonical={...payload,source,blocks:originals};
    const admitted=this.compatibility(canonical);if(!admitted.enabled)throw clipboardError(admitted.code,admitted.reason);
    const plan={token,documentId:before.id,workingRevision:revision,activation:this.transactionOwner.activeDocumentGeneration,roots,payload:admitted.payload,wire:losslessJson(wireBlocks??this.richContentOwner.portableFromCanonicalClipboard(payload).blocks),canonical:losslessJson(originals),next:planned.blocks};
    this.#preparedMove=plan;return plan;
  }
  prepareSystemCut(projection){
    const target=projection?.target;
    if(target?.kind!=='blocks'&&!(target?.kind==='explicit'&&target.subtree&&!target.tableCellIds))throw clipboardError('STRUCTURED_CUT_TARGET_UNAVAILABLE');
    if(!projection.customData||projection.customMime!==CEP_STRUCTURED_CLIPBOARD_MIME)throw clipboardError('STRUCTURED_CUT_REQUIRES_PORTABLE_CLIPBOARD');
    const portable=JSON.parse(projection.customData),plan=this._prepareMove(projection.canonicalPayload,portable.blocks);
    portable.source={...portable.source,documentId:plan.documentId,domainKind:this.domainKind,blockBoundary:true,moveToken:plan.token};
    // The HTML marker is a fail-closed witness when a browser strips the custom
    // format. It cannot authorize a move or carry canonical identities.
    const html=projection.html?'<div data-cep-structured-move="'+plan.token+'">'+projection.html+'</div>':projection.html;
    return {...projection,html,customData:losslessJson(portable),moveToken:plan.token};
  }
  _completeMove(plan,context:ClipboardMutationContext={}){
    const guard=this._mutationModeGuard(context);
    if(!guard.enabled)throw clipboardError(guard.code,guard.reason);
    const state=this.transactionOwner.descriptor();
    if(!plan||this.#preparedMove!==plan||state.documentId!==plan.documentId||state.workingRevision!==plan.workingRevision||this.transactionOwner.activeDocumentGeneration!==plan.activation||context.current?.()===false)throw clipboardError('STRUCTURED_CUT_TARGET_CHANGED');
    const tx=this.transact('document.cut',document=>{document.blocks=clone(plan.next)},{source:this.owner,presentation:{selection:clone(plan.payload.selection)}});
    if(tx?.ok!==true||!tx.changed)throw clipboardError('STRUCTURED_CUT_NOT_COMMITTED');
    this.#preparedMove=null;this.#activeMoves.set(plan.documentId,{...plan,next:null,workingRevision:this.transactionOwner.descriptor().workingRevision});
    this.selection.clear();this._receipt('document.cut',{documentId:plan.documentId,rootCount:plan.roots.length,coveredCount:plan.payload.selection.coveredCount,historyFrameId:tx.frame?.id||null,atomic:true,moveIntent:true,recoveryId:plan.recoveryId||null});return clone(plan.payload);
  }
  abandonSystemCut(projection){if(this.#preparedMove?.token===projection?.moveToken)this.#preparedMove=null;}
  completeSystemCut(projection,receipt,context:ClipboardMutationContext={}){
    if(!hasStructuredNativeCustody(projection,receipt)){this.abandonSystemCut(projection);throw clipboardError('STRUCTURED_CUT_NATIVE_CUSTODY_UNCONFIRMED');}
    const plan=this.#preparedMove;
    if(!plan||projection?.moveToken!==plan.token)throw clipboardError('STRUCTURED_CUT_TARGET_CHANGED');
    if(!this.#cutRecoveryBoundary)return this._completeMove(plan,context);
    // A persisted cut needs exact pre-removal recovery custody independent of
    // the optional automatic-recovery preference and the OS clipboard lifetime.
    const captured=this.transactionOwner.readonlySnapshot(plan.documentId),state=this.transactionOwner.descriptor();
    const current=()=>this.#preparedMove===plan&&this.transactionOwner.activeDocumentGeneration===plan.activation&&this.transactionOwner.descriptor().documentId===plan.documentId&&this.transactionOwner.descriptor().workingRevision===plan.workingRevision&&this.transactionOwner.readonlySnapshot(plan.documentId)===captured&&context.current?.()!==false&&this._mutationModeGuard(context).enabled;
    const run=async()=>{
      try{
        if(!current())throw clipboardError('STRUCTURED_CUT_TARGET_CHANGED');
        const recovery=await this.#cutRecoveryBoundary(captured,{token:plan.token,roots:[...plan.roots],wire:plan.wire,domainKind:this.domainKind,baseRevisionId:state.committedRevision,workingRevision:plan.workingRevision});
        if(recovery?.ok!==true||!recovery.recoveryId)throw clipboardError(recovery?.code||'STRUCTURED_CUT_RECOVERY_UNCONFIRMED');
        if(!current())throw clipboardError('STRUCTURED_CUT_TARGET_CHANGED');
        plan.recoveryId=recovery.recoveryId;plan.baseRevisionId=state.committedRevision;
        return this._completeMove(plan,context);
      }catch(error){this.abandonSystemCut(projection);throw error;}
    };
    return run();
  }
  _admitMove(source,blocks,portable){
    const state=this.transactionOwner.descriptor(),plan=this.#activeMoves.get(state.documentId);
    if(this.#consumedMoves.has(source?.moveToken)||!plan||source?.moveToken!==plan.token)throw clipboardError('STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED','The cut is not active in this document; undo the source cut if necessary.');
    if(source.documentId!==plan.documentId||source.domainKind!==this.domainKind||state.documentId!==plan.documentId)throw clipboardError('STRUCTURED_MOVE_SCOPE_MISMATCH');
    // A newer working revision alone is not a stale cut. Preserve the original immutable fragment and reject conflicting identities.
    if(state.workingRevision!==plan.workingRevision){const occupied=this._occupiedIds(this.transactionOwner.readonlySnapshot().blocks);if([...this._occupiedIds(plan.payload.blocks)].some(id=>occupied.has(id)))throw clipboardError('STRUCTURED_MOVE_SOURCE_CHANGED');}
    if(losslessJson(blocks)!==(portable?plan.wire:plan.canonical))throw clipboardError('STRUCTURED_MOVE_PAYLOAD_MISMATCH');
    return plan;
  }
  pastePortableMove(portable,target,context:ClipboardMutationContext={}){
    if(portable?.source?.cellSelection)throw clipboardError('TABLE_CELL_MOVE_TARGET_REQUIRED');
    const guard=this._mutationModeGuard(context);if(!guard.enabled)throw clipboardError(guard.code,guard.reason);
    const policy=this.richContentOwner.sanitizationPolicy;
    if(portable?.kind!==policy.portableKind||portable?.version!==policy.portableVersion||portable.source?.blockBoundary!==true||!Array.isArray(portable.blocks))throw clipboardError('INVALID_PORTABLE_MOVE');
    const settled=settledMoveCopy(portable,this.domainKind,context);
    const insertCopy=copy=>{
      const converted=this.richContentOwner.canonicalClipboardFromPortable(copy,{documentId:'portable-rich-source',domainKind:this.domainKind});
      return this.paste(converted.payload,target,context);
    };
    if(settled)return insertCopy(settled);
    const token=portable.source.moveToken;
    const complete=(plan)=>{
      const witness=settledMoveWitness(portable,plan.wire),result=this.paste(plan.payload,target,{...context,portableMove:true});
      const finish=value=>{if(value?.inserted?.length)settledNativeMove=witness;return value;};
      return result&&'then' in result?result.then(finish):finish(result);
    };
    if(!structuredClipboardTokenValid(token)||this.#consumedMoves.has(token))throw clipboardError('STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED');
    const requested=this.transactionOwner.descriptor(),activation=this.transactionOwner.activeDocumentGeneration,snapshot=this.transactionOwner.readonlySnapshot();
    if(!compatibleStructuredMoveDomains(portable.source.domainKind,this.domainKind)||portable.source.documentId===requested.documentId&&portable.source.domainKind!==this.domainKind)throw clipboardError('STRUCTURED_MOVE_SCOPE_MISMATCH');
    if(context.reuseSettledMove===true&&this.#settledMoveBoundary&&this.#activeMoves.get(requested.documentId)?.token!==token){
      const current=()=>this.transactionOwner.activeDocumentGeneration===activation&&this.transactionOwner.readonlySnapshot()===snapshot&&this.transactionOwner.descriptor().workingRevision===requested.workingRevision&&context.current?.()!==false&&this._mutationModeGuard(context).enabled;
      return this._confirmSettledMoveCopy(portable,'blocks',requested,current,context).then(copy=>{
        if(!copy)return this.pastePortableMove(portable,target,{...context,reuseSettledMove:false});
        const converted=this.richContentOwner.canonicalClipboardFromPortable(copy,{documentId:'portable-rich-source',domainKind:this.domainKind});
        return this.paste(converted.payload,target,context);
      });
    }
    if(portable.source.documentId!==requested.documentId){
      const current=()=>this.transactionOwner.activeDocumentGeneration===activation&&this.transactionOwner.readonlySnapshot()===snapshot&&this.transactionOwner.descriptor().workingRevision===requested.workingRevision&&context.current?.()!==false&&this._mutationModeGuard(context).enabled;
      return this._crossDocumentMove(portable,this._target(target,snapshot),context,'blocks',current);
    }
    const active=this.#activeMoves.get(requested.documentId);
    if(active?.token===token){const plan=this._admitMove(portable.source,portable.blocks,true);return complete(plan);}
    if(!this.#resumeMoveBoundary||active)throw clipboardError('STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED');
    const current=()=>!this.#activeMoves.has(requested.documentId)&&!this.#consumedMoves.has(token)&&this.transactionOwner.activeDocumentGeneration===activation&&this.transactionOwner.descriptor().documentId===requested.documentId&&this.transactionOwner.descriptor().workingRevision===requested.workingRevision&&this.transactionOwner.readonlySnapshot()===snapshot&&context.current?.()!==false&&this._mutationModeGuard(context).enabled;
    return (async()=>{
      const recovered=await this.#resumeMoveBoundary(portable,{current});
      if(!current())throw clipboardError('STRUCTURED_MOVE_TARGET_CHANGED');
      if(recovered?.ok!==true)throw clipboardError(recovered?.code||'STRUCTURED_MOVE_RECOVERY_UNCONFIRMED');
      const blocks=recovered.blocks,roots=blocks.map(b=>b.id),coveredBlockIds=[];
      this.treeKernel.walk(blocks,b=>coveredBlockIds.push(b.id));
      const payload={kind:this.contract.payloadKind,version:this.contract.payloadVersion,schema:{id:this.schema.id,version:this.schema.version},source:{documentId:requested.documentId,domainKind:this.domainKind,owner:this.consumerOwner,moveToken:token},selection:{mode:'blocks',blockIds:roots,coveredBlockIds,coveredCount:coveredBlockIds.length,count:roots.length,anchorBlockId:roots[0],focusBlockId:roots.at(-1),inlineRange:null},trust:{boundary:this.owner,policyRevision:this.contract.policyRevision,state:'CANONICAL_SOURCE_VALIDATED',htmlPolicy:this.policy.htmlTrustPolicy},blocks};
      const admitted=this.compatibility(payload);if(!admitted.enabled)throw clipboardError(admitted.code,admitted.reason);
      const plan={token,documentId:requested.documentId,workingRevision:requested.workingRevision,activation,roots,payload:admitted.payload,wire:losslessJson(portable.blocks),canonical:losslessJson(blocks),next:null,recoveryId:recovered.recoveryId,baseRevisionId:recovered.baseRevisionId,resumed:true};
      this.#activeMoves.set(plan.documentId,plan);
      try{return await complete(plan);}
      catch(error){if(this.#activeMoves.get(plan.documentId)===plan)this.#activeMoves.delete(plan.documentId);throw error;}
    })();
  }
  cut(context:{mode?:string;transport?:{write?:(payload:unknown)=>unknown}|((payload:unknown)=>unknown)}={}){
    const available=this.availability('document.cut',context);if(!available.enabled)throw clipboardError(available.code,available.reason);
    if(this.#cutRecoveryBoundary)throw clipboardError('STRUCTURED_CUT_REQUIRES_DURABLE_SYSTEM_ROUTE');
    const payload=this.copy(context),plan=this._prepareMove(payload);
    try{this._transportWrite(context.transport,plan.payload);return this._completeMove(plan,context);}
    catch(error){if(this.#preparedMove===plan)this.#preparedMove=null;throw error;}
  }
  _occupiedIds(blocks){const ids=new Set();this.treeKernel.walk(blocks,block=>{ids.add(block.id);for(const id of tableIdentities(block))ids.add(id);});return ids;}
  _reseed(blocks,occupied,allocateId=null,referenceScope=null){
    const created=[],mapping={};
    const allocate=sourceId=>{
      for(let attempt=0;attempt<10000;attempt++){
        const proposed=allocateId?allocateId({sourceId,created:[...created],attempt}):`${sourceId}-clipboard-${++this.identitySequence}`;
        const id=String(proposed||'');if(!id)throw clipboardError('IDENTITY_PROVIDER_FAILED','Clipboard identity provider returned an empty identity');if(occupied.has(id))continue;occupied.add(id);created.push(id);return id;
      }
      throw clipboardError('IDENTITY_PROVIDER_FAILED','Clipboard identity provider could not allocate a unique identity');
    };
    const copied=reseedStructuredBlocks(blocks,sourceId=>{const id=allocate(sourceId);mapping[sourceId]=id;return id;},referenceScope);
    return {blocks:copied,created,mapping};
  }
  _target(targetOrIndex,document){
    if(targetOrIndex==null)return {kind:'gap',parentId:null,index:document.blocks.length,depth:0};
    if(typeof targetOrIndex==='number')return {kind:'gap',parentId:null,index:Math.max(0,Math.min(Number(targetOrIndex),document.blocks.length)),depth:0};
    if(targetOrIndex?.kind==='gap')return clone(targetOrIndex);
    throw clipboardError('INVALID_TARGET','Structured paste target must be a canonical gap or root index');
  }
  paste(payload,targetOrIndex:number|{kind:'gap';parentId:string|null;index:number;depth:number}=this.readDocument().blocks.length,context:ClipboardMutationContext={}){
    const available=this.availability('document.paste',{...context,payload});if(!available.enabled||!('payload' in available))throw clipboardError(available.code,available.reason);
    const value=available.payload,before=this.readDocument(),occupied=this._occupiedIds(before.blocks),move=Object.hasOwn(value.source||{},'moveToken')?this._admitMove(value.source,value.blocks,false):null;
    let reseeded;
    if(move){
      const identities=[...this._occupiedIds(move.payload.blocks)];
      if(identities.some(id=>occupied.has(id)))throw clipboardError('STRUCTURED_MOVE_IDENTITY_OCCUPIED');
      for(const id of identities)occupied.add(id);
      reseeded={blocks:clone(move.payload.blocks),created:[],mapping:Object.fromEntries(identities.map(id=>[id,id])),moved:identities};
    }else reseeded={...this._reseed(value.blocks,occupied,context.allocateId,{source:value.source,target:{documentId:before.id,domainKind:this.domainKind}}),moved:[]};
    const baseTarget=this._target(targetOrIndex,before);
    const merged=planStructuredClipboardInsertion(before.blocks,baseTarget,reseeded.blocks,{treeKernel:this.treeKernel,mutationKernel:this.mutationKernel,clone,occupied,inlinePlacement:context.inlinePlacement,sanitize:html=>this.richContentOwner.sanitizeInline(html)});
    if(!merged.ok)throw clipboardError(merged.code,merged.reason);
    const finish=()=>{
      const tx=this.transact(move?'document.movePaste':'document.paste',document=>{document.blocks=merged.blocks},{source:this.owner,presentation:{clipboardSource:clone(value.source)}}),inserted=reseeded.blocks.map(block=>block.id);
    if(tx?.ok!==true||!tx.changed)throw clipboardError('STRUCTURED_PASTE_NOT_COMMITTED');
    if(move){this.#consumedMoves.add(move.token);this.#activeMoves.delete(move.documentId);if(this.#moveRecoveryBoundary){const state=this.transactionOwner.descriptor();this.#settledBlockMoves.set(move.documentId,{token:move.token,workingRevision:state.workingRevision,baseRevisionId:state.committedRevision});}}
    this.selection.select(inserted,{mode:'replace',anchor:inserted[0]||null,focus:inserted.at(-1)||null});const selection=this.selection.descriptor();this._receipt('document.paste',{documentId:before.id,rootCount:inserted.length,inserted:[...inserted],createdIdentities:[...reseeded.created],movedIdentities:[...reseeded.moved],identityMap:clone(reseeded.mapping),historyFrameId:tx?.frame?.id||null,trustBoundary:this.policy.htmlTrustPolicy,atomic:true});return {inserted,createdIdentities:[...reseeded.created],movedIdentities:[...reseeded.moved],identityMap:clone(reseeded.mapping),selection,document:this.readDocument(),trust:available.trust};
    };
    if(!move||!this.#moveRecoveryBoundary)return finish();
    // A provider-bound move is one-use even if its working result has not
    // yet been saved. Store its exact recoverable destination before applying
    // it; an interrupted acknowledgement never authorizes a second transfer.
    if(context.portableMove!==true)throw clipboardError('STRUCTURED_MOVE_REQUIRES_DURABLE_SYSTEM_ROUTE');
    const state=this.transactionOwner.descriptor(),activation=this.transactionOwner.activeDocumentGeneration,snapshot=this.transactionOwner.readonlySnapshot();
    const current=()=>this.#activeMoves.get(move.documentId)===move&&!this.#consumedMoves.has(move.token)&&this.transactionOwner.activeDocumentGeneration===activation&&this.transactionOwner.descriptor().documentId===state.documentId&&this.transactionOwner.descriptor().workingRevision===state.workingRevision&&this.transactionOwner.readonlySnapshot()===snapshot&&context.current?.()!==false&&this._mutationModeGuard(context).enabled;
    return (async()=>{
      if(!current())throw clipboardError('STRUCTURED_MOVE_TARGET_CHANGED');
      const recovery=await this.#moveRecoveryBoundary({...snapshot,blocks:merged.blocks},{token:move.token,roots:move.roots,baseRevisionId:state.committedRevision,workingRevision:state.workingRevision+1});
      if(recovery?.ok!==true){if(recovery?.consumed){this.#consumedMoves.add(move.token);if(this.#activeMoves.get(move.documentId)===move)this.#activeMoves.delete(move.documentId);}throw clipboardError(recovery?.code||'STRUCTURED_MOVE_RECOVERY_UNCONFIRMED');}
      if(!current()){this.#consumedMoves.add(move.token);if(this.#activeMoves.get(move.documentId)===move)this.#activeMoves.delete(move.documentId);throw clipboardError('STRUCTURED_MOVE_TARGET_CHANGED');}
      return finish();
    })();
  }
}

export {CLIPBOARD_TRUST_CONTRACT,CLIPBOARD_TRUST_POLICY};
/** Windows system clipboard CRLF maps to the editor's canonical logical newline. */
export const normalizeStructuredClipboardText=(value:unknown)=>String(value??'').replace(/\r\n?/g,'\n');
