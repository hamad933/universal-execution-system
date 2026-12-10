import {productText as T} from '../global/preferences/language-policy.js';

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         // Capability-bound identity, separate from terminal presentation.

/** Routes capability requests only. Engines, input streams and session state stay with providers. */
export class TerminalSessionRouter {
  failures=new Map               ();
  pending=false;
  requestVersion=0;
  owner    =null;workspace    =null;openReal                               =null;present                                             =null;
  constructor(owner    ,workspace    ,openReal                             ,present                                           ){
    this.owner=owner;this.workspace=workspace;this.openReal=openReal;this.present=present;
    owner.modeRoutes??=new Map();owner.realTargetApprovals??=new Set();
  }
  identity(presentationId=this.owner.activePresentationId)                       {
    const tab=this.owner.tab(presentationId);if(!tab)throw Error('TERMINAL_ROUTE_STALE_PRESENTATION');
    const provider=this.owner.providerDescriptor(tab.providerId),session=this.owner.readRuntimeSession(presentationId);
    if(!provider||!session||session.id!==tab.runtimeSessionId)throw Error('TERMINAL_ROUTE_STALE_SESSION');
    const real=provider.runtimeTruth==='WINDOWS_CONPTY';
    const sim=this.simulationFor(presentationId),contextTab=sim?this.owner.tab(sim):null;
    return {presentationId,runtimeSessionId:session.id,providerId:tab.providerId,providerImplementation:this.owner.providerRuntime(tab.providerId)?.constructor?.name||provider.id,authoredContext:contextTab?{runId:contextTab.runId,deviceId:contextTab.deviceId,source:this.owner.providerRuntime(contextTab.providerId)?.sourceLatest||null}:null,runId:tab.runId||null,deviceId:tab.deviceId||null,
      source:(()=>{const runtime=this.owner.providerRuntime(tab.providerId);return runtime?.sourceLatest?{...runtime.sourceLatest,runId:runtime.runId}:tab.runtimeIdentity})(),target:{kind:real?'LOCAL_WINDOWS':'SIMULATION',id:real?'local-windows-host':session.deviceId},
      lifecycle:session.presentation?.state||'unknown',lastAcknowledgedInputSequence:Number(session.inputAcknowledgedSequence??session.history?.length??0),inputSequenceScope:real?'CLIENT_ATTACHMENT':'RUN_INVOCATION_LOG',lastAcknowledgedOutputSequence:Number(session.outputCursor??session.lines?.length??0),capabilities:[...(provider.capabilities||[])],authorized:real?this.owner.realTargetApprovals.has(presentationId):true};
  }
  simulationFor(id       ){const tab=this.owner.tab(id);if(tab?.providerId?.startsWith('InternalSimulationAdapter'))return id;return [...this.owner.modeRoutes.entries()].find(([,route]    )=>route.real===id)?.[0]||null;}
  logicalId(id       ){return this.simulationFor(id)||id;}
  normalizeActive(){const active=this.owner.activePresentationId;if(!active)return;const desired=this.presentationFor(active);if(desired!==active&&this.owner.tab(desired))this.owner.selectTab(desired);}
  presentationFor(id       ){const sim=this.logicalId(id),route=this.owner.modeRoutes.get(sim);return route?.mode==='real'&&this.owner.tab(route.real)?route.real:sim;}
  logicalTabs(tabs=this.owner.tabsSnapshot()){
    const seen=new Set        ();return tabs.flatMap(tab=>{const logicalPresentationId=this.logicalId(tab.presentationId);if(seen.has(logicalPresentationId))return [];seen.add(logicalPresentationId);return [{...(tabs.find(t=>t.presentationId===this.presentationFor(logicalPresentationId))||tab),logicalPresentationId}];});
  }
  closeLogical(id       ){const sim=this.logicalId(id),route=this.owner.modeRoutes.get(sim);if(typeof route?.unsubscribe==='function')route.unsubscribe();if(route&&this.owner.tab(route.real))this.owner.closeTab(route.real);this.owner.modeRoutes.delete(sim);this.failures.delete(sim);if(this.owner.tab(sim))this.owner.closeTab(sim);this.normalizeActive();if(this.logicalTabs().length<2)this.owner.setLayout('single');}
  reorderLogical(id       ,delta       ){
    const tabs=this.logicalTabs(),logical=this.logicalId(id),index=tabs.findIndex(t=>t.logicalPresentationId===logical),target=Math.max(0,Math.min(tabs.length-1,index+delta));if(index<0||index===target)return;
    const [moved]=tabs.splice(index,1);tabs.splice(target,0,moved);
    const order=tabs.flatMap(t=>{const route=this.owner.modeRoutes.get(t.logicalPresentationId);return [t.logicalPresentationId,...(route&&this.owner.tab(route.real)?[route.real]:[])];});
    for(let i=0;i<order.length;i++){const current=this.owner.tabsSnapshot().findIndex(t=>t.presentationId===order[i]);this.owner.reorderTab(order[i],i-current);}
  }
  async returnToSimulation(id=this.owner.activePresentationId){const sim=this.simulationFor(id);if(!sim||!this.owner.tab(sim))throw Error('TERMINAL_SIMULATION_ROUTE_UNAVAILABLE');const route=this.owner.modeRoutes.get(sim);if(route)route.mode='simulation';this.owner.selectTab(sim);await this.present(sim);return {ok:true,handled:true,presentationId:sim};}
  async requestReal(presentationId=this.owner.activePresentationId){
    if(this.pending)return {ok:true,handled:true,status:'REAL_TARGET_CONFIRMATION_PENDING'};
    const sim=this.simulationFor(presentationId),prior=sim?this.owner.modeRoutes.get(sim):null;
    if(prior?.consent&&this.owner.tab(prior.real)){
      let session=this.owner.readRuntimeSession(prior.real);const tab=this.owner.tab(prior.real),provider=this.owner.providerDescriptor(tab.providerId);
      if(['error','unavailable'].includes(session?.presentation?.state)){try{const remote=await this.owner.providerRuntime(tab.providerId).probeSession(tab.runtimeSessionId);session={...session,epoch:remote.epoch,presentation:{state:remote.state}};}catch(error){this.failures.set(sim,'NATIVE_SESSION_REACHABILITY_UNKNOWN');return {ok:false,handled:true,status:'NATIVE_SESSION_REACHABILITY_UNKNOWN',sessionPreserved:true};}}
      if(session&&provider?.connected!==false&&(!prior.nativeEpoch||prior.nativeEpoch===session.epoch)&&!['completed','error','unavailable'].includes(session.presentation?.state)){this.failures.delete(sim);prior.mode='real';this.owner.selectTab(prior.real);await this.present(prior.real);return {ok:true,handled:true,status:'REAL_SESSION_RESUMED',...this.identity(prior.real)};}
      this.failures.set(sim,'NATIVE_SESSION_ENDED_OR_IDENTITY_CHANGED');
    }
    if(sim){
      let saved=null;try{saved=JSON.parse(sessionStorage.getItem('cep.operational.real-route:'+this.owner.tab(sim).runtimeSessionId)||'null')}catch{}
      if(saved?.consent===true&&saved.targetId==='local-windows-host'&&saved.simRunId===this.owner.tab(sim).runId&&typeof saved.runtimeSessionId==='string'&&saved.providerId==='WindowsConptyRuntimeAdapter'&&typeof saved.nativeEpoch==='string'&&saved.nativeEpoch.length>0&&saved.authoredNodeId===this.owner.tab(sim).deviceId){
        this.pending=true;const activeBefore=this.owner.activePresentationId;try{const result=await this.openReal({sessionId:saved.runtimeSessionId,expectedNativeEpoch:saved.nativeEpoch,expectedNativeRunId:saved.nativeRunId,activate:false,simulationPresentationId:sim});if(result?.ok===true){this.bindReal(sim,result,saved.acknowledgedAt);if(this.owner.activePresentationId===activeBefore)await this.present(result.presentationId);return {ok:true,handled:true,status:'REAL_SESSION_REATTACHED',...this.identity(result.presentationId)};}}catch{}finally{this.pending=false;}
      }
    }
    this.pending=true;const version=++this.requestVersion;
    this.workspace.picker(T('تأكيد التنفيذ الحقيقي','Confirm real execution'),`<section data-real-target-confirmation><strong>REAL EXECUTION TARGET: Local Windows Host</strong><p>PROVIDER: WindowsConptyRuntimeAdapter</p>${sim&&this.failures.has(sim)?'<p role="status">'+T('انتهت الجلسة الأصلية أو تغيرت هويتها؛ التأكيد سيفتح عملية جديدة.','The previous session ended or its identity changed; confirmation opens a new process.')+'</p>':''}<p>${T('هذه جلسة على جهاز Windows المضيف، وليست داخل جهاز المحاكاة.','This session runs on the Windows host, not inside the simulated device.')}</p><button class="btn" data-confirm-real>${T('تأكيد التنفيذ الحقيقي','Confirm real execution')}</button><button class="btn" data-cancel-real>${T('إلغاء','Cancel')}</button><output role="alert"></output></section>`,{onClose:()=>{if(this.pending){this.pending=false;this.requestVersion++;}},onMount:root=>{
      root.querySelector('[data-cancel-real]').onclick=()=>{this.requestVersion++;this.pending=false;this.workspace.closeMenu();if(sim)this.present(sim);};
      root.querySelector('[data-confirm-real]').onclick=async event=>{const button=event.currentTarget,activeBefore=this.owner.activePresentationId;button.disabled=true;try{
        if(sim&&!this.owner.tab(sim))throw Error('TERMINAL_SIMULATION_ROUTE_STALE');
        const result=await this.openReal({activate:false,simulationPresentationId:sim});if(version!==this.requestVersion){if(result?.ok===true){const tab=this.owner.tab(result.presentationId);await this.owner.providerRuntime(tab.providerId).close(tab.runtimeSessionId);this.owner.closeTab(tab.presentationId);}return;}if(result?.ok!==true)throw Error(result?.code||'REAL_PROVIDER_UNAVAILABLE');
        this.bindReal(sim,result);
        this.pending=false;this.workspace.closeMenu(false);if(this.owner.activePresentationId===activeBefore)this.present(result.presentationId);
      }catch(error){if(version!==this.requestVersion)return;const message=String(error.message||error);this.failures.set(sim||presentationId,message);const output=root.querySelector('output');if(output)output.textContent=message;button.disabled=false;this.pending=false;this.present(this.owner.activePresentationId,{focus:false});}};
    }});return {ok:true,handled:true,status:'REAL_TARGET_CONFIRMATION_REQUIRED'};
  }
  bindReal(sim            ,result    ,acknowledgedAt=new Date().toISOString()){
    this.failures.delete(sim);
    this.owner.realTargetApprovals.add(result.presentationId);
    const tab=this.owner.tab(result.presentationId),runtime=this.owner.providerRuntime(tab.providerId),session=this.owner.readRuntimeSession(result.presentationId);
    const route    ={real:result.presentationId,mode:'real',runtimeSessionId:tab.runtimeSessionId,consent:true,targetId:'local-windows-host',providerId:tab.providerId,nativeEpoch:session.epoch,nativeRunId:session.runId,authoredNodeId:sim?this.owner.tab(sim).deviceId:null,acknowledgedAt,simRunId:sim?this.owner.tab(sim).runId:null};
    if(sim){const previous=this.owner.modeRoutes.get(sim);if(typeof previous?.unsubscribe==='function')previous.unsubscribe();if(previous?.real&&previous.real!==result.presentationId&&this.owner.tab(previous.real)){this.owner.closeTab(previous.real);this.owner.realTargetApprovals.delete(previous.real);}this.owner.modeRoutes.set(sim,route);try{sessionStorage.setItem('cep.operational.real-route:'+this.owner.tab(sim).runtimeSessionId,JSON.stringify(route))}catch{}
      route.unsubscribe=runtime.subscribe(tab.runtimeSessionId,event=>{if(event?.type==='closed'||event?.type==='state'&&event?.state==='completed'){if(this.owner.activePresentationId===result.presentationId&&this.owner.tab(sim))this.returnToSimulation(result.presentationId);}});
    }
  }
  async command(input    ){
    if(input.rawStream||!['keyboard','paste'].includes(input.inputOrigin))return null;
    const tab=this.owner.tab(input.presentationId),provider=tab&&this.owner.providerDescriptor(tab.providerId);if(provider?.runtimeTruth!=='INTERNAL_SIMULATION')return null;
    const command=String(input.rawInput||'').trim().toLowerCase();
    if(command===':status')return {ok:true,handled:true,output:'CEP session route: '+JSON.stringify(this.identity(input.presentationId))};
    if(['clear','cls','clear-host'].includes(command))return {ok:true,handled:true,status:'CLEAR_LIVE_VIEW',clearLiveView:true};
    if(['sim',':sim'].includes(command))return this.returnToSimulation(input.presentationId);
    if(['powershell','ps',':real powershell'].includes(command))return this.requestReal(input.presentationId);
    return null;
  }
}
