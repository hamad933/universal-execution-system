import {validateBottomDeepWorkProvider,readBottomDeepWorkProvider} from './bottom-provider-contract.js';

export const BOTTOM_DEEP_WORK_OWNER='BottomDeepWorkOwner';
export const BOTTOM_DEEP_WORK_CONTRACT=Object.freeze({
  id:BOTTOM_DEEP_WORK_OWNER,
  version:'1.0.0',
  compatibility:'SEMVER',
  scope:'GLOBAL_PRESENTATION_ONLY',
  policyRevision:'bottom-deep-work-w3d-r1'
});
export const BOTTOM_DEEP_WORK_LIFECYCLE_POLICY=Object.freeze({
  revision:'bottom-deep-work-w3d-r1',
  closed:Object.freeze({hidden:true,inert:true,interactive:false,ariaHidden:'true'}),
  open:Object.freeze({hidden:false,inert:false,interactive:true,ariaHidden:'false'}),
  preserveActiveProviderOnClose:true,
  focusEntry:'ACTIVE_PROVIDER_ENTRY',
  focusReturn:'OPEN_INVOKER_THEN_CAPTURED_FOCUS_THEN_FALLBACK',
  providerSwitch:'PRESERVE_RETURN_TARGET_AND_REFLOW_ENTRY_FOCUS'
});
export const BOTTOM_DEEP_WORK_TABS=Object.freeze(['history','compare','recovery']);
export const BOTTOM_DEEP_WORK_ACTIONS=Object.freeze([
  'bottom.open','bottom.close','bottom.toggle','bottom.provider.select','bottom.tab.select'
]);

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeTab=value=>value==='domain-diagnostics'||BOTTOM_DEEP_WORK_TABS.includes(value)?value:'history';
/* closure R-02/HS-REL-1-03: render-time locale derivation (in-tree idiom, same as surfaces/releases/runtime.ts). Content is re-derived on EVERY shelf render from the document locale set by the G-20 preference bootstrap; no observer/listener is introduced (REV-1 starvation guard). Systemic no-refresh-while-open-on-locale-switch is the pre-existing shared finding SHARED-5, recorded not fixed here. */
const LOCALE=()=>(typeof document!=='undefined'&&String(document.documentElement.lang||'').toLowerCase().startsWith('en'))?'en':'ar';
const T=(ar,en)=>LOCALE()==='en'?en:ar;
const tabLabel=tab=>({history:T('السجل','History'),compare:T('المقارنة','Compare'),recovery:T('الاسترداد','Recovery'),'domain-diagnostics':T('تشخيص المجال','Domain diagnostics')})[safeTab(tab)];
const truthFlag=value=>value===true?'ON':value===false?'OFF':T('غير متاح','N/A');
const historyLabel=frame=>esc(frame?.label||T('تغيير','Change'));

