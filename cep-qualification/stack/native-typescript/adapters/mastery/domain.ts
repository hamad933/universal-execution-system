import {ActionAvailabilityCore} from '../../foundation/models.js';
import {createAnalyticalProviderBoundary,canonicalAnalyticalIdentityKey} from '../../foundation/contracts/analysis-provider.js';

export const MASTERY_DOMAIN_OWNER='W04MasteryDomain';
export const MASTERY_JUDGMENTS=Object.freeze(['NOT_EVALUATED','INSUFFICIENT_EVIDENCE','INCONCLUSIVE','NOT_MASTERED','MASTERED']);
export const MASTERY_FRESHNESS=Object.freeze(['CURRENT','REVALIDATION_REQUIRED']);
export const MASTERY_AUTHORITY_REF='ORACLE-011/A03';
export const MASTERY_RELATIONSHIP_KINDS=Object.freeze(['learn','labs','results','reviews','portfolio']);
/** A03 causal law — one constant, used by `explain()` and projected as CENTER/RIGHT chrome. */
export const MASTERY_CAUSAL_LAW='EFFECTIVE_DECISIONS+EVIDENCE+VERSIONED_POLICY_ONLY';
const clone=value=>structuredClone(value), freeze=value=>Object.freeze(clone(value));
/* ------------------------------------------------------------------ fixtures
 * CURRICULUM-SHAPED, REALISTIC, AND ALWAYS LABELLED. Every row carries
 * `truthClass:'SYNTHETIC_DEMO_SEED'` so no fixture result can be read as a real consumer
 * achievement (M2), and `path` records where the target sits in the cybersecurity curriculum
 * so LEFT can present the targets as a curriculum rather than bare ids. Nothing here is a
 * claim about a real learner: the product boots with an EMPTY domain (normal-defaults-empty)
 * and these rows are bound explicitly by tests, the reviewer harness or a provider.
 * Contract pinned by tests: records[0].freshness === 'REVALIDATION_REQUIRED',
 * `mastery-crypto` stays MASTERED @ mr-001, every row validates against the vocabularies.  */
