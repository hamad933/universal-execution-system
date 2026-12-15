import {createHash} from 'node:crypto';
import {readFile,stat,realpath} from 'node:fs/promises';
import {dirname,extname,isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {selectedLocalPath} from './local-path-custody.mjs';
import {runTool} from './engine-tools.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {vmx} from './catalog-import.mjs';

const hash=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const xmlHelper=fileURLToPath(new URL('./import-descriptor.py',import.meta.url));
const sdkHelper=fileURLToPath(new URL('./vbox-source-control.py',import.meta.url));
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
    return {reference,path:canonical,status:'REFERENCED_FILE_PRESENT',bytes:String(info.size),modifiedNs:String(info.mtimeNs),device:String(info.dev),inode:String(info.ino)};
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
  // VBoxManage renders LastStateChange (UTC epoch milliseconds) through
  // RTTimeSpecToString; its fixed-width buffer can omit the trailing Z.
  // Never interpret the provider's UTC timestamp in the host's local zone.
  const rawEpoch=fields.get('VMStateChangeTime')||null;
  const stateEpoch=rawEpoch&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/.test(rawEpoch)?rawEpoch+'Z':rawEpoch;
  return {machineId,configFile:fields.get('CfgFile'),state:states.has(state)?state:'UNKNOWN',rawState:state,
    stateEpoch,acpi:fields.get('acpi')==='on'};
}
export function parseVmrunList(output){
  const lines=String(output).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const count=/^Total running VMs:\s*(\d+)$/i.exec(lines.shift()||'');
  if(!count||Number(count[1])!==lines.length)throw fault('APPLIANCE_SOURCE_PROVIDER_OBSERVATION_INVALID');
  return lines;
}
async function sdkRequest(source, mode, extra={}, signal){
  const input={mode,path:source.path,machineId:source.machineId,...extra};
  const result=await runTool(process.env.CEP_APPLIANCE_PYTHON||'python',[sdkHelper,JSON.stringify(input)],{timeout:20000,signal});
  return JSON.parse(result.stdout);
}
const sdkStateNames={poweroff:'PoweredOff',saved:'Saved',running:'Running',paused:'Paused',aborted:'Aborted','aborted-saved':'AbortedSaved'};
async function observeVBoxSession(source,signal){
  try{
    const sdk=await sdkRequest(source,'inspect',{},signal);
    if(sdk.machineId!==source.machineId||
      await selectedLocalPath(sdk.configFile,'APPLIANCE_SOURCE_PROVIDER_IDENTITY_CHANGED')!==source.path||
      (sdkStateNames[source.runtime]&&sdk.state!==sdkStateNames[source.runtime])||
      !/^\d+$/.test(sdk.lastStateChange||'')||
      (source.stateEpoch&&Date.parse(source.stateEpoch)!==Number(sdk.lastStateChange))||
      source.version?.match(/^\d+\.\d+\.\d+/)?.[0]!==sdk.version?.match(/^\d+\.\d+\.\d+/)?.[0])
      throw fault('APPLIANCE_SOURCE_PROVIDER_OBSERVATION_CHANGED');
    if(hash(await readFile(source.path))!==source.descriptorDigest)throw fault('APPLIANCE_SOURCE_DEFINITION_CHANGED_DURING_INSPECTION');
    const sameSaved=source.runtime==='saved'&&source.savedState?.status==='REFERENCED_FILE_PRESENT'&&
      sdk.stateFilePath&&sdk.savedIdentity&&
      await selectedLocalPath(sdk.stateFilePath,'APPLIANCE_SOURCE_STATE_PATH_CHANGED')===source.savedState.path;
    source.providerSession=sdk;
    source.sourceActions=[];
    if(sameSaved&&sdk.sessionState==='Unlocked')source.sourceActions.push('source-discard-state');
    if(['running','paused'].includes(source.runtime)&&sdk.sessionState==='Locked'&&sdk.processObservation&&source.acpi)
      source.sourceActions.push('source-resume-shutdown');
  }catch(error){
    if(signal?.aborted)throw error;
    source.providerSession=null;source.sourceActions=[];
    source.sessionReason=error.code||error.message;
  }
}
function observationToken(source){
  return hash([source.path,source.provider,source.machineId,source.descriptorDigest,source.mediaDigest,
    source.executable,source.version,source.runtime,source.stateEpoch,source.savedState,source.providerSession]);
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
  if(source.provider==='virtualbox'&&source.providerStatus==='OBSERVED')await observeVBoxSession(source,signal);
  source.sourceToken=observationToken(source);
  return source;
}

