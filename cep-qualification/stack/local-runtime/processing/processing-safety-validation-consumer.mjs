import {createHash,randomUUID} from 'node:crypto';

const normalize=value=>Array.isArray(value)?value.map(normalize):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalize(value[key])])):value;
const json=value=>JSON.stringify(normalize(value));
const sha256=value=>createHash('sha256').update(value).digest('hex');

/** Executable CEP-owned Processing validation, not a caller-supplied ACK or formal Review. */
export class ProcessingSafetyValidationConsumer{
  id='processing-safety-validator';
  validate({handoff,job,attempt}){
    if(!handoff||!job||!attempt||handoff.jobId!==job.jobId||job.currentAttemptId!==attempt.attemptId||
       attempt.jobId!==job.jobId||job.state!=='COMPLETED'||attempt.state!=='SUCCEEDED'||
       job.taskKind!=='SHA256_JSON'||!attempt.providerEvidence?.evidence?.actualProviderExecution||
       attempt.providerEvidence?.taskKind!=='SHA256_JSON'||
       typeof attempt.providerEvidence?.providerRunId!=='string'||!attempt.providerEvidence.providerRunId){
      return {ok:false,code:'PROCESSING_VALIDATION_SOURCE_NOT_VERIFIED'};
    }
    const input=json(job.input),output=attempt.providerEvidence.output;
    const valid=job.inputDigest===sha256(input)&&
      output?.sha256===sha256(input)&&output?.bytes===Buffer.byteLength(input)&&
      job.outputDigest===sha256(json(output))&&
      attempt.providerEvidence.correlationId===job.correlationId;
    return {ok:true,consumerId:this.id,executionId:'processing-validation-'+randomUUID(),
      handoffId:handoff.handoffId,jobId:job.jobId,attemptId:attempt.attemptId,
      correlationId:job.correlationId,inputDigest:job.inputDigest,outputDigest:job.outputDigest,
      observedProviderRunId:attempt.providerEvidence.providerRunId,
      result:valid?'TECHNICALLY_VALID':'TECHNICALLY_INVALID',valid,
      realExecution:true,scope:'PROCESSING_SHA256_JSON_TECHNICAL_VALIDATION_ONLY',
      formalReviewFinding:false,formalReviewAuthority:false};
  }
}
