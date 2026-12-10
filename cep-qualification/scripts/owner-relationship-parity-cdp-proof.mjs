// Owner requirement: ordering/membership is not an authored relationship.
// Run on real mounted views and the isolated official SQLite working provider.
async function parityStage(stage,surface,mode,seed,args={}){
 const f=window.CEPFoundation,visual=surface==='visualize',a=visual?f.m0Composition.adapter:f.m0Composition.domain;
 const view=()=>f.spatialTools.view();
 const wait=ms=>new Promise(r=>setTimeout(r,ms)),settle=async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));await wait(90);};
 const fail=(name,detail)=>{throw Error('RELATION_PARITY_'+name+' '+JSON.stringify({surface,mode,...detail}));};
 const check=(name,ok,detail={})=>{if(!ok)fail(name,detail);};
 const rows=()=>visual?a.relationProjection(mode):surface==='enterprise'?a.relations.records:a.relationAdapter.records;
 const key=e=>JSON.stringify([e.canonicalId||e.id,e.source,e.target]);
 const ordered=r=>r.map(key).sort();
 const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 const fake=e=>e.presentationOrder===true||e.presentationDerived===true||e.kind==='scenario-derived-structure'||String(e.id).startsWith('path-order:');
 const checkProjection=()=>{
  const v=view(),expected=rows(),edges=v.model.projectedEdges();
  check('PROJECTION',v?.host?.isConnected&&same(ordered(edges),ordered(expected))&&!edges.some(fake),{actual:edges.map(e=>[e.id,e.source,e.target,e.type,e.presentationOrder,e.presentationDerived]),expected:expected.map(e=>[e.id,e.source,e.target,e.type])});
  const ids=new Set(expected.map(e=>e.id)),rendered=[...v.svg.querySelectorAll('[data-edge]')].map(n=>n.dataset.edge);
  check('DOM_EDGE_IDS',rendered.every(id=>ids.has(id))&&(!expected.length?rendered.length===0:true),{rendered,ids:[...ids]});
  check('NO_LEGACY_ACTIONS',!f.registry.commands.has('spatial.selection.pathOrder')&&!f.registry.commands.has('spatial.selection.followDerived'));
  return expected;
 };
 const read=async()=>{
  const s=visual?await f.registry.execute('visualize.saveWorking'):await a.saveDraft(seed.stateId);
  check('SAVE',s?.ok!==false&&s?.persisted===true,{s});
  const r=await a.persistence.read(seed.stateId,null,'COMMITTED',true);
  const records=visual?r.payload?.edges?.filter(e=>e.views?.includes(mode)):surface==='enterprise'?r.payload?.relationState?.records:r.payload?.relationWorking?.records;
  check('PROVIDER',r.ok&&Array.isArray(records)&&same(ordered(records),ordered(rows()))&&!records.some(fake),{records,working:rows(),readOk:r.ok});
  return {revision:r.revision,records,all:visual?r.payload.edges:records};
 };
 const commands=['spatial.selection.editEdge','spatial.selection.unlinkEdge','spatial.selection.reconnectSource','spatial.selection.reconnectTarget','spatial.selection.reverseEdge'];
 const actionCheck=async id=>{
  await settle();const v=view(),refs=v.model.selectionKernel.selectedRefs();
  check('SELECTED',refs.length===1&&refs[0].kind==='edge'&&refs[0].id===id&&v.selectedEdge===id,{refs,selectedEdge:v.selectedEdge});
  const allowed=commands.map(c=>[c,f.registry.availability(c)]);
  check('ACTIONS',commands.every(c=>f.spatialTools.actions().includes(c))&&allowed.every(([,r])=>r.enabled),{allowed,actions:f.spatialTools.actions()});
  const bar=v.host.querySelector('[data-spatial-selection-tools]');
  check('TOOLBAR',!!bar&&commands.filter(c=>!c.includes('reconnect')).every(c=>!!bar.querySelector('[data-spatial-action="'+c+'"]:not(:disabled)')),{html:bar?.innerHTML});
  return allowed.map(([c])=>c);
 };
 const editForm=async({source,target,type,label})=>{
  await settle();const form=document.querySelector('#foundationMenu:not([hidden]) form[data-spatial-connect]');
  check('FORM',!!form&&form.elements.source.value===source&&form.elements.target.value===target,{source,target,actual:[form?.elements.source.value,form?.elements.target.value]});
  const b=form.getBoundingClientRect();
  check('FORM_GEOMETRY',b.width>0&&b.height>0&&b.width<innerWidth*.9,{bounds:b.toJSON()});
  check('TYPE_OPTION',Array.from(form.elements.type.options).some(o=>o.value===type),{type,options:Array.from(form.elements.type.options).map(o=>o.value)});
  form.elements.type.value=type;form.elements.type.dispatchEvent(new Event('change',{bubbles:true}));form.elements.label.value=label;form.requestSubmit();
  for(let i=0;i<180&&form.isConnected&&!form.closest('[hidden]')&&f.workspace.popover;i++){if(form.querySelector('output')?.textContent)break;await wait(30);}
  check('FORM_COMMIT',(!form.isConnected||!!form.closest('[hidden]')||!f.workspace.popover)&&!form.querySelector('output')?.textContent,{error:form.querySelector('output')?.textContent,hidden:!!form.closest('[hidden]'),popover:!!f.workspace.popover});
  await settle();
  const row=checkProjection().find(e=>e.source===source&&e.target===target&&e.type===type&&e.label===label);
  check('EDIT_DATA',!!row,{source,target,type,label,rows:rows()});return row;
 };
 const selectEdge=async id=>{view().selectTyped({kind:'edge',id},{source:'parity-owned-edge'});await settle();return actionCheck(id);};
 if(stage==='mount'){
  if(visual){const result=f.m0Composition.binding.setView(mode);check('VIEW',result.ok,{result});}
  else if(surface==='scenarios'){const tab=document.querySelector('[data-view="'+mode+'"]');check('VIEW_TAB',!!tab);tab.click();}
  await settle();const expected=checkProjection();
  const expectedCount=visual?(mode==='PATH'?2:mode==='CANVAS'?1:0):3;
  if(!args.empty)check('INITIAL_COUNT',expected.length===expectedCount,{count:expected.length,expectedCount});else check('RELOADED_EMPTY',expected.length===0,{expected});
  if(args.empty){check('STALE_EDGE_SELECTION',view().setSelectedEdge(visual?'path-order:owner-ui-a:owner-ui-b':'bridge:p:q')===null&&!view().selectedEdge);check('NO_STALE_ACTION',!f.registry.availability('spatial.selection.editEdge').enabled&&!f.registry.availability('spatial.selection.unlinkEdge').enabled);}
  if(!visual&&surface==='scenarios'){check('PHASES_RETAINED',view().model.nodes.some(n=>n.id==='phase:p')&&view().model.nodes.some(n=>n.id==='phase:q')&&a.definition.phases.length===2);}
  return {surface,mode,edges:expected.map(e=>e.id),synthetic:0,phaseOrderPreserved:!visual&&surface==='scenarios'};
 }
 if(stage==='enterpriseNodeInspector'){
  view().selectTyped({kind:'node',id:'a'},{source:'parity-enterprise-native-node'});await settle();
  const carrier=document.getElementById('domainContext');
  check('NATIVE_NODE_RESTORED',!!carrier?.querySelector('.ent-context')&&!carrier.querySelector('[data-context-command="spatial.selection.editEdge"]'),{html:carrier?.innerText?.slice(0,400)});
  return {surface,mode,node:'a',nativeInspectorRestored:true};
 }
 if(stage==='reorderPath'){
  const before=ordered(checkProjection()),order=a.workingPathProjection().map(r=>r.representationId);
  const result=await f.registry.execute('visualize.pathMoveStep',{representationId:'owner-ui-c',representationIds:['owner-ui-c'],beforeRepresentationId:'owner-ui-a',direction:'up',route:'parity-order-independent'});
  await settle();const after=a.workingPathProjection().map(r=>r.representationId);
  check('ORDER_INDEPENDENT',result?.ok===true&&!same(order,after)&&same(before,ordered(checkProjection())),{result,order,after,before,edges:rows()});
  const saved=await read();return {surface,mode,firstSteps:after.slice(0,4),stepCount:after.length,relationsUnchanged:true,providerRevision:saved.revision};
 }
 if(stage==='hit'){
  const row=rows().find(e=>e.id===args.id);check('HIT_RECORD',!!row,{id:args.id});
  view().frame([row.source,row.target]);await settle();
  const group=view().svg.querySelector('[data-edge="'+CSS.escape(row.id)+'"]'),path=group?.querySelector('.relation-hit-target');
  check('HIT_PATH',!!path&&!!path.getScreenCTM(),{id:row.id});
  const m=path.getScreenCTM(),length=path.getTotalLength();
  for(const t of [.5,.35,.65,.25,.75,.15,.85,.45,.55,.1,.9]){
   const local=path.getPointAtLength(length*t),p=new DOMPoint(local.x,local.y).matrixTransform(m),hit=document.elementFromPoint(p.x,p.y);
   if(hit?.closest('[data-edge]')?.dataset.edge===row.id)return {x:p.x,y:p.y};
  }
  fail('EDGE_HIT_OCCLUDED',{id:row.id,bounds:group.getBoundingClientRect().toJSON(),viewport:view().svg.getBoundingClientRect().toJSON()});
 }
 if(stage==='edit'){
  const row=rows().find(e=>e.id===args.id);check('EDIT_RECORD',!!row);
  await actionCheck(row.id);
  if(f.workspace.api.effectivePaneState('right')!=='open')f.workspace.api.togglePane('right');await settle();
   if(surface==='enterprise'){f.m0Composition.presentation.refresh();await settle();await actionCheck(row.id);}
  const camera=JSON.stringify(view().model.camera);
  const actions=f.spatialTools.actions(),right=f.wave3Assembly?.contextContainer||document.querySelector('#domainContext');
  const pane=right?.querySelector('[data-context-command="spatial.selection.editEdge"]'),paneUnlink=right?.querySelector('[data-context-command="spatial.selection.unlinkEdge"]');
  check('PANE_ACTIONS',commands.every(c=>!!right?.querySelector('[data-context-command="'+c+'"]:not(:disabled)')),{pane:!!pane,paneUnlink:!!paneUnlink,right:right?.id,html:right?.innerText?.slice(0,700)});
  pane.closest('details')?.setAttribute('open','');pane.click();
  const newType=surface==='enterprise'?'DEPENDS_ON':'relates',next=await editForm({source:row.source,target:row.target,type:newType,label:'Owner parity edited'});
  check('EDIT_CAMERA',JSON.stringify(view().model.camera)===camera);
  const p=await read();check('PERSISTED_EDIT',p.records.some(e=>e.id===next.id&&e.type===newType&&e.label==='Owner parity edited'),{p});
  if(visual&&mode==='PATH')check('SHARED_CANVAS_PRESERVED',p.all.some(e=>e.id===seed.edgeId&&e.label==='Owned edge'&&e.views.join(',')==='CANVAS'),{all:p.all});
  return {surface,mode,edited:next.id,source:next.source,target:next.target,type:newType,actions,paneActionsObserved:!!pane&&!!paneUnlink,providerRevision:p.revision,cameraPreserved:true};
 }
 if(stage==='reconnect'){
  const row=rows().find(e=>e.id===args.id);check('RECONNECT_RECORD',!!row,{args,rows:rows()});
  await selectEdge(row.id);const v=view(),dest=args.dest;
  v.frame([row.source,row.target,dest]);f.spatialTools.refreshNavigation();await settle();
  const live=view(),handle=document.querySelector('[data-cep-connection-handle="'+args.side+'"]'),node=live.nodeElement(dest);
  check('RECONNECT_HANDLE',!!handle&&!!node,{side:args.side,handle:!!handle,node:!!node});
  const h=handle.getBoundingClientRect(),n=node.getBoundingClientRect(),from={x:h.left+h.width/2,y:h.top+h.height/2};
  const to=[.5,.3,.7].flatMap(x=>[.5,.3,.7].map(y=>({x:n.left+n.width*x,y:n.top+n.height*y}))).find(p=>node.contains(document.elementFromPoint(p.x,p.y)));
  check('RECONNECT_HIT',!!to&&handle.contains(document.elementFromPoint(from.x,from.y)),{from,to});
  window.__parityReconnect={id:row.id,type:row.type,label:String(row.label??''),source:row.source,target:row.target,dest,side:args.side,camera:JSON.stringify(live.model.camera)};
  return {from,to};
 }
 if(stage==='reconnected'){
  const p=window.__parityReconnect;await settle();const source=p.side==='source'?p.dest:p.source,target=p.side==='target'?p.dest:p.target;
  const r=checkProjection(),next=r.find(e=>e.source===source&&e.target===target&&e.type===p.type&&String(e.label??'')===p.label);
  if(args.cancelled)check('CANCEL_NO_MUTATION',r.some(e=>e.id===p.id&&e.source===p.source&&e.target===p.target)&&!next,{p,r});
  else check('RECONNECT_MUTATION',!!next&&!r.some(e=>e.source===p.source&&e.target===p.target&&e.type===p.type&&String(e.label??'')===p.label),{p,r});
  check('RECONNECT_CAMERA',p.camera===JSON.stringify(view().model.camera));check('PREVIEW_GONE',!document.querySelector('[data-cep-connection-preview]'));
  const saved=await read();return {surface,mode,cancelled:!!args.cancelled,id:args.cancelled?p.id:next.id,source:args.cancelled?p.source:source,target:args.cancelled?p.target:target,providerRevision:saved.revision,cameraPreserved:true};
 }
 if(stage==='reverse'){
  const row=structuredClone(rows().find(e=>e.id===args.id));await selectEdge(row.id);const camera=JSON.stringify(view().model.camera);
  const res=await f.registry.execute('spatial.selection.reverseEdge',{route:'owner-relationship-parity'});
  await settle();const next=checkProjection().find(e=>e.source===row.target&&e.target===row.source&&e.type===row.type&&e.label===row.label);
  check('REVERSE',res?.ok!==false&&!!next,{res,rows:rows()});check('REVERSE_CAMERA',camera===JSON.stringify(view().model.camera));
  const saved=await read();return {surface,mode,id:next.id,source:next.source,target:next.target,providerRevision:saved.revision};
 }
 if(stage==='unlinkAll'){
  const initial=checkProjection().map(e=>e.id),camera=JSON.stringify(view().model.camera),nodes=view().model.projectedNodes().map(n=>n.id).sort();
  for(const id of initial){await selectEdge(id);const res=await f.registry.execute('spatial.selection.unlinkEdge',{route:'owner-relationship-parity'});check('UNLINK',res?.ok!==false&&!rows().some(e=>e.id===id),{id,res,rows:rows()});await settle();checkProjection();}
  check('NO_AUTO_AFTER_UNLINK',checkProjection().length===0&&view().svg.querySelectorAll('[data-edge]').length===0);
  check('NODES_PRESERVED',same(nodes,view().model.projectedNodes().map(n=>n.id).sort()));
  check('UNLINK_CAMERA',camera===JSON.stringify(view().model.camera));
  const p=await read();
  if(visual&&mode==='PATH')check('OTHER_VIEW_UNCHANGED',p.all.some(e=>e.id===seed.edgeId&&e.label==='Owned edge'&&e.views.join(',')==='CANVAS'));
  return {surface,mode,removed:initial.length,remaining:p.records.length,providerRevision:p.revision,nodesPreserved:true};
 }
 if(stage==='createAdjacent'){
  check('CREATE_EMPTY',checkProjection().length===0);
  const [source,target]=visual?['owner-ui-a','owner-ui-b']:['a','b'];
  const v=view();v.frame([source,target]);await settle();
  const live=view();live.selectTyped({kind:'node',id:source},{source:'parity-manual-connect'});live.selectTyped({kind:'node',id:target},{toggle:true,source:'parity-manual-connect'});await settle();
  const avail=f.registry.availability('spatial.selection.connect');check('CREATE_ADMISSION',avail.enabled,{avail,refs:view().model.selectionKernel.selectedRefs()});
  const res=await f.registry.execute('spatial.selection.connect',{route:'owner-parity-manual-connect'});check('CREATE_COMMAND',res?.ok!==false,{res});
  const type=surface==='enterprise'?'DEPENDS_ON':'connects';
  let row;
  if(document.querySelector('#foundationMenu:not([hidden]) form[data-spatial-connect]'))row=await editForm({source,target,type,label:'Owner explicit adjacent'});
  else {await settle();row=checkProjection().find(e=>e.source===source&&e.target===target&&e.type===type);check('CREATE_DIRECT',!!row,{res,rows:rows()});}
  check('CREATE_EXACTLY_ONE',checkProjection().length===1,{rows:rows()});
  const p=await read();return {surface,mode,id:row.id,source,target,providerRevision:p.revision};
 }
 fail('UNKNOWN_STAGE',{stage});
}

