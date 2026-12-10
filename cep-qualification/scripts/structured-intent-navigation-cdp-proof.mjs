// A real provider-bound editor can visit several documents without losing
// independent cut custody. Explicit text projections cannot consume a move.
export async function clipboardIntentNavigationProof(){
  const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js');
  const {UnifiedEditor,createUnifiedEditorActions}=await import('/foundation/structured/unified-editor.js');
  const {StructuredSurfaceHost}=await import('/foundation/structured/surface-host.js');
  const {SemanticCommandBus}=await import('/foundation/global/commands.js');
  const {GlobalInputKeymapOwner}=await import('/foundation/global/input-keymap.js');
  const {TransientFocusOwner}=await import('/foundation/global/transient-focus.js');
  const {bindStructuredPersistence}=await import('/adapters/structured-documents.js');
  const {createLocalPersistenceClient}=await import('/adapters/persistence/local-persistence-client.js');
  const {writeSystemClipboard}=await import('/foundation/global/system-clipboard.js');
  const {inspectStructuredClipboardIntent,recoverStructuredClipboardPortable,CEP_STRUCTURED_CLIPBOARD_MIME:mime}=await import('/foundation/structured/clipboard-owner.js');
  const {readStructuredSystemPaste,dispatchStructuredPaste}=await import('/foundation/structured/clipboard-intent.js');
  const {stringifyDeepJson,losslessJson}=await import('/foundation/structured/json-text.js');
  const {inlinePoint}=await import('/foundation/structured/inline-position.js');
  const tests=[],check=(name,ok,detail='')=>{if(!ok)throw Error('CLIPBOARD_INTENT_NAVIGATION_REGRESSION:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const rejects=async(fn,code)=>{try{await fn();return false;}catch(e){return String(e.code||e.message).includes(code);}};
  const client=createLocalPersistenceClient(),seed=label=>({id:'cep-intent-'+label+'-'+crypto.randomUUID(),revision:'r1',title:label,blocks:[{id:'before',type:'paragraph',html:'Before '+label},{id:'cut-root',type:'toggle',title:'Root '+label,titleHtml:'<strong>Root '+label+'</strong>',open:true,children:[{id:'child',type:'paragraph',html:'<mark>Child '+label+'</mark>'}]},{id:'tail',type:'paragraph',html:'Tail '+label}]});
  const boot=doc=>client.bootstrap(doc,{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_CLIPBOARD_INTENT_NAVIGATION'}});
  const A=await boot(seed('A')),B=await boot(seed('B'));
  check('two-official-documents-created',A.ok&&A.created&&B.ok&&B.created&&A.document.id!==B.document.id);
  const adapter=new StructuredDocumentDomainAdapter({owner:'IntentNavigationProof',domainKind:'library',document:A.document});
  bindStructuredPersistence(adapter,client,{autosavePreference:()=>false,recoveryPreference:()=>false});
  const commands=new SemanticCommandBus(),globalInputKeymapOwner=new GlobalInputKeymapOwner({commands}),host=new StructuredSurfaceHost({adapter,commands,globalInputKeymapOwner,mode:'edit'});
  const shell=document.createElement('section'),root=document.createElement('div'),title=document.createElement('div');shell.style.cssText='position:fixed;inset:20px;z-index:999999;background:white;overflow:auto;';shell.append(title,root);document.body.append(shell);
  const prefs={richPaste:true,clipboardMode:'formatted'},actions=createUnifiedEditorActions({preferences:{values:()=>prefs},transientOwner:new TransientFocusOwner({document}),getEditors:()=>[editor]});
  const editor=new UnifiedEditor(adapter,{surface:{mode:'edit'},editor:{}},{root,title,canonicalHost:host,preferences:()=>prefs,openActionSurface:actions.openStructuredActionSurface});editor.render();
  const activate=doc=>{adapter.activateExternalDocument(doc);editor.render();};
  const select=id=>{document.getSelection()?.removeAllRanges();adapter.selectBlocks([id]);root.focus({preventScroll:true});host._syncSelectionPresentation(root);delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;};
  const capture=async()=>{select('cut-root');const projection=adapter.clipboardOwner.prepareSystemCut(adapter.projectSystemClipboard({document,clipboardMode:'formatted'})),receipt=await writeSystemClipboard(projection);await adapter.clipboardOwner.completeSystemCut(projection,receipt,{mode:'edit'});editor.render();return {projection,portable:JSON.parse(projection.customData)};};
  const wait=async()=>{for(let i=0;i<160;i++){const r=root.dataset.clipboardReceipt;if(r&&r!=='SYSTEM_CLIPBOARD_PENDING'&&r!=='SYSTEM_CLIPBOARD_WRITTEN')return r;await new Promise(r=>setTimeout(r,25));}return 'NO_FINAL_RECEIPT';};
  const make=(native,html)=>{const data=new DataTransfer();if(native)data.setData(mime,losslessJson(native));if(html)data.setData('text/html',html);data.setData('text/plain','Root');return data;};
  try{
    const cutA=await capture();
    check('A-cut-exact',adapter.snapshot().blocks.map(b=>b.id).join(',')==='before,tail');
    check('explicit-text-projection-rejects-real-cut',await rejects(()=>readStructuredSystemPaste(document,{textOnly:true}),'STRUCTURED_MOVE_NATIVE_TARGET_REQUIRED'));
    const full=await readStructuredSystemPaste(document),intent=inspectStructuredClipboardIntent(full,document);
    check('full-system-read-retains-exact-native-move',intent.nativeMove&&intent.markedMove&&intent.portable.source.moveToken===cutA.portable.source.moveToken&&equal(intent.portable.blocks,cutA.portable.blocks));
    const otherToken=crypto.randomUUID(),different='<div data-cep-structured-move="'+otherToken+'">Root</div>';
    const originalCut=adapter.snapshot(),r=adapter.workingRevision;
    // Deterministic browser ClipboardItem boundary injection: exercise the
    // real read/intent/recovery owners with independently supplied items.
    // The OS clipboard used above and by the later gestures is untouched.
    const item=formats=>({types:Object.keys(formats),getType:async type=>new Blob([formats[type]],{type})});
    const clipboardDoc=items=>({createElement:document.createElement.bind(document),defaultView:{navigator:{clipboard:{read:async()=>items}}}});
    const wire=losslessJson(cutA.portable),html=full.getData('text/html'),webMime='web '+mime;
    const split=[item({'text/html':html}),item({[webMime]:wire,'text/plain':'Root'})];
    check('split-html-native-items-rejected',await rejects(()=>readStructuredSystemPaste(clipboardDoc(split)),'STRUCTURED_CLIPBOARD_MULTIPLE_ITEMS_AMBIGUOUS'));
    check('split-items-cannot-downgrade-to-text',await rejects(()=>readStructuredSystemPaste(clipboardDoc(split),{textOnly:true}),'STRUCTURED_CLIPBOARD_MULTIPLE_ITEMS_AMBIGUOUS'));
    check('split-items-cannot-resume-marked-move',await rejects(()=>recoverStructuredClipboardPortable(html,clipboardDoc(split)),'STRUCTURED_CLIPBOARD_MULTIPLE_ITEMS_AMBIGUOUS'));
    const coherent=[item({'text/html':html,[webMime]:wire,'text/plain':'Root'})];
    check('coherent-item-recovers-exact-move',equal(await recoverStructuredClipboardPortable(html,clipboardDoc(coherent)),cutA.portable));
    const conflicting=structuredClone(cutA.portable);conflicting.source.moveToken=crypto.randomUUID();
    const aliases=make(cutA.portable,html);aliases.setData(webMime,losslessJson(conflicting));
    check('conflicting-native-aliases-rejected',await rejects(()=>inspectStructuredClipboardIntent(aliases,document),'STRUCTURED_CLIPBOARD_NATIVE_FORMAT_CONFLICT'));
    check('conflicting-item-recovery-rejected',await rejects(()=>recoverStructuredClipboardPortable(html,clipboardDoc([item({'text/html':html,[mime]:wire,[webMime]:losslessJson(conflicting)})])),'STRUCTURED_CLIPBOARD_NATIVE_FORMAT_CONFLICT'));
    aliases.setData(webMime,wire);check('equivalent-native-aliases-accepted',equal(inspectStructuredClipboardIntent(aliases,document).portable,cutA.portable));
    check('empty-html-move-marker-rejected',await rejects(()=>inspectStructuredClipboardIntent(make(null,'<div data-cep-structured-move>Root</div>'),document),'STRUCTURED_CLIPBOARD_MARKER_INVALID'));
    check('unbound-image-item-cannot-join-native-move',await rejects(()=>readStructuredSystemPaste(clipboardDoc([...coherent,item({'image/png':'independent image'})])),'STRUCTURED_CLIPBOARD_MULTIPLE_ITEMS_AMBIGUOUS'));
    const imageData=await readStructuredSystemPaste(clipboardDoc([item({'image/png':'first image','image/jpeg':'same image alternative'}),item({'image/webp':'second image'})]));
    check('image-alternatives-one-file-per-item',imageData.files.length===2&&imageData.files[0].type==='image/png'&&imageData.files[1].type==='image/webp');
    check('clipboard-boundary-rejections-preserve-cut-state',adapter.workingRevision===r&&equal(adapter.snapshot(),originalCut));
    select('tail');root.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:make(cutA.portable,different)}));
    check('contradictory-marked-native-paste-rejected',await wait()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='STRUCTURED_CLIPBOARD_MARKER_MISMATCH'&&adapter.workingRevision===r&&equal(adapter.snapshot(),originalCut),root.dataset.clipboardError);
    const dual=structuredClone(cutA.portable);dual.source.copyToken=crypto.randomUUID();
    check('dual-intent-native-rejected',await rejects(()=>inspectStructuredClipboardIntent(make(dual,''),document),'STRUCTURED_CLIPBOARD_MARKER_AMBIGUOUS'));
    check('literal-marker-text-is-not-a-move',!inspectStructuredClipboardIntent(make(null,'<p>data-cep-structured-move="literal"</p>'),document).markedMove);
    // An actual canonical block-menu explicit plain action must not bypass
    // the complete clipboard intent. Open at the real visible block.
    const row=root.querySelector('[data-structured-block-id="tail"]');row.scrollIntoView({block:'center',inline:'nearest'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    check('actual-block-menu-opens',actions.openStructuredActionSurface({host,blockId:'tail',invoker:row,root})===true);
    const menu=document.querySelector('#blockMenu'),plain=menu?.querySelector('[data-menu-cmd="pastePlain"]');
    check('plain-command-mounted-and-enabled',!!plain&&!plain.disabled&&!menu.hidden,menu?.outerHTML.slice(0,200));
    plain.click();await new Promise(r=>setTimeout(r,90));
    check('explicit-plain-menu-cannot-downgrade-cut',adapter.workingRevision===r&&equal(adapter.snapshot(),originalCut)&&!menu.hidden);
    actions.dispose();root.focus({preventScroll:true});
    activate(B.document);check('cross-document-identity-collision-rejected-after-source-settlement',await rejects(()=>adapter.pastePortableRich(cutA.portable,0,{mode:'edit'}),'STRUCTURED_MOVE_IDENTITY_OCCUPIED')&&equal(adapter.snapshot(),B.document));
    check('exact-inactive-source-cut-settled-automatically',!adapter.transactionOwner.descriptor(A.document.id).dirty);
    const cutB=await capture();check('B-independent-cut-exact',adapter.snapshot().blocks.map(b=>b.id).join(',')==='before,tail');
    const saveB=await adapter.commit();
    const op=async(doc,token)=>(await client.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId:doc.id,requestId:'cep.structured.cut.commit.v1:'+token,metadataOnly:'true'}))).operation;
    check('inactive-A-cut-save-witness-preserved',!!await op(A.document,cutA.portable.source.moveToken));
    check('B-cut-save-witness-preserved',saveB.persisted&&!!await op(B.document,cutB.portable.source.moveToken));
    activate(A.document);const beforeA=adapter.snapshot();
    check('A-cut-state-retained-across-navigation',equal(beforeA.blocks,originalCut.blocks));
    const moveA=await adapter.pastePortableRich(cutA.portable,2,{mode:'edit'});
    check('A-move-not-displaced-by-B-cut',moveA.inserted[0]==='cut-root'&&moveA.createdIdentities.length===0&&equal(adapter.snapshot().blocks[2],A.document.blocks[1]));
    const aFinal=adapter.snapshot(),aRevision=adapter.workingRevision;
    check('A-token-consumed-no-replay',await rejects(()=>adapter.pastePortableRich(cutA.portable,0,{mode:'edit'}),'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED')&&adapter.workingRevision===aRevision&&equal(adapter.snapshot(),aFinal));
    activate(B.document);const moveB=await adapter.pastePortableRich(cutB.portable,0,{mode:'edit'});
    check('B-independent-move-keeps-its-own-content',moveB.inserted[0]==='cut-root'&&moveB.createdIdentities.length===0&&equal(adapter.snapshot().blocks[0],B.document.blocks[1]));
    const savedB=await adapter.commit(),savedA=await adapter.commit({documentId:A.document.id}),readA=await client.readDocument(A.document.id),readB=await client.readDocument(B.document.id);
    check('both-moves-persist-without-cross-document-content',savedA.persisted&&savedB.persisted&&equal(readA.document.blocks,aFinal.blocks)&&equal(readB.document.blocks,adapter.snapshot().blocks)&&readA.document.blocks[2].title==='Root A'&&readB.document.blocks[0].title==='Root B');
    await navigator.clipboard.writeText('literal external text');
    const plainData=await readStructuredSystemPaste(document,{textOnly:true});
    check('ordinary-external-text-projection-preserved',plainData.getData('text/plain')==='literal external text');
    return {tests,provider:'ISOLATED_RELEASE_FIXTURE',route:'REAL_WINDOWS_CLIPBOARD_AND_BOUND_EDITOR_NAVIGATION',crossDocumentMove:'EXACT_SOURCE_SETTLED_COLLIDING_DESTINATION_REJECTED'};
  }finally{actions.dispose();editor.dispose();shell.remove();}
}
