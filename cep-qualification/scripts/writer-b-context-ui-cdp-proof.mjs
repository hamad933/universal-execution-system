// Exercise the real mounted Learn ContextInspectorHost and the Library donor.
export async function runWriterBContextUI({run,call,navigate,click,seedStructuredPair,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI}){
 const pause=ms=>new Promise(r=>setTimeout(r,ms)),assert=(n,ok,d)=>{if(!ok)throw Error(n+':'+JSON.stringify(d));};
 const seed=await run(seedStructuredPair);
 await navigate('learn',seed.learn);
 const fixture=await run(async()=>{
   const f=window.CEPFoundation,a=f.structured,uid=()=>crypto.randomUUID(),long='Exact & literal <identifier> — '+('long authored words العربية '.repeat(70)),blocks=Array.from({length:35},(_,i)=>({id:uid(),type:'paragraph',html:'Item '+i+' &amp; literal<br>Next line '+i}));
   blocks.at(-1).html='<strong>'+long.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</strong><br>Tail';
   a.transact('Isolated full-context fixture',d=>{d.blocks=blocks;});f.api.renderSurface('main');const saved=await a.commit();if(!saved.persisted)throw Error('CONTEXT_FIXTURE_SAVE');
   return {ids:blocks.map(b=>b.id),lastText:long+'\nTail',revision:saved.committedRevision};
 });
 for(const [locale,width,scale] of [['en',1440,1],['ar',900,1.25]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});
  await pause(400);
  const result=await run(async(fixture,locale,scale)=>{
    const f=window.CEPFoundation,a=f.structured,assembly=f.wave3Assembly,h=assembly.contextInspector,checks=[],frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))),check=(n,v,d)=>{if(!v)throw Error(n+':'+JSON.stringify(d));checks.push(n)};
    f.preferences.setMany({locale,chromeDirection:locale==='ar'?'rtl':'ltr',scale},'global');f.workspace.applyPreferences();f.api.setMode('edit');await frame();f.api.setPaneState?.('right','open');await new Promise(r=>setTimeout(r,300));a.selectBlocks(fixture.ids);assembly.refreshContext();await frame();
    const root=assembly.contextContainer;
    check('responsive-pane-open',f.api.effectivePaneState('right')==='open'&&root.getBoundingClientRect().width>0,{effective:f.api.effectivePaneState('right'),body:document.body.dataset.right,hidden:root.hidden,rect:root.getBoundingClientRect().toJSON()});
    check('actual-host',root?.isConnected&&assembly.contextPresentationMode==='foundation-host'&&h.snapshot().activeProviderId==='learn-structured-context',{mode:assembly.contextPresentationMode,state:h.snapshot()});
    const selection=root.querySelector('[data-context-lens="selection"]');selection.click();await frame();
    const fields=[...root.querySelectorAll('[data-context-field]')],last=root.querySelector('[data-context-field="block-35"] details');
    check('all-selected-fields',fields.length===70&&!!last,{count:fields.length,state:h.snapshot()});
    last.querySelector('summary').click();await frame();
    check('exact-full-content',last.open&&last.querySelector('pre').textContent===fixture.lastText,{tail:last.querySelector('pre')?.textContent.slice(-100)});
    const observed=await f.persistence.client.readDocument(a.identity().id);
    check('actual-learn-provider',observed.ok&&observed.document.blocks.length===35&&observed.revisionId===fixture.revision,{revision:observed.revisionId,count:observed.document.blocks.length});
    const {defineContextDescriptorProvider}=await import('/foundation/global/context-descriptor-contract.js');
    const providerId='writer-b-context-proof',cmd='writer-b.context.test',fieldsFor=Array.from({length:45},(_,i)=>({id:'field-'+i,label:'Field '+i,value:i===44?fixture.lastText:'value '+i})),calls=[];
    if(!f.commandBus.commands.has(cmd))f.commandBus.register(cmd,'WriterBContextFixture','Execute final test',p=>{window.__writerBContextCalls=(window.__writerBContextCalls||[]).concat(p.index);return {ok:true}},()=>true);
    let generation=0;
    const make=()=>({id:'writer-b-proof-descriptor',providerId,family:'structured',domainOwner:'IsolatedContextFixture',subject:'Context reachability '+generation,lenses:Array.from({length:10},(_,i)=>({id:'lens-'+i,label:'Lens '+(i+1),tabs:Array.from({length:10},(_,j)=>({id:'tab-'+j,label:'Tab '+(j+1),fields:fieldsFor,actions:j===9?[{id:cmd,label:'Execute final test',enabled:true,payload:{index:99}}]:[]}))}))});
    if(h.providerIds().includes(providerId))h.unregisterProvider(providerId);
    h.registerProvider(defineContextDescriptorProvider({id:providerId,family:'structured',owner:'IsolatedContextFixture',describe:make}));h.open(providerId,{},{});assembly.renderContext();await frame();
    const lastLens=root.querySelector('[data-context-lens="lens-9"]');lastLens.scrollIntoView({block:'nearest'});lastLens.click();await frame();
    const lastTab=root.querySelector('[data-context-tab="tab-9"]');lastTab.scrollIntoView({block:'nearest'});lastTab.click();await frame();
    const details=root.querySelector('[data-context-field="field-44"] details');details.querySelector('summary').scrollIntoView({block:'center'});details.querySelector('summary').click();await frame();
    check('mixed-tabs-last-content',root.querySelectorAll('[data-context-tab]').length===10&&root.querySelectorAll('[data-context-field]').length===45&&details.open&&details.querySelector('pre').textContent===fixture.lastText,{state:h.snapshot()});
    generation++;assembly.renderContext();await frame();
    check('expanded-content-retained',root.querySelector('[data-context-field="field-44"] details').open,{state:h.snapshot()});
    const input=root.querySelector('[data-context-action-search]');input.value='Execute final';input.dispatchEvent(new Event('input',{bubbles:true}));await frame();
    const action=root.querySelector('[data-context-command="'+cmd+'"]');action.scrollIntoView({block:'center'});await frame();const r=action.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    check('last-command-hit-target',r.width>10&&r.height>=30&&hit&&(hit===action||action.contains(hit)),{rect:[r.x,r.y,r.width,r.height],hit:hit?.outerHTML.slice(0,250),state:h.snapshot(),query:input.value,chain:(()=>{let n=action,out=[];while(n){const c=getComputedStyle(n);out.push({tag:n.tagName,id:n.id,cls:n.className,hidden:n.hidden,inert:n.inert,open:n.open,display:c.display,visibility:c.visibility,rect:n.getBoundingClientRect().toJSON()});n=n.parentElement;}return out})()});
    action.click();await frame();check('last-command-execution',(window.__writerBContextCalls||[]).at(-1)===99,window.__writerBContextCalls);
    h.unregisterProvider(providerId);assembly.refreshContext();return {locale,width:innerWidth,scale,checks,selectedCount:fields.length};
  },fixture,locale,scale);
  console.log('PASS_WRITER_B_CONTEXT_UI',JSON.stringify(result));
 }
 const library=await run(async(learnId)=>{
  const client=window.CEPFoundation.persistence.client,id=crypto.randomUUID(),blockId=id+'-paragraph',sources=Array.from({length:16},(_,i)=>({title:'Reader source '+(i+1),kind:'source',identity:{domain:'learn',objectId:learnId}})),doc={id:'writer-b-reader-sources-'+id,revision:'r1',title:'Reader reference reachability',blocks:[{id:blockId,type:'paragraph',html:'Reference-bearing authored text'}],sources};
  const r=await client.bootstrap(doc,{domainKind:'library',surface:'library',sourceKind:'library'});if(!r.ok)throw Error('LIBRARY_CONTEXT_FIXTURE:'+r.code);
  return {id:doc.id,blockId,sourceCount:sources.length};
 },seed.learn);
 await navigate('library',library.id);
 const libraryProof=await run(async(library)=>{
  const f=window.CEPFoundation,a=f.structured,host=window.CEPBlueprint,frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  f.preferences.setMany({locale:'en',chromeDirection:'ltr',scale:1},'global');f.workspace.applyPreferences();f.api.setMode('read');f.api.setPaneState('right','open');await frame();
  host.state.surface.contextLens='sources';host.renderInspector();await frame();
  const cards=[...document.querySelectorAll('#inspectorContent [data-related-kind="source"]')];
  if(cards.length!==library.sourceCount||cards.at(-1).disabled)throw Error('LIBRARY_SOURCE_CARD_LIMIT:'+JSON.stringify({count:cards.length}));
  const provider=f.wave3Assembly.contextInspector.inspect('library-structured-context',{}),lens=provider.descriptor?.lenses?.find(l=>l.id==='sources');
  if(!provider.ok||!lens||lens.tabs.flatMap(t=>t.fields).filter(x=>x.action?.domain==='learn').length!==library.sourceCount)throw Error('LIBRARY_PROVIDER_SOURCE_LIMIT:'+JSON.stringify({provider:provider.code,fields:lens?.tabs.flatMap(t=>t.fields).length}));
  if(!host.openReaderBlockMenu(library.blockId,document.querySelector('[data-block-id="'+CSS.escape(library.blockId)+'"]')))throw Error('READER_MENU_NOT_OPENED');
  const menu=document.querySelector('#blockMenu'),sourceButtons=[...menu.querySelectorAll('[data-reader-reference]')],last=sourceButtons.at(-1);menu.querySelector('details').open=true;last.scrollIntoView({block:'nearest'});await frame();
  if(sourceButtons.length!==library.sourceCount||last.dataset.readerReference!==String(library.sourceCount-1)||last.getBoundingClientRect().height<=0)throw Error('READER_SOURCE_LIMIT:'+JSON.stringify({count:sourceButtons.length,rect:last?.getBoundingClientRect().toJSON()}));
  const actual=await f.persistence.client.readDocument(library.id);
  if(!actual.ok||actual.document.sources.length!==library.sourceCount)throw Error('LIBRARY_SOURCE_PROVIDER_READBACK');
  host.closeBlockMenu();return {sourceCards:cards.length,readerChoices:sourceButtons.length,providerFields:lens.tabs.flatMap(t=>t.fields).length};
 },library);
 console.log('PASS_WRITER_B_LIBRARY_CONTEXT',JSON.stringify(libraryProof));
 const scenario=await run(seedOwnerScenarioUI),lab=await run(seedOwnerStructuralRemovalUI,'labs'),enterprise=await run(seedOwnerStructuralRemovalUI,'enterprise');
 const routes=await run(async(scenario,lab,enterprise)=>{
  const {resolveRelatedContext}=await import('/adapters/related-context-navigation.js'),client=window.CEPFoundation.persistence.client,rows=[];
  for(const [surface,stateId,objectId] of [['scenarios',scenario.stateId,'phase:p'],['scenarios',scenario.stateId,'b'],['labs',lab.stateId,'b'],['enterprise',enterprise.stateId,'b']]){
   const r=await resolveRelatedContext({identity:{domain:surface,stateId,objectId}},'source',client);
   if(!r.ok)throw Error('CONTEXT_ROUTE_RESOLVE:'+JSON.stringify(r));
   const u=new URL(r.url),key={scenarios:'scenarioStateId',labs:'labStateId',enterprise:'enterpriseStateId'}[surface];
   if(u.searchParams.get(key)!==stateId||u.searchParams.get('contextObjectId')!==objectId)throw Error('CONTEXT_ROUTE_IDENTITY:'+r.url);
   rows.push({surface,stateId,objectId,url:r.url});
  }
  const missing=await resolveRelatedContext({identity:{domain:'scenarios',stateId:scenario.stateId,objectId:'absent-'+crypto.randomUUID()}},'source',client);if(missing.ok)throw Error('CONTEXT_MISSING_TARGET_ADMITTED');
  return rows;
 },scenario,lab,enterprise);
 for(const route of routes){
  // Use the product departure owner before browser navigation: a direct CDP
  // navigation immediately after provider readback can open beforeunload while
  // the working-state owner is still reconciling. Never dismiss a dirty prompt.
  const departure=await run(async()=>{const a=window.CEPFoundation.api,before=a.departureReady(),receipt=await a.resolveUnsavedDeparture(()=>({ok:true,admitted:true}));return {before,after:a.departureReady(),admitted:receipt?.admitted===true,code:receipt?.code||receipt?.status||null};});
  assert('CONTEXT_DEPARTURE_PRESERVED',departure?.after&&departure.admitted,{route,departure});
  await call('Page.navigate',{url:route.url},20000);let last=null;
  for(let i=0;i<140;i++){
   try{last=await run(()=>{const f=window.CEPFoundation,d=f?.m0Composition?.domain;return {ready:document.body?.dataset.cepHydrated==='true',consumer:f?.consumer,stateId:d?.workingStateId,selection:d?.selection,spatial:f?.spatialTools?.view()?.model?.selectionKernel?.selectedRefs?.()};});if(last?.ready&&last.consumer===route.surface&&last.stateId===route.stateId)break;}catch(e){if(!String(e.message).includes('context'))throw e;}await pause(200);
  }
  assert('CONTEXT_REAL_ARRIVAL',last?.ready&&last.consumer===route.surface&&last.stateId===route.stateId&&(last.spatial||[]).some(x=>x.id===route.objectId)||last?.ready&&last.consumer===route.surface&&last.stateId===route.stateId&&last.selection?.id===(route.objectId.startsWith('phase:')?route.objectId.slice(6):route.objectId),{route,last});
  console.log('PASS_WRITER_B_CONTEXT_ROUTE',JSON.stringify({route,last}));
  if(route.surface==='scenarios'&&route.objectId==='b'){
   const proof=await run(async()=>{
    const f=window.CEPFoundation,d=f.m0Composition.domain,a=f.api;await f.registry.execute('scenarios.inspectNode',{route:'writer-b-long-field-proof'});a.setPaneState('right','open');
    const form=document.querySelector('[data-scenario-edit="element"]');if(!form||form.dataset.selectedId!=='b')throw Error('LONG_FIELD_OWNER_NOT_MOUNTED');
    const title=form.elements.namedItem('title'),detail=form.elements.namedItem('detail'),name='Title '+('x'.repeat(4100)),body='Detail '+('y'.repeat(10020));
    if(title.maxLength!==-1||detail.maxLength!==-1)throw Error('ARTIFICIAL_FIELD_LIMIT_REMAINS');
    title.value=name;detail.value=body;form.requestSubmit();
    let read;for(let i=0;i<200;i++){read=await d.persistence.read(d.workingStateId,null,'COMMITTED',true);const e=read.payload?.definition?.phases?.flatMap(p=>p.elements).find(e=>e.id==='b');if(read.ok&&e?.title===name&&e?.detail===body&&d.definition.phases.flatMap(p=>p.elements).find(e=>e.id==='b')?.detail===body)return {titleLength:name.length,detailLength:body.length,revision:read.revision,exact:true};await new Promise(r=>setTimeout(r,30));}
    throw Error('LONG_FIELD_PROVIDER_READBACK:'+JSON.stringify({revision:read?.revision,storage:d.storageState}));
   });
   console.log('PASS_WRITER_B_SCENARIO_LONG_FIELDS',JSON.stringify(proof));
  }
 }
}
