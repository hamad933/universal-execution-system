import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,realpath,copyFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {diagnoseNativeSourceAccess} from './stack/local-runtime/appliances/source-access.mjs';
assert.equal(process.platform,'win32');
const python=process.env.CEP_APPLIANCE_PYTHON||'python';
const root=await realpath(await mkdtemp(join(tmpdir(),'CEP_NATIVE_SHARE_')));
const src=join(root,'source'),media=join(src,'media'),states=join(src,'states');
const cfg=join(src,'selected.vmx'),disk=join(media,'selected.vmdk'),extent=join(media,'selected-flat.vmdk');
const saved=join(states,'selected.vmss'),other=join(src,'unrelated.vmdk'),marker=extent+'.lck';
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const blob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const holders=[];let db,native,terminal;
const holderPath=join(root,'hold.py');
const holdCode='import ctypes as C,sys,os,json\nfrom ctypes import wintypes as W\nk=C.WinDLL("kernel32",use_last_error=True)\nk.CreateFileW.argtypes=[W.LPCWSTR,W.DWORD,W.DWORD,W.LPVOID,W.DWORD,W.DWORD,W.HANDLE]\nk.CreateFileW.restype=W.HANDLE\nk.CloseHandle.argtypes=[W.HANDLE]\nh=k.CreateFileW(sys.argv[1],0x40000000,1,None,3,0x80,None)\nif h==C.c_void_p(-1).value or h is None: raise OSError(C.get_last_error())\ntry:\n print(json.dumps({"pid":os.getpid()}),flush=True)\n sys.stdin.readline()\nfinally:\n k.CloseHandle(h)\n';
async function hold(path){
 const child=spawn(python,[holderPath,path],{stdio:['pipe','pipe','pipe']});holders.push(child);
 let err='';child.stderr.on('data',b=>err+=b.toString());
 const line=await Promise.race([once(child.stdout,'data').then(([b])=>b.toString()),once(child,'exit').then(()=>{throw Error('HOLDER_EXIT:'+err)})]);
 return {child,pid:JSON.parse(line).pid};
}
async function release(holder){const done=once(holder.child,'exit');holder.child.stdin.end();await done;}
try{
 for(const dir of [media,states])await mkdir(dir,{recursive:true});
 await writeFile(holderPath,holdCode);
 await writeFile(cfg,'displayName = "Windows source fixture"\nscsi0:0.fileName = "media\\selected.vmdk"\nscsi0:0.present = "TRUE"\ncheckpoint.vmState = "states\\selected.vmss"\n');
 // Real file-share handles; VMDK metadata fixture only, no conversion/boot claim.
 await writeFile(disk,'# Disk DescriptorFile\nversion=1\nCID=12345678\nparentCID=ffffffff\ncreateType="monolithicFlat"\nRW 16384 FLAT "selected-flat.vmdk" 0\n');
 await writeFile(extent,Buffer.alloc(8*1024*1024,0x5a));await writeFile(saved,'state reference fixture');await writeFile(other,'unrelated fixture');
 await mkdir(marker);
 const files=[cfg,disk,extent,saved,other],original=await Promise.all(files.map(sha));
 const a=await hold(extent),b=await hold(saved),c=await hold(other);
 const {CepSqlitePersistenceProvider}=await import('./stack/local-runtime/persistence/sqlite-persistence-provider.mjs');
 const {ConptyTerminalManager}=await import('./stack/local-runtime/terminal/conpty-terminal-manager.mjs');
 const {NativeApplianceProvider}=await import('./stack/local-runtime/persistence/native-appliance-provider.mjs');
 const seed=resolve('../cep-light-prior/cep.sqlite'),databasePath=join(root,'cep.sqlite'),storage=join(root,'managed');
 await mkdir(storage);assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');
 await copyFile(seed,databasePath);process.env.CEP_SQLITE_PATH=databasePath;
 db=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
 native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:()=>{throw Error('UNEXPECTED_RUN')},readRun:()=>{throw Error('UNEXPECTED_RUN')}});
 const before=db.connection.prepare('SELECT count(*) n FROM native_appliance_operations').get().n;
 const report=await native.diagnoseSourceAccess({path:cfg});
 const get=(result,p)=>result.resources.find(x=>x.path===p);
 assert.equal(report.descriptorStable,true,JSON.stringify(report));
 assert.equal(report.dependencyScope,'DECLARED_SELECTED_RESOURCE_GRAPH',JSON.stringify(report));
 assert.equal(report.resources.length,4);assert(!get(report,other));
 for(const [path,holder,kind] of [[extent,a,'MEDIA_EXTENT'],[saved,b,'SAVED_STATE']]){
  const x=get(report,path);assert(x,JSON.stringify(report));assert.equal(x.kind,kind);
  assert.equal(x.access.state,'SHARING_CONFLICT',JSON.stringify(x));
  assert.equal(x.resourceUsers.state,'OBSERVED',JSON.stringify(x));
  const owner=x.resourceUsers.processes.find(p=>p.pid===holder.pid);
  assert(owner,JSON.stringify(x));
  assert.equal(owner.identity,'PROCESS_CREATION_MATCHED',JSON.stringify(owner));
  assert(owner.executable);assert(/^\d+$/.test(owner.creationIdentity));
  assert(!x.resourceUsers.processes.some(p=>p.pid===c.pid));assert.equal(x.staleLockEstablished,false);
 }
 assert.equal(get(report,extent).advisoryMarker.path,marker);
 assert.equal(get(report,disk).access.state,'READ_SHARE_AVAILABLE_AT_OBSERVATION');
 assert.equal(report.custodyHeld,false);
 await release(a);
 const second=await native.diagnoseSourceAccess({path:cfg});
 assert.equal(get(second,extent).access.state,'READ_SHARE_AVAILABLE_AT_OBSERVATION');
 assert.equal(get(second,extent).advisoryMarker.ownership,'NOT_ESTABLISHED');
 assert.equal(get(second,saved).access.state,'SHARING_CONFLICT');
 assert.equal(second.staleLockEstablished,false);
 await release(b);await release(c);
 const third=await native.diagnoseSourceAccess({path:cfg});
 assert(third.resources.every(x=>x.access.state==='READ_SHARE_AVAILABLE_AT_OBSERVATION'));
 assert.equal(third.custodyHeld,false);assert.equal(third.staleLockEstablished,false);
 assert((await stat(marker)).isDirectory());
 assert.deepEqual(await Promise.all(files.map(sha)),original);
 assert.equal(db.connection.prepare('SELECT count(*) n FROM native_appliance_operations').get().n,before);
 assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');
 console.log('PASS_ACTUAL_WINDOWS_SHARE_AND_RESTART_MANAGER',JSON.stringify({source:'9ff1ddcf5b0a3f0d885db31a31cab9e5640ddf6e',actualWindowsFileHandles:true,actualRestartManager:true,exactExtentAndSavedState:true,processCreationMatched:true,unrelatedHolderExcluded:true,readShareRecoveryObserved:true,markerPreserved:true,noStaleInference:true,sourceBytesUnchanged:true,officialIsolatedSqliteReadOnly:true,scope:'selected descriptor and declared VMDK extent metadata; not vendor VM runtime'}));
}finally{
 for(const child of holders)if(child.exitCode===null&&child.signalCode===null){child.stdin.end();await once(child,'exit').catch(()=>{});}
 if(native)await native.shutdown().catch(()=>{});if(terminal)await terminal.shutdown().catch(()=>{});if(db)db.close();
 await rm(root,{recursive:true,force:true,maxRetries:3});
}
