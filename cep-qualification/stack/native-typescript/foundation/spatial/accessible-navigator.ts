export const SPATIAL_ACCESSIBLE_NAVIGATOR_CONTRACT=Object.freeze({id:'SpatialAccessibleNavigator',version:'1.0.0',owner:'SpatialSelectionNavigationKernel'});
const DIRECTIONS=Object.freeze({left:[-1,0],right:[1,0],up:[0,-1],down:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]});

import type {SpatialProjectionDescriptor,SpatialNeighborPolicy} from './selection-kernel.js';
export class SpatialAccessibleNavigator {
  descriptor:SpatialProjectionDescriptor;
  private indexById=new Map<string,number>();
  policy:SpatialNeighborPolicy;
  constructor(descriptor,policy){this.setDescriptor(descriptor);this.policy=policy;}
  setDescriptor(descriptor){this.descriptor=descriptor;this.indexById=new Map(descriptor.order.map((id,index)=>[id,index]));return this;}
  setPolicy(policy){this.policy=policy;return this;}
  index(id){return this.indexById.get(id)??-1;}
  linear(currentId,delta){const order=this.descriptor.order;if(!order.length)return null;const current=this.index(currentId);const start=current<0?0:current;return order[Math.max(0,Math.min(order.length-1,start+delta))];}
  first(){return this.descriptor.order[0]||null;}
  last(){return this.descriptor.order.at(-1)||null;}
  neighbor(currentId,direction){const vector=DIRECTIONS[direction],order=this.descriptor.order;if(!vector||!order.length)return {targetId:currentId||order[0]||null,reason:'INVALID_DIRECTION'};const current=this.indexById.has(currentId)?currentId:order[0],origin=this.descriptor.points[current];if(!origin)return {targetId:current,reason:'NO_ORIGIN'};let candidate=null;
    const compare=(a,b)=>a.score-b.score||a.forward-b.forward||a.side-b.side||a.distance-b.distance||(this.policy.tieBreak==='reverse-canonical'?b.canonicalIndex-a.canonicalIndex:a.canonicalIndex-b.canonicalIndex);
    for(let canonicalIndex=0;canonicalIndex<order.length;canonicalIndex++){const id=order[canonicalIndex],point=this.descriptor.points[id];if(id===current||!point)continue;const dx=point.x-origin.x,dy=point.y-origin.y,forward=dx*vector[0]+dy*vector[1];if(forward<=0)continue;const side=Math.abs(dx*vector[1]-dy*vector[0]),distance=Math.hypot(dx,dy),score=forward+side*this.policy.sideWeight,next={id,forward,side,distance,canonicalIndex,score};if(!candidate||compare(next,candidate)<0)candidate=next;}
    if(candidate)return {targetId:candidate.id,reason:'GEOMETRIC_NEIGHBOR',candidate};
    if(this.policy.noNeighbor==='wrap-canonical'){const sign=vector[0]+vector[1];return {targetId:sign>=0?order[0]:order.at(-1),reason:'WRAP_CANONICAL'};}
    return {targetId:current,reason:'STAY'};
  }
}
