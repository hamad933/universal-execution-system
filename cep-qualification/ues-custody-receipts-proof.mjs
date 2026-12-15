import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {realpath,lstat} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {selectedLocalPath} from './stack/local-runtime/appliances/local-path-custody.mjs';
import {readPortableLab} from './stack/local-runtime/appliances/portable-native-lab.mjs';
import {inspectImport,stageImport} from './stack/local-runtime/appliances/catalog-import.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
import {startEngine} from './stack/local-runtime/appliances/native-engine.mjs';
import {EthernetFabric} from './stack/local-runtime/appliances/ethernet-fabric.mjs';
import {runTool} from './stack/local-runtime/appliances/engine-tools.mjs';
import {portableFixture} from './ues-event234-components.mjs';

const source='b8faeea3d95194c2ec75e5913017a209fecfea94',baseline='518e93bd39e724ff6fa8375f1a78cd7c97c577c0';
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pass=(name,facts)=>console.log('PASS_CUSTODY_RECEIPTS_'+name,JSON.stringify({source,...facts}));
const rawRoot=mkdtempSync(join(tmpdir(),'CEP_CUSTODY_'));
const root=await realpath(rawRoot);
const children=[];
async function until(fn,label,timeout=30000){const end=Date.now()+timeout;let failure;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){failure=e.message;}await sleep(100);}throw Error(label+(failure?':'+failure:''));}
async function stop(p){if(!p?.pid||p.exitCode!==null||p.signalCode!==null)return;const done=once(p,'exit');p.kill();await Promise.race([done,sleep(4000)]);}
async function oldModule(path){
 const temp=resolve(dirname(path),'.cep-prior-'+basename(path));
 writeFileSync(temp,execFileSync('git',['show',baseline+':cep-qualification/'+path]));
 try{return await import(pathToFileURL(temp).href);}finally{rmSync(temp,{force:true});}
}
async function aliases(){
 const candidates=[rawRoot,join(dirname(root),basename(root).toUpperCase())];
 try{const short=execFileSync('cmd.exe',['/d','/c','for %I in ("'+root+'") do @echo %~sI'],{encoding:'utf8',windowsHide:true}).trim();if(short)candidates.unshift(short);}catch{}
 const valid=[];
 for(const candidate of new Set(candidates)){if(resolve(candidate)!==root&&await realpath(candidate).catch(()=>null)===root)valid.push(candidate);}
 assert(valid.length,'NO_DISTINCT_WINDOWS_PATH_ALIAS');
 console.log('WINDOWS_PATH_ALIAS_WITNESS',JSON.stringify({root,aliases:valid,shortNameObserved:valid.some(x=>/~[0-9]/.test(x))}));
 return valid;
}
async function paths(){
 const names=await aliases(),alias=names[0];
 const f=portableFixture(join(root,'portable'));
 const old=await oldModule('stack/local-runtime/appliances/portable-native-lab.mjs');
 const relativeFile='portable\\fixture.cep-lab.json';
 const selected=join(alias,relativeFile);
 await assert.rejects(old.readPortableLab(selected),/APPLIANCE_PORTABLE_LAB_PATH_CHANGED/);
 pass('BASELINE_ALIAS_FALSIFIER',{selected,actual:f.path});
 for(const name of names){
   const preview=await readPortableLab(join(name,relativeFile));
   assert.equal(preview.file,f.path);assert.equal(preview.manifestDigest,f.manifestDigest);
   assert.equal(await selectedLocalPath(name,'BAD_PATH'),root);
 }
 const junction=join(root,'redirect');symlinkSync(join(root,'portable'),junction,'junction');
 assert((await lstat(junction)).isSymbolicLink());
 await assert.rejects(readPortableLab(join(junction,'fixture.cep-lab.json')),/APPLIANCE_PORTABLE_LAB_PATH_CHANGED/);
 const raw=readFileSync(f.path);
 const mutations=[
   null,[],{...f.body,source:null},{...f.body,devices:[null]},
   {...f.body,devices:[{...f.body.devices[0],specification:null}]},
   {...f.body,devices:[{...f.body.devices[0],specification:{...f.body.devices[0].specification,ports:[null]}}]},
   {...f.body,devices:[{...f.body.devices[0],specification:{...f.body.devices[0].specification,diskWiring:[null]}}]},
   {...f.body,devices:[{...f.body.devices[0],disks:[null]}]},
   {...f.body,devices:[{...f.body.devices[0],disks:[{...f.body.devices[0].disks[0],digest:[f.body.devices[0].disks[0].digest]}]}]},
   {...f.body,links:[null]},{...f.body,links:[{sourceLinkId:'bad',endpoints:[null,null]}]},
   {...f.body,source:{...f.body.source,definitionDigest:[f.body.source.definitionDigest]}}
 ];
 for(const body of mutations){writeFileSync(f.path,JSON.stringify(body));await assert.rejects(readPortableLab(f.path),{message:'APPLIANCE_PORTABLE_LAB_MANIFEST_INVALID'});}
 writeFileSync(f.path,'{"broken":');await assert.rejects(readPortableLab(f.path),{message:'APPLIANCE_PORTABLE_LAB_MANIFEST_INVALID'});
 writeFileSync(f.path,raw);
 assert.equal((await readPortableLab(selected)).manifestDigest,f.manifestDigest);
 pass('PORTABLE_PATH_AND_TYPED_MANIFEST',{aliases:names.length,junctionRejected:true,malformedCases:mutations.length+1,canonicalDigestPreserved:true});
 const store=join(root,'storage');mkdirSync(store);const storeAlias=join(alias,'storage');
 const sourceFile=join(root,'test.image'),image=Buffer.alloc(512,7);image.set([0x7f,0x45,0x4c,0x46,1,2]);writeFileSync(sourceFile,image);
 const plan=await inspectImport(sourceFile,{platform:'2691',memMiB:128,nvram:128});
 const assets=await stageImport(plan,{root:storeAlias,rootId:randomUUID(),managed:true,signal:new AbortController().signal,operationId:'alias-stage-fixture'});
 assert.equal(assets.length,1);assert.equal(sha(readFileSync(join(store,assets[0].locator))),sha(image));
 const rootLink=join(root,'storage-redirect');symlinkSync(store,rootLink,'junction');
 await assert.rejects(stageImport(plan,{root:rootLink,rootId:randomUUID(),managed:true,signal:new AbortController().signal,operationId:'junction-stage-fixture'}),/APPLIANCE_IMPORT_STAGE_ROOT_CHANGED/);
 pass('MANAGED_STAGE_ALIAS',{canonical:store,sourceDigest:sha(image),junctionRejected:true});
 // Actual provider HTTP on a copy of the previously qualified light seed.
 const prior=resolve('../cep-light-prior/cep.sqlite');assert.equal(blob(readFileSync(prior)),'95535136945c735593c446c2ec05d398018e3672');
 const database=join(root,'cep.sqlite');copyFileSync(prior,database);
 const env={...process.env,CEP_SQLITE_PATH:database,CEP_LOCAL_RUNTIME_ROOT:root,CEP_STAGING_ROOT:join(root,'staging'),CEP_APPLIANCE_STORAGE_ROOT:storeAlias,CEP_LOCAL_RUNTIME_HOST:'127.0.0.1',CEP_LOCAL_RUNTIME_PORT:'4174'};
 const api=spawn(process.execPath,['stack/local-runtime/server.mjs'],{env,stdio:'inherit',windowsHide:true});children.push(api);
 const request=async(path,body,status=200)=>{const response=await fetch('http://127.0.0.1:4174'+path,{headers:{Origin:'http://127.0.0.1:4173',...(body?{'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});const j=await response.json();assert.equal(response.status,status,JSON.stringify(j));assert.equal(j.ok,status===200,JSON.stringify(j));return j;};
 await until(async()=>{const h=await request('/v1/persistence/health');return h.schemaVersion===36&&h.ok;},'PROVIDER_READY');
 const preview=await request('/v1/appliances/preview',{path:selected});assert.equal(preview.preview.file,f.path);
 const rejected=await request('/v1/appliances/preview',{path:join(junction,'fixture.cep-lab.json')},422);assert.equal(rejected.code,'APPLIANCE_PORTABLE_LAB_PATH_CHANGED');
 const input={operationId:'ues-alias-managed-import',path:sourceFile,options:{platform:'2691',memMiB:128,nvram:128},managed:true};
 const imported=await request('/v1/appliances/action/import',input);
 assert.equal(imported.profiles.length,1);const profileId=imported.profiles[0].id;
 const again=await request('/v1/appliances/action/import',input);assert.equal(again.idempotentReplay,true);assert.equal(again.profiles[0].id,profileId);
 const catalog=await request('/v1/appliances/catalog');const row=catalog.profiles.find(x=>x.id===profileId);assert(row);assert.equal(row.assets[0].custody,'MANAGED');
 await stop(api);
 const db=new DatabaseSync(database,{readOnly:true});
 try{
   const saved=db.prepare('SELECT a.* FROM native_appliance_assets a JOIN native_appliance_profile_assets p ON p.asset_id=a.id WHERE p.profile_id=?').get(profileId);
   assert(saved);assert.equal(saved.root_id,readFileSync(join(store,'.cep-appliance-storage'),'utf8').trim());assert.equal(sha(readFileSync(join(store,saved.locator))),sha(image));
   assert.deepEqual(db.prepare('PRAGMA foreign_key_check(native_appliance_profile_assets)').all(),[]);
 }finally{db.close();}
 assert.equal(sha(readFileSync(sourceFile)),sha(image));assert.equal(blob(readFileSync(prior)),'95535136945c735593c446c2ec05d398018e3672');
 pass('ACTUAL_HTTP_STORAGE_ALIAS',{profileId,managed:true,replay:true,donorUnchanged:true,seedUnchanged:true,scope:'synthetic IOS-format asset custody only, no guest execution'});
 // Existing managed-engine manifest resolution: a real benign Windows binary,
 // not a claim that the fixture is VPCS.
 const engineDir=join(store,'engines','fixture','1');mkdirSync(engineDir,{recursive:true});
 const exe=join(engineDir,'fixture.exe');copyFileSync(join(process.env.SystemRoot,'System32','where.exe'),exe);
 const data=readFileSync(exe),manifest=join(store,'engines','installed.json');
 const payload={schema:'cep.native-engine-packages.v1',storageId:readFileSync(join(store,'.cep-appliance-storage'),'utf8').trim(),tools:{vpcs:{relativePath:'engines/fixture/1/fixture.exe',sha256:sha(data),bytes:data.length}}};
 writeFileSync(manifest,JSON.stringify(payload));process.env.CEP_APPLIANCE_STORAGE_ROOT=storeAlias;delete process.env.CEP_VPCS;
 const {tool}=await import('./stack/local-runtime/appliances/engine-tools.mjs?alias-custody-proof');
 assert.equal(await tool('vpcs'),exe);
 payload.tools.vpcs.sha256='0'.repeat(64);writeFileSync(manifest,JSON.stringify(payload));
 await assert.rejects(tool('vpcs'),/APPLIANCE_MANAGED_ENGINE_IDENTITY_CHANGED:vpcs/);
 pass('MANAGED_ENGINE_ALIAS',{canonicalExecutable:exe,manifestDigestMismatchRejected:true,scope:'actual file/hash resolution, no VPCS launch'});
}
function fixtureTransport(write){
 let exit;
 return {pid:42,onData(){},onExit(cb){exit=cb;},start(){},write,resize(){},kill(){exit?.({exitCode:0});},finish(){exit?.({exitCode:0});}};
}
const op=(s,n)=>'cep-native-v2:'+s.epoch+':'+n;
async function pendingCase(Manager,baselineOnly=false){
 let release,called=[];const first=new Promise(r=>release=r);
 const transport=fixtureTransport(bytes=>{called.push(bytes.toString());return bytes.toString()==='A'?first:Promise.resolve();});
 const m=new Manager({maxInputReceipts:1});const s=m.open({executable:'fixture'},null,transport);
 const a=m.write(s.id,Buffer.from('A'),{operationId:op(s,1)});
 try{
   await m.write(s.id,Buffer.from('B'),{operationId:op(s,2)});
   const retry=m.write(s.id,Buffer.from('A'),{operationId:op(s,1)});
   if(baselineOnly){await assert.rejects(retry,/TERMINAL_INPUT_RETRY_WINDOW_EXPIRED/);return;}
   assert.equal(m.session(s.id).inputSequenceHighWatermark,2);
   await assert.rejects(m.write(s.id,Buffer.from('X'),{operationId:op(s,1)}),/TERMINAL_INPUT_OPERATION_COLLISION/);
   release();assert.equal((await a).ok,true);assert.equal((await retry).idempotentReplay,true);
   assert.deepEqual(called,['A','B']);
   assert(m.sessions.get(s.id).inputReceipts.size<=1);
 }finally{release();await a.catch(()=>{});await m.shutdown();}
}
async function terminal(){
 const old=await oldModule('stack/local-runtime/terminal/conpty-terminal-manager.mjs');
 await pendingCase(old.ConptyTerminalManager,true);
 pass('BASELINE_PENDING_RECEIPT_FALSIFIER',{failure:'TERMINAL_INPUT_RETRY_WINDOW_EXPIRED',scope:'controlled delayed transport'});
 await pendingCase(ConptyTerminalManager);
 let writes=0;
 const transport=fixtureTransport(bytes=>{writes++;if(bytes[0]===0x46)throw Error('INJECTED_SYNC_DELIVERY_FAILURE');if(bytes[0]===0x47)return Promise.reject(Error('INJECTED_ASYNC_DELIVERY_FAILURE'));});
 const m=new ConptyTerminalManager({maxInputReceipts:2}),s=m.open({executable:'fixture'},null,transport);
 await assert.rejects(m.write(s.id,Buffer.from('F'),{operationId:op(s,1)}),/INJECTED_SYNC_DELIVERY_FAILURE/);
 await assert.rejects(m.write(s.id,Buffer.from('F'),{operationId:op(s,1)}),/TERMINAL_INPUT_DELIVERY_UNCERTAIN/);
 assert.equal(writes,1);assert.equal(m.session(s.id).inputSequenceHighWatermark,1);
 for(let i=2;i<=7;i++)await assert.rejects(m.write(s.id,Buffer.from('G'),{operationId:op(s,i)}),/INJECTED_ASYNC_DELIVERY_FAILURE/);
 assert.equal(writes,7);assert.equal(m.session(s.id).inputSequenceHighWatermark,7);
 assert.equal(m.sessions.get(s.id).inputReceipts.size,2);
 await assert.rejects(m.write(s.id,Buffer.from('G'),{operationId:op(s,2)}),/TERMINAL_INPUT_RETRY_WINDOW_EXPIRED/);
 await assert.rejects(m.write(s.id,Buffer.from('G'),{operationId:op(s,7)}),/TERMINAL_INPUT_DELIVERY_UNCERTAIN/);
 await assert.rejects(m.write(s.id,Buffer.from('G'),{operationId:op(s,'08')}),/TERMINAL_INPUT_OPERATION_EPOCH_OR_SEQUENCE_INVALID/);
 assert.equal(writes,7);
 await m.write(s.id,Buffer.from('OK'),{operationId:op(s,8)});transport.finish();
 assert.equal((await m.write(s.id,Buffer.from('OK'),{operationId:op(s,8)})).idempotentReplay,true);
 await assert.rejects(m.write(s.id,Buffer.from('NEW'),{operationId:op(s,9)}),/TERMINAL_SESSION_COMPLETED/);
 assert.equal(writes,8);await m.shutdown();
 pass('CONTROLLED_RECEIPT_CONCURRENCY',{oneDeliveryPerId:true,pendingNotEvicted:true,collisionRejected:true,uncertainNeverReplayed:true,settledCacheBound:2,admissionWatermark:8,completedSessionReplay:true,scope:'fault-injected transport; not native guest'});
 // Real Windows ConPTY process: read two complete commands, then exit.
 const native=new ConptyTerminalManager({archiveRoot:join(root,'transcript')});assert(native.available(),JSON.stringify(native.descriptor()));
 const script="$ErrorActionPreference='Stop'; [Console]::WriteLine('CEP_REAL_INPUT_READY'); for($i=0;$i -lt 2;$i++){ $line=[Console]::ReadLine(); [Console]::WriteLine('CEP_REAL_INPUT:'+([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($line)))) }; exit 0";
 const real=native.open({executable:'powershell.exe',args:['-NoLogo','-NoProfile','-Command',script]});
 let output=Buffer.alloc(0),cursor=0;
 const drain=()=>{const r=native.output(real.id,cursor);output=Buffer.concat([output,Buffer.from(r.dataBase64,'base64')]);cursor=r.nextCursor;return r;};
 try{
   await until(()=>{drain();return output.includes('CEP_REAL_INPUT_READY');},'REAL_CONPTY_READY');
   const a='CEP alpha 123',b='CEP beta 456';
   const [first,retry]=await Promise.all([native.write(real.id,Buffer.from(a+'\r'),{operationId:op(real,1)}),native.write(real.id,Buffer.from(a+'\r'),{operationId:op(real,1)})]);
   assert(first.ok&&retry.idempotentReplay);
   await native.write(real.id,Buffer.from(b+'\r'),{operationId:op(real,2)});
   await until(()=>{const r=drain();return r.state==='completed'&&!r.hasMore;},'REAL_CONPTY_EXIT');
   const result=[...output.toString('utf8').matchAll(/CEP_REAL_INPUT:([A-Za-z0-9+/=]+)/g)].map(x=>Buffer.from(x[1],'base64').toString());
   assert.deepEqual(result,[a,b]);assert.equal((await native.write(real.id,Buffer.from(b+'\r'),{operationId:op(real,2)})).idempotentReplay,true);
   pass('ACTUAL_WINDOWS_CONPTY_INPUT',{readback:result,duplicateSuppressed:true,afterExitReplay:true,exitCode:native.session(real.id).exitCode});
 }finally{await native.shutdown();}
}
async function qemu(){
 const names=await aliases(),alias=names[0],tool=process.env.CEP_QEMU_IMG,system=process.env.CEP_QEMU_SYSTEM;
 assert(tool&&existsSync(tool)&&system&&existsSync(system),'QEMU_PREREQUISITE_MISSING');
 const version=(await runTool(tool,['--version'])).stdout.split(/\r?\n/)[0];
 const marker=Buffer.from('CEP_CUSTODY_SERIAL_READY\r\n');
 const code=[0xfa,0x31,0xc0,0x8e,0xd8,0x8e,0xd0,0xbc,0x00,0x7c,0xfb];
 const out=(port,value)=>code.push(0xba,port&255,port>>8,0xb0,value,0xee);
 out(0x3f9,0);out(0x3fb,0x80);out(0x3f8,1);out(0x3f9,0);out(0x3fb,3);out(0x3fa,0xc7);out(0x3fc,0x0b);
 for(const byte of marker){code.push(0xba,0xfd,0x03,0xec,0xa8,0x20,0x74,0xfb);out(0x3f8,byte);}
 const loop=code.length;
 code.push(0xba,0xfd,0x03,0xec,0xa8,0x01,0x74,0xfb,0xba,0xf8,0x03,0xec,0x88,0xc3,0xba,0xfd,0x03,0xec,0xa8,0x20,0x74,0xfb,0x88,0xd8,0xba,0xf8,0x03,0xee);
 const offset=loop-(code.length+3);code.push(0xe9,offset&255,(offset>>8)&255);
 assert(code.length<510);const boot=Buffer.alloc(1048576);Buffer.from(code).copy(boot);boot[510]=0x55;boot[511]=0xaa;
 const raw=join(root,'boot.raw'),donor=join(root,'boot.qcow2');writeFileSync(raw,boot);await runTool(tool,['convert','-f','raw','-O','qcow2',raw,donor]);const donorHash=sha(readFileSync(donor));
 const storage=join(root,'storage');mkdirSync(storage);
 const plan=await inspectImport(donor);
 const [asset]=await stageImport(plan,{root:join(alias,'storage'),rootId:randomUUID(),managed:true,signal:new AbortController().signal,operationId:'qemu-alias-stage'});
 const base=join(storage,asset.locator),baseHash=sha(readFileSync(base));
 await runTool(tool,['compare','-f','qcow2','-F','qcow2',donor,base]);assert.equal(sha(readFileSync(donor)),donorHash);
 const manager=new ConptyTerminalManager({archiveRoot:join(root,'qemu-transcript')}),fabric=new EthernetFabric();
 let live;
 try{
   const epoch=randomUUID();
   live=await startEngine({instance:{id:'synthetic-echo',run_id:'RUN-synthetic',node_id:'node-synthetic',name:'Synthetic serial echo'},engine:'qemu',specification:{cpus:1,memMiB:128,nic:'e1000',firmware:'bios',ports:[],limitations:[],diskWiring:[{bus:'ide',controller:0,target:0}]},root:storage,assets:[{format:'qcow2',path:base}],terminal:manager,fabric,epoch});
   const session=manager.session(live.session.id);let output=Buffer.alloc(0),cursor=0;
   const drain=()=>{const r=manager.output(session.id,cursor);output=Buffer.concat([output,Buffer.from(r.dataBase64,'base64')]);cursor=r.nextCursor;return output;};
   await until(()=>drain().includes(marker),'REAL_QEMU_SERIAL_READY');
   const first=Buffer.from([0x41,0xff,0x00,0x0d,0x42]),second=Buffer.from([0x43,0x44]),expected=Buffer.concat([first,second]);
   const a=manager.write(session.id,first,{operationId:op(session,1)}),retry=manager.write(session.id,first,{operationId:op(session,1)});
   assert((await a).ok);assert((await retry).idempotentReplay);
   await manager.write(session.id,second,{operationId:op(session,2)});
   await until(()=>{const b=drain();const i=b.indexOf(marker)+marker.length;return b.length-i>=expected.length;},'REAL_QEMU_SERIAL_ECHO');
   await sleep(300);drain();assert.deepEqual(output.subarray(output.indexOf(marker)+marker.length),expected);
   await live.qmp.call('quit').catch(()=>{});await Promise.race([live.stopped,sleep(5000)]);
   assert(live.child.exitCode!==null||live.child.signalCode!==null);
   assert.equal(sha(readFileSync(base)),baseHash);assert.equal(sha(readFileSync(donor)),donorHash);
   pass('ACTUAL_QEMU_SERIAL_INPUT',{version,epoch,rawHex:expected.toString('hex'),duplicateSuppressed:true,aliasManagedCopy:true,baseUnchanged:true,donorUnchanged:true});
 }finally{if(live?.child.exitCode===null&&live.child.signalCode===null)live.child.kill();await manager.shutdown().catch(()=>{});await fabric.shutdown();}
}
const phase=process.argv[2];
const watchdog=setTimeout(()=>{console.error('CUSTODY_RECEIPTS_HARD_TIMEOUT',phase);for(const p of children)try{p.kill()}catch{}process.exit(124);},phase==='qemu'?120000:phase==='paths'?150000:100000);
try{
 if(phase==='paths')await paths();else if(phase==='terminal')await terminal();else if(phase==='qemu')await qemu();else throw Error('UNKNOWN_PHASE');
 for(const p of children)await stop(p);
 clearTimeout(watchdog);try{rmSync(root,{recursive:true,force:true,maxRetries:3});}catch(e){console.log('TEMP_CLEANUP',e.code);}
 process.exit(0);
}catch(e){console.error('CUSTODY_RECEIPTS_FAILED',phase,e.stack);for(const p of children)try{p.kill()}catch{};clearTimeout(watchdog);process.exit(1);}
