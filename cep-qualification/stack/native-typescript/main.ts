import {mountStructuredReferenceRoutes} from './foundation/structured/reference-route.js';
import {cloneStructuredValue} from './foundation/structured.js';
import {verifyStoredDocumentDigest} from './foundation/structured/json-text.js';
import {writeSystemClipboard,assertStructuredImageCutProjection} from './foundation/global/system-clipboard.js';
import {readStructuredSystemPaste,dispatchStructuredPaste} from './foundation/structured/clipboard-intent.js';
import {resolveRelatedContext} from './adapters/related-context-navigation.js';
import type {SemanticCommand} from './foundation/global/commands.js';
import {createPersistedTodayProviders,createPersistedTodayContinuationResolver} from './adapters/today/local-read-provider.js';
import {readInitialLearnSource} from './adapters/learn-working-source.js';
import {StructuredSurfaceHost} from './foundation/structured/surface-host.js';
import {productText as T} from './foundation/global/preferences/language-policy.js';
import {DomainWorkingStateClient,bindDomainWorkingPersistence,domainWorkingStateHasUncommittedChanges,domainWorkingStateNeedsPreservation,domainWorkingStateDepartureReady,prepareDomainWorkingDeparture,flushDomainWorkingState,discardDomainWorkingState,captureDomainDiscardIntents} from './adapters/persistence/domain-state-client.js';
import {NoteCatalogOwner,NoteManagementPresentation,notePersistenceStatusText} from './foundation/notes/catalog.js';
import {bindVisualizeNotePresentation} from './surfaces/visualize/note-presentation.js';
import {applyDocumentShellLanguage} from './foundation/global/preferences/language-policy.js';
import {CommandRegistry,CapabilityRegistry,ActionSurfaceRegistry} from './foundation/models.js';
import {SemanticCommandBus} from './foundation/global/commands.js';
import {ScopedPreferencesOwner} from './foundation/global/preferences/store.js';
import {TransientFocusOwner} from './foundation/global/transient-focus.js';
import {defineContextDescriptorProvider} from './foundation/global/context-descriptor-contract.js';
import {eventTargetElement} from './foundation/global/input-ownership-contract.js';
import {AccessibilityFeedbackOwner} from './foundation/global/feedback.js';
import {mountWave3GlobalAssembly} from './foundation/wave3-assembly.js';
import {mountWave4FamilyInteractionAssembly} from './foundation/wave4-assembly.js';
import {WorkspaceFoundation,ContextDescriptorProvider,button,esc} from './foundation/workspace.js';
import {mountWorkspaceHost,createStructuredWorkspaceBinding,createFamilyWorkspaceBinding} from './foundation/workspace-host.js';
import {SpatialView} from './foundation/spatial.js';
import {WindowMotion} from './foundation/window-motion.js';
import {OperationalTerminalHost} from './foundation/operational/terminal-host.js';
import {TerminalSessionRouter} from './foundation/operational/session-router.js';
import {containerSessionActions} from './foundation/operational/container-session-route.js';
import {applianceSessionActions,openApplianceCatalog} from './foundation/operational/appliance-actions.js';
import {createLocalRuntimePlatformInputDirectionBridge} from './foundation/contracts/platform-input-direction-bridge.js';
import {LocalRuntimePlatformWindowBridge,stageBrokerDetachedContext,consumeBrokerDetachedContext} from './foundation/contracts/platform-window-capability.js';
import {nativeDeviceWindowRoute} from './foundation/operational/native-device-window.js';
import {WindowsTerminalRuntimeAdapter} from './adapters/windows-terminal-runtime.js';
import {W03V34RunsAdapter} from './adapters/w03-runs.js';
import {createEnterpriseAdapter} from './adapters/w03-enterprise.js';
import {RelationDomainAdapter,RelationInteraction} from './foundation/relations.js';
import {createLearnRuntimeComposition} from './adapters/learn.js';
import {createStructuredConsumerAdapter,bindStructuredPersistence,applyStoredStructuredContent} from './adapters/structured-documents.js';
import {createLocalPersistenceClient} from './adapters/persistence/local-persistence-client.js';
import {ReviewAuthorityRegistry} from './adapters/reviews/domain.js';
import {routedNoteBindingInputFactory} from './adapters/note-binding-domains.js';
import {createStructuredStickyNoteRuntimeComposition,createLibraryNoteRuntimeComposition} from './adapters/library-note-runtime-composition.js';
import {mountGlobalShellNavigation,canonicalizeGlobalShellRoute} from './foundation/global/shell/navigation.js';
import {CEP_PRODUCT_DESTINATION_REGISTRY} from './foundation/global/shell/cep-destinations.js';
import {mountM0ControllerComposition,cepRuntimeWindow} from './surfaces/m0-controller-composition.js';
import {AnalyticalCompareOwner} from './foundation/analytical/compare.js';
import {TimelineReplayOwner} from './foundation/timeline/replay.js';

