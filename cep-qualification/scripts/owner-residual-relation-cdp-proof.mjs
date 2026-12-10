// Scoped direct-reconnect and cancel proof on real mounted owners.
async function setup(surface,mode,seed,side){
 const f=window.CEPFoundation;
 if(surface==='visualize')f.m0Composition.binding.setView(mode);
 if(surface==='scenarios'){const b=document.querySelector('[data-view="'+mode+'"]');if(b)b.click();}
 await new Promise(r=>setTimeout(r,160));
 const v=f.spatialTools.view(),adapter=surface==='visualize'?f.m0Composition.adapter:f.m0Composition.domain;
 const ids=surface==='visualize'?['owner-ui-a','owner-ui-b','owner-ui-c']:['a','b','c'];
 const [a,b,c]=ids,from=side==='source'?b:a,to=side==='source'?c:b,dest=side==='source'?a:c;
 const edge=v.model.projectedEdges().find(e=>e.source===from&&e.target===to&&!e.presentationOrder&&!e.presentationDerived&&e.canonicalProjection!==true);
 if(!edge)throw Error('RECONNECT_EDGE_MISSING '+JSON.stringify({surface,mode,side,from,to,edges:v.model.projectedEdges().map(e=>({id:e.id,source:e.source,target:e.target,type:e.type}))}));
 v.frame?.(ids);v.selectTyped({kind:'edge',id:edge.id},{source:'residual-reconnect'});f.spatialTools.refreshNavigation();
 await new Promise(r=>setTimeout(r,150));
 const live=f.spatialTools.view(),handle=document.querySelector('[data-cep-connection-handle="'+side+'"]');
 const node=live.nodeElement?.(dest)||live.svg?.querySelector('[data-node="'+dest+'"],[data-visualize-select="'+dest+'"]');
 if(!handle||!node)throw Error('RECONNECT_HANDLE_NODE_MISSING '+JSON.stringify({surface,mode,side,handle:!!handle,node:!!node,edge:{id:edge.id,type:edge.type},selection:live.model.selectionKernel.selectedRefs(),availability:f.registry.availability(side==='source'?'spatial.selection.reconnectSource':'spatial.selection.reconnectTarget'),controls:[...document.querySelectorAll('[data-cep-connection-handle]')].map(b=>b.dataset.cepConnectionHandle),host:live.svg.getBoundingClientRect().toJSON()}));
 const h=handle.getBoundingClientRect(),n=node.getBoundingClientRect();
 const hit=[.5,.3,.7].flatMap(x=>[.5,.3,.7].map(y=>({x:n.left+n.width*x,y:n.top+n.height*y}))).find(p=>node.contains(document.elementFromPoint(p.x,p.y)));
 if(!hit)throw Error('RECONNECT_DESTINATION_OCCLUDED '+dest);
 const start={x:h.left+h.width/2,y:h.top+h.height/2};
 if(!handle.contains(document.elementFromPoint(start.x,start.y)))throw Error('RECONNECT_HANDLE_OCCLUDED '+side);
 const read=await adapter.persistence.read(seed.stateId,null,'COMMITTED',true);
 const rows=surface==='visualize'?read.payload?.edges:surface==='labs'?read.payload?.definition?.dependencies:surface==='enterprise'?read.payload?.relationState?.records:read.payload?.relationWorking?.records;
 const original=rows?.find(e=>e.id===edge.id||'edge:'+e.id===edge.id);
 if(!read.ok||!original)throw Error('RECONNECT_CANONICAL_SOURCE_MISSING');
 window.__resRelation={surface,mode,side,from,to,dest,edge:{id:edge.id,type:edge.type},canonicalType:original.type,adapter,camera:JSON.stringify(live.model.camera),seed};
 return {from:start,to:hit};
}
async function verify(cancelled){
 const p=window.__resRelation,f=window.CEPFoundation;
 await new Promise(r=>setTimeout(r,220));
 const v=f.spatialTools.view(),edges=v.model.projectedEdges(),old=edges.find(e=>e.source===p.from&&e.target===p.to&&e.type===p.edge.type);
 const from=p.side==='source'?p.dest:p.from,to=p.side==='target'?p.dest:p.to;
 const next=edges.find(e=>e.source===from&&e.target===to&&e.type===p.edge.type);
 if(cancelled?!old||!!next:!!old||!next)throw Error('RECONNECT_ORACLE '+JSON.stringify({surface:p.surface,mode:p.mode,cancelled,old:!!old,next:!!next,edges:edges.map(e=>[e.source,e.target,e.type])}));
 if(JSON.stringify(v.model.camera)!==p.camera)throw Error('RECONNECT_CAMERA_CHANGED '+p.surface);
 if(document.querySelector('[data-cep-connection-preview]'))throw Error('RECONNECT_PREVIEW_LEAK');
 if(!cancelled){
  const r=p.surface==='visualize'?await f.registry.execute('visualize.saveWorking'):await p.adapter.saveDraft(p.adapter.workingStateId);
  if(r?.ok===false)throw Error('RECONNECT_SAVE '+JSON.stringify(r));
  const read=await p.adapter.persistence.read(p.seed.stateId,null,'COMMITTED',true);
  const rec=p.surface==='visualize'?read.payload?.edges?.filter(e=>e.views?.includes(p.mode)):p.surface==='labs'?read.payload?.definition?.dependencies?.map(e=>({...e,source:e.from,target:e.to})):p.surface==='enterprise'?read.payload?.relationState?.records:read.payload?.relationWorking?.records;
  const type=p.canonicalType||p.edge.type;
  if(!read.ok||!rec?.some(e=>e.source===from&&e.target===to&&e.type===type)||rec.some(e=>e.source===p.from&&e.target===p.to&&e.type===type))throw Error('RECONNECT_PROVIDER '+JSON.stringify({surface:p.surface,from,to,rec}));
 }
 return {surface:p.surface,mode:p.mode,side:p.side,cancelled,edge:cancelled?p.edge.id:next.id,from,to};
}
async function enterpriseLightComposer(seed){
 const f=window.CEPFoundation,d=f.m0Composition.domain,view=()=>f.spatialTools.view(),camera=JSON.stringify(view().model.camera);
 const button=document.querySelector('[data-command="enterprise.edit"]');if(!button||button.disabled)throw Error('LIGHT_RELATION_COMMAND_UNAVAILABLE');
 button.click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const form=document.querySelector('form[data-relation-composer]');if(!form||form.closest('.ent-body'))throw Error('LIGHT_RELATION_FORM_NOT_CONTEXTUAL');
 const rect=form.getBoundingClientRect();if(!rect.width||!rect.height||rect.width>innerWidth*.9)throw Error('LIGHT_RELATION_FORM_GEOMETRY');
 form.elements.source.value='a';form.elements.target.value='d';form.elements.type.value='DEPENDS_ON';
 form.requestSubmit();for(let i=0;i<150&&form.isConnected;i++){if(form.querySelector('output')?.textContent)break;await new Promise(r=>setTimeout(r,30));}
 const edge=d.relations.records.find(e=>e.source==='a'&&e.target==='d'&&e.type==='DEPENDS_ON');if(!edge||form.querySelector('output')?.textContent)throw Error('LIGHT_RELATION_SUBMIT '+JSON.stringify({edge,error:form.querySelector('output')?.textContent}));
 const saved=await d.saveDraft(seed.stateId),read=await d.persistence.read(seed.stateId,null,'COMMITTED',true);
 if(!saved.persisted||!read.ok||!read.payload.relationState.records.some(e=>e.id===edge.id)||JSON.stringify(view().model.camera)!==camera)throw Error('LIGHT_RELATION_PROVIDER_OR_CAMERA');
 return {id:edge.id,width:rect.width,providerReadback:true,cameraPreserved:true};
}
export async function runResidualRelations({run,call,navigate,click,drag,escape,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI,othersOnly=false}){
 if(othersOnly){
  for(const [surface,side] of [['scenarios','source']]){
   const seed=surface==='scenarios'?await run(seedOwnerScenarioUI):await run(seedOwnerStructuralRemovalUI,surface);
   await navigate(surface,seed.stateId);
   const mode=surface==='scenarios'||surface==='enterprise'?'topology':'graph';
   const first=await run(setup,surface,mode,seed,side);await drag(first,true);console.log('PASS_RESIDUAL_RECONNECT_CANCEL '+JSON.stringify(await run(verify,true)));
   const second=await run(setup,surface,mode,seed,side);await drag(second);console.log('PASS_RESIDUAL_RECONNECT '+JSON.stringify(await run(verify,false)));
   if(surface==='enterprise'&&side==='source')console.log('PASS_RESIDUAL_LIGHT_COMPOSER '+JSON.stringify(await run(enterpriseLightComposer,seed)));
  }
  return;
 }
 const vis=await run(seedOwnerSpatialUI);
 await navigate('visualize',vis.stateId);
 for(const [mode,side] of [['PATH','target'],['PATH','source'],['CANVAS','target']]){
  // Rebuild each fixture after the first mutating gesture.
  const seed=mode==='PATH'&&side==='target'?vis:await run(seedOwnerSpatialUI);
  if(seed!==vis)await navigate('visualize',seed.stateId);
  const first=await run(setup,'visualize',mode,seed,side);await drag(first,true);console.log('PASS_RESIDUAL_RECONNECT_CANCEL '+JSON.stringify(await run(verify,true)));
  const second=await run(setup,'visualize',mode,seed,side);await drag(second);console.log('PASS_RESIDUAL_RECONNECT '+JSON.stringify(await run(verify,false)));
 }
}

