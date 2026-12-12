import {revealViewportTarget,viewportIntentEpoch,writeViewportScroll,editorCaretVisible} from '../global/viewport-intent.js';
function semanticViewportIdentity(target:HTMLElement){
  const block=target.closest('[data-structured-block-id],[data-block-id]');
  const blockId=block?.getAttribute('data-structured-block-id')||block?.getAttribute('data-block-id');
  if(!blockId)return null;
  const cell=target.closest('[data-table-cell-scope],[data-table-cell]');
  const table=cell?.closest('[data-structured-table]');
  const role=target.matches('[data-structured-editable],[data-editable-block]')?'editable':target===block?'block':target.matches('[data-table-cell-scope]')?'cell-scope':target.matches('[data-table-cell]')?'cell':null;
  return role?JSON.stringify([blockId,table?.getAttribute('data-structured-table')||null,cell?.getAttribute('data-table-cell-scope')||cell?.getAttribute('data-table-cell')||null,role]):null;
}
type ScrollPosition={element:HTMLElement;top:number;left:number;key:string};

function ownerKey(element:HTMLElement){
  const table=element.closest('[data-structured-table]');
  return JSON.stringify([element.id||null,element.className,table?.getAttribute('data-structured-table')||null]);
}
function scrollOwners(target:HTMLElement){
  const doc=target.ownerDocument,owners:ScrollPosition[]=[];
  for(let element=target;element;element=element.parentElement){
    const style=doc.defaultView!.getComputedStyle(element);
    if(/auto|scroll|overlay/.test(style.overflowX+' '+style.overflowY)||element===doc.scrollingElement)
      owners.push({element,top:element.scrollTop,left:element.scrollLeft,key:ownerKey(element)});
  }
  return owners;
}
function scrollScale(element:HTMLElement,vertical:boolean){
  if(element===element.ownerDocument.scrollingElement)return 1;
  const rect=element.getBoundingClientRect();
  const visible=vertical?rect.height:rect.width,logical=vertical?element.offsetHeight:element.offsetWidth;
  return visible>0&&logical>0?visible/logical:1;
}

export function captureEditorViewport(target:HTMLElement,host?:HTMLElement){
  const doc=target.ownerDocument;
  const editorHost=host??target.closest('[data-unified-editor],[data-structured-surface-owner]');
  const anchor=target.getBoundingClientRect(),owners=scrollOwners(target);
  const caretTarget=target===doc.activeElement&&target.matches('[contenteditable=true]');
  return {target,anchor,owners,active:doc.activeElement,editorHost,semantic:semanticViewportIdentity(target),intentEpoch:viewportIntentEpoch(doc),caretTarget,caretVisible:caretTarget&&editorCaretVisible(target)};
}

export function editorViewportMoved(capture:ReturnType<typeof captureEditorViewport>){
  const doc=capture.target.ownerDocument,active=doc.activeElement;
  return viewportIntentEpoch(doc)!==capture.intentEpoch||(active!==capture.active&&!(active===doc.body&&!capture.active?.isConnected));
}

