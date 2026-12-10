import {domainWorkingStateHasUncommittedChanges,domainWorkingStateNeedsPreservation,flushDomainWorkingState} from '../../../adapters/persistence/domain-state-client.js';
import {DEFAULT_SHELL_DESTINATION_REGISTRY,ShellDestinationRegistry} from './destination-registry.js';
import type {ShellProductSurface} from './destination-registry.js';
export type {ShellProductSurface,ShellDestinationDescriptor} from './destination-registry.js';

const escapeHTML=(value:string)=>String(value??'').replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'} as Record<string,string>)[char]);
export type ShellSurface=ShellProductSurface|'golden';
export const GLOBAL_SHELL_OWNER='GlobalShellNavigationOwner';
// Context selectors are owned by the current destination/document, not by the
// global navigation bar. Never carry them into a *different* destination.
// Retain unknown/general URL parameters (e.g. locale), and retain context when
// linking to the same surface. The Notes utility route is always exited.
const DESTINATION_BOUND_QUERY_KEYS=Object.freeze([
  'restoreReference','referenceOrigin','sourceDocumentId','scenarioStateId','labStateId','enterpriseStateId','contextObjectId','sourceNoteId','sourceBlockId',
  'detachedNoteId','detachedContextToken','detachedKu','detachedBlockId',
  'detachedBindingRoute','detachedContextLens','detachedSelection',
  'detachedTerminalPresentationId','terminal','terminalSessionId',
  'terminalProviderId','terminalExe','terminalArg','terminalCwd','terminalLabel',
  'analysis','runId','deviceId','nodeTerminal','view'
]);

const SCROLL_TARGETS=Object.freeze([
  Object.freeze({key:'center-document',selector:'#centerPane .docscroll'}),
  Object.freeze({key:'center-pane',selector:'#centerPane'}),
  Object.freeze({key:'left-pane',selector:'#leftPane .pbody'}),
  Object.freeze({key:'right-pane',selector:'#rightPane .pbody'}),
  Object.freeze({key:'bottom-content',selector:'#bottomContent'}),
  Object.freeze({key:'foundation-stage',selector:'#foundationStage'})
]);

export function resolveGlobalShellRoute(search:string|URLSearchParams,destinationRegistry:ShellDestinationRegistry=DEFAULT_SHELL_DESTINATION_REGISTRY){
  const params=typeof search==='string'?new URLSearchParams(search):search;
  const raw=params.get('surface'),requested=raw===null?destinationRegistry.defaultId:raw;
  if(raw===null)return {requested,surface:destinationRegistry.defaultId,kind:'product' as const,fallback:false};
  if(destinationRegistry.has(raw))return {requested,surface:raw,kind:'product' as const,fallback:false};
  if(raw==='golden')return {requested,surface:'golden' as const,kind:'harness' as const,fallback:false};
  return {requested,surface:'shell' as const,kind:'product' as const,fallback:true,unavailable:true};
}

export function canonicalizeGlobalShellRoute(search:string|URLSearchParams,href:string=location.href,destinationRegistry:ShellDestinationRegistry=DEFAULT_SHELL_DESTINATION_REGISTRY){
  const route=resolveGlobalShellRoute(search,destinationRegistry);
  if(route.kind!=='product'||!route.fallback||('unavailable' in route&&route.unavailable))return {route,required:false,href};
  const url=new URL(href);url.searchParams.set('surface',route.surface);url.hash='';
  return {route,required:true,href:url.toString()};
}

export function isProductDestination(value:string,destinationRegistry:ShellDestinationRegistry=DEFAULT_SHELL_DESTINATION_REGISTRY):value is ShellProductSurface{return destinationRegistry.has(value)}

export interface ShellSemanticContextProvider {
  surface: ShellProductSurface;
  capture: () => Record<string, any> | undefined;
  restore: (context: Record<string, any>) => Promise<boolean | void> | boolean | void;
}

interface ShellBookmark{
  schemaVersion:1;
  owner:string;
  surface:ShellProductSurface;
  href:string;
  capturedAt:string;
  windowScroll:{x:number;y:number};
  scroll:Array<{key:string;top:number;left:number}>;
  focus:null|{id?:string;blockId?:string;objectId?:string;commandId?:string;destination?:string;history?:string};
  surfaceContext?:Record<string, any>;
}

interface NoteTransactionDirtySource{
  descriptor:()=>{notes?:Array<string>};
  transactionDescriptor:(noteId:string)=>{dirty?:boolean};
}

export type ShellNavigateHandler = (destination: ShellProductSurface, options?: any) => Promise<any> | any;

interface ShellOptions{
  surface:ShellProductSurface;
  workspace:any;
  api:any;
  preferences:any;
  noteRuntime?:NoteTransactionDirtySource|null;
  destinationRegistry?:ShellDestinationRegistry;
  onNavigate?:ShellNavigateHandler;
}

export class GlobalShellNavigationOwner{
  owner=GLOBAL_SHELL_OWNER;
  surface:ShellProductSurface;
  workspace:any;
  api:any;
  preferences:any;
  noteRuntime:NoteTransactionDirtySource|null;
  destinationRegistry:ShellDestinationRegistry;
  host:HTMLElement;
  observer:MutationObserver|null=null;
  storage:Storage|null=null;
  lastDirection='';
  lastLanguage='';
  onNavigate:ShellNavigateHandler|null=null;
  currentCommittedURL='';
  private mountedContextURL='';
  pendingHistoryDestination:{surface:ShellProductSurface;url:string;historyKey?:string}|null=null;
  private contextProviders = new Map<string, ShellSemanticContextProvider>();
  private navigationGeneration=0;
  activeDeparture=null;
  retireDeparture(){const previous=this.activeDeparture;if(!previous)return;this.activeDeparture=null;this.workspace?.retireUnsavedDecision?.(previous);}
  private browserNavigation: any=null;
  private browserNavigationHandler:((event:any)=>void)|null=null;
  private lastCommittedHistoryIndex:number|null=null;
  private rollingBackHistory=false;

  registerContextProvider(provider: ShellSemanticContextProvider){
    this.contextProviders.set(provider.surface, provider);
  }

  unregisterContextProvider(surface: string){
    this.contextProviders.delete(surface);
  }

