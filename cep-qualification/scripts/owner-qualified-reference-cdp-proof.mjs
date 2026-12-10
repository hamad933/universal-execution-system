// Distinct missing R02 cases, real native clipboard and isolated official SQLite.
export async function ownerQualifiedReferenceProof(){
 const f=window.CEPFoundation,client=f.persistence.client,id=()=>crypto.randomUUID(),checks=[];
 const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js'),{bindStructuredPersistence}=await import('/adapters/structured-documents.js'),{createLocalLearnSource}=await import('/adapters/learn-working-source.js'),{writeSystemClipboard}=await import('/foundation/global/system-clipboard.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js'),{inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),{sanitizeStructuredInlineHTML,structuredAnchorHrefs,structuredQualifiedReference}=await import('/foundation/structured/sanitization-policy.js'),{createStructuredTable}=await import('/foundation/structured/table.js');
 const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true}),check=(name,ok,detail)=>{if(!ok)throw Error('OWNER_QUALIFIED_REFERENCE:'+name+':'+JSON.stringify(detail));checks.push(name);};
 const para=html=>({id:id(),type:'paragraph',html}),href=(surface,documentId,blockId)=>'/?surface='+surface+'&amp;sourceDocumentId='+encodeURIComponent(documentId)+(blockId?'#block-'+encodeURIComponent(blockId):''),link=(surface,documentId,blockId)=>'<a href="'+href(surface,documentId,blockId)+'">Exact reference</a>';
 const refs=block=>structuredAnchorHrefs(block.html).map(structuredQualifiedReference);
 const make=(domainKind,document)=>{const a=new StructuredDocumentDomainAdapter({owner:'QualifiedReferenceProof',domainKind,document});bindStructuredPersistence(a,client,{autosavePreference:()=>false,recoveryPreference:()=>false});return a;};
 const seed=async(documentId,blocks)=>{const boot=await client.bootstrap({id:documentId,revision:'r1',title:'Qualified reference proof',blocks},{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_QUALIFIED_REFERENCE_PROOF'}});check('bootstrap-'+documentId,boot.ok&&boot.created,boot.code);return make('library',boot.document);};
 const waitRedo=async adapter=>{for(let attempt=0;attempt<100;attempt++){if(adapter.transactionOwner.descriptor().canRedo)return;await new Promise(r=>setTimeout(r,40));}throw Error('REOPENED_HISTORY_NOT_HYDRATED');};
 const current=async documentId=>(await client.readDocument(documentId)).document;
 const resolve=async(documentId,blockId,surface='library')=>client.request('GET','/v1/persistence/reference-target?'+new URLSearchParams({documentId,blockId,surface}));
 const sourceId='cep-qualified-source-'+id(),target=para('Qualified stable target'),stationary=para('Unchanged target'),external=para('<a href="https://example.org/?a=1&amp;b=2">External</a>');
 const internal=para(link('library',sourceId,target.id)),unchanged=para(link('library',sourceId,stationary.id)),documentLink={id:id(),type:'reference',html:link('library',sourceId,null)};
 const fragment={id:id(),type:'toggle',title:'Qualified subtree',titleHtml:'Qualified subtree',open:true,children:[target,internal,unchanged,documentLink,external]},inbound=para(link('library',sourceId,target.id));
 const original=[fragment,stationary,inbound],a=await seed(sourceId,original);
 const created=await createLocalLearnSource(client,{title:'Qualified reference practice',intentId:id()}),targetId=created.documentId;
 check('learn-fixture',created.persisted&&!!targetId,created);
 const b=make('learn',await current(targetId)),beforeTarget=b.snapshot().blocks;
 const canonical=internal.html;
 check('href-idempotence',sanitizeStructuredInlineHTML(canonical).html===canonical&&sanitizeStructuredInlineHTML(sanitizeStructuredInlineHTML(canonical).html).html===canonical,sanitizeStructuredInlineHTML(canonical));
 check('active-url-still-denied',!sanitizeStructuredInlineHTML('<a href="&#x6a;avascript:alert(1)">No</a>').html.includes('href='));
 check('exact-provider-target-before', (await resolve(sourceId,target.id)).documentId===sourceId);
 const readPortable=async()=>inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;
 const cut=async(adapter,root)=>{adapter.selectBlocks([root]);const p=adapter.projectSystemClipboard({document,clipboardMode:'formatted'}),c=adapter.clipboardOwner.prepareSystemCut(p),n=await writeSystemClipboard(c);await adapter.clipboardOwner.completeSystemCut(c,n,{mode:'edit'});return readPortable();};
 const copy=async(adapter,root)=>{adapter.selectBlocks([root]);const p=adapter.projectSystemClipboard({document,clipboardMode:'formatted'});await writeSystemClipboard(p);return readPortable();};
 const payload=await cut(a,fragment.id),moved=await b.pastePortableRich(payload,beforeTarget.length,{mode:'edit'});
 check('qualified-cross-move',moved.providerCommitted===true,moved.code);
 const exactMoved={...fragment,children:[target,{...internal,html:link('learn',targetId,target.id)},unchanged,documentLink,external]};
 const verifyMove=async(name,isMoved)=>{
   const [sr,tr,h,stable]=await Promise.all([current(sourceId),current(targetId),resolve(sourceId,target.id),resolve(sourceId,stationary.id)]);
   check(name,equal(sr.blocks,isMoved?[stationary,inbound]:original)&&equal(tr.blocks,isMoved?[...beforeTarget,exactMoved]:beforeTarget)&&h.ok&&h.blockId===target.id&&h.documentId===(isMoved?targetId:sourceId)&&h.surface===(isMoved?'learn':'library')&&stable.ok&&stable.documentId===sourceId,{source:sr.blocks,target:tr.blocks,resolved:h,stable});
 };
 await verifyMove('move-exact-content-and-reference-custody',true);
 const undo=await b.executeSharedCommand('history.undo',{mode:'edit'});check('paired-undo',undo.ok,undo);await verifyMove('undo-exact-content-and-reference-custody',false);
 const reopened=make('library',await current(sourceId));await waitRedo(reopened);const redo=await reopened.executeSharedCommand('history.redo',{mode:'edit'});check('reopened-paired-redo',redo.ok,redo);await verifyMove('redo-exact-content-and-reference-custody',true);
 const c=make('learn',await current(targetId)),copyPayload=await copy(c,fragment.id),copyId='cep-qualified-copy-'+id(),d=await seed(copyId,[para('Copy destination')]),copied=await d.pastePortableRich(copyPayload,1,{mode:'edit'});
 const copiedBlock=d.findBlockRef(copied.inserted[0]).block,newTarget=copiedBlock.children[0],newLink=copiedBlock.children[1],newRef=refs(newLink)[0];
 check('copied-qualified-target-remapped',copiedBlock.id!==fragment.id&&newTarget.id!==target.id&&newRef?.documentId===copyId&&newRef.surface==='library'&&newRef.blockId===newTarget.id&&equal(refs(copiedBlock.children[2]),refs(unchanged))&&equal(copiedBlock.children[4].html,external.html),{newRef,copiedBlock});
 const copySave=await d.commit({documentId:copyId});check('copy-provider-readback',copySave.persisted&&equal((await current(copyId)).blocks,d.snapshot().blocks),copySave.code);
 const newer=make('library',await current(sourceId));newer.updateBlock(stationary.id,{html:'Newer genuine edit'});const newSave=await newer.commit({documentId:sourceId});check('newer-source-save',newSave.persisted,newSave);
 const [sb,tb]=await Promise.all([current(sourceId),current(targetId)]),conflict=await c.executeSharedCommand('history.undo',{mode:'edit'});
 check('conflict-preserves-both-participants',!conflict.ok&&equal(await current(sourceId),sb)&&equal(await current(targetId),tb),conflict);
 const wrong=await resolve(sourceId,target.id,'learn'),missing=await resolve(sourceId,id());
 check('wrong-kind-and-missing-identity-denied',!wrong.ok&&!missing.ok,{wrong,missing});
 // The same custody owner handles both directions of a displaced cell swap.
 const leftId='cep-qualified-cell-left-'+id(),rightId='cep-qualified-cell-right-'+id(),lt=createStructuredTable(id(),{rows:1,columns:1}),rt=createStructuredTable(id(),{rows:1,columns:1}),lp=para('Left exact identity'),rp=para('Right exact identity'),ll=para(link('library',leftId,lp.id)),rr=para(link('library',rightId,rp.id));
 lt.children[0].children=[lp,ll];rt.children[0].children=[rp,rr];
 const la=await seed(leftId,[lt]),ra=await seed(rightId,[rt]);
 const p=la.projectSystemClipboard({explicitTarget:{blockId:lt.id,tableCellIds:[lt.children[0].id]},document,clipboardMode:'formatted'}),prepared=la.clipboardOwner.prepareCellCut(p),native=await writeSystemClipboard(prepared);await la.clipboardOwner.completeCellCut(prepared,native,{mode:'edit'});
 const cellPayload=await readPortable(),swapped=await ra.clipboardOwner.pasteTableCells(cellPayload,{tableId:rt.id,cellIds:[rt.children[0].id]},{mode:'edit'});
 check('qualified-cell-swap',swapped.ok&&swapped.providerCommitted,swapped);
 const verifySwap=async(name,swappedState)=>{
   const [l,r,lh,rh]=await Promise.all([current(leftId),current(rightId),resolve(leftId,lp.id),resolve(rightId,rp.id)]);
   const lc=l.blocks[0].children[0],rc=r.blocks[0].children[0];
   check(name,lc.id===lt.children[0].id&&rc.id===rt.children[0].id&&equal(lc.children,swappedState?[rp,{...rr,html:link('library',leftId,rp.id)}]:[lp,ll])&&equal(rc.children,swappedState?[lp,{...ll,html:link('library',rightId,lp.id)}]:[rp,rr])&&lh.documentId===(swappedState?rightId:leftId)&&rh.documentId===(swappedState?leftId:rightId),{lc,rc,lh,rh});
 };
 await verifySwap('cell-swap-bidirectional-reference-readback',true);
 const cu=await ra.executeSharedCommand('history.undo',{mode:'edit'});check('cell-paired-undo',cu.ok,cu);await verifySwap('cell-undo-exact',false);
 const cellReopened=make('library',await current(leftId));await waitRedo(cellReopened);const cr=await cellReopened.executeSharedCommand('history.redo',{mode:'edit'});check('cell-reopened-redo',cr.ok,cr);await verifySwap('cell-redo-exact',true);
 return {checks,route:{documentId:sourceId,blockId:target.id,holder:targetId},readerReferenceDisposition:'LEGACY_POSITIONAL_DONOR_SOURCE_INDEX_NOT_CANONICAL_DOCUMENT_ID; EXISTING_CROSS_DOCUMENT_FENCE_PRESERVED'};
}
