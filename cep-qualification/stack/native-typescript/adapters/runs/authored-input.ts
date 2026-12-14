import {supportedAuthoredDeviceClass,authoredNodeContract,authoredExecutionRole,authoredDeviceClass} from './device-capabilities.js';
import {compileScenarioPlan} from '../scenarios/conditional.js';
import {validSimulatedNetwork,type SimulatedDevice} from '../simulation.js';
/** Compile explicitly typed simulated devices; never turn a note/task into a device
 * merely because its ID happens to match the runtime inventory. */
export function authoredNodeTerminalEligible(surface:string,node:any){
 if(!node||!['enterprise','labs','scenarios'].includes(surface)||surface==='scenarios'&&node.kind==='lab')return false;
 return authoredExecutionRole(surface,node)==='device'&&supportedAuthoredDeviceClass(surface,node);
}
export const enterpriseBaselineReady=(baseline:any)=>baseline?.status==='AVAILABLE'&&
  [baseline.id,baseline.revision,baseline.digest].every(value=>typeof value==='string'&&value.trim().length>0);

function configuredRecords(value:any,scope:string,validate:(value:any)=>boolean){
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.some(item=>!item||!validate(item)))throw Error('INVALID_SIMULATION_'+scope);
  return value;
}

function compileDevice(node:any):SimulatedDevice{
  const config=node.runtimeConfiguration||{},deviceClass=authoredDeviceClass(node);
  const id=String(node.id),capabilities=['OPEN_TERMINAL'];
  const validId=(value:any)=>typeof value==='string'&&value.trim()===value&&/^[-\w.]+$/.test(value);
  const interfaces=configuredRecords(config.interfaces,'INTERFACES',item=>validId(item.id)&&
    (item.up===undefined||typeof item.up==='boolean')&&(item.address==null||validSimulatedNetwork(item.address)))
    .map(item=>({id:item.id,up:item.up!==false,address:item.address??null}));
  const interfaceIds=new Set(interfaces.map(item=>item.id));
  if(interfaceIds.size!==interfaces.length)throw Error('DUPLICATE_SIMULATION_INTERFACE');
  const services=configuredRecords(config.services,'SERVICES',item=>validId(item.id)&&
    (item.running===undefined||typeof item.running==='boolean')).map(item=>({id:item.id,running:item.running===true}));
  if(new Set(services.map(service=>service.id)).size!==services.length)throw Error('DUPLICATE_SIMULATION_SERVICE');
  const routes=configuredRecords(config.routes,'ROUTES',item=>validSimulatedNetwork(item.destination)&&interfaceIds.has(item.interfaceId))
    .map(item=>({destination:item.destination,interfaceId:item.interfaceId}));
  const names=Object.entries(config.names||{}).map(([name,target])=>{
    if(!validId(name)||typeof target!=='string'||!target.trim())throw Error('INVALID_SIMULATION_NAME');
    return [name.toLowerCase(),target] as const;
  });
  if(new Set(names.map(([name])=>name)).size!==names.length)throw Error('DUPLICATE_SIMULATION_NAME');
  if(interfaces.length)capabilities.push('SIM_INTERFACES');
  if(services.length)capabilities.push('SIM_SERVICES');
  if(routes.length)capabilities.push('SIM_ROUTES');
  if(names.length)capabilities.push('SIM_NAMES');
  if(config.up!==undefined&&typeof config.up!=='boolean')throw Error('INVALID_SIMULATION_DEVICE_POWER');
  return {id,name:String(node.label||node.name||node.title||id),up:config.up!==false,capabilities,version:1,deviceClass,interfaces,services,routes,names:Object.fromEntries(names),links:[]};
}

function compileEnterpriseLinks(devices:SimulatedDevice[],relations:any[]){
  const byId=new Map(devices.map(device=>[device.id,device]));
  for(const relation of relations){
    if(relation.type!=='CONNECTS_TO')continue;
    const source=byId.get(relation.source),target=byId.get(relation.target);
    if(!source?.interfaces?.some(item=>item.id===relation.sourcePin)||
      !target?.interfaces?.some(item=>item.id===relation.targetPin))continue;
    source.links.push({id:relation.id,interfaceId:relation.sourcePin,peerId:target.id,peerInterfaceId:relation.targetPin});
    if(relation.direction==='bidirectional'){
      target.links.push({id:relation.id,interfaceId:relation.targetPin,peerId:source.id,peerInterfaceId:relation.sourcePin});
    }
  }
  for(const device of devices)if(device.links.length)device.capabilities.push('SIM_LINKS');
}

export async function compileAuthoredRunInput(surface:string,state:any,{nativeProfileNodeId=null,nativeProfileNodeIds=null}:{nativeProfileNodeId?:string;nativeProfileNodeIds?:Set<string>}={}){
  if(!['enterprise','labs','scenarios'].includes(surface))throw Error('AUTHORED_RUN_SURFACE_UNSUPPORTED');
  const definition=state?.definition,baseline=state?.baseline;
  const nodes=surface==='enterprise'?state?.relationState?.nodes:surface==='labs'?definition?.tasks:definition?.phases?.flatMap(p=>p.elements||[]);
  if(!Array.isArray(nodes))throw Error('AUTHORED_RUN_SOURCE_UNAVAILABLE');
  const terminal=node=>authoredNodeTerminalEligible(surface,node)&&(nativeProfileNodeIds?nativeProfileNodeIds.has(node.id):
    !node.nativeApplianceProfileId||node.id===nativeProfileNodeId);
  const devices=nodes.filter(terminal).map(compileDevice);
  if(surface==='enterprise')compileEnterpriseLinks(devices,state.relationState.records||[]);
  const conditionalPlan=surface==='scenarios'?compileScenarioPlan(nodes):undefined;
  if((!devices.length&&!conditionalPlan)||devices.some(d=>!d.id)||new Set(devices.map(d=>d.id)).size!==devices.length)throw Error('AUTHORED_SIMULATION_DEVICES_REQUIRED');
  if(surface==='enterprise'&&!enterpriseBaselineReady(baseline))throw Error('ENTERPRISE_BASELINE_REQUIRED');
  const canonical=(v:any):any=>v&&typeof v==='object'?Array.isArray(v)?v.map(canonical):Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,canonical(v[k])])):v;
  const encoded=new TextEncoder().encode(JSON.stringify(canonical(surface==='enterprise'?{enterpriseId:state.enterpriseId,revisionId:state.revisionId,relationState:state.relationState,baseline}:definition)));
  const digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded))).map(b=>b.toString(16).padStart(2,'0')).join('');
  return {surface,source:{authoredNodeBindings:Object.fromEntries(nodes.filter(terminal).map(node=>[node.id,authoredNodeContract(surface,node)])),sourceVersion:state.version,definitionId:surface==='enterprise'?state.enterpriseId:definition.id,definitionRevision:surface==='enterprise'?state.revisionId:definition.revision,definitionDigest:digest,environmentDigest:definition?.environment?.contractDigest||digest,baselineId:baseline?.id||'internal:'+definition.id,baselineDigest:baseline?.digest||digest,twinRevision:state.twinBinding?.revision||null,seed:null,mode:'INTERNAL_SIMULATION',runType:surface.toUpperCase(),...(conditionalPlan?{conditionalPlan}:{})},devices};
}
