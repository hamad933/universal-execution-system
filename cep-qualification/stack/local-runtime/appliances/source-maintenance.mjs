import {createHash} from 'node:crypto';
import {readFile,stat,realpath} from 'node:fs/promises';
import {dirname,extname,isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {selectedLocalPath} from './local-path-custody.mjs';
import {runTool} from './engine-tools.mjs';
import {vmx} from './catalog-import.mjs';

const hash=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const xmlHelper=fileURLToPath(new URL('./import-descriptor.py',import.meta.url));
const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const states=new Set(['poweroff','saved','aborted','aborted-saved','running','paused','stuck','starting','stopping','saving','restoring','teleporting','live-snapshotting']);
const absent=error=>error?.code==='ENOENT'||error?.code==='ENOTDIR';
function fault(code){return Object.assign(Error(code),{code,status:409});}

async function locate(kind){
  const candidates=kind==='virtualbox'
    ?[process.env.CEP_VBOX_MANAGE,...[process.env.VBOX_MSI_INSTALL_PATH,process.env.VBOX_INSTALL_PATH].filter(Boolean).map(p=>join(p,'VBoxManage.exe')),
      ...(process.env.ProgramFiles?[join(process.env.ProgramFiles,'Oracle','VirtualBox','VBoxManage.exe')]:[])]
    :[process.env.CEP_VMRUN,...[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(p=>join(p,'VMware','VMware Workstation','vmrun.exe'))];
  for(const path of candidates.filter(Boolean)){
    if(!isAbsolute(path)||path.startsWith('\\\\'))continue;
    try{const executable=await realpath(path);if((await stat(executable)).isFile())return executable;}catch(e){if(!absent(e))throw e;}
  }
  throw fault('APPLIANCE_SOURCE_PROVIDER_NOT_INSTALLED');
}
async function selectedSource(path){
  const canonical=await selectedLocalPath(path,'APPLIANCE_SOURCE_DEFINITION_PATH_CHANGED');
  const info=await stat(canonical);
  if(!info.isFile()||info.size>4*1024*1024||!['.vbox','.vmx'].includes(extname(canonical).toLowerCase()))
    throw fault('APPLIANCE_SOURCE_DEFINITION_INVALID');
  return canonical;
}
async function savedState(path,reference){
  if(!reference)return {reference:null,status:'NONE_REFERENCED'};
  try{
    const canonical=await selectedLocalPath(resolve(dirname(path),reference),'APPLIANCE_SOURCE_STATE_PATH_CHANGED');
    const info=await stat(canonical,{bigint:true});
    if(!info.isFile())return {reference,status:'REFERENCE_UNRESOLVED'};
    return {reference,path:canonical,status:'REFERENCED_FILE_PRESENT',bytes:String(info.size),modifiedNs:String(info.mtimeNs)};
  }catch(error){return {reference,status:absent(error)?'REFERENCED_FILE_MISSING':'REFERENCE_UNRESOLVED'};}
}
async function vboxDescriptor(path,signal){
  const result=await runTool(process.env.CEP_APPLIANCE_PYTHON||'python',[xmlHelper,path,'--source-identity'],{timeout:20000,signal});
  const value=JSON.parse(result.stdout);
  if(!uuidPattern.test(value.machineId||'')||!/^[a-f0-9]{64}$/.test(value.descriptorDigest||'')||!value.topology)
    throw fault('APPLIANCE_SOURCE_DEFINITION_INVALID');
  return value;
}
function unquote(value){
  if(value.startsWith('"')&&value.endsWith('"'))return value.slice(1,-1);
  return value;
}
export function parseVBoxObservation(output){
  const fields=new Map();
  for(const line of String(output).split(/\r?\n/)){
    const i=line.indexOf('=');
    if(i<1)continue;
    const key=unquote(line.slice(0,i)),value=unquote(line.slice(i+1));
    if(!['UUID','CfgFile','VMState','VMStateChangeTime','acpi'].includes(key))continue;
    if(fields.has(key)&&fields.get(key)!==value)throw fault('APPLIANCE_SOURCE_PROVIDER_OBSERVATION_AMBIGUOUS');
    fields.set(key,value);
  }
  const machineId=(fields.get('UUID')||'').toLowerCase(),state=fields.get('VMState')||'';
  if(!uuidPattern.test(machineId)||!fields.get('CfgFile')||!state)throw fault('APPLIANCE_SOURCE_PROVIDER_OBSERVATION_INVALID');
  return {machineId,configFile:fields.get('CfgFile'),state:states.has(state)?state:'UNKNOWN',rawState:state,
    stateEpoch:fields.get('VMStateChangeTime')||null,acpi:fields.get('acpi')==='on'};
}
export function parseVmrunList(output){
  const lines=String(output).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const count=/^Total running VMs:\s*(\d+)$/i.exec(lines.shift()||'');
  if(!count||Number(count[1])!==lines.length)throw fault('APPLIANCE_SOURCE_PROVIDER_OBSERVATION_INVALID');
  return lines;
}
function observationToken(source){
  return hash([source.path,source.provider,source.machineId,source.descriptorDigest,source.mediaDigest,
    source.executable,source.version,source.runtime,source.stateEpoch,source.savedState]);
}
export async function inspectNativeSource(input,signal){
  const path=await selectedSource(input?.path),provider=extname(path).toLowerCase()==='.vbox'?'virtualbox':'vmware';
  let descriptor,source;
  if(provider==='virtualbox'){
    descriptor=await vboxDescriptor(path,signal);
    source={path,provider,machineId:descriptor.machineId,name:descriptor.name,descriptorDigest:descriptor.descriptorDigest,
      mediaDigest:hash(descriptor.topology),mediaGraph:descriptor.topology,
      savedState:await savedState(path,descriptor.savedStateReference)};
  }else{
    const bytes=await readFile(path);if(bytes.length>4*1024*1024)throw fault('APPLIANCE_SOURCE_DEFINITION_INVALID');
    descriptor=vmx(bytes.toString('utf8'));
    source={path,provider,machineId:null,name:descriptor.name??null,descriptorDigest:hash(bytes),
      mediaDigest:hash(descriptor.diskSlots),mediaGraph:{attachments:descriptor.diskSlots},
      savedState:await savedState(path,descriptor.savedStateReference)};
  }
  Object.assign(source,{runtime:'UNOBSERVED',stateEpoch:null,executable:null,version:null,providerStatus:'UNAVAILABLE',
    shutdownConsistency:'NOT_ESTABLISHED',lockOwnership:'NOT_ESTABLISHED',providerBinding:'NOT_ESTABLISHED'});
  try{
    const executable=await locate(provider);source.executable=executable;
    if(provider==='virtualbox'){
      source.version=(await runTool(executable,['--version'],{timeout:5000,signal})).stdout.trim();
      const result=await runTool(executable,['showvminfo',source.machineId,'--machinereadable'],{timeout:15000,signal});
      const actual=parseVBoxObservation(result.stdout);
      if(actual.machineId!==source.machineId||await selectedLocalPath(actual.configFile,'APPLIANCE_SOURCE_PROVIDER_PATH_CHANGED')!==path)
        throw fault('APPLIANCE_SOURCE_PROVIDER_IDENTITY_CHANGED');
      const current=await vboxDescriptor(path,signal);
      if(current.descriptorDigest!==source.descriptorDigest)throw fault('APPLIANCE_SOURCE_DEFINITION_CHANGED_DURING_INSPECTION');
      source.runtime=actual.state;source.rawProviderState=actual.rawState;source.stateEpoch=actual.stateEpoch;source.acpi=actual.acpi;
      source.providerStatus='OBSERVED';source.providerBinding='SELECTED_REGISTERED_VM_IDENTITY_MATCHED';
    }else{
      const result=await runTool(executable,['-T','ws','list'],{timeout:15000,signal});
      const paths=parseVmrunList(result.stdout);
      let listed=false,unresolved=false;
      for(const reported of paths){
        try{if(await selectedLocalPath(reported,'APPLIANCE_SOURCE_PROVIDER_PATH_CHANGED')===path){listed=true;break;}}
        catch{unresolved=true;}
      }
      if(hash(await readFile(path))!==source.descriptorDigest)throw fault('APPLIANCE_SOURCE_DEFINITION_CHANGED_DURING_INSPECTION');
      source.runtime=listed?'RUNNING_OR_PAUSED':unresolved?'UNOBSERVED':'NOT_LISTED_AS_RUNNING';
      source.providerStatus='OBSERVED';source.providerBinding=listed?'SELECTED_VMX_LISTED_BY_PROVIDER':'NOT_ESTABLISHED';
    }
  }catch(error){
    if(signal?.aborted)throw error;
    source.runtime='UNOBSERVED';source.providerStatus='UNAVAILABLE';source.reason=error.code||error.message;source.providerBinding='NOT_ESTABLISHED';
  }
  // A saved-state reference, powered-off observation or absent running-list
  // member does not establish a clean filesystem or orphaned lock.
  source.sourceToken=observationToken(source);
  return source;
}
