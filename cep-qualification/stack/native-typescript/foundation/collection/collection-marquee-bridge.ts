// Physical blank side space belongs to the structured marquee, never to
// native text, controls, block handles or a nested table-cell editor.
export function structuredBlockSideGutter(root,target,event){
 const row=target?.closest?.('[data-structured-block-id]');
 if(!row||!root.contains(row)||row.closest('[data-table-cell]')||target.closest('button,input,select,textarea,a,summary,[role=button],[contenteditable=true],[data-structured-editable],[data-editable-block],[data-structured-block-handle],[data-structured-insertion-trigger],[data-image-resize],[data-table-resize],[data-structured-table],.xterm,[data-input-owner]'))return false;
 const body=row.querySelector(':scope > .blockcontent > .blockbody,:scope > .blockcontent > .structured-image,:scope > .blockcontent > [data-structured-table],:scope > .blockcontent > .toggle-shell');
 if(!body||body.contains(target)||!target.contains(body)&&!row.contains(target))return false;
 const a=row.getBoundingClientRect(),b=body.getBoundingClientRect(),x=event.clientX,y=event.clientY;
 return b.width>0&&b.height>0&&x>=a.left&&x<a.right&&y>=a.top&&y<a.bottom&&(x<b.left||x>=b.right);
}

