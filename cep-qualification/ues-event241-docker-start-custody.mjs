import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {copyFile,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
const source=JSON.parse(await readFile('source-manifest.json','utf8')).commit;
const linux=process.platform==='linux',wait=ms=>new Promise(r=>setTimeout(r,ms)),exec=promisify(execFile);
const cli=linux?'/usr/bin/docker':process.env.CEP_TEST_DOCKER_CLI;
const host=linux?'unix:///var/run/docker.sock':'npipe:////./pipe/dockerDesktopLinuxEngine';
if(!cli)throw Error('NATIVE_DOCKER_CLI_NOT_BOUND');
const docker=async args=>(await exec(cli,['--host',host,...args],{encoding:'utf8',timeout:30000,maxBuffer:2**22})).stdout.trim();
const inspect=async id=>JSON.parse(await docker(['inspect',id]))[0];
const rebind=(source,a,b)=>{assert.equal(source.split(a).length,2,'exact test locator anchor');return source.replace(a,b)};
const adapted=new Set();
if(linux)registerHooks({load(url,context,nextLoad){const result=nextLoad(url,context);let s=result.source?.toString();
 if(url.endsWith('/stack/local-runtime/terminal/docker-exec-transport.mjs')){const line=s.split('\n').find(x=>x.startsWith('const socketPath='));s=rebind(s,line,"const socketPath='/var/run/docker.sock';");adapted.add('unix-socket');}
 else if(url.endsWith('/stack/local-runtime/terminal/docker-terminal-target.mjs')){const line=s.split('\n').find(x=>x.startsWith('const pipe = '));s=rebind(s,line,"const pipe = 'unix:///var/run/docker.sock';");const a=s.indexOf('function executable() {'),b=s.indexOf('async function docker(',a);assert(a>=0&&b>a);s=s.slice(0,a)+"function executable(){return '/usr/bin/docker';}\n\n"+s.slice(b);adapted.add('unix-cli');}else return result;return {...result,source:s};}});
const {CepSqlitePersistenceProvider}=await import('./stack/local-runtime/persistence/sqlite-persistence-provider.mjs');
const {NativeApplianceProvider}=await import('./stack/local-runtime/persistence/native-appliance-provider.mjs');
const {ConptyTerminalManager}=await import('./stack/local-runtime/terminal/conpty-terminal-manager.mjs');
const {dockerTapMac}=await import('./stack/local-runtime/terminal/docker-terminal-target.mjs');
if(linux)assert.deepEqual([...adapted].sort(),['unix-cli','unix-socket']);
const pass=(name,facts)=>console.log('PASS_EVENT241_'+name,JSON.stringify({source,route:linux?'REAL_LINUX_DOCKER_WITH_TWO_TEST_ONLY_HOST_LOCATORS':'NATIVE_WINDOWS_DOCKER_DESKTOP',...facts}));
const seed=resolve('../cep-light-prior/cep.sqlite');
const blob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');};
const until=async(f,message,ms=30000)=>{let last;const end=Date.now()+ms;while(Date.now()<end){try{const r=await f();if(r)return r}catch(e){last=e}await wait(150)}throw Error(message+':'+String(last||''));};
let root,p,terminal,native,meta;
function openProvider(){const databasePath=join(root,'cep.sqlite'),storage=join(root,'appliances');process.env.CEP_SQLITE_PATH=databasePath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;process.env.CEP_APPLIANCE_STORAGE_ROOT=storage;
 p=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});native=new NativeApplianceProvider(p,terminal,{root:storage,assertRun:(b,profileId)=>{assert.equal(b.runId,meta.runId);assert.equal(profileId,meta.profileId);assert(meta.nodes.includes(b.deviceId));},readRun:()=>{throw Error('UNEXPECTED_FULL_RUN_ROUTE')}});}
