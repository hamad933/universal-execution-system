import {mergeWorkingState,resolveWorkingMerge} from '../persistence/working-state-merge.js';
const token=(v    )=>JSON.stringify(v,(_k,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item);
const equal=(a    ,b    )=>token(a)===token(b);
/** The domain owns derived history/view preferences; graph facts still merge by stable ID. */
export function mergeVisualWorkingState(base    ,local    ,remote    ,helpers    ,choices                                 ){
 // A cross-view move is a single history boundary. Concurrent branches may
 // not independently merge its membership and paired history records.
 const journals=value=>(value?.savedMaps||[]).filter(map=>map.snapshot?.coordinatedTransfers).map(map=>[map.mapId,map.snapshot.coordinatedTransfers]);
 if(!equal(journals(local),journals(remote))){
  const policy='VISUALIZE_COORDINATED_HISTORY_ATOMIC_CONFLICT';
  const selected=equal(local,remote)||equal(base,remote)?local:equal(base,local)?remote:choices?.['']==='local'?local:choices?.['']==='remote'?remote:null;
  if(selected)return {ok:true,payload:structuredClone(selected),conflicts:[],policy};
  return {ok:false,payload:structuredClone(local),conflicts:[{path:'',kind:'COORDINATED_VIEW_HISTORY_CONFLICT',base:structuredClone(base),local:structuredClone(local),remote:structuredClone(remote),localMissing:false,remoteMissing:false}],policy};
 }
 const b=structuredClone(base),l=structuredClone(local),r=structuredClone(remote);
 const prepare=(bb    ,ll    ,rr    )=>{
  if(!ll||!rr||typeof ll!=='object'||typeof rr!=='object')return;
  if(Array.isArray(ll)&&Array.isArray(rr)){
   const key=['mapId','id'].find(k=>[ll,rr].every(rows=>rows.every(row=>row&&typeof row[k]==='string')));if(key){const bm=new Map((Array.isArray(bb)?bb:[]).map(row=>[row[key],row])),rm=new Map(rr.map(row=>[row[key],row]));for(const row of ll)if(rm.has(row[key]))prepare(bm.get(row[key]),row,rm.get(row[key]));}return;
  }
  for(const key of new Set([...Object.keys(ll),...Object.keys(rr)])){
   if(key==='coordinatedTransfers')continue;
   if(['historyFrames','futureFrames'].includes(key)){if(bb)bb[key]=[];ll[key]=[];rr[key]=[];}
   else if(['selection','camera'].includes(key)){if(bb)bb[key]=structuredClone(ll[key]);rr[key]=structuredClone(ll[key]);}
   else if(key==='semanticIdentity'){const identity=bb?.[key]||ll[key]||rr[key];if(bb)bb[key]=identity;ll[key]=identity;rr[key]=identity;}
   else prepare(bb?.[key],ll[key],rr[key]);
  }
 };
 prepare(b,l,r);const merge=mergeWorkingState(b,l,r);if(!merge.ok&&!choices)return {...merge,policy:'VISUALIZE_HISTORY_REBASED_WITH_COMPLETE_LOCAL_RECOVERY'};
 const payload=choices?resolveWorkingMerge(b,l,r,choices):merge.payload;
 const rebase=(target    ,current    )=>{if(!target||!current)return;const frame=current.frame||helpers.visualFrame(current),next=target.frame||helpers.visualFrame(target),changed=!equal([frame.nodes,frame.edges,frame.collections||[]],[next.nodes,next.edges,next.collections||[]]),past=helpers.expandFrames(current.historyFrames||[]);target.historyFrames=helpers.compactFrames(changed?[...past,frame]:past);target.futureFrames=changed?[]:structuredClone(current.futureFrames||[]);};
 rebase(payload,remote);
 for(const map of payload.savedMaps||[]){const previous=remote.savedMaps?.find(m=>m.mapId===map.mapId);if(previous)rebase(map.snapshot,previous.snapshot);}
 // Rebuild the active catalog's duplicate frame from the merged authoritative working frame.
 const active=payload.savedMaps?.find(m=>m.mapId===payload.activeMapId);if(active?.snapshot){active.snapshot.frame=helpers.visualFrame(payload);active.snapshot.historyFrames=structuredClone(payload.historyFrames);active.snapshot.futureFrames=structuredClone(payload.futureFrames);}
 return {ok:true,payload,conflicts:[],policy:'VISUALIZE_HISTORY_REBASED_WITH_COMPLETE_LOCAL_RECOVERY'};
}
