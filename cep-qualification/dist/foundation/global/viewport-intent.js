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
// One semantic mutation owns the camera from before commit through projection.
 // Keep the scope on the actual editor host, not the document or a shared outer port.
const structuralViewportMutations=new WeakMap();
const latestStructuralViewportMutations=new WeakMap();
// A newly projected scrollport is a different DOM node. Its native anchor
// must be leased as well as the surviving exterior ports during settlement.
export function leaseStructuralViewportAnchor(mutation,node){
 if(!mutation||!node?.isConnected||mutation.anchorNodes?.has(node))return;
 mutation.anchorNodes??=new Set();mutation.anchorNodes.add(node);
 const value=node.style.getPropertyValue('overflow-anchor'),priority=node.style.getPropertyPriority('overflow-anchor');
 if(value==='none')return;
 node.style.setProperty('overflow-anchor','none');
 mutation.restoreAnchors.push(()=>{if(node.style.getPropertyValue('overflow-anchor')==='none'){if(value)node.style.setProperty('overflow-anchor',value,priority);else node.style.removeProperty('overflow-anchor');}});
}
export function beginStructuralViewportMutation(root,adapter,kind,targetId=null){
 const doc=root.ownerDocument,win=doc.defaultView,epoch=viewportIntentEpoch(doc);
 const tx=adapter.transactionDescriptor();
 finishStructuralViewportMutation(structuralViewportMutations.get(root));
 const origin=targetId?root.querySelector('[data-structured-block-id="'+CSS.escape(targetId)+'"],[data-table-cell-scope="'+CSS.escape(targetId)+'"]'):doc.activeElement;
 const table=origin&&root.contains(origin)?origin.closest('.structured-table-viewport'):null;
 const beforeTable=table?.dataset.tableWindow!==undefined||table?.dataset.tableColumnWindow!==undefined?{id:table.parentElement?.dataset.structuredTable,height:table.clientHeight,width:table.clientWidth}:null;
 // Record the pre-commit source footprint and effective clipping. A new
 // sibling after a genuinely clipped long source may require a reveal,
 // unlike a short visible source distorted by provisional projection.
 const sourceRect=origin&&root.contains(origin)?origin.getBoundingClientRect():null;
 let sourceBottom=doc.documentElement.clientHeight;
 for(let n=origin?.parentElement;n;n=n.parentElement){
   const style=win.getComputedStyle(n);
   if(/auto|scroll|overlay|hidden|clip/.test(style.overflowY)){
     const box=n.getBoundingClientRect();
     const sy=n.offsetHeight?box.height/n.offsetHeight:1;
     sourceBottom=Math.min(sourceBottom,box.top+(n.clientTop+n.clientHeight)*sy);
   }
 }
 const beforeSourceClipped=!!sourceRect&&sourceRect.bottom>sourceBottom+1;
 const beforePorts=new Map(),restoreAnchors=[];
 for(let n=origin&&root.contains(origin)?origin:root;n;n=n.parentElement){
   const style=win.getComputedStyle(n);
   if(n!==doc.scrollingElement&&!/auto|scroll|overlay/.test(style.overflowX+' '+style.overflowY))continue;
   beforePorts.set(n,{top:n.scrollTop,left:n.scrollLeft,height:n.scrollHeight,width:n.scrollWidth,clientHeight:n.clientHeight,clientWidth:n.clientWidth});
   // During a structural projection only, the owned camera—not Chrome's
   // passive anchoring of the temporarily replaced DOM—owns the offsets.
   // Release this lease on the next gesture or when the mutation finishes.
   if((beforeTable||kind==='paste'||kind==='cut')&&!root.contains(n)){
     const value=n.style.getPropertyValue('overflow-anchor'),priority=n.style.getPropertyPriority('overflow-anchor');
     n.style.setProperty('overflow-anchor','none');
     restoreAnchors.push(()=>{if(n.style.getPropertyValue('overflow-anchor')==='none'){if(value)n.style.setProperty('overflow-anchor',value,priority);else n.style.removeProperty('overflow-anchor');}});
   }
 }
 const events=new win.AbortController();
 const mutation={root,adapter,kind,targetId,originId:targetId,epoch,documentId:tx.documentId,activation:adapter.transactionOwner.activeDocumentGeneration,beforeRevision:tx.workingRevision,revision:null,expires:win.performance.now()+1800,beforeTable,beforeSourceClipped,beforePorts,events,restoreAnchors,timer:0};
 structuralViewportMutations.set(root,mutation);
 latestStructuralViewportMutations.set(root,mutation);
 const cancel=event=>{if(event.isTrusted)finishStructuralViewportMutation(mutation);};
 for(const type of ['pointerdown','wheel','touchstart','keydown','beforeinput'])doc.addEventListener(type,cancel,{capture:true,passive:true,signal:events.signal});
 mutation.timer=win.setTimeout(()=>expireStructuralViewportMutation(mutation),1800);
 return mutation;
}
export function finishStructuralViewportMutation(mutation){
 if(!mutation||structuralViewportMutations.get(mutation.root)!==mutation)return;
 structuralViewportMutations.delete(mutation.root);
 mutation.events?.abort();mutation.root.ownerDocument.defaultView.clearTimeout(mutation.timer);
 for(const restore of mutation.restoreAnchors||[])restore();
}
// Expiry is distinct from cancellation. Only the explicitly created image
// may take one fresh late-layout lease, and never supersede a newer intent.
function expireStructuralViewportMutation(mutation){
 if(structuralViewportMutations.get(mutation.root)!==mutation)return;
 mutation.expired=true;
 finishStructuralViewportMutation(mutation);
}
export function resumeStructuralViewportMutation(mutation){
 if(!mutation?.expired||mutation.lateResume||mutation.resumed||!['create','paste'].includes(mutation.kind)||mutation.revision===null)return null;
 const {root,adapter}=mutation,tx=adapter.transactionDescriptor();
 if(structuralViewportMutations.has(root)||!root.isConnected||root.closest('[hidden],[inert]')||adapter.readOnly||tx.documentId!==mutation.documentId||adapter.transactionOwner.activeDocumentGeneration!==mutation.activation||tx.workingRevision!==mutation.revision||viewportIntentEpoch(root.ownerDocument)!==mutation.epoch)return null;
 const target=root.querySelector('[data-structured-block-id="'+CSS.escape(mutation.targetId)+'"]');
 if(!target||target.closest('[hidden],[inert]')||(target.closest('[data-unified-editor],[data-structured-surface-owner]')||root)!==root)return null;
 mutation.resumed=true;
 const resumed=beginStructuralViewportMutation(root,adapter,mutation.kind,mutation.targetId);
 resumed.lateResume=true;
 return commitStructuralViewportMutation(resumed,mutation.targetId);
}
export function activeStructuralViewportMutation(node){
 const root=node?.closest?.('[data-unified-editor],[data-structured-surface-owner]');
 const m=root&&structuralViewportMutations.get(root);
 if(!m)return null;
 const a=m.adapter,tx=a.transactionDescriptor();
 if(!root.isConnected||root.closest('[hidden],[inert]')||a.readOnly||tx.documentId!==m.documentId||a.transactionOwner.activeDocumentGeneration!==m.activation||viewportIntentEpoch(root.ownerDocument)!==m.epoch||m.revision!==null&&tx.workingRevision!==m.revision ){
   finishStructuralViewportMutation(m);return null;
 }
 if(root.ownerDocument.defaultView.performance.now()>m.expires){expireStructuralViewportMutation(m);return null;}
 return m;
}
export function commitStructuralViewportMutation(mutation,targetId){
 // A slow, admitted clipboard write may outlive its provisional camera lease.
 // Renew only that exact expired precommit intent, not a cancelled or newer one.
 // This is presentation only: the caller has already committed content once.
 if(mutation?.expired&&mutation.revision===null&&['paste','cut'].includes(mutation.kind)){
   const {root,adapter,kind,originId}=mutation;
   if(latestStructuralViewportMutations.get(root)!==mutation||structuralViewportMutations.has(root)||!root.isConnected||root.closest('[hidden],[inert]')||adapter.readOnly||viewportIntentEpoch(root.ownerDocument)!==mutation.epoch)return null;
   const tx=adapter.transactionDescriptor();
   if(tx.documentId!==mutation.documentId||adapter.transactionOwner.activeDocumentGeneration!==mutation.activation)return null;
   mutation=beginStructuralViewportMutation(root,adapter,kind,originId);
 }
 if(!mutation||structuralViewportMutations.get(mutation.root)!==mutation||viewportIntentEpoch(mutation.root.ownerDocument)!==mutation.epoch)return null;
 const tx=mutation.adapter.transactionDescriptor();
 if(tx.documentId!==mutation.documentId||mutation.adapter.transactionOwner.activeDocumentGeneration!==mutation.activation){finishStructuralViewportMutation(mutation);return null;}
 mutation.targetId=targetId;mutation.revision=mutation.adapter.workingRevision;
 // Retain the exact committed path through virtual windows while this
 // operation owns presentation, without scrolling either axis to mount it.
 mutation.realizations=new Map();
 const path=targetId?mutation.adapter.structurePath(targetId):[];
 for(let i=0;i+1<path.length;i++){
   const table=path[i],cell=path[i+1];if(!table.table||!cell.cell)continue;
   const row=table.table.rows.findIndex(item=>item.id===cell.cell.rowId),column=table.table.columns.findIndex(item=>item.id===cell.cell.columnId);
   if(row>=0&&column>=0)mutation.realizations.set(table.id,{row,column,cellId:cell.id});
 }
 const win=mutation.root.ownerDocument.defaultView;
 mutation.expires=win.performance.now()+1800;
 win.clearTimeout(mutation.timer);mutation.timer=win.setTimeout(()=>expireStructuralViewportMutation(mutation),1800);
 return mutation;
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
   // A genuinely empty native caret has no Range ink. Its line belongs
   // inside the editable content box, not on its border or insertion gap.
   // Resolve physical alignment and scale without inserting a DOM marker.
   const b=editable.getBoundingClientRect(),style=doc.defaultView.getComputedStyle(editable);
   const sx=b.width/(editable.offsetWidth||b.width||1),sy=b.height/(editable.offsetHeight||b.height||1);
   const left=b.left+(editable.clientLeft+(parseFloat(style.paddingLeft)||0))*sx;
   const right=b.left+(editable.clientLeft+editable.clientWidth-(parseFloat(style.paddingRight)||0))*sx;
   const top=b.top+(editable.clientTop+(parseFloat(style.paddingTop)||0))*sy;
   const limit=b.top+(editable.clientTop+editable.clientHeight-(parseFloat(style.paddingBottom)||0))*sy;
   const height=(parseFloat(style.lineHeight)||Math.max(1,(parseFloat(style.fontSize)||16)*1.2))*sy;
   if(right-left<1||limit<=top)return null;
   const rtl=style.direction==='rtl',align=style.textAlign;
   const atRight=align==='right'||align==='end'&&!rtl||(align==='start'||align==='justify'||align==='match-parent')&&rtl;
   const x=align==='center'?Math.max(left,Math.min(right-1,(left+right-1)/2)):atRight?right-1:left;
   return {left:x,right:x+1,top,bottom:Math.min(limit,top+height)};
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
// A caret can be geometrically inside every scrollport while a sticky table
// header or other painted chrome covers its actual line. Sample the native
// endpoint, not the editable's (possibly very large) block or cell box.
export function structuredDragScrollPort(root,x,y,edge=56){
 const doc=root.ownerDocument,win=doc.defaultView,hit=doc.elementFromPoint(x,y);
 if(!hit||!root.contains(hit))return null;
 for(let element=hit;element;element=element.parentElement){
   const style=win.getComputedStyle(element);
   if(element!==doc.scrollingElement&&!/auto|scroll|overlay/.test(style.overflowY))continue;
   if(element.scrollHeight<=element.clientHeight)continue;
   let port=scrollport(element,doc),left=Math.max(0,port.left),right=Math.min(doc.documentElement.clientWidth,port.right),top=Math.max(0,port.top),bottom=Math.min(doc.documentElement.clientHeight,port.bottom);
   for(let outer=element.parentElement;outer;outer=outer.parentElement){
     const b=scrollport(outer,doc),st=win.getComputedStyle(outer);
     if(/auto|scroll|overlay|hidden|clip/.test(st.overflowX)){left=Math.max(left,b.left);right=Math.min(right,b.right);}
     if(/auto|scroll|overlay|hidden|clip/.test(st.overflowY)){top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom);}
   }
   const frozen=frozenCaretPort(element,doc,port,{left:x,right:x+1,top:y,bottom:y+1},hit);
   top=Math.max(top,frozen.top);
   if(x<left||x>right||y<top||y>bottom||bottom<=top)continue;
   const band=Math.min(edge,(bottom-top)/3);
   if(y<top+band&&element.scrollTop>0||y>bottom-band&&element.scrollTop<element.scrollHeight-element.clientHeight-0.5)return {element,top,bottom,scale:port.sy||1};
 }
 return null;
}
function ownsCaretHit(editable,hit){
 if(!hit)return false;
 if(hit===editable||editable.contains(hit))return true;
 if(!hit.contains(editable))return false;
 const cell=editable.closest('[data-table-cell]'),block=editable.closest('[data-structured-block-id],[data-block-id]');
 return cell?hit.closest('[data-table-cell]')===cell:!block||hit.closest('[data-structured-block-id],[data-block-id]')===block;
}
function caretSampleHits(editable,r){
 const doc=editable.ownerDocument,w=doc.documentElement.clientWidth,h=doc.documentElement.clientHeight;
 const x=(r.left+r.right)/2;
 if(x<0||x>=w||r.bottom<=0||r.top>=h)return [];
 return [0.15,0.5,0.85].map(f=>{
   const y=r.top+(r.bottom-r.top)*f;
   return y>=0&&y<h?{x,y,hit:doc.elementFromPoint(x,y)}:null;
 }).filter(Boolean);
}
function caretGeometryVisible(editable,r){
 if(!r)return false;
 const doc=editable.ownerDocument;
 let left=0,top=0,right=doc.documentElement.clientWidth,bottom=doc.documentElement.clientHeight;
 for(let element=editable;element;element=element.parentElement){
   const style=doc.defaultView.getComputedStyle(element),p=scrollport(element,doc);
   if(/auto|scroll|overlay|hidden|clip/.test(style.overflowX)){left=Math.max(left,p.left);right=Math.min(right,p.right);}
   if(/auto|scroll|overlay|hidden|clip/.test(style.overflowY)){top=Math.max(top,p.top);bottom=Math.min(bottom,p.bottom);}
 }
 if(!(r.left>=left-1&&r.right<=right+1&&r.top>=top-1&&r.bottom<=bottom+1))return false;
 const samples=caretSampleHits(editable,r);
 return samples.length===3&&samples.every(({hit})=>ownsCaretHit(editable,hit));
}
/** The current native caret must be both clipped-in and unobscured. Used by
 * passive anchoring so a manually scrolled-away caret is not pulled back. */
