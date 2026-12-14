import {W03ScenarioDomain} from '../../../dist/adapters/scenarios/domain.js';
import {W03LabDomain} from '../../../dist/adapters/labs/domain.js';
import {nativeRunEvents} from '../../../dist/adapters/runs/native-run-events.js';
import {canonicalJson,sha256} from './sqlite-persistence-provider.mjs';
import {canonicalParsedJson} from './structured-write-provider-preparation.mjs';
import {createHash} from 'node:crypto';
import {encodeIndependentPayload,decodeIndependentPayload} from './structured-revision-storage.mjs';
const fail=code=>{throw Object.assign(new Error(code),{code})},stamp=()=>new Date().toISOString();
const id=value=>{if(typeof value!=='string'||!value.trim()||value.length>300)fail('DOMAIN_ID_REQUIRED');return value;};
const domains=new Set(['preferences','validation','visualize','rq','runs','enterprise','labs','scenarios','learn','library','notes','manual_ai','mastery','configuration','results','evidence','portfolio','reviews','releases']);
export const ORGANIZATION_WRITE_AUTHORITY=Symbol('StructureOrganizationProvider');
// The operation identity remains SHA-256 of the existing canonical envelope.
// Serialize payload and base once, then feed the exact sorted envelope bytes
// to the digest instead of repeatedly cloning/canonicalizing the whole payload.
function workingIntentDigest(t,payloadJson,baseJson,expectedRevision){
 const fields={domain:canonicalJson(t.domain),stateId:canonicalJson(t.stateId),slotKind:canonicalJson(t.slotKind),payload:payloadJson,workingBase:baseJson};
 if(expectedRevision!==undefined)fields.expectedRevision=canonicalJson(expectedRevision);
 const hash=createHash('sha256');hash.update('{');let first=true;
 for(const key of Object.keys(fields).sort()){const value=fields[key];if(value===undefined)continue;hash.update((first?'':',')+JSON.stringify(key)+':');hash.update(value);first=false;}
 return hash.update('}').digest('hex');
}
// Find the exact committed body in a bounded canonical envelope header.
// A candidate only avoids materializing the duplicate payload; the complete
// stored bytes were already hashed, and the full envelope digest below must
// independently match before any payload reference can be emitted.
function equalDraftHeader(draftBytes,committedBytes){
 if(typeof draftBytes!=='string'||typeof committedBytes!=='string'||committedBytes.length<1048576)return null;
 const overhead=draftBytes.length-committedBytes.length;
 if(overhead<1||overhead>131072)return null;
 const marker=',"payload":',prefix=draftBytes.slice(0,overhead);
 let offset=-1;
 for(let candidate=0;candidate<32;candidate++){
  offset=prefix.indexOf(marker,offset+1);if(offset<0)return null;
  const start=offset+marker.length,end=start+committedBytes.length;
  if(!draftBytes.startsWith(committedBytes,start))continue;
  try{
   const e=JSON.parse(draftBytes.slice(0,start)+'null'+draftBytes.slice(end));
   if(e&&Object.hasOwn(e,'payload')&&e.payload===null)return e;
  }catch{}
 }
 return null;
}
/** Existing owner with typed identity, atomic snapshot and durable intent journal. */
export class DomainWorkingStateProvider{
 constructor(provider){this.db=provider.connection;}
 identity({domain,stateId,slotKind='COMMITTED'}){if(!domains.has(domain))fail('WORKING_STATE_DOMAIN_NOT_AUTHORIZED');id(stateId);if(!['COMMITTED','DRAFT','RECOVERY'].includes(slotKind))fail('WORKING_SLOT_KIND_INVALID');return {domain,stateId,slotKind};}
 validate(domain,stateId){return this.identity({domain,stateId});}
 read(input){return this.#readSlot(input).receipt;}
 #readSlot(input,{deferPayload=false}={}){
  const {domain,stateId,slotKind}=this.identity(input),storageRevision=input.storageRevision??null;
  if(storageRevision!==null&&(!Number.isSafeInteger(Number(storageRevision))||Number(storageRevision)<1))fail('WORKING_STATE_REVISION_INVALID');
  const row=storageRevision===null?this.db.prepare('SELECT * FROM domain_working_slots WHERE domain=? AND state_id=? AND slot_kind=?').get(domain,stateId,slotKind):this.db.prepare('SELECT * FROM domain_working_slot_versions WHERE domain=? AND state_id=? AND slot_kind=? AND revision=?').get(domain,stateId,slotKind,Number(storageRevision));
  let bytes;
  if(row){
   try{bytes=decodeIndependentPayload(row.payload_json);}catch{fail('WORKING_STATE_DIGEST_MISMATCH');}
   if(sha256(bytes)!==row.digest)fail('WORKING_STATE_DIGEST_MISMATCH');
  }
  const receipt=row?{ok:true,state:'READY',revision:row.revision,digest:row.digest,...(input.metadataOnly===true||input.metadataOnly==='true'?{payloadOmitted:true,integrityScope:'STORED_BYTES_HASH_VERIFIED'}:deferPayload?{}:{payload:JSON.parse(bytes)}),slotIdentity:{domain,stateId,slotKind}}:{ok:true,state:'EMPTY',revision:0,payload:null,slotIdentity:{domain,stateId,slotKind}};return {receipt,bytes};
 }
 history(input){const t=this.identity(input);return {ok:true,slotIdentity:t,rows:this.db.prepare('SELECT revision,digest,updated_at FROM domain_working_slot_versions WHERE domain=? AND state_id=? AND slot_kind=? ORDER BY revision DESC').all(t.domain,t.stateId,t.slotKind)};}
 list({domain,slotKind='COMMITTED'}){this.identity({domain,stateId:'list',slotKind});return {ok:true,rows:this.db.prepare('SELECT s.state_id,s.slot_kind,s.revision,s.digest,s.updated_at,c.object_id,c.title,CASE WHEN s.slot_kind=\'COMMITTED\' THEN CASE WHEN c.object_id IS NULL AND s.domain IN (\'enterprise\',\'labs\',\'scenarios\') AND s.state_id LIKE \'cep-demo-v1-%\' AND json_extract(s.payload_json,\'$.schema\')=\'cep.demo.working.v1\' THEN \'ILLUSTRATIVE_ONLY\' END END AS editability FROM domain_working_slots s LEFT JOIN domain_working_catalog c ON c.domain=s.domain AND c.state_id=s.state_id AND c.slot_kind=s.slot_kind AND c.revision=s.revision AND c.digest=s.digest WHERE s.domain=? AND s.slot_kind=? ORDER BY s.updated_at DESC,s.state_id').all(domain,slotKind)};}
 readWorkingSnapshot({domain,stateId,recoveryRevision=null,recoveryMetadataOnly=false,compactEqualDraft=false}){
  const t=this.identity({domain,stateId});return this.db.transaction(()=>{
   const compact=(compactEqualDraft===true||compactEqualDraft==='true')&&recoveryRevision===null&&domain!=='visualize';
   const committedRow=this.#readSlot(t),draftRow=this.#readSlot({...t,slotKind:recoveryRevision===null?'DRAFT':'RECOVERY',storageRevision:recoveryRevision},{deferPayload:compact}),committed=committedRow.receipt;
   let draft=draftRow.receipt;
   const header=compact&&committed.state==='READY'&&draft.state==='READY'?equalDraftHeader(draftRow.bytes,committedRow.bytes):null;
   if(compact&&draft.state==='READY'&&!header)draft={...draft,payload:JSON.parse(draftRow.bytes)};
   const recovery=this.read({...t,slotKind:'RECOVERY',metadataOnly:recoveryMetadataOnly});
   // Both stored rows were independently hashed by #readSlot. Reconstruct
   // the exact complete draft envelope digest using the verified committed
   // bytes, not object identity or revision equality alone. A different or
   // stale draft, recovery revision, or legacy client receives full content.
   const e=header??draft.payload;
   if(compact&&committed.state==='READY'&&draft.state==='READY'&&e?.schema==='cep.domain.draft.v1'&&e.domain===domain&&e.baseStateId===stateId&&e.baseRevision===committed.revision&&e.operation==='AUTOSAVE_DRAFT_ONLY'&&e.authorityMutation===false&&e.formalTransition===false&&e.resolution===undefined&&Object.hasOwn(e,'payload')){
    const h=createHash('sha256');h.update('{');let first=true;
    for(const key of Object.keys(e).sort()){h.update((first?'':',')+JSON.stringify(key)+':');h.update(key==='payload'?committedRow.bytes:canonicalJson(e[key]));first=false;}
    if(h.update('}').digest('hex')===draft.digest){
     const {payload,...metadata}=e;
     draft={...draft,payload:metadata,payloadReference:{protocol:'cep.domain.snapshot.equal-committed.v1',sourceRevision:committed.revision,sourceDigest:committed.digest,draftDigest:draft.digest}};
    }
   }
   // A rejected header is not a partial payload. Restore the exact full
   // original envelope, including any differing, stale or noncanonical body.
   if(header&&!draft.payloadReference)draft={...draft,payload:JSON.parse(draftRow.bytes)};
   return {ok:true,committed,draft,recovery,snapshotEpoch:sha256(canonicalJson({schema:'cep.domain.snapshot-epoch.v2',slots:[committed,draft,recovery].map(({slotIdentity,revision,digest=null,state})=>({slotIdentity,revision,digest,state}))})),slotIdentity:t,atomicSnapshot:true};
  });
 }
 intent(input){
  const t=this.identity(input),{payload,workingBase=null,expectedRevision,operationId}=input;
  if(payload===undefined||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)fail('WORKING_INTENT_INVALID');id(operationId);
  return this.#admitIntent(t,{payloadJson:canonicalParsedJson(payload),baseJson:canonicalJson(workingBase),expectedRevision,operationId});
 }
 /** Derive a preservation envelope from the exact already-confirmed COMMITTED
  * bytes. No second client upload, no duplicate logical graph construction.
  * The ordinary pending-intent, slot CAS and independent confirmation remain. */
 intentFromCommitted(input){
  const t=this.identity(input),{expectedRevision,operationId,sourceRevision,sourceDigest,sourceOperationId,sourceIntentDigest,operation,binding=null}=input;
  if(t.slotKind==='COMMITTED'||operation!==(t.slotKind==='DRAFT'?'AUTOSAVE_DRAFT_ONLY':'RECOVERY_POINT_ONLY')||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||!Number.isSafeInteger(sourceRevision)||sourceRevision<1||!/^([0-9a-f]{64})$/.test(sourceDigest||'')||!/^([0-9a-f]{64})$/.test(sourceIntentDigest||''))fail('WORKING_PRESERVATION_SOURCE_INVALID');
  id(operationId);id(sourceOperationId);
  return this.db.transaction(()=>{
   const current=this.db.prepare("SELECT revision,digest,payload_json FROM domain_working_slots WHERE domain=? AND state_id=? AND slot_kind='COMMITTED'").get(t.domain,t.stateId);
   const source=this.db.prepare("SELECT intent_digest,receipt_json FROM domain_working_slot_operations WHERE domain=? AND state_id=? AND slot_kind='COMMITTED' AND operation_id=?").get(t.domain,t.stateId,sourceOperationId);
   const confirmed=this.db.prepare("SELECT expected_revision,intent_digest,status FROM domain_working_pending_intents WHERE domain=? AND state_id=? AND slot_kind='COMMITTED' AND operation_id=?").get(t.domain,t.stateId,sourceOperationId);
   if(!current||current.revision!==sourceRevision||current.digest!==sourceDigest||!source||source.intent_digest!==sourceIntentDigest||!confirmed||confirmed.status!=='COMMITTED_CURRENT'||confirmed.expected_revision+1!==sourceRevision||confirmed.intent_digest!==sourceIntentDigest)fail('WORKING_DRAFT_BASE_REVISION_CONFLICT');
   const receipt=JSON.parse(source.receipt_json);
   if(receipt.persisted!==true||receipt.operationId!==sourceOperationId||receipt.intentDigest!==sourceIntentDigest||receipt.revision!==sourceRevision||receipt.digest!==sourceDigest||receipt.slotIdentity?.domain!==t.domain||receipt.slotIdentity?.stateId!==t.stateId||receipt.slotIdentity?.slotKind!=='COMMITTED')fail('WORKING_PRESERVATION_SOURCE_INVALID');
   const committedBytes=decodeIndependentPayload(current.payload_json);
   if(sha256(committedBytes)!==sourceDigest)fail('WORKING_STATE_DIGEST_MISMATCH');
   const metadata={schema:'cep.domain.draft.v1',domain:t.domain,baseStateId:t.stateId,baseRevision:sourceRevision,operation,binding,authorityMutation:false,formalTransition:false};
   const payloadJson='{'+[...Object.keys(metadata),'payload'].sort().map(key=>JSON.stringify(key)+':'+(key==='payload'?committedBytes:canonicalJson(metadata[key]))).join(',')+'}';
   return this.#admitIntent(t,{payloadJson,baseJson:canonicalJson({stateId:t.stateId,revision:sourceRevision}),expectedRevision,operationId});
  });
 }
 /** Compact admission for a non-encoded COMMITTED JSON object. The prior
  * stored revision and exact bytes bind every omitted field; the caller's
  * independently computed target digest binds the complete reconstruction.
  * The normal durable intent, operation identity, CAS and confirmation follow. */
 intentFromDelta(input,tree=false){
  const t=this.identity(input),{expectedRevision,operationId,baseDigest,targetDigest,set,remove,edits}=input;
  const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
  if(t.slotKind!=='COMMITTED'||t.domain==='visualize'||t.stateId==='user-structure'&&['library','learn','notes'].includes(t.domain)||input.payload!==undefined||input.workingBase!=null||!Number.isSafeInteger(expectedRevision)||expectedRevision<1||!/^[a-f0-9]{64}$/.test(baseDigest||'')||!/^[a-f0-9]{64}$/.test(targetDigest||'')||(tree?(set!==undefined||remove!==undefined||!Array.isArray(edits)||edits.length>256||Buffer.byteLength(JSON.stringify({edits}))>65536):(edits!==undefined||!object(set)||!Array.isArray(remove)||remove.some(key=>typeof key!=='string'||Object.hasOwn(set,key))||new Set(remove).size!==remove.length||Buffer.byteLength(JSON.stringify({set,remove}))>65536)))fail('WORKING_DELTA_INVALID');
  id(operationId);
  return this.db.transaction(()=>{
   const row=this.db.prepare("SELECT revision,digest,payload_json FROM domain_working_slots WHERE domain=? AND state_id=? AND slot_kind='COMMITTED'").get(t.domain,t.stateId);
   if(!row||row.revision!==expectedRevision||row.digest!==baseDigest)fail('WORKING_STATE_REVISION_CONFLICT');
   const previous=decodeIndependentPayload(row.payload_json);
   if(sha256(previous)!==baseDigest)fail('WORKING_STATE_DIGEST_MISMATCH');
   const prior=JSON.parse(previous);
   if(!object(prior))fail('WORKING_DELTA_INVALID');
   let next;
   if(tree){
    // Typed own-property paths only. Individual array indices cannot grow or
    // shrink an array; an exact bounded tail replaces only the suffix. Validate
    // all path overlaps before applying and verify the complete target digest.
    const paths=[];
    for(const edit of edits){
     if(!object(edit)||!['set','remove','tail'].includes(edit.op)||!Array.isArray(edit.path)||edit.path.length<1||edit.path.length>64||edit.path.some(key=>typeof key!=='string'&&(!Number.isSafeInteger(key)||key<0))||Object.hasOwn(edit,'value')!==(edit.op==='set'))fail('WORKING_DELTA_INVALID');
     if(edit.op==='tail'?(!Number.isSafeInteger(edit.start)||edit.start<0||!Array.isArray(edit.values)):Object.hasOwn(edit,'start')||Object.hasOwn(edit,'values'))fail('WORKING_DELTA_INVALID');
     if(paths.some(path=>path.slice(0,Math.min(path.length,edit.path.length)).every((key,i)=>key===edit.path[i])))fail('WORKING_DELTA_INVALID');
     paths.push(edit.path);
    }
    for(const edit of edits){
     let owner=prior;
     const valid=(value,key)=>Array.isArray(value)?Number.isSafeInteger(key)&&key>=0&&key<value.length:object(value)&&typeof key==='string';
     for(const key of edit.path.slice(0,-1)){if(!valid(owner,key)||!Object.hasOwn(owner,key))fail('WORKING_DELTA_INVALID');owner=owner[key];}
     const key=edit.path[edit.path.length-1];
     if(!valid(owner,key))fail('WORKING_DELTA_INVALID');
     if(edit.op==='remove'){if(Array.isArray(owner)||!Object.hasOwn(owner,key))fail('WORKING_DELTA_INVALID');delete owner[key];}
     else if(edit.op==='tail'){if(!Object.hasOwn(owner,key)||!Array.isArray(owner[key])||edit.start>owner[key].length)fail('WORKING_DELTA_INVALID');Object.defineProperty(owner,key,{value:owner[key].slice(0,edit.start).concat(edit.values),enumerable:true,configurable:true,writable:true});}
     else Object.defineProperty(owner,key,{value:edit.value,enumerable:true,configurable:true,writable:true});
    }
    next=prior;
   }else{
    if(remove.some(key=>!Object.hasOwn(prior,key)))fail('WORKING_DELTA_INVALID');
    const removed=new Set(remove);next=Object.fromEntries([...Object.entries(prior).filter(([key])=>!removed.has(key)&&!Object.hasOwn(set,key)),...Object.entries(set)]);
   }
   const payloadJson=canonicalParsedJson(next);
   if(sha256(payloadJson)!==targetDigest)fail('WORKING_DELTA_TARGET_DIGEST_MISMATCH');
   return this.#admitIntent(t,{payloadJson,baseJson:canonicalJson(null),expectedRevision,operationId});
  });
 }
 #admitIntent(t,{payloadJson,baseJson,expectedRevision,operationId}){
  const matchDigest=workingIntentDigest(t,payloadJson,baseJson),intentDigest=workingIntentDigest(t,payloadJson,baseJson,expectedRevision);
  return this.db.transaction(()=>{
   const same=this.db.prepare('SELECT operation_id,expected_revision,intent_digest,status FROM domain_working_pending_intents WHERE domain=? AND state_id=? AND slot_kind=? AND operation_id=?').get(t.domain,t.stateId,t.slotKind,operationId);
   if(same&&same.intent_digest!==intentDigest)fail('WORKING_STATE_OPERATION_CONFLICT');
   const row=same||this.db.prepare("SELECT operation_id,expected_revision,intent_digest,status FROM domain_working_pending_intents WHERE domain=? AND state_id=? AND slot_kind=? AND match_digest=? AND status IN ('PENDING','OUTCOME_UNKNOWN') ORDER BY created_at,operation_id LIMIT 1").get(t.domain,t.stateId,t.slotKind,matchDigest);
   if(row)return {ok:true,persisted:true,operationId:row.operation_id,expectedRevision:row.expected_revision,intentDigest:row.intent_digest,status:row.status,slotIdentity:t,admittedPayloadCommit:true};
   const now=stamp();this.db.prepare('INSERT INTO domain_working_pending_intents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(t.domain,t.stateId,t.slotKind,operationId,expectedRevision,matchDigest,intentDigest,encodeIndependentPayload(payloadJson),baseJson,'PENDING',now,now);
   return {ok:true,persisted:true,operationId,expectedRevision,intentDigest,status:'PENDING',slotIdentity:t,admittedPayloadCommit:true};
  });
 }
 operation(input){const t=this.identity(input);id(input.operationId);return this.db.transaction(()=>{const row=this.db.prepare('SELECT * FROM domain_working_slot_operations WHERE domain=? AND state_id=? AND slot_kind=? AND operation_id=?').get(t.domain,t.stateId,t.slotKind,input.operationId),current=this.read({...t,metadataOnly:true});if(!row)return {ok:true,found:false,currentRevision:current.revision,slotIdentity:t};const receipt=JSON.parse(row.receipt_json),historical=this.read({...t,storageRevision:receipt.revision,metadataOnly:true});if(historical.digest!==receipt.digest)fail('WORKING_OPERATION_HISTORY_MISMATCH');return {...receipt,found:true,currentRevision:current.revision,currentStateMatches:current.revision===receipt.revision&&current.digest===receipt.digest,historicalReplay:current.revision!==receipt.revision}});}
 settle(input){const t=this.identity(input);id(input.operationId);const allowed=['OUTCOME_UNKNOWN','COMMITTED_CURRENT','COMMITTED_SUPERSEDED','KNOWN_NOT_COMMITTED','CONFLICT'];if(!allowed.includes(input.status))fail('WORKING_INTENT_STATUS_INVALID');return this.db.transaction(()=>this.#settleVerified(input,this.operation(input)));}
 #settleVerified(input,op){const t=this.identity(input);if(input.status==='COMMITTED_CURRENT'&&(!op.found||!op.currentStateMatches))fail('WORKING_INTENT_CURRENT_READBACK_REQUIRED');if(input.status==='COMMITTED_SUPERSEDED'&&(!op.found||op.currentStateMatches))fail('WORKING_INTENT_SUPERSESSION_REQUIRED');if(input.status==='KNOWN_NOT_COMMITTED'&&op.found)fail('WORKING_INTENT_COMMITTED');const priorState=this.db.prepare('SELECT status FROM domain_working_pending_intents WHERE domain=? AND state_id=? AND slot_kind=? AND operation_id=?').get(t.domain,t.stateId,t.slotKind,input.operationId)?.status;const terminal=new Set(['COMMITTED_SUPERSEDED','KNOWN_NOT_COMMITTED','CONFLICT']);if(priorState&&(terminal.has(priorState)&&priorState!==input.status||priorState==='COMMITTED_CURRENT'&&!['COMMITTED_CURRENT','COMMITTED_SUPERSEDED'].includes(input.status)))fail('WORKING_INTENT_STATUS_REGRESSION');const changed=this.db.prepare('UPDATE domain_working_pending_intents SET status=?,updated_at=? WHERE domain=? AND state_id=? AND slot_kind=? AND operation_id=?').run(input.status,stamp(),t.domain,t.stateId,t.slotKind,input.operationId);return {ok:changed.changes===1,persisted:changed.changes===1,status:input.status,slotIdentity:t,operationId:input.operationId};}
 // Exact current-slot and historical-operation verification is performed by
 // the provider before settlement, in ONE transaction. The client supplies
 // the digest independently computed over its own admitted wire payload.
 confirm(input){const t=this.identity(input);id(input.operationId);
  if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.revision!==input.expectedRevision+1||!/^[a-f0-9]{64}$/.test(input.digest||'')||!/^[a-f0-9]{64}$/.test(input.intentDigest||''))fail('WORKING_CONFIRM_IDENTITY_INVALID');
  return this.db.transaction(()=>{
   const op=this.operation({...t,operationId:input.operationId});
   if(!op.found||op.persisted!==true||op.operationId!==input.operationId||op.intentDigest!==input.intentDigest||op.revision!==input.revision||op.digest!==input.digest)fail('WORKING_STATE_CURRENT_READBACK_REQUIRED');
   if(!op.currentStateMatches){
    const settled=this.#settleVerified({...t,operationId:input.operationId,status:'COMMITTED_SUPERSEDED'},op);
    return {ok:false,code:'WORKING_STATE_CURRENT_READBACK_REQUIRED',found:true,currentStateMatches:false,settledStatus:settled.status,currentRevision:op.currentRevision,slotIdentity:t};
   }
   const settled=this.#settleVerified({...t,operationId:input.operationId,status:'COMMITTED_CURRENT'},op);
   if(settled.persisted!==true)fail('WORKING_INTENT_SETTLEMENT_REQUIRED');
   return {...op,confirmed:true,readback:true,settledStatus:settled.status,confirmationProtocol:'cep.domain.confirm.v1',integrityScope:'EXACT_CURRENT_AND_OPERATION_BYTES'};
  });
 }
 readPublished({domain,objectId,revisionId}){
  if(!['scenarios','labs','enterprise'].includes(domain))fail('W03_PUBLICATION_DOMAIN_REQUIRED');id(objectId);id(revisionId);
  const row=this.db.prepare('SELECT * FROM w03_published_revisions WHERE domain=? AND object_id=? AND revision_id=?').get(domain,objectId,revisionId);
  if(!row)return {ok:true,found:false,domain,objectId,revisionId};if(sha256(row.definition_json)!==row.definition_digest)fail('W03_PUBLICATION_DIGEST_MISMATCH');
  const working=this.read({domain,stateId:row.state_id,slotKind:'COMMITTED',storageRevision:row.working_revision});
  if(domain==='enterprise'){
   const payload=working.payload,record=payload?.publishedRevisions?.find(x=>x.revisionId===revisionId);
   if(payload?.authoring!=='PUBLISHED'||payload?.revisionId!==revisionId||payload?.enterpriseId!==objectId||payload?.publicationIdentity?.operationId!==row.operation_id||canonicalJson(record)!==row.definition_json||record?.canonicalPublication!==true)fail('W03_PUBLICATION_WORKING_REFERENCE_MISMATCH');
  }else if(working.payload?.publicationIdentity?.operationId!==row.operation_id||working.payload?.lifecycle!=='PUBLISHED'||canonicalJson(working.payload.definition)!==row.definition_json)fail('W03_PUBLICATION_WORKING_REFERENCE_MISMATCH');
  return {ok:true,found:true,immutable:true,domain,objectId,revisionId,operationId:row.operation_id,definition:JSON.parse(row.definition_json),definitionDigest:row.definition_digest,workingRevision:row.working_revision,stateId:row.state_id,sourceRefs:JSON.parse(row.source_refs_json)};
 }
 publish(input){
  const t=this.identity(input);
  if(t.domain==='enterprise')return this.publishEnterprise(input,t);
  const payload=input.payload,definition=payload?.definition,identity=payload?.publicationIdentity;
  if(!['scenarios','labs'].includes(t.domain)||t.slotKind!=='COMMITTED'||payload?.domain!==t.domain||payload?.schema!=='cep.'+t.domain+'.working.v1'||payload?.externalAuthority!==false||payload?.lifecycle!=='PUBLISHED'||payload?.pendingPublication!==null||!identity||identity.domain!==t.domain||identity.objectId!==definition?.id||identity.revisionId!==definition?.revision||identity.operationId!==input.operationId||payload.version!==identity.sourceDomainVersion+1||!Number.isSafeInteger(identity.sourceDomainVersion)||identity.sourceDomainVersion<1)fail('W03_PUBLICATION_PAYLOAD_INVALID');
  id(definition.id);id(definition.revision);id(input.operationId);
  return this.db.transaction(()=>{
   const prior=this.readPublished(identity),current=this.read(t);
   if(prior.found){if(prior.operationId!==input.operationId||canonicalJson(prior.definition)!==canonicalJson(definition))fail('W03_PUBLICATION_REVISION_CONFLICT');return this.save(input);}
   if(current.revision!==input.expectedRevision)fail('WORKING_STATE_REVISION_CONFLICT');
   if(current.payload&&(current.payload.definition?.id!==definition.id||current.payload.version>identity.sourceDomainVersion))fail('W03_PUBLICATION_STALE_SOURCE');
   const context=identity.validationContext||{},sourceRefs=[];
   let validation;
   if(t.domain==='scenarios'){
    const resolver=ref=>{const row=this.readPublished({domain:'labs',objectId:ref.id,revisionId:ref.revision});if(!row.found)return null;sourceRefs.push({domain:'labs',id:ref.id,revision:ref.revision,digest:row.definitionDigest});return {...row.definition,lifecycle:'PUBLISHED'};};
    validation=new W03ScenarioDomain({definition}).validate({...context,resolveLab:resolver});
   }else{const owner=new W03LabDomain({definition});validation=owner.validate();if(owner.capabilityPreflight(context).status!=='READY')fail('LAB_PROVIDER_PREFLIGHT_REQUIRED_BEFORE_PUBLISH');}
   if(validation.ok!==true)fail('W03_PUBLICATION_VALIDATION_REQUIRED');
   if(!Array.isArray(payload.publishedRevisions)||canonicalJson(payload.publishedRevisions.at(-1))!==canonicalJson(definition))fail('W03_PUBLICATION_HISTORY_REQUIRED');
   const receipt=this.save(input),bytes=canonicalJson(definition);
   this.db.prepare('INSERT INTO w03_published_revisions VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(t.domain,definition.id,definition.revision,input.operationId,bytes,sha256(bytes),t.stateId,'COMMITTED',receipt.revision,canonicalJson(sourceRefs),stamp());
   const checked=this.readPublished(identity);if(!checked.found||checked.operationId!==input.operationId)fail('W03_PUBLICATION_READBACK_FAILED');return receipt;
  });
 }
  /** Native W03 Enterprise immutable publication, reusing the sole internal SQLite
   *  DomainWorkingStateProvider and existing canonical published-revision table.
   *  This does not assert an external Enterprise inventory or start a Run. */
  publishEnterprise(input,t=this.identity(input)){
   const next=input.payload,identity=next?.publicationIdentity,record=next?.publishedRevisions?.at(-1),seal=record?.sealedRelationState;
   if(t.slotKind!=='COMMITTED'||t.stateId!=='current'||next?.domain!=='enterprise'||next?.schema!=='cep.enterprise.working.v1'||next?.externalAuthority!==false||next?.authoring!=='PUBLISHED'||next?.dirty!==false||!identity||identity.domain!=='enterprise'||identity.objectId!==next.enterpriseId||identity.revisionId!==next.revisionId||identity.operationId!==input.operationId||identity.sourceDomainVersion+1!==next.version||!Number.isSafeInteger(identity.sourceDomainVersion)||identity.sourceDomainVersion<1)fail('ENTERPRISE_PUBLICATION_PAYLOAD_INVALID');
   id(identity.objectId);id(identity.revisionId);id(input.operationId);
   if(!record||record.revisionId!==identity.revisionId||record.authoring!=='PUBLISHED'||record.enterpriseId!==next.enterpriseId||record.version!==next.version||record.canonicalPublication!==true||!seal||canonicalJson(seal.nodes)!==canonicalJson(next.relationState?.nodes)||canonicalJson(seal.records)!==canonicalJson(next.relationState?.records)||seal.version!==next.relationState?.version||record.relationCount!==seal.records.length||record.baselineDigest!==next.baseline?.digest||record.twinId!==next.twinId||next.relationState?.canonicalProductTruth!==false)fail('ENTERPRISE_PUBLISHED_SNAPSHOT_INVALID');
   if(!next.baseline?.id||!next.baseline?.revision||!next.baseline?.digest||next.baseline.status!=='AVAILABLE'||next.twinBinding!=='BOUND'||!Array.isArray(seal.nodes)||!Array.isArray(seal.records))fail('ENTERPRISE_PINNED_BASELINE_REQUIRED');
   const ids=new Set(),edgeIds=new Set();for(const node of seal.nodes){if(!node?.id||ids.has(node.id))fail('ENTERPRISE_PUBLISHED_OBJECT_ID_INVALID');ids.add(node.id);}for(const edge of seal.records){if(!edge?.id||edgeIds.has(edge.id)||!ids.has(edge.source)||!ids.has(edge.target)||edge.source===edge.target)fail('ENTERPRISE_PUBLISHED_EDGE_INVALID');edgeIds.add(edge.id);}
   return this.db.transaction(()=>{
    const prior=this.readPublished({domain:'enterprise',objectId:identity.objectId,revisionId:identity.revisionId}),current=this.read(t);
    if(prior.found){if(prior.operationId!==input.operationId||canonicalJson(prior.definition)!==canonicalJson(record))fail('ENTERPRISE_PUBLICATION_REVISION_CONFLICT');return this.save(input);}
    if(current.revision!==input.expectedRevision)fail('WORKING_STATE_REVISION_CONFLICT');
    const before=current.payload;
    if(!before||before.domain!=='enterprise'||before.authoring!=='VALIDATED'||before.version!==identity.sourceDomainVersion||before.enterpriseId!==next.enterpriseId||before.revisionId!==next.revisionId||before.twinId!==next.twinId||before.baseline?.digest!==next.baseline.digest||canonicalJson(before.relationState)!==canonicalJson(next.relationState)||canonicalJson(before.publishedRevisions)!==canonicalJson(next.publishedRevisions.slice(0,-1)))fail('ENTERPRISE_PUBLICATION_STALE_SOURCE');
    const validationSeal=canonicalJson({enterpriseId:before.enterpriseId,revisionId:before.revisionId,twinId:before.twinId,baseline:before.baseline,twinBinding:before.twinBinding,relationState:{nodes:before.relationState.nodes,records:before.relationState.records,version:before.relationState.version},version:before.version});
    if(before.validationSeal!==validationSeal||next.validationSeal!==before.validationSeal)fail('ENTERPRISE_PUBLICATION_UNVALIDATED_SOURCE');
    const receipt=this.save(input),bytes=canonicalJson(record),refs=[{domain:'enterprise',id:identity.objectId,revisionId:identity.revisionId,baselineId:next.baseline.id,baselineRevision:next.baseline.revision,baselineDigest:next.baseline.digest,canonicalInventory:false}];
    this.db.prepare('INSERT INTO w03_published_revisions VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(t.domain,identity.objectId,identity.revisionId,input.operationId,bytes,sha256(bytes),t.stateId,'COMMITTED',receipt.revision,canonicalJson(refs),stamp());
    const checked=this.readPublished(identity);if(!checked.found||checked.operationId!==input.operationId||checked.definitionDigest!==sha256(bytes))fail('ENTERPRISE_PUBLICATION_READBACK_FAILED');
    return {...receipt,sourceAuthorityAdmitted:true,publicationOwner:'DomainWorkingStateProvider'};
   });
  }
 save(input){
  const t=this.identity(input),{expectedRevision,payload,workingBase=null,operationId=null}=input;
  if(t.stateId==='user-structure'&&['library','learn','notes'].includes(t.domain)&&input[ORGANIZATION_WRITE_AUTHORITY]!==true)fail('STRUCTURE_TYPED_PROVIDER_REQUIRED');
  if(input.commitAdmittedPayload===true){
   if(payload!==undefined||workingBase!==null||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)fail('WORKING_ADMITTED_PAYLOAD_REQUEST_INVALID');
   id(operationId);
   return this.db.transaction(()=>{
    const pending=this.db.prepare('SELECT expected_revision,intent_digest,status,payload_json,working_base_json FROM domain_working_pending_intents WHERE domain=? AND state_id=? AND slot_kind=? AND operation_id=?')
     .get(t.domain,t.stateId,t.slotKind,operationId);
    if(!pending||pending.expected_revision!==expectedRevision||pending.intent_digest!==input.intentDigest)fail('WORKING_ADMITTED_PAYLOAD_IDENTITY_MISMATCH');
    if(pending.status==='KNOWN_NOT_COMMITTED'||pending.status==='CONFLICT')fail('WORKING_STATE_OPERATION_FENCED');
    const bytes=decodeIndependentPayload(pending.payload_json),workingBase=JSON.parse(pending.working_base_json);
    // Admit the precise stored canonical intent bytes, not a second
    // serialization/compression of the same (possibly very large) snapshot.
    const intentDigest=workingIntentDigest(t,bytes,canonicalJson(workingBase),expectedRevision);
    if(intentDigest!==pending.intent_digest)fail('WORKING_ADMITTED_PAYLOAD_IDENTITY_MISMATCH');
    const payload=JSON.parse(bytes);
    return this.#commitPayload(t,{expectedRevision,payload,workingBase,operationId,bytes,intentDigest,encoded:pending.payload_json});
   });
  }
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)fail('WORKING_STATE_EXPECTED_REVISION_REQUIRED');if(payload===undefined)fail('WORKING_STATE_PAYLOAD_REQUIRED');
  const bytes=canonicalParsedJson(payload);
  const intentDigest=workingIntentDigest(t,bytes,canonicalJson(workingBase),expectedRevision);
  return this.#commitPayload(t,{expectedRevision,payload,workingBase,operationId,bytes,intentDigest});
 }
 #commitPayload(t,{expectedRevision,payload,workingBase,operationId,bytes,intentDigest,encoded=undefined}){
  return this.db.transaction(()=>{
   if(operationId){id(operationId);const prior=this.db.prepare('SELECT * FROM domain_working_slot_operations WHERE domain=? AND state_id=? AND slot_kind=? AND operation_id=?').get(t.domain,t.stateId,t.slotKind,operationId);if(prior){if(prior.intent_digest!==intentDigest)fail('WORKING_STATE_OPERATION_CONFLICT');return {...this.operation({...t,operationId}),idempotentReplay:true};}
    const pending=this.db.prepare('SELECT intent_digest,status FROM domain_working_pending_intents WHERE domain=? AND state_id=? AND slot_kind=? AND operation_id=?').get(t.domain,t.stateId,t.slotKind,operationId);if(pending&&pending.intent_digest!==intentDigest)fail('WORKING_STATE_OPERATION_CONFLICT');if(pending&&['KNOWN_NOT_COMMITTED','CONFLICT'].includes(pending.status))fail('WORKING_STATE_OPERATION_FENCED');}
   if(t.slotKind!=='COMMITTED'){
    const required=t.slotKind==='DRAFT'?'AUTOSAVE_DRAFT_ONLY':'RECOVERY_POINT_ONLY';
    if(!workingBase||workingBase.stateId!==t.stateId||payload.operation!==required||payload.schema!=='cep.domain.draft.v1'||payload.domain!==t.domain||payload.baseStateId!==t.stateId||payload.baseRevision!==workingBase.revision||payload.authorityMutation!==false||payload.formalTransition!==false)fail('WORKING_DRAFT_ENVELOPE_INVALID');
    if(this.read({...t,slotKind:'COMMITTED',metadataOnly:true}).revision!==workingBase.revision)fail('WORKING_DRAFT_BASE_REVISION_CONFLICT');
   }else if(workingBase)fail('WORKING_COMMITTED_BASE_NOT_ALLOWED');
   const current=this.read({...t,metadataOnly:true});if(current.revision!==expectedRevision)fail('WORKING_STATE_REVISION_CONFLICT');
   const revision=current.revision+1,digest=sha256(bytes),time=stamp(),stored=encoded??encodeIndependentPayload(bytes);
   this.db.prepare('INSERT INTO domain_working_slot_versions VALUES(?,?,?,?,?,?,?)').run(t.domain,t.stateId,t.slotKind,revision,stored,digest,time);
   // SQL projections and custody consumers use the COMMITTED JSON directly.
   // DRAFT/RECOVERY are independently readable complete envelopes, not SQL
   // projection inputs. Reuse the admitted lossless encoding for their
   // current row as well; no reference to the committed or historical row.
   // #readSlot already verifies the expanded bytes for either representation.
   const currentStored=t.slotKind==='COMMITTED'?bytes:stored;
   this.db.prepare('INSERT INTO domain_working_slots VALUES(?,?,?,?,?,?,?) ON CONFLICT(domain,state_id,slot_kind) DO UPDATE SET revision=excluded.revision,payload_json=excluded.payload_json,digest=excluded.digest,updated_at=excluded.updated_at').run(t.domain,t.stateId,t.slotKind,revision,currentStored,digest,time);
   if(t.slotKind==='COMMITTED'&&['enterprise','labs','scenarios'].includes(t.domain)){const objectId=t.domain==='enterprise'?payload?.enterpriseId:payload?.definition?.id,title=t.domain==='enterprise'?payload?.enterpriseId:payload?.definition?.title;this.db.prepare('INSERT INTO domain_working_catalog VALUES(?,?,?,?,?,?,?) ON CONFLICT(domain,state_id,slot_kind) DO UPDATE SET revision=excluded.revision,digest=excluded.digest,object_id=excluded.object_id,title=excluded.title').run(t.domain,t.stateId,t.slotKind,revision,digest,objectId==null?null:String(objectId),title==null?null:String(title));}
   const receipt={ok:true,persisted:true,revision,currentRevision:revision,digest,operationId,intentDigest,slotIdentity:t,currentStateMatches:true,sourceAuthorityAdmitted:false,confirmationProtocol:'cep.domain.confirm.v1'};
   if(operationId)this.db.prepare('INSERT INTO domain_working_slot_operations VALUES(?,?,?,?,?,?)').run(t.domain,t.stateId,t.slotKind,operationId,intentDigest,canonicalJson(receipt));
   // Pending stays unresolved until the caller proves the current operation and payload independently.
   return receipt;
  });
 }
}

/** Immutable sealed facts and mutable AAR are separate rows with separate CAS revisions. */
export class SealedResultsProvider{
 constructor(provider){this.db=provider.connection;}
 ref(ref){id(ref?.resultId);id(ref?.revisionId);id(ref?.manifestDigest);return ref;}
 read(ref){this.ref(ref);const row=this.db.prepare('SELECT * FROM sealed_results WHERE result_id=? AND revision_id=?').get(ref.resultId,ref.revisionId);if(!row)fail('SEALED_RESULT_NOT_FOUND');if(ref.manifestDigest!==row.manifest_digest)fail('RESULT_MANIFEST_DIGEST_CONFLICT');if(sha256(row.payload_json)!==row.payload_digest)fail('SEALED_RESULT_PAYLOAD_DIGEST_MISMATCH');return {ok:true,record:JSON.parse(row.payload_json),digest:row.payload_digest};}
 catalog(){const rows=this.db.prepare('SELECT * FROM sealed_results ORDER BY created_at DESC,result_id,revision_id').all();return {ok:true,state:rows.length?'AVAILABLE':'EMPTY',records:rows.map(row=>this.read({resultId:row.result_id,revisionId:row.revision_id,manifestDigest:row.manifest_digest}).record),aar:this.db.prepare('SELECT * FROM result_aar ORDER BY result_id,revision_id').all().map(row=>{if(sha256(row.payload_json)!==row.digest)fail('AAR_PAYLOAD_DIGEST_MISMATCH');return JSON.parse(row.payload_json);})};}
 admit({record}){this.ref(record);if(record.sealed!==true||!Array.isArray(record.recordedEvents)||!record.sourceRunInputRef?.runId)fail('SEALED_RUN_RESULT_REQUIRED');if(!['STOPPED','COMPLETED','FAILED'].includes(record.outcome)||!Number.isSafeInteger(record.sourceRunInputRef.runVersion))fail('RECONCILED_TERMINAL_RUN_REQUIRED');const bytes=canonicalJson(record),digest=sha256(bytes);return this.db.transaction(()=>{const existing=this.db.prepare('SELECT * FROM sealed_results WHERE result_id=? AND revision_id=?').get(record.resultId,record.revisionId);if(existing){if(existing.payload_digest!==digest||existing.manifest_digest!==record.manifestDigest)fail('SEALED_RESULT_IMMUTABLE_CONFLICT');return {ok:true,persisted:true,idempotentReplay:true,digest};}const sourceRef=record.sourceRunInputRef;
   if(!Number.isSafeInteger(sourceRef.storageRevision)||sourceRef.storageRevision<1||typeof sourceRef.storageDigest!=='string')fail('SEALED_RESULT_RUN_SNAPSHOT_REQUIRED');
   // The existing immutable COMMITTED history is the Runs source, never mutable runs/current.
   // This check and Result insertion share one BEGIN IMMEDIATE on the existing SQLite owner.
   const stateId=sourceRef.stateId??'current';
   if(stateId!=='current'&&(!/^node:(labs|enterprise|scenarios):/.test(stateId)||!stateId.includes(':native:')))fail('SEALED_RESULT_RUN_SLOT_INVALID');
   const source=new DomainWorkingStateProvider({connection:this.db}).read({domain:'runs',stateId,slotKind:'COMMITTED',storageRevision:sourceRef.storageRevision});
   if(source.state!=='READY'||source.digest!==sourceRef.storageDigest)fail('SEALED_RESULT_RUN_SNAPSHOT_MISMATCH');
   const run=source.payload,seal=run?.sealedReceipt;
   if(run?.schema!=='cep.runs.working.v1'||run.production!==true||run.runId!==sourceRef.runId||run.run?.id!==sourceRef.runId||run.run?.version!==sourceRef.runVersion||run.run.pending!==null||run.run.lifecycle!==record.outcome||run.manifest?.id!==sourceRef.manifestId||run.manifest?.digest!==record.manifestDigest||sourceRef.manifestDigest!==record.manifestDigest)fail('SEALED_RESULT_TERMINAL_RUN_MISMATCH');
   const terminal=(run.lifecycleTransitions||[]).findLast(row=>row.stage==='COMPLETED'&&row.accepted===true&&row.after?.version===run.run.version&&row.after?.id===run.runId&&row.after?.lifecycle===run.run.lifecycle);
   if(!terminal||canonicalJson(terminal.after)!==canonicalJson(run.run))fail('SEALED_RESULT_TERMINAL_TRANSITION_REQUIRED');
   if(!seal||seal.id!==record.resultId||seal.revision!==record.revisionId||seal.runId!==sourceRef.runId||seal.runVersion!==sourceRef.runVersion||seal.outcome!==record.outcome||seal.completeness!==record.completeness||canonicalJson(seal.events)!==canonicalJson(record.recordedEvents)||canonicalJson(seal.gaps)!==canonicalJson(record.recordedGaps))fail('SEALED_RESULT_SOURCE_FACTS_MISMATCH');
   if(run.manifest.mode==='NATIVE_DEVICE'){
    if(stateId==='current'||run.manifest.engine!=='NativeApplianceProvider'||seal.runtimeTruth!=='NATIVE_DEVICE'||
       record.provenance?.kind!=='CURRENT_NATIVE_DEVICE'||!terminal.nativeReceipt||
       canonicalJson(nativeRunEvents(run.runId,run.lifecycleTransitions))!==canonicalJson(seal.events))fail('SEALED_NATIVE_RESULT_PROVENANCE_INVALID');
    for(const transition of run.lifecycleTransitions.filter(row=>row.stage==='COMPLETED'&&row.accepted)){
     const proof=transition.nativeReceipt;
     const operation=proof&&this.db.prepare("SELECT result_json FROM native_appliance_operations WHERE id=? AND kind='run-lifecycle' AND state='COMMITTED'").get(proof.operationId);
     if(!operation||proof.runId!==run.runId||proof.invocationId!==transition.invocationId||
        canonicalJson(JSON.parse(operation.result_json))!==canonicalJson(proof))fail('SEALED_NATIVE_RESULT_OPERATION_MISMATCH');
    }
   }else if(stateId!=='current'||record.provenance?.kind==='CURRENT_NATIVE_DEVICE')fail('SEALED_RESULT_RUN_SLOT_INVALID');
   this.db.prepare('INSERT INTO sealed_results(result_id,revision_id,manifest_digest,payload_json,payload_digest,created_at) VALUES(?,?,?,?,?,?)').run(record.resultId,record.revisionId,record.manifestDigest,bytes,digest,stamp());return {ok:true,persisted:true,digest};});}
 /** Independent readback: distinguish a recorded historical operation from current AAR. */
 operation(input){
  const {operationId}=input,ref=input.ref||{resultId:input.resultId,revisionId:input.revisionId,manifestDigest:input.manifestDigest};
  this.ref(ref);id(operationId);
  return this.db.transaction(()=>{
   const row=this.db.prepare('SELECT intent_digest,receipt_json FROM result_aar_operations WHERE result_id=? AND revision_id=? AND operation_id=?').get(ref.resultId,ref.revisionId,operationId);
   if(!row)return {ok:true,found:false,operationId,resultRef:ref};
   const receipt=JSON.parse(row.receipt_json);
   if(receipt.operationId!==operationId||receipt.intentDigest!==row.intent_digest||receipt.resultRef?.manifestDigest!==ref.manifestDigest)fail('AAR_OPERATION_RECEIPT_INVALID');
   const current=this.db.prepare('SELECT analysis_revision,digest FROM result_aar WHERE result_id=? AND revision_id=?').get(ref.resultId,ref.revisionId);
   const match=!!current&&current.analysis_revision===receipt.revision&&current.digest===receipt.digest;
   return {...receipt,found:true,currentRevision:current?.analysis_revision||0,currentStateMatches:match,historicalReplay:!match};
  });
 }
 saveAar({ref,expectedRevision,analysis,operationId=null}){
  const facts=this.read(ref);
  if(!analysis||analysis.resultManifestDigest!==ref.manifestDigest||canonicalJson(analysis.resultRef)!==canonicalJson(ref)||analysis.factMutation!==false)fail('AAR_EXACT_RESULT_CONTEXT_REQUIRED');
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||analysis.revision!==expectedRevision+1||analysis.state!=='SAVED')fail('AAR_NEXT_REVISION_REQUIRED');
  if(!Array.isArray(analysis.revisions)||analysis.revisions.length!==analysis.revision)fail('AAR_HISTORY_REQUIRED');
  // The top-level current projection must be the exact latest immutable history row.
  // AAR hydrate already enforces this on the client; the server is authoritative.
  const latest=analysis.revisions.at(-1);
  const fields=['analysisId','revision','state','text','anchoredEventRefs','analysisDigest','resultRef','resultManifestDigest','factMutation'];
  if(operationId!==null)id(operationId);
  const bytes=canonicalJson(analysis),digest=sha256(bytes),intentDigest=sha256(canonicalJson({ref,expectedRevision,analysis}));
  return this.db.transaction(()=>{
   if(operationId!==null){
    const prior=this.db.prepare('SELECT intent_digest FROM result_aar_operations WHERE result_id=? AND revision_id=? AND operation_id=?').get(ref.resultId,ref.revisionId,operationId);
    if(prior&&prior.intent_digest!==intentDigest)fail('AAR_OPERATION_CONFLICT');
    // Preserve the immutable operation-key conflict contract even when the new
    // payload has an independently invalid top-level/latest history.
    if(!latest||fields.some(field=>canonicalJson(analysis[field])!==canonicalJson(latest[field])))fail('AAR_LATEST_HISTORY_MISMATCH');
    if(prior)return {...this.operation({ref,operationId}),idempotentReplay:true};
   }else if(!latest||fields.some(field=>canonicalJson(analysis[field])!==canonicalJson(latest[field])))fail('AAR_LATEST_HISTORY_MISMATCH');
   const existing=this.db.prepare('SELECT analysis_revision,payload_json,digest FROM result_aar WHERE result_id=? AND revision_id=?').get(ref.resultId,ref.revisionId),current=existing?.analysis_revision||0;
   if(existing&&sha256(existing.payload_json)!==existing.digest)fail('AAR_PAYLOAD_DIGEST_MISMATCH');
   if(current!==expectedRevision)fail('AAR_REVISION_CONFLICT');
   if(existing&&canonicalJson(analysis.revisions.slice(0,current))!==canonicalJson(JSON.parse(existing.payload_json).revisions))fail('AAR_COMMITTED_HISTORY_IMMUTABLE');
   if(analysis.revisions.some((row,index)=>row.revision!==index+1||typeof row.text!=='string'||row.state!=='SAVED'||row.factMutation!==false||row.resultManifestDigest!==ref.manifestDigest||canonicalJson(row.resultRef)!==canonicalJson(ref)))fail('AAR_REVISION_HISTORY_INVALID');
   const time=stamp();
   this.db.prepare('INSERT INTO result_aar_versions(result_id,revision_id,analysis_revision,payload_json,digest,updated_at) VALUES(?,?,?,?,?,?)').run(ref.resultId,ref.revisionId,analysis.revision,bytes,digest,time);
   this.db.prepare('INSERT INTO result_aar(result_id,revision_id,analysis_revision,payload_json,digest,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(result_id,revision_id) DO UPDATE SET analysis_revision=excluded.analysis_revision,payload_json=excluded.payload_json,digest=excluded.digest,updated_at=excluded.updated_at').run(ref.resultId,ref.revisionId,analysis.revision,bytes,digest,time);
   if(this.read(ref).digest!==facts.digest)fail('SEALED_FACT_MUTATION_DETECTED');
   const receipt={ok:true,persisted:true,revision:analysis.revision,digest,resultRef:ref,analysisId:analysis.analysisId,factMutation:false,sealedFactsDigest:facts.digest,operationId,intentDigest,currentStateMatches:true};
   if(operationId!==null)this.db.prepare('INSERT INTO result_aar_operations(result_id,revision_id,operation_id,intent_digest,receipt_json,created_at) VALUES(?,?,?,?,?,?)').run(ref.resultId,ref.revisionId,operationId,intentDigest,canonicalJson(receipt),time);
   return receipt;
  });
 }
}
