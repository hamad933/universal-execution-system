import {AuditProvenanceInteractionCore} from '../foundation/audit/provenance.js';
import {createReviewDecisionPresentationSnapshot} from '../foundation/review/decision.js';
import {assertGenuineReviewAuditConsumer} from '../foundation/review/family-admission.js';
import {CollectionTableMatrixPresentationCore,type CollectionTableMatrixDomainAdapter} from '../foundation/collection/table-matrix.js';

const now=()=>new Date().toISOString();
async function digest(text){
  if(!globalThis.crypto?.subtle)throw Error('VALIDATION_SHA256_PROVIDER_UNAVAILABLE');
  const bytes=new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(text))));
  return Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
}
const sha256Like=(value)=>/^[a-f0-9]{64}$/i.test(String(value||''));
const text=(value)=>String(value??'').trim();
export const VALIDATION_RULESET_IDENTITY=Object.freeze({id:'CEP_VALIDATION_RULESET_JSON_ARTIFACT',revision:'1',digest:'914d16ced1e6bd4be1c4904fd9442696b6e8da854840bf9a6bccd918a8e69cd3'});
export const VALIDATION_VALIDATOR_IDENTITY=Object.freeze({id:'CEP_BOUNDED_JSON_VALIDATOR',version:'1',digest:'3241a6e0e1eefb290cd07467a844baaed229511365afc5f617c13563e77d4d54'});

function normalizedIdentity(parsed){
  const ruleset=parsed?.ruleset||{},validator=parsed?.validator||{};
  return {artifact:{ref:text(parsed?.artifactRef),digest:text(parsed?.artifactDigest),version:text(parsed?.artifactVersion??parsed?.sourceRevision)},ruleset:{id:text(ruleset.id??parsed?.rulesetId),revision:text(ruleset.revision??parsed?.rulesetRevision),digest:text(ruleset.digest??parsed?.rulesetDigest)},validator:{id:text(validator.id??parsed?.validatorId),version:text(validator.version??parsed?.validatorVersion),digest:text(validator.digest??parsed?.validatorDigest)}};
}
function sameIdentity(left,right){return !!left&&!!right&&left.artifact.ref===right.artifact.ref&&left.artifact.digest===right.artifact.digest&&left.artifact.version===right.artifact.version&&left.ruleset.id===right.ruleset.id&&left.ruleset.revision===right.ruleset.revision&&left.ruleset.digest===right.ruleset.digest&&left.validator.id===right.validator.id&&left.validator.version===right.validator.version&&left.validator.digest===right.validator.digest;}

