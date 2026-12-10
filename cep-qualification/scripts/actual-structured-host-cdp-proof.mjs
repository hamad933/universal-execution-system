// Product-mounted Library and Sticky Notes, not a scratch UnifiedEditor.
export async function actualStructuredHostSetup(cellParity){
  const f=window.CEPFoundation,{structured:adapter,api,registry,preferences,persistence:{client}}=f;
  const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
  const {inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js');
  const {readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
  const tests=[],events=[],check=(name,ok,detail='')=>{if(!ok)throw Error('ACTUAL_STRUCTURED_HOST_REGRESSION:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const previous=preferences.values(),changes={autosave:false,recoveryEnabled:false,clipboardMode:'formatted',richPaste:true};
  preferences.setMany(changes,f.workspace.scope||'global');f.workspace.applyPreferences();api.applyPreferenceSnapshot?.({preferences:preferences.values()});
  check('actual-library-owner-and-persistence-bound',f.consumer==='library'&&adapter.domainKind==='library'&&!!adapter.persistence&&!!client);
  const root=document.querySelector('#blockList');check('actual-library-editor-mounted',root?.isConnected&&!!root.querySelector('[data-structured-block-id]')&&!!root.closest('#centerPane'));
  api.setMode('edit');
  const marker='actual-library-proof-'+crypto.randomUUID(),block={id:marker,type:'toggle',title:'Library proof',titleHtml:'<strong>Library proof</strong>',open:true,children:[{id:marker+'-child',type:'paragraph',html:'<mark>\u0639\u0631\u0628\u064a English</mark>'}]},anchor={id:marker+'-anchor',type:'paragraph',html:'Proof anchor'};
  const prior=adapter.snapshot(),added=adapter.transact('Isolated host proof fixture',doc=>{doc.blocks.push(block,anchor)});check('library-fixture-transaction',added.ok&&added.changed);api.renderSurface('main');
  const select=(owner,root,id)=>{document.getSelection()?.removeAllRanges();owner.selectBlocks([id]);const row=root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]');if(!row)throw Error('ACTUAL_HOST_ROW_NOT_MOUNTED:'+id);row.scrollIntoView({block:'center',inline:'nearest'});root.focus({preventScroll:true});delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;};
  select(adapter,root,marker);
  const savedBefore=adapter.workingRevision;
  check('actual-library-manual-cut-available',registry.availability('document.cut',{route:'proof-command-palette'}).enabled===true);
  const cut=await registry.execute('document.cut',{route:'proof-command-palette'});
  check('actual-library-command-cut-awaits-real-receipt',cut?.ok===true&&cut.transport?.ok===true&&!adapter.findBlockRef(marker)&&adapter.workingRevision===savedBefore+1,JSON.stringify({ok:cut?.ok,code:cut?.code}));
  const native=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);
  check('library-command-cut-has-native-move-token',native.nativeMove&&native.portable.source.documentId===adapter.identity().id&&native.portable.blocks[0].id===marker);
  check('library-command-cut-has-provider-recovery',(await client.readRecovery(adapter.identity().id+'::cut::'+native.portable.source.moveToken)).ok===true);
  select(adapter,root,anchor.id);
  check('actual-library-manual-paste-available',registry.availability('document.paste',{route:'proof-command-palette'}).enabled===true);
  const moved=await registry.execute('document.paste',{route:'proof-command-palette'});
  check('actual-library-command-paste-completion-receipt',moved?.ok===true&&moved.inserted?.[0]===marker&&moved.createdIdentities?.length===0&&equal(adapter.findBlockRef(marker)?.block,block),JSON.stringify(moved));
  select(adapter,root,anchor.id);const beforeRepeat=adapter.workingRevision,old=adapter.snapshot();
  const replay=await registry.execute('document.paste',{route:'proof-command-palette'});
  const repeatedId=replay?.inserted?.[0],repeated=adapter.findBlockRef(repeatedId)?.block;
  check('actual-library-command-settled-repeat-copy',replay?.ok===true&&repeatedId!==marker&&repeated?.children[0].id!==block.children[0].id&&repeated.children[0].html===block.children[0].html&&equal(adapter.findBlockRef(marker)?.block,block)&&adapter.workingRevision===beforeRepeat+1,JSON.stringify(replay));
  adapter.undo();api.renderSurface('main');check('actual-library-repeat-undo-exact',equal(adapter.snapshot(),old));const r=adapter.workingRevision;
  api.setMode('read');
  check('actual-library-read-mode-denies-destructive-commands',!registry.availability('document.cut').enabled&&!registry.availability('document.paste').enabled&&adapter.workingRevision===r);
  api.setMode('edit');
  const save=await adapter.commit(),read=await client.readDocument(adapter.identity().id);
  check('actual-library-move-provider-readback',save.persisted===true&&read.revisionId===save.committedRevision&&equal(read.document.blocks,adapter.snapshot().blocks));
  // Remove only isolated proof additions through the same adapter, before
  // opening the actual note; preserve all pre-existing fixture content.
  adapter.transact('Remove isolated proof fixture',doc=>{doc.blocks=doc.blocks.filter(item=>item.id!==marker&&item.id!==anchor.id);});api.renderSurface('main');
  const cleanup=await adapter.commit();check('library-fixture-content-restored',cleanup.persisted===true&&equal(adapter.snapshot().blocks,prior.blocks));
  await cellParity({label:'library',adapter,getRoot:()=>document.querySelector('#blockList'),render:()=>api.renderSurface('main'),save:()=>adapter.commit(),registry,client,check,external:true,cleanup:true});
  const noteId=await f.notesCatalog.create(),noteAdapter=f.noteRuntime.documentAdapter(noteId),noteRoot=document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor');
  check('actual-sticky-note-mounted-and-bound',!!noteRoot?.isConnected&&!!noteAdapter.persistence&&noteAdapter.identity().id!==adapter.identity().id,JSON.stringify({noteId,root:!!noteRoot,persistence:!!noteAdapter.persistence}));
  const id='actual-sticky-proof-'+crypto.randomUUID(),source={id,type:'toggle',title:'Sticky proof',titleHtml:'<strong>Sticky proof</strong>',open:true,children:[{id:id+'-child',type:'paragraph',html:'<mark>\u0639\u0631\u0628\u064a English</mark>'}]},target={id:id+'-anchor',type:'paragraph',html:'Sticky destination'};
  const manual={id:id+'-manual',type:'toggle',title:'Manual note proof',titleHtml:'<em>Manual note proof</em>',open:true,children:[{id:id+'-manual-child',type:'paragraph',html:'<mark>Manual note child</mark>'}]},manualAnchor={id:id+'-manual-anchor',type:'paragraph',html:'Manual note destination'};
  noteAdapter.transact('Isolated sticky fixture',doc=>{doc.blocks.push(manual,manualAnchor,source,target)});api.syncNoteFromCanonical(noteId);api.renderNotes();
  for(const type of ['cut','paste'])noteRoot.addEventListener(type,e=>events.push({type,trusted:e.isTrusted}),{capture:true});
  // Opening the actual note queues its legitimate initial text autofocus.
  // Establish the intended structural selection only after that presentation
  // settles; otherwise the next chord belongs to a collapsed native caret.
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  // The Library palette is a real product command surface. Its origin
  // may be a Sticky editor, not the unrelated main document selection.
  const mainBefore=adapter.snapshot(),mainRevision=adapter.workingRevision,mainId=mainBefore.blocks[0]?.id;
  if(mainId)select(adapter,root,mainId);
  select(noteAdapter,noteRoot,manual.id);
  const runPalette=command=>{
    check('sticky-palette-opens-'+command,api.openCommandPalette({invoker:noteRoot})===true);
    const button=document.querySelector('#commandBackdrop [data-cmd-item="'+command+'"]');
    check('sticky-palette-command-enabled-'+command,!!button&&!button.disabled);
    button.click();
  };
  const until=async predicate=>{for(let i=0;i<200;i++){if(await predicate())return true;await new Promise(resolve=>setTimeout(resolve,25));}return false;};
  const noteBeforeCopy=noteAdapter.snapshot(),noteCopyRevision=noteAdapter.workingRevision;
  runPalette('document.copy');
  check('sticky-palette-copy-exact-owner',await until(async()=>{try{const intent=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);return intent.nativeCopy&&intent.portable.source.documentId===noteAdapter.identity().id&&intent.portable.blocks[0].id===manual.id;}catch{return false;}})&&noteAdapter.workingRevision===noteCopyRevision&&equal(noteAdapter.snapshot(),noteBeforeCopy)&&adapter.workingRevision===mainRevision&&equal(adapter.snapshot(),mainBefore));
  runPalette('document.cut');
  check('sticky-palette-cut-exact-owner',await until(()=>!noteAdapter.findBlockRef(manual.id))&&noteAdapter.findBlockRef(manualAnchor.id)&&adapter.workingRevision===mainRevision&&equal(adapter.snapshot(),mainBefore));
  const noteCut=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);
  check('sticky-palette-cut-native-custody',noteCut.nativeMove&&noteCut.portable.source.documentId===noteAdapter.identity().id&&noteCut.portable.blocks[0].id===manual.id&&(await client.readRecovery(noteAdapter.identity().id+'::cut::'+noteCut.portable.source.moveToken)).ok===true);
  select(noteAdapter,noteRoot,manualAnchor.id);
  runPalette('document.paste');
  check('sticky-palette-paste-exact-owner',await until(()=>equal(noteAdapter.findBlockRef(manual.id)?.block,manual))&&adapter.workingRevision===mainRevision&&equal(adapter.snapshot(),mainBefore));
  const mainAfter=await client.readDocument(adapter.identity().id);
  check('sticky-palette-main-provider-untouched',equal(mainAfter.document.blocks,mainBefore.blocks));
  select(noteAdapter,noteRoot,id);
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  check('actual-sticky-structural-input-ownership',document.activeElement===noteRoot&&noteAdapter.selectedFragmentIdentity().blockIds.includes(id)&&!['inline','focus'].includes(noteAdapter.selectedFragmentIdentity().mode),JSON.stringify({active:document.activeElement?.outerHTML?.slice(0,250),selection:noteAdapter.selectedFragmentIdentity()}));
  const wait=async()=>{for(let i=0;i<200;i++){const r=noteRoot.dataset.clipboardReceipt;if(r&&r!=='SYSTEM_CLIPBOARD_PENDING'&&r!=='SYSTEM_CLIPBOARD_WRITTEN')return r;await new Promise(resolve=>setTimeout(resolve,25));}return 'NO_FINAL_RECEIPT';};
  globalThis.__cepActualHost={f,tests,events,check,equal,previous,noteId,noteAdapter,noteRoot,source,target,select,wait,client};
  return {ready:true,tests:tests.slice()};
}
export async function actualStructuredHostAfterCut(){
  const p=globalThis.__cepActualHost,{check,noteAdapter,noteRoot,source,target,events,wait,select}=p;
  const status=await wait();
  check('actual-sticky-trusted-Ctrl-X-exact-subtree',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&events.some(e=>e.type==='cut'&&e.trusted)&&!noteAdapter.findBlockRef(source.id)&&noteAdapter.findBlockRef(target.id),status+':'+noteRoot.dataset.clipboardError);
  select(noteAdapter,noteRoot,target.id);
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  check('actual-sticky-paste-target-owns-focus',document.activeElement===noteRoot&&noteAdapter.selectedFragmentIdentity().blockIds.includes(target.id)&&!['inline','focus'].includes(noteAdapter.selectedFragmentIdentity().mode),JSON.stringify({active:document.activeElement?.outerHTML?.slice(0,250),selection:noteAdapter.selectedFragmentIdentity()}));
  return {ready:true,tests:p.tests.slice()};
}
export async function actualStructuredHostFinish(cellParity){
  const p=globalThis.__cepActualHost,{f,check,equal,noteAdapter,noteRoot,noteId,source,target,events,wait,client,previous}=p;
  try{
    const status=await wait();
    check('actual-sticky-trusted-Ctrl-V-preserves-identity',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&events.some(e=>e.type==='paste'&&e.trusted)&&equal(noteAdapter.findBlockRef(source.id)?.block,source)&&noteAdapter.snapshot().blocks.at(-1)?.id===source.id,status+':'+noteRoot.dataset.clipboardError);
    const saved=await f.notesCatalog.save(noteId),read=await client.readDocument(noteAdapter.identity().id);
    check('actual-sticky-note-provider-save-readback',saved.persisted===true&&read.ok===true&&equal(read.document.blocks,noteAdapter.snapshot().blocks));
    const native=await client.request('GET','/v1/notes/read?'+new URLSearchParams({noteId}));
    check('actual-sticky-catalog-identity-preserved',native.ok===true&&native.note?.note_id===noteId&&native.document?.id===noteAdapter.identity().id&&equal(native.document.blocks,read.document.blocks),JSON.stringify({ok:native.ok,note:native.note?.note_id,doc:native.document?.id}));
    const mainBefore=f.structured.snapshot(),mainRevision=f.structured.workingRevision;
    await cellParity({label:'sticky',adapter:noteAdapter,getRoot:()=>document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor'),render:()=>{f.api.syncNoteFromCanonical(noteId);f.api.renderNotes();},save:()=>f.notesCatalog.save(noteId),registry:f.registry,client,check});
    check('sticky-cell-parity-primary-document-untouched',mainRevision===f.structured.workingRevision&&equal(mainBefore,f.structured.snapshot()));
    return {tests:p.tests.slice(),events,provider:'ISOLATED_RELEASE_FIXTURE',hosts:['ACTUAL_LIBRARY','ACTUAL_STICKY_NOTE'],notesManager:'NOT_RUN',learn:'NOT_RUN',quickNotes:'NOT_RUN'};
  }finally{
    f.preferences.setMany({autosave:previous.autosave,recoveryEnabled:previous.recoveryEnabled,clipboardMode:previous.clipboardMode,richPaste:previous.richPaste},f.workspace.scope||'global');f.workspace.applyPreferences();delete globalThis.__cepActualHost;
  }
}

 // Actual standalone Notes Manager and Quick Notes creation paths. The
 // clipboard command palette in this shell has no primary document owner.
export async function actualNotesUtilityClipboardProof(cellParity,crossProof){
  const f=window.CEPFoundation,{api,registry,preferences,notesCatalog,noteRuntime}=f,client=notesCatalog.client;
  const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
  const {inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js');
  const {readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
  const tests=[],check=(name,ok,detail='')=>{if(!ok)throw Error('ACTUAL_NOTES_UTILITY_CLIPBOARD:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const until=async fn=>{for(let i=0;i<160;i++){const value=await fn();if(value)return value;await new Promise(resolve=>setTimeout(resolve,25));}return null;};
  const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const previous=preferences.values(),changes=Object.fromEntries(Object.entries({autosave:false,recoveryEnabled:false}).filter(([key])=>preferences.isApplicable(key)));preferences.setMany(changes,f.workspace.scope||'global');f.workspace.applyPreferences();
  check('note-clipboard-preferences-resolve-structured-family',preferences.values({family:'structured'}).clipboardMode==='formatted'&&preferences.values({family:'structured'}).richPaste===true);
  check('standalone-notes-manager-without-primary-document',f.consumer==='shell'&&!f.structured&&!!document.querySelector('#notesManager'));
  const createFrom=async selector=>{
    const before=new Set(Object.keys(api.state.notes)),button=await until(()=>document.querySelector(selector));check('actual-create-button-'+selector,!!button);
    button.click();const id=await until(()=>Object.keys(api.state.notes).find(id=>!before.has(id)&&noteRuntime.has(id)&&document.querySelector('[data-note-id="'+CSS.escape(id)+'"] .noteeditor')&&noteRuntime.documentAdapter(id).persistence&&!f.notesManager.busy));
    check('actual-created-mounted-bound-'+selector,!!id);await settle();return id;
  };
  const exercise=async(id,label,other=null)=>{
    const adapter=noteRuntime.documentAdapter(id),root=document.querySelector('[data-note-id="'+CSS.escape(id)+'"] .noteeditor'),marker='notes-utility-proof-'+crypto.randomUUID();
    const fragment={id:marker,type:'toggle',title:label,titleHtml:'<strong>'+label+'</strong>',open:true,children:[{id:marker+'-child',type:'paragraph',html:'<mark>Exact note child</mark>'}]},anchor={id:marker+'-anchor',type:'paragraph',html:'Destination'};
    const otherBefore=other?.snapshot(),otherRevision=other?.workingRevision;
    adapter.transact('Isolated notes utility proof',doc=>{doc.blocks.push(fragment,anchor)});api.syncNoteFromCanonical(id);api.renderNotes();await settle();
    const select=blockId=>{document.getSelection()?.removeAllRanges();adapter.selectBlocks([blockId]);root.querySelector('[data-structured-block-id="'+CSS.escape(blockId)+'"]').scrollIntoView({block:'center',inline:'nearest'});root.focus({preventScroll:true});};
    const runPalette=command=>{check(label+'-palette-open-'+command,api.openCommandPalette({invoker:root})===true);const button=document.querySelector('#commandBackdrop [data-foundation-command="'+command+'"]');check(label+'-palette-enabled-'+command,!!button&&!button.disabled);button.click();};
    select(marker);const revision=adapter.workingRevision;
    runPalette('document.copy');
    check(label+'-copy-exact-owner',!!await until(async()=>{try{const intent=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);return intent.nativeCopy&&intent.portable.source.documentId===adapter.identity().id&&intent.portable.blocks[0].id===marker;}catch{return false;}})&&adapter.workingRevision===revision);
    runPalette('document.cut');
    check(label+'-cut-exact-subtree',!!await until(()=>!adapter.findBlockRef(marker))&&!!adapter.findBlockRef(anchor.id));
    const intent=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);
    check(label+'-cut-native-provider-custody',intent.nativeMove&&intent.portable.source.documentId===adapter.identity().id&&intent.portable.blocks[0].id===marker&&(await client.readRecovery(adapter.identity().id+'::cut::'+intent.portable.source.moveToken)).ok===true);
    select(anchor.id);runPalette('document.paste');
    check(label+'-paste-exact-identities',!!await until(()=>equal(adapter.findBlockRef(marker)?.block,fragment)));
    select(anchor.id);const before=adapter.snapshot(),r=adapter.workingRevision,replay=await registry.execute('document.paste',{route:'proof-command-palette'});
    const repeated=adapter.findBlockRef(replay?.inserted?.[0])?.block;
    check(label+'-settled-repeat-copy',replay?.ok===true&&repeated?.id!==marker&&repeated?.children[0].id!==fragment.children[0].id&&repeated?.children[0].html===fragment.children[0].html&&equal(adapter.findBlockRef(marker)?.block,fragment)&&adapter.workingRevision===r+1,JSON.stringify(replay));
    adapter.undo();api.syncNoteFromCanonical(id);api.renderNotes();check(label+'-repeat-undo-exact',equal(adapter.snapshot(),before));
    const saved=await notesCatalog.save(id),read=await client.readDocument(adapter.identity().id);
    check(label+'-durable-provider-readback',saved.persisted===true&&read.ok===true&&equal(read.document.blocks,adapter.snapshot().blocks));
    await cellParity({label,adapter,getRoot:()=>document.querySelector('[data-note-id="'+CSS.escape(id)+'"] .noteeditor'),render:()=>{api.syncNoteFromCanonical(id);api.renderNotes();},save:()=>notesCatalog.save(id),registry,client,check});
    if(other){const actual=await client.readDocument(other.identity().id);check(label+'-other-note-untouched',other.workingRevision===otherRevision&&equal(other.snapshot(),otherBefore)&&equal(actual.document.blocks,otherBefore.blocks));}
    return adapter;
  };
  try{
    const managerId=await createFrom('#notesManager [data-notes-action="new"]'),manager=await exercise(managerId,'manager');
    await f.notesManager.quick();check('actual-quick-notes-open',!!document.querySelector('#quickNotesPane [data-notes-new]'));
    const quickId=await createFrom('#quickNotesPane [data-notes-new]');check('quick-and-manager-distinct-note-identities',quickId!==managerId);
    const quick=await exercise(quickId,'quick',manager);
    await crossProof({f,managerId,manager,quickId,quick,check});
    const search=document.querySelector('#notesManager [data-notes-search]');search.focus();check('manager-search-keeps-native-clipboard',!registry.availability('document.cut').enabled&&!registry.availability('document.paste').enabled);
    return {tests,provider:'ISOLATED_RELEASE_FIXTURE',hosts:['ACTUAL_STANDALONE_NOTES_MANAGER','ACTUAL_QUICK_NOTES_FROM_MANAGER'],input:'DOM_BUTTON_ACTIVATION_REAL_SYSTEM_CLIPBOARD',learn:'NOT_RUN'};
  }finally{preferences.setMany(Object.fromEntries(Object.keys(changes).map(key=>[key,previous[key]])),f.workspace.scope||'global');f.workspace.applyPreferences();}
}

export async function actualLearnClipboardCreate(){
  const f=window.CEPFoundation,{createLocalLearnSource}=await import('/adapters/learn-working-source.js');
  const receipt=await createLocalLearnSource(f.notesCatalog.client,{title:'Isolated Learn clipboard qualification',intentId:crypto.randomUUID()});
  if(!receipt?.ok||!receipt.persisted||!receipt.readback)throw Error('LEARN_PROOF_SOURCE_CREATE_FAILED:'+JSON.stringify(receipt));
  return {documentId:receipt.documentId,revision:receipt.revision};
}
export async function actualLearnClipboardSetup(){
  const f=window.CEPFoundation,{structured:adapter,api,registry,preferences,persistence:{client}}=f;
  const {createStructuredTable}=await import('/foundation/structured/table.js');
  const {pasteCellClipboard,moveCellClipboard,clearCellClipboard}=await import('/foundation/structured/cell-clipboard.js');
  const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
  const {inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js');
  const {readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
  const tests=[],events=[],check=(name,ok,detail='')=>{if(!ok)throw Error('ACTUAL_LEARN_CLIPBOARD:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const until=async predicate=>{for(let i=0;i<200;i++){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,25));}return false;};
  const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const previous=preferences.values();preferences.setMany({autosave:false,recoveryEnabled:false,clipboardMode:'formatted',richPaste:true},f.workspace.scope||'global');f.workspace.applyPreferences();
  const make=()=>createStructuredTable(crypto.randomUUID(),{rows:3,columns:3});
  const formulaSource=make(),formulaTarget=make(),f0=formulaSource.children[0],f3=formulaSource.children[3];f0.children[0].html='7';f3.cell.formula={operation:'sum',references:[f0.id],referenceModes:[{rowAbsolute:true,columnAbsolute:true}],expression:'=SUM($A$1)'};
  const sourceIds=[f0.id,f3.id],copyPlan=pasteCellClipboard([formulaSource,formulaTarget],formulaSource,sourceIds,formulaTarget.id,[formulaTarget.children[1].id]);
  check('cell-copy-absolute-reference-retains-address',copyPlan.blocks[1].children[4].cell.formula.references[0]===formulaTarget.children[0].id&&copyPlan.blocks[1].children[4].cell.formula.expression==='=SUM($A$1)');
  const movePlan=moveCellClipboard([formulaSource,formulaTarget],{tableId:formulaSource.id,cellIds:sourceIds,blankIds:sourceIds.map(()=>crypto.randomUUID())},formulaTarget.id,[formulaTarget.children[1].id]);
  check('cell-move-formula-follows-moved-reference',movePlan.blocks[1].children[4].cell.formula.references[0]===formulaTarget.children[1].id&&movePlan.blocks[1].children[1].children[0].id===f0.children[0].id);
  const relative=structuredClone(formulaSource);relative.children[3].cell.formula.referenceModes=[{rowAbsolute:false,columnAbsolute:false}];relative.children[3].cell.formula.expression='=SUM(A1)';
  const relativePlan=pasteCellClipboard([relative,formulaTarget],relative,sourceIds,formulaTarget.id,[formulaTarget.children[1].id]);
  check('cell-copy-relative-reference-translates',relativePlan.blocks[1].children[4].cell.formula.references[0]===formulaTarget.children[1].id&&relativePlan.blocks[1].children[4].cell.formula.expression==='=SUM(B1)');
  const sparse=make(),sparseTarget=make();sparse.children[0].children[0].html='first';sparse.children[4].children[0].html='last';sparseTarget.children[1].children[0].html='hole survives';
  const sparsePlan=pasteCellClipboard([sparse,sparseTarget],sparse,[sparse.children[0].id,sparse.children[4].id],sparseTarget.id,[sparseTarget.children[0].id]);
  check('cell-copy-sparse-hole-not-overwritten',equal(sparsePlan.blocks[1].children[1],sparseTarget.children[1])&&sparsePlan.blocks[1].children[4].children[0].html==='last'&&equal(sparsePlan.blocks[0],sparse));
  check('actual-learn-authorable-provider-source',f.consumer==='learn'&&f.learn.sourceAvailable&&adapter.domainKind==='learn'&&!!adapter.persistence&&f.persistence.bootstrap.ok&&!!client);
  api.setMode('edit');
  const root=document.querySelector('#blockList'),marker='learn-clipboard-'+crypto.randomUUID(),table=createStructuredTable(marker,{rows:2,columns:2}),destination=createStructuredTable(marker+'-destination',{rows:2,columns:2}),copyDestination=createStructuredTable(marker+'-copy-destination',{rows:2,columns:2}),resumeDestination=createStructuredTable(marker+'-resume-destination',{rows:2,columns:2}),source={id:marker+'-source',type:'toggle',title:'Learn move',titleHtml:'<strong>Learn move</strong>',open:true,children:[{id:marker+'-child',type:'paragraph',html:'<mark>Rich child</mark>'}]},anchor={id:marker+'-anchor',type:'paragraph',html:'Learn destination'};
  table.children.forEach((cell,index)=>{cell.children[0].html=index%2===0?'<span style="color:#123456"><mark>SELECTED-'+index+'</mark></span>':'UNSELECTED-SECRET-'+index;cell.cell.style={fill:index%2===0?'#ddeeff':'#ffeecc'};});
  const selectedIds=[table.children[0].id,table.children[2].id],unselected=table.children.filter(cell=>!selectedIds.includes(cell.id));
  const gutterTable=createStructuredTable(marker+'-gutter',{rows:2,columns:2});gutterTable.table.columns.forEach(column=>column.size=96);
  adapter.transact('Isolated Learn clipboard fixture',doc=>doc.blocks.push(source,anchor,table,destination,copyDestination,resumeDestination,gutterTable));api.renderSurface('main');await settle();
  // Capture before the table owner stops propagation on the editor root.
  for(const type of ['copy','cut','paste','keydown'])document.addEventListener(type,event=>{if(type==='keydown'&&event.code!=='Space')return;if(root.contains(event.target)||type==='keydown')events.push({type,trusted:event.isTrusted,...(type==='keydown'?{code:event.code,cell:event.target?.dataset?.tableCell||null,target:event.target?.outerHTML?.slice(0,200),ctrl:event.ctrlKey}: {})});},{capture:true});
  const selectBlock=id=>{document.getSelection()?.removeAllRanges();adapter.selectBlocks([id]);root.focus({preventScroll:true});};
  const runPalette=command=>{check('learn-palette-opens-'+command,api.openCommandPalette({invoker:root})===true);const button=document.querySelector('#commandBackdrop [data-foundation-command="'+command+'"]');check('learn-palette-enabled-'+command,!!button&&!button.disabled);button.click();};
  selectBlock(source.id);runPalette('document.cut');check('learn-palette-cut-exact',!!await until(()=>!adapter.findBlockRef(source.id)));
  selectBlock(anchor.id);runPalette('document.paste');check('learn-palette-move-exact',!!await until(()=>equal(adapter.findBlockRef(source.id)?.block,source)));
  const currentTable=()=>adapter.findBlockRef(table.id)?.block;
  const native=async()=>inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);
  const focusCell=async()=>{await settle();const node=root.querySelector('[data-table-cell="'+CSS.escape(selectedIds[0])+'"]');if(!node)throw Error('LEARN_MARKED_CELL_MISSING');node.scrollIntoView({block:'center',inline:'nearest'});node.focus({preventScroll:true});document.getSelection()?.removeAllRanges();};
  const marked=()=>{const q={origin:root,target:null};root.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:q}));return q.target;};
  const expectedPortable=JSON.parse(adapter.projectSystemClipboard({explicitTarget:{blockId:table.id,tableCellIds:selectedIds},clipboardMode:'formatted',document}).customData).blocks[0];
  check('selected-cell-projection-exact-independent-oracle',equal(expectedPortable.children.map(cell=>cell.id),selectedIds)&&expectedPortable.table.columns.length===1&&expectedPortable.children.every((cell,index)=>cell.children[0].html.includes('SELECTED-'+index*2)&&cell.children[0].html.includes('#123456')&&cell.children[0].html.includes('<mark>')&&cell.cell.style.fill==='#ddeeff')&&!JSON.stringify(expectedPortable).includes('UNSELECTED-SECRET'),JSON.stringify(expectedPortable));
  const exactNative=async(move=false)=>{try{const intent=await native(),copied=intent.portable?.blocks?.[0];return (move===true?intent.nativeMove:intent.nativeCopy)&&equal(intent.portable.source.cellSelection,{tableId:table.id,cellIds:selectedIds,rowOffset:0,columnOffset:0})&&intent.portable.source.documentId===adapter.identity().id&&equal(copied,expectedPortable)&&!JSON.stringify(copied).includes('UNSELECTED-SECRET');}catch{return false;}};
  const resetReceipt=()=>{delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;};
  const waitReceipt=()=>until(()=>{const receipt=root.dataset.clipboardReceipt;return receipt&&receipt!=='SYSTEM_CLIPBOARD_PENDING'&&receipt!=='SYSTEM_CLIPBOARD_WRITTEN'?receipt:false;});
  const pin=()=>({revision:adapter.workingRevision,snapshot:adapter.snapshot()});
  const unchanged=before=>adapter.workingRevision===before.revision&&equal(adapter.snapshot(),before.snapshot);
  const cleared=()=>{const actual=currentTable();return equal(actual.table,table.table)&&equal(actual.children.filter(cell=>!selectedIds.includes(cell.id)),unselected)&&actual.children.filter(cell=>selectedIds.includes(cell.id)).every(cell=>equal(cell.cell,table.children.find(item=>item.id===cell.id).cell)&&cell.children.length===1&&cell.children[0].html==='')};
  globalThis.__cepLearnClipboard={f,adapter,api,registry,preferences,client,root,table,destination,copyDestination,resumeDestination,gutterTable,source,anchor,selectedIds,tests,events,check,equal,until,settle,previous,selectBlock,runPalette,currentTable,focusCell,marked,exactNative,resetReceipt,waitReceipt,pin,unchanged,cleared};
  await focusCell();return {tests,ready:true};
}
export async function actualLearnMarkedGutterSetup(){
  const p=globalThis.__cepLearnClipboard,{root,gutterTable,check,settle}=p;
  const container=root.querySelector('[data-structured-table="'+CSS.escape(gutterTable.id)+'"]'),viewport=container.querySelector(':scope > .structured-table-viewport'),table=viewport.querySelector(':scope > table');
  container.scrollIntoView({block:'center',inline:'nearest'});await settle();
  const mark=container.querySelector('[data-table-mark]');
  if(mark.getClientRects().length&&!mark.disabled)mark.click();
  else {
    const cell=container.querySelector('[data-table-cell]');cell.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
    const search=await p.until(()=>document.querySelector('[data-object-context-menu="true"] [data-context-menu-search]'));
    check('gutter-context-mark-search',!!search);search.value='mark';search.dispatchEvent(new Event('input',{bubbles:true}));
    const button=await p.until(()=>[...document.querySelectorAll('[data-object-context-menu="true"] [data-foundation-command="mark"]')].find(b=>!b.disabled&&b.getClientRects().length));check('gutter-mark-command-visible',!!button);button.click();
  }
  await settle();check('gutter-explicit-mark-mode',container.dataset.tableMarking==='true');
  const cells=gutterTable.children.map(c=>container.querySelector('[data-table-cell="'+CSS.escape(c.id)+'"]'));
  const a=cells[1].getBoundingClientRect(),b=cells[2].getBoundingClientRect(),v=viewport.getBoundingClientRect(),t=table.getBoundingClientRect();
  const y=Math.floor((a.top+a.bottom)/2),end={x:Math.floor((b.left+b.right)/2),y:Math.floor((b.top+b.bottom)/2)},x=Math.ceil(t.right+10),hit=document.elementFromPoint(x,y);
  check('actual-blank-table-side-gutter',x<v.right-2&&!!hit&&viewport.contains(hit)&&!hit.closest('[data-table-cell],button,a,input,textarea,select'),JSON.stringify({x,y,table:t.toJSON(),viewport:v.toJSON(),hit:hit?.outerHTML.slice(0,180)}));
  p.gutterBefore=p.pin();p.gutterEvents=[];p.gutterStarted=performance.now();document.addEventListener('pointerdown',event=>{if(event.isTrusted)p.gutterEvents.push({x:event.clientX,y:event.clientY,cell:!!event.target.closest('[data-table-cell]')});},{capture:true,once:true});
  return {start:{x,y},end,tests:p.tests.slice()};
}
export async function actualLearnMarkedGutterPreview(){
  const p=globalThis.__cepLearnClipboard,overlay=document.querySelector('.structured-table-marquee');
  p.check('gutter-live-marquee-overlay',!!overlay&&overlay.getBoundingClientRect().width>0);
  return {tests:p.tests.slice()};
}
export async function actualLearnMarkedGutterFinish(){
  const p=globalThis.__cepLearnClipboard,{root,gutterTable,check,equal}=p;
  const container=root.querySelector('[data-structured-table="'+CSS.escape(gutterTable.id)+'"]'),detail={ids:null};
  container.dispatchEvent(new CustomEvent('structured-table-marked-query',{detail,bubbles:true}));
  check('trusted-gutter-exact-four-cells',p.gutterEvents.some(e=>!e.cell)&&equal([...detail.ids].sort(),gutterTable.children.map(c=>c.id).sort())&&p.unchanged(p.gutterBefore)&&!document.querySelector('.structured-table-marquee'),JSON.stringify({events:p.gutterEvents,ids:[...detail.ids]}));
  const observedMs=performance.now()-p.gutterStarted;
  root.dispatchEvent(new Event('structured-clear-table-selections'));await p.focusCell();
  return {tests:p.tests.slice(),observedMs,scope:'ACTUAL_DRAG_WITH_CDP_ROUNDTRIPS_NOT_INPUT_TO_PAINT'};
}
export async function actualLearnMarkedCopySetup(){
  const p=globalThis.__cepLearnClipboard,{root,marked,selectedIds,check,equal,adapter,anchor,pin,resetReceipt}=p;
  const marks=marked(),key=p.events.filter(e=>e.type==='keydown').at(-1);
  check('trusted-marked-column-exact',marks?.available&&equal([...marks.ids].sort(),[...selectedIds].sort())&&key?.trusted===true&&key.ctrl===true&&key.cell===selectedIds[0],JSON.stringify({marks:marks?.ids,key,active:document.activeElement?.outerHTML?.slice(0,250),hasFocus:document.hasFocus(),mode:p.adapter.identity()}));
  // Root focus and a stale general selection must not promote the selected
  // cells into the unrelated block or the whole table.
  adapter.selectBlocks([anchor.id]);root.focus({preventScroll:true});check('marked-cells-survive-root-focus',equal([...marked().ids].sort(),[...selectedIds].sort()));
  p.before=pin();resetReceipt();return {tests:p.tests.slice()};
}
export async function actualLearnMarkedAfterCopy(){
  const p=globalThis.__cepLearnClipboard,{check,events,waitReceipt,exactNative,unchanged,before,registry,api,root,until}=p;
  const status=await waitReceipt(),trusted=events.some(e=>e.type==='copy'&&e.trusted),exact=await exactNative(),preserved=unchanged(before);check('trusted-Ctrl-C-marked-cells-exact',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&trusted&&exact&&preserved,JSON.stringify({status,error:root.dataset.clipboardError,trusted,exact,preserved,events}));
  check('marked-cell-palette-copy-available',registry.availability('document.copy').enabled===true);
  check('marked-cell-palette-cut-available',registry.availability('document.cut').enabled===true);
  // Seed a different OS clipboard payload, so a stale prior result cannot
  // satisfy the actual palette copy predicate.
  await navigator.clipboard.writeText('unrelated clipboard witness');p.runPalette('document.copy');
  check('marked-cell-palette-copy-exact',!!await until(exactNative)&&unchanged(before));
  root.focus({preventScroll:true});p.resetReceipt();return {tests:p.tests.slice()};
}
export async function actualLearnMarkedAfterCut(){
  const p=globalThis.__cepLearnClipboard,{check,events,waitReceipt,exactNative,cleared,before,adapter,root}=p;
  const status=await waitReceipt();check('trusted-Ctrl-X-clears-only-marked-cells',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&events.some(e=>e.type==='cut'&&e.trusted)&&await exactNative(true)&&cleared()&&adapter.workingRevision===before.revision+1,status+':'+root.dataset.clipboardError);
  check('marked-cell-cut-one-exact-undo',adapter.undo().changed===true&&p.equal(adapter.snapshot().blocks,before.snapshot.blocks));
  p.api.renderSurface('main');return {tests:p.tests.slice()};
}
export async function actualLearnMarkedPlainSetup(){
  const p=globalThis.__cepLearnClipboard;p.preferences.set('clipboardMode','plain',p.f.workspace.scope||'global');p.f.workspace.applyPreferences();await p.focusCell();return {tests:p.tests.slice()};
}
export async function actualLearnMarkedPlainAfter(){
  const p=globalThis.__cepLearnClipboard,{check,waitReceipt,unchanged,before,root}=p;
  const status=await waitReceipt();check('plain-marked-cell-cut-never-clears-rich-content',status==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='TABLE_CUT_REQUIRES_PORTABLE_CLIPBOARD'&&unchanged(before),status+':'+root.dataset.clipboardError);
  p.preferences.set('clipboardMode','formatted',p.f.workspace.scope||'global');p.f.workspace.applyPreferences();await p.focusCell();return {tests:p.tests.slice()};
}
export async function actualLearnMarkedFinish(){
  const p=globalThis.__cepLearnClipboard,{check,adapter,registry,root,api,anchor,table,exactNative,cleared,unchanged,until,client,previous,preferences}=p;
  try{
    const before=p.pin(),pending=registry.execute('document.cut',{route:'proof-command-palette'});
    adapter.transact('Concurrent proof edit',doc=>{doc.blocks.find(b=>b.id===anchor.id).html='Concurrent revision witness';});
    const result=await pending;
    check('marked-cell-async-cut-rejects-changed-revision',result?.ok===false&&result.code==='TABLE_CUT_TARGET_CHANGED'&&p.equal(p.currentTable(),table)&&adapter.workingRevision===before.revision+1,JSON.stringify(result));
    api.renderSurface('main');await p.focusCell();
    // Reestablish the exact column using the real table action, not a stale
    // selection descriptor. The context selection remains owned by the table.
    const cell=root.querySelector('[data-table-cell="'+CSS.escape(p.selectedIds[0])+'"]');
    cell.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',ctrlKey:true,bubbles:true,cancelable:true}));
    root.focus({preventScroll:true});check('marked-cell-reselection-after-revision',p.marked()?.available&&p.marked().ids.length===2);
    p.runPalette('document.cut');check('marked-cell-palette-cut-clears-exact-range',!!await until(cleared)&&await exactNative(true));
    check('marked-cell-palette-cut-undo',adapter.undo().changed===true&&p.equal(p.currentTable(),table));api.renderSurface('main');
    const remark=async()=>{await p.focusCell();const cell=root.querySelector('[data-table-cell="'+CSS.escape(p.selectedIds[0])+'"]');cell.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',ctrlKey:true,bubbles:true,cancelable:true}));root.focus({preventScroll:true});check('marked-cell-context-reselection',p.marked()?.available&&p.marked().ids.length===2);};
    const openBlockMenu=async command=>{const row=root.querySelector('[data-structured-block-id="'+CSS.escape(table.id)+'"]');row.scrollIntoView({block:'center',inline:'nearest'});await p.settle();root.dispatchEvent(new CustomEvent('structured-action-surface-request',{detail:{blockId:table.id,invoker:row}}));const menu=document.querySelector('#blockMenu'),button=menu?.querySelector('[data-menu-cmd="'+command+'"]');check('actual-table-block-menu-'+command,!!button&&!button.disabled&&!menu.hidden&&p.marked()?.available);button.click();};
    await remark();const menuBefore=p.pin();await navigator.clipboard.writeText('menu-copy-independent-witness');await openBlockMenu('copy');check('block-menu-copy-marked-range-not-whole-table',!!await until(exactNative)&&unchanged(menuBefore));
    preferences.set('clipboardMode','plain',p.f.workspace.scope||'global');p.f.workspace.applyPreferences();await remark();const plainMenuBefore=p.pin();p.resetReceipt();await openBlockMenu('cut');
    check('block-menu-plain-cut-rejects-without-clearing',await p.waitReceipt()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='TABLE_CUT_REQUIRES_PORTABLE_CLIPBOARD'&&unchanged(plainMenuBefore));
    api.closeBackdrop(document.querySelector('#blockMenu'),{reason:'explicit'});
    preferences.set('clipboardMode','formatted',p.f.workspace.scope||'global');p.f.workspace.applyPreferences();await remark();p.resetReceipt();await openBlockMenu('cut');
    check('block-menu-cut-exact-shared-owner',!!await until(cleared)&&await exactNative(true));
    check('block-menu-cut-one-undo',adapter.undo().changed===true&&p.equal(p.currentTable(),table));api.renderSurface('main');await remark();
    const cellForActions=root.querySelector('[data-table-cell="'+CSS.escape(p.selectedIds[0])+'"]');cellForActions.focus({preventScroll:true});cellForActions.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
    const contextSearch=await until(()=>document.querySelector('[data-object-context-menu="true"] [data-context-menu-search]'));
    check('actual-table-context-search-reachable',!!contextSearch&&!!contextSearch.getClientRects().length);
    contextSearch.focus({preventScroll:true});contextSearch.value='cut-selection';contextSearch.dispatchEvent(new Event('input',{bubbles:true}));
    const action=await until(()=>[...document.querySelectorAll('[data-object-context-menu="true"] [data-foundation-command="cut-selection"]')].find(button=>!button.disabled&&button.getClientRects().length));
    check('actual-table-context-search-finds-exact-cut',!!action&&action.closest('details')?.open===true&&!action.hidden&&p.marked()?.available);
    check('actual-table-context-cut-available',!!action,JSON.stringify([...document.querySelectorAll('[data-object-context-menu="true"]')].map(el=>({text:el.textContent.slice(0,500),buttons:[...el.querySelectorAll('[data-foundation-command]')].map(b=>({id:b.dataset.foundationCommand,disabled:b.disabled,visible:!!b.getClientRects().length}))}))));p.resetReceipt();action.click();
    check('table-context-cut-exact-shared-owner',!!await until(cleared)&&await exactNative(true));
    const {inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
    const cutIntent=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);let cutToken=cutIntent.portable.source.moveToken;const pre=await client.readRecovery(adapter.identity().id+'::cell-cut::'+cutToken);
    check('cell-cut-official-preimage-custody',pre.ok===true&&p.equal(pre.document.blocks.find(b=>b.id===table.id),table));
    const selectDestination=async(target,index=0)=>{await p.settle();const row=root.querySelector('[data-table-cell="'+CSS.escape(target.children[index].id)+'"]');row.scrollIntoView({block:'center',inline:'nearest'});row.focus({preventScroll:true});row.click();document.getSelection()?.removeAllRanges();check('cell-destination-selected',p.marked()?.available&&p.marked().ids.includes(target.children[index].id));};
    await selectDestination(table,1);const cutState=p.pin(),exchange=await registry.execute('document.paste',{route:'proof-command-palette'});
    const exchanged=p.currentTable(),expected=structuredClone(table),original=table.children;
    expected.children=[1,0,3,2].map((oldIndex,newIndex)=>{const c=structuredClone(original[oldIndex]);c.cell.rowId=original[newIndex].cell.rowId;c.cell.columnId=original[newIndex].cell.columnId;return c;});
    check('cell-move-occupied-target-exact-bijection',exchange?.ok===true&&exchange.move===true&&adapter.workingRevision===cutState.revision+1&&p.equal(exchanged,expected),JSON.stringify({exchange,actual:exchanged,expected}));
    const exchangedReceipt=await client.readRecovery(adapter.identity().id+'::cell-cut-result::'+cutToken);
    check('occupied-cell-exchange-official-result-custody',exchangedReceipt.ok===true&&p.equal(exchangedReceipt.document.blocks,adapter.snapshot().blocks));
    check('occupied-cell-exchange-exact-undo',adapter.undo().changed===true&&p.equal(adapter.snapshot().blocks,cutState.snapshot.blocks));
    check('occupied-cell-cut-exact-undo',adapter.undo().changed===true&&p.equal(p.currentTable(),table));
    api.renderSurface('main');await remark();
    const newCut=await registry.execute('document.cut',{route:'proof-command-palette'});
    check('new-cut-after-exchange-undo',newCut?.ok===true&&cleared()&&await exactNative(true));
    cutToken=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable.source.moveToken;
    check('fresh-cut-token-after-exchange-undo',cutToken!==cutIntent.portable.source.moveToken);
    await selectDestination(p.destination);
    p.runPalette('document.paste');
    const expectedSource=structuredClone(table),expectedDestination=structuredClone(p.destination);
    for(const i of [0,2]){
      const a=expectedSource.children[i],b=expectedDestination.children[i],aCell=structuredClone(a.cell),aChildren=structuredClone(a.children);
      a.children=structuredClone(b.children);a.cell={...structuredClone(b.cell),rowId:aCell.rowId,columnId:aCell.columnId};
      const bCell=structuredClone(b.cell);b.children=aChildren;b.cell={...aCell,rowId:bCell.rowId,columnId:bCell.columnId};
    }
    const moved=()=>p.equal(adapter.findBlockRef(p.destination.id).block,expectedDestination),sourceExchanged=()=>p.equal(p.currentTable(),expectedSource);
    check('cell-cut-paste-moves-original-descendant-identities',!!await until(moved)&&sourceExchanged(),JSON.stringify({error:root.dataset.clipboardError,source:p.currentTable(),destination:adapter.findBlockRef(p.destination.id).block,expectedSource,expectedDestination}));
    const moveReceipt=await client.readRecovery(adapter.identity().id+'::cell-cut-result::'+cutToken);
    check('cell-move-official-result-custody',moveReceipt.ok===true&&p.equal(moveReceipt.document.blocks,adapter.snapshot().blocks));
    await selectDestination(p.copyDestination);const replayBefore=p.pin(),replay=await registry.execute('document.paste',{route:'proof-command-palette'});
    const repeated=adapter.findBlockRef(p.copyDestination.id).block;
    check('cell-settled-repeat-copy-independent',replay?.ok===true&&[0,2].every(i=>repeated.children[i].children[0].id!==table.children[i].children[0].id&&repeated.children[i].children[0].html===table.children[i].children[0].html)&&moved()&&sourceExchanged(),JSON.stringify(replay));
    adapter.undo();p.api.renderSurface('main');check('cell-repeat-copy-undo-exact',p.equal(adapter.snapshot(),replayBefore.snapshot));
    const sourceTable=adapter.findBlockRef(p.destination.id).block;await selectDestination(sourceTable);const sourceCell=root.querySelector('[data-table-cell="'+CSS.escape(sourceTable.children[0].id)+'"]');sourceCell.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',ctrlKey:true,bubbles:true,cancelable:true}));root.focus({preventScroll:true});
    await navigator.clipboard.writeText('cell-copy-duplicate-witness');p.runPalette('document.copy');check('cell-native-copy-not-move',!!await until(async()=>{try{const i=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);return i.nativeCopy&&i.portable.source.cellSelection.tableId===p.destination.id;}catch{return false;}}));
    await selectDestination(p.copyDestination);p.runPalette('document.paste');
    check('cell-copy-paste-creates-independent-descendants',!!await until(()=>{const actual=adapter.findBlockRef(p.copyDestination.id).block;return actual.children[0].children[0].html===sourceTable.children[0].children[0].html&&actual.children[0].children[0].id!==sourceTable.children[0].children[0].id&&actual.children[2].children[0].html===sourceTable.children[2].children[0].html&&actual.children[2].children[0].id!==sourceTable.children[2].children[0].id;})&&p.equal(adapter.findBlockRef(p.destination.id).block,sourceTable),root.dataset.clipboardError||'');
    // Commit a new exact cut and navigate to a fresh actual Learn editor.
    // The next proof phase uses trusted Ctrl+V after remount, not the old owner.
    await selectDestination(sourceTable);const currentSourceCell=root.querySelector('[data-table-cell="'+CSS.escape(sourceTable.children[0].id)+'"]');currentSourceCell.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',ctrlKey:true,bubbles:true,cancelable:true}));root.focus({preventScroll:true});
    check('remount-cut-exact-source-column-marked',p.marked()?.available&&p.equal([...p.marked().ids].sort(),[sourceTable.children[0].id,sourceTable.children[2].id].sort()));
    const nextCut=await registry.execute('document.cut',{route:'proof-command-palette'});
    check('cell-cut-before-remount',nextCut?.ok===true&&!adapter.findBlockRef(sourceTable.children[0].children[0].id)&&!adapter.findBlockRef(sourceTable.children[2].children[0].id),JSON.stringify(nextCut));
    const resumeIntent=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document),resumeToken=resumeIntent.portable.source.moveToken;
    check('cell-cut-remount-token',!!resumeToken&&resumeIntent.portable.source.cellSelection.tableId===sourceTable.id);
    const save=await adapter.commit(),read=await client.readDocument(adapter.identity().id);
    check('actual-learn-cell-cut-durable-readback',save.persisted===true&&read.ok===true&&p.equal(read.document.blocks,adapter.snapshot().blocks));
    return {tests:p.tests.slice(),events:p.events,provider:'ISOLATED_RELEASE_FIXTURE',host:'ACTUAL_LEARN',input:'TRUSTED_WINDOWS_MARKED_COLUMN_CTRL_C_CTRL_X_AND_RENDERED_PALETTE',crossDocumentMove:'NOT_IMPLEMENTED',resume:{documentId:adapter.identity().id,tableId:p.resumeDestination.id,cellId:p.resumeDestination.children[0].id,sourceTableId:sourceTable.id,descendants:[sourceTable.children[0].children[0],sourceTable.children[2].children[0]],token:resumeToken,copyTableId:p.copyDestination.id}};
  }finally{preferences.setMany({autosave:previous.autosave,recoveryEnabled:previous.recoveryEnabled,clipboardMode:previous.clipboardMode,richPaste:previous.richPaste},p.f.workspace.scope||'global');p.f.workspace.applyPreferences();delete globalThis.__cepLearnClipboard;}
}

export async function actualLearnCellResumeSetup(witness){
  const f=window.CEPFoundation,{structured:adapter,api,preferences,persistence:{client}}=f;
  const {stringifyDeepJson}=await import('/foundation/structured/json-text.js'),equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const tests=[],events=[],check=(name,ok,detail='')=>{if(!ok)throw Error('ACTUAL_LEARN_CELL_RESUME:'+name+':'+detail);tests.push(name);};
  const until=async predicate=>{for(let i=0;i<200;i++){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,25));}return false;};
  check('remounted-actual-learn-clean-provider-source',f.consumer==='learn'&&adapter.identity().id===witness.documentId&&!adapter.dirty&&f.persistence.bootstrap.ok);
  const previous=preferences.values();preferences.setMany({autosave:false,recoveryEnabled:false,clipboardMode:'formatted',richPaste:true},f.workspace.scope||'global');f.workspace.applyPreferences();api.setMode('edit');
  const root=document.querySelector('#blockList');
  for(const type of ['keydown','copy','cut','paste'])window.addEventListener(type,event=>{if(type!=='keydown'||['KeyC','KeyX','KeyV'].includes(event.code))events.push({type,trusted:event.isTrusted,code:event.code||null,root:root.contains(event.target),target:event.target?.outerHTML?.slice(0,200)||null});},{capture:true});
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const p={f,adapter,api,preferences,previous,client,root,witness,equal,tests,events,check,until,frame,first:true,copyBefore:adapter.findBlockRef(witness.copyTableId).block};
  p.prepare=async id=>{
   const find=()=>root.querySelector('[data-table-cell="'+CSS.escape(id)+'"]');
   await frame();const initial=find();if(!initial)throw Error('CELL_DESTINATION_NOT_MOUNTED');
   initial.scrollIntoView({block:'center',inline:'nearest'});
   await frame();if(!find()?.isConnected)throw Error('CELL_DESTINATION_NOT_MOUNTED_AFTER_SCROLL');
   p.targetCellId=id;p.targetRevision=adapter.workingRevision;p.gestureStart=events.length;
   let node=find(),bounds=node.getBoundingClientRect(),table=node.closest('[data-structured-table]'),tableRow=table.closest('[data-structured-block-id]');
   const excluded='[data-structured-gap-key],[data-structured-insertion-trigger],[data-structured-block-handle],[data-table-resize],button,input,select,textarea,a,summary,[role=button],[contenteditable=true]';
   const isBody=hit=>!!hit&&hit.closest('[data-table-cell]')===find()&&hit.closest('[data-structured-block-id]')===tableRow&&!hit.closest(excluded);
   const points=[],seen=new Set(),diagnostic=new Set();
   // Layout can still be adjusting after hydration or font replacement.
   // Reacquire the actual cell, and require an unobscured native hit point.
   for(let attempt=0;attempt<24&&!points.length;attempt++){
    await frame();node=find();if(!node?.isConnected)continue;
    bounds=node.getBoundingClientRect();table=node.closest('[data-structured-table]');tableRow=table.closest('[data-structured-block-id]');
    for(const dx of [1,2,4,6,10,14,bounds.width/4,bounds.width/2,bounds.width*3/4,bounds.width-14,bounds.width-6,bounds.width-2,bounds.width-1]){
     for(const dy of [1,2,4,6,10,bounds.height/4,bounds.height/2,bounds.height*3/4,bounds.height-6,bounds.height-2,bounds.height-1]){
      if(dx<=0||dx>=bounds.width||dy<=0||dy>=bounds.height)continue;
      const x=Math.floor(bounds.left+dx),y=Math.floor(bounds.top+dy),key=x+':'+y,hit=document.elementFromPoint(x,y);
      if(hit&&diagnostic.size<12)diagnostic.add(hit.outerHTML.slice(0,180));
      if(!seen.has(key)&&isBody(hit)){seen.add(key);points.push({x,y,direct:hit===node});}
     }
    }
   }
   points.sort((a,b)=>Number(b.direct)-Number(a.direct));
   check('remount-actual-cell-body-hit-target',points.length>0,JSON.stringify({bounds:bounds.toJSON(),hits:[...diagnostic]}));
   p.isBody=isBody;
   return {tests:tests.slice(),points:points.slice(0,32)};
  };
  globalThis.__cepLearnCellResume=p;
  for(const type of ['pointerdown','click'])window.addEventListener(type,event=>{if(root.contains(event.target))events.push({type,trusted:event.isTrusted,cell:event.target.closest?.('[data-table-cell]')?.dataset.tableCell||null,body:p.isBody?.(event.target)===true,target:event.target?.outerHTML?.slice(0,300)||null});},{capture:true});
  return p.prepare(witness.cellId);
}
export async function actualLearnCellResumeCheckHit(point){
 const p=globalThis.__cepLearnCellResume;
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const hit=document.elementFromPoint(point.x,point.y);
 return {eligible:p.isBody(hit),target:hit?.outerHTML?.slice(0,300)||null};
}
export async function actualLearnCellResumePointerReady(){
 const p=globalThis.__cepLearnCellResume,{adapter,root,witness,check,events,preferences,f,api,frame,equal}=p;
 await frame();
 const find=()=>root.querySelector('[data-table-cell="'+CSS.escape(p.targetCellId)+'"]'),node=find(),q={origin:root,target:null};root.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:q}));
 const menu=document.querySelector('#selectionToolbar'),selection=adapter.selectedFragmentIdentity(),presses=events.slice(p.gestureStart).filter(e=>e.type==='pointerdown'&&e.trusted);
 check('trusted-cell-pointer-single-input-owner',presses.length===1&&presses[0].body&&presses[0].cell===p.targetCellId&&node===document.activeElement&&document.hasFocus()&&q.target?.available&&q.target.ids.length===1&&q.target.ids[0]===p.targetCellId&&selection.count===0&&adapter.workingRevision===p.targetRevision&&(!menu||menu.hidden||menu.dataset.selectionKind!=='blocks'),JSON.stringify({events:events.slice(p.gestureStart),active:document.activeElement?.outerHTML?.slice(0,250),selection,marked:q.target?.ids,menuHidden:menu?.hidden,menuKind:menu?.dataset.selectionKind}));
 if(p.first){
  p.first=false;
   const focused=find(),beforeRevision=adapter.workingRevision,beforeBlocks=adapter.snapshot().blocks,oldLines=preferences.values().codeLineNumbers;
   check('remount-initial-cell-focus',focused===document.activeElement&&document.hasFocus(),JSON.stringify({focus:document.hasFocus(),active:document.activeElement?.outerHTML?.slice(0,250),selected:adapter.selectedFragmentIdentity()}));
   check('remount-line-number-preference-admitted',typeof oldLines==='boolean');
   try{
     preferences.setMany({codeLineNumbers:!oldLines},f.workspace.scope||'global');f.workspace.applyPreferences();api.renderSurface('main');await frame();
     const replacement=find();
     check('remount-real-cell-dom-replaced',replacement&&replacement!==focused&&!focused.isConnected);
     const q={origin:root,target:null};root.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:q}));
     check('remount-cell-focus-and-selection-survive-render',replacement===document.activeElement&&document.hasFocus()&&q.target?.available&&q.target.ids.length===1&&q.target.ids[0]===witness.cellId&&adapter.workingRevision===beforeRevision&&equal(adapter.snapshot().blocks,beforeBlocks),JSON.stringify({active:document.activeElement?.outerHTML?.slice(0,250),ids:q.target?.ids}));
   }finally{preferences.setMany({codeLineNumbers:oldLines},f.workspace.scope||'global');f.workspace.applyPreferences();api.renderSurface('main');await frame();}
   check('remount-cell-focus-survives-restored-preference',find()===document.activeElement&&document.hasFocus()&&adapter.workingRevision===beforeRevision);
 }
 delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;
 return {tests:p.tests.slice()};
}
export async function actualLearnCellResumeAfterPaste(){
  const p=globalThis.__cepLearnCellResume,{adapter,root,witness,check,until,equal,events,client}=p;
  check('trusted-Ctrl-V-resumes-committed-cell-cut',!!await until(()=>root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'||root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_FAILED')&&root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&events.some(e=>e.trusted&&e.root&&(e.type==='paste'||e.code==='KeyV')),JSON.stringify({receipt:root.dataset.clipboardReceipt,error:root.dataset.clipboardError,events,active:document.activeElement?.outerHTML?.slice(0,250)}));
  const table=adapter.findBlockRef(witness.tableId).block,source=adapter.findBlockRef(witness.sourceTableId).block;
  check('resumed-cell-move-preserves-exact-descendants-and-cell-addresses',equal(table.children[0].children[0],witness.descendants[0])&&equal(table.children[2].children[0],witness.descendants[1])&&table.children[0].id===witness.cellId&&source.children[0].children[0].html===''&&source.children[2].children[0].html===''&&equal(adapter.findBlockRef(witness.copyTableId).block,p.copyBefore));
  const stored=await client.readRecovery(witness.documentId+'::cell-cut-result::'+witness.token);
  check('remount-move-result-official-readback',stored.ok&&equal(stored.document.blocks,adapter.snapshot().blocks));
  const save=await adapter.commit(),read=await client.readDocument(witness.documentId);
  check('remount-cell-move-durable-provider-save',save.persisted===true&&read.ok===true&&equal(read.document.blocks,adapter.snapshot().blocks));
  p.before={revision:adapter.workingRevision,blocks:adapter.snapshot().blocks};
  return p.prepare(source.children[0].id);
}

