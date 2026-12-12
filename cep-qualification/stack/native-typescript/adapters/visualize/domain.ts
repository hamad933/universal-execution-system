import {VisualizeCrossViewTransfer} from './coordinated-transfer.js';
import {canonicalDomainWorkingState as canonicalWorking,captureDomainWorkingSnapshot,captureSharedWorkingSnapshot,sameDomainWorkingSnapshots} from '../persistence/domain-state-client.js';
import {isReadonlySpatialHistoryFrame} from '../../foundation/spatial/interaction-kernel.js';
import {spatialCollectionBounds,admitSpatialCollections,placeSpatialCollectionFragment,spatialPasteOrigin,spatialPasteTranslation} from '../../foundation/spatial/collections.js';
const TREE_FRAME_IDENTITIES=new WeakMap<object,number>();let treeFrameSequence=0;
import {mergeVisualWorkingState} from './working-merge.js';
import {validSpatialIconKey} from '../../foundation/spatial/node-icons.js';
import {SpatialModel,type SpatialFrame,type SpatialNodeRecord,type SpatialRelationRecord} from '../../foundation/models.js';
import type {Point} from '../../foundation/models.js';
import type {SpatialCollection} from '../../foundation/spatial/collections.js';
import type {SpatialSelectedRef} from '../../foundation/spatial/selection-kernel.js';

export type VisualizeTransferFragment={
  mapId:string;mode:string;refs:SpatialSelectedRef[];nodes:SpatialNodeRecord[];
  edges:SpatialRelationRecord[];groups:SpatialCollection[];pathOrder?:string[];
};
type VisualizeTransferRequest={fragment?:VisualizeTransferFragment;intent?:string;destinationRefs?:SpatialSelectedRef[];destinationOrder?:string[];position?:Point|null};
export type VisualizeTransferResult={ok:false;code?:string;status?:string}|{ok:true;refs:SpatialSelectedRef[];representationIds:string[];representationId?:string;idMap?:Record<string,string>;collectionId?:string;edgeIds?:string[];coordinated?:boolean;canonicalMutation?:boolean};
type VisualizeAuthoringAvailability={enabled:false;code:string;reason:string}|{enabled:true;code:string;reason:string};
type CanvasLinkAvailability=Extract<VisualizeAuthoringAvailability,{enabled:false}>|(Extract<VisualizeAuthoringAvailability,{enabled:true}>&{sourceRepresentationId:string;targetRepresentationId:string});

import type {DomainWorkingStateClient} from '../persistence/domain-state-client.js';
import type {CepInternalVisualizeProvider} from './internal-provider.js';
const clone=value=>value===undefined?undefined:structuredClone(value);
type VisualizeCommandPayload={
  mode?:string|null;representationId?:string;representationIds?:string[];primaryRepresentationId?:string;focusId?:string|null;anchorId?:string|null;
  label?:string;source?:string;target?:string;type?:string;direction?:string;
  sourceRepresentationId?:string;targetRepresentationId?:string;
  sourceObjectId?:string;targetObjectId?:string;objectId?:string;
  context?:Record<string,unknown>;patch?:Record<string,unknown>;
  action?:string;route?:string;dx?:number;dy?:number;width?:number;height?:number;
  factor?:number;x?:number;y?:number;
};
type VisualizeMapCommand={mapId?:string;title?:string};
const MODES=Object.freeze(['TREE','PATH','GRAPH','CANVAS']);
const VIEW_CAPABILITIES=Object.freeze({
  TREE:Object.freeze({select:true,create:true,edit:true,relation:true,move:false,viewport:false,spatialMode:'author'}),
  PATH:Object.freeze({select:true,create:true,edit:true,relation:true,move:true,viewport:true,spatialMode:'author'}),
  GRAPH:Object.freeze({select:true,create:true,edit:true,relation:true,move:true,viewport:true,spatialMode:'author'}),
  CANVAS:Object.freeze({select:true,create:true,edit:true,relation:true,move:true,viewport:true,spatialMode:'author'})
});
// UI commands can originate in text inputs. Accept finite numeric literals and
// non-empty numeric strings only: null, booleans, arrays and whitespace must
// never be silently converted to zero, nor can Symbols/BigInts throw here.
const finite=(value:unknown):boolean=>{
  if(typeof value==='number')return Number.isFinite(value);
  if(typeof value==='string')return value.trim().length>0&&Number.isFinite(Number(value));
  return false;
};
const modeOf=value=>MODES.includes(String(value||'').toUpperCase())?String(value).toUpperCase():null;
const canonicalObjectId=representation=>String(representation?.canonicalRef?.projectionObjectId||representation?.canonicalRef?.objectId||representation?.canonicalObjectId||'');
/** Missing membership is the legacy all-view representation. Explicit empty
 * membership is an intentional hidden map object, not a wildcard. */
const viewsOf=(representation:{views?:string[];presentationState?:SpatialNodeRecord['presentationState']}):string[]=>{
  const raw=representation?.views;
  const recognized=Array.isArray(raw)?[...new Set(raw.map(modeOf).filter(Boolean))]:[];
  const result=raw===undefined?[...MODES]:recognized;
  return representation?.presentationState?.canvasRemoved?result.filter(mode=>mode!=='CANVAS'):result;
};
const containsView=(record:Parameters<typeof viewsOf>[0],mode:string)=>{
  const raw=record?.views;
  if(mode==='CANVAS'&&record.presentationState?.canvasRemoved)return false;
  if(raw===undefined)return true;
  if(!Array.isArray(raw)||!raw.length)return false;
  if(raw.includes(mode))return true;
  return raw.some(value=>modeOf(value)===mode);
};
const appearanceFor=(state:any,mode:string)=>state?.viewAppearance?.[mode]??state?.defaultViewAppearance??{iconKey:state?.iconKey||'',displayType:state?.displayType||''};
const projectAppearance=(node:SpatialNodeRecord,mode:string)=>{if(node.presentationState?.viewAppearance)node.presentationState={...node.presentationState,...appearanceFor(node.presentationState,mode)};};
const semanticPresentation=(state:any)=>{if(!state)return state;const {iconKey,displayType,...rest}=state;return state.viewAppearance?rest:state;};
const editableWorkingEdge=edge=>edge.canonicalProjection!==true&&['user-working-relation','canvas-presentation'].includes(edge.kind);
const stableIds=(values:readonly unknown[]=[]):string[]=>[...new Set(values.map(String).filter(Boolean))];

/** Compact owner-scoped snapshot series without rewriting the shared SpatialModel history owner.
 * History is reconstructed on reopen; each step stores only changed records. */
const visualFrame=(frame:any,copyRecords=true)=>{const nodes=(frame?.nodes||[]).filter((n:any)=>n?.visualizeRepresentation===true),ids=new Set(nodes.map((n:any)=>n.id)),value={nodes,edges:(frame?.edges||[]).filter((e:any)=>ids.has(e.source)&&ids.has(e.target)&&e.canonicalProjection!==true),camera:frame?.camera||{x:24,y:36,zoom:1},...(frame?.collections?.length?{collections:frame.collections.filter(group=>!group.nodeIds.length||group.nodeIds.some(id=>ids.has(id))).map(g=>({...g,nodeIds:g.nodeIds.filter(id=>ids.has(id))}))}:{})};return copyRecords?clone(value):value;};
const compactHistoryParts=new WeakMap<object,{previous:object|null;part:any}>();
const readonlyVisualFrames=new WeakMap<object,any>();
const readonlyEdgeProjections=new WeakMap<object,{nodes:any[];edges:any[]}>();
const readonlyMirrorFrames=new WeakMap<object,{nodes:any[];edges:any[];frame:SpatialFrame}>();
const historyVisualFrame=(frame:any)=>{
 if(!isReadonlySpatialHistoryFrame(frame))return visualFrame(frame,false);let value=readonlyVisualFrames.get(frame);if(value)return value;
 // Rebased immutable history commonly shares the entire relationship array.
 // Reuse its checked projection only after exact ordered node-ID equality.
 // A removal/reorder/foreign record falls back to the normal full projection.
 const known=readonlyEdgeProjections.get(frame.edges),allOwned=known?.nodes===frame.nodes||frame.nodes.every(node=>node.visualizeRepresentation===true);
 if(allOwned&&known&&(known.nodes===frame.nodes||known.nodes.length===frame.nodes.length&&frame.nodes.every((node,index)=>node.id===known.nodes[index].id)))value={nodes:frame.nodes,edges:known.edges,camera:frame.camera,...(frame.collections?.length?{collections:frame.collections}:{})};
 else{value=visualFrame(frame,false);if(allOwned)readonlyEdgeProjections.set(frame.edges,{nodes:frame.nodes,edges:value.edges});}
 readonlyVisualFrames.set(frame,value);return value;
};
const compactFrames=(frames:any[],readonlyParts=false)=>{
 let prior:any=null,previousFrame:any=null;return frames.map(frame=>{const cached=compactHistoryParts.get(frame);if(cached&&cached.previous===previousFrame&&isReadonlySpatialHistoryFrame(frame)&&(!previousFrame||isReadonlySpatialHistoryFrame(previousFrame))){prior=historyVisualFrame(frame);previousFrame=frame;return readonlyParts?cached.part:clone(cached.part);}const previous=previousFrame,remember=part=>{const owned=captureSharedWorkingSnapshot(part,{cacheCanonical:false});if(isReadonlySpatialHistoryFrame(frame)&&(!previous||isReadonlySpatialHistoryFrame(previous)))compactHistoryParts.set(frame,{previous,part:owned});previousFrame=frame;return readonlyParts?owned:clone(owned);};const next=historyVisualFrame(frame);if(!prior){prior=next;return remember({full:next});}
  const changed=(previous:any[],current:any[])=>{if(previous===current)return {upsert:[],removed:[]};if(previous.length===current.length&&current.every((item,index)=>item.id===previous[index].id)){return {upsert:current.filter((item,index)=>item!==previous[index]&&!sameDomainWorkingSnapshots(item,previous[index])),removed:[]};}const old=new Map(previous.map(item=>[item.id,item])),present=new Set(current.map(item=>item.id)),upsert=current.filter(item=>{const prior=old.get(item.id);return prior!==item&&(!prior||!sameDomainWorkingSnapshots(prior,item));}),removed=previous.filter(item=>!present.has(item.id)).map(item=>item.id),natural=[...previous.filter(item=>present.has(item.id)).map(item=>item.id),...current.filter(item=>!old.has(item.id)).map(item=>item.id)],order=current.map(item=>item.id);return {upsert,removed,...(order.some((id,index)=>id!==natural[index])?{order}:{})};};
  const nodes=changed(prior.nodes,next.nodes),edges=changed(prior.edges,next.edges),camera=JSON.stringify(prior.camera)===JSON.stringify(next.camera)?null:clone(next.camera),collections=JSON.stringify(prior.collections||[])===JSON.stringify(next.collections||[])?null:clone(next.collections||[]);
  prior=next;return remember({...(collections?{collections}:{}),nodesUpsert:nodes.upsert,nodesRemoved:nodes.removed,edgesUpsert:edges.upsert,edgesRemoved:edges.removed,...(nodes.order?{nodesOrder:nodes.order}:{}),...(edges.order?{edgesOrder:edges.order}:{}),...(camera?{camera}:{})});
 });
};
/** Stream immutable references while validating inactive histories. Materialize
 * independent records only when the shared history owner adopts an active one. */
function* expandedFrameReferences(packed:any[]){
 if(!Array.isArray(packed))throw Error('VISUALIZE_HISTORY_FORMAT_INVALID');let prior:any=null,ids:Set<string>;
 for(const part of packed){
  const previous=prior;
  if(part?.full){if(prior)throw Error('VISUALIZE_HISTORY_UNEXPECTED_BASE');if(!Array.isArray(part.full.nodes)||part.full.nodes.some(n=>n?.visualizeRepresentation!==true))throw Error('VISUALIZE_HISTORY_IDENTITY_INVALID');prior=visualFrame(part.full,false);}
  else{
   if(!prior||!Array.isArray(part?.nodesUpsert)||!Array.isArray(part?.edgesUpsert)||!Array.isArray(part?.nodesRemoved)||!Array.isArray(part?.edgesRemoved))throw Error('VISUALIZE_HISTORY_DELTA_INVALID');
   const apply=(list:any[],removed:string[],upsert:any[],order:any)=>{if(!removed.length&&!upsert.length&&order===undefined)return list;const current=new Map(list.map(item=>[item.id,item]));for(const id of removed)current.delete(id);for(const item of upsert)current.set(item.id,item);if(order===undefined)return [...current.values()];if(!Array.isArray(order)||order.length!==current.size||new Set(order).size!==order.length||order.some(id=>typeof id!=='string'||!current.has(id)))throw Error('VISUALIZE_HISTORY_ORDER_INVALID');return order.map(id=>current.get(id));};
   prior={nodes:apply(prior.nodes,part.nodesRemoved,part.nodesUpsert,part.nodesOrder),edges:apply(prior.edges,part.edgesRemoved,part.edgesUpsert,part.edgesOrder),camera:part.camera||prior.camera,...((part.collections??prior.collections)?.length?{collections:part.collections??prior.collections}:{})};
  }
  if(prior.nodes!==previous?.nodes){ids=new Set(prior.nodes.map(n=>n.id));if(prior.nodes.some(n=>n.visualizeRepresentation!==true)||ids.size!==prior.nodes.length)throw Error('VISUALIZE_HISTORY_IDENTITY_INVALID');}
  if((prior.nodes!==previous?.nodes||prior.edges!==previous?.edges)&&prior.edges.some(e=>!ids.has(e.source)||!ids.has(e.target)))throw Error('VISUALIZE_HISTORY_IDENTITY_INVALID');
  yield prior;
 }
}
// All callers pass these read-only references to the Spatial history owner,
// which validates and takes detached immutable custody in restoreHistory.
const expandFrames=(packed:any[])=>Array.from(expandedFrameReferences(packed));
export const VISUALIZE_DOMAIN_OWNER='VisualizeDomainAdapter';
export const VISUALIZE_VIEW_MODES=MODES;
type VisualMapSnapshot={frame:SpatialFrame;historyFrames:unknown[];futureFrames:unknown[];viewStates?:Record<string,any>;activeViewMode?:string}; // Per-map saved presentation.
type VisualSavedMap={title:string;snapshot:VisualMapSnapshot|null;mirrorOf?:string|null;manualComposition?:boolean};
export class VisualizeViewAdapter{
  domain:VisualizeDomainAdapter;mode:string;owner:string;model:SpatialModel;capabilities:typeof VIEW_CAPABILITIES.TREE;
  constructor(domain,mode){this.domain=domain;this.mode=mode;this.owner=`Visualize${mode}RepresentationAdapter`;this.model=domain.model;this.capabilities=VIEW_CAPABILITIES[mode];}
  descriptor(){return {owner:this.owner,mode:this.mode,engineOwner:this.model.interactionKernel.ownerId,canonicalOwner:this.domain.provider?'BOUND_PROVIDER':'UNAVAILABLE',representationOnly:true,capabilities:clone(this.capabilities)};}
  containsNode(node:SpatialNodeRecord){
    return node?.visualizeRepresentation===true&&containsView(node,this.mode);
  }
  representationIds(){const ids:string[]=[];for(const node of this.model.nodes)if(this.containsNode(node))ids.push(String(node.id));return ids;}
  eligibleIds(ids:readonly string[]){
    const remaining=new Set(ids),eligible=new Set<string>();
    if(remaining.size)for(const node of this.model.nodes){
      const id=String(node?.id);
      if(!remaining.has(id)||!this.containsNode(node))continue;
      eligible.add(id);remaining.delete(id);
      if(!remaining.size)break;
    }
    return eligible;
  }
  assertIds(ids=[]){const normalized=stableIds(ids);if(this.eligibleIds(normalized).size!==normalized.length)return {ok:false,status:'VISUALIZE_SELECTION_OUTSIDE_VIEW',ids:normalized};return {ok:true,ids:normalized};}
  select({representationIds=[],route='pointer',action='replace',focusId=undefined,anchorId=undefined}:VisualizeCommandPayload={}){
    const normalized=stableIds(representationIds),focus=[focusId,anchorId].filter(id=>id!==undefined&&id!==null),allowed=this.eligibleIds([...normalized,...focus]);
    if(normalized.some(id=>!allowed.has(id)))return {ok:false,status:'VISUALIZE_SELECTION_OUTSIDE_VIEW',ids:normalized};
    if(focus.some(id=>!allowed.has(id)))return {ok:false,status:'VISUALIZE_FOCUS_OUTSIDE_VIEW',canonicalMutation:false};
    this.model.syncSelectionProjection({retainEquivalent:true});
    const alreadyApplied=action==='replace'&&route.endsWith('-shared-spatial')&&JSON.stringify([...this.model.selection])===JSON.stringify(normalized);
    if(alreadyApplied){/* The canonical Spatial owner already applied this exact selection, including typed edges/collections and its anchor. */}
    else if(action==='clear')this.model.selectionKernel.clear({source:`visualize-${this.mode.toLowerCase()}-${route}`});
    else if(action==='toggle'){for(const id of normalized)this.model.selectionKernel.toggle(id,{source:`visualize-${this.mode.toLowerCase()}-${route}`});}
    else if(action==='add'){for(const id of normalized)this.model.selectionKernel.add(id,{focus:true,anchor:!this.model.selection.size,source:`visualize-${this.mode.toLowerCase()}-${route}`});}
    else this.model.selectionKernel.replace(normalized,{source:`visualize-${this.mode.toLowerCase()}-${route}`});
    if(focusId!==undefined)this.model.selectionKernel.focusContract.focus(focusId,this.model.selectionKernel.descriptor.order);if(anchorId!==undefined)this.model.selectionKernel.focusContract.anchor(anchorId,this.model.selectionKernel.descriptor.order);
    const receipt=this.model.selectionReceipt(`visualize-${this.mode.toLowerCase()}-${route}`);
    return {ok:true,status:'REPRESENTATION_SELECTED',mode:this.mode,route,representationIds:[...receipt.selectedIds],selectionState:receipt.selectionCount>1?'MULTI':receipt.selectionCount===1?'SINGLE':'NONE',primaryRepresentationId:receipt.focusId,focusId:receipt.focusId,anchorId:receipt.anchorId,canonicalMutation:false,receipt};
  }
  move(payload:VisualizeCommandPayload={}){const availability=this.domain.moveAvailability({...payload,mode:this.mode});if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,mode:this.mode,canonicalMutation:false};const {representationIds=[],dx=0,dy=0}=payload;return this.domain.move(representationIds,dx,dy,{mode:this.mode});}
  viewport(payload:VisualizeCommandPayload={}){const availability=this.domain.viewportAvailability({...payload,mode:this.mode});if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,mode:this.mode,canonicalMutation:false};return this.domain.viewport({...payload,mode:this.mode});}
}

