import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer,createConnection} from 'node:net';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtempSync,realpathSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
assert.equal(process.platform,'win32');
const executable=realpathSync(process.env.CEP_DYNAMIPS);
function observe(pid){
 const cmd='$p=Get-CimInstance Win32_Process -Filter "ProcessId='+Number(pid)+'";if($p){[pscustomobject]@{pid=[int]$p.ProcessId;exe=$p.ExecutablePath;birth=$p.CreationDate.ToUniversalTime().ToFileTimeUtc().ToString();command=$p.CommandLine}|ConvertTo-Json -Compress}';
 const out=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{encoding:'utf8',windowsHide:true,timeout:10000}).trim();
 return out?JSON.parse(out):null;
}
async function until(check,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const r=await check();if(r)return r}catch(e){last=e;}await delay(100)}throw Error('DYNAMIPS_OBSERVATION_TIMEOUT:'+String(last||''));}
async function control(pid,port){
 const host='127.0.0.1',endpoint=host+':'+port;
 await until(()=>{const rows=execFileSync('netstat.exe',['-a','-n','-o','-p','TCP'],{encoding:'utf8',windowsHide:true,timeout:5000}).split(/\r?\n/).map(x=>x.trim().split(/\s+/)).filter(x=>x[0]==='TCP'&&x[1]===endpoint&&x[2]==='0.0.0.0:0');return rows.length===1&&Number(rows[0].at(-1))===pid;});
 const socket=createConnection({host,port});socket.on('error',()=>{});await once(socket,'connect',{signal:AbortSignal.timeout(3000)});
 const reader=createInterface({input:socket,crlfDelay:Infinity});let pending=null;
 reader.on('line',line=>{if(!pending)return;pending.lines.push(line);if(/^\d{3}-/.test(line)){const p=pending;pending=null;clearTimeout(p.timer);if(line.startsWith('100-'))p.resolve(p.lines);else p.reject(Error(line));}});
 socket.on('close',()=>{if(pending){clearTimeout(pending.timer);pending.reject(Error('DYNAMIPS_CONTROL_CLOSED'));pending=null;}});
 return {socket,command(cmd){assert(!pending);return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending=null;reject(Error('DYNAMIPS_CONTROL_TIMEOUT:'+cmd));socket.destroy()},8000);pending={resolve,reject,timer,lines:[]};socket.write(cmd+'\n');});}};
}
if(process.argv[2]==='worker'){
 const root=process.argv[3];const reserve=createServer();reserve.listen({host:'127.0.0.1',port:0,exclusive:true});await once(reserve,'listening');const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const child=spawn(executable,['-H','127.0.0.1:'+port,'--noctrl','--notelnetmsg'],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'});child.unref();
 const c=await control(child.pid,port);const version=await c.command('hypervisor version');await c.command('vm create i0 0 c2691');const state=await c.command('vm get_status i0');
 assert.match(state.join('\n'),/100-\s*0(?:\s|$)/);
 const identity=observe(child.pid);assert(identity&&identity.exe.toLowerCase()===executable.toLowerCase());
 writeFileSync(join(root,'witness.json'),JSON.stringify({pid:child.pid,port,identity,version,state,providerPid:process.pid}),{flag:'wx',flush:true});
 Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,90000);throw Error('EXPECTED_PROVIDER_CRASH_NOT_DELIVERED');
}
const root=realpathSync(mkdtempSync(join(tmpdir(),'CEP244_DYNAMIPS_ENGINE_')));let worker,meta;
try{
 let help;try{help=execFileSync(executable,['--help'],{encoding:'utf8',windowsHide:true,timeout:5000})}catch(e){help=(e.stdout||'')+'\n'+(e.stderr||'');}
 assert.match(help,/Cisco Router Simulation Platform \(version 0\.2\.17-x86\/Windows stable\)/);assert.match(help,/-H\s+\[<ip_address>:]<tcp_port>/);
 const hash=createHash('sha256').update(readFileSync(executable)).digest('hex');
 worker=spawn(process.execPath,[resolve('ues-event244-dynamips-prerequisite.mjs'),'worker',root],{windowsHide:true,stdio:['ignore','pipe','pipe']});let logs='';for(const s of [worker.stdout,worker.stderr])s.on('data',b=>logs=(logs+b).slice(-12000));const exited=once(worker,'exit');
 meta=await until(()=>{if(worker.exitCode!==null||worker.signalCode!==null)throw Error('WORKER_EXIT:'+logs);const p=join(root,'witness.json');return existsSync(p)?JSON.parse(readFileSync(p,'utf8')):false},25000);
 assert.equal(meta.providerPid,worker.pid);assert.deepEqual(observe(meta.pid),meta.identity);
 assert(worker.kill('SIGKILL'));const outcome=await exited;assert(outcome[0]!==0||outcome[1]);worker=null;
 assert.deepEqual(observe(meta.pid),meta.identity);
 const c=await control(meta.pid,meta.port);const state=await c.command('vm get_status i0');assert.deepEqual(state,meta.state);
 await c.command('vm delete i0');c.socket.destroy();
 assert.deepEqual(observe(meta.pid),meta.identity);process.kill(meta.pid,'SIGKILL');await until(()=>!observe(meta.pid),15000);meta=null;
 console.log('PASS_EVENT244_ACTUAL_NATIVE_DYNAMIPS_PREREQUISITE',JSON.stringify({actualWindowsExecutable:true,version:'0.2.17-x86/Windows stable',sha256:hash,actualLoopbackControl:true,actualHypervisorSurvivedParentDeath:true,sameProcessBirthAndArgs:true,sameUnbootedVmStatus:true,actualGuestIosBoot:'NOT_RUN_NO_OWNER_MEDIA',productRecovery:'NOT_IMPLEMENTED_BY_THIS_PROBE'}));
}finally{
 if(worker&&worker.exitCode===null&&worker.signalCode===null){const e=once(worker,'exit');worker.kill('SIGKILL');await e.catch(()=>{});}
 if(meta){const current=observe(meta.pid);if(current&&JSON.stringify(current)===JSON.stringify(meta.identity)){process.kill(meta.pid,'SIGKILL');await until(()=>!observe(meta.pid)).catch(()=>{});}}
 rmSync(root,{recursive:true,force:true,maxRetries:8,retryDelay:300});
}
