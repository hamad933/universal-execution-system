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

export async function launchLocalDockerTap({target,imageId,name,script,address}){
  const exact=await resolveDockerTarget(target,{probeShell:false});
  assertSameDockerTarget(target,exact);
  const owner=await daemonRequest('/containers/'+exact.containerId+'/json');
  if(owner.HostConfig?.NetworkMode!=='none'||!owner.Config?.Labels?.[provisionLabel]){
    throw Error('CONTAINER_TAP_REQUIRES_OWNED_ISOLATED_NAMESPACE');
  }
  await inspectLocalDockerImage(imageId);
  if(!/^cep-tap-[a-f0-9-]{36}$/.test(name)||typeof script!=='string'||script.length>12000)throw Error('CONTAINER_TAP_INTENT_INVALID');
  const args=['run','--pull=never','--rm','-i','--name',name,'--network','container:'+exact.containerId,
    '--user','0:0','--read-only','--cap-drop','ALL','--cap-add','NET_ADMIN','--device','/dev/net/tun:/dev/net/tun:rwm',
    '--security-opt','no-new-privileges','--label','com.cep.appliance.tap='+exact.containerId,
    '--entrypoint','python3',imageId,'-u','-c',script,address||''];
  const child=spawn(executable(),[...daemonArgs,...args],{env:dockerTerminalEnvironment(),windowsHide:true,stdio:['pipe','pipe','pipe']});
  const stop=async()=>{
    const relay=await daemonRequest('/containers/'+name+'/json').catch(error=>{
      if(error.message==='DOCKER_ENGINE_HTTP_404')return null;
      throw error;
    });
    if(!relay)return;
    if(!idPattern.test(relay.Id)||relay.Name!=='/'+name||relay.Image!==imageId||
      relay.Config?.Labels?.['com.cep.appliance.tap']!==exact.containerId)throw Error('CONTAINER_TAP_OWNERSHIP_CHANGED');
    await daemonRequest('/containers/'+relay.Id+'/stop?t=3','POST').catch(error=>{
      if(!['DOCKER_ENGINE_HTTP_304','DOCKER_ENGINE_HTTP_404'].includes(error.message))throw error;
    });
  };
  return {child,stop};
}