/** Thin Visualize adapter. One SpatialModel/SpatialInteractionKernel drives Tree/Path/Graph/Canvas. */
export class VisualizeDomainAdapter{
  #typedTransferSnapshots=new WeakMap();
  crossViewTransfer=new VisualizeCrossViewTransfer(this,{containsView,viewsOf,appearanceFor,projectAppearance,semanticPresentation,compactFrames,expandFrames,editableWorkingEdge});
  owner:string;provider:CepInternalVisualizeProvider|null;model:SpatialModel;seedRepresentations:Array<Partial<SpatialNodeRecord>&{representationId:string;views:string[]}>;
  sharedSpatialModelBound:boolean;savedMaps:Map<string,VisualSavedMap>;activeMapId:string;activeViewMode:string;
  nextRepresentationSequence:number;nextCanvasLinkSequence:number;workingSaveQueue:Promise<unknown>;views:Record<string,VisualizeViewAdapter>;
  creationPosition:((id?:string)=>any)|null=null;
  workingConflictBase:any=null;workingMergeConflict:any=null;
  persistence:DomainWorkingStateClient|null=null;
  private lastSavedCanonical:string|null=null;private lastSavedSnapshot:any=null;
  get lastSavedState():string|null{if(this.lastSavedCanonical===null&&this.lastSavedSnapshot!==null)this.lastSavedCanonical=canonicalWorking(this.lastSavedSnapshot);return this.lastSavedCanonical;}
  set lastSavedState(value:string|null){this.lastSavedCanonical=value;this.lastSavedSnapshot=null;}
  hasCommittedWorkingState(){return this.lastSavedCanonical!==null||this.lastSavedSnapshot!==null;}
  retainHydratedCommittedSnapshot(value:any){this.lastSavedSnapshot=captureSharedWorkingSnapshot(value,{cacheCanonical:false});this.lastSavedCanonical=null;}
  lastSaveReceipt:unknown=null;workingCameraRestored=false;
  workingPersistenceBinding:any=null;
  private pendingExplicitSave:{captured:any;conflictBase:any;promise:Promise<any>}|null=null;
  mapOperationPending=false;mapReconciliation:any=null;viewStates:Record<string,any>={};
  readonly workingStateId:string;
  storageError:string|null=null;
  constructor({provider=null,representations=[],spatialModel=null,workingStateId='current'}={}){
    this.owner=VISUALIZE_DOMAIN_OWNER;this.workingStateId=workingStateId;
    this.provider=provider&&typeof provider.read==='function'?provider:null;
    if(this.provider&&typeof this.provider.pendingState==='function')this.provider.onPendingChange=(phase='CHANGED')=>{
      // Journal canonical intents through this domain's explicit snapshot owner.
      // Its exclusive queue and exact current readback tolerate redundant UI
      // generation notifications, but never admit a stale or foreign snapshot.
      if(phase==='PERSIST_BEFORE_COMMIT'){
        if(this.workingStateId!=='current'||!this.workingPersistenceBinding?.runExclusiveSave)return {ok:false,code:'VISUALIZE_SOURCE_JOURNAL_OWNER_REQUIRED'};
        return this.saveWorking();
      }
      return this.workingPersistenceBinding?.changed?.();
    };
    this.seedRepresentations=clone(representations).map((item,index)=>{
      const representationId=String(item?.representationId||'').trim();if(!representationId)throw Error(`VISUALIZE_REPRESENTATION_ID_REQUIRED:${index}`);
      const objectId=canonicalObjectId(item);if(objectId&&objectId===representationId)throw Error('VISUALIZE_REPRESENTATION_ID_MUST_DIFFER_FROM_CANONICAL_OBJECT_ID');
      return {...clone(item),representationId,views:viewsOf(item)};
    });
    const seedNodes=this.seedRepresentations.map(item=>this.nodeFromRepresentation(item));
    if(spatialModel){
      if(!spatialModel.interactionKernel||!spatialModel.selectionKernel||!Array.isArray(spatialModel.nodes))throw Error('VISUALIZE_SHARED_SPATIAL_MODEL_INVALID');
      const byId=new Map<string,SpatialNodeRecord>(spatialModel.nodes.map(node=>[String(node.id),node]));
      for(const seed of seedNodes){const node=byId.get(seed.id);if(!node)throw Error(`VISUALIZE_SHARED_SPATIAL_MODEL_MISSING_REPRESENTATION:${seed.id}`);Object.assign(node,{visualizeRepresentation:true,representationId:seed.representationId,canonicalRef:clone(seed.canonicalRef),views:[...seed.views],presentationState:clone(node.presentationState||seed.presentationState),label:seed.label||node.label,type:seed.type||node.type});}
      this.model=spatialModel;this.sharedSpatialModelBound=true;this.model.syncSelectionProjection();
    }else{this.model=new SpatialModel(seedNodes,[]);this.sharedSpatialModelBound=false;}
    this.savedMaps=new Map([['map-default',{title:'Default / الافتراضية',snapshot:null}]]);this.activeMapId='map-default';this.activeViewMode='TREE';this.nextRepresentationSequence=1;this.nextCanvasLinkSequence=1;this.workingSaveQueue=Promise.resolve();
    this.model.mutationFence=()=>this.authoringAvailability();
    this.views=Object.fromEntries(MODES.map(mode=>[mode,new VisualizeViewAdapter(this,mode)]));
    this.initializeViewCollections(true);
  }
  historyScope(){return this.sharedSpatialModelBound?'visualizeRepresentation':null;}
  presentationHistory(){return this.model.interactionKernel.historyFor(this.historyScope());}
  private lastWorkingFrame:any=null;private lastWorkingFrameMapId:string|null=null;
  private captureWorkingFrame(){const previous=this.lastWorkingFrameMapId===this.activeMapId?this.lastWorkingFrame:this.savedMaps.get(this.activeMapId)?.snapshot?.frame;this.lastWorkingFrame=captureSharedWorkingSnapshot(visualFrame({nodes:this.model.nodes,edges:this.model.edges,camera:this.model.camera,collections:this.model.collections},false),{cacheCanonical:false,previousSnapshot:previous});this.lastWorkingFrameMapId=this.activeMapId;return this.lastWorkingFrame;}
  mapSnapshot({readonlySnapshots=false}={}){const frame=readonlySnapshots?this.captureWorkingFrame():visualFrame(this.model.snapshot(),false);return {frame,activeViewMode:this.activeViewMode,viewStates:this.viewStateProjection(null,readonlySnapshots),historyFrames:compactFrames(this.presentationHistory().history,readonlySnapshots),futureFrames:compactFrames(this.presentationHistory().future,readonlySnapshots)};}
  semanticIdentityInput=null;
  semanticIdentityValue=null;
  viewSemanticIdentity(){
    const nodes=this.representationNodes(),ids=new Set(nodes.map(node=>node.id));
    const input=captureSharedWorkingSnapshot({collections:this.model.collections.map(({bounds,boundsMode,...metadata})=>metadata),edges:this.model.edges.filter(edge=>ids.has(edge.source)&&ids.has(edge.target)&&edge.canonicalProjection!==true),nodes:nodes.map(({x,y,presentationState,...semantic})=>({...semantic,presentationState:semanticPresentation(presentationState)}))},{cacheCanonical:false,previousSnapshot:this.semanticIdentityInput});
    if(input===this.semanticIdentityInput&&this.semanticIdentityValue!==null)return this.semanticIdentityValue;
    let a=2166136261,b=2246822507,length=0;
    // Preserve the historical canonical character stream and identity exactly,
    // without materializing one huge string for all authored rich labels.
    const append=(value:string)=>{length+=value.length;for(let i=0;i<value.length;i++){a=Math.imul(a^value.charCodeAt(i),16777619);b=Math.imul(b^value.charCodeAt(i),3266489909);}};
    const list=(values:any[],project:(value:any)=>any)=>{let first=true;for(const value of values){if(!first)append(',');first=false;append(canonicalWorking(project(value)));}};
    append('{"collections":[');list(input.collections,value=>value);
    append('],"edges":[');list(input.edges,value=>value);
    append('],"nodes":[');list(input.nodes,value=>value);append(']}');
    this.semanticIdentityInput=input;return this.semanticIdentityValue='presentation-change:'+length+':'+(a>>>0).toString(16)+':'+(b>>>0).toString(16);
  }

