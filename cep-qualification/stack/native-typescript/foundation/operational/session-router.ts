import {productText as T} from '../global/preferences/language-policy.js';
import {mountContextualCompletion,type CompletionCandidate} from '../global/contextual-completion.js';
import type {applianceSessionActions} from './appliance-actions.js';

export type TerminalTargetBinding={presentationId:string;runtimeSessionId:string;providerId:string;providerImplementation:string;authoredContext:any;runId:string|null;deviceId:string|null;source:any;target:{kind:'SIMULATION'|'LOCAL_WINDOWS'|'CONTAINER'|'DEVICE'|'UNKNOWN'|'SSH'|'WINRM';id:string};capabilities:string[];authorized:boolean;lifecycle:string;lastAcknowledgedInputSequence:number;lastAcknowledgedOutputSequence:number;inputSequenceScope:'RUN_INVOCATION_LOG'|'CLIENT_ATTACHMENT'}; // Capability-bound identity, separate from terminal presentation.
type TerminalMode='simulation'|'real'|'container'|'device';
type RouteSlot={real:string;runtimeSessionId:string;nativeEpoch:string;nativeRunId:string;authoredNodeId:string;simRunId:string;targetId:string;providerId:string;consent:boolean;acknowledgedAt:string;target?:any;unsubscribe?:()=>void};
type LogicalRoute={active:TerminalMode;real?:RouteSlot;container?:RouteSlot;device?:RouteSlot};
type ContainerActions={resolve:(input:any)=>Promise<any>;open:(input:any)=>Promise<any>;
  discover:(input:any)=>Promise<any>;start:(id:string,candidate:any)=>Promise<any>;provision:(id:string,image:any)=>Promise<any>};

export function terminalModeIntent(value:string,mode:TerminalMode|'unavailable'){
  if(/[\r\n\0-\x08\x0b-\x1f]/.test(value))return null;
  const command=value.trim();
  if(/^:device$/i.test(command))return {mode:'device',query:''} as const;
  if(mode==='device'&&!command.startsWith(':'))return null;
  if(/^:?sim$/i.test(command))return {mode:'simulation',query:''} as const;
  if(/^(?::ps|:?powershell|:real[ \t]+powershell)$/i.test(command)||mode!=='container'&&/^ps$/i.test(command)){
    return {mode:'real',query:''} as const;
  }
  const match=/^:?container(?:[ \t]+([a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}))?$/i.exec(command);
  return match?{mode:'container' as const,query:match[1]??''}:null;
}