function structuredPresentation(projection,{tab='history',actionCapabilities={},preferences={}}:{tab?:string;actionCapabilities?:BottomActionCapabilities;preferences?:BottomPresentationPreferences}={}){
  const currentTab=safeTab(tab),history=Array.isArray(projection.history)?projection.history:[],recovery=Array.isArray(projection.recovery)?projection.recovery:[];
  const sourceMetadata=projection.committedMetadata,sourceDetails=sourceMetadata?`<details data-bottom-source-details><summary>${T('تفاصيل المصدر','Source details')}</summary><pre dir="auto" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(JSON.stringify(sourceMetadata,null,2))}</pre></details>`:'';
  const committed=projection.committedRevision??T('غير متاح','N/A'),documentId=projection.documentId??'structured-document',working=projection.workingRevision??'?';
  if(currentTab==='history'){
    const restore=history.length>1&&actionCapabilities.historyRestoreAsNew===true
      ? `<button class="rev" data-history-restore-index="0"><strong>${T('استعادة أقدم snapshot كمسودة جديدة','Restore oldest snapshot as new draft')}</strong><div class="revid">history[0] · ${T('لا rewrite','no rewrite')}</div></button>`
      : history.length>1?`<div class="rev" data-action-unavailable="history.restoreAsNew"><strong>${T('أقدم snapshot محفوظ','Oldest snapshot preserved')}</strong><div class="revid">history[0] · ${T('الاستعادة غير مربوطة في هذا المستهلك','restore not bound in this consumer')}</div></div>`:'';
    return {tab:currentTab,summary:`${tabLabel(currentTab)} · ${documentId}`,html:`<div class="deepgrid"><div class="revlist"><div class="rev" aria-current="true"><strong>${T('المراجعة الحالية','Current committed')}</strong><div class="revid">${esc(committed)}</div></div><div class="rev"><strong>${T('المسودة المحلية','Local draft')}</strong><div class="revid">working ${esc(working)} · history ${Math.max(0,(projection.historyIndex??-1)+1)}/${projection.historyLength??history.length}</div></div>${restore}</div><div class="diff"><strong>${T('تفاصيل السجل','History details')}</strong>${sourceDetails}<p class="subtle">${history.slice(-4).reverse().map(historyLabel).join(' · ')||T('لا توجد معاملات محلية إضافية.','No additional local operations.')}</p><p class="subtle">${T('السجل مملوك لـ','History is owned by')} <bdi dir="ltr">${esc(projection.sourceOwner)}</bdi>. ${T('العرض هنا read-only؛ والاستعادة، عند توفر مسارها، تُنشئ مسودة جديدة ولا تعيد كتابة التاريخ.','This view is read-only; restore, when its path exists, creates a new draft and never rewrites history.')}</p></div></div>`};
  }
  if(currentTab==='compare')return {tab:currentTab,summary:`${tabLabel(currentTab)} · ${documentId}`,html:`<div class="diff"><strong>${T('المقارنة','Compare')}</strong><p><span class="del">${esc(committed)}</span> → <span class="add">${T('مسودة','draft')} <bdi dir="ltr">${esc(documentId)}</bdi> · working ${esc(working)}</span></p><p class="subtle">${T('مقارنة محلية صادقة بين المراجعة الملتزم بها وحالة العمل. لا تدعي سلطة revision backend، ولا تنشئ owner جديدًا للتاريخ.','A truthful local comparison between the committed review and working state. It claims no revision-backend authority and creates no new owner for history.')}</p></div>`};
  const rows=recovery.length?recovery.map(record=>{const button=actionCapabilities.recoveryRestoreAsNew===true?`<button class="btn" data-recovery-restore="${esc(record.id)}">${T('استعادة كمسودة جديدة','Restore as new draft')}</button>`:`<span class="subtle" data-action-unavailable="recovery.restoreAsNew">${T('عرض فقط في هذا المستهلك','View only in this consumer')}</span>`;return `<article class="recovery-row"><div><strong dir="auto">${esc(record.reason||'Recovery point')}</strong><small><bdi dir="ltr">${esc(record.id)}</bdi> · history ${esc(record.sourceHistoryIndex??record.historyIndex??'?')}${record.stale?' · STALE retained':''}</small></div>${button}</article>`}).join(''):'<div class="context-warning">'+T('لا توجد نقطة Recovery لهذا المستند بعد.','No Recovery point exists for this document yet.')+'</div>';
  return {tab:currentTab,summary:`${tabLabel(currentTab)} · ${documentId}`,html:`<div class="recovery-owner"><div class="context-warning"><strong>${T('Recovery معزول لـ','Recovery isolated for')} <bdi dir="ltr">${esc(documentId)}</bdi></strong><br>Autosave: ${truthFlag(preferences.autosave)} · Recovery: ${truthFlag(preferences.recoveryEnabled)}. <bdi dir="ltr">AUTOSAVE != EXPLICIT SAVE != RECOVERY</bdi>. ${T('إيقاف Autosave لا يمسح نقاط Recovery الموجودة.','Disabling Autosave does not erase existing Recovery points.')}</div><div class="recovery-list">${rows}</div></div>`};
}

