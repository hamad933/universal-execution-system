import {renderedInlineText} from '../global/rendered-text.js';
import {createFamilyKeymapDescriptor} from '../global/input-keymap.js';
import {allocateStructuredBlockId} from './block-identity.js';
import type {StructuredDocument,StructuredTreeKernel,StructuredMutationKernel,StructuredTransactionHistoryRecoveryOwner,StructuredCommandAvailabilityOwner} from '../structured.js';
import type {StructuredCaretState} from './caret-bridge.js';
import type {StructuredSelectionKernel} from './selection-kernel.js';
import type {StructuredClipboardTrustOwner} from './clipboard-owner.js';
import type {SemanticCommandBus} from '../global/commands.js';
import type {CommandRegistry} from '../models.js';
import type {GlobalInputKeymapOwner} from '../global/input-keymap.js';
import {INPUT_INTENT,createInputOwnershipDescriptor,isCompositionEvent} from '../global/input-ownership-contract.js';
import {STRUCTURED_CARET_BRIDGE_CONTRACT,StructuredCaretBridge} from './caret-bridge.js';
import {STRUCTURED_SHORTHAND_CONTRACT,resolveInlineShorthand,resolveStructuredShorthand} from './shorthand.js';

const clone=value=>structuredClone(value);
const CLIPBOARD_CHORDS=Object.freeze({
  'Ctrl+KeyC':'document.copy','Meta+KeyC':'document.copy',
  'Ctrl+KeyX':'document.cut','Meta+KeyX':'document.cut',
  'Ctrl+KeyV':'document.paste','Meta+KeyV':'document.paste'
});
const HISTORY_CHORDS=Object.freeze({
  'Ctrl+KeyZ':'history.undo','Meta+KeyZ':'history.undo',
  'Ctrl+Shift+KeyZ':'history.redo','Meta+Shift+KeyZ':'history.redo',
  'Ctrl+KeyY':'history.redo','Meta+KeyY':'history.redo'
});

const SETTINGS_BINDINGS=Object.freeze([
  Object.freeze({id:'structured.enter',label:'New sibling of same type / أخ جديد من النوع نفسه',chord:'Enter',commandId:'block.insert'}),
  ...[['alt-enter','Alt+Enter','Paragraph sibling','block.insert'],['shift-enter','Shift+Enter','Soft line break','text.softBreak'],['ctrl-enter','Ctrl+Enter','First paragraph child in parent title; otherwise sibling','block.insert'],['ctrl-shift-enter','Ctrl+Shift+Enter','First child of same type','block.insert'],['text-indent','Ctrl+Space','Indent text at caret','text.indent'],['text-outdent','Ctrl+Shift+Space','Outdent text at caret','text.outdent']].map(([id,chord,label,commandId])=>Object.freeze({id:'structured.'+id,label,chord,commandId})),
  Object.freeze({id:'structured.tab',label:'Nest block structurally / تداخل بنيوي',chord:'Tab',commandId:'block.indent'}),
  Object.freeze({id:'structured.shift-tab',label:'Unparent block one level / إخراج مستوى',chord:'Shift+Tab',commandId:'block.outdent'}),
  Object.freeze({id:'structured.delete',label:'Merge next text block at end',chord:'Delete',commandId:'block.mergeForward'}),
  Object.freeze({id:'structured.backspace',label:'Structural merge',chord:'Backspace',commandId:'block.mergeBackward'}),
  Object.freeze({id:'structured.undo',label:'Undo structured transaction',chord:'Ctrl/Meta+Z',commandId:'history.undo'}),
  Object.freeze({id:'structured.redo-shift-z',label:'Redo structured transaction',chord:'Ctrl/Meta+Shift+Z',commandId:'history.redo'}),
  Object.freeze({id:'structured.redo-y',label:'Redo structured transaction',chord:'Ctrl/Meta+Y',commandId:'history.redo'}),
  Object.freeze({id:'structured.copy',label:'Copy structured selection',chord:'Ctrl/Meta+C',commandId:'document.copy'}),
  Object.freeze({id:'structured.cut',label:'Cut structured selection',chord:'Ctrl/Meta+X',commandId:'document.cut'}),
  Object.freeze({id:'structured.paste',label:'Paste structured selection',chord:'Ctrl/Meta+V',commandId:'document.paste'})
]);