export function editorCaretVisible(editable){
 if(!editable?.isConnected||editable.ownerDocument.activeElement!==editable||!editable.matches('[contenteditable=true]'))return false;
 return caretGeometryVisible(editable,caretBox(editable));
}
/** Only the actual sticky header cells crossing this caret's physical x range
 * reduce its table scrollport. The same header's own editable is not occluded.
 * Read the owning table's direct mounted header row, never all nested cells. */
function frozenCaretPort(element,doc,port,r,editable){
 if(!element.matches('.structured-table-viewport'))return port;
 const header=element.querySelector(':scope > table > tbody > tr > [data-table-frozen-header]');
 if(!header)return port;
 let top=port.top;
 for(const cell of Array.from(header.parentElement.cells||[])){
   if(!cell.hasAttribute('data-table-frozen-header')||cell.contains(editable))continue;
   const b=cell.getBoundingClientRect();
   if(b.top>port.top+Math.max(1,port.sy)||b.bottom<=port.top||b.right<=r.left||b.left>=r.right)continue;
   if(doc.defaultView.getComputedStyle(cell).position==='sticky')top=Math.max(top,Math.min(port.bottom,b.bottom));
 }
 return {...port,top};
}
// A vertically pinned header is already anchored to this scrollport. Its
// own caret cannot acquire extra vertical margin by scrolling the body.
function ownsPinnedHeader(element,doc,port,editable){
 const header=editable.closest('[data-table-frozen-header]');
 return !!header&&header.closest('.structured-table-viewport')===element&&doc.defaultView.getComputedStyle(header).position==='sticky'&&Math.abs(header.getBoundingClientRect().top-port.top)<=Math.max(1,port.sy);
}
/** Other positioned chrome is considered only when the actual caret hit is
 * owned by that chrome. No document-wide scan or invented permanent margin.
 * A positioned descendant scrolling together with the caret is not an
 * independently movable obstruction. */
