import {SpatialFocusContract,SPATIAL_FOCUS_CONTRACT} from './focus-contract.js';

export type SpatialProjectionDescriptor = Readonly<{id:string;owner:string;activeMode:string;order:readonly string[];points:Readonly<Record<string,{x:number;y:number}>>}>;
export type SpatialNeighborPolicy = {id:string;revision:string;sideWeight:number;tieBreak:string;noNeighbor:string};
export type SpatialSelectedRef={kind:'node'|'edge'|'collection';id:string};
/** Rectangle/Bezier selection uses renderer control points, never an edge's
 * enclosing rectangle as a proxy for the visible curve. */
export function spatialCurveIntersectsRect(points:{x:number;y:number}[],rect:{x:number;y:number;width:number;height:number},tolerance=0){
 const left=rect.x-tolerance,right=rect.x+rect.width+tolerance,top=rect.y-tolerance,bottom=rect.y+rect.height+tolerance;
 const hit=(p,depth=0)=>{const xs=p.map(v=>v.x),ys=p.map(v=>v.y),x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys);if(x2<left||x1>right||y2<top||y1>bottom)return false;if(x1>=left&&x2<=right&&y1>=top&&y2<=bottom)return true;if(depth>=18||Math.max(x2-x1,y2-y1)<.05)return true;const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2}),a=mid(p[0],p[1]),b=mid(p[1],p[2]),c=mid(p[2],p[3]),d=mid(a,b),e=mid(b,c),f=mid(d,e);return hit([p[0],a,d,f],depth+1)||hit([f,e,c,p[3]],depth+1);};return points.length===4&&hit(points);
}
import {SpatialAccessibleNavigator,SPATIAL_ACCESSIBLE_NAVIGATOR_CONTRACT} from './accessible-navigator.js';

export const SPATIAL_SELECTION_OWNER_ID='SpatialSelectionNavigationKernel';
export const SPATIAL_SELECTION_CONTRACT=Object.freeze({id:'SpatialSelectionNavigationKernel',version:'1.0.0',owner:SPATIAL_SELECTION_OWNER_ID,receiptSchema:'SpatialSelectionReceipt@1'});
export const SPATIAL_NEIGHBOR_POLICY=Object.freeze({id:'SpatialNeighborPolicy',revision:'FW-C-NEIGHBOR-01',sideWeight:.45,tieBreak:'canonical-order',noNeighbor:'stay'});

function unique(values){return [...new Set(values)];}
function canonicalIds(ids,order,known){const requested=unique(ids);for(const id of requested)if(!known.has(id))throw Error('UNKNOWN_SPATIAL_ENDPOINT:'+id);if(requested.length<2)return requested;const selected=new Set(requested);return order.filter(id=>selected.has(id));}
export function createSpatialProjectionDescriptor(nodes,{id='spatial-projection',owner='SpatialFamilyProjection',activeMode='author',point=(node)=>({x:Number(node.x||0)+66,y:Number(node.y||0)+31}),previous=null as SpatialProjectionDescriptor|null}={}){
 if(previous?.id===id&&previous.owner===owner&&previous.activeMode===activeMode&&previous.order.length===nodes.length&&nodes.every((node,index)=>{
  const identity=String(node.id);
  if(identity!==previous.order[index])return false;
  const next=point(node),prior=previous.points[identity];
  return Object.is(Number(next.x),prior.x)&&Object.is(Number(next.y),prior.y);
 }))return previous;
 const records=nodes.map(node=>({id:String(node.id),point:point(node)})),order=records.map(record=>record.id);
 if(new Set(order).size!==order.length)throw Error('DUPLICATE_SPATIAL_OBJECT_ID');
 const points=Object.fromEntries(records.map(record=>[record.id,{x:Number(record.point.x),y:Number(record.point.y)}]));
 return Object.freeze({id,owner,activeMode,order:Object.freeze([...order]),points:Object.freeze(points)});
}

class KernelSelectionSet extends Set<string> {
  kernel:SpatialSelectionNavigationKernel;internal:boolean;
  constructor(kernel){super();this.kernel=kernel;this.internal=false;}
  _replace(ids){this.internal=true;super.clear();for(const id of ids)super.add(id);this.internal=false;return this;}
  add(id){if(this.internal)return super.add(id);this.kernel.add(id,{source:'compat-set.add'});return this;}
  delete(id){if(this.internal)return super.delete(id);const had=this.has(id);if(had)this.kernel.remove(id,{source:'compat-set.delete'});return had;}
  clear(){if(this.internal)return super.clear();this.kernel.clear({source:'compat-set.clear'});}
}

