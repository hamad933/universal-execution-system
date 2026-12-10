// Actual official SQLite provider race proof with independently bound clients.
export async function cutProviderFenceProof(){
  const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js');
  const {bindStructuredPersistence}=await import('/adapters/structured-documents.js');
  const {createLocalPersistenceClient}=await import('/adapters/persistence/local-persistence-client.js');
  const {writeSystemClipboard}=await import('/foundation/global/system-clipboard.js');
  const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
  const tests=[],check=(name,ok,detail='')=>{if(!ok)throw Error('CUT_PROVIDER_FENCE_REGRESSION:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const reject=async(fn,code)=>{try{await fn();return false;}catch(e){return String(e.code||e.message).includes(code);}};
  const a=createLocalPersistenceClient(),b=createLocalPersistenceClient();
  const original={id:'cep-cut-fence-'+crypto.randomUUID(),revision:'r1',title:'Independent provider clients',blocks:[{id:'before',type:'paragraph',html:'Before'},{id:'root',type:'toggle',title:'Root',titleHtml:'<strong>Root</strong>',open:true,children:[{id:'child',type:'paragraph',html:'<mark>Child</mark>'}]},{id:'tail',type:'paragraph',html:'Tail'}]};
  const boot=await a.bootstrap(original,{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_CUT_FENCE_PROOF'}});
  check('provider-bootstrap',boot.ok===true&&boot.created===true);
  const owner=(client,doc)=>{const adapter=new StructuredDocumentDomainAdapter({owner:'CutFenceProof',domainKind:'library',document:doc});bindStructuredPersistence(adapter,client,{autosavePreference:()=>false,recoveryPreference:()=>false});return adapter;};
  const prepare=adapter=>{adapter.selectBlocks(['root']);return adapter.clipboardOwner.prepareSystemCut(adapter.projectSystemClipboard({document,clipboardMode:'formatted'}));};
  const stale=owner(a,boot.document),remote=owner(b,(await b.readDocument(original.id)).document);
  const staleBefore=stale.snapshot(),staleRev=stale.workingRevision;
  remote.updateBlock('tail',{html:'Remote edit before cut'});const remoteSave=await remote.commit();
  check('independent-client-commits-new-revision',remoteSave.persisted===true&&remoteSave.committedRevision!==boot.document.revision);
  let projection=prepare(stale),receipt=await writeSystemClipboard(projection);
  const oldRecovery=original.id+'::cut::'+projection.moveToken;
  check('stale-source-cut-provider-rejected',await reject(()=>stale.clipboardOwner.completeSystemCut(projection,receipt,{mode:'edit'}),'CUT_RECOVERY_STALE_BASE')&&stale.workingRevision===staleRev&&equal(stale.snapshot(),staleBefore));
  check('stale-cut-does-not-create-custody',(await a.readRecovery(oldRecovery)).httpStatus===404);
  const freshRead=await a.readDocument(original.id),fresh=owner(a,freshRead.document),remote2=owner(b,(await b.readDocument(original.id)).document);
  projection=prepare(fresh);receipt=await writeSystemClipboard(projection);
  const cut=await fresh.clipboardOwner.completeSystemCut(projection,receipt,{mode:'edit'}),portable=JSON.parse(projection.customData),token=portable.source.moveToken;
  const pre=await a.readRecovery(original.id+'::cut::'+token);
  check('current-provider-cut-has-preimage',!fresh.findBlockRef('root')&&pre.ok===true&&equal(pre.document,freshRead.document)&&cut.blocks[0].id==='root');
  const cutState=fresh.snapshot(),cutRevision=fresh.workingRevision;
  // A separate bound provider client saves while the first owner retains a cut.
  remote2.updateBlock('before',{html:'Concurrent provider change'});const newer=await remote2.commit();
  const persisted=await b.readDocument(original.id),resultId=original.id+'::cut-result::'+token;
  check('second-independent-commit-new-revision',newer.persisted===true&&persisted.revisionId===newer.committedRevision&&persisted.document.blocks[0].html==='Concurrent provider change');
  check('stale-move-result-provider-rejected',await reject(()=>fresh.pastePortableRich(portable,0,{mode:'edit'}),'CUT_RECOVERY_STALE_BASE')&&fresh.workingRevision===cutRevision&&equal(fresh.snapshot(),cutState));
  check('stale-result-does-not-consume-token',(await a.readRecovery(resultId)).httpStatus===404);
  const sameRemote=await b.readDocument(original.id);
  check('stale-cut-move-no-remote-mutation',sameRemote.revisionId===persisted.revisionId&&equal(sameRemote.document,persisted.document));
  const resultReason='cep.structured.cut.result.v1:'+JSON.stringify({token,roots:['root']});
  const resultDocument={...persisted.document,blocks:[pre.document.blocks[1],persisted.document.blocks[0],persisted.document.blocks[2]]};
  const forgedBase=await a.captureRecovery(resultDocument,{recoveryId:resultId,baseRevisionId:persisted.revisionId,workingRevision:cutRevision+1,reason:resultReason});
  check('current-base-without-cut-save-witness-rejected',forgedBase.ok===false&&forgedBase.code==='CUT_RECOVERY_COMMITTED_CUT_UNPROVED',JSON.stringify(forgedBase));
  check('unproved-commit-no-result-record',(await a.readRecovery(resultId)).httpStatus===404);
  const missingToken=crypto.randomUUID(),missingId=original.id+'::cut-result::'+missingToken;
  const missing=await a.captureRecovery(resultDocument,{recoveryId:missingId,baseRevisionId:persisted.revisionId,workingRevision:1,reason:'cep.structured.cut.result.v1:'+JSON.stringify({token:missingToken,roots:['root']})});
  check('result-without-preimage-rejected',missing.ok===false&&missing.code==='CUT_RECOVERY_PREIMAGE_REQUIRED'&&(await a.readRecovery(missingId)).httpStatus===404,JSON.stringify(missing));
  const malformedToken=crypto.randomUUID(),malformedId=original.id+'::cut::'+malformedToken;
  const malformed=await a.captureRecovery(persisted.document,{recoveryId:malformedId,baseRevisionId:persisted.revisionId,workingRevision:0,reason:'cep.structured.cut.before.v1:'+JSON.stringify({token:malformedToken,roots:['root','child'],domainKind:'library',wireDigest:'a'.repeat(64)})});
  check('overlapping-cut-roots-rejected',malformed.ok===false&&malformed.code==='CUT_RECOVERY_FRAGMENT_INVALID'&&(await a.readRecovery(malformedId)).httpStatus===404,JSON.stringify(malformed));
  // Ordinary history recovery must continue to accept an exact historical
  // snapshot; do not turn the special cut fence into a blanket restriction.
  const historyId=original.id+'::historical::'+crypto.randomUUID();
  const historical=await a.captureRecovery(boot.document,{recoveryId:historyId,baseRevisionId:boot.document.revision,workingRevision:0,reason:'ordinary historical recovery'});
  check('ordinary-historical-recovery-preserved',historical.ok===true&&equal((await a.readRecovery(historyId)).document,boot.document));
  const currentRead=await a.readDocument(original.id),live=owner(a,currentRead.document);
  projection=prepare(live);receipt=await writeSystemClipboard(projection);await live.clipboardOwner.completeSystemCut(projection,receipt,{mode:'edit'});
  const currentPortable=JSON.parse(projection.customData),currentToken=currentPortable.source.moveToken,currentResultId=original.id+'::cut-result::'+currentToken;
  const modified=structuredClone(currentRead.document);modified.blocks[1].children[0].html='changed root';
  const invalid=await a.captureRecovery(modified,{recoveryId:currentResultId,baseRevisionId:currentRead.revisionId,workingRevision:live.workingRevision+1,reason:'cep.structured.cut.result.v1:'+JSON.stringify({token:currentToken,roots:['root']})});
  check('changed-owned-fragment-rejected-in-provider',invalid.ok===false&&invalid.code==='CUT_RECOVERY_FRAGMENT_CHANGED'&&(await a.readRecovery(currentResultId)).httpStatus===404,JSON.stringify(invalid));
  const moved=await live.pastePortableRich(currentPortable,0,{mode:'edit'});
  check('valid-live-move-still-works',moved.inserted[0]==='root'&&moved.createdIdentities.length===0&&equal(live.snapshot().blocks[0],currentRead.document.blocks[1])&&(await a.readRecovery(currentResultId)).ok===true);
  const saved=await live.commit(),final=await a.readDocument(original.id);
  check('valid-move-durable-provider-readback',saved.persisted===true&&final.revisionId===saved.committedRevision&&equal(final.document.blocks,live.snapshot().blocks));
  return {tests,provider:'ISOLATED_RELEASE_FIXTURE',clients:'TWO_INDEPENDENT_BOUND_PERSISTENCE_CLIENTS',proof:'REAL_SQLITE_REVISION_CAS_AND_RECOVERY_CUSTODY'};
}