const demoInitial=()=>[
 {id:'mastery-crypto',revisionId:'mr-001',subject:'user:self',capability:'Applied Cryptography',path:'Cryptography · Core primitives',judgment:'MASTERED',freshness:'REVALIDATION_REQUIRED',policyRef:'policy:mastery-v3',truthClass:'SYNTHETIC_DEMO_SEED',evaluatedAt:'2025-05-18',basis:{evidenceRefs:['ev-beta@evr-002'],decisionRefs:['decision-17'],digest:'basis:aaa'}},
 {id:'mastery-appsec',revisionId:'mr-003',subject:'user:self',capability:'Application Security Investigation',path:'Application Security · Web Security',judgment:'MASTERED',freshness:'REVALIDATION_REQUIRED',policyRef:'policy:mastery-v3',truthClass:'SYNTHETIC_DEMO_SEED',evaluatedAt:'2025-05-18',basis:{evidenceRefs:['ev-gamma@evr-003'],decisionRefs:['decision-17','decision-19'],digest:'basis:ccc'}},
 {id:'mastery-secdev',revisionId:'mr-004',subject:'user:self',capability:'Secure Development Lifecycle',path:'Application Security · Secure Development',judgment:'INCONCLUSIVE',freshness:'REVALIDATION_REQUIRED',policyRef:'policy:mastery-v3',truthClass:'SYNTHETIC_DEMO_SEED',evaluatedAt:'2025-04-02',basis:{evidenceRefs:['ev-delta@evr-004'],decisionRefs:['decision-20'],digest:'basis:ddd'}},
 {id:'mastery-telemetry',revisionId:'mr-005',subject:'user:self',capability:'Security Telemetry Interpretation',path:'Detection & Response · Telemetry',judgment:'INSUFFICIENT_EVIDENCE',freshness:'CURRENT',policyRef:'policy:mastery-v3',truthClass:'SYNTHETIC_DEMO_SEED',evaluatedAt:'2025-03-11',basis:{evidenceRefs:[],decisionRefs:['decision-21'],digest:'basis:eee'}},
 {id:'mastery-network',revisionId:'mr-002',subject:'user:self',capability:'Network Traffic Analysis',path:'Network Defense · Analysis',judgment:'NOT_MASTERED',freshness:'CURRENT',policyRef:'policy:mastery-v3',truthClass:'SYNTHETIC_DEMO_SEED',evaluatedAt:'2025-02-26',basis:{evidenceRefs:['ev-alpha@evr-001'],decisionRefs:['decision-18'],digest:'basis:bbb'}},
 {id:'mastery-forensics',revisionId:'mr-006',subject:'user:self',capability:'Defensible Investigation Rationale',path:'Detection & Response · Investigation',judgment:'INSUFFICIENT_EVIDENCE',freshness:'CURRENT',policyRef:'policy:mastery-v3',truthClass:'SYNTHETIC_DEMO_SEED',evaluatedAt:null,basis:{evidenceRefs:[],decisionRefs:[],digest:'basis:fff'}}
];
const exactText=(value,code)=>{if(typeof value!=='string'||!value.trim())throw Error(code);return value.trim();};
const validRecord=(record)=>{
 if(!record||typeof record!=='object')throw Error('MASTERY_RECORD_REQUIRED');
 for(const field of ['id','revisionId','subject','capability','policyRef'])exactText(record[field],'MASTERY_FIELD_REQUIRED:'+field);
 if(!MASTERY_JUDGMENTS.includes(record.judgment))throw Error('MASTERY_JUDGMENT_INVALID:'+record.judgment);
 if(!MASTERY_FRESHNESS.includes(record.freshness))throw Error('MASTERY_FRESHNESS_INVALID:'+record.freshness);
 if(!record.basis||!Array.isArray(record.basis.evidenceRefs)||!Array.isArray(record.basis.decisionRefs))throw Error('MASTERY_BASIS_REQUIRED');
 exactText(record.basis.digest,'MASTERY_BASIS_DIGEST_REQUIRED');
 for(const field of ['evidenceRefs','decisionRefs']){
  const refs=record.basis[field];
  for(const ref of refs)exactText(ref,'MASTERY_BASIS_REF_INVALID');
  if(new Set(refs).size!==refs.length)throw Error('MASTERY_DUPLICATE_BASIS_REF:'+field);
 }
 if(record.relationshipRefs!==undefined){
  if(!record.relationshipRefs||typeof record.relationshipRefs!=='object'||Array.isArray(record.relationshipRefs))throw Error('MASTERY_RELATIONSHIPS_INVALID');
  for(const [kind,refs] of Object.entries(record.relationshipRefs)){
   if(!MASTERY_RELATIONSHIP_KINDS.includes(kind)||!Array.isArray(refs))throw Error('MASTERY_RELATIONSHIP_KIND_INVALID:'+kind);
   for(const ref of refs)exactText(ref,'MASTERY_RELATIONSHIP_REF_INVALID');
   if(new Set(refs).size!==refs.length)throw Error('MASTERY_DUPLICATE_RELATIONSHIP_REF:'+kind);
  }
 }
 if(record.evaluatedAt!==undefined&&record.evaluatedAt!==null&&(typeof record.evaluatedAt!=='string'||Number.isNaN(Date.parse(record.evaluatedAt))))throw Error('MASTERY_EVALUATION_TIME_INVALID');
 return record;
};
const validateUniqueRecords=(records)=>{
 if(!Array.isArray(records))throw Error('MASTERY_RECORD_COLLECTION_INVALID');
 const seen=new Set();
 for(const record of records){validRecord(record);if(seen.has(record.id))throw Error('MASTERY_DUPLICATE_CANONICAL_ID:'+record.id);seen.add(record.id);}
 return records;
};
const serialiseRecord=(r)=>JSON.stringify([r.id,r.revisionId,r.subject,r.capability,r.policyRef,r.judgment,r.freshness,r.evaluatedAt,r.basis,r.relationshipRefs]);
const evaluatorDescriptor=(evaluator)=>{
 if(!evaluator)return null;
 if(typeof evaluator.descriptor!=='function'||typeof evaluator.requestEvaluation!=='function')throw Error('MASTERY_EVALUATOR_CONTRACT_INVALID');
 const d=evaluator.descriptor();
 if(d?.authority!=='AUTHORIZED_MASTERY_EVALUATOR'||!d.providerId||!d.revision)throw Error('MASTERY_EVALUATOR_AUTHORITY_INVALID');
 return freeze(d);
};
const refResolution=(provider,method,ref)=>{
 if(!provider||typeof provider[method]!=='function')return {ref,state:'UNVERIFIED_PROVIDER_UNBOUND'};
 try{
  const result=provider[method](ref);
  if(result&&typeof result.then==='function')return {ref,state:'UNAVAILABLE',reason:'Synchronous exact-reference resolver is required'};
  if(result?.ref!==undefined&&result.ref!==ref)return {ref,state:'REVISION_MISMATCH',reason:'Provider returned a different identity or revision',actualRef:result.ref};
  if(result?.state&&['STALE','OUTDATED','REVISION_MISMATCH','CONFLICT','CONFLICTING'].includes(result.state))return {ref,state:result.state==='CONFLICTING'?'CONFLICT':result.state,reason:result.reason||null};
  if(result===true||result?.state==='RESOLVED'||result?.ok===true)return {ref,state:'RESOLVED'};
  if(result===false||result===null||result===undefined||result?.state==='MISSING'||result?.ok===false)return {ref,state:'MISSING',reason:result?.reason||null};
  return {ref,state:String(result?.state||'UNVERIFIED')};
 }catch(error){return {ref,state:'UNAVAILABLE',reason:String(error?.message||error)};}
};

