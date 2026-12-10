import {OperationalOwnerStore} from '../persistence/operational-owner-store.mjs';
import {ProcessingSafetyValidationConsumer} from './processing-safety-validation-consumer.mjs';
import {withFileLock,atomicFile} from '../durable-file-operations.mjs';
import {mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

const canonical=value=>JSON.stringify(canonicalize(value));
function canonicalize(value){if(Array.isArray(value))return value.map(canonicalize);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalize(value[key])]));return value}
const sha256=value=>createHash('sha256').update(value).digest('hex');
const iso=ms=>new Date(ms).toISOString();
const terminal=new Set(['COMPLETED','FAILED','CANCELLED']);
const stateSchema='CEP_PROCESSING_STATE_V2';
// The only authorized task is JSON hashing. Input must be exact, bounded JSON,
// not an object whose unsupported members silently disappear during hashing.
function validJson(value){
  const seen=new WeakSet();
  const walk=(v,depth)=>{
    if(depth>64)return false;
    if(v===null||typeof v==='string'||typeof v==='boolean')return true;
    if(typeof v==='number')return Number.isFinite(v);
    if(typeof v!=='object'||seen.has(v))return false;
    if(!Array.isArray(v)&&![Object.prototype,null].includes(Object.getPrototypeOf(v)))return false;
    seen.add(v);
    const valid=Array.isArray(v)?Array.from({length:v.length},(_,i)=>i in v&&walk(v[i],depth+1)).every(Boolean):
      Object.keys(v).every(key=>walk(v[key],depth+1));
    seen.delete(v);return valid;
  };
  try {const encoded=JSON.stringify(value);return walk(value,0)&&typeof encoded==='string'&&Buffer.byteLength(encoded)<=1048576;}
  catch{return false;}
}
function sourceIntegrity(job,attempts){
  if(!job||!validJson(job.input)||job.taskKind!=='SHA256_JSON'||job.inputDigest!==sha256(canonical(job.input))||
    !Array.isArray(job.attemptIds)||!job.attemptIds.length||new Set(job.attemptIds).size!==job.attemptIds.length||
    job.currentAttemptId!==job.attemptIds.at(-1))return false;
  return job.attemptIds.every((id,i)=>attempts[id]?.jobId===job.jobId&&attempts[id]?.attemptId===id&&attempts[id]?.number===i+1&&attempts[id]?.correlationId===job.correlationId);
}


