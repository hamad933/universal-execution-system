/** Shared viewport policy. Presentation only: never changes semantic selection or content.
 * Ordinary reveal preserves zoom and moves only the necessary distance.
 * Passive render anchoring and explicit Frame/Fit remain distinct intents. */
/** Clearance scales with the working target and the actual unobscured port.
 * Reduce clearance for a target that nearly fills the port; never sacrifice
 * visibility just to enforce a margin. Explicit caller margins remain supported. */
export function adaptiveViewportClearance(span,targetSpan,workingUnit=targetSpan){
 if(!Number.isFinite(span)||span<=0)return 0;
 const target=Math.max(0,Number.isFinite(targetSpan)?targetSpan:0);
 const unit=Math.max(1,Number.isFinite(workingUnit)?workingUnit:target);
 const desired=Math.sqrt(span*Math.min(unit,span))/2;
 return Math.max(0,Math.min(desired,span/4,target<=span?(span-target)/2:span/4));
}
export function minimalViewportShift(start,end,min,max,anchorStart=start,anchorEnd=end,margin=undefined,preferEnd=false){
 if(![start,end,min,max,anchorStart,anchorEnd].every(Number.isFinite)||max<=min||end<start||anchorEnd<anchorStart)return 0;
 const span=max-min,extent=end-start;
 // Use the actual focused subregion if the complete result cannot fit.
 if(extent>span&&anchorEnd-anchorStart<extent){start=anchorStart;end=anchorEnd;}
 const size=end-start,clearance=margin===undefined?adaptiveViewportClearance(span,size):Math.max(0,Math.min(Number.isFinite(margin)?margin:0,span/4,size<=span?(span-size)/2:span/4));
 const lo=min+clearance,hi=max-clearance;
 if(size>span){
   // An oversized region without a more precise target is stable whenever
   // useful content is already visible. If wholly outside, reveal a nearby
   // portion, rather than jumping to its far boundary or changing zoom.
   if(end>lo&&start<hi)return 0;
   const visibleSpan=Math.min(hi-lo,Math.max(clearance,Math.sqrt(span)));
   return end<=lo?lo+visibleSpan-end:hi-visibleSpan-start;
 }
 return start<lo?lo-start:end>hi?hi-end:0;
}
const userEpochs=new WeakMap();
export function viewportIntentEpoch(doc){
 let state=userEpochs.get(doc);
 if(!state){
   state={epoch:0};userEpochs.set(doc,state);
   const mark=event=>{if(event.isTrusted)state.epoch++;};
   for(const type of ['pointerdown','wheel','touchstart','keydown','beforeinput'])
     doc.addEventListener(type,mark,{capture:true,passive:true});
 }
 return state.epoch;
}
export function liveViewportTarget(target,scope){
 return !!target?.isConnected&&(!scope||scope.isConnected&&scope.contains(target))&&
   !target.closest('[hidden],[inert]')&&target.getClientRects().length>0;
}
function caretBox(editable){
 const doc         =editable.ownerDocument,selection=doc.getSelection();
 if(!selection?.rangeCount||!selection.focusNode||!editable.contains(selection.focusNode))return null;
 const range=doc.createRange();
 range.setStart(selection.focusNode,selection.focusOffset);range.collapse(true);
 const rect=Array.from(range.getClientRects()).find(r=>r.height>0)||range.getBoundingClientRect();
 if(rect.height>0)return {left:rect.left,right:Math.max(rect.right,rect.left+1),top:rect.top,bottom:rect.bottom};
 // Element-boundary carets (including empty lines) may have no collapsed Range rect.
 const n=selection.focusNode,offset=selection.focusOffset;
 if(n.nodeType===3&&n.nodeValue?.length){
   const atEnd=offset>0,probe=doc.createRange();probe.setStart(n,atEnd?offset-1:offset);probe.setEnd(n,atEnd?offset:offset+1);
   const b=Array.from(probe.getClientRects()).find(r=>r.height>0);
   if(b){const rtl=doc.defaultView.getComputedStyle(n.parentElement||editable).direction==='rtl',x=(atEnd!==rtl)?b.right:b.left;return {left:x,right:x+1,top:b.top,bottom:b.bottom};}
 }
 if(n.nodeType===1){
   const child=n.childNodes[offset]||n.childNodes[offset-1];
   if(child){
     const forward=!!n.childNodes[offset],walker=doc.createTreeWalker(child,doc.defaultView.NodeFilter.SHOW_TEXT);
     let text          =child.nodeType===3&&child.nodeValue?.length?child:null;
     if(!text){for(let item=walker.nextNode();item;item=walker.nextNode()){if(item.nodeValue?.length){text=item;if(forward)break;}}}
     if(text){
       const endpoint=doc.createRange();endpoint.setStart(text,forward?0:text.nodeValue.length);endpoint.collapse(true);
       const b=Array.from(endpoint.getClientRects()).find(r=>r.height>0);
       if(b)return {left:b.left,right:Math.max(b.right,b.left+1),top:b.top,bottom:b.bottom};
     }
     const probe=doc.createRange();probe.selectNode(child);
     const boxes=Array.from(probe.getClientRects()).filter(r=>r.height>0);
     const b=n.childNodes[offset]?boxes[0]:boxes.at(-1);
     if(b){const rtl=doc.defaultView.getComputedStyle(editable).direction==='rtl',x=(n.childNodes[offset]?rtl:!rtl)?b.right:b.left;return {left:x,right:x+1,top:b.top,bottom:b.bottom};}
   }
 }
 if(!editable.textContent?.trim()){
   const b=editable.getBoundingClientRect(),rtl=doc.defaultView.getComputedStyle(editable).direction==='rtl',x=rtl?b.right-1:b.left;
   return {left:x,right:x+1,top:b.top,bottom:Math.min(b.bottom,b.top+Math.max(1,parseFloat(doc.defaultView.getComputedStyle(editable).lineHeight)||20))};
 }
 return null;
}
export function editorCaretBounds(editable){return caretBox(editable);}
/** A measured reveal must take effect before the next nested geometry read.
 * CSS scroll-behavior may otherwise defer scrollTop/Left assignments. */
