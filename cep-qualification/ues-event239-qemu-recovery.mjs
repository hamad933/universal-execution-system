import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {NativeApplianceProvider} from './stack/local-runtime/persistence/native-appliance-provider.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';

const source=JSON.parse(await readFile('source-manifest.json','utf8')).commit;
const seed=resolve('../cep-light-prior/cep.sqlite');
const runId='RUN-qemu-recovery-fixture',definitionId='LAB-qemu-recovery-fixture',nodes=['device-a','device-b'];
const binding=deviceId=>({surface:'labs',runSlot:'current',runId,definitionId,definitionRevision:'1',environmentDigest:'sha256:'+'e'.repeat(64),deviceId});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const pass=(name,facts)=>console.log('PASS_EVENT239_QEMU_'+name,JSON.stringify({source,platform:process.platform,...facts}));
const blob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');};
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const until=async(check,ms,code)=>{const end=Date.now()+ms;let last;while(Date.now()<end){try{const result=await check();if(result)return result;}catch(e){last=e;}await wait(100);}throw Error(code+':'+String(last||''));};
const linuxBirth=pid=>{const s=readFileSync(`/proc/${pid}/stat`,'utf8'),f=s.slice(s.lastIndexOf(')')+2).split(' ');return f[19];};
let root,db,terminal,native,meta,profileId;
function openProvider(){
 const databasePath=join(root,'cep.sqlite'),storage=join(root,'managed');
 process.env.CEP_SQLITE_PATH=databasePath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;process.env.CEP_APPLIANCE_STORAGE_ROOT=storage;
 db=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
 native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:(b,p)=>{assert(nodes.includes(b.deviceId));assert.deepEqual(b,binding(b.deviceId));assert.equal(p,profileId);},readRun:()=>{throw Error('UNEXPECTED_FULL_RUN_ROUTE');}});
}
async function closeProvider(restart=false){if(native)await native.shutdown({restart});if(terminal)await terminal.shutdown();if(db)db.close();native=terminal=db=null;}
const op=async(kind,input)=>native.operation(kind,{...input,operationId:input.operationId||randomUUID()});
const request=(id,extra={})=>{const row=native.instance(id),runtime=JSON.parse(row.runtime_json||'null');return {instanceId:id,expectedRevision:row.revision,runId,epoch:runtime?.epoch,...extra};};
async function heartbeat(instance){
 let text='',cursor=0;await until(()=>{const r=terminal.output(instance.runtime.sessionId,cursor);text+=Buffer.from(r.dataBase64,'base64').toString('utf8');cursor=r.nextCursor;return text.includes('C239H');},30000,'ACTUAL_GUEST_HEARTBEAT_MISSING');return text;
}
function bootBytes(){
 // Benign boot-sector witness: one boot marker, then a periodic serial heartbeat.
 const code=[0xfa,0x31,0xc0,0x8e,0xd8,0x8e,0xd0,0xbc,0,0x7c,0xfb];const out=(p,v)=>code.push(0xba,p&255,p>>8,0xb0,v,0xee);
 out(0x3f9,0);out(0x3fb,0x80);out(0x3f8,1);out(0x3f9,0);out(0x3fb,3);out(0x3fa,0xc7);out(0x3fc,0x0b);
 const print=text=>{for(const byte of Buffer.from(text)){code.push(0xba,0xfd,0x03,0xec,0xa8,0x20,0x74,0xfb);out(0x3f8,byte);}};
 print('C239B\r\n');const loop=code.length;print('C239H\r\n');
 code.push(0xb4,0x86,0xb9,0x0f,0,0xba,0x40,0x42,0xcd,0x15);const rel=loop-(code.length+3);code.push(0xe9,rel&255,(rel>>8)&255);assert(code.length<510);
 const bytes=Buffer.alloc(1048576);Buffer.from(code).copy(bytes);bytes[510]=0x55;bytes[511]=0xaa;return bytes;
}
async function initialize(){
 assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');await copyFile(seed,join(root,'cep.sqlite'));await mkdir(join(root,'managed'));openProvider();
 const donor=join(root,'boot.raw');await writeFile(donor,bootBytes());
 profileId=(await op('import',{path:donor,managed:true,options:{cpus:1,memMiB:128,nicCount:1,firmware:'bios'}})).profiles[0].id;
 const portId=native.profile(profileId).specification.ports[0].id;
 const instances=(await op('create',{instances:nodes.map(deviceId=>({name:deviceId,profileId,binding:binding(deviceId)}))})).instances;
 const ids=instances.map(x=>x.id),linkId='wire-fixture';await op('connect',{linkId,kind:'cable',runId,endpoints:ids.map(instanceId=>({instanceId,portId}))});
 meta={profileId,ids,linkId,donorHash:await sha(donor),start:{instanceId:ids[0],expectedRevision:instances[0].revision,operationId:'start-fixture-before-receipt'}};
 await writeFile(join(root,'meta.json'),JSON.stringify(meta));
}
const record=(instanceId,live)=>({instanceId,pid:live.child.pid,epoch:live.binding.epoch,args:live.args,executable:live.toolPath,launch:live.nativeLaunch??null,
 ...(process.platform==='linux'?{linuxBirth:linuxBirth(live.child.pid)}:{})});
