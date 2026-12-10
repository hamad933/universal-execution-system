// Canonical paste placement shared by local copy/move and provider-backed moves.
import {allocateStructuredBlockId} from './block-identity.js';
import {sanitizeStructuredInlineHTML} from './sanitization-policy.js';
export function planStructuredClipboardInsertion(blocks,target,fragment,{treeKernel,mutationKernel,clone,occupied,inlinePlacement=null,sanitize=sanitizeStructuredInlineHTML}){
  const cursor=Number(target.index)||0;
  if(!inlinePlacement)return mutationKernel.insertFragment(blocks,{...target,index:cursor},fragment);
  const planned=clone(blocks),{blockId,sourceHtml,prefix,suffix}=inlinePlacement,ref=treeKernel.findRef(planned,blockId);
  if(!ref||typeof prefix!=='string'||typeof suffix!=='string'||!treeKernel.capabilitiesFor(ref.block.type)?.splittable||(ref.parent?.id??null)!==(target.parentId??null)||cursor!==ref.index+1||target.depth!==ref.depth||(sourceHtml!==undefined&&sourceHtml!==(ref.block.html||'')))return {ok:false,code:'INVALID_INLINE_PASTE_TARGET',reason:'Paste target moved'};
  ref.block.html=sanitize(prefix).html;
  if(suffix){
    const nextId=allocateStructuredBlockId(blockId,id=>occupied.has(id));
    const {children,...fields}=ref.block,tail={...fields,id:nextId,html:sanitize(suffix).html};
    ref.array.splice(ref.index+1,0,tail);
  }
  return mutationKernel.insertFragment(planned,{...target,index:cursor},fragment);
}

// Resolve a multi-root selection in a single walk, retaining the issued order.
// A canonical caller must still reject overlapping roots and invalid trees.
export function collectStructuredCutRoots(blocks,roots,treeKernel){
  if(!Array.isArray(roots)||!roots.length)return null;
  if(roots.length===1){const ref=treeKernel.findRef(blocks,roots[0]);return ref?[ref.block]:null;}
  const wanted=new Set(roots);
  if(wanted.size!==roots.length)return null;
  const found=new Map();
  treeKernel.walk(blocks,block=>{
    if(wanted.has(block?.id)){found.set(block.id,block);if(found.size===wanted.size)return false;}
  });
  return found.size===wanted.size?roots.map(id=>found.get(id)):null;
}