const uncertain=code=>Object.assign(fault(code),{uncertain:true});
const sourceKinds=new Set(['source-discard-state','source-resume-shutdown']);
export async function maintainNativeSource(kind,input,{journal,save,signal}){
  if(!sourceKinds.has(kind)||!/^[a-f0-9]{64}$/.test(input?.sourceToken||''))
    throw fault('APPLIANCE_SOURCE_ACTION_TOKEN_REQUIRED');
  const observe=()=>inspectNativeSource({path:input.path},signal);
  const initial=await observe();
  let state=journal;
  const action=kind==='source-discard-state'?'discard':'live-resume-shutdown';
  if(!state){
    if(initial.sourceToken!==input.sourceToken)throw fault('APPLIANCE_SOURCE_OBSERVATION_CHANGED');
    if(!initial.sourceActions?.includes(kind)||!initial.providerSession)
      throw fault('APPLIANCE_SOURCE_ACTION_UNAVAILABLE');
    const sdk=initial.providerSession;
    state={kind,sourceToken:input.sourceToken,path:initial.path,machineId:initial.machineId,
      mediaDigest:initial.mediaDigest,descriptorDigest:initial.descriptorDigest,initialState:initial.runtime,
      initialEpoch:sdk.lastStateChange,savedPath:initial.savedState?.path??null,
      savedIdentity:sdk.savedIdentity??null,savedObservation:initial.savedState,phase:'ISSUED'};
    // Durable before possible external effect; a crash here is uncertain.
    // A replay never issues the provider mutation a second time.
    save(state);
    try{
      const ack=await sdkRequest(initial,action,{state:sdk.state,lastStateChange:sdk.lastStateChange,
        descriptorDigest:initial.descriptorDigest,savedPath:state.savedPath,savedIdentity:state.savedIdentity,
        sessionProcess:sdk.processObservation??null},signal);
      if(ack.action!==action||ack.providerSessionFenced!==true||
        (action==='discard'&&(!ack.savedFileRetained||ack.state!=='PoweredOff'))||
        (action==='live-resume-shutdown'&&ack.acpiRequested!==true))
        throw uncertain('APPLIANCE_SOURCE_PROVIDER_ACK_INVALID');
      state={...state,phase:'ACKNOWLEDGED',ack};save(state);
    }catch(error){
      // A provider rejection or disconnected subprocess may follow an effect.
      // Only observed readback can settle the requested target.
      state={...state,providerError:error.code||error.message};save(state);
    }
  }else if(state.kind!==kind||state.sourceToken!==input.sourceToken||state.path!==initial.path||
    state.machineId!==initial.machineId||!['ISSUED','ACKNOWLEDGED'].includes(state.phase)){
    throw uncertain('APPLIANCE_SOURCE_OPERATION_IDENTITY_CHANGED');
  }
  const deadline=Date.now()+(kind==='source-resume-shutdown'?25000:5000);
  let final=initial;
  do{
    signal?.throwIfAborted();
    final=await observe();
    if(final.providerStatus!=='OBSERVED'||!final.providerSession||
        final.machineId!==state.machineId||final.path!==state.path||final.mediaDigest!==state.mediaDigest)
      throw uncertain('APPLIANCE_SOURCE_MAINTENANCE_READBACK_UNCERTAIN');
    if(final.runtime==='poweroff'&&final.providerSession.sessionState==='Unlocked'&&
      final.providerSession.lastStateChange!==state.initialEpoch&&final.savedState.status==='NONE_REFERENCED'){
      if(kind==='source-discard-state'){
        // SDK retained the saved file. A lost ACK is reconcilable only if
        // its original path and metadata still agree with the selected file.
        let info;
        try{const file=await selectedLocalPath(state.savedPath,'APPLIANCE_SOURCE_STATE_PATH_CHANGED');
          info=await stat(file,{bigint:true});
          if(file!==state.savedPath||!info.isFile()||String(info.size)!==state.savedObservation.bytes||
             String(info.mtimeNs)!==state.savedObservation.modifiedNs||String(info.dev)!==state.savedObservation.device||String(info.ino)!==state.savedObservation.inode)throw Error();}
        catch{throw uncertain('APPLIANCE_SOURCE_RETAINED_STATE_UNCERTAIN');}
      }
      return {source:final,maintenance:{kind,previousState:state.initialState,
        providerPoweredOffObserved:true,providerAcknowledged:state.phase==='ACKNOWLEDGED',
        observedAfterInterruptedCommand:state.phase!=='ACKNOWLEDGED',
        guestShutdownConsistency:'NOT_ESTABLISHED',mediaGraphPreserved:true,
        ...(kind==='source-discard-state'?{retainedSavedState:state.savedPath}:
          {acpiRequested:state.ack?.acpiRequested??null,resumed:state.ack?.resumed??null})}};
    }
    if(['aborted','aborted-saved','stuck'].includes(final.runtime))
      throw uncertain('APPLIANCE_SOURCE_UNCLEAN_OR_ABORTED_STATE');
    if(Date.now()<deadline)await delay(500,null,{signal});
  }while(Date.now()<deadline);
  throw uncertain('APPLIANCE_SOURCE_MAINTENANCE_PENDING_READBACK');
}
