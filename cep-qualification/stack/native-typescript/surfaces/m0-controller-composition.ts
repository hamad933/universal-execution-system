import {createEnterpriseAdapter} from '../adapters/w03-enterprise.js';
import {spatialTypedContextDescriptor,spatialSelectionCommandActions} from '../adapters/context-spatial.js';
import {createResultsBottomProvider} from '../adapters/results/bottom-provider.js';
import {bindFormWorkingInput} from '../adapters/persistence/form-working-input.js';
import {bindManualInternalSource} from '../adapters/manual_ai/internal-source-binding.js';
import {mountMasteryProviderControls} from './mastery/provider-controls.js';
import {bindInternalMastery} from '../adapters/mastery/internal-client.js';
import {createFamilyKeymapDescriptor} from '../foundation/global/input-keymap.js';
import type {SemanticCommand} from '../foundation/global/commands.js';
// The application shell owns the runtime debug/inspection facade; no new provider is created here.
export const cepRuntimeWindow=window as Window&{CEPFoundation?:NonNullable<Window['CEPFoundation']>&Record<string,unknown>};
import {productText as T,commandPresentationLabel} from '../foundation/global/preferences/language-policy.js';
import {ResultsPersistenceClient,DomainWorkingStateClient,bindDomainWorkingPersistence,registerDomainRecoveryCommand,captureDomainWorkingSnapshot,captureDomainWorkingSnapshotAsync,captureSharedWorkingSnapshot,sameDomainWorkingSnapshots} from '../adapters/persistence/domain-state-client.js';
import {RelationDomainAdapter} from '../foundation/relations.js';
import {SpatialView} from '../foundation/spatial.js';
import {TodayProjectionDomainAdapter} from '../adapters/today/domain.js';
import {RQDomainAdapter} from '../adapters/rq/domain.js';
import {ResearchQualityReadClient} from '../adapters/rq/read-client.js';
import {VisualizeDomainAdapter} from '../adapters/visualize/domain.js';
import {CepInternalVisualizeProvider} from '../adapters/visualize/internal-provider.js';
import {bindTodaySurface,composeTodayOrchestrationPresentation} from './today/surface.js';
import {bindRqSurface} from './rq/surface.js';
import {mountRqWorkspace,refreshRqWorkspace,RQ_COMPOSITION_OWNER} from './rq/composition.js';
import {bindShellSurfaceCommands} from './shell/surface.js';
import {bindLibrarySurface} from './library/surface.js';
import {bindLearnSurface} from './learn/surface.js';
import {bindVisualizeSurface,mountVisualizeFourViewComposition} from './visualize/surface.js';
import {W03EnterpriseDomain} from '../adapters/enterprise/domain.js';
import {W03LabDomain} from '../adapters/labs/domain.js';
import {W03ResultsDomain} from '../adapters/results/domain.js';
import {W03ScenarioDomain} from '../adapters/scenarios/domain.js';
import {W03RunDomain} from '../adapters/runs/domain.js';
import {composeEnterpriseSurface} from './enterprise/index.js';
import {renderEnterpriseSurface} from './enterprise/presentation.js';
import {composeLabsSurface} from './labs/index.js';
import {composeResultsSurface} from './results/index.js';
import {renderResultsSurface} from './results/presentation.js';
import {composeScenariosSurface} from './scenarios/index.js';
import {createScenarioRevisionResolver} from './scenarios/revision-resolver.js';
import {composeRunsSurface} from './runs/index.js';
import {renderRunsSurface} from './runs/presentation.js';
import {W04EvidenceDomain} from '../adapters/evidence/domain.js';
import {createValidationLedgerCoordinator} from '../adapters/validation-ledger.js';
import {W04MasteryDomain} from '../adapters/mastery/domain.js';
import {W04PortfolioDomain} from '../adapters/portfolio/domain.js';
import {ReviewFormalClient,hydrateInternalReviewAuthorities} from '../adapters/reviews/formal-client.js';
import {W04ReviewDomain,REVIEW_DECISION_OUTCOMES,REVIEW_FINDING_OUTCOMES} from '../adapters/reviews/domain.js';
import {createConfigurationSurfaceComposition} from './configuration/composition.js';
import {createManualAiSurfaceComposition} from './manual_ai/composition.js';
import {createReleasesSurfaceComposition} from './releases/composition.js';
import {createBackupRuntimeAdapter} from '../adapters/backup-runtime.js';
import {createHealthRuntimeAdapter} from '../adapters/health-runtime.js';
import {createProcessingRuntimeAdapter} from '../adapters/processing-runtime.js';
import {mountAuditSurface} from './audit/index.js';
import {mountValidationSurface} from './validation/index.js';
import {defineContextDescriptorProvider} from '../foundation/global/context-descriptor-contract.js';
import {BOTTOM_DEEP_WORK_PROVIDER_CONTRACT} from '../foundation/global/bottom-provider-contract.js';
import {AnalyticalCompareHost} from '../foundation/analytical/compare-host.js';
import {createW04RescueComposition} from './composition/w04-rescue.js';
import {createW05RescueComposition} from './composition/w05-rescue.js';

const html=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const titleCase=value=>String(value).replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
const diagnosticsEnabled=()=>{try{const mode=new URLSearchParams(location.search).get('diagnostics');return mode==='foundation'||mode==='1'||localStorage.getItem('cep.diagnostics')==='1'}catch{return false}};
function ensureM0Style(){
  if(document.querySelector<HTMLElement>('#m0ControllerStyle'))return;
  const style=document.createElement('style');style.id='m0ControllerStyle';style.textContent=`
  .m0-controller-stage{min-width:0;min-height:0;height:100%;overflow:auto;padding:clamp(10px,1.5vw,20px);direction:inherit;box-sizing:border-box}
  .m0-studio{display:grid;gap:14px;min-width:0;direction:inherit}.m0-studio-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;border:1px solid var(--line);border-radius:12px;padding:14px;background:color-mix(in srgb,var(--panel) 92%,transparent)}
  .m0-studio-head h1{margin:3px 0 5px;font-size:clamp(20px,2vw,30px)}.m0-studio-head p{margin:0;color:var(--text2);max-width:72ch}.m0-eyebrow{font:600 10px var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--accent)}
  .m0-command-strip,.m0-command-stack{display:flex;flex-wrap:wrap;gap:7px}.m0-command-strip .btn[disabled],.m0-command-stack .btn[disabled]{opacity:.55;text-decoration:none}.m0-studio-grid{display:grid;direction:ltr;grid-template-columns:minmax(180px,.7fr) minmax(300px,1.6fr) minmax(210px,.8fr);gap:12px;min-width:0;align-items:start}.m0-studio-grid[data-diagnostics="false"]{grid-template-columns:minmax(180px,.72fr) minmax(0,1.7fr)}
  .m0-collection-panel,.m0-workbench,.m0-truth{direction:inherit}.m0-collection,.m0-workbench,.m0-truth,.m0-domain-nav,.m0-structured-spatial,.m0-results-spatial,.m0-results-compare{border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--panel) 94%,transparent);padding:12px;min-width:0}.m0-collection{display:grid;gap:6px}.m0-row{display:grid;gap:2px;text-align:start;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;padding:9px;cursor:pointer}.m0-row:hover,.m0-row[aria-pressed=true]{border-color:var(--line);background:rgba(255,255,255,.035)}.m0-row strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.m0-row small{color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .m0-table-wrap{overflow:auto;border:1px solid var(--line);border-radius:10px;max-width:100%}.m0-table{width:100%;border-collapse:collapse;min-width:0;table-layout:auto}.m0-table th,.m0-table td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:start;vertical-align:top}.m0-table th{font-size:11px;color:var(--text3);position:sticky;top:0;background:var(--panel);z-index:1}.m0-table tr[aria-selected=true]{background:rgba(255,255,255,.045)}.m0-table tr:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}.m0-table td small{display:block;color:var(--text3);margin-top:3px}.m0-table th,.m0-table td{overflow-wrap:break-word;word-break:normal}.m0-table bdi,.m0-semantic-list bdi{unicode-bidi:isolate}.m0-field-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.m0-field-grid label{display:grid;gap:4px;color:var(--text2);font-size:12px}.m0-field-grid input,.m0-field-grid textarea,.m0-field-grid select{width:100%;box-sizing:border-box;min-width:0;min-height:40px;padding:8px 10px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:var(--text);font:inherit;color-scheme:dark}.m0-field-grid textarea{resize:vertical;min-height:78px}.m0-field-grid :is(input,textarea,select):focus-visible{outline:2px solid var(--accent);outline-offset:2px}.m0-field-grid input[readonly]{color:var(--text2)}.m0-command-strip{display:flex;flex-wrap:wrap;gap:8px;margin-block:10px}.m0-domain-nav>summary{cursor:pointer;font-weight:650;color:var(--accent)}.m0-domain-nav>summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}details.m0-domain-nav{display:block}details.m0-domain-nav[open]>summary{margin-block-end:12px}details.m0-domain-nav:not([open])>*:not(summary){display:none}.m0-diagnostics{border-style:dashed}.m0-semantic-list{display:grid;gap:8px;margin:0}.m0-semantic-list>div{display:grid;grid-template-columns:minmax(120px,.4fr) minmax(0,1fr);gap:10px;padding-block:5px;border-bottom:1px solid color-mix(in srgb,var(--line) 65%,transparent)}.m0-semantic-list dt{font-weight:650;color:var(--text2)}.m0-semantic-list dd{margin:0;min-width:0;overflow-wrap:break-word;word-break:normal}.m0-semantic-group{margin:10px 0 2px;padding:9px 10px 4px;border:1px solid color-mix(in srgb,var(--line) 70%,transparent);border-radius:10px;background:rgba(255,255,255,.02)}.m0-semantic-group h3{margin:0 0 6px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--text2)}.m0-semantic-group h4{margin:8px 0 2px;font-size:11px;color:var(--text3)}[data-results-cap-state]{font-size:12px;overflow-wrap:anywhere}[data-results-cap-state] summary{cursor:pointer;font-weight:650}[data-results-cap-state] .m0-semantic-list>div{grid-template-columns:minmax(0,1fr)}.m0-context-panel{display:grid;gap:8px;min-width:0}.m0-context-panel h3{margin:0;overflow-wrap:anywhere}.m0-context-summary{margin:0;color:var(--text2)}.m0-empty-state{display:grid;gap:8px;margin:4px 0}.m0-technical-token{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr;unicode-bidi:isolate}.m0-bottom-projection{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}.m0-truth p{color:var(--text2)}.m0-structured-spatial,.m0-results-spatial{margin-block:12px;min-height:250px}.m0-spatial-host{height:280px;min-height:220px}.m0-results-compare{margin-block-start:12px;overflow:auto}
  .m0-empty-guidance{margin-top:14px;border:1px solid var(--line);border-radius:10px;padding:12px;background:rgba(255,255,255,.02)}.m0-empty-guidance h3{margin:0 0 8px}.m0-empty-guidance ul{margin:0;padding-inline-start:20px;color:var(--text2);display:grid;gap:6px}.m0-domain-nav{display:grid;gap:10px}.m0-domain-nav h2{margin:0}.m0-domain-nav p{margin:0;color:var(--text2)}.m0-region-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}.m0-region-list li{display:grid;gap:2px;min-width:0;padding:8px 9px;border:1px solid color-mix(in srgb,var(--line) 72%,transparent);border-radius:8px;background:rgba(255,255,255,.02)}.m0-region-list strong{overflow-wrap:anywhere}.m0-region-list small{color:var(--text3);overflow-wrap:anywhere}.m0-region-list bdi{direction:ltr;unicode-bidi:isolate}
  @media(max-width:1100px){.m0-studio-grid,.m0-studio-grid[data-diagnostics="false"]{grid-template-columns:minmax(160px,.68fr) minmax(0,1.5fr)}.m0-truth{grid-column:1/-1}.m0-spatial-host{height:240px}}
  @media(max-width:760px){.m0-controller-stage{padding:8px}.m0-studio-grid,.m0-studio-grid[data-diagnostics="false"]{grid-template-columns:1fr}.m0-studio-head{display:grid}.m0-truth{grid-column:auto}.m0-spatial-host{height:220px}.m0-field-grid{grid-template-columns:1fr}}
  @media(prefers-reduced-motion:reduce){.m0-controller-stage *{scroll-behavior:auto!important;transition:none!important;animation:none!important}}
  `;document.head.append(style);
}
/** Preserve EMPTY vs UNAVAILABLE before any RQ command or comparison is registered. */
export function classifyM0RqSource(readModel:{ok?:boolean;provider?:{providerId?:string;classification?:string;epistemicState?:string};sourceRevisions?:unknown}|null, providerError:string|null=null){
  const reported=String(readModel?.provider?.epistemicState||'UNAVAILABLE');
  const records=Array.isArray(readModel?.sourceRevisions)?readModel.sourceRevisions:[];
  const healthy=providerError===null&&readModel?.ok!==false&&readModel!==null;
  const state=!healthy?'UNAVAILABLE':reported==='AVAILABLE'?(records.length?'AVAILABLE':'EMPTY'):reported==='EMPTY'?'EMPTY':'UNAVAILABLE';
  const descriptor=readModel?.provider||{providerId:'rq.local-sqlite-read.v1',classification:'UNAVAILABLE',epistemicState:'UNAVAILABLE'};
  return {providerDescriptor:descriptor,records,providerAdmitted:state==='AVAILABLE',epistemicState:state,providerError,sourceCount:records.length};
}
// The persistence binder installs the shared working-state receipt on the same domain object.
function committedRevision(receipt:unknown):string|null {if(!receipt||typeof receipt!=='object'||!('revision' in receipt))return null;return typeof receipt.revision==='string'?receipt.revision:null;}
function withDomainWorkingBinding<T extends object>(domain:T):T&{workingPersistenceBinding?:{changed?:()=>unknown}}{return Object.assign(domain,{workingPersistenceBinding:undefined});}
function availabilityFor(registry,id,payload={}){try{return registry.availability(id,payload)}catch(error){return {enabled:false,reason:String(error?.message||error),code:'AVAILABILITY_ERROR'}}}
function commandButton(registry,id,payload={}){const command=registry.commands.get(id),a=availabilityFor(registry,id,payload),reason=a.reason||(!a.enabled?a.code||'Unavailable':'');return `<button type="button" class="btn" data-foundation-command="${html(id)}" ${a.enabled?'':`disabled aria-disabled="true"`} title="${html(reason)}">${html(commandPresentationLabel(command?.label||id))}</button>`}
type M0ContextSnapshot={revisionId?:string;version?:string;status?:string;state?:string;persistence?:unknown;runtimeTruth?:unknown};
type M0ContextOptions={consumer:string;domain?:{owner?:string};summary?:string;snapshot?:()=>M0ContextSnapshot};
function registerM0Context(wave3Assembly,{consumer,domain,summary='',snapshot=()=>({})}:M0ContextOptions){
  const host=wave3Assembly?.contextInspector,element=wave3Assembly?.contextContainer;if(!host||!element)return null;const id=`m0.${consumer}.context`;
  if(!host.providerIds().includes(id))host.registerProvider(defineContextDescriptorProvider({id,family:`w03-${consumer}`,owner:domain?.owner||`M0:${consumer}`,isApplicable:()=>true,describe:()=>{const value=snapshot()||{},revision=value.revisionId||value.version||value.status||'current',lenses=[{id:'identity',label:'Context',tabs:[{id:'current',label:'Current',fields:[{id:'state',label:'State',value:value.status||value.state||'AVAILABLE'},{id:'revision',label:'Revision / version',value:String(revision),technical:true}]}]}];if(diagnosticsEnabled())lenses.push({id:'diagnostics',label:'Diagnostics',tabs:[{id:'truth',label:'Implementation',fields:[{id:'owner',label:'Domain owner',value:domain?.owner||'Unavailable',technical:true},{id:'provider',label:'Provider truth',value:JSON.stringify(value.persistence||value.runtimeTruth||{canonicalMutation:'COMMAND_ONLY'}),technical:true}]}]});return {id:`${id}:${revision}`,providerId:id,family:`w03-${consumer}`,subject:`${titleCase(consumer)} workspace`,eyebrow:'Workspace context',summary,domainOwner:domain?.owner||`M0:${consumer}`,revisionToken:String(revision),lenses};}}));
  const state=host.snapshot();if(!state.open)host.open(id,{}, {invoker:document.activeElement,element,fallbackFocus:()=>document.querySelector<HTMLElement>('#centerPane')});else host.activate(id,{});wave3Assembly.renderContext?.();return id;
}
function ensureStage({consumer,preserveStructured=false}){
  ensureM0Style();
  const center=document.querySelector<HTMLElement>('#centerPane');if(!center)return null;
  let stage=center.querySelector<HTMLElement>('#foundationStage');
  if(!stage){stage=document.createElement('div');stage.className='foundation-stage m0-controller-stage';stage.id='foundationStage';center.append(stage)}
  if(!preserveStructured){const doc=center.querySelector<HTMLElement>('.docscroll');if(doc){doc.hidden=true;doc.setAttribute('aria-hidden','true');doc.inert=true}}
  stage.dataset.m0Composition=consumer;stage.hidden=false;return stage;
}
function seedRelations(surface,_labels){const readOnly=['results','runs'].includes(surface);return new RelationDomainAdapter({owner:`${surface}.RelationDomainAdapter`,nodes:[],relations:[],types:['relates','depends','connects'],readOnly,capabilities:{relationAuthoring:!readOnly}})}
function mountEmbeddedSpatial(host,items=[],links=[]){host.innerHTML='<div class="m0-spatial-host" data-m0-spatial></div>';const nodes=(Array.isArray(items)?items:[]).map((item,index)=>{const raw=typeof item==='string'?{id:item,label:item}:item||{};return {id:String(raw.id||raw.label||`node-${index+1}`),label:String(raw.label||raw.id||`Node ${index+1}`),x:100+(index%3)*210,y:90+Math.floor(index/3)*145,type:raw.type||'work-item'}}),nodeIds=new Set(nodes.map(node=>node.id)),edges=(Array.isArray(links)?links:[]).filter(link=>link&&link.source&&link.target&&nodeIds.has(String(link.source))&&nodeIds.has(String(link.target))).map((link,index)=>({id:String(link.id||`edge-${index+1}`),source:String(link.source),target:String(link.target),type:link.type||'depends',direction:'directed',kind:'representation'}));if(!nodes.length)host.insertAdjacentHTML('beforeend','<p class="state-token" data-state="empty">No authored spatial structure is bound to this definition; nodes and relations appear here once the domain authoring commands create them.</p>');const view=new SpatialView(host.querySelector('[data-m0-spatial]'),nodes,edges);requestAnimationFrame(()=>view.fit());return view}
const SURFACE_NAMES={shell:['الرئيسية','Home'],today:['اليوم','Today'],rq:['البحث والجودة','Research & Quality'],visualize:['التصوّر','Visualize'],enterprise:['المؤسسة','Enterprise'],labs:['المختبرات','Labs'],scenarios:['السيناريوهات','Scenarios'],results:['النتائج','Results'],runs:['التشغيل','Runs'],evidence:['الأدلة','Evidence'],mastery:['الإتقان','Mastery'],portfolio:['المحفظة','Portfolio'],reviews:['المراجعات','Reviews'],configuration:['الإعداد التشغيلي','Configuration'],manual_ai:['الذكاء الاصطناعي اليدوي','Manual AI'],releases:['الإصدارات','Releases'],backup:['النسخ الاحتياطي','Backup'],health:['الصحة التشغيلية','Health'],processing:['المعالجة','Processing'],audit:['التدقيق','Audit'],validation:['التحقق','Validation']};
const M0_COPY={'Today projection':'إسقاط اليوم','Selected Today context':'سياق عنصر اليوم','Projection status':'حالة الإسقاط','Filter':'التصفية','No current items.':'لا توجد عناصر حالية.','Global destinations':'الوجهات العامة','Current area surfaces':'مساحات القسم الحالي','CEP destinations':'وجهات CEP','Route context':'سياق المسار','Navigation history':'سجل التنقل','No items are bound to this projection.':'لا توجد عناصر مرتبطة بهذا الإسقاط.','No additional details are available for this projection.':'لا توجد تفاصيل إضافية لهذا الإسقاط.','No records are bound to this projection; nothing is inferred.':'لا توجد سجلات مرتبطة بهذا الإسقاط؛ لا تُستنتج بيانات.','Route/history state only; no domain state is inferred.':'حالة المسار وسجل التنقل فقط؛ لا تُستنتج حالة مجال.','This projection is unavailable; no value is inferred.':'هذا الإسقاط غير متاح؛ لا تُستنتج قيمة.','This projection is in an error state; no success is inferred.':'الإسقاط في حالة خطأ؛ لا يُستنتج نجاح.','Import candidate evidence':'استيراد مرشّح أدلة','Import as candidate':'استيراد كمرشّح','Governed Review input':'مدخل المراجعة','Add finding':'إضافة نتيجة مراجعة','Issue Decision':'إصدار قرار'};
const m0Copy=value=>document.documentElement.lang==='ar'?(M0_COPY[value]||value):value;
let currentBanner=null;
const bannerPreferenceBound=new WeakSet();
const M0_COMMAND_COPY={"Navigate to product destination":"الانتقال إلى وجهة المنتج","Restore Shell bookmark":"استعادة علامة Shell","Open or query Shell command navigation":"فتح تنقل أوامر Shell أو البحث فيه","Resolve guarded dirty departure":"حسم المغادرة المحمية مع تغييرات غير محفوظة","Open terminal":"فتح الطرفية","pause run":"إيقاف التشغيل مؤقتًا","resume run":"استئناف التشغيل","Disconnect provider":"فصل المزوّد","Reconnect session":"إعادة وصل الجلسة","Recorded result":"المحاكاة المسجّلة","Run no-write preflight":"فحص ما قبل التشغيل دون كتابة","Prepare immutable Run Manifest":"إعداد بيان التشغيل الثابت","Start prepared Run":"بدء التشغيل المُعدّ","End Run":"إنهاء التشغيل","Create idempotent Run seal handoff preview":"معاينة تسليم بيان التشغيل المختوم","Replay recorded Result":"إعادة تشغيل النتيجة المسجّلة","Step recorded Result":"خطوة في النتيجة المسجّلة","Compare sealed Results":"مقارنة النتائج المختومة","Revise AAR analysis":"تحرير تحليل ما بعد المهمة","Prepare candidate Evidence handoff":"إعداد مرشّح لتسليم الأدلة","Verify determinism":"التحقق من الحتمية","Resume projected work":"استئناف العمل المعروض","Refresh Today projection":"تحديث إسقاط اليوم","Select observed Today context":"اختيار سياق اليوم المرصود","Filter Today projection":"تصفية إسقاط اليوم","Explain recommendation source":"تفسير مصدر التوصية","Refresh observed state":"تحديث الرصد","Inspect observation":"فحص الرصد","Run durable diagnostic":"تشغيل تشخيص دائم","Inspect Job lifecycle":"فحص دورة حياة المهمة","Retry as new Attempt":"إعادة المحاولة بمحاولة جديدة","Request cancellation":"طلب الإلغاء","Request validation handoff":"طلب تسليم للتحقق","Validate exact artifact":"التحقق من المُنتَج المحدد","Inspect validation result":"فحص نتيجة التحقق","Inspect TechnicalFindings":"فحص النتائج التقنية","Inspect Mastery":"فحص الإتقان","Explain causal basis":"تفسير أساس الإتقان","Request governed re-evaluation":"طلب إعادة تقييم محكوم","Assign formal Review":"إسناد المراجعة الرسمية","Start formal Review":"بدء المراجعة الرسمية","Mark Review ready for Decision":"تهيئة المراجعة لإصدار القرار","Continue formal Review":"متابعة المراجعة الرسمية","Add Review finding":"إضافة نتيجة مراجعة","Inspect Evidence":"فحص الدليل","Import Candidate Evidence":"استيراد دليل مرشّح","Prepare Evidence amendment":"إعداد تعديل للدليل","Admit submitted Candidate":"قبول المرشّح المقدَّم","Retain superseded source":"الاحتفاظ بالمصدر السابق","Continue Review":"متابعة المراجعة","Add scoped finding":"إضافة نتيجة ضمن النطاق","Compare exact Review revisions":"مقارنة نسخ المراجعة الدقيقة","Issue superseding Decision":"إصدار قرار بديل"};
// Narrow Enterprise-only copy. IDs, not registration-time labels, preserve EN/AR reversibility
// and avoid introducing translations into unrelated consumers of the shared toolbar.
const N07_ENTERPRISE_COMMAND_COPY:Record<string,{en:string;ar:string}>={
  'enterprise.inspect':{en:'Inspect Enterprise selection',ar:'فحص التحديد في المؤسسة'},
  'enterprise.edit':{en:'Edit typed Enterprise relation',ar:'تحرير علاقة محددة النوع'},
  'enterprise.revise':{en:'Create successor Enterprise revision',ar:'إنشاء إصدار لاحق للمؤسسة'},
  'enterprise.twin':{en:'Create or rebase Digital Twin',ar:'إنشاء توأم رقمي أو إعادة ارتكازه'},
  'enterprise.save':{en:'Save model',ar:'حفظ النموذج'},
  'enterprise.handoff':{en:'Prepare Run handoff',ar:'تهيئة تسليم التشغيل'}
};
const originalCommandLabels=new WeakMap();
const originalFormCopy=new WeakMap<Text,string>();
const M0_FORM_COPY:Record<string,string>={'assign':'إسناد','start':'بدء','ready':'تهيئة للقرار','cancel':'إلغاء','rereview':'إعادة المراجعة','Finding ID':'معرّف النتيجة','Finding outcome':'حالة النتيجة','Select finding outcome':'اختر حالة النتيجة','Criterion ref':'مرجع المعيار','Finding text':'نص النتيجة','Decision ID':'معرّف القرار','Decision outcome':'نتيجة القرار','Select Decision outcome':'اختر نتيجة القرار','Decision / supersession basis':'أساس القرار أو استبداله','Formal findings and Decisions require explicit reviewer-authored content. The toolbar never manufactures finding text, outcome, or supersession basis.':'تتطلب النتائج والقرارات الرسمية محتوى صريحًا يكتبه المراجع. لا يُنشئ شريط الأدوات نص النتيجة أو القرار أو أساس الاستبدال.'};
/** Static form chrome only: values, authored text, results and identity bytes stay with their owners. */
function localizeM0FormCopy(root:Element|null){
 if(!root)return;const ar=document.documentElement.lang==='ar';
 for(const parent of root.querySelectorAll('label,button,summary,.m0-domain-nav>p,option')){
  if(parent.closest('[data-ma-owned],.w03l-stage')||parent.closest('output,textarea,input'))continue;
  for(const node of [...parent.childNodes]){if(node.nodeType!==Node.TEXT_NODE)continue;const textNode=node as Text;if(!originalFormCopy.has(textNode))originalFormCopy.set(textNode,textNode.nodeValue||'');const original=originalFormCopy.get(textNode)!,trim=original.trim(),parts=trim.split(' / ');let value=trim;
   if(parts.length===2&&/[\u0600-\u06ff]/.test(parts[0])!==/[\u0600-\u06ff]/.test(parts[1]))value=parts.find(part=>/[\u0600-\u06ff]/.test(part)===ar)!;
   else if(ar&&M0_FORM_COPY[trim])value=M0_FORM_COPY[trim];else if(!ar){const originalEnglish=Object.entries(M0_COPY).find(([,translation])=>translation===trim)?.[0]||Object.entries(M0_FORM_COPY).find(([,translation])=>translation===trim)?.[0];if(originalEnglish)value=originalEnglish;}
   if(textNode.nodeValue!==value)textNode.nodeValue=value;
  }
 }
}
function localizeM0CommandCopy(workspace,registry){const locale=document.documentElement.lang==='ar'?'ar':'en';for(const id of workspace.toolbarIds||[]){const c=registry.commands.get(id);if(!c)continue;if(!originalCommandLabels.has(c))originalCommandLabels.set(c,c.label);const label=originalCommandLabels.get(c);const copy=N07_ENTERPRISE_COMMAND_COPY[id];c.label=copy?copy[locale]:commandPresentationLabel(locale==='ar'?(M0_COMMAND_COPY[label]||label):label,locale);}workspace.refreshToolbar();}