export const structuredKeyboardHelp=()=>[
  ...SETTINGS_BINDINGS.map(binding=>({key:binding.chord,when:'Editable structured content / المحتوى البنيوي القابل للتحرير',action:binding.label,focus:'Semantic command target / هدف الأمر',transaction:'One semantic transaction / معاملة واحدة'})),
  {key:'> · >> · - · * · + · 25. · #…###### · ! · three backticks or apostrophes, Space',when:'Start of a paragraph / بداية فقرة',action:'Convert the current block / تحويل الكتلة الحالية',focus:'Content start / بداية المحتوى',transaction:'One semantic transaction / معاملة واحدة'},
  {key:'**text** · *text* · ~~text~~ · paired backticks',when:'Editable text / نص قابل للتحرير',action:'Bold, italic, strike or inline code / عريض، مائل، شطب أو كود',focus:'After the formatted text / بعد النص المنسق',transaction:'One semantic transaction / معاملة واحدة'}
];

export const STRUCTURED_INPUT_KEYMAP_OWNER='StructuredInputKeymapOwner';
export const STRUCTURED_INPUT_KEYMAP_CONTRACT=Object.freeze({
  id:STRUCTURED_INPUT_KEYMAP_OWNER,
  version:'1.0.0',
  family:'structured',
  owner:STRUCTURED_INPUT_KEYMAP_OWNER,
  globalOwner:'GlobalInputKeymapOwner',
  canonicalSelectionOwner:'StructuredSelectionKernel',
  canonicalClipboardOwner:'StructuredClipboardTrustOwner',
  canonicalAvailabilityOwner:'StructuredCommandAvailabilityOwner',
  canonicalMutationOwner:'StructuredMutationKernel',
  canonicalTransactionOwner:'StructuredTransactionHistoryRecoveryOwner',
  semanticCommandOwner:'SemanticCommandBus',
  policyTag:'structured-input-keymap-owner-c1'
});

export const STRUCTURED_INPUT_KEYMAP_POLICY=Object.freeze({
  enter:Object.freeze({headingContinuationType:'paragraph',defaultContinuation:'preserve',emptyListExitType:'paragraph'}),
  tab:Object.freeze({forwardCommand:'block.indent',reverseCommand:'block.outdent'}),
  backspace:Object.freeze({structuralAtBlockStart:true}),
  navigation:Object.freeze({crossBlockArrows:true}),
  shorthand:Object.freeze({enabled:true}),
  clipboard:Object.freeze({keyboardDelegation:true}),
  global:Object.freeze({shortcutPrecedence:'global-first',claimShortcutIntent:false})
});

const isMacChord=event=>event.metaKey===true&&!event.ctrlKey;
const chordFor=event=>{
  const modifiers=[];if(event.ctrlKey)modifiers.push('Ctrl');if(event.metaKey)modifiers.push('Meta');if(event.altKey)modifiers.push('Alt');if(event.shiftKey)modifiers.push('Shift');
  const base=String(event.code||event.key||'').trim();return [...modifiers,base].filter(Boolean).join('+');
};
const preventOnce=event=>{if(event?.defaultPrevented===true)return false;event?.preventDefault?.();return true;};
const editableHtml=block=>String(block?.html??block?.titleHtml??block?.title??block?.codeText??'');
const editableText=block=>editableHtml(block).replace(/<[^>]*>/g,'');

