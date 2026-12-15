import {createHash} from 'node:crypto';
import {readFile,realpath,stat} from 'node:fs/promises';
import {dirname,isAbsolute,join,resolve} from 'node:path';

export const portableLabSchema='cep.native-lab.qemu.v1';
const sha=/^[a-f0-9]{64}$/;
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/.test(value);
const text=value=>typeof value==='string'&&Boolean(value.trim())&&value.length<=180&&!/[\u0000-\u001f]/.test(value);
export const portableDiskName=(device,slot)=>'device-'+device+'-disk-'+slot+'.qcow2';
const invalid=()=>Error('APPLIANCE_PORTABLE_LAB_MANIFEST_INVALID');

export function portableQemuProfile(specification,diskCount){
  const {cpus,memMiB,nic,firmware,diskWiring}=specification;
  if(!Number.isSafeInteger(cpus)||cpus<1||cpus>256||!Number.isSafeInteger(memMiB)||memMiB<16||memMiB>1048576||
      firmware!=='bios'||!['e1000','rtl8139','virtio-net-pci','ne2k_pci'].includes(nic))throw invalid();
  if(!Array.isArray(specification.ports)||specification.ports.length>32)throw invalid();
  const ports=specification.ports.map((port,index)=>{
    if(port.id!=='eth'+index||port.adapter!==0||port.port!==index||(port.medium&&port.medium!=='ethernet'))throw invalid();
    return {id:port.id,adapter:0,port:index,label:port.id};
  });
  if(diskWiring&&(!Array.isArray(diskWiring)||diskWiring.length!==diskCount))throw invalid();
  const addresses=new Set();
  const wiring=diskWiring?.map(({bus,controller,target,model})=>{
    const key=[bus,controller,target].join(':');
    if(!Number.isSafeInteger(controller)||controller<0||!Number.isSafeInteger(target)||target<0||addresses.has(key)||
        !(bus==='ide'&&controller<2&&target<2||bus==='scsi'&&model==='lsilogic'&&controller<4&&target<7))throw invalid();
    addresses.add(key);
    return {bus,controller,target,...(bus==='scsi'?{model}:{})};
  });
  return {cpus,memMiB,nic,firmware,ports,limitations:[],...(wiring?{diskWiring:wiring}:{})};
}

function reviewTopology(bundle){
  const {source,title,devices,links}=bundle;
  if(bundle.schema!==portableLabSchema||!text(title)||!validId(source?.runId)||!validId(source?.definitionId)||!validId(source?.definitionRevision)||
      !/^sha256:[a-f0-9]{64}$/.test(source.definitionDigest)||!Array.isArray(devices)||!devices.length||devices.length>64||
      !Array.isArray(links)||links.length>128)throw invalid();
  const byId=new Map();
  const reviewedDevices=devices.map((row,device)=>{
    if(!validId(row.id)||byId.has(row.id)||!text(row.name)||!validId(row.sourceProfileId)||!sha.test(row.sourceProfileRevision)||
        !Array.isArray(row.disks)||!row.disks.length||row.disks.length>8)throw invalid();
    const specification=portableQemuProfile(row.specification,row.disks.length);
    const disks=row.disks.map((disk,slot)=>{
      if(disk.file!==portableDiskName(device,slot)||!sha.test(disk.digest)||!Number.isSafeInteger(disk.bytes)||disk.bytes<=0||
          !Number.isSafeInteger(disk.virtual)||disk.virtual<=0)throw invalid();
      return {file:disk.file,digest:disk.digest,bytes:disk.bytes,virtual:disk.virtual};
    });
    const identity={id:row.id,name:row.name,sourceProfileId:row.sourceProfileId,sourceProfileRevision:row.sourceProfileRevision,specification,disks};
    byId.set(row.id,identity);
    return identity;
  });
  const occupied=new Set(),linkIds=new Set();
  const reviewedLinks=links.map(link=>{
    if(!validId(link.sourceLinkId)||linkIds.has(link.sourceLinkId)||!Array.isArray(link.endpoints)||link.endpoints.length!==2)throw invalid();
    linkIds.add(link.sourceLinkId);
    const endpoints=link.endpoints.map(({nodeId,portId})=>{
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
  if(typeof path!=='string'||!isAbsolute(path)||path.startsWith('\\\\'))throw Error('APPLIANCE_LOCAL_SOURCE_PATH_REQUIRED');
  const file=resolve(path),root=dirname(file);
  if(await realpath(file)!==file||await realpath(root)!==root)throw Error('APPLIANCE_PORTABLE_LAB_PATH_CHANGED');
  const info=await stat(file);
  if(!info.isFile()||info.size>1024*1024)throw invalid();
  const body=(await readFile(file,'utf8')).replace(/^\uFEFF/,'');
  const manifestDigest=createHash('sha256').update(body).digest('hex');
  const bundle=reviewTopology(JSON.parse(body));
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
