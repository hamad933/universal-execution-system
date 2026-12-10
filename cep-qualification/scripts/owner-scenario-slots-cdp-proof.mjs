// Owner R04-R06 bounded headed Windows proof. Independent provider fixture.
async function seedScenarioSlots(locale,view){
 const {W03ScenarioDomain}=await import('/adapters/scenarios/domain.js'),{RelationDomainAdapter}=await import('/foundation/relations.js'),{DomainWorkingStateClient}=await import('/adapters/persistence/domain-state-client.js');
 const stateId='isolated-phase-slot-'+crypto.randomUUID(),definition={id:stateId,revision:'1',title:'Phase selection and slot proof',roles:[],environment:{capabilities:[]},rules:[],observability:[],completion:[],references:[],phases:[{id:'source',name:'Source',elements:[{id:'a',kind:'event',title:'Event A'},{id:'b',kind:'event',title:'Event B'}]},{id:'empty',name:'Empty',elements:[]},{id:'target',name:'Target',elements:[{id:'c',kind:'event',title:'Event C'}]}]};
 const persistence=new DomainWorkingStateClient('scenarios'),d=new W03ScenarioDomain({definition,persistence});d.workingStateId=stateId;d.relationAdapter=new RelationDomainAdapter({owner:d.owner,nodes:definition.phases.flatMap(p=>p.elements.map(e=>({id:e.id,label:e.title}))),relations:[{id:'bc',source:'b',target:'c',type:'connects',direction:'directed'}]});
 await persistence.read(stateId);const saved=await d.saveDraft(stateId);if(!saved.persisted||!saved.readback)throw Error('SCENARIO_SLOT_SEED');
 return {stateId,locale,view};
}
async function openView(seed){
 const f=window.CEPFoundation;f.preferences.setMany({locale:seed.locale,chromeDirection:seed.locale==='ar'?'rtl':'ltr'},f.workspace.scope||'global');f.workspace.applyPreferences();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const tab=document.querySelector('[data-view="'+seed.view+'"]');if(!tab)throw Error('SCENARIO_VIEW_NOT_RENDERED');
 tab.click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const d=f.m0Composition.domain;globalThis.__slotProof={seed,version:d.version,definition:JSON.stringify(d.definition)};
}
async function targetPoint(selector,part='center'){
 const elements=[...document.querySelectorAll(selector)],diagnostics=[];
 for(const el of elements){
  const r=el.getBoundingClientRect();if(!r.width||!r.height)continue;
  const xs=part==='right'?[.95,.8,.65]:part==='left'?[.05,.2,.35]:[.5,.25,.75,.1,.9];
  const ys=part==='bottom'?[.95,.8,.65]:part==='top'?[.05,.2,.35]:[.5,.25,.75,.1,.9];
  for(const fy of ys)for(const fx of xs){const x=r.left+r.width*fx,y=r.top+r.height*fy,hit=document.elementFromPoint(x,y);if(el.contains(hit))return {x,y};diagnostics.push({x,y,hit:hit?.outerHTML.slice(0,150)});}
 }
 throw Error('SLOT_POINT_NOT_REACHABLE:'+JSON.stringify({selector,part,rects:elements.map(x=>x.getBoundingClientRect().toJSON()),diagnostics}));
}
async function phaseTruth(){
 const f=window.CEPFoundation,d=f.m0Composition.domain,v=f.spatialTools.view(),before=globalThis.__slotProof;
 const sel=d.selectionContext(),refs=f.spatialTools.semanticRefs(),actions=f.spatialTools.actions(),bar=v.host.querySelector('[data-spatial-selection-tools]');
 if(sel?.kind!=='phase'||sel.id!=='source'||refs.length!==1||refs[0].kind!=='phase'||refs[0].id!=='source'||bar?.dataset.semanticSelectionKind!=='phase'||actions.some(id=>['spatial.selection.appearance','spatial.selection.connect','scenarios.openTerminal','scenarios.prepareNodeRun','scenarios.editNode'].includes(id))||f.registry.availability('spatial.selection.appearance').enabled||!f.registry.availability('scenarios.renamePhase').enabled||d.version!==before.version||JSON.stringify(d.definition)!==before.definition)throw Error('PHASE_SELECTION_TRUTH:'+JSON.stringify({sel,refs,actions,bar:bar?.outerHTML.slice(0,500),version:d.version,before:before.version}));
 return {view:before.seed.view,locale:before.seed.locale,phase:sel.id,actions,unchanged:true};
}
async function currentSlots(expected){
 const d=window.CEPFoundation.m0Composition.domain,actual=d.definition.phases.map(p=>[p.id,p.elements.map(e=>e.id)]);
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('SCENARIO_SLOT_PLACEMENT:'+JSON.stringify({actual,expected}));
 const saved=await d.saveDraft(d.workingStateId);const read=await d.persistence.read(d.workingStateId,null,'COMMITTED',true);if(!saved.persisted||!read.ok||JSON.stringify(read.payload.definition.phases.map(p=>[p.id,p.elements.map(e=>e.id)]))!==JSON.stringify(expected)||!read.payload.relationWorking.records.some(e=>e.id==='bc'))throw Error('SCENARIO_SLOT_PROVIDER_READBACK');
 return {actual,revision:read.revision};
}
async function previewTruth(phase,index){
 const board=document.querySelector('.w03-board'),key=JSON.parse(board.dataset.semanticDropTarget||'null'),el=document.querySelector('.shared-drop-indicator'),r=el?.getBoundingClientRect();
 if(!key||key[0]!==phase||key[1]!==index||!r?.width||!r.height||!board.dataset.semanticDrag)throw Error('SCENARIO_SLOT_PREVIEW:'+JSON.stringify({key,phase,index,indicator:el?.outerHTML,reason:board.dataset.semanticDropReason}));
 return {key,rect:r.toJSON(),orientation:el.dataset.dropOrientation};
}
export async function runScenarioSlots({run,navigate,click,call,escape}){
 for(const locale of ['en','ar'])for(const view of ['timeline','flow','canvas','topology']){
  const seed=await run(seedScenarioSlots,locale,view);await navigate('scenarios',seed.stateId);await run(openView,seed);
  await click(await run(targetPoint,view==='topology'?'[data-node="phase:source"]':'[data-phase-name="source"]'));
  console.log('PASS_SCENARIO_PHASE_SEMANTICS',JSON.stringify(await run(phaseTruth)));
  if(view==='topology')continue;
  const drag=async(from,to,phase,index,cancel=false)=>{
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',...from});await call('Input.dispatchMouseEvent',{type:'mousePressed',...from,button:'left',buttons:1,clickCount:1});for(let i=1;i<=10;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:from.x+(to.x-from.x)*i/10,y:from.y+(to.y-from.y)*i/10,button:'left',buttons:1});
   console.log('PASS_SCENARIO_SLOT_PREVIEW',JSON.stringify(await run(previewTruth,phase,index)));if(cancel)await escape();await call('Input.dispatchMouseEvent',{type:'mouseReleased',...to,button:'left',buttons:0,clickCount:1});await new Promise(r=>setTimeout(r,150));
  };
  const before=[['source',['a','b']],['empty',[]],['target',['c']]];
  await drag(await run(targetPoint,'[data-node="a"]'),await run(targetPoint,'[data-phase-slots="empty"]'),'empty',0,true);
  await run(currentSlots,before);
  await drag(await run(targetPoint,'[data-node="a"]'),await run(targetPoint,'[data-phase-slots="empty"]'),'empty',0);
  console.log('PASS_SCENARIO_FIRST_CHILD',JSON.stringify(await run(currentSlots,[['source',['b']],['empty',['a']],['target',['c']]])));
  const part=view==='canvas'?'bottom':locale==='ar'?'left':'right';
  await drag(await run(targetPoint,'[data-node="b"]'),await run(targetPoint,'[data-node="c"]',part),'target',1);
  console.log('PASS_SCENARIO_SLOT_ORDER',JSON.stringify(await run(currentSlots,[['source',[]],['empty',['a']],['target',['c','b']]])));
 }
}