export async function runRelationshipParity({run,navigate,click,drag,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI,remainingOnly=false,finalOnly=false}){
 const log=(n,x)=>console.log(n,JSON.stringify(x));
 const call=(stage,surface,mode,seed,args)=>run(parityStage,stage,surface,mode,seed,args||{});
 if(!remainingOnly){
 // PATH and Scenarios Topology are the two affected projection producers.
 for(const [surface,mode] of [['visualize','PATH'],['scenarios','topology']]){
  const seed=surface==='visualize'?await run(seedOwnerSpatialUI):await run(seedOwnerScenarioUI);
  await navigate(surface,seed.stateId);
  log('PASS_RELATION_PROJECTION',await call('mount',surface,mode,seed));
  const id=surface==='visualize'?seed.edgeId:'ab';
  await click(await call('hit',surface,mode,seed,{id}));
  const edited=await call('edit',surface,mode,seed,{id});log('PASS_RELATION_EDIT',edited);
  const third=surface==='visualize'?'owner-ui-c':'c';
  let g=await call('reconnect',surface,mode,seed,{id:edited.edited,side:'target',dest:third});
  await drag(g,true);log('PASS_RELATION_RECONNECT_CANCEL',await call('reconnected',surface,mode,seed,{cancelled:true}));
  g=await call('reconnect',surface,mode,seed,{id:edited.edited,side:'target',dest:third});await drag(g);
  const connected=await call('reconnected',surface,mode,seed);log('PASS_RELATION_RECONNECT',connected);
  const reversed=await call('reverse',surface,mode,seed,{id:connected.id});log('PASS_RELATION_REVERSE',reversed);
  log('PASS_RELATION_UNLINK_NO_AUTO',await call('unlinkAll',surface,mode,seed));
  await navigate(surface,seed.stateId);
  log('PASS_RELATION_EMPTY_AFTER_REOPEN',await call('mount',surface,mode,seed,{empty:true}));
  log('PASS_RELATION_EXPLICIT_ADJACENT',await call('createAdjacent',surface,mode,seed));
  log('PASS_RELATION_UNLINK_NO_AUTO',await call('unlinkAll',surface,mode,seed));
 }
 // Unchanged projection consumers: control the common relationship contract.
 const seed=await run(seedOwnerSpatialUI);await navigate('visualize',seed.stateId);
 for(const mode of ['CANVAS','GRAPH']){
  log('PASS_RELATION_CONTROL_PROJECTION',await call('mount','visualize',mode,seed));
  if(mode==='CANVAS'){
   await click(await call('hit','visualize',mode,seed,{id:seed.edgeId}));log('PASS_RELATION_CONTROL_EDIT',await call('edit','visualize',mode,seed,{id:seed.edgeId}));
  }else log('PASS_RELATION_CONTROL_CREATE',await call('createAdjacent','visualize',mode,seed));
 }
 }else{
  // Reuse completed projection/edit/target-reconnect/unlink/readback receipts.
  // Exercise only the newly needed source-reconnect and order independence.
  for(const [surface,mode] of (finalOnly?[['scenarios','topology']]:[['visualize','PATH'],['scenarios','topology']])){
   const seed=surface==='visualize'?await run(seedOwnerSpatialUI):await run(seedOwnerScenarioUI);
   await navigate(surface,seed.stateId);await call('mount',surface,mode,seed);
   const id=surface==='visualize'?seed.keepId:'bc',dest=surface==='visualize'?'owner-ui-a':'a';
   await drag(await call('reconnect',surface,mode,seed,{id,side:'source',dest}));
   log('PASS_RELATION_SOURCE_RECONNECT',await call('reconnected',surface,mode,seed));
   if(surface==='visualize')log('PASS_RELATION_ORDER_INDEPENDENT',await call('reorderPath',surface,mode,seed));
  }
  const graph=await run(seedOwnerSpatialUI);await navigate('visualize',graph.stateId);
  await call('mount','visualize','GRAPH',graph);
  const edge=await call('createAdjacent','visualize','GRAPH',graph);
  await click(await call('hit','visualize','GRAPH',graph,{id:edge.id}));
  log('PASS_RELATION_GRAPH_PANE_EDIT',await call('edit','visualize','GRAPH',graph,{id:edge.id}));
 }
 const ent=await run(seedOwnerStructuralRemovalUI,'enterprise');await navigate('enterprise',ent.stateId);
 log('PASS_RELATION_CONTROL_PROJECTION',await call('mount','enterprise','topology',ent));
 await click(await call('hit','enterprise','topology',ent,{id:'ab'}));log('PASS_RELATION_ENTERPRISE_PANE_EDIT',await call('edit','enterprise','topology',ent,{id:'ab'}));
 log('PASS_RELATION_ENTERPRISE_NATIVE_RESTORED',await call('enterpriseNodeInspector','enterprise','topology',ent));
 log('PASS_RELATION_ENTERPRISE_UNLINK_NO_AUTO',await call('unlinkAll','enterprise','topology',ent));
 await navigate('enterprise',ent.stateId);log('PASS_RELATION_ENTERPRISE_EMPTY_AFTER_REOPEN',await call('mount','enterprise','topology',ent,{empty:true}));
 log('PASS_RELATION_ENTERPRISE_EXPLICIT_ADJACENT',await call('createAdjacent','enterprise','topology',ent));
 console.log('PASS_OWNER_RELATIONSHIP_PARITY');
}
