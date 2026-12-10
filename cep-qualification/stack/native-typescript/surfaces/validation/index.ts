import {ReviewAuditFamilyHost} from '../../foundation/review/family-host.js';
import {createValidationConsumerAdapter,VALIDATION_RULESET_IDENTITY,VALIDATION_VALIDATOR_IDENTITY} from '../../adapters/validation.js';

const LC=(ar,en)=>globalThis.document?.documentElement?.lang==='en'?en:ar;
const escape=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const B=value=>`<bdi dir="ltr">${escape(value)}</bdi>`;
const sample=JSON.stringify({artifactRef:'artifact-local-001',artifactDigest:'a'.repeat(64),ruleset:VALIDATION_RULESET_IDENTITY,validator:VALIDATION_VALIDATOR_IDENTITY,payload:{note:'تحقّق TCP/IP من العربية'}},null,2);

const STATUS_AR={'TECHNICALLY_VALID':'سليم تقنيًا','TECHNICALLY_INVALID':'غير سليم تقنيًا','UNAVAILABLE':'المتحقّق غير متاح','RUNNING':'قيد التشغيل','QUEUED':'في الانتظار','ERROR':'خطأ'};
// A successful bounded JSON ruleset is NOT an attested artifact-byte verification.
// Keep TECHNICALLY_VALID for the historic technical contract, but do not paint an
// untrusted caller declaration green as though an artifact provider verified it.
const statusTone=status=>status==='TECHNICALLY_VALID'?'warn':status==='UNAVAILABLE'?'warn':status==='RUNNING'?'info':'bad';
// Source attestation is a separate owner from bounded JSON technical validation.
// In particular, a failed SHA comparison must be named as a mismatch rather
// than indistinguishably as a merely absent byte-provider verification.
const artifactProofState=run=>{
  if((run?.technicalFindings||[]).some(f=>f.code==='ARTIFACT_BYTES_DIGEST_MISMATCH'))return 'CALLER_BYTES_DIGEST_MISMATCH__NOT_PROVIDER_ATTESTED';
  if(run?.sourceBinding==='CALLER_BYTES_SHA256_MATCH__NOT_PROVIDER_ATTESTED')return 'CALLER_BYTES_MATCH__NOT_PROVIDER_ATTESTED';
  return 'NOT_VERIFIED';
};
const artifactProofLabel=run=>{
  const proof=artifactProofState(run);
  if(proof==='CALLER_BYTES_DIGEST_MISMATCH__NOT_PROVIDER_ATTESTED')
    return LC('فشل تطابق SHA-256 لبايتات المُنتَج المقدَّمة؛ لا توجد شهادة مصدر موثوق.','SHA-256 MISMATCH for caller-supplied artifact bytes; no trusted source attestation.');
  if(proof==='CALLER_BYTES_MATCH__NOT_PROVIDER_ATTESTED')
    return LC('تطابق SHA-256 لبايتات مقدَّمة من المُدخل، دون شهادة مصدر موثوق.','Caller-supplied bytes match SHA-256, but a trusted source provider has NOT attested them.');
  return LC('بايتات المُنتَج غير متحقق منها؛ البصمة تصريح من المُدخل فقط.','Artifact bytes NOT VERIFIED: the digest is caller-declared only.');
};
/* The declared rule set the bounded validator actually evaluates (adapters/validation.ts).
   It is the source material for the session's rule-outcome table: every rule that ran and was not
   violated is a PASS; violations are the run's TechnicalFindings. Nothing else is inferred. */
