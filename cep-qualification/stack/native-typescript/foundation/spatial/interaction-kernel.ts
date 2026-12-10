import {createPointerDropIndicator} from '../global/drop-indicator.js';
import {admitSpatialCollections} from './collections.js';
import type {SpatialModel,SpatialFrame} from '../models.js';
export const SPATIAL_INTERACTION_OWNER_ID='SpatialInteractionKernel';
export const SPATIAL_INTERACTION_CONTRACT=Object.freeze({
  id:'SpatialInteractionKernel',
  version:'1.3.0',
  owner:SPATIAL_INTERACTION_OWNER_ID,
  compatibility:'SEMVER',
  responsibilities:Object.freeze(['camera','pointer-gesture','marquee-handoff','geometry-mutation','geometry-history','mutation-mode-guard','typed-semantic-pointer-lifecycle'])
});

const clone=x=>structuredClone(x);
const readonlySpatialFrames=new WeakSet<object>();
export const isReadonlySpatialHistoryFrame=(frame:unknown)=>!!frame&&typeof frame==='object'&&readonlySpatialFrames.has(frame as object);
const freezeOwnedGraph=(value:any)=>{const pending=[value],seen=new WeakSet<object>();while(pending.length){const item=pending.pop();if(!item||typeof item!=='object'||seen.has(item)||Object.isFrozen(item))continue;seen.add(item);for(const child of Object.values(item))if(child&&typeof child==='object')pending.push(child);Object.freeze(item);}return value;};
const readonlyFrame=(frame:any)=>{freezeOwnedGraph(frame);readonlySpatialFrames.add(frame);return frame;};
const shareReadonlyFrame=(frame:any,previous:any)=>{if(isReadonlySpatialHistoryFrame(previous)){for(const key of ['nodes','edges','collections'])if(Array.isArray(frame[key])){const known=new Map((previous[key]||[]).map(item=>[item.id,item]));frame[key]=frame[key].map(item=>{const prior=known.get(item.id);return prior&&JSON.stringify(prior)===JSON.stringify(item)?prior:item;});}if(JSON.stringify(frame.camera)===JSON.stringify(previous.camera))frame.camera=previous.camera;}return readonlyFrame(frame);};
/** Shared history transfer; provider adapters serialize frames but never clone this mechanic. */
export function travelSpatialHistory<T>(action:'undo'|'redo',history:{history:T[];future:T[]},current:T,{prepare,restore,retain}:{prepare:(value:T)=>T|false;restore?:(value:T)=>unknown;retain?:(value:T,previous:T|undefined)=>T}){
 const from=action==='undo'?history.history:history.future,to=action==='undo'?history.future:history.history;
 const frame=prepare(from.at(-1)),present=prepare(current);if(!frame||!present)return false;
 if(restore?.(frame)===false)return false;from.pop();to.push(retain?retain(present,to.at(-1)):present);return frame;
}
const clampValue=(x,a,b)=>Math.min(b,Math.max(a,x));
const finiteNumber=value=>Number.isFinite(value);
const finitePoint=point=>!!point&&finiteNumber(point.x)&&finiteNumber(point.y);
const finiteCamera=camera=>!!camera&&finiteNumber(camera.x)&&finiteNumber(camera.y)&&finiteNumber(camera.zoom);
const finiteNode=node=>!!node&&finiteNumber(node.x)&&finiteNumber(node.y)&&(node.locked===undefined||typeof node.locked==='boolean')&&(node.spatialGroupId===undefined||typeof node.spatialGroupId==='string'&&node.spatialGroupId.length>0);
const finiteNodes=nodes=>Array.isArray(nodes)&&nodes.every(finiteNode);
const finiteSnapshot=snapshot=>!!snapshot&&Array.isArray(snapshot.nodes)&&Array.isArray(snapshot.edges)&&finiteNodes(snapshot.nodes)&&finiteCamera(snapshot.camera);
const preparedSnapshot=(snapshot):SpatialFrame|false=>{
  if(!finiteSnapshot(snapshot))return false;
  try{return {nodes:clone(snapshot.nodes),edges:clone(snapshot.edges),camera:clone(snapshot.camera),...(snapshot.collections!==undefined?{collections:admitSpatialCollections(snapshot.collections,new Set<string>(snapshot.nodes.map(n=>n.id)))}:{})}}catch{return false}
};

