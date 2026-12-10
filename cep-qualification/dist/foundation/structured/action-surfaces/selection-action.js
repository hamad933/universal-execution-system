import {replaceCodeAnnotationKind} from '../code-block.js';
import {inlineText} from '../inline-position.js';
import {toggleTitleMarkup} from '../rich-content.js';

/** Canonical selection command routing, independent of Library/Learn/note geometry. */
export function executeStructuredSelectionAction({adapter,blockId,range,mark,value=null,operation='toggle',document,commit}){
 if(adapter.readOnly)return {ok:false,code:'READ_ONLY'};
 const block=adapter.withProjectionRead(()=>adapter.findBlockRef(blockId)?.block),start=Math.min(range?.start,range?.end),end=Math.max(range?.start,range?.end);
 if(!block||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start)return {ok:false,code:'INLINE_SELECTION_REQUIRED'};
 if(block.type==='code'){
  if(!['color','highlight','clear'].includes(mark))return {ok:false,code:'CODE_MARK_NOT_REGISTERED'};
  let annotations=block.annotations||[];
  if(mark==='clear')for(const kind of ['color','highlight'])annotations=replaceCodeAnnotationKind(annotations,{kind,start,end,operation:'remove'});
  else annotations=replaceCodeAnnotationKind(annotations,{kind:mark,start,end,value,operation:operation==='remove'||!value||value==='transparent'?'remove':'toggle'});
  return commit({annotations});
 }
 const field=block.type==='toggle'?'titleHtml':'html',source=block.type==='toggle'?toggleTitleMarkup(block):String(block.html??'');
 const result=adapter.richContentOwner.transformInlineSelection(source,{start,end},mark,value,{document,operation});
 if(!result.changed)return {ok:true,changed:false};
 const patch    ={[field]:result.html};
 if(block.type==='toggle'){const box=document.createElement('div');box.innerHTML=result.html;patch.title=inlineText(box);}
 return commit(patch);
}