export function writeViewportScroll(element,left,top){
 if(!Number.isFinite(left)||!Number.isFinite(top))return false;
 if(Math.abs(element.scrollLeft-left)<=0.5&&Math.abs(element.scrollTop-top)<=0.5)return false;
 element.scrollTo({left,top,behavior:'instant'});return true;
}
function scrollport(element,doc){
 if(element===doc.scrollingElement)return {left:0,top:0,right:doc.documentElement.clientWidth,bottom:doc.documentElement.clientHeight,sx:1,sy:1};
 const b=element.getBoundingClientRect(),sx=b.width/(element.offsetWidth||b.width||1),sy=b.height/(element.offsetHeight||b.height||1);
 const left=b.left+element.clientLeft*sx,top=b.top+element.clientTop*sy;
 return {left,top,right:left+element.clientWidth*sx,bottom:top+element.clientHeight*sy,sx,sy};
}
/** Whether the active caret is currently in the actual clipped viewport.
 * Used by passive render anchoring to avoid pulling a manually scrolled view. */
export function editorCaretVisible(editable){
 if(!editable?.isConnected||editable.ownerDocument.activeElement!==editable||!editable.matches('[contenteditable=true]'))return false;
 const doc=editable.ownerDocument,r=caretBox(editable);if(!r)return false;
 let left=0,top=0,right=doc.documentElement.clientWidth,bottom=doc.documentElement.clientHeight;
 for(let element=editable;element;element=element.parentElement){
   const style=doc.defaultView.getComputedStyle(element),p=scrollport(element,doc);
   if(/auto|scroll|overlay|hidden|clip/.test(style.overflowX)){left=Math.max(left,p.left);right=Math.min(right,p.right);}
   if(/auto|scroll|overlay|hidden|clip/.test(style.overflowY)){top=Math.max(top,p.top);bottom=Math.min(bottom,p.bottom);}
 }
 return r.left>=left-1&&r.right<=right+1&&r.top>=top-1&&r.bottom<=bottom+1;
}
/** Reveal in the actual nested scrollports, inner first. An outer scrollport
 * receives only the part which the inner port can actually display. */