const notesUtilityRoute=new URL(location.href);
if(notesUtilityRoute.searchParams.get('utility')==='notes'&&!notesUtilityRoute.searchParams.has('detachedNoteId')){notesUtilityRoute.searchParams.set('surface','shell');history.replaceState(history.state,'',notesUtilityRoute.href);}
const shellCanonicalization=canonicalizeGlobalShellRoute(location.search,location.href,CEP_PRODUCT_DESTINATION_REGISTRY);
if(shellCanonicalization.required)history.replaceState(history.state,'',shellCanonicalization.href);
const shellRoute=shellCanonicalization.route;
const requested=shellRoute.requested;
const consumer=shellRoute.surface;
const family=['library','learn','labs','scenarios'].includes(consumer)?'structured':['visualize','enterprise'].includes(consumer)?'spatial':consumer==='runs'?'operational':'global';
const platformInputDirectionBridge=createLocalRuntimePlatformInputDirectionBridge();
async function stageDetachedNoteContext(note:any,routeState:any={}){
 const adapter=noteRuntime.documentAdapter(note.id),document=adapter.transactionOwner.readonlySnapshot(),dirty=adapter.dirty;
 return stageBrokerDetachedContext({kind:'STICKY_WHOLE_SURFACE_CONTEXT',note:{id:note.id,binding:note.binding},documentId:document.id,...(dirty?{document}:{}),committedRevision:adapter.committedRevision,dirty,selection:adapter.selectedFragmentIdentity(),route:routeState});
}
async function readDetachedNoteContext(token:string|null){const receipt=await consumeBrokerDetachedContext(token,{expectedKind:'STICKY_WHOLE_SURFACE_CONTEXT'});return receipt.ok?receipt.payload:null;}
const platformWindowBridge=new LocalRuntimePlatformWindowBridge({urlForPresentation:({presentationId,noteId,runtimeSessionId,providerId})=>{
 const u=new URL(location.href);if(noteId){const note=api?.state?.notes?.[noteId],binding=note?.binding,sourceSurface=binding?.domain?.surfaceId;
 if(!note||!sourceSurface||(sourceSurface!=='global-notes'&&!CEP_PRODUCT_DESTINATION_REGISTRY.has(sourceSurface)))return null;
 for(const key of ['terminal','terminalSessionId','terminalProviderId','detachedKu','detachedBlockId','detachedBindingRoute','detachedContextLens','detachedSelection','sourceDocumentId','sourceBlockId','sourceNoteId'])u.searchParams.delete(key);
 u.searchParams.set('surface',sourceSurface==='global-notes'?'shell':sourceSurface);if(sourceSurface==='global-notes')u.searchParams.set('utility','notes');else u.searchParams.delete('utility');
 const owning=noteRuntime?.windowOwner?.window(noteId)?.owningSurfaceContext||{},route={activeKu:binding?.source?.documentId||null,blockId:binding?.source?.blockId||null,contextLens:api?.state?.surface?.contextLens||null,owningSurfaceContext:structuredClone(owning)};
 return stageDetachedNoteContext(note,route).then(receipt=>{if(!receipt.ok)return null;u.searchParams.set('detachedNoteId',noteId);u.searchParams.set('detachedContextToken',receipt.token);return u.href;});
 }else{u.searchParams.set('surface','runs');u.searchParams.delete('utility');u.searchParams.set('detachedTerminalPresentationId',presentationId);
if(runtimeSessionId&&providerId==='WindowsConptyRuntimeAdapter'){u.searchParams.set('terminal','conpty');u.searchParams.set('terminalSessionId',runtimeSessionId);u.searchParams.set('terminalProviderId',providerId);}
if(runtimeSessionId&&providerId==='DockerExecRuntimeAdapter'){
 const router=operational?.sessionRouter?.(),identity=router?.identity(presentationId),source=router?.simulationFor(presentationId);
 const simulationTab=source&&router.owner.tab(source);
 if(identity?.runtimeSessionId!==runtimeSessionId||identity.target.kind!=='CONTAINER'||!simulationTab)return null;
 return stageBrokerDetachedContext({kind:'CONTAINER_TERMINAL_CONTEXT',runtimeSessionId,
  simulationSessionId:simulationTab.runtimeSessionId,runId:simulationTab.runId,epoch:identity.source.epoch,target:identity.source.target})
  .then(receipt=>{
    if(!receipt.ok)return null;
    u.searchParams.set('terminal','container');u.searchParams.set('terminalSessionId',runtimeSessionId);
    u.searchParams.set('terminalProviderId',providerId);u.searchParams.set('detachedContextToken',receipt.token);return u.href;
  });
}
}return u.href}});
const commandBus=new SemanticCommandBus(),registry=new CommandRegistry(commandBus),capabilities=new CapabilityRegistry(commandBus),analyticalCompareOwner=new AnalyticalCompareOwner(),timelineReplayOwner=new TimelineReplayOwner(),reviewAuthorityRegistry=new ReviewAuthorityRegistry(),transientOwner=new TransientFocusOwner({fallbackFocus:()=>document.querySelector('[data-shell-destination][aria-current="page"], #centerPane, #workspaceViewButton')}),feedbackOwner=new AccessibilityFeedbackOwner();let canonicalContentHost=null;let api,workspace,spatial,operational,simulation,learn,motion,relations,relationUI,structured,bundles,wave3Assembly=null,wave4Assembly=null,shellNavigation=null,runOperationalContextProvider=null;
let windowsTerminal=null,notesCatalog:any=null,notesManager:any=null;
let storage;try{storage=localStorage}catch{storage=null}
const workspaceArea=CEP_PRODUCT_DESTINATION_REGISTRY.area(consumer)||'W02';
const preferences=new ScopedPreferencesOwner(storage,{workspace:workspaceArea,surface:consumer,view:'main',component:'workspace',family});
const preferenceState=new DomainWorkingStateClient('preferences',createLocalPersistenceClient());
await preferences.initializePersistence({read:()=>preferenceState.read('scoped-preferences-v1'),save:snapshot=>preferenceState.save('scoped-preferences-v1',snapshot)});
applyDocumentShellLanguage(preferences);
const structuredConsumer=['library','learn','labs','scenarios'].includes(consumer);
const libraryBundleModule=consumer==='library'?await (await import('./adapters/library-working-source.js')).createPersistedLibraryWorkingBundle(createLocalPersistenceClient(),new URLSearchParams(location.search).get('sourceDocumentId')):null;
const requestedSourceDocument=new URLSearchParams(location.search).get('sourceDocumentId');
const libraryBundle=libraryBundleModule?{...libraryBundleModule,NOTE_FIXTURES:[],...(requestedSourceDocument&&libraryBundleModule.FIXTURES[requestedSourceDocument]?{initialDocumentId:requestedSourceDocument}:{})}:null;
const learnComposition=consumer==='learn'?createLearnRuntimeComposition({source:await readInitialLearnSource(createLocalPersistenceClient(),requestedSourceDocument),noteRouteBound:true,viewport:()=>noteViewport(),platformWindowBridge,inputDirectionBridge:platformInputDirectionBridge}):null;
if(learnComposition)learn=learnComposition.learn;
if(consumer==='learn'&&learn.sourceAvailable){
 await learn.bindWorkingPersistence(new DomainWorkingStateClient('learn',createLocalPersistenceClient()));
 // Complete revision-bound history and stable reference admission before any
 // blur/autosave owner can preserve an empty newly opened source projection.
 if(learn.workingPersistenceBound){learn.referenceHydrationPending=true;try{
  if(!learn.workingSnapshotRestored){
   const revisions=await learn.persistence.client.listRevisions(learn.source.document.id,{metadataOnly:true});
   if(!revisions?.ok||!Array.isArray(revisions.revisions))throw Error('LEARN_HISTORY_REVISION_CATALOG_UNAVAILABLE');
   await learn.loadPreviousRevisionAttempts(revisions.revisions.map(row=>row.revisionId),id=>learn.persistence.read(id),createLocalPersistenceClient());
   learn.referenceHistoryHydrated=true;
  }
  await learn.refreshStoredReferenceAvailability(createLocalPersistenceClient());
 }catch(error){learn.historyReadback={status:'UNAVAILABLE',revisionsChecked:0,revisionsWithAttempts:0,unavailable:1};learn.referenceCarryForward={status:'UNAVAILABLE',reason:String(error.message||error),masteryWrite:false};}
 finally{learn.referenceHydrationPending=false;}}
}
structured=consumer==='learn'?learnComposition.structured:consumer==='library'?createStructuredConsumerAdapter('library',libraryBundle,{inputDirectionBridge:platformInputDirectionBridge}):structuredConsumer?createStructuredConsumerAdapter(consumer,null,{document:{id:`structured-${consumer}-document`,revision:'local-r1',title:'',tags:[],blocks:[{id:`${consumer}-initial-paragraph`,type:'paragraph',html:'',dir:'auto'}]},inputDirectionBridge:platformInputDirectionBridge}):null;
if(structured)structured.inputDirectionResolver.bridge=platformInputDirectionBridge;
const persistenceClient=structuredConsumer?createLocalPersistenceClient():null;
let initialStoredDraftAvailable=false;let persistenceBootstrap:{ok:boolean;code?:string;document?:unknown}={ok:false,code:'NOT_APPLICABLE'};
const presentPersistenceReceipt=receipt=>{if(!workspace||!receipt)return receipt;if(receipt.dirtyAfterCommit===true&&(receipt.persisted===true||receipt.status==='NEWER_EDITS_PENDING')){workspace.projectSaveLifecycle('pending');return receipt;}if(receipt.operation==='AUTOSAVE_DRAFT_ONLY'&&receipt.recoverableOnReturn){workspace.projectSaveLifecycle('dirty');workspace.status(T('مسودة العمل محفوظة للاستئناف؛ لم يتم الحفظ النهائي.','Working draft retained for resume; not committed.'),'info');return receipt;}if(receipt.operation==='SAVE_STATUS'||receipt.operation==='AUTOSAVE_COMMIT'&&['pending','autosaveOff'].includes(receipt.saveState)){workspace.projectSaveLifecycle(receipt.saveState);return receipt;}if(receipt.saveState==='conflict'){workspace.projectSaveLifecycle('conflict');workspace.status('Save conflict; changes retained','error');return receipt;}if(receipt.operation==='AUTOSAVE_COMMIT'&&['AUTOSAVE_SUPERSEDED','SUPERSEDED'].includes(receipt.code||receipt.status))return receipt;if(receipt.command==='document.commit'||receipt.operation==='EXPLICIT_SAVE'||receipt.operation==='AUTOSAVE_COMMIT'){const saved=(receipt.persisted===true||receipt.committed===true)&&receipt.dirtyAfterCommit!==true,unavailable=['SAVE_BOUNDARY_UNAVAILABLE','RUNTIME_UNAVAILABLE','RUNTIME_TIMEOUT','FETCH_UNAVAILABLE'].includes(receipt.error||receipt.code||receipt.status||receipt.reason);workspace.projectExplicitSaveStatus?.(saved?'persisted':unavailable?'unavailable':'failed');if(!saved)workspace.status(saved?`Saved durably · ${receipt.committedRevision||receipt.revision}`:`Save failed · ${receipt.error||receipt.code||receipt.status||receipt.reason||'UNAVAILABLE'}`,saved?'info':'error')}return receipt};
if(structured&&persistenceClient&&(consumer!=='learn'||learn.sourceAvailable)){
 bindStructuredPersistence(structured,persistenceClient,{onReceipt:presentPersistenceReceipt,autosavePreference:()=>preferences.values().autosave===true,recoveryPreference:()=>preferences.values().recoveryEnabled===true});
 // A healthy-but-empty Library catalogue is NOT consent to persist the
 // editor placeholder; only an actual selected committed document may bootstrap.
 // Failed/missing provider and exact selection also remain non-mutating.
 const noAdmittedLibrarySource=consumer==='library'&&libraryBundle?.providerState!=='AVAILABLE';
 if(noAdmittedLibrarySource)persistenceBootstrap={ok:false,code:libraryBundle?.providerState==='AVAILABLE_EMPTY'?'LIBRARY_AVAILABLE_EMPTY__NO_AUTOMATIC_BOOTSTRAP':'LIBRARY_SOURCE_UNAVAILABLE__NO_AUTOMATIC_BOOTSTRAP'};
 else {
  const identity=structured.identity(),selectedRead=libraryBundle?.selectedRead,learnRef=learn?.source?.providerRef;
  const alreadyRead=consumer==='library'?selectedRead?.contentVerified===true&&selectedRead.documentId===identity.id&&selectedRead.revisionId===structured.committedRevision:consumer==='learn'&&learnRef?.providerId==='CepSqlitePersistenceProvider'&&learnRef.documentId===identity.id&&learnRef.revisionId===structured.committedRevision;
  if(alreadyRead){persistenceClient.confirmedDocuments.set(identity.id,String(structured.committedRevision));persistenceBootstrap={ok:true,code:'EXISTING_COMMITTED_BASELINE_ALREADY_READ'};}
  else persistenceBootstrap=await persistenceClient.bootstrap(structured.snapshot(),{domainKind:structured.domainKind,surface:consumer});
  if(persistenceBootstrap?.ok){if(persistenceBootstrap.document){structured.hydratePersistenceBaseline(persistenceBootstrap.document);if(libraryBundle)libraryBundle.FIXTURES[structured.identity().id]=structured.snapshot();}const draft=await persistenceClient.readDraftMetadata(structured.identity().id);initialStoredDraftAvailable=draft.ok===true&&!!draft.draft?.dirty&&draft.draft.document_id===structured.identity().id&&draft.draft.base_revision_id===structured.committedRevision&&draft.draft.current_revision_id===structured.committedRevision;}
 }
}
const noteViewport=()=>{const center=document.querySelector('#centerPane')?.getBoundingClientRect?.(),css=getComputedStyle(document.documentElement),top=Math.max(8,parseFloat(css.getPropertyValue('--overlay-top'))||0)+8,bottom=Math.max(8,parseFloat(css.getPropertyValue('--bottom-live'))||0)+8;return {width:innerWidth,height:innerHeight,leftInset:center&&center.width>320?Math.max(8,center.left+8):8,rightInset:center&&center.width>320?Math.max(8,innerWidth-center.right+8):8,topInset:top,bottomInset:bottom}};
const noteRuntime=learnComposition?learnComposition.noteRuntime:consumer==='library'?createLibraryNoteRuntimeComposition({viewport:noteViewport,platformWindowBridge,inputDirectionBridge:platformInputDirectionBridge}):createStructuredStickyNoteRuntimeComposition({domainKind:structured?.domainKind||consumer,surfaceId:consumer,bindingInputFactory:routedNoteBindingInputFactory(structured?.domainKind||consumer,consumer),finalRouteBound:true,viewport:noteViewport,platformWindowBridge,inputDirectionBridge:platformInputDirectionBridge});
const structuredSharedCommandBinding=structured?structured.bindSharedCommands(registry):{commands:[]};
// A note editor can be mounted in a shell, spatial or operational workspace
// without a primary structured document. Register the same semantic route
// in that case; availability still requires an actual mounted note editor.
const structuredClipboardCommandBinding=structured?structured.bindSemanticCommands(registry):{commands:['document.copy','document.cut','document.paste'].map((id,index)=>{if(!registry.commands.has(id))registry.register(id,'StructuredClipboardTrustOwner',[T('نسخ','Copy'),T('قص الكتل المحددة','Cut selected blocks'),T('لصق','Paste')][index],()=>({ok:false,code:'STRUCTURED_CLIPBOARD_TARGET_UNAVAILABLE'}),()=>false);return id;})};
if(noteRuntime){
 const copy=commandBus.commands.get('document.copy'),cut=commandBus.commands.get('document.cut'),paste=commandBus.commands.get('document.paste');
 // Resolve the actual mounted editor, never a stale selection in the main
 // document merely because a global semantic command was invoked.
 const clipboardHostFor=target=>{
   if(!target?.closest||!target.isConnected)return null;
   const note=target.closest('.stickynote[data-note-id]'),noteId=note?.dataset.noteId;
   if(note){const root=note.querySelector('.noteeditor');if(!root?.contains(target)||!noteRuntime.has(noteId))return null;return {root,adapter:noteRuntime.documentAdapter(noteId),host:noteRuntime.surfaceHost(noteId),render:()=>{api.syncNoteFromCanonical?.(noteId);api.renderSurface?.('note:'+noteId);}};}
   const root=document.querySelector('#blockList');
   return root?.contains(target)&&structured&&canonicalContentHost?{root,adapter:structured,host:canonicalContentHost,render:()=>api.renderSurface?.('main')}:null;
 };
 let clipboardFocusRoot=null,clipboardFocusGeneration=0;
 const clipboardPaletteTrigger=target=>!!target?.closest?.('[data-foundation-command="foundation.palette"],[data-action="open-command"]');
 const setClipboardFocus=root=>{if(root!==clipboardFocusRoot){clipboardFocusRoot=root;clipboardFocusGeneration++;}};
 document.addEventListener('focusin',event=>{
   const target=eventTargetElement(event.target),resolved=clipboardHostFor(target);
   if(resolved)setClipboardFocus(resolved.root);
   else if(!target?.closest?.('#commandBackdrop,#selectionToolbar,#blockMenu')&&!clipboardPaletteTrigger(target))setClipboardFocus(null);
 },true);
 type ClipboardCommandPayload={clipboardInvoker?:Element|null};
 const resolveClipboardHost=(payload:ClipboardCommandPayload={})=>{
   const origin=payload.clipboardInvoker||transientOwner.record('commandBackdrop')?.invoker||document.activeElement;
   const direct=clipboardHostFor(origin);if(direct)return direct;
   if(clipboardPaletteTrigger(origin))return clipboardHostFor(clipboardFocusRoot);
   if(origin?.closest?.('input,textarea,select,[contenteditable="true"],.stickynote,.operational-host'))return null;
   const native=globalThis.getSelection?.();
   if(native&&!native.isCollapsed){const anchor=clipboardHostFor(native.anchorNode?.parentElement),focus=clipboardHostFor(native.focusNode?.parentElement);if(anchor&&anchor.root===focus?.root)return anchor;}
   return null;
 };
 const captureClipboardTarget=(kind,payload:ClipboardCommandPayload={})=>{
   const bound=resolveClipboardHost(payload);if(!bound)return null;
   const {root,adapter,host}=bound,identity=adapter.identity(),activation=adapter.transactionOwner.activeDocumentGeneration,selected=adapter.selectedFragmentIdentity(),selectionKey=JSON.stringify(selected),focusGeneration=clipboardFocusGeneration;
   const nativeSelection=globalThis.getSelection?.(),native=nativeSelection&&!nativeSelection.isCollapsed?adapter.selectionDescriptorFromDOM(nativeSelection,{surfaceRoot:root}):null;
   const origin=payload.clipboardInvoker||transientOwner.record('commandBackdrop')?.invoker||document.activeElement,query={origin, target:null};
   if(!native)root.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:query}));
   const table=query.target,inline=native||(!table&&selected.mode==='inline'&&selected.inlineRange?.end>selected.inlineRange?.start?selected.inlineRange:null);
   if(table&&!table.available)return null;
   const eligible=table?true:kind==='copy'?(!!inline||!!selected.count):!inline&&(selected.count&&!['focus','inline'].includes(selected.mode)||kind==='paste'&&adapter.transactionOwner.readonlySnapshot().blocks.length===0);
   if(!eligible||!root.isConnected||root.closest('[hidden],[inert]')||kind!=='copy'&&(adapter.readOnly||host.mode!=='edit'))return null;
   const current=()=>{const live=clipboardHostFor(root),observed=adapter.identity(),active=clipboardHostFor(document.activeElement);return (!table||table.current())&&live?.root===root&&live.adapter===adapter&&live.host===host&&!root.closest('[hidden],[inert]')&&(!active||active.root===root)&&clipboardFocusGeneration===focusGeneration&&(kind==='copy'||!adapter.readOnly&&host.mode==='edit')&&adapter.transactionOwner.activeDocumentGeneration===activation&&observed.id===identity.id&&observed.workingRevision===identity.workingRevision&&JSON.stringify(adapter.selectedFragmentIdentity())===selectionKey;};
   return {...bound,selected,inline,table,current};
 };
 const projectClipboard=bound=>{const {adapter,selected,inline}=bound,prefs=consumer==='library'?api.state.preferences:preferences.values({family:'structured'});return adapter.projectSystemClipboard({inlineDescriptor:inline||null,explicitTarget:selected.mode==='focus'&&!inline?{blockId:selected.focusBlockId||selected.blockIds[0]}:null,clipboardMode:prefs.clipboardMode,preferences:prefs,document});};
 if(copy){
   copy.available=payload=>captureClipboardTarget('copy',payload)?true:T('حدد محتوى في المحرر النشط','Select content in the active editor');
   copy.run=async(payload)=>{try{const bound=captureClipboardTarget('copy',payload);if(!bound||!bound.current())throw Error('STRUCTURED_COPY_TARGET_UNAVAILABLE');if(bound.table)return await bound.table.transfer('copy',{guard:bound.current});const projection=projectClipboard(bound),transport=await writeSystemClipboard(projection);if(transport?.mode==='plain-fallback')workspace?.status(T('نُسخ النص دون التنسيق.','Copied plain text; formatted clipboard unavailable.'),'error');return {ok:transport?.ok===true,owner:bound.adapter.clipboardOwner.owner,transport,serializerOwner:projection.serializerOwner};}catch(error){return {ok:false,code:error?.code||error.message};}};
 }
 if(cut){
   cut.label=T('قص الكتل المحددة','Cut selected blocks');
   cut.available=payload=>captureClipboardTarget('cut',payload)?true:T('حدد كتلًا قابلة للتحرير','Select editable blocks');
   cut.run=async(payload)=>{const bound=captureClipboardTarget('cut',payload);if(!bound)return {ok:false,code:'STRUCTURED_CUT_TARGET_UNAVAILABLE'};const {adapter}=bound;if(bound.table)return await bound.table.transfer('cut',{guard:bound.current});let projection;
     try{const original=projectClipboard(bound);assertStructuredImageCutProjection(original);projection=adapter.clipboardOwner.prepareSystemCut(original);const transport=await writeSystemClipboard(projection);if(!bound.current())throw Error('STRUCTURED_CUT_TARGET_CHANGED');const result=await adapter.clipboardOwner.completeSystemCut(projection,transport,{mode:'edit',current:bound.current});bound.render();bound.root.focus({preventScroll:true});return {ok:true,payload:result,transport,owner:adapter.clipboardOwner.owner};}
     catch(error){if(projection)adapter.clipboardOwner.abandonSystemCut(projection);return {ok:false,code:error?.code||error.message};}
   };
 }
 if(paste){
   paste.available=payload=>captureClipboardTarget('paste',payload)?true:T('حدد موضع لصق قابلًا للتحرير','Select an editable paste target');
   paste.run=async(payload)=>{const bound=captureClipboardTarget('paste',payload);if(!bound)return {ok:false,code:'STRUCTURED_PASTE_TARGET_UNAVAILABLE'};
     try{const data=await readStructuredSystemPaste(document);if(!bound.current())throw Error('STRUCTURED_PASTE_TARGET_CHANGED');if(!data.types.length)throw Error('EMPTY_CLIPBOARD_FRAGMENT');if(bound.table)return await bound.table.paste(data,{guard:bound.current});bound.root.focus({preventScroll:true});if(!bound.current())throw Error('STRUCTURED_PASTE_TARGET_CHANGED');return await dispatchStructuredPaste(bound.root,data,'source',{awaitCompletion:true,queue:true});}
     catch(error){return {ok:false,code:error?.code||error.message};}
   };
 }
}

const structuredCommandBinding={commands:[...new Set([...(structuredSharedCommandBinding.commands||[]),...(structuredClipboardCommandBinding.commands||[])])]};
bundles=consumer==='library'?structured.fixtureBundle():null;
const familyBinding=structuredConsumer&&consumer!=='library'
 ? createStructuredWorkspaceBinding(structured,{id:`${consumer}-structured-workspace`})
 : consumer==='visualize'
  ? createFamilyWorkspaceBinding({id:'visualize-spatial-workspace',family:'spatial',domainKind:'visualize',label:'Spatial workspace'})
  : consumer==='runs'
   ? createFamilyWorkspaceBinding({id:'runs-operational-workspace',family:'operational',domainKind:'runs',label:'Operational workspace'})
   : consumer==='enterprise'
    ? createFamilyWorkspaceBinding({id:'enterprise-spatial-workspace',family:'spatial',domainKind:'enterprise',label:'Enterprise spatial workspace'})
    : consumer==='golden'
     ? createFamilyWorkspaceBinding({id:'golden-workspace-proof',family:'global-proof',domainKind:'golden',label:'Workspace proof harness'})
     : createFamilyWorkspaceBinding({id:`${consumer}-controller-workspace`,family:'global',domainKind:consumer,label:`${consumer} workspace`});
