import {setLegacyBlocks} from './structured/legacy-document-projection.js';
import {UnifiedEditor,createUnifiedEditorActions,type DonorHostState} from './structured/unified-editor.js';
import {executeStructuredSelectionAction} from './structured/action-surfaces/selection-action.js';
import {writeSystemClipboard} from './global/system-clipboard.js';
import {mountCanonicalBlockMenu} from './structured/action-surfaces/canonical-block-menu.js';
import {normalizeUIScale} from './global/preferences/ui-scale.js';
import {readEditableCodeText,refreshEditableCodeDecoration,resolveCodeLanguageState} from './structured/code-block.js';
import {renderGroupedActionSections,renderTextSelectionToolbar,renderTextSelectionColorSwatches} from './structured/action-surfaces/presentation-host.js';
import type {CepRuntimeExtension} from '../main.js';
import {stickyNoteFrame,ensureStickyNotePresentation} from './notes/presentation.js';
import {productText as T,structuredBlockLabel} from './global/preferences/language-policy.js';

import { WorkspaceHostKernel, WORKSPACE_HOST_CONTRACT } from './global/workspace-host-kernel.js';
import { WorkspacePaneLayoutOwner, WORKSPACE_PANE_WIDTH_LIMITS } from './global/pane-layout.js';
import { createWorkspaceFamilyBinding, WORKSPACE_REGION_CONTRACT } from './global/region-contract.js';
import { TransientFocusOwner,activateCommandPalette,closeCommandPaletteTransient,isCommandPaletteTrigger } from './global/transient-focus.js';
import { eventTargetElement } from './global/input-ownership-contract.js';
import { SemanticCommandBus } from './global/commands.js';

// DOM bindings stay in this host; the shared pane owner handles only state mechanics.
type WorkspaceElement = HTMLElement & {
  __projection?: string;
  __codeGutterDispose?: () => void;
  __structuredMarquee?: { dispose: () => void };
};
const uiQuery = <T extends HTMLElement = WorkspaceElement>(selector: string, root: ParentNode = document): T | null => root.querySelector<T>(selector);
const uiQueryAll = <T extends HTMLElement = WorkspaceElement>(selector: string, root: ParentNode = document): NodeListOf<T> => root.querySelectorAll<T>(selector);
const targetElement = (target: EventTarget | null): WorkspaceElement | null => eventTargetElement(target) as WorkspaceElement | null;

import { StructuredSurfaceHost as CanonicalStructuredSurfaceHost } from './structured/surface-host.js';
import {StructuredDocumentDomainAdapter} from './structured.js';
import { StructuredActionSurfacePresentationHost } from './structured/action-surfaces/presentation-host.js';
import {replaceCodeAnnotationKind,replaceCodeRangeWithAnnotations,syncStructuredCodeFocusLine,clearStructuredCodeFocusLine} from './structured/code-block.js';
import {normalizeStructuredClipboardText,CEP_STRUCTURED_CLIPBOARD_MIME} from './structured/clipboard-owner.js';

export { WORKSPACE_HOST_CONTRACT, WorkspaceHostKernel, WORKSPACE_REGION_CONTRACT };

/** One reversible transient owner. It restores the exact invoker when still focusable. */

/** Backward-compatible facade only; canonical pane owner identity is WorkspacePaneLayoutOwner. */
export class PaneLayoutController extends WorkspacePaneLayoutOwner {
  declare width:()=>number;
  constructor(preferences,{width=()=>globalThis.innerWidth||1440}={}){super(preferences,{viewportWidth:width()});this.width=width;}
  preferred(side){return this.preferredState(side);}
  effective(side,viewportWidth=this.width()){return super.effective(side,viewportWidth);}
  setPreferred(side,state,scope='global'){super.setPreferredState(side,state,scope);return this.snapshot();}
  snapshot(viewportWidth=this.width()){
    const value=super.snapshot(viewportWidth);
    return {...value,left:{...value.left,preferred:value.left.preferredState,effective:value.left.effectiveState},right:{...value.right,preferred:value.right.preferredState,effective:value.right.effectiveState}};
  }
}

/** Backward-compatible facade only; canonical transient owner identity is TransientFocusOwner. */
export class TransientFocusController extends TransientFocusOwner {}



export function createStructuredWorkspaceBinding(adapter,{id='learn-structured-workspace'}={}){
  if(!adapter)throw Error('STRUCTURED_WORKSPACE_ADAPTER_REQUIRED');
  return createWorkspaceFamilyBinding({
    id,
    family:'structured',
    domainKind:adapter.domainKind||'learn',
    label:'Structured workspace',
    adapter,
    createState:()=>({surface:{mode:'edit'},editor:{...adapter.snapshot(),selectedBlock:null,dirty:false,committedRevision:adapter.committedRevision}}),
    descriptor:()=>({id,family:'structured',domainKind:adapter.domainKind||'learn',adapter:adapter.descriptor?.()||null}),
    commandContext:({state,payload})=>({mode:state.surface.mode,blockId:payload.blockId??state.editor?.selectedBlock??null,...payload}),
    setMode:({state,mode})=>{state.surface.mode=mode;}
  });
}

