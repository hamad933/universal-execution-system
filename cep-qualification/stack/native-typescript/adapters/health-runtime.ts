import {createBoundedLocalRuntimeTransport} from './runtime/local-runtime-transport.js';
import type {BoundedLocalRuntimeTransport} from './runtime/local-runtime-transport.js';
import {CollectionTableMatrixPresentationCore} from '../foundation/collection/table-matrix.js';
import type {CollectionTableMatrixDomainAdapter} from '../foundation/collection/table-matrix.js';
import {defineContextDescriptorProvider,describeContextProvider} from '../foundation/global/context-descriptor-contract.js';
import {CONTEXT_INSPECTOR_PRESENTATION} from '../foundation/global/context-inspector.js';

type HealthObservationInput = {
  sourceId?: string; sourceIdentity?: string | null; observedAt?: string;
  freshnessMs?: number; status?: string; kind?: string;
  value?: {depth?: number; state?: string} | null;
  observationId?: string; ageMs?: number; error?: unknown; providerEvidence?: unknown;
  lastKnown?: {status?: string; observedAt?: string; value?: unknown} | null;
};
type HealthObservation = ReturnType<typeof normalizeHealthObservation>;
type HealthSnapshotReceipt = {
  ok?: boolean; code?: string; schema?: string; snapshotKind?: string;
  snapshotRevision?: number; baseRevision?: number; observations?: HealthObservationInput[];
  observedAt?: string; diagnostic?: {observedAt?: string};
  [property: string]: unknown;
};
type HealthAdapterState = {
  observations: HealthObservation[];
  selectedSourceId: string | null;
  currentProviderState: 'AVAILABLE'|'UNAVAILABLE'|'ERROR'|'STALE';
  refreshPhase: 'IDLE'|'FETCHING';
  lastRefresh: HealthSnapshotReceipt|null;
  lastDiagnostic: HealthSnapshotReceipt|null;
  lastError: HealthSnapshotReceipt|null;
  activeLens: string;
};
const LC=(ar,en)=>globalThis.document?.documentElement?.lang==='en'?en:ar;
export const HEALTH_COMMANDS=Object.freeze(['health.refresh','health.inspect','health.diagnose']);
const clone=value=>structuredClone(value);
const observationState=value=>['AVAILABLE_DATA','AVAILABLE_EMPTY','UNAVAILABLE','ERROR','STALE'].includes(value)?value:'UNAVAILABLE';
const truthTone=state=>state==='AVAILABLE_DATA'?'success':state==='AVAILABLE_EMPTY'?'muted':state==='STALE'?'warning':'danger';
const observedAtFor=row=>row?.observedAt||null;
const displayTime=value=>value||'NOT_OBSERVED';

const HEALTH_STATUSES=new Set(['AVAILABLE','UNAVAILABLE','STALE','ERROR']);
// RFC3339 permits a UTC timestamp without fractional seconds. Never treat that
// legitimate provider observation as ERROR solely because Date#toISOString
// emits a redundant `.000` component. Still reject invalid dates/offsets.
const isoValid=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value))return false;
  const millis=Date.parse(value);
  if(!Number.isFinite(millis))return false;
  const padded=value.replace(/\.(\d{1,3})Z$/,(_,digits)=>`.`+digits.padEnd(3,'0')+'Z');
  return new Date(millis).toISOString()===padded.replace(/Z$/,padded.includes('.')?'Z':'.000Z');
};
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
export function normalizeHealthObservation(raw:HealthObservationInput={}){
 const sourceValid=nonempty(raw?.sourceId),identityValid=raw.sourceIdentity==null||nonempty(raw.sourceIdentity);
 const timeValid=isoValid(raw?.observedAt),freshness=raw?.freshnessMs;
 const freshnessValid=Number.isSafeInteger(freshness)&&freshness>0&&Number.isFinite(Date.parse(raw?.observedAt)+freshness);
 const statusValid=HEALTH_STATUSES.has(raw?.status);
 const kindValid=['WorkerLiveness','QueueMetric','Observation'].includes(raw?.kind),worker=raw?.kind==='WorkerLiveness',queue=raw?.kind==='QueueMetric';
 const queueValid=!queue||raw.status!=='AVAILABLE'||(raw.value&&Number.isSafeInteger(raw.value.depth)&&raw.value.depth>=0);
 const workerValid=!worker||raw.status!=='AVAILABLE'||(raw.value&&['ALIVE','EXPIRED','UNKNOWN'].includes(raw.value.state));
 const identity=sourceValid?raw.sourceId:'UNVERIFIED_SOURCE';
 const contractError=sourceValid&&identityValid&&timeValid&&freshnessValid&&statusValid&&kindValid&&queueValid&&workerValid?null:(sourceValid&&identityValid&&timeValid&&freshnessValid&&statusValid&&!kindValid?'HEALTH_KIND_UNRECOGNIZED':'HEALTH_OBSERVATION_INVALID');
 const state=contractError?'ERROR':raw.status==='AVAILABLE'&&worker&&raw.value?.state!=='ALIVE'?(raw.value?.state==='EXPIRED'?'STALE':'UNAVAILABLE'):raw.status==='AVAILABLE'?(queue&&raw.value.depth===0?'AVAILABLE_EMPTY':'AVAILABLE_DATA'):observationState(raw.status);
 return Object.freeze({observationId:nonempty(raw?.observationId)?raw.observationId:null,sourceId:identity,sourceIdentity:identityValid&&nonempty(raw?.sourceIdentity)?raw.sourceIdentity:(sourceValid?raw.sourceId:null),kind:kindValid?raw.kind:'INVALID',state,providerStatus:statusValid?raw.status:'ERROR',observedAt:timeValid?raw.observedAt:null,freshUntil:timeValid&&freshnessValid?new Date(Date.parse(raw.observedAt)+freshness).toISOString():null,ageMs:Number.isFinite(raw?.ageMs)?raw.ageMs:null,workerState:worker&&workerValid?raw?.value?.state||'UNKNOWN':worker?'UNKNOWN':null,value:clone(raw?.value??null),contractError,error:contractError|| (raw.error==null?null:String(raw.error)),lastKnown:clone(raw?.lastKnown??null),providerEvidence:clone(raw?.providerEvidence??null)});
}

