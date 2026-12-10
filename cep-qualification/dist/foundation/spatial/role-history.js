import {authoredExecutionRole,authoredDeviceClass,authoredRolePatch} from '../../adapters/runs/device-capabilities.js';
const roleToken=(value    )=>{const normalized={...value,displayType:value?.displayType??null},state=value?.role==='object'?{...normalized,deviceType:''}:normalized;return JSON.stringify(Object.fromEntries(Object.keys(state||{}).sort().map(key=>[key,state[key]])));};
const equal=(a    ,b    )=>roleToken(a)===roleToken(b);
export function authoredAppearanceState(surface       ,node    ){return {role:authoredExecutionRole(surface,node),deviceType:authoredExecutionRole(surface,node)==='device'?authoredDeviceClass(node):'',type:node.type||'',iconKey:node.iconKey||'',nodeType:node.nodeType||'action',displayType:node.presentationState?.displayType??null};}
/** Persisted receipt history uses the existing domain owner, including after reopen. */
export function authoredRoleHistory(domain    ,nodeId       ){
 const done      =[],undone      =[];
 for(const r of domain.receipts||[])if(r.action==='spatial.nodeRole'&&r.nodeId===nodeId){if(r.historyKind==='apply'){done.push(r);undone.length=0;}else if(r.historyKind==='undo'&&done.at(-1)?.changeId===r.changeId)undone.push(done.pop());else if(r.historyKind==='redo'&&undone.at(-1)?.changeId===r.changeId)done.push(undone.pop());}
 return {done,undone};
}
export function recordAuthoredRole(domain    ,nodeId       ,before    ,after    ){if(equal(before,after))return;domain.receipts.push({owner:'AuthoredRoleHistory',action:'spatial.nodeRole',nodeId,before,after,historyKind:'apply',changeId:crypto.randomUUID(),version:domain.version});domain.workingPersistenceBinding?.changed?.();}
export function restoreAuthoredRole({surface,domain,node,redo=false}    ){
 const history=authoredRoleHistory(domain,node.id),step=history[redo?'undone':'done'].at(-1);if(!step)throw Error('AUTHORED_ROLE_HISTORY_UNAVAILABLE');
 if(!equal(authoredAppearanceState(surface,node),redo?step.before:step.after))throw Error('AUTHORED_ROLE_HISTORY_STALE');
 const state=redo?step.after:step.before,presentationState={...node.presentationState};if(state.displayType==null)delete presentationState.displayType;else presentationState.displayType=state.displayType;const patch={...authoredRolePatch(surface,{...node,nodeType:state.nodeType,type:state.type},state.role,state.deviceType),iconKey:state.iconKey,...(surface==='enterprise'?{}:{presentationState})};let result    ;
 if(surface==='enterprise')result=domain.setObjectAppearance({id:node.id,...patch,type:state.type,expectedVersion:domain.version});
 else if(surface==='labs')result=domain.author({op:'updateTask',taskId:node.id,patch,expectedVersion:domain.version});
 else{const phase=domain.definition.phases.find(p=>p.elements.some(n=>n.id===node.id));result=domain.author({op:'updateElement',phaseId:phase.id,elementId:node.id,patch:{...patch,type:state.type},expectedVersion:domain.version});}
 if(result?.ok===false)throw Error(result.code);domain.receipts.push({owner:'AuthoredRoleHistory',action:'spatial.nodeRole',nodeId:node.id,historyKind:redo?'redo':'undo',changeId:step.changeId,version:domain.version});domain.workingPersistenceBinding?.changed?.();return {ok:true,action:redo?'redo':'undo',nodeId:node.id};
}
