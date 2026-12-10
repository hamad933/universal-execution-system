import {ActionAvailabilityCore} from '../../foundation/models.js';
import type {ReviewFormalClient} from './formal-client.js';
import {createAnalyticalProviderBoundary,canonicalAnalyticalIdentityKey} from '../../foundation/contracts/analysis-provider.js';
import {createReviewDecisionPresentationSnapshot} from '../../foundation/review/decision.js';
export const REVIEW_DOMAIN_OWNER='W04ReviewDomain';
export const REVIEW_DECISION_OUTCOMES=Object.freeze(['ACCEPT','ACCEPT_WITH_LIMITATIONS','MORE_EVIDENCE_REQUIRED','REJECT']);
export const REVIEW_FINDING_OUTCOMES=Object.freeze(['SATISFIED','PARTIALLY_SATISFIED','NOT_SATISFIED','NOT_ASSESSABLE']);
export const REVIEW_WORKFLOW_STATES=Object.freeze(['REQUESTED','ASSIGNED','IN_REVIEW','READY_FOR_DECISION','CLOSED','CANCELLED']);
const REVIEW_WORKING_STATES=Object.freeze(['REQUESTED','ASSIGNED','IN_REVIEW','READY_FOR_DECISION']);
const clone=value=>value===undefined?undefined:structuredClone(value);
const deepFreeze=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))deepFreeze(child);Object.freeze(value);}return value;};
const freeze=value=>deepFreeze(clone(value));
const now=()=>new Date().toISOString();
const normalizeDecision=decision=>decision?freeze({...decision,outcome:decision.outcome==='QUALIFIED'?'ACCEPT_WITH_LIMITATIONS':decision.outcome,issuedAt:decision.issuedAt||null,correctionReason:decision.correctionReason||null,reviewerIdentity:decision.reviewerIdentity||null,provenance:clone(decision.provenance||null)}):null;
const demoInitial=()=>[
 {id:'review-1',revisionId:'rr-001',evidenceRef:'ev-beta@evr-002',evidenceRefs:['ev-beta@evr-002'],criterionScope:'criteria:v4#integrity',criteriaRefs:['criteria:v4#integrity'],reviewer:{identity:'reviewer:local-owner',permissionProofRef:'perm:local-owner:v1',authorityAvailable:true,assignmentPermissionAvailable:true},state:'CLOSED',findings:[{id:'f-1',state:'SATISFIED',scopeDisposition:'IN_SCOPE',criterionRef:'criteria:v4#integrity',text:'Digest and schema verified.'}],decision:{decisionId:'decision-17',outcome:'ACCEPT_WITH_LIMITATIONS',supersedesDecisionRef:null,evidenceBasis:['ev-beta@evr-002'],criteriaBasis:['criteria:v4#integrity']},rereview:'NONE'},
 {id:'review-2',revisionId:'rr-002',evidenceRef:'ev-beta@evr-002',evidenceRefs:['ev-beta@evr-002'],criterionScope:'criteria:v4#integrity',criteriaRefs:['criteria:v4#integrity'],reviewer:{identity:'reviewer:local-owner',permissionProofRef:'perm:local-owner:v1',authorityAvailable:true,assignmentPermissionAvailable:true},state:'IN_REVIEW',findings:[],decision:null,decisionHistory:[{decisionId:'decision-17',outcome:'ACCEPT_WITH_LIMITATIONS',supersedesDecisionRef:null,evidenceBasis:['ev-beta@evr-002'],criteriaBasis:['criteria:v4#integrity']}],effectiveDecisionId:'decision-17',priorDecisionRef:'decision-17',previousReviewRef:'review-1',rereview:'OPEN'}
];
function normalizedRecord(record){const evidenceRefs=clone(record.evidenceRefs||[record.evidenceRef].filter(Boolean)),criteriaRefs=clone(record.criteriaRefs||[record.criterionScope].filter(Boolean));const decision=normalizeDecision(record.decision),history=clone(record.decisionHistory||[]).map(normalizeDecision);if(decision&&!history.some(item=>item.decisionId===decision.decisionId))history.push(decision);const state=record.state==='DECIDED'?'CLOSED':record.state;if(!REVIEW_WORKFLOW_STATES.includes(state))throw Error('REVIEW_WORKFLOW_STATE_INVALID:'+state);return {...clone(record),state,evidenceRefs,evidenceRef:evidenceRefs[0]||null,criteriaRefs,criterionScope:criteriaRefs[0]||null,reviewer:{identity:record.reviewer?.identity||null,permissionProofRef:record.reviewer?.permissionProofRef||null,authorityAvailable:record.reviewer?.authorityAvailable===true,assignmentPermissionAvailable:record.reviewer?.assignmentPermissionAvailable!==false},findings:clone(record.findings||[]),decision,decisionHistory:history,effectiveDecisionId:record.effectiveDecisionId||decision?.decisionId||record.priorDecisionRef||null,priorDecisionRef:record.priorDecisionRef||null,previousReviewRef:record.previousReviewRef||null,rereview:record.rereview||'NONE'};}

export const createW04ReviewDemoRecords=()=>freeze(demoInitial());

type ReviewerAuthorityEntry = {
  identity: string;
  authorized: boolean;
  canAssign: boolean;
  permissionProofRef: string;
  testOnly: boolean;
  reason: string | null;
};

export class ReviewAuthorityRegistry{
  testOnly: boolean;
  authorities: Map<string, ReviewerAuthorityEntry>;
  constructor(entries=[],{testOnly=false}={}){
    this.testOnly=testOnly;
    this.authorities=new Map();
    for(const entry of entries){
      if(entry&&entry.identity){
        this.authorities.set(entry.identity,{
          identity:entry.identity,
          authorized:entry.authorized!==false,
          canAssign:entry.canAssign!==false,
          permissionProofRef:entry.permissionProofRef||`perm:${entry.identity}`,
          testOnly:entry.testOnly??testOnly,
          reason:entry.reason||null
        });
      }
    }
  }
  resolveReviewerAuthority(identity){
    if(!identity)return {authorized:false,reason:'REVIEWER_IDENTITY_REQUIRED'};
    const entry=this.authorities.get(identity);
    if(!entry)return {authorized:false,reason:'REVIEWER_NOT_IN_AUTHORITY_REGISTRY'};
    return {...entry};
  }
  registerReviewer(identity,opts: {authorized?: boolean; canAssign?: boolean; permissionProofRef?: string; testOnly?: boolean; reason?: string}={}){
    this.authorities.set(identity,{
      identity,
      authorized:opts.authorized!==false,
      canAssign:opts.canAssign!==false,
      permissionProofRef:opts.permissionProofRef||`perm:${identity}`,
      testOnly:opts.testOnly??this.testOnly,
      reason:opts.reason||null
    });
  }
}

