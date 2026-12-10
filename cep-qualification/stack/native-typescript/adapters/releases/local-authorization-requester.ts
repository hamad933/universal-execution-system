import {DomainWorkingStateClient} from '../persistence/domain-state-client.js';
import type {AuthorizationRequester,ReleaseCandidate,ReleaseCandidateRef,ReleaseEvidenceBinding} from './domain-adapter.js';

export const LOCAL_AUTHORIZATION_REQUESTER_ID='LocalAuthorizationRequester';
export const AUTHORIZATION_REQUEST_SCHEMA='cep.releases.authorization-request.v1';
const clone=<T>(value:T):T=>structuredClone(value);
const normalize=(value:any):any=>value&&typeof value==='object'?(Array.isArray(value)?value.map(normalize):Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,normalize(value[key])]))):value;
const canonical=(value:any)=>JSON.stringify(normalize(value));
const exactRef=(candidate:ReleaseCandidate):ReleaseCandidateRef=>({candidateId:candidate.candidateId,commitSHA:candidate.commitSHA,treeSHA:candidate.treeSHA,artifactDigest:candidate.artifactDigest});
const exactRefMatches=(left:ReleaseCandidateRef,right:ReleaseCandidateRef)=>left.candidateId===right.candidateId&&left.commitSHA===right.commitSHA&&left.treeSHA===right.treeSHA&&left.artifactDigest===right.artifactDigest;
const requestBinding=(candidate:ReleaseCandidate)=>{
  if(candidate.state!=='TECHNICALLY_READY'||!candidate.evidenceDigest||!candidate.evidenceBinding)throw Error('TECHNICAL_READINESS_REQUIRED');
  if(candidate.evidenceBinding.digest!==candidate.evidenceDigest||!exactRefMatches(exactRef(candidate),candidate.evidenceBinding.candidateRef))throw Error('EVIDENCE_CANDIDATE_MISMATCH');
  return {candidateId:candidate.candidateId,candidateRef:exactRef(candidate),evidenceBinding:clone(candidate.evidenceBinding) as ReleaseEvidenceBinding};
};
const sha256=async(value:string)=>{
  const subtle=globalThis.crypto?.subtle;if(!subtle)throw Error('AUTHORIZATION_REQUEST_HASH_UNAVAILABLE');
  const bytes=await subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
};
const errorCode=(error:any)=>String(error?.code||error?.receipt?.code||error?.message||'AUTHORIZATION_REQUEST_PERSISTENCE_FAILED');
const validPersistedRecord=(record:any,binding:any)=>record?.schema===AUTHORIZATION_REQUEST_SCHEMA&&record?.state==='REQUESTED'&&typeof record?.requestId==='string'&&record.requestId.length>0&&canonical({candidateId:record.candidateId,candidateRef:record.candidateRef,evidenceBinding:record.evidenceBinding})===canonical(binding)&&record.executesAuthorizationDecision===false&&record.executesRelease===false&&record.executesDeployment===false;

export class LocalAuthorizationRequester implements AuthorizationRequester{
  readonly owner=LOCAL_AUTHORIZATION_REQUESTER_ID;private client:any;private clock:()=>Date;private inFlight=new Map<string,Promise<any>>();
  constructor({client=new DomainWorkingStateClient('releases'),clock=()=>new Date()}:{client?:any;clock?:()=>Date}={}){this.client=client;this.clock=clock;}
  descriptor(){return {owner:this.owner,domain:'releases',persistence:'DomainWorkingStateProvider',stateCeiling:'REQUESTED_ONLY',executesAuthorizationDecision:false,executesRelease:false,executesDeployment:false};}
  private async perform(candidate:ReleaseCandidate,binding:any,key:string){
    const stateId=`authorization-request:${await sha256(key)}`;
    try{
      const current=await this.client.read(stateId);
      // A failed read is unknown authority; never advance to create/save on its payload.
      if(current?.ok!==true)return {ok:false,code:'AUTHORIZATION_REQUEST_READ_FAILED',persisted:false};
      if(current.payload){
        if(!Number.isSafeInteger(current.revision)||current.revision<1||!validPersistedRecord(current.payload,binding))return {ok:false,code:'AUTHORIZATION_REQUEST_IDENTITY_CONFLICT',persisted:false};
        return {ok:true,requestId:current.payload.requestId,state:'REQUESTED' as const,persisted:true,reused:true,storageRevision:current.revision};
      }
      const requestId=`authreq-${globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
      const record={schema:AUTHORIZATION_REQUEST_SCHEMA,requestId,candidateId:binding.candidateId,candidateRef:clone(binding.candidateRef),evidenceBinding:clone(binding.evidenceBinding),requestedAt:this.clock().toISOString(),state:'REQUESTED' as const,executesAuthorizationDecision:false,executesRelease:false,executesDeployment:false};
      const saved=await this.client.save(stateId,record);
      // The transport's saved=true is not durable evidence: re-read exactly this SQLite state.
      const verified=await this.client.read(stateId);
      if(verified?.ok===true&&Number.isSafeInteger(verified.revision)&&verified.revision>=1&&validPersistedRecord(verified.payload,binding)){
        if(verified.payload.requestId!==requestId)return {ok:false,code:'AUTHORIZATION_REQUEST_CONCURRENT_IDENTITY_CONFLICT',persisted:false};
        if(!saved?.ok||saved.persisted!==true||saved.revision!==verified.revision)return {ok:true,requestId,state:'REQUESTED' as const,persisted:true,reused:true,storageRevision:verified.revision};
        if(canonical(verified.payload)!==canonical(record))return {ok:false,code:'AUTHORIZATION_REQUEST_READBACK_MISMATCH',persisted:false};
        return {ok:true,requestId,state:'REQUESTED' as const,persisted:true,reused:false,storageRevision:verified.revision};
      }
      return {ok:false,code:'AUTHORIZATION_REQUEST_READBACK_UNVERIFIED',persisted:false};
    }catch(error){
      try{
        const current=await this.client.read(stateId);
        if(current?.ok===true&&Number.isSafeInteger(current.revision)&&current.revision>=1&&current?.payload&&validPersistedRecord(current.payload,binding))return {ok:true,requestId:current.payload.requestId,state:'REQUESTED' as const,persisted:true,reused:true,storageRevision:current.revision};
      }catch{}
      return {ok:false,code:errorCode(error),persisted:false};
    }
  }
  async request(candidate:ReleaseCandidate){
    let binding:any;try{binding=requestBinding(candidate)}catch(error){return {ok:false,code:errorCode(error),persisted:false} as const;}
    const key=canonical(binding),existing=this.inFlight.get(key);if(existing)return existing;
    const work=this.perform(clone(candidate),binding,key).finally(()=>this.inFlight.delete(key));this.inFlight.set(key,work);return work;
  }
}
export const createLocalAuthorizationRequester=(options:any={})=>new LocalAuthorizationRequester(options);
