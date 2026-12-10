// Real native clipboard, structured owners and isolated SQLite provider.
export async function ownerReferenceMoveProof(){
 const f=window.CEPFoundation,client=f.persistence.client,id=()=>crypto.randomUUID(),checks=[];
 const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js'),{bindStructuredPersistence}=await import('/adapters/structured-documents.js'),{createLocalLearnSource}=await import('/adapters/learn-working-source.js'),{writeSystemClipboard}=await import('/foundation/global/system-clipboard.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js'),{inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true}),check=(name,ok,detail)=>{if(!ok)throw Error('OWNER_REFERENCE_MOVE:'+name+':'+JSON.stringify(detail));checks.push(name);};
 const external={id:id(),type:'reference',html:'<a href="https://example.org/reference">External reference</a>'},fragment={id:id(),type:'toggle',title:'Reference subtree',titleHtml:'Reference subtree',open:true,children:[external,{id:id(),type:'paragraph',html:'<a href="#block-'+encodeURIComponent(external.id)+'">Nested local reference</a>'},{id:id(),type:'paragraph',html:'<mark>Exact child</mark> <code>url(logo.png) onclick=&quot;literal&quot; &lt;script&gt; example &lt;/script&gt; javascript:example</code>'}]},anchor={id:id(),type:'paragraph',html:'Independent anchor'};
 const seed={id:'cep-reference-proof-'+id(),revision:'r1',title:'Reference move proof',blocks:[fragment,anchor]};
 const boot=await client.bootstrap(seed,{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_REFERENCE_MOVE_PROOF'}});
 const created=await createLocalLearnSource(client,{title:'Reference move practice',intentId:id()}),learnRead=await client.readDocument(created.documentId);
 check('eligible-fixtures',boot.ok&&boot.created&&created.persisted&&learnRead.ok,{boot:boot.code,created:created.code});
 const make=(domainKind,document)=>{const a=new StructuredDocumentDomainAdapter({owner:'ReferenceMoveProof',domainKind,document});bindStructuredPersistence(a,client,{autosavePreference:()=>false,recoveryPreference:()=>false});return a;};
 const lib=make('library',boot.document),learn=make('learn',learnRead.document),noteId=await f.notesCatalog.create();
 const links=()=>client.request('GET','/v1/notes/context-links?'+new URLSearchParams({kind:'note',id:noteId}));
 const createLink=async(blockId,placementMode)=>{const current=await links();return client.request('POST','/v1/notes/context-link',{kind:'note',id:noteId,expectedVersion:current.entityVersion,operationId:id(),action:'link',target:{surface:'library',documentId:seed.id,blockId},placementMode,displayLabel:'Reference witness'});};
 const mirror=await createLink(external.id,'mirror'),other=await createLink(anchor.id,'link'),before=await links(),pick=(state,key)=>state.links?.find(row=>row.link_id===key),witness=pick(before,mirror.linkId),untouched=pick(before,other.linkId);
 check('official-note-reference-witness',mirror.ok&&other.ok&&witness?.block_id===external.id&&untouched?.block_id===anchor.id,{mirror,other,before});
 const unrelated={id:id(),type:'paragraph',html:'<a href="#local-section">Unrelated local link</a>'};
 learn.transact('Unrelated target reference fixture',d=>d.blocks.push(unrelated));
 const unrelatedSaved=await learn.commit({documentId:created.documentId});check('unrelated-target-reference-saved',unrelatedSaved.ok&&unrelatedSaved.persisted,unrelatedSaved);
 const originalRequest=client.request.bind(client),transport={writes:0,reads:0,input:null};
 const sourceBefore=lib.snapshot().blocks,targetBefore=learn.snapshot().blocks;
 lib.selectBlocks([fragment.id]);const projected=lib.projectSystemClipboard({document,clipboardMode:'formatted'}),prepared=lib.clipboardOwner.prepareSystemCut(projected),native=await writeSystemClipboard(prepared);await lib.clipboardOwner.completeSystemCut(prepared,native,{mode:'edit'});
 const cut=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;
 check('real-native-cut',cut?.source?.moveToken&&!lib.findBlockRef(fragment.id),{source:cut?.source});
 let moved;try{
  client.request=async(method,path,input,...rest)=>{const reply=await originalRequest(method,path,input,...rest);if(method==='POST'&&path==='/v1/persistence/cross-document-move'){if(input.reconcileOnly){transport.reads++;return reply;}transport.writes++;transport.input=structuredClone(input);if(reply.ok)return {ok:false,httpStatus:0,code:'RUNTIME_UNAVAILABLE'};}return reply;};
  moved=await learn.pastePortableRich(cut,1,{mode:'edit'});
 }finally{client.request=originalRequest;}
 check('move-and-lost-ack',moved?.providerCommitted===true&&transport.writes===1&&transport.reads===1,moved);
 const readPair=()=>Promise.all([client.readDocument(seed.id),client.readDocument(created.documentId)]);
 const verify=async(name,holder,domain,version,expectedSource,expectedTarget)=>{
  const pair=await readPair(),state=await links(),link=pick(state,mirror.linkId),target=holder===seed.id?pair[0]:pair[1];
  check(name,pair.every(r=>r.ok)&&equal(pair[0].document.blocks,expectedSource)&&equal(pair[1].document.blocks,expectedTarget)&&equal(lib.snapshot().blocks,expectedSource)&&equal(learn.snapshot().blocks,expectedTarget)&&link?.document_id===holder&&link.surface_id===domain&&link.domain_kind===domain&&link.block_id===external.id&&link.version===version&&link.target_revision===target.revisionId&&link.provenance_json===witness.provenance_json&&equal(pick(state,other.linkId),untouched),{link,source:pair[0].revisionId,target:pair[1].revisionId,expected:version});return {source:pair[0].revisionId,target:pair[1].revisionId,linkVersion:link.version};
 };
 const movedSource=lib.snapshot().blocks,movedTarget=learn.snapshot().blocks;
 check('exact-subtree-identity',!lib.findBlockRef(fragment.id)&&equal(learn.findBlockRef(fragment.id)?.block,fragment),learn.findBlockRef(fragment.id)?.block);
 check('unrelated-reference-preserved',equal(learn.findBlockRef(unrelated.id)?.block,unrelated),learn.findBlockRef(unrelated.id)?.block);
 check('canonical-local-anchor-travels-with-exact-target',learn.findBlockRef(fragment.children[1].id)?.block.html===fragment.children[1].html&&!!learn.findBlockRef(external.id));
 const move=await verify('atomic-reference-and-content-readback',created.documentId,'learn',witness.version+1,movedSource,movedTarget);
 const undo=await learn.executeSharedCommand('history.undo',{mode:'edit'});check('paired-undo',undo.ok,undo);
 const undone=await verify('undo-restores-exact-reference-and-documents',seed.id,'library',witness.version+2,sourceBefore,targetBefore);
 const redo=await lib.executeSharedCommand('history.redo',{mode:'edit'});check('paired-redo',redo.ok,redo);
 const redone=await verify('redo-restores-exact-reference-and-documents',created.documentId,'learn',witness.version+3,movedSource,movedTarget);
 const state=await links(),changed=await client.request('POST','/v1/notes/context-link',{kind:'note',id:noteId,expectedVersion:state.entityVersion,operationId:id(),action:'label',linkId:mirror.linkId,expectedLinkVersion:witness.version+3,displayLabel:'Newer mirror label'});
 check('newer-reference-owner-edit',changed.ok&&changed.version===witness.version+4,changed);
 const beforeBlocked=await links(),blocked=await learn.executeSharedCommand('history.undo',{mode:'edit'}),pair=await readPair();
 check('conflicting-reference-blocks-both-document-mutations',!blocked.ok&&blocked.code==='STRUCTURED_CROSS_HISTORY_REFERENCE_CONFLICT'&&pair[0].revisionId===redone.source&&pair[1].revisionId===redone.target&&equal(beforeBlocked,await links())&&equal(lib.snapshot().blocks,movedSource)&&equal(learn.snapshot().blocks,movedTarget),blocked);
 const sameFragment={id:id(),type:'paragraph',html:'<code>url(logo.png) &lt;script&gt;literal&lt;/script&gt;</code>'},sameAnchor={id:id(),type:'paragraph',html:'Unrelated original'},sameDoc={id:'writer-b-same-document-'+id(),revision:'r1',title:'Same document recovery',blocks:[sameFragment,sameAnchor]};
 const sameBoot=await client.bootstrap(sameDoc,{domainKind:'library',surface:'library',sourceKind:'library'});check('same-document-fixture',sameBoot.ok&&sameBoot.created,sameBoot.code);
 const same=make('library',sameBoot.document);same.selectBlocks([sameFragment.id]);const sameProjected=same.projectSystemClipboard({document,clipboardMode:'formatted'}),samePrepared=same.clipboardOwner.prepareSystemCut(sameProjected),sameNative=await writeSystemClipboard(samePrepared);await same.clipboardOwner.completeSystemCut(samePrepared,sameNative,{mode:'edit'});
 const samePayload=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;
 same.updateBlock(sameAnchor.id,{html:'Unrelated newer content'});
 const sameMoved=await same.pastePortableRich(samePayload,1,{mode:'edit'});
 check('same-document-unrelated-edit-preserved',sameMoved.inserted?.[0]===sameFragment.id&&equal(same.snapshot().blocks,[{...sameAnchor,html:'Unrelated newer content'},sameFragment]),sameMoved.inserted);
 const sameSaved=await same.commit({documentId:sameDoc.id});const sameRead=await client.readDocument(sameDoc.id);check('same-document-move-durable',sameSaved.persisted&&sameRead.ok&&equal(sameRead.document.blocks,same.snapshot().blocks),sameSaved.code);
 // Independent fixtures: the old cut is preserved across both a newer saved
 // edit and a first cut commit containing unrelated working changes.
 for(const firstCutSaved of [true,false]){
  const left={id:id(),type:'paragraph',html:'Left anchor'},moving={id:id(),type:'paragraph',html:'Original cut'},right={id:id(),type:'paragraph',html:'Right anchor'},destination={id:id(),type:'paragraph',html:'Target anchor'};
  const sourceDoc={id:'writer-b-rebase-source-'+id(),revision:'r1',title:'Rebase source',blocks:[left,moving,right]},targetDoc={id:'writer-b-rebase-target-'+id(),revision:'r1',title:'Rebase target',blocks:[destination]};
  const a=await client.bootstrap(sourceDoc,{domainKind:'library',surface:'library',sourceKind:'library'}),b=await client.bootstrap(targetDoc,{domainKind:'library',surface:'library',sourceKind:'library'});check('rebase-fixtures-'+firstCutSaved,a.ok&&b.ok,{a:a.code,b:b.code});
  const source=make('library',a.document),target=make('library',b.document);
  source.selectBlocks([moving.id]);const projected=source.projectSystemClipboard({document,clipboardMode:'formatted'}),prepared=source.clipboardOwner.prepareSystemCut(projected),native=await writeSystemClipboard(prepared);await source.clipboardOwner.completeSystemCut(prepared,native,{mode:'edit'});
  const payload=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;
  if(firstCutSaved){const saved=await source.commit({documentId:sourceDoc.id});check('original-cut-commit',saved.ok&&saved.persisted,saved.code);source.updateBlock(left.id,{html:'Later saved unrelated edit'});const later=await source.commit({documentId:sourceDoc.id});check('later-source-commit',later.ok&&later.persisted,later.code);}
  source.updateBlock(right.id,{html:'Latest unsaved unrelated edit'});
  const expectedAfter=[{...left,html:firstCutSaved?'Later saved unrelated edit':left.html},{...right,html:'Latest unsaved unrelated edit'}],expectedBefore=[expectedAfter[0],moving,expectedAfter[1]],expectedTarget=[destination,moving];
  const result=await target.pastePortableRich(payload,1,{mode:'edit'});check('rebased-cross-move-'+firstCutSaved,result.providerCommitted===true,result);
  const verifyPair=async(x,y)=>{const [s,t]=await Promise.all([client.readDocument(sourceDoc.id),client.readDocument(targetDoc.id)]);return s.ok&&t.ok&&equal(s.document.blocks,x)&&equal(t.document.blocks,y)};
  check('rebased-source-readback-'+firstCutSaved,await verifyPair(expectedAfter,expectedTarget));
  const undo=await target.executeSharedCommand('history.undo',{mode:'edit'});check('rebased-paired-undo-'+firstCutSaved,undo.ok&&await verifyPair(expectedBefore,targetDoc.blocks),undo.code);
  const redo=await source.executeSharedCommand('history.redo',{mode:'edit'});check('rebased-paired-redo-'+firstCutSaved,redo.ok&&await verifyPair(expectedAfter,expectedTarget),redo.code);
 }
 const {createStructuredTable}=await import('/foundation/structured/table.js');
 const makeTable=values=>{const table=createStructuredTable(id(),{rows:1,columns:values.length});table.children.forEach((cell,i)=>cell.children[0].html=values[i]);return table;};
 const nativeCellCut=async(a,t,ids)=>{const p=a.projectSystemClipboard({explicitTarget:{blockId:t.id,tableCellIds:ids},document,clipboardMode:'formatted'}),c=a.clipboardOwner.prepareCellCut(p),n=await writeSystemClipboard(c);await a.clipboardOwner.completeCellCut(c,n,{mode:'edit'});return inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;};
 {
  const t=makeTable(['A','B','C','D']),anchor={id:id(),type:'paragraph',html:'Older'},doc={id:'writer-b-cell-rebase-'+id(),revision:'r1',title:'Cell rebase proof',blocks:[t,anchor]};
  const boot=await client.bootstrap(doc,{domainKind:'library',surface:'library',sourceKind:'library'}),a=make('library',boot.document),ids=t.children.map(c=>c.id);
  const payload=await nativeCellCut(a,t,[ids[0]]);
  a.updateBlock(anchor.id,{html:'Latest unrelated paragraph'});a.updateBlock(t.children[3].children[0].id,{html:'D edited'});
  const result=await a.clipboardOwner.pasteTableCells(payload,{tableId:t.id,cellIds:[ids[2]]},{mode:'edit'});
  const moved=a.findBlockRef(t.id).block;
  check('cell-active-rebase',result.ok&&equal(moved.children.map(c=>c.id),[ids[2],ids[1],ids[0],ids[3]])&&equal(moved.children.map(c=>c.children[0].html),['C','B','A','D edited'])&&a.findBlockRef(anchor.id).block.html==='Latest unrelated paragraph',result);
  const saved=await a.commit({documentId:doc.id}),read=await client.readDocument(doc.id);
  check('cell-active-rebase-durable',saved.persisted&&read.ok&&equal(read.document.blocks,a.snapshot().blocks),saved.code);
 }
 for(const firstCutSaved of [true,false]){
  const t=makeTable(['A','B']),u=makeTable(['X','Y']),anchor={id:id(),type:'paragraph',html:'Older'};
  const sourceDoc={id:'writer-b-cell-source-'+id(),revision:'r1',title:'Cell source',blocks:[t,anchor]},targetDoc={id:'writer-b-cell-target-'+id(),revision:'r1',title:'Cell target',blocks:[u]};
  const sb=await client.bootstrap(sourceDoc,{domainKind:'library',surface:'library',sourceKind:'library'}),tb=await client.bootstrap(targetDoc,{domainKind:'library',surface:'library',sourceKind:'library'}),source=make('library',sb.document),target=make('library',tb.document);
  const payload=await nativeCellCut(source,t,[t.children[0].id]);
  if(firstCutSaved){const saved=await source.commit({documentId:sourceDoc.id});check('cell-original-cut-commit',saved.persisted,saved.code);}
  source.updateBlock(anchor.id,{html:'Latest unrelated paragraph'});source.updateBlock(t.children[1].children[0].id,{html:'B edited'});
  const result=await target.clipboardOwner.pasteTableCells(payload,{tableId:u.id,cellIds:[u.children[0].id]},{mode:'edit'});
  check('cell-cross-rebase-'+firstCutSaved,result.ok&&result.providerCommitted,result);
  const verify=async(moved)=>{const [s,d]=await Promise.all([client.readDocument(sourceDoc.id),client.readDocument(targetDoc.id)]);const from=s.document.blocks[0],to=d.document.blocks[0];return s.ok&&d.ok&&equal(from.children.map(c=>c.id),t.children.map(c=>c.id))&&equal(to.children.map(c=>c.id),u.children.map(c=>c.id))&&equal(from.children.map(c=>c.children[0].html),[moved?'X':'A','B edited'])&&equal(to.children.map(c=>c.children[0].html),[moved?'A':'X','Y'])&&from.children[0].children[0].id===(moved?u.children[0].children[0].id:t.children[0].children[0].id)&&s.document.blocks[1].html==='Latest unrelated paragraph'};
  check('cell-cross-rebase-readback-'+firstCutSaved,await verify(true));
  const undo=await target.executeSharedCommand('history.undo',{mode:'edit'});check('cell-cross-rebase-undo-'+firstCutSaved,undo.ok&&await verify(false),undo.code);
  const redo=await source.executeSharedCommand('history.redo',{mode:'edit'});check('cell-cross-rebase-redo-'+firstCutSaved,redo.ok&&await verify(true),redo.code);
 }
 // Reopened same-document owners retain newer committed and dirty edits.
 {
  const moving={id:id(),type:'paragraph',html:'Cut payload'},anchor={id:id(),type:'paragraph',html:'Old'},tail={id:id(),type:'paragraph',html:'Old tail'},doc={id:'writer-b-remount-block-'+id(),revision:'r1',title:'Remount block',blocks:[moving,anchor,tail]};
  const boot=await client.bootstrap(doc,{domainKind:'library',surface:'library',sourceKind:'library'}),a=make('library',boot.document);
  a.selectBlocks([moving.id]);const p=a.projectSystemClipboard({document,clipboardMode:'formatted'}),c=a.clipboardOwner.prepareSystemCut(p),n=await writeSystemClipboard(c);await a.clipboardOwner.completeSystemCut(c,n,{mode:'edit'});
  const payload=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;
  const cutSaved=await a.commit({documentId:doc.id});check('reopen-block-cut-saved',cutSaved.persisted,cutSaved.code);
  a.updateBlock(anchor.id,{html:'Later committed edit'});await a.commit({documentId:doc.id});
  const reopened=make('library',(await client.readDocument(doc.id)).document);
  reopened.updateBlock(tail.id,{html:'Later dirty edit'});
  const result=await reopened.pastePortableRich(payload,2,{mode:'edit'});
  check('reopen-block-recovery-preserves-new-edits',result.inserted?.[0]===moving.id&&equal(reopened.snapshot().blocks,[{...anchor,html:'Later committed edit'},{...tail,html:'Later dirty edit'},moving]),result.inserted);
  const saved=await reopened.commit({documentId:doc.id});check('reopen-block-result-saved',saved.persisted,saved.code);
  const wire=JSON.stringify(payload.blocks),wireDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(wire))),b=>b.toString(16).padStart(2,'0')).join('');
  const proof=await client.request('POST','/v1/persistence/cross-document-move',{sourceDocumentId:doc.id,targetDocumentId:doc.id,kind:'blocks',domainKind:'library',token:payload.source.moveToken,wireDigest,settledCopyOnly:true});
  check('settled-block-provider-copy-authority',proof.ok&&proof.settledCopy===true,proof);
  const tampered=await client.request('POST','/v1/persistence/cross-document-move',{sourceDocumentId:doc.id,targetDocumentId:doc.id,kind:'blocks',domainKind:'library',token:payload.source.moveToken,wireDigest:'f'.repeat(64),settledCopyOnly:true});check('settled-block-tampered-denied',!tampered.ok,tampered);
  const again=make('library',(await client.readDocument(doc.id)).document),copied=await again.pastePortableRich(payload,3,{mode:'edit',reuseSettledMove:true});
  check('repeat-block-is-independent-copy',copied.inserted?.[0]!==moving.id&&again.snapshot().blocks.length===4&&again.snapshot().blocks[2].id===moving.id&&again.snapshot().blocks[3].html===moving.html,copied.inserted);
 }
 {
  const table=makeTable(['A','B','C']),anchor={id:id(),type:'paragraph',html:'Old'},doc={id:'writer-b-remount-cell-'+id(),revision:'r1',title:'Remount cell',blocks:[table,anchor]},ids=table.children.map(c=>c.id);
  const boot=await client.bootstrap(doc,{domainKind:'library',surface:'library',sourceKind:'library'}),a=make('library',boot.document),payload=await nativeCellCut(a,table,[ids[0]]);
  const saved=await a.commit({documentId:doc.id});check('reopen-cell-cut-saved',saved.persisted,saved.code);
  a.updateBlock(anchor.id,{html:'Later committed edit'});await a.commit({documentId:doc.id});
  const reopened=make('library',(await client.readDocument(doc.id)).document);reopened.updateBlock(table.children[1].children[0].id,{html:'Later dirty B'});
  const result=await reopened.clipboardOwner.pasteTableCells(payload,{tableId:table.id,cellIds:[ids[2]]},{mode:'edit'});
  check('reopen-cell-recovery-preserves-new-edits',result.ok&&equal(reopened.findBlockRef(table.id).block.children.map(c=>c.children[0].html),['C','Later dirty B','A'])&&reopened.findBlockRef(anchor.id).block.html==='Later committed edit',result);
  const final=await reopened.commit({documentId:doc.id}),read=await client.readDocument(doc.id);check('reopen-cell-result-durable',final.persisted&&equal(read.document.blocks,reopened.snapshot().blocks),final.code);
 }
 // A native copy remaps only block-local anchors whose target also receives a
 // fresh identity; the original fragment and external links remain unchanged.
 {
  const linked={id:id(),type:'paragraph',html:'Linked target'},sourceLink={id:id(),type:'paragraph',html:'<a href="#block-'+encodeURIComponent(linked.id)+'">Local target</a> <a href="https://example.org/">External</a>'},doc={id:'writer-b-local-copy-'+id(),revision:'r1',title:'Local anchor copy',blocks:[sourceLink,linked]};
  const boot=await client.bootstrap(doc,{domainKind:'library',surface:'library',sourceKind:'library'}),a=make('library',boot.document);
  a.selectBlocks([sourceLink.id,linked.id]);const projected=a.projectSystemClipboard({document,clipboardMode:'formatted'});
  // Use the existing native clipboard writer, not an invented copy envelope.
  await writeSystemClipboard(projected);
  const payload=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;
  const result=await a.pastePortableRich(payload,2,{mode:'edit'}),blocks=a.snapshot().blocks,newLink=blocks[2],newTarget=blocks[3];
  check('canonical-local-anchor-copy-remap',result.inserted?.length===2&&newLink.id!==sourceLink.id&&newTarget.id!==linked.id&&newLink.html==='<a href="#block-'+encodeURIComponent(newTarget.id)+'">Local target</a> <a href="https://example.org/">External</a>'&&equal(blocks.slice(0,2),doc.blocks),{result,blocks});
  const saved=await a.commit({documentId:doc.id}),read=await client.readDocument(doc.id);check('canonical-local-anchor-copy-durable',saved.persisted&&equal(read.document.blocks,blocks),saved.code);
 }
 // An outside local anchor may not silently become dangling. The cut remains
 // recoverable; a rejected cross-document move does not commit the destination.
 {
  const targetBlock={id:id(),type:'paragraph',html:'Referenced original'},inbound={id:id(),type:'paragraph',html:'<a href="#block-'+encodeURIComponent(targetBlock.id)+'">Retain this target</a>'},sourceDoc={id:'writer-b-inbound-'+id(),revision:'r1',title:'Inbound anchor',blocks:[targetBlock,inbound]},destDoc={id:'writer-b-inbound-dest-'+id(),revision:'r1',title:'Destination',blocks:[]};
  const sb=await client.bootstrap(sourceDoc,{domainKind:'library',surface:'library',sourceKind:'library'}),db=await client.bootstrap(destDoc,{domainKind:'library',surface:'library',sourceKind:'library'}),source=make('library',sb.document),dest=make('library',db.document);
  source.selectBlocks([targetBlock.id]);const p=source.projectSystemClipboard({document,clipboardMode:'formatted'}),c=source.clipboardOwner.prepareSystemCut(p),n=await writeSystemClipboard(c);await source.clipboardOwner.completeSystemCut(c,n,{mode:'edit'});
  const payload=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;let result;try{result=await dest.pastePortableRich(payload,0,{mode:'edit'});}catch(error){result={ok:false,code:error?.code||error?.message};}
  const read=await client.readDocument(destDoc.id);
  check('canonical-inbound-anchor-fence',result.ok===false&&result.code==='STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED'&&equal(read.document.blocks,[]),result);
  const recovered=await source.executeSharedCommand('history.undo',{mode:'edit'});check('canonical-inbound-anchor-cut-recovery',recovered.ok&&equal(source.snapshot().blocks,sourceDoc.blocks),recovered);
 }
 // A cross-document cell exchange carries child identities in both directions.
 // Canonical block-local anchors remain local to their travelling forest; an
 // inbound anchor outside the forest must still prevent an unsafe exchange.
 for(const outside of [null,'source','destination']){
  const t=makeTable(['Forward target','Other source']),u=makeTable(['Reverse target','Other target']);
  const forward=t.children[0].children[0],reverse=u.children[0].children[0];
  const localLink=(target,label)=>({id:id(),type:'paragraph',html:'<a href="#block-'+encodeURIComponent(target.id)+'">'+label+'</a>'});
  const incoming=localLink(forward,'Forward local link'),displaced=localLink(reverse,'Reverse local link');
  t.children[0].children.push(incoming);u.children[0].children.push(displaced);
  const unrelated=localLink(t.children[1].children[0],'Unchanged source link');
  const sourceDoc={id:'integration-cell-anchor-source-'+id(),revision:'r1',title:'Cell anchor source',blocks:[t,unrelated,...(outside==='source'?[localLink(forward,'External to moved forest')]:[])]};
  const targetDoc={id:'integration-cell-anchor-target-'+id(),revision:'r1',title:'Cell anchor target',blocks:[u,...(outside==='destination'?[localLink(reverse,'External to reverse forest')]:[])]};
  const [sb,tb]=await Promise.all([client.bootstrap(sourceDoc,{domainKind:'library',surface:'library',sourceKind:'library'}),client.bootstrap(targetDoc,{domainKind:'library',surface:'library',sourceKind:'library'})]);
  check('cell-anchor-fixtures-'+outside,sb.ok&&tb.ok,{source:sb.code,target:tb.code});
  const source=make('library',sb.document),target=make('library',tb.document),payload=await nativeCellCut(source,t,[t.children[0].id]);
  let result;try{result=await target.clipboardOwner.pasteTableCells(payload,{tableId:u.id,cellIds:[u.children[0].id]},{mode:'edit'});}catch(error){result={ok:false,code:error?.code||error?.message};}
  const pair=()=>Promise.all([client.readDocument(sourceDoc.id),client.readDocument(targetDoc.id)]);
  if(outside){
   const [s,d]=await pair();check('cell-anchor-outside-fence-'+outside,!result.ok&&result.code==='STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED'&&d.ok&&equal(d.document.blocks,targetDoc.blocks)&&s.ok&&!s.document.blocks[0].children[0].children.some(b=>b.id===reverse.id),{code:result.code});
   const recovered=await source.executeSharedCommand('history.undo',{mode:'edit'});check('cell-anchor-fence-recovery-'+outside,recovered.ok&&equal(source.snapshot().blocks,sourceDoc.blocks),recovered.code);continue;
  }
  check('cell-anchor-bidirectional-exchange',result.ok&&result.providerCommitted,result.code);
  const verify=async(moved)=>{
   const [s,d]=await pair(),st=s.document?.blocks[0],dt=d.document?.blocks[0];
   return s.ok&&d.ok&&equal(st.children.map(c=>c.id),t.children.map(c=>c.id))&&equal(dt.children.map(c=>c.id),u.children.map(c=>c.id))&&equal(st.children[0].children,moved?[reverse,displaced]:[forward,incoming])&&equal(dt.children[0].children,moved?[forward,incoming]:[reverse,displaced])&&equal(st.children[1],t.children[1])&&equal(dt.children[1],u.children[1])&&equal(s.document.blocks[1],unrelated);
  };
  check('cell-anchor-exact-provider-exchange',await verify(true));
  const undo=await target.executeSharedCommand('history.undo',{mode:'edit'});check('cell-anchor-paired-undo',undo.ok&&await verify(false),undo.code);
  const redo=await source.executeSharedCommand('history.redo',{mode:'edit'});check('cell-anchor-paired-redo',redo.ok&&await verify(true),redo.code);
  const reopened=make('library',(await client.readDocument(targetDoc.id)).document);
  check('cell-anchor-reopen',equal(reopened.findBlockRef(incoming.id)?.block,incoming)&&!!reopened.findBlockRef(forward.id));
 }
 const largeResults=[];
 for(const bytes of [2097271,4194304]){
  const sourceBlock={id:id(),type:'paragraph',html:'<code>url(logo.png) &lt;script&gt;literal&lt;/script&gt;</code>'},targetBlock={id:id(),type:'paragraph',html:'x'.repeat(bytes)},tail={id:id(),type:'paragraph',html:'Unrelated target tail'};
  const sourceDoc={id:'writer-b-large-source-'+id(),revision:'r1',title:'Large transfer source',blocks:[sourceBlock]},targetDoc={id:'writer-b-large-target-'+id(),revision:'r1',title:'Large transfer target',blocks:[targetBlock,tail]};
  const a=await client.bootstrap(sourceDoc,{domainKind:'library',surface:'library',sourceKind:'library'}),b=await client.bootstrap(targetDoc,{domainKind:'library',surface:'library',sourceKind:'library'});check('large-fixtures-'+bytes,a.ok&&a.created&&b.ok&&b.created,{a:a.code,b:b.code});
  const source=make('library',a.document),target=make('library',b.document);
  source.selectBlocks([sourceBlock.id]);const projection=source.projectSystemClipboard({document,clipboardMode:'formatted'}),preparedLarge=source.clipboardOwner.prepareSystemCut(projection),nativeLarge=await writeSystemClipboard(preparedLarge);await source.clipboardOwner.completeSystemCut(preparedLarge,nativeLarge,{mode:'edit'});
  const payload=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;
  let wireBytes=0,digestOnly=false,writeCount=0,reconciliationCount=0;const split=17;
  const start=performance.now();let result;
  try{client.request=async(method,path,input,...rest)=>{const reply=await originalRequest(method,path,input,...rest);if(method==='POST'&&path==='/v1/persistence/cross-document-move'){if(input.reconcileOnly){reconciliationCount++;return reply;}writeCount++;wireBytes=new TextEncoder().encode(JSON.stringify(input)).length;digestOnly=typeof input.inlinePlacement?.sourceHtmlDigest==='string'&&!Object.hasOwn(input.inlinePlacement,'sourceHtml');if(reply.ok)return {ok:false,httpStatus:0,code:'RUNTIME_UNAVAILABLE'};}return reply;};result=await target.pastePortableRich(payload,{kind:'gap',parentId:null,index:1,depth:0},{mode:'edit',inlinePlacement:{blockId:targetBlock.id,sourceHtml:targetBlock.html,prefix:targetBlock.html.slice(0,split),suffix:targetBlock.html.slice(split)}});}finally{client.request=originalRequest;}
  const elapsedMs=performance.now()-start;check('large-move-ack-'+bytes,result?.providerCommitted===true&&writeCount===1&&reconciliationCount===1&&digestOnly,{code:result?.code,writeCount,reconciliationCount,digestOnly});
  const [src,dst]=await Promise.all([client.readDocument(sourceDoc.id),client.readDocument(targetDoc.id)]),blocks=dst.document?.blocks||[];
  check('large-exact-readback-'+bytes,src.ok&&dst.ok&&!src.document.blocks.some(x=>x.id===sourceBlock.id)&&blocks.length===4&&blocks[0].id===targetBlock.id&&blocks[0].html===targetBlock.html.slice(0,split)&&equal(blocks[1],sourceBlock)&&blocks[2].html===targetBlock.html.slice(split)&&equal(blocks[3],tail),{sourceCount:src.document?.blocks?.length,targetCount:blocks.length});
  const undoLarge=await target.executeSharedCommand('history.undo',{mode:'edit'});check('large-paired-undo-'+bytes,undoLarge.ok&&equal((await client.readDocument(sourceDoc.id)).document.blocks,sourceDoc.blocks)&&equal((await client.readDocument(targetDoc.id)).document.blocks,targetDoc.blocks),undoLarge.code);
  const redoLarge=await source.executeSharedCommand('history.redo',{mode:'edit'});check('large-paired-redo-'+bytes,redoLarge.ok&&equal((await client.readDocument(targetDoc.id)).document.blocks,blocks),redoLarge.code);
  largeResults.push({bytes,wireBytes,elapsedMs,sourceHtmlDigestOnly:digestOnly});
 }
 return {checks,move,undone,redone,largeResults,transport:{writes:transport.writes,reads:transport.reads},provider:'ISOLATED_SQLITE',input:'NATIVE_CLIPBOARD_PROVIDER_OWNERS'};
}

