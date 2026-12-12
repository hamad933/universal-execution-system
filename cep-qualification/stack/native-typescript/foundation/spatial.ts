import {minimalViewportShift} from './global/viewport-intent.js';
import {workspaceVisibility} from './global/preferences/workspace-view.js';
import {renderSpatialCollections,raiseSpatialCollectionHandles,spatialCollectionBounds} from './spatial/collections.js';
import {SpatialModel} from './models.js';
import {gestureIntent,SPATIAL_INTERACTION_OWNER_ID,SPATIAL_INTERACTION_CONTRACT,SpatialInteractionKernel} from './spatial/interaction-kernel.js';
import {SPATIAL_SELECTION_OWNER_ID,SPATIAL_SELECTION_CONTRACT,SPATIAL_NEIGHBOR_POLICY,SPATIAL_SELECTION_SUBCONTRACTS,spatialCurveIntersectsRect} from './spatial/selection-kernel.js';
import {mountSpatialPresentation,spatialCaptionPlacements,renderSpatialNode,renderSpatialRelation,renderMultiSelectionGroupBoundary,spatialReadout,spatialShellMarkup,spatialRelationGeometry} from './spatial/presentation.js';
export {SPATIAL_SELECTION_OWNER_ID,SPATIAL_SELECTION_CONTRACT,SPATIAL_NEIGHBOR_POLICY,SPATIAL_SELECTION_SUBCONTRACTS,SpatialSelectionNavigationKernel,createSpatialProjectionDescriptor} from './spatial/selection-kernel.js';
export {SPATIAL_FOCUS_CONTRACT,SpatialFocusContract} from './spatial/focus-contract.js';
export {SPATIAL_ACCESSIBLE_NAVIGATOR_CONTRACT,SpatialAccessibleNavigator} from './spatial/accessible-navigator.js';
export {gestureIntent,SPATIAL_INTERACTION_OWNER_ID,SPATIAL_INTERACTION_CONTRACT,SpatialInteractionKernel} from './spatial/interaction-kernel.js';
export {SPATIAL_PRESENTATION_OWNER_ID,SPATIAL_PRESENTATION_CONTRACT} from './spatial/presentation.js';

const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const SPATIAL_KEYBOARD_CONTRACT=Object.freeze({id:'SpatialKeyboardSemantics',version:'1.2.0',owner:SPATIAL_SELECTION_OWNER_ID,focus:'Arrow',extendSelection:'Shift+Arrow',camera:'Alt+Arrow',moveSelection:'Control+Arrow or Meta+Arrow',accessibleNext:'ArrowDown',accessiblePrevious:'ArrowUp',accessibleNeighbor:'ArrowLeft or ArrowRight',activate:'Enter',select:'Space',context:'Shift+F10',editRelation:'F2',reverseRelation:'Shift+R',cancel:'Escape',reverse:'Escape'});

type SpatialContextState = {pointerId:number;x:number;y:number;phase:'drag'|'awaiting-own-context';expiresAt:number};
export class ContextSuppressionGate {
  clock:()=>number;ttl:number;state:SpatialContextState|null;timer:ReturnType<typeof setTimeout>|null;
  constructor(clock=()=>performance.now(),ttl=260){this.clock=clock;this.ttl=ttl;this.state=null;this.timer=null;}
  arm(pointerId,x,y){this.cancel();this.state={pointerId,x,y,phase:'drag',expiresAt:Infinity};}
  finish(pointerId,x,y){if(!this.state||this.state.pointerId!==pointerId)return this.cancel();this.state={pointerId,x,y,phase:'awaiting-own-context',expiresAt:this.clock()+this.ttl};this.timer=setTimeout(()=>this.cancel(),this.ttl);return true;}
  cancel(){if(this.timer)clearTimeout(this.timer);this.timer=null;this.state=null;return false;}
  consume(event){const state=this.state;if(!state)return false;if(state.phase!=='awaiting-own-context'||this.clock()>state.expiresAt){this.cancel();return false}const near=Math.hypot((event.clientX??state.x)-state.x,(event.clientY??state.y)-state.y)<=16,own=event.ctrlKey===true&&near;this.cancel();return own;}
  inspect(){return this.state?{phase:this.state.phase,pointerId:this.state.pointerId,expiresAt:this.state.expiresAt}:null;}
}

type SpatialViewCallbacks = {
 change?:()=>void;
 afterRender?:()=>void;
 select?:(ids:string[],receipt?:any)=>void;
 edgeSelect?:(id:string|null)=>void;
 open?:(id:string,context?:{route:string})=>void;
 context?:(x:number,y:number,target?:{kind:string;id:string|null;selectedIds:string[]})=>void;
 relation?:(id:string)=>void;
 historyScope?:()=>string|null;
 collectionOwner?:{model:SpatialModel;historyScope:()=>string|null};}; // Alternate views delegate durable history to the canonical model.