async function closeProvider(restart=false){if(native)await native.shutdown({restart});if(terminal)await terminal.shutdown();if(p)p.close();native=terminal=p=null;}
const action=(kind,input)=>native.operation(kind,{...input,operationId:input.operationId||randomUUID()});
const row=id=>native.instance(id);
const request=(id,extra={})=>({instanceId:id,runId:meta.runId,expectedRevision:row(id).revision,epoch:JSON.parse(row(id).runtime_json||'null')?.epoch,...extra});
const lifecycle=(kind,id,extra={})=>action(kind,request(id,extra));
async function ping(a,b){return until(async()=>{try{return /(?:^|\s)0% packet loss/.test(await docker(['exec',a,'ping','-c','2','-W','2',b]))}catch{return false}},'ACTUAL_TAP_PING_FAILED',30000);}
async function verifyPair(xs){assert(xs.every(x=>x.state==='RUNNING'&&x.runtime.relay));const [a,b]=xs.map(x=>x.runtime.container.containerId);await ping(a,'192.0.2.11');await ping(b,'192.0.2.10');const link=native.links(meta.runId).find(x=>x.id===meta.linkId);assert(link.ports.every(x=>x.attached&&x.received>0&&x.sent>0));for(const x of xs){const owner=await inspect(x.runtime.container.containerId);assert(owner.State.Running);assert.equal(owner.State.StartedAt,x.runtime.container.startedAt);assert.equal(await docker(['exec',owner.Id,'cat','/sys/class/net/ceptap0/address']),dockerTapMac(owner.Id));assert.equal(x.runtime.relay.mac,dockerTapMac(owner.Id));}return [a,b];}
function halt(label,value){writeFileSync(join(root,label+'.json'),JSON.stringify({...value,providerPid:process.pid}),{flag:'wx',flush:true});Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,150000);throw Error('FIXTURE_CRASH_NOT_DELIVERED');}
async function worker(mode,dir){root=dir;meta=JSON.parse(await readFile(join(root,'meta.json'),'utf8'));openProvider();try{
 if(mode==='before-receipt'){const update=native.update.bind(native);native.update=(r,state,runtime)=>{if(r.id===meta.ids[0]&&state==='STARTING'&&runtime?.container?.containerId)halt(mode,{container:runtime.container,epoch:runtime.epoch});return update(r,state,runtime)};await action('start',meta.start);throw Error('EXPECTED_PROVISION_RECEIPT_SEAM_NOT_REACHED');}
 if(mode==='after-tap'){const xs=[];for(const id of meta.ids)xs.push((await lifecycle('reconcile',id)).instance);const cs=await verifyPair(xs);for(const id of cs)assert.equal(await docker(['exec',id,'cat','/cep-proof-retained']),'event241');halt(mode,{records:xs.map(x=>({id:x.id,runtime:x.runtime}))});}
 throw Error('UNKNOWN_WORKER_MODE');
 }finally{await closeProvider();}}
