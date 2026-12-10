import {captureSharedWorkingSnapshot,sameDomainWorkingSnapshots} from '../persistence/domain-state-client.js';
import type {VisualizeDomainAdapter,VisualizeTransferFragment,VisualizeTransferResult} from './domain.js';
import type {Point,SpatialFrame,SpatialNodeRecord,SpatialRelationRecord} from '../../foundation/models.js';
import type {SpatialCollection} from '../../foundation/spatial/collections.js';
import type {SpatialSelectedRef} from '../../foundation/spatial/selection-kernel.js';
import {admitSpatialCollections,spatialCollectionBounds,placeSpatialCollectionFragment} from '../../foundation/spatial/collections.js';
const clone=value=>structuredClone(value);
const own=(value,key)=>Object.hasOwn(value,key);
const stable=value=>captureSharedWorkingSnapshot(value,{cacheCanonical:false});
const modes=['TREE','PATH','GRAPH','CANVAS'];
type ViewState={positions:Record<string,Point>;collections:SpatialCollection[];collectionBounds?:Record<string,Pick<SpatialCollection,'boundsMode'|'bounds'>>;camera:SpatialFrame['camera'];selection:string[];historyFrames:unknown[];futureFrames:unknown[]};
type TransferSide={activeViewMode:string;viewStates:Record<string,ViewState>;historyFrames:unknown[];futureFrames:unknown[]};
type TransferSnapshot=TransferSide&{frame:SpatialFrame};
type TransferEntry={id:string;mapId:string;from:string;to:string;frames:unknown[];before:TransferSide;after:TransferSide};
type TransferJournal={version:1;past:TransferEntry[];future:TransferEntry[]};
type ViewedRecord=SpatialNodeRecord|SpatialRelationRecord;
type TransferHelpers={
 containsView:(record:ViewedRecord,mode:string)=>boolean;
 viewsOf:(record:ViewedRecord)=>string[];
 appearanceFor:(state:SpatialNodeRecord['presentationState'],mode:string)=>object;
 projectAppearance:(node:SpatialNodeRecord,mode:string)=>void;
 semanticPresentation:(state:SpatialNodeRecord['presentationState'])=>unknown;
 editableWorkingEdge:(edge:SpatialRelationRecord)=>boolean;
 compactFrames:(frames:SpatialFrame[],readonlyParts?:boolean)=>unknown[];
 expandFrames:(frames:unknown[])=>SpatialFrame[];
};
const empty=():TransferJournal=>({version:1,past:[],future:[]});

