import {AuditProvenanceInteractionCore} from '../foundation/audit/provenance.js';
import {createReviewDecisionPresentationSnapshot} from '../foundation/review/decision.js';
import {assertGenuineReviewAuditConsumer} from '../foundation/review/family-admission.js';
import {createBoundedLocalRuntimeTransport} from './runtime/local-runtime-transport.js';

const clone=value=>value===undefined?undefined:structuredClone(value);
const now=()=>new Date().toISOString();
const canonical=value=>JSON.stringify(canonicalize(value));
function canonicalize(value){if(Array.isArray(value))return value.map(canonicalize);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalize(value[key])]));return value;}

/* Portable SHA-256 so browser and Node verify the same AuditEvent bytes. Hashing is integrity evidence, never encryption. */
export function sha256Text(input){
  const rightRotate=(value,amount)=>(value>>>amount)|(value<<(32-amount));
  const maxWord=2**32,words=[];let result='',ascii=unescape(encodeURIComponent(String(input))),asciiBitLength=ascii.length*8,hash=[],k=[],primeCounter=0,isComposite={};
  for(let candidate=2;primeCounter<64;candidate++){if(!isComposite[candidate]){for(let i=0;i<313;i+=candidate)isComposite[i]=candidate;hash[primeCounter]=(candidate**.5*maxWord)|0;k[primeCounter++]=(candidate**(1/3)*maxWord)|0;}}
  ascii+='\x80';while(ascii.length%64-56)ascii+='\x00';for(let i=0;i<ascii.length;i++){const j=ascii.charCodeAt(i);if(j>>8)throw Error('SHA256_ASCII_ENCODING_FAILED');words[i>>2]|=j<<((3-i)%4)*8;}
  words[words.length]=(asciiBitLength/maxWord)|0;words[words.length]=asciiBitLength;
  for(let j=0;j<words.length;){const w=words.slice(j,j+=16),oldHash=hash.slice(0);hash=hash.slice(0,8);for(let i=0;i<64;i++){const w15=w[i-15],w2=w[i-2],a=hash[0],e=hash[4],temp1=(hash[7]+(rightRotate(e,6)^rightRotate(e,11)^rightRotate(e,25))+((e&hash[5])^((~e)&hash[6]))+k[i]+(w[i]=i<16?w[i]:((w[i-16]+(rightRotate(w15,7)^rightRotate(w15,18)^(w15>>>3))+w[i-7]+(rightRotate(w2,17)^rightRotate(w2,19)^(w2>>>10)))|0)))|0,temp2=((rightRotate(a,2)^rightRotate(a,13)^rightRotate(a,22))+((a&hash[1])^(a&hash[2])^(hash[1]&hash[2])))|0;hash=[(temp1+temp2)|0,a,hash[1],hash[2],(hash[3]+temp1)|0,e,hash[5],hash[6]];}for(let i=0;i<8;i++)hash[i]=(hash[i]+oldHash[i])|0;}
  for(let i=0;i<8;i++)for(let j=3;j+1;j--){const b=(hash[i]>>(j*8))&255;result+=(b<16?'0':'')+b.toString(16);}return result;
}

export const AUDIT_DOMAIN_OWNER='W05AuditDomain';
export const AUDIT_COMMANDS=Object.freeze(['audit.search','audit.verify','audit.annotate','audit.export']);

/* Canonical AuditEvent material. Key order is part of the hashed bytes: canonical JSON is
   key-order sensitive, so this single shape is shared by append-time hashing, chain
   verification and per-record recomputation. */
const rowMaterial=row=>({sequence:row.sequence,eventId:String(row.eventId||`audit-${row.sequence}`),previousHash:row.previousHash,actor:row.actor,action:row.action,target:row.target,correlationId:row.correlationId,time:row.time,occurredAt:String(row.occurredAt||row.time),outcome:row.outcome,details:clone(row.details||{})});

/* Opt-in test-only synthetic history, never part of the default Product Audit domain.
   Every row is appended through AuditEventDomain.append(), so the records below are genuinely
   hash-chained and verifiable; annotations stay in the separate annotation store. This is
   session-local fixture history (persistence SESSION_LOCAL), never provider/database truth. */