export const createW04MasteryDemoRecords=()=>freeze(demoInitial());

export interface MasteryStateRecord {
  id:string; revisionId:string; subject:string; capability:string;
  path?:string; judgment:string; freshness:string;policyRef:string;
  truthClass?:string;evaluatedAt:string|null;
  basis:{evidenceRefs:string[];decisionRefs:string[];digest:string};
  relationshipRefs?:Partial<Record<'learn'|'labs'|'results'|'reviews'|'portfolio',string[]>>;
}
type MasteryResolution = boolean | null | undefined | {state?:string;ok?:boolean;reason?:string};
interface MasteryBasisResolver {
  readEvidence?:(ref:string)=>MasteryResolution;
  readDecision?:(ref:string)=>MasteryResolution;
  readPolicy?:(ref:string)=>MasteryResolution;
  readRelationship?:(kind:string,ref:string)=>MasteryResolution;
}
interface MasteryEvaluator {
 descriptor:()=>{authority:string;providerId:string;revision:string};
 requestEvaluation:(request:unknown)=>unknown;
}
interface MasteryReevaluationOptions {basisAvailable?:boolean;policyAvailable?:boolean;conflictingDecisions?:boolean;trigger?:string;}
export class W04MasteryDomain{
  owner:string;
  records:MasteryStateRecord[];
  basisResolver:MasteryBasisResolver|null;
  evaluator:MasteryEvaluator|null;
  evaluatorDescriptor:ReturnType<MasteryEvaluator['descriptor']>|null;
  history:Array<{evaluationId:string;recordId:string;revisionId:string;judgment:string;freshness:string;policyRef:string;evaluatedAt:string|null;evidenceRefs:string[];decisionRefs:string[];basisDigest:string;truthClass:string}>;
  receipts:Array<{sequence:number;command:string;owner:string;providerId:string;providerRevision:string;requestId:string;canonicalWriteOwner:string;localMasteryWrite:boolean}>;
  seq:number;
  pendingRequests:Map<string,{basisKey:string;requestId:string}>;
  evaluationInFlight:Map<string,{basisKey:string;requestId:string;promise:Promise<any>}>;
  canonicalGeneration:number|null;
  canonicalProviderId:string|null;
  persistence:{mode:string;durable:boolean;status:string;reason:string};
  availability:ActionAvailabilityCore;
 constructor(records:MasteryStateRecord[]|undefined=undefined,{basisResolver=null,evaluator=null}:{basisResolver?:MasteryBasisResolver|null;evaluator?:MasteryEvaluator|null}={}){
  this.owner=MASTERY_DOMAIN_OWNER;
  const initialRecords=records===undefined?[]:records;
  this.records=validateUniqueRecords(clone(initialRecords));
  this.basisResolver=basisResolver;
  this.evaluator=evaluator;
  this.evaluatorDescriptor=evaluatorDescriptor(evaluator);
  this.history=this.records.map(r=>({evaluationId:`eval:${r.id}:0`,recordId:r.id,revisionId:r.revisionId,judgment:r.judgment,freshness:r.freshness,policyRef:r.policyRef,evaluatedAt:r.evaluatedAt??null,evidenceRefs:[...r.basis.evidenceRefs],decisionRefs:[...r.basis.decisionRefs],basisDigest:r.basis.digest,truthClass:r.truthClass||'PROVIDER_BOUND'}));
  this.receipts=[];
  this.seq=0;
  this.pendingRequests=new Map();
  this.evaluationInFlight=new Map();
  this.canonicalGeneration=null;
  this.canonicalProviderId=null;
  this.persistence={mode:'SESSION_LOCAL_PROJECTION',durable:false,status:'UNAVAILABLE',reason:'No surface-local persistence or canonical Mastery publisher is authorized.'};
  this.availability=new ActionAvailabilityCore();
  for(const id of ['mastery.inspect','mastery.explain','mastery.reevaluate'])this.availability.register(id,{selection:{exact:1},activeModes:['review']});
 }
 snapshot(){return freeze({owner:this.owner,authorityRef:MASTERY_AUTHORITY_REF,records:this.records,history:this.history,persistence:this.persistence,receipts:this.receipts,evaluator:this.evaluatorDescriptor,canonicalGeneration:this.canonicalGeneration,canonicalProviderId:this.canonicalProviderId,pendingRequests:[...this.pendingRequests.entries()]});}
 /** Import an immutable governed source snapshot, never issue or save mastery locally.
  * A monotone source generation rejects stale snapshots; same-generation conflicts fail closed.
  */
 bindCanonicalSnapshot(source:{descriptor:()=>{authority:string;providerId:string;generation:number};readRecords:()=>MasteryStateRecord[]}){
  if(!source||typeof source.descriptor!=='function'||typeof source.readRecords!=='function')throw Error('MASTERY_SOURCE_CONTRACT_INVALID');
  const d=source.descriptor();
  if(d?.authority!=='AUTHORIZED_MASTERY_STATE_SOURCE'||typeof d.providerId!=='string'||!d.providerId.trim()||!Number.isSafeInteger(d.generation)||d.generation<0)throw Error('MASTERY_SOURCE_AUTHORITY_INVALID');
  if(this.canonicalProviderId&&d.providerId!==this.canonicalProviderId)throw Error('MASTERY_SOURCE_OWNER_CHANGED');
  if(this.canonicalGeneration!==null&&d.generation<this.canonicalGeneration)return freeze({ok:false,code:'OUTDATED_CANONICAL_SNAPSHOT',mutated:false});
  const rows=validateUniqueRecords(clone(source.readRecords()));
  if(rows.some(r=>r.truthClass==='SYNTHETIC_DEMO_SEED'))throw Error('MASTERY_SOURCE_FIXTURE_REJECTED');
  if(this.canonicalGeneration===d.generation){
   const unchanged=JSON.stringify(rows)===JSON.stringify(this.records);
   return freeze({ok:unchanged,code:unchanged?'CANONICAL_SNAPSHOT_IDEMPOTENT':'CANONICAL_GENERATION_CONFLICT',mutated:false});
  }
  const previous=new Map(this.records.map(r=>[r.id,r]));
  const changed=rows.filter(r=>!previous.has(r.id)||serialiseRecord(previous.get(r.id))!==serialiseRecord(r)).map(r=>r.id);
  const removed=this.records.filter(r=>!rows.some(next=>next.id===r.id)).map(r=>r.id);
  this.records=rows;
  this.history=rows.map(r=>({evaluationId:`eval:${r.id}:${r.revisionId}`,recordId:r.id,revisionId:r.revisionId,judgment:r.judgment,freshness:r.freshness,policyRef:r.policyRef,evaluatedAt:r.evaluatedAt??null,evidenceRefs:[...r.basis.evidenceRefs],decisionRefs:[...r.basis.decisionRefs],basisDigest:r.basis.digest,truthClass:r.truthClass||'CANONICAL_PROVIDER'}));
  for(const id of [...changed,...removed])this.pendingRequests.delete(id);
  this.canonicalGeneration=d.generation;this.canonicalProviderId=d.providerId;
  this.persistence={mode:'CANONICAL_PROVIDER_READ_PROJECTION',durable:false,status:'SOURCE_BOUND',reason:'Read projection only; durable storage and Mastery issuance remain under the internal canonical provider.'};
  return freeze({ok:true,code:'CANONICAL_SNAPSHOT_BOUND',mutated:true,changed,removed,generation:d.generation});
 }
 get(id){const r=this.records.find(x=>x.id===id);if(!r)throw Error('MASTERY_UNKNOWN:'+id);return freeze(r);}
 inspect(id){return this.get(id);}
 /** An audit of exact Learning/Labs/Results/Reviews/Portfolio links, NOT a mastery calculator.
  * No reported completed activity, progress or portfolio membership grants a judgment.
  */
 relatedSources(id){
  const r=this.get(id),relationships={};
  for(const kind of MASTERY_RELATIONSHIP_KINDS){
   relationships[kind]=(r.relationshipRefs?.[kind]||[]).map(ref=>{
    if(!this.basisResolver||typeof this.basisResolver.readRelationship!=='function')return {ref,state:'UNVERIFIED_PROVIDER_UNBOUND'};
    try{
     const result:any=this.basisResolver.readRelationship(kind,ref);
     if(result&&typeof result.then==='function')return {ref,state:'UNAVAILABLE',reason:'Synchronous read required'};
     if(result?.ref&&result.ref!==ref)return {ref,state:'REVISION_MISMATCH'};
     return {ref,state:result?.state==='RESOLVED'?'RESOLVED':String(result?.state||'UNVERIFIED'),reportedActivityStage:result?.state==='RESOLVED'?result?.activityStage||null:null};
    }catch(error){return {ref,state:'UNAVAILABLE',reason:String(error?.message||error)};}
   });
  }
  return freeze({relationships,completionGrantsMastery:false,progressScore:null,projectionOnly:true});
 }
 explain(id,{basisAvailable=true,policyAvailable=true,conflictingDecisions=false}={}){
  const r=this.get(id);
  const evidence=r.basis.evidenceRefs.map(ref=>refResolution(this.basisResolver,'readEvidence',ref));
  const relationships=this.relatedSources(id);
  const decisions=r.basis.decisionRefs.map(ref=>refResolution(this.basisResolver,'readDecision',ref));
  const policy=policyAvailable?refResolution(this.basisResolver,'readPolicy',r.policyRef):{ref:r.policyRef,state:'MISSING',reason:'Policy unavailable'};
  if(basisAvailable===false)for(const item of evidence)if(item.state==='UNVERIFIED_PROVIDER_UNBOUND')item.state='MISSING';
  const refs=[...evidence,...decisions,policy];
  const missingRefs=refs.filter(item=>item.state!=='RESOLVED').map(item=>item.ref);
  const staleRefs=refs.filter(item=>['STALE','OUTDATED','REVISION_MISMATCH'].includes(item.state)).map(item=>item.ref);
  const conflictRefs=refs.filter(item=>item.state==='CONFLICT').map(item=>item.ref);
  const evidenceStatus=conflictRefs.length||conflictingDecisions?'CONFLICT':staleRefs.length?'STALE':missingRefs.length?'UNVERIFIED':'VERIFIED';
  return freeze({ok:true,owner:this.owner,authorityRef:MASTERY_AUTHORITY_REF,id,subject:r.subject,masteryTarget:r.capability,judgment:r.judgment,freshness:r.freshness,policyRef:r.policyRef,basisDigest:r.basis.digest,evidence,decisions,policy,relationships,missingRefs,staleRefs,conflictRefs,evidenceStatus,requiresRevalidation:staleRefs.length>0||conflictRefs.length>0,conflict:!!conflictingDecisions||conflictRefs.length>0,causalLaw:MASTERY_CAUSAL_LAW,completionOrActivityUsed:false,institutionalAuthorityInferred:false});
 }
 reevaluate(id:string,options:MasteryReevaluationOptions={}){
  const r=this.get(id),before=freeze(r),historyCount=this.history.length;
  const explanation=this.explain(id,options);
  if(options.basisAvailable===false||options.policyAvailable===false||explanation.missingRefs.length){
   return freeze({ok:false,code:'BASIS_UNAVAILABLE',action:'INSPECT_REQUIREMENTS',mutated:false,record:before,requirements:explanation,historyCount});
  }
  if(explanation.conflict){
   return freeze({ok:false,code:'CONFLICT_REQUIRES_GOVERNED_EVALUATION',action:'REQUEST_REVIEW_OR_EVALUATION',mutated:false,record:before,requirements:explanation,historyCount});
  }
  if(!this.evaluatorDescriptor){
   return freeze({ok:false,code:'AUTHORIZED_EVALUATOR_UNBOUND',action:'INSPECT_OR_REQUEST',mutated:false,record:before,requirements:explanation,historyCount});
  }
  const basisKey=JSON.stringify([r.revisionId,r.policyRef,r.basis.digest,r.basis.evidenceRefs,r.basis.decisionRefs,this.evaluatorDescriptor.revision]);
  const pending=this.pendingRequests.get(id);
  if(pending&&pending.basisKey===basisKey)return freeze({ok:true,code:'EVALUATION_ALREADY_REQUESTED',mutated:false,delegated:true,requestId:pending.requestId,historyCount});
  const inFlight=this.evaluationInFlight.get(id);
  if(inFlight?.basisKey===basisKey)return inFlight.promise;
  const requestId=`mastery-request:${id}:${r.revisionId}:${this.seq+1}`;
  const request=freeze({requestId,subject:r.subject,masteryTarget:r.capability,currentStateRef:`${r.id}@${r.revisionId}`,policyRef:r.policyRef,evidenceRefs:[...r.basis.evidenceRefs],decisionRefs:[...r.basis.decisionRefs],basisDigest:r.basis.digest,trigger:String(options.trigger||'USER_REEVALUATE_REQUEST'),requestedJudgment:null,completionOrActivityInputsAccepted:false});
  let providerReceipt;
  try{providerReceipt=this.evaluator.requestEvaluation(clone(request));}
  catch(error){return freeze({ok:false,code:'EVALUATOR_UNAVAILABLE',mutated:false,record:before,reason:String(error?.message||error),historyCount});}
  const acknowledge=(verifiedReceipt:any)=>{
  const current=this.records.find(item=>item.id===id);
  const basisUnchanged=!!current&&serialiseRecord(current)===serialiseRecord(r);
  const committedCurrent=!!current&&verifiedReceipt?.persisted===true&&verifiedReceipt.readback===true&&verifiedReceipt.currentStateMatches===true&&verifiedReceipt.record?.id===id&&serialiseRecord(current)===serialiseRecord(verifiedReceipt.record);
  if(!basisUnchanged&&!committedCurrent)return freeze({ok:false,code:'EVALUATION_BASIS_CHANGED',mutated:false,record:current?freeze(current):null,historyCount:this.history.length});
  if(verifiedReceipt?.accepted!==true||(verifiedReceipt.requestId&&verifiedReceipt.requestId!==requestId))return freeze({ok:false,code:'EVALUATOR_NOT_ACKNOWLEDGED',mutated:false,record:before,historyCount});
  this.seq++;
  const receipt=freeze({sequence:this.seq,command:'mastery.reevaluate',owner:this.owner,providerId:this.evaluatorDescriptor.providerId,providerRevision:this.evaluatorDescriptor.revision,requestId,canonicalWriteOwner:this.evaluatorDescriptor.providerId,localMasteryWrite:false});
  if(basisUnchanged)this.pendingRequests.set(id,{basisKey,requestId});
  this.receipts.push(receipt);
  return freeze({ok:true,code:'EVALUATION_REQUESTED',action:'REQUEST',delegated:true,mutated:false,record:before,request,providerReceipt:verifiedReceipt,receipt,historyCount});
  };
  if(providerReceipt&&typeof providerReceipt.then==='function'){
   const promise=Promise.resolve(providerReceipt).then((verifiedReceipt:any)=>{
    if(verifiedReceipt?.persisted!==true||verifiedReceipt.readback!==true||verifiedReceipt.currentStateMatches!==true||verifiedReceipt.requestId!==requestId)return freeze({ok:false,code:'EVALUATOR_ASYNC_RECEIPT_UNVERIFIED',mutated:false,record:before,historyCount});
    return acknowledge(verifiedReceipt);
   }).catch((error:any)=>freeze({ok:false,code:'EVALUATOR_UNAVAILABLE',mutated:false,record:before,reason:String(error?.message||error),historyCount})).finally(()=>{
    if(this.evaluationInFlight.get(id)?.promise===promise)this.evaluationInFlight.delete(id);
   });
   this.evaluationInFlight.set(id,{basisKey,requestId,promise});
   return promise;
  }
  return acknowledge(providerReceipt);
 }
 setFreshness(id,freshness){
  this.get(id);
  if(!MASTERY_FRESHNESS.includes(freshness))return freeze({ok:false,code:'MASTERY_FRESHNESS_INVALID',mutated:false});
  return freeze({ok:false,code:'CANONICAL_MASTERY_WRITE_FORBIDDEN',mutated:false,reason:'Freshness is a Mastery State dimension and may change only through a new governed Mastery State.'});
 }
}