const genericDomainRef=()=>({surface:consumer,objectId:spatial?.model.selection.values().next().value||wave4Assembly?.operationalSession?.activeTab?.()?.runtimeIdentity?.deviceOrToolId||consumer});
const extension={
 renderNotesContext:(host:any,context:any)=>notesManager?.contextProjection(host,context),
 transientOwner,
 feedbackPublish:input=>feedbackOwner.publish(input),
 bottomSet:(open,options={})=>wave3Assembly?.setBottomOpen(open,options)||false,
 structuredInputOwnership:()=>wave4Assembly?.structuredInputOwnership?.()||null,
 structuredInputKeydown:(event,context={})=>wave4Assembly?.handleStructuredKeydown?.(event,context)||null,
 structuredCompositionStart:(event,context={})=>wave4Assembly?.handleCompositionStart?.(event,context)||null,
 structuredCompositionEnd:(event,context={})=>wave4Assembly?.handleCompositionEnd?.(event,context)||null,
 structuredActionDescriptors:(surface,context={})=>wave4Assembly?.actionDescriptors?.(surface,context)||null,
 structuredActionDescribe:(actionId,context={})=>wave4Assembly?.describeStructuredAction?.(actionId,context)||null,
 structuredActionExecute:(actionId,context={})=>wave4Assembly?.executeStructuredAction?.(actionId,context)||null,
 structuredActionConfirm:(actionId,context={},options={})=>wave4Assembly?.confirmStructuredAction?.(actionId,context,options)||null,
 structuredDropValidate:(sourceBlockId,target,context={})=>wave4Assembly?.validateDrop?.(sourceBlockId,target,context)||null,
 structuredDragBegin:input=>wave4Assembly?.beginDrag?.(input)||null,
 structuredDragUpdate:input=>wave4Assembly?.updateDrag?.(input)||null,
 structuredDragCancel:reason=>wave4Assembly?.cancelDrag?.(reason)||null,
 structuredDragCommit:input=>wave4Assembly?.commitDrag?.(input)||null,
 resolveInputDirection:input=>wave4Assembly?.resolveDirection?.(input)||null,
 sanitizeStructuredInline:html=>wave4Assembly?.sanitizeRichInline?.(html)||null,
 projectRichBlock:(block,options={})=>wave4Assembly?.projectRichBlock?.(block,options)||null,
 windowPointerDown:e=>motion?.down(e),windowPointerMove:e=>motion?.move(e),windowPointerUp:e=>motion?.up(e),
 storageNamespace:`cep-foundation:${consumer}:`,
 domainKind:structured?.domainKind||familyBinding?.domainKind||consumer,
 structuredAdapter:structured||undefined,
 structuredContentHost:()=>canonicalContentHost,
 noteRuntime:noteRuntime||undefined,
 noteBinding:binding=>structured?{...structured.bindNote({blockId:binding.blockId,selection:binding.selection,route:`PERSONAL:CEP/W02/${consumer}`}),domainRef:{surface:consumer,objectId:structured.identity().id}}:{...binding,documentId:undefined,kuId:undefined,blockId:null,route:'PERSONAL:CEP/'+consumer,domainRef:genericDomainRef()},
 renderBottom:state=>{if(!['runs','enterprise','visualize'].includes(consumer))return false;const shelf=document.querySelector<HTMLElement>('#bottomShelf'),content=document.querySelector<HTMLElement>('#bottomContent');shelf.dataset.state=state.surface.bottomOpen?'open':'closed';document.querySelector('#bottomToggle').setAttribute('aria-expanded',String(state.surface.bottomOpen));content.inert=!state.surface.bottomOpen;document.querySelector('#bottomSummary').textContent=state.surface.bottomOpen?'Local event / view history':'Closed · open to inspect local history';content.innerHTML=state.surface.bottomOpen?'<pre dir="ltr">'+esc(JSON.stringify(simulation?.events||spatial?.model.history||[],null,2))+'</pre>':'';return true;},
 preferenceLoad:()=>({preferences:preferences.values()}),
 preferenceSave:snapshot=>{const current=preferences.values(),changes=Object.fromEntries(Object.entries(snapshot.preferences).filter(([k,v])=>k in current&&preferences.isApplicable(k)&&current[k]!==v));if(Object.keys(changes).length)preferences.setMany(changes as any,workspace?.scope||'global');return preferences.storageStatus()},
 hasCommand:id=>registry.commands.has(id),hasStructuredCommand:id=>structuredCommandBinding.commands.includes(id),commandAvailability:(id,p={})=>registry.availability(id,p),execute:(id,p:{route?:string;context?:{route?:string}}={})=>registry.execute(id,{...p,route:p.route||p.context?.route||'library-action-surface'}),
 paletteItems:(donor,context={})=>{const projected=structuredConsumer?donor:[],seen=new Set(projected.map(item=>item.id)),safeStructured=new Set(['history.undo','history.redo','document.commit','document.copy','document.cut','document.paste']);return [...projected,...registry.items(context).filter(c=>!seen.has(c.id)&&(!structuredCommandBinding.commands.includes(c.id)||safeStructured.has(c.id))).map(c=>({id:c.id,label:c.label,group:c.owner.startsWith('foundation')?'Workspace':'Current work',meta:c.reason||'',enabled:c.enabled,availabilityCode:c.code||'',availabilityOwner:c.availabilityOwner||c.owner,keywords:c.id,icon:'i-command'}))]},
 settings:()=>wave4Assembly?.openSettings(document.activeElement)||{ok:false,code:'SETTINGS_CENTER_NOT_READY'},
 ready:a=>{api=a;if(consumer==='library')structured.bindExternal({read:()=>{const id=a.state.route.activeKu,{blocks,...metadata}=bundles.FIXTURES[id]||{};return {...cloneStructuredValue(metadata),id,revision:metadata.revision||structured.committedRevision,title:a.state.editor.title,blocks:a.state.editor.blocks};},project:projection=>a.applyStructuredProjection?.(projection)})}
};
/** Runtime inputs are derived from the actual composition, never duplicated in a faux facade. */
export type CepRuntimeExtension=typeof extension;
if(consumer==='library'){
 const {mountAcceptedRuntime}=await import('./foundation/accepted-runtime.js');
 mountAcceptedRuntime(bundles,extension);
}else api=mountWorkspaceHost({commands:registry,preferences,binding:familyBinding,extension});
workspace=new WorkspaceFoundation(api,registry,preferences,consumer,transientOwner);
let detachedHandoff:any=null;
if(noteRuntime){
 const params=new URLSearchParams(location.search),id=params.get('detachedNoteId');
 if(id){
  const context=await readDetachedNoteContext(params.get('detachedContextToken')),owner=context?.note?.binding?.domain?.surfaceId,expected=owner==='global-notes'?'shell':owner;
  const expectedDocumentId=`structured-note-content::${id}`,documentId=context?.documentId??context?.document?.id;
  if(context?.note?.id===id&&expected===consumer&&documentId===expectedDocumentId&&(!context.dirty||context.document?.id===expectedDocumentId))detachedHandoff={id,context};
  else document.documentElement.dataset.detachedContextRestored='false';
 }
}

if(structured&&persistenceClient)document.addEventListener('click',event=>{const target=eventTargetElement(event.target);const save=target?.closest?.('[data-action="explicit-save"]');if(!save)return;event.preventDefault();event.stopImmediatePropagation();Promise.resolve(api.Commands.execute('document.commit',{route:'toolbar',reason:'explicit-save'})).catch(error=>presentPersistenceReceipt({command:'document.commit',persisted:false,error:String(error?.message||error)}))},true);
motion=new WindowMotion(rawTarget=>{const target=eventTargetElement(rawTarget);if(!target)return null;const note=target.closest?.('.stickynote');if(note&&!target.closest?.('button,input,select,textarea,[contenteditable="true"]')&&(target.closest?.('[data-note-drag-handle]')||target.closest?.('[data-note-resize]'))){const resizeHandle=target.closest?.('[data-note-resize]'),binding=noteRuntime?.motionBinding(note.dataset.noteId,note,{edge:resizeHandle?.dataset.noteResize||null});if(binding){const originalCommit=binding.commit;binding.commit=receipt=>{originalCommit?.(receipt);api.syncNoteFromCanonical?.(note.dataset.noteId);api.renderNotes()};return binding}}const ops=target.closest?.('.operational-host'),owner=wave4Assembly?.operationalSession,resize=target.closest?.('[data-operational-resize]'),drag=target.closest?.('[data-operational-drag]');if(ops&&ops.dataset.operationalMotionOwner!=='OperationalTerminalHost'&&owner&&(resize||drag)){const active=owner.activeTab?.();if(!active)return null;const binding=owner.motionBinding(active.presentationId,ops,{resizeEdge:resize?.dataset.operationalResize||null});if(binding){const originalCommit=binding.commit;binding.commit=receipt=>{originalCommit?.(receipt);operational?.render?.()};return binding}}return null});
if(consumer==='runs'||consumer!=='library'&&noteRuntime){document.addEventListener('pointerdown',e=>motion.down(e),true);document.addEventListener('pointermove',e=>motion.move(e),true);document.addEventListener('pointerup',e=>motion.up(e),true)}
document.addEventListener('pointercancel',()=>motion.cancel(),true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&motion.cancel()){e.preventDefault();e.stopImmediatePropagation()}},true);

const commandStringField=(payload:unknown,key:string):string|undefined=>{if(!payload||typeof payload!=='object'||!(key in payload))return undefined;const value=payload[key];return typeof value==='string'?value:undefined;};
const reg=(id,owner,label,run,available:SemanticCommand['available']=()=>true)=>{const command=registry.register(id,owner,label,run);commandBus.commands.get(command.id).available=available;return command;};
if(consumer!=='library')reg('note.new',structured?'StructuredNoteBindingSeam':'WorkspaceNoteBindingSeam','New linked note',payload=>{const id=`note-${crypto.randomUUID()}`;const binding=structured&&(consumer!=='learn'||learn.sourceAvailable)?structured.bindNote({blockId:payload?.context?.blockId||api.state.editor?.selectedBlock||null,route:`PERSONAL:CEP/${consumer}`}):{documentId:undefined,blockId:null,route:`PERSONAL:CEP/${consumer}`};api.state.notes[id]={id,title:'',binding:{...binding,domainRef:structured&&(consumer!=='learn'||learn.sourceAvailable)?{surface:consumer,objectId:structured.identity().id}:genericDomainRef()},working:{blocks:[{id:`note-block-${crypto.randomUUID()}`,type:'paragraph',html:'',dir:'auto'}],dirty:false},window:{closed:false}};api.openNote(id);return api.state.notes[id]});
else reg('note.new','StructuredNoteContentAdapter',T('ملاحظة مرتبطة جديدة','New linked note'),payload=>{const id=api.createNote(payload?.invoker,payload?.context||null);return api.state.notes[id];});
reg('foundation.palette','foundation.commands','Commands / الأوامر',payload=>workspace.openCommandPalette(payload));
reg('foundation.settings','SettingsCenterOwner','Settings / التفضيلات',()=>wave4Assembly?.openSettings(document.activeElement)||{ok:false,code:'SETTINGS_CENTER_NOT_READY'});
reg('foundation.focus','foundation.focus','Focus / التركيز',()=>workspace.toggleFocus());
reg('foundation.workspaceView','WorkspaceFoundation','Workspace view / عرض مساحة العمل',payload=>workspace.openWorkspaceView(payload.invoker||document.activeElement));
reg('foundation.left','foundation.workspace','Structure pane / البنية',()=>api.togglePane('left'));
reg('foundation.right','foundation.workspace','Context pane / السياق',()=>api.togglePane('right'));
reg('foundation.bottom','foundation.workspace','History shelf / السجل',()=>{const integrated=wave3Assembly?.toggleBottom({invoker:document.activeElement,reason:'foundation.bottom'});if(integrated)return integrated;api.state.surface.bottomOpen=!api.state.surface.bottomOpen;api.renderBottom();return api.state.surface.bottomOpen});
reg('foundation.note','foundation.notes','New linked note / ملاحظة مرتبطة',()=>api.Commands.execute('note.new',{context:{surfaceKey:'main',blockId:api.state.editor?.selectedBlock||null},invoker:document.activeElement}));
reg('note.open','NotesWorkingState','Open existing note',p=>api.openNote(commandStringField(p,'noteId'),true),p=>!!api.state.notes[commandStringField(p,'noteId')]||'Choose an existing note');

reg('foundation.notes','foundation.notes','Notes / الملاحظات',()=>notesManager?.quick());
// Recovery choices belong to a document activation, not to an incidental save ACK.
// Pin actual working content at display/selection; the adapter retains its own
// stricter asynchronous digest, base-revision and mutation fences.
const recoveryTarget=()=>{
  const identity=structured.identity(),owner=structured.transactionOwner;
  const activation=owner.activeDocumentGeneration,snapshot=owner.readonlySnapshot(identity.id);
  const active=()=>owner.activeDocumentGeneration===activation&&structured.identity().id===identity.id;
  return {identity,active,working:()=>active()&&structured.identity().workingRevision===identity.workingRevision&&owner.readonlySnapshot(identity.id)===snapshot,base:()=>active()&&structured.identity().committedRevision===identity.committedRevision};
};

 // Discover the actual current document on every invocation, not the page's
 // startup draft. Opening and final revalidation are metadata-only.
