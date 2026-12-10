import {runR03Preferences} from './ues-r03-preferences.mjs';
import {runSpatialHistoryDurability} from './owner-spatial-history-durability-cdp-proof.mjs';
import {runSpatialAckRecovery} from './owner-spatial-ack-cdp-proof.mjs';
import {runWriterBContextUI} from './writer-b-context-ui-cdp-proof.mjs';
import {formulaModelOracle,runFormulaPlacementUI} from './owner-formula-placement-cdp-proof.mjs';
import {runPlacement} from './owner-placement-cdp-proof.mjs';
import {runSemanticCamera,runCutCamera,runCutBoundaryFallback} from './owner-semantic-camera-cdp-proof.mjs';
import {runLabValidation} from './owner-lab-validation-cdp-proof.mjs';
import {runScenarioSlots} from './owner-scenario-slots-cdp-proof.mjs';
import {seedOwnerSpatialUI,seedOwnerScenarioUI} from './owner-spatial-ui-cdp-proof.mjs';
import {seedOwnerStructuralRemovalUI} from './owner-structural-removal-ui-cdp-proof.mjs';
import {noteGutterOpen} from './owner-notes-gutter-cdp-proof.mjs';
import {runResidualCamera} from './owner-residual-camera-cdp-proof.mjs';
import {runResidualRelations,runResidualConnections} from './owner-residual-relation-cdp-proof.mjs';
import {runRelationshipParity} from './owner-relationship-parity-cdp-proof.mjs';

import {runR03DirtyNotes} from './ues-r03-dirty-notes.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const assert=(name,ok,detail)=>{if(!ok)throw Error(name+':'+JSON.stringify(detail));};
const log=(name,value)=>console.log(name,JSON.stringify(value));

