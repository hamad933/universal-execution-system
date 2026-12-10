import {CollectionMarqueeInteractionBridge} from '../collection/collection-marquee-bridge.js';
import {inlineText,inlineOffset,inlinePoint} from './inline-position.js';
export class StructuredSelectionDOMBridge {
  owner:string;authority:string;
  constructor(){this.owner='StructuredSelectionDOMBridge';this.authority='PROJECTION_ONLY';}
  descriptorFromDOMSelection(selection:Selection|null,{surfaceRoot=null,includeCollapsed=false}:{surfaceRoot?:Element|null;includeCollapsed?:boolean}={}){
    if(!selection||!selection.rangeCount||(!includeCollapsed&&selection.isCollapsed))return null;
    const elementFor=node=>{const element=node?.nodeType===1?node:node?.parentElement;return element?.closest?.('.blockbody[data-editable-block],.toggle-title[data-editable-block]')||null};
    const anchorElement=elementFor(selection.anchorNode),focusElement=elementFor(selection.focusNode);
    if(!anchorElement||anchorElement!==focusElement||(surfaceRoot&&!surfaceRoot.contains(anchorElement)))return null;
    const row=anchorElement.closest('.block'),blockId=row?.dataset.blockId;if(!blockId)return null;
    const logicalOffset=(container,offset)=>{try{
      if(container!==anchorElement&&!anchorElement.contains(container))return null;
      return inlineOffset(anchorElement,container,offset);
    }catch{return null}};
    const anchorOffset=logicalOffset(selection.anchorNode,selection.anchorOffset),focusOffset=logicalOffset(selection.focusNode,selection.focusOffset);
    if(anchorOffset==null||focusOffset==null)return null;
    return {blockId,anchorOffset,focusOffset,start:Math.min(anchorOffset,focusOffset),end:Math.max(anchorOffset,focusOffset),direction:anchorOffset<=focusOffset?'forward':'backward'};
  }
  projectInlineRange(descriptor:{blockId:string;anchorOffset:number;focusOffset:number}|null,{resolveEditable,surfaceRoot=null}:{resolveEditable?:(blockId:string)=>HTMLElement|null;surfaceRoot?:Element|null}={}){
    if(!descriptor||typeof descriptor.blockId!=='string'||typeof resolveEditable!=='function')return null;
    const editable=resolveEditable(descriptor.blockId);if(!editable?.ownerDocument||!editable.isConnected)return null;
    if(surfaceRoot&&!surfaceRoot.contains(editable))return null;
    const row=editable.closest?.('.block') as HTMLElement|null;if(row?.dataset.blockId&&row.dataset.blockId!==descriptor.blockId)return null;
    const anchor=Number(descriptor.anchorOffset),focus=Number(descriptor.focusOffset);
    if(!Number.isSafeInteger(anchor)||!Number.isSafeInteger(focus)||anchor<0||focus<0)return null;
    const doc=editable.ownerDocument,total=inlineText(editable).length;
    if(anchor>total||focus>total)return null;
    const point=offset=>inlinePoint(editable,offset);
    const first=point(Math.min(anchor,focus)),last=point(Math.max(anchor,focus)),range=doc.createRange();
    try{range.setStart(first.node,first.offset);range.setEnd(last.node,last.offset)}catch{return null}return range;
  }

}
export const STRUCTURED_SELECTION_DOM_BRIDGE=Object.freeze(new StructuredSelectionDOMBridge());

export function bindStructuredMarquee(root,selection){
 if(!root?.addEventListener||!root.ownerDocument||selection?.owner!=='StructuredSelectionKernel')return null;
 root.__structuredMarquee?.dispose();const project=ids=>{selection.select(ids,{mode:'replace'});const selected=new Set(selection.descriptor().blockIds);root.querySelectorAll('[data-structured-block-id]').forEach(row=>{const yes=selected.has(row.dataset.structuredBlockId);row.dataset.selected=String(yes);row.classList.toggle('is-selected',yes);});};
 const scrollRoot=root.closest('.docscroll,.stickybody,.noteeditor')||root;
 root.__structuredMarquee=new CollectionMarqueeInteractionBridge({root,scrollRoot,clipToRoot:true,owner:'StructuredSelectionDOMBridge',rows:()=>[...root.querySelectorAll('[data-structured-block-id]')],rowId:row=>row.dataset.structuredBlockId,readSelection:()=>selection.descriptor().blockIds,writeSelection:project,onFinish:()=>{const selected=selection.descriptor();root.dispatchEvent(new CustomEvent('structured-action-surface-request',{bubbles:true,detail:{blockId:selected.focusBlockId,multi:true,invoker:root}}));},safeTarget:target=>!target.closest('.blockbody,.toggle-title,.blockhandle,.blockrailhit,.gapplus,.toggle-trigger,.handlecol,[data-structured-table]')});return root.__structuredMarquee;
}
