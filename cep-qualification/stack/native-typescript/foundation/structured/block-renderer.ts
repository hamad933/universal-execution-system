import type {StructuredTreeKernel} from '../structured.js';
import {STRUCTURED_TREE_KERNEL} from '../structured.js';
import {InputDirectionResolver} from '../global/input-direction.js';
import {StructuredRichContentOwner} from './rich-content.js';

const clone=value=>structuredClone(value);
const escapePlain=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

export const STRUCTURED_BLOCK_RENDERER_CONTRACT=Object.freeze({
  id:'StructuredBlockRenderer',
  version:'1.0.1',
  compatibility:'SEMVER',
  owner:'Structured Surface Presentation',
  policyRevision:'structured-block-renderer-w5a-r3',
  canonicalTruthOwnership:false
});

const policyState={blockGapPx:8,indentUnitPx:20};
export const structuredBlockRendererPresentationPolicy=()=>Object.freeze({
  revision:STRUCTURED_BLOCK_RENDERER_CONTRACT.policyRevision,
  blockGapPx:policyState.blockGapPx,
  indentUnitPx:policyState.indentUnitPx
});
export function setStructuredBlockRendererPresentationPolicy(patch={}){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('INVALID_STRUCTURED_RENDERER_POLICY_PATCH');
  const previous={blockGapPx:policyState.blockGapPx,indentUnitPx:policyState.indentUnitPx};
  const proposed={...previous};
  if('blockGapPx' in patch){const value=patch.blockGapPx;if(typeof value!=='number'||!Number.isFinite(value))throw Error('INVALID_STRUCTURED_RENDERER_BLOCK_GAP_TYPE');if(value<0||value>96)throw Error('INVALID_STRUCTURED_RENDERER_BLOCK_GAP');proposed.blockGapPx=value;}
  if('indentUnitPx' in patch){const value=patch.indentUnitPx;if(typeof value!=='number'||!Number.isFinite(value))throw Error('INVALID_STRUCTURED_RENDERER_INDENT_UNIT_TYPE');if(value<0||value>120)throw Error('INVALID_STRUCTURED_RENDERER_INDENT_UNIT');proposed.indentUnitPx=value;}
  policyState.blockGapPx=proposed.blockGapPx;policyState.indentUnitPx=proposed.indentUnitPx;
  const current=structuredBlockRendererPresentationPolicy();
  return Object.freeze({previous:Object.freeze(previous),current,revert(){policyState.blockGapPx=previous.blockGapPx;policyState.indentUnitPx=previous.indentUnitPx;return structuredBlockRendererPresentationPolicy();}});
}

const selectedSet=selection=>new Set([...(selection?.blockIds||[]),...(selection?.coveredBlockIds||[])]);

/**
 * Presentation-only Structured renderer. It reads canonical block identity and delegates
 * rich content and direction projection to the already accepted owners.
 */