let recoveryListGeneration=0;
const storedDraftAccess=()=>!!structured&&!!persistenceClient&&structured.persistence?.client===persistenceClient&&!structured.readOnly;
const draftStampFields=['document_id','base_revision_id','working_revision','dirty','autosaved_at','storage_digest','current_revision_id','base_content_sha256'];
const sameDraftStamp=(a,b)=>!!a&&!!b&&draftStampFields.every(key=>a[key]===b[key]);
const compatibleDraftStamp=(row,identity)=>!!row?.dirty&&row.document_id===identity.id&&row.base_revision_id===identity.committedRevision&&row.current_revision_id===identity.committedRevision&&Number.isSafeInteger(row.working_revision)&&/^[a-f0-9]{64}$/.test(row.storage_digest||'')&&/^[a-f0-9]{64}$/.test(row.base_content_sha256||'');
if(structured&&persistenceClient){
  reg('foundation.resumeDraft','StructuredPersistenceConsumerBinding',T('استئناف المسودة المحفوظة','Resume stored draft'),async()=>{
    if(!storedDraftAccess())return {ok:false,code:'DRAFT_PROVIDER_OR_EDIT_UNAVAILABLE'};
    const target=recoveryTarget(),listGeneration=++recoveryListGeneration,dialog=document.querySelector<HTMLElement>('#foundationDialog');
    const priorContent=dialog?.querySelector('.dialogbody')?.firstChild,wasHidden=dialog?.hidden;
    const stillOpening=()=>storedDraftAccess()&&target.active()&&listGeneration===recoveryListGeneration&&dialog?.hidden===wasHidden&&dialog?.querySelector('.dialogbody')?.firstChild===priorContent;
    let receipt;try{receipt=await persistenceClient.readDraftMetadata(target.identity.id)}catch{receipt={ok:false};}
    if(!stillOpening())return {ok:false,code:'DRAFT_TARGET_CHANGED'};
    if(receipt?.ok!==true||receipt.metadataOnly!==true){workspace.status(T('تعذر قراءة المسودة المحفوظة.','Unable to read the stored draft.'),'error');return {ok:false,code:receipt?.code||'DRAFT_PROVIDER_UNAVAILABLE'};}
    let draft=receipt.draft;
    if(!draft?.dirty){workspace.dialog(T('مسودة عمل محفوظة','Stored working draft'),'<p data-resume-empty>'+T('لا توجد مسودة عمل محفوظة لهذا المستند.','No stored working draft for this document.')+'</p>',{safeOutside:true});return {ok:true,status:'NO_STORED_DRAFT'};}
    if(!compatibleDraftStamp(draft,structured.identity())){workspace.status(T('المسودة تخص نسخة محفوظة أخرى. بقي محتواها محفوظًا.','The stored draft belongs to a different saved version. Its content is retained.'),'info');return {ok:false,code:'DRAFT_BASE_REVISION_STALE'};}
    let selectedTarget=recoveryTarget();
    const description=row=>T('نسخة العمل المحفوظة','Stored working version')+' · '+String(row.autosaved_at||'');
    workspace.dialog(T('مسودة عمل محفوظة','Stored working draft'),'<p data-resume-description>'+esc(description(draft))+'</p><p>'+T('النسخة المحفوظة تبقى مستقلة. الاستئناف لا ينفذ Save.','Committed content remains separate. Resume does not execute Save.')+'</p><button class="btn" data-resume-working>'+T('استئناف كمسودة','Resume as working')+'</button><output data-resume-status role="status"></output>',{onMount:(root:HTMLElement)=>{
      const control=root.querySelector<HTMLButtonElement>('[data-resume-working]'),status=root.querySelector<HTMLOutputElement>('[data-resume-status]');
      const retained=()=>T('بقيت تعديلاتك الأحدث. اختر الاستئناف مرة أخرى إن أردت استبدال مسودة العمل.','Newer edits are retained. Select Resume again to replace the working draft.');
      const failure=()=>T('تعذر قراءة المسودة. حاول مرة أخرى.','Unable to read the stored draft. Try again.');
      const changed=row=>{
        if(!row?.dirty){status.textContent=T('لم تعد هناك مسودة محفوظة لهذا المستند.','There is no longer a stored draft for this document.');return;}
        if(!compatibleDraftStamp(row,structured.identity())){status.textContent=T('المسودة تخص نسخة محفوظة أخرى. بقي محتواها محفوظًا.','The stored draft belongs to a different saved version. Its content is retained.');return;}
        draft=Object.fromEntries(draftStampFields.map(key=>[key,row[key]]));selectedTarget=recoveryTarget();
        root.querySelector('[data-resume-description]')?.replaceChildren(document.createTextNode(description(draft)));
        status.textContent=T('توجد مسودة محفوظة أحدث. اختر الاستئناف لتأكيدها.','The stored draft changed. Select Resume to confirm this version.');
      };
      control.onclick=async()=>{
        const dialogIsCurrent=()=>control.isConnected&&!root.hidden;
        if(control.disabled||!dialogIsCurrent())return;
        if(!target.active()||!storedDraftAccess()){workspace.closeDialog();return;}
        if(!selectedTarget.working()){selectedTarget=recoveryTarget();status.textContent=retained();return;}
        const attempt=recoveryTarget();control.disabled=true;status.textContent='';
        const currentAttempt=()=>{
          if(!dialogIsCurrent())return false;
          if(!target.active()||!storedDraftAccess()){workspace.closeDialog();return false;}
          if(!attempt.working()){selectedTarget=recoveryTarget();status.textContent=retained();return false;}
          return true;
        };
        try{
          const result=await persistenceClient.readDraft(attempt.identity.id);
          if(!currentAttempt())return;
          if(result?.ok!==true){status.textContent=failure();return;}
          const stored=result.draft;
          if(!compatibleDraftStamp(stored,structured.identity())||!sameDraftStamp(draft,stored)){changed(stored);return;}
          if(stored.document?.id!==attempt.identity.id||await verifyStoredDocumentDigest({document:stored.document,digest:stored.content_sha256})!=='MATCH'){if(dialogIsCurrent())status.textContent=T('تعذر التحقق من المسودة المحفوظة.','The stored draft could not be verified.');return;}
          if(!currentAttempt())return;
          // A provider draft can change while its full body is being verified.
          // Revalidate the exact storage stamp, not a second full document.
          const latest=await persistenceClient.readDraftMetadata(attempt.identity.id);
          if(!currentAttempt())return;
          if(latest?.ok!==true||latest.metadataOnly!==true){status.textContent=failure();return;}
          if(!compatibleDraftStamp(latest.draft,structured.identity())||!sameDraftStamp(stored,latest.draft)){changed(latest.draft);return;}
          const applied=structured.transact('provider.draft.resume',working=>applyStoredStructuredContent(working,stored.document),{source:'StructuredPersistenceConsumerBinding'});
          if(applied?.ok!==true)throw Error(applied?.status||'DRAFT_RESUME_REJECTED');
          workspace.closeDialog();api.renderSurface('main');
        }catch(error){if(dialogIsCurrent()){status.textContent=T('تعذر استئناف المسودة. حاول مرة أخرى.','Unable to resume the draft. Try again.');status.dataset.code=String(error?.message||error);}}
        finally{if(dialogIsCurrent())control.disabled=false;}
      };
    }});
    return {ok:true,status:'DRAFT_RESUME_AVAILABLE'};
  },storedDraftAccess);
  if(initialStoredDraftAvailable)workspace.status(T('توجد مسودة محفوظة؛ استخدم أمر استئناف المسودة.','A stored draft is available. Use Resume stored draft.'),'info');
}
if(structured&&persistenceClient)reg('foundation.recovery','StructuredPersistenceConsumerBinding','Recover working document / استرداد مستند العمل',async()=>{
  if(!storedDraftAccess())return {ok:false,status:'RECOVERY_PROVIDER_OR_EDIT_UNAVAILABLE'};
  const requested=recoveryTarget(),listGeneration=++recoveryListGeneration,dialog=document.querySelector<HTMLElement>('#foundationDialog');
  const previousDialogContent=dialog?.querySelector('.dialogbody')?.firstChild,dialogWasHidden=dialog?.hidden;
  const receipt=await structured.persistence.listRecovery();
  if(listGeneration!==recoveryListGeneration||dialog?.hidden!==dialogWasHidden||dialog?.querySelector('.dialogbody')?.firstChild!==previousDialogContent||!requested.active())
    return {ok:false,status:'RECOVERY_TARGET_CHANGED'};
  if(!receipt?.ok){workspace.status(T('الاسترداد غير متاح','Recovery unavailable'),'error');return receipt;}
  const records=receipt.recovery||[];
  const body=records.length?records.map(record=>'<p><bdi dir="ltr">'+esc(record.created_at||record.recovery_id)+'</bdi> <button class="btn" data-provider-recovery="'+esc(record.recovery_id)+'">'+T('استعادة كمسودة عمل','Restore as working')+'</button></p>').join(''):'<p>'+T('لا توجد نقاط استرداد.','No recovery points.')+'</p>';
  workspace.dialog(T('نقاط الاسترداد','Recovery points'),body+'<output data-provider-recovery-status role="status"></output>',{safeOutside:true,onMount:(root:HTMLElement)=>{
    const buttons=[...root.querySelectorAll<HTMLButtonElement>('[data-provider-recovery]')],status=root.querySelector<HTMLOutputElement>('[data-provider-recovery-status]');
    let selectedTarget=recoveryTarget();
    const setDisabled=disabled=>buttons.forEach(control=>control.disabled=disabled);
    const retained=()=>T('بقيت تعديلاتك الأحدث. اختر نقطة الاسترداد مرة أخرى إذا أردت استعادتها.','Newer edits are retained. Select the recovery point again to restore it.');
    for(const button of buttons)button.onclick=async()=>{
      const dialogIsCurrent=()=>button.isConnected&&!root.hidden;
      if(button.disabled||!dialogIsCurrent())return;
      if(!requested.active()){workspace.closeDialog();return;}
      // An actual newer edit since the choices were displayed needs a new
      // deliberate selection. An ACK-only change does not stale the list.
      if(!selectedTarget.working()){selectedTarget=recoveryTarget();status.textContent=retained();status.dataset.code='RECOVERY_NEWER_EDIT_RETAINED';return;}
      const attempt=recoveryTarget();
      setDisabled(true);status.textContent='';delete status.dataset.code;
      try{
        const result=await structured.persistence.restorePersistedRecoveryAsWorking(button.dataset.providerRecovery,{isCurrent:()=>dialogIsCurrent()&&requested.active()});
        if(!dialogIsCurrent())return;
        if(!requested.active()){workspace.closeDialog();return;}
        if(result.ok){
          workspace.closeDialog();api.applyPreferenceSnapshot({preferences:preferences.values()});
          workspace.status(T('استُعيدت نقطة الاسترداد كمسودة عمل.','Recovery point restored as working changes.'),'info');
        }else{
          status.dataset.code=String(result.status||'RECOVERY_UNAVAILABLE');
          if(result.status==='RECOVERY_TARGET_CHANGED'){
            // Keep the dialog usable after a true concurrent edit; never
            // automatically replay a destructive restore with a new target.
            const changedWorking=!attempt.working(),changedBase=!attempt.base();selectedTarget=recoveryTarget();
            status.textContent=changedWorking?retained():changedBase?T('تغيرت النسخة المحفوظة؛ اختر نقطة استرداد متوافقة.','The saved version changed. Choose a compatible recovery point.'):T('لم تُنفذ الاستعادة؛ يمكنك المحاولة مجددًا.','Restore was not applied. You can try again.');
          }else if(result.status==='RECOVERY_BASE_REVISION_STALE')status.textContent=T('هذه النقطة تخص نسخة محفوظة أقدم. بقي محتواها محفوظًا.','This point belongs to an older saved version. Its content is retained.');
          else status.textContent=T('تعذرت الاستعادة. حاول مرة أخرى.','Restore failed. Try again.');
        }
      }catch(error){if(dialogIsCurrent()){status.dataset.code=String(error?.message||error);status.textContent=T('تعذرت الاستعادة. حاول مرة أخرى.','Restore failed. Try again.');}}
      finally{if(dialogIsCurrent())setDisabled(false);}
    };
  }});
  return receipt;
},storedDraftAccess);
reg('foundation.theme','foundation.preferences','Cycle theme',()=>{const themes=['dark-blue','notion-dark','light'],now=preferences.resolve('theme').preferredValue;preferences.setMany({themeBehavior:'manual',theme:themes[(themes.indexOf(now)+1)%3]},workspace.scope);workspace.applyPreferences()});
reg('foundation.guidance','foundation.preferences','Guidance / الإرشادات',()=>{preferences.set('guidance',!preferences.resolve('guidance').preferredValue,workspace.scope);workspace.applyPreferences()});
reg('foundation.context','foundation.actions','Context Actions',()=>workspace.menu([...registry.commands.keys()].filter(id=>!id.endsWith('context')),innerWidth/2,150));
// Learn presentation and command ownership are composed centrally by surfaces/learn/** via mountM0ControllerComposition.
let stage=null,view='topology',recorded=null;
const isSpatial=['visualize','enterprise','runs'].includes(consumer);
if(isSpatial||consumer==='golden'){
 document.querySelector<HTMLElement>('#centerPane .docscroll').hidden=true;document.querySelector<HTMLElement>('#centerPane .docscroll').setAttribute('aria-hidden','true');document.querySelector<HTMLElement>('#centerPane .docscroll').inert=true;document.querySelector('#topBanner .badge').textContent=consumer==='runs'?'Simulation':consumer==='enterprise'?'W03 v3.4':consumer==='visualize'?'Representation':'Harness';document.querySelector('#topBanner .lock span')?.replaceChildren(document.createTextNode('Local working state'));document.querySelector('#topBanner').setAttribute('aria-label','Current work');document.querySelector('#centerPane').setAttribute('aria-label','Main workspace');document.querySelector('.toolbar').setAttribute('aria-label','Workspace toolbar');
 stage=document.createElement('div');stage.className='foundation-stage';stage.id='foundationStage';document.querySelector('#centerPane').append(stage);
 document.querySelector('#topBanner .title')?.replaceChildren(document.createTextNode(consumer==='runs'?'Run · Internal simulation':consumer==='enterprise'?'Enterprise · Local draft':consumer==='visualize'?'Knowledge relationships':'Golden Foundation Harness'));
}
function ensureRunOperationalContextProvider(){
 if(consumer!=='runs'||!simulation||!wave3Assembly?.contextInspector)return null;
 const id='operational-spatial-context';
 if(!runOperationalContextProvider)runOperationalContextProvider=defineContextDescriptorProvider({id,family:'operational',owner:'RunsOperationalContextProjection',isApplicable:()=>spatial?.model?.selection?.size>0,describe:()=>{const ids=[...spatial.model.selection],nodes=ids.map(value=>spatial.model.nodes.find(node=>node.id===value)).filter(Boolean),event=simulation.events.at(-1),descriptor=simulation.descriptor();return {id:`runs:${simulation.runId}:${ids.join('+')}:event-${event?.sequence||0}`,providerId:id,family:'operational',subject:ids.length===1?(nodes[0]?.label||ids[0]):`${ids.length} selected objects`,eyebrow:'Runs context / سياق التشغيل',summary:`Run ${simulation.runId} · ${simulation.run.lifecycle} · ${event?.output||'No live command events'}`,domainOwner:`${descriptor.id} + ${relations?.owner||'W03RunDomain.RecordedTopology'}`,revisionToken:`selection:${ids.join('+')}|event:${event?.sequence||0}|relations:${relations?.version||0}`,lenses:[{id:'runtime',label:'Runtime',tabs:[{id:'current',label:'Current',fields:[{id:'run-id',label:'Run',value:simulation.runId,technical:true},{id:'run-lifecycle',label:'Lifecycle',value:simulation.run.lifecycle,technical:true},{id:'event-sequence',label:'Latest event sequence',value:event?.sequence||0,technical:true},{id:'latest-event',label:'Latest event',value:event?.output||'No live command events',technical:true},...nodes.flatMap((node,index)=>[{id:`object-${index+1}`,label:node.label,value:node.id,technical:true},{id:`state-${index+1}`,label:'State',value:node.status||'Representation',technical:true}])]}]},{id:'relations',label:'Relations',tabs:[{id:'canonical',label:'Canonical',fields:[{id:'relation-owner',label:'Owner',value:relations?.owner||'W03RunDomain.RecordedTopology',technical:true},{id:'relation-version',label:'Version',value:relations?.version||0,technical:true}]}]}]};}});
 if(!wave3Assembly.contextInspector.providerIds().includes(id))wave3Assembly.contextInspector.registerProvider(runOperationalContextProvider);
 return id;
}
function refreshRunOperationalContext(){const id=ensureRunOperationalContextProvider();if(!id)return false;const activated=wave3Assembly.contextInspector.activate(id,{});if(!activated.ok)return false;const legacy=document.querySelector<HTMLElement>('#domainContext');if(legacy)legacy.hidden=true;wave3Assembly.renderContext();return true;}
function updateDomainContext(){if(!spatial)return;relationUI?.refresh();document.querySelectorAll<HTMLButtonElement>('[data-foundation-command]').forEach(b=>{if(registry.commands.has(b.dataset.foundationCommand)){const a=registry.availability(b.dataset.foundationCommand);b.disabled=!a.enabled;b.title=a.reason}});const ids=[...spatial.model.selection],nodes=ids.map(id=>spatial.model.nodes.find(node=>node.id===id)).filter(Boolean);const provider=new ContextDescriptorProvider(simulation?'operational-spatial-context':'spatial-context',()=>({eyebrow:'Selection / التحديد',subject:`${ids.length} object(s)`,summary:simulation?`Run ${simulation.runId} · ${simulation.run.lifecycle} · ${simulation.events.at(-1)?.output||'No live command events'}`:'Canonical relationship workspace',fields:nodes.flatMap(node=>[{label:node.label,value:node.id,technical:true},{label:'State',value:node.status||'Representation'}]),actions:[{id:'spatial.connect',label:'Connect'},{id:'relation.edit',label:'Edit Relationship'},{id:'relation.undo',label:'Undo relation'},{id:'relation.redo',label:'Redo relation'},...(consumer==='runs'?[{id:'OPEN_TERMINAL',label:'Open terminal'}]:[]),{id:'foundation.note',label:'Add linked note'}],owner:`${relations?.owner} · version ${relations?.version}`,details:{label:'Canonical relationships',value:relations?.records||[]}}));if(wave3Assembly)wave3Assembly.refreshContext();else workspace.inspectorDescriptor(provider);if(wave3Assembly&&simulation)refreshRunOperationalContext();}
function renderDomainView(){
const runsPresentation=consumer==='runs'?cepRuntimeWindow.CEPFoundation?.m0Composition?.presentation:null;
if(consumer==='runs')stage.dataset.runsRecordedView=String(view==='recorded');
if(runsPresentation&&view==='recorded'){
 spatial?.setActiveMode('recorded');operational?.setReadOnly(true,{render:true});
 const body=stage.querySelector('#domainView')||stage.__runsPreserved?.domainView,center=stage.querySelector('[data-runs-center]');
 if(body&&center){const ar=document.documentElement.lang==='ar';body.innerHTML=`<h2>${ar?'المحاكاة المسجّلة · للقراءة فقط':'Recorded simulation · Read only'}</h2><p>${ar?'بيانات مسجّلة من المحاكاة الداخلية؛ هذا العرض لا ينفذ أوامر ولا يمثل نتيجة مختومة.':'Recorded InternalSimulation data; this view executes no commands and does not represent a sealed Result.'}</p><pre dir="ltr">${esc(JSON.stringify(recorded,null,2))}</pre>`;body.hidden=false;body.inert=false;body.style.display='';body.removeAttribute('aria-hidden');center.replaceChildren(body);}
 workspace.refreshToolbar();return;
}
if(spatial)spatial.setActiveMode(view==='recorded'?'recorded':consumer==='runs'?'live':'author');if(operational)operational.setReadOnly(view==='recorded',{render:false});const body=stage.querySelector('#domainView');const graph=stage.querySelector('#spatialHost');graph.hidden=view!=='topology';body.hidden=view==='topology';stage.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));if(view==='table'){body.innerHTML=`<table class="domain-table"><thead><tr><th>Object</th><th>ID</th><th>State</th><th>Action</th></tr></thead><tbody>${spatial.model.nodes.map(n=>`<tr><td>${esc(n.label)}</td><td>${esc(n.id)}</td><td>${esc(n.status||'Representation')}</td><td><button class="btn" data-select-object="${n.id}">Inspect</button></td></tr>`).join('')}</tbody></table>`;body.querySelectorAll('[data-select-object]').forEach(b=>b.onclick=event=>{spatial.model.select(b.dataset.selectObject);updateDomainContext();api.setPaneState('right','open')})}if(view==='history'){body.innerHTML=`<h2>${consumer==='runs'?'Simulation event history':'Representation history'}</h2><pre>${esc(JSON.stringify(simulation?.events||{undoDepth:spatial.model.history.length,edges:spatial.model.edges},null,2))}</pre>`}if(view==='recorded'){body.innerHTML=`<h2>Recorded result · Read only</h2><p>Captured ${recorded?.events.length||0} events. This view does not execute commands.</p><pre>${esc(JSON.stringify(recorded,null,2))}</pre>`}if(operational)operational.render();updateDomainContext();if(runsPresentation){runsPresentation.refresh();workspace.refreshToolbar();}}
if(isSpatial){
 if(consumer==='runs'){simulation=new W03V34RunsAdapter({production:true});await simulation.bindWorkingPersistence(new DomainWorkingStateClient('runs'));}
 if(consumer==='enterprise'){const client=new DomainWorkingStateClient('enterprise'),stateId=new URLSearchParams(location.search).get('enterpriseStateId')||'current';let receipt;try{receipt=await client.readWorking(stateId);if(stateId!=='current'&&!receipt.payload)throw Error('ENTERPRISE_STATE_NOT_FOUND')}catch(error){receipt={ok:false,error:error.message}}relations=createEnterpriseAdapter({fixture:false,workingState:receipt.payload||null});relations.workingPersistence=client;relations.workingReceipt=receipt;relations.workingStateId=stateId;}
 const nodes=relations?relations.nodes:simulation?simulation.devices.map((d,i)=>({id:d.id,label:d.name,x:80+i*210,y:120+(i%2)*130,status:d.up===null?'NOTE':d.up?'UP':'DOWN'})):[];
 const edges=relations?relations.project():simulation?simulation.production?[]:[{id:'edge-1',source:'DEV-WEB-01',target:'DEV-DB-01',type:'RECORDED_PATH',direction:'directed'},{id:'edge-2',source:'DEV-DB-01',target:'DEV-SIEM-01',type:'RECORDED_TELEMETRY',direction:'directed'}]:[];
 if(!capabilities.capabilities.has('RELATION_AUTHOR'))capabilities.register('RELATION_AUTHOR',relations?.owner||'RelationDomainAdapter',()=>!relations?.readOnly||'Relationship source is recorded/read-only');
 if(simulation&&!capabilities.capabilities.has('OPEN_TERMINAL'))capabilities.register('OPEN_TERMINAL',simulation.descriptor().id,p=>view==='recorded'?'Recorded Results are read only':simulation.capable(p.objectId)?true:'Select a terminal-capable device');
 if(!relations)relations=new RelationDomainAdapter({owner:simulation?'W03RunDomain.RecordedTopology':'VisualizeDomain.CanonicalProjection',nodes,relations:edges,readOnly:!!simulation||consumer==='visualize'});
   stage.innerHTML=`<header class="domain-heading"><strong>${consumer==='runs'?'Internal simulation':'Relationship workspace'}</strong><button class="btn" data-view="topology">Topology</button><button class="btn" data-view="table">Objects</button><button class="btn" data-view="history">History</button>${consumer==='runs'?'<button class="btn" data-view="recorded">Recorded result</button>':''}</header><div id="spatialHost" class="spatial-host"></div><div id="domainView" class="domain-readonly" hidden></div><div id="operationalHost" hidden></div>`;
 spatial=new SpatialView(stage.querySelector('#spatialHost'),nodes,edges,{select:()=>updateDomainContext(),context:(x,y)=>workspace.menu(['spatial.fit','spatial.connect','relation.edit','spatial.align','spatial.distribute',...(simulation?['OPEN_TERMINAL']:[]),'foundation.note'],x,y),open:id=>{if(simulation?.capable(id))api.Commands.execute('OPEN_TERMINAL',{deviceId:id,route:'canvas-doubleclick'});else updateDomainContext()},relation:id=>{relationUI.selectEdge(id);api.Commands.execute('relation.edit',{id,route:'canvas-relation'});},edgeSelect:id=>relationUI?.selectEdge(id),change:()=>relationUI?.refresh()});
 reg('spatial.fit','SpatialInteractionKernel','Fit',()=>spatial.fit());reg('spatial.zoomIn','SpatialInteractionKernel','＋',()=>spatial.zoom(1.25));reg('spatial.zoomOut','SpatialInteractionKernel','−',()=>spatial.zoom(.8));
 relationUI=new RelationInteraction(workspace,spatial,relations,()=>{updateDomainContext();if(view!=='topology')renderDomainView()});
 reg('spatial.align','SpatialInteractionKernel','Align',()=>{const ok=spatial.model.align('y',spatial.callbacks.historyScope?.());spatial.render();if(ok)spatial.callbacks.change?.();return {ok:ok===true,code:ok===true?'SPATIAL_ALIGNED':'SPATIAL_ALIGNMENT_REJECTED'}},()=>spatial.model.geometryMutationAvailability({minimumSelection:2,action:'spatial.align'}));
 reg('spatial.distribute','SpatialInteractionKernel','Distribute',()=>{const ok=spatial.model.distribute('x',spatial.callbacks.historyScope?.());spatial.render();if(ok)spatial.callbacks.change?.();return {ok:ok===true,code:ok===true?'SPATIAL_DISTRIBUTED':'SPATIAL_DISTRIBUTION_REJECTED'}},()=>spatial.model.geometryMutationAvailability({minimumSelection:3,action:'spatial.distribute'}));
 reg('spatial.undo','SpatialInteractionKernel','Undo view change',()=>{const ok=spatial.model.undo(spatial.callbacks.historyScope?.());spatial.render();if(ok)spatial.callbacks.change?.();return {ok:ok===true,code:ok===true?'SPATIAL_HISTORY_APPLIED':'SPATIAL_HISTORY_UNAVAILABLE'}},()=>spatial.model.geometryMutationAvailability({action:'spatial.undo'}));reg('spatial.redo','SpatialInteractionKernel','Redo view change',()=>{const ok=spatial.model.redo(spatial.callbacks.historyScope?.());spatial.render();if(ok)spatial.callbacks.change?.();return {ok:ok===true,code:ok===true?'SPATIAL_HISTORY_APPLIED':'SPATIAL_HISTORY_UNAVAILABLE'}},()=>spatial.model.geometryMutationAvailability({action:'spatial.redo'}));
 stage.querySelectorAll('[data-view]').forEach(b=>{reg('view.'+b.dataset.view,'WorkspaceView',b.textContent,()=>{view=b.dataset.view;if(view==='recorded')recorded=simulation.recorded();renderDomainView()});b.onclick=()=>api.Commands.execute('view.'+b.dataset.view,{route:'view-switcher'})});
 if(simulation){
  const update=()=>{for(const n of spatial.model.nodes){const d=simulation.devices.find(d=>d.id===n.id);n.status=d.up===null?'NOTE':d.up?'UP':'DOWN'}spatial.render();renderDomainView()};
  const providerId=simulation.descriptor().id,owner=()=>wave4Assembly?.operationalSession,activeTab=()=>owner()?.activeTab?.()||null;
  const renderOperational=options=>{if(operational)return operational.render(options);return null};
  reg('OPEN_TERMINAL',providerId,'Open terminal',p=>{const id=commandStringField(p,'deviceId')||[...spatial.model.selection][0],session=simulation.open(id),tab=wave4Assembly?.attachRuntimeSession(session);if(!tab)throw Error('OPERATIONAL_SESSION_OWNER_UNAVAILABLE');operational?.captureReturnFocus(p.invoker||document.activeElement);renderOperational({focusInput:tab.presentationId});return tab},p=>capabilities.inspect('OPEN_TERMINAL',{objectId:commandStringField(p,'deviceId')||[...spatial.model.selection][0]}).enabled||capabilities.inspect('OPEN_TERMINAL',{objectId:commandStringField(p,'deviceId')||[...spatial.model.selection][0]}).reason);
  reg('runtime.input',providerId,'Send runtime input',p=>{const tab=p.presentationId?owner()?.tab(p.presentationId):activeTab(),sessionId=p.sessionId||p.runtimeSessionId||tab?.runtimeSessionId;if(!sessionId)throw Error('LIVE_RUNTIME_SESSION_REQUIRED');const receipt=simulation.input(sessionId,p.command,p.invocationId);update();return receipt},p=>view!=='recorded'&&simulation.connected!==false&&(!!(commandStringField(p,'sessionId')||commandStringField(p,'runtimeSessionId')||commandStringField(p,'presentationId')||activeTab()))||'Live session required');
  reg('runtime.disconnect',providerId,'Disconnect provider',()=>{simulation.disconnect();update();return simulation.descriptor()},()=>view!=='recorded'||'Recorded Results are read only');
  reg('runtime.reconnect',providerId,'Reconnect session',()=>{const tab=activeTab();if(!tab)throw Error('LIVE_RUNTIME_SESSION_REQUIRED');const session=simulation.reconnect(tab.runtimeSessionId);update();return session},()=>view!=='recorded'&&!!activeTab()||'Live session required');
  reg('session.dock','OperationalSessionOwner','Dock',()=>{owner().setLayout('single');owner().setPlacement('bottom');return renderOperational({focusTab:activeTab()?.presentationId||null})},()=>!!activeTab()||'Open a runtime session first');
  reg('session.float','OperationalSessionOwner','Float',()=>{owner().setLayout('single');owner().setPlacement('floating');return renderOperational({focusTab:activeTab()?.presentationId||null})},()=>!!activeTab()||'Open a runtime session first');
  reg('session.split','OperationalSessionOwner','Split',()=>{owner().setPlacement('bottom');owner().setLayout('split');return renderOperational({focusTab:activeTab()?.presentationId||null})},()=>owner()?.tabsSnapshot().length>=2||'Open a second runtime session before split view.');
  reg('session.minimize','OperationalSessionOwner','Minimize',()=>{const o=owner();if(o.snapshot().chrome.lifecycle==='minimized')o.restoreChrome();else o.minimizeChrome();return renderOperational({focusTab:activeTab()?.presentationId||null})},()=>!!activeTab()||'Open a runtime session first');
  reg('session.close','OperationalSessionOwner','Close session presentation',()=>operational?.closePresentation(),()=>!!activeTab()||'Open a runtime session first');
  reg('session.tab-left','OperationalSessionOwner','Move selected tab left',()=>{const tab=activeTab();owner().reorderTab(tab.presentationId,-1);return renderOperational({focusTab:tab.presentationId})},()=>!!activeTab()||'Open a runtime session first');
  reg('session.tab-right','OperationalSessionOwner','Move selected tab right',()=>{const tab=activeTab();owner().reorderTab(tab.presentationId,1);return renderOperational({focusTab:tab.presentationId})},()=>!!activeTab()||'Open a runtime session first');
  reg('session.select','OperationalSessionOwner','Select session',p=>{owner().selectTab(commandStringField(p,'id')||commandStringField(p,'presentationId'));return renderOperational({focusTab:commandStringField(p,'id')||commandStringField(p,'presentationId')})},p=>!!owner()?.tab(commandStringField(p,'id')||commandStringField(p,'presentationId'))||'Choose a session');
  reg('session.detach','OperationalSessionOwner','Close visible tab',p=>{const id=commandStringField(p,'id')||commandStringField(p,'presentationId'),tab=owner()?.tab(id);owner().closeTab(id);renderOperational({focusTab:activeTab()?.presentationId||null});return {presentationId:id,runtimeSessionId:tab?.runtimeSessionId,providerSessionPreserved:true}},p=>!!owner()?.tab(commandStringField(p,'id')||commandStringField(p,'presentationId'))||'Choose a session');
  reg('session.geometry','OperationalSessionOwner','Move / Resize',()=>{const o=owner(),g=o.snapshot().chrome.geometry;return workspace.dialog('Window position and size',`<form id="geometryForm">${Object.entries(g).map(([k,v])=>`<label>${k}<input name="${k}" type="number" value="${v}"></label>`).join('')}<button class="btn">Apply</button></form>`,{onMount:bd=>bd.querySelector('form').onsubmit=e=>{e.preventDefault();const f=e.target,next={};for(const k of Object.keys(g))next[k]=Number(f.elements[k].value);o.setGeometry(next);workspace.closeDialog();renderOperational({focusTab:activeTab()?.presentationId||null})}})},()=>owner()?.snapshot().chrome.placement==='floating'||'Float the session presentation first');
  for(const action of ['pause','resume'])reg('runs.'+action,'W03V34RunsAdapter',action+' run',()=>{simulation.lifecycle(action);update()},()=>view!=='recorded'&&(action==='pause'?simulation.run.lifecycle==='RUNNING':simulation.run.lifecycle==='PAUSED')||'Run lifecycle does not allow this operation');
  const initialDevice=simulation.devices.find(device=>simulation.capable(device.id))||simulation.devices[0];
  if(initialDevice)spatial.model.select(initialDevice.id);
 }
 workspace.toolbar(['spatial.fit','spatial.zoomIn','spatial.zoomOut','spatial.connect',...(simulation?['OPEN_TERMINAL']:[])]);
 const left=document.querySelector<HTMLElement>('#leftPane .pbody');left.innerHTML=consumer==='enterprise'?'':`<h3>Workspace views</h3>${['topology','table','history',...(simulation?['recorded']:[])].map(v=>button('view.'+v,v)).join('')}<h3>Objects</h3><div id="objectList">${nodes.map(n=>`<button class="btn object-entry" data-object="${n.id}">${esc(n.label)}</button>`).join('')}</div>`;
 left.querySelectorAll<HTMLButtonElement>('[data-object]').forEach(b=>{b.onclick=event=>{spatial.model.select(b.dataset.object,event.shiftKey||event.ctrlKey||event.metaKey);spatial.render();updateDomainContext()};b.ondblclick=()=>{if(simulation?.capable(b.dataset.object))api.Commands.execute('OPEN_TERMINAL',{deviceId:b.dataset.object,invoker:b,route:'object-doubleclick'})}});
 workspace.onPreferences=p=>{spatial.grid=p.grid;spatial.minimap=p.minimap;spatial.model.snap=p.snap;spatial.render();const host=stage.querySelector('#spatialHost');host.querySelector('.spatial-legend')?.remove();if(p.guidance){const legend=document.createElement('aside');legend.className='spatial-legend';legend.innerHTML='<strong>Spatial input</strong><p>Drag blank space: select<br>Drag object: move<br>Space + drag: pan<br>Ctrl + wheel: zoom</p>'+button('foundation.guidance','Hide guidance');host.append(legend)}};
  renderDomainView();requestAnimationFrame(()=>spatial.fit());
}
if(consumer==='golden'){
 stage.style.overflow='auto';stage.innerHTML=`<div class="golden-grid"><section><h2>Workspace slots</h2>${['left','right','bottom','focus'].map(k=>button('foundation.'+k,k)).join('')}<p>Internal close · external reveal · palette route</p></section><section><h2>Actions and focus</h2>${button('foundation.palette','Command Palette')}${button('foundation.context','Context Actions')}${button('foundation.settings','Settings')}${button('foundation.note','Linked note')}</section><section><h2>Presentation</h2>${button('foundation.theme','Cycle theme')}${button('foundation.guidance','Guidance')}<p>Language, direction, density, scope and reset are inspectable in Settings.</p></section><section><h2>Truth states</h2>${['empty','stale','unavailable','error','user-hidden'].map(s=>`<div class="state-token" data-state="${s}">${s}</div>`).join('')}</section><section><h2>Evidence harness</h2><a class="btn" href="tests.html">Run model contracts</a><p>Model tests do not constitute browser or Owner acceptance.</p></section><section><h2>Mixed Bidi</h2><p dir="rtl">تحقق من <bdi dir="ltr">TCP/IP</bdi> و <bdi dir="ltr">policy.can()</bdi> قبل المتابعة.</p><p dir="ltr">Reference: <bdi dir="rtl">حدود الثقة</bdi> · IEEE 802.11</p></section></div>`;
 workspace.toolbar(['foundation.left','foundation.right','foundation.bottom']);
}
wave3Assembly=mountWave3GlobalAssembly({commandBus,transientOwner,preferences,api,workspace,consumer,family,structured,learn,spatial,relations,simulation,feedbackOwner});
wave4Assembly=mountWave4FamilyInteractionAssembly({commandBus,transientOwner,preferences,wave3Assembly,structured,consumer,family,simulation,document});
if(structured)canonicalContentHost=new StructuredSurfaceHost({adapter:structured,commands:commandBus,globalInputKeymapOwner:wave3Assembly.inputOwner,mode:'edit'});
if(consumer==='library')api.renderSurface('main');
if(consumer==='runs'&&wave4Assembly?.operationalSession){wave4Assembly.operationalSession.platformWindowBridge=platformWindowBridge;const tp=new URLSearchParams(location.search);if(tp.get('terminal')==='conpty'){windowsTerminal=new WindowsTerminalRuntimeAdapter();try{const existingSessionId=tp.get('terminalSessionId'),executable=tp.get('terminalExe')||'powershell.exe',args=tp.getAll('terminalArg'),cwd=tp.get('terminalCwd')||undefined,label=tp.get('terminalLabel')||executable;const realSession=existingSessionId?await windowsTerminal.attachSession(existingSessionId,{label}):await windowsTerminal.openProfile({executable,args,cwd,label,cols:120,rows:30});wave4Assembly.operationalSession.attachProviderSession(windowsTerminal,realSession.id,{classification:'REAL_RUNTIME_PROVIDER',evidenceRole:existingSessionId?'windows-conpty-detached-existing-session':'windows-conpty-real-consumer'});}catch(error){workspace?.status?.(`Windows terminal unavailable · ${String(error?.message||error)}`,'error')}}}
if(consumer==='runs'&&simulation&&wave4Assembly?.operationalSession){
 const owner=wave4Assembly.operationalSession;
 const sourceFor=(id:string)=>{
  const tab=owner.tab(id),source=simulation.sourceLatest;
  if(!tab||!source||tab.runId!==simulation.runId||simulation.run.lifecycle!=='RUNNING'||simulation.run.pending||
    !simulation.connected||!simulation.capable(tab.deviceId))return null;
  return {surface:'runs',runSlot:'current',runId:tab.runId,deviceId:tab.deviceId,
    definitionId:source.definitionId,definitionRevision:source.definitionRevision,environmentDigest:source.environmentDigest};
 };
 const openReal=async(options:any={})=>{
  const source=sourceFor(options.simulationPresentationId);
  if(!source)return {ok:false,code:'RUN_TERMINAL_SOURCE_UNAVAILABLE'};
  windowsTerminal??=new WindowsTerminalRuntimeAdapter();
  const runtime=windowsTerminal,profile={executable:'powershell.exe',shellIntegration:'CEP_PSREADLINE_V1',
    label:'REAL: Local Windows Host',cols:100,rows:24};
  const session=options.sessionId?await runtime.attachSession(options.sessionId):await runtime.openProfile(profile);
  if(['completed','error','unavailable'].includes(session.presentation?.state)||options.expectedNativeEpoch&&session.epoch!==options.expectedNativeEpoch){
    runtime.releaseAttachment(session.id);return {ok:false,code:'NATIVE_SESSION_NOT_RESUMABLE'};
  }
  const before=owner.activePresentationId,tab=owner.attachProviderSession(runtime,session.id,{
    classification:'REAL_RUNTIME_PROVIDER',evidenceRole:'explicit-in-place-host-powershell'
  });
  if(options.activate===false&&before&&owner.tab(before))owner.selectTab(before);
  return {ok:true,presentationId:tab.presentationId,sessionId:session.id};
 };
 const present=(id,options={focus:true})=>{
  owner.selectTab(id);operational.render(options.focus===false?{}:{focusInput:id});return operational.mounting;
 };
 const router=new TerminalSessionRouter(owner,workspace,openReal,present,containerSessionActions(owner,sourceFor),applianceSessionActions(owner,sourceFor,present));
 const nativeWindow=nativeDeviceWindowRoute({owner,bridge:platformWindowBridge,sourceFor,
  hold:(id,hold,pauseFrames)=>operational?.holdWindowInput(id,hold,pauseFrames),
  attach:(instance,view)=>router.deviceActions.attach(instance,view),
  admit:async(authored)=>{
   const source=simulation.sourceLatest;
   if(authored.runSlot!=='current'||authored.runId!==simulation.runId||source?.mode!=='NATIVE_DEVICE'||
      !simulation.connected||simulation.run.lifecycle!=='RUNNING'||simulation.run.pending||
      !source.nativeBindings?.[authored.deviceId]||source.definitionId!==authored.definitionId||
      source.definitionRevision!==authored.definitionRevision||source.environmentDigest!==authored.environmentDigest)
    throw Error('NATIVE_VIEW_RUN_NOT_CURRENT');
  },
  mount:async(id,display)=>{await present(id);if(display)await operational.waitForWindowDisplay(id);},
 });
 operational=new OperationalTerminalHost(stage.querySelector('#operationalHost'),owner,{
  sessionRouter:()=>router,
  routeInput:async input=>{
   const tab=owner.tab(input.presentationId);
   if(owner.providerDescriptor(tab.providerId)?.rawTerminal)return owner.providerRuntime(tab.providerId).input(tab.runtimeSessionId,input.rawInput,{operationId:input.invocationId,binary:input.rawBinary===true});
   const routed=await router.command(input);if(routed?.handled)return routed;
   return api.Commands.execute('runtime.input',{presentationId:input.presentationId,runtimeSessionId:input.runtimeSessionId,
     sessionId:input.runtimeSessionId,command:input.rawInput,invocationId:input.invocationId,route:'operational-terminal-host'});
  },
  routeResize:size=>{const tab=owner.tab(size.presentationId);return owner.providerRuntime(tab.providerId)?.resize?.(tab.runtimeSessionId,size.cols,size.rows);},
  onError:error=>workspace.status(String(error?.message||error),'error'),
  routeRestart:async input=>{
   const tab=owner.tab(input.presentationId);
   if(!tab)throw Error('OPERATIONAL_SESSION_NOT_FOUND');
   if(owner.providerDescriptor(tab.providerId)?.rawTerminal)return owner.providerRuntime(tab.providerId).restart(tab.runtimeSessionId);
   const session=simulation.reconnect(tab.runtimeSessionId);return {id:session.id,restarted:true,providerId:tab.providerId};
  },
  onGeometryRequest:()=>api.Commands.execute('session.geometry',{route:'operational-terminal-host'}),
  onDetachRequest:tab=>nativeWindow.detach(tab),
  isNativeWindowDetached:tab=>nativeWindow.isDetached(tab)
 });
 operational.groupPrefs=preferences;
 const params=new URLSearchParams(location.search);
 if(params.get('terminal')==='native-device'){
  try{await nativeWindow.restore('runs');}catch(error){workspace.status(String(error?.message||error),'error');}
 }
 if(params.get('terminal')==='container'&&params.get('terminalProviderId')==='DockerExecRuntimeAdapter'){
  try{
   const receipt=await consumeBrokerDetachedContext(params.get('detachedContextToken'),{expectedKind:'CONTAINER_TERMINAL_CONTEXT'}),context=receipt.payload;
   if(!receipt.ok||context?.runtimeSessionId!==params.get('terminalSessionId')||context?.runId!==simulation.runId||
     !simulation.session(context?.simulationSessionId))throw Error('CONTAINER_PRESENTATION_HANDOFF_INVALID');
   const original=owner.attachProviderSession(simulation,context.simulationSessionId,{classification:'INTERNAL_SIMULATION_PROVIDER'});
   await router.restoreContainerPresentation(original.presentationId,{sessionId:context.runtimeSessionId,epoch:context.epoch,target:context.target});
   document.documentElement.dataset.detachedContainerRestored='true';
   owner.openChrome();
  }catch(error){workspace.status(String(error.message||error),'error');}
 }
 operational.render();renderDomainView();
}
// Bind an omitted source route to the document actually admitted by the provider.
// Back/Forward and copied links must not silently choose a newly recent document.
if(['library','learn'].includes(consumer)&&persistenceBootstrap.ok&&structured){
 const admittedSourceURL=new URL(location.href);admittedSourceURL.searchParams.set('sourceDocumentId',structured.identity().id);
 history.replaceState(history.state,'',admittedSourceURL.href);
}
const handleShellNavigate = (destination:string, navigationContext:any=null) => {
  // Recompose every destination from its own admitted domain/family and persisted baseline.
  // The shared shell has already guarded dirty departure and captured the return context.
  const target=new URL(navigationContext?.destinationHref||shellNavigation.destinationURL(destination));
  if(target.origin!==location.origin||target.pathname!==location.pathname||target.searchParams.get('surface')!==destination)return false;
  if(navigationContext?.source==='popstate'||navigationContext?.source==='preserved-history')location.replace(target.href);else location.assign(target.href);return {ok:false,dispatched:true,pendingArrival:true,status:'DOCUMENT_NAVIGATION_DISPATCHED__AWAITING_NEW_DOCUMENT'};
};
if(shellRoute.kind==='product')shellNavigation=mountGlobalShellNavigation({surface:consumer,workspace,api,preferences,noteRuntime,destinationRegistry:CEP_PRODUCT_DESTINATION_REGISTRY,onNavigate:handleShellNavigate});
workspace.onUtilityProjection=()=>shellNavigation?.render();
const todayProviders=consumer==='today'?await createPersistedTodayProviders():[];
const todayContinuationResolver=consumer==='today'?createPersistedTodayContinuationResolver(todayProviders):null;
if(consumer==='configuration')registry.register('configuration.appliances','NativeApplianceProvider',T('الأجهزة المحلية','Local appliances'),payload=>openApplianceCatalog(workspace,payload?.invoker),()=>true);
const m0Composition=await mountM0ControllerComposition({todayProviders,consumer,registry,commandBus,workspace,structured,learn,relations,simulation,wave3Assembly,wave4Assembly,api,button,esc,shellNavigation,analyticalCompareOwner,timelineReplayOwner,reviewAuthorityRegistry,todayContinuationResolver});
notesCatalog=new NoteCatalogOwner({client:persistenceClient||createLocalPersistenceClient(),runtime:noteRuntime,api,preferences});
const workingAdapters=()=>[structured,...(noteRuntime.descriptor()?.notes||[]).map(id=>noteRuntime.documentAdapter(id))].filter(Boolean);
let departureInputUnresolved=false;
api.hasWorkingChanges=()=>departureInputUnresolved||!!document.querySelector('[data-composing="true"]')||workingAdapters().some(adapter=>[...adapter.transactionOwner.documents.keys()].some(id=>adapter.transactionOwner.descriptor(id).dirty||!!adapter.transactionOwner.documents.get(id)?.commitInFlight));
api.flushWorkingChanges=async({explicitSave=false}={})=>{
  try{const input=api.flushEditableInput?.();departureInputUnresolved=input?.ok===false;if(departureInputUnresolved)return {...input,inputUnresolved:true};}
  catch(error){departureInputUnresolved=true;return {ok:false,persisted:false,inputUnresolved:true,code:String(error?.message||error)};}
  const receipts=(await Promise.all(workingAdapters().map(async adapter=>{
    const dirtyIds=[...adapter.transactionOwner.documents.keys()].filter(id=>adapter.transactionOwner.descriptor(id).dirty);
    if(explicitSave&&dirtyIds.length)return Promise.all(dirtyIds.map(documentId=>adapter.commit({documentId,reason:'unsaved-departure-explicit-save'})));
    return [await (adapter.persistence?.flushAutosave?.()||{ok:dirtyIds.length===0})];
  }))).flat();
  const domain=await flushDomainWorkingState({explicitSave});
  const failure=receipts.find(r=>r?.ok!==true||r?.persisted===false)||domain.receipts?.find(r=>r?.ok===false);
  const dirtyDocumentIds=[...new Set(workingAdapters().flatMap(adapter=>
    [...adapter.transactionOwner.documents.keys()].filter(id=>adapter.transactionOwner.descriptor(id).dirty)))];
  const stillDirty=api.hasWorkingChanges()||domainWorkingStateHasUncommittedChanges();
  const ok=receipts.every(r=>r?.ok===true&&r.persisted!==false)&&!failure&&dirtyDocumentIds.length===0&&!stillDirty&&domain.ok;
  return {ok,persisted:ok,code:ok?undefined:failure?.providerFailure?.code||failure?.code||failure?.error||failure?.status||(dirtyDocumentIds.length?'NEWER_CHANGES_RETAINED':'WORKING_CHANGES_NOT_COMMITTED'),dirtyDocumentIds,receipts,domain};
};
api.discardWorkingChanges=async()=>{
  // Capture the actual user-approved dirty generations before any asynchronous
  // discard. A later edit in another document is not part of that consent.
  const compositionActive=()=>!!document.querySelector('[data-composing="true"]');
  if(compositionActive())return {ok:false,persisted:false,code:'DISCARD_INPUT_COMPOSITION_ACTIVE'};
  const domainTargets=captureDomainDiscardIntents();
  const targets=workingAdapters().flatMap(adapter=>[...adapter.transactionOwner.documents.keys()].filter(id=>adapter.transactionOwner.descriptor(id).dirty).map(id=>({adapter,id,revision:adapter.transactionOwner.descriptor(id).workingRevision,snapshot:adapter.transactionOwner.readonlySnapshot(id)})));
  let failure=null;
  for(const {adapter,id,revision,snapshot} of targets){
    const current=adapter.transactionOwner.descriptor(id);
    if(!current.dirty)continue;
    if(compositionActive()||current.workingRevision!==revision||adapter.transactionOwner.readonlySnapshot(id)!==snapshot){failure={ok:false,persisted:false,code:'DISCARD_NEWER_EDIT_RETAINED',dirtyDocumentIds:[id]};break;}
    try{const result=adapter.persistence?.discardWorking?await adapter.persistence.discardWorking({documentId:id}):adapter.discardWorking(id);if(result?.ok!==true){failure=result||{ok:false,code:'DISCARD_UNCONFIRMED'};break;}}catch(error){failure={ok:false,code:String(error?.message||error)};break;}
  }
  for(const id of noteRuntime.descriptor()?.notes||[])api.syncNoteFromCanonical?.(id);
  const domain=failure||compositionActive()?{ok:false,receipts:[],code:failure?.code||'DISCARD_INPUT_COMPOSITION_ACTIVE'}:await discardDomainWorkingState(domainTargets);if(domain?.ok!==true)failure??=domain;
  api.renderSurface?.('main');api.syncFixtureHeader?.();api.renderNotes?.();(m0Composition as any)?.presentation?.refresh?.();
  if(!failure&&!compositionActive())departureInputUnresolved=false;
  const dirtyDocumentIds=[...new Set(workingAdapters().flatMap(adapter=>[...adapter.transactionOwner.documents.keys()].filter(id=>adapter.transactionOwner.descriptor(id).dirty)))];
  if(dirtyDocumentIds.length||api.hasWorkingChanges()||domainWorkingStateHasUncommittedChanges()||failure){
    workspace.projectSaveLifecycle('dirty');return {...domain,...failure,ok:false,persisted:false,code:failure?.code||'DISCARD_NEWER_EDIT_RETAINED',dirtyDocumentIds};
  }
  if(api.state?.editor)api.state.editor.saveState='clean';workspace.projectSaveLifecycle('clean');return domain;
};
const composing=()=>!!document.querySelector('[data-composing="true"]');
const structuredDepartureReady=()=>workingAdapters().every(adapter=>[...adapter.transactionOwner.documents.keys()].every(id=>adapter.persistence?.departureReady?adapter.persistence.departureReady(id):!adapter.transactionOwner.descriptor(id).dirty&&!adapter.transactionOwner.documents.get(id)?.commitInFlight));
api.departureReady=()=>!departureInputUnresolved&&!composing()&&structuredDepartureReady()&&domainWorkingStateDepartureReady()&&!preferences.hasUnsafeMaterialIntent();
api.resolveUnsavedDeparture=async(leave,{isCurrent=()=>true,intent=null}={})=>{
  const superseded=()=>({ok:false,decision:'SUPERSEDED'});
  if(!isCurrent())return superseded();
  let saved;try{saved=await api.flushWorkingChanges();}catch(error){saved={ok:false,persisted:false,code:String(error?.message||error),workingStateRetained:true};}
  if(!isCurrent())return superseded();
  // A verified resumable draft for every affected owner is sufficient.
  // The departure path must not force a new COMMITTED revision.
  if(!departureInputUnresolved&&!composing()){
    for(const adapter of workingAdapters())for(const id of adapter.transactionOwner.documents.keys())if(adapter.transactionOwner.descriptor(id).dirty||adapter.transactionOwner.documents.get(id)?.commitInFlight)try{await adapter.persistence?.prepareDeparture?.(id);}catch{}
    if(!isCurrent())return superseded();
    await prepareDomainWorkingDeparture();
  }
  if(!isCurrent())return superseded();
  if(preferences.needsPreservation()){
    const retained=preferences.retainForNavigation();
    if(!retained.preserved&&preferences.hasMaterialPendingIntent())try{await preferences.flush();}catch{}
    else void Promise.resolve(preferences.flush()).catch(()=>undefined);
  }
  if(!isCurrent())return superseded();
  const canLeave=()=>isCurrent()&&api.departureReady();
  if(canLeave())return leave(isCurrent);
  const save=async()=>{const receipt=await api.flushWorkingChanges({explicitSave:true});if(receipt?.ok!==true)return receipt;if(preferences.hasUnsafeMaterialIntent()){const p=await preferences.flush();if(p?.ok!==true||preferences.hasUnsafeMaterialIntent())return {...p,ok:false,code:p?.code||'PREFERENCE_PRESERVATION_REQUIRED'};}return receipt;};
  const discard=async()=>{const epoch=preferences.captureDepartureIntent(),material=preferences.hasUnsafeMaterialIntent();const receipt=await api.discardWorkingChanges();if(receipt?.ok!==true)return receipt;if(material){const p=await preferences.discardPending(epoch);if(p?.ok!==true)return p;}return receipt;};
  const cause=String(saved?.code||saved?.status||'WORKING_PRESERVATION_UNRESOLVED');
  return workspace.unsavedDecision({save,discard,canLeave,leave,isCurrent,intent,message:T('تعذر تأمين بعض التغييرات. احفظ أو تجاهل التغييرات المقصودة أو ابق هنا. ','Some working changes could not be retained safely. Save, discard the intended changes, or stay here. ')+cause});
};
api.requestPersistedNoteClose=async(id,invoker=null)=>{
  const adapter=noteRuntime.documentAdapter(id);let noteInputUnresolved=false;
  const leave=()=>{noteRuntime.hide(id);api.syncNoteFromCanonical?.(id);api.renderNotes();return {ok:true,status:'NOTE_HIDDEN'};};
  const canLeave=()=>!noteInputUnresolved&&((adapter.persistence?.departureReady?.()??!adapter.dirty))&&!document.querySelector('.stickynote[data-note-id="'+CSS.escape(id)+'"] [data-composing="true"]');
  const save=async({explicitSave=false}={})=>{
    try{const input=api.flushNoteInput?.(id);noteInputUnresolved=input?.ok===false;if(noteInputUnresolved)return input;}
    catch(error){noteInputUnresolved=true;return {ok:false,persisted:false,code:String(error?.message||error)};}
    const receipt=await (explicitSave&&adapter.dirty?adapter.commit({reason:'note-close-explicit-save'}):adapter.persistence?.flushAutosave?.()||{ok:!adapter.dirty});
    if(receipt?.ok!==true||receipt.persisted===false)return receipt;
    return canLeave()?receipt:{ok:false,persisted:false,code:'NEWER_CHANGES_RETAINED',dirtyDocumentIds:[id]};
  };
  let saved;try{saved=await save();}catch(error){saved={ok:false,persisted:false,code:String(error?.message||error),workingStateRetained:true};}if(!noteInputUnresolved&&!canLeave()&&!document.querySelector('.stickynote[data-note-id="'+CSS.escape(id)+'"] [data-composing="true"]'))try{await adapter.persistence?.prepareDeparture?.();}catch{}if(canLeave())return leave();
  return workspace.unsavedDecision({save:()=>save({explicitSave:true}),discard:async()=>{const result=adapter.persistence?.discardWorking?await adapter.persistence.discardWorking():adapter.discardWorking();if(result?.ok===true){api.syncNoteFromCanonical?.(id);api.renderNotes();noteInputUnresolved=false;}return result;},canLeave,leave});
};
window.addEventListener('blur',()=>{if(preferences.values().autosave)void api.flushWorkingChanges();});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&preferences.values().autosave)void api.flushWorkingChanges();});