  private clickHandler:(event:MouseEvent)=>void;
  private keyHandler:(event:KeyboardEvent)=>void;
  private pagehideHandler:()=>void;
  private beforeUnloadHandler:(event:BeforeUnloadEvent)=>void;
  private popstateHandler:(event:PopStateEvent)=>void;

  constructor(options:ShellOptions){
    this.destinationRegistry=options.destinationRegistry||DEFAULT_SHELL_DESTINATION_REGISTRY;
    if(!isProductDestination(options.surface,this.destinationRegistry))throw Error('GLOBAL_SHELL_REAL_PRODUCT_SURFACE_REQUIRED');
    this.currentCommittedURL=location.href;this.mountedContextURL=location.href;this.surface=options.surface;this.workspace=options.workspace;this.api=options.api;this.preferences=options.preferences;this.noteRuntime=options.noteRuntime??null;
    this.onNavigate=options.onNavigate||null;
    const legacy=document.querySelector<HTMLElement>('.foundation-shell');
    if(!legacy)throw Error('GLOBAL_SHELL_HOST_MISSING');
    this.host=legacy;
    try{this.storage=sessionStorage}catch{this.storage=null}
    this.clickHandler=event=>this.onClick(event);
    this.keyHandler=event=>this.onKeydown(event);
    this.pagehideHandler=()=>{try{this.captureCurrentContext('pagehide');}catch(error){console.error('Shell context capture failed on pagehide',error);}finally{void flushDomainWorkingState();void this.preferences?.flush?.();}};
    this.beforeUnloadHandler=event=>{if(!this.departureRisk())return;event.preventDefault();event.returnValue='';};
    this.popstateHandler=event=>this.onPopState(event);
    // When available, the native Navigation API can cancel a same-document
    // traversal BEFORE popstate. No URL rewrite or history-stack truncation.
    this.browserNavigation=(window as any).navigation??null;
    this.lastCommittedHistoryIndex=typeof this.browserNavigation?.currentEntry?.index==='number'?this.browserNavigation.currentEntry.index:null;
    this.browserNavigationHandler=(event:any)=>{
      if(event.navigationType!=='traverse'||!event.cancelable||!this.departureRisk())return;
      let destination:URL;
      try{destination=new URL(event.destination.url)}catch{return}
      const target=(destination.searchParams.get('surface')||this.destinationRegistry.defaultId) as ShellProductSurface;
      if(!isProductDestination(target,this.destinationRegistry)||(target===this.surface&&this.isMountedRouteContext(destination.href)))return;
      event.preventDefault(); // Existing forward and back entries remain byte-for-byte unchanged.
      this.pendingHistoryDestination={surface:target,url:destination.href,historyKey:event.destination.key};
      this.blockDirtyDeparture(target,null);
    };
    this.browserNavigation?.addEventListener?.('navigate',this.browserNavigationHandler);
    this.adoptHost();
    this.render();
    this.host.addEventListener('click',this.clickHandler);
    this.host.addEventListener('keydown',this.keyHandler);
    window.addEventListener('pagehide',this.pagehideHandler);
    window.addEventListener('beforeunload',this.beforeUnloadHandler);
    window.addEventListener('popstate',this.popstateHandler);
    this.observer=new MutationObserver(()=>this.syncLocaleDirection());
    this.observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang','dir']});
    this.restoreOnArrival();
  }

  adoptHost(){
    this.host.dataset.owner=GLOBAL_SHELL_OWNER;
    this.host.dataset.presentation='global-shell-navigation';
    this.host.setAttribute('aria-label',this.language()==='ar'?'التنقل العام في CEP':'CEP global navigation');
    document.body.dataset.globalShellOwner=GLOBAL_SHELL_OWNER;
    document.body.dataset.globalShellSurface=this.surface;
  }

  language(){return document.documentElement.lang==='en'?'en':'ar'}
  direction(){return document.documentElement.dir==='ltr'?'ltr':'rtl'}
  destinations(){return this.destinationRegistry.list()}
  globalAreas(){return this.destinationRegistry.globalAreas()}
  destination(id:ShellProductSurface){const destination=this.destinationRegistry.get(id);if(!destination)throw Error('GLOBAL_SHELL_DESTINATION_NOT_REGISTERED:'+id);return destination}
  activeArea(){return this.destination(this.surface).area}
  label(id:ShellProductSurface){const item=this.destination(id);return item.labels[this.language()]}
  description(id:ShellProductSurface){const item=this.destination(id);return item.description[this.language()]}
  areaBookmarkKey(area:string){return `cep:shell:area-last:${area}`}
  rememberAreaDestination(destination:ShellProductSurface){
    if(destination==='shell')return false;
    const item=this.destinationRegistry.get(destination);if(!item)return false;
    try{this.storage?.setItem(this.areaBookmarkKey(item.area),destination);return true}catch{return false}
  }
  areaDestination(area:string){
    const descriptor=this.globalAreas().find(item=>item.id===area);
    if(!descriptor)throw Error('GLOBAL_SHELL_AREA_NOT_REGISTERED:'+area);
    if(this.surface!=='shell'&&this.activeArea()===area)return this.surface;
    let remembered='';try{remembered=this.storage?.getItem(this.areaBookmarkKey(area))||''}catch{}
    if(remembered&&this.destinationRegistry.has(remembered)&&this.destinationRegistry.area(remembered)===area&&remembered!=='shell')return remembered;
    return descriptor.defaultSurfaceId;
  }

