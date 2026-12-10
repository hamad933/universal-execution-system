import {supportedAuthoredDeviceClass,authoredNodeContract,authoredExecutionRole} from './device-capabilities.js';
import {compileScenarioPlan} from '../scenarios/conditional.js';
/** Compile explicitly typed simulated devices; never turn a note/task into a device
 * merely because its ID happens to match the runtime inventory. */
export function authoredNodeTerminalEligible(surface       ,node    ){
 if(!node||!['enterprise','labs','scenarios'].includes(surface)||surface==='scenarios'&&node.kind==='lab')return false;
 return authoredExecutionRole(surface,node)==='device'&&supportedAuthoredDeviceClass(surface,node);
}
export const enterpriseBaselineReady=(baseline    )=>baseline?.status==='AVAILABLE'&&
  [baseline.id,baseline.revision,baseline.digest].every(value=>typeof value==='string'&&value.trim().length>0);
export async function compileAuthoredRunInput(surface       ,state    ){
  if(!['enterprise','labs','scenarios'].includes(surface))throw Error('AUTHORED_RUN_SURFACE_UNSUPPORTED');
  const definition=state?.definition,baseline=state?.baseline;
  const nodes=surface==='enterprise'?state?.relationState?.nodes:surface==='labs'?definition?.tasks:definition?.phases?.flatMap(p=>p.elements||[]);
  if(!Array.isArray(nodes))throw Error('AUTHORED_RUN_SOURCE_UNAVAILABLE');
  const terminal=node=>authoredNodeTerminalEligible(surface,node);
  const devices=nodes.filter(terminal).map(node=>({id:String(node.id),name:String(node.label||node.name||node.title||node.id),up:true,capabilities:['OPEN_TERMINAL'],version:1}));
  const conditionalPlan=surface==='scenarios'?compileScenarioPlan(nodes):undefined;
  if((!devices.length&&!conditionalPlan)||devices.some(d=>!d.id)||new Set(devices.map(d=>d.id)).size!==devices.length)throw Error('AUTHORED_SIMULATION_DEVICES_REQUIRED');
  if(surface==='enterprise'&&!enterpriseBaselineReady(baseline))throw Error('ENTERPRISE_BASELINE_REQUIRED');
  const canonical=(v    )    =>v&&typeof v==='object'?Array.isArray(v)?v.map(canonical):Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,canonical(v[k])])):v;
  const encoded=new TextEncoder().encode(JSON.stringify(canonical(surface==='enterprise'?{enterpriseId:state.enterpriseId,revisionId:state.revisionId,relationState:state.relationState,baseline}:definition)));
  const digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded))).map(b=>b.toString(16).padStart(2,'0')).join('');
  return {surface,source:{authoredNodeBindings:Object.fromEntries(nodes.filter(terminal).map(node=>[node.id,authoredNodeContract(surface,node)])),sourceVersion:state.version,definitionId:surface==='enterprise'?state.enterpriseId:definition.id,definitionRevision:surface==='enterprise'?state.revisionId:definition.revision,definitionDigest:digest,environmentDigest:definition?.environment?.contractDigest||digest,baselineId:baseline?.id||'internal:'+definition.id,baselineDigest:baseline?.digest||digest,twinRevision:state.twinBinding?.revision||null,seed:null,mode:'INTERNAL_SIMULATION',runType:surface.toUpperCase(),...(conditionalPlan?{conditionalPlan}:{})},devices};
}