/** Routes capability requests only. Engines, input streams and session state stay with providers. */
export class TerminalSessionRouter {
  failures=new Map<string,string>();
  failureModes=new Map<string,'real'|'container'>();
  routes:Map<string,LogicalRoute>;
  readonly containerActions?:ContainerActions;
  readonly deviceActions?:ReturnType<typeof applianceSessionActions>;
  pending=false;
  requestVersion=0;
  lastNativeMode=new Map<string,number>();
  owner:any=null;workspace:any=null;openReal:((options?:any)=>Promise<any>)=null;present:((id:string,options?:{focus?:boolean})=>any)=null;
  constructor(owner:any,workspace:any,openReal:(options?:any)=>Promise<any>,present:(id:string,options?:{focus?:boolean})=>any,containerActions?:ContainerActions,
    deviceActions?:ReturnType<typeof applianceSessionActions>){
    this.owner=owner;this.workspace=workspace;this.openReal=openReal;this.present=present;
    owner.modeRoutes??=new Map();owner.realTargetApprovals??=new Set();
    this.routes=owner.modeRoutes;
    this.containerActions=containerActions;
    this.deviceActions=deviceActions;
  }
  identity(presentationId=this.owner.activePresentationId):TerminalTargetBinding {
    const tab=this.owner.tab(presentationId);if(!tab)throw Error('TERMINAL_ROUTE_STALE_PRESENTATION');
    const provider=this.owner.providerDescriptor(tab.providerId),session=this.owner.readRuntimeSession(presentationId);
    if(!provider||!session||session.id!==tab.runtimeSessionId)throw Error('TERMINAL_ROUTE_STALE_SESSION');
    const container=provider.runtimeTruth==='CONTAINER',real=provider.runtimeTruth==='WINDOWS_CONPTY',device=provider.runtimeTruth==='DEVICE';
    const root=this.contextRootFor(presentationId),contextTab=root?this.owner.tab(root):null;
    return {presentationId,runtimeSessionId:session.id,providerId:tab.providerId,providerImplementation:this.owner.providerRuntime(tab.providerId)?.constructor?.name||provider.id,authoredContext:contextTab?{runId:contextTab.runId,deviceId:contextTab.deviceId,source:this.owner.providerRuntime(contextTab.providerId)?.sourceLatest||null}:null,runId:tab.runId||null,deviceId:tab.deviceId||null,
      source:device?session.deviceBinding:container?{...session.containerBinding,execId:session.execId,epoch:session.epoch,transport:'docker-engine-exec'}:(()=>{const runtime=this.owner.providerRuntime(tab.providerId);return runtime?.sourceLatest?{...runtime.sourceLatest,runId:runtime.runId}:tab.runtimeIdentity})(),target:{kind:device?'DEVICE':container?'CONTAINER':real?'LOCAL_WINDOWS':provider.runtimeTruth==='INTERNAL_SIMULATION'?'SIMULATION':'UNKNOWN',id:device?session.deviceBinding.instanceId:container?session.containerBinding.target.containerId:real?'local-windows-host':session.deviceId},
      lifecycle:session.presentation?.state||'unknown',lastAcknowledgedInputSequence:Number(session.inputAcknowledgedSequence??session.history?.length??0),inputSequenceScope:real||container||device?'CLIENT_ATTACHMENT':'RUN_INVOCATION_LOG',lastAcknowledgedOutputSequence:Number(session.outputCursor??session.lines?.length??0),capabilities:[...(provider.capabilities||[])],authorized:real||container?this.owner.realTargetApprovals.has(presentationId):device?!!session.deviceBinding:provider.runtimeTruth==='INTERNAL_SIMULATION'};
  }
  mode(id:string):TerminalMode|'unavailable'{
    const tab=this.owner.tab(id),truth=tab&&this.owner.providerDescriptor(tab.providerId)?.runtimeTruth;
    return truth==='DEVICE'?'device':truth==='CONTAINER'?'container':truth==='WINDOWS_CONPTY'?'real':truth==='INTERNAL_SIMULATION'?'simulation':'unavailable';
  }
  contextRootFor(id:string){
    const linked=[...this.routes].find(([,route])=>route.real?.real===id||route.container?.real===id||route.device?.real===id)?.[0];
    if(linked&&this.owner.tab(linked))return linked;
    const mode=this.mode(id);
    return mode==='simulation'||mode==='device'?id:null;
  }
  simulationFor(id:string){const root=this.contextRootFor(id);return root&&this.mode(root)==='simulation'?root:null;}
  logicalId(id:string){return this.contextRootFor(id)||id;}
  normalizeActive(){const active=this.owner.activePresentationId;if(!active)return;const desired=this.presentationFor(active);if(desired!==active&&this.owner.tab(desired))this.owner.selectTab(desired);}
  presentationFor(id:string){const sim=this.logicalId(id),route=this.routes.get(sim),active=route?.active;const slot=active&&active!=='simulation'?route[active]:null;return slot&&this.owner.tab(slot.real)?slot.real:sim;}
  logicalTabs(tabs=this.owner.tabsSnapshot()){
    const seen=new Set<string>();return tabs.flatMap(tab=>{const logicalPresentationId=this.logicalId(tab.presentationId);if(seen.has(logicalPresentationId))return [];seen.add(logicalPresentationId);return [{...(tabs.find(t=>t.presentationId===this.presentationFor(logicalPresentationId))||tab),logicalPresentationId}];});
  }
  closeLogical(id:string){
    const sim=this.logicalId(id),route=this.routes.get(sim);
    for(const mode of ['real','container','device'] as const){
      const slot=route?.[mode],tab=slot&&this.owner.tab(slot.real);slot?.unsubscribe?.();
      if(tab){
        if(mode==='container')void this.owner.providerRuntime(tab.providerId).close(tab.runtimeSessionId).catch(error=>this.workspace.status(error.message,'error'));
        if(mode==='device')this.owner.providerRuntime(tab.providerId).releaseAttachment(tab.runtimeSessionId);
        this.owner.closeTab(tab.presentationId);this.owner.realTargetApprovals.delete(tab.presentationId);
      }
    }
    const runtimeId=this.owner.tab(sim)?.runtimeSessionId;
    try{if(runtimeId)sessionStorage.removeItem('cep.operational.container-route:'+runtimeId);}catch{}
    this.routes.delete(sim);this.failures.delete(sim);this.failureModes.delete(sim);
    const tab=this.owner.tab(sim);
    if(tab){
      const provider=this.owner.providerDescriptor(tab.providerId);
      if(provider?.runtimeTruth==='DEVICE'||!route&&provider?.runtimeTruth==='CONTAINER')this.owner.providerRuntime(tab.providerId).releaseAttachment?.(tab.runtimeSessionId);
      this.owner.closeTab(sim);
    }
    this.normalizeActive();if(this.logicalTabs().length<2)this.owner.setLayout('single');
  }
  reorderLogical(id:string,delta:number){
    const tabs=this.logicalTabs(),logical=this.logicalId(id),index=tabs.findIndex(t=>t.logicalPresentationId===logical),target=Math.max(0,Math.min(tabs.length-1,index+delta));if(index<0||index===target)return;
    const [moved]=tabs.splice(index,1);tabs.splice(target,0,moved);
    const order=tabs.flatMap(t=>{const route=this.routes.get(t.logicalPresentationId);return [t.logicalPresentationId,...[route?.real,route?.container,route?.device].filter(slot=>slot&&this.owner.tab(slot.real)).map(slot=>slot.real)];});
    for(let i=0;i<order.length;i++){const current=this.owner.tabsSnapshot().findIndex(t=>t.presentationId===order[i]);this.owner.reorderTab(order[i],i-current);}
  }
  private async returnToBase(id:string){
    const root=this.contextRootFor(id),mode=this.mode(root);
    if(!root||!['simulation','device'].includes(mode))throw Error('TERMINAL_ROUTE_STALE_PRESENTATION');
    const route=this.routes.get(root);
    if(route)route.active=mode as 'device'|'simulation';
    this.owner.selectTab(root);await this.present(root);
    return {ok:true,handled:true,presentationId:root};
  }
  async returnToSimulation(id=this.owner.activePresentationId){if(!this.simulationFor(id))throw Error('TERMINAL_SIMULATION_ROUTE_UNAVAILABLE');return this.returnToBase(id);}
  private currentSource(id:string,sim:string,source:any){
    const actual=this.owner.tab(sim);
    return this.owner.activePresentationId===id&&actual?.runId===source?.runId&&actual?.deviceId===source?.deviceId&&actual?.runtimeSessionId===source?.runtimeSessionId;
  }
  async requestReal(presentationId=this.owner.activePresentationId){
    if(this.pending)return {ok:true,handled:true,status:'REAL_TARGET_CONFIRMATION_PENDING'};
    const sim=this.contextRootFor(presentationId),source=sim&&this.owner.tab(sim),prior=sim?this.routes.get(sim)?.real:null;
    if(!source||!this.currentSource(presentationId,sim,source))return {ok:false,handled:true,code:'TERMINAL_ROUTE_STALE_PRESENTATION'};
    this.failureModes.set(sim||presentationId,'real');
    if(prior?.consent&&this.owner.tab(prior.real)){
      let session=this.owner.readRuntimeSession(prior.real);const tab=this.owner.tab(prior.real),provider=this.owner.providerDescriptor(tab.providerId);
      if(['error','unavailable'].includes(session?.presentation?.state)){this.pending=true;try{const remote=await this.owner.providerRuntime(tab.providerId).probeSession(tab.runtimeSessionId);session={...session,epoch:remote.epoch,presentation:{state:remote.state}};}catch(error){this.failures.set(sim,'NATIVE_SESSION_REACHABILITY_UNKNOWN');return {ok:false,handled:true,status:'NATIVE_SESSION_REACHABILITY_UNKNOWN',sessionPreserved:true};}finally{this.pending=false;}}
      if(!this.currentSource(presentationId,sim,source))return {ok:false,handled:true,code:'TERMINAL_ROUTE_STALE_PRESENTATION'};
      if(session&&provider?.connected!==false&&(!prior.nativeEpoch||prior.nativeEpoch===session.epoch)&&!['completed','error','unavailable'].includes(session.presentation?.state)){this.failures.delete(sim);this.routes.get(sim).active='real';this.owner.selectTab(prior.real);await this.present(prior.real);return {ok:true,handled:true,status:'REAL_SESSION_RESUMED',...this.identity(prior.real)};}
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
      root.querySelector('[data-cancel-real]').onclick=()=>{this.requestVersion++;this.pending=false;this.workspace.closeMenu();};
      root.querySelector('[data-confirm-real]').onclick=async event=>{const button=event.currentTarget,activeBefore=this.owner.activePresentationId;button.disabled=true;try{
        if(!this.currentSource(presentationId,sim,source))throw Error('TERMINAL_SIMULATION_ROUTE_STALE');
        const result=await this.openReal({activate:false,simulationPresentationId:sim});if(version!==this.requestVersion){if(result?.ok===true){const tab=this.owner.tab(result.presentationId);await this.owner.providerRuntime(tab.providerId).close(tab.runtimeSessionId);this.owner.closeTab(tab.presentationId);}return;}if(result?.ok!==true)throw Error(result?.code||'REAL_PROVIDER_UNAVAILABLE');
        this.bindReal(sim,result);
        this.pending=false;this.workspace.closeMenu(false);if(this.owner.activePresentationId===activeBefore)this.present(result.presentationId);
      }catch(error){if(version!==this.requestVersion)return;const message=String(error.message||error);this.failures.set(sim||presentationId,message);const output=root.querySelector('output');if(output)output.textContent=message;button.disabled=false;this.pending=false;this.present(this.owner.activePresentationId,{focus:false});}};
    }});return {ok:true,handled:true,status:'REAL_TARGET_CONFIRMATION_REQUIRED'};
  }
  bindReal(sim:string|null,result:any,acknowledgedAt=new Date().toISOString()){
    this.failures.delete(sim);
    this.owner.realTargetApprovals.add(result.presentationId);
    const tab=this.owner.tab(result.presentationId),runtime=this.owner.providerRuntime(tab.providerId),session=this.owner.readRuntimeSession(result.presentationId);
    const route:RouteSlot={real:result.presentationId,runtimeSessionId:tab.runtimeSessionId,consent:true,targetId:'local-windows-host',providerId:tab.providerId,nativeEpoch:session.epoch,nativeRunId:session.runId,authoredNodeId:sim?this.owner.tab(sim).deviceId:null,acknowledgedAt,simRunId:sim?this.owner.tab(sim).runId:null};
    if(sim){this.bindSlot(sim,'real',route);
      const subscription=runtime.subscribe(tab.runtimeSessionId,event=>{if(event?.type==='closed'||event?.type==='state'&&event?.state==='completed'){if(this.owner.activePresentationId===result.presentationId&&this.owner.tab(sim))void this.returnToBase(result.presentationId);}});
      route.unsubscribe=()=>subscription?.dispose?.();
    }
  }
  private bindSlot(sim:string,mode:'real'|'container'|'device',slot:RouteSlot){
    const route=this.routes.get(sim)||{active:'simulation'} as LogicalRoute,previous=route[mode];
    previous?.unsubscribe?.();
    if(previous&&previous.real!==slot.real&&this.owner.tab(previous.real)){
      this.owner.closeTab(previous.real);this.owner.realTargetApprovals.delete(previous.real);
    }
    route[mode]=slot;route.active=mode;this.routes.set(sim,route);
    try{sessionStorage.setItem('cep.operational.'+mode+'-route:'+this.owner.tab(sim).runtimeSessionId,JSON.stringify(slot));}catch{}
  }
  async requestDevice(id=this.owner.activePresentationId,{manage=false,invoker=null}={}){
    const sim=this.contextRootFor(id);
    if(!sim||!this.deviceActions)throw Error('APPLIANCE_RUN_DEVICE_REQUIRED');
    const original=this.owner.tab(sim);
    if(manage){
      await this.deviceActions.manage(sim,this.workspace,invoker,()=>this.requestDevice(id));
      return {ok:true,handled:true,status:'DEVICE_ACTIONS_OPEN'};
    }
    if(this.mode(sim)==='device')return this.returnToBase(id);
    const {tab,session,instance}=await this.deviceActions.open(sim);
    if(this.owner.tab(sim)?.runtimeSessionId!==original.runtimeSessionId||
      instance.runId!==original.runId||instance.nodeId!==original.deviceId){
      this.owner.closeTab(tab.presentationId);
      throw Error('APPLIANCE_CONSOLE_IDENTITY_MISMATCH');
    }
    this.bindSlot(sim,'device',{real:tab.presentationId,runtimeSessionId:session.id,nativeEpoch:session.epoch,
      nativeRunId:session.runId,authoredNodeId:instance.nodeId,simRunId:instance.runId,providerId:tab.providerId,
      targetId:instance.id,consent:true,acknowledgedAt:new Date().toISOString()});
    if(this.owner.activePresentationId===id||this.owner.activePresentationId===tab.presentationId)await this.present(tab.presentationId);
    return {ok:true,handled:true,status:'DEVICE_SESSION_READY',...this.identity(tab.presentationId)};
  }
  private async selectContainer(sim:string,result:any,stillForeground:boolean){
    const root=this.owner.tab(sim),tab=this.owner.tab(result.presentationId),session=this.owner.readRuntimeSession(result.presentationId);
    if(!root||!tab||session?.containerBinding?.authoredContext?.runId!==root.runId)throw Error('CONTAINER_SESSION_BINDING_CHANGED');
    const target=session.containerBinding.target;
    this.owner.realTargetApprovals.add(tab.presentationId);this.failures.delete(sim);
    const slot:RouteSlot={real:tab.presentationId,runtimeSessionId:session.id,nativeEpoch:session.epoch,nativeRunId:session.runId,
      authoredNodeId:root.deviceId,simRunId:root.runId,providerId:tab.providerId,targetId:target.containerId,target,consent:true,acknowledgedAt:new Date().toISOString()};
    this.bindSlot(sim,'container',slot);
    const runtime=this.owner.providerRuntime(tab.providerId),subscription=runtime.subscribe(session.id,event=>{
      if(event?.type==='state'&&event?.state==='completed'&&this.routes.get(sim)?.container===slot&&this.owner.activePresentationId===tab.presentationId&&this.owner.tab(sim)){
        this.failures.set(sim,'CONTAINER_SHELL_EXITED');
        void this.returnToBase(tab.presentationId);
      }
    });
    slot.unsubscribe=()=>subscription.dispose();
    if(stillForeground)await this.present(tab.presentationId);
    return {ok:true,handled:true,status:'CONTAINER_SESSION_READY',...this.identity(tab.presentationId)};
  }
  async restoreContainerPresentation(sim:string,{sessionId,epoch,target}){
    if(!this.containerActions||!this.simulationFor(sim)||!sessionId||!epoch||!target?.containerId){
      throw Error('CONTAINER_PRESENTATION_HANDOFF_INVALID');
    }
    const attached=await this.containerActions.open({simulationPresentationId:sim,sessionId,expectedNativeEpoch:epoch,target});
    return this.selectContainer(sim,attached,true);
  }
  async requestContainer(id=this.owner.activePresentationId,{rebind=false,query=''}={}){
    const sim=this.contextRootFor(id),source=sim&&this.owner.tab(sim),actions=this.containerActions;
    if(!actions||!source)return {ok:false,handled:true,code:'CONTAINER_SOURCE_UNAVAILABLE'};
    if(this.pending){
      if(this.workspace.popover?.querySelector('[data-container-binding]')&&
        document.activeElement?.matches('[data-select-terminal-mode="container"]')){
        this.workspace.closeMenu(true,'toggle');
        return {ok:true,handled:true,status:'CONTAINER_PICKER_CLOSED'};
      }
      return {ok:true,handled:true,status:'REAL_TARGET_CONFIRMATION_PENDING'};
    }
    const route=this.routes.get(sim),existing=route?.container;
    const current=()=>this.currentSource(id,sim,source);
    if(!current())return {ok:false,handled:true,code:'TERMINAL_ROUTE_STALE_PRESENTATION'};
    const discard=async result=>{
      const tab=this.owner.tab(result?.presentationId);
      if(!tab||tab.presentationId===existing?.real)return;
      await this.owner.providerRuntime(tab.providerId).close(tab.runtimeSessionId).catch(()=>null);
      this.owner.closeTab(tab.presentationId);
    };
    const attach=async (target,valid=current)=>{
      if(!valid())throw Error('TERMINAL_ROUTE_STALE_PRESENTATION');
      const fresh=await actions.open({simulationPresentationId:sim,target});
      if(!valid()){await discard(fresh);throw Error('TERMINAL_ROUTE_STALE_PRESENTATION');}
      return fresh;
    };
    const choose=async (candidate,valid=current,allowStart=false)=>{
      if(!valid())throw Error('TERMINAL_ROUTE_STALE_PRESENTATION');
      if(existing&&this.owner.tab(existing.real)){
        const tab=this.owner.tab(existing.real),runtime=this.owner.providerRuntime(tab.providerId);
        const remote=await runtime.probeSession(existing.runtimeSessionId).catch(()=>null);
        if(!remote)throw Error('CONTAINER_SHELL_REACHABILITY_UNKNOWN');
        if(!valid())throw Error('TERMINAL_ROUTE_STALE_PRESENTATION');
        if(remote.epoch===existing.nativeEpoch&&!['completed','error','unavailable'].includes(remote.state)){
          if(candidate.id!==existing.targetId)throw Error('CONTAINER_SHELL_STILL_ACTIVE');
          return {existing:existing.real};
        }
      }
      if(candidate.state!=='running'&&!allowStart)throw Error('CONTAINER_START_REQUIRES_SELECTION');
      if(!['running','created','exited'].includes(candidate.state))throw Error('CONTAINER_STATE_NOT_STARTABLE');
      const target=candidate.state==='running'?await actions.resolve({containerId:candidate.id}):await actions.start(sim,candidate);
      if(target.daemonId!==candidate.daemonId||target.imageId!==candidate.imageId||target.name!==candidate.engineName){
        throw Error('CONTAINER_TARGET_CHANGED');
      }
      return {attached:await attach(target,valid)};
    };
    const resume=async presentationId=>{
      route.active='container';this.failures.delete(sim);await this.present(presentationId);
      return {ok:true,handled:true,status:'CONTAINER_SESSION_RESUMED',...this.identity(presentationId)};
    };
    this.pending=true;this.failureModes.set(sim,'container');
    try{
      if(query){
        const matches=await actions.discover({query});
        if(!current())return {ok:false,handled:true,code:'TERMINAL_ROUTE_STALE_PRESENTATION'};
        const exact=matches.candidates.filter(item=>item.name.toLowerCase()===query.toLowerCase()||item.id===query);
        const candidate=exact.length===1?exact[0]:matches.total===1?matches.candidates[0]:null;
        if(candidate?.state==='running'){
          const selection=await choose(candidate);
          if(selection.existing)return resume(selection.existing);
          return this.selectContainer(sim,selection.attached,true);
        }
      }else if(!rebind&&existing&&this.owner.tab(existing.real)){
        const tab=this.owner.tab(existing.real),provider=this.owner.providerRuntime(tab.providerId),remote=await provider.probeSession(existing.runtimeSessionId);
        if(!current())return {ok:false,handled:true,code:'TERMINAL_ROUTE_STALE_PRESENTATION'};
        if(remote.epoch===existing.nativeEpoch&&!['completed','error','unavailable'].includes(remote.state)){
          return resume(existing.real);
        }
        const fresh=await attach(existing.target);
        return this.selectContainer(sim,fresh,true);
      }
      if(!rebind&&!query&&!existing){
        let saved=null;
        try{saved=JSON.parse(sessionStorage.getItem('cep.operational.container-route:'+source.runtimeSessionId)||'null');}catch{}
        if(saved?.consent&&saved.simRunId===source.runId&&saved.authoredNodeId===source.deviceId&&saved.target&&saved.nativeEpoch){
          try{
            const attached=await actions.open({simulationPresentationId:sim,sessionId:saved.runtimeSessionId,expectedNativeEpoch:saved.nativeEpoch,target:saved.target});
            if(!current()){const tab=this.owner.tab(attached.presentationId);if(tab)this.owner.closeTab(tab.presentationId);return {ok:false,handled:true,code:'TERMINAL_ROUTE_STALE_PRESENTATION'};}
            return this.selectContainer(sim,attached,true);
          }catch{this.failures.set(sim,'CONTAINER_SESSION_REATTACH_UNAVAILABLE');}
        }
      }
    }catch(error){
      const reason=String(error?.message||error);this.failures.set(sim,reason);
    }finally{this.pending=false;}
    if(!current())return {ok:false,handled:true,code:'TERMINAL_ROUTE_STALE_PRESENTATION'};
    const version=++this.requestVersion;
    this.pending=true;
    let dispose=()=>{};
    this.workspace.picker(T('حاوية محلية','Local container'),`<form data-container-binding dir="auto">
      <label><span data-container-search-label>${T('اسم الحاوية','Container name')}</span> <input name="containerName" maxlength="128" autocomplete="off" dir="auto"></label>
      <label data-new-container-name hidden>${T('اسم الحاوية الجديدة','New container name')} <input name="newName" maxlength="128" autocomplete="off" dir="ltr"></label>
      <button type="button" class="btn" data-container-images>${T('حاوية من صورة محلية','Create from local image')}</button>
      <button type="button" class="btn" data-container-more hidden>${T('المزيد','More')}</button>
      <output aria-live="polite" dir="auto"></output></form>`,{
      compact:true,
      onClose:()=>{dispose();if(this.requestVersion===version){this.requestVersion++;this.pending=false;}},
      onMount:root=>{
        const form=root.querySelector('[data-container-binding]'),output=form.querySelector('output');
        const field=form.elements.namedItem('containerName') as HTMLInputElement,name=form.elements.namedItem('newName') as HTMLInputElement;
        const modeButton=form.querySelector('[data-container-images]'),more=form.querySelector('[data-container-more]');
        const valid=()=>this.requestVersion===version&&current()&&form.isConnected&&!root.hidden;
        const error=err=>{if(valid())output.textContent=String(err?.message||err);};
        let kind='container',offset=0,pending=false;
        const found=async (text,signal):Promise<CompletionCandidate<any>[]>=>{
          const matches=await actions.discover({kind,query:text,offset});
          if(signal.aborted||!valid())return [];
          more.hidden=matches.nextOffset===null&&offset===0;
          more.textContent=matches.nextOffset===null?T('الصفحة الأولى','First page'):T('المزيد','More');
          more.dataset.next=String(matches.nextOffset??0);
          output.textContent=matches.total?matches.total+' · '+matches.daemon.context:T('لا توجد أهداف مطابقة','No matching targets');
          return matches.candidates.map(candidate=>({id:candidate.id,label:candidate.name,
            detail:kind==='image'?candidate.id.slice(7,19):[
              candidate.state==='running'?T('فتح','Open'):['created','exited'].includes(candidate.state)?T('بدء وفتح','Start and open'):candidate.state,
              candidate.label,candidate.id.slice(0,12),candidate.id===existing?.targetId?T('مرتبط','Bound'):''
            ].filter(Boolean).join(' · '),record:candidate,
            disabled:kind==='container'&&!['running','created','exited'].includes(candidate.state)}));
        };
        const pick=async ({record}:CompletionCandidate<any>)=>{
          if(pending||!valid())return;
          pending=true;form.setAttribute('aria-busy','true');
          try{
            let selection;
            if(kind==='image'){
              if(!name.value.trim()){name.focus();throw Error(T('أدخل اسم الحاوية الجديدة أولًا','Enter a new container name first'));}
              if(existing&&this.owner.tab(existing.real)){
                const session=this.owner.readRuntimeSession(existing.real);
                if(!['completed','error','unavailable'].includes(session?.presentation?.state))throw Error('CONTAINER_SHELL_STILL_ACTIVE');
              }
              const target=await actions.provision(sim,{imageId:record.id,daemonId:record.daemonId,name:name.value.trim()});
              selection={attached:await attach(target,valid)};
            }else selection=await choose(record,valid,true);
            if(!valid())return;
            this.requestVersion++;this.pending=false;this.workspace.closeMenu(false);
            if(selection.existing)await resume(selection.existing);
            else await this.selectContainer(sim,selection.attached,true);
          }catch(failure){error(failure);}
          finally{pending=false;form.removeAttribute('aria-busy');}
        };
        field.value=query;
        const completion=mountContextualCompletion(field,{candidates:found,select:pick,error,inline:true,tabCycle:true,completeUnique:true,delay:90});
        dispose=completion.dispose;
        if(this.failures.has(sim))output.textContent=this.failures.get(sim);
        modeButton.onclick=()=>{
          kind=kind==='container'?'image':'container';offset=0;field.value='';
          field.maxLength=128;form.querySelector('[data-new-container-name]').hidden=kind!=='image';
          form.querySelector('[data-container-search-label]').textContent=kind==='image'?T('صورة محلية','Local image'):T('اسم الحاوية','Container name');
          modeButton.textContent=kind==='image'?T('الحاويات الموجودة','Existing containers'):T('حاوية من صورة محلية','Create from local image');
          field.focus();completion.refresh();
        };
        more.onclick=()=>{offset=Number(more.dataset.next||0);field.focus();completion.refresh();};
        field.addEventListener('input',()=>{offset=0;},{capture:true});
        form.onsubmit=async event=>{
          event.preventDefault();
          if(!completion.selectCurrent())output.textContent=T('حدد هدفًا من النتائج','Choose a target from the results');
        };
      }
    });
    return {ok:true,handled:true,status:'CONTAINER_BINDING_REQUIRED'};
  }
  async command(input:any){
    if(input.rawStream||!['keyboard','paste'].includes(input.inputOrigin))return null;
    const tab=this.owner.tab(input.presentationId),provider=tab&&this.owner.providerDescriptor(tab.providerId);if(provider?.runtimeTruth!=='INTERNAL_SIMULATION')return null;
    const command=String(input.rawInput||'').trim().toLowerCase();
    if(command===':status')return {ok:true,handled:true,output:'CEP session route: '+JSON.stringify(this.identity(input.presentationId))};
    if(['clear','cls','clear-host'].includes(command))return {ok:true,handled:true,status:'CLEAR_LIVE_VIEW',clearLiveView:true};
    if(input.inputOrigin!=='keyboard')return null;
    return this.applyModeIntent(input.presentationId,terminalModeIntent(String(input.rawInput||''),'simulation'));
  }
  async nativeCommand(input:{presentationId:string;sessionId:string;epoch:string;sequence:number;command:string}){
    const id=input.presentationId,mode=this.mode(id),tab=this.owner.tab(id),session=tab&&this.owner.readRuntimeSession(id);
    if(mode==='simulation'||!this.contextRootFor(id)||id!==this.owner.activePresentationId||
      session?.id!==input.sessionId||session.epoch!==input.epoch||!Number.isSafeInteger(input.sequence)||
      input.sequence<=(this.lastNativeMode.get(input.epoch)??0))return {ok:false,handled:false,code:'TERMINAL_NATIVE_MODE_STALE'};
    this.lastNativeMode.set(input.epoch,input.sequence);
    return this.applyModeIntent(id,terminalModeIntent(input.command,mode));
  }
  completeCommand(id:string,draft:string,accept:(command:string)=>void){
    const tab=this.owner.tab(id);
    if(!tab||this.mode(id)!=='simulation'||id!==this.owner.activePresentationId||this.workspace.popover?.querySelector('[data-terminal-completion]'))return false;
    const runtime=this.owner.providerRuntime(tab.providerId);
    let completion:ReturnType<typeof mountContextualCompletion>|null=null;
    const current=()=>this.owner.activePresentationId===id&&this.owner.tab(id)?.runtimeSessionId===tab.runtimeSessionId;
    this.workspace.picker(T('إكمال الأمر','Complete command'),
      `<label>${T('أمر أو هدف','Command or target')} <input data-terminal-completion dir="ltr" autocomplete="off" spellcheck="false"></label><output role="status"></output>`,{
        compact:true,onClose:()=>completion?.dispose(),onMount:root=>{
          const input=root.querySelector('[data-terminal-completion]') as HTMLInputElement,output=root.querySelector('output');
          input.value=draft;
          completion=mountContextualCompletion(input,{inline:true,tabCycle:true,completeUnique:true,delay:50,
            candidates:async (query,signal)=>{
              if(!current())return [];
              const selector=/^(:?container)[ \t]+([a-z0-9_.-]*)$/i.exec(query.trimStart());
              if(selector&&this.containerActions){
                const result=await this.containerActions.discover({query:selector[2]});
                if(signal.aborted||!current())return [];
                return result.candidates.map(row=>({
                  id:row.id,label:selector[1]+' '+row.name,detail:row.state+' · '+row.label,record:selector[1]+' '+row.name
                }));
              }
              const semantic=[':sim',':ps',':container',...(this.deviceActions?[':device']:[]),...(runtime?.completionCandidates?.(tab.runtimeSessionId,query)??[])];
              return semantic.filter(command=>command.toLowerCase().startsWith(query.trimStart().toLowerCase())).map(command=>({
                id:command,label:command,record:command
              }));
            },
            select:({record})=>{if(current()){accept(String(record));this.workspace.closeMenu();}},
            error:error=>{output.textContent=String(error instanceof Error?error.message:error);}
          });
        }
      }
    );
    return true;
  }
  private applyModeIntent(id:string,intent:ReturnType<typeof terminalModeIntent>){
    if(!intent)return null;
    if(intent.mode==='simulation')return this.returnToSimulation(id);
    if(intent.mode==='real')return this.requestReal(id);
    if(intent.mode==='device')return this.requestDevice(id);
    return this.requestContainer(id,{query:intent.query});
  }
}
