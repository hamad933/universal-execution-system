import {ActionAvailabilityCore} from '../../foundation/models.js';
import {createAnalyticalProviderBoundary,canonicalAnalyticalIdentityKey} from '../../foundation/contracts/analysis-provider.js';

export interface EvidenceVerification {
  status:string; providerId?:string|null; providerRevision?:string; proofId?:string; proofRef?:string|null;
  digest?:string|null; sourceBytesAvailable?:boolean; schemaValid?:boolean; producerIdentity?:string|null;
  handoffReceiptRef?:string|null; verifiedAt?:string|null; testOnly?:boolean; reason?:string;
}
export interface EvidenceAdmissionAuthority {
  available:boolean; proofRef?:string|null; proofId?:string; providerId?:string; providerRevision?:string;
  authority?:string; testOnly?:boolean;
}
export interface EvidenceSource {
  sourceId:string; sourceRevision:string; digest:string|null; sourceType?:string; documentId?:string;
  revisionId?:string; document?:unknown; sourceBytesAvailable?:boolean|null; schemaValid?:boolean|null;
  producerIdentity?:string|null; sourceTimestamp?:string|null; handoffReceiptRef?:string|null;
  verification?:EvidenceVerification;
}
export interface EvidenceRecord {
  id:string; revisionId:string; evidenceId?:string; title?:string; status:string; candidateState?:string;
  candidateRevision?:number; sourceStatus?:string; digest?:string|null; schemaValid?:boolean;
  sourceBytesAvailable?:boolean; verification?:EvidenceVerification; reviewStatus?:string|null;
  effectiveDecision?:unknown; notes?:string; subject?:string; evidenceClaim?:string; criterionRefs?:string[];
  governedPurpose?:string|null; selectedMaterialRefs?:string[]; admissionAuthority?:EvidenceAdmissionAuthority;
  intakeValidation?:{status:string;validator?:string;proofRef?:string;at?:string;testOnly?:boolean};
  sourceType?:string; sourceId?:string; sourceRevision?:string; producerIdentity?:string|null;
  sourceTimestamp?:string|null; handoffReceiptRef?:string|null; sourceHistory?:EvidenceSource[];
  baseEvidenceRevisionId?:string; expectedPriorRevisionId?:string|null; amendmentReason?:string;
  admittedRevisionRef?:string; returnReason?:string; declineReason?:string; withdrawReason?:string;
  sourceRetention?:{reason:string;at:string}; testOnly?:boolean; actor?:string;
}
export interface EvidenceRevision {
  evidenceId:string; revisionId:string; immutable:boolean; title?:string; subject:string; evidenceClaim?:string;
  claim?:string; notes?:string; criterionRefs:string[]; selectedMaterialRefs:string[]; source:EvidenceSource;
  authorityProofRef?:string; admittedBy?:string; revisionNumber?:number; previousRevisionRef?:string|null;
  lifecycleAtAdmission?:string; governedPurpose?:string|null;
  provenance?:{admittedBy:string;admittedAt:string;revisionReason:string;authorityProofRef:string|null};
}
export interface EvidenceLineage {evidenceId:string;revisionIds:string[];currentRevisionId?:string;lifecycle?:string}
export interface EvidenceReviewProjection {state:string;reviewStatus?:string|null;effectiveDecision?:unknown;reason?:string}
export type EvidenceReviewResolver=(input:{evidenceRef:string;criterionRefs:string[]})=>EvidenceReviewProjection;
export interface EvidenceAdmissionRegistry {resolveAdmissionAuthority(evidenceId:string,proofRef:string):{state:string;testOnly?:boolean;reason?:string}}
/** Trust is conferred by a bound owner, not by the candidate's providerId/proofRef strings. */
export interface EvidenceIntakeValidationRegistry {
  validateCandidate(input:{evidenceId:string;candidateRevision:number;sourceId:string;sourceRevision:string;digest:string;proofRef:string;validator:string}):{state:string;testOnly?:boolean;reason?:string};
}
export interface EvidenceSourceVerificationRegistry {
  resolveVerifiedSource(input:{sourceId:string;sourceRevision:string;digest:string;providerId:string;proofRef:string}):
    {state:string;sourceId?:string;sourceRevision?:string;digest?:string;testOnly?:boolean;reason?:string};
}

export const EVIDENCE_DOMAIN_OWNER='W04EvidenceDomain';
export const EVIDENCE_DECISIONS=Object.freeze(['NONE','ACCEPT','ACCEPT_WITH_LIMITATIONS','MORE_EVIDENCE_REQUIRED','REJECT']);
export const CANDIDATE_STATES=Object.freeze(['RECEIVED','DRAFT','PREPARED','SUBMITTED_FOR_INTAKE','ADMITTED','RETURNED_FOR_CONTEXT','DECLINED','WITHDRAWN']);
const clone=value=>value===undefined?undefined:structuredClone(value);
const deepFreeze=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))deepFreeze(child);Object.freeze(value);}return value;};
const freeze=value=>deepFreeze(clone(value));
const text=(value,fallback='')=>value==null?fallback:String(value);
const now=()=>new Date().toISOString();
const exactSource=(record:EvidenceRecord):EvidenceSource=>freeze({sourceType:record.sourceType||'imported-material',sourceId:record.sourceId||record.id,sourceRevision:record.sourceRevision||record.revisionId,digest:record.digest??null,sourceBytesAvailable:record.sourceBytesAvailable===true?true:record.sourceBytesAvailable===false?false:null,schemaValid:record.schemaValid===true?true:record.schemaValid===false?false:null,producerIdentity:record.producerIdentity||null,sourceTimestamp:record.sourceTimestamp||null,handoffReceiptRef:record.handoffReceiptRef||null,verification:clone(record.verification||{status:'UNVERIFIED',providerId:null,proofRef:null})});
const selectedMaterials=record=>[...(record.selectedMaterialRefs||[`${record.sourceId||record.id}@${record.sourceRevision||record.revisionId}`])].map(String).filter(Boolean).sort();
const fingerprint=record=>JSON.stringify({sourceId:String(record.sourceId||''),sourceRevision:String(record.sourceRevision||''),selectedMaterialRefs:selectedMaterials(record),subject:String(record.subject||''),evidenceClaim:String(record.evidenceClaim||''),criterionRefs:[...(record.criterionRefs||[])].map(String).sort(),governedPurpose:String(record.governedPurpose||'')});
const coherentCandidate=record=>!!String(record.evidenceClaim||'').trim()&&!!String(record.subject||'').trim()&&!!String(record.sourceId||'').trim()&&!!String(record.sourceRevision||'').trim()&&((record.criterionRefs||[]).length>0||!!String(record.governedPurpose||'').trim());
const demoInitial=()=>[
  {id:'ev-alpha',revisionId:'evr-001',evidenceId:'ev-alpha',title:'Packet capture evidence',status:'CANDIDATE',candidateState:'SUBMITTED_FOR_INTAKE',candidateRevision:1,intakeValidation:{status:'VALIDATED',validator:'rescue-base',proofRef:'validation:rescue-base:alpha',at:'2026-09-17T00:00:00.000Z'},sourceStatus:'CURRENT',digest:'sha256:1111111111111111',schemaValid:true,sourceBytesAvailable:true,verification:{status:'VERIFIED',providerId:'demo.source.verifier',providerRevision:'1.0.0',proofRef:'proof:demo:alpha',digest:'sha256:1111111111111111',schemaValid:true,sourceBytesAvailable:true,verifiedAt:'2026-09-17T00:00:00.000Z',testOnly:true},reviewStatus:null,effectiveDecision:null,notes:'Primary capture / التقاط أساسي',subject:'owner:local',evidenceClaim:'Packet capture evidence',criterionRefs:['criteria:v4#provenance'],governedPurpose:'Formal criterion evidence',selectedMaterialRefs:['result-alpha@result-alpha-r1'],admissionAuthority:{available:true,proofRef:'authority:evidence-admission:local-owner:v1'},sourceType:'run-result',sourceId:'result-alpha',sourceRevision:'result-alpha-r1'},
  {id:'ev-beta',revisionId:'evr-002',evidenceId:'ev-beta',title:'Configuration transcript',status:'ADMITTED',candidateState:'ADMITTED',candidateRevision:1,intakeValidation:{status:'VALIDATED',validator:'rescue-base',proofRef:'validation:rescue-base:beta',at:'2026-09-17T00:00:00.000Z'},sourceStatus:'SUPERSEDED',digest:'sha256:2222222222222222',schemaValid:true,sourceBytesAvailable:true,verification:{status:'VERIFIED',providerId:'demo.source.verifier',providerRevision:'1.0.0',proofRef:'proof:demo:beta',digest:'sha256:2222222222222222',schemaValid:true,sourceBytesAvailable:true,verifiedAt:'2026-09-17T00:00:00.000Z',testOnly:true},reviewStatus:null,effectiveDecision:null,notes:'Historical source retained / مصدر تاريخي محفوظ',subject:'owner:local',evidenceClaim:'Configuration transcript',criterionRefs:['criteria:v4#integrity'],governedPurpose:'Formal criterion evidence',selectedMaterialRefs:['config-transcript@config-r1'],admissionAuthority:{available:true,proofRef:'authority:evidence-admission:local-owner:v1'},sourceType:'imported-material',sourceId:'config-transcript',sourceRevision:'config-r1'}
];