  render(){
    const lang=this.language(),dir=this.direction(),area=this.activeArea(),utility=this.surface==='shell'?this.workspace.utilityProjection:null,active=utility||this.destination(this.surface);
    this.lastLanguage=lang;this.lastDirection=dir;
    this.rememberAreaDestination(this.surface);
    const destinations=this.destinations(),globalAreas=this.globalAreas();
    const destinationLinks=globalAreas.map(item=>{
      const target=this.areaDestination(item.id),current=!utility&&item.id===area;
      return `<a class="global-shell-destination" href="${escapeHTML(this.destinationURL(target))}" data-shell-area="${item.id}" data-shell-destination="${target}" ${current?'aria-current="true"':''}><span class="global-shell-destination-label">${escapeHTML(item.labels[lang])}</span></a>`;
    }).join('');
    const areaLinks=(utility?[]:destinations.filter(item=>item.area===area&&item.id!=='shell')).map(item=>`<a class="global-shell-context-link" href="${escapeHTML(this.destinationURL(item.id))}" data-shell-destination="${item.id}" ${item.id===this.surface?'aria-current="page"':''}>${escapeHTML(item.labels[lang])}</a>`).join('');
    const copy=lang==='ar'?{
      product:'مساحة CEP الشخصية',context:'المساحة الحالية',command:'بحث أو أمر',settings:'الإعدادات',back:'رجوع',forward:'تقدّم',local:'محلي · مالك واحد'
    }:{product:'Personal CEP workspace',context:'Current area',command:'Search or command',settings:'Settings',back:'Back',forward:'Forward',local:'Local · single owner'};
    const brandTarget=this.areaDestination('W01');
    this.host.setAttribute('aria-label',lang==='ar'?'التنقل العام في CEP':'CEP global navigation');
    // Locale refresh replaces controls; retain the canonical scale-consumer trait immediately.
    this.host.innerHTML=`<div class="global-shell-primary" data-shell-region="primary"><a class="global-shell-brand" href="${escapeHTML(this.destinationURL(brandTarget))}" data-shell-destination="${brandTarget}" aria-label="CEP · ${escapeHTML(copy.product)}"><span class="global-shell-brandmark" aria-hidden="true">C</span><span class="global-shell-brandcopy"><strong>CEP</strong><small>${escapeHTML(copy.product)}</small></span></a><nav class="global-shell-destinations" tabindex="-1" aria-label="${lang==='ar'?'وجهات CEP':'CEP destinations'}" data-shell-destination-count="${globalAreas.length}" data-shell-route-count="${destinations.length}" data-shell-destination-count-frozen="false">${destinationLinks}</nav><div class="global-shell-tools" aria-label="${lang==='ar'?'أدوات عامة':'Global tools'}"><button data-cep-ui-control class="btn global-shell-tool" type="button" data-foundation-command="foundation.palette" aria-label="${escapeHTML(copy.command)}"><span aria-hidden="true">⌘</span><span>${escapeHTML(copy.command)}</span><bdi class="global-shell-shortcut" dir="ltr">Ctrl K</bdi></button><button data-cep-ui-control class="btn global-shell-tool global-shell-settings" type="button" data-foundation-command="foundation.settings" aria-label="${escapeHTML(copy.settings)}"><span aria-hidden="true">⚙</span><span>${escapeHTML(copy.settings)}</span></button></div></div><div class="global-shell-contextbar" data-shell-region="context"><nav class="global-shell-area-nav" aria-label="${lang==='ar'?`تنقل ${area}`:`${area} navigation`}">${areaLinks}</nav><div class="global-shell-history" aria-label="${lang==='ar'?'سجل التنقل':'Navigation history'}"><button data-cep-ui-control class="btn" type="button" data-shell-history="back" aria-label="${escapeHTML(copy.back)}" title="${escapeHTML(copy.back)}"><span aria-hidden="true">${dir==='rtl'?'→':'←'}</span></button><button data-cep-ui-control class="btn" type="button" data-shell-history="forward" aria-label="${escapeHTML(copy.forward)}" title="${escapeHTML(copy.forward)}"><span aria-hidden="true">${dir==='rtl'?'←':'→'}</span></button></div></div>`;
  }

  syncLocaleDirection(){
    const lang=this.language(),dir=this.direction();
    if(lang===this.lastLanguage&&dir===this.lastDirection)return;
    const active=document.activeElement as HTMLElement|null;
    const shellFocus=active&&this.host.contains(active)?this.focusIdentity(active):null;
    this.render();
    if(shellFocus)queueMicrotask(()=>this.restoreFocusIdentity(shellFocus,{shellFallback:true}));
  }

  destinationURL(destination:ShellProductSurface){
    const url=new URL(location.href);
    if(destination!==this.surface){
      for(const key of DESTINATION_BOUND_QUERY_KEYS)url.searchParams.delete(key);
      try{const last=JSON.parse(this.storage?.getItem(this.bookmarkKey(destination))||'null');if(last?.owner===GLOBAL_SHELL_OWNER&&last.surface===destination){const saved=new URL(last.href);if(saved.origin===url.origin&&saved.pathname===url.pathname){for(const key of DESTINATION_BOUND_QUERY_KEYS){const value=saved.searchParams.get(key);if(value!==null&&!key.startsWith('detached')&&!key.startsWith('terminal')&&!['restoreReference','referenceOrigin','sourceNoteId','sourceBlockId','nodeTerminal'].includes(key))url.searchParams.set(key,value);}}}}catch{}
    }
    url.searchParams.set('surface',destination);url.searchParams.delete('utility');if(destination!==this.surface)url.hash='';return url.toString();
  }

  focusDestinationHeading(){
    const heading=document.querySelector<HTMLElement>('#foundationStage h1, #foundationStage h2, #domainStage h1, #domainStage h2, #centerPane h1, #centerPane h2');
    if(heading){if(!heading.hasAttribute('tabindex'))heading.setAttribute('tabindex','-1');heading.focus({preventScroll:true});return {ok:true,status:'DESTINATION_HEADING_FOCUSED',surface:this.surface};}
    const fallback=this.currentDestinationControl()||this.host.querySelector<HTMLElement>('.global-shell-destinations');fallback?.focus?.({preventScroll:true});
    return {ok:!!fallback,status:fallback?'SHELL_DESTINATION_FOCUSED':'DESTINATION_HEADING_NOT_FOUND',surface:this.surface};
  }

  departureRisk(){return typeof this.api?.departureReady==='function'?!this.api.departureReady():this.isDirty();}

  isDirty(){
    if(this.preferences?.hasUnsafeMaterialIntent?.())return true;
    if(domainWorkingStateHasUncommittedChanges()||domainWorkingStateNeedsPreservation())return true;
    const editor=this.api?.state?.editor;
    if(typeof this.api?.hasWorkingChanges==='function'){if(this.api.hasWorkingChanges())return true;}else if(editor?.dirty===true)return true;
    // Presentation labels are not authoritative dirty state.
    if(this.noteRuntime){
      let ids:Array<string>=[];
      try{ids=this.noteRuntime.descriptor()?.notes||[]}catch{ids=[]}
      for(const id of ids)try{if(this.noteRuntime.transactionDescriptor(id)?.dirty===true)return true}catch{}
    }
    return false;
  }