function operationalPresentation(projection,{tab='history'}={}){
  const currentTab=safeTab(tab),sessions=Array.isArray(projection.sessions)?projection.sessions:[],events=Array.isArray(projection.events)?projection.events:[],runId=projection.runId??'runtime';
  if(currentTab==='history')return {tab:currentTab,summary:`${tabLabel(currentTab)} · ${runId}`,html:`<div class="deepgrid"><div class="revlist"><div class="rev" aria-current="true"><strong>Runtime evidence</strong><div class="revid">${esc(runId)} · ${events.length} event(s)</div></div>${sessions.slice(-3).map(session=>`<div class="rev"><strong>${esc(session.deviceId||session.id)}</strong><div class="revid">${esc(session.id)} · ${Array.isArray(session.lines)?session.lines.length:0} line(s)</div></div>`).join('')}</div><div class="diff"><strong>${T('أحدث الأحداث','Latest events')}</strong><p class="subtle">${events.slice(-4).map(event=>esc(event.output||event.command||event.type||event.id||'runtime event')).join(' · ')||T('لا توجد أحداث مسجلة.','No events recorded.')}</p><p class="subtle">${T('Projection للقراءة فقط من','Read-only projection from')} <bdi dir="ltr">${esc(projection.sourceOwner)}</bdi>.</p></div></div>`};
  if(currentTab==='compare')return {tab:currentTab,summary:`${tabLabel(currentTab)} · ${runId}`,html:`<div class="diff"><strong>${T('مقارنة حالة Runtime','Runtime state comparison')}</strong><p><span class="del">Recorded / lineage ${esc(projection.lineage??T('غير متاح','N/A'))}</span> → <span class="add">${projection.connected===false?'Disconnected':'Connected'} · epoch ${esc(projection.epoch??T('غير متاح','N/A'))}</span></p><p class="subtle">${T('هذه مقارنة evidence read-only؛ لا تنفذ أوامر ولا تغيّر session state.','This is a read-only evidence comparison; it executes no command and changes no session state.')}</p></div>`};
  return {tab:currentTab,summary:`${tabLabel(currentTab)} · ${runId}`,html:`<div class="recovery-owner"><div class="context-warning"><strong>${T('Recovery غير متاح لهذا provider التشغيلي.','Recovery is not available for this operational provider.')}</strong><br>${T('Recorded evidence ليس Recovery، ولا يتم عرض زر استعادة وهمي. أي استرداد حقيقي يتطلب owner/capability مستقلًا ومثبتًا.','Recorded evidence is not Recovery, and no fictitious restore button is shown. Any real restore requires a separate, pinned owner/capability.')}</div></div>`};
}


