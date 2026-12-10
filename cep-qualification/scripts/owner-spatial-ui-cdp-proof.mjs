export async function seedOwnerSpatialUI(){
 const {VisualizeDomainAdapter}=await import('/adapters/visualize/domain.js');
 const {DomainWorkingStateClient}=await import('/adapters/persistence/domain-state-client.js');
 const stateId='isolated-owner-spatial-ui-'+crypto.randomUUID();
 const nodes=[{representationId:'owner-ui-a',label:'A',x:44,y:70,views:['PATH','CANVAS','GRAPH','TREE']},{representationId:'owner-ui-b',label:'B',x:250,y:70,views:['PATH','CANVAS','GRAPH','TREE']},{representationId:'owner-ui-c',label:'C',x:44,y:205,views:['PATH','CANVAS','GRAPH','TREE']},{representationId:'owner-ui-locked',label:'Locked',x:250,y:205,locked:true,views:['PATH']}];
 const adapter=new VisualizeDomainAdapter({workingStateId:stateId,representations:nodes});
 if(!adapter.activateView('PATH').ok)throw Error('OWNER_UI_PATH_SEED');
 adapter.model.selectionKernel.replace(['owner-ui-locked'],{source:'owner-ui-seed-lock'});
 if(!adapter.setSelectionLocked({locked:true}).ok||adapter.model.nodes.find(n=>n.id==='owner-ui-locked')?.locked!==true)throw Error('OWNER_UI_REAL_LOCK_SEED');
 adapter.model.selectionKernel.clear({source:'owner-ui-seed-clear'});
 const e=adapter.linkWorkingRepresentations({source:'owner-ui-a',target:'owner-ui-b',type:'connects',mode:'PATH',label:'Owned edge'});
 if(!e.ok)throw Error('OWNER_UI_EDGE_SEED:'+e.code);
 const keep=adapter.linkWorkingRepresentations({source:'owner-ui-b',target:'owner-ui-c',type:'depends',mode:'PATH',label:'Unrelated'});
 if(!keep.ok)throw Error('OWNER_UI_UNRELATED_SEED:'+keep.code);
 // Shared presentation edge must retain its other-view membership.
 adapter.model.edges.find(x=>x.id===e.edge.id).views=['PATH','CANVAS'];
 adapter.model.collections=[{id:'owner-ui-group',name:'Selected container',color:'#64748b',description:'Keep members',nodeIds:['owner-ui-a','owner-ui-b'],boundsMode:'AUTO_FIT_CONTENT'}];
 adapter.model.camera={x:24,y:24,zoom:.7};
 adapter.persistence=new DomainWorkingStateClient('visualize');await adapter.persistence.read(stateId);
 const saved=await adapter.saveWorking();if(!saved.persisted||!saved.readback)throw Error('OWNER_UI_SEED_NOT_SAVED:'+JSON.stringify(saved));
 return {stateId,edgeId:e.edge.id,keepId:keep.edge.id};
}
export async function ownerSpatialUIProof(seed){
 const f=window.CEPFoundation,adapter=f.m0Composition.adapter,registry=f.registry,tests=[];
 const check=(name,ok,detail='')=>{if(!ok)throw Error('OWNER_SPATIAL_UI:'+name+':'+detail);tests.push(name);};
 const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const view=()=>f.spatialTools.view(),select=ref=>view().selectTyped(ref,{source:'owner-ui-proof'});
 const execute=async(id,payload={})=>await registry.execute(id,{route:'owner-ui-proof',...payload});
 const nodes=()=>adapter.view('PATH').representationIds(),edge=id=>adapter.model.edges.find(e=>e.id===id);
 const oldConfirm=window.confirm;let dialogs=0;
 window.confirm=()=>{dialogs++;throw Error('UNEXPECTED_REVERSIBLE_DELETE_CONFIRMATION');};
 try{
  check('mounted-actual-path',f.consumer==='visualize'&&f.m0Composition.binding.setView('PATH').ok);await settle();
  const v=view();check('actual-path-surface-and-canonical-owner',v?.svg?.isConnected&&v.svg.querySelector('[data-edge="'+CSS.escape(seed.edgeId)+'"]')&&nodes().includes('owner-ui-a'));
  select({kind:'edge',id:seed.edgeId});await settle();
  const edit=registry.availability('spatial.selection.editEdge'),unlink=registry.availability('spatial.selection.unlinkEdge');
  check('selected-editable-path-edge-actions-enabled',edit.enabled&&unlink.enabled,JSON.stringify({edit,unlink,refs:view().model.selectionKernel.selectedRefs()}));
  const toolbar=view().host.querySelector('[data-spatial-selection-tools]');check('actual-path-toolbar-edge-actions-enabled',!!toolbar?.querySelector('[data-spatial-action="spatial.selection.editEdge"]:not(:disabled)')&&!!toolbar?.querySelector('[data-spatial-action="spatial.selection.unlinkEdge"]:not(:disabled)'));
  toolbar.querySelector('[data-spatial-action="spatial.selection.editEdge"]').click();await settle();
  const form=document.querySelector('form[data-spatial-connect]');check('path-edit-flyout-real-target',!!form&&form.elements.source.value==='owner-ui-a'&&form.elements.target.value==='owner-ui-b');
  form.elements.label.value='Owner edited edge';form.requestSubmit();
  for(let i=0;i<150&&form.isConnected;i++){if(form.querySelector('output')?.textContent)break;await new Promise(r=>setTimeout(r,30));}
  const replacement=adapter.relationProjection('PATH').find(e=>e.kind==='user-working-relation'&&e.source==='owner-ui-a'&&e.target==='owner-ui-b'&&e.label==='Owner edited edge');
  check('path-edit-label-real-command',!!replacement&&replacement.id!==seed.edgeId&&edge(seed.edgeId)?.label==='Owned edge'&&edge(seed.edgeId)?.views.join(',')==='CANVAS'&&!form.querySelector('output')?.textContent,JSON.stringify({replacement,original:edge(seed.edgeId),error:form.querySelector('output')?.textContent}));
  const edited=await adapter.persistence.read(seed.stateId,null,'COMMITTED',true);check('path-edit-durable',edited.ok&&edited.payload.edges.some(e=>e.id===replacement.id&&e.label==='Owner edited edge'&&e.views.join(',')==='PATH')&&edited.payload.edges.some(e=>e.id===seed.edgeId&&e.label==='Owned edge'&&e.views.join(',')==='CANVAS'));
  select({kind:'edge',id:replacement.id});await settle();const removed=await execute('spatial.selection.unlinkEdge');await settle();
  check('path-unlink-actual-membership',removed.ok&&!edge(replacement.id)?.views.includes('PATH')&&edge(seed.edgeId)?.views.includes('CANVAS')&&edge(seed.keepId)?.views.includes('PATH'),JSON.stringify(removed));
  check('path-unlink-undo',adapter.undoPresentation().ok&&edge(replacement.id)?.views.includes('PATH'));check('path-edit-undo-restores-shared-membership',adapter.undoPresentation().ok&&edge(seed.edgeId)?.views.includes('PATH')&&edge(seed.edgeId)?.views.includes('CANVAS')&&!edge(replacement.id));f.m0Composition.presentation.render();await settle();
  check('no-synthetic-path-order-relationships',!view().model.edges.some(e=>e.presentationOrder||String(e.id).startsWith('path-order:'))&&!view().svg.querySelector('[data-edge^="path-order:"]'));
  select({kind:'collection',id:'owner-ui-group'});await settle();
  const keep=await execute('visualize.removeSelection');await settle();
  check('ordinary-collection-removal-no-dialog-keeps-members',keep?.ok===true&&dialogs===0&&nodes().includes('owner-ui-a')&&nodes().includes('owner-ui-b')&&!adapter.model.collections.some(g=>g.id==='owner-ui-group')&&edge(seed.edgeId).views.includes('PATH'),JSON.stringify(keep));
  check('collection-removal-undo',adapter.undoPresentation().ok&&adapter.model.collections.some(g=>g.id==='owner-ui-group'));f.m0Composition.presentation.render();await settle();
  select({kind:'node',id:'owner-ui-a'});await settle();
  const del=await execute('visualize.removeSelection');await settle();
  check('ordinary-node-delete-removes-owned-incident-view-membership',del?.ok===true&&dialogs===0&&!nodes().includes('owner-ui-a')&&nodes().includes('owner-ui-b')&&!edge(seed.edgeId).views.includes('PATH')&&edge(seed.edgeId).views.includes('CANVAS')&&edge(seed.keepId).views.includes('PATH'),JSON.stringify(del));
  check('node-deletion-undo-exact-membership',adapter.undoPresentation().ok&&nodes().includes('owner-ui-a')&&edge(seed.edgeId).views.includes('PATH'));
  check('node-deletion-redo-exact-membership',adapter.redoPresentation().ok&&!nodes().includes('owner-ui-a')&&!edge(seed.edgeId).views.includes('PATH')&&edge(seed.edgeId).views.includes('CANVAS'));
  check('node-restore-for-next-proof',adapter.undoPresentation().ok);f.m0Composition.presentation.render();await settle();
  select({kind:'node',id:'owner-ui-locked'});await settle();const before=adapter.presentationHistory().history.length;
  check('locked-target-denied-no-history',!registry.availability('visualize.removeSelection').enabled&&nodes().includes('owner-ui-locked')&&before===adapter.presentationHistory().history.length,JSON.stringify({availability:registry.availability('visualize.removeSelection'),refs:view().model.selectionKernel.selectedRefs(),locked:adapter.model.nodes.find(n=>n.id==='owner-ui-locked')?.locked}));
  // Explicit with-contents route remains separate and reversible.
  select({kind:'collection',id:'owner-ui-group'});await settle();const withContents=await execute('visualize.removeSelectionWithContents');await settle();
  check('explicit-with-contents-deletes-exact-members-and-owned-edges',withContents?.ok===true&&dialogs===0&&!nodes().includes('owner-ui-a')&&!nodes().includes('owner-ui-b')&&nodes().includes('owner-ui-c')&&!edge(seed.edgeId).views.includes('PATH')&&!edge(seed.keepId).views.includes('PATH')&&edge(seed.edgeId).views.includes('CANVAS'),JSON.stringify(withContents));
  check('with-contents-undo',adapter.undoPresentation().ok&&nodes().includes('owner-ui-a')&&nodes().includes('owner-ui-b')&&edge(seed.keepId).views.includes('PATH'));f.m0Composition.presentation.render();await settle();
  const spatial=view();spatial.model.camera={x:24,y:24,zoom:.6};spatial.render();
  const camera=JSON.stringify(spatial.model.camera);check('visible-result-reveal-does-not-pan-or-zoom',spatial.reveal(['owner-ui-a'],{notifyChange:false})&&JSON.stringify(spatial.model.camera)===camera,JSON.stringify({camera:spatial.model.camera,width:spatial.svg.clientWidth,height:spatial.svg.clientHeight}));
  spatial.model.camera={x:-1000,y:-1000,zoom:.6};spatial.render();check('offscreen-result-reveal-preserves-zoom-and-reaches-node',spatial.reveal(['owner-ui-a'])&&spatial.model.camera.zoom===.6&&!!spatial.nodeElement('owner-ui-a'));
  const rect=spatial.nodeElement('owner-ui-a').querySelector('.node-surface').getBoundingClientRect(),bounds=spatial.svg.getBoundingClientRect();
  check('minimal-reveal-actual-node-inside-viewport',rect.left>=bounds.left-1&&rect.right<=bounds.right+1&&rect.top>=bounds.top-1&&rect.bottom<=bounds.bottom+1,JSON.stringify({node:rect.toJSON(),viewport:bounds.toJSON()}));
  // Final provider readback checks both view-local relation membership and
  // canonical identity without retesting unrelated save performance.
  const receipt=await execute('visualize.saveWorking');check('official-working-provider-save',receipt?.persisted===true&&receipt?.readback===true,JSON.stringify(receipt));
  const read=await adapter.persistence.read(seed.stateId,null,'COMMITTED',true);
  check('provider-exact-deletion-undo-and-camera-readback',read?.ok===true&&read.payload.nodes.some(n=>n.id==='owner-ui-a')&&read.payload.edges.some(e=>e.id===seed.edgeId&&e.views.includes('PATH')&&e.views.includes('CANVAS'))&&read.payload.collections.some(g=>g.id==='owner-ui-group'));
  return {tests,dialogs,scope:'MOUNTED_ACTUAL_PATH_UI_AND_OFFICIAL_ISOLATED_PROVIDER'};
 }finally{window.confirm=oldConfirm;}
}