const SESSION_ACTORS=Object.freeze({
  system:{name:'System',type:'system',account:'platform@cep.local',role:{ar:'منصة النظام',en:'Platform System'},group:{ar:'النظام الأساسي',en:'Core Platform'},client:'Scheduler',node:'runner-01'},
  scheduler:{name:'Scheduler',type:'system',account:'scheduler@cep.local',role:{ar:'مُجدوِل المهام',en:'Job Scheduler'},group:{ar:'النظام الأساسي',en:'Core Platform'},client:'Scheduler',node:'runner-02'},
  evidence:{name:'Evidence Service',type:'system',account:'evidence-svc@cep.local',role:{ar:'خدمة الأدلة',en:'Evidence Service'},group:{ar:'النظام الأساسي',en:'Core Platform'},client:'Evidence Service',node:'runner-01'},
  policy:{name:'Policy Engine',type:'system',account:'policy-eng@cep.local',role:{ar:'محرّك السياسات',en:'Policy Engine'},group:{ar:'الحوكمة',en:'Governance'},client:'Policy Engine',node:'runner-02'},
  sara:{name:'Sara',type:'user',account:'sara@cep.local',role:{ar:'مشغّلة محاكاة',en:'Simulation Operator'},group:{ar:'فريق المحاكاة',en:'Simulation Team'},client:'Web UI',ip:'10.10.30.55',session:'sess-8f3a93c2d6b1e',timezone:'Asia/Riyadh'},
  omar:{name:'Omar',type:'user',account:'omar@cep.local',role:{ar:'مهندس التكوين',en:'Configuration Engineer'},group:{ar:'فريق التشغيل',en:'Operations Team'},client:'Web UI',ip:'10.10.30.61',session:'sess-41c07ae5b9d2f',timezone:'Asia/Riyadh'},
  fadi:{name:'Fadi',type:'user',account:'fadi@cep.local',role:{ar:'محلّل النتائج',en:'Results Analyst'},group:{ar:'فريق المحاكاة',en:'Simulation Team'},client:'Web UI',ip:'10.10.30.47',session:'sess-b72d1f0c48a63',timezone:'Asia/Riyadh'},
  ahmed:{name:'Ahmed',type:'user',account:'ahmed@cep.local',role:{ar:'مدير الإصدارات',en:'Release Manager'},group:{ar:'فريق الإصدارات',en:'Release Engineering'},client:'Web UI',ip:'10.10.30.29',session:'sess-2e59ba7f1c084',timezone:'Asia/Riyadh'},
  controller:{name:'Controller',type:'controller',account:'controller@cep.local',role:{ar:'مراقب الامتثال',en:'Compliance Controller'},group:{ar:'الحوكمة',en:'Governance'},client:'Release Bot',node:'runner-01'}
});
/* [agoMinutes, actorKey, action, target, outcome, workspace, event source, trace id, extras] */
const SESSION_HISTORY: ReadonlyArray<readonly [minutes:number, actor:keyof typeof SESSION_ACTORS, action:string, target:string, outcome:string, workspace:string, source:string, trace:string, extra:Record<string,unknown>]> = Object.freeze([
  [96,'system','PLATFORM_STARTUP','runtime/local-runtime','SUCCESS','System & Operations','Scheduler','TRACE-4E11-9A02',{}],
  [92,'scheduler','SESSION_TOKEN_ROTATED','auth/session-token','SUCCESS','System & Operations','Policy Engine','TRACE-4E11-9A02',{}],
  [87,'omar','EDIT_CONFIGURATION_OBJECT','CFG-OBJ-1127','SUCCESS','System & Operations','Web UI','TRACE-6D4E-9F01',{before:'{"retention_days":30}',after:'{"retention_days":45}'}],
  [83,'omar','VALIDATE_CONFIGURATION_REVISION','CFG-REV-0042','SUCCESS','System & Operations','Web UI','TRACE-6D4E-9F01',{related:['CFG-OBJ-1127']}],
  [78,'system','VALIDATE_BACKUP','BKP-2026-08-30-001','SUCCESS','System & Operations','Scheduler','TRACE-3C6D-7781',{related:['POL-BKP-0004']}],
  [74,'system','RESTORE_REHEARSAL','BKP-2026-08-30-001','PARTIAL_SUCCESS','System & Operations','Scheduler','TRACE-3C6D-7781',{notice:{ar:'اكتملت إعادة التشغيل التجريبي مع فرع واحد لم يُتحقّق منه بعد. أوقات التدقيق المعتمدة 08:00 – 18:00.',en:'The rehearsal completed with one branch still unverified. Approved audit window is 08:00 – 18:00.'}}],
  [70,'ahmed','PUBLISH_CONFIGURATION_REVISION','CFG-REV-0042','SUCCESS','System & Operations','Web UI','TRACE-8F7A-91C2',{related:['CFG-OBJ-1127']}],
  [66,'controller','PROMOTE_RELEASE','REL-2026.08.30-RC1','SUCCESS','System & Operations','Release Bot','TRACE-1A2B-4D8E',{related:['SIM-0098']}],
  [62,'ahmed','APPROVE_RELEASE_CANDIDATE','REL-2026.08.30-RC1','SUCCESS','System & Operations','Web UI','TRACE-1A2B-4D8E',{}],
  [57,'fadi','UPDATE_SIMULATION_PARAMETERS','SIM-0098','SUCCESS','Simulation','Web UI','TRACE-7E9D-0F34',{before:'{"seed":1042,"steps":500}',after:'{"seed":1042,"steps":1200}'}],
  [53,'policy','POLICY_EVALUATION','POL-SEC-0021','SUCCESS','System & Operations','Policy Engine','TRACE-9C1E-44D2',{related:['POL-BKP-0004']}],
  [49,'omar','ACCESS_DENIED','CFG-OBJ-1127','DENIED','System & Operations','Web UI','TRACE-6D4E-9F01',{notice:{ar:'رُفض التعديل خارج نافذة التدقيق المعتمدة؛ السجل يبقى مفتوحًا ولا تُطبَّق أي كتابة.',en:'The edit was rejected outside the approved audit window; the record stays open and no write is applied.'}}],
  [45,'system','PROCESSING_JOB_CREATED','job-7410db25','QUEUED','System & Operations','audit-service','TRACE-A24F-6B90',{related:['attempt-55b2c1']}],
  [41,'system','ATTEMPT_SUCCEEDED','job-7410db25','SUCCESS','System & Operations','Evidence Service','TRACE-A24F-6B90',{related:['attempt-55b2c1']}],
  [37,'fadi','START_SIMULATION_RUN','SIM-0098','SUCCESS','Simulation','Web UI','TRACE-7E9D-0F34',{related:['RUN-0042']}],
  [33,'system','SIMULATION_RUN_COMPLETED','RUN-0042','SUCCESS','Simulation','Scheduler','TRACE-7E9D-0F34',{related:['SIM-0098']}],
  [29,'fadi','CREATE_CANDIDATE_RESULT','RESULT-0042-R1','SUCCESS','Simulation','Web UI','TRACE-C4F1-2E77',{related:['RUN-0042']}],
  [25,'controller','SECURITY_REVIEW_OPENED','RESULT-0042-R1','SUCCESS','System & Operations','Policy Engine','TRACE-C4F1-2E77',{related:['POL-SEC-0021']}],
  [21,'system','AUDIT_EXPORT_PREPARED','audit/log-2026-08-30','SUCCESS','System & Operations','audit-service','TRACE-B07E-31AA',{}],
  [16,'fadi','RESULT_PUBLISHED','RESULT-0042-R1','SUCCESS','Simulation','Web UI','TRACE-C4F1-2E77',{}],
  [14,'evidence','EVIDENCE_FILE_STORED','EVD-FILE-7781','SUCCESS','Evidence','Evidence Service','TRACE-5B9C-22A1',{related:['RESULT-0042-R1']}],
  [10,'evidence','EVIDENCE_METADATA_INDEXED','EVD-FILE-7781','SUCCESS','Evidence','Evidence Service','TRACE-5B9C-22A1',{related:['RESULT-0042-R1']}],
  [6,'sara','CREATE_CANDIDATE_EVIDENCE_HANDOFF','RESULT-0042-R1','SUCCESS','Simulation','Web UI','TRACE-5B9C-22A1',{related:['EVD-FILE-7781','SIM-0098']}],
  [3,'system','INTEGRITY_WATERMARK_RECORDED','audit/chain','SUCCESS','System & Operations','audit-service','TRACE-B07E-31AA',{}]
]);
const SESSION_ANNOTATIONS: ReadonlyArray<readonly [index:number,actor:keyof typeof SESSION_ACTORS,note:string]> = Object.freeze([
  [19,'omar','Export scope agreed with governance / نَوَعَ التصدير متفق عليه مع الحوكمة'],
  [20,'controller','Evidence file sealed for review — رُبط ملف الدليل للمراجعة'],
  [6,'controller','Configuration revision verified against baseline / تحقّقت المراجعة من خط الأساس']
]);