function setBanner(consumer,label,detail='Product workspace'){
  currentBanner={consumer,label,detail};
  const names=SURFACE_NAMES[consumer];if(names)label=names[document.documentElement.lang==='en'?1:0];
  const banner=document.querySelector<HTMLElement>('#topBanner');if(!banner)return;banner.setAttribute('aria-label',document.documentElement.lang==='ar'?`مساحة عمل ${label}`:`${label} product workspace`);banner.querySelector<HTMLElement>('.title')?.replaceChildren(document.createTextNode(label));const badge=banner.querySelector<HTMLElement>('.badge');if(badge){badge.hidden=true;badge.textContent='';badge.dataset.identityOwner='WorkspaceFoundationHost';}const lock=banner.querySelector<HTMLElement>('.lock span');if(lock){lock.textContent='';lock.hidden=true;}
}
function scalar(value){if(value===null||value===undefined)return '—';if(typeof value==='boolean')return value?'Yes':'No';if(Array.isArray(value))return value.length?value.map(item=>typeof item==='object'?(item.id||item.label||item.ref||'record'):String(item)).join(' · '):'None';if(typeof value==='object')return value.id||value.label||value.state||value.status||value.code||'Available';return String(value)}
function semanticStateToken(state,note=''){const token=String(state??'EMPTY').toUpperCase()||'EMPTY',message=note||(/UNAVAILABLE|MISSING|NONE|ABSENT/.test(token)?m0Copy('This projection is unavailable; no value is inferred.'):/ERROR|FAILED|INVALID/.test(token)?m0Copy('This projection is in an error state; no success is inferred.'):m0Copy('No records are bound to this projection; nothing is inferred.'));return `<p class="state-token" data-state="${html(token.toLowerCase())}"><strong>${html(token)}</strong> · ${html(message)}</p>`}
function semanticListItem(item,index){const raw=item&&typeof item==='object'?item:{value:item};const label=String(raw.label||raw.title||raw.name||raw.subject||raw.id||raw.kind||raw.key||`Item ${index+1}`),meta=Object.entries(raw).filter(([key,value])=>!['label','title','name','subject','id','kind','key'].includes(key)&&['string','number','boolean'].includes(typeof value)).map(([key,value])=>`${titleCase(key)}: ${scalar(value)}`).join(' · ');return `<li><strong dir="auto">${html(label)}</strong>${meta?`<small><bdi dir="ltr">${html(meta)}</bdi></small>`:''}</li>`}
function semanticRow(key,item){const label=titleCase(key),technical=/(?:^|_)(?:id|sha|hash|digest|revision|ref|path|version)(?:$|_)/i.test(key)||/(?:Id|SHA|Hash|Digest|Revision|Ref|Path|Version)$/.test(key),shown=html(scalar(item));return `<div><dt>${html(label)}</dt><dd dir="${technical?'ltr':'auto'}">${technical?`<bdi class="m0-technical-token" dir="ltr" title="${shown}">${shown}</bdi>`:shown}</dd></div>`}
function semanticProjection(value,{depth=0,emptyMessage=''}={}){
  if(value===null||value===undefined)return semanticStateToken('EMPTY',emptyMessage);
  if(typeof value!=='object')return `<p>${html(scalar(value))}</p>`;
  if(Array.isArray(value)){
    if(!value.length)return semanticStateToken('EMPTY',emptyMessage||m0Copy('No items are bound to this projection.'));
    return `<ul class="m0-region-list">${value.map(semanticListItem).join('')}</ul>`;
  }
  const hidden=diagnosticsEnabled()?['receipts','history']:['owner','domainOwner','semanticOwner','provider','providerId','driverId','contract','receipts','history','authorityRef'];const entries=Object.entries(value).filter(([key])=>!hidden.includes(key));
  if(!entries.length)return semanticStateToken('EMPTY',emptyMessage||m0Copy('No additional details are available for this projection.'));
  if(entries.length===1&&entries[0][0]==='state')return semanticStateToken(entries[0][1],emptyMessage);
  const parts=[];let rows=[];
  const flushRows=()=>{if(rows.length){parts.push(`<dl class="m0-semantic-list">${rows.join('')}</dl>`);rows=[]}};
  for(const [key,item] of entries){
    const grouped=item&&typeof item==='object'&&(Array.isArray(item)?item.some(entry=>entry&&typeof entry==='object'):depth<1);
    if(grouped){flushRows();parts.push(`<section class="m0-semantic-group"><h3>${html(titleCase(key))}</h3>${semanticProjection(item,{depth:depth+1})}</section>`)}
    else rows.push(semanticRow(key,item));
  }
  flushRows();return parts.join('');
}
function contextFieldRows(fields=[]){return `<dl class="m0-semantic-list">${(Array.isArray(fields)?fields:[]).map(field=>{const technical=field?.technical===true,shown=html(scalar(field?.value));return `<div><dt>${html(String(field?.label||field?.id||'Field'))}</dt><dd dir="${technical?'ltr':'auto'}">${technical?`<bdi class="m0-technical-token" dir="ltr" title="${shown}">${shown}</bdi>`:shown}</dd></div>`}).join('')}</dl>`}
function contextDescriptorProjection(descriptor){const lenses=Array.isArray(descriptor?.lenses)?descriptor.lenses:[];return `<p class="m0-eyebrow">${html(descriptor?.eyebrow||'Context')}</p>${descriptor?.subject?`<h3 dir="auto">${html(descriptor.subject)}</h3>`:''}${descriptor?.summary?`<p class="m0-context-summary" dir="auto">${html(descriptor.summary)}</p>`:''}${lenses.map(lens=>`<section class="m0-semantic-group"><h3>${html(lens?.label||titleCase(lens?.id||'Context'))}</h3>${(Array.isArray(lens?.tabs)?lens.tabs:[]).map(tab=>`<h4>${html(tab?.label||titleCase(tab?.id||'Detail'))}</h4>${contextFieldRows(tab?.fields)}`).join('')}</section>`).join('')}`}
function selectionContextProjection({surface=undefined,title=undefined,position=undefined,payload=null}={}){const rows=[['Workspace',title],['Position',position],['Route',`r6-${surface}`]],relations=Object.entries(payload||{}).filter(([key])=>!['id','route','key'].includes(key));return `<dl class="m0-semantic-list">${rows.map(([label,value])=>`<div><dt>${html(label)}</dt><dd><bdi class="m0-technical-token" dir="ltr" title="${html(String(value))}">${html(String(value))}</bdi></dd></div>`).join('')}</dl>${relations.length?`<section class="m0-semantic-group"><h3>Command context</h3>${semanticProjection(Object.fromEntries(relations),{depth:0})}</section>`:''}<p class="state-token" data-state="unavailable">No domain context lens is bound to this surface; provenance, relationship and lens context appear here when a domain context provider is bound.</p>`}
function localizedRegionLabel(value){
  if(value===null||value===undefined)return '';
  if(typeof value!=='object')return String(value);
  const locale=document.documentElement.lang==='en'?'en':'ar';
  return String(value.labels?.[locale]||value.labels?.en||value.title?.[locale]||value.title?.en||(typeof value.title==='string'&&value.title.trim()?value.title:null)||value.label?.[locale]||value.label?.en||value.label||value.id||value.area||value.kind||'Item');
}
function compactRegionList(items=[]){
  const rows=Array.isArray(items)?items:[];
  if(!rows.length)return `<p class="state-token" data-state="empty">${m0Copy('No current items.')}</p>`;
  return `<ul class="m0-region-list">${rows.map(item=>{const primary=localizedRegionLabel(item),rawMeta=[item?.kind,item?.status,item?.state,item?.id,item?.area,item?.target],meta=rawMeta.filter(value=>['string','number','boolean'].includes(typeof value)).map(String).filter((value,index,array)=>array.indexOf(value)===index&&value!==primary).join(' · ');return `<li><strong dir="auto">${html(primary)}</strong>${meta?`<small><bdi dir="ltr">${html(meta)}</bdi></small>`:''}</li>`}).join('')}</ul>`;
}
function compactTodayProjectionList(items=[]){
  const rows=Array.isArray(items)?items:[];
  if(!rows.length)return `<p class="state-token" data-state="empty">${m0Copy('No current items.')}</p>`;
  return `<ul class="m0-region-list">${rows.map(item=>`<li><strong dir="auto">${html(localizedRegionLabel(item))}</strong>${item?.kind?`<small><bdi dir="ltr">${html(String(item.kind))}</bdi></small>`:''}</li>`).join('')}</ul>`;
}
function typedCell(adapter,row,column){try{return adapter&&column?adapter.columns.includes(column)?null:null:null}catch{return null}}
const bottomValueSummary=value=>{
  if(value===null||value===undefined)return '—';
  if(typeof value==='boolean')return value?'Yes':'No';
  if(typeof value!=='object')return String(value);
  if(Array.isArray(value))return value.length?`${value.length} item(s) · ${value.map(item=>typeof item==='object'?(item.id||item.label||item.decisionId||item.title||item.key||'item'):String(item)).join(' · ')}`:'none';
  const rows=Object.entries(value).filter(([,item])=>['string','number','boolean'].includes(typeof item)).map(([key,item])=>`${titleCase(key)}: ${String(item)}`);
  return rows.length?rows.join(' · '):'—';
};
const bottomRevisionOf=projection=>{
  const scan=value=>{if(!value||typeof value!=='object')return null;if(value.currentRevisionId)return String(value.currentRevisionId);if(typeof value.revisionId==='string'&&value.revisionId)return value.revisionId;return null};
  if(Array.isArray(projection?.sections)){for(const section of projection.sections){const found=scan(section?.value);if(found)return found}}
  return scan(projection);
};
const bottomProjectionFrames=projection=>{
  // Historical events must originate from the owning provider. Descriptive detail sections
  // are separate and never increment undo/history or synthesize a revision receipt.
  const history=Array.isArray(projection?.history)?projection.history:[];
  return history.slice(-6).filter(item=>item&&(item.revisionId||item.command||item.action||item.type||item.id)).map(item=>({
    id:String(item.id||item.revisionId||'history-event'),
    label:String(item.label||item.command||item.action||item.type||item.id||'History entry'),
    workingRevision:String(item.workingRevision||item.revisionId||'NONE')
  }));
};
function createDomainDeepBottomProvider({id,label,sourceOwner,projectionFor}){
  return {
    descriptor:()=>({contract:BOTTOM_DEEP_WORK_PROVIDER_CONTRACT,id,label,family:'structured',contentKind:'domain-deep-projection',sourceOwner,readOnly:true,ownsCanonicalContent:false}),
    read:()=>{
      let projection=null;try{projection=(typeof projectionFor==='function'?projectionFor():null)||null}catch{projection=null}
      const frames=projection?bottomProjectionFrames(projection):[];
      return {providerId:id,family:'structured',contentKind:'domain-deep-projection',sourceOwner,readOnly:true,ownsCanonicalContent:false,
        documentId:String(projection?.selectedId||projection?.selectedKey||'NO_SELECTION'),workingRevision:'NONE',committedRevision:bottomRevisionOf(projection)||'—',
        dirty:false,historyIndex:frames.length?frames.length-1:-1,historyLength:frames.length,canUndo:false,canRedo:false,recoveryCount:0,
        history:frames,recovery:[],sections:Array.isArray(projection?.sections)?projection.sections:[]};
    }
  };
}
function registerSurfaceBottomProvider(wave3Assembly,options){
  const owner=wave3Assembly?.bottomOwner;
  if(!owner||typeof wave3Assembly.registerBottomProvider!=='function')return false;
  try{if(owner.providerDescriptors().some(descriptor=>descriptor.id===options.id))return true;wave3Assembly.registerBottomProvider(createDomainDeepBottomProvider(options));return true}catch{return false}
}
const unboundSelectionChange:(row:unknown)=>void=()=>{};
function renderTypedCollectionStage(stage,{workspace=null,surface=undefined,title=undefined,summary=undefined,collection=null,rows=null,columns=null,commands=[],registry=undefined,truth=[],payloadFor=null,detailFor=null,bottomFor=null,bottomInShelf=false,contextFor=null,rowId=null,rowLabel=null,rowMeta=null,collectionMode='auto',emptyGuidance=[],emptyMessage='No current records.',emptyState='EMPTY',emptyLabel=null,presentationPolicy=null,onSelectionChange=unboundSelectionChange}={}){
  const adapter=collection?.adapter||null,currentRows=()=>collection?collection.snapshot().visibleRows:(typeof rows==='function'?rows():Array.isArray(rows)?rows:[]),idOf=(row,index)=>adapter?adapter.rowId(row):String(rowId?.(row,index)||row?.id||row?.key||row?.candidateId||row?.resultId||`row-${index+1}`),labelOf=(row,index)=>adapter?adapter.rowLabel(row):String(rowLabel?.(row,index)||row?.title||row?.label||row?.subject||row?.key||row?.candidateId||row?.resultId||row?.id||`Item ${index+1}`),metaOf=(row,index)=>String(rowMeta?.(row,index)||row?.revisionId||row?.revision||row?.state||row?.status||''),cols=columns||adapter?.columns||[];
  let selectedIndex=0,selectedRowId=new URLSearchParams(location.search).get('contextObjectId'),selectionInitialized=!!selectedRowId,currentPayload={};
  const render=()=>{
    const list=currentRows();if(!selectionInitialized&&list.length){selectedRowId=idOf(list[0],0);selectionInitialized=true;}selectedIndex=list.findIndex((row,index)=>idOf(row,index)===selectedRowId);const selected=selectedIndex>=0?list[selectedIndex]:null,payload=typeof payloadFor==='function'?payloadFor(selected,selectedIndex,list):{id:selected?idOf(selected,selectedIndex):null,route:`r6-${surface}`};currentPayload=payload||{};
    const table=collectionMode!=='list'&&cols.length&&list.length?`<div class="m0-table-wrap"><table class="m0-table"><thead><tr>${cols.map(col=>`<th scope="col">${html(col.label||titleCase(col.id))}</th>`).join('')}</tr></thead><tbody>${list.map((row,index)=>`<tr data-r6-row="${html(idOf(row,index))}" tabindex="0" aria-selected="${index===selectedIndex}">${cols.map(col=>{let cell={text:'',secondary:''};try{cell=adapter?collection.cell(row,col.id):(typeof col.cell==='function'?col.cell(row):{text:scalar(row?.[col.id])})}catch(error){cell={text:'Unavailable',secondary:String(error?.message||error)}}return `<td><strong dir="auto">${html(cell?.text??'')}</strong>${cell?.secondary?`<small dir="auto">${html(cell.secondary)}</small>`:''}</td>`}).join('')}</tr>`).join('')}</tbody></table></div>`:`<div class="m0-collection">${list.length?list.map((row,index)=>`<button type="button" class="m0-row" data-r6-row="${html(idOf(row,index))}" aria-pressed="${index===selectedIndex}"><strong>${html(labelOf(row,index))}</strong><small>${html(metaOf(row,index))}</small></button>`).join(''):`<p class="state-token" data-state="empty">${html(emptyMessage)}</p>`}</div>`;
    const detail=selected?(detailFor?.(selected,selectedIndex,list)??selected):null,bottom=selected?(bottomFor?.(selected,selectedIndex,list)??null):null,diagnostic=diagnosticsEnabled();
    let context=null;if(selected&&typeof contextFor==='function'){try{context=contextFor(selected,selectedIndex,list)||null}catch{context=null}}
    const policy=presentationPolicy||{},quietEmptyContext=policy.quietRightWhenEmpty===true,showStudioHead=policy.showStudioHead!==false,conciseEmpty=policy.conciseEmpty===true,showGuidance=policy.showEmptyGuidance!==false;
    const contextHtml=selected?(context?contextDescriptorProjection(context):selectionContextProjection({surface,title,position:`${selectedIndex+1} / ${list.length}`,payload:currentPayload})):(quietEmptyContext?'':semanticStateToken('EMPTY','No record is selected; record context appears here once a record is active.'));
    const emptyCenter=conciseEmpty?semanticStateToken(emptyState,emptyMessage):`<div class="m0-empty-state" data-state="empty">${semanticStateToken('EMPTY',emptyMessage)}</div>`;
    const preservedForms=[...stage.querySelectorAll('[data-r6-workbench] > *')].filter(node=>node.matches('form,[data-w04-authoring],.w04-authoring')||node.querySelector('input,textarea,select'));const focused=document.activeElement,selection=focused instanceof HTMLInputElement||focused instanceof HTMLTextAreaElement?{start:focused.selectionStart,end:focused.selectionEnd}:null;
    stage.innerHTML=`<section class="m0-studio" data-controller-composed="true" data-r6-typed-surface="${html(surface)}">${showStudioHead?`<header class="m0-studio-head"><div><span class="m0-eyebrow">Workspace</span><h1>${html(title)}</h1><p>${html(summary)}</p></div></header>`:''}<section class="m0-workbench" data-r6-workbench tabindex="0"><h2>${html(selected?labelOf(selected,selectedIndex):(emptyLabel||title))}</h2>${selected?semanticProjection(detail):emptyCenter}${!selected&&showGuidance&&emptyGuidance.length?`<section class="m0-empty-guidance"><h3>How this workspace works</h3><ul>${emptyGuidance.map(item=>`<li>${html(item)}</li>`).join('')}</ul></section>`:''}</section>${diagnostic?`<aside class="m0-truth m0-diagnostics" data-product-diagnostics><h2>Diagnostics</h2>${truth.map(item=>`<p>${html(item)}</p>`).join('')}</aside>`:''}</section>`;
    for(const node of preservedForms)stage.querySelector('[data-r6-workbench]')?.append(node);onSelectionChange?.(selected);if(focused instanceof HTMLElement&&preservedForms.some(node=>node.contains(focused))){focused.focus();if(selection&&(focused instanceof HTMLInputElement||focused instanceof HTMLTextAreaElement))focused.setSelectionRange(selection.start,selection.end);}
    const left=workspace?.region?.('LEFT',{html:`<section class="m0-collection-panel" aria-label="${html(title)} collection">${table}</section>`,label:`${title} · Collection`});
    workspace?.region?.('RIGHT',{html:`<section class="m0-context-panel" data-region-context="selected">${contextHtml}</section>`,label:`${title} · Context`});
    if(!bottomInShelf)workspace?.region?.('BOTTOM',{html:bottom?`<section class="m0-bottom-projection"><h3>Deep detail</h3>${semanticProjection(bottom)}</section>`:'<p class="state-token" data-state="empty">No domain-owned deep projection is currently bound; no history or provider result is inferred.</p>',label:`${title} · Detail`,summary:bottom?'Domain-owned detail projection is available.':'No domain-owned deep projection is bound.'});
    workspace?.refreshToolbar?.();
    const refreshSelection=index=>{selectedRowId=idOf(list[index],index);selectionInitialized=true;render()};
    left?.querySelectorAll?.('[data-r6-row]').forEach((node,index)=>{node.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();refreshSelection(index)});node.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();refreshSelection(index)}})});
    stage.querySelectorAll('[data-foundation-command]').forEach(button=>button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const id=button.dataset.foundationCommand;try{const result=registry.execute(id,{...currentPayload,invoker:button,route:`r6-${surface}`});Promise.resolve(result).then(value=>{workspaceStatus(stage,value);render()}).catch(error=>{stage.dataset.lastCommandError=String(error?.message||error)})}catch(error){stage.dataset.lastCommandError=String(error?.message||error)}}));
  };
  workspace?.toolbar?.(commands,{contextProvider:()=>currentPayload});
  render();return {render,selected:()=>currentRows().find((row,index)=>idOf(row,index)===selectedRowId)||null,payload:()=>({...currentPayload})};
}
function workspaceStatus(stage,value){
  const status=value?.ok===true&&value?.enabled!==false?'ok':value?.ok===false||value?.enabled===false?'error':'unverified';
  stage.dataset.lastCommandStatus=status;
  stage.dataset.lastCommandCode=String(value?.code||value?.status||value?.state||(status==='unverified'?'EXPLICIT_COMMIT_RECEIPT_ABSENT':'OK'));
}
function bridgeSemanticCommandBus(registry,bus){if(!bus?.items)return [];const ids=[];for(const item of bus.items()){if(registry.commands.has(item.id)){const current=registry.commands.get(item.id);if(current.owner!==item.owner)throw Error(`R6_DUPLICATE_COMMAND_OWNER:${item.id}:${current.owner}:${item.owner}`);continue}registry.register(item.id,item.owner,item.label,p=>bus.execute(item.id,p),p=>bus.availability(item.id,p));ids.push(item.id)}return ids}
function mountStructuredStudio({consumer,domain,composition,workspace,registry,structured,wave3Assembly,api}){
  ensureM0Style();setBanner(consumer,consumer==='labs'?'Labs · Lab authoring workspace':'Scenarios · Scenario authoring workspace',consumer==='labs'?'Lab definition authoring · tasks, dependencies, validation, capability preflight and handoff truth':'Scenario definition authoring · phases, lab modules, injects, decisions and preparation truth');
  const doc=document.querySelector<HTMLElement>('#centerPane .docscroll');if(doc){doc.hidden=false;doc.removeAttribute('aria-hidden');doc.inert=false;doc.dataset.m0StructuredStudio='true'}
  let spatialHost=document.querySelector<HTMLElement>('#m0StructuredSpatial');if(!spatialHost){spatialHost=document.createElement('section');spatialHost.id='m0StructuredSpatial';spatialHost.className='m0-structured-spatial';spatialHost.innerHTML='<h2>Spatial structure</h2><p>Shared spatial authoring projection; canonical domain mutation stays behind semantic commands.</p><div data-m0-spatial-slot></div>';doc?.append(spatialHost)}
  const spatialStructure=()=>{const snapshot=domain.snapshot?.()||{},definition=snapshot.definition||{},items=consumer==='labs'?(definition.tasks||[]).map(task=>({id:task.id,label:task.title||task.id,type:'work-item'})):(definition.phases||[]).map(phase=>({id:phase.id,label:phase.name||phase.id,type:'work-item'})),links=consumer==='labs'?(definition.dependencies||[]).filter(edge=>edge&&edge.from&&edge.to).map((edge,index)=>({id:edge.id||`dep-${index+1}`,source:edge.from,target:edge.to,type:edge.type||'depends'})):[];return {items,links}};
  const renderSpatial=()=>{const slot=spatialHost?.querySelector<HTMLElement>('[data-m0-spatial-slot]');if(slot){const {items,links}=spatialStructure();mountEmbeddedSpatial(slot,items,links)}};
  renderSpatial();
  const saveId=consumer+'.save';if(!registry.commands.has(saveId))registry.register(saveId,domain.owner,'Save definition / حفظ التعريف',()=>domain.saveDraft(),()=>domain.pendingPublication||domain.publicationPending?T('جارٍ التحقق من النشر.','Publication readback is pending.'):domain.storageState==='unavailable'?T('التخزين غير متاح؛ أعد فتح السطح للمحاولة.','Storage unavailable; reopen the surface to retry.'):true);registerDomainRecoveryCommand({registry,workspace,currentBinding:()=>domain.workingPersistenceBinding,refresh:()=>refresh()});const commandIds=consumer==='labs'?['working.recovery','labs.addAppliance','labs.author',saveId,'labs.revise','labs.preflight','labs.publish','labs.handoff']:['working.recovery','scenarios.author',saveId,'scenarios.revise','scenarios.validate','scenarios.publish','scenarios.prepare'];
  const authorCommand=registry.commands.get(consumer+'.author'),authorRun=authorCommand.run;
  authorCommand.run=(payload:{op?:string;title?:string;expectedVersion?:number}={})=>{if(payload.op)return authorRun(payload);if(Object.hasOwn(payload,'title')){if(payload.expectedVersion!==undefined&&payload.expectedVersion!==domain.version)return {ok:false,code:'STALE_DEFINITION_VERSION'};return authorRun({title:payload.title});}let baseVersion=domain.version;workspace.inlineEdit({title:T('عنوان التعريف','Definition title'),value:domain.definition.title||'',anchor:()=>document.querySelector('#bannerTitle'),commit:async title=>{const result=await registry.execute(consumer+'.author',{title,expectedVersion:baseVersion,route:'inline-definition-title'});if(result?.ok===false)return result;baseVersion=domain.version;const receipt=await domain.saveDraft(domain.workingStateId||'current');if(receipt?.persisted!==true)return {ok:false,code:'DEFINITION_SAVE_UNCONFIRMED'};composition.presentation?.refresh?.();return {ok:true,receipt};}});return {ok:true,status:'AUTHOR_INPUT_REQUIRED',mutated:false};};
  const snapshot=composition.presentation?null:domain.snapshot(),left=document.querySelector<HTMLElement>('#leftPane .pbody');if(left&&!composition.presentation)left.innerHTML=`<section class="m0-domain-nav"><h2>${html(titleCase(consumer))} authoring</h2><p>Edit the structured definition and its spatial relationships in one workspace.</p><div class="m0-command-stack">${commandIds.map(id=>commandButton(registry,id,{route:`${consumer}-studio`})).join('')}</div><div data-m0-domain-summary>${semanticProjection(snapshot)}</div></section>`;
  const refresh=()=>{const current=domain.snapshot(),summary=composition.presentation?null:left?.querySelector<HTMLElement>('[data-m0-domain-summary]');if(summary)summary.innerHTML=semanticProjection(current);renderSpatial();left?.querySelectorAll<HTMLButtonElement>('[data-foundation-command]').forEach(button=>{const a=availabilityFor(registry,button.dataset.foundationCommand,{route:`${consumer}-studio`});button.disabled=!a.enabled;button.title=a.reason||''});registerM0Context(wave3Assembly,{consumer,domain,summary:'Structured authoring and Spatial structure share the application-level pane, focus, toolbar and context owners.',snapshot:()=>current})};
  left?.querySelectorAll<HTMLButtonElement>('[data-foundation-command]').forEach(button=>button.addEventListener('click',()=>{const id=button.dataset.foundationCommand;let payload:{route:string;op?:string;title?:string}={route:`${consumer}-studio`};try{const result=registry.execute(id,payload);Promise.resolve(result).then(value=>{workspace.status(value?.ok===false?`${id} · ${value.code||'blocked'}`:value?.persisted===true&&value?.ok===true?T('محفوظ','Saved'):value?.ok===true?T('اكتملت العملية','Operation completed'):`${id} · EXPLICIT_COMMIT_RECEIPT_ABSENT`,value?.ok===false||value?.ok!==true?'error':'info');refresh()}).catch(error=>workspace.status(String(error?.message||error),'error'))}catch(error){workspace.status(String(error?.message||error),'error')}}));
  workspace.toolbar(commandIds);refresh();if(api?.state?.surface&&wave3Assembly?.bottomOwner?.providerDescriptors?.().length){api.state.surface.bottomOpen=false;wave3Assembly.renderBottom?.()}
  return {surface:consumer,domain,composition,presentation:composition.presentation,structuredOwner:structured?.owner,spatialOwner:'SpatialInteractionKernel',contextOwner:'ContextInspectorHost',bottomOwner:wave3Assembly?.bottomOwner?.owner||null,realStudio:true};
}
function mountResultsStudio({domain,composition,stage,registry,workspace,wave3Assembly}){
  registerDomainRecoveryCommand({registry,workspace,currentBinding:()=>domain.workingPersistenceBinding,refresh:()=>presentation.refresh?.()});const commands=['working.recovery','results.replay','results.step','results.compare','results.annotate','results.handoff','results.verifyDeterminism'];
  registerM0Context(wave3Assembly,{consumer:'results',domain,summary:'Historical Results analysis',snapshot:()=>domain.providerAvailability()});
  const presentation=renderResultsSurface(stage,composition,{regions:'shell',workspace,dir:null,locale:null,onProjectionChanged:()=>{if(wave3Assembly?.bottomOwner?.snapshot().open)wave3Assembly.bottomOwner.renderPresentation();}});
  if(wave3Assembly?.registerBottomProvider){wave3Assembly.registerBottomProvider(createResultsBottomProvider(domain,()=>presentation.state().selected));}

  workspace.toolbar(commands,{contextProvider:()=>{const state=presentation.state();return {route:'results-studio',ref:state.selected,delta:1,left:state.left,right:state.right}}});
  return {domain,composition,presentation,realStudio:true};
}
type W04CommandPayload = {
 id?: string; expectedRevisionId?: string|null; left?: string; right?: string; sessionId?: string;
 query?: string; groupingRef?: string|null; groupingKind?: string;
 input?: Record<string,unknown>&{id?:string;revisionId?:string;sourceId?:string;sourceRevision?:string;subject?:string;evidenceClaim?:string;criterionRefs?:string[];governedPurpose?:string};
 finding?: {findingId?:string;text?:string;state?:string;criterionRef?:string;scopeDisposition?:string;outOfScopeReason?:string|null};
 decision?: {expectedDecisionId?:string|null;decisionId?:string;outcome?:string;correctionReason?:string;affectedScope?:unknown};
 member?: Record<string,unknown>&{id?:string;sourceRef?:string};
 patch?: {title?:string;description?:string|null;annotation?:string|null};
 toIndex?: number;
};
const isW04Payload=(payload:unknown):payload is W04CommandPayload=>{
 if(!payload||typeof payload!=='object')return false;
 const optionalString=(record:object,key:string):boolean=>!(key in record)||record[key]===null||record[key]===undefined||typeof record[key]==='string';
 for(const key of ['id','expectedRevisionId','left','right','sessionId','query','groupingRef','groupingKind'])if(!optionalString(payload,key))return false;
 if('toIndex' in payload && payload.toIndex!==undefined && (!Number.isSafeInteger(payload.toIndex)||Number(payload.toIndex)<0))return false;
 if('patch' in payload && payload.patch!==undefined){
  const patch=payload.patch;
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!['title','description','annotation'].includes(key)))return false;
  for(const key of Object.keys(patch))if(!optionalString(patch,key))return false;
 }
 for(const [key,fields] of Object.entries({input:['id','revisionId','sourceId','sourceRevision','subject','evidenceClaim','governedPurpose'],finding:['findingId','text','state','criterionRef','scopeDisposition','outOfScopeReason'],decision:['expectedDecisionId','decisionId','outcome','correctionReason'],member:['id','sourceRef']})){
  if(!(key in payload)||payload[key]===undefined||payload[key]===null)continue;
  const nested=payload[key];if(typeof nested!=='object'||Array.isArray(nested))return false;
  for(const field of fields)if(!optionalString(nested,field))return false;
  if(key==='input'&&'criterionRefs' in nested&&nested.criterionRefs!==undefined&&(!Array.isArray(nested.criterionRefs)||!nested.criterionRefs.every(value=>typeof value==='string')))return false;
 }
 return true;
};
function requireW04Payload(payload:unknown):W04CommandPayload{
 if(payload===undefined||payload===null)return {};
 if(!isW04Payload(payload))throw Error('W04_INVALID_SEMANTIC_COMMAND_PAYLOAD');
 return payload;
}
function registerW04SurfaceCommands({registry,consumer,surface,analyticalCompareOwner}){
  const domain=surface.domain,reg=(id:string,label:string,run:(payload:W04CommandPayload)=>unknown,available:(payload:W04CommandPayload)=>unknown=()=>true)=>{if(registry.commands.has(id)){const current=registry.commands.get(id);if(current.owner!==domain.owner)throw Error(`R6_W04_COMMAND_OWNER_COLLISION:${id}`);return}const command=registry.register(id,domain.owner,label,payload=>run(requireW04Payload(payload)));registry.bus.commands.get(command.id).available=payload=>available(requireW04Payload(payload))};
  if(consumer==='evidence'){
    reg('evidence.inspect','Inspect Evidence',p=>domain.inspect(p.id),p=>p?.id?true:'Select Evidence');
    reg('evidence.import','Import Candidate Evidence',p=>domain.importEvidence(p.input||p),p=>{const input=p?.input;return input?.id&&input?.revisionId&&input?.sourceId&&input?.sourceRevision&&input?.subject&&input?.evidenceClaim&&(input?.criterionRefs?.length||input?.governedPurpose)?true:'Explicit Candidate identity, subject, claim and governed purpose are required';});
    reg('evidence.amend','Prepare Evidence amendment',p=>domain.amend(p.id,{expectedBaseRevisionId:domain.inspect(p.id)?.lineage?.currentRevisionId,notes:'Amendment prepared from governed Evidence workbench'}),p=>{if(!p?.id)return 'Select admitted Evidence';const row=domain.inspect(p.id);return row.status==='ADMITTED'&&row.lineage?.currentRevisionId&&row.sourceBytesAvailable===true?true:'Only current admitted Evidence with available exact source bytes can be amended';});
    reg('evidence.admit','Admit submitted Candidate',p=>domain.admit(p.id,{authority:domain.get(p.id).admissionAuthority}),p=>{if(!p?.id)return 'Select Candidate Evidence';const row=domain.get(p.id);return row.status==='CANDIDATE'&&row.candidateState==='SUBMITTED_FOR_INTAKE'&&row.verification?.status==='VERIFIED'&&row.sourceBytesAvailable===true&&row.schemaValid===true&&row.intakeValidation?.status==='VALIDATED'&&row.admissionAuthority?.available===true&&row.admissionAuthority?.proofRef?true:'Candidate requires provider verification, validated intake and explicit admission authority';});
    reg('evidence.sourceChoice','Retain superseded source',p=>domain.sourceChoice(p.id,'retain',{reason:'Owner retained historical source from governed Evidence workbench'}),p=>{if(!p?.id)return 'Select Evidence';return domain.get(p.id).sourceStatus==='SUPERSEDED'?true:'Source choice is available only for superseded Evidence';});
  }
  if(consumer==='reviews'){
    reg('reviews.review','Continue Review',p=>domain.review(p.id,{action:'continue'}),p=>{if(!p?.id)return 'Select Review';const row=domain.get(p.id);return row.reviewer?.identity&&row.reviewer?.authorityAvailable===true&&row.reviewer?.permissionProofRef&&['IN_REVIEW','READY_FOR_DECISION'].includes(row.state)?true:'Continue requires an authorized active Review';});
    reg('reviews.finding','Add scoped finding',p=>domain.finding(p.id,{expectedRevisionId:p.expectedRevisionId??null,findingId:p.finding?.findingId,text:p.finding?.text,state:p.finding?.state,criterionRef:p.finding?.criterionRef,scopeDisposition:p.finding?.scopeDisposition||'IN_SCOPE',outOfScopeReason:p.finding?.outOfScopeReason||null}),p=>{if(!(p?.id&&p?.finding?.findingId&&String(p?.finding?.text||'').trim()&&REVIEW_FINDING_OUTCOMES.includes(p?.finding?.state)&&p?.finding?.criterionRef))return 'Explicit governed finding ID, text, outcome and pinned criterion are required';const row=domain.get(p.id);return row.state==='IN_REVIEW'&&row.reviewer?.identity&&row.reviewer?.authorityAvailable===true&&row.reviewer?.permissionProofRef&&row.criteriaRefs.includes(p.finding.criterionRef)?true:'Finding requires an authorized IN_REVIEW record and a criterion pinned to that Review';});
    reg('reviews.compare','Compare exact Review revisions',p=>domain.compare(p.id,{compareOwner:analyticalCompareOwner,provider:surface.compareProvider,left:p.left,right:p.right,sessionId:p.sessionId}),p=>p?.id&&p?.left&&p?.right?true:'Select two exact Review revisions');
    reg('reviews.supersede','Issue superseding Decision',p=>domain.supersede(p.id,{expectedRevisionId:p.expectedRevisionId??null,expectedDecisionId:p.decision?.expectedDecisionId??domain.get(p.id).effectiveDecisionId??domain.get(p.id).priorDecisionRef??null,newDecision:{decisionId:p.decision?.decisionId,outcome:p.decision?.outcome,correctionReason:p.decision?.correctionReason,affectedScope:p.decision?.affectedScope},correctionReason:p.decision?.correctionReason}),p=>{if(!(p?.id&&p?.decision?.decisionId&&REVIEW_DECISION_OUTCOMES.includes(p?.decision?.outcome)&&String(p?.decision?.correctionReason||'').trim()))return 'Explicit Decision ID, allowed outcome and correction/basis reason are required';const row=domain.get(p.id);return row.state==='READY_FOR_DECISION'&&row.findings.length>0&&row.reviewer?.identity&&row.reviewer?.authorityAvailable===true&&row.reviewer?.permissionProofRef?true:'Decision requires an authorized READY_FOR_DECISION Review with findings';});
  }
  if(consumer==='mastery'){
    reg('mastery.inspect','Inspect Mastery',p=>domain.inspect(p.id),p=>p?.id?true:'Select Mastery');
    reg('mastery.explain','Explain causal basis',p=>domain.explain(p.id),p=>p?.id?true:'Select Mastery');
    reg('mastery.reevaluate','Request governed re-evaluation',p=>domain.reevaluate(p.id,{}),p=>{if(!p?.id)return 'Select Mastery';return domain.evaluatorDescriptor?true:'Authorized Mastery evaluator/provider is unavailable';});
  }
  if(consumer==='portfolio'){
    reg('portfolio.addReference','Add personal reference / إضافة مرجع شخصي',p=>domain.curate({action:'add',member:p.member}),p=>p?.member?.id&&p?.member?.sourceRef?true:'EXACT_SOURCE_REF_REQUIRED');
    reg('portfolio.createPersonalCollection','Create personal collection / إنشاء مجموعة شخصية',p=>domain.createPersonalCollection(p),p=>String(p?.id||'').trim()?true:'PERSONAL_COLLECTION_ID_REQUIRED');
    reg('portfolio.filter','Filter Portfolio / تصفية المحفظة',p=>domain.filter(p.query||''));
    reg('portfolio.export','Export exact references / تصدير المراجع الدقيقة',()=>domain.export());
    reg('portfolio.curate','Remove Portfolio reference / إزالة مرجع من المحفظة',p=>domain.curate({action:'remove',id:p.id,expectedRevisionId:p.expectedRevisionId??null}),p=>p?.id?true:'Select Portfolio member');
    reg('portfolio.group','Update governed grouping / تحديث التجميع المنضبط',p=>domain.group(p.id,p.groupingRef??null,{expectedRevisionId:p.expectedRevisionId??null,groupingKind:p.groupingKind||'PROJECT'}),p=>p?.id?true:'Select Portfolio member');
    reg('portfolio.updateEntry','Edit personal description / تعديل الوصف الشخصي',p=>domain.updateEntry(p.id,p.patch,{expectedRevisionId:p.expectedRevisionId??null}),p=>p?.id&&p?.patch?true:'Select a Portfolio member and personal description');
    reg('portfolio.moveEntry','Reorder personal entry / إعادة ترتيب المدخل الشخصي',p=>domain.moveEntry(p.id,p.toIndex,{expectedRevisionId:p.expectedRevisionId??null}),p=>p?.id&&Number.isSafeInteger(p.toIndex)?true:'Select a Portfolio member and order');
    reg('portfolio.restoreEntry','Restore removed entry / استعادة المدخل المحذوف',p=>domain.restoreEntry(p.id,{expectedRevisionId:p.expectedRevisionId??null}),p=>p?.id?true:'Select removed Portfolio member');
  }
}
async function mountW04Group({consumer,registry,workspace,analyticalCompareOwner,reviewAuthorityRegistry=null,commandBus=null,wave3Assembly=null}){
  /* F01 fail-closed (H03 residual): the composition root injects the ONE shared
     ReviewAuthorityRegistry. A locally constructed fallback would silently split review
     authority away from the shared instance, so an absent injection fails the mount. */
  if(!reviewAuthorityRegistry)throw Error('R6_REVIEW_AUTHORITY_REGISTRY_REQUIRED: the shared ReviewAuthorityRegistry must be injected by the composition root; no local fallback registry is constructed.');
  const authorityRegistry=reviewAuthorityRegistry;
  const evidenceDomain=new W04EvidenceDomain();
  // Reviews reads the one Evidence-owned local candidate projection from its
  // established persistence provider. Formal admission is NEVER synthesized.
  // Failure to hydrate this independent owner must remain visible to Reviews.
  let evidenceBridgeStatus='NOT_BOUND';
  if(consumer==='reviews'){
    try{
      const ownerClient=new DomainWorkingStateClient('evidence');
      const evidenceRead=await ownerClient.readWorking('current',{emptySnapshot:()=>evidenceDomain.workingState()});
      if(evidenceRead.payload){evidenceDomain.restoreWorkingState(evidenceRead.payload);evidenceBridgeStatus='CANDIDATE_DRAFT_RESTORED__NOT_ADMITTED';}
      else evidenceBridgeStatus='NO_LOCAL_EVIDENCE_CANDIDATES';
    }catch(error){evidenceBridgeStatus='EVIDENCE_OWNER_READ_ERROR';evidenceDomain.storageError=String(error?.message||error);}
  }
  const reviewsDomain=new W04ReviewDomain(undefined,{evidenceResolver:ref=>evidenceDomain.resolveReviewableEvidenceRef(ref),reviewAuthorityRegistry:authorityRegistry,allowTestAuthority:false});
  const masteryDomain=new W04MasteryDomain();let masteryBinding:any=null;
  if(['mastery','portfolio'].includes(consumer)){
    try{masteryBinding=await bindInternalMastery(masteryDomain,new DomainWorkingStateClient('evidence').client);}
    catch(error){masteryDomain.persistence={mode:'CANONICAL_PROVIDER_READ_PROJECTION',durable:false,status:'UNAVAILABLE',reason:String(error?.message||error)};}
  }
  const group=createW04RescueComposition({analyticalCompareOwner,evidenceDomain,reviewsDomain,masteryDomain,commands:commandBus}),surface=group[consumer],domain=surface.domain,stage=ensureStage({consumer});if(consumer==='reviews'){domain.evidenceBridgeStatus=evidenceBridgeStatus;}if(['evidence','portfolio','reviews'].includes(consumer)){const client=new DomainWorkingStateClient(consumer);let hydration='BOUND_EMPTY';try{const receipt=await client.readWorking('current',{emptySnapshot:()=>domain.workingState()});if(receipt.payload){domain.restoreWorkingState(receipt.payload);hydration=receipt.restoredFrom==='EXPLICIT_WORKING_STATE'?'RESTORED_COMMITTED':'RESTORED_WORKING_DRAFT';}}catch(error){domain.storageError=error.message;hydration='HYDRATION_FAILED';}domain.persistence={mode:'SHARED_WORKING_DRAFT_SQLITE',durable:hydration!=='HYDRATION_FAILED',status:hydration,formalStateDurable:false,sourceAuthorityAdmitted:false};const mutations=consumer==='evidence'?['importEvidence','updateCandidate','submitCandidate','returnForContext','declineCandidate','withdrawCandidate']:consumer==='portfolio'?['curate','filter','createPersonalCollection','group','updateEntry','moveEntry','restoreEntry']:['review','finding','supersede'];bindDomainWorkingPersistence({adapter:domain,client,mutations});}
  if(['evidence','reviews'].includes(consumer)){try{const transport=new DomainWorkingStateClient('evidence').client,read=await transport.request('GET','/v1/evidence-owner/catalog');if(read?.ok!==true)throw Error(read?.code||'EVIDENCE_INTERNAL_CATALOG_UNAVAILABLE');evidenceDomain.hydrateInternalAdmissions(read.evidence);evidenceBridgeStatus='INTERNAL_CANONICAL_EVIDENCE_READBACK';}catch(error){evidenceBridgeStatus='EVIDENCE_OWNER_READ_ERROR';evidenceDomain.storageError=String(error?.message||error);}}
  if(consumer==='reviews'){domain.formalClient=new ReviewFormalClient();try{await domain.formalClient.refresh(domain);}catch(error){domain.formalStorageError=String(error?.message||error);}}
  if(['evidence','portfolio','reviews'].includes(consumer))registry.register('working.save','DomainWorkingStateClient','Save local working view / حفظ العمل المحلي',async()=>{const receipt=await domain.workingPersistenceBinding.save();const current=receipt.ok===true&&receipt.persisted===true&&receipt.readback===true;workspace.status(current?T('حُفظ العمل المحلي.','Local working view saved'):receipt.saveState==='EARLIER_SNAPSHOT_SAVED_NEWER_EDITS_PENDING'?T('حُفظت اللقطة السابقة؛ التعديلات الأحدث لم تُحفظ بعد.','Earlier snapshot saved; newer edits pending'):receipt.code||receipt.saveState||'SAVE_UNKNOWN',current?'info':receipt.ok?'warning':'error');return receipt;},()=>!!domain.workingPersistenceBinding||'WORKING_STATE_STORAGE_UNAVAILABLE');
  registerW04SurfaceCommands({registry,consumer,surface,analyticalCompareOwner});
  const collection=surface.collectionCore||surface.collection,rows=collection.snapshot().visibleRows,commands=[...(consumer==='evidence'?surface.commands:surface.toolbarCommandIds||surface.commands||[...registry.commands.keys()].filter(id=>id.startsWith(`${consumer}.`))),...(['evidence','portfolio','reviews'].includes(consumer)?['working.save']:[])];
  const payloadFor=(row,index,list)=>{const id=row?collection.adapter.rowId(row):null,p:{id?:string;route:string;left?:{id:string;revisionId:string};right?:{id:string;revisionId:string};sessionId?:string}={id,route:`r6-${consumer}`};if(consumer==='reviews'&&row){const other=list[(index+1)%Math.max(1,list.length)]||row;p.left={id:row.id,revisionId:row.revisionId};p.right={id:other.id,revisionId:other.revisionId};p.sessionId=`r6-reviews:${row.id}:${other.id}`}return p};
  const detailFor=row=>consumer==='evidence'?surface.center(row.id):consumer==='reviews'?surface.center(row.id):consumer==='mastery'?domain.explain(row.id):domain.get(row.id);
  let lastBottom=null;
  const bottomFor=row=>{lastBottom=surface.bottom?surface.bottom(row.id):surface.bottomProjection?.(row.id)||null;return lastBottom};
  const bottomInShelf=registerSurfaceBottomProvider(wave3Assembly,{id:`w04.${consumer}.deep-projection`,label:`${titleCase(consumer)} deep projection`,sourceOwner:String(domain?.owner||`W04:${consumer}`),projectionFor:()=>lastBottom});
  const contextProvider=surface.context||surface.contextProvider||null,contextFor=contextProvider&&typeof contextProvider.describe==='function'?(row)=>contextProvider.describe(consumer==='evidence'||consumer==='reviews'?{selectedId:row?.id}:{id:row?.id}):null;
  setBanner(consumer,`${titleCase(consumer)} · Workspace`,'Evidence, review and evaluation states remain distinct');
  let onW04SelectionChange:(row:unknown)=>void=()=>{};const mounted=renderTypedCollectionStage(stage,{onSelectionChange:row=>onW04SelectionChange(row),workspace,surface:consumer, title:`${titleCase(consumer)} workbench`,summary:consumer==='evidence'?'Candidate Evidence → admitted immutable Evidence. Import never implies Admission, Review, Decision or Mastery.':consumer==='reviews'?'Formal Evidence Review with pinned Evidence/criteria, immutable Decision lineage and central exact comparison.':consumer==='mastery'?'Mastery is a governed evaluation projection over Evidence + Decision + policy basis; completion alone never creates Mastery.':'Portfolio is reference-only curation over canonical sources; it never copies or deletes canonical Evidence/Mastery truth.',collection,commands,registry,payloadFor,detailFor,bottomFor,bottomInShelf,contextFor,emptyLabel:`${titleCase(consumer)} workbench`,emptyState:domain.persistence?.status==='HYDRATION_FAILED'||evidenceBridgeStatus==='EVIDENCE_OWNER_READ_ERROR'?'ERROR':'EMPTY',emptyMessage:domain.persistence?.status==='HYDRATION_FAILED'?`Local working state could not be restored: ${domain.storageError}. Existing records are preserved; reopen to retry.`:evidenceBridgeStatus==='EVIDENCE_OWNER_READ_ERROR'?`Evidence owner is unavailable: ${evidenceDomain.storageError}. No admission or empty-source conclusion is inferred.`:consumer==='evidence'?'No current Candidate or admitted Evidence is bound.':consumer==='reviews'?'No formal Evidence Review is bound.':consumer==='mastery'?'NOT_EVALUATED · No authorized Mastery provider/evaluator is bound.': 'No canonical Portfolio memberships are bound.',emptyGuidance:consumer==='evidence'?['Declare a Candidate without inventing verification facts.','Bind an admitted verifier/provider before validation or Admission.']:consumer==='reviews'?['Formal Review starts only from admitted immutable Evidence and pinned criteria.','Findings and Decisions require explicit governed input and reviewer authority.']:consumer==='mastery'?['Current state is NOT_EVALUATED while evaluator/provider truth is unavailable.','Completion or activity never creates Mastery.']:['Portfolio starts empty when no canonical source/provider is bound.','Curation references canonical Evidence/Mastery/project records; it does not invent achievements.'],truth:diagnosticsEnabled()?[`Domain owner: ${domain.owner}`,`Analytical compare owner: ${analyticalCompareOwner.owner}`,'Persistence/provider truth is not fabricated by presentation.']:[consumer==='evidence'?'Candidate import and admission are separate actions.':consumer==='reviews'?'Review findings and review decisions remain separate.':consumer==='mastery'?'Progress and completion do not imply Mastery.':'Portfolio items reference canonical records; removing a view item does not delete its source.'],presentationPolicy:{showStudioHead:false,conciseEmpty:true,showEmptyGuidance:false,quietRightWhenEmpty:true}});
  if(consumer==='evidence'){
    const box=document.createElement('details');box.className='m0-domain-nav';box.innerHTML=`<summary>${html(m0Copy('Import candidate evidence'))}</summary><p>Add a bounded local Candidate declaration. Source bytes, digest, schema validity, producer identity and admission authority remain <b>UNVERIFIED / UNAVAILABLE</b> until supplied by an admitted verifier/provider.</p><div class="m0-field-grid"><label>Candidate ID<input data-evidence-id dir="ltr" value="candidate-local-001"></label><label>Revision<input data-evidence-revision dir="ltr" value="candidate-r1"></label><label>Source ID<input data-evidence-source dir="ltr" value="local-source"></label><label>Source revision<input data-evidence-source-revision dir="ltr" value="r1"></label><label style="grid-column:1/-1">Title<input data-evidence-title value="Imported candidate evidence"></label><label>Subject<input data-evidence-subject dir="ltr" placeholder="subject identifier"></label><label>Governed purpose<input data-evidence-purpose placeholder="Why this candidate exists"></label><label style="grid-column:1/-1">Claim<textarea data-evidence-claim rows="3">Imported candidate evidence</textarea></label></div>${diagnosticsEnabled()?`<details class="m0-diagnostics" data-product-diagnostics><summary>Diagnostic envelope preview</summary><pre dir="ltr" data-evidence-envelope-preview></pre></details>`:''}<button type="button" class="btn" data-evidence-import-submit>${html(m0Copy('Import as candidate'))}</button><output data-evidence-import-result aria-live="polite"></output>`;
    const buildInput=()=>({id:box.querySelector<HTMLInputElement>('[data-evidence-id]').value.trim(),revisionId:box.querySelector<HTMLInputElement>('[data-evidence-revision]').value.trim(),title:box.querySelector<HTMLInputElement>('[data-evidence-title]').value.trim(),sourceId:box.querySelector<HTMLInputElement>('[data-evidence-source]').value.trim(),sourceRevision:box.querySelector<HTMLInputElement>('[data-evidence-source-revision]').value.trim(),subject:box.querySelector<HTMLInputElement>('[data-evidence-subject]').value.trim(),evidenceClaim:box.querySelector<HTMLInputElement>('[data-evidence-claim]').value.trim(),criterionRefs:[],governedPurpose:box.querySelector<HTMLInputElement>('[data-evidence-purpose]').value.trim(),verification:{status:'UNVERIFIED'}});
    stage.querySelector('[data-r6-workbench]')?.append(box);const preview=box.querySelector<HTMLInputElement>('[data-evidence-envelope-preview]');if(preview)preview.textContent=JSON.stringify(buildInput(),null,2);box.addEventListener('input',()=>{if(preview)preview.textContent=JSON.stringify(buildInput(),null,2)});box.querySelector<HTMLInputElement>('[data-evidence-import-submit]')?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const out=box.querySelector<HTMLInputElement>('[data-evidence-import-result]');try{const result=registry.execute('evidence.import',{input:buildInput(),route:'r6-evidence-import-form'});out.textContent=result?.ok?'Candidate imported; admission remains separate.':`Import blocked: ${result?.code||'INVALID'}`;mounted.render()}catch(error){out.textContent=`Import error: ${String(error?.message||error)}`}})
  }
  if(consumer==='portfolio'){
    const box=document.createElement('details');box.className='m0-domain-nav pf-authoring';box.dataset.portfolioAuthoring='';
    box.innerHTML=`<summary>Portfolio entries / عناصر المحفظة</summary>
      <p class="pf-boundary" dir="auto">Personal notes are not verified achievements. A source reference is not a certification. / الوصف الشخصي ليس إنجازًا موثّقًا، ومرجع المصدر لا يثبت شهادة.</p>
      <div class="m0-field-grid">
        <label>Membership ID / معرّف العضوية<input data-portfolio-id dir="ltr" autocomplete="off"></label>
        <label>Exact source ID@revision / مرجع المصدر<input data-portfolio-source dir="ltr" autocomplete="off"></label>
        <label>Reference type / نوع المرجع<select data-portfolio-type><option>Evidence</option><option>Mastery</option><option>Project</option></select></label>
        <label>Display title / العنوان<input data-portfolio-title dir="auto"></label>
        <label>Personal collection ID / المجموعة الشخصية<input data-portfolio-collection dir="ltr"></label>
        <label>Entry revision / نسخة العنصر<output data-portfolio-current-revision dir="ltr">—</output></label>
        <label class="pf-wide">User-entered description / وصف المستخدم<textarea data-portfolio-description dir="auto" maxlength="4096" rows="3"></textarea></label>
        <label class="pf-wide">Personal note / ملاحظة شخصية<textarea data-portfolio-annotation dir="auto" maxlength="4096" rows="2"></textarea></label>
      </div>
      <div class="m0-command-strip pf-actions">
        <button type="button" class="btn" data-portfolio-add>Add / إضافة</button>
        <button type="button" class="btn" data-portfolio-update>Edit selected / تعديل المحدد</button>
        <button type="button" class="btn" data-portfolio-up>Move up / رفع</button>
        <button type="button" class="btn" data-portfolio-down>Move down / خفض</button>
        <button type="button" class="btn" data-portfolio-remove>Remove entry / إزالة العنصر</button>
        <button type="button" class="btn" data-portfolio-create-collection>Create collection / إنشاء مجموعة</button>
        <button type="button" class="btn" data-portfolio-group>Group selected / تجميع المحدد</button>
        <button type="button" class="btn" data-portfolio-save>Save working state / حفظ العمل</button>
        <button type="button" class="btn" data-portfolio-export>Prepare local JSON / إعداد ملف محلي</button>
      </div>
      <div class="m0-field-grid"><label>Removed entries / العناصر المُزالة<select data-portfolio-removed><option value="">—</option></select></label>
      <button type="button" class="btn" data-portfolio-restore>Restore selected / استعادة المحدد</button></div>
      <output data-portfolio-result role="status" aria-live="polite" dir="auto"></output>`;
    stage.querySelector('[data-r6-workbench]')?.append(box);
    const field=(name:string)=>box.querySelector<HTMLInputElement>('[data-portfolio-'+name+']');
    const status=box.querySelector<HTMLOutputElement>('[data-portfolio-result]')!;
    let displayedRevision:string|null=null,displayedId:string|null=null;
    const readSelection=()=>{const row=mounted.selected();return row?domain.records.find(item=>item.id===row.id)||null:null;};
    const synchronize=()=>{
      const row=readSelection();if(row?.id!==displayedId||row?.revisionId!==displayedRevision){
        displayedId=row?.id||null;displayedRevision=row?.revisionId||null;
        field('current-revision').textContent=row?.revisionId||'—';
        if(row){field('title').value=row.title||'';field('annotation').value=row.annotation||'';field('description').value=row.description||'';}
      }
      const removed=box.querySelector<HTMLSelectElement>('[data-portfolio-removed]')!,prior=removed.value,items=domain.removedEntries();
      removed.replaceChildren(new Option('—',''),...items.map(item=>new Option(`${item.title} · ${item.id}`,item.id)));
      if(items.some(item=>item.id===prior))removed.value=prior;
    };
    const run=async(id:string,payload:any)=>{
      try{const receipt=await registry.execute(id,payload);status.textContent=receipt?.ok===true?(receipt.mutated===false?'No changes / لا تغيير':'Local change; not yet saved / تعديل محلي غير محفوظ'):`Blocked / تم المنع: ${receipt?.code||'EXPLICIT_RECEIPT_REQUIRED'}`;
        if(receipt?.ok===true){mounted.render();synchronize();}return receipt;
      }catch(error){status.textContent=`Error / خطأ: ${String((error as Error)?.message||error)}`;return {ok:false};}
    };
    const selectedPayload=()=>{const row=readSelection();return row?{id:row.id,expectedRevisionId:row.revisionId}:null;};
    field('add').onclick=()=>run('portfolio.addReference',{member:{id:field('id').value.trim(),sourceRef:field('source').value.trim(),refType:field('type').value,title:field('title').value.trim(),annotation:field('annotation').value,description:field('description').value}});
    field('update').onclick=()=>{const target=selectedPayload();if(target)void run('portfolio.updateEntry',{...target,patch:{title:field('title').value,annotation:field('annotation').value,description:field('description').value}});else status.textContent='Select an entry / حدّد عنصرًا';};
    for(const [direction,indexOffset] of [['up',-1],['down',1]] as const)field(direction).onclick=()=>{const target=selectedPayload();if(!target){status.textContent='Select an entry / حدّد عنصرًا';return;}const index=domain.records.findIndex(item=>item.id===target.id);void run('portfolio.moveEntry',{...target,toIndex:index+indexOffset});};
    field('remove').onclick=()=>{const target=selectedPayload();if(target)void run('portfolio.curate',target);else status.textContent='Select an entry / حدّد عنصرًا';};
    field('create-collection').onclick=()=>run('portfolio.createPersonalCollection',{id:field('collection').value.trim(),title:field('collection').value.trim()});
    field('group').onclick=()=>{const target=selectedPayload();if(target)void run('portfolio.group',{...target,groupingRef:field('collection').value.trim(),groupingKind:'PERSONAL_COLLECTION'});else status.textContent='Select an entry / حدّد عنصرًا';};
    field('restore').onclick=()=>{const item=domain.removedEntries().find(r=>r.id===field('removed').value);if(item)void run('portfolio.restoreEntry',{id:item.id,expectedRevisionId:item.revisionId});else status.textContent='Select a removed entry / حدّد عنصرًا مُزالًا';};
    field('save').onclick=async()=>{const binding=domain.workingPersistenceBinding;if(!binding){status.textContent='Persistence unavailable / التخزين غير متاح';return;}const receipt=await binding.save();status.textContent=receipt?.ok===true&&receipt.readback===true&&receipt.persisted===true?'Saved with current readback / تم الحفظ والتحقق':`Not confirmed / الحفظ غير مؤكد: ${receipt?.code||'CURRENT_READBACK_REQUIRED'}`;};
    field('export').onclick=()=>{try{const prepared=domain.export();const blob=new Blob([JSON.stringify(prepared,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download='cep-portfolio-local-preparation.json';anchor.click();URL.revokeObjectURL(url);status.textContent='Local preparation only; not published / إعداد محلي فقط دون نشر';}catch(error){status.textContent=String((error as Error).message||error);}};
    onW04SelectionChange=()=>synchronize();box.addEventListener('focusin',()=>synchronize());synchronize();
  }
  if(consumer==='mastery'&&masteryBinding)await mountMasteryProviderControls(stage,masteryBinding,()=>mounted.render());
  if(consumer==='evidence'){
    const box=document.createElement('details');box.className='m0-domain-nav';box.dataset.w04Authoring='canonical-evidence';box.innerHTML=`<summary>Admit committed source / قبول مصدر محفوظ</summary><div class="m0-field-grid"><label>Owner identity / هوية المالك<input data-ev-owner dir="ltr" value="owner:local"></label><button class="btn" data-ev-enroll>Enroll owner / تسجيل المالك</button><label>Criterion ref (id@revision) / مرجع المعيار<input data-ev-criterion dir="ltr"></label><label>Criterion definition / تعريف المعيار<textarea data-ev-definition dir="auto"></textarea></label><button class="btn" data-ev-define>Save immutable criterion / حفظ المعيار المثبت</button><label>Evidence ID / معرّف الدليل<input data-ev-id dir="ltr"></label><label>Evidence revision / نسخة الدليل<input data-ev-revision dir="ltr"></label><label>Expected prior Evidence ref (for amendments) / مرجع الدليل السابق المتوقع<input data-ev-expected-prior dir="ltr" placeholder="evidence-id@revision"></label><label>Committed source document / المستند المحفوظ<input data-ev-source dir="ltr"></label><label>Exact source revision / نسخة المصدر الدقيقة<input data-ev-source-revision dir="ltr"></label><label>Claim / مضمون الدليل<textarea data-ev-claim dir="auto"></textarea></label><button class="btn" data-ev-admit>Admit exact committed source / قبول المصدر الدقيق</button></div><output data-ev-formal-result aria-live="polite"></output>`;stage.querySelector('[data-r6-workbench]')?.append(box);
    const transport=new DomainWorkingStateClient('evidence').client,out=box.querySelector<HTMLElement>('[data-ev-formal-result]'),value=name=>box.querySelector<HTMLInputElement>('[data-ev-'+name+']')?.value.trim()||'';
    let evidenceCommitPending=false;
    const run=async(action,payload)=>{if(evidenceCommitPending)return {ok:false,code:'EVIDENCE_ACTION_IN_FLIGHT'};evidenceCommitPending=true;for(const button of box.querySelectorAll<HTMLButtonElement>('button'))button.disabled=true;out.textContent=T('جارٍ التحقق من الحفظ…','Checking the commit…');try{const receipt=await transport.request('POST','/v1/evidence-owner/'+action,payload);if(!receipt?.ok){out.textContent=receipt?.code||'EVIDENCE_COMMIT_UNCONFIRMED';return receipt;}const catalog=await transport.request('GET','/v1/evidence-owner/catalog');if(catalog?.ok!==true)throw Error('EVIDENCE_READBACK_UNAVAILABLE');if(action==='admit'&&!catalog.evidence.some(e=>e.ref===receipt.ref&&e.state==='RESOLVED'&&e.revision?.source?.sourceRevision===payload.sourceRevision&&e.revision?.claim===payload.claim))throw Error('EVIDENCE_READBACK_MISMATCH');domain.hydrateInternalAdmissions(catalog.evidence);mounted.render();out.textContent=action==='admit'?'ADMITTED_IMMUTABLE_EVIDENCE_READ_BACK':'Internal owner write verified / تم التحقق من الحفظ';return receipt;}catch(error){out.textContent=String(error?.message||error);return {ok:false};}finally{evidenceCommitPending=false;for(const button of box.querySelectorAll<HTMLButtonElement>('button'))button.disabled=false;}};
    box.querySelector<HTMLElement>('[data-ev-enroll]').onclick=()=>run('initialize',{identity:value('owner')});box.querySelector<HTMLElement>('[data-ev-define]').onclick=()=>run('criterion',{ref:value('criterion'),definition:value('definition'),actorIdentity:value('owner')});box.querySelector<HTMLElement>('[data-ev-admit]').onclick=()=>run('admit',{evidenceId:value('id'),revisionId:value('revision'),expectedPriorEvidenceRef:value('expected-prior')||null,sourceDocumentId:value('source'),sourceRevision:value('source-revision'),criteriaRefs:value('criterion').split(',').map(x=>x.trim()).filter(Boolean),claim:value('claim'),actorIdentity:value('owner')});
  }
  if(consumer==='reviews'){
    const box=document.createElement('details');box.className='m0-domain-nav';box.innerHTML=`<summary>${html(m0Copy('Governed Review input'))}</summary><p>Formal findings and Decisions require explicit reviewer-authored content. The toolbar never manufactures finding text, outcome, or supersession basis.</p><div class="m0-field-grid"><label>Finding ID<input data-review-finding-id dir="ltr"></label><label>Finding outcome<select data-review-finding-state><option value="" selected disabled>Select finding outcome</option>${REVIEW_FINDING_OUTCOMES.map(value=>`<option value="${value}">${value}</option>`).join('')}</select></label><label>Criterion ref<input data-review-criterion dir="ltr"></label><label style="grid-column:1/-1">Finding text<textarea data-review-finding-text rows="3"></textarea></label><label>Decision ID<input data-review-decision-id dir="ltr"></label><label>Decision outcome<select data-review-decision-outcome><option value="" selected disabled>Select Decision outcome</option>${REVIEW_DECISION_OUTCOMES.map(value=>`<option value="${value}">${value}</option>`).join('')}</select></label><label style="grid-column:1/-1">Decision / supersession basis<textarea data-review-decision-reason rows="3"></textarea></label></div><div class="m0-command-strip"><button type="button" class="btn" data-review-submit-finding>${html(m0Copy('Add finding'))}</button><button type="button" class="btn" data-review-submit-decision>${html(m0Copy('Issue Decision'))}</button></div><output data-review-input-result aria-live="polite"></output>`;
    const setup=document.createElement('section');setup.className='m0-field-grid';setup.dataset.w04Authoring='formal-request';setup.innerHTML=`<label>Workspace owner / مالك مساحة العمل<input data-review-owner value="owner:local" dir="ltr"></label><button type="button" class="btn" data-review-enroll>Enroll workspace owner / تسجيل المالك</button><label>Review ID / معرّف المراجعة<input data-review-request-id dir="ltr"></label><label>Admitted Evidence refs / مراجع الأدلة المقبولة<input data-review-evidence-refs dir="ltr"></label><label>Pinned criterion refs / مراجع المعايير المثبتة<input data-review-criteria-refs dir="ltr"></label><button type="button" class="btn" data-review-request>Request Review / طلب مراجعة</button><div class="m0-command-strip">${['assign','start','ready','cancel','rereview'].map(action=>`<button type="button" class="btn" data-review-transition="${action}">${action}</button>`).join('')}<button type="button" class="btn" data-review-refresh>Refresh formal history / تحديث السجل الرسمي</button></div><output data-review-workflow-result aria-live="polite"></output>`;
    stage.querySelector('[data-r6-workbench]')?.append(setup);
    const workflowResult=setup.querySelector<HTMLInputElement>('[data-review-workflow-result]');
    const reportFormal=async(work)=>{try{const receipt=await work();workflowResult.textContent=receipt?.ok&&receipt?.readback===true?(receipt.status||'FORMAL_TRANSITION_COMMITTED'):(receipt?.code||'FORMAL_COMMIT_NOT_CONFIRMED');if(receipt?.ok)mounted.render();return receipt;}catch(error){workflowResult.textContent=String(error?.message||error);return {ok:false};}};
    setup.querySelector<HTMLInputElement>('[data-review-enroll]').onclick=async()=>{try{await domain.formalClient.initialize(setup.querySelector<HTMLInputElement>('[data-review-owner]').value.trim());await domain.formalClient.refresh(domain);workflowResult.textContent='Workspace owner enrollment persisted / تم حفظ تسجيل المالك';mounted.render();}catch(error){workflowResult.textContent=String(error?.message||error);}};
    setup.querySelector<HTMLInputElement>('[data-review-request]').onclick=()=>reportFormal(()=>registry.execute('reviews.request',{id:setup.querySelector<HTMLInputElement>('[data-review-request-id]').value.trim(),evidenceRefs:setup.querySelector<HTMLInputElement>('[data-review-evidence-refs]').value.split(',').map(x=>x.trim()).filter(Boolean),criteriaRefs:setup.querySelector<HTMLInputElement>('[data-review-criteria-refs]').value.split(',').map(x=>x.trim()).filter(Boolean),reviewer:{identity:domain.formalClient.actorIdentity}}));
    setup.querySelectorAll<HTMLElement>('[data-review-transition]').forEach(button=>button.onclick=()=>reportFormal(()=>registry.execute('reviews.'+button.dataset.reviewTransition,{id:mounted.selected()?.id})));
    setup.querySelector<HTMLInputElement>('[data-review-refresh]').onclick=async()=>{try{await domain.formalClient.refresh(domain);mounted.render();workflowResult.textContent='Formal history read back / تمت قراءة السجل الرسمي';}catch(error){workflowResult.textContent=String(error?.message||error);}};
    stage.querySelector('[data-r6-workbench]')?.append(box);
    const selected=()=>mounted.selected(),result=box.querySelector<HTMLInputElement>('[data-review-input-result]');
    const fields=['finding-id','finding-state','criterion','finding-text','decision-id','decision-outcome','decision-reason'];
    const drafts=new Map();let pinned=null,pinnedKey=null;
    const input=(field:string)=>box.querySelector<HTMLInputElement>('[data-review-'+field+']');
    const snapshot=()=>Object.fromEntries(fields.map(field=>[field,input(field)?.value||'']));
    const pinRow=row=>{
      const nextKey=row?`${row.id}@${row.revisionId||row.revision||'UNVERSIONED'}`:null;
      if(nextKey===pinnedKey)return;
      if(pinnedKey)drafts.set(pinnedKey,snapshot());
      pinned=row?{id:row.id,revisionId:row.revisionId||row.revision||null,effectiveDecisionId:row.effectiveDecisionId||null,priorDecisionRef:row.priorDecisionRef||null}:null;pinnedKey=nextKey;
      const values=drafts.get(nextKey)||{};
      for(const field of fields)if(input(field))input(field).value=values[field]||'';
      box.dataset.reviewBoundIdentity=nextKey||'';
      result.textContent=nextKey?`Authoring Review ${nextKey}; no finding/Decision committed until explicit action.`:'Select a Review to author a finding or Decision.';
    };
    onW04SelectionChange=pinRow;pinRow(selected());
    box.addEventListener('input',()=>{if(pinnedKey)drafts.set(pinnedKey,snapshot())});
    const currentPinned=()=>{const now=selected();return pinned&&now&&now.id===pinned.id&&String(now.revisionId||now.revision||'')===String(pinned.revisionId||'')?pinned:null;};
    const submitPinned=async(commandId,payload,successMessage,failureLabel)=>{
      const atDispatch=pinnedKey;
      if(!atDispatch||!currentPinned())return;
      if(atDispatch===pinnedKey)result.textContent='Processing pinned Review action; no commit confirmed yet.';
      try{
        // Execute the captured ID/revision; a Promise is not itself a committed receipt.
        const value=await registry.execute(commandId,payload);
        if(atDispatch!==pinnedKey)return value;
        if(value?.ok===true&&(!domain.formalClient||(value.committed===true&&value.readback===true))){mounted.render();pinRow(mounted.selected());result.textContent=successMessage;}
        else result.textContent=`${failureLabel}: ${value?.code||'EXPLICIT_RECEIPT_REQUIRED'}`;
        return value;
      }catch(error){if(atDispatch===pinnedKey)result.textContent=`${failureLabel}: ${String(error?.message||error)}`;return {ok:false,error:String(error?.message||error)};}
    };
    box.querySelector<HTMLInputElement>('[data-review-submit-finding]')?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const row=currentPinned();if(!row){result.textContent='Review identity changed; reselect to preserve this draft.';return}const payload={id:row.id,expectedRevisionId:row.revisionId,finding:{findingId:box.querySelector<HTMLInputElement>('[data-review-finding-id]').value.trim(),text:box.querySelector<HTMLInputElement>('[data-review-finding-text]').value.trim(),state:box.querySelector<HTMLInputElement>('[data-review-finding-state]').value,criterionRef:box.querySelector<HTMLInputElement>('[data-review-criterion]').value.trim(),scopeDisposition:'IN_SCOPE'}};void submitPinned('reviews.finding',payload,'Formal finding committed and read back / تم حفظ النتيجة وقراءتها','Finding blocked')});
    box.querySelector<HTMLInputElement>('[data-review-submit-decision]')?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const row=currentPinned();if(!row){result.textContent='Review identity changed; reselect to preserve this draft.';return}const payload={id:row.id,expectedRevisionId:row.revisionId,decision:{decisionId:box.querySelector<HTMLInputElement>('[data-review-decision-id]').value.trim(),outcome:box.querySelector<HTMLInputElement>('[data-review-decision-outcome]').value,correctionReason:box.querySelector<HTMLInputElement>('[data-review-decision-reason]').value.trim(),expectedDecisionId:row.effectiveDecisionId||row.priorDecisionRef||null}};void submitPinned('reviews.supersede',payload,'FORMAL_DECISION_COMMITTED · Immutable history read back / تم حفظ القرار وقراءة سجله','Decision blocked')});
  }
  const formWorkingInput=['evidence','reviews','portfolio'].includes(consumer)?await bindFormWorkingInput({stage,domain:consumer,sourceBinding:()=>consumer==='reviews'?{id:mounted.selected()?.id||null,revisionId:mounted.selected()?.revisionId||null}:null}):null;
  localizeM0FormCopy(stage);
  return {group,surface,domain,mounted,formWorkingInput,renderLocaleProjection:()=>{mounted.render();localizeM0FormCopy(stage);},centralAnalyticalCompareOwner:analyticalCompareOwner.owner,centralReviewAuthorityRegistry:authorityRegistry};
}
function mountW05Collection({consumer,composition,registry,workspace,wave3Assembly=null}){
  bridgeSemanticCommandBus(registry,composition.commands);const stage=ensureStage({consumer}),collection=composition.collection,commands=composition.toolbarCommandIds||[];
  const payloadFor=(row,index,list)=>{const id=row?(row.id||row.key||row.proposalId||row.candidateId):null,p={id,key:row?.key,route:`r6-${consumer}`,leftId:undefined,rightId:undefined};if(consumer==='releases'&&list.length>=2){p.leftId=(row||list[0]).candidateId;p.rightId=(list[(index+1)%list.length]||list[1]).candidateId}return p};
  let lastBottom=null;
  const detailFor=row=>composition.adapter?.inspect?.(row.id||row.key||row.candidateId)||row,bottomFor=row=>{lastBottom=composition.bottomProjection?.(row.id||row.key||row.candidateId)||null;return lastBottom};
  const bottomInShelf=registerSurfaceBottomProvider(wave3Assembly,{id:`w05.${consumer}.deep-projection`,label:`${titleCase(consumer)} deep projection`,sourceOwner:String(composition.adapter?.owner||`W05:${consumer}`),projectionFor:()=>lastBottom});
  const contextProvider=composition.contextProvider||null,contextFor=contextProvider&&typeof contextProvider.describe==='function'?(row)=>contextProvider.describe(consumer==='configuration'?{key:row?.key}:{id:row?.id||row?.key||row?.proposalId||row?.candidateId}):null;
  setBanner(consumer,`${titleCase(consumer)} · Workspace`,'Operational state and actions');
  const mounted=renderTypedCollectionStage(stage,{workspace,surface:consumer,title:`${titleCase(consumer)} workbench`,summary:consumer==='manual_ai'?'Manual provider-neutral AI bridge: prepare/export/import/review only; no automatic provider call or canonical publication.':consumer==='releases'?'Technical readiness, Owner authorization and deployment observation remain three distinct truths.':'Operational configuration is observed/proposed/validated separately from durable Global Settings.',collection,commands,registry,payloadFor,detailFor,bottomFor,bottomInShelf,contextFor,emptyGuidance:consumer==='manual_ai'?['Prepare a proposal from an explicit source revision.','Export and obtain provider output outside CEP.','Import and review the declared result before any draft acceptance.']:consumer==='releases'?['Bind an exact release candidate and candidate evidence.','Evaluate technical readiness independently from Owner authorization.','Record deployment observation separately; no deployment is executed here.']:['Observe the current operational value.','Prepare and validate a proposal without changing durable settings.','Request application only through the admitted authority boundary.'],truth:diagnosticsEnabled()?[`Domain owner: ${composition.adapter?.owner||'Domain adapter'}`,`Provider truth: ${scalar(composition.providerTruth||composition.truthCeiling||'Explicit')}`,'Unavailable/error states remain visible and never convert to success.']:['Unavailable, stale, error and success remain distinct states.']});
  workspace.toolbar([...commands,'foundation.settings'].slice(0,7));
  /* A persisted locale flip reprojects the ACTIVE semantic surface, not only the shell lang/dir.
     Use a microtask because WorkspaceFoundation writes root direction after its preference callback. */
  const renderLocaleProjection=()=>queueMicrotask(()=>{
    if(cepRuntimeWindow.CEPFoundation?.consumer!==consumer)return;
    if(consumer==='releases')composition.runtime?.renderAll?.();
    else if(consumer==='manual_ai')composition.runtime?.requestRender?.();
    else if(consumer==='configuration')composition.mount?.();
    else mounted.render?.();
  });
  return {composition,mounted,renderLocaleProjection};
}

