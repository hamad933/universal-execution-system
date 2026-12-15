import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,readdirSync} from 'node:fs';
import {realpath} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {NativeApplianceProvider} from './stack/local-runtime/persistence/native-appliance-provider.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
import {ovmfFirmware,runTool} from './stack/local-runtime/appliances/engine-tools.mjs';
import {readPortableLab,readManagedFirmwareSeed,capturePortableFirmware} from './stack/local-runtime/appliances/portable-native-lab.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=await realpath(mkdtempSync(join(tmpdir(),'CEP_PORTABLE_UEFI_')));
const storage=join(root,'appliances'),dbPath=join(root,'cep.sqlite'),seed=resolve('../cep-light-prior/cep.sqlite');
mkdirSync(storage);assert.equal(blob(readFileSync(seed)),'95535136945c735593c446c2ec05d398018e3672');copyFileSync(seed,dbPath);
const pair=await ovmfFirmware();console.log('ACTUAL_UEFI_PAIR',JSON.stringify(pair));
// The isolated UES runtime designates its single pinned empty seed copy as its canonical database.
process.env.CEP_SQLITE_PATH=dbPath;
const p=new CepSqlitePersistenceProvider({databasePath:dbPath});
const terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
const bindings=new Map(),runs=new Map();
const native=new NativeApplianceProvider(p,terminal,{root:storage,assertRun:(binding,profileId)=>assert.equal(bindings.get(binding.runId+'/'+binding.deviceId),profileId),readRun:binding=>{assert.equal(binding.surface,'labs');return runs.get(binding.runId);}});
let seq=0;
const action=(kind,input)=>native.operation(kind,{...input,operationId:'uefi-'+kind+'-'+(++seq)});
const get=id=>native.describe(native.instance(id));
function count(){return p.connection.prepare('SELECT count(*) n FROM native_appliance_profiles').get().n;}
async function create(profileId,runId,deviceId){
 const binding={surface:'labs',runId,deviceId,definitionId:'definition-'+runId,definitionRevision:'1'};
 bindings.set(runId+'/'+deviceId,profileId);
 runs.set(runId,{runId,sourceLatest:{mode:'NATIVE_DEVICE',definitionId:binding.definitionId,definitionRevision:'1',definitionDigest:'sha256:'+'a'.repeat(64)},run:{lifecycle:'STOPPED',pending:null},devices:[{id:deviceId}]});
 return (await action('create',{instances:[{profileId,name:'UEFI '+deviceId,binding}]})).instances[0];
}
async function boot(instance){
 const started=(await action('start',{instanceId:instance.id,expectedRevision:get(instance.id).revision})).instance;
 assert.equal(started.state,'RUNNING');assert.equal(started.runtime.firmware.codeDigest,pair.code.digest);
 const live=native.active.get(instance.id);assert.equal((await live.qmp.call('query-status')).running,true);
 return started;
}
async function stop(instance){
 const current=get(instance.id);
 if(current.state==='RUNNING')await action('stop',{instanceId:instance.id,expectedRevision:current.revision,epoch:current.runtime.epoch});
 assert.equal(get(instance.id).state,'STOPPED');
}
const watchdog=setTimeout(()=>{console.error('UEFI_TEST_TIMEOUT');process.exit(124)},180000);
try{
 const donor=join(root,'donor.qcow2');await runTool(process.env.CEP_QEMU_IMG,['create','-f','qcow2',donor,'32M']);
 const donorHash=sha(readFileSync(donor)),templateHash=sha(readFileSync(pair.variables.path));
 const profile=(await action('import',{path:donor,managed:true,options:{firmware:'uefi',cpus:1,memMiB:256,nicCount:0}})).profiles[0];
 assert.equal(count(),1);const source=await create(profile.id,'run-source','source-node');
 await boot(source);await sleep(12000);await stop(source);
 const sourceDir=join(storage,'instances',source.id);
 const fs=await import('node:fs/promises'), pinPath=join(sourceDir,'uefi-firmware.json');
 const pathStat=await fs.lstat(pinPath),handle=await fs.open(pinPath,'r');
 const handleStat=await handle.stat();await handle.close();
 const fields=x=>({dev:x.dev,ino:x.ino,size:x.size,mtimeMs:x.mtimeMs,ctimeMs:x.ctimeMs});
 console.log('WINDOWS_FIRMWARE_PATH_HANDLE_IDENTITY',JSON.stringify({path:fields(pathStat),handle:fields(handleStat)}));
 const actual=await capturePortableFirmware(sourceDir,0);
 assert.notEqual(actual.state.digest,templateHash,'actual QEMU must establish non-template variable state');
 const exported=await action('export-lab',{binding:{surface:'labs',runId:'run-source'},name:'UEFI exported lab',deviceRevisions:{[source.id]:get(source.id).revision}});
 const reviewed=await readPortableLab(exported.file);
 assert.equal(reviewed.manifestDigest,exported.manifestDigest);
 const dev=reviewed.bundle.devices[0];assert.deepEqual(dev.firmwareState,actual.state);assert.equal(dev.specification.firmware,'uefi');
 const packageDir=dirname(exported.file),vars=join(packageDir,dev.firmwareState.file),stateBytes=readFileSync(vars);
 assert.equal(sha(stateBytes),actual.state.digest);
 const copy=join(root,'negative');mkdirSync(copy);for(const file of readdirSync(packageDir))copyFileSync(join(packageDir,file),join(copy,file));
 const negPath=join(copy,'manifest.cep-lab.json'),negVars=join(copy,dev.firmwareState.file),manifest=JSON.parse(readFileSync(negPath,'utf8'));
 const mutated=Buffer.from(stateBytes);mutated[mutated.length-1]^=1;writeFileSync(negVars,mutated);
 await assert.rejects(readPortableLab(negPath),/APPLIANCE_PORTABLE_LAB_FIRMWARE_STATE_CHANGED/);writeFileSync(negVars,stateBytes);
 const without=structuredClone(manifest);delete without.devices[0].firmwareState;writeFileSync(negPath,JSON.stringify(without));
 await assert.rejects(readPortableLab(negPath),/APPLIANCE_PORTABLE_LAB_MANIFEST_INVALID/);
 const wrong=structuredClone(manifest);wrong.devices[0].firmwareState.codeDigest='0'.repeat(64);writeFileSync(negPath,JSON.stringify(wrong));
 const wrongReviewed=await readPortableLab(negPath);
 await assert.rejects(action('import-lab',{path:negPath,manifestDigest:wrongReviewed.manifestDigest}),/APPLIANCE_PORTABLE_LAB_FIRMWARE_PAIR_MISMATCH/);
 assert.equal(count(),1,'negative import must not admit a profile');
 const importInput={path:exported.file,manifestDigest:exported.manifestDigest,operationId:'uefi-import-exact'};
 const admitted=await native.operation('import-lab',importInput);
 const replay=await native.operation('import-lab',importInput);assert.equal(replay.idempotentReplay,true);assert.deepEqual(replay.devices,admitted.devices);
 const importedProfile=native.profile(admitted.devices[0].profileId);
 const receipt=importedProfile.specification.portableFirmware;assert.equal(receipt.digest,actual.state.digest);assert.equal(count(),2);
 const {rootId}=await native.storage();const managed=await readManagedFirmwareSeed(storage,rootId,receipt);assert.deepEqual(managed.data,stateBytes);
 const managedPath=join(storage,'firmware-seeds',receipt.digest+'.fd');const initialSeed=sha(readFileSync(managedPath));
 const imported=await create(importedProfile.id,'run-imported','imported-node');
 await boot(imported);await sleep(5000);await stop(imported);
 const importedDir=join(storage,'instances',imported.id);
 const pin=JSON.parse(readFileSync(join(importedDir,'uefi-firmware.json'),'utf8'));assert.equal(pin.seed,receipt.digest);
 assert.notEqual(join(importedDir,'uefi-vars.fd'),join(sourceDir,'uefi-vars.fd'));
 const restored=await capturePortableFirmware(importedDir,0,receipt);assert.equal(restored.state.codeDigest,dev.firmwareState.codeDigest);
 await boot(imported);await sleep(1000);await stop(imported);
 assert.equal(JSON.parse(readFileSync(join(importedDir,'uefi-firmware.json'),'utf8')).seed,receipt.digest);
 assert.equal(sha(readFileSync(managedPath)),initialSeed);assert.equal(sha(readFileSync(vars)),actual.state.digest);
 assert.equal(sha(readFileSync(join(sourceDir,'uefi-vars.fd'))),actual.state.digest);assert.equal(sha(readFileSync(donor)),donorHash);
 writeFileSync(managedPath,mutated);
 await assert.rejects(action('start',{instanceId:imported.id,expectedRevision:get(imported.id).revision}),/APPLIANCE_PORTABLE_LAB_FIRMWARE_STATE_CHANGED/);
 assert.equal(get(imported.id).state,'STOPPED');assert.equal(sha(readFileSync(managedPath)),sha(mutated));
 writeFileSync(managedPath,stateBytes);
 assert.equal(blob(readFileSync(seed)),'95535136945c735593c446c2ec05d398018e3672');
 assert.deepEqual(p.connection.prepare('PRAGMA foreign_key_check').all(),[]);
 console.log('PASS_PORTABLE_UEFI_REAL_QEMU_OFFICIAL_PROVIDER',JSON.stringify({source:'154901dd420743cac79fd7c6c4fcb05f4b80ab46',sourceFirmwareDigest:actual.state.digest,templateHash,managedSeed:receipt.digest,actualQmpBoots:3,sourceUnchanged:true,donorUnchanged:true,profileCount:count(),replay:true,negativeMissingState:true,negativeTamper:true,negativePair:true,negativeManagedSeed:true,scope:'real QEMU, exact OVMF pair and official isolated SQLite; synthetic Run binding fixture, not Owner-local or authored UI acceptance'}));
}finally{clearTimeout(watchdog);await native.shutdown().catch(e=>console.error('NATIVE_CLEANUP',e.message));await terminal.shutdown().catch(e=>console.error('TERMINAL_CLEANUP',e.message));p.close();try{rmSync(root,{recursive:true,force:true,maxRetries:3});}catch(e){console.log('TEMP_CLEANUP',e.code);}}