  blockDirtyDeparture(destination:ShellProductSurface|null,invoker:Element|null,destinationHref?:string,afterPreservation?:()=>void){
    if(!this.api?.resolveUnsavedDeparture){this.workspace?.status?.('WORKING_PRESERVATION_UNAVAILABLE','error');return false;}
    const pending=this.pendingHistoryDestination?{...this.pendingHistoryDestination}:null;
    const key=JSON.stringify([destination,destinationHref||null,pending,afterPreservation?invoker?.getAttribute?.('data-shell-history')||'callback':null]);
    if(this.activeDeparture?.key===key)return false;
    this.retireDeparture();this.pendingHistoryDestination=null;
    const intent={key};this.activeDeparture=intent;++this.navigationGeneration;
    const isIntentCurrent=()=>this.activeDeparture===intent;
    const failed=(error:unknown)=>{if(isIntentCurrent())this.showNavigationFailure(error);};
    const leave=async(isCurrent=()=>true)=>{
      // The shared departure owner already saved/discarded the admitted working generation. Do not flush it again.
      const current=()=>isCurrent()&&isIntentCurrent();
      if(!current())return {ok:false,status:'DEPARTURE_SUPERSEDED'};
      if(this.departureRisk())return {ok:false,status:'NEWER_CHANGES_RETAINED'};
      if(await this.preserveNavigationPreferences()===false)return {ok:false,status:'PREFERENCE_PRESERVATION_REQUIRED'};
      if(!current())return {ok:false,status:'DEPARTURE_SUPERSEDED'};
      if(this.departureRisk())return {ok:false,status:'NEWER_CHANGES_RETAINED'};
      if(afterPreservation){afterPreservation();return {ok:false,dispatched:true,pendingArrival:true,status:'DOCUMENT_NAVIGATION_DISPATCHED__AWAITING_NEW_DOCUMENT'};}
      if(pending?.historyKey&&this.browserNavigation?.traverseTo){
        const traversal=this.browserNavigation.traverseTo(pending.historyKey);
        if(traversal?.finished)void traversal.finished.catch(failed);
        return {ok:false,dispatched:true,pendingArrival:true,status:'DOCUMENT_NAVIGATION_DISPATCHED__AWAITING_NEW_DOCUMENT'};
      }else if(pending)return this.dispatchDocumentNavigation(pending.surface,'preserved-history',{destinationHref:pending.url,departureGuard:current,departureIntent:intent});
      else if(destination){
        let bookmark;try{bookmark=this.captureCurrentContext('preserved-departure');}catch(error){console.warn('Optional departure bookmark unavailable',error);}
        return this.dispatchDocumentNavigation(destination,destinationHref?'preserved-object':'navigate',{bookmark,...(destinationHref?{destinationHref}:{}),departureGuard:current,departureIntent:intent});
      }
      return {ok:false,status:'DEPARTURE_DESTINATION_MISSING'};
    };
    const finish=async(result)=>{if(result?.completion)result=await result.completion;if(isIntentCurrent()&&!result?.dispatched)this.activeDeparture=null;return result;};
    try{void Promise.resolve(this.api.resolveUnsavedDeparture(leave,{isCurrent:isIntentCurrent,intent})).then(finish).catch(error=>{failed(error);if(isIntentCurrent())this.activeDeparture=null;});}catch(error){failed(error);if(isIntentCurrent())this.activeDeparture=null;}
    return false;
  }

  // Current CEP uses FULL_DOCUMENT_NAVIGATION. Never mutate the mounted shell
  // or push a second history entry while a destination is still loading.
  private isMountedRouteContext(href:string){
    const mounted=new URL(this.mountedContextURL),target=new URL(href);
    // A surface can host distinct document/utility consumers. Presentation-only
    // query changes and same-context history must not count as leaving a draft.
    const contextKeys=['utility',...DESTINATION_BOUND_QUERY_KEYS];
    return mounted.origin===target.origin&&mounted.pathname===target.pathname&&contextKeys.every(key=>(mounted.searchParams.get(key)||'')===(target.searchParams.get(key)||''));
  }

  onPopState(_event:PopStateEvent){
    const attemptedURL=location.href,url=new URL(attemptedURL);
    const targetSurface=(url.searchParams.get('surface')||this.destinationRegistry.defaultId) as ShellProductSurface;
    if(!isProductDestination(targetSurface,this.destinationRegistry))return;
    const index=typeof this.browserNavigation?.currentEntry?.index==='number'?this.browserNavigation.currentEntry.index:null;
    if(targetSurface===this.surface&&this.isMountedRouteContext(attemptedURL)){
      this.currentCommittedURL=attemptedURL;
      if(index!==null)this.lastCommittedHistoryIndex=index;
      this.rollingBackHistory=false;this.restoreOnArrival();return;
    }
    if(this.departureRisk()){
      this.pendingHistoryDestination={surface:targetSurface,url:attemptedURL};
      // Fallback for history traversal without an interceptable Navigation event:
      // navigate back to the committed index, NEVER rewrite the traversed entry.
      if(!this.rollingBackHistory&&index!==null&&this.lastCommittedHistoryIndex!==null&&index!==this.lastCommittedHistoryIndex){
        this.rollingBackHistory=true;
        history.go(this.lastCommittedHistoryIndex-index);
      }
      this.blockDirtyDeparture(targetSurface,null);return;
    }
    if(index!==null)this.lastCommittedHistoryIndex=index;
    this.dispatchDocumentNavigation(targetSurface,'popstate',{destinationHref:attemptedURL});
  }

  // A navigation dispatch is not an accepted/committed surface transition.
  // No pushState, optimistic render, or false success before the destination loads.
  navigate(destination:ShellProductSurface,invoker:Element|null=null){
    if(!isProductDestination(destination,this.destinationRegistry))throw Error('GLOBAL_SHELL_DESTINATION_NOT_PRODUCT');
    if(destination===this.surface){(invoker as HTMLElement|null)?.focus?.();return {ok:true,status:'ALREADY_ACTIVE',surface:this.surface};}
    this.pendingHistoryDestination=null;
    if(this.isDirty()){this.blockDirtyDeparture(destination,invoker);return {ok:false,status:'DIRTY_DEPARTURE_BLOCKED',surface:this.surface,destination};}
    this.rememberAreaDestination(this.surface);
    let bookmark:ShellBookmark;
    try{bookmark=this.captureCurrentContext('navigate');}catch(error){console.warn('Optional shell bookmark unavailable',error);}
    const arrival={schemaVersion:1,owner:GLOBAL_SHELL_OWNER,from:this.surface,to:destination,bookmarkKey:this.bookmarkKey(this.surface),capturedAt:bookmark?.capturedAt||new Date().toISOString()};
    try{this.storage?.setItem('cep:shell:arrival',JSON.stringify(arrival))}catch{}
    return this.dispatchDocumentNavigation(destination,'navigate',{bookmark});
  }

