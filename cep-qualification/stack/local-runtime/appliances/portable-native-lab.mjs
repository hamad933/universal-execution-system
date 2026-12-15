import {createHash} from 'node:crypto';
import {lstat,open,readFile,realpath,stat,mkdir,link,unlink,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {legacyQemuPcProfile,ovmfFirmware} from './engine-tools.mjs';
import {dirname,join} from 'node:path';
import {selectedLocalPath} from './local-path-custody.mjs';

export const portableLabSchema='cep.native-lab.qemu.v1';
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/.test(value);
const text=value=>typeof value==='string'&&Boolean(value.trim())&&value.length<=180&&!/[\u0000-\u001f]/.test(value);
export const portableDiskName=(device,slot)=>'device-'+device+'-disk-'+slot+'.qcow2';
export const portableFirmwareName=device=>'device-'+device+'-uefi-vars.fd';
const invalid=()=>Error('APPLIANCE_PORTABLE_LAB_MANIFEST_INVALID');

export function portableQemuProfile(specification,diskCount){
  if(!record(specification))throw invalid();
  const {cpus,memMiB,nic,firmware,diskWiring,hardwarePreset}=specification;
  if(!Number.isSafeInteger(cpus)||cpus<1||cpus>256||!Number.isSafeInteger(memMiB)||memMiB<16||memMiB>1048576||
      !['bios','uefi'].includes(firmware)||!['e1000','rtl8139','virtio-net-pci','ne2k_pci'].includes(nic))throw invalid();
  if(!Array.isArray(specification.ports)||specification.ports.length>32)throw invalid();
  const ports=specification.ports.map((port,index)=>{
    if(!record(port)||port.id!=='eth'+index||port.adapter!==0||port.port!==index||(port.medium&&port.medium!=='ethernet'))throw invalid();
    return {id:port.id,adapter:0,port:index,label:port.id};
  });
  if(diskWiring!=null&&(!Array.isArray(diskWiring)||diskWiring.length!==diskCount))throw invalid();
  if(hardwarePreset!==undefined&&(hardwarePreset!==legacyQemuPcProfile||firmware!=='bios'||diskCount!==1||diskWiring!=null))throw invalid();
  const addresses=new Set();
  const wiring=diskWiring?.map(entry=>{
    if(!record(entry))throw invalid();
    const {bus,controller,target,model}=entry;
    const key=[bus,controller,target].join(':');
    if(!Number.isSafeInteger(controller)||controller<0||!Number.isSafeInteger(target)||target<0||addresses.has(key)||
        !(bus==='ide'&&controller<2&&target<2||bus==='scsi'&&model==='lsilogic'&&controller<4&&target<7))throw invalid();
    addresses.add(key);
    return {bus,controller,target,...(bus==='scsi'?{model}:{})};
  });
  return {cpus,memMiB,nic,firmware,ports,limitations:[],...(wiring?{diskWiring:wiring}:{}),...(hardwarePreset?{hardwarePreset}:{})};
}

const firmwareError=()=>Error('APPLIANCE_PORTABLE_LAB_FIRMWARE_STATE_CHANGED');
const firmwareIdentity=state=>{
  if(!record(state)||!sha(state.digest)||!sha(state.codeDigest)||!sha(state.templateDigest)||
      !Number.isSafeInteger(state.bytes)||state.bytes<4096||state.bytes>4194304||state.bytes%4096)throw invalid();
  return {digest:state.digest,bytes:state.bytes,codeDigest:state.codeDigest,templateDigest:state.templateDigest};
};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const identity=info=>[info.dev,info.ino,info.size,info.mtimeMs,info.ctimeMs].join(':');
async function readExactFirmwareFile(path,size){
  const before=await lstat(path).catch(cause=>{if(cause.code==='ENOENT')throw firmwareError();throw cause;});
  if(!before.isFile()||before.size!==size||await realpath(path)!==path)throw firmwareError();
  const handle=await open(path,'r');
  try{
    // Windows path stat and handle stat do not always expose the same
    // device/file identifiers. Compare each observation within its own route,
    // and independently prove the selected path yields the exact same bytes.
    const opened=await handle.stat();
    if(!opened.isFile()||opened.size!==size)throw firmwareError();
    const bytes=await handle.readFile();
    const selected=await readFile(path);
    if(bytes.length!==size||!bytes.equals(selected)||identity(await handle.stat())!==identity(opened)||
        identity(await lstat(path))!==identity(before)||await realpath(path)!==path)throw firmwareError();
    return bytes;
  }finally{await handle.close();}
}
export function firmwarePin(pair,seed){
  return JSON.stringify({code:pair.code.digest,variables:pair.variables.digest,...(seed?{seed:seed.digest}:{})});
}
export function assertPortableFirmwarePair(state,pair){
  const receipt=firmwareIdentity(state);
  if(receipt.codeDigest!==pair.code.digest||receipt.templateDigest!==pair.variables.digest||
      receipt.bytes!==pair.variables.bytes)throw Error('APPLIANCE_PORTABLE_LAB_FIRMWARE_PAIR_MISMATCH');
  return receipt;
}
export async function capturePortableFirmware(cwd,device,seed=null){
  const pair=await ovmfFirmware();
  if(seed)assertPortableFirmwarePair(seed,pair);
  const pin=firmwarePin(pair,seed),pinFile=join(cwd,'uefi-firmware.json');
  if(await realpath(cwd)!==cwd||
      (await readExactFirmwareFile(pinFile,Buffer.byteLength(pin))).toString('utf8')!==pin)throw firmwareError();
  const data=await readExactFirmwareFile(join(cwd,'uefi-vars.fd'),pair.variables.bytes);
  return {state:{file:portableFirmwareName(device),digest:hash(data),bytes:data.length,
    codeDigest:pair.code.digest,templateDigest:pair.variables.digest},data};
}
export async function readPortableFirmwareBytes(directory,state){
  const receipt=firmwareIdentity(state);
  const data=await readExactFirmwareFile(join(directory,state.file),receipt.bytes);
  if(hash(data)!==receipt.digest)throw firmwareError();
  return data;
}
async function firmwareSeedDirectory(root,create=false){
  const directory=join(root,'firmware-seeds');
  if(await realpath(root)!==root)throw firmwareError();
  if(create)await mkdir(directory,{recursive:true});
  if(!(await lstat(directory)).isDirectory()||await realpath(directory)!==directory)throw firmwareError();
  return directory;
}
export async function stagePortableFirmwareSeed(directory,state,root,rootId){
  const receipt=assertPortableFirmwarePair(state,await ovmfFirmware());
  const data=await readPortableFirmwareBytes(directory,state);
  const target=join(await firmwareSeedDirectory(root,true),receipt.digest+'.fd');
  const temporary=target+'.'+randomUUID()+'.tmp';
  try{
    await writeFile(temporary,data,{flag:'wx',flush:true});
    try{await link(temporary,target);}catch(cause){if(cause.code!=='EEXIST')throw cause;}
    if(hash(await readExactFirmwareFile(target,receipt.bytes))!==receipt.digest)throw firmwareError();
  }finally{await unlink(temporary).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});}
  return {rootId,...receipt};
}
export async function readManagedFirmwareSeed(root,rootId,seed){
  if(!record(seed)||seed.rootId!==rootId)throw firmwareError();
  const receipt=assertPortableFirmwarePair(seed,await ovmfFirmware());
  const target=join(await firmwareSeedDirectory(root),receipt.digest+'.fd');
  const data=await readExactFirmwareFile(target,receipt.bytes);
  if(hash(data)!==receipt.digest)throw firmwareError();
  return {...receipt,data};
}

