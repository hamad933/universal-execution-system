import {authoredNodeContract} from '../../adapters/runs/device-capabilities.js';
import {DomainWorkingStateClient} from '../../adapters/persistence/domain-state-client.js';
import {WindowsTerminalRuntimeAdapter} from '../../adapters/windows-terminal-runtime.js';
import {containerSessionActions} from './container-session-route.js';
import {applianceSessionActions,openApplianceNetwork} from './appliance-actions.js';
import {applianceInstanceList,applyNativeLifecycle,exportNativeLab,openNativeApplianceBatchPicker,openNativeRunPicker} from './native-run-route.js';
import {wireAppliancePorts} from '../spatial/appliance-port-gesture.js';
import {TerminalSessionRouter} from './session-router.js';
import {OperationalSessionOwner} from './session-owner.js';
import {OperationalTerminalHost} from './terminal-host.js';
import {W03RunDomain} from '../../adapters/runs/domain.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {mountAuthoredSpatialActions,selectedAuthoredNode} from '../spatial/authored-actions.js';
import {compileAuthoredRunInput,authoredNodeTerminalEligible,enterpriseBaselineReady} from '../../adapters/runs/authored-input.js';
import {AuthoredNodeRuns} from '../../adapters/runs/authored-node-runs.js';
import {nativeDeviceWindowRoute} from './native-device-window.js';
/** Authored-node routing across independently persisted Runs. Runs retains runtime and lifecycle authority. */
export function resolveNodeRunBinding({surface,node,definition,baseline,runState,version}    )    {
 const denied=(code,reason)=>({enabled:false,code,reason,availabilityOwner:'W03RunDomain'});
 if(!node?.id)return denied('NODE_SELECTION_REQUIRED',T('حدد عقدة أولًا.','Select a node first.'));
 if(surface==='enterprise'&&!enterpriseBaselineReady(baseline))return denied('ENTERPRISE_BASELINE_REQUIRED',T('ثبّت مرجع Baseline معروفًا لهذا النموذج قبل إعداد المحاكاة.','Pin a known Baseline for this model before preparing the simulation.'));
 if(!runState?.manifest||!runState.runId)return denied('RUN_BINDING_UNAVAILABLE',T('لا يوجد ربط تشغيل محفوظ لهذه العقدة.','No committed Run binding is available for this node.'));
 const device=(runState.devices||[]).find(d=>d.id===node.id);
 const manifest=runState.manifest;
 if(!manifest.authoredNodeBindings&&manifest.sourceVersion!==undefined&&manifest.sourceVersion!==version)return denied('AUTHORED_SOURCE_CHANGED',T('تغيرت مراجعة عمل المصدر؛ أعد إعداد التشغيل.','The authored working version changed; prepare a new Run.'));
 if(!authoredNodeTerminalEligible(surface,node))return denied('NODE_TERMINAL_CAPABILITY_ABSENT',T('لم تعد العقدة جهاز محاكاة مؤهلًا.','The node is no longer an eligible simulated device.'));
 if(manifest.authoredNodeBindings&&manifest.authoredNodeBindings[node.id]!==authoredNodeContract(surface,node))return denied('NODE_EXECUTION_CLASS_CHANGED',T('تغيرت فئة هذه العقدة؛ أعد إعداد تشغيلها. التشغيلات الأخرى محفوظة.','This node execution class changed; prepare its Run again. Other Runs are preserved.'));
 const sourceMatches=surface==='enterprise'?manifest.baselineId===baseline.id&&manifest.baselineDigest===baseline.digest:
   manifest.definitionId===definition?.id&&(manifest.authoredNodeBindings||manifest.definitionRevision===definition?.revision);
 if(!sourceMatches||!device)return denied('NODE_RUN_DEVICE_BINDING_ABSENT',T('هذه عقدة تأليف بلا ربط مطابق بمصدر التشغيل وجهازه.','This authored node has no matching Run source and device binding.'));
 if(manifest.engine==='NativeApplianceProvider'&&manifest.mode==='NATIVE_DEVICE'&&manifest.nativeBindings?.[node.id])return {enabled:true,code:'AVAILABLE',reason:'',runId:runState.runId,deviceId:device.id,provider:'NativeApplianceProvider',availabilityOwner:'W03RunDomain'};
 if(manifest.engine!=='InternalSimulationAdapter'||manifest.mode!=='INTERNAL_SIMULATION')return denied('NODE_RUNTIME_PROVIDER_UNSUPPORTED',T('موفر الجلسة غير مدعوم هنا.','This session provider is unsupported here.'));
 if(!device.capabilities?.includes('OPEN_TERMINAL'))return denied('NODE_TERMINAL_CAPABILITY_ABSENT',T('الجهاز المحدد لا يدعم الطرفية.','The selected device does not support a terminal.'));
 return {enabled:true,code:'AVAILABLE',reason:'',runId:runState.runId,deviceId:device.id,provider:'InternalSimulationAdapter',availabilityOwner:'W03RunDomain'};
}
export function resolveNodeSessionRoute(input    )    {
 const binding=resolveNodeRunBinding(input);if(!binding.enabled)return binding;
 const denied=(code,reason)=>({enabled:false,code,reason,availabilityOwner:'W03RunDomain'});
 if(input.runState.run.lifecycle!=='RUNNING'||input.runState.run.pending)return denied('RUN_NOT_RUNNING',T('فتح الطرفية يتطلب تشغيلًا جاريًا ومستقرًا.','Opening a terminal requires a running, settled Run.'));
 if(input.runState.connected!==true)return denied('RUN_PROVIDER_DISCONNECTED',T('موفر التشغيل غير متصل.','The runtime provider is disconnected.'));
 return binding;
}
export function mountNodeSessionRoute({surface,domain,workspace,registry,openBaselineComposer,platformWindowBridge=null}    ){
 let state    =null,error=false,opening=false,runtime    =null,runDomain    =null,terminal    =null;
 const owner=new OperationalSessionOwner({platformWindowBridge,viewport:()=>({width:innerWidth,height:innerHeight})});owner.setGeometry({...owner.snapshot().chrome.geometry,height:300});
 const runs=new AuthoredNodeRuns(owner);let selectedEntry    =null,sessionRouter    =null;
 let pane                 =null;
 const mountPane=()=>{if(pane)return pane;pane=document.createElement('section');pane.dataset.nodeTerminal=surface;pane.id='contextualNodeTerminal';document.querySelector('#centerPane').append(pane);let resizing=false;pane.addEventListener('pointerdown',event=>{resizing=event.target===pane&&event.clientY>pane.getBoundingClientRect().bottom-20;});pane.addEventListener('pointerup',()=>{if(resizing){resizing=false;owner.setGeometry({...owner.snapshot().chrome.geometry,height:pane.getBoundingClientRect().height});}});return pane;};
 const selected=()=>selectedAuthoredNode(domain);
 const baselineRequired=()=>surface==='enterprise'&&!enterpriseBaselineReady(domain.baseline);
 const baselineReason=()=>T('ثبّت مرجع Baseline معروفًا لهذا النموذج قبل إعداد المحاكاة.','Pin a known Baseline for this model before preparing the simulation.');
 const rolePending=(node    )=>!!node&&domain.pendingRoleChange?.nodeId===node.id;
 const availability=()    =>rolePending(selected())?{enabled:false,code:'ROLE_COMMIT_PENDING',reason:T('احفظ أو عالج تغيير الدور أولًا.','Save or reconcile the role change first.')}:error?{enabled:false,code:'RUN_READBACK_UNAVAILABLE',reason:T('تعذرت قراءة ربط التشغيل؛ أعد المحاولة.','Run binding readback is unavailable; retry.'),availabilityOwner:'W03RunDomain'}:resolveNodeSessionRoute({surface,node:selected(),definition:domain.definition,baseline:domain.baseline,runState:state,version:domain.version});
 const inputStateToken=()=>JSON.stringify([availability().code,state?.runId,state?.run?.lifecycle]);
 const slot=async(node    )=>{const contract=authoredNodeContract(surface,node),sourceId=domain.definition?.id||domain.baseline?.id||domain.enterpriseId,digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(contract))),b=>b.toString(16).padStart(2,'0')).join('');return runs.slot(surface,sourceId,digest,0,node.id);};
 // Older captured Runs can occupy a slot with an incompatible frozen binding.
 // Keep them intact and select a deterministic successor, never rebind a live Run.
 const readSlot=async(node=selected())=>{
  if(environmentEntry){
   const current=environmentEntry.runtime.workingState();
   const expected=surface==='enterprise'?domain.enterpriseId:domain.definition?.id;
   if(current.sourceLatest.definitionId===expected&&current.manifest.authoredNodeBindings?.[node.id]===authoredNodeContract(surface,node)&&
       !['STOPPED','COMPLETED','FAILED'].includes(current.run.lifecycle))return environmentEntry;
  }
  const contract=authoredNodeContract(surface,node);let key=await slot(node);
  const sourceId=surface==='enterprise'?domain.enterpriseId:domain.definition?.id;
  let exactNativeSlot            =null;
  try{exactNativeSlot=sessionStorage.getItem('cep.operational.native-run:'+key);}catch{}
  const groupSlot=exactNativeSlot?.startsWith('node:'+surface+':'+encodeURIComponent(sourceId)+':')&&
    /:native:group(?::successor:RUN-[a-f0-9-]+)?$/.test(exactNativeSlot);
  if(exactNativeSlot&&(exactNativeSlot.startsWith(key+':native:')||groupSlot)){
   const native=await runs.read(exactNativeSlot);
   if(native.runtime.manifest.mode==='NATIVE_DEVICE'&&native.runtime.manifest.definitionId===sourceId&&
      native.runtime.manifest.authoredNodeBindings?.[node.id]===contract&&
      !['STOPPED','COMPLETED','FAILED'].includes(native.runtime.run.lifecycle))return native;
  }
  for(let attempt=0;attempt<8;attempt++){
   const entry=await runs.read(key),manifest=entry.runtime.manifest,bindings=manifest.authoredNodeBindings;
   const baselineMatches=surface!=='enterprise'||manifest.baselineDigest===domain.baseline?.digest;
   if(!bindings||bindings[node.id]===contract&&baselineMatches)return entry;
   key=key.split(':successor:')[0]+':successor:'+entry.runtime.runId;
  }
  throw Error('NODE_RUN_SUCCESSOR_CHAIN_INVALID');
 };
 let environmentEntry    =null;
 let refreshGeneration=0,inputPending=false;
 const refresh=async({admitRuntime=false}={})=>{const generation=++refreshGeneration;try{const node=selected();if(!node||!authoredNodeTerminalEligible(surface,node)){selectedEntry=null;runtime=null;runDomain=null;state=null;error=false;if(terminal&&!inputPending&&!opening){terminal.setReadOnly(false,{render:false});terminal.render();}render();return;}const entry=await readSlot(node);if(generation!==refreshGeneration||selected()?.id!==node.id)return;if(admitRuntime)await runs.refresh(entry);if(generation!==refreshGeneration||selected()?.id!==node.id)return;selectedEntry=entry;runtime=entry.runtime;runDomain=entry.domain;state=runtime.workingState();error=false;}catch(failure){if(generation!==refreshGeneration)return;error=true;}
  if(terminal&&!inputPending&&!opening){const token=inputStateToken(),changed=terminal.root.dataset.inputAvailability!==token;terminal.root.dataset.inputAvailability=token;terminal.setReadOnly(false,{render:false});if(changed)terminal.render();}render();};
 const sessionAvailability=(tab    )    =>{
  if(domain.pendingRoleChange&&domain.pendingRoleChange.nodeId===tab?.deviceId)return {enabled:false,code:'ROLE_COMMIT_PENDING',reason:T('تغيير الدور غير مؤكد.','Role commit is unconfirmed.')};
  const descriptor=tab&&owner.providerDescriptor(tab.providerId);
  if(descriptor?.rawTerminal){const root=sessionRouter?.contextRootFor(tab.presentationId);if(root&&root!==tab.presentationId)return sessionAvailability(owner.tab(root));}
  const entry=['DEVICE','CONTAINER'].includes(descriptor?.runtimeTruth)?[...runs.entries.values()].find(entry=>entry.runtime.runId===tab?.runId&&
    entry.runtime.manifest.mode==='NATIVE_DEVICE'):runs.byTab(tab);if(!entry)return {enabled:false,code:'NODE_SESSION_BINDING_CHANGED'};
  const nodes=surface==='enterprise'?domain.relations?.nodes||[]:surface==='labs'?domain.definition?.tasks||[]:(domain.definition?.phases||[]).flatMap(phase=>phase.elements||[]),node=nodes.find(node=>node.id===tab?.deviceId);
  return resolveNodeSessionRoute({surface,node,definition:domain.definition,baseline:domain.baseline,runState:entry.runtime.workingState(),version:domain.version});
 };
 const ensureTerminal=()=>{
  const root=mountPane();
  if(!terminal)terminal=new OperationalTerminalHost(root,owner,{
    inputAvailability:sessionAvailability,
    routeResize:input=>{const tab=owner.tab(input.presentationId);return owner.providerRuntime(tab.providerId)?.resize?.(tab.runtimeSessionId,input.cols,input.rows);},
    routeInput:async input=>{const tab=owner.tab(input.presentationId),current=sessionAvailability(tab);if(!current.enabled)throw Error(current.code||'NODE_TERMINAL_CAPABILITY_ABSENT');if(owner.providerDescriptor(tab.providerId)?.rawTerminal)return owner.providerRuntime(tab.providerId).input(tab.runtimeSessionId,input.rawInput,{operationId:input.invocationId,binary:input.rawBinary===true});
     const entry=runs.byTab(tab);if(!entry)throw Error('NODE_SESSION_BINDING_CHANGED');
     const routed=await sessionRouter?.command(input);if(routed?.handled)return routed;
     await runs.refresh(entry);inputPending=true;entry.inputPending=true;try{const check=sessionAvailability(tab);if(!check.enabled)throw Error(check.code);const result=entry.domain.input({deviceId:tab.deviceId,command:input.rawInput,invocationId:input.invocationId});await entry.runtime.flushWorkingPersistence();return result;}finally{inputPending=false;entry.inputPending=false;}},
    routeRestart:async(input)=>{const tab=owner.tab(input.presentationId)||owner.activeTab();const current=sessionAvailability(tab);if(!current.enabled)throw Error(current.code);if(owner.providerDescriptor(tab.providerId)?.rawTerminal)return owner.providerRuntime(tab.providerId).restart(tab.runtimeSessionId);const entry=runs.byTab(tab);if(!entry)throw Error('NODE_SESSION_BINDING_CHANGED');const result=entry.domain.reconnect({deviceId:tab.deviceId});await entry.runtime.flushWorkingPersistence();return result;},
    onGeometryRequest:()=>{
      const min=200,max=Math.max(min,Math.floor(parseFloat(getComputedStyle(root).maxHeight)||window.innerHeight));
      const height=Math.min(max,Math.max(min,Math.round(root.getBoundingClientRect().height)));
      workspace.picker(T('حجم الطرفية','Terminal size'),`<label>${T('الارتفاع','Height')} <input data-terminal-height type="range" min="${min}" max="${max}" value="${height}"></label>`,{
        onMount:host=>{host.querySelector('input').oninput=event=>{
          owner.setGeometry({height:Number(event.target.value)});
          root.style.setProperty('--operational-dock-height',owner.preferredGeometry.height+'px');
        };},
      });
    },
    onActionsRequest:anchor=>{const box=anchor.getBoundingClientRect();workspace.menu([...['pause','resume','stop'].map(action=>surface+'.nodeRun.'+action),surface+'.prepareNodeRun',surface+'.prepareEnvironmentRun',surface+'.startNativeDevice',surface+'.devicePorts',surface+'.wirePorts'],box.left,box.bottom,{contextProvider:()=>({presentationId:owner.activeTab()?.presentationId})});},
    sessionRouter:()=>sessionRouter,
    onDetachRequest:tab=>nativeWindow.detach(tab),
    isNativeWindowDetached:tab=>nativeWindow.isDetached(tab),
    onError:error=>workspace.status(String(error.message||error),'error')
  });
  terminal.groupPrefs=workspace.preferences;
  return root;
 };
 // Registry availability can return a synchronous denial. All UI callers use
 // one Promise boundary so a denied/stale command cannot throw .catch errors.
 const dispatch=async(command       ,payload    )=>registry.execute(command,payload);
 const open=async(nodeId=selected()?.id)=>{
  if(opening)return {ok:false,code:'NODE_SESSION_ROUTE_PENDING'};opening=true;if(terminal)terminal.setReadOnly(true,{reason:T('جارٍ فتح الجلسة المطابقة…','Opening the exact device session…')});try{
  await refresh();if(!nodeId||nodeId!==selected()?.id)return {ok:false,code:'NODE_SELECTION_CHANGED'};
  const bound=availability();if(!bound.enabled)return {ok:false,...bound};
  if(!selectedEntry)return {ok:false,code:'NODE_RUN_BINDING_ABSENT'};
  const entry=selectedEntry,admittedRuntime=entry.runtime,admittedDomain=entry.domain;
  const revalidated=resolveNodeSessionRoute({surface,node:selected(),definition:domain.definition,baseline:domain.baseline,runState:admittedRuntime.workingState(),version:domain.version});
  if(!revalidated.enabled)return {ok:false,...revalidated};
  if(revalidated.provider==='NativeApplianceProvider'){
   const instances=await applianceInstanceList(revalidated.runId),device=instances.find(row=>row.nodeId===nodeId);
   if(!device||!device.capabilities.serial&&!device.capabilities.display&&!device.capabilities.container)throw Error('APPLIANCE_DEVICE_NOT_RUNNING');
   const attached=await sessionRouter.deviceActions.attach(device,device.capabilities.display?'display':'serial');
   if(selected()?.id!==nodeId||selectedEntry?.runtime.runId!==revalidated.runId)throw Error('APPLIANCE_RUN_DEVICE_CHANGED');
   const root=ensureTerminal();owner.openChrome();terminal.setReadOnly(false,{render:false});
   root.dataset.inputAvailability=inputStateToken();await present(attached.tab.presentationId);
   return {ok:true,status:'NATIVE_DEVICE_SESSION_READY',surface,...revalidated,presentationId:attached.tab.presentationId};
  }
  const result=admittedDomain.openTerminal({deviceId:revalidated.deviceId});
  if(admittedRuntime.pendingPersistence){const receipt=await admittedRuntime.pendingPersistence;if(receipt?.ok!==true)return {ok:false,code:'SESSION_PERSISTENCE_FAILED',retainedPresentationId:result.tab.presentationId};}
  const currentNode=selected(),currentBinding=resolveNodeSessionRoute({surface,node:currentNode,definition:domain.definition,baseline:domain.baseline,runState:admittedRuntime.workingState(),version:domain.version});
  if(currentNode?.id!==nodeId||rolePending(currentNode)||!currentBinding.enabled||currentBinding.runId!==revalidated.runId)return {ok:false,code:'NODE_SELECTION_CHANGED',retainedPresentationId:result.tab.presentationId};
  const root=ensureTerminal();
  owner.openChrome();terminal.setReadOnly(false,{render:false});terminal.captureReturnFocus();root.dataset.inputAvailability=inputStateToken();terminal.render({focusInput:result.tab.presentationId});
  return {ok:true,status:'IN_SURFACE_SESSION_READY',surface,...revalidated,presentationId:result.tab.presentationId};

  }finally{opening=false;}
 };
 const binding=()=>resolveNodeRunBinding({surface,node:selected(),definition:domain.definition,baseline:domain.baseline,runState:state,version:domain.version});
 for(const [action,label,states] of [['pause','Pause Run / إيقاف مؤقت',['RUNNING']],['resume','Resume Run / استئناف',['PAUSED']],['stop','Stop Run / إيقاف التشغيل',['RUNNING','PAUSED']]])registry.register(surface+'.nodeRun.'+action,'W03RunDomain',label,async(payload    ={})=>{
  await refresh();const sourceId=payload.presentationId&&(sessionRouter?.contextRootFor(payload.presentationId)||payload.presentationId);
  const tab=sourceId?owner.tab(sourceId):null;
  const entry=tab?(runs.byTab(tab)||[...runs.entries.values()].find(entry=>entry.runtime.runId===tab.runId&&entry.runtime.manifest.mode==='NATIVE_DEVICE')):selectedEntry;
  if(!entry)return {ok:false,code:'NODE_RUN_LIFECYCLE_UNAVAILABLE'};await runs.refresh(entry);if(!states.includes(entry.runtime.run.lifecycle))return {ok:false,code:'NODE_RUN_LIFECYCLE_UNAVAILABLE'};
  const receipt=entry.runtime.manifest.mode==='NATIVE_DEVICE'?await applyNativeLifecycle(entry,action,surface):entry.runtime.lifecycle(action,{invocationId:'node-'+action+'-'+crypto.randomUUID()});await entry.runtime.flushWorkingPersistence();await refresh();terminal?.render();return {ok:true,runId:entry.runtime.runId,lifecycle:entry.runtime.run.lifecycle,receipt};
 },()=>true);
 let nativeRuntime    =null,nativeOwner    =null,nativeTerminal    =null,nativeOpening=false;
 const openNative=async(options    ={})=>{
  if(nativeOpening)return {ok:false,code:'NATIVE_TERMINAL_OPEN_PENDING'};nativeOpening=true;
  try{
   const sourceTab=owner.tab(options.simulationPresentationId);if(!sourceTab||!sessionAvailability(sourceTab).enabled)return {ok:false,code:'NODE_TERMINAL_CAPABILITY_ABSENT'};
   const deviceContext=String(owner.runtimePrompt(sourceTab.presentationId)||sourceTab.deviceId||'').replace(/^sim:/,'').replace(/\s*>\s*$/,'').replace(/[\u0000-\u001f\u007f-\u009f]/g,'').slice(0,160);
   const response=await fetch((globalThis.CEP_LOCAL_RUNTIME_URL||'http://127.0.0.1:4174')+'/v1/capabilities'),capabilities=(await response.json()).capabilities;
   if(!String(capabilities?.terminalRuntime?.availability||'').startsWith('AVAILABLE'))return {ok:false,code:'NATIVE_TERMINAL_UNAVAILABLE'};
   nativeRuntime??=new WindowsTerminalRuntimeAdapter({platformCapabilities:capabilities});nativeOwner=owner;
   const session=options.sessionId?await nativeRuntime.attachSession(options.sessionId):await nativeRuntime.openProfile({executable:'powershell.exe',shellIntegration:'CEP_PSREADLINE_V1',env:{CEP_NODE_TERMINAL_DEVICE:deviceContext},args:['-NoLogo','-NoProfile','-NoExit','-Command','function prompt { "PS [REAL:LOCAL-WINDOWS]> " }'],label:'REAL: Local Windows Host · PowerShell',cols:100,rows:24});if(['completed','error','unavailable'].includes(session.presentation?.state))return {ok:false,code:'NATIVE_SESSION_NOT_RESUMABLE'};if(options.sessionId&&(options.expectedNativeEpoch&&session.epoch!==options.expectedNativeEpoch||options.expectedNativeRunId&&session.runId!==options.expectedNativeRunId))return {ok:false,code:'NATIVE_SESSION_IDENTITY_CHANGED',reconnected:false};if(!sessionAvailability(sourceTab).enabled){await nativeRuntime.close(session.id);return {ok:false,code:'NODE_ROLE_CHANGED_DURING_REAL_OPEN'};}const activeBeforeAttach=owner.activePresentationId,tab=nativeOwner.attachProviderSession(nativeRuntime,session.id,{classification:'REAL_RUNTIME_PROVIDER',evidenceRole:'explicit-in-place-host-powershell'});
   if(options.activate===false&&activeBeforeAttach&&owner.tab(activeBeforeAttach))owner.selectTab(activeBeforeAttach);
   const root=ensureTerminal();root.dataset.nativeNodeTerminal=surface;nativeTerminal=terminal;terminal.setReadOnly(false,{render:false});
   nativeOwner.openChrome();root.dataset.inputAvailability=inputStateToken();if(options.activate!==false)nativeTerminal.render({focusInput:tab.presentationId});return {ok:true,provider:'WindowsConptyRuntimeAdapter',sessionId:session.id,presentationId:tab.presentationId,hostProcess:true};
  }finally{nativeOpening=false;}
 };
 const sourceFor=simulationPresentationId=>{
  const simulation=owner.tab(simulationPresentationId),
    entry=runs.byTab(simulation)||[...runs.entries.values()].find(entry=>simulation&&entry.runtime.runId===simulation.runId&&entry.runtime.manifest.mode==='NATIVE_DEVICE');
  if(!entry||!sessionAvailability(simulation).enabled)return null;
  const source=entry.runtime.sourceLatest;
  return {surface,runSlot:entry.slot,runId:entry.runtime.runId,deviceId:simulation.deviceId,
    definitionId:source.definitionId,definitionRevision:source.definitionRevision,environmentDigest:source.environmentDigest};
 };
 const present=(id,options={focus:true})=>{ensureTerminal();owner.selectTab(id);terminal.render(options.focus===false?{}:{focusInput:id});return terminal.mounting;};
 sessionRouter=new TerminalSessionRouter(owner,workspace,openNative,present,containerSessionActions(owner,sourceFor),applianceSessionActions(owner,sourceFor,present));
 const nativeWindow=nativeDeviceWindowRoute({owner,bridge:platformWindowBridge,sourceFor,
  hold:(id,hold,pauseFrames)=>terminal?.holdWindowInput(id,hold,pauseFrames),
  attach:(instance,view)=>sessionRouter.deviceActions.attach(instance,view),
  admit:async(authored)=>{
   const entry=await runs.read(authored.runSlot),state=entry.runtime.workingState();
   const nodes=surface==='enterprise'?domain.relations?.nodes||[]:surface==='labs'?domain.definition?.tasks||[]:
    (domain.definition?.phases||[]).flatMap(phase=>phase.elements||[]);
   const node=nodes.find(node=>node.id===authored.deviceId);
   const current=resolveNodeSessionRoute({surface,node,definition:domain.definition,baseline:domain.baseline,runState:state,version:domain.version});
   if(!current.enabled||current.provider!=='NativeApplianceProvider'||current.runId!==authored.runId)
    throw Error('NATIVE_VIEW_RUN_NOT_CURRENT');
   ensureTerminal();
  },
  mount:async(id,display)=>{await present(id);if(display)await terminal.waitForWindowDisplay(id);},
 });
 if(new URLSearchParams(location.search).get('terminal')==='native-device')
  void nativeWindow.restore(surface).catch(failure=>workspace.status(String(failure.message||failure),'error'));
 registry.register(surface+'.devicePorts','NativeApplianceProvider',T('منافذ التشغيل','Run ports'),payload=>{
  const presentationId=payload?.presentationId||owner.activePresentationId;
  const current=sourceFor(sessionRouter.contextRootFor(presentationId)||presentationId);
  if(!current)throw Error('APPLIANCE_RUN_DEVICE_REQUIRED');
  return openApplianceNetwork(workspace,payload?.invoker||pane?.querySelector('[data-terminal-actions]'),current);
 },()=>!!sourceFor(sessionRouter.contextRootFor(owner.activePresentationId)||owner.activePresentationId));
 registry.register(surface+'.wirePorts','NativeApplianceProvider',T('توصيل منافذ التشغيل','Wire Run ports'),payload=>{
  const presentationId=payload?.presentationId||owner.activePresentationId;
  const current=sourceFor(sessionRouter.contextRootFor(presentationId)||presentationId);
  if(!current)throw Error('APPLIANCE_RUN_DEVICE_REQUIRED');
  const live=()=>sourceFor(sessionRouter.contextRootFor(presentationId)||presentationId);
  const scope=()=>JSON.stringify([domain.definition?.id||domain.enterpriseId,domain.version,live()?.runId,live()?.definitionRevision]);
  return wireAppliancePorts({workspace,invoker:payload?.invoker,runId:current.runId,scope,
    view:()=>window.CEPFoundation?.spatialTools?.view?.()||window.CEPFoundation?.m0Composition?.presentation?.spatial?.()});
 },()=>!!sourceFor(sessionRouter.contextRootFor(owner.activePresentationId)||owner.activePresentationId));
 registry.register(surface+'.openHostPowerShell','TerminalRuntimeCapability',T('فتح PowerShell للمضيف — ConPTY','Open host PowerShell — ConPTY'),async(payload    ={})=>{const targetId=payload.nodeId||selected()?.id;const opened=await open(targetId);if(!opened.ok)return opened;return sessionRouter.requestReal(opened.presentationId);},()=>!nativeOpening&&!rolePending(selected())&&authoredNodeTerminalEligible(surface,selected())||T('حدد جهاز محاكاة محفوظًا أولًا.','Select a committed simulated device first.'));
 registry.register(surface+'.startNativeDevice','W03RunDomain',T('بدء جهاز محلي','Start native device'),
  payload=>openNativeRunPicker({surface,workspace,domain,selected,slot,runs,open,invoker:payload?.invoker}),
  ()=>!rolePending(selected())&&!baselineRequired()&&authoredNodeTerminalEligible(surface,selected()));
 const primaryOpen=async(payload    ={})=>{
  const targetId=payload.nodeId||selected()?.id;if(!targetId||targetId!==selected()?.id)return {ok:false,code:'NODE_SELECTION_CHANGED'};
  if(availability().enabled)return open(targetId);
  await refresh();if(targetId!==selected()?.id)return {ok:false,code:'NODE_SELECTION_CHANGED'};if(selected()?.nativeApplianceProfileId&&!availability().enabled)return registry.execute(surface+'.startNativeDevice',payload);const a=availability(),target=selected(),escape=value=>String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));if(a.enabled)return open(targetId);
  const setup=baselineRequired()&&typeof openBaselineComposer==='function';
  if(setup){
   workspace.picker(T('فتح الطرفية هنا','Open terminal here'),`<p role="status">${escape(baselineReason())}</p><button type="button" class="btn" data-node-terminal-baseline>${T('إعداد Baseline','Set up Baseline')}</button>`,{invoker:payload.invoker||document.activeElement,onMount:host=>{host.querySelector('[data-node-terminal-baseline]').onclick=()=>{workspace.closeMenu();openBaselineComposer();};}});
   return {ok:true,status:'TERMINAL_BASELINE_SETUP_REQUIRED',reasonCode:'ENTERPRISE_BASELINE_REQUIRED'};
  }
  workspace.picker(T('فتح الطرفية هنا','Open terminal here'),`<p role="status">${escape(a.reason)}</p><dl><dt>${T('المصدر / المراجعة','Source / revision')}</dt><dd dir="auto">${escape(domain.definition?.id||domain.baseline?.id)} · ${escape(domain.definition?.revision||domain.version)}</dd><dt>${T('العقدة المحددة','Selected node')}</dt><dd dir="auto">${escape(target?.title||target?.label||target?.id)}</dd></dl>${authoredNodeTerminalEligible(surface,target)?`<button class="btn" data-terminal-prepare>${T('إعداد وتشغيل المحاكاة وفتح الطرفية','Prepare/start simulation and open terminal')}</button>`:''}<p>${T('PowerShell عملية على جهاز المضيف، مستقلة عن جهاز المحاكاة.','PowerShell runs on the host, independently of the simulated device.')}</p><button class="btn" data-terminal-native>${T('فتح PowerShell للمضيف — ConPTY','Open host PowerShell — ConPTY')}</button><button class="btn" data-terminal-device>${T('بدء جهاز محلي','Start native device')}</button>`,{invoker:payload.invoker||document.activeElement,onMount:host=>{for(const [selector,command] of [['[data-terminal-prepare]',surface+'.prepareNodeRun'],['[data-terminal-native]',surface+'.openHostPowerShell'],['[data-terminal-device]',surface+'.startNativeDevice']]){const button=host.querySelector(selector);if(button)button.onclick=async()=>{button.disabled=true;try{workspace.closeMenu();const result=await registry.execute(command,{route:'in-place-terminal-chooser',nodeId:targetId});if(result?.ok===false)workspace.status(result.reason||result.code,'error');}catch(error){workspace.status(error.message,'error');}finally{button.disabled=false;}};}}});return {ok:true,status:'TERMINAL_PREPARATION_CHOOSER',reasonCode:a.code};
 };
 const id=surface+'.openTerminal';registry.register(id,'W03RunDomain',T('فتح طرفية العقدة','Open node terminal'),primaryOpen,()=>!rolePending(selected())&&authoredNodeTerminalEligible(surface,selected())?true:{enabled:false,code:rolePending(selected())?'ROLE_COMMIT_PENDING':'NODE_TERMINAL_CAPABILITY_ABSENT',reason:T('حدد جهاز محاكاة محفوظًا أولًا.','Select a committed simulated device first.')});
 mountAuthoredSpatialActions({surface,domain,workspace,registry});
 if(surface==='labs'||surface==='enterprise'){
  const command=surface+'.addAppliance';
  registry.register(command,domain.owner,T('إضافة أجهزة','Add devices'),
   payload=>openNativeApplianceBatchPicker({surface,domain,workspace,invoker:payload?.invoker,refresh:()=>window.CEPFoundation?.m0Composition?.presentation?.refresh?.()}),
   ()=>(surface==='enterprise'?domain.authoring:domain.lifecycle)!=='PUBLISHED'&&!domain.pendingPublication&&!domain.publicationPending&&domain.storageState!=='unavailable');
  if(surface==='labs')workspace.toolbar([...new Set([...workspace.toolbarIds,command])],{contextProvider:workspace.toolbarContextProvider});
 }
 let preparing=false;
 const prepare=async(payload    ={})=>{
  if(preparing)return {ok:false,code:'NODE_RUN_PREPARATION_PENDING'};
  const target=selected();if(payload.nodeId&&payload.nodeId!==target?.id)return {ok:false,code:'NODE_SELECTION_CHANGED'};if(rolePending(target))return {ok:false,code:'ROLE_COMMIT_PENDING'};if(!authoredNodeTerminalEligible(surface,target))return {ok:false,code:'NODE_TERMINAL_CAPABILITY_ABSENT'};
  if(baselineRequired())return {ok:false,code:'ENTERPRISE_BASELINE_REQUIRED',reason:baselineReason()};
  if(target.nativeApplianceProfileId)return registry.execute(surface+'.startNativeDevice',payload);
  const targetId=target.id;preparing=true;
  try{
  const wholeEnvironment=payload.environment===true;
  await refresh();if(selected()?.id!==targetId)return {ok:false,code:'NODE_SELECTION_CHANGED'};if(!wholeEnvironment&&availability().enabled)return await open(targetId);
  const sourceClient=domain.persistence||new DomainWorkingStateClient(surface),sourceId=domain.workingStateId||'current';
  if(domain.workingPersistenceBinding)await domain.workingPersistenceBinding.flush();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  let saved;for(let attempt=0;attempt<3;attempt++){try{saved=await domain.saveDraft(sourceId);break;}catch(error){if(error.message!=='W03_SAVE_NEWER_LOCAL_EDITS'||attempt===2||selected()?.id!==targetId)throw error;}}if(saved?.persisted!==true)throw Error('AUTHORED_SOURCE_SAVE_REQUIRED');
  const source=await sourceClient.read(sourceId);if(source.state!=='READY')throw Error('AUTHORED_SOURCE_READBACK_REQUIRED');
  const compiled=await compileAuthoredRunInput(surface,source.payload);
  if(selected()?.id!==targetId||!compiled.devices.some(d=>d.id===targetId))return {ok:false,code:'NODE_SELECTION_CHANGED'};
  const entry=wholeEnvironment?await runs.read(runs.slot(surface,compiled.source.definitionId,compiled.source.definitionDigest,0,'environment')):await readSlot(target);
  const preparationRuntime=entry.runtime;
  if(selected()?.id!==targetId)return {ok:false,code:'NODE_SELECTION_CHANGED'};
  if(preparationRuntime.run.pending)return {ok:false,code:'RUN_LIFECYCLE_PENDING'};
  if(['RUNNING','PAUSED'].includes(preparationRuntime.run.lifecycle)){if(wholeEnvironment)environmentEntry=entry;await refresh();return await open(targetId);}
  if(['STOPPED','COMPLETED','FAILED'].includes(preparationRuntime.run.lifecycle)){const previousProviderId=preparationRuntime.descriptor().id;for(const tab of owner.tabsSnapshot())if(tab.providerId===previousProviderId)owner.closeTab(tab.presentationId);if(!preparationRuntime.sealedReceipt){preparationRuntime.sealPreview();await preparationRuntime.flushWorkingPersistence();}await preparationRuntime.beginNewRun();owner.providers.delete(previousProviderId);}
  if(['BLOCKED','READY'].includes(preparationRuntime.run.lifecycle)){
   const previousProviderId=preparationRuntime.descriptor().id;
   await preparationRuntime.beginNewRun({supersedeUnstarted:true});owner.providers.delete(previousProviderId);
  }
  const targetDevice=compiled.devices.find(device=>device.id===targetId);
  const peerIds=new Set(targetDevice.links?.map(link=>link.peerId));
  const devices=[targetDevice,...compiled.devices.filter(device=>peerIds.has(device.id)).map(peer=>({
    ...peer,observedOnly:true,capabilities:[],links:[]
  }))];
  preparationRuntime.bindAuthoredInput({...compiled,devices:wholeEnvironment?compiled.devices:devices});
  const receipt=await entry.scoped.save('current',preparationRuntime.workingState());if(receipt.persisted!==true)throw Error('AUTHORED_RUN_SAVE_REQUIRED');
  const prepared=preparationRuntime.prepare({invocationId:'node-prepare-'+crypto.randomUUID()});if(!prepared.ok)throw Error('AUTHORED_RUN_PREFLIGHT_FAILED');await preparationRuntime.flushWorkingPersistence();
  preparationRuntime.lifecycle('start');await preparationRuntime.flushWorkingPersistence();
  const read=await entry.scoped.read();if(read.payload?.runId!==preparationRuntime.runId||read.payload?.run?.lifecycle!=='RUNNING')throw Error('AUTHORED_RUN_START_READBACK_REQUIRED');
  if(selected()?.id!==targetId)return {ok:false,code:'NODE_SELECTION_CHANGED'};
  if(wholeEnvironment)environmentEntry=entry;
  await refresh();return await open(targetId);
  }finally{preparing=false;render();}
 };
 registry.register(surface+'.prepareNodeRun','W03RunDomain',T('إعداد وفتح طرفية العقدة هنا','Prepare and open node terminal here'),prepare,()=>!rolePending(selected())&&authoredNodeTerminalEligible(surface,selected())?true:{enabled:false,code:'NODE_TERMINAL_CAPABILITY_ABSENT',reason:T('اختر جهاز محاكاة مؤهلًا.','Select an eligible simulated device.')});
 registry.register(surface+'.prepareEnvironmentRun','W03RunDomain',T('بدء تشغيل البيئة','Start environment Run'),
  payload=>selected()?.nativeApplianceProfileId&&['labs','enterprise'].includes(surface)?
    openNativeRunPicker({surface,workspace,domain,selected,slot,runs,open,invoker:payload?.invoker,environment:true}):
    prepare({...payload,environment:true}),()=>!rolePending(selected())&&authoredNodeTerminalEligible(surface,selected()));
 const portableEntry=()=>surface==='labs'&&selected()?[...runs.entries.values()].reverse().find(entry=>
   entry.runtime.manifest.mode==='NATIVE_DEVICE'&&entry.runtime.run.lifecycle==='STOPPED'&&
   entry.runtime.sourceLatest.definitionId===domain.definition.id&&entry.runtime.sourceLatest.definitionRevision===domain.definition.revision&&
   entry.runtime.devices.some(device=>device.id===selected()?.id)&&
   entry.runtime.lifecycleTransitions.findLast(transition=>transition.stage==='COMPLETED'&&transition.action==='stop')
     ?.nativeReceipt?.instances?.every(instance=>instance.engine==='qemu')):null;
 if(surface==='labs')registry.register('labs.exportNativeLab','W03RunDomain',T('تصدير مختبر QEMU','Export QEMU Lab'),payload=>{
   const entry=portableEntry();
   if(!entry)throw Error('APPLIANCE_PORTABLE_LAB_STOPPED_NATIVE_RUN_REQUIRED');
   workspace.picker(T('تصدير مختبر QEMU','Export QEMU Lab'),'<form data-portable-native-export><button class="btn" type="submit"></button><output dir="auto" role="status"></output></form>',{
     invoker:payload?.invoker,onMount:host=>{
       const form                =host.querySelector('form'),submit=form.querySelector('button'),feedback=form.querySelector('output');
       const operationId=crypto.randomUUID(),name=domain.definition.title||domain.definition.id;
       submit.textContent=T('إنشاء حزمة محلية','Create local bundle');
       form.onsubmit=async event=>{
         event.preventDefault();
         submit.disabled=true;
         try{
           if(portableEntry()!==entry)throw Error('APPLIANCE_PORTABLE_LAB_RUN_CHANGED');
           await runs.refresh(entry);
           if(portableEntry()!==entry)throw Error('APPLIANCE_PORTABLE_LAB_RUN_CHANGED');
           const result=await exportNativeLab(entry,name,operationId);
           feedback.textContent=T('ملف الحزمة المحلي','Local bundle manifest')+' · '+result.file;
         }catch(error){feedback.textContent=error.message||String(error);}
         finally{submit.disabled=false;}
       };
     }
   });
   return {ok:true};
 },()=>Boolean(portableEntry()));
 if(surface==='scenarios')registry.register('scenarios.conditionalRun','W03RunDomain',T('التشغيل الشرطي','Conditional Run'),async()=>{
  const definitionId=domain.definition.id;
  const entry=await runs.read(runs.slot(surface,definitionId,'conditional',1,'tabletop'));
  if(domain.definition.id!==definitionId)return {ok:false,code:'SCENARIO_SELECTION_CHANGED'};
  const simulation=entry.runtime;
  workspace.picker(T('التشغيل الشرطي','Conditional Run'),'<div data-scenario-run></div>',{onMount:(container            )=>{
   const panel=container.querySelector             ('[data-scenario-run]');
   const draw=(error='')=>{
    if(!panel?.isConnected)return;
    panel.replaceChildren();
    const state=simulation.scenarioState(),life=simulation.run.lifecycle;
    const status=document.createElement('p');status.setAttribute('role','status');
    status.textContent=error||(state?`${state.definitionId} · ${state.revision} · ${life} · ${state.status}${state.next?` · ${state.next.title}`:''}`:T('يمكنك بدء تشغيل من المراجعة المحفوظة.','Start a Run from the saved revision.'));
    panel.append(status);
    const button=(label       ,action       ,run                  )=>{
     const control=document.createElement('button');control.type='button';control.className='btn';control.textContent=label;control.dataset.scenarioRunAction=action;
     control.onclick=async()=>{
      if(entry.inputPending)return;entry.inputPending=true;
      for(const item of panel.querySelectorAll('button'))item.disabled=true;
      try{await run();draw();}catch(failure){draw(String(failure.message));}finally{entry.inputPending=false;}
     };panel.append(control);
    };
    if(['RUNNING','PAUSED'].includes(life)){
     if(life==='RUNNING'&&state?.status==='ACTIVE'){
      const outcomes=[['passed',T('نجح','Passed')],['failed',T('أخفق','Failed')],['skipped',T('تم التخطي','Skipped')]]         ;
      for(const [outcome,label] of outcomes)button(label,outcome,async()=>{
       simulation.advanceScenario({elementId:state.next.id,sequence:state.sequence,outcome});
       await simulation.flushWorkingPersistence();
      });
     }
     button(T('إنهاء التشغيل','End Run'),'stop',async()=>{simulation.lifecycle('stop');await simulation.flushWorkingPersistence();});
    }else if(['PREPARING','READY','BLOCKED','STOPPED','COMPLETED','FAILED'].includes(life)){
     button(T('بدء تشغيل','Start Run'),'start',async()=>{
      if(domain.definition.id!==definitionId)throw Error('SCENARIO_SELECTION_CHANGED');
      const sourceId=domain.workingStateId||'current';
      if(domain.workingPersistenceBinding)await domain.workingPersistenceBinding.flush();
      const saved=await domain.saveDraft(sourceId);
      if(saved?.persisted!==true)throw Error('AUTHORED_SOURCE_SAVE_REQUIRED');
      const source=await domain.persistence.read(sourceId);
      if(source.state!=='READY'||source.payload?.definition?.id!==definitionId)throw Error('AUTHORED_SOURCE_READBACK_REQUIRED');
      const compiled=await compileAuthoredRunInput(surface,source.payload);
      if(!compiled.source.conditionalPlan)throw Error('SCENARIO_CONDITIONAL_PLAN_REQUIRED');
      if(['STOPPED','COMPLETED','FAILED'].includes(life)){
       if(!simulation.sealedReceipt){simulation.sealPreview();await simulation.flushWorkingPersistence();}
       await simulation.beginNewRun();
      }else if(life!=='PREPARING')await simulation.beginNewRun({supersedeUnstarted:true});
      simulation.bindAuthoredInput(compiled);
      const prepared=simulation.prepare({invocationId:crypto.randomUUID()});
      if(!prepared.ok)throw Error('AUTHORED_RUN_PREFLIGHT_FAILED');
      await simulation.flushWorkingPersistence();
      simulation.lifecycle('start');await simulation.flushWorkingPersistence();
     });
    }
   };
   draw();
  }});
  return {ok:true,status:'SCENARIO_CONDITIONAL_RUN_OPEN',runId:simulation.runId,slot:entry.slot};
 });
 const render=()=>{
  const host=document.querySelector('#domainContext')||document.querySelector('#rightPane .pbody');if(!host)return;if(!selected()){host.querySelector('[data-node-session-access]')?.remove();return;}
  const a=availability(),exportRun=portableEntry()?.runtime.runId,key=JSON.stringify([selected()?.id,a.code,preparing,exportRun,document.documentElement.lang]);let region=host.querySelector             ('[data-node-session-access]');
  if(region?.dataset.binding===key)return;
  if(!region){region=document.createElement('section');region.dataset.nodeSessionAccess='true';region.style.cssText='padding:12px;border-block-start:1px solid var(--line);font-size:12px;overflow-wrap:anywhere';host.append(region);}
  region.dataset.binding=key;region.replaceChildren();const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=T('فتح طرفية العقدة','Open node terminal');button.disabled=opening||preparing;button.title=a.reason;button.onclick=()=>void primaryOpen({invoker:button}).catch(failure=>workspace.status(failure.message,'error'));region.append(button);const nativeButton=document.createElement('button');nativeButton.type='button';nativeButton.className='btn';nativeButton.dataset.nodeHostPowershell=surface;nativeButton.textContent=T('PowerShell للمضيف · ConPTY','Host PowerShell · ConPTY');nativeButton.title=T('جلسة مستقلة على جهاز Windows المضيف','Independent session on the Windows host');nativeButton.onclick=()=>void dispatch(surface+'.openHostPowerShell',{route:'node-context-native-terminal'}).then(result=>{if(result?.ok===false)workspace.status(result.code,'error');}).catch(error=>workspace.status(error.message,'error'));region.append(nativeButton);
  if(!a.enabled){const reason=document.createElement('p');reason.textContent=a.reason;region.append(reason);}
  if(exportRun){
   const button=document.createElement('button');button.className='btn';button.dataset.exportPortableNativeLab='true';
   button.textContent=T('تصدير مختبر QEMU','Export QEMU Lab');
   button.onclick=()=>void dispatch('labs.exportNativeLab',{invoker:button}).catch(error=>workspace.status(error.message,'error'));
   region.append(button);
  }
  if(!a.enabled&&authoredNodeTerminalEligible(surface,selected())){const prepareButton=document.createElement('button');prepareButton.className='btn';prepareButton.dataset.nodePrepareTerminal=surface;prepareButton.textContent=T('إعداد وفتح الطرفية هنا','Prepare and open terminal here');prepareButton.disabled=preparing;prepareButton.onclick=()=>void dispatch(surface+'.prepareNodeRun',{route:'in-place-node-terminal'}).catch(failure=>workspace.status(String(failure.message),'error'));region.append(prepareButton);}
 };
 const observer=new MutationObserver(()=>render());observer.observe(document.querySelector('#rightPane'),{childList:true,subtree:true});
 const labRuntimeBinding=()=>{
  if(surface!=='labs'||domain.lastSavedVersion!==domain.version)return null;
  const source=domain.definition,capabilities=new Set        (),tools=Object.create(null),observations=[];
  for(const tab of owner.tabsSnapshot()){
    if(!sessionAvailability(tab).enabled)continue;
    const sourceTab=owner.tab(sessionRouter.contextRootFor(tab.presentationId));
    const entry=runs.byTab(sourceTab)||[...runs.entries.values()].find(item=>
      item.runtime.runId===sourceTab?.runId&&item.runtime.manifest.mode==='NATIVE_DEVICE');
    if(!entry||entry.runtime.sourceLatest.definitionId!==source.id||entry.runtime.sourceLatest.definitionRevision!==source.revision)continue;
    const descriptor=owner.providerDescriptor(tab.providerId),session    =owner.readRuntimeSession(tab.presentationId);
    if(!session||descriptor.connected===false||descriptor.rawTerminal&&['completed','error','unavailable'].includes(session.presentation?.state))continue;
    capabilities.add(descriptor.runtimeTruth);
    for(const capability of descriptor.capabilities)capabilities.add(capability);
    if(descriptor.runtimeTruth==='INTERNAL_SIMULATION'){
      for(const capability of entry.runtime.devices.find(device=>device.id===sourceTab?.deviceId)?.capabilities||[])capabilities.add(capability);
    }
    tools[descriptor.id]={providerId:descriptor.id,runtimeTruth:descriptor.runtimeTruth,revision:descriptor.contract?.version};
    observations.push({deviceId:sourceTab.deviceId,runId:sourceTab.runId,providerId:descriptor.id,
      runtimeTruth:descriptor.runtimeTruth,sessionId:session.id,epoch:session.epoch,
      instanceId:session.deviceBinding?.instanceId,containerId:session.containerBinding?.target?.containerId});
  }
  if(!observations.length)return null;
  return {sourceKind:'CEP_INTERNAL_DOMAIN_PROVIDER',current:true,tools,
    environmentBinding:{capabilities:[...capabilities],revision:source.environment?.revision||null,observations}};
 };
 const activate=async({nodeId=selected()?.id,route='node-body-open'}={})=>{const node=selected();if(!nodeId||nodeId!==node?.id)return {ok:false,code:'NODE_SELECTION_CHANGED'};if(rolePending(node)||!authoredNodeTerminalEligible(surface,node)){const denied=availability();workspace.status(denied.reason||denied.code,'info');return {ok:false,...denied};}try{const result=await dispatch(availability().enabled?id:surface+'.prepareNodeRun',{nodeId,route});if(result?.ok===false)workspace.status(result.reason||result.code,'error');return result;}catch(failure){const code=String(failure?.message||failure);workspace.status(code,'error');return {ok:false,code};}};
 document.addEventListener('dblclick',event=>{const element=event.target           ,node=element?.closest?.('[data-node]');if(!node||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||element.closest('input,textarea,[contenteditable=true],[data-port],[data-resize-handle],button,a,select'))return;if(surface==='scenarios'&&!document.querySelector('[data-tool="select"][aria-pressed="true"]'))return;if(['labs','enterprise'].includes(surface)&&window.CEPFoundation?.spatialTools?.view?.()?.svg?.contains(node))return;const nodeId=node.getAttribute('data-node');if(nodeId!==selected()?.id)return;const a=availability();if(a.enabled||authoredNodeTerminalEligible(surface,selected())){event.preventDefault();event.stopImmediatePropagation();void activate({nodeId,route:'node-body-doubleclick'});}else workspace.status(a.reason,'info');},true);
 const timer=setInterval(()=>{if(document.visibilityState==='visible'&&!opening)void refresh();},2000);window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});void refresh();return {availability,refresh,owner,runs,labRuntimeBinding,get sessionRouter(){return sessionRouter},get runtime(){return runtime},get terminal(){return terminal},get nativeTerminal(){return nativeTerminal},get nativeRuntime(){return nativeRuntime},get nativeOwner(){return nativeOwner},activate,open:()=>registry.execute(id,{route:'node-body-doubleclick'})};
}
export async function consumeNodeSessionRoute({registry,domain,workspace}    ){
 const params=new URLSearchParams(location.search);if(params.get('nodeTerminal')!=='1')return;
 const runtime=domain?.runtime,deviceId=params.get('deviceId'),runId=params.get('runId');
 if(!runtime||!runId||runtime.runId!==runId||!deviceId){workspace.status(T('ربط التشغيل أو الجهاز غير متاح.','The exact Run or device binding is unavailable.'),'error');return;}
 const a=registry.availability('OPEN_TERMINAL',{deviceId});if(!a.enabled){workspace.status(a.reason,'info');return;}
 const result=await registry.execute('OPEN_TERMINAL',{deviceId,route:'bound-node-session-route'});
 if(result?.ok!==true)workspace.status(result?.code||'RUN_SESSION_OPEN_FAILED','error');
}
