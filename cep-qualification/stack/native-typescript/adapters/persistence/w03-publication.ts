const clone=(value:any)=>structuredClone(value);
export const sameDomainState=(a:any,b:any)=>JSON.stringify(a,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,v[k]])):v)===JSON.stringify(b,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,v[k]])):v);
export async function verifyW03Publication(adapter:any,payload:any){
 const identity=payload.publicationIdentity;if(!identity||identity.domain!==payload.domain||identity.objectId!==payload.definition.id||identity.revisionId!==payload.definition.revision)throw Error('W03_PUBLICATION_IDENTITY_REQUIRED');
 const receipt=await adapter.persistence.readPublished(identity);
 if(receipt?.ok!==true||receipt.found!==true||receipt.immutable!==true||receipt.operationId!==identity.operationId||!sameDomainState(receipt.definition,payload.definition))throw Error('W03_PUBLICATION_CANONICAL_READBACK_REQUIRED');
 return receipt;
}
export async function saveW03Working(adapter:any,stateId='current'){
 if(!adapter.persistence)throw Error('WORKING_STATE_STORAGE_UNAVAILABLE');if(adapter.pendingPublication)throw Error('W03_PUBLICATION_PENDING');
 if(adapter.workingPersistenceBinding?.save){adapter.storageState='saving';try{const receipt=await adapter.workingPersistenceBinding.save();if(receipt?.ok!==true||receipt.readback!==true||receipt.persistedCapturedState!==true&&receipt.persisted!==true)throw Error(receipt?.code||'W03_SAVE_CURRENT_READBACK_REQUIRED');adapter.storageState=receipt.persisted===true?'saved':'unsaved';if(receipt.persisted===true)adapter.lastSavedVersion=adapter.version;return {...receipt,...(receipt.persisted===true?{savedDomainVersion:adapter.version}:{}),currentDomainVersion:adapter.version};}catch(error){adapter.storageState='unsaved';throw error;}}
 const payload=clone(adapter.workingState());adapter.storageState='saving';
 try{const receipt=await adapter.persistence.save(stateId,payload),current=await adapter.persistence.read(stateId);if(receipt?.ok!==true||receipt.persisted!==true||receipt.readback!==true||receipt.currentStateMatches!==true||current.revision!==receipt.revision||current.digest!==receipt.digest||!sameDomainState(current.payload,payload))throw Error('W03_SAVE_CURRENT_READBACK_REQUIRED');if(adapter.version!==payload.version||!sameDomainState(adapter.workingState(),payload)){adapter.storageState='unsaved';adapter.workingPersistenceBinding?.changed?.();return {...receipt,persisted:false,persistedCapturedState:true,newerEditsPending:true,saveState:'EARLIER_SNAPSHOT_SAVED_NEWER_EDITS_PENDING',savedDomainVersion:payload.version,currentDomainVersion:adapter.version};}adapter.lastSavedVersion=payload.version;adapter.storageState='saved';adapter.workingPersistenceBinding?.acceptCommittedSnapshot?.(payload);return {...receipt,savedDomainVersion:payload.version,currentDomainVersion:adapter.version};}catch(error){adapter.storageState='unsaved';throw error;}
}
export async function commitW03Publication(adapter:any,validationContext:any={}){
 if(!adapter.persistence)return {ok:false,code:'W03_CANONICAL_PUBLICATION_PROVIDER_REQUIRED',mutated:false};
 if(adapter.publicationPending)return {ok:false,code:'W03_PUBLICATION_PENDING',mutated:false};
 if(adapter.lifecycle==='PUBLISHED'&&adapter.publicationVerified)return {ok:true,mutated:false,snapshot:adapter.snapshot()};
 let record=adapter.pendingPublication;
 if(!record){const before=clone(adapter.workingState()),domain=before.domain,operationId=crypto.randomUUID(),identity={domain,objectId:before.definition.id,revisionId:before.definition.revision,operationId,sourceDomainVersion:before.version,validationContext:clone(validationContext)};
   const next={...before,version:before.version+1,lifecycle:'PUBLISHED',definition:clone(before.definition),publishedRevisions:[...before.publishedRevisions,clone(before.definition)],pendingPublication:null,publicationIdentity:identity,...(domain==='scenarios'?{validationStatus:'VALIDATED'}:{})};
   record={operationId,stateId:adapter.workingStateId||'current',sourceVersion:before.version,definition:clone(before.definition),next};adapter.pendingPublication=record;
 }
 if(record.sourceVersion!==adapter.version||!sameDomainState(record.definition,adapter.definition))return {ok:false,code:'W03_PUBLICATION_LOCAL_EDIT_CONFLICT',mutated:false};
 adapter.publicationPending=true;adapter.storageState='publishing';
 try{
   const existing=await adapter.persistence.readPublished(record.next.publicationIdentity);
   if(existing?.found===true){const canonical=await verifyW03Publication(adapter,record.next),current=await adapter.persistence.read(record.stateId);if(!sameDomainState(current.payload,record.next))throw Error('W03_PUBLICATION_CURRENT_READBACK_REQUIRED');adapter.restoreWorkingState(record.next);adapter.publicationVerified=true;adapter.storageState='saved';adapter.lastSavedVersion=adapter.version;adapter.workingPersistenceBinding?.acceptCommittedSnapshot?.(adapter.workingState());return {ok:true,mutated:true,persisted:true,canonicalPublication:true,reconciled:true,publication:canonical,snapshot:adapter.snapshot()};}
   // Preserve the captured original operation before dispatch; restart retries use this exact payload.
   await adapter.workingPersistenceBinding?.settle?.();
   await adapter.persistence.preserve(record.stateId,adapter.workingState(),{operation:'RECOVERY_POINT_ONLY',binding:null});
   let receipt;
   try{receipt=await adapter.persistence.save(record.stateId,record.next,null,{operationId:record.operationId,commitAction:'publish'});}catch(error){receipt=await adapter.persistence.reconcileSave(record.stateId,record.next);if(receipt.knownNotCommitted){if(!receipt.revisionConflict){adapter.pendingPublication=null;adapter.workingPersistenceBinding?.changed?.();}throw error;}}
   if(receipt?.ok!==true||receipt.persisted!==true||receipt.readback!==true||receipt.currentStateMatches!==true)throw Error('W03_PUBLICATION_WORKING_READBACK_REQUIRED');
   const canonical=await verifyW03Publication(adapter,record.next),current=await adapter.persistence.read(record.stateId);
   if(current.revision!==receipt.revision||current.digest!==receipt.digest||!sameDomainState(current.payload,record.next)||adapter.version!==record.sourceVersion||!sameDomainState(adapter.definition,record.definition))throw Error('W03_PUBLICATION_CURRENT_READBACK_REQUIRED');
   adapter.restoreWorkingState(record.next);adapter.publicationVerified=true;adapter.storageState='saved';adapter.lastSavedVersion=adapter.version;adapter.workingPersistenceBinding?.acceptCommittedSnapshot?.(adapter.workingState());return {ok:true,mutated:true,persisted:true,canonicalPublication:true,publication:canonical,snapshot:adapter.snapshot()};
 }catch(error){adapter.storageState='publication-unconfirmed';return {ok:false,code:error.message,pending:!!adapter.pendingPublication,mutated:false,workingStateRetained:true};}finally{adapter.publicationPending=false;}
}