export async function actualLearnCellResumeAfterReplay(){
  const p=globalThis.__cepLearnCellResume,{adapter,root,check,until,equal,events,witness}=p;
  check('trusted-remount-cell-settled-repeat-completes',!!await until(()=>root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_EVENT_COMPLETED')&&adapter.workingRevision===p.before.revision+1&&events.filter(e=>e.trusted&&e.root&&e.code==='KeyV').length>=2,JSON.stringify({receipt:root.dataset.clipboardReceipt,error:root.dataset.clipboardError,events}));
  const copied=adapter.findBlockRef(witness.sourceTableId).block,original=adapter.findBlockRef(witness.tableId).block;
  check('remount-repeat-copy-fresh-and-original-preserved',[0,2].every((i,j)=>copied.children[i].children[0].id!==witness.descendants[j].id&&copied.children[i].children[0].html===witness.descendants[j].html&&equal(original.children[i].children[0],witness.descendants[j])));
  adapter.undo();window.CEPFoundation.api.renderSurface('main');check('remount-repeat-copy-undo-exact',equal(adapter.snapshot().blocks,p.before.blocks));
  return p.prepare(witness.cellId);
}
export async function actualLearnFocusedCellCopySetup(){
  const p=globalThis.__cepLearnCellResume,{root,adapter,witness,check,equal}=p,table=adapter.findBlockRef(witness.tableId).block;
  const q={origin:root,target:null};root.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:q}));
  check('focused-cell-exact-column-selected',q.target?.available&&equal([...q.target.ids].sort(),[table.children[0].id,table.children[2].id].sort())&&document.activeElement?.dataset?.tableCell===witness.cellId,JSON.stringify({ids:q.target?.ids,active:document.activeElement?.outerHTML?.slice(0,200)}));
  p.focusedSource=table;p.before={revision:adapter.workingRevision,blocks:adapter.snapshot().blocks};
  delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;
  return {tests:p.tests.slice()};
}
export async function actualLearnFocusedCellAfterCopy(){
  const p=globalThis.__cepLearnCellResume,{adapter,root,check,until,equal,events,witness,focusedSource}=p;
  const {inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
  const intent=await until(async()=>{try{const value=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);return value.nativeCopy&&value.portable.source.cellSelection.tableId===focusedSource.id?value:false;}catch{return false;}});
  check('trusted-focused-cell-Ctrl-C-native-copy',!!intent&&events.some(e=>e.trusted&&e.root&&e.code==='KeyC')&&equal([...intent.portable.source.cellSelection.cellIds].sort(),[focusedSource.children[0].id,focusedSource.children[2].id].sort())&&adapter.workingRevision===p.before.revision&&equal(adapter.snapshot().blocks,p.before.blocks),JSON.stringify({receipt:root.dataset.clipboardReceipt,error:root.dataset.clipboardError,events,active:document.activeElement?.outerHTML?.slice(0,250)}));
  delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;
  return {tests:p.tests.slice()};
}
export async function actualLearnFocusedCellAfterCut(){
  const p=globalThis.__cepLearnCellResume,{adapter,root,check,until,equal,events,witness,focusedSource,client}=p;
  const {inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
  const cleared=()=>{const table=adapter.findBlockRef(witness.tableId).block;return [0,2].every(i=>table.children[i].id===focusedSource.children[i].id&&table.children[i].children[0].html==='')&&[1,3].every(i=>equal(table.children[i],focusedSource.children[i]));};
  check('trusted-focused-cell-Ctrl-X-exact-cut',!!await until(cleared)&&events.some(e=>e.trusted&&e.root&&e.code==='KeyX'),JSON.stringify({receipt:root.dataset.clipboardReceipt,error:root.dataset.clipboardError,events,active:document.activeElement?.outerHTML?.slice(0,250)}));
  const intent=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);
  check('focused-cell-cut-has-exact-provider-custody',intent.nativeMove&&intent.portable.source.cellSelection.tableId===focusedSource.id&&(await client.readRecovery(witness.documentId+'::cell-cut::'+intent.portable.source.moveToken)).ok===true);
  const destination=adapter.findBlockRef(witness.sourceTableId).block;
  return p.prepare(destination.children[0].id);
}
export async function actualLearnFocusedCellFinish(){
  const p=globalThis.__cepLearnCellResume,{adapter,root,check,until,equal,events,witness,focusedSource,client,f,preferences,previous}=p;
  try{
    const moved=()=>[0,2].every(i=>equal(adapter.findBlockRef(witness.sourceTableId).block.children[i].children,focusedSource.children[i].children));
    check('focused-cell-Ctrl-V-completes-second-exact-move',!!await until(moved)&&events.filter(e=>e.trusted&&e.root&&e.code==='KeyV').length>=3,root.dataset.clipboardError||'');
    const save=await adapter.commit(),read=await client.readDocument(witness.documentId);
    check('focused-cell-move-final-durable-readback',save.persisted===true&&read.ok===true&&equal(read.document.blocks,adapter.snapshot().blocks));
    return {tests:p.tests.slice(),events,host:'ACTUAL_LEARN_REMOUNT',provider:'ISOLATED_RELEASE_FIXTURE',processRestart:'NOT_RUN'};
  }finally{preferences.setMany({autosave:previous.autosave,recoveryEnabled:previous.recoveryEnabled,clipboardMode:previous.clipboardMode,richPaste:previous.richPaste},f.workspace.scope||'global');f.workspace.applyPreferences();delete globalThis.__cepLearnCellResume;}
}