export async function mountM0ControllerComposition(context={consumer:undefined,registry:undefined,commandBus:undefined,workspace:undefined,structured:undefined,learn:undefined,relations:undefined,simulation:undefined,wave3Assembly:undefined,wave4Assembly:undefined,api:undefined,button:undefined,esc:undefined,shellNavigation:undefined,analyticalCompareOwner:undefined,timelineReplayOwner:undefined,reviewAuthorityRegistry:undefined,todayProviders:undefined,todayContinuationResolver:undefined}){
  const {consumer,registry,commandBus,workspace,structured,learn,relations,simulation,wave3Assembly,wave4Assembly,api,button,esc,shellNavigation,analyticalCompareOwner,timelineReplayOwner,reviewAuthorityRegistry}=context;
  if(!bannerPreferenceBound.has(workspace)){const priorPreferences=workspace.onPreferences;
    workspace.onPreferences=p=>{priorPreferences?.(p);if(currentBanner)setBanner(currentBanner.consumer,currentBanner.label,currentBanner.detail);const active=cepRuntimeWindow.CEPFoundation?.m0Composition;active?.renderLocaleProjection?.();localizeM0CommandCopy(workspace,registry);localizeM0FormCopy(document.querySelector('#foundationStage'));if(['results','runs'].includes(cepRuntimeWindow.CEPFoundation?.consumer))active?.presentation?.refresh?.();if(['health','processing','validation'].includes(cepRuntimeWindow.CEPFoundation?.consumer))active?.mounted?.render?.();};bannerPreferenceBound.add(workspace);}
  if(consumer==='library')return bindLibrarySurface({commands:registry,structured,workspace,analyticalCompareOwner,api,bottomRenderer:()=>wave3Assembly?.renderBottom(),bottomOwner:wave3Assembly?.bottomOwner,bottomProvider:wave3Assembly?.bottomOwner?.providers?.get('structured.history-recovery')?.provider});
  if(consumer==='learn'){
    // Learn's exact COMMITTED readback already ran once in main.ts through
    // LearnAdapter.bindWorkingPersistence. Never replace that client or hydrate
    // a second, potentially less current DRAFT snapshot over verified progress.
    // The shared owner still preserves draft/recovery generations for Learn.
    if(learn?.sourceAvailable&&learn.workingPersistenceBound&&learn.persistence){
      if(learn.structured?.metadata)learn.structured.metadata.persistence='LOCAL_DURABLE_WORKING_STATE';
      bindDomainWorkingPersistence({adapter:learn,client:learn.persistence,stateId:learn.workingStateId(),mutations:['start','updateDraftAnswer','submit'],binding:()=>learn.persistenceBinding(),onCommitted:(readback,captured)=>learn.acceptCommittedWorking(readback,captured)});
      registerDomainRecoveryCommand({registry,workspace,currentBinding:()=>learn.workingPersistenceBinding,refresh:()=>wave3Assembly?.refreshContext?.()});
    }
    const learnBindingInput={commands:registry,learn,structured,workspace,refreshContext:()=>wave3Assembly?.refreshContext()};
    return bindLearnSurface(learnBindingInput);
  }
  if(consumer==='shell'){setBanner(consumer,'CEP · Workspace Home','Navigate across CEP workspaces');const stage=ensureStage({consumer});stage.innerHTML='<section class="m0-home"><h1>CEP workspace</h1></section>';if(!shellNavigation)return {surface:'shell',pendingNavigationBinding:true};const binding=bindShellSurfaceCommands({commands:registry,navigation:shellNavigation});const renderLocaleProjection=()=>{if(new URLSearchParams(location.search).get('utility')==='notes')return;const route=binding.routeContext,active:{id?:string;description?:{ar?:string;en?:string}}=route.activeSurface||{},activeLabel=localizedRegionLabel(active),activeDescription=String(active.description?.[document.documentElement.lang==='en'?'en':'ar']||active.description?.en||active.description?.ar||'');workspace.region('LEFT',{html:`<section class="m0-domain-nav"><h2>${html(m0Copy('Global destinations'))}</h2>${compactRegionList(route.globalDestinations)}<h3>${html(m0Copy('Current area surfaces'))}</h3>${compactRegionList(route.areaSurfaces)}</section>`,label:m0Copy('CEP destinations')});workspace.region('RIGHT',{html:`<style>.m0-shell-route-context .m0-semantic-list>div{grid-template-columns:minmax(0,1fr);gap:3px}.m0-shell-route-context .m0-semantic-list bdi{display:block;white-space:nowrap;overflow-x:auto;max-width:100%;direction:ltr;unicode-bidi:isolate}</style><section class="m0-domain-nav m0-shell-route-context"><h2 dir="auto">${html(activeLabel)}</h2>${activeDescription?`<p dir="auto">${html(activeDescription)}</p>`:''}<dl class="m0-semantic-list"><div><dt>Surface</dt><dd><bdi dir="ltr">${html(active.id||route.surface||'shell')}</bdi></dd></div><div><dt>Area</dt><dd><bdi dir="ltr">${html(route.activeArea||'')}</bdi></dd></div></dl></section>`,label:m0Copy('Route context')});workspace.region('BOTTOM',{html:semanticProjection(route.history),label:m0Copy('Navigation history'),summary:m0Copy('Route/history state only; no domain state is inferred.')});workspace.toolbar(binding.commands,{contextProvider:()=>({surface:route.surface,activeArea:route.activeArea})});localizeM0CommandCopy(workspace,registry);};renderLocaleProjection();return {...binding,renderLocaleProjection};}
  if(consumer==='today'){
    const adapter=new TodayProjectionDomainAdapter({providers:Array.isArray(context.todayProviders)?context.todayProviders:[],continuationResolver:context.todayContinuationResolver||null}),stage=ensureStage({consumer});
    setBanner(consumer,'Today · Projection','Projection only · no canonical progress or Mastery writes');
    const project=adapter.project.bind(adapter);
    const renderTodayRegions=projection=>{
      const selected=adapter.selectedItem();
      workspace.region('LEFT',{html:`<section class="m0-domain-nav" data-today-navigation><h2>${html(m0Copy('Today projection'))}</h2><p>${html(m0Copy('Filter'))} · <bdi dir="ltr">${html(projection.filter||'ALL')}</bdi></p>${compactTodayProjectionList(projection.items||[])}</section>`,label:m0Copy('Today projection')});
      // Today-specific projection geometry: RIGHT may be only ~220px wide after the
      // surrounding Shell panes. The generic two-column semantic grid reserves
      // >=120px for the field label and left as little as 55px for the value,
      // breaking valid English tokens character by character. Reflow the Today
      // context as stacked field name/value pairs; leave other consumers and
      // the global Context Inspector owner unchanged. Long technical tokens
      // retain exact bytes, LTR isolation and a hover title instead of wrapping.
      const todayContextStyle=`<style>[data-today-context] .m0-semantic-list>div{grid-template-columns:minmax(0,1fr);gap:3px}[data-today-context] .m0-semantic-list dd{min-width:0;max-width:100%;overflow-x:auto;overflow-y:hidden;overflow-wrap:normal;word-break:normal}[data-today-context] .m0-semantic-list dt{overflow-wrap:normal;word-break:normal}[data-today-context] .m0-technical-token{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr;unicode-bidi:isolate}</style>`;
      workspace.region('RIGHT',{html:`${todayContextStyle}<section data-today-context="true" dir="auto">${semanticProjection(selected||{state:'UNAVAILABLE'})}</section>`,label:m0Copy('Selected Today context')});
      workspace.region('BOTTOM',{html:semanticProjection({state:projection.state,filter:projection.filter,viewState:projection.viewState,sourceTotalCount:projection.sourceTotalCount,visibleCount:projection.visibleCount,retainedFromLastSuccess:projection.retainedFromLastSuccess,sources:projection.sources?.map(source=>({providerId:source.providerId,state:source.state,observedAt:source.observedAt,errorRef:source.errorRef||null}))}),label:m0Copy('Projection status'),summary:'Observed projection truth only; no progress or Mastery write is inferred.'});
      return projection;
    };
    adapter.project=(sourcesOverride=null)=>renderTodayRegions(project(sourcesOverride));
    const todayResumeHandoff=async(itemId)=>{
      const prepared=adapter.resume(itemId);
      if(!prepared.ok)return prepared;
      const identity=prepared.continuation,revisionId=identity?.bookmark?.sourceRevisionId;
      if(identity?.destination!=='library'||!identity?.objectId||!revisionId||prepared.resolution?.resolutionRef!==identity.objectId+'@'+revisionId)
        return {ok:false,status:'TODAY_EXACT_HANDOFF_UNSUPPORTED',mutated:false};
      const client=new DomainWorkingStateClient('learn').client;
      let read;try{read=await client.readDocument(identity.objectId);}catch{return {ok:false,status:'TODAY_TARGET_READ_FAILED',mutated:false};}
      if(read?.ok!==true||read.document?.id!==identity.objectId||read.revisionId!==revisionId)
        return {ok:false,status:read?.ok===true?'TODAY_TARGET_REVISION_CHANGED':'TODAY_TARGET_REMOVED_OR_UNAVAILABLE',mutated:false};
      if(!shellNavigation?.navigateToObject)return {ok:false,status:'TODAY_SHELL_OBJECT_NAVIGATION_UNAVAILABLE',mutated:false};
      return shellNavigation.navigateToObject('library',{sourceDocumentId:identity.objectId});
    };
    const todayBindingInput={host:stage,commands:registry,adapter,workspace,resumeHandoff:todayResumeHandoff};const composed=composeTodayOrchestrationPresentation(todayBindingInput);
    // Register with the existing Shell owner: persist Today-specific projection context,
    // never duplicate Shell bookmark storage or store a canonical Today shadow object.
    shellNavigation?.registerContextProvider({
      surface:'today',
      capture:()=>({todayFilter:adapter.filter,todayItemId:adapter.selectedItemRef?JSON.stringify([adapter.selectedItemRef.providerId,adapter.selectedItemRef.itemId]):null}),
      restore:context=>{
        try{
          const desired=String(context?.todayFilter||'ALL').toUpperCase();
          if(desired!=='ALL'&&!['CONTINUE_SESSION','RECOMMENDATION','ATTENTION','RECENT_CONTEXT','PROGRESS'].includes(desired))return false;
          adapter.setFilter(desired);adapter.project(adapter.lastProjection?.sources||null);
          const itemId=context?.todayItemId;
          if(itemId!=null&&typeof itemId==='string')adapter.selectItem(itemId);
          adapter.project(adapter.lastProjection?.sources||null);
          composed.render();return true;
        }catch{return false;}
      }
    });
    workspace.toolbar([...composed.binding.commands],{contextProvider:()=>({itemId:adapter.selectedItemRef?JSON.stringify([adapter.selectedItemRef.providerId,adapter.selectedItemRef.itemId]):null,version:adapter.selectedRecommendation?.version||null,route:'today-orchestration'})});
    return {adapter,binding:composed.binding,composed,renderLocaleProjection:()=>{if(adapter.lastProjection)renderTodayRegions(adapter.lastProjection);return composed.render();}};
  }
  if(consumer==='rq'){
    if(!analyticalCompareOwner)throw Error('R6_CENTRAL_ANALYTICAL_COMPARE_REQUIRED');
    const persistence=new DomainWorkingStateClient('rq'),readClient=new ResearchQualityReadClient(persistence.client);
    let readModel=null,providerError=null;
    try{readModel=await readClient.workbench()}catch(error){providerError=String(error?.message||error)}
    const {providerDescriptor,records,providerAdmitted,epistemicState}=classifyM0RqSource(readModel,providerError);
    const adapter=new RQDomainAdapter(records,{persistence,analyticalCompareOwner,providerId:String(providerDescriptor.providerId||'rq.local-sqlite-read.v1'),providerAdmitted,providerClassification:String(providerDescriptor.classification||'UNAVAILABLE'),providerEpistemicState:epistemicState,readModel}),rqBindingInput={commands:registry,adapter,workspace},binding=bindRqSurface(rqBindingInput),stage=ensureStage({consumer});
    Object.assign(adapter,{readClient,providerError});
    setBanner(consumer,'RQ · Research Analysis','Research working analysis');
    /* b2 (OFFLOAD-03 C-X2, filed-not-applied): mount the purpose-built RQ workspace from the
       composition root. bindRqSurface() owns the command binding plus its guarded deferred
       mount, and mountRqWorkspace() composes the surface itself — rq no longer routes through
       the generic renderTypedCollectionStage branch. */
    mountRqWorkspace({stage,workspace,registry,adapter});
    const mounted={surface:'rq',owner:RQ_COMPOSITION_OWNER,mountedBy:'mountRqWorkspace',render:()=>refreshRqWorkspace()};
    return {adapter,binding,mounted,centralAnalyticalCompareOwner:analyticalCompareOwner.owner};
  }
  if(consumer==='visualize'){
    const sharedSpatial=wave3Assembly?.spatial;
    if(!sharedSpatial?.model)throw Error('B3R_VISUALIZE_SHARED_SPATIAL_REQUIRED');
    // Product default reads real internally committed CEP objects. Balanced6
    // stays confined to explicit acceptance fixtures, never production truth.
    const internalProvider=new CepInternalVisualizeProvider();
    const admission=await internalProvider.refresh();
    const canonicalRows=admission.ok?internalProvider.read().objects:[];
    const representations=canonicalRows.map((row,index)=>({representationId:`cep-doc:${row.objectId}`,canonicalRef:{...row.canonicalRef,projectionObjectId:row.objectId},label:row.title,x:80+(index%5)*160,y:80+Math.floor(index/5)*110,views:['TREE','PATH','GRAPH','CANVAS']}));
    // Reconcile source-backed representation identities with the ONE shared
    // SpatialModel before binding the Visualize adapter. Remove only old
    // acceptance-owned representation nodes, never unrelated Spatial nodes.
    const model=sharedSpatial.model;
    const acceptanceIds=new Set(model.nodes.filter(node=>String(node.id).startsWith('b6-rep-')&&(node.visualizeRepresentation===true||node.status==='Local acceptance projection')).map(node=>node.id));
    model.nodes=model.nodes.filter(node=>!acceptanceIds.has(node.id));
    model.edges=model.edges.filter(edge=>!acceptanceIds.has(edge.source)&&!acceptanceIds.has(edge.target));
    for(const id of acceptanceIds)model.selection.delete(id);
    const knownIds=new Set(model.nodes.map(node=>String(node.id)));
    for(const rep of representations){
      if(knownIds.has(rep.representationId)){
        const old=model.nodes.find(n=>String(n.id)===rep.representationId);
        if(old?.visualizeRepresentation!==true||old?.canonicalRef?.sourceDomain!==rep.canonicalRef.sourceDomain||old?.canonicalRef?.objectId!==rep.canonicalRef.objectId)throw Error('VISUALIZE_SHARED_SOURCE_ID_COLLISION');
        // Existing shared node owns presentation geometry. Refresh source identity without replacing it.
        old.label=rep.label;old.canonicalRef=structuredClone(rep.canonicalRef);continue;
      }
      const node={id:rep.representationId,representationId:rep.representationId,visualizeRepresentation:true,x:rep.x,y:rep.y,label:rep.label,type:'representation',canonicalRef:structuredClone(rep.canonicalRef),views:[...rep.views],presentationState:{scope:'REPRESENTATION_PRESENTATION_ONLY',canvasLocal:true}};
      model.nodes.push(node);knownIds.add(node.id);
    }
    model.syncSelectionProjection();
    const params=new URLSearchParams(location.search),stateId=params.get('visualizeStateId')||'current';
    const adapter=new VisualizeDomainAdapter({provider:internalProvider,representations,spatialModel:model,workingStateId:stateId}),truth=adapter.providerTruth(),stage=ensureStage({consumer});
    const visualClient=new DomainWorkingStateClient('visualize');adapter.persistence=visualClient;
    try{
      const restored=await visualClient.readWorking(stateId,{ownedSnapshot:true,emptySnapshot:()=>adapter.workingState({readonlySnapshots:true})});
      if(restored.ok===false||stateId!=='current'&&!restored.payload)throw Error(T('مساحة التصور المطلوبة غير متاحة.','The requested Visualize workspace is unavailable.'));
      if(restored.payload){
        adapter.restoreWorkingState(restored.payload);
        if(restored.restoredFrom==='EXPLICIT_WORKING_STATE'){adapter.retainHydratedCommittedSnapshot(restored.payload);adapter.lastSaveReceipt={ok:true,persisted:true,revision:restored.revision,readback:true};}
      }
    }catch(error){adapter.storageError=String(error.message||error);workspace.status(adapter.storageError,'error');}
    adapter.syncCanonicalProjection();
    const contextId=params.get('contextObjectId');
    if(contextId){
      const target=adapter.storageError?null:adapter.representationRecord(contextId),mode=target&&(target.views.includes(adapter.activeViewMode)?adapter.activeViewMode:target.views[0]);
      if(mode){
        adapter.activateView(mode);
        adapter.select({mode,representationIds:[contextId],route:'typed-related-context'});
      }else{
        if(!adapter.storageError)workspace.status(T('التمثيل المرتبط غير متاح في هذه المساحة.','The linked representation is unavailable in this workspace.'),'info');
        adapter.model.selectionKernel.clear({source:'unavailable-visualize-context'});
      }
      stage.dataset.visualizeContextStatus=adapter.storageError?'WORKSPACE_UNAVAILABLE':mode?'SELECTED':'TARGET_UNAVAILABLE';
    }
    bindDomainWorkingPersistence({adapter,client:visualClient,stateId,hydrationAdmitted:!adapter.storageError,snapshot:()=>captureSharedWorkingSnapshot(adapter.workingState({readonlySnapshots:true}),{cacheCanonical:false}),captureSnapshot:()=>captureSharedWorkingSnapshot(adapter.workingState({readonlySnapshots:true}),{cacheCanonical:false}),captureSnapshotAsync:()=>Promise.resolve(captureSharedWorkingSnapshot(adapter.workingState({readonlySnapshots:true}),{cacheCanonical:false})),mutationToken:()=>adapter.workingMutationToken(),mutationTokenEqual:sameDomainWorkingSnapshots,mutations:['createWorkingRepresentation','createWorkingRepresentations','editWorkingRepresentation','setRepresentationViews','setRepresentationAppearance','linkWorkingRepresentations','linkWorkingRelations','updateWorkingRelation','removeWorkingRelation','reorderWorkingTree','duplicateRepresentation','removeRepresentation','move','align','distribute','setSelectionLocked','groupSelection','viewport','createCanvasOnlyLink','reparentWorkingRepresentation','moveWorkingPathStep','undoPresentation','redoPresentation'],restore:payload=>{adapter.restoreWorkingState(payload);binding.setView(adapter.activeViewMode,{route:'working-state-restored'});}});await adapter.provider?.recoverPending?.();
    if(wave3Assembly?.bottomOwner&&!wave3Assembly.bottomOwner.providerDescriptor('visualize.working-history'))wave3Assembly.registerBottomProvider({descriptor:()=>({contract:BOTTOM_DEEP_WORK_PROVIDER_CONTRACT,id:'visualize.working-history',family:'structured',sourceOwner:adapter.model.interactionKernel.ownerId,readOnly:true,ownsCanonicalContent:false,tabs:['history']}),read:()=>({providerId:'visualize.working-history',family:'structured',sourceOwner:adapter.model.interactionKernel.ownerId,readOnly:true,ownsCanonicalContent:false,documentId:'visualize/'+stateId,workingRevision:adapter.presentationHistory().history.length,committedRevision:committedRevision(adapter.lastSaveReceipt)??visualClient.versions.get(stateId)??'UNSAVED',dirty:adapter.hasUnsavedMapEdits(),historyIndex:adapter.presentationHistory().history.length-1,historyLength:adapter.presentationHistory().history.length,canUndo:adapter.presentationHistory().history.length>0,canRedo:adapter.presentationHistory().future.length>0,history:adapter.presentationHistory().history.map((snapshot,index)=>({id:'spatial-checkpoint-'+index,label:T('نقطة عمل','Working checkpoint')+' '+(index+1),workingRevision:index,nodes:snapshot.nodes.length,edges:snapshot.edges.length})),recovery:[],recoveryCount:0,externalAuthority:false})});
    let presentation=null;
    const visualizeBindingInput={commands:registry,adapter,workspace,initialView:adapter.activeViewMode,contextProvider:()=>{const mode=binding?.activeView?.()||'TREE',selection=adapter.selectionTruth(mode);return {representationIds:[...adapter.model.selection],primaryRepresentationId:selection.primaryRepresentationId,width:sharedSpatial.lastViewport?.width||sharedSpatial.svg?.clientWidth||0,height:sharedSpatial.lastViewport?.height||sharedSpatial.svg?.clientHeight||0,action:'fit'}},onViewChange:()=>presentation?.render?.(),beforeViewChange:()=>(window as any).CEPFoundation?.spatialTools?.cancelGesture?.(),onRepresentationChange:event=>{
      const mode=binding.activeView(),selection=event?.id==='visualize.select',alreadyRendered=selection&&String((event.payload as any)?.route||'').endsWith('-shared-spatial');
      if(!alreadyRendered&&(mode==='GRAPH'||mode==='CANVAS')){
        const focus=sharedSpatial.host.contains(document.activeElement)?event?.result?.selection?.focusId||adapter.selectionTruth(mode).focusId:null;
        sharedSpatial.render({focusId:focus});
      }
      if(selection)presentation?.refresh?.();else presentation?.render?.();
      if(['visualize.createWorking','visualize.duplicateRepresentation'].includes(event?.id)&&event?.result?.ok===true){
        const ids=event.result.representationIds||[event.result.representationId].filter(Boolean);
        if(ids.length){if(mode==='TREE')presentation?.revealContext?.(ids.at(-1));else presentation?.spatial?.()?.reveal?.(ids);}
      }
      if(wave3Assembly?.bottomOwner?.isOpen)wave3Assembly.renderBottom?.();
    }};const binding=bindVisualizeSurface(visualizeBindingInput);
    if(wave3Assembly?.inputOwner){const defaults=[['KeyD','visualize.duplicateRepresentation'],['KeyZ','visualize.undoPresentation'],['Shift+KeyZ','visualize.redoPresentation'],['KeyY','visualize.redoPresentation'],['KeyS','visualize.saveWorking']];wave3Assembly.inputOwner.configurationContext={familyKeymap:createFamilyKeymapDescriptor({id:'visualize-working-keymap',family:'spatial',semanticOwner:adapter.owner,bindings:defaults.flatMap(([key,commandId])=>['Ctrl','Meta'].map(mod=>({chord:mod+'+'+key,commandId,allow:true,when:(context:any)=>Boolean(context.target?.closest?.('[data-visualize-active-view]'))})))})};wave3Assembly.syncKeybindings();}

    setBanner(consumer,'Visualize · Spatial Representations',`${truth.authority} · Local working visualization · four editable views`);
    if(stage){stage.dataset.visualizeProviderAuthority=truth.authority;stage.dataset.visualizeCanonical=String(truth.canonical);stage.dataset.visualizeEditability=truth.editability;stage.dataset.visualizeSharedSpatialOwner=adapter.model.interactionKernel.ownerId;}
    const descriptor=()=>{
      const selectedModel=presentation?.spatial?.()?.model||adapter.model;if(selectedModel.selectionKernel.selectedRefs().some(ref=>ref.kind!=='node'))return spatialTypedContextDescriptor(selectedModel,{commands:registry,actionIds:(window as any).CEPFoundation?.spatialTools?.actions?.()||[],domainOwner:adapter.owner});
      const truth=adapter.providerTruth(),mode=binding.activeView(),view=adapter.view(mode).descriptor(),selection=adapter.selectionTruth(mode),primary=adapter.representationRecord(selection.primaryRepresentationId),hierarchy=adapter.hierarchyProjection(),canvasLinks=adapter.model.edges.filter(edge=>edge?.kind==='canvas-presentation').length;
      const viewLabel=({TREE:T('الشجرة','Tree'),PATH:T('المسار','Path'),GRAPH:T('الشبكة','Graph'),CANVAS:T('اللوحة','Canvas')} as Record<string,string>)[mode]||mode;
      const current=T('الحالي','Current');
      return {
        id:`visualize:${truth.providerId}:${truth.projectionStatus}:${mode}:${selection.state}`,
        providerId:'spatial-context',family:'spatial',subject:`${T('تمثيل','Representation')} ${viewLabel}`,
        eyebrow:T('سياق التمثيل','Representation context'),
        summary:T('تُحفظ التعديلات لدى مالكيها الداخليين، ويُحفظ تخطيط العرض بصورة مستقلة.','Canonical edits commit through their internal owners; geometry is saved independently.'),
        domainOwner:adapter.owner,
        revisionToken:`provider:${truth.providerId}|canonical:${truth.canonical}|editability:${truth.editability}|view:${mode}|selection:${adapter.model.selectionKernel.revision}|reps:${adapter.representationNodes().length}|history:${adapter.presentationHistory().history.length}|future:${adapter.presentationHistory().future.length}`,
        lenses:[
          {id:'representation',label:T('التمثيل','Representation'),tabs:[{id:'current',label:current,actions:spatialSelectionCommandActions(registry,(window as any).CEPFoundation?.spatialTools?.actions?.()||[]),fields:[
            {id:'selection-state',label:T('حالة التحديد','Selection state'),value:selection.state,technical:true},
            {id:'selected-set',label:T('العناصر المحددة','Selected set'),value:selection.selectedIds.join(' / ')||'none',technical:true},
            {id:'primary-focus',label:T('الأساسي / موضع التركيز','Primary / focus'),value:selection.primaryRepresentationId||'none',technical:true},
            {id:'anchor',label:T('مرتكز التحديد','Selection anchor'),value:selection.anchorId||'none',technical:true},
            {id:'canonical-object-id',label:T('معرّف الكائن الكانوني','Canonical object ID'),value:primary?.canonicalRef?.objectId||'none',technical:true},
            {id:'representation-id',label:T('معرّف التمثيل','Representation ID'),value:primary?.representationId||'none',technical:true},
            {id:'canvas-coordinates',label:T('إحداثيات اللوحة المحلية','Canvas-local coordinates'),value:primary?`x=${primary.x} · y=${primary.y}`:T('غير متاح','unavailable'),technical:true},
            {id:'presentation-scope',label:T('نطاق الحالة','State scope'),value:primary?.presentationState?.scope||'REPRESENTATION_PRESENTATION_ONLY',technical:true},
            {id:'duplicate-of',label:T('نسخة من','Duplicate of'),value:primary?.presentationState?.duplicateOf||'none',technical:true},
            {id:'canvas-links',label:T('روابط اللوحة فقط','Canvas-only links'),value:canvasLinks,technical:true},
            {id:'history-owner',label:T('مالك سجل العرض','Presentation history owner'),value:adapter.model.interactionKernel.ownerId,technical:true},
            {id:'identity-boundary',label:T('حدود الهوية','Identity boundary'),value:'representationId != canonicalObjectId',technical:true}
          ]}]},
          {id:'truth',label:T('حقيقة المزوّد','Provider truth'),tabs:[{id:'current',label:current,fields:[
            {id:'provider-id',label:T('المزوّد','Provider'),value:truth.providerId,technical:true},
            {id:'authority',label:T('الصلاحية','Authority'),value:truth.authority,technical:true},
            {id:'canonical',label:T('كانوني','Canonical'),value:String(truth.canonical),technical:true},
            {id:'editability',label:T('قابلية التعديل','Editability'),value:truth.editability,technical:true},
            {id:'relation-mutation',label:T('تعديل العلاقات الكانونية','Canonical relation mutation'),value:truth.relationMutation,technical:true},
            {id:'object-edit',label:T('تعديل الكائن الكانوني','Canonical object edit'),value:truth.objectEdit,technical:true},
            {id:'tree-hierarchy',label:T('هرمية الشجرة','Tree hierarchy'),value:hierarchy.status,technical:true},
            {id:'hierarchy-source',label:T('مصدر حقيقة الهرمية','Hierarchy source truth'),value:hierarchy.source,technical:true}
          ]}]},
          {id:'views',label:T('طرق العرض','Views'),tabs:[{id:'active',label:T('العرض النشط','Active view'),fields:[
            {id:'active-view',label:T('العرض النشط','Active view'),value:mode,technical:true},
            {id:'engine-owner',label:T('مالك المحرك المكاني المشترك','Shared Spatial engine'),value:view.engineOwner,technical:true},
            {id:'view-adapters',label:T('مهايئات العرض','View adapters'),value:adapter.viewDescriptors().map(item=>item.mode).join(' / '),technical:true},
            {id:'move',label:T('تعديل الهندسة','Geometry mutation'),value:view.capabilities.move?T('هندسة محلية قيد العمل','Local working geometry'):T('غير متاح في هذا العرض','Unavailable in this view'),technical:true},
            {id:'viewport',label:T('إطار العرض','Viewport'),value:view.capabilities.viewport?T('كاميرا التمثيل فقط','Representation camera only'):T('غير متاح في هذا العرض','Unavailable in this view'),technical:true}
          ]}]}
        ]
      };
    };
    if(wave3Assembly?.contextInspector){
      if(wave3Assembly.contextInspector.providerIds().includes('spatial-context'))wave3Assembly.contextInspector.unregisterProvider('spatial-context');
      wave3Assembly.contextInspector.registerProvider(defineContextDescriptorProvider({id:'spatial-context',family:'spatial',owner:adapter.owner,isApplicable:()=>true,describe:descriptor}));
      const legacyContext=document.querySelector<HTMLElement>('#domainContext'),foundationContext=wave3Assembly.contextContainer;
      if(legacyContext&&foundationContext&&foundationContext!==legacyContext){
        wave3Assembly.contextInspector.close('visualize-right-host-rebind',{restore:false});
        foundationContext.hidden=true;foundationContext.innerHTML='';
        wave3Assembly.contextContainer=legacyContext;
        legacyContext.hidden=false;legacyContext.inert=false;legacyContext.removeAttribute('aria-hidden');
        legacyContext.dataset.contextSemanticOwner='ContextInspectorHost';legacyContext.dataset.contextPresentationOwner='ContextInspectorHost';legacyContext.dataset.contextPresentationProvenance='VisualizeSharedRightRegion';
      }
      wave3Assembly.refreshContext();
    }
    registerDomainRecoveryCommand({registry,workspace,currentBinding:()=>adapter.storageError?null:adapter.workingPersistenceBinding,refresh:()=>presentation?.refresh?.()});
    const visualizeMountInput={stage,workspace,registry,adapter,binding,spatialView:sharedSpatial,providerTruth:truth,contextInspector:wave3Assembly?.contextInspector,refreshContext:()=>wave3Assembly?.refreshContext?.()};presentation=mountVisualizeFourViewComposition(visualizeMountInput);
    if(contextId&&stage.dataset.visualizeContextStatus==='SELECTED')presentation.revealContext(contextId);
    return {adapter,binding,presentation,renderLocaleProjection:()=>presentation.render(),centralSpatialOwner:adapter.model.interactionKernel.ownerId,providerTruth:truth,activeView:binding.activeView,sharedSpatialViewId:sharedSpatial.instanceId};
  }
  if(consumer==='enterprise'&&relations){const stage=ensureStage({consumer});const domain=withDomainWorkingBinding(new W03EnterpriseDomain({relationAdapter:relations,persistence:relations.workingPersistence}));domain.workingStateId=relations.workingStateId||'current';if(relations.workingReceipt?.restoredFrom==='AUTOSAVE_DRAFT_ONLY'&&relations.workingReceipt.revision===0)relations.workingPersistence.restoredEmptyBases.set(relations.workingStateId,new W03EnterpriseDomain({relationAdapter:createEnterpriseAdapter({fixture:false}) as unknown as NonNullable<ConstructorParameters<typeof W03EnterpriseDomain>[0]>['relationAdapter']}).workingState());if(relations.workingReceipt?.payload)domain.restoreWorkingState(relations.workingReceipt.payload);if(relations.workingReceipt?.ok===false)domain.storageState='unavailable';bindDomainWorkingPersistence({adapter:domain,stateId:relations.workingStateId||'current',hydrationAdmitted:relations.workingReceipt?.ok!==false,mutations:['create','addObject','addObjects','setObjectAppearance','pinBaseline','edit','revise','validate','publish','setTwinBinding']});const enterpriseInput={relationAdapter:relations,domain,bus:commandBus},composition=composeEnterpriseSurface(enterpriseInput);const contextObjectId=new URLSearchParams(location.search).get('contextObjectId');if(contextObjectId)composition.bus.execute('enterprise.inspect',{id:contextObjectId,route:'typed-related-context'});const presentation=renderEnterpriseSurface(stage,composition,{dir:workspace?.dir||'ltr',spatialView:wave3Assembly?.spatial||null});if(domain.authoring==='PUBLISHED'&&domain.publicationIdentity)void domain.verifyCanonicalPublication().then(()=>presentation.refresh?.());setBanner(consumer,'Enterprise · Digital Twin','Enterprise and Digital Twin modeling workspace');if(!registry.commands.has('enterprise.save'))registry.register('enterprise.save',domain.owner,T('حفظ النموذج','Save model'),()=>domain.saveDraft());registerDomainRecoveryCommand({registry,workspace,currentBinding:()=>domain.workingPersistenceBinding,refresh:()=>presentation.refresh?.()});workspace.toolbar(['working.recovery','enterprise.inspect','enterprise.edit','enterprise.revise','enterprise.twin','enterprise.save','enterprise.handoff']);localizeM0CommandCopy(workspace,registry);registerM0Context(wave3Assembly,{consumer,domain,summary:'Enterprise domain modeling and digital twin binding'});return {domain,composition,presentation,realStudio:true,renderLocaleProjection:()=>presentation.refreshLocale()};}
  if(consumer==='labs'||consumer==='scenarios'){
    const relation=seedRelations(consumer,[]),persistence=new DomainWorkingStateClient(consumer);
    const domain=consumer==='labs'
      ? withDomainWorkingBinding(new W03LabDomain({definition:{id:'lab-'+crypto.randomUUID(),revision:'local-r1',title:'',tasks:[],dependencies:[],requiredTools:[],environment:{capabilities:[]}},persistence}))
      : withDomainWorkingBinding(new W03ScenarioDomain({definition:{id:'scenario-'+crypto.randomUUID(),revision:'local-r1',title:'',phases:[],roles:[],environment:{capabilities:[]},rules:[],observability:[],completion:[]},persistence}));
    const stateId=new URLSearchParams(location.search).get(consumer==='scenarios'?'scenarioStateId':'labStateId')||'current';
    domain.workingStateId=stateId;
    try{const restored=await domain.restoreDraft(stateId);if(stateId!=='current'&&restored.state==='EMPTY')throw Error(consumer.toUpperCase()+'_STATE_NOT_FOUND');}catch(error){domain.storageState='unavailable';Object.assign(domain,{storageError:error.message})}
    if(consumer==='scenarios'&&domain instanceof W03ScenarioDomain){
      const scenario=domain;
      scenario.relationAdapter=relation;relation.fields=[{name:'label',label:'Relationship label'}];relation.mutationFence=()=>!scenario.pendingPublication&&!scenario.publicationPending&&scenario.lifecycle!=='PUBLISHED';
      const projection=scenario.studioProjection();relation.nodes=(projection.phases||[]).flatMap(p=>(p.elements||[]).map(e=>({id:e.id,label:e.title||e.id})));
      if(scenario.relationWorking){relation.hydrateWorkingProjection({...scenario.relationWorking,nodes:relation.nodes,canonicalProductTruth:false});relation.history=structuredClone(scenario.relationWorking.history||[]);relation.future=structuredClone(scenario.relationWorking.future||[]);}
      relation.subscribe(()=>{scenario.relationWorking={nodes:structuredClone(relation.nodes),records:structuredClone(relation.records),version:relation.version,history:structuredClone(relation.history),future:structuredClone(relation.future)};scenario.version++;scenario.lifecycle='DIRTY';scenario.workingPersistenceBinding?.changed?.();});
    }
    bindDomainWorkingPersistence({adapter:domain,hydrationAdmitted:domain.storageState!=='unavailable',stateId,mutations:consumer==='labs'?['author','revise','createDefinition','openDefinition','createSession','selectSession','recordTask','transitionSession','appendArtifact']:['author','revise']});
    const scenarioDomain=domain instanceof W03ScenarioDomain?domain:null;
    const scenarioRevisionResolver=scenarioDomain?createScenarioRevisionResolver():null;
    const shared={structuredHost:structured,spatialRelation:relation,...(scenarioRevisionResolver&&scenarioDomain?{scenarioRuntimeBinding:()=>scenarioRevisionResolver.forDefinition(scenarioDomain.definition),scenarioRevisionRefresh:()=>scenarioRevisionResolver.refresh(scenarioDomain.definition)}:{})};
    const composition=domain instanceof W03LabDomain?composeLabsSurface({domain,bus:commandBus,shared}):composeScenariosSurface({domain,bus:commandBus,shared});
    return mountStructuredStudio({consumer,domain,composition,workspace,registry,structured,wave3Assembly,api});
  }
  if(consumer==='results'){if(!analyticalCompareOwner||!timelineReplayOwner)throw Error('R6_RESULTS_SHARED_OWNERS_REQUIRED');const relation=seedRelations('results',[]),resultsPersistence=new ResultsPersistenceClient();let resultsCatalog;try{resultsCatalog=await resultsPersistence.catalog()}catch(error){resultsCatalog={state:'UNAVAILABLE',records:[],aar:[],error:{code:error.message}}}const domain=new W03ResultsDomain({records:resultsCatalog.records,providerState:resultsCatalog.state,providerError:resultsCatalog.error||null,persistence:resultsPersistence,timelineReplayOwner,analyticalCompareOwner});domain.hydrateAar(resultsCatalog.aar);const draftClient=new DomainWorkingStateClient('results');try{const receipt=await draftClient.readWorking('current',{emptySnapshot:()=>domain.workingState()});if(receipt.payload)domain.restoreWorkingState(receipt.payload)}catch(error){Object.assign(domain,{storageError:error.message})}bindDomainWorkingPersistence({adapter:domain,client:draftClient,mutations:['updateAarDraft','annotate']});const composition=composeResultsSurface({domain,bus:commandBus,shared:{spatialRelation:relation,timelineReplayOwner,analyticalCompareOwner}}),stage=ensureStage({consumer});setBanner(consumer,'Results · Replay / Compare / AAR','Recorded results · historical replay and analysis');return mountResultsStudio({domain,composition,stage,registry,workspace,wave3Assembly});}
  if(consumer==='runs'){const sharedSession=wave4Assembly?.operationalSession,relation=seedRelations('runs',[]),domain=new W03RunDomain(sharedSession&&simulation&&typeof sharedSession.registerProvider==='function'?{runtime:simulation,sessionOwner:sharedSession}:{}),composition=composeRunsSurface({domain,shared:{spatialRelation:relation}}),stage=ensureStage({consumer});const resultPersistence=new ResultsPersistenceClient(),sealCommand=composition.bus.commands.get('runs.seal');if(sealCommand)sealCommand.run=()=>resultPersistence.admitRun(domain);if(!registry.commands.has('runs.new'))registry.register('runs.new',domain.owner,T('تشغيل جديد','New run'),async()=>{
   const previousId=simulation.runId,previousVersion=simulation.run?.version,previousSeal=structuredClone(simulation.sealedReceipt);
   try{
    const sealed=await resultPersistence.admitRun(domain);
    const confirmedSeal=simulation.sealedReceipt;
    if(sealed.persisted!==true||sealed.readback!==true||sealed.ref?.resultId!==confirmedSeal?.id||sealed.ref?.revisionId!==confirmedSeal?.revision||previousSeal&&JSON.stringify(previousSeal)!==JSON.stringify(confirmedSeal)||simulation.runId!==previousId||sealed.record?.sourceRunInputRef?.runId!==previousId)throw Error('RUN_PRIOR_SEAL_EXACT_READBACK_REQUIRED');
    const receipt=await simulation.beginNewRun();
    if(receipt?.ok!==true||receipt.persisted!==true||!Number.isSafeInteger(receipt.revision)||receipt.revision<1||simulation.runId===previousId)throw Error('RUN_NEXT_RUN_DURABILITY_NOT_VERIFIED');
    const current=await simulation.persistence.read('current');
    if(current?.ok!==true||current.revision!==receipt.revision||current.payload?.runId!==simulation.runId)throw Error('RUN_NEXT_RUN_CURRENT_READBACK_REQUIRED');
    location.reload();return {...receipt,previousRunId:previousId,newRunId:simulation.runId,sealedRef:sealed.ref,priorSealVerified:true,readback:true};
   }catch(error){
    const code=String((error as any)?.code||(error as any)?.message||'RUN_NEW_FAILED');
    workspace.status(T('لم يثبت إغلاق التشغيل وبدء التشغيل الجديد؛ بقي العمل الحالي.','New run not confirmed; current work retained.')+' '+code,'error');
    return {ok:false,code,priorRunId:previousId,priorVersion:previousVersion,workingStateRetained:true,reload:false};
   }
  },()=>['STOPPED','COMPLETED','FAILED'].includes(simulation.run.lifecycle)?true:T('أوقف التشغيل الحالي أولًا.','Stop the current run first.'));setBanner(consumer,'Runs · Operational Run Workspace','InternalSimulation runtime truth · immutable Run Manifest · recorded timeline');const presentation=renderRunsSurface(stage,composition,{dir:workspace?.dir||null,locale:null,initialMode:'operations',regions:'shell',workspace});for(const id of ['runs.preflight','runs.prepare','runs.start','runs.stop','runs.seal']){const item=composition.bus.commands.get(id);if(!registry.commands.has(id))registry.register(id,item.owner,item.label,p=>{const receipt=presentation.execute(id,p);if(id==='runs.preflight')presentation.setMode('preflight');presentation.refresh();workspace.refreshToolbar();return receipt},p=>stage.dataset.runsRecordedView==='true'?{enabled:false,code:'RECORDED_READ_ONLY',reason:'Recorded simulation is read-only',availabilityOwner:item.owner}:composition.bus.availability(id,p));}const terminalCommand=registry.commands.get('OPEN_TERMINAL');if(terminalCommand){terminalCommand.owner=domain.owner;terminalCommand.run=p=>presentation.execute('OPEN_TERMINAL',p);terminalCommand.available=p=>composition.bus.availability('OPEN_TERMINAL',p);}workspace.toolbar(['runs.new','OPEN_TERMINAL','runs.preflight','runs.prepare','runs.start','runs.pause','runs.resume','runs.stop','runs.seal','runtime.disconnect','runtime.reconnect','view.recorded']);return {surface:'runs',composition,presentation,runtimeTruth:simulation?.descriptor?.()?.runtimeTruth||'INTERNAL_SIMULATION',operationalSessionOwner:wave4Assembly?.operationalSession?.owner||null,terminalRenderer:'XtermOperationalTerminalRenderer',realStudio:true};}
  if(['evidence','mastery','portfolio','reviews'].includes(consumer)){if(!analyticalCompareOwner)throw Error('R6_CENTRAL_ANALYTICAL_COMPARE_REQUIRED');return mountW04Group({consumer,registry,workspace,analyticalCompareOwner,reviewAuthorityRegistry,commandBus,wave3Assembly});}
  if(['configuration','manual_ai','releases','backup','health','processing','audit','validation'].includes(consumer)){let releaseCandidates:any[]=[];let releaseProviderFailure:string|null=null;
    if(consumer==='releases'){try{const result=await new DomainWorkingStateClient('releases').client.request('GET','/v1/releases/candidates');if(result?.ok===true&&result.dataOrigin==='REAL_LOCAL_PROVIDER'&&Array.isArray(result.candidates))releaseCandidates=result.candidates;else releaseProviderFailure=String(result?.code||'RELEASE_PROVIDER_UNAVAILABLE')}catch(error){releaseProviderFailure=String((error as any)?.message||error)}}
    const group=createW05RescueComposition({analyticalCompareOwner,reviewAuthorityRegistry,commands:commandBus,releaseCandidates});const selected=group.surfaces[consumer];if(consumer==='releases'&&releaseProviderFailure)Object.assign(selected,{storageError:releaseProviderFailure});if(consumer==='configuration'){const adapter=selected.adapter,client=new DomainWorkingStateClient('configuration');adapter.workingClient=client;try{const receipt=await client.readWorking('current',{emptySnapshot:()=>adapter.workingState()});if(receipt.payload)adapter.restoreWorkingState(receipt.payload)}catch(error){adapter.storageError=error.message}bindDomainWorkingPersistence({adapter,client,mutations:['beginProposal','validate','reset']});}if(consumer==='manual_ai'){const adapter=selected.adapter,client=new DomainWorkingStateClient('manual_ai');adapter.persistence=client;try{hydrateInternalReviewAuthorities(await client.client.request('GET','/v1/evidence-owner/owner'),reviewAuthorityRegistry);}catch(error){adapter.authorityStorageError=String(error?.message||error);}bindManualInternalSource(adapter,client.client);try{const receipt=await client.readWorking('current',{emptySnapshot:()=>adapter.workingState()});if(receipt.payload)adapter.restoreWorkingState(receipt.payload)}catch(error){adapter.storageError=error.message}registerDomainRecoveryCommand({registry,workspace,currentBinding:()=>adapter.workingPersistenceBinding,refresh:()=>selected.runtime.requestRender()});bindDomainWorkingPersistence({adapter,client,mutations:['updateRequestDeclaration','updateIntake','updateIntakeProvenance','updateReviewForm','prepare','export','import','review','select']});}if(consumer==='manual_ai'){
      registry.register('manual_ai.cancel','DomainWorkingStateClient','Cancel unsaved input',async()=>{const receipt=await selected.adapter.workingPersistenceBinding.cancelWorking();selected.runtime.requestRender();return receipt;},()=>!!selected.adapter.workingPersistenceBinding||'WORKING_STATE_STORAGE_UNAVAILABLE');
      let lastTextInput:HTMLInputElement|HTMLTextAreaElement|null=null;
      document.addEventListener('focusin',event=>{const target=event.target;if((target instanceof HTMLTextAreaElement||target instanceof HTMLInputElement)&&target.closest('[data-ma-owned="manual_ai"]'))lastTextInput=target;});
      registry.register('manual_ai.undo','BrowserNativeInputHistory','Undo typed input',()=>{if(!lastTextInput?.isConnected)return {ok:false,code:'MANUAL_TEXT_INPUT_FOCUS_REQUIRED'};lastTextInput.focus();const undone=document.execCommand('undo');return {ok:undone,code:undone?'MANUAL_INPUT_UNDONE':'MANUAL_INPUT_UNDO_UNAVAILABLE',workingOnly:true,canonicalMutation:false};},()=>!!lastTextInput?.isConnected||'MANUAL_TEXT_INPUT_FOCUS_REQUIRED');
    }
    if(consumer==='manual_ai'){registry.register('working.save','DomainWorkingStateClient','Save local working view / حفظ العمل المحلي',()=>selected.adapter.workingPersistenceBinding.save(),()=>!!selected.adapter.workingPersistenceBinding||'WORKING_STATE_STORAGE_UNAVAILABLE');selected.toolbarCommandIds=[...selected.toolbarCommandIds,'working.save'];}if(['configuration','manual_ai','releases'].includes(consumer))return {group,...mountW05Collection({consumer,composition:selected,registry,workspace,wave3Assembly})};if(['backup','health','processing'].includes(consumer)){const stage=ensureStage({consumer});setBanner(consumer,`${titleCase(consumer)} · Runtime Capability`,'Local capability status and actions');if(consumer==='health'&&wave3Assembly?.bottomOwner&&!wave3Assembly.bottomOwner.providerDescriptor('health.deep-work'))wave3Assembly.registerBottomProvider({descriptor:()=>({contract:BOTTOM_DEEP_WORK_PROVIDER_CONTRACT,id:'health.deep-work',family:'operational',sourceOwner:selected.owner,readOnly:true,ownsCanonicalContent:false,tabs:['history','domain-diagnostics']}),read:()=>selected.deepWorkProjection()});const runtimeMountInput={stage,registry,workspace,button,esc,onDeepRender:consumer==='health'?()=>wave3Assembly?.renderBottom?.():null,runtimeAdapter:undefined};const mounted=selected.mount(runtimeMountInput);const ids=[...registry.commands.keys()].filter(id=>id.startsWith(`${consumer}.`));workspace.toolbar(ids,{contextProvider:()=>consumer==='health'?{sourceId:selected.selected?.()?.sourceId||null}:consumer==='processing'?{jobId:selected.selected?.()?.jobId||null}:consumer==='backup'?{packageId:selected.snapshot?.().selectedPackageId||null}:{}});return {group,adapter:selected,mounted,providerBindings:'providerBindings' in group?group.providerBindings:undefined,truthCeilings:'truthCeilings' in group?group.truthCeilings:undefined};}if(consumer==='audit'){const stage=ensureStage({consumer});setBanner(consumer,'Audit · Durable Event Trace','Application event history and provenance');const auditMountInput={stage,registry,workspace,runtimeAdapter:selected};return {group,...mountAuditSurface(auditMountInput)};}if(consumer==='validation'){const ledger=new DomainWorkingStateClient('validation'),adapter=selected;try{const restored=await ledger.read('session-ledger');if(restored.payload){if(restored.payload.schema!=='cep.validation.local-ledger.v1'||restored.payload.formalReviewAuthority!==false||!Array.isArray(restored.payload.runs)||!Number.isSafeInteger(restored.payload.sequence)||restored.payload.sequence<0||restored.payload.runs.some(run=>!run?.requestId||!run?.resultId||run.status==='RUNNING'||!run.completedAt))throw Error('VALIDATION_LEDGER_INVALID');adapter.state.runs=restored.payload.runs;adapter.state.sequence=restored.payload.sequence;adapter.state.last=adapter.state.runs.at(-1)||null;}}catch(error){adapter.state.storageError=error.message;}const validate=adapter.validate,coordinator=createValidationLedgerCoordinator(ledger,adapter.state);adapter.validate=async(raw)=>coordinator.commit(await validate(raw));adapter.saveLedger=()=>coordinator.commit(adapter.state.last);const stage=ensureStage({consumer});setBanner(consumer,'Validation · Local Bounded Rules','Technical findings remain distinct from formal review');const validationMountInput={stage,registry,workspace,adapter:selected,onDeepRender:()=>{if(wave3Assembly?.bottomOwner?.isOpen)wave3Assembly.renderBottom?.();}};const mounted=mountValidationSurface(validationMountInput);if(wave3Assembly?.bottomOwner&&!wave3Assembly.bottomOwner.providerDescriptor('validation.session-evidence'))wave3Assembly.registerBottomProvider({descriptor:()=>({contract:BOTTOM_DEEP_WORK_PROVIDER_CONTRACT,id:'validation.session-evidence',family:'operational',sourceOwner:'ValidationConsumerAdapter',readOnly:true,ownsCanonicalContent:false,tabs:['domain-diagnostics']}),read:()=>mounted.deepWorkProjection()});return {group,...mounted};}}
  return {surface:consumer,composition:'NO_ADDITIONAL_CONTROLLER_COMPOSITION_REQUIRED'};
}