export function createValidationConsumerAdapter(){
  const consumerInput=Object.freeze({surface:'validation',routeKind:'PRODUCT',consumerKind:'GENUINE_REAL_PRODUCT',domainImplementation:'REAL_PRODUCT_COMPOSITION',proofConsumer:true,synthetic:false,fixture:false,contractOnly:false,profileUse:'READ_ONLY_EVIDENCE_NOT_PROOF'});
  const consumer=assertGenuineReviewAuditConsumer(consumerInput);
  const state={sequence:0,runs:[],processing:false,last:null,storageReceipt:null as any,storageError:null as string|null};
  const activeRuns=new Set<string>();
  const findingsAdapter:CollectionTableMatrixDomainAdapter<any>={adapterId:'validation.technical-findings',rows:()=>state.last?.technicalFindings||[],rowId:r=>r.id,rowLabel:r=>r.message,searchableText:r=>`${r.code} ${r.ruleId} ${r.message} ${r.locator||''}`,columns:[{id:'code',label:'Code',cell:r=>({text:r.code,direction:'ltr',tone:r.severity==='ERROR'?'danger':'warning'})},{id:'rule',label:'Rule',cell:r=>({text:r.ruleId,direction:'ltr'})},{id:'message',label:'Technical finding',cell:r=>({text:r.message,secondary:r.locator||'',direction:'auto'})}],actions:()=>[]};
  const collection=new CollectionTableMatrixPresentationCore(findingsAdapter);
  const provider={descriptor:()=>({providerId:'ValidationRunLedgerProvider',domainKind:'validation-run-ledger',schemaVersion:'1.1.0',authorityRef:'ValidationConsumerAdapter.runs',label:'Current validation run ledger'}),read:()=>{const observedAt=now(),entries=state.runs.flatMap(run=>[{id:`${run.requestId}:request`,label:`Validation request ${run.requestId}`,kind:'VALIDATION_REQUEST',timestamp:run.requestedAt,actorLabel:'Local product user',summary:`Artifact ${run.identity?.artifact?.ref||'unresolved'} · ${run.status}`,parentIds:[],correlationIds:[run.requestId],provenanceRefs:['ValidationConsumerAdapter.validate'],attributes:{inputDigest:run.inputDigest,status:run.status,artifactDigest:run.identity?.artifact?.digest||null,rulesetId:run.identity?.ruleset?.id||null,validatorId:run.identity?.validator?.id||null,formalReviewFinding:false}},...(run.resultId?[{id:`${run.resultId}:result`,label:`Validation result ${run.resultId}`,kind:'VALIDATION_RESULT',timestamp:run.completedAt,actorLabel:'ValidationConsumerAdapter',summary:`${run.status} · ${run.technicalFindings.length} technical finding(s)`,parentIds:[`${run.requestId}:request`],correlationIds:[run.requestId,run.resultId],provenanceRefs:['ValidationConsumerAdapter.validate'],attributes:{technicalFindingCount:run.technicalFindings.length,formalReviewFinding:false,decisionAuthority:false,acceptanceAuthority:false,identity:run.identity}}]:[])]);return {state:entries.length?'READY':'EMPTY',identity:{id:'validation-run-ledger',label:'Current validation run ledger',revision:String(state.sequence),correlationIds:state.last?[state.last.requestId]:[],provenanceRefs:['ValidationConsumerAdapter.runs']},entries,message:entries.length?'Validation request/result history from actual product runs.':'Run validation to create the first product record.',observedAt,freshness:{source:'CURRENT_PRODUCT_SESSION',observedAt,stale:false},truth:{technicalFindingIsFormalReviewFinding:false,formalReviewAuthority:false,acceptanceAuthority:false}}}};
  const provenance=new AuditProvenanceInteractionCore(provider);provenance.refresh();
  const addFinding=(run,ruleId,code,message,locator='')=>run.technicalFindings.push({id:`TF-${run.requestId}-${String(run.technicalFindings.length+1).padStart(2,'0')}`,ruleId,code,severity:'ERROR',message,locator,formalReviewFinding:false,formalReviewAuthority:false});
  const validate=async raw=>{
    const input=String(raw??''),requestId=`VR-${String(++state.sequence).padStart(4,'0')}`,resultId=`RES-${String(state.sequence).padStart(4,'0')}`,requestedAt=now();activeRuns.add(requestId);state.processing=true;
    const run:any={requestId,resultId,requestedAt,completedAt:null,inputDigest:null,inputDigestAlgorithm:'SHA-256',rawInput:input,sourceBinding:'DECLARED_INPUT_ONLY__NOT_PROVIDER_ATTESTED',identity:null,status:'RUNNING',technicalFindings:[],evaluatedRules:['JSON_PARSE'],limitations:['Technical validation only','No admission/review/mastery authority','ArtifactRef and artifactDigest are caller declarations, not verified provider provenance']};
    state.runs.push(run);state.last=run;state.storageReceipt=null;state.storageError=null;provenance.refresh();await Promise.resolve();
    try{
    run.inputDigest=await digest(input);
    let parsed=null,parseFailed=false;
    try{parsed=JSON.parse(input)}catch{parseFailed=true;addFinding(run,'JSON_PARSE','INVALID_JSON','Input must be valid JSON.','$')}
    if(!parseFailed&&parsed&&typeof parsed==='object'&&!Array.isArray(parsed)){
      /* Every rule this run actually evaluated is recorded so the projection never reports an
         unchecked rule as PASS (truthful findings only — never a fabricated result). */
      run.evaluatedRules.push('ROOT_OBJECT_REQUIRED','ARTIFACT_REF_REQUIRED','ARTIFACT_DIGEST_REQUIRED','RULESET_IDENTITY_REQUIRED','VALIDATOR_IDENTITY_REQUIRED');
      run.identity=normalizedIdentity(parsed);
      if(!run.identity.artifact.ref)addFinding(run,'ARTIFACT_REF_REQUIRED','ARTIFACT_REF_MISSING','artifactRef is required.','$.artifactRef');
      if(!sha256Like(run.identity.artifact.digest))addFinding(run,'ARTIFACT_DIGEST_REQUIRED','ARTIFACT_DIGEST_MISSING','artifactDigest must be an exact SHA-256 identity.','$.artifactDigest');
      if(!run.identity.ruleset.id||!run.identity.ruleset.revision||!sha256Like(run.identity.ruleset.digest))addFinding(run,'RULESET_IDENTITY_REQUIRED','RULESET_IDENTITY_MISSING','Exact ruleset id/revision/digest are required.','$.ruleset');
      if(!run.identity.validator.id||!run.identity.validator.version||!sha256Like(run.identity.validator.digest))addFinding(run,'VALIDATOR_IDENTITY_REQUIRED','VALIDATOR_IDENTITY_MISSING','Exact validator id/version/digest are required.','$.validator');
      const validatorWellFormed=!!(run.identity.validator.id&&run.identity.validator.version&&sha256Like(run.identity.validator.digest));
      const rulesetWellFormed=!!(run.identity.ruleset.id&&run.identity.ruleset.revision&&sha256Like(run.identity.ruleset.digest));
      const validatorAvailable=run.identity.validator.id===VALIDATION_VALIDATOR_IDENTITY.id&&run.identity.validator.version===VALIDATION_VALIDATOR_IDENTITY.version&&run.identity.validator.digest===VALIDATION_VALIDATOR_IDENTITY.digest;
      const rulesetAvailable=run.identity.ruleset.id===VALIDATION_RULESET_IDENTITY.id&&run.identity.ruleset.revision===VALIDATION_RULESET_IDENTITY.revision&&run.identity.ruleset.digest===VALIDATION_RULESET_IDENTITY.digest;
      if(validatorWellFormed){run.evaluatedRules.push('VALIDATOR_UNAVAILABLE');if(!validatorAvailable)addFinding(run,'VALIDATOR_UNAVAILABLE','VALIDATOR_UNAVAILABLE','Declared validator identity is unavailable in this bounded local consumer.','$.validator');}
      if(rulesetWellFormed){run.evaluatedRules.push('RULESET_UNAVAILABLE');if(!rulesetAvailable)addFinding(run,'RULESET_UNAVAILABLE','RULESET_UNAVAILABLE','Declared ruleset identity is unavailable in this bounded local consumer.','$.ruleset');}
      if(validatorAvailable&&rulesetAvailable){
        run.evaluatedRules.push('PAYLOAD_OBJECT_REQUIRED','VALIDATOR_EXCEPTION');
        if(!('payload' in parsed)||typeof parsed.payload!=='object'||parsed.payload===null||Array.isArray(parsed.payload))
          addFinding(run,'PAYLOAD_OBJECT_REQUIRED','PAYLOAD_INVALID','payload must be a JSON object for this exact ruleset.','$.payload');
      }
      // Caller-supplied bytes are checked when present, but can never impersonate a trusted
      // artifact/provider. The source version remains part of the exact comparison identity.
      if(Object.prototype.hasOwnProperty.call(parsed,'artifactBytes')){
        run.evaluatedRules.push('ARTIFACT_BYTES_DIGEST_MATCH');
        if(typeof parsed.artifactBytes!=='string'||(await digest(parsed.artifactBytes))!==run.identity.artifact.digest.toLowerCase())
          addFinding(run,'ARTIFACT_BYTES_DIGEST_MATCH','ARTIFACT_BYTES_DIGEST_MISMATCH','artifactBytes do not match declared artifactDigest.','$.artifactBytes');
        else run.sourceBinding='CALLER_BYTES_SHA256_MATCH__NOT_PROVIDER_ATTESTED';
      }
      const unavailable=run.technicalFindings.some(f=>f.code==='VALIDATOR_UNAVAILABLE'||f.code==='VALIDATOR_IDENTITY_MISSING'||f.code==='RULESET_UNAVAILABLE'||f.code==='RULESET_IDENTITY_MISSING');
      run.status=unavailable?'UNAVAILABLE':run.technicalFindings.length?'TECHNICALLY_INVALID':'TECHNICALLY_VALID';
    }else if(!parseFailed){run.evaluatedRules.push('ROOT_OBJECT_REQUIRED');addFinding(run,'ROOT_OBJECT_REQUIRED','ROOT_NOT_OBJECT','Validation input must be a JSON object.','$');run.status='TECHNICALLY_INVALID';}
    else run.status='TECHNICALLY_INVALID';
    }catch(error){
      /* A validator exception is ERROR — distinct from schema nonconformance, and never a run
         left RUNNING forever with processing wedged true (which would silently deny re-validation). */
      const detail=error&&typeof error==='object'&&(error as any).message?String((error as any).message):String(error);
      run.evaluatedRules.push('VALIDATOR_EXCEPTION');addFinding(run,'VALIDATOR_EXCEPTION','VALIDATOR_ERROR',`Validator exception: ${detail}`,'$');run.status='ERROR';
    }finally{
      run.completedAt=now();activeRuns.delete(requestId);state.processing=activeRuns.size>0;if(state.last?.requestId===requestId)state.last=run;provenance.refresh();
    }
    return structuredClone(run);
  };
  const resolveRun=(resultId)=>{if(!resultId)return state.last;const matches=state.runs.filter(run=>run.resultId===resultId||run.requestId===resultId);if(matches.length>1)throw Error('VALIDATION_AMBIGUOUS_HISTORICAL_RESULT_ID');return matches[0]||null;};
  const inspect=({resultId,currentIdentity,currentInputRaw}:any={})=>{
    const run=resolveRun(resultId);if(!run)return {ok:false,code:'VALIDATION_RESULT_NOT_FOUND'};
    const current=currentIdentity?normalizedIdentity(currentIdentity):null;
    /* A run whose identity never resolved cannot be compared with any current artifact: reporting it
       as STALE would be a fabricated comparison. Only an actually-resolved identity can mismatch. */
    const currentMatches=current&&run.identity?sameIdentity(run.identity,current):null;
    const rawCompared=typeof currentInputRaw==='string'&&typeof run.rawInput==='string';
    const rawChanged=rawCompared&&currentInputRaw!==run.rawInput;
    const rawUnknown=typeof currentInputRaw==='string'&&!rawCompared;
    const isStale=rawChanged||currentMatches===false;
    const identityComparison=rawUnknown?'HISTORICAL_INPUT_UNVERIFIED':rawChanged?'INPUT_CHANGED':!current?'NOT_REQUESTED':!run.identity?'UNRESOLVED_RUN_IDENTITY':currentMatches===false?'MISMATCH':'MATCH';
    return {ok:true,code:isStale?'STALE_FOR_CURRENT_ARTIFACT':rawUnknown?'VALIDATION_SOURCE_UNVERIFIED':'VALIDATION_RESULT',identityComparison,result:structuredClone(run),currentIdentityMatches:currentMatches,inputSnapshotMatches:rawCompared?!rawChanged:null,acceptance:null,formalReviewFinding:false,formalReviewAuthority:false,limitations:[...run.limitations]};
  };
  const findings=({resultId}:any={})=>{const run=resolveRun(resultId);if(!run)return {ok:false,code:'VALIDATION_RESULT_NOT_FOUND',technicalFindings:[]};return {ok:true,code:'TECHNICAL_FINDINGS',resultId:run.resultId,technicalFindings:structuredClone(run.technicalFindings),formalReviewFindings:[],formalReviewAuthority:false};};
  const reviewSnapshot=()=>{const run=state.last;const presentation=createReviewDecisionPresentationSnapshot({id:'validation-review-boundary',title:'Validation review boundary',summary:'Technical validation results remain TechnicalFindings and are never promoted into W04 formal Review Findings by this surface.',state:'READ_ONLY',stateLabel:'Read only',stateMessage:run?`${run.status} · ${run.technicalFindings.length} TechnicalFinding(s)`:'No validation run yet.',direction:'auto',locale:'en',labels:{family:'Validation inspection',criteria:'Criteria',findings:'Formal review findings',decision:'Decision',supersession:'Supersession',unavailable:'Unavailable'},criteria:[{id:'technical-result',label:'Technical validation result',detail:run?`${run.status}; request digest ${run.inputDigest}`:'No run yet.',badge:run?.status||'Empty',tone:run?.status==='TECHNICALLY_INVALID'?'critical':run?.status==='UNAVAILABLE'?'attention':'info'},{id:'boundary',label:'TechnicalFinding ≠ W04 Review Finding',detail:'The shared review projection receives zero formal findings. Any future transformation requires separate governed W04 authority.',badge:'Enforced',tone:'attention'}],findings:[],decision:null,supersession:null,sourceNote:'ReviewDecisionPresentationOwner is presentation-only here and exposes no approve/reject/supersede mutation.'});return Object.freeze({...presentation,findings:[]})};
  return {consumerInput,consumer,state,provider,provenance,collection,validate,inspect,findings,reviewSnapshot,refresh:()=>provenance.refresh(),truth:()=>Object.freeze({surface:'validation',realProductConsumer:true,runCount:state.runs.length,processing:state.processing,technicalFindingCount:state.last?.technicalFindings.length||0,technicalFindingConvertedToFormalReviewFinding:false,formalReviewAuthority:false,acceptanceAuthority:false,profileUsedAsProof:false,exactArtifactRulesetValidatorIdentity:true})};
}