if(process.argv[2]==='worker'){await worker(process.argv[3],process.argv[4]);process.exit(91);}
const baseline=process.argv.includes('baseline');root=await realpath(await mkdtemp(join(tmpdir(),'CEP241_DOCKER_CUSTODY_')));const known=new Map();let child;
const watchdog=setTimeout(()=>{console.error('DOCKER_CUSTODY_PROOF_TIMEOUT');if(child)child.kill('SIGKILL');process.exit(124)},420000);
async function crashWorker(mode){let logs='';child=spawn(process.execPath,[resolve('ues-event241-docker-start-custody.mjs'),'worker',mode,root],{windowsHide:true,stdio:['ignore','pipe','pipe']});for(const s of [child.stdout,child.stderr])s.on('data',b=>{logs=(logs+b).slice(-32000)});const exit=once(child,'exit');const witness=await until(async()=>{if(child.exitCode!==null||child.signalCode!==null)throw Error('WORKER_EXIT:'+child.exitCode+':'+child.signalCode+':'+logs);return JSON.parse(await readFile(join(root,mode+'.json'),'utf8'));},'ACTUAL_CRASH_SEAM_MISSING',90000);assert.equal(witness.providerPid,child.pid);if(witness.container)known.set(meta.ids[0],witness.container.containerId);if(witness.records)for(const x of witness.records)known.set(x.id,x.runtime.container.containerId);assert(child.kill('SIGKILL'));const [code,signal]=await exit;assert(code!==0||signal);child=null;return witness;}
try{
 assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');await copyFile(seed,join(root,'cep.sqlite'));await mkdir(join(root,'appliances'));meta={runId:'run-'+randomUUID(),definitionId:'definition-'+randomUUID(),nodes:['node-a','node-b'],ids:[],linkId:'actual-docker-wire'};openProvider();
 const imageId=await docker(['image','inspect','python:3.12-alpine','--format','{{.Id}}']);meta.imageId=imageId;meta.profileId=(await action('docker-profile',{imageId,relayImageId:imageId})).profiles[0].id;
 for(const [i,deviceId] of meta.nodes.entries()){const binding={surface:'labs',runId:meta.runId,deviceId,definitionId:meta.definitionId,definitionRevision:'1',runSlot:'proof'};meta.ids.push((await action('create',{instances:[{profileId:meta.profileId,name:'Docker '+i,binding,networkAddress:'192.0.2.'+(10+i)+'/24'}]})).instances[0].id)}
 await action('connect',{linkId:meta.linkId,kind:'cable',runId:meta.runId,endpoints:meta.ids.map(instanceId=>({instanceId,portId:'eth0'}))});meta.start=request(meta.ids[0],{operationId:'event241-exact-start'});await writeFile(join(root,'meta.json'),JSON.stringify(meta));await closeProvider();
 const first=await crashWorker('before-receipt');const cid=first.container.containerId,observed=await inspect(cid);assert(observed.State.Running);assert.equal(observed.State.StartedAt,first.container.startedAt);assert.equal(observed.Name,'/cep-device-'+meta.ids[0]);openProvider();
 const aId=meta.ids[0],bId=meta.ids[1],prior=row(aId),runtime=JSON.parse(prior.runtime_json);assert.equal(prior.state,'STARTING');assert.equal(runtime.epoch,first.epoch);assert.equal(runtime.container,undefined);
 if(baseline){assert.equal(runtime.engine,undefined);await assert.rejects(async()=>action('start',meta.start),/APPLIANCE_OPERATION_RECONCILIATION_REQUIRED/);await assert.rejects(async()=>lifecycle('reconcile',aId),/APPLIANCE_RECOVERY_PROCESS_IDENTITY_UNAVAILABLE/);assert((await inspect(cid)).State.Running);pass('DOCKER_BASELINE_FALSIFIER',{actualProviderKilled:true,actualRunningContainer:true,sqliteStarting:true,containerReceiptMissing:true,exactStartReplayRejected:true,reconcileRejected:true});}
 else{
  assert.equal(runtime.engine,'docker');assert.equal(runtime.launchProtocol,'CEP_DOCKER_RECONNECT_V1');assert.equal(runtime.startOperationId,meta.start.operationId);assert(runtime.dockerLaunch);
  await assert.rejects(async()=>lifecycle('reconcile',aId,{epoch:randomUUID()}),/APPLIANCE_INSTANCE_EPOCH_MISMATCH/);
  const replay=await action('start',meta.start);let a=replay.instance;assert.equal(replay.recoveredStart,true);assert.equal(a.state,'RUNNING');assert.equal(a.runtime.container.containerId,cid);assert.equal(a.runtime.container.startedAt,first.container.startedAt);assert.equal(a.runtime.epoch,first.epoch);assert.equal((await action('start',meta.start)).idempotentReplay,true);
  let b=(await lifecycle('start',bId)).instance;known.set(bId,b.runtime.container.containerId);const cs=await verifyPair([a,b]);for(const id of cs)await docker(['exec',id,'sh','-c','printf event241 > /cep-proof-retained']);
  pass('DOCKER_ACTUAL_START_RECEIPT_CRASH_RECOVERED',{sameContainerId:true,sameContainerStartedAt:true,sameEngineEpoch:true,exactStartReplay:true,noDuplicateContainer:true,actualExec:true,actualTapBidirectionalIcmp:true});
  const before=[a,b].map(x=>({id:x.id,runtime:x.runtime}));await closeProvider(true);const second=await crashWorker('after-tap');for(const x of second.records){const old=before.find(y=>y.id===x.id);assert.equal(x.runtime.container.containerId,old.runtime.container.containerId);assert.equal(x.runtime.container.startedAt,old.runtime.container.startedAt);assert.equal(x.runtime.epoch,old.runtime.epoch);assert.equal(x.runtime.relay.mac,old.runtime.relay.mac)}
  openProvider();const after=[];for(const id of meta.ids){const old=second.records.find(x=>x.id===id);const now=(await lifecycle('reconcile',id)).instance;assert.equal(now.runtime.container.containerId,old.runtime.container.containerId);assert.equal(now.runtime.container.startedAt,old.runtime.container.startedAt);assert.equal(now.runtime.epoch,old.runtime.epoch);assert.equal(now.runtime.relay.mac,old.runtime.relay.mac);assert.notEqual(now.runtime.sessionId,old.runtime.sessionId);after.push(now);}
  const ids=await verifyPair(after);for(const id of ids)assert.equal(await docker(['exec',id,'cat','/cep-proof-retained']),'event241');assert.deepEqual(p.connection.prepare('PRAGMA foreign_key_check').all(),[]);
  pass('DOCKER_ACTUAL_ABRUPT_TAP_REATTACH',{sameMainContainers:true,sameEngineEpochs:true,guestFilesRetained:true,stableTapMacs:true,actualNewTerminalSessions:true,actualBidirectionalIcmp:true,foreignKeys:true});
  for(const id of meta.ids){await lifecycle('stop',id);assert.equal(row(id).state,'STOPPED')}
 }
 assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');console.log('PASS_EVENT241_DOCKER_CUSTODY_ALL');
}finally{clearTimeout(watchdog);if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGKILL');await done.catch(()=>{})}try{await closeProvider()}catch(e){console.error('FIXTURE_CLOSE',e.message)}for(const [id,cid] of known){try{const owner=await inspect(cid);assert.equal(owner.Id,cid);assert.equal(owner.Name,'/cep-device-'+id);assert.equal(owner.Image,meta.imageId);const relay=await inspect('cep-tap-'+id).catch(()=>null);if(relay){assert.equal(relay.Config.Labels['com.cep.appliance.tap'],cid);assert.equal(relay.HostConfig.NetworkMode,'container:'+cid);await docker(['rm','-f',relay.Id])}await docker(['rm','-f',cid]);}catch(e){console.error('FIXTURE_OWNED_CLEANUP',e.message)}}await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:300});}
