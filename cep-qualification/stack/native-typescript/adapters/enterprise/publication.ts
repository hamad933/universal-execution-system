import {sameDomainState} from '../persistence/w03-publication.js';
const clone=(value:any):any=>structuredClone(value);
const mutationAttempt=domain=>domain.publicationPending||domain.pendingPublication;
/** Re-admit restored publication only from the immutable SQLite row AND the exact
 * current committed working slot. A serialized publication flag is never an ack. */
export async function verifyW03EnterprisePublication(domain:any){
 if(!domain.persistence?.readPublished||!domain.persistence?.read)return {ok:false,code:'ENTERPRISE_CANONICAL_PUBLICATION_PROVIDER_REQUIRED'};
 if(domain.authoring!=='PUBLISHED'||domain.publicationPending||domain.pendingPublication)return {ok:false,code:'ENTERPRISE_PUBLICATION_NOT_READY_FOR_VERIFY'};
 const identity=clone(domain.publicationIdentity),record=clone(domain.publishedRevisions.find(x=>x.revisionId===domain.revisionId));
 if(!identity||identity.domain!=='enterprise'||identity.objectId!==domain.enterpriseId||identity.revisionId!==domain.revisionId||record?.canonicalPublication!==true)return {ok:false,code:'ENTERPRISE_PUBLICATION_IDENTITY_UNVERIFIED'};
 const version=domain.version;
 try{
  const publication=await domain.persistence.readPublished(identity);
  const working=await domain.persistence.read('current');
  const current=domain.workingState();
  if(publication?.ok!==true||publication.found!==true||publication.immutable!==true||publication.operationId!==identity.operationId||!sameDomainState(publication.definition,record)||working?.ok!==true||!sameDomainState(working.payload,current)||domain.version!==version)throw Error('ENTERPRISE_REOPEN_CANONICAL_READBACK_REQUIRED');
  domain.publicationVerified=true;domain.storageState='saved';return {ok:true,canonicalPublication:true,immutable:true};
 }catch(error){domain.publicationVerified=false;domain.storageState='publication-unconfirmed';return {ok:false,code:String(error?.message||error)};}
}
/** W08 canonical Enterprise publication through the existing internal W03 SQLite
 * publication owner. No external inventory authority is inferred, and no Run starts.
 * A local working revision is never reported as provider-published until exact
 * immutable readback and current working-slot readback both agree. */
export async function commitW03EnterprisePublication(domain:any){
 if(!domain.persistence?.read||!domain.persistence?.readPublished||!domain.persistence?.save)return {ok:false,code:'ENTERPRISE_CANONICAL_PUBLICATION_PROVIDER_REQUIRED',mutated:false};
 if(domain.publicationPending)return {ok:false,code:'ENTERPRISE_PUBLICATION_PENDING',mutated:false};
 if(domain.authoring==='PUBLISHED'&&domain.publicationVerified)return {ok:true,mutated:false,canonicalPublication:true,snapshot:domain.snapshot()};
 domain.publicationPending=true;
 let operation=domain.pendingPublication;
 try{
  if(!operation){
   // Explicit validated source save precedes formal publication and captures the
   // exact CAS base. This never commits a substitute Enterprise authority.
   domain.publicationPending=false;
   const saved=await domain.saveDraft();
   domain.publicationPending=true;
   if(saved?.ok!==true||saved.persisted!==true||saved.readback!==true)throw Error('ENTERPRISE_VALIDATED_SOURCE_SAVE_REQUIRED');
   const before=clone(domain.workingState());
   if(before.authoring!=='VALIDATED'||!before.enterpriseId||!before.revisionId||!before.validationSeal)throw Error('ENTERPRISE_VALIDATED_REVISION_REQUIRED');
   const existing=await domain.persistence.read('current');
   if(existing.ok!==true||!sameDomainState(existing.payload,before))throw Error('ENTERPRISE_VALIDATED_SOURCE_CURRENT_READBACK_REQUIRED');
   const operationId=crypto.randomUUID(),identity={domain:'enterprise',objectId:before.enterpriseId,revisionId:before.revisionId,operationId,sourceDomainVersion:before.version};
   const published={revisionId:before.revisionId,version:before.version+1,authoring:'PUBLISHED',enterpriseId:before.enterpriseId,twinId:before.twinId,baselineId:before.baseline.id,baselineRevision:before.baseline.revision,baselineDigest:before.baseline.digest,relationVersion:before.relationState.version,relationCount:before.relationState.records.length,reason:'canonical-provider-publish',canonicalPublication:true,sealedRelationState:{nodes:clone(before.relationState.nodes),records:clone(before.relationState.records),version:before.relationState.version}};
   const next={...before,version:before.version+1,authoring:'PUBLISHED',dirty:false,publishedRevisions:[...before.publishedRevisions,published],pendingPublication:null,publicationIdentity:identity};
   operation={stateId:'current',operationId,sourceVersion:before.version,source:before,next};domain.pendingPublication=operation;
  }
  const {next,source}=operation,identity=next.publicationIdentity;
  const noConcurrentEdit=()=>domain.version===operation.sourceVersion&&domain.authoring==='VALIDATED'&&domain.revisionId===source.revisionId&&domain.enterpriseId===source.enterpriseId&&domain.baseline.digest===source.baseline.digest;
  if(!noConcurrentEdit())throw Error('ENTERPRISE_PUBLICATION_LOCAL_EDIT_CONFLICT');
  const verified=async()=>{
   const published=await domain.persistence.readPublished(identity),current=await domain.persistence.read(operation.stateId);
   const exactRecord=next.publishedRevisions.at(-1);
   if(published?.ok!==true||published.found!==true||published.immutable!==true||published.operationId!==operation.operationId||!sameDomainState(published.definition,exactRecord)||!sameDomainState(current.payload,next)||!noConcurrentEdit())throw Error('ENTERPRISE_PUBLICATION_CANONICAL_READBACK_REQUIRED');
   domain.restoreWorkingState(next);domain.pendingPublication=null;domain.publicationVerified=true;domain.storageState='saved';domain.lastSavedVersion=domain.version;
   domain.workingPersistenceBinding?.acceptCommittedSnapshot?.(domain.workingState());
   return {ok:true,mutated:true,persisted:true,canonicalPublication:true,publication:published,snapshot:domain.snapshot()};
  };
  const prior=await domain.persistence.readPublished(identity);
  if(prior?.found===true)return await verified();
  await domain.workingPersistenceBinding?.settle?.();
  await domain.persistence.preserve(operation.stateId,domain.workingState(),{operation:'RECOVERY_POINT_ONLY',binding:null});
  let receipt;
  try{receipt=await domain.persistence.save(operation.stateId,next,null,{operationId:operation.operationId,commitAction:'publish'});}
  catch(error){receipt=await domain.persistence.reconcileSave(operation.stateId,next);if(receipt.knownNotCommitted){if(!receipt.revisionConflict)domain.pendingPublication=null;throw error;}}
  if(receipt?.ok!==true||receipt.persisted!==true||receipt.readback!==true||receipt.currentStateMatches!==true||receipt.sourceAuthorityAdmitted!==true)throw Error('ENTERPRISE_PUBLICATION_COMMITTED_RECEIPT_REQUIRED');
  return await verified();
 }catch(error){domain.storageState='publication-unconfirmed';return {ok:false,code:String(error?.message||error),pending:!!domain.pendingPublication,mutated:false,workingStateRetained:true};}
 finally{domain.publicationPending=false;}
}