export function gestureIntent({button,ctrlKey,space,onNode}){
  if(button===1||(button===0&&space))return 'pan';
  if(button===2&&ctrlKey)return 'pending-pan';
  if(button===2)return 'context';
  return onNode?'move':'marquee';
}

/**
 * Family owner for reusable Spatial presentation interaction mechanics.
 * Selection/focus/navigation remain owned by SpatialSelectionNavigationKernel;
 * canonical relation/runtime truth is never stored here.
 */
export class SpatialInteractionKernel {
  /** Reusable pointer lifecycle only. The caller projects typed destinations
   * and delegates the final mutation to its existing domain command owner. */
  static bindSemanticDrop({root,source,token,project,commit,status=()=>{},hover=null}:{root:HTMLElement;source:(event:PointerEvent)=>any;token:()=>string;project:(source:any,event:{clientX:number;clientY:number})=>any;commit:(source:any,target:any)=>unknown;status?:(message:string)=>void;hover?:((target:any)=>void)|null}){
    const listeners=new AbortController(),options={capture:true,signal:listeners.signal};let drag:any=null,suppressUntil=0;
    const clear=()=>{const prior=drag;drag=null;if(!prior)return null;if(prior.frame)cancelAnimationFrame(prior.frame);if(prior.hoverTimer)clearTimeout(prior.hoverTimer);prior.target?.element?.removeAttribute('data-semantic-drop-valid');prior.indicator?.dispose();delete root.dataset.semanticDrag;if(root.hasPointerCapture(prior.pointerId))root.releasePointerCapture(prior.pointerId);return prior;};
    const cancel=()=>{const prior=clear();if(prior?.active)suppressUntil=performance.now()+350;};
    const paint=()=>{if(!drag)return;const target=drag.target;root.dataset.semanticDropReason=target?.ok?'':target?.label||'INVALID_POINTER_TARGET';root.dataset.semanticDropTarget=target?.key||'';drag.indicator??=createPointerDropIndicator(root.ownerDocument);drag.indicatorVisible=drag.indicator.show({element:target?.element,rect:typeof target?.indicatorRect==='function'?target.indicatorRect():target?.indicatorRect,placement:target?.indicatorPlacement||(['before','after'].includes(String(target?.slot||'').toLowerCase())?String(target.slot).toLowerCase():'into'),orientation:target?.indicatorOrientation||'horizontal',valid:!!target?.ok,label:target?.label||'',indent:target?.indicatorIndent||0});};
    const move=(event:{clientX:number;clientY:number;preventDefault?:()=>void},layoutOnly=false)=>{if(!drag)return;drag.point={clientX:event.clientX,clientY:event.clientY};if(!drag.active&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<8)return;if(!drag.active)root.setPointerCapture(drag.pointerId);drag.active=true;event.preventDefault?.();root.dataset.semanticDrag='true';{const prior=drag.target;prior?.element?.removeAttribute('data-semantic-drop-valid');drag.target=project(drag.source,event);drag.target?.element?.setAttribute('data-semantic-drop-valid',String(!!drag.target.ok));if(prior?.element!==drag.target?.element||prior?.key!==drag.target?.key){if(drag.hoverTimer)clearTimeout(drag.hoverTimer);if(hover&&drag.target?.ok){const current=drag.target;drag.hoverTimer=setTimeout(()=>{if(drag?.target?.element===current.element&&drag.target?.key===current.key){hover(drag.target);paint();}},650);}}} paint();const scroller=drag.scroller,r=scroller.getBoundingClientRect(),before=scroller.scrollTop;if(!layoutOnly&&event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom)scroller.scrollTop+=event.clientY>r.bottom-12?18:event.clientY<r.top+12?-18:0;if(!layoutOnly&&scroller.scrollTop!==before&&!drag.frame)drag.frame=requestAnimationFrame(()=>{if(!drag)return;drag.frame=null;move(drag.point,false);});};
    root.addEventListener('pointerdown',event=>{if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||drag)return;const item=source(event);if(!item)return;let scroller=event.target as HTMLElement;while(scroller.parentElement&&(!/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)||scroller.scrollHeight<=scroller.clientHeight))scroller=scroller.parentElement;drag={source:item,pointerId:event.pointerId,x:event.clientX,y:event.clientY,token:token(),active:false,scroller};event.stopPropagation();},options);
    root.addEventListener('pointermove',event=>{if(drag?.pointerId===event.pointerId){move(event);event.stopPropagation();}},options);
    root.addEventListener('pointerup',event=>{if(drag?.pointerId!==event.pointerId)return;if(drag.active){if(!drag.point||Math.hypot(event.clientX-drag.point.clientX,event.clientY-drag.point.clientY)>1)move(event,true);else paint();}const visible=drag.indicatorVisible&&drag.indicator?.refresh(),strict=drag.target?.strictPreview?project(drag.source,event):null,previewMatches=!drag.target?.strictPreview||strict?.ok&&strict.key===drag.target.key&&strict.element===drag.target.element;const finished=clear();if(!finished?.active)return;event.preventDefault();event.stopPropagation();suppressUntil=performance.now()+350;if(finished.token!==token()){root.dataset.semanticDropResult='STALE_POINTER_SOURCE';status(document.documentElement.lang==='ar'?'تغيّر المستند؛ ابدأ السحب من جديد.':'The document changed; start the drag again.');return;}const target=finished.point&&Math.hypot(event.clientX-finished.point.clientX,event.clientY-finished.point.clientY)<=1?finished.target:project(finished.source,event);if(!previewMatches){status('DROP_PREVIEW_CHANGED');return;}if(!target?.ok||!visible){status(!visible&&target?.ok?'DROP_TARGET_NOT_VISIBLE':target?.label||'INVALID_POINTER_TARGET');return;}try{commit(finished.source,target);}catch(error){status(String(error.message||error));}},options);
    root.addEventListener('click',event=>{if(performance.now()<suppressUntil){event.preventDefault();event.stopImmediatePropagation();suppressUntil=0;}},options);
    root.addEventListener('keydown',event=>{if(event.key==='Escape'&&drag){event.preventDefault();event.stopImmediatePropagation();cancel();}},options);
    root.addEventListener('pointercancel',cancel,options);root.addEventListener('lostpointercapture',cancel,options);window.addEventListener('blur',cancel,{signal:listeners.signal});for(const name of ['resize','scroll'])window.addEventListener(name,()=>{if(drag?.active)move(drag.point,true);},{capture:true,signal:listeners.signal});
    return {cancel,dispose:()=>{cancel();listeners.abort();}};
  }
  scopedHistories:Map<string,{history:SpatialFrame[];future:SpatialFrame[]}>;
  model:SpatialModel;ownerId:string;contract:typeof SPATIAL_INTERACTION_CONTRACT;
  constructor(model){this.scopedHistories=new Map();this.model=model;this.ownerId=SPATIAL_INTERACTION_OWNER_ID;this.contract=SPATIAL_INTERACTION_CONTRACT;}

  setActiveMode(mode='author'){
    if(!['author','live','recorded','review'].includes(mode))throw Error('INVALID_SPATIAL_ACTIVE_MODE:'+mode);
    this.model.activeMode=mode;
    return this.model.syncSelectionProjection();
  }

  geometryMutationAvailability({minimumSelection=0,action='spatial.geometry'}={}){
    const activeMode=this.model.activeMode;if(minimumSelection>0&&this.model.selectionKernel.selectedRefs().some(ref=>ref.kind!=='node'))return {enabled:false,reason:'This geometry action requires only eligible node targets.',code:'TYPED_SELECTION_ACTION_UNSUPPORTED',activeMode,action};const fence=this.model.mutationFence?.();if(fence?.enabled===false)return {...fence,activeMode,action};
    if(!['author','live'].includes(activeMode))return {enabled:false,reason:'Recorded spatial projection is read only',code:'MODE_FORBIDS_ACTION',activeMode,action};
    if(this.model.selection.size<minimumSelection)return {enabled:false,reason:`Select at least ${minimumSelection} object${minimumSelection===1?'':'s'}`,code:'SELECTION_COUNT',activeMode,action};
    if(/\.(move|align|distribute)$/.test(action)&&this.model.nodes.some(node=>this.model.selection.has(node.id)&&node.locked))return {enabled:false,reason:'Unlock the selected positions before arranging them.',code:'SPATIAL_POSITION_LOCKED',activeMode,action};
    return {enabled:true,reason:'',code:'AVAILABLE',activeMode,action};
  }

  canMutateGeometry(){return this.geometryMutationAvailability().enabled;}

  historyFor(scope=null){if(!scope)return {history:this.model.history,future:this.model.future};if(typeof scope!=='string'||!scope)throw Error('INVALID_SPATIAL_HISTORY_SCOPE');if(!this.scopedHistories.has(scope))this.scopedHistories.set(scope,{history:[],future:[]});return this.scopedHistories.get(scope);}
  snapshot(scope=null){const nodes=scope?this.model.nodes.filter(node=>node[scope]===true):this.model.nodes,ids=new Set(nodes.map(node=>node.id)),edges=scope?this.model.edges.filter(edge=>ids.has(edge.source)&&ids.has(edge.target)):this.model.edges;return {nodes:clone(nodes),edges:clone(edges),camera:clone(this.model.camera),...(this.model.collections.length?{collections:clone(this.model.collections.map(g=>({...g,nodeIds:g.nodeIds.filter(id=>ids.has(id))})).filter(g=>!scope||g.nodeIds.every(id=>ids.has(id))))}:{})};}
  recordCheckpoint(snapshot,scope=null,{replaceLast=false}={}){const frame=preparedSnapshot(snapshot);if(!frame||scope&&frame.nodes.some(node=>node[scope]!==true))return false;const history=this.historyFor(scope),prior=history.history.at(replaceLast?-2:-1),owned=shareReadonlyFrame(frame,prior);if(replaceLast&&history.history.length)history.history[history.history.length-1]=owned;else history.history.push(owned);if(scope)history.future=[];else this.model.future=[];return true;}
  checkpoint(scope=null){return this.recordCheckpoint(this.snapshot(scope),scope);}
  restore(snapshot,scope=null){const next=preparedSnapshot(snapshot);if(!next)return false;if(scope){if(next.nodes.some(node=>node[scope]!==true))return false;const ownedIds=new Set(this.model.nodes.filter(node=>node[scope]===true).map(node=>node.id)),foreign=this.model.nodes.filter(node=>node[scope]!==true),newIds=new Set(next.nodes.map(node=>node.id));if(next.nodes.some(node=>foreign.some(other=>other.id===node.id))||next.edges.some(edge=>!newIds.has(edge.source)||!newIds.has(edge.target)))return false;this.model.nodes=[...foreign,...next.nodes];this.model.edges=[...this.model.edges.filter(edge=>!ownedIds.has(edge.source)||!ownedIds.has(edge.target)),...next.edges];this.model.collections=[...this.model.collections.filter(g=>g.nodeIds.length&&!g.nodeIds.some(id=>ownedIds.has(id))),...(next.collections||[])];}else{this.model.nodes=next.nodes;this.model.edges=next.edges;this.model.camera=next.camera;this.model.collections=next.collections||[];}this.model.syncSelectionProjection();}
  /** Validation does not transfer custody or clone historical records. */
  validateHistory(history,future,scope=null){
    const valid=frames=>Array.isArray(frames)&&frames.every(frame=>{if(!finiteSnapshot(frame)||scope&&frame.nodes.some(node=>node[scope]!==true))return false;try{if(frame.collections!==undefined)admitSpatialCollections(frame.collections,new Set<string>(frame.nodes.map(node=>node.id)));return true;}catch{return false;}});
    return valid(history)&&valid(future);
  }
  prepareHistory(history,future,scope=null):[SpatialFrame[],SpatialFrame[]]|false{
    const prepare=(frames:unknown):SpatialFrame[]|false=>{
      if(!Array.isArray(frames))return false;
      const output:SpatialFrame[]=[];
      for(const frame of frames){
        const next=preparedSnapshot(frame);
        if(!next||(scope&&next.nodes.some(node=>node[scope]!==true)))return false;
        output.push(next);
      }
      return output;
    };
    const past=prepare(history),upcoming=prepare(future);
    return past===false||upcoming===false?false:[past,upcoming];
  }
  restoreHistory(history,future,scope=null){if(!this.validateHistory(history,future,scope))return false;const prepared=clone([history,future]);for(const frames of prepared)for(const frame of frames)readonlyFrame(frame);if(scope)this.scopedHistories.set(scope,{history:prepared[0],future:prepared[1]});else{this.model.history=prepared[0];this.model.future=prepared[1];}return true;}
  undo(scope=null){return this.travelHistory('undo',scope);}
  redo(scope=null){return this.travelHistory('redo',scope);}
  travelHistory(action,scope=null){if(!this.canMutateGeometry())return false;return travelSpatialHistory(action,this.historyFor(scope),this.snapshot(scope),{prepare:preparedSnapshot,restore:frame=>this.restore(frame,scope),retain:shareReadonlyFrame})!==false;}

  world(x,y){
    if(!finiteNumber(x)||!finiteNumber(y)||!finiteCamera(this.model.camera))return false;
    const point={x:(x-this.model.camera.x)/this.model.camera.zoom,y:(y-this.model.camera.y)/this.model.camera.zoom};
    return finitePoint(point)?point:false;
  }
  pan(dx,dy){
    if(!finiteNumber(dx)||!finiteNumber(dy)||!finiteCamera(this.model.camera))return false;
    const next={x:this.model.camera.x+dx,y:this.model.camera.y+dy,zoom:this.model.camera.zoom};
    if(!finiteCamera(next))return false;
    this.model.camera.x=next.x;this.model.camera.y=next.y;
    return clone(this.model.camera);
  }
  zoomAt(f,x,y){
    if(!finiteNumber(f)||!finiteNumber(x)||!finiteNumber(y)||!finiteCamera(this.model.camera))return false;
    const p=this.world(x,y);if(!p)return false;
    const zoom=clampValue(this.model.camera.zoom*f,.15,4),next={x:x-p.x*zoom,y:y-p.y*zoom,zoom};
    if(!finiteCamera(next))return false;
    this.model.camera=next;
    return clone(this.model.camera);
  }
  fit(w,h){
    const nodes=this.model.projectedNodes();
    if(!nodes.length)return false;
    if(!finiteNumber(w)||!finiteNumber(h)||!finiteNodes(nodes)||!finiteCamera(this.model.camera))return false;
    const xs=nodes.map(n=>n.x),ys=nodes.map(n=>n.y);
    const minX=Math.min(...xs),minY=Math.min(...ys),maxX=Math.max(...xs)+132,maxY=Math.max(...ys)+62;
    if(![minX,minY,maxX,maxY].every(finiteNumber))return false;
    return this.fitBounds({x:minX,y:minY,width:maxX-minX,height:maxY-minY},w,h);
  }
  fitBounds(bounds,w,h,{minZoom=.15,maxZoom=2,padding=30}={}){
    if(!bounds||![bounds.x,bounds.y,bounds.width,bounds.height,w,h,minZoom,maxZoom,padding].every(finiteNumber)||bounds.width<=0||bounds.height<=0||w<=0||h<=0||minZoom<=0||maxZoom<minZoom||padding<0)return false;
    const z=clampValue(Math.min((w-padding*2)/bounds.width,(h-padding*2)/bounds.height),minZoom,maxZoom);
    const next={x:(w-bounds.width*z)/2-bounds.x*z,y:(h-bounds.height*z)/2-bounds.y*z,zoom:z};
    if(!finiteCamera(next))return false;
    this.model.camera=next;
    return true;
  }

  move(ids,dx,dy,scope=null){
    if(this.model.selectionKernel.selectedRefs().some(ref=>ref.kind!=='node'))return false;
    if(!this.canMutateGeometry())return false;
    if(!finiteNumber(dx)||!finiteNumber(dy))return false;
    const requested=new Set(ids),targets=this.model.nodes.filter(node=>requested.has(node.id));
    if(targets.some(node=>node.locked))return false;
    const next=targets.map(node=>({node,x:node.x+dx,y:node.y+dy}));
    if(scope&&targets.some(node=>node[scope]!==true))return false;
    if(!targets.every(finiteNode)||!next.every(item=>finiteNumber(item.x)&&finiteNumber(item.y)))return false;
    for(const item of next){item.node.x=item.x;item.node.y=item.y}
    this.model.syncSelectionProjection();
    return true;
  }
  snapSelection(scope=null){
    if(this.model.selectionKernel.selectedRefs().some(ref=>ref.kind!=='node'))return false;
    if(!this.canMutateGeometry())return false;
    if(!this.model.snap){this.model.syncSelectionProjection();return true}
    if(!finiteNumber(this.model.grid))return false;
    const targets=this.model.nodes.filter(node=>this.model.selection.has(node.id));
    if(targets.some(node=>node.locked))return false;
    if(scope&&targets.some(node=>node[scope]!==true))return false;
    const next=targets.map(node=>({node,x:Math.round(node.x/this.model.grid)*this.model.grid,y:Math.round(node.y/this.model.grid)*this.model.grid}));
    if(scope&&targets.some(node=>node[scope]!==true))return false;
    if(!targets.every(finiteNode)||!next.every(item=>finiteNumber(item.x)&&finiteNumber(item.y)))return false;
    for(const item of next){item.node.x=item.x;item.node.y=item.y}
    this.model.syncSelectionProjection();
    return true;
  }
  align(axis,scope=null){
    if(this.model.selectionKernel.selectedRefs().some(ref=>ref.kind!=='node'))return false;
    if(!this.canMutateGeometry())return false;
    if(!['x','y'].includes(axis))return false;
    const nodes=this.model.nodes.filter(node=>this.model.selection.has(node.id));
    if(nodes.some(node=>node.locked))return false;
    if(scope&&nodes.some(node=>node[scope]!==true))return false;
    if(nodes.length<2||!nodes.every(finiteNode))return false;
    const value=Math.min(...nodes.map(node=>node[axis]));
    if(!finiteNumber(value))return false;
    if(this.checkpoint(scope)===false)return false;
    for(const node of nodes)node[axis]=value;
    this.model.syncSelectionProjection();
    return true;
  }
  distribute(axis,scope=null){
    if(this.model.selectionKernel.selectedRefs().some(ref=>ref.kind!=='node'))return false;
    if(!this.canMutateGeometry())return false;
    if(!['x','y'].includes(axis))return false;
    const nodes=this.model.nodes.filter(node=>this.model.selection.has(node.id));
    if(nodes.some(node=>node.locked))return false;
    if(scope&&nodes.some(node=>node[scope]!==true))return false;
    if(nodes.length<3||!nodes.every(finiteNode))return false;
    const ordered=[...nodes].sort((a,b)=>a[axis]-b[axis]),step=(ordered.at(-1)[axis]-ordered[0][axis])/(ordered.length-1),start=ordered[0][axis];
    const next=ordered.map((node,index)=>({node,value:start+index*step}));
    if(!finiteNumber(step)||!next.every(item=>finiteNumber(item.value)))return false;
    if(this.checkpoint(scope)===false)return false;
    for(const item of next)item.node[axis]=item.value;
    this.model.syncSelectionProjection();
    return true;
  }

  marquee(a,b,add=false,options:{bounds?:Map<string,any>;mode?:string;contained?:boolean;base?:string[];typedCandidates?:any[];typedBase?:any[]}={}){
    if(!finitePoint(a)||!finitePoint(b)||!finiteNodes(this.model.projectedNodes()))return false;
    const x1=Math.min(a.x,b.x),x2=Math.max(a.x,b.x),y1=Math.min(a.y,b.y),y2=Math.max(a.y,b.y);
    if(![x1,x2,y1,y2].every(finiteNumber))return false;
    const ids=[];
    for(const node of this.model.projectedNodes()){
      const bounds=options.bounds?.get(node.id)||{x:node.x,y:node.y,width:(node as any).width??132,height:(node as any).height??62},right=bounds.x+bounds.width,bottom=bounds.y+bounds.height;
      if(!finiteNumber(right)||!finiteNumber(bottom))return false;
      if(options.contained?bounds.x>=x1&&right<=x2&&bounds.y>=y1&&bottom<=y2:right>=x1&&bounds.x<=x2&&bottom>=y1&&bounds.y<=y2)ids.push(node.id);
    }
    const mode=options.mode||(add?'add':'replace'),base=options.base||[...this.model.selection];
    if(options.typedCandidates){const rect={x:x1,y:y1,width:x2-x1,height:y2-y1},hits=[...ids.map(id=>({kind:'node',id})),...options.typedCandidates.filter(candidate=>candidate.hit(rect,!!options.contained)).map(candidate=>candidate.ref)],baseline=options.typedBase||this.model.selectionKernel.selectedRefs(),key=ref=>JSON.stringify([ref.kind,ref.id]),hitKeys=new Set(hits.map(key)),selected=new Map(baseline.map(ref=>[key(ref),ref]));if(mode==='subtract'){for(const key of hitKeys)selected.delete(key);}else if(mode==='toggle'){for(const ref of hits)selected.has(key(ref))?selected.delete(key(ref)):selected.set(key(ref),ref);}else{if(mode!=='add')selected.clear();for(const ref of hits)selected.set(key(ref),ref);}return this.model.selectionKernel.projectTyped([...selected.values()],{source:'typed-marquee-'+mode});}
    if(mode==='subtract'){const hits=new Set(ids);this.model.selectionKernel.project(base.filter(id=>!hits.has(id)),{mode:'replace',source:'marquee-subtract'});}
    else if(mode==='toggle'){const toggled=new Set(base);for(const id of ids)toggled.has(id)?toggled.delete(id):toggled.add(id);this.model.selectionKernel.project([...toggled],{mode:'replace',source:'marquee-toggle'});}
    else this.model.selectionKernel.project(mode==='add'?[...new Set([...base,...ids])]:ids,{mode:'replace',source:'marquee'});
    return this.model.selectionReceipt('marquee');
  }

  setSelectionLocked(locked,scope=null){
    if(typeof locked!=='boolean'||!this.canMutateGeometry())return false;
    const nodes=this.model.nodes.filter(node=>this.model.selection.has(node.id));
    if(!nodes.length||nodes.some(node=>scope&&node[scope]!==true))return false;
    if(nodes.every(node=>Boolean(node.locked)===locked))return true;
    if(this.checkpoint(scope)===false)return false;
    for(const node of nodes)node.locked=locked;
    return true;
  }
  groupSelection(groupId,scope=null){
    if(!this.canMutateGeometry()||(groupId!==null&&(typeof groupId!=='string'||!groupId)))return false;
    const nodes=this.model.nodes.filter(node=>this.model.selection.has(node.id));
    if(nodes.length<1||nodes.some(node=>scope&&node[scope]!==true))return false;
    if(this.checkpoint(scope)===false)return false;
    const selected=new Set(nodes.map(n=>n.id));this.model.collections=this.model.collections.map(g=>({...g,nodeIds:g.nodeIds.filter(id=>!selected.has(id))}));
    for(const node of nodes)delete node.spatialGroupId;
    if(groupId!==null)this.model.collections.push({id:groupId,name:'Collection',description:'',color:'#3b82f6',nodeIds:[...selected]});
    return true;
  }

  beginPointerGesture({button,ctrlKey,space,node,start,before,selection,add,pointerId}){
    if(!finitePoint(start)||!finiteSnapshot(before))return false;
    const kind=gestureIntent({button,ctrlKey,space,onNode:!!node});
    return {kind,start,last:start,node,moved:false,before,selection:[...selection],add:!!add,ctrlRight:kind==='pending-pan',pointerId};
  }

  advancePointerGesture(gesture,point){
    if(!gesture||!finitePoint(point)||!finitePoint(gesture.last)||!finitePoint(gesture.start))return false;
    const wasMoved=gesture.moved,dx=point.x-gesture.last.x,dy=point.y-gesture.last.y,distance=Math.hypot(point.x-gesture.start.x,point.y-gesture.start.y);
    if(!finiteNumber(dx)||!finiteNumber(dy)||!finiteNumber(distance))return false;
    if(distance>5)gesture.moved=true;
    const becamePan=gesture.kind==='pending-pan'&&gesture.moved;
    if(becamePan)gesture.kind='pan';
    gesture.last=point;
    const firstActiveStep=!wasMoved&&gesture.moved&&(gesture.kind==='move'||becamePan);
    return {dx:firstActiveStep?point.x-gesture.start.x:dx,dy:firstActiveStep?point.y-gesture.start.y:dy,becamePan,kind:gesture.kind,moved:gesture.moved};
  }

  finalizeMoveGesture(before,scope=null,{preserveOffsets=false}={}){
    if(!this.canMutateGeometry()||!finiteSnapshot(before))return false;
    if(preserveOffsets){const nodes=this.model.nodes.filter(n=>this.model.selection.has(n.id));if(!nodes.length)return false;if(this.model.snap){const anchor=nodes[0],dx=Math.round(anchor.x/this.model.grid)*this.model.grid-anchor.x,dy=Math.round(anchor.y/this.model.grid)*this.model.grid-anchor.y;if(this.move(nodes.map(n=>n.id),dx,dy,scope)===false)return false;}}else if(this.snapSelection(scope)===false)return false;
    const ids=new Set(before.nodes.filter(node=>!scope||node[scope]===true).map(node=>node.id)),frame=scope?{nodes:before.nodes.filter(node=>ids.has(node.id)),edges:before.edges.filter(edge=>ids.has(edge.source)&&ids.has(edge.target)),camera:before.camera,...(before.collections?{collections:before.collections}:{})}:before,history=this.historyFor(scope);history.history.push(shareReadonlyFrame(clone(frame),history.history.at(-1)));if(scope)history.future=[];else this.model.future=[];
    return true;
  }
}
