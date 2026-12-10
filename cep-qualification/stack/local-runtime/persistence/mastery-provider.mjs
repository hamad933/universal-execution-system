import {canonicalJson,sha256} from './sqlite-persistence-provider.mjs';
const fail=code=>{throw Object.assign(Error(code),{code})};
const exact=value=>typeof value==='string'&&value.trim().length>0&&value.length<300;
const refs=value=>Array.isArray(value)&&value.length>0&&value.every(exact)&&new Set(value).size===value.length;
const decode=row=>{if(!row)return null;if(sha256(row.payload_json)!==row.payload_digest)fail('MASTERY_STORAGE_DIGEST_MISMATCH');return JSON.parse(row.payload_json)};
/** One internal owner. The learner/UI cannot supply a judgment or fabricate a policy. */
export class MasteryProvider{
 constructor(provider,{evidenceOwner,reviewOwner}){this.connection=provider.connection;this.evidence=evidenceOwner;this.reviews=reviewOwner;}
 policy(ref){return decode(this.connection.prepare('SELECT * FROM mastery_policies WHERE ref=?').get(ref));}
 policies(){return this.connection.prepare('SELECT ref FROM mastery_policies ORDER BY ref').all().map(x=>this.policy(x.ref));}
 definePolicy({ref,capability,criteriaRefs,rule,actorIdentity}={}){
  this.evidence.assertActor(actorIdentity);
  if(!exact(ref)||!ref.includes('@')||!exact(capability)||!refs(criteriaRefs)||criteriaRefs.some(r=>!this.evidence.criterion(r))||rule!=='ALL_PINNED_CRITERIA_ACCEPTED')fail('EXPLICIT_VERSIONED_MASTERY_POLICY_REQUIRED');
  const policy={ref,capability,criteriaRefs,rule,owner:actorIdentity},bytes=canonicalJson(policy);
  return this.connection.transaction(()=>{const old=this.policy(ref);if(old){if(canonicalJson(old)!==bytes)fail('MASTERY_POLICY_REVISION_CONFLICT');return {ok:true,persisted:true,replayed:true,policy:old};}
   this.connection.prepare('INSERT INTO mastery_policies VALUES(?,?,?)').run(ref,bytes,sha256(bytes));return {ok:true,persisted:true,policy:this.policy(ref)};});
 }
 read(id){return decode(this.connection.prepare('SELECT * FROM mastery_assessments WHERE id=? ORDER BY revision DESC LIMIT 1').get(id));}
 basisCurrent(record){
  const policy=this.policy(record.policyRef);if(!policy)return false;
  return record.basis.evidenceRefs.every(ref=>{const e=this.evidence.resolve(ref);return e.state==='RESOLVED'&&e.sourceStatus==='CURRENT';})&&
   record.reviewPins.every(pin=>{const r=this.reviews.readReview(pin.reviewId);return r?.revision===pin.revision&&r.aggregate.state==='CLOSED'&&r.aggregate.decisions.at(-1)?.decisionId===pin.decisionId;});
 }
 project(record){return {...record,freshness:this.basisCurrent(record)?'CURRENT':'REVALIDATION_REQUIRED'};}
 catalog(){return this.connection.transaction(()=>{
  const rows=this.connection.prepare('SELECT id,MAX(revision) AS revision FROM mastery_assessments GROUP BY id ORDER BY id').all(),records=rows.map(row=>this.project(this.read(row.id))),policies=this.policies();
  const evidenceRefs=[...new Set(records.flatMap(r=>r.basis.evidenceRefs))],decisionRefs=[...new Set(records.flatMap(r=>r.basis.decisionRefs))];
  const evidence=evidenceRefs.map(ref=>{const e=this.evidence.resolve(ref);return {ref,state:e.state==='RESOLVED'&&e.sourceStatus==='CURRENT'?'RESOLVED':'STALE'};});
  const decisions=decisionRefs.map(ref=>{const current=records.some(r=>r.reviewPins.some(pin=>this.reviews.readReview(pin.reviewId)?.aggregate.decisions.at(-1)?.decisionId===ref));return {ref,state:current?'RESOLVED':'STALE'};});
  const digest=sha256(canonicalJson({records,policies,evidence,decisions})),old=this.connection.prepare('SELECT * FROM mastery_catalog_epoch WHERE singleton=1').get();
  const generation=old?(old.digest===digest?old.generation:old.generation+1):1;
  if(!old)this.connection.prepare('INSERT INTO mastery_catalog_epoch VALUES(1,?,?)').run(generation,digest);
  else if(old.digest!==digest)this.connection.prepare('UPDATE mastery_catalog_epoch SET generation=?,digest=? WHERE singleton=1').run(generation,digest);
  return {ok:true,providerId:'cep.mastery.internal',authority:'AUTHORIZED_MASTERY_STATE_SOURCE',generation,digest,durable:true,records,policies,evidence,decisions,owner:this.evidence.owner(),assessmentRequiresExplicitPolicy:true};
 });}
 evaluate(input={}){
  const {id,subject,policyRef,reviewIds,expectedRevision,operationId,actorIdentity}=input;
  this.evidence.assertActor(actorIdentity);
  if(Object.keys(input).some(k=>!['id','subject','policyRef','reviewIds','expectedRevision','operationId','actorIdentity'].includes(k))||!exact(id)||!exact(subject)||!exact(operationId)||!refs(reviewIds)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)fail('MASTERY_EVALUATION_INTENT_INVALID');
  const intentDigest=sha256(canonicalJson(input));
  return this.connection.transaction(()=>{
   const prior=this.connection.prepare('SELECT * FROM mastery_assessments WHERE operation_id=?').get(operationId);
   if(prior){if(prior.intent_digest!==intentDigest)fail('MASTERY_OPERATION_CONFLICT');return {ok:true,persisted:true,replayed:true,record:this.project(decode(prior)),currentStateMatches:this.read(id)?.revisionId===decode(prior).revisionId};}
   const policy=this.policy(policyRef);if(!policy)fail('MASTERY_POLICY_REQUIRED');const current=this.read(id);if((current?.storageRevision||0)!==expectedRevision)fail('MASTERY_REVISION_CONFLICT');
   if(current&&(current.subject!==subject||current.capability!==policy.capability))fail('MASTERY_SUBJECT_CAPABILITY_IDENTITY_CONFLICT');
   const reviews=reviewIds.map(reviewId=>this.reviews.readReview(reviewId));
   if(reviews.some(r=>!r||r.aggregate.state!=='CLOSED'||!r.aggregate.decisions.length||!this.reviews.authority(r.aggregate.decisions.at(-1).actorIdentity)))fail('MASTERY_EFFECTIVE_REVIEW_DECISIONS_REQUIRED');
   const evidenceRefs=[...new Set(reviews.flatMap(r=>r.aggregate.evidenceRefs))];
   if(!this.evidence.validateBasis(evidenceRefs,policy.criteriaRefs)||evidenceRefs.some(ref=>{const e=this.evidence.resolve(ref);return e.state!=='RESOLVED'||e.sourceStatus!=='CURRENT'||e.subject!==subject;}))fail('MASTERY_CURRENT_ADMITTED_EVIDENCE_REQUIRED');
   const criterionOutcomes=policy.criteriaRefs.map(ref=>reviews.flatMap(r=>r.aggregate.findings.filter(f=>f.scopeDisposition==='IN_SCOPE'&&f.criterionRef===ref).map(f=>({finding:f,decision:r.aggregate.decisions.at(-1)}))));
   if(criterionOutcomes.some(rows=>!rows.length))fail('MASTERY_PINNED_CRITERION_COVERAGE_REQUIRED');
   const rejected=reviews.some(r=>r.aggregate.decisions.at(-1).outcome==='REJECT');
   const accepted=reviews.every(r=>r.aggregate.decisions.at(-1).outcome==='ACCEPT')&&criterionOutcomes.every(rows=>rows.every(row=>row.finding.state==='SATISFIED'));
   const judgment=rejected?'NOT_MASTERED':accepted?'MASTERED':'INCONCLUSIVE';
   const decisionRefs=reviews.map(r=>r.aggregate.decisions.at(-1).decisionId),reviewPins=reviews.map(r=>({reviewId:r.reviewId,revision:r.revision,decisionId:r.aggregate.decisions.at(-1).decisionId}));
   const basis={evidenceRefs,decisionRefs,digest:sha256(canonicalJson({policy,reviewPins,evidenceRefs,criterionOutcomes}))},revision=expectedRevision+1;
   const record={id,revisionId:'m'+revision,storageRevision:revision,subject,capability:policy.capability,policyRef,judgment,freshness:'CURRENT',truthClass:'CEP_INTERNAL_GOVERNED_ASSESSMENT',evaluatedAt:new Date().toISOString(),basis,reviewPins,actorIdentity,operationId};
   const bytes=canonicalJson(record);this.connection.prepare('INSERT INTO mastery_assessments VALUES(?,?,?,?,?,?)').run(id,revision,operationId,intentDigest,bytes,sha256(bytes));
   const readback=this.read(id);if(canonicalJson(readback)!==bytes)fail('MASTERY_COMMITTED_READBACK_MISMATCH');return {ok:true,persisted:true,readback:true,currentStateMatches:true,record:readback};
  });
 }
}
