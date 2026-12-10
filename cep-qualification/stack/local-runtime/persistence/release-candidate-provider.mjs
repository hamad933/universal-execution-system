import {mkdirSync,existsSync,lstatSync,readFileSync,writeFileSync,renameSync,unlinkSync,openSync,fsyncSync,closeSync,readSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {DomainWorkingStateProvider} from './domain-state-provider.mjs';
import {canonicalJson,sha256} from './sqlite-persistence-provider.mjs';
const err=(code,status=422)=>{throw Object.assign(Error(code),{code,status})};
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(x);
const validGit=x=>typeof x==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x);
const validDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
/** Internal CEP ReleaseCandidate storage owner. Stages genuine bytes, not a synthetic UI fixture.
 *  SHA-256 binds local bytes. Provided Git commit/tree IDs are DECLARED, not verified against a
 *  Git object database. An assembled candidate is never official readiness or authorization. */
export class ReleaseCandidateProvider {
 constructor(provider,{stagingRoot}={}){
  if(!provider||typeof stagingRoot!=='string'||!stagingRoot.trim())err('RELEASE_CUSTODY_ROOT_REQUIRED');
  this.working=new DomainWorkingStateProvider(provider);
  this.root=resolve(stagingRoot,'release-candidates');
  mkdirSync(this.root,{recursive:true,mode:0o700});
 }
 identity(candidateId){if(!validId(candidateId))err('RELEASE_CANDIDATE_ID_INVALID');return {domain:'releases',stateId:'candidate:'+candidateId,slotKind:'COMMITTED'};}
 bytesPath(digest){if(!validDigest(digest))err('RELEASE_ARTIFACT_DIGEST_INVALID');return join(this.root,digest+'.bin')}
 readBytes(digest,{materialize=true}={}){const path=this.bytesPath(digest);if(!existsSync(path))return {ok:false,code:'RELEASE_ARTIFACT_BYTES_MISSING'};const state=lstatSync(path);if(!state.isFile()||state.isSymbolicLink())return {ok:false,code:'RELEASE_ARTIFACT_CUSTODY_UNTRUSTED'};if(materialize){const bytes=readFileSync(path);return sha256(bytes)===digest?{ok:true,bytes,digest,size:bytes.length}:{ok:false,code:'RELEASE_ARTIFACT_BYTES_DIGEST_MISMATCH'};}const hash=createHash('sha256'),buffer=Buffer.allocUnsafe(65536),fd=openSync(path,'r');let size=0;try{for(let n;(n=readSync(fd,buffer,0,buffer.length,null))>0;){hash.update(buffer.subarray(0,n));size+=n;}}finally{closeSync(fd);}return hash.digest('hex')===digest?{ok:true,digest,size}:{ok:false,code:'RELEASE_ARTIFACT_BYTES_DIGEST_MISMATCH'};}
 validateInput(input){
  if(!input||!validId(input.candidateId)||!validGit(input.commitSHA)||!validGit(input.treeSHA)||!validDigest(input.artifactDigest))err('RELEASE_CANDIDATE_IDENTITY_INVALID');
  const supplied=String(input.artifactBase64||'');if(!supplied||supplied.length%4!==0||/[^A-Za-z0-9+/=]/.test(supplied))err('RELEASE_ARTIFACT_BASE64_INVALID');
  const bytes=Buffer.from(supplied,'base64');if(!bytes.length||Math.ceil(bytes.length/3)*4!==supplied.length)err('RELEASE_ARTIFACT_BYTES_INVALID');for(let i=0,j=0;i<bytes.length;i+=49152,j+=65536)if(bytes.subarray(i,i+49152).toString('base64')!==supplied.slice(j,j+65536))err('RELEASE_ARTIFACT_BYTES_INVALID');
  if(sha256(bytes)!==input.artifactDigest)err('RELEASE_ARTIFACT_BYTES_DIGEST_MISMATCH',409);
  if(input.authorization!==undefined||input.deployment!==undefined||input.state!==undefined||input.evidenceDigest!==undefined)err('RELEASE_UNAUTHORIZED_STATE_INJECTION');
  return bytes;
 }
 stage(bytes,digest){const path=this.bytesPath(digest),existing=this.readBytes(digest,{materialize:false});if(existing.ok)return {path,size:existing.size,reused:true};if(existing.code!=='RELEASE_ARTIFACT_BYTES_MISSING')err(existing.code,409);
  const temp=join(this.root,'.'+digest+'.'+randomUUID()+'.tmp');let fd;
  try{fd=openSync(temp,'wx',0o600);writeFileSync(fd,bytes);fsyncSync(fd);closeSync(fd);fd=null;
   const collision=this.readBytes(digest,{materialize:false});if(collision.ok){unlinkSync(temp);return {path,size:collision.size,reused:true}}if(collision.code!=='RELEASE_ARTIFACT_BYTES_MISSING')err(collision.code,409);
   renameSync(temp,path);const verified=this.readBytes(digest,{materialize:false});if(!verified.ok)err(verified.code,409);return {path,size:verified.size,reused:false};
  }finally{if(fd!==undefined&&fd!==null)closeSync(fd);if(existsSync(temp))unlinkSync(temp)}
 }
 candidateState(payload){const custody=this.readBytes(payload.artifactDigest,{materialize:false});return {candidateId:payload.candidateId,commitSHA:payload.commitSHA,treeSHA:payload.treeSHA,artifactDigest:payload.artifactDigest,state:custody.ok?'ASSEMBLED':'NOT_READY',evidenceDigest:null,evidenceBinding:null,authorization:'NONE',deployment:'NOT_DEPLOYED',deploymentObservedAt:null,artifactIntegrity:custody.ok?'VERIFIED_BYTES':custody.code,artifactSize:payload.artifactSize,gitIdentityVerified:false,technicalReadinessVerified:false,recordBasis:'CEP_REAL_PROVIDER_LOCAL_STAGING__GIT_IDENTITY_DECLARED_NOT_VERIFIED'};}
 read(candidateId){const t=this.identity(candidateId),current=this.working.read(t);if(current.state==='EMPTY')return {ok:true,state:'EMPTY',candidate:null};const p=current.payload;if(p?.schema!=='cep.releases.candidate.v1'||p.candidateId!==candidateId||p.authorization!=='NONE'||p.deployment!=='NOT_DEPLOYED'||p.state!=='ASSEMBLED'||!validDigest(p.artifactDigest))err('RELEASE_CANDIDATE_STORED_IDENTITY_INVALID',409);return {ok:true,state:'READY',revision:current.revision,digest:current.digest,candidate:this.candidateState(p),persisted:true};}
 list(){const refs=this.working.list({domain:'releases'}).rows.filter(x=>x.state_id.startsWith('candidate:'));const candidates=refs.map(x=>this.read(x.state_id.slice(10)).candidate);return {ok:true,provider:'ReleaseCandidateProvider',storage:'DomainWorkingStateProvider/SQLite',dataOrigin:'REAL_LOCAL_PROVIDER',candidates,artifactBytesVerified:candidates.filter(x=>x.artifactIntegrity==='VERIFIED_BYTES').length,officialApproval:false,executesDeployment:false};}
 create(input){const bytes=this.validateInput(input),t=this.identity(input.candidateId),existing=this.read(input.candidateId);
  if(existing.state!=='EMPTY'){
   if(existing.candidate.commitSHA!==input.commitSHA||existing.candidate.treeSHA!==input.treeSHA||existing.candidate.artifactDigest!==input.artifactDigest)err('RELEASE_CANDIDATE_IMMUTABLE_CONFLICT',409);
   const custody=this.readBytes(input.artifactDigest,{materialize:false});if(!custody.ok)err(custody.code,409);return {...existing,reused:true};
  }
  this.stage(bytes,input.artifactDigest);
  const payload={schema:'cep.releases.candidate.v1',domain:'releases',candidateId:input.candidateId,commitSHA:input.commitSHA,treeSHA:input.treeSHA,artifactDigest:input.artifactDigest,artifactSize:bytes.length,state:'ASSEMBLED',evidenceDigest:null,evidenceBinding:null,authorization:'NONE',deployment:'NOT_DEPLOYED',deploymentObservedAt:null,source:{kind:'USER_SUBMITTED_LOCAL_ARTIFACT',sourceId:input.sourceId||null,bytesSha256:input.artifactDigest,identityScope:'DECLARED_GIT_IDENTITY'},technicalReadinessVerified:false,officialApproval:false,executesDeployment:false};
  const operationId='release-assemble-'+sha256(canonicalJson([t,payload])).slice(0,48),args={...t,expectedRevision:0,payload,operationId};
  const intent=this.working.intent(args);if(intent.operationId!==operationId)err('RELEASE_CANDIDATE_OPERATION_ALIAS_CONFLICT',409);
  const committed=this.working.save(args),readback=this.read(input.candidateId);
  if(committed.persisted!==true||committed.revision!==1||readback.revision!==committed.revision||readback.candidate.artifactIntegrity!=='VERIFIED_BYTES'||readback.digest!==committed.digest)err('RELEASE_CANDIDATE_READBACK_UNVERIFIED',409);
  const settled=this.working.settle({...t,operationId,status:'COMMITTED_CURRENT'});if(settled.persisted!==true)err('RELEASE_CANDIDATE_SETTLE_UNVERIFIED',409);
  return {...readback,reused:false};
 }
}
