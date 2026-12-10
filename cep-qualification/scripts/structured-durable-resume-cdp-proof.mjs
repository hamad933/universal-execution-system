// Same-document durable clipboard move: bound provider, exact cut-save witness,
// one-use result custody, native Ctrl+X/V and explicit interrupted-result recovery.
export async function durableResumeSetup(){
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
  const tests=[],events=[],check=(name,ok,detail='')=>{if(!ok)throw Error('DURABLE_RESUME_REGRESSION:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const table=createStructuredTable('resume-table',{rows:2,columns:2});table.children[0].children[0].html='<mark>original cell</mark>';
  const baseline={id:'cep-cut-resume-'+crypto.randomUUID(),revision:'r1',title:'Durable native resume',blocks:[
    {id:'before',type:'paragraph',html:'Before'},
    {id:'cut-root',type:'toggle',title:'\u0639\u0631\u0628\u064a English',titleHtml:'<strong>\u0639\u0631\u0628\u064a English</strong>',open:true,children:[{id:'cut-child',type:'paragraph',html:'<span style="color:#123456">body</span>'},table]},
    {id:'after',type:'paragraph',html:'After'},{id:'tail',type:'paragraph',html:'Tail'}]};
  const client=createLocalPersistenceClient(),boot=await client.bootstrap(baseline,{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_DURABLE_RESUME_PROOF'}});
  check('provider-bootstrap',boot.ok===true&&boot.created===true);
  const create=document=>{const adapter=new StructuredDocumentDomainAdapter({owner:'DurableResumeProof',domainKind:'library',document});bindStructuredPersistence(adapter,client,{autosavePreference:()=>false,recoveryPreference:()=>false});return adapter;};
  const mount=adapter=>{const commands=new SemanticCommandBus(),globalInputKeymapOwner=new GlobalInputKeymapOwner({commands});const host=new StructuredSurfaceHost({adapter,commands,globalInputKeymapOwner,mode:'edit'});const shell=document.createElement('section'),root=document.createElement('div'),title=document.createElement('div');shell.style.cssText='position:fixed;inset:20px;z-index:999999;background:white;overflow:auto;';shell.append(title,root);document.body.append(shell);const editor=new UnifiedEditor(adapter,{surface:{mode:'edit'},editor:{}},{root,title,canonicalHost:host,preferences:()=>({richPaste:true,clipboardMode:'formatted'})});editor.render();for(const type of ['copy','cut','paste'])root.addEventListener(type,event=>events.push({type,trusted:event.isTrusted}),{capture:true});
    const select=id=>{document.getSelection()?.removeAllRanges();adapter.selectBlocks([id]);root.focus({preventScroll:true});host._syncSelectionPresentation(root);delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;};
    const wait=async()=>{for(let i=0;i<200;i++){const r=root.dataset.clipboardReceipt;if(r&&r!=='SYSTEM_CLIPBOARD_PENDING'&&r!=='SYSTEM_CLIPBOARD_WRITTEN')return r;await new Promise(r=>setTimeout(r,25));}return 'NO_FINAL_RECEIPT';};
    return {host,shell,root,editor,select,wait,dispose:()=>{editor.dispose();shell.remove();}};};
  const getNative=async()=>{const item=(await navigator.clipboard.read()).find(i=>i.types.includes('web '+mime));return item?JSON.parse(await(await item.getType('web '+mime)).text()):null;};
  const reject=async(fn,code)=>{try{await fn();return false;}catch(error){return String(error.code||error.message).includes(code);}};
  const adapter=create(boot.document),view=mount(adapter),before=adapter.snapshot(),revision=adapter.workingRevision;
  view.select('cut-root');
  globalThis.__cepResume={tests,events,check,equal,client,adapter,view,before,revision,create,mount,getNative,reject,tableIdentities,verifyStoredDocumentDigest};
  return {ready:true,tests:tests.slice()};
}
export async function durableResumeAfterCut(){
  const p=globalThis.__cepResume,{check,equal,client,adapter,view,before,events,getNative,reject}=p;
  const status=await view.wait(),native=await getNative(),token=native?.source?.moveToken;
  check('trusted-cut-removes-only-exact-root',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&events.some(e=>e.type==='cut'&&e.trusted)&&!!token&&adapter.snapshot().blocks.map(b=>b.id).join(',')==='before,after,tail',status+':'+view.root.dataset.clipboardError);
  const pre=await client.readRecovery(before.id+'::cut::'+token);
  check('preimage-record-binds-wire-digest-domain',pre.ok===true&&equal(pre.document,before)&&/^[a-f0-9]{64}$/.test(JSON.parse(pre.reason.split('v1:')[1]).wireDigest)&&JSON.parse(pre.reason.split('v1:')[1]).domainKind==='library');
  const saved=await adapter.commit(),read=await client.readDocument(before.id),requestId='cep.structured.cut.commit.v1:'+token;
  const op=(await client.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId:before.id,requestId,metadataOnly:'true'}))).operation;
  check('cut-save-exact-durable-operation-witness',saved.persisted===true&&read.revisionId===saved.committedRevision&&op?.requestId===requestId&&op.result.committedRevision===read.revisionId&&op.snapshot.digest===read.digest,JSON.stringify({saved,op}));
  view.dispose();const resumed=p.create(read.document),newView=p.mount(resumed);p.adapter=resumed;p.view=newView;p.native=native;p.token=token;p.cut=read.document;
  const rev=resumed.workingRevision,unchanged=()=>rev===resumed.workingRevision&&equal(resumed.snapshot(),read.document);
  const tampered=structuredClone(native);tampered.blocks[0].title='tampered';
  check('tampered-wire-rejected-after-remount',await reject(()=>resumed.pastePortableRich(tampered,1,{mode:'edit'}),'STRUCTURED_MOVE_PAYLOAD_MISMATCH')&&unchanged());
  const forged=structuredClone(native);forged.source.moveToken=crypto.randomUUID();
  check('unknown-token-no-mutation',await reject(()=>resumed.pastePortableRich(forged,1,{mode:'edit'}),'STRUCTURED_MOVE_RECOVERY_UNAVAILABLE')&&unchanged());
  const foreign=structuredClone(native);foreign.source.documentId='different-document';
  check('foreign-scope-rejected',await reject(()=>resumed.pastePortableRich(foreign,1,{mode:'edit'}),'STRUCTURED_MOVE_SCOPE_MISMATCH')&&unchanged());
  resumed.insertBlock(before.blocks[1],1);const dirty=resumed.snapshot(),dirtyRev=resumed.workingRevision;
  check('restored-cut-identity-no-resume',await reject(()=>resumed.pastePortableRich(native,1,{mode:'edit'}),'STRUCTURED_MOVE_SOURCE_CHANGED')&&equal(resumed.snapshot(),dirty)&&resumed.workingRevision===dirtyRev);
  resumed.undo();newView.editor.render();
  check('undo-preserves-committed-cut',equal(resumed.snapshot(),read.document));
  const originalCapture=client.captureRecovery.bind(client),originalRequest=client.request.bind(client);p.lostAck={writes:0,reads:0,headReads:0};
  client.captureRecovery=async(...args)=>{const receipt=await originalCapture(...args);if(args[1]?.recoveryId===before.id+'::cut-result::'+token){p.lostAck.writes++;if(receipt.ok!==true)throw Error('EXPECTED_REAL_RESULT_CAPTURE');return {ok:false,httpStatus:0,code:'RUNTIME_UNAVAILABLE'};}return receipt;};
  client.request=async(method,path,...args)=>{if(method==='GET'&&path.includes(encodeURIComponent(before.id+'::cut-result::'+token)))p.lostAck.reads++;if(method==='GET'&&path.startsWith('/v1/persistence/document/')&&path.includes(encodeURIComponent(before.id))&&path.endsWith('?metadataOnly=true'))p.lostAck.headReads++;return originalRequest(method,path,...args);};
  p.restoreLostAck=()=>{client.captureRecovery=originalCapture;client.request=originalRequest;};
  newView.select('tail');
  return {ready:true,tests:p.tests.slice()};
}
export async function durableResumeAfterPaste(){
  const p=globalThis.__cepResume,{check,equal,client,adapter,view,before,cut,token,native,reject,events}=p;
  const status=await view.wait(),moved=adapter.snapshot();p.restoreLostAck();
  check('lost-result-ack-one-write-and-exact-reconciliation',p.lostAck.writes===1&&p.lostAck.reads===2&&p.lostAck.headReads===1&&status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED',JSON.stringify(p.lostAck));
  check('trusted-resumed-Ctrl-V-exact-tree',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&events.some(e=>e.type==='paste'&&e.trusted)&&moved.blocks.map(b=>b.id).join(',')==='before,after,tail,cut-root'&&equal(moved.blocks[3],before.blocks[1]),status+':'+view.root.dataset.clipboardError);
  const recoveryId=before.id+'::cut-result::'+token,result=await client.readRecovery(recoveryId);
  check('move-result-durable-before-working-save',result.ok===true&&equal(result.document,moved)&&await p.verifyStoredDocumentDigest({document:result.document,digest:result.content_sha256})==='MATCH');
  check('normal-paste-does-not-force-save',adapter.dirty===true&&(await client.readDocument(before.id)).revisionId===cut.revision);
  const r=adapter.workingRevision;
  check('same-session-consumed-cut-replay-rejected',await reject(()=>adapter.pastePortableRich(native,0,{mode:'edit'}),'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED')&&adapter.workingRevision===r&&equal(adapter.snapshot(),moved));
  adapter.undo();view.editor.render();
  check('one-undo-restores-exact-cut-state',equal(adapter.snapshot(),cut));
  check('undo-does-not-rearm-consumed-token',await reject(()=>adapter.pastePortableRich(native,0,{mode:'edit'}),'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED')&&equal(adapter.snapshot(),cut));
  adapter.redo();view.editor.render();check('redo-restores-exact-move',equal(adapter.snapshot(),moved));
  // Simulate loss of the unsaved working result by disposing the owner and
  // reopening the exact committed cut. The token is still durably consumed.
  view.dispose();const reopened=p.create((await client.readDocument(before.id)).document);p.adapter=reopened;p.view=p.mount(reopened);
  check('consumed-token-durable-across-remount',await reject(()=>reopened.pastePortableRich(native,0,{mode:'edit'}),'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED')&&equal(reopened.snapshot(),cut));
  const recovered=await reopened.persistence.restorePersistedRecoveryAsWorking(recoveryId);
  check('explicit-result-recovery-after-unsaved-move-loss',recovered.ok===true&&equal(reopened.snapshot().blocks,moved.blocks)&&reopened.dirty===true,recovered.status);
  const rr=reopened.workingRevision,again=await reopened.persistence.restorePersistedRecoveryAsWorking(recoveryId);
  check('repeated-result-recovery-no-duplicate',again.ok===false&&again.status==='CUT_RECOVERY_POST_CUT_STATE_CHANGED'&&reopened.workingRevision===rr);
  const saved=await reopened.commit(),read=await client.readDocument(before.id);
  check('resumed-result-durable-readback',saved.persisted===true&&read.revisionId===saved.committedRevision&&equal(read.document.blocks,moved.blocks));
  p.view.dispose();const latest=p.create(read.document);p.adapter=latest;p.view=p.mount(latest);
  check('saved-move-token-cannot-replay',await reject(()=>latest.pastePortableRich(native,0,{mode:'edit'}),'STRUCTURED_MOVE_SOURCE_CHANGED')&&equal(latest.snapshot(),read.document));
  // Test a live cut with acknowledged provider result capture, then a stale
  // target while the result is durably reserved.
  p.view.select('cut-root');p.liveOriginal=latest.snapshot();
  return {ready:true,tests:p.tests.slice()};
}
export async function durableResumeFinish(){
  const p=globalThis.__cepResume,{check,equal,client,adapter,view,getNative,reject}=p;
  const status=await view.wait(),native=await getNative();
  check('live-provider-bound-cut-ready',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&!adapter.findBlockRef('cut-root'),status+':'+view.root.dataset.clipboardError);
  const old=adapter.snapshot(),r=adapter.workingRevision,originalCapture=client.captureRecovery.bind(client);
  try{
    client.captureRecovery=async()=>({ok:false,code:'INJECTED_MOVE_RESULT_FAILURE'});
    check('result-provider-failure-retains-cut-state',await reject(()=>adapter.pastePortableRich(native,0,{mode:'edit'}),'INJECTED_MOVE_RESULT_FAILURE')&&adapter.workingRevision===r&&equal(adapter.snapshot(),old));
    let entered,release;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
    client.captureRecovery=async(...args)=>{const receipt=await originalCapture(...args);entered(receipt);await gate;return receipt;};
    let current=true;const attempt=adapter.pastePortableRich(native,0,{mode:'edit',current:()=>current});
    const held=await ready;
    check('result-captured-before-local-mutation',held.ok===true&&adapter.workingRevision===r&&equal(adapter.snapshot(),old));
    current=false;release();
    check('stale-result-ack-no-local-mutation',await reject(()=>attempt,'STRUCTURED_MOVE_TARGET_CHANGED')&&adapter.workingRevision===r&&equal(adapter.snapshot(),old));
    check('reserved-token-not-replayed',await reject(()=>adapter.pastePortableRich(native,0,{mode:'edit'}),'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED')&&equal(adapter.snapshot(),old));
    const recovered=await adapter.persistence.restorePersistedRecoveryAsWorking(held.recoveryId);
    check('interrupted-result-recoverable-exactly',recovered.ok===true&&adapter.snapshot().blocks[0]?.id==='cut-root'&&equal(adapter.snapshot().blocks[0],p.liveOriginal.blocks.at(-1)),recovered.status);
    const final=await adapter.commit(),read=await client.readDocument(adapter.identity().id);
    check('interrupted-result-provider-readback',final.persisted===true&&read.revisionId===final.committedRevision&&equal(read.document.blocks,adapter.snapshot().blocks));
    return {tests:p.tests.slice(),events:p.events,provider:'ISOLATED_RELEASE_FIXTURE',chrome:'HEADLESS_WINDOWS_CDP_TRUSTED_INPUT',resume:'COMMITTED_SAME_DOCUMENT_CUT_AND_EXPLICIT_INTERRUPTED_RESULT_RECOVERY',crossDocumentMove:'NOT_IMPLEMENTED'};
  }finally{client.captureRecovery=originalCapture;view.dispose();delete globalThis.__cepResume;}
}