function caretObstruction(editable,element,r){
 const win=editable.ownerDocument.defaultView;
 for(const {x,y,hit} of caretSampleHits(editable,r)){
   if(ownsCaretHit(editable,hit))continue;
   for(let node=hit;node&&!node.contains(editable);node=node.parentElement){
     if(node.hasAttribute('data-table-frozen-header'))break;
     const style=win.getComputedStyle(node),b=node.getBoundingClientRect();
     if(x<b.left||x>=b.right||y<b.top||y>=b.bottom)continue;
     if(style.position==='fixed'||style.position==='sticky'||style.position==='absolute'&&!element.contains(node))return b;
   }
 }
 return null;
}
/** At most one independently attainable correction per scroll owner. Never
 * claim success on a clamped scroll or force the caret into an unusable band. */
function avoidCaretObstruction(element,port,r,editable,movableX,movableY,clearance,rtl,permit=null){
 const obstruction=caretObstruction(editable,element,r);if(!obstruction)return;
 const candidates=[];
 const consider=(vertical,lo,hi)=>{
   const start=vertical?r.top:r.left,end=vertical?r.bottom:r.right,scale=vertical?port.sy:port.sx;
   if(scale<=0||hi-lo<end-start||hi<=lo)return;
   const band=vertical?{...port,top:lo,bottom:hi}:{...port,left:lo,right:hi};
   const desired=minimalViewportShift(start,end,lo,hi,start,end,clearance(r,band,vertical),rtl);
   const extent=vertical?element.scrollHeight-element.clientHeight:element.scrollWidth-element.clientWidth;
   const current=vertical?element.scrollTop:element.scrollLeft;
   const min=vertical||!rtl?0:-extent,max=vertical||!rtl?extent:0;
   const next=Math.max(min,Math.min(max,current-desired/scale)),shift=(current-next)*scale;
   if(Math.abs(shift)<=0.5||start+shift<lo-0.5||end+shift>hi+0.5)return;
   candidates.push({vertical,next,distance:Math.abs(shift)});
 };
 if(movableY&&obstruction.right>r.left&&obstruction.left<r.right){
   consider(true,port.top,Math.min(port.bottom,obstruction.top));
   consider(true,Math.max(port.top,obstruction.bottom),port.bottom);
 }
 if(movableX&&obstruction.bottom>r.top&&obstruction.top<r.bottom){
   consider(false,port.left,Math.min(port.right,obstruction.left));
   consider(false,Math.max(port.left,obstruction.right),port.right);
 }
 candidates.sort((a,b)=>a.distance-b.distance);
 const choice=candidates[0];if(choice){if(permit&&!permit(r,port))return false;writeViewportScroll(element,choice.vertical?element.scrollLeft:choice.next,choice.vertical?choice.next:element.scrollTop);}return true;
}
/** Reveal in the actual nested scrollports, inner first. An outer scrollport
 * receives only the part which the inner port can actually display. */
