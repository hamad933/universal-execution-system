import {canonicalJson,sha256} from './sqlite-persistence-provider.mjs';
const fail=code=>Object.assign(Error(code),{code});
const exact=x=>typeof x==='string'&&x.trim().length>0;
const decode=row=>{if(!row)return null;if(sha256(row.payload_json)!==row.payload_digest)throw fail('EVIDENCE_DIGEST_MISMATCH');return JSON.parse(row.payload_json);};
/** Internal Evidence owner. Admissions pin actual committed bytes and criterion versions. */
export class EvidenceAdmissionProvider {
 constructor(provider){this.provider=provider;this.connection=provider.connection;}
 owner(){const row=this.connection.prepare('SELECT identity,proof_ref AS proofRef FROM cep_workspace_owner WHERE singleton=1').get();return row?{...row}:null;}
 initializeOwner(identity){if(!exact(identity))throw fail('WORKSPACE_OWNER_IDENTITY_REQUIRED');return this.connection.transaction(()=>{const old=this.owner();if(old){if(old.identity!==identity)throw fail('WORKSPACE_OWNER_IDENTITY_CONFLICT');return {ok:true,owner:old,replayed:true};}const at=new Date().toISOString(),proofRef='cep:workspace-owner:'+sha256(canonicalJson({identity,at}));this.connection.prepare('INSERT INTO cep_workspace_owner VALUES(1,?,?,?)').run(identity,proofRef,at);return {ok:true,owner:this.owner(),persisted:true};});}
 assertActor(identity){if(!this.owner()||this.owner().identity!==identity)throw fail('WORKSPACE_OWNER_ACTOR_MISMATCH');}
 defineCriterion({ref,definition,actorIdentity}={}){this.assertActor(actorIdentity);if(!exact(ref)||!ref.includes('@')||!exact(definition))throw fail('PINNED_CRITERION_DEFINITION_REQUIRED');return this.connection.transaction(()=>{const payload={ref,definition,owner:actorIdentity},text=canonicalJson(payload),old=this.criterion(ref);if(old){if(canonicalJson(old)!==text)throw fail('CRITERION_IMMUTABLE_REVISION_CONFLICT');return {ok:true,criterion:old,replayed:true};}this.connection.prepare('INSERT INTO cep_evidence_criteria VALUES(?,?,?)').run(ref,text,sha256(text));return {ok:true,criterion:this.criterion(ref),persisted:true};});}
 criterion(ref){return decode(this.connection.prepare('SELECT * FROM cep_evidence_criteria WHERE ref=?').get(ref));}
 catalog(){return this.connection.prepare('SELECT ref FROM cep_admitted_evidence ORDER BY rowid').all().map(r=>this.resolve(r.ref));}
 resolve(ref){const row=this.connection.prepare('SELECT * FROM cep_admitted_evidence WHERE ref=?').get(ref),revision=decode(row);if(!revision)return {state:'MISSING',immutable:false,ref};const life=this.connection.prepare('SELECT state FROM cep_evidence_lifecycle WHERE ref=?').get(ref);
    // An admitted historical artifact remains immutable, but a later source commit
    // must never be presented as its exact current content identity.
    let current=null,sourceError=null;try{current=this.provider.readCommitted(revision.source.sourceId)}catch(error){sourceError=String(error?.code||error?.message||'SOURCE_READ_FAILED')}
    const sourceStatus=sourceError?'ERROR':!current?'MISSING':current.revisionId===revision.source.sourceRevision&&current.digest===revision.source.digest?'CURRENT':'SUPERSEDED';
    return {state:life?.state==='ADMITTED'?'RESOLVED':'UNAVAILABLE',immutable:true,lifecycle:life?.state,ref,revision,...revision,sourceStatus,sourceError,sourceContentMatchesCurrent:sourceStatus==='CURRENT'};}
 admit({evidenceId,revisionId,sourceDocumentId,sourceRevision,criteriaRefs,claim,actorIdentity,expectedPriorEvidenceRef=undefined}={}){this.assertActor(actorIdentity);return this.connection.transaction(()=>{if(!exact(evidenceId)||!exact(revisionId)||evidenceId.includes('@')||revisionId.includes('@')||!exact(claim)||!Array.isArray(criteriaRefs)||!criteriaRefs.length||new Set(criteriaRefs).size!==criteriaRefs.length||criteriaRefs.some(r=>!this.criterion(r)))throw fail('EVIDENCE_ADMISSION_BASIS_REQUIRED');const source=this.provider.readCommitted(sourceDocumentId);if(!source||source.revisionId!==sourceRevision)throw fail('EXACT_COMMITTED_SOURCE_REQUIRED');const ref=evidenceId+'@'+revisionId,revision={evidenceId,revisionId,immutable:true,criterionRefs:[...criteriaRefs],claim,title:source.document.title,subject:actorIdentity,evidenceClaim:claim,selectedMaterialRefs:[sourceDocumentId+'@'+sourceRevision],source:{sourceId:sourceDocumentId,sourceRevision,documentId:sourceDocumentId,revisionId:sourceRevision,digest:source.digest,document:source.document},admittedBy:actorIdentity,authorityProofRef:this.owner().proofRef};const old=this.resolve(ref);if(old.state!=='MISSING'){
      // A replay is allowed only when every externally supplied immutable field matches.
      const {revisionNumber,previousRevisionRef,...priorBase}=old.revision;
      if(canonicalJson(priorBase)!==canonicalJson(revision))throw fail('EVIDENCE_IMMUTABLE_REVISION_CONFLICT');
      return {ok:true,ref,replayed:true,revision:old.revision};
    }
    const previous=this.connection.prepare('SELECT ref,payload_json,payload_digest FROM cep_admitted_evidence WHERE evidence_id=?').all(evidenceId)
      .map(row=>({ref:row.ref,revision:decode(row)}));
    // An unordered historical catalog cannot be silently given a fictitious current version.
    if(previous.length){
      const ordered=[...previous].sort((a,b)=>(a.revision.revisionNumber||0)-(b.revision.revisionNumber||0));
      if(ordered.some((row,i)=>row.revision.revisionNumber!==i+1||
         row.revision.previousRevisionRef!==(i===0?null:ordered[i-1].ref)))throw fail('EVIDENCE_REVISION_ORDER_UNVERIFIED');
      const currentRef=ordered.at(-1).ref;
      if(expectedPriorEvidenceRef===undefined)throw fail('EVIDENCE_EXPECTED_PREDECESSOR_REQUIRED');
      if(expectedPriorEvidenceRef!==currentRef)throw fail('STALE_EXPECTED_EVIDENCE_REVISION');
      revision.revisionNumber=ordered.length+1;
      revision.previousRevisionRef=currentRef;
    }else{if(expectedPriorEvidenceRef!==undefined&&expectedPriorEvidenceRef!==null)throw fail('STALE_EXPECTED_EVIDENCE_REVISION');revision.revisionNumber=1;revision.previousRevisionRef=null;}
    const text=canonicalJson(revision);this.connection.prepare('INSERT INTO cep_admitted_evidence VALUES(?,?,?,?,?)').run(ref,evidenceId,revisionId,text,sha256(text));this.connection.prepare('INSERT INTO cep_evidence_lifecycle VALUES(?,?)').run(ref,'ADMITTED');return {ok:true,admitted:true,ref,revision:this.resolve(ref).revision};});}
 withdraw({ref,actorIdentity}={}){return this.connection.transaction(()=>{this.assertActor(actorIdentity);const prior=this.resolve(ref);if(prior.state==='MISSING')throw fail('EVIDENCE_UNKNOWN');if(prior.lifecycle==='WITHDRAWN')return {ok:true,ref,lifecycle:'WITHDRAWN',immutableBytesPreserved:true,replayed:true};this.connection.prepare("UPDATE cep_evidence_lifecycle SET state='WITHDRAWN' WHERE ref=? AND state='ADMITTED'").run(ref);const after=this.resolve(ref);if(after.lifecycle!=='WITHDRAWN'||canonicalJson(after.revision)!==canonicalJson(prior.revision))throw fail('EVIDENCE_WITHDRAW_READBACK_MISMATCH');return {ok:true,ref,lifecycle:'WITHDRAWN',immutableBytesPreserved:true};});}
 validateBasis(evidenceRefs,criteriaRefs){if(!Array.isArray(evidenceRefs)||!evidenceRefs.length||new Set(evidenceRefs).size!==evidenceRefs.length||!Array.isArray(criteriaRefs)||!criteriaRefs.length||new Set(criteriaRefs).size!==criteriaRefs.length)return false;const evidence=evidenceRefs.map(r=>this.resolve(r));return evidence.every(e=>e.state==='RESOLVED'&&e.immutable===true)&&criteriaRefs.every(r=>this.criterion(r)&&evidence.some(e=>e.criterionRefs.includes(r)));}
}
