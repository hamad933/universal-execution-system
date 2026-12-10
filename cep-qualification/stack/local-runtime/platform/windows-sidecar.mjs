import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=fileURLToPath(new URL('.',import.meta.url));
export const DEFAULT_WINDOWS_SIDECAR=resolve(here,'../../windows-platform/bin/cep-win-sidecar.exe');
const enc=v=>Buffer.from(String(v),'utf8').toString('base64');
export class WindowsPlatformSidecar{
 constructor({helperPath=process.env.CEP_WINDOWS_SIDECAR||DEFAULT_WINDOWS_SIDECAR,spawnProcess=spawn,requestTimeoutMs=10000,maxResponseBytes=1048576}={}){
  if(!Number.isSafeInteger(requestTimeoutMs)||requestTimeoutMs<1||!Number.isSafeInteger(maxResponseBytes)||maxResponseBytes<1)throw Error('WINDOWS_PLATFORM_PROTOCOL_LIMIT_INVALID');
  this.helperPath=resolve(helperPath);this.spawnProcess=spawnProcess;this.requestTimeoutMs=requestTimeoutMs;this.maxResponseBytes=maxResponseBytes;this.child=null;this.pending=[];this.buffer='';this.epoch=0;
 }
 available(){return process.platform==='win32'&&existsSync(this.helperPath)}
 windowAvailable(){if(!this.available())return false;const roots=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean);return roots.some(root=>existsSync(resolve(root,'Microsoft','Edge','Application','msedge.exe')))}
 _rejectPending(reason){const pending=this.pending.splice(0);for(const item of pending)item.reject(Error(reason));}
 start(){
  if(this.child)return this;
  if(!this.available())return this;
 const child=this.spawnProcess(this.helperPath,['platform'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  this.child=child;this.buffer='';
  const retire=reason=>{
   // A delayed error/exit from a retired provider must never retire its successor.
   if(this.child!==child)return;
   this.child=null;this.buffer='';this.epoch++;
   this._rejectPending(reason);
   try{child.kill()}catch{}
  };
  child.once('error',()=>retire('WINDOWS_PLATFORM_PROVIDER_LAUNCH_FAILED'));
  child.once('exit',()=>retire('WINDOWS_PLATFORM_PROVIDER_LOST'));
  child.stdin.on('error',()=>retire('WINDOWS_PLATFORM_PROVIDER_WRITE_FAILED'));
  child.stdout.on('error',()=>retire('WINDOWS_PLATFORM_PROVIDER_READ_FAILED'));
  // The native provider may write diagnostics; an undrained pipe can stall it.
  child.stderr.resume();
  child.retireProtocol=retire;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   if(this.child!==child)return;
   this.buffer+=chunk;
   if(Buffer.byteLength(this.buffer,'utf8')>this.maxResponseBytes){retire('WINDOWS_PLATFORM_RESPONSE_TOO_LARGE');return;}
   while(this.buffer.includes('\n')){
    const i=this.buffer.indexOf('\n'),line=this.buffer.slice(0,i).trim();this.buffer=this.buffer.slice(i+1);
    if(!line)continue;
    let value;try{value=JSON.parse(line)}catch{retire('WINDOWS_PLATFORM_INVALID_PROVIDER_RESPONSE');return;}
    if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.ok!=='boolean'||!this.pending.length){retire('WINDOWS_PLATFORM_INVALID_PROVIDER_RESPONSE');return;}
    this.pending.shift().resolve(value);
   }
  });
  return this;
 }
 request(line){
  const child=this.start().child;
  if(!child)return Promise.resolve({ok:false,code:'WINDOWS_PLATFORM_UNAVAILABLE',providerEpoch:this.epoch});
  return new Promise((resolve,reject)=>{
   let timeout;
   const item={resolve:value=>{clearTimeout(timeout);resolve({...value,providerEpoch:value?.providerEpoch??this.epoch})},reject:error=>{clearTimeout(timeout);reject(error)}};
   this.pending.push(item);
   // FIFO has no request IDs. After one timeout the whole process must retire;
   // a late response must never be attributed to a later user's action.
   timeout=setTimeout(()=>child.retireProtocol('WINDOWS_PLATFORM_REQUEST_TIMEOUT'),this.requestTimeoutMs);
   try{child.stdin.write(line+'\n',error=>{
    if(!error)return;
    child.retireProtocol('WINDOWS_PLATFORM_PROVIDER_WRITE_FAILED');
   })}catch(error){child.retireProtocol('WINDOWS_PLATFORM_PROVIDER_WRITE_FAILED')}
  });
 }
 describe(){return this.request('DESCRIBE')}
 inputDirection(){return this.request('INPUT_DIRECTION')}
 normalizeClipboardSource(witness){return this.request(`CLIPBOARD_NO_SOURCE_URL\t${enc(witness)}`)}
 terminalClipboard(plain,html){return this.request(`TERMINAL_CLIPBOARD\t${enc(plain)}\t${enc(html)}`)}
 openDetached(presentationId,url){return this.request(`WINDOW_OPEN\t${enc(presentationId)}\t${enc(url)}`)}
 focus(presentationId){return this.request(`WINDOW_FOCUS\t${enc(presentationId)}`)}
 close(presentationId){return this.request(`WINDOW_CLOSE\t${enc(presentationId)}`)}
 bounds(presentationId){return this.request(`WINDOW_BOUNDS\t${enc(presentationId)}`)}
 topmost(presentationId,requested){return this.request(`WINDOW_TOPMOST\t${enc(presentationId)}\t${requested?'1':'0'}`)}
 stop(){
  const child=this.child;
  if(!child)return;
  this.child=null;this.buffer='';this.epoch++;
  this._rejectPending('WINDOWS_PLATFORM_PROVIDER_STOPPED');
  try{child.stdin.end('QUIT\n')}catch{try{child.kill()}catch{}}
  // Native shutdown is graceful where possible, bounded when the provider hangs.
  const watchdog=setTimeout(()=>{if(child.exitCode===null)try{child.kill()}catch{}},1500);
  watchdog.unref?.();child.once('exit',()=>clearTimeout(watchdog));
 }
}