// Map-local coordinated transfer history. Each entry contains the existing
// sparse frame pair, with the prior per-view histories retained behind a common
// boundary. No original canonical object is created, removed or rewritten.
export class VisualizeCrossViewTransfer {
 declare domain:VisualizeDomainAdapter;
 declare h:TransferHelpers;
 journal=empty();
 consumed=new WeakSet();
 constructor(domain:VisualizeDomainAdapter,helpers:TransferHelpers){this.domain=domain;this.h=helpers;}
 restore(value:TransferJournal){this.journal=value?stable(value):empty();}
 snapshot():TransferSnapshot{
  const d=this.domain,{containsView}=this.h,snap=d.mapSnapshot({readonlySnapshots:true}),states={...snap.viewStates};
  for(const mode of modes){
   const state=states[mode],positions={...state.positions};
   for(const n of snap.frame.nodes)if(containsView(n,mode)&&!own(positions,n.id))Object.defineProperty(positions,n.id,{value:{x:n.x,y:n.y},enumerable:true});
   states[mode]={...state,positions};
  }
  return {...snap,viewStates:states};
 }
 basis(snap:TransferSnapshot){
  const {containsView,semanticPresentation}=this.h,{frame,viewStates}=snap;
  return {nodes:frame.nodes.map(({x,y,presentationState,...n})=>({...n,presentationState:semanticPresentation(presentationState)})),edges:frame.edges,
   views:modes.map(mode=>{const state=viewStates[mode],visible=frame.nodes.filter(n=>containsView(n,mode));return {mode,positions:visible.map(n=>[n.id,state.positions[n.id]||{x:n.x,y:n.y}]),collections:state.collections||[]};})};
 }
 side(entry:TransferEntry,key:'before'|'after'):TransferSnapshot{return {...entry[key],frame:this.h.expandFrames(entry.frames)[key==='before'?0:1]};}
 available(action:string){
  const d=this.domain,entry=this.journal[action==='undo'?'past':'future'].at(-1),mode=d.activeViewMode;
  if(!entry||![entry.from,entry.to].includes(mode))return false;
  const history=d.presentationHistory(),count=key=>key===mode?history.history.length:d.viewStates[key]?.historyFrames?.length||0;
  return action==='undo'?modes.every(key=>count(key)===0):modes.every(key=>count(key)===entry.before.viewStates[key].historyFrames.length);
 }
 record(before:TransferSnapshot,from:string,to:string){
  const d=this.domain,current=this.snapshot(),priorStates=Object.fromEntries(modes.map(key=>[key,{...before.viewStates[key],futureFrames:[]}])),nextStates=Object.fromEntries(modes.map(key=>[key,{...current.viewStates[key],historyFrames:[],futureFrames:[]}]));
  const {frame:beforeFrame,...prior}=before,{frame:afterFrame,...next}=current;
  const entry:TransferEntry=stable({id:crypto.randomUUID(),mapId:d.activeMapId,from,to,frames:this.h.compactFrames([beforeFrame,afterFrame],true),before:{...prior,viewStates:priorStates,futureFrames:[]},after:{...next,viewStates:nextStates,historyFrames:[],futureFrames:[]}});
  // Earlier undo entries remain in the preimage. New local edits create a new
  // view history above this boundary and must be undone before crossing it.
  d.viewStates=Object.fromEntries(modes.map(key=>[key,stable(nextStates[key])]));
  d.model.interactionKernel.restoreHistory([],[],d.historyScope());
  this.journal=stable({version:1,past:[...this.journal.past,entry],future:[]});
 }
 travel(action:string){
  const d=this.domain,{containsView,projectAppearance,expandFrames}=this.h;
  if(!this.available(action)||!d.authoringAvailability().enabled||!d.model.canMutateGeometry())return {ok:false,code:'VISUALIZE_COORDINATED_HISTORY_NOT_AVAILABLE',canonicalMutation:false};
  const undo=action==='undo',from=undo?'past':'future',to=undo?'future':'past',entry=this.journal[from].at(-1);
  const current=this.snapshot(),expected=this.side(entry,undo?'after':'before'),target=this.side(entry,undo?'before':'after');
  if(entry.mapId!==d.activeMapId||!sameDomainWorkingSnapshots(this.basis(current),this.basis(expected)))return {ok:false,code:'VISUALIZE_COORDINATED_HISTORY_STALE',canonicalMutation:false};
  const mode=d.activeViewMode,scope=d.historyScope(),kernel=d.model.interactionKernel,targetState=target.viewStates[mode],camera=clone(d.model.camera);
  const visible=new Set(target.frame.nodes.filter(n=>containsView(n,mode)).map(n=>n.id));
  const frame={...target.frame,nodes:target.frame.nodes.map(n=>{const next={...clone(n),...(targetState.positions[n.id]||{})};projectAppearance(next,mode);return next;}),collections:targetState.collections||[],camera};
  const past=expandFrames(targetState.historyFrames),future=expandFrames(targetState.futureFrames);
  if(!kernel.validateHistory([frame],[],scope)||!kernel.validateHistory(past,future,scope))return {ok:false,code:'VISUALIZE_COORDINATED_HISTORY_INVALID',canonicalMutation:false};
  const beforeVisible=new Set(d.view(mode).representationIds()),beforeRecords=new Map(d.representationRecords().map(item=>[item.representationId,item])),targetNodes=new Map(target.frame.nodes.map(n=>[n.id,n]));
  // Validate and prepare all state before the synchronous shared-model restore.
  const states=Object.fromEntries(modes.map(key=>{const state=target.viewStates[key],live=current.viewStates[key];return [key,stable({...state,camera:live.camera,selection:live.selection.filter(id=>targetNodes.has(id)&&containsView(targetNodes.get(id),key))})];}));
  // The common model can also hold foreign nodes/collections and canonical
  // projected relations. Preserve these live records exactly, rather than
  // restoring a historical copy of provider truth or erasing mixed membership.
  const foreignIds=new Set(d.model.nodes.filter(n=>n.visualizeRepresentation!==true).map(n=>n.id)),canonical=d.model.edges.filter(e=>e.canonicalProjection===true),foreignGroups=d.model.collections.filter(g=>g.nodeIds.some(id=>foreignIds.has(id))).map(g=>({...g,nodeIds:g.nodeIds.filter(id=>foreignIds.has(id))}));
  if(d.model.restore(frame,scope)===false)return {ok:false,code:'VISUALIZE_COORDINATED_HISTORY_RESTORE_REJECTED',canonicalMutation:false};
  const groups=new Map(d.model.collections.map(g=>[g.id,g]));
  for(const group of foreignGroups){const prior=groups.get(group.id);groups.set(group.id,prior?{...prior,nodeIds:[...new Set([...group.nodeIds,...prior.nodeIds])]}:group);}
  d.model.collections=[...groups.values()];
  const edgeIds=new Set(d.model.edges.map(e=>e.id));for(const edge of canonical)if(!edgeIds.has(edge.id))d.model.edges.push(edge);
  d.model.camera=camera;d.viewStates=states;kernel.restoreHistory(past,future,scope);
  d.model.selectionKernel.replace([...d.model.selection].filter(id=>visible.has(id)&&d.model.selectionKernel.hasNode(id)),{source:'visualize-coordinated-history'});
  this.journal=stable({version:1,...this.journal,[from]:this.journal[from].slice(0,-1),[to]:[...this.journal[to],entry]});
  const reconciled=d.reconcileHistorySelection({visibleBefore:beforeVisible,recordsBefore:beforeRecords,source:action});
  return {ok:true,status:undo?'VISUALIZE_COORDINATED_MOVE_UNDONE':'VISUALIZE_COORDINATED_MOVE_REDONE',coordinated:true,transactionId:entry.id,historyOwner:kernel.ownerId,...reconciled,canonicalMutation:false};
 }
 validate(value,mapId,validSeries,validateViewStates){
  if(value===undefined)return;
  if(value?.version!==1||!Array.isArray(value.past)||!Array.isArray(value.future))throw Error('VISUALIZE_COORDINATED_HISTORY_INVALID');
  const seen=new Set();
  for(const entry of [...value.past,...value.future]){
   if(!entry||typeof entry.id!=='string'||!entry.id||seen.has(entry.id)||entry.mapId!==mapId||!modes.includes(entry.from)||!modes.includes(entry.to)||entry.from===entry.to||entry.frames?.length!==2||!validSeries(entry.frames))throw Error('VISUALIZE_COORDINATED_HISTORY_INVALID');
   seen.add(entry.id);
   for(const side of [entry.before,entry.after])if(!side||!modes.includes(side.activeViewMode)||!side.viewStates||modes.some(mode=>!own(side.viewStates,mode))||!validateViewStates(side.viewStates,validSeries)||!validSeries(side.historyFrames)||!validSeries(side.futureFrames))throw Error('VISUALIZE_COORDINATED_HISTORY_INVALID');
  }
 }
 move(fragment:VisualizeTransferFragment,destinationRefs:SpatialSelectedRef[],destinationOrder:string[],position:Point|null):VisualizeTransferResult{
  const d=this.domain,{containsView,viewsOf,appearanceFor,projectAppearance,editableWorkingEdge}=this.h;
  const from=fragment.mode,mode=d.activeViewMode,ids=new Set(fragment.nodes.map(n=>n.id)),groupIds=new Set(fragment.groups.map(g=>g.id)),selectedEdges=new Map(fragment.edges.map(e=>[e.id,e]));
  if(this.consumed.has(fragment))return {ok:false,code:'VISUALIZE_CLIPBOARD_STALE_OR_CONSUMED'};
  if(fragment.nodes.some(n=>n.locked||n.presentationState?.locked))return {ok:false,code:'SPATIAL_POSITION_LOCKED'};
  if(mode!=='CANVAS'&&fragment.edges.some(e=>e.kind==='canvas-presentation'))return {ok:false,code:'VISUALIZE_CLIPBOARD_CONNECTOR_INCOMPATIBLE'};
  if(!Array.isArray(destinationRefs)||destinationRefs.some(r=>r.kind!=='node')&&mode==='TREE')return {ok:false,code:'VISUALIZE_CLIPBOARD_DESTINATION_INVALID'};
  const dest=destinationRefs.filter(r=>r.kind==='node').map(r=>r.id),visible=new Set(d.view(mode).representationIds()),byId=new Map(d.model.nodes.map(n=>[n.id,n]));
  if(dest.some(id=>!visible.has(id)))return {ok:false,code:'VISUALIZE_CLIPBOARD_DESTINATION_STALE'};
  if(['TREE','PATH'].includes(mode)&&dest.length>1&&dest.some(id=>!ids.has(id))&&fragment.nodes.length)return {ok:false,code:'VISUALIZE_CLIPBOARD_DESTINATION_AMBIGUOUS'};
  const target=dest.length===1&&!ids.has(dest[0])?byId.get(dest[0]):null;
  if(mode==='TREE'&&target&&(target.locked||target.presentationState?.locked))return {ok:false,code:'SPATIAL_POSITION_LOCKED'};
  if(from==='TREE')for(const n of d.view(from).representationIds().map(id=>byId.get(id))){
   if(ids.has(n.id)||!(n.locked||n.presentationState?.locked))continue;
   const seen=new Set();let parent=n.presentationState?.localTreeParentId;
   while(parent&&!seen.has(parent)){if(ids.has(parent))return {ok:false,code:'SPATIAL_POSITION_LOCKED'};seen.add(parent);parent=byId.get(parent)?.presentationState?.localTreeParentId;}
  }
  if(d.model.collections.some(g=>groupIds.has(g.id)))return {ok:false,code:'VISUALIZE_DESTINATION_COLLECTION_ID_CONFLICT'};
  const first=fragment.nodes[0]||fragment.groups[0]?.bounds||{x:0,y:0},positioned=['GRAPH','CANVAS'].includes(mode);
  const preferred=positioned?(position||(target?d.availableWorkingPosition(target):d.creationPosition?.()||d.availableWorkingPosition({x:first.x+152,y:first.y}))):first;
  const anchor=positioned&&fragment.groups.length?placeSpatialCollectionFragment(first,preferred,fragment.groups,fragment.nodes,
   d.model.collections,d.model.nodes.filter(n=>visible.has(n.id)&&!ids.has(n.id))):preferred;
  const dx=anchor.x-first.x,dy=anchor.y-first.y;
  if(!Number.isFinite(dx)||!Number.isFinite(dy))return {ok:false,code:'VISUALIZE_NON_FINITE_GEOMETRY_REJECTED'};
  const staged=new Map(fragment.nodes.map(n=>{
   const live=byId.get(n.id),state={...clone(live.presentationState||{})},membership=viewsOf(live).filter(key=>key!==from);
   if(!membership.includes(mode)){if(state.viewAppearance)state.viewAppearance={...state.viewAppearance,[mode]:clone(appearanceFor(n.presentationState,from))};membership.push(mode);}
   delete state.canvasRemoved;
   if(mode==='TREE')state.localTreeParentId=ids.has(state.localTreeParentId)?state.localTreeParentId:target?.id||'';
   const next={...clone(live),x:n.x+dx,y:n.y+dy,views:membership,presentationState:state};projectAppearance(next,mode);return [n.id,next];
  }));
  let nextNodes=d.model.nodes.map(n=>staged.get(n.id)||n);
  if([...staged.values()].some(n=>!Number.isFinite(n.x)||!Number.isFinite(n.y)))return {ok:false,code:'VISUALIZE_NON_FINITE_GEOMETRY_REJECTED'};
  if(mode==='TREE'&&ids.size){
   const parents=new Map(nextNodes.filter(n=>n.visualizeRepresentation===true).map(n=>[n.id,n.presentationState?.localTreeParentId||''])),done=new Set();
   for(const id of parents.keys()){let cursor=id;const path=new Set();while(cursor&&!done.has(cursor)){if(path.has(cursor)||!parents.has(cursor))return {ok:false,code:'VISUALIZE_TREE_CYCLE_REJECTED'};path.add(cursor);cursor=parents.get(cursor);}for(const member of path)done.add(member);}
   nextNodes=[...nextNodes.filter(n=>!ids.has(n.id)),...nextNodes.filter(n=>ids.has(n.id))];
  }
  if(mode==='PATH'&&ids.size){
   const order=d.workingPathProjection().map(r=>r.representationId),selected=fragment.pathOrder||fragment.nodes.map(n=>n.id),rest=order.filter(id=>!ids.has(id)),at=target?rest.indexOf(target.id):rest.length;
   if(at<0)return {ok:false,code:'VISUALIZE_PATH_INVALID_DROP_TARGET'};
   const indexes=new Map([...rest.slice(0,at),...selected,...rest.slice(at)].map((id,i)=>[id,i]));
   nextNodes=nextNodes.map(n=>indexes.has(n.id)?{...n,presentationState:{...n.presentationState,localPathOrder:indexes.get(n.id)}}:n);
  }
  const afterVisible=new Set(nextNodes.filter(n=>n.visualizeRepresentation===true&&containsView(n,mode)).map(n=>n.id));let edgeOnly=null;
  if(!ids.size&&!groupIds.size){
   const pair=destinationOrder.length===2&&destinationOrder.every(id=>dest.includes(id))?destinationOrder:dest;
   if(destinationRefs.length!==2||pair.length!==2||pair[0]===pair[1])return {ok:false,code:'VISUALIZE_RELATION_REQUIRES_TWO_DESTINATION_NODES'};edgeOnly=pair;
  }
  for(const e of selectedEdges.values()){
   const [source,target]=edgeOnly||[e.source,e.target];
   if(!afterVisible.has(source)||!afterVisible.has(target))return {ok:false,code:'VISUALIZE_CLIPBOARD_EXTERNAL_ENDPOINT_STALE'};
   if((source!==e.source||target!==e.target)&&viewsOf(e).some(key=>key!==from))return {ok:false,code:'VISUALIZE_SHARED_RELATION_ENDPOINT_CONFLICT'};
  }
  const nextEdges=d.model.edges.map(e=>{
   if(!editableWorkingEdge(e)||!containsView(e,from))return e;
   if(selectedEdges.has(e.id)){const membership=viewsOf(e).filter(key=>key!==from);if(!membership.includes(mode))membership.push(mode);return {...e,views:membership,...(edgeOnly?{source:edgeOnly[0],target:edgeOnly[1]}:{})};}
   if(ids.has(e.source)||ids.has(e.target))return {...e,views:viewsOf(e).filter(key=>key!==from)};
   return e;
  });
  const occupied=new Map();
  for(const e of nextEdges)if(containsView(e,mode)&&afterVisible.has(e.source)&&afterVisible.has(e.target)){
   const keys=[JSON.stringify([e.type,e.source,e.target])];if(e.direction==='bidirectional')keys.push(JSON.stringify([e.type,e.target,e.source]));
   for(const key of keys){const prior=occupied.get(key);if(prior&&prior!==e.id&&(selectedEdges.has(prior)||selectedEdges.has(e.id)))return {ok:false,code:'RELATION_EXISTS'};occupied.set(key,e.id);}
  }
  const before=this.snapshot(),sourceState=before.viewStates[from],movedGroups=fragment.groups.map(g=>{const bounds=spatialCollectionBounds(g,fragment.nodes);return {...clone(g),bounds:{...bounds,x:bounds.x+dx,y:bounds.y+dy}};});
  const nextGroups=[...d.model.collections,...movedGroups],sourceGroups=sourceState.collections.filter(g=>!groupIds.has(g.id)).map(g=>({...g,nodeIds:g.nodeIds.filter(id=>!ids.has(id))})),allIds=new Set(nextNodes.map(n=>n.id));
  try{admitSpatialCollections(nextGroups,allIds);admitSpatialCollections(sourceGroups,allIds);}catch(error){return {ok:false,code:error.message};}
  const positions=Object.fromEntries(Object.entries(sourceState.positions).filter(([id])=>!ids.has(id))),collectionBounds=Object.fromEntries(Object.entries(sourceState.collectionBounds||{}).filter(([id])=>!groupIds.has(id)));
  // Complete admission precedes mutation of either placement owner.
  d.viewStates={...before.viewStates,[from]:stable({...sourceState,positions,collectionBounds,collections:sourceGroups,selection:sourceState.selection.filter(id=>!ids.has(id))})};
  d.model.nodes=nextNodes;d.model.edges=nextEdges;d.model.collections=nextGroups;d.model.syncSelectionProjection();
  const refs=fragment.refs.map(r=>({...r})),representationIds=fragment.nodes.map(n=>n.id);
  d.model.selectionKernel.replace(refs.filter(r=>r.kind==='node').map(r=>r.id),{source:'visualize-coordinated-transfer'});
  this.record(before,from,mode);this.consumed.add(fragment);
  return {ok:true,refs,representationIds,representationId:representationIds[0],idMap:Object.fromEntries(representationIds.map(id=>[id,id])),collectionId:movedGroups[0]?.id,edgeIds:[...selectedEdges.keys()],coordinated:true,canonicalMutation:false};
 }
}
