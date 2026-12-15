import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
const linux=process.platform==='linux';
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const exec=promisify(execFile);
const cli=linux?'/usr/bin/docker':process.env.CEP_TEST_DOCKER_CLI;
const host=linux?'unix:///var/run/docker.sock':'npipe:////./pipe/dockerDesktopLinuxEngine';
if(!cli)throw Error('NATIVE_DOCKER_CLI_NOT_BOUND');
const docker=async(args)=> (await exec(cli,['--host',host,...args],{encoding:'utf8',timeout:30000,maxBuffer:2**22})).stdout.trim();
const inspect=async(id)=>JSON.parse(await docker(['inspect',id]))[0];
const rebind=(source,a,b)=>{assert.equal(source.split(a).length,2,'exact test locator anchor');return source.replace(a,b)};
const adapted=new Set();
if(linux){
 // Test-only transport seam; all on-disk product blobs remain exact. No
 // provider, relay, terminal protocol, command or SQLite logic is replaced.
 registerHooks({load(url,context,nextLoad){
   const result=nextLoad(url,context);let source=result.source?.toString();
   if(url.endsWith('/stack/local-runtime/terminal/docker-exec-transport.mjs')){
     const line=source.split('\n').find(x=>x.startsWith('const socketPath='));
     source=rebind(source,line,"const socketPath='/var/run/docker.sock';");
     adapted.add('unix-socket');
   }else if(url.endsWith('/stack/local-runtime/terminal/docker-terminal-target.mjs')){
     const line=source.split('\n').find(x=>x.startsWith('const pipe = '));
     source=rebind(source,line,"const pipe = 'unix:///var/run/docker.sock';");
     const start=source.indexOf('function executable() {'),end=source.indexOf('async function docker(',start);
     assert(start>=0&&end>start);
     source=source.slice(0,start)+"function executable(){return '/usr/bin/docker';}\n\n"+source.slice(end);
     adapted.add('unix-cli');
   }else return result;
   return {...result,source};
 }});
}
const {CepSqlitePersistenceProvider,canonicalJson}=await import('./stack/local-runtime/persistence/sqlite-persistence-provider.mjs');
const {NativeApplianceProvider}=await import('./stack/local-runtime/persistence/native-appliance-provider.mjs');
const {ConptyTerminalManager}=await import('./stack/local-runtime/terminal/conpty-terminal-manager.mjs');
const {dockerTapMac,dockerTapReceipt,legacyDockerTapReceipt}=await import('./stack/local-runtime/terminal/docker-terminal-target.mjs');
const {openDockerFabric}=await import('./stack/local-runtime/appliances/docker-fabric.mjs');
const script=readFileSync('./stack/local-runtime/appliances/docker-tap-relay.py','utf8');
const legacyScript=readFileSync('./fixtures/legacy-docker-tap-relay.py','utf8');
assert.equal(blob(Buffer.from(legacyScript)),'3c8f96afd66394a85ae4ac852926c0f10c2c17b1');
if(linux)assert.deepEqual([...adapted].sort(),['unix-cli','unix-socket']);
const root=await realpath(mkdtempSync(join(tmpdir(),'CEP_DOCKER_INTEGRATED_')));
const storage=join(root,'appliances'),dbPath=join(root,'cep.sqlite'),seed=resolve('../cep-light-prior/cep.sqlite');
mkdirSync(storage);assert.equal(blob(readFileSync(seed)),'95535136945c735593c446c2ec05d398018e3672');copyFileSync(seed,dbPath);process.env.CEP_SQLITE_PATH=dbPath;
const runId='run-'+randomUUID(),definitionId='definition-'+randomUUID();
const bindings=new Map();
let p,terminal,native,seq=0,legacyChild;const ids=[],containerIds=new Set();
const startProvider=()=>{
  p=new CepSqlitePersistenceProvider({databasePath:dbPath});
  terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
  native=new NativeApplianceProvider(p,terminal,{root:storage,assertRun:(binding,profileId)=>{assert.equal(binding.runId,runId);assert.equal(bindings.get(binding.deviceId),profileId)},readRun:()=>{throw Error('UNEXPECTED_AUTHORED_RUN_ROUTE')}});
};
const action=(kind,input)=>native.operation(kind,{...input,operationId:'docker-proof-'+(++seq)});
const current=id=>native.describe(native.instance(id));
const lifecycle=(kind,id,extra={})=>{const x=current(id);return action(kind,{instanceId:id,runId,expectedRevision:x.revision,epoch:x.runtime?.epoch,...extra})};
async function until(f,message,ms=20000){let last;const end=Date.now()+ms;while(Date.now()<end){try{const value=await f();if(value)return value}catch(e){last=e}await wait(150)}throw Error(message+':'+String(last||''))}
const tapMac=async id=>await docker(['exec',id,'cat','/sys/class/net/ceptap0/address']);
async function ping(a,b){return until(async()=>{try{const result=await docker(['exec',a,'ping','-c','2','-W','2',b]);return /(?:^|\s)0% packet loss/.test(result)}catch{return false}},'ACTUAL_PING_FAILED',25000)}
async function verifyLink(){const l=native.links(runId)[0];assert.equal(l.id,'proof-cable');assert.equal(l.ports.length,2);assert(l.ports.every(x=>x.attached));}
const watchdog=setTimeout(()=>{console.error('DOCKER_INTEGRATED_TIMEOUT');process.exit(124)},170000);
try{
 startProvider();
 const imageId=await docker(['image','inspect','python:3.12-alpine','--format','{{.Id}}']);
 const profile=(await action('docker-profile',{imageId,relayImageId:imageId})).profiles[0];assert.equal(profile.engine,'docker');
 for(let i=0;i<2;i++){
   const deviceId='node-'+i;bindings.set(deviceId,profile.id);
   const binding={surface:'labs',runId,deviceId,definitionId,definitionRevision:'1',runSlot:'proof'};
   const instance=(await action('create',{instances:[{profileId:profile.id,name:'Docker '+i,binding,networkAddress:'192.0.2.'+(10+i)+'/24'}]})).instances[0];
   ids.push(instance.id);
 }
 await action('connect',{linkId:'proof-cable',kind:'cable',runId,endpoints:ids.map(instanceId=>({instanceId,portId:'eth0'}))});
 for(const id of ids)await lifecycle('start',id);
 const before=ids.map(current);for(const x of before){assert.equal(x.state,'RUNNING');containerIds.add(x.runtime.container.containerId)}
 const [a,b]=before.map(x=>x.runtime.container.containerId);
 for(const x of before){
   const owner=x.runtime.container.containerId,relay=await inspect(x.runtime.relay.id);
   const mac=await tapMac(owner);
   assert.equal(mac,dockerTapMac(owner));assert.equal(x.runtime.relay.mac,mac);
   assert.equal(dockerTapReceipt(relay,{target:x.runtime.container,imageId,name:'cep-tap-'+x.id,script,address:JSON.parse(native.instance(x.id).binding_json).networkAddress,epoch:x.runtime.epoch,tokens:[x.runtime.relay.token],expectedId:x.runtime.relay.id}).id,x.runtime.relay.id);
   await docker(['exec',owner,'sh','-c','printf retained > /cep-persist']);
 }
 await verifyLink();await ping(a,'192.0.2.11');await ping(b,'192.0.2.10');
 console.log('ACTUAL_PROVIDER_DOCKER_START_LINK_PING_PASS',JSON.stringify({instances:ids,containerIds:[a,b],macs:before.map(x=>x.runtime.relay.mac)}));
 await native.shutdown({restart:true});await terminal.shutdown();p.close();p=null;
 for(const x of before){const owner=await inspect(x.runtime.container.containerId);assert(owner.State.Running);assert.equal(owner.State.StartedAt,x.runtime.container.startedAt);assert.equal(await docker(['ps','-aq','--filter','id='+x.runtime.relay.id]),'')}
 startProvider();
 assert(ids.map(current).every(x=>x.state==='UNRECONCILED'));
 // Actual engine witnesses with fixture-owned persisted intermediate state.
 {
   const x=current(ids[0]),row=native.instance(x.id),authored=JSON.parse(row.binding_json);
   const wrong=await openDockerFabric(x.runtime.container,{relayImageId:imageId},row,authored.networkAddress,{epoch:x.runtime.epoch,token:'f'.repeat(64)});
   try{
     await assert.rejects(lifecycle('reconcile',x.id),/CONTAINER_TAP_OWNERSHIP_CHANGED/);
     assert((await inspect(wrong.receipt.id)).State.Running,'foreign token must remain untouched');
     assert((await inspect(a)).State.Running);
   }finally{await wrong.stop();}
   const oldRuntime={...x.runtime};delete oldRuntime.relay;delete oldRuntime.relayToken;
   p.connection.prepare('UPDATE native_appliance_instances SET runtime_json=? WHERE id=?').run(canonicalJson(oldRuntime),x.id);
   legacyChild=spawn(cli,['--host',host,'run','--pull=never','--rm','-i','--name','cep-tap-'+x.id,'--network','container:'+a,
      '--user','0:0','--read-only','--cap-drop','ALL','--cap-add','NET_ADMIN','--device','/dev/net/tun:/dev/net/tun:rwm',
      '--security-opt','no-new-privileges','--label','com.cep.appliance.tap='+a,'--entrypoint','python3',imageId,'-u','-c',legacyScript,authored.networkAddress],
      {stdio:['pipe','pipe','pipe']});
   let output=Buffer.alloc(0),stderr='';
   legacyChild.stdout.on('data',buf=>{output=Buffer.concat([output,buf]);});legacyChild.stderr.on('data',buf=>{stderr+=buf.toString();});
   await until(()=>{if(legacyChild.exitCode!==null)throw Error('LEGACY_RELAY_EXIT:'+stderr);return output.length>=8},'LEGACY_RELAY_HANDSHAKE');
   assert.equal(output.subarray(0,8).toString(),'CEPTAP1\n');
   const actual=await inspect('cep-tap-'+x.id),expected={target:x.runtime.container,imageId,name:'cep-tap-'+x.id,address:authored.networkAddress};
   assert.equal(legacyDockerTapReceipt(actual,expected).id,actual.Id);
   const wrongScript=structuredClone(actual);wrongScript.Config.Cmd[2]+='\n# changed';
   assert.throws(()=>legacyDockerTapReceipt(wrongScript,expected),/CONTAINER_TAP_OWNERSHIP_CHANGED/);
   const wrongEpoch=structuredClone(actual);wrongEpoch.Config.Labels['com.cep.appliance.tap-epoch']=x.runtime.epoch;
   assert.throws(()=>legacyDockerTapReceipt(wrongEpoch,expected),/CONTAINER_TAP_OWNERSHIP_CHANGED/);
   console.log('ACTUAL_LEGACY_RELAY_AND_FOREIGN_TOKEN_NEGATIVE',actual.Id);
 }
 {
   const x=current(ids[1]),row=native.instance(x.id),authored=JSON.parse(row.binding_json),op='interrupted-'+x.id;
   const token=sha(canonicalJson([x.runtime.epoch,op,'relay-reattach']));
   const orphan=await openDockerFabric(x.runtime.container,{relayImageId:imageId},row,authored.networkAddress,{epoch:x.runtime.epoch,token});
   const input={instanceId:x.id,runId,expectedRevision:x.revision,epoch:x.runtime.epoch,operationId:op};
   p.connection.prepare("INSERT INTO native_appliance_operations(id,request_digest,kind,state,result_json,changed_at) VALUES(?,?,'reconcile','PENDING',?,?)")
    .run(op,sha(canonicalJson(['reconcile',input])),canonicalJson({relayRecovery:{instanceId:x.id,epoch:x.runtime.epoch,token}}),new Date().toISOString());
   assert((await inspect(orphan.receipt.id)).State.Running);
   console.log('ACTUAL_INTERRUPTED_RELAY_JOURNAL_FIXTURE',orphan.receipt.id);
 }
 for(const id of ids){
   const x=current(id),input={instanceId:id,runId,expectedRevision:x.revision,epoch:x.runtime.epoch,operationId:'restart-'+id};
   const receipt=await native.operation('reconcile',input);
   const replay=await native.operation('reconcile',input);assert(replay.idempotentReplay);assert.deepEqual(replay.instance,receipt.instance);
 }
 const after=ids.map(current);
 assert(legacyChild);await until(()=>legacyChild.exitCode!==null||legacyChild.signalCode!==null,'LEGACY_RELAY_NOT_RETIRED');
 for(let i=0;i<ids.length;i++){
   const old=before[i],next=after[i],owner=next.runtime.container;
   assert.equal(next.state,'RUNNING');assert.equal(owner.containerId,old.runtime.container.containerId);
   assert.equal(owner.startedAt,old.runtime.container.startedAt);assert.equal(next.runtime.epoch,old.runtime.epoch);
   assert.notEqual(next.runtime.sessionId,old.runtime.sessionId);assert.notEqual(next.runtime.relay.id,old.runtime.relay.id);
   assert.equal(next.runtime.relay.mac,old.runtime.relay.mac);assert.equal(await tapMac(owner.containerId),old.runtime.relay.mac);
   assert.equal(await docker(['exec',owner.containerId,'cat','/cep-persist']),'retained');
 }
 await verifyLink();await ping(a,'192.0.2.11');await ping(b,'192.0.2.10');
 // Lose only the actual relay while CEP is still running. It must become
 // reconcilable; the main container, persisted link, and MAC must survive.
 await docker(['stop','-t','1',after[0].runtime.relay.id]);
 await until(()=>current(ids[0]).state==='UNRECONCILED','RELAY_EXIT_NOT_PROJECTED');
 assert(!native.links(runId)[0].ports.find(x=>x.id===ids[0]+'/eth0').attached);
 await lifecycle('reconcile',ids[0]);
 const restored=current(ids[0]);assert.equal(restored.runtime.container.containerId,a);assert.equal(restored.runtime.container.startedAt,before[0].runtime.container.startedAt);assert.equal(restored.runtime.relay.mac,before[0].runtime.relay.mac);
 assert.notEqual(restored.runtime.relay.id,after[0].runtime.relay.id);await verifyLink();await ping(a,'192.0.2.11');await ping(b,'192.0.2.10');
 // Actual provider readback of durable identity and immutable link revision.
 assert.equal(p.connection.prepare('SELECT count(*) n FROM native_appliance_instances').get().n,2);
 assert.equal(p.connection.prepare('SELECT count(*) n FROM native_appliance_links').get().n,1);
 assert.equal(p.connection.prepare('SELECT count(*) n FROM native_appliance_link_ports').get().n,2);
 assert.deepEqual(p.connection.prepare('PRAGMA foreign_key_check').all(),[]);
 await lifecycle('stop',ids[0]);await lifecycle('stop',ids[1]);
 assert(ids.map(current).every(x=>x.state==='STOPPED'));
 for(const id of containerIds)assert(!(await inspect(id)).State.Running);
 assert.equal(blob(readFileSync(seed)),'95535136945c735593c446c2ec05d398018e3672');
 console.log('PASS_DOCKER_INTEGRATED_OFFICIAL_PROVIDER',JSON.stringify({source:JSON.parse(readFileSync('source-manifest.json','utf8')).commit,route:linux?'REAL_LINUX_DOCKER_WITH_TWO_TEST_ONLY_HOST_LOCATORS':'NATIVE_WINDOWS_DOCKER_DESKTOP',actualProvider:true,actualSqlite:true,actualExecTransport:true,actualEthernetLink:true,threeNetworkEpochs:true,bidirectionalPing:true,stableMac:true,mainContainerRetained:true,mainFilesystemRetained:true,restartReconcile:true,replay:true,liveRelayLossReconcile:true,legacyRelayMigrated:true,interruptedTokenRecovered:true,foreignTokenRejectedAndRetained:true,explicitStop:true,scope:'synthetic authored binding; no UI or Owner original DB'}));
}finally{
 clearTimeout(watchdog);
 if(legacyChild&&!legacyChild.killed&&legacyChild.exitCode===null)legacyChild.stdin.end();
 if(p){await native.shutdown().catch(e=>console.error('NATIVE_SHUTDOWN',e.message));await terminal.shutdown().catch(e=>console.error('TERMINAL_SHUTDOWN',e.message));p.close();}
 for(const id of ids)for(const name of ['cep-tap-'+id,'cep-device-'+id])await docker(['rm','-f',name]).catch(()=>{});
 rmSync(root,{recursive:true,force:true,maxRetries:3});
}