export function createTestReviewAuthorityRegistry(entries=[
  {identity:'reviewer:local-owner',authorized:true,canAssign:true,permissionProofRef:'perm:local-owner:v1',testOnly:true},
  {identity:'reviewer:new',authorized:true,canAssign:true,permissionProofRef:'perm:new:v1',testOnly:true}
]){
  return new ReviewAuthorityRegistry(entries,{testOnly:true});
}

export class W04ReviewDomain{
  owner: typeof REVIEW_DOMAIN_OWNER;
  evidenceResolver: ((reference: string) => {state: string; immutable?: boolean; reason?: string; id?: string; revisionId?: string}) | null;
  reviewAuthorityRegistry: ReviewAuthorityRegistry | null;
  allowTestAuthority: boolean;
  records: Array<ReturnType<typeof normalizedRecord>>;
  receipts: Array<{sequence: number; command: string; owner: string; id: string}>;
  pendingFormalOperations: Array<{operationId: string; reviewId: string; actorIdentity: string; expectedRevision: number; transition: string; payload: Record<string, unknown>}>;
  compareWorkingState: Map<string, {sessionId: string; pair: unknown; state: string; openedAt: string}>;
  seq: number;
  persistence: {mode: string; durable: boolean; status: string; reason: string};
  familyAdmissionClaim: boolean;
  reviewDecisionPresentationStatus: string;
  availability: ActionAvailabilityCore;
  formalClient: ReviewFormalClient | null = null;
  formalPersistence: {mode: string; durable: boolean; revision: number; readback: boolean} | null = null;
  formalStorageError: string | null = null;
  constructor(records=undefined,{evidenceResolver=null,reviewAuthorityRegistry=null,allowTestAuthority=false}={}){
    this.owner=REVIEW_DOMAIN_OWNER;
    this.evidenceResolver=evidenceResolver;
    this.reviewAuthorityRegistry=reviewAuthorityRegistry;
    this.allowTestAuthority=allowTestAuthority;
    const initialRecords=records===undefined?[]:records;
    this.records=clone(initialRecords).map(normalizedRecord);
    this.receipts=[];
    this.pendingFormalOperations=[];
    this.compareWorkingState=new Map();
    this.seq=0;
    this.persistence={mode:'SESSION_LOCAL',durable:false,status:'UNAVAILABLE',reason:'No surface-local persistence owner; no false Save.'};
    this.familyAdmissionClaim=false;
    this.reviewDecisionPresentationStatus='CONCEPT_CONTRACT_ONLY';
    this.availability=new ActionAvailabilityCore();
    for(const id of ['reviews.review','reviews.request','reviews.assign','reviews.start','reviews.finding','reviews.ready','reviews.continue','reviews.cancel','reviews.compare','reviews.supersede','reviews.rereview'])this.availability.register(id,{selection:{exact:1},activeModes:['review']});
  }
  snapshot(){return freeze({owner:this.owner,records:this.records,persistence:this.persistence,familyAdmissionClaim:this.familyAdmissionClaim,reviewDecisionPresentationStatus:this.reviewDecisionPresentationStatus,receipts:this.receipts,compareWorkingState:[...this.compareWorkingState.entries()]});}
  workingState(){
    return freeze({
      schema:'cep.reviews.working.v1',
      domain:'reviews',
      externalAuthority:false,
      formalStateDurable:false,
      sourceAuthorityAdmitted:false,
      ...(this.pendingFormalOperations.length?{pendingFormalOperations:clone(this.pendingFormalOperations)}:{}),
      records:this.records.filter(record=>REVIEW_WORKING_STATES.includes(record.state)).map(record=>({
        id:record.id,revisionId:record.revisionId,evidenceRefs:clone(record.evidenceRefs),criteriaRefs:clone(record.criteriaRefs),reviewerIdentity:record.reviewer?.identity||null,state:record.state,findings:clone(record.findings),effectiveDecisionRef:record.effectiveDecisionId||null,priorDecisionRef:record.priorDecisionRef||null,previousReviewRef:record.previousReviewRef||null,rereview:record.rereview||'NONE',requester:record.requester||null,purpose:record.purpose||null,requestedAt:record.requestedAt||null
      }))
    });
  }
  restoreWorkingState(payload){
    if(!payload||payload.schema!=='cep.reviews.working.v1'||payload.domain!=='reviews'||payload.externalAuthority!==false||payload.formalStateDurable!==false||payload.sourceAuthorityAdmitted!==false||!Array.isArray(payload.records))throw Error('REVIEWS_WORKING_STATE_INVALID');
    const allowedRoot=new Set(['schema','domain','externalAuthority','formalStateDurable','sourceAuthorityAdmitted','records','pendingFormalOperations']);
    if(Object.keys(payload).some(key=>!allowedRoot.has(key)))throw Error('REVIEWS_WORKING_STATE_INVALID');
    const pending=payload.pendingFormalOperations||[];
    if(!Array.isArray(pending)||pending.some(i=>!i||typeof i.operationId!=='string'||!i.operationId||typeof i.reviewId!=='string'||!i.reviewId||typeof i.actorIdentity!=='string'||!i.actorIdentity||!Number.isSafeInteger(i.expectedRevision)||i.expectedRevision<0||!['REQUEST','ASSIGN','START','FINDING','READY','DECIDE','CANCEL','REREVIEW'].includes(i.transition)||!i.payload||typeof i.payload!=='object')||new Set(pending.map(i=>i.operationId)).size!==pending.length)throw Error('REVIEWS_PENDING_INTENT_INVALID');
    const allowedRecord=new Set(['id','revisionId','evidenceRefs','criteriaRefs','reviewerIdentity','state','findings','effectiveDecisionRef','priorDecisionRef','previousReviewRef','rereview','requester','purpose','requestedAt']);
    const allowedFinding=new Set(['id','state','scopeDisposition','criterionRef','text','outOfScopeReason','createdAt','reviewRevisionRef']);
    // Findings are pinned to the review revision at creation. Appending another
    // finding advances the record to a new -fN revision without rewriting the
    // historical source revision held by earlier findings.
    const isFindingLineageRef=(recordRevision:string,findingRevision:string)=>
      typeof findingRevision==='string' && findingRevision.length>0 &&
      (recordRevision===findingRevision ||
      (recordRevision.startsWith(findingRevision+'-f') && /^(-f[0-9]+)+$/.test(recordRevision.slice(findingRevision.length))));
    const ids=new Set(),next=[];
    for(const row of payload.records){
      if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(key=>!allowedRecord.has(key)))throw Error('REVIEWS_WORKING_RECORD_INVALID');
      if(typeof row.id!=='string'||!row.id||ids.has(row.id)||typeof row.revisionId!=='string'||!row.revisionId||!REVIEW_WORKING_STATES.includes(row.state))throw Error('REVIEWS_WORKING_RECORD_INVALID');
      ids.add(row.id);
      if(!Array.isArray(row.evidenceRefs)||!row.evidenceRefs.length||row.evidenceRefs.some(ref=>typeof ref!=='string'||!ref.includes('@'))||new Set(row.evidenceRefs).size!==row.evidenceRefs.length||!Array.isArray(row.criteriaRefs)||!row.criteriaRefs.length||row.criteriaRefs.some(ref=>typeof ref!=='string'||!ref)||new Set(row.criteriaRefs).size!==row.criteriaRefs.length||typeof row.reviewerIdentity!=='string'||!row.reviewerIdentity||!Array.isArray(row.findings))throw Error('REVIEWS_WORKING_RECORD_INVALID');
      if(!['NONE','OPEN'].includes(row.rereview||'NONE'))throw Error('REVIEWS_WORKING_RECORD_INVALID');
      for(const ref of ['effectiveDecisionRef','priorDecisionRef','previousReviewRef'])if(row[ref]!==null&&row[ref]!==undefined&&(typeof row[ref]!=='string'||!row[ref]))throw Error('REVIEWS_WORKING_REFERENCE_INVALID');
      for(const field of ['requester','purpose','requestedAt'])if(row[field]!==null&&row[field]!==undefined&&typeof row[field]!=='string')throw Error('REVIEWS_WORKING_RECORD_INVALID');
      const findingIds=new Set();
      for(const finding of row.findings){
        if(!finding||typeof finding!=='object'||Array.isArray(finding)||Object.keys(finding).some(key=>!allowedFinding.has(key))||typeof finding.id!=='string'||!finding.id||findingIds.has(finding.id)||!REVIEW_FINDING_OUTCOMES.includes(finding.state)||!['IN_SCOPE','OUT_OF_SCOPE'].includes(finding.scopeDisposition)||typeof finding.text!=='string'||!finding.text.trim()||typeof finding.criterionRef!=='string'||!finding.criterionRef||typeof finding.createdAt!=='string'||!finding.createdAt||!isFindingLineageRef(row.revisionId,finding.reviewRevisionRef))throw Error('REVIEWS_WORKING_FINDING_INVALID');
        if(finding.scopeDisposition==='IN_SCOPE'&&!row.criteriaRefs.includes(finding.criterionRef))throw Error('REVIEWS_WORKING_FINDING_SCOPE_INVALID');
        if(finding.scopeDisposition==='OUT_OF_SCOPE'&&!(typeof finding.outOfScopeReason==='string'&&finding.outOfScopeReason.trim()))throw Error('REVIEWS_WORKING_FINDING_SCOPE_INVALID');
        findingIds.add(finding.id);
      }
      const resolved=this.resolveReviewerAuthority(row.reviewerIdentity),authorityAdmitted=resolved?.authorized===true&&(resolved.testOnly!==true||this.allowTestAuthority===true);
      const reviewer={identity:row.reviewerIdentity,permissionProofRef:authorityAdmitted?(resolved?.permissionProofRef||null):null,authorityAvailable:authorityAdmitted,assignmentPermissionAvailable:authorityAdmitted&&resolved?.canAssign===true};
      next.push(normalizedRecord({id:row.id,revisionId:row.revisionId,evidenceRefs:row.evidenceRefs,criteriaRefs:row.criteriaRefs,reviewer,state:row.state,findings:row.findings,decision:null,decisionHistory:[],effectiveDecisionId:row.effectiveDecisionRef||null,priorDecisionRef:row.priorDecisionRef||null,previousReviewRef:row.previousReviewRef||null,rereview:row.rereview||'NONE',requester:row.requester||null,purpose:row.purpose||null,requestedAt:row.requestedAt||null}));
    }
    this.records=[...this.records.filter(row=>Number.isSafeInteger(row.formalRevision)),...next.filter(row=>!this.records.some(current=>current.id===row.id&&Number.isSafeInteger(current.formalRevision)))];
    this.pendingFormalOperations=clone(pending);
    this.compareWorkingState=new Map();
    return this.workingState();
  }
  validateFormalAggregate(a){
    const validRefs=(refs)=>Array.isArray(refs)&&refs.length>0&&refs.every(ref=>typeof ref==='string'&&ref.trim().length>0)&&new Set(refs).size===refs.length;
    if(!a||typeof a!=='object'||Array.isArray(a)||typeof a.id!=='string'||!a.id||!Number.isSafeInteger(a.revision)||a.revision<1||!REVIEW_WORKFLOW_STATES.includes(a.state)||!validRefs(a.evidenceRefs)||a.evidenceRefs.some(ref=>!ref.includes('@'))||!validRefs(a.criteriaRefs)||typeof a.reviewerIdentity!=='string'||!a.reviewerIdentity||!Array.isArray(a.findings)||!Array.isArray(a.decisions)||typeof a.createdAt!=='string'||!a.createdAt)throw Error('REVIEW_FORMAL_AGGREGATE_INVALID');
    const findingIds=new Set();
    for(const f of a.findings){
      if(!f||typeof f.id!=='string'||!f.id||findingIds.has(f.id)||typeof f.text!=='string'||!f.text.trim()||!REVIEW_FINDING_OUTCOMES.includes(f.state)||typeof f.criterionRef!=='string'||!f.criterionRef||!['IN_SCOPE','OUT_OF_SCOPE'].includes(f.scopeDisposition)||typeof f.createdAt!=='string'||!f.createdAt)throw Error('REVIEW_FORMAL_FINDING_INVALID');
      if(f.scopeDisposition==='IN_SCOPE'&&(!a.criteriaRefs.includes(f.criterionRef)||f.outOfScopeReason!=null))throw Error('REVIEW_FORMAL_FINDING_SCOPE_INVALID');
      if(f.scopeDisposition==='OUT_OF_SCOPE'&&!(typeof f.outOfScopeReason==='string'&&f.outOfScopeReason.trim()))throw Error('REVIEW_FORMAL_FINDING_SCOPE_INVALID');
      findingIds.add(f.id);
    }
    const decisionIds=new Set();let previousDecision=null;
    for(const d of a.decisions){
      if(!d||typeof d.decisionId!=='string'||!d.decisionId||decisionIds.has(d.decisionId)||!REVIEW_DECISION_OUTCOMES.includes(d.outcome)||d.supersedesDecisionRef!==previousDecision||!Array.isArray(d.evidenceBasis)||!Array.isArray(d.criteriaBasis)||JSON.stringify(d.evidenceBasis)!==JSON.stringify(a.evidenceRefs)||JSON.stringify(d.criteriaBasis)!==JSON.stringify(a.criteriaRefs)||typeof d.actorIdentity!=='string'||!d.actorIdentity||typeof d.issuedAt!=='string'||!d.issuedAt)throw Error('REVIEW_FORMAL_DECISION_LINEAGE_INVALID');
      decisionIds.add(d.decisionId);previousDecision=d.decisionId;
    }
    if(a.state==='CLOSED'&&!a.decisions.length)throw Error('REVIEW_FORMAL_CLOSED_DECISION_MISSING');
    if(a.state==='READY_FOR_DECISION'&&!a.criteriaRefs.every(ref=>a.findings.some(f=>f.criterionRef===ref&&f.scopeDisposition==='IN_SCOPE')))throw Error('REVIEW_FORMAL_READINESS_COVERAGE_INVALID');
  }
  hydrateFormal(receipt){
    if(receipt?.ok!==true||receipt.reviewId!==receipt.aggregate?.id||!Number.isSafeInteger(receipt.revision)||receipt.revision<1||receipt.aggregate.revision!==receipt.revision)throw Error('REVIEW_FORMAL_HYDRATION_INVALID');
    const old=this.records.find(row=>row.id===receipt.reviewId),a=receipt.aggregate;
    this.validateFormalAggregate(a);
    if(old?.formalRevision>receipt.revision)return {ok:false,code:'REVIEW_OLD_FORMAL_REVISION_IGNORED'};
    if(old?.formalRevision===receipt.revision){if(JSON.stringify(old.formalAggregate)!==JSON.stringify(a))throw Error('REVIEW_EQUAL_REVISION_DIVERGENCE');const authority=this.resolveReviewerAuthority(a.reviewerIdentity);old.reviewer={identity:a.reviewerIdentity,permissionProofRef:authority?.permissionProofRef||null,authorityAvailable:authority?.authorized===true,assignmentPermissionAvailable:authority?.canAssign===true};return {ok:true,replayed:true};}
    const authority=this.resolveReviewerAuthority(a.reviewerIdentity),latest=a.decisions.at(-1)||null;
    const row=normalizedRecord({...a,formalAggregate:clone(a),formalRevision:receipt.revision,revisionId:'formal:'+receipt.revision,reviewer:{identity:a.reviewerIdentity,permissionProofRef:authority?.permissionProofRef||null,authorityAvailable:authority?.authorized===true,assignmentPermissionAvailable:authority?.canAssign===true},decision:a.state==='CLOSED'?latest:null,decisionHistory:a.decisions,effectiveDecisionId:latest?.decisionId||null,priorDecisionRef:latest?.supersedesDecisionRef||null,rereview:a.state!=='CLOSED'&&latest?'OPEN':'NONE',findings:a.findings.map(f=>({...f,reviewRevisionRef:'formal:'+receipt.revision}))});
    const index=this.records.findIndex(r=>r.id===row.id);if(index<0)this.records.push(row);else this.records[index]=row;
    this.formalPersistence={mode:'CEP_INTERNAL_SQLITE',durable:true,revision:receipt.revision,readback:true};this.reviewDecisionPresentationStatus='FORMAL_PROVIDER_READBACK_VERIFIED';return {ok:true,record:this.inspect(row.id)};
  }
  get(id){const r=this.records.find(x=>x.id===id);if(!r)throw Error('REVIEW_UNKNOWN:'+id);return r;}inspect(id){return freeze(this.get(id));}
  replaceRecord(id,next){const index=this.records.findIndex(item=>item.id===id);if(index<0)throw Error('REVIEW_UNKNOWN:'+id);this.records[index]=normalizedRecord(next);return this.records[index];}
  receipt(command,id,detail={}){const item=freeze({sequence:++this.seq,command,owner:this.owner,id,...detail});this.receipts.push(item);return item;}
  resolveReviewerAuthority(identity){
    if(!identity)return {authorized:false,reason:'REVIEWER_IDENTITY_REQUIRED'};
    if(this.reviewAuthorityRegistry){
      return this.reviewAuthorityRegistry.resolveReviewerAuthority(identity);
    }
    if(this.allowTestAuthority){
      return {authorized:true,canAssign:true,permissionProofRef:`perm:test:${identity}`,testOnly:true};
    }
    return null;
  }
  authorityFailure(record,{assignment=false}={}){
    if(!record.reviewer?.identity)return {ok:false,code:'REVIEWER_ACTOR_REQUIRED',mutated:false};
    if(this.reviewAuthorityRegistry){
      const resolved=this.reviewAuthorityRegistry.resolveReviewerAuthority(record.reviewer.identity);
      if(!resolved||!resolved.authorized)return {ok:false,code:'REVIEWER_AUTHORITY_UNAVAILABLE',mutated:false,reason:resolved?.reason||'REVIEWER_NOT_IN_AUTHORITY_REGISTRY'};
      if(('testOnly' in resolved && resolved.testOnly)&&!this.allowTestAuthority)return {ok:false,code:'TEST_AUTHORITY_NOT_ALLOWED_IN_PRODUCT',mutated:false};
      if(assignment&&!('canAssign' in resolved && resolved.canAssign))return {ok:false,code:'ASSIGNMENT_PERMISSION_UNAVAILABLE',mutated:false};
      return null;
    }
    if(this.allowTestAuthority){
      if(!record.reviewer.authorityAvailable||!record.reviewer.permissionProofRef)return {ok:false,code:'REVIEWER_AUTHORITY_UNAVAILABLE',mutated:false};
      if(assignment&&!record.reviewer.assignmentPermissionAvailable)return {ok:false,code:'ASSIGNMENT_PERMISSION_UNAVAILABLE',mutated:false};
      return null;
    }
    return {ok:false,code:'REVIEWER_AUTHORITY_UNAVAILABLE',mutated:false,reason:'Reviewer authority registry is not bound; caller-supplied fields are not authoritative.'};
  }
  resolveEvidenceRef(ref){if(!this.evidenceResolver)return {state:'UNVERIFIED_PROVIDER_UNBOUND',reason:'Evidence resolver is not bound.'};try{return this.evidenceResolver(ref);}catch(error){return {state:'UNAVAILABLE',reason:String(error?.message||error)};}}
  validatePinnedEvidence(refs){for(const ref of refs){if(typeof ref!=='string'||!ref.includes('@'))return {ok:false,code:'EXACT_EVIDENCE_REFS_REQUIRED',ref};const resolved=this.resolveEvidenceRef(ref);if(resolved?.state!=='RESOLVED'||resolved.immutable!==true)return {ok:false,code:resolved?.state==='UNVERIFIED_PROVIDER_UNBOUND'?'EVIDENCE_RESOLVER_UNBOUND':'ADMITTED_IMMUTABLE_EVIDENCE_REQUIRED',ref,resolution:resolved};}return {ok:true};}
  review(id,{action='continue',evidenceRefs=null,criteriaRefs=null,reviewer=null,requester='owner:local',purpose='Formal Evidence Review',newReviewId=null}={}){
   if(this.formalClient&&action!=='continue'){const transitions={request:'REQUEST',assign:'ASSIGN',start:'START',ready:'READY',cancel:'CANCEL',rereview:'REREVIEW'};return this.formalClient.commit(this,id,transitions[action],action==='request'?{evidenceRefs,criteriaRefs}:{});}
   let r=this.records.find(item=>item.id===id)||null;
   if(!r){
     if(action!=='request')return freeze({ok:false,code:'REVIEW_UNKNOWN',mutated:false,id});
     const pinnedEvidence=Array.isArray(evidenceRefs)?evidenceRefs.map(String).filter(Boolean):[],pinnedCriteria=Array.isArray(criteriaRefs)?criteriaRefs.map(String).filter(Boolean):[];
     if(!pinnedEvidence.length)return freeze({ok:false,code:'EXACT_EVIDENCE_REFS_REQUIRED',mutated:false});
     const evidenceValidation=this.validatePinnedEvidence(pinnedEvidence);
     if(!evidenceValidation.ok)return freeze({...evidenceValidation,mutated:false});
     if(!pinnedCriteria.length)return freeze({ok:false,code:'PINNED_CRITERIA_REQUIRED',mutated:false});
     if(!reviewer?.identity)return freeze({ok:false,code:'REVIEWER_ACTOR_REQUIRED',mutated:false});
     if(!this.reviewAuthorityRegistry&&!this.allowTestAuthority)return freeze({ok:false,code:'REVIEWER_AUTHORITY_UNAVAILABLE',mutated:false,reason:'Reviewer authority registry is not bound; caller-supplied fields are not authoritative.'});
     if(this.reviewAuthorityRegistry){
       const authCheck=this.reviewAuthorityRegistry.resolveReviewerAuthority(reviewer.identity);
       if(!authCheck||!authCheck.authorized)return freeze({ok:false,code:'REVIEWER_AUTHORITY_UNAVAILABLE',mutated:false,reason:authCheck?.reason||'REVIEWER_NOT_IN_AUTHORITY_REGISTRY'});
       if(('testOnly' in authCheck && authCheck.testOnly)&&!this.allowTestAuthority)return freeze({ok:false,code:'TEST_AUTHORITY_NOT_ALLOWED_IN_PRODUCT',mutated:false});
     }
     const registryCheck=this.reviewAuthorityRegistry?this.reviewAuthorityRegistry.resolveReviewerAuthority(reviewer.identity):null;
     const authorityAvailable=registryCheck?registryCheck.authorized===true:reviewer.authorityAvailable===true;
     const assignmentPermissionAvailable=registryCheck?('canAssign' in registryCheck && registryCheck.canAssign===true):reviewer.assignmentPermissionAvailable===true;
     const permissionProofRef=(registryCheck && 'permissionProofRef' in registryCheck ? registryCheck.permissionProofRef : null)||reviewer.permissionProofRef||null;
     const created=normalizedRecord({id:String(id),revisionId:`${id}:r1`,evidenceRefs:pinnedEvidence,criteriaRefs:pinnedCriteria,reviewer:{identity:String(reviewer.identity),permissionProofRef,authorityAvailable,assignmentPermissionAvailable},state:'REQUESTED',findings:[],decision:null,decisionHistory:[],effectiveDecisionId:null,rereview:'NONE',requester:String(requester),purpose:String(purpose),requestedAt:now()});
     this.records.push(created);
     this.receipt('reviews.review',created.id,{action:'request',state:'REQUESTED',pinnedEvidenceRefs:created.evidenceRefs,pinnedCriteriaRefs:created.criteriaRefs,requester:created.requester});
     return freeze({ok:true,record:created,mutated:true,pinned:true});
   }
  if(action==='rereview'){if(r.state!=='CLOSED'||!r.effectiveDecisionId)return freeze({ok:false,code:'CLOSED_DECIDED_REVIEW_REQUIRED_FOR_REREVIEW',mutated:false,state:r.state});if(!newReviewId)return freeze({ok:false,code:'NEW_REVIEW_ID_REQUIRED',mutated:false});if(this.records.some(x=>x.id===String(newReviewId)))return freeze({ok:false,code:'REVIEW_ID_CONFLICT',mutated:false});const evidenceValidation=this.validatePinnedEvidence(r.evidenceRefs);if(!evidenceValidation.ok)return freeze({...evidenceValidation,mutated:false});const created=normalizedRecord({id:String(newReviewId),revisionId:`${newReviewId}:r1`,evidenceRefs:r.evidenceRefs,criteriaRefs:r.criteriaRefs,reviewer:reviewer||r.reviewer,state:'REQUESTED',findings:[],decision:null,decisionHistory:clone(r.decisionHistory),effectiveDecisionId:r.effectiveDecisionId,priorDecisionRef:r.effectiveDecisionId,previousReviewRef:r.id,rereview:'OPEN',requester:String(requester),purpose:String(purpose||'Formal Evidence Re-review'),requestedAt:now()});this.records.push(created);this.receipt('reviews.review',created.id,{action:'rereview-request',previousReviewRef:r.id,priorDecisionRef:r.effectiveDecisionId,state:'REQUESTED'});return freeze({ok:true,record:created,mutated:true,priorReviewImmutable:true});}
  const failure=this.authorityFailure(r,{assignment:action==='assign'||action==='start'});if(failure)return freeze(failure);let next={...r};
  if(action==='assign'){if(r.state!=='REQUESTED')return freeze({ok:false,code:'REVIEW_STATE_ACTION_INVALID',mutated:false,state:r.state});next.state='ASSIGNED';}
  else if(action==='start'){if(r.state!=='ASSIGNED')return freeze({ok:false,code:'REVIEW_STATE_ACTION_INVALID',mutated:false,state:r.state});next.state='IN_REVIEW';}
  else if(action==='ready'){if(r.state!=='IN_REVIEW')return freeze({ok:false,code:'REVIEW_STATE_ACTION_INVALID',mutated:false,state:r.state});if(!r.findings.length)return freeze({ok:false,code:'REVIEW_FINDINGS_REQUIRED',mutated:false});next.state='READY_FOR_DECISION';}
  else if(action==='cancel'){if(!['REQUESTED','ASSIGNED','IN_REVIEW'].includes(r.state))return freeze({ok:false,code:'REVIEW_STATE_ACTION_INVALID',mutated:false,state:r.state});next.state='CANCELLED';}
  else if(action==='continue'){if(!['IN_REVIEW','READY_FOR_DECISION'].includes(r.state))return freeze({ok:false,code:'REVIEW_STATE_ACTION_INVALID',mutated:false,state:r.state});return freeze({ok:true,record:this.inspect(id),mutated:false,effectiveDecisionPreserved:true});}
  else return freeze({ok:false,code:'REVIEW_ACTION_UNKNOWN',mutated:false,action,state:r.state});
  this.replaceRecord(id,next);this.receipt('reviews.review',id,{action,state:next.state,effectiveDecisionId:r.effectiveDecisionId,pinnedEvidenceRefs:r.evidenceRefs,pinnedCriteriaRefs:r.criteriaRefs});return freeze({ok:true,record:this.get(id),mutated:next.state!==r.state,effectiveDecisionPreserved:r.effectiveDecisionId===this.get(id).effectiveDecisionId});
 }
 finding(id,{findingId=undefined,text=undefined,state='NOT_ASSESSABLE',criterionRef=null,scopeDisposition='IN_SCOPE',outOfScopeReason=null,expectedRevisionId=null}={}){if(this.formalClient)return this.formalClient.commit(this,id,'FINDING',{findingId,text,state,criterionRef,scopeDisposition,outOfScopeReason},expectedRevisionId);const r=this.get(id),failure=this.authorityFailure(r);if(failure)return freeze(failure);if(expectedRevisionId!==null&&expectedRevisionId!==r.revisionId)return freeze({ok:false,code:'REVIEW_REVISION_CONFLICT',mutated:false,currentRevisionId:r.revisionId,expectedRevisionId});if(!findingId||!text)return freeze({ok:false,code:'FINDING_INPUT_REQUIRED',mutated:false});if(r.findings.some(f=>f.id===findingId))return freeze({ok:false,code:'FINDING_ID_CONFLICT',mutated:false});if(r.state!=='IN_REVIEW')return freeze({ok:false,code:'REVIEW_NOT_FINDING_EDITABLE',mutated:false,state:r.state});const pinned=r.criteriaRefs,criterion=criterionRef||(pinned.length===1?pinned[0]:null);if(scopeDisposition==='IN_SCOPE'&&!criterion)return freeze({ok:false,code:'PINNED_CRITERION_REQUIRED',mutated:false});if(scopeDisposition==='IN_SCOPE'&&!pinned.includes(criterion))return freeze({ok:false,code:'CRITERION_OUTSIDE_PINNED_SCOPE',mutated:false,criterionRef:criterion});if(scopeDisposition==='OUT_OF_SCOPE'&&!String(outOfScopeReason||'').trim())return freeze({ok:false,code:'OUT_OF_SCOPE_REASON_REQUIRED',mutated:false});if(!['IN_SCOPE','OUT_OF_SCOPE'].includes(scopeDisposition))return freeze({ok:false,code:'FINDING_SCOPE_DISPOSITION_INVALID',mutated:false});if(!REVIEW_FINDING_OUTCOMES.includes(state))return freeze({ok:false,code:'FINDING_STATE_INVALID',mutated:false});const finding=freeze({id:String(findingId),state:String(state),scopeDisposition,criterionRef:criterion||String(criterionRef||'UNPINNED'),text:String(text),outOfScopeReason:scopeDisposition==='OUT_OF_SCOPE'?String(outOfScopeReason):null,createdAt:now(),reviewRevisionRef:r.revisionId});const next={...r,revisionId:`${r.revisionId}-f${this.seq+1}`,findings:[...r.findings,finding]};this.replaceRecord(id,next);this.receipt('reviews.finding',id,{findingId:finding.id,criterionRef:finding.criterionRef,scopeDisposition,effectiveDecisionId:r.effectiveDecisionId,decisionCreated:false});return freeze({ok:true,record:this.get(id),finding,mutated:true,note:'Finding appended; no Review Decision was created or replaced.'});}
 compare(id,{compareOwner=undefined,provider=undefined,left=undefined,right=undefined,sessionId=null}={}){const r=this.get(id);if(!compareOwner||compareOwner.ownerToken!=='AnalyticalCompare')return freeze({ok:false,code:'CENTRAL_ANALYTICAL_COMPARE_REQUIRED',mutated:false});if(!provider?.descriptor)return freeze({ok:false,code:'ANALYTICAL_PROVIDER_REQUIRED',mutated:false});const descriptor=provider.descriptor();if(!compareOwner.providerIds().includes(descriptor.providerId))compareOwner.registerProvider(provider);const pinnedBefore=freeze({evidenceRefs:r.evidenceRefs,criteriaRefs:r.criteriaRefs,effectiveDecisionId:r.effectiveDecisionId});let pair;try{pair=compareOwner.createPair({left:{providerId:descriptor.providerId,ref:left},right:{providerId:descriptor.providerId,ref:right}});}catch(error){return freeze({ok:false,code:'COMPARE_PAIR_REJECTED',reason:String(error?.message||error),mutated:false});}const sid=sessionId||`reviews.compare:${id}:${++this.seq}`,result=compareOwner.openSession(sid,pair);if(result.state==='ERROR')return freeze({ok:false,code:'COMPARE_ERROR',reason:result.reason,mutated:false});this.compareWorkingState.set(id,freeze({sessionId:sid,pair:result.pair,state:result.state,openedAt:now()}));const after=this.get(id),basisPreserved=JSON.stringify(pinnedBefore)===JSON.stringify({evidenceRefs:after.evidenceRefs,criteriaRefs:after.criteriaRefs,effectiveDecisionId:after.effectiveDecisionId});this.receipt('reviews.compare',id,{sessionId:sid,pairId:result.pair.pairId,compareOwner:compareOwner.owner,basisPreserved});return freeze({ok:true,mutated:false,workingState:this.compareWorkingState.get(id),result,basisPreserved});}
 supersede(id,{expectedDecisionId=undefined,newDecision=undefined,correctionReason=null,expectedRevisionId=null}={}){if(this.formalClient)return this.formalClient.commit(this,id,'DECIDE',{...newDecision,expectedDecisionId,correctionReason},expectedRevisionId);const r=this.get(id),failure=this.authorityFailure(r);if(failure)return freeze(failure);if(expectedRevisionId!==null&&expectedRevisionId!==r.revisionId)return freeze({ok:false,code:'REVIEW_REVISION_CONFLICT',mutated:false,currentRevisionId:r.revisionId,expectedRevisionId});if(r.state!=='READY_FOR_DECISION')return freeze({ok:false,code:'REVIEW_NOT_READY_FOR_DECISION',mutated:false,state:r.state});if(!r.findings.length)return freeze({ok:false,code:'REVIEW_FINDINGS_REQUIRED',mutated:false});const current=r.effectiveDecisionId||r.priorDecisionRef||null;if(current&&!r.decisionHistory.some(item=>item.decisionId===current))return freeze({ok:false,code:'PRIOR_DECISION_LINEAGE_UNRESOLVED',mutated:false,currentDecisionId:current});if(current!==expectedDecisionId)return freeze({ok:false,code:'STALE_EXPECTED_DECISION',mutated:false,currentDecisionId:current});if(!newDecision?.decisionId||!newDecision?.outcome)return freeze({ok:false,code:'DECISION_INPUT_REQUIRED',mutated:false});if(!REVIEW_DECISION_OUTCOMES.includes(String(newDecision.outcome)))return freeze({ok:false,code:'DECISION_OUTCOME_INVALID',mutated:false});if(r.decisionHistory.some(item=>item.decisionId===String(newDecision.decisionId)))return freeze({ok:false,code:'DECISION_ID_CONFLICT',mutated:false});if(current&&!String(correctionReason||newDecision.correctionReason||'').trim())return freeze({ok:false,code:'SUPERSESSION_REASON_REQUIRED',mutated:false});const decision=freeze({decisionId:String(newDecision.decisionId),outcome:String(newDecision.outcome),supersedesDecisionRef:current,evidenceBasis:clone(r.evidenceRefs),criteriaBasis:clone(r.criteriaRefs),correctionReason:String(correctionReason||newDecision.correctionReason||'Initial formal decision'),reviewerIdentity:r.reviewer.identity,issuedAt:newDecision.issuedAt||now(),affectedScope:clone(newDecision.affectedScope||{evidenceRefs:r.evidenceRefs,criteriaRefs:r.criteriaRefs}),provenance:clone(newDecision.provenance||{permissionProofRef:r.reviewer.permissionProofRef,reviewRevisionRef:r.revisionId})});const next={...r,decision,decisionHistory:[...r.decisionHistory,decision],effectiveDecisionId:decision.decisionId,state:'CLOSED',rereview:'NONE',revisionId:`${r.revisionId}-d${this.seq+1}`};this.replaceRecord(id,next);this.receipt('reviews.supersede',id,{decisionId:decision.decisionId,supersedes:current,historyCount:next.decisionHistory.length,expectedDecisionCAS:expectedDecisionId,pinnedEvidenceRefs:r.evidenceRefs,pinnedCriteriaRefs:r.criteriaRefs});return freeze({ok:true,record:this.get(id),decision,priorDecisionRetained:current?this.get(id).decisionHistory.some(item=>item.decisionId===current):true,mutated:true});}
 projectionForEvidence({evidenceRef=undefined,criterionRefs=[]}={}){const refs=new Set((criterionRefs||[]).map(String));const relevant=this.records.filter(r=>r.evidenceRefs.includes(evidenceRef)&&(!refs.size||r.criteriaRefs.some(ref=>refs.has(ref))));if(!relevant.length)return freeze({state:'RESOLVED',reviewStatus:'UNREVIEWED',effectiveDecision:'NONE'});const active=relevant.filter(r=>['REQUESTED','ASSIGNED','IN_REVIEW','READY_FOR_DECISION'].includes(r.state));const closed=relevant.filter(r=>r.state==='CLOSED'&&r.decision);const latestDecision=[...closed].sort((a,b)=>String(a.decision.issuedAt||'').localeCompare(String(b.decision.issuedAt||''))).at(-1)?.decision||null;const inherited=active.map(r=>r.effectiveDecisionId).find(Boolean);const inheritedDecision=inherited?relevant.flatMap(r=>r.decisionHistory).find(d=>d.decisionId===inherited)||null:null;return freeze({state:'RESOLVED',reviewStatus:active.length?'IN_REVIEW':closed.length?'REVIEWED':'UNREVIEWED',effectiveDecision:(latestDecision||inheritedDecision)?.outcome||'NONE',effectiveDecisionId:(latestDecision||inheritedDecision)?.decisionId||null});}
 setAuthority(id,available){const r=this.get(id);this.replaceRecord(id,{...r,reviewer:{...r.reviewer,authorityAvailable:available===true}});return this.inspect(id);}setAssignmentPermission(id,available){const r=this.get(id);this.replaceRecord(id,{...r,reviewer:{...r.reviewer,assignmentPermissionAvailable:available===true}});return this.inspect(id);}
 presentationSnapshot(id,{direction='auto',locale='en'}={}){const r=this.get(id),unavailable=!r.reviewer.authorityAvailable;const shared=createReviewDecisionPresentationSnapshot({id:`presentation:${r.id}:${r.revisionId}`,title:`Review ${r.id}`,summary:`Pinned evidence ${r.evidenceRefs.join(', ')}`,state:unavailable?'UNAVAILABLE':r.decision?.supersedesDecisionRef?'SUPERSEDED':r.state==='CLOSED'?'READ_ONLY':'AVAILABLE',stateLabel:unavailable?'Authority unavailable':r.state,stateMessage:unavailable?'Reviewer authority registry is unavailable; inspection is allowed but decision mutation is unavailable.':'Presentation is inspection-only; formal mutation stays in W04ReviewDomain.',direction,locale,labels:{family:'Review domain projection',criteria:'Pinned criterion',findings:'Findings',decision:'Effective decision',supersession:'Supersession',unavailable:'Unavailable'},criteria:r.criteriaRefs.map((ref,index)=>({id:`criterion-${index+1}`,label:ref,detail:'Pinned at review request; never resolved through a latest-policy alias.',badge:'pinned',tone:'info'})),findings:r.findings.map(f=>({id:f.id,label:f.text,detail:`${f.scopeDisposition||'IN_SCOPE'} · ${f.criterionRef||'no criterion'} · ${f.state}`,badge:f.state,tone:f.scopeDisposition==='OUT_OF_SCOPE'?'quiet':'attention'})),decision:r.decision?{id:r.decision.decisionId,label:r.decision.outcome,detail:`Evidence: ${r.decision.evidenceBasis.join(', ')}; criteria: ${(Array.isArray(r.decision.criteriaBasis)?r.decision.criteriaBasis:[r.decision.criteriaBasis]).join(', ')}`,badge:'domain-owned',tone:'neutral'}:null,supersession:r.decision?.supersedesDecisionRef?{id:'supersession',label:`Supersedes ${r.decision.supersedesDecisionRef}`,detail:`Append-only lineage · ${r.decisionHistory.length} decision record(s) retained.`,badge:'lineage',tone:'info'}:null,sourceNote:'ReviewDecisionPresentationOwner is inspection-only; formal Evidence Review semantics and immutable Decision lineage remain W04ReviewDomain-owned.'});return freeze({...shared,familyStatus:this.reviewDecisionPresentationStatus,realConsumerStatus:this.formalPersistence?.readback===true?'FORMAL_PROVIDER_READBACK_VERIFIED':'W04_NOT_SELF_ADMITTED'});}
}
export function createReviewsCompareProvider(domain){return createAnalyticalProviderBoundary({descriptor:{providerId:'w04.reviews.analysis',domainKind:'Review',schemaVersion:'1.2.0',comparatorVersion:'1.1.0',identityShape:'{id,revisionId}'},validateExactRef(ref){if(!ref||typeof ref.id!=='string'||typeof ref.revisionId!=='string')throw Error('REVIEW_EXACT_REF_REQUIRED');return {id:ref.id,revisionId:ref.revisionId};},refKey(ref){return canonicalAnalyticalIdentityKey('w04-reviews',[ref.id,ref.revisionId]);},resolve(ref){const r=domain.records.find(x=>x.id===ref.id&&x.revisionId===ref.revisionId);if(!r)return {state:'MISSING',reason:'Exact Review revision is not present.',reasonCode:'EXACT_REVISION_MISSING',provenanceRefs:[]};return {state:'RESOLVED',objectId:r.id,revisionId:r.revisionId,schemaVersion:'1.2.0',fields:[['state','Review state',r.state],['findingCount','Finding count',r.findings.length],['decision','Effective decision',r.decision?.outcome??'NONE'],['priorDecision','Prior effective decision',r.priorDecisionRef??'NONE'],['criterionScope','Pinned criteria',r.criteriaRefs.join('|')],['evidenceBasis','Pinned evidence',r.evidenceRefs.join('|')]].map(([path,label,value])=>({path,label,type:typeof value==='number'?'number':'string',present:true,value,provenanceRefs:[{reviewId:r.id,revisionId:r.revisionId}]})),provenanceRefs:[{reviewId:r.id,revisionId:r.revisionId,evidenceRefs:clone(r.evidenceRefs)}],domainContext:{owner:REVIEW_DOMAIN_OWNER,authority:'FORMAL_REVIEW_DOMAIN_ONLY',gatePs003Claim:false}};},preflightCompatibility(){return {compatible:true,comparatorVersion:'1.1.0'};}});}
