import {applianceRequest,deviceChannel,type DeviceChannel,type DeviceInstance} from '../../adapters/native-appliance-runtime.js';
import {consumeBrokerDetachedContext,stageBrokerDetachedContext} from '../contracts/platform-window-capability.js';

const contextKind='NATIVE_DEVICE_VIEW';
const displayProvider='NativeApplianceDisplayAdapter';
const serialProvider='NativeApplianceRuntimeAdapter';
type AuthoredDevice={surface:string;runSlot:string;runId:string;deviceId:string;
  definitionId:string;definitionRevision:string;environmentDigest:string};
type NativeView={kind:string;authored:AuthoredDevice;binding:DeviceChannel;presentationId:string;runtimeSessionId:string;providerId:string};
const isDevice=(id:string)=>id===displayProvider||id===serialProvider;
const matches=(value:any,view:NativeView)=>value?.presentationId===view.presentationId&&
  value.runtimeSessionId===view.runtimeSessionId&&value.providerId===view.providerId&&
  value.instanceId===view.binding.instanceId&&value.runId===view.binding.runId&&value.epoch===view.binding.epoch;

async function observation(token:string,presentationId?:string){
  const runtime=globalThis.CEP_LOCAL_RUNTIME_URL||'http://127.0.0.1:4174';
  const response=await fetch(runtime+'/v1/platform/native-device-view/'+encodeURIComponent(token),presentationId?{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({presentationId}),
  }:{cache:'no-store'});
  const receipt=await response.json();
  if(!response.ok||receipt.ok!==true)throw Error(receipt.code||'NATIVE_VIEW_DESTINATION_UNCONFIRMED');
  return receipt.observation;
}

export function nativeDeviceWindowRoute({owner,bridge,sourceFor,hold,attach,admit,mount}:any){
  const outgoing=new Map<string,Promise<any>>();
  let incoming:NativeView|null=null;
  bridge?.subscribe(event=>{
    if(event.type==='presentation-closed'||event.type==='provider-invalidated')void hold(event.presentationId,false);
  });
  const detach=async(tab:any)=>{
    if(!tab||!isDevice(tab.providerId))return owner.detachWindow();
    if(incoming?.presentationId===tab.presentationId){
      let closed=false;
      try{
        await hold(tab.presentationId,true,true);
        const result=await bridge.close(tab.presentationId);
        closed=result.ok===true;
        return result;
      }finally{
        if(!closed)await hold(tab.presentationId,false);
      }
    }
    if(bridge?.presentations.has(tab.presentationId))return bridge.close(tab.presentationId);
    if(!bridge)return {ok:false,code:'PLATFORM_WINDOW_UNAVAILABLE'};
    const inflight=outgoing.get(tab.presentationId);
    if(inflight)return inflight;
    const task=(async()=>{
      const authored=sourceFor(tab.presentationId),session=owner.readRuntimeSession(tab.presentationId);
      if(!authored||!session?.deviceBinding)throw Error('NATIVE_VIEW_CONTEXT_INVALID');
      const view:NativeView={kind:contextKind,authored,binding:session.deviceBinding,
        presentationId:tab.presentationId,runtimeSessionId:tab.runtimeSessionId,providerId:tab.providerId};
      let detached=false;
      try{
        await hold(tab.presentationId,true,true);
        const staged=await stageBrokerDetachedContext(view);
        if(!staged.ok)throw Error(staged.code);
        if(owner.activeTab()?.presentationId!==tab.presentationId)throw Error('NATIVE_VIEW_SOURCE_SELECTION_CHANGED');
        const url=new URL(location.href);
        url.searchParams.set('surface',authored.surface);
        url.searchParams.set('terminal','native-device');
        url.searchParams.set('terminalSessionId',view.runtimeSessionId);
        url.searchParams.set('terminalProviderId',view.providerId);
        url.searchParams.set('detachedTerminalPresentationId',view.presentationId);
        url.searchParams.set('detachedContextToken',staged.token);
        const verifyDestination=async()=>{
          const deadline=performance.now()+20000;
          do{
            if(matches(await observation(staged.token),view))return true;
            await new Promise(resolve=>setTimeout(resolve,100));
          }while(performance.now()<deadline);
          return false;
        };
        const result=await owner.detachWindow({url:url.href,verifyDestination});
        detached=result.ok===true;
        return result;
      }finally{
        if(!detached)await hold(tab.presentationId,false);
      }
    })().finally(()=>outgoing.delete(tab.presentationId));
    outgoing.set(tab.presentationId,task);
    return task;
  };
  const restore=async(surface:string)=>{
    const params=new URLSearchParams(location.search);
    if(params.get('terminal')!=='native-device')return false;
    const token=params.get('detachedContextToken');
    const receipt=await consumeBrokerDetachedContext(token,{expectedKind:contextKind}),view:NativeView=receipt.payload;
    if(!receipt.ok||!view||!isDevice(view.providerId)||view.authored.surface!==surface||
       params.get('terminalProviderId')!==view.providerId||params.get('terminalSessionId')!==view.runtimeSessionId||
       params.get('detachedTerminalPresentationId')!==view.presentationId)throw Error('NATIVE_VIEW_DESTINATION_IDENTITY_MISMATCH');
    await admit(view.authored);
    const {instances}=await applianceRequest<{instances:DeviceInstance[]}>('devices?'+new URLSearchParams({runId:view.binding.runId}));
    const device=instances.find(row=>row.id===view.binding.instanceId&&row.nodeId===view.authored.deviceId);
    if(!device)throw Error('NATIVE_VIEW_CHANNEL_CHANGED');
    const binding=deviceChannel(device);
    if(binding.epoch!==view.binding.epoch||binding.runId!==view.binding.runId)throw Error('NATIVE_VIEW_CHANNEL_CHANGED');
    try{
      await hold(view.presentationId,true,false);
      const target=await attach(device,view.providerId===displayProvider?'display':'serial');
      if(target.tab.presentationId!==view.presentationId||target.session.id!==view.runtimeSessionId)
        throw Error('NATIVE_VIEW_CHANNEL_CHANGED');
      await mount(target.tab.presentationId,view.providerId===displayProvider);
      if(!matches(await observation(token,view.presentationId),view))throw Error('NATIVE_VIEW_DESTINATION_IDENTITY_MISMATCH');
      incoming=view;
      await hold(view.presentationId,false);
      document.documentElement.dataset.detachedNativeDeviceRestored='true';
      return true;
    }catch(error){
      if(owner.tab(view.presentationId))owner.closeTab(view.presentationId);
      await hold(view.presentationId,false);
      throw error;
    }
  };
  return {detach,restore,isDetached:(tab:any)=>tab&&isDevice(tab.providerId)?
    incoming?.presentationId===tab.presentationId||bridge?.presentations.has(tab.presentationId)===true:undefined};
}