/** Opt-in rectangle hit testing; all selection state remains with the supplied canonical owner. */
type MarqueeGesture = {pointer:number;x:number;y:number;active:boolean;baseline:string[];initial:string[];mode:string;contained:boolean;scrollTop:number;scrollLeft:number};
type MarqueeOptions = {root:HTMLElement;rows:()=>HTMLElement[];rowId:(row:HTMLElement)=>string;readSelection:()=>Iterable<string>;writeSelection:(ids:string[])=>void;onStart?:()=>void;onFinish?:(cancelled:boolean)=>void;scrollRoot?:HTMLElement|null;clipToRoot?:boolean;safeTarget?:((target:Element,event:PointerEvent)=>boolean)|null;owner?:string;bind?:boolean};
export class CollectionMarqueeInteractionBridge{
 declare root: HTMLElement;
 declare rows: ()=>HTMLElement[];
 declare rowId: (row:HTMLElement)=>string;
 declare readSelection: ()=>Iterable<string>;
 declare writeSelection: (ids:string[])=>void;
 declare onFinish: (cancelled:boolean)=>void;
 declare onStart: ()=>void;
 declare scrollRoot: HTMLElement|null;
 declare clipToRoot: boolean;
 declare safeTarget: ((target:Element,event:PointerEvent)=>boolean)|null;
 declare owner: string;
 declare window: Window;
 declare gesture: MarqueeGesture|null;
 declare box: HTMLDivElement|null;
 declare down: (event:PointerEvent)=>boolean;
 declare move: (event:PointerEvent)=>boolean;
 declare up: (event:PointerEvent)=>boolean;
 private cancelKey:(event:KeyboardEvent)=>void;
 private blur:()=>void;
 private scroll:()=>void;
 private lostCapture:(event:PointerEvent)=>void;
 private scrollFrame=0;
 private lastPointer:PointerEvent|null=null;
 constructor({root,rows,rowId,readSelection,writeSelection,onStart=()=>{},onFinish=()=>{},scrollRoot=null,clipToRoot=false,safeTarget=null,owner='CollectionMarqueeInteractionBridge',bind=true}:MarqueeOptions){Object.assign(this,{root,rows,rowId,readSelection,writeSelection,onStart,onFinish,scrollRoot,clipToRoot,safeTarget,owner});this.gesture=null;this.box=null;this.down=e=>this.start(e);this.move=e=>this.update(e);this.up=e=>this.finish(e);const win=root.ownerDocument.defaultView;if(!win)throw Error('COLLECTION_MARQUEE_WINDOW_REQUIRED');if(bind){root.addEventListener('pointerdown',this.down);win.addEventListener('pointermove',this.move);win.addEventListener('pointerup',this.up);win.addEventListener('pointercancel',this.up);}this.window=win;root.dataset.marqueeInteractionOwner=owner;}
 start(event:PointerEvent){const raw=event.target;if(!raw||typeof (raw as Element).closest!=='function')return false;const target=raw as Element;if(event.defaultPrevented||this.gesture||event.button!==0||target.closest('button,input,select,textarea,a,[role="button"]')||target.closest('[contenteditable="true"]')&&!(this.owner==='StructuredBlockMarquee'&&this.root.dataset.structuredSelectionMode==='blocks'&&this.safeTarget?.(target,event))||this.safeTarget&&!this.safeTarget(target,event))return false;event.preventDefault();this.gesture={pointer:event.pointerId,x:event.clientX,y:event.clientY,active:false,baseline:[...this.readSelection()],initial:event.ctrlKey||event.metaKey||event.shiftKey||event.altKey?[...this.readSelection()]:[],mode:event.altKey?'subtract':event.ctrlKey||event.metaKey||event.shiftKey?'add':'replace',contained:this.root.dataset.marqueeContainment==='contained',scrollTop:this.scrollRoot?.scrollTop||0,scrollLeft:this.scrollRoot?.scrollLeft||0};this.lastPointer=event;this.onStart();this.scroll??=()=>{if(this.lastPointer)this.update(this.lastPointer);};this.scrollRoot?.addEventListener('scroll',this.scroll);this.cancelKey??=event=>{if(event.key==='Escape'&&this.gesture){event.preventDefault();event.stopImmediatePropagation();this.cancel();}};this.blur??=()=>this.cancel();this.lostCapture??=event=>{if(event.pointerId===this.gesture?.pointer)this.cancel();};this.root.addEventListener('lostpointercapture',this.lostCapture);this.window.addEventListener('keydown',this.cancelKey,true);this.window.addEventListener('blur',this.blur);return true;}
 private autoScroll(){
   if(this.scrollFrame||!this.scrollRoot||!this.lastPointer)return;
   const element=this.scrollRoot,{clientX:x,clientY:y}=this.lastPointer,bounds=element.getBoundingClientRect();
   const edge=(value:number,min:number,max:number)=>value<min+22?-Math.min(18,min+22-value):value>max-22?Math.min(18,value-max+22):0;
   const dx=edge(x,bounds.left,bounds.right),dy=edge(y,bounds.top,bounds.bottom);
   if(!dx&&!dy)return;
   this.scrollFrame=this.window.requestAnimationFrame(()=>{
     this.scrollFrame=0;
     if(!this.lastPointer||!this.root.isConnected)return;
     const top=element.scrollTop,left=element.scrollLeft;
     element.scrollBy(dx,dy);
     if(top!==element.scrollTop||left!==element.scrollLeft)this.update(this.lastPointer);
   });
 }
 update(event:PointerEvent){const g=this.gesture;if(!g||event.pointerId!==g.pointer)return false;if(!this.root.isConnected){this.cancel(false);return false;}if(!g.active&&Math.hypot(event.clientX-g.x,event.clientY-g.y)<5)return true;if(!g.active){try{this.root.setPointerCapture(g.pointer);}catch{/* Synthetic and ended pointers have window-level cleanup. */}}g.active=true;this.lastPointer=event;const x=g.x-((this.scrollRoot?.scrollLeft||0)-g.scrollLeft),y=g.y-((this.scrollRoot?.scrollTop||0)-g.scrollTop),clip=this.clipToRoot?(this.scrollRoot||this.root).getBoundingClientRect():null,rect={left:Math.max(clip?.left??-Infinity,Math.min(x,event.clientX)),top:Math.max(clip?.top??-Infinity,Math.min(y,event.clientY)),right:Math.min(clip?.right??Infinity,Math.max(x,event.clientX)),bottom:Math.min(clip?.bottom??Infinity,Math.max(y,event.clientY))};if(!this.box){this.box=this.root.ownerDocument.createElement('div');this.box.dataset.marqueeOverlay=this.owner;this.box.style.cssText='position:fixed;pointer-events:none;z-index:60;border:1px solid var(--accent,#38c7ff);background:rgba(56,199,255,.1);';this.root.ownerDocument.body.append(this.box);}Object.assign(this.box.style,{left:rect.left+'px',top:rect.top+'px',width:Math.max(1,rect.right-rect.left)+'px',height:Math.max(1,rect.bottom-rect.top)+'px'});const hits=this.rows().filter(row=>{const b=row.getBoundingClientRect();return b.width>0&&b.height>0&&rect.right>=rect.left&&rect.bottom>=rect.top&&(g.contained?b.left>=rect.left&&b.right<=rect.right&&b.top>=rect.top&&b.bottom<=rect.bottom:!(b.right<rect.left||b.left>rect.right||b.bottom<rect.top||b.top>rect.bottom));}).map(this.rowId);const hitIds=new Set(hits);this.writeSelection(g.mode==='subtract'?g.baseline.filter(id=>!hitIds.has(id)):[...new Set([...g.initial,...hits])]);this.autoScroll();return true;}
 finish(event?:PointerEvent,notify=true){if(!this.gesture||event?.pointerId!==undefined&&event.pointerId!==this.gesture.pointer)return false;if(event?.type==='pointerup'&&(this.gesture.active||Math.hypot(event.clientX-this.gesture.x,event.clientY-this.gesture.y)>=5))this.update(event);if(!this.gesture)return false;const {active,pointer}=this.gesture,cancelled=event?.type==='pointercancel';if(cancelled)this.writeSelection(this.gesture.baseline);this.gesture=null;this.lastPointer=null;this.root.removeEventListener('lostpointercapture',this.lostCapture);if(this.root.hasPointerCapture(pointer))this.root.releasePointerCapture(pointer);this.window.cancelAnimationFrame(this.scrollFrame);this.scrollFrame=0;this.scrollRoot?.removeEventListener('scroll',this.scroll);this.box?.remove();this.box=null;this.window.removeEventListener('keydown',this.cancelKey,true);this.window.removeEventListener('blur',this.blur);if(active&&notify&&this.root.isConnected)this.onFinish(cancelled);return active;}
 cancel(notify=true){if(!this.gesture)return false;this.writeSelection(this.gesture.baseline);return this.finish({pointerId:this.gesture.pointer,type:'pointercancel'} as PointerEvent,notify);}
 dispose(){this.cancel(false);this.root.removeEventListener('pointerdown',this.down);this.window.removeEventListener('pointermove',this.move);this.window.removeEventListener('pointerup',this.up);this.window.removeEventListener('pointercancel',this.up);}
}
