import {createLocalPersistenceClient} from '../persistence/local-persistence-client.js';
const clone=(x    )=>structuredClone(x);
const key=(ref    )=>JSON.stringify([ref.sourceDomain,ref.objectId]);
const stable=(v    )    =>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const exact=(a    ,b    )=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
/** Typed read-through dispatch. The original domain owners keep canonical state. */
export class CepInternalVisualizeProvider {
 client    ;rows      =[];relations      =[];documents=new Map            ();admitted=false;lastError            =null;generation=0;mutationGeneration=0;pending=new Map            ();pendingObjects=new Map            ();onPendingChange    =null;
         rowsById=new Map            ();
         objectRetries=new Map                     ();
 constructor({client=createLocalPersistenceClient()}    ={}){this.client=client;}
 pendingState(){return clone([...this.pending.values()]);}
 objectPendingState(){return clone([...this.pendingObjects.values()]);}
 preparePendingRestore(relations    =[],objects    =[]){
  // Both intent families must be admissible before either live map changes.
  const staged=new CepInternalVisualizeProvider({client:this.client});
  staged.pending=new Map(clone([...this.pending]));staged.pendingObjects=new Map(clone([...this.pendingObjects]));
  staged.restorePending(relations);staged.restoreObjectPending(objects);
  return {relations:staged.pending,objects:staged.pendingObjects};
 }
 restorePendingBatch(relations    =[],objects    =[]){const prepared=this.preparePendingRestore(relations,objects);this.pending=prepared.relations;this.pendingObjects=prepared.objects;}
 restoreObjectPending(rows    ){
  if(!Array.isArray(rows)||rows.some((i    )=>!i||i.kind!=='OBJECT_EDIT'||!i.operationId||!i.documentId||!i.objectId||!i.expectedRevision||!Number.isSafeInteger(i.workingRevision)||i.workingRevision<0||i.snapshot?.id!==i.documentId||typeof i.snapshot?.title!=='string'||typeof i.original?.id!=='string'||i.original.id!==i.documentId)||new Set(rows.map((i    )=>i.operationId)).size!==rows.length)throw Error('CANONICAL_OBJECT_PENDING_INVALID');
  // Validate the complete proposed batch before changing the durable in-memory projection.
  for(const intent of rows){const old=this.pendingObjects.get(intent.operationId);if(old&&!exact(old,intent))throw Error('CANONICAL_OBJECT_PENDING_COLLISION');}
  for(const intent of rows)this.pendingObjects.set(intent.operationId,clone(intent));
 }
 restorePending(rows    ){if(!Array.isArray(rows)||rows.some((i    )=>!i||typeof i.operationId!=='string'||!i.operationId||typeof i.relationId!=='string'||!i.relationId||!Number.isSafeInteger(i.expectedRevision)||i.expectedRevision<0||!['CREATE','UPDATE','DELETE'].includes(i.action)||(i.action!=='DELETE'&&(!i.sourceRef||!i.targetRef||!i.type)))||new Set(rows.map((i    )=>i.operationId)).size!==rows.length)throw Error('CANONICAL_RELATION_PENDING_INVALID');const additions=new Map(rows.map((i    )=>[i.operationId,clone(i)]));for(const [id,intent] of additions){const existing=this.pending.get(id);if(existing&&!exact(existing,intent))throw Error('CANONICAL_RELATION_PENDING_COLLISION');}for(const [id,intent] of additions)this.pending.set(id,intent);}
 async recoverPending(){const results=[];for(const id of [...this.pending.keys()])results.push(await this.reconcileRelation(id));for(const id of [...this.pendingObjects.keys()])results.push(await this.reconcileObject(id));return results;}
 pendingChanged(){this.onPendingChange?.();}
 descriptor(){return {providerId:'cep.internal-canonical-owners',authority:'CEP_SQLITE_INTERNAL',canonical:this.admitted,readOnly:!this.admitted,ownedCanonicalDomain:'THIN_DOMAIN_DISPATCH',capabilities:{structured:['title'],evidence:['OBSERVE_IMMUTABLE_REVISION'],reviews:['OBSERVE_FORMAL_HISTORY'],relations:['CREATE','UPDATE','DELETE']}};}
 async refresh(){const generation=++this.generation,mutation=this.mutationGeneration;try{
  const catalog=await this.client.listDocuments();if(catalog?.ok!==true||!Array.isArray(catalog.documents))throw Error('VISUALIZE_INTERNAL_CATALOG_UNAVAILABLE');
  const next=new Map            (),rows      =[];for(const doc of catalog.documents){
   const id=String(doc.document_id||'');if(!id)throw Error('VISUALIZE_INTERNAL_IDENTITY_COLLISION');if(doc.integrity_state!=='COMMITTED'||!String(doc.current_revision_id||''))throw Error('VISUALIZE_INTERNAL_SOURCE_READ_INCOMPLETE');
   const ref={sourceDomain:'structured',objectId:id,revision:String(doc.current_revision_id),sourceIdentity:'StructuredTransactionHistoryRecoveryOwner'};if(next.has(key(ref)))throw Error('VISUALIZE_INTERNAL_IDENTITY_COLLISION');next.set(key(ref),{revision:ref.revision,ref});rows.push({objectId:key(ref),id:key(ref),canonicalRef:ref,revision:ref.revision,title:doc.title||id,domain:doc.source_kind||'structured',editableFields:['title'],sourceOwner:ref.sourceIdentity});
  }
  const rowsById=new Map(rows.map(row=>[row.objectId,row]));let relations      =[];if(typeof this.client.request==='function'){const projection=await this.client.request('GET','/v1/canonical-relations/projection');if(projection?.ok!==true||!Array.isArray(projection.objects)||!Array.isArray(projection.relations))throw Error('VISUALIZE_CROSS_OWNER_PROJECTION_UNAVAILABLE');const seen=new Set();for(const row of projection.objects){if(!row.canonicalRef||row.objectId!==key(row.canonicalRef)||seen.has(row.objectId)||String(row.revision)!==String(row.canonicalRef.revision))throw Error('VISUALIZE_CROSS_OWNER_IDENTITY_INVALID');seen.add(row.objectId);const own=rowsById.get(row.objectId);if(own&&!exact(own,row))throw Error('VISUALIZE_SOURCE_CHANGED_DURING_REFRESH');if(!own){const added=clone(row);rows.push(added);rowsById.set(added.objectId,added);}}if(rows.some(r=>!seen.has(r.objectId)))throw Error('VISUALIZE_INCOMPLETE_FULL_PROJECTION');relations=clone(projection.relations);if(new Set(relations.map(r=>r.id)).size!==relations.length||relations.some(r=>!seen.has(r.sourceObjectId)||!seen.has(r.targetObjectId)||!Number.isSafeInteger(r.revision)||r.revision<1))throw Error('VISUALIZE_RELATION_PROJECTION_INVALID');}
  if(generation!==this.generation||mutation!==this.mutationGeneration)return {ok:false,code:'VISUALIZE_OLD_GET_IGNORED'};for(const previous of this.rows){const row=rowsById.get(previous.objectId);if(row?.revision===previous.revision&&!exact(row,previous))throw Error('VISUALIZE_EQUAL_REVISION_DIVERGENCE');}
  this.documents=next;this.rows=rows;this.rowsById=rowsById;this.relations=relations;this.admitted=true;this.lastError=null;return {ok:true,count:rows.length,canonical:true};
 }catch(e){if(generation===this.generation&&mutation===this.mutationGeneration){this.lastError=String((e       )?.message||e);/* Retain last verified rows as stale read-only evidence. */this.admitted=false;}return {ok:false,canonical:false,staleReadIgnored:generation!==this.generation||mutation!==this.mutationGeneration,code:String((e       )?.message||e)};}}
 read(){return this.admitted?{ok:true,canonical:true,status:'CEP_INTERNAL_CANONICAL_TYPED_OWNERS',objects:clone(this.rows),relations:clone(this.relations)}:{ok:false,canonical:false,status:this.lastError||'CEP_INTERNAL_PROVIDER_NOT_ADMITTED',objects:[],relations:[]};}
 resolve(id       ){return this.rowsById.get(id);}
 async editObject({objectId,patch={},context={}}    ={}){
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||!context||typeof context!=='object'||Array.isArray(context))return {ok:false,code:'CANONICAL_SOURCE_PATCH_UNSUPPORTED'};
  const row=this.resolve(String(objectId||'')),entry=this.documents.get(row?.objectId);
  if(!this.admitted||!row)return {ok:false,code:'CANONICAL_SOURCE_UNKNOWN'};
  if(row.canonicalRef.sourceDomain!=='structured'||!entry)return {ok:false,code:'CANONICAL_SOURCE_FORMAL_OR_IMMUTABLE'};
  if(context.canonicalRef&&!exact(context.canonicalRef,row.canonicalRef))return {ok:false,code:'CANONICAL_TYPED_REF_MISMATCH'};
  if(Object.keys(patch).length!==1||typeof patch.title!=='string'||!patch.title.trim())return {ok:false,code:'CANONICAL_SOURCE_PATCH_UNSUPPORTED'};
  if(!context.operationId||context.expectedRevision!==entry.revision)return {ok:false,code:'CANONICAL_EXACT_REVISION_AND_OPERATION_REQUIRED'};
  // Hydrate and verify only the object being edited. Never retain every source
  // body merely to populate a title picker or relation endpoint projection.
  const generation=this.generation,mutation=this.mutationGeneration;
  let read    ;try{read=await this.client.readDocument(entry.ref.objectId);}catch{return {ok:false,code:'CANONICAL_SOURCE_READ_UNAVAILABLE'};}
  if(!this.admitted||generation!==this.generation||mutation!==this.mutationGeneration||this.documents.get(row.objectId)!==entry)return {ok:false,code:'CANONICAL_SOURCE_CHANGED_DURING_READ'};
  if(read?.ok!==true||read.document?.id!==entry.ref.objectId||read.revisionId!==entry.revision||read.document.revision!==read.revisionId)return {ok:false,code:'CANONICAL_SOURCE_REVISION_CONFLICT'};
  const document=read.document;
  const intent={kind:'OBJECT_EDIT',operationId:String(context.operationId),documentId:entry.ref.objectId,objectId:row.objectId,expectedRevision:entry.revision,workingRevision:Number.isSafeInteger(context.workingRevision)?context.workingRevision:0,original:clone(document),snapshot:{...clone(document),title:patch.title}};
  const previous=this.pendingObjects.get(intent.operationId);
  if(previous)return exact(previous,intent)?this.reconcileObject(intent.operationId):{ok:false,code:'CANONICAL_OBJECT_OPERATION_ID_COLLISION',operationId:intent.operationId,dirty:true};
  if([...this.pendingObjects.values()].some(i=>i.documentId===intent.documentId))return {ok:false,code:'CANONICAL_OBJECT_UNRESOLVED_INTENT',dirty:true};
  this.pendingObjects.set(intent.operationId,clone(intent));
  // The existing Visualize Working State SQLite owner must acknowledge the exact intent
  // BEFORE the Structured owner receives its mutating request.
  let saved    ;try{saved=await this.onPendingChange?.('PERSIST_BEFORE_COMMIT');}catch{}
  if(saved?.ok!==true||saved?.persisted!==true||saved?.readback!==true||saved?.currentStateMatches!==true||!Number.isSafeInteger(saved?.revision)||saved.revision<1||!saved.digest||!exact(saved.slotIdentity,{domain:'visualize',stateId:'current',slotKind:'COMMITTED'}))return {ok:false,code:'CANONICAL_OBJECT_PENDING_DURABILITY_REQUIRED',operationId:intent.operationId,dirty:true};
  this.mutationGeneration++;
  try{await this.client.explicitSave(intent.snapshot,{documentId:intent.documentId,expectedRevision:intent.expectedRevision,requestId:intent.operationId,workingRevision:intent.workingRevision,committedDocument:intent.original});}catch{/* Lost acknowledgment after a possible SQLite commit: reconcile without a second POST. */}
  return this.reconcileObject(intent.operationId);
 }
 async retryObject(operationId       ){
  const running=this.objectRetries.get(operationId);if(running)return running;
  const work=this.retryObjectIntent(operationId);this.objectRetries.set(operationId,work);
  try{return await work;}finally{if(this.objectRetries.get(operationId)===work)this.objectRetries.delete(operationId);}
 }
         async retryObjectIntent(operationId       ){
  const intent=this.pendingObjects.get(operationId);if(!intent)return {ok:false,code:'CANONICAL_OBJECT_INTENT_UNKNOWN'};
  // Restored pending bytes were previously read-only evidence. A retry may
  // write only the one explicitly supported title patch of a typed source.
  if(!this.admitted||intent.objectId!==key({sourceDomain:'structured',objectId:intent.documentId})||typeof intent.snapshot?.title!=='string'||!intent.snapshot.title.trim()||!exact({...intent.snapshot,title:intent.original?.title},intent.original))return {ok:false,code:'CANONICAL_OBJECT_RETRY_INTENT_INVALID',operationId,dirty:true};
  try{
   const known=await this.client.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId:intent.documentId,requestId:operationId}));
   if(known?.ok!==true||!Object.hasOwn(known,'operation'))return {ok:false,code:'CANONICAL_OBJECT_OUTCOME_UNKNOWN',operationId,dirty:true};
   if(known.operation!==null){if(!known.operation||typeof known.operation!=='object'||Array.isArray(known.operation))return {ok:false,code:'CANONICAL_OBJECT_OUTCOME_UNKNOWN',operationId,dirty:true};return this.reconcileObject(operationId);}
   const current=await this.client.readDocument(intent.documentId);
   if(current?.ok!==true||current.revisionId!==intent.expectedRevision||current.document?.revision!==current.revisionId||!exact(current.document,intent.original))return {ok:false,code:'CANONICAL_OBJECT_RETRY_BASE_CHANGED',operationId,dirty:true};
   const saved=await this.onPendingChange?.('PERSIST_BEFORE_COMMIT');
   if(saved?.ok!==true||saved.persisted!==true||saved.readback!==true||saved.currentStateMatches!==true||!Number.isSafeInteger(saved.revision)||saved.revision<1||!saved.digest||!exact(saved.slotIdentity,{domain:'visualize',stateId:'current',slotKind:'COMMITTED'}))return {ok:false,code:'CANONICAL_OBJECT_PENDING_DURABILITY_REQUIRED',operationId,dirty:true};
   if(!exact(this.pendingObjects.get(operationId),intent))return {ok:false,code:'CANONICAL_OBJECT_RETRY_SUPERSEDED',operationId,dirty:true};
   this.mutationGeneration++;
   // Explicit user retry, same durable request identity and exact payload.
   // A concurrent/late first commit is reconciled by the Structured owner's
   // idempotency ledger; ordinary refresh/reopen never reaches this POST.
   try{await this.client.explicitSave(intent.snapshot,{documentId:intent.documentId,expectedRevision:intent.expectedRevision,requestId:operationId,workingRevision:intent.workingRevision,committedDocument:intent.original});}catch{}
   return this.reconcileObject(operationId);
  }catch{return {ok:false,code:'CANONICAL_OBJECT_OUTCOME_UNKNOWN',operationId,dirty:true};}
 }
 async discardStaleObject(operationId       ){
  const intent=this.pendingObjects.get(operationId);if(!intent)return {ok:false,code:'CANONICAL_OBJECT_INTENT_UNKNOWN'};
  if(this.objectRetries.has(operationId))return {ok:false,code:'CANONICAL_OBJECT_RETRY_IN_PROGRESS',operationId,dirty:true};
  try{
   const known=await this.client.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId:intent.documentId,requestId:operationId}));
   if(known?.ok!==true||!Object.hasOwn(known,'operation'))return {ok:false,code:'CANONICAL_OBJECT_OUTCOME_UNKNOWN',operationId,dirty:true};
   if(known.operation!==null)return this.reconcileObject(operationId);
   const current=await this.client.readDocument(intent.documentId);
   if(current?.ok!==true||current.document?.id!==intent.documentId||!current.revisionId||current.document.revision!==current.revisionId)return {ok:false,code:'CANONICAL_OBJECT_READBACK_UNAVAILABLE',operationId,dirty:true};
   // With the same base, an uncertain in-flight first write may still commit.
   // Only an advanced current revision fences that old CAS permanently.
   if(current.revisionId===intent.expectedRevision)return {ok:false,code:'CANONICAL_OBJECT_CURRENT_BASE_PENDING_RETAINED',operationId,dirty:true};
   if(!exact(this.pendingObjects.get(operationId),intent))return {ok:false,code:'CANONICAL_OBJECT_RETRY_SUPERSEDED',operationId,dirty:true};
   this.pendingObjects.delete(operationId);
   let saved    ;try{saved=await this.onPendingChange?.('PERSIST_BEFORE_COMMIT');}catch{}
   if(saved?.ok!==true||saved.persisted!==true||saved.readback!==true||saved.currentStateMatches!==true||!Number.isSafeInteger(saved.revision)||saved.revision<1||!saved.digest||!exact(saved.slotIdentity,{domain:'visualize',stateId:'current',slotKind:'COMMITTED'})){
    if(!this.pendingObjects.has(operationId))this.pendingObjects.set(operationId,intent);
    return {ok:false,code:'CANONICAL_OBJECT_PENDING_DURABILITY_REQUIRED',operationId,dirty:true};
   }
   const refreshed=await this.refresh();
   return {ok:true,status:'STALE_PENDING_TITLE_DISCARDED',operationId,readback:true,currentStateMatches:true,canonicalMutation:false,currentRevision:current.revisionId,discardedInputTitle:intent.snapshot.title,projectionAvailable:refreshed.ok===true};
  }catch{return {ok:false,code:'CANONICAL_OBJECT_OUTCOME_UNKNOWN',operationId,dirty:true};}
 }
 async reconcileObject(operationId       ){
  const intent=this.pendingObjects.get(operationId);if(!intent)return {ok:false,code:'CANONICAL_OBJECT_INTENT_UNKNOWN'};
  try{
   if(typeof this.client.request!=='function')throw Error('SAVE_OPERATION_READBACK_UNAVAILABLE');
   const op=(await this.client.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId:intent.documentId,requestId:operationId})))?.operation;
   if(!op)return {ok:false,code:'CANONICAL_OBJECT_OUTCOME_UNKNOWN',operationId,dirty:true};
   const revision=String(op.snapshot?.revisionId||'');
   const matches=op.documentId===intent.documentId&&op.requestId===operationId&&op.expectedRevision===intent.expectedRevision&&op.workingRevision===intent.workingRevision&&op.result?.ok===true&&op.result?.committed===true&&revision&&String(op.result.revision||op.result.committedRevision)===revision&&op.result.digest===op.snapshot?.digest&&exact({...op.snapshot?.document,revision:intent.snapshot.revision},intent.snapshot);
   if(!matches)return {ok:false,code:'CANONICAL_OBJECT_OPERATION_CONFLICT',operationId,dirty:true};
   const current=await this.client.readDocument(intent.documentId);
   if(current?.ok!==true||current.document?.id!==intent.documentId||!String(current.revisionId||''))return {ok:false,code:'CANONICAL_OBJECT_READBACK_UNAVAILABLE',operationId,dirty:true};
   if(String(current.revisionId)!==revision){this.pendingObjects.delete(operationId);this.pendingChanged();return {ok:false,code:'CANONICAL_OBJECT_HISTORICAL_COMMIT_SUPERSEDED',operationId,historicalCommitted:true,currentStateMatches:false,committedRevision:revision,currentRevision:current.revisionId};}
   if(current.digest!==op.snapshot.digest||!exact({...current.document,revision:intent.snapshot.revision},intent.snapshot))return {ok:false,code:'CANONICAL_OBJECT_CURRENT_MISMATCH',operationId,dirty:true};
   if(!(await this.refresh()).ok)return {ok:false,code:'CANONICAL_OBJECT_PROJECTION_REFRESH_FAILED',operationId,dirty:true};
   this.pendingObjects.delete(operationId);this.pendingChanged();return {ok:true,operationId,objectId:intent.objectId,revision,committed:true,readback:true,currentStateMatches:true};
  }catch{return {ok:false,code:'CANONICAL_OBJECT_OUTCOME_UNKNOWN',operationId,dirty:true};}
 }

 validateRelation({sourceObjectId,targetObjectId,type}    ={}){return this.admitted&&this.resolve(sourceObjectId)&&this.resolve(targetObjectId)&&sourceObjectId!==targetObjectId&&['RELATES_TO','DEPENDS_ON','CONTAINS'].includes(type)?{ok:true}:{ok:false,code:'CANONICAL_RELATION_ENDPOINT_OR_TYPE_INVALID'};}
 async commitRelation({sourceObjectId,targetObjectId,type,context={}}    ={}){
  if(!context||typeof context!=='object'||Array.isArray(context)||typeof context.operationId!=='string'||!context.operationId.trim())return {ok:false,code:'CANONICAL_RELATION_CONTEXT_REQUIRED'};
  const action=context.action??'CREATE',expectedRevision=context.expectedRevision??0;
  if(!['CREATE','UPDATE'].includes(action)||!Number.isSafeInteger(expectedRevision)||(action==='CREATE'&&expectedRevision!==0)||(action==='UPDATE'&&(expectedRevision<1||typeof context.relationId!=='string'||!context.relationId.trim())))return {ok:false,code:'CANONICAL_RELATION_ACTION_REVISION_INVALID'};
  const source=this.resolve(sourceObjectId),target=this.resolve(targetObjectId);
  if(!this.validateRelation({sourceObjectId,targetObjectId,type}).ok||typeof this.client.request!=='function')return {ok:false,code:'CANONICAL_RELATION_CONTEXT_REQUIRED'};
  this.mutationGeneration++;return this.applyRelation({relationId:action==='CREATE'?'relation:'+context.operationId:context.relationId,operationId:context.operationId,expectedRevision,action,sourceRef:clone(source.canonicalRef),targetRef:clone(target.canonicalRef),type});
 }
 async applyRelation(intent    ){
  if(!intent||typeof intent!=='object'||typeof intent.operationId!=='string'||!intent.operationId.trim()||typeof intent.relationId!=='string'||!intent.relationId.trim()||!Number.isSafeInteger(intent.expectedRevision)||intent.expectedRevision<0||!['CREATE','UPDATE','DELETE'].includes(intent.action)||(intent.action==='CREATE'&&intent.expectedRevision!==0)||(intent.action!=='CREATE'&&intent.expectedRevision<1)||(intent.action!=='DELETE'&&(!intent.sourceRef||!intent.targetRef||!['RELATES_TO','DEPENDS_ON','CONTAINS'].includes(intent.type))))return {ok:false,code:'CANONICAL_RELATION_INTENT_INVALID'};
  const previous=this.pending.get(intent.operationId);if(previous&&!exact(previous,intent))return {ok:false,code:'RELATION_OPERATION_ID_CONFLICT'};
  if(!previous&&typeof this.client.request==='function'){
   // A previously committed operationId cannot be reused for a DIFFERENT user
   // action. Check authoritative durable history before journaling a new intent.
   // If this read fails, preserve the normal durable-pending/unknown path.
   try{
    const known=(await this.client.request('GET','/v1/canonical-relations/operation?'+new URLSearchParams({operationId:intent.operationId})))?.operation;
    if(known){
     const expected={relationId:intent.relationId,operationId:intent.operationId,expectedRevision:intent.expectedRevision,action:intent.action,sourceRef:intent.sourceRef,targetRef:intent.targetRef,type:intent.type};
     const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(expected)))));
     const digest=[...hash].map(b=>b.toString(16).padStart(2,'0')).join('');
     if(known.intentDigest!==digest)return {ok:false,code:'RELATION_OPERATION_ID_CONFLICT',operationId:intent.operationId,dirty:false};
    }
   }catch{/* Ambiguous operation lookup: do not assume no prior commit. */}
  }
  this.pending.set(intent.operationId,clone(intent));
  // The existing Visualize Working owner durably journals the exact pending
  // intent before the canonical owner receives any mutating POST.
  let admitted    ;
  try{admitted=await this.onPendingChange?.('PERSIST_BEFORE_COMMIT');}catch{/* Never send a canonical POST when local journal durability fails. */}
  const intentDurable=admitted?.persistedPendingCanonicalOperations?.some(row=>exact(row,intent));
  if(admitted?.ok!==true||!(admitted?.persisted===true||admitted?.persistedCapturedState===true)||admitted?.readback!==true||!intentDurable||!Number.isSafeInteger(admitted?.revision)||admitted.revision<1||!admitted.digest||!exact(admitted.slotIdentity,{domain:'visualize',stateId:'current',slotKind:'COMMITTED'}))return {ok:false,code:'CANONICAL_RELATION_PENDING_DURABILITY_REQUIRED',operationId:intent.operationId,dirty:true};
  let receipt    ;try{receipt=await this.client.request('POST','/v1/canonical-relations/commit',intent);}catch{receipt={ok:false};}// HTTP status is transport evidence. A 5xx or ambiguous 4xx may follow a real commit; only exact operation/current readback may retire the durable pending intent.
  return this.reconcileRelation(intent.operationId);}
 async reconcileRelation(operationId       ){const intent=this.pending.get(operationId);if(!intent)return {ok:false,code:'CANONICAL_RELATION_INTENT_UNKNOWN'};try{
  const operation=(await this.client.request('GET','/v1/canonical-relations/operation?'+new URLSearchParams({operationId})))?.operation;
  const observed=(await this.client.request('GET','/v1/canonical-relations/read?'+new URLSearchParams({relationId:intent.relationId})))?.relation;
  const committed=operation?.relation;
  const expected={relationId:intent.relationId,operationId,expectedRevision:intent.expectedRevision,action:intent.action,sourceRef:intent.sourceRef,targetRef:intent.targetRef,type:intent.type};
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(expected)))));
  const intendedDigest=[...hash].map(b=>b.toString(16).padStart(2,'0')).join('');
  const matchingCommit=!!committed&&operation.operationId===operationId&&operation.intentDigest===intendedDigest&&committed.id===intent.relationId&&committed.revision===intent.expectedRevision+1&&committed.deleted===(intent.action==='DELETE')&&(intent.action==='DELETE'||(committed.sourceObjectId===key(intent.sourceRef)&&committed.targetObjectId===key(intent.targetRef)&&committed.type===intent.type));
  if(!matchingCommit||!observed)return {ok:false,code:'CANONICAL_RELATION_READBACK_MISMATCH',operationId,dirty:true,currentStateMatches:false};
  const currentStateMatches=observed.id===committed.id&&observed.revision===committed.revision&&observed.deleted===committed.deleted&&(intent.action==='DELETE'||(observed.sourceObjectId===committed.sourceObjectId&&observed.targetObjectId===committed.targetObjectId&&observed.type===committed.type));
  if(!currentStateMatches){this.pending.delete(operationId);this.pendingChanged();return {ok:false,code:'CANONICAL_RELATION_HISTORICAL_COMMIT_SUPERSEDED',operationId,historicalCommitted:true,currentStateMatches:false,committedRevision:committed.revision,currentRevision:observed.revision};}
  if(!(await this.refresh()).ok)return {ok:false,code:'CANONICAL_RELATION_REFRESH_FAILED',operationId,dirty:true,currentStateMatches:false};
  this.pending.delete(operationId);this.pendingChanged();return {ok:true,committed:true,readback:true,currentStateMatches:true,relationId:intent.relationId,operationId,revision:committed.revision,deleted:committed.deleted};
 }catch{return {ok:false,code:'CANONICAL_RELATION_OUTCOME_UNKNOWN',operationId,dirty:true,currentStateMatches:false};}}
 async deleteRelation({relationId,expectedRevision,operationId}    ={}){if(!this.admitted||typeof relationId!=='string'||!relationId.trim()||!Number.isSafeInteger(expectedRevision)||expectedRevision<1||typeof operationId!=='string'||!operationId.trim()||typeof this.client.request!=='function')return {ok:false,code:'CANONICAL_RELATION_DELETE_CONTEXT_INVALID'};this.mutationGeneration++;return this.applyRelation({relationId,expectedRevision,operationId,action:'DELETE'});}
}
