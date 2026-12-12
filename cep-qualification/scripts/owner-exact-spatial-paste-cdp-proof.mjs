const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function runExactSpatialPaste({run,call,navigate,chord,click,seedStructuredPair,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI,surface,viewMode='CANVAS'}){
 const check=(name,ok,value)=>{if(!ok)throw Error('EXACT_SPATIAL_PASTE:'+surface+':'+name+':'+JSON.stringify(value));};
 if(surface==='library'){
   const seed=await run(seedStructuredPair);await navigate('library',seed.library);
   const baseline=await run(async seed=>{
     const f=window.CEPFoundation,a=f.structured;f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();f.api.setMode('edit');
     const before=await f.notesCatalog.client.readDocument(a.identity().id),html='Exact quiet explicit save '+crypto.randomUUID();
     a.updateBlock(seed.anchor.id,{html});f.api.renderSurface('main');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
     const edit=document.querySelector('#blockList [data-structured-block-id="'+CSS.escape(seed.anchor.id)+'"] [data-structured-editable]')||document.querySelector('#blockList [contenteditable=true]');if(!edit)throw Error('EDITABLE_MISSING');edit.focus({preventScroll:true});
     const feedback=[],observer=new MutationObserver(records=>{for(const r of records){for(const n of r.addedNodes)feedback.push(n.textContent||'');if(r.type==='characterData')feedback.push(r.target.textContent||'');}});
     const toast=document.querySelector('#toastStack');if(toast)observer.observe(toast,{childList:true,subtree:true,characterData:true});
     window.__quietSave={f,a,seed,html,before,feedback,observer};
     return {html,beforeRevision:before.document.revision,dirty:a.dirty,focused:document.activeElement===edit};
   },seed);
   check('dirty-and-focused',baseline.dirty&&baseline.focused,baseline);await chord('s');
   const result=await run(async()=>{const p=window.__quietSave;let read;for(let i=0;i<160;i++){read=await p.f.notesCatalog.client.readDocument(p.a.identity().id);if(read.ok&&read.document.blocks.some(b=>b.id===p.seed.anchor.id&&b.html===p.html)&&!p.a.dirty&&document.querySelector('#saveStatus')?.dataset.state==='saved')break;await new Promise(r=>setTimeout(r,40));}return {ok:read?.ok&&read.document.blocks.some(b=>b.id===p.seed.anchor.id&&b.html===p.html)&&!p.a.dirty&&document.querySelector('#saveStatus')?.dataset.state==='saved',revision:read?.document?.revision,beforeRevision:p.before.document.revision,feedback:p.feedback,indicator:document.querySelector('#saveStatus')?.textContent};});
   check('real-committed-quiet-save',result.ok&&result.revision!==result.beforeRevision&&!result.feedback.some(t=>/Structured save|تم حفظ .*دائمًا/.test(t)),result);
   console.log('PASS_QUIET_DIRTY_SAVE',JSON.stringify(result));
   await chord('s');await sleep(500);
   const noop=await run(async()=>{const p=window.__quietSave,read=await p.f.notesCatalog.client.readDocument(p.a.identity().id);p.observer.disconnect();return {revision:read.document.revision,feedback:p.feedback,saveStatus:document.querySelector('#saveStatus')?.dataset.state};});
   check('no-op-no-duplicate-revision',noop.revision===result.revision&&!noop.feedback.some(t=>/Structured save|تم حفظ .*دائمًا/.test(t)),noop);
   console.log('PASS_QUIET_EXPLICIT_SAVE',JSON.stringify({baseline,result,noop}));return;
 }
 const seed=surface==='visualize'?await run(seedOwnerSpatialUI):surface==='scenarios'?await run(seedOwnerScenarioUI,true):await run(seedOwnerStructuralRemovalUI,surface);
 await navigate(surface,seed.stateId);
 const setup=await run(async(surface,stateId,viewMode)=>{
  const f=window.CEPFoundation,d=f.m0Composition.adapter||f.m0Composition.domain,{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js'),{spatialCollectionBounds,spatialPasteOrigin,spatialPasteTranslation}=await import('/foundation/spatial/collections.js'),{captureSpatialPlacement}=await import('/foundation/spatial/working-presentation.js');
  f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
  if(surface==='visualize')f.m0Composition.binding.setView(viewMode);if(surface==='scenarios')document.querySelector('[data-view="topology"]').click();
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const view=()=>f.spatialTools.view(),provider=d.workingPersistenceBinding?.client||d.persistence,session=spatialClipboardSession(d,surface),scope=surface==='enterprise'?d.enterpriseId:surface==='visualize'?d.activeMapId:d.definition.id;
  const source=surface==='visualize'?'owner-ui-a':'a',other=surface==='visualize'?'owner-ui-b':'b';
  let v=view();if(surface==='visualize'&&viewMode==='PATH'){d.model.camera={x:24,y:24,zoom:.58};f.m0Composition.presentation.render();v=view();}v.model.camera={x:24,y:24,zoom:.58};v.render();
  if(surface!=='scenarios'){
    if(!v.model.collections.some(g=>g.id==='proof-group')){v.model.collections=v.model.collections.filter(g=>!g.nodeIds.some(id=>id===source||id===other));v.model.collections.push({id:'proof-group',name:'Proof group',color:'#64748b',description:'',nodeIds:[source,other],boundsMode:'AUTO_FIT_CONTENT'});}
    v.model.collections.push({id:'proof-empty',name:'Empty collection',color:'#64748b',description:'',nodeIds:[],boundsMode:'MANUAL_BOUNDS',bounds:{x:32,y:405,width:168,height:100}});
    v.render();
  }
  if(surface==='visualize'){d.workingPersistenceBinding?.changed?.();await d.saveWorking();}else{d.setSpatialPlacement(scope,captureSpatialPlacement(v));await d.saveDraft(stateId);}
  const feedback=[],observer=new MutationObserver(records=>{for(const r of records){for(const n of r.addedNodes)feedback.push(n.textContent||'');if(r.type==='characterData')feedback.push(r.target.textContent||'');}});
  const toast=document.querySelector('#toastStack'),status=document.querySelector('#foundationStatus');for(const target of [toast,status].filter(Boolean))observer.observe(target,{childList:true,subtree:true,characterData:true});
  const nodeIds=p=>surface==='visualize'?p.nodes.map(n=>n.id):surface==='labs'?p.definition.tasks.map(t=>t.id):surface==='enterprise'?p.relationState.nodes.map(n=>n.id):p.definition.phases.flatMap(ph=>['phase:'+ph.id,...ph.elements.map(n=>n.id)]);
  const coords=p=>surface==='visualize'?Object.fromEntries(p.nodes.map(n=>[n.id,{x:n.x,y:n.y}])):p.spatialPresentation[scope].positions;
  const groups=p=>surface==='visualize'?(p.collections||[]):(p.spatialPresentation[scope]?.collections||[]);
  const select=async ref=>{view().selectTyped(ref,{source:'exact-spatial-paste-proof'});view().svg.focus({preventScroll:true});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));};
  const point=(index=0,nearEdge=false)=>{
    const v=view(),r=v.svg.getBoundingClientRect(),left=Math.max(r.left,0),right=Math.min(r.right,innerWidth),top=Math.max(r.top,0),bottom=Math.min(r.bottom,innerHeight),candidates=nearEdge?[[.90,.80],[.92,.62],[.86,.93],[.80,.90]]:[[.44,.43],[.62,.40],[.42,.57],[.58,.55],[.30,.60],[.70,.65],[.37,.75],[.72,.30],[.51,.72],[.25,.48],[.65,.76]];
    for(let i=0;i<candidates.length;i++){const [fx,fy]=candidates[(index+i)%candidates.length],x=left+(right-left)*fx,y=top+(bottom-top)*fy,hit=document.elementFromPoint(x,y);if(!hit||!v.svg.contains(hit)||hit.closest('[data-node],[data-edge],[data-spatial-collection],[data-collection-header],[data-spatial-selection-tools]'))continue;const s=v.point({clientX:x,clientY:y}),world=v.model.world(s.x,s.y);return {x,y,world,camera:{...v.model.camera},rect:{left,right,top,bottom}};}
    throw Error('NO_VISIBLE_BLANK_PASTE_POINT:'+JSON.stringify({surface,rect:r.toJSON(),nodes:v.model.nodes.map(n=>[n.id,n.x,n.y]).slice(0,20)}));
  };
  const read=()=>provider.read(stateId,null,'COMMITTED',true);
  window.__spatialExact={surface,viewMode,d,f,view,provider,session,scope,source,other,nodeIds,coords,groups,select,point,read,feedback,observer,spatialCollectionBounds,spatialPasteOrigin};
  const p=spatialPasteTranslation([{id:'a',x:20,y:40}],[],{x:123.125,y:231.75,exact:true});if(p.dx!==103.125||p.dy!==191.75)throw Error('FRACTIONAL_PIVOT');
  const obstacle={nodes:[{id:'occupied',x:120,y:230}],groups:[]},gp=spatialPasteTranslation([], [{id:'g',nodeIds:[],boundsMode:'MANUAL_BOUNDS',bounds:{x:10,y:10,width:100,height:80}}],{x:123.125,y:231.75,exact:true},obstacle);if(gp.anchor.x!==123.125||gp.anchor.y!==231.75)throw Error('EXPLICIT_COLLISION_OVERRIDDEN');
  return {source,scope,camera:v.model.camera,groups:v.model.collections.map(g=>g.id)};
 },surface,seed.stateId,viewMode);
 check('mounted',!!setup.source,setup);
 const capture=async(ref,intent)=>{
  const before=await run(async ref=>{const p=window.__spatialExact;await p.select(ref);return {wire:p.session.capture?.wire||null,refs:p.view().model.selectionKernel.selectedRefs()};},ref);
  check('typed-capture-target',before.refs.some(r=>r.kind===ref.kind&&r.id===ref.id),before);
  await chord(intent==='cut'?'x':'c');
  const captured=await run(async prior=>{const p=window.__spatialExact;for(let i=0;i<80;i++){if(p.session.capture?.wire&&p.session.capture.wire!==prior)break;await new Promise(r=>setTimeout(r,30));}const c=p.session.capture;return {wire:c?.wire,intent:c?.intent||c?.data?.intent,quiet:!p.feedback.some(s=>/Selection ready to move|Selection copied|تم تحديد العناصر للنقل|تم نسخ التحديد/.test(s))};},before.wire);
  check('native-capture-quiet',captured.wire!==before.wire&&captured.intent===intent&&captured.quiet,captured);
 };
 const paste=async({ref,intent,index,nearEdge=false,repeat=false,context=false})=>{
  if(!repeat)await capture(ref,intent);
  const before=await run(async(index,nearEdge)=>{const p=window.__spatialExact,read=await p.read(),point=p.point(index,nearEdge),nodes=p.view().model.nodes.map(n=>({id:n.id,x:n.x,y:n.y})),groups=p.view().model.collections.map(g=>({id:g.id,nodeIds:g.nodeIds,bounds:p.spatialCollectionBounds(g,nodes)}));return {point,revision:read.revision,ids:p.nodeIds(read.payload),coords:p.coords(read.payload),groups:groups.map(g=>g.id),groupRows:groups,live:nodes,pathOrder:p.viewMode==='PATH'?p.d.workingPathProjection().map(n=>n.representationId):null,camera:{...p.view().model.camera}};},index,nearEdge);
  if(context){
   await run(()=>{const p=window.__spatialExact;p.actualContextPoint=null;p.view().svg.addEventListener('contextmenu',e=>{if(e.isTrusted){const local=p.view().point(e);p.actualContextPoint={clientX:e.clientX,clientY:e.clientY,world:p.view().model.world(local.x,local.y)};}},{capture:true,once:true});});
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:before.point.x,y:before.point.y});
   await call('Input.dispatchMouseEvent',{type:'mousePressed',x:before.point.x,y:before.point.y,button:'right',buttons:2,clickCount:1});
   await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:before.point.x,y:before.point.y,button:'right',buttons:0,clickCount:1});
   await sleep(120);
   const actualPoint=await run(()=>window.__spatialExact.actualContextPoint);check('trusted-context-coordinate',!!actualPoint,actualPoint);before.point.world=actualPoint.world;
   const search=await run(()=>{const b=document.querySelector('#foundationMenu [data-menu-search],#foundationMenu input[type="search"],#foundationMenu input');if(!b)return null;const r=b.getBoundingClientRect();return r.width&&r.height?{x:r.left+r.width/2,y:r.top+r.height/2}:null;});check('context-search-reachable',!!search,{surface,before});await click(search);await call('Input.insertText',{text:surface+'.pasteSelection'});await sleep(120);
   const menu=await run(surface=>{const b=document.querySelector('#foundationMenu [data-foundation-command="'+surface+'.pasteSelection"]');if(!b||b.disabled)return null;const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return r.width&&r.height&&document.elementFromPoint(x,y)?.closest('[data-foundation-command]')===b?{x,y}:null;},surface);check('context-paste-visible-hit-target',!!menu,await run(()=>({menu:document.querySelector('#foundationMenu')?.innerText,status:document.querySelector('#foundationStatus')?.textContent})));await click(menu);
  }else{
   await click(before.point);const target=await run(()=>({refs:window.__spatialExact.view().model.selectionKernel.selectedRefs(),focused:window.__spatialExact.view().host.contains(document.activeElement)}));check('actual-background-click',!target.refs.length&&target.focused,target);await chord('v');
  }
  const result=await run(async(before,ref,intent)=>{
   const p=window.__spatialExact,eq=(a,b)=>Math.abs(a-b)<1.1;let read;
   for(let i=0;i<220;i++){try{read=await p.read();if(read.ok&&read.revision>before.revision&&!p.session.busy&&!p.session.capture?.pending)break;}catch(e){if(e?.message!=='WORKING_STATE_READ_STALE')throw e;}await new Promise(r=>setTimeout(r,35));}
   const v=p.view(),ids=p.nodeIds(read.payload),coords=p.coords(read.payload),groups=p.groups(read.payload),fresh=ids.filter(id=>!before.ids.includes(id)),freshGroups=groups.filter(g=>!before.groups.includes(g.id)),selected=v.model.selectionKernel.selectedRefs(),resultId=intent==='cut'?ref.id:ref.kind==='collection'?freshGroups[0]?.id:fresh[0];
   let anchor,group=null,relative=true;
   if(ref.kind==='collection'){group=groups.find(g=>g.id===resultId);if(group){const members=Object.entries(coords).map(([id,point])=>({id,...point}));anchor=p.spatialCollectionBounds(group,members);const old=before.groupRows.find(g=>g.id===ref.id);relative=!!old&&old.nodeIds.length===group.nodeIds.length&&old.nodeIds.every((id,i)=>{const a=before.coords[id],b=coords[group.nodeIds[i]];return a&&b&&eq(a.x-old.bounds.x,b.x-anchor.x)&&eq(a.y-old.bounds.y,b.y-anchor.y);});}}
   else anchor=coords[resultId];
   const unchanged=before.ids.every(id=>ids.includes(id))&&before.ids.filter(id=>intent!=='cut'||id!==ref.id&&!before.groupRows.find(g=>g.id===ref.id)?.nodeIds.includes(id)).every(id=>!before.coords[id]||coords[id]&&eq(coords[id].x,before.coords[id].x)&&eq(coords[id].y,before.coords[id].y));
   const pathOrder=p.viewMode==='PATH'?p.d.workingPathProjection().map(n=>n.representationId):null,orderPreserved=!before.pathOrder||intent!=='cut'||JSON.stringify(pathOrder)===JSON.stringify(before.pathOrder);
   return {pathOrder,orderPreserved,ok:orderPreserved&&!!read.ok&&read.revision>before.revision&&!p.session.busy&&!p.session.capture?.pending&&!!anchor&&eq(anchor.x,before.point.world.x)&&eq(anchor.y,before.point.world.y)&&relative&&unchanged,revision:read.revision,anchor,expected:before.point.world,resultId,fresh,freshGroups:freshGroups.map(g=>g.id),selected,camera:{...v.model.camera},priorCamera:before.camera,moveSettled:p.session.capture?.moveSettled===true,storageState:p.d.storageState,feedback:p.feedback,status:document.querySelector('#foundationStatus')?.textContent,busy:p.session.busy,pending:!!p.session.capture?.pending,quiet:!p.feedback.some(s=>/Selection ready to move|Selection copied|تم تحديد العناصر للنقل|تم نسخ التحديد/.test(s)),group:group?{id:group.id,members:group.nodeIds}:null};
  },before,ref,repeat?'copy':intent);
  check('exact-provider-placement',result.ok&&result.quiet&&result.camera.zoom===result.priorCamera.zoom&&result.selected.some(r=>r.id===result.resultId),{ref,intent,repeat,context,result});
  if(!nearEdge&&ref.kind==='node'&&index===0)check('comfortably-visible-node-no-camera-travel',result.camera.x===result.priorCamera.x&&result.camera.y===result.priorCamera.y,result);
  if(intent==='cut'&&!repeat)check('move-once-stable-id',result.moveSettled&&result.fresh.length===0&&result.freshGroups.length===0,result);
  console.log('PASS_EXACT_SPATIAL_PLACEMENT',JSON.stringify({surface,viewMode,ref,intent,repeat,context,nearEdge,...result}));return result;
 };
 const ref={kind:'node',id:setup.source};
 await paste({ref,intent:'copy',index:0});
 await paste({ref,intent:'cut',index:3});
 await paste({ref,intent:'cut',index:5,repeat:true});
 if(surface!=='scenarios'){
   await paste({ref:{kind:'collection',id:'proof-group'},intent:'copy',index:1,context:true});
   await paste({ref:{kind:'collection',id:'proof-empty'},intent:'cut',index:0,nearEdge:true});
 }
 await run(()=>window.__spatialExact.observer.disconnect());
}