export function revealViewportTarget(target,{scope=null,caret=false,margin=undefined,blockStart=false}={}){
 if(!liveViewportTarget(target,scope))return false;
 const doc         =target.ownerDocument,win=doc.defaultView;
 if(!win)return false;
 const editable=caret?(target.matches('[contenteditable=true]')?target:doc.activeElement):null;
 const useCaret=editable&&target.contains(editable)&&editable.matches('[contenteditable=true]')&&editable.contains(doc.getSelection()?.focusNode);
 // A structural target need not have a DOM caret. A missing caret geometry
 // must not cancel object reveal or substitute a different editor's selection.
 const measure=()=>{
   const caretRect=useCaret?caretBox(editable):null;
   if(caretRect)return caretRect;
   const box=target.getBoundingClientRect();
   if(!blockStart)return box;
   // Structural insertion follows the inserted content's real leading line
   // or visual object. Do not synthesize a fixed-height caret or cell strip.
   const editableTarget=target.matches('[data-structured-editable],[data-editable-block]')?target:
     Array.from         (target.querySelectorAll('[data-structured-editable],[data-editable-block]')).find(node=>node.closest('[data-structured-block-id],[data-block-id]')===target);
   if(editableTarget){
     const walker=doc.createTreeWalker(editableTarget,win.NodeFilter.SHOW_TEXT);
     for(let node=walker.nextNode();node;node=walker.nextNode()){
       if(!node.nodeValue?.trim())continue;
       const probe=doc.createRange(),offset=node.nodeValue.search(/\S/);probe.setStart(node,offset);probe.setEnd(node,offset+1);
       const line=Array.from(probe.getClientRects()).find(r=>r.height>0);
       if(line)return {left:line.left,right:Math.max(line.right,line.left+1),top:line.top,bottom:line.bottom};
     }
     const b=editableTarget.getBoundingClientRect(),style=win.getComputedStyle(editableTarget),lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)||b.height;
     return {left:b.left,right:b.right,top:b.top,bottom:Math.min(b.bottom,b.top+lineHeight)};
   }
   return box;
 };
 const rtl=win.getComputedStyle(target).direction==='rtl',inner=[];
 const clearance=(r,p,vertical)=>margin===undefined?adaptiveViewportClearance(vertical?p.bottom-p.top:p.right-p.left,vertical?r.bottom-r.top:r.right-r.left,r.bottom-r.top):margin;
 for(let element=useCaret?editable:target.parentElement;element;element=element.parentElement){
   const style=win.getComputedStyle(element),page=element===doc.scrollingElement;
   const clipsX=page||/auto|scroll|overlay|hidden|clip/.test(style.overflowX),clipsY=page||/auto|scroll|overlay|hidden|clip/.test(style.overflowY);
   if(!clipsX&&!clipsY)continue;
   const port=scrollport(element,doc);
   if(port.right<=port.left||port.bottom<=port.top)continue;
   const visible=()=>{
     const r=measure();if(!r)return null;
     const box={left:r.left,right:r.right,top:r.top,bottom:r.bottom};
     for(const clip of inner){
       const b=scrollport(clip.element,doc);
       if(clip.x){box.left=Math.max(box.left,b.left);box.right=Math.min(box.right,b.right);}
       if(clip.y){box.top=Math.max(box.top,b.top);box.bottom=Math.min(box.bottom,b.bottom);}
     }
     return box.right>=box.left&&box.bottom>=box.top?box:null;
   };
   const r=visible();if(!r)return false;
   const movableX=(page||/auto|scroll|overlay/.test(style.overflowX))&&element.scrollWidth>element.clientWidth;
   const movableY=(page||/auto|scroll|overlay/.test(style.overflowY))&&element.scrollHeight>element.clientHeight;
   if(movableX&&port.sx>0){const shift=minimalViewportShift(r.left,r.right,port.left,port.right,r.left,r.right,clearance(r,port,false),rtl);if(Math.abs(shift)>0.5)writeViewportScroll(element,element.scrollLeft-shift/port.sx,element.scrollTop);}
   if(movableY&&port.sy>0){const next=visible();if(!next)return false;const shift=minimalViewportShift(next.top,next.bottom,port.top,port.bottom,next.top,next.bottom,clearance(next,port,true));if(Math.abs(shift)>0.5)writeViewportScroll(element,element.scrollLeft,element.scrollTop-shift/port.sy);}
   inner.push({element,x:clipsX,y:clipsY});
 }
 return true;
}
export function revealEditorCaret(root){
 const active=root?.ownerDocument.activeElement;
 if(!active?.matches('[contenteditable=true][data-structured-editable],[contenteditable=true][data-editable-block]')||active.dataset.composing==='true'||!root.contains(active))return false;
 if((active.closest('[data-unified-editor],[data-structured-surface-owner]')||root)!==root)return false;
 return revealViewportTarget(active,{scope:root,caret:true});
}
/** Follow only a deliberate local input or navigation, coalesced to one frame.
 * No selectionchange/scroll/save observer which could pull a manually moved camera back. */
export function bindEditorCaretFollow(root,signal){
 const doc=root.ownerDocument,win=doc.defaultView;
 let frame=0,epoch=viewportIntentEpoch(doc);
 const schedule=event=>{
   if(event.isComposing||!event.target?.closest?.('[contenteditable=true][data-structured-editable],[contenteditable=true][data-editable-block]'))return;
   if(event.type==='keydown'&&(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown','Enter','Backspace','Delete','Tab'].includes(event.key)||event.altKey))return;
   epoch=viewportIntentEpoch(doc);
   if(frame)return;
   frame=win.requestAnimationFrame(()=>{frame=0;if(!signal.aborted&&epoch===viewportIntentEpoch(doc)&&liveViewportTarget(root,root))revealEditorCaret(root);});
 };
 for(const type of ['keydown','input','compositionend'])root.addEventListener(type,schedule,{capture:true,signal});
 signal.addEventListener('abort',()=>{if(frame)win.cancelAnimationFrame(frame);},{once:true});
}