type AuditEventRow = Readonly<{sequence:number;eventId:string;previousHash:string;actor:string;action:string;target:string;correlationId:string;time:string;occurredAt:string;outcome:string;details:Record<string,unknown>;recordHash:string}>;
type AuditAnnotation = Readonly<{annotationId:string;eventId:string;revision:number;note:string;actor:string;createdAt:string;auditRecordHash:string}>;
export class AuditEventDomain{
  owner:string;clock:()=>string;events:AuditEventRow[];annotations:AuditAnnotation[];annotationSequence:number;fixtureMode:boolean;
  constructor({clock=now,seed=false}={}){
    this.fixtureMode=seed===true;
    this.owner=AUDIT_DOMAIN_OWNER;this.clock=clock;this.events=[];this.annotations=[];this.annotationSequence=0;
    if(!seed)return;
    this.append({actor:'Local product user',action:'AUDIT_DOMAIN_INITIALIZED',target:'audit',outcome:'READY',correlationId:'audit-session',details:{coverage:'PARTIAL_OBSERVED',persistence:'SESSION_LOCAL',databaseImmutabilityClaim:false}});
    const base=Date.now();
    SESSION_HISTORY.forEach(([ago,who,action,target,outcome,workspace,source,trace,extra={}])=>{
      const persona: {name:string;type:string;account:string;role:{ar:string;en:string};group:{ar:string;en:string};client:string;node?:string;ip?:string;session?:string;timezone?:string}=SESSION_ACTORS[who]||SESSION_ACTORS.system;
      this.append({eventId:`EVT-${trace.slice(6)}-${String(this.events.length+1).padStart(4,'0')}`,occurredAt:new Date(base-ago*60000).toISOString(),actor:persona.name,action,target,outcome,correlationId:trace,details:{workspace,source,client:persona.client,node:persona.node,ip:persona.ip,session:persona.session,timezone:persona.timezone,account:persona.account,role:persona.role,group:persona.group,actorType:persona.type,service:'audit-service',environment:'prod',region:'ME-01',...extra}});
    });
    SESSION_ANNOTATIONS.forEach(([index,who,note])=>{const row=this.events[index+1];if(row)this.annotate({eventId:row.eventId,actor:(SESSION_ACTORS[who]||{}).account||who,note});});
  }
  _material(event:Partial<AuditEventRow>&{id?:string},sequence:number,previousHash:string){const eventId=String(event.eventId||event.id||`audit-${sequence}`),occurredAt=String(event.occurredAt||event.time||this.clock());return {sequence,eventId,previousHash,actor:String(event.actor||'Local product user'),action:String(event.action||'AUDIT_EVENT'),target:String(event.target||'application'),correlationId:String(event.correlationId||`audit-${sequence}`),time:occurredAt,occurredAt,outcome:String(event.outcome||'OBSERVED'),details:clone(event.details||{})};}
  append(event:Partial<AuditEventRow>&{id?:string}={}){const sequence=this.events.length+1,previousHash=this.events.at(-1)?.recordHash||'GENESIS',material=this._material(event,sequence,previousHash),recordHash=sha256Text(canonical(material)),row=Object.freeze({...material,recordHash});this.events.push(row);return clone(row);}
  rows(){return this.events.map(clone);}
  annotationsFor(eventId){return this.annotations.filter(row=>row.eventId===eventId).map(clone);}
  search({query='',limit=100}={}){const before=this.events.length,needle=String(query||'').trim().toLocaleLowerCase('en-US'),rows=this.events.filter(row=>!needle||canonical(row).toLocaleLowerCase('en-US').includes(needle)).slice(-Math.max(1,Math.min(500,Number(limit)||100))).map(clone);return {ok:true,owner:this.owner,query:String(query||''),rows,totalObserved:this.events.length,returned:rows.length,mutatedAuditEventCount:this.events.length-before,coverage:'PARTIAL_OBSERVED'};}
  verifyObserved(rows=this.events){let previous='GENESIS';for(let i=0;i<rows.length;i++){const row=rows[i],material=rowMaterial(row),expected=sha256Text(canonical(material)),sequence=i+1;if(row.sequence!==sequence||row.previousHash!==previous||row.recordHash!==expected)return {ok:true,owner:this.owner,status:'INVALID_CHAIN',firstInvalidSequence:row.sequence||sequence,scope:{fromSequence:1,toSequence:rows.length,watermark:this.events.at(-1)?.recordHash||'GENESIS'},hashAlgorithm:'SHA-256',encryptionClaim:false,databaseImmutabilityClaim:false};previous=row.recordHash;}return {ok:true,owner:this.owner,status:'VALID_CHAIN',firstInvalidSequence:null,scope:{fromSequence:rows.length?1:0,toSequence:rows.length,watermark:this.events.at(-1)?.recordHash||'GENESIS'},hashAlgorithm:'SHA-256',encryptionClaim:false,databaseImmutabilityClaim:false};}
  verify(){return this.verifyObserved(this.events);}
  /* Per-record recomputation: real SHA-256 evidence for each row of the session chain, used by
     the surface's verification log. `ok` is the recomputed truth, never a claim. */
  checks(){let previous='GENESIS';return this.events.map((row,i)=>{const material=rowMaterial(row),expected=sha256Text(canonical(material)),sequence=i+1,sequenceOk=row.sequence===sequence,linkOk=row.previousHash===previous,hashOk=row.recordHash===expected;previous=row.recordHash;return {sequence:row.sequence,eventId:row.eventId,occurredAt:String(row.occurredAt||row.time),action:row.action,recordHash:row.recordHash,previousHash:row.previousHash,expected,sequenceOk,linkOk,hashOk,ok:sequenceOk&&linkOk&&hashOk};});}
  annotate({eventId,note,actor='Local product user'}:{eventId?:string;note?:string;actor?:string}={}){const target=this.events.find(row=>String(row.sequence)===String(eventId)||row.eventId===String(eventId)||row.recordHash===eventId);if(!target)return {ok:false,code:'AUDIT_EVENT_REQUIRED'};const text=String(note||'').trim();if(!text)return {ok:false,code:'ANNOTATION_TEXT_REQUIRED'};const originalHash=target.recordHash,row=Object.freeze({annotationId:`audit-note-${++this.annotationSequence}`,eventId:target.eventId,revision:this.annotations.filter(item=>item.eventId===target.eventId).length+1,note:text,actor:String(actor),createdAt:this.clock(),auditRecordHash:originalHash});this.annotations.push(row);return {ok:true,owner:this.owner,annotation:clone(row),auditRecordHashUnchanged:this.events.find(item=>item.sequence===target.sequence)?.recordHash===originalHash,separateFromAuditEvent:true};}
  truth(){return {owner:this.owner,eventCount:this.events.length,annotationCount:this.annotations.length,coverage:'PARTIAL_OBSERVED',persistence:'SESSION_LOCAL',appendOnlyApplicationContract:true,databaseImmutabilityClaim:false,hashChain:'SHA-256',hashIsEncryption:false,commandReceiptsAreAuditTruth:false,canonicalEventId:true,canonicalOccurredAt:true};}
}

