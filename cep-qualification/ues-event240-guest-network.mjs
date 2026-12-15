import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {existsSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {NativeApplianceProvider} from './stack/local-runtime/persistence/native-appliance-provider.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
import {observeQemuLaunch} from './stack/local-runtime/appliances/qemu-process-custody.mjs';

const manifest=JSON.parse(await readFile('source-manifest.json','utf8'));
const source=manifest.commit,seed=resolve('../cep-light-prior/cep.sqlite');
const fixture=resolve('cep-network-fixture.iso');
const runId='RUN-event240-real-guest-network',definitionId='LAB-event240-real-guest-network';
const nodes=['guest-a','guest-b','guest-isolated'],ips=['192.0.2.10','192.0.2.11','192.0.2.12'];
const binding=deviceId=>({surface:'labs',runSlot:'current',runId,definitionId,definitionRevision:'1',environmentDigest:'sha256:'+'f'.repeat(64),deviceId});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const pass=(name,facts)=>console.log('PASS_EVENT240_'+name,JSON.stringify({source,platform:process.platform,...facts}));
const hash=async (path,algorithm='sha256')=>createHash(algorithm).update(await readFile(path)).digest('hex');
const blob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');};
const until=async(check,ms,code)=>{const end=Date.now()+ms;let last;while(Date.now()<end){try{const r=await check();if(r)return r;}catch(e){last=e;}await wait(100);}throw Error(code+':'+String(last||''));};
let root,db,terminal,native,profileId,meta;
function openProvider(){
 const databasePath=join(root,'cep.sqlite'),storage=join(root,'managed');
 process.env.CEP_SQLITE_PATH=databasePath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;process.env.CEP_APPLIANCE_STORAGE_ROOT=storage;
 db=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
 native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:(b,p)=>{assert(nodes.includes(b.deviceId));assert.deepEqual(b,binding(b.deviceId));assert.equal(p,profileId);},readRun:()=>{throw Error('UNEXPECTED_FULL_RUN_ROUTE');}});
}
async function closeProvider(){if(native)await native.shutdown();if(terminal)await terminal.shutdown();if(db)db.close();native=terminal=db=null;}
const op=(kind,input)=>native.operation(kind,{...input,operationId:input.operationId||randomUUID()});
const request=(id,extra={})=>{const row=native.instance(id),runtime=JSON.parse(row.runtime_json||'null');return {instanceId:id,expectedRevision:row.revision,runId,epoch:runtime?.epoch,...extra};};
async function outputUntil(sessionId,initialCursor,check,timeout,code){
 let cursor=initialCursor,text='';return until(()=>{const r=terminal.output(sessionId,cursor);cursor=r.nextCursor;text+=Buffer.from(r.dataBase64,'base64').toString('utf8');const result=check(text);return result?{result,text,cursor}:false;},timeout,code);
}
async function ready(x){const got=await outputUntil(x.runtime.sessionId,0,text=>/CEP_NET_BOOT ([a-f0-9-]{36})/.exec(text),90000,'GUEST_NIC_BOOT_MISSING');return got.result[1];}
async function cmd(x,verb,target='',timeout=18000){
 const session=x.runtime.sessionId,token=randomUUID().replaceAll('-','');
 const cursor=terminal.output(session,Number.MAX_SAFE_INTEGER).totalCursor;
 await terminal.write(session,Buffer.from(`${token} ${verb}${target?' '+target:''}\n`),{operationId:randomUUID()});
 const r=await outputUntil(session,cursor,text=>new RegExp(`CEP_NET_END ${token} (\\d+)`).exec(text),timeout,'GUEST_COMMAND_TIMEOUT_'+verb);
 assert(r.text.includes(`CEP_NET_BEGIN ${token}`),r.text);return {code:Number(r.result[1]),text:r.text};
}
async function status(x,ip){const r=await cmd(x,'status');assert.equal(r.code,0,r.text);assert(r.text.includes(ip+'/24'),r.text);const boot=/BOOT_ID ([a-f0-9-]{36})/.exec(r.text),mac=/MAC ([a-f0-9:]{17})/.exec(r.text);assert(boot&&mac,r.text);return {boot:boot[1],mac:mac[1]};}
async function ping(x,target,expected){const r=await cmd(x,'ping',target);if(expected){assert.equal(r.code,0,r.text);assert.match(r.text,/2 packets transmitted, 2 packets received|2 packets transmitted, 2 received/);assert.match(r.text,/(^|\s)0% packet loss/);}else{assert.notEqual(r.code,0,r.text);assert.match(r.text,/100% packet loss/);}return r;}
async function traffic(instances){const [a,b,c]=instances;await ping(a,ips[1],true);await ping(b,ips[0],true);await ping(a,ips[2],false);await ping(c,ips[0],false);}
function rec(x){const live=native.active.get(x.id);return {id:x.id,pid:x.runtime.processId,epoch:x.runtime.epoch,sessionId:x.runtime.sessionId,launch:live.nativeLaunch};}
async function worker(path){
 root=path;try{
  assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');await copyFile(seed,join(root,'cep.sqlite'));await mkdir(join(root,'managed'));openProvider();
  const donor=join(root,'network.iso');await copyFile(fixture,donor);const donorHash=await hash(donor);
  profileId=(await op('import',{path:donor,managed:true,options:{cpus:1,memMiB:512,nicCount:1,nic:'virtio-net-pci',firmware:'bios'}})).profiles[0].id;
  const portId=native.profile(profileId).specification.ports[0].id;
  let instances=(await op('create',{instances:nodes.map(deviceId=>({name:deviceId,profileId,binding:binding(deviceId)}))})).instances;
  const ids=instances.map(x=>x.id),linkId='actual-guest-packet-cable';await op('connect',{linkId,kind:'cable',runId,endpoints:ids.slice(0,2).map(instanceId=>({instanceId,portId}))});
  const launched=[];for(const x of instances)launched.push((await op('start',request(x.id))).instance);instances=launched;
  const boot=await Promise.all(instances.map(ready));assert.equal(new Set(boot).size,3);
  for(let i=0;i<instances.length;i++){const r=await cmd(instances[i],'addr',ips[i]+'/24');assert.equal(r.code,0,r.text);}
  const facts=await Promise.all(instances.map((x,i)=>status(x,ips[i])));assert.deepEqual(facts.map(x=>x.boot),boot);assert.equal(new Set(facts.map(x=>x.mac)).size,3);
  await traffic(instances);assert(native.links(runId).find(x=>x.id===linkId).ports.every(p=>p.attached&&p.received>0&&p.sent>0));
  meta={profileId,ids,linkId,donorHash,facts,records:instances.map(rec),providerPid:process.pid};
  writeFileSync(join(root,'crash-witness.json'),JSON.stringify(meta),{flag:'wx',flush:true});
  // Parent kills this precise fixture provider. Running QEMU guests must not be stopped or booted again.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,180000);throw Error('EXPECTED_PROVIDER_CRASH_NOT_DELIVERED');
 }finally{await closeProvider();}
}
if(process.argv[2]==='worker'){await worker(process.argv[3]);process.exit(91);}
assert(existsSync(process.env.CEP_QEMU_SYSTEM));assert(existsSync(process.env.CEP_QEMU_IMG));
const fixtureHash=(await readFile(fixture+'.sha256','utf8')).trim().split(/\s+/)[0];assert.equal(await hash(fixture),fixtureHash);
root=await realpath(await mkdtemp(join(tmpdir(),'CEP240_ACTUAL_GUEST_NETWORK_')));
let child,owned=[];
async function cleanOwned(record){const p=await observeQemuLaunch(record.launch,record.launch.identity);if(!p)return;assert.equal(p.pid,record.pid);process.kill(p.pid,'SIGKILL');await until(async()=>!await observeQemuLaunch(record.launch,record.launch.identity),15000,'OWNED_QEMU_NOT_STOPPED');}
const watchdog=setTimeout(()=>{console.error('ACTUAL_GUEST_NETWORK_PROOF_TIMEOUT');if(child)child.kill('SIGKILL');process.exit(124)},540000);
try{
 let logs='';child=spawn(process.execPath,[resolve('ues-event240-guest-network.mjs'),'worker',root],{windowsHide:true,stdio:['ignore','pipe','pipe']});for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{logs=(logs+b).slice(-32000)});const exit=once(child,'exit');
 const deadline=Date.now()+330000;while(Date.now()<deadline){if(child.exitCode!==null||child.signalCode!==null)throw Error('GUEST_WORKER_EXIT:'+child.exitCode+':'+child.signalCode+':'+logs);try{meta=JSON.parse(await readFile(join(root,'crash-witness.json'),'utf8'));break}catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;}await wait(100)}
 if(!meta)throw Error('GUEST_TRAFFIC_BEFORE_CRASH_UNPROVED:'+logs);assert.equal(meta.providerPid,child.pid);owned=meta.records;
 for(const r of owned)assert(await observeQemuLaunch(r.launch,r.launch.identity));
 pass('ACTUAL_GUEST_TRAFFIC_BEFORE_CRASH',{actualThreeLinuxGuests:true,bidirectionalIcmp:true,isolatedGuestUnreachable:true,distinctBootsAndMacs:true,fixtureHash});
 assert(child.kill('SIGKILL'));const [code,signal]=await exit;assert(code!==0||signal);child=null;
 profileId=meta.profileId;openProvider();const instances=[];
 for(const [i,id] of meta.ids.entries()){
  const old=meta.records[i];const recovered=(await op('reconcile',request(id))).instance;
  assert.equal(recovered.state,'RUNNING');assert.equal(recovered.runtime.processId,old.pid);assert.equal(recovered.runtime.epoch,old.epoch);assert.deepEqual(recovered.runtime.nativeLaunch.identity,old.launch.identity);assert.deepEqual(recovered.runtime.nativeLaunch.ports,old.launch.ports);assert.notEqual(recovered.runtime.sessionId,old.sessionId);assert.equal(terminal.session(old.sessionId),null);
  assert.deepEqual(await status(recovered,ips[i]),meta.facts[i]);instances.push(recovered);
 }
 await traffic(instances);const link=native.links(runId).find(x=>x.id===meta.linkId);assert.equal(link.ports.length,2);assert(link.ports.every(x=>x.attached&&x.received>0&&x.sent>0));
 assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(await hash(join(root,'network.iso')),meta.donorHash);assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');
 pass('ACTUAL_GUEST_TRAFFIC_AFTER_PROVIDER_CRASH',{actualProviderKilled:true,sameThreeProcessBirthsAndEpochs:true,sameGuestBootIdsMacsAndAddresses:true,newExactSerialSessions:true,actualBidirectionalIcmp:true,actualIsolatedGuestUnreachable:true,actualRecoveredFabricPacketCounters:true,foreignKeys:true,donorUnchanged:true,seedUnchanged:true});
 for(const id of meta.ids){await op('stop',request(id));assert.equal(native.instance(id).state,'STOPPED');}
 await closeProvider();console.log('PASS_EVENT240_ACTUAL_GUEST_NETWORK_ALL');
}finally{clearTimeout(watchdog);if(child&&child.exitCode===null&&child.signalCode===null){const e=once(child,'exit');child.kill('SIGKILL');await e.catch(()=>{})}try{await closeProvider()}catch(e){console.error('FIXTURE_PROVIDER_CLOSE',e.message)}for(const r of owned.reverse())try{await cleanOwned(r)}catch(e){console.error('FIXTURE_CLEAN_OWNED',e.message)}await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:300});}