  /** A Today handoff may target a specific existing structured document. The Shell
   * owns departure and the target's own read provider remains responsible for loading. */
  navigateToObject(destination:ShellProductSurface,context:{sourceDocumentId?:string},invoker:Element|null=null){
    if(!['library','learn'].includes(destination)||!isProductDestination(destination,this.destinationRegistry))
      return {ok:false,status:'OBJECT_DESTINATION_NOT_ADMITTED',surface:this.surface,destination};
    const id=context?.sourceDocumentId;
    if(typeof id!=='string'||!id.trim()||id.length>512||/[\u0000-\u001f]/.test(id))
      return {ok:false,status:'OBJECT_IDENTITY_INVALID',surface:this.surface,destination};
    this.pendingHistoryDestination=null;
    const target=new URL(this.destinationURL(destination));for(const key of DESTINATION_BOUND_QUERY_KEYS)target.searchParams.delete(key);target.searchParams.set('sourceDocumentId',id);
    if(destination===this.surface&&this.api?.state?.route?.activeKu===id)return {ok:true,status:'ALREADY_ACTIVE',surface:this.surface,destination};
    if(this.isDirty()){this.blockDirtyDeparture(destination,invoker,target.href);return {ok:false,status:'DIRTY_DEPARTURE_BLOCKED',surface:this.surface,destination};}
    this.rememberAreaDestination(this.surface);
    let bookmark;try{bookmark=this.captureCurrentContext('navigate-object');}catch(error){console.warn('Optional shell bookmark unavailable',error);}
    const arrival={schemaVersion:1,owner:GLOBAL_SHELL_OWNER,from:this.surface,to:destination,bookmarkKey:this.bookmarkKey(this.surface),capturedAt:bookmark?.capturedAt||new Date().toISOString()};
    try{this.storage?.setItem('cep:shell:arrival',JSON.stringify(arrival))}catch{}
    return this.dispatchDocumentNavigation(destination,'navigate-object',{bookmark,destinationHref:target.href});
  }

  navigateWithPreservedRecovery(destination:ShellProductSurface,recoveryReceipt:any,invoker:Element|null=null){
    if(!isProductDestination(destination,this.destinationRegistry))throw Error('GLOBAL_SHELL_DESTINATION_NOT_PRODUCT');
    if(!recoveryReceipt||recoveryReceipt.preserved!==true||!String(recoveryReceipt.owner||''))return {ok:false,status:'PRESERVE_RECOVERY_RECEIPT_REQUIRED',surface:this.surface,destination};
    if(destination===this.surface)return {ok:true,status:'ALREADY_ACTIVE',surface:this.surface};
    // A generic recovery owner/receipt cannot admit unrelated dirty owners.
    if(this.isDirty()){this.blockDirtyDeparture(destination,invoker);return {ok:false,status:'DIRTY_DEPARTURE_BLOCKED',surface:this.surface,destination};}
    this.rememberAreaDestination(this.surface);
    let bookmark:ShellBookmark;
    try{bookmark=this.captureCurrentContext('navigate-preserved-recovery');}catch(error){console.warn('Optional shell bookmark unavailable',error);}
    const arrival={schemaVersion:1,owner:GLOBAL_SHELL_OWNER,from:this.surface,to:destination,bookmarkKey:this.bookmarkKey(this.surface),capturedAt:bookmark?.capturedAt||new Date().toISOString(),recoveryOwner:String(recoveryReceipt.owner)};
    try{this.storage?.setItem('cep:shell:arrival',JSON.stringify(arrival))}catch{}
    return this.dispatchDocumentNavigation(destination,'navigate-preserved-recovery',{bookmark,recoveryReceipt});
  }

  private showNavigationFailure(error:unknown){
    const reason=String(error instanceof Error?error.message:error||'UNKNOWN_NAVIGATION_ERROR');
    // One actionable surface; a second toast repeats the same failed operation.
    this.workspace?.dialog?.('Navigation failed',`<p>${escapeHTML(reason)}</p>`,{safeOutside:false});
  }

  private async preserveNavigationPreferences(){
    if(!this.preferences?.needsPreservation?.())return true;
    let retained;try{retained=this.preferences.retainForNavigation?.();}catch(error){console.warn('Preference recovery unavailable',error);}
    if(retained?.preserved===true){void Promise.resolve(this.preferences.flush?.()).catch(()=>undefined);return true;}
    if(this.preferences.hasUnsafeMaterialIntent?.())return false;
    // Layout/display preference failures must not hold authored content hostage.
    console.warn('Optional presentation preference not retained',retained?.code);
    void Promise.resolve(this.preferences.flush?.()).catch(()=>undefined);
    return true;
  }

  dispatchDocumentNavigation(destination:ShellProductSurface,source:string,context:any){
    if(context?.departureIntent!==this.activeDeparture)this.retireDeparture();
    const targetUrl=context?.destinationHref||this.destinationURL(destination),generation=++this.navigationGeneration;
    const blocked=(status:string)=>({ok:false,status,surface:this.surface,destination});
    const admitted=()=>generation===this.navigationGeneration&&(!context?.departureGuard||context.departureGuard())&&!this.departureRisk();
    const failed=(error:unknown)=>{if(generation===this.navigationGeneration&&!context?.departureGuard)this.showNavigationFailure(error);return {...blocked('NAVIGATION_DISPATCH_FAILED'),code:String(error instanceof Error?error.message:error)};};
    const finish=result=>{
      if(result?.dispatched===true)return result;
      if(result===false||result?.ok===false)return result===false?blocked('NAVIGATION_DECLINED'):result;
      if(!admitted())return blocked('NEWER_CHANGES_RETAINED');
      location.assign(targetUrl);return {...blocked('DOCUMENT_NAVIGATION_DISPATCHED__AWAITING_NEW_DOCUMENT'),dispatched:true,pendingArrival:true};
    };
    const navigate=()=>{
      if(!admitted())return blocked('NEWER_CHANGES_RETAINED');
      const result=this.onNavigate?.(destination,{source,...context});
      return result&&typeof result.then==='function'?Promise.resolve(result).then(finish,failed):finish(result);
    };
    try{
      if(!admitted())return blocked('NEWER_CHANGES_RETAINED');
      const result=this.preferences?.needsPreservation?.()?this.preserveNavigationPreferences().then(preserved=>preserved?navigate():blocked('PREFERENCE_PRESERVATION_REQUIRED')):navigate();
      if(result&&typeof result.then==='function'){const completion=Promise.resolve(result).catch(failed);return {...blocked('DOCUMENT_NAVIGATION_PENDING'),completion};}
      return result;
    }catch(error){return failed(error);}
  }