/** Dedicated scale proof: move actual 52 MiB of authored structured content, not merely paste into a large destination. */
export async function ownerLargeTransferProof(){
 const f=window.CEPFoundation,client=f.persistence.client,id=()=>crypto.randomUUID(),checks=[];
 const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js'),{bindStructuredPersistence}=await import('/adapters/structured-documents.js'),{writeSystemClipboard}=await import('/foundation/global/system-clipboard.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js'),{inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js');
 const check=(name,ok,detail)=>{if(!ok)throw Error('OWNER_LARGE_TRANSFER:'+name+':'+JSON.stringify(detail));checks.push(name);};
 const unit='Authorized lab documentation: ordinary CSS url(example.png), code and HTML examples remain inert. ';
 const bytes=52*1024*1024,html=unit.repeat(Math.ceil(bytes/unit.length)).slice(0,bytes);
 const blocks=Array.from({length:52},(_,i)=>({id:id(),type:'paragraph',html:html.slice(i*1048576,(i+1)*1048576)}));
 const keep={id:id(),type:'paragraph',html:'Source remains'},anchor={id:id(),type:'paragraph',html:'Target remains'};
 const sourceDoc={id:'cep-large-move-source-'+id(),revision:'r1',title:'Large move source',blocks:[...blocks,keep]},targetDoc={id:'cep-large-move-target-'+id(),revision:'r1',title:'Large move target',blocks:[anchor]};
 const equal=(a,b)=>a?.length===b.length&&a.every((x,i)=>x.id===b[i].id&&x.type===b[i].type&&x.html===b[i].html);
 const heap=()=>performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize}:null;
 const measurements={logicalMovedBytes:bytes,heapBefore:heap()},at=performance.now();
 const boot=async doc=>client.bootstrap(doc,{domainKind:'library',surface:'library',sourceKind:'library'});
 const a=await boot(sourceDoc),b=await boot(targetDoc);check('durable-fixtures',a.ok&&a.created&&b.ok&&b.created,{a:a.code,b:b.code});
 measurements.bootstrapMs=performance.now()-at;
 const make=document=>{const owner=new StructuredDocumentDomainAdapter({owner:'LargeTransferProof',domainKind:'library',document});bindStructuredPersistence(owner,client,{autosavePreference:()=>false,recoveryPreference:()=>false});return owner;};
 const source=make(a.document),target=make(b.document);let start=performance.now();
 source.selectBlocks(blocks.map(x=>x.id));const projection=source.projectSystemClipboard({document,clipboardMode:'formatted'}),prepared=source.clipboardOwner.prepareSystemCut(projection),native=await writeSystemClipboard(prepared);await source.clipboardOwner.completeSystemCut(prepared,native,{mode:'edit'});
 const payload=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document).portable;check('native-large-cut',!!payload?.source?.moveToken&&!source.findBlockRef(blocks[0].id),{source:payload?.source?.moveToken??null});
 measurements.clipboardMs=performance.now()-start;measurements.heapAfterClipboard=heap();
 const originalRequest=client.request.bind(client),transport={writes:0,reads:0,wireBytes:0};let result;start=performance.now();
 try{client.request=async(method,path,input,...rest)=>{const reply=await originalRequest(method,path,input,...rest);if(method==='POST'&&path==='/v1/persistence/cross-document-move'){if(input.reconcileOnly){transport.reads++;return reply;}transport.writes++;transport.wireBytes=new TextEncoder().encode(JSON.stringify(input)).length;if(reply.ok)return {ok:false,httpStatus:0,code:'RUNTIME_UNAVAILABLE'};}return reply;};result=await target.pastePortableRich(payload,1,{mode:'edit'});}finally{client.request=originalRequest;}
 measurements.moveMs=performance.now()-start;measurements.heapAfterMove=heap();check('native-large-move-ack',result?.providerCommitted===true&&transport.writes===1&&transport.reads===1,{code:result?.code,transport});
 const verify=async(name,expectedSource,expectedTarget)=>{let at=performance.now();const [s,t]=await Promise.all([client.readDocument(sourceDoc.id),client.readDocument(targetDoc.id)]);check(name,s.ok&&t.ok&&equal(s.document.blocks,expectedSource)&&equal(t.document.blocks,expectedTarget),{source:s.document?.blocks.length,target:t.document?.blocks.length,sourceRevision:s.revisionId,targetRevision:t.revisionId});measurements[name+'Ms']=performance.now()-at;};
 await verify('move-readback',[keep],[anchor,...blocks]);
 start=performance.now();const undo=await target.executeSharedCommand('history.undo',{mode:'edit'});check('paired-undo',undo.ok,undo.code);measurements.undoMs=performance.now()-start;await verify('undo-readback',sourceDoc.blocks,targetDoc.blocks);
 start=performance.now();const redo=await source.executeSharedCommand('history.redo',{mode:'edit'});check('paired-redo',redo.ok,redo.code);measurements.redoMs=performance.now()-start;await verify('redo-readback',[keep],[anchor,...blocks]);measurements.heapFinal=heap();
 return {checks,measurements,transport,provider:'ISOLATED_SQLITE',input:'NATIVE_CLIPBOARD_PROVIDER_OWNERS'};
}