function halt(records,label){
 writeFileSync(join(root,label+'.json'),JSON.stringify({records,providerPid:process.pid,rows:records.map(x=>native.instance(x.instanceId))}),{flag:'wx',flush:true});
 // Deliberate test-only crash seam: the parent kills this exact provider PID.
 // No production fault flag, no synthetic database row or fake process.
 Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,120000);
 throw Error('FIXTURE_CRASH_NOT_DELIVERED');
}
async function worker(mode,path){
 root=path;
 if(mode==='before-receipt'){
  await initialize();const update=native.update.bind(native);
  native.update=(row,state,runtime)=>{if(row.id===meta.ids[0]&&state==='RUNNING'){const live=native.active.get(row.id);assert(live?.qmp&&live.child.pid);halt([record(row.id,live)],'before-receipt');}return update(row,state,runtime);};
  await op('start',meta.start);throw Error('EXPECTED_CRASH_SEAM_NOT_REACHED');
 }
 if(mode==='after-reattach'){
  meta=JSON.parse(await readFile(join(root,'meta.json'),'utf8'));profileId=meta.profileId;openProvider();
  const a=(await op('reconcile',request(meta.ids[0]))).instance,b=(await op('reconcile',request(meta.ids[1]))).instance;
  assert.equal(a.state,'RUNNING');assert.equal(b.state,'PAUSED');assert.equal((await native.active.get(a.id).qmp.call('query-uuid')).UUID,a.runtime.epoch);await heartbeat(a);
  halt([record(a.id,native.active.get(a.id)),record(b.id,native.active.get(b.id))],'after-reattach');
 }
 throw Error('UNKNOWN_WORKER_MODE');
}
if(process.argv[2]==='worker'){await worker(process.argv[3],process.argv[4]);process.exit(90);}
const baseline=process.argv.includes('baseline');
assert(process.env.CEP_QEMU_SYSTEM&&existsSync(process.env.CEP_QEMU_SYSTEM));assert(process.env.CEP_QEMU_IMG&&existsSync(process.env.CEP_QEMU_IMG));
root=await realpath(await mkdtemp(join(tmpdir(),'CEP239_QEMU_RECOVERY_')));
const owned=[];let child;
const crashWorker=async mode=>{
 let logs='';child=spawn(process.execPath,[resolve('ues-event239-qemu-recovery.mjs'),'worker',mode,root],{windowsHide:true,stdio:['ignore','pipe','pipe']});for(const s of [child.stdout,child.stderr])s.on('data',b=>{logs=(logs+b).slice(-16000);});const exited=once(child,'exit');
 let witness;const end=Date.now()+90000;while(Date.now()<end){if(child.exitCode!==null||child.signalCode!==null)throw Error('WORKER_EXIT:'+child.exitCode+':'+child.signalCode+':'+logs);try{witness=JSON.parse(await readFile(join(root,mode+'.json'),'utf8'));break;}catch(e){if(e.code!=='ENOENT')throw e;}await wait(100);}if(!witness)throw Error('CRASH_SEAM_MISSING:'+logs);
 assert.equal(witness.providerPid,child.pid);owned.push(...witness.records);assert(child.kill('SIGKILL'));const [code,signal]=await exited;assert(code!==0||signal);child=null;
 return witness;
};
async function killOwned(r){
 // Test-owned disposable engine only, with exact creation/argv readback.
 if(r.launch){const {observeQemuLaunch}=await import('./stack/local-runtime/appliances/qemu-process-custody.mjs');const current=await observeQemuLaunch(r.launch,r.launch.identity);if(!current)return;assert.equal(current.pid,r.pid);process.kill(r.pid,'SIGKILL');await until(async()=>!await observeQemuLaunch(r.launch,r.launch.identity),15000,'FIXTURE_PROCESS_NOT_GONE');}
 else if(process.platform==='linux'){
  let argv;try{if(linuxBirth(r.pid)!==r.linuxBirth)return;argv=(await readFile(`/proc/${r.pid}/cmdline`)).toString('utf8').split('\0');}catch(e){if(e.code==='ENOENT')return;throw e;}
  if(!argv.length||argv[0]==='')return;assert.deepEqual(argv.slice(1,-1),r.args);assert.equal(argv[argv.indexOf('-uuid')+1],r.epoch);process.kill(r.pid,'SIGKILL');
 }
}
const watchdog=setTimeout(()=>{console.error('NATIVE_RECOVERY_PROOF_TIMEOUT');if(child)child.kill('SIGKILL');process.exit(124);},420000);
try{
 const initial=await crashWorker('before-receipt');meta=JSON.parse(await readFile(join(root,'meta.json'),'utf8'));profileId=meta.profileId;openProvider();
 const [aId,bId]=meta.ids,prior=native.instance(aId),runtime=JSON.parse(prior.runtime_json);assert.equal(prior.state,'STARTING');assert.equal(runtime.epoch,initial.records[0].epoch);
 if(baseline){assert.equal(process.platform,'linux');assert.equal(runtime.processId,undefined);await assert.rejects(op('reconcile',request(aId)),/APPLIANCE_RECOVERY_PROCESS_IDENTITY_UNAVAILABLE/);pass('BASELINE_FALSIFIER',{actualProviderCrash:true,realRunningQemuAtSeam:true,sqliteState:prior.state,epochPresent:true,processReceiptMissing:true,recoveryRejected:true});}
 else{
  assert.equal(runtime.nativeLaunch.identity.pid,initial.records[0].pid);assert.equal(runtime.nativeLaunch.epoch,runtime.epoch);assert.equal(runtime.startOperationId,meta.start.operationId);
  const replayed=await op('start',meta.start);let a=replayed.instance;assert.equal(a.state,'RUNNING');assert.equal(replayed.recoveredStart,true);assert.equal(a.runtime.processId,initial.records[0].pid);assert.equal(a.runtime.epoch,runtime.epoch);assert.equal(a.runtime.nativeLaunch.identity.creationIdentity,runtime.nativeLaunch.identity.creationIdentity);
  assert.equal((await native.active.get(aId).qmp.call('query-uuid')).UUID,a.runtime.epoch);await heartbeat(a);assert.equal((await op('start',meta.start)).idempotentReplay,true);
  pass('ACTUAL_START_ACK_CRASH_RECOVERY',{actualProviderCrash:true,sameProcess:true,sameBirthIdentity:true,sameEngineEpoch:true,actualQmp:true,actualSerial:true,exactStartReplay:true,noDuplicateLaunch:true,sameSQLite:true});
  let b=(await op('start',request(bId))).instance;await heartbeat(b);b=(await op('pause',request(bId))).instance;assert.equal(b.state,'PAUSED');
  const before=[a,b].map(x=>({id:x.id,epoch:x.runtime.epoch,pid:x.runtime.processId,identity:x.runtime.nativeLaunch.identity,session:x.runtime.sessionId,ports:x.runtime.nativeLaunch.ports}));owned.push(...[aId,bId].map(id=>record(id,native.active.get(id))));
  await closeProvider(true);const {observeQemuLaunch}=await import('./stack/local-runtime/appliances/qemu-process-custody.mjs');for(const r of owned.slice(-2))assert(await observeQemuLaunch(r.launch,r.launch.identity));
  // New process attaches both exact engines, then suffers a second actual
  // abrupt provider death after its independent actual QMP/serial readback.
  const second=await crashWorker('after-reattach');assert(second.records.every((r,i)=>r.pid===before[i].pid&&r.epoch===before[i].epoch));openProvider();
  await assert.rejects(op('reconcile',request(aId,{epoch:randomUUID()})),/APPLIANCE_INSTANCE_EPOCH_MISMATCH/);
  await assert.rejects(op('reconcile',request(aId,{runId:'wrong-run'})),/APPLIANCE_RECOVERY_RUN_MISMATCH/);
  const reattachA=request(aId,{operationId:'reattach-after-second-crash'});a=(await op('reconcile',reattachA)).instance;b=(await op('reconcile',request(bId))).instance;
  for(const [i,x] of [a,b].entries()){
   assert.equal(x.runtime.processId,before[i].pid);assert.equal(x.runtime.epoch,before[i].epoch);assert.deepEqual(x.runtime.nativeLaunch.identity,before[i].identity);assert.deepEqual(x.runtime.nativeLaunch.ports,before[i].ports);assert.notEqual(x.runtime.sessionId,before[i].session);assert.equal(terminal.session(before[i].session),null);assert.equal((await native.active.get(x.id).qmp.call('query-uuid')).UUID,x.runtime.epoch);
  }
  assert.equal(a.state,'RUNNING');assert.equal(b.state,'PAUSED');assert.equal((await native.active.get(bId).qmp.call('query-status')).running,false);
  assert.equal((await op('reconcile',reattachA)).idempotentReplay,true);const aText=await heartbeat(a);assert(!aText.includes('C239B'),'UNEXPECTED_GUEST_COLD_BOOT');
  b=(await op('resume',request(bId))).instance;assert.equal(b.state,'RUNNING');assert(!(await heartbeat(b)).includes('C239B'),'UNEXPECTED_PAUSED_GUEST_COLD_BOOT');
  const link=native.links(runId).find(x=>x.id===meta.linkId);assert.equal(link.ports.length,2);assert(link.ports.every(x=>x.attached));
  pass('ACTUAL_RUNNING_PAUSED_REATTACH',{actualGracefulProviderRestart:true,actualSecondProviderCrash:true,twoIndependentEngines:true,samePidBirthEpoch:true,pausedPreserved:true,actualSerialHeartbeatWithoutColdBoot:true,exactUdpEndpointRebind:true,oldChannelRetired:true,wrongEpochAndRunRejected:true,reconcileReplay:true});
  await op('stop',request(aId));assert.equal(native.instance(aId).state,'STOPPED');assert.equal(native.instance(bId).state,'RUNNING');const remaining=record(bId,native.active.get(bId));owned.push(remaining);await closeProvider(true);
  await killOwned(remaining);openProvider();const gone=(await op('reconcile',request(bId)));assert.equal(gone.instance.state,'STOPPED');assert.equal(gone.observed,'EXACT_QEMU_PROCESS_NO_LONGER_EXISTS');assert.equal(gone.applied,false);assert.equal(gone.guestFilesystemConsistency,'NOT_ESTABLISHED');assert.equal(native.active.size,0);assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(await sha(join(root,'boot.raw')),meta.donorHash);assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');
  pass('ACTUAL_ENGINE_EXIT_RECOVERY',{actualOwnedProcessExit:true,observedStopped:true,noAutomaticRelaunch:true,siblingStopIndependent:true,foreignKeys:true,donorUnchanged:true,seedUnchanged:true});
 }
 console.log('PASS_EVENT239_QEMU_RECOVERY_ALL');
}finally{clearTimeout(watchdog);if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGKILL');await done.catch(()=>{});}try{await closeProvider();}catch(e){console.error('FIXTURE_PROVIDER_CLEANUP',e.message);}for(const r of owned.reverse())try{await killOwned(r);}catch(e){console.error('FIXTURE_OWNED_PROCESS_CLEANUP',e.message);}await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:300});}