export type StructuredInputContext={ // Public keymap policy type.
  mode?:string;
  target?:EventTarget;
  parentTitle?:boolean; // Only an actual Toggle title receives the first-child chord.
  caret?:Partial<StructuredCaretState>&{text?:string};
  data?:string;
  globalResult?:{handled?:boolean;suppressed?:boolean;code?:string};
  clipboardPayload?:unknown;
  pasteTarget?:unknown;
  pasteIndex?:number;
  clipboardTransport?:unknown;
  allocateBlockId?:(context:{source:string;owner:string})=>string;
};
export class StructuredInputKeymapOwner{
  owner:string;contract:typeof STRUCTURED_INPUT_KEYMAP_CONTRACT;commands:CommandRegistry|SemanticCommandBus;globalInputKeymapOwner:GlobalInputKeymapOwner;selection:StructuredSelectionKernel;clipboard:StructuredClipboardTrustOwner;commandAvailability:StructuredCommandAvailabilityOwner;mutationKernel:StructuredMutationKernel;transactionOwner:StructuredTransactionHistoryRecoveryOwner;readDocument:()=>StructuredDocument;treeKernel:StructuredTreeKernel;policy:typeof STRUCTURED_INPUT_KEYMAP_POLICY;allocateBlockId:((context:{source:string;owner:string})=>string)|null;identitySequence:number;sequence:number;receipts:Array<{sequence:number;kind:string;owner:string}>;caret:StructuredCaretBridge;inputOwnership:ReturnType<typeof createInputOwnershipDescriptor>;
  constructor({commands,globalInputKeymapOwner,selection,clipboard,commandAvailability,mutationKernel,transactionOwner,readDocument,treeKernel=null,policy=STRUCTURED_INPUT_KEYMAP_POLICY,allocateBlockId=null}:{commands?:CommandRegistry|SemanticCommandBus;globalInputKeymapOwner?:GlobalInputKeymapOwner;selection?:StructuredSelectionKernel;clipboard?:StructuredClipboardTrustOwner;commandAvailability?:StructuredCommandAvailabilityOwner;mutationKernel?:StructuredMutationKernel;transactionOwner?:StructuredTransactionHistoryRecoveryOwner;readDocument?:()=>StructuredDocument;treeKernel?:StructuredTreeKernel;policy?:typeof STRUCTURED_INPUT_KEYMAP_POLICY;allocateBlockId?:StructuredInputKeymapOwner['allocateBlockId']}={}){
    if(!commands||typeof commands.execute!=='function'||typeof commands.availability!=='function')throw Error('SEMANTIC_COMMAND_BUS_REQUIRED');
    if(globalInputKeymapOwner?.owner!=='GlobalInputKeymapOwner')throw Error('GLOBAL_INPUT_KEYMAP_OWNER_REQUIRED');
    if(selection?.owner!=='StructuredSelectionKernel')throw Error('STRUCTURED_SELECTION_KERNEL_REQUIRED');
    if(clipboard?.owner!=='StructuredClipboardTrustOwner')throw Error('STRUCTURED_CLIPBOARD_TRUST_OWNER_REQUIRED');
    if(commandAvailability?.owner!=='StructuredCommandAvailabilityOwner')throw Error('STRUCTURED_COMMAND_AVAILABILITY_OWNER_REQUIRED');
    if(mutationKernel?.owner!=='StructuredMutationKernel')throw Error('STRUCTURED_MUTATION_KERNEL_REQUIRED');
    if(transactionOwner?.owner!=='StructuredTransactionHistoryRecoveryOwner')throw Error('STRUCTURED_TRANSACTION_HISTORY_RECOVERY_OWNER_REQUIRED');
    if(typeof readDocument!=='function')throw Error('STRUCTURED_INPUT_DOCUMENT_READER_REQUIRED');
    if(clipboard.selection!==selection||clipboard.mutationKernel!==mutationKernel||clipboard.transactionOwner!==transactionOwner||clipboard.commandAvailabilityOwner!==commandAvailability)throw Error('STRUCTURED_INPUT_CANONICAL_OWNER_MISMATCH');
    this.owner=STRUCTURED_INPUT_KEYMAP_OWNER;this.contract=STRUCTURED_INPUT_KEYMAP_CONTRACT;this.commands=commands;this.globalInputKeymapOwner=globalInputKeymapOwner;this.selection=selection;this.clipboard=clipboard;this.commandAvailability=commandAvailability;this.mutationKernel=mutationKernel;this.transactionOwner=transactionOwner;this.readDocument=readDocument;this.treeKernel=treeKernel||mutationKernel.treeKernel;this.policy=Object.freeze({...STRUCTURED_INPUT_KEYMAP_POLICY,...policy,enter:Object.freeze({...STRUCTURED_INPUT_KEYMAP_POLICY.enter,...policy.enter}),tab:Object.freeze({...STRUCTURED_INPUT_KEYMAP_POLICY.tab,...policy.tab}),backspace:Object.freeze({...STRUCTURED_INPUT_KEYMAP_POLICY.backspace,...policy.backspace}),navigation:Object.freeze({...STRUCTURED_INPUT_KEYMAP_POLICY.navigation,...policy.navigation}),shorthand:Object.freeze({...STRUCTURED_INPUT_KEYMAP_POLICY.shorthand,...policy.shorthand}),clipboard:Object.freeze({...STRUCTURED_INPUT_KEYMAP_POLICY.clipboard,...policy.clipboard}),global:Object.freeze({...STRUCTURED_INPUT_KEYMAP_POLICY.global,...policy.global})});
    this.allocateBlockId=typeof allocateBlockId==='function'?allocateBlockId:null;this.identitySequence=0;this.sequence=0;this.receipts=[];this.caret=new StructuredCaretBridge({readDocument:this.readDocument,treeKernel:this.treeKernel});
    this.inputOwnership=createInputOwnershipDescriptor({owner:this.owner,family:'structured',kind:'structured-editor',claimedIntents:[INPUT_INTENT.PRINTABLE,INPUT_INTENT.EDITING,INPUT_INTENT.NAVIGATION],allowedGlobalCommands:[]});
  }
  descriptor(){return {id:'StructuredInputKeymapOwner.SettingsDescriptor',family:'structured',semanticOwner:this.owner,bindings:createFamilyKeymapDescriptor({id:'StructuredInputKeymapOwner.SettingsDescriptor',family:'structured',bindings:SETTINGS_BINDINGS.map(binding=>({...binding}))}).bindings.map((binding,index)=>({...binding,label:SETTINGS_BINDINGS[index].label})),contract:this.contract,owner:this.owner,policy:clone(this.policy),inputOwnership:this.inputOwnership,delegates:{global:this.globalInputKeymapOwner.owner,selection:this.selection.owner,clipboard:this.clipboard.owner,availability:this.commandAvailability.owner,mutation:this.mutationKernel.owner,transaction:this.transactionOwner.owner,commands:'SemanticCommandBus'},caretContract:STRUCTURED_CARET_BRIDGE_CONTRACT,shorthandContract:STRUCTURED_SHORTHAND_CONTRACT};}
  inputOwnershipDescriptor({allowedGlobalCommands=[],familyShortcut=false}={}){return createInputOwnershipDescriptor({owner:this.owner,family:'structured',kind:'structured-editor',claimedIntents:[INPUT_INTENT.PRINTABLE,INPUT_INTENT.EDITING,INPUT_INTENT.NAVIGATION,...(familyShortcut?[INPUT_INTENT.SHORTCUT]:[])],allowedGlobalCommands});}
  _receipt(kind,detail={}){const receipt={sequence:++this.sequence,kind,owner:this.owner,policyTag:this.contract.policyTag,...clone(detail)};this.receipts.push(receipt);return receipt;}
  _document(){const document=this.readDocument();if(!document?.id||!Array.isArray(document.blocks))throw Error('INVALID_STRUCTURED_INPUT_DOCUMENT');return document;}
  _block(blockId){return blockId?this.treeKernel.findRef(this._document().blocks,blockId)?.block||null:null;}
  _allocate(source='block',context:StructuredInputContext={}){if(typeof context.allocateBlockId==='function')return String(context.allocateBlockId({source,owner:this.owner})||'');if(this.allocateBlockId)return String(this.allocateBlockId({source,owner:this.owner})||'');return allocateStructuredBlockId(source,id=>!!this.treeKernel.findRef(this._document().blocks,id));}
  _globalReserved(globalResult){if(!globalResult)return false;if(globalResult.handled)return true;if(globalResult.suppressed&&globalResult.code!=='INPUT_OWNER_CLAIMS_INTENT')return true;return false;}
  _command(command,payload,event,{expectedAvailabilityOwner=this.commandAvailability.owner,kind='structural',suppressNative=false}={}){
    const earlyPrevented=suppressNative?preventOnce(event):false;
    const availability=this.commands.availability(command,payload);
    if(!availability.enabled)return {handled:false,suppressed:true,code:availability.code||'COMMAND_UNAVAILABLE',owner:this.owner,command,availability,preventDefaultApplied:earlyPrevented};
    if(expectedAvailabilityOwner&&availability.availabilityOwner!==expectedAvailabilityOwner)return {handled:false,suppressed:true,code:'CANONICAL_AVAILABILITY_OWNER_MISMATCH',owner:this.owner,command,availability,expectedAvailabilityOwner,preventDefaultApplied:earlyPrevented};
    const result=this.commands.execute(command,{...payload,route:'structured-keyboard',inputOwner:this.owner});
    if(result&&typeof result==='object'&&'ok' in result&&result.ok===false)return {handled:false,suppressed:true,code:'code' in result?String(result.code||'COMMAND_EXECUTION_FAILED'):'COMMAND_EXECUTION_FAILED',owner:this.owner,command,availability,result,preventDefaultApplied:earlyPrevented};
    const prevented=suppressNative?earlyPrevented:preventOnce(event),receipt=this._receipt(kind,{command,delegatedCommandOwner:availability.commandOwner,availabilityOwner:availability.availabilityOwner,preventDefaultApplied:prevented});
    const target=result?.meta?.focusId&&Number.isFinite(result.meta.focusOffset)?{blockId:result.meta.focusId,offset:result.meta.focusOffset,...result.meta.selection}:null;
    return {handled:true,suppressed:false,code:'STRUCTURED_COMMAND_DISPATCHED',owner:this.owner,command,availability,result,target,preventDefaultApplied:prevented,receipt};
  }
  _clipboardCommand(command,event,context:StructuredInputContext={}){
    const payload={mode:context.mode||'edit',payload:context.clipboardPayload,target:context.pasteTarget,index:context.pasteIndex,transport:context.clipboardTransport};
    const availability=this.commands.availability(command,payload);
    if(!availability.enabled)return {handled:false,suppressed:true,code:availability.code||'CLIPBOARD_COMMAND_UNAVAILABLE',owner:this.owner,command,availability};
    if(availability.commandOwner!==this.clipboard.owner)return {handled:false,suppressed:true,code:'CLIPBOARD_OWNER_MISMATCH',owner:this.owner,command,availability,expectedOwner:this.clipboard.owner};
    const result=this.commands.execute(command,{...payload,route:'structured-keyboard',inputOwner:this.owner});
    if(result&&typeof result==='object'&&'ok' in result&&result.ok===false)return {handled:false,suppressed:true,code:'code' in result?String(result.code||'CLIPBOARD_COMMAND_FAILED'):'CLIPBOARD_COMMAND_FAILED',owner:this.owner,command,availability,result};
    const prevented=preventOnce(event),receipt=this._receipt('clipboard',{command,delegatedCommandOwner:availability.commandOwner,availabilityOwner:availability.availabilityOwner,preventDefaultApplied:prevented});
    return {handled:true,suppressed:false,code:'STRUCTURED_CLIPBOARD_DELEGATED',owner:this.owner,command,delegatedOwner:this.clipboard.owner,availability,result,preventDefaultApplied:prevented,receipt};
  }
  _text(command,event,context,caret){return this._command(command,{mode:context.mode||'edit',blockId:caret.blockId,start:Math.min(caret.anchorOffset??caret.offset??0,caret.focusOffset??caret.offset??0),end:Math.max(caret.anchorOffset??caret.offset??0,caret.focusOffset??caret.offset??0),backward:(caret.anchorOffset??0)>(caret.focusOffset??0)},event,{kind:command,suppressNative:true});}
  _enter(event,context,caret){
    const block=this._block(caret.blockId),ref=block&&this.treeKernel.findRef(this._document().blocks,block.id);if(!ref)return {handled:false,suppressed:false,code:'BLOCK_REQUIRED',owner:this.owner};
    const meta=event.ctrlKey||event.metaKey;
    if(event.shiftKey&&!meta&&!event.altKey)return this._text('text.softBreak',event,context,caret);
    const title=!!context.parentTitle,child=meta&&(event.shiftKey||title),type=event.altKey||meta&&!event.shiftKey?'paragraph':block.type;
    const id=this._allocate(type,context),newBlock:any={id,type,dir:block.dir||'auto',align:'start'};
    if(type==='number'&&Number.isSafeInteger(block.listOrdinal+1))newBlock.listOrdinal=block.listOrdinal+1;
    if(type==='code')Object.assign(newBlock,{codeText:'',language:'text',languageMode:'AUTO',annotations:[]});
    else if(type==='toggle')Object.assign(newBlock,{title:'',titleHtml:'',open:true,children:[]});else newBlock.html='';
    const target=child?{kind:'gap',parentId:block.id,depth:ref.depth+1,index:0}:{kind:'gap',parentId:ref.parent?.id||null,depth:ref.depth,index:ref.index+1};
    return this._command('block.insert',{mode:context.mode||'edit',blockId:block.id,target,block:newBlock,type,presentation:{bookmark:{blockId:id,offset:0}}},event,{kind:child?'enter-first-child':'enter-sibling',suppressNative:true});
  }
  _tab(event,context,caret){const command=event.shiftKey?this.policy.tab.reverseCommand:this.policy.tab.forwardCommand;return this._command(command,{mode:context.mode||'edit',blockId:caret.blockId},event,{kind:event.shiftKey?'shift-tab':'tab',suppressNative:true});}
  _backspace(event,context,caret){if(!this.policy.backspace.structuralAtBlockStart||!caret.atStart||caret.anchorOffset!==caret.focusOffset)return {handled:false,suppressed:false,code:'BACKSPACE_NATIVE_TEXT_PASSTHROUGH',owner:this.owner};const block=this._block(caret.blockId);if(block?.type==='toggle'&&!String(caret.beforeText??'').trim()&&!String(caret.afterText??'').trim()&&!(block.children?.length)){return this._command('block.convert',{mode:context.mode||'edit',blockId:block.id,to:'paragraph',sourceHtml:'',sourceText:''},event,{kind:'backspace-empty-toggle'});}const ref=this.treeKernel.findRef(this._document().blocks,caret.blockId),previous=ref?.array[ref.index-1],offset=renderedInlineText(previous?.html||'').length,result=this._command('block.mergeBackward',{mode:context.mode||'edit',blockId:caret.blockId,plainText:String(caret.beforeText??'')+String(caret.afterText??'')},event,{kind:'backspace'});if(result.result?.meta?.mode==='merge')result.target={blockId:result.result.meta.focusId,offset};return result;}
  _delete(event,context,caret){if(!caret.atEnd||caret.anchorOffset!==caret.focusOffset)return {handled:false,suppressed:false,code:'DELETE_NATIVE_TEXT_PASSTHROUGH',owner:this.owner};const block=this._block(caret.blockId);if(block?.type==='toggle'&&!String(caret.beforeText??'').trim()&&!(block.children?.length))return this._command('block.convert',{mode:context.mode||'edit',blockId:block.id,to:'paragraph',sourceHtml:'',sourceText:''},event,{kind:'delete-empty-toggle'});const result=this._command('block.mergeForward',{mode:context.mode||'edit',blockId:caret.blockId},event,{kind:'delete'});if(result.result?.meta?.mode==='merge')result.target={blockId:caret.blockId,offset:caret.offset};return result;}
  _navigation(event,context,caret){if(!this.policy.navigation.crossBlockArrows)return {handled:false,suppressed:false,code:'NAVIGATION_POLICY_PASSTHROUGH',owner:this.owner};const target=this.caret.navigationTarget(event.key,caret);if(!target)return {handled:false,suppressed:false,code:'NAVIGATION_NATIVE_PASSTHROUGH',owner:this.owner};const selection=this.selection.selectInlineRange({blockId:target.blockId,anchorOffset:target.offset,focusOffset:target.offset});const prevented=preventOnce(event),receipt=this._receipt('navigation',{key:event.key,fromBlockId:target.fromBlockId,toBlockId:target.blockId,offset:target.offset,selectionOwner:selection.owner,preventDefaultApplied:prevented});return {handled:true,suppressed:false,code:'STRUCTURED_NAVIGATION_DELEGATED',owner:this.owner,selectionOwner:this.selection.owner,selection,target,preventDefaultApplied:prevented,receipt};}
  _shorthand(event,context,caret){
    if(!this.policy.shorthand.enabled||event.shiftKey||caret.anchorOffset!==caret.focusOffset)return null;
    const block=this._block(caret.blockId);
    if(!block)return null;
    const shorthand=resolveStructuredShorthand({key:event.key,beforeText:caret.beforeText,afterText:caret.afterText,blockType:block.type,compositionActive:this.caret.snapshot().compositionActive});
    if(!shorthand)return null;
    const {to,headingLevel,listOrdinal,sourceText}=shorthand;
    const sourceHtml=caret.afterHtml||'';
    // A raw code block cannot retain arbitrary inline markup on conversion.
    if(to==='code'&&/<(?!br\b|bdi\b)[a-z][^>]*>/i.test(sourceHtml))return null;
    return this._command('block.convert',{mode:context.mode||'edit',blockId:block.id,to,sourceHtml,sourceText,headingLevel,listOrdinal,focusOffset:0},event,{kind:'shorthand'});
  }
  _inlineShorthand(event,context,caret){
    if(!this.policy.shorthand.enabled||caret.anchorOffset!==caret.focusOffset||event.getModifierState?.('AltGraph'))return null;
    const block=this._block(caret.blockId);
    if(!block||block.type==='code')return null;
    const inline=resolveInlineShorthand(caret.beforeText,caret.afterText,event.key);
    if(!inline)return null;
    const document=(context.target as Node)?.ownerDocument;
    if(document?.getSelection()?.anchorNode?.parentElement?.closest('a,code,pre,[data-cep-math]'))return null;
    return this._command('text.inlineShorthand',{mode:context.mode||'edit',blockId:block.id,inline,
      expectedText:caret.beforeText+caret.afterText},event,{kind:'inline-shorthand'});
  }
  handleCompositionStart(event:Partial<CompositionEvent>={},context:StructuredInputContext={}){const snapshot=context.caret?this.caret.capture(context.caret):this.caret.snapshot();this.caret.compositionStart(event.data??context.data??'');return {handled:false,suppressed:false,code:'IME_COMPOSITION_STARTED',owner:this.owner,caret:snapshot};}
  handleCompositionUpdate(event:Partial<CompositionEvent>={},context:StructuredInputContext={}){this.caret.compositionUpdate(event.data??context.data??'');return {handled:false,suppressed:false,code:'IME_COMPOSITION_UPDATED',owner:this.owner};}
  handleCompositionEnd(event:Partial<CompositionEvent>={},context:StructuredInputContext={}){this.caret.compositionEnd(event.data??context.data??'');return {handled:false,suppressed:false,code:'IME_COMPOSITION_ENDED',owner:this.owner};}
  handleKeydown(event:Partial<KeyboardEvent>={},context:StructuredInputContext={}){
    if(this._globalReserved(context.globalResult))return {handled:false,suppressed:true,code:'GLOBAL_ROUTE_RESERVED',owner:this.owner,globalOwner:this.globalInputKeymapOwner.owner,globalResult:context.globalResult};
    if(isCompositionEvent(event)||this.caret.snapshot().compositionActive)return {handled:false,suppressed:false,code:'IME_COMPOSITION_PASSTHROUGH',owner:this.owner,compositionSafe:true};
    const suppliedCaret=context.caret||this.caret.snapshot(),caret=suppliedCaret.blockId?this.caret.capture(suppliedCaret):suppliedCaret;
    const chord=chordFor(event),historyCommand=HISTORY_CHORDS[chord],clipboardCommand=CLIPBOARD_CHORDS[chord];
    if(historyCommand)return this._command(historyCommand,{mode:context.mode||'edit'},event,{kind:historyCommand==='history.undo'?'history-undo':'history-redo',suppressNative:true});
    if(clipboardCommand&&this.policy.clipboard.keyboardDelegation)return this._clipboardCommand(clipboardCommand,event,context);
    // Native selection and visual-line/BIDI movement stay with the editable DOM.
    // Only the Owner-selected Ctrl vertical chord crosses visible blocks.
    if(event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&['ArrowUp','ArrowDown'].includes(event.key))return this._navigation(event,context,caret);
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&(event.code==='Space'||event.key===' '))return this._text(event.shiftKey?'text.outdent':'text.indent',event,context,caret);
    if(event.key==='Enter')return this._enter(event,context,caret);
    if((event.ctrlKey||event.metaKey||event.altKey)&&!clipboardCommand)return {handled:false,suppressed:false,code:'GLOBAL_SHORTCUT_DELEGATED',owner:this.owner,globalOwner:this.globalInputKeymapOwner.owner,chord:isMacChord(event)?chord:chordFor(event)};
    if(event.key==='Tab')return this._tab(event,context,caret);
    if(event.key==='Backspace')return this._backspace(event,context,caret);
    if(event.key==='Delete')return this._delete(event,context,caret);
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return {handled:false,suppressed:false,code:'NAVIGATION_NATIVE_PASSTHROUGH',owner:this.owner};
    const shorthand=this._shorthand(event,context,caret);if(shorthand)return shorthand;
    const inline=this._inlineShorthand(event,context,caret);if(inline)return inline;
    return {handled:false,suppressed:false,code:'STRUCTURED_NATIVE_INPUT_PASSTHROUGH',owner:this.owner};
  }
}