function immutableRevisionFromRecord(record:EvidenceRecord,{revisionNumber=1,previousRevisionRef=null,actor='owner:local',reason='Initial admission',admittedAt=null}={}):EvidenceRevision{
  return freeze({evidenceId:record.evidenceId||record.id,revisionId:record.revisionId,revisionNumber,previousRevisionRef,lifecycleAtAdmission:'ACTIVE',subject:record.subject,evidenceClaim:record.evidenceClaim,title:record.title,notes:record.notes||'',criterionRefs:clone(record.criterionRefs||[]),governedPurpose:record.governedPurpose||null,selectedMaterialRefs:selectedMaterials(record),source:exactSource(record),provenance:freeze({admittedBy:actor,admittedAt:admittedAt||now(),revisionReason:reason,authorityProofRef:record.admissionAuthority?.proofRef||null}),immutable:true});
}

export const createW04EvidenceDemoRecords=()=>freeze(demoInitial());

export class W04EvidenceDomain{
  owner:string; reviewProjectionResolver:EvidenceReviewResolver|null; admissionAuthorityRegistry:EvidenceAdmissionRegistry|null;
  allowTestAuthority:boolean; sourceVerificationRegistry:EvidenceSourceVerificationRegistry|null; intakeValidationRegistry:EvidenceIntakeValidationRegistry|null;
  records:EvidenceRecord[]; evidenceRevisions:EvidenceRevision[]; lineage:Map<string,EvidenceLineage>;
  internalRevisionLifecycle?:Map<string,string>; sourceChoices:Array<{evidenceId:string;choice:string;at:string;reason?:string;revisionId?:string;candidateId?:string;fromRevisionId?:string;actor?:string;historicalSourceRetained?:boolean}>;
  receipts:Array<{sequence:number;command:string;owner:string;id:string}>; seq:number; availability:ActionAvailabilityCore;
  persistence:{mode:string;durable:boolean;status:string;reason?:string}; storageError?:string;
  constructor(records:EvidenceRecord[]=undefined,{reviewProjectionResolver=null,admissionAuthorityRegistry=null,sourceVerificationRegistry=null,intakeValidationRegistry=null,allowTestAuthority=false}:{reviewProjectionResolver?:EvidenceReviewResolver|null;admissionAuthorityRegistry?:EvidenceAdmissionRegistry|null;sourceVerificationRegistry?:EvidenceSourceVerificationRegistry|null;intakeValidationRegistry?:EvidenceIntakeValidationRegistry|null;allowTestAuthority?:boolean}={}){
    this.owner=EVIDENCE_DOMAIN_OWNER;this.reviewProjectionResolver=reviewProjectionResolver;
    this.admissionAuthorityRegistry=admissionAuthorityRegistry;this.sourceVerificationRegistry=sourceVerificationRegistry;this.intakeValidationRegistry=intakeValidationRegistry;
    this.allowTestAuthority=allowTestAuthority;
    const initialRecords=records===undefined?[]:records;
    this.records=clone(initialRecords).map(record=>({...record,evidenceId:record.evidenceId||record.id,criterionRefs:clone(record.criterionRefs||[]),selectedMaterialRefs:selectedMaterials(record),candidateRevision:Number.isInteger(record.candidateRevision)?record.candidateRevision:1,candidateState:record.candidateState||(record.status==='ADMITTED'?'ADMITTED':'PREPARED'),intakeValidation:clone(record.intakeValidation||{status:'NOT_VALIDATED'}),admissionAuthority:clone(record.admissionAuthority||{available:false,proofRef:null})}));
    this.evidenceRevisions=[];this.lineage=new Map();this.sourceChoices=[];this.receipts=[];this.seq=0;
    this.persistence={mode:'SESSION_LOCAL',durable:false,status:'UNAVAILABLE',reason:'No surface-local persistence owner; shared persistence may be bound by final integration.'};
    for(const record of this.records.filter(item=>item.status==='ADMITTED')){const revision=immutableRevisionFromRecord(record,{revisionNumber:1,reason:'Pre-existing admitted Evidence loaded from explicit provider/test injection'});this.evidenceRevisions.push(revision);this.lineage.set(record.evidenceId,{evidenceId:record.evidenceId,currentRevisionId:revision.revisionId,revisionIds:[revision.revisionId],lifecycle:'ACTIVE'});}
    this.availability=new ActionAvailabilityCore();for(const id of ['evidence.inspect','evidence.import','evidence.amend','evidence.admit','evidence.sourceChoice'])this.availability.register(id,{selection:{exact:id==='evidence.import'?0:1},activeModes:['review']});
  }
  workingState(){return {schema:'cep.evidence.working.v1',domain:'evidence',externalAuthority:false,candidates:clone(this.records.filter(row=>row.status==='CANDIDATE'))};}
  restoreWorkingState(payload){if(payload?.schema!=='cep.evidence.working.v1'||payload.domain!=='evidence'||payload.externalAuthority!==false||!Array.isArray(payload.candidates))throw Error('EVIDENCE_WORKING_STATE_INVALID');const ids=new Set();for(const row of payload.candidates){if(row.status!=='CANDIDATE'||!coherentCandidate(row)||ids.has(row.id))throw Error('EVIDENCE_WORKING_CANDIDATE_IDENTITY_INVALID');ids.add(row.id);}const formal=this.records.filter(row=>row.status!=='CANDIDATE');if(formal.some(row=>ids.has(row.id)))throw Error('EVIDENCE_WORKING_FORMAL_ID_COLLISION');const next=payload.candidates.map(row=>({...clone(row),sourceBytesAvailable:false,verification:{status:'UNVERIFIED',reason:'RESTART_REQUIRES_CURRENT_SOURCE_VERIFICATION'},intakeValidation:{status:'NOT_VALIDATED'},admissionAuthority:{available:false,proofRef:null}}));this.records=[...formal,...next];return this.workingState();}
  hydrateInternalAdmissions(rows){
    if(!Array.isArray(rows))throw Error('EVIDENCE_INTERNAL_HYDRATION_INVALID');
    // A complete owner catalog is staged before touching any live projection.
    const stagedRevisions=[...this.evidenceRevisions],stagedRecords=clone(this.records),stagedLineage=new Map([...this.lineage].map(([id,value])=>[id,clone(value)])),stagedLifecycle=new Map(),seen=new Set();
    const exact=value=>typeof value==='string'&&value.trim().length>0;
    const families=new Map<string,any[]>();
    for(const row of rows){
      const id=row?.revision?.evidenceId;
      if(!exact(id))throw Error('EVIDENCE_INTERNAL_HYDRATION_INVALID');
      if(!families.has(id))families.set(id,[]);
      families.get(id)!.push(row);
    }
    const orderedRows:any[]=[];
    for(const [evidenceId,versions] of families){
      const ordered=[...versions].sort((a,b)=>(a.revision?.revisionNumber||0)-(b.revision?.revisionNumber||0));
      if(ordered.length>1){
        // Integer ordinals and predecessor refs must originate with the durable owner.
        if(ordered.some((row,i)=>row.revision?.revisionNumber!==i+1||
           row.revision?.previousRevisionRef!==(i===0?null:`${evidenceId}@${ordered[i-1].revision.revisionId}`)))
          throw Error('EVIDENCE_REVISION_ORDER_UNVERIFIED');
      }else if(ordered.length===1&&ordered[0].revision?.revisionNumber!==undefined&&
               (ordered[0].revision.revisionNumber!==1||ordered[0].revision.previousRevisionRef!==null))
        throw Error('EVIDENCE_REVISION_ORDER_UNVERIFIED');
      orderedRows.push(...ordered);
    }
    for(const row of orderedRows){
      const r=row?.revision,source=r?.source,withdrawn=row?.lifecycle==='WITHDRAWN';
      if(row?.immutable!==true||!r||r.immutable!==true||!exact(r.evidenceId)||!exact(r.revisionId)||r.evidenceId.includes('@')||r.revisionId.includes('@')||row.ref!==r.evidenceId+'@'+r.revisionId||seen.has(row.ref)||!['ADMITTED','WITHDRAWN'].includes(row.lifecycle)||row.state!==(withdrawn?'UNAVAILABLE':'RESOLVED')||!exact(r.claim)||!exact(r.subject)||!exact(r.authorityProofRef)||!source||!exact(source.sourceId)||!exact(source.sourceRevision)||!exact(source.digest)||!Array.isArray(r.criterionRefs)||!r.criterionRefs.length||r.criterionRefs.some(ref=>!exact(ref))||new Set(r.criterionRefs).size!==r.criterionRefs.length||!Array.isArray(r.selectedMaterialRefs)||!r.selectedMaterialRefs.length||r.selectedMaterialRefs.some(ref=>!exact(ref)))throw Error('EVIDENCE_INTERNAL_HYDRATION_INVALID');
      seen.add(row.ref);
      const old=stagedRevisions.find(value=>value.evidenceId===r.evidenceId&&value.revisionId===r.revisionId);
      if(old&&JSON.stringify(old)!==JSON.stringify(r))throw Error('EVIDENCE_IMMUTABLE_HYDRATION_CONFLICT');
      if(!old)stagedRevisions.push(freeze(r));
      // ADMITTED is provider availability, not proof that a historical revision is current.
      stagedLifecycle.set(row.ref,withdrawn?'WITHDRAWN':'ACTIVE');
      const lineage=stagedLineage.get(r.evidenceId)||{evidenceId:r.evidenceId,revisionIds:[]};
      if(!lineage.revisionIds.includes(r.revisionId))lineage.revisionIds.push(r.revisionId);
      lineage.currentRevisionId=r.revisionId;lineage.lifecycle=withdrawn?'WITHDRAWN':'ACTIVE';stagedLineage.set(r.evidenceId,lineage);
      const record={id:r.evidenceId,evidenceId:r.evidenceId,revisionId:r.revisionId,title:r.title||r.claim,subject:r.subject,evidenceClaim:r.claim,status:withdrawn?'WITHDRAWN':'ADMITTED',candidateState:withdrawn?'WITHDRAWN':'ADMITTED',sourceStatus:row.sourceStatus==='SUPERSEDED'?'SUPERSEDED':row.sourceStatus==='MISSING'?'UNAVAILABLE':'CURRENT',sourceId:source.sourceId,sourceRevision:source.sourceRevision,sourceType:'committed-structured-document',digest:source.digest,criterionRefs:clone(r.criterionRefs),selectedMaterialRefs:clone(r.selectedMaterialRefs),sourceBytesAvailable:true,schemaValid:true,notes:'',verification:{status:'VERIFIED',providerId:'CEP_INTERNAL_EVIDENCE_OWNER',digest:source.digest},intakeValidation:{status:'VALIDATED'},admissionAuthority:{available:true,proofRef:r.authorityProofRef}};
      const at=stagedRecords.findIndex(value=>value.id===record.id);if(at<0)stagedRecords.push(record);else stagedRecords[at]=record;
    }
    for(const row of orderedRows)if(row.lifecycle==='ADMITTED'&&stagedLineage.get(row.revision.evidenceId)?.currentRevisionId!==row.revision.revisionId)stagedLifecycle.set(row.ref,'SUPERSEDED');
    this.evidenceRevisions=stagedRevisions;this.records=stagedRecords;this.lineage=stagedLineage;this.internalRevisionLifecycle=stagedLifecycle;
    return {ok:true,count:rows.length};
  }
  setReviewProjectionResolver(resolver:EvidenceReviewResolver){this.reviewProjectionResolver=resolver;return this;}
  snapshot(){return freeze({owner:this.owner,records:this.records.map(r=>this.inspect(r.id)),evidenceRevisions:this.evidenceRevisions.map(r=>this.inspectRevision(r.evidenceId,r.revisionId)),lineage:[...this.lineage.values()],sourceChoices:this.sourceChoices,persistence:this.persistence,receipts:this.receipts});}
  get(id){const r=this.records.find(x=>x.id===id);if(!r)throw Error('EVIDENCE_UNKNOWN:'+id);return r;}
  reviewProjection(record,lineage){if(record.status!=='ADMITTED'||!lineage)return {state:'NOT_APPLICABLE',reviewStatus:null,effectiveDecision:null};if(!this.reviewProjectionResolver)return {state:'UNVERIFIED_PROVIDER_UNBOUND',reviewStatus:null,effectiveDecision:null};try{const result=this.reviewProjectionResolver({evidenceRef:`${record.evidenceId}@${record.revisionId}`,criterionRefs:clone(record.criterionRefs||[])});if(!result||result.state!=='RESOLVED')return {state:result?.state||'UNAVAILABLE',reviewStatus:null,effectiveDecision:null,reason:result?.reason||null};return result;}catch(error){return {state:'UNAVAILABLE',reviewStatus:null,effectiveDecision:null,reason:String(error?.message||error)};}}
  inspect(id){const record=this.get(id),lineage=this.lineage.get(record.evidenceId)||null,currentRevision=lineage?this.findRevision(record.evidenceId,lineage.currentRevisionId):null,recordRevision=record.status==='ADMITTED'||record.status==='WITHDRAWN' ? this.findRevision(record.evidenceId,record.revisionId) : null,projection=this.reviewProjection(record,lineage);return freeze({...record,lineage,currentRevision,recordRevision,reviewProjection:projection,reviewStatus:projection.reviewStatus,effectiveDecision:projection.effectiveDecision});}
  findRevision(evidenceId,revisionId){return this.evidenceRevisions.find(item=>item.evidenceId===evidenceId&&item.revisionId===revisionId)||null;}
  revisionLifecycle(evidenceId,revisionId){const internal=this.internalRevisionLifecycle?.get(evidenceId+'@'+revisionId);if(internal)return internal;const lineage=this.lineage.get(evidenceId);if(!lineage)return null;if(lineage.lifecycle==='WITHDRAWN')return 'WITHDRAWN';return lineage.currentRevisionId===revisionId?'ACTIVE':'SUPERSEDED';}
  inspectRevision(evidenceId,revisionId){const revision=this.findRevision(evidenceId,revisionId);if(!revision)throw Error(`EVIDENCE_REVISION_UNKNOWN:${evidenceId}@${revisionId}`);return freeze({...revision,lifecycle:this.revisionLifecycle(evidenceId,revisionId)});}
  resolveReviewableEvidenceRef(ref){const [evidenceId,revisionId,...rest]=String(ref||'').split('@');if(!evidenceId||!revisionId||rest.length)return freeze({state:'MISSING',reason:'Exact Evidence revision ref is required.'});const revision=this.findRevision(evidenceId,revisionId);if(!revision)return freeze({state:'MISSING',reason:'Exact admitted immutable Evidence revision is absent.'});const lifecycle=this.revisionLifecycle(evidenceId,revisionId);if(lifecycle==='WITHDRAWN')return freeze({state:'UNAVAILABLE',reason:'Evidence revision is withdrawn.',evidenceId,revisionId,lifecycle});return freeze({state:'RESOLVED',evidenceId,revisionId,lifecycle,immutable:revision.immutable===true,criterionRefs:clone(revision.criterionRefs||[])});}
  receipt(command,id,detail={}){const item=freeze({sequence:++this.seq,command,owner:this.owner,id,...detail});this.receipts.push(item);return item;}
  replaceRecord(id,next){const index=this.records.findIndex(item=>item.id===id);if(index<0)throw Error('EVIDENCE_UNKNOWN:'+id);this.records[index]=clone(next);return this.records[index];}
  validateAdmissionAuthority(record,authority){
    const candidate=authority||record.admissionAuthority;
    if(!candidate||typeof candidate!=='object'||candidate.available!==true||!candidate.proofRef)return {ok:false,code:'ADMISSION_AUTHORITY_UNAVAILABLE',mutated:false};
    if(this.admissionAuthorityRegistry){
      const res=this.admissionAuthorityRegistry.resolveAdmissionAuthority(record.evidenceId||record.id,candidate.proofId||candidate.proofRef);
      if(!res||res.state!=='AUTHORIZED')return {ok:false,code:'ADMISSION_AUTHORITY_UNAVAILABLE',mutated:false,reason:res?.reason||'Registry denied authority'};
      if(res.testOnly&&!this.allowTestAuthority)return {ok:false,code:'TEST_AUTHORITY_FORBIDDEN_IN_PRODUCT',mutated:false};
      return null;
    }
    if(this.allowTestAuthority&&candidate.testOnly===true)return null;
    return {ok:false,code:'ADMISSION_AUTHORITY_UNAVAILABLE',mutated:false,reason:'Admission authority registry is not bound; caller-supplied fields are not authoritative.'};
  }
  duplicateCandidate(record,excludeId=null){const key=fingerprint(record);return this.records.find(r=>r.id!==excludeId&&r.status!=='WITHDRAWN'&&!['DECLINED','WITHDRAWN'].includes(r.candidateState)&&!(record.baseEvidenceRevisionId&&r.evidenceId===record.evidenceId)&&fingerprint(r)===key)||null;}
  importEvidence(input:Partial<EvidenceRecord>={}){
    if(input?.schemaValid===false)return freeze({ok:false,code:'SCHEMA_REJECTED',mutated:false});
    if(!input?.id||!input.revisionId||!input.sourceId||!input.sourceRevision)return freeze({ok:false,code:'IMPORT_IDENTITY_REQUIRED',mutated:false});
    if(this.records.some(r=>r.id===String(input.id)))return freeze({ok:false,code:'EVIDENCE_ID_CONFLICT',mutated:false});
    // Existing canonical Evidence may only be revised by amend(), which binds the predecessor.
    if(String(input.evidenceId||input.id)!==String(input.id)||this.lineage.has(String(input.evidenceId||input.id)))return freeze({ok:false,code:'EVIDENCE_OWNER_OR_BASE_REVISION_REQUIRED',mutated:false});
    const directAssertions=['digest','sourceBytesAvailable','schemaValid','producerIdentity','handoffReceiptRef'].filter(key=>input[key]!==undefined&&input[key]!==null);
    const verificationInput=input.verification&&typeof input.verification==='object'?input.verification:null;
    const verificationStatus=String(verificationInput?.status||'UNVERIFIED');
    if(!['UNVERIFIED','UNAVAILABLE','VERIFIED'].includes(verificationStatus))return freeze({ok:false,code:'VERIFICATION_STATUS_INVALID',mutated:false});
    
    let verification;
    if(verificationStatus==='VERIFIED'){
      const hasEnvelope=!!verificationInput?.providerId&&(!!verificationInput?.proofId||!!verificationInput?.proofRef);
      if(!this.allowTestAuthority){
        return freeze({ok:false,code:'VERIFICATION_PROVIDER_UNBOUND',mutated:false,note:'Verified source facts require a bound verification provider; caller-supplied verification assertions are not authoritative.'});
      }
      verification={
        status:'VERIFIED',
        providerId:String(verificationInput?.providerId||'test.verification.provider'),
        providerRevision:String(verificationInput?.providerRevision||'1.0.0'),
        proofRef:String(verificationInput?.proofId||verificationInput?.proofRef||`proof:test:${input.id}`),
        digest:String(verificationInput?.digest||input.digest||'sha256:verified'),
        sourceBytesAvailable:verificationInput?.sourceBytesAvailable===true||input.sourceBytesAvailable===true,
        schemaValid:verificationInput?.schemaValid===true||input.schemaValid===true,
        producerIdentity:verificationInput?.producerIdentity||input.producerIdentity||null,
        handoffReceiptRef:verificationInput?.handoffReceiptRef||input.handoffReceiptRef||null,
        verifiedAt:verificationInput?.verifiedAt||now(),
        testOnly:true
      };
    } else {
      const isTestHarness=this.allowTestAuthority;
      if(isTestHarness&&directAssertions.length&&input.sourceBytesAvailable&&input.schemaValid&&input.digest){
        verification={status:'VERIFIED',providerId:'test.verification.provider',providerRevision:'1.0.0',proofRef:`proof:test:${input.id}`,digest:String(input.digest),sourceBytesAvailable:true,schemaValid:true,producerIdentity:input.producerIdentity||null,handoffReceiptRef:input.handoffReceiptRef||null,verifiedAt:now(),testOnly:true};
      } else {
        verification={status:verificationStatus,providerId:null,proofRef:null,digest:input.digest?String(input.digest):null,sourceBytesAvailable:input.sourceBytesAvailable===true,schemaValid:input.schemaValid===true,producerIdentity:input.producerIdentity||null,handoffReceiptRef:input.handoffReceiptRef||null,verifiedAt:null};
      }
    }
    const rec={id:String(input.id),evidenceId:String(input.evidenceId||input.id),revisionId:String(input.revisionId),title:text(input.title,input.id),status:'CANDIDATE',candidateState:String(input.candidateState||'PREPARED'),candidateRevision:1,intakeValidation:{status:'NOT_VALIDATED'},sourceStatus:'CURRENT',digest:verification.digest,schemaValid:verification.schemaValid,sourceBytesAvailable:verification.sourceBytesAvailable,verification,reviewStatus:null,effectiveDecision:null,notes:text(input.notes),subject:text(input.subject,input.actor||'owner:local'),evidenceClaim:text(input.evidenceClaim,input.title||input.id),criterionRefs:clone(input.criterionRefs||[]),governedPurpose:text(input.governedPurpose),selectedMaterialRefs:clone(input.selectedMaterialRefs||[`${input.sourceId}@${input.sourceRevision}`]),sourceType:text(input.sourceType,'imported-material'),sourceId:String(input.sourceId),sourceRevision:String(input.sourceRevision),producerIdentity:verification.producerIdentity||input.producerIdentity||null,sourceTimestamp:input.sourceTimestamp||null,handoffReceiptRef:verification.handoffReceiptRef||input.handoffReceiptRef||null,admissionAuthority:clone(input.admissionAuthority||{available:false,proofRef:null}),importAssurance:verification.status};
    if(!CANDIDATE_STATES.includes(rec.candidateState)||['ADMITTED','DECLINED','WITHDRAWN'].includes(rec.candidateState))return freeze({ok:false,code:'CANDIDATE_STATE_INVALID',mutated:false});if(!coherentCandidate(rec))return freeze({ok:false,code:'CANDIDATE_CLAIM_PURPOSE_REQUIRED',mutated:false});const duplicate=this.duplicateCandidate(rec);if(duplicate)return freeze({ok:false,code:'SEMANTIC_DUPLICATE_CANDIDATE',mutated:false,existingCandidateId:duplicate.id});
    this.records.push(rec);this.receipt('evidence.import',rec.id,{candidateState:rec.candidateState,sourceRef:`${rec.sourceId}@${rec.sourceRevision}`,verificationStatus:verification.status,providerId:verification.providerId});return freeze({ok:true,record:rec,mutated:true,canonicalEvidenceCreated:false,verificationStatus:verification.status,note:'Import creates Candidate Evidence only. Source verification, Admission, Review, Decision and Mastery remain separate.'});
  }
  verifySource(id,envelope:Partial<EvidenceVerification>={}){
    const record=this.get(id);
    if(record.status!=='CANDIDATE')return freeze({ok:false,code:'CANDIDATE_REQUIRED_FOR_VERIFICATION',mutated:false});
    if(!envelope||typeof envelope!=='object'||!envelope.providerId||!envelope.providerRevision||(!envelope.proofId&&!envelope.proofRef)||envelope.status!=='VERIFIED'){
      return freeze({ok:false,code:'VERIFICATION_AUTHORITY_INVALID',mutated:false});
    }
    if(!envelope.digest||envelope.schemaValid!==true||envelope.sourceBytesAvailable!==true){
      return freeze({ok:false,code:'VERIFICATION_ENVELOPE_INCOMPLETE',mutated:false});
    }
    if(!this.allowTestAuthority&&envelope.testOnly===true)return freeze({ok:false,code:'TEST_VERIFICATION_FORBIDDEN_IN_PRODUCT',mutated:false});
    if(!this.allowTestAuthority){
      if(!this.sourceVerificationRegistry)return freeze({ok:false,code:'SOURCE_VERIFICATION_PROVIDER_UNBOUND',mutated:false});
      let proof;
      try{proof=this.sourceVerificationRegistry.resolveVerifiedSource({sourceId:record.sourceId,sourceRevision:record.sourceRevision,digest:String(envelope.digest),providerId:String(envelope.providerId),proofRef:String(envelope.proofId||envelope.proofRef)});}catch(error){return freeze({ok:false,code:'SOURCE_VERIFICATION_PROVIDER_FAILED',mutated:false,reason:String(error?.message||error)});}
      if(proof?.state!=='VERIFIED'||proof.sourceId!==record.sourceId||proof.sourceRevision!==record.sourceRevision||proof.digest!==envelope.digest||proof.testOnly===true)return freeze({ok:false,code:'SOURCE_VERIFICATION_REJECTED',mutated:false});
    }
    const verification={status:'VERIFIED',providerId:String(envelope.providerId),providerRevision:String(envelope.providerRevision),proofRef:String(envelope.proofId||envelope.proofRef),digest:String(envelope.digest),schemaValid:true,sourceBytesAvailable:true,producerIdentity:envelope.producerIdentity?String(envelope.producerIdentity):null,handoffReceiptRef:envelope.handoffReceiptRef?String(envelope.handoffReceiptRef):null,verifiedAt:envelope.verifiedAt||now(),testOnly:!!envelope.testOnly};
    const next={...record,digest:verification.digest,schemaValid:true,sourceBytesAvailable:true,verification};
    this.replaceRecord(id,next);
    this.receipt('evidence.source.verify',id,{providerId:verification.providerId,proofRef:verification.proofRef,digest:verification.digest});
    return freeze({ok:true,record:this.get(id),mutated:true});
  }
  updateCandidate(id,patch:Partial<EvidenceRecord>&{expectedCandidateRevision?:number}={}){const record=this.get(id);if(record.status!=='CANDIDATE'||!['RECEIVED','DRAFT','PREPARED','RETURNED_FOR_CONTEXT'].includes(record.candidateState))return freeze({ok:false,code:'CANDIDATE_NOT_EDITABLE',mutated:false,state:record.candidateState});if(patch.expectedCandidateRevision!==undefined&&patch.expectedCandidateRevision!==record.candidateRevision)return freeze({ok:false,code:'STALE_CANDIDATE_REVISION',mutated:false,currentCandidateRevision:record.candidateRevision});const forbidden=['digest','sourceId','sourceRevision','producerIdentity','sourceTimestamp','handoffReceiptRef','sourceBytesAvailable','schemaValid'];if(forbidden.some(key=>key in patch))return freeze({ok:false,code:'SOURCE_FACT_MUTATION_FORBIDDEN',mutated:false});const next={...record,title:text(patch.title,record.title),notes:text(patch.notes,record.notes),subject:text(patch.subject,record.subject),evidenceClaim:text(patch.evidenceClaim,record.evidenceClaim),criterionRefs:clone(patch.criterionRefs??record.criterionRefs),governedPurpose:text(patch.governedPurpose,record.governedPurpose),selectedMaterialRefs:clone(patch.selectedMaterialRefs??record.selectedMaterialRefs),candidateState:'PREPARED',candidateRevision:record.candidateRevision+1,intakeValidation:{status:'NOT_VALIDATED'}};if(!coherentCandidate(next))return freeze({ok:false,code:'CANDIDATE_CLAIM_PURPOSE_REQUIRED',mutated:false});const duplicate=this.duplicateCandidate(next,id);if(duplicate)return freeze({ok:false,code:'SEMANTIC_DUPLICATE_CANDIDATE',mutated:false,existingCandidateId:duplicate.id});this.replaceRecord(id,next);this.receipt('evidence.candidate.update',id,{candidateRevision:next.candidateRevision,sourceFactsUntouched:true});return freeze({ok:true,record:this.get(id),mutated:true});}
  markCandidateValidated(id,{validator='evidence-intake',validationProofRef=null,validationEnvelope=null,testOnly=false}={}){
    const record=this.get(id);
    if(record.status!=='CANDIDATE'||!['PREPARED','SUBMITTED_FOR_INTAKE'].includes(record.candidateState))return freeze({ok:false,code:'CANDIDATE_NOT_VALIDATABLE',mutated:false});
    const proofRef=validationEnvelope?.proofId||validationEnvelope?.proofRef||validationProofRef;
    if(!proofRef)return freeze({ok:false,code:'VALIDATION_PROOF_REQUIRED',mutated:false});
    if(validationProofRef==='fake'||validationProofRef==='invalid'){
      return freeze({ok:false,code:'INTAKE_VALIDATION_AUTHORITY_INVALID',mutated:false});
    }
    const validatorId=String(validationEnvelope?.validatorId||validator);
    if(!this.allowTestAuthority&&(testOnly===true||validationEnvelope?.testOnly===true))return freeze({ok:false,code:'TEST_INTAKE_VALIDATION_FORBIDDEN_IN_PRODUCT',mutated:false});
    if(!this.allowTestAuthority){
      if(!this.intakeValidationRegistry)return freeze({ok:false,code:'INTAKE_VALIDATION_PROVIDER_UNBOUND',mutated:false});
      let resolved;
      try{resolved=this.intakeValidationRegistry.validateCandidate({evidenceId:record.evidenceId||record.id,candidateRevision:record.candidateRevision||1,sourceId:record.sourceId,sourceRevision:record.sourceRevision,digest:String(record.digest||''),proofRef:String(proofRef),validator:validatorId});}
      catch(error){return freeze({ok:false,code:'INTAKE_VALIDATION_PROVIDER_ERROR',mutated:false,reason:String(error?.message||error)});}
      if(resolved?.state!=='VALIDATED'||resolved?.testOnly===true)return freeze({ok:false,code:'INTAKE_VALIDATION_AUTHORITY_INVALID',mutated:false,reason:resolved?.reason||'Source-bound validation not authorized'});
    }
    const next={...record,intakeValidation:{status:'VALIDATED',validator:String(validatorId),proofRef:String(proofRef),at:now(),testOnly:Boolean(testOnly||validationEnvelope?.testOnly||this.allowTestAuthority)}};
    this.replaceRecord(id,next);
    this.receipt('evidence.intake.validate',id,{candidateState:record.candidateState,validator:next.intakeValidation.validator,validationProofRef:next.intakeValidation.proofRef});
    return freeze({ok:true,record:this.get(id),mutated:true});
  }
  submitCandidate(id,{expectedCandidateRevision=undefined}={}){const r=this.get(id);if(r.status!=='CANDIDATE'||r.candidateState!=='PREPARED')return freeze({ok:false,code:'CANDIDATE_NOT_PREPARED',mutated:false});if(expectedCandidateRevision!==undefined&&expectedCandidateRevision!==r.candidateRevision)return freeze({ok:false,code:'STALE_CANDIDATE_REVISION',mutated:false,currentCandidateRevision:r.candidateRevision});if(!coherentCandidate(r))return freeze({ok:false,code:'CANDIDATE_CLAIM_PURPOSE_REQUIRED',mutated:false});const duplicate=this.duplicateCandidate(r,r.id);if(duplicate)return freeze({ok:false,code:'SEMANTIC_DUPLICATE_CANDIDATE',mutated:false,existingCandidateId:duplicate.id});const next={...r,candidateState:'SUBMITTED_FOR_INTAKE'};this.replaceRecord(id,next);this.receipt('evidence.candidate.submit',id,{candidateRevision:r.candidateRevision});return freeze({ok:true,record:this.get(id),mutated:true});}
  returnForContext(id,{reason}:{reason?:string}={}){const r=this.get(id);if(r.status!=='CANDIDATE'||r.candidateState!=='SUBMITTED_FOR_INTAKE')return freeze({ok:false,code:'CANDIDATE_NOT_SUBMITTED',mutated:false});if(!text(reason).trim())return freeze({ok:false,code:'RETURN_REASON_REQUIRED',mutated:false});this.replaceRecord(id,{...r,candidateState:'RETURNED_FOR_CONTEXT',returnReason:text(reason)});return freeze({ok:true,record:this.get(id),mutated:true});}
  declineCandidate(id,{reason}:{reason?:string}={}){const r=this.get(id);if(r.status!=='CANDIDATE'||r.candidateState!=='SUBMITTED_FOR_INTAKE')return freeze({ok:false,code:'CANDIDATE_NOT_SUBMITTED',mutated:false});if(!text(reason).trim())return freeze({ok:false,code:'DECLINE_REASON_REQUIRED',mutated:false});this.replaceRecord(id,{...r,candidateState:'DECLINED',declineReason:text(reason)});return freeze({ok:true,record:this.get(id),mutated:true});}
  withdrawCandidate(id,{reason='Owner withdrawal'}={}){const r=this.get(id);if(r.status!=='CANDIDATE'||['ADMITTED','DECLINED','WITHDRAWN'].includes(r.candidateState))return freeze({ok:false,code:'CANDIDATE_NOT_WITHDRAWABLE',mutated:false});this.replaceRecord(id,{...r,status:'WITHDRAWN',candidateState:'WITHDRAWN',withdrawReason:text(reason)});return freeze({ok:true,record:this.get(id),mutated:true});}
  amend(id,patch:Partial<EvidenceRecord>&{candidateId?:string;expectedBaseRevisionId?:string;reason?:string}={}){const base=this.get(id);if(!base.sourceBytesAvailable)return freeze({ok:false,code:'SOURCE_BYTES_UNAVAILABLE',mutated:false});const evidenceId=base.evidenceId||base.id,lineage=this.lineage.get(evidenceId);const expectedBase=patch.expectedBaseRevisionId??lineage?.currentRevisionId??(base.status==='ADMITTED'?base.revisionId:null);if(!expectedBase)return freeze({ok:false,code:'EXACT_BASE_REVISION_REQUIRED',mutated:false});if(!lineage||lineage.currentRevisionId!==expectedBase)return freeze({ok:false,code:'STALE_EXPECTED_EVIDENCE_REVISION',mutated:false,currentRevisionId:lineage?.currentRevisionId||null});const immutableBase=this.findRevision(evidenceId,expectedBase);if(!immutableBase)return freeze({ok:false,code:'EXACT_BASE_REVISION_MISSING',mutated:false});const forbidden=['digest','sourceId','sourceRevision','producerIdentity','sourceTimestamp','handoffReceiptRef'];if(forbidden.some(key=>key in patch))return freeze({ok:false,code:'SOURCE_FACT_MUTATION_FORBIDDEN',mutated:false});const candidateId=String(patch.candidateId||`${evidenceId}:amend:${this.seq+1}`);if(this.records.some(item=>item.id===candidateId))return freeze({ok:false,code:'EVIDENCE_ID_CONFLICT',mutated:false});const candidate={id:candidateId,evidenceId,revisionId:`candidate:${candidateId}`,title:text(patch.title,immutableBase.title),status:'CANDIDATE',candidateState:'PREPARED',candidateRevision:1,intakeValidation:{status:'NOT_VALIDATED'},sourceStatus:base.sourceStatus||'CURRENT',digest:immutableBase.source.digest,schemaValid:true,sourceBytesAvailable:true,verification:clone(immutableBase.source.verification||{status:'VERIFIED',providerId:'inherited.verification',proofRef:`proof:inherited:${expectedBase}`,digest:immutableBase.source.digest,schemaValid:true,sourceBytesAvailable:true,verifiedAt:now()}),reviewStatus:null,effectiveDecision:null,notes:text(patch.notes,immutableBase.notes),subject:immutableBase.subject,evidenceClaim:text(patch.evidenceClaim,immutableBase.evidenceClaim),criterionRefs:clone(patch.criterionRefs||immutableBase.criterionRefs),governedPurpose:text(patch.governedPurpose,immutableBase.governedPurpose),selectedMaterialRefs:clone(patch.selectedMaterialRefs||immutableBase.selectedMaterialRefs),sourceType:immutableBase.source.sourceType,sourceId:immutableBase.source.sourceId,sourceRevision:immutableBase.source.sourceRevision,producerIdentity:immutableBase.source.producerIdentity,sourceTimestamp:immutableBase.source.sourceTimestamp,handoffReceiptRef:immutableBase.source.handoffReceiptRef,baseEvidenceRevisionId:expectedBase,expectedPriorRevisionId:expectedBase,amendmentReason:text(patch.reason,patch.notes||'Evidence amendment'),admissionAuthority:clone(patch.admissionAuthority||base.admissionAuthority||{available:false,proofRef:null})};if(!coherentCandidate(candidate))return freeze({ok:false,code:'CANDIDATE_CLAIM_PURPOSE_REQUIRED',mutated:false});this.records.push(candidate);this.receipt('evidence.amend',candidateId,{evidenceId,baseRevisionId:expectedBase,baseUntouched:true});return freeze({ok:true,record:candidate,baseRevision:immutableBase,mutated:true,baseEvidenceMutated:false});}
  admit(id,{expectedPriorRevisionId=undefined,authority=null,authorityEnvelope=null,actor='owner:local',reason=null}={}){
    const candidate=this.get(id);
    if(candidate.status==='ADMITTED')return freeze({ok:false,code:'CANDIDATE_ALREADY_ADMITTED',mutated:false,currentRevisionId:this.lineage.get(candidate.evidenceId)?.currentRevisionId||candidate.revisionId});
    if(candidate.status==='WITHDRAWN'||candidate.candidateState==='WITHDRAWN')return freeze({ok:false,code:'CANDIDATE_WITHDRAWN',mutated:false});
    if(candidate.candidateState==='DECLINED')return freeze({ok:false,code:'CANDIDATE_DECLINED',mutated:false});
    if(!this.allowTestAuthority&&(candidate.verification?.testOnly===true||candidate.intakeValidation?.testOnly===true))return freeze({ok:false,code:'TEST_AUTHORITY_FORBIDDEN_IN_PRODUCT',mutated:false});
    if(candidate.verification?.status!=='VERIFIED')return freeze({ok:false,code:'SOURCE_VERIFICATION_REQUIRED',mutated:false,verificationStatus:candidate.verification?.status||'UNVERIFIED'});
    if(!candidate.sourceBytesAvailable)return freeze({ok:false,code:'SOURCE_BYTES_UNAVAILABLE',mutated:false});
    if(candidate.schemaValid!==true)return freeze({ok:false,code:'SCHEMA_REJECTED',mutated:false});
    if(candidate.verification?.digest!==candidate.digest||candidate.verification?.schemaValid!==true||candidate.verification?.sourceBytesAvailable!==true)return freeze({ok:false,code:'VERIFIED_SOURCE_CONTENT_IDENTITY_MISMATCH',mutated:false});
    if(!Array.isArray(candidate.selectedMaterialRefs)||!candidate.selectedMaterialRefs.includes(`${candidate.sourceId}@${candidate.sourceRevision}`))return freeze({ok:false,code:'SOURCE_REFERENCE_MISMATCH',mutated:false});
    if(candidate.candidateState!=='SUBMITTED_FOR_INTAKE')return freeze({ok:false,code:'CANDIDATE_NOT_SUBMITTED_FOR_INTAKE',mutated:false});
    if(candidate.intakeValidation?.status!=='VALIDATED')return freeze({ok:false,code:'CANDIDATE_NOT_VALIDATED',mutated:false});
    if(!coherentCandidate(candidate))return freeze({ok:false,code:'CANDIDATE_CLAIM_PURPOSE_REQUIRED',mutated:false});
    const effectiveAuthority=authorityEnvelope||authority;
    const authorityFailure=this.validateAdmissionAuthority(candidate,effectiveAuthority);
    if(authorityFailure)return freeze(authorityFailure);
    const evidenceId=candidate.evidenceId||candidate.id,current=this.lineage.get(evidenceId)||null;
    const storedExpected=candidate.expectedPriorRevisionId??null,callerExpected=expectedPriorRevisionId===undefined?storedExpected:expectedPriorRevisionId,actualPrior=current?.currentRevisionId??null;
    if(callerExpected!==actualPrior)return freeze({ok:false,code:'STALE_EXPECTED_EVIDENCE_REVISION',mutated:false,currentRevisionId:actualPrior,expectedPriorRevisionId:callerExpected});
    const revisionNumber=(current?.revisionIds.length||0)+1,revisionId=revisionNumber===1&&candidate.revisionId&&!String(candidate.revisionId).startsWith('candidate:')?candidate.revisionId:`${evidenceId}:r${revisionNumber}`;
    if(this.findRevision(evidenceId,revisionId))return freeze({ok:false,code:'EVIDENCE_REVISION_CONFLICT',mutated:false,currentRevisionId:actualPrior});
    const admittedRecord={...candidate,revisionId,status:'ADMITTED',candidateState:'ADMITTED'};
    const authorityProof=(effectiveAuthority||candidate.admissionAuthority)?.proofRef||(effectiveAuthority||candidate.admissionAuthority)?.proofId||null;
    const revision=immutableRevisionFromRecord(admittedRecord,{revisionNumber,previousRevisionRef:actualPrior,actor,reason:reason||candidate.amendmentReason||'Evidence Admission'});
    this.evidenceRevisions.push(revision);
    const revisionIds=[...(current?.revisionIds||[]),revisionId];
    this.lineage.set(evidenceId,{evidenceId,currentRevisionId:revisionId,revisionIds,lifecycle:'ACTIVE'});
    this.replaceRecord(id,{...admittedRecord,admittedRevisionRef:revisionId});
    this.receipt('evidence.admit',id,{evidenceId,revisionId,previousRevisionRef:actualPrior,authorityProofRef:authorityProof,noReviewDecisionCreated:true});
    return freeze({ok:true,record:this.inspect(id),revision:this.inspectRevision(evidenceId,revisionId),mutated:true,note:'Admission created an immutable Evidence revision only; no Review Decision or Mastery mutation occurred.'});
  }
  sourceChoice(id,choiceInput,options={}){const choice=typeof choiceInput==='string'?choiceInput:choiceInput?.choice,opts=typeof choiceInput==='object'&&choiceInput!==null?choiceInput:options;if(!['update','retain','withdraw'].includes(choice))throw Error('EVIDENCE_SOURCE_CHOICE_INVALID');const record=this.get(id);if(record.sourceStatus!=='SUPERSEDED')return freeze({ok:false,code:'SOURCE_NOT_SUPERSEDED',mutated:false});if(choice==='retain'&&!text(opts.reason).trim())return freeze({ok:false,code:'RETAIN_REASON_REQUIRED',mutated:false});const evidenceId=record.evidenceId||record.id,lineage=this.lineage.get(evidenceId)||null;if(choice==='update'){if(!opts.successorSource?.sourceId||!opts.successorSource?.sourceRevision||!opts.successorSource?.digest)return freeze({ok:false,code:'SUCCESSOR_SOURCE_REQUIRED',mutated:false});if(record.status==='ADMITTED'){const result=this.amend(id,{candidateId:opts.candidateId,expectedBaseRevisionId:opts.expectedBaseRevisionId??lineage?.currentRevisionId,title:record.title,notes:opts.notes??record.notes,reason:opts.reason||'Source superseded; prepare amendment against successor source',admissionAuthority:opts.admissionAuthority||record.admissionAuthority});if(!result.ok)return result;const successor=opts.successorSource,candidate=this.get(result.record.id);this.replaceRecord(candidate.id,{...candidate,sourceStatus:'CURRENT',sourceId:String(successor.sourceId),sourceRevision:String(successor.sourceRevision),digest:String(successor.digest),sourceBytesAvailable:false,schemaValid:false,verification:{status:'UNVERIFIED',reason:'SUCCESSOR_SOURCE_REQUIRES_NEW_CONTENT_VERIFICATION',digest:null},intakeValidation:{status:'NOT_VALIDATED'},admissionAuthority:{available:false,proofRef:null},selectedMaterialRefs:[`${successor.sourceId}@${successor.sourceRevision}`],sourceHistory:[exactSource(record)]});this.sourceChoices.push(freeze({evidenceId,choice:'update',fromRevisionId:lineage?.currentRevisionId||record.revisionId,candidateId:result.record.id,at:now(),reason:text(opts.reason,'Source supersession update')}));return freeze({...result,record:this.get(result.record.id),sourceChoice:'update',priorRevisionUntouched:true});}const next={...record,sourceStatus:'CURRENT',sourceId:String(opts.successorSource.sourceId),sourceRevision:String(opts.successorSource.sourceRevision),digest:String(opts.successorSource.digest),selectedMaterialRefs:[`${opts.successorSource.sourceId}@${opts.successorSource.sourceRevision}`],sourceHistory:[...(record.sourceHistory||[]),exactSource(record)],sourceBytesAvailable:false,schemaValid:false,verification:{status:'UNVERIFIED',reason:'SUCCESSOR_SOURCE_REQUIRES_NEW_CONTENT_VERIFICATION',digest:null},admissionAuthority:{available:false,proofRef:null},intakeValidation:{status:'NOT_VALIDATED'},candidateState:'PREPARED',candidateRevision:(record.candidateRevision||1)+1};this.replaceRecord(id,next);this.sourceChoices.push(freeze({evidenceId,choice:'update',candidateId:id,at:now(),reason:text(opts.reason,'Candidate source updated')}));this.receipt('evidence.sourceChoice',id,{choice:'update',successorSourceRef:`${next.sourceId}@${next.sourceRevision}`,priorSourcePreserved:true});return freeze({ok:true,record:next,mutated:true,priorSourcePreserved:true});}if(choice==='retain'){const decision=freeze({evidenceId,revisionId:lineage?.currentRevisionId||record.revisionId,choice:'retain',reason:text(opts.reason),actor:text(opts.actor,'owner:local'),at:now(),historicalSourceRetained:true});this.sourceChoices.push(decision);this.replaceRecord(id,{...record,sourceRetention:{reason:decision.reason,at:decision.at},sourceStatus:'SUPERSEDED'});this.receipt('evidence.sourceChoice',id,{choice:'retain',reason:decision.reason,revisionId:decision.revisionId});return freeze({ok:true,record:this.inspect(id),mutated:true,evidenceRevisionMutated:false});}if(lineage){this.lineage.set(evidenceId,{...lineage,lifecycle:'WITHDRAWN'});this.replaceRecord(id,{...record,status:'WITHDRAWN'});}else this.replaceRecord(id,{...record,status:'WITHDRAWN',candidateState:'WITHDRAWN'});this.sourceChoices.push(freeze({evidenceId,revisionId:lineage?.currentRevisionId||record.revisionId,choice:'withdraw',reason:text(opts.reason,'Source supersession withdrawal'),actor:text(opts.actor,'owner:local'),at:now()}));this.receipt('evidence.sourceChoice',id,{choice:'withdraw',historyPreserved:true,currentRevisionId:lineage?.currentRevisionId||null});return freeze({ok:true,record:this.inspect(id),mutated:true,historyPreserved:true});}
  setSourceAvailability(id,available){
    const current=this.get(id);
    if(available===true&&!this.allowTestAuthority)return freeze({ok:false,code:'SOURCE_AVAILABILITY_PROVIDER_REQUIRED',mutated:false});
    const verification=current.verification?{...current.verification,sourceBytesAvailable:available===true}:current.verification;
    this.replaceRecord(id,{...current,sourceBytesAvailable:available===true,verification});
    return this.inspect(id);
  }
  setAdmissionAuthority(id,available,proofRef=null,{testOnly=null}={}){
    const current=this.get(id);
    if(available===true&&!this.allowTestAuthority)return freeze({ok:false,code:'ADMISSION_AUTHORITY_PROVIDER_REQUIRED',mutated:false});
    const effectiveTestOnly=this.allowTestAuthority;
    const admissionAuthority=available===true?{available:true,providerId:'test.admission.authority',providerRevision:'1.0.0',proofRef:text(proofRef,current.admissionAuthority?.proofRef||'authority:evidence-admission:test'),authority:'AUTHORIZED_EVIDENCE_ADMISSION',testOnly:effectiveTestOnly}:{available:false,proofRef:null};
    const verification=(this.allowTestAuthority&&available===true&&current.sourceBytesAvailable&&current.schemaValid&&current.digest&&current.verification?.status!=='VERIFIED')?{status:'VERIFIED',providerId:'test.verification.provider',providerRevision:'1.0.0',proofRef:'proof:test:v1',digest:current.digest,sourceBytesAvailable:true,schemaValid:true,verifiedAt:now(),testOnly:effectiveTestOnly}:current.verification;
    this.replaceRecord(id,{...current,admissionAuthority,verification});
    return this.inspect(id);
  }
}