export class StructuredBlockRenderer{
 owner:string;contract:typeof STRUCTURED_BLOCK_RENDERER_CONTRACT;treeKernel:StructuredTreeKernel;richContentOwner:StructuredRichContentOwner;
  constructor({treeKernel,richContentOwner}:{treeKernel?:StructuredTreeKernel;richContentOwner?:StructuredRichContentOwner}={}){
    if(treeKernel!==STRUCTURED_TREE_KERNEL)throw Error('CANONICAL_STRUCTURED_TREE_KERNEL_REQUIRED');
    if(!(richContentOwner instanceof StructuredRichContentOwner)||!(richContentOwner.directionResolver instanceof InputDirectionResolver)||richContentOwner.directionAdapter?.resolver!==richContentOwner.directionResolver)throw Error('CANONICAL_STRUCTURED_RICH_CONTENT_OWNER_REQUIRED');
    this.owner='StructuredBlockRenderer';this.contract=STRUCTURED_BLOCK_RENDERER_CONTRACT;this.treeKernel=treeKernel;this.richContentOwner=richContentOwner;
  }
  descriptor(){return {owner:this.owner,contract:this.contract,canonicalTruthOwnership:false,treeOwner:this.treeKernel.owner,richContentOwner:this.richContentOwner.owner,directionOwner:this.richContentOwner.directionResolver.owner,policy:structuredBlockRendererPresentationPolicy()};}
  _richProjection(block,options={}){
    if(block.type!=='toggle')return this.richContentOwner.projectBlock(block,options);
    const hasRich=block.titleHtml!==undefined&&block.titleHtml!==null;
    const html=hasRich?String(block.titleHtml):escapePlain(block.title??'');
    const projected=this.richContentOwner.projectBlock({...block,html},options);
    return {...projected,copyText:String(block.title??projected.copyText??''),contentSource:hasRich?'titleHtml':'title'};
  }
  project(document,{mode='read',selection=null,surface='structured',fallbackDirection=null}={}){
    if(!document?.id||!Array.isArray(document.blocks))throw Error('STRUCTURED_RENDER_DOCUMENT_REQUIRED');
    if(!['read','edit'].includes(mode))throw Error('INVALID_STRUCTURED_SURFACE_MODE');
    const validation=this.treeKernel.validate(document.blocks);if(!validation.ok)throw Error(`INVALID_STRUCTURED_TREE:${validation.issues[0]?.code||'UNKNOWN'}`);
    const selected=selectedSet(selection),policy=structuredBlockRendererPresentationPolicy();
    const renderNode=(block,index,parentId,depth,parentPath:string[])=>{
      const canonicalPath=[...parentPath,block.id];
      const rich=this._richProjection(block,{fallbackDirection});
      const isToggle=block.type==='toggle',open=block.open!==false,align=['start','center','end'].includes(block.align)?block.align:'start',background=['none','soft'].includes(block.bg??block.background)?(block.bg??block.background):'none';
      const node={
        owner:this.owner,
        canonicalTruthOwnership:false,
        canonicalBlockId:block.id,
        documentId:document.id,
        type:block.type,
        tableBlock:block.type==='table'?block:null,imageBlock:block.type==='image'?block:null,
        parentBlockId:parentId,
        depth,
        index,
        canonicalPath,
        mode,
        editable:mode==='edit',
        selected:selected.has(block.id),
        isToggle,
        open,
        collapsed:isToggle&&!open,
        childrenVisible:!isToggle||open,
        align,
        background,
        direction:rich.direction,
        directionOwner:rich.directionResolution?.owner||this.richContentOwner.directionResolver.owner,
        richContentOwner:rich.owner,
        contentSource:('contentSource' in rich?rich.contentSource:null)||(block.type==='code'?'codeText':'html'),
        html:rich.html,
        copyText:block.image?[block.image.alt,block.image.caption].filter(Boolean).join(' '):rich.copyText,
        presentation:Object.freeze({blockGapPx:policy.blockGapPx,indentPx:depth*policy.indentUnitPx,policyRevision:policy.revision,align,background,childrenVisible:!isToggle||open}),
        children:[]
      };
      return Object.freeze(node);
    };
    const blocks=[];
    const pending=[{source:document.blocks,target:blocks,parentId:null,depth:0,path:[]}];
    let blockCount=0;
    while(pending.length){
      const {source,target,parentId,depth,path}=pending.pop()!;
      for(const [index,block] of source.entries()){
        const projected=renderNode(block,index,parentId,depth,path);
        target.push(projected);blockCount++;
        if(block.children?.length)pending.push({source:block.children,target:projected.children,parentId:block.id,depth:depth+1,path:projected.canonicalPath});
      }
    }
    return Object.freeze({
      owner:this.owner,
      contract:this.contract,
      canonicalTruthOwnership:false,
      documentId:document.id,
      revision:document.revision??null,
      surface,
      mode,
      policy,
      treeOwner:this.treeKernel.owner,
      richContentOwner:this.richContentOwner.owner,
      directionOwner:this.richContentOwner.directionResolver.owner,
      blockCount,
      blocks:Object.freeze(blocks)
    });
  }
  flatten(projection){
    const rows=[],stack=[{nodes:projection?.blocks||[],index:0}];
    while(stack.length){
      const frame=stack.at(-1);
      if(frame.index===frame.nodes.length){stack.pop();continue;}
      const node=frame.nodes[frame.index++];
      rows.push(node);
      if(node.children?.length)stack.push({nodes:node.children,index:0});
    }
    return rows;
  }
  find(projection,blockId){return this.flatten(projection).find(node=>node.canonicalBlockId===blockId)||null;}
}
