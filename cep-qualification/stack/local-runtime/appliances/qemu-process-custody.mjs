import {execFile} from 'node:child_process';
import {readFile,readdir,readlink,realpath} from 'node:fs/promises';
import {basename} from 'node:path';
import {createConnection,createServer} from 'node:net';
import {once,EventEmitter} from 'node:events';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';

const execute=promisify(execFile), address='127.0.0.1';
const fail=code=>Object.assign(Error(code),{code});
const portNumber=value=>Number.isInteger(value)&&value>0&&value<=65535;
const missing=e=>['ENOENT','ESRCH'].includes(e?.code);
const equalPath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const exactArgs=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const token=(args,name,value)=>args.some((v,i)=>v===name&&args[i+1]===value);
const tcpArgument=port=>`tcp:${address}:${port},server=on,wait=off`;
export const qemuServerArgument=tcpArgument;

// Node/Windows argv quoting follows the Microsoft CRT backslash/quote rules.
// The executable and every argument are compared, not a substring in a PID list.
export function windowsArguments(text){
  const result=[];let i=0;
  while(i<text.length){
    while(/[ \t]/.test(text[i]??'!'))i++;
    if(i>=text.length)break;
    let arg='',quoted=false;
    while(i<text.length&&(quoted||!/[ \t]/.test(text[i]))){
      let slashes=0;while(text[i]==='\\'){slashes++;i++;}
      if(text[i]==='"'){
        arg+='\\'.repeat(Math.floor(slashes/2));
        if(slashes%2){arg+='"';i++;}
        else if(quoted&&text[i+1]==='"'){arg+='"';i+=2;}
        else{quoted=!quoted;i++;}
      }else{
        arg+='\\'.repeat(slashes);
        if(i<text.length&&(quoted||!/[ \t]/.test(text[i])))arg+=text[i++];
        else break;
      }
    }
    result.push(arg);
  }
  return result;
}

async function linuxProcess(pid,boot){
  try{
    const stat=await readFile(`/proc/${pid}/stat`,'utf8'),fields=stat.slice(stat.lastIndexOf(')')+2).split(' ');
    if(['Z','X'].includes(fields[0]))return null;
    const [executable,command]=await Promise.all([readlink(`/proc/${pid}/exe`),readFile(`/proc/${pid}/cmdline`)]);
    if(!command.length||!fields[19])return null;
    const args=command.toString('utf8').split('\0');if(args.at(-1)==='')args.pop();
    // Fence the observation against PID reuse during the multiple proc reads.
    const after=await readFile(`/proc/${pid}/stat`,'utf8'),again=after.slice(after.lastIndexOf(')')+2).split(' ');
    if(fields[19]!==again[19]||['Z','X'].includes(again[0]))return null;
    return {pid,executable,creationIdentity:boot+':'+fields[19],args:args.slice(1)};
  }catch(e){if(missing(e))return null;throw e;}
}

