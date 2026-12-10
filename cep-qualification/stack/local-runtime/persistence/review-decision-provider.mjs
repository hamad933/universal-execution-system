import {assertFormalReviewSchema} from './formal-review-schema-migration.mjs';
import {canonicalJson,sha256} from './sqlite-persistence-provider.mjs';

// One internal CEP formal-review authority. Working drafts are deliberately separate.
const codes={REQUESTED:['ASSIGNED','CANCELLED'],ASSIGNED:['IN_REVIEW','CANCELLED'],IN_REVIEW:['READY_FOR_DECISION','CANCELLED'],READY_FOR_DECISION:['CLOSED'],CLOSED:['REQUESTED'],CANCELLED:[]};
const outcomes=new Set(['ACCEPT','ACCEPT_WITH_LIMITATIONS','MORE_EVIDENCE_REQUIRED','REJECT']);
const error=(code)=>Object.assign(new Error(code),{code});
const exactString=(x)=>typeof x==='string'&&x.trim().length>0;
const completeCriterionCoverage=(review)=>review.criteriaRefs.every(criterion=>review.findings.some(f=>f.criterionRef===criterion&&f.scopeDisposition==='IN_SCOPE'));
const unrecognized=(payload,allowed)=>Object.keys(payload).some(key=>!allowed.includes(key));
const allowedPayload={REQUEST:['evidenceRefs','criteriaRefs'],ASSIGN:['reviewerIdentity'],START:[],FINDING:['findingId','text','criterionRef','state','scopeDisposition','outOfScopeReason'],READY:[],DECIDE:['outcome','decisionId','expectedDecisionId','correctionReason'],CANCEL:[],REREVIEW:[]};
const deepClone=(x)=>structuredClone(x);
const decode=(row)=>{if(!row)return null;if(sha256(row.payload_json)!==row.payload_digest)throw error('REVIEW_DURABLE_DIGEST_MISMATCH');return JSON.parse(row.payload_json)};