export async function seedStructuredPair(){
 const f=window.CEPFoundation,client=f.notesCatalog.client,{createLocalLearnSource}=await import('/adapters/learn-working-source.js');
 const token=crypto.randomUUID(),id='cep-residual-lib-'+token;
 const fragment={id:token+'-root',type:'toggle',title:'Cross realm exact move',titleHtml:'<strong>Cross realm exact move</strong>',open:true,children:[{id:token+'-child',type:'paragraph',html:'<span style="color:#123456"><mark><code>url(example) onclick=run() &lt;script&gt;literal&lt;/script&gt; javascript:alert(1)</code></mark></span>'}]};
 const anchor={id:token+'-anchor',type:'paragraph',html:'Local destination'};
 const lib=await client.bootstrap({id,revision:'r1',title:'Residual transfer library',blocks:[fragment,anchor]},{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_RESIDUAL_UI'}});
 const learn=await createLocalLearnSource(client,{title:'Residual transfer Learn',intentId:crypto.randomUUID()});
 if(!lib.ok||!learn.persisted||!learn.readback)throw Error('RESIDUAL_SOURCE_SEED');
 return {library:id,learn:learn.documentId,fragment,anchor,token};
}
async function transferSource(seed){
 const f=window.CEPFoundation,a=f.structured,root=document.querySelector('#blockList');
 f.preferences.setMany({autosave:false,recoveryEnabled:false,richPaste:true,clipboardMode:'formatted'},f.workspace.scope||'global');f.workspace.applyPreferences();f.api.setMode('edit');f.api.renderSurface('main');
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 if(a.identity().id!==seed.library||!root.querySelector('[data-structured-block-id="'+seed.fragment.id+'"]'))throw Error('RESIDUAL_LIBRARY_IDENTITY');
 a.selectBlocks([seed.fragment.id]);document.getSelection().removeAllRanges();root.focus({preventScroll:true});
 globalThis.__residualTransfer={a,seed,root};
}
async function transferCutFinished(){
 const {a,seed,root}=globalThis.__residualTransfer;
 const {inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
 for(let i=0;i<160&&a.findBlockRef(seed.fragment.id);i++)await new Promise(r=>setTimeout(r,30));
 const captured=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document),saved=await a.commit();
 if(a.findBlockRef(seed.fragment.id)||!captured.nativeMove||captured.portable.source.documentId!==seed.library||!saved.persisted)throw Error('RESIDUAL_CUT_NOT_DURABLE:'+JSON.stringify({receipt:root.dataset.clipboardReceipt,error:root.dataset.clipboardError,saved,captured}));
 return {token:captured.portable.source.moveToken,source:captured.portable.source,rootId:seed.fragment.id};
}
async function transferTarget(seed,noteId=null){
 const f=window.CEPFoundation,a=noteId?f.noteRuntime.documentAdapter(noteId):f.structured;
 f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');if(f.preferences.isApplicable('richPaste')&&f.preferences.isApplicable('clipboardMode'))f.preferences.setMany({richPaste:true,clipboardMode:'formatted'},f.workspace.scope||'global');f.workspace.applyPreferences();
 if(!noteId)f.api.setMode('edit');
 const anchor=crypto.randomUUID();
 a.transact('Isolated target anchor',doc=>{doc.blocks.push({id:anchor,type:'paragraph',html:'Paste destination'});});
 if(noteId){f.api.syncNoteFromCanonical(noteId);f.api.renderNotes();}else f.api.renderSurface('main');
 const saved=noteId?await f.notesCatalog.save(noteId):await a.commit();
 if(!saved.persisted)throw Error('RESIDUAL_TARGET_SAVE');
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const root=noteId?document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor'):document.querySelector('#blockList');
 const row=root.querySelector('[data-structured-block-id="'+CSS.escape(anchor)+'"]');
 if(!row||!root.isConnected)throw Error('RESIDUAL_TARGET_NOT_MOUNTED');
 row.scrollIntoView({block:'center',inline:'nearest'});a.selectBlocks([anchor]);document.getSelection()?.removeAllRanges();root.focus({preventScroll:true});
 const before=a.snapshot().blocks.map(b=>b.id);delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;
 globalThis.__residualTransfer={a,seed,root,anchor,before,noteId};
 return {targetDocumentId:a.identity().id,before};
}
async function transferFinish(move){
 const {a,seed,root,before,noteId}=globalThis.__residualTransfer,f=window.CEPFoundation,client=f.notesCatalog.client;
 const {stringifyDeepJson}=await import('/foundation/structured/json-text.js'),equal=(x,y)=>stringifyDeepJson(x,{canonical:true})===stringifyDeepJson(y,{canonical:true});
 let added;
 for(let i=0;i<200;i++){added=a.snapshot().blocks.filter(b=>!before.includes(b.id)&&b.type==='toggle');if(added.length)break;if(root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_FAILED')break;await new Promise(r=>setTimeout(r,30));}
 if(added?.length!==1)throw Error('RESIDUAL_CROSS_REALM_PASTE:'+JSON.stringify({move,receipt:root.dataset.clipboardReceipt,error:root.dataset.clipboardError,added,body:document.body.innerText.slice(-300)}));
 const b=added[0],{hasActiveStructuredHTML}=await import('/foundation/structured/sanitization-policy.js');const semantic=html=>{const el=document.createElement('template');el.innerHTML=html;return {html:el.innerHTML,text:el.content.textContent};};const exact=equal(semantic(b.titleHtml),semantic(seed.fragment.titleHtml))&&equal(semantic(b.children[0].html),semantic(seed.fragment.children[0].html))&&!hasActiveStructuredHTML(b.titleHtml)&&!hasActiveStructuredHTML(b.children[0].html);
 if(!exact||(b.id===seed.fragment.id)!==move||(b.children[0].id===seed.fragment.children[0].id)!==move)throw Error('RESIDUAL_CROSS_REALM_IDENTITY:'+JSON.stringify(b));
 const saved=noteId?await f.notesCatalog.save(noteId):await a.commit(),read=await client.readDocument(a.identity().id),source=await client.readDocument(seed.library);
 if(!saved.persisted||!read.ok||!equal(read.document.blocks,a.snapshot().blocks)||source.document.blocks.some(b=>b.id===seed.fragment.id))throw Error('RESIDUAL_CROSS_REALM_PROVIDER');
 return {move,domain:a.domainKind,documentId:a.identity().id,id:b.id,childId:b.children[0].id,providerRevision:read.revisionId,exact:true,sourceOriginalAbsent:true};
}
async function visualMapCapture(){
 const f=window.CEPFoundation,a=f.m0Composition.adapter;
 f.m0Composition.binding.setView('PATH');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 f.spatialTools.view().selectTyped({kind:'collection',id:'owner-ui-group'},{source:'residual-cross-map-copy'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 f.spatialTools.view().svg.focus({preventScroll:true});
 return {map:a.activeMapId};
}
async function visualMapDestination(sourceMap){
 const f=window.CEPFoundation,a=f.m0Composition.adapter,{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js'),session=spatialClipboardSession(a,'visualize');
 const capture=session.capture;if(capture?.data?.intent!=='copy'||capture.fragment.mapId!==sourceMap||capture.fragment.nodes.length!==2)throw Error('RESIDUAL_MAP_CAPTURE');
 const source=a.workingState().savedMaps.find(m=>m.mapId===sourceMap).snapshot;
 const created=await f.registry.execute('visualize.map.create',{title:'Independent residual copy destination',route:'residual-map-copy'});
 if(!created.ok||a.activeMapId===sourceMap)throw Error('RESIDUAL_MAP_CREATE:'+JSON.stringify(created));
 f.m0Composition.binding.setView('CANVAS');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const v=f.spatialTools.view();v.clearSelection();v.svg.focus({preventScroll:true});
 globalThis.__residualMap={a,capture,session,source,sourceMap};
 return {targetMap:a.activeMapId};
}
async function visualMapFinish(repeated){
 const {a,capture,session,source,sourceMap}=globalThis.__residualMap;
 for(let i=0;i<200;i++){if(!session.busy&&!capture.pending&&a.model.nodes.length===2*(repeated+1))break;await new Promise(r=>setTimeout(r,30));}
 const n=a.model.nodes,g=a.model.collections,e=a.relationProjection('CANVAS'),read=await a.persistence.read(a.workingStateId,null,'COMMITTED',true),{sameDomainWorkingSnapshots:equal}=await import('/adapters/persistence/domain-state-client.js');
 const storedSource=read.payload.savedMaps.find(m=>m.mapId===sourceMap).snapshot;
 if(n.length!==2*(repeated+1)||g.length!==repeated+1||e.length!==repeated+1||n.some(x=>['owner-ui-a','owner-ui-b'].includes(x.id))||new Set(n.map(x=>x.id)).size!==n.length||g.some(x=>x.nodeIds.length!==2||!x.nodeIds.every(id=>n.some(node=>node.id===id)))||!read.ok||!equal(storedSource.frame,source.frame))throw Error('RESIDUAL_MAP_COPY:'+JSON.stringify({nodes:n.map(n=>n.id),groups:g,edges:e,sourceEqual:equal(storedSource.frame,source.frame),body:document.body.innerText.slice(-300)}));
 const before=a.workingState(),denied=a.transferTypedSelection({fragment:capture.fragment,intent:'cut'}),tampered=a.transferTypedSelection({fragment:structuredClone(capture.fragment),intent:'copy'});
 if(denied.ok||tampered.ok||!equal(before,a.workingState()))throw Error('RESIDUAL_MAP_GUARD');
 window.CEPFoundation.spatialTools.view().svg.focus({preventScroll:true});
 return {repeated:repeated+1,nodes:n.length,groups:g.length,edges:e.length,providerRevision:read.revision,sourceUnchanged:true,crossMapCutDenied:denied.code,unissuedCopyDenied:tampered.code};
}
export async function runResidualUI({run,call,target,caseName}){
 const navigate=async(surface,id)=>{
  const url=new URL(target);url.searchParams.set('surface',surface);url.searchParams.delete('sourceDocumentId');
  const key={library:'sourceDocumentId',learn:'sourceDocumentId',visualize:'visualizeStateId',labs:'labStateId',enterprise:'enterpriseStateId',scenarios:'scenarioStateId',shell:'utility'}[surface];if(id)url.searchParams.set(key,id);
  const ackNavigation=caseName==='spatial-ack-recovery';
  let priorOrigin=null;
  if(ackNavigation){
   priorOrigin=await run(()=>performance.timeOrigin);
   console.log('ACK_REALM_NAVIGATION_BEGIN',JSON.stringify({surface,id,priorOrigin}));
   // Return the CDP evaluation reply before the old realm is torn down.
   await call('Runtime.evaluate',{expression:'setTimeout(()=>location.assign('+JSON.stringify(url.href)+'),50);true',returnByValue:true,userGesture:true},10000);
  }else await call('Page.navigate',{url:url.href},20000);
  let last=null;
  for(let i=0;i<180;i++){
   try{last=await run(surface=>{const f=window.CEPFoundation;if(!f)return null;return {consumer:f.consumer,identity:['library','learn'].includes(surface)?f.structured?.identity()?.id:surface==='shell'?document.body.dataset.utility:(f.m0Composition?.adapter||f.m0Composition?.domain)?.workingStateId,ready:['library','learn'].includes(surface)?!!document.querySelector('#blockList[data-unified-editor]')&&document.body.dataset.cepSourceState==='ready':surface==='shell'?!!document.querySelector('#notesManager [data-notes-action=new]'):!!f.spatialTools?.view()?.host?.isConnected};},surface);if(last?.consumer===surface&&last.identity===id&&last.ready)break;}catch(e){if(!String(e.message).includes('context'))throw e;}
   await sleep(200);
  }
  assert('RESIDUAL_MOUNT',last?.consumer===surface&&last.identity===id&&last.ready,{surface,id,last});
  if(ackNavigation){
   const actual=await run(()=>({href:location.href,timeOrigin:performance.timeOrigin}));
   assert('ACK_REAL_BROWSER_REALM_CHANGE',actual.href===url.href&&actual.timeOrigin!==priorOrigin,{surface,id,actual,priorOrigin});
   console.log('PASS_ACK_REAL_BROWSER_REALM_CHANGE',JSON.stringify({surface,id,actual}));
  }
  await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
 };
 const chord=async key=>{const vk=key.toUpperCase().charCodeAt(0),code='Key'+key.toUpperCase();await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});};
 const click=async p=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y});await call('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',buttons:0,clickCount:1});await sleep(100);};
 const escape=async()=>{await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});};
 const drag=async(g,cancel=false)=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.from});await call('Input.dispatchMouseEvent',{type:'mousePressed',...g.from,button:'left',buttons:1,clickCount:1});for(let i=1;i<=6;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:g.from.x+(g.to.x-g.from.x)*i/6,y:g.from.y+(g.to.y-g.from.y)*i/6,button:'left',buttons:1});if(cancel)await escape();await call('Input.dispatchMouseEvent',{type:'mouseReleased',...g.to,button:'left',buttons:0,clickCount:1});await sleep(150);};
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 if(caseName==='dirty-notes-ui')return runR03DirtyNotes({run,navigate});
 if(caseName==='preferences-ui')return runR03Preferences({run,call,navigate,seedStructuredPair});
 if(caseName==='inert-hosts'){
 const seed=await run(seedStructuredPair);await navigate('library',seed.library);await run(transferSource,seed);await chord('x');log('PASS_INERT_LIBRARY_CUT',await run(transferCutFinished));await navigate('learn',seed.learn);await run(transferTarget,seed);await chord('v');log('PASS_INERT_LEARN_MOVE',await run(transferFinish,true));await run(transferTarget,seed);await chord('v');log('PASS_INERT_LEARN_REPEAT',await run(transferFinish,false));await navigate('library',seed.library);await run(transferTarget,seed);await chord('v');log('PASS_INERT_LIBRARY_REPEAT',await run(transferFinish,false));const sticky=await run(noteGutterOpen,'sticky');await run(transferTarget,seed,sticky.id);await chord('v');log('PASS_INERT_STICKY',await run(transferFinish,false));await navigate('shell','notes');for(const kind of ['manager','quick']){const note=await run(noteGutterOpen,kind);await run(transferTarget,seed,note.id);await chord('v');log('PASS_INERT_NOTE_HOST',await run(transferFinish,false));}return;}
 if(caseName==='spatial-history-durability')return runSpatialHistoryDurability({run,navigate});
 if(caseName==='spatial-ack-recovery')return runSpatialAckRecovery({run,navigate,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI,surfaceFilter:process.env.CEP_OWNER_ACK_SURFACE||'all'});
 if(caseName==='writer-b-context')return runWriterBContextUI({run,call,navigate,click,seedStructuredPair,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI});
 if(['cell-placement','cell-placement-remaining','cell-placement-quick'].includes(caseName))return runPlacement({run,call,navigate,chord,escape,seedStructuredPair,noteGutterOpen,remainingOnly:caseName==='cell-placement-remaining',quickOnly:caseName==='cell-placement-quick'});
 if(caseName==='scenario-slots')return runScenarioSlots({run,navigate,click,call,escape});
 if(caseName==='formula-ui')return runFormulaPlacementUI({run,call,navigate,chord,click,seedStructuredPair});
 if(caseName==='formula-model'){console.log('PASS_FORMULA_MODEL',JSON.stringify(await run(formulaModelOracle)));return;}
 if(caseName==='lab-validation')return runLabValidation({run,navigate,click,call});
 if(caseName==='transfer'||caseName==='html-transfer'){
  const seed=await run(seedStructuredPair);await navigate('library',seed.library);await run(transferSource,seed);
  if(caseName==='html-transfer')await run(()=>{const supports=ClipboardItem.supports.bind(ClipboardItem);ClipboardItem.supports=type=>type==='web application/x-cep-structured+json'?false:supports(type);});
  await chord('x');log('PASS_RESIDUAL_CROSS_REALM_CUT',await run(transferCutFinished));
  if(caseName==='html-transfer')log('PASS_RESIDUAL_HTML_ONLY_WITNESS',await run(async()=>{const items=await navigator.clipboard.read(),item=items.find(x=>x.types.includes('text/html'));if(!item||item.types.includes('web application/x-cep-structured+json'))throw Error('HTML_FALLBACK_NOT_EXERCISED');const html=await(await item.getType('text/html')).text(),{readBoundClipboardWire}=await import('/foundation/global/clipboard-custody.js'),mime='application/x-cep-structured+json';if(!readBoundClipboardWire(html,document,mime))throw Error('HTML_CUSTODY_MISSING');let rejected=false;try{readBoundClipboardWire(html.replace(/data-cep-clipboard-custody="[^"]+"/,'data-cep-clipboard-custody="foreign"'),document,mime);}catch(e){rejected=e.message==='STRUCTURED_CLIPBOARD_CUSTODY_CHANGED';}if(!rejected)throw Error('HTML_FOREIGN_MARKER_ADMITTED');return {types:item.types,foreignMarkerRejected:true};}));
  await navigate('learn',seed.learn);await run(transferTarget,seed);await chord('v');log('PASS_RESIDUAL_CROSS_REALM_FIRST_MOVE',await run(transferFinish,true));
  await navigate('library',seed.library);await run(transferTarget,seed);await chord('v');log('PASS_RESIDUAL_CROSS_REALM_REPEAT_SOURCE',await run(transferFinish,false));
  const note=await run(noteGutterOpen,'sticky');await run(transferTarget,seed,note.id);await chord('v');log('PASS_RESIDUAL_CROSS_REALM_THIRD_OWNER',await run(transferFinish,false));
  if(caseName==='html-transfer')return;
  const visual=await run(seedOwnerSpatialUI);await navigate('visualize',visual.stateId);const from=await run(visualMapCapture);await chord('c');await sleep(180);await run(visualMapDestination,from.map);
  for(let i=0;i<2;i++){await chord('v');log('PASS_RESIDUAL_MAP_COPY',await run(visualMapFinish,i));}
  return;
 }
 if(caseName==='cut-camera-boundary-fallback')return runCutBoundaryFallback({run,call,navigate,chord,seedStructuredPair,noteGutterOpen});
 if(['cut-camera','cut-camera-notes','cut-camera-quick','cut-camera-sticky-parity','cut-camera-sticky-range'].includes(caseName))return runCutCamera({run,call,navigate,chord,click,seedStructuredPair,noteGutterOpen,notesOnly:caseName==='cut-camera-notes',quickOnly:caseName==='cut-camera-quick',stickyParity:caseName==='cut-camera-sticky-parity'||caseName==='cut-camera-sticky-range',stickyRangeOnly:caseName==='cut-camera-sticky-range'});
 if(['semantic-camera','semantic-camera-notes','semantic-camera-quick'].includes(caseName))return runSemanticCamera({run,call,navigate,chord,seedStructuredPair,noteGutterOpen,notesOnly:caseName==='semantic-camera-notes',quickOnly:caseName==='semantic-camera-quick'});
 if(caseName==='camera'||caseName==='camera-notes')return runResidualCamera({run,call,navigate,click,chord,escape,seedStructuredPair,noteGutterOpen,notesOnly:caseName==='camera-notes'});
 if(['relation-parity','relation-parity-remaining','relation-parity-final'].includes(caseName))return runRelationshipParity({run,navigate,click,drag,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI,remainingOnly:caseName!=='relation-parity',finalOnly:caseName==='relation-parity-final'});
 if(caseName==='connections-new')return runResidualConnections({run,navigate,drag,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI});
 if(caseName==='relations'||caseName==='relations-other')return runResidualRelations({run,call,navigate,click,drag,escape,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI,othersOnly:caseName==='relations-other'});
 throw Error('UNKNOWN_RESIDUAL_CASE:'+caseName);
}