export function createAuditConsumerAdapter({domain=new AuditEventDomain(),commandBus=null}={}){
  // R6 compatibility seam: keep the CG2 shared Review/Audit family facade while the
  // W05 domain/provider remains authoritative. commandBus is accepted only for legacy
  // call-shape compatibility and is never read as durable AuditEvent truth.
  void commandBus;
  if(domain.fixtureMode===true)throw Error('AUDIT_FIXTURE_NOT_PRODUCT');
  const consumer=assertGenuineReviewAuditConsumer({surface:'audit',routeKind:'PRODUCT',consumerKind:'GENUINE_REAL_PRODUCT',domainImplementation:'REAL_PRODUCT_COMPOSITION',proofConsumer:true,synthetic:false,fixture:false,contractOnly:false,profileUse:'READ_ONLY_EVIDENCE_NOT_PROOF'});
  let searchQuery='';let lastIntegrity=domain.verify();
  const provider={
    descriptor:()=>({providerId:'W05AuditEventProvider',domainKind:'cep-audit-events',schemaVersion:'1.0.0',authorityRef:'W05AuditDomain.events',label:'Application AuditEvent chain'}),
    read:()=>{const result=domain.search({query:searchQuery,limit:200}),observedAt=now(),eventIdByHash=new Map(domain.rows().map(row=>[row.recordHash,row.eventId]));return {state:result.rows.length?'READY':'EMPTY',identity:{id:'w05-audit-event-chain',label:'Application AuditEvent chain',revision:String(domain.truth().eventCount),correlationIds:[],provenanceRefs:['W05AuditDomain.events','AuditProvenanceInteractionCore']},entries:result.rows.map(row=>({id:row.eventId,label:`#${row.sequence} · ${row.action}`,kind:'AUDIT_EVENT',timestamp:row.occurredAt,actorLabel:row.actor,summary:`${row.outcome} · ${row.target}`,parentIds:row.previousHash==='GENESIS'?[]:[eventIdByHash.get(row.previousHash)].filter(Boolean),correlationIds:[row.correlationId],provenanceRefs:[row.recordHash],attributes:{sequence:row.sequence,eventId:row.eventId,occurredAt:row.occurredAt,hash:row.recordHash,recordHash:row.recordHash,previousHash:row.previousHash,outcome:row.outcome,annotationRevisions:domain.annotationsFor(row.eventId).length,hashAlgorithm:'SHA-256',hashIsEncryption:false,databaseImmutabilityClaim:false}})),message:result.rows.length?'Application AuditEvents from the W05 Audit domain. Hash-chain integrity is inspectable; hashing is not encryption.':'No AuditEvent matches the domain search.',observedAt,freshness:{source:'CURRENT_PRODUCT_SESSION_W05_AUDIT_DOMAIN',observedAt,stale:false},truth:{domainSource:'W05AuditDomain.events',commandReceiptSource:false,coverage:'PARTIAL_OBSERVED',databaseImmutabilityClaim:false}};}
  };
  const provenance=new AuditProvenanceInteractionCore(provider);provenance.refresh();
  const reviewSnapshot=()=>createReviewDecisionPresentationSnapshot({id:'audit-review-boundary',title:'Audit review boundary',summary:'Durable AuditEvents are inspectable through the shared Audit/Provenance presentation family; no formal Review Decision is created here.',state:'READ_ONLY',stateLabel:'Read only',stateMessage:'Formal Review authority remains separate from W05 AuditEvent semantics.',direction:'auto',locale:'en',labels:{family:'Audit inspection',criteria:'Criteria',findings:'Formal review findings',decision:'Decision',supersession:'Supersession',unavailable:'Unavailable'},criteria:[{id:'source',label:'Provenance source',detail:'W05 AuditEvent domain/provider projection; SemanticCommandBus receipts are explicitly non-authoritative.',badge:'Provider truth',tone:'info'},{id:'boundary',label:'Shared-family authority boundary',detail:'AuditProvenanceInteractionCore owns presentation/local inspection only.',badge:'Separate',tone:'attention'}],findings:[],decision:null,supersession:null,sourceNote:'AuditProvenanceInteractionCore does not own W05 AuditEvent semantics, persistence, provider data truth or formal Review authority.'});
  const api={
    owner:AUDIT_DOMAIN_OWNER,domain,provider,provenance,consumer,reviewSnapshot,
    search:(query='')=>{searchQuery=String(query||'');const result=domain.search({query:searchQuery});provenance.refresh();return result;},
    verify:()=>{lastIntegrity=domain.verify();return clone(lastIntegrity);},
    annotate:payload=>{const result=domain.annotate(payload);provenance.refresh();return result;},
    refresh:()=>provenance.refresh(),integrity:()=>clone(lastIntegrity),checks:()=>domain.checks(),annotations:()=>domain.annotations.map(clone),truth:()=>Object.freeze({...domain.truth(),surface:'audit',realProductConsumer:true,formalReviewAuthority:false,profileUsedAsProof:false,semanticCommandReceiptsAreAuditEvents:false})
  };
  return Object.freeze(api);
}


