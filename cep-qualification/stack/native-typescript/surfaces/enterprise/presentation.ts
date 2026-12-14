import {openAuthoredSpatialNode} from '../../foundation/spatial/authored-actions.js';
import {createCollectionViewportPlan} from '../../foundation/collection/viewport-window.js';
import {mountLocalNavigation} from '../../foundation/local-navigation.js';
import {projectSpatialTypedInspector} from '../../adapters/context-spatial.js';
import {SPATIAL_NODE_ICONS} from '../../foundation/spatial/node-icons.js';
import {restoreSpatialCollections,applySpatialPlacement,captureSpatialPlacement,mountSpatialPlacementHistory} from '../../foundation/spatial/working-presentation.js';
import {SpatialView} from '../../foundation/spatial.js';
import {productText as liveText} from '../../foundation/global/preferences/language-policy.js';
import {ENTERPRISE_OBJECT_TYPES} from '../../adapters/enterprise/domain.js';
import {structuredKnowledgeReferenceButton} from '../../adapters/related-context-navigation.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bdi=v=>`<bdi dir="ltr">${esc(v??'—')}</bdi>`;
const icon=id=>`<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${id}"></use></svg>`;
const stateTone=s=>s==='PUBLISHED'||s==='BOUND'||s==='AVAILABLE'?'success':s==='BASELINE_STALE'||s==='STALE'?'stale':s==='DETACHED'||s==='UNAVAILABLE'?'error':'neutral';
const commandButton=(id,label,composition,payload={},variant='')=>{const a=composition.bus.availability(id,payload);return `<button class="btn ent-btn" type="button" data-command="${id}"${variant?` data-variant="${variant}"`:''} aria-disabled="${!a.enabled}" ${a.enabled?'':`disabled title="${esc(a.reason)}"`}>${esc(label)}</button>`};

/* Focus survives re-render: remember the surface-owned control that had focus, put it back. */
const FOCUS_KEYS=[['object','object'],['facet','facet'],['mode','mode'],['modeTarget','mode-target'],['zoom','zoom'],['command','command'],['legendToggle','legend-toggle']];
const captureFocus=()=>{
  const el=typeof document!=='undefined'?document.activeElement:null;
  if(!(el instanceof HTMLElement))return null;
  for(const [key,attr] of FOCUS_KEYS){const value=el.dataset[key];if(value)return `[data-${attr}="${String(value).replace(/"/g,'')}"]`}
  return null;
};
const restoreFocus=selector=>{
  try{
    const el=document.querySelector<HTMLElement>(`.enterprise-studio ${selector}`)||document.querySelector<HTMLElement>(`#domainLeftRegion ${selector}`)||document.querySelector<HTMLElement>(`#domainContext ${selector}`);
    el?.focus?.({preventScroll:true});
  }catch{}
};

/* ---------------------------------------------------------------- language (G-20)
   Arabic and English are BOTH first-class; the active language is the user's Settings
   preference. Nothing here pins a product language — text is resolved on every render. */
const foundation=()=>typeof globalThis!=='undefined'?globalThis.CEPFoundation||null:null;
const activeLocale=()=>{
  const configured=foundation()?.preferences?.resolve?.('locale')?.preferredValue;
  const lang=String(configured|| (typeof document!=='undefined'?document.documentElement.lang:'')||'en');
  return lang.toLowerCase().startsWith('ar')?'ar':'en';
};
const TEXT={
  en:{
    eyebrow:'Enterprise digital twin workspace',structurePane:'Enterprise structure',contextPane:'Selection context',
    tabTopology:'Topology',tabTwins:'Digital Twins',tabRevisions:'Revisions',tabBaselines:'Baselines',tabState:'State / Validation',
    cmdCreate:'Create workspace',cmdBaseline:'Pin exact Baseline',cmdValidate:'Validate',cmdPublish:'Publish revision',
    cmdInspect:'Inspect selection',cmdEdit:'Connect / edit relation',cmdRevise:'New revision',cmdTwin:'Twin / rebase',cmdHandoff:'Prepare run',
    secFacets:'Enterprise Model',secObjects:'Enterprise-backed objects',secLocalObjects:'Local working objects',secTwins:'Digital Twins',secBaselines:'Baselines',secTemplates:'Device Templates',secRevisions:'Revisions',
    fSystems:'Systems',fApplications:'Applications',fServices:'Services',fNetworks:'Networks',fDevices:'Devices',fIdentities:'Identities',fData:'Data',fControls:'Security Controls',
    noSelection:'No selection',
    noSelectionHint:'Select a topology object to inspect its capabilities, behavior, telemetry and validation state. Previous selection context is cleared.',
    secCapabilities:'Capabilities',secBehavior:'Behavior',secTelemetry:'Telemetry generation',secValidation:'Validation',secRelations:'Typed relationships',
    lblId:'ID',lblType:'Type',lblSource:'Source',lblRevision:'Revision',lblLifecycle:'Lifecycle',
    sourceTruth:'Source truth',lblClassification:'Classification',lblCanonical:'Canonical product truth',lblPersistence:'Persistence',
    enabled:'Enabled',synthetic:'Synthetic',compatible:'Compatible',allowed:'Allowed with local scope',
    objects:'objects',legend:'Legend',legendTyped:'Typed relationship',legendDerived:'Derived / optional relationship',
    legendNote:'Solid = authored typed relation · dashed = derived overlay',
    zoomIn:'Zoom in',zoomOut:'Zoom out',fit:'Fit topology',
    topologyTitle:'Enterprise topology',twinTitle:'Training Twin — Application Security',
    draftRevision:'Draft Revision',publishedRevision:'Published Revision',
    deepLabel:'Temporary deep work',deepSummary:'validation · history · provenance',
    secValidationRules:'Validation rules',secLineage:'Revision lineage',secProvenance:'Provenance',
    workingRoot:'Current working root — no successor revision has been created yet.',
    cardTwin:'Digital Twin',cardEnterprise:'Enterprise',cardOverlay:'Overlay classification',cardBacked:'Enterprise-backed objects',cardLocal:'Simulation-local objects',
    cardIdentity:'Revision identity',cardRevisions:'Revisions',cardBaselines:'Baselines',cardBaselineDetail:'Pinned Baseline',cardState:'Authoring state',
    cardRelations:'Relation policy',cardTruth:'Truth boundaries',
    noteDistinct:'Enterprise and Twin remain distinct identities; rebinding selects another exact Baseline and never mutates a published one.',
    noteImmutable:'Baselines are immutable references. Rebinding a Twin selects another exact Baseline; it does not mutate a published Baseline in place.',
    noteLocal:'Rebase cannot promote Simulation-local objects into Enterprise inventory.',
    noteGeometry:'Geometry changes are representation-only; typed relation writes are validated by the shared RelationDomainAdapter before commit.',
    validated:'Validated',validationFailed:'Validation failed',validatedNone:'Validation passed',
    noBaselines:'No Baseline is pinned yet.',stateLabel:'State',baselineLabel:'Baseline',lineageLabel:'Lineage',digestLabel:'Digest',statusLabel:'Status',
    deepValidation:'Validation result',deepHistory:'History',deepProv:'Provenance boundary',
    facetCount:'objects',template:'template',templatesUnavailable:'No registered internal templates are available.',none:'None',
    hintStatus:'Select a topology object to inspect it.',
    tabsLabel:'Enterprise workbench views',lblTarget:'Target',cancel:'Cancel',done:'completed',
    stalePreview:'Twin marked BASELINE_STALE for an explicit rebase preview.',
    immutableNotice:'Published revision is immutable. Selection and analysis remain interactive; create a successor revision to write.',
    staleNotice:'Twin baseline is stale. Modelling remains interactive; Run preparation is blocked until explicit rebase.',
    facetEmpty:'no Enterprise object in this facet yet.',
    baselinePinned:'Exact Baseline identity pinned.',applyRelation:'Validate and apply relation',
    relationCommitted:'Typed relation committed; geometry was not used as semantic truth.',
    cardComposition:'Model composition',cardBinding:'Binding & validation',relationsLabel:'Typed relations',objectsBacked:'Enterprise-backed',objectsLocal:'Simulation-local'
  },
  ar:{
    eyebrow:'مساحة عمل المؤسسة والتوأم الرقمي',structurePane:'بنية المؤسسة',contextPane:'سياق التحديد',
    tabTopology:'طوبولوجيا',tabTwins:'التوائم الرقمية',tabRevisions:'الإصدارات',tabBaselines:'خطوط الأساس',tabState:'الحالة والتحقق',
    cmdCreate:'إنشاء مساحة عمل',cmdBaseline:'تثبيت Baseline دقيق',cmdValidate:'تحقق',cmdPublish:'نشر الإصدار',
    cmdInspect:'فحص التحديد',cmdEdit:'ربط / تحرير علاقة',cmdRevise:'إصدار جديد',cmdTwin:'التوأم / إعادة الارتكاز',cmdHandoff:'تحضير تشغيل',
    secFacets:'نموذج المؤسسة',secObjects:'كائنات المؤسسة المثبتة',secLocalObjects:'كائنات العمل المحلي',secTwins:'التوائم الرقمية',secBaselines:'خطوط الأساس',secTemplates:'قوالب الأجهزة',secRevisions:'الإصدارات',
    fSystems:'الأنظمة',fApplications:'التطبيقات',fServices:'الخدمات',fNetworks:'الشبكات',fDevices:'الأجهزة',fIdentities:'الهويات',fData:'البيانات',fControls:'ضوابط الأمان',
    noSelection:'لا يوجد تحديد',
    noSelectionHint:'حدّد كائنًا في الطوبولوجيا لفحص قدراته وسلوكه وقياساته وحالة التحقق. يُمسح سياق التحديد السابق.',
    secCapabilities:'القدرات',secBehavior:'السلوك',secTelemetry:'توليد القياسات',secValidation:'التحقق',secRelations:' العلاقات المحددة النوع',
    lblId:'المعرّف',lblType:'النوع',lblSource:'المصدر',lblRevision:'الإصدار',lblLifecycle:'دورة الحياة',
    sourceTruth:'حقيقة المصدر',lblClassification:'التصنيف',lblCanonical:'حقيقة المنتج المرجعية',lblPersistence:'الحفظ',
    enabled:'مفعّل',synthetic:'اصطناعي',compatible:'متوافق',allowed:'مسموح ضمن النطاق المحلي',
    objects:'كائنًا',legend:'المفتاح',legendTyped:'علاقة محددة النوع',legendDerived:'علاقة مشتقة / اختيارية',
    legendNote:'الخط المتصل = علاقة مؤلَّفة · المتقطع = طبقة مشتقة',
    zoomIn:'تكبير',zoomOut:'تصغير',fit:'ملاءمة الطوبولوجيا',
    topologyTitle:'طوبولوجيا المؤسسة',twinTitle:'توأم التدريب — أمن التطبيقات',
    draftRevision:'مسودة إصدار',publishedRevision:'إصدار منشور',
    deepLabel:'مساحة عمل مؤقتة',deepSummary:'التحقق · السجل · الإثبات',
    secValidationRules:'قواعد التحقق',secLineage:'سلالة الإصدار',secProvenance:'حدود الإثبات',
    workingRoot:'جذر العمل الحالي — لم يُنشأ إصدار لاحق بعد.',
    cardTwin:'التوأم الرقمي',cardEnterprise:'المؤسسة',cardOverlay:'تصنيف الطبقات',cardBacked:'كائنات المؤسسة',cardLocal:'كائنات المحاكاة المحلية',
    cardIdentity:'هوية الإصدار',cardRevisions:'الإصدارات',cardBaselines:'خطوط الأساس',cardBaselineDetail:'الـ Baseline المثبّت',cardState:'حالة التحرير',
    cardRelations:'سياسة العلاقات',cardTruth:'حدود الحقيقة',
    noteDistinct:'المؤسسة والتوأم هويتان منفصلتان؛ إعادة الارتكاز تختار Baseline دقيقًا آخر ولا تُعدّل إصدارًا منشورًا.',
    noteImmutable:'خطوط الأساس مراجع غير قابلة للتعديل. إعادة ارتكاز التوأم تختار Baseline دقيقًا آخر ولا تُعدّل Baseline منشورًا في مكانه.',
    noteLocal:'لا يمكن لإعادة الارتكاز رفع كائنات المحاكاة المحلية إلى جرد المؤسسة.',
    noteGeometry:'تغييرات الهندسة تمثيلية فقط؛ تُتحقق كتابات العلاقات المحددة النوع عبر RelationDomainAdapter المشترك قبل الالتزام.',
    validated:'تم التحقق',validationFailed:'فشل التحقق',validatedNone:'اجتياز التحقق',
    noBaselines:'لم يُثبّت أي Baseline بعد.',stateLabel:'الحالة',baselineLabel:'Baseline',lineageLabel:'السلالة',digestLabel:'البصمة',statusLabel:'الوضع',
    deepValidation:'نتيجة التحقق',deepHistory:'السجل',deepProv:'حدود الإثبات',
    facetCount:'كائنًا',template:'قالب',templatesUnavailable:'لا توجد قوالب مرتبطة بمزوّد داخلي بعد.',none:'لا شيء',
    hintStatus:'حدّد كائنًا في الطوبولوجيا لفحصه.',
    tabsLabel:'عروض مساحة عمل المؤسسة',lblTarget:'الهدف',cancel:'إلغاء',done:'اكتمل',
    stalePreview:'وُعلّم التوأم BASELINE_STALE كمعاينة إعادة ارتكاز صريحة.',
    immutableNotice:'الإصدار المنشور غير قابل للتعديل. يبقى التحديد والتحليل تفاعليين؛ أنشئ إصدارًا لاحقًا للكتابة.',
    staleNotice:'خط أساس التوأم قديم. تبقى النمذجة تفاعلية؛ تحضير التشغيل متوقف حتى إعادة الارتكاز.',
    facetEmpty:'لا يوجد كائن مؤسسة في هذا المحور بعد.',
    baselinePinned:'تم تثبيت هوية Baseline الدقيقة.',applyRelation:'تحقق من العلاقة وطبّقها',
    relationCommitted:'تم الالتزام بالعلاقة المحددة النوع؛ لم تُستخدم الهندسة كحقيقة دلالية.',
    cardComposition:'تركيب النموذج',cardBinding:'الارتكاز والتحقق',relationsLabel:'العلاقات المحددة النوع',objectsBacked:'كائنات المؤسسة',objectsLocal:'كائنات المحاكاة المحلية'
  }
};
const T=()=>TEXT[activeLocale()]||TEXT.en;
const FACETS=()=>[['fSystems','system'],['fApplications','application'],['fServices','service'],['fNetworks','network'],['fDevices','device'],['fIdentities','identity'],['fData','data'],['fControls','control']];
/* Categorize persisted provider nodes by exact type, never by label substring. */
const FACET_TYPES=Object.freeze({system:['System'],application:['Application'],service:['Service','Identity Service','Monitoring Service'],network:['Network','Network Device'],device:['Workstation','Network Device'],identity:['Identity Service'],data:['Database'],control:['Security Control']});