export async function ownerRenameSetup(kind){
 const f=window.CEPFoundation,v=f.spatialTools.view();
 const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 if(kind==='left'){
   if(f.workspace.api.state.surface.focusMode)f.workspace.toggleFocus();
   if(f.workspace.api.effectivePaneState('left')!=='open')f.workspace.api.togglePane('left');
   const host=f.workspace.regionHosts.get('LEFT'),selector='.visualize-object-list [data-visualize-select="owner-ui-a"]';
   for(const details of host?.querySelectorAll('details[data-vis-source-group]')||[])details.open=true;
   await settle();
   let row=host?.querySelector(selector);
   for(let i=0;i<60&&(!row||!row.getClientRects().length);i++){await new Promise(r=>setTimeout(r,50));row=f.workspace.regionHosts.get('LEFT')?.querySelector(selector);}
   if(!row||!row.getClientRects().length)throw Error('RENAME_LEFT_ROW_NOT_VISIBLE:'+JSON.stringify({pane:f.workspace.api.effectivePaneState('left'),rect:host?.getBoundingClientRect().toJSON(),host:host?.innerText?.slice(0,800),focus:f.workspace.api.state.surface.focusMode,viewport:[innerWidth,innerHeight]}));
   row.click();await settle();const live=f.workspace.regionHosts.get('LEFT')?.querySelector(selector);live.focus({preventScroll:true});
 }else{v.selectTyped({kind:'collection',id:'owner-ui-group'},{source:'rename-proof'});await settle();f.spatialTools.view().svg.focus({preventScroll:true});}
 const active=f.spatialTools.view();return {kind,focus:document.activeElement?.outerHTML?.slice(0,220),refs:active.model.selectionKernel.selectedRefs(),camera:active.model.camera};
}
export async function ownerRenameCommit(kind,setup){
 const f=window.CEPFoundation,a=f.m0Composition.adapter,expected=kind==='left'?'A':'Selected container',attr=kind==='left'?'data-vz-label':'data-spatial-collection-name',name=kind==='left'?'A renamed':'Renamed collection';
 const input=document.querySelector('['+attr+']');if(!input||input.value!==expected)throw Error('F2_EXACT_TARGET:'+JSON.stringify({kind,expected,value:input?.value,setup,body:document.body.innerText.slice(-500)}));
 input.value=name;input.closest('form').requestSubmit();
 for(let i=0;i<150;i++){if(!f.workspace.popover||!input.isConnected||input.closest('[hidden]'))break;await new Promise(r=>setTimeout(r,40));}
 const error=input.closest('form')?.querySelector('[data-inline-error]')?.textContent;
 const actual=kind==='left'?a.model.nodes.find(n=>n.id==='owner-ui-a')?.label:a.model.collections.find(g=>g.id==='owner-ui-group')?.name;
 if(actual!==name||error||JSON.stringify(f.spatialTools.view().model.camera)!==JSON.stringify(setup.camera))throw Error('F2_RENAME_COMMIT:'+JSON.stringify({kind,actual,error,camera:f.spatialTools.view().model.camera,before:setup.camera}));
 return {kind,actual,cameraPreserved:true};
}
export async function seedOwnerScenarioUI(legacyPhaseTitle=false){
 const {W03ScenarioDomain}=await import('/adapters/scenarios/domain.js'),{RelationDomainAdapter}=await import('/foundation/relations.js'),{DomainWorkingStateClient}=await import('/adapters/persistence/domain-state-client.js');
 const stateId='isolated-owner-scenario-'+crypto.randomUUID(),definition={id:stateId,revision:'1',title:'Owner topology proof',roles:[],environment:{capabilities:[]},rules:[],observability:[],completion:[],references:[],phases:[{id:'p',name:'Phase one',...(legacyPhaseTitle?{title:'Historical alternate title'}:{}),elements:[{id:'a',kind:'event',title:'Event A'},{id:'b',kind:'event',title:'Event B'}]},{id:'q',name:'Other',elements:[{id:'c',kind:'event',title:'Event C'},{id:'d',kind:'event',title:'Event D'}]}]};
 const persistence=new DomainWorkingStateClient('scenarios'),d=new W03ScenarioDomain({definition,persistence});d.workingStateId=stateId;
 d.relationAdapter=new RelationDomainAdapter({owner:d.owner,nodes:definition.phases.flatMap(p=>p.elements.map(e=>({id:e.id,label:e.title}))),relations:[{id:'ab',source:'a',target:'b',type:'connects',direction:'directed'},{id:'bc',source:'b',target:'c',type:'connects',direction:'directed'},{id:'cd',source:'c',target:'d',type:'connects',direction:'directed'}]});
 d.setSpatialPlacement(stateId,{positions:{'phase:p':{x:30,y:35},a:{x:30,y:115},b:{x:180,y:115},'phase:q':{x:30,y:215},c:{x:30,y:300},d:{x:180,y:300}},camera:{x:24,y:24,zoom:.65}});
 await persistence.read(stateId);const saved=await d.saveDraft(stateId);if(!saved.persisted||!saved.readback)throw Error('SCENARIO_SEED_SAVE:'+JSON.stringify(saved));
 return {stateId};
}
export async function ownerScenarioSetup(){
 const f=window.CEPFoundation;if(f.consumer!=='scenarios')throw Error('SCENARIOS_NOT_MOUNTED');
 const tab=document.querySelector('[data-view="topology"]');if(!tab)throw Error('TOPOLOGY_TAB_MISSING');tab.click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const v=f.spatialTools.view();if(!v?.svg?.isConnected||!v.svg.querySelector('[data-edge="ab"]'))throw Error('TOPOLOGY_EDGE_NOT_MOUNTED');
 v.selectTyped({kind:'edge',id:'ab'},{source:'owner-scenario-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const edit=f.registry.availability('spatial.selection.editEdge'),unlink=f.registry.availability('spatial.selection.unlinkEdge'),bar=v.host.querySelector('[data-spatial-selection-tools]');
 if(!edit.enabled||!unlink.enabled||!bar?.querySelector('[data-spatial-action="spatial.selection.editEdge"]:not(:disabled)')||!bar?.querySelector('[data-spatial-action="spatial.selection.unlinkEdge"]:not(:disabled)'))throw Error('TOPOLOGY_EDGE_ACTIONS:'+JSON.stringify({edit,unlink,refs:v.model.selectionKernel.selectedRefs()}));
 bar.querySelector('[data-spatial-action="spatial.selection.editEdge"]').click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const form=document.querySelector('form[data-spatial-connect]');if(!form||form.elements.source.value!=='a'||form.elements.target.value!=='b')throw Error('TOPOLOGY_EDIT_FLYOUT_TARGET');
 form.elements.label.value='Owner topology edge edited';form.requestSubmit();
 for(let i=0;i<150&&form.isConnected;i++){if(form.querySelector('output')?.textContent)break;await new Promise(r=>setTimeout(r,30));}
 const d=f.m0Composition.domain;
 if(d.relationAdapter.records.find(e=>e.id==='ab')?.label!=='Owner topology edge edited'||form.querySelector('output')?.textContent)throw Error('TOPOLOGY_EDIT_COMMAND:'+String(form.querySelector('output')?.textContent));
 const live=f.spatialTools.view();live.selectTyped({kind:'edge',id:'ab'},{source:'owner-scenario-unlink'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const removed=await f.registry.execute('spatial.selection.unlinkEdge',{route:'owner-scenario-unlink'});
 if(removed?.id!=='ab'||removed.label!=='Owner topology edge edited'||d.relationAdapter.records.some(e=>e.id==='ab')||!d.relationAdapter.records.some(e=>e.id==='bc'))throw Error('TOPOLOGY_UNLINK_ACTUAL:'+JSON.stringify({removed,records:d.relationAdapter.records}));
 const stored=await d.persistence.read(d.workingStateId,null,'COMMITTED',true);if(!stored.ok||!stored.payload.relationWorking||stored.payload.relationWorking.records.some(e=>e.id==='ab')||!stored.payload.relationWorking.records.some(e=>e.id==='bc'))throw Error('TOPOLOGY_UNLINK_DURABLE:'+JSON.stringify(stored));
 f.spatialTools.view().selectTyped({kind:'node',id:'phase:p'},{source:'owner-scenario-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const actual=f.spatialTools.view();actual.svg.querySelector('[data-node="phase:p"]').focus({preventScroll:true});
 return {camera:actual.model.camera,positions:Object.fromEntries(actual.model.nodes.map(n=>[n.id,[n.x,n.y]])),selection:actual.model.selectionKernel.selectedRefs()};
}
export async function ownerScenarioRename(setup){
 const f=window.CEPFoundation,d=f.m0Composition.domain,input=document.querySelector('[data-inline-value]');if(!input||input.value!=='Phase one')throw Error('PHASE_F2_TARGET:'+JSON.stringify({value:input?.value,setup,selection:d.selectionContext()}));
 input.value='Phase renamed';input.closest('form').requestSubmit();
 for(let i=0;i<150;i++){if(!f.workspace.popover||!input.isConnected||input.closest('[hidden]'))break;await new Promise(r=>setTimeout(r,40));}
 const v=f.spatialTools.view(),positions=Object.fromEntries(v.model.nodes.map(n=>[n.id,[n.x,n.y]])),phase=d.definition.phases.find(p=>p.id==='p');
 if(phase.name!=='Phase renamed'||JSON.stringify(v.model.camera)!==JSON.stringify(setup.camera)||JSON.stringify(positions)!==JSON.stringify(setup.positions)||input.closest('form')?.querySelector('[data-inline-error]')?.textContent)throw Error('PHASE_RENAME_ANCHOR:'+JSON.stringify({phase,camera:v.model.camera,setup,positions}));
 const read=await d.persistence.read(d.workingStateId,null,'COMMITTED',true);if(!read.ok||read.payload.definition.phases.find(p=>p.id==='p')?.name!=='Phase renamed')throw Error('PHASE_RENAME_READBACK');
 return {phase:phase.name,exactPlacement:true,exactCamera:true,readback:true};
}
export async function ownerScenarioLayout(){
 const f=window.CEPFoundation,v=f.spatialTools.view(),panel=document.querySelector('.w03-viewpanel'),topo=document.querySelector('.w03-topo'),board=document.querySelector('.w03-board');
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};
 const p=rect(panel),t=rect(topo),s=rect(v.svg),b=rect(board),scen=rect(board.closest('.w03-scen')),nav=board.parentElement.querySelector('.w03-bar'),navHeight=nav&&!nav.hidden?rect(nav).height:0;
 if(Math.abs(b.width-scen.width)>3||Math.abs(b.height+navHeight-scen.height)>12)throw Error('TOPOLOGY_BOARD_CENTER_TRACK:'+JSON.stringify({b,scen,navHeight}));
 if(p.width<120||p.height<120||Math.abs(t.width-p.width)>3||Math.abs(t.height-p.height)>3||Math.abs(s.width-t.width)>3||Math.abs(s.height-t.height)>3||p.height<b.height*.65)throw Error('TOPOLOGY_CENTER_ALLOCATION:'+JSON.stringify({panel:p,topology:t,svg:s,board:b,viewport:[innerWidth,innerHeight]}));
 v.svg.focus({preventScroll:true});const style=getComputedStyle(v.svg);if(style.outlineStyle!=='none'||style.boxShadow!=='none')throw Error('WHOLE_SURFACE_FOCUS_FRAME:'+JSON.stringify({outline:style.outlineStyle,shadow:style.boxShadow}));
 return {panel:p,topology:t,svg:s,board:b,scen,navHeight,camera:v.model.camera,viewport:[innerWidth,innerHeight],wholeFrame:false};
}
