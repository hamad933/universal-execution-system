import {beginStructuralViewportMutation,commitStructuralViewportMutation,finishStructuralViewportMutation,activeStructuralViewportMutation,resumeStructuralViewportMutation,bindEditorCaretFollow,editorCaretVisible,revealEditorCaret,revealViewportTarget,viewportIntentEpoch} from '../global/viewport-intent.js';
import type {ContentPaneRequest,ContentPaneHandle} from './content-pane.js';
import {bindStructuredImages,chooseStructuredImage,confirmClipboardAssets,isStructuredImageFile,loadStructuredImageFile,renderStructuredImage,resolvePortableClipboardImages,structuredImageImportMessage} from './image.js';
import type {StructuredBlock} from '../structured.js';
import {createStructuredTable} from './table.js';
import {readDelimitedTable,readStructuredHTML} from './table-clipboard.js';
import {potentialClipboardMarkdown,clipboardHTMLIsSourceWrapper,readAutomaticMarkdownClipboard} from './markdown-clipboard.js';
import {structuredPasteMode,dispatchStructuredPaste,readStructuredSystemPaste,settleStructuredPaste,settleClipboardPresentation,attemptClipboardPresentation,structuredClipboardRichMode,watchStructuredPaste,isStructuredPasteGesture,readPendingStructuredCopy} from './clipboard-intent.js';
import {bindStructuredTables} from './table-presentation.js';
import {CollectionMarqueeInteractionBridge,structuredBlockSideGutter} from '../collection/collection-marquee-bridge.js';
import {revealStructuredTablePath,resolveStructuredTablePath} from './table-row-window.js';
import {setLegacyBlocks} from './legacy-document-projection.js';
import {executeStructuredSelectionAction} from './action-surfaces/selection-action.js';
import {inlineText,inlineOffset,inlinePoint,ensureInlineCaret,placePlainTypingCaret,clearPlainTypingCaret} from './inline-position.js';
import {captureEditorViewport,captureEditorRenderViewport,editorViewportMoved,restoreEditorViewport,restoreEditorRenderViewport,settleEditorBlockPasteViewport,captureStructuredCutBoundary,commitStructuredCutBoundary,cancelStructuredCutBoundary,settleStructuredCutBoundary} from './viewport-anchor.js';
import {disposeStructuredMeasuredPaint} from './presentation-bridge.js';
import {toggleTitleMarkup} from './rich-content.js';
import {mountCanonicalBlockMenu} from './action-surfaces/canonical-block-menu.js';
import {renderTextSelectionToolbar,renderTextSelectionColorSwatches,StructuredActionSurfacePresentationHost} from './action-surfaces/presentation-host.js';
import {writeSystemClipboard,assertStructuredImageCutProjection,structuralClipboardKey,nativeClipboardKeyFallback,pendingStructuredSystemCopy} from '../global/system-clipboard.js';
import {hasStructuredNativeCustody} from '../global/clipboard-custody.js';
import {SemanticCommandBus} from '../global/commands.js';
import {eventTargetElement} from '../global/input-ownership-contract.js';
import {StructuredSurfaceHost as CanonicalStructuredSurfaceHost} from './surface-host.js';
import {StructuredDocumentDomainAdapter} from '../structured.js';
import {readEditableCodeText,refreshEditableCodeDecoration,scheduleEditableCodeDecoration,replaceCodeRangeWithAnnotations,scheduleStructuredCodeFocusLine,clearStructuredCodeFocusLine} from './code-block.js';
import {normalizeStructuredClipboardText,inspectStructuredClipboardIntent,retainStructuredClipboardIntent,recoverStructuredClipboardPortable,CEP_STRUCTURED_CLIPBOARD_MIME} from './clipboard-owner.js';
import {losslessJson} from './json-text.js';
import {productText as T,structuredBlockLabel} from '../global/preferences/language-policy.js';
import {refreshPlatformInputDirection,PLATFORM_DIRECTION_CHANGED} from '../contracts/platform-input-direction-bridge.js';
import {mountContextualCompletion} from '../global/contextual-completion.js';
import {createLocalPersistenceClient} from '../../adapters/persistence/local-persistence-client.js';
const clone=value=>structuredClone(value);
const uiQuery=<T extends HTMLElement=HTMLElement>(selector:string,root:ParentNode=document):T|null=>root.querySelector<T>(selector);
const uiQueryAll=<T extends HTMLElement=HTMLElement>(selector:string,root:ParentNode=document)=>root.querySelectorAll<T>(selector);
const targetElement=(target:EventTarget|null):HTMLElement|null=>eventTargetElement(target) as HTMLElement|null;
function escapeAttribute(value){return String(value??'').replace(/[&<>"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[char]));}
/** Follow one committed creation, across actual layout settlement. This is
 * deliberately not a permanent scroll follower: newer input, selection,
 * activation, revision or focus cancels it, and all observers are bounded. */
function settleStructuredCreationCamera(root,adapter,block,{current,focusId=block.type==='table'?block.children?.[0]?.children?.[0]?.id||block.id:block.id,focusOffset=0,immediate=false,focus=true,clipboard=false,onPresentation=null}){
  const doc=root.ownerDocument,win=doc.defaultView,initialFocus=doc.activeElement;
  const findRow=id=>Array.from(root.querySelectorAll('[data-structured-block-id="'+CSS.escape(id)+'"]')).find(row=>(row.closest('[data-unified-editor],[data-structured-surface-owner]')||root)===root);
  const ownEditable=row=>row&&Array.from(row.querySelectorAll('[contenteditable=true][data-structured-editable],[contenteditable=true][data-editable-block]')).find(e=>e.closest('[data-structured-block-id]')===row);
  let focusTarget=null,waitingImage=null,stopWatch=null,needsGeometryFrame=false,pass=0;
  let operation=activeStructuralViewportMutation(root),presentationState='pending';
  const report=shown=>{presentationState=shown?'settled':'pending';onPresentation?.(presentationState);};
  const logicalCurrent=()=>{
    if(!current())return false;
    const active=doc.activeElement,selection=doc.getSelection();
    if(focusTarget?.isConnected){
      return active===focusTarget&&(!focusTarget.isContentEditable||(selection?.isCollapsed&&focusTarget.contains(selection.focusNode)&&inlineOffset(focusTarget,selection.focusNode,selection.focusOffset)===focusOffset&&focusTarget.dataset.composing!=='true'));
    }
    return focusTarget?active===doc.body:active===initialFocus||active===doc.body;
  };
  const activeCurrent=()=>logicalCurrent()&&(!operation||activeStructuralViewportMutation(root)===operation);
  // Compare the target with each actual scrollport, not the changing
  // dimensions of unrelated ancestors or the whole virtualized table.
  // Far-offscreen content inside a table can be realized immediately;
  // the containing document must not chase provisional row measurements.
  const samples=new WeakMap();
  const reveal=(target,options)=>{
    const table=target.closest('.structured-table-viewport');
    let virtual=false;
    for(let n=table;n&&root.contains(n);n=n.parentElement)if(n.matches('.structured-table-viewport')&&(n.dataset.tableWindow!==undefined||n.dataset.tableColumnWindow!==undefined)){virtual=true;break;}
    if(!virtual)return revealViewportTarget(target,{scope:root,...options});
    return revealViewportTarget(target,{scope:root,...options,margin:0,settleOwner:(owner,r,port)=>{
      const mutation=activeStructuralViewportMutation(root),before=mutation?.beforePorts.get(owner);
      // The outer extent of an existing, capped virtual table must not be
      // inferred from its provisional remount. A change within that table
      // does not itself grow the surrounding document's scrollable extent.
      const oldTable=mutation?.beforeTable;
      let sameTable=null;
      for(let n=table;n&&root.contains(n);n=n.parentElement)if(n.matches('.structured-table-viewport')&&n.parentElement?.dataset.structuredTable===oldTable?.id){sameTable=n;break;}
      // An existing virtual table can expose a distant provisional row or
      // a temporary exterior extent while its column and row windows remount.
      // A far provisional box in that same table is not proof of a far target.
      const combined=sameTable?.dataset.tableWindow!==undefined&&sameTable?.dataset.tableColumnWindow!==undefined;
      const far=!combined&&mutation?.kind!=='move'&&owner.matches('.structured-table-viewport')&&(r.top-port.bottom>=port.bottom-port.top||port.top-r.bottom>=port.bottom-port.top||r.left-port.right>=port.right-port.left||port.left-r.right>=port.right-port.left);
      // For a capped existing table, a changed exterior extent at unchanged
      // client dimensions is provisional overflow from projection, not a
      // semantic change of the enclosing document. Do not let that state
      // authorize inner or outer movement. A genuinely distant new line
      // retains its direct reveal; a hit-tested drop never uses that bypass.
      // A source already clipped at capture can legitimately produce an
      // offscreen new sibling (e.g. Enter after a long cell paragraph).
      // Keep the stability gate, but do not require its enclosing extent
      // to return to the old value before the necessary reveal.
      const clippedSourceCreation=mutation?.kind==='create'&&mutation.beforeSourceClipped;
      // Enter retains the same capped table and its source row. A changing exterior
      // extent is a provisional projection, even when the source was clipped or
      // the target's temporary rectangle is far away. Other insertion routes can
      // genuinely introduce a new offscreen structure and retain direct reveal.
      const keyboardCreation=mutation?.inputRoute==='enter';
      if((keyboardCreation||!far&&!clippedSourceCreation)&&sameTable&&Math.abs(sameTable.clientHeight-oldTable.height)<=1&&Math.abs(sameTable.clientWidth-oldTable.width)<=1){
        for(const [outer,snapshot] of mutation.beforePorts){
          if(!outer.isConnected||!outer.contains(sameTable)||outer===sameTable||outer.matches('.structured-table-viewport'))continue;
          if(outer.clientHeight===snapshot.clientHeight&&outer.clientWidth===snapshot.clientWidth&&(Math.abs(outer.scrollHeight-snapshot.height)>1||Math.abs(outer.scrollWidth-snapshot.width)>1)){needsGeometryFrame=true;return false;}
        }
      }
      const values=[r.top-port.top,r.bottom-port.top,r.left-port.left,r.right-port.left,port.bottom-port.top,port.right-port.left,owner.scrollTop,owner.scrollLeft,owner.scrollHeight,owner.scrollWidth];
      const key=values.map(v=>Math.round(v*2)/2).join(':');
      const prior=samples.get(owner),stable=prior?.key===key&&prior.pass!==pass;
      samples.set(owner,{key,pass});
      if(stable||far&&!keyboardCreation)return true;
      needsGeometryFrame=true;return false;
    }});
  };
  const settle=()=>{
    pass++;needsGeometryFrame=false;
    if(!activeCurrent())return null;
    const realize=id=>{
      const state=resolveStructuredTablePath(root,adapter.structurePath(id));
      if(state.status==='pending')needsGeometryFrame=true;
      return state.status==='mounted'?findRow(id):null;
    };
    let inserted=findRow(block.id);
    if(!inserted)inserted=realize(block.id);
    if(!inserted||!activeCurrent()){report(false);return null;}
    let focusRow=focusId===block.id?inserted:findRow(focusId);
    if(!focusRow&&focusId!==block.id)focusRow=realize(focusId);
    const editable=ownEditable(focusRow);
    if(focus&&(!focusTarget?.isConnected||editable&&focusTarget!==editable)){
      focusTarget=editable||inserted.querySelector('[data-structured-object-trigger=image]')||root;
      focusTarget.focus({preventScroll:true});
      if(editable&&doc.activeElement===editable){
        ensureInlineCaret(editable);
        const point=inlinePoint(editable,focusOffset),range=doc.createRange();
        range.setStart(point.node,point.offset);range.collapse(true);
        const native=doc.getSelection();native?.removeAllRanges();native?.addRange(range);
      }
    }
    if(focus&&editable&&doc.activeElement===editable){
      report(editorCaretVisible(editable)||reveal(editable,{caret:true}));
      return editable;
    }
    const imageFrame=block.type==='image'?inserted.querySelector('.structured-image-frame'):null;
    if(imageFrame){
      const image=imageFrame.querySelector('img');
      if(image&&!image.complete&&image!==waitingImage){
        waitingImage=image;
        image.addEventListener('load',()=>{
          if(!logicalCurrent()||waitingImage!==image||!image.isConnected)return;
          if(operation&&activeStructuralViewportMutation(root)!==operation){
            const resumed=resumeStructuralViewportMutation(operation);if(!resumed)return;operation=resumed;
          }
          if(activeCurrent())watch();
        },{once:true});
        // Only the explicitly created image is allowed to escape lazy loading.
        image.loading='eager';
      }
      const bounds=imageFrame.getBoundingClientRect();
      report(bounds.width>0&&bounds.height>0?reveal(imageFrame,{imageLead:true,semanticBlock:clipboard}):reveal(inserted,{blockStart:true,semanticBlock:clipboard}));
      return imageFrame;
    }
    report(reveal(inserted,{blockStart:true,semanticBlock:clipboard,margin:clipboard?undefined:0}));
    return inserted;
  };
  const watch=()=>{
    stopWatch?.();
    if(!activeCurrent())return;
    let closed=false,frame=0,timer=0,followUp=2;
    const events=new win.AbortController(),observed=new Set();
    let resize=null,mutation=null;
    const stop=()=>{
      if(closed)return;
      closed=true;if(frame)win.cancelAnimationFrame(frame);if(timer)win.clearTimeout(timer);
      events.abort();resize?.disconnect();mutation?.disconnect();
    };
    stopWatch=stop;
    const schedule=()=>{
      if(closed)return;
      if(!activeCurrent()){stop();return;}
      if(!frame)frame=win.requestAnimationFrame(tick);
    };
    const observe=target=>{
      if(!resize)return;
      const next=new Set();
      for(let node=root;node;node=node.parentElement)next.add(node);
      for(let node=target;node&&root.contains(node);node=node.parentElement)next.add(node);
      for(const node of observed)if(!next.has(node)){resize.unobserve(node);observed.delete(node);}
      for(const node of next)if(!observed.has(node)){resize.observe(node);observed.add(node);}
    };
    const tick=()=>{
      frame=0;
      if(!activeCurrent()){stop();return;}
      const target=settle();
      if(!activeCurrent()){stop();return;}
      observe(target);
      if(followUp>0||needsGeometryFrame){if(followUp>0)followUp--;schedule();}
    };
    resize=new win.ResizeObserver(schedule);observe(null);
    mutation=new win.MutationObserver(schedule);
    mutation.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','hidden']});
    const options={capture:true,passive:true,signal:events.signal};
    const cancelUser=event=>{if(event.isTrusted)stop();};
    for(const type of ['pointerdown','wheel','touchstart','keydown','beforeinput'])doc.addEventListener(type,cancelUser,options);
    doc.addEventListener('scroll',event=>{
      const node=event.target;
      if(node===doc||node?.contains?.(root)||root.contains(node))schedule();
    },options);
    for(const type of ['load','transitionend','animationend'])root.addEventListener(type,schedule,options);
    win.addEventListener('resize',schedule,options);
    // A bounded lifecycle, not a fixed frame-count assumption. Late image
    // decode may rearm only with a current operation or one fresh, owned late lease.
    timer=win.setTimeout(()=>{if(onPresentation&&logicalCurrent()&&presentationState!=='settled')onPresentation('failed');stop();},1800);
    schedule();
  };
  if(immediate)settle();
  watch();
}
function beginClipboardCamera(root,adapter,viewport,origin){
 return attemptClipboardPresentation(root,()=>!viewport||editorViewportMoved(viewport)?null:beginStructuralViewportMutation(root,adapter,'paste',origin||null));
}
function finishClipboardCamera(root,operation){
 return attemptClipboardPresentation(root,()=>finishStructuralViewportMutation(operation));
}
function commitClipboardCamera(root,operation,id,current){
 const owned=attemptClipboardPresentation(root,()=>current()?commitStructuralViewportMutation(operation,id):null);
 if(!owned)finishClipboardCamera(root,operation);
 return owned;
}
function settleOwnedClipboardPaste(root,adapter,operation,id,current){
 if(!current())return 'superseded';
 if(!operation){
  if(!root.dataset.clipboardPresentationPreparationError)return 'superseded';
  // Recover only presentation; the exact inserted identity is already committed.
  const row=Array.from(root.querySelectorAll('[data-structured-block-id="'+CSS.escape(id)+'"]')).find(el=>(el.closest('[data-unified-editor],[data-structured-surface-owner]')||root)===root);
  if(!row)return false;
  root.focus({preventScroll:true});
  return revealViewportTarget(row,{scope:root,blockStart:true,semanticBlock:true});
 }
 if(activeStructuralViewportMutation(root)!==operation)return 'superseded';
 const block=adapter.findBlockRef(id)?.block;if(!block)return false;
 root.focus({preventScroll:true});
 const selectionKey=JSON.stringify(adapter.selectedFragmentIdentity());
 const stillCurrent=()=>current()&&JSON.stringify(adapter.selectedFragmentIdentity())===selectionKey;
 let initial='pending',returned=false;
 const report=state=>{initial=state;if(returned&&stillCurrent())settleClipboardPresentation(root,()=>state==='settled'?true:state==='failed'?false:state);};
 settleStructuredCreationCamera(root,adapter,block,{current:stillCurrent,immediate:true,focus:false,clipboard:true,onPresentation:report});
 returned=true;
 return initial==='settled'?true:initial==='failed'?false:initial;
}
async function writeStructuredClipboardCopy(root,projection){
  root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardError;
  try{
    const receipt=await writeSystemClipboard(projection);if(receipt?.ok!==true)throw Error('SYSTEM_CLIPBOARD_UNCONFIRMED');
    root.dataset.clipboardReceipt=receipt.mode==='plain-fallback'?'SYSTEM_CLIPBOARD_PLAIN_FALLBACK':'SYSTEM_CLIPBOARD_WRITTEN';root.dataset.clipboardSerializer=projection.serializerOwner;
    if(receipt.mode==='plain-fallback')root.ownerDocument.defaultView?.CEPFoundation?.workspace?.status(T('نُسخ النص دون التنسيق.','Copied plain text; formatted clipboard unavailable.'),'error');
    return receipt;
  }catch(error){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=String(error?.message||error);throw error;}
}
/**
 * Canonical structured editor, shared by Library and every eligible consumer.
 * Before Wave4 attaches the canonical input owner, the initial bootstrap render remains minimal;
 * the first post-Wave4 preference/render pass atomically cuts over to the shared Structured host.
 * The adapter supplies identity, permissions and domain persistence only.
 */
type DonorEditorState={selectedBlock?:string|null;dirty?:boolean;committedRevision?:string;[key:string]:unknown};
export type DonorHostState={surface:{mode:string};editor:DonorEditorState};
type DonorHostOptions={
 openInsertionChooser?:((input:Record<string,unknown>)=>unknown)|null;
 openActionSurface?:((input:{host:CanonicalStructuredSurfaceHost;blockId:string;invoker?:EventTarget|null;root?:HTMLElement;multi?:boolean;inline?:boolean;editLink?:boolean;linkHref?:string;objectPane?:ContentPaneRequest})=>unknown)|null;
 root?:HTMLElement|null;title?:HTMLElement|null;canonicalHost?:CanonicalStructuredSurfaceHost|null;
 preferences?:(()=>{richPaste?:boolean;clipboardMode?:string;[key:string]:unknown})|null;
 onSave?:(()=>unknown)|null;
 onSelectionChange?:((blockId:string)=>void)|null;
 onChange?:((documentState:ReturnType<StructuredDocumentDomainAdapter['snapshot']>)=>void)|null;
};
export class UnifiedEditor {
  declare boundContentIdentity:string;
  projectedDocumentActivation=0;
  private pendingContentInputs=new WeakSet<HTMLElement>();
  declare adapter:StructuredDocumentDomainAdapter;
  projectedDocumentToken:string|null=null;
  renderedPresentationKey:string|null=null;
  renderedChromeKey:string|null=null;
  renderedTextAppearanceKey:string|null=null;
  renderedDocumentIdentity:object|null=null;
  onSave:(()=>unknown)|null=null;
  onSelectionChange:((blockId:string)=>void)|null=null;
  declare state:DonorHostState;
  declare contentRoot:HTMLElement|null;
  declare titleRoot:HTMLElement|null;
  declare root:HTMLElement|null;
  declare boundRoot:HTMLElement|null;
  declare openActionSurface:NonNullable<DonorHostOptions['openActionSurface']>|null;
  declare openInsertionChooser:NonNullable<DonorHostOptions['openInsertionChooser']>|null;
  declare canonicalHost:CanonicalStructuredSurfaceHost|null;
  declare preferences:NonNullable<DonorHostOptions['preferences']>|null;
  declare onChange:NonNullable<DonorHostOptions['onChange']>|null;
  declare suppressContentCommit:boolean;
  declare contentListeners:AbortController|null;
  declare titleListeners:AbortController|null;
  declare boundTitle:HTMLElement|null;
  declare titlePresentation:(()=>{value:string;onInput:(value:string)=>void;onBlur?:()=>unknown}|null)|null;constructor(adapter:StructuredDocumentDomainAdapter,state:DonorHostState,{openInsertionChooser=null,openActionSurface=null,root=null,title=null,titlePresentation=null,canonicalHost=null,preferences=null,onChange=null,onSelectionChange=null,onSave=null}:DonorHostOptions & {titlePresentation?:(()=>{value:string;onInput:(value:string)=>void;onBlur?:()=>unknown}|null)|null}={}){this.adapter=adapter;this.titlePresentation=titlePresentation;this.contentRoot=root;this.titleRoot=title;this.openActionSurface=openActionSurface;this.preferences=preferences;this.onChange=onChange;this.onSelectionChange=onSelectionChange;this.onSave=onSave;this.state=state;this.openInsertionChooser=openInsertionChooser;this.canonicalHost=canonicalHost;this.root=null;this.boundRoot=null;this.contentListeners=null;this.titleListeners=null;this.boundTitle=null;this.suppressContentCommit=false;}
  _canonical(){
    if(this.canonicalHost)return this.canonicalHost;
    const input=this.adapter.inputKeymapOwner,commands=input?.commands,globalInputKeymapOwner=input?.globalInputKeymapOwner;
    if(!input||!(commands instanceof SemanticCommandBus)||!globalInputKeymapOwner)return null;
    this.canonicalHost=new CanonicalStructuredSurfaceHost({adapter:this.adapter,commands,globalInputKeymapOwner,mode:this.state.surface.mode});
    return this.canonicalHost;
  }
  _syncState(blockId=null,documentState=this.adapter.transactionOwner.readonlySnapshot()){
    const selection=blockId?null:this.adapter.selectedFragmentIdentity?.();
    const {blocks,...metadata}=documentState;
    const editor=this.state.editor;
    Object.assign(editor,metadata,{selectedBlock:blockId||selection?.blockIds?.[0]||editor.selectedBlock||null,
      dirty:this.adapter.transactionDescriptor?.().dirty??editor.dirty??false,committedRevision:this.adapter.committedRevision});
    setLegacyBlocks(editor,blocks);
    this.onChange?.(documentState);return documentState;
  }
  _blockRef(id:string){return this.adapter.withProjectionRead(()=>this.adapter.findBlockRef(id));}
  _caretContext(editable,blockId){
    const text=editable?inlineText(editable):'',selection=editable?.ownerDocument?.defaultView?.getSelection?.();let start=0,end=0,backward=false,beforeHtml='',afterHtml='';
    if(selection?.rangeCount){const range=selection.getRangeAt(0);backward=selection.anchorNode===range.endContainer&&selection.anchorOffset===range.endOffset;if(editable.contains(range.startContainer)&&editable.contains(range.endContainer)){const before=range.cloneRange(),after=range.cloneRange();before.selectNodeContents(editable);before.setEnd(range.startContainer,range.startOffset);after.selectNodeContents(editable);after.setStart(range.endContainer,range.endOffset);start=inlineOffset(editable,range.startContainer,range.startOffset);end=inlineOffset(editable,range.endContainer,range.endOffset);const a=editable.ownerDocument.createElement('div'),b=editable.ownerDocument.createElement('div');a.append(before.cloneContents());b.append(after.cloneContents());beforeHtml=a.innerHTML;afterHtml=b.innerHTML;}}
    return {blockId,parentTitle:editable?.classList.contains('toggle-title')===true,offset:start,anchorOffset:backward?end:start,focusOffset:backward?start:end,beforeText:text.slice(0,start),afterText:text.slice(end),beforeHtml,afterHtml,atStart:start===0,atEnd:end===text.length,target:editable};
  }
  _commitEditable(editable){
    if(!editable||this.state.surface.mode!=='edit')return {ok:true,changed:false};
    if(editable.dataset.composing==='true')throw Error('NOTE_INPUT_COMPOSITION_IN_PROGRESS');
    // A rendered projection can normalize markup or be superseded by a command.
    // Blur/Save may flush genuine pending input, never write an untouched DOM
    // projection back over newer canonical formatting or provider state.
    if(!this.pendingContentInputs.has(editable))return {ok:true,changed:false};
    const row=editable.closest('[data-structured-block-id]'),blockId=row?.getAttribute('data-structured-block-id');if(!blockId)return {ok:false};
    const block=this._blockRef(blockId)?.block;if(!block)return {ok:false,code:'STALE_EDITABLE_TARGET'};
    const host=this._canonical();
    let patch;
    if(block.type==='code')patch={codeText:readEditableCodeText(editable)};
    else{
      const box=editable.cloneNode(true) as HTMLElement;
      clearPlainTypingCaret(box);
      box.querySelectorAll('[data-caret-sentinel]').forEach(node=>node.remove());
      patch={html:box.innerHTML};
      if(block.type==='toggle'){
        const titleHtml=this.adapter.richContentOwner.sanitizeInline(box.innerHTML).html;
        box.innerHTML=titleHtml;
        patch={title:inlineText(box),titleHtml};
      }
    }
    const result=host.updateContent(blockId,patch,{readonlyProjection:true});
    if(result?.ok){
      this.pendingContentInputs.delete(editable);
      if(result.changed){
        host.refreshDerivedTables([row],result.document);
        this._syncState(blockId,result.document);
      }
    }
    return result;
  }
  flushInput(){
    if(this.adapter.inputKeymapOwner?.caret.snapshot().compositionActive)throw Error('NOTE_INPUT_COMPOSITION_IN_PROGRESS');
    const active=document.activeElement;if(this.state.surface.mode!=='edit'||!active)return {ok:true,changed:false};
    if(active===this.titleRoot){if((active as HTMLElement).dataset.composing==='true')throw Error('NOTE_INPUT_COMPOSITION_IN_PROGRESS');const presentation=this.titlePresentation?.();if(presentation){presentation.onInput(active.textContent||'');return {ok:true,presentationOnly:true};}const result=this.adapter.updateTitle(active.textContent||'');this._syncState();return result;}
    if(this.root?.contains(active)&&active.matches('[data-structured-editable],[data-editable-block]'))return this._commitEditable(active);
    return {ok:true,changed:false};
  }
  _restoreClipboardCaret(blockId:string,offset:number,selectionRange:any=null,reveal=true,plainTyping=false){
    const editable=Array.from(this.root?.querySelectorAll<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"] [data-structured-editable], [data-block-id="${CSS.escape(blockId)}"] [data-editable-block]`)||[]).find(element=>element.closest('[data-block-id]')?.getAttribute('data-block-id')===blockId);
    if(!editable){const row=this.root?.querySelector('[data-structured-block-id="'+CSS.escape(blockId)+'"]');return row&&reveal?revealViewportTarget(row,{scope:this.root}):!reveal;}editable.focus({preventScroll:true});
    if(selectionRange&&Number.isInteger(selectionRange.anchorOffset)&&Number.isInteger(selectionRange.focusOffset)){const projected=this.adapter.selectionDOMBridge.projectInlineRange({blockId,anchorOffset:selectionRange.anchorOffset,focusOffset:selectionRange.focusOffset},{resolveEditable:()=>editable,surfaceRoot:this.root});if(projected){const selection=editable.ownerDocument.defaultView.getSelection(),backward=selectionRange.anchorOffset>selectionRange.focusOffset;selection.setBaseAndExtent(backward?projected.endContainer:projected.startContainer,backward?projected.endOffset:projected.startOffset,backward?projected.startContainer:projected.endContainer,backward?projected.startOffset:projected.endOffset);return !reveal||revealEditorCaret(this.root);}}
    ensureInlineCaret(editable);
    if(plainTyping){placePlainTypingCaret(editable,offset);return !reveal||revealEditorCaret(this.root);}
    const doc=editable.ownerDocument,point=inlinePoint(editable,offset),range=doc.createRange();range.setStart(point.node,point.offset);range.collapse(true);const selection=doc.defaultView?.getSelection();selection?.removeAllRanges();selection?.addRange(range);return !reveal||revealEditorCaret(this.root);
  }
  _bindCanonicalContent(root:HTMLElement,host){
    const bindingIdentity=JSON.stringify([this.adapter.identity().id,this.adapter.transactionOwner.activeDocumentGeneration]);
    if(this.boundRoot===root&&this.boundContentIdentity===bindingIdentity)return;
    this.boundContentIdentity=bindingIdentity;
    this.contentListeners?.abort();
    this.contentListeners=new AbortController();
    this.boundRoot=root;
    bindEditorCaretFollow(root,this.contentListeners.signal);
    const pasteSignal=this.contentListeners.signal;
    let pasteTail:Promise<any>|null=null,pasteDestinations=0;
    const discardQueuedFocus=()=>{pasteDestinations++;};
    root.addEventListener('pointerdown',discardQueuedFocus,{capture:true,signal:pasteSignal});
    root.addEventListener('input',discardQueuedFocus,{capture:true,signal:pasteSignal});
    root.addEventListener('keydown',event=>{
      const key=event.key?.toLowerCase();
      if(!((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&key==='v')&&!['control','meta','shift','alt'].includes(key))discardQueuedFocus();
    },{capture:true,signal:pasteSignal});
    const trackPaste=(completion:Promise<any>)=>{
      pasteTail=completion;
      void completion.finally(()=>{if(pasteTail===completion)pasteTail=null;}).catch(()=>undefined);
    };
    root.addEventListener('paste',event=>{
      if(!isStructuredPasteGesture(event)||event.defaultPrevented||!event.clipboardData||this.adapter.readOnly||this.state.surface.mode!=='edit')return;
      const source=targetElement(event.target),doc=root.ownerDocument;
      if(!source||source.closest('[data-unified-editor]')!==root||source.closest('input,textarea,select,[data-input-owner],.xterm'))return;
      const pendingCopy=event.isTrusted?pendingStructuredSystemCopy():null;
      if(!pasteTail&&!pendingCopy){
        trackPaste(watchStructuredPaste(event));
        setTimeout(()=>{if(!event.defaultPrevented)settleStructuredPaste(event,{ok:false,code:'STRUCTURED_PASTE_TARGET_UNHANDLED'});},0);
        return;
      }
      const earlier=pasteTail,epoch=pasteDestinations,mode=structuredPasteMode(event);
      let data=new DataTransfer();
      const initialFocus=doc.activeElement,initialTx=this.adapter.transactionDescriptor(),initialRevision=initialTx.workingRevision,activation=this.adapter.transactionOwner.activeDocumentGeneration;
      const initialSelection=JSON.stringify(this.adapter.selectedFragmentIdentity());
      const nativeRange=()=>{const s=doc.getSelection();return [s?.anchorNode,s?.anchorOffset,s?.focusNode,s?.focusOffset];};
      const initialRange=nativeRange();
      event.preventDefault();event.stopImmediatePropagation();
      if(!pendingCopy){
        for(const type of event.clipboardData.types)if(type!=='Files')data.setData(type,event.clipboardData.getData(type));
        for(const file of event.clipboardData.files)data.items.add(file);
      }else root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';
      const apply=async()=>{
        if(pendingCopy)data=await readPendingStructuredCopy(doc,pendingCopy);
        // Bind the transfer while the initiating system item is still current.
        const intent=retainStructuredClipboardIntent(data,doc);
        if(!intent.portable&&(intent.markedCopy||intent.markedMove)){
          const portable=await recoverStructuredClipboardPortable(data.getData('text/html'),doc);
          data.setData('web '+CEP_STRUCTURED_CLIPBOARD_MIME,losslessJson(portable));
          retainStructuredClipboardIntent(data,doc);
        }
        const prior=await earlier;
        const destination=doc.activeElement;
        if(!prior?.ok&&(destination!==initialFocus||this.adapter.transactionDescriptor().workingRevision!==initialRevision)){
          if(pendingCopy)throw Error('STRUCTURED_PASTE_TARGET_CHANGED');return prior;
        }
        if(pendingCopy&&!prior?.ok&&(JSON.stringify(this.adapter.selectedFragmentIdentity())!==initialSelection||nativeRange().some((value,i)=>value!==initialRange[i])))throw Error('STRUCTURED_PASTE_TARGET_CHANGED');
        if(pendingCopy&&(this.adapter.transactionOwner.activeDocumentGeneration!==activation||this.adapter.transactionDescriptor().documentId!==initialTx.documentId||this.adapter.readOnly||this.state.surface.mode!=='edit'))throw Error('STRUCTURED_PASTE_TARGET_CHANGED');
        if(pasteSignal.aborted||epoch!==pasteDestinations||!root.isConnected||!(destination instanceof HTMLElement)||!root.contains(destination))
          throw Error('STRUCTURED_PASTE_TARGET_CHANGED');
        return dispatchStructuredPaste(destination,data,mode,{awaitCompletion:true});
      };
      trackPaste(apply().catch(error=>{
        if(!pasteSignal.aborted){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=String(error?.code||error?.message||error);doc.defaultView?.CEPFoundation?.workspace?.status?.(root.dataset.clipboardError,'error');}
        return {ok:false,code:String(error?.code||error?.message||error)};
      }).then(result=>{settleStructuredPaste(event,result);return result;}));
    },{capture:true,signal:pasteSignal});
    const openPane=(objectPane:ContentPaneRequest)=>this.openActionSurface?.({host,blockId:objectPane.blockId,invoker:objectPane.anchor,root,objectPane}) as ContentPaneHandle|null||null;
    this.tablePresentation=bindStructuredTables(root,{
      openPane,
      selectContent:ids=>{if(ids.length)this.adapter.selectBlocks(ids);else this.adapter.clearSelection();host._syncSelectionPresentation(root);if(ids.length){const id=ids.at(-1),row=root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]');this.openActionSurface?.({host,blockId:id,invoker:row||root,root,multi:true});}},
      contentSelectionMatches:ids=>{const selected=this.adapter.selectedFragmentIdentity();return selected.mode!=='inline'&&selected.blockIds.length===ids.length&&ids.every(id=>selected.blockIds.includes(id));},
      clipboardFence:(pinRevision=true)=>{const tx=this.adapter.transactionDescriptor(),activation=this.adapter.transactionOwner.activeDocumentGeneration;return ()=>{const current=this.adapter.transactionDescriptor();return this.boundRoot===root&&current.documentId===tx.documentId&&(!pinRevision||current.workingRevision===tx.workingRevision)&&this.adapter.transactionOwner.activeDocumentGeneration===activation;};},
      cellClipboard:{owner:this.adapter.clipboardOwner,changed:id=>{this._syncState(id);this.render();}},
      projectCells:(id,ids,cut=false)=>{const prefs=this.preferences?.()||{};return this.adapter.projectSystemClipboard({explicitTarget:{blockId:id,tableCellIds:ids},clipboardMode:cut?'formatted':prefs.clipboardMode,preferences:prefs,document:root.ownerDocument,cellCutProjection:cut});},
      signal:this.contentListeners.signal,
      lookup:id=>this._blockRef(id)?.block,
      path:id=>this.adapter.structurePath(id),
      revealToggle:block=>host.presentationBridge.revealToggle(root,block),
      isEditable:()=>this.state.surface.mode==='edit'&&!this.adapter.readOnly,
      edit:(id,change)=>{
        const before=this.adapter.transactionDescriptor().workingRevision;
        const result=this.adapter.mutateStructure({type:'editTable',blockId:id,edit:change},{transactionLabel:'table.'+change.type});
        if(!result.ok)throw Error(result.code);
        this._syncState(id);
        if(this.adapter.transactionDescriptor().workingRevision!==before)this.render();
      },
      status:code=>{root.dataset.tableStatus=code;(globalThis as any).CEPFoundation?.workspace?.status?.(code,'error');}
    });
    const registerRoot=(kind:string,handler:(event:any)=>void,capture=false)=>root.addEventListener(kind,handler,{capture,signal:this.contentListeners.signal});
    const structuralIds=(ids,invoker=root,focus=true)=>{if(focus)root.dispatchEvent(new Event('structured-clear-table-selections'));root.ownerDocument.getSelection()?.removeAllRanges();this.adapter.selectBlocks(ids);if(focus)root.focus({preventScroll:true});host._syncSelectionPresentation(root);if(ids.length)this.openActionSurface?.({host,blockId:ids.at(-1),invoker,root,multi:true});};
    const promoteSelection=(cellLimit=null)=>{
      const selected=this.adapter.selectedFragmentIdentity(),snapshot=this.adapter.transactionOwner.readonlySnapshot(),top=snapshot.blocks.map(block=>block.id),ids=selected.blockIds;
      if(!ids.length||['focus','inline'].includes(selected.mode)){if(!cellLimit)structuralIds(top);return !cellLimit;}
      if(ids.length===top.length&&top.every(id=>ids.includes(id)))return true;
      let common=this.adapter.structurePath(ids[0],snapshot.blocks);
      for(const id of ids.slice(1)){if(!common.length)break;const path=this.adapter.structurePath(id,snapshot.blocks);let i=0;while(i<common.length&&i<path.length&&common[i].id===path[i].id)i++;common=common.slice(0,i);}
      const covered=new Set(selected.coveredBlockIds);
      for(let i=common.length-1;i>=0;i--){const parent=common[i];if(covered.has(parent.id))continue;
        if(parent.cell){const table=common[i-1],content=parent.children?.map(block=>block.id)||[],full=content.every(id=>covered.has(id));if(cellLimit===parent.id){if(!full&&content.length){structuralIds(content,root,false);return true;}return false;}if(table?.type==='table'){const detail={tableId:table.id,cellId:parent.id,contents:!full,handled:false};root.dispatchEvent(new CustomEvent('structured-select-cell-scope',{detail}));if(detail.handled)return true;}if(!full&&content.length){structuralIds(content);return true;}continue;}
        if(cellLimit&&!common.slice(0,i).some(block=>block.id===cellLimit))return false;
        structuralIds([parent.id],root,!cellLimit);return true;
      }
      if(!cellLimit){structuralIds(top);return true;}return false;
    };
    registerRoot('structured-cell-advance',event=>{event.detail.handled=promoteSelection(event.detail.cellId);});
    const boundSignal=this.contentListeners.signal,documentId=this.adapter.identity().id;
    const scrollOwner=root.id==='blockList'&&root.closest<HTMLElement>('#docScroll')||(()=>{
      for(let element=root;element;element=element.parentElement){if(/auto|scroll|overlay/.test(getComputedStyle(element).overflowY))return element;}
      return root;
    })();
    let marqueeSelectionToken=null,marqueeClick=false;
    const editorActivation=this.adapter.transactionOwner.activeDocumentGeneration;
    const sameMountedEditor=(expectedActivation=editorActivation)=>!boundSignal.aborted&&root.isConnected&&this.boundRoot===root&&!root.closest('[hidden],[inert]')&&this.adapter.identity().id===documentId&&this.adapter.transactionOwner.activeDocumentGeneration===expectedActivation;
    const marqueeCurrent=()=>sameMountedEditor()&&this.adapter.identity().workingRevision===marqueeSelectionToken;
    const blockMarquee=new CollectionMarqueeInteractionBridge({root,scrollRoot:scrollOwner,clipToRoot:true,rows:()=>Array.from(root.querySelectorAll('[data-structured-block-id]')).flatMap(row=>{if(row.closest('[data-table-cell]'))return [];const body=row.querySelector(':scope > .blockcontent > .blockbody,:scope > .blockcontent > .structured-image,:scope > .blockcontent > [data-structured-table]');return [body instanceof HTMLElement?body:row];}).filter(row=>row instanceof HTMLElement),rowId:row=>row.closest('[data-structured-block-id]')?.getAttribute('data-structured-block-id')||'',readSelection:()=>this.adapter.selectedFragmentIdentity().blockIds,safeTarget:(target,event)=>!target.closest('[data-structured-table],[data-image-resize],[data-structured-block-handle],.xterm,[data-input-owner]')&&(!target.closest('[data-structured-block-id]')||root.dataset.structuredSelectionMode==='blocks'||structuredBlockSideGutter(root,target,event)),writeSelection:ids=>{if(!marqueeCurrent())return;this.adapter.selectBlocks(ids.filter(Boolean));host._syncSelectionPresentation(root);},onStart:()=>{marqueeSelectionToken=this.adapter.identity().workingRevision;},onFinish:cancelled=>{marqueeClick=true;setTimeout(()=>{marqueeClick=false;},0);if(cancelled||!marqueeCurrent())return;const selected=this.adapter.selectedFragmentIdentity();root.focus({preventScroll:true});if(selected.count)this.openActionSurface?.({host,blockId:selected.focusBlockId,invoker:root,root,multi:true});},owner:'StructuredBlockMarquee'});
    registerRoot('click',event=>{if(marqueeClick){event.preventDefault();event.stopImmediatePropagation();return;}if(root.dataset.structuredSelectionMode==='blocks'&&!event.defaultPrevented){const target=targetElement(event.target),row=target?.closest('[data-structured-block-id]');if(row&&!target.closest('button,a,input,textarea,select,summary,[role=button],[data-structured-table],[data-image-resize]')){const id=row.getAttribute('data-structured-block-id');if(id){event.preventDefault();event.stopImmediatePropagation();host.routePointerSelection(id,{toggle:!!(event.ctrlKey||event.metaKey)&&!event.shiftKey,rangeAnchor:event.shiftKey?this.adapter.selectedFragmentIdentity().anchorBlockId||id:null,additive:!!(event.ctrlKey||event.metaKey)});root.focus({preventScroll:true});host._syncSelectionPresentation(root);const selected=this.adapter.selectedFragmentIdentity();if(selected.count)this.openActionSurface?.({host,blockId:selected.focusBlockId,invoker:row,root,multi:true});}}}},true);
    // Blank side gutters belong to this editor only when the event hit an
    // ancestor layout box (not another document, control, or table gesture).
    if(scrollOwner!==root)scrollOwner.addEventListener('pointerdown',event=>{
      const target=targetElement(event.target),bounds=root.getBoundingClientRect();
      if(!target||root.contains(target)||!target.contains(root)||!root.isConnected||event.clientY<bounds.top||event.clientY>bounds.bottom||event.clientX>=bounds.left&&event.clientX<=bounds.right||target.closest('[hidden],[inert]'))return;
      const detail={pointerEvent:event,handled:false};root.dispatchEvent(new CustomEvent('structured-table-gutter-marquee',{detail}));
      if(detail.handled)return;
      if(blockMarquee.start(event))event.stopPropagation();
    },{signal:boundSignal});
    boundSignal.addEventListener('abort',()=>blockMarquee.dispose(),{once:true});
    bindStructuredImages(root,{
      openPane,signal:this.contentListeners.signal,editable:()=>this.state.surface.mode==='edit'&&!this.adapter.readOnly,
      lookup:id=>this._blockRef(id)?.block,
      update:(id,next,previousAsset)=>{
        const block=this._blockRef(id)?.block;
        if(!block?.image||block.image.assetId!==previousAsset)throw Error('IMAGE_EDIT_TARGET_CHANGED');
        const result=this.adapter.mutateStructure({type:'replace',blockId:id,block:{...block,image:next}},{transactionLabel:'image.edit'});
        if(!result.ok)throw Error(result.code);
        this._syncState(id);this.render();
      },
      preview:block=>{
        const workspace=(globalThis as any).CEPFoundation?.workspace;
        workspace?.dialog(T('معاينة الصورة','Image preview'),'<div data-image-preview-body></div>',{
          safeOutside:true,onMount:dialog=>{
            dialog.querySelector('[data-image-preview-body]')?.append(renderStructuredImage(root.ownerDocument,block,false,{preview:true}));
            dialog.querySelector('.dialogfoot [data-foundation-close]').textContent=T('إغلاق','Close');
          }
        });
      },
      status:code=>{root.dataset.imageStatus=code;(globalThis as any).CEPFoundation?.workspace?.status?.(code,'error');}
    });
    // Bind mutations to the initiating revision and use the gesture counter for UI receipts and cut replacement.
    let clipboardGeneration=0;
    let cutGap:null|{documentId:string;activation:number;revision:any;target:any}=null;
    const clipboardBindingCurrent=(gesture,tx,activation,active,{cut=false}={})=>{
      const observed=this.adapter.transactionDescriptor();
      return (!cut||gesture===clipboardGeneration)&&!boundSignal.aborted&&root.isConnected&&this.boundRoot===root&&!root.closest('[hidden],[inert]')&&root.ownerDocument.activeElement===active&&this.adapter.transactionOwner.activeDocumentGeneration===activation&&observed.documentId===tx.documentId&&observed.workingRevision===tx.workingRevision&&this.state.surface.mode==='edit'&&!this.adapter.readOnly;
    };
    const clipboardInlineOffsets=(editable,blockId)=>{
      const selection=root.ownerDocument.getSelection();
      if(!editable?.isConnected||!selection?.rangeCount||!editable.contains(selection.anchorNode)||!editable.contains(selection.focusNode))return null;
      const caret=this._caretContext(editable,blockId);
      return [caret.anchorOffset,caret.focusOffset];
    };
    const pasteImages=async(files:File[],blockId:string,gesture,inlineCurrent=null)=>{
      const target=this._blockRef(blockId),tx=this.adapter.transactionDescriptor(),activation=this.adapter.transactionOwner.activeDocumentGeneration;
      if(!target||this.state.surface.mode!=='edit'||this.adapter.readOnly)throw Error('IMAGE_INSERT_TARGET_REQUIRED');
      const active=root.ownerDocument.activeElement;
      const current=()=>clipboardBindingCurrent(gesture,tx,activation,active)&&(!inlineCurrent||inlineCurrent());
      const viewport=active instanceof HTMLElement&&root.contains(active)?captureEditorViewport(active):null;
      root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardError;
      const blocks=[];
      for(const file of files){if(!current())throw Error('IMAGE_INSERT_TARGET_CHANGED');blocks.push(await loadStructuredImageFile(file,{current}));}
      if(!current())throw Error('IMAGE_INSERT_TARGET_CHANGED');
      const asChild=target.block.type==='code'||target.block.type==='toggle';
      const gap={kind:'gap' as const,parentId:asChild?blockId:target.parent?.id??null,index:asChild?(target.block.children?.length||0):target.index+1,depth:target.depth+(asChild?1:0)};
      const policy=this.adapter.richContentOwner.sanitizationPolicy;
      const camera=beginClipboardCamera(root,this.adapter,viewport,blockId);
      let result;try{result=await this.adapter.pastePortableRich({kind:policy.portableKind,version:policy.portableVersion,blocks},gap,{mode:'edit',current});}catch(error){finishClipboardCamera(root,camera);throw error;}
      const owned=commitClipboardCamera(root,camera,result.inserted[0],()=>viewport&&!editorViewportMoved(viewport)&&result.presentationCurrent!==false);
      const revision=this.adapter.workingRevision,live=()=>sameMountedEditor(activation)&&gesture===clipboardGeneration&&this.adapter.workingRevision===revision&&viewportIntentEpoch(root.ownerDocument)===viewport?.intentEpoch;
      settleClipboardPresentation(root,()=>{
        if(!sameMountedEditor(activation))return 'superseded';
        this._syncState(result.inserted[0]);this.render();
        return settleOwnedClipboardPaste(root,this.adapter,owned,result.inserted[0],live);
      });
      root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';
      return {ok:true,inserted:result.inserted,createdIdentities:result.createdIdentities,movedIdentities:result.movedIdentities};
    };
    const reportImageError=(error:Error)=>{
      root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=error.message;
      (globalThis as any).CEPFoundation?.workspace?.status?.(structuredImageImportMessage(error.message),'error');
    };
    registerRoot('dragover',event=>{if(this.state.surface.mode==='edit'&&event.dataTransfer?.types.includes('Files'))event.preventDefault();},true);
    registerRoot('drop',event=>{
      const files=[...event.dataTransfer?.files||[]].filter(isStructuredImageFile);
      const id=targetElement(event.target)?.closest<HTMLElement>('[data-block-id]')?.dataset.blockId;
      if(!files.length||!id||this.state.surface.mode!=='edit')return;
      event.preventDefault();event.stopImmediatePropagation();
      const gesture=++clipboardGeneration;void pasteImages(files,id,gesture).catch(error=>{if(gesture===clipboardGeneration)reportImageError(error);});
    },true);
    registerRoot('beforeinput',event=>{const editable=targetElement(event.target)?.closest<HTMLElement>('[data-structured-editable],[data-editable-block]');if(editable&&root.contains(editable))this.pendingContentInputs.add(editable);},true);
    const commitLiveInput=(event:any)=>{
      const editable=targetElement(event.target)?.closest<HTMLElement>('[data-structured-editable],[data-editable-block]');
      root.dataset.structuredInputState=this.suppressContentCommit?'rendering':event.isComposing||editable?.dataset.composing==='true'?'composing':!editable||!root.contains(editable)?'outside':this.state.surface.mode!=='edit'?'read':'input';
      if(this.suppressContentCommit||event.isComposing||!editable||!root.contains(editable)||editable.dataset.composing==='true'||this.state.surface.mode!=='edit')return;
      clearPlainTypingCaret(editable,{preserveSelection:true});
      this.pendingContentInputs.add(editable);editable.dataset.empty=String(!String(editable.textContent||'').replace(/\u200b/g,'').trim());const receipt=this._commitEditable(editable);if(receipt?.ok===false)return;const blockId=editable.closest<HTMLElement>('[data-block-id]')?.dataset.blockId,block=this._blockRef(blockId)?.block;scheduleEditableCodeDecoration(editable,()=>this._blockRef(blockId)?.block,()=>this.preferences?.()||{});const direction=this.adapter.richContentOwner.directionAdapter.resolveBlock(block,{fallbackDirection:document.documentElement.dir}).direction;editable.dir=direction;editable.style.direction=direction;const row=editable.closest<HTMLElement>('.block');row.style.setProperty('--structured-block-direction',direction);row.style.setProperty('direction','inherit','important');const gap=row.previousElementSibling;if(gap?.classList.contains('gap'))(gap as HTMLElement).style.setProperty('direction','inherit','important');const tail=row.nextElementSibling;if(tail?.classList.contains('gap')&&!tail.nextElementSibling)(tail as HTMLElement).style.setProperty('direction','inherit','important');
    };
    registerRoot('input',commitLiveInput,true);
    const refreshEmptyDirection=()=>{const editable=targetElement(document.activeElement)?.closest<HTMLElement>('[data-editable-block]');if(!editable||!root.contains(editable)||editable.dataset.composing==='true'||String(editable.textContent||'').trim())return;const row=editable.closest<HTMLElement>('[data-block-id]'),block=this._blockRef(row?.dataset.blockId)?.block;if(!block)return;const direction=this.adapter.richContentOwner.directionAdapter.resolveBlock(block,{fallbackDirection:document.documentElement.dir}).direction;editable.dir=direction;editable.style.direction=direction;row.style.setProperty('direction','inherit','important');row.style.setProperty('--structured-block-direction',direction);};
    registerRoot('focusin',()=>{refreshEmptyDirection();void refreshPlatformInputDirection().then(refreshEmptyDirection);},true);
    document.addEventListener(PLATFORM_DIRECTION_CHANGED,refreshEmptyDirection,{signal:this.contentListeners.signal});
    registerRoot('focusin',event=>{if(targetElement(event.target)?.closest('[data-block-handle]'))return;const row=targetElement(event.target)?.closest<HTMLElement>('[data-block-id]');if(row&&this.state.surface.mode==='edit'){this.state.editor.selectedBlock=row.dataset.blockId;if(targetElement(event.target)?.matches('[data-table-cell]'))this.adapter.clearSelection();else host.routePointerSelection(row.dataset.blockId);host._syncSelectionPresentation(root);this.onSelectionChange?.(row.dataset.blockId);}},true);
    registerRoot('change',event=>{const select=targetElement(event.target)?.closest<HTMLSelectElement>('[data-structured-code-language]');if(!select)return;const blockId=select.dataset.structuredCodeLanguage,value=select.value;host.updateContent(blockId,{languageMode:value==='auto'?'AUTO':'DECLARED',language:value==='auto'?'text':value},{readonlyProjection:true});this._syncState(blockId);const row=select.closest('.block'),editable=row.querySelector('[data-structured-editable]');refreshEditableCodeDecoration(editable,this._blockRef(blockId)?.block,this.preferences?.()||{});});
    registerRoot('click',event=>{
      const button=targetElement(event.target)?.closest<HTMLElement>('[data-structured-toggle-trigger]');if(!button)return;
      event.preventDefault();event.stopPropagation();
      const blockId=button.dataset.structuredToggleTrigger,block=this._blockRef(blockId)?.block;if(!block)return;
      const expanded=button.getAttribute('aria-expanded')==='true';
      if(this.state.surface.mode!=='edit'||this.adapter.readOnly||expanded!==(block.open!==false)){
        host.presentationBridge.revealToggle(root,block,!expanded);return;
      }
      host.updateContent(blockId,{open:!expanded},{readonlyProjection:true});this._syncState(blockId);this.render();
    });

    registerRoot('blur',event=>{
      const editable=targetElement(event.target)?.closest<HTMLElement>('[data-structured-editable],[data-editable-block]');if(this.suppressContentCommit||!editable||!root.contains(editable)||this.state.surface.mode!=='edit')return;
      this._commitEditable(editable);
    },true);
    registerRoot('keydown',event=>{
      if((event.ctrlKey||event.metaKey)&&!event.altKey&&(['KeyC','KeyX','KeyV'].includes(event.code)||['c','x','v'].includes(String(event.key).toLowerCase())))return;
      const hit=targetElement(event.target),primaryAll=(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&(event.code==='KeyA'||String(event.key).toLowerCase()==='a');
      if(primaryAll&&!event.isComposing&&!event.getModifierState?.('AltGraph')&&!hit?.closest('input,textarea,select,.xterm,[data-input-owner]')){
        const inline=hit?.closest('[contenteditable=true][data-structured-editable],[contenteditable=true][data-editable-block]');
        if(inline&&root.contains(inline)&&inline instanceof HTMLElement){const id=inline.closest('[data-structured-block-id]')?.getAttribute('data-structured-block-id'),native=root.ownerDocument.getSelection(),length=inlineText(inline).length;if(!id||inline.dataset.composing==='true')return;
          event.preventDefault();event.stopPropagation();const full=native?.rangeCount&&!native.isCollapsed&&inline.contains(native.anchorNode)&&inline.contains(native.focusNode)&&inlineOffset(inline,native.getRangeAt(0).startContainer,native.getRangeAt(0).startOffset)===0&&inlineOffset(inline,native.getRangeAt(0).endContainer,native.getRangeAt(0).endOffset)===length;
          if(length&&!full){this.adapter.clearSelection();const range=root.ownerDocument.createRange();range.selectNodeContents(inline);native?.removeAllRanges();native?.addRange(range);host._syncSelectionPresentation(root);return;}structuralIds([id],inline);return;
        }
        if(!hit?.closest('[contenteditable=true]')){event.preventDefault();event.stopPropagation();promoteSelection();return;}
      }
      if(!targetElement(event.target)?.closest('[contenteditable=true],input,textarea,select,.xterm,[data-input-owner]')){
        const selected=this.adapter.selectedFragmentIdentity();
        if(selected.count&&['Delete','Backspace'].includes(event.key)){
          event.preventDefault();event.stopPropagation();this.openActionSurface?.({host,blockId:selected.focusBlockId,invoker:event.target,root,multi:true});uiQuery<HTMLButtonElement>('#selectionToolbar [data-selected-command=delete]')?.click();return;
        }
        if(event.key==='Escape'&&selected.count){event.preventDefault();event.stopPropagation();this.adapter.selection.clear();root.dispatchEvent(new Event('structured-clear-table-selections'));host._syncSelectionPresentation(root);return;}
      }
      const editable=targetElement(event.target)?.closest<HTMLElement>('[data-structured-editable],[data-editable-block]'),historyChord=!!(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.getModifierState?.('AltGraph')&&(['KeyZ','KeyY'].includes(event.code)||['z','y'].includes(String(event.key||'').toLowerCase()));
      if(editable&&!root.contains(editable))return;if(!editable&&!(historyChord&&root.contains(event.target)&&!hit?.closest('input,textarea,select,.xterm,[data-input-owner]')))return;
      if(editable&&!editable.isContentEditable&&!historyChord)return;
      const row=editable?.closest?.('[data-structured-block-id]'),blockId=row?.getAttribute('data-structured-block-id')||this.adapter.selectedFragmentIdentity?.()?.blockIds?.[0]||this.adapter.snapshot()?.blocks?.[0]?.id;if(!blockId)return;
      const block=this._blockRef(blockId)?.block;
      if(event.isComposing||editable?.dataset.composing==='true'){if((event.ctrlKey||event.metaKey)&&['s','z','y'].includes(String(event.key).toLowerCase())){event.preventDefault();event.stopPropagation();}return;}
      const primary=(event.ctrlKey||event.metaKey)&&!event.altKey,key=String(event.key).toLowerCase();
      if(primary&&!event.shiftKey&&key==='s'){event.preventDefault();event.stopPropagation();if(this.state.surface.mode!=='edit'||this.adapter.readOnly)return;this.flushInput();Promise.resolve(this.onSave?this.onSave():this.adapter.commit({reason:'unified-editor-keyboard-save'})).catch(error=>(window as any).CEPFoundation?.workspace?.status(String(error.message||error),'error'));return;}
      const formatKey=primary&&!event.shiftKey?({b:'bold',i:'italic',u:'underline'})[key]:null;
      if(formatKey&&editable){event.preventDefault();event.stopPropagation();if(this.state.surface.mode!=='edit'||this.adapter.readOnly)return;this._commitEditable(editable);const descriptor=this.adapter.selectionDescriptorFromDOM(globalThis.getSelection?.(),{surfaceRoot:root});if(!descriptor)return;const result=executeStructuredSelectionAction({adapter:this.adapter,blockId,range:descriptor,mark:formatKey,operation:'toggle',document:root.ownerDocument,commit:patch=>host.updateContent(blockId,patch,{readonlyProjection:true})});if(result?.ok!==false){this.render();this._restoreClipboardCaret(blockId,descriptor.start,descriptor);}return;}
      let command=null,value=null;
      if(primary&&!event.shiftKey&&key==='d')command='block.duplicate';
      if(event.altKey&&!event.ctrlKey&&!event.metaKey&&['ArrowUp','ArrowDown'].includes(event.key))command=event.key==='ArrowUp'?'block.moveUp':'block.moveDown';
      if(primary&&event.shiftKey&&['Digit7','Digit8'].includes(event.code)){command='block.convert';value=event.code==='Digit7'?'number':'bullet';}
      if((event.ctrlKey||event.metaKey)&&event.altKey&&['Digit0','Digit1','Digit2'].includes(event.code)){command='block.convert';value=({'Digit0':'paragraph','Digit1':'h2','Digit2':'h3'})[event.code];}
      if(command){event.preventDefault();event.stopPropagation();if(this.state.surface.mode!=='edit'||this.adapter.readOnly)return;this._commitEditable(editable);const result=host.routeCommand(command,{blockId,...(value?{to:value,sourceHtml:block.html||block.titleHtml||'',sourceText:editable.textContent||''}:{})});if(result?.changed){this._syncState(result.meta?.focusId||blockId);this.render();this._restoreClipboardCaret(result.meta?.focusId||blockId,0);}return;}
      if(event.key==='/'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&editable&&block?.type!=='code'&&this.state.surface.mode==='edit'&&!this.adapter.readOnly){
        const caret=this._caretContext(editable,blockId),empty=!String(editable.textContent||'').trim()&&!block.children?.length;if((empty||this.adapter.treeKernel.capabilitiesFor(block.type)?.splittable)&&(caret.offset===0||/\s$/.test(caret.beforeText))){event.preventDefault();event.stopPropagation();this._commitEditable(editable);const ref=this._blockRef(blockId),target={kind:empty?'replace-empty':'caret',blockId,parentId:ref.parent?.id||null,index:ref.index,depth:ref.depth,beforeHtml:caret.beforeHtml,afterHtml:caret.afterHtml,sourceToken:JSON.stringify(this._blockRef(blockId).block)};this.openInsertionChooser?.({host,target,request:{ok:true,status:'INSERTION_REQUEST'},invoker:editable,root});return;}
      }
      if((event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')&&block){event.preventDefault();event.stopPropagation();host.routeHandleAction(blockId,{surface:'shift-f10',route:'editor-keyboard-context'});this.openActionSurface?.({host,blockId,invoker:editable||root,root});return;}
      const paletteBinding=primary&&!event.defaultPrevented&&!event.getModifierState('AltGraph')
        &&host.globalInputKeymapOwner.resolveShortcut(event,{family:'structured',target:editable}).binding?.commandId==='foundation.palette';
      if(paletteBinding){
        const selection=root.ownerDocument.getSelection();
        const eligible=editable&&this.state.surface.mode==='edit'&&!this.adapter.readOnly&&block?.type!=='code'
          &&selection?.rangeCount===1&&editable.contains(selection.anchorNode)&&editable.contains(selection.focusNode);
        let descriptor=eligible?this.adapter.selectionDescriptorFromDOM(selection,{surfaceRoot:root,includeCollapsed:true}):null;
        const anchor=eligible?targetElement(selection.anchorNode)?.closest<HTMLAnchorElement>('a[href]'):null;
        const activeLink=anchor&&editable.contains(anchor)&&anchor.contains(selection.focusNode)?anchor:null;
        if(activeLink&&descriptor?.blockId===blockId){
          const start=inlineOffset(editable,activeLink,0),end=inlineOffset(editable,activeLink,activeLink.childNodes.length);
          descriptor={...descriptor,start,end,anchorOffset:start,focusOffset:end};
        }
        if(descriptor?.blockId===blockId&&descriptor.end>descriptor.start){
          this._commitEditable(editable);
          this.adapter.selectInlineRange(descriptor);
          if(this.openActionSurface?.({host,blockId,inline:true,editLink:true,linkHref:activeLink?.getAttribute('href')||undefined,invoker:editable,root})){
            event.preventDefault();event.stopPropagation();
            uiQuery<HTMLButtonElement>('#selectionToolbar [data-canonical-inline-mark="link"]')?.click();
            return;
          }
        }
        if(host.commands.availability('foundation.palette',{route:'keyboard'}).enabled){
          event.preventDefault();event.stopPropagation();host.commands.execute('foundation.palette',{route:'keyboard'});
        }
        return;
      }
      const cameraMutation=event.key==='Enter'&&!event.isComposing&&!(event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey)?beginStructuralViewportMutation(root,this.adapter,'create',blockId):null;
      if(cameraMutation)cameraMutation.inputRoute='enter';
      const routed=host.routeKeydown(event,{...(editable?this._caretContext(editable,blockId):{blockId,offset:0,anchorOffset:0,focusOffset:0,beforeText:'',afterText:'',atStart:true,atEnd:true,target:root}),mode:this.state.surface.mode,target:editable||root});
      const result=routed?.result;
      if(cameraMutation&&!(result?.handled&&result.command==='block.insert'&&result.result?.changed))finishStructuralViewportMutation(cameraMutation);
      if(result?.handled&&!/^history\./.test(String(result.command||''))){
        this.suppressContentCommit=true;
        try{
          const next=result.target?.blockId||result.result?.meta?.focusId||blockId,offset=result.target?.offset??result.result?.meta?.focusOffset??0;
          const created=result.command==='block.insert'&&result.result?.changed&&next!==blockId?this.adapter.findBlockRef(next)?.block:null;
          const doc=root.ownerDocument,epoch=viewportIntentEpoch(doc),identity=this.adapter.identity().id,activation=this.adapter.transactionOwner.activeDocumentGeneration,revision=this.adapter.workingRevision;
          if(created)commitStructuralViewportMutation(cameraMutation,next);else finishStructuralViewportMutation(cameraMutation);
          this._syncState(blockId);this.render();
          if(created){
            const current=()=>this.root===root&&root.isConnected&&!root.closest('[hidden],[inert]')&&this.state.surface.mode==='edit'&&!this.adapter.readOnly&&this.adapter.identity().id===identity&&this.adapter.transactionOwner.activeDocumentGeneration===activation&&this.adapter.workingRevision===revision&&viewportIntentEpoch(doc)===epoch;
            settleStructuredCreationCamera(root,this.adapter,created,{current,focusId:next,focusOffset:offset,immediate:true});
          }else this._restoreClipboardCaret(next,offset,result.target,true,result.command==='text.inlineShorthand');
        }finally{this.suppressContentCommit=false}event.stopPropagation();
      }
      if(result?.suppressed&&['Tab','Enter'].includes(event.key)){event.preventDefault();(window as any).CEPFoundation?.workspace?.status(result.availability?.reason||result.code,'info');}
      if(result?.handled&&/^history\.(undo|redo)$/.test(String(result.command||''))){event.stopPropagation();
        const finish=receipt=>{
          if(receipt?.ok===false){root.ownerDocument.defaultView?.CEPFoundation?.workspace?.status(receipt.code||receipt.status,'error');return;}
          if(!root.isConnected)return;
        this.suppressContentCommit=true;this._syncState(blockId);queueMicrotask(()=>{try{this.render();const next=uiQuery(`[data-structured-block-id=\"${CSS.escape(blockId)}\"] [data-structured-editable=\"true\"], [data-structured-block-id=\"${CSS.escape(blockId)}\"] [data-editable-block]`,root);(next||root)?.focus?.({preventScroll:true});}finally{this.suppressContentCommit=false}});
        };
        const identity=this.adapter.identity().id,activation=this.adapter.transactionOwner.activeDocumentGeneration;
        const historyActive=root.ownerDocument.activeElement,historyViewport=historyActive instanceof HTMLElement&&root.contains(historyActive)?captureEditorViewport(historyActive):null;
        if(result.result&&typeof result.result.then==='function'){event.stopPropagation();void result.result.then(receipt=>{if(this.adapter.identity().id===identity&&this.adapter.transactionOwner.activeDocumentGeneration===activation&&sameMountedEditor()){if(historyViewport&&editorViewportMoved(historyViewport)){this._syncState(null);this.render();}else finish(receipt);}},error=>root.ownerDocument.defaultView?.CEPFoundation?.workspace?.status(String(error?.message||error),'error'));}
        else finish(result.result);
      }
    },true);
    for(const [name,kind] of [['compositionstart','start'],['compositionupdate','update'],['compositionend','end']])registerRoot(name,event=>{
      const editable=targetElement(event.target)?.closest<HTMLElement>('[data-structured-editable],[data-editable-block]');if(!editable||!root.contains(editable))return;
      const row=editable.closest('[data-structured-block-id]'),blockId=row?.getAttribute('data-structured-block-id');if(!blockId)return;
      if(kind==='start')editable.dataset.composing='true';
      host.routeComposition(kind,event,{...this._caretContext(editable,blockId),mode:this.state.surface.mode,target:editable});
      if(kind==='end'){delete editable.dataset.composing;commitLiveInput(event);}
    },true);
    const transferStructuredClipboard=(projection,command,focusId=null,gesture=clipboardGeneration)=>{
      if(command==='cut')assertStructuredImageCutProjection(projection);
      const image=projection.html?.includes('data-cep-image-asset='),cut=command==='cut'&&this.state.surface.mode==='edit'&&!this.adapter.readOnly&&projection.target.kind==='blocks';
      const portableCopy=command==='copy'&&!!projection.customData&&!!projection.html&&(projection.target.kind==='blocks'||projection.target.kind==='inline'&&projection.canonicalPayload?.blocks?.[0]?.type==='code');
      if(!image&&!cut&&!portableCopy)return false;
      if(command==='cut'&&image&&!cut&&projection.target.kind!=='blocks')throw Error('IMAGE_CUT_TARGET_UNSUPPORTED');
      const sourceRef=cut?this._blockRef(projection.canonicalPayload?.blocks?.[0]?.id):null;
      const sourceGap=sourceRef?{kind:'gap',parentId:sourceRef.parent?.id||null,index:sourceRef.index,depth:sourceRef.depth||0}:null;
      if(cut)projection=this.adapter.clipboardOwner.prepareSystemCut(projection);
      const before=this.adapter.transactionDescriptor(),selectionKey=JSON.stringify(this.adapter.selectedFragmentIdentity()),active=root.ownerDocument.activeElement,activation=this.adapter.transactionOwner.activeDocumentGeneration;
      void writeStructuredClipboardCopy(root,projection).then(async receipt=>{
        if(!cut)return;
        const observed=this.adapter.transactionDescriptor();
        if(!hasStructuredNativeCustody(projection,receipt)||!clipboardBindingCurrent(gesture,before,activation,active,{cut:true})||JSON.stringify(this.adapter.selectedFragmentIdentity())!==selectionKey)throw Error('STRUCTURED_CUT_TARGET_CHANGED');
        root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';
        const boundary=attemptClipboardPresentation(root,()=>captureStructuredCutBoundary(this.adapter,root,projection.canonicalPayload.blocks));
        try{await this.adapter.clipboardOwner.completeSystemCut(projection,receipt,{mode:'edit',current:()=>clipboardBindingCurrent(gesture,before,activation,active,{cut:true})&&JSON.stringify(this.adapter.selectedFragmentIdentity())===selectionKey});}catch(error){attemptClipboardPresentation(root,()=>cancelStructuredCutBoundary(boundary));throw error;}
        attemptClipboardPresentation(root,()=>commitStructuredCutBoundary(boundary,this.adapter));
        cutGap=sourceGap?{documentId:before.documentId,activation,revision:this.adapter.transactionDescriptor().workingRevision,target:sourceGap}:null;
        const retainFocus=sameMountedEditor(activation)&&gesture===clipboardGeneration;
        settleClipboardPresentation(root,()=>{if(!sameMountedEditor(activation))return 'superseded';this._syncState(boundary?.anchorIds[0]||undefined);this.render();return !boundary?false:retainFocus&&viewportIntentEpoch(root.ownerDocument)===boundary.viewport.intentEpoch?settleStructuredCutBoundary(boundary,this.adapter,root,id=>revealStructuredTablePath(root,this.adapter.structurePath(id))):'superseded';});
        if(gesture===clipboardGeneration)root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';
      }).catch(error=>{if(cut)this.adapter.clipboardOwner.abandonSystemCut(projection);if(gesture!==clipboardGeneration)return;root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=String(error?.code||error?.message||error);root.ownerDocument.defaultView?.CEPFoundation?.workspace?.status(root.dataset.clipboardError,'error');});
      return true;
    };
    registerRoot('keydown',event=>{
      const command=structuralClipboardKey(event),selected=this.adapter.selectedFragmentIdentity(),active=root.ownerDocument.activeElement;
      if(!command||!root.contains(active)||this.state.surface.mode!=='edit'||this.adapter.readOnly||(!selected.count&&!(command==='paste'&&active===root))||['focus','inline'].includes(selected.mode)&&selected.count)return;
      const tableQuery={origin:event.target,target:null};root.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:tableQuery}));
      if(tableQuery.target)return;
      const tx=this.adapter.transactionDescriptor(),activation=this.adapter.transactionOwner.activeDocumentGeneration,selectionKey=JSON.stringify(selected);
      nativeClipboardKeyFallback(event,command,()=>clipboardBindingCurrent(clipboardGeneration,tx,activation,active)&&JSON.stringify(this.adapter.selectedFragmentIdentity())===selectionKey,()=>{
        const gesture=++clipboardGeneration;
        const fail=error=>{if(gesture!==clipboardGeneration)return;root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=String(error?.code||error?.message||error);root.ownerDocument.defaultView?.CEPFoundation?.workspace?.status?.(root.dataset.clipboardError,'error');};
        try{
          if(command==='paste'){const pending=pendingStructuredSystemCopy();void (pending?readPendingStructuredCopy(root.ownerDocument,pending):readStructuredSystemPaste(root.ownerDocument)).then(data=>{if(!clipboardBindingCurrent(gesture,tx,activation,active)||JSON.stringify(this.adapter.selectedFragmentIdentity())!==selectionKey)throw Error('STRUCTURED_PASTE_TARGET_CHANGED');return dispatchStructuredPaste(active as HTMLElement,data,undefined,{awaitCompletion:true,queue:true});}).catch(fail);return;}
          const prefs=this.preferences?.()||{},projection=this.adapter.projectSystemClipboard({clipboardMode:command==='cut'?'formatted':prefs.clipboardMode,preferences:prefs,document:root.ownerDocument});
          if(!transferStructuredClipboard(projection,command,null,gesture)){if(command==='cut')throw Error('STRUCTURED_CUT_REQUIRES_PORTABLE_CLIPBOARD');void writeStructuredClipboardCopy(root,projection).catch(fail);}
        }catch(error){fail(error);}
      });
    });
    for(const command of ['copy','cut','paste'])registerRoot(command,event=>{
      const gesture=++clipboardGeneration;delete root.dataset.clipboardPresentationPreparationError;
      const failPaste=error=>{
        const code=String(error?.code||error?.message||error||'STRUCTURED_PASTE_FAILED');
        settleStructuredPaste(event,{ok:false,code});
        if(gesture===clipboardGeneration&&!boundSignal.aborted)reportImageError(Object.assign(Error(code),{code}));
      };
      const emptyPaste=()=>{root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EMPTY';settleStructuredPaste(event,{ok:false,code:'EMPTY_CLIPBOARD_FRAGMENT'});};
      const editable=targetElement(event.target)?.closest<HTMLElement>('[data-structured-editable],[data-editable-block]');
      if(!editable||!root.contains(editable)){
        if(targetElement(event.target)?.closest('input,textarea,select,[contenteditable=true],.xterm,[data-input-owner]'))return;
        const selected=this.adapter.selectedFragmentIdentity(),native=root.ownerDocument.getSelection(),emptyPaste=command==='paste'&&root.ownerDocument.activeElement===root&&!selected.count&&(this.adapter.transactionOwner.readonlySnapshot().blocks.length===0||!!cutGap&&cutGap.documentId===this.adapter.identity().id&&cutGap.activation===this.adapter.transactionOwner.activeDocumentGeneration&&cutGap.revision===this.adapter.transactionDescriptor().workingRevision);if(!emptyPaste&&(!selected.count||['focus','inline'].includes(selected.mode)||native&&!native.isCollapsed&&root.ownerDocument.activeElement!==root&&root.contains(native.anchorNode)&&root.contains(native.focusNode)))return;
        if(command==='paste'){
          if(this.state.surface.mode!=='edit'||this.adapter.readOnly||!event.clipboardData)return;
          const data:DataTransfer=event.clipboardData,last=selected.blockIds.at(-1),ref=this._blockRef(last),policy=this.adapter.richContentOwner.sanitizationPolicy;
          if(!ref&&!emptyPaste)return;
          let intent;try{intent=inspectStructuredClipboardIntent(data,root.ownerDocument);}catch(error){event.preventDefault();event.stopImmediatePropagation();reportImageError(error);settleStructuredPaste(event,{ok:false,code:error?.code||error.message});return;}const candidate=intent.portable,portable=candidate?.kind===policy.portableKind&&candidate?.version===policy.portableVersion&&candidate.source?.blockBoundary!==false&&Array.isArray(candidate.blocks)&&candidate.blocks.length?candidate:null;
          const prefs=this.preferences?.()||{},pasteMode=structuredPasteMode(event),rich=structuredClipboardRichMode(pasteMode,prefs.richPaste,intent,true);
          const html=data.getData('text/html'),plain=data.getData('text/plain'),files=Array.from(data.files||[]).filter(isStructuredImageFile),htmlImage=/<img\b/i.test(html),fileOnly=files.length&&!plain.trim()&&!/<table\b/i.test(html);
          const {markedMove,nativeMove,markedCopy,nativeCopy}=intent;
          const markdownMime=data.getData('text/markdown')||data.getData('web text/markdown'),csv=data.getData('text/csv'),tsv=data.getData('text/tab-separated-values'),plainPresent=Array.from(data.types||[]).includes('text/plain');
          if(!portable&&!markedMove&&!nativeMove&&!markedCopy&&!html&&!plain&&!markdownMime&&!csv&&!tsv&&!files.length)return;
          event.preventDefault();event.stopPropagation();
          const before=this.adapter.transactionDescriptor(),selectionKey=JSON.stringify(selected),active=root.ownerDocument.activeElement,activation=this.adapter.transactionOwner.activeDocumentGeneration,target=!ref&&emptyPaste&&cutGap&&cutGap.documentId===before.documentId&&cutGap.activation===activation&&cutGap.revision===before.workingRevision?cutGap.target:{kind:'gap',parentId:ref?.parent?.id||null,index:ref?ref.index+1:0,depth:ref?.depth||0};
          const current=()=>clipboardBindingCurrent(gesture,before,activation,active)&&JSON.stringify(this.adapter.selectedFragmentIdentity())===selectionKey;
          const fail=error=>{settleStructuredPaste(event,{ok:false,code:error?.code||error.message});if(gesture!==clipboardGeneration)return;root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=String(error?.code||error?.message||error);root.ownerDocument.defaultView?.CEPFoundation?.workspace?.status?.(root.dataset.clipboardError,'error');};
          const selectedRow=last&&root.querySelector('[data-structured-block-id="'+CSS.escape(last)+'"]');
          const cameraTarget=selectedRow?.closest('[data-table-cell],[data-table-cell-scope]')?selectedRow:active;
          const viewport=cameraTarget instanceof HTMLElement&&root.contains(cameraTarget)?captureEditorViewport(cameraTarget,root):null;
          const apply=payload=>{if(!current())throw Error('IMAGE_INSERT_TARGET_CHANGED');if(!payload.blocks?.length)throw Error('EMPTY_CLIPBOARD_FRAGMENT');
            const camera=beginClipboardCamera(root,this.adapter,viewport,last||target.parentId);let result;
            try{result=this.adapter.pastePortableRich(payload,target,{mode:'edit',current,reuseSettledMove:true});}catch(error){finishClipboardCamera(root,camera);throw error;}
            const finish=result=>{
            const owned=commitClipboardCamera(root,camera,result.inserted[0],()=>result.presentationCurrent!==false&&sameMountedEditor(activation)&&gesture===clipboardGeneration&&viewport&&!editorViewportMoved(viewport));
            const revision=this.adapter.workingRevision,live=()=>sameMountedEditor(activation)&&gesture===clipboardGeneration&&this.adapter.workingRevision===revision&&viewportIntentEpoch(root.ownerDocument)===viewport?.intentEpoch;
            settleClipboardPresentation(root,()=>{if(!sameMountedEditor(activation))return 'superseded';this._syncState(result.presentationCurrent===false?null:result.inserted[0]);this.render();return settleOwnedClipboardPaste(root,this.adapter,owned,result.inserted[0],live);});
            if(gesture===clipboardGeneration){cutGap=null;root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';}
            settleStructuredPaste(event,{ok:true,inserted:result.inserted,createdIdentities:result.createdIdentities,movedIdentities:result.movedIdentities});};if(result?.then){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';void result.then(finish).catch(error=>{finishClipboardCamera(root,camera);fail(error);});}else finish(result);};
          const applyPortable=payload=>{if(!current())throw Error('IMAGE_INSERT_TARGET_CHANGED');if(payload?.kind!==policy.portableKind||payload?.version!==policy.portableVersion||!Array.isArray(payload.blocks)||!payload.blocks.length)throw Error('INVALID_PORTABLE_MOVE');if(payload.source?.blockBoundary===false){if(Object.hasOwn(payload.source||{},'moveToken'))throw Error('INVALID_PORTABLE_MOVE');external();return;}let images=false;this.adapter.treeKernel.walk(payload.blocks,item=>{if(item?.type==='image')images=true;});if(images){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';void confirmClipboardAssets(payload.blocks,{html,document:root.ownerDocument,current}).then(()=>apply(payload)).catch(fail);}else apply(payload);};
          const doc=root.ownerDocument,sanitize=value=>this.adapter.richContentOwner.sanitizeInline(value).html;
          const plainBlock=value=>({id:crypto.randomUUID(),type:'paragraph',html:sanitize(escapeAttribute(normalizeStructuredClipboardText(value)).replace(/\n/g,'<br>'))});
          const applyBlocks=blocks=>{if(!current())throw Error('STRUCTURED_PASTE_TARGET_CHANGED');if(!blocks?.length){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EMPTY';settleStructuredPaste(event,{ok:false,code:'EMPTY_CLIPBOARD_FRAGMENT'});return;}apply({kind:policy.portableKind,version:policy.portableVersion,blocks});};
          const literal=()=>{
            let text=plainPresent?plain:plain||markdownMime||tsv||csv;
            if(!plainPresent&&!text&&html){const parsed=readStructuredHTML(html,doc,sanitize,{explicit:true});if(parsed?.length)text=this.adapter.richContentOwner.systemClipboardFromPortable({kind:policy.portableKind,version:policy.portableVersion,blocks:parsed},{clipboardMode:'plain',document:doc}).plain;}
            if(!text){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EMPTY';settleStructuredPaste(event,{ok:false,code:'EMPTY_CLIPBOARD_FRAGMENT'});return;}applyBlocks([plainBlock(text)]);
          };
          const external=()=>{
            if(html){const parsed=readStructuredHTML(html,doc,sanitize,{plainText:plain,explicit:true});if(parsed?.length){applyBlocks(parsed);return;}}
            const delimited=csv?readDelimitedTable(csv,','):tsv?readDelimitedTable(tsv,'\t'):plain.includes('\t')?readDelimitedTable(plain,'\t'):null;
            if(delimited?.length){applyBlocks(delimited);return;}literal();
          };
          try{
            if((markedMove||nativeMove)&&(!rich||pasteMode==='markdown'))throw Error('STRUCTURED_MOVE_NATIVE_TARGET_REQUIRED');
            if(markedMove&&markedCopy)throw Error('STRUCTURED_CLIPBOARD_MARKER_AMBIGUOUS');
            if(markedMove&&!nativeMove||markedCopy&&!nativeCopy&&rich){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';void recoverStructuredClipboardPortable(html,doc).then(applyPortable).catch(fail);}
            else if(nativeMove&&!portable)throw Error('INVALID_PORTABLE_MOVE');
            else if(portable&&rich)applyPortable(portable);
            else if(!rich&&pasteMode!=='markdown')literal();
            else if(pasteMode!=='markdown'&&(htmlImage||fileOnly)){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';const loaded=htmlImage?resolvePortableClipboardImages(html,doc,files,{current}).then(resolveImage=>readStructuredHTML(html,doc,sanitize,{plainText:plain,resolveImage,explicit:true})):Promise.all(files.map(file=>loadStructuredImageFile(file,{current})));void loaded.then(applyBlocks).catch(fail);}
            else if(pasteMode==='markdown'||!portable&&!csv&&!tsv&&clipboardHTMLIsSourceWrapper(html,plain,doc)&&(markdownMime||potentialClipboardMarkdown(plain))){
              root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardFallback;
              void readAutomaticMarkdownClipboard(markdownMime||plain,doc,sanitize,{force:pasteMode==='markdown'||!!markdownMime}).then(detected=>{
                if(!current())throw Error('STRUCTURED_PASTE_TARGET_CHANGED');if(detected?.kind==='blocks')applyBlocks(detected.blocks);else if(detected?.kind==='inline')applyBlocks([{id:crypto.randomUUID(),type:'paragraph',html:detected.html}]);else if(pasteMode==='markdown')literal();else external();
              },error=>{if(!current())throw Error('STRUCTURED_PASTE_TARGET_CHANGED');root.dataset.clipboardFallback='MARKDOWN_PARSE_FALLBACK';root.dataset.clipboardFallbackReason=String(error?.message||error);if(pasteMode==='markdown')literal();else external();}).catch(fail);
            }else external();
          }catch(error){fail(error);}return;
        }
        event.preventDefault();event.stopPropagation();if(!event.clipboardData){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_UNAVAILABLE';return;}
        try{const prefs=this.preferences?.()||{},projection=this.adapter.projectSystemClipboard({clipboardMode:command==='cut'?'formatted':prefs.clipboardMode,preferences:prefs,document:root.ownerDocument});if(transferStructuredClipboard(projection,command,null,gesture))return;event.clipboardData.setData('text/plain',projection.plain);if(projection.html)event.clipboardData.setData('text/html',projection.html);if(projection.customData)try{event.clipboardData.setData(projection.customMime,projection.customData)}catch{}if(projection.markdown)try{event.clipboardData.setData('text/markdown',projection.markdown)}catch{}if(command==='cut'&&this.state.surface.mode==='edit'&&!this.adapter.readOnly)throw Error('STRUCTURED_CUT_NATIVE_CUSTODY_UNCONFIRMED');root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';}catch(error){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=String(error?.code||error?.message||error);}return;
      }
      const blockId=editable.closest<HTMLElement>('[data-block-id]')?.dataset.blockId;if(!blockId)return;
      const prefs=this.preferences?.()||{},selection=globalThis.getSelection?.(),descriptor=this.adapter.selectionDescriptorFromDOM(selection,{surfaceRoot:root});
      if(!event.clipboardData){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_UNAVAILABLE';if(command==='paste')settleStructuredPaste(event,{ok:false,code:'SYSTEM_CLIPBOARD_UNAVAILABLE'});return;}
      try{
        if(this.state.surface.mode==='edit')this._commitEditable(editable);
        let block=this._blockRef(blockId)?.block;if(!block)throw Error('UNKNOWN_STRUCTURED_BLOCK');
        if(command==='paste'){
          if(this.state.surface.mode!=='edit'||this.adapter.readOnly){event.preventDefault();settleStructuredPaste(event,{ok:false,code:'EDIT_MODE_REQUIRED'});return;}
          const pasteMode=structuredPasteMode(event);
          const files=Array.from(event.clipboardData.files||[]).filter(isStructuredImageFile) as File[];
          const systemHtml=event.clipboardData.getData('text/html');
          const hasHtmlImage=/<img\b/i.test(systemHtml);
          const intent=inspectStructuredClipboardIntent(event.clipboardData,root.ownerDocument),{portable,markedMove,markedCopy,nativeMove:portableMove,nativeCopy:portableCopy}=intent,rich=structuredClipboardRichMode(pasteMode,prefs.richPaste,intent,block.type!=='code'&&portable?.source?.blockBoundary===true);
          if(markedMove&&markedCopy){event.preventDefault();throw Error('STRUCTURED_CLIPBOARD_MARKER_AMBIGUOUS');}
          if((portableMove||markedMove)&&(!rich||block.type==='code')){event.preventDefault();event.stopImmediatePropagation();throw Error('STRUCTURED_MOVE_NATIVE_TARGET_REQUIRED');}
          if(markedMove&&!portableMove||markedCopy&&!portableCopy&&rich){
            event.preventDefault();event.stopImmediatePropagation();
            const captured=this.adapter.transactionDescriptor(),activation=this.adapter.transactionOwner.activeDocumentGeneration,offsets=clipboardInlineOffsets(editable,blockId),data=new DataTransfer();
            for(const type of ['text/plain','text/html','text/markdown','web text/markdown','text/csv','text/tab-separated-values'])if(Array.from(event.clipboardData.types||[]).includes(type))data.setData(type,event.clipboardData.getData(type));
            for(const file of files)data.items.add(file);
            root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';
            void recoverStructuredClipboardPortable(systemHtml,root.ownerDocument).then(payload=>{
              if(!offsets||!clipboardBindingCurrent(gesture,captured,activation,editable)||JSON.stringify(clipboardInlineOffsets(editable,blockId))!==JSON.stringify(offsets))throw Error('STRUCTURED_MOVE_TARGET_CHANGED');
              data.setData('web '+CEP_STRUCTURED_CLIPBOARD_MIME,losslessJson(payload));
              return dispatchStructuredPaste(editable,data,'source',{awaitCompletion:true});
            }).then(result=>settleStructuredPaste(event,result)).catch(failPaste);
            return;
          }
          if(!portableMove&&!portableCopy&&block.type!=='code'&&rich&&!hasHtmlImage&&!/<table\b/i.test(systemHtml)&&files.length&&!event.clipboardData.getData('text/plain').trim()){
            event.preventDefault();event.stopImmediatePropagation();
            const offsets=clipboardInlineOffsets(editable,blockId);
            if(!offsets)throw Error('IMAGE_INSERT_TARGET_REQUIRED');
            void pasteImages(files,blockId,gesture,()=>JSON.stringify(clipboardInlineOffsets(editable,blockId))===JSON.stringify(offsets)).then(result=>settleStructuredPaste(event,result)).catch(failPaste);return;
          }event.preventDefault();let text=normalizeStructuredClipboardText(event.clipboardData.getData('text/plain'));const range=descriptor?.blockId===blockId?descriptor:null,caret=this._caretContext(editable,blockId),start=range?range.start:caret.offset,end=range?range.end:start;
          const viewport=captureEditorViewport(editable as HTMLElement);
          if(block.type==='code'){
            if(!Array.from(event.clipboardData.types||[]).includes('text/plain')){
              if(systemHtml){const holder=root.ownerDocument.createElement('div');holder.innerHTML=this.adapter.richContentOwner.sanitizeInline(systemHtml).html;text=readEditableCodeText(holder);}
              else text=normalizeStructuredClipboardText(event.clipboardData.getData('text/markdown')||event.clipboardData.getData('web text/markdown'));
            }
            if(!text){emptyPaste();return;}
            let imported=[];if(rich){
              const policy=this.adapter.richContentOwner.sanitizationPolicy,compatible=portable?.kind===policy.portableKind&&portable?.version===policy.portableVersion&&Array.isArray(portable?.blocks);
              const native=compatible?this.adapter.richContentOwner.authoredCodeAnnotationsFromPortable(portable,text,{unmatched:null}):null;
              imported=native??(systemHtml?this.adapter.richContentOwner.authoredCodeAnnotationsFromHTML(systemHtml,text,{document:root.ownerDocument}):[]);
            }
            const replaced=replaceCodeRangeWithAnnotations(block.annotations,String(block.codeText??block.html??''),start,end,text,imported),result=host.updateContent(blockId,replaced,{readonlyProjection:true});if(result?.ok!==true)throw Error(result?.code||'STRUCTURED_PASTE_NOT_COMMITTED');settleClipboardPresentation(root,()=>{const retain=!editorViewportMoved(viewport);this._syncState(blockId);this.render();return retain&&viewportIntentEpoch(root.ownerDocument)===viewport.intentEpoch?this._restoreClipboardCaret(blockId,start+text.length):'superseded';});root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';settleStructuredPaste(event,{ok:true,changed:result.changed,blockId});return;
          }
          const toggle=block.type==='toggle';
          const inline:{html?:string}={};
          const sanitizer=(value:string)=>this.adapter.richContentOwner.sanitizeInline(value).html;
          const policy=this.adapter.richContentOwner.sanitizationPolicy;
          const imported=rich&&portable?.kind===policy.portableKind&&portable?.version===policy.portableVersion&&Array.isArray(portable?.blocks)&&portable.source?.blockBoundary!==false?portable:null;
          if(portableMove&&!imported)throw Error('INVALID_PORTABLE_MOVE');
          const richMedia=Array.isArray(portable?.blocks)&&portable.blocks.some(part=>part.type==='table'||part.type==='image')||hasHtmlImage||/<table\b/i.test(systemHtml);
          const parsedHtml=rich&&!imported&&!hasHtmlImage?readStructuredHTML(systemHtml,root.ownerDocument,sanitizer,{plainText:text,inline}):null;
          const csv=event.clipboardData.getData('text/csv'),tsv=event.clipboardData.getData('text/tab-separated-values');
          const markdownMime=event.clipboardData.getData('text/markdown')||event.clipboardData.getData('web text/markdown');if(!text&&!systemHtml&&markdownMime)text=normalizeStructuredClipboardText(markdownMime);
          const nativeCompatible=portable?.kind===policy.portableKind&&portable?.version===policy.portableVersion&&Array.isArray(portable?.blocks);
          const forced=pasteMode==='markdown',rawSource=markdownMime||text;
          const autoMarkdown=rich&&!nativeCompatible&&!hasHtmlImage&&!csv&&!tsv&&clipboardHTMLIsSourceWrapper(systemHtml,text,root.ownerDocument)&&(!!markdownMime||potentialClipboardMarkdown(text));
          const markdown=forced||autoMarkdown?rawSource:'';
          const plainAt=(markup)=>{const box=root.ownerDocument.createElement('div');box.innerHTML=markup;box.querySelectorAll('br').forEach(br=>br.replaceWith(root.ownerDocument.createTextNode('\n')));return box.textContent||'';};

          const applyInline=(safe)=>{
          if(!safe){emptyPaste();return;}
          const source=toggle?toggleTitleMarkup(block):String(block.html??''),canonical=this.adapter.richContentOwner.replaceInlineSelection(source,{start,end},safe,{document:root.ownerDocument,preserveSingleBreak:toggle}),result=host.updateContent(blockId,toggle?{title:plainAt(canonical.html),titleHtml:canonical.html}:{html:canonical.html},{readonlyProjection:true});if(result?.ok!==true)throw Error(result?.code||'STRUCTURED_PASTE_NOT_COMMITTED');settleClipboardPresentation(root,()=>{const retain=!editorViewportMoved(viewport);this._syncState(blockId);this.render();return retain&&viewportIntentEpoch(root.ownerDocument)===viewport.intentEpoch?this._restoreClipboardCaret(blockId,start+plainAt(safe).length):'superseded';});root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';settleStructuredPaste(event,{ok:true,changed:result.changed,blockId});return;
          };
          const captured=this.adapter.transactionDescriptor(),activation=this.adapter.transactionOwner.activeDocumentGeneration,offsets=clipboardInlineOffsets(editable,blockId);
          const pasteTargetCurrent=()=>!!offsets&&clipboardBindingCurrent(gesture,captured,activation,editable)&&JSON.stringify(clipboardInlineOffsets(editable,blockId))===JSON.stringify(offsets);
          const finishPaste=(detected=null)=>{
            if(detected?.kind==='inline'){applyInline(detected.html);return;}
            const markdownBlocks=detected?.kind==='blocks'&&!toggle?detected.blocks:null;
            if((rich||forced)&&(!toggle||richMedia||portableMove)){
              const external=markdownBlocks||parsedHtml||(imported||hasHtmlImage||inline.html!==undefined?null:csv?readDelimitedTable(csv,','):tsv?readDelimitedTable(tsv,'\t'):!systemHtml&&text.includes('\t')?readDelimitedTable(text,'\t'):null);
              if(imported&&!forced||external?.length||hasHtmlImage&&!forced){
              const ref=this._blockRef(blockId),policy=this.adapter.richContentOwner.sanitizationPolicy;
              const target={kind:'gap' as const,parentId:toggle?blockId:ref.parent?.id||null,index:toggle?0:ref.index+1,depth:ref.depth+(toggle?1:0)};
              const context:any={mode:'edit'};
              if(this.adapter.treeKernel.capabilitiesFor(block.type)?.splittable){
                const html=block.html||'',project=(start:number,end:number)=>{
                  const fragment=this.adapter.richContentOwner.projectInlineSelection(html,{start,end},{document:root.ownerDocument});
                  return fragment.start===fragment.end?'':fragment.html;
                };
                context.inlinePlacement={blockId,prefix:project(0,start),suffix:project(end,Infinity)};
              }
              const apply=(blocks:StructuredBlock[])=>{
                const payload=!forced&&imported||{kind:policy.portableKind,version:policy.portableVersion,blocks};
                if(!payload.blocks.length)throw Error('EMPTY_CLIPBOARD_FRAGMENT');
                const camera=beginClipboardCamera(root,this.adapter,viewport,blockId);let result;
                try{result=this.adapter.pastePortableRich(payload,target,{...context,current:pasteTargetCurrent,reuseSettledMove:true});}catch(error){finishClipboardCamera(root,camera);throw error;}
                const finish=result=>{
                  const owned=commitClipboardCamera(root,camera,result.inserted[0],()=>result.presentationCurrent!==false&&sameMountedEditor()&&gesture===clipboardGeneration&&!editorViewportMoved(viewport));
                  const revision=this.adapter.workingRevision,live=()=>sameMountedEditor(activation)&&gesture===clipboardGeneration&&this.adapter.workingRevision===revision&&viewportIntentEpoch(root.ownerDocument)===viewport.intentEpoch;
                  settleClipboardPresentation(root,()=>{
                    if(!sameMountedEditor(activation))return 'superseded';
                    this._syncState(result.presentationCurrent===false?null:result.inserted[0]);this.render();
                    // Structural selection/identity is independent of the camera.
                    return settleOwnedClipboardPaste(root,this.adapter,owned,result.inserted[0],live);
                  });
                  if(gesture===clipboardGeneration)root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';
                  settleStructuredPaste(event,{ok:true,inserted:result.inserted,createdIdentities:result.createdIdentities,movedIdentities:result.movedIdentities});
                };
                if(result?.then){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';void result.then(finish).catch(error=>{finishClipboardCamera(root,camera);failPaste(error);});}else finish(result);
              };

              let nativeImages=false;if(imported&&!forced)this.adapter.treeKernel.walk(imported.blocks,item=>{if(item?.type==='image')nativeImages=true;});
              if(!forced&&(hasHtmlImage&&!imported||nativeImages)){
                root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardError;
                const parsed=nativeImages?confirmClipboardAssets(imported.blocks,{html:systemHtml,document:root.ownerDocument,current:pasteTargetCurrent}).then(()=>imported.blocks):resolvePortableClipboardImages(systemHtml,root.ownerDocument,files,{current:pasteTargetCurrent}).then(resolveImage=>readStructuredHTML(systemHtml,root.ownerDocument,sanitizer,{plainText:text,resolveImage}));
                void parsed.then(blocks=>{if(!pasteTargetCurrent())throw Error('IMAGE_INSERT_TARGET_CHANGED');apply(blocks||[]);}).catch(failPaste);
              }else apply((!forced&&imported?.blocks)||external||[]);return;
              }
            }
          const codeFragment=!toggle&&!!(portable?.source?.blockBoundary!==false&&portable?.blocks?.some(b=>b.type==='code')||!systemHtml&&!portable&&text.includes('\n')||/<pre\b[^>]*data-cep-code=|<pre\b[^>]*>[\s\S]*<code\b/i.test(systemHtml));
          const prefix=codeFragment&&plainAt(caret.beforeHtml)&&!plainAt(caret.beforeHtml).endsWith('\n')&&!text.startsWith('\n')?'\n':'',suffix=codeFragment&&plainAt(caret.afterHtml)&&!plainAt(caret.afterHtml).startsWith('\n')&&!text.endsWith('\n')?'\n':'';
          const html=rich?inline.html??systemHtml:'',fallback=String(text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])).replace(/\n/g,'<br>'),safe=(prefix?'<br>':'')+sanitizer(html||(codeFragment?'<span style="white-space:pre-wrap">'+fallback+'</span>':fallback))+(suffix?'<br>':'');

          applyInline(safe);
          };
          if(markdown){
            root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardFallback;delete root.dataset.clipboardFallbackReason;
            void readAutomaticMarkdownClipboard(markdown,root.ownerDocument,sanitizer,{force:forced||!!markdownMime}).then(detected=>{
              if(!pasteTargetCurrent())throw Error('MARKDOWN_PASTE_TARGET_CHANGED');finishPaste(detected);
            },error=>{
              if(!pasteTargetCurrent())throw Error('MARKDOWN_PASTE_TARGET_CHANGED');
              // Parser admission failed before any mutation. Preserve the already
              // admitted HTML/plain representation, never replay a failed write.
              root.dataset.clipboardFallback='MARKDOWN_PARSE_FALLBACK';root.dataset.clipboardFallbackReason=String(error?.message||error);
              finishPaste();
            }).catch(failPaste);return;
          }
          finishPaste();return;
        }
        // Native caret/text scope owns this editable. A collapsed caret does
        // not implicitly authorize a whole-block copy or cut.
        const inlineDescriptor=descriptor?.blockId===blockId&&!selection?.isCollapsed?descriptor:null;
        event.preventDefault();
        if(!inlineDescriptor){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EMPTY';delete root.dataset.clipboardError;return;}
        const projection=this.adapter.projectSystemClipboard({inlineDescriptor,clipboardMode:prefs.clipboardMode,preferences:prefs,document:root.ownerDocument});
        if(command==='cut'){
          event.stopPropagation();
          if(this.state.surface.mode!=='edit'||this.adapter.readOnly)throw Error('EDIT_MODE_REQUIRED');
          if(projection.target.kind!=='inline')throw Error('INLINE_CUT_TARGET_REQUIRED');
          assertStructuredImageCutProjection(projection);
          const before=this.adapter.transactionDescriptor(),activation=this.adapter.transactionOwner.activeDocumentGeneration,offsets=clipboardInlineOffsets(editable,blockId),{start,end}=projection.target;
          if(!offsets||Math.min(...offsets)!==start||Math.max(...offsets)!==end||start===end)throw Error('INLINE_CUT_TARGET_CHANGED');
          const viewport=captureEditorViewport(editable);
          root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardError;
          void writeSystemClipboard(projection).then(receipt=>{
            const types=receipt?.types||[],nativeRequired=projection.customData&&(projection.canonicalPayload?.blocks?.[0]?.type==='code'||JSON.parse(projection.customData).source?.blockBoundary===true);
            if(receipt?.ok!==true||!types.includes('text/plain')||receipt.mode==='plain-fallback'||projection.html&&!types.includes('text/html')||nativeRequired&&!hasStructuredNativeCustody(projection,receipt))throw Error('INLINE_CUT_CLIPBOARD_UNCONFIRMED');
            if(!clipboardBindingCurrent(gesture,before,activation,editable,{cut:true})||JSON.stringify(clipboardInlineOffsets(editable,blockId))!==JSON.stringify(offsets))throw Error('INLINE_CUT_TARGET_CHANGED');
            const source=this._blockRef(blockId)?.block;if(!source)throw Error('INLINE_CUT_TARGET_CHANGED');
            let patch;
            if(source.type==='code')patch=replaceCodeRangeWithAnnotations(source.annotations,String(source.codeText??source.html??''),start,end,'',[]);
            else{const field=source.type==='toggle'?'titleHtml':'html',canonical=this.adapter.richContentOwner.replaceInlineSelection(source.type==='toggle'?toggleTitleMarkup(source):String(source[field]??''),{start,end},'',{document:root.ownerDocument,preserveSingleBreak:source.type==='toggle'});patch=source.type==='toggle'?{titleHtml:canonical.html,title:(()=>{const box=root.ownerDocument.createElement('div');box.innerHTML=canonical.html;return readEditableCodeText(box);})()}:{html:canonical.html};}
            const result=host.updateContent(blockId,patch,{readonlyProjection:true});if(result?.ok!==true||!result.changed)throw Error('INLINE_CUT_NOT_COMMITTED');
            settleClipboardPresentation(root,()=>{const moved=editorViewportMoved(viewport);this._syncState(blockId);this.render();return !moved&&viewportIntentEpoch(root.ownerDocument)===viewport.intentEpoch?this._restoreClipboardCaret(blockId,start):'superseded';});
            root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';root.dataset.clipboardSerializer=projection.serializerOwner;
          }).catch(error=>{if(gesture===clipboardGeneration)reportImageError(error);});
          return;
        }
        if(transferStructuredClipboard(projection,command,blockId,gesture)){event.stopPropagation();return;}
        event.clipboardData.setData('text/plain',projection.plain);if(prefs.clipboardMode!=='plain'&&projection.html)event.clipboardData.setData('text/html',projection.html);if(projection.customData){try{event.clipboardData.setData(projection.customMime,projection.customData)}catch{}}if(projection.markdown){try{event.clipboardData.setData('text/markdown',projection.markdown)}catch{}}
        root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';
      }catch(error){event.preventDefault();if(command==='paste')failPaste(error);else {root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=String(error?.code||error?.message||error);}}
    });
    const syncCodeFocusLine=event=>{const row=targetElement(event.target)?.closest('[data-type=code]');if(row)scheduleStructuredCodeFocusLine(row,()=>{const p=this.preferences?.();return {selection:globalThis.getSelection?.(),preferences:{codeSyntax:typeof p?.codeSyntax==='string'?p.codeSyntax:undefined,codeLineNumbers:p?.codeLineNumbers===true,codeFocusLines:p?.codeFocusLines!==false,codeWrap:typeof p?.codeWrap==='string'?p.codeWrap:undefined,codeShowCopyControls:p?.codeShowCopyControls!==false}};});};
    for(const type of ['focusin','keyup','click','input'])registerRoot(type,syncCodeFocusLine);registerRoot('focusout',event=>{const row=targetElement(event.target)?.closest('[data-type=code]');if(row)clearStructuredCodeFocusLine(row);});
    registerRoot('click',async event=>{const button=targetElement(event.target)?.closest<HTMLElement>('[data-structured-copy-code]');if(!button)return;const blockId=button.closest<HTMLElement>('[data-block-id]')?.dataset.blockId,prefs=this.preferences?.()||{},selection=globalThis.getSelection?.(),descriptor=this.adapter.selectionDescriptorFromDOM(selection,{surfaceRoot:root});try{const projection=this.adapter.projectSystemClipboard({explicitTarget:{blockId,wholeBlock:true},clipboardMode:prefs.clipboardMode,preferences:prefs,document:root.ownerDocument});await writeStructuredClipboardCopy(root,projection);}catch{root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_UNAVAILABLE';}});
    registerRoot('click',event=>{if(event.defaultPrevented)return;const selected=this.adapter.selectedFragmentIdentity();if(selected.count>1)this.openActionSurface?.({host,blockId:selected.focusBlockId,invoker:event.target,root,multi:true});});
    registerRoot('structured-document-change',event=>{
      if(!event.detail?.result?.changed)return;
      const operation=event.detail.cameraMutation,block=operation&&this.adapter.findBlockRef(operation.targetId)?.block;
      this._syncState(event.detail.result.meta?.focusId);this.render();
      if(block&&operation===activeStructuralViewportMutation(root)){
        const current=()=>this.root===root&&activeStructuralViewportMutation(root)===operation;
        if(operation.kind==='move')root.focus({preventScroll:true});
        settleStructuredCreationCamera(root,this.adapter,block,{current,immediate:true,focus:operation.kind==='create'});
      }
      event.preventDefault();event.stopPropagation();
    });
    registerRoot('structured-focus-request',event=>{const id=event.detail?.blockId;if(!id||!this._blockRef(id))return;this._syncState(id);this.projectedDocumentToken=JSON.stringify(this.adapter.transactionDescriptor());this._restoreClipboardCaret(id,Number(event.detail?.offset)||0);event.preventDefault();event.stopPropagation();});
    registerRoot('structured-action-surface-request',event=>{
      const blockId=event.detail?.blockId;if(blockId)this.state.editor.selectedBlock=blockId;this.openActionSurface?.({host,blockId,multi:event.detail?.multi===true,invoker:event.detail?.invoker||event.target,root});
    });
    registerRoot('structured-insertion-request',event=>{
      const detail=event.detail||{},target=detail.target;if(!target)return;root.dataset.pendingStructuredInsertion=detail.request?.code||'INSERTION_REQUEST';
      const consumed=this.openInsertionChooser?.({host,target,request:detail.request,invoker:detail.invoker,returnFocus:detail.returnFocus,root});
      if(consumed){event.preventDefault();root.dataset.pendingStructuredInsertion='CHOOSER_BOUND';}
    });
  }
  tablePresentation:ReturnType<typeof bindStructuredTables>|null=null;
  _bootstrapRender(host,title){host.dataset.presentationState='loading';host.replaceChildren();const message=host.ownerDocument.createElement('span');message.textContent=T('جارٍ تحميل المحرر…','Loading editor…');host.append(message);}

  render(){
    const host=this.contentRoot||uiQuery('#blockList'),title=this.titleRoot||uiQuery('#documentTitle');if(!host||!title)return;
    const previousMode=host.dataset.structuredMode,structuralMutation=activeStructuralViewportMutation(host);
    if(previousMode&&previousMode!==this.state.surface.mode)host.ownerDocument.dispatchEvent(new CustomEvent('structured-editor-dismiss-actions',{detail:{documentId:this.adapter.identity().id}}));
    const selection=globalThis.getSelection?.(),activeElement=document.activeElement,active=host.contains(activeElement),sameProjection=this.boundRoot===host&&this.projectedDocumentActivation===this.adapter.transactionOwner.activeDocumentGeneration&&this.projectedDocumentToken&&JSON.parse(this.projectedDocumentToken)[0]===this.adapter.identity().id&&previousMode===this.state.surface.mode,bookmark=!structuralMutation&&active&&sameProjection?this.adapter.selectionDescriptorFromDOM(selection,{surfaceRoot:host}):null,backward=bookmark&&selection?.rangeCount&&selection.anchorNode===selection.getRangeAt(0).endContainer&&selection.anchorOffset===selection.getRangeAt(0).endOffset;this.root=host;const canonical=this._canonical();
    if(!canonical){this._bootstrapRender(host,title);return;}
    if(canonical.mode!==this.state.surface.mode)canonical.setMode(this.state.surface.mode);
    const tx=this.adapter.transactionDescriptor(),prefs=this.preferences?.()||{};
    const appearanceKey=JSON.stringify([tx.documentId,this.state.surface.mode,this.adapter.readOnly,...['emptyBlockDirection','codeSyntax','codeLineNumbers','codeWrap','codeFocusLines','codeShowCopyControls','alignment','density','focusOnInput','focusOnCommandRail','focusOnBlockSelection'].map(key=>prefs[key])]);
    const chromeKey=JSON.stringify([appearanceKey,document.documentElement.lang,document.documentElement.dir]);
    const presentationKey=JSON.stringify([tx.workingRevision,chromeKey]);
    const documentIdentity=this.adapter.transactionOwner.readonlySnapshot();
    if(this.boundRoot===host&&this.renderedPresentationKey===presentationKey&&this.renderedDocumentIdentity===documentIdentity&&host.firstElementChild){const text=this.titlePresentation?.()?.value??this.adapter.transactionOwner.readonlySnapshot().title;if(document.activeElement!==title&&title.textContent!==text)title.textContent=text;this.adapter.withProjectionRead(()=>canonical._syncSelectionPresentation(host));return;}
    const viewport=!structuralMutation&&active&&activeElement instanceof HTMLElement&&sameProjection?captureEditorViewport(activeElement):null;
    const renderViewport=!structuralMutation&&sameProjection?(viewport?.semantic&&viewport.editorHost===host?viewport:captureEditorRenderViewport(host,activeElement)):null;
    let restoredActiveViewport=false;
    // Structural cell focus has no inline caret bookmark. Preserve only the
    // real focused cell in the same mounted document activation and mode.
    const activation=this.adapter.transactionOwner.activeDocumentGeneration;
    const cellFocus=!structuralMutation&&activeElement instanceof HTMLElement&&activeElement.matches('[data-table-cell]')&&!activeElement.isContentEditable&&active&&this.boundRoot===host&&this.projectedDocumentActivation===activation&&this.projectedDocumentToken&&JSON.parse(this.projectedDocumentToken)[0]===tx.documentId&&previousMode===this.state.surface.mode
      ?{cellId:activeElement.dataset.tableCell,tableId:activeElement.closest('[data-structured-table]')?.getAttribute('data-structured-table')}:null;

    const documentState=this._syncState(null,documentIdentity);const titleText=this.titlePresentation?.()?.value??documentState.title;if(document.activeElement!==title)title.textContent=titleText;title.contentEditable=String(this.state.surface.mode==='edit'&&!this.adapter.readOnly);title.dir=this.adapter.inputDirectionResolver.resolve({persistedDirection:(documentState as any).titleDirection,content:documentState.title,fallbackDirection:document.documentElement.dir}).direction;title.dataset.empty=String(!String(documentState.title||'').trim());
    (canonical as CanonicalStructuredSurfaceHost & {presentationPreferences?:DonorHostOptions['preferences']}).presentationPreferences=this.preferences;
    const wasSuppressing=this.suppressContentCommit;this.suppressContentCommit=true;
    let localizedInPlace=false;
    try{
      if(this.boundRoot===host&&this.renderedDocumentIdentity===documentIdentity&&this.renderedTextAppearanceKey===appearanceKey&&this.renderedChromeKey!==chromeKey){
        localizedInPlace=canonical.presentationBridge.localizeTextBlocks(host);
        if(localizedInPlace)this.adapter.withProjectionRead(()=>canonical._syncSelectionPresentation(host));
      }
      if(!localizedInPlace&&(this.boundRoot!==host||this.renderedChromeKey!==chromeKey||!canonical.renderContentChangesInto(host,this.renderedDocumentIdentity,documentIdentity)))canonical.renderInto(host);
    }finally{this.suppressContentCommit=wasSuppressing;}
    this.renderedPresentationKey=presentationKey;this.renderedChromeKey=chromeKey;this.renderedTextAppearanceKey=appearanceKey;this.renderedDocumentIdentity=documentIdentity;this.projectedDocumentToken=JSON.stringify([tx.documentId,tx.workingRevision]);this.projectedDocumentActivation=activation;host.tabIndex=0;host.dataset.unifiedEditor='UnifiedEditor';title.dataset.unifiedEditorTitle='true';host.dataset.structuredSurfaceOwner=canonical.owner;host.dataset.structuredPresentationOwner=canonical.presentationBridge.owner;this._bindCanonicalContent(host,canonical);this.tablePresentation?.paint();
    if(cellFocus){
      // Do not steal focus from a live control, restore a removed cell, or
      // carry selection into another document or host.
      const doc=host.ownerDocument;
      if(!activeElement.isConnected&&host.isConnected&&!host.closest('[hidden],[inert]')&&doc.activeElement===doc.body&&activation===this.adapter.transactionOwner.activeDocumentGeneration&&this.adapter.identity().id===tx.documentId&&previousMode===this.state.surface.mode&&cellFocus.cellId&&cellFocus.tableId){
        const path=this.adapter.structurePath(cellFocus.cellId,documentIdentity.blocks);
        if(path.at(-1)?.id===cellFocus.cellId&&path.at(-2)?.id===cellFocus.tableId){
          const find=()=>{
            const table=host.querySelector('[data-structured-table="'+CSS.escape(cellFocus.tableId)+'"]');
            const direct=table?.querySelector('[data-table-cell="'+CSS.escape(cellFocus.cellId)+'"]'),scope=table?.querySelector('[data-table-cell-scope="'+CSS.escape(cellFocus.cellId)+'"]');
            const target=direct||scope?.closest('[data-table-cell]');
            return target instanceof HTMLElement&&target.closest('[data-structured-table]')===table&&!target.closest('[hidden],[inert]')?target:null;
          };
          if(!find())revealStructuredTablePath(host,path);
          const cell=find();
          if(cell&&doc.activeElement===doc.body){cell.focus({preventScroll:true});if(viewport){restoreEditorViewport(viewport,cell);restoredActiveViewport=true;}}
        }
      }
    }else if(bookmark&&!localizedInPlace){
      const selector=`[data-block-id="${CSS.escape(bookmark.blockId)}"] [data-structured-editable]`;
      if(!host.querySelector(selector))revealStructuredTablePath(host,this.adapter.structurePath(bookmark.blockId,documentIdentity.blocks));
      const editable=Array.from(host.querySelectorAll<HTMLElement>(selector)).find(element=>element.closest('[data-block-id]')?.getAttribute('data-block-id')===bookmark.blockId);
      if(editable){editable.focus({preventScroll:true});ensureInlineCaret(editable);const point=offset=>{const p=inlinePoint(editable,offset);return [p.node,p.offset] as const;};const a=point(bookmark.start),b=point(bookmark.end);selection.setBaseAndExtent((backward?b:a)[0],(backward?b:a)[1],(backward?a:b)[0],(backward?a:b)[1]);if(viewport){restoreEditorViewport(viewport,editable);restoredActiveViewport=true;}}
    }
    if(renderViewport&&!restoredActiveViewport&&sameProjection)restoreEditorRenderViewport(renderViewport,host);
    if(this.boundTitle!==title){
      this.titleListeners?.abort();this.titleListeners=new AbortController();this.boundTitle=title;
      const signal=this.titleListeners.signal;
      const commitTitle=(event:any=null)=>{title.dataset.empty=String(!String(title.textContent||'').trim());if(this.state.surface.mode!=='edit'||this.adapter.readOnly||title.dataset.composing==='true')return;title.dir=this.adapter.inputDirectionResolver.resolve({persistedDirection:(this.adapter.transactionOwner.readonlySnapshot() as any).titleDirection,content:title.textContent||'',fallbackDirection:document.documentElement.dir}).direction;const presentation=this.titlePresentation?.();if(presentation){presentation.onInput(title.textContent||'');if(event?.type==='blur')presentation.onBlur?.();return;}this.adapter.updateTitle(title.textContent||'',{readonlyProjection:true});this._syncState();};
      title.addEventListener('blur',commitTitle,{signal});title.addEventListener('input',commitTitle,{signal});
      title.addEventListener('compositionstart',()=>{title.dataset.composing='true';},{signal});
      title.addEventListener('compositionend',()=>{delete title.dataset.composing;commitTitle();},{signal});
    }
  }
  dispose(){if(this.root)disposeStructuredMeasuredPaint(this.root);this.root?.ownerDocument.dispatchEvent(new CustomEvent('structured-editor-dismiss-actions',{detail:{documentId:this.adapter.identity().id}}));this.canonicalHost?.cancelDOMGesture?.(this.root,'structured-editor-unmount');this.contentListeners?.abort();this.contentListeners=null;this.boundRoot=null;this.root=null;this.titleListeners?.abort();this.titleListeners=null;this.boundTitle=null;return true;}
  descriptor(){return this.canonicalHost?.descriptor?.()||{owner:'UnifiedEditorBootstrap',canonicalPending:true};}
}
export function createUnifiedEditorActions({preferences,transientOwner,getEditors}:{preferences:any;transientOwner:any;getEditors:()=>UnifiedEditor[]}){
 const listeners=new AbortController();
 const on=(target,kind,handler,capture=false)=>target.addEventListener(kind,handler,{capture,signal:listeners.signal});
 const renderEditors=(adapter=null)=>{for(const editor of getEditors())if(!adapter||editor.adapter===adapter)editor.render();};
 const readBlock=(adapter,id)=>adapter.withProjectionRead(()=>adapter.findBlockRef(id)?.block);
  const structuredActionPresentation=new StructuredActionSurfacePresentationHost({transientFocus:transientOwner,document,window});
  let activeObjectPane:{documentId:string;root:HTMLElement;element:HTMLElement;anchor:HTMLElement;close:(restore?:boolean)=>void}|null=null;
  const dismissDocumentActions=documentId=>{if(activeObjectPane?.documentId===documentId)activeObjectPane.close(false);for(const selector of ['#selectionToolbar','#blockMenu']){const element=uiQuery(selector);if(element?.dataset.documentId!==documentId)continue;for(const surface of ['selection-toolbar','block-selection-toolbar','block-menu'])structuredActionPresentation.closeSurface(surface,{restore:false,reason:'editor-lifecycle'});element.hidden=true;}};
  on(document,'structured-editor-dismiss-actions',event=>dismissDocumentActions(event.detail?.documentId));
  on(document,'focusin',event=>{const editor=getEditors().find(editor=>editor.root?.contains(event.target));if(!editor)return;const activeId=editor.adapter.identity().id;if(activeObjectPane&&activeObjectPane.root!==editor.root)activeObjectPane.close(false);for(const selector of ['#selectionToolbar','#blockMenu']){const element=uiQuery(selector);if(element?.dataset.documentId&&element.dataset.documentId!==activeId)dismissDocumentActions(element.dataset.documentId);}});
  const insertionPaletteState={target:null,host:null,invoker:null,current:null as (()=>boolean)|null};
  let insertionGeneration=0;
  const closeStructuredInsertionChooser=({restore=true,reason='explicit'}={})=>{
    const palette=uiQuery('#insertionPalette'),invoker=insertionPaletteState.invoker;
    const closed=structuredActionPresentation?.closeSurface('insertion-palette',{restore,reason})||false;
    if(palette){palette.hidden=true;delete palette.dataset.targetKind;delete palette.dataset.surface;delete palette.dataset.imageInsertError;}
    insertionPaletteState.target=null;insertionPaletteState.host=null;insertionPaletteState.invoker=null;insertionPaletteState.current=null;
    if(restore&&!closed)invoker?.focus?.({preventScroll:true});
    return true;
  };
  const makeStructuredChooserBlock=(type,tableSize?)=>{const structuredAdapter=insertionPaletteState.host?.adapter||null;
    if(!structuredAdapter?.treeKernel?.hasType?.(type)||typeof structuredAdapter?._allocateCommandBlockId!=='function')return null;
    const id=structuredAdapter._allocateCommandBlockId(`${type}-chooser`),base={id,type,align:'start',dir:'auto',bg:'none',indent:0};
    if(type==='toggle')return {...base,title:'',titleHtml:'',open:true,children:[{id:id+'-body',type:'paragraph',html:'',dir:'auto'}]};
    if(type==='code')return {...base,codeText:'',annotations:[],language:'text',languageMode:'AUTO',dir:'auto'};
    if(type==='table')return createStructuredTable(id,tableSize);
    return {...base,html:''};
  };
  const renderStructuredInsertionChooser=(query='')=>{
    const grid=uiQuery('#insertGrid'),target=insertionPaletteState.target,host=insertionPaletteState.host;if(!grid||!target||!host)return false;
    const structuredAdapter=host.adapter;const q=String(query||'').trim().toLowerCase();
    const types=structuredAdapter.withProjectionRead(()=>{
      if(host.mode!=='edit'||structuredAdapter.readOnly||!insertionPaletteState.current?.())return [];
      const document=structuredAdapter.transactionOwner.readonlySnapshot();
      const canonical=target.kind==='gap'?host._canonicalGapState(target):{ok:!!structuredAdapter.findBlockRef(target.blockId,document.blocks),state:{target,enabled:true}};
      if(!canonical?.ok||canonical.state.enabled!==true)return [];
      const parentId=canonical.state.target.parentId,parent=parentId?structuredAdapter.treeKernel.findRef(document.blocks,parentId)?.block:null;
      if(parentId&&!parent)return [];
      return (structuredAdapter.treeKernel.blockTypes||[]).filter(def=>def.type!=='table-cell'&&
        (!q||`${def.type} ${def.label} ${structuredBlockLabel(def.type)}`.toLowerCase().includes(q))&&
        (!parent||structuredAdapter.treeKernel.canContain(parent.type,def.type)));
    });
    grid.innerHTML=types.length?types.map(def=>`<button class="menuitem insertitem" type="button" role="option" data-canonical-insert-type="${escapeAttribute(def.type)}"><span class="insertico">${def.type==='table'?'<svg class="icon sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M12 4v16"/></svg>':def.type==='image'?'<svg class="icon sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-5 5 6"/></svg>':`<svg class="icon sm" aria-hidden="true"><use href="#${escapeAttribute(def.icon)}"/></svg>`}</span><span><strong>${escapeAttribute(structuredBlockLabel(def.type))}</strong><span class="insertdesc">${escapeAttribute(({paragraph:T('نص عادي','Plain text'),h2:T('عنوان قسم','Section heading'),h3:T('عنوان فرعي','Subheading'),toggle:T('قسم قابل للطي مع عناصر فرعية','Collapsible section with children'),bullet:T('قائمة نقطية','Bulleted item'),number:T('قائمة مرقمة','Numbered item'),callout:T('ملاحظة بارزة','Highlighted note'),quote:T('اقتباس','Quotation'),code:T('مصدر برمجي مع تمييز الصياغة','Source code with syntax coloring'),reference:T('مرجع مرتبط','Linked reference'),table:T('جدول قابل للتحرير مع صفوف وأعمدة','Editable table with rows and columns'),image:T('إدراج صورة من ملف','Insert an image from a file')})[def.type]||def.type)}</span></span><span></span></button>`).join(''):`<div class="insert-empty">${T('لا يوجد نوع كتلة متوافق مع هذا الموضع.','No compatible block type for this position.')}</div>`;
    if(types.some(def=>def.type==='table')){
      const size=grid.ownerDocument.createElement('button');
      size.type='button';size.className='menuitem insertitem';size.dataset.canonicalInsertType='table-size';
      size.textContent=T('جدول بحجم مخصص…','Custom table size…');size.setAttribute('role','option');
      grid.append(size);
    }
    return true;
  };
  const openStructuredInsertionChooser=({host,target,request,invoker,returnFocus,root}:{host?:CanonicalStructuredSurfaceHost;target?:Record<string,unknown>;request?:{ok?:boolean;status?:string};invoker?:HTMLElement;returnFocus?:HTMLElement;root?:HTMLElement}={})=>{
    if(!request?.ok||request.status!=='INSERTION_REQUEST'||!host||!target)return false;
    const palette=uiQuery('#insertionPalette'),meta=uiQuery('#insertMeta'),context=uiQuery('#insertContext'),search=uiQuery<HTMLInputElement>('#insertSearch'),grid=uiQuery('#insertGrid');
    if(!palette||!search||!grid)return false;
    if(insertionPaletteState.host)closeStructuredInsertionChooser({restore:false,reason:'new-insertion-target'});
    const generation=++insertionGeneration,owner=host.adapter.transactionOwner,identity=host.adapter.identity(),activation=owner.activeDocumentGeneration;
    const originRoot=root||getEditors().find(editor=>editor.adapter===host.adapter&&editor.root?.contains(invoker))?.root;
    const activationCurrent=()=>generation===insertionGeneration&&host.mode==='edit'&&!host.adapter.readOnly&&owner.activeDocumentGeneration===activation&&host.adapter.identity().id===identity.id&&!!originRoot?.isConnected&&!originRoot.closest('[hidden],[inert]')&&getEditors().some(editor=>editor.adapter===host.adapter&&editor.root===originRoot);
    insertionPaletteState.current=activationCurrent;
    if(!activationCurrent())return false;
    insertionPaletteState.target=clone(target);insertionPaletteState.host=host;insertionPaletteState.invoker=invoker||document.activeElement;
    palette.dataset.unifiedEditorAction='insertion';palette.dataset.surface=host.adapter.domainKind||'structured';palette.dataset.targetKind=String(target.kind||'gap');palette.dataset.canonicalInsertionBinding='StructuredInsertionTargetOwner';
    if(context)context.textContent=T('إضافة كتلة','Add block');if(meta)meta.textContent=`${T('المستوى','Level')} ${target.depth}`;search.value='';renderStructuredInsertionChooser('');
    search.oninput=()=>renderStructuredInsertionChooser(search.value);
    grid.onclick=async event=>{
      const button=targetElement(event.target)?.closest<HTMLButtonElement>('[data-canonical-insert-type]');
      if(!button||button.disabled)return;
      if(!insertionPaletteState.current?.()){closeStructuredInsertionChooser({restore:false,reason:'stale-activation'});return;}
      event.preventDefault();
      event.stopPropagation();
      const type=button.dataset.canonicalInsertType,target=insertionPaletteState.target,origin=insertionPaletteState.invoker;
      const report=(code,tone='error')=>(window as any).CEPFoundation?.workspace?.status(code,tone);
      if(type==='table-size'){
        const form=grid.ownerDocument.createElement('fieldset');
        form.className='structured-table-size';
        const fields=[];
        for(const [name,label] of [['rows',T('الصفوف','Rows')],['columns',T('الأعمدة','Columns')]]){
          const wrapper=grid.ownerDocument.createElement('label'),input=grid.ownerDocument.createElement('input');
          wrapper.textContent=label;input.type='number';input.min='1';input.step='1';input.value='2';input.dataset.tableSize=name;
          wrapper.append(input);form.append(wrapper);fields.push(input);
        }
        const insert=grid.ownerDocument.createElement('button');insert.type='button';insert.className='btn';
        insert.textContent=T('إدراج الجدول','Insert table');insert.dataset.canonicalInsertType='table';
        form.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();insert.click();}});
        form.append(insert);
        grid.append(form);
        fields[0].focus({preventScroll:true});
        for(const child of [...grid.children])if(child!==form)child.remove();
        return;
      }
      try{
        let block:StructuredBlock;
        if(type==='image'){
          const pinned=host.adapter.transactionDescriptor();button.disabled=true;delete palette.dataset.imageInsertError;
          closeStructuredInsertionChooser({restore:false,reason:'image-file-picker'});
          const file=await chooseStructuredImage(palette.ownerDocument,{portable:true});
          if(!file){if(generation===insertionGeneration&&origin?.isConnected)origin.focus({preventScroll:true});return;}
          const stillActive=()=>{
            const now=host.adapter.transactionDescriptor();
            return activationCurrent()&&now.documentId===pinned.documentId&&
              now.workingRevision===pinned.workingRevision&&getEditors().some(editor=>editor.adapter===host.adapter&&editor.root?.isConnected);
          };
          if(!stillActive())throw Error('IMAGE_INSERT_TARGET_CHANGED');
          block=await loadStructuredImageFile(file);
          if(!stillActive())throw Error('IMAGE_INSERT_TARGET_CHANGED');
        }else{
          const fields=[...grid.querySelectorAll<HTMLInputElement>('[data-table-size]')];
          const invalid=fields.find(input=>!input.validity.valid||!Number.isSafeInteger(input.valueAsNumber)||input.valueAsNumber<1);
          if(invalid){invalid.focus();invalid.reportValidity();return;}
          const size=fields.length?Object.fromEntries(fields.map(input=>[input.dataset.tableSize,input.valueAsNumber])):undefined;
          block=makeStructuredChooserBlock(type,size);
        }
        if(!block)return;
        const current=target.blockId&&readBlock(host.adapter,target.blockId);
        if(target.sourceToken&&JSON.stringify(current)!==target.sourceToken){report('SOURCE_CHANGED_REOPEN_INSERTION','info');return;}
        const cameraMutation=beginStructuralViewportMutation(originRoot,host.adapter,'create',target.parentId||target.blockId||null);
        let result;
        if(target.kind==='gap')result=host.routeInsertionGap(target,{block,type});
        else if(target.kind==='replace-empty'){
          block.id=current.id;block.dir=current.dir||'auto';block.align=current.align||'start';
          result=host.routeCommand('block.insert',{target,block,type,blockId:current.id});
        }else{
          const tail=target.afterHtml?.trim()?{...clone(current),id:host.adapter._allocateCommandBlockId('caret-tail'),html:target.afterHtml,children:[]}:null;
          result=host.routeCommand('block.insert',{target,block,type,intent:{type:'splitInsert',blockId:current.id,before:target.beforeHtml,insertedBlock:block,tailBlock:tail}});
        }
        if(result?.ok===false){finishStructuralViewportMutation(cameraMutation);report(result.code||result.reason);return;}
        if(result?.changed){
          commitStructuralViewportMutation(cameraMutation,block.id);
          const cameraEpoch=viewportIntentEpoch(originRoot.ownerDocument);
          closeStructuredInsertionChooser({restore:false,reason:'inserted'});renderEditors();
          const cameraRevision=host.adapter.workingRevision;
          const current=()=>activationCurrent()&&viewportIntentEpoch(originRoot.ownerDocument)===cameraEpoch&&host.adapter.workingRevision===cameraRevision;
          settleStructuredCreationCamera(originRoot,host.adapter,block,{current});
        }else finishStructuralViewportMutation(cameraMutation);
      }catch(error){
        const code=String(error.message||error);
        if(type==='image'){
          palette.dataset.imageInsertError=code;
          if(generation===insertionGeneration&&origin?.isConnected)origin.focus({preventScroll:true});
        }
        report(type==='image'?structuredImageImportMessage(code):code);
      }
      finally{button.disabled=false;}
    };
    structuredActionPresentation.openInsertionPalette({element:palette,invoker:insertionPaletteState.invoker,anchorRect:insertionPaletteState.invoker?.getBoundingClientRect?.(),fallbackFocus:returnFocus,onClose:()=>{insertionPaletteState.target=null;insertionPaletteState.host=null;insertionPaletteState.invoker=null;insertionPaletteState.current=null;}});
    palette.hidden=false;requestAnimationFrame(()=>search.focus({preventScroll:true}));return true;
  };

  const openStructuredActionSurface=({host,blockId,invoker,root,inline=false,multi=false,editLink=false,linkHref,objectPane}:{host?:CanonicalStructuredSurfaceHost;blockId?:string;invoker?:EventTarget|null;root?:HTMLElement;inline?:boolean;multi?:boolean;editLink?:boolean;linkHref?:string;objectPane?:ContentPaneRequest}={})=>{
    if(objectPane){
      if(!host||!root||!root.isConnected||!root.contains(objectPane.anchor)||root.closest('[hidden],[inert]')||objectPane.signal.aborted||!readBlock(host.adapter,objectPane.blockId))return null;
      if(activeObjectPane?.anchor===objectPane.anchor&&!objectPane.selectionToolbar&&!objectPane.contextMenu&&activeObjectPane.element.dataset.objectContextMenu!=='true'&&activeObjectPane.element.dataset.cellSelectionToolbar!=='true'){activeObjectPane.close(true);objectPane.onClose?.();return null;}
      activeObjectPane?.close(false);
      for(const surface of ['selection-toolbar','block-selection-toolbar','block-menu'])structuredActionPresentation.closeSurface(surface,{restore:false,reason:'object-pane'});
      const element=document.createElement('section'),header=document.createElement('header'),title=document.createElement('strong'),dismiss=document.createElement('button');
      element.className='structured-object-pane';element.dataset.objectPaneOwner=objectPane.owner;element.setAttribute('role','dialog');element.setAttribute('aria-label',objectPane.title);element.dir=document.documentElement.dir;
      title.textContent=objectPane.title;dismiss.type='button';dismiss.className='btn';dismiss.textContent='×';dismiss.setAttribute('aria-label',T('إغلاق','Close'));
      if(objectPane.contextMenu){element.dataset.objectContextMenu='true';element.setAttribute('role','menu');element.style.maxHeight='min(60vh, 480px)';element.style.overflowY='auto';element.innerHTML=structuredActionPresentation.renderGenericMenu({title:objectPane.title,items:objectPane.contextMenu.items,dismissLabel:T('إغلاق','Close')});}else{header.append(title,dismiss);element.append(header,objectPane.content);}
      if(objectPane.selectionToolbar){element.dataset.cellSelectionToolbar='true';element.setAttribute('role','toolbar');element.style.cssText='width:max-content;max-width:calc(100vw - 16px);padding:6px';header.hidden=true;element.onpointerdown=e=>{if((e.target as Element)?.closest('button'))e.preventDefault();};}
      // Contextual tools must not change document geometry. Inline editing of
      // actual content remains separate from an action surface.
      document.body.append(element);
      const documentId=host.adapter.identity().id,anchor=objectPane.anchor,mode=host.mode;
      element.dataset.documentId=documentId;element.dataset.structuredObjectBlock=objectPane.blockId;
      const close=(restore=true)=>{if(activeObjectPane?.element===element)structuredActionPresentation.closeSurface('generic-action-menu',{restore,reason:'object-pane-close'});};
      const valid=()=>activeObjectPane?.element===element&&!objectPane.signal.aborted&&element.isConnected&&root.isConnected&&root.contains(anchor)&&!root.closest('[hidden],[inert]')&&host.adapter.identity().id===documentId&&host.mode===mode;
      const observer=new MutationObserver(()=>{if(!valid())close(false);});
      const abort=()=>close(false);
      activeObjectPane={documentId,root,element,anchor,close};
      const reposition=()=>{if(activeObjectPane?.element!==element)return;if(!valid()){close(false);return;}if(element.dataset.placement==='inline')return;const target=objectPane.visualAnchor?.()||anchor;structuredActionPresentation.placeAnchored(element,target.getBoundingClientRect(),{adjacent:target!==anchor});};
      const resize=new ResizeObserver(reposition);
      const cleanup=()=>{observer.disconnect();resize.disconnect();window.removeEventListener('resize',reposition);document.removeEventListener('scroll',reposition,true);objectPane.signal.removeEventListener('abort',abort);if(activeObjectPane?.element===element)activeObjectPane=null;anchor.setAttribute('aria-expanded','false');element.remove();objectPane.onClose?.();};
      if(!structuredActionPresentation.openGenericMenu({element,invoker:anchor,anchorRect:anchor.getBoundingClientRect(),actionOwner:objectPane.owner,fallbackFocus:()=>root.isConnected?root:null,onClose:cleanup})){cleanup();return null;}
      anchor.setAttribute('aria-expanded','true');dismiss.onclick=()=>close(true);objectPane.signal.addEventListener('abort',abort,{once:true});
      if(objectPane.contextMenu){const preview=event=>{const button=event.target.closest?.('[data-foundation-command]');objectPane.contextMenu?.preview?.(button&&!button.disabled&&valid()?button.dataset.foundationCommand:null);};element.addEventListener('pointerover',preview);element.addEventListener('focusin',preview);element.addEventListener('pointerleave',()=>objectPane.contextMenu?.preview?.(null));element.addEventListener('focusout',event=>{if(!element.contains(event.relatedTarget))objectPane.contextMenu?.preview?.(null);});element.querySelector<HTMLButtonElement>('[data-menu-dismiss]').onclick=()=>close(true);element.addEventListener('click',event=>{const target=event.target as Element,button=target.closest<HTMLButtonElement>('[data-foundation-command]');if(!button||!element.contains(button))return;event.preventDefault();event.stopPropagation();if(button.disabled||!valid()){if(!valid())close(false);return;}const id=button.dataset.foundationCommand!;close(false);objectPane.contextMenu!.invoke(id);});}
      reposition();
      observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','inert']});for(let ancestor=root.parentElement;ancestor;ancestor=ancestor.parentElement)observer.observe(ancestor,{childList:true,attributes:true,attributeFilter:['hidden','inert']});resize.observe(element);window.addEventListener('resize',reposition);document.addEventListener('scroll',reposition,true);
      queueMicrotask(()=>{if(activeObjectPane?.element!==element||objectPane.selectionToolbar)return;
        (objectPane.initialFocus?.()||element.querySelector<HTMLElement>('[data-context-menu-search],[data-table-pane-tab]')||dismiss).focus({preventScroll:true});});
      return {close,reposition};
    }
    if(!inline&&!multi||multi&&activeObjectPane?.element.dataset.cellSelectionToolbar==='true')activeObjectPane?.close(false);
    const menu=uiQuery(inline||multi?'#selectionToolbar':'#blockMenu');if(!menu||!host)return false;menu.dataset.unifiedEditorAction=inline||multi?'selection':'block-menu';
    const anchorInvoker=targetElement(invoker??null);const actionRoot=root??uiQuery('#centerPane')??document.body;
    menu.dataset.documentId=host.adapter.identity().id;
    const legacy=uiQuery('#blockSelectionToolbar');if(legacy)legacy.hidden=true;
    if(multi){
      const adapter=host.adapter;try{for(const bridge of getEditors())if(bridge.adapter===adapter)bridge.flushInput();}catch(error){(window as any).CEPFoundation?.workspace?.status(error.message,'error');return false;}const selected=adapter.selectedFragmentIdentity(),ids=[...selected.blockIds];
      structuredActionPresentation.closeSurface('selection-toolbar',{restore:false,reason:'block-selection'});
      structuredActionPresentation.closeSurface('block-menu',{restore:false,reason:'block-selection'});
      if(!ids.length){structuredActionPresentation.closeSurface('block-selection-toolbar',{restore:false,reason:'empty'});menu.hidden=true;return false;}
      const identity=adapter.identity(),activation=adapter.transactionOwner.activeDocumentGeneration,context={mode:host.mode,blockIds:ids,route:'structured-selection-toolbar'},availability=adapter.availability('block.deleteMany',context);let invocationRevision=identity.workingRevision;
      const selectionCurrent=()=>{const current=adapter.identity(),selection=adapter.selectedFragmentIdentity();return actionRoot.isConnected&&!actionRoot.closest('[hidden],[inert]')&&adapter.transactionOwner.activeDocumentGeneration===activation&&current.id===identity.id&&!['focus','inline'].includes(selection.mode)&&JSON.stringify(selection.blockIds)===JSON.stringify(ids);};
      const valid=()=>selectionCurrent()&&adapter.identity().workingRevision===invocationRevision;
      const close=()=>structuredActionPresentation.closeSurface('block-selection-toolbar',{restore:false,reason:'explicit'});
      menu.dataset.selectionKind='blocks';menu.setAttribute('aria-label',T('أوامر الكتل المحددة','Selected block actions'));
      menu.innerHTML=`<span class="selection-context" role="status"><b>${ids.length}</b> ${T('كتلة','blocks')}</span><button class="btn icononly" data-selected-command="copy" aria-label="${T('نسخ التحديد','Copy selection')}" title="${T('نسخ التحديد','Copy selection')}"><svg class="icon" aria-hidden="true"><use href="#i-copy"></use></svg></button><button class="btn icononly" data-selected-command="cut" ${host.mode==='edit'&&!adapter.readOnly?'':'disabled'} aria-label="${T('قص التحديد','Cut selection')}" title="${T('قص التحديد (Ctrl+X)','Cut selection (Ctrl+X)')}">✂</button><button class="btn icononly" data-selected-command="paste" ${host.mode==='edit'&&!adapter.readOnly?'':'disabled'} aria-label="${T('لصق بعد التحديد','Paste after selection')}" title="${T('لصق بعد التحديد (Ctrl+V)','Paste after selection (Ctrl+V)')}">▣</button><button class="btn icononly" data-selected-command="delete" ${availability.enabled?'':'disabled'} aria-label="${T('حذف التحديد','Delete selection')}" title="${escapeAttribute(availability.reason||T('حذف التحديد','Delete selection'))}"><svg class="icon" aria-hidden="true"><use href="#i-trash"></use></svg></button><button class="btn icononly" data-selected-command="details" aria-label="${T('أوامر الكتلة النشطة فقط','Active block actions only')}" title="${T('أوامر الكتلة النشطة فقط','Active block actions only')}" aria-haspopup="dialog">⋯</button><button class="btn icononly" data-selected-command="mode" aria-pressed="${actionRoot.dataset.structuredSelectionMode==='blocks'}" aria-label="${T('وضع تحديد الكتل','Block selection mode')}" title="${T('وضع تحديد الكتل: النقر داخل الجسم يحدد الكتلة','Block selection mode: click the body to select a block')}">▣</button><button class="btn icononly" data-selected-command="clear" aria-label="${T('إلغاء التحديد','Clear selection')}" title="${T('إلغاء التحديد','Clear selection')}">×</button>`;
      menu.onpointerdown=event=>event.preventDefault();
      const handleSelectionCommand=async event=>{
        event.stopPropagation();const button=targetElement(event.target)?.closest<HTMLButtonElement>('[data-selected-command]');if(!button||button.disabled)return;
        const f=(window as any).CEPFoundation;
        if(!selectionCurrent()||menu.onclick!==handleSelectionCommand){close();f?.workspace?.status(T('تغير التحديد؛ أعد فتح الأمر.','Selection changed; reopen the command.'),'info');return;}invocationRevision=adapter.identity().workingRevision;
        try{
          const command=button.dataset.selectedCommand,clipboardCurrent=()=>valid()&&menu.isConnected&&!menu.hidden&&menu.onclick===handleSelectionCommand&&menu.dataset.documentId===identity.id&&host.mode==='edit'&&!adapter.readOnly;
          if(command==='copy'){const prefs=preferences.values({family:'structured'});await writeStructuredClipboardCopy(actionRoot,adapter.projectSystemClipboard({clipboardMode:prefs.clipboardMode,preferences:prefs,document:actionRoot.ownerDocument}));return;}
          if(command==='cut'){
            const prefs=preferences.values({family:'structured'}),plain=adapter.projectSystemClipboard({clipboardMode:'formatted',preferences:prefs,document:actionRoot.ownerDocument});
            assertStructuredImageCutProjection(plain);const projection=adapter.clipboardOwner.prepareSystemCut(plain);
            try{const receipt=await writeStructuredClipboardCopy(actionRoot,projection);if(!valid()||host.mode!=='edit'||adapter.readOnly)throw Error('STRUCTURED_CUT_TARGET_CHANGED');actionRoot.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';const boundary=attemptClipboardPresentation(actionRoot,()=>captureStructuredCutBoundary(adapter,actionRoot,projection.canonicalPayload.blocks));try{await adapter.clipboardOwner.completeSystemCut(projection,receipt,{mode:host.mode,current:clipboardCurrent});}catch(error){attemptClipboardPresentation(actionRoot,()=>cancelStructuredCutBoundary(boundary));throw error;}attemptClipboardPresentation(actionRoot,()=>commitStructuredCutBoundary(boundary,adapter));settleClipboardPresentation(actionRoot,()=>{close();renderEditors(adapter);return !boundary?false:viewportIntentEpoch(actionRoot.ownerDocument)===boundary.viewport.intentEpoch?settleStructuredCutBoundary(boundary,adapter,actionRoot,id=>revealStructuredTablePath(actionRoot,adapter.structurePath(id))):'superseded';});actionRoot.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';}
            catch(error){adapter.clipboardOwner.abandonSystemCut(projection);actionRoot.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';actionRoot.dataset.clipboardError=String(error?.code||error?.message||error);throw error;}return;
          }
          if(command==='paste'){
            if(host.mode!=='edit'||adapter.readOnly)throw Error('EDIT_MODE_REQUIRED');
            const data=await readStructuredSystemPaste(actionRoot.ownerDocument);
            if(!clipboardCurrent())throw Error('STRUCTURED_PASTE_TARGET_CHANGED');
            if(!data.types.length)throw Error('EMPTY_CLIPBOARD_FRAGMENT');
            close();actionRoot.dispatchEvent(new Event('structured-clear-table-selections'));actionRoot.focus({preventScroll:true});return dispatchStructuredPaste(actionRoot,data,'source',{awaitCompletion:true,queue:true});
          }
          if(command==='mode'){const active=actionRoot.dataset.structuredSelectionMode!=='blocks';if(active)actionRoot.dataset.structuredSelectionMode='blocks';else delete actionRoot.dataset.structuredSelectionMode;button.setAttribute('aria-pressed',String(active));return;}if(command==='clear'){delete actionRoot.dataset.structuredSelectionMode;adapter.selection.clear();close();renderEditors(adapter);return;}
          if(command==='details'){close();openStructuredActionSurface({host,blockId:selected.focusBlockId||ids.at(-1),invoker:anchorInvoker,root:actionRoot});return;}
          if(command==='delete'){
            close();if(!valid())throw Error('STRUCTURED_SELECTION_CHANGED');
            const result=host.routeCommand('block.deleteMany',context);if(result?.ok===false){f?.workspace?.status(result.code,'error');return;}adapter.selection.clear();renderEditors(adapter);
          }
        }catch(error){f?.workspace?.status(String(error?.message||error),'error');}
      };
      menu.onclick=handleSelectionCommand;
      const row=uiQuery(`[data-structured-block-id="${CSS.escape(selected.focusBlockId||ids.at(-1))}"]`,actionRoot),rect=row?.getBoundingClientRect()||anchorInvoker?.getBoundingClientRect?.()||actionRoot.getBoundingClientRect();
      structuredActionPresentation.syncBlockSelectionToolbar({element:menu,anchorRect:rect,invoker:anchorInvoker});return true;
    }
    menu.dataset.selectionKind=inline?'text':'block';
    if(inline){structuredActionPresentation.closeSurface('block-selection-toolbar',{restore:false,reason:'text-selection'});menu.setAttribute('aria-label',T('أدوات النص المحدد','Selected text actions'));}
    if(!inline&&!multi){
      // Commit the focused editor before capturing the menu revision; blur must not invalidate its own menu.
      try{for(const bridge of getEditors())bridge.flushInput();}catch(error){(window as any).CEPFoundation?.workspace?.status(error.message,'error');return false;}
      if(!mountCanonicalBlockMenu({menu,host,blockId,preferences:preferences.values({family:'structured'}),presentation:structuredActionPresentation,invoker:anchorInvoker,root:actionRoot,render:()=>{renderEditors();},openInsertion:openStructuredInsertionChooser}))return false;
      structuredActionPresentation.openBlockMenu({element:menu,anchorRect:anchorInvoker?.getBoundingClientRect?.()||actionRoot.getBoundingClientRect(),invoker:anchorInvoker,fallbackFocus:actionRoot});
      const rect=menu.getBoundingClientRect();menu.dataset.flyout=innerWidth-rect.right>=288?'right':rect.left>=288?'left':'right';
      structuredActionPresentation.focusFirst('block-menu');return true;
    }
    // Inline formatting does not need the structural block-menu census. Resolve
    // that menu only when requested, rather than on every selectionchange.
    const descriptors=inline?[]:host.adapter.actionDescriptors('block-menu',{mode:host.mode,blockId}).descriptors,block=readBlock(host.adapter,blockId),isCode=block?.type==='code';
    const selectionBookmark=inline?clone(host.adapter.selectedFragmentIdentity().inlineRange):null,selectionIdentity=inline?host.adapter.identity():null,selectionSource=selectionBookmark?clone(readBlock(host.adapter,selectionBookmark.blockId)):null;const selectionTextToken=block=>JSON.stringify([block?.type,block?.html,block?.titleHtml,block?.title,block?.codeText,block?.annotations]);
    if(inline){
      renderTextSelectionToolbar(menu,{type:block?.type||'paragraph'},{readFormat:host.mode==='read',T,TYPE:type=>({label:structuredBlockLabel(type)}),svg:id=>`<svg class="icon" aria-hidden="true"><use href="#${id}"></use></svg>`,esc:escapeAttribute,colorSwatches:(kind,code=false)=>renderTextSelectionColorSwatches(kind,{code,T,esc:escapeAttribute,canonical:true})});
      menu.querySelectorAll<HTMLElement>('[data-inline]').forEach(node=>node.dataset.canonicalInlineMark=node.dataset.inline);
      menu.querySelector<HTMLElement>('[data-selection-code-clear]')?.setAttribute('data-canonical-inline-mark','clear');
      if(host.adapter.readOnly){menu.querySelectorAll<HTMLButtonElement>('[data-inline],[data-canonical-inline-mark]').forEach(button=>{button.disabled=true;button.title=T('المادة للقراءة فقط','Material is read only');});menu.querySelectorAll<HTMLDetailsElement>('.selection-picker').forEach(picker=>picker.inert=true);}
    }else menu.innerHTML=descriptors.map(item=>`<button class="menuitem" data-canonical-action="${escapeAttribute(item.actionId)}" ${item.enabled?'':'disabled'}>${escapeAttribute('label' in item ? item.label : item.actionId)}</button>`).join('');
    const restoreInlineSelection=descriptor=>{
      renderEditors(host.adapter);
      const editable=uiQuery(`[data-block-id="${CSS.escape(descriptor.blockId)}"] [data-structured-editable]`,actionRoot);
      if(!editable?.isConnected)return;
      const anchorOffset=descriptor.anchorOffset??descriptor.start,focusOffset=descriptor.focusOffset??descriptor.end;
      const range=host.adapter.selectionDOMBridge.projectInlineRange({blockId:descriptor.blockId,anchorOffset,focusOffset},{resolveEditable:()=>editable,surfaceRoot:actionRoot});
      if(!range)return;
      editable.focus({preventScroll:true});const selection=editable.ownerDocument.defaultView.getSelection(),backward=anchorOffset>focusOffset;
      selection.setBaseAndExtent(backward?range.endContainer:range.startContainer,backward?range.endOffset:range.startOffset,backward?range.startContainer:range.endContainer,backward?range.startOffset:range.endOffset);
      host.adapter.selectInlineRange(descriptor);
      openStructuredActionSurface({host,blockId:descriptor.blockId,invoker:editable,root:actionRoot,inline:true});
    };
    menu.onpointerdown=event=>{if(!targetElement(event.target)?.closest('input,textarea,select,[data-palette-settings]'))event.preventDefault();};menu.onclick=async event=>{
      // Formatting replaces toolbar descendants synchronously. An event whose
      // target was detached must not reach the legacy document outside handler
      // and be mistaken for a click outside this canonical action surface.
      event.stopPropagation();
      const button=targetElement(event.target)?.closest<HTMLButtonElement>('button');if(!button||button.disabled)return;
      try{
      if(button.dataset.selectionAction==='copy-selection'){
        const adapter=host.adapter,doc=actionRoot.ownerDocument,identity=adapter.identity(),canonical=adapter.selectedFragmentIdentity(),selection=doc.getSelection(),live=adapter.selectionDescriptorFromDOM(selection,{surfaceRoot:actionRoot});
        const sameRange=(a,b)=>!!a&&!!b&&a.blockId===b.blockId&&a.start===b.start&&a.end===b.end&&a.end>a.start;
        // A keyboard-focused toolbar may retain a canonical bookmark after native focus moves.
        // A different live range, changed revision or different selection owner must never copy the old block.
        if(!actionRoot.isConnected||!selectionIdentity||identity.id!==selectionIdentity.id||identity.workingRevision!==selectionIdentity.workingRevision||canonical.mode!=='inline'||!sameRange(canonical.inlineRange,selectionBookmark)||selectionTextToken(readBlock(adapter,selectionBookmark.blockId))!==selectionTextToken(selectionSource)||(!live&&(!menu.contains(doc.activeElement)||(selection?.rangeCount&&!selection.isCollapsed)))||(live&&!sameRange(live,selectionBookmark))){actionRoot.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_TARGET_CHANGED';throw Error('SELECTION_CHANGED_RESELECT');}
        const prefs=preferences.values({family:'structured'}),projection=adapter.projectSystemClipboard({inlineDescriptor:live||selectionBookmark,clipboardMode:prefs.clipboardMode,preferences:prefs,document:doc});
        await writeStructuredClipboardCopy(actionRoot,projection);return;
      }
      if(button.dataset.selectionAction==='block-menu'){structuredActionPresentation.dismissTop('explicit',{restore:false});openStructuredActionSurface({host,blockId,invoker:anchorInvoker,root:actionRoot});return;}
      if(button.dataset.canonicalInlineMark){
        const live=host.adapter.selectionDescriptorFromDOM(globalThis.getSelection?.(),{surfaceRoot:actionRoot}),descriptor=!editLink&&live?.blockId===selectionBookmark?.blockId?live:selectionBookmark;if(!descriptor||live&&live.blockId!==selectionBookmark?.blockId)return;const identity=host.adapter.identity();if(identity.id!==selectionIdentity.id||selectionTextToken(readBlock(host.adapter,descriptor.blockId))!==selectionTextToken(selectionSource)){(window as any).CEPFoundation?.workspace?.status('SELECTION_CHANGED_RESELECT','info');return;}const requestedMark=button.dataset.canonicalInlineMark,mark=requestedMark==='unlink'?'link':requestedMark,current=readBlock(host.adapter,descriptor.blockId);if(!current)return;
        let value=button.dataset.canonicalInlineValue||null;
        const execute=(nextValue=value)=>executeStructuredSelectionAction({adapter:host.adapter,blockId:current.id,range:descriptor,mark,value:nextValue,operation:requestedMark==='unlink'||['color','highlight'].includes(mark)&&(!nextValue||nextValue==='transparent')?'remove':editLink&&mark==='link'?'apply':'toggle',document:actionRoot.ownerDocument,commit:patch=>host.updateContent(current.id,patch,{readonlyProjection:true})});
        if(mark==='link'&&requestedMark!=='unlink'){
          const field=current.type==='toggle'?'titleHtml':'html',state=host.adapter.richContentOwner.inlineMarkState(String(current[field]??''),descriptor,'link',{document:actionRoot.ownerDocument});
          if(!state.active||editLink){const workspace=(window as any).CEPFoundation?.workspace;if(!workspace?.inlineEdit)return;for(const editor of getEditors())editor.flushInput();const linkIdentity=host.adapter.identity(),linkSource=selectionTextToken(readBlock(host.adapter,current.id));
            let completion:ReturnType<typeof mountContextualCompletion>|null=null;
            let reference:{id:string;revision:string;surface:'learn'|'library';blockId?:string;url:string}|null=null;
            const client=createLocalPersistenceClient();
            const editor=workspace.inlineEdit({title:T('رابط النص المحدد','Selected text link'),value:linkHref||'https://',anchor:()=>uiQuery(`[data-block-id="${CSS.escape(current.id)}"] [data-structured-editable]`,actionRoot)||anchorInvoker,commit:async url=>{
              const identity=host.adapter.identity();if(identity.id!==linkIdentity.id||selectionTextToken(readBlock(host.adapter,current.id))!==linkSource)return {ok:false,code:'SELECTION_CHANGED_REOPEN_LINK'};
              if(reference?.url===url){
                const selected=reference;
                const actual=selected.blockId
                  ?await client.request('GET','/v1/persistence/reference-target?'+new URLSearchParams({documentId:selected.id,surface:selected.surface,blockId:selected.blockId}))
                  :await client.readDocument(selected.id);
                if(reference!==selected||!actual.ok||actual.revisionId!==selected.revision||selected.blockId&&
                  (actual.documentId!==selected.id||actual.surface!==selected.surface||actual.blockId!==selected.blockId)||
                  host.adapter.identity().id!==linkIdentity.id||selectionTextToken(readBlock(host.adapter,current.id))!==linkSource){
                  return {ok:false,code:'REFERENCE_SELECTION_OR_REVISION_CHANGED'};
                }
              }
              const result=execute(url);if(result.ok===false)return result;renderEditors(host.adapter);return result;
            },onClose:()=>completion?.dispose(),onCommitted:()=>restoreInlineSelection(descriptor)});
            const doc=actionRoot.ownerDocument,search=doc.createElement('input'),label=doc.createElement('label'),trigger=doc.createElement('button');
            trigger.type='button';trigger.className='btn';trigger.textContent=T('بحث في مصادر CEP','Find a CEP source');
            label.append(doc.createTextNode(T('اسم المستند أو القسم','Document or section name')),search);label.hidden=true;
            search.type='search';search.maxLength=240;search.dir='auto';search.autocomplete='off';
            editor.input.after(trigger,label);
            type Target={id:string;revision:string;surface:'learn'|'library';title:string;blockId?:string};
            let target:Target|null=null,blocks:Target[]=[];
            const linkTo=(item:Target)=>{
              const route='/?'+new URLSearchParams({surface:item.surface,sourceDocumentId:item.id})+(item.blockId?'#block-'+encodeURIComponent(item.blockId):'');
              reference={...item,url:route};editor.input.value=route;
            };
            trigger.onclick=()=>{
              label.hidden=!label.hidden;trigger.setAttribute('aria-expanded',String(!label.hidden));
              if(label.hidden){completion?.hide();editor.input.focus();return;}
              if(!completion)completion=mountContextualCompletion(search,{inline:true,tabCycle:true,delay:90,
                candidates:async(query,signal)=>{
                  if(target){
                    const needle=query.toLocaleLowerCase();
                    return blocks.filter(row=>row.title.toLocaleLowerCase().includes(needle)||row.blockId.includes(needle)).slice(0,45)
                      .map(row=>({id:row.blockId,label:row.title,detail:row.blockId,record:row}));
                  }
                  const pages=await Promise.all((['library','learn'] as const).map(async surface=>({
                    surface,...await client.request('GET','/v1/persistence/document-choices?'+new URLSearchParams({kind:surface,q:query,limit:'20'}))
                  })));
                  if(signal.aborted||!label.isConnected)return [];
                  return pages.flatMap(page=>page.rows.map(row=>({id:row.id,label:row.title||row.id,detail:page.surface+' · '+row.id,
                    record:{...row,surface:page.surface}})));
                },
                select:async ({record})=>{
                  const selected=record as Target;linkTo(selected);
                  if(selected.blockId){completion.hide();editor.input.focus({preventScroll:true});return;}
                  target=selected;blocks=[];search.value='';search.placeholder=T('صفِّ الأقسام والكتل','Filter sections and blocks');
                  const fetched=await client.readDocument(selected.id);
                  if(!label.isConnected||target!==selected)return;
                  if(!fetched.ok||fetched.revisionId!==selected.revision)throw Error('REFERENCE_TARGET_REVISION_CHANGED');
                  host.adapter.treeKernel.walk(fetched.document.blocks,block=>{
                    const title=String(block.title||block.html||block.codeText||'').replace(/<[^>]+>/g,' ').trim().slice(0,160);
                    if(title||block.cell)blocks.push({...selected,blockId:block.id,title:title||block.id});
                  });
                  completion.refresh();
                },
                error:error=>{const output=editor.host.querySelector('output');if(output)output.textContent=String(error instanceof Error?error.message:error);}
              });
              target=null;blocks=[];search.value='';search.placeholder='';search.focus();completion.refresh();
            };
            return;
          }
        }
        const result=execute();if(result?.ok===false){(window as any).CEPFoundation?.workspace?.status(result.code,'error');return;}
        restoreInlineSelection(descriptor);return;
      }else{const result=host.adapter.executeStructuredAction(button.dataset.canonicalAction,{mode:host.mode,blockId});if(result?.status==='CONFIRMATION_REQUIRED')return;}
      structuredActionPresentation.dismissTop('explicit',{restore:!actionRoot.contains(document.activeElement)});renderEditors(host.adapter);
      }catch(error){(window as any).CEPFoundation?.workspace?.status(String(error.message||error),'error');}
    };
    const selection=globalThis.getSelection?.(),rect=inline&&selection?.rangeCount?selection.getRangeAt(0).getBoundingClientRect():anchorInvoker?.getBoundingClientRect?.()||actionRoot.getBoundingClientRect();
    if(multi)structuredActionPresentation.syncBlockSelectionToolbar({element:menu,anchorRect:rect,invoker:anchorInvoker});else if(inline)structuredActionPresentation.syncSelectionToolbar({element:menu,anchorRect:rect,invoker:anchorInvoker});else {structuredActionPresentation.openBlockMenu({element:menu,anchorRect:rect,invoker:anchorInvoker,fallbackFocus:actionRoot});structuredActionPresentation.focusFirst('block-menu');}return true;
  };
  on(document,'keydown',event=>{if(event.key==='Escape'&&structuredActionPresentation.dismissTop('escape',{restore:true})){event.preventDefault();event.stopImmediatePropagation();}},true);
  on(document,'pointerdown',event=>structuredActionPresentation.outsidePointer(event.target),true);
  let inlineSelectionToken='';
  const refreshInlineSelection=()=>{if(document.activeElement?.closest('#selectionToolbar,[data-inline-form],.structured-object-pane'))return;const selection=globalThis.getSelection?.();if(!selection?.rangeCount||selection.isCollapsed){inlineSelectionToken='';structuredActionPresentation.close('pw08:selection-toolbar',{restore:false,reason:'selection-collapsed'});return;}for(const bridge of getEditors()){const root=bridge?.root,host=bridge?._canonical();if(!root||!host)continue;const descriptor=host.adapter.selectionDescriptorFromDOM(selection,{surfaceRoot:root});if(descriptor){const identity=host.adapter.identity(),token=JSON.stringify([identity.id,identity.workingRevision,descriptor]),menu=uiQuery('#selectionToolbar');if(token===inlineSelectionToken&&menu&&!menu.hidden&&menu.dataset.selectionKind==='text')return;inlineSelectionToken=token;host.adapter.selectInlineRange(descriptor);openStructuredActionSurface({host,blockId:descriptor.blockId,invoker:uiQuery(`[data-block-id="${CSS.escape(descriptor.blockId)}"] [data-structured-editable]`,root),root,inline:true});return;}}inlineSelectionToken='';structuredActionPresentation.close('pw08:selection-toolbar',{restore:false,reason:'selection-outside-editor'});};
  let selectionPending=false;on(document,'selectionchange',()=>{if(selectionPending)return;selectionPending=true;requestAnimationFrame(()=>setTimeout(()=>{selectionPending=false;if(!listeners.signal.aborted)refreshInlineSelection();},0));});
 return {openStructuredInsertionChooser,openStructuredActionSurface,structuredActionPresentation,dispose:()=>{activeObjectPane?.close(false);listeners.abort();}};
}