type SpatialPointerGesture = {
 kind:string;
 start:{x:number;y:number};last:{x:number;y:number};node:string|null;
 moved:boolean;before:ReturnType<SpatialModel['snapshot']>;
 selection:string[];add:boolean;ctrlRight:boolean;pointerId:number;
 beforeMaterialized?:boolean;modified?:boolean;selectionReceipt?:any;selectionBounds?:Map<string,any>;selectionMode?:string;contained?:boolean;range?:boolean;typedCandidates?:any[];typedSelection?:any[];
};
export class SpatialView {
  static instanceCount:number;
  host:HTMLElement;model:SpatialModel;callbacks:SpatialViewCallbacks;grid?:boolean;
  space:boolean;contextGate:ContextSuppressionGate;
  selectedEdge:string|null;instanceId:string;svg:SVGSVGElement;
  navigatorElement:HTMLElement;lastClick:{id:string;time:number}|null;
  minimap:boolean;selectedCollectionId:string|null=null;collectionDropTarget:string|null=null;membershipDropActive=false;
  labelLayoutEpoch=0;
  private pointerGesture:SpatialPointerGesture|null=null;
  get gesture(){return this.pointerGesture;}
  set gesture(value:SpatialPointerGesture|null){this.pointerGesture=value;if(this.svg){if(value)this.svg.dataset.activePointerGesture='true';else delete this.svg.dataset.activePointerGesture;}}
  private viewportReframeHolds=0;
  private suppressClickUntil=0;
  private captionGeometryById=new Map<string,any>();
  private captionGeometryScale=0;
  private viewportProjection:{key:string;nodeIds:string[];edgeIds:string[]}|null=null;
  private nodeElements=new Map<string,SVGElement>();
  private navElements=new Map<string,HTMLElement>();
  private navigatorWindowKey="";
  navigatorProjectionKey:string|undefined=undefined;
  private minimapGeometryKey="";
  private minimapSelectionRevision=-1;
  resizeObserver:ResizeObserver|null=null;lastViewport:{width:number;height:number}|null=null;
  renderCache:{key:string;selected:Set<string>;tabTarget:string|null;changedNodeIds:string[];full:boolean;camera?:string;geometryKey?:string}=null;
  captionPlacementCache:{key:string;placements:ReturnType<typeof spatialCaptionPlacements>}|null=null;
  onWindowBlur=()=>{if(this.gesture){this.cancelGesture();this.render();}this.contextGate.cancel();};
  onGestureEscape=(event:KeyboardEvent)=>{if(event.key!=='Escape'||!this.gesture||!['marquee','move','pan','pending-pan'].includes(this.gesture.kind))return;event.preventDefault();event.stopImmediatePropagation();this.cancelGesture();this.render();this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());};
  onVisibilityChange=()=>{if(document.hidden)this.onWindowBlur();};
  constructor(host,nodes,edges,callbacks={}){
    this.host=host;this.model=new SpatialModel(nodes,edges);this.callbacks=callbacks;this.space=false;this.gesture=null;this.contextGate=new ContextSuppressionGate();this.selectedEdge=null;this.lastClick=null;this.minimap=true;
    SpatialView.instanceCount=(SpatialView.instanceCount||0)+1;this.instanceId=`spatial-${SpatialView.instanceCount}`;
    this.host.innerHTML=spatialShellMarkup(this.instanceId);mountSpatialPresentation(this.host);
    this.svg=this.host.querySelector<SVGSVGElement>('.spatial-canvas');this.navigatorElement=this.host.querySelector<HTMLElement>('.spatial-accessible-nav');this.bind();this.render();
    if(typeof ResizeObserver!=='undefined'){this.resizeObserver=new ResizeObserver(()=>{
      if(!this.host.isConnected||!this.host.contains(this.svg)){this.resizeObserver?.disconnect();return;}
      const width=this.svg.clientWidth,height=this.svg.clientHeight,previous=this.lastViewport;
      this.lastViewport={width,height};if(!width||!height||!previous?.width||!previous?.height)return;
      if(width===previous.width&&height===previous.height)return;
      if(this.viewportReframeHolds){this.render();return;}
      // Layout allocation is not a user camera command. Keep the current
      // world-to-viewport mapping when panes open/close or scale changes.
      this.render();
    });this.resizeObserver.observe(this.host);}

  }
  /** A temporary layout override must not become an implicit pan/zoom action.
   * Intentional user camera commands remain live. Release is idempotent. */
  suspendViewportReframe(){this.viewportReframeHolds++;let active=true;return ()=>{if(!active)return;active=false;this.viewportReframeHolds=Math.max(0,this.viewportReframeHolds-1);};}
  setActiveMode(mode){return this.model.setActiveMode(mode);}
  dispose(){this.resizeObserver?.disconnect();this.resizeObserver=null;this.contextGate.cancel();window.removeEventListener('blur',this.onWindowBlur);window.removeEventListener('keydown',this.onGestureEscape,true);document.removeEventListener('visibilitychange',this.onVisibilityChange);}
  nodeElement(id:string){return this.nodeElements.get(id)||null;}
  selectionDescriptor(){return this.model.selectionKernel.descriptorReceipt();}
  selectionReceipt(action='spatial-view'){return this.model.selectionKernel.receipt(action);}
  restoreTransientSelection(receipt:any){this.render();const restored=this.model.selectionKernel.restoreTransientReceipt(receipt),refs=restored.selectedRefs;this.selectedEdge=refs.length===1&&refs[0].kind==='edge'?refs[0].id:null;this.selectedCollectionId=refs.length===1&&refs[0].kind==='collection'?refs[0].id:null;this.render();return restored;}
  selectTyped(ref,modifiers:any={}){this.model.syncSelectionProjection();this.model.selectionKernel.setTypedProjection([...this.model.projectedEdges().map(edge=>({kind:'edge' as const,id:edge.id})),...this.model.collections.map(group=>({kind:'collection' as const,id:group.id}))]);const receipt=this.model.selectionKernel.selectTyped(ref,modifiers),refs=receipt.selectedRefs;this.selectedEdge=refs.length===1&&refs[0].kind==='edge'?refs[0].id:null;this.selectedCollectionId=refs.length===1&&refs[0].kind==='collection'?refs[0].id:null;this.render();this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());this.callbacks.edgeSelect?.(this.selectedEdge);return receipt;}
  clearSelection(source='spatial-view-clear'){this.selectedCollectionId=null;this.selectedEdge=null;const receipt=this.model.selectionKernel.clear({source});this.render();this.callbacks.select?.([...receipt.selectedIds],receipt);return receipt;}
  setSelectedEdge(id=null){const model=this.model,kernel=model.selectionKernel;model.syncSelectionProjection();const edges=model.projectedEdges();kernel.setTypedProjection([...edges.map(edge=>({kind:'edge' as const,id:edge.id})),...model.collections.map(group=>({kind:'collection' as const,id:group.id}))]);const refs=kernel.selectedRefs(),target=id?edges.find(edge=>edge.id===id)||edges.find(edge=>edge.id==='edge:'+id):null;if(target){if(refs.length!==1||refs[0].kind!=='edge'||refs[0].id!==target.id)kernel.selectTyped({kind:'edge',id:target.id},{source:'edge-selection-owner'});this.selectedCollectionId=null;}else if(refs.some(ref=>ref.kind==='edge'))kernel.projectTyped(refs.filter(ref=>ref.kind!=='edge'),{source:'edge-selection-clear'});this.selectedEdge=target?.id||null;for(const edge of this.svg.querySelectorAll<SVGElement>('[data-edge]'))edge.setAttribute('aria-pressed',String(edge.dataset.edge===this.selectedEdge));const readout=this.host.querySelector('.spatial-readout'),selection=this.selectionDescriptor();if(readout)readout.textContent=spatialReadout({zoom:this.model.camera.zoom,selectionCount:selection.typedSelectionCount,nodeCount:this.model.projectedNodes().length,relationSelected:!!this.selectedEdge});if(typeof window!=='undefined')(window as any).CEPFoundation?.spatialTools?.render(this);return this.selectedEdge;}
  render({focusId=null}={}){
    const activeNode=(document.activeElement as HTMLElement|null)?.dataset?.node||null,activeEdge=(document.activeElement as HTMLElement|null)?.dataset?.edge||null,navFocused=document.activeElement===this.navigatorElement;
    this.model.syncSelectionProjection();const m=this.model,allNodes=m.projectedNodes(),ids=new Set(allNodes.map(node=>node.id)),allEdges=m.projectedEdges(allNodes),c=m.camera,nodeById=new Map(allNodes.map(n=>[n.id,n])),selection=this.selectionDescriptor(),desiredFocus=focusId||activeNode||selection.focusId,nodeTabTarget=desiredFocus||allNodes[0]?.id,markerId=`${this.instanceId}-arrow`,gridId=`${this.instanceId}-grid`;
    const captionFontScale=Math.max(1,Math.min(1.5,parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--foundation-scale'))||1)),padding=512*captionFontScale,viewport={x:-c.x/c.zoom-padding,y:-c.y/c.zoom-padding,width:this.svg.clientWidth/c.zoom+padding*2,height:this.svg.clientHeight/c.zoom+padding*2},intersects=(x,y,width,height)=>x+width>=viewport.x&&y+height>=viewport.y&&x<=viewport.x+viewport.width&&y<=viewport.y+viewport.height;
    // The logical universe and selection stay complete. Only actual viewport
    // presentation is materialized; no node/edge or aggregate content is capped.
    const worldGeometryKey=JSON.stringify([allNodes.map(n=>[n.id,n.x,n.y,n.locked,n.spatialGroupId]),m.collections]),projectionKey=JSON.stringify([worldGeometryKey,allNodes.map(n=>[(n as any).width,(n as any).height]),allEdges.map(e=>[e.id,e.source,e.target]),c,this.svg.clientWidth,this.svg.clientHeight,captionFontScale]);
    if(this.host.hasAttribute('data-cep-navigator-open'))this.navigatorProjectionKey=JSON.stringify([worldGeometryKey,allNodes.map(n=>[n.id,n.label,(n as any).width,(n as any).height]),allEdges.map(e=>[e.id,e.source,e.target])]);
    // Selection/focus does not change viewport geometry. Cache only identities;
    // resolve current records on every paint so labels and metadata cannot stale.
    if(this.viewportProjection?.key!==projectionKey){
      const visible=allNodes.filter(node=>intersects(node.x,node.y,(node as any).width||132,(node as any).height||62)),visibleIds=new Set(visible.map(node=>node.id)),visibleEdges=allEdges.filter(edge=>{if(visibleIds.has(edge.source)||visibleIds.has(edge.target))return true;const source=nodeById.get(edge.source),target=nodeById.get(edge.target),numbers=spatialRelationGeometry(source,target).d.match(/-?[0-9.]+/g).map(Number),points=[];for(let i=0;i<8;i+=2)points.push({x:numbers[i],y:numbers[i+1]});return spatialCurveIntersectsRect(points,viewport,9/c.zoom);});
      this.viewportProjection={key:projectionKey,nodeIds:visible.map(node=>node.id),edgeIds:visibleEdges.map(edge=>edge.id)};
    }
    const edgeById=new Map(allEdges.map(edge=>[edge.id,edge])),nodes=this.viewportProjection.nodeIds.map(id=>nodeById.get(id)),edges=this.viewportProjection.edgeIds.map(id=>edgeById.get(id));

    // Caption geometry is independent of a single selected node and camera pan.
    // Keep one exact presentation input only; domain records remain authoritative.
    const captionKey=JSON.stringify([captionFontScale,nodes.map(n=>[n.id,n.x,n.y]),edges.map(e=>[e.source,e.target,(e as any).label||e.type]),m.selection.size>1&&this.gesture?.kind!=='marquee'?[...m.selection]:[]]);
    if(this.captionPlacementCache?.key!==captionKey&&(!this.captionPlacementCache||!this.gesture||!['move','collection'].includes(this.gesture.kind)))this.captionPlacementCache={key:captionKey,placements:spatialCaptionPlacements(nodes,captionFontScale,edges,m.selection,nodeById)};
    if(this.captionGeometryScale!==captionFontScale){this.captionGeometryById.clear();this.captionGeometryScale=captionFontScale;}for(const id of this.captionGeometryById.keys())if(!ids.has(id))this.captionGeometryById.delete(id);for(const [id,caption] of this.captionPlacementCache.placements)this.captionGeometryById.set(id,caption);const captions=this.captionGeometryById;
    m.selectionKernel.setTypedProjection([...allEdges.map(edge=>({kind:'edge' as const,id:edge.id})),...m.collections.map(group=>({kind:'collection' as const,id:group.id}))]);const typedRefs=m.selectionKernel.selectedRefs(),selectedEdges=new Set(typedRefs.filter(ref=>ref.kind==='edge').map(ref=>ref.id)),selectedCollections=new Set(typedRefs.filter(ref=>ref.kind==='collection').map(ref=>ref.id));this.selectedEdge=typedRefs.length===1&&typedRefs[0].kind==='edge'?typedRefs[0].id:null;if(selectedEdges.size||selectedCollections.size){this.selectedCollectionId=typedRefs.length===1&&typedRefs[0].kind==='collection'?typedRefs[0].id:null;}
    const workspaceValues=typeof window==='undefined'?{}:window.CEPFoundation?.preferences?.values?.()||{},gridVisibility=workspaceVisibility(workspaceValues,'grid').mode,minimapVisibility=workspaceVisibility(workspaceValues,'minimap').mode,renderGrid=gridVisibility==='auto'?this.grid:gridVisibility==='show',renderMinimap=minimapVisibility==='auto'?this.minimap:minimapVisibility==='show';
    const renderKey=JSON.stringify([nodes,edges,m.collections,[...selectedEdges],[...selectedCollections],this.selectedCollectionId,this.collectionDropTarget,this.membershipDropActive,captionFontScale,renderGrid,renderMinimap,captionKey]);
    const geometryKey=worldGeometryKey+'|'+JSON.stringify(c);
    const previous=this.renderCache,fast=previous?.key===renderKey&&!!this.svg.querySelector('[data-spatial-world]');
    let changedNodeIds:string[]=nodes.map(node=>node.id);
    if(fast){
      const world=this.svg.querySelector('[data-spatial-world]');world.setAttribute('transform',`translate(${c.x},${c.y}) scale(${c.zoom})`);
      const changed=new Set<string>([...[...previous.selected].filter(id=>!m.selection.has(id)),...[...m.selection].filter(id=>!previous.selected.has(id)),...(previous.tabTarget!==nodeTabTarget?[previous.tabTarget,nodeTabTarget]:[])].filter(Boolean) as string[]);
      changedNodeIds=[...changed];if(!changed.size&&previous.camera===JSON.stringify(c)&&this.gesture?.kind!=='marquee'&&!this.svg.querySelector('.marquee')){this.renderNavigatorWindow(nodeById);if(focusId)this.nodeElements.get(focusId)?.focus({preventScroll:true});return;}
      for(const id of changed){const node=nodeById.get(id);if(!node)continue;const element=this.nodeElements.get(id);if(element){element.setAttribute('aria-pressed',String(m.selection.has(id)));element.setAttribute('tabindex',nodeTabTarget===id?'0':'-1');const outline=element.querySelector('.node-surface');outline?.setAttribute('stroke',m.selection.has(id)?'var(--accent)':'transparent');outline?.setAttribute('stroke-width',m.selection.has(id)?'2':'0');if(m.selection.has(id)&&world.lastElementChild!==element)world.append(element);}this.navElements.get(id)?.setAttribute('aria-selected',String(m.selection.has(id)));}
      const navOrder=this.model.selectionKernel.descriptor.order,focusIndex=Math.max(0,navOrder.indexOf(selection.focusId));if(navOrder.length)this.navigatorElement.setAttribute('aria-activedescendant',`${this.instanceId}-nav-option-${focusIndex}`);
      this.host.querySelector('.spatial-readout').textContent=spatialReadout({zoom:c.zoom,selectionCount:selection.typedSelectionCount,nodeCount:allNodes.length,relationSelected:!!this.selectedEdge});
    }else{
    this.svg.innerHTML=`<defs><pattern id="${gridId}" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="var(--line2)"/></pattern><marker id="${markerId}" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10z" fill="var(--text3)"/></marker></defs><g data-spatial-world transform="translate(${c.x},${c.y}) scale(${c.zoom})">${renderGrid!==false?`<rect data-spatial-grid pointer-events="none" x="${viewport.x}" y="${viewport.y}" width="${viewport.width}" height="${viewport.height}" fill="url(#${gridId})"/>`:''}${renderSpatialCollections(m.collections,this.membershipDropActive&&this.gesture?.before?.nodes?this.gesture.before.nodes:allNodes,!m.canMutateGeometry(),this.collectionDropTarget,{captions,fontScale:captionFontScale,instanceId:this.instanceId,selectedId:this.selectedCollectionId,selectedIds:selectedCollections})}${renderMultiSelectionGroupBoundary({nodes:allNodes,selectedIds:m.selection})}${edges.map(edge=>{const source=nodeById.get(edge.source),target=nodeById.get(edge.target);return source&&target?renderSpatialRelation({edge,source,target,selected:this.selectedEdge===edge.id||selectedEdges.has(edge.id),tabbable:activeEdge===edge.id,markerId}):''}).join('')}${[...nodes.filter(node=>!m.selection.has(node.id)),...nodes.filter(node=>m.selection.has(node.id))].map(node=>renderSpatialNode({node,fontScale:captionFontScale,caption:captions.get(node.id),selected:m.selection.has(node.id),tabbable:nodeTabTarget===node.id})).join('')}</g>`;
    raiseSpatialCollectionHandles(this.svg);

    this.host.querySelector('.spatial-readout').textContent=spatialReadout({zoom:c.zoom,selectionCount:selection.typedSelectionCount,nodeCount:allNodes.length,relationSelected:!!this.selectedEdge});
    this.nodeElements=new Map([...this.svg.querySelectorAll<SVGElement>('[data-node]')].map(element=>[element.dataset.node,element]));
    }
    if(fast)raiseSpatialCollectionHandles(this.svg);
    this.renderNavigatorWindow(nodeById);this.renderMinimap(allNodes,nodeById,worldGeometryKey,renderMinimap!==false);const grid=this.svg.querySelector('[data-spatial-grid]');if(grid)for(const [key,value] of Object.entries(viewport))grid.setAttribute(key,String(value));
    this.svg.querySelector('.marquee')?.remove();if(this.gesture?.kind==='marquee'){const a=this.gesture.start,b=this.gesture.last;this.svg.insertAdjacentHTML('beforeend',`<rect class="marquee" pointer-events="none" x="${Math.min(a.x,b.x)}" y="${Math.min(a.y,b.y)}" width="${Math.abs(b.x-a.x)}" height="${Math.abs(b.y-a.y)}" fill="var(--as)" stroke="var(--accent)"/>`)}
    this.renderCache={key:renderKey,selected:new Set(m.selection),tabTarget:nodeTabTarget,changedNodeIds,full:!fast,camera:JSON.stringify(c),geometryKey};
    if(focusId||activeNode)this.svg.querySelector<SVGElement>(`[data-node="${CSS.escape(desiredFocus)}"]`)?.focus({preventScroll:true});else if(activeEdge)this.svg.querySelector<SVGElement>(`[data-edge="${CSS.escape(activeEdge)}"]`)?.focus({preventScroll:true});else if(navFocused)this.navigatorElement.focus({preventScroll:true});
    this.callbacks.afterRender?.();
    // Selection, focus, locale and toolbar redraws are read-only projections.
    // Rendering, hydration and viewport reflow never enqueue a domain save.
    // Mutation input routes notify explicitly after applying their intent.
    if(typeof window!=='undefined')(window as any).CEPFoundation?.spatialTools?.render(this);
  }
  openContext(x,y,target){const binding=typeof window!=='undefined'?(window as any).CEPFoundation?.spatialTools:null;if(binding?.context(this,x,y,target))return;this.callbacks.context?.(x,y,target);}
  cancelGesture(){const gesture=this.gesture;if(!gesture||!['marquee','move','pan','pending-pan'].includes(gesture.kind))return false;if(gesture.moved)this.suppressClickUntil=performance.now()+350;if(gesture.kind==='marquee')this.model.selectionKernel.projectTyped(gesture.typedSelection||gesture.selection.map(id=>({kind:'node',id})),{source:'marquee-cancel'});else {if(gesture.beforeMaterialized&&this.model.restore(gesture.before,this.callbacks.historyScope?.())===false)return false;this.model.camera={...gesture.before.camera};if(gesture.selectionReceipt)this.model.selectionKernel.restoreTransientReceipt(gesture.selectionReceipt);}this.gesture=null;this.contextGate.cancel();return true;}
  point(e){const matrix=this.svg.getScreenCTM();if(matrix){const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return {x:p.x,y:p.y};}const r=this.svg.getBoundingClientRect();return {x:(e.clientX-r.left)*this.svg.clientWidth/(r.width||1),y:(e.clientY-r.top)*this.svg.clientHeight/(r.height||1)};}
  private renderedSelectionBounds(){
    const bounds=new Map<string,any>(),viewport=this.svg.getScreenCTM();
    if(!viewport)return bounds;
    const screenToLocal=viewport.inverse();
    for(const shape of this.svg.querySelectorAll<SVGGraphicsElement>('[data-node] .node-surface')){
      const screen=shape.getScreenCTM();if(!screen)continue;
      const matrix=screenToLocal.multiply(screen),{x,y,width,height}=shape.getBBox();
      const corners=[[x,y],[x+width,y],[x,y+height],[x+width,y+height]].map(([x,y])=>{const point=new DOMPoint(x,y).matrixTransform(matrix);return this.model.world(point.x,point.y);}).filter((point):point is {x:number;y:number}=>point!==false);
      if(corners.length!==4)continue;
      const xs=corners.map(point=>point.x),ys=corners.map(point=>point.y),left=Math.min(...xs),top=Math.min(...ys);
      bounds.set(shape.closest<SVGElement>('[data-node]').dataset.node,{x:left,y:top,width:Math.max(...xs)-left,height:Math.max(...ys)-top});
    }
    return bounds;
  }
  focusDirectional(currentId,key,extend=false){this.model.syncSelectionProjection();const kernel=this.model.selectionKernel,current=currentId||kernel.focusContract.focusId||kernel.descriptor.order[0];if(!current)return false;if(kernel.descriptor.order.includes(current)&&kernel.focusContract.focusId!==current)kernel.focus(current,{source:'svg-focus-sync'});const receipt=kernel.focusNeighbor(key,{extend,source:'svg-geometric-neighbor'}),target=receipt.targetId;if(!target)return false;this.render({focusId:target});this.reveal([target]);this.callbacks.select?.([...receipt.selectedIds],receipt);return true;}
  private renderNavigatorWindow(nodes:Map<string,any>){const order=this.model.selectionKernel.descriptor.order,focusIndex=Math.max(0,order.indexOf(this.model.selectionKernel.focusContract.focusId)),windowSize=Math.max(3,Math.ceil(this.svg.clientHeight/24)+4),start=Math.max(0,Math.min(order.length-windowSize,focusIndex-Math.floor(windowSize/2))),end=Math.min(order.length,start+windowSize),key=JSON.stringify([start,end,order.slice(start,end).map(id=>[id,nodes.get(id)?.label])]);if(key!==this.navigatorWindowKey){this.navigatorWindowKey=key;this.navigatorElement.innerHTML=order.slice(start,end).map((id,offset)=>`<div id="${this.instanceId}-nav-option-${start+offset}" role="option" aria-setsize="${order.length}" aria-posinset="${start+offset+1}" aria-selected="${this.model.selection.has(id)}" data-nav-object="${esc(id)}">${esc(nodes.get(id)?.label||id)}</div>`).join('');this.navElements=new Map([...this.navigatorElement.querySelectorAll<HTMLElement>('[data-nav-object]')].map(element=>[element.dataset.navObject,element]));}for(const [id,element] of this.navElements)element.setAttribute('aria-selected',String(this.model.selection.has(id)));if(order.length)this.navigatorElement.setAttribute('aria-activedescendant',`${this.instanceId}-nav-option-${focusIndex}`);else this.navigatorElement.removeAttribute('aria-activedescendant');}
  private renderMinimap(nodes:any[],byId:Map<string,any>,geometryKey:string,visible:boolean){const map=this.host.querySelector<SVGSVGElement>('.minimap');(map as any).hidden=!visible||this.host.hasAttribute('data-cep-navigator-active');if(!visible||this.host.hasAttribute('data-cep-navigator-active'))return;const path=node=>`M${node.x},${node.y}h132v62h-132z`;if(this.minimapGeometryKey!==geometryKey){this.minimapGeometryKey=geometryKey;this.minimapSelectionRevision=-1;let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;for(const node of nodes){left=Math.min(left,node.x-20);top=Math.min(top,node.y-20);right=Math.max(right,node.x+152);bottom=Math.max(bottom,node.y+82);}if(!nodes.length){left=-20;top=-20;right=20;bottom=20;}map.setAttribute('viewBox',`${left} ${top} ${right-left} ${bottom-top}`);map.innerHTML=`<path data-minimap-all d="${nodes.map(path).join('')}" fill="var(--line2)"/><path data-minimap-selected fill="var(--accent)"/>`;}if(this.minimapSelectionRevision!==this.model.selectionKernel.revision){this.minimapSelectionRevision=this.model.selectionKernel.revision;map.querySelector('[data-minimap-selected]')?.setAttribute('d',[...this.model.selection].map(id=>byId.get(id)).filter(Boolean).map(path).join(''));}}
  private typedSelectionGeometry(){const model=this.model,nodes=new Map(model.projectedNodes().map(node=>[node.id,node])),tolerance=9/model.camera.zoom,candidates:any[]=[];const edgePaths=new Map(Array.from(this.svg.querySelectorAll<SVGGraphicsElement>('[data-edge] .relation-line'),path=>[path.closest<SVGElement>('[data-edge]').dataset.edge,path]));const intersects=(b,r,contained)=>contained?b.x>=r.x&&b.y>=r.y&&b.x+b.width<=r.x+r.width&&b.y+b.height<=r.y+r.height:b.x+b.width>=r.x&&b.x<=r.x+r.width&&b.y+b.height>=r.y&&b.y<=r.y+r.height;
    for(const edge of model.projectedEdges([...nodes.values()])){const source=nodes.get(edge.source),target=nodes.get(edge.target);if(!source||!target)continue;const geometry=spatialRelationGeometry(source,target),numbers=geometry.d.match(/-?[0-9.]+/g).map(Number),points=[];for(let i=0;i<8;i+=2)points.push({x:numbers[i],y:numbers[i+1]});const box=edgePaths.get(edge.id)?.getBBox();candidates.push({ref:{kind:'edge',id:edge.id},hit:(rect,contained)=>contained?box?intersects(box,rect,true):points.every(p=>p.x>=rect.x&&p.x<=rect.x+rect.width&&p.y>=rect.y&&p.y<=rect.y+rect.height):spatialCurveIntersectsRect(points,rect,tolerance)});}
    for(const group of model.collections){const bounds=spatialCollectionBounds(group,model.nodes,this.captionGeometryById);candidates.push({ref:{kind:'collection',id:group.id},hit:(rect,contained)=>intersects(bounds,rect,contained)});}return candidates;
  }
  bind(){const svg=this.svg;
    svg.addEventListener('pointerdown',e=>{if(e.isTrusted)(window as any).CEPFoundation?.spatialTools?.clearPastePoint?.(this);},true);
    svg.addEventListener('pointerdown',e=>{if(e.button>2)return;this.selectedCollectionId=null;const eventTarget=e.target as Element|null,target=eventTarget?.closest?eventTarget:eventTarget?.parentElement;const node=target?.closest<SVGElement>('[data-node]')?.dataset.node,edge=target?.closest<SVGElement>('[data-edge]')?.dataset.edge;if(edge){if(e.button===0){e.preventDefault();svg.focus({preventScroll:true});this.selectTyped({kind:'edge',id:edge},{toggle:e.ctrlKey||e.metaKey,range:e.shiftKey,union:e.ctrlKey||e.metaKey,source:'pointer-edge-body'});if(this.selectedEdge===edge)this.svg.querySelector<SVGElement>('[data-edge="'+CSS.escape(edge)+'"]')?.focus({preventScroll:true});}else{this.setSelectedEdge(edge);this.callbacks.edgeSelect?.(edge);}return;}if(this.selectedEdge!==null&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){this.setSelectedEdge(null);this.callbacks.edgeSelect?.(null);}const kind=gestureIntent({button:e.button,ctrlKey:e.ctrlKey,space:this.space,onNode:!!node});if(kind==='context')return;e.preventDefault();svg.focus({preventScroll:true});const p=this.point(e);const nextGesture=this.model.interactionKernel.beginPointerGesture({button:e.button,ctrlKey:e.ctrlKey,space:this.space,node,start:p,before:{nodes:this.model.nodes,edges:this.model.edges,collections:this.model.collections,camera:{...this.model.camera}},selection:this.model.selection,add:e.ctrlKey||e.metaKey||e.shiftKey,pointerId:e.pointerId});if(!nextGesture)return;this.gesture={...nextGesture,modified:e.ctrlKey||e.metaKey||e.shiftKey||e.altKey,selectionReceipt:this.selectionReceipt('pointer-start'),beforeMaterialized:false};if(kind==='marquee'){this.gesture.typedSelection=this.model.selectionKernel.selectedRefs();this.gesture.selectionMode=e.altKey?'subtract':e.ctrlKey||e.metaKey||e.shiftKey?'add':'replace';this.gesture.contained=svg.dataset.marqueeContainment==='contained';}if(kind==='move'&&e.shiftKey){this.gesture.range=true;this.model.selectionKernel.range(node,{union:e.ctrlKey||e.metaKey,source:'pointer-range'});}else if(kind==='move'){if(!this.model.selection.has(node))this.model.select(node,this.gesture.add);else if(this.gesture.add)this.model.select(node,true)}svg.setPointerCapture(e.pointerId);this.render();});
    svg.addEventListener('pointermove',e=>{const g=this.gesture;if(!g||g.pointerId!==e.pointerId)return;const p=this.point(e),step=this.model.interactionKernel.advancePointerGesture(g,p);if(!step)return;const dx=step.dx,dy=step.dy;if(step.becamePan)this.contextGate.arm(e.pointerId,e.clientX,e.clientY);if(g.kind==='pan')this.model.pan(dx,dy);if(g.kind==='move'&&g.moved&&!g.beforeMaterialized){g.before=this.model.snapshot(this.callbacks.historyScope?.());g.beforeMaterialized=true;}if(g.kind==='move'&&g.moved)this.model.move([...this.model.selection],dx/this.model.camera.zoom,dy/this.model.camera.zoom,this.callbacks.historyScope?.());if(g.kind==='marquee'&&g.moved){g.selectionBounds??=this.renderedSelectionBounds();g.typedCandidates??=this.typedSelectionGeometry();this.model.marquee(this.model.world(g.start.x,g.start.y),this.model.world(p.x,p.y),g.add,{bounds:g.selectionBounds,mode:g.selectionMode,contained:g.contained,base:g.selection,typedCandidates:g.typedCandidates,typedBase:g.typedSelection});}this.render();});
    svg.addEventListener('pointerup',e=>{const g=this.gesture;if(!g||g.pointerId!==e.pointerId)return;if(g.kind==='move'&&g.moved)this.model.interactionKernel.finalizeMoveGesture(g.before,this.callbacks.historyScope?.());if(g.kind==='move'&&!g.moved&&g.node){if(!g.add&&!g.range)this.model.select(g.node,false);const t=Number.isFinite(e.timeStamp)?e.timeStamp:performance.now();if(g.modified)this.lastClick=null;else if(this.lastClick?.id===g.node&&t-this.lastClick.time>=0&&t-this.lastClick.time<450){this.callbacks.open?.(g.node,{route:'pointer-doubleclick'});this.lastClick=null}else this.lastClick={id:g.node,time:t}}if(g.kind==='marquee'&&!g.moved&&g.selectionMode==='replace'){this.model.selectionKernel.clear({source:'spatial-background-click'});if(e.isTrusted&&e.button===0&&!g.modified)(window as any).CEPFoundation?.spatialTools?.capturePastePoint?.(this,e.clientX,e.clientY);}if(g.moved)this.suppressClickUntil=performance.now()+350;if(g.ctrlRight&&g.moved)this.contextGate.finish(e.pointerId,e.clientX,e.clientY);else if(g.ctrlRight)this.contextGate.cancel();this.gesture=null;if(g.moved&&g.kind!=='marquee')this.callbacks.change?.();this.render();this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());});
    svg.addEventListener('pointercancel',()=>{if(this.gesture)this.cancelGesture();this.render();});
    svg.addEventListener('lostpointercapture',()=>{if(this.gesture){this.cancelGesture();this.render();}});
    svg.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();if((this.gesture?.ctrlRight&&e.ctrlKey)||this.contextGate.consume(e))return;const eventTarget=e.target as Element|null,target=eventTarget?.closest?eventTarget:eventTarget?.parentElement;const edge=target?.closest<SVGElement>('[data-edge]')?.dataset.edge;if(edge){this.setSelectedEdge(edge);this.callbacks.edgeSelect?.(edge)}const id=target?.closest<SVGElement>('[data-node]')?.dataset.node;if(id){if(this.selectedEdge!==null){this.setSelectedEdge(null);this.callbacks.edgeSelect?.(null);}if(!this.model.selection.has(id))this.model.select(id);}this.render({focusId:id||null});this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());this.openContext(e.clientX,e.clientY,{kind:edge?'edge':id?(this.model.selection.size>1?'selection':'node'):'workspace',id:edge||id||null,selectedIds:[...this.model.selection]});});
    svg.addEventListener('dblclick',e=>{const eventTarget=e.target as Element|null,target=eventTarget?.closest?eventTarget:eventTarget?.parentElement;const edge=target?.closest<SVGElement>('[data-edge]')?.dataset.edge;if(edge){e.preventDefault();this.setSelectedEdge(edge);this.callbacks.edgeSelect?.(edge);this.callbacks.relation?.(edge);}});
    svg.addEventListener('wheel',e=>{e.preventDefault();if(e.isTrusted)(window as any).CEPFoundation?.spatialTools?.clearPastePoint?.(this);const p=this.point(e);if(e.ctrlKey||e.metaKey)this.model.zoomAt(Math.exp(-e.deltaY*.003),p.x,p.y);else this.model.pan(e.shiftKey?-e.deltaY:-e.deltaX,e.shiftKey?0:-e.deltaY);this.render();this.callbacks.change?.();},{passive:false});
    svg.addEventListener('keydown',e=>{if(e.isTrusted&&['Escape','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End',' '].includes(e.key))(window as any).CEPFoundation?.spatialTools?.clearPastePoint?.(this);const eventTarget=e.target as Element|null,target=eventTarget?.closest?eventTarget:eventTarget?.parentElement;const id=target?.closest<SVGElement>('[data-node]')?.dataset.node,edge=target?.closest<SVGElement>('[data-edge]')?.dataset.edge;if(e.key===' '){e.preventDefault();if(edge){e.stopPropagation();this.selectTyped({kind:'edge',id:edge},{toggle:e.ctrlKey||e.metaKey,range:e.shiftKey,union:e.ctrlKey||e.metaKey,source:'keyboard-edge-selection'});}else if(id){if(e.shiftKey)this.model.selectionKernel.range(id,{union:e.ctrlKey||e.metaKey,source:'keyboard-range'});else this.model.select(id,e.ctrlKey||e.metaKey);this.render({focusId:id});this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());}else this.space=true;return}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.selectedCollectionId=null;if(this.gesture)this.cancelGesture();else this.model.selection.clear();if(this.selectedEdge!==null){this.setSelectedEdge(null);this.callbacks.edgeSelect?.(null);}this.render();this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());return}if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){e.preventDefault();if(edge){this.setSelectedEdge(edge);this.callbacks.edgeSelect?.(edge)}else if(id){this.setSelectedEdge(null);if(!this.model.selection.has(id))this.model.select(id);this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());}const rect=(e.target as Element|null)?.getBoundingClientRect?.()||svg.getBoundingClientRect();this.openContext(rect.left+Math.min(30,rect.width/2),rect.top+Math.min(30,rect.height/2),{kind:edge?'edge':id?(this.model.selection.size>1?'selection':'node'):'workspace',id:edge||id||null,selectedIds:[...this.model.selection]});return}if(e.key==='F2'&&edge){e.preventDefault();this.callbacks.relation?.(edge);return}if(e.key==='Enter'){e.preventDefault();if(edge)this.callbacks.relation?.(edge);else if(id){if(!this.model.selection.has(id))this.model.select(id);this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());this.callbacks.open?.(id);this.render({focusId:id});}return}if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const dx=e.key==='ArrowLeft'?-20:e.key==='ArrowRight'?20:0,dy=e.key==='ArrowUp'?-20:e.key==='ArrowDown'?20:0;if(e.altKey){this.model.pan(dx,dy);this.render();this.callbacks.change?.();}else if((e.ctrlKey||e.metaKey)&&this.model.selection.size){if(this.model.geometryMutationAvailability({action:'spatial.move'}).enabled){this.model.checkpoint(this.callbacks.historyScope?.());this.model.move([...this.model.selection],dx,dy,this.callbacks.historyScope?.());this.render({focusId:id||this.selectionDescriptor().focusId});this.callbacks.change?.();}}else this.focusDirectional(id,e.key,e.shiftKey);return}if(e.key==='f'){e.preventDefault();this.fit();}if(['+','=','-'].includes(e.key)){e.preventDefault();this.zoom(e.key==='-'?.8:1.25);}});
    svg.addEventListener('keyup',e=>{if(e.key===' ')this.space=false;});svg.addEventListener('blur',()=>{this.space=false;});window.addEventListener('blur',this.onWindowBlur);window.addEventListener('keydown',this.onGestureEscape,true);document.addEventListener('visibilitychange',this.onVisibilityChange);
    this.navigatorElement.addEventListener('keydown',e=>{const kernel=this.model.selectionKernel;let receipt=null;if(e.key==='ArrowDown'){e.preventDefault();receipt=kernel.focusNext({extend:e.shiftKey,source:'accessible-next'});}else if(e.key==='ArrowUp'){e.preventDefault();receipt=kernel.focusPrevious({extend:e.shiftKey,source:'accessible-previous'});}else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();receipt=kernel.focusNeighbor(e.key,{extend:e.shiftKey,source:'accessible-neighbor'});}else if(e.key==='Home'){e.preventDefault();receipt=kernel.first({source:'accessible-first'});}else if(e.key==='End'){e.preventDefault();receipt=kernel.last({source:'accessible-last'});}else if(e.key===' '){e.preventDefault();const id=kernel.focusContract.focusId;if(id)receipt=kernel.toggle(id,{source:'accessible-toggle'});}else if(e.key==='Enter'){e.preventDefault();const id=kernel.focusContract.focusId;if(id){if(!kernel.selected.has(id))kernel.replace([id],{source:'accessible-activate-select'});receipt=kernel.receipt('accessible-activate',{targetId:id});this.callbacks.open?.(id);}}else if(e.key==='Escape'){e.preventDefault();receipt=kernel.clear({source:'accessible-clear'});}else if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){e.preventDefault();const id=kernel.focusContract.focusId;if(id){this.setSelectedEdge(null);if(!this.model.selection.has(id))this.model.select(id);this.callbacks.select?.([...this.model.selection],this.model.selectionKernel.receipt());}const rect=this.navigatorElement.getBoundingClientRect();this.openContext(rect.left,rect.top,{kind:this.model.selection.size>1?'selection':kernel.focusContract.focusId?'node':'workspace',id:kernel.focusContract.focusId||null,selectedIds:[...this.model.selection]});return}if(receipt){this.render();if(receipt.targetId&&['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key))this.reveal([receipt.targetId]);this.navigatorElement.focus({preventScroll:true});this.callbacks.select?.([...receipt.selectedIds],receipt);}});
    this.host.querySelector('[data-spatial-minimap-fit]')?.addEventListener('click',()=>this.fit());
  }
  /** Ordinary result reveal preserves zoom and a fully visible target.
   * Translate only as far as necessary; explicit Frame/Fit remains separate. */
  reveal(ids=[],{notifyChange=true}={}){
    const wanted=new Set(ids),camera=this.model.camera,width=this.svg.clientWidth,height=this.svg.clientHeight,z=camera.zoom;
    if(!wanted.size||!width||!height||!Number.isFinite(z)||z<=0)return false;
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,first=null,focused=null;
    const focusId=this.model.selectionKernel.focusContract.focusId,svgRect=this.svg.getBoundingClientRect(),sx=svgRect.width/width,sy=svgRect.height/height;
    for(const node of this.model.projectedNodes())if(wanted.has(node.id)){
      const rendered=this.nodeElement(node.id)?.querySelector('.node-surface')?.getBoundingClientRect();
      const useRendered=rendered&&rendered.width>0&&rendered.height>0&&sx>0&&sy>0;
      const x=useRendered?(rendered.left-svgRect.left)/sx:node.x*z+camera.x,y=useRendered?(rendered.top-svgRect.top)/sy:node.y*z+camera.y,r=useRendered?(rendered.right-svgRect.left)/sx:x+132*z,b=useRendered?(rendered.bottom-svgRect.top)/sy:y+62*z;
      if(![x,y,r,b].every(Number.isFinite))continue;
      if(!first)first={left:x,top:y,right:r,bottom:b};if(node.id===focusId)focused={left:x,top:y,right:r,bottom:b};
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,r);bottom=Math.max(bottom,b);
    }
    if(!first)return false;
    const anchor=focused||first;
    // SVG measurement rounds at subpixel precision. Do not publish a new
    // camera for a displacement smaller than half a physical pixel.
    const pixelRatio=this.svg.ownerDocument.defaultView?.devicePixelRatio||1;
    const measurable=(delta,scale)=>Math.abs(delta)*scale*pixelRatio>=0.5?delta:0;
    const dx=measurable(minimalViewportShift(left,right,0,width,anchor.left,anchor.right),sx),dy=measurable(minimalViewportShift(top,bottom,0,height,anchor.top,anchor.bottom),sy);
    if(!dx&&!dy)return true;
    this.model.camera={...camera,x:camera.x+dx,y:camera.y+dy};this.render();if(notifyChange)this.callbacks.change?.();return true;
  }
  /** Paste result reveal uses typed rendered geometry, including empty
   * collections and edge-only transfers; no forced frame or zoom. */
  revealTyped(refs=[],{anchor=null,notifyChange=true}={}){
    const svg=this.svg,camera=this.model.camera,z=camera.zoom,win=svg.ownerDocument.defaultView;
    if(!refs.length||!svg.isConnected||!win||!Number.isFinite(z)||z<=0)return false;
    const sr=svg.getBoundingClientRect();if(!sr.width||!sr.height)return false;
    let clip={left:Math.max(0,sr.left),top:Math.max(0,sr.top),right:Math.min(win.innerWidth,sr.right),bottom:Math.min(win.innerHeight,sr.bottom)};
    for(let parent=svg.parentElement;parent&&parent!==svg.ownerDocument.body;parent=parent.parentElement){
      const style=win.getComputedStyle(parent),r=parent.getBoundingClientRect();
      if(/auto|scroll|hidden|clip/.test(style.overflowX)){clip.left=Math.max(clip.left,r.left);clip.right=Math.min(clip.right,r.right);}
      if(/auto|scroll|hidden|clip/.test(style.overflowY)){clip.top=Math.max(clip.top,r.top);clip.bottom=Math.min(clip.bottom,r.bottom);}
    }
    if(clip.right<=clip.left||clip.bottom<=clip.top)return false;
    const local=r=>{const a=this.point({clientX:r.left,clientY:r.top}),b=this.point({clientX:r.right,clientY:r.bottom});return {left:Math.min(a.x,b.x),top:Math.min(a.y,b.y),right:Math.max(a.x,b.x),bottom:Math.max(a.y,b.y)};};
    const port=local(clip),boxes=[];
    for(const ref of refs){
      const id=CSS.escape(String(ref.id)),element=ref.kind==='node'?this.nodeElement(ref.id)?.querySelector('.node-surface'):ref.kind==='collection'?svg.querySelector('[data-spatial-collection="'+id+'"]'):ref.kind==='edge'?svg.querySelector('[data-edge="'+id+'"] .relation-line'):null;
      if(!element)continue;
      const r=element.getBoundingClientRect();if(!r.width&&!r.height)continue;
      const box=local(r),header=ref.kind==='collection'?element.querySelector('[data-collection-header]'):null;
      const focus=header?local(header.getBoundingClientRect()):box;
      if([box.left,box.top,box.right,box.bottom].every(Number.isFinite))boxes.push({ref,box,focus});
    }
    if(!boxes.length)return false;
    const union={left:Math.min(...boxes.map(b=>b.box.left)),top:Math.min(...boxes.map(b=>b.box.top)),right:Math.max(...boxes.map(b=>b.box.right)),bottom:Math.max(...boxes.map(b=>b.box.bottom))};
    const focusId=this.model.selectionKernel.focusContract.focusId;
    const pivot=anchor&&[anchor.x,anchor.y].every(Number.isFinite)?{x:anchor.x*z+camera.x,y:anchor.y*z+camera.y}:null;
    const distance=b=>Math.hypot(Math.max(b.focus.left-pivot.x,0,pivot.x-b.focus.right),Math.max(b.focus.top-pivot.y,0,pivot.y-b.focus.bottom));
    const chosen=pivot?boxes.reduce((a,b)=>distance(b)<distance(a)?b:a):boxes.find(b=>b.ref.id===focusId)||boxes[0];
    const sx=sr.width/(this.svg.clientWidth||sr.width),sy=sr.height/(this.svg.clientHeight||sr.height),dpr=win.devicePixelRatio||1;
    const dx=minimalViewportShift(union.left,union.right,port.left,port.right,chosen.focus.left,chosen.focus.right),dy=minimalViewportShift(union.top,union.bottom,port.top,port.bottom,chosen.focus.top,chosen.focus.bottom);
    const x=Math.abs(dx)*sx*dpr>=.5?dx:0,y=Math.abs(dy)*sy*dpr>=.5?dy:0;
    if(!x&&!y)return true;
    this.model.camera={...camera,x:camera.x+x,y:camera.y+y};this.render();if(notifyChange)this.callbacks.change?.();return true;
  }
  frame(ids=[],{zoom=null,minZoom=.85,notifyChange=true}={}){
    const selected=new Set(ids),all=this.model.projectedNodes(),nodes=all.filter(node=>selected.has(node.id));
    const targets=nodes.length?nodes:all;if(!targets.length)return false;
    const width=this.svg.clientWidth,height=this.svg.clientHeight;if(!width||!height)return false;
    const minX=Math.min(...targets.map(node=>node.x)),minY=Math.min(...targets.map(node=>node.y)),maxX=Math.max(...targets.map(node=>node.x+132)),maxY=Math.max(...targets.map(node=>node.y+62));
    const z=zoom??Math.max(minZoom,Math.min(1.25,(width-64)/Math.max(1,maxX-minX),(height-64)/Math.max(1,maxY-minY)));
    this.model.camera={x:width/2-(minX+maxX)/2*z,y:height/2-(minY+maxY)/2*z,zoom:z};this.render();if(notifyChange)this.callbacks.change?.();return true;
  }
  fit(){this.model.fit(this.svg.clientWidth,this.svg.clientHeight);this.render();this.callbacks.change?.();}
  zoom(f){this.model.zoomAt(f,this.svg.clientWidth/2,this.svg.clientHeight/2);this.render();this.callbacks.change?.();}
}
