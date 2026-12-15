import {W03LabDomain,type PortableNativeLabSource} from './labs/domain.js';
import {DomainWorkingStateClient} from './persistence/domain-state-client.js';

export interface PortableNativeLabImport extends PortableNativeLabSource {
  title:string;
  devices:{id:string;name:string;profileId:string}[];
}

export async function commitPortableNativeLab(receipt:PortableNativeLabImport,operationId:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(operationId+'\n'+receipt.manifestDigest));
  const id='portable-lab-'+Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  const persistence=new DomainWorkingStateClient('labs');
  const prior=await persistence.read(id);
  const matches=state=>state?.definition?.portableNative?.manifestDigest===receipt.manifestDigest&&
    receipt.devices.every(device=>state.definition.tasks.some(task=>task.id===device.id&&task.nativeApplianceProfileId===device.profileId));
  if(prior.payload){
    if(!matches(prior.payload))throw Error('APPLIANCE_PORTABLE_LAB_AUTHORED_IDENTITY_CONFLICT');
    return {id,revision:prior.revision,reused:true};
  }
  const {manifestDigest,source,links}=receipt;
  const lab=new W03LabDomain({persistence,definition:{id,revision:'1',title:receipt.title,environment:{capabilities:[]},
    tasks:[],dependencies:[],portableNative:{manifestDigest,source,links}}});
  const coordinates=new Map(receipt.devices.map((device,index)=>[device.id,{x:180+(index%3)*260,y:150+Math.floor(index/3)*160}]));
  lab.creationPosition=deviceId=>coordinates.get(deviceId);
  for(const device of receipt.devices)lab.author({op:'addTask',task:{id:device.id,title:device.name,nodeType:'device',runtimeRole:'device',
    deviceType:'network-device',nativeApplianceProfileId:device.profileId,validation:'UNBOUND'}});
  if((await lab.saveDraft(id)).persisted!==true)throw Error('APPLIANCE_PORTABLE_LAB_PROVIDER_COMMIT_REQUIRED');
  const readback=await persistence.read(id);
  if(!matches(readback.payload))throw Error('APPLIANCE_PORTABLE_LAB_READBACK_MISMATCH');
  return {id,revision:readback.revision,reused:false};
}