async function windowsProcesses(executable){
  const name=basename(executable).replaceAll("'","''");
  // CreationDate is provider-observed process birth, not the local observation time.
  const script=`$ErrorActionPreference='Stop'; @((Get-CimInstance Win32_Process -Filter "Name='${name}'") | ForEach-Object { [pscustomobject]@{pid=[int]$_.ProcessId; executable=$_.ExecutablePath; creationIdentity=if($_.CreationDate){$_.CreationDate.ToUniversalTime().ToFileTimeUtc().ToString()}else{$null}; command=$_.CommandLine} }) | ConvertTo-Json -Compress`;
  const {stdout}=await execute('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:4*1024*1024});
  const value=stdout.trim()?JSON.parse(stdout):[];
  return (Array.isArray(value)?value:[value]).map(row=>({...row,args:typeof row.command==='string'?windowsArguments(row.command).slice(1):null}));
}

function validateLaunch(launch){
  if(launch?.protocol!=='CEP_QEMU_RECONNECT_V1'||!/^[-a-f0-9]{36}$/.test(launch.epoch)||
    typeof launch.executable!=='string'||typeof launch.cwd!=='string'||!Array.isArray(launch.args)||!launch.args.every(a=>typeof a==='string')||
    !portNumber(launch.qmpPort)||!portNumber(launch.serialPort)||launch.qmpPort===launch.serialPort||
    !token(launch.args,'-uuid',launch.epoch)||!token(launch.args,'-qmp',tcpArgument(launch.qmpPort))||!token(launch.args,'-serial',tcpArgument(launch.serialPort)))
    throw fail('APPLIANCE_QEMU_LAUNCH_RECEIPT_INVALID');
}

// Only called at an owned launch/recovery boundary. A matching epoch with a
// different executable/argv or process birth is uncertainty, never absence.
export async function observeQemuLaunch(launch,expected=null){
  validateLaunch(launch);
  const executable=await realpath(launch.executable).catch(()=>{throw fail('APPLIANCE_QEMU_LAUNCH_EXECUTABLE_UNAVAILABLE');});
  let rows=[];
  if(process.platform==='win32')rows=await windowsProcesses(executable);
  else if(process.platform==='linux'){
    const boot=(await readFile('/proc/sys/kernel/random/boot_id','utf8')).trim(),name=basename(executable).slice(0,15);
    for(const entry of await readdir('/proc')){
      if(!/^\d+$/.test(entry))continue;
      const pid=Number(entry);
      try{
        const comm=(await readFile(`/proc/${pid}/comm`,'utf8')).trim();
        if(comm!==name&&pid!==expected?.pid)continue;
        const row=await linuxProcess(pid,boot);if(row)rows.push(row);
      }catch(e){if(!missing(e))throw fail('APPLIANCE_QEMU_PROCESS_OBSERVATION_INCOMPLETE');}
    }
  }else throw fail('APPLIANCE_QEMU_PROCESS_OBSERVATION_UNAVAILABLE');
  const matches=[];
  for(const row of rows){
    if(!row.args||!row.executable||!row.creationIdentity)throw fail('APPLIANCE_QEMU_PROCESS_OBSERVATION_INCOMPLETE');
    if(!token(row.args,'-uuid',launch.epoch))continue;
    if(!equalPath(row.executable,executable)||!exactArgs(row.args,launch.args))throw fail('APPLIANCE_QEMU_LAUNCH_IDENTITY_CHANGED');
    matches.push({pid:row.pid,executable:row.executable,creationIdentity:row.creationIdentity});
  }
  if(matches.length>1)throw fail('APPLIANCE_QEMU_LAUNCH_IDENTITY_AMBIGUOUS');
  if(!matches.length)return null;
  const match=matches[0];
  if(expected&&(expected.pid!==match.pid||expected.creationIdentity!==match.creationIdentity||!equalPath(expected.executable,match.executable)))
    throw fail('APPLIANCE_QEMU_PROCESS_BIRTH_CHANGED');
  return match;
}

export async function reserveQemuEndpoint(){
  const server=createServer(socket=>socket.destroy());
  const ready=once(server,'listening');server.listen({host:address,port:0,exclusive:true});await ready;
  let released=false;return {port:server.address().port,release:()=>new Promise((resolve,reject)=>{
    if(released)return resolve();released=true;server.close(error=>error?reject(error):resolve());
  })};
}

async function endpointRows(identity,protocol,port,peerPort=null){
  if(!portNumber(port)||(peerPort!==null&&!portNumber(peerPort)))throw fail('APPLIANCE_QEMU_ENDPOINT_INVALID');
  if(process.platform==='win32'){
    const {stdout}=await execute('netstat.exe',['-a','-n','-o','-p',protocol.toUpperCase()],{windowsHide:true,timeout:5000,encoding:'utf8',maxBuffer:4*1024*1024});
    return stdout.split(/\r?\n/).map(line=>line.trim().split(/\s+/)).filter(row=>row[0]===protocol.toUpperCase()&&row[1]===address+':'+port&&
      (protocol==='udp'||(peerPort===null?row[2]==='0.0.0.0:0':row[2]===address+':'+peerPort))).map(row=>Number(row.at(-1))===identity.pid);
  }
  // Read the matching kernel socket rows first, then their owning FDs. A
  // newly bound socket may appear after a previous FD snapshot. Read twice
  // on incomplete observations, and never accept an unowned row.
  const endpoint=n=>'0100007F:'+n.toString(16).toUpperCase().padStart(4,'0');
  const selected=async()=> (await readFile(`/proc/${identity.pid}/net/${protocol}`,'utf8')).split('\n').slice(1)
    .map(line=>line.trim().split(/\s+/)).filter(row=>row[1]===endpoint(port)&&(protocol==='udp'||(peerPort===null?row[3]==='0A':row[2]===endpoint(peerPort)&&row[3]==='01')));
  let result=[];
  for(let attempt=0;attempt<3;attempt++){
    const rows=await selected();
    if(!rows.length)return [];
    const fds=await readdir(`/proc/${identity.pid}/fd`),owned=new Set();
    for(const fd of fds){try{const link=await readlink(`/proc/${identity.pid}/fd/${fd}`);const match=/^socket:\[(\d+)\]$/.exec(link);if(match)owned.add(match[1]);}catch(e){if(!missing(e))throw e;}}
    const after=await selected();
    if(!after.length)return [];
    const beforeInodes=rows.map(row=>row[9]).sort(),afterInodes=after.map(row=>row[9]).sort();
    if(exactArgs(beforeInodes,afterInodes)){
      result=after.map(row=>owned.has(row[9]));
      if(result.every(Boolean))return result;
    }else result=[];
    await delay(50);
  }
  return result;

}

export async function verifyQemuEndpoint(identity,protocol,port,peerPort=null){
  const rows=await endpointRows(identity,protocol,port,peerPort);
  if(rows.some(owned=>!owned))throw fail('APPLIANCE_QEMU_ENDPOINT_OWNERSHIP_CHANGED');
  return rows.length===1&&rows[0]===true;
}

export async function connectQemuEndpoint(identity,port){
  for(let i=0;i<30;i++){
    if(!await verifyQemuEndpoint(identity,'tcp',port)){await delay(100);continue;}
    const socket=createConnection({host:address,port});socket.on('error',()=>{});
    try{
      await once(socket,'connect',{signal:AbortSignal.timeout(2000)});
      // Also check the accepted peer, not only the pre-connect listener.
      if(!await verifyQemuEndpoint(identity,'tcp',port,socket.localPort))throw fail('APPLIANCE_QEMU_ENDPOINT_OWNERSHIP_CHANGED');
      socket.setNoDelay(true);return socket;
    }catch(e){socket.destroy();if(!['ECONNREFUSED','ABORT_ERR'].includes(e.code))throw e;}
    await delay(100);
  }
  throw fail('APPLIANCE_QEMU_ENDPOINT_UNAVAILABLE');
}

// For a process not spawned by the current provider, there is no ChildProcess
// exit status. Never invent one, or send a signal to a potentially reused PID.
export function reattachedQemuProcess(launch,identity){
  const child=new EventEmitter();child.pid=identity.pid;child.exitCode=null;child.signalCode=null;
  let finish,ended=false,checking=null,deadline=0;
  const stopped=new Promise(resolve=>{finish=resolve;});
  const waitStopped=async(timeout=9000)=>{
    if(ended)return stopped;
    deadline=Math.max(deadline,Date.now()+timeout);
    if(checking)return checking;
    checking=(async()=>{do{
      if(!await observeQemuLaunch(launch,identity)){
        ended=true;child.exitCode=undefined;
        const outcome={code:null,signal:null,observedExit:true};finish(outcome);child.emit('exit',null,null);return outcome;
      }
      if(Date.now()>=deadline)return null;await delay(200);
    }while(true);})().finally(()=>{checking=null;});
    return checking;
  };
  return {child,stopped,waitStopped};
}