  onClick(event:MouseEvent){
    const destination=(event.target as Element|null)?.closest<HTMLElement>('[data-shell-destination]');
    if(destination){
      // Native modified clicks, downloads and external targets belong to the browser.
      if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||destination.hasAttribute('download')||(destination instanceof HTMLAnchorElement&&destination.target&&destination.target!=='_self'))return;
      const id=destination.dataset.shellDestination||'';
      if(!isProductDestination(id,this.destinationRegistry))return;
      event.preventDefault();this.navigate(id,destination);return;
    }
    const historyButton=(event.target as Element|null)?.closest<HTMLElement>('[data-shell-history]');
    if(historyButton){
      event.preventDefault();
      const direction=historyButton.dataset.shellHistory;
      if(direction!=='back'&&direction!=='forward')return;
      if(this.isDirty()){
        const entry=this.browserNavigation?.currentEntry;
        const index=typeof entry?.index==='number'?entry.index:null;
        const candidate=index===null?null:this.browserNavigation?.entries?.()?.[index+(direction==='back'?-1:1)];
        let target:ShellProductSurface|null=null;
        try{const raw=candidate?new URL(candidate.url).searchParams.get('surface'):null;if(raw&&this.destinationRegistry.has(raw))target=raw;}catch{}
        this.pendingHistoryDestination=null;
        this.blockDirtyDeparture(target,historyButton,undefined,()=>{try{this.captureCurrentContext('preserved-history-button');}catch(error){console.warn('Optional history bookmark unavailable',error);}direction==='back'?history.back():history.forward();});return;
      }
      try{this.captureCurrentContext('history');}catch(error){console.warn('Optional history bookmark unavailable',error);}
      direction==='back'?history.back():history.forward();
    }
  }

  onKeydown(event:KeyboardEvent){
    // Respect browser/assistive-technology shortcuts and active text composition.
    if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.altKey||event.metaKey)return;
    const current=(event.target as Element|null)?.closest<HTMLElement>('[data-shell-destination]');
    if(!current||!current.closest('.global-shell-destinations'))return;
    const links=[...this.host.querySelectorAll<HTMLElement>('.global-shell-destinations [data-shell-destination]')];
    const index=links.indexOf(current);if(index<0)return;
    let next=index;
    if(event.key==='Home')next=0;else if(event.key==='End')next=links.length-1;else if(event.key==='ArrowRight')next=(index+(this.direction()==='rtl'?-1:1)+links.length)%links.length;else if(event.key==='ArrowLeft')next=(index+(this.direction()==='rtl'?1:-1)+links.length)%links.length;else return;
    event.preventDefault();links[next]?.focus();
  }

  bookmarkKey(surface:ShellProductSurface){return `cep:shell:bookmark:${surface}`}
  focusIdentity(active:HTMLElement|null=document.activeElement as HTMLElement|null){
    if(!active||active===document.body)return null;
    return {id:active.id||undefined,blockId:active.closest<HTMLElement>('[data-block-id]')?.dataset.blockId,objectId:active.closest<HTMLElement>('[data-object]')?.dataset.object,commandId:active.closest<HTMLElement>('[data-foundation-command]')?.dataset.foundationCommand,destination:active.closest<HTMLElement>('[data-shell-destination]')?.dataset.shellDestination,history:active.closest<HTMLElement>('[data-shell-history]')?.dataset.shellHistory};
  }

  restoreFocusIdentity(focus:ShellBookmark['focus'],{shellFallback=false}={}){
    if(!focus)return null;
    let element:HTMLElement|null=null;
    if(focus.id)element=document.getElementById(focus.id);
    if(!element&&focus.blockId)element=document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(focus.blockId)}"] [data-editable-block], [data-block-id="${CSS.escape(focus.blockId)}"] button`);
    if(!element&&focus.objectId)element=document.querySelector<HTMLElement>(`[data-object="${CSS.escape(focus.objectId)}"]`);
    if(!element&&focus.commandId)element=this.host.querySelector<HTMLElement>(`[data-foundation-command="${CSS.escape(focus.commandId)}"]`)||document.querySelector<HTMLElement>(`[data-foundation-command="${CSS.escape(focus.commandId)}"]`);
    if(!element&&focus.destination)element=this.host.querySelector<HTMLElement>(`.global-shell-destinations [data-shell-destination="${CSS.escape(focus.destination)}"]`)||this.host.querySelector<HTMLElement>(`[data-shell-destination="${CSS.escape(focus.destination)}"]`);
    if(!element&&focus.history)element=this.host.querySelector<HTMLElement>(`[data-shell-history="${CSS.escape(focus.history)}"]`);
    if(!element&&shellFallback)element=this.currentDestinationControl()||this.host.querySelector<HTMLElement>('.global-shell-destinations')||document.querySelector<HTMLElement>('#editorDocument, #foundationStage, #domainStage, main [tabindex]');
    element?.focus?.({preventScroll:true});
    return element;
  }

  captureCurrentContext(reason:string){
    let surfaceContext:ShellBookmark['surfaceContext']=undefined;
    const provider=this.contextProviders.get(this.surface);
    if(provider){
      // A surface bookmark is optional presentation context, not document preservation authority.
      try{surfaceContext=provider.capture() as any;}catch(error){console.warn('Optional shell context capture unavailable',this.surface,error);}
    }else if(this.surface==='today'){
      const activeFilterBtn=document.querySelector<HTMLElement>('[data-filter][aria-pressed="true"], [data-filter].active');
      const activeFilter=activeFilterBtn?.dataset.filter||undefined;
      const focusedItem=document.querySelector<HTMLElement>('[data-today-action][data-item-id]');
      const todayItemId=focusedItem?.dataset.itemId||undefined;
      surfaceContext={todayFilter:activeFilter,todayItemId};
    }else if(this.surface==='visualize'){
      const activeViewBtn=document.querySelector<HTMLElement>('[data-view][aria-pressed="true"]');
      const visualizeView=activeViewBtn?.dataset.view||undefined;
      const selectedNodes=[...document.querySelectorAll<HTMLElement>('.spatial-canvas g[aria-selected="true"]')].map(n=>n.dataset.nodeId||n.id).filter(Boolean);
      surfaceContext={visualizeView,visualizeSelected:selectedNodes};
    }
    const href=new URL(location.href),documentId=this.api?.state?.route?.activeKu;
    if(['library','learn'].includes(this.surface)&&documentId)href.searchParams.set('sourceDocumentId',documentId);
    const bookmark:ShellBookmark={schemaVersion:1,owner:GLOBAL_SHELL_OWNER,surface:this.surface,href:href.href,capturedAt:new Date().toISOString(),windowScroll:{x:scrollX,y:scrollY},scroll:[],focus:this.focusIdentity(),surfaceContext};
    // Capture zero positions too. Measuring every scroll extent here forces a
    // full large-document layout merely to decide whether to store two zeros.
    for(const target of SCROLL_TARGETS){const element=document.querySelector<HTMLElement>(target.selector);if(element)bookmark.scroll.push({key:target.key,top:element.scrollTop,left:element.scrollLeft});}
    try{this.storage?.setItem(this.bookmarkKey(this.surface),JSON.stringify(bookmark))}catch{}
    try{history.replaceState({...history.state,cepShell:{owner:GLOBAL_SHELL_OWNER,surface:this.surface,bookmarkKey:this.bookmarkKey(this.surface),reason,bookmark}},'',href.href);this.mountedContextURL=href.href;this.currentCommittedURL=href.href;}catch{}
    return bookmark;
  }

  restoreOnArrival(){
    let arrival:any=null;try{arrival=JSON.parse(this.storage?.getItem('cep:shell:arrival')||'null')}catch{}
    if(arrival?.owner===GLOBAL_SHELL_OWNER&&arrival.to===this.surface){try{this.storage?.removeItem('cep:shell:arrival')}catch{};requestAnimationFrame(()=>this.currentDestinationControl()?.focus({preventScroll:true}));}
    const navEntry=performance.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming|undefined;
    const shouldRestore=navEntry?.type==='back_forward'||history.state?.cepShell?.surface===this.surface;
    if(!shouldRestore)return;
    let bookmark:ShellBookmark|null=history.state?.cepShell?.bookmark||null;
    if(!bookmark)try{bookmark=JSON.parse(this.storage?.getItem(this.bookmarkKey(this.surface))||'null')}catch{}
    if(!bookmark||bookmark.owner!==GLOBAL_SHELL_OWNER||bookmark.surface!==this.surface)return;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{void this.restoreBookmark(bookmark!)}));
  }

  private frame(){return new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))}
  private closeEnough(actual:number,expected:number){return Math.abs(actual-expected)<=1}
  private applyBookmarkScroll(bookmark:ShellBookmark){
    try{scrollTo(bookmark.windowScroll.x,bookmark.windowScroll.y)}catch{}
    let ready=true;
    for(const saved of bookmark.scroll){
      const target=SCROLL_TARGETS.find(item=>item.key===saved.key),element=target?document.querySelector<HTMLElement>(target.selector):null;
      if(!element){ready=false;continue}
      element.scrollTop=saved.top;element.scrollLeft=saved.left;
    }
    return ready;
  }
  private bookmarkScrollMatches(bookmark:ShellBookmark){
    if(!this.closeEnough(scrollX,bookmark.windowScroll.x)||!this.closeEnough(scrollY,bookmark.windowScroll.y))return false;
    for(const saved of bookmark.scroll){
      const target=SCROLL_TARGETS.find(item=>item.key===saved.key),element=target?document.querySelector<HTMLElement>(target.selector):null;
      if(!element||!this.closeEnough(element.scrollTop,saved.top)||!this.closeEnough(element.scrollLeft,saved.left))return false;
    }
    return true;
  }

  /** Bounded frame wait used by the semantic-context restore seam (never an unbounded spin). */
  private async waitFor(predicate:()=>boolean,frames=90):Promise<boolean>{
    for(let attempt=0;attempt<frames;attempt++){if(predicate())return true;await this.frame();}
    return predicate();
  }
  private async waitForElement(selector:string):Promise<HTMLElement|null>{
    let found:HTMLElement|null=null;
    await this.waitFor(()=>{found=document.querySelector<HTMLElement>(selector);return found!==null;});
    return found;
  }

  /**
   * Re-apply the bookmarked semantic context and report whether it ACTUALLY took effect.
   *
   * CBF-002 (P0): the destination surface is re-mounted by the shell navigation handler
   * (`main.ts#handleShellNavigate` -> `mountM0ControllerComposition`), which is `async` and is
   * never awaited by `navigate()`/`onPopState()`. Two failures follow from that seam and both
   * are closed here:
   *   1. the context control may not exist on the first frame after Back/Forward -> wait for it
   *      (bounded) before issuing the click;
   *   2. the click may be issued but not take effect -> verify the pressed/selected state moved
   *      and return false when it did not, so a route+scroll restore is never reported as a
   *      context restore (packet §11 negative case).
   */
  private async applySurfaceContext(bookmark:ShellBookmark):Promise<boolean>{
    const context=bookmark.surfaceContext;
    if(!context)return true;
    const provider=this.contextProviders.get(this.surface);
    if(provider){
      try{
        const outcome=await provider.restore(context);
        return typeof outcome==='boolean'?outcome:true;
      }catch(e){
        console.error('Context provider restore failed',e);
        return false;
      }
    }
    if(this.surface==='today'&&context.todayFilter){
      return this.applyDomContext(`[data-filter="${CSS.escape(String(context.todayFilter))}"]`);
    }
    if(this.surface==='visualize'&&context.visualizeView){
      return this.applyDomContext(`[data-view="${CSS.escape(String(context.visualizeView))}"]`);
    }
    return true;
  }

  private async applyDomContext(selector:string):Promise<boolean>{
    const applied=`${selector}[aria-pressed="true"], ${selector}[aria-selected="true"], ${selector}.active`;
    const target=await this.waitForElement(selector);
    if(!target)return false;
    target.click();
    return this.waitFor(()=>document.querySelector(applied)!==null);
  }

  /** Session/command bookmarks are serialized data, not an executable restore authority. */
  private validBookmark(bookmark:unknown):bookmark is ShellBookmark{
    if(!bookmark||typeof bookmark!=='object')return false;
    const item=bookmark as Partial<ShellBookmark>;
    if(item.schemaVersion!==1||item.owner!==GLOBAL_SHELL_OWNER||item.surface!==this.surface||typeof item.href!=='string')return false;
    try{const href=new URL(item.href);if(!this.isMountedRouteContext(href.href)||(href.searchParams.get('surface')||this.destinationRegistry.defaultId)!==this.surface)return false;}catch{return false;}
    const isCoordinate=(value:unknown)=>typeof value==='number'&&Number.isFinite(value);
    if(!item.windowScroll||!isCoordinate(item.windowScroll.x)||!isCoordinate(item.windowScroll.y)||!Array.isArray(item.scroll)||item.scroll.length>SCROLL_TARGETS.length)return false;
    const known:Set<string>=new Set(SCROLL_TARGETS.map(target=>target.key)),seen=new Set<string>();
    for(const entry of item.scroll){if(!entry||typeof entry.key!=='string'||!known.has(entry.key)||seen.has(entry.key)||!isCoordinate(entry.top)||!isCoordinate(entry.left))return false;seen.add(entry.key);}
    if(item.focus!==null&&item.focus!==undefined){
      if(typeof item.focus!=='object'||Array.isArray(item.focus))return false;
      const keys=new Set(['id','blockId','objectId','commandId','destination','history']);
      for(const [key,value] of Object.entries(item.focus))if(!keys.has(key)||(value!==undefined&&typeof value!=='string'))return false;
    }
    if(item.surfaceContext!==undefined&&(!item.surfaceContext||typeof item.surfaceContext!=='object'||Array.isArray(item.surfaceContext)))return false;
    return true;
  }

  async restoreBookmark(bookmark:ShellBookmark){
    if(!this.validBookmark(bookmark)){
      this.host.dataset.contextRestoreStatus='invalid-bookmark';
      delete this.host.dataset.contextRestored;
      delete document.documentElement.dataset.contextRestored;
      return false;
    }
    delete this.host.dataset.contextRestored;
    delete document.documentElement.dataset.contextRestored;
    this.host.dataset.contextRestoreStatus='pending';
    const contextApplied=await this.applySurfaceContext(bookmark);
    let stableFrames=0;
    for(let attempt=0;attempt<12;attempt++){
      const ready=this.applyBookmarkScroll(bookmark);
      await this.frame();
      if(ready&&this.bookmarkScrollMatches(bookmark)){
        stableFrames++;
        if(stableFrames>=2){
          this.restoreFocusIdentity(bookmark.focus,{shellFallback:true});
          if(!contextApplied){
            // Route + scroll came back, the captured semantic context did NOT. Never report that
            // as a restore (CBF-002): the status stays a distinct, inspectable negative.
            this.host.dataset.contextRestored='false';
            document.documentElement.dataset.contextRestored='false';
            this.host.dataset.contextRestoreStatus='context-unapplied';
            return false;
          }
          this.host.dataset.contextRestored='true';
          document.documentElement.dataset.contextRestored='true';
          this.host.dataset.contextRestoreStatus='restored';
          return true;
        }
      }else stableFrames=0;
    }
    delete this.host.dataset.contextRestored;
    delete document.documentElement.dataset.contextRestored;
    this.host.dataset.contextRestoreStatus='unresolved';
    return false;
  }

  currentDestinationControl(){return this.host.querySelector<HTMLElement>(`.global-shell-destinations [data-shell-area="${this.activeArea()}"]`)||this.host.querySelector<HTMLElement>(`[data-shell-destination="${this.surface}"]`)}
  descriptor(){return {
    owner:GLOBAL_SHELL_OWNER,surface:this.surface,kind:'product',destinationRegistryOwner:this.destinationRegistry.owner,
    globalDestinationBaselineCount:this.globalAreas().length,destinationCountFrozen:false,registeredSurfaceCount:this.destinations().length,
    globalDestinations:this.globalAreas().map(item=>({area:item.id,defaultSurfaceId:item.defaultSurfaceId})),
    destinations:this.destinations().map(item=>({id:item.id,area:item.area})),historyOwner:'window.history',bookmarkOwner:'sessionStorage',
    dirtyDeparture:'EDITOR_PLUS_PUBLIC_NOTE_TRANSACTION_DESCRIPTOR__NO_IMPLICIT_DISCARD',noteRuntimeBound:!!this.noteRuntime,
    routeCanonicalizationOwner:'canonicalizeGlobalShellRoute__REQUIRES_ROUTER_COMPOSITION_WHEN_REQUIRED',
    shellVisualComposition:'REOPENED__SEMANTIC_BASELINE_PRESERVED',adoptedLegacyProofHost:true,goldenConsumer:false,
    sharedOwners:{commands:'SemanticCommandBus/CommandRegistry',settings:'SettingsCenterOwner/WorkspaceFoundation',transients:'TransientFocusOwner',panes:'WorkspaceFoundation/PaneResponsiveCore',notes:'LibraryNoteRuntimeComposition/public transactionDescriptor'}
  }}
  destroy(){
    try{this.captureCurrentContext('destroy');}
    catch(error){console.error('Shell context capture failed during teardown',error);}
    finally{
      this.host.removeEventListener('click',this.clickHandler);
      this.host.removeEventListener('keydown',this.keyHandler);
      window.removeEventListener('pagehide',this.pagehideHandler);
      window.removeEventListener('beforeunload',this.beforeUnloadHandler);
      window.removeEventListener('popstate',this.popstateHandler);
      if(this.browserNavigationHandler)this.browserNavigation?.removeEventListener?.('navigate',this.browserNavigationHandler);
      this.observer?.disconnect();
    }
  }
}

export function mountGlobalShellNavigation(options:ShellOptions){return new GlobalShellNavigationOwner(options)}