const clone=value=>structuredClone(value);
/** Shared BOTTOM geometry; its lifecycle remains owned by BottomDeepWorkOwner. */
export function bindBottomShelfResize({root=globalThis.document,preferences,onResize=()=>{}}){
  const shelf=root?.querySelector<HTMLElement>('#bottomShelf');if(!shelf||shelf.querySelector('#bottomResizer'))return null;
  const win=root.defaultView||globalThis,handle=root.createElement('div');handle.id='bottomResizer';handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','horizontal');handle.setAttribute('aria-controls','bottomShelf');
  handle.style.cssText='position:absolute;top:0;left:0;right:0;height:8px;z-index:12;cursor:ns-resize;touch-action:none;background:transparent;';shelf.prepend(handle);shelf.style.position='relative';
  let preferred=Number(preferences.values().bottomHeight)||280,drag=null,wasOpen:boolean|null=null;
  const limits=()=>{const top=root.querySelector('#centerPane')?.getBoundingClientRect().top||0;return {min:120,max:Math.max(120,Math.min(1000,win.innerHeight-top-192))};};
  const clamp=value=>{const {min,max}=limits();return Math.max(min,Math.min(max,value));};
  const requestClose=()=>{if(shelf.dataset.state!=='open')return false;const toggle=root.querySelector<HTMLButtonElement>('#bottomToggle');if(!toggle||toggle.disabled)return false;toggle.click();return shelf.dataset.state!=='open';};
  const paint=()=>{
    const open=shelf.dataset.state==='open';
    if(!open){
      if(wasOpen===false)return;
      wasOpen=false;handle.hidden=true;
      shelf.style.removeProperty('height');shelf.style.removeProperty('max-height');onResize();return;
    }
    const {min,max}=limits(),height=Math.max(min,Math.min(max,preferred)),changed=wasOpen!==true||shelf.dataset.effectiveHeight!==String(height);
    wasOpen=true;handle.hidden=false;
    handle.setAttribute('aria-label',T('تغيير ارتفاع السياق السفلي','Resize bottom context'));
    handle.setAttribute('aria-valuemin',String(min));handle.setAttribute('aria-valuemax',String(Math.round(max)));
    handle.setAttribute('aria-valuenow',String(Math.round(height)));
    handle.setAttribute('aria-valuetext',drag?.closeRequested?T('أفلت لإغلاق اللوحة السفلية','Release to close bottom pane'):String(Math.round(height))+' px');
    shelf.style.setProperty('height',height+'px','important');shelf.style.setProperty('max-height',height+'px','important');
    const content=shelf.querySelector<HTMLElement>('#bottomContent');
    if(content){content.style.maxHeight=Math.max(40,height-48)+'px';content.style.overflowY='auto';}
    shelf.dataset.preferredHeight=String(preferred);shelf.dataset.effectiveHeight=String(height);
    if(changed)onResize();
  };
  const persist=()=>preferences.set('bottomHeight',Math.round(preferred));
  handle.addEventListener('pointerdown',e=>{if(e.button!==0||drag||shelf.dataset.state!=='open')return;e.preventDefault();e.stopImmediatePropagation();drag={id:e.pointerId,y:e.clientY,height:Number(handle.getAttribute('aria-valuenow')),savedPreferred:preferred,closeRequested:false};handle.setPointerCapture(e.pointerId);});
  handle.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();e.stopPropagation();const {min}=limits(),raw=drag.height+drag.y-e.clientY;drag.closeRequested=raw<=min-32;preferred=clamp(raw);paint();});
  const finish=(e,cancelled=false)=>{if(!drag||e.pointerId!==drag.id)return;e.stopPropagation();const gesture=drag;drag=null;if(handle.hasPointerCapture?.(gesture.id))handle.releasePointerCapture(gesture.id);if(cancelled){preferred=gesture.savedPreferred;paint();return;}if(gesture.closeRequested){preferred=gesture.savedPreferred;if(!requestClose())paint();return;}if(Math.round(preferred)!==Math.round(gesture.savedPreferred))persist();paint();};
  handle.addEventListener('pointerup',e=>finish(e));handle.addEventListener('pointercancel',e=>finish(e,true));
  handle.addEventListener('lostpointercapture',e=>{if(!drag||drag.id!==e.pointerId)return;preferred=drag.savedPreferred;drag=null;paint();});
  handle.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();e.stopImmediatePropagation();const {min,max}=limits(),raw=e.key==='Home'?0:e.key==='End'?max:preferred+(e.key==='ArrowUp'?20:-20);if(e.key==='Home'||(e.key==='ArrowDown'&&preferred<=min&&raw<min)){requestClose();return;}const next=clamp(raw);if(Math.round(next)!==Math.round(preferred)){preferred=next;paint();persist();}});
  const observer=new MutationObserver(paint);observer.observe(shelf,{attributes:true,attributeFilter:['data-state']});
  const localeObserver=new MutationObserver(paint);localeObserver.observe(root.documentElement,{attributes:true,attributeFilter:['lang','dir']});
  win.addEventListener('resize',paint);paint();return {paint,dispose(){observer.disconnect();localeObserver.disconnect();win.removeEventListener('resize',paint);if(drag&&handle.hasPointerCapture?.(drag.id))handle.releasePointerCapture(drag.id);drag=null;handle.remove();}};
}
type BottomPresentationPreferences={autosave?:boolean;recoveryEnabled?:boolean};
type BottomActionCapabilities={historyRestoreAsNew?:boolean;recoveryRestoreAsNew?:boolean};
type BottomFocusTarget={id?:string;focus?:()=>void;isConnected?:boolean};
type BottomFocusBridge={
  captureCurrent:()=>BottomFocusTarget|null;
  enter:(providerId:string|null,descriptor:unknown,reason:string)=>boolean;
  restore:(target:BottomFocusTarget,reason:string)=>boolean;
  fallback:()=>BottomFocusTarget|null;
};
type BottomTransition={sequence:number;action:string;owner:string;policyRevision:string;open:boolean;activeProviderId:string|null;[key:string]:unknown};
const callable=<T extends (...args:never[])=>unknown>(value:T|undefined,fallback:T):T=>typeof value==='function'?value:fallback;

/**
 * Reusable Global presentation owner for the bottom/deep-work shell.
 * Canonical provider content is never cached here; readActiveProvider() delegates
 * to the active read-only provider on every call.
 */