export class ReviewDecisionProvider{
  constructor(sqliteProvider,{basisOwner=null,actorResolver=null}={}){this.basisOwner=basisOwner;this.actorResolver=actorResolver;if(!sqliteProvider?.connection?.transaction)throw error('REVIEW_SQLITE_PROVIDER_REQUIRED');this.connection=sqliteProvider.connection;
    // Owned tables are created/validated by versioned schema migration v10.
    // A domain constructor must never mutate SQLite schema outside migrations.
    assertFormalReviewSchema(this.connection);
  }
  descriptor(){return {providerId:'cep.reviews.formal',canonical:true,authority:'CEP_INTERNAL_SQLITE',durable:true};}
  // Owner-side enrollment: not a caller flag on a Review command.
  enrollReviewer({identity,permissionProofRef,canAssign=true,active=true}={}){
    if(!exactString(identity)||!exactString(permissionProofRef))throw error('REVIEW_AUTHORITY_IDENTITY_REQUIRED');
    return this.connection.transaction(()=>{this.connection.prepare('INSERT INTO cep_formal_review_authorities(identity,permission_proof_ref,can_assign,active) VALUES(?,?,?,?) ON CONFLICT(identity) DO UPDATE SET permission_proof_ref=excluded.permission_proof_ref,can_assign=excluded.can_assign,active=excluded.active').run(identity,permissionProofRef,canAssign?1:0,active?1:0);return {ok:true,identity,authorityPersisted:true};});
  }
  authorities(){return this.connection.prepare('SELECT identity FROM cep_formal_review_authorities WHERE active=1 ORDER BY identity').all().map(r=>this.authority(r.identity));}
  authority(identity){const row=this.connection.prepare('SELECT * FROM cep_formal_review_authorities WHERE identity=?').get(identity);return row&&row.active===1?{identity,permissionProofRef:row.permission_proof_ref,canAssign:row.can_assign===1,authorized:true}:null;}
  readReview(reviewId){const row=this.connection.prepare('SELECT * FROM cep_formal_review_events WHERE review_id=? ORDER BY revision DESC LIMIT 1').get(reviewId);if(!row)return null;return {ok:true,reviewId,revision:Number(row.revision),aggregate:decode(row),operationId:row.operation_id};}
  catalog(){return this.connection.prepare('SELECT DISTINCT review_id FROM cep_formal_review_events ORDER BY review_id').all().map(row=>this.readReview(row.review_id));}
  readHistory(reviewId){return this.connection.prepare('SELECT * FROM cep_formal_review_events WHERE review_id=? ORDER BY revision').all(reviewId).map(r=>({revision:Number(r.revision),operationId:r.operation_id,aggregate:decode(r)}));}
  readOperation(operationId){const row=this.connection.prepare('SELECT * FROM cep_formal_review_events WHERE operation_id=?').get(operationId);return row?{ok:true,operationId,reviewId:row.review_id,revision:Number(row.revision),intentDigest:row.intent_digest,aggregate:decode(row)}:null;}
  commitReviewTransition({reviewId,expectedRevision,operationId,actorIdentity,transition,payload={}}={}){
    if(!exactString(reviewId)||!exactString(operationId)||!exactString(actorIdentity)||!exactString(transition)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||!payload||typeof payload!=='object'||Array.isArray(payload))return {ok:false,code:'REVIEW_COMMAND_INVALID'};
    if(!Object.hasOwn(allowedPayload,transition)||unrecognized(payload,allowedPayload[transition]))return {ok:false,code:'REVIEW_TRANSITION_PAYLOAD_INVALID',committed:false};
    const intentDigest=sha256(canonicalJson({reviewId,expectedRevision,operationId,actorIdentity,transition,payload}));
    try{return this.connection.transaction(()=>{
      if(this.actorResolver&&this.actorResolver()?.identity!==actorIdentity)throw error('REVIEW_ACTOR_IDENTITY_MISMATCH');
      const oldOperation=this.readOperation(operationId);
      if(oldOperation){if(oldOperation.intentDigest!==intentDigest)throw error('REVIEW_OPERATION_ID_CONFLICT');return {ok:true,committed:true,replayed:true,reviewId,revision:oldOperation.revision,operationId,aggregate:deepClone(oldOperation.aggregate),intentDigest};}
      const authority=this.authority(actorIdentity);if(!authority)throw error('REVIEW_ACTOR_NOT_ENROLLED');
      const old=this.readReview(reviewId);
      if((old?.revision??0)!==expectedRevision)throw error('REVIEW_REVISION_CONFLICT');
      const prev=old?.aggregate;
      const basis=prev||payload;
      if(['REQUEST','START','FINDING','READY','DECIDE','REREVIEW'].includes(transition)&&(!this.basisOwner||!this.basisOwner.validateBasis(basis.evidenceRefs,basis.criteriaRefs)))throw error('REVIEW_ADMITTED_PINNED_BASIS_REQUIRED');
      if(prev&&['START','FINDING','READY','DECIDE'].includes(transition)&&prev.reviewerIdentity!==actorIdentity)throw error('REVIEW_ASSIGNED_ACTOR_MISMATCH');
      let next;
      if(!prev){
        if(transition!=='REQUEST'||expectedRevision!==0)throw error('REVIEW_REQUEST_REQUIRED');
        if(!Array.isArray(payload.evidenceRefs)||!payload.evidenceRefs.length||payload.evidenceRefs.some(e=>!exactString(e)||!e.includes('@'))||!Array.isArray(payload.criteriaRefs)||!payload.criteriaRefs.length||payload.criteriaRefs.some(e=>!exactString(e)))throw error('REVIEW_PINNED_BASIS_REQUIRED');
        next={id:reviewId,state:'REQUESTED',revision:1,evidenceRefs:deepClone(payload.evidenceRefs),criteriaRefs:deepClone(payload.criteriaRefs),findings:[],decisions:[],reviewerIdentity:actorIdentity,createdAt:new Date().toISOString()};
      }else{
        const transitions={ASSIGN:'ASSIGNED',START:'IN_REVIEW',READY:'READY_FOR_DECISION',CANCEL:'CANCELLED',DECIDE:'CLOSED',REREVIEW:'REQUESTED'};
        const target=transitions[transition];
        if(transition!=='FINDING'&&(!target||!codes[prev.state]?.includes(target)))throw error('REVIEW_TRANSITION_INVALID');
        if(transition==='ASSIGN'&&!authority.canAssign)throw error('REVIEW_ASSIGNMENT_NOT_AUTHORIZED');
        if(transition==='READY'&&!prev.findings.length)throw error('REVIEW_FINDINGS_REQUIRED');
        if(transition==='READY'&&!completeCriterionCoverage(prev))throw error('REVIEW_CRITERION_COVERAGE_INCOMPLETE');
        if(transition==='REREVIEW'&&!authority.canAssign)throw error('REVIEW_REOPEN_PERMISSION_REQUIRED');
        next={...deepClone(prev),state:target||prev.state,revision:expectedRevision+1};
        if(transition==='ASSIGN'){const assigned=payload.reviewerIdentity||actorIdentity;if(!this.authority(assigned))throw error('REVIEW_ASSIGNEE_NOT_ENROLLED');next.reviewerIdentity=assigned;}
        if(transition==='REREVIEW'){if(!prev.decisions.length)throw error('REVIEW_DECISION_REQUIRED');next.findings=[];}
        if(transition==='DECIDE'){
          if(!prev.findings.length||!completeCriterionCoverage(prev)||!outcomes.has(payload.outcome)||!exactString(payload.decisionId))throw error('REVIEW_DECISION_INVALID');
          if(prev.decisions.length&&!exactString(payload.correctionReason))throw error('REVIEW_SUPERSESSION_REASON_REQUIRED');
          if(payload.expectedDecisionId!==undefined&&payload.expectedDecisionId!==(prev.decisions.at(-1)?.decisionId||null))throw error('REVIEW_EXPECTED_DECISION_CONFLICT');
          if(prev.decisions.some(d=>d.decisionId===payload.decisionId))throw error('REVIEW_DECISION_ID_CONFLICT');
          const previous=prev.decisions.at(-1)||null;
          next.decisions=[...prev.decisions,{decisionId:payload.decisionId,outcome:payload.outcome,supersedesDecisionRef:previous?.decisionId||null,actorIdentity,reviewerIdentity:actorIdentity,correctionReason:payload.correctionReason||'Initial formal decision',evidenceBasis:deepClone(prev.evidenceRefs),criteriaBasis:deepClone(prev.criteriaRefs),issuedAt:new Date().toISOString()}];
        }
      }
      if(transition==='FINDING'){
        if(payload.state!==undefined&&!['SATISFIED','PARTIALLY_SATISFIED','NOT_SATISFIED','NOT_ASSESSABLE'].includes(payload.state))throw error('REVIEW_FINDING_STATE_INVALID');
        const scopeDisposition=payload.scopeDisposition||'IN_SCOPE';
        if(!['IN_SCOPE','OUT_OF_SCOPE'].includes(scopeDisposition))throw error('REVIEW_SCOPE_DISPOSITION_INVALID');
        if(scopeDisposition==='OUT_OF_SCOPE'&&!exactString(payload.outOfScopeReason))throw error('REVIEW_OUT_OF_SCOPE_REASON_REQUIRED');
        if(scopeDisposition==='IN_SCOPE'&&payload.outOfScopeReason!=null)throw error('REVIEW_IN_SCOPE_REASON_CONFLICT');
        if(!prev||prev.state!=='IN_REVIEW'||!exactString(payload.findingId)||!exactString(payload.text)||!exactString(payload.criterionRef)||!((scopeDisposition==='OUT_OF_SCOPE')||prev.criteriaRefs.includes(payload.criterionRef))||prev.findings.some(f=>f.id===payload.findingId))throw error('REVIEW_FINDING_INVALID');
        next={...deepClone(prev),revision:expectedRevision+1,findings:[...prev.findings,{id:payload.findingId,text:payload.text,criterionRef:payload.criterionRef,state:payload.state||'NOT_ASSESSABLE',scopeDisposition,...(scopeDisposition==='OUT_OF_SCOPE'?{outOfScopeReason:payload.outOfScopeReason}:{}),createdAt:new Date().toISOString()}]};
      }
      // Committed decisions are never removed or edited by subsequent revisions.
      if(prev?.decisions?.length){for(let i=0;i<prev.decisions.length;i++)if(canonicalJson(prev.decisions[i])!==canonicalJson(next.decisions?.[i]))throw error('REVIEW_DECISION_HISTORY_IMMUTABLE');}
      const value=canonicalJson(next),digest=sha256(value);
      this.connection.prepare('INSERT INTO cep_formal_review_events(review_id,revision,operation_id,intent_digest,payload_json,payload_digest,committed_at) VALUES(?,?,?,?,?,?,?)').run(reviewId,next.revision,operationId,intentDigest,value,digest,new Date().toISOString());
      return {ok:true,committed:true,replayed:false,reviewId,revision:next.revision,operationId,intentDigest,aggregate:deepClone(next)};
    });}catch(e){return {ok:false,committed:false,code:String(e.code||e.message||e)};}
  }
}
