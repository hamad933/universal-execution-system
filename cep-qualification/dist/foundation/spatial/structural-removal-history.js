import {admitSpatialWorkingPresentation,storeSpatialPlacement,retainSpatialHistoryValue} from './working-presentation.js';
import {stringifyDeepJson} from '../structured/json-text.js';
// Ephemeral history, owned by the exact live domain instance. Provider truth is
// saved through the domain's normal CAS path, never by replaying a raw snapshot.
const histories=new WeakMap();
const key=state=>{const {placement,...facts}=state,{camera,...geometry}=placement||{};return stringifyDeepJson({...facts,placement:placement?geometry:null},{canonical:true});};
export function captureRemovalState(owner,scopeId,revisionId,facts,frame=null){
 let placement=owner.spatialPresentation[scopeId]||null;
 if(frame){const scratch={spatialPresentation:owner.spatialPresentation};storeSpatialPlacement(scratch,scopeId,frame);placement=scratch.spatialPresentation[scopeId]||null;}
 return {scopeId,revisionId,workingStateId:owner.workingStateId||'current',facts,placement};
}
export function clearStructuralRemovalHistory(owner){histories.delete(owner);}
export function rememberStructuralRemoval(owner,before,after,removedIds){
 const history=histories.get(owner)||{history:[],future:[]};
 const previous=history.history.at(-1),retainedBefore=retainSpatialHistoryValue(before,previous?.after),retainedAfter=retainSpatialHistoryValue(after,retainedBefore);
 history.history.push({before:retainedBefore,after:retainedAfter,removedIds:[...removedIds]});
 history.future=[];histories.set(owner,history);
}
function target(owner,current,redo){
 const history=histories.get(owner),entry=history?.[redo?'future':'history']?.at(-1);
 if(!entry)return null;
 return key(current)===key(redo?entry.before:entry.after)?entry:null;
}
export function structuralRemovalAvailable(owner,current,redo=false){return !!target(owner,current,redo);}
export function structuralRemovalIds(owner,current,redo=false){return target(owner,current,redo)?.removedIds.slice()||[];}
export function restoreStructuralRemoval(owner,current,redo,apply){
 const entry=target(owner,current,redo);if(!entry)return {ok:false,code:'STRUCTURAL_REMOVAL_HISTORY_STALE'};
 const desired=structuredClone(redo?entry.after:entry.before),placement={...owner.spatialPresentation};
 // Undo/redo restores authored facts and collection membership, not a stale camera.
 if(desired.placement){if(current.placement?.camera)desired.placement.camera=structuredClone(current.placement.camera);else delete desired.placement.camera;placement[current.scopeId]=desired.placement;}else delete placement[current.scopeId];
 const admitted=admitSpatialWorkingPresentation(placement);
 const history=histories.get(owner),from=history[redo?'future':'history'],to=history[redo?'history':'future'];
 from.pop();to.push(entry);
 apply(desired.facts,admitted);
 return {ok:true,version:owner.version,action:redo?'redo':'undo'};
}
