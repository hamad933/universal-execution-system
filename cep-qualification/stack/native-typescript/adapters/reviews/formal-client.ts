import {createLocalPersistenceClient} from '../persistence/local-persistence-client.js';
const clone=(x:any)=>structuredClone(x);
const equal=(a:any,b:any)=>JSON.stringify(a)===JSON.stringify(b);
const canonical=(value:any):string=>JSON.stringify(value&&typeof value==='object'?(Array.isArray(value)?value.map((x:any)=>JSON.parse(canonical(x))):Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,JSON.parse(canonical(value[key]))]))):value);
const intentDigest=async(intent:any)=>{const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical({reviewId:intent.reviewId,expectedRevision:intent.expectedRevision,operationId:intent.operationId,actorIdentity:intent.actorIdentity,transition:intent.transition,payload:intent.payload})));return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');};
/** One atomic adoption of genuine internal workspace authorities. */
export function hydrateInternalReviewAuthorities(owner:any,registry:any){
 if(owner?.ok!==true||!Array.isArray(owner.authorities)||!registry?.authorities)throw Error('REVIEW_AUTHORITY_REGISTRY_UNAVAILABLE');
 const staged=Object.assign(Object.create(Object.getPrototypeOf(registry)),registry);staged.authorities=new Map();
 const seen=new Set<string>();for(const a of owner.authorities){if(typeof a?.identity!=='string'||!a.identity.trim()||seen.has(a.identity)||!a.permissionProofRef)throw Error('REVIEW_AUTHORITY_DUPLICATE_OR_INVALID');seen.add(a.identity);staged.registerReviewer(a.identity,a);}
 registry.authorities=staged.authorities;return {ok:true,count:seen.size};
}
/** Formal storage transport only; W04ReviewDomain owns behavior and hydration. */
export class ReviewFormalClient {
 client:any;actorIdentity:string|null=null;pending=new Map<string,any>();generation=0;inFlightByReview=new Set<string>();
 constructor({client=createLocalPersistenceClient()}:any={}){this.client=client;}
 intentKey(i:any){return JSON.stringify({reviewId:i.reviewId,transition:i.transition,payload:i.payload});}
 syncPending(domain:any){const next=clone([...this.pending.values()]);if(canonical(domain.pendingFormalOperations||[])===canonical(next))return;domain.pendingFormalOperations=next;domain.workingPersistenceBinding?.changed?.();}
 restorePending(domain:any){for(const i of domain.pendingFormalOperations||[])this.pending.set(this.intentKey(i),clone(i));}
 async owner(){const r=await this.client.request('GET','/v1/evidence-owner/owner');if(r?.ok!==true||!Array.isArray(r.authorities))throw Error('REVIEW_OWNER_READ_UNAVAILABLE');this.actorIdentity=r.owner?.identity||null;return r;}
 async initialize(identity:string){const r=await this.client.request('POST','/v1/evidence-owner/initialize',{identity});if(r?.ok!==true||r.owner?.identity!==identity||r.authority?.identity!==identity||r.authority?.permissionProofRef!==r.owner?.proofRef)throw Error(r.code||'REVIEW_OWNER_ENROLLMENT_UNCONFIRMED');return this.owner();}
 async refresh(domain:any){
  this.restorePending(domain);
  const epoch=++this.generation;
  const owner=await this.client.request('GET','/v1/evidence-owner/owner');
  if(owner?.ok!==true||!Array.isArray(owner.authorities))throw Error('REVIEW_OWNER_READ_UNAVAILABLE');
  const ownerIdentity=owner.owner?.identity||null;
  const r=await this.client.request('GET','/v1/reviews/catalog');
  if(r?.ok!==true||!Array.isArray(r.reviews))throw Error('REVIEW_FORMAL_CATALOG_UNAVAILABLE');
  if(epoch!==this.generation)return {ok:false,code:'REVIEW_STALE_HYDRATION_IGNORED'};
  // Hydration is speculative until the whole catalog and authority set validate.
  const staged=Object.assign(Object.create(Object.getPrototypeOf(domain)),domain);
  staged.records=clone(domain.records);
  staged.formalPersistence=clone(domain.formalPersistence);
  const authority=domain.reviewAuthorityRegistry;
  if(!authority?.authorities)throw Error('REVIEW_AUTHORITY_REGISTRY_UNAVAILABLE');
  staged.reviewAuthorityRegistry=Object.assign(Object.create(Object.getPrototypeOf(authority)),authority);
  staged.reviewAuthorityRegistry.authorities=new Map();
  const authorityIds=new Set<string>();
  for(const a of owner.authorities){
    if(typeof a?.identity!=='string'||!a.identity.trim()||authorityIds.has(a.identity)||!a.permissionProofRef)throw Error('REVIEW_AUTHORITY_DUPLICATE_OR_INVALID');
    authorityIds.add(a.identity);staged.reviewAuthorityRegistry.registerReviewer(a.identity,a);
  }
  const seenIds=new Set<string>();
  for(const receipt of r.reviews){
    if(typeof receipt?.reviewId!=='string'||!receipt.reviewId||seenIds.has(receipt.reviewId)||!Number.isSafeInteger(receipt.revision)||receipt.revision<1)throw Error('REVIEW_CATALOG_DUPLICATE_OR_INVALID');
    seenIds.add(receipt.reviewId);
    const applied=staged.hydrateFormal(receipt);
    if(applied?.ok!==true)throw Error('REVIEW_CATALOG_HYDRATION_UNCONFIRMED');
  }
  if(epoch!==this.generation)return {ok:false,code:'REVIEW_STALE_HYDRATION_IGNORED'};
  // Single synchronous adoption: malformed second rows never partially replace live truth.
  domain.records=staged.records;
  authority.authorities=staged.reviewAuthorityRegistry.authorities;
  domain.formalPersistence=staged.formalPersistence;
  domain.reviewDecisionPresentationStatus=staged.reviewDecisionPresentationStatus;
  this.actorIdentity=ownerIdentity;
  for(const [key,intent]of this.pending){if(intent.actorIdentity===ownerIdentity){const result=await this.reconcile(domain,intent);if(result.ok||result.code==='REVIEW_OPERATION_SUPERSEDED')this.pending.delete(key);}}
  this.syncPending(domain);
  return {ok:true,count:r.reviews.length,ownerIdentity};
 }
 async read(action:string,key:string,value:string){const r=await this.client.request('GET','/v1/reviews/'+action+'?'+new URLSearchParams({[key]:value}));if(r?.ok!==true)throw Error(r.code||'REVIEW_FORMAL_READ_UNAVAILABLE');return r;}
 matches(intent:any,aggregate:any){if(!aggregate||aggregate.id!==intent.reviewId||aggregate.revision!==intent.expectedRevision+1)return false;const p=intent.payload,t=intent.transition;if(t==='REQUEST')return equal(aggregate.evidenceRefs,p.evidenceRefs)&&equal(aggregate.criteriaRefs,p.criteriaRefs)&&aggregate.state==='REQUESTED';if(t==='FINDING')return aggregate.findings.some((f:any)=>f.id===p.findingId&&f.text===p.text&&f.criterionRef===p.criterionRef&&f.state===(p.state||'NOT_ASSESSABLE'));if(t==='DECIDE'){const d=aggregate.decisions.at(-1);return d?.decisionId===p.decisionId&&d.outcome===p.outcome&&d.actorIdentity===intent.actorIdentity&&(p.expectedDecisionId===undefined||d.supersedesDecisionRef===p.expectedDecisionId);}const states:any={ASSIGN:'ASSIGNED',START:'IN_REVIEW',READY:'READY_FOR_DECISION',CANCEL:'CANCELLED',REREVIEW:'REQUESTED'};return aggregate.state===states[t]&&(t!=='ASSIGN'||aggregate.reviewerIdentity===(p.reviewerIdentity||intent.actorIdentity));}
 async reconcile(domain:any,intent:any){try{
  const op=(await this.read('operation','operationId',intent.operationId)).operation;
  if(!op)return {ok:false,code:'REVIEW_OPERATION_NOT_FOUND',operationId:intent.operationId,dirty:true};
  if(op.reviewId!==intent.reviewId||op.operationId!==intent.operationId||op.revision!==intent.expectedRevision+1||op.intentDigest!==await intentDigest(intent)||!this.matches(intent,op.aggregate))return {ok:false,code:'REVIEW_OPERATION_UNCONFIRMED',operationId:intent.operationId,dirty:true};
  const seen=(await this.read('read','reviewId',intent.reviewId)).review,hist=(await this.read('history','reviewId',intent.reviewId)).history;
  if(!seen||seen.reviewId!==intent.reviewId||seen.revision<op.revision||!Array.isArray(hist)||!hist.some((e:any)=>e.operationId===intent.operationId&&e.revision===op.revision&&equal(e.aggregate,op.aggregate)))return {ok:false,code:'REVIEW_AUTHORITATIVE_READBACK_MISMATCH',operationId:intent.operationId,dirty:true};
  const hydrated=domain.hydrateFormal(seen);
  if(hydrated?.ok!==true)return {ok:false,code:'REVIEW_CURRENT_REVISION_READBACK_CONFLICT',operationId:intent.operationId,dirty:true};
  if(seen.revision>op.revision)return {ok:false,code:'REVIEW_OPERATION_SUPERSEDED',committed:true,current:false,settled:true,readback:true,reviewId:intent.reviewId,operationId:intent.operationId,revision:op.revision,currentRevision:seen.revision,record:domain.inspect(intent.reviewId),dirty:false};
  return {ok:true,committed:true,current:true,readback:true,reviewId:intent.reviewId,operationId:intent.operationId,revision:op.revision,currentRevision:seen.revision,record:domain.inspect(intent.reviewId),status:intent.transition==='DECIDE'?'FORMAL_DECISION_COMMITTED':'FORMAL_TRANSITION_COMMITTED'};
 }catch(e){return {ok:false,code:'REVIEW_OUTCOME_UNKNOWN',operationId:intent.operationId,dirty:true,reason:String((e as any)?.message||e)};}}
 async commit(domain:any,reviewId:string,transition:string,payload:any={},expectedRevisionId:any=null){
  const row=domain.records.find((r:any)=>r.id===reviewId);
  if(!this.actorIdentity)return {ok:false,code:'WORKSPACE_OWNER_NOT_ENROLLED'};
  if(expectedRevisionId!==null&&expectedRevisionId!==row?.revisionId)return {ok:false,code:'REVIEW_REVISION_CONFLICT',dirty:true};
  if(this.inFlightByReview.has(reviewId))return {ok:false,code:'REVIEW_OPERATION_IN_FLIGHT',dirty:true};
  this.inFlightByReview.add(reviewId);
  try {
   this.restorePending(domain);
   const key=this.intentKey({reviewId,transition,payload}),old=this.pending.get(key);
   if(old&&old.actorIdentity!==this.actorIdentity)return {ok:false,code:'REVIEW_PENDING_ACTOR_CONFLICT',dirty:true};
   const intent=old||{reviewId,transition,payload:clone(payload),expectedRevision:row?.formalRevision||0,operationId:globalThis.crypto.randomUUID(),actorIdentity:this.actorIdentity};
   this.pending.set(key,intent);this.syncPending(domain);this.generation++;
   let receipt:any;try{receipt=await this.client.request('POST','/v1/reviews/transition',intent);}catch{receipt={ok:false,code:'REVIEW_OUTCOME_UNKNOWN'};}
   const verified=await this.reconcile(domain,intent);
   // A client-side timeout is never proof of noncommit. Provider operation readback must
   // positively distinguish an absent idempotency key from a committed transition.
   const refused=receipt?.ok===false&&receipt.httpStatus>=400&&receipt.httpStatus<500&&verified.code==='REVIEW_OPERATION_NOT_FOUND';
   if(verified.ok||verified.code==='REVIEW_OPERATION_SUPERSEDED'||refused)this.pending.delete(key);
   this.syncPending(domain);
   return refused?{...receipt,dirty:true,noncommitVerified:true}:verified;
  } finally {this.inFlightByReview.delete(reviewId);}
 }
}
