import {RUNTIME_ADAPTER_CONTRACT} from '../foundation/operational.js';
const clone=v=>structuredClone(v);const base=()=>globalThis.CEP_LOCAL_RUNTIME_URL||'http://127.0.0.1:4174';
async function call(path,{method='GET',body=null}={}){const r=await fetch(base()+path,{method,headers:body?{'content-type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});const j=await r.json();if(!r.ok||j.ok===false)throw Error(j.code||j.message||`HTTP_${r.status}`);return j;}
const bytesFromBase64=value=>{if(!value)return new Uint8Array();const bin=atob(value),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out};
const retainedBuffers=new WeakMap<object,{append:(bytes:Uint8Array)=>void}>();
const encodeBytes=(chunks:Uint8Array[])=>{const parts:string[]=[];for(const chunk of chunks)for(let i=0;i<chunk.length;i+=32768)parts.push(String.fromCharCode(...chunk.subarray(i,i+32768)));return btoa(parts.join(''));};
function retainOutput(session:any){let chunks:Uint8Array[]=[],length=0,cached:string|null='';const limit=1050000; // Existing ~1.4MB base64 presentation-retention window.
 Object.defineProperty(session,'rawOutputBase64',{enumerable:true,configurable:true,get(){if(cached===null)cached=encodeBytes(chunks);return cached;},set(value:string){chunks=value?[bytesFromBase64(value)]:[];length=chunks[0]?.length||0;cached=value||'';}});
 retainedBuffers.set(session,{append(bytes){if(!bytes.length)return;chunks.push(bytes.slice());length+=bytes.length;while(length>limit){const excess=length-limit,first=chunks[0];if(first.length<=excess){length-=first.length;chunks.shift();}else{chunks[0]=first.subarray(excess);length-=excess;}}if(chunks.length>256){const merged=new Uint8Array(length);let offset=0;for(const chunk of chunks){merged.set(chunk,offset);offset+=chunk.length;}chunks=[merged];}cached=null;}});return session;
}

type TerminalProfileCapability=boolean|{availability?:string};
export interface WindowsTerminalRuntimeOptions {
 connected?:boolean;
 platformCapabilities?:{powerShell?:TerminalProfileCapability;powershell?:TerminalProfileCapability;ssh?:TerminalProfileCapability};
}
const availableProfile=(capability:TerminalProfileCapability|undefined)=>capability===true||(typeof capability==='object'&&capability?.availability?.startsWith('AVAILABLE')===true);
export class WindowsTerminalRuntimeAdapter{
 declare kind:string;
 declare connected:boolean;
 declare platformCapabilities:NonNullable<WindowsTerminalRuntimeOptions['platformCapabilities']>|null;
 declare sessions:Map<string,ReturnType<WindowsTerminalRuntimeAdapter['_shape']>&{attachedExisting?:boolean}>;
 declare pollers:Map<string,ReturnType<typeof setTimeout>|null>;
 declare pollWakers:Map<string,()=>void>;
 declare listeners:Map<string,Set<(event:unknown)=>void>>;
 constructor(options:WindowsTerminalRuntimeOptions={}){this.kind='WindowsConptyRuntimeAdapter';this.connected=options?.connected!==false;this.platformCapabilities=options?.platformCapabilities||null;this.sessions=new Map();this.pollers=new Map();this.pollWakers=new Map();this.listeners=new Map();}
 descriptor(){const cap=this.platformCapabilities;const psAvailable=cap?availableProfile(cap.powershell)||availableProfile(cap.powerShell):false;const sshAvailable=cap?availableProfile(cap.ssh):false;return {contract:RUNTIME_ADAPTER_CONTRACT,id:this.kind,label:'Windows terminal',inputLabel:'',help:'Raw Windows PTY stream',commandOwner:null,sessionOwner:'TerminalRuntimeCapability',capabilities:['OPEN_TERMINAL','runtime.raw-input','runtime.resize','runtime.restart','runtime.reattach'],connected:this.connected,runtimeTruth:'WINDOWS_CONPTY',nativeTerminal:true,rawTerminal:true,pty:true,conpty:true,powershell:Boolean(psAvailable),ssh:Boolean(sshAvailable),profileCapabilityState:cap?'OBSERVED':'UNAVAILABLE',persistence:false,prompt:()=>''};}
 session(id){return this.sessions.get(id)||null}
 subscribe(id,handler){if(typeof handler!=='function')throw Error('TERMINAL_SUBSCRIBER_REQUIRED');let set=this.listeners.get(id);if(!set)this.listeners.set(id,set=new Set());set.add(handler);return {dispose:()=>{set.delete(handler);if(!set.size)this.listeners.delete(id)}}}
 _emit(id,event){for(const handler of this.listeners.get(id)||[]){try{handler(event)}catch{}}}
 acceptsRemote(remote){return !remote?.containerBinding&&!remote?.deviceBinding;}
 _shape(remote,profile,label=null){return retainOutput({id:remote.id,deviceId:remote.deviceId||label||profile?.label||profile?.executable||remote.id,toolId:remote.toolId||label||profile?.label||profile?.executable||remote.id,runId:remote.runId||'windows-conpty',epoch:remote.epoch||null,recorded:false,attachedExisting:false,lines:[],history:[],inputAcknowledgedSequence:0,inputAcknowledgedBytes:0,nativeInputSequence:Number(remote.inputSequenceHighWatermark)||0,rawOutputBase64:'',outputCursor:0,outputGeneration:Number(remote.restartCount)||0,presentation:{state:remote.state||'starting',detail:remote.detail||'Starting Windows ConPTY.',sequence:0,transitions:[]},profile:clone(remote.profile||profile||{}),restartCount:Number(remote.restartCount)||0,exitCode:remote.exitCode??null});}
 async probeSession(id){const r=await call(`/v1/terminal/session/${encodeURIComponent(id)}?cursor=${this.sessions.get(id)?.outputCursor||0}`);if(r.session?.id!==id||!this.acceptsRemote(r.session))throw Error('TERMINAL_SESSION_IDENTITY_INVALID');const local=this.sessions.get(id);if(local&&local.epoch===r.session.epoch){local.presentation={...local.presentation,state:r.session.state,detail:r.session.detail||''};this._emit(id,{type:'state',session:local,state:r.session.state});}return r.session;}
 async openProfile(profile){return this.openRemote('/v1/terminal/open',profile);}
 protected async openRemote(path,profile){const r=await call(path,{method:'POST',body:profile});if(!this.acceptsRemote(r.session))throw Error('TERMINAL_PROVIDER_IDENTITY_CHANGED');const s=this._shape(r.session,profile);this.sessions.set(s.id,s);this._poll(s.id);return s;}
 async attachSession(sessionId,{label=null}={}){const id=String(sessionId||'').trim();if(!id)throw Error('TERMINAL_SESSION_ID_REQUIRED');const r=await call(`/v1/terminal/session/${encodeURIComponent(id)}?cursor=0`);if(!this.acceptsRemote(r.session))throw Error('TERMINAL_PROVIDER_IDENTITY_CHANGED');const s=this._shape(r.session,r.session.profile,label);s.rawOutputBase64=r.dataBase64||'';s.outputCursor=r.nextCursor||0;s.presentation.sequence=s.outputCursor;s.attachedExisting=true;this.sessions.set(id,s);this._poll(id);return s;}
 async _poll(id){
  if(this.pollers.has(id))return;let inFlight=false,wakeRequested=false,responsiveUntil=0;
  const wake=()=>{responsiveUntil=Date.now()+96;if(inFlight){wakeRequested=true;return;}const timer=this.pollers.get(id);if(timer)clearTimeout(timer);this.pollers.set(id,setTimeout(tick,0));};
  const tick=async()=>{
   if(this.pollWakers.get(id)!==wake)return;const s=this.sessions.get(id);if(!s){this.pollers.delete(id);this.pollWakers.delete(id);return;}inFlight=true;let outputDrained=true,nextDelay=120;
   try{
    const r=await call(`/v1/terminal/session/${encodeURIComponent(id)}?cursor=${s.outputCursor||0}`);if(this.pollWakers.get(id)!==wake)return;if(r.session?.id!==id||!this.acceptsRemote(r.session))throw Error('TERMINAL_SESSION_IDENTITY_INVALID');const remoteRestart=Number(r.session.restartCount)||0;
    if(remoteRestart!==s.outputGeneration){s.rawOutputBase64='';s.outputCursor=0;s.outputGeneration=remoteRestart;s.restartCount=remoteRestart;s.epoch=r.session.epoch??s.epoch;s.nativeInputSequence=Number(r.session.inputSequenceHighWatermark)||0;this._emit(id,{type:'reset',session:s,generation:remoteRestart});nextDelay=0;}
    else{
     if(r.truncated){this._emit(id,{type:'output',session:s,data:new TextEncoder().encode('\r\n[Earlier terminal output exceeded retention.]\r\n'),cursor:r.cursor,generation:s.outputGeneration});s.rawOutputBase64='';}
     if(r.dataBase64){const data=bytesFromBase64(r.dataBase64);retainedBuffers.get(s).append(data);responsiveUntil=0;this._emit(id,{type:'output',session:s,data,cursor:r.nextCursor,generation:s.outputGeneration});}
     s.outputCursor=r.nextCursor;s.epoch=r.session.epoch??s.epoch;s.nativeInputSequence=Math.max(s.nativeInputSequence,Number(r.session.inputSequenceHighWatermark)||0);s.restartCount=remoteRestart;s.presentation={state:r.session.state,detail:r.session.detail||'',sequence:r.nextCursor,transitions:[]};s.exitCode=r.session.exitCode;outputDrained=r.hasMore!==true;nextDelay=outputDrained?(Date.now()<responsiveUntil?12:120):0;
     if(r.session.state==='completed'||r.session.state==='error')this._emit(id,{type:'state',session:s,state:r.session.state,exitCode:s.exitCode,generation:s.outputGeneration});
    }
   }catch(e){s.presentation={state:'error',detail:String(e?.message||e),sequence:s.outputCursor,transitions:[]};this._emit(id,{type:'error',session:s,error:s.presentation.detail,generation:s.outputGeneration});}
   finally{inFlight=false;}
   if(this.pollWakers.get(id)!==wake)return;if(s.presentation?.state==='completed'&&outputDrained){this.pollers.delete(id);this.pollWakers.delete(id);return;}
   this.pollers.set(id,setTimeout(tick,wakeRequested?0:nextDelay));wakeRequested=false;
  };
  this.pollers.set(id,null);this.pollWakers.set(id,wake);await tick();
 }

 nextInputOperationId(id){const session=this.sessions.get(id);if(!session?.epoch)throw Error('TERMINAL_INPUT_SESSION_EPOCH_REQUIRED');return 'cep-native-v2:'+session.epoch+':'+(++session.nativeInputSequence);}
 async input(id,data,{operationId=null,binary:rawBinary=false}={}){operationId??=this.nextInputOperationId(id);const bytes=rawBinary?Uint8Array.from(String(data),character=>character.charCodeAt(0)&255):new TextEncoder().encode(String(data));let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);const receipt=await call('/v1/terminal/input',{method:'POST',body:{sessionId:id,dataBase64:btoa(binary),operationId}});if(receipt.sessionId!==id||receipt.bytes!==bytes.length)throw Error('TERMINAL_INPUT_ACK_IDENTITY_MISMATCH');const session=this.sessions.get(id);if(session&&!receipt.idempotentReplay){session.inputAcknowledgedSequence++;session.inputAcknowledgedBytes+=receipt.bytes;}this.pollWakers.get(id)?.();return receipt}
 async resize(id,cols,rows){const session=this.sessions.get(id);if(!session||['completed','error','unavailable'].includes(session.presentation?.state))return {ok:false,code:'TERMINAL_RESIZE_SESSION_NOT_RUNNING',mutated:false};try{return await call('/v1/terminal/resize',{method:'POST',body:{sessionId:id,cols,rows}})}catch(error){if(error.message==='TERMINAL_SESSION_COMPLETED'){session.presentation={...session.presentation,state:'completed',detail:error.message};this._emit(id,{type:'state',session,state:'completed'});return {ok:false,code:error.message,mutated:false};}throw error;}}
 async restart(id){const current=this.sessions.get(id);if(!current)throw Error('UNKNOWN_TERMINAL_SESSION:'+id);const r=await call('/v1/terminal/restart',{method:'POST',body:{sessionId:id}}),fresh=this._shape(r.session,r.session.profile||current.profile,current.deviceId);fresh.outputGeneration=Number(r.session.restartCount)||current.outputGeneration+1;fresh.restartCount=fresh.outputGeneration;this.sessions.set(id,fresh);this._emit(id,{type:'reset',session:fresh,generation:fresh.outputGeneration});this._poll(id);return fresh;}
 releaseAttachment(id,{retainSession=false}={}){
  const timer=this.pollers.get(id);if(timer)clearTimeout(timer);
  this.pollers.delete(id);this.pollWakers.delete(id);this.listeners.delete(id);
  if(!retainSession)this.sessions.delete(id);
 }
 async close(id){const r=await call('/v1/terminal/close',{method:'POST',body:{sessionId:id}});const session=this.sessions.get(id);if(session)session.presentation={...session.presentation,state:'completed',detail:'Native session closed.'};this._emit(id,{type:'closed',sessionId:id,session});this.releaseAttachment(id,{retainSession:true});return r}
}

export class DockerTerminalRuntimeAdapter extends WindowsTerminalRuntimeAdapter{
 constructor(){super();this.kind='DockerExecRuntimeAdapter';}
 descriptor(){return {...super.descriptor(),label:'Container',help:'Raw Docker exec TTY stream',
  runtimeTruth:'CONTAINER',conpty:false,powershell:false,ssh:false,profileCapabilityState:'LOCAL_TARGET_REQUIRED'};}
 acceptsRemote(remote){return remote?.runtimeTruth==='CONTAINER'&&!!remote.containerBinding;}
 _shape(remote,profile,label=null){
  return Object.assign(super._shape(remote,profile,label),{
    containerBinding:clone(remote.containerBinding),execId:remote.execId,terminalGeometry:remote.terminalGeometry
  });
 }
 async resolveTarget(request){return (await call('/v1/terminal/container/resolve',{method:'POST',body:request})).target;}
 async discoverTargets({kind='container',query='',offset=0}={}){
   return call('/v1/terminal/container/discover?'+new URLSearchParams({kind,q:query,offset:String(offset)}));
 }
 async startTarget(candidate,authoredContext){return (await call('/v1/terminal/container/start',{method:'POST',body:{candidate,authoredContext}})).target;}
 async provisionTarget(image,authoredContext){return (await call('/v1/terminal/container/provision',{method:'POST',body:{image,authoredContext}})).target;}
 async openProfile(profile){return this.openRemote('/v1/terminal/container/open',profile);}
}
