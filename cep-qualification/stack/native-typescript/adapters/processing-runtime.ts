import {createBoundedLocalRuntimeTransport} from './runtime/local-runtime-transport.js';
import {CollectionTableMatrixPresentationCore,type CollectionTableMatrixDomainAdapter} from '../foundation/collection/table-matrix.js';
import {defineContextDescriptorProvider} from '../foundation/global/context-descriptor-contract.js';

const LC=(ar,en)=>globalThis.document?.documentElement?.lang==='en'?en:ar;
export const PROCESSING_COMMANDS=Object.freeze(['processing.create','processing.createAnother','processing.inspect','processing.retry','processing.requestCancel','processing.validationHandoff']);
const clone=<T>(value:T):T=>structuredClone(value);
const PROCESSING_JOB_STATES=new Set(['PENDING','RUNNING','RETRY_WAIT','TIMED_OUT','CANCEL_REQUESTED','CANCELLED','COMPLETED','FAILED']);
const PROCESSING_ATTEMPT_STATES=new Set(['QUEUED','LEASED','RUNNING','SUCCEEDED','FAILED','TIMED_OUT','CANCELLED']);
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
const canonicalJson=value=>JSON.stringify((function walk(v){if(Array.isArray(v))return v.map(walk);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>[k,walk(v[k])]));return v;})(value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>key!=='updatedAt')):value));
function validateProcessingJob(job){
 if(!job||typeof job!=='object'||Array.isArray(job)||!nonempty(job.jobId)||!nonempty(job.requestId)||job.jobId===job.requestId||!PROCESSING_JOB_STATES.has(job.state)||!Number.isSafeInteger(job.lifecycleVersion)||job.lifecycleVersion<0)return 'PROCESSING_JOB_INVALID';
 if(!Array.isArray(job.attempts))return 'PROCESSING_ATTEMPT_INVALID';
 const ids=new Set();
 for(const a of job.attempts){if(!a||typeof a!=='object'||Array.isArray(a)||!nonempty(a.attemptId)||ids.has(a.attemptId)||a.jobId!==job.jobId||!PROCESSING_ATTEMPT_STATES.has(a.state)||!Number.isSafeInteger(a.number)||a.number<1||a.providerEvidence!=null&&(typeof a.providerEvidence!=='object'||Array.isArray(a.providerEvidence)))return 'PROCESSING_ATTEMPT_INVALID';ids.add(a.attemptId);}
 if(job.currentAttemptId!=null&&(!nonempty(job.currentAttemptId)||!ids.has(job.currentAttemptId)))return 'PROCESSING_ATTEMPT_INVALID';
 if(job.inputDigest!=null&&(!/^[a-f0-9]{64}$/.test(job.inputDigest)))return 'PROCESSING_INPUT_DIGEST_INVALID';
 if(job.state==='COMPLETED'&&!job.attempts.some(a=>a.attemptId===job.currentAttemptId&&a.state==='SUCCEEDED'&&a.providerEvidence?.evidence?.actualProviderExecution===true&&nonempty(a.providerEvidence?.providerRunId)))return 'PROCESSING_COMPLETION_EVIDENCE_REQUIRED';
 if(job.attempts.length&&job.currentAttemptId==null)return 'PROCESSING_ATTEMPT_INVALID';
 return null;
}

const terminalStates=new Set(['COMPLETED','FAILED','TIMED_OUT','CANCELLED']);
const safeProviderProof=job=>{
  const attempts=Array.isArray(job?.attempts)?job.attempts:[];
  const successful=job?.state==='COMPLETED'?attempts.find(attempt=>attempt.attemptId===job.currentAttemptId&&attempt.state==='SUCCEEDED'&&attempt?.providerEvidence?.evidence?.actualProviderExecution===true&&attempt?.providerEvidence?.providerRunId):null;
  return successful?{proven:true,providerRunId:successful.providerEvidence.providerRunId,attemptId:successful.attemptId}:{proven:false,providerRunId:null,attemptId:null};
};
const safeCancelTruth=job=>({requested:job?.state==='CANCEL_REQUESTED'||Boolean(job?.cancellation),acknowledged:job?.cancellation?.state==='ACKNOWLEDGED'&&job?.cancellation?.providerEvidence?.actualProviderAck===true,providerAcknowledged:job?.cancellation?.state==='ACKNOWLEDGED'&&job?.cancellation?.providerEvidence?.actualProviderAck===true,ackSource:job?.cancellation?.providerEvidence?.ackSource||null,ackKind:job?.state==='CANCELLED'?'CANCELLED':job?.cancellation?.providerEvidence?.actualProviderAck===true?'PROVIDER_ACK':job?.cancellation?.state==='ACKNOWLEDGED'?'LOCAL_QUEUE_ACK':job?.cancellation?'REQUESTED':'NONE',cancelled:job?.state==='CANCELLED'&&job?.cancellation?.state==='ACKNOWLEDGED'});
const safeValidationTruth=job=>({state:job?.validationHandoff?.state||'NONE',acknowledged:job?.validationHandoff?.state==='ACKNOWLEDGED'&&job?.validationHandoff?.consumerReceipt?.actualConsumerAck===true&&job?.validationHandoff?.consumerReceipt?.consumerExecution?.realExecution===true,receiptId:job?.validationHandoff?.consumerReceipt?.receiptId||null});

type ProcessingJson=null|string|number|boolean|ProcessingJson[]|{[key:string]:ProcessingJson};
interface ProcessingAttempt {attemptId:string;jobId:string;number:number;state:string;workerId?:string;leaseId?:string;leaseExpiresAt?:string;error?:string;providerEvidence?:{providerRunId?:string;output?:ProcessingJson;evidence?:{actualProviderExecution?:boolean;providerId?:string};};}
interface ProcessingCancellation {requestId?:string;state:string;providerEvidence?:{actualProviderAck?:boolean;ackSource?:string};}
interface ProcessingHandoff {state:string;consumerReceipt?:{actualConsumerAck?:boolean;receiptId?:string;consumerExecution?:{realExecution?:boolean}};}
interface ProcessingJob {jobId:string;requestId:string;state:string;lifecycleVersion:number;currentAttemptId:string;attempts:ProcessingAttempt[];input?:ProcessingJson;taskKind?:string;inputDigest?:string;outputDigest?:string;updatedAt?:string;createdAt?:string;cancellation?:ProcessingCancellation;validationHandoff?:ProcessingHandoff;}
interface ProcessingUserIntent {userIntentId:string;input:ProcessingJson;taskKind:string;status:string;requestId?:string;digest?:string;jobId?:string;}
interface ProcessingReply {ok:boolean;code?:string;reason?:string;job?:ProcessingJob;jobs?:ProcessingJob[];intent?:ProcessingUserIntent;found?:boolean;persisted?:boolean;readback?:boolean;currentStateMatches?:boolean;requestId?:string;userIntentId?:string;providerResponse?:ProcessingReply;reconciled?:boolean;applied?:boolean;staleResponse?:boolean;fullCatalog?:boolean;catalogRevision?:number;state?:string;handoff?:ProcessingHandoff;cancellation?:ProcessingCancellation;}
interface ProcessingActionLog {seq:number;scope:string;at:string;code:string;jobId:string;detail?:string;jobState?:string;reason?:string;newAttemptId?:string;handoffState?:string;cancellationState?:string;state?:string;attempts?:number;consumerId?:string;}
interface ProcessingTransport {request:(method:string,path:string,body?:unknown)=>Promise<ProcessingReply>;descriptor:()=>{id:string;host?:string;port?:number;loopbackOnly?:boolean;semanticOwnership?:boolean};}
export class ProcessingRuntimeAdapter{
 owner:string;transport:ProcessingTransport;private cancelIntentIds=new Map<string,string>();nextActionSeq:number;refreshGeneration:number;jobsMutationEpoch:number;selectionEpoch:number;catalogRevision:number;hasFullCatalog:boolean;acceptedFullDigest:string;activeCreateIntent:ProcessingUserIntent;createInFlight:{key:string;promise:Promise<ProcessingReply>};state:{jobs:ProcessingJob[];selectedJobId:string;lastReceipt:ProcessingReply;lastError:ProcessingReply;refreshPhase:string;providerState:string;actionLog:ProcessingActionLog[]};tableAdapter:CollectionTableMatrixDomainAdapter<ProcessingJob>;collection:CollectionTableMatrixPresentationCore<ProcessingJob>;contextProvider:ReturnType<typeof defineContextDescriptorProvider>;