  private collectionsForView(mode:string,groups=this.model.collections){const eligible=new Set(this.view(mode).representationIds());return groups.filter(g=>g.nodeIds.length?g.nodeIds.some(id=>eligible.has(id)):mode===this.activeViewMode).map(g=>({...clone(g),nodeIds:g.nodeIds.filter(id=>eligible.has(id))}));}
  private installViewCollections(groups,mode=this.activeViewMode){const eligible=new Set(this.view(mode).representationIds());groups=groups.map(g=>({...g,nodeIds:g.nodeIds.filter(id=>eligible.has(id))}));const foreign=new Set(this.model.nodes.filter(n=>n.visualizeRepresentation!==true).map(n=>n.id)),current=new Map();for(const g of this.model.collections){const ids=g.nodeIds.filter(id=>foreign.has(id));if(ids.length)current.set(g.id,{...clone(g),nodeIds:ids});}for(const g of groups){const prior=current.get(g.id);current.set(g.id,prior?{...clone(g),nodeIds:[...new Set([...prior.nodeIds,...g.nodeIds])]}:clone(g));}this.model.collections=[...current.values()];}
  // Legacy records are partitioned losslessly by admitted membership before
  // the first switch. New empty views do not inherit another view's collections.
  private initializeViewCollections(legacy=false){for(const mode of MODES){if(mode===this.activeViewMode)continue;const prior=this.viewStates[mode];if(prior?.collections!==undefined)continue;const groups=legacy?this.collectionsForView(mode):[];this.viewStates[mode]=captureSharedWorkingSnapshot({...prior||{positions:{},camera:{x:24,y:36,zoom:1},selection:[],semanticIdentity:'',historyFrames:[],futureFrames:[]},collections:groups.map(g=>({...g,...clone(prior?.collectionBounds?.[g.id]||{})}))},{cacheCanonical:false});}}
  captureViewState(series:any=null){return {collections:this.collectionsForView(this.activeViewMode),collectionBounds:Object.fromEntries(this.model.collections.map(g=>[g.id,{boundsMode:g.boundsMode||'AUTO_FIT_CONTENT',...(g.bounds?{bounds:clone(g.bounds)}:{})}])),positions:Object.fromEntries(this.representationNodes().map(node=>[node.id,{x:node.x,y:node.y}])),camera:clone(this.model.camera),selection:[...this.model.selection],semanticIdentity:this.viewSemanticIdentity(),historyFrames:series?.historyFrames??compactFrames(this.presentationHistory().history),futureFrames:series?.futureFrames??compactFrames(this.presentationHistory().future)};}
  viewStateProjection(series:any=null,readonlySnapshots=false){const states={...(readonlySnapshots?this.viewStates:clone(this.viewStates)),[this.activeViewMode]:this.captureViewState(series)};for(const mode of MODES)if(states[mode]?.collections===undefined){const prior=states[mode];states[mode]={...prior||{positions:{},camera:{x:24,y:36,zoom:1},selection:[],semanticIdentity:'',historyFrames:[],futureFrames:[]},collections:[]};}return states;}
  private validateViewStates(states:any,validSeries:(packed:any[])=>boolean){
    if(states===undefined)return {};if(!states||typeof states!=='object'||Array.isArray(states)||Object.keys(states).some(mode=>!MODES.includes(mode)))throw Error('VISUALIZE_VIEW_STATE_INVALID');
    for(const state of Object.values(states) as any[]){if(state?.collections!==undefined){if(!Array.isArray(state.collections))throw Error('VISUALIZE_VIEW_COLLECTIONS_INVALID');admitSpatialCollections(state.collections);}if(state?.collectionBounds!==undefined){if(!state.collectionBounds||typeof state.collectionBounds!=='object'||Array.isArray(state.collectionBounds))throw Error('VISUALIZE_VIEW_COLLECTION_BOUNDS_INVALID');for(const [id,value] of Object.entries(state.collectionBounds) as any[])admitSpatialCollections([{id,name:id,color:'#64748b',description:'',nodeIds:[],...value}]);}if(!state||!state.positions||typeof state.positions!=='object'||Array.isArray(state.positions)||!state.camera||!Number.isFinite(state.camera.x)||!Number.isFinite(state.camera.y)||!Number.isFinite(state.camera.zoom)||state.camera.zoom<=0||!Array.isArray(state.selection)||state.selection.some(id=>typeof id!=='string')||Object.values(state.positions).some((point:any)=>!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))||typeof state.semanticIdentity!=='string'||!validSeries(state.historyFrames)||!validSeries(state.futureFrames))throw Error('VISUALIZE_VIEW_STATE_INVALID');}return states;
  }
  savedMapProjection(){return {activeMapId:this.activeMapId,maps:[...this.savedMaps].map(([mapId,m])=>({mapId,title:m.title,active:mapId===this.activeMapId,mirrorOf:m.mirrorOf||null}))};}
  authoringAvailability():VisualizeAuthoringAvailability{if(this.storageError)return {enabled:false,code:'VISUALIZE_WORKING_STATE_UNAVAILABLE',reason:this.storageError};return this.mapOperationPending||this.mapReconciliation?{enabled:false,code:'VISUALIZE_MAP_RECONCILIATION_REQUIRED',reason:'Wait for the saved-map operation or retry its readback before editing.'}:{enabled:true,code:'AVAILABLE',reason:''};}
  hasUnsavedMapEdits(){if(this.workingPersistenceBinding)return this.workingPersistenceBinding.hasUncommittedChanges?.()??(this.lastSavedState===null||this.workingPersistenceBinding.needsPreservation());const meaningful=(state:any)=>{const next=clone(state);delete next.selection;return canonicalWorking(next)};return this.lastSavedState===null||meaningful(this.workingState())!==meaningful(JSON.parse(this.lastSavedState));}
  mapStateFor(next:any,mapId:string,{readonlySnapshots=false}={}){const map=next.savedMaps.find((row:any)=>row.mapId===mapId);if(!map?.snapshot)throw Error('VISUALIZE_MAP_FRAME_INVALID');const snap=map.snapshot,copy=(value:any)=>readonlySnapshots?value:clone(value);const states=snap.viewStates||{},matches=mode=>{const state=states[mode],camera=state?.camera;return !!camera&&camera.x===snap.frame.camera.x&&camera.y===snap.frame.camera.y&&camera.zoom===snap.frame.camera.zoom&&snap.frame.nodes.every(node=>state.positions?.[node.id]?.x===node.x&&state.positions?.[node.id]?.y===node.y);};const legacyModes=[modeOf(next.activeViewMode),...MODES].filter(Boolean),activeViewMode=modeOf(snap.activeViewMode)||legacyModes.find(matches)||modeOf(next.activeViewMode)||'TREE';return {...next,viewStates:copy(states),activeMapId:mapId,activeViewMode,nodes:copy(snap.frame.nodes),edges:copy(snap.frame.edges),collections:copy(snap.frame.collections||[]),camera:copy(snap.frame.camera),historyFrames:copy(snap.historyFrames),futureFrames:copy(snap.futureFrames),selection:copy((states[activeViewMode]?.selection||[]).filter(id=>snap.frame.nodes.some(node=>node.id===id&&containsView(node,activeViewMode))))};}
  verifyMapState(next:any){const probe=new VisualizeDomainAdapter(),state={...next};delete state.pendingCanonicalOperations;delete state.pendingCanonicalObjectOperations;probe.restoreWorkingState(state,{validateOnly:true});}
  async confirmMapOperation(record:any,receipt:any){
    const readback=await this.persistence.read(this.workingStateId,null,'COMMITTED',true);
    if(receipt?.ok!==true||receipt.persisted!==true||receipt.readback!==true||receipt.currentStateMatches!==true||readback?.ok!==true||canonicalWorking(readback.slotIdentity)!==canonicalWorking({domain:'visualize',stateId:this.workingStateId,slotKind:'COMMITTED'})||readback.revision!==receipt.revision||readback.digest!==receipt.digest||!sameDomainWorkingSnapshots(readback.payload,record.next))throw Error('VISUALIZE_MAP_CURRENT_READBACK_REQUIRED');
    if(!sameDomainWorkingSnapshots(this.workingState({readonlySnapshots:true}),record.before))throw Error('VISUALIZE_MAP_LOCAL_EDIT_CONFLICT');
    this.restoreWorkingState(record.next);this.syncCanonicalProjection();const current=this.workingState({readonlySnapshots:true});this.lastSaveReceipt=clone(receipt);this.retainHydratedCommittedSnapshot(current);this.workingPersistenceBinding?.acceptCommittedSnapshot?.(current);this.mapReconciliation=null;
    return {ok:true,status:record.status,activeMapId:this.activeMapId,persisted:true,revision:receipt.revision,canonicalMutation:false};
  }
  async persistMapChange(status:string,next:any){
    if(this.workingConflictBase)return {ok:false,code:'VISUALIZE_WORKING_RECONCILIATION_REQUIRED',draftRetained:true};
    if(!this.authoringAvailability().enabled)return {ok:false,code:this.authoringAvailability().code,activeMapId:this.activeMapId};
    if(!this.persistence)return {ok:false,code:'WORKING_STATE_STORAGE_UNAVAILABLE',activeMapId:this.activeMapId};
    try{this.verifyMapState(next);}catch(error){return {ok:false,code:error.message,activeMapId:this.activeMapId};}
    const record={before:captureSharedWorkingSnapshot(this.workingState({readonlySnapshots:true}),{cacheCanonical:false}),next:captureSharedWorkingSnapshot(next,{cacheCanonical:false}),status,receipt:null as any};this.mapOperationPending=true;
    try{
      await this.workingPersistenceBinding?.settle?.();await this.workingSaveQueue.catch(()=>undefined);
      if(!sameDomainWorkingSnapshots(this.workingState({readonlySnapshots:true}),record.before))throw Error('VISUALIZE_MAP_LOCAL_EDIT_CONFLICT');
      record.receipt=await this.persistence.save(this.workingStateId,record.next);
      return await this.confirmMapOperation(record,record.receipt);
    }catch(error){
      this.mapReconciliation=record;
      return await this.reconcileSavedMapOperation(error);
    }finally{this.mapOperationPending=false;}
  }
  async reconcileSavedMapOperation(cause:any=null){
    const record=this.mapReconciliation;if(record?.revisionConflict)return {ok:false,code:'VISUALIZE_MAP_CONFLICT_RELOAD_REQUIRED',activeMapId:this.activeMapId,workingStateRetained:true,reconciliationRequired:true};if(!record)return {ok:false,code:'VISUALIZE_MAP_NO_PENDING_OPERATION'};
    try{
      const proof=record.receipt||await this.persistence?.reconcileSave?.(this.workingStateId,record.next);
      if(proof?.knownNotCommitted===true){if(proof.revisionConflict){record.revisionConflict=true;return {ok:false,code:'VISUALIZE_MAP_CONFLICT_RELOAD_REQUIRED',activeMapId:this.activeMapId,workingStateRetained:true,reconciliationRequired:true};}this.mapReconciliation=null;return {ok:false,code:'VISUALIZE_MAP_NOT_COMMITTED',reason:String(cause?.message||''),activeMapId:this.activeMapId,workingStateRetained:true};}
      if(proof?.ok===true)return await this.confirmMapOperation(record,proof);
    }catch(error){cause=error;}
    return {ok:false,code:'VISUALIZE_MAP_RECONCILIATION_REQUIRED',reason:String(cause?.message||''),activeMapId:this.activeMapId,workingStateRetained:true,reconciliationRequired:true};
  }
  async createSavedMap({title='Untitled Map / خريطة جديدة'}={}){
    const name=String(title).trim();if(!name||name.length>100)return {ok:false,code:'VISUALIZE_MAP_TITLE_INVALID'};
    const mapId='map-'+globalThis.crypto.randomUUID(),next=this.workingState({readonlySnapshots:true});
    const frame={nodes:[],edges:[],collections:[],camera:{x:24,y:36,zoom:1}};
    const snapshot={frame,activeViewMode:this.activeViewMode,viewStates:{},historyFrames:[],futureFrames:[]};
    next.savedMaps.push({mapId,title:name,mirrorOf:null,manualComposition:true,snapshot});
    Object.assign(next,frame,{activeMapId:mapId,viewStates:{},selection:[],historyFrames:[],futureFrames:[]});
    return {...await this.persistMapChange('VISUALIZE_MAP_CREATED',next),mapId};
  }
  async renameSavedMap({mapId=this.activeMapId,title}:VisualizeMapCommand={}){
    const name=String(title||'').trim(),next=this.workingState({readonlySnapshots:true}),row=next.savedMaps.find(m=>m.mapId===String(mapId));if(!row||!name||name.length>100)return {ok:false,code:'VISUALIZE_MAP_TITLE_OR_ID_INVALID'};
    if(row.title===name)return {ok:true,status:'NO_CHANGE',mapId,canonicalMutation:false};row.title=name;
    return {...await this.persistMapChange('VISUALIZE_MAP_RENAMED',next),mapId};
  }
  /** Standalone maps own new local identities. Mirrors share semantic object
   * identities, but own their view placement and history. Canonical references
   * are never cloned as new provider objects. */
  forkMapSnapshot(snapshot:any,{readonlySnapshots=false,sharedIdentity=false}={}){
    const next=readonlySnapshots&&sharedIdentity?{...snapshot,viewStates:Object.fromEntries(Object.entries(snapshot.viewStates||{}).map(([mode,state]:any)=>[mode,{...state}]))}:clone(snapshot);
    next.historyFrames=[];next.futureFrames=[];delete next.coordinatedTransfers;
    for(const view of Object.values(next.viewStates||{}) as any[]){view.historyFrames=[];view.futureFrames=[];}
    if(sharedIdentity)return next;
    const frame=next.frame,nodes=new Map<string,string>(frame.nodes.map(node=>[node.id,'local-vz-'+globalThis.crypto.randomUUID()])),groups=new Map<string,string>([...new Set([...(frame.collections||[]),...Object.values(next.viewStates||{}).flatMap((view:any)=>view.collections||[])].map(group=>group.id))].map(id=>[id,'local-vz-group-'+globalThis.crypto.randomUUID()]));
    const remapKeys=(values:any,ids:Map<string,string>)=>Object.fromEntries(Object.entries(values||{}).filter(([id])=>ids.has(id)).map(([id,value])=>[ids.get(id),value]));
    for(const node of frame.nodes){const previous=node.id;node.id=nodes.get(previous);node.representationId=node.id;
      if(node.spatialGroupId!==undefined){if(groups.has(node.spatialGroupId))node.spatialGroupId=groups.get(node.spatialGroupId);else delete node.spatialGroupId;}
      if(node.presentationState){const state=node.presentationState;if(state.localTreeParentId)state.localTreeParentId=nodes.get(state.localTreeParentId)||'';if(state.duplicateOf){const target=nodes.get(state.duplicateOf);if(target)state.duplicateOf=target;else delete state.duplicateOf;}}
    }
    for(const edge of frame.edges){edge.id='local-vz-edge-'+globalThis.crypto.randomUUID();edge.source=nodes.get(edge.source);edge.target=nodes.get(edge.target);}
    for(const group of frame.collections||[]){group.id=groups.get(group.id);group.nodeIds=group.nodeIds.map(id=>nodes.get(id)).filter(Boolean);}
    for(const view of Object.values(next.viewStates||{}) as any[]){view.positions=remapKeys(view.positions,nodes);if(view.collectionBounds!==undefined)view.collectionBounds=remapKeys(view.collectionBounds,groups);if(view.collections!==undefined)view.collections=view.collections.map(g=>({...g,id:groups.get(g.id),nodeIds:g.nodeIds.map(id=>nodes.get(id)).filter(Boolean)}));view.selection=(view.selection||[]).map(id=>nodes.get(id)).filter(Boolean);view.semanticIdentity='';}
    return next;
  }
  async duplicateSavedMap({mapId=this.activeMapId,title=null}={}){
    const next=this.workingState({readonlySnapshots:true}),original=next.savedMaps.find(m=>m.mapId===String(mapId));if(!original)return {ok:false,code:'VISUALIZE_MAP_UNKNOWN'};
    const name=String(title??(original.title+' · Copy')).trim();if(!name||name.length>100)return {ok:false,code:'VISUALIZE_MAP_TITLE_INVALID'};
    const id='map-'+globalThis.crypto.randomUUID();next.savedMaps.push({mapId:id,title:name,mirrorOf:null,manualComposition:true,snapshot:this.forkMapSnapshot(original.snapshot,{readonlySnapshots:true})});
    return {...await this.persistMapChange('VISUALIZE_MAP_DUPLICATED',next),mapId:id};
  }
  async mirrorSavedMap({mapId=this.activeMapId,title=null}={}){
    const next=this.workingState({readonlySnapshots:true}),original=next.savedMaps.find(map=>map.mapId===mapId);if(!original)return {ok:false,code:'VISUALIZE_MAP_UNKNOWN'};
    const name=String(title??(original.title+' · Mirror')).trim();if(!name||name.length>100)return {ok:false,code:'VISUALIZE_MAP_TITLE_INVALID'};
    const id='map-'+crypto.randomUUID(),mirrorOf=original.mirrorOf||original.mapId;next.savedMaps.push({mapId:id,title:name,mirrorOf,manualComposition:true,snapshot:this.forkMapSnapshot(original.snapshot,{readonlySnapshots:true,sharedIdentity:true})});
    return {...await this.persistMapChange('VISUALIZE_MAP_MIRROR_CREATED',next),mapId:id,mirrorOf,canonicalContentCopied:false};
  }
  applySavedMap(snapshot){
    if(!snapshot||!Array.isArray(snapshot.frame?.nodes)||!Array.isArray(snapshot.frame?.edges)||!snapshot.frame?.camera)return false;
    const history=expandFrames(snapshot.historyFrames),future=expandFrames(snapshot.futureFrames);
    if(!this.model.interactionKernel.prepareHistory(history,future,this.historyScope()))return false;
    const previous=this.mapSnapshot(),previousSelection=[...this.model.selection],scope=this.historyScope();
    const restored=this.model.restore({...clone(snapshot.frame),camera:clone(snapshot.frame.camera)},scope);
    if(restored===false)return false;
    if(!this.model.interactionKernel.restoreHistory(history,future,scope)){
      this.model.restore(previous.frame,scope);this.model.interactionKernel.restoreHistory(expandFrames(previous.historyFrames),expandFrames(previous.futureFrames),scope);return false;
    }
    this.model.camera=clone(snapshot.frame.camera);
    const visibleIds=new Set(this.representationNodes().map(node=>node.id));
    this.model.selectionKernel.replace(previousSelection.filter(id=>visibleIds.has(id)),{source:'visualize-saved-map-switch'});
    this.syncCanonicalProjection();return true;
  }
  async switchSavedMap({mapId}:VisualizeMapCommand={}){
    const id=String(mapId||'');if(!this.savedMaps.has(id))return {ok:false,code:'VISUALIZE_MAP_UNKNOWN'};
    if(this.activeMapId===id)return {ok:true,status:'NO_CHANGE',mapId:id,canonicalMutation:false};
    if(this.hasUnsavedMapEdits())return {ok:false,code:'VISUALIZE_MAP_UNSAVED_DECISION_REQUIRED',activeMapId:this.activeMapId,workingStateRetained:true};
    let next;try{next=this.mapStateFor(this.workingState({readonlySnapshots:true}),id,{readonlySnapshots:true});}catch(error){return {ok:false,code:error.message};}
    return {...await this.persistMapChange('VISUALIZE_MAP_SWITCHED',next),mapId:id};
  }
  async deleteSavedMap({mapId}:VisualizeMapCommand={}){
    const id=String(mapId||'');if(!this.savedMaps.has(id))return {ok:false,code:'VISUALIZE_MAP_UNKNOWN'};
    if(this.savedMaps.size<2)return {ok:false,code:'VISUALIZE_LAST_MAP_CANNOT_DELETE'};
    if([...this.savedMaps.values()].some(map=>map.mirrorOf===id))return {ok:false,code:'VISUALIZE_MAP_HAS_MIRRORS',reason:'Remove mirror placements before their shared graph source.'};
    let next=this.workingState({readonlySnapshots:true});if(next.activeMapId===id){try{next=this.mapStateFor(next,next.savedMaps.find(m=>m.mapId!==id).mapId,{readonlySnapshots:true});}catch(error){return {ok:false,code:error.message};}}
    next.savedMaps=next.savedMaps.filter(m=>m.mapId!==id);
    return {...await this.persistMapChange('VISUALIZE_MAP_DELETED',next),deletedMapId:id,canonicalObjectsDeleted:0};
  }
  workingState({readonlySnapshots=false}={}){const history=this.presentationHistory(),current=readonlySnapshots?this.captureWorkingFrame():visualFrame(this.model.snapshot(),false),series={historyFrames:compactFrames(history.history,readonlySnapshots),futureFrames:compactFrames(history.future,readonlySnapshots)},viewStates=this.viewStateProjection(series,readonlySnapshots),activeSnapshot={frame:current,activeViewMode:this.activeViewMode,viewStates,...series,...(this.crossViewTransfer.journal.past.length||this.crossViewTransfer.journal.future.length?{coordinatedTransfers:readonlySnapshots?this.crossViewTransfer.journal:clone(this.crossViewTransfer.journal)}:{})},maps=[...this.savedMaps].map(([mapId,map])=>({mapId,title:map.title,mirrorOf:map.mirrorOf||null,...(map.manualComposition?{manualComposition:true}:{}),snapshot:mapId===this.activeMapId?activeSnapshot:readonlySnapshots?map.snapshot:clone(map.snapshot)})),active=maps.find(map=>map.mapId===this.activeMapId),root=active?.mirrorOf||this.activeMapId;
    // Mirrors share semantic records. Placement, camera, filters and presentation
    // history stay owned by each map; standalone forks have no mirrorOf edge.
    for(const map of maps){
      if(map.mapId===this.activeMapId||(map.mirrorOf||map.mapId)!==root||!map.snapshot)continue;
      const base=map.snapshot.frame,cached=readonlySnapshots?readonlyMirrorFrames.get(base):undefined;
      if(cached&&cached.nodes===current.nodes&&cached.edges===current.edges){
        map.snapshot={...map.snapshot,frame:cached.frame};
        continue;
      }
      const byId=new Map<string,any>(base.nodes.map(node=>[node.id,node]));
      const edgesById=new Map<string,any>(base.edges.map(edge=>[edge.id,edge]));
      const nodes=current.nodes.map(node=>{const placement=byId.get(node.id);return {...(readonlySnapshots?node:clone(node)),
        ...(placement?{x:placement.x,y:placement.y,presentationState:clone(placement.presentationState),views:clone(placement.views)}:{views:[]})};});
      const local=(edge:any)=>edge.kind==='canvas-presentation'||edge.presentationOnly===true;
      const nodeIds=new Set(nodes.map(node=>node.id));
      const edges=[...current.edges.filter(edge=>!local(edge)).map(edge=>({...(readonlySnapshots?edge:clone(edge)),views:edgesById.has(edge.id)?clone(edgesById.get(edge.id).views):[]})),
        ...map.snapshot.frame.edges.filter(edge=>local(edge)&&nodeIds.has(edge.source)&&nodeIds.has(edge.target))];
      const projected={...base,nodes,edges};
      const frame=readonlySnapshots?captureSharedWorkingSnapshot(projected,{cacheCanonical:false,previousSnapshot:cached?.frame}):projected;
      if(readonlySnapshots)readonlyMirrorFrames.set(base,{nodes:current.nodes,edges:current.edges,frame});
      map.snapshot={...map.snapshot,frame};
    }
    const selectedIds=[...this.model.selection],nodeIds=selectedIds.length?new Set(current.nodes.map(node=>node.id)):null;
    const pendingCanonicalOperations=this.provider?.pendingState?.(),pendingCanonicalObjectOperations=this.provider?.objectPendingState?.();
    return {schema:'cep.visualize.working.v2',domain:'visualize',externalAuthority:false,activeMapId:this.activeMapId,savedMaps:maps,activeViewMode:this.activeViewMode,viewStates,...(pendingCanonicalOperations?.length?{pendingCanonicalOperations}:{}),...(pendingCanonicalObjectOperations?.length?{pendingCanonicalObjectOperations}:{}),nodes:current.nodes,edges:current.edges,camera:current.camera,...(current.collections?.length?{collections:current.collections}:{}),selection:selectedIds.filter(id=>nodeIds?.has(id)),historyEncoding:'SPARSE_OWNER_DELTA_V2',...series};}
  restoreWorkingState(payload,{validateOnly=false}={}){
    if(!['cep.visualize.working.v1','cep.visualize.working.v2'].includes(payload?.schema)||payload.externalAuthority!==false||!Array.isArray(payload.nodes)||!Array.isArray(payload.edges))throw Error('VISUALIZE_WORKING_STATE_INVALID');
    if(payload.historyEncoding!==undefined&&!['SPARSE_OWNER_DELTA_V1','SPARSE_OWNER_DELTA_V2'].includes(payload.historyEncoding))throw Error('VISUALIZE_HISTORY_ENCODING_UNSUPPORTED');
    const scope=this.historyScope(),kernel=this.model.interactionKernel;
    const nodeIdsByFrameNodes=new WeakMap<object,Set<string>>();
    const checkedEdgesByFrameNodes=new WeakMap<object,WeakSet<object>>();
    const validFrame=(frame:any)=>{
      if(!Array.isArray(frame?.nodes)||!Array.isArray(frame?.edges)||!frame.camera||frame.camera.zoom<=0)return false;
      let ids=nodeIdsByFrameNodes.get(frame.nodes);
      if(!ids){
        ids=new Set(frame.nodes.map(n=>n?.id));
        if(ids.size!==frame.nodes.length||!frame.nodes.every(n=>typeof n?.id==='string'&&!!n.id&&n.visualizeRepresentation===true))return false;
        const parents=new Map<string,string>(),colors=new Map<string,number>();
        for(const node of frame.nodes){const parent=node.presentationState?.localTreeParentId;if(parent!==undefined&&parent!==null&&typeof parent!=='string')return false;if(parent&&(!ids.has(parent)||parent===node.id))return false;parents.set(node.id,parent||'');}
        // Iterative walk also accepts forests deeper than the JavaScript stack.
        for(const id of parents.keys()){let cursor=id;const path:string[]=[];while(cursor&&colors.get(cursor)!==2){if(colors.get(cursor)===1)return false;colors.set(cursor,1);path.push(cursor);cursor=parents.get(cursor)||'';}for(const member of path)colors.set(member,2);}
        nodeIdsByFrameNodes.set(frame.nodes,ids);
        checkedEdgesByFrameNodes.set(frame.nodes,new WeakSet());
      }
      const checkedEdges=checkedEdgesByFrameNodes.get(frame.nodes);
      if(!checkedEdges.has(frame.edges)){
        const edges=new Set(frame.edges.map(e=>e?.id));
        if(edges.size!==frame.edges.length||!frame.edges.every(e=>typeof e?.id==='string'&&!!e.id&&ids.has(e.source)&&ids.has(e.target)))return false;
        checkedEdges.add(frame.edges);
      }
      return kernel.validateHistory([frame],[],'visualizeRepresentation');
    };
    const validatedSeries=new WeakSet<object>();
    const validSeries=(packed:any[])=>{
      if(validatedSeries.has(packed))return true;
      for(const frame of expandedFrameReferences(packed))if(!validFrame(frame))return false;
      validatedSeries.add(packed);return true;
    };
    // Validate the entire catalog and both history directions before any live
    // geometry, selection, map catalog or canonical pending-intent mutation.
    const restoredMaps=payload.savedMaps===undefined?null:payload.savedMaps;
    if(restoredMaps!==null){
      if(!Array.isArray(restoredMaps)||restoredMaps.length<1||new Set(restoredMaps.map(m=>m?.mapId)).size!==restoredMaps.length||!restoredMaps.some(m=>m?.mapId===payload.activeMapId))throw Error('VISUALIZE_MAP_CATALOG_INVALID');
      for(const entry of restoredMaps){
        if(entry.mirrorOf&&(entry.mirrorOf===entry.mapId||!restoredMaps.some(map=>map.mapId===entry.mirrorOf&&!map.mirrorOf)))throw Error('VISUALIZE_MAP_MIRROR_SOURCE_INVALID');
        if(entry.manualComposition!==undefined&&typeof entry.manualComposition!=='boolean')throw Error('VISUALIZE_MAP_COMPOSITION_INVALID');
        const snapshot=entry?.snapshot,frame=snapshot?.frame;
        if(typeof entry?.mapId!=='string'||!entry.mapId||typeof entry.title!=='string'||!entry.title.trim()||entry.title.length>100||!Array.isArray(frame?.nodes)||!Array.isArray(frame?.edges)||!frame?.camera||!Array.isArray(snapshot.historyFrames)||!Array.isArray(snapshot.futureFrames))throw Error('VISUALIZE_MAP_CATALOG_INVALID');
        if(!validFrame(frame))throw Error('VISUALIZE_MAP_FRAME_INVALID');if(snapshot.activeViewMode!==undefined&&!MODES.includes(snapshot.activeViewMode))throw Error('VISUALIZE_MAP_VIEW_MODE_INVALID');this.validateViewStates(snapshot.viewStates,validSeries);this.crossViewTransfer.validate(snapshot.coordinatedTransfers,entry.mapId,validSeries,(states,series)=>this.validateViewStates(states,series));
        if(!validSeries(snapshot.historyFrames)||!validSeries(snapshot.futureFrames))throw Error('VISUALIZE_MAP_HISTORY_INVALID');
      }
    }
    const restoredViews=this.validateViewStates(payload.viewStates,validSeries);if(payload.activeViewMode!==undefined&&!MODES.includes(payload.activeViewMode))throw Error('VISUALIZE_VIEW_MODE_INVALID');
    const v2=payload.schema==='cep.visualize.working.v2';
    if(v2? !validSeries(payload.historyFrames)||!validSeries(payload.futureFrames):!Array.isArray(payload.history)||!Array.isArray(payload.future)||!payload.history.every(validFrame)||!payload.future.every(validFrame))throw Error('VISUALIZE_WORKING_HISTORY_INVALID');
    const history=validateOnly?[]:v2?expandFrames(payload.historyFrames):payload.history,future=validateOnly?[]:v2?expandFrames(payload.futureFrames):payload.future;
    const ids=new Set(payload.nodes.map(n=>n?.id));
    if(ids.size!==payload.nodes.length||payload.nodes.some(n=>typeof n?.id!=='string'||!n.id)||payload.edges.some(e=>!ids.has(e?.source)||!ids.has(e?.target)))throw Error('VISUALIZE_WORKING_IDENTITY_INVALID');
    const ownedNodes=payload.nodes.filter(n=>n.visualizeRepresentation===true),ownedIds=new Set(ownedNodes.map(n=>n.id));
    if(v2&&ownedNodes.length!==payload.nodes.length)throw Error('VISUALIZE_FOREIGN_SNAPSHOT_REJECTED');
    const ownedEdges=payload.edges.filter(e=>ownedIds.has(e.source)&&ownedIds.has(e.target)),foreignNodes=this.model.nodes.filter(n=>n.visualizeRepresentation!==true),foreignIds=new Set(foreignNodes.map(node=>node.id));
    const foreignEdges=this.model.edges.filter(edge=>
      foreignIds.has(edge.source)&&foreignIds.has(edge.target)||
      (foreignIds.has(edge.source)||foreignIds.has(edge.target))&&
      (foreignIds.has(edge.source)||ownedIds.has(edge.source))&&(foreignIds.has(edge.target)||ownedIds.has(edge.target)));
    if(ownedNodes.some(node=>foreignIds.has(node.id)))throw Error('VISUALIZE_FOREIGN_ID_COLLISION');
    if(!validFrame({nodes:ownedNodes,edges:ownedEdges,camera:payload.camera,collections:payload.collections}))throw Error('VISUALIZE_WORKING_GEOMETRY_INVALID');
    if(payload.selection!==undefined&&(!Array.isArray(payload.selection)||payload.selection.some(id=>typeof id!=='string'||!ownedIds.has(id))||new Set(payload.selection).size!==payload.selection.length))throw Error('VISUALIZE_WORKING_SELECTION_INVALID');
    const collections=new Map<string,NonNullable<SpatialFrame['collections']>[number]>();
    for(const group of this.model.collections){
      const members=group.nodeIds.filter(id=>foreignIds.has(id));
      if(members.length)collections.set(group.id,{...group,nodeIds:members});
    }
    for(const group of clone(payload.collections||[])){
      const foreign=collections.get(group.id);
      collections.set(group.id,foreign?{...group,nodeIds:[...new Set([...group.nodeIds,...foreign.nodeIds])]}:group);
    }
    const selection=payload.selection||[],nextFrame={nodes:[...foreignNodes,...ownedNodes],edges:[...foreignEdges,...ownedEdges],camera:clone(payload.camera),collections:[...collections.values()]};
    if(!kernel.validateHistory([nextFrame],[],null))throw Error('VISUALIZE_WORKING_GEOMETRY_INVALID');
    const relations=payload.pendingCanonicalOperations||[],objects=payload.pendingCanonicalObjectOperations||[];
    if(!Array.isArray(relations)||!Array.isArray(objects))throw Error('VISUALIZE_PENDING_RESTORE_INVALID');
    const hasPending=relations.length>0||objects.length>0;
    if(hasPending&&(!this.provider||typeof this.provider.preparePendingRestore!=='function'||typeof this.provider.restorePendingBatch!=='function'))throw Error('VISUALIZE_PENDING_RESTORE_PROVIDER_REQUIRED');
    if(hasPending)this.provider.preparePendingRestore(relations,objects);
    if(validateOnly)return {ok:true,validated:true,externalAuthority:false};
    // All commits below are synchronous and were preflighted against this exact
    // shared model and existing provider maps; no await can introduce a race.
    const previousMode=this.activeViewMode;this.activeViewMode=payload.activeViewMode||previousMode;
    if(this.model.restore(nextFrame)===false){this.activeViewMode=previousMode;throw Error('VISUALIZE_WORKING_GEOMETRY_INVALID');}
    if(kernel.restoreHistory(history,future,scope)===false)throw Error('VISUALIZE_WORKING_HISTORY_INVALID');
    this.model.syncSelectionProjection();this.model.selectionKernel.replace(selection.filter(id=>this.model.selectionKernel.hasNode(id)),{source:'visualize-reopen'});
    if(hasPending)this.provider.restorePendingBatch(relations,objects);
    if(restoredMaps!==null){this.savedMaps=new Map(restoredMaps.map(m=>[m.mapId,{title:m.title,snapshot:captureSharedWorkingSnapshot(m.snapshot,{cacheCanonical:false}),mirrorOf:m.mirrorOf||null,manualComposition:m.manualComposition===true}]));this.activeMapId=payload.activeMapId;}this.crossViewTransfer.restore(restoredMaps?.find(entry=>entry.mapId===this.activeMapId)?.snapshot?.coordinatedTransfers);
    this.viewStates=Object.fromEntries(Object.entries(restoredViews).map(([mode,state])=>[mode,captureSharedWorkingSnapshot(state,{cacheCanonical:false})]));this.activeViewMode=payload.activeViewMode||this.activeViewMode;this.initializeViewCollections(true);for(const node of this.representationNodes())projectAppearance(node,this.activeViewMode);this.model.syncSelectionProjection();this.model.selectionKernel.replace(selection.filter(id=>this.model.selectionKernel.hasNode(id)&&this.view(this.activeViewMode).containsNode(this.model.nodes.find(n=>n.id===id))),{source:'visualize-reopen-view'});this.workingCameraRestored=true;
    return {ok:true,reopened:true,externalAuthority:false};
  }
  graphNeighborhoodIds(hops=1,origins:Iterable<string>=this.model.selection){
    const eligible=new Set(this.view('GRAPH').representationIds()),selected=[...origins].filter(id=>eligible.has(id));
    if(!selected.length)return eligible;
    const neighbors=new Map<string,string[]>();
    for(const {source,target} of this.relationProjection('GRAPH')){
      if(!neighbors.has(source))neighbors.set(source,[]);
      if(!neighbors.has(target))neighbors.set(target,[]);
      neighbors.get(source)!.push(target);neighbors.get(target)!.push(source);
    }
    const visited=new Set(selected);let frontier=[...visited];
    for(let depth=0;depth<hops&&frontier.length;depth++){
      const next:string[]=[];
      for(const id of frontier)for(const neighbor of neighbors.get(id)||[]){if(!visited.has(neighbor)){visited.add(neighbor);next.push(neighbor);}}
      frontier=next;
    }
    return visited;
  }
  availableWorkingPosition(anchor={x:0,y:0}){
    for(let index=0;index<2048;index++){
      const ring=Math.floor(Math.sqrt(index)),angle=index*2.399963229728653;
      const x=Math.round((anchor.x+Math.cos(angle)*ring*88)/20)*20,y=Math.round((anchor.y+Math.sin(angle)*ring*72)/20)*20;
      if(this.model.nodes.every(node=>Math.abs(node.x-x)>=152||Math.abs(node.y-y)>=82))return {x,y};
    }return {x:Math.max(0,...this.model.nodes.map(node=>node.x))+172,y:anchor.y};
  }
  private appendWorkingRepresentations(items:any[],mode:string,selection:'last'|'all'|'preserve'='last'){
    const availability=this.authoringAvailability();if(!availability.enabled)return {ok:false,code:availability.code,status:availability.code};mode=modeOf(mode);if(!mode)return {ok:false,code:'VISUALIZE_VIEW_MODE_REQUIRED'};if(!Array.isArray(items)||!['last','all','preserve'].includes(selection))return {ok:false,code:'VISUALIZE_BATCH_INPUT_REQUIRED'};if(!items.length)return {ok:true,changed:false,representationIds:[],localWorking:true,canonicalMutation:false};
    // Stage the entire typed intent before one checkpoint. Large additive imports
    // do not clone the growing graph or append a full history frame per item.
    const known=new Set(this.model.nodes.map(node=>node.id)),anchor=this.availableWorkingPosition(this.model.nodes.find(node=>this.model.selection.has(node.id))||{x:0,y:0}),staged=[];
    for(let index=0;index<items.length;index++){const item=items[index];if(!item||typeof item!=='object'||Array.isArray(item)||item.position&&![item.position.x,item.position.y].every(Number.isFinite))return {ok:false,code:'VISUALIZE_SPAWN_POSITION_INVALID'};const id='local-vz-'+globalThis.crypto.randomUUID();if(known.has(id))return {ok:false,code:'VISUALIZE_IDENTITY_COLLISION'};known.add(id);const position=item.position||{x:anchor.x+(index%32)*220,y:anchor.y+Math.floor(index/32)*140};staged.push(this.nodeFromRepresentation({representationId:id,label:String(item.label||id),views:[mode],...position,canonicalRef:null,presentationState:{scope:'USER_OWNED_LOCAL_WORKING',canvasLocal:false,...(mode==='TREE'?{localTreeParentId:''}:{})}}));}
    if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};for(const node of staged)this.model.nodes.push(node);this.model.syncSelectionProjection();const representationIds=staged.map(node=>node.id);if(selection!=='preserve'&&mode===this.activeViewMode)this.model.selectionKernel.replace(selection==='all'?representationIds:[representationIds.at(-1)],{source:'visualize-create'});return {ok:true,changed:true,representationIds,localWorking:true,canonicalMutation:false};
  }
  createWorkingRepresentations({items=[],mode=this.activeViewMode,selection='last'}:{items?:{label?:string;position?:{x:number;y:number}|null}[];mode?:string;selection?:'last'|'all'|'preserve'}={}){return this.appendWorkingRepresentations(items,mode,selection);}
  createWorkingRepresentation({label='',mode=this.activeViewMode,position=null}:{label?:string;mode?:string;position?:{x:number;y:number}|null}={}){position??=this.creationPosition?.()||null;const result=this.appendWorkingRepresentations([{label,position}],mode);return result.ok?{ok:true,representationId:result.representationIds[0],localWorking:true,canonicalMutation:false}:result;}

  editWorkingRepresentation({representationId,representationIds=[],label,dx=0,dy=0,mode=this.activeViewMode}:VisualizeCommandPayload={}){if(!this.authoringAvailability().enabled)return {ok:false,code:this.authoringAvailability().code,status:this.authoringAvailability().code};const ids=representationId?[representationId]:representationIds;if(ids.length!==1)return {ok:false,code:'ONE_REPRESENTATION_REQUIRED'};const node=this.model.nodes.find(n=>n.id===ids[0]);if(!node)return {ok:false,code:'STALE_SELECTION'};if(node.visualizeRepresentation!==true)return {ok:false,code:'VISUALIZE_FOREIGN_OWNER_MUTATION_REJECTED'};if(!modeOf(mode)||modeOf(mode)!==this.activeViewMode||!this.view(mode).containsNode(node))return {ok:false,code:'VISUALIZE_SELECTION_OUTSIDE_VIEW'};if(canonicalObjectId(node))return {ok:false,code:'VISUALIZE_CANONICAL_TITLE_OWNER_REQUIRED',reason:'Edit this title through its canonical source owner.'};if(typeof label!=='string'||!finite(dx)||!finite(dy))return {ok:false,code:'REPRESENTATION_EDIT_INPUT_REQUIRED'};if(!finite(node.x)||!finite(node.y)||!Number.isFinite(Number(node.x)+Number(dx))||!Number.isFinite(Number(node.y)+Number(dy))||(Number(dx)!==0&&Number(node.x)+Number(dx)===Number(node.x))||(Number(dy)!==0&&Number(node.y)+Number(dy)===Number(node.y)))return {ok:false,code:'VISUALIZE_NON_FINITE_GEOMETRY_REJECTED',canonicalMutation:false};if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};node.label=label;node.x+=Number(dx);node.y+=Number(dy);return {ok:true,representationId:node.id,localWorking:true,canonicalMutation:false};}
  setRepresentationAppearance({representationId,iconKey='',displayType='',mode=this.activeViewMode}:{representationId:string;iconKey?:string;displayType?:string;mode?:string}){
    if(!this.authoringAvailability().enabled)return {ok:false,code:'READ_ONLY'};
    const node=this.model.nodes.find(n=>n.id===representationId&&n.visualizeRepresentation===true);if(!node)return {ok:false,code:'REPRESENTATION_NOT_FOUND'};
    if(!modeOf(mode)||modeOf(mode)!==this.activeViewMode||!this.view(mode).containsNode(node))return {ok:false,code:'VISUALIZE_SELECTION_OUTSIDE_VIEW'};
    if(!validSpatialIconKey(iconKey)||typeof displayType!=='string'||displayType.length>80)return {ok:false,code:'REPRESENTATION_APPEARANCE_INVALID'};
    if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
    const state:any=node.presentationState||{},key=modeOf(mode);node.presentationState={...state,defaultViewAppearance:state.defaultViewAppearance??appearanceFor(state,key),viewAppearance:{...state.viewAppearance,[key]:{iconKey,displayType}},iconKey,displayType};return {ok:true,representationId,presentationOnly:true,canonicalMutation:false};
  }
  linkWorkingRelations({items=[],mode=this.activeViewMode}:{items?:{source:string;target:string;type?:string;direction?:string;label?:string}[];mode?:string}={}){
    const availability=this.authoringAvailability();if(!availability.enabled)return {ok:false,code:availability.code,status:availability.code};if(!Array.isArray(items))return {ok:false,code:'VISUALIZE_BATCH_INPUT_REQUIRED'};const keyMode=modeOf(mode);if(!keyMode||keyMode!==this.activeViewMode)return {ok:false,code:'VISUALIZE_VIEW_MODE_REQUIRED'};const owned=new Set(this.view(keyMode).representationIds()),keys=new Set<string>(),knownIds=new Set(this.model.edges.map(edge=>edge.id)),key=(type,source,target)=>JSON.stringify([type,source,target]);for(const edge of this.relationProjection(keyMode)){keys.add(key(edge.type,edge.source,edge.target));if(edge.direction==='bidirectional')keys.add(key(edge.type,edge.target,edge.source));}const staged=[];
    for(const item of items){if(!item||typeof item!=='object'||!owned.has(item.source)||!owned.has(item.target))return {ok:false,code:'VISUALIZE_FOREIGN_OWNER_RELATION_REJECTED'};const type=item.type||'connects',direction=item.direction||'directed',identity=key(type,item.source,item.target);if(keys.has(identity))return {ok:false,code:'RELATION_EXISTS'};keys.add(identity);if(direction==='bidirectional')keys.add(key(type,item.target,item.source));const id='local-vz-edge-'+globalThis.crypto.randomUUID();if(knownIds.has(id))return {ok:false,code:'VISUALIZE_IDENTITY_COLLISION'};knownIds.add(id);staged.push({id,source:item.source,target:item.target,type,direction,label:String(item.label||'')});}
    try{const edges=this.model.relations(staged,this.historyScope());for(let index=0;index<edges.length;index++){edges[index].kind='user-working-relation';(edges[index] as any).label=staged[index].label;(edges[index] as any).views=[keyMode];}return {ok:true,edgeIds:edges.map(edge=>edge.id),localWorking:true,canonicalMutation:false};}catch(error){return {ok:false,code:error.message};}
  }
  linkWorkingRepresentations({representationIds=[],source,target,type='connects',direction='directed',label='',mode=this.activeViewMode}:VisualizeCommandPayload={}){if(!this.authoringAvailability().enabled)return {ok:false as const,code:this.authoringAvailability().code,status:this.authoringAvailability().code};const ids=source&&target?[source,target]:representationIds;if(ids.length!==2)return {ok:false as const,code:'TWO_ENDPOINTS_REQUIRED'};const keyMode=modeOf(mode);if(!keyMode||keyMode!==this.activeViewMode||ids[0]===ids[1]||this.view(keyMode).eligibleIds(ids).size!==2)return {ok:false as const,code:'VISUALIZE_FOREIGN_OWNER_RELATION_REJECTED'};const existing=this.relationProjection(keyMode).find(edge=>edge.type===type&&(edge.source===ids[0]&&edge.target===ids[1]||edge.direction==='bidirectional'&&edge.source===ids[1]&&edge.target===ids[0]));if(existing)return {ok:false as const,code:'RELATION_EXISTS'};try{const edge:SpatialRelationRecord=this.model.relation(ids[0],ids[1],type,direction,null,this.historyScope());edge.id='local-vz-edge-'+globalThis.crypto.randomUUID();edge.kind='user-working-relation';(edge as any).label=String(label);edge.views=[keyMode];return {ok:true as const,edge:clone(edge),localWorking:true,canonicalMutation:false};}catch(error){return {ok:false as const,code:error.message};}}
  updateWorkingRelation({id,source,target,type='connects',direction='directed',label=''}:{id:string;source:string;target:string;type?:string;direction?:string;label?:string}){
    if(!this.authoringAvailability().enabled)return {ok:false as const,code:'READ_ONLY'};
    const existing=this.relationProjection().find(edge=>edge.id===id&&editableWorkingEdge(edge)&&(edge.kind!=='canvas-presentation'||this.activeViewMode==='CANVAS'));
    if(!existing)return {ok:false as const,code:'VISUALIZE_WORKING_RELATION_REQUIRED'};
    if(source===target||this.view(this.activeViewMode).eligibleIds([source,target]).size!==2)return {ok:false as const,code:'VISUALIZE_FOREIGN_OWNER_RELATION_REJECTED'};
    // Canvas presentation connectors keep their own type and metadata. They
    // are not admitted to the generic working-relation constructor.
    if(existing.kind==='canvas-presentation'){
      if(type!=='canvas-only'||!['directed','bidirectional'].includes(direction))return {ok:false as const,code:'VISUALIZE_CANVAS_LINK_TYPE_REQUIRED'};
      if(this.relationProjection().some(edge=>edge.id!==id&&edge.type===type&&(edge.source===source&&edge.target===target||edge.direction==='bidirectional'&&edge.source===target&&edge.target===source)))return {ok:false as const,code:'RELATION_EXISTS'};
      const index=this.model.edges.findIndex(edge=>edge.id===id&&edge.kind==='canvas-presentation');
      if(index<0||this.model.checkpoint(this.historyScope())===false)return {ok:false as const,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
      const edge={...this.model.edges[index],source,target,type,direction,label:String(label),views:['CANVAS']};
      this.model.edges[index]=edge;
      return {ok:true as const,edge:clone(edge),localWorking:true,canonicalMutation:false};
    }
    if(this.relationProjection().some(edge=>edge.id!==id&&edge.type===type&&(edge.source===source&&edge.target===target||edge.direction==='bidirectional'&&edge.source===target&&edge.target===source)))return {ok:false as const,code:'RELATION_EXISTS'};
    try{const mode=this.activeViewMode,otherViews=viewsOf(existing).filter(view=>view!==mode);if(!otherViews.length){const edge=this.model.relation(source,target,type,direction,id,this.historyScope());Object.assign(edge,{kind:existing.kind,label:String(label),views:[mode]});return {ok:true as const,edge:clone(edge),localWorking:true,canonicalMutation:false};}const replacementId='local-vz-edge-'+globalThis.crypto.randomUUID();const edge=this.model.relations([{id:replacementId,source,target,type,direction}],this.historyScope())[0];Object.assign(edge,{kind:'user-working-relation',label:String(label),views:[mode]});existing.views=otherViews;return {ok:true as const,edge:clone(edge),previousRelationId:id,localWorking:true,canonicalMutation:false};}catch(error){return {ok:false as const,code:error.message};}
  }
  removeWorkingRelation({id}:{id:string}){
    if(!this.authoringAvailability().enabled)return {ok:false,code:'READ_ONLY'};
    const edge=this.relationProjection().find(e=>e.id===id&&editableWorkingEdge(e)&&(e.kind!=='canvas-presentation'||this.activeViewMode==='CANVAS'));if(!edge)return {ok:false,code:'VISUALIZE_WORKING_RELATION_REQUIRED'};
    if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};const removed=clone(edge);edge.views=viewsOf(edge).filter(mode=>mode!==this.activeViewMode);return {ok:true,removed,localWorking:true,canonicalMutation:false};
  }
  /** Local working hierarchy is presentation state, never imported canonical containment. */
  workingHierarchyProjection(){
    const rows=this.representationProjection('TREE').representations,owned=new Map(rows.map(item=>[item.representationId,item]));
    if(!rows.some(item=>item.presentationState?.localTreeParentId!==undefined))return {ok:false,status:'NO_LOCAL_WORKING_HIERARCHY',canonical:false,nodes:[]};
    const children=new Map(rows.map(row=>[row.representationId,[]])),roots=[];
    for(const row of rows){const parent=String(row.presentationState?.localTreeParentId||'');const node={...clone(row),children:children.get(row.representationId)};
      if(parent&&parent!==row.representationId&&owned.has(parent))children.get(parent).push(node);else roots.push(node);
    }
    return {ok:true,status:'LOCAL_WORKING_HIERARCHY',canonical:false,source:'VISUALIZE_LOCAL_WORKING_PRESENTATION',mutation:'LOCAL_WORKING_EDITABLE',nodes:roots};
  }
  /** Identity-fenced hierarchy token: undo/redo ABA is distinct even at equal history lengths. */
  treePlacementToken(){
    const history=this.presentationHistory(),identity=frame=>{if(!frame)return 0;let id=TREE_FRAME_IDENTITIES.get(frame);if(!id){id=++treeFrameSequence;TREE_FRAME_IDENTITIES.set(frame,id);}return id;};
    return JSON.stringify([this.activeMapId,this.activeViewMode,this.authoringAvailability().enabled,this.model.activeMode,history.history.length,history.future.length,identity(history.history.at(-1)),identity(history.future.at(-1)),this.representationNodes().map(n=>[n.id,n.presentationState?.localTreeParentId??null,!!n.locked,viewsOf(n)])]);
  }
  /** Exact projection for the registered current-map mutators only. Those
   * commands never edit inactive catalogs; durable save/restore still compares
   * the entire working snapshot. History identity includes undo/redo ABA. */
  workingMutationSnapshot=null;
  workingMutationToken(){const nodes=this.representationNodes(),ids=new Set(nodes.map(n=>n.id));return this.workingMutationSnapshot=captureSharedWorkingSnapshot([this.treePlacementToken(),nodes,this.model.edges.filter(e=>ids.has(e.source)&&ids.has(e.target)&&e.canonicalProjection!==true),this.model.collections,this.model.camera,[...this.model.selection]],{cacheCanonical:false,previousSnapshot:this.workingMutationSnapshot});}
  inspectWorkingTreePlacement({representationId,parentRepresentationId=null,beforeRepresentationId=null,afterRepresentationId=null,insertionIndex=null,expectedPlacementToken=null}:{representationId?:string;parentRepresentationId?:string|null;beforeRepresentationId?:string|null;afterRepresentationId?:string|null;insertionIndex?:number|null;expectedPlacementToken?:string|null}={}){
    const availability=this.authoringAvailability();if(!availability.enabled)return {ok:false as const,code:availability.code,status:availability.code};
    if(!['author','live'].includes(this.model.activeMode))return {ok:false as const,code:'MODE_FORBIDS_ACTION',status:'READ_ONLY'};
    if(this.activeViewMode!=='TREE')return {ok:false as const,code:'VISUALIZE_VIEW_MODE_REQUIRED'};if(expectedPlacementToken!==null&&expectedPlacementToken!==this.treePlacementToken())return {ok:false as const,code:'VISUALIZE_TREE_STALE_PLACEMENT'};
    const id=String(representationId||''),parentId=String(parentRepresentationId||''),owned=new Map(this.representationNodes().map(node=>[node.id,node]));
    const child=owned.get(id),visible=new Set(this.view('TREE').representationIds());if(!child||!visible.has(id))return {ok:false as const,code:'VISUALIZE_TREE_FOREIGN_OR_STALE_CHILD'};
    if(parentId&&(!owned.has(parentId)||!visible.has(parentId)||parentId===id))return {ok:false as const,code:'VISUALIZE_TREE_INVALID_PARENT'};
    // Moving a subtree also moves its locked descendants. Respect that genuine lock boundary.
    const visited=new Set([id]);let cursor=parentId;
    while(cursor){if(visited.has(cursor))return {ok:false as const,code:'VISUALIZE_TREE_CYCLE_REJECTED'};visited.add(cursor);cursor=String(owned.get(cursor)?.presentationState?.localTreeParentId||'');if(cursor&&!owned.has(cursor))return {ok:false as const,code:'VISUALIZE_TREE_BROKEN_ANCESTRY'};}
    const oldParent=String(child.presentationState?.localTreeParentId||'');
    if(child.locked||owned.get(parentId)?.locked||owned.get(oldParent)?.locked)return {ok:false as const,code:'SPATIAL_POSITION_LOCKED'};
    for(const node of owned.values()){if(!node.locked)continue;const seen=new Set();let ancestor=String(node.presentationState?.localTreeParentId||'');while(ancestor&&!seen.has(ancestor)){if(ancestor===id)return {ok:false as const,code:'SPATIAL_POSITION_LOCKED'};seen.add(ancestor);ancestor=String(owned.get(ancestor)?.presentationState?.localTreeParentId||'');}}
    if(beforeRepresentationId&&afterRepresentationId)return {ok:false as const,code:'VISUALIZE_TREE_INSERTION_ANCHOR_AMBIGUOUS'};
    const siblings=[...owned.values()].filter(n=>visible.has(n.id)&&n.id!==id&&String(n.presentationState?.localTreeParentId||'')===parentId),anchor=beforeRepresentationId||afterRepresentationId;
    if(anchor&&!siblings.some(n=>n.id===anchor))return {ok:false as const,code:'VISUALIZE_TREE_INSERTION_ANCHOR_INVALID'};
    if(insertionIndex!==null&&(!Number.isSafeInteger(insertionIndex)||insertionIndex<0||insertionIndex>siblings.length))return {ok:false as const,code:'VISUALIZE_TREE_INSERTION_INDEX_INVALID'};
    const oldIndex=[...owned.values()].filter(n=>visible.has(n.id)&&String(n.presentationState?.localTreeParentId||'')===oldParent).findIndex(n=>n.id===id);
    const index=anchor?siblings.findIndex(n=>n.id===anchor)+(afterRepresentationId?1:0):insertionIndex??(oldParent===parentId?oldIndex:siblings.length);
    if(anchor&&insertionIndex!==null&&index!==insertionIndex)return {ok:false as const,code:'VISUALIZE_TREE_INSERTION_ANCHOR_INDEX_MISMATCH'};
    const siblingIds=siblings.map(n=>n.id);siblingIds.splice(index,0,id);
    return {ok:true as const,representationId:id,parentRepresentationId:parentId||null,insertionIndex:index,siblingIds,beforeRepresentationId:siblings[index]?.id||null,afterRepresentationId:siblings[index-1]?.id||null,operation:oldParent===parentId?(parentId?'REORDER_SIBLING':'MOVE_ROOT'):parentId?'REPARENT':'DETACH_TO_ROOT',status:oldParent===parentId&&index===oldIndex&&child.presentationState?.localTreeParentId!==undefined?'NO_CHANGE':'READY'};
  }
  reorderWorkingTree({representationId,direction='up'}:{representationId:string;direction?:string}){
    if(!['up','down'].includes(direction))return {ok:false,code:'TREE_DIRECTION_INVALID'};
    const node=this.representationNodes().find(n=>n.id===representationId);if(!node)return {ok:false,code:'VISUALIZE_TREE_FOREIGN_OR_STALE_CHILD'};
    const parent=String(node.presentationState?.localTreeParentId||''),siblings=this.representationNodes().filter(n=>this.view('TREE').containsNode(n)&&String(n.presentationState?.localTreeParentId||'')===parent),index=siblings.indexOf(node),next=index+(direction==='up'?-1:1);
    if(next<0||next>=siblings.length)return {ok:false,code:'TREE_SIBLING_BOUNDARY'};
    return this.reparentWorkingRepresentation({representationId,parentRepresentationId:parent||null,insertionIndex:next});
  }
  reparentWorkingRepresentation(payload:Parameters<VisualizeDomainAdapter['inspectWorkingTreePlacement']>[0]={}){
    const placement=this.inspectWorkingTreePlacement(payload);if(!placement.ok)return placement;
    if(placement.status==='NO_CHANGE')return {...placement,localWorking:true,canonicalMutation:false};
    if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
    const child=this.representationNodes().find(n=>n.id===placement.representationId);
    child.presentationState={...child.presentationState,localTreeParentId:placement.parentRepresentationId||''};
    this.model.nodes.splice(this.model.nodes.indexOf(child),1);
    const next=this.model.nodes.find(n=>n.id===placement.beforeRepresentationId),previous=this.model.nodes.find(n=>n.id===placement.afterRepresentationId),position=next?this.model.nodes.indexOf(next):previous?this.model.nodes.indexOf(previous)+1:this.model.nodes.length;
    this.model.nodes.splice(position,0,child);
    return {...placement,status:'LOCAL_WORKING_TREE_REPARENTED',localWorking:true,canonicalMutation:false};
  }
  workingPathProjection(){
    const rows=this.representationProjection('PATH').representations;
    return [...rows].sort((a,b)=>{
      const aOrder=a.presentationState?.localPathOrder,bOrder=b.presentationState?.localPathOrder;
      if(aOrder===undefined&&bOrder===undefined)return 0;
      return (Number.isFinite(aOrder)?aOrder:Number.MAX_SAFE_INTEGER)-(Number.isFinite(bOrder)?bOrder:Number.MAX_SAFE_INTEGER);
    });
  }
  moveWorkingPathStep({representationId,representationIds=[],direction='up',beforeRepresentationId}:{representationId?:string;representationIds?:string[];direction?:string;beforeRepresentationId?:string}={}){if(!this.authoringAvailability().enabled)return {ok:false,code:this.authoringAvailability().code};if(this.activeViewMode!=='PATH')return {ok:false,code:'VISUALIZE_VIEW_MODE_REQUIRED'};const ids=stableIds(representationIds.length?representationIds:[representationId]);if(ids.length>1){

      if(direction!=='up'&&direction!=='down')return {ok:false,code:'VISUALIZE_PATH_DIRECTION_REQUIRED',canonicalMutation:false};
      const rows=this.workingPathProjection(),allowed=new Set(rows.map(row=>row.representationId));
      if(ids.some(id=>!allowed.has(id)))return {ok:false,code:'VISUALIZE_PATH_FOREIGN_OR_STALE_STEP',canonicalMutation:false};
      const group=new Set(ids),last=rows.length-1;
      if(beforeRepresentationId===undefined&&((direction==='up'&&group.has(rows[0]?.representationId))||(direction==='down'&&group.has(rows[last]?.representationId))))return {ok:false,code:'VISUALIZE_PATH_REORDER_BOUNDARY',canonicalMutation:false};
      const owned=new Map(this.representationNodes().map(n=>[n.id,n]));
      if(rows.some(row=>!owned.has(row.representationId))||ids.some(id=>owned.get(id)?.locked===true||owned.get(id)?.presentationState?.locked===true))return {ok:false,code:'VISUALIZE_PATH_FOREIGN_OWNER_OR_LOCKED_STEP',canonicalMutation:false};
      const amended=[...rows];
      if(beforeRepresentationId!==undefined){const target=String(beforeRepresentationId);if(!allowed.has(target)||group.has(target))return {ok:false,code:'VISUALIZE_PATH_INVALID_DROP_TARGET',canonicalMutation:false};const moving=rows.filter(row=>group.has(row.representationId)),rest=rows.filter(row=>!group.has(row.representationId)),at=rest.findIndex(row=>row.representationId===target);rest.splice(at,0,...moving);amended.splice(0,amended.length,...rest);}
      else if(direction==='up'){for(let i=1;i<amended.length;i++)if(group.has(amended[i].representationId)&&!group.has(amended[i-1].representationId))[amended[i-1],amended[i]]=[amended[i],amended[i-1]];}
      else{for(let i=amended.length-2;i>=0;i--)if(group.has(amended[i].representationId)&&!group.has(amended[i+1].representationId))[amended[i],amended[i+1]]=[amended[i+1],amended[i]];}
      if(amended.every((row,index)=>row.representationId===rows[index].representationId))return {ok:true,status:'NO_CHANGE',representationIds:ids,canonicalMutation:false};
      if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE',canonicalMutation:false};
      amended.forEach((row,index)=>{const node=owned.get(row.representationId);if(node)node.presentationState={...node.presentationState,localPathOrder:index};});
      return {ok:true,status:'LOCAL_WORKING_PATH_GROUP_REORDERED',representationIds:ids,direction,localWorking:true,canonicalMutation:false};
    }
    representationId=ids[0];
    const id=String(representationId||''),step=direction==='up'?-1:direction==='down'?1:null;
    if(beforeRepresentationId===undefined&&!step)return {ok:false,code:'VISUALIZE_PATH_DIRECTION_REQUIRED'};
    const rows=this.workingPathProjection(),current=rows.findIndex(row=>row.representationId===id);
    if(current<0)return {ok:false,code:'VISUALIZE_PATH_FOREIGN_OR_STALE_STEP'};
    const group=rows;
    const at=group.findIndex(row=>row.representationId===id),target=beforeRepresentationId===undefined?null:group.findIndex(row=>row.representationId===beforeRepresentationId),to=target===null?at+step:target>at?target-1:target;
    if(to<0||to>=group.length)return {ok:false,code:'VISUALIZE_PATH_REORDER_BOUNDARY'};
    if(to===at)return {ok:true,status:'NO_CHANGE',representationId:id,localWorking:true,canonicalMutation:false};
    const owned=new Map(this.representationNodes().map(n=>[n.id,n]));
    if(!owned.has(id)||!owned.has(group[to].representationId)||owned.get(id)?.locked===true||owned.get(id)?.presentationState?.locked===true)return {ok:false,code:'VISUALIZE_PATH_FOREIGN_OWNER_MUTATION_REJECTED'};
    if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
    const amended=[...group];amended.splice(to,0,amended.splice(at,1)[0]);
    amended.forEach((row,index)=>{const node=owned.get(row.representationId);if(node)node.presentationState={...node.presentationState,localPathOrder:index};});
    return {ok:true,status:'LOCAL_WORKING_PATH_REORDERED',representationId:id,direction,localWorking:true,canonicalMutation:false};
  }
  saveWorking(){if(!this.authoringAvailability().enabled)return Promise.resolve({ok:false,code:this.authoringAvailability().code,draftRetained:true});
    if(!this.persistence)return Promise.resolve({ok:false,code:'WORKING_STATE_STORAGE_UNAVAILABLE',draftRetained:true});
    let capturedSnapshot;try{capturedSnapshot=captureSharedWorkingSnapshot(this.workingState({readonlySnapshots:true}),{cacheCanonical:false});}catch(error){return Promise.resolve({ok:false,code:String(error?.code||error?.message||error),draftRetained:true,workingStateRetained:true,saveState:'SAVE_FAILED'});}const conflictBase=this.workingConflictBase;
    const existing=this.pendingExplicitSave;
    if(existing&&existing.conflictBase===conflictBase&&sameDomainWorkingSnapshots(existing.captured,capturedSnapshot))return existing.promise;
    const snapshotPending=Promise.resolve(capturedSnapshot),base=conflictBase||this.persistence.baselines?.get(this.workingStateId),mergeBase=base&&Object.isFrozen(base.payload)?{...base}:clone(base);
    snapshotPending.catch(()=>undefined);
    // Serialize explicit saves independently of the draft-preservation clock. Never let an
    // older delayed receipt replace a more recent committed snapshot or clear dirty state.
    const run=async()=>{
      try{
         // The existing persistence owner cancels its pending debounce and
         // drains an already admitted autosave before this explicit capture.
         // An explicit Save must not start a redundant second autosave.
         if(!this.workingPersistenceBinding?.runExclusiveSave)await this.workingPersistenceBinding?.settle?.();
        const captured=await snapshotPending;let receipt:any,accepted=captured;
        const reconcile=async()=>{if(!mergeBase)throw Error('WORKING_MERGE_BASE_UNAVAILABLE');this.workingConflictBase=mergeBase;const merged=await this.persistence.reconcileMerge(this.workingStateId,captured,{base:mergeBase,validate:payload=>this.verifyMapState(payload),merge:(base,local,remote)=>this.mergeWorkingPayload(base,local,remote),guard:()=>sameDomainWorkingSnapshots(this.workingState({readonlySnapshots:true}),captured)});if(!merged.ok){this.workingMergeConflict=clone(merged);return merged;}accepted=merged.mergedPayload;return merged;};
        if(this.workingConflictBase)receipt=await reconcile();else try{receipt=await this.persistence.save(this.workingStateId,captured);}catch(error){if(!/REVISION_CONFLICT|OPERATION_FENCED/.test(String(error.message||error)))throw error;receipt=await reconcile();}
        if(!receipt.ok)return receipt;
        const durable=receipt?.ok===true&&receipt.persisted===true&&receipt.readback===true&&receipt.currentStateMatches===true&&Number.isSafeInteger(receipt.revision)&&receipt.revision>0;
        if(!durable)return {ok:false,code:receipt?.code||'VISUALIZE_SAVE_COMMIT_UNVERIFIED',draftRetained:true,providerReceipt:clone(receipt??null)};
        if((receipt.historicalReplay===true||receipt.duplicateReplay===true)&&(!Number.isSafeInteger(receipt.currentRevision)||receipt.currentRevision!==receipt.revision)){
          return {ok:false,code:'VISUALIZE_SAVE_HISTORICAL_REPLAY_NOT_CURRENT',draftRetained:true,providerReceipt:clone(receipt)};
        }
        const cached=this.persistence.baselines?.get(this.workingStateId),observed=receipt.readback===true&&cached?.revision===receipt.revision&&cached?.digest===receipt.digest&&this.persistence.versions?.get(this.workingStateId)===receipt.revision?cached:await this.persistence.read(this.workingStateId,null,'COMMITTED',true);
        if(observed?.ok!==true||canonicalWorking(observed.slotIdentity)!==canonicalWorking({domain:'visualize',stateId:this.workingStateId,slotKind:'COMMITTED'})||observed.revision!==receipt.revision||observed.digest!==receipt.digest||canonicalWorking(observed.slotIdentity)!==canonicalWorking(receipt.slotIdentity)||!sameDomainWorkingSnapshots(observed.payload,accepted))return {ok:false,code:'VISUALIZE_SAVE_CURRENT_READBACK_MISMATCH',draftRetained:true,providerReceipt:clone(receipt)};
        const durableReceipt={...receipt,persistedPendingCanonicalOperations:clone(observed.payload?.pendingCanonicalOperations||[])};
        const currentMatches=!receipt.merged&&this.workingPersistenceBinding?this.workingPersistenceBinding.acceptCommittedSnapshot(captured):sameDomainWorkingSnapshots(this.workingState({readonlySnapshots:true}),captured);
        if(!currentMatches){if(this.workingPersistenceBinding&&!this.workingPersistenceBinding.needsPreservation())this.workingPersistenceBinding.changed();return this.lastSaveReceipt={...durableReceipt,ok:true,persisted:false,currentStateMatches:false,workingStateRetained:true,code:'VISUALIZE_SAVE_NEWER_LOCAL_EDITS',saveState:'EARLIER_SNAPSHOT_SAVED_NEWER_EDITS_PENDING',persistedCapturedState:true,draftRetained:true,providerReceipt:clone(receipt)};}
        if(receipt.merged){this.restoreWorkingState(accepted);this.workingPersistenceBinding?.acceptCommittedSnapshot?.(accepted);}
        this.lastSaveReceipt=clone(durableReceipt);this.retainHydratedCommittedSnapshot(accepted);this.workingConflictBase=null;this.workingMergeConflict=null;
        return durableReceipt;
      }catch(error){return {ok:false,code:String(error?.code||error?.message||error),draftRetained:true};}
    };
    const pending=this.workingPersistenceBinding?.runExclusiveSave?this.workingPersistenceBinding.runExclusiveSave(run):this.workingSaveQueue.catch(()=>undefined).then(run);
    this.workingSaveQueue=pending;
    const entry={captured:capturedSnapshot,conflictBase,promise:pending};this.pendingExplicitSave=entry;
    void pending.finally(()=>{if(this.pendingExplicitSave===entry)this.pendingExplicitSave=null;}).catch(()=>undefined);
    return pending;
  }
  mergeWorkingPayload(base:any,local:any,remote:any,choices?:Record<string,'local'|'remote'>){return mergeVisualWorkingState(base,local,remote,{compactFrames,expandFrames,visualFrame},choices);}
  async resolveWorkingConflict(choices:Record<string,'local'|'remote'>){
    const conflict=this.workingMergeConflict;if(conflict?.code!=='WORKING_MERGE_CONFLICT')return {ok:false,code:'VISUALIZE_NO_WORKING_MERGE_CONFLICT'};
    if(canonicalWorking(this.workingState())!==canonicalWorking(conflict.local))return {ok:false,code:'VISUALIZE_CONFLICT_NEWER_LOCAL_EDITS',draftRetained:true};
    if(conflict.requiresWholeVersionChoice&&!['local','remote'].includes(choices['']))throw Error('WORKING_MERGE_EXPLICIT_CHOICE_REQUIRED');
    const resolved=conflict.requiresWholeVersionChoice?clone(choices['']==='local'?conflict.local:conflict.remote.payload):this.mergeWorkingPayload(conflict.base.payload,conflict.local,conflict.remote.payload,choices).payload;this.verifyMapState(resolved);this.restoreWorkingState(resolved);this.workingConflictBase=clone(conflict.remote);this.workingMergeConflict=null;this.workingPersistenceBinding?.changed?.();return this.saveWorking();
  }
  nodeFromRepresentation(item:Partial<SpatialNodeRecord>&{representationId:string}):SpatialNodeRecord{return {id:item.representationId,representationId:item.representationId,visualizeRepresentation:true,x:finite(item.x)?Number(item.x):0,y:finite(item.y)?Number(item.y):0,label:item.label||item.representationId,type:item.type||'representation',canonicalRef:clone(item.canonicalRef||null),views:viewsOf(item),presentationState:{scope:'REPRESENTATION_PRESENTATION_ONLY',canvasLocal:true,...clone(item.presentationState||{})}};}
  get representations(){return this.representationRecords();}
  representationNodes(){return this.model.nodes.filter(node=>node?.visualizeRepresentation===true);}
  representationRecordFromNode(node){return {representationId:String(node.id),label:node.label||String(node.id),type:node.type||'representation',x:Number(node.x),y:Number(node.y),views:viewsOf(node),canonicalRef:clone(node.canonicalRef||null),presentationState:clone(node.presentationState||{scope:'REPRESENTATION_PRESENTATION_ONLY'}),canonicalObjectCloned:false};}
  representationRecords(){return this.representationNodes().map(node=>this.representationRecordFromNode(node));}
  representationRecord(id){const node=this.model.nodes.find(item=>item?.visualizeRepresentation===true&&String(item.id)===String(id));return node?this.representationRecordFromNode(node):null;}
  providerDescriptor(){
    if(!this.provider)return {providerId:'UNAVAILABLE',authority:'UNAVAILABLE'};
    try{return clone(typeof this.provider.descriptor==='function'?this.provider.descriptor():{})||{};}catch{return {providerId:'UNKNOWN',authority:'UNAVAILABLE'};}
  }
  syncCanonicalProjection(){
    const projection=this.canonicalProjection();if(projection.ok!==true||projection.canonical!==true)return {ok:false,code:'VISUALIZE_CANONICAL_PROJECTION_NOT_ADMITTED'};
    const rows=new Map(),existing=this.representationNodes(),represented=new Set(),newNodes=[],invalid=[];
    const manual=this.savedMaps.get(this.activeMapId)?.manualComposition===true;
    for(const row of projection.objects||[]){const id=String(row.objectId||row.id||'');if(!id||rows.has(id)||!row.canonicalRef)return {ok:false,code:'VISUALIZE_CANONICAL_OBJECT_IDENTITY_INVALID'};rows.set(id,row);}
    for(const node of existing){if(node.canonicalRef)represented.add(canonicalObjectId(node));}
    // Validate all new IDs and relation endpoints before mutating a shared SpatialModel.
    const existingIds=new Map(this.model.nodes.map(n=>[String(n.id),n]));let index=0;
    for(const [id,row] of rows){if(manual||represented.has(id))continue;const representationId='cep-doc:'+id;
      if(existingIds.has(representationId))return {ok:false,code:'VISUALIZE_SHARED_SOURCE_ID_COLLISION'};
      const node=this.nodeFromRepresentation({representationId,canonicalRef:{...clone(row.canonicalRef),projectionObjectId:id,revision:String(row.revision)},label:String(row.title||id),type:'representation',x:80+((existing.length+index)%5)*160,y:80+Math.floor((existing.length+index)/5)*110,views:[this.activeViewMode],presentationState:{scope:'REPRESENTATION_PRESENTATION_ONLY',canvasLocal:true}});
      index++;newNodes.push(node);existingIds.set(representationId,node);
    }
    const activeRefs=new Map<string,string>();for(const n of [...existing,...newNodes]){const id=canonicalObjectId(n);if(n.canonicalRef&&rows.has(id)&&(!activeRefs.has(id)||n.id==='cep-doc:'+id))activeRefs.set(id,n.id);}
    const newEdges=[];
    for(const relation of projection.relations||[]){const source=activeRefs.get(String(relation.sourceObjectId)),target=activeRefs.get(String(relation.targetObjectId));if(manual&&(!source||!target))continue;if(!source||!target||source===target)return {ok:false,code:'VISUALIZE_CANONICAL_RELATION_PROJECTION_INVALID'};
      newEdges.push({id:'cep-relation:'+relation.id,source,target,type:relation.type,direction:'directed',kind:'canonical-domain-relation',canonicalProjection:true,canonical:true,relationId:relation.id,revision:relation.revision,views:[...MODES]});
    }
    for(const node of existing){if(!node.canonicalRef)continue;const row=rows.get(canonicalObjectId(node));if(row){node.canonicalRef={...clone(row.canonicalRef),projectionObjectId:String(row.objectId||row.id),revision:String(row.revision)};node.label=row.title||node.label;node.sourceUnavailable=false;}else {node.sourceUnavailable=true;invalid.push(node.id);}}
    this.model.nodes.push(...newNodes);
    this.model.edges=this.model.edges.filter(edge=>edge.canonicalProjection!==true).concat(newEdges);
    if(invalid.some(id=>this.model.selection.has(id)))this.model.selectionKernel.replace([...this.model.selection].filter(id=>!invalid.includes(id)),{source:'visualize-source-deleted'});
    if(newNodes.length)this.model.syncSelectionProjection();
    return {ok:true,sourceObjects:rows.size,added:newNodes.length,tombstoned:invalid.length,relations:newEdges.length};
  }
  providerTruth(){
    const descriptor=this.providerDescriptor(),projection=this.canonicalProjection(),relationWritable=typeof this.provider?.validateRelation==='function'&&typeof this.provider?.commitRelation==='function',objectWritable=typeof this.provider?.editObject==='function',localAcceptance=descriptor.authority==='LOCAL_ACCEPTANCE_PROJECTION_ONLY',canonicalWritable=projection.ok===true&&projection.canonical===true;
    return {providerId:descriptor.providerId||'UNKNOWN',authority:descriptor.authority||'UNSPECIFIED',projectionStatus:projection.status||'UNAVAILABLE',canonical:canonicalWritable,relationMutation:canonicalWritable&&!localAcceptance&&relationWritable?'AVAILABLE_BY_PROVIDER_CONTRACT':'READ_ONLY',objectEdit:canonicalWritable&&!localAcceptance&&objectWritable?'AVAILABLE_BY_PROVIDER_CONTRACT':'READ_ONLY',editability:canonicalWritable&&!localAcceptance&&(relationWritable||objectWritable)?'PROVIDER_COMMAND_BOUND':'READ_ONLY',representationTruth:projection.ok?(projection.canonical===true?'REPRESENTATION_OF_CANONICAL_PROVIDER':'LOCAL_ACCEPTANCE_REPRESENTATION_ONLY'):'SYNTHETIC_REPRESENTATION_ONLY'};
  }
  descriptor(){const truth=this.providerTruth();return {owner:this.owner,spatialOwner:this.model.interactionKernel.ownerId,sharedSpatialModelBound:this.sharedSpatialModelBound,canonicalDataProvider:this.provider?'BOUND':'UNAVAILABLE',providerId:truth.providerId,providerAuthority:truth.authority,canonical:truth.canonical,editability:truth.editability,relationMutation:truth.relationMutation,objectEdit:truth.objectEdit,canonicalTruthLabel:truth.canonical?'PROVIDER_BOUND_CANONICAL':truth.authority==='LOCAL_ACCEPTANCE_PROJECTION_ONLY'?'LOCAL_ACCEPTANCE_PROJECTION_ONLY':'UNAVAILABLE',localGraphTruth:truth.representationTruth,fixtureIsCanonical:false,representationIdentity:'representationId != canonicalObjectId',canvasHistoryOwner:this.model.interactionKernel.ownerId,views:this.viewDescriptors(),universalVirtualizationOwner:false};}
  view(mode){const key=modeOf(mode);if(!key)throw Error('VISUALIZE_VIEW_MODE_REQUIRED');return this.views[key];}
  viewDescriptors(){return MODES.map(mode=>this.views[mode].descriptor());}
  activateView(mode){const key=modeOf(mode);if(!key)return {ok:false,status:'VISUALIZE_VIEW_MODE_REQUIRED'};const changed=key!==this.activeViewMode;let restoredSelection=null;
    if(key!==this.activeViewMode){
      this.initializeViewCollections();this.viewStates[this.activeViewMode]=captureSharedWorkingSnapshot(this.captureViewState({historyFrames:compactFrames(this.presentationHistory().history,true),futureFrames:compactFrames(this.presentationHistory().future,true)}),{cacheCanonical:false});const next=this.viewStates[key];
      if(next){const nodes=new Map(this.representationNodes().map(node=>[node.id,node]));for(const [id,point] of Object.entries(next.positions) as any[])if(nodes.has(id))Object.assign(nodes.get(id),point);this.installViewCollections(next.collections||[],key);this.model.camera=clone(next.camera);restoredSelection=next.selection.filter(id=>nodes.has(id));
        // A semantic edit in another view must survive travel through this view's
        // placement history. The same kernel restores rebased owned frames.
        // The same current semantics apply to every historical placement.
        // Reuse detached records at identical coordinates before the history
        // owner takes immutable custody. Never multiply a huge graph by its
        // history length or mutate the current live/domain records.
        const semanticNodes=clone(this.representationNodes()),semanticEdges=visualFrame(this.model.snapshot(),false).edges,exclusive=record=>viewsOf(record).length===1&&viewsOf(record)[0]===key,recordCache=new Map<string,Map<string,any>>();
        const rebase=(frames:any[])=>frames.map(frame=>{
          const positions=new Map<string,any>(frame.nodes.map(node=>[node.id,node]));
          const historical=new Map<string,SpatialNodeRecord>(frame.nodes.filter(exclusive).map(node=>[node.id,node]));
          const current=semanticNodes.filter(node=>!exclusive(node)&&!(viewsOf(node).length===0&&historical.has(node.id))).map(node=>{const point=positions.get(node.id),x=point?.x??node.x,y=point?.y??node.y,position=JSON.stringify([x,y]);let records=recordCache.get(node.id);if(!records){records=new Map();recordCache.set(node.id,records);}let record=records.get(position);if(!record){record={...node,x,y};records.set(position,record);}return record;});
          const retained=new Set(current.map(node=>node.id)),nodes=[...current,...[...historical.values()].filter(node=>!retained.has(node.id))],ids=new Set(nodes.map(n=>n.id)),visible=new Set(nodes.filter(n=>containsView(n,key)).map(n=>n.id));
          const historicalEdges=new Map<string,SpatialRelationRecord>(frame.edges.filter(exclusive).map(edge=>[edge.id,edge])),otherEdges=semanticEdges.filter(edge=>!exclusive(edge)&&!(viewsOf(edge).length===0&&historicalEdges.has(edge.id))),edgeIds=new Set(otherEdges.map(edge=>edge.id));
          const edges=[...otherEdges,...[...historicalEdges.values()].filter(edge=>!edgeIds.has(edge.id))].filter(e=>ids.has(e.source)&&ids.has(e.target));
          const collections=(frame.collections||[]).filter(g=>g.nodeIds.length?g.nodeIds.some(id=>visible.has(id)):true).map(g=>({...g,nodeIds:g.nodeIds.filter(id=>visible.has(id))}));
          return {camera:frame.camera,collections,nodes,edges};
        });
        const history=expandFrames(next.historyFrames),future=expandFrames(next.futureFrames),unchanged=next.collections!==undefined&&next.semanticIdentity===this.viewSemanticIdentity();
        if(!this.model.interactionKernel.restoreHistory(unchanged?history:rebase(history),unchanged?future:rebase(future),this.historyScope())){const prior=this.viewStates[this.activeViewMode];for(const [id,point] of Object.entries(prior.positions) as any[])if(nodes.has(id))Object.assign(nodes.get(id),point);this.installViewCollections(prior.collections||[],this.activeViewMode);this.model.camera=clone(prior.camera);return {ok:false,status:'VISUALIZE_VIEW_HISTORY_INVALID',canonicalMutation:false};}
      }else{this.installViewCollections([]);this.model.camera={x:24,y:36,zoom:1};restoredSelection=[];this.model.interactionKernel.restoreHistory([],[],this.historyScope());}
    }
    this.activeViewMode=key;for(const node of this.representationNodes())projectAppearance(node,key);this.model.syncSelectionProjection();const capabilities=VIEW_CAPABILITIES[key];this.model.setActiveMode(capabilities.spatialMode);const allowed=new Set(this.view(key).representationIds()),selected=(restoredSelection??[...this.model.selection]).filter(id=>allowed.has(id)&&this.model.selectionKernel.hasNode(id));if(restoredSelection!==null||selected.length!==this.model.selection.size)this.model.selectionKernel.replace(selected,{source:`visualize-${key.toLowerCase()}-selection-reconcile`});if(changed)this.workingPersistenceBinding?.changed?.();return {ok:true,status:'VISUALIZE_VIEW_ACTIVE',mode:key,spatialMode:capabilities.spatialMode,capabilities:clone(capabilities),engineOwner:this.model.interactionKernel.ownerId,canonicalMutation:false};}
  canonicalProjection(){
    if(!this.provider)return {ok:false,status:'VISUALIZE_CANONICAL_DATA_PROVIDER_UNAVAILABLE',objects:[],relations:[],canonical:false,localGraph:'SYNTHETIC_REPRESENTATION_ONLY'};
    try{const result=this.provider.read();if(!result||result.ok!==true)return {ok:false,status:result?.status||'VISUALIZE_PROVIDER_ERROR',objects:[],relations:[],canonical:false,localGraph:'REPRESENTATION_ONLY'};const canonical=result.canonical===true;return {...clone(result),canonical,localGraph:canonical?'REPRESENTATION_ONLY':'LOCAL_ACCEPTANCE_REPRESENTATION_ONLY'}}catch(error){return {ok:false,status:'VISUALIZE_PROVIDER_ERROR',reason:String(error?.message||error),objects:[],relations:[],canonical:false,localGraph:'REPRESENTATION_ONLY'}}
  }
  canonicalDigest(){return JSON.stringify(this.canonicalProjection());}
  canonicalInvariantSnapshot(){const projection=this.canonicalProjection(),descriptor=this.providerDescriptor(),objects=Array.isArray(projection.objects)?projection.objects:[],relations=Array.isArray(projection.relations)?projection.relations:[];return {providerAuthority:descriptor.authority||'UNAVAILABLE',providerId:descriptor.providerId||'UNAVAILABLE',canonical:projection.canonical===true,objectCount:objects.length,relationCount:relations.length,revisionTruth:JSON.stringify(objects.map(item=>({id:item.objectId||item.id||null,revision:item.revision||item.sourceVersion||item.version||null}))),digest:JSON.stringify(projection)};}
  hierarchyProjection(){
    const projection=this.canonicalProjection(),explicit=projection?.hierarchy||projection?.containment||null,authorized=projection?.canonical===true&&(projection?.hierarchyCanonical===true||projection?.containmentCanonical===true||projection?.hierarchyAuthority==='AUTHORIZED_CANONICAL_CONTAINMENT');
    if(authorized&&Array.isArray(explicit))return {ok:true,status:'VISUALIZE_HIERARCHY_AVAILABLE',canonical:true,source:'BOUND_PROVIDER_EXPLICIT_CANONICAL_CONTAINMENT',nodes:clone(explicit)};
    const contains=(projection.canonical===true?projection.relations||[]:[]).filter(r=>r.type==='CONTAINS'&&!r.deleted);
    if(contains.length){
      const rows=new Map(this.representationNodes().filter(node=>node.canonicalRef).map(node=>this.representationRecordFromNode(node)).map(r=>[canonicalObjectId(r),r])),parents=new Map(),children=new Map([...rows.keys()].map(id=>[id,[]]));
      for(const rel of contains){const source=String(rel.sourceObjectId),target=String(rel.targetObjectId);if(!rows.has(source)||!rows.has(target)||source===target||parents.has(target))return {ok:false,status:'VISUALIZE_CONTAINMENT_INCONSISTENT',canonical:false,source:'CANONICAL_CONTAINS_INVALID_OR_MULTIPLE_PARENTS',mutation:'AUTHORITY_GATED'};parents.set(target,source);children.get(source).push(target);}
      const visited=new Set(),active=new Set();let hasCycle=false;
      const visit=id=>{if(active.has(id)){hasCycle=true;return;}if(visited.has(id))return;active.add(id);for(const child of children.get(id)||[])visit(child);active.delete(id);visited.add(id);};
      for(const id of rows.keys())visit(id);
      if(hasCycle)return {ok:false,status:'VISUALIZE_CONTAINMENT_CYCLE',canonical:false,source:'CANONICAL_CONTAINS_CYCLE',mutation:'AUTHORITY_GATED'};
      const build=id=>{const r=rows.get(id);return {...clone(r),id:r.representationId,children:(children.get(id)||[]).map(build)};};
      return {ok:true,status:'VISUALIZE_HIERARCHY_AVAILABLE',canonical:true,source:'INTERNAL_TYPED_CANONICAL_CONTAINS',nodes:[...rows.keys()].filter(id=>!parents.has(id)).map(build)};
    }
    return {ok:false,status:'VISUALIZE_HIERARCHY_UNAVAILABLE_NOT_OBSERVED',canonical:false,source:'BOUND_VISUALIZE_PROVIDER_CONTAINMENT_NOT_OBSERVED',reason:'The provider has no admitted canonical hierarchy or typed CONTAINS relationships. Source-family grouping is auxiliary navigation.',providerAuthority:this.providerTruth().authority,mutation:'AUTHORITY_GATED'};
  }
  relationProjection(mode=this.activeViewMode){const key=modeOf(mode);if(!key)return [];const ids=new Set(this.view(key).representationIds());return this.model.edges.filter(edge=>ids.has(edge.source)&&ids.has(edge.target)&&containsView(edge,key));}
  relationInView(edge:SpatialRelationRecord,mode=this.activeViewMode){return containsView(edge,mode);}
  /** Canonical facts remain complete; this is exclusively the Tree UI projection.
   * Preserve grouping wrappers and promote visible descendants of hidden parents. */
  treePresentationProjection(nodes:any[]){const visible=new Set(this.view('TREE').representationIds()),byCanonical=new Map(this.representationNodes().filter(n=>n.canonicalRef).map(n=>[canonicalObjectId(n),n.id]));const visit=(rows:any[]):any[]=>rows.flatMap(row=>{const id=String(row.representationId||row.id||''),resolved=visible.has(id)?id:byCanonical.get(id),children=visit(Array.isArray(row.children)?row.children:[]);if(resolved&&visible.has(resolved))return [{...row,id:resolved,representationId:resolved,children}];if(row.__group&&children.length)return [{...row,children}];return children;});return visit(nodes||[]);}
  setRepresentationViews({representationId,views,expectedMapId,expectedViews}:{representationId:string;views:string[];expectedMapId?:string;expectedViews?:string[]}){
    const availability=this.authoringAvailability();if(!availability.enabled)return {ok:false,code:availability.code};if(expectedMapId!==undefined&&expectedMapId!==this.activeMapId)return {ok:false,code:'VISUALIZE_STALE_MAP'};
    if(!Array.isArray(views)||views.some(mode=>!modeOf(mode)))return {ok:false,code:'VISUALIZE_VIEW_MODE_REQUIRED'};
    const node=this.representationNodes().find(n=>n.id===representationId);if(!node)return {ok:false,code:'STALE_SELECTION'};if(node.locked)return {ok:false,code:'SPATIAL_POSITION_LOCKED'};
    const old=viewsOf(node),next=MODES.filter(mode=>views.some(value=>modeOf(value)===mode));if(expectedViews!==undefined&&JSON.stringify(old)!==JSON.stringify(expectedViews))return {ok:false,code:'VISUALIZE_STALE_MEMBERSHIP'};
    if(next.length===old.length&&next.every(mode=>old.includes(mode)))return {ok:true,changed:false,representationId,views:next,canonicalMutation:false};
    if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
    node.views=next;if(node.presentationState?.canvasRemoved){const {canvasRemoved,...state}=node.presentationState;node.presentationState=state;}
    this.model.syncSelectionProjection();this.model.selectionKernel.replace([...this.model.selection].filter(id=>this.view(this.activeViewMode).containsNode(this.model.nodes.find(n=>n.id===id))),{source:'visualize-membership'});
    return {ok:true,changed:true,representationId,views:next,canonicalMutation:false};
  }
  representationProjection(mode=null){const key=modeOf(mode),allowed=key?new Set(this.view(key).representationIds()):null;return {ok:true,status:'REPRESENTATION_PROJECTION',canonical:false,synthetic:this.provider?false:true,mode:key||'ALL',representations:this.representationRecords().filter(item=>!allowed||allowed.has(item.representationId))};}
  selectionTruth(mode=null){const receipt=this.model.selectionReceipt('visualize-selection-truth'),allowed=modeOf(mode)?this.view(mode).eligibleIds(receipt.selectedIds):null,ids=[...receipt.selectedIds].filter(id=>!allowed||allowed.has(id)),focusId=ids.includes(receipt.focusId)?receipt.focusId:(ids[0]||null),anchorId=ids.includes(receipt.anchorId)?receipt.anchorId:(ids[0]||null);return {state:ids.length>1?'MULTI':ids.length===1?'SINGLE':'NONE',selectedIds:ids,primaryRepresentationId:focusId,focusId,anchorId,selectionOwner:receipt.ownerId};}
  selectionAvailability({mode,representationIds=[]}:VisualizeCommandPayload={}){const key=modeOf(mode);if(!key)return {enabled:false,code:'VISUALIZE_VIEW_MODE_REQUIRED',reason:'Tree/Path/Graph/Canvas view context is required.'};const checked=this.view(key).assertIds(representationIds);return checked.ok?{enabled:true,code:'AVAILABLE',reason:'',mode:key}:{enabled:false,code:checked.status,reason:'Selection contains a representation outside the active view.',mode:key};}
  moveAvailability({mode,representationIds=[],dx,dy}:VisualizeCommandPayload={}){const key=modeOf(mode);if(!key)return {enabled:false,code:'VISUALIZE_VIEW_MODE_REQUIRED',reason:'Tree/Path/Graph/Canvas view context is required.'};if(!VIEW_CAPABILITIES[key].move)return {enabled:false,code:'VISUALIZE_MOVE_REQUIRES_SPATIAL_VIEW',reason:'Arrange representation geometry in Graph or Canvas.',mode:key};const checked=this.view(key).assertIds(representationIds);if(!checked.ok)return {enabled:false,code:checked.status,reason:'Selection contains a representation outside the active view.',mode:key};if(!checked.ids.length)return {enabled:false,code:'VISUALIZE_MOVE_SELECTION_REQUIRED',reason:'Select at least one representation before moving it.',mode:key};if(dx!==undefined&&!finite(dx)||dy!==undefined&&!finite(dy))return {enabled:false,code:'VISUALIZE_NON_FINITE_GEOMETRY_REJECTED',reason:'Move geometry must be finite.',mode:key};
    const deltaX=dx===undefined?0:Number(dx),deltaY=dy===undefined?0:Number(dy);
    if(this.model.nodes.filter(node=>checked.ids.includes(node.id)).some(node=>!finite(node.x)||!finite(node.y)||!Number.isFinite(Number(node.x)+deltaX)||!Number.isFinite(Number(node.y)+deltaY)||(deltaX!==0&&Number(node.x)+deltaX===Number(node.x))||(deltaY!==0&&Number(node.y)+deltaY===Number(node.y))))return {enabled:false,code:'VISUALIZE_NON_FINITE_GEOMETRY_REJECTED',reason:'The resulting representation positions must remain finite.',mode:key};
    const spatial=this.model.geometryMutationAvailability({minimumSelection:0,action:'visualize.move'});return spatial.enabled?{enabled:true,code:'AVAILABLE',reason:'',mode:key}:{enabled:false,code:spatial.code,reason:spatial.reason,mode:key};}
  viewportAvailability({mode,action='fit',width,height,factor,x,y,dx,dy}:VisualizeCommandPayload={}){
    const key=modeOf(mode);
    if(!key)return {enabled:false,code:'VISUALIZE_VIEW_MODE_REQUIRED',reason:'A valid representation view is required.'};
    if(!VIEW_CAPABILITIES[key].viewport)return {enabled:false,code:'VISUALIZE_VIEWPORT_REQUIRES_GRAPH_OR_CANVAS',reason:'Spatial camera controls are only available in Graph and Canvas.',mode:key};
    if(!this.authoringAvailability().enabled)return {...this.authoringAvailability(),mode:key};
    if(action==='fit'){
      if(!finite(width)||!finite(height)||Number(width)<=0||Number(height)<=0)return {enabled:false,code:'VISUALIZE_VIEWPORT_BOUNDS_REQUIRED',reason:'Fit needs positive, finite viewport width and height.',mode:key};
    }else if(action==='zoom'){
      if(factor!==undefined&&(!finite(factor)||Number(factor)<=0)||x!==undefined&&!finite(x)||y!==undefined&&!finite(y))return {enabled:false,code:'VISUALIZE_VIEWPORT_BOUNDS_REQUIRED',reason:'Zoom factor and anchor must be finite; factor must be positive.',mode:key};
    }else if(action==='pan'){
      if(dx!==undefined&&!finite(dx)||dy!==undefined&&!finite(dy))return {enabled:false,code:'VISUALIZE_VIEWPORT_BOUNDS_REQUIRED',reason:'Pan offsets must be finite.',mode:key};
    }else return {enabled:false,code:'VISUALIZE_VIEWPORT_ACTION_UNKNOWN',reason:'Unsupported camera action.',mode:key};
    return {enabled:true,code:'AVAILABLE',reason:'',mode:key};
  }
  select(payload:VisualizeCommandPayload={}){const key=modeOf(payload.mode);if(!key)return {ok:false,status:'VISUALIZE_VIEW_MODE_REQUIRED',canonicalMutation:false};return this.view(key).select(payload);}
  move(ids:string[],dx:number,dy:number,{mode=null}:{mode?:string|null}={}){const key=modeOf(mode)||'CANVAS',availability=this.moveAvailability({mode:key,representationIds:ids,dx,dy});if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,canonicalMutation:false};const canonicalBefore=this.canonicalInvariantSnapshot(),edgeBefore=JSON.stringify(this.model.edges);if(this.model.checkpoint(this.historyScope())===false)return {ok:false,status:'VISUALIZE_PRESENTATION_HISTORY_CHECKPOINT_FAILED',canonicalMutation:false};const ok=this.model.move(stableIds(ids),Number(dx),Number(dy));const canonicalAfter=this.canonicalInvariantSnapshot();return {ok:ok===true,status:ok===true?'GEOMETRY_MOVED':'GEOMETRY_REJECTED',mode:key,canonicalMutation:false,canonicalTruthUnchanged:canonicalBefore.digest===canonicalAfter.digest,canonicalObjectCountUnchanged:canonicalBefore.objectCount===canonicalAfter.objectCount,canonicalRelationCountUnchanged:canonicalBefore.relationCount===canonicalAfter.relationCount,providerAuthorityUnchanged:canonicalBefore.providerAuthority===canonicalAfter.providerAuthority,canonicalRevisionTruthUnchanged:canonicalBefore.revisionTruth===canonicalAfter.revisionTruth,relationsUnchanged:edgeBefore===JSON.stringify(this.model.edges),historyOwner:this.model.interactionKernel.ownerId,projection:this.representationProjection(key)};}
  align(axis){const canonicalBefore=this.canonicalDigest(),ok=this.model.align(axis,this.historyScope());return {ok:ok===true,status:ok===true?'GEOMETRY_ALIGNED':'GEOMETRY_REJECTED',canonicalMutation:false,canonicalTruthUnchanged:canonicalBefore===this.canonicalDigest(),projection:this.representationProjection()};}
  distribute(axis){const canonicalBefore=this.canonicalDigest(),ok=this.model.distribute(axis,this.historyScope());return {ok:ok===true,status:ok===true?'GEOMETRY_DISTRIBUTED':'GEOMETRY_REJECTED',canonicalMutation:false,canonicalTruthUnchanged:canonicalBefore===this.canonicalDigest(),projection:this.representationProjection()};}
  setSelectionLocked({locked=false}={}){return {ok:this.model.interactionKernel.setSelectionLocked(locked,this.historyScope())===true,canonicalMutation:false};}
  groupSelection({ungroup=false}={}){return {ok:this.model.interactionKernel.groupSelection(ungroup?null:'spatial-group-'+globalThis.crypto.randomUUID(),this.historyScope())===true,canonicalMutation:false};}
  fit(width,height){
    if(!this.authoringAvailability().enabled)return {ok:false,code:this.authoringAvailability().code,status:this.authoringAvailability().code,canonicalMutation:false};
    if(!finite(width)||!finite(height)||Number(width)<=0||Number(height)<=0)return {ok:false,status:'VISUALIZE_VIEWPORT_BOUNDS_REQUIRED',canonicalMutation:false};
    const ok=this.model.fit(Number(width),Number(height))===true;
    return {ok,status:ok?'REPRESENTATION_CAMERA_ONLY':'VISUALIZE_SPATIAL_CAMERA_REJECTED',canonicalMutation:false,camera:clone(this.model.camera)};
  }
  viewport(payload:VisualizeCommandPayload={}){
    const mode=modeOf(payload.mode),action=payload.action||'fit';
    const availability=this.viewportAvailability({...payload,mode:payload.mode,action});
    if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,canonicalMutation:false,mode};
    if(action==='fit')return {...this.fit(payload.width,payload.height),mode,keyboardReachable:true,minimapReachable:true};
    const factor=payload.factor===undefined?1:Number(payload.factor),x=payload.x===undefined?0:Number(payload.x),y=payload.y===undefined?0:Number(payload.y);
    const dx=payload.dx===undefined?0:Number(payload.dx),dy=payload.dy===undefined?0:Number(payload.dy);
    const operation=action==='zoom'?this.model.zoomAt(factor,x,y):this.model.pan(dx,dy);
    const ok=operation!==false&&operation!==null&&operation!==undefined;
    return {ok,status:ok?'REPRESENTATION_CAMERA_ONLY':'VISUALIZE_SPATIAL_CAMERA_REJECTED',canonicalMutation:false,camera:clone(this.model.camera),mode,keyboardReachable:true,minimapReachable:true};
  }
  canvasSelectionIds(payload:VisualizeCommandPayload={}){const explicit=stableIds(payload.representationIds||[]),truth=this.selectionTruth('CANVAS');return explicit.length?explicit:truth.selectedIds;}
  /** Clipboard fragments contain only view-local presentation objects, never provider-owned facts. */
  captureTypedTransfer(refs:SpatialSelectedRef[],mode=this.activeViewMode){
    const allowed=new Set(this.view(mode).representationIds()),groups=mode===this.activeViewMode?this.collectionsForView(mode):(this.viewStates[mode]?.collections||[]).map(g=>({...clone(g),nodeIds:g.nodeIds.filter(id=>allowed.has(id))})),relations=this.relationProjection(mode),editable=e=>e&&e.canonicalProjection!==true&&['user-working-relation','canvas-presentation'].includes(e.kind);
    if(!Array.isArray(refs)||!refs.length||new Set(refs.map(r=>r.kind+':'+r.id)).size!==refs.length)return {ok:false,code:'VISUALIZE_SELECTION_REQUIRED'};
    const ids=new Set(),selectedGroups=[],explicitEdges=[];
    for(const ref of refs){
      if(ref.kind==='node'&&allowed.has(ref.id))ids.add(ref.id);
      else if(ref.kind==='collection'){const group=groups.find(g=>g.id===ref.id);if(!group)return {ok:false,code:'VISUALIZE_COLLECTION_STALE'};selectedGroups.push(group);for(const id of group.nodeIds)ids.add(id);}
      else if(ref.kind==='edge'){const edge=relations.find(e=>e.id===ref.id);if(!editable(edge))return {ok:false,code:'VISUALIZE_RELATION_READ_ONLY_OR_STALE'};explicitEdges.push(edge);}
      else return {ok:false,code:'VISUALIZE_SELECTION_STALE'};
    }
    if(!ids.size&&!selectedGroups.length&&explicitEdges.length!==1)return {ok:false,code:'VISUALIZE_RELATION_DESTINATION_AMBIGUOUS'};
    if(ids.size&&explicitEdges.some(e=>!ids.has(e.source)&&!ids.has(e.target)))return {ok:false,code:'VISUALIZE_RELATION_DESTINATION_AMBIGUOUS'};
    const nodes=this.model.nodes.filter(n=>ids.has(n.id)).map(n=>{if(mode===this.activeViewMode)return n;const next={...n,...(this.viewStates[mode]?.positions?.[n.id]||{})};projectAppearance(next,mode);return next;}),edges=relations.filter(e=>editable(e)&&(explicitEdges.includes(e)||ids.has(e.source)&&ids.has(e.target)));
    if(nodes.length!==ids.size||nodes.some(n=>!Number.isFinite(n.x)||!Number.isFinite(n.y)))return {ok:false,code:'VISUALIZE_SELECTION_STALE'};
    const fragment:VisualizeTransferFragment=clone({mapId:this.activeMapId,mode,refs,nodes,edges,groups:selectedGroups,...(mode==='PATH'?{pathOrder:this.workingPathProjection().map(row=>row.representationId).filter(id=>ids.has(id))}:{})});this.#typedTransferSnapshots.set(fragment,clone(fragment));return {ok:true,fragment};
  }
  typedTransferAvailability(refs,intent='copy',capture=null){
    const admitted=capture&&this.#typedTransferSnapshots.has(capture.fragment)?capture:this.captureTypedTransfer(refs);if(!admitted.ok)return {enabled:false,code:admitted.code};
    if(intent==='cut'&&(!this.authoringAvailability().enabled||admitted.fragment.nodes.some(n=>n.locked||n.presentationState?.locked)))return {enabled:false,code:'VISUALIZE_SELECTION_LOCKED_OR_READ_ONLY'};
    return {enabled:true,code:'AVAILABLE'};
  }
  transferTypedSelection({fragment,intent,destinationRefs=[],destinationOrder=[],position=null}:VisualizeTransferRequest={}):VisualizeTransferResult{
    if(!this.authoringAvailability().enabled||!this.model.canMutateGeometry())return {ok:false,code:'VISUALIZE_WORKING_READ_ONLY'};
    if(!fragment||!MODES.includes(fragment.mode)||!['copy','cut'].includes(intent))return {ok:false,code:'VISUALIZE_CLIPBOARD_SCOPE_MISMATCH'};
    const captured=this.#typedTransferSnapshots.get(fragment),crossMap=fragment.mapId!==this.activeMapId,crossView=crossMap||fragment.mode!==this.activeViewMode;
    if(crossMap){
      // A copy within this same provider slot is non-destructive and can use
      // an exact owner-issued snapshot. Cross-map CUT needs paired map history
      // and cannot be emulated by independent destination creation.
      if(intent!=='copy')return {ok:false,code:'VISUALIZE_CROSS_MAP_MOVE_COORDINATION_REQUIRED'};
      if(!captured||!sameDomainWorkingSnapshots(captured,fragment))return {ok:false,code:'VISUALIZE_CLIPBOARD_PAYLOAD_CHANGED'};
      const sourceMap=this.savedMaps.get(fragment.mapId),targetMap=this.savedMaps.get(this.activeMapId);
      if(!sourceMap||!targetMap||(sourceMap.mirrorOf||fragment.mapId)===(targetMap.mirrorOf||this.activeMapId)||targetMap.mirrorOf)return {ok:false,code:'VISUALIZE_CROSS_MAP_DESTINATION_NOT_INDEPENDENT'};
      const sourceIds=new Set(fragment.nodes.map(node=>node.id));
      // Do not invent cross-map reference admission or bind an external edge
      // to a same-named object. Pure local objects, complete collections and
      // explicitly selected edge-only copies (new selected endpoints) qualify.
      if(fragment.nodes.some(node=>node.canonicalRef||node.sourceUnavailable)||fragment.nodes.length&&fragment.edges.some(edge=>!sourceIds.has(edge.source)||!sourceIds.has(edge.target)))return {ok:false,code:'VISUALIZE_CROSS_MAP_REFERENCE_ADMISSION_REQUIRED'};
    }
    // Owner-issued cross-view captures must still match the inactive source.
    if(crossView&&!captured)return {ok:false,code:'VISUALIZE_CLIPBOARD_STALE'};
    if(intent==='cut'&&this.crossViewTransfer.consumed.has(fragment))return {ok:false,code:'VISUALIZE_CLIPBOARD_STALE_OR_CONSUMED'};
    if(captured&&(crossView||intent==='copy')&&!sameDomainWorkingSnapshots(captured,fragment))return {ok:false,code:'VISUALIZE_CLIPBOARD_PAYLOAD_CHANGED'};
    if(intent==='cut'||!captured){const fresh=this.captureTypedTransfer(fragment.refs,fragment.mode);if(!fresh.ok||!sameDomainWorkingSnapshots(fresh.fragment,fragment))return {ok:false,code:'VISUALIZE_CLIPBOARD_STALE'};}
    if(crossView&&intent==='cut')return this.crossViewTransfer.move(fragment,destinationRefs,destinationOrder,position);
    const mode=this.activeViewMode,moving=intent==='cut',source=fragment.nodes,ids=new Set(source.map(n=>n.id)),groups=fragment.groups,edges=fragment.edges;
    if(crossView&&mode!=='CANVAS'&&edges.some(e=>e.kind==='canvas-presentation'))return {ok:false,code:'VISUALIZE_CLIPBOARD_CONNECTOR_INCOMPATIBLE'};
    if(moving&&source.some(n=>n.locked||n.presentationState?.locked))return {ok:false,code:'SPATIAL_POSITION_LOCKED'};
    if(!Array.isArray(destinationRefs)||destinationRefs.some(r=>r.kind!=='node')&&mode==='TREE')return {ok:false,code:'VISUALIZE_CLIPBOARD_DESTINATION_INVALID'};
    const dest=destinationRefs.filter(r=>r.kind==='node').map(r=>r.id),visible=new Set(this.view(mode).representationIds());
    if(dest.some(id=>!visible.has(id)))return {ok:false,code:'VISUALIZE_CLIPBOARD_DESTINATION_STALE'};
    if(!moving&&source.length&&edges.some(edge=>!ids.has(edge.source)&&!visible.has(edge.source)||!ids.has(edge.target)&&!visible.has(edge.target)))return {ok:false,code:'VISUALIZE_CLIPBOARD_EXTERNAL_ENDPOINT_STALE'};
    const target=dest.length===1&&(crossMap||!ids.has(dest[0]))?this.model.nodes.find(n=>n.id===dest[0]):null;
    if(!source.length&&!groups.length){
      const edge=edges[0],pair=destinationOrder.length===2&&destinationOrder.every(id=>dest.includes(id))?destinationOrder:dest;
      if(destinationRefs.length!==2||pair.length!==2||pair[0]===pair[1])return {ok:false,code:'VISUALIZE_RELATION_REQUIRES_TWO_DESTINATION_NODES'};
      const [from,to]=pair,conflict=this.relationProjection(mode).some(e=>(!moving||e.id!==edge.id)&&e.type===edge.type&&(e.source===from&&e.target===to||((e.direction==='bidirectional'||edge.direction==='bidirectional')&&e.source===to&&e.target===from)));
      if(conflict||moving&&edge.source===from&&edge.target===to)return {ok:false,code:conflict?'RELATION_EXISTS':'VISUALIZE_CLIPBOARD_NO_CHANGE'};
      if(edge.kind==='user-working-relation'){
        const result=moving?this.updateWorkingRelation({id:edge.id,source:from,target:to,type:edge.type,direction:edge.direction,label:edge.label}):this.linkWorkingRepresentations({source:from,target:to,type:edge.type,direction:edge.direction,label:edge.label,mode});
        return result.ok===true?{...result,refs:[{kind:'edge',id:result.edge.id}],representationIds:[]}:result;
      }
      if(mode!=='CANVAS'||edge.kind!=='canvas-presentation')return {ok:false,code:'VISUALIZE_RELATION_READ_ONLY_OR_STALE'};
      if(!this.model.checkpoint(this.historyScope()))return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
      const id=moving?edge.id:'local-vz-edge-'+crypto.randomUUID(),next={...clone(edge),id,source:from,target:to,views:[mode]};
      this.model.edges=moving?this.model.edges.map(e=>e.id===id?next:e):[...this.model.edges,next];
      return {ok:true,refs:[{kind:'edge',id}],representationIds:[],canonicalMutation:false};
    }
    if(['TREE','PATH'].includes(mode)&&dest.length>1&&(crossMap||dest.some(id=>!ids.has(id))))return {ok:false,code:'VISUALIZE_CLIPBOARD_DESTINATION_AMBIGUOUS'};
    const mapping=new Map(source.map(n=>[n.id,moving?n.id:'local-vz-'+crypto.randomUUID()])),groupMapping=new Map(groups.map(g=>[g.id,moving?g.id:'spatial-collection-'+crypto.randomUUID()])),edgeMapping=new Map();
    const first=spatialPasteOrigin(source,groups),positioned=['PATH','GRAPH','CANVAS'].includes(mode);
    const preferred=positioned?(position||(target?this.availableWorkingPosition(target):this.creationPosition?.()||this.availableWorkingPosition({x:first.x+152,y:first.y}))):first;
    const groupIds=new Set(groups.map(group=>group.id));
    const {dx,dy}=spatialPasteTranslation(source,groups,preferred,positioned?{groups:this.model.collections.filter(group=>!moving||!groupIds.has(group.id)),nodes:this.model.nodes.filter(node=>visible.has(node.id)&&(!moving||!ids.has(node.id)))}:null);
    if(!Number.isFinite(dx)||!Number.isFinite(dy))return {ok:false,code:'VISUALIZE_NON_FINITE_GEOMETRY_REJECTED'};
    if(mode==='TREE'&&moving){
      for(const n of source.filter(n=>!ids.has(n.presentationState?.localTreeParentId))){const check=this.inspectWorkingTreePlacement({representationId:n.id,parentRepresentationId:target?.id||null});if(check.ok===false)return check;}
    }
    if(mode==='TREE'&&target&&(target.locked||target.presentationState?.locked))return {ok:false,code:'SPATIAL_POSITION_LOCKED'};
    const staged=source.map(n=>{const id=mapping.get(n.id),next={...clone(n),id,representationId:id,x:n.x+dx,y:n.y+dy,presentationState:{...clone(n.presentationState||{})}};if(!moving){next.views=[mode];next.presentationState={...next.presentationState,scope:'USER_OWNED_LOCAL_WORKING',duplicateOf:n.id,canonicalObjectCloned:false};if(crossMap){delete next.presentationState.duplicateOf;}delete next.spatialGroupId;delete next.presentationState.canvasRemoved;
        if(crossView){const appearance=clone(appearanceFor(n.presentationState,fragment.mode));next.presentationState={...next.presentationState,...appearance,defaultViewAppearance:appearance,viewAppearance:{[mode]:appearance}};delete next.presentationState.localPathOrder;}
      }
      if(mode==='TREE')next.presentationState.localTreeParentId=(!crossView||fragment.mode==='TREE'?mapping.get(n.presentationState?.localTreeParentId):null)||target?.id||'';
      else if(!moving&&next.presentationState.localTreeParentId!==undefined)next.presentationState.localTreeParentId='';
      if(!moving&&mode!=='PATH')delete next.presentationState.localPathOrder;
      return next;});
    const occupiedIds=new Set(this.model.nodes.map(n=>n.id));
    if(staged.some(n=>!Number.isFinite(n.x)||!Number.isFinite(n.y)||!moving&&occupiedIds.has(n.id)))return {ok:false,code:'VISUALIZE_DUPLICATE_STAGE_INVALID'};
    const stagedEdges=moving?[]:edges.map(e=>{const id='local-vz-edge-'+crypto.randomUUID();edgeMapping.set(e.id,id);return {...clone(e),id,source:mapping.get(e.source)||e.source,target:mapping.get(e.target)||e.target,views:[mode]};});
    if(moving)for(const e of edges)edgeMapping.set(e.id,e.id);
    const stagedGroups=groups.map(g=>{const bounds=spatialCollectionBounds(g,source),id=groupMapping.get(g.id);return {...clone(g),id,name:moving?g.name:g.name+' · copy',nodeIds:g.nodeIds.map(id=>mapping.get(id)),bounds:{...bounds,x:bounds.x+dx,y:bounds.y+dy}};});
    const stagedById=new Map(staged.map(n=>[n.id,n])),stagedGroupById=new Map(stagedGroups.map(g=>[g.id,g]));
    let nextNodes=moving?this.model.nodes.map(n=>stagedById.get(n.id)||n):[...this.model.nodes,...staged],nextGroups=moving?this.model.collections.map(g=>stagedGroupById.get(g.id)||g):[...this.model.collections,...stagedGroups];
    // A free-space move changes only PATH presentation geometry, not step order.
    if(mode==='PATH'&&!(moving&&position?.exact===true&&!dest.length)){
      const order=this.workingPathProjection().map(r=>r.representationId),selectedOrder=(fragment.pathOrder||(crossView?source.map(n=>n.id):order.filter(id=>ids.has(id)))).map(id=>mapping.get(id)),rest=moving?order.filter(id=>!ids.has(id)):order.slice(),at=target?rest.indexOf(target.id):rest.length;if(at<0)return {ok:false,code:'VISUALIZE_PATH_INVALID_DROP_TARGET'};
      const indexes=new Map(rest.slice(0,at).concat(selectedOrder,rest.slice(at)).map((id,i)=>[id,i]));nextNodes=nextNodes.map(n=>indexes.has(n.id)?{...n,presentationState:{...n.presentationState,localPathOrder:indexes.get(n.id)}}:n);
    }
    if(mode==='TREE'&&moving){const moved=nextNodes.filter(n=>ids.has(n.id)),rest=nextNodes.filter(n=>!ids.has(n.id));nextNodes=[...rest,...moved];}
    try{admitSpatialCollections(nextGroups,new Set(nextNodes.map(n=>n.id)));}catch(error){return {ok:false,code:error.message};}
    if(!this.model.checkpoint(this.historyScope()))return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
    this.model.nodes=nextNodes;this.model.edges=[...this.model.edges,...stagedEdges];this.model.collections=nextGroups;this.model.syncSelectionProjection();
    const refs=fragment.refs.map(r=>({kind:r.kind,id:r.kind==='node'?mapping.get(r.id):r.kind==='edge'?edgeMapping.get(r.id):groupMapping.get(r.id)})),representationIds=staged.map(n=>n.id);
    this.model.selectionKernel.replace(refs.filter(r=>r.kind==='node').map(r=>r.id),{source:'visualize-typed-transfer'});
    return {ok:true,refs,representationIds,representationId:representationIds[0],idMap:Object.fromEntries(mapping),collectionId:stagedGroups[0]?.id,edgeIds:stagedEdges.map(e=>e.id),canonicalMutation:false};
  }
  inspectTypedRemoval(refs,withContents=false){
    if(!this.authoringAvailability().enabled||!this.model.canMutateGeometry())return {ok:false as const,code:'VISUALIZE_WORKING_READ_ONLY'};
    const mode=this.activeViewMode,visible=new Set(this.view(mode).representationIds()),relations=this.relationProjection(mode),groups=this.collectionsForView(mode),ids=new Set(),edgeIds=new Set(),groupIds=new Set();
    if(!Array.isArray(refs)||!refs.length||new Set(refs.map(r=>r.kind+':'+r.id)).size!==refs.length)return {ok:false as const,code:'VISUALIZE_SELECTION_REQUIRED'};
    for(const ref of refs){
      if(ref.kind==='node'&&visible.has(ref.id))ids.add(ref.id);
      else if(ref.kind==='collection'){const g=groups.find(g=>g.id===ref.id);if(!g)return {ok:false as const,code:'VISUALIZE_COLLECTION_STALE'};groupIds.add(g.id);if(withContents)for(const id of g.nodeIds)ids.add(id);}
      else if(ref.kind==='edge'){const e=relations.find(e=>e.id===ref.id);if(!e||e.canonicalProjection===true||!['user-working-relation','canvas-presentation'].includes(e.kind))return {ok:false as const,code:'VISUALIZE_RELATION_READ_ONLY_OR_STALE'};edgeIds.add(e.id);}
      else return {ok:false as const,code:'VISUALIZE_SELECTION_STALE'};
    }
    if(withContents&&!groupIds.size)return {ok:false as const,code:'COLLECTION_SELECTION_REQUIRED'};
    const nodes=this.model.nodes.filter(n=>ids.has(n.id));if(nodes.some(n=>n.locked||n.presentationState?.locked))return {ok:false as const,code:'SPATIAL_POSITION_LOCKED'};
    return {ok:true as const,mapId:this.activeMapId,mode,nodeIds:[...ids],edgeIds:[...edgeIds],groupIds:[...groupIds],labels:[...nodes.map(n=>n.label||n.id),...groups.filter(g=>groupIds.has(g.id)).map(g=>g.name),...relations.filter(e=>edgeIds.has(e.id)).map(e=>e.label||e.id)]};
  }
  removeTypedSelection(refs,withContents=false){
    const admitted=this.inspectTypedRemoval(refs,withContents);if(!admitted.ok)return admitted;
    const {mode,nodeIds,edgeIds,groupIds}=admitted,ids=new Set(nodeIds),edges=new Set(edgeIds),groups=new Set(groupIds);
    const nextNodes=this.model.nodes.map(n=>{if(!ids.has(n.id))return n;const next={...n,views:viewsOf(n).filter(v=>v!==mode)};if(n.presentationState?.canvasRemoved){const {canvasRemoved,...state}=n.presentationState;next.presentationState=state;}return next;});
    const nextEdges=this.model.edges.map(e=>editableWorkingEdge(e)&&containsView(e,mode)&&(edges.has(e.id)||ids.has(e.source)||ids.has(e.target))?{...e,views:viewsOf(e).filter(v=>v!==mode)}:e),nextGroups=this.model.collections.filter(g=>!groups.has(g.id)).map(g=>({...g,nodeIds:g.nodeIds.filter(id=>!ids.has(id))}));
    try{admitSpatialCollections(nextGroups,new Set(nextNodes.map(n=>n.id)));}catch(error){return {ok:false as const,code:error.message};}
    if(!this.model.checkpoint(this.historyScope()))return {ok:false as const,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
    this.model.nodes=nextNodes;this.model.edges=nextEdges;this.model.collections=nextGroups;this.model.syncSelectionProjection();this.model.selectionKernel.clear({source:'visualize-typed-removal'});
    return {...admitted,ok:true as const,canonicalMutation:false,canonicalObjectsDeleted:0};
  }
  duplicateRepresentationAvailability(payload:VisualizeCommandPayload={}){const mode=modeOf(payload.mode)||this.activeViewMode,ids=stableIds(payload.representationId?[payload.representationId]:payload.representationIds||[...this.model.selection]),primary=String(payload.primaryRepresentationId||this.selectionTruth(mode).primaryRepresentationId||'');if(!ids.length&&primary)ids.push(primary);if(!ids.length)return {enabled:false,code:'REPRESENTATION_REQUIRED',reason:'Select a representation.'};if(mode!==this.activeViewMode||this.view(mode).eligibleIds(ids).size!==ids.length)return {enabled:false,code:'STALE_SELECTION',reason:'Selection is absent from this view.'};const availability=this.model.geometryMutationAvailability({action:'visualize.duplicateRepresentation'});return {...availability,representationId:ids[0],representationIds:ids,mode};}
  duplicateRepresentation(payload:VisualizeCommandPayload={}){const a=this.duplicateRepresentationAvailability(payload);if(!a.enabled||!('representationIds' in a))return {ok:false,code:a.code};const captured=this.captureTypedTransfer(a.representationIds.map(id=>({kind:'node',id})));if(!captured.ok)return captured;const result=this.transferTypedSelection({fragment:captured.fragment,intent:'copy'});return result.ok?{...result,sourceRepresentationId:a.representationIds[0],sourceRepresentationIds:a.representationIds,canonicalObjectsDeleted:0,historyOwner:this.model.interactionKernel.ownerId}:result;}
  removeRepresentationAvailability(payload:VisualizeCommandPayload={}){const mode=modeOf(payload.mode)||this.activeViewMode,collectionId=payload.context?.collectionId,group=collectionId?this.model.collections.find(g=>g.id===collectionId):null,ids=stableIds(group?group.nodeIds:payload.representationIds||[...this.model.selection]);if(collectionId&&!group)return {enabled:false,code:'COLLECTION_SELECTION_REQUIRED',reason:'Select a collection.'};if(!ids.length&&!group)return {enabled:false,code:'REPRESENTATION_REQUIRED',reason:'Select a representation.'};if(mode!==this.activeViewMode||this.view(mode).eligibleIds(ids).size!==ids.length)return {enabled:false,code:'STALE_SELECTION',reason:'Selection is absent from this view.'};if(this.model.nodes.some(n=>ids.includes(n.id)&&n.locked))return {enabled:false,code:'SPATIAL_POSITION_LOCKED',reason:'Selection contains a locked representation.'};return {...this.model.geometryMutationAvailability({action:'visualize.removeRepresentation'}),representationIds:ids,mode,collectionId:group?.id||null};}
  removeRepresentation(payload:VisualizeCommandPayload={}){
    const availability=this.removeRepresentationAvailability(payload);
    if(!availability.enabled||!('representationIds' in availability))return {ok:false,code:availability.code};
    const ids=new Set(availability.representationIds);
    const previousSelection=this.selectionTruth(availability.mode);
    const removed=this.model.nodes.filter(node=>ids.has(node.id));
    if(this.model.checkpoint(this.historyScope())===false)return {ok:false,code:'VISUALIZE_HISTORY_UNAVAILABLE'};
    // Removal is view-scoped. Retain the map object and its relationship facts,
    // including explicit empty membership, so provider refresh cannot resurrect it.
    for(const node of removed){node.views=viewsOf(node).filter(mode=>mode!==availability.mode);if(node.presentationState?.canvasRemoved){const {canvasRemoved,...state}=node.presentationState;node.presentationState=state;}}
    // Owned incident relationships must not resurrect if a removed node is
    // later explicitly added back to this view. Other views and canonical
    // projections retain their exact relationship facts.
    for(const edge of this.model.edges)if(editableWorkingEdge(edge)&&containsView(edge,availability.mode)&&(ids.has(edge.source)||ids.has(edge.target)))edge.views=viewsOf(edge).filter(mode=>mode!==availability.mode);
    for(const group of this.model.collections)group.nodeIds=group.nodeIds.filter(id=>!ids.has(id));
    if(availability.collectionId)this.model.collections=this.model.collections.filter(group=>group.id!==availability.collectionId);
    this.model.syncSelectionProjection();
    const available=new Set(this.view(availability.mode).representationIds());
    const retained=previousSelection.selectedIds.filter(id=>available.has(id));
    // A representation duplicate does not own its canonical source. After removing
    // the active duplicate, restore focus to its surviving source representation.
    const sourceSibling=removed.map(node=>String(node.presentationState?.duplicateOf||'')).find(id=>available.has(id));
    const canonicalSibling=removed.map(node=>this.model.nodes.find(candidate=>available.has(candidate.id)
      &&candidate.canonicalRef?.objectId&&candidate.canonicalRef.objectId===node.canonicalRef?.objectId)?.id).find(Boolean);
    const fallback=sourceSibling||canonicalSibling||this.view(availability.mode).representationIds()[0];
    const selection=retained.length?retained:fallback?[fallback]:[];
    this.model.selectionKernel.replace(selection,{source:'visualize-working-remove'});
    return {ok:true,removedRepresentationIds:availability.representationIds,
      selection:this.selectionTruth(availability.mode),viewOnly:true,canonicalMutation:false,canonicalObjectsDeleted:0,
      historyOwner:this.model.interactionKernel.ownerId};
  }

  canvasLinkAvailability(payload:VisualizeCommandPayload={}):CanvasLinkAvailability{const authoring=this.authoringAvailability();if(authoring.enabled===false)return authoring;if(this.activeViewMode!=='CANVAS'||payload.mode!==undefined&&modeOf(payload.mode)!=='CANVAS')return {enabled:false,code:'VISUALIZE_CANVAS_LINK_REQUIRES_CANVAS_VIEW',reason:'Canvas-only links require the active Canvas view.'};const ids=this.canvasSelectionIds(payload),source=String(payload.sourceRepresentationId||ids[0]||''),target=String(payload.targetRepresentationId||ids[1]||'');if(!source||!target||source===target)return {enabled:false,code:'VISUALIZE_CANVAS_LINK_TWO_REPRESENTATIONS_REQUIRED',reason:'Select two distinct Canvas representations for a presentation-only link.'};const allowed=new Set(this.view('CANVAS').representationIds());if(!allowed.has(source)||!allowed.has(target))return {enabled:false,code:'VISUALIZE_SELECTION_OUTSIDE_VIEW',reason:'Canvas-only links require two Canvas representations.'};const spatial=this.model.geometryMutationAvailability({action:'visualize.createCanvasOnlyLink'});return spatial.enabled?{enabled:true,code:'AVAILABLE',reason:'',sourceRepresentationId:source,targetRepresentationId:target}:{enabled:false,code:spatial.code,reason:spatial.reason};}
  createCanvasOnlyLink(payload={}){const availability=this.canvasLinkAvailability(payload);if(availability.enabled===false)return {ok:false,status:availability.code,reason:availability.reason,canonicalMutation:false};const before=this.canonicalInvariantSnapshot();if(this.model.checkpoint(this.historyScope())===false)return {ok:false,status:'VISUALIZE_PRESENTATION_HISTORY_CHECKPOINT_FAILED',canonicalMutation:false};let id;do{id=`canvas-link-${this.nextCanvasLinkSequence++}`}while(this.model.edges.some(edge=>String(edge.id)===id));const edge={id,source:availability.sourceRepresentationId,target:availability.targetRepresentationId,type:'canvas-only',direction:'directed',kind:'canvas-presentation',label:'Canvas-only',views:['CANVAS'],canonical:false,presentationOnly:true};this.model.edges.push(edge);const after=this.canonicalInvariantSnapshot();return {ok:true,status:'CANVAS_ONLY_LINK_CREATED',edge:clone(edge),canonicalRelationsWritten:0,canonicalMutation:false,presentationOnly:true,historyOwner:this.model.interactionKernel.ownerId,canonicalTruthUnchanged:before.digest===after.digest,canonicalObjectCountUnchanged:before.objectCount===after.objectCount,canonicalRelationCountUnchanged:before.relationCount===after.relationCount,providerAuthorityUnchanged:before.providerAuthority===after.providerAuthority,canonicalRevisionTruthUnchanged:before.revisionTruth===after.revisionTruth};}
  presentationHistoryAvailability({action='undo'}={}){const list=action==='redo'?this.presentationHistory().future:this.presentationHistory().history;if(this.model.activeMode!=='author')return {enabled:false,code:'VISUALIZE_CANVAS_HISTORY_REQUIRES_CANVAS_VIEW',reason:'Canvas presentation history is available only in Canvas author mode.'};if(!list.length&&this.crossViewTransfer.available(action))return {enabled:true,code:'AVAILABLE',reason:'',historyOwner:this.model.interactionKernel.ownerId};if(!list.length)return {enabled:false,code:action==='redo'?'VISUALIZE_CANVAS_NOTHING_TO_REDO':'VISUALIZE_CANVAS_NOTHING_TO_UNDO',reason:action==='redo'?'No Canvas presentation transaction to redo.':'No Canvas presentation transaction to undo.'};return {enabled:true,code:'AVAILABLE',reason:'',historyOwner:this.model.interactionKernel.ownerId};}
  reconcileHistorySelection({visibleBefore,recordsBefore,source='history'}:{visibleBefore:Set<string>;recordsBefore:Map<string,any>;source?:string}){const visibleAfter=this.view(this.activeViewMode).representationIds(),afterSet=new Set(visibleAfter),restored=visibleAfter.filter(id=>!visibleBefore.has(id)),truth=this.selectionTruth(this.activeViewMode);for(const node of this.representationNodes())projectAppearance(node,this.activeViewMode);this.model.syncSelectionProjection();if(restored.length)this.model.selectionKernel.replace([restored[0]],{source:`visualize-canvas-${source}-restored`});else if(!truth.primaryRepresentationId&&visibleAfter.length){const prior=[...recordsBefore.values()].find(item=>visibleBefore.has(item.representationId)&&!afterSet.has(item.representationId)),preferred=String(prior?.presentationState?.duplicateOf||'');this.model.selectionKernel.replace([afterSet.has(preferred)?preferred:visibleAfter[0]],{source:`visualize-canvas-${source}-focus-fallback`});}return {restoredRepresentationIds:restored,selection:this.selectionTruth(this.activeViewMode)};}
  undoPresentation(){if(!this.presentationHistory().history.length&&this.crossViewTransfer.available('undo'))return this.crossViewTransfer.travel('undo');const availability=this.presentationHistoryAvailability({action:'undo'});if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,canonicalMutation:false};const before=this.canonicalInvariantSnapshot(),visibleBefore=new Set(this.view(this.activeViewMode).representationIds()),recordsBefore=new Map(this.representationRecords().map(item=>[item.representationId,item])),ok=this.model.undo(this.historyScope()),reconciled=ok?this.reconcileHistorySelection({visibleBefore,recordsBefore,source:'undo'}):{restoredRepresentationIds:[],selection:this.selectionTruth(this.activeViewMode)},after=this.canonicalInvariantSnapshot();return {ok:ok===true,status:ok?'CANVAS_PRESENTATION_UNDONE':'CANVAS_PRESENTATION_UNDO_REJECTED',historyOwner:this.model.interactionKernel.ownerId,...reconciled,canonicalMutation:false,canonicalTruthUnchanged:before.digest===after.digest,canonicalObjectCountUnchanged:before.objectCount===after.objectCount,canonicalRelationCountUnchanged:before.relationCount===after.relationCount,providerAuthorityUnchanged:before.providerAuthority===after.providerAuthority,canonicalRevisionTruthUnchanged:before.revisionTruth===after.revisionTruth};}
  redoPresentation(){if(!this.presentationHistory().future.length&&this.crossViewTransfer.available('redo'))return this.crossViewTransfer.travel('redo');const availability=this.presentationHistoryAvailability({action:'redo'});if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,canonicalMutation:false};const before=this.canonicalInvariantSnapshot(),visibleBefore=new Set(this.view(this.activeViewMode).representationIds()),recordsBefore=new Map(this.representationRecords().map(item=>[item.representationId,item])),ok=this.model.redo(this.historyScope()),reconciled=ok?this.reconcileHistorySelection({visibleBefore,recordsBefore,source:'redo'}):{restoredRepresentationIds:[],selection:this.selectionTruth(this.activeViewMode)},after=this.canonicalInvariantSnapshot();return {ok:ok===true,status:ok?'CANVAS_PRESENTATION_REDONE':'CANVAS_PRESENTATION_REDO_REJECTED',historyOwner:this.model.interactionKernel.ownerId,...reconciled,canonicalMutation:false,canonicalTruthUnchanged:before.digest===after.digest,canonicalObjectCountUnchanged:before.objectCount===after.objectCount,canonicalRelationCountUnchanged:before.relationCount===after.relationCount,providerAuthorityUnchanged:before.providerAuthority===after.providerAuthority,canonicalRevisionTruthUnchanged:before.revisionTruth===after.revisionTruth};}
  linkAvailability(payload:VisualizeCommandPayload={}){if(!this.authoringAvailability().enabled)return this.authoringAvailability();if(!this.provider)return {enabled:false,code:'VISUALIZE_CANONICAL_DATA_PROVIDER_UNAVAILABLE',reason:'Canonical provider is unavailable; local graph remains explicitly synthetic.'};if(this.providerDescriptor().authority==='LOCAL_ACCEPTANCE_PROJECTION_ONLY')return {enabled:false,code:'VISUALIZE_LOCAL_ACCEPTANCE_PROVIDER_READ_ONLY',reason:'The bound local acceptance projection is canonical:false and read-only; relation mutation is unavailable.'};const projection=this.canonicalProjection();if(projection.ok!==true||projection.canonical!==true)return {enabled:false,code:'VISUALIZE_CANONICAL_PROVIDER_REQUIRED',reason:'Relation mutation requires a bound provider projection that explicitly proves canonical:true.'};if(typeof this.provider.validateRelation!=='function'||typeof this.provider.commitRelation!=='function')return {enabled:false,code:'VISUALIZE_VALIDATED_RELATION_COMMAND_REQUIRED',reason:'Canonical relation mutation requires the bound provider validation and commit command.'};const source=String(payload.sourceObjectId||''),target=String(payload.targetObjectId||''),type=String(payload.type||'');if(!source||!target||source===target||!type)return {enabled:false,code:'VISUALIZE_RELATION_CONTEXT_REQUIRED',reason:'Distinct canonical endpoints and relation type are required.'};try{const result=this.provider.validateRelation({sourceObjectId:source,targetObjectId:target,type,context:clone(payload.context||{})});if(result?.ok===true)return {enabled:true,code:'AVAILABLE',reason:'',validation:clone(result)};return {enabled:false,code:result?.code||'VISUALIZE_RELATION_VALIDATION_REJECTED',reason:'reason' in result&&typeof result.reason==='string'?result.reason:'Provider rejected the relation.'};}catch(error){return {enabled:false,code:'VISUALIZE_RELATION_VALIDATION_ERROR',reason:String(error?.message||error)};}}
  // A command receipt is only an acknowledgement until the original canonical
  // provider returns the same committed relation revision on authoritative readback.
  canonicalRelationReadback(receipt:any,payload:any){
    if(receipt?.ok!==true||!String(receipt.relationId||receipt.relation?.id||'')||!String(receipt.revision||''))return {ok:false,code:'VISUALIZE_RELATION_RECEIPT_INCOMPLETE'};
    const observed=this.canonicalProjection();
    if(observed.ok!==true||observed.canonical!==true)return {ok:false,code:'VISUALIZE_RELATION_READBACK_UNAVAILABLE'};
    const relation=(observed.relations||[]).find((row:any)=>String(row.relationId||row.id)===String(receipt.relationId||receipt.relation?.id));
    if(!relation||String(relation.revision||relation.sourceVersion||relation.version||'')!==String(receipt.revision)||String(relation.sourceObjectId||relation.source||'')!==String(payload.sourceObjectId)||String(relation.targetObjectId||relation.target||'')!==String(payload.targetObjectId)||String(relation.type||'')!==String(payload.type))return {ok:false,code:'VISUALIZE_RELATION_READBACK_MISMATCH'};
    return {ok:true,code:'CANONICAL_RELATION_COMMITTED_AND_READ_BACK',relation:clone(relation)};
  }
  link(payload:VisualizeCommandPayload={}){
    const availability=this.linkAvailability(payload);
    if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,canonicalMutation:false,representationEdgeWrites:0};
    const checked=(receipt:any)=>{if(receipt?.ok!==true)return {ok:false,status:String(receipt?.code||'VISUALIZE_RELATION_PROVIDER_UNCONFIRMED'),canonicalMutation:false,providerReceipt:clone(receipt??null),readback:null,representationEdgeWrites:0};const proof=this.canonicalRelationReadback(receipt,payload);return {ok:proof.ok,status:proof.code,canonicalMutation:proof.ok,providerReceipt:clone(receipt??null),readback:proof.ok?proof.relation:null,representationEdgeWrites:0};};
    try{const result=this.provider.commitRelation({sourceObjectId:String(payload.sourceObjectId),targetObjectId:String(payload.targetObjectId),type:String(payload.type),context:clone(payload.context||{}),validation:clone('validation' in availability?availability.validation:null)});return result?.then?result.then(checked).catch((e:any)=>({ok:false,status:'VISUALIZE_RELATION_PROVIDER_ERROR',reason:String(e?.message||e),canonicalMutation:false,representationEdgeWrites:0})):checked(result);}catch(e){return {ok:false,status:'VISUALIZE_RELATION_PROVIDER_ERROR',reason:String(e?.message||e),canonicalMutation:false,representationEdgeWrites:0};}
  }
  editAvailability(payload:VisualizeCommandPayload={}){if(!this.authoringAvailability().enabled)return this.authoringAvailability();if(!this.provider)return {enabled:false,code:'VISUALIZE_CANONICAL_DATA_PROVIDER_UNAVAILABLE',reason:'Canonical provider is unavailable.'};if(this.providerDescriptor().authority==='LOCAL_ACCEPTANCE_PROJECTION_ONLY')return {enabled:false,code:'VISUALIZE_LOCAL_ACCEPTANCE_PROVIDER_READ_ONLY',reason:'The bound local acceptance projection is canonical:false and read-only; canonical object editing is unavailable.'};const projection=this.canonicalProjection();if(projection.ok!==true||projection.canonical!==true)return {enabled:false,code:'VISUALIZE_CANONICAL_PROVIDER_REQUIRED',reason:'Canonical object editing requires a bound provider projection that explicitly proves canonical:true.'};if(typeof this.provider.editObject!=='function')return {enabled:false,code:'VISUALIZE_CANONICAL_EDIT_COMMAND_REQUIRED',reason:'Canonical object edit requires a bound provider command.'};if(!String(payload.objectId||''))return {enabled:false,code:'VISUALIZE_CANONICAL_OBJECT_REQUIRED',reason:'Canonical object identity is required.'};return {enabled:true,code:'AVAILABLE',reason:''};}
  canonicalObjectReadback(receipt:any,payload:any){
    if(receipt?.ok!==true||receipt.objectId!==String(payload.objectId)||!String(receipt.revision||''))return {ok:false,code:'VISUALIZE_OBJECT_RECEIPT_INCOMPLETE'};
    const observed=this.canonicalProjection();
    if(observed.ok!==true||observed.canonical!==true)return {ok:false,code:'VISUALIZE_OBJECT_READBACK_UNAVAILABLE'};
    const object=(observed.objects||[]).find((row:any)=>String(row.objectId||row.id)===String(payload.objectId));
    if(!object||String(object.revision||object.sourceVersion||object.version||'')!==String(receipt.revision))return {ok:false,code:'VISUALIZE_OBJECT_READBACK_MISMATCH'};
    const patch=payload.patch||{};
    // Only flat provider-declared writable fields can be positively confirmed
    // here; nested patches require an explicit provider readback proof contract.
    if(Object.values(patch).some((value:any)=>value&&typeof value==='object')||Object.entries(patch).some(([key,value])=>JSON.stringify(object[key])!==JSON.stringify(value)))return {ok:false,code:'VISUALIZE_OBJECT_FIELD_READBACK_MISMATCH'};
    return {ok:true,code:'CANONICAL_OBJECT_COMMITTED_AND_READ_BACK',object:clone(object)};
  }
  edit(payload:VisualizeCommandPayload={}){
    const availability=this.editAvailability(payload);
    if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,canonicalMutation:false};
    const checked=(receipt:any)=>{const proof=this.canonicalObjectReadback(receipt,payload);return {ok:proof.ok,status:proof.code,canonicalMutation:proof.ok,providerReceipt:clone(receipt??null),readback:proof.ok?proof.object:null,representations:this.representationProjection()};};
    try{const result=this.provider.editObject({objectId:String(payload.objectId),patch:clone(payload.patch||{}),context:clone(payload.context||{})});return result?.then?result.then(checked).catch((e:any)=>({ok:false,status:'VISUALIZE_CANONICAL_EDIT_PROVIDER_ERROR',reason:String(e?.message||e),canonicalMutation:false})):checked(result);}catch(e){return {ok:false,status:'VISUALIZE_CANONICAL_EDIT_PROVIDER_ERROR',reason:String(e?.message||e),canonicalMutation:false};}
  }
  connect(){return {ok:false,status:'SHARED_RELATION_INTERACTION_OWNER_REQUIRED',canonicalMutation:false,owner:'RelationInteractionOwner'};}
}