function reviewTopology(bundle){
  if(!record(bundle))throw invalid();
  const {source,title,devices,links}=bundle;
  if(bundle.schema!==portableLabSchema||!text(title)||!record(source)||!validId(source.runId)||!validId(source?.definitionId)||!validId(source?.definitionRevision)||
      (typeof source.definitionDigest!=='string'||!/^sha256:[a-f0-9]{64}$/.test(source.definitionDigest))||!Array.isArray(devices)||!devices.length||devices.length>64||
      !Array.isArray(links)||links.length>128)throw invalid();
  const byId=new Map();
  const reviewedDevices=devices.map((row,device)=>{
    if(!record(row)||!validId(row.id)||byId.has(row.id)||!text(row.name)||!validId(row.sourceProfileId)||!sha(row.sourceProfileRevision)||
        !Array.isArray(row.disks)||!row.disks.length||row.disks.length>8)throw invalid();
    const specification=portableQemuProfile(row.specification,row.disks.length);
    const disks=row.disks.map((disk,slot)=>{
      if(!record(disk)||disk.file!==portableDiskName(device,slot)||!sha(disk.digest)||!Number.isSafeInteger(disk.bytes)||disk.bytes<=0||
          !Number.isSafeInteger(disk.virtual)||disk.virtual<=0)throw invalid();
      return {file:disk.file,digest:disk.digest,bytes:disk.bytes,virtual:disk.virtual};
    });
    let firmwareState;
    if(specification.firmware==='uefi'){
      if(!record(row.firmwareState)||row.firmwareState.file!==portableFirmwareName(device))throw invalid();
      firmwareState={file:row.firmwareState.file,...firmwareIdentity(row.firmwareState)};
    }else if(row.firmwareState!==undefined)throw invalid();
    const identity={id:row.id,name:row.name,sourceProfileId:row.sourceProfileId,sourceProfileRevision:row.sourceProfileRevision,specification,disks,
      ...(firmwareState?{firmwareState}:{})};
    byId.set(row.id,identity);
    return identity;
  });
  const occupied=new Set(),linkIds=new Set();
  const reviewedLinks=links.map(link=>{
    if(!record(link)||!validId(link.sourceLinkId)||linkIds.has(link.sourceLinkId)||!Array.isArray(link.endpoints)||link.endpoints.length!==2)throw invalid();
    linkIds.add(link.sourceLinkId);
    const endpoints=link.endpoints.map(entry=>{
      if(!record(entry)||!validId(entry.nodeId)||!validId(entry.portId))throw invalid();
      const {nodeId,portId}=entry;
      const endpoint=nodeId+'/'+portId;
      if(occupied.has(endpoint)||!byId.get(nodeId)?.specification.ports.some(port=>port.id===portId))throw invalid();
      occupied.add(endpoint);
      return {nodeId,portId};
    });
    return {sourceLinkId:link.sourceLinkId,endpoints};
  });
  return {schema:portableLabSchema,source:{runId:source.runId,definitionId:source.definitionId,definitionRevision:source.definitionRevision,
    definitionDigest:source.definitionDigest},title,devices:reviewedDevices,links:reviewedLinks};
}

