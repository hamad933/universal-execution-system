/**
 * Isolated Releases lifecycle policy and source-exact manifest model.
 * No method here publishes/deploys, approves on behalf of an Owner, or touches
 * global LATEST, an existing operational SQLite database, or a remote provider.
 * External decisions and deployment observations are evidence only; their
 * authenticity must be verified by an independently injected trusted provider.
 */
export const RELEASE_MANIFEST_SCHEMA='cep.releases.exact-manifest.v1';
export const RELEASE_LIFECYCLE_OWNER='ReleasesLifecyclePolicy';
export type ReleaseStage='candidate'|'ready'|'approved'|'published'|'superseded'|'archived'|'failed';
export type ReleaseSource={candidateId:string;version:string;commitSHA:string;treeSHA:string;parentReleaseId:string|null};
export type ReleaseArtifact={id:string;revision:string;digest:string;sourceCommitSHA:string};
export type ReleaseEvidence={id:string;digest:string;artifactId:string;artifactRevision:string;decision:'PASS'|'FAIL'|'PENDING'};
export type ReleaseReview={id:string;reviewer:string;decision:'APPROVED'|'REJECTED'|'PENDING';manifestDigest:string};
export type ReleaseManifest={schema:typeof RELEASE_MANIFEST_SCHEMA;source:ReleaseSource;artifacts:ReleaseArtifact[];evidence:ReleaseEvidence[];requiredEvidenceIds:string[];requiredReviewIds:string[];manifestDigest:string};
export type ReleaseEvent={eventId:string;kind:string;stage:ReleaseStage;manifestDigest:string;receiptId:string|null;intentSignature:string;timestamp:string};
export type ReleaseSnapshot={source:ReleaseSource;stage:ReleaseStage;revision:number;manifest:ReleaseManifest|null;reviews:ReleaseReview[];events:ReleaseEvent[];publicationReceiptId:string|null;supersededBy:string|null};
export type ReleaseResult={ok:boolean;code:string;snapshot:ReleaseSnapshot;blockers?:string[];reused?:boolean};
export type ExternalReceipt={id:string;manifestDigest:string;candidateId:string;sourceCommitSHA:string;previousReleaseId?:string|null};
export type ExternalReceiptVerifier=(kind:'OWNER_APPROVAL'|'PUBLICATION_OBSERVED'|'SUPERSESSION_OBSERVED',receipt:ExternalReceipt)=>boolean|Promise<boolean>;
const duplicate=<T>(value:T):T=>structuredClone(value);
const sha=/^[0-9a-f]{40,64}$/i;
const digest=/^[0-9a-f]{64}$/i;
const token=(s:any)=>typeof s==='string'&&s.trim().length>0&&s.length<=256&&!/[\u0000-\u001f]/.test(s);
const ordered=(s:string[])=>[...s].sort((a,b)=>a.localeCompare(b,'en'));
const unique=(arr:string[])=>new Set(arr).size===arr.length;
const stable=(v:any):string=>JSON.stringify(v&&typeof v==='object'?(Array.isArray(v)?v.map(x=>JSON.parse(stable(x))):Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(stable(v[k]))]))):v);
const hash=async(value:string)=>{if(!globalThis.crypto?.subtle)throw Error('RELEASE_CRYPTO_UNAVAILABLE');const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');};
const identity=(source:ReleaseSource)=>token(source?.candidateId)&&token(source?.version)&&sha.test(source?.commitSHA||'')&&sha.test(source?.treeSHA||'')&&(source.parentReleaseId===null||token(source.parentReleaseId));
const sameSource=(a:ReleaseSource,b:ReleaseSource)=>stable(a)===stable(b);
export function validateReleaseInputs(source:ReleaseSource,artifacts:ReleaseArtifact[],evidence:ReleaseEvidence[],requiredEvidenceIds:string[],requiredReviewIds:string[],currentArtifacts:ReleaseArtifact[]){
  const blockers:string[]=[];
  if(!identity(source))blockers.push('SOURCE_IDENTITY_INVALID');
  if(!Array.isArray(artifacts)||artifacts.length===0)blockers.push('MISSING_SELECTED_ARTIFACTS');
  if(!Array.isArray(currentArtifacts))blockers.push('CURRENT_ARTIFACT_PROVIDER_UNAVAILABLE');
  const ids=(artifacts||[]).map(a=>a?.id);
  if(!unique(ids))blockers.push('DUPLICATE_ARTIFACT_ID');
  for(const a of artifacts||[]){
    if(!token(a?.id)||!token(a?.revision)||!digest.test(a?.digest||'')||a?.sourceCommitSHA!==source?.commitSHA)blockers.push(`INVALID_OR_WRONG_SOURCE_ARTIFACT:${a?.id||'?'}`);
    const current=(currentArtifacts||[]).filter(c=>c.id===a?.id);
    if(current.length!==1)blockers.push(`MISSING_OR_CONFLICTING_CURRENT_ARTIFACT:${a?.id||'?'}`);
    else if(stable(a)!==stable(current[0]))blockers.push(`STALE_ARTIFACT_REVISION_OR_DIGEST:${a.id}`);
  }
  if(!Array.isArray(requiredEvidenceIds)||!requiredEvidenceIds.length||!unique(requiredEvidenceIds))blockers.push('REQUIRED_EVIDENCE_POLICY_INVALID');
  if(!Array.isArray(requiredReviewIds)||!requiredReviewIds.length||!unique(requiredReviewIds))blockers.push('REQUIRED_REVIEW_POLICY_INVALID');
  if(!Array.isArray(evidence)||!unique((evidence||[]).map(e=>e?.id)))blockers.push('DUPLICATE_OR_INVALID_EVIDENCE');
  for(const e of evidence||[]){
    const artifact=(artifacts||[]).find(a=>a.id===e?.artifactId);
    if(!token(e?.id)||!digest.test(e?.digest||'')||!artifact||artifact.revision!==e?.artifactRevision||!['PASS','FAIL','PENDING'].includes(e?.decision))blockers.push(`EVIDENCE_REVISION_OR_REFERENCE_MISMATCH:${e?.id||'?'}`);
  }
  for(const id of requiredEvidenceIds||[]){const e=(evidence||[]).find(e=>e.id===id);if(!e||e.decision!=='PASS')blockers.push(`REQUIRED_EVIDENCE_NOT_PASS:${id}`);}
  return ordered([...new Set(blockers)]);
}
export function evaluateReleaseReadiness(snapshot:ReleaseSnapshot,currentArtifacts:ReleaseArtifact[]):string[]{
  const m=snapshot.manifest;
  if(!m)return ['MANIFEST_NOT_PREPARED'];
  let blockers=validateReleaseInputs(m.source,m.artifacts,m.evidence,m.requiredEvidenceIds,m.requiredReviewIds,currentArtifacts);
  if(!sameSource(snapshot.source,m.source))blockers.push('MANIFEST_SOURCE_CHANGED');
  for(const id of m.requiredReviewIds){
    const matches=snapshot.reviews.filter(r=>r.id===id);
    if(matches.length!==1||matches[0].decision!=='APPROVED'||matches[0].manifestDigest!==m.manifestDigest)blockers.push(`REVIEW_MISSING_REJECTED_OR_STALE:${id}`);
  }
  return ordered([...new Set(blockers)]);
}
/** Explicitly isolated, CAS revisioned lifecycle engine. No persistence implied. */
export class ReleaseLifecycleLedger{
  private records=new Map<string,ReleaseSnapshot>();private versionOwners=new Map<string,string>();
  private readonly verifier:ExternalReceiptVerifier|null;
  constructor(verifier:ExternalReceiptVerifier|null=null){this.verifier=verifier;}
  create(source:ReleaseSource){
    if(!identity(source))throw Error('SOURCE_IDENTITY_INVALID');
    if(this.records.has(source.candidateId)||this.versionOwners.has(source.version))throw Error('DUPLICATE_RELEASE_ID_OR_VERSION');
    if(source.parentReleaseId&&!this.records.has(source.parentReleaseId))throw Error('PREVIOUS_RELEASE_NOT_FOUND');
    const row:ReleaseSnapshot={source:duplicate(source),stage:'candidate',revision:1,manifest:null,reviews:[],events:[],publicationReceiptId:null,supersededBy:null};
    this.records.set(source.candidateId,row);this.versionOwners.set(source.version,source.candidateId);return duplicate(row);
  }
  get(id:string){const row=this.records.get(id);return row?duplicate(row):null;}
  list(){return [...this.records.values()].map(duplicate);}
  private result(row:ReleaseSnapshot,ok:boolean,code:string,blockers?:string[],reused?:boolean):ReleaseResult{return {ok,code,snapshot:duplicate(row),...(blockers?{blockers}:{}),...(reused?{reused:true}:{})};}
  private write(row:ReleaseSnapshot,expectedRevision:number,eventId:string,kind:string,mutation:(draft:ReleaseSnapshot)=>void,intent:any=null):ReleaseResult{
    row=this.records.get(row.source.candidateId)!; // live CAS read after any async provider boundary
    if(!token(eventId))return this.result(row,false,'EVENT_ID_INVALID');
    const signature=stable(intent);
    const same=row.events.find(e=>e.eventId===eventId);
    if(same){const exact=same.kind===kind&&same.intentSignature===signature;return this.result(row,exact,exact?'DUPLICATE_EVENT_REUSED':'EVENT_ID_CONFLICT',undefined,exact);}
    if(!Number.isSafeInteger(expectedRevision)||expectedRevision!==row.revision)return this.result(row,false,'STALE_REVISION_ACK_REJECTED');
    const draft=duplicate(row);mutation(draft);draft.revision++;
    draft.events.push({eventId,kind,stage:draft.stage,manifestDigest:draft.manifest?.manifestDigest||'NONE',receiptId:null,intentSignature:signature,timestamp:new Date().toISOString()});
    this.records.set(row.source.candidateId,draft);return this.result(draft,true,'COMMITTED');
  }
  async prepare(id:string,expectedRevision:number,eventId:string,input:{artifacts:ReleaseArtifact[];currentArtifacts:ReleaseArtifact[];evidence:ReleaseEvidence[];requiredEvidenceIds:string[];requiredReviewIds:string[]}){
    const row=this.records.get(id);if(!row)throw Error('RELEASE_NOT_FOUND');
    if(row.events.some(e=>e.eventId===eventId))return this.write(row,expectedRevision,eventId,'PREPARED',()=>{},input);
    if(row.stage!=='candidate'&&row.stage!=='failed')return this.result(row,false,'IMMUTABLE_OR_INVALID_PREPARE_STAGE');
    const blockers=validateReleaseInputs(row.source,input.artifacts,input.evidence,input.requiredEvidenceIds,input.requiredReviewIds,input.currentArtifacts);
    if(blockers.length)return this.result(row,false,'PREPARATION_REJECTED',blockers);
    const m={schema:RELEASE_MANIFEST_SCHEMA,source:duplicate(row.source),artifacts:duplicate(input.artifacts).sort((a,b)=>a.id.localeCompare(b.id)),evidence:duplicate(input.evidence).sort((a,b)=>a.id.localeCompare(b.id)),requiredEvidenceIds:ordered(input.requiredEvidenceIds),requiredReviewIds:ordered(input.requiredReviewIds)} as Omit<ReleaseManifest,'manifestDigest'>;
    const manifest:ReleaseManifest={...m,manifestDigest:await hash(stable(m))};
    return this.write(row,expectedRevision,eventId,'PREPARED',draft=>{draft.manifest=manifest;draft.reviews=[];draft.stage='candidate';},input);
  }
  review(id:string,expectedRevision:number,eventId:string,review:ReleaseReview){
    const row=this.records.get(id);if(!row)throw Error('RELEASE_NOT_FOUND');
    if(row.events.some(e=>e.eventId===eventId))return this.write(row,expectedRevision,eventId,'REVIEWED',()=>{},review);
    if(row.stage!=='candidate'||!row.manifest)return this.result(row,false,'REVIEW_STAGE_INVALID');
    if(!token(review?.id)||!token(review?.reviewer)||!['APPROVED','REJECTED','PENDING'].includes(review?.decision)||review.manifestDigest!==row.manifest.manifestDigest)return this.result(row,false,'STALE_OR_INVALID_REVIEW');
    if(!row.manifest.requiredReviewIds.includes(review.id))return this.result(row,false,'UNREQUESTED_REVIEW');
    return this.write(row,expectedRevision,eventId,'REVIEWED',draft=>{draft.reviews=draft.reviews.filter(r=>r.id!==review.id).concat(duplicate(review));},review);
  }
  markReady(id:string,expectedRevision:number,eventId:string,currentArtifacts:ReleaseArtifact[]){
    const row=this.records.get(id);if(!row)throw Error('RELEASE_NOT_FOUND');
    if(row.events.some(e=>e.eventId===eventId))return this.write(row,expectedRevision,eventId,'READY',()=>{},currentArtifacts);
    if(row.stage!=='candidate')return this.result(row,false,'READY_STAGE_INVALID');
    const blockers=evaluateReleaseReadiness(row,currentArtifacts);
    if(blockers.length)return this.result(row,false,'READINESS_BLOCKED',blockers);
    return this.write(row,expectedRevision,eventId,'READY',draft=>{draft.stage='ready';},currentArtifacts);
  }
  private async verified(kind:'OWNER_APPROVAL'|'PUBLICATION_OBSERVED'|'SUPERSESSION_OBSERVED',row:ReleaseSnapshot,receipt:ExternalReceipt){
    if(!this.verifier||!token(receipt?.id)||receipt.candidateId!==row.source.candidateId||receipt.sourceCommitSHA!==row.source.commitSHA||receipt.manifestDigest!==row.manifest?.manifestDigest)return false;
    try{return await this.verifier(kind,duplicate(receipt))===true}catch{return false}
  }
  async acknowledgeOwnerApproval(id:string,expectedRevision:number,eventId:string,receipt:ExternalReceipt){
    const row=this.records.get(id);if(!row)throw Error('RELEASE_NOT_FOUND');
    if(row.events.some(e=>e.eventId===eventId))return this.write(row,expectedRevision,eventId,'APPROVAL_OBSERVED',()=>{},receipt);
    if(row.stage!=='ready')return this.result(row,false,'APPROVAL_STAGE_INVALID');
    if(!await this.verified('OWNER_APPROVAL',row,receipt))return this.result(row,false,'OWNER_APPROVAL_PROOF_UNAVAILABLE');
    return this.write(row,expectedRevision,eventId,'APPROVAL_OBSERVED',draft=>{draft.stage='approved';draft.events.push({eventId:`proof:${eventId}`,kind:'OWNER_PROOF_REFERENCE',stage:'approved',manifestDigest:receipt.manifestDigest,receiptId:receipt.id,intentSignature:stable(receipt),timestamp:new Date().toISOString()});},receipt);
  }
  async observePublication(id:string,expectedRevision:number,eventId:string,receipt:ExternalReceipt){
    const row=this.records.get(id);if(!row)throw Error('RELEASE_NOT_FOUND');
    if(row.events.some(e=>e.eventId===eventId))return this.write(row,expectedRevision,eventId,'PUBLICATION_OBSERVED',()=>{},receipt);
    if(row.stage!=='approved')return this.result(row,false,'PUBLICATION_STAGE_INVALID');
    if(!await this.verified('PUBLICATION_OBSERVED',row,receipt))return this.result(row,false,'DEPLOYMENT_PROVIDER_PROOF_UNAVAILABLE');
    return this.write(row,expectedRevision,eventId,'PUBLICATION_OBSERVED',draft=>{draft.stage='published';draft.publicationReceiptId=receipt.id;},receipt);
  }
  async observeSupersession(id:string,expectedRevision:number,eventId:string,receipt:ExternalReceipt,successorId:string){
    const row=this.records.get(id),successor=this.records.get(successorId);if(!row)throw Error('RELEASE_NOT_FOUND');
    if(row.events.some(e=>e.eventId===eventId))return this.write(row,expectedRevision,eventId,'SUPERSESSION_OBSERVED',()=>{},{receipt,successorId});
    if(row.stage!=='published'||!successor||successor.stage!=='published'||successor.source.parentReleaseId!==id)return this.result(row,false,'SUPERSESSION_CHAIN_INVALID');
    if(!await this.verified('SUPERSESSION_OBSERVED',row,receipt))return this.result(row,false,'SUPERSESSION_PROOF_UNAVAILABLE');
    return this.write(row,expectedRevision,eventId,'SUPERSESSION_OBSERVED',draft=>{draft.stage='superseded';draft.supersededBy=successorId;},{receipt,successorId});
  }
  archive(id:string,expectedRevision:number,eventId:string){const row=this.records.get(id);if(!row)throw Error('RELEASE_NOT_FOUND');if(row.events.some(e=>e.eventId===eventId))return this.write(row,expectedRevision,eventId,'ARCHIVED',()=>{});if(!['superseded','failed'].includes(row.stage))return this.result(row,false,'ARCHIVE_STAGE_INVALID');return this.write(row,expectedRevision,eventId,'ARCHIVED',draft=>{draft.stage='archived';});}
  markFailure(id:string,expectedRevision:number,eventId:string){const row=this.records.get(id);if(!row)throw Error('RELEASE_NOT_FOUND');if(row.events.some(e=>e.eventId===eventId))return this.write(row,expectedRevision,eventId,'FAILED',()=>{});if(!['candidate','ready','approved'].includes(row.stage))return this.result(row,false,'IMMUTABLE_HISTORICAL_RELEASE');return this.write(row,expectedRevision,eventId,'FAILED',draft=>{draft.stage='failed';});}
}
