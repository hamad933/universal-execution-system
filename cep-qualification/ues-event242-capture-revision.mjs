import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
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
const runId='RUN-event242-capture-revision',definitionId='LAB-event242-capture-revision';
const nodes=['guest-a','guest-b','guest-isolated'],ips=['192.0.2.10','192.0.2.11','192.0.2.12'];
const binding=deviceId=>({surface:'labs',runSlot:'current',runId,definitionId,definitionRevision:'1',environmentDigest:'sha256:'+'f'.repeat(64),deviceId});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const pass=(name,facts)=>console.log('PASS_EVENT242_'+name,JSON.stringify({source,platform:process.platform,...facts}));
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

const baseline=process.argv.includes('baseline');
const captureFiles=async()=>readdir(join(root,'managed','captures')).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
async function captureRace(linkId,mutate){
 const old=native.links(runId).find(x=>x.id===linkId);assert(old);
 let entered,release;const waiting=new Promise(r=>{entered=r}),gate=new Promise(r=>{release=r});
 const storage=native.storage;
 native.storage=async function(...args){entered();await gate;return storage.apply(this,args);};
 const operationId=randomUUID();
 const input={operationId,linkId,runId,expectedRevision:old.revision,maxBytes:1024*1024};
 const result=Promise.resolve(op('capture-start',input)).then(value=>({value}),error=>({error}));
 try{
   await Promise.race([waiting,new Promise((_,reject)=>setTimeout(()=>reject(Error('CAPTURE_STORAGE_GATE_NOT_REACHED')),5000).unref())]);
   await mutate(old);
 }finally{release();native.storage=storage;}
 const outcome=await result;
 return {old,input,...outcome};
}
const revise=async(linkId,old,indices,portId)=>op('connect',{linkId,runId,kind:'cable',expectedRevision:old.revision,endpoints:indices.map(i=>({instanceId:instances[i].id,portId}))});
async function stoppedCapture(linkId){
 const link=native.links(runId).find(x=>x.id===linkId);const operationId=randomUUID();
 const receipt=(await op('capture-stop',{operationId,runId,linkId,expectedRevision:link.revision})).capture;
 assert(receipt.packets>0);assert.equal(receipt.error,null);assert.equal(receipt.dropped,0);
 const bytes=await readFile(receipt.path);assert.equal(bytes.length,receipt.bytes);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt.digest);
 assert.equal((await native.verifiedCapture(operationId,runId)).digest,receipt.digest);
 await assert.rejects(native.verifiedCapture(operationId,'wrong-run'),/APPLIANCE_CAPTURE_NOT_FOUND/);
 assert.equal(receipt.linkRevision,link.revision);
 const count=native.captures(runId,{all:true}).find(x=>x.id===operationId);
 assert.equal(count.state,'COMPLETE');assert.equal(count.digest,receipt.digest);
 return receipt;
}
const linkId='actual-capture-cable';let instances=[];
assert(existsSync(process.env.CEP_QEMU_SYSTEM));assert(existsSync(process.env.CEP_QEMU_IMG));
const fixtureHash=(await readFile(fixture+'.sha256','utf8')).trim().split(/\s+/)[0];assert.equal(await hash(fixture),fixtureHash);
root=await realpath(await mkdtemp(join(tmpdir(),'CEP242_CAPTURE_REVISION_')));
const watchdog=setTimeout(()=>{console.error('CAPTURE_REVISION_PROOF_TIMEOUT');process.exit(124)},420000);
try{
 assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');await copyFile(seed,join(root,'cep.sqlite'));await mkdir(join(root,'managed'));openProvider();
 const donor=join(root,'network.iso');await copyFile(fixture,donor);const donorHash=await hash(donor);
 profileId=(await op('import',{path:donor,managed:true,options:{cpus:1,memMiB:512,nicCount:1,nic:'virtio-net-pci',firmware:'bios'}})).profiles[0].id;
 const portId=native.profile(profileId).specification.ports[0].id;
 instances=(await op('create',{instances:nodes.map(deviceId=>({name:deviceId,profileId,binding:binding(deviceId)}))})).instances;
 await op('connect',{linkId,kind:'cable',runId,endpoints:instances.slice(0,2).map(x=>({instanceId:x.id,portId}))});
 const launched=[];for(const x of instances)launched.push((await op('start',request(x.id))).instance);instances=launched;
 const boots=await Promise.all(instances.map(ready));assert.equal(new Set(boots).size,3);
 for(let i=0;i<instances.length;i++){const r=await cmd(instances[i],'addr',ips[i]+'/24');assert.equal(r.code,0,r.text);}
 await ping(instances[0],ips[1],true);
 const first=await captureRace(linkId,old=>revise(linkId,old,[0,2],portId));
 const updated=native.links(runId).find(x=>x.id===linkId);assert.equal(updated.revision,first.old.revision+1);
 await ping(instances[0],ips[2],true);await ping(instances[0],ips[1],false);
 if(baseline){
   assert(first.value?.capture,'old revision capture incorrectly admitted');
   assert.equal(first.error,undefined);assert(updated.revision!==first.input.expectedRevision);
   const receipt=await stoppedCapture(linkId);
   assert.equal(receipt.linkRevision,updated.revision);
   pass('CAPTURE_BASELINE_FALSIFIER',{actualThreeQemuGuests:true,staleRevisionAdmitted:true,oldRevision:first.old.revision,newRevision:updated.revision,actualNewLinkIcmpCaptured:true,actualPcapPackets:receipt.packets,actualSqliteReceipt:true});
 }else{
   assert.match(first.error?.message||'',/APPLIANCE_CAPTURE_LINK_CHANGED|APPLIANCE_LINK_REVISION_CONFLICT/);
   assert.equal(native.links(runId).find(x=>x.id===linkId).capture,null);
   assert.deepEqual(await captureFiles(),[]);
   await assert.rejects(async()=>op('capture-start',first.input),/APPLIANCE_CAPTURE_LINK_CHANGED|APPLIANCE_LINK_REVISION_CONFLICT/);
   // New explicit capture is bound to the new link, and real guest traffic is
   // captured and sealed via the official SQLite operation receipt.
   await op('capture-start',{linkId,runId,expectedRevision:updated.revision,maxBytes:1024*1024});
   await ping(instances[0],ips[2],true);await ping(instances[2],ips[0],true);
   const sealed=await stoppedCapture(linkId);
   assert.equal((await captureFiles()).length,1);
   // ABA: delete/recreate the same semantic ID with revision 1, then replace
   // it again while capture admission is awaiting actual storage.
   await op('disconnect',{linkId,runId,expectedRevision:updated.revision});
   const connect=()=>op('connect',{linkId,runId,kind:'cable',endpoints:[0,2].map(i=>({instanceId:instances[i].id,portId}))});
   await connect();
   const aba=await captureRace(linkId,async old=>{await op('disconnect',{linkId,runId,expectedRevision:old.revision});await connect();});
   assert.equal(native.links(runId).find(x=>x.id===linkId).revision,aba.old.revision);
   assert.match(aba.error?.message||'',/APPLIANCE_CAPTURE_LINK_CHANGED|APPLIANCE_LINK_REVISION_CONFLICT/);
   assert.equal(native.links(runId).find(x=>x.id===linkId).capture,null);
   assert.deepEqual(await captureFiles(),[sealed.path.split(/[\\/]/).at(-1)]);
   // Existing active-capture link revision lock remains intact.
   const current=native.links(runId).find(x=>x.id===linkId);
   await op('capture-start',{linkId,runId,expectedRevision:current.revision,maxBytes:1024*1024});
   await assert.rejects(revise(linkId,current,[0,1],portId),/APPLIANCE_LINK_REVISION_OR_CAPTURE_CONFLICT/);
   await op('capture-cancel',{linkId,runId,expectedRevision:current.revision});
   assert.equal((await captureFiles()).length,1);
   pass('CAPTURE_EXACT_REVISION',{actualThreeQemuGuests:true,staleRevisionRejected:true,abaSameRevisionRejected:true,noOrphanCapture:true,correctNewLinkCapture:true,actualPcapPackets:sealed.packets,actualDigestAndSqliteReceipt:true,activeCapturePreventsMutation:true,cancelRemovesOnlyOwnedCapture:true});
 }
 assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(await hash(donor),donorHash);assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');
 for(const x of instances)await op('stop',request(x.id));
 await closeProvider();console.log('PASS_EVENT242_CAPTURE_REVISION_ALL');
}finally{clearTimeout(watchdog);try{await closeProvider()}finally{await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:300});}}