/** Actual mounted host parity; UI activation and real Windows clipboard
 * transport, not a synthetic adapter or a claim of trusted key events. */
export async function actualCellClipboardParity({label,adapter,getRoot,render,save,registry,client,check,external=false,cleanup=false}){
  const f=window.CEPFoundation,{createStructuredTable}=await import('/foundation/structured/table.js'),{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),{inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true}),settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const until=async predicate=>{for(let i=0;i<160;i++){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,25));}return false;};
  const verify=(name,ok,detail='')=>check(label+'-cell-'+name,ok,detail);
  const create=()=>createStructuredTable(label+'-cell-proof-'+crypto.randomUUID(),{rows:2,columns:2}),source=create(),copyTarget=create(),moveTarget=create(),replayTarget=create(),htmlTarget=external?create():null,tsvTarget=external?create():null;
  source.children[0].children[0].html='<span style="color:#123456"><mark>Rich selected</mark></span>';
  source.children[0].cell.style={fill:'#ddeeff'};
  source.children[2].children=[{id:crypto.randomUUID(),type:'toggle',title:'Nested cell',titleHtml:'<strong>Nested cell</strong>',open:true,children:[{id:crypto.randomUUID(),type:'paragraph',html:'<em>Nested child</em>'}]}];
  source.children[1].children[0].html='UNSELECTED-'+label;source.children[3].children[0].html='UNCHANGED-'+label;
  const fixtures=[source,copyTarget,moveTarget,replayTarget,htmlTarget,tsvTarget].filter(Boolean),before=adapter.snapshot();
  adapter.transact('Isolated cell host parity fixture',doc=>doc.blocks.push(...fixtures));render();await settle();
  const actual=id=>adapter.findBlockRef(id)?.block;
  const selectedIds=[source.children[0].id,source.children[2].id];
  const marked=()=>{const root=getRoot(),query={origin:root,target:null};root.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:query}));return query.target;};
  const select=async(table,index=0)=>{await settle();const root=getRoot(),node=root?.querySelector('[data-table-cell="'+CSS.escape(table.children[index].id)+'"]');verify('target-mounted',!!node?.isConnected,table.id);node.scrollIntoView({block:'center',inline:'nearest'});node.focus({preventScroll:true});node.click();document.getSelection()?.removeAllRanges();verify('target-marked',marked()?.available&&marked().ids.length===1&&marked().ids[0]===table.children[index].id);return node;};
  const context=async(node,command)=>{
    node.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
    const search=await until(()=>document.querySelector('[data-object-context-menu="true"] [data-context-menu-search]'));verify('context-search-'+command,!!search&&!!search.getClientRects().length);
    search.focus({preventScroll:true});search.value=command;search.dispatchEvent(new Event('input',{bubbles:true}));
    const button=await until(()=>[...document.querySelectorAll('[data-object-context-menu="true"] [data-foundation-command="'+command+'"]')].find(item=>!item.disabled&&item.getClientRects().length));verify('context-action-'+command,!!button&&marked()?.available);
    button.click();
  };
  const selectSource=async()=>{const node=await select(source);await context(node,'select-column');const root=getRoot();root.focus({preventScroll:true});verify('exact-column-selected',equal([...marked().ids].sort(),[...selectedIds].sort()));};
  const native=async()=>inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);
  const selectedCopy=async(move=false)=>{try{const intent=await native(),wire=intent.portable;return (move?intent.nativeMove:intent.nativeCopy)&&wire.source.documentId===adapter.identity().id&&wire.source.cellSelection.tableId===source.id&&equal([...wire.source.cellSelection.cellIds].sort(),[...selectedIds].sort())&&!JSON.stringify(wire.blocks).includes('UNSELECTED-');}catch{return false;}};
  const runPalette=command=>{const root=getRoot();root.focus({preventScroll:true});verify('palette-open-'+command,f.api.openCommandPalette({invoker:root})===true);const button=document.querySelector('#commandBackdrop [data-cmd-item="'+command+'"],#commandBackdrop [data-foundation-command="'+command+'"]');verify('palette-enabled-'+command,!!button&&!button.disabled);button.click();};
  const intact=()=>equal(actual(source.id),source);
  const sourceCleared=()=>{const table=actual(source.id);return equal(table.table,source.table)&&[1,3].every(i=>equal(table.children[i],source.children[i]))&&[0,2].every(i=>table.children[i].id===source.children[i].id&&table.children[i].children.length===1&&table.children[i].children[0].html==='');};
  await selectSource();const copyRevision=adapter.workingRevision;await navigator.clipboard.writeText('independent-cell-copy-witness');runPalette('document.copy');
  verify('native-copy-exact-nonmutating',!!await until(selectedCopy)&&intact()&&adapter.workingRevision===copyRevision);
  const copyNode=await select(copyTarget);await context(copyNode,'paste-selection');
  const copied=()=>{const table=actual(copyTarget.id);return table.children[0].children[0].html===source.children[0].children[0].html&&table.children[0].children[0].id!==source.children[0].children[0].id&&table.children[2].children[0].titleHtml===source.children[2].children[0].titleHtml&&table.children[2].children[0].id!==source.children[2].children[0].id&&table.children[2].children[0].children[0].id!==source.children[2].children[0].children[0].id&&table.children[0].cell.style.fill==='#ddeeff'&&[1,3].every(i=>equal(table.children[i],copyTarget.children[i]));};
  verify('context-paste-independent-rich-copy',!!await until(copied)&&intact(),getRoot().dataset.clipboardError||'');
  const copiedBefore=actual(copyTarget.id);
  await selectSource();const sourceNode=getRoot().querySelector('[data-table-cell="'+CSS.escape(source.children[0].id)+'"]');await context(sourceNode,'cut-selection');
  verify('context-cut-exact-source-contents',!!await until(sourceCleared)&&await selectedCopy(true),getRoot().dataset.clipboardError||'');
  const cut=await native(),token=cut.portable.source.moveToken,pre=await client.readRecovery(adapter.identity().id+'::cell-cut::'+token);
  verify('cut-preimage-official-provider',pre.ok===true&&equal(pre.document.blocks.find(b=>b.id===source.id),source));
  await select(moveTarget);runPalette('document.paste');
  const moved=()=>{const table=actual(moveTarget.id);return [0,2].every(i=>equal(table.children[i].children,source.children[i].children)&&table.children[i].id===moveTarget.children[i].id)&&[1,3].every(i=>equal(table.children[i],moveTarget.children[i]));};
  verify('palette-paste-move-original-identity',!!await until(moved)&&sourceCleared()&&equal(actual(copyTarget.id),copiedBefore),getRoot().dataset.clipboardError||'');
  const result=await client.readRecovery(adapter.identity().id+'::cell-cut-result::'+token);
  verify('move-result-official-provider',result.ok===true&&equal(result.document.blocks,adapter.snapshot().blocks));
  await select(replayTarget);const pinned=adapter.snapshot(),revision=adapter.workingRevision,replay=await registry.execute('document.paste',{route:'proof-command-palette'});
  const repeated=actual(replayTarget.id);
  verify('settled-repeat-cell-copy-fresh-exact',replay?.ok===true&&adapter.workingRevision===revision+1&&[0,2].every(i=>repeated.children[i].children[0].id!==source.children[i].children[0].id&&repeated.children[i].children[0].id!==actual(copyTarget.id).children[i].children[0].id&&repeated.children[i].id===replayTarget.children[i].id)&&repeated.children[0].children[0].html===source.children[0].children[0].html&&repeated.children[2].children[0].titleHtml===source.children[2].children[0].titleHtml&&[1,3].every(i=>equal(repeated.children[i],replayTarget.children[i]))&&moved()&&sourceCleared(),JSON.stringify(replay));
  if(external){
    await select(htmlTarget);
    const html='<table><tbody><tr><td style="background-color:#dceeff"><span style="color:#123456;background-color:#ffff00"><b>Color</b></span></td><td><i>Italic</i></td></tr><tr><td>One</td><td>Two</td></tr></tbody></table>';
    await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([html],{type:'text/html'}),'text/plain':new Blob(['Color\tItalic\nOne\tTwo'],{type:'text/plain'})})]);
    const admitted=await registry.execute('document.paste',{route:'proof-command-palette'}),table=actual(htmlTarget.id);
    const parsed=document.createElement('template');parsed.innerHTML=table.children[0].children[0].html;const color=[...parsed.content.querySelectorAll('[style]')].find(node=>node.style.color==='rgb(18, 52, 86)'&&node.style.backgroundColor==='rgb(255, 255, 0)');
    verify('external-html-actual-system-paste',admitted?.ok===true&&!!color&&!!color.querySelector('strong')&&table.children[0].cell.style.fill==='#dceeff'&&table.children[1].children[0].html.includes('Italic')&&table.children[2].children[0].html.includes('One')&&table.children[3].children[0].html.includes('Two'),JSON.stringify({admitted,first:table.children[0]}));
    await select(tsvTarget);await navigator.clipboard.writeText('A\tB\nC\tD');
    const pasted=await registry.execute('document.paste',{route:'proof-command-palette'});
    verify('external-tsv-actual-system-paste',pasted?.ok===true&&equal(actual(tsvTarget.id).children.map(c=>c.children[0].html),['A','B','C','D']),JSON.stringify(pasted));
  }
  const saved=await save(),read=await client.readDocument(adapter.identity().id);
  verify('durable-provider-readback',saved.persisted===true&&read.ok===true&&equal(read.document.blocks,adapter.snapshot().blocks));
  if(cleanup){const ids=new Set(fixtures.map(table=>table.id));adapter.transact('Restore isolated cell parity fixture',doc=>{doc.blocks=doc.blocks.filter(block=>!ids.has(block.id));});render();const restored=await save();verify('fixture-restored-exactly',restored.persisted===true&&equal(adapter.snapshot().blocks,before.blocks));}
  return true;
}

