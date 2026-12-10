import {SpatialView} from '../spatial.js';
/** Ordered presentation over the shared pointer, selection, edge and camera owners. */
export function mountOrderedPath(host:HTMLElement,rows:any[],relations:any[],{selected=[],select,move,camera,viewport,open,context,edgeSelect,relation,collectionModel=null,collectionHistoryScope=()=>null,collectionChange=null}:any){
 // Ordering and geometry are presentation state, never relationships.
 // Only owner-supplied explicit relations enter the selectable spatial edge layer.
 const nodes=rows.map((row,index)=>({...row,id:row.representationId,label:row.label,idChip:`${index+1} · ${row.canonicalRef?.objectId||row.representationId}`,iconKey:row.iconKey||row.presentationState?.iconKey,type:row.type||row.kind,canonicalRef:row.canonicalRef,x:Number.isFinite(row.x)?row.x:(index%3)*230,y:Number.isFinite(row.y)?row.y:Math.floor(index/3)*140,locked:row.locked}));
 const ids=new Set(nodes.map(n=>n.id));
 let view:SpatialView|null=null,committing=false;
 let previous:any[]=nodes.map(n=>({...n})),previousCamera=camera?{...camera}:null;
 const rowsById=new Map(nodes.map(n=>[n.id,n])),projectionNodes=collectionModel?[...nodes,...collectionModel.nodes.filter(n=>!rowsById.has(n.id)).map(n=>structuredClone(n))]:nodes;let ownerBefore:any=null,ownerPastLength=0,previousCollections=JSON.stringify(collectionModel?.collections||[]);
 view=new SpatialView(host,projectionNodes,relations.filter(e=>ids.has(e.source)&&ids.has(e.target)),{
  select:(ids,receipt)=>select?.(ids,receipt),open:id=>open?.(id),context:(x,y,target)=>context?.(x,y,target),edgeSelect:id=>edgeSelect?.(id),relation:id=>relation?.(id),
  change:()=>{
   if(!view||view.gesture||committing)return;
   const previousById=new Map(previous.map(n=>[n.id,n]));const changed=view.model.nodes.filter(n=>{const before=previousById.get(n.id);return before&&(before.x!==n.x||before.y!==n.y);});
   const nextCamera={...view.model.camera},cameraChanged=previousCamera&&JSON.stringify(previousCamera)!==JSON.stringify(nextCamera);
   const before=previous;previous=view.model.nodes.map(n=>({...n}));previousCamera=nextCamera;
   committing=true;try{
    const nextCollections=JSON.stringify(collectionModel?.collections||[]),collectionChanged=nextCollections!==previousCollections;previousCollections=nextCollections;
    if(changed.length){const first=changed[0],initial=before.find(n=>n.id===first.id);move?.(changed.map(n=>n.id),first.x-initial.x,first.y-initial.y);}
    if(collectionModel&&ownerBefore&&(changed.length||collectionChanged)){const history=collectionModel.interactionKernel.historyFor(collectionHistoryScope());collectionModel.interactionKernel.recordCheckpoint(ownerBefore,collectionHistoryScope(),{replaceLast:!!changed.length&&history.history.length>ownerPastLength});}ownerBefore=null;
    if(collectionChanged)collectionChange?.();
    if(cameraChanged)viewport?.(nextCamera);
   }finally{committing=false;}
  }
 });
 if(collectionModel){view.model.setProjectionFilter(n=>ids.has(n.id));Object.defineProperty(view.model,'collections',{get:()=>collectionModel.collections,set:value=>{collectionModel.collections=value;},configurable:true});view.callbacks.collectionOwner={model:collectionModel,historyScope:collectionHistoryScope};view.svg.addEventListener('pointerdown',()=>{ownerBefore=collectionModel.snapshot(collectionHistoryScope());ownerPastLength=collectionModel.interactionKernel.historyFor(collectionHistoryScope()).history.length;},true);}
 view.model.selectionKernel.replace(selected.filter(id=>ids.has(id)),{source:'ordered-path'});if(camera)view.model.camera={...camera};view.render();
 const focus=selected.find(id=>ids.has(id))||nodes[0]?.id,index=nodes.findIndex(n=>n.id===focus);
 if(!camera)requestAnimationFrame(()=>{if(host.isConnected)view?.frame(nodes.slice(Math.max(0,index-1),Math.max(0,index-1)+3).map(n=>n.id),{minZoom:1.1});});
 return view;
}