export class HealthRuntimeAdapter{
  declare owner:string;
  declare transport:BoundedLocalRuntimeTransport;
  declare clock:()=>number;
  declare observationGeneration:number;
  declare latestSnapshotRevision:number;
  declare latestSnapshotDigest:string|null;
  declare state:HealthAdapterState;
  declare tableAdapter:CollectionTableMatrixDomainAdapter<ReturnType<HealthRuntimeAdapter['rows']>[number]>;
  declare collection:CollectionTableMatrixPresentationCore<ReturnType<HealthRuntimeAdapter['rows']>[number]>;
  declare contextProvider:ReturnType<typeof defineContextDescriptorProvider>;
  constructor({transport=createBoundedLocalRuntimeTransport(),clock=()=>Date.now()}={}){
    this.owner='W05HealthDomainAdapter';
    this.transport=transport;
    this.clock=clock;
    this.observationGeneration=0;this.latestSnapshotRevision=-1;this.latestSnapshotDigest=null;this.state={observations:[],selectedSourceId:null,currentProviderState:'UNAVAILABLE',refreshPhase:'IDLE',lastRefresh:null,lastDiagnostic:null,lastError:null,activeLens:'identity'};
    this.tableAdapter={
      adapterId:'health.observations',
      rows:()=>this.rows(),
      rowId:row=>row.sourceId,
      rowLabel:row=>row.sourceId,
      searchableText:row=>`${row.sourceId} ${row.kind} ${row.state} ${row.workerState||''}`,
      columns:[
        {id:'source',label:'Source',cell:row=>({text:row.sourceId,secondary:row.kind,direction:'ltr'})},
        {id:'state',label:'Observation',cell:row=>({text:row.state,tone:row.kind==='WorkerLiveness'&&row.workerState!=='ALIVE'?'warning':truthTone(row.state)})},
        {id:'freshness',label:'Observed',cell:row=>({text:displayTime(row.observedAt),secondary:row.freshUntil?`fresh until ${row.freshUntil}`:'no freshness claim',direction:'ltr'})}
      ],
      actions:row=>[{id:'health.inspect',label:'Inspect',enabled:Boolean(row.sourceId)},{id:'health.diagnose',label:'Diagnose',enabled:true}]
    };
    this.collection=new CollectionTableMatrixPresentationCore(this.tableAdapter);
    this.contextProvider=defineContextDescriptorProvider({
      id:'health.context',family:'health',owner:this.owner,
      describe:()=>{const row=this.selected(),rows=this.rows(),counts={AVAILABLE_DATA:0,AVAILABLE_EMPTY:0,UNAVAILABLE:0,ERROR:0,STALE:0};for(const item of rows)counts[item.state]=(counts[item.state]||0)+1;const transport=this.transport.descriptor();const latest=rows.map(item=>item.observedAt).filter(Boolean).sort().at(-1)||null;return {id:`health:${row?.sourceId||'empty'}`,providerId:'health.context',family:'health',subject:row?.sourceId||'No observation selected',eyebrow:'Health observation',summary:row?`${row.state} · ${row.kind}`:'Refresh observed state to inspect an exact source.',domainOwner:this.owner,revisionToken:row?.observationId||null,lenses:[
        {id:'identity',label:'Observation truth',tabs:[{id:'current',label:'Current',fields:row?[{id:'state',label:'Epistemic state',value:row.state},{id:'kind',label:'Kind',value:row.kind},{id:'observedAt',label:'Observed at',value:displayTime(row.observedAt),technical:true},{id:'freshUntil',label:'Fresh until',value:row.freshUntil||'NOT_ESTABLISHED',technical:true},{id:'sourceIdentity',label:'Source identity',value:row.sourceIdentity,technical:true},{id:'worker',label:'Worker liveness',value:row.workerState||'NOT_APPLICABLE',technical:true},{id:'error',label:'Provider error',value:row.error||'NONE',technical:true}]:[]}]},
        {id:'domain-context',label:'Domain context',tabs:[
          {id:'sources',label:'المصادر والاعتماديات · Sources',fields:[{id:'transport',label:'Observation transport',value:`${transport.id||'BoundedLocalRuntimeTransport'} @ ${transport.host||'127.0.0.1'}:${transport.port??'DEFAULT'}`,technical:true},{id:'loopback',label:'Loopback only',value:String(transport.loopbackOnly===true),technical:true},{id:'providerState',label:'Provider state',value:String(this.state.currentProviderState),technical:true},{id:'observationCount',label:'Observed sources',value:String(rows.length),technical:true},{id:'stateCounts',label:'State counts',value:`AVAILABLE_DATA=${counts.AVAILABLE_DATA} · AVAILABLE_EMPTY=${counts.AVAILABLE_EMPTY} · UNAVAILABLE=${counts.UNAVAILABLE} · ERROR=${counts.ERROR} · STALE=${counts.STALE}`,technical:true},{id:'latestObservedAt',label:'Latest observed at',value:latest||'NOT_OBSERVED',technical:true},{id:'lastDiagnosticAt',label:'Last durable diagnostic',value:this.state.lastDiagnostic?.observedAt||this.state.lastDiagnostic?.diagnostic?.observedAt||'NOT_RUN',technical:true},{id:'selectedFreshUntil',label:'Selected freshness budget',value:row?.freshUntil||'NOT_ESTABLISHED',technical:true},{id:'dependencies',label:'Dependencies',value:rows.length?rows.map(item=>`${item.kind} ← ${item.sourceIdentity||item.sourceId}`).join(' · '):'NO_OBSERVED_SOURCE'},{id:'owner',label:'Domain owner',value:this.owner,technical:true}]},
          {id:'policy',label:'State policy',fields:[{id:'epistemicStates',label:'Declared states',value:'AVAILABLE_DATA · AVAILABLE_EMPTY · UNAVAILABLE · ERROR · STALE',technical:true},{id:'emptyMeaning',label:'AVAILABLE_EMPTY',value:'رصد فارغ صالح ولا يعني انقطاع المصدر — Valid empty observation; the source is not disconnected.'},{id:'neverGreen',label:'UNAVAILABLE / STALE / ERROR',value:'لا تتحول إلى أخضر أبدًا — never rendered green.'},{id:'persistenceAlias',label:'persistenceHealthAlias',value:'false',technical:true},{id:'queueNotLiveness',label:'queueDepthIsWorkerLiveness',value:'false',technical:true},{id:'refreshNotDiagnostic',label:'refreshCreatesDiagnostic',value:'false',technical:true},{id:'unknownNotGreen',label:'Unknown source renders green',value:'false',technical:true}]}
        ]},
        {id:'notes',label:'Notes',tabs:[{id:'notes',label:'Notes',fields:[{id:'notesOwner',label:'Notes owner',value:'NotesAnnotationCore (shared foundation owner; SC-038)'},{id:'notesRoute',label:'Note commands',value:'Shared Note/Notes commands in the toolbar action set; capability is resolved by the shared owner'},{id:'notesEngine',label:'Health local notes engine',value:'NONE — Health never owns a second notes engine'},{id:'notesScope',label:'Notes scope',value:'Notes attach through the shared owner against the current Health context; no canonical Health observation is mutated'}]}]}
      ]};}
    });
  }
  descriptor(){return {owner:this.owner,semanticOwner:'W05HealthDomain',capabilityOwner:'HealthCapability',collectionOwner:'CollectionTableMatrixPresentationCore',contextOwner:'ContextInspectorHost',transport:this.transport.descriptor(),persistenceHealthAlias:false,observationStates:['AVAILABLE_DATA','AVAILABLE_EMPTY','UNAVAILABLE','ERROR','STALE']};}
  snapshot(){return clone(this.state);}
  deepWorkProjection(){
    const state=this.snapshot(),en=globalThis.document?.documentElement?.lang==='en',T=(ar,enText)=>en?enText:ar;
    const E=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const diagnostic=state.lastDiagnostic;
    const history=state.lastRefresh?`<dl><dt>${T('آخر تحديث للرصد','Last observation refresh')}</dt><dd><bdi dir="ltr">${E(state.lastRefresh.observedAt||'NOT_OBSERVED')}</bdi></dd><dt>${T('حالة المزوّد','Provider state')}</dt><dd>${E(state.currentProviderState)}</dd><dt>${T('مصادر مرصودة','Observed sources')}</dt><dd>${state.observations.length}</dd></dl>`:`<p data-state="unavailable">${T('لم يُسجّل تحديث للرصد في هذه الجلسة.','No observation refresh has been recorded in this session.')}</p>`;
    const diagnostics=diagnostic?`<pre dir="ltr" data-w05-receipt>${E(JSON.stringify(diagnostic,null,2))}</pre>`:`<p data-state="unavailable">${T('لا يوجد إيصال تشخيص دائم بعد. تحديث الرصد لا ينشئ هذا الإيصال.','No durable diagnostic receipt exists. Observation refresh does not create this receipt.')}</p>`;
    return {providerId:'health.deep-work',family:'operational',sourceOwner:this.owner,readOnly:true,ownsCanonicalContent:false,tabContent:{history:{summary:T('سجل الرصد في الجلسة','Session observation history'),html:`<section class="h-bottom"><h3>${T('سجل الرصد','Observation history')}</h3>${history}</section>`},'domain-diagnostics':{summary:T('التشخيص الدائم','Durable diagnostic'),html:`<section class="h-bottom"><style>.h-bottom pre{max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11.5px}</style><h3>${T('إيصال التشخيص الدائم','Durable diagnostic receipt')}</h3>${diagnostics}</section>`}}};
  }
  rows(){const current=this.state.currentProviderState;return this.state.observations.map(row=>{const expired=row.freshUntil&&this.clock()>Date.parse(row.freshUntil);const providerCurrent=current==='AVAILABLE';const observedFailure=row.state==='ERROR'||row.state==='UNAVAILABLE';if(providerCurrent&&(!expired||observedFailure))return clone({...row,current:!expired,lastKnownState:row.state,lastKnownWorkerState:row.workerState});const state=providerCurrent?'STALE':current==='UNAVAILABLE'?'UNAVAILABLE':'ERROR';return clone({...row,state,workerState:row.kind==='WorkerLiveness'?'UNKNOWN':row.workerState,current:false,lastKnownState:row.state,lastKnownWorkerState:row.workerState,currentProviderState:current});});}
  selected(){const rows=this.rows();return rows.find(row=>row.sourceId===this.state.selectedSourceId)||rows[0]||null;}
  select(sourceId){if(sourceId!=null&&!this.rows().some(row=>row.sourceId===sourceId))throw Error('HEALTH_OBSERVATION_UNKNOWN');this.state.selectedSourceId=sourceId;return this.selected();}
  #ingest(result,{diagnostic=false,generation=0}={}){
    if(!result?.ok)return result;
    if(generation!==this.observationGeneration)return {...result,staleResponse:true,applied:false};
    if(result.schema!=='CEP_HEALTH_OBSERVATIONS_V2'||!['FULL_SNAPSHOT','DELTA'].includes(result.snapshotKind)||!Number.isSafeInteger(result.snapshotRevision)||result.snapshotRevision<0||!Array.isArray(result.observations))return {ok:false,code:'HEALTH_OBSERVATION_SNAPSHOT_CONTRACT_REQUIRED'};
    if(result.snapshotRevision<this.latestSnapshotRevision)return {ok:false,applied:false,code:'HEALTH_OBSERVATION_REVISION_ROLLBACK'};
    if(result.snapshotKind==='DELTA'&&result.baseRevision!==this.latestSnapshotRevision)return {ok:false,applied:false,code:'HEALTH_DELTA_BASE_MISMATCH'};
    if(diagnostic&&(!nonempty(result.diagnostic?.diagnosticId)||result.diagnostic?.durable!==true))return {ok:false,applied:false,code:'HEALTH_DURABLE_DIAGNOSTIC_RECEIPT_REQUIRED'};
    const seen=new Set(),updates=[];
    for(const raw of result.observations){
      if(!raw||!nonempty(raw.sourceId)||seen.has(raw.sourceId))return {ok:false,code:'HEALTH_OBSERVATION_DUPLICATE_OR_MISSING_SOURCE'};
      seen.add(raw.sourceId);
      const parsed=normalizeHealthObservation(raw);
      if(parsed.contractError)return {ok:false,code:parsed.contractError,sourceId:raw.sourceId};
      updates.push(parsed);
    }
    const next=result.snapshotKind==='FULL_SNAPSHOT'?new Map():new Map(this.state.observations.map(row=>[row.sourceId,row]));
    for(const row of updates){const prior=next.get(row.sourceId);if(prior&&row.observedAt&&prior.observedAt&&Date.parse(row.observedAt)<Date.parse(prior.observedAt))continue;next.set(row.sourceId,row);}
    const rows=[...next.values()];
    const digest=JSON.stringify(rows.map(row=>[row.sourceId,row.kind,row.state,row.observedAt,row.value,row.providerStatus,row.workerState,row.error,row.sourceIdentity,row.freshUntil,row.providerEvidence,row.lastKnown]).sort((a,b)=>a[0].localeCompare(b[0])));
    if(result.snapshotRevision===this.latestSnapshotRevision){if(digest!==this.latestSnapshotDigest)return {ok:false,code:'HEALTH_EQUAL_REVISION_CONFLICT',applied:false};return {...result,idempotentReplay:true,applied:false};}
    // Transactional commit: no owner fields, diagnostics, or selection change until all checks pass.
    this.state.observations=rows;this.latestSnapshotRevision=result.snapshotRevision;this.latestSnapshotDigest=digest;
    // Successful, validated empty observations are not provider unavailability.
    this.state.currentProviderState='AVAILABLE';
    if(!this.state.selectedSourceId||!next.has(this.state.selectedSourceId))this.state.selectedSourceId=rows[0]?.sourceId||null;
    if(diagnostic)this.state.lastDiagnostic=clone(result);else this.state.lastRefresh=clone(result);
    this.state.lastError=null;return result;
  }
  async refresh(){
    const generation=++this.observationGeneration;this.state.refreshPhase='FETCHING';
    try{
      const r=await this.transport.request('POST','/v1/health/refresh',{});
      if(generation!==this.observationGeneration)return {...(r||{}),staleResponse:true,applied:false};
      if(!r?.ok){this.state.lastError=clone(r||{ok:false,code:'HEALTH_REFRESH_FAILED'});this.state.currentProviderState=['RUNTIME_UNAVAILABLE','RUNTIME_TIMEOUT','FETCH_UNAVAILABLE'].includes(r?.code)?'UNAVAILABLE':'ERROR';return this.state.lastError;}
      const admitted=this.#ingest(r,{diagnostic:false,generation});
      if(!admitted?.ok){this.state.lastError=clone(admitted);this.state.currentProviderState='ERROR';}return admitted;
    }catch(error){
      if(generation!==this.observationGeneration)return {ok:false,code:'HEALTH_REFRESH_STALE_FAILURE',staleResponse:true,applied:false};
      const failure={ok:false,code:'HEALTH_PROVIDER_REFRESH_FAILED',reason:String(error?.message||error)};this.state.lastError=failure;this.state.currentProviderState='UNAVAILABLE';return failure;
    }finally{if(generation===this.observationGeneration)this.state.refreshPhase='IDLE';}
  }
  inspect({sourceId}:{sourceId?:string}={}){
    const id=sourceId??this.state.selectedSourceId??this.state.observations[0]?.sourceId;
    if(!id)return {ok:false,code:'HEALTH_OBSERVATION_REQUIRED'};
    const row=this.rows().find(item=>item.sourceId===id);
    if(!row)return {ok:false,code:'HEALTH_OBSERVATION_UNKNOWN'};
    this.state.selectedSourceId=id;
    this.collection.selectOnly(id);
    return {ok:true,observation:clone(row),observedAt:observedAtFor(row)};
  }
  async diagnose(){
    const generation=++this.observationGeneration;
    try{
      const r=await this.transport.request('POST','/v1/health/diagnostic',{requestedBy:'health-surface'});
      if(generation!==this.observationGeneration)return {...(r||{}),staleResponse:true,applied:false};
      if(!r?.ok){this.state.lastError=clone(r||{ok:false,code:'HEALTH_DIAGNOSTIC_FAILED'});this.state.currentProviderState=['RUNTIME_UNAVAILABLE','RUNTIME_TIMEOUT','FETCH_UNAVAILABLE'].includes(r?.code)?'UNAVAILABLE':'ERROR';return this.state.lastError;}
      const admitted=this.#ingest(r,{diagnostic:true,generation});if(!admitted?.ok){this.state.lastError=clone(admitted);this.state.currentProviderState='ERROR';}return admitted;
    }catch(error){if(generation!==this.observationGeneration)return {ok:false,code:'HEALTH_DIAGNOSTIC_STALE_FAILURE',staleResponse:true,applied:false};const failure={ok:false,code:'HEALTH_DIAGNOSTIC_FAILED',reason:String(error?.message||error)};this.state.lastError=failure;this.state.currentProviderState='UNAVAILABLE';return failure;}
  }
  availability(id,payload:{sourceId?:string}={}){
    if(id==='health.refresh')return true;
    if(id==='health.inspect'){
      const requested=payload?.sourceId;
      if(requested&&!this.rows().some(row=>row.sourceId===requested))return 'Observation source is not in the current observation set';
      return Boolean(requested||this.selected())||'Select an observed source';
    }
    if(id==='health.diagnose')return true;
    return 'Unknown Health command';
  }
  mount({stage,registry,workspace,button,esc,onDeepRender=null}){
    /* Arabic-first surface language (CEP-VIS-001-FINAL §2.2/§12). Identifiers, timestamps and
       digests stay in isolated LTR <bdi> spans; product copy is Arabic with an English secondary
       line so the reference structure is legible while the Owner product-language decision is
       still pending. No product fact is asserted that the adapter did not observe. */
    const E=value=>typeof esc==='function'?esc(value):String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const B=value=>`<bdi dir="ltr">${E(value)}</bdi>`;
    const STATE={
      AVAILABLE_DATA:{tone:'ok',icon:'✓',ar:'متاح ببيانات',en:'Available with data',noteAr:'رصد حالي متاح، ولا يوجب أي إجراء.',noteEn:'Current observation available; no action required.'},
      AVAILABLE_EMPTY:{tone:'muted',icon:'○',ar:'متاح · دون سجلات',en:'Available · no records',noteAr:'رصد فارغ صالح، ولا يعني انقطاع المصدر.',noteEn:'Valid empty observation; the source is not disconnected.'},
      STALE:{tone:'warn',icon:'⚠',ar:'تجاوز حدّ الحداثة',en:'Past freshness budget',noteAr:'تجاوز الرصد حدّ حداثته المسموح.',noteEn:'Observation is past its declared freshness budget.'},
      UNAVAILABLE:{tone:'bad',icon:'✕',ar:'غير متاح',en:'Unavailable',noteAr:'تعذّر الوصول إلى المصدر وقت الرصد.',noteEn:'Source unreachable at observation time.'},
      ERROR:{tone:'bad',icon:'✕',ar:'خطأ في الرصد',en:'Observation error',noteAr:'فشل جلب الرصد أو تحليله، مع الاحتفاظ بآخر رصد معروف.',noteEn:'Fetch or parse failed; the last known observation is retained.'}
    };
    const NEXT={
      AVAILABLE_DATA:['health.inspect','عرض التفاصيل','View details'],
      AVAILABLE_EMPTY:['health.inspect','عرض التفاصيل','View details'],
      STALE:['health.refresh','إعادة المحاولة','Retry observation'],
      UNAVAILABLE:['health.diagnose','تشغيل تشخيص','Run durable diagnostic'],
      ERROR:['health.diagnose','تشغيل تشخيص','Run durable diagnostic']
    };
    const meta=state=>STATE[state]||STATE.UNAVAILABLE;
    const blocking=state=>state==='UNAVAILABLE'||state==='ERROR';
    const ageOf=iso=>{if(!iso)return LC('غير مرصود','Not observed');const base=Date.parse(iso);if(!Number.isFinite(base))return LC('غير مرصود','Not observed');const s=Math.max(0,Math.round((Date.now()-base)/1000));if(s<60)return LC(`منذ ${s} ثانية`,`${s}s ago`);const m=Math.round(s/60);if(m<60)return LC(`منذ ${m} دقيقة`,`${m}m ago`);const h=Math.round(m/60);if(h<24)return LC(`منذ ${h} ساعة`,`${h}h ago`);const d=Math.round(h/24);return LC(`منذ ${d} يوم`,`${d}d ago`)};
    const render=()=>{
      const state=this.snapshot(),rows=this.collection.snapshot().visibleRows,selected=this.selected();
      const summary={AVAILABLE_DATA:0,AVAILABLE_EMPTY:0,UNAVAILABLE:0,ERROR:0,STALE:0};
      for(const row of rows)summary[row.state]=(summary[row.state]||0)+1;
      const ok=summary.AVAILABLE_DATA+summary.AVAILABLE_EMPTY,warn=summary.STALE,bad=summary.UNAVAILABLE+summary.ERROR;
      const diagnostic=state.lastDiagnostic?.diagnostic||null;
      const latest=rows.map(row=>row.observedAt).filter(Boolean).sort().at(-1)||null;
      const sel=selected||rows[0]||null,selMeta=meta(sel?.state);
      const next= NEXT[sel?.state]||NEXT.UNAVAILABLE;

      /* ---- CENTER: reference architecture = component status table + selected-component detail ---- */
      stage.innerHTML=`<style>
      [data-w05-surface="health"]{display:grid;gap:14px;min-width:0}
      .h-head{display:grid;gap:4px;margin-block-start:26px}.h-head h1{margin:0;font-size:clamp(20px,2vw,27px);display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.h-head h1 small{font-size:13px;font-weight:600;color:var(--text3)}
      .h-lead{margin:0;color:var(--text2);max-width:78ch;line-height:1.6}
      .h-sec{border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--panel) 94%,transparent);padding:12px;min-width:0}
      .h-sec>h2{margin:0 0 3px;font-size:15px}.h-sub{display:block;font:600 10px var(--mono);text-transform:uppercase;letter-spacing:.07em;color:var(--text3);margin-bottom:10px}
      .h-table-wrap{overflow-x:auto;max-width:100%;border:1px solid var(--line);border-radius:10px}
      table.h-table{width:100%;border-collapse:collapse;table-layout:fixed}
      .h-table th,.h-table td{padding:8px 7px;border-bottom:1px solid var(--line);text-align:start;vertical-align:middle;overflow-wrap:anywhere;word-break:normal}
      .h-table th{font-size:11px;color:var(--text3);background:color-mix(in srgb,var(--panel) 96%,transparent);line-height:1.35}
      .h-table th strong{display:block;color:var(--text2);font-size:12px}
      .h-table th em{font-style:normal;font:600 9.5px var(--mono);opacity:.75}
      .h-table td small{display:block;color:var(--text3);font-size:10.5px;margin-top:2px}
      .h-table tr[data-health-row]:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}.h-table tr[data-selected="true"]{background:rgba(255,255,255,.05);outline:2px solid var(--accent);outline-offset:-2px}
      .h-state{display:flex;align-items:center;gap:6px;font-weight:650;font-size:12px;line-height:1.3}
      .h-state bdi{font:600 10px var(--mono);opacity:.8;font-weight:600}
      .h-badge{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;font-size:11px;border:1.5px solid currentColor;flex:none}
      [data-tone="ok"]{color:#37d67a}[data-tone="warn"]{color:#f0b429}[data-tone="bad"]{color:#ff6b6b}[data-tone="muted"]{color:#9fb0c6}
      .h-time{display:grid;gap:1px}
      .h-time .h-age{font-size:11px;color:var(--text2);white-space:nowrap}
      .h-time bdi{font-family:var(--mono);font-size:10.5px;white-space:nowrap}
      .h-rowbtn{border:1px solid var(--line);border-radius:8px;background:#152438;color:inherit;padding:6px 10px;cursor:pointer;white-space:nowrap;font-size:12px}
      .h-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px}
      .h-card{border:1px solid var(--line);border-radius:11px;background:#0d1622;padding:11px;min-width:0;display:grid;gap:7px;align-content:start}
      .h-card>h3{margin:0;font-size:13px;display:flex;align-items:center;gap:7px}
      .h-card dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 10px;font-size:12px}
      .h-card dt{color:var(--text3);white-space:nowrap}.h-card dd{margin:0;overflow-wrap:anywhere;text-align:end}
      .h-card p{margin:0;font-size:12px;line-height:1.55;color:var(--text2)}
      .h-card p.en{color:var(--text3);font-size:11px}
      .h-count{display:flex;gap:9px;flex-wrap:wrap;font:600 12px var(--mono)}
      .h-lead2{margin:0 0 8px;color:var(--text2);font-size:12px}
      .h-diag{display:grid;gap:8px}
      .h-diag dl{margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px}
      .h-diag dl>div{border:1px solid var(--line);border-radius:9px;padding:8px 10px;background:#0d1622}
      .h-diag dt{font-size:11px;color:var(--text3)}.h-diag dd{margin:3px 0 0;font-size:13px;font-weight:650;overflow-wrap:anywhere}
      @media(max-width:760px){.h-table th,.h-table td{padding:7px 8px}}
      </style>
      <div data-w05-surface="health" data-health-refresh-phase="${E(state.refreshPhase)}">
        <header class="h-head"><div class="m0-eyebrow"><bdi dir="ltr"></bdi></div><h1>${LC("الصحة التشغيلية ","Operational health ")}<small>${LC("Operational Health","System status")}</small></h1><p class="h-lead">${LC("مراقبة لحالة مكوّنات النظام وعملياتها وضمان استمراريتها وسلامة بياناتها. تحديث الرصد يرصد فقط ولا يستعيد المزود ولا ينشئ تشخيصًا دائمًا.","Observe system components, continuity and data integrity. Refresh only observes; it does not recover the provider or create a durable diagnostic.")}</p></header>
        <section class="h-sec"><h2>${LC("حالة المكوّنات","Component status")}</h2><p role="status" aria-live="polite" class="h-lead2" data-health-provider-state="${E(state.refreshPhase==='FETCHING'?'CHECKING':state.currentProviderState)}">${LC('حالة مصدر المراقبة','Observation provider')}: ${B(state.refreshPhase==='FETCHING'?'CHECKING':state.currentProviderState)} · ${LC('تُعرض الأرصاد السابقة بمصدرها وتاريخها دون افتراض السلامة.','Prior observations retain their source and time; no assumed healthy state.')}</p><span class="h-sub">Component status</span>
          ${rows.length?`<div class="h-table-wrap"><table class="h-table"><thead><tr><th scope="col" style="width:23%"><strong>${LC("المكوّن","Component")}</strong><em>COMPONENT</em></th><th scope="col" style="width:19%"><strong>${LC("الحالة التشغيلية","Operational state")}</strong><em>STATE</em></th><th scope="col" style="width:18%"><strong>${LC("آخر فحص","Last check")}</strong><em>LAST CHECK</em></th><th scope="col" style="width:25%"><strong>${LC("الملاحظة المختصرة","Recorded note")}</strong><em>RECORDED NOTE</em></th><th scope="col" style="width:15%"><strong>${LC("الإجراء التالي","Next action")}</strong><em>NEXT ACTION</em></th></tr></thead><tbody>${rows.map(row=>{const m=meta(row.state),n=NEXT[row.state]||NEXT.UNAVAILABLE;return `<tr data-health-row="${E(row.sourceId)}" tabindex="0" role="row" aria-label="${E(LC('افحص المصدر','Inspect source'))}: ${E(row.sourceId)}" aria-selected="${row.sourceId===sel?.sourceId}" data-selected="${row.sourceId===sel?.sourceId}"><td><strong dir="auto">${E(row.sourceId)}</strong><small>${E(row.kind)}${row.workerState?` · ${B(row.workerState)}`:''}</small></td><td><span class="h-state" data-tone="${m.tone}" data-health-state="${E(row.state)}"><span class="h-badge" aria-hidden="true">${m.icon}</span><span dir="auto">${E(LC(m.ar,m.en))}</span></span><small><bdi dir="ltr">${E(row.state)}</bdi></small></td><td><span class="h-time"><span class="h-age">${E(ageOf(row.observedAt))}</span><bdi dir="ltr">${E((row.observedAt||'NOT_OBSERVED').slice(11)||'NOT_OBSERVED')}</bdi><small><bdi dir="ltr">${row.freshUntil?E(row.freshUntil.slice(11)):'no freshness claim'}</bdi></small></span></td><td dir="auto">${E(LC(m.noteAr,m.noteEn))}</td><td><button type="button" class="h-rowbtn" data-health-next="${E(row.sourceId)}" data-health-next-command="${E(n[0])}">${E(LC(n[1],n[2]))}</button></td></tr>`}).join('')}</tbody></table></div>`:`<p class="state-token" data-state="empty"><strong>${LC("لا توجد رصود بعد","No observations yet")}</strong> · No observation has been recorded yet. This is an explicit empty state, not a healthy-state claim.</p>`}
        </section>
        <section class="h-sec"><h2>${LC("تفاصيل المكوّن المحدد","Selected component details")}</h2><span class="h-sub">Selected component details</span>
          <p class="h-lead2">${LC("عرض تفصيل حالة التحقق الحالي للمكوّن المحدد، ثم طلب إجراء واحد ملائم له.","Inspect the selected component’s current observed state, then request an appropriate action.")}</p>
          ${sel?`<div class="h-cards">
            <article class="h-card"><h3 data-tone="${summary[sel.state]!==undefined?'muted':'muted'}">${LC("ملخص آخر فحص ","Last check summary ")}<small class="h-sub" style="margin:0">Last check</small></h3><dl><dt>${LC("تاريخ آخر رصد","Last observed at")}</dt><dd>${B(displayTime(sel.observedAt))}</dd><dt>${LC("النتيجة","Outcome")}</dt><dd>${E(LC(`${ok} متاح · ${warn} تنبيه · ${bad} حجب`,`${ok} available · ${warn} warning · ${bad} blocking`))}</dd><dt>${LC("حد الصلاحية","Freshness limit")}</dt><dd>${B(sel.freshUntil||'NOT_ESTABLISHED')}</dd></dl><div class="h-count"><span data-tone="ok">✓ ${ok}</span><span data-tone="warn">⚠ ${warn}</span><span data-tone="bad">✕ ${bad}</span></div></article>
            <article class="h-card"><h3>${LC("حالة الحجب ","Blocking state ")}<small class="h-sub" style="margin:0">Blocking state</small></h3><p class="h-state" data-tone="${blocking(sel.state)?'bad':'ok'}"><span class="h-badge" aria-hidden="true">${blocking(sel.state)?'✕':'✓'}</span>${LC(blocking(sel.state)?'نشطة':'غير نشطة',blocking(sel.state)?'Active':'Inactive')}<small>${blocking(sel.state)?'ACTIVE':'INACTIVE'}</small></p><dl><dt>${LC("نوع الحجب","Blocking type")}</dt><dd>${B(blocking(sel.state)?sel.state:'NONE')}</dd><dt>${LC("المصدر","Source")}</dt><dd>${B(sel.sourceId)}</dd><dt>${LC("تاريخ البداية","Started at")}</dt><dd>${B(displayTime(sel.observedAt))}</dd></dl></article>
            <article class="h-card"><h3>${LC("تفاصيل مختصرة ","Brief detail ")}<small class="h-sub" style="margin:0">Brief detail</small></h3><p dir="auto">${E(LC(selMeta.noteAr,selMeta.noteEn))}</p><p class="en">${E(selMeta.noteEn)}</p><dl><dt>${LC("النوع","Kind")}</dt><dd>${B(sel.kind)}</dd><dt>${LC("حالة الرصد","Observation state")}</dt><dd data-health-selected-state="${E(sel.state)}">${B(sel.state)}</dd><dt>${LC("الخطأ","Error")}</dt><dd>${B(sel.error||'NONE')}</dd>${sel.lastKnown?`<dt>${LC('آخر حالة معروفة','Last known state')}</dt><dd>${B(sel.lastKnown.status||'UNKNOWN')} · ${B(sel.lastKnown.observedAt||'NOT_OBSERVED')}</dd>`:''}</dl></article>
            <article class="h-card"><h3>${LC("الإجراء التالي المقترح ","Suggested next action ")}<small class="h-sub" style="margin:0">Suggested next action</small></h3><p class="h-state" data-tone="ok"><span class="h-badge" aria-hidden="true">⚙</span>${E(LC(next[1],next[2]))}<small>${B(next[0])}</small></p><p dir="auto">${LC("إجراء واحد مناسب لحالة المكوّن الحالية؛ لا يؤدي هذا الإجراء إلى إصلاح المزود أو استعادته.","An action suited to the current observation; it does not repair or recover the provider.")}</p><p><button type="button" class="h-rowbtn" data-health-next="${E(sel.sourceId)}" data-health-next-command="${E(next[0])}">${E(LC(next[1],next[2]))}</button></p></article>
          </div>`:`<p class="state-token" data-state="empty"><strong>${LC("لا يوجد مكوّن محدد","No component selected")}</strong> · Refresh observed state to select an exact component.</p>`}
        </section>
        <section class="h-sec h-diag"><h2>${LC("آخر تشخيص دائم","Last durable diagnostic")}</h2><span class="h-sub">Last durable diagnostic</span>
          <p class="h-lead2">${LC("هذا ملخّص مختصر لآخر تشخيص دائم. الإيصال الكامل يظهر في مساحة العمل المؤقتة أسفل الشاشة. إجراء ","The complete durable diagnostic receipt is available in the bottom shelf. Only ")}<bdi dir="ltr">health.diagnose</bdi>${LC(" فقط هو ما ينشئ سجل تشخيص؛ عمليتا "," creates a diagnostic record; ")}<bdi dir="ltr">refresh</bdi>${LC(" لا تزيدان العدّاد."," do not increment its count.")}</p>
          ${diagnostic?`<dl><div><dt>${LC("الحالة","State")}</dt><dd>${B(diagnostic.status||'UNKNOWN')}</dd></div><div><dt>${LC("دائم","Durable")}</dt><dd>${B(String(diagnostic.durable===true))}</dd></div><div><dt>${LC("طُلب بواسطة","Requested by")}</dt><dd>${B(diagnostic.requestedBy||'health-surface')}</dd></div><div><dt>${LC("عدد الرصود","Observation count")}</dt><dd>${B(String(diagnostic.observationCount??diagnostic.observations?.length??rows.length))}</dd></div><div><dt>${LC("وقت آخر رصد","Latest observation time")}</dt><dd>${B(latest||'NOT_OBSERVED')}</dd></div><div><dt>${LC("مزوّد الرصد","Observation provider")}</dt><dd>${B(state.currentProviderState)}</dd></div></dl>`:`<p class="state-token" data-state="unavailable"><strong>${LC("لم يُنفَّذ تشخيص بعد","No diagnostic has run yet")}</strong> · No durable diagnostic has been run in this session. <bdi dir="ltr">refresh</bdi> never creates one.</p>`}
        </section>
      </div>`;

      /* ---- LEFT: structure/navigation only (contract §3.2) ---- */
      const left=document.createElement('section');left.className='h-nav';
      left.innerHTML=`<style>.h-nav{display:grid;gap:10px;min-width:0}.h-nav-sum{display:flex;flex-wrap:wrap;gap:6px}.h-nav-chip{border:1px solid var(--line);border-radius:999px;padding:4px 8px;font:600 10.5px var(--mono);white-space:nowrap}.h-nav-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}.h-nav-list li{min-width:0}.h-nav-item{display:grid;grid-template-columns:auto minmax(0,1fr);gap:9px;align-items:center;width:100%;text-align:start;border:1px solid var(--line);border-radius:9px;background:transparent;color:inherit;padding:9px;cursor:pointer}.h-nav-item[aria-pressed="true"]{border-color:var(--accent);background:rgba(255,255,255,.05)}.h-nav-item .h-badge{width:22px;height:22px}.h-nav-item strong{display:block;overflow-wrap:anywhere;font-size:12.5px}.h-nav-item small{display:block;color:var(--text3);font-size:11px;overflow-wrap:anywhere}</style>
      <div class="h-nav-sum" dir="ltr">${Object.entries(summary).map(([key,value])=>`<span class="h-nav-chip" data-tone="${meta(key).tone}" data-health-summary="${E(key)}">${E(key)} · ${value}</span>`).join('')}</div>
      <ul class="h-nav-list">${rows.length?rows.map(row=>{const m=meta(row.state);return `<li><button type="button" class="h-nav-item" data-health-source="${E(row.sourceId)}" aria-pressed="${row.sourceId===sel?.sourceId}"><span class="h-badge" data-tone="${m.tone}" aria-hidden="true">${m.icon}</span><span><strong dir="auto">${E(row.sourceId)}</strong><small>${E(row.kind)} · ${E(LC(m.ar,m.en))}</small><small>${B(displayTime(row.observedAt))}</small></span></button></li>`}).join(''):`<li><p class="state-token" data-state="empty"><strong>${LC("لا توجد مصادر مرصودة","No observed sources")}</strong> · No observed source yet; this is not a healthy-state claim.</p></li>`}</ul>`;
      const leftHost=workspace.region('LEFT',{node:left,label:LC('المكوّنات المراقبة','Observed components')});

      /* ---- RIGHT: profile lenses (identity · domain-context · notes) through the shared ContextInspector presentation ---- */
      const right=document.createElement('aside');right.className='h-ctx';
      const described=describeContextProvider(this.contextProvider,{});
      const descriptor=described.ok?described.descriptor:null;
      const lenses=descriptor?.lenses||[];
      const activeLens=lenses.find(item=>item.id===this.state.activeLens)||lenses[0]||null;
      const fieldRows=lens=>lens?lens.tabs.map(tab=>`<section class="h-ctx-block"><div><h3 dir="auto">${E(tab.label)}</h3>${tab.fields.length?`<dl class="h-ctx-fields">${tab.fields.map(field=>`<div class="h-ctx-field"><dt>${E(field.label)}</dt><dd dir="${E(field.direction||'auto')}"${field.technical?' class="h-technical"':''}>${field.value==null||field.value===''?'—':E(field.value)}</dd></div>`).join('')}</dl>`:`<p class="state-token" data-state="empty">${E(tab.emptyMessage||'لا توجد حقول متاحة بعد · No field is available for this lens yet.')}</p>`}</div></section>`).join(''):'';
      right.innerHTML=`<style>.h-ctx{display:grid;gap:10px;min-width:0}.h-ctx-lenses{font-size:10.5px;padding-bottom:7px;border-bottom:1px solid var(--line);flex-wrap:wrap!important;row-gap:4px!important;align-items:center!important}.h-ctx-lenses .lensbtn{height:26px!important;min-width:0!important;padding:4px 9px!important;font-size:10.5px!important;font-weight:600;flex-direction:row!important;align-items:center!important;gap:5px!important;border-radius:7px!important}.h-ctx-lenses .lensbtn .lenslabel{font-size:10.5px!important;font-weight:600;letter-spacing:0}.h-ctx-block{display:grid;gap:7px;border:1px solid var(--line);border-radius:11px;background:#0d1622;padding:11px;min-width:0}.h-ctx-block h3{margin:0;font-size:13px}.h-ctx-fields{margin:0;display:grid;gap:6px}.h-ctx-field{display:grid;grid-template-columns:minmax(84px,38%) minmax(0,1fr);gap:8px;align-items:baseline;font-size:11.5px}.h-ctx-field dt{color:var(--text3)}.h-ctx-field dd{margin:0;overflow-wrap:anywhere;text-align:end}.h-ctx-field dd.h-technical{font:600 10.5px var(--mono);direction:ltr;unicode-bidi:isolate}</style>
      ${descriptor?`<nav class="context-lenses h-ctx-lenses" role="tablist" aria-label="عدسات سياق الصحة · Health context lenses">${CONTEXT_INSPECTOR_PRESENTATION.renderLensTabs(descriptor.lenses,activeLens?.id,{controlsId:'health-context-panel'})}</nav>`:''}
      <section id="health-context-panel" role="tabpanel" aria-label="${E(activeLens?.label||'Context')}">${fieldRows(activeLens)}</section>`;
      right.querySelectorAll<HTMLElement>('[data-context-lens]').forEach(button=>button.addEventListener('click',()=>{this.state.activeLens=button.dataset.contextLens||'identity';render();}));
      workspace.region('RIGHT',{node:right,label:LC('السياق','Context')});

      /* ---- BOTTOM: temporary deep workspace (full durable receipt) ---- */
      const bottom=document.createElement('section');bottom.className='h-bottom';
      bottom.innerHTML=`<style>.h-bottom pre{max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11.5px;background:#070d16;border:1px solid var(--line);border-radius:9px;padding:10px}</style>
      <p class="h-lead2">${LC("التشخيص الدائم الكامل — ","Complete durable diagnostic — ")}<bdi dir="ltr">health.diagnose</bdi>${LC(" فقط ينشئ هذا الإيصال؛ التحديث لا يغيّره."," alone creates this receipt; refresh does not change it.")}</p>
      ${diagnostic||state.lastDiagnostic?`<pre dir="ltr" data-w05-receipt>${E(JSON.stringify(state.lastDiagnostic,null,2))}</pre>`:`<p class="state-token" data-state="unavailable"><strong>${LC("لا يوجد تشخيص دائم بعد","No durable diagnostic yet")}</strong> · No durable diagnostic receipt exists. A refresh never creates one; run the durable diagnostic to record it.</p>`}`;
      if(onDeepRender)onDeepRender();else workspace.region('BOTTOM',{node:bottom,label:LC('التشخيص الدائم','Durable diagnostic'),summary:LC('الإيصال الكامل لآخر تشخيص دائم؛ التحديث لا ينشئ سجل تشخيص.','Complete receipt for the latest durable diagnostic; refresh does not create a diagnostic record.')});
      (leftHost||stage).querySelectorAll?.('[data-health-source]').forEach(element=>element.addEventListener('click',()=>{this.inspect({sourceId:(element as HTMLElement).dataset.healthSource});render();}));
      stage.querySelectorAll('tr[data-health-row]').forEach(element=>{const inspect=()=>{this.inspect({sourceId:(element as HTMLElement).dataset.healthRow});render();};element.addEventListener('click',inspect);element.addEventListener('keydown',event=>{if((event as KeyboardEvent).key==='Enter'||(event as KeyboardEvent).key===' '){event.preventDefault();inspect();}});});
      stage.querySelectorAll('[data-health-next]').forEach(element=>element.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const command=(element as HTMLElement).dataset.healthNextCommand;const sourceId=(element as HTMLElement).dataset.healthNext;if(command==='health.inspect'){this.inspect({sourceId});render();return;}if(command==='health.refresh'||command==='health.diagnose'){execute(command,{});return;}}));
      workspace.refreshToolbar?.();
      return state;
    };
    const receiptFor=(command,result)=>{
      if(!result?.ok)return `Health action failed · ${result?.code||result?.reason||'UNKNOWN'}`;
      if(command==='health.diagnose')return `Durable diagnostic receipt recorded · ${result.diagnostic?.diagnosticId||'RECORDED'} · refresh never creates one`;
      if(command==='health.inspect')return `Observation inspected · selection bound to ${result.observation?.sourceId||'unknown'} · inspect records no receipt`;
      return 'Observation refresh receipt recorded · session-local observation, not a durable diagnostic';
    };
    const execute=async(command,payload={})=>{
      const r=command==='health.refresh'?await this.refresh():command==='health.diagnose'?await this.diagnose():this.inspect(payload);
      workspace.status(receiptFor(command,r),r.ok?'info':'error');
      render();
      return r;
    };
    registry.register('health.refresh',this.owner,'Refresh observed state',payload=>execute('health.refresh',payload),()=>this.availability('health.refresh'));
    registry.register('health.inspect',this.owner,'Inspect observation',payload=>execute('health.inspect',payload),payload=>this.availability('health.inspect',payload));
    registry.register('health.diagnose',this.owner,'Run durable diagnostic',payload=>execute('health.diagnose',payload),()=>this.availability('health.diagnose'));
    render();
    queueMicrotask(async()=>{await this.refresh();render();});
    return {owner:this.owner,collectionOwner:'CollectionTableMatrixPresentationCore',contextOwner:'ContextInspectorHost',render};
  }
}
export function createHealthRuntimeAdapter(options={}){return new HealthRuntimeAdapter(options)}