export function restoreEditorViewport(capture:ReturnType<typeof captureEditorViewport>,target:HTMLElement,{reveal=false}={}){
  if(!target.isConnected||target.ownerDocument!==capture.target.ownerDocument)return;
  // A semantic block ID can be present in several open editor hosts (Mirror,
  // Library/Learn, or Notes). A stale action must not restore another host's
  // camera even when they share the outer scroll owner.
  if(capture.editorHost&&(!capture.editorHost.isConnected||!capture.editorHost.contains(target)||
    (target.closest('[data-unified-editor],[data-structured-surface-owner]')??capture.editorHost)!==capture.editorHost))return;
  const doc=target.ownerDocument,previous=capture.anchor;
  const sameTarget=target===capture.target||capture.semantic!==null&&capture.semantic===semanticViewportIdentity(target);
  // Both passive anchoring and explicit reveal must yield to a newer gesture.
  if(viewportIntentEpoch(doc)!==capture.intentEpoch)return;
  if(reveal){
    // Render anchoring is separate. Do not rewind the old scroll offsets after
    // a new caret/object has already been placed and revealed by its consumer.
    revealViewportTarget(target,{scope:capture.editorHost,caret:true});return;
  }
  // An unmatched semantic anchor cannot authorize a rewind of the old ports.
  if(!sameTarget&&capture.semantic!==null)return;
  const live=scrollOwners(target),owners:ScrollPosition[]=[];
  for(const previous of capture.owners){
    const exact=live.find(item=>item.element===previous.element);
    const matching=!exact&&!previous.element.isConnected&&sameTarget?live.filter(item=>item.key===previous.key):[];
    const next=exact??(matching.length===1?matching[0]:null);
    if(next)owners.push({...previous,element:next.element});
  }
  for(const {element,top,left} of owners)writeViewportScroll(element,left,top);
  // A replaced, newly introduced scrollport may have no matching old key.
  // It can compensate the exact same semantic anchor, but must never receive
  // another scrollport's old offsets. Retain inner-to-outer live ancestry.
  if(sameTarget&&capture.semantic!==null&&capture.editorHost){
    const scoped=live.filter(item=>owners.some(row=>row.element===item.element)||capture.editorHost.contains(item.element));
    owners.splice(0,owners.length,...scoped);
  }
  if(sameTarget&&!capture.caretTarget){
    const boundsFor=(element:HTMLElement)=>element===doc.scrollingElement?{left:0,top:0,right:doc.documentElement.clientWidth,bottom:doc.documentElement.clientHeight}:element.getBoundingClientRect();
    // A nested table or code scroller can clamp at its boundary. Continue
    // through the actual enclosing scroll owners, recomputing the remaining
    // screen displacement after every clamped write. Never move the anchor
    // when it was already outside a given scrollport before the operation.
    const compensate=verticalAxis=>{
      for(const {element} of owners){
        if(element===target)continue;
        const style=doc.defaultView.getComputedStyle(element),overflow=verticalAxis?style.overflowY:style.overflowX;
        if(element!==doc.scrollingElement&&!/auto|scroll|overlay/.test(overflow))continue;
        if(verticalAxis?element.scrollHeight<=element.clientHeight:element.scrollWidth<=element.clientWidth)continue;
        const b=boundsFor(element),current=target.getBoundingClientRect(),start=verticalAxis?previous.top:previous.left,min=verticalAxis?b.top:b.left,max=verticalAxis?b.bottom:b.right;
        const delta=(verticalAxis?current.top:current.left)-start;
        if(Math.abs(delta)<=1)break;
        const ratio=scrollScale(element,verticalAxis);
        if(start>=min&&start<max&&Number.isFinite(ratio)&&ratio>0){
          if(verticalAxis)writeViewportScroll(element,element.scrollLeft,element.scrollTop+delta/ratio);else writeViewportScroll(element,element.scrollLeft+delta/ratio,element.scrollTop);
        }
      }
    };
    compensate(true);compensate(false);
  }
  // For the same active editable, preserve the current visible caret rather
  // than compensating the top of an oversized block. Never follow a caret
  // that was already outside the viewport (e.g. after manual scrolling).
  if(sameTarget&&capture.caretVisible&&doc.activeElement===target&&!editorCaretVisible(target))
    revealViewportTarget(target,{scope:capture.editorHost,caret:true});
}

/** Action reveal uses only the current insertion geometry. Passive render
 * anchoring happens independently; never rewind an insertion or a realized
 * virtual row to stale pre-mutation offsets. */
export function settleEditorBlockPasteViewport(capture:ReturnType<typeof captureEditorViewport>,target:HTMLElement,{caret=false,realizedPort=null}={}){
 const host=capture?.editorHost,doc=target?.ownerDocument;
 if(!host?.isConnected||!target?.isConnected||doc!==capture.target.ownerDocument||!host.contains(target)||target.closest('[hidden],[inert]')||(target.closest('[data-unified-editor],[data-structured-surface-owner]')??host)!==host||viewportIntentEpoch(doc)!==capture.intentEpoch)return false;
 return revealViewportTarget(target,{scope:host,caret,blockStart:!caret});
}

/** Capture a visible semantic anchor without scanning a large document. The caller
 * owns document/activation identity; this helper never crosses an editor host. */
