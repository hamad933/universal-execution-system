import {firstStrongTextDirection} from '../global/input-direction.js';
/** Visual containers belong to a spatial presentation, never to domain execution. */
export type SpatialCollection={id:string;name:string;color:string;description:string;nodeIds:string[];boundsMode?:'AUTO_FIT_CONTENT'|'MANUAL_BOUNDS';bounds?:{x:number;y:number;width:number;height:number}}; /* Persisted spatial collection shape. */
export const SPATIAL_COLLECTION_COLORS=['#06b6d4','#3b82f6','#14b8a6','#22c55e','#a78bfa','#ec4899','#f59e0b','#eab308','#64748b'];
export function admitSpatialCollections(value:unknown,nodeIds?:Set<string>):SpatialCollection[]{
 if(value===undefined)return [];
 if(!Array.isArray(value))throw Error('SPATIAL_COLLECTIONS_INVALID');
 const groups=new Set<string>(),members=new Set<string>();
 for(const g of value){
  if(!g||typeof g.id!=='string'||!g.id||groups.has(g.id)||typeof g.name!=='string'||!g.name.trim()||typeof g.description!=='string'||!/^#[\da-f]{6}$/i.test(g.color)||!Array.isArray(g.nodeIds))throw Error('SPATIAL_COLLECTION_INVALID');
  groups.add(g.id);
  for(const id of g.nodeIds){if(typeof id!=='string'||!id||members.has(id)||nodeIds&&!nodeIds.has(id))throw Error('SPATIAL_COLLECTION_MEMBER_INVALID');members.add(id);}
  if(g.bounds&&(![g.bounds.x,g.bounds.y,g.bounds.width,g.bounds.height].every(Number.isFinite)||g.bounds.width<80||g.bounds.height<60))throw Error('SPATIAL_COLLECTION_BOUNDS_INVALID');
  if(g.boundsMode!==undefined&&!['AUTO_FIT_CONTENT','MANUAL_BOUNDS'].includes(g.boundsMode)||g.boundsMode==='MANUAL_BOUNDS'&&!g.bounds)throw Error('SPATIAL_COLLECTION_BOUNDS_MODE_INVALID');
 }
 return structuredClone(value);
}
export function spatialCollectionBounds(group:SpatialCollection,nodes:any[],captions?:Map<string,any>,fontScale=1){
 if(group.boundsMode==='MANUAL_BOUNDS'&&group.bounds)return {...group.bounds};
 const ids=new Set(group.nodeIds),members=nodes.filter(n=>ids.has(n.id));
 if(!members.length)return group.bounds||{x:0,y:0,width:240,height:140};
 const boxes=members.map(n=>{const caption=captions?.get(n.id);if(!caption)return {left:n.x,top:n.y,right:n.x+132,bottom:n.y+62};const labelWidth=164*fontScale,left=n.x+caption.x-(caption.anchor==='middle'?labelWidth/2:caption.anchor==='end'?labelWidth:0);return {left:Math.min(n.x,left),top:Math.min(n.y,n.y+caption.y-14*fontScale),right:Math.max(n.x+132,left+labelWidth),bottom:Math.max(n.y+62,n.y+caption.y+20*fontScale)};});
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;for(const b of boxes){left=Math.min(left,b.left);top=Math.min(top,b.top);right=Math.max(right,b.right);bottom=Math.max(bottom,b.bottom);}const x=left-24,y=top-48;return {x,y,width:right-x+24,height:bottom-y+24};
}
/** Nearest unobstructed placement along either world axis for a complete,
 * rigid fragment. Keep members and collection bounds in the same translation. */
export function placeSpatialCollectionFragment(origin,preferred,groups:SpatialCollection[],members,existingGroups:SpatialCollection[],existingNodes){
 let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
 for(const group of groups){
  const box=spatialCollectionBounds(group,members);
  left=Math.min(left,box.x-origin.x);right=Math.max(right,box.x+box.width-origin.x);
  top=Math.min(top,box.y-origin.y);bottom=Math.max(bottom,box.y+box.height-origin.y);
 }
 const margin=28,obstacles=[
  ...existingGroups.map(group=>spatialCollectionBounds(group,existingNodes)),
  ...existingNodes.map(node=>({x:node.x,y:node.y,width:132,height:62}))
 ];
 const intervals=(horizontal:boolean)=>{
  const fixed=horizontal?preferred.y:preferred.x,near=horizontal?top:left,far=horizontal?bottom:right;
  return obstacles.flatMap(box=>{
   const cross=horizontal?box.y:box.x,crossSize=horizontal?box.height:box.width;
   if(fixed+far+margin<=cross||fixed+near-margin>=cross+crossSize)return [];
   const start=horizontal?box.x:box.y,size=horizontal?box.width:box.height;
   return [[start-(horizontal?right:bottom)-margin,start+size-(horizontal?left:top)+margin]];
  }).sort((a,b)=>a[0]-b[0]);
 };
 const candidates:{x:number;y:number}[]=[];
 for(const horizontal of [true,false]){
  const own=horizontal?preferred.x:preferred.y,ranges=intervals(horizontal);
  const merged:number[][]=[];
  for(const [start,end] of ranges){
   const last=merged.at(-1);
   if(last&&start<last[1])last[1]=Math.max(last[1],end);
   else merged.push([start,end]);
  }
  const blocked=merged.find(([start,end])=>own>start&&own<end);
  if(!blocked)return preferred;
  for(const next of blocked)candidates.push(horizontal?{x:next,y:preferred.y}:{x:preferred.x,y:next});
 }
 return candidates.reduce((best,next)=>Math.hypot(next.x-preferred.x,next.y-preferred.y)<Math.hypot(best.x-preferred.x,best.y-preferred.y)?next:best);
}
/** Same typed mutation for menu, keyboard and pointer membership routes. */
export function mutateSpatialMembership(model:any,{nodeIds,collectionId=null}:any){
 const ids=new Set<string>(nodeIds),target=collectionId===null?null:model.collections.find(g=>g.id===collectionId);
 if(!ids.size||collectionId!==null&&!target)throw Error('SPATIAL_COLLECTION_TARGET_STALE');
 if([...ids].some(id=>!model.nodes.some(n=>n.id===id&&!n.locked)))throw Error('SPATIAL_COLLECTION_MEMBER_INVALID');
 model.collections=model.collections.map(g=>{const next=g.id===collectionId?[...new Set([...g.nodeIds,...ids])]:g.nodeIds.filter(id=>!ids.has(id));if(next.length===g.nodeIds.length&&next.every((id,index)=>id===g.nodeIds[index]))return g;const updated={...g,nodeIds:next,boundsMode:'AUTO_FIT_CONTENT'};updated.bounds=spatialCollectionBounds(updated,model.nodes);return updated;});
 return {ok:true,nodeIds:[...ids],collectionId};
}
export function resizeSpatialCollection(model:any,{collectionId,bounds}:any){
 const group=model.collections.find(g=>g.id===collectionId);if(!group)throw Error('SPATIAL_COLLECTION_TARGET_STALE');
 const candidate={...group,boundsMode:'MANUAL_BOUNDS',bounds:{...bounds}};admitSpatialCollections([candidate],new Set<string>(model.nodes.map(n=>n.id)));
 if(bounds.width>100000||bounds.height>100000)throw Error('SPATIAL_COLLECTION_BOUNDS_INVALID');Object.assign(group,candidate);return {ok:true,collectionId,bounds:{...bounds}};
}
const esc=(v:any)=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderSpatialCollections(groups:SpatialCollection[],nodes:any[],readOnly=false,dropTarget:string|null=null,{captions=null,fontScale=1,instanceId='spatial',selectedId=null,selectedIds=new Set()}:any={}){
 return [...groups.filter(g=>g.id!==selectedId),...groups.filter(g=>g.id===selectedId)].map((g,index)=>{const b=spatialCollectionBounds(g,nodes,captions,fontScale),clip=instanceId+'-collection-clip-'+index,segments=Array.from(new Intl.Segmenter('und',{granularity:'grapheme'}).segment(g.name),part=>part.segment),limit=Math.max(5,Math.floor((b.width-48)/7.5)),name=segments.length>limit?segments.slice(0,limit-1).join('')+'…':g.name;return `<g class="spatial-collection" data-spatial-collection="${esc(g.id)}" data-selected="${selectedId===g.id||selectedIds.has(g.id)}" data-drop-target="${dropTarget===g.id}" style="--collection-color:${g.color}"><title>${esc(g.name)}</title><clipPath id="${clip}"><rect x="${b.x+12}" y="${b.y+2}" width="${Math.max(1,b.width-24)}" height="28"/></clipPath><rect class="collection-boundary" x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="18" fill="${g.color}" fill-opacity=".09" stroke="${g.color}" stroke-width="1.5" vector-effect="non-scaling-stroke" pointer-events="none"/><g data-collection-header="${esc(g.id)}" role="button" tabindex="0" aria-label="${esc(g.name)} (${g.nodeIds.length})" aria-pressed="${selectedId===g.id||selectedIds.has(g.id)}" aria-disabled="${readOnly}" style="cursor:${readOnly?'default':'move'}"><rect x="${b.x}" y="${b.y}" width="${b.width}" height="30" rx="12" fill="${g.color}" fill-opacity=".2"/><text clip-path="url(#${clip})" x="${b.x+b.width/2}" y="${b.y+21}" text-anchor="middle" fill="var(--text)" font-size="13" font-weight="600" direction="${firstStrongTextDirection(g.name)||'ltr'}">${esc(name)} · ${g.nodeIds.length}</text></g>${readOnly||selectedId!==g.id?'':[['n',.5,0],['s',.5,1],['e',1,.5],['w',0,.5],['ne',1,0],['nw',0,0],['se',1,1],['sw',0,1]].map(([edge,x,y])=>`<rect data-collection-resize="${edge}" data-collection-id="${esc(g.id)}" role="button" tabindex="0" aria-label="${esc(g.name)} ${edge} resize" x="${b.x+Number(x)*b.width-5}" y="${b.y+Number(y)*b.height-5}" width="10" height="10" fill="${g.color}" stroke="var(--text)" vector-effect="non-scaling-stroke" style="cursor:${edge}-resize"/>`).join('')}</g>`}).join('');
}

/** Resize affordances must stay above graph nodes, labels and overlapping groups. */
export function raiseSpatialCollectionHandles(svg:any){const world=svg.querySelector('[data-spatial-world]')||svg.querySelector('[data-path-world]');if(world){for(const header of svg.querySelectorAll('[data-collection-header]'))world.append(header);for(const handle of svg.querySelectorAll('[data-collection-resize]'))world.append(handle);}}

/** Spatial paste translates the complete fragment rigidly from its actual
 * top-left world-space bounds. Group bounds participate even with members. */
export function spatialPasteOrigin(nodes=[],groups=[]){
 let x=Infinity,y=Infinity,count=0;
 const include=p=>{if(!Number.isFinite(p.x)||!Number.isFinite(p.y))throw Error('SPATIAL_PASTE_GEOMETRY_INVALID');x=Math.min(x,p.x);y=Math.min(y,p.y);count++;};
 for(const node of nodes)include(node);
 for(const group of groups)include(spatialCollectionBounds(group,nodes));
 return count?{x,y}:{x:0,y:0};
}
export function spatialPasteTranslation(nodes,groups,preferred,obstacles=null){
 const origin=spatialPasteOrigin(nodes,groups);
 const point=preferred||origin;
 if(![point.x,point.y].every(Number.isFinite))throw Error('SPATIAL_PASTE_GEOMETRY_INVALID');
 // Vacant-slot planning is a fallback policy only. Explicit placement may
 // overlap in a free spatial view; semantic ownership/lock fences remain.
 const anchor=point.exact!==true&&groups.length&&obstacles?placeSpatialCollectionFragment(origin,point,groups,nodes,obstacles.groups,obstacles.nodes):point;
 return {origin,anchor,dx:anchor.x-origin.x,dy:anchor.y-origin.y};
}