export function revealViewportTarget(target,{scope=null,caret=false,margin=undefined,blockStart=false,blockEnd=false,semanticBlock=false,imageLead=false,settleOwner=null}={}){
 if(!liveViewportTarget(target,scope))return false;
 const doc         =target.ownerDocument,win=doc.defaultView;
 if(!win)return false;
 const editable=caret?(target.matches('[contenteditable=true]')?target:doc.activeElement):null;
 const useCaret=editable&&target.contains(editable)&&editable.matches('[contenteditable=true]')&&editable.contains(doc.getSelection()?.focusNode);
 // A structural target need not have a DOM caret. A missing caret geometry
 // must not cancel object reveal or substitute a different editor's selection.
 const useImageLead=imageLead&&target.matches('.structured-image-frame');
 const structuralLeading=blockStart&&(semanticBlock||!!settleOwner||!!activeStructuralViewportMutation(target));
 const revealOwner=useCaret?editable:useImageLead||structuralLeading||blockEnd?target:null;
 const leadingBand=(element,box)=>{
   if(box.width<=0||box.height<=0)return null;
   let left=0,right=doc.documentElement.clientWidth;
   for(let node=element.parentElement;node;node=node.parentElement){
     const style=win.getComputedStyle(node),port=scrollport(node,doc);
     if(/auto|scroll|overlay|hidden|clip/.test(style.overflowX)){left=Math.max(left,port.left);right=Math.min(right,port.right);}
   }
   const lo=Math.max(box.left,left),hi=Math.min(box.right,right);
   const x=hi-lo>=1?(lo+hi-1)/2:box.right<=left?Math.max(box.left,box.right-2):Math.min(box.right-1,box.left+1);
   const style=win.getComputedStyle(element),scale=box.height/(element.offsetHeight||box.height||1),line=(parseFloat(style.lineHeight)||parseFloat(style.fontSize)||16)*scale;
   return {left:x,right:Math.min(box.right,x+1),top:blockEnd?Math.max(box.top,box.bottom-Math.max(1,line)):box.top,bottom:blockEnd?box.bottom:Math.min(box.bottom,box.top+Math.max(1,line))};
 };
 const measure=(verifyLeading=false)=>{
   if(useCaret)return caretBox(editable);
   const box=target.getBoundingClientRect();
   // A compact structural clipboard target can fit as a whole. Preserve that
   // useful footprint; only oversized targets use their leading region.
   if(semanticBlock&&!blockEnd&&(blockStart||useImageLead)){
     let usableWidth=doc.documentElement.clientWidth,usableHeight=doc.documentElement.clientHeight;
     for(let node=target.parentElement;node;node=node.parentElement){
       const st=win.getComputedStyle(node),p=scrollport(node,doc);
       if(/auto|scroll|overlay|hidden|clip/.test(st.overflowX))usableWidth=Math.min(usableWidth,p.right-p.left);
       if(/auto|scroll|overlay|hidden|clip/.test(st.overflowY))usableHeight=Math.min(usableHeight,p.bottom-p.top);
     }
     if(box.width>0&&box.height>0&&box.width<=usableWidth+1&&box.height<=usableHeight+1)return box;
   }
   // Follow the actual leading working region of non-text objects, including
   // oversized images, rather than requiring their entire footprint to fit.
   if(useImageLead)return leadingBand(target,box);
   if(!blockStart&&!blockEnd)return box;
   // Structural insertion follows the inserted content's real leading line
   // or visual object. Do not synthesize a fixed-height caret or cell strip.
   const editableTarget=target.matches('[data-structured-editable],[data-editable-block]')?target:
     Array.from         (target.querySelectorAll('[data-structured-editable],[data-editable-block]')).find(node=>node.closest('[data-structured-block-id],[data-block-id]')===target);
   if(editableTarget){
     const walker=doc.createTreeWalker(editableTarget,win.NodeFilter.SHOW_TEXT);
     for(let node=blockEnd?walker.lastChild():walker.nextNode();node;node=blockEnd?walker.previousNode():walker.nextNode()){
       if(!node.nodeValue?.trim())continue;
       const probe=doc.createRange(),offset=blockEnd?node.nodeValue.trimEnd().length-1:node.nodeValue.search(/\S/);probe.setStart(node,offset);probe.setEnd(node,offset+1);
       const line=Array.from(probe.getClientRects()).find(r=>r.height>0);
       if(line)return {left:line.left,right:Math.max(line.right,line.left+1),top:line.top,bottom:line.bottom};
     }
     if(structuralLeading||blockEnd||verifyLeading)return leadingBand(editableTarget,editableTarget.getBoundingClientRect());
     const b=editableTarget.getBoundingClientRect(),style=win.getComputedStyle(editableTarget),lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)||b.height;
     return {left:b.left,right:b.right,top:b.top,bottom:Math.min(b.bottom,b.top+lineHeight)};
   }
   return structuralLeading||blockEnd||verifyLeading?leadingBand(target,box):box;
 };
 // A structural leading line already usable in every port is a no-op, including its hit test.
 if(settleOwner&&revealOwner&&caretGeometryVisible(revealOwner,measure()))return true;
 const rtl=win.getComputedStyle(target).direction==='rtl',inner=[];
 // For a native caret, one visual line of clearance is sufficient. An
 // adaptive object-size margin can unnecessarily move an already comfortable
 // caret merely because the document viewport is large.
 const clearance=(r,p,vertical)=>margin===undefined?Math.min(revealOwner?Math.max(1,r.bottom-r.top):Infinity,adaptiveViewportClearance(vertical?p.bottom-p.top:p.right-p.left,vertical?r.bottom-r.top:r.right-r.left,r.bottom-r.top)):margin;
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
   // A port that needs no movement does not consume a settlement frame.
   // For a table inside a smaller note/document viewport, prefer an attainable
   // reveal in the intersection of the actual usable ports, not a document jump.
   let allowed=false;
   const permit=(box,band)=>{if(!settleOwner||allowed)return true;allowed=settleOwner(element,box,band);return allowed;};
   const usable=(box,band,vertical)=>{
     if(!settleOwner||!element.matches('.structured-table-viewport'))return band;
     const clipped={...band};
     for(let n=element.parentElement;n;n=n.parentElement){
       const st=win.getComputedStyle(n),p=scrollport(n,doc);
       if(n===doc.scrollingElement||/auto|scroll|overlay|hidden|clip/.test(st.overflowY)){clipped.top=Math.max(clipped.top,p.top);clipped.bottom=Math.min(clipped.bottom,p.bottom);}
       if(n===doc.scrollingElement||/auto|scroll|overlay|hidden|clip/.test(st.overflowX)){clipped.left=Math.max(clipped.left,p.left);clipped.right=Math.min(clipped.right,p.right);}
     }
     clipped.top=Math.max(0,clipped.top);clipped.bottom=Math.min(doc.documentElement.clientHeight,clipped.bottom);
     clipped.left=Math.max(0,clipped.left);clipped.right=Math.min(doc.documentElement.clientWidth,clipped.right);
     const start=vertical?box.top:box.left,end=vertical?box.bottom:box.right,lo=vertical?clipped.top:clipped.left,hi=vertical?clipped.bottom:clipped.right;
     const scale=vertical?port.sy:port.sx;
     if(hi<=lo||hi-lo<end-start||scale<=0)return band;
     const shift=minimalViewportShift(start,end,lo,hi,start,end,clearance(box,clipped,vertical),rtl);
     const extent=vertical?element.scrollHeight-element.clientHeight:element.scrollWidth-element.clientWidth;
     const current=vertical?element.scrollTop:element.scrollLeft,reverse=!vertical&&win.getComputedStyle(element).direction==='rtl';
     const wanted=current-shift/scale;
     return wanted>=(reverse?-extent:0)-.5&&wanted<=(reverse?0:extent)+.5?clipped:band;
   };
   if(movableX&&port.sx>0){const band=usable(r,port,false),shift=minimalViewportShift(r.left,r.right,band.left,band.right,r.left,r.right,clearance(r,band,false),rtl);if(Math.abs(shift)>0.5){if(!permit(r,band))return false;writeViewportScroll(element,element.scrollLeft-shift/port.sx,element.scrollTop);}}
   const pinnedOwnCaret=revealOwner&&ownsPinnedHeader(element,doc,port,revealOwner);
   if(movableY&&port.sy>0&&!pinnedOwnCaret){
     const next=visible();if(!next)return false;
     const verticalPort=usable(next,revealOwner?frozenCaretPort(element,doc,port,next,revealOwner):port,true);
     if(!revealOwner||verticalPort.bottom-verticalPort.top>=next.bottom-next.top){
       const shift=minimalViewportShift(next.top,next.bottom,verticalPort.top,verticalPort.bottom,next.top,next.bottom,clearance(next,verticalPort,true));
       if(Math.abs(shift)>0.5){if(!permit(next,verticalPort))return false;writeViewportScroll(element,element.scrollLeft,element.scrollTop-shift/port.sy);}
     }
   }
   if(revealOwner){const current=visible();if(!current)return false;if(avoidCaretObstruction(element,frozenCaretPort(element,doc,port,current,revealOwner),current,revealOwner,movableX,movableY&&!pinnedOwnCaret,clearance,win.getComputedStyle(element).direction==='rtl',permit)===false)return false;}
   inner.push({element,x:clipsX,y:clipsY});
 }
 // A requested caret or structural leading reveal succeeds only if its
 // final working region is actually visible and owned by the target.
 return revealOwner?caretGeometryVisible(revealOwner,measure()):!blockStart&&!blockEnd||caretGeometryVisible(target,measure(true));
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
 let frame=0,settleFrame=0,epoch=viewportIntentEpoch(doc),origin=null;
 const selector='[contenteditable=true][data-structured-editable],[contenteditable=true][data-editable-block]';
 const schedule=event=>{
   const source=event.target?.closest?.(selector);
   if(event.isComposing||!source)return;
   if(event.type==='keydown'&&(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown','Enter','Backspace','Delete','Tab'].includes(event.key)||event.altKey))return;
   if(settleFrame){win.cancelAnimationFrame(settleFrame);settleFrame=0;}
   epoch=viewportIntentEpoch(doc);origin=source;
   if(frame)return;
   frame=win.requestAnimationFrame(()=>{
     frame=0;
     const intent=epoch,source=origin,active=doc.activeElement;
     if(signal.aborted||intent!==viewportIntentEpoch(doc)||!liveViewportTarget(root,root)||activeStructuralViewportMutation(root))return;
     revealEditorCaret(root);
     // Structural keyboard editing can replace the native editable during
     // the same gesture. The new virtual table row may still be settling
     // after focus and the first reveal, even when that first caret fits.
     // Only the new, still-current native selection gets a bounded check.
     // Ordinary typing retains the single-frame path.
     if(source===active||!active?.matches(selector)||!active.closest('.structured-table-viewport')||!root.contains(active)||(active.closest('[data-unified-editor],[data-structured-surface-owner]')||root)!==root)return;
     const selection=doc.getSelection(),node=selection?.focusNode,offset=selection?.focusOffset,anchor=selection?.anchorNode,anchorOffset=selection?.anchorOffset;
     if(!node||!active.contains(node))return;
     let remaining=2;
     const settle=()=>{
       settleFrame=0;
       const live=doc.getSelection();
       if(signal.aborted||intent!==viewportIntentEpoch(doc)||activeStructuralViewportMutation(root)||doc.activeElement!==active||!liveViewportTarget(active,root)||active.dataset.composing==='true'||live?.focusNode!==node||live.focusOffset!==offset||live.anchorNode!==anchor||live.anchorOffset!==anchorOffset)return;
       if(!editorCaretVisible(active))revealEditorCaret(root);
       if(--remaining>0)settleFrame=win.requestAnimationFrame(settle);
     };
     settleFrame=win.requestAnimationFrame(settle);
   });
 };
 for(const type of ['keydown','input','compositionend'])root.addEventListener(type,schedule,{capture:true,signal});
 signal.addEventListener('abort',()=>{if(frame)win.cancelAnimationFrame(frame);if(settleFrame)win.cancelAnimationFrame(settleFrame);},{once:true});
}