export async function readPortableLab(path){
  const file=await selectedLocalPath(path,'APPLIANCE_PORTABLE_LAB_PATH_CHANGED'),root=dirname(file);
  const info=await stat(file);
  if(!info.isFile()||info.size>1024*1024)throw invalid();
  const body=(await readFile(file,'utf8')).replace(/^\uFEFF/,'');
  const manifestDigest=createHash('sha256').update(body).digest('hex');
  let parsed;
  try{parsed=JSON.parse(body);}catch(cause){if(cause instanceof SyntaxError)throw invalid();throw cause;}
  const bundle=reviewTopology(parsed);
  for(const disk of bundle.devices.flatMap(device=>device.disks)){
    const local=join(root,disk.file);
    const observed=await stat(local).catch(cause=>{
      if(cause.code==='ENOENT')throw Error('APPLIANCE_PORTABLE_LAB_DISK_MISSING:'+disk.file);
      throw cause;
    });
    if(!observed.isFile()||observed.size!==disk.bytes||await realpath(local)!==local)throw Error('APPLIANCE_PORTABLE_LAB_DISK_CHANGED:'+disk.file);
  }
  for(const device of bundle.devices){
    if(device.firmwareState)await readPortableFirmwareBytes(root,device.firmwareState);
  }
  return {format:'cep-native-lab',file,manifestDigest,bundle,requiresManaged:true};
}
