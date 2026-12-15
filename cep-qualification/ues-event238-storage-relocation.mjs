import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,watch} from 'node:fs';
import {mkdtemp,mkdir,copyFile,readFile,realpath,rm,rename,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,isAbsolute} from 'node:path';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
import {NativeApplianceProvider} from './stack/local-runtime/persistence/native-appliance-provider.mjs';
import {ensureQemuOverlayBinding} from './stack/local-runtime/appliances/catalog-import.mjs';
import {runTool} from './stack/local-runtime/appliances/engine-tools.mjs';
const source=JSON.parse(await readFile('source-manifest.json','utf8')).commit;
const root=await realpath(await mkdtemp(join(tmpdir(),'CEP238_STORAGE_')));
const seed=resolve('../cep-light-prior/cep.sqlite'),dbPath=join(root,'cep.sqlite');
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const blob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const pass=(name,facts)=>console.log('PASS_EVENT238_STORAGE_'+name,JSON.stringify({source,platform:process.platform,...facts}));
const runId='RUN-storage-fixture',definitionId='LAB-storage-fixture',devices=['device-a','device-b'];
const binding=deviceId=>({surface:'labs',runSlot:'current',runId,definitionId,definitionRevision:'1',environmentDigest:'sha256:'+'8'.repeat(64),deviceId});
const img=process.env.CEP_QEMU_IMG,system=process.env.CEP_QEMU_SYSTEM,io=join(dirname(img||''),process.platform==='win32'?'qemu-io.exe':'qemu-io');
assert(img&&system&&existsSync(img)&&existsSync(system)&&existsSync(io),'ACTUAL_QEMU_IMAGE_SYSTEM_IO_REQUIRED');
const q=(...args)=>runTool(img,args,{timeout:120000});
const info=async p=>JSON.parse((await q('info','--output=json','-f','qcow2',p)).stdout);
const logical=async p=>{const raw=join(root,'logical-'+randomUUID()+'.raw');try{await q('convert','-f','qcow2','-O','raw',p,raw);return await sha(raw);}finally{await rm(raw,{force:true});}};
let db,terminal,native,profileId,storage;
function openProvider(path){
 storage=path;process.env.CEP_SQLITE_PATH=dbPath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;process.env.CEP_APPLIANCE_STORAGE_ROOT=storage;
 db=new CepSqlitePersistenceProvider({databasePath:dbPath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
 native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:(b,p)=>{assert(devices.includes(b.deviceId));assert.deepEqual(b,binding(b.deviceId));assert.equal(p,profileId);},readRun:()=>{throw Error('UNEXPECTED_FULL_RUN_ROUTE');}});
}
async function closeProvider(){if(native)await native.shutdown();if(terminal)await terminal.shutdown();if(db)db.close();native=terminal=db=null;}
const op=async(kind,input)=>native.operation(kind,{...input,operationId:input.operationId||randomUUID()});
async function start(id){const current=native.instance(id);return (await op('start',{instanceId:id,expectedRevision:current.revision})).instance;}
async function boot(id){const x=await start(id);let text='',cursor=0;const end=Date.now()+30000;while(Date.now()<end&&!text.includes('CEP_STORAGE_BOOT_OK')){const r=terminal.output(x.runtime.sessionId,cursor);text+=Buffer.from(r.dataBase64,'base64').toString('utf8');cursor=r.nextCursor;await wait(100);}assert(text.includes('CEP_STORAGE_BOOT_OK'),'ACTUAL_GUEST_MARKER_MISSING');assert.equal((await native.active.get(id).qmp.call('query-uuid')).UUID,x.runtime.epoch);return x;}
async function stop(x){const current=native.instance(x.id);await op('stop',{instanceId:x.id,expectedRevision:current.revision,epoch:x.runtime.epoch});assert.equal(native.instance(x.id).state,'STOPPED');}
const overlay=id=>join(storage,'instances',id,'drive-0.qcow2');
const timer=setTimeout(()=>{console.error('STORAGE_PROOF_HARD_TIMEOUT');process.exit(124);},300000);
try{
 assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');await copyFile(seed,dbPath);
 const oldRoot=join(root,'old-managed'),newRoot=join(root,'relocated-managed');await mkdir(oldRoot);openProvider(oldRoot);
 // Benign boot sector from the qualified QEMU fixture pattern; serial output proves real boot.
 const marker='CEP_STORAGE_BOOT_OK\r\n',code=[0xfa,0x31,0xc0,0x8e,0xd8,0x8e,0xd0,0xbc,0,0x7c,0xfb];const out=(p,v)=>code.push(0xba,p&255,p>>8,0xb0,v,0xee);
 out(0x3f9,0);out(0x3fb,0x80);out(0x3f8,1);out(0x3f9,0);out(0x3fb,3);out(0x3fa,0xc7);out(0x3fc,0x0b);const printStart=code.length;
 for(const byte of Buffer.from(marker)){code.push(0xba,0xfd,0x03,0xec,0xa8,0x20,0x74,0xfb);out(0x3f8,byte);}
 code.push(0xb4,0x86,0xb9,0x0f,0,0xba,0x40,0x42,0xcd,0x15);const rel=printStart-(code.length+3);code.push(0xe9,rel&255,(rel>>8)&255);assert(code.length<510);
 const donor=join(root,'boot.raw'),bytes=Buffer.alloc(1048576);Buffer.from(code).copy(bytes);bytes[510]=0x55;bytes[511]=0xaa;await writeFile(donor,bytes);const donorHash=await sha(donor);
 const imported=await op('import',{path:donor,managed:true,options:{cpus:1,memMiB:128,nicCount:0,firmware:'bios'}});profileId=imported.profiles[0].id;const asset=native.assets(profileId)[0];assert(asset.root_id&&asset.locator);
 const base=join(oldRoot,asset.locator),baseHash=await sha(base);assert.equal(baseHash,JSON.parse(asset.source_json).digest);
 const rows=(await op('create',{instances:devices.map(deviceId=>({name:deviceId,profileId,binding:binding(deviceId)}))})).instances;const [a,b]=rows.map(x=>x.id);assert.notEqual(a,b);
 const [first,second]=await Promise.all([boot(a),boot(b)]);assert.notEqual(first.runtime.epoch,second.runtime.epoch);await Promise.all([stop(first),stop(second)]);
 assert(!isAbsolute((await info(overlay(a)))['backing-filename']));assert(!isAbsolute((await info(overlay(b)))['backing-filename']));
 // Real, independently modified guest disk and internal checkpoint.
 await runTool(io,['-f','qcow2','-c','write -P 0x5a 4096 512',overlay(a)]);const snapshot='cep-'+'a'.repeat(32);await q('snapshot','-c',snapshot,overlay(a));
 await q('rebase','-u','-f','qcow2','-F','qcow2','-b',base,overlay(a));assert(isAbsolute((await info(overlay(a)))['backing-filename']));
 const logicalA=await logical(overlay(a)),logicalB=await logical(overlay(b));assert.notEqual(logicalA,logicalB);
 const snapshots=(await info(overlay(a))).snapshots;assert(snapshots.some(x=>x.name===snapshot));const markerBefore=await readFile(join(oldRoot,'.cep-appliance-storage'),'utf8');
 // Actual directory relocation after stopped provider; retain the exact old base only
 // as test proof of a legacy absolute reference. Same SQLite and storage UUID reopen.
 await closeProvider();await rename(oldRoot,newRoot);await mkdir(dirname(base),{recursive:true});await writeFile(join(oldRoot,'.cep-appliance-storage'),markerBefore);await copyFile(join(newRoot,asset.locator),base);
 openProvider(newRoot);assert.equal((await native.storage()).rootId,asset.root_id);assert.equal(native.assets(profileId)[0].id,asset.id);assert.equal(await sha(join(newRoot,asset.locator)),baseHash);assert.equal(await logical(overlay(b)),logicalB);
 const reopened=await Promise.all([boot(a),boot(b)]);await Promise.all(reopened.map(stop));assert(!isAbsolute((await info(overlay(a)))['backing-filename']));assert.equal(await logical(overlay(a)),logicalA);assert.equal(await logical(overlay(b)),logicalB);assert.deepEqual((await info(overlay(a))).snapshots,snapshots);assert.equal(await sha(base),baseHash);assert.equal(await sha(join(newRoot,asset.locator)),baseHash);
 pass('RELOCATED_PROVIDER_AND_LEGACY_REPAIR',{assetId:asset.id,rootId:asset.root_id,sameSQLite:true,actualDirectoryMove:true,actualTwoGuestBoots:true,legacyNormalized:true,relativeSiblingPreserved:true,logicalPayloadUnchanged:true,internalCheckpointPreserved:true,oldAndNewBasesUnchanged:true});
 // Wrong base at the exact old path must not become an admitted backing.
 await q('rebase','-u','-f','qcow2','-F','qcow2','-b',base,overlay(a));const originalOverlay=await sha(overlay(a));await runTool(io,['-f','qcow2','-c','write -P 0x7e 8192 512',base]);assert.notEqual(await sha(base),baseHash);
 await assert.rejects(start(a),/APPLIANCE_QEMU_LEGACY_BACKING_CONTENT_CHANGED/);assert.equal(await sha(overlay(a)),originalOverlay);assert(!native.active.has(a));assert.equal(native.instance(a).state,'STOPPED');
 // Missing old proof is not permission to attach an arbitrary disk.
 await rm(base);await assert.rejects(start(a),/APPLIANCE_QEMU_LEGACY_BACKING_RELOCATION_PROOF_REQUIRED/);assert.equal(await sha(overlay(a)),originalOverlay);assert(!native.active.has(a));
 await copyFile(join(newRoot,asset.locator),base);assert.equal(await sha(base),baseHash);
 // Cancel during the actual staged repair (not during admission); original must
 // be byte-identical, stage removed, and subsequent provider start succeeds.
 const controller=new AbortController();let sawStage=false;const watcher=watch(dirname(overlay(a)),(_event,name)=>{if(String(name).startsWith('.cep-backing-')){sawStage=true;controller.abort();}});
 try{await assert.rejects(ensureQemuOverlayBinding({overlay:overlay(a),asset:{format:asset.format,path:join(newRoot,asset.locator),managed:true,virtual:asset.virtual_length,root:newRoot,rootId:asset.root_id,locator:asset.locator,digest:baseHash},executable:img,signal:controller.signal}),/abort|cancel/i);}finally{watcher.close();}
 assert(sawStage&&controller.signal.aborted,'STAGED_CANCELLATION_NOT_OBSERVED');assert.equal(await sha(overlay(a)),originalOverlay);assert(!(await readdir(dirname(overlay(a)))).some(x=>x.startsWith('.cep-backing-')));
 await stop(await boot(a));assert.equal(await logical(overlay(a)),logicalA);assert.deepEqual((await info(overlay(a))).snapshots,snapshots);assert(!isAbsolute((await info(overlay(a)))['backing-filename']));assert.equal(await sha(base),baseHash);assert.equal(await sha(join(newRoot,asset.locator)),baseHash);assert.equal(await sha(donor),donorHash);assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');
 pass('NEGATIVE_AND_INTERRUPTION',{wrongBytesRejected:true,missingOldProofRejected:true,zeroUnexpectedGuestLaunches:true,actualStagedCancellation:true,originalOverlayUnchangedOnFailures:true,noOwnedStageLeft:true,successfulRetry:true,donorAndSiblingPreserved:true,foreignKeys:true});
 console.log('PASS_EVENT238_STORAGE_ALL');
}finally{clearTimeout(timer);try{await closeProvider();}finally{await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:300});}}
