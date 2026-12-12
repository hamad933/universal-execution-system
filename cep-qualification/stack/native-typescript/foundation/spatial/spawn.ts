/** Bounded placement in the current camera's world; independent of array length. */
export function spatialSpawnPosition(view:any,clientPoint?:{x:number;y:number},extraPositions:Record<string,{x:number;y:number}>={}){
 if(!view?.svg||!view.model?.world)return {x:0,y:0};
 const rect=view.svg.getBoundingClientRect(),left=Math.max(0,rect.left),top=Math.max(0,rect.top),right=Math.min(innerWidth,rect.right),bottom=Math.min(innerHeight,rect.bottom);
 const screen=clientPoint||{x:(left+right)/2,y:(top+bottom)/2},point=view.point({clientX:screen.x,clientY:screen.y}),world=view.model.world(point.x,point.y);
 if(!world||![world.x,world.y].every(Number.isFinite))throw Error('SPATIAL_SPAWN_CAMERA_INVALID');
 const corner=(x:number,y:number)=>{const p=view.point({clientX:x,clientY:y});return view.model.world(p.x,p.y);},a=corner(left,top),b=corner(right,bottom),minX=Math.min(a.x,b.x),maxX=Math.max(minX,Math.max(a.x,b.x)-132),minY=Math.min(a.y,b.y),maxY=Math.max(minY,Math.max(a.y,b.y)-62),clamp=(p:any)=>({x:Math.max(minX,Math.min(maxX,p.x)),y:Math.max(minY,Math.min(maxY,p.y))});
 const target=clamp({x:world.x-66,y:world.y-31}),present=new Set(view.model.nodes.map(n=>n.id)),nodes=[...view.model.nodes,...Object.entries(extraPositions).filter(([id])=>!present.has(id)).map(([id,p])=>({id,...p}))];
 const free=(p:any)=>!nodes.some(n=>Math.abs(n.x-p.x)<152&&Math.abs(n.y-p.y)<90);
 if(free(target))return target;
 for(let radius=1;radius<=8;radius++)for(const [dx,dy] of [[1,0],[0,1],[-1,0],[0,-1],[1,1],[-1,1],[-1,-1],[1,-1]]){const p=clamp({x:target.x+dx*radius*160,y:target.y+dy*radius*100});if(free(p))return p;}
 return target;
}

/** One immutable world-space paste destination. Unlike automatic creation, an
 * explicit point is not rounded, clamped, or moved to an unrelated vacant slot. */
export function spatialPasteWorldPoint(view,clientPoint){
 if(!view?.svg?.isConnected||!view.model?.world||!clientPoint||![clientPoint.x,clientPoint.y].every(Number.isFinite))return null;
 const p=view.point({clientX:clientPoint.x,clientY:clientPoint.y}),world=view.model.world(p.x,p.y);
 return world&&[world.x,world.y].every(Number.isFinite)?Object.freeze({x:world.x,y:world.y,exact:true}):null;
}
export function spatialPasteDestination(view,point=null,extraPositions={}){
 if(point&&[point.x,point.y].every(Number.isFinite))return point.exact===true&&Object.isFrozen(point)?point:Object.freeze({x:point.x,y:point.y,exact:true});
 if(!view?.svg?.isConnected||!view.model?.world)return null;
 const fallback=spatialSpawnPosition(view,undefined,extraPositions);
 return Object.freeze({...fallback,exact:false});
}