const RULES=[
  {ruleId:'JSON_PARSE',code:'INVALID_JSON',label:'المُدخل نص JSON صالح',en:'Input parses as JSON'},
  {ruleId:'ARTIFACT_REF_REQUIRED',code:'ARTIFACT_REF_MISSING',label:'المرجع الدقيق للمُنتَج مُصرَّح',en:'Exact artifactRef declared'},
  {ruleId:'ARTIFACT_DIGEST_REQUIRED',code:'ARTIFACT_DIGEST_MISSING',label:'بصمة SHA-256 للمُنتَج صحيحة',en:'Artifact SHA-256 present'},
  {ruleId:'RULESET_IDENTITY_REQUIRED',code:'RULESET_IDENTITY_MISSING',label:'هوية مجموعة القواعد كاملة',en:'Exact ruleset identity present'},
  {ruleId:'VALIDATOR_IDENTITY_REQUIRED',code:'VALIDATOR_IDENTITY_MISSING',label:'هوية المُتحقّق كاملة',en:'Exact validator identity present'},
  {ruleId:'VALIDATOR_UNAVAILABLE',code:'VALIDATOR_UNAVAILABLE',label:'المُتحقّق المُصرَّح متاح محليًا',en:'Declared validator available locally'},
  {ruleId:'RULESET_UNAVAILABLE',code:'RULESET_UNAVAILABLE',label:'مجموعة القواعد المُصرَّحة متاحة',en:'Declared ruleset available locally'},
  {ruleId:'PAYLOAD_OBJECT_REQUIRED',code:'PAYLOAD_INVALID',label:'الحمولة كائن JSON',en:'payload is a JSON object'},
  {ruleId:'ROOT_OBJECT_REQUIRED',code:'ROOT_NOT_OBJECT',label:'الجذر كائن وليس مصفوفة',en:'root is an object, not an array'},
  {ruleId:'ARTIFACT_BYTES_DIGEST_MATCH',code:'ARTIFACT_BYTES_DIGEST_MISMATCH',label:'تطابق البصمة مع بايتات المصدر المرفقة',en:'Caller-supplied artifact bytes match digest'},
  {ruleId:'VALIDATOR_EXCEPTION',code:'VALIDATOR_ERROR',label:'المُتحقّق يكتمل دون استثناء',en:'Validator completes without exception'}
];
/* Project ONLY what this run really evaluated: an unchecked rule is never reported as PASS. */
const outcomesOf=run=>{const found=run?.technicalFindings||[];const evaluated=Array.isArray(run?.evaluatedRules)?run.evaluatedRules:[];return RULES.map(rule=>{const hit=found.find(f=>f.code===rule.code||f.ruleId===rule.ruleId)||null;const status=hit?'FAIL':evaluated.includes(rule.ruleId)?'PASS':'NOT_EVALUATED';return {...rule,status,finding:hit}})};
const durationOf=run=>{const a=Date.parse(run?.requestedAt||''),b=Date.parse(run?.completedAt||'');if(!Number.isFinite(a)||!Number.isFinite(b)||b<a)return '—';const ms=b-a,m=Math.floor(ms/1000);return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`};

type ValidationCommandRegistry={
  register:(id:string,owner:string,label:string,run:(payload:any)=>unknown,available:(payload:any)=>unknown)=>unknown;
  execute:(id:string,payload?:unknown)=>unknown;
};
type ValidationMountOptions={
  stage?:HTMLElement;
  registry?:ValidationCommandRegistry;
  workspace?:{region?:(name:string,content:unknown)=>HTMLElement|null;refreshToolbar?:()=>unknown;toolbar?:(ids:string[])=>unknown};
  adapter?:ReturnType<typeof createValidationConsumerAdapter>;
  onDeepRender?:(()=>void)|null;
};
export function mountValidationSurface({stage,registry,workspace,adapter=createValidationConsumerAdapter(),onDeepRender=null}:ValidationMountOptions={}){
  if(!stage||!registry)throw Error('VALIDATION_PRODUCT_COMPOSITION_REQUIRED');
  let host=null;
  /* Feedback must survive render(): a projection pass must never swallow an action's result (V-2). */
  let feedback=null;
  let selectedFinding=null;
  let selectedRequest=null;
  /* Stale projection must survive render(): a stale result stays marked until the input changes. */
  let staleNotice=null;

  const shell=document.createElement('section');shell.className='validation-product';
  shell.innerHTML=`<style>
  .validation-product{display:grid;gap:14px;min-width:0}
  .v-head{display:grid;gap:4px;margin-block-start:26px}.v-head h1{margin:0;font-size:clamp(20px,2vw,27px);display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.v-head h1 small{font-size:13px;font-weight:600;color:var(--text3)}
  .v-lead{margin:0;color:var(--text2);max-width:78ch;line-height:1.6}
  .v-sec{border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--panel) 94%,transparent);padding:12px;min-width:0}
  .v-sec>h2{margin:0 0 3px;font-size:15px}.v-sub{display:block;font:600 10px var(--mono);text-transform:uppercase;letter-spacing:.07em;color:var(--text3);margin-bottom:10px}
  .v-session{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px}.v-session h3{margin:0;font-size:17px}
  .v-pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:4px 11px;font:700 11px var(--mono);border:1px solid currentColor}
  .v-meta{display:flex;gap:16px;flex-wrap:wrap;font-size:11.5px;color:var(--text3);margin-bottom:10px}
  .v-meta b{display:block;color:var(--text2);font-weight:650;font-size:12px}
  .v-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px;margin-bottom:12px}
  .v-tile{border:1px solid var(--line);border-radius:11px;background:#0d1622;padding:11px;display:grid;gap:2px;min-width:0}
  .v-tile b{font-size:11.5px;color:var(--text3);font-weight:600}.v-tile strong{font-size:24px;line-height:1.15}.v-tile small{font:600 10px var(--mono);color:var(--text3)}
  .v-table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;max-width:100%}
  table.v-table{width:100%;border-collapse:collapse;table-layout:fixed;min-width:560px}
  .v-table th,.v-table td{padding:8px 7px;border-bottom:1px solid var(--line);text-align:start;vertical-align:top;overflow-wrap:normal;font-size:11.5px} .v-table bdi{display:block;max-width:100%;white-space:nowrap;overflow-x:auto;direction:ltr}
  .v-table th{font-size:10.5px;color:var(--text3);background:color-mix(in srgb,var(--panel) 96%,transparent)}
  .v-table th em{white-space:nowrap}
  .v-table td small{display:block;margin-top:2px;font-size:10.5px;color:var(--text3)}
  .v-table th strong{display:block;color:var(--text2);font-size:11.5px}
  .v-table th em{font-style:normal;font:600 9px var(--mono);opacity:.75}
  .v-table tbody tr[data-sev="ERROR"]{background:rgba(255,90,90,.07)}
  .v-table tbody tr[data-sev="ERROR"] td:first-child{box-shadow:inset 3px 0 0 #ff6b6b}
  .v-table tbody tr[data-selected="true"]{outline:2px solid var(--accent);outline-offset:-2px}
  .v-table tbody tr{cursor:pointer}
  .v-feedback{border:1px dashed var(--line);border-radius:10px;padding:10px 12px;display:grid;gap:4px;background:#0b131e}
  .v-feedback[data-ok="true"]{border-color:#2f7d52}.v-feedback[data-ok="false"]{border-color:#8c4650}
  .v-feedback strong{font-size:12.5px}.v-feedback p{margin:0;font-size:12px;color:var(--text2);line-height:1.55}
  .v-feedback bdi{font-family:var(--mono)}
  .v-runner summary{cursor:pointer;font-size:12.5px;color:var(--text2)}
  .v-runner textarea{width:100%;min-height:150px;box-sizing:border-box;margin-top:9px;resize:vertical;border:1px solid var(--line);border-radius:10px;background:#07101b;color:inherit;padding:11px;font:12.5px/1.5 ui-monospace,monospace}
  .v-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:9px}
  .v-actions .btn{padding:8px 12px;font-size:12.5px}
  [data-tone="ok"]{color:#37d67a}[data-tone="warn"]{color:#f0b429}[data-tone="bad"]{color:#ff6b6b}[data-tone="muted"]{color:#9fb0c6}[data-tone="info"]{color:#4aa3ff}
  @media(max-width:760px){.v-sec{padding:10px}}
  </style>
  <header class="v-head"><div class="m0-eyebrow"><bdi dir="ltr"></bdi></div><h1>${LC("جلسة التحقق ","Validation session ")}<small>Technical Validation</small></h1><p class="v-lead">${LC("تحقّق مقيّد على هويات التجزئة ومجموعة القواعد والتحقّق الدقيقة. TechnicalFinding يبقى في W05 ولا يصبح W04 Review Finding أبدًا.","Bounded validation uses exact artifact digests, ruleset and validator identities. A TechnicalFinding remains in W05 and does not become a W04 Review Finding.")}</p></header>
  <section class="v-sec" data-v-feedback-host></section>
  <section class="v-sec" data-v-session></section>
  <details class="v-sec v-runner" data-v-runner><summary>${LC("مدخل التحقق — Validation input","Validation input")}</summary><p class="v-sub" data-validation-sample-truth><bdi dir="ltr">SAMPLE_INPUT__LOCAL_TEST_ONLY</bdi> · ${LC("بيانات اختبار محلية قابلة للاستبدال؛ ليست جلسة إنتاجية ولا دليل قبول.","Replaceable local test data; not a production session and not acceptance evidence.")}</p><textarea id="validationInput" dir="auto" aria-label="Validation JSON input"></textarea><div class="v-actions"><button type="button" class="btn" data-validation-run>${LC("تحقّق","Validate")}</button><button type="button" class="btn" data-validation-inspect>${LC("افحص النتيجة","Inspect result")}</button><button type="button" class="btn" data-validation-findings>${LC("النتائج التقنية","Technical findings")}</button></div></details>
  <div class="validation-family-host" data-validation-family-host hidden></div>`;
  stage.replaceChildren(shell);

  const familyRoot=shell.querySelector<HTMLElement>('[data-validation-family-host]');
  const stateNode=shell.querySelector('[data-v-feedback-host]');
  const input=shell.querySelector<HTMLTextAreaElement>('#validationInput');
  input.value=sample;
  const runButton=shell.querySelector<HTMLButtonElement>('[data-validation-run]'),inspectButton=shell.querySelector<HTMLButtonElement>('[data-validation-inspect]'),findingsButton=shell.querySelector<HTMLButtonElement>('[data-validation-findings]');

  const runs=()=>adapter.state.runs||[];
  const currentRun=()=>adapter.state.last||runs().at(-1)||null;
  const runOf=id=>id?runs().find(r=>r.requestId===id||r.resultId===id)||null:currentRun();
  const findingsOf=run=>run?run.technicalFindings||[]:[];
  const selRun=()=>runOf(selectedRequest);
  const selFinding=()=>{const list=findingsOf(selRun());return selectedFinding?list.find(f=>f.id===selectedFinding)||null:list[0]||null;};

  const readCurrentIdentity=()=>{try{const parsed=JSON.parse(String(input.value??''));return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:null}catch{return null}};
  const staleNoticeHtml=()=>{
    if(!staleNotice||staleNotice.requestId!==selRun()?.requestId)return '';
    if(staleNotice.comparison==='MISMATCH'||staleNotice.comparison==='INPUT_CHANGED')return `<p class="v-lead" style="margin:6px 0 0;font-size:12px;border:1px solid #8c6a2f;border-radius:9px;padding:7px 9px;background:rgba(240,180,41,.07)"><bdi dir="ltr">STALE_FOR_CURRENT_ARTIFACT</bdi>${LC(" · هذه النتيجة تخص بصمة مُنتَج سابقة ولا تُعتبر سارية للمُدخل المحرَّر حاليًا."," · This result belongs to a previous artifact digest and is not current for the edited input.")}</p>`;
    if(staleNotice.comparison==='UNRESOLVED_RUN_IDENTITY')return `<p class="v-lead" style="margin:6px 0 0;font-size:12px;border:1px solid var(--line);border-radius:9px;padding:7px 9px;background:#0b131e"><bdi dir="ltr">UNRESOLVED_RUN_IDENTITY</bdi>${LC(" · لا يمكن مقارنة هذه الجلسة بأي مُنتَج حالي: هوية الجلسة لم تُحلّ، فلا تُبلَّغ النتيجة بأنها قديمة ولا بأنها مطابقة."," · The session identity is unresolved; neither stale nor matching identity is inferred.")}</p>`;
    if(staleNotice.comparison==='HISTORICAL_INPUT_UNVERIFIED')return `<p role="status" class="v-lead"><bdi dir="ltr">HISTORICAL_INPUT_UNVERIFIED</bdi> · ${LC('لا تُقبل المطابقة دون لقطة الإدخال الأصلية.','Cannot establish current applicability without the original input snapshot.')}</p>`;
    return '';
  };
  const renderSession=()=>{
    const run=selRun(),node=shell.querySelector('[data-v-session]');
    const valid=runs().filter(r=>r.status==='TECHNICALLY_VALID').length;
    const invalid=runs().filter(r=>r.status==='TECHNICALLY_INVALID').length;
    const unavailable=runs().filter(r=>r.status==='UNAVAILABLE').length;
    const outcomes=outcomesOf(run);
    const passed=outcomes.filter(o=>o.status==='PASS').length;
    const failed=outcomes.filter(o=>o.status==='FAIL').length;
    const notEvaluated=outcomes.filter(o=>o.status==='NOT_EVALUATED').length;
    const warnings=outcomes.filter(o=>o.finding?.severity==='WARNING').length;
    const cell=o=>o.status==='FAIL'?`<span data-tone="bad">✕ FAIL</span>`:o.status==='NOT_EVALUATED'?`<span data-tone="muted">— NOT EVALUATED</span>`:`<span data-tone="ok">✓ PASS</span>`;
    const detail=o=>o.finding?`${B(o.finding.locator||'—')}<small dir="auto">${escape(o.finding.message)}</small>`:o.status==='NOT_EVALUATED'?`<small>${LC("لم تُقيَّم هذه القاعدة في هذه الجلسة · not evaluated in this run.","This rule was not evaluated in this run.")}</small>`:`<small>${LC("مخالفة غير مسجّلة في هذه الجلسة.","No violation was recorded in this session.")}</small>`;
    node.innerHTML=`<h2>${LC("جلسة التحقق","Validation session")}</h2><span class="v-sub">Validation session</span>
      ${run?`<div class="v-session"><h3>${B(run.requestId)}</h3><span class="v-pill" data-tone="${statusTone(run.status)}" data-validation-status="${escape(run.status)}">${escape(LC(STATUS_AR[run.status]||run.status,run.status))} · ${B(run.status)}</span></div>
      ${run?`<p class="v-lead" data-validation-artifact-state="${artifactProofState(run)}" data-tone="warn">${escape(artifactProofLabel(run))}</p>`:''}
      ${staleNoticeHtml()}
      <div class="v-meta"><span>${LC("تاريخ البدء ","Started at ")}<bdi dir="ltr">${escape(String(run.requestedAt||'—'))}</bdi></span><span>${LC("تاريخ الانتهاء ","Completed at ")}<bdi dir="ltr">${escape(String(run.completedAt||'—'))}</bdi></span><span>${LC("المدة ","Duration ")}<bdi dir="ltr">${escape(durationOf(run))}</bdi></span><span>${LC("النتيجة ","Outcome ")}<bdi dir="ltr">${escape(run.resultId||'—')}</bdi></span></div>
      <div class="v-tiles">
        <div class="v-tile"><b>${LC("إجمالي الفحوص","Total checks")}</b><strong>${outcomes.length}</strong><small>EVALUATED ${passed+failed} · NOT EVALUATED ${notEvaluated} · ${runs().length} RUNS</small></div>
        <div class="v-tile"><b>${LC("نجاح","Passed")}</b><strong data-tone="ok">${passed}</strong><small>PASS · VALID ${valid}</small></div>
        <div class="v-tile"><b>${LC("تحذير","Warning")}</b><strong data-tone="muted">${warnings}</strong><small>WARNING · ${warnings}</small></div>
        <div class="v-tile"><b>${LC("فشل","Failed")}</b><strong data-tone="${failed?'bad':'muted'}">${failed}</strong><small>FAIL · INVALID ${invalid} · UNAVAILABLE ${unavailable}</small></div>
      </div>
      <h3 style="margin:0 0 6px;font-size:12px">${LC("نتائج الفحص ","Check results ")}<span class="v-sub" style="display:inline;margin-inline-start:6px">Rule outcomes</span></h3>
      <div class="v-table-wrap"><table class="v-table"><thead><tr><th scope="col" style="width:9%"><strong>${LC("الحالة","State")}</strong><em>STATUS</em></th><th scope="col" style="width:19%"><strong>${LC("القاعدة","Rule")}</strong><em>RULE</em></th><th scope="col" style="width:17%"><strong>${LC("الرمز","Code")}</strong><em>CODE</em></th><th scope="col" style="width:29%"><strong>${LC("الفحص","Check")}</strong><em>CHECK</em></th><th scope="col" style="width:26%"><strong>${LC("النتيجة التفصيلية","Detailed outcome")}</strong><em>OUTCOME</em></th></tr></thead><tbody>${outcomes.map(o=>`<tr data-v-finding="${escape(o.finding?.id||o.code)}" data-sev="${o.status==='FAIL'?'ERROR':o.status==='NOT_EVALUATED'?'SKIPPED':'PASS'}" data-selected="${Boolean(o.finding)&&o.finding.id===selFinding()?.id}"><td>${cell(o)}</td><td>${B(o.ruleId)}</td><td>${B(o.code)}</td><td dir="auto">${escape(LC(o.label,o.en))}<small>${escape(o.en)}</small></td><td>${detail(o)}</td></tr>`).join('')}</tbody></table></div>
      <p class="v-lead" style="margin-top:9px;font-size:12px"><bdi dir="ltr">TechnicalFinding ≠ W04 Review Finding</bdi> · <bdi dir="ltr">formalReviewAuthority = false</bdi> · ${LC('هوية المصدر مُصرَّح بها وليست شهادة موفّر مستقل.','Source identity is declared, not independently provider-attested.')}</p>`
      :`<p class="state-token" data-state="empty"><strong>${LC("لا جلسة تحقق بعد","No validation session yet")}</strong> · No validation session has been run. Not-run is not technically valid.</p>`}`;
    shell.querySelectorAll<HTMLTableRowElement>('tr[data-v-finding]').forEach(row=>row.addEventListener('click',()=>{selectedFinding=row.dataset.vFinding;render()}));
  };
  const saveLedger=('saveLedger' in adapter && typeof adapter.saveLedger==='function') ? adapter.saveLedger.bind(adapter) : null;
  const renderFeedback=()=>{
    const node=stateNode;
    if(!feedback){node.innerHTML=`<span class="v-sub" style="margin:0 0 6px">${LC("آخر نتيجة إجراء · Last action result","Last action result")}</span><p class="v-lead" style="margin:0;font-size:12px">${LC("لم يُنفَّذ إجراء بعد. نتيجة الفحص أو استعراض TechnicalFindings ستُعرض هنا وتبقى بعد إعادة الرسم.","No action has run yet. Validation and TechnicalFinding outcomes remain here after rendering.")}</p>`;return}
    node.innerHTML=`<span class="v-sub" style="margin:0 0 6px">${LC("آخر نتيجة إجراء · Last action result","Last action result")}</span><div class="v-feedback" data-ok="${feedback.ok?'true':'false'}"><strong data-tone="${feedback.ok?'ok':'bad'}">${feedback.title}</strong>${feedback.lines.map(line=>`<p>${line}</p>`).join('')}</div>`;
  };

  const localizeShell=()=>{
    shell.querySelector('.v-head h1').innerHTML=LC('جلسة التحقق ','Validation session ')+'<small>Technical Validation</small>';
    shell.querySelector('.v-head .v-lead').textContent=LC('تحقّق مقيّد على هويات التجزئة ومجموعة القواعد والمتحقّق الدقيقة. تبقى النتيجة التقنية منفصلة عن قرار المراجعة الرسمي.','Bounded validation uses exact artifact digests, ruleset and validator identities. Technical findings remain separate from formal Review decisions.');
    shell.querySelector('[data-v-runner] > summary').textContent=LC('مدخل التحقق','Validation input');
    shell.querySelector('[data-validation-sample-truth]').innerHTML=B('SAMPLE_INPUT__LOCAL_TEST_ONLY')+' · '+LC('بيانات اختبار محلية قابلة للاستبدال؛ ليست جلسة إنتاجية ولا دليل قبول.','Replaceable local test data; not a production session or acceptance evidence.');
    runButton.textContent=LC('تحقّق','Validate');inspectButton.textContent=LC('افحص النتيجة','Inspect result');findingsButton.textContent=LC('النتائج التقنية','Technical findings');
  };
  const render=()=>{
    localizeShell();
    adapter.refresh();renderSession();renderFeedback();
    const run=selRun(),finding=selFinding();
    const left=document.createElement('section');left.className='v-nav';
    left.innerHTML=`<style>.v-nav{display:grid;gap:10px;min-width:0}.v-nav h3{margin:0;font-size:12px;color:var(--text3);text-transform:uppercase;letter-spacing:.05em}.v-nav ul{list-style:none;margin:0 0 8px;padding:0;display:grid;gap:5px}.v-nav button{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px;align-items:center;width:100%;text-align:start;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;padding:8px 9px;cursor:pointer;font-size:12.5px}.v-nav button:hover,.v-nav button[aria-pressed="true"]{border-color:var(--line);background:rgba(255,255,255,.05)}.v-nav .v-dot{width:10px;height:10px;border-radius:50%;background:currentColor}.v-nav .v-count{font:600 11px var(--mono);color:var(--text3)}.v-nav dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 8px;font-size:11px}.v-nav dt{color:var(--text3)}.v-nav dd{margin:0;overflow-wrap:anywhere;text-align:end}.v-nav bdi{display:block;max-width:100%;white-space:nowrap;overflow-x:auto;direction:ltr;font-family:var(--mono);font-size:10.5px}</style>
      <h3>${LC("جلسات التحقق","Validation sessions")}</h3>
      <ul>${runs().length?[...runs()].reverse().map(r=>`<li><button type="button" data-v-run="${escape(r.requestId)}" aria-pressed="${r.requestId===run?.requestId}"><span class="v-dot" data-tone="${statusTone(r.status)}"></span><span>${B(r.requestId)}<br><small style="color:var(--text3)">${escape(LC(STATUS_AR[r.status]||r.status,r.status))} · ${findingsOf(r).length} finding</small></span><span class="v-count">${escape(String(r.completedAt||'').slice(11,19)||'—')}</span></button></li>`).join(''):`<li><p class="state-token" data-state="empty"><strong>${LC("لا جلسات","No sessions")}</strong> · No session yet.</p></li>`}</ul>
      <h3>${LC("بنية التحقق","Validation structure")}</h3>
      <dl><dt>${LC("التحقّق","Validator")}</dt><dd>${B(VALIDATION_VALIDATOR_IDENTITY.id)}@${B(VALIDATION_VALIDATOR_IDENTITY.version)}</dd><dt>${LC("مجموعة القواعد","Ruleset")}</dt><dd>${B(VALIDATION_RULESET_IDENTITY.id)}@${B(VALIDATION_RULESET_IDENTITY.revision)}</dd><dt>${LC("الجلسات","Sessions")}</dt><dd>${runs().length}</dd><dt>${LC("التقييم","Evaluation")}</dt><dd>${LC("مقيّد محليًا","Locally bounded")}</dd></dl>`;
    const leftHost=workspace?.region?.('LEFT',{node:left,label:LC("جلسات التحقق","Validation sessions")})||null;
    leftHost?.querySelectorAll?.<HTMLButtonElement>('[data-v-run]').forEach(btn=>btn.addEventListener('click',()=>{selectedRequest=btn.dataset.vRun;selectedFinding=null;render()}));

    const right=document.createElement('aside');right.className='v-ctx';
    const artifact=run?.identity?.artifact,ruleset=run?.identity?.ruleset,validator=run?.identity?.validator;
    const sections=[
      [LC('لماذا؟','Why?'),finding?`${escape(finding.message)}`:(run?`${escape(LC(STATUS_AR[run.status]||run.status,run.status))} · ${findingsOf(run).length} TechnicalFinding`:LC('لا جلسة بعد','No session yet'))],
      [LC('النطاق المتأثر','Affected scope'),`${B(artifact?.ref||'—')}${finding?.locator?` · ${B(finding.locator)}`:''}`],
      [LC('التبعية','Dependency'),`${B(ruleset?`${ruleset.id}@${ruleset.revision}`:'—')} · ${B(validator?`${validator.id}@${validator.version}`:'—')}`],
      [LC('التفسير','Interpretation'),finding?`${B(finding.code)} · ${escape(finding.severity)} — ${LC('دلالة تقنية فقط على مخالفة قاعدة','technical rule-violation signal only')}`:LC('لا مخالفة مسجّلة في الجلسة المحددة','No violation recorded in the selected session')],
      [LC('إعادة التشغيل','Rerun'),`${LC('متاحة','Available')} · <bdi dir="ltr">validation.validate</bdi> ${LC('متاح دائمًا ولا يحتاج سلطة','is always available and requires no authority')}`],
      [LC('المصدر','Source'),`${B(run?.requestId||'—')} · ${B(run?.inputDigest||'—')}`],
      [LC('الحدود','Limitations'),(run?.limitations||['Technical validation only','No admission/review/mastery authority']).map(x=>escape(x)).join(' · ')],
      [LC('حدود السلطة','Authority boundary'),'<bdi dir="ltr">formalReviewFinding = false</bdi> · <bdi dir="ltr">formalReviewAuthority = false</bdi> · <bdi dir="ltr">acceptanceAuthority = false</bdi>']
    ];
    right.innerHTML=`<style>.v-ctx{display:grid;gap:9px;min-width:0}.v-ctx-block{border:1px solid var(--line);border-radius:11px;background:#0d1622;padding:10px 11px;min-width:0;display:grid;gap:4px}.v-ctx-block h3{margin:0;font-size:12.5px;display:flex;gap:7px;align-items:center}.v-ctx-block h3 span{font:600 9.5px var(--mono);color:var(--text3);opacity:.85}.v-ctx-block p{margin:0;font-size:11.5px;line-height:1.55;color:var(--text2);overflow-wrap:anywhere}.v-ctx bdi{display:block;max-width:100%;white-space:nowrap;overflow-x:auto;direction:ltr}.v-ctx-notice{border-color:#8c6a2f;background:rgba(240,180,41,.07)}</style>
      ${run&&run.status!=='TECHNICALLY_VALID'?`<div class="v-ctx-block v-ctx-notice"><h3><span aria-hidden="true">⚠</span>${LC(" تنبيه الجلسة"," Session notice")}</h3><p>${escape(LC(STATUS_AR[run.status]||run.status,run.status))} — ${LC('النتيجة ليست سليمة تقنيًا؛ لا يُستنتج قبول أو قرار مراجعة.','The result is not technically valid; no acceptance or review decision is inferred.')}</p></div>`:''}
      ${sections.map(([title,body],index)=>`<section class="v-ctx-block"><h3>${escape(title)} <span>${String(index+1).padStart(2,'0')}</span></h3><p>${body}</p></section>`).join('')}`;
    workspace?.region?.('RIGHT',{node:right,label:LC("سياق التحقق المحدد","Selected validation context")});

    if(!host){
      host=new ReviewAuditFamilyHost({consumer:adapter.consumerInput||adapter.consumer,onRefresh:async()=>{adapter.refresh();render()}});
      host.mount(familyRoot,{provenanceCore:adapter.provenance,reviewSnapshot:adapter.reviewSnapshot(),title:'Validation · Audit/Provenance inspection',summary:'Actual validation runs feed shared provenance inspection. Formal review findings remain a separate W04 governed domain.'});
    }else host.update({provenanceCore:adapter.provenance,reviewSnapshot:adapter.reviewSnapshot()});

    const bottom=document.createElement('section');bottom.className='v-bottom';
    const snapshot=adapter.collection.snapshot();
    bottom.innerHTML=`<style>.v-bottom{display:grid;gap:10px}.v-bottom h3{margin:0 0 6px;font-size:13px}.v-bottom .technical-finding{border:1px solid var(--line);border-radius:9px;background:#0d1622;padding:9px 10px;display:grid;gap:3px}.v-bottom .technical-finding bdi{font-family:var(--mono);font-size:11px}.v-bottom .technical-finding small{color:var(--text3)}</style>
      <div><h3>TechnicalFindings (${snapshot.visibleRows.length})</h3>${snapshot.visibleRows.length?snapshot.visibleRows.map(f=>`<article class="technical-finding" data-technical-finding="${escape(f.id)}"><strong dir="auto">${escape(f.message)}</strong><div>${B(f.code)} · ${B(f.locator||'')}</div><small>TechnicalFinding only · formalReviewFinding=false</small></article>`).join(''):`<p class="state-token" data-state="ok"><strong>${LC("لا TechnicalFindings","No TechnicalFindings")}</strong>${LC(" · صفر فحوص فنية مخالفة · صفر formalReviewFinding."," · Zero technical violations · zero formalReviewFinding.")}</p>`}</div>`;
    bottom.appendChild(familyRoot);familyRoot.hidden=false;familyRoot.style.minWidth='0';
    workspace?.region?.('BOTTOM',{node:bottom,label:LC('النتائج التقنية','Technical findings'),summary:LC('يبقى TechnicalFinding منفصلًا عن W04 Review Finding.','TechnicalFinding remains separate from W04 Review Finding.')});
    workspace?.refreshToolbar?.();onDeepRender?.();
    return run;
  };

  const run=async payload=>{runButton.disabled=true;stateNode.textContent=LC('جارٍ تشغيل التحقق التقني…','Running technical validation…');try{const result=await adapter.validate(payload?.raw??input.value);feedback={ok:result.status==='TECHNICALLY_VALID',title:`${LC(STATUS_AR[result.status]||result.status,result.status)} · ${B(result.resultId||result.requestId)}`,lines:[`${LC('النتيجة','Result')}: <bdi dir="ltr">${escape(result.status)}</bdi> · ${result.technicalFindings.length} TechnicalFinding · 0 formalReviewFinding`,result.durable===true?`Durable ledger: saved · ${B(result.storageReceipt?.revision||'')}`:`LOCAL_RESULT_NOT_SAVED · ${escape(result.storageError||'EXPLICIT_DURABLE_RECEIPT_ABSENT')}`,result.identity?`${LC('الهوية','Identity')}: <bdi dir="ltr">${escape(result.identity.artifact.ref)}</bdi> · <bdi dir="ltr">${escape(result.identity.ruleset.id)}@${escape(result.identity.ruleset.revision)}</bdi>`:LC('الهوية الدقيقة غير مكتملة.','Exact identity is incomplete.')]};selectedRequest=result.requestId;selectedFinding=null;staleNotice=typeof result.rawInput==='string'&&result.rawInput!==input.value?{requestId:result.requestId,comparison:'INPUT_CHANGED'}:null;return result}finally{runButton.disabled=false;render()}};
  registry.register('validation.validate','ValidationConsumerAdapter','Validate exact artifact',run,()=>!adapter.state.processing||'Validation already processing');
  if(saveLedger)registry.register('validation.saveLedger','ValidationConsumerAdapter','Save local validation ledger / حفظ سجل التحقق',async()=>{const result=await saveLedger();feedback={ok:result.durable===true,title:result.durable?'Local ledger saved':'LOCAL_RESULT_NOT_SAVED',lines:[result.durable?B(result.storageReceipt.resultId)+' · '+B(result.storageReceipt.revision):escape(result.storageError||'EXPLICIT_DURABLE_RECEIPT_ABSENT')]};render();return result;},()=>adapter.state.last?true:'No completed validation result');
  registry.register('validation.inspect','ValidationConsumerAdapter','Inspect validation result',payload=>{
    const current=readCurrentIdentity();
    const result=adapter.inspect({...(payload||{}),currentInputRaw:input.value,...(current?{currentIdentity:current}:{})});
    staleNotice=result.ok?{requestId:result.result?.requestId||null,comparison:result.identityComparison||'NOT_REQUESTED'}:null;
    const comparison=String(result.ok?(result.identityComparison||'NOT_REQUESTED'):'NOT_REQUESTED');
    const stale=result.ok&&result.code==='STALE_FOR_CURRENT_ARTIFACT';
    feedback=result.ok?{ok:true,title:stale?`<bdi dir="ltr">STALE_FOR_CURRENT_ARTIFACT</bdi> · ${LC('نتيجة غير سارية للمُدخل الحالي','Result is stale for the current input')}`:`${escape(result.code)} · ${LC('لا سلطة قبول أو مراجعة','No acceptance or review authority')}`,lines:[`${LC('الجلسة','Session')}: <bdi dir="ltr">${escape(result.result?.requestId||'—')}</bdi> · <bdi dir="ltr">${escape(result.result?.status||'—')}</bdi>`,`${LC('تطابق الهوية الحالية','Current identity match')}: <bdi dir="ltr">${escape(comparison)}</bdi>`,...(result.limitations||[]).map(x=>escape(x))]}:{ok:false,title:`${escape(result.code)}`,lines:[LC('لا نتيجة تحقق لاستعراضها.','No validation result is available to inspect.')]};
    render();return result;
  },()=>adapter.state.last?true:'No validation result');
  registry.register('validation.findings','ValidationConsumerAdapter','Inspect TechnicalFindings',payload=>{const result=adapter.findings(payload||{});feedback=result.ok?{ok:true,title:`${result.technicalFindings.length} TechnicalFinding · 0 W04 Finding`,lines:result.technicalFindings.length?result.technicalFindings.map(f=>`${B(f.code)} · <span dir="auto">${escape(f.message)}</span>`):[LC('لا TechnicalFindings — وهذا ليس دليلًا على نجاح المراجعة.','No TechnicalFindings — this is not evidence of review success.')] }:{ok:false,title:`${escape(result.code)}`,lines:[LC('لا نتيجة تحقق.','No validation result.')]};selectedFinding=null;render();return result},()=>adapter.state.last?true:'No validation result');
  registry.register('validation.run','ValidationConsumerAdapter','Legacy alias · validate exact artifact',run,()=>!adapter.state.processing||'Validation already processing');
  // Input edits immediately invalidate a selected result's current-input applicability;
  // users should not need to click Inspect before a stale-state warning appears.
  input.addEventListener('input',()=>{
    const prior=selRun();
    if(!prior)return;
    staleNotice={requestId:prior.requestId,comparison:typeof prior.rawInput==='string'&&prior.rawInput!==input.value?'INPUT_CHANGED':'NOT_REQUESTED'};
    render();
  });
  runButton.addEventListener('click',()=>Promise.resolve(registry.execute('validation.validate',{raw:input.value,route:'validation-validate-button'})).catch(error=>{feedback={ok:false,title:'ERROR',lines:[escape(String(error?.message||error))]},render()}));
  inspectButton.addEventListener('click',()=>registry.execute('validation.inspect',{route:'validation-inspect-button'}));
  findingsButton.addEventListener('click',()=>registry.execute('validation.findings',{route:'validation-findings-button'}));
  stage.dataset.surfaceComposition='validation-session-dashboard';
  render();
  workspace?.toolbar?.(['validation.validate',...(saveLedger?['validation.saveLedger']:[]),'validation.inspect','validation.findings','foundation.settings']);
  const deepWorkProjection=()=>{const current=selRun(),finding=selFinding(),outcomes=outcomesOf(current),count=status=>outcomes.filter(o=>o.status===status).length;const html=current?`<section data-validation-bottom-session="${escape(current.requestId)}"><h3>${LC('دليل جلسة التحقق','Validation session evidence')}</h3><p><bdi dir="ltr">${escape(current.requestId)} · ${escape(current.resultId)} · ${escape(current.status)}</bdi></p><p><bdi dir="ltr">${escape(current.inputDigest)} · ${escape(current.identity?.artifact?.digest||'IDENTITY_UNAVAILABLE')}</bdi></p><p>${LC('الفحوص','Checks')}: ${outcomes.length} · PASS ${count('PASS')} · FAIL ${count('FAIL')} · NOT_EVALUATED ${count('NOT_EVALUATED')}</p>${finding?`<p data-validation-bottom-finding="${escape(finding.id)}"><bdi dir="ltr">${escape(finding.code)} · ${escape(finding.locator||'')}</bdi> — ${escape(finding.message)}</p>`:''}<small>TechnicalFinding only · formalReviewAuthority=false</small></section>`:`<p data-state="empty">${LC('لا توجد جلسة تحقق محددة.','No selected validation session.')}</p>`;return {providerId:'validation.session-evidence',family:'operational',sourceOwner:'ValidationConsumerAdapter',readOnly:true,ownsCanonicalContent:false,session:current?structuredClone(current):null,selectedFinding:finding?structuredClone(finding):null,formalReviewAuthority:false,tabContent:{'domain-diagnostics':{summary:LC('دليل التحقق التقني','Technical validation evidence'),html}}};};
  return Object.freeze({owner:'ValidationProductComposition',adapter,host:()=>host,render,renderLocaleProjection:render,deepWorkProjection,realProductConsumer:true,slots:{CENTER:'TechnicalValidationWorkbench',LEFT:'shared-collection',RIGHT:'shared-context/audit',BOTTOM:'shared-audit-provenance'}});
}