export function captureEditorRenderViewport(host:HTMLElement,active:Element|null){
 const doc=host.ownerDocument;
 const owns=(target:HTMLElement)=>host.contains(target)&&(target.closest('[data-unified-editor],[data-structured-surface-owner]')??host)===host;
 const scoped=active instanceof HTMLElement&&owns(active)&&semanticViewportIdentity(active)?active:null;
 if(scoped)return captureEditorViewport(scoped,host);
 const bounds=host.getBoundingClientRect(),owners=captureEditorViewport(host,host).owners;
 let top=Math.max(0,bounds.top),bottom=Math.min(doc.documentElement.clientHeight,bounds.bottom),left=Math.max(0,bounds.left),right=Math.min(doc.documentElement.clientWidth,bounds.right);
 for(const {element} of owners){if(element===doc.scrollingElement)continue;const r=element.getBoundingClientRect();top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom);left=Math.max(left,r.left);right=Math.min(right,r.right);}
 if(bottom>top&&right>left){
  for(const y of [top+Math.min(12,(bottom-top)/2),(top+bottom)/2,bottom-1])for(const x of [(left+right)/2,left+(right-left)*.25,right-1]){
   for(const hit of doc.elementsFromPoint(x,y)){
    const block=hit.closest('[data-structured-block-id],[data-block-id]');
    if(block instanceof HTMLElement&&owns(block)&&semanticViewportIdentity(block))return captureEditorViewport(block,host);
   }
  }
 }
 return captureEditorViewport(host,host);
}

export function restoreEditorRenderViewport(capture:ReturnType<typeof captureEditorViewport>,host:HTMLElement){
 if(capture.editorHost!==host||!host.isConnected||host.closest('[hidden],[inert]'))return;
 let target=capture.target.isConnected&&host.contains(capture.target)?capture.target:null;
 if(!target&&capture.semantic){
  const [id]=JSON.parse(capture.semantic),selector='[data-structured-block-id="'+CSS.escape(id)+'"],[data-block-id="'+CSS.escape(id)+'"]';
  for(const row of host.querySelectorAll<HTMLElement>(selector)){
   const candidates=[row,...row.querySelectorAll<HTMLElement>('[data-structured-editable],[data-editable-block],[data-table-cell],[data-table-cell-scope]')];
   target=candidates.find(candidate=>(candidate.closest('[data-unified-editor],[data-structured-surface-owner]')??host)===host&&semanticViewportIdentity(candidate)===capture.semantic)??null;
   if(target)break;
  }
 }
 restoreEditorViewport(capture,target??host);
}

/** Capture the canonical removal boundary, not the disappearing DOM rectangle.
 * A structural cut retains its existing unselected insertion-gap semantics. */
export function captureStructuredCutBoundary(adapter,host,roots){
 const first=adapter.findBlockRef(roots[0]?.id||roots[0]),removed=new Set(roots.map(block=>block.id||block));
 const siblings=first?.parent?.children||adapter.transactionOwner.readonlySnapshot().blocks;
 const next=first&&siblings.slice(first.index+1).find(block=>!removed.has(block.id));
 const previous=first&&siblings.slice(0,first.index).reverse().find(block=>!removed.has(block.id));
 return {viewport:captureEditorViewport(host,host),documentId:adapter.identity().id,activation:adapter.transactionOwner.activeDocumentGeneration,anchorIds:[next?.id,previous?.id,first?.parent?.id].filter(Boolean)};
}
export function settleStructuredCutBoundary(boundary,adapter,host,realize=null){
 if(!boundary||boundary.documentId!==adapter.identity().id||boundary.activation!==adapter.transactionOwner.activeDocumentGeneration||viewportIntentEpoch(host.ownerDocument)!==boundary.viewport.intentEpoch||!host.isConnected||host.closest('[hidden],[inert]'))return false;
 const active=host.ownerDocument.activeElement;
 if(active!==host.ownerDocument.body&&!host.contains(active))return false;
 for(const id of boundary.anchorIds){
  if(!adapter.findBlockRef(id))continue;
  const selector='[data-structured-block-id="'+CSS.escape(id)+'"],[data-table-cell-scope="'+CSS.escape(id)+'"],[data-table-cell="'+CSS.escape(id)+'"]';
  let target=host.querySelector(selector);if(!target&&realize){realize(id);target=host.querySelector(selector);}
  if(target&&!target.closest('[hidden],[inert]')){host.focus({preventScroll:true});return settleEditorBlockPasteViewport(boundary.viewport,target);}
 }
 const target=host.querySelector('[data-structured-block-id],[data-structured-editable]');
 if(target){host.focus({preventScroll:true});return settleEditorBlockPasteViewport(boundary.viewport,target);}
 host.focus({preventScroll:true});return true;
}