if(detachedHandoff){const {id,context}=detachedHandoff;try{await notesCatalog.load(id);const adapter=noteRuntime.documentAdapter(id);if(context.dirty){if(adapter.committedRevision!==context.committedRevision)throw Error('DETACHED_CONTEXT_REVISION_CONFLICT');adapter.acceptExternalTransaction({document:context.document,label:'Restore detached working note',source:'PlatformWindowCapability'});}
 const route=context.route||{},owning=route.owningSurfaceContext;if(owning)noteRuntime.windowOwner.setOwningSurfaceContext(id,owning);const selection=context.selection?.blockIds||[];if(selection.length)adapter.selectBlocks(selection,{mode:'replace',anchor:context.selection.anchorBlockId,focus:context.selection.focusBlockId});
 if(route.activeKu&&typeof api.switchKU==='function'&&api.state.route.activeKu!==route.activeKu)api.switchKU(route.activeKu);if(route.contextLens)api.state.surface.contextLens=route.contextLens;if(route.blockId&&typeof api.selectBlock==='function')api.selectBlock('main',route.blockId,false,'detached-window-restore');await notesCatalog.open(id);document.documentElement.dataset.detachedNoteId=id;document.documentElement.dataset.detachedContextTransport='local-runtime-ephemeral-broker';document.documentElement.dataset.detachedContextRestored='true';
}catch(error){document.documentElement.dataset.detachedContextRestored='false';workspace.status(T('تعذر استعادة سياق الملاحظة: ','Could not restore note context: ')+error.message,'error');}}

