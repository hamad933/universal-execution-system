export async function actualVisualizeCrossViewMoveProof(){
 const {VisualizeDomainAdapter}=await import('/adapters/visualize/domain.js'),{DomainWorkingStateClient,sameDomainWorkingSnapshots}=await import('/adapters/persistence/domain-state-client.js');
 const tests=[],equal=sameDomainWorkingSnapshots,check=(name,ok,detail='')=>{if(!ok)throw Error('COORDINATED_MOVE:'+name+':'+detail);tests.push(name);};
 const stateId='isolated-coordinated-view-move-'+crypto.randomUUID(),domain=new VisualizeDomainAdapter({workingStateId:stateId,representations:[
  {representationId:'a',label:'A',x:24,y:36,views:['TREE','CANVAS'],canonicalRef:{objectId:'canonical-a'},presentationState:{localTreeParentId:'',viewAppearance:{TREE:{iconKey:'',displayType:'Tree authored'},CANVAS:{iconKey:'',displayType:'Canvas authored'}}}},
  {representationId:'b',label:'B',x:180,y:50,views:['TREE'],presentationState:{localTreeParentId:'a'}},
  {representationId:'c',label:'C',x:330,y:50,views:['TREE','CANVAS']},
  {representationId:'path-target',label:'Path target',x:40,y:60,views:['PATH']},
  {representationId:'graph-target',label:'Graph target',x:150,y:80,views:['GRAPH']}
 ]});
 check('tree-active',domain.activateView('TREE').ok);
 domain.model.collections=[{id:'tree-group',name:'Exact group',color:'#64748b',description:'Move group',nodeIds:['a','b'],boundsMode:'MANUAL_BOUNDS',bounds:{x:0,y:0,width:340,height:180}},{id:'source-keep',name:'Keep group',color:'#64748b',description:'Keep c',nodeIds:['c'],boundsMode:'AUTO_FIT_CONTENT'}];
 const link=domain.linkWorkingRepresentations({source:'a',target:'b',type:'connects',label:'Owned edge',mode:'TREE'}),incident=domain.linkWorkingRepresentations({source:'a',target:'c',type:'connects',label:'Incident edge',mode:'TREE'});
 check('source-edges',link.ok&&incident.ok,JSON.stringify({link,incident}));domain.model.edges.find(e=>e.id===incident.edge.id).views=['TREE','CANVAS'];
 check('canvas-independent',domain.activateView('CANVAS').ok);
 const canvasProjection=d=>d.representationProjection('CANVAS').representations.map(n=>({id:n.representationId,x:n.x,y:n.y,label:n.label,canonicalRef:n.canonicalRef,displayType:n.presentationState.displayType||'',iconKey:n.presentationState.iconKey||''}));
 const canvasBefore=canvasProjection(domain),cameraCanvas={x:41,y:73,zoom:.8};domain.model.camera=cameraCanvas;
 check('source-return',domain.activateView('TREE').ok);
 const groupBefore=structuredClone(domain.model.collections),nodesBefore=structuredClone(domain.representationProjection('TREE').representations),edgesBefore=structuredClone(domain.relationProjection('TREE')),beforeHistory=domain.presentationHistory().history.length;
 const issued=domain.captureTypedTransfer([{kind:'collection',id:'tree-group'}]);check('owner-issued-cut',issued.ok);
 check('path-active',domain.activateView('PATH').ok);domain.model.camera={x:70,y:80,zoom:.9};
 const before=domain.workingState(),tampered=structuredClone(issued.fragment);check('foreign-fragment-no-mutation',!domain.transferTypedSelection({fragment:tampered,intent:'cut'}).ok&&equal(before,domain.workingState()));
 const moved=domain.transferTypedSelection({fragment:issued.fragment,intent:'cut',destinationRefs:[{kind:'node',id:'path-target'}]});
 check('cross-view-move-original-identities',moved.ok&&moved.coordinated&&equal(moved.representationIds,['a','b'])&&moved.collectionId==='tree-group',JSON.stringify(moved));
 check('exact-path-order',equal(domain.workingPathProjection().map(r=>r.representationId),['a','b','path-target']));
 check('source-membership-only-removed',equal(domain.view('TREE').representationIds(),['c'])&&equal(domain.view('CANVAS').representationIds(),['a','c'])&&domain.model.nodes.length===5);
 check('exact-edge-custody',domain.model.edges.some(e=>e.id===link.edge.id&&equal(e.views,['PATH']))&&domain.model.edges.some(e=>e.id===incident.edge.id&&equal(e.views,['CANVAS'])));
 check('exact-collection-custody',equal(domain.model.collections.find(g=>g.id==='tree-group').nodeIds,['a','b'])&&domain.viewStates.TREE.collections.length===1&&equal(domain.viewStates.TREE.collections[0].nodeIds,['c']));
 check('source-appearance-reference-preserved',domain.representationRecord('a').canonicalRef.objectId==='canonical-a'&&domain.representationRecord('a').presentationState.displayType==='Tree authored');
 const client=new DomainWorkingStateClient('visualize');domain.persistence=client;await client.read(stateId);
 const saved=await domain.saveWorking(),read=await client.read(stateId,null,'COMMITTED',true);check('durable-coordinated-journal',saved.persisted&&saved.readback&&read.ok&&equal(read.payload,domain.workingState())&&read.payload.savedMaps[0].snapshot.coordinatedTransfers.past.length===1,JSON.stringify(saved).slice(0,800));
 const reopened=new VisualizeDomainAdapter({workingStateId:stateId});reopened.restoreWorkingState(read.payload);
 check('reopen-coordinated-undo-available',reopened.presentationHistoryAvailability({action:'undo'}).enabled);
 const undo=reopened.undoPresentation();
 check('undo-from-destination-after-reopen',undo.ok&&equal(reopened.view('TREE').representationIds(),['a','b','c'])&&equal(reopened.view('PATH').representationIds(),['path-target']),JSON.stringify(undo));
 check('destination-camera-retained',equal(reopened.model.camera,{x:70,y:80,zoom:.9}));
 check('source-history-and-groups-restored',reopened.activateView('TREE').ok&&equal(reopened.model.collections,groupBefore)&&equal(reopened.relationProjection('TREE'),edgesBefore)&&equal(reopened.representationProjection('TREE').representations,nodesBefore)&&reopened.presentationHistory().history.length===beforeHistory,JSON.stringify({groups:reopened.model.collections,expected:groupBefore,history:reopened.presentationHistory().history.length,beforeHistory,actual:reopened.representationProjection('TREE').representations,expectedNodes:nodesBefore}).slice(0,3500));
 check('redo-from-source-available',reopened.presentationHistoryAvailability({action:'redo'}).enabled);
 const redo=reopened.redoPresentation();check('redo-from-source-coordinated',redo.ok&&equal(reopened.view('TREE').representationIds(),['c'])&&equal(reopened.workingPathProjection().map(r=>r.representationId),['a','b','path-target']),JSON.stringify(redo));
 check('other-view-preserved',reopened.activateView('CANVAS').ok&&equal(canvasProjection(reopened),canvasBefore)&&equal(reopened.model.camera,cameraCanvas),JSON.stringify({actual:canvasProjection(reopened),canvasBefore,camera:reopened.model.camera}));
 check('path-return',reopened.activateView('PATH').ok);
 const copy=domain.transferTypedSelection({fragment:issued.fragment,intent:'copy',destinationRefs:[{kind:'node',id:'path-target'}]});check('post-move-independent-copy',copy.ok&&copy.representationIds.every(id=>!['a','b'].includes(id))&&copy.collectionId!=='tree-group');
 const noReplay=domain.transferTypedSelection({fragment:issued.fragment,intent:'cut'});check('raw-cut-replay-denied',!noReplay.ok);
 check('newer-local-edit',reopened.createWorkingRepresentation({label:'Newer local edit',mode:'PATH'}).ok);
 check('newer-edit-undone-first',reopened.undoPresentation().ok&&reopened.presentationHistory().history.length===0);
 const boundaryUndo=reopened.undoPresentation();check('coordinated-undo-after-local-undo',boundaryUndo.ok&&reopened.view('TREE').representationIds().includes('a'),JSON.stringify(boundaryUndo));
 reopened.persistence=client;const afterUndo=await reopened.saveWorking(),durable=await client.read(stateId,null,'COMMITTED',true);check('durable-undo-readback',afterUndo.persisted&&durable.ok&&equal(durable.payload,reopened.workingState()));
 const changed=structuredClone(before);changed.nodes.find(n=>n.id==='c').label='Concurrent edit';
 const conflict=domain.mergeWorkingPayload(before,read.payload,changed);check('divergent-transfer-history-conflict-atomic',!conflict.ok&&conflict.conflicts.some(c=>c.kind==='COORDINATED_VIEW_HISTORY_CONFLICT'));
 return {tests,scope:'ACTUAL_CHROME_DOMAIN_AND_ISOLATED_HTTP_SQLITE',stateId,revision:durable.revision};
}
export async function coordinateNativeCapture(){
 const f=window.CEPFoundation,a=f.m0Composition.adapter;f.m0Composition.binding.setView('PATH');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const v=f.spatialTools.view();
 v.selectTyped({kind:'collection',id:'owner-ui-group'},{source:'coordinated-native-cut'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));f.spatialTools.view().svg.focus({preventScroll:true});
 return {refs:f.spatialTools.view().model.selectionKernel.selectedRefs(),mode:a.activeViewMode};
}
export async function coordinateNativeDestination(){
 const f=window.CEPFoundation,a=f.m0Composition.adapter,{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js'),session=spatialClipboardSession(a,'visualize'),c=session.capture;
 if(c?.data?.intent!=='cut'||c.fragment.mode!=='PATH'||c.fragment.refs[0].id!=='owner-ui-group')throw Error('COORDINATED_NATIVE_CAPTURE');
 globalThis.__coordUI={session,c,ids:a.model.nodes.map(n=>n.id)};f.m0Composition.binding.setView('CANVAS');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 f.spatialTools.view().selectTyped({kind:'node',id:'owner-ui-c'},{source:'coordinated-native-paste'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));f.spatialTools.view().svg.focus({preventScroll:true});return {source:c.fragment.mode,ids:c.fragment.nodes.map(n=>n.id)};
}
export async function coordinateNativeMoved(){
 const f=window.CEPFoundation,a=f.m0Composition.adapter,p=globalThis.__coordUI;
 for(let i=0;i<200;i++){if(p.c.moveSettled&&!p.session.busy&&!p.c.pending)break;await new Promise(r=>setTimeout(r,30));}
 const read=await a.persistence.read(a.workingStateId,null,'COMMITTED',true);
 if(!p.c.moveSettled||p.c.pending||a.view('PATH').representationIds().some(id=>['owner-ui-a','owner-ui-b'].includes(id))||!a.model.collections.some(g=>g.id==='owner-ui-group')||a.model.nodes.length!==p.ids.length||!read.ok||!read.payload.savedMaps.find(m=>m.mapId===a.activeMapId).snapshot.coordinatedTransfers?.past.length)throw Error('COORDINATED_NATIVE_PASTE:'+JSON.stringify({settled:p.c.moveSettled,pending:p.c.pending,path:a.view('PATH').representationIds(),groups:a.model.collections,read:read.ok,body:document.body.innerText.slice(-500)}));
 f.spatialTools.view().svg.focus({preventScroll:true});return {exactIdentity:true,sourceRemoved:true,durable:true,revision:read.revision};
}
export async function coordinateNativeHistory(redo){
 const f=window.CEPFoundation,a=f.m0Composition.adapter,restored=()=>a.view('PATH').representationIds().includes('owner-ui-a');
 for(let i=0;i<100&&restored()===redo;i++)await new Promise(r=>setTimeout(r,30));
 if(restored()===redo||a.model.collections.some(g=>g.id==='owner-ui-group')!==redo)throw Error('COORDINATED_NATIVE_HISTORY:'+JSON.stringify({redo,path:a.view('PATH').representationIds(),groups:a.model.collections,body:document.body.innerText.slice(-500)}));
 const save=await f.registry.execute('visualize.saveWorking'),read=await a.persistence.read(a.workingStateId,null,'COMMITTED',true);
 if(!save?.persisted||!save.readback||!read.ok||read.payload.nodes.some(n=>n.id==='owner-ui-a'&&n.views.includes('PATH'))===redo)throw Error('COORDINATED_NATIVE_HISTORY_SAVE');
 f.spatialTools.view().svg.focus({preventScroll:true});return {redo,sourceRestored:!redo,exactProvider:true,revision:read.revision};
}