/** Establish actual focus after the last palette/renderer frame, before one
 * trusted keyboard dispatch. No retry of the key or synthetic column mark. */
export async function actualLearnColumnInputReady(){
  const p=globalThis.__cepLearnClipboard||globalThis.__cepLearnCellResume;
  if(!p)throw Error('LEARN_COLUMN_PROOF_OWNER_MISSING');
  const id=p.selectedIds?.[0]||p.witness?.cellId;
  const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const find=()=>p.root.querySelector('[data-table-cell="'+CSS.escape(id)+'"]');
  let ready=false;
  for(let i=0;i<12;i++){
    await settle();
    const cell=find();if(!cell?.isConnected)continue;
    if(document.activeElement!==cell){cell.scrollIntoView({block:'center',inline:'nearest'});cell.focus({preventScroll:true});document.getSelection()?.removeAllRanges();}
    await settle();
    if(cell===find()&&cell===document.activeElement&&document.hasFocus()){ready=true;break;}
  }
  if(!ready)throw Error('LEARN_COLUMN_FOCUS_PRECONDITION:'+JSON.stringify({id,active:document.activeElement?.outerHTML?.slice(0,300),focus:document.hasFocus()}));
  return {cellId:id,focused:true};
}

/** Provider-bound actual note hosts: committed cross-document cuts are a
 * durable transfer, never an independently reseeded copy. */