export function createMasteryCompareProvider(domain){return createAnalyticalProviderBoundary({descriptor:{providerId:'w04.mastery.analysis',domainKind:'Mastery',schemaVersion:'1.1.0',comparatorVersion:'1.0.0',identityShape:'{id,revisionId}'},validateExactRef(ref){if(!ref||typeof ref.id!=='string'||typeof ref.revisionId!=='string')throw Error('MASTERY_EXACT_REF_REQUIRED');return {id:ref.id,revisionId:ref.revisionId};},refKey(ref){return canonicalAnalyticalIdentityKey('w04-mastery',[ref.id,ref.revisionId]);},resolve(ref){const r=domain.records.find(x=>x.id===ref.id&&x.revisionId===ref.revisionId);if(!r)return {state:'MISSING',reason:'Exact Mastery State is not present in the bound projection.',reasonCode:'EXACT_REVISION_MISSING',provenanceRefs:[]};return {state:'RESOLVED',objectId:r.id,revisionId:r.revisionId,schemaVersion:'1.1.0',fields:[['judgment','Judgment',r.judgment],['freshness','Freshness',r.freshness],['policyRef','Policy',r.policyRef],['basis.digest','Basis digest',r.basis.digest]].map(([path,label,value])=>({path,label,type:'string',present:true,value,provenanceRefs:[{masteryId:r.id,revisionId:r.revisionId}]})),provenanceRefs:[{masteryId:r.id,revisionId:r.revisionId,policyRef:r.policyRef,evidenceRefs:r.basis.evidenceRefs,decisionRefs:r.basis.decisionRefs}],domainContext:{owner:MASTERY_DOMAIN_OWNER,authorityRef:MASTERY_AUTHORITY_REF,truthClass:r.truthClass||'PROVIDER_BOUND'}};},preflightCompatibility(){return {compatible:true,comparatorVersion:'1.0.0'};}});}

