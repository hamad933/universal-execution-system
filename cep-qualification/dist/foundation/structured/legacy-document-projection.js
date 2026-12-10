import {cloneStructuredValue} from '../structured.js';

const blockCounts=new WeakMap               ();
export function immutableStructuredBlockCount(blocks               ){
 const cachedCount=blockCounts.get(blocks);
 if(cachedCount!==undefined)return cachedCount;
 const pending=[{blocks,offset:0,count:0}];
 while(pending.length){
  const frame=pending.at(-1) ;
  if(frame.offset===frame.blocks.length){
   if(Object.isFrozen(frame.blocks))blockCounts.set(frame.blocks,frame.count);
   pending.pop();if(!pending.length)return frame.count;
   pending.at(-1) .count+=frame.count;continue;
  }
  const block=frame.blocks[frame.offset++];frame.count++;
  if(!block.children?.length)continue;
  const cached=blockCounts.get(block.children);
  if(cached===undefined)pending.push({blocks:block.children,offset:0,count:0});else frame.count+=cached;
 }
 return 0;
}

/** Legacy chrome owns a detached working projection. Most canonical edits
 * only need title, selection and status; defer a mutable clone until an
 * actual legacy reader or authoring command accesses blocks. */
const ownedBlocks=new WeakMap                                                    ();
export function setLegacyBlocks(owner       ,source               ){
 const existing=ownedBlocks.get(owner);
 if(existing?.source===source&&existing.materialized===undefined)return;
 const state                                            ={source};
 if(!Object.isFrozen(source))state.materialized=cloneStructuredValue(source)         ;
 ownedBlocks.set(owner,state);
 Object.defineProperty(owner,'blocks',{
  configurable:true,enumerable:true,
  get:()=>state.materialized??=cloneStructuredValue(source)         ,
  set:(value      )=>{state.materialized=value;}
 });
}