async function setupConnect(surface,mode,seed){
 const f=window.CEPFoundation,adapter=surface==='visualize'?f.m0Composition.adapter:f.m0Composition.domain;
 if(surface==='visualize')f.m0Composition.binding.setView(mode);
 if(surface==='scenarios')document.querySelector('[data-view="'+mode+'"]')?.click();
 await new Promise(r=>setTimeout(r,180));
 const view=()=>f.m0Composition.presentation.navigationView?.()||f.spatialTools.view(),v=view();
 if(!v?.host?.isConnected)throw Error('DIRECT_CONNECTION_VIEW_MISSING '+surface+':'+mode);
 const ids=surface==='visualize'?['owner-ui-a','owner-ui-c']:['a','c'];
 v.frame?.(ids);
 if(v.selectTyped)v.selectTyped({kind:'node',id:ids[0]},{source:'residual-direct-connect'});
 else if(surface==='scenarios'){const node=v.host.querySelector('[data-node="'+CSS.escape(ids[0])+'"]');if(!node)throw Error('SCENARIO_SOURCE_NODE_MISSING');node.click();}else await f.registry.execute('visualize.select',{representationIds:[ids[0]],action:'replace',route:'residual-direct-connect'});
 f.spatialTools.refreshNavigation();await new Promise(r=>setTimeout(r,160));
 const live=view(),handle=document.querySelector('[data-cep-connection-handle="connect"]'),node=live.nodeElement?.(ids[1])||live.svg?.querySelector('[data-node="'+ids[1]+'"],[data-visualize-select="'+ids[1]+'"]');
 if(!handle||!node)throw Error('DIRECT_CONNECTION_AFFORDANCE '+JSON.stringify({surface,mode,handle:!!handle,node:!!node,available:f.registry.availability('spatial.selection.connect')}));
 const h=handle.getBoundingClientRect(),n=node.getBoundingClientRect(),start={x:h.left+h.width/2,y:h.top+h.height/2};
 const target=[.5,.3,.7].flatMap(x=>[.5,.3,.7].map(y=>({x:n.left+n.width*x,y:n.top+n.height*y}))).find(p=>node.contains(document.elementFromPoint(p.x,p.y)));
 if(!target||!handle.contains(document.elementFromPoint(start.x,start.y)))throw Error('DIRECT_CONNECTION_HIT_TARGET '+surface+':'+mode);
 window.__resConnect={surface,mode,seed,adapter,ids,camera:JSON.stringify(live.model.camera)};
 return {from:start,to:target};
}
async function finishConnect(){
 const p=window.__resConnect,f=window.CEPFoundation,view=()=>f.m0Composition.presentation.navigationView?.()||f.spatialTools.view();
 const form=document.querySelector('form[data-spatial-connect]');let selectedType=null;
 if(form){
  if(form.elements.source.value!==p.ids[0]||form.elements.target.value!==p.ids[1])throw Error('DIRECT_CONNECTION_FORM_TARGET');
  const bounds=form.getBoundingClientRect();if(!bounds.width||!bounds.height||bounds.width>innerWidth*.9)throw Error('DIRECT_CONNECTION_LIGHT_TOOL_GEOMETRY');
  selectedType=form.elements.type.value;form.elements.label.value='Residual direct connection';form.requestSubmit();
  for(let i=0;i<180&&form.isConnected;i++){if(form.querySelector('output')?.textContent)throw Error('DIRECT_CONNECTION_FORM '+form.querySelector('output').textContent);await new Promise(r=>setTimeout(r,30));}
 }
 const a=p.adapter,save=p.surface==='visualize'?await f.registry.execute('visualize.saveWorking'):await a.saveDraft(p.seed.stateId),read=await a.persistence.read(p.seed.stateId,null,'COMMITTED',true);
 const rows=p.surface==='visualize'?read.payload?.edges?.filter(e=>e.views?.includes(p.mode)):p.surface==='labs'?read.payload?.definition?.dependencies?.map(e=>({...e,source:e.from,target:e.to})):p.surface==='enterprise'?read.payload?.relationState?.records:read.payload?.relationWorking?.records;
 const edge=rows?.find(e=>e.source===p.ids[0]&&e.target===p.ids[1]&&(!selectedType||e.type===selectedType));
 if(!read.ok||!edge||save?.ok===false||JSON.stringify(view().model.camera)!==p.camera)throw Error('DIRECT_CONNECTION_PROVIDER '+JSON.stringify({surface:p.surface,mode:p.mode,selectedType,edge,rows,save}));
 return {surface:p.surface,mode:p.mode,from:edge.source,to:edge.target,relationId:edge.id,type:edge.type,providerReadback:true,cameraPreserved:true,lightTool:!!form};
}
export async function runResidualConnections({run,navigate,drag,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI}){
 for(const [surface,mode] of [['scenarios','timeline'],['scenarios','flow'],['scenarios','canvas']]){
  const seed=surface==='visualize'?await run(seedOwnerSpatialUI):surface==='scenarios'?await run(seedOwnerScenarioUI):await run(seedOwnerStructuralRemovalUI,surface);
  await navigate(surface,seed.stateId);const g=await run(setupConnect,surface,mode,seed);await drag(g);console.log('PASS_RESIDUAL_DIRECT_CONNECTION '+JSON.stringify(await run(finishConnect)));
 }
}