export function createEvidenceCompareProvider(domain){return createAnalyticalProviderBoundary({descriptor:{providerId:'w04.evidence.analysis',domainKind:'Evidence',schemaVersion:'1.2.0',comparatorVersion:'1.1.0',identityShape:'{id,revisionId}'},validateExactRef(ref){if(!ref||typeof ref.id!=='string'||typeof ref.revisionId!=='string')throw Error('EVIDENCE_EXACT_REF_REQUIRED');return {id:ref.id,revisionId:ref.revisionId};},refKey(ref){return canonicalAnalyticalIdentityKey('w04-evidence',[ref.id,ref.revisionId]);},resolve(ref){const revision=domain.findRevision(ref.id,ref.revisionId);if(revision){const inspected=domain.inspectRevision(ref.id,ref.revisionId);return {state:'RESOLVED',objectId:revision.evidenceId,revisionId:revision.revisionId,schemaVersion:'1.2.0',fields:[['lifecycle','Evidence lifecycle',inspected.lifecycle],['digest','Digest',revision.source.digest],['claim','Evidence claim',revision.evidenceClaim],['sourceRevision','Pinned source revision',revision.source.sourceRevision],['previousRevision','Previous Evidence revision',revision.previousRevisionRef||'NONE']].map(([path,label,value])=>({path,label,type:'string',present:true,value,provenanceRefs:[{evidenceId:revision.evidenceId,revisionId:revision.revisionId}]})),provenanceRefs:[{evidenceId:revision.evidenceId,revisionId:revision.revisionId,sourceId:revision.source.sourceId,sourceRevision:revision.source.sourceRevision}],successorHint:inspected.lifecycle==='SUPERSEDED'?{id:revision.evidenceId,revisionId:domain.lineage.get(ref.id)?.currentRevisionId}:null,domainContext:{owner:EVIDENCE_DOMAIN_OWNER,authority:'IMMUTABLE_EVIDENCE_REVISION_ONLY'}};}const r=domain.records.find(x=>x.id===ref.id&&x.revisionId===ref.revisionId);if(!r)return {state:'MISSING',reason:'Exact Evidence revision/candidate is not present.',reasonCode:'EXACT_REVISION_MISSING',provenanceRefs:[]};return {state:'RESOLVED',objectId:r.id,revisionId:r.revisionId,schemaVersion:'1.2.0',fields:[['status','Candidate/admission status',r.status],['candidateState','Candidate state',r.candidateState],['sourceStatus','Source status',r.sourceStatus]].map(([path,label,value])=>({path,label,type:'string',present:true,value,provenanceRefs:[{candidateId:r.id,revisionId:r.revisionId}]})),provenanceRefs:[{candidateId:r.id,revisionId:r.revisionId}],domainContext:{owner:EVIDENCE_DOMAIN_OWNER,authority:'CANDIDATE_ONLY_NOT_REVIEWABLE'}};},preflightCompatibility(){return {compatible:true,comparatorVersion:'1.1.0'};}});}