export class ProcessingCapability{
  constructor({statePath,clock=()=>Date.now(),provider=null,validationConsumers=['processing-safety-validator'],validationConsumer=null,auditProvider=null,persistenceProvider=null}={}){
    if(!statePath)throw Error('PROCESSING_STATE_PATH_REQUIRED');
    this.owner='ProcessingCapability';this.version='1.1.0';this.statePath=resolve(statePath);this.clock=clock;this.provider=provider||this.#defaultProvider();this.validationConsumers=new Set(validationConsumers);this.validationConsumer=validationConsumer||new ProcessingSafetyValidationConsumer();this.auditProvider=auditProvider;this.operationalStore=persistenceProvider?new OperationalOwnerStore(persistenceProvider):null;
    mkdirSync(dirname(this.statePath),{recursive:true});this.state=this.#load();if(this.operationalStore&&!this.storageError)this.operationalStore.initialize('processing',this.state,this.state.generation||0);for(const name of ['admitUserIntent','createJob','heartbeat','reconcileExpiredLeases','retry','requestCancel','requestValidationHandoff','acknowledgeValidation','flushAuditOutbox']){const original=this[name].bind(this);this[name]=(...args)=>{if(this.stateLocked)return original(...args);try{return withFileLock(this.statePath,()=>{this.stateLocked=true;try{this.state=this.#load();if(this.storageError)return {ok:false,code:this.storageError,storageState:'READ_ONLY_RECOVERY_REQUIRED'};return original(...args)}finally{this.stateLocked=false}})}catch(error){return {ok:false,code:error.code||error.message}}};}this.reconcileExpiredLeases();
  }
  #empty(){return {schema:stateSchema,jobs:{},userIntents:{},currentUserIntentId:null,attempts:{},retryRequests:{},cancellationRequests:{},validationHandoffs:{},workers:{},events:[],generation:0,auditOutbox:{}}}
  #load(){
    this.storageError=null;try{
      const stored=this.operationalStore?.read('processing');const parsed=stored?stored.payload:JSON.parse(readFileSync(this.statePath,'utf8'));
      if(parsed?.schema===stateSchema){if(!['jobs','attempts','workers','cancellationRequests','validationHandoffs'].every(k=>parsed[k]&&typeof parsed[k]==='object'&&!Array.isArray(parsed[k]))||!Array.isArray(parsed.events)||Object.entries(parsed.jobs).some(([id,j])=>id!==j?.jobId||!sourceIntegrity(j,parsed.attempts))||Object.entries(parsed.attempts).some(([id,a])=>id!==a?.attemptId||!parsed.jobs[a.jobId]?.attemptIds.includes(id))){this.storageError='CORRUPT_STATE';return this.#empty();}const intents=parsed.userIntents??{};
        if(typeof intents!=='object'||Array.isArray(intents)||parsed.currentUserIntentId!=null&&!intents[parsed.currentUserIntentId]||Object.entries(intents).some(([id,intent])=>!intent||intent.userIntentId!==id||typeof intent.requestId!=='string'||!intent.requestId||intent.taskKind!=='SHA256_JSON'||!['ADMITTED','COMMITTED'].includes(intent.status)||intent.input===undefined||intent.digest!==sha256(canonical({input:intent.input,taskKind:intent.taskKind}))||intent.status==='COMMITTED'&&(!parsed.jobs[intent.jobId]||parsed.jobs[intent.jobId].requestId!==intent.requestId||canonical({input:parsed.jobs[intent.jobId].input,taskKind:parsed.jobs[intent.jobId].taskKind})!==canonical({input:intent.input,taskKind:intent.taskKind})))){this.storageError='CORRUPT_STATE';return this.#empty();}
        return {...this.#empty(),...parsed,userIntents:intents,retryRequests:parsed.retryRequests||{}};}
      if(parsed?.schema==='CEP_PROCESSING_STATE_V1')return {...this.#empty(),...parsed,schema:stateSchema,retryRequests:{},jobs:Object.fromEntries(Object.entries(parsed.jobs||{}).map(([id,job])=>[id,{...job,correlationId:job.correlationId??null}]))};
      this.storageError='UNSUPPORTED_SCHEMA';return this.#empty();
    }catch(error){if(error.code!=='ENOENT')this.storageError='CORRUPT_STATE';return this.#empty()}
  }
  #save(){const commit=()=>{if(this.storageError)throw Object.assign(Error(this.storageError),{code:this.storageError});const disk=this.#load();if(this.storageError)throw Object.assign(Error(this.storageError),{code:this.storageError});if((disk.generation||0)!==(this.state.generation||0))throw Object.assign(Error('STATE_GENERATION_CONFLICT'),{code:'STATE_GENERATION_CONFLICT'});const expectedRevision=this.state.generation||0;this.state.generation=expectedRevision+1;if(this.operationalStore)this.operationalStore.write('processing',this.state,{expectedRevision,revision:this.state.generation});else atomicFile(this.statePath,JSON.stringify(this.state,null,2));};return this.stateLocked?commit():withFileLock(this.statePath,commit)}
  #event(type,data){const event={eventId:`evt-${randomUUID()}`,type,at:iso(this.clock()),...data};this.state.events.push(event);if(this.state.events.length>500)this.state.events.splice(0,this.state.events.length-500);return event}
  #queueAudit({actor=this.owner,action,target,outcome,correlationId=null,details=null}={}){const eventId='processing-audit-'+sha256(canonical({causal:this.state.events.at(-1)?.eventId,action,target,outcome,correlationId,details}));this.state.auditOutbox||={};this.state.auditOutbox[eventId]||={eventId,actor,action,target,outcome,correlationId,details,status:'PENDING',occurredAt:iso(this.clock())};return null}
  flushAuditOutbox(){const receipts=[];for(const item of Object.values(this.state.auditOutbox||{})){if(item.status==='DELIVERED')continue;try{if(!this.auditProvider)throw Error('AUDIT_PROVIDER_UNAVAILABLE');const {status,lastError,...intent}=item,result=this.auditProvider.append(intent);if(!result?.ok)throw Error(result?.code||'AUDIT_DELIVERY_FAILED');item.status='DELIVERED';item.eventHash=result.event.hash;item.lastError=null;}catch(error){item.status='PENDING';item.lastError=error.code||error.message;}receipts.push({eventId:item.eventId,status:item.status,lastError:item.lastError});}if(receipts.length)this.#save();return {ok:true,receipts}}
  #defaultProvider(){return {id:'LocalDigestProcessingProvider',version:'1.0.0',run:async({taskKind,input})=>{if(taskKind!=='SHA256_JSON')throw Object.assign(Error('TASK_KIND_NOT_SUPPORTED'),{code:'TASK_KIND_NOT_SUPPORTED'});const canonicalInput=canonical(input);return {providerRunId:`run-${randomUUID()}`,taskKind,output:{sha256:sha256(canonicalInput),bytes:Buffer.byteLength(canonicalInput)},evidence:{actualProviderExecution:true,providerId:'LocalDigestProcessingProvider'}}}}}
  descriptor(){return {owner:this.owner,version:this.version,availability:'AVAILABLE',providerId:this.provider.id,providerVersion:this.provider.version,executionKinds:['SHA256_JSON'],genericProcessExecution:false,shellExecution:false,durableCorrelationId:true,durableRetryIdempotency:true,storage:this.operationalStore?'SQLITE_OPERATIONAL_OWNER':'DURABLE_JSON_COMPATIBILITY'};}
  admitUserIntent({userIntentId,input,taskKind='SHA256_JSON'}={}){
    if(typeof userIntentId!=='string'||!userIntentId.trim()||userIntentId.length>300||input===undefined)return {ok:false,code:'PROCESSING_USER_INTENT_REQUIRED'};
    if(taskKind!=='SHA256_JSON')return {ok:false,code:'TASK_KIND_NOT_SUPPORTED'};
    if(!validJson(input))return {ok:false,code:'INVALID_JSON_INPUT'};
    const digest=sha256(canonical({input,taskKind})),old=this.state.userIntents[userIntentId];
    if(old){if(old.digest!==digest)return {ok:false,code:'PROCESSING_USER_INTENT_PAYLOAD_CONFLICT'};return {ok:true,persisted:true,intent:structuredClone(old),replayed:true};}
    const intent={userIntentId,requestId:'request-'+randomUUID(),digest,input:structuredClone(input),taskKind,status:'ADMITTED',jobId:null,admittedAt:iso(this.clock())};
    this.state.userIntents[userIntentId]=intent;this.state.currentUserIntentId=userIntentId;this.#save();
    return {ok:true,persisted:true,intent:structuredClone(intent),replayed:false};
  }
  readUserIntent(userIntentId=null){
    if(!this.stateLocked){this.state=this.#load();if(this.storageError)return {ok:false,code:this.storageError};}
    const id=userIntentId||this.state.currentUserIntentId,intent=id?this.state.userIntents[id]:null;
    if(!intent)return {ok:true,found:false,intent:null,job:null};
    if(intent.digest!==sha256(canonical({input:intent.input,taskKind:intent.taskKind})))return {ok:false,code:'PROCESSING_USER_INTENT_DIGEST_INVALID'};
    const job=intent.jobId?this.readJob(intent.jobId):null;
    if(intent.status==='COMMITTED'&&(!job||job.requestId!==intent.requestId||canonical({input:job.input,taskKind:job.taskKind})!==canonical({input:intent.input,taskKind:intent.taskKind})))return {ok:false,code:'PROCESSING_USER_INTENT_READBACK_MISMATCH'};
    return {ok:true,found:true,persisted:true,intent:structuredClone(intent),job,readback:!!job};
  }
  createJob({requestId,correlationId,input,taskKind='SHA256_JSON',userIntentId=null}={}){
    const rid=typeof requestId==='string'?requestId:'';if(!rid.trim()||rid.length>300)return {ok:false,code:'REQUEST_ID_REQUIRED'};
    if(!validJson(input))return {ok:false,code:'INVALID_JSON_INPUT'};
    if(Object.values(this.state.userIntents).some(intent=>intent.requestId===rid&&intent.userIntentId!==userIntentId))return {ok:false,code:'PROCESSING_REQUEST_INTENT_BINDING_REQUIRED'};
    const userIntent=userIntentId?this.state.userIntents[userIntentId]:null;
    if(userIntentId&&(!userIntent||userIntent.requestId!==rid||userIntent.digest!==sha256(canonical({input,taskKind}))))return {ok:false,code:'PROCESSING_USER_INTENT_PAYLOAD_CONFLICT'};
    if(input===undefined)return {ok:false,code:'INPUT_REQUIRED'};const intentDigest=sha256(canonical({taskKind,input,correlationId:correlationId||null}));const duplicate=Object.values(this.state.jobs).find(job=>job.requestId===rid);if(duplicate){const prior=duplicate.intentDigest||sha256(canonical({taskKind:duplicate.taskKind,input:duplicate.input,correlationId:correlationId?duplicate.correlationId:null}));return prior===intentDigest?{ok:true,duplicateReplay:true,job:this.readJob(duplicate.jobId)}:{ok:false,code:'PROCESSING_REQUEST_ID_CONFLICT'};}
    if(taskKind!=='SHA256_JSON')return {ok:false,code:'TASK_KIND_NOT_SUPPORTED'};
    const jobId=`job-${randomUUID()}`,attemptId=`attempt-${randomUUID()}`,createdAt=iso(this.clock()),inputDigest=sha256(canonical(input)),cid=correlationId==null?`corr-${randomUUID()}`:correlationId;
    if(typeof cid!=='string'||!cid.trim()||cid.length>300)return {ok:false,code:'CORRELATION_ID_REQUIRED'};
    if(Object.values(this.state.jobs).some(job=>job.correlationId===cid))return {ok:false,code:'CORRELATION_ID_CONFLICT'};
    if(new Set([rid,jobId,attemptId,inputDigest]).has(cid))return {ok:false,code:'CORRELATION_ID_COLLISION'};
    this.state.jobs[jobId]={jobId,requestId:rid,intentDigest,correlationId:cid,inputDigest,taskKind,input,state:'PENDING',lifecycleVersion:1,createdAt,updatedAt:createdAt,currentAttemptId:attemptId,attemptIds:[attemptId],cancelRequestId:null,validationHandoffId:null};
    this.state.attempts[attemptId]={attemptId,jobId,correlationId:cid,number:1,state:'QUEUED',createdAt,updatedAt:createdAt,workerId:null,leaseId:null,leaseExpiresAt:null,providerEvidence:null,error:null,retryOfAttemptId:null,retryIdempotencyKey:null};
    if(userIntent){userIntent.status='COMMITTED';userIntent.jobId=jobId;userIntent.committedAt=createdAt;}
    const event=this.#event('JOB_CREATED',{jobId,attemptId,requestId:rid,correlationId:cid,inputDigest});const auditEvent=this.#queueAudit({action:'processing.job.created',target:jobId,outcome:'QUEUED',correlationId:cid,details:{requestId:rid,attemptId}});this.#save();try{this.flushAuditOutbox()}catch{}
    return {ok:true,job:this.readJob(jobId),causalEvent:event,auditEvent};
  }
  readJob(jobId){if(!this.stateLocked){this.state=this.#load();if(this.storageError)throw Object.assign(Error(this.storageError),{code:this.storageError});}const job=this.state.jobs[String(jobId||'')];if(!job)return null;if(job.cancelRequestId&&this.state.cancellationRequests[job.cancelRequestId]?.jobId!==job.jobId)throw Object.assign(Error('CANCELLATION_RECEIPT_OWNER_MISMATCH'),{code:'CANCELLATION_RECEIPT_OWNER_MISMATCH'});return structuredClone({...job,attempts:job.attemptIds.map(id=>this.state.attempts[id]),retryRequests:Object.values(this.state.retryRequests).filter(item=>item.jobId===job.jobId),cancellation:job.cancelRequestId?this.state.cancellationRequests[job.cancelRequestId]:null,validationHandoff:job.validationHandoffId?(()=>{const handoff=structuredClone(this.state.validationHandoffs[job.validationHandoffId]);if(handoff?.consumerReceipt?.consumerExecution?.realExecution!==true&&handoff?.state==='ACKNOWLEDGED'){handoff.state='ACK_UNVERIFIED_LEGACY';handoff.consumerReceipt.actualConsumerAck=false;}return handoff})():null})}
  listJobs(){if(!this.stateLocked){this.state=this.#load();if(this.storageError)throw Object.assign(Error(this.storageError),{code:this.storageError});}return Object.keys(this.state.jobs).map(id=>this.readJob(id)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt))}
  catalogSnapshot(){const jobs=this.listJobs();return {ok:true,fullCatalog:true,catalogRevision:this.state.generation||0,jobs};}
  heartbeat(workerId='local-processing-worker'){const at=iso(this.clock());this.state.workers[workerId]={workerId,lastHeartbeatAt:at,providerId:this.provider.id};this.#event('WORKER_HEARTBEAT',{workerId});this.#save();return this.state.workers[workerId]}
  reconcileExpiredLeases(){const now=this.clock();let changed=false;for(const attempt of Object.values(this.state.attempts)){if(['LEASED','RUNNING'].includes(attempt.state)&&attempt.leaseExpiresAt&&Date.parse(attempt.leaseExpiresAt)<=now){attempt.state='TIMED_OUT';attempt.updatedAt=iso(now);attempt.error='LEASE_EXPIRED';const job=this.state.jobs[attempt.jobId];if(job&&!terminal.has(job.state)){job.state='TIMED_OUT';job.lifecycleVersion+=1;job.updatedAt=iso(now)}this.#event('ATTEMPT_LEASE_EXPIRED',{attemptId:attempt.attemptId,jobId:attempt.jobId,correlationId:job?.correlationId??null});changed=true}}if(changed)this.#save();return changed}
  #serial(work){return withFileLock(this.statePath,()=>{this.stateLocked=true;try{this.state=this.#load();if(this.storageError)return {ok:false,code:this.storageError};return work();}finally{this.stateLocked=false}})}
  async runOnce({workerId='local-processing-worker',leaseMs=5000}={}){
    const claim=this.#serial(()=>{
    this.reconcileExpiredLeases();this.heartbeat(workerId);
    const cancelJob=Object.values(this.state.jobs).find(job=>job.state==='CANCEL_REQUESTED'&&job.cancelRequestId&&this.state.cancellationRequests[job.cancelRequestId]?.state==='REQUESTED'&&this.state.attempts[job.currentAttemptId]?.state==='QUEUED');
    if(cancelJob){const req=this.state.cancellationRequests[cancelJob.cancelRequestId],at=iso(this.clock());req.state='ACKNOWLEDGED';req.acknowledgedAt=at;req.providerEvidence={providerId:null,ackId:`local-queue-cancel-${randomUUID()}`,ackSource:'LOCAL_QUEUE',actualProviderAck:false,providerDispatchObserved:false,correlationId:cancelJob.correlationId};cancelJob.state='CANCELLED';cancelJob.lifecycleVersion+=1;cancelJob.updatedAt=at;const attempt=this.state.attempts[cancelJob.currentAttemptId];if(attempt&&['QUEUED','LEASED','RUNNING'].includes(attempt.state)){attempt.state='CANCELLED';attempt.error='CANCELLED_BEFORE_PROVIDER_DISPATCH';attempt.updatedAt=at}const event=this.#event('LOCAL_QUEUE_CANCEL_ACKNOWLEDGED',{jobId:cancelJob.jobId,cancellationRequestId:req.requestId,correlationId:cancelJob.correlationId});const auditEvent=this.#queueAudit({action:'processing.cancel.local-queue-acknowledged',target:cancelJob.jobId,outcome:'CANCELLED',correlationId:cancelJob.correlationId,details:{cancellationRequestId:req.requestId,ackSource:'LOCAL_QUEUE',actualProviderAck:false}});this.#save();try{this.flushAuditOutbox()}catch{}return {early:{ok:true,kind:'CANCEL_ACK',job:this.readJob(cancelJob.jobId),causalEvent:event,auditEvent}}}
    const attempt=Object.values(this.state.attempts).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).find(item=>item.state==='QUEUED');if(!attempt)return {early:{ok:true,kind:'IDLE',queueDepth:0}};
    const job=this.state.jobs[attempt.jobId],now=this.clock(),leaseId=`lease-${randomUUID()}`;attempt.state='LEASED';attempt.workerId=workerId;attempt.leaseId=leaseId;attempt.leaseExpiresAt=iso(now+Math.max(250,Number(leaseMs)||5000));attempt.updatedAt=iso(now);job.state='RUNNING';job.lifecycleVersion+=1;job.updatedAt=iso(now);this.#event('ATTEMPT_LEASED',{jobId:job.jobId,attemptId:attempt.attemptId,leaseId,workerId,correlationId:job.correlationId});this.#save();
    attempt.state='RUNNING';attempt.updatedAt=iso(this.clock());this.#event('ATTEMPT_RUNNING',{jobId:job.jobId,attemptId:attempt.attemptId,leaseId,correlationId:job.correlationId});this.#save();
    const captured={jobId:job.jobId,attemptId:attempt.attemptId,leaseId};
    return {job,attempt,leaseId,captured};
    });if(claim.early)return claim.early;if(claim.ok===false)return claim;const {job,attempt,leaseId,captured}=claim;
    try{
      const result=await this.provider.run({jobId:job.jobId,attemptId:attempt.attemptId,correlationId:job.correlationId,taskKind:job.taskKind,input:job.input,inputDigest:job.inputDigest,leaseId,workerId});
      return this.#serial(()=>{
      this.state=this.#load();const currentJob=this.state.jobs[captured.jobId],currentAttempt=this.state.attempts[captured.attemptId];if(this.storageError||!currentJob||!currentAttempt||currentJob.currentAttemptId!==captured.attemptId||currentAttempt.leaseId!==captured.leaseId||!['RUNNING','LEASED'].includes(currentAttempt.state)||Date.parse(currentAttempt.leaseExpiresAt)<=this.clock()||!['RUNNING','CANCEL_REQUESTED'].includes(currentJob.state)){return {ok:false,code:'STALE_ATTEMPT_RESULT',kind:'STALE_ATTEMPT_RESULT',job:currentJob?this.readJob(currentJob.jobId):null};}Object.assign(job,currentJob);Object.assign(attempt,currentAttempt);this.state.jobs[job.jobId]=job;this.state.attempts[attempt.attemptId]=attempt;
      if(typeof result?.providerRunId!=='string'||!result.providerRunId.trim()||result?.evidence?.actualProviderExecution!==true)throw Object.assign(Error('PROVIDER_EVIDENCE_REQUIRED'),{code:'PROVIDER_EVIDENCE_REQUIRED'});
      const inputJson=canonical(job.input);
      if(job.inputDigest!==sha256(inputJson)||job.taskKind!=='SHA256_JSON')throw Object.assign(Error('PROCESSING_INPUT_REVISION_MISMATCH'),{code:'PROCESSING_INPUT_REVISION_MISMATCH'});
      if(result.taskKind!=='SHA256_JSON'||result.output?.sha256!==job.inputDigest||result.output?.bytes!==Buffer.byteLength(inputJson)||result.evidence?.providerId!==this.provider.id)throw Object.assign(Error('PROCESSING_PROVIDER_OUTPUT_MISMATCH'),{code:'PROCESSING_PROVIDER_OUTPUT_MISMATCH'});
      const at=iso(this.clock());attempt.state='SUCCEEDED';attempt.updatedAt=at;attempt.providerEvidence={...result,correlationId:job.correlationId,completedAt:at,workerId,leaseId};job.state='COMPLETED';if(job.cancelRequestId){const req=this.state.cancellationRequests[job.cancelRequestId];if(req?.state==='REQUESTED'){req.state='NOT_APPLIED_ALREADY_COMPLETED';req.resolvedAt=at;}}job.lifecycleVersion+=1;job.updatedAt=at;job.outputDigest=sha256(canonical(result.output));const event=this.#event('ATTEMPT_SUCCEEDED',{jobId:job.jobId,attemptId:attempt.attemptId,providerRunId:result.providerRunId,correlationId:job.correlationId});const auditEvent=this.#queueAudit({action:'processing.attempt.succeeded',target:job.jobId,outcome:'SUCCESS',correlationId:job.correlationId,details:{attemptId:attempt.attemptId,providerRunId:result.providerRunId}});this.#save();try{this.flushAuditOutbox()}catch{}return {ok:true,kind:'COMPLETION',job:this.readJob(job.jobId),providerEvidence:attempt.providerEvidence,causalEvent:event,auditEvent};
      });
    }catch(error){
      return this.#serial(()=>{
      this.state=this.#load();const currentJob=this.state.jobs[captured.jobId],currentAttempt=this.state.attempts[captured.attemptId];if(this.storageError||!currentJob||!currentAttempt||currentJob.currentAttemptId!==captured.attemptId||currentAttempt.leaseId!==captured.leaseId||!['RUNNING','LEASED'].includes(currentAttempt.state)||Date.parse(currentAttempt.leaseExpiresAt)<=this.clock()||!['RUNNING','CANCEL_REQUESTED'].includes(currentJob.state)){return {ok:false,code:'STALE_ATTEMPT_RESULT',kind:'STALE_ATTEMPT_RESULT',job:currentJob?this.readJob(currentJob.jobId):null};}Object.assign(job,currentJob);Object.assign(attempt,currentAttempt);this.state.jobs[job.jobId]=job;this.state.attempts[attempt.attemptId]=attempt;
      const at=iso(this.clock());attempt.state='FAILED';attempt.error=String(error?.code||error?.message||error);attempt.updatedAt=at;job.state='FAILED';if(job.cancelRequestId){const req=this.state.cancellationRequests[job.cancelRequestId];if(req?.state==='REQUESTED'){req.state='NOT_APPLIED_ALREADY_FAILED';req.resolvedAt=at;}}job.lifecycleVersion+=1;job.updatedAt=at;const event=this.#event('ATTEMPT_FAILED',{jobId:job.jobId,attemptId:attempt.attemptId,error:attempt.error,correlationId:job.correlationId});const auditEvent=this.#queueAudit({action:'processing.attempt.failed',target:job.jobId,outcome:'FAILURE',correlationId:job.correlationId,details:{attemptId:attempt.attemptId,error:attempt.error}});this.#save();try{this.flushAuditOutbox()}catch{}return {ok:false,code:attempt.error,kind:'FAILURE',job:this.readJob(job.jobId),causalEvent:event,auditEvent};
      });
    }
  }
  retry(jobId,{idempotencyKey}={}){
    this.reconcileExpiredLeases();const job=this.state.jobs[String(jobId||'')];if(!job)return {ok:false,code:'JOB_NOT_FOUND'};
    const key=String(idempotencyKey||'');if(!key)return {ok:false,code:'RETRY_IDEMPOTENCY_KEY_REQUIRED'};
    const requestKey=sha256(`${job.jobId}\n${key}`),priorReceipt=this.state.retryRequests[requestKey];
    if(priorReceipt){return {ok:true,duplicateReplay:true,retryReceipt:structuredClone(priorReceipt),job:this.readJob(job.jobId)}}
    if(!['FAILED','TIMED_OUT'].includes(job.state))return {ok:false,code:'RETRY_NOT_ALLOWED',state:job.state};
    const previous=this.state.attempts[job.currentAttemptId],attemptId=`attempt-${randomUUID()}`,number=Math.max(0,...job.attemptIds.map(id=>Number(this.state.attempts[id]?.number)||0))+1,at=iso(this.clock());
    this.state.attempts[attemptId]={attemptId,jobId:job.jobId,correlationId:job.correlationId,number,state:'QUEUED',createdAt:at,updatedAt:at,workerId:null,leaseId:null,leaseExpiresAt:null,providerEvidence:null,error:null,retryOfAttemptId:previous?.attemptId||null,retryIdempotencyKey:key};
    const retryReceipt={requestKey,idempotencyKey:key,jobId:job.jobId,correlationId:job.correlationId,attemptId,retryOfAttemptId:previous?.attemptId||null,createdAt:at,outcome:'RETRY_QUEUED'};
    this.state.retryRequests[requestKey]=retryReceipt;job.currentAttemptId=attemptId;job.attemptIds.push(attemptId);job.state='PENDING';job.lifecycleVersion+=1;job.updatedAt=at;const event=this.#event('JOB_RETRY_QUEUED',{jobId:job.jobId,attemptId,retryOfAttemptId:previous?.attemptId||null,idempotencyKey:key,correlationId:job.correlationId});const auditEvent=this.#queueAudit({action:'processing.retry.queued',target:job.jobId,outcome:'QUEUED',correlationId:job.correlationId,details:{attemptId,retryOfAttemptId:previous?.attemptId||null,idempotencyKey:key}});this.#save();try{this.flushAuditOutbox()}catch{}return {ok:true,retryReceipt:structuredClone(retryReceipt),job:this.readJob(job.jobId),causalEvent:event,auditEvent};
  }
  requestCancel(jobId,{requestId}={}){
    const job=this.state.jobs[String(jobId||'')];if(!job)return {ok:false,code:'JOB_NOT_FOUND'};
    const id=String(requestId||job.cancelRequestId||`cancel-${randomUUID()}`);
    const existing=this.state.cancellationRequests[id];
    if(existing&&existing.jobId!==job.jobId)return {ok:false,code:'CANCELLATION_REQUEST_ID_CONFLICT',requestId:id,jobId:job.jobId,ownerJobId:existing.jobId};
    if(job.cancelRequestId){const prior=this.state.cancellationRequests[job.cancelRequestId];if(!prior||prior.jobId!==job.jobId)return {ok:false,code:'CANCELLATION_RECEIPT_OWNER_MISMATCH'};if(requestId&&id!==prior.requestId)return {ok:false,code:'CANCELLATION_REQUEST_ID_CONFLICT',requestId:id,ownerRequestId:prior.requestId};return {ok:true,duplicateReplay:true,cancellation:structuredClone(prior),job:this.readJob(job.jobId)}}
    if(terminal.has(job.state))return {ok:false,code:'CANCEL_NOT_ALLOWED',state:job.state};
    if(existing)return {ok:false,code:'CANCELLATION_REQUEST_ID_STATE_CONFLICT',requestId:id};
    const at=iso(this.clock());const receipt={requestId:id,jobId:job.jobId,correlationId:job.correlationId,state:'REQUESTED',requestedAt:at,acknowledgedAt:null,providerEvidence:null};this.state.cancellationRequests[id]=receipt;job.cancelRequestId=id;job.state='CANCEL_REQUESTED';job.lifecycleVersion+=1;job.updatedAt=at;const event=this.#event('CANCEL_REQUESTED',{jobId:job.jobId,cancellationRequestId:id,correlationId:job.correlationId});const auditEvent=this.#queueAudit({action:'processing.cancel.requested',target:job.jobId,outcome:'REQUESTED',correlationId:job.correlationId,details:{cancellationRequestId:id}});this.#save();try{this.flushAuditOutbox()}catch{}return {ok:true,cancellation:structuredClone(receipt),job:this.readJob(job.jobId),causalEvent:event,auditEvent};
  }
  requestValidationHandoff(jobId,{consumerId='processing-safety-validator'}={}){
    const job=this.state.jobs[String(jobId||'')];if(!job)return {ok:false,code:'JOB_NOT_FOUND'};if(job.state!=='COMPLETED')return {ok:false,code:'COMPLETED_JOB_REQUIRED',state:job.state};
    if(job.validationHandoffId)return {ok:true,duplicateReplay:true,handoff:structuredClone(this.state.validationHandoffs[job.validationHandoffId]),job:this.readJob(job.jobId)};
    if(!this.validationConsumers.has(consumerId))return {ok:false,code:'VALIDATION_CONSUMER_NOT_REGISTERED'};
    const handoffId=`handoff-${randomUUID()}`,at=iso(this.clock()),handoff={handoffId,jobId:job.jobId,correlationId:job.correlationId,consumerId,state:'PENDING',requestedAt:at,acknowledgedAt:null,consumerReceipt:null};this.state.validationHandoffs[handoffId]=handoff;job.validationHandoffId=handoffId;job.lifecycleVersion+=1;job.updatedAt=at;const event=this.#event('VALIDATION_HANDOFF_REQUESTED',{jobId:job.jobId,handoffId,consumerId,correlationId:job.correlationId});const auditEvent=this.#queueAudit({action:'processing.validation-handoff.requested',target:job.jobId,outcome:'PENDING',correlationId:job.correlationId,details:{handoffId,consumerId}});this.#save();try{this.flushAuditOutbox()}catch{}return {ok:true,handoff:structuredClone(handoff),job:this.readJob(job.jobId),causalEvent:event,auditEvent};
  }
  acknowledgeValidation({handoffId,consumerId='processing-safety-validator'}={}){
    const handoff=this.state.validationHandoffs[String(handoffId||'')];
    if(!handoff)return {ok:false,code:'HANDOFF_NOT_FOUND'};
    if(!this.validationConsumers.has(consumerId)||handoff.consumerId!==consumerId||this.validationConsumer?.id!==consumerId)
      return {ok:false,code:'VALIDATION_CONSUMER_NOT_REGISTERED'};
    if(handoff.state!=='PENDING'){
      // Pre-fix receipts were derived from caller booleans. Never promote them as real executions.
      if(handoff.consumerReceipt?.consumerExecution?.realExecution!==true)
        return {ok:false,code:'LEGACY_VALIDATION_ACK_UNVERIFIED',handoff:structuredClone(handoff)};
      return {ok:true,duplicateReplay:true,handoff:structuredClone(handoff),consumerReceipt:structuredClone(handoff.consumerReceipt)};
    }
    const job=this.state.jobs[handoff.jobId],attempt=job?this.state.attempts[job.currentAttemptId]:null;
    let executed;
    try{executed=this.validationConsumer.validate({handoff:structuredClone(handoff),job:structuredClone(job),attempt:structuredClone(attempt)});}
    catch(error){return {ok:false,code:'VALIDATION_CONSUMER_EXECUTION_FAILED',reason:String(error?.message||error)};}
    if(executed?.ok!==true||executed.realExecution!==true||executed.consumerId!==consumerId||
       executed.handoffId!==handoff.handoffId||executed.jobId!==handoff.jobId||
       executed.correlationId!==handoff.correlationId||executed.attemptId!==job?.currentAttemptId||
       executed.inputDigest!==job?.inputDigest||executed.outputDigest!==job?.outputDigest||
       typeof executed.valid!=='boolean'||typeof executed.executionId!=='string'||!executed.executionId)
      return {ok:false,code:'VALIDATION_CONSUMER_EXECUTION_UNVERIFIED',consumerCode:executed?.code||null};
    const at=iso(this.clock()),accepted=executed.valid===true;
    const receipt={receiptId:`validation-receipt-${randomUUID()}`,consumerId,correlationId:handoff.correlationId,
      accepted,acknowledgedAt:at,actualConsumerAck:true,consumerExecution:structuredClone(executed)};
    handoff.state=accepted?'ACKNOWLEDGED':'FAILED';handoff.acknowledgedAt=at;handoff.consumerReceipt=receipt;
    const event=this.#event('VALIDATION_HANDOFF_ACK',{jobId:handoff.jobId,handoffId:handoff.handoffId,accepted,correlationId:handoff.correlationId,consumerExecutionId:executed.executionId});
    const auditEvent=this.#queueAudit({action:'processing.validation-handoff.acknowledged',target:handoff.jobId,outcome:accepted?'ACKNOWLEDGED':'FAILURE',correlationId:handoff.correlationId,details:{handoffId:handoff.handoffId,consumerId,consumerExecutionId:executed.executionId}});
    this.#save();try{this.flushAuditOutbox()}catch{}
    return {ok:true,handoff:structuredClone(handoff),consumerReceipt:receipt,job:this.readJob(handoff.jobId),causalEvent:event,auditEvent};
  }
  healthFacts({freshnessMs=5000}={}){this.reconcileExpiredLeases();const now=this.clock(),workers=Object.values(this.state.workers).map(worker=>{const ageMs=Math.max(0,now-Date.parse(worker.lastHeartbeatAt));return {...worker,observedAt:worker.lastHeartbeatAt,freshnessMs,ageMs,state:ageMs<=freshnessMs?'ALIVE':'EXPIRED'}});const queueDepth=Object.values(this.state.attempts).filter(attempt=>attempt.state==='QUEUED').length;return {sourceId:'processing.local-digest-provider',observedAt:iso(now),workers,queue:{queueId:'processing.default',depth:queueDepth,observedAt:iso(now)},provider:{id:this.provider.id,version:this.provider.version}}}
}
