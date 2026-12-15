import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync,realpathSync,existsSync} from 'node:fs';
import {stat,readFile,writeFile,mkdir,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {createSocket} from 'node:dgram';
import {inspectImport,selectGns3Device,stageImport,stageIndependentQemuCopy} from './stack/local-runtime/appliances/catalog-import.mjs';
import {readPortableLab,portableQemuProfile,portableDiskName} from './stack/local-runtime/appliances/portable-native-lab.mjs';
import {EthernetFabric} from './stack/local-runtime/appliances/ethernet-fabric.mjs';
import {runTool,ovmfFirmware} from './stack/local-runtime/appliances/engine-tools.mjs';
import {startEngine} from './stack/local-runtime/appliances/native-engine.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
const source='b9a4596268b063884cf975b14d2b4ee4b37edcad';
const sha=b=>createHash('sha256').update(b).digest('hex');
const md5=b=>createHash('md5').update(b).digest('hex');
const pass=(name,receipt)=>console.log('PASS_EVENT234_'+name,JSON.stringify({source,...receipt}));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const signal=()=>new AbortController().signal;
export function vmxFixture(dir){
 mkdirSync(dir,{recursive:true});
 const path=join(dir,'fixture.vmx');
 writeFileSync(join(dir,'disk.vmdk'),Buffer.alloc(4096,1));writeFileSync(join(dir,'fixture.vmss'),Buffer.from('synthetic saved-state locator only'));
 writeFileSync(path,'displayName = "UES Synthetic VM"\nmemsize = "128"\nnumvcpus = "1"\nfirmware = "bios"\nscsi0.virtualDev = "lsilogic"\nscsi0:0.fileName = "disk.vmdk"\nscsi0:0.present = "TRUE"\ncheckpoint.vmState = "fixture.vmss"\nethernet0.present = "TRUE"\n');
 return path;
}
export function portableFixture(dir,contents=null,virtual=1048576){
 mkdirSync(dir,{recursive:true});const requestedDir=dir;dir=realpathSync.native(dir);
 const diskPaths=[],devices=[];
 for(let i=0;i<2;i++){
  const file=portableDiskName(i,0),path=join(dir,file),bytes=contents?.[i]??Buffer.alloc(4096,i+1);writeFileSync(path,bytes);diskPaths.push(path);
  devices.push({id:'node-'+(i+1),name:'Test device '+(i+1),sourceProfileId:'source-'+(i+1),sourceProfileRevision:'a'.repeat(64),specification:{cpus:1,memMiB:128,nic:'e1000',firmware:'bios',ports:[{id:'eth0',adapter:0,port:0},{id:'eth1',adapter:0,port:1}],diskWiring:[{bus:'ide',controller:0,target:0}]},disks:[{file,digest:sha(bytes),bytes:bytes.length,virtual}]});
 }
 const body={schema:'cep.native-lab.qemu.v1',source:{runId:'RUN-ues-fixture',definitionId:'LAB-ues-fixture',definitionRevision:'1',definitionDigest:'sha256:'+'b'.repeat(64)},title:'UES Portable Lab',devices,links:[{sourceLinkId:'link-1',endpoints:[{nodeId:'node-1',portId:'eth0'},{nodeId:'node-2',portId:'eth0'}]}]};
 const path=join(dir,'fixture.cep-lab.json'),text=JSON.stringify(body);writeFileSync(path,text);
 return {path,requestedPath:join(requestedDir,'fixture.cep-lab.json'),body,diskPaths,manifestDigest:sha(text)};
}
async function network(root){
 const fabric=new EthernetFabric(),sockets=[],ports=[],seen=[];
 async function engine(id,medium='ethernet'){
  const p=await fabric.reserve(id,'p',medium);ports.push(p);await fabric.releaseReservation(p);const s=createSocket('udp4'),q=[];sockets.push(s);seen.push(q);s.on('message',b=>q.push(Buffer.from(b)));s.bind(p.enginePort,'127.0.0.1');await once(s,'listening');return {p,s,q};
 }
 const send=(a,frame,p=a.p)=>new Promise((ok,fail)=>a.s.send(frame,p.fabricPort,'127.0.0.1',e=>e?fail(e):ok()));
 const wait=async predicate=>{for(let i=0;i<50;i++){if(predicate())return;await sleep(20);}throw Error('NETWORK_WITNESS_TIMEOUT')};
 const ep=(x,mode='transparent',vlan=0)=>({id:x.p.id,vlanMode:mode,vlan});
 try{
  const a=await engine('a'),b=await engine('b'),c=await engine('c'),serialA=await engine('s1','serial'),serialB=await engine('s2','serial');
  fabric.setLink({id:'switch',kind:'switch',endpoints:[ep(a,'access',10),ep(b,'trunk'),ep(c,'access',20)]});
  const frame=Buffer.from('ffffffffffff0200000000010800'+'42'.repeat(46),'hex'),tag=Buffer.concat([frame.subarray(0,12),Buffer.from('8100000a','hex'),frame.subarray(12)]);
  const cap=join(root,'network.pcap');await fabric.startCapture('switch',cap,8192);
  await send(a,frame);await wait(()=>b.q.length===1);assert.deepEqual(b.q[0],tag);assert.equal(c.q.length,0);
  await send(c,frame,a.p);await sleep(100);assert.equal(b.q.length,1,'wrong UDP source must not be forwarded');
  await send(b,tag);await wait(()=>a.q.length===1);assert.deepEqual(a.q[0],frame);assert.equal(c.q.length,0);
  const receipt=await fabric.stopCapture('switch');assert.equal(receipt.packets,2);const pcap=await readFile(cap);assert.equal(pcap.subarray(0,4).toString('hex'),'d4c3b2a1');
  assert.throws(()=>fabric.setLink({id:'dup',kind:'cable',endpoints:[ep(a),ep(c)]}),/APPLIANCE_PORT_ALREADY_CONNECTED/);
  await fabric.removeLink('switch');await send(a,frame);await sleep(100);assert.equal(b.q.length,1);
  fabric.setLink({id:'wire',kind:'cable',endpoints:[ep(a),ep(b)]});await send(a,tag);await wait(()=>b.q.length===2);assert.deepEqual(b.q[1],tag);
  fabric.setLink({id:'serial',kind:'cable',medium:'serial',endpoints:[ep(serialA),ep(serialB)]});const packet=Buffer.from([0x7e,0,255,2,0x7e]);await send(serialA,packet);await wait(()=>serialB.q.length===1);assert.deepEqual(serialB.q[0],packet);
  await assert.rejects(fabric.startCapture('serial',join(root,'serial.pcap'),4096),/APPLIANCE_CAPTURE_SERIAL_FORMAT_UNAVAILABLE/);
  await fabric.removeLink('serial');await send(serialA,packet);await sleep(100);assert.equal(serialB.q.length,1);
  pass('REAL_UDP_FABRIC',{vlanTag:true,accessStrip:true,wrongSourceRejected:true,isolation:true,pcapPackets:receipt.packets,transparentTagPreserved:true,serialBytes:packet.length,serialCaptureRejected:true,disconnect:true});
 }finally{await fabric.shutdown();for(const s of sockets)try{s.close()}catch{}}
}
async function descriptor(root){
 const vmx=vmxFixture(join(root,'vm'));
 const plan=await inspectImport(vmx);assert.equal(plan.sourceState.savedState,'REFERENCED_FILE_PRESENT');assert.equal(plan.sourceState.executionStateTransfer,false);assert.equal(plan.sourceState.route,'INDEPENDENT_DISK_COPY');assert.equal(plan.profile.diskWiring[0].model,'lsilogic');
 mkdirSync(vmx+'.lck');const locked=await inspectImport(vmx);assert.equal(locked.sourceState.route,'RESOLVE_SELECTED_SOURCE_LOCK');assert.equal(locked.sourceState.locks.length,1);rmSync(vmx+'.lck',{recursive:true});rmSync(join(root,'vm','fixture.vmss'));const missing=await inspectImport(vmx);assert.equal(missing.sourceState.savedState,'REFERENCED_FILE_MISSING');
 const portability=portableFixture(join(root,'portable'));console.log('EVENT234_PATH_IDENTITY',JSON.stringify({tmp:tmpdir(),requested:portability.requestedPath,canonical:portability.path,asyncCanonical:await realpath(portability.path),syncCanonical:realpathSync(portability.path)}));const read=await readPortableLab(portability.path);assert.equal(read.manifestDigest,portability.manifestDigest);assert.equal(read.bundle.devices.length,2);assert.equal(read.bundle.links.length,1);
 const invalid=structuredClone(portability.body);invalid.links.push({sourceLinkId:'link-2',endpoints:invalid.links[0].endpoints});writeFileSync(portability.path,JSON.stringify(invalid));await assert.rejects(readPortableLab(portability.path),/APPLIANCE_PORTABLE_LAB_MANIFEST_INVALID/);
 invalid.links.pop();invalid.devices[0].disks[0].file='../device-0-disk-0.qcow2';writeFileSync(portability.path,JSON.stringify(invalid));await assert.rejects(readPortableLab(portability.path),/APPLIANCE_PORTABLE_LAB_MANIFEST_INVALID/);
 writeFileSync(portability.path,JSON.stringify(portability.body));rmSync(portability.diskPaths[0]);await assert.rejects(readPortableLab(portability.path),/APPLIANCE_PORTABLE_LAB_DISK_MISSING/);
 const gns=join(root,'gns3'),node='11111111-1111-4111-8111-111111111111',peer='22222222-2222-4222-8222-222222222222';
 const media=join(gns,'project-files','images','test.image'),config=join(gns,'project-files','dynamips',node,'configs','i0_startup-config.cfg');mkdirSync(join(gns,'project-files','images'),{recursive:true});mkdirSync(join(gns,'project-files','dynamips',node,'configs'),{recursive:true});
 const bytes=Buffer.alloc(64,1);bytes.set([0x7f,0x45,0x4c,0x46,1,2],0);writeFileSync(media,bytes);const cfg=Buffer.from('hostname UESFIXTURE\n');writeFileSync(config,cfg);
 const project=join(gns,'fixture.gns3');const body={project_id:'project-ues',name:'Synthetic c7200 descriptor',topology:{nodes:[{node_id:node,name:'Fixture router',node_type:'dynamips',properties:{platform:'c7200',npe:'npe-400',midplane:'vxr',slot0:'C7200-IO-2FE',slot1:'PA-8T',ram:128,nvram:256,image:'test.image',image_md5sum:md5(bytes),dynamips_id:0}},{node_id:peer,name:'Peer',node_type:'vpcs',properties:{}}],links:[{link_id:'link-1',nodes:[{node_id:node,adapter_number:1,port_number:0},{node_id:peer,adapter_number:0,port_number:0}]}]}};
 writeFileSync(project,JSON.stringify(body));const preview=await inspectImport(project,{},signal());const selected=await selectGns3Device(preview,{sourceNodeId:node,projectRevision:preview.revision},signal());assert.equal(selected.profile.platform,'7200');assert.equal(selected.profile.ports.filter(p=>p.medium==='serial').length,8);assert.deepEqual(selected.expectedAssets,[sha(bytes),sha(cfg)]);
 await assert.rejects(selectGns3Device(preview,{sourceNodeId:node,projectRevision:'stale'},signal()),/GNS3_PROJECT_SOURCE_REVISION_CHANGED/);
 const storage=join(root,'gns-storage');mkdirSync(storage);const assets=await stageImport(selected,{root:storage,rootId:randomUUID(),managed:true,signal:signal(),operationId:'ues-c7200-fixture'});assert.equal(assets.length,2);assert.equal(assets[1].format,'ios-startup');assert.equal(sha(readFileSync(media)),sha(bytes));assert.equal(sha(readFileSync(config)),sha(cfg));assert.equal(sha(readFileSync(join(storage,assets[1].locator))),sha(cfg));
 writeFileSync(media,Buffer.alloc(64,3));const bad=await inspectImport(project,{},signal());assert.equal(bad.project.nodes[0].dependencies.find(x=>x.kind==='media').reason,'GNS3_DECLARED_MEDIA_CHECKSUM_MISMATCH');
 await assert.rejects(selectGns3Device(bad,{sourceNodeId:node,projectRevision:bad.revision},signal()),/GNS3_NATIVE_DEVICE_DEPENDENCIES_UNAVAILABLE/);
 pass('DESCRIPTOR_AND_C7200_CUSTODY',{vmxSavedState:true,vmxLock:true,vmxMissingState:true,portablePreview:true,portableTopologyAndPathNegatives:true,missingDisk:true,c7200SerialPorts:8,selectedImageAndStartupCopies:2,staleRevisionRejected:true,md5MismatchRejected:true,donorsUnchangedBeforeIntentionalTamper:true,scope:'synthetic descriptor and data custody; no IOS boot'});
}
async function qemu(root){
 const tool=process.env.CEP_QEMU_IMG;assert(tool&&existsSync(tool),'QEMU_IMG_PREREQUISITE_MISSING');
 const version=(await runTool(tool,['--version'])).stdout.split(/\r?\n/)[0];const input=join(root,'qemu-input');mkdirSync(input);const raw=join(input,'disk.raw');const rawBytes=Buffer.alloc(1048576);rawBytes.write('CEP_SYNTHETIC_DATA_MARKER',4096);writeFileSync(raw,rawBytes);
 const base=join(input,'base.qcow2');await runTool(tool,['convert','-f','raw','-O','qcow2',raw,base]);
 const overlay=join(input,'overlay.qcow2');await runTool(tool,['create','-f','qcow2','-F','qcow2','-b','base.qcow2',overlay],{cwd:input});const storage=join(root,'qemu-storage');mkdirSync(storage);const before=[sha(readFileSync(base)),sha(readFileSync(overlay))];
 const plan=await inspectImport(overlay);const [asset]=await stageImport(plan,{root:storage,rootId:randomUUID(),managed:true,signal:signal(),operationId:'ues-chain-fixture'});assert.equal(asset.virtual,1048576);assert.equal(asset.source.chain.length,2);const target=join(storage,asset.locator);const info=JSON.parse((await runTool(tool,['info','--output=json',target])).stdout);assert(!info['backing-filename']);await runTool(tool,['compare','-f','qcow2','-F','qcow2',overlay,target]);assert.deepEqual([sha(readFileSync(base)),sha(readFileSync(overlay))],before);
 const snap='cep-'+'1'.repeat(32);await runTool(tool,['snapshot','-c',snap,overlay]);const flat=join(root,'flat.qcow2');const result=await stageIndependentQemuCopy({overlay,base,destination:flat,virtual:1048576,snapshot:snap,signal:signal()});assert.equal(result.virtual,1048576);assert.equal(result.digest,sha(readFileSync(flat)));await runTool(tool,['compare','-f','qcow2','-F','qcow2',overlay,flat]);await assert.rejects(stageIndependentQemuCopy({overlay,base,destination:join(root,'bad.qcow2'),virtual:1048576,snapshot:'cep-'+'2'.repeat(32),signal:signal()}),/APPLIANCE_DISK_SNAPSHOT_SOURCE_MISMATCH/);
 pass('REAL_QEMU_IMAGE_CHAIN_AND_CHECKPOINT',{version,virtual:asset.virtual,independent:true,chain:asset.source.chain.length,checkpoint:snap,donorsUnchangedOnImport:true,wrongCheckpointRejected:true});
 const system=process.env.CEP_QEMU_SYSTEM;assert(system&&existsSync(system),'QEMU_SYSTEM_PREREQUISITE_MISSING');
 // Original, benign 16-bit BIOS boot fixture. It initializes COM1 and prints a fixed marker.
 const marker='CEP_EVENT234_BOOT_OK\r\n',code=[0xfa,0x31,0xc0,0x8e,0xd8,0x8e,0xd0,0xbc,0x00,0x7c,0xfb];
 const out=(port,value)=>code.push(0xba,port&255,port>>8,0xb0,value,0xee);
 out(0x3f9,0);out(0x3fb,0x80);out(0x3f8,1);out(0x3f9,0);out(0x3fb,3);out(0x3fa,0xc7);out(0x3fc,0x0b);
 const printStart=code.length;
 for(const byte of Buffer.from(marker)){code.push(0xba,0xfd,0x03,0xec,0xa8,0x20,0x74,0xfb);out(0x3f8,byte);}
 code.push(0xb4,0x86,0xb9,0x0f,0x00,0xba,0x40,0x42,0xcd,0x15);const rel=printStart-(code.length+3);code.push(0xe9,rel&255,(rel>>8)&255);
 assert(code.length<510);const boot=Buffer.alloc(1048576);Buffer.from(code).copy(boot);boot[510]=0x55;boot[511]=0xaa;
 const bootRaw=join(input,'boot.raw'),bootDisk=join(input,'boot.qcow2');writeFileSync(bootRaw,boot);await runTool(tool,['convert','-f','raw','-O','qcow2',bootRaw,bootDisk]);const beforeBoot=sha(readFileSync(bootDisk));
 const terminal=new ConptyTerminalManager({archiveRoot:join(root,'boot-transcript')}),fabric=new EthernetFabric();let live;
 try{
  const epoch=randomUUID();live=await startEngine({instance:{id:'synthetic-boot',run_id:'RUN-synthetic',node_id:'node-synthetic',name:'Synthetic BIOS marker'},engine:'qemu',specification:{cpus:1,memMiB:128,nic:'e1000',firmware:'bios',ports:[],limitations:[],diskWiring:[{bus:'ide',controller:0,target:0}]},root:storage,assets:[{format:'qcow2',path:bootDisk}],terminal,fabric,epoch});
  assert.equal((await live.qmp.call('query-uuid')).UUID,epoch);
  let text='',cursor=0;for(let i=0;i<150&&!text.includes('CEP_EVENT234_BOOT_OK');i++){const r=terminal.output(live.session.id,cursor);text+=Buffer.from(r.dataBase64,'base64').toString('utf8');cursor=r.nextCursor;await sleep(100);}
  assert(text.includes('CEP_EVENT234_BOOT_OK'),'SYNTHETIC_GUEST_SERIAL_MARKER_MISSING');
  await live.qmp.call('stop');assert.equal((await live.qmp.call('query-status')).running,false);await live.qmp.call('cont');assert.equal((await live.qmp.call('query-status')).running,true);
  await live.qmp.call('quit').catch(()=>{});await Promise.race([live.stopped,sleep(5000)]);assert(live.child.exitCode!==null||live.child.signalCode!==null,'QEMU_STOP_UNCONFIRMED');
  assert.equal(sha(readFileSync(bootDisk)),beforeBoot);
  pass('REAL_QEMU_ENGINE_SYNTHETIC_BOOT',{version,epoch,serialMarker:true,paused:true,resumed:true,stopped:true,baseUnchanged:true,scope:'actual CEP startEngine QEMU BIOS fixture, no proprietary guest'});
 }finally{if(live?.child.exitCode===null&&live.child.signalCode===null)live.child.kill();await terminal.shutdown().catch(()=>{});await fabric.shutdown();}

}
async function main(){const phase=process.argv[2],root=await realpath(mkdtempSync(join(realpathSync(tmpdir()),'CEP234_COMPONENT_')));const timeout=setTimeout(()=>{console.error('EVENT234_COMPONENT_TIMEOUT',phase);process.exit(124)},phase==='qemu'?180000:90000);
 try{if(phase==='components'){await descriptor(root);await network(root);}else if(phase==='qemu')await qemu(root);else throw Error('UNKNOWN_PHASE');clearTimeout(timeout);rmSync(root,{recursive:true,force:true,maxRetries:3});process.exit(0);}catch(e){console.error('EVENT234_COMPONENT_FAILED',phase,e.stack);clearTimeout(timeout);process.exit(1);}}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