document.addEventListener('click',event=>{const target=eventTargetElement(event.target)?.closest?.('[data-note-pin],[data-note-action="pin"]');if(!target)return;const id=target.closest('.stickynote')?.dataset.noteId;if(!id||!noteRuntime.has(id))return;event.preventDefault();event.stopImmediatePropagation();notesCatalog.setPinned(id,!noteRuntime.windowPresentation(id).pinned).catch(error=>workspace.status(T('تعذر حفظ التثبيت: ','Could not save pin: ')+error.message,'error'));},true);
notesManager=new NoteManagementPresentation({catalog:notesCatalog,workspace,api});
const openRelatedSource=async reference=>{
  try{
    const result=await resolveRelatedContext(reference);
    if(!result.ok){workspace.status(T('الوجهة المرتبطة غير متاحة','Linked destination unavailable'),'info');return result;}
    return await api.resolveUnsavedDeparture((isCurrent=()=>true)=>{
      if(!isCurrent()||!api.departureReady())return {ok:false,status:'NEWER_CHANGES_RETAINED'};
      location.assign(result.url);return {ok:false,dispatched:true,pendingArrival:true,status:'DOCUMENT_NAVIGATION_DISPATCHED__AWAITING_NEW_DOCUMENT'};
    });
  }catch(error){workspace.status(T('تعذّر فتح الوجهة','Could not open destination'),'error');return {ok:false,code:String(error.message||error)};}
};
commandBus.register('foundation.openRelatedSource','RelatedContextNavigationOwner',T('فتح المصدر','Open source'),
  (payload:{reference?:unknown})=>openRelatedSource(payload.reference),(payload:{reference?:unknown})=>!!payload?.reference);
