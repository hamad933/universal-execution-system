/** Logical inline positions count authored BRs as one newline. Caret-only BRs
 * are presentation aids and never become content or consume an offset. */
export function inlineText(root     )       {
 if(root.nodeType===3)return root.nodeValue||'';
 if(root.nodeType===1&&(root           ).tagName==='BR')return (root           ).hasAttribute('data-caret-sentinel')?'':'\n';
 return Array.from(root.childNodes).map(inlineText).join('');
}
export function inlineOffset(root            ,node     ,offset       )       {
 if(node!==root&&!root.contains(node))throw new DOMException('Inline endpoint is outside its editable','WrongDocumentError');
 const length=(value     )       =>value.nodeType===3?(value.nodeValue?.length||0):value.nodeType===1&&(value           ).tagName==='BR'?((value           ).hasAttribute('data-caret-sentinel')?0:1):Array.from(value.childNodes).reduce((sum,child)=>sum+length(child),0);
 const maximum=node.nodeType===3?(node.nodeValue?.length||0):node.childNodes.length;if(!Number.isInteger(offset)||offset<0||offset>maximum)throw new DOMException('Invalid inline endpoint offset','IndexSizeError');
 // Sum preceding siblings up the ancestor chain. Do not clone styled DOM on
 // every caret/selection notification in a large rich-text paragraph.
 let result=node.nodeType===3?offset:Array.from(node.childNodes).slice(0,offset).reduce((sum,child)=>sum+length(child),0);
 for(let current=node;current!==root;current=current.parentNode ){for(let previous=current.previousSibling;previous;previous=previous.previousSibling)result+=length(previous);}
 return result;
}
export function inlinePoint(root            ,offset       )                          {
 let remaining=Math.max(0,Number(offset)||0);const doc=root.ownerDocument;
 const walker=doc.createTreeWalker(root,5);let node          ;
 while((node=walker.nextNode())){
  if(node.nodeType===3){const length=node.nodeValue?.length||0;if(remaining<=length)return {node,offset:remaining};remaining-=length;}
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
