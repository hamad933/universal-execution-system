import {execFile,spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {daemonRequest} from './docker-exec-transport.mjs';

const exec = promisify(execFile);
const pipe = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const localDocker = ['LOCALAPPDATA', 'ProgramFiles'].filter(key => process.env[key]).map(key =>
  join(process.env[key], ...(key === 'LOCALAPPDATA' ? ['Programs', 'DockerDesktop'] : ['Docker', 'Docker']),
    'resources', 'bin', 'docker.exe'));
const idPattern = /^[0-9a-f]{64}$/;
const shells = new Set(['/bin/sh', '/bin/bash']);
const daemonArgs = ['--host', pipe];
const imagePattern=/^sha256:[a-f0-9]{64}$/;
const namePattern=/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;

export function dockerTerminalEnvironment() {
  const env = {...process.env};
  // Do not inherit project-selected or remote Docker endpoints.
  for (const name of Object.keys(env)) {
    if (/^DOCKER_(?:HOST|CONTEXT|TLS|TLS_VERIFY|CERT_PATH|API_VERSION)$/i.test(name)) delete env[name];
  }
  return env;
}

function executable() {
  const path = localDocker.find(existsSync);
  if (process.platform !== 'win32' || !path) throw Error('LOCAL_DOCKER_CLI_UNAVAILABLE');
  return path;
}

async function docker(args, failure) {
  const binary = executable();
  try {
    const {stdout} = await exec(binary, [...daemonArgs, ...args], {
      env: dockerTerminalEnvironment(), timeout: 10000, windowsHide: true, maxBuffer: 256 * 1024
    });
    return stdout.trim();
  } catch {
    throw Error(failure);
  }
}

export async function describeLocalDocker() {
  const format = '{{json .ID}}|{{json .OSType}}';
  const output = await docker(['info', '--format', format], 'LOCAL_DOCKER_DAEMON_UNAVAILABLE');
  const [daemonId, os] = output.split('|').map(value => JSON.parse(value));
  if (!daemonId || os !== 'linux') throw Error('LOCAL_LINUX_DOCKER_DAEMON_REQUIRED');
  return {daemonId, os, endpoint: pipe, context: 'Docker Desktop Linux'};
}

async function inspectContainer(containerId){
  if(!idPattern.test(containerId||''))throw Error('EXACT_CONTAINER_REQUIRED');
  const format = '{{json .Id}}|{{json .Image}}|{{json .Name}}|{{json .State}}|{{json .Config.User}}';
  const output = await docker(['inspect', '--type', 'container', '--format', format, containerId], 'CONTAINER_NOT_FOUND');
  const [id,imageId,name,state,user]=output.split('|').map(value=>JSON.parse(value));
  if(id!==containerId||!imagePattern.test(imageId||''))throw Error('CONTAINER_IDENTITY_CHANGED');
  return {containerId:id,imageId,name,user,state};
}

export async function resolveDockerTarget({containerId,shell=null}={}, {probeShell=true}={}){
  if(!idPattern.test(containerId||'')||shell!==null&&!shells.has(shell))throw Error('EXACT_CONTAINER_AND_SHELL_REQUIRED');
  const daemon = await describeLocalDocker();
  const {state,...target}=await inspectContainer(containerId);
  if (!state?.Running || state.Paused || state.Restarting) throw Error('CONTAINER_NOT_RUNNING');
  let selected=shell;
  if(probeShell){
    for(const candidate of shell?[shell]:['/bin/bash','/bin/sh']){
      try{await docker(['exec',containerId,candidate,'-c',':'],'CONTAINER_SHELL_UNAVAILABLE');selected=candidate;break;}
      catch(error){if(shell)throw error;}
    }
    if(!selected)throw Error('CONTAINER_SHELL_UNAVAILABLE');
  }
  return {...daemon,...target,startedAt:state.StartedAt,shell:selected??'/bin/sh'};
}

export function assertSameDockerTarget(expected, actual) {
  if (!expected || ['daemonId', 'containerId', 'imageId', 'name', 'startedAt', 'shell'].some(key => expected[key] !== actual[key])) {
    throw Error('CONTAINER_TARGET_CHANGED');
  }
}

export async function discoverLocalDocker({kind='container',query='',offset=0,limit=24}={}){
  if(!['container','image'].includes(kind)||typeof query!=='string'||query.length>128||
    !Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>80)throw Error('CONTAINER_DISCOVERY_QUERY_INVALID');
  const daemon=await describeLocalDocker(),needle=query.trim().replace(/^\//,'').toLowerCase();
  const rows=await daemonRequest(kind==='container'?'/containers/json?all=1':'/images/json');
  if(!Array.isArray(rows))throw Error('CONTAINER_DISCOVERY_UNAVAILABLE');
  const candidates=rows.flatMap(row=>{
    if(kind==='container'){
      const name=row.Names?.find(item=>/^\/[^/]+$/.test(item));
      if(!name||!idPattern.test(row.Id)||!imagePattern.test(row.ImageID))return [];
      return [{id:row.Id,name:name.slice(1),engineName:name,imageId:row.ImageID,label:row.Image,state:row.State,daemonId:daemon.daemonId}];
    }
    if(!imagePattern.test(row.Id))return [];
    const tags=(row.RepoTags??[]).filter(tag=>tag!=='<none>:<none>');
    return [{id:row.Id,imageId:row.Id,name:tags[0]??row.Id.slice(7,19),tags,state:'local',daemonId:daemon.daemonId}];
  }).filter(item=>[item.name,item.id,item.id.replace(/^sha256:/,''),...(item.tags??[])].some(value=>value.toLowerCase().startsWith(needle)));
  candidates.sort((a,b)=>Number(b.name.toLowerCase()===needle)-Number(a.name.toLowerCase()===needle)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  return {daemon,kind,total:candidates.length,offset,nextOffset:offset+limit<candidates.length?offset+limit:null,candidates:candidates.slice(offset,offset+limit)};
}

export async function startLocalDockerTarget(candidate){
  const daemon=await describeLocalDocker();
  const {containerId,imageId,name,state}=await inspectContainer(candidate?.id);
  if(candidate.daemonId!==daemon.daemonId||candidate.imageId!==imageId||candidate.engineName!==name)throw Error('CONTAINER_TARGET_CHANGED');
  if(state.Paused||state.Restarting||!['running','created','exited'].includes(state.Status))throw Error('CONTAINER_STATE_NOT_STARTABLE');
  if(!state.Running){
    try{await daemonRequest('/containers/'+containerId+'/start','POST');}
    catch(error){if(error.message!=='DOCKER_ENGINE_HTTP_304')throw error;}
  }
  const target=await resolveDockerTarget({containerId});
  if(target.daemonId!==daemon.daemonId||target.imageId!==imageId||target.name!==name)throw Error('CONTAINER_TARGET_CHANGED');
  return target;
}

const provisionLabel='com.cep.terminal.provision-intent';
function provisionIntent(daemonId,imageId,name,{runSlot,runId,deviceId}){
  return createHash('sha256').update(JSON.stringify([daemonId,imageId,name,runSlot,runId,deviceId])).digest('hex');
}

export async function observeProvisionedDockerTarget(expected,name,authoredContext){
  if(!idPattern.test(expected?.containerId||'')||!namePattern.test(name||'')||
      !shells.has(expected.shell)||typeof expected.startedAt!=='string')throw Error('CONTAINER_RECOVERY_IDENTITY_REQUIRED');
  const daemon=await describeLocalDocker();
  const owner=await daemonRequest('/containers/'+encodeURIComponent(expected.containerId)+'/json');
  const intent=provisionIntent(daemon.daemonId,expected.imageId,name,authoredContext);
  const target={...daemon,containerId:owner.Id,imageId:owner.Image,name:owner.Name,user:owner.Config?.User??'',
    startedAt:owner.State?.StartedAt,shell:expected.shell};
  assertSameDockerTarget(expected,target);
  if(owner.Name!=='/'+name||owner.HostConfig?.NetworkMode!=='none'||owner.Config?.Labels?.[provisionLabel]!==intent){
    throw Error('CONTAINER_RECOVERY_CUSTODY_CHANGED');
  }
  if(owner.State?.Paused||owner.State?.Restarting)throw Error('CONTAINER_RECOVERY_STATE_UNAVAILABLE');
  return {target,running:owner.State?.Running===true};
}

export async function provisionLocalDockerTarget({imageId,daemonId,name}={},authoredContext={}){
  if(!imagePattern.test(imageId||'')||!namePattern.test(name||''))throw Error('CONTAINER_LOCAL_IMAGE_AND_NAME_REQUIRED');
  const daemon=await describeLocalDocker();
  const image=await daemonRequest('/images/'+encodeURIComponent(imageId)+'/json');
  if(daemon.daemonId!==daemonId||image?.Id!==imageId||image?.Os!=='linux')throw Error('CONTAINER_LOCAL_IMAGE_CHANGED');
  const intent=provisionIntent(daemonId,imageId,name,authoredContext);
  let created;
  try{
    created=await daemonRequest('/containers/create?name='+encodeURIComponent(name),'POST',{
      Image:imageId,Labels:{[provisionLabel]:intent},Entrypoint:['/bin/sh','-c'],Cmd:['while :; do sleep 3600; done'],
      HostConfig:{NetworkMode:'none'}
    });
  }catch(error){
    const existing=await daemonRequest('/containers/'+encodeURIComponent(name)+'/json').catch(()=>null);
    if(!existing)throw error;
    if(existing.Name!=='/'+name||existing.Image!==imageId||existing.Config?.Labels?.[provisionLabel]!==intent){
      throw Object.assign(Error('CONTAINER_PROVISION_NAME_IN_USE'),{status:409});
    }
    created=existing;
  }
  if(!idPattern.test(created?.Id||''))throw Error('CONTAINER_CREATED_IDENTITY_INVALID');
  try{return await startLocalDockerTarget({id:created.Id,imageId,daemonId,engineName:'/'+name});}
  catch(error){throw Error('CONTAINER_CREATED_BUT_NOT_OPENED:'+name+':'+String(error.message||error));}
}


const nativeLaunchLabel='com.cep.appliance.launch-intent';
const nativeProvisionEntry=['/bin/sh','-c'];
const nativeProvisionCommand=['while :; do sleep 3600; done'];
const nativeLaunchToken=(intent,epoch)=>createHash('sha256').update(JSON.stringify([intent,epoch])).digest('hex');

function validateNativeDockerLaunch(launch,authored){
  if(launch?.protocol!=='CEP_DOCKER_RECONNECT_V1'||!/^[-a-f0-9]{36}$/.test(launch.epoch)||
      !imagePattern.test(launch.imageId||'')||!namePattern.test(launch.name||'')||typeof launch.daemonId!=='string'||!launch.daemonId||
      launch.intent!==provisionIntent(launch.daemonId,launch.imageId,launch.name,authored)||
      launch.token!==nativeLaunchToken(launch.intent,launch.epoch))throw Error('CONTAINER_NATIVE_LAUNCH_INTENT_INVALID');
  for(const identity of [launch.prior,launch.identity].filter(Boolean)){
    if(!idPattern.test(identity.id||'')||typeof identity.created!=='string'||typeof identity.startedAt!=='string'||typeof identity.running!=='boolean')
      throw Error('CONTAINER_NATIVE_LAUNCH_IDENTITY_INVALID');
  }
}

function nativeDockerIdentity(owner){
  if(!idPattern.test(owner?.Id||'')||typeof owner.Created!=='string'||typeof owner.State?.StartedAt!=='string'||
      typeof owner.State?.Running!=='boolean'||owner.State.Paused||owner.State.Restarting)
    throw Error('CONTAINER_NATIVE_LAUNCH_STATE_UNAVAILABLE');
  return {id:owner.Id,created:owner.Created,startedAt:owner.State.StartedAt,running:owner.State.Running};
}

function verifyNativeDockerOwner(owner,launch,{preDispatch=false}={}){
  const identity=nativeDockerIdentity(owner);
  if(owner.Name!=='/'+launch.name||owner.Image!==launch.imageId||owner.Config?.Labels?.[provisionLabel]!==launch.intent||
      owner.HostConfig?.NetworkMode!=='none'||owner.HostConfig?.AutoRemove===true||
      JSON.stringify(owner.Config?.Entrypoint)!==JSON.stringify(nativeProvisionEntry)||
      JSON.stringify(owner.Config?.Cmd)!==JSON.stringify(nativeProvisionCommand))
    throw Error('CONTAINER_NATIVE_LAUNCH_CUSTODY_CHANGED');
  if(!launch.prior&&owner.Config?.Labels?.[nativeLaunchLabel]!==launch.token)
    throw Error('CONTAINER_NATIVE_LAUNCH_TOKEN_CHANGED');
  for(const expected of [launch.prior,launch.identity].filter(Boolean)){
    if(expected.id!==identity.id||expected.created!==identity.created||
      ((expected.running||preDispatch)&&expected.startedAt!==identity.startedAt)||
      (preDispatch&&expected.running!==identity.running))
      throw Error('CONTAINER_NATIVE_LAUNCH_IDENTITY_CHANGED');
  }
  return identity;
}

async function nativeDockerLaunchOwner(launch,authored,options){
  validateNativeDockerLaunch(launch,authored);
  const daemon=await describeLocalDocker();
  if(daemon.daemonId!==launch.daemonId)throw Error('CONTAINER_NATIVE_LAUNCH_DAEMON_CHANGED');
  const owner=await tapByIdentity(launch.name);
  if(!owner)return null;
  return {owner,identity:verifyNativeDockerOwner(owner,launch,options)};
}

// Read-only admission: capture an existing exact retained container or bind
// a new create to an epoch-specific label. The caller durably records this
// intent before any Docker create/start effect.
export async function prepareNativeDockerLaunch({imageId,daemonId,name},authored,epoch){
  if(!imagePattern.test(imageId||'')||!namePattern.test(name||''))throw Error('CONTAINER_LOCAL_IMAGE_AND_NAME_REQUIRED');
  const image=await inspectLocalDockerImage(imageId);
  if(image.daemonId!==daemonId)throw Error('CONTAINER_LOCAL_IMAGE_CHANGED');
  const intent=provisionIntent(daemonId,imageId,name,authored);
  const launch={protocol:'CEP_DOCKER_RECONNECT_V1',epoch,daemonId,imageId,name,intent,token:nativeLaunchToken(intent,epoch),phase:'PREPARED',prior:null};
  validateNativeDockerLaunch(launch,authored);
  const owner=await tapByIdentity(name);
  if(owner){
    launch.prior=nativeDockerIdentity(owner);
    verifyNativeDockerOwner(owner,launch,{preDispatch:true});
  }
  return launch;
}

export async function dispatchNativeDockerLaunch(launch,authored,record){
  if(typeof record!=='function')throw Error('CONTAINER_NATIVE_LAUNCH_RECORD_REQUIRED');
  let found=await nativeDockerLaunchOwner(launch,authored,{preDispatch:true});
  if(launch.prior&&!found)throw Error('CONTAINER_NATIVE_LAUNCH_RETAINED_OWNER_MISSING');
  let dispatched=false;
  try{
    if(!found){
      // An ambiguous create response is reconciled by exact name AND the
      // epoch-specific intent label, never by a same-name object alone.
      dispatched=true;
      let created;
      try{
        created=await daemonRequest('/containers/create?name='+encodeURIComponent(launch.name),'POST',{
          Image:launch.imageId,Labels:{[provisionLabel]:launch.intent,[nativeLaunchLabel]:launch.token},
          Entrypoint:nativeProvisionEntry,Cmd:nativeProvisionCommand,HostConfig:{NetworkMode:'none'}
        });
      }catch(failure){
        found=await nativeDockerLaunchOwner(launch,authored);
        if(!found)throw failure;
      }
      if(!found)found=await nativeDockerLaunchOwner(launch,authored);
      if(!found||(created&&created.Id!==found.identity.id))throw Error('CONTAINER_NATIVE_LAUNCH_CREATE_UNCONFIRMED');
    }
    // Publish actual immutable ID/creation and pre-start state before start.
    record({...launch,identity:found.identity,phase:'CREATED_OR_RETAINED'});
    dispatched=true;
    return await startLocalDockerTarget({id:found.identity.id,imageId:launch.imageId,daemonId:launch.daemonId,engineName:'/'+launch.name});
  }catch(failure){
    if(dispatched)failure.uncertain=true;
    throw failure;
  }
}

// Recovery is observation-only: no create, restart or stop is issued merely
// because an acknowledgement was lost. A stopped exact owner is reported
// stopped, and an unproved/mismatched owner is never adopted.
export async function observeNativeDockerLaunch(launch,authored){
  const found=await nativeDockerLaunchOwner(launch,authored);
  if(!found)return {running:false,observed:'DOCKER_NATIVE_LAUNCH_OWNER_ABSENT'};
  if(!found.identity.running)return {running:false,observed:'DOCKER_NATIVE_LAUNCH_OWNER_STOPPED'};
  const target=await resolveDockerTarget({containerId:found.identity.id});
  if(target.daemonId!==launch.daemonId||target.imageId!==launch.imageId||target.name!=='/'+launch.name||
      target.startedAt!==found.identity.startedAt)throw Error('CONTAINER_NATIVE_LAUNCH_OBSERVATION_CHANGED');
  const confirmed=await nativeDockerLaunchOwner(launch,authored);
  if(!confirmed?.identity.running||confirmed.identity.id!==target.containerId||confirmed.identity.startedAt!==target.startedAt)
    throw Error('CONTAINER_NATIVE_LAUNCH_OBSERVATION_CHANGED');
  return {running:true,target,observed:'EXACT_DOCKER_NATIVE_LAUNCH_REATTACHED'};
}

export async function inspectLocalDockerImage(imageId){
  if(!imagePattern.test(imageId||''))throw Error('CONTAINER_IMMUTABLE_LOCAL_IMAGE_REQUIRED');
  const daemon=await describeLocalDocker();
  const image=await daemonRequest('/images/'+encodeURIComponent(imageId)+'/json');
  if(image?.Id!==imageId||image.Os!=='linux')throw Error('CONTAINER_LOCAL_IMAGE_CHANGED');
  return {...daemon,imageId,tags:image.RepoTags||[],bytes:image.Size};
}

export async function stopLocalDockerTarget(expected){
  const current=await resolveDockerTarget(expected,{probeShell:false});
  assertSameDockerTarget(expected,current);
  await daemonRequest('/containers/'+current.containerId+'/stop?t=5','POST').catch(error=>{
    if(error.message!=='DOCKER_ENGINE_HTTP_304')throw error;
  });
  const final=await inspectContainer(current.containerId);
  if(final.state.Running||final.state.StartedAt!==current.startedAt)throw Error('CONTAINER_STOP_READBACK_MISMATCH');
  return {containerId:current.containerId,state:final.state.Status,finishedAt:final.state.FinishedAt};
}

const tapOwnerLabel='com.cep.appliance.tap';
const tapEpochLabel='com.cep.appliance.tap-epoch';
const tapTokenLabel='com.cep.appliance.tap-token';

// Stable locally administered unicast MAC, bound to the actual retained container.
// Replacing a CEP-owned TAP must not invalidate its peers' ARP/neighbor entries.
export function dockerTapMac(containerId){
  if(!idPattern.test(containerId||''))throw Error('CONTAINER_TAP_IDENTITY_INVALID');
  return '02:'+createHash('sha256').update(containerId).digest('hex').slice(0,10).match(/../g).join(':');
}

export function dockerTapReceipt(relay,{target,imageId,name,script,address,epoch,tokens,expectedId=null}){
  const labels=relay?.Config?.Labels;
  const token=labels?.[tapTokenLabel];
  if(!idPattern.test(relay?.Id||'')||relay.Id===target.containerId||
      (expectedId&&relay.Id!==expectedId)||relay.Name!=='/'+name||relay.Image!==imageId||
      labels?.[tapOwnerLabel]!==target.containerId||labels?.[tapEpochLabel]!==epoch||
      !Array.isArray(tokens)||!tokens.includes(token)||!idPattern.test(token||'')||
      relay.HostConfig?.AutoRemove!==true||relay.HostConfig?.NetworkMode!=='container:'+target.containerId||
      JSON.stringify(relay.Config?.Entrypoint)!==JSON.stringify(['python3'])||
      JSON.stringify(relay.Config?.Cmd)!==JSON.stringify(['-u','-c',script,address||'',dockerTapMac(target.containerId)])){
    throw Error('CONTAINER_TAP_OWNERSHIP_CHANGED');
  }
  return {id:relay.Id,daemonId:target.daemonId,containerId:target.containerId,imageId,name,epoch,token,mac:dockerTapMac(target.containerId)};
}

// Migration for the single deployed pre-token CEP TAP implementation.
// Never reclaim an arbitrary name/label match: the original program, target,
// namespace, immutable image, creation boundary and launch configuration must
// all agree with the recorded pre-token device.
const legacyTapScriptBlob='3c8f96afd66394a85ae4ac852926c0f10c2c17b1';
export function legacyDockerTapReceipt(relay,{target,imageId,name,address}){
  const labels=relay?.Config?.Labels,cmd=relay?.Config?.Cmd,host=relay?.HostConfig;
  const script=Array.isArray(cmd)&&cmd.length===4?cmd[2]:null;
  const blob=typeof script==='string'?createHash('sha1').update('blob '+Buffer.byteLength(script)+'\0').update(script).digest('hex'):null;
  const created=Date.parse(relay?.Created),started=Date.parse(target.startedAt);
  const caps=values=>(values||[]).map(value=>value.replace(/^CAP_/,'')).sort().join(',');
  if(!idPattern.test(relay?.Id||'')||relay.Id===target.containerId||
      relay.Name!=='/'+name||relay.Image!==imageId||
      labels?.[tapOwnerLabel]!==target.containerId||labels?.[tapEpochLabel]!==undefined||labels?.[tapTokenLabel]!==undefined||
      !Number.isFinite(created)||!Number.isFinite(started)||created<started||
      host?.AutoRemove!==true||host.NetworkMode!=='container:'+target.containerId||
      host.ReadonlyRootfs!==true||host.Privileged!==false||relay.Config?.User!=='0:0'||
      caps(host.CapAdd)!=='NET_ADMIN'||caps(host.CapDrop)!=='ALL'||
      host.Devices?.length!==1||host.Devices[0].PathOnHost!=='/dev/net/tun'||
      host.Devices[0].PathInContainer!=='/dev/net/tun'||host.Devices[0].CgroupPermissions!=='rwm'||
      !host.SecurityOpt?.some(opt=>['no-new-privileges','no-new-privileges:true'].includes(opt))||
      JSON.stringify(relay.Config?.Entrypoint)!==JSON.stringify(['python3'])||
      cmd?.[0]!=='-u'||cmd?.[1]!=='-c'||cmd?.[3]!== (address||'')||blob!==legacyTapScriptBlob){
    throw Error('CONTAINER_TAP_OWNERSHIP_CHANGED');
  }
  return {id:relay.Id,daemonId:target.daemonId,containerId:target.containerId,imageId,name,legacy:true};
}

async function tapByIdentity(id){
  return daemonRequest('/containers/'+encodeURIComponent(id)+'/json').catch(error=>{
    if(error.message==='DOCKER_ENGINE_HTTP_404')return null;
    throw error;
  });
}

async function stopExactTap(receipt){
  const daemon=await describeLocalDocker();
  if(daemon.daemonId!==receipt.daemonId)throw Error('CONTAINER_TAP_DAEMON_CHANGED');
  await daemonRequest('/containers/'+receipt.id+'/stop?t=3','POST').catch(error=>{
    if(!['DOCKER_ENGINE_HTTP_304','DOCKER_ENGINE_HTTP_404'].includes(error.message))throw error;
  });
  for(let n=0;n<40;n++){
    if(!await tapByIdentity(receipt.id))return;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw Error('CONTAINER_TAP_REMOVAL_UNCERTAIN');
}

export async function retireLocalDockerTap({target,imageId,name,script,address,epoch,previous,token,initialToken,recoveryTokens=[]}){
  const daemon=await describeLocalDocker();
  if(daemon.daemonId!==target.daemonId)throw Error('CONTAINER_TAP_DAEMON_CHANGED');
  const relay=await tapByIdentity(name);
  if(!relay)return false;
  if(previous&&(previous.daemonId!==target.daemonId||previous.containerId!==target.containerId||
      previous.imageId!==imageId||previous.name!==name||previous.epoch!==epoch||!idPattern.test(previous.id||'')||
      !idPattern.test(previous.token||'')))throw Error('CONTAINER_TAP_RECEIPT_INVALID');
  const label=relay.Config?.Labels?.[tapTokenLabel];
  const receipt=!previous&&!initialToken&&label===undefined
    ?legacyDockerTapReceipt(relay,{target,imageId,name,address})
    :dockerTapReceipt(relay,{target,imageId,name,script,address,epoch,
      tokens:[previous?.token,token,initialToken,...recoveryTokens].filter(Boolean),
      expectedId:previous&&label===previous.token?previous.id:null});
  try{await stopExactTap(receipt);}
  catch(error){error.uncertain=true;throw error;}
  if(await tapByIdentity(name))throw Error('CONTAINER_TAP_NAME_REUSED');
  return true;
}

export async function launchLocalDockerTap({target,imageId,name,script,address,epoch,token}){
  const exact=await resolveDockerTarget(target,{probeShell:false});
  assertSameDockerTarget(target,exact);
  const owner=await daemonRequest('/containers/'+exact.containerId+'/json');
  if(owner.HostConfig?.NetworkMode!=='none'||!owner.Config?.Labels?.[provisionLabel]){
    throw Error('CONTAINER_TAP_REQUIRES_OWNED_ISOLATED_NAMESPACE');
  }
  if((await inspectLocalDockerImage(imageId)).daemonId!==target.daemonId)throw Error('CONTAINER_TAP_DAEMON_CHANGED');
  if(!/^cep-tap-[a-f0-9-]{36}$/.test(name)||typeof script!=='string'||script.length>12000||
      !/^[a-f0-9-]{36}$/.test(epoch||'')||!idPattern.test(token||''))throw Error('CONTAINER_TAP_INTENT_INVALID');
  if(await tapByIdentity(name))throw Error('CONTAINER_TAP_NAME_IN_USE');
  const args=['run','--pull=never','--rm','-i','--name',name,'--network','container:'+exact.containerId,
    '--user','0:0','--read-only','--cap-drop','ALL','--cap-add','NET_ADMIN','--device','/dev/net/tun:/dev/net/tun:rwm',
    '--security-opt','no-new-privileges','--label',tapOwnerLabel+'='+exact.containerId,
    '--label',tapEpochLabel+'='+epoch,'--label',tapTokenLabel+'='+token,
    '--entrypoint','python3',imageId,'-u','-c',script,address||'',dockerTapMac(exact.containerId)];
  const child=spawn(executable(),[...daemonArgs,...args],{env:dockerTerminalEnvironment(),windowsHide:true,stdio:['pipe','pipe','pipe']});
  let receipt=null,closed=false;
  child.once('close',()=>{closed=true;});
  const inspect=async()=>{
    const relay=await tapByIdentity(receipt?.id||name);
    if(!relay)return null;
    return {relay,receipt:dockerTapReceipt(relay,{target:exact,imageId,name,script,address,epoch,tokens:[token],expectedId:receipt?.id})};
  };
  const verify=async()=>{
    const observed=await inspect();
    if(!observed?.relay.State?.Running||observed.relay.State.Paused||observed.relay.State.Restarting)
      throw Error('CONTAINER_TAP_NOT_RUNNING');
    receipt=observed.receipt;
    return receipt;
  };
  const stop=async()=>{
    const observed=await inspect();
    if(observed){receipt=observed.receipt;await stopExactTap(receipt);return;}
    // An unacknowledged launch can race the daemon. Never claim cleanup until
    // the CLI exits and the exact token has been checked again.
    if(!closed&&child.exitCode===null&&child.signalCode===null){
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{child.off('close',closed);reject(Error('CONTAINER_TAP_LAUNCH_UNCERTAIN'));},5000);
        const closed=()=>{clearTimeout(timer);resolve();};
        child.once('close',closed);
      });
    }
    const final=await inspect();
    if(final){receipt=final.receipt;await stopExactTap(receipt);}
  };
  return {child,stop,verify};
}