const STYLE=`
.enterprise-studio{height:100%;min-height:0;display:flex;flex-direction:column;background:var(--bg0);color:var(--text);direction:inherit;overflow:hidden}
.enterprise-studio *,.enterprise-studio *::before,.enterprise-studio *::after{box-sizing:border-box}
/* ---- compact workspace actions; Surface identity belongs to the shared TOP owner ---- */
.ent-eyebrow{font-size:11px;letter-spacing:.05em;color:var(--text3)}
.ent-actions{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:flex-end;margin-inline-start:auto}
.ent-sep{width:1px;min-height:24px;background:var(--line);margin:0 3px;align-self:stretch}
.ent-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;font-size:12.5px;font-weight:500;line-height:1;border:1px solid var(--line2);border-radius:7px;background:var(--bg2);color:var(--text);white-space:nowrap;cursor:pointer}
.ent-btn:hover:not(:disabled):not([aria-disabled=true]){border-color:var(--accent);background:var(--bg3)}
.ent-btn:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.ent-btn:disabled,.ent-btn[aria-disabled=true]{opacity:.55;cursor:not-allowed}
.ent-btn[data-variant=primary]{background:var(--accent);border-color:var(--accent);color:var(--bg0);font-weight:650}
.ent-btn[data-variant=primary]:hover:not(:disabled):not([aria-disabled=true]){background:var(--accent2);border-color:var(--accent2)}
.ent-btn[data-variant=primary]:disabled,.ent-btn[data-variant=primary][aria-disabled=true]{background:var(--bg2);border-color:var(--line);color:var(--text3);opacity:1}
/* ---- view tabs + contextual tools ---- */
.enterprise-modebar{display:flex;align-items:center;gap:2px 2px;padding:0 10px 6px;border-bottom:1px solid var(--line);background:var(--bg1);overflow-x:auto;overflow-y:hidden;flex:none;flex-wrap:wrap}
.enterprise-modebar .ent-tab{appearance:none;border:0;background:transparent;color:var(--text2);font:inherit;font-size:13px;font-weight:500;padding:12px 12px 10px;cursor:pointer;white-space:nowrap;border-bottom:2px solid transparent;margin-bottom:-1px;display:inline-flex;align-items:center;gap:7px}
.enterprise-modebar .ent-tab:hover{color:var(--text);background:var(--as)}
.enterprise-modebar .ent-tab:focus-visible{outline:2px solid var(--focus);outline-offset:-3px}
.enterprise-modebar .ent-tab[aria-pressed=true]{color:var(--text);border-bottom-color:var(--accent);font-weight:650}
.ent-tools{display:flex;align-items:center;gap:4px;padding-inline:6px;flex:none;position:relative;z-index:2;background:var(--bg1)}
.ent-tools .ent-btn{height:28px;padding:0 9px}
.ent-tools .ent-hint{font-size:11px;color:var(--text3);padding-inline-end:4px;white-space:nowrap}
/* ---- status + canvas ---- */
.ent-body{position:relative;min-height:0;flex:1;display:flex;flex-direction:column;overflow:hidden}
.ent-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.ent-status{font-size:11.5px;color:var(--text2);max-width:min(42ch,44vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:end}
.ent-status[data-tone=error]{color:var(--bad)}
.ent-status[data-tone=success]{color:var(--ok)}
.ent-status[data-tone=hint]{color:var(--text3)}
.ent-canvas{position:relative;flex:1 1 0;min-height:0;min-width:0;overflow:hidden;background:var(--bg0)}
.ent-canvas .spatial-host{position:absolute;inset:0;height:100%;width:100%;min-width:0;min-height:0;flex:none}
.ent-canvas .spatial-readout{left:auto;right:14px;inset-block-end:12px}
/* The shared readout declares direction:ltr for itself, so logical end would not mirror it;
   pin it explicitly opposite the mirrored legend to keep the two from colliding in RTL. */
[dir=rtl] .ent-canvas .spatial-readout{left:14px;right:auto}
.ent-canvas .minimap{left:auto;right:auto;inset-inline-end:12px;inset-block-end:34px}
.ent-legend{position:absolute;inset-block-end:12px;inset-inline-start:14px;z-index:3;width:206px;max-width:calc(100% - 28px);padding:9px 11px;border:1px solid var(--line2);border-radius:9px;background:color-mix(in srgb,var(--bg1) 95%,transparent);font-size:10.5px}
.ent-legend h4{margin:0;font-size:10.5px;font-weight:650;letter-spacing:.06em;color:var(--text2)}
.ent-legend-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px}
.ent-legend-toggle{font:inherit;font-size:11px;color:var(--text2);border:1px solid var(--line2);background:var(--bg1);border-radius:5px;min-height:27px;padding:4px 8px;cursor:pointer}
.ent-legend-toggle:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.ent-legend-toggle[data-floating=true]{position:absolute;inset-block-end:12px;inset-inline-start:14px;z-index:4}
.ent-legend ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.ent-legend li{display:grid;grid-template-columns:32px minmax(0,1fr);gap:8px;align-items:center;color:var(--text2)}
.ent-legend .key{height:0;border-top:2px solid var(--text2)}
.ent-legend .key.derived{border-top-style:dashed}
.ent-legend p{margin:7px 0 0;line-height:1.4;color:var(--text3)}
/* ---- structure (shell LEFT / collapsed fallback) ---- */
.ent-fallback{display:none;background:var(--bg1);min-width:0;overflow:auto}
.enterprise-studio[data-left=collapsed] .ent-fallback-left{display:block;border-bottom:1px solid var(--line);max-height:34vh;padding:4px 8px 8px}
.enterprise-studio[data-right=collapsed] .ent-fallback-right{display:block;border-top:1px solid var(--line);max-height:40vh;padding:12px 14px}
.ent-structure{display:block;padding:4px 6px 10px}
.ent-facet-children{margin-inline-start:13px;padding-inline-start:8px;border-inline-start:1px solid var(--line2)}
.ent-facet-children .ent-row{width:100%;font-size:11.5px}
.ent-facet-children .ent-muted{margin:0;padding:8px 5px;font-size:12px;line-height:1.5;overflow-wrap:anywhere}
.ent-facet-children[hidden]{display:none}
.ent-sec{padding:10px 4px 8px;border-bottom:1px solid var(--line)}
.ent-sec:last-child{border-bottom:0}
.ent-sec>h3{display:flex;align-items:center;gap:7px;margin:0 0 6px;padding:0 6px;font-size:11.5px;font-weight:650;letter-spacing:.03em;color:var(--text3)}
.ent-sec>h3 .ent-count{margin-inline-start:auto;font:10.5px var(--mono);color:var(--text3);letter-spacing:0}
.ent-row{display:flex;width:100%;align-items:center;gap:9px;min-height:31px;padding:5px 8px;margin:1px 0;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--text2);font:inherit;font-size:12.5px;text-align:start;cursor:pointer}
.ent-row .icon{flex:none;opacity:.85}
.ent-row .lbl{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ent-row .cnt{flex:none;font:10.5px var(--mono);color:var(--text3)}
.ent-row:hover{background:var(--bg2);border-color:var(--line2);color:var(--text)}
.ent-row:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
.ent-row[aria-current=true]{background:var(--as);border-color:var(--accent);color:var(--text);font-weight:600}
.ent-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--accent)}
.ent-dot[data-class=SIMULATION_LOCAL]{background:var(--bad)}
.ent-dot[data-tone=success]{background:var(--ok)}
.ent-dot[data-tone=warn]{background:var(--warn)}
/* ---- selection context (shell RIGHT / collapsed fallback) ---- */
.ent-context{display:grid;gap:0}
.ent-ctx-head{display:grid;gap:8px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.ent-ctx-head strong{font-size:14.5px;font-weight:650;overflow-wrap:anywhere}
.ent-ctx-sec{display:grid;gap:8px;padding:12px 0;border-bottom:1px solid var(--line)}
.ent-ctx-sec:last-child{border-bottom:0}
.ent-ctx-sec>h3{display:flex;align-items:center;gap:7px;margin:0;font-size:12.5px;font-weight:650;color:var(--text)}
.ent-ctx-sec>h3 .ent-chip{margin-inline-start:auto}
.ent-ctx-sec>p{margin:0;font-size:12.5px;line-height:1.55;color:var(--text2)}
.ent-bullets{margin:0;padding-inline-start:17px;display:grid;gap:5px;font-size:12.5px;line-height:1.5;color:var(--text2)}
.ent-dl{display:grid;grid-template-columns:minmax(0,1fr);gap:5px;margin:0;font-size:12.5px}
.ent-dl dt{color:var(--text3);min-width:0}
.ent-dl dd{margin:0;min-width:0;overflow-wrap:anywhere;color:var(--text)}
.ent-empty{display:grid;gap:9px}
.ent-empty strong{font-size:14px}
.ent-empty p{margin:0;font-size:12.5px;line-height:1.6;color:var(--text2)}
/* ---- chips ---- */
.ent-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border:1px solid var(--line2);border-radius:999px;background:var(--bg2);color:var(--text2);font-size:10.5px;font-weight:650;line-height:1.6;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.ent-chip[data-tone=success]{border-color:var(--ok);color:var(--ok);background:var(--oks)}
.ent-chip[data-tone=warn]{border-color:var(--warn);color:var(--warn);background:var(--warns)}
.ent-chip[data-tone=error]{border-color:var(--bad);color:var(--bad);background:var(--bads)}
.ent-chip[data-tone=accent]{border-color:var(--accent);color:var(--accent2);background:var(--as)}
.ent-chip[data-tone=violet]{border-color:var(--violet);color:var(--violet);background:color-mix(in srgb,var(--violet) 14%,transparent)}
/* ---- work panels (Digital Twins / Revisions / Baselines / State) ---- */
.ent-panel{min-height:0;flex:1;overflow:auto;padding:16px 18px 22px;display:grid;gap:14px;align-content:start}
.ent-split{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px}
.ent-card{border:1px solid var(--line);border-radius:10px;background:var(--bg1);padding:13px 15px;min-width:0}
.ent-card>h3{display:flex;align-items:center;gap:8px;margin:0 0 11px;font-size:13px;font-weight:650;color:var(--text)}
.ent-card>h3 .ent-chip{margin-inline-start:auto}
.ent-card>p{margin:0 0 8px;font-size:12.5px;line-height:1.55;color:var(--text2)}
.ent-card>p:last-child{margin-bottom:0}
.ent-kv{display:grid;grid-template-columns:minmax(0,max-content) minmax(0,1fr);gap:8px 14px;margin:0;font-size:12.5px}
.ent-kv dt{color:var(--text3);min-width:0}
.ent-kv dd{margin:0;min-width:0;overflow-wrap:anywhere}
.ent-list{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.ent-list li{display:flex;align-items:center;gap:10px;padding:7px 10px;border:1px solid var(--line);border-radius:7px;background:var(--bg2);font-size:12.5px;min-width:0}
.ent-list li .lbl{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ent-list li .meta{flex:none;font-size:11px;color:var(--text3)}
.ent-note{border:1px solid var(--line2);border-inline-start:3px solid var(--accent);border-radius:8px;padding:10px 12px;font-size:12.5px;line-height:1.55;color:var(--text2);background:var(--bg1)}
.ent-note[data-tone=warn]{border-inline-start-color:var(--warn);background:color-mix(in srgb,var(--warns) 45%,var(--bg1))}
.ent-note[data-tone=ok]{border-inline-start-color:var(--ok);background:color-mix(in srgb,var(--oks) 45%,var(--bg1))}
.ent-table{width:100%;border-collapse:collapse;font-size:12.5px}
.ent-table th{text-align:start;font-size:11px;font-weight:650;color:var(--text3);padding:0 10px 7px;border-bottom:1px solid var(--line);white-space:nowrap}
.ent-table td{padding:9px 10px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}
.ent-table tbody tr:last-child td{border-bottom:0}
.ent-table tr[data-active=true] td{background:var(--as)}
.ent-table-wrap{overflow-x:auto;min-width:0}
/* ---- temporary deep work (shell BOTTOM / collapsed fallback) ---- */
.ent-deep{background:var(--bg1);border-top:1px solid var(--line)}
.ent-deep>summary{cursor:pointer;padding:9px 16px;font-size:12.5px;font-weight:650;display:flex;align-items:center;gap:8px;list-style:none}
.ent-deep>summary::-webkit-details-marker{display:none}
.ent-deep>summary::before{content:"▸";color:var(--text3)}
.ent-deep[open]>summary::before{content:"▾"}
.ent-deep-body{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;padding:0 16px 14px;max-height:210px;overflow:auto}
.ent-deep-host{padding:2px 4px 4px}
.ent-deep-host .ent-deep-body{padding:0;max-height:none}
/* ---- responsive composition ---- */
@media(max-width:1180px){.ent-panel{padding:14px}.ent-actions{justify-content:flex-start}}
@media(max-width:900px){.enterprise-modebar .ent-actions{margin-inline-start:0;width:100%}.ent-status{max-width:100%;text-align:start}.ent-legend{width:196px}}
@media(max-width:640px){.ent-legend{inset-block-end:10px;inset-inline-start:10px;padding:8px 10px}}
@media(prefers-reduced-motion:reduce){.enterprise-studio *{scroll-behavior:auto!important;transition:none!important}}
`;

