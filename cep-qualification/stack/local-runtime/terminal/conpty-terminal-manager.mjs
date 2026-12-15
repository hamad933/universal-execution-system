import {EventEmitter} from 'node:events';
import {randomUUID,createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {closeSync,fsyncSync,mkdirSync,openSync,readSync,writeSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {POWERSHELL_READLINE_INTEGRATION,powerShellReadLineScript,installedPowerShellReadLine} from './powershell-readline-profile.mjs';
import {assertSameDockerTarget,resolveDockerTarget} from './docker-terminal-target.mjs';
import {openDockerExecTransport,POSIX_PROMPT_INTEGRATION} from './docker-exec-transport.mjs';
import {BASH_READLINE_INTEGRATION} from './bash-readline-profile.mjs';
const require=createRequire(import.meta.url),copy=value=>structuredClone(value);
const dockerPromptMarker='\x1b]633;CEP;prompt\x07';
export const DEFAULT_WINDOWS_SIDECAR=resolve(fileURLToPath(new URL('.',import.meta.url)),'../../windows-platform/bin/cep-win-sidecar.exe');
let native=null,nativeError=null;
if(process.platform==='win32')try{native=require('node-pty');}catch(error){nativeError=String(error.message);}


/** Official Windows runtime boundary. node-pty owns the native ConPTY byte
 * transport; CEP retains session identity, lifecycle and readback. */
export class ConptyTerminalManager extends EventEmitter {
 constructor({maxOutputBytes=1024*1024,maxReadBytes=128*1024,maxInputReceipts=4096,archiveRoot=null}={}){super();this.maxOutputBytes=Math.max(4096,maxOutputBytes);this.maxReadBytes=Math.max(4096,Math.min(maxReadBytes,this.maxOutputBytes));this.maxInputReceipts=Math.max(1,Math.floor(maxInputReceipts)||4096);this.archiveRoot=archiveRoot;this.sessions=new Map();this.restarting=new Set();this.providerId='cep-win32-conpty';this.providerVersion='2.2.0';}
 available(){return process.platform==='win32'&&typeof native?.spawn==='function';}
 descriptor(){return {id:'WindowsConptyRuntimeAdapter',providerId:this.providerId,providerVersion:this.providerVersion,transport:'node-pty',transportVersion:'1.1.0',platform:process.platform,availability:this.available()?'AVAILABLE':'UNAVAILABLE',reason:nativeError,outputRetentionBytes:this.maxOutputBytes,archiveEnabled:!!this.archiveRoot,maxReadBytes:this.maxReadBytes,absoluteOutputCursors:true,rawTerminal:true,pty:this.available(),conpty:this.available(),commandAllowlist:false,executableAllowlist:false,semanticCommandOwnership:false,sessionOwner:'TerminalRuntimeCapability'};}
 _session(id){const session=this.sessions.get(id);if(!session)throw Error('UNKNOWN_TERMINAL_SESSION:'+id);return session;}
 async openContainer(target,authoredContext,dimensions={}){
  const shellIntegration=target.shell==='/bin/bash'?BASH_READLINE_INTEGRATION:target.shell==='/bin/sh'?POSIX_PROMPT_INTEGRATION:null;
  const profile={executable:target.shell,label:target.name,cols:Math.max(1,Number(dimensions.cols)||100),rows:Math.max(1,Number(dimensions.rows)||24),
    shellIntegration,modeKey:shellIntegration?randomUUID().replaceAll('-',''):null};
  const transport=await openDockerExecTransport(target,profile);
  return this.open(profile,{target,authoredContext},transport);
 }
 openDevice(profile,binding,transport=null){
  return this.open({...profile,sessionId:binding.sessionId},null,transport,binding);
 }
 open(profile={},containerBinding=null,transport=null,deviceBinding=null){
  if(!transport&&!this.available())throw Error('WINDOWS_CONPTY_UNAVAILABLE');const requestedExecutable=String(profile.executable||'').trim();if(!requestedExecutable)throw Error('TERMINAL_EXECUTABLE_REQUIRED');
  const id=String(profile.sessionId||`conpty-${randomUUID()}`);if(this.sessions.has(id))throw Error('TERMINAL_SESSION_ALREADY_OPEN:'+id);
  const integrated=profile.shellIntegration===POWERSHELL_READLINE_INTEGRATION&&/(?:^|[\\/])(?:powershell|pwsh)(?:\.exe)?$/i.test(requestedExecutable);
  const modeKey=containerBinding?profile.modeKey:integrated&&profile.env?.CEP_NODE_TERMINAL_DEVICE?randomUUID().replaceAll('-',''):null;
  const readLineModule=integrated?installedPowerShellReadLine():null;
  // The generic integrated PowerShell profile uses the installed modern host
  // for supplementary Unicode input. Explicit executable paths retain their
  // requested engine. The returned profile always discloses the actual host.
  const executable=integrated&&/^powershell(?:\.exe)?$/i.test(requestedExecutable)&&readLineModule?.shellExecutable?readLineModule.shellExecutable:requestedExecutable;
  const args=integrated?['-NoLogo','-NoProfile','-NoExit','-Command',powerShellReadLineScript(readLineModule,modeKey)]:Array.isArray(profile.args)?profile.args.map(String):[],env={...process.env,...(profile.env||{})},cols=Math.max(1,Number(profile.cols)||120),rows=Math.max(1,Number(profile.rows)||30);
  const pty=transport||native.spawn(executable,args,{name:'xterm-256color',cols,rows,cwd:profile.cwd||process.cwd(),env,useConpty:true,encoding:'utf8'});
  const session={id,deviceId:String(profile.label||executable),toolId:String(profile.label||executable),runId:'windows-conpty',epoch:randomUUID(),profile:{executable,args,cwd:profile.cwd||null,env:profile.env||{},readLineModule,shellIntegration:integrated?POWERSHELL_READLINE_INTEGRATION:containerBinding?profile.shellIntegration:null,modeKey},state:'idle',detail:'Windows ConPTY ready.',lines:[],history:[],output:Buffer.alloc(0),outputSequence:0,outputBase:0,archiveEnd:0,archiveFailure:null,exitCode:null,error:null,createdAt:new Date().toISOString(),restartCount:Number(profile.restartCount)||0,pty,exited:false};this.sessions.set(id,session);
  if(containerBinding){
    session.containerBinding=copy(containerBinding);
    session.runId=containerBinding.authoredContext.runId;
    session.detail='Docker Engine exec attached.';
    session.lastResize={cols,rows};
  }
  if(deviceBinding){
    session.deviceBinding=copy(deviceBinding);
    session.deviceId=deviceBinding.nodeId;
    session.runId=deviceBinding.runId;
    session.detail='Device console attached.';
  }
  if(this.archiveRoot)try{
    mkdirSync(this.archiveRoot,{recursive:true,mode:0o700});
    session.archivePath=join(this.archiveRoot,session.epoch+'.vt');
    session.archiveFile=openSync(session.archivePath,'ax',0o600);
  }catch(error){session.archiveFailure=error.code||'ARCHIVE_OPEN_FAILED';}
  pty.onData(data=>{
    const bytes=Buffer.from(data,'utf8');
    this._archiveOutput(session,bytes);
    session.output=Buffer.concat([session.output,bytes]);
    session.outputSequence+=bytes.length;
    if(session.output.length>this.maxOutputBytes)session.output=Buffer.from(session.output.subarray(session.output.length-this.maxOutputBytes));
    session.outputBase=session.outputSequence-session.output.length;
    if(!session.exited&&session.containerBinding){
      const promptEvidence=(session.promptTail||'')+bytes.toString('latin1');
      session.promptTail=promptEvidence.slice(-(dockerPromptMarker.length-1));
      if(promptEvidence.includes(dockerPromptMarker)){session.state='idle';session.detail='Container shell prompt ready.';}
      else if(session.state==='running')session.detail='Container command output received.';
    }else if(!session.exited){
      session.state='running';session.detail='Terminal output received.';
    }
    this.emit('output',{sessionId:id,data:bytes,sequence:session.outputSequence});
  });
  pty.onExit(event=>{session.exited=true;this._closeArchive(session);session.exitCode=event.exitCode;session.error=event.error||null;session.state=event.error?'unavailable':'completed';session.detail=event.error||`Process exited with code ${event.exitCode}.`;this.emit('exit',{sessionId:id,code:event.exitCode,signal:event.signal,error:event.error});});
  transport?.start();
  return this.session(id);
 }
 _closeArchive(session){
  if(session.archiveFile===undefined)return;
  const file=session.archiveFile;delete session.archiveFile;
  try{fsyncSync(file);}catch(error){session.archiveFailure??=error.code||'ARCHIVE_SYNC_FAILED';}
  try{closeSync(file);}catch(error){session.archiveFailure??=error.code||'ARCHIVE_CLOSE_FAILED';}
 }
 _archiveOutput(session,bytes){
  if(session.archiveFile===undefined)return;
  try{
    let offset=0;
    while(offset<bytes.length){
      const written=writeSync(session.archiveFile,bytes,offset,bytes.length-offset);
      if(!written)throw Error('ARCHIVE_WRITE_STALLED');
      offset+=written;session.archiveEnd+=written;
    }
  }catch(error){session.archiveFailure=error.code||'ARCHIVE_WRITE_FAILED';this._closeArchive(session);}
 }
 _readArchive(session,start,end){
  const file=openSync(session.archivePath,'r');
  try{
    const bytes=Buffer.alloc(end-start);
    let offset=0;
    while(offset<bytes.length){
      const count=readSync(file,bytes,offset,bytes.length-offset,start+offset);
      if(!count)throw Error('ARCHIVE_READ_STALLED');
      offset+=count;
    }
    return bytes;
  }finally{closeSync(file);}
 }
 sessionState(id){return this.sessions.get(id)?.state??null;}
 session(id){const s=this.sessions.get(id);return s?copy({id:s.id,deviceId:s.deviceId,toolId:s.toolId,runId:s.runId,epoch:s.epoch,processId:s.pty.pid,inputSequenceHighWatermark:s.inputSequenceHighWatermark||0,inputRetiredThrough:s.inputRetiredThrough||0,profile:s.profile,state:s.state,detail:s.detail,presentation:{state:s.state,detail:s.detail,sequence:s.outputSequence,transitions:[]},lines:s.lines,history:s.history,outputSequence:s.outputSequence,exitCode:s.exitCode,error:s.error,restartCount:s.restartCount,createdAt:s.createdAt,...(s.containerBinding?{runtimeTruth:'CONTAINER',containerBinding:s.containerBinding,execId:s.pty.execId,terminalGeometry:s.lastResize}:{}),...(s.deviceBinding?{runtimeTruth:'DEVICE',deviceBinding:s.deviceBinding}:{})}):null;}
 output(id,cursor=0){
  const s=this._session(id),requested=Number.isSafeInteger(cursor)&&cursor>=0?cursor:0;
  let start=Math.min(s.outputSequence,Math.max(s.outputBase,requested));
  let end=Math.min(s.outputSequence,start+this.maxReadBytes),data;
  if(requested<s.outputBase&&requested<s.archiveEnd){
    const archiveEnd=Math.min(s.archiveEnd,requested+this.maxReadBytes);
    try{data=this._readArchive(s,requested,archiveEnd);start=requested;end=archiveEnd;}
    catch(error){s.archiveFailure??=error.code||'ARCHIVE_READ_FAILED';}
  }
  data??=s.output.subarray(start-s.outputBase,end-s.outputBase);
  return {sessionId:id,epoch:s.epoch,cursor:start,requestedCursor:requested,baseCursor:0===s.archiveEnd?s.outputBase:0,liveBaseCursor:s.outputBase,archiveEndCursor:s.archiveEnd,archiveFailure:s.archiveFailure,nextCursor:end,totalCursor:s.outputSequence,truncated:requested<start,hasMore:end<s.outputSequence,dataBase64:data.toString('base64'),state:s.state,exitCode:s.exitCode};
 }

 _retireInputReceipts(s){
  // In-flight operations are not part of the bounded settled-receipt cache.
  // Never lose the only delivery promise just because later writes settle first.
  while(s.inputSettledReceipts>this.maxInputReceipts){
    for(const [id,record] of s.inputReceipts){
      if(record.pending)continue;
      s.inputReceipts.delete(id);s.inputSettledReceipts--;s.inputReceiptEvicted=true;
      if(record.sequence!==null)s.inputRetiredThrough=Math.max(s.inputRetiredThrough||0,record.sequence);
      break;
    }
  }
 }
 async write(id,data,{operationId=null}={}){
  const s=this._session(id),bytes=Buffer.from(data);
  if(operationId!==null&&(typeof operationId!=='string'||!operationId||operationId.length>200))throw Error('TERMINAL_INPUT_OPERATION_ID_INVALID');
  const digest=createHash('sha256').update(bytes).digest('hex');s.inputReceipts??=new Map();
  const prior=operationId&&s.inputReceipts.get(operationId);
  if(prior){
    if(prior.digest!==digest)throw Error('TERMINAL_INPUT_OPERATION_COLLISION');
    if(prior.pending)await prior.pending;
    if(prior.uncertain)throw Error('TERMINAL_INPUT_DELIVERY_UNCERTAIN');
    return {...prior.receipt,idempotentReplay:true};
  }
  if(s.exited)throw Error('TERMINAL_SESSION_COMPLETED');
  let sequence=null;
  if(operationId?.startsWith('cep-native-v2:')){
    const parts=operationId.split(':');sequence=Number(parts[2]);
    if(parts.length!==3||parts[1]!==s.epoch||!Number.isSafeInteger(sequence)||sequence<1||String(sequence)!==parts[2])throw Error('TERMINAL_INPUT_OPERATION_EPOCH_OR_SEQUENCE_INVALID');
    if(sequence<=(s.inputRetiredThrough||0))throw Error('TERMINAL_INPUT_RETRY_WINDOW_EXPIRED');
  }else if(operationId&&s.inputReceiptEvicted)throw Error('TERMINAL_INPUT_LEGACY_RETRY_WINDOW_EXPIRED');
  const receipt={ok:true,sessionId:id,bytes:bytes.length,...(operationId?{operationId}:{})};
  const deliver=async()=>{
    if(s.exited)throw Error('TERMINAL_SESSION_COMPLETED');
    if(s.containerBinding&&bytes.some(value=>value===3||value===10||value===13)){
      s.state='running';s.detail='Container input submitted.';
    }
    await s.pty.write(bytes);
    return receipt;
  };
  if(!operationId)return deliver();
  // Publish admission before native dispatch, including synchronous throws and
  // uncertain deliveries. A reattached client must not allocate that ID again.
  if(sequence!==null)s.inputSequenceHighWatermark=Math.max(s.inputSequenceHighWatermark||0,sequence);
  const record={digest,sequence,receipt:null,uncertain:false,pending:null};
  s.inputReceipts.set(operationId,record);
  record.pending=Promise.resolve().then(deliver).then(result=>{
    record.receipt=result;return result;
  },error=>{
    record.uncertain=true;throw error;
  }).finally(()=>{
    record.pending=null;s.inputSettledReceipts=(s.inputSettledReceipts||0)+1;
    this._retireInputReceipts(s);
  });
  return record.pending;
 }
 async resize(id,cols,rows){const s=this._session(id);if(s.exited)throw Error('TERMINAL_SESSION_COMPLETED');cols=Math.max(1,Math.floor(Number(cols)||1));rows=Math.max(1,Math.floor(Number(rows)||1));await s.pty.resize(cols,rows);s.lastResize={cols,rows};return {ok:true,sessionId:id,cols,rows};}
 async close(id){const s=this._session(id);if(s.exited)return {ok:true,sessionId:id,closeRequested:true,cleanup:{exited:true,exitCode:s.exitCode}};
  const cleanup=await new Promise(resolve=>{let timer;const done=event=>{if(event.sessionId!==id)return;clearTimeout(timer);this.off('exit',done);resolve({exited:true,exitCode:event.code});};this.on('exit',done);timer=setTimeout(()=>{this.off('exit',done);resolve({exited:s.exited,exitCode:s.exitCode});},5000);try{s.pty.kill();}catch(error){clearTimeout(timer);this.off('exit',done);resolve({exited:s.exited,error:String(error.message)});}});
  return {ok:cleanup.exited===true,sessionId:id,closeRequested:true,cleanup};
 }
 async shutdown(){
  const results=await Promise.allSettled([...this.sessions].filter(([,session])=>!session.exited).map(([id])=>this.close(id)));
  for(const session of this.sessions.values())this._closeArchive(session);
  if(results.some(result=>result.status==='rejected'||!result.value.ok))throw Error('TERMINAL_SHUTDOWN_INCOMPLETE');
 }
 async restart(id){
  if(this.restarting.has(id))throw Error('TERMINAL_SESSION_RESTART_IN_PROGRESS:'+id);
  const prior=this._session(id),profile={...prior.profile,...prior.lastResize,sessionId:id,restartCount:prior.restartCount+1};
  if(prior.deviceBinding)throw Error('DEVICE_LIFECYCLE_COMMAND_REQUIRED');
  this.restarting.add(id);
  try{
    const container=prior.containerBinding;
    if(container)assertSameDockerTarget(container.target,await resolveDockerTarget(container.target));
    const closed=await this.close(id);
    if(!closed.cleanup.exited)throw Error('TERMINAL_RESTART_OLD_SESSION_CLEANUP_FAILED');
    if(this.sessions.get(id)!==prior)throw Error('TERMINAL_RESTART_SESSION_OWNERSHIP_CHANGED');
    this.sessions.delete(id);
    try{
      const transport=container?await openDockerExecTransport(container.target,profile):null;
      return {...this.open(profile,container,transport),restartedFrom:id,priorEpoch:prior.epoch,outputCursorReset:0,restartCount:profile.restartCount};
    }
    catch(error){this.sessions.set(id,prior);throw error;}
  }finally{this.restarting.delete(id);}
 }
}