  constructor({transport=createBoundedLocalRuntimeTransport()}:{transport?:ProcessingTransport}={}){
    this.owner='W05ProcessingDomainAdapter';
    this.transport=transport;this.activeCreateIntent=null;this.nextActionSeq=0;this.refreshGeneration=0;this.jobsMutationEpoch=0;this.selectionEpoch=0;this.catalogRevision=0;this.hasFullCatalog=false;this.acceptedFullDigest=null;
    this.state={jobs:[],selectedJobId:null,lastReceipt:null,lastError:null,refreshPhase:'IDLE',providerState:'UNAVAILABLE',actionLog:[]};
    this.tableAdapter={
      adapterId:'processing.jobs',rows:()=>this.rows(),rowId:row=>row.jobId,rowLabel:row=>row.jobId,
      searchableText:row=>`${row.jobId} ${row.requestId} ${row.state} ${(row.attempts||[]).map(a=>a.attemptId).join(' ')}`,
      columns:[
        {id:'job',label:'Job',cell:row=>({text:row.jobId,secondary:row.requestId,direction:'ltr'})},
        {id:'state',label:'Lifecycle',cell:row=>({text:row.state,tone:row.state==='COMPLETED'?'success':row.state==='FAILED'||row.state==='TIMED_OUT'?'danger':row.state==='CANCEL_REQUESTED'?'warning':'default'})},
        {id:'attempts',label:'Attempts',cell:row=>({text:String(row.attempts?.length||0),secondary:row.currentAttemptId||'NONE',direction:'ltr'})},
        {id:'handoff',label:'Validation handoff',cell:row=>({text:row.validationHandoff?.state||'NONE',tone:row.validationHandoff?.state==='ACKNOWLEDGED'?'success':row.validationHandoff?.state==='PENDING'?'warning':'default'})}
      ],
      actions:row=>[{id:'processing.inspect',label:'Inspect',enabled:true},{id:'processing.retry',label:'Retry',enabled:['FAILED','TIMED_OUT'].includes(row.state)},{id:'processing.requestCancel',label:'Request cancel',enabled:!terminalStates.has(row.state)},{id:'processing.validationHandoff',label:'Validation handoff',enabled:row.state==='COMPLETED'}]
    };
    this.collection=new CollectionTableMatrixPresentationCore(this.tableAdapter);
    this.contextProvider=defineContextDescriptorProvider({
      id:'processing.context',family:'processing',owner:this.owner,
      describe:()=>{const row=this.selected(),provider=safeProviderProof(row),cancel=safeCancelTruth(row),validation=safeValidationTruth(row);return {id:`processing:${row?.jobId||'empty'}`,providerId:'processing.context',family:'processing',subject:row?.jobId||'No Job selected',eyebrow:'Processing lifecycle',summary:row?`${row.state} · ${row.attempts?.length||0} attempt(s)`:'Refresh Jobs to inspect exact lifecycle truth.',domainOwner:this.owner,revisionToken:row?String(row.lifecycleVersion||row.updatedAt||'current'):null,lenses:[{id:'identity',label:'Job truth',tabs:[{id:'current',label:'Current',fields:row?[{id:'request',label:'Request ID',value:row.requestId,technical:true},{id:'job',label:'Job ID',value:row.jobId,technical:true},{id:'input',label:'Input digest',value:row.inputDigest||'UNKNOWN',technical:true},{id:'state',label:'Job state',value:row.state},{id:'attempts',label:'Attempts',value:row.attempts?.length||0},{id:'provider',label:'Provider execution',value:provider.proven?'PROVEN':'NOT_PROVEN'},{id:'cancel',label:'Cancellation ACK',value:cancel.providerAcknowledged?'PROVIDER_ACK':'NOT_PROVIDER_ACK'},{id:'validation',label:'Validation handoff',value:validation.state}]:[]}]}]};}
    });
  }
  descriptor(){return {owner:this.owner,semanticOwner:'W05ProcessingDomain',capabilityOwner:'ProcessingCapability',collectionOwner:'CollectionTableMatrixPresentationCore',contextOwner:'ContextInspectorHost',transport:this.transport.descriptor(),genericProcessExecution:false,canonicalCommands:[...PROCESSING_COMMANDS]};}
  snapshot(){return clone(this.state);}
  rows(){return this.state.jobs.map(clone);}
  selected(){return this.state.jobs.find(job=>job.jobId===this.state.selectedJobId)||null;}
  select(jobId){if(jobId!=null&&!this.state.jobs.some(job=>job.jobId===jobId))throw Error('PROCESSING_JOB_UNKNOWN');this.selectionEpoch++;this.state.selectedJobId=jobId;return this.selected();}
  #record(r:ProcessingReply):ProcessingReply{
    const invalid=r?.ok&&r.job?validateProcessingJob(r.job):null;
    if(invalid){const failure={ok:false,code:invalid,reason:'Provider returned malformed authoritative job; prior state retained.'};this.state.lastError=clone(failure);this.state.providerState='ERROR';return failure;}
    if(r?.ok&&r.job){const i=this.state.jobs.findIndex(job=>job.jobId===r.job.jobId);if(i>=0&&r.job.lifecycleVersion===this.state.jobs[i].lifecycleVersion&&canonicalJson(r.job)!==canonicalJson(this.state.jobs[i])){const failure={ok:false,code:'PROCESSING_SAME_VERSION_CONFLICT',jobId:r.job.jobId};this.state.lastError=failure;this.state.providerState='ERROR';return failure;}if(i>=0&&r.job.lifecycleVersion<this.state.jobs[i].lifecycleVersion){const failure={ok:false,code:'PROCESSING_STALE_JOB_RESPONSE',jobId:r.job.jobId};this.state.lastError=failure;return failure;}this.jobsMutationEpoch++;if(i>=0){if(r.job.lifecycleVersion>this.state.jobs[i].lifecycleVersion)this.state.jobs[i]=clone(r.job);}else this.state.jobs.push(clone(r.job));}
    this.state.lastReceipt=clone(r);this.state.lastError=r?.ok?null:clone(r);
    return r;
  }
  /* A visible receipt log so every enacted command changes the projected product state
     (governance §22: a state transition must be legible, not only true at the API boundary). */
  #note(code:string,detail:Partial<ProcessingActionLog>={}){
    const entry=Object.freeze({seq:++this.nextActionSeq,scope:'SESSION_LOCAL',at:new Date().toISOString(),code:String(code),jobId:detail.jobId??this.state.selectedJobId??null,...clone(detail)});
    this.state.actionLog.push(entry);if(this.state.actionLog.length>40)this.state.actionLog.shift();return entry;
  }
  async restoreCreateIntent(userIntentId=null){
    const receipt=await this.transport.request('GET','/v1/processing/intents/'+(userIntentId?encodeURIComponent(userIntentId):'current'));
    if(!receipt?.ok)return {...receipt,ok:false,code:receipt?.code||'PROCESSING_INTENT_READ_UNAVAILABLE'};
    if(receipt.found&&(!receipt.persisted||!receipt.intent?.userIntentId||!receipt.intent?.requestId||!receipt.intent?.digest))return {ok:false,code:'PROCESSING_INTENT_ADMISSION_READBACK_REQUIRED'};
    this.activeCreateIntent=receipt.found?clone(receipt.intent):(userIntentId&&this.activeCreateIntent?.userIntentId===userIntentId?this.activeCreateIntent:null);return receipt;
  }
  create(input:ProcessingJson,taskKind='SHA256_JSON',options:{userIntentId?:string;createAnother?:boolean}={}){
    const key=JSON.stringify([input,taskKind,options]);
    if(this.createInFlight)return this.createInFlight.key===key?this.createInFlight.promise:Promise.resolve({ok:false,code:'PROCESSING_CREATE_INTENT_IN_FLIGHT'});
    const promise=this._create(clone(input),taskKind,options),entry={key,promise};this.createInFlight=entry;
    const cleanup=()=>{if(this.createInFlight===entry)this.createInFlight=null};promise.then(cleanup,cleanup);return promise;
  }
  async _create(input:ProcessingJson,taskKind='SHA256_JSON',{userIntentId=null,createAnother=false}={}){
    const selectionAtStart=this.selectionEpoch;let initialReadback:ProcessingReply;
    if(!createAnother){const restored=await this.restoreCreateIntent(userIntentId||this.activeCreateIntent?.userIntentId);if(!restored.ok)return {...restored,ok:false,code:'PROCESSING_INTENT_OUTCOME_UNKNOWN'};initialReadback=restored;}
    let intent=createAnother?null:this.activeCreateIntent;
    const canonicalInput=value=>JSON.stringify((function walk(v){if(Array.isArray(v))return v.map(walk);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,walk(v[k])]));return v})(value));
    if(intent&&(intent.taskKind!==taskKind||canonicalInput(intent.input)!==canonicalInput(input)))return {ok:false,code:'PROCESSING_USER_INTENT_PAYLOAD_CONFLICT',userIntentId:intent.userIntentId,requestId:intent.requestId};
    if(initialReadback?.job){
      const job=initialReadback.job;
      if(initialReadback.readback!==true||job.requestId!==intent.requestId||job.taskKind!==taskKind||canonicalInput(job.input)!==canonicalInput(input))return {ok:false,code:'PROCESSING_USER_INTENT_READBACK_MISMATCH'};
      const recovered=this.#record({...initialReadback,ok:true,currentStateMatches:true,readback:true,reconciled:true});
      if(recovered.ok&&this.selectionEpoch===selectionAtStart){this.state.selectedJobId=job.jobId;this.collection.selectOnly(job.jobId);}
      this.#note('CREATE_RECONCILED',{jobId:job.jobId});return recovered;
    }
    if(!intent?.requestId){
      const id=intent?.userIntentId||userIntentId||'intent-'+globalThis.crypto.randomUUID();
      this.activeCreateIntent={userIntentId:id,input:clone(input),taskKind,status:'OUTCOME_UNKNOWN'};
      const admitted=await this.transport.request('POST','/v1/processing/intents',{userIntentId:id,input,taskKind});
      if(!admitted?.ok||admitted.persisted!==true||admitted.intent?.userIntentId!==id||!admitted.intent?.requestId||canonicalInput(admitted.intent.input)!==canonicalInput(input)||admitted.intent.taskKind!==taskKind){return {ok:false,code:'PROCESSING_INTENT_ADMISSION_UNCONFIRMED',userIntentId:id};}
      intent=clone(admitted.intent);this.activeCreateIntent=intent;
    }
    let response;
    try{response=await this.transport.request('POST','/v1/processing/jobs',{requestId:intent.requestId,userIntentId:intent.userIntentId,input,taskKind})}catch(error){response={ok:false,code:'COMMIT_OUTCOME_UNCONFIRMED',reason:String(error?.message||error)}}
    const readback=await this.restoreCreateIntent(intent.userIntentId);
    if(!readback.ok||!readback.found||readback.intent.requestId!==intent.requestId||readback.intent.digest!==intent.digest||!readback.job||readback.job.requestId!==intent.requestId||readback.job.taskKind!==taskKind||canonicalInput(readback.job.input)!==canonicalInput(input)){
      this.activeCreateIntent={...intent,status:'OUTCOME_UNKNOWN'};
      const unknown={ok:false,code:'COMMIT_OUTCOME_UNCONFIRMED',requestId:intent.requestId,userIntentId:intent.userIntentId,providerResponse:clone(response)};this.state.lastError=unknown;this.#note('CREATE_OUTCOME_UNKNOWN',{detail:unknown.code});return unknown;
    }
    const r=this.#record({...readback,ok:true,currentStateMatches:true,readback:true,reconciled:response?.ok!==true});
    if(r.ok&&r.job&&this.selectionEpoch===selectionAtStart){this.state.selectedJobId=r.job.jobId;this.collection.selectOnly(r.job.jobId);}
    this.#note(r.ok?'CREATE_ACCEPTED':'CREATE_REJECTED',{jobId:r.job?.jobId||null});return r;
  }
  async refresh(){
    const generation=++this.refreshGeneration,mutationAtStart=this.jobsMutationEpoch;
    this.state.refreshPhase='FETCHING';
    try{
      const r=await this.transport.request('GET','/v1/processing/jobs');
      if(generation!==this.refreshGeneration||mutationAtStart!==this.jobsMutationEpoch)return {...(r||{}),staleResponse:true,applied:false,code:'PROCESSING_CATALOG_STALE_AFTER_COMMAND'};
      if(!r?.ok){this.state.lastError=clone(r||{ok:false,code:'PROCESSING_PROVIDER_REFRESH_FAILED'});this.state.providerState='ERROR';return this.state.lastError;}
      const jobs=r.jobs;
      if(!Array.isArray(jobs)||new Set(jobs.map(j=>j?.jobId)).size!==jobs.length){const failure={ok:false,code:'PROCESSING_JOB_INVALID'};this.state.lastError=failure;this.state.providerState='ERROR';return failure;}
      for(const job of jobs){const invalid=validateProcessingJob(job);if(invalid){const failure={ok:false,code:invalid,jobId:job?.jobId||null};this.state.lastError=failure;this.state.providerState='ERROR';return failure;}}
      // The provider catalog revision governs admission before any map/selection mutation.
      const rev=r.catalogRevision;
      if(r.fullCatalog!==true){
        return {ok:false,code:'PROCESSING_PARTIAL_CATALOG_UNSUPPORTED',applied:false};
      }
      if(!Number.isSafeInteger(rev)||rev<0){
        return {ok:false,code:'PROCESSING_CATALOG_REVISION_REQUIRED',applied:false};
      }
      const digest=canonicalJson([...jobs].sort((a,b)=>a.jobId.localeCompare(b.jobId)));
      if(this.hasFullCatalog&&rev<this.catalogRevision)return {ok:false,code:'CATALOG_REVISION_ROLLBACK',applied:false};
      if(this.hasFullCatalog&&rev===this.catalogRevision){
        if(digest!==this.acceptedFullDigest)return {ok:false,code:'PROCESSING_CATALOG_EQUAL_REVISION_CONFLICT',applied:false};
        return {...r,idempotentReplay:true,applied:false};
      }
      const previous=new Map(this.state.jobs.map(j=>[j.jobId,j])),next=new Map();
      for(const job of jobs){
        const old=previous.get(job.jobId);
        if(old&&job.lifecycleVersion<old.lifecycleVersion)return {ok:false,code:'PROCESSING_STALE_JOB_RESPONSE',jobId:job.jobId,applied:false};
        if(old&&job.lifecycleVersion===old.lifecycleVersion&&canonicalJson(job)!==canonicalJson(old))return {ok:false,code:'PROCESSING_SAME_VERSION_CONFLICT',jobId:job.jobId,applied:false};
        next.set(job.jobId,clone(job));
      }
      const oldSelected=this.state.selectedJobId;
      this.state.jobs=[...next.values()];this.catalogRevision=rev;this.hasFullCatalog=true;this.acceptedFullDigest=digest;
      if(oldSelected&&!next.has(oldSelected)){
        this.state.selectedJobId=null;this.selectionEpoch++;this.collection.clearSelection();this.collection.focusRow(null);
      }
      // Initial load may choose the newest record; a removed explicit selection is never silently replaced.
      if(!oldSelected&&this.selectionEpoch===0)this.state.selectedJobId=this.state.jobs.at(-1)?.jobId||null;
      this.state.lastError=null;this.state.providerState='AVAILABLE';return r;
    }catch(error){
      if(generation!==this.refreshGeneration)return {ok:false,code:'PROCESSING_REFRESH_STALE_FAILURE',staleResponse:true,applied:false};
      const failure={ok:false,code:'PROCESSING_PROVIDER_REFRESH_FAILED',reason:String(error?.message||error)};
      this.state.lastError=failure;this.state.providerState='ERROR';return failure;
    }finally{if(generation===this.refreshGeneration)this.state.refreshPhase='IDLE';}
  }
  inspect({jobId}:{jobId?:string}={}){const id=jobId??this.state.selectedJobId;if(!id)return {ok:false,code:'PROCESSING_JOB_REQUIRED'};const job=this.state.jobs.find(item=>item.jobId===id);if(!job)return {ok:false,code:'PROCESSING_JOB_UNKNOWN'};this.select(id);this.collection.selectOnly(id);this.#note('INSPECTED',{jobId:id,state:job.state,attempts:job.attempts?.length||0});return {ok:true,job:clone(job),providerTruth:safeProviderProof(job),cancellationTruth:safeCancelTruth(job),validationTruth:safeValidationTruth(job)};}
  async retry(){if(this.state.providerState!=='AVAILABLE'){this.#note('RETRY_BLOCKED',{detail:'PROCESSING_PROVIDER_UNAVAILABLE'});return {ok:false,code:'PROCESSING_PROVIDER_UNAVAILABLE',mutated:false}}const job=this.selected();if(!job){this.#note('RETRY_BLOCKED',{detail:'JOB_REQUIRED'});return {ok:false,code:'JOB_REQUIRED'}}if(!['FAILED','TIMED_OUT'].includes(job.state)){this.#note('RETRY_BLOCKED',{detail:'RETRY_NOT_ALLOWED',jobId:job.jobId,jobState:job.state,reason:'Retry requires FAILED or TIMED_OUT Job'});return {ok:false,code:'RETRY_NOT_ALLOWED',reason:'Retry requires FAILED or TIMED_OUT Job'}}const retryBase=job.currentAttemptId||job.attempts?.at(-1)?.attemptId||'unknown-attempt';const idempotencyKey=`retry:${job.jobId}:${retryBase}`;let response:ProcessingReply;try{response=await this.transport.request('POST',`/v1/processing/jobs/${encodeURIComponent(job.jobId)}/retry`,{idempotencyKey});}catch(error){const unknown={ok:false,code:'RETRY_OUTCOME_UNCONFIRMED',idempotencyKey,reason:String((error as Error)?.message||error)};this.state.lastError=clone(unknown);this.#note('RETRY_OUTCOME_UNKNOWN',{detail:unknown.code,jobId:job.jobId});return unknown;}const result=this.#record(response);this.#note(result.ok?'RETRY_ACCEPTED':'RETRY_REJECTED',{detail:result.code||null,jobId:job.jobId,jobState:result.job?.state??result.state??null,reason:result.ok?null:(result.reason??null),newAttemptId:result.job?.currentAttemptId||null});return result;}
  async requestCancel(){
    if(this.state.providerState!=='AVAILABLE'){
      this.#note('CANCEL_BLOCKED',{detail:'PROCESSING_PROVIDER_UNAVAILABLE'});
      return {ok:false,code:'PROCESSING_PROVIDER_UNAVAILABLE',mutated:false};
    }
    const job=this.selected();
    if(!job){this.#note('CANCEL_BLOCKED',{detail:'JOB_REQUIRED'});return {ok:false,code:'JOB_REQUIRED'};}
    // Preserve the original command identity when a transport ACK is lost. A new
    // random identity can turn a safe retry into an unrelated, conflicting command.
    const requestId=job.cancellation?.requestId||this.cancelIntentIds.get(job.jobId)||`cancel-${globalThis.crypto.randomUUID()}`;
    this.cancelIntentIds.set(job.jobId,requestId);
    let response:ProcessingReply;
    try{
      response=await this.transport.request('POST',`/v1/processing/jobs/${encodeURIComponent(job.jobId)}/cancel-request`,{requestId});
    }catch(error){
      const unknown={ok:false,code:'CANCEL_OUTCOME_UNCONFIRMED',requestId,reason:String((error as Error)?.message||error)};
      this.state.lastError=clone(unknown);
      this.#note('CANCEL_OUTCOME_UNKNOWN',{detail:unknown.code,jobId:job.jobId});
      return unknown;
    }
    const result=this.#record(response);
    if(result.ok&&(result.cancellation?.requestId===requestId||result.job?.cancellation?.requestId===requestId))this.cancelIntentIds.delete(job.jobId);
    this.#note(result.ok?'CANCEL_REQUESTED':'CANCEL_REJECTED',{detail:result.code||null,jobId:job.jobId,jobState:result.job?.state??result.state??null,reason:result.ok?null:(result.reason??null),cancellationState:result.cancellation?.state||null});
    return result;
  }
  async validationHandoff(){if(this.state.providerState!=='AVAILABLE'){this.#note('HANDOFF_BLOCKED',{detail:'PROCESSING_PROVIDER_UNAVAILABLE'});return {ok:false,code:'PROCESSING_PROVIDER_UNAVAILABLE',mutated:false}}const job=this.selected();if(!job){this.#note('HANDOFF_BLOCKED',{detail:'JOB_REQUIRED'});return {ok:false,code:'JOB_REQUIRED'}}const result=await this.#record(await this.transport.request('POST',`/v1/processing/jobs/${encodeURIComponent(job.jobId)}/validation-handoff`,{consumerId:'processing-safety-validator'}));this.#note(result.ok?'HANDOFF_REQUESTED':'HANDOFF_REJECTED',{detail:result.code||null,jobId:job.jobId,jobState:result.job?.state??result.state??null,reason:result.ok?null:(result.reason??null),handoffState:result.handoff?.state||result.job?.validationHandoff?.state||null,consumerId:'processing-safety-validator'});return result;}
  availability(id,payload:{jobId?:string}={}){
    if(id==='processing.create'||id==='processing.createAnother')return this.state.providerState==='AVAILABLE'||'Processing provider unavailable';if(!PROCESSING_COMMANDS.includes(id))return 'Unknown Processing command';
    const job=payload.jobId?this.state.jobs.find(item=>item.jobId===payload.jobId):this.selected();
    if(id==='processing.inspect')return Boolean(job)||'Select a Job';
    if(this.state.providerState!=='AVAILABLE')return 'Processing provider unavailable; retained jobs are inspection-only';
    if(id==='processing.retry')return ['FAILED','TIMED_OUT'].includes(job?.state)||'Retry requires FAILED or TIMED_OUT Job';
    if(id==='processing.requestCancel')return Boolean(job)&&!terminalStates.has(job.state)||'Select a non-terminal Job';
    if(id==='processing.validationHandoff')return job?.state==='COMPLETED'||'A COMPLETED Job is required';
    return 'Unknown Processing command';
  }
  mount({stage,registry,workspace,button,esc}){
    /* Contract-derived surface (no visual reference: INTENTIONALLY_NOT_GENERATED).
       The four mandated lifecycle states — running/observing, retry, cancel-requested and
       validation-handoff — each get an explicit, labelled display location. Arabic-first copy
       (CEP-VIS-001-FINAL §2.2); identifiers and timestamps stay in isolated LTR spans (§12). */
    const E=value=>typeof esc==='function'?esc(value):String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const B=value=>`<bdi dir="ltr">${E(value)}</bdi>`;
    const JOB_STATES=['PENDING','RUNNING','RETRY_WAIT','TIMED_OUT','CANCEL_REQUESTED','CANCELLED','COMPLETED','FAILED'];
    const JOB_AR={PENDING:LC('في الانتظار','Pending'),RUNNING:LC('قيد التشغيل','Running'),RETRY_WAIT:LC('انتظار إعادة المحاولة','Retry waiting'),TIMED_OUT:LC('انتهت المهلة','Timed out'),CANCEL_REQUESTED:LC('طلب إلغاء مفتوح','Cancellation requested'),CANCELLED:LC('ملغى','Cancelled'),COMPLETED:LC('مكتمل','Completed'),FAILED:LC('فاشل','Failed')};
    const TONE=s=>s==='COMPLETED'?'ok':(s==='FAILED'||s==='TIMED_OUT'||s==='CANCELLED')?'bad':(s==='CANCEL_REQUESTED'||s==='RETRY_WAIT')?'warn':(s==='RUNNING')?'info':'muted';
    const HANDOFF_STATES=['NONE','PENDING','ACKNOWLEDGED','FAILED'];
    const stamp=iso=>String(iso||'').replace('T',' ').slice(0,23);
    const render=()=>{
      const snap=this.snapshot(),jobs=this.collection.snapshot().visibleRows,job=this.selected();
      const provider=safeProviderProof(job),cancel=safeCancelTruth(job),validation=safeValidationTruth(job),attempts=job?.attempts||[];
      const retryAllowed=['FAILED','TIMED_OUT'].includes(job?.state),retryReason=retryAllowed?LC('متاح لإعادة المحاولة','Retry is available'):LC('غير متاح؛ الحالة الحالية: ','Unavailable; current state: ')+B(job?.state||'—');
      const handoffAllowed=job?.state==='COMPLETED';
      const counts=jobs.reduce((acc,row)=>(acc[row.state]=(acc[row.state]||0)+1,acc),{});
      const log=[...(snap.actionLog||[])].reverse();

      /* ---- CENTER: pipeline lifecycle workbench ---- */
      stage.innerHTML=`<style>
      [data-w05-surface="processing"]{display:grid;gap:14px;min-width:0}
      .p-head{display:grid;gap:4px;margin-block-start:26px}.p-head h1{margin:0;font-size:clamp(20px,2vw,27px);display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.p-head h1 small{font-size:13px;font-weight:600;color:var(--text3)}
      .p-lead{margin:0;color:var(--text2);max-width:78ch;line-height:1.6}
      .p-sec{border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--panel) 94%,transparent);padding:12px;min-width:0}
      .p-sec>h2{margin:0 0 3px;font-size:15px}.p-sub{display:block;font:600 10px var(--mono);text-transform:uppercase;letter-spacing:.07em;color:var(--text3);margin-bottom:10px}
      .p-idbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}.p-idbar h3{margin:0;font-size:16px}
      .p-pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:4px 11px;font:700 11px var(--mono);border:1px solid currentColor}
      .p-tokens{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin-bottom:12px}
      .p-token{border:1px solid var(--line);border-radius:10px;background:#0d1622;padding:9px 10px;display:grid;gap:3px;min-width:0}
      .p-token b{font-size:11.5px;color:var(--text3);font-weight:600}
      .p-token span{font:700 12px var(--mono);overflow-wrap:normal;direction:ltr;unicode-bidi:isolate;white-space:pre;overflow:auto}
      .p-token small{font-size:10.5px;color:var(--text3);line-height:1.45}
      .p-flow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
      .p-step{border:1px solid var(--line);border-radius:8px;padding:5px 9px;font:600 10.5px var(--mono);color:var(--text3);background:#0b131e;white-space:nowrap}
      .p-step[data-current="true"]{border-color:currentColor;font-weight:800}
      .p-step[data-done="true"]{color:#37d67a;border-color:color-mix(in srgb,#37d67a 45%,transparent)}
      .p-arrow{color:var(--text3);font-size:11px}
      .p-table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;max-width:100%}
      table.p-table{width:100%;border-collapse:collapse;table-layout:fixed;min-width:560px}
      .p-table th,.p-table td{padding:8px 7px;border-bottom:1px solid var(--line);text-align:start;vertical-align:top;overflow-wrap:normal;direction:ltr;unicode-bidi:isolate;white-space:pre;overflow:auto;font-size:11.5px}
      .p-table th{font-size:10.5px;color:var(--text3);background:color-mix(in srgb,var(--panel) 96%,transparent)}
      .p-table th strong{display:block;color:var(--text2);font-size:12px}
      .p-table th em{font-style:normal;font:600 9.5px var(--mono);opacity:.75}
      .p-table td small{display:block;color:var(--text3);font-size:10.5px;margin-top:2px}
      .p-log{list-style:none;margin:0;padding:0;display:grid;gap:6px;max-height:230px;overflow:auto}
      .p-log li{display:grid;grid-template-columns:auto minmax(0,1fr);gap:9px;border:1px solid var(--line);border-radius:9px;padding:7px 9px;background:#0d1622;font-size:11.5px}
      .p-log .p-log-code{font:700 10.5px var(--mono);align-self:start}
      .p-log .p-log-body{min-width:0;overflow-wrap:normal;direction:ltr;unicode-bidi:isolate;white-space:pre;overflow:auto}
      .p-log time{display:block;color:var(--text3);font:600 10px var(--mono)}
      [data-w05-surface="processing"] [data-tone="ok"],.p-nav [data-tone="ok"],.p-ctx [data-tone="ok"],.p-bottom [data-tone="ok"]{color:#37d67a}[data-w05-surface="processing"] [data-tone="warn"],.p-nav [data-tone="warn"],.p-ctx [data-tone="warn"],.p-bottom [data-tone="warn"]{color:#f0b429}[data-w05-surface="processing"] [data-tone="bad"],.p-nav [data-tone="bad"],.p-ctx [data-tone="bad"],.p-bottom [data-tone="bad"]{color:#ff6b6b}[data-w05-surface="processing"] [data-tone="muted"],.p-nav [data-tone="muted"],.p-ctx [data-tone="muted"],.p-bottom [data-tone="muted"]{color:#9fb0c6}[data-w05-surface="processing"] [data-tone="info"],.p-nav [data-tone="info"],.p-ctx [data-tone="info"],.p-bottom [data-tone="info"]{color:#4aa3ff}
      .p-empty{color:var(--text3);font-size:12px}
      </style>
      <div data-w05-surface="processing">
        <header class="p-head"><div class="m0-eyebrow"><bdi dir="ltr"></bdi></div><h1>${LC("معالجة المهام ","Processing jobs ")}<small>Processing</small></h1><p class="p-lead">${LC("دورة حياة المهمة والمحاولة والإلغاء والتسليم إلى التحقق تُعرض كحقائق منفصلة: طلب الإلغاء ليس إلغاءً ناجحًا، وطلب التسليم ليس إقرارًا من مستهلك فعلي.","Job, attempt, cancellation and validation handoff remain separate facts. A cancellation request is not successful cancellation, and a handoff request is not a consumer acknowledgement.")}</p><button type="button" class="btn" data-processing-refresh>${LC("تحديث قائمة المهام","Refresh jobs")}</button></header>
        <section class="p-sec"><h2>${LC("دورة حياة المهمة المحددة","Selected job lifecycle")}</h2><span class="p-sub">Selected job lifecycle</span>
        ${job?`
          <div class="p-idbar"><h3>${B(job.jobId)}</h3><span class="p-pill" data-tone="${TONE(job.state)}" data-processing-state="${E(job.state)}">${E(JOB_AR[job.state]||job.state)} · ${B(job.state)}</span></div>
          <div class="p-tokens">
            <div class="p-token"><b>${LC("تنفيذ المزوّد","Provider execution")}</b><span data-tone="${provider.proven?'ok':'warn'}" data-provider-proof="${provider.proven}">${provider.proven?'PROVEN':'NOT PROVEN'}</span><small>${provider.proven?`${LC('تنفيذ فعلي مثبت','Actual execution proven')} · ${B(provider.providerRunId||'')}`:LC('لا يُستنتج تنفيذ مزوّد فعلي من الحالة وحدها.','Provider execution is not inferred from lifecycle state alone.')}</small></div>
            <div class="p-token"><b>${LC("إقرار الإلغاء","Cancellation acknowledgement")}</b><span data-tone="${cancel.acknowledged?'ok':'warn'}" data-cancel-ack="${cancel.acknowledged}">${cancel.acknowledged?'ACKNOWLEDGED':'NOT ACKNOWLEDGED'}</span><small>${cancel.cancelled?LC('اكتمل إلغاء المهمة.','Job cancellation completed.'):cancel.requested?LC('الطلب مفتوح؛ لا يوجد إقرار إلغاء مكتمل.','Request pending; no completed cancellation acknowledgement.'):LC('لم يُطلب إلغاء.','No cancellation requested.')}</small></div>
            <div class="p-token"><b>${LC("تسليم التحقق","Validation handoff")}</b><span data-tone="${validation.acknowledged?'ok':validation.state==='PENDING'?'warn':'muted'}" data-validation-ack="${validation.acknowledged}">${B(validation.state)}</span><small>${validation.acknowledged?`${LC('إقرار مستهلك فعلي','Consumer execution acknowledged')} · ${B(validation.receiptId||'')}`:validation.state==='PENDING'?LC('بانتظار تنفيذ المستهلك؛ لا يعني التسليم تحققًا.','Awaiting consumer execution; a handoff is not validation.'):LC('لم يُسجّل تسليم بعد.','No validation handoff recorded.')}</small></div>
            <div class="p-token"><b>${LC("أهلية إعادة المحاولة","Retry eligibility")}</b><span data-tone="${retryAllowed?'ok':'muted'}">${retryAllowed?'ELIGIBLE':'NOT ELIGIBLE'}</span><small>${retryReason}</small></div>
          </div>
          <h3 style="margin:0 0 6px;font-size:12px">${LC("مسار دورة الحياة ","Lifecycle path ")}<span class="p-sub" style="display:inline;margin-inline-start:6px">Declared lifecycle</span></h3>
          <div class="p-flow">${JOB_STATES.map(s=>`${s===job.state?'':'<span class="p-arrow" aria-hidden="true">←</span>'}<span class="p-step" data-tone="${TONE(s)}" data-current="${s===job.state}">${E(JOB_AR[s])}<br><bdi dir="ltr">${E(s)}</bdi></span>`).join('')}</div>
          <p class="p-empty" style="margin:8px 0 0">${LC("الحالة الحالية معلّمة أعلاه؛ بقية الحالات تبقى معلّمة كمسار معلن وليست حالة محققة.","The current state is marked above; the other states describe the lifecycle, not completed transitions.")}</p>
          <h3 style="margin:14px 0 6px;font-size:12px">${LC("سجل المحاولات ","Attempt history ")}<span class="p-sub" style="display:inline;margin-inline-start:6px">Attempt history</span></h3>
          <div class="p-table-wrap"><table class="p-table"><thead><tr><th scope="col" style="width:8%"><strong>#</strong><em>NO</em></th><th scope="col" style="width:34%"><strong>${LC("المحاولة","Attempt")}</strong><em>ATTEMPT / STATE</em></th><th scope="col" style="width:26%"><strong>${LC("العامل والإيجار","Worker and lease")}</strong><em>WORKER / LEASE</em></th><th scope="col" style="width:32%"><strong>${LC("تنفيذ المزوّد","Provider execution")}</strong><em>PROVIDER EVIDENCE</em></th></tr></thead><tbody>${attempts.length?attempts.map(a=>`<tr><td>${E(String(a.number))}</td><td>${B(a.attemptId)}<small>${B(a.state)}</small></td><td>${B(a.workerId||'NONE')}<small>lease ${B(a.leaseId||'NONE')}</small>${a.leaseExpiresAt?`<small>ends ${B(a.leaseExpiresAt)}</small>`:''}${a.error?`<small data-tone="${a.error==='LEASE_EXPIRED'?'warn':'bad'}">${B(a.error)}</small>`:''}</td><td>${a?.providerEvidence?.evidence?.actualProviderExecution===true?`<span data-tone="ok">${LC("PROVEN · تنفيذ فعلي","PROVEN · actual execution")}</span>`:'<span data-tone="warn">NOT_PROVEN</span>'}<small>${B(a.providerEvidence?.providerRunId||'—')}</small></td></tr>`).join(''):`<tr><td colspan="4"><span class="p-empty">${LC("لا توجد محاولات مسجلة لهذه المهمة بعد.","No attempts recorded for this job.")}</span></td></tr>`}</tbody></table></div>${attempts.some(a=>a.error==='LEASE_EXPIRED')?`<p class="p-empty" style="margin:8px 0 0">${LC("رصد انتهاء الإيجارة وإعادة المطابقة؛ لا يُفترض خروج العملية. · ","Lease expiration and reconciliation were observed; process exit is not inferred. · ")}<bdi dir="ltr">LEASE_EXPIRED</bdi> reconciling observation; process exit is not assumed.</p>`:''}
        `:`<p class="state-token" data-state="empty"><strong>${LC("لا توجد مهمة محددة","No job selected")}</strong> · ${LC("حدّث بيانات مزوّد المعالجة لرؤية دورة حياة المهمة. لا تعني الحالة الفارغة نجاح المزوّد.","Refresh the processing provider to observe an exact Job. An empty state does not prove provider success.")}</p>`}
        </section>
        <section class="p-sec"><h2>${LC("سجل الإجراءات والإيصالات","Actions and receipts")}</h2><span class="p-sub">Action receipts</span>
          <p class="p-empty" style="margin:0 0 8px">${LC("كل إجراء يُنفَّذ على هذه الوظيفة يسجَّل هنا برمزه ونتيجته؛ الفشل يُسجَّل برمزه الصريح ولا يُحوَّل إلى نجاح.","Actions on this job retain their codes and outcomes. Failures remain explicit.")}</p>
          ${log.length?`<ol class="p-log">${log.map(row=>`<li><span class="p-log-code" data-tone="${/BLOCKED|REJECTED/.test(row.code)?'bad':'ok'}">${E(row.code)}</span><span class="p-log-body">${row.jobId?`${B(row.jobId)} · `:''}${row.jobState?`state=${B(row.jobState)} · `:''}${row.handoffState?`handoff=${B(row.handoffState)} · `:''}${row.cancellationState?`cancellation=${B(row.cancellationState)} · `:''}${row.newAttemptId?`attempt=${B(row.newAttemptId)} · `:''}${row.detail?`${B(row.detail)} · `:''}${row.reason?`${E(row.reason)} · `:''}<time>${B(stamp(row.at))}</time></span></li>`).join('')}</ol>`:`<p class="state-token" data-state="empty"><strong>${LC("لا إجراءات بعد","No actions yet")}</strong> · No command has been executed in this session.</p>`}
        </section>
      </div>`;

      stage.querySelector("[data-processing-refresh]")?.addEventListener("click",async()=>{const button=stage.querySelector("[data-processing-refresh]");button.disabled=true;try{await this.refresh();}finally{render();}});

      /* ---- LEFT: job structure / queue navigation ---- */
      const left=document.createElement('section');left.className='p-nav';
      left.innerHTML=`<style>.p-nav{display:grid;gap:10px;min-width:0}.p-nav-sum{display:flex;flex-wrap:wrap;gap:6px}.p-nav-chip{border:1px solid var(--line);border-radius:999px;padding:4px 8px;font:600 10.5px var(--mono);white-space:nowrap}.p-nav-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}.p-nav-item{display:grid;grid-template-columns:auto minmax(0,1fr);gap:9px;align-items:center;width:100%;text-align:start;border:1px solid var(--line);border-radius:9px;background:transparent;color:inherit;padding:9px;cursor:pointer}.p-nav-item[aria-pressed="true"]{border-color:var(--accent);background:rgba(255,255,255,.05)}.p-nav-dot{width:11px;height:11px;border-radius:50%;background:currentColor;flex:none}.p-nav-item strong{display:block;overflow-wrap:normal;direction:ltr;unicode-bidi:isolate;white-space:pre;overflow:auto;font-size:12.5px}.p-nav-item small{display:block;color:var(--text3);font-size:11px;overflow-wrap:normal;direction:ltr;unicode-bidi:isolate;white-space:pre;overflow:auto}</style>
      <div class="p-nav-sum" dir="ltr">${Object.entries(counts).map(([k,v])=>`<span class="p-nav-chip" data-tone="${TONE(k)}">${E(k)} · ${v}</span>`).join('')||'<span class="p-nav-chip" data-tone="muted">EMPTY · 0</span>'}</div>
      <ul class="p-nav-list">${jobs.length?jobs.map(row=>`<li><button type="button" class="p-nav-item" data-processing-job="${E(row.jobId)}" aria-pressed="${row.jobId===job?.jobId}"><span class="p-nav-dot" data-tone="${TONE(row.state)}" aria-hidden="true"></span><span><strong>${B(row.jobId)}</strong><small>${E(JOB_AR[row.state]||row.state)} · ${B(row.state)}</small><small>${(row.attempts?.length||0)} ${LC('محاولة','attempt(s)')} · ${LC('تسليم','handoff')} ${B(row.validationHandoff?.state||'NONE')}</small></span></button></li>`).join(''):`<li><p class="state-token" data-state="empty"><strong>${LC("لا توجد مهام","No jobs")}</strong> · No Job observed; this is not a worker-success claim.</p></li>`}</ul>`;
      const leftHost=workspace.region('LEFT',{node:left,label:LC("مهام المعالجة","Processing jobs")});

      /* ---- RIGHT: unique context for the active object ---- */
      const right=document.createElement('aside');right.className='p-ctx';
      right.innerHTML=`<style>.p-ctx{display:grid;gap:10px;min-width:0}.p-ctx-block{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;border:1px solid var(--line);border-radius:11px;background:#0d1622;padding:11px;min-width:0}.p-ctx-block h3{margin:0 0 6px;font-size:13px}.p-ctx-block dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 8px;font-size:11.5px}.p-ctx-block dt{color:var(--text3);white-space:nowrap}.p-ctx-block dd{margin:0;overflow-wrap:normal;direction:ltr;unicode-bidi:isolate;white-space:pre;overflow:auto;text-align:end}.p-ctx-block ul{list-style:none;margin:0;padding:0;display:grid;gap:5px;font-size:11.5px;color:var(--text2)}.p-ctx-block li{overflow-wrap:normal;direction:ltr;unicode-bidi:isolate;white-space:pre;overflow:auto}.p-ctx-block .p-ico{display:grid;place-items:center;width:30px;height:30px;border-radius:8px;border:1px solid var(--line);font-size:14px}</style>
      <section class="p-ctx-block"><div><h3>${LC("هوية الطلب والمهمة","Request and job identity")}</h3>${job?`<dl><dt>${LC("معرّف الطلب","Request ID")}</dt><dd>${B(job.requestId)}</dd><dt>${LC("معرّف المهمة","Job ID")}</dt><dd>${B(job.jobId)}</dd><dt>${LC("بصمة المدخل","Input digest")}</dt><dd>${B(job.inputDigest||'UNKNOWN')}</dd><dt>${LC("بصمة المخرج","Output digest")}</dt><dd>${B(job.outputDigest||'NOT_AVAILABLE')}</dd><dt>${LC("إصدار الدورة","Lifecycle revision")}</dt><dd>${B(String(job.lifecycleVersion??job.updatedAt??'—'))}</dd></dl>`:`<ul><li>${LC("لا توجد مهمة محددة.","No job selected.")}</li></ul>`}</div><span class="p-ico" aria-hidden="true">⌗</span></section>
      <section class="p-ctx-block"><div><h3>${LC("حقيقة تنفيذ المزوّد","Provider execution evidence")}</h3><ul><li>${LC("البرهان: ","Evidence: ")}<bdi dir="ltr">${provider.proven?'PROVEN':'NOT_PROVEN'}</bdi></li><li>${LC("معرّف تشغيل المزوّد: ","Provider run ID: ")}<bdi dir="ltr">${E(provider.providerRunId||'none')}</bdi></li><li>${LC("محاولة البرهان: ","Evidence attempt: ")}<bdi dir="ltr">${E(provider.attemptId||'none')}</bdi></li><li>${LC("النجاح المكتمل يتطلب دليل مزوّد فعلي.","Completion requires evidence of actual provider execution.")}</li></ul></div><span class="p-ico" aria-hidden="true">⚙</span></section>
      <section class="p-ctx-block"><div><h3>${LC("حقيقة الإلغاء","Cancellation evidence")}</h3><ul><li>${LC("طُلب: ","Requested: ")}<bdi dir="ltr">${cancel.requested?'true':'false'}</bdi></li><li>${LC("أُقرّ: ","Acknowledged: ")}<bdi dir="ltr">${cancel.providerAcknowledged?'true':'false'}</bdi> · <bdi dir="ltr">${E(cancel.ackKind)}</bdi></li><li>${LC("اكتمل الإلغاء: ","Cancelled: ")}<bdi dir="ltr">${cancel.cancelled?'true':'false'}</bdi></li><li><bdi dir="ltr">CANCEL_REQUESTED ≠ CANCELLED</bdi></li></ul></div><span class="p-ico" aria-hidden="true">⊘</span></section>
      <section class="p-ctx-block"><div><h3>${LC("حقيقة تسليم التحقق","Validation handoff evidence")}</h3><ul><li>${LC("الحالة: ","State: ")}<bdi dir="ltr">${E(validation.state)}</bdi></li><li>${LC("إقرار مستهلك فعلي: ","Actual consumer acknowledgement: ")}<bdi dir="ltr">${validation.acknowledged?'true':'false'}</bdi></li><li>${LC("إيصال: ","Receipt: ")}<bdi dir="ltr">${E(validation.receiptId||'none')}</bdi></li><li>${LC("التسليم لا يعني تحققًا تقنيًا.","Handoff does not establish technical validity.")}</li></ul></div><span class="p-ico" aria-hidden="true">⇄</span></section>
      <section class="p-ctx-block"><div><h3>${LC("أهلية الأوامر","Command availability")}</h3><ul>${['processing.inspect','processing.retry','processing.requestCancel','processing.validationHandoff'].map(id=>{let a='';try{a=String(this.availability(id,{}))}catch(e){a='ERROR'}const ok=a==='true';return `<li>${B(id)} · <bdi dir="ltr" data-tone="${ok?'ok':'warn'}">${ok?'AVAILABLE':E(a)}</bdi></li>`}).join('')}</ul></div><span class="p-ico" aria-hidden="true">✓</span></section>`;
      workspace.region('RIGHT',{node:right,label:LC("سياق المهمة","Job context")});

      /* ---- BOTTOM: deep lifecycle receipts ---- */
      const bottom=document.createElement('section');bottom.className='p-bottom';
      bottom.innerHTML=`<style>.p-bottom pre{max-height:230px;overflow:auto;white-space:pre-wrap;overflow-wrap:normal;direction:ltr;unicode-bidi:isolate;white-space:pre;overflow:auto;font-size:11.5px;background:#070d16;border:1px solid var(--line);border-radius:9px;padding:10px}.p-bottom h3{margin:0 0 6px;font-size:13px}.p-bottom .p-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px}</style>
      <div class="p-grid"><div><h3>${LC("إيصال الإلغاء والتسليم","Cancellation and handoff receipt")}</h3><pre dir="ltr">${E(JSON.stringify({cancellation:job?.cancellation||null,validationHandoff:job?.validationHandoff||null},null,2))}</pre></div><div><h3>${LC("آخر إيصال نقل","Last transport receipt")}</h3><pre dir="ltr" data-w05-receipt>${E(JSON.stringify(snap.lastReceipt||snap.lastError||{status:'NO_MUTATION_RECEIPT'},null,2))}</pre></div><div><h3>${LC('المخرجات الموثقة للمزوّد','Provider-owned output and provenance')}</h3><pre dir="ltr" data-w05-output>${E(JSON.stringify(job?.state==='COMPLETED'?{taskKind:job.taskKind,inputDigest:job.inputDigest,outputDigest:job.outputDigest,providerRunId:job.attempts?.find(a=>a.attemptId===job.currentAttemptId)?.providerEvidence?.providerRunId||null,output:job.attempts?.find(a=>a.attemptId===job.currentAttemptId)?.providerEvidence?.output||null}:{status:'NO_COMPLETED_PROVIDER_OUTPUT'},null,2))}</pre></div></div>`;
      workspace.region('BOTTOM',{node:bottom,label:LC("دورة حياة المعالجة","Processing lifecycle"),summary:LC("إيصالات الإلغاء والتسليم والنقل الخام؛ الحقيقة الفعلية للمزوّد والمستهلك منفصلة عن الإيصالات.","Raw cancellation, handoff and transport receipts; provider and consumer execution remain separate evidence.")});

      (leftHost||stage).querySelectorAll?.('[data-processing-job]').forEach(element=>element.addEventListener('click',()=>{this.inspect({jobId:element.dataset.processingJob});render();}));
      stage.querySelectorAll('tr[data-processing-row]').forEach(element=>element.addEventListener('click',()=>{this.inspect({jobId:element.dataset.processingRow});render();}));
      workspace.refreshToolbar?.();
      return snap;
    };
    const run=fn=>async payload=>{const r=await fn(payload||{});workspace.status(r.ok?'Processing lifecycle receipt recorded':`Processing action failed · ${r.code||r.reason}`,r.ok?'info':'error');render();return r;};
    const EInput=value=>String(JSON.stringify(value,null,2)).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
    registry.register('processing.create',this.owner,LC('إنشاء مهمة','Create Job'),payload=>{if(payload?.input!==undefined)return run(()=>this.create(payload.input,'SHA256_JSON',{createAnother:payload.createAnother===true}))(payload);workspace.dialog(LC('إنشاء مهمة SHA256','Create SHA256 Job'),'<textarea data-processing-input aria-label="JSON input">'+EInput(this.activeCreateIntent?.input??{})+'</textarea><button class="btn" data-processing-create>إنشاء / Create</button><p data-processing-create-status role="status"></p>',{onMount:root=>{let authorizeAnother=payload?.createAnother===true;root.querySelector('[data-processing-create]').onclick=async()=>{let input;try{input=JSON.parse(root.querySelector('[data-processing-input]').value)}catch{workspace.status('INVALID_JSON_INPUT','error');return;}const submit=root.querySelector('[data-processing-create]'),status=root.querySelector('[data-processing-create-status]');submit.disabled=true;
      try{const createAnother=authorizeAnother;authorizeAnother=false;const r=await this.create(input,'SHA256_JSON',{createAnother});if(r.ok)workspace.closeDialog();else status.textContent=LC('لم تتأكد النتيجة. أعد المحاولة لنفس الطلب، أو اختر إنشاء مهمة أخرى صراحةً.','Outcome not confirmed. Retry this request, or explicitly choose Create another Job.')+' · '+r.code;render();}catch(error){status.textContent=String(error?.message||error)}finally{submit.disabled=false;}};}});return {ok:true,status:'CREATE_DIALOG_OPENED'};},()=>this.availability('processing.create'));
    registry.register('processing.createAnother',this.owner,LC('إنشاء مهمة أخرى','Create another Job'),payload=>registry.execute('processing.create',{...payload,createAnother:true}),()=>this.availability('processing.createAnother'));
    registry.register('processing.inspect',this.owner,'Inspect Job lifecycle',run(payload=>Promise.resolve(this.inspect(payload))),payload=>this.availability('processing.inspect',payload));
    registry.register('processing.retry',this.owner,'Retry as new Attempt',run(()=>this.retry()),payload=>this.availability('processing.retry',payload));
    registry.register('processing.requestCancel',this.owner,'Request cancellation',run(()=>this.requestCancel()),payload=>this.availability('processing.requestCancel',payload));
    registry.register('processing.validationHandoff',this.owner,'Request validation handoff',run(()=>this.validationHandoff()),payload=>this.availability('processing.validationHandoff',payload));
    render();
    queueMicrotask(async()=>{await this.restoreCreateIntent();await this.refresh();render();});
    return {owner:this.owner,collectionOwner:'CollectionTableMatrixPresentationCore',contextOwner:'ContextInspectorHost',render};
  }
}
export function createProcessingRuntimeAdapter(options={}){return new ProcessingRuntimeAdapter(options)}