export function createEnterprisePresentationBinding(composition){
  if(!composition?.domain||!composition?.bus)throw Error('ENTERPRISE_PRESENTATION_COMPOSITION_REQUIRED');
  return Object.freeze({
    owner:'EnterpriseSurfacePresentation',
    workspaceInteraction:'WORKSPACE_FIRST',
    globalReadEditMode:false,
    domainOwner:composition.domain.owner,
    sharedOwners:composition.ownerBindings,
    regionContract:Object.freeze({TOP:'command binding only',LEFT:'typed structure content',CENTER:'shared Spatial presentation + typed state views',RIGHT:'selection context only',BOTTOM:'temporary deep work content only'})
  });
}

export function renderEnterpriseSurface(root,composition,{dir='ltr',spatialView=null}={}){
  if(!root||!composition)throw Error('ENTERPRISE_PRESENTATION_INPUT_REQUIRED');
  createEnterprisePresentationBinding(composition);
  if(typeof document!=='undefined')root.removeAttribute('dir');else root.dir=dir;
  root.dataset.surface='enterprise';root.dataset.workspaceInteraction='WORKSPACE_FIRST';delete root.dataset.readonly;
  let spatial=spatialView,mode='topology',status='',statusTone='neutral';
  const expandedFacets=new Set();let legendVisible=false;
  const regionState={shell:false,observers:[],reprojects:0,shellPending:false};

  const nodeOptions=()=>applySpatialPlacement((composition.domain.relations.nodes||[]).map(node=>({...node,status:'',subtitle:node.type?`Type: ${node.type}`:''})),composition.domain.spatialPresentation?.[composition.domain.enterpriseId||'current']);
  const relationPayloadFromForm=form=>{const source=form.elements.source.value,target=form.elements.target.value,type=form.elements.type.value;const payload:{source:string;target:string;type:string;direction:string;expectedVersion:number;sourcePin?:string;targetPin?:string}={source,target,type,direction:'directed',expectedVersion:composition.domain.relations.version};if(type==='CONNECTS_TO'){payload.sourcePin=`${source}:eth0`;payload.targetPin=`${target}:eth0`;}return payload};
  const setStatus=(message,tone='neutral')=>{status=String(message||'');statusTone=tone;const node=root.querySelector('[data-enterprise-status]');if(node){node.textContent=status||T().hintStatus;node.dataset.tone=tone}};
  const execute=(id,payload={})=>{
    const report=result=>{
      if(result?.ok===false){setStatus(`${result.code}: ${result.reason||T().hintStatus}`,'error');draw({preserveSpatial:true});setStatus(`${result.code}: ${result.reason||T().hintStatus}`,'error');return result}
      setStatus(`${id} · ${T().done}`,'success');draw({preserveSpatial:true});return result;
    };
    try{
      const result=composition.bus.execute(id,{...payload,route:'enterprise-presentation'});
      if(result&&typeof result.then==='function'){
        setStatus(`${id} · verifying…`,'neutral');draw({preserveSpatial:true});
        return result.then(report,error=>report({ok:false,code:String(error?.message||error)}));
      }
      return report(result);
    }catch(error){return report({ok:false,code:String(error?.message||error)})}
  };

  const revisionToken=s=>String(s.revisionId||'').replace(/^ENT-REV-[^0-9]*/i,'').replace(/-DRAFT$/i,'').replace(/^0+(?=\d)/,'')||'—';
  const chip=(label,tone='')=>`<span class="ent-chip"${tone?` data-tone="${tone}"`:''}>${esc(label)}</span>`;
  const stateChip=value=>chip(value,stateTone(value));
  const objectList=rows=>rows.length?`<ul class="ent-list">${rows.join('')}</ul>`:`<p>${esc(T().none)}</p>`;

  const validationRows=s=>{
    const checks=[[!!s.enterpriseId,T().lblId,s.enterpriseId],[!!s.revisionId,T().lblRevision,s.revisionId],[s.baseline.status==='AVAILABLE'&&!!s.baseline.id&&!!s.baseline.revision&&!!s.baseline.digest,T().baselineLabel,s.baseline.id||T().noBaselines]];
    return `<ul class="ent-list">${checks.map(([ok,label,value])=>`<li><span class="ent-dot" data-tone="${ok?'success':'error'}"></span><span class="lbl">${esc(label)}</span><span class="meta">${ok?esc(T().validated):esc(String(value))}</span></li>`).join('')}</ul>`;
  };

  /* ---------------------------------------------------------- work panels */
  const twinsPanel=s=>{
    const t=T();
    const backed=s.objects.filter(o=>o.classification==='ENTERPRISE_BACKED'),local=s.objects.filter(o=>o.classification==='SIMULATION_LOCAL'||o.classification==='LOCAL_WORKING_DRAFT');
    const row=o=>`<li><span class="ent-dot" data-class="${esc(o.classification)}"></span><span class="lbl">${esc(o.name||o.id)}</span><span class="meta">${esc(o.type||o.id)}</span></li>`;
    return `<div class="ent-panel"><div class="ent-split">
      <section class="ent-card"><h3>${esc(t.cardTwin)}${stateChip(s.twinBinding)}</h3><dl class="ent-kv"><dt>${esc(t.lblId)}</dt><dd>${bdi(s.twinId||t.none)}</dd><dt>${esc(t.cardEnterprise)}</dt><dd>${bdi(s.enterpriseId||t.none)}</dd><dt>${esc(t.baselineLabel)}</dt><dd>${bdi(s.baseline.id||t.none)}</dd><dt>${esc(t.stateLabel)}</dt><dd>${esc(s.twinBinding)}</dd></dl><p>${esc(t.noteDistinct)}</p></section>
      <section class="ent-card"><h3>${esc(t.cardBacked)}${chip(`${backed.length} ${t.objects}`,'success')}</h3>${objectList(backed.map(row))}<p>${esc(t.noteLocal)}</p></section>
      </div><div class="ent-split">
      <section class="ent-card"><h3>${esc(t.cardLocal)}${chip(`${local.length} ${t.objects}`,'warn')}</h3>${objectList(local.map(row))}</section>
      <section class="ent-card"><h3>${esc(t.cardOverlay)}</h3><dl class="ent-kv"><dt>${esc(t.cardBacked)}</dt><dd>${bdi(String(backed.length))}</dd><dt>${esc(t.cardLocal)}</dt><dd>${bdi(String(local.length))}</dd><dt>${esc(t.lblClassification)}</dt><dd>${bdi(s.sourceTruth.classification)}</dd></dl><p>${esc(t.noteGeometry)}</p></section>
    </div></div>`;
  };

  const revisionsPanel=s=>{
    const t=T();
    const lineage=s.lineage.at(-1);
    const published=s.publishedRevisions.filter(r=>r.revisionId!==s.revisionId);
    const backed=s.objects.filter(o=>o.classification==='ENTERPRISE_BACKED').length,local=s.objects.length-backed;
    const relationTypes=[...new Set(s.relations.map(r=>r.type))];
    return `<div class="ent-panel">
      <section class="ent-card"><h3>${esc(t.cardIdentity)}${stateChip(s.authoring)}</h3><dl class="ent-kv"><dt>${esc(t.cardEnterprise)}</dt><dd>${bdi(s.enterpriseId||t.none)}</dd><dt>${esc(t.lblRevision)}</dt><dd>${bdi(s.revisionId)}</dd><dt>${esc(t.stateLabel)}</dt><dd>${esc(s.authoring)}</dd><dt>${esc(t.baselineLabel)}</dt><dd>${bdi(s.baseline.id||t.none)}</dd><dt>${esc(t.secRelations)}</dt><dd>${bdi(`${s.relations.length} · v${s.relationVersion}`)}</dd></dl></section>
      <p class="ent-note" data-tone="${lineage?'':'warn'}">${esc(lineage?`${t.lineageLabel}: ${lineage.sourceRevisionId} → ${lineage.successorRevisionId} · ${lineage.reason}`:t.workingRoot)}</p>
      <div class="ent-split">
      <section class="ent-card"><h3>${esc(t.cardRevisions)}${chip(`${s.publishedRevisions.length} ${t.tabRevisions}`)}</h3>
        <div class="ent-table-wrap"><table class="ent-table"><thead><tr><th>${esc(t.lblRevision)}</th><th>${esc(t.stateLabel)}</th><th>${esc(t.lineageLabel)}</th><th>${esc(t.relationsLabel)}</th><th>${esc(t.digestLabel)}</th></tr></thead><tbody>
        <tr data-active="true"><td><bdi dir="ltr">${esc(s.revisionId)}</bdi></td><td>${esc(s.authoring)}</td><td>${esc(lineage?lineage.sourceRevisionId:t.workingRoot)}</td><td>${bdi(String(s.relations.length))}</td><td><bdi dir="ltr">${esc(s.baseline.digest||t.none)}</bdi></td></tr>
        ${published.map(r=>`<tr><td><bdi dir="ltr">${esc(r.revisionId)}</bdi></td><td>${esc(r.authoring)}</td><td>${esc(r.reason||'—')}</td><td>${bdi(String(r.relationCount??0))}</td><td><bdi dir="ltr">${esc(r.baselineDigest||t.none)}</bdi></td></tr>`).join('')}
        </tbody></table></div></section>
      <section class="ent-card"><h3>${esc(t.cardComposition)}${chip(`${s.objects.length} ${t.objects}`)}</h3><dl class="ent-kv"><dt>${esc(t.objectsBacked)}</dt><dd>${bdi(String(backed))}</dd><dt>${esc(t.objectsLocal)}</dt><dd>${bdi(String(local))}</dd><dt>${esc(t.relationsLabel)}</dt><dd>${bdi(String(s.relations.length))}</dd>${relationTypes.map(type=>`<dt><bdi dir="ltr">${esc(type)}</bdi></dt><dd>${bdi(String(s.relations.filter(r=>r.type===type).length))}</dd>`).join('')}</dl></section>
      </div></div>`;
  };

  const baselinesPanel=s=>{
    const t=T();
    const rows=s.baselines.map(b=>`<li><span class="ent-dot" data-tone="${b.status==='AVAILABLE'?'success':'warn'}"></span><span class="lbl"><bdi dir="ltr">${esc(b.id||t.none)}</bdi></span><span class="meta">${esc(`r${b.revision||'—'} · ${b.status||'UNAVAILABLE'}`)}</span></li>`);
    const valid=composition.domain.validate();
    return `<div class="ent-panel"><div class="ent-split">
      <section class="ent-card"><h3>${esc(t.cardBaselines)}${chip(`${s.baselines.length} ${t.tabBaselines}`)}</h3>${objectList(rows)}</section>
      <section class="ent-card"><h3>${esc(t.cardBaselineDetail)}${stateChip(s.baseline.status)}</h3><dl class="ent-kv"><dt>${esc(t.lblId)}</dt><dd>${bdi(s.baseline.id||t.none)}</dd><dt>${esc(t.lblRevision)}</dt><dd>${bdi(s.baseline.revision||t.none)}</dd><dt>${esc(t.digestLabel)}</dt><dd>${bdi(s.baseline.digest||t.none)}</dd><dt>${esc(t.cardTwin)}</dt><dd>${esc(s.twinBinding)}</dd></dl></section>
      </div><div class="ent-split">
      <section class="ent-card"><h3>${esc(t.cardBinding)}${chip(valid.ok?t.validated:t.validationFailed,valid.ok?'success':'error')}</h3><dl class="ent-kv"><dt>${esc(t.cardTwin)}</dt><dd>${esc(s.twinBinding)}</dd><dt>${esc(t.objectsBacked)}</dt><dd>${bdi(String(s.objects.filter(o=>o.classification==='ENTERPRISE_BACKED').length))}</dd><dt>${esc(t.relationsLabel)}</dt><dd>${bdi(String(s.relations.length))}</dd><dt>${esc(t.cardRevisions)}</dt><dd>${bdi(String(s.publishedRevisions.length))}</dd></dl></section>
      <section class="ent-card"><h3>${esc(t.secValidationRules)}${chip(valid.ok?t.validated:t.validationFailed,valid.ok?'success':'error')}</h3>${validationRows(s)}</section>
      </div><p class="ent-note" data-tone="warn">${esc(t.noteImmutable)}</p></div>`;
  };

  const statePanel=s=>{
    const t=T();
    const relationTypes=[...new Set(s.relations.map(r=>r.type))];
    return `<div class="ent-panel"><div class="ent-split">
      <section class="ent-card"><h3>${esc(t.secValidationRules)}${chip(s.authoring==='PUBLISHED'?t.validated:t.tabState,s.authoring==='PUBLISHED'?'success':'accent')}</h3>${validationRows(s)}</section>
      <section class="ent-card"><h3>${esc(t.cardState)}${stateChip(s.authoring)}</h3><dl class="ent-kv"><dt>${esc(t.lblRevision)}</dt><dd>${bdi(s.revisionId)}</dd><dt>${esc(t.stateLabel)}</dt><dd>${esc(s.authoring)}</dd><dt>${esc(t.cardTwin)}</dt><dd>${esc(s.twinBinding)}</dd><dt>${esc(t.secRelations)}</dt><dd>${bdi(`v${s.relationVersion} · ${s.relations.length}`)}</dd></dl></section>
      </div><div class="ent-split">
      <section class="ent-card"><h3>${esc(t.cardRelations)}</h3><p>${esc(t.noteGeometry)}</p><dl class="ent-kv">${relationTypes.map(type=>`<dt><bdi dir="ltr">${esc(type)}</bdi></dt><dd>${bdi(String(s.relations.filter(r=>r.type===type).length))}</dd>`).join('')}</dl></section>
      <section class="ent-card"><h3>${esc(t.cardTruth)}</h3><dl class="ent-kv"><dt>${esc(t.lblClassification)}</dt><dd>${bdi(s.sourceTruth.classification)}</dd><dt>${esc(t.lblCanonical)}</dt><dd>${bdi(String(s.sourceTruth.canonicalProductTruth))}</dd><dt>${esc(t.lblPersistence)}</dt><dd>${bdi(s.persistence.status)}</dd></dl><p>${esc(t.noteLocal)}</p></section>
    </div></div>`;
  };

  const topologyCanvas=()=>`<div class="ent-canvas"><div id="spatialHost" data-enterprise-spatial class="spatial-host" aria-label="${esc(T().topologyTitle)}"></div>${legendVisible?`<aside class="ent-legend" id="enterpriseLegend" aria-label="${esc(T().legend)}"><div class="ent-legend-head"><h4>${esc(T().legend)}</h4><button type="button" class="ent-legend-toggle" data-legend-toggle="main" aria-controls="enterpriseLegend" aria-expanded="true">${esc(liveText("إخفاء","Hide"))}</button></div><ul><li><span class="key" aria-hidden="true"></span><span>${esc(T().legendTyped)}</span></li><li><span class="key derived" aria-hidden="true"></span><span>${esc(T().legendDerived)}</span></li></ul></aside>`:`<button type="button" class="ent-legend-toggle" data-floating="true" data-legend-toggle="main" aria-expanded="false">${esc(T().legend)}</button>`}</div>`;

  const centerPanel=s=>{
    const body=mode==='twins'?twinsPanel(s):mode==='revisions'?revisionsPanel(s):mode==='baselines'?baselinesPanel(s):mode==='state'?statePanel(s):topologyCanvas();
    return body+(mode==='topology'?'':'<div id="spatialHost" hidden></div>');
  };

  /* ---------------------------------------------------------- selection context */
  const rightContext=s=>{
    const t=T(),sel=s.selection;
    const workspaceContext=`<div class="ent-ctx-sec" data-enterprise-workspace-context><h3>${icon('history')}${esc(t.cardIdentity)}</h3><dl class="ent-dl"><dt>${esc(t.cardEnterprise)}</dt><dd>${bdi(s.enterpriseId||t.none)}</dd><dt>${esc(t.lblRevision)}</dt><dd>${bdi(s.revisionId)}</dd><dt>${esc(t.stateLabel)}</dt><dd>${esc(s.authoring)}</dd><dt>${esc(t.cardTwin)}</dt><dd>${esc(s.twinBinding)}</dd><dt>${esc(t.objects)}</dt><dd>${bdi(String(s.objects.length))}</dd></dl></div>`;
    if(!sel?.id)return `<div class="ent-context">${workspaceContext}<div class="ent-empty"><strong>${esc(t.noSelection)}</strong><p>${esc(t.noSelectionHint)}</p></div><div class="ent-ctx-sec"><h3>${icon('info')}${esc(t.sourceTruth)}</h3><dl class="ent-dl"><dt>${esc(t.lblClassification)}</dt><dd>${bdi(s.sourceTruth.classification)}</dd><dt>${esc(t.lblCanonical)}</dt><dd>${bdi(String(s.sourceTruth.canonicalProductTruth))}</dd><dt>${esc(t.lblPersistence)}</dt><dd>${bdi(s.persistence.status)}</dd></dl></div></div>`;
    const node=sel.kind==='DEVICE'?sel.object:null,relation=sel.kind==='LINK'?sel.relation:null,links=sel.kind==='DEVICE'?s.relations.filter(r=>r.source===sel.id||r.target===sel.id):[];
    const caps=node?.capabilities||[];
    const knowledge=node&&composition.domain.relations.nodes.find(record=>record.id===sel.id)?.knowledgeRef;
    return `<div class="ent-context">${workspaceContext}
      <div class="ent-ctx-head"><strong>${esc(node?.name||(relation?`${relation.source} → ${relation.target}`:sel.id))}</strong><div class="ent-chips">${chip(sel.classification||sel.kind,sel.classification==='SIMULATION_LOCAL'?'error':'accent')}${chip(node?.type||sel.kind)}</div></div>
      ${knowledge?`<div class="ent-ctx-sec">${structuredKnowledgeReferenceButton(knowledge,liveText('فتح المصدر','Open source'))}</div>`:''}
      <div class="ent-ctx-sec"><dl class="ent-dl"><dt>${esc(t.lblId)}</dt><dd>${bdi(sel.id)}</dd><dt>${esc(t.lblType)}</dt><dd>${esc(node?.type||sel.kind)}</dd><dt>${esc(t.lblSource)}</dt><dd>${esc(node?.source||'Canonical relation projection')}</dd><dt>${esc(t.lblRevision)}</dt><dd>${bdi(s.revisionId)}</dd><dt>${esc(t.lblLifecycle)}</dt><dd>${esc(node?.lifecycle||'—')}</dd></dl></div>
      ${relation?`<div class="ent-ctx-sec" data-enterprise-link-context><h3>${esc(t.secRelations)}</h3><dl class="ent-dl"><dt>ID</dt><dd>${bdi(relation.id)}</dd><dt>${esc(t.lblSource)}</dt><dd>${bdi(relation.source)}</dd><dt>${esc(t.lblType)}</dt><dd>${esc(relation.type)}</dd><dt>Target</dt><dd>${bdi(relation.target)}</dd></dl></div>`:''}
      ${caps.length?`<div class="ent-ctx-sec"><h3>${icon('list')}${esc(t.secCapabilities)}</h3><ul class="ent-bullets">${caps.map(c=>`<li>${esc(c)}</li>`).join('')}</ul></div>`:''}
      ${node?.behavior?`<div class="ent-ctx-sec"><h3>${icon('command')}${esc(t.secBehavior)}</h3><p>${esc(node.behavior)}</p></div>`:''}
      ${node?.telemetry?`<div class="ent-ctx-sec"><h3>${icon('history')}${esc(t.secTelemetry)}${chip(node.telemetry,node.telemetry==='Enabled'?'success':'warn')}</h3><p>${esc(node.telemetry==='Enabled'?'Generates application and access logs.':'Synthetic training telemetry; never canonical Enterprise inventory.')}</p></div>`:''}
      ${node?.validation?`<div class="ent-ctx-sec"><h3>${icon('shield')}${esc(t.secValidation)}${chip(node.validation,node.validation==='Compatible'?'success':'warn')}</h3><p>${esc(node.validation)}</p></div>`:''}
      ${links.length?`<div class="ent-ctx-sec"><h3>${icon('link')}${esc(t.secRelations)}${chip(String(links.length))}</h3><ul class="ent-bullets">${links.map(r=>`<li><bdi dir="ltr">${esc(r.type)} · ${esc(r.source===sel.id?r.target:r.source)}</bdi></li>`).join('')}</ul></div>`:''}
    </div>`;
  };

  /* ---------------------------------------------------------- structure pane */
  const structureViewport=createCollectionViewportPlan();
  const structureHtml=(s,windowed=false)=>{
    if(windowed)structureViewport.reset();
    const renderRows=(key,items,render)=>windowed?structureViewport.rows(key,items,item=>item.id,render):items.map(render).join('');
    const t=T();
    const facetObjects=kw=>s.objects.filter(o=>(FACET_TYPES[kw]||[]).includes(o.type));
    const objectRow=o=>`<button type="button" class="ent-row" data-object="${esc(o.id)}" aria-current="${s.selection.kind==='DEVICE'&&s.selection.id===o.id}" title="${esc(`${o.name||o.id} · ${o.type||''}`)}">${icon('ref')}<span class="lbl">${esc(o.name||o.id)}</span><span class="ent-dot" data-class="${esc(o.classification||'')}" aria-hidden="true"></span></button>`;
    const facetRow=([key,kw])=>{const objects=facetObjects(kw),opened=expandedFacets.has(kw);return `<button type="button" class="ent-row" data-facet="${esc(kw)}" aria-expanded="${opened}" aria-controls="ent-children-${esc(kw)}">${icon('chev')}<span class="lbl">${esc(t[key])}</span><span class="cnt">${objects.length}</span></button><div class="ent-facet-children" id="ent-children-${esc(kw)}" data-parent-facet="${esc(kw)}"${opened?'':' hidden'}>${opened?(objects.length?renderRows('Enterprise facet '+kw,objects,objectRow):`<p class="ent-muted" role="status">${esc(t.facetEmpty)}</p>`):''}</div>`};
    const backed=s.objects.filter(o=>o.classification==='ENTERPRISE_BACKED'),local=s.objects.filter(o=>o.classification==='SIMULATION_LOCAL'||o.classification==='LOCAL_WORKING_DRAFT');
    const sec=(glyph,title,count,rows)=>`<section class="ent-sec"><h3>${icon(glyph)}<span>${esc(title)}</span>${count===null?'':`<span class="ent-count">${esc(String(count))}</span>`}</h3>${rows}</section>`;
    const twinRow=`<button type="button" class="ent-row" data-mode-target="twins" aria-current="${mode==='twins'}">${icon('layout')}<span class="lbl">${esc(s.twinId||'Training Twin')}</span><span class="cnt">${esc(s.twinBinding)}</span></button>`;
    const baselineRows=s.baselines.length?s.baselines.map(b=>`<button type="button" class="ent-row" data-mode-target="baselines" aria-current="${mode==='baselines'}">${icon('save')}<span class="lbl"><bdi dir="ltr">${esc(b.id||t.none)}</bdi></span><span class="cnt">${esc(b.status||'UNAVAILABLE')}</span></button>`).join(''):`<button type="button" class="ent-row" data-mode-target="baselines">${icon('save')}<span class="lbl">${esc(t.noBaselines)}</span></button>`;
    const templateRows=`<p class="ent-muted" role="status">${esc(t.templatesUnavailable)}</p>`;
    const revisionRows=`<button type="button" class="ent-row" data-mode-target="revisions" aria-current="${mode==='revisions'}">${icon('history')}<span class="lbl"><bdi dir="ltr">${esc(s.revisionId)}</bdi></span><span class="cnt">${esc(s.authoring)}</span></button>`+(s.publishedRevisions.length?`<button type="button" class="ent-row" data-mode-target="revisions">${icon('lock')}<span class="lbl">${esc(t.cardRevisions)}</span><span class="cnt">${s.publishedRevisions.length}</span></button>`:'');
    return `<div class="ent-structure">
      ${sec('shield',t.secFacets,null,FACETS().map(facetRow).join(''))}
      ${sec('list',t.secObjects,backed.length,renderRows('Enterprise source objects',backed,objectRow))}
      ${sec('list',t.secLocalObjects,local.length,renderRows('Enterprise local objects',local,objectRow))}
      ${sec('panel',t.secTwins,null,twinRow)}
      ${sec('lock',t.secBaselines,s.baselines.length,baselineRows)}
      ${sec('folder',t.secTemplates,0,templateRows)}
      ${sec('history',t.secRevisions,null,revisionRows)}
    </div>`;
  };

  /* ---------------------------------------------------------- temporary deep work */
  const deepHtml=s=>{
    const t=T(),lineage=s.lineage.at(-1);
    return `<div class="ent-deep-body">
      <section class="ent-card"><h3>${esc(t.deepValidation)}${chip(s.authoring==='PUBLISHED'?t.validated:t.tabState,s.authoring==='PUBLISHED'?'success':'accent')}</h3>${validationRows(s)}</section>
      <section class="ent-card"><h3>${esc(t.deepHistory)}</h3><dl class="ent-kv"><dt>${esc(t.lineageLabel)}</dt><dd>${bdi(lineage?`${lineage.sourceRevisionId} → ${lineage.successorRevisionId}`:s.revisionId)}</dd><dt>${esc(t.cardRevisions)}</dt><dd>${bdi(String(s.publishedRevisions.length))}</dd><dt>${esc(t.secRelations)}</dt><dd>${bdi(`v${s.relationVersion}`)}</dd></dl></section>
      <section class="ent-card"><h3>${esc(t.deepProv)}</h3><dl class="ent-kv"><dt>${esc(t.lblClassification)}</dt><dd>${bdi(s.sourceTruth.classification)}</dd><dt>${esc(t.lblCanonical)}</dt><dd>${bdi(String(s.sourceTruth.canonicalProductTruth))}</dd><dt>${esc(t.lblPersistence)}</dt><dd>${bdi(s.persistence.status)}</dd></dl></section>
    </div>`;
  };

  /* SINGLE SHARED SPATIAL INSTANCE (SH-1 wiring correction).
     `spatialView` is the instance main.ts constructed and bound to RelationInteractionOwner.
     Every draw replaces root.innerHTML (single-container replacement render), which detaches
     that instance's host node. Instead of constructing a second/third SpatialView for the
     visible Enterprise canvas, the SAME host node is re-hosted into the freshly rendered
     canvas slot, so the central relation owner stays bound to the canvas the user can see
     and select in. */
  const inspectFromCanvas=(ids,route,redraw,kind='DEVICE')=>{
    const id=Array.isArray(ids)?ids.at(-1)||null:(ids||null);
    composition.bus.execute('enterprise.inspect',{id,kind: id?kind:null,route});
    setStatus(id?`${T().cmdInspect}: ${id}`:T().noSelection,id?'success':'neutral');
    if(redraw)draw();else refreshRegions();
  };
  const inspectFromStructure=(id,route,event?:MouseEvent)=>{
    if(spatial?.model?.nodes?.some(node=>node.id===id)){spatial.selectTyped({kind:'node',id},{toggle:!!(event?.ctrlKey||event?.metaKey),range:!!event?.shiftKey,union:!!(event?.ctrlKey||event?.metaKey),source:route});return;}
    inspectFromCanvas([id],route,true,'DEVICE');
  };
  let enterprisePlacementReady=false;
  const sharedSelectedEdge=view=>view?.selectedEdge||null;
  const wireSharedSpatial=view=>{
    const callbacks=view&&view.callbacks;if(!callbacks)return;
    if(!callbacks.__enterpriseBase)callbacks.__enterpriseBase={select:callbacks.select,open:callbacks.open,edgeSelect:callbacks.edgeSelect,change:callbacks.change};
    const base=callbacks.__enterpriseBase;
    callbacks.change=()=>{base.change?.();if(enterprisePlacementReady&&!view.gesture)composition.domain.setSpatialPlacement(composition.domain.enterpriseId||'current',captureSpatialPlacement(view));};
    callbacks.select=ids=>{base.select?.(ids);if(sharedSelectedEdge(view))return;inspectFromCanvas(ids,'shared-spatial-selection',false,'DEVICE')};
    callbacks.edgeSelect=id=>{base.edgeSelect?.(id);if(id){composition.bus.execute('enterprise.inspect',{id,kind:'LINK',route:'shared-spatial-edge'});refreshRegions();}};
    callbacks.open=(id,context={})=>{inspectFromCanvas([id],'shared-spatial-open',false);openAuthoredSpatialNode('enterprise',composition.domain,id,context);};
    callbacks.relation=id=>{view.setSelectedEdge(id);const f=(window as any).CEPFoundation;if(f?.registry?.availability('spatial.selection.editEdge').enabled)f.registry.execute('spatial.selection.editEdge',{route:'enterprise-topology-edge'});};
    callbacks.context=(x,y,target)=>{const f=(window as any).CEPFoundation,ws=f?.workspace;if(target?.kind==='edge'&&f?.spatialTools?.context?.(view,x,y,target))return;ws?.menu(target?.kind==='workspace'?['enterprise.addObject','enterprise.viewport.fit']:target?.kind==='edge'?['enterprise.edit','enterprise.validate']:['enterprise.openTerminal','enterprise.prepareNodeRun','enterprise.renameNode','enterprise.position','enterprise.undoLabel','enterprise.redoLabel','enterprise.inspect','enterprise.validate','enterprise.revise','enterprise.save','foundation.note'],x,y,{contextProvider:()=>({id:composition.domain.selection?.id,route:'enterprise-node-context'})});};
  };
  const restoreVisibleCamera=(view,saved)=>{
    restoreSpatialCollections(view,saved);if(saved?.camera)view.model.camera=structuredClone(saved.camera);
    if(!saved?.camera){
      const selected=composition.domain.snapshot().selection?.id;
      if(selected)view.frame([selected]);else view.fit();
    }else view.render();
  };
  const ensureSpatial=host=>{
    const savedPlacement=composition.domain.spatialPresentation?.[composition.domain.enterpriseId||'current'];enterprisePlacementReady=false;
    const shared=spatialView||spatial;
    if(!shared){
      spatial=new SpatialView(host,nodeOptions(),composition.domain.relations.project(),{
        select:ids=>inspectFromCanvas(ids,'shared-spatial-selection',false),
        open:id=>inspectFromCanvas([id],'shared-spatial-open',true),
        change:()=>{}
      });
      spatial.setActiveMode('author');
      requestAnimationFrame?.(()=>{restoreVisibleCamera(spatial,savedPlacement);enterprisePlacementReady=true;spatial.render();});
      return spatial;
    }
    if(shared.host!==host){
      try{
        for(const attribute of Array.from(host.attributes||[]) as Attr[])shared.host.setAttribute(attribute.name??attribute[0],attribute.value??attribute[1]);
        if(typeof host.replaceWith==='function')host.replaceWith(shared.host);
      }catch(error){if(typeof console!=='undefined')console.warn('[W03-ENTERPRISE] shared spatial re-host skipped',error)}
    }
    spatial=shared;
    wireSharedSpatial(shared);
    spatial.model.nodes=nodeOptions();
    spatial.model.edges=composition.domain.relations.project();
    spatial.setActiveMode('author');
    spatial.render();
    requestAnimationFrame?.(()=>{restoreVisibleCamera(spatial,savedPlacement);enterprisePlacementReady=true;spatial.render();});
    return spatial;
  };
  const draw=({preserveSpatial=false}={})=>{
    const s=composition.domain.snapshot(),editAvailability=composition.bus.availability('enterprise.edit'),handoffAvailability=composition.bus.availability('enterprise.handoff');
    const t=T(),ws=foundation()?.workspace,useShell=typeof ws?.region==='function';
    if(ws){legendVisible=ws.preferences.values().workbenchLegend;const run=()=>{ws.preferences.set('workbenchLegend',!ws.preferences.values().workbenchLegend,'surface:'+ws.preferences.context.surface);draw({preserveSpatial:true});return {ok:true,visible:legendVisible};};const command=ws.commands.commands.get('enterprise.legend');if(command)command.run=run;else ws.commands.register('enterprise.legend','WorkspaceFoundation',liveText('إظهار أو إخفاء دليل الرسم','Show or hide workbench legend'),run);}
    if(!useShell)scheduleShellProjection();
    const pendingFocus=captureFocus();
    regionState.reprojects=0;

    const tabs=[['topology',t.tabTopology],['twins',t.tabTwins],['revisions',t.tabRevisions],['baselines',t.tabBaselines],['state',t.tabState]];
    const tools=mode==='topology'
      ? `<div class="ent-tools">${commandButton('enterprise.edit',t.cmdEdit,composition)}<button class="btn ent-btn" type="button" data-zoom="out" aria-label="${esc(t.zoomOut)}" title="${esc(t.zoomOut)}">−</button><button class="btn ent-btn" type="button" data-zoom="in" aria-label="${esc(t.zoomIn)}" title="${esc(t.zoomIn)}">+</button><button class="btn ent-btn" type="button" data-zoom="fit" title="${esc(t.fit)}">${icon('focus')}${esc(t.fit)}</button></div>`
      : `<div class="ent-tools"><span class="ent-hint">${esc(mode==='twins'?s.twinBinding:mode==='revisions'?`${s.authoring} · ${s.publishedRevisions.length} ${t.tabRevisions}`:mode==='baselines'?`${s.baselines.length} ${t.tabBaselines}`:`v${s.relationVersion} · ${s.relations.length}`)}</span></div>`;

    const actions=`<div class="ent-actions">
      ${commandButton('enterprise.create',t.cmdCreate,composition)}
      ${commandButton('enterprise.addObject',liveText('إضافة كائن محلي','Add local object'),composition)}
      ${commandButton('enterprise.baseline',t.cmdBaseline,composition)}
      <span class="ent-sep" aria-hidden="true"></span>
      ${commandButton('enterprise.validate',t.cmdValidate,composition,{},'primary')}
      ${commandButton('enterprise.publish',t.cmdPublish,composition)}
    </div>`;
    const statusInline=`<p class="ent-status" tabindex="-1" role="status" aria-live="polite" data-enterprise-status data-tone="${esc(status?statusTone:'hint')}" title="${esc(status)}">${esc(status||t.hintStatus)}</p>`;
    const nav=`<nav class="enterprise-modebar" aria-label="${esc(t.tabsLabel)}">${tabs.map(([id,label])=>`<button class="ent-tab" type="button" data-mode="${id}" aria-pressed="${mode===id}">${esc(label)}</button>`).join('')}${tools}${actions}${statusInline}</nav>`;

    const localFallbacks={left:`<div class="ent-fallback ent-fallback-left" data-region="LEFT" aria-label="${esc(t.structurePane)}">${structureHtml(s)}</div>`,right:`<div class="ent-fallback ent-fallback-right" data-region="RIGHT" aria-label="${esc(t.contextPane)}">${rightContext(s)}</div>`};
    const body=`<main class="ent-body" data-region="CENTER">
        ${useShell?'':localFallbacks.left}
        ${centerPanel(s)}
        ${useShell?'':localFallbacks.right}
      </main>`;

    root.innerHTML=`<style data-enterprise-presentation-style>${STYLE}</style><section class="enterprise-studio" aria-label="${esc(t.eyebrow)}">${nav}${body}</section>`;

    if(ws)mountLocalNavigation(ws,root.querySelector('.enterprise-modebar'));
    projectRegions(s,useShell,ws);
    observePanes();
    syncPaneState();

    bindControls(root);
    bindControls(document.querySelector('#domainLeftRegion'));
    bindControls(document.querySelector('#domainContext'));

    root.querySelector('[data-command="enterprise.create"]')?.addEventListener('click',()=>openWorkingComposer(false));
    root.querySelector('[data-command="enterprise.addObject"]')?.addEventListener('click',()=>openWorkingComposer(true));
    root.querySelector('[data-command="enterprise.validate"]')?.addEventListener('click',()=>execute('enterprise.validate'));
    root.querySelector('[data-command="enterprise.publish"]')?.addEventListener('click',()=>execute('enterprise.publish'));
    root.querySelector('[data-command="enterprise.revise"]')?.addEventListener('click',()=>execute('enterprise.revise',{expectedVersion:composition.domain.version,reason:'explicit Enterprise successor revision'}));
    root.querySelector('[data-command="enterprise.handoff"]')?.addEventListener('click',()=>execute('enterprise.handoff'));
    mountSpatialPlacementHistory(root.querySelector('.ent-tools')||root,composition.domain,composition.domain.enterpriseId||'current',()=>draw(),()=>composition.domain.setSpatialPlacement(composition.domain.enterpriseId||'current',{positions:Object.fromEntries((composition.domain.relations.nodes||[]).map(n=>[n.id,{x:n.x,y:n.y}]))}));
    root.querySelectorAll('[data-zoom]').forEach(button=>button.onclick=()=>{if(!spatial)return;const kind=button.dataset.zoom;if(kind==='in')spatial.zoom(1.25);else if(kind==='out')spatial.zoom(.8);else spatial.fit?.()});
    root.querySelector('[data-command="enterprise.baseline"]')?.addEventListener('click',()=>openBaselineComposer(s));
    root.querySelector('[data-command="enterprise.twin"]')?.addEventListener('click',()=>{const current=composition.domain.snapshot();if(current.twinBinding==='BASELINE_STALE'){const target=composition.domain.baselines.find(item=>item.status==='AVAILABLE'&&item.id&&item.revision&&item.digest&&item.digest!==current.baseline.digest);if(!target){setStatus('Registered Baseline required','neutral');return}const overlays=current.objects.map(o=>({id:o.id,classification:o.classification}));execute('enterprise.twin',{action:'rebaseTwin',overlayRefs:overlays,conflictsResolved:false,targetBaseline:target})}else{composition.domain.setTwinBinding({baselineStatus:'STALE'});setStatus(T().stalePreview,'neutral');draw()}});
    root.querySelector('[data-command="enterprise.edit"]')?.addEventListener('click',()=>openRelationComposer());
    root.querySelector('[data-command="enterprise.inspect"]')?.addEventListener('click',()=>{const selected=composition.domain.snapshot().selection.id;composition.bus.execute('enterprise.inspect',{id:selected,kind:composition.domain.snapshot().selection.kind,route:'enterprise-header'});setStatus(selected?`${T().cmdInspect}: ${selected}`:T().noSelection,'success');draw()});

    if(mode==='topology'){
      const host=root.querySelector('[data-enterprise-spatial]');
      if(host){ensureSpatial(host);adoptTypedRightContext();}
    }
    const toolbarTools=root.querySelector('.ent-tools'),toolbarActions=root.querySelector('.ent-actions');if(toolbarTools&&toolbarActions)toolbarTools.append(toolbarActions);ws?.migrateWorkbenchControls('EnterpriseWorkbenchCommands',toolbarTools);
    if(!editAvailability.enabled&&s.authoring==='PUBLISHED')setStatus(T().immutableNotice,'neutral');
    else if(!handoffAvailability.enabled&&handoffAvailability.code==='BASELINE_STALE')setStatus(T().staleNotice,'neutral');
    if(pendingFocus)restoreFocus(pendingFocus);
    foundation()?.spatialTools?.refreshNavigation?.();
  };

  /* ---------------------------------------------------------- pane projection */
  // The RIGHT carrier may legitimately contain the shared typed inspector.
  // Only the live topology selection may adopt it, never a detached view.
  const adoptTypedRightContext=()=>{const f=foundation(),v=f?.spatialTools?.view?.();return mode==='topology'&&v?.host?.isConnected?projectSpatialTypedInspector(document.getElementById('domainContext'),f):false;};
  const typedRightContextValid=()=>{const f=foundation(),v=f?.spatialTools?.view?.(),carrier=document.getElementById('domainContext'),refs=v?.model.selectionKernel.selectedRefs()||[];return mode==='topology'&&v?.host?.isConnected&&(refs.length>1||refs.some(ref=>ref.kind!=='node'))&&f.wave3Assembly?.contextContainer===carrier&&carrier?.dataset.spatialTypedInspector==='true'&&!!carrier.querySelector('[data-context-provider="spatial-context"]');};
  const projectRegions=(s,useShell=regionState.shell,foundationWorkspace=foundation()?.workspace)=>{
    const ws=foundationWorkspace||foundation()?.workspace;
    if(typeof ws?.region!=='function')return;
    const t=T();
    try{
      ws.region('LEFT',{html:structureHtml(s,true),label:t.structurePane});structureViewport.mount(document.querySelector<HTMLElement>('#domainLeftRegion'),{rowHeight:40*(Number(foundation()?.preferences.values().scale)||1),onRender:host=>bindControls(host)});
      ws.region('RIGHT',{html:rightContext(s),label:t.contextPane});adoptTypedRightContext();
      ws.region('BOTTOM',{html:`<div class="ent-deep-host" data-ent-region="BOTTOM">${deepHtml(s)}</div>`,label:t.deepLabel,summary:t.deepSummary,open:false});
      regionState.shell=true;
      suppressPaneSiblings();
    }catch(error){if(typeof console!=='undefined')console.warn('[W03-ENTERPRISE] region projection failed',error)}
  };

  const refreshRegions=()=>{if(!regionState.shell)return;const s=composition.domain.snapshot(),ws=foundation()?.workspace;if(typeof ws?.region!=='function')return;try{
    ws.region('RIGHT',{html:rightContext(s),label:T().contextPane});
    adoptTypedRightContext();
    ws.region('LEFT',{html:structureHtml(s,true),label:T().structurePane});structureViewport.mount(document.querySelector<HTMLElement>('#domainLeftRegion'),{rowHeight:40*(Number(foundation()?.preferences.values().scale)||1),onRender:host=>bindControls(host)});
    bindControls(document.querySelector('#domainLeftRegion'));
    bindControls(document.querySelector('#domainContext'));
    suppressPaneSiblings();
  }catch(error){if(typeof console!=='undefined')console.warn('[W03-ENTERPRISE] region refresh failed',error)}};

  const suppressPaneSiblings=()=>{
    if(!regionState.shell||typeof document==='undefined')return;
    document.querySelectorAll<HTMLElement>('#leftPane .pbody > :not(#domainLeftRegion),#rightPane .pbody > :not(#domainContext)').forEach(node=>{
      if(node.hidden&&node.getAttribute('aria-hidden')==='true')return;
      node.hidden=true;node.inert=true;node.setAttribute('aria-hidden','true');node.dataset.donorSemantic='suppressed';
    });
  };

  /* The shell publishes CEPFoundation after the surface mounts, so the first draw can happen
     before workspace.region() exists. Retry a bounded number of times, then keep the in-stage
     fallback composition (never block mount, never loop). */
  const scheduleShellProjection=()=>{
    if(regionState.shellPending)return;
    regionState.shellPending=true;
    let attempts=0;
    const tick=()=>{
      attempts++;
      const ready=typeof foundation()?.workspace?.region==='function';
      if(ready){regionState.shellPending=false;draw();return}
      if(attempts<20)setTimeout(tick,50);else regionState.shellPending=false;
    };
    setTimeout(tick,0);
  };

  const syncPaneState=()=>{
    const studio=root.querySelector('.enterprise-studio');if(!studio)return;
    const left=regionState.shell?(document.querySelector<HTMLElement>('#leftPane')?.dataset.state||'open'):'collapsed';
    const right=regionState.shell?(document.querySelector<HTMLElement>('#rightPane')?.dataset.state||'open'):'collapsed';
    if(studio.dataset.left!==left)studio.dataset.left=left;
    if(studio.dataset.right!==right)studio.dataset.right=right;
  };

  const observePanes=()=>{
    if(typeof MutationObserver==='undefined')return;
    if(regionState.observers.length)return;
    ['#leftPane .pbody','#rightPane .pbody'].forEach(selector=>{
      const host=document.querySelector(selector);if(!host)return;
      const observer=new MutationObserver(()=>onPaneMutation());
      observer.observe(host,{subtree:true,attributes:true,attributeFilter:['hidden','aria-hidden','inert','style','class']});
      regionState.observers.push(observer);
    });
    ['#leftPane','#rightPane'].forEach(selector=>{
      const pane=document.querySelector(selector);if(!pane)return;
      const observer=new MutationObserver(()=>syncPaneState());
      observer.observe(pane,{attributes:true,attributeFilter:['data-state']});
      regionState.observers.push(observer);
    });
  };

  let projecting=false;
  const onPaneMutation=()=>{
    if(projecting)return;
    suppressPaneSiblings();
    syncPaneState();
    if(!regionState.shell)return;
    const leftOk=document.querySelector('#domainLeftRegion .ent-structure'),rightOk=document.querySelector('#domainContext .ent-context')||typedRightContextValid();
    if(leftOk&&rightOk)return;
    if(regionState.reprojects>6)return;   /* bounded self-heal: never loop */
    regionState.reprojects++;
    projecting=true;
    try{projectRegions(composition.domain.snapshot())}finally{projecting=false}
  };

  /* ---------------------------------------------------------- controls (stage + shell panes) */
  const bindControls=scope=>{
    if(!scope)return;
    scope.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>{mode=button.dataset.mode;draw()}));
    scope.querySelectorAll('[data-mode-target]').forEach(button=>button.addEventListener('click',()=>{mode=button.dataset.modeTarget;draw()}));
    scope.querySelectorAll('[data-object]').forEach(button=>button.onclick=event=>inspectFromStructure(button.dataset.object,'enterprise-structure',event));
    scope.querySelectorAll('[data-facet]').forEach(button=>button.addEventListener('click',()=>{
      const facet=button.dataset.facet;if(expandedFacets.has(facet))expandedFacets.delete(facet);else expandedFacets.add(facet);draw();
    }));
    scope.querySelectorAll('[data-legend-toggle]').forEach(button=>button.addEventListener('click',()=>foundation()?.workspace.commands.execute('enterprise.legend',{route:'legend-control'})));
  };

  const openWorkingComposer=object=>{
    const ws=foundation()?.workspace;if(!ws?.dialog){setStatus(liveText('نافذة الأوامر المشتركة غير متاحة.','The shared action window is unavailable.'),'error');return;}
    const current=composition.domain.snapshot(),expectedVersion=composition.domain.version;
    const typeLabels={'Application':'تطبيق','Database':'قاعدة بيانات','Security Control':'ضابط أمني','Identity Service':'خدمة هوية','Monitoring Service':'خدمة مراقبة','Workstation':'محطة عمل','Service':'خدمة','Network Device':'جهاز شبكة','Firewall':'جدار حماية','Switch':'مبدّل شبكة','Router':'موجّه'};
    const types=ENTERPRISE_OBJECT_TYPES.map(type=>[type,typeLabels[type]]);
    const html=object?`<p>${liveText('هذا كائن في مسودة محلية؛ لا يمثل جرد مؤسسة معتمدًا.','This object belongs to a local draft; it does not assert an admitted Enterprise inventory.')}</p><label>${liveText('هوية الكائن','Object ID')}<input data-enterprise-object-id required></label><label>${liveText('اسم الكائن','Object name')}<input data-enterprise-object-name required></label><label>${liveText('نوع الكائن','Object type')}<select data-enterprise-object-type>${types.map(([en,ar])=>`<option value="${esc(en)}">${liveText(ar,en)}</option>`).join('')}<option value="__custom__">${liveText('نوع مخصص','Custom type')}</option></select></label><label>${liveText('اسم النوع المخصص','Custom type name')}<input data-enterprise-custom-type maxlength="80" disabled></label><label>${liveText('الأيقونة','Icon')}<select data-enterprise-object-icon><option value="">${liveText('تلقائي حسب النوع','Automatic by type')}</option>${SPATIAL_NODE_ICONS.map(icon=>`<option value="${icon.id}">${icon.id}</option>`).join('')}</select></label>`:`<label>${liveText('هوية نموذج المؤسسة المحلي','Local Enterprise model ID')}<input data-enterprise-id value="${esc(current.enterpriseId||'')}" required></label><label>${liveText('هوية المراجعة','Revision ID')}<input data-enterprise-revision value="${esc(current.revisionId||'local-r1')}" required></label><label>${liveText('هوية التوأم الاختيارية','Optional Twin ID')}<input data-enterprise-twin value="${esc(current.twinId||'')}"></label>`;
    ws.picker(object?liveText('إضافة كائن محلي','Add local object'):liveText('إنشاء مراجعة محلية','Create local revision'),`${html}<p data-enterprise-working-error role="status"></p><button class="btn" data-enterprise-working-apply>${object&&!current.enterpriseId?liveText('إنشاء نموذج محلي وإضافة الكائن','Create local model and add object'):liveText('تطبيق','Apply')}</button>`,{onMount:host=>{const choice=host.querySelector('[data-enterprise-object-type]'),custom=host.querySelector('[data-enterprise-custom-type]');if(choice)choice.onchange=()=>custom.disabled=choice.value!=='__custom__';host.querySelector('[data-enterprise-working-apply]').onclick=()=>{
      const payload=object?{id:host.querySelector('[data-enterprise-object-id]').value,label:host.querySelector('[data-enterprise-object-name]').value,type:choice.value==='__custom__'?custom.value:choice.value,iconKey:host.querySelector('[data-enterprise-object-icon]').value,expectedVersion,initializeDraft:!current.enterpriseId}:{enterpriseId:host.querySelector('[data-enterprise-id]').value,revisionId:host.querySelector('[data-enterprise-revision]').value,twinId:host.querySelector('[data-enterprise-twin]').value||null};
      const result=execute(object?'enterprise.addObject':'enterprise.create',payload);if(result?.ok===false){host.querySelector('[data-enterprise-working-error]').textContent=result.reason||result.code||liveText('تعذر حفظ التغيير.','The change could not be saved.');return;}ws.closeMenu();ws.refreshToolbar?.();
    }}});
  };

  const openBaselineComposer=s=>{
    const returnMode=mode;
    mode='baselines';draw();
    const host=root.querySelector('.ent-body');if(!host)return;
    const t=T(),form=document.createElement('form');
    form.className='ent-card ent-edit-form';form.dataset.baselineComposer='';
    form.innerHTML=`<h3>${esc(t.cmdBaseline)}</h3><label>${esc(t.lblId)}<input name="id" required placeholder="APPSEC-R3-BASELINE-02"></label><label>${esc(t.lblRevision)}<input name="revision" required placeholder="3"></label><label class="full">${esc(t.digestLabel)}<input name="digest" required placeholder="sha256:9f2c1a7d…"></label><div class="ent-form-actions"><button class="btn ent-btn" type="submit" data-variant="primary">${esc(t.cmdBaseline)}</button><button class="btn ent-btn" type="button" data-cancel-baseline>${esc(t.cancel)}</button></div>`;
    host.prepend(form);
    form.addEventListener('submit',event=>{event.preventDefault();const data=new FormData(form),result=composition.bus.execute('enterprise.baseline',{baseline:{status:'AVAILABLE',id:String(data.get('id')||''),revision:String(data.get('revision')||''),digest:String(data.get('digest')||'')}});if(result?.ok===false)setStatus(`${result.code}: ${result.reason||''}`,'error');else{mode=returnMode;setStatus(T().baselinePinned,'success');draw()}});
    form.querySelector('[data-cancel-baseline]')?.addEventListener('click',()=>{mode=returnMode;draw();setStatus('','neutral')});
    form.querySelector('input')?.focus();
  };

  const openRelationComposer=()=>{
    if(mode!=='topology'){mode='topology';draw();}
    const host=root.querySelector('.ent-body');if(!host)return;
    const t=T(),nodes=nodeOptions(),form=document.createElement('form');
    form.className='ent-card ent-edit-form';form.dataset.relationComposer='';
    form.innerHTML=`<h3>${esc(t.cmdEdit)}</h3><label>${esc(t.lblSource)}<select name="source">${nodes.map(n=>`<option value="${esc(n.id)}">${esc(n.name||n.label||n.id)}</option>`).join('')}</select></label><label>${esc(t.lblTarget)}<select name="target">${nodes.map((n,i)=>`<option value="${esc(n.id)}" ${i===1?'selected':''}>${esc(n.name||n.label||n.id)}</option>`).join('')}</select></label><label class="full">${esc(t.secRelations)}<select name="type">${composition.domain.relations.types.map(type=>`<option value="${esc(type)}">${esc(type)}</option>`).join('')}</select></label><div class="ent-form-actions"><button class="btn ent-btn" type="submit" data-variant="primary">${esc(t.applyRelation)}</button><button class="btn ent-btn" type="button" data-cancel-relation>${esc(t.cancel)}</button></div>`;
    const ws=foundation()?.workspace;
    if(ws?.picker){
      const expectedVersion=composition.domain.relations.version,domainId=composition.domain.enterpriseId;
      form.querySelector('h3')?.remove();
      ws.picker(t.cmdEdit,form.outerHTML,{invoker:document.activeElement,onMount:menu=>{
        const live=menu.querySelector('[data-relation-composer]');
        if(!live)return;
        const output=document.createElement('output');output.setAttribute('role','alert');live.append(output);
        live.querySelector('[data-cancel-relation]')?.addEventListener('click',()=>ws.closeMenu());
        let pending=false;
        live.addEventListener('submit',async event=>{
          event.preventDefault();if(pending)return;
          if(composition.domain.enterpriseId!==domainId||composition.domain.relations.version!==expectedVersion){output.textContent=liveText('تغيرت العلاقات، أعد فتح الأداة','Relationships changed; reopen the tool');return;}
          pending=true;
          const submit=live.querySelector('button[type=submit]');if(submit instanceof HTMLButtonElement)submit.disabled=true;
          try{
            const result=await composition.bus.execute('enterprise.edit',{...relationPayloadFromForm(live),expectedVersion,route:'enterprise-relation-composer'});
            if(result?.ok===false){output.textContent=result.code+': '+(result.reason||'');return;}
            ws.closeMenu();setStatus(T().relationCommitted,'success');draw();
          }catch(error){output.textContent=String(error?.message||error);}
          finally{pending=false;if(submit instanceof HTMLButtonElement)submit.disabled=false;}
        });
      }});
      return;
    }
    host.prepend(form);
    form.addEventListener('submit',event=>{event.preventDefault();const result=composition.bus.execute('enterprise.edit',{...relationPayloadFromForm(form),route:'enterprise-relation-composer'});if(result?.ok===false)setStatus(`${result.code}: ${result.reason}`,'error');else{setStatus(T().relationCommitted,'success');spatial=null;draw()}});
    form.querySelector('[data-cancel-relation]')?.addEventListener('click',()=>{form.remove();setStatus('','neutral')});
    form.querySelector('select')?.focus();
  };

  draw();
  return Object.freeze({
    owner:'EnterpriseSurfacePresentation',
    binding:createEnterprisePresentationBinding(composition),
    refresh:()=>draw(),
    openBaselineComposer:()=>openBaselineComposer(composition.domain.snapshot()),
    refreshLocale:()=>{status='';statusTone='neutral';draw();},
    focus:()=>{const focused=root.querySelector('[data-region="CENTER"] .spatial-canvas, [data-region="CENTER"] button');if(focused instanceof HTMLElement)focused.focus()},
    spatial:()=>spatial,
    navigationView:()=>mode==='topology'?spatial:null,
    setMode:value=>{mode=value;draw();return mode;},
    destroy:()=>{
      regionState.observers.forEach(observer=>{try{observer.disconnect()}catch{}});regionState.observers=[];
      if(regionState.shell){const ws=foundation()?.workspace;['LEFT','RIGHT','BOTTOM'].forEach(key=>{const host=document.querySelector<HTMLElement>(key==='LEFT'?'#domainLeftRegion':key==='RIGHT'?'#domainContext':'#domainBottomRegion');if(host&&host.dataset?.regionBindingOwner)host.replaceChildren()})}
      regionState.shell=false;
      root.replaceChildren();spatial=null;
    }
  });
}
