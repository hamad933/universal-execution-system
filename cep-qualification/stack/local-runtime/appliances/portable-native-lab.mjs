import {createHash} from 'node:crypto';
import {readFile,realpath,stat} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {selectedLocalPath} from './local-path-custody.mjs';

export const portableLabSchema='cep.native-lab.qemu.v1';
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/.test(value);
const text=value=>typeof value==='string'&&Boolean(value.trim())&&value.length<=180&&!/[\u0000-\u001f]/.test(value);
export const portableDiskName=(device,slot)=>'device-'+device+'-disk-'+slot+'.qcow2';
const invalid=()=>Error('APPLIANCE_PORTABLE_LAB_MANIFEST_INVALID');

export function portableQemuProfile(specification,diskCount){
  if(!record(specification))throw invalid();
  const {cpus,memMiB,nic,firmware,diskWiring}=specification;
  if(!Number.isSafeInteger(cpus)||cpus<1||cpus>256||!Number.isSafeInteger(memMiB)||memMiB<16||memMiB>1048576||
      firmware!=='bios'||!['e1000','rtl8139','virtio-net-pci','ne2k_pci'].includes(nic))throw invalid();
  if(!Array.isArray(specification.ports)||specification.ports.length>32)throw invalid();
  const ports=specification.ports.map((port,index)=>{
    if(!record(port)||port.id!=='eth'+index||port.adapter!==0||port.port!==index||(port.medium&&port.medium!=='ethernet'))throw invalid();
    return {id:port.id,adapter:0,port:index,label:port.id};
  });
  if(diskWiring!=null&&(!Array.isArray(diskWiring)||diskWiring.length!==diskCount))throw invalid();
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
  return {cpus,memMiB,nic,firmware,ports,limitations:[],...(wiring?{diskWiring:wiring}:{})};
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
    const identity={id:row.id,name:row.name,sourceProfileId:row.sourceProfileId,sourceProfileRevision:row.sourceProfileRevision,specification,disks};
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
  return {format:'cep-native-lab',file,manifestDigest,bundle,requiresManaged:true};
}