export class BottomDeepWorkOwner {
  owner:typeof BOTTOM_DEEP_WORK_OWNER;
  contract:typeof BOTTOM_DEEP_WORK_CONTRACT;
  policy:Omit<typeof BOTTOM_DEEP_WORK_LIFECYCLE_POLICY,'revision'> & {revision:string};
  providers:Map<string,{provider:Parameters<typeof validateBottomDeepWorkProvider>[0];descriptor:ReturnType<typeof validateBottomDeepWorkProvider>}>;
  isOpen:boolean;
  activeProviderId:string|null;
  returnFocusInvoker:BottomFocusTarget|null;
  capturedFocusTarget:BottomFocusTarget|null;
  sequence:number;
  lastTransition:BottomTransition|null;
  activeTab:string;
  focusBridge:BottomFocusBridge;
  constructor({providers=[],focusBridge={},policy=BOTTOM_DEEP_WORK_LIFECYCLE_POLICY}:{providers?:Parameters<typeof validateBottomDeepWorkProvider>[0][];focusBridge?:Partial<BottomFocusBridge>;policy?:Omit<typeof BOTTOM_DEEP_WORK_LIFECYCLE_POLICY,'revision'> & {revision:string}}={}){
    this.owner=BOTTOM_DEEP_WORK_OWNER;
    this.contract=BOTTOM_DEEP_WORK_CONTRACT;
    this.policy=policy;
    this.providers=new Map();
    this.isOpen=false;
    this.activeProviderId=null;
    this.returnFocusInvoker=null;
    this.capturedFocusTarget=null;
    this.sequence=0;
    this.lastTransition=null;
    this.activeTab='history';
    this.focusBridge={
      captureCurrent:callable(focusBridge.captureCurrent,()=>null),
      enter:callable(focusBridge.enter,()=>false),
      restore:callable(focusBridge.restore,target=>{if(target&&typeof target.focus==='function'){target.focus();return true}return false}),
      fallback:callable(focusBridge.fallback,()=>null)
    };
    for(const provider of providers)this.registerProvider(provider);
  }
  registerProvider(provider){
    const descriptor=validateBottomDeepWorkProvider(provider);
    if(this.providers.has(descriptor.id))throw Error('DUPLICATE_BOTTOM_PROVIDER:'+descriptor.id);
    this.providers.set(descriptor.id,{provider,descriptor});
    if(this.activeProviderId===null)this.activeProviderId=descriptor.id;
    return clone(descriptor);
  }
  tabs(){const d=this.providerDescriptor();return d?.family==='operational'&&Array.isArray(d.tabs)&&d.tabs.length?d.tabs.filter(tab=>BOTTOM_DEEP_WORK_TABS.includes(tab)||tab==='domain-diagnostics'):[...BOTTOM_DEEP_WORK_TABS];}
  providerDescriptor(id=this.activeProviderId){return this.providers.get(id)?.descriptor?clone(this.providers.get(id).descriptor):null;}
  providerDescriptors(){return [...this.providers.values()].map(entry=>clone(entry.descriptor));}
  _requireProvider(id=this.activeProviderId){const entry=this.providers.get(id);if(!entry)throw Error('UNKNOWN_BOTTOM_PROVIDER:'+String(id));return entry;}
  _record(action,extra={}){this.lastTransition={sequence:++this.sequence,action,owner:this.owner,policyRevision:this.policy.revision,open:this.isOpen,activeProviderId:this.activeProviderId,...clone(extra)};return clone(this.lastTransition);}
  _enterActive(reason){const entry=this._requireProvider();const entered=this.focusBridge.enter(this.activeProviderId,clone(entry.descriptor),reason)===true;return {entered,providerId:this.activeProviderId};}
  open(providerId=this.activeProviderId,{invoker=null,reason='explicit'}={}){
    const targetId=providerId??this.activeProviderId;
    this._requireProvider(targetId);
    if(!this.isOpen){
      this.returnFocusInvoker=invoker||null;
      this.capturedFocusTarget=this.focusBridge.captureCurrent()||null;
    }
    this.isOpen=true;this.activeProviderId=targetId;
    const focus=this._enterActive(reason);
    this._record('bottom.open',{reason,focusEntered:focus.entered});
    return this.snapshot();
  }
  _restoreFocus(reason){
    const attempts=[];
    const attempt=(kind,target)=>{
      if(!target){attempts.push({kind,available:false,attempted:false,succeeded:false});return false}
      try{
        const succeeded=this.focusBridge.restore(target,reason)===true;
        attempts.push({kind,available:true,attempted:true,succeeded});
        return succeeded;
      }catch(error){
        attempts.push({kind,available:true,attempted:true,succeeded:false,error:String(error?.message||error)});
        return false;
      }
    };
    if(attempt('invoker',this.returnFocusInvoker))return {restored:true,returnKind:'invoker',attempts};
    if(attempt('captured',this.capturedFocusTarget))return {restored:true,returnKind:'captured',attempts};
    let fallback=null,fallbackResolveError=null;
    try{fallback=this.focusBridge.fallback()||null}catch(error){fallbackResolveError=String(error?.message||error)}
    if(fallbackResolveError){
      attempts.push({kind:'fallback',available:false,attempted:false,succeeded:false,error:fallbackResolveError});
      return {restored:false,returnKind:'none',attempts};
    }
    if(attempt('fallback',fallback))return {restored:true,returnKind:'fallback',attempts};
    return {restored:false,returnKind:'none',attempts};
  }
  close({reason='explicit',restoreFocus=true}={}){
    if(!this.isOpen){
      this._record('bottom.close.noop',{reason,restored:false,returnKind:'none',focusReturn:{requested:restoreFocus,restored:false,returnKind:'none',attempts:[]}});
      return this.snapshot();
    }
    this.isOpen=false;
    const focusReturn=restoreFocus?this._restoreFocus(reason):{restored:false,returnKind:'none',attempts:[]};
    this.returnFocusInvoker=null;
    this.capturedFocusTarget=null;
    if(!this.policy.preserveActiveProviderOnClose)this.activeProviderId=null;
    this._record('bottom.close',{reason,restored:focusReturn.restored,returnKind:focusReturn.returnKind,focusReturn:{requested:restoreFocus,...focusReturn}});
    return this.snapshot();
  }
  switchProvider(providerId,{reason='provider-select'}={}){
    this._requireProvider(providerId);this.activeProviderId=providerId;
    const entered=this.isOpen?this._enterActive(reason).entered:false;
    this._record('bottom.provider.select',{reason,focusEntered:entered});
    return this.snapshot();
  }
  toggle(providerId=this.activeProviderId,{invoker=null,reason='toggle'}={}){
    if(this.isOpen){if(providerId&&providerId!==this.activeProviderId)return this.switchProvider(providerId,{reason});return this.close({reason,restoreFocus:true})}
    return this.open(providerId,{invoker,reason});
  }
  selectTab(tab,{reason='tab-select'}={}){this.activeTab=this.tabs().includes(tab)?tab:this.tabs()[0];this._record('bottom.tab.select',{reason,tab:this.activeTab});return this.snapshot();}
  executeAction(action:string,payload:{providerId?:string;tab?:string;reason?:string;invoker?:BottomFocusTarget|null;restoreFocus?:boolean}={}){
    if(!BOTTOM_DEEP_WORK_ACTIONS.includes(action))throw Error('BOTTOM_ACTION_OUT_OF_SCOPE:'+action);
    if(action==='bottom.open')return this.open(payload.providerId??this.activeProviderId,payload);
    if(action==='bottom.close')return this.close(payload);
    if(action==='bottom.toggle')return this.toggle(payload.providerId??this.activeProviderId,payload);
    if(action==='bottom.tab.select')return this.selectTab(payload.tab,payload);
    return this.switchProvider(payload.providerId,payload);
  }
  presentationModel({tab=this.activeTab,actionCapabilities={},preferences={}}={}){
    const tabs=this.tabs(),currentTab=tabs.includes(tab)?tab:tabs[0],snapshot=this.snapshot();
    if(!snapshot.providerCount)return {owner:this.owner,tab:currentTab,status:'UNAVAILABLE',code:'BOTTOM_PROVIDER_UNAVAILABLE',summary:'Deep work unavailable',html:'<div class="context-warning" role="status" data-bottom-unavailable>No compatible bottom/deep-work provider is registered for this surface.</div>',sourceOwner:null,readOnly:true,ownsCanonicalContent:false};
    const projection=this.readActiveProvider();
    const supplied=projection.tabContent?.[currentTab];
    const view=supplied?{tab:currentTab,summary:String(supplied.summary||tabLabel(currentTab)),html:String(supplied.html||'')}:projection.family==='structured'?structuredPresentation(projection,{tab:currentTab,actionCapabilities,preferences}):operationalPresentation(projection,{tab:currentTab});
    return {owner:this.owner,providerId:projection.providerId,sourceOwner:projection.sourceOwner,readOnly:true,ownsCanonicalContent:false,...view};
  }
  renderPresentation({root=globalThis.document,tab=this.activeTab,actionCapabilities={},preferences={},presentationOwner=BOTTOM_DEEP_WORK_OWNER}={}){
    if(!root)return false;const shelf=root.querySelector<HTMLElement>('#bottomShelf'),content=root.querySelector<HTMLElement>('#bottomContent'),toggle=root.querySelector<HTMLButtonElement>('#bottomToggle'),summary=root.querySelector<HTMLElement>('#bottomSummary'),snapshot=this.snapshot();
    if(!shelf||!content)return false;const presentation=snapshot.presentation,model=snapshot.providerCount&&!snapshot.open?{owner:this.owner,providerId:this.activeProviderId,sourceOwner:this.providerDescriptor()?.sourceOwner,readOnly:true,ownsCanonicalContent:false,tab:this.tabs().includes(tab)?tab:this.tabs()[0],summary:T('مغلق','Closed'),html:''}:this.presentationModel({tab,actionCapabilities,preferences});
    shelf.dataset.state=snapshot.open?'open':'closed';shelf.dataset.bottomOwner=snapshot.owner;shelf.dataset.bottomPresentationOwner=presentationOwner;shelf.dataset.bottomProviderOwner=model.sourceOwner||'';shelf.dataset.bottomPresentationSource='ACCEPTED_LIBRARY_DONOR_EXTRACTED';
    shelf.dataset.bottomAvailability=snapshot.availability.status;
    if(toggle){toggle.setAttribute('aria-expanded',String(snapshot.open));toggle.disabled=!snapshot.providerCount;toggle.setAttribute('aria-disabled',String(!snapshot.providerCount));}
    content.hidden=presentation.hidden;content.inert=presentation.inert;content.setAttribute('aria-hidden',presentation.ariaHidden);
    const tabs=this.tabs(),tabHost=root.querySelector<HTMLElement>('.bottomtabs');if(tabHost&&snapshot.providerCount){tabHost.hidden=false;tabHost.inert=false;tabHost.removeAttribute('aria-hidden');}
    root.querySelectorAll<HTMLElement>('.bottomtabs [data-action=bottom-tab]')?.forEach((button,index)=>{button.hidden=!tabs[index];button.inert=!tabs[index];if(tabs[index]){button.dataset.value=tabs[index];button.textContent=tabLabel(tabs[index]);}const on=button.dataset.value===model.tab;button.classList.toggle('active',on);button.setAttribute('aria-selected',String(on));button.tabIndex=on?0:-1;});
    if(!snapshot.providerCount){content.innerHTML='';if(summary)summary.textContent=model.summary;return {snapshot,model};}
    if(!snapshot.open){content.innerHTML='';if(summary)summary.textContent=T('مغلق','Closed');return {snapshot,model};}
    content.innerHTML=model.html;if(summary)summary.textContent=model.summary;return {snapshot,model};
  }
  presentationState(){return clone(this.isOpen?this.policy.open:this.policy.closed);}
  readActiveProvider(){const entry=this._requireProvider();return readBottomDeepWorkProvider(entry.provider);}
  snapshot(){
    const presentation=this.presentationState();
    return {
      owner:this.owner,contract:this.contract,policyRevision:this.policy.revision,
      open:this.isOpen,activeProviderId:this.activeProviderId,
      activeProvider:this.providerDescriptor(),providerCount:this.providers.size,
      availability:this.providers.size?{status:'AVAILABLE',code:'BOTTOM_PROVIDER_AVAILABLE',enabled:true}:{status:'UNAVAILABLE',code:'BOTTOM_PROVIDER_UNAVAILABLE',enabled:false},
      presentation,tabs:this.tabs(),activeTab:this.activeTab,lastTransition:this.lastTransition?clone(this.lastTransition):null,
      actions:[...BOTTOM_DEEP_WORK_ACTIONS]
    };
  }
}
