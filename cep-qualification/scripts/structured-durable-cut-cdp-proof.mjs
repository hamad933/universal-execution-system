// Durable structured cut recovery through the production persistence binding.
// The original Windows operational database is never used by this proof.
export async function durableCutProofSetup(){
  const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js');
  const {UnifiedEditor}=await import('/foundation/structured/unified-editor.js');
  const {StructuredSurfaceHost}=await import('/foundation/structured/surface-host.js');
  const {SemanticCommandBus}=await import('/foundation/global/commands.js');
  const {GlobalInputKeymapOwner}=await import('/foundation/global/input-keymap.js');
  const {bindStructuredPersistence}=await import('/adapters/structured-documents.js');
  const {createLocalPersistenceClient}=await import('/adapters/persistence/local-persistence-client.js');
  const {createStructuredTable,tableIdentities}=await import('/foundation/structured/table.js');
  const {stringifyDeepJson,verifyStoredDocumentDigest}=await import('/foundation/structured/json-text.js');
  const {CEP_STRUCTURED_CLIPBOARD_MIME:mime}=await import('/foundation/structured/clipboard-owner.js');
  const tests=[],events=[],check=(name,ok,detail='')=>{if(!ok)throw Error('DURABLE_CUT_REGRESSION:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const table=createStructuredTable('durable-table',{rows:2,columns:2});table.children[0].children[0].html='<mark>original cell</mark>';table.table.headerRows=[table.table.rows[0].id];
  const baseline={id:'cep-durable-cut-'+crypto.randomUUID(),revision:'r1',title:'Durable cut proof',blocks:[{id:'before',type:'paragraph',html:'Before'},{id:'cut-root',type:'toggle',title:'\u0639\u0631\u0628\u064a English',titleHtml:'<strong>\u0639\u0631\u0628\u064a English</strong>',open:true,children:[{id:'cut-child',type:'paragraph',html:'<span style="color:#123456">body</span>'},table]},{id:'after',type:'paragraph',html:'After'}]};
  const client=createLocalPersistenceClient(),boot=await client.bootstrap(baseline,{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_DURABLE_CUT_PROOF'}});
  check('provider-bootstrap',boot.ok===true&&boot.created===true);
  const create=document=>{const adapter=new StructuredDocumentDomainAdapter({owner:'DurableCutProof',domainKind:'library',document});bindStructuredPersistence(adapter,client,{autosavePreference:()=>false,recoveryPreference:()=>false});return adapter;};
  const mount=adapter=>{const commands=new SemanticCommandBus(),globalInputKeymapOwner=new GlobalInputKeymapOwner({commands});const host=new StructuredSurfaceHost({adapter,commands,globalInputKeymapOwner,mode:'edit'});const shell=document.createElement('section'),root=document.createElement('div'),title=document.createElement('div');shell.style.cssText='position:fixed;inset:20px;z-index:999999;background:white;overflow:auto;';shell.append(title,root);document.body.append(shell);const editor=new UnifiedEditor(adapter,{surface:{mode:'edit'},editor:{}},{root,title,canonicalHost:host,preferences:()=>({richPaste:true,clipboardMode:'formatted'})});editor.render();for(const type of ['copy','cut','paste'])root.addEventListener(type,event=>events.push({type,trusted:event.isTrusted}),{capture:true});return {host,shell,root,editor};};
  const adapter=create(boot.document),view=mount(adapter),{host,root,editor}=view;
  const select=(id)=>{document.getSelection()?.removeAllRanges();adapter.selectBlocks([id]);root.focus({preventScroll:true});host._syncSelectionPresentation(root);delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;};
  const wait=async()=>{for(let i=0;i<160;i++){const r=root.dataset.clipboardReceipt;if(r&&r!=='SYSTEM_CLIPBOARD_PENDING'&&r!=='SYSTEM_CLIPBOARD_WRITTEN')return r;await new Promise(r=>setTimeout(r,25));}return 'NO_FINAL_RECEIPT';};
  const dispatchCut=()=>root.dispatchEvent(new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()}));
  const getNative=async()=>{const item=(await navigator.clipboard.read()).find(i=>i.types.includes('web '+mime));return item?JSON.parse(await(await item.getType('web '+mime)).text()):null;};
  const list=async()=>{const response=await client.listRecovery(adapter.identity().id);if(!response.ok)throw Error('RECOVERY_LIST_FAILED');return response.recovery;};
  // Unsaved unrelated source edits are part of the exact pre-cut recovery.
  adapter.updateBlock('before',{html:'Before <em>unsaved edit</em>'});editor.render();
  const before=adapter.snapshot(),revision=adapter.workingRevision,originalCapture=client.captureRecovery.bind(client);
  const noChange=()=>adapter.workingRevision===revision&&equal(adapter.snapshot(),before);
  const originalList=await list();check('automatic-recovery-disabled-no-checkpoint',originalList.length===0);
  try{
    client.captureRecovery=async()=>({ok:false,code:'INJECTED_DURABLE_RECOVERY_FAILURE'});
    select('cut-root');dispatchCut();check('provider-recovery-failure-no-delete',await wait()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='INJECTED_DURABLE_RECOVERY_FAILURE'&&noChange(),root.dataset.clipboardError);
    client.captureRecovery=async()=>({ok:true,operation:'RECOVERY_POINT_ONLY',documentId:before.id,recoveryId:'wrong-recovery',digest:'0'.repeat(64)});
    select('cut-root');dispatchCut();check('unverified-custody-no-delete',await wait()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='STRUCTURED_CUT_RECOVERY_UNCONFIRMED'&&noChange(),root.dataset.clipboardError);
    let release,entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
    client.captureRecovery=async(...args)=>{const receipt=await originalCapture(...args);entered(receipt);await gate;return receipt;};
    select('cut-root');dispatchCut();const held=await ready;
    check('real-provider-checkpoint-before-source-removal',held.ok===true&&root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_PENDING'&&noChange());
    const checkpoint=await client.readRecovery(held.recoveryId);
    check('exact-before-cut-recovery-bytes',checkpoint.ok===true&&equal(checkpoint.document,before)&&await verifyStoredDocumentDigest({document:checkpoint.document,digest:checkpoint.content_sha256})==='MATCH');
    // Same revision, same document, but changed structural selection.
    select('after');root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';release();
    check('selection-change-during-provider-capture-no-delete',await wait()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='STRUCTURED_CUT_TARGET_CHANGED'&&noChange(),root.dataset.clipboardError);
    const stale=await adapter.persistence.restorePersistedRecoveryAsWorking(held.recoveryId);
    check('cancelled-cut-checkpoint-cannot-overwrite-current',stale.ok===false&&stale.status==='CUT_RECOVERY_POST_CUT_STATE_CHANGED'&&noChange(),JSON.stringify(stale));
    // Same document identity and working revision after a leave/return are
    // not authorization for a stale destructive menu.
    let release2,entered2;const ready2=new Promise(r=>entered2=r),gate2=new Promise(r=>release2=r);
    client.captureRecovery=async(...args)=>{const receipt=await originalCapture(...args);entered2(receipt);await gate2;return receipt;};
    select('cut-root');dispatchCut();await ready2;
    adapter.activateExternalDocument({id:'unrelated-local-document',revision:'r1',title:'Unrelated',blocks:[{id:'other',type:'paragraph',html:'untouched'}]});adapter.activateExternalDocument(before);release2();
    check('leave-return-invalidates-pending-cut',await wait()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='STRUCTURED_CUT_TARGET_CHANGED'&&noChange(),root.dataset.clipboardError);
  }finally{client.captureRecovery=originalCapture;}
  select('cut-root');
  globalThis.__cepDurableCut={tests,events,check,equal,client,adapter,view,select,wait,getNative,list,before,revision,create,mount,tableIdentities};
  return {ready:true,tests:tests.slice()};
}
export async function durableCutProofAfterCut(){
  const p=globalThis.__cepDurableCut,{check,equal,client,adapter,view,wait,getNative,list,before,revision,events}=p,{root}=view;
  const status=await wait(),native=await getNative(),recoveryId=before.id+'::cut::'+native?.source?.moveToken;
  check('trusted-structural-cut-after-durable-ack',events.some(e=>e.type==='cut'&&e.trusted)&&status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&!adapter.findBlockRef('cut-root')&&adapter.workingRevision===revision+1,status+':'+root.dataset.clipboardError);
  const record=await client.readRecovery(recoveryId);
  check('cut-token-bound-persisted-preimage',record.ok===true&&record.document_id===before.id&&equal(record.document,before)&&record.recovery_id===recoveryId);
  check('durable-cut-recovery-listed-even-preference-off',(await list()).some(row=>row.recovery_id===recoveryId));
  const saved=await adapter.commit(),read=await client.readDocument(before.id);
  check('cut-committed-to-isolated-provider',saved.persisted===true&&read.ok===true&&read.revisionId===saved.committedRevision&&read.document.blocks.map(b=>b.id).join(',')==='before,after'&&read.document.blocks[0].html===before.blocks[0].html);
  check('cut-recovery-base-is-historical-after-save',record.base_revision_id!==read.revisionId);
  view.editor.dispose();view.shell.remove();p.recoveryId=recoveryId;p.native=native;p.cutDocument=read.document;
  const reopened=p.create(read.document);p.reopened=reopened;
  // New durable resume must reject tampered wire, not silently copy it.
  const tampered=structuredClone(native);tampered.blocks[0].title='tampered';
  let failure;try{await reopened.pastePortableRich(tampered,1,{mode:'edit'});}catch(e){failure=e.code||e.message;}
  check('tampered-clipboard-move-not-replayed-on-remount',failure==='STRUCTURED_MOVE_PAYLOAD_MISMATCH'&&equal(reopened.snapshot(),read.document),failure);
  const beforeRestore=reopened.snapshot(),r=reopened.workingRevision;
  const foreign=p.create({id:'unrelated-recovery-target',revision:'r1',title:'Foreign',blocks:[{id:'foreign',type:'paragraph',html:'foreign'}]});
  const rejected=await foreign.persistence.restorePersistedRecoveryAsWorking(recoveryId);
  check('recovery-rejects-foreign-document',rejected.ok===false&&rejected.status==='RECOVERY_DOCUMENT_MISMATCH'&&foreign.snapshot().blocks[0].id==='foreign',JSON.stringify(rejected));
  reopened.updateBlock('after',{html:'Unrelated newer edit'});
  const newer=reopened.snapshot(),nr=reopened.workingRevision;
  const stale=await reopened.persistence.restorePersistedRecoveryAsWorking(recoveryId);
  check('historical-cut-recovery-preserves-newer-edit',stale.ok===false&&stale.status==='CUT_RECOVERY_POST_CUT_STATE_CHANGED'&&reopened.workingRevision===nr&&equal(reopened.snapshot(),newer),JSON.stringify(stale));
  reopened.undo();check('undo-only-newer-edit-restores-cut-state',equal(reopened.snapshot(),beforeRestore));
  const restored=await reopened.persistence.restorePersistedRecoveryAsWorking(recoveryId);
  check('recover-after-remount-and-cut-commit',restored.ok===true&&restored.dirty===true&&equal(reopened.snapshot().blocks,before.blocks),JSON.stringify(restored?.status));
  const moved=reopened.findBlockRef('cut-root').block;
  check('restored-tree-exact-descendant-and-axis-identities',equal(moved,before.blocks[1])&&p.tableIdentities(moved.children[1]).every((id,i)=>id===p.tableIdentities(before.blocks[1].children[1])[i]));
  const rr=reopened.workingRevision,again=await reopened.persistence.restorePersistedRecoveryAsWorking(recoveryId);
  check('repeated-recovery-no-duplicate',again.ok===false&&again.status==='CUT_RECOVERY_POST_CUT_STATE_CHANGED'&&reopened.workingRevision===rr&&equal(reopened.snapshot().blocks,before.blocks),JSON.stringify(again?.status));
  const final=await reopened.commit(),reread=await client.readDocument(before.id);
  check('recovered-source-exact-durable-readback',final.persisted===true&&reread.ok===true&&reread.revisionId===final.committedRevision&&equal(reread.document.blocks,before.blocks));
  p.view=p.mount(reopened);
  return {ready:true,tests:p.tests.slice()};
}
export async function durableCutProofFinish(){
  const p=globalThis.__cepDurableCut,{check,equal,client,reopened,view,before,events}=p,{host,root,editor,shell}=view;
  const {createUnifiedEditorActions}=await import('/foundation/structured/unified-editor.js');
  const {TransientFocusOwner}=await import('/foundation/global/transient-focus.js');
  const prefs={richPaste:true,clipboardMode:'formatted'},actions=createUnifiedEditorActions({preferences:{values:()=>prefs},transientOwner:new TransientFocusOwner({document}),getEditors:()=>[editor]});
  const open=async id=>{document.getSelection()?.removeAllRanges();reopened.selectBlocks([id]);root.focus({preventScroll:true});host._syncSelectionPresentation(root);const row=root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]');row.scrollIntoView({block:'center',inline:'nearest'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));check('durable-contextual-toolbar-opens',actions.openStructuredActionSurface({host,blockId:id,invoker:row,root,multi:true})===true);const menu=document.querySelector('#selectionToolbar'),button=menu?.querySelector('[data-selected-command="cut"]');if(!button||button.disabled||menu.hidden)throw Error('DURABLE_CUT_TOOLBAR_UNAVAILABLE');return {menu,button};};
  const originalCapture=client.captureRecovery.bind(client);
  try{
    let release,entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
    client.captureRecovery=async(...args)=>{const receipt=await originalCapture(...args);entered(receipt);await gate;return receipt;};
    const old=reopened.snapshot(),r=reopened.workingRevision;const first=await open('cut-root');first.button.click();await ready;
    check('contextual-cut-waits-for-durable-checkpoint',reopened.workingRevision===r&&equal(reopened.snapshot(),old));
    first.menu.hidden=true;release();
    for(let i=0;i<160&&root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_PENDING';i++)await new Promise(r=>setTimeout(r,25));
    check('dismissed-contextual-cut-no-delete',root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='STRUCTURED_CUT_TARGET_CHANGED'&&reopened.workingRevision===r&&equal(reopened.snapshot(),old),root.dataset.clipboardError);
    client.captureRecovery=originalCapture;
    const second=await open('cut-root');second.button.click();
    for(let i=0;i<160&&root.dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&root.dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_FAILED';i++)await new Promise(r=>setTimeout(r,25));
    check('contextual-cut-real-bound-provider-route',root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&!reopened.findBlockRef('cut-root')&&reopened.workingRevision===r+1,root.dataset.clipboardError);
    const records=(await client.listRecovery(before.id)).recovery;
    check('contextual-cut-has-durable-preimage',records.filter(row=>row.recovery_id.startsWith(before.id+'::cut::')).length>=5);
    reopened.undo();editor.render();check('same-session-cut-undo-still-exact',equal(reopened.snapshot().blocks,before.blocks));
    return {tests:p.tests.slice(),events,provider:'ISOLATED_RELEASE_FIXTURE',chrome:'HEADLESS_WINDOWS_CDP_TRUSTED_INPUT',recovery:'EXPLICIT_EXACT_SOURCE_RESTORE_AFTER_REMOUNT',crossDocumentMove:'NOT_IMPLEMENTED'};
  }finally{client.captureRecovery=originalCapture;actions.dispose();editor.dispose();shell.remove();delete globalThis.__cepDurableCut;}
}