export class SpatialSelectionNavigationKernel {
  private knownIds=new Set<string>();
  hasNode(id:string){return this.knownIds.has(id);}
  private typedProjection=new Map<string,SpatialSelectedRef>();
  private auxiliarySelected=new Map<string,SpatialSelectedRef>();
  private typedAnchor:string|null=null;private typedFocus:string|null=null;
  private typedKey(ref:SpatialSelectedRef){return JSON.stringify([ref.kind,ref.id]);}
  selectedRefs():SpatialSelectedRef[]{return [...this.selected].map(id=>({kind:'node' as const,id})).concat([...this.auxiliarySelected.values()] as any);}
  restoreTransientReceipt(receipt:any,{source='projection-remount'}={}){
    const known=(ref:any)=>ref&&typeof ref.id==='string'&&(ref.kind==='node'?this.knownIds.has(ref.id):this.typedProjection.has(this.typedKey(ref))),validKey=(key:any)=>{try{return typeof key==='string'&&known((([kind,id])=>({kind,id}))(JSON.parse(key)));}catch{return false;}};
    const refs=(receipt?.selectedRefs||[]).filter(known);this.projectTyped(refs,{source,anchor:false,focus:false,typedAnchor:validKey(receipt?.typedAnchor)?receipt.typedAnchor:null,typedFocus:validKey(receipt?.typedFocus)?receipt.typedFocus:null});
    if(this.knownIds.has(receipt?.focusId))this.focusContract.focus(receipt.focusId,this.descriptor.order);if(this.knownIds.has(receipt?.anchorId))this.focusContract.anchor(receipt.anchorId,this.descriptor.order);return this.receipt(source);
  }
  setTypedProjection(refs:SpatialSelectedRef[]=[]){
    const previous=[...this.typedProjection.values()],unchanged=refs.length===previous.length&&refs.every((ref,index)=>ref.kind===previous[index].kind&&ref.id===previous[index].id);
    if(!unchanged){const next=new Map<string,SpatialSelectedRef>();for(const ref of refs){if(!['edge','collection'].includes(ref.kind)||!ref.id)throw Error('INVALID_SPATIAL_TYPED_ENDPOINT');const key=this.typedKey(ref);if(next.has(key))throw Error('DUPLICATE_SPATIAL_TYPED_ENDPOINT');next.set(key,Object.freeze({...ref}));}this.typedProjection=next;for(const key of this.auxiliarySelected.keys())if(!next.has(key))this.auxiliarySelected.delete(key);}
    // Paint-only updates retain the admitted typed index. Node projection can
    // still change independently, so reconcile anchors against both owners.
    const known=(key:string)=>{const [kind,id]=JSON.parse(key);return kind==='node'?this.knownIds.has(id):this.typedProjection.has(key);};
    if(this.typedAnchor&&!known(this.typedAnchor))this.typedAnchor=null;if(this.typedFocus&&!known(this.typedFocus))this.typedFocus=null;
  }
  projectTyped(refs:SpatialSelectedRef[],{source='typed-projection',anchor=true,focus=true,typedAnchor=undefined,typedFocus=undefined}:{source?:string;anchor?:boolean;focus?:boolean;typedAnchor?:string|null;typedFocus?:string|null}={}){const known=new Map([...this.descriptor.order.map(id=>{const ref:SpatialSelectedRef={kind:'node',id};return [this.typedKey(ref),ref] as const;}),...this.typedProjection]),requested=new Set(refs.map(ref=>this.typedKey(ref)));for(const key of [...requested,...[typedAnchor,typedFocus].filter(key=>key!==undefined&&key!==null)])if(!known.has(key))throw Error('UNKNOWN_SPATIAL_TYPED_ENDPOINT:'+key);const ordered=[...known].filter(([key])=>requested.has(key));this.replace(ordered.filter(([,ref])=>ref.kind==='node').map(([,ref])=>ref.id),{source,anchor:false,focus:false,preserveTyped:true});this.auxiliarySelected=new Map(ordered.filter(([,ref])=>ref.kind!=='node'));if(typedAnchor!==undefined)this.typedAnchor=typedAnchor;else if(anchor)this.typedAnchor=ordered[0]?.[0]||null;if(typedFocus!==undefined)this.typedFocus=typedFocus;else if(focus)this.typedFocus=ordered.at(-1)?.[0]||null;return this.receipt(source);}
  selectTyped(ref:SpatialSelectedRef,{toggle=false,range=false,union=false,source='typed-select'}={}){const order=[...this.descriptor.order.map(id=>({kind:'node' as const,id})),...this.typedProjection.values()],keys=order.map(item=>this.typedKey(item)),target=this.typedKey(ref),end=keys.indexOf(target);if(end<0)throw Error('UNKNOWN_SPATIAL_TYPED_ENDPOINT:'+target);const selected=this.selectedRefs(),selectedKeys=new Set(selected.map(item=>this.typedKey(item))),anchor=this.typedAnchor||this.typedKey({kind:'node',id:this.focusContract.anchorId||this.focusContract.focusId||ref.id}),start=Math.max(0,keys.indexOf(anchor));let refs:SpatialSelectedRef[];if(range)refs=union?[...selected,...order.slice(Math.min(start,end),Math.max(start,end)+1)]:order.slice(Math.min(start,end),Math.max(start,end)+1);else if(toggle)refs=selectedKeys.has(target)?selected.filter(item=>this.typedKey(item)!==target):[...selected,ref];else refs=[ref];this.projectTyped(refs,{source,anchor:false,focus:false});if(!range&&!toggle||!this.typedAnchor){this.typedAnchor=target;if(ref.kind==='node')this.focusContract.anchor(ref.id,this.descriptor.order);}this.typedFocus=target;if(ref.kind==='node')this.focusContract.focus(ref.id,this.descriptor.order);return this.receipt(source);}
  ownerId:string;contract:typeof SPATIAL_SELECTION_CONTRACT;policy:SpatialNeighborPolicy;
  focusContract:SpatialFocusContract;selected:KernelSelectionSet;revision:number;lastAction:string;
  descriptor:SpatialProjectionDescriptor;navigator:SpatialAccessibleNavigator;
  constructor(descriptor,policy=SPATIAL_NEIGHBOR_POLICY){this.ownerId=SPATIAL_SELECTION_OWNER_ID;this.contract=SPATIAL_SELECTION_CONTRACT;this.policy=policy;this.focusContract=new SpatialFocusContract();this.selected=new KernelSelectionSet(this);this.revision=0;this.lastAction='initialize';this.setDescriptor(descriptor,{emit:false});}
  setDescriptor(descriptor,{emit=true}={}){if(!descriptor?.order||!descriptor?.points)throw Error('SPATIAL_PROJECTION_DESCRIPTOR_REQUIRED');this.descriptor=descriptor;this.knownIds=new Set(descriptor.order);const kept=[...this.selected].filter(id=>this.knownIds.has(id));this.selected._replace(canonicalIds(kept,descriptor.order,this.knownIds));this.focusContract.reconcile(descriptor.order,[...this.selected]);this.navigator=new SpatialAccessibleNavigator(descriptor,this.policy);if(emit)this.touch('projection-reconcile');return this.receipt('projection-reconcile');}
  setPolicy(policy){this.policy=policy;this.navigator.setPolicy(policy);return this;}
  touch(action){this.lastAction=action;this.revision++;return this.receipt(action);}
  assertKnown(id){if(!this.knownIds.has(id))throw Error('UNKNOWN_SPATIAL_ENDPOINT:'+id);return id;}
  replace(ids,{focus=true,anchor=true,source='replace',preserveTyped=false}={}){const ordered=canonicalIds(ids,this.descriptor.order,this.knownIds);this.selected._replace(ordered);if(!preserveTyped)this.auxiliarySelected.clear();if(ordered.length){if(focus){this.focusContract.focus(ordered.at(-1),this.descriptor.order);this.typedFocus=this.typedKey({kind:'node',id:ordered.at(-1)});}if(anchor){this.focusContract.anchor(ordered[0],this.descriptor.order);this.typedAnchor=this.typedKey({kind:'node',id:ordered[0]});}}else this.focusContract.reconcile(this.descriptor.order,[]);return this.touch(source);}
  add(id,{focus=true,anchor=false,source='add'}={}){this.assertKnown(id);const ordered=canonicalIds([...this.selected,id],this.descriptor.order,this.knownIds);this.selected._replace(ordered);if(focus)this.focusContract.focus(id,this.descriptor.order);if(anchor||!this.focusContract.anchorId)this.focusContract.anchor(id,this.descriptor.order);return this.touch(source);}
  remove(id,{source='remove'}={}){this.assertKnown(id);const ordered=[...this.selected].filter(item=>item!==id);this.selected._replace(ordered);this.focusContract.reconcile(this.descriptor.order,ordered);return this.touch(source);}
  toggle(id,{source='toggle'}={}){this.assertKnown(id);if(this.selected.has(id))return this.remove(id,{source});return this.add(id,{focus:true,anchor:!this.selected.size,source});}
  range(id,{union=false,source='range'}={}){this.assertKnown(id);const order=this.descriptor.order,anchor=this.focusContract.anchorId||this.focusContract.focusId||id,start=order.indexOf(anchor),end=order.indexOf(id),ids=order.slice(Math.min(start,end),Math.max(start,end)+1);if(!this.focusContract.anchorId)this.focusContract.anchor(anchor,order);this.replace(union?[...this.selected,...ids]:ids,{focus:false,anchor:false,source});this.focusContract.focus(id,order);return this.receipt(source);}
  clear({source='clear'}={}){this.selected._replace([]);this.auxiliarySelected.clear();this.typedAnchor=null;this.typedFocus=null;this.focusContract.reconcile(this.descriptor.order,[]);return this.touch(source);}
  project(ids,{mode='replace',source='projection'}={}){if(mode==='replace')return this.replace(ids,{source});if(mode==='add'){const ordered=canonicalIds([...this.selected,...ids],this.descriptor.order,this.knownIds);return this.replace(ordered,{source,focus:false,anchor:false});}if(mode==='toggle'){for(const id of ids)this.toggle(id,{source});return this.receipt(source);}throw Error('UNKNOWN_SPATIAL_SELECTION_MODE:'+mode);}
  focus(id,{source='focus'}={}){this.assertKnown(id);this.focusContract.focus(id,this.descriptor.order);return this.touch(source);}
  focusNext({extend=false,source='keyboard-next'}={}){return this.focusLinear(1,{extend,source});}
  focusPrevious({extend=false,source='keyboard-previous'}={}){return this.focusLinear(-1,{extend,source});}
  focusLinear(delta,{extend=false,source='keyboard-linear'}={}){const targetId=this.navigator.linear(this.focusContract.focusId,delta);if(targetId===null)return this.receipt(source);this.focusContract.focus(targetId,this.descriptor.order);if(extend)this.add(targetId,{focus:false,source});else this.touch(source);return this.receipt(source,{targetId,navigation:'linear'});}
  focusNeighbor(direction,{extend=false,source='keyboard-neighbor'}={}){const before=this.focusContract.focusId,result=this.navigator.neighbor(before,direction),targetId=result.targetId;this.focusContract.focus(targetId,this.descriptor.order);if(extend)this.add(targetId,{focus:false,source});else this.touch(source);return this.receipt(source,{targetId,fromId:before,direction,navigation:result.reason,policyRevision:this.policy.revision});}
  first({source='keyboard-first'}={}){const targetId=this.navigator.first();if(targetId!==null){this.focusContract.focus(targetId,this.descriptor.order);this.touch(source);}return this.receipt(source,{targetId,navigation:'first'});}
  last({source='keyboard-last'}={}){const targetId=this.navigator.last();if(targetId!==null){this.focusContract.focus(targetId,this.descriptor.order);this.touch(source);}return this.receipt(source,{targetId,navigation:'last'});}
  reconcile(nodesOrDescriptor){const descriptor=Array.isArray(nodesOrDescriptor)?createSpatialProjectionDescriptor(nodesOrDescriptor,{id:this.descriptor.id,owner:this.descriptor.owner,activeMode:this.descriptor.activeMode}):nodesOrDescriptor;return this.setDescriptor(descriptor,{emit:false});}
  receipt(action=this.lastAction,extra:{targetId?:string|null;[key:string]:unknown}={}){const selectedIds=[...this.selected],selectedRefs=this.selectedRefs().map(ref=>Object.freeze({...ref}));return Object.freeze({schema:this.contract.receiptSchema,ownerId:this.ownerId,contractVersion:this.contract.version,projectionId:this.descriptor.id,projectionOwner:this.descriptor.owner,activeMode:this.descriptor.activeMode,policyRevision:this.policy.revision,revision:this.revision,action,selectedIds:Object.freeze([...selectedIds]),selectionCount:selectedIds.length,selectedRefs:Object.freeze(selectedRefs),typedSelectionCount:selectedRefs.length,typedAnchor:this.typedAnchor,typedFocus:this.typedFocus,focusId:this.focusContract.focusId,anchorId:this.focusContract.anchorId,...extra});}
  descriptorReceipt(){return this.receipt('descriptor');}
}

export const SPATIAL_SELECTION_SUBCONTRACTS=Object.freeze({focus:SPATIAL_FOCUS_CONTRACT,accessibleNavigator:SPATIAL_ACCESSIBLE_NAVIGATOR_CONTRACT});