document.addEventListener('click',async event=>{
  const button=eventTargetElement(event.target)?.closest('[data-context-reference]');if(!button)return;
  event.preventDefault();
  try{const receipt=await openRelatedSource(JSON.parse(button.dataset.contextReference));if(receipt?.code==='RELATED_TARGET_UNAVAILABLE')button.setAttribute('aria-disabled','true');}
  catch{workspace.status(T('تعذّر فتح الوجهة','Could not open destination'),'error');}
});

document.addEventListener('click',event=>{const target=eventTargetElement(event.target)?.closest('[data-note-save],[data-note-catalog-menu],[data-note-action="close"]');if(!target)return;const id=target.closest('.stickynote')?.dataset.noteId;if(!id)return;event.preventDefault();event.stopImmediatePropagation();if(target.dataset.noteAction==='close'){void api.requestPersistedNoteClose(id,target);return;}if(target.hasAttribute('data-note-catalog-menu'))notesManager.context(id,target);else notesCatalog.save(id).catch(error=>workspace.status(T('تعذر حفظ الملاحظة.','Could not save note.'),'error'));},true);

reg('notes.save','StructuredTransactionHistoryRecoveryOwner',T('حفظ الملاحظة','Save note'),payload=>notesCatalog.save(commandStringField(payload,'noteId')||eventTargetElement(document.activeElement)?.closest('.stickynote')?.dataset.noteId),payload=>!!(commandStringField(payload,'noteId')||eventTargetElement(document.activeElement)?.closest('.stickynote')?.dataset.noteId)||T('اختر ملاحظة','Choose a note'));
document.addEventListener('keydown',event=>{if(event.isComposing)return;const target=eventTargetElement(event.target),note=target?.closest('.stickynote');if(!note)return;if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==='s'){event.preventDefault();event.stopImmediatePropagation();Promise.resolve(registry.execute('notes.save',{noteId:note.dataset.noteId,route:'keyboard'})).catch(error=>workspace.status(T('تعذر حفظ الملاحظة: ','Could not save note: ')+error.message,'error'));}else if(event.shiftKey&&event.key==='F10'&&target.closest('.notehead')){event.preventDefault();event.stopImmediatePropagation();notesManager.context(note.dataset.noteId,target.closest('.notehead'),event);}},true);
document.addEventListener('contextmenu',event=>{const target=eventTargetElement(event.target),note=target?.closest('.stickynote');if(note&&target.closest('.notehead')){event.preventDefault();event.stopImmediatePropagation();notesManager.context(note.dataset.noteId,target.closest('.notehead'),event);}},true);
const newNoteCommand=commandBus.commands.get('note.new');
// Compact and deep editing are presentations of the SAME registered Note and
// StructuredSurfaceHost. Geometry never rewrites its immutable source binding.
const noteObjectAnchor=(id:string)=>{const b=noteRuntime.bindingOwner.descriptor(id),objectId=b.source.objectId;if(b.domain.surfaceId!=='visualize'||!objectId||objectId==='visualize')return null;const el=[...document.querySelectorAll<HTMLElement>(`#domainView [data-visualize-select="${CSS.escape(objectId)}"],#spatialHost [data-node="${CSS.escape(objectId)}"]`)].find(el=>el.getClientRects().length);if(!el)return null;const r=el.getBoundingClientRect();return {objectId,left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
reg('notes.presentation','StickyNoteWindowOwner',T('عرض الملاحظة المختصر أو العميق','Compact or deep note presentation'),(payload:any)=>{const id=payload.noteId,mode=payload.mode;api.flushNoteInput?.(id);const window=noteRuntime.windowOwner.setPresentationMode(id,mode,mode==='anchored'?noteObjectAnchor(id):null);api.syncNoteFromCanonical(id);api.renderNotes();return {ok:true,noteId:id,mode,presentationId:window.presentationId,contentOwner:'StructuredNoteContentAdapter',canonicalMutation:false};},(payload:any)=>noteRuntime.has(payload?.noteId)||T('اختر ملاحظة موجودة','Choose an existing note'));
if(newNoteCommand){const original=newNoteCommand.run;newNoteCommand.run=payload=>{const result=original(payload),note=typeof result==='string'?api.state.notes[result]:result;if(note?.id){const anchor=consumer==='visualize'?noteObjectAnchor(note.id):null;if(anchor){noteRuntime.windowOwner.setPresentationMode(note.id,'anchored',anchor);api.syncNoteFromCanonical(note.id);api.renderNotes();}notesCatalog.adopt(note).catch(error=>workspace.status(T('تعذر إنشاء الملاحظة: ','Could not create note: ')+error.message,'error'));}return result;};}
const originalNotesRender=api.renderNotes.bind(api);api.renderNotes=(...args)=>{const result=originalNotesRender(...args);for(const note of Object.values(api.state.notes) as any[]){if(note.persistenceState)notesCatalog.projectStatus(note.id,note.persistenceState);if(!noteRuntime.has(note.id))continue;const win=document.querySelector<HTMLElement>(`.stickynote[data-note-id="${CSS.escape(note.id)}"]`);if(!win)continue;const state=noteRuntime.windowOwner.window(note.id),binding=noteRuntime.bindingOwner.descriptor(note.id);win.dataset.notePresentation=state.presentationMode||'sticky';if(binding.domain.surfaceId!=='visualize'||!binding.source.objectId||binding.source.objectId==='visualize')continue;let toggle=win.querySelector<HTMLButtonElement>('[data-note-presentation-toggle]');if(!toggle){toggle=document.createElement('button');toggle.type='button';toggle.className='btn';toggle.dataset.notePresentationToggle='true';win.querySelector('.notehead .grow')?.after(toggle);toggle.onclick=()=>Promise.resolve(registry.execute('notes.presentation',{noteId:note.id,mode:noteRuntime.windowOwner.window(note.id).presentationMode==='anchored'?'sticky':'anchored'})).catch(error=>workspace.status(String(error.message),'error'));}const compact=state.presentationMode==='anchored';toggle.textContent=compact?T('توسيع','Expand'):T('مختصرة','Compact');toggle.setAttribute('aria-label',compact?T('فتح نفس الملاحظة للتحرير العميق','Expand the same note for deep editing'):T('عرض نفس الملاحظة بجوار العنصر','Show the same note beside its object'));toggle.disabled=!compact&&!noteObjectAnchor(note.id);toggle.setAttribute('aria-expanded',String(!compact));}return result;};
const previousNotesPreferences=workspace.onPreferences;workspace.onPreferences=p=>{previousNotesPreferences?.(p);if(notesManager.root)notesManager.refresh();if(notesManager.quickRoot?.isConnected){notesManager.quick({refresh:true});}};
if(new URLSearchParams(location.search).get('utility')==='notes'){notesManager.mount();commandBus.commands.get('foundation.note').run=()=>notesCatalog.create();}
const sourceParams=new URLSearchParams(location.search);if(sourceParams.get('sourceNoteId')&&sourceParams.get('utility')!=='notes'){if(requestedSourceDocument&&structured?.identity().id===requestedSourceDocument){try{await notesCatalog.open(sourceParams.get('sourceNoteId'));const block=sourceParams.get('sourceBlockId');if(block)api.selectBlock?.('main',block,false,'note-source');}catch(error){workspace.status(T('تعذر فتح الملاحظة المرتبطة: ','Could not open linked note: ')+error.message,'error');}}else workspace.status(T('المصدر المطلوب غير متاح في هذا السطح.','The requested source is unavailable on this surface.'),'error');}
workspace.applyPreferences();
// A rejected destination must not silently appear as a successful Library route.
// The canonical route resolver retains the original requested ID and fallback fact.
if(shellRoute.fallback){
  workspace.status(T('الوجهة المطلوبة غير متاحة.','The requested destination is unavailable.'),'error');
}
if(consumer==='runs')stage.addEventListener('click',event=>{
 if(view==='recorded'&&event.target?.closest?.('[data-runs-tab],[data-runs-nav],[data-view]')){
  view='topology';stage.dataset.runsRecordedView='false';spatial?.setActiveMode('live');operational?.setReadOnly(false,{render:false});workspace.refreshToolbar();
 }
},true);
if(false&&spatial){let previousSize='';const observer=new ResizeObserver(()=>{const key=spatial.svg.clientWidth+'x'+spatial.svg.clientHeight;if(key!==previousSize&&spatial.svg.clientWidth>0){previousSize=key;spatial.fit()}});observer.observe(spatial.host)}
const actionSurfaces=new ActionSurfaceRegistry(registry);
actionSurfaces.register('command-palette','WorkspaceFoundation',{presentation:'donor CommandPalette',routes:['global button','keyboard'],commands:['foundation.palette'],exitRoutes:['reclick trigger','close button','Escape','backdrop']});
actionSurfaces.register('context-actions','WorkspaceFoundation',{presentation:'compact menu',routes:['RMB','Shift+F10','global action'],commands:['foundation.context'],exitRoutes:['Close item','Escape','outside pointer']});
if(relationUI){actionSurfaces.register('selection-actions','RelationInteractionOwner',{presentation:'selection-anchored compact toolbar',routes:['multi-selection'],commands:['spatial.connect'],exitRoutes:['dismiss button','selection change','Escape via composer']});actionSurfaces.register('relation-composer','RelationInteractionOwner',{presentation:'anchored non-modal dialog',routes:['selection Connect','edge double-click','edge F2/Enter','RMB','Inspector','Command Palette'],commands:['relation.edit','spatial.relation.commit'],exitRoutes:['Cancel','close button','Escape','safe outside pointer','Apply']})}
actionSurfaces.validate();
cepRuntimeWindow.CEPFoundation={consumer,family,api,commandBus,registry,capabilities,actionSurfaces,transientOwner,feedbackOwner,preferences,workspace,structured,noteRuntime,notesCatalog,notesManager,spatial:(m0Composition&&'presentation' in m0Composition?m0Composition.presentation:undefined)?.spatial?.()||spatial,operational,simulation,learn,relations,relationUI,wave3Assembly,wave4Assembly,shellNavigation,shellRoute,m0Composition,sharedOwners:{analyticalCompareOwner,timelineReplayOwner,reviewAuthorityRegistry,operationalSessionOwner:wave4Assembly?.operationalSession||null},persistence:{client:persistenceClient,bootstrap:persistenceBootstrap},platform:{inputDirectionBridge:platformInputDirectionBridge,windowBridge:platformWindowBridge},windowsTerminal,classification:'WAVE6_CONTROLLER_CONVERGED_NOTES_FAMILY'};
if(['visualize','enterprise','labs','scenarios'].includes(consumer)){if(relationUI)relationUI.selectionPresentationDelegated=true;const {mountSpatialContextualTools}=await import('./foundation/spatial/contextual-tools.js');mountSpatialContextualTools(cepRuntimeWindow.CEPFoundation);}
if(['enterprise','labs','scenarios'].includes(consumer)){
 const {mountNodeSessionRoute}=await import('./foundation/operational/node-session-route.js');
 (cepRuntimeWindow.CEPFoundation as any).nodeSessionRoute=mountNodeSessionRoute({surface:consumer,domain:(m0Composition as any)?.domain,workspace,registry,platformWindowBridge,openBaselineComposer:(m0Composition as any)?.presentation?.openBaselineComposer});
}
if(consumer==='runs'){
 const {consumeNodeSessionRoute}=await import('./foundation/operational/node-session-route.js');
 await consumeNodeSessionRoute({registry,domain:(m0Composition as any)?.composition?.domain,workspace});
}
// Visible source identity for reproducible evidence, never a claim of product acceptance.
if(consumer==='visualize')bindVisualizeNotePresentation({catalog:notesCatalog,runtime:noteRuntime,api,preferences,workspace,registry,anchor:noteObjectAnchor});
document.documentElement.dataset.foundationVersion='0.2.1';
if(['library','learn'].includes(consumer)||new URLSearchParams(location.search).get('utility')==='notes'){
 const {mountOrganizationStructure}=await import('./foundation/structured/organization-host.js');
 await mountOrganizationStructure(cepRuntimeWindow.CEPFoundation);
}

// Diagnostics are assurance-only and never consume normal product geometry.
const diagnosticsEnabled=new URLSearchParams(location.search).get('diagnostics')==='foundation';
if(diagnosticsEnabled){const diagnostics=document.createElement('details');diagnostics.id='foundationDiagnostics';diagnostics.dataset.assuranceOnly='true';diagnostics.innerHTML='<summary>Proof state</summary><pre dir="ltr"></pre>';document.querySelector('#domainContext')?.parentElement.append(diagnostics);setInterval(()=>{if(diagnostics.open)diagnostics.querySelector('pre').textContent=JSON.stringify({consumer,commands:registry.receipts.slice(-12),domainOwner:relations?.owner,canonicalVersion:relations?.version,canonical:relations?.records,projection:spatial?.model.edges,devices:simulation?.devices,events:simulation?.events,sessions:wave4Assembly?.operationalSession?.tabsSnapshot?.().map(tab=>({presentationId:tab.presentationId,runtimeSessionId:tab.runtimeSessionId,identity:tab.runtimeIdentity,lines:wave4Assembly.operationalSession.readRuntimeSession(tab.presentationId)?.lines||[]})),run:simulation?.run,preferences:preferences.values(),effectivePanes:{left:api.effectivePaneState('left'),right:api.effectivePaneState('right')},relationPolicy:relationUI?.policyRevision},null,2)},300);}

// The document carrier stays route-neutral until actual destination hydration.
if('unavailable' in shellRoute&&shellRoute.unavailable){workspace.region('CENTER',{html:`<section role="status"><h1>${esc(T('الوجهة غير متاحة','Destination unavailable'))}</h1><p><bdi>${esc(requested)}</bdi></p></section>`,label:T('الوجهة غير متاحة','Destination unavailable')});}
// Typed context links resolve through the existing selection owners after
// hydration. Missing IDs remain explicit failures rather than selecting a peer.
const linkedObjectId=sourceParams.get('contextObjectId');
if(linkedObjectId&&['labs','enterprise','scenarios'].includes(consumer)){
 try{
 const foundation:any=cepRuntimeWindow.CEPFoundation,domain=foundation.m0Composition?.domain;
 if(consumer==='labs'&&domain.definition.id!==linkedObjectId&&!domain.definition.tasks.some(node=>node.id===linkedObjectId)){const item=domain.catalog.find(row=>row.definition.id===linkedObjectId||row.definition.tasks.some(node=>node.id===linkedObjectId));if(item){const opened=await domain.openDefinition({id:item.definition.id});if(opened?.ok===false)throw Error(opened.code);}}
 const wholeDefinition=domain.definition?.id===linkedObjectId||domain.enterpriseId===linkedObjectId;
 let linkedViewId=linkedObjectId;
 if(consumer==='scenarios'&&!wholeDefinition){
  const phases=domain.definition.phases,element=phases.some(phase=>phase.elements.some(row=>row.id===linkedObjectId)),phase=phases.find(row=>'phase:'+row.id===linkedObjectId||!element&&row.id===linkedObjectId);
  if(phase){domain.select({kind:'phase',id:phase.id});linkedViewId='phase:'+phase.id;}else domain.select({kind:'element',id:linkedObjectId});
 }
 if(consumer==='labs'&&!wholeDefinition)domain.select({kind:'task',id:linkedObjectId});
 foundation.m0Composition?.presentation?.refresh?.();
 const view=foundation.spatialTools?.view?.();
 if(view?.model.nodes.some(node=>node.id===linkedViewId)){view.model.selectionKernel.replace([linkedViewId],{source:'typed-context-link'});view.callbacks.select?.([linkedViewId]);view.render();view.frame?.([linkedViewId]);}
 else if(!wholeDefinition)workspace.status(T('الكائن المرتبط غير متاح في العرض الحالي.','The linked object is unavailable in the current view.'),'error');
 }catch(error){workspace.status(T('تعذر فتح الكائن المرتبط: ','Could not open linked object: ')+error.message,'error');}
}
if(sourceParams.get('sourceBlockId')&&structured?.identity().id===requestedSourceDocument){const block=sourceParams.get('sourceBlockId');api.selectBlock?.('main',block,false,'context-link');document.querySelector<HTMLElement>('[data-block-id="'+CSS.escape(block)+'"]')?.scrollIntoView({block:'center'});}
document.body.dataset.cepHydrated='true';

mountStructuredReferenceRoutes({revealToggle:(root,block)=>canonicalContentHost?.presentationBridge.revealToggle(root,block)??false});