export function createFamilyWorkspaceBinding({id,family,domainKind,label,activeTarget=null}){
  return createWorkspaceFamilyBinding({
    id,
    family,
    domainKind,
    label:label||`${family} workspace`,
    createState:()=>({domain:{activeTarget}}),
    descriptor:({state})=>({id,family,domainKind,activeTarget:state?.domain?.activeTarget??activeTarget}),
    commandContext:({state,payload})=>({activeTarget:payload.activeTarget??state.domain.activeTarget??activeTarget,...payload})
  });
}

function escapeAttribute(value){return String(value??'').replace(/[&<>"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[char]));}

function focusReturnForPane(side){
  const pane=uiQuery(`#${side}Pane`);
  const externalToggle=[...uiQueryAll<HTMLButtonElement>(`[data-pane-toggle="${side}"]`)].find(toggle=>!pane?.contains(toggle)&&!toggle.closest('[hidden],[inert]')&&toggle.getAttribute('aria-hidden')!=='true'&&toggle.getAttribute('aria-disabled')!=='true'&&!toggle.disabled);
  return externalToggle||uiQuery(`[data-foundation-command="foundation.${side}"]`)||uiQuery('[data-foundation-command="foundation.focus"]')||uiQuery('#centerPane');
}

/**
 * Family-neutral host used by representative Structured, Spatial and Operational consumers.
 * A family binding is mandatory: missing bindings fail rather than fabricating Structured state.
 * The Library shell uses the same UnifiedEditor with its own domain adapter.
 */
export function mountWorkspaceHost({commands,preferences,binding,extension={} as Partial<CepRuntimeExtension>}){
  const listeners = new AbortController();
  let disposed = false;
  const on = <K extends keyof DocumentEventMap>(target: Document, kind: K, handler: (event: DocumentEventMap[K]) => void, capture = false) =>
    target.addEventListener(kind, handler as EventListener, {capture, signal:listeners.signal});
  const onWindow = <K extends keyof WindowEventMap>(kind: K, handler: (event: WindowEventMap[K]) => void) =>
    window.addEventListener(kind, handler as EventListener, {signal:listeners.signal});
  const kernel=new WorkspaceHostKernel({commands,preferences,binding,extension,viewportWidth:globalThis.innerWidth||1440});
  const {state,panes}=kernel,transients=extension.transientOwner||new TransientFocusOwner({fallbackFocus:()=>uiQuery('#centerPane')});
  // The kernel initializes an empty canonical NoteCatalogOwner record collection.
  const structuredAdapter=binding.family==='structured' && binding.adapter instanceof StructuredDocumentDomainAdapter ? binding.adapter : null;
  const {openStructuredInsertionChooser,openStructuredActionSurface,structuredActionPresentation,dispose:disposeUnifiedActions}=createUnifiedEditorActions({preferences,transientOwner:transients,getEditors:()=>[surface,...noteBridges.values()].filter(Boolean)});
  const noteBridges=new Map();
  const renderNotes=()=>{const runtime=extension.noteRuntime;if(!runtime)return;ensureStickyNotePresentation(document);let container=uiQuery('#stickyNoteHost');if(!container){container=document.createElement('div');container.id='stickyNoteHost';container.className='stickyhost';document.body.append(container);}
    const open=new Set<string>();for(const note of Object.values(state.notes) as Array<{id:string;title?:string;window?:unknown;working?:unknown;persistenceState?:string}>){runtime.ensure(note);const view=runtime.windowPresentation(note.id);if(view.lifecycle!=='open')continue;open.add(note.id);note.window=runtime.legacyWindow(note.id);let element=uiQuery(`[data-note-id="${CSS.escape(note.id)}"]`,container);
      if(!element){element=document.createElement('section');element.className='stickynote';element.dataset.noteId=note.id;element.dataset.component='StickyNoteEditorSurface';element.dataset.editorCore='UnifiedEditorCore';element.tabIndex=0;element.innerHTML=stickyNoteFrame(note,view);container.append(element);const adapter=runtime.documentAdapter(note.id),noteState:DonorHostState={surface:{mode:'edit'},editor:{...adapter.snapshot()}};noteBridges.set(note.id,new UnifiedEditor(adapter,noteState,{root:uiQuery('.noteeditor', element),title:uiQuery('.note-title', element),titlePresentation:()=>(window as any).CEPFoundation?.notesCatalog?.titlePresentation(note.id),canonicalHost:runtime.surfaceHost(note.id),onSave:()=>(window as any).CEPFoundation.notesCatalog.save(note.id),preferences:()=>preferences.values({family:'structured'}),openInsertionChooser:openStructuredInsertionChooser,openActionSurface:openStructuredActionSurface,onChange:doc=>{note.title=doc.title;const working={dirty:adapter.dirty};setLegacyBlocks(working,doc.blocks);note.working=working;note.window=runtime.legacyWindow(note.id)}}));
        uiQuery('[data-note-action="close"]', element).onclick=()=>{noteBridges.get(note.id)?.flushInput();runtime.hide(note.id);renderNotes();};
        uiQuery('[data-note-action="popout"]', element).onclick=async()=>{noteBridges.get(note.id)?.flushInput();const result=await runtime.requestSeparateWindowAsync(note.id);uiQuery('.notestatus', element).textContent=result.ok?T('فُتح السطح المالك','Owning surface opened'):T('النوافذ المنفصلة غير متاحة على هذه المنصة.','Separate windows are unavailable on this platform.');};
        uiQuery('.notehead', element).onkeydown=event=>{const result=runtime.keyboardGeometry(note.id,event);if(result?.handled){renderNotes();uiQuery('.notehead', element)?.focus({preventScroll:true});}};
        element.addEventListener('pointerdown',event=>{runtime.activate(note.id);const active=runtime.windowPresentation(note.id);element.style.zIndex=String(active.zOrder);});
        uiQuery('.noteformat', element).onpointerdown=event=>{if(targetElement(event.target)?.closest<HTMLElement>('[data-note-format]'))event.preventDefault();};
        uiQuery('.noteformat', element).onclick=event=>{const mark=targetElement(event.target)?.closest<HTMLElement>('[data-note-format]')?.dataset.noteFormat;if(!mark)return;const bridge=noteBridges.get(note.id),host=bridge._canonical(),selection=globalThis.getSelection?.(),descriptor=adapter.selectionDescriptorFromDOM(selection,{surfaceRoot:bridge.root});if(!descriptor||selection.isCollapsed){(extension as Partial<CepRuntimeExtension> & {feedback?:{announce?:(value:string)=>void}}).feedback?.announce?.(T('حدد نصًا داخل الملاحظة','Select text inside the note'));return;}const current=adapter.findBlockRef(descriptor.blockId)?.block;if(!current||current.type==='code')return;const button=targetElement(event.target)?.closest<HTMLElement>('[data-note-format]'),value=button?.dataset.noteFormatValue||null,canonicalMark=mark==='highlight'?'highlight':mark,result=executeStructuredSelectionAction({adapter,blockId:descriptor.blockId,range:descriptor,mark:canonicalMark,value,operation:'toggle',document:bridge.root.ownerDocument,commit:patch=>host.updateContent(descriptor.blockId,patch)});if(result?.ok===false)return;bridge._syncState(descriptor.blockId);bridge.render();};
      }
      element.setAttribute('aria-label',T('ملاحظة لاصقة: ','Sticky note: ')+(note.title||T('بلا عنوان','Untitled')));element.dataset.mirrorPlacementId=(window as any).CEPFoundation?.notesCatalog?.mirrorPresentations.get(note.id)?.mirrorPlacementId||'';element.dataset.pinned=String(view.pinned);element.dataset.active=String(runtime.windowOwner.window(note.id).active);element.dataset.presentationOwner=view.owner;element.dataset.contentOwner='StructuredNoteContentAdapter';element.dataset.structuredHost='StructuredSurfaceHost';element.style.cssText=`left:${view.geometry.x}px;top:${view.geometry.y}px;width:${view.geometry.width}px;height:${view.geometry.height}px;z-index:${view.zOrder}`;
      const pin=uiQuery('[data-note-action="pin"]', element);pin.setAttribute('aria-pressed',String(view.pinned));pin.setAttribute('aria-label',view.pinned?T('إلغاء التثبيت','Unpin'):T('تثبيت','Pin'));
      const bridge=noteBridges.get(note.id),tx=runtime.documentAdapter(note.id).transactionDescriptor();
      const signature=JSON.stringify([tx.documentId,tx.workingRevision,tx.committedRevision,preferences.values(),(window as any).CEPFoundation?.notesCatalog?.mirrorPresentations.get(note.id)]);
      const active=document.activeElement as HTMLElement|null;
      if(element.__projection!==signature&&!(active&&element.contains(active)&&active.dataset.composing==='true')){
        bridge.render();element.__projection=signature;
      }
      uiQuery('.notestatus', element).textContent=({saved:T('محفوظ','Saved'),draft:T('المسودة محفوظة','Draft saved'),saving:T('جارٍ الحفظ','Saving'),unsaved:T('التغييرات غير محفوظة','Changes not saved'),unavailable:T('الحفظ غير متاح؛ تغييرات هذه الجلسة','Storage unavailable; session changes')})[note.persistenceState]||T('تغييرات هذه الجلسة','Session changes');
    }
    for(const element of [...uiQueryAll('.stickynote', container)])if(!open.has(element.dataset.noteId)){uiQueryAll('.blockbody', element).forEach(body=>body.__codeGutterDispose?.());uiQuery('.noteeditor', element)?.__structuredMarquee?.dispose();noteBridges.get(element.dataset.noteId)?.dispose();noteBridges.delete(element.dataset.noteId);element.remove();}
  };
  // Browser viewport changes must not strand a floating Sticky outside the
  // reachable screen. Reproject only window geometry: re-rendering the whole
  // editor during resize would disturb its active caret and unsaved draft.
  onWindow('resize',()=>{
    const notes=extension.noteRuntime;
    if(!notes?.windowOwner?.reclampAll)return;
    notes.windowOwner.reclampAll({reason:'responsive-viewport-resize'});
    for(const element of uiQueryAll<HTMLElement>('#stickyNoteHost .stickynote')){
      const id=element.dataset.noteId;
      if(!id||!notes.has(id))continue;
      const {geometry}=notes.windowOwner.window(id);
      element.style.left=`${geometry.x}px`;element.style.top=`${geometry.y}px`;
      element.style.width=`${geometry.width}px`;element.style.height=`${geometry.height}px`;
    }
  });
  const surface=structuredAdapter?new UnifiedEditor(structuredAdapter,state as unknown as DonorHostState,{onSave:()=>commands.execute('document.commit',{route:'unified-editor-keyboard-save'}),title:structuredAdapter.domainKind==='learn'?uiQuery('#bannerTitle'):null,openInsertionChooser:openStructuredInsertionChooser,openActionSurface:openStructuredActionSurface,preferences:()=>preferences.values()}):null;

  let lastAppliedPaneSnapshot=null,lastPaneFocusSide=null;
  const paneSnapshot=()=>panes.snapshot(globalThis.innerWidth||1440);
  const applyPanes=()=>{
    const snapshot=paneSnapshot();
    document.body.dataset.focusMode=String(panes.focusMode);
    document.body.dataset.responsiveBand=snapshot.responsiveBand;
    for(const side of ['left','right']){
      const projection=snapshot[side],pane=uiQuery(`#${side}Pane`),resizer=uiQuery(`#${side}Resizer`);
      document.body.dataset[side]=projection.effectiveState;
      const scaledWidth=projection.effectiveWidth*normalizeUIScale(preferences.values().scale);
      document.documentElement.style.setProperty(`--${side}`,`${scaledWidth}px`);
      document.documentElement.style.setProperty(`--cep-ui-${side}-pane-width`,`${scaledWidth}px`);
      if(pane){
        pane.dataset.state=projection.effectiveState;
        pane.dataset.preferredState=projection.preferredState;
        pane.dataset.paneMode=projection.mode;
        pane.hidden=projection.effectiveState==='collapsed';
        pane.inert=projection.effectiveState==='collapsed';
        pane.setAttribute('aria-hidden',String(projection.effectiveState==='collapsed'));
      }
      if(resizer){
        const limits=projection.resizeLimits||WORKSPACE_PANE_WIDTH_LIMITS[side];
        resizer.hidden=!projection.resizeAvailability.keyboard;
        resizer.setAttribute('aria-disabled',String(!projection.resizeAvailability.keyboard));
        resizer.setAttribute('aria-valuemin',String(limits.min));
        resizer.setAttribute('aria-valuemax',String(limits.max));
        resizer.setAttribute('aria-valuenow',String(projection.effectiveWidth));
        resizer.dataset.pointerResize=String(projection.resizeAvailability.pointer);
        resizer.dataset.keyboardResize=String(projection.resizeAvailability.keyboard);
      }
      uiQueryAll(`[data-pane-toggle="${side}"]`).forEach(button=>{
        const internal=Boolean(pane?.contains(button));
        button.setAttribute('aria-expanded',String(projection.effectiveState==='open'));
        button.setAttribute('aria-disabled',String(Boolean(panes.focusMode)));
        button.dataset.paneMode=projection.mode;
        button.dataset.paneControlRole=internal?'collapse':'reveal-toggle';
      });
    }
    const columns=uiQuery('.cols');
    if(columns){
      const scale=normalizeUIScale(preferences.values().scale),left=snapshot.left.mode==='docked',right=snapshot.right.mode==='docked';
      columns.style.gridTemplateAreas='"left lr center rr right"';
      columns.style.gridTemplateColumns=`${left?snapshot.left.effectiveWidth*scale:0}px ${left?11:0}px minmax(0,1fr) ${right?11:0}px ${right?snapshot.right.effectiveWidth*scale:0}px`;
    }
    lastAppliedPaneSnapshot=snapshot;
    return snapshot;
  };

  const paneOwnsFocus=side=>{const pane=uiQuery(`#${side}Pane`),resizer=uiQuery(`#${side}Resizer`),active=document.activeElement;return Boolean(active&&((pane&&pane.contains(active))||active===resizer));};
  on(document,'focusin',event=>{for(const side of ['left','right']){const pane=uiQuery(`#${side}Pane`),resizer=uiQuery(`#${side}Resizer`);if((pane&&event.target instanceof Node&&pane.contains(event.target))||event.target===resizer){lastPaneFocusSide=side;return;}}lastPaneFocusSide=null;},true);
  const collapseFocusReturn=(side,before,after,hadFocus=false)=>{
    if(before?.effectiveState!=='open'||after?.effectiveState!=='collapsed'||!hadFocus)return false;
    focusReturnForPane(side)?.focus?.();
    return true;
  };
  const mutatePane=(side,mutation)=>{
    const before=panes.projection(side,globalThis.innerWidth||1440),hadFocus=paneOwnsFocus(side);
    mutation();
    const snapshot=applyPanes();
    collapseFocusReturn(side,before,snapshot[side],hadFocus);
    return snapshot;
  };

  const closeBackdrop=(backdrop:HTMLElement|null,{restore=true,reason='explicit'}:{restore?:boolean;reason?:string}={})=>{if(!backdrop)return false;if(backdrop.id==='commandBackdrop')return closeCommandPaletteTransient(transients,backdrop,{restore,reason});const closed=transients.close(backdrop.id,{restore,reason});if(closed||!transients.record(backdrop.id))backdrop.hidden=true;return closed;};
  const commandContext=(payload={})=>({...kernel.commandContext(payload),...payload});
  const closedCommandGroups=new Set<string>();
  const renderCommandResults=(query='')=>{
    const host=uiQuery('#commandResults');if(!host)return;
    const q=String(query).trim().toLocaleLowerCase();
    const groupLabel=id=>{
      const prefix=id.split('.')[0],labels={foundation:['مساحة العمل','Workspace'],document:['المستند','Document'],history:['سجل التحرير','Edit history'],block:['الكتل','Blocks'],note:['الملاحظات','Notes'],notes:['الملاحظات','Notes'],runtime:['المحاكاة','Simulation'],session:['الجلسات','Sessions'],OPEN_TERMINAL:['الجلسات','Sessions'],learn:['التعلم','Learn'],visualize:['التصور','Visualize'],spatial:['أدوات الرسم','Drawing tools'],relation:['العلاقات','Relationships']};
      const label=labels[prefix];return label?T(label[0],label[1]):T('أوامر المجال','Domain commands');
    };
    const items=commands.items(commandContext()).filter(item=>!q||`${item.id} ${item.label} ${item.owner} ${item.reason||''}`.toLocaleLowerCase().includes(q)).map(item=>({...item,group:groupLabel(item.id)}));
    host.setAttribute('role','group');
    const input=(globalThis as any).CEPFoundation?.wave3Assembly?.inputOwner;
    const scrollTop=host.scrollTop,focusedCommand=(document.activeElement as HTMLElement)?.closest<HTMLElement>('[data-foundation-command]')?.dataset.foundationCommand;
    host.innerHTML=items.length?renderGroupedActionSections(items,item=>{const hints=input?.effectiveShortcutHints?.(item.id,{...input.configurationContext,target:api.paletteInvoker})||[];return `<button class="cmditem" data-foundation-command="${escapeAttribute(item.id)}" aria-disabled="${!item.enabled}" ${item.enabled?'':'disabled'}><span dir="auto">${escapeAttribute(item.label)}${item.reason?`<small class="cmdmeta">${escapeAttribute(item.reason)}</small>`:''}</span>${hints.length?`<kbd class="kbd" dir="ltr">${escapeAttribute(hints.join(' / '))}</kbd>`:''}</button>`;},{closedGroups:closedCommandGroups,searching:!!q,namespace:'palette-results'}):`<p role="status">${T('لا توجد أوامر مطابقة','No matching commands')}</p>`;
    host.scrollTop=scrollTop;if(focusedCommand)host.querySelector<HTMLElement>(`[data-foundation-command="${CSS.escape(focusedCommand)}"]`)?.focus({preventScroll:true});
    host.querySelectorAll<HTMLDetailsElement>('[data-command-group]').forEach(group=>{
      const sync=()=>{group.querySelector('summary').setAttribute('aria-expanded',String(group.open));if(!q){if(group.open)closedCommandGroups.delete(group.dataset.commandGroup);else closedCommandGroups.add(group.dataset.commandGroup);}};
      group.querySelector('summary').addEventListener('click',event=>{event.preventDefault();group.open=!group.open;sync();});group.addEventListener('toggle',sync);
    });
  };

  const api={
    hostContract:WORKSPACE_HOST_CONTRACT,regionContract:WORKSPACE_REGION_CONTRACT,hostKind:'DONOR_FREE_WORKSPACE_HOST',state,panes,transients,binding,
    renderSurface:(surfaceKey='main')=>surfaceKey==='main'?surface?.render():noteBridges.get(surfaceKey.startsWith('note:')?surfaceKey.slice(5):surfaceKey)?.render(),
    dispose:()=>{
      if(disposed)return false;
      disposed=true;
      listeners.abort();disposeUnifiedActions();
      structuredActionPresentation.dismissTop('workspace-unmount',{restore:false});
      transients.closeAll({restore:false,reason:'workspace-unmount'});
      for(const bridge of noteBridges.values()){bridge.flushInput();bridge.dispose();}
      surface?.dispose();
      noteBridges.clear();
      return true;
    },
    flushEditableInput:()=>surface?.flushInput?.()||{ok:true},
    Commands:{execute:(id,p={})=>commands.execute(id,commandContext(p))},
    effectivePaneState:side=>panes.effective(side,globalThis.innerWidth||1440),
    setPaneState:(side,value,options={})=>mutatePane(side,()=>{panes.setViewportWidth(globalThis.innerWidth||1440);return panes.setEffectiveState(side,value,options);}),
    collapsePane:side=>mutatePane(side,()=>panes.setEffectiveState(side,'collapsed',{preferred:panes.responsiveBand()==='wide'})),
    togglePane:side=>mutatePane(side,()=>panes.toggle(side,globalThis.innerWidth||1440)),
    revealPane:side=>mutatePane(side,()=>panes.reveal(side,globalThis.innerWidth||1440)),
    toggleFocus:()=>{const before=paneSnapshot(),focused={left:paneOwnsFocus('left'),right:paneOwnsFocus('right')};state.surface.focusMode=!state.surface.focusMode;panes.setFocusMode(state.surface.focusMode);const snapshot=applyPanes();for(const side of ['left','right'])collapseFocusReturn(side,before[side],snapshot[side],focused[side]);return state.surface.focusMode;},
    applyPreferenceSnapshot:(_snapshot?:{preferences?:any})=>{const before=paneSnapshot(),focused={left:paneOwnsFocus('left'),right:paneOwnsFocus('right')};const snapshot=applyPanes();for(const side of ['left','right'])collapseFocusReturn(side,before[side],snapshot[side],focused[side]);surface?.render();renderNotes();binding.render?.({state,root:document,extension});return snapshot;},
    openBackdrop:(backdrop:HTMLElement|null,invoker:Element|null=document.activeElement,options:{outsideDismiss?:boolean;escapeDismiss?:boolean;modal?:boolean}={})=>{if(!backdrop)return false;const modal=options.modal??(backdrop.querySelector?.('[aria-modal="true"]')!==null),existing=transients.record(backdrop.id);if(existing){if(existing.element!==backdrop)throw Error('TRANSIENT_ELEMENT_ID_CONFLICT:'+backdrop.id);if(!backdrop.hidden&&transients.top()===existing&&existing.modal===modal){transients.focusInitial(backdrop);return true;}transients.close(backdrop.id,{restore:false,reason:'replace',force:true});}transients.open(backdrop.id,{invoker,element:backdrop,kind:'backdrop',modal,outsideDismiss:options.outsideDismiss!==false,escapeDismiss:options.escapeDismiss!==false,fallbackFocus:()=>uiQuery('#centerPane')});const opened=transients.record(backdrop.id);backdrop.hidden=false;requestAnimationFrame(()=>{if(!disposed&&transients.record(backdrop.id)===opened&&transients.top()===opened&&!backdrop.hidden&&backdrop.isConnected)uiQuery('input,button,[tabindex]', backdrop)?.focus();});return true;},
    closeBackdrop,
    closePrimaryTransients:()=>{for(const selector of ['#commandBackdrop','#blockMenu','#insertionPalette']){const node=uiQuery(selector);if(node&&!node.hidden)closeBackdrop(node,{restore:false,reason:'primary-reset'});}return transients.closeAll({restore:false,reason:'primary-reset',preserveKinds:['contextual-window']});},
    paletteInvoker:null as Element|null,
    openCommandPalette:({invoker=document.activeElement,toggle=true}={})=>activateCommandPalette(transients,uiQuery('#commandBackdrop'),{invoker,toggle,fallbackFocus:()=>uiQuery('#centerPane'),prepare:()=>{api.paletteInvoker=invoker;const search=uiQuery<HTMLInputElement>('#commandSearch');if(search)search.value='';renderCommandResults('');}}),
    renderCommandResults,
    renderInspector:()=>{},
    renderBottom:()=>{if(extension.renderBottom?.(state))return;const shelf=uiQuery('#bottomShelf'),content=uiQuery('#bottomContent');if(shelf)shelf.dataset.state=state.surface.bottomOpen?'open':'closed';if(content){content.inert=!state.surface.bottomOpen;content.innerHTML=state.surface.bottomOpen?'<p>Local workspace history is empty.</p>':'';}},
    renderNotes,flushNoteInput:id=>noteBridges.get(id)?.flushInput(),syncNoteFromCanonical:id=>{const note=state.notes[id] as {window?:unknown;working?:unknown}|undefined;if(note&&extension.noteRuntime?.has(id)){note.window=extension.noteRuntime.legacyWindow(id);note.working={blocks:extension.noteRuntime.snapshot(id).blocks,dirty:extension.noteRuntime.documentAdapter(id).dirty};}return note;},
    openNote:id=>{const note=state.notes[id];if(!note)return null;extension.noteRuntime.ensure(note);extension.noteRuntime.open(id);renderNotes();return note;},
    noteCapability:()=>extension.noteRuntime?.capability?.({sourceAvailable:true,routeBound:true})||(binding.domainKind==='learn'?{enabled:false,code:'FINAL_PRODUCT_ROUTE_BINDING_PENDING_D13',reason:'The shared Structured Sticky family is compatible with Learn; final Product route binding remains reserved to D13.',availabilityOwner:'WorkspaceFoundationHost',familyAvailable:true,finalRouteBound:false}:{enabled:false,code:'STRUCTURED_STICKY_RUNTIME_UNAVAILABLE',reason:'Shared Structured Sticky runtime is not bound to this route.',availabilityOwner:'WorkspaceFoundationHost',familyAvailable:false,finalRouteBound:false}),
    setMode:mode=>{if(!['read','edit'].includes(mode))throw Error('INVALID_WORKSPACE_MODE');if(typeof binding.setMode!=='function')throw Error('WORKSPACE_MODE_UNAVAILABLE_FOR_FAMILY:'+binding.family);binding.setMode({state,mode});document.body.dataset.mode=mode;surface?.render();},
    inspect:()=>({hostKind:api.hostKind,hostContract:api.hostContract,regionContract:api.regionContract,...kernel.inspect(document),panes:paneSnapshot(),domainKind:binding.domainKind,family:binding.family,libraryState:state.library,structured:structuredAdapter?.descriptor?.()||null})
  };

  const bindPaneToggle=side=>{
    uiQueryAll(`[data-pane-toggle="${side}"]`).forEach(button=>{
      button.addEventListener('click',event=>{
        if((button as HTMLButtonElement).disabled||button.getAttribute('aria-disabled')==='true')return;
        event.preventDefault();
        const pane=uiQuery(`#${side}Pane`);
        if(pane?.contains(button)){api.collapsePane(side);return;}
        const projection=panes.projection(side,globalThis.innerWidth||1440);
        if(projection.effectiveState==='collapsed'&&projection.responsiveSuppressed)api.revealPane(side);
        else api.togglePane(side);
      },{signal:listeners.signal});
    });
  };

  const bindSeparator=side=>{
    const resizer=uiQuery(`#${side}Resizer`);
    if(!resizer)return;
    resizer.addEventListener('keydown',(event:KeyboardEvent)=>{
      const projection=panes.projection(side,globalThis.innerWidth||1440);
      if(!projection.resizeAvailability.keyboard)return;
      const limits=WORKSPACE_PANE_WIDTH_LIMITS[side];
      let next=null;
      if(event.key==='Home')next=limits.min;
      else if(event.key==='End')next=limits.max;
      else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
        const physical=event.key==='ArrowRight'?1:-1;
        const signed=side==='left'?physical:-physical;
        next=projection.preferredWidth+signed*limits.step;
      }
      if(next===null)return;
      event.preventDefault();
      mutatePane(side,()=>{
        if(event.key==='Home')panes.setEffectiveState(side,'collapsed',{preferred:panes.responsiveBand()==='wide'});
        else panes.resizeBy(side,next-projection.preferredWidth);
      });
    },{signal:listeners.signal});
    resizer.addEventListener('pointerdown',(event:PointerEvent)=>{
      const projection=panes.projection(side,globalThis.innerWidth||1440);
      if(!projection.resizeAvailability.pointer)return;
      event.preventDefault();
      let lastX=event.clientX,collapsedDuringDrag=false;
      const cleanup=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);};
      const move=moveEvent=>{
        const delta=side==='left'?moveEvent.clientX-lastX:lastX-moveEvent.clientX;
        lastX=moveEvent.clientX;
        const before=panes.projection(side,globalThis.innerWidth||1440),hadFocus=paneOwnsFocus(side);
        panes.resizeBy(side,delta);
        const snapshot=applyPanes();
        if(before.effectiveState==='open'&&snapshot[side].effectiveState==='collapsed'){collapsedDuringDrag=true;cleanup();collapseFocusReturn(side,before,snapshot[side],hadFocus);}
      };
      const up=()=>{cleanup();if(!collapsedDuringDrag&&!resizer.hidden)resizer.focus?.();};
      window.addEventListener('pointermove',move,{signal:listeners.signal});
      window.addEventListener('pointerup',up,{once:true,signal:listeners.signal});
    },{signal:listeners.signal});
  };

  uiQuery('.library-search')?.remove();
  uiQuery('.library-current-actions')?.remove();
  uiQuery('#structureTree')?.setAttribute('aria-label',binding.label||'Workspace navigation');
  uiQuery<HTMLInputElement>('#commandSearch')?.addEventListener('input',event=>renderCommandResults((event.currentTarget as HTMLInputElement).value),{signal:listeners.signal});
  uiQuery('#commandBackdrop')?.addEventListener('keydown',event=>{if(event.isComposing||!['ArrowDown','ArrowUp'].includes(event.key))return;const items=[...uiQuery('#commandResults').querySelectorAll<HTMLButtonElement>('.cmditem:not(:disabled)')].filter(node=>node.getClientRects().length);if(!items.length)return;event.preventDefault();const current=items.indexOf(document.activeElement as HTMLButtonElement),next=current<0?(event.key==='ArrowDown'?0:items.length-1):current+(event.key==='ArrowDown'?1:-1);if(next<0)uiQuery('#commandSearch').focus();else{const target=items[Math.min(items.length-1,next)];target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});}}, {signal:listeners.signal});

  uiQuery('#commandResults')?.addEventListener('click',event=>{const target=targetElement(event.target);const button=target?.closest<HTMLButtonElement>('[data-foundation-command]');if(!button||button.disabled)return;event.preventDefault();event.stopPropagation();const id=button.dataset.foundationCommand;if(['document.copy','document.cut','document.paste'].includes(id)){const clipboardInvoker=transients.record('commandBackdrop')?.invoker;closeBackdrop(uiQuery('#commandBackdrop'),{reason:'command-accepted'});void commands.execute(id,commandContext({route:'palette',clipboardInvoker}));return;}const result=commands.execute(id,commandContext({route:'palette'}));if(result!==false){closeBackdrop(uiQuery('#commandBackdrop'),{reason:'command-accepted'});if(!button.dataset.foundationCommand.startsWith('foundation.')){surface?.render();binding.render?.({state,root:document,extension});}}},{signal:listeners.signal});
  on(document,'keydown',event=>{const palette=uiQuery('#commandBackdrop');if(event.key==='Escape'&&palette&&!palette.hidden&&transients.canDismiss(palette.id,'escape')){event.preventDefault();event.stopImmediatePropagation();closeBackdrop(palette,{reason:'escape'});}},true);
  on(document,'pointerdown',event=>{const backdrop=uiQuery('#commandBackdrop'),target=targetElement(event.target);if(backdrop&&!backdrop.hidden&&target&&!isCommandPaletteTrigger(target)&&!backdrop.querySelector('.dialog')?.contains(target)&&!(api.paletteInvoker!==document.body&&api.paletteInvoker?.contains?.(target)))closeBackdrop(backdrop,{restore:false,reason:'outside'});},true);
  for(const side of ['left','right']){bindPaneToggle(side);bindSeparator(side);}
  onWindow('resize',()=>{const before=lastAppliedPaneSnapshot||paneSnapshot(),focused={left:paneOwnsFocus('left')||lastPaneFocusSide==='left',right:paneOwnsFocus('right')||lastPaneFocusSide==='right'};panes.setViewportWidth(globalThis.innerWidth||1440);const snapshot=applyPanes();for(const side of ['left','right'])collapseFocusReturn(side,before[side],snapshot[side],focused[side]);});
  surface?.render();
  binding.render?.({state,root:document,extension});
  applyPanes();
  api.renderBottom();
  extension.ready?.(api);
  return api;
}
