// Windows Chrome proof of structural move semantics and isolated SQLite readback.
export async function structuredMoveProofSetup(){
  const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js');
  const {UnifiedEditor}=await import('/foundation/structured/unified-editor.js');
  const {StructuredSurfaceHost}=await import('/foundation/structured/surface-host.js');
  const {SemanticCommandBus}=await import('/foundation/global/commands.js');
  const {GlobalInputKeymapOwner}=await import('/foundation/global/input-keymap.js');
  const {createStructuredTable,tableIdentities}=await import('/foundation/structured/table.js');
  const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
  const {createLocalPersistenceClient}=await import('/adapters/persistence/local-persistence-client.js');
  const {CEP_STRUCTURED_CLIPBOARD_MIME:mime}=await import('/foundation/structured/clipboard-owner.js');
  const {writeSystemClipboard}=await import('/foundation/global/system-clipboard.js');
  const tests=[],check=(name,ok,detail='')=>{if(!ok)throw Error('STRUCTURED_MOVE_REGRESSION:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const reject=(fn,code)=>{try{fn();return false;}catch(error){return String(error.code||error.message).includes(code);}};
  const table=createStructuredTable('move-table',{rows:2,columns:2});
  table.children[0].children[0].html='<span style="color:#234567">nested cell</span>';
  table.table.headerRows=[table.table.rows[0].id];
  const images=await import('/foundation/structured/image.js');
  const canvas=document.createElement('canvas');canvas.width=9;canvas.height=5;canvas.getContext('2d').fillRect(1,1,6,3);
  const imageBlock=await images.storeStructuredImage(await new Promise(r=>canvas.toBlob(r,'image/png')),{alt:'move original'});
  const image={...imageBlock,image:{...imageBlock.image,width:123,rotation:90,crop:{left:.1,top:.1,right:.2,bottom:.2},mirror:true}};
  const original={id:'move-toggle',type:'toggle',title:'محتوى move',titleHtml:'<strong>محتوى move</strong>',open:true,children:[{id:'move-child',type:'paragraph',html:'<mark>original</mark>'},table,image]};
  const baseline={id:'cep-move-regression-'+crypto.randomUUID(),revision:'r1',title:'Structured move regression',blocks:[{id:'before',type:'paragraph',html:'Before'},original,{id:'after',type:'paragraph',html:'After'},{id:'tail',type:'paragraph',html:'Tail'}]};
  const create=(document,commit=null,readOnly=false)=>new StructuredDocumentDomainAdapter({owner:'StructuredMoveRegressionFixture',domainKind:'library',document,commit,readOnly});
  const direct=create(structuredClone(baseline));
  const originalCanonical=direct.snapshot().blocks[1];
  direct.selectBlocks(['move-toggle','move-child']);
  let revision=direct.transactionDescriptor().workingRevision;
  check('failed-transport-no-delete',reject(()=>direct.cutSelection({mode:'edit',transport:{write:()=>({ok:false})}}),'CLIPBOARD_TRANSPORT_FAILED')&&direct.transactionDescriptor().workingRevision===revision&&equal(direct.snapshot().blocks[1],originalCanonical));
  const copy=direct.copySelection({mode:'edit'});
  check('copy-no-mutation-no-move-token',direct.transactionDescriptor().workingRevision===revision&&!copy.source.moveToken&&copy.blocks.length===1);
  const duplicated=direct.pasteStructured(copy,3,{mode:'edit'});
  check('copy-independent-root-and-table-ids',duplicated.createdIdentities.length>4&&duplicated.inserted[0]!=='move-toggle'&&duplicated.identityMap['move-child']!=='move-child'&&tableIdentities(table).every(id=>duplicated.identityMap[id]&&duplicated.identityMap[id]!==id));
  direct.undo();direct.selectBlocks(['move-toggle','move-child']);const cut=direct.cutSelection({mode:'edit',transport:{write:()=>({ok:true})}});
  check('cut-exact-subtree-custody',!!cut.source.moveToken&&cut.blocks.length===1&&!direct.findBlockRef('move-toggle')&&!direct.findBlockRef('move-child'));
  revision=direct.transactionDescriptor().workingRevision;
  const altered=structuredClone(cut);altered.blocks[0].title='tampered';
  check('tampered-move-no-write',reject(()=>direct.pasteStructured(altered,1,{mode:'edit'}),'STRUCTURED_MOVE_PAYLOAD_MISMATCH')&&direct.transactionDescriptor().workingRevision===revision);
  check('invalid-destination-keeps-cut-recoverable',reject(()=>direct.pasteStructured(cut,{kind:'gap',parentId:'absent',index:0,depth:1},{mode:'edit'}),'')&&direct.transactionDescriptor().workingRevision===revision);
  const other=create({id:'different-document',revision:'r1',title:'Other',blocks:[{id:'other',type:'paragraph',html:'Other'}]});
  check('foreign-document-cannot-authorize-move',reject(()=>other.pasteStructured(cut,1,{mode:'edit'}),'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED')&&other.snapshot().blocks.length===1);
  const move=direct.pasteStructured(cut,2,{mode:'edit'});
  check('exact-moved-root-descendants-axes',move.inserted[0]==='move-toggle'&&move.createdIdentities.length===0&&move.movedIdentities.includes('move-child')&&tableIdentities(table).every(id=>move.identityMap[id]===id)&&equal(direct.snapshot().blocks[2],originalCanonical));
  revision=direct.transactionDescriptor().workingRevision;
  check('consumed-move-rejected',reject(()=>direct.pasteStructured(cut,0,{mode:'edit'}),'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED')&&direct.transactionDescriptor().workingRevision===revision);
  direct.undo();check('undo-move-restores-cut-state',!direct.findBlockRef('move-toggle'));direct.undo();check('undo-cut-restores-exact-source',equal(direct.snapshot().blocks[1],originalCanonical));
  direct.redo();direct.redo();check('redo-restores-exact-move',equal(direct.snapshot().blocks[2],originalCanonical));
  direct.selectBlocks(['move-toggle']);const stale=direct.cutSelection({mode:'edit'});direct.undo();revision=direct.transactionDescriptor().workingRevision;
  check('undo-invalidates-move-token',reject(()=>direct.pasteStructured(stale,0,{mode:'edit'}),'STRUCTURED_MOVE_SOURCE_CHANGED')&&direct.transactionDescriptor().workingRevision===revision&&direct.findBlockRef('move-toggle'));
  const client=createLocalPersistenceClient();
  const boot=await client.bootstrap(baseline,{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_WINDOWS_MOVE_REGRESSION'}});
  check('isolated-provider-bootstrap',boot.ok===true&&boot.created===true);
  const adapter=create(boot.document,(doc,context)=>client.explicitSave(doc,context));
  const originalLive=adapter.snapshot().blocks[1],commands=new SemanticCommandBus(),globalInputKeymapOwner=new GlobalInputKeymapOwner({commands});
  const host=new StructuredSurfaceHost({adapter,commands,globalInputKeymapOwner,mode:'edit'});
  const shell=document.createElement('section'),root=document.createElement('div'),title=document.createElement('div');
  shell.style.cssText='position:fixed;inset:20px;z-index:999999;background:white;overflow:auto;';shell.append(title,root);document.body.append(shell);
  const preferences={richPaste:true,clipboardMode:'formatted'};
  const editor=new UnifiedEditor(adapter,{surface:{mode:'edit'},editor:{}},{root,title,canonicalHost:host,preferences:()=>preferences});
  editor.render();
  const select=(ids)=>{document.getSelection()?.removeAllRanges();adapter.selectBlocks(Array.isArray(ids)?ids:[ids]);root.focus({preventScroll:true});host._syncSelectionPresentation(root);delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;};
  const eventLog=[];
  for(const type of ['copy','cut','paste'])root.addEventListener(type,event=>{eventLog.push({type,trusted:event.isTrusted,at:performance.now(),formats:[...event.clipboardData?.types||[]]});},{capture:true});
  const wait=async()=>{for(let i=0;i<120;i++){const receipt=root.dataset.clipboardReceipt;if(receipt&&receipt!=='SYSTEM_CLIPBOARD_PENDING'&&receipt!=='SYSTEM_CLIPBOARD_WRITTEN')return receipt;await new Promise(resolve=>setTimeout(resolve,25));}return 'NO_FINAL_RECEIPT';};
  const getNative=async()=>{const clipboard=await navigator.clipboard.read();const item=clipboard.find(item=>item.types.includes('web '+mime));if(item)return JSON.parse(await(await item.getType('web '+mime)).text());if(!globalThis.__cepForceHtmlCustody)return null;const {readCoherentStructuredClipboardItem,inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js');const {data}=await readCoherentStructuredClipboardItem(clipboard);return inspectStructuredClipboardIntent(data,document).portable;};
  const plainBefore=adapter.transactionDescriptor().workingRevision;select('before');preferences.clipboardMode='plain';
  root.dispatchEvent(new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()}));
  check('plain-structural-cut-safe-rejection',root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='STRUCTURED_CUT_REQUIRES_PORTABLE_CLIPBOARD'&&adapter.transactionDescriptor().workingRevision===plainBefore&&adapter.findBlockRef('before'));
  select('move-toggle');root.dispatchEvent(new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()}));
  check('plain-mixed-image-subtree-cut-safe-rejection',root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='IMAGE_CUT_REQUIRES_PORTABLE_CLIPBOARD'&&adapter.transactionDescriptor().workingRevision===plainBefore&&adapter.findBlockRef('move-toggle'),root.dataset.clipboardError);
  preferences.clipboardMode='formatted';select('move-toggle');
  // An acknowledged custom MIME is mandatory; failure must not remove the source.
  let projection=adapter.clipboardOwner.prepareSystemCut(adapter.projectSystemClipboard({document,clipboardMode:'formatted'}));
  check('fallback-receipt-no-delete',reject(()=>adapter.clipboardOwner.completeSystemCut(projection,{ok:true,types:['text/plain','text/html']},{mode:'edit'}),'STRUCTURED_CUT_NATIVE_CUSTODY_UNCONFIRMED')&&adapter.findBlockRef('move-toggle'));
  // Verify contextual full-subtree projection and the same canonical completion,
  // including exact original fields instead of sanitized serialization fields.
  projection=adapter.clipboardOwner.prepareSystemCut(adapter.projectSystemClipboard({document,explicitTarget:{blockId:'move-toggle',wholeBlock:true,subtree:true},clipboardMode:'formatted'}));
  const acknowledged=await writeSystemClipboard(projection),portable=await getNative();
  check('contextual-full-subtree-native-receipt',(globalThis.__cepForceHtmlCustody?acknowledged.custody==='BOUND_HTML'&&!acknowledged.types.includes('web '+mime):acknowledged.types.includes('web '+mime))&&portable?.source?.moveToken===projection.moveToken);
  adapter.clipboardOwner.completeSystemCut(projection,acknowledged,{mode:'edit'});
  check('contextual-cut-removes-exact-subtree',!adapter.findBlockRef('move-toggle')&&adapter.findBlockRef('before')&&adapter.findBlockRef('after'));
  const restored=adapter.pastePortableRich(portable,1,{mode:'edit'});
  check('contextual-native-paste-keeps-exact-ids',restored.inserted[0]==='move-toggle'&&equal(adapter.snapshot().blocks[1],originalLive));
  adapter.undo();adapter.undo();editor.render();
  select('move-toggle');
  globalThis.__cepMoveProof={tests,check,equal,adapter,originalLive,table,client,root,editor,shell,host,preferences,select,wait,getNative,eventLog,revision:adapter.transactionDescriptor().workingRevision};
  return {ready:true,tests:tests.slice(),active:document.activeElement===root,selected:adapter.selectedFragmentIdentity().blockIds};
}

export async function structuredMoveAfterCut(){
  const p=globalThis.__cepMoveProof,{adapter,check,root,wait,getNative,eventLog}=p;
  const result=await wait(),native=await getNative();
  check('trusted-Ctrl-X-event',eventLog.some(event=>event.type==='cut'&&event.trusted),JSON.stringify(eventLog));
  check('trusted-Ctrl-X-native-cut',result==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&!adapter.findBlockRef('move-toggle')&&!!native?.source?.moveToken,result+':'+root.dataset.clipboardError+':'+JSON.stringify(eventLog));
  p.moveToken=native.source.moveToken;p.select('after');
  return {ready:true,events:eventLog.slice(),tests:p.tests.slice()};
}

export async function structuredMoveAfterPaste(){
  const p=globalThis.__cepMoveProof,{adapter,check,equal,root,wait,eventLog,originalLive}=p;
  const result=await wait();
  check('trusted-Ctrl-V-event',eventLog.some(event=>event.type==='paste'&&event.trusted),JSON.stringify(eventLog));
  check('trusted-Ctrl-V-exact-move',result==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&adapter.snapshot().blocks[2]?.id==='move-toggle'&&equal(adapter.snapshot().blocks[2],originalLive),result+':'+root.dataset.clipboardError+':'+JSON.stringify(eventLog));
  p.revision=adapter.transactionDescriptor().workingRevision;p.repeatBefore=adapter.snapshot();p.select('tail');
  return {ready:true,events:eventLog.slice(),tests:p.tests.slice()};
}

export async function structuredMoveAfterReplay(){
  const p=globalThis.__cepMoveProof,{adapter,check,equal,root,wait,originalLive,client}=p;
  const result=await wait();
  p.repeatPasteObservedMs=performance.now()-p.eventLog.filter(e=>e.type==='paste'&&e.trusted).at(-1).at;
  const copy=adapter.snapshot().blocks.at(-1),original=adapter.findBlockRef('move-toggle').block;
  const oldIds=new Set(),newIds=[];adapter.treeKernel.walk([original],b=>oldIds.add(b.id));adapter.treeKernel.walk([copy],b=>newIds.push(b.id));
  check('trusted-settled-cut-repeat-copy-fresh-identities',result==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&copy.id!==original.id&&copy.titleHtml===original.titleHtml&&copy.children[0].html===original.children[0].html&&equal(copy.children[2].image,original.children[2].image)&&newIds.length===oldIds.size&&newIds.every(id=>!oldIds.has(id))&&equal(original,originalLive),result+':'+root.dataset.clipboardError);
  const native=await p.getNative(),tampered=structuredClone(native);tampered.blocks[0].title='tampered settled copy';const revision=adapter.workingRevision;
  let denied=false;try{await adapter.pastePortableRich(tampered,0,{mode:'edit',reuseSettledMove:true});}catch(error){denied=error.code==='STRUCTURED_MOVE_PAYLOAD_MISMATCH';}
  check('settled-copy-tampered-wire-denied',denied&&adapter.workingRevision===revision);
  denied=false;try{await adapter.pastePortableRich(native,0,{mode:'edit'});}catch(error){denied=error.code==='STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED';}
  check('raw-destructive-token-still-one-use',denied&&adapter.workingRevision===revision);
  adapter.undo();p.editor.render();check('repeat-copy-undo-preserves-original-move',equal(adapter.snapshot(),p.repeatBefore));
  const saved=await adapter.commit();const read=await client.readDocument(adapter.identity().id);
  check('isolated-provider-durable-exact-moved-tree',saved.persisted===true&&read.ok===true&&read.revisionId===saved.committedRevision&&read.document.blocks[2]?.id==='move-toggle'&&equal(read.document.blocks[2],originalLive),JSON.stringify({saved,revision:read.revisionId}));
  p.select(adapter.snapshot().blocks.map(block=>block.id));p.revision=adapter.transactionDescriptor().workingRevision;
  return {ready:true,tests:p.tests.slice()};
}

export async function structuredMoveAfterWholeCut(){
  const p=globalThis.__cepMoveProof,{adapter,check,root,wait}=p;
  const result=await wait();
  check('trusted-whole-document-cut',result==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&adapter.snapshot().blocks.length===0&&document.activeElement===root,result+':'+root.dataset.clipboardError);
  delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;
  return {ready:true,tests:p.tests.slice()};
}

export async function structuredMoveAfterWholePaste(){
  const p=globalThis.__cepMoveProof,{adapter,check,equal,root,wait,originalLive}=p;
  const result=await wait();const blocks=adapter.snapshot().blocks;
  check('trusted-whole-document-move-into-empty-root',result==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&blocks.map(b=>b.id).join(',')==='before,after,move-toggle,tail'&&equal(blocks[2],originalLive),result+':'+root.dataset.clipboardError);
  p.select('move-toggle');p.revision=adapter.transactionDescriptor().workingRevision;
  return {ready:true,tests:p.tests.slice()};
}
export async function structuredCopyAfterCopy(){
  const p=globalThis.__cepMoveProof,{adapter,check,root,getNative,eventLog}=p;
  for(let i=0;i<120&&root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_PENDING';i++)await new Promise(r=>setTimeout(r,25));
  const native=await getNative();
  check('trusted-Ctrl-C-native-copy',root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_WRITTEN'&&eventLog.some(e=>e.type==='copy'&&e.trusted)&&!!native?.source?.copyToken&&!native.source.moveToken&&adapter.transactionDescriptor().workingRevision===p.revision,root.dataset.clipboardReceipt+':'+root.dataset.clipboardError);
  p.select('tail');return {ready:true,tests:p.tests.slice()};
}
export async function structuredMoveFinish(){
  const p=globalThis.__cepMoveProof,{adapter,check,equal,root,wait,originalLive,eventLog,editor,shell,preferences}=p;
  try{
    const result=await wait(),blocks=adapter.snapshot().blocks,copy=blocks.at(-1),orig=adapter.findBlockRef('move-toggle').block;
    console.log('PERF_SETTLED_COPY_OBSERVED '+JSON.stringify({repeatPasteMs:p.repeatPasteObservedMs,ordinaryCopyMs:performance.now()-p.eventLog.filter(e=>e.type==='paste'&&e.trusted).at(-1).at,scope:'TRUSTED_EVENT_TO_POLLED_RECEIPT_NOT_PAINT_OR_DURABLE',samplesPerRoute:1}));
    const image=copy?.children?.find(b=>b.type==='image'),table=copy?.children?.find(b=>b.type==='table'),originalTable=orig.children.find(b=>b.type==='table');
    check('trusted-Ctrl-V-native-copy-not-move',result==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&copy.id!==orig.id&&copy.type==='toggle'&&equal(orig,originalLive),result+':'+root.dataset.clipboardError);
    check('native-copy-exact-image-recipe-and-independent-identities',equal(image?.image,orig.children.find(b=>b.type==='image').image)&&image.id!==orig.children.find(b=>b.type==='image').id&&table.id!==originalTable.id&&table.table.rows.every(r=>!originalTable.table.rows.some(o=>o.id===r.id))&&table.children[0].children[0].html===originalTable.children[0].children[0].html);
    const send=async(formats)=>{p.select('tail');const data=new DataTransfer();for(const [type,value] of Object.entries(formats))data.setData(type,value);root.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));const status=await wait();return {status,inserted:adapter.snapshot().blocks.slice(adapter.snapshot().blocks.findIndex(b=>b.id==='tail')+1)};};
    preferences.richPaste=false;
    let pasted=await send({'text/plain':'literal & <plain>\nsecond'});
    check('selected-block-plain-literal-paste',pasted.status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&pasted.inserted[0]?.type==='paragraph'&&pasted.inserted[0].html.includes('&lt;plain&gt;')&&pasted.inserted[0].html.includes('<br'),pasted.status+':'+JSON.stringify(pasted.inserted[0]));
    preferences.richPaste=true;
    pasted=await send({'text/html':'<h2>Gap heading</h2><p><strong>rich</strong></p>'});
    check('selected-block-rich-HTML-paste',pasted.status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&pasted.inserted[0]?.html.includes('Gap heading')&&pasted.inserted[1]?.html.includes('<strong>rich</strong>'),pasted.status+':'+JSON.stringify(pasted.inserted.slice(0,2)));
    pasted=await send({'text/markdown':'# Gap Markdown\n\n- first\n- second','text/plain':'# Gap Markdown\n\n- first\n- second'});
    check('selected-block-markdown-paste',pasted.status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&pasted.inserted[0]?.html.includes('Gap Markdown')&&JSON.stringify(pasted.inserted.slice(0,4)).includes('first'),pasted.status+':'+JSON.stringify(pasted.inserted.slice(0,3)));
    pasted=await send({'text/tab-separated-values':'A\tB\nC\tD'});
    check('selected-block-TSV-paste',pasted.status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&pasted.inserted[0]?.type==='table'&&pasted.inserted[0].table.rows.length===2&&pasted.inserted[0].table.columns.length===2,pasted.status+':'+JSON.stringify(pasted.inserted[0]));
    const oldRevision=adapter.transactionDescriptor().workingRevision;
    pasted=await send({'text/html':'<div data-cep-structured-copy="not-a-valid-token">fake</div>'});
    check('unbound-native-copy-marker-no-write',pasted.status==='SYSTEM_CLIPBOARD_FAILED'&&adapter.transactionDescriptor().workingRevision===oldRevision,pasted.status+':'+root.dataset.clipboardError);
    const cell=originalTable.children[0],detail={tableId:originalTable.id,cellId:cell.id,contents:false,handled:false};
    root.dispatchEvent(new CustomEvent('structured-select-cell-scope',{detail}));
    check('table-cell-selection-route',detail.handled===true&&document.activeElement?.dataset?.tableCell===cell.id,JSON.stringify({handled:detail.handled,active:document.activeElement?.outerHTML.slice(0,200)}));
    document.activeElement.dispatchEvent(new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()}));
    for(let i=0;i<120&&JSON.stringify(adapter.findBlockRef(originalTable.id).block.children[0])===JSON.stringify(cell);i++)await new Promise(r=>setTimeout(r,25));
    const cleared=adapter.findBlockRef(originalTable.id).block,native=await p.getNative();
    check('marked-cell-cut-exact-scope-and-native-receipt',cleared.table.rows.length===2&&cleared.table.columns.length===2&&cleared.children.length===4&&cleared.children[0].id===cell.id&&!JSON.stringify(cleared.children[0]).includes('nested cell')&&cleared.children.slice(1).every((b,i)=>equal(b,originalTable.children[i+1]))&&!!native?.source?.moveToken&&native.source.cellSelection?.cellIds?.includes(cell.id),JSON.stringify({cleared:cleared.children[0],native:!!native?.source?.moveToken}));
    const {createUnifiedEditorActions}=await import('/foundation/structured/unified-editor.js');
    const {TransientFocusOwner}=await import('/foundation/global/transient-focus.js');
    const actions=createUnifiedEditorActions({preferences:{values:()=>preferences},transientOwner:new TransientFocusOwner({document}),getEditors:()=>[editor]});
    const selectedCopy=structuredClone(adapter.findBlockRef(copy.id).block);
    const open=async(id,command)=>{p.select(id);const row=root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]');check('contextual-'+command+'-row-mounted',!!row);row.scrollIntoView({block:'center',inline:'nearest'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const rect=row.getBoundingClientRect();check('contextual-'+command+'-anchor-visible',rect.bottom>=0&&rect.top<=innerHeight&&rect.right>=0&&rect.left<=innerWidth,JSON.stringify(rect.toJSON()));check('contextual-'+command+'-surface-opens',actions.openStructuredActionSurface({host:p.host,blockId:id,invoker:row,root,multi:true})===true);const button=document.querySelector('#selectionToolbar [data-selected-command="'+command+'"]');check('contextual-'+command+'-control-available',button instanceof HTMLButtonElement&&!button.disabled&&!button.closest('[hidden]'),JSON.stringify({button:button?.outerHTML,hidden:button?.closest('[hidden]')?.id,anchor:rect.toJSON()}));button.click();};
    try{
      await open(copy.id,'cut');
      let status=await wait();
      check('contextual-toolbar-cut-real-handler',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&!adapter.findBlockRef(copy.id)&&!!(await p.getNative())?.source?.moveToken,status+':'+root.dataset.clipboardError);
      await open('tail','paste');status=await wait();
      check('contextual-toolbar-paste-exact-moved-tree',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&equal(adapter.findBlockRef(copy.id)?.block,selectedCopy),status+':'+root.dataset.clipboardError);
    }finally{actions.dispose();}
    const saved=await adapter.commit(),read=await p.client.readDocument(adapter.identity().id);
    check('extended-clipboard-durable-provider-readback',saved.persisted===true&&read.ok===true&&read.revisionId===saved.committedRevision&&read.document.blocks.some(b=>b.id===copy.id));
    return {tests:p.tests.slice(),events:eventLog,provider:'ISOLATED_RELEASE_FIXTURE',chrome:'HEADLESS_WINDOWS_CDP_TRUSTED_INPUT',documentId:adapter.identity().id};
  }finally{editor.dispose();shell.remove();delete globalThis.__cepMoveProof;}
}
