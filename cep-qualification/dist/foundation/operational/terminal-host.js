import {mountTerminalGroupTree,                                   } from './terminal-groups.js';
import {GuestDisplay,guestDisplayMarkup} from './guest-display.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {XtermOperationalTerminalRenderer} from './xterm-renderer.js';
import {WindowMotion} from '../window-motion.js';
import {TERMINAL_RENDERER_PORT_CONTRACT} from './terminal-renderer-port.js';
export {TERMINAL_RENDERER_PORT_CONTRACT} from './terminal-renderer-port.js';
import {normalizeOperationalTerminalState,operationalInputAvailability,operationalStateData} from './presentation.js';
let clipboardHostSequence=0;
const html=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

export const OPERATIONAL_TERMINAL_HOST_CONTRACT=Object.freeze({
  id:'OperationalTerminalPresentationHost',version:'1.0.0',compatibility:'SEMVER',
  scope:'PRESENTATION_AND_INPUT_FORWARDING_ONLY',commandInterpretation:false,outputFabrication:false
});
export function mintOperationalInputInvocationId(prefix       ){
  if(!['operational-ui','operational-xterm'].includes(prefix))throw Error('OPERATIONAL_INVOCATION_PREFIX_INVALID');
  if(typeof globalThis.crypto?.randomUUID!=='function')throw Error('OPERATIONAL_INVOCATION_IDENTITY_UNAVAILABLE');
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

export class DomOperationalTerminalRenderer {
  id = 'DomOperationalTerminalRenderer';
  contract = TERMINAL_RENDERER_PORT_CONTRACT;
  kind = 'DOM_FALLBACK';
  constructor(){this.id='DomOperationalTerminalRenderer';this.contract=TERMINAL_RENDERER_PORT_CONTRACT;this.kind='DOM_FALLBACK';}
  descriptor(){return {id:this.id,kind:this.kind,contract:this.contract};}
  render({session,provider,prompt}){
    const state=normalizeOperationalTerminalState(provider,session),lines=Array.isArray(session?.lines)?session.lines:[];
    const log=lines.length?lines.map(line=>`<div class="terminal-entry"><div class="terminal-command">${html(prompt)} ${html(line.command)}</div><pre>${html(line.output)}</pre></div>`).join(''):`<p class="terminal-help">${html(provider.help||'No provider output yet.')}</p>`;
    return `<div class="terminal-state"><span class="state-token" data-state="${html(operationalStateData(state.state))}" role="status" aria-live="polite">${html(state.label)}</span>${state.detail?`<span>${html(state.detail)}</span>`:''}</div><div class="terminal-output" role="log" aria-label="${html(provider.label||provider.id||'Runtime')} output" tabindex="0" dir="ltr" data-terminal-state="${html(state.state)}">${log}</div>`;
  }
}

const resizeHandle=(edge,style,cursor,visual=false)=>`<div ${visual?'class="window-resize" ':''}data-operational-resize="${edge}" role="separator" tabindex="0" aria-label="Resize operational window ${edge}" style="${style};cursor:${cursor};touch-action:none;z-index:6"></div>`;
const resizeHandles=()=>[
  resizeHandle('left','position:absolute;left:0;top:12px;bottom:12px;width:8px','ew-resize'),
  resizeHandle('right','position:absolute;right:0;top:12px;bottom:12px;width:8px','ew-resize'),
  resizeHandle('top','position:absolute;top:0;left:12px;right:12px;height:8px','ns-resize'),
  resizeHandle('bottom','position:absolute;bottom:0;left:12px;right:12px;height:8px','ns-resize'),
  resizeHandle('top-left','position:absolute;left:0;top:0;width:14px;height:14px','nwse-resize'),
  resizeHandle('top-right','position:absolute;right:0;top:0;width:14px;height:14px','nesw-resize'),
  resizeHandle('bottom-left','position:absolute;left:0;bottom:0;width:14px;height:14px','nesw-resize'),
  resizeHandle('bottom-right','position:absolute;right:0;bottom:0;width:18px;height:18px','nwse-resize',true)
].join('');

/**
 * Visible host for OperationalSessionOwner. It owns no command semantics or runtime
 * truth. Raw input is forwarded unchanged to the injected RuntimeAdapter route and
 * output is always re-read from OperationalSessionOwner -> RuntimeAdapter.
 */
export class OperationalTerminalHost {
  mounting             =Promise.resolve();
  groupPrefs    =null;
  groupLoaded=false;
  previousGroupLayout            =null;
  renderedGroups=new Map                    ();
  focusedGroup            =null;
  dragGroup                                =null;
  dropPreview                 =null;
  floatingDropPreview                 =null;
  root = null;
  owner = null;
  routeInput = null;
  inputAvailability = null;
  routeResize = null;
  routeRestart = null;
  sessionRouter = null;
  onError = null;
  onGeometryRequest = null;
  onDetachRequest = null;
  isNativeWindowDetached = null;
  onActionsRequest = null;
  renderer = new XtermOperationalTerminalRenderer();
  clipboardCommandIds         =[];
  invocation = 0;
  lastError = '';
  readOnly = false;
  readOnlyReason = 'Read-only presentation';
  returnFocus = null;
  motion = null;
  motionListeners = null;
  retainedPanels = new Map                    ();
  constructor(root,owner,{routeInput=null,inputAvailability=null,routeResize=null,routeRestart=null,onError=null,onGeometryRequest=null,onDetachRequest=null,isNativeWindowDetached=null,onActionsRequest=null,sessionRouter=null,renderer=null}={}){
    if(!root||typeof root!=='object')throw Error('TERMINAL_HOST_ROOT_REQUIRED');
    if(!owner||owner.owner!=='OperationalSessionOwner')throw Error('TERMINAL_HOST_OWNER_REQUIRED');
    this.root=root;this.owner=owner;this.sessionRouter=sessionRouter;this.inputAvailability=inputAvailability;this.routeInput=typeof routeInput==='function'?routeInput:null;this.routeResize=typeof routeResize==='function'?routeResize:null;this.routeRestart=typeof routeRestart==='function'?routeRestart:null;this.onError=typeof onError==='function'?onError:()=>{};this.onGeometryRequest=typeof onGeometryRequest==='function'?onGeometryRequest:null;this.onDetachRequest=typeof onDetachRequest==='function'?onDetachRequest:null;this.onActionsRequest=typeof onActionsRequest==='function'?onActionsRequest:null;
    this.isNativeWindowDetached=isNativeWindowDetached;
    this.renderer=renderer||new XtermOperationalTerminalRenderer();if(typeof this.renderer.render!=='function')throw Error('TERMINAL_RENDERER_PORT_REQUIRED');
    const rendererKind=this.renderer.descriptor?.().kind||this.renderer.kind;
    if(rendererKind!=='XTERM_JS'&&!String(rendererKind||'').startsWith('TEST_'))throw Error('TERMINAL_PRODUCT_RENDERER_MUST_BE_XTERM');
    this.invocation=0;this.lastError='';this.readOnly=false;this.returnFocus=null;
    // Bind the shared motion kernel to THIS host's session owner, including embedded terminals.
    const doc=root.ownerDocument;
    if(doc?.addEventListener&&root.addEventListener){
      root.__operationalMotionDispose?.();
      this.motionListeners=new AbortController();const signal=this.motionListeners.signal;
      root.dataset.operationalMotionOwner='OperationalTerminalHost';
      this.motion=new WindowMotion(target=>{
        const element=target?.nodeType===1?target:target?.parentElement;
        if(!root.contains(element)||element.closest('button,input,select,textarea,a,[contenteditable="true"]'))return null;
        const edge=element.closest('[data-operational-resize]'),drag=element.closest('[data-operational-drag]');
        // A native scrollbar gesture belongs to the scrolling header. Only its
        // actual title is a drag handle; empty overflow track stays operable.
        if(!edge&&drag&&!element.closest('[data-terminal-drag-handle]'))return null;
        if(!edge&&!drag||owner.snapshot().chrome.placement!=='floating')return null;
        const tab=owner.activeTab();if(!tab)return null;
        const binding=owner.motionBinding(tab.presentationId,root,{resizeEdge:edge?.dataset.operationalResize||null});
        if(binding){const commit=binding.commit;binding.commit=receipt=>{commit?.(receipt);this.render();};}return binding;
      });
      root.addEventListener('contextmenu',event=>{const target=(event.target               ).closest?.             ('[data-xterm-presentation]');if(!target)return;const f=(globalThis       ).CEPFoundation,logical=target.dataset.xtermPresentation,entry=this.renderer.instances?.get(logical);if(!entry?.term.hasSelection()||!f?.workspace)return;this.bindClipboardCommands();event.preventDefault();event.stopPropagation();const token=this.renderer.selectionToken(logical);f.workspace.menu(this.clipboardCommandIds,event.clientX,event.clientY,{invoker:target,contextProvider:()=>({logicalPresentationId:logical,terminalSelectionToken:token})});},{signal});
      root.addEventListener('pointerdown',event=>this.motion.down(event),{signal});
      doc.addEventListener('pointermove',event=>this.motion.move(event),{signal});
      doc.addEventListener('pointerup',event=>this.motion.up(event),{signal});
      doc.addEventListener('pointercancel',()=>this.motion.cancel('pointercancel'),{signal});
      root.addEventListener('lostpointercapture',()=>this.motion.cancel('lostpointercapture'),{signal});
      doc.defaultView?.addEventListener('blur',()=>{this.motion.cancel('window-blur');this.clearGroupDrag();},{signal});
      doc.addEventListener('dragover',event=>{
        const target=this.workspaceDropTarget(event);
        if(!target){if(this.dragGroup&&!root.contains(event.target        ))this.clearGroupPreview();return;}
        event.preventDefault();event.dataTransfer.dropEffect='move';this.showGroupDrop(target);
      },{signal});
      doc.addEventListener('drop',event=>{
        const target=this.workspaceDropTarget(event);
        if(!target)return;
        event.preventDefault();this.commitGroupDrop(target);
      },{signal});
      doc.addEventListener('keydown',event=>{if(this.motion.active&&event.key!=='Escape'){event.preventDefault();event.stopImmediatePropagation();}},{capture:true,signal});
      doc.addEventListener('keydown',event=>{if(event.key==='Escape'&&(this.clearGroupDrag()||this.motion.cancel())){event.preventDefault();event.stopImmediatePropagation();}},{capture:true,signal});
      doc.defaultView?.addEventListener('resize',()=>{if(this.motion.active)this.motion.cancel('viewport-resize');owner.refreshGeometry();this.render();},{signal});
      const chromeObserver=new MutationObserver(()=>{if(root.isConnected)this.render();});chromeObserver.observe(doc.documentElement,{attributes:true,attributeFilter:['lang','dir']});
      root.__operationalMotionDispose=()=>{this.motion.cancel('dispose');this.clearGroupDrag();this.motionListeners.abort();chromeObserver.disconnect();};
    }
  }
  bindClipboardCommands(){const f=(globalThis       ).CEPFoundation;if(!f?.registry)return;if(!this.clipboardCommandIds.length){const id=this.root.id||('terminal-'+(++clipboardHostSequence));this.clipboardCommandIds=['terminal.copy.'+id,'terminal.copyPlain.'+id];}
    for(const [index,id] of this.clipboardCommandIds.entries())if(!f.registry.commands.has(id))f.registry.register(id,'OperationalSessionOwner',index?T('نسخ كنص عادي','Copy as plain text'):T('نسخ منسق','Copy formatted'),payload=>this.copySelection(index===1,payload),()=>this.renderer.instances?.get(this.logicalActive())?.term.hasSelection()||T('حدد نصًا من الطرفية أولًا','Select terminal text first'));
  }
  logicalActive(){return this.sessionRouter?.()?.logicalId(this.owner.activePresentationId)||this.owner.activePresentationId;}
  async copySelection(plainOnly=false,payload    ={}){try{const copied=await this.renderer.copySelection?.(payload.logicalPresentationId||this.logicalActive(),{plainOnly,token:payload.terminalSelectionToken??null});return {ok:!!copied?.plain,...copied};}catch(error){this.onError(error);return {ok:false,code:error.message};}}
  guestDisplays=new Map                      ();
  windowInputHolds=new Map                ();
  async holdWindowInput(presentationId       ,hold        ,pauseFrames=false){
    if(hold)this.windowInputHolds.set(presentationId,pauseFrames);
    else this.windowInputHolds.delete(presentationId);
    const logical=this.sessionRouter?.()?.logicalId(presentationId)||presentationId;
    const display=this.guestDisplays.get(logical);
    if(hold)display?.setInputAllowed(false);
    if(this.owner.tab(presentationId))this.render();
    if(hold)await display?.confirmReleased();
  }
  async waitForWindowDisplay(presentationId       ){
    const logical=this.sessionRouter?.()?.logicalId(presentationId)||presentationId;
    const deadline=performance.now()+5000;
    while(performance.now()<deadline&&this.owner.tab(presentationId)){
      if(this.guestDisplays.get(logical)?.previous)return;
      await new Promise(resolve=>setTimeout(resolve,75));
    }
    throw Error('NATIVE_VIEW_FRAME_UNCONFIRMED');
  }
  dispose(){this.root.__operationalMotionDispose?.();this.renderer.dispose?.();for(const display of this.guestDisplays.values())display.dispose();this.guestDisplays.clear();}
  rendererDescriptor(){return this.renderer.descriptor?.()||{id:this.renderer.id||'TerminalRenderer',kind:this.renderer.kind||'CUSTOM',contract:TERMINAL_RENDERER_PORT_CONTRACT};}
  captureReturnFocus(target=globalThis.document?.activeElement){if(target&&target!==globalThis.document?.body)this.returnFocus=target;return this.returnFocus;}
  _restoreFocus(){const target=this.returnFocus;if(target?.isConnected)queueMicrotask(()=>target.focus());}
  setReadOnly(readOnly,{render=true,reason=null}                                 ={}){this.readOnly=!!readOnly;if(reason)this.readOnlyReason=reason;if(render)this.render();return this.readOnly;}
  _inputState(tab){if(this.readOnly)return {enabled:false,reason:this.readOnlyReason};if(this.windowInputHolds.has(tab?.presentationId))return {enabled:false,reason:T('الإدخال محفوظ لنافذة الجهاز المنفصلة','Input is reserved for the separate device window')};const value=this.inputAvailability?.(tab);return value&&typeof value==='object'?value:{enabled:value!==false,reason:''};}
  _sessionPanel(tab){
    let session,unavailable='';
    try{session=this.owner.readRuntimeSession(tab.presentationId)}catch(error){unavailable=String(error?.message||error)}
    const provider=this.owner.providerDescriptor(tab.providerId)||{},identity=tab.runtimeIdentity||{},input=this._inputState(tab),readOnly=!input.enabled;
    if(!session)return `<section class="terminal-session" data-session-panel="${html(tab.presentationId)}"><p class="state-token" data-state="error" role="status" data-runtime-unavailable>Unavailable · ${html(unavailable||'Runtime session unavailable')}</p></section>`;
    if(provider.display)return '<section class="terminal-session" data-session-panel="'+html(tab.presentationId)+'">'+guestDisplayMarkup()+'</section>';
    const prompt=this.owner.runtimePrompt(tab.presentationId),availability=readOnly?input:operationalInputAvailability(provider,session);
    const presentation=this.renderer.render({session,provider,prompt,presentationId:tab.presentationId,logicalPresentationId:this.sessionRouter?.()?.logicalId(tab.presentationId)||tab.presentationId,identity,readOnly});
    const restart=Array.isArray(provider.capabilities)&&provider.capabilities.includes('runtime.restart')?`<button class="btn" type="button" data-terminal-restart="${html(tab.presentationId)}">${T('إعادة الاتصال','Restart session')}</button>`:'';
    const legacyForm=this.renderer.kind==='XTERM_JS'?'':`<form data-terminal-form="${html(tab.presentationId)}"><label>${html(provider.inputLabel||'Input')} <input name="command" aria-label="Command for ${html(identity.deviceOrToolId||tab.runtimeSessionId)}" autocomplete="off" spellcheck="false" dir="ltr" ${availability.enabled?'':'disabled'}></label><button class="btn" type="submit" ${availability.enabled?'':'disabled'}>Run</button>${availability.enabled?'':`<span role="status" data-input-unavailable>${html(availability.reason)}</span>`}</form>`;
    return `<section class="terminal-session" data-session-panel="${html(tab.presentationId)}" data-runtime-session="${html(identity.sessionId||tab.runtimeSessionId)}" data-run-id="${html(identity.runId||'')}" data-device-id="${html(identity.deviceOrToolId||'')}" data-epoch="${html(identity.epoch??'')}">${presentation}${readOnly?`<p data-input-unavailable role="status">${html(input.reason)}</p>`:''}${restart}${legacyForm}</section>`;
  }
  _tabLabel(tab){try{const session=this.owner.readRuntimeSession(tab.presentationId);return session?.profile?.label||session?.label||tab.runtimeIdentity?.deviceOrToolId||tab.runtimeSessionId;}catch{return T('جلسة غير متاحة','Unavailable session');}}
  _focusTab(presentationId){presentationId=this.sessionRouter?.()?.logicalId(presentationId)||presentationId;queueMicrotask(()=>this.root.querySelector(`[data-tab="${CSS.escape(presentationId)}"]`)?.focus({preventScroll:true}));}
  _focusInput(presentationId){queueMicrotask(()=>this.root.querySelector(`[data-terminal-form="${CSS.escape(presentationId)}"] input`)?.focus());}
  searchSessions(invoker            ) {
    const workspace=(globalThis       ).CEPFoundation?.workspace;
    if (!workspace?.picker) return;
    const router=this.sessionRouter?.();
    const all=this.owner.tabsSnapshot();
    const sessions=router?.logicalTabs(all)||all;
    workspace.picker(T('بحث في الجلسات','Find a session'),
      `<label>${T('اسم الجهاز أو الجلسة','Device or session name')} <input type="search" data-session-search></label><div data-session-matches></div>`,
      {invoker,onMount:(host            )=>{
        const field=host.querySelector                  ('[data-session-search]');
        const matches=host.querySelector('[data-session-matches]');
        const buttons=sessions.map(tab=>{
          const button=document.createElement('button');
          button.type='button';button.className='btn';button.dir='auto';
          button.textContent=this._tabLabel(tab);
          const logical=router?.logicalId(tab.presentationId)||tab.presentationId;
          const searchable=[button.textContent,tab.runtimeSessionId,tab.runtimeIdentity?.deviceOrToolId,tab.runtimeIdentity?.runId]
            .filter(Boolean).join(' ').toLocaleLowerCase();
          button.onclick=()=>{
            const selected=router?.presentationFor(logical)||tab.presentationId;
            if (!this.owner.tab(selected)) return;
            workspace.closeMenu();
            const group=this.owner.terminalGroups.groupOf(logical);
            if (group) group.minimized=false;
            if (this.focusedGroup && this.focusedGroup!==group?.id) this.focusedGroup=null;
            this.owner.selectTab(selected);
            this.saveGroups();
            this.render({focusTab:logical,revealTab:true});
          };
          return {button,searchable};
        });
        const filter=()=>{
          const query=field.value.trim().toLocaleLowerCase();
          matches.replaceChildren(...buttons.filter(item=>item.searchable.includes(query)).map(item=>item.button));
          if (!matches.childElementCount) matches.textContent=T('لا توجد جلسة مطابقة','No matching session');
        };
        field.addEventListener('input',filter);
        filter();
        field.focus();
      }});
  }
  _visibleTabs(snapshot){if(snapshot.chrome.layout==='split'){const index=snapshot.tabs.findIndex(tab=>tab.presentationId===snapshot.activePresentationId),start=Math.max(0,Math.min(index-1,snapshot.tabs.length-2));return snapshot.tabs.slice(start,start+2);}return snapshot.tabs.filter(tab=>tab.presentationId===snapshot.activePresentationId);}
  _keyboardResize(edge,key){
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key))return false;
    const step=20,g=this.owner.snapshot().chrome.geometry,next={...g};
    if(key==='ArrowLeft'){if(edge.includes('left')){next.x-=step;next.width+=step}else if(edge.includes('right'))next.width-=step;else return false;}
    if(key==='ArrowRight'){if(edge.includes('left')){next.x+=step;next.width-=step}else if(edge.includes('right'))next.width+=step;else return false;}
    if(key==='ArrowUp'){if(edge.includes('top')){next.y-=step;next.height+=step}else if(edge.includes('bottom'))next.height-=step;else return false;}
    if(key==='ArrowDown'){if(edge.includes('top')){next.y+=step;next.height-=step}else if(edge.includes('bottom'))next.height+=step;else return false;}
    this.owner.setGeometry(next);this.render();return true;
  }
  closePresentation(){this.owner.closeChrome();this.render();this._restoreFocus();return this.owner.snapshot();}

  saveGroups(){
    const groups=this.owner.terminalGroups;
    if(this.groupPrefs&&groups.enabled){
      const value=groups.toPreference();
      const scope='surface:'+this.groupPrefs.context.surface;
      if(this.groupPrefs.resolve('operationalGroupLayout').preferredValue!==value)this.groupPrefs.set('operationalGroupLayout',value,scope);
    }
  }
  rememberGroupLayout(previous       ){
    this.previousGroupLayout=previous;
    for(const button of this.root.querySelectorAll('[data-group-undo]'))button.disabled=false;
  }
  changeGroupLayout(change            ){
    const previous=this.owner.terminalGroups.toPreference();
    if(!change())return false;
    this.rememberGroupLayout(previous);
    return true;
  }
  render(options                                                         ={}){
    if(this.motion?.active)return this.owner.snapshot();
    this.bindClipboardCommands();
    const router=this.sessionRouter?.(),groups=this.owner.terminalGroups;
    router?.normalizeActive?.();
    const tabs=this.owner.tabsSnapshot(), logical=router?.logicalTabs(tabs)||tabs;
    const key=id=>router?.logicalId(id)||id;
    if(!this.groupLoaded&&this.groupPrefs){
      this.groupLoaded=true;
      groups.restore(this.groupPrefs.resolve('operationalGroupLayout').preferredValue);
    }
    groups.sync(logical.map(tab=>key(tab.presentationId)),key(this.owner.activePresentationId));
    if(!groups.enabled||!logical.length)return this.renderGroup(options);
    const snapshot=this.owner.snapshot();
    this.root.className='operational-host cep-terminal-groups';
    this.root.dataset.layout='groups';
    this.root.dataset.mode='dock';
    this.root.dataset.placement='bottom';
    this.root.dataset.lifecycle=snapshot.chrome.lifecycle;
    this.root.hidden=snapshot.chrome.lifecycle==='closed';
    this.root.removeAttribute('style');
    this.root.style.setProperty('--operational-dock-height',snapshot.chrome.geometry.height+'px');
    const layout=document.createElement('div');
    layout.className='cep-terminal-layout';
    const attached=new Set        (logical.map(tab=>key(tab.presentationId)));
    const tree=groups.visibleTree(attached);
    this.root.dataset.floatingOnly=String(!tree);
    const mountings=[];
    const mount=(slot            ,id       )=>{
      const group=groups.groups.get(id);if(!group)return;
      let host=this.renderedGroups.get(id);
      if(!host){
        host=document.createElement('section');
        host.addEventListener('focusin',()=>{
          const active=host.dataset.groupActive;
          if(active&&this.owner.tab(active)&&this.owner.activePresentationId!==active)this.owner.selectTab(active);
        });
        this.renderedGroups.set(id,host);
      }
      host.dataset.terminalGroup=id;
      host.dataset.operationalMotionOwner='OperationalTerminalHost';
      slot.append(host);
      mountings.push(this.renderGroup(options,host,group));
    };
    if(this.focusedGroup&&groups.groups.get(this.focusedGroup)?.tabs.some(tab=>attached.has(tab))){
      mount(layout,this.focusedGroup);
      for(const [id,display] of this.guestDisplays)if(groups.groupOf(id)?.id!==this.focusedGroup)display.setActive(false);
    }else{
      this.focusedGroup=null;
      mountTerminalGroupTree(layout,tree,mount,previous=>{
        if(previous)this.rememberGroupLayout(previous);
        this.saveGroups();
      },()=>groups.toPreference());
      for(const group of groups.groups.values())if(group.geometry&&group.tabs.some(tab=>attached.has(tab)))mount(layout,group.id);
    }
    for(const id of this.renderedGroups.keys())if(!groups.groups.has(id))this.renderedGroups.delete(id);
    this.root.replaceChildren(layout);
    this.mounting=Promise.all(mountings);
    this.saveGroups();
    return snapshot;
  }
  dropTarget(event          ,root            )                 {
    const group=root.dataset.terminalGroup||this.owner.terminalGroups.current;
    if(!group)return null;
    const node=event.target               ;
    if(node.closest('.session-tabs'))return {group,at:node.closest             ('[data-tab]')?.dataset.tab};
    const box=root.getBoundingClientRect();
    if(root.dataset.placement==='bottom'){
      const x=(event.clientX-box.left)/box.width,y=(event.clientY-box.top)/box.height;
      if(x<0.24)return {group,edge:'left'};
      if(x>0.76)return {group,edge:'right'};
      if(y<0.23)return {group,edge:'top'};
      if(y>0.77)return {group,edge:'bottom'};
    }
    return this.floatingGroupTarget(event);
  }
  floatingGroupTarget(event          )             {
    return {geometry:this.owner._geometry({x:event.clientX-120,y:event.clientY-40,width:620,height:380})};
  }
  workspaceDropTarget(event          )                  {
    if(!this.dragGroup)return null;
    const target=event.target           ;
    if(this.root.contains(target)||!target.closest?.('#centerPane')||
        target.closest('[data-node],[role="dialog"],button,input,select,textarea,a,[contenteditable="true"]'))return null;
    return this.floatingGroupTarget(event);
  }
  beginGroupDrag(intent                           ) {
    this.clearGroupDrag();
    this.dragGroup=intent;
    const group=this.owner.terminalGroups.groups.get(intent.group);
    for(const id of intent.tab?[intent.tab]:group?.tabs??[])this.guestDisplays.get(id)?.release();
  }
  showGroupDrop(target            ,root             ) {
    this.dropPreview?.removeAttribute('data-terminal-drop');
    this.dropPreview=null;
    if('geometry' in target){
      const doc=this.root.ownerDocument,geometry=target.geometry;
      if(!this.floatingDropPreview){
        this.floatingDropPreview=doc.createElement('div');this.floatingDropPreview.className='cep-terminal-float-preview';
        this.floatingDropPreview.setAttribute('aria-hidden','true');doc.body.append(this.floatingDropPreview);
      }
      Object.assign(this.floatingDropPreview.style,{left:geometry.x+'px',top:geometry.y+'px',width:geometry.width+'px',height:geometry.height+'px'});
      return;
    }
    this.floatingDropPreview?.remove();this.floatingDropPreview=null;
    if(root){root.dataset.terminalDrop=target.edge||'join';this.dropPreview=root;}
  }
  commitGroupDrop(target                 ) {
    const intent=this.dragGroup,groups=this.owner.terminalGroups;
    this.clearGroupDrag();
    if(!target||!intent)return;
    const changed=this.changeGroupLayout(()=>intent.tab?groups.move(intent.tab,target):groups.moveGroup(intent.group,target));
    if(!changed)return;
    const logical=groups.groups.get(groups.current)?.active;
    const actual=this.sessionRouter?.()?.presentationFor(logical)||logical;
    if(actual&&this.owner.tab(actual))this.owner.selectTab(actual);
    this.render({focusTab:actual});
  }
  bindGroup(root            ,group                   ,activeId            ){
    const groups=this.owner.terminalGroups;
    const id=group?.id||groups.current;
    if(!id)return;
    if(group)root.dataset.groupActive=activeId||'';
    for(const tab of root.querySelectorAll             ('[data-tab]')){
      tab.draggable=true;
      tab.ondragstart=event=>{
        this.beginGroupDrag({group:id,tab:tab.dataset.tab});
        event.dataTransfer.setData('application/x-cep-terminal-presentation',tab.dataset.tab);
        event.dataTransfer.effectAllowed='move';
      };
      tab.ondragend=()=>this.clearGroupDrag();
    }
    const handle=root.querySelector             ('[data-terminal-drag-handle]');
    if(group&&handle){
      handle.draggable=true;
      handle.ondragstart=event=>{this.beginGroupDrag({group:id});event.dataTransfer.setData('application/x-cep-terminal-group',id);event.dataTransfer.effectAllowed='move';};
      handle.ondragend=()=>this.clearGroupDrag();
    }
    root.ondragover=event=>{
      if(!this.dragGroup)return;
      const target=this.dropTarget(event,root);if(!target)return;
      event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';
      this.showGroupDrop(target,root);
    };
    root.ondragleave=event=>{if(!root.contains(event.relatedTarget        ))root.removeAttribute('data-terminal-drop');};
    root.ondrop=event=>{
      if(!this.dragGroup)return;
      event.preventDefault();event.stopPropagation();
      this.commitGroupDrop(this.dropTarget(event,root));
    };
    const controls=root.querySelector('.operational-head');
    if(group&&controls){
      const focus=document.createElement('button');
      focus.type='button';focus.className='btn';focus.dataset.groupFocus='true';
      focus.setAttribute('aria-pressed',String(this.focusedGroup===group.id));
      focus.textContent=this.focusedGroup===group.id?T('استعادة المجموعات','Restore groups'):T('تركيز المجموعة','Focus group');
      focus.onclick=()=>{this.focusedGroup=this.focusedGroup===group.id?null:group.id;this.render({focusTab:activeId});};
      controls.append(focus);
      const undo=document.createElement('button');
      undo.type='button';undo.className='btn';undo.dataset.groupUndo='true';undo.disabled=!this.previousGroupLayout;
      undo.textContent=T('التراجع عن التخطيط','Undo layout');
      undo.onclick=()=>{
        if(!this.previousGroupLayout||!groups.restore(this.previousGroupLayout))return;
        this.previousGroupLayout=null;this.focusedGroup=null;this.render({focusTab:activeId});
      };
      const reset=document.createElement('button');
      reset.type='button';reset.className='btn';reset.dataset.groupReset='true';
      reset.textContent=T('إعادة ضبط التخطيط','Reset layout');
      reset.onclick=()=>{
        const router=this.sessionRouter?.(),tabs=this.owner.tabsSnapshot();
        const logical=router?.logicalTabs(tabs)||tabs;
        const ids=logical.map(tab=>router?.logicalId(tab.presentationId)||tab.presentationId);
        if(this.changeGroupLayout(()=>groups.resetAttached(ids,group.active))){
          this.focusedGroup=null;this.render({focusTab:activeId});
        }
      };
      controls.append(undo,reset);
    }
    const attachedPeer=group&&Array.from(root.querySelectorAll             ('[data-tab]'))
      .find(tab=>tab.dataset.tab!==group.active)?.dataset.tab;
    if(group&&controls&&attachedPeer){
      const split=document.createElement('button');
      split.type='button';split.className='btn';split.dataset.groupSplitVertical='true';
      split.textContent=T('تقسيم رأسي','Split below');
      split.onclick=()=>{
        if(this.changeGroupLayout(()=>groups.move(attachedPeer,{group:group.id,edge:'bottom'})))this.render();
      };
      controls.append(split);
    }
  }
  clearGroupDrag(){
    const active=!!this.dragGroup;
    this.clearGroupPreview();this.dragGroup=null;
    return active;
  }
  clearGroupPreview(){
    this.dropPreview?.removeAttribute('data-terminal-drop');this.dropPreview=null;
    this.floatingDropPreview?.remove();this.floatingDropPreview=null;
  }
  editGroupGeometry(root            ,group              ){
    const shelf=root.querySelector('.session-tabs');
    if(!shelf||shelf.querySelector('[data-group-geometry]'))return;
    const form=document.createElement('form');
    form.dataset.groupGeometry='true';
    for(const key of ['x','y','width','height']){
      const label=document.createElement('label');
      label.textContent=key;
      const input=document.createElement('input');
      input.name=key;input.type='number';input.value=String(group.geometry[key]);input.required=true;
      label.append(input);form.append(label);
    }
    const commit=document.createElement('button');commit.className='btn';commit.textContent=T('تطبيق','Apply');
    form.append(commit);
    form.onsubmit=event=>{
      event.preventDefault();
      group.geometry=this.owner._geometry(Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,Number(value)])));
      this.render();this.saveGroups();
    };
    shelf.append(form);
    form.querySelector('input').focus();
  }
  renderGroup({focusTab=null,focusInput=null,revealTab=false}={},root=this.root,group                   =null){
    if(this.motion?.active)return this.owner.snapshot();

    const stripOffsets=new Map([...root.querySelectorAll('.operational-head,.session-tabs')].map(strip=>[strip.className,strip.scrollLeft]));
    const activeElement=root.ownerDocument?.activeElement,preservedInput=root.contains(activeElement)?activeElement?.closest?.('[data-xterm-presentation]')?.getAttribute('data-xterm-presentation'):null;focusInput=focusInput||preservedInput;
    const snapshot=this.owner.snapshot();
    const localRouter=this.sessionRouter?.();
    if(group){
      snapshot.tabs=snapshot.tabs.filter(tab=>group.tabs.includes(localRouter?.logicalId(tab.presentationId)||tab.presentationId));
      const order=new Map(group.tabs.map((id,index)=>[id,index]));
      const indexOf=tab=>order.get(localRouter?.logicalId(tab.presentationId)||tab.presentationId);
      snapshot.tabs.sort((a,b)=>indexOf(a)-indexOf(b));
      snapshot.activePresentationId=localRouter?.presentationFor(group.active)||group.active;
      snapshot.chrome={...snapshot.chrome,layout:'single',placement:group.geometry?'floating':'bottom',
        lifecycle:group.minimized?'minimized':'open',geometry:group.geometry?this.owner._geometry(group.geometry):snapshot.chrome.geometry};
    }
    const active=snapshot.tabs.find(tab=>tab.presentationId===snapshot.activePresentationId)||null,minimized=snapshot.chrome.lifecycle==='minimized',floating=snapshot.chrome.placement==='floating';
    root.className='operational-host';root.hidden=snapshot.chrome.lifecycle==='closed';root.dataset.lifecycle=snapshot.chrome.lifecycle;root.dataset.placement=snapshot.chrome.placement;root.dataset.layout=snapshot.chrome.layout;root.dataset.mode=floating?'float':snapshot.chrome.layout==='split'?'split':'dock';root.dataset.readOnly=String(this.readOnly);root.dataset.sessionOwner=this.owner.owner;root.dataset.renderer=this.rendererDescriptor().id;
    if(floating)Object.assign(root.style,{left:`${snapshot.chrome.geometry.x}px`,top:`${snapshot.chrome.geometry.y}px`,width:`${snapshot.chrome.geometry.width}px`,height:`${snapshot.chrome.geometry.height}px`});else{root.removeAttribute('style');root.style.setProperty('--operational-dock-height',snapshot.chrome.geometry.height+'px');}
    const router=this.sessionRouter?.(),logicalTabs=router?.logicalTabs(snapshot.tabs)||snapshot.tabs,logicalId=id=>router?.logicalId(id)||id,actualId=id=>router?.presentationFor(id)||id;
    const visible=this._visibleTabs({...snapshot,tabs:logicalTabs});
    for(const node of root.querySelectorAll('[data-session-panel]'))this.retainedPanels.set(logicalId(node.dataset.sessionPanel),node);
    const liveIds=new Set(this.owner.tabsSnapshot().map(t=>logicalId(t.presentationId)));for(const [id,panel] of this.retainedPanels)if(!liveIds.has(id)){panel.remove();this.retainedPanels.delete(id);this.renderer.release?.(id);this.guestDisplays.get(id)?.dispose();this.guestDisplays.delete(id);}
    root.innerHTML=`<header class="operational-head" data-operational-drag dir="${globalThis.document?.documentElement.dir||'ltr'}"><span data-terminal-drag-handle title="${T('اسحب لتحريك الطرفية','Drag to move terminal')}" aria-label="${T('مقبض تحريك الطرفية','Terminal drag handle')}" style="cursor:move;padding:6px">⠿</span>${[[-1,'step-tab','←',T('السابق','Back')],[1,'step-tab','→',T('التالي','Next')],[-1,'reorder','⇤',T('تقديم التبويب','Earlier')],[1,'reorder','⇥',T('تأخير التبويب','Later')]].map(([delta,action,icon,label])=>`<button class="btn" type="button" data-${action}="${delta}" title="${label}" aria-label="${label}">${icon}</button>`).join('')}<span data-provider-count>${snapshot.providerAttachments.length} ${T('موفر متصل','provider attachment(s)')}</span>${this.readOnly?'<span class="state-token" data-state="read-only" role="status">Read only</span>':''}<button class="btn" type="button" data-placement="bottom" aria-pressed="${!floating&&snapshot.chrome.layout==='single'}">${T('إرساء','Dock')}</button><button class="btn" type="button" data-placement="floating" aria-pressed="${floating&&snapshot.chrome.layout==='single'}">${T('عائم','Float')}</button><button class="btn" type="button" data-layout="split" aria-pressed="${snapshot.chrome.layout==='split'}">${T('تقسيم','Split')}</button><button class="btn" type="button" data-terminal-copy title="Ctrl+Shift+C">${T('نسخ منسق','Copy formatted')}</button><button class="btn" type="button" data-terminal-copy-plain>${T('نص عادي','Plain text')}</button><button class="btn" type="button" data-terminal-font="-1" aria-label="${T('تصغير خط الطرفية','Smaller terminal font')}">A−</button><button class="btn" type="button" data-terminal-font="1" aria-label="${T('تكبير خط الطرفية','Larger terminal font')}">A+</button><button class="btn" type="button" data-geometry>${T('تحريك / حجم','Move / Resize')}</button><button class="btn" type="button" data-pin aria-pressed="${snapshot.chrome.pinned===true}">${T('تثبيت','Pin')}</button><button class="btn" type="button" data-detach-window aria-label="Open the owning Runs surface in a separate window while preserving this terminal context">${T('نافذة','Separate')}</button>${this.onActionsRequest?`<button class="btn" type="button" data-terminal-actions>${T('إجراءات التشغيل','Run actions')}</button>`:''}<button class="btn" type="button" data-chrome="minimize">${minimized?T('استعادة','Restore'):T('تصغير','Minimize')}</button><button class="btn" type="button" data-chrome="close" aria-label="Close session presentation">×</button></header><div role="tablist" class="session-tabs" aria-label="Operational session tabs">${logicalTabs.map(tab=>{const identity=tab.runtimeIdentity||{},tabId=logicalId(tab.presentationId);return `<span class="session-tab"><button class="btn" type="button" role="tab" tabindex="${tabId===logicalId(snapshot.activePresentationId)?'0':'-1'}" aria-selected="${tabId===logicalId(snapshot.activePresentationId)}" data-tab="${html(tabId)}">${html(this._tabLabel(tab))}${router?` <small data-terminal-mode title="${html(router.mode(tab.presentationId)==='device'?T('جهاز محلي','Local device'):router.mode(tab.presentationId)==='container'?T('حاوية Docker محلية','Local Docker container'):router.mode(tab.presentationId)==='real'?T('PowerShell على Windows المحلي','Local Windows PowerShell'):T('محاكاة داخلية','Internal simulation'))}">${router.mode(tab.presentationId)==='device'?'DEVICE':router.mode(tab.presentationId)==='unavailable'?'—':router.mode(tab.presentationId)==='container'?'CONTAINER':router.mode(tab.presentationId)==='real'?'PS':'SIM'}</small>`:''}</button><button class="btn" type="button" data-close-tab="${html(tabId)}" aria-label="Close ${html(identity.deviceOrToolId||tab.runtimeSessionId)} tab">×</button></span>`}).join('')}</div>${this.lastError?`<p class="state-token" data-state="error" role="alert" data-runtime-error>${html(this.lastError)}</p>`:''}<div class="terminal-route-status" data-terminal-route-status hidden></div><div class="session-body" ${minimized?'hidden':''}>${visible.length?visible.map(tab=>this._sessionPanel(tab)).join(''):'<p>No attached session.</p>'}</div>${floating&&active?resizeHandles():''}`;
    const body=root.querySelector('.session-body'),visibleIds=new Set(visible.map(t=>logicalId(t.presentationId)));
    for(const placeholder of root.querySelectorAll('[data-session-panel]')){const id=logicalId(placeholder.dataset.sessionPanel),retained=this.retainedPanels.get(id);if(retained&&!placeholder.querySelector('[data-xterm-presentation],.cep-device-display')){retained.replaceWith(placeholder);this.retainedPanels.set(id,placeholder);this.renderer.release?.(id);}else if(retained){for(const attr of placeholder.attributes)retained.setAttribute(attr.name,attr.value);const status=placeholder.querySelector('.terminal-state'),old=retained.querySelector('.terminal-state');if(status&&old)old.replaceWith(status);retained.querySelector(':scope>[data-input-unavailable]')?.remove();const notice=placeholder.querySelector(':scope>[data-input-unavailable]');if(notice)retained.append(notice);placeholder.replaceWith(retained);}else this.retainedPanels.set(id,placeholder);}
    for(const [id,panel] of this.retainedPanels){if(group&&!group.tabs.includes(id))continue;panel.hidden=!visibleIds.has(id);if(panel.parentElement!==body)body.append(panel);}
    // Reattaching retained DOM must not leave a live native input unfocused
    // while asynchronous renderer reconciliation waits for its output queue.
    if(preservedInput&&activeElement?.isConnected&&!minimized&&!root.hidden&&(activeElement               ).closest('[data-session-panel]')?.getAttribute('aria-hidden')!=='true')(activeElement               ).focus({preventScroll:true});

    const routeStatus=root.querySelector('[data-terminal-route-status]');if(router&&active){const identity=router.identity(active.presentationId),logical=router.logicalId(active.presentationId);routeStatus.title=JSON.stringify(identity);
      const activeTab=root.querySelector('[data-tab="'+CSS.escape(logical)+'"]');if(activeTab)activeTab.title=JSON.stringify(identity);
      if(router.contextRootFor(active.presentationId)&&!this.readOnly){
        const activeMode=router.mode(active.presentationId);
        const modes=document.createElement('span');modes.setAttribute('role','group');modes.setAttribute('aria-label',T('وضع الطرفية','Terminal mode'));
        for(const [mode,label,invoke] of [
          ...(router.simulationFor(active.presentationId)?[['simulation','SIM',()=>router.returnToSimulation(active.presentationId)]]:[]),
          ['real','PS',()=>router.requestReal(active.presentationId)],
          ...(router.containerActions?[['container','CONTAINER',()=>router.requestContainer(active.presentationId)]]:[]),
          ...(router.deviceActions?[['device','DEVICE',(invoker            )=>router.requestDevice(active.presentationId).catch(error=>{if(error.message!=='APPLIANCE_DEVICE_NOT_RUNNING')throw error;return router.requestDevice(active.presentationId,{manage:true,invoker});})]]:[])
        ]){
          const action=document.createElement('button');action.type='button';action.className='btn';action.textContent=String(label);
          action.dataset.selectTerminalMode=String(mode);action.setAttribute('aria-pressed',String(activeMode===mode));
          if(mode==='simulation')action.dataset.returnSimulation='true';
          action.onclick=()=>void Promise.resolve().then(()=>(invoke                              )(action)).then(result=>{if(result?.ok===false&&result.code)this.onError(Error(result.code));}).catch(this.onError);
          modes.append(action);
        }
        if(router.deviceActions){
          const manage=document.createElement('button');manage.type='button';manage.className='btn';
          manage.textContent=T('الجهاز','Device actions');manage.dataset.deviceActions='true';
          manage.onclick=()=>void router.requestDevice(active.presentationId,{manage:true,invoker:manage}).catch(this.onError);
          modes.append(manage);
        }
        if((activeMode==='container'||activeMode==='device')&&!this.owner.providerDescriptor(active.providerId)?.display){
          const clear=document.createElement('button');clear.type='button';clear.className='btn';
          clear.textContent=T('مسح العرض','Clear view');clear.dataset.clearTerminalProjection='true';
          clear.onclick=()=>void this.renderer.clearPresentation(logical).catch(this.onError);
          modes.append(clear);
        }
        activeTab?.parentElement?.append(modes);
      }
      const failure=router.failures?.get(logical);if(failure){routeStatus.hidden=false;const output=document.createElement('output');output.dataset.terminalRouteError='true';output.setAttribute('role','alert');output.textContent=failure;routeStatus.append(output);const retry=document.createElement('button');retry.type='button';retry.className='btn';const container=router.failureModes.get(logical)==='container';retry.textContent=container?T('ربط حاوية محلية','Bind local container'):T('إعادة محاولة PowerShell','Retry PowerShell');retry.dataset.retryRealRoute='true';retry.onclick=()=>void (container?router.requestContainer(active.presentationId,{rebind:true}):router.requestReal(active.presentationId)).then(result=>{if(result?.ok===false&&result.code)this.onError(Error(result.code));}).catch(this.onError);routeStatus.append(retry);}}
    root.querySelectorAll('[data-tab]').forEach(button=>{button.onclick=()=>{this.owner.selectTab(actualId(button.dataset.tab));this.render({focusTab:button.dataset.tab,revealTab:true})};button.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const tabs=logicalTabs,current=tabs.findIndex(tab=>logicalId(tab.presentationId)===button.dataset.tab),rtl=getComputedStyle(button).direction==='rtl',step=((event.key==='ArrowRight')!==rtl)?1:-1,next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(current+step+tabs.length)%tabs.length;this.owner.selectTab(tabs[next].presentationId);this.render({focusTab:tabs[next].presentationId,revealTab:true})}});
    if (root.querySelector('[data-tab]') && (globalThis       ).CEPFoundation?.workspace?.picker) {
      const search=document.createElement('button');
      search.className='btn';search.type='button';search.dataset.findSession='true';
      search.textContent=T('بحث في الجلسات','Find session');
      search.onclick=()=>this.searchSessions(search);
      root.querySelector('.operational-head')?.append(search);
    }
    if(active&&this.owner.providerDescriptor(active.providerId)?.display){
      for(const button of root.querySelectorAll('[data-terminal-copy],[data-terminal-copy-plain]')                                 ){
        button.disabled=true;
        button.title=T('لا يدعم عرض الإطار نسخ نص الطرفية','Text copy requires a console channel');
      }
    }
    if(this.readOnly){
      const detach=root.querySelector('[data-detach-window]')                          ;
      if(detach)detach.disabled=true;
    }
    root.querySelectorAll('[data-close-tab]').forEach(button=>button.onclick=()=>{if(router)router.closeLogical(button.dataset.closeTab);else this.owner.closeTab(button.dataset.closeTab);const next=this.owner.activeTab()?.presentationId||null;this.render({focusTab:next});if(!next)this._restoreFocus()});
    const activeLogicalIndex=logicalTabs.findIndex(t=>logicalId(t.presentationId)===logicalId(snapshot.activePresentationId));for(const button of (root.querySelectorAll('[data-step-tab],[data-reorder]')                                 )){const delta=Number(button.dataset.stepTab||button.dataset.reorder);button.disabled=activeLogicalIndex<0||(delta<0?activeLogicalIndex===0:activeLogicalIndex===logicalTabs.length-1);if(document.documentElement.dir==='rtl')button.style.transform='scaleX(-1)';}
    root.querySelectorAll('[data-step-tab]').forEach(button=>button.onclick=()=>{const index=logicalTabs.findIndex(t=>logicalId(t.presentationId)===logicalId(snapshot.activePresentationId)),tab=logicalTabs[(index+Number(button.dataset.stepTab)+logicalTabs.length)%logicalTabs.length];if(tab){this.owner.selectTab(tab.presentationId);this.render({focusTab:tab.presentationId,revealTab:true})}});
    root.querySelectorAll('[data-reorder]').forEach(button=>button.onclick=()=>{const id=active?.presentationId;if(id){if(group){this.changeGroupLayout(()=>this.owner.terminalGroups.shift(group.id,Number(button.dataset.reorder)));this.saveGroups();}else if(router)router.reorderLogical(id,Number(button.dataset.reorder));else this.owner.reorderTab(id,Number(button.dataset.reorder));}this.render({focusTab:id})});
    root.querySelector('[data-chrome="minimize"]')?.addEventListener('click',()=>{if(group){group.minimized=!group.minimized;this.saveGroups();}else if(this.owner.snapshot().chrome.lifecycle==='minimized')this.owner.restoreChrome();else this.owner.minimizeChrome();this.render({focusTab:this.owner.activeTab()?.presentationId||null})});
    root.querySelector('[data-terminal-actions]')?.addEventListener('click',event=>this.onActionsRequest(event.currentTarget));
    root.querySelector('[data-chrome="close"]')?.addEventListener('click',()=>{if(!group)return this.closePresentation();for(const tab of [...group.tabs]){if(router)router.closeLogical(tab);else this.owner.closeTab(tab);}this.render();this.saveGroups();});
    for(const strip of root.querySelectorAll('.operational-head,.session-tabs')){
      strip.scrollLeft=stripOffsets.get(strip.className)||0;
      strip.tabIndex=0;strip.setAttribute('aria-label',T('أدوات الطرفية؛ التمرير أفقيًا','Terminal controls; scroll horizontally'));
      strip.addEventListener('wheel',event=>{if(strip.scrollWidth<=strip.clientWidth)return;const delta=event.deltaX||event.deltaY;if(!delta)return;event.preventDefault();strip.scrollBy({left:delta*(event.deltaX?1:getComputedStyle(strip).direction==='rtl'?-1:1)});},{passive:false});
      strip.addEventListener('keydown',event=>{if(event.target!==strip||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();if(event.key==='Home')strip.scrollLeft=0;else if(event.key==='End')strip.scrollLeft=getComputedStyle(strip).direction==='rtl'?-strip.scrollWidth:strip.scrollWidth;else strip.scrollBy({left:event.key==='ArrowLeft'?-100:100});});
    }
    root.querySelectorAll('[data-placement]').forEach(button=>button.onclick=()=>{if(group){this.changeGroupLayout(()=>button.dataset.placement==='bottom'?
      this.owner.terminalGroups.dock(group.id):this.owner.terminalGroups.moveGroup(group.id,{geometry:group.geometry||this.owner.snapshot().chrome.geometry}));
      this.saveGroups();}else{this.owner.setLayout('single');this.owner.setPlacement(button.dataset.placement);}this.render({focusTab:this.owner.activeTab()?.presentationId||null})});
    root.querySelector('[data-layout="split"]')?.addEventListener('click',()=>{try{if(logicalTabs.length<2)throw Error('OPERATIONAL_SPLIT_REQUIRES_SECOND_TAB');const groups=this.owner.terminalGroups;const from=group||groups.groupOf(logicalId(active.presentationId));const picked=logicalTabs.find(tab=>logicalId(tab.presentationId)!==logicalId(active.presentationId));if(!this.changeGroupLayout(()=>groups.move(logicalId(picked.presentationId),{group:from.id,edge:'right'})))throw Error('OPERATIONAL_SPLIT_TARGET_UNAVAILABLE');this.owner.setPlacement('bottom');this.owner.setLayout('single');this.saveGroups();this.lastError=''}catch(error){this.lastError=String(error?.message||error);this.onError(error)}this.render({focusTab:this.owner.activeTab()?.presentationId||null})});
    for(const button of root.querySelectorAll('[data-terminal-copy],[data-terminal-copy-plain]')){button.addEventListener('pointerdown',event=>event.preventDefault());button.onclick=()=>this.copySelection(button.hasAttribute('data-terminal-copy-plain'),{logicalPresentationId:logicalId(active?.presentationId)});}
    root.querySelectorAll('[data-terminal-font]').forEach(button=>button.onclick=()=>this.renderer.setFontSize?.(this.renderer.fontSize+Number(button.dataset.terminalFont)));
    root.querySelector('[data-geometry]')?.addEventListener('click',()=>{if(group&&group.geometry){this.editGroupGeometry(root,group);return;}this.onGeometryRequest?.(this.owner.snapshot().chrome.geometry);});
    root.querySelector('[data-pin]')?.addEventListener('click',()=>{this.owner.setPinned(!this.owner.snapshot().chrome.pinned);this.render({focusTab:this.owner.activeTab()?.presentationId||null})});
    const windowButton=root.querySelector('[data-detach-window]')                          ;
    if(windowButton){
      const separate=this.isNativeWindowDetached?.(active);
      if(typeof separate==='boolean')windowButton.dataset.nativeDeviceWindow='true';
      const label=separate?T('إعادة الإرساء','Re-dock'):T('فتح الجلسة في نافذة منفصلة','Open session in a separate window');
      if(separate)windowButton.textContent=label;
      windowButton.setAttribute('aria-label',label);
      windowButton.addEventListener('click',async()=>{
        try{
          if(!active||!this.owner.tab(active.presentationId))throw Error('OPERATIONAL_DETACH_REQUIRES_TAB');
          if(this.owner.activePresentationId!==active.presentationId)this.owner.selectTab(active.presentationId);
          const result=await (this.onDetachRequest?this.onDetachRequest(active):this.owner.detachWindow());
          if(result?.ok===false)this.onError(Error(result.code||'DETACH_UNAVAILABLE'));
          this.render({focusTab:this.owner.activeTab()?.presentationId||null});
        }catch(error){this.onError(error);}
      });
    }
    root.querySelectorAll('[data-terminal-restart]').forEach(button=>button.onclick=async()=>{const presentationId=button.dataset.terminalRestart,tab=this.owner.tab(presentationId);try{if(!this.routeRestart)throw Error('TERMINAL_RESTART_ROUTE_UNAVAILABLE');await this.routeRestart({presentationId,runtimeSessionId:tab?.runtimeSessionId,providerId:tab?.providerId});this.lastError='';this.render({focusTab:presentationId})}catch(error){this.lastError=String(error?.message||error);this.onError(error);this.render({focusTab:presentationId})}});
    root.querySelectorAll('form[data-terminal-form]').forEach(form=>form.onsubmit=async event=>{event.preventDefault();const input=form.elements.command,raw=String(input.value??''),tab=this.owner.tab(form.dataset.terminalForm);if(!raw.trim()||form.dataset.sending==='true')return;form.dataset.sending='true';try{if(!this.routeInput)throw Error('TERMINAL_INPUT_ROUTE_UNAVAILABLE');const receipt=await this.routeInput({presentationId:form.dataset.terminalForm,runtimeSessionId:tab?.runtimeSessionId,runtimeIdentity:tab?.runtimeIdentity,rawInput:raw,invocationId:mintOperationalInputInvocationId('operational-ui')});if(receipt?.ok!==true)throw Error(receipt?.code||'INPUT_ACKNOWLEDGMENT_REQUIRED');this.lastError='';if(input.value===raw)input.value='';}catch(error){this.lastError=String(error?.message||error);this.onError(error);}finally{form.dataset.sending='false';input.focus({preventScroll:true});}});
    root.querySelectorAll('[data-operational-resize]').forEach(handle=>handle.addEventListener('keydown',event=>{if(this._keyboardResize(handle.dataset.operationalResize,event.key)){event.preventDefault();event.stopPropagation()}}));
    for(const [id,display] of this.guestDisplays)
      if((!group||group.tabs.includes(id))&&(minimized||root.hidden||!visibleIds.has(id)))display.setActive(false);
    const mounts=[];for(const tab of visible){let session=null;try{session=this.owner.readRuntimeSession(tab.presentationId)}catch{}const provider=this.owner.providerDescriptor(tab.providerId)||{};if(session&&provider.display){const id=logicalId(tab.presentationId),panel=this.retainedPanels.get(id);
      if(panel&&!this.guestDisplays.has(id))this.guestDisplays.set(id,new GuestDisplay(panel,session.deviceBinding));
      this.guestDisplays.get(id)?.setInputAllowed(this._inputState(tab).enabled);
      this.guestDisplays.get(id)?.setActive(!minimized&&!root.hidden&&!this.windowInputHolds.get(tab.presentationId));continue;}
      if(session&&typeof this.renderer.mount==='function')mounts.push(this.renderer.mount({root:root,session,provider,prompt:this.owner.runtimePrompt(tab.presentationId),focus:!!focusInput&&logicalId(focusInput)===logicalId(tab.presentationId),providerRuntime:this.owner.providerRuntime?.(tab.providerId)||null,presentationId:tab.presentationId,logicalPresentationId:logicalId(tab.presentationId),readOnly:!this._inputState(tab).enabled,onModeCommand:input=>this.sessionRouter?.()?.nativeCommand(input),onCompleteCommand:(id,draft,accept)=>this.sessionRouter?.()?.completeCommand(id,draft,accept),routeInput:input=>{if(!this._inputState(this.owner.tab(input.presentationId)).enabled)return {ok:false,code:'READ_ONLY_PRESENTATION'};const t=this.owner.tab(input.presentationId);if(group)this.owner.selectTab(input.presentationId);return this.routeInput?.({...input,runtimeSessionId:t?.runtimeSessionId,runtimeIdentity:t?.runtimeIdentity,invocationId:input.invocationId||mintOperationalInputInvocationId('operational-xterm')})},routeResize:size=>{const t=this.owner.tab(size.presentationId);return this.routeResize?.({...size,runtimeSessionId:t?.runtimeSessionId})}}).catch(error=>{this.lastError=String(error?.message||error);this.onError(error)}))}
    this.bindGroup(root,group,active?.presentationId);
    const mounting=Promise.all(mounts);
    if(!group)this.mounting=mounting;
    if(focusTab)focusTab=logicalId(focusTab);if(revealTab&&focusTab){const tab=root.querySelector(`[data-tab="${CSS.escape(focusTab)}"]`),strip=tab?.closest('.session-tabs');if(tab&&strip){const a=tab.getBoundingClientRect(),b=strip.getBoundingClientRect();if(a.left<b.left||a.right>b.right)strip.scrollLeft+=a.left<b.left?a.left-b.left:a.right-b.right;}}
    if(focusTab)this._focusTab(focusTab);if(focusInput)this._focusInput(focusInput);
    return group?mounting:snapshot;
  }
}