export async function actualCrossDocumentClipboardProof({f,managerId,manager,quickId,quick,check}){
  const {api,registry,notesCatalog}=f,client=notesCatalog.client,{createStructuredTable}=await import('/foundation/structured/table.js'),{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),{inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true}),settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const until=async predicate=>{for(let i=0;i<160;i++){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,25));}return false;};
  const verify=(name,ok,detail='')=>check('cross-document-'+name,ok,detail);
  const sourceId=manager.identity().id,targetId=quick.identity().id;
  verify('distinct-provider-bound-note-documents',manager.domainKind==='note-content'&&quick.domainKind==='note-content'&&sourceId!==targetId,JSON.stringify({source:manager.domainKind,target:quick.domainKind}));
  const id=()=>crypto.randomUUID(),fragment={id:id(),type:'toggle',title:'Cross-document move',titleHtml:'<strong>Cross-document move</strong>',open:true,children:[{id:id(),type:'paragraph',html:'<span style="color:#123456"><mark>Exact original child</mark></span>'}]},sourceAnchor={id:id(),type:'paragraph',html:'Source anchor'},targetAnchor={id:id(),type:'paragraph',html:'Target anchor'},table=createStructuredTable(id(),{rows:2,columns:2}),destination=createStructuredTable(id(),{rows:2,columns:2});
  table.children[0].children[0].html='<mark>Cell one</mark>';table.children[2].children[0].html='<strong>Cell two</strong>';table.children[1].children[0].html='Unselected source cell';
  table.children[0].cell.style={fill:'#ddeeff'};
  const {parseTableFormula,tableFormulaExpression}=await import('/foundation/structured/table.js'),{calculateTableValues}=await import('/foundation/structured/table-values.js');
  table.children[2].children[0].html='5';table.children[0].cell.formula=parseTableFormula(table,'=SUM($A$2)');
  destination.children[0].children[0].html='<em>Displaced occupied cell one</em>';destination.children[2].children[0].html='<mark>Displaced occupied cell two</mark>';destination.children[0].cell.style={fill:'#ffddcc'};
  const render=noteId=>{api.syncNoteFromCanonical(noteId);api.renderNotes();};
  manager.transact('Isolated transfer source',doc=>doc.blocks.push(fragment,sourceAnchor,table));render(managerId);
  quick.transact('Isolated transfer destination',doc=>doc.blocks.push(targetAnchor,destination));render(quickId);
  verify('fixture-source-target-saved',(await notesCatalog.save(managerId)).persisted===true&&(await notesCatalog.save(quickId)).persisted===true);
  const root=noteId=>document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor');
  const select=async(noteId,adapter,blockId)=>{
    await settle();const host=root(noteId),row=host?.querySelector('[data-structured-block-id="'+CSS.escape(blockId)+'"]');
    verify('actual-host-target-mounted',!!row?.isConnected&&!host.closest('[hidden],[inert]'),JSON.stringify({noteId,blockId,host:!!host}));
    host.dispatchEvent(new Event('structured-clear-table-selections'));document.getSelection()?.removeAllRanges();adapter.selectBlocks([blockId]);row.scrollIntoView({block:'center',inline:'nearest'});host.focus({preventScroll:true});await settle();
    verify('actual-host-target-focus',document.activeElement===host&&adapter.selectedFragmentIdentity().blockIds.includes(blockId),JSON.stringify({noteId,active:document.activeElement?.outerHTML?.slice(0,200)}));
  };
  const mark=async(noteId,table,index=0,column=false)=>{
    await settle();const host=root(noteId),node=host?.querySelector('[data-table-cell="'+CSS.escape(table.children[index].id)+'"]');
    verify('actual-cell-target-mounted',!!node?.isConnected);
    node.scrollIntoView({block:'center',inline:'nearest'});node.focus({preventScroll:true});node.click();document.getSelection()?.removeAllRanges();
    if(column)node.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',ctrlKey:true,bubbles:true,cancelable:true}));
    const detail={origin:host,target:null};host.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail}));
    const expected=column?[table.children[0].id,table.children[2].id]:[table.children[index].id];
    verify('actual-cell-target-marked',detail.target?.available&&equal([...detail.target.ids].sort(),expected.sort()));
    host.focus({preventScroll:true});
  };
  const native=async()=>inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);
  const execute=command=>registry.execute(command,{route:'proof-command-palette'});
  const palettePaste=async(noteId)=>{
    const host=root(noteId);verify('actual-palette-open',api.openCommandPalette({invoker:host})===true);
    const button=document.querySelector('#commandBackdrop [data-foundation-command="document.paste"]');verify('actual-palette-paste-enabled',!!button&&!button.disabled);button.click();
  };
  const pin=adapter=>({revision:adapter.workingRevision,document:adapter.snapshot()});
  const unchanged=(adapter,before)=>adapter.workingRevision===before.revision&&equal(adapter.snapshot(),before.document);
  await select(managerId,manager,fragment.id);const cut=await execute('document.cut'),token=(await native()).portable?.source?.moveToken;
  verify('real-native-cut-not-copy',cut?.ok===true&&!!token&&!manager.findBlockRef(fragment.id));
  // A normal cross-document move settles the exact pending source cut and
  // the destination's independent edit, using the same placement as copy.
  quick.transact('Unrelated dirty destination',doc=>{doc.blocks.find(b=>b.id===targetAnchor.id).html='Unsaved destination edit';});render(quickId);
  await select(quickId,quick,targetAnchor.id);
  const portable=(await native()).portable,ref=quick.findBlockRef(targetAnchor.id);
  const originalRequest=client.request.bind(client),moveTransport={writes:0,reconciliations:0,input:null,first:null,recovered:null};
  let moved;const moveStarted=performance.now();
  try{
    client.request=async(method,path,input,...rest)=>{
      const reply=await originalRequest(method,path,input,...rest);
      if(method==='POST'&&path==='/v1/persistence/cross-document-move'){
        if(input.reconcileOnly){moveTransport.reconciliations++;moveTransport.recovered=reply;return reply;}
        moveTransport.writes++;moveTransport.input=structuredClone(input);moveTransport.first=reply;
        if(reply.ok===true)return {ok:false,httpStatus:0,code:'RUNTIME_UNAVAILABLE'};
      }
      return reply;
    };
    moved=await quick.pastePortableRich(portable,{kind:'gap',parentId:null,index:ref.index+1,depth:ref.depth},{mode:'edit',inlinePlacement:{blockId:targetAnchor.id,prefix:'Unsaved ',suffix:'destination edit'}});
  }finally{client.request=originalRequest;}
  verify('cross-move-lost-ack-exactly-one-write',moveTransport.writes===1&&moveTransport.reconciliations===1&&moveTransport.first?.ok===true&&moveTransport.recovered?.reconciled===true&&moveTransport.recovered.committedRevision===moveTransport.first.committedRevision&&moveTransport.recovered.digest===moveTransport.first.digest&&moved?.providerCommitted===true,JSON.stringify(moveTransport));
  const badIntent=await client.request('POST','/v1/persistence/cross-document-move',{...moveTransport.input,target:{...moveTransport.input.target,index:moveTransport.input.target.index+1},reconcileOnly:true});
  verify('cross-move-reconcile-different-placement-denied',badIntent?.ok===false&&badIntent.code==='STRUCTURED_MOVE_RECONCILIATION_MISMATCH',JSON.stringify(badIntent));
  const rawReplay=await client.request('POST','/v1/persistence/cross-document-move',moveTransport.input);
  verify('cross-move-raw-provider-replay-denied',rawReplay?.ok===false&&rawReplay.code==='STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED',JSON.stringify(rawReplay));
  verify('cross-move-bounded-extra-request',moveTransport.writes===1&&moveTransport.reconciliations===1);
  const moveObservedMs=performance.now()-moveStarted;
  render(quickId);
  verify('cross-move-dirty-source-and-target-inline',moved?.providerCommitted===true&&!manager.dirty&&!quick.dirty&&!manager.findBlockRef(fragment.id)&&equal(quick.findBlockRef(fragment.id)?.block,fragment),JSON.stringify(moved));
  const placed=quick.snapshot().blocks,at=placed.findIndex(b=>b.id===fragment.id);
  verify('cross-move-inline-exact-placement',placed[at-1]?.id===targetAnchor.id&&placed[at-1]?.html==='Unsaved '&&placed[at+1]?.html==='destination edit'&&placed[at+1]?.id!==targetAnchor.id);
  const sourceRead=await client.readDocument(sourceId),targetRead=await client.readDocument(targetId),receipt=await client.readRecovery(sourceId+'::cut-result::'+token);
  verify('atomic-provider-destination-and-source-receipt',receipt.ok===true&&receipt.reason.startsWith('cep.structured.cross-move.result.v1:')&&equal(targetRead.document.blocks,quick.snapshot().blocks)&&equal(sourceRead.document.blocks,manager.snapshot().blocks)&&equal(targetRead.document.blocks.find(b=>b.id===fragment.id),fragment));
  const original=await client.readRecovery(sourceId+'::cut::'+token),sourcePin=pin(manager),undo=manager.transactionOwner.undo();
  verify('source-local-history-cannot-resurrect-moved-identity',undo?.ok===false&&undo.code==='STRUCTURED_TRANSFER_IDENTITY_OWNED_ELSEWHERE'&&unchanged(manager,sourcePin),JSON.stringify({ok:undo?.ok,code:undo?.code,status:undo?.status}));
  const restore=await manager.persistence.restorePersistedRecoveryAsWorking(original.recovery_id);
  verify('source-persisted-recovery-cannot-resurrect-moved-identity',restore.ok===false&&restore.status==='STRUCTURED_TRANSFER_IDENTITY_OWNED_ELSEWHERE'&&unchanged(manager,sourcePin),JSON.stringify(restore));
  const resurrection={...original.document,revision:sourceRead.revisionId};
  const illegal=await client.request('POST','/v1/persistence/save',{operation:'EXPLICIT_SAVE',requestId:id(),document:resurrection,context:{documentId:sourceId,expectedRevision:sourceRead.revisionId,workingRevision:manager.workingRevision+1}});
  verify('provider-rejects-stale-client-source-resurrection',illegal?.ok===false&&illegal.code==='STRUCTURED_TRANSFER_IDENTITY_OWNED_ELSEWHERE',JSON.stringify(illegal));
  const illegalDraft=await client.request('POST','/v1/persistence/autosave',{operation:'AUTOSAVE_DRAFT_ONLY',document:resurrection,context:{documentId:sourceId,baseRevisionId:sourceRead.revisionId,workingRevision:manager.workingRevision+1,dirty:true}});
  verify('provider-rejects-source-draft-resurrection',illegalDraft?.ok===false&&illegalDraft.code==='STRUCTURED_TRANSFER_IDENTITY_OWNED_ELSEWHERE',JSON.stringify(illegalDraft));
  // Coordinated history is the canonical command, while direct one-sided
  // traversal stays fenced. Both live Notes owners and both provider heads
  // must move together, including an uncertain transport response.
  const initialTarget=await client.request('GET','/v1/persistence/revision?'+new URLSearchParams({documentId:targetId,revisionId:moveTransport.input.targetRevision}));
  verify('paired-history-initial-target-witness',initialTarget.ok===true);
  const rawTarget=quick.transactionOwner.undo();
  verify('paired-history-raw-target-traversal-fenced',rawTarget.ok===false&&rawTarget.code==='STRUCTURED_COORDINATED_HISTORY_REQUIRED');
  manager.transact('Newer unrelated source edit',doc=>{doc.blocks.find(b=>b.id===sourceAnchor.id).html='Newer dirty source';});
  const beforeDirty=pin(manager),beforeTarget=pin(quick),blockedHistory=await quick.executeSharedCommand('history.undo',{mode:'edit'});
  verify('paired-history-newer-dirty-participant-fenced',!blockedHistory.ok&&blockedHistory.code==='STRUCTURED_CROSS_HISTORY_PARTICIPANT_DIRTY_OR_STALE'&&unchanged(manager,beforeDirty)&&unchanged(quick,beforeTarget),JSON.stringify(blockedHistory));
  verify('paired-history-normal-local-undo-precedes-boundary',manager.undo().changed===true&&!manager.dirty);
  let historyInput=null,writes=0,reconciles=0,undone;
  try{
    client.request=async(method,path,input,...rest)=>{
      const reply=await originalRequest(method,path,input,...rest);
      if(method==='POST'&&path==='/v1/persistence/cross-document-history'){
        if(input.reconcileOnly){reconciles++;return reply;}
        historyInput=structuredClone(input);writes++;if(reply.ok)return {ok:false,httpStatus:0,code:'RUNTIME_UNAVAILABLE'};
      }
      return reply;
    };
    undone=await quick.executeSharedCommand('history.undo',{mode:'edit'});
  }finally{client.request=originalRequest;}
  verify('paired-history-lost-ack-exactly-one-write',undone.ok===true&&undone.reconciled===true&&writes===1&&reconciles===1,JSON.stringify(undone));
  const readPair=async()=>Promise.all([client.readDocument(sourceId),client.readDocument(targetId)]);
  let pair=await readPair();
  verify('paired-history-undo-exact-live-and-provider',equal(manager.snapshot().blocks,original.document.blocks)&&equal(quick.snapshot().blocks,initialTarget.document.blocks)&&equal(pair[0].document.blocks,manager.snapshot().blocks)&&equal(pair[1].document.blocks,quick.snapshot().blocks)&&!manager.dirty&&!quick.dirty&&pair[0].revisionId===undone.source.revisionId&&pair[1].revisionId===undone.target.revisionId,JSON.stringify({source:pair[0].revisionId,target:pair[1].revisionId,receipt:undone.coordinatedHistory}));
  const replay=await client.request('POST','/v1/persistence/cross-document-history',{...historyInput,action:'redo',reconcileOnly:true});
  verify('paired-history-conflicting-replay-denied',!replay.ok&&replay.code==='STRUCTURED_CROSS_HISTORY_REPLAY_CONFLICT');
  const redone=await manager.executeSharedCommand('history.redo',{mode:'edit'});
  pair=await readPair();
  verify('paired-history-redo-from-source-exact',redone.ok===true&&equal(pair[0].document.blocks,sourceRead.document.blocks)&&equal(pair[1].document.blocks,targetRead.document.blocks)&&equal(manager.snapshot().blocks,pair[0].document.blocks)&&equal(quick.snapshot().blocks,pair[1].document.blocks)&&!manager.dirty&&!quick.dirty,JSON.stringify(redone.coordinatedHistory||redone.code));
  const priorHistory=await client.request('POST','/v1/persistence/cross-document-history',{...historyInput,reconcileOnly:true});
  verify('paired-history-old-replay-cannot-traverse-newer-state',priorHistory.ok===false&&priorHistory.code==='STRUCTURED_CROSS_HISTORY_RESULT_NOT_FOUND');
  // Both the write acknowledgement and first read-only reconciliation can
  // disappear. Only one active retry may resolve the retained intent.
  const retainedSource=pin(manager),retainedTarget=pin(quick);
  let deferredInput=null,deferredWrites=0,deferredReads=0,retryEntered,releaseRetry;
  const entered=new Promise(resolve=>{retryEntered=resolve;}),released=new Promise(resolve=>{releaseRetry=resolve;});
  let deferred,recoveredDeferred,duplicateDeferred;
  try{
    client.request=async(method,path,input,...rest)=>{
      if(method==='POST'&&path==='/v1/persistence/cross-document-history'){
        if(!input.reconcileOnly){
          deferredWrites++;deferredInput=structuredClone(input);
          const result=await originalRequest(method,path,input,...rest);
          return result.ok?{ok:false,httpStatus:0,code:'RUNTIME_UNAVAILABLE'}:result;
        }
        deferredReads++;
        if(deferredReads===1)return {ok:false,httpStatus:0,code:'RUNTIME_UNAVAILABLE'};
        const result=await originalRequest(method,path,input,...rest);
        retryEntered();await released;return result;
      }
      return originalRequest(method,path,input,...rest);
    };
    deferred=await manager.executeSharedCommand('history.undo',{mode:'edit'});
    verify('paired-history-double-unavailable-retains-both-live-states',!deferred.ok&&deferred.reconciliationRequired===true&&deferredWrites===1&&deferredReads===1&&unchanged(manager,retainedSource)&&unchanged(quick,retainedTarget),JSON.stringify(deferred));
    const retry=quick.executeSharedCommand('history.undo',{mode:'edit'});
    await Promise.race([entered,new Promise((_,reject)=>setTimeout(()=>reject(Error('COORDINATED_RETRY_NOT_ENTERED')),3000))]);
    try{duplicateDeferred=await manager.executeSharedCommand('history.undo',{mode:'edit'});}
    finally{releaseRetry();}
    recoveredDeferred=await retry;
    verify('paired-history-single-active-reconciliation',duplicateDeferred?.ok===false&&duplicateDeferred.code==='STRUCTURED_MOVE_IN_FLIGHT'&&deferredReads===2&&deferredWrites===1,JSON.stringify({duplicateDeferred,deferredReads,deferredWrites}));
    const resolvedPair=await readPair();
    verify('paired-history-retained-intent-reconciles-exactly-once',recoveredDeferred?.ok===true&&recoveredDeferred.reconciled===true&&recoveredDeferred.requestId===deferredInput.requestId&&equal(resolvedPair[0].document.blocks,original.document.blocks)&&equal(resolvedPair[1].document.blocks,initialTarget.document.blocks)&&equal(manager.snapshot().blocks,resolvedPair[0].document.blocks)&&equal(quick.snapshot().blocks,resolvedPair[1].document.blocks)&&!manager.dirty&&!quick.dirty,JSON.stringify(recoveredDeferred?.code||recoveredDeferred?.coordinatedHistory));
  }finally{releaseRetry();client.request=originalRequest;}
  const afterDeferred=await quick.executeSharedCommand('history.redo',{mode:'edit'}),deferredPair=await readPair();
  verify('paired-history-redo-after-deferred-reconciliation',afterDeferred.ok===true&&equal(deferredPair[0].document.blocks,sourceRead.document.blocks)&&equal(deferredPair[1].document.blocks,targetRead.document.blocks),JSON.stringify(afterDeferred.code||afterDeferred.coordinatedHistory));
  render(managerId);render(quickId);
  const assertRepeat=async(noteId,owner,anchorId)=>{
    await select(noteId,owner,anchorId);const old=owner.snapshot(),result=await execute('document.paste'),copy=owner.findBlockRef(result?.inserted?.[0])?.block;
    verify('cross-move-settled-repeat-copy-fresh',result?.ok===true&&copy?.id!==fragment.id&&copy?.children[0].id!==fragment.children[0].id&&copy?.children[0].html===fragment.children[0].html&&equal(quick.findBlockRef(fragment.id)?.block,fragment)&&!manager.findBlockRef(fragment.id),JSON.stringify(result));
    owner.undo();render(noteId);verify('cross-move-repeat-undo-exact',equal(owner.snapshot().blocks,old.blocks));
  };
  await assertRepeat(managerId,manager,sourceAnchor.id);await assertRepeat(quickId,quick,targetAnchor.id);
  verify('cross-move-replay-does-not-change-custody',equal((await client.readDocument(targetId)).document.blocks,targetRead.document.blocks)&&equal((await client.readDocument(sourceId)).document.blocks,sourceRead.document.blocks));
  // Move selected cell contents between the same actual note owners. Cells,
  // axes and the unselected source content keep their original identities.
  await mark(managerId,table,0,true);const cellCut=await execute('document.cut'),cellToken=(await native()).portable?.source?.moveToken;
  verify('cross-cell-native-cut-custody',cellCut?.ok===true&&!!cellToken&&[0,2].every(i=>manager.findBlockRef(table.id).block.children[i].children[0].html==='')&&equal(manager.findBlockRef(table.id).block.children[1],table.children[1]));
  verify('cross-cell-source-cut-committed',(await notesCatalog.save(managerId)).persisted===true);
  await mark(quickId,destination);await palettePaste(quickId);
  const cellsMoved=()=>[0,2].every(i=>equal(quick.findBlockRef(destination.id).block.children[i].children,table.children[i].children)&&quick.findBlockRef(destination.id).block.children[i].id===destination.children[i].id);
  verify('cross-cell-palette-moves-original-contents',!!await until(()=>cellsMoved()&&!quick.dirty)&&equal(quick.findBlockRef(destination.id).block.children[1],destination.children[1])&&quick.findBlockRef(destination.id).block.children[0].cell.style.fill==='#ddeeff',root(quickId)?.dataset.clipboardError||'');
  const reverseIds=[0,2].map(i=>destination.children[i].children[0].id),reverseMoved=()=>[0,2].every(i=>equal(manager.findBlockRef(table.id).block.children[i].children,destination.children[i].children)&&manager.findBlockRef(table.id).block.children[i].id===table.children[i].id);
  const exchanged=await readPair(),exchangeSourceCustody=await client.request('GET','/v1/persistence/transfer-custody?'+new URLSearchParams({documentId:sourceId})),exchangeTargetCustody=await client.request('GET','/v1/persistence/transfer-custody?'+new URLSearchParams({documentId:targetId}));
  verify('occupied-cell-exchange-both-provider-forests',reverseMoved()&&manager.findBlockRef(table.id).block.children[0].cell.style.fill==='#ffddcc'&&equal(exchanged[0].document.blocks,manager.snapshot().blocks)&&equal(exchanged[1].document.blocks,quick.snapshot().blocks)&&!manager.dirty&&!quick.dirty&&reverseIds.every(id=>!exchangeSourceCustody.lockedIds.includes(id)&&exchangeTargetCustody.lockedIds.includes(id)),JSON.stringify({reverse:reverseMoved(),source:manager.findBlockRef(table.id).block,sourceCustody:exchangeSourceCustody,targetCustody:exchangeTargetCustody}));
  const movedFormula=quick.findBlockRef(destination.id).block,originalFormula=table.children[0].cell.formula;
  verify('cross-cell-formula-reference-rebound',equal(movedFormula.children[0].cell.formula.references,[destination.children[2].id])&&equal(movedFormula.children[0].cell.formula.referenceModes,originalFormula.referenceModes)&&calculateTableValues(movedFormula,b=>b.html||'').get(destination.children[0].id)?.value===5&&tableFormulaExpression(movedFormula,movedFormula.children[0].cell.formula)==='=SUM($A$2)',JSON.stringify(movedFormula.children[0].cell.formula));
  const cellReceipt=await client.readRecovery(sourceId+'::cell-cut-result::'+cellToken);
  verify('cross-cell-official-one-use-receipt',cellReceipt.ok===true&&cellReceipt.reason.startsWith('cep.structured.cross-move.result.v1:')&&equal((await client.readDocument(targetId)).document.blocks,quick.snapshot().blocks));
  const cellUndo=await quick.executeSharedCommand('history.undo',{mode:'edit'}),cellUndoPair=await readPair();
  verify('paired-cell-history-exact-undo',cellUndo.ok===true&&equal(manager.findBlockRef(table.id).block,table)&&equal(quick.findBlockRef(destination.id).block,destination)&&equal(cellUndoPair[0].document.blocks,manager.snapshot().blocks)&&equal(cellUndoPair[1].document.blocks,quick.snapshot().blocks),JSON.stringify(cellUndo.code||cellUndo.coordinatedHistory));
  const cellRedo=await manager.executeSharedCommand('history.redo',{mode:'edit'}),cellRedoPair=await readPair();
  verify('paired-cell-history-exact-redo',cellRedo.ok===true&&cellsMoved()&&reverseMoved()&&equal(cellRedoPair[0].document.blocks,manager.snapshot().blocks)&&equal(cellRedoPair[1].document.blocks,quick.snapshot().blocks)&&!manager.dirty&&!quick.dirty,JSON.stringify(cellRedo.code||cellRedo.coordinatedHistory));
  render(managerId);render(quickId);
  // Exercise a compatible formula-bearing gap across provider-bound documents.
  const gapSource=createStructuredTable(id(),{rows:3,columns:2}),gapDest=createStructuredTable(id(),{rows:3,columns:2});
  gapSource.children.forEach((cell,i)=>cell.children[0].html=String(i+1));gapDest.children.forEach((cell,i)=>cell.children[0].html=String(10+i));
  gapSource.children[0].cell.formula=parseTableFormula(gapSource,'=SUM($A$2)');
  manager.transact('Cross gap source fixture',doc=>doc.blocks.push(gapSource));quick.transact('Cross gap destination fixture',doc=>doc.blocks.push(gapDest));render(managerId);render(quickId);
  verify('cross-gap-fixtures-committed',(await notesCatalog.save(managerId)).persisted===true&&(await notesCatalog.save(quickId)).persisted===true);
  const beforeGap=await readPair();
  const markScope=async(noteId,table,cellId)=>{await settle();const host=root(noteId),node=host.querySelector('[data-table-cell="'+CSS.escape(cellId)+'"]');node.scrollIntoView({block:'nearest',inline:'nearest'});const detail={tableId:table.id,cellId};host.dispatchEvent(new CustomEvent('structured-select-cell-scope',{detail}));verify('cross-gap-mounted-selection',detail.handled===true);return node;};
  const gFirst=await markScope(managerId,gapSource,gapSource.children[0].id);
  gFirst.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',code:'ArrowDown',shiftKey:true,bubbles:true,cancelable:true}));
  const gapMark={origin:root(managerId),target:null};root(managerId).dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:gapMark}));verify('cross-gap-two-cell-selection',equal([...gapMark.target.ids],[gapSource.children[0].id,gapSource.children[2].id]));
  verify('cross-gap-native-cut',(await execute('document.cut'))?.ok===true);
  verify('cross-gap-cut-provider-commit',(await notesCatalog.save(managerId)).persisted===true);
  const gTarget=await markScope(quickId,gapDest,gapDest.children[0].id);
  gTarget.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',code:'F10',shiftKey:true,bubbles:true,cancelable:true}));await settle();
  const gapMenu=document.querySelector('[data-object-context-menu=true]'),gapButton=gapMenu?.querySelector('[data-foundation-command="paste-row-after"]');verify('cross-gap-context-command-enabled',!!gapButton&&!gapButton.disabled);
  const group=gapButton.closest('details');if(group&&!group.open)group.querySelector('summary').click();gapButton.scrollIntoView({block:'nearest'});gapButton.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));await settle();
  const indicator=document.querySelector('.shared-drop-indicator'),edge=gTarget.getBoundingClientRect().bottom;verify('cross-gap-preview-at-actual-edge',!!indicator&&indicator.dataset.dropOrientation==='horizontal'&&Math.abs(indicator.getBoundingClientRect().top-edge)<=4);
  gapButton.click();
  verify('cross-gap-provider-settlement',!!await until(()=>quick.findBlockRef(gapDest.id).block.table.rows.length===5&&!manager.dirty&&!quick.dirty),root(quickId)?.dataset.clipboardError||'');
  const gs=manager.findBlockRef(gapSource.id).block,gd=quick.findBlockRef(gapDest.id).block,gCells=gd.children,gFormula=gCells[2],gRef=gCells[4],values=calculateTableValues(gd,b=>b.html||'');
  verify('cross-gap-closed-source-and-preserved-unaffected',equal(gs.children.filter((_,i)=>i%2===0).map(c=>c.children[0].html),['5','',''])&&equal(gs.children.filter((_,i)=>i%2===1),gapSource.children.filter((_,i)=>i%2===1))&&equal(gs.table,gapSource.table));
  verify('cross-gap-exact-placement-formula-and-identities',gCells[0].id===gapDest.children[0].id&&gCells[6].id===gapDest.children[2].id&&gCells[8].id===gapDest.children[4].id&&gFormula.children[0].id===gapSource.children[0].children[0].id&&gRef.children[0].id===gapSource.children[2].children[0].id&&equal(gFormula.cell.formula.references,[gRef.id])&&values.get(gFormula.id)?.value===3&&tableFormulaExpression(gd,gFormula.cell.formula)==='=SUM($A$3)',JSON.stringify(gd));
  const gapAfter=await readPair();
  verify('cross-gap-exact-provider-readback',equal(gapAfter[0].document.blocks,manager.snapshot().blocks)&&equal(gapAfter[1].document.blocks,quick.snapshot().blocks));
  const gapUndo=await quick.executeSharedCommand('history.undo',{mode:'edit'}),gapUndoPair=await readPair();
  verify('cross-gap-paired-undo-exact',gapUndo.ok===true&&equal(gapUndoPair[0].document.blocks,beforeGap[0].document.blocks)&&equal(gapUndoPair[1].document.blocks,beforeGap[1].document.blocks),JSON.stringify(gapUndo));
  const gapRedo=await manager.executeSharedCommand('history.redo',{mode:'edit'}),gapRedoPair=await readPair();
  verify('cross-gap-paired-redo-exact',gapRedo.ok===true&&equal(gapRedoPair[0].document.blocks,gapAfter[0].document.blocks)&&equal(gapRedoPair[1].document.blocks,gapAfter[1].document.blocks),JSON.stringify(gapRedo));
  render(managerId);render(quickId);
  const staleReplay=await client.request('POST','/v1/persistence/cross-document-move',{...moveTransport.input,reconcileOnly:true});
  verify('cross-move-reconciliation-advanced-revision-denied',staleReplay?.ok===false&&staleReplay.code==='STRUCTURED_MOVE_RECONCILIATION_STALE',JSON.stringify(staleReplay));
  console.log('PERF_CROSS_MOVE_RECONCILIATION '+JSON.stringify({observedMs:moveObservedMs,mutationRequests:moveTransport.writes,readOnlyReconciliations:moveTransport.reconciliations}));
  // Moving the block back changes custody rather than permanently banning an
  // identity from its former document.
  await select(quickId,quick,fragment.id);verify('move-back-cut',(await execute('document.cut'))?.ok===true);
  verify('move-back-source-commit',(await notesCatalog.save(quickId)).persisted===true);
  await select(managerId,manager,sourceAnchor.id);const back=await execute('document.paste');
  verify('move-back-reassigns-original-identity',back?.ok===true&&!manager.dirty&&equal(manager.findBlockRef(fragment.id)?.block,fragment)&&!quick.findBlockRef(fragment.id),JSON.stringify(back));
  const sourceCustody=await client.request('GET','/v1/persistence/transfer-custody?'+new URLSearchParams({documentId:sourceId})),targetCustody=await client.request('GET','/v1/persistence/transfer-custody?'+new URLSearchParams({documentId:targetId}));
  verify('lineage-custody-reassigned',sourceCustody.ok&&targetCustody.ok&&!sourceCustody.lockedIds.includes(fragment.id)&&targetCustody.lockedIds.includes(fragment.id)&&sourceCustody.lockedIds.includes(table.children[0].children[0].id));
  // Explicit reference-containing source is not silently moved with broken
  // anchors. Its exact cut recovery remains available.
  const reference={id:id(),type:'reference',html:'Reference custody witness'};
  manager.transact('Isolated reference transfer negative',doc=>doc.blocks.push(reference));render(managerId);verify('reference-fixture-save',(await notesCatalog.save(managerId)).persisted===true);
  await select(managerId,manager,reference.id);verify('reference-cut-recoverable',(await execute('document.cut'))?.ok===true);
  const referenceToken=(await native()).portable.source.moveToken;
  verify('reference-cut-save',(await notesCatalog.save(managerId)).persisted===true);
  await select(quickId,quick,targetAnchor.id);const beforeRef=pin(quick),blocked=await execute('document.paste');
  verify('unresolved-reference-move-fails-closed',blocked?.ok===false&&blocked.code==='STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED'&&unchanged(quick,beforeRef),JSON.stringify(blocked));
  const recovered=await manager.persistence.restorePersistedRecoveryAsWorking(sourceId+'::cut::'+referenceToken);
  verify('rejected-reference-cut-recovery-restores-original',recovered.ok===true&&equal(manager.findBlockRef(reference.id)?.block,reference));
  verify('reference-restored-provider-save',(await notesCatalog.save(managerId)).persisted===true);

  // Independent eligible domains: official Library, actual Quick Notes,
  // and locally authored Learn. Reuse the same provider and clipboard owner.
  const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js'),{bindStructuredPersistence}=await import('/adapters/structured-documents.js'),{createLocalLearnSource}=await import('/adapters/learn-working-source.js'),{writeSystemClipboard}=await import('/foundation/global/system-clipboard.js');
  const crossFragment={id:id(),type:'toggle',title:'Cross-host move',titleHtml:'<strong>Cross-host move</strong>',open:true,children:[{id:id(),type:'paragraph',html:'<mark>Preserve original identity and styling</mark>'}]};
  const libSeed={id:'cep-cross-host-'+id(),revision:'r1',title:'Cross-host fixture',blocks:[crossFragment,{id:id(),type:'paragraph',html:'Library anchor'}]};
  const libBoot=await client.bootstrap(libSeed,{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_CROSS_HOST_MOVE_PROOF'}});
  const learnCreate=await createLocalLearnSource(client,{title:'Cross-host local practice',intentId:id()}),learnRead=await client.readDocument(learnCreate.documentId);
  verify('cross-host-authorable-provider-sources',libBoot.ok&&libBoot.created&&learnCreate.persisted&&learnRead.ok);
  const makeOwner=(domainKind,document)=>{const a=new StructuredDocumentDomainAdapter({owner:'CrossHostProof',domainKind,document});bindStructuredPersistence(a,client,{autosavePreference:()=>false,recoveryPreference:()=>false});return a;};
  const lib=makeOwner('library',libBoot.document),learn=makeOwner('learn',learnRead.document);
  const nativeCut=async(owner,blockId)=>{owner.selectBlocks([blockId]);const projected=owner.projectSystemClipboard({document,clipboardMode:'formatted'}),prepared=owner.clipboardOwner.prepareSystemCut(projected),transport=await writeSystemClipboard(prepared);await owner.clipboardOwner.completeSystemCut(prepared,transport,{mode:'edit'});return (await native()).portable;};
  const cutLib=await nativeCut(lib,crossFragment.id);
  verify('cross-host-real-native-library-cut',cutLib.source.domainKind==='library'&&cutLib.source.moveToken&&!lib.findBlockRef(crossFragment.id));
  await select(quickId,quick,targetAnchor.id);
  const beforeCross=pin(quick),forged={...cutLib,source:{...cutLib.source,domainKind:'learn'}};
  let rejection='';try{await quick.pastePortableRich(forged,0,{mode:'edit'});}catch(e){rejection=e.code||e.message;}
  verify('cross-host-forged-source-domain-denied',rejection==='STRUCTURED_MOVE_PAYLOAD_MISMATCH'&&unchanged(quick,beforeCross),rejection);
  const crossStart=performance.now(),crossMoved=await execute('document.paste'),crossMs=performance.now()-crossStart;
  verify('actual-quick-paste-library-cut',crossMoved?.ok===true&&equal(quick.findBlockRef(crossFragment.id)?.block,crossFragment)&&!lib.findBlockRef(crossFragment.id),JSON.stringify(crossMoved));
  verify('cross-host-library-note-provider-readback',equal((await client.readDocument(libSeed.id)).document.blocks,lib.snapshot().blocks)&&equal((await client.readDocument(targetId)).document.blocks,quick.snapshot().blocks));
  const learnedBefore=learn.snapshot(),copy=await learn.pastePortableRich(cutLib,1,{mode:'edit',reuseSettledMove:true});
  verify('cross-host-settled-copy-independent-identities',copy.inserted[0]!==crossFragment.id&&equal(learn.findBlockRef(copy.inserted[0]).block.children[0].html,crossFragment.children[0].html)&&learn.findBlockRef(copy.inserted[0]).block.children[0].id!==crossFragment.children[0].id);
  verify('cross-host-copy-undo',learn.undo().changed===true&&equal(learn.snapshot().blocks,learnedBefore.blocks));
  await select(quickId,quick,crossFragment.id);verify('cross-host-note-cut',(await execute('document.cut')).ok===true);
  const cutNote=(await native()).portable;
  const movedLearn=await learn.pastePortableRich(cutNote,1,{mode:'edit'});
  verify('cross-host-note-to-learn-original-identities',movedLearn.providerCommitted===true&&equal(learn.findBlockRef(crossFragment.id)?.block,crossFragment)&&!quick.findBlockRef(crossFragment.id));
  const cutLearn=await nativeCut(learn,crossFragment.id),backLib=await lib.pastePortableRich(cutLearn,0,{mode:'edit'});
  verify('cross-host-learn-to-library-original-identities',backLib.providerCommitted===true&&equal(lib.findBlockRef(crossFragment.id)?.block,crossFragment)&&!learn.findBlockRef(crossFragment.id));
  verify('cross-host-all-provider-readback-exact',equal((await client.readDocument(libSeed.id)).document.blocks,lib.snapshot().blocks)&&equal((await client.readDocument(targetId)).document.blocks,quick.snapshot().blocks)&&equal((await client.readDocument(learnCreate.documentId)).document.blocks,learn.snapshot().blocks));
  console.log('PERF_CROSS_HOST_MOVE '+JSON.stringify({observedMs:crossMs,scope:'ACTUAL_QUICK_HOST_SINGLE_MOVE_INCLUDING_PROVIDER_NOT_INPUT_TO_PAINT'}));
  return true;
}

/** Real Chrome digest Worker proof, not a simulated worker or provider. */
export async function actualWorkingFingerprintProof(){
 const {captureSharedWorkingSnapshot,captureDomainWorkingSnapshot,domainWorkingSnapshotFingerprint,domainWorkingSnapshotDigest}=await import('/adapters/persistence/working-snapshot.js');
 const tests=[],check=(name,ok)=>{if(!ok)throw Error('WORKING_FINGERPRINT_CHROME:'+name);tests.push(name);};
 check('actual-worker-available',typeof Worker==='function');
 const text='Arabic: \u0627\u0644\u0639\u0631\u0628\u064a\u0629; emoji: \ud83d\ude80; '+Array.from({length:16384},(_,i)=>'record-'+i).join('|');
 const input={z:text,a:{id:'exact',count:7}},snapshot=captureSharedWorkingSnapshot(input,{cacheCanonical:false});
 const exact=JSON.stringify({a:{count:7,id:'exact'},z:text}),bytes=new TextEncoder().encode(exact);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
 const first=domainWorkingSnapshotFingerprint(snapshot),second=domainWorkingSnapshotFingerprint(snapshot);
 check('immutable-fingerprint-reused',first===second);
 input.a.count=8;input.z='mutated';
 const receipt=await first;
 check('exact-independent-worker-digest-and-utf8-length',receipt.digest===digest&&receipt.logicalBytes===bytes.byteLength);
 check('cached-fingerprint-receipt-immutable',Object.isFrozen(receipt)&&!Reflect.set(receipt,'digest','0'.repeat(64))&&(await domainWorkingSnapshotFingerprint(snapshot)).digest===digest);
 check('digest-wrapper-preserves-wire-identity',await domainWorkingSnapshotDigest(snapshot)===digest);
 const cached=captureDomainWorkingSnapshot({z:text,a:{id:'exact',count:7}});
 const fromBytes=await domainWorkingSnapshotFingerprint(cached);
 check('known-canonical-byte-worker-route',fromBytes.digest===digest&&fromBytes.logicalBytes===bytes.byteLength);
 check('mutable-input-not-cached',(await domainWorkingSnapshotFingerprint(input)).digest!==digest);
 return {tests,logicalBytes:receipt.logicalBytes,route:'ACTUAL_CHROME_WORKER'};
}

/** Real browser, actual selection/tree kernels, isolated synthetic document. */
export async function actualSparseSelectionIndexProof(){
 const {StructuredSelectionKernel}=await import('/foundation/structured/selection-kernel.js'),{STRUCTURED_TREE_KERNEL}=await import('/foundation/structured.js');
 const tests=[],check=(name,ok)=>{if(!ok)throw Error('SPARSE_SELECTION:'+name);tests.push(name);},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const blocks=Array.from({length:100000},(_,i)=>({id:'s'+i,type:'paragraph',html:''}));
 blocks[50000]={id:'s50000',type:'toggle',title:'Parent',open:false,children:[{id:'nested-a',type:'paragraph',html:''},{id:'nested-b',type:'paragraph',html:''}]};
 let document=Object.freeze({id:'sparse-proof',revision:'1',blocks}),kernel=new StructuredSelectionKernel({readDocument:()=>document,treeKernel:STRUCTURED_TREE_KERNEL,immutableSnapshots:true});
 const index=kernel._index(document),rows=index.rows;
 function oracle(ids){const wanted=new Set(ids),roots=[],covered=[],raw=[];let end=0;for(const row of rows){if(wanted.has(row.id)){raw.push(row.id);if(row.index>=end){roots.push(row.id);end=row.end;}}if(row.index<end)covered.push(row.id);}return {blockIds:roots,coveredBlockIds:covered,rawBlockIds:raw};}
 for(const ids of [[],['s99999'],['nested-b','s50000','nested-a','s5'],['missing','s3','s3'],Array.from({length:20000},(_,i)=>'s'+i)]){
  check('exact-normalize-'+ids.length,same(kernel._normalize(ids,document),oracle(ids)));
 }
 let accesses=0;index.rows=new Proxy(rows,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))accesses++;return Reflect.get(target,key,receiver);}});
 const {collectStructuredCutRoots}=await import('/foundation/structured/clipboard-placement.js');
 const cutIds=Array.from({length:50000},(_,i)=>'s'+(99999-i*2));let rootVisits=0;
 const counted={findRef:(...args)=>STRUCTURED_TREE_KERNEL.findRef(...args),walk:(input,visit)=>STRUCTURED_TREE_KERNEL.walk(input,(block,context)=>{rootVisits++;return visit(block,context);})};
 const cutStart=performance.now(),cutRoots=collectStructuredCutRoots(blocks,cutIds,counted),cutRootMs=performance.now()-cutStart;
 check('bulk-cut-roots-exact-ordered-one-walk',cutRoots?.length===cutIds.length&&cutRoots.every((b,i)=>b.id===cutIds[i])&&rootVisits<=100002);
 check('bulk-cut-roots-invalid-denied',collectStructuredCutRoots(blocks,['s1','s1'],counted)===null&&collectStructuredCutRoots(blocks,['s1','missing'],counted)===null);
 const start=performance.now();
 for(let i=0;i<30;i++){kernel.select(['s99999']);kernel.descriptor();kernel.clear();}
 const sparseMs=performance.now()-start;
 check('warm-sparse-no-full-row-scan',accesses<1000);
 index.rows=rows;
 const range=kernel.selectRange('nested-b','s50000');
 check('backward-range-exact',range.range.direction==='backward'&&same(range.blockIds,['s50000'])&&same(range.coveredBlockIds,['s50000','nested-a','nested-b']));
 const bookmark=kernel.bookmark();
 document=Object.freeze({id:'sparse-proof',revision:'2',blocks:[{id:'s50000',type:'toggle',title:'Parent',open:false,children:[{id:'nested-a',type:'paragraph',html:''}]}]});
 const repaired=kernel.projectBookmark(bookmark);
 check('stale-range-repaired-on-replacement',same(repaired.blockIds,['s50000'])&&same(repaired.coveredBlockIds,['s50000','nested-a'])&&!repaired.range.rawBlockIds.includes('nested-b'));
 document=Object.freeze({id:'other-document',revision:'1',blocks:[{id:'s50000',type:'paragraph',html:''}]});
 check('cross-document-selection-cleared',kernel.descriptor().count===0);
 return {tests,rows:rows.length,warmCycles:30,numericRowReads:accesses,sparseMs,bulkCutRootMs:cutRootMs,bulkCutRoots:cutIds.length,scope:'ACTUAL_CHROME_KERNEL_SYNTHETIC_DOCUMENT_NOT_GUI_LATENCY'};
}

