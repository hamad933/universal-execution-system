import {W03LabDomain,type GNS3LabSource} from './labs/domain.js';
import {DomainWorkingStateClient} from './persistence/domain-state-client.js';
import {applianceRequest,type ApplianceProfile} from './native-appliance-runtime.js';

type GNS3ImportIntent={mode?:'reuse'|'copy'|'update';targetId?:string;profiles?:Record<string,string>};
type Project=GNS3LabSource['project'];

export function compatibleGns3Profile(project:Project,node:Project['nodes'][number],profile:ApplianceProfile,revision?:string) {
  if (node.engine!==profile.engine||profile.availability!=='COMPATIBILITY_PROBE_REQUIRED') return false;
  const origin=profile.specification.descriptor;
  if(origin?.sourceNodeId&&(origin.projectId!==project.projectId||origin.sourceNodeId!==node.sourceNodeId||
      revision&&origin.sourceRevision!==revision))return false;
  const platform=node.technical?.platform;
  if(node.engine==='dynamips'&&platform&&platform.replace(/^c/i,'')!==profile.specification.platform)return false;
  const ports=profile.specification.ports??[];
  return project.links.flatMap(link=>link.endpoints).filter(end=>end.sourceNodeId===node.sourceNodeId)
    .every(end=>ports.some(port=>port.adapter===end.adapter&&port.port===end.port));
}

export async function commitGns3Lab(preview:{format:string;file:string;revision:string;project:GNS3LabSource['project']},
  {mode='reuse',targetId,profiles={}}:GNS3ImportIntent={}) {
  const {format,file,revision,project} = preview;
  if (format !== 'gns3' || !/^[a-f0-9]{64}$/.test(revision) || !project?.nodes?.length) {
    throw Error('GNS3_PROJECT_PREVIEW_REQUIRED');
  }
  if(!['reuse','copy','update'].includes(mode)||(mode==='update'&&!targetId)||
      Object.keys(profiles).some(id=>!project.nodes.some(node=>node.sourceNodeId===id)))throw Error('GNS3_LAB_IMPORT_INTENT_INVALID');
  const profileFor=(nodeId:string)=>Object.hasOwn(profiles,nodeId)?profiles[nodeId]:null;
  const key = new TextEncoder().encode(project.projectId + ':' + revision+(mode==='copy'?':'+crypto.randomUUID():''));
  const digest = await crypto.subtle.digest('SHA-256',key);
  const id = mode==='update'?targetId:'gns3-' + [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  const persistence = new DomainWorkingStateClient('labs');
  const prior = await persistence.read(id);
  const previous=prior.payload?.definition?.gns3Source;
  if(mode==='update'&&(!previous||previous.project.projectId!==project.projectId))throw Error('GNS3_LAB_IMPORT_IDENTITY_CONFLICT');
  if (prior.payload&&mode!=='update') {
    if (previous?.revision !== revision || previous?.project?.projectId !== project.projectId) throw Error('GNS3_LAB_IMPORT_IDENTITY_CONFLICT');
    if(Object.entries(profiles).some(([nodeId,profileId])=>!prior.payload.definition.tasks.some(task=>
      task.id==='gns3-node-'+nodeId&&task.nativeApplianceProfileId===profileId)))throw Error('GNS3_LAB_PROFILE_BINDING_REQUIRES_UPDATE_OR_COPY');
    return {id,revision:prior.revision,reused:true};
  }
  const slots = new Map(project.nodes.map(node=>['gns3-node-'+node.sourceNodeId,node]));
  if(Object.keys(profiles).length){
    const {profiles:catalog}=await applianceRequest<{profiles:ApplianceProfile[]}>('catalog');
    for(const [sourceId,profileId] of Object.entries(profiles)){
      const node=slots.get('gns3-node-'+sourceId),profile=catalog.find(candidate=>candidate.id===profileId);
      if(!node||!profile||!compatibleGns3Profile(project,node,profile,revision))throw Error('GNS3_LAB_APPLIANCE_PROFILE_UNAVAILABLE');
    }
  }
  const definition = {id,revision:'1',title:project.name || project.projectId,environment:{capabilities:[]},
    tasks:[],dependencies:[],gns3Source:{file,revision,project}};
  const lab = new W03LabDomain({definition,persistence});
  if(mode==='update'){
    lab.restoreWorkingState(prior.payload);
    if(lab.lifecycle==='PUBLISHED')throw Error('GNS3_LAB_UPDATE_REQUIRES_DRAFT');
    lab.author({op:'updateGns3Source',gns3Source:{file,revision,project}});
  }
  lab.creationPosition = id => {
    const node = slots.get(id);
    return {x:node.x,y:node.y};
  };
  for (const [id,node] of slots) {
    const profileId=profileFor(node.sourceNodeId),binding=profileId?{nodeType:'device',runtimeRole:'device',deviceType:'network-device',nativeApplianceProfileId:profileId}:null;
    if(lab.definition.tasks.some(task=>task.id===id)){
      if(binding)lab.author({op:'updateTask',taskId:id,patch:binding});
    }else{
      lab.author({op:'addTask',task:{id,title:node.name||node.sourceNodeId,nodeType:'action',runtimeRole:'object',
        validation:'UNBOUND',description:'GNS3 · '+node.engine,...binding}});
    }
  }
  const saved = await lab.saveDraft(id);
  if (saved.persisted !== true) throw Error('GNS3_LAB_PROVIDER_COMMIT_REQUIRED');
  const readback = await persistence.read(id);
  if (readback.payload?.definition?.gns3Source?.revision !== revision || [...slots.keys()].some(taskId=>
    !readback.payload?.definition?.tasks?.some(task=>task.id===taskId&&
      (!profileFor(slots.get(taskId).sourceNodeId)||task.nativeApplianceProfileId===profileFor(slots.get(taskId).sourceNodeId)))))throw Error('GNS3_LAB_READBACK_MISMATCH');
  return {id,revision:readback.revision,reused:false,mode};
}