export function createMasteryProvenanceProvider(domain){return Object.freeze({
 descriptor:()=>({providerId:'w04.mastery.provenance',domainKind:'Mastery',schemaVersion:'1.0.0',authorityRef:MASTERY_AUTHORITY_REF,label:'Mastery decision/evidence provenance'}),
 read:({id}:{id?:string}={})=>{
  const r=id?domain.get(id):domain.records[0];
  if(!r)return {state:'EMPTY',identity:{id:'mastery:none',label:'No Mastery State selected',revision:null,provenanceRefs:[]},entries:[],message:'No governed Mastery projection is available.'};
  const entries=[
   {id:`policy:${r.policyRef}`,label:`Policy ${r.policyRef}`,kind:'MASTERY_POLICY',summary:'Versioned policy reference; presentation makes no policy-authority claim.',provenanceRefs:[r.policyRef],attributes:{authorityRef:MASTERY_AUTHORITY_REF}},
   ...r.basis.decisionRefs.map((ref,index)=>({id:`decision:${index}:${ref}`,label:`Decision ${ref}`,kind:'REVIEW_DECISION_REF',summary:'Effective Decision reference used by the evaluation basis.',provenanceRefs:[ref],attributes:{basisDigest:r.basis.digest}})),
   ...r.basis.evidenceRefs.map((ref,index)=>({id:`evidence:${index}:${ref}`,label:`Evidence ${ref}`,kind:'EVIDENCE_REVISION_REF',summary:'Exact Evidence revision reference used by the evaluation basis.',provenanceRefs:[ref],attributes:{basisDigest:r.basis.digest}}))
  ];
  return {state:'READY',identity:{id:r.id,label:`${r.capability} · ${r.judgment}`,revision:r.revisionId,provenanceRefs:[r.policyRef,...r.basis.decisionRefs,...r.basis.evidenceRefs]},entries,freshness:{masteryFreshness:r.freshness},message:'Mastery is explained from policy, effective Decisions and Evidence references; completion/activity is not an input.'};
 }
});}
