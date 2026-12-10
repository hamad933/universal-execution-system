import {authoredExecutionRole,authoredNodeContract} from '../../adapters/runs/device-capabilities.js';
const token=(v:any)=>JSON.stringify(v,(_k,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item);
const nodeFrom=(surface:string,payload:any,id:string)=>surface==='enterprise'?payload?.relationState?.nodes?.find(n=>n.id===id):surface==='labs'?payload?.definition?.tasks?.find(n=>n.id===id):payload?.definition?.phases?.flatMap(p=>p.elements||[]).find(n=>n.id===id);
/** Resolve a failed role save without granting capability from uncommitted input. */
export async function settleRejectedRoleCommit({surface,domain,before,after,save}:any){
 let current:any=null;try{const client=domain.persistence,id=domain.workingStateId||'current';current=await client.client.request('GET','/v1/domain-state/read?'+new URLSearchParams(client.identity(id)));}catch{}
 if(current?.ok&&after&&token(current.payload)===token(after.payload)&&token(domain.workingState())===token(after.payload)){
  try{await save();delete domain.pendingRoleChange;return {committed:true,reconciled:true};}catch{}
 }
 const unchanged=after?domain.version===after.version&&token(domain.workingState())===token(after.payload):domain.version===before.version;
 if(unchanged){domain.restoreWorkingState(before.payload);domain.workingPersistenceBinding?.changed?.();}
 const persisted=nodeFrom(surface,current?.payload,before.node.id),same=persisted&&authoredExecutionRole(surface,persisted)===authoredExecutionRole(surface,before.node)&&authoredNodeContract(surface,persisted)===authoredNodeContract(surface,before.node);
 if(unchanged&&current?.ok&&same)delete domain.pendingRoleChange;
 else domain.pendingRoleChange={...domain.pendingRoleChange,nodeId:before.node.id,before,after,code:'ROLE_COMMIT_RECOVERY_REQUIRED'};
 return {committed:false,priorWorkingRoleRestored:unchanged,committedRoleConfirmed:!!same,workingInputRetained:true};
}