/* CG6 durable provider binding. AuditEvent storage/hash-chain ownership remains in the
   approved app-wide AuditEventProvider; this adapter owns only W05 search/verify/annotate semantics. */
type DurableAuditState = {events:AuditEventRow[];pagination:Record<string,unknown>|null;filters:Record<string,unknown>;integrity:{status:string;firstInvalidSequence:number|null;scope:Record<string,unknown>|null;valid?:boolean};annotations:AuditAnnotation[];lastError:Record<string,unknown>|null;providerStorage?:string|null};
export class DurableAuditRuntimeAdapter{
  owner:string;transport:ReturnType<typeof createBoundedLocalRuntimeTransport>;state:DurableAuditState;searchGeneration:number;verifyGeneration:number;
  constructor({transport=createBoundedLocalRuntimeTransport()}={}){this.owner='W05DurableAuditRuntimeAdapter';this.transport=transport;this.searchGeneration=0;this.verifyGeneration=0;this.state={events:[],pagination:null,filters:{},integrity:{status:'UNVERIFIED',firstInvalidSequence:null,scope:null},annotations:[],lastError:null};}
  descriptor(){return {owner:this.owner,semanticOwner:AUDIT_DOMAIN_OWNER,providerOwner:'AuditEventProvider',providerStorage:this.state.providerStorage||'UNVERIFIED_PROVIDER_STORAGE',semanticCommandReceiptsAreAuditEvents:false,hashAlgorithm:'SHA-256',hashIsEncryption:false,databaseImmutabilityProven:false,annotationsStoredSeparately:true,surfaceSemanticsMovedIntoProvider:false};}
  snapshot(){return clone(this.state);}
  async search(filters:Record<string,string|number|null|undefined>={}){
    const generation=++this.searchGeneration,params=new URLSearchParams();
    for(const key of ['actor','action','target','outcome','correlationId','from','to','limit','cursor'])if(filters[key]!=null&&filters[key]!=='')params.set(key,String(filters[key]));
    let r:any;
    try{r=await this.transport.request('GET',`/v1/audit/events${params.size?`?${params.toString()}`:''}`);}
    catch(error){r={ok:false,code:'AUDIT_SEARCH_UNAVAILABLE',reason:String((error as Error)?.message||error)};}
    if(generation!==this.searchGeneration)return {...(r||{}),applied:false,staleResponse:true,code:'AUDIT_STALE_SEARCH_RESPONSE'};
    if(r?.ok===true){
      // A successful HTTP status is not a complete canonical page. Never erase last-good rows.
      if(!Array.isArray(r.events)||r.events.some((event:any)=>!event||typeof event.eventId!=='string'||!event.eventId.trim())||!r.pagination||typeof r.pagination!=='object'||!r.filters||typeof r.filters!=='object'){
        const invalid={ok:false,code:'AUDIT_SEARCH_ENVELOPE_INVALID',applied:false};this.state.lastError=invalid;return invalid;
      }
      this.state.events=r.events.map(clone);this.state.pagination=clone(r.pagination);this.state.filters=clone(r.filters);
      this.state.providerStorage=r.provider?.storage||null;this.state.lastError=null;
    }else this.state.lastError=clone(r||{ok:false,code:'AUDIT_SEARCH_UNAVAILABLE'});
    return r;
  }
  /** Provider pagination is source-bound. Partial pages are never committed as complete history.
      A single watermark is frozen by the provider's cursor on the first page. */
  async searchAll(filters:Record<string,string|number|null|undefined>={}){
    const generation=++this.searchGeneration;
    const seen=new Set<string>(),records:AuditEventRow[]=[];
    let cursor:string|null=null,firstScope:any=null,lastScope:any=null,pageCount=0,providerStorage:string|null=null;
    try{
      const visitedCursors=new Set();
      do{
        ++pageCount;
        const params=new URLSearchParams();
        for(const key of ['actor','action','target','outcome','correlationId','from','to'])if(filters[key]!=null&&filters[key]!=='')params.set(key,String(filters[key]));
        params.set('limit','200');if(cursor)params.set('cursor',cursor);
        const r:any=await this.transport.request('GET',`/v1/audit/events?${params.toString()}`);
        if(generation!==this.searchGeneration)return {ok:false,applied:false,staleResponse:true,code:'AUDIT_STALE_SEARCH_RESPONSE'};
        if(r?.ok!==true||!Array.isArray(r.events)||!r.pagination||typeof r.pagination!=='object'||!r.observedScope||typeof r.observedScope!=='object')throw Error(r?.code||'AUDIT_SEARCH_ENVELOPE_INVALID');
        if(firstScope&& (r.observedScope.watermarkHash!==firstScope.watermarkHash||r.observedScope.count!==firstScope.count))throw Error('AUDIT_PAGINATION_WATERMARK_CHANGED');
        firstScope ||= r.observedScope;lastScope=r.observedScope;
        if(r.provider?.owner&&r.provider.owner!=='AuditEventProvider')throw Error('AUDIT_WRONG_PROVIDER_OWNER');
        if(providerStorage&&r.provider?.storage!==providerStorage)throw Error('AUDIT_PROVIDER_STORAGE_CHANGED');
        providerStorage=r.provider?.storage||providerStorage;
        let prev=records.length?records[records.length-1].sequence:0;
        for(const e of r.events){if(!e||e.schema!=='CEP_AUDIT_EVENT_V1'||typeof e.eventId!=='string'||!e.eventId.trim()||
          !Number.isSafeInteger(e.sequence)||e.sequence<=prev||typeof e.hash!=='string'||!e.hash||seen.has(e.eventId))throw Error('AUDIT_PAGINATION_RECORD_INVALID');
          seen.add(e.eventId);prev=e.sequence;records.push(clone(e));
        }
        if(r.pagination.returned!==r.events.length||r.pagination.cursor!==cursor)throw Error('AUDIT_PAGINATION_ENVELOPE_INVALID');
        const next=r.pagination.nextCursor;
        if(next!==null&& (typeof next!=='string'||!next||!r.events.length||(next===cursor||visitedCursors.has(next))))throw Error('AUDIT_PAGINATION_CURSOR_INVALID');
        if(next!==null)visitedCursors.add(next);
        cursor=next;
      }while(cursor);
      if(!Object.entries(filters).some(([key,value])=>key!=='limit'&&key!=='cursor'&&value!=null&&value!==''&&value!==null)&&lastScope?.count!==records.length)throw Error('AUDIT_PAGINATION_INCOMPLETE_SOURCE_SCOPE');
      this.state.events=records;this.state.pagination={limit:200,cursor:null,nextCursor:null,returned:records.length,pages:pageCount,complete:true};
      this.state.filters=clone(filters);this.state.providerStorage=providerStorage;this.state.lastError=null;
      return {ok:true,events:clone(records),pagination:clone(this.state.pagination),observedScope:lastScope,applied:true};
    }catch(error){
      if(generation!==this.searchGeneration)return {ok:false,applied:false,staleResponse:true,code:'AUDIT_STALE_SEARCH_RESPONSE'};
      const failed={ok:false,code:'AUDIT_PAGINATION_UNAVAILABLE',reason:String((error as Error)?.message||error),applied:false};
      this.state.lastError=failed;return failed;
    }
  }
  /** Read annotation revisions from actual provider after reopen, without fabricating local history. */
  async refreshAnnotations(){
    const generation=this.searchGeneration;
    let cursor:string|null=null,pageCount=0,firstScope:any=null;
    const annotations:AuditAnnotation[]=[],seen=new Set<string>(),revisions=new Set<string>();
    try{
      const visitedCursors=new Set();
      do{
        ++pageCount;
        const params=new URLSearchParams({limit:'200'});if(cursor)params.set('cursor',cursor);
        const r:any=await this.transport.request('GET',`/v1/audit/annotations?${params.toString()}`);
        if(this.searchGeneration!==generation)return {ok:false,applied:false,code:'AUDIT_STALE_ANNOTATIONS_RESPONSE'};
        if(r?.ok!==true||!Array.isArray(r.annotations)||!r.pagination||!r.observedScope)throw Error(r?.code||'AUDIT_ANNOTATION_PROVIDER_UNAVAILABLE');
        if(firstScope&&(r.observedScope.count!==firstScope.count||r.observedScope.watermarkHash!==firstScope.watermarkHash))throw Error('AUDIT_ANNOTATION_WATERMARK_CHANGED');
        firstScope ||=r.observedScope;
        for(const a of r.annotations){const rev=`${a?.eventId}\u0000${a?.revision}`;
          if(!a||a.schema!=='CEP_AUDIT_ANNOTATION_V1'||typeof a.annotationId!=='string'||!a.annotationId||
             typeof a.eventId!=='string'||!Number.isSafeInteger(a.revision)||a.revision<1||seen.has(a.annotationId)||revisions.has(rev))throw Error('AUDIT_ANNOTATION_RECORD_INVALID');
          seen.add(a.annotationId);revisions.add(rev);annotations.push(clone(a));
        }
        if(r.pagination.returned!==r.annotations.length||r.pagination.cursor!==cursor)throw Error('AUDIT_ANNOTATION_PAGE_ENVELOPE_INVALID');
        const next=r.pagination.nextCursor;
        if(next!==null&&(typeof next!=='string'||!next||!r.annotations.length||(next===cursor||visitedCursors.has(next))))throw Error('AUDIT_ANNOTATION_CURSOR_INVALID');
        if(next!==null)visitedCursors.add(next);
        cursor=next;
      }while(cursor);
      if(firstScope?.count!==annotations.length)throw Error('AUDIT_ANNOTATION_COUNT_MISMATCH');
      this.state.annotations=annotations;
      return {ok:true,annotations:clone(annotations),pages:pageCount};
    }catch(error){const failure={ok:false,code:'AUDIT_ANNOTATION_PROVIDER_UNAVAILABLE',reason:String((error as Error)?.message||error)};
      this.state.lastError=failure;return failure;
    }
  }
  async verify(){
    const generation=++this.verifyGeneration;let r:any;
    try{r=await this.transport.request('GET','/v1/audit/verify');}
    catch(error){r={ok:false,code:'AUDIT_VERIFY_UNAVAILABLE',reason:String((error as Error)?.message||error)};}
    if(generation!==this.verifyGeneration)return {...(r||{}),applied:false,staleResponse:true,code:'AUDIT_STALE_VERIFY_RESPONSE'};
    if(r?.ok===true){
      if(typeof r.valid!=='boolean'||!r.observedScope||typeof r.observedScope!=='object'){
        const invalid={ok:false,code:'AUDIT_VERIFY_ENVELOPE_INVALID',applied:false};this.state.lastError=invalid;return invalid;
      }
      this.state.integrity={status:r.valid?'VALID_CHAIN':'INVALID_CHAIN',valid:r.valid,firstInvalidSequence:r.firstInvalidSequence??null,scope:clone(r.observedScope)};this.state.lastError=null;
    }else this.state.lastError=clone(r||{ok:false,code:'AUDIT_VERIFY_UNAVAILABLE'});
    return r;
  }
  async annotate({eventId,note,actor='Local product user',expectedRevision}:{eventId?:string;note?:string;actor?:string;expectedRevision?:number}={}){
    if(typeof eventId!=='string'||!eventId.trim()||typeof note!=='string'||!note.trim())return {ok:false,code:'AUDIT_ANNOTATION_FIELDS_REQUIRED'};
    if(expectedRevision!==undefined&&(!Number.isSafeInteger(expectedRevision)||expectedRevision<0))return {ok:false,code:'AUDIT_EXPECTED_REVISION_INVALID'};
    const readPath=`/v1/audit/events/${encodeURIComponent(eventId)}/annotations`;
    // Bind the command to the provider's current persisted revision; never infer zero
    // from this adapter's session-local annotation cache after a restart.
    if(expectedRevision===undefined){
      try{
        const before:any=await this.transport.request('GET',readPath);
        if(before?.ok!==true||before.eventId!==eventId||!Array.isArray(before.annotations)||before.annotations.some((a:any)=>a.eventId!==eventId||!Number.isSafeInteger(a.revision)||a.revision<1))throw Error('AUDIT_ANNOTATION_PREFLIGHT_INVALID');
        const revisions=before.annotations.map((a:any)=>a.revision);
        if(new Set(revisions).size!==revisions.length)throw Error('AUDIT_ANNOTATION_REVISION_CONFLICT');
        expectedRevision=Math.max(0,...revisions);
      }catch(error){const unknown={ok:false,code:'AUDIT_ANNOTATION_PREFLIGHT_UNAVAILABLE',outcome:'UNKNOWN',reason:String((error as Error)?.message||error)};this.state.lastError=unknown;return unknown;}
    }
    let r:any;
    try{r=await this.transport.request('POST','/v1/audit/annotations',{eventId,actor,note,expectedRevision});}
    catch(error){r={ok:false,code:'AUDIT_ANNOTATION_OUTCOME_UNKNOWN',outcome:'UNKNOWN',reason:String((error as Error)?.message||error)};}
    if(r?.ok===true){
      const a=r.annotation;
      if(!a||typeof a.annotationId!=='string'||!a.annotationId.trim()||a.eventId!==eventId||!Number.isSafeInteger(a.revision)||a.revision!==expectedRevision+1||a.note!==note||a.actor!==actor){
        const invalid={ok:false,code:'AUDIT_ANNOTATION_READBACK_UNCONFIRMED',outcome:'UNKNOWN'};this.state.lastError=invalid;return invalid;
      }
      if(r.eventMutated!==false||typeof r.eventHashBefore!=='string'||!r.eventHashBefore||r.eventHashBefore!==r.eventHashAfter){
        const invalid={ok:false,code:'AUDIT_ANNOTATION_EVENT_INTEGRITY_UNCONFIRMED',outcome:'UNKNOWN'};this.state.lastError=invalid;return invalid;
      }
      let observed:any;
      try{observed=await this.transport.request('GET',readPath);}catch(error){observed={ok:false,reason:String((error as Error)?.message||error)};}
      if(observed?.ok!==true||observed.eventId!==eventId||!Array.isArray(observed.annotations)||!observed.annotations.some((saved:any)=>saved.annotationId===a.annotationId&&saved.eventId===a.eventId&&saved.revision===a.revision&&saved.note===a.note&&saved.actor===a.actor)){
        const invalid={ok:false,code:'AUDIT_ANNOTATION_READBACK_UNCONFIRMED',outcome:'UNKNOWN'};this.state.lastError=invalid;return invalid;
      }
      const seen=this.state.annotations.find(x=>(x as any)?.annotationId===a.annotationId);
      if(seen){if(JSON.stringify(seen)!==JSON.stringify(a))return {ok:false,code:'AUDIT_ANNOTATION_ID_CONFLICT'};return {...r,idempotentReplay:true,applied:false};}
      this.state.annotations.push(clone(a));this.state.lastError=null;
    }else this.state.lastError=clone(r||{ok:false,code:'AUDIT_ANNOTATION_OUTCOME_UNKNOWN',outcome:'UNKNOWN'});
    return r;
  }
  /* AuditEventProvider recomputes every record server side; no client-side per-record claim is made. */
  checks(){return null;}
  truth(){return {owner:this.owner,providerOwner:'AuditEventProvider',eventCount:this.state.events.length,integrityStatus:this.state.integrity.status,firstInvalidSequence:this.state.integrity.firstInvalidSequence,persistence:this.state.providerStorage||'UNVERIFIED_PROVIDER_STORAGE',appendOnlyApplicationContract:true,databaseImmutabilityClaim:false,hashChain:'SHA-256',hashIsEncryption:false,commandReceiptsAreAuditTruth:false,annotationsSeparate:true};}
}
export function createDurableAuditRuntimeAdapter(options={}){return new DurableAuditRuntimeAdapter(options);}
