/** Logical inline positions count authored BRs as one newline. Caret-only BRs
 * are presentation aids and never become content or consume an offset. */
const typingBoundaryOffset=(node     )=>node.nodeType===3&&node.parentElement?.hasAttribute('data-inline-typing-boundary')&&node.nodeValue?.startsWith('\u200b')?1:0;
export function inlineText(root     )       {
 if(root.nodeType===3)return (root.nodeValue||'').slice(typingBoundaryOffset(root));
 if(root.nodeType===1&&(root           ).hasAttribute('data-inline-typing-boundary'))return (root.textContent||'').replace(/^\u200b/,'');
 if(root.nodeType===1&&(root           ).tagName==='BR')return (root           ).hasAttribute('data-caret-sentinel')?'':'\n';
 return Array.from(root.childNodes).map(inlineText).join('');
}
export function inlineOffset(root            ,node     ,offset       )       {
 if(node!==root&&!root.contains(node))throw new DOMException('Inline endpoint is outside its editable','WrongDocumentError');
 const length=(value     )       =>value.nodeType===3?(value.nodeValue?.length||0)-typingBoundaryOffset(value):value.nodeType===1&&(value           ).tagName==='BR'?((value           ).hasAttribute('data-caret-sentinel')?0:1):Array.from(value.childNodes).reduce((sum,child)=>sum+length(child),0);
 const maximum=node.nodeType===3?(node.nodeValue?.length||0):node.childNodes.length;if(!Number.isInteger(offset)||offset<0||offset>maximum)throw new DOMException('Invalid inline endpoint offset','IndexSizeError');
 // Sum preceding siblings up the ancestor chain. Do not clone styled DOM on
 // every caret/selection notification in a large rich-text paragraph.
 let result=node.nodeType===3?Math.max(0,offset-typingBoundaryOffset(node)):Array.from(node.childNodes).slice(0,offset).reduce((sum,child)=>sum+length(child),0);
 for(let current=node;current!==root;current=current.parentNode ){for(let previous=current.previousSibling;previous;previous=previous.previousSibling)result+=length(previous);}
 return result;
}
export function inlinePoint(root            ,offset       )                          {
 let remaining=Math.max(0,Number(offset)||0);const doc=root.ownerDocument;
 const walker=doc.createTreeWalker(root,5);let node          ;
 while((node=walker.nextNode())){
  if(node.nodeType===3){const boundary=typingBoundaryOffset(node),length=(node.nodeValue?.length||0)-boundary;if(remaining<=length)return {node,offset:remaining+boundary};remaining-=length;}
  else if((node           ).tagName==='BR'&&!(node           ).hasAttribute('data-caret-sentinel')){
   const parent=node.parentNode ,index=Array.prototype.indexOf.call(parent.childNodes,node);if(remaining===0)return {node:parent,offset:index};remaining--;if(remaining===0)return {node:parent,offset:index+1};
  }
 }
 return {node:root,offset:root.childNodes.length};
}
export function ensureInlineCaret(root            ){
 root.querySelectorAll('[data-caret-sentinel]').forEach(node=>node.remove());
 // Chrome needs a second BR to paint the caret after a trailing authored BR.
 let tail     =root;while(tail.lastChild)tail=tail.lastChild;
 if(tail.nodeType===1&&(tail           ).tagName==='BR'||tail.nodeType===3&&tail.nodeValue?.endsWith('\n')){const sentinel=root.ownerDocument.createElement('br');sentinel.dataset.caretSentinel='true';root.append(sentinel);}
}

/** Place the next native keystroke outside the completed inline mark.
 * Chromium otherwise inherits the element's style even from its end edge. */
export function placePlainTypingCaret(root            ,offset       ){
 const {node,offset:position}=inlinePoint(root,offset);
 const doc=root.ownerDocument,range=doc.createRange(),marker=doc.createElement('span');
 marker.dataset.inlineTypingBoundary='true';marker.textContent='\u200b';
 range.setStart(node,position);range.collapse(true);
 if(node.nodeType===3&&position===node.textContent?.length){
  let end     =node;
  while(end.parentNode!==root&&!end.nextSibling)end=end.parentNode ;
  range.setStartAfter(end);
 }
 range.insertNode(marker);
 doc.getSelection()?.collapse(marker.firstChild ,1);
}

export function clearPlainTypingCaret(root            ,{preserveSelection=false}={}){
 const selection=preserveSelection?root.ownerDocument.getSelection():null;
 for(const marker of root.querySelectorAll('[data-inline-typing-boundary]')){
  const original=marker.firstChild,anchor=selection?.anchorNode,offset=selection?.anchorOffset??0;
  const boundary=original?typingBoundaryOffset(original):0;
  if(boundary)original .nodeValue=original .nodeValue .slice(boundary);
  marker.replaceWith(...marker.childNodes);
  if(original?.parentNode&&anchor===original)selection?.collapse(original,Math.max(0,offset-boundary));
 }
}