/** Actual emitted Visualize owner plus isolated official working-state provider.
 * This is a domain/codec proof in Chrome, not a mounted Visualize gesture proof. */
export async function actualVisualizeCrossViewCopyProof(){
 const {VisualizeDomainAdapter}=await import('/adapters/visualize/domain.js'),{DomainWorkingStateClient,sameDomainWorkingSnapshots}=await import('/adapters/persistence/domain-state-client.js'),{spatialClipboardSession,recordSpatialClipboardMutation,reconcileSpatialClipboard,spatialClipboardIntent}=await import('/foundation/spatial/clipboard-session.js');
 const tests=[],check=(name,ok,detail='')=>{if(!ok)throw Error('VISUALIZE_CROSS_VIEW_COPY:'+name+':'+detail);tests.push(name);};
 const equal=sameDomainWorkingSnapshots,stateId='isolated-visualize-cross-view-'+crypto.randomUUID(),domain=new VisualizeDomainAdapter({workingStateId:stateId,representations:[
  {representationId:'tree-a',label:'Tree A',x:24,y:36,views:['TREE'],canonicalRef:{objectId:'canonical-witness'},presentationState:{localTreeParentId:'',viewAppearance:{TREE:{iconKey:'',displayType:'Tree authored'},GRAPH:{iconKey:'',displayType:'Hidden appearance'}}}},
  {representationId:'tree-b',label:'Tree B',x:180,y:50,views:['TREE'],presentationState:{localTreeParentId:'tree-a'}},
  {representationId:'path-target',label:'Path target',x:40,y:60,views:['PATH']},
  {representationId:'graph-target',label:'Graph target',x:150,y:80,views:['GRAPH']},
  {representationId:'canvas-target',label:'Canvas target',x:15,y:15,views:['CANVAS']}
 ]});
 check('tree-initial-appearance-projected',domain.activateView('TREE').ok);
 domain.model.collections=[{id:'tree-group',name:'Tree collection',color:'#64748b',description:'Exact view-local group',nodeIds:['tree-a','tree-b'],boundsMode:'MANUAL_BOUNDS',bounds:{x:0,y:0,width:340,height:180}}];
 check('tree-local-relation-created',domain.linkWorkingRepresentations({source:'tree-a',target:'tree-b',type:'connects',label:'Local relation',mode:'TREE'}).ok);
 const original=structuredClone(domain.representationProjection('TREE').representations),originalGroups=structuredClone(domain.model.collections),originalEdges=structuredClone(domain.relationProjection('TREE'));
 const issued=domain.captureTypedTransfer([{kind:'collection',id:'tree-group'}]);check('exact-owned-fragment',issued.ok&&issued.fragment.nodes.length===2&&issued.fragment.edges.length===1);
 const fragment=issued.fragment,originalFragment=structuredClone(fragment),intentToken=domain.canonicalInvariantSnapshot();
 check('path-active',domain.activateView('PATH').ok);const pathBefore=domain.workingState(),unissued=domain.transferTypedSelection({fragment:structuredClone(fragment),intent:'copy'});
 check('unissued-foreign-view-fragment-denied',!unissued.ok&&unissued.code==='VISUALIZE_CLIPBOARD_STALE'&&equal(pathBefore,domain.workingState()));
 const unsafeMove=domain.transferTypedSelection({fragment:structuredClone(fragment),intent:'cut'});
 check('unissued-cross-view-cut-fails-closed',!unsafeMove.ok&&unsafeMove.code==='VISUALIZE_CLIPBOARD_STALE'&&equal(pathBefore,domain.workingState()));
 const first=domain.transferTypedSelection({fragment,intent:'copy',destinationRefs:[{kind:'node',id:'path-target'}]});
 check('path-copy-fresh-identities',first.ok&&first.representationIds.length===2&&first.representationIds.every(id=>!['tree-a','tree-b'].includes(id)),JSON.stringify(first));
 check('path-order-complete-exact',equal(domain.workingPathProjection().map(row=>row.representationId),[...first.representationIds,'path-target']));
 const pathGroup=domain.model.collections.find(g=>g.id===first.collectionId);
 check('path-local-group-and-edge-remapped',pathGroup?.id!==originalGroups[0].id&&equal(pathGroup.nodeIds,first.representationIds)&&domain.relationProjection('PATH').some(e=>e.id!==originalEdges[0].id&&e.source===first.idMap['tree-a']&&e.target===first.idMap['tree-b']&&e.label==='Local relation'));
 const pathCopy=domain.representationRecord(first.idMap['tree-a']);
 check('copy-source-appearance-and-canonical-reference',equal(pathCopy.views,['PATH'])&&pathCopy.canonicalRef.objectId==='canonical-witness'&&pathCopy.presentationState.displayType==='Tree authored'&&!pathCopy.presentationState.viewAppearance?.GRAPH);
 check('copy-one-history-unit',domain.undoPresentation().ok&&domain.view('PATH').representationIds().length===1&&domain.redoPresentation().ok&&domain.view('PATH').representationIds().length===3);
 check('tree-source-restored-exact',domain.activateView('TREE').ok&&equal(domain.representationProjection('TREE').representations,original)&&equal(domain.model.collections,originalGroups)&&equal(domain.relationProjection('TREE'),originalEdges));
 check('graph-active',domain.activateView('GRAPH').ok);const graphCopy=domain.transferTypedSelection({fragment,intent:'copy',destinationRefs:[{kind:'node',id:'graph-target'}],position:{x:500,y:450}});
 check('repeat-copy-cross-view-fresh-independent',graphCopy.ok&&graphCopy.representationIds.every(id=>!first.representationIds.includes(id))&&domain.representationRecord(graphCopy.idMap['tree-a']).x===500&&domain.representationRecord(graphCopy.idMap['tree-a']).y===450&&equal(domain.view('PATH').representationIds().sort(),[...first.representationIds,'path-target'].sort()));
 const beforeTamper=domain.workingState();fragment.nodes[0].label='Tampered';const tampered=domain.transferTypedSelection({fragment,intent:'copy'});fragment.nodes[0].label=originalFragment.nodes[0].label;
 check('tampered-capture-denied',!tampered.ok&&tampered.code==='VISUALIZE_CLIPBOARD_PAYLOAD_CHANGED'&&equal(beforeTamper,domain.workingState()));
 check('canvas-active',domain.activateView('CANVAS').ok);const secondCanvas=domain.createWorkingRepresentation({label:'Canvas neighbor',position:{x:100,y:100}});check('canvas-object-created',secondCanvas.ok);
 const canvasLink=domain.createCanvasOnlyLink({sourceRepresentationId:'canvas-target',targetRepresentationId:secondCanvas.representationId});
 check('canvas-only-link-created',canvasLink.ok,JSON.stringify(canvasLink));
 const local=domain.captureTypedTransfer([{kind:'node',id:'canvas-target'},{kind:'node',id:secondCanvas.representationId}]);check('canvas-only-fragment-issued',local.ok&&local.fragment.edges.length===1);
 check('tree-return',domain.activateView('TREE').ok);const deniedBefore=domain.workingState(),denied=domain.transferTypedSelection({fragment:local.fragment,intent:'copy'});
 check('incompatible-connector-denied-without-loss',!denied.ok&&denied.code==='VISUALIZE_CLIPBOARD_CONNECTOR_INCOMPATIBLE'&&equal(deniedBefore,domain.workingState()));
 // Model state includes all views, so a failed save can be reconciled in
 // another active view of the same map without repeating a copy.
 const workingClient=new DomainWorkingStateClient('visualize');domain.persistence=workingClient;await workingClient.read(stateId);
 const session=spatialClipboardSession(domain,'visualize'),capture={fragment,intent:'copy'};session.capture=capture;
 const result=domain.transferTypedSelection({fragment,intent:'copy'});check('copy-before-provider-reconciliation',result.ok);
 const scope=JSON.stringify([domain.activeMapId]);recordSpatialClipboardMutation(capture,'copy',result,scope);
 const failed=await reconcileSpatialClipboard(capture,scope,async()=>({ok:false,code:'INJECTED_ACK_UNAVAILABLE'}));
 check('unconfirmed-copy-stays-pending',failed.persistencePending===true&&capture.pending.result===result);
 check('switch-view-during-pending-save',domain.activateView('GRAPH').ok);
 const receipt=await reconcileSpatialClipboard(capture,scope,()=>domain.saveWorking(),()=>JSON.stringify([domain.activeMapId])===scope);
 check('same-map-other-view-reconciles-one-copy',receipt.ok&&receipt.receipt.persisted&&capture.pending===null&&spatialClipboardIntent(capture)==='copy',JSON.stringify(receipt).slice(0,800));
 const read=await workingClient.read(stateId,null,'COMMITTED',true);
 check('official-provider-exact-readback',read.ok&&equal(read.payload,domain.workingState()),JSON.stringify({ok:read.ok,revision:read.revision}));
 const reopened=new VisualizeDomainAdapter({workingStateId:stateId});reopened.restoreWorkingState(read.payload);
 check('reopen-graph-and-path-independent',equal(reopened.view('GRAPH').representationIds().sort(),domain.view('GRAPH').representationIds().sort())&&reopened.activateView('PATH').ok&&equal(reopened.workingPathProjection().map(r=>r.representationId),[...first.representationIds,'path-target']));
 check('reopen-source-collection-and-geometry',reopened.activateView('TREE').ok&&original.every(r=>equal(reopened.representationRecord(r.representationId),r))&&equal(reopened.model.collections.find(g=>g.id==='tree-group'),originalGroups[0]));
 check('canonical-provider-truth-unchanged',equal(domain.canonicalInvariantSnapshot(),intentToken));
 return {tests,provider:'ISOLATED_WINDOWS_HTTP_SQLITE',scope:'ACTUAL_CHROME_DOMAIN_AND_PERSISTENCE_NOT_MOUNTED_VISUALIZE_UI',stateId,revision:read.revision};
}
