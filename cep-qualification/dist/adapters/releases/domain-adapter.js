import {SemanticCommandBus} from '../../foundation/global/commands.js';
import {AnalyticalCompareOwner} from '../../foundation/analytical/compare.js';
import {createReleaseCompareProvider,releaseCandidateRef,RELEASE_COMPARE_PROVIDER_ID} from './release-compare-provider.js';
import {validateReleaseInputs} from './release-lifecycle.js';

export const RELEASES_DOMAIN_OWNER='ReleasesDomainAdapter';
export const RELEASE_COMMAND_LABELS=Object.freeze({'releases.inspect':'Inspect exact candidate','releases.compare':'Compare exact pair','releases.plan':'Plan release','releases.requestAuthorization':'Request Owner authorization'});
export const RELEASES_COMMANDS=Object.freeze(['releases.inspect','releases.compare','releases.plan','releases.requestAuthorization']);








const clone=   (value  )  =>structuredClone(value);
const hex=(value    )=>/^[a-f0-9]{32,128}$/i.test(value||'');
const exactRefMatches=(row                 ,ref                    )=>row.candidateId===ref.candidateId&&row.commitSHA===ref.commitSHA&&row.treeSHA===ref.treeSHA&&row.artifactDigest===ref.artifactDigest;
const normalizeEvidence=(row                 )                            =>{
  if(!row.evidenceDigest)return null;
  if(!hex(row.evidenceDigest))throw Error('RELEASE_EVIDENCE_DIGEST_INVALID');
  const supplied=row.evidenceBinding;
  const binding                       =supplied?clone(supplied):{digest:row.evidenceDigest,candidateRef:{candidateId:row.candidateId,commitSHA:row.commitSHA,treeSHA:row.treeSHA,artifactDigest:row.artifactDigest},method:'INLINE_EXACT_CANDIDATE_RECORD',evidenceRefs:[]};
  if(binding.digest!==row.evidenceDigest||!exactRefMatches(row,binding.candidateRef))throw Error('RELEASE_EVIDENCE_CANDIDATE_BINDING_MISMATCH');
  if(typeof binding.method!=='string'||!binding.method.trim())throw Error('RELEASE_EVIDENCE_METHOD_REQUIRED');
  if(binding.evidenceRefs!==undefined&&!Array.isArray(binding.evidenceRefs))throw Error('RELEASE_EVIDENCE_REFS_INVALID');
  return binding;
};
export class ReleasesDomainAdapter{
           owner=RELEASES_DOMAIN_OWNER;        candidates=new Map                         ();        selectedId            =null;        requester                            ;        history      =[]; lastAction    =null;         compareOwner                            ;        compareProvider    ;
  constructor({candidates=[],requester=null,analyticalCompareOwner=null}                                                                                                                            ={}){
    this.requester=requester;for(const row of candidates)this.put(row);
    this.compareOwner=analyticalCompareOwner;
    if(this.compareOwner&&this.compareOwner.ownerToken!=='AnalyticalCompare')throw Error('CENTRAL_ANALYTICAL_COMPARE_REQUIRED');
    this.compareProvider=createReleaseCompareProvider(ref=>this.resolveExact(ref));
    if(this.compareOwner&&!this.compareOwner.providerIds().includes(this.compareProvider.descriptor().providerId)){
      this.compareOwner.registerProvider(this.compareProvider);
    }
  }
          put(input                 ){const row=clone(input);if(this.candidates.has(row?.candidateId))throw Error('DUPLICATE_RELEASE_CANDIDATE_ID');if(!row?.candidateId||!hex(row.commitSHA)||!hex(row.treeSHA)||!hex(row.artifactDigest))throw Error('RELEASE_CANDIDATE_IDENTITY_INVALID');if(!['ASSEMBLED','TECHNICALLY_READY','NOT_READY'].includes(row.state)||!['NONE','REQUESTED','GRANTED','REVOKED'].includes(row.authorization)||!['NOT_DEPLOYED','IN_PROGRESS','DEPLOYED','FAILED','UNKNOWN'].includes(row.deployment))throw Error('RELEASE_CANDIDATE_STATE_INVALID');row.evidenceBinding=normalizeEvidence(row);this.candidates.set(row.candidateId,row);}
          resolveExact(ref                    ){const row=this.candidates.get(ref.candidateId);return row&&exactRefMatches(row,ref)?clone(row):null;}
  rows(){return [...this.candidates.values()].map(clone);}
  select(id            ){if(id!==null&&!this.candidates.has(id))throw Error('RELEASE_CANDIDATE_UNKNOWN');this.selectedId=id;return this.selected();}
  selected(){return this.selectedId?clone(this.candidates.get(this.selectedId) ):null;}
  exactRef(id       ){const row=this.candidates.get(id);if(!row)throw Error('RELEASE_CANDIDATE_UNKNOWN');return releaseCandidateRef(row);}
  /** Authoritative single-location projection of one ReleaseCandidate: identity, candidate-bound
      evidence and the three separated truths (CEP-VIS-001-FINAL semantic separations are visual too). */
  publicationPreflight(id=this.selectedId){const row=id?this.candidates.get(id):null;if(!row)return {ready:false,blockers:['NO_CANDIDATE'],executesPublication:false};const blockers=validateReleaseInputs({candidateId:row.candidateId,version:'UNSPECIFIED',commitSHA:row.commitSHA,treeSHA:row.treeSHA,parentReleaseId:null},[],[],[],[],[]);return {ready:false,blockers:[...new Set(['SOURCE_SELECTED_RELEASE_MANIFEST_REQUIRED',...blockers])],candidateId:row.candidateId,executesPublication:false};}
  inspect(id=this.selectedId){const row=id?this.candidates.get(id):null;if(!row)return {ok:false,code:'NO_CANDIDATE',requirements:['candidateId','commitSHA','treeSHA','artifactDigest']};return {candidate:clone(row),evidenceBinding:clone(row.evidenceBinding??null),publicationPreflight:this.publicationPreflight(row.candidateId),truth:{ciPassIsAcceptance:false,technicalReadinessIsAuthorization:false,authorizationIsDeployment:false,readinessExecutesDeployment:false,unknownDeploymentRemainsUnknown:row.deployment==='UNKNOWN'},separatedTruths:[{axis:'الجاهزية التقنية',en:'Technical readiness',value:row.state,owner:'candidate-bound evidence',executes:false},{axis:'تخويل المالك',en:'Owner authorization',value:row.authorization,owner:'explicit authority record',executes:false},{axis:'مراقبة النشر',en:'Deployment observation',value:row.deployment,owner:'separate deployment provider',executes:false}],invariants:['PUSH/CI PASS is not acceptance','Authorization is not deployment','Candidate A evidence cannot authorize B','No release/deploy execution is authorised by this design packet'],timeline:this.history.filter(entry=>entry.candidateId===row.candidateId).map(entry=>({type:entry.type,detail:entry.requestId||entry.state||entry.observedAt||'RECORDED'})),lastAction:this.lastAction||null,
      commandAvailability:Object.fromEntries(Object.entries({inspect:['releases.inspect',{id:row.candidateId}],compare:['releases.compare',{leftId:row.candidateId,rightId:this.rows().find(r=>r.candidateId!==row.candidateId)?.candidateId||null}],plan:['releases.plan',{id:row.candidateId}],requestAuthorization:['releases.requestAuthorization',{id:row.candidateId}]}).map(([k,v]    )=>{let r    ='';try{r=this.availability(v[0],v[1])}catch(e){r='ERROR'}return [k,r===true?'AVAILABLE':(typeof r==='string'?r:(r?.reason||r?.code||'UNAVAILABLE'))]})),
      ok:true};}
  compareExactPair({leftId,rightId}                               ){if(!this.compareOwner)return {ok:false,code:'ANALYTICAL_COMPARE_INTEGRATION_REQUIRED',mutated:false};if(!leftId||!rightId)throw Error('RELEASE_COMPARE_PAIR_REQUIRED');if(leftId===rightId)throw Error('RELEASE_COMPARE_DISTINCT_CANDIDATES_REQUIRED');const left=this.candidates.get(leftId),right=this.candidates.get(rightId);if(!left||!right)throw Error('RELEASE_COMPARE_CANDIDATE_UNKNOWN');const pair=this.compareOwner.createPair({left:{providerId:RELEASE_COMPARE_PROVIDER_ID,ref:releaseCandidateRef(left)},right:{providerId:RELEASE_COMPARE_PROVIDER_ID,ref:releaseCandidateRef(right)}}),result=this.compareOwner.comparePair(pair);this.lastAction={commandId:'releases.compare',ok:result.state!=='ERROR',code:result.state==='ERROR'?'COMPARE_ERROR':'EXACT_PAIR_COMPARED',pairId:pair.pairId,differences:(result.differences||[]).length,at:new Date().toISOString()};return {ok:result.state!=='ERROR',mode:'EXACT_PAIR',pairId:pair.pairId,pinned:true,mutable:false,leftRef:clone(pair.left.ref),rightRef:clone(pair.right.ref),state:result.state,differences:clone(result.differences),provenance:clone(result.provenance),receipt:clone(result.receipt),evidenceAttributionAllowed:result.state!=='ERROR'};}
  compare(payload                                                                              ){
    if(payload?.leftId||payload?.rightId)return this.compareExactPair({leftId:String(payload.leftId||''),rightId:String(payload.rightId||'')});
    const row=payload?.id?this.candidates.get(payload.id):this.selectedId?this.candidates.get(this.selectedId):null;if(!row)throw Error('RELEASE_CANDIDATE_REQUIRED');const currentHeadCommitSHA=String(payload?.currentHeadCommitSHA||''),stale=Boolean(currentHeadCommitSHA&&currentHeadCommitSHA!==row.commitSHA);return {ok:true,mode:'HEAD_STALENESS_COMPAT',candidateId:row.candidateId,pinnedCommitSHA:row.commitSHA,currentHeadCommitSHA,stale,evidenceAttributionAllowed:!stale&&row.state==='TECHNICALLY_READY',doesNotReplaceExactPairCompare:true};
  }
  plan(id=this.selectedId){const row=id?this.candidates.get(id):null;if(!row)return {ok:false,code:'NO_CANDIDATE',steps:['assemble exact candidate','bind evidence','request explicit authorization','observe deployment separately']};this.lastAction={commandId:'releases.plan',ok:true,candidateId:row.candidateId,executesDeployment:false,at:new Date().toISOString()};return {ok:true,candidateId:row.candidateId,candidateRef:releaseCandidateRef(row),technicalEvidence:clone(row.evidenceBinding??null),authorization:row.authorization,deployment:row.deployment,steps:['verify exact commit/tree/artifact identity','bind technical evidence to same candidate','request explicit Owner/Parent authorization','observe deployment through separate provider'],executesAuthorization:false,executesDeployment:false};}
  requestAuthorization(id=this.selectedId){
    const row=id?this.candidates.get(id):null;if(!row)throw Error('RELEASE_CANDIDATE_REQUIRED');if(row.state!=='TECHNICALLY_READY'||!row.evidenceDigest||!row.evidenceBinding)return {ok:false,code:'TECHNICAL_READINESS_REQUIRED'};if(!exactRefMatches(row,row.evidenceBinding.candidateRef))return {ok:false,code:'EVIDENCE_CANDIDATE_MISMATCH'};
    const failure=(code       )=>({ok:false,code,authorization:row.authorization,deployment:row.deployment,technicalReadiness:row.state,executesAuthorizationDecision:false,executesRelease:false,executesDeployment:false});
    if(row.authorization==='GRANTED'||row.authorization==='REVOKED')return failure('AUTHORIZATION_IMMUTABLE_EXPLICIT_DECISION');
    if(row.deployment==='DEPLOYED'||row.deployment==='IN_PROGRESS')return failure('RELEASE_DEPLOYMENT_ALREADY_OBSERVED');
    if(!this.requester)return failure('AUTHORIZATION_REQUEST_PROVIDER_UNAVAILABLE');
    const finish=(result    )=>{if(!result||result.ok===false)return failure(result?.code||'AUTHORIZATION_REQUEST_FAILED');if(result.state!=='REQUESTED'||typeof result.requestId!=='string'||!result.requestId)return failure('AUTHORIZATION_REQUEST_INVALID_RESULT');if(result.persisted!==true||!Number.isSafeInteger(result.storageRevision)||result.storageRevision<1)return failure('AUTHORIZATION_REQUEST_DURABILITY_NOT_VERIFIED');row.authorization='REQUESTED';this.lastAction={commandId:'releases.requestAuthorization',ok:true,code:'AUTHORIZATION_REQUESTED',requestId:result.requestId,at:new Date().toISOString()};this.history.push({type:'AUTHORIZATION_REQUESTED',candidateId:row.candidateId,candidateRef:releaseCandidateRef(row),evidenceDigest:row.evidenceDigest,requestId:result.requestId});return {ok:true,code:'AUTHORIZATION_REQUESTED',requestId:result.requestId,authorization:row.authorization,deployment:row.deployment,technicalReadiness:row.state,persisted:true,storageRevision:result.storageRevision,reused:result.reused===true,executesAuthorizationDecision:false,executesRelease:false,executesDeployment:false};};
    const failed=(error    )=>failure(String(error?.code||error?.message||'AUTHORIZATION_REQUEST_FAILED'));
    try{const result=this.requester.request(clone(row));return result&&typeof (result       ).then==='function'?(result                ).then(finish,failed):finish(result);}catch(error){return failed(error);}
  }
  observeDeployment(id       ,observation                                          ){
    const row=this.candidates.get(id);if(!row)throw Error('RELEASE_CANDIDATE_UNKNOWN');
    if(!['NOT_DEPLOYED','IN_PROGRESS','DEPLOYED','FAILED','UNKNOWN'].includes(observation?.state))throw Error('DEPLOYMENT_STATE_INVALID');
    // No authoritative internal CEP deployment observation provider is exposed to this adapter.
    // A caller-supplied state or timestamp cannot produce an observed deployment event.
    return {ok:false,code:'DEPLOYMENT_OBSERVATION_PROVIDER_UNAVAILABLE',persisted:false,candidateRef:releaseCandidateRef(row)};
  }
  availability(id       ,payload    ={}){const row=this.candidates.get(payload.id??this.selectedId??'');if(id==='releases.inspect')return true;if(id==='releases.compare'){if(!this.compareOwner)return {enabled:false,code:'ANALYTICAL_COMPARE_INTEGRATION_REQUIRED',reason:'Releases requires the controller-injected AnalyticalCompareOwner.',availabilityOwner:this.owner};if(!payload.leftId||!payload.rightId)return 'Select two exact ReleaseCandidates';if(payload.leftId===payload.rightId)return 'Select two distinct exact ReleaseCandidates';if(!this.candidates.has(payload.leftId)||!this.candidates.has(payload.rightId))return 'Resolve both exact ReleaseCandidate identities before compare';return true;}if(id==='releases.plan')return row?true:'Select a ReleaseCandidate';if(id==='releases.requestAuthorization'){if(!row)return 'Select a ReleaseCandidate';if(row.state!=='TECHNICALLY_READY'||!row.evidenceDigest||!row.evidenceBinding)return 'Exact candidate technical readiness evidence required';if(row.authorization==='GRANTED'||row.authorization==='REVOKED')return 'An explicit authorization decision cannot be overwritten by a request';if(row.deployment==='DEPLOYED'||row.deployment==='IN_PROGRESS')return 'Deployment is already observed; request must not rewrite it';if(!this.requester)return 'Authorization request provider unavailable';return true;}return 'Unknown Releases command';}
  bindCommands(bus                   ){for(const id of RELEASES_COMMANDS)Reflect.apply(bus.registerCommand,bus,[id,this.owner,RELEASE_COMMAND_LABELS[id]||id,p=>{if(id==='releases.inspect')return this.inspect(p.id??this.selectedId);if(id==='releases.compare')return this.compareExactPair({leftId:p.leftId,rightId:p.rightId});if(id==='releases.plan')return this.plan(p.id??this.selectedId);return this.requestAuthorization(p.id??this.selectedId);},p=>this.availability(id,p)]);return bus;}
  diagnosticProjection(){return {owner:this.owner,selectedId:this.selectedId,candidates:this.rows(),history:clone(this.history),compareOwner:this.compareOwner?.owner||null,compareProviderId:this.compareOwner?RELEASE_COMPARE_PROVIDER_ID:null,truthCeiling:{technicalReadinessIsOwnerAuthorization:false,ownerAuthorizationIsDeployment:false,deploymentExecutionCapability:'NOT_OWNED'},deploymentExecutionCapability:'NOT_OWNED',deploymentProviderMayBeUnavailable:true};}
}
