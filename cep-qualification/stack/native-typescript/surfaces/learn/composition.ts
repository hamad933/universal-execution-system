import {mountContextualCompletion} from '../../foundation/global/contextual-completion.js';
import {productText as T} from '../../foundation/global/preferences/language-policy.js';
import {createLocalPersistenceClient} from '../../adapters/persistence/local-persistence-client.js';
/**
 * W02-LEARN · surface composition.
 *
 * SHARED MECHANICS + SURFACE-SPECIFIC COMPOSITION + SURFACE-SPECIFIC PRESENTATION.
 *
 * Region ownership:
 *   TOP      → Learn-owned banner content inside the shared TopBanner slot.
 *   LEFT     → Learning path rail (Learn composition) + shared outline mechanics.
 *   CENTER   → Shared Structured editor first, then Learn-specific practice workbench.
 *   RIGHT    → shared Context Inspector (Learn-authored provider content).
 *   TOOLBAR  → Learn command set through the shared toolbar slot.
 *
 * The composition serves learning specifically: progress, sequence, mastery state
 * and the learner's next step. It is deliberately not a browse/organize layout.
 */
import {ensureLearnStyles} from './styles.js';
import {t,tf,tok,e,learnLocale,learnDir} from './i18n.js';
import {buildLearnModel,stageCaption,percentLabel,type LearnModel} from './model.js';
import {mountCenterSection} from '../../foundation/structured/action-surfaces/presentation-host.js';

const icon=(id:string,cls='icon sm')=>`<svg class="${cls}" aria-hidden="true"><use href="#${id}"></use></svg>`;
const attemptCaption=(model:LearnModel)=>`${t('attemptShort',model.locale)} · ${model.attempt?.state||t('attemptNone',model.locale)}`;

type Deps={learn:any;structured:any;workspace:any;commands:any;refreshContext?:()=>any};

/* ── TOP: banner ─────────────────────────────────────────── */
function renderBanner(model:LearnModel,doc:Document){
  const banner=doc.querySelector('#topBanner');
  if(!banner)return;
  banner.setAttribute('aria-label',t('crumbKind',model.locale));
  const crumbs=banner.querySelector('.crumbs');
  if(crumbs){
    crumbs.innerHTML=`<span>${e(t('crumbArea',model.locale))}</span><span>›</span><span>${e(t('crumbKind',model.locale))}</span><span>›</span><bdi dir="ltr">${e(model.activity.id)}</bdi>`;
    const idNode=crumbs.querySelector('#bannerKuId');
    if(idNode)idNode.textContent=model.activity.id;
  }
  const title=doc.querySelector('#bannerTitle');
  if(title&&doc.activeElement!==title)title.textContent=model.sourceAvailable?model.document.title:t('unboundTitle',model.locale);
  const toolbarTitle=doc.querySelector('#toolbarTitle');
  if(toolbarTitle)toolbarTitle.textContent=model.sourceAvailable?model.document.title:t('unboundTitle',model.locale);
  const toolbarIdentity=doc.querySelector('#toolbarKuId');
  if(toolbarIdentity)toolbarIdentity.textContent=model.activity.id;

  const badge=banner.querySelector('.badge.accent');
  if(badge){
    const tone=model.sourceAvailable?'ok':'';
    badge.className=`badge accent${tone?` ${tone}`:''}`;
    badge.innerHTML=`<span class="dot"></span>${e(model.sourceAvailable?t('statusActive',model.locale):t('statusUnbound',model.locale))}`;
  }
  const secondary=banner.querySelector('.secondary');
  if(secondary)secondary.innerHTML=`<span dir="auto">${e(t('secondaryRead',model.locale))}</span><span dir="auto">${e(t('secondaryTruth',model.locale))}</span>`;
  const tags=banner.querySelector('.tags');
  if(tags)tags.innerHTML=[
    `<span class="badge">${e(model.sourceAvailable?t('tagSourceBound',model.locale):t('tagSource',model.locale))}</span>`,
    `<span class="badge">${e(t('tagLocal',model.locale))}</span>`,
    `<span class="badge ok">${e(t('tagMastery',model.locale))}</span>`
  ].join('');
  const lock=banner.querySelector('.lock span');
  if(lock)lock.textContent=t('lock',model.locale);
}

/* ── LEFT: learning path ─────────────────────────────────── */
function stageRow(model:LearnModel,stage:LearnModel['stages'][number]){
  const current=stage.state==='current';
  const meta=stage.key==='journey'?stage.meta.map(row=>`<span class="lsr-chip" data-tone="mute">${e(row.label)} · ${row.technical?tok(row.value):e(row.value)}</span>`).join(''):'';
  return `<button type="button" class="lsr-stage" data-learn-stage="${stage.key}" data-state="${stage.state}" aria-current="${current?'true':'false'}">
    <span class="lsr-rail" aria-hidden="true">${stage.state==='done'?icon('i-check','icon sm'):e(stage.index)}</span>
    <span class="lsr-stx">
      <span class="lsr-nm" dir="auto">${e(stage.label)}</span>
      <span class="lsr-sb" dir="auto">${e(stage.sub)}</span>
      ${meta?`<span class="lsr-tags">${meta}</span>`:''}
    </span>
    <span class="lsr-chip" data-tone="${stage.badgeTone==='mute'?'':stage.badgeTone}">${e(stage.badge)}</span>
  </button>`;
}

function leftPaneHTML(model:LearnModel){
  const ar=model.locale==='ar';
  return `<div class="lsr" data-learn="rail">
    <details class="lsr-outline" data-learn-left-group="sections" open><summary class="lsr-grouphd">${ar?'أقسام المادة':'Material sections'}</summary>
    <label class="treesearch">${icon('i-search')}<input aria-label="${e(t('searchSections',model.locale))}" id="learnOutlineSearch" placeholder="${e(t('searchSections',model.locale))}" type="search"></label><div id="learnStructureTree"></div></details>
    <details data-learn-left-group="tools" open><summary>${ar?'أدوات التعلم':'Learning tools'}</summary><nav class="lsr-material-actions" aria-label="${ar?'أدوات التعلم':'Learning tools'}"><button class="btn" type="button" data-learn-action="show-document">${ar?'المادة التعليمية':'Learning material'}</button><button class="btn" type="button" data-learn-action="show-practice" ${model.availability.practice?'disabled':''}>${ar?'التدريب':'Practice'}</button><button class="btn" type="button" data-learn-action="practice-history">${ar?'سجل المحاولات':'Attempt history'} · ${model.attemptHistory.length}</button></nav></details>
  </div>`;
}

/* ── CENTER: activity workbench ──────────────────────────── */
function briefFacts(model:LearnModel,which:'assessment'|'lab'){
  const isAssessment=which==='assessment';
  const assessmentBrief=model.briefs.assessment;
  const labBrief=model.briefs.lab;
  const rows=isAssessment
    ? [
        [t('briefAvailability',model.locale),assessmentBrief.availability,true],
        [t('briefGrading',model.locale),assessmentBrief.gradingProvider,true],
        [t('briefMastery',model.locale),assessmentBrief.masteryWrite?t('yes',model.locale):t('no',model.locale),false],
        [t('fObjective',model.locale),model.nextStep,false],
        [t('briefOwner',model.locale),'LearnAdapter',true]
      ]
    : [
        [t('briefAvailability',model.locale),labBrief.kind,true],
        [t('briefRuntime',model.locale),labBrief.runtime,true],
        [t('briefOwner',model.locale),labBrief.operationalAdapter,true],
        [t('briefMastery',model.locale),labBrief.w03RuntimeCreated?t('yes',model.locale):t('no',model.locale),false],
        [t('fPrerequisites',model.locale),model.activity.prerequisiteState,true]
      ];
  return `<dl class="lsr-facts">${rows.map(([label,value,technical])=>`<div><dt dir="auto">${e(String(label))}</dt><dd>${technical?tok(value):`<span dir="auto">${e(String(value))}</span>`}</dd></div>`).join('')}</dl>`;
}

function workbenchHTML(model:LearnModel,attemptAnswer:string){
  const attempt=model.attempt;
  const practiceBlocked=Boolean(model.availability.practice)||!model.sourceAvailable;
  const stepState=(key:string)=>key==='journey'?(model.sourceAvailable?'done':'on'):key==='practice'?(attempt?.state==='SUBMITTED'?'done':attempt?'on':'off'):'off';
  const steps=(['journey','practice','assessment','lab'] as const).map((key,index)=>{
    const label=key==='journey'?t('stageJourney',model.locale):key==='practice'?t('stagePractice',model.locale):key==='assessment'?t('stageAssessment',model.locale):t('stageLab',model.locale);
    const state=stepState(key);
    const arrow=index<3?`<span class="lsr-arrow" aria-hidden="true">→</span>`:'';
    return `<span class="lsr-step" data-on="${state==='done'?'done':state==='on'?'true':'false'}">${state==='done'?icon('i-check'):''}${e(label)}</span>${arrow}`;
  }).join('');

  const reason=practiceBlocked
    ? `<div class="lsr-blockreason">${icon('i-info')}<span dir="auto">${e(model.availability.practice||t('subPracticeLocked',model.locale))}</span></div>`
    : '';

  const controls=model.availability.practice
    ? `<button type="button" class="btn" data-learn-action="practice-start" disabled aria-disabled="true">${e(t('startAttempt',model.locale))}</button>`
    : `<button type="button" class="btn" data-learn-action="practice-start">${e(attempt?t('newAttempt',model.locale):t('startAttempt',model.locale))}</button>`;

  const submit=model.availability.practice||!attempt||attempt.state==='SUBMITTED'
    ? `<button type="button" class="btn" data-learn-action="practice-submit" disabled aria-disabled="true">${e(t('submitAnswer',model.locale))}</button>`
    : `<button type="button" class="btn" data-learn-action="practice-submit">${e(t('submitAnswer',model.locale))}</button>`;

  const review=model.availability.review
    ? `<button type="button" class="btn" data-learn-action="practice-review" disabled aria-disabled="true" title="${e(model.availability.review)}">${e(t('reviewAttempt',model.locale))}</button>`
    : `<button type="button" class="btn" data-learn-action="practice-review">${e(t('reviewAttempt',model.locale))}</button>`;

  return `<section class="lsr-work" data-learn="work">
    <header class="lsr-workhd">
      <p class="lsr-eyebrow">${e(t('eyebrow',model.locale))}</p>
      <div class="lsr-idrow">
        <span class="lsr-chip" data-tone="${model.sourceAvailable?'ok':'warn'}"><span class="lsr-dot"></span>${e(model.sourceAvailable?t('statusActive',model.locale):t('statusUnbound',model.locale))}</span>
        <span class="lsr-chip">${e(t('fActivityId',model.locale))} · ${tok(model.activity.id)}</span>
        <span class="lsr-chip">${e(t('fRevision',model.locale))} · ${tok(model.activity.revision??'—')}</span>
        <span class="lsr-chip">${e(t('fDocRevision',model.locale))} · ${tok(model.document.revision??'—')}</span>
        <span class="lsr-chip">${e(t('attemptShort',model.locale))} · ${tok(attempt?.state||model.progress.attemptTruth)}</span>
        ${model.editable?`<span class="lsr-chip">${e(t('fEditable',model.locale))}</span>`:''}
      </div>
    </header>

    <section class="lsr-progress">
      <div class="lsr-prow">
        <strong dir="auto">${e(t('pathProgress',model.locale))}</strong>
        <span class="lsr-meta">${e(stageCaption(model))} · ${e(t('progressState',model.locale))}: ${tok(model.progress.state)}</span>
      </div>
      <div class="lsr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" ${model.progress.percent===null?`aria-valuetext="${e(t('unknown',model.locale))}"`:`aria-valuenow="${model.progress.percent}"`} aria-label="${e(t('pathProgress',model.locale))}"><i style="width:${model.progress.percent??0}%"></i></div>
      <div class="lsr-legend">
        <span class="lsr-chip" data-tone="accent">${e(model.progress.scope)}</span>
        <span class="lsr-chip">${e(t('masteryShort',model.locale))}</span>
        <span class="lsr-chip">${e(t('fPersisted',model.locale))} · ${model.progress.persisted?t('yes',model.locale):t('no',model.locale)}</span>
      </div>
    </section>

    <section class="lsr-objective">
      <span class="lsr-oicon" aria-hidden="true">${icon('i-focus','icon')}</span>
      <span class="lsr-obody">
        <span class="lsr-eyebrow">${e(t('nextStep',model.locale))}</span>
        <span class="lsr-otext" dir="auto">${e(model.nextStep)}</span>
        <span class="lsr-ometa">
          <span class="lsr-chip" data-tone="mute">${e(t('fProvider',model.locale))} · ${tok(model.source.truth)}</span>
          <span class="lsr-chip" data-tone="mute">${e(t('progressState',model.locale))} · ${tok(model.progress.attemptTruth)}</span>
        </span>
      </span>
    </section>

    <section class="lsr-panel">
      <div class="lsr-phead2">
        <span class="lsr-hdtx">
          <h3 dir="auto">${e(t('practiceTitle',model.locale))}</h3>
          <span class="lsr-meta" dir="auto">${e(t('practiceHint',model.locale))}</span>
        </span>
        <span class="lsr-chip" data-tone="${attempt?'accent':'mute'}">${e(attemptCaption(model))}</span>
      </div>
      <div class="lsr-pbody2">
        <div class="lsr-steps" aria-label="${e(t('stageJourney',model.locale))} → ${e(t('stageLab',model.locale))}">${steps}</div>
        ${reason}
        <div class="lsr-field">
          <label for="practiceAnswer">${e(t('answerLabel',model.locale))}</label>
          <textarea id="practiceAnswer" dir="auto" placeholder="${e(t('answerPlaceholder',model.locale))}" ${practiceBlocked||!attempt||attempt.state!=='IN_PROGRESS'?'disabled aria-disabled="true"':''}>${e(attemptAnswer)}</textarea>
        </div>
      </div>
      <div class="lsr-pfoot">
        <span class="lsr-actions">${controls}${submit}${review}<button type="button" class="btn" data-learn-action="practice-history" aria-label="${e(tf('historyButton',{count:model.attemptHistory.length},model.locale))}">${e(tf('historyButton',{count:model.attemptHistory.length},model.locale))}</button></span>
        <span class="lsr-meta" data-learn-progress-storage="${model.progress.savePending?'pending':model.progress.saveError?'error':model.progress.persisted?'saved':'draft'}" dir="auto" role="status">${e(model.progress.savePending?(model.locale==='ar'?'جارٍ حفظ التقدم المحلي…':'Saving local progress…'):model.progress.saveError?(model.locale==='ar'?'تعذر الحفظ؛ الإجابة محفوظة في مسودة العمل: ':'Save failed; answer retained in the working draft: ')+model.progress.saveError:model.progress.persisted?(model.locale==='ar'?'حُفظ التقدم المحلي · ':'Local progress saved · ')+model.progress.committedRevision:(model.locale==='ar'?'مسودة محلية؛ استخدم حفظ التقدم المحلي لتأكيد الحفظ.':'Local draft; use Save local progress to confirm storage.'))}</span>
      </div>
    </section>

    <section class="lsr-after">
      <span class="lsr-meta" dir="auto">${e(t('afterPractice',model.locale))}</span>
      <span class="lsr-actions">
        <button type="button" class="btn" data-learn-action="brief-assessment">${icon('i-list')}<span dir="auto">${e(t('assessmentTitle',model.locale))}</span></button>
        <button type="button" class="btn" data-learn-action="brief-lab">${icon('i-lab')}<span dir="auto">${e(t('labTitle',model.locale))}</span></button>
      </span>
    </section>
  </section>`;
}

/* ── dialogs ─────────────────────────────────────────────── */
function briefDialog(model:LearnModel,which:'assessment'|'lab',workspace:any){
  const isAssessment=which==='assessment';
  workspace.dialog(
    isAssessment?t('assessmentTitle',model.locale):t('labTitle',model.locale),
    `<p dir="auto" style="margin:0 0 10px">${e(isAssessment?t('subAssessment',model.locale):t('subLab',model.locale))}</p>
     ${briefFacts(model,which)}
     <p class="lsr-meta" dir="auto" style="margin-top:10px">${e(t('localNote',model.locale))}</p>`,
    {safeOutside:true});
}

function pathMapDialog(model:LearnModel,workspace:any){
  const rows=model.stages.map(stage=>`<div class="lsr-facts" style="margin-bottom:8px">
      <div><dt>${e(stage.index)} · <span dir="auto">${e(stage.label)}</span></dt><dd><span class="lsr-chip" data-tone="${stage.badgeTone==='mute'?'':stage.badgeTone}">${e(stage.badge)}</span></dd></div>
      <div><dt></dt><dd><span dir="auto">${e(stage.sub)}</span></dd></div>
    </div>`).join('');
  workspace.dialog(t('pathMapTitle',model.locale),
    `<p dir="auto" style="margin:0 0 10px">${e(t('pathMapIntro',model.locale))}</p>${rows}
     <p class="lsr-meta" dir="auto">${e(t('localNote',model.locale))}</p>`,
    {safeOutside:true});
}

function historyDialog(model:LearnModel,workspace:any){
  const rows=model.attemptHistory.map(row=>`<section class="lsr-history-entry" dir="auto">
    <h3><bdi dir="ltr">${e(row.id)}</bdi> · ${e(row.current?t('historyCurrent',model.locale):t('historyPrevious',model.locale))}</h3>
    <dl class="lsr-facts">
      <div><dt>${e(t('fAttempt',model.locale))}</dt><dd>${tok(row.state)}</dd></div>
      <div><dt>${e(t('historyRevision',model.locale))}</dt><dd>${tok(row.revision)}</dd></div>
      <div><dt>${e(t('fieldAnswer',model.locale))}</dt><dd class="lsr-history-value" dir="auto">${e(row.answer)}</dd></div>
      ${row.feedback?`<div><dt>${e(t('fieldFeedback',model.locale))}</dt><dd class="lsr-history-value" dir="auto">${e(row.feedback)}</dd></div>`:''}
    </dl>
  </section>`).join('');
  const warning=model.historyReadbackStatus==='COMPLETE_READBACK'?'':`<p class="lsr-meta" role="status" dir="auto">${e(t(model.historyReadbackStatus==='NOT_CHECKED'?'historyLoading':'historyNotComplete',model.locale))}</p>`;
  workspace.dialog(t('historyTitle',model.locale),(rows||`<p>${e(t('historyEmpty',model.locale))}</p>`)+warning,{safeOutside:true});
}

/* ── orchestrator ────────────────────────────────────────── */

/** Hide donor projection groups that carry no rows — an empty group is a dead zone. */
function syncProjectionGroups(editor:Element){
  let changed=false;
  editor.querySelectorAll('.projection-group').forEach(group=>{
    const body=group.querySelector('.projection-body');
    const empty=!body||!body.children.length;
    const node=group as HTMLElement;
    if(node.hidden!==empty){node.hidden=empty;changed=true}
  });
  return changed;
}

export function mountLearnSurfaceComposition({learn,structured,workspace,commands,refreshContext}:Deps){
  const doc=document;
  ensureLearnStyles(doc);

  let focusedId:string|null=null;
  const activeWork=()=>learn.presentationMode==='practice'?'practice':'document';
  const closedGroups=new Set<string>();
  // The canonical host owns command/selection lenses, identity and focus.
  let inspectorSignature='';
  const renderActionInspectors=()=>{
    const signature=JSON.stringify([learnLocale(),structured.revision,structured.committedRevision,structured.selectedFragmentIdentity?.(),workspace.api?.state?.editor?.selectedBlock,learn.attempt,learn.progress]);
    if(signature===inspectorSignature)return;
    inspectorSignature=signature;refreshContext?.();
  };
  const render=()=>{
    const model=buildLearnModel({learn,structured,commands});
    // The local authoring form mounts after this composition. Reuse this owner's
    // existing locale/preference render lifecycle; retain its input and intent.
    for(const [selector,key] of [['[data-learn-local-heading]','commandCreateLocal'],['[data-learn-local-label]','localActivityTitle'],['[data-learn-local-create]','commandCreateLocal']]){const node=doc.querySelector(selector);if(node)node.textContent=t(key,model.locale);}
    for(const [id,key] of [['learn.createLocalActivity','commandCreateLocal'],['learn.saveProgress','commandSaveProgress']]){const command=commands.commands.get(id);if(command)command.label=t(key,model.locale);}
    focusedId=doc.activeElement&&typeof (doc.activeElement as any).id==='string'?(doc.activeElement as any).id:null;
    const outlineQuery=(doc.getElementById('learnOutlineSearch') as HTMLInputElement|null)?.value||'';
    const active=doc.activeElement as HTMLInputElement|HTMLTextAreaElement|null;
    const selection=active&&('selectionStart' in active)&&Number.isInteger(active.selectionStart)
      ?{start:active.selectionStart,end:active.selectionEnd}:null;

    renderBanner(model,doc);

    const leftBody=doc.querySelector('#leftPane .pbody');
    if(leftBody){
      // Learn owns this pane's composition; the donor outline scaffold is retired.
      // Keep the registered pane shell; only this domain region is projected.
      const existingHost=doc.querySelector('[data-learn="rail"]')?.closest<HTMLElement>('#domainLeftRegion');
      const host=existingHost||workspace.region('LEFT',{html:leftPaneHTML(model),label:t('pathTitle',model.locale),summary:t('overall',model.locale)});
      if(host){host.dataset.learnOwned='W02-LEARN';host.style.minHeight='0';host.style.overflowY='visible';const body=host.closest('.pbody') as HTMLElement|null;if(body){body.style.minHeight='0';body.style.overflowY='auto';body.style.display='block';}}
      if(host){
        (host as HTMLElement).querySelectorAll<HTMLDetailsElement>('[data-learn-left-group]').forEach(group=>{if(group.dataset.learnDisclosureBound)return;group.dataset.learnDisclosureBound='true';group.open=!closedGroups.has(group.dataset.learnLeftGroup);group.addEventListener('toggle',()=>{if(group.open)closedGroups.delete(group.dataset.learnLeftGroup);else closedGroups.add(group.dataset.learnLeftGroup);});});
      }

      const headingIcon=doc.querySelector('#leftPane .paneheadicon use');
      if(headingIcon)headingIcon.setAttribute('href','#i-book');
      const outlineHost=doc.querySelector('#learnStructureTree');
      if(outlineHost&&model.sourceAvailable){
        const activate=(blockId:string)=>{
          const block=doc.querySelector(`#blockList [data-block-id="${CSS.escape(blockId)}"]`);
          block?.scrollIntoView({block:'nearest'});
          block?.querySelector<HTMLElement>('[data-editable-block]')?.focus();
        };
        const search=doc.querySelector('#learnOutlineSearch') as HTMLInputElement|null;
        if(search)search.value=outlineQuery;
        try{learn.mountOutline(outlineHost,{query:search?.value||'',onActivate:activate})}catch(error){workspace.status(T('تعذر تحديث مخطط المادة؛ أعد المحاولة.','Could not update the material outline; retry.'),'error');}
        if(search)search.oninput=()=>{try{learn.mountOutline(outlineHost,{query:search.value||'',onActivate:activate})}catch(error){workspace.status(T('تعذر تحديث مخطط المادة؛ أعد المحاولة.','Could not update the material outline; retry.'),'error');}};
      }
    }

    // Do not claim the RIGHT active-region slot: its shared ContextInspectorHost
    // is mounted by Wave3 and must remain the visible context owner.
    workspace.setRegionLabel('RIGHT',t('ctxPane',model.locale));
    const legacyContext=doc.querySelector<HTMLElement>('#domainContext');
    if(legacyContext){if(!legacyContext.hidden)legacyContext.hidden=true;if(legacyContext.firstChild)legacyContext.replaceChildren();if(legacyContext.getAttribute('aria-hidden')!=='true')legacyContext.setAttribute('aria-hidden','true');}
    // Donor KU/block scope switch does not apply to the Learn route (no Library KU state).
    // It is the donor `DIV.contextscope` that sits directly in #rightPane .pbody; the Learn-owned
    // `nav.contextscope` inside the shared ContextInspector host carries this surface's own lens
    // detail tabs and must stay live. `hidden`/`inert` alone are defeated by the shared
    // `.contextscope{display:grid!important}` rules, so the suppression forces `display:none`.
    doc.querySelectorAll<HTMLElement>('#rightPane .contextscope').forEach(node=>{
      if(node.closest('.context-inspector')||node.dataset.learnDonorScopeSuppressed==='true')return;
      node.hidden=true;node.inert=true;node.setAttribute('aria-hidden','true');
      node.style.setProperty('display','none','important');
      node.dataset.learnDonorScopeSuppressed='true';
    });

    workspace.region('BOTTOM',{label:t('deepWork',model.locale),summary:t('deepWorkHint',model.locale),open:null});

    const editor=doc.querySelector('#editorDocument');
    if(editor){
      const current=editor.querySelector('.learn-practice')||editor.querySelector('[data-learn="work"]');
      const answer=(doc.querySelector('#practiceAnswer') as HTMLTextAreaElement|null)?.value??model.attempt?.answer??'';
      const wrap=doc.createElement('div'),ar=model.locale==='ar',attempt=model.attempt;
      wrap.innerHTML=`<section class="lsr learn-practice" data-learn="work" ${activeWork()==='practice'?'':'hidden'}><header class="lsr-practice-heading"><h2>${ar?'تدريب محلي':'Local practice'}</h2><button type="button" class="btn" data-learn-action="show-document">${ar?'العودة إلى المادة':'Back to material'}</button></header>
      <p class="lsr-meta">${ar?'محاولة تدريبية على هذه المادة؛ لا تمنح إتقانًا أو تقييمًا رسميًا.':'Practice against this material. Attempts do not grant mastery or formal assessment.'}</p>
      ${model.availability.practice?`<p role="status">${e(model.availability.practice)}</p>${learn.activity.kind==='STORED_MATERIAL'?`<button class="btn primary" data-learn-action="prepare-practice">${ar?'إعداد تدريب على هذه المادة':'Prepare practice for this material'}</button>`:''}`:''}${learn.practiceDeclaration?`<p dir="auto">${e(learn.practiceDeclaration.prompt)}</p>`:''}
      <label class="lsr-field" for="practiceAnswer">${ar?'الإجابة والملاحظات':'Response and notes'}<textarea id="practiceAnswer" dir="auto" ${!attempt||attempt.state!=='IN_PROGRESS'?'disabled':''}>${e(answer)}</textarea></label>
      <div class="lsr-actions">${!attempt||attempt.state!=='IN_PROGRESS'?`<button type="button" class="btn primary" data-learn-action="practice-start" ${model.availability.practice?'disabled':''}>${ar?'بدء محاولة':'Start attempt'}</button>`:`<button type="button" class="btn primary" data-learn-action="practice-submit">${ar?'تسجيل الإجابة':'Record response'}</button>`}<button type="button" class="btn" data-learn-action="practice-history">${ar?'سجل المحاولات':'Attempt history'}</button><button type="button" class="btn" data-foundation-command="learn.saveProgress">${ar?'حفظ التقدم المحلي':'Save local progress'}</button></div>
      ${attempt?`<p role="status">${e(({IN_PROGRESS:ar?'قيد التدريب':'In progress',SUBMITTED:ar?'تم تسجيل الإجابة':'Response recorded',COMPLETED:ar?'مكتملة':'Completed'})[attempt.state]||attempt.state)}${attempt.feedback?' · '+e(attempt.feedback):''}</p>`:''}</section>`;
      const node=wrap.firstElementChild;
      editor.setAttribute('data-learn-workspace','true');editor.setAttribute('data-learn-active-work',activeWork());
      const sharedBlocks=editor.querySelector<HTMLElement>('#blockList');
      const oldContentBody=editor.querySelector<HTMLElement>('#contentGroupBody');
      // The canonical editor remains in its keyed Learning Content group across projections.
      if(oldContentBody){oldContentBody.style.display='';oldContentBody.hidden=workspace.api.state.surface.contentGroupOpen===false;oldContentBody.inert=oldContentBody.hidden;}
      const centerGroups=editor.querySelector<HTMLElement>('#contentGroups');
      const oldHeader=editor.querySelector<HTMLElement>('#contentGroupToggle');if(oldHeader){oldHeader.hidden=false;oldHeader.style.display='';}
      if(centerGroups&&sharedBlocks){const learning=mountCenterSection({parent:centerGroups,id:'learn-content',title:ar?'المحتوى التعليمي':'Learning Content',content:sharedBlocks,count:model.document.blockCount,preferences:workspace.preferences});if(centerGroups.firstElementChild!==learning.section)centerGroups.prepend(learning.section);if(oldHeader){oldHeader.hidden=true;oldHeader.style.display='none';}if(oldContentBody){oldContentBody.hidden=true;oldContentBody.style.display='none';}}
      if(node&&centerGroups){const practice=mountCenterSection({parent:centerGroups,id:'learn-practice',title:ar?'التدريب والأنشطة':'Practice & Activities',content:node,count:model.attemptHistory.length,preferences:workspace.preferences});(node as HTMLElement).hidden=false;current?.remove();
        const resources=doc.createElement('div');resources.className='projection-body';resources.innerHTML=`${learn.relatedReferences.length?learn.relatedReferences.map(reference=>`<section data-learn-reference-kind="${reference.kind||'library-resource'}"><small>${reference.kind==='related-learning'?T('تعلّم ذو صلة','Related Learning'):T('مورد داعم من المكتبة','Supporting Library resource')}</small><a class="btn" data-learn-reference ${learn.referenceAvailability.get(reference.documentId)?'aria-disabled="true" title="'+e(learn.referenceAvailability.get(reference.documentId))+'"':''} href="?surface=${reference.kind==='related-learning'?'learn':'library'}&amp;sourceDocumentId=${encodeURIComponent(reference.documentId)}" dir="auto">${e(reference.title||reference.documentId)}</a>${learn.referenceAvailability.get(reference.documentId)?'<span role="status">'+T('المصدر المرتبط غير متاح حاليًا؛ تم الاحتفاظ بالرابط.','Linked source is currently unavailable; the reference is retained.')+'</span>':''}<button type="button" class="btn" data-learn-detach-reference="${e(reference.documentId)}" data-reference-version="${reference.version||1}">${T('إلغاء الربط','Unlink')}</button></section>`).join(''):`<p>${ar?'لا توجد موارد مرتبطة بعد.':'No related resources attached yet.'}</p>`}<button class="btn" data-learn-attach-resource>${ar?'إضافة موارد المكتبة':'Add Library Resources'}</button><button class="btn" data-learn-attach-lesson>${ar?'إضافة دروس':'Add Lessons'}</button><button class="btn" data-foundation-command="foundation.notes">${ar?'الملاحظات المرتبطة':'Related notes'}</button>`;
        const related=mountCenterSection({parent:centerGroups,id:'learn-resources',title:ar?'المعرفة والموارد المرتبطة':'Related Knowledge & Resources',count:learn.relatedReferences.length,preferences:workspace.preferences});related.body.replaceChildren(resources);
        const progress=doc.createElement('div');progress.className='projection-body';progress.innerHTML=`<p dir="auto">${e(ar?'تقدم التدريب المحلي':'Local practice progress')} · ${model.attemptHistory.length} ${e(ar?'محاولة':'attempt(s)')}</p><p>${e(ar?'لا يُستنتج الإتقان من التدريب المحلي.':'Mastery is not inferred from local practice.')}</p><button class="btn" data-learn-action="practice-history">${ar?'سجل المحاولات':'Attempt history'}</button><button class="btn" data-foundation-command="learn.review">${ar?'مراجعة التدريب':'Review practice'}</button>`;
        const review=mountCenterSection({parent:centerGroups,id:'learn-progress',title:ar?'المراجعة والتقدم':'Review & Progress',count:model.attemptHistory.length,preferences:workspace.preferences});review.body.replaceChildren(progress);
        centerGroups.querySelectorAll<HTMLElement>(':scope > .projection-group').forEach(group=>{group.hidden=true;group.style.display='none';});
        if(activeWork()==='practice')practice.section.scrollIntoView({block:'nearest'});
      }

      doc.querySelectorAll<HTMLElement>('.toolbar > .tg.identity').forEach(el=>{el.hidden=true;el.inert=true;el.style.display='none';});
      const content=editor.querySelector<HTMLElement>('#blockList');if(content){content.hidden=false;content.style.display='';}
      editor.querySelectorAll<HTMLElement>('.docintro,.doclead').forEach(el=>{el.hidden=true;el.style.display='none';});

      const topTitle=doc.querySelector<HTMLElement>('#bannerTitle');if(topTitle){topTitle.contentEditable=String(model.sourceAvailable&&model.editable);topTitle.setAttribute('role','textbox');topTitle.setAttribute('aria-label',model.locale==='ar'?'عنوان المادة التعليمية':'Learning material title');}
      // A bound document title is domain data (StructuredDocumentDomainAdapter) and is
      // intentionally left to the shared editor — the surface never clobbers it.
      const docLead=editor.querySelector('.doclead');
      if(docLead)docLead.textContent=t('docLead',model.locale);
      const groupTitle=editor.querySelector('#contentGroupToggle .groupTitle');
      if(groupTitle)groupTitle.textContent=ar?'المحتوى التعليمي':'Learning Content';
      const groupHint=editor.querySelector('#contentGroupToggle .groupHint');
      if(groupHint)groupHint.textContent=t('docGroupHint',model.locale);
      editor.setAttribute('aria-label',t('crumbKind',model.locale));
      syncProjectionGroups(editor);
    }

    for(const [id,key] of [['learn.open','commandOpen'],['learn.edit','commandEdit'],['learn.practice','commandPractice'],['learn.review','commandReview']]){const command=commands.commands?.get(id);if(command)command.label=t(key as any,model.locale)}
    workspace.toolbar(['learn.open','learn.practice','learn.review','learn.saveProgress']);
    renderActionInspectors();

    if(focusedId){
      const target=doc.getElementById(focusedId);
      if(target&&typeof (target as any).focus==='function'){
        (target as HTMLElement).focus({preventScroll:true});
        if(selection&&'setSelectionRange' in target)try{(target as HTMLInputElement).setSelectionRange(selection.start,selection.end)}catch{}
      }
    }
    return model;
  };

  let model=render();
  const practiceCommand=commands.commands.get('learn.practice');if(practiceCommand){const run=practiceCommand.run;practiceCommand.run=(payload:any)=>{const receipt=run(payload);learn.presentationMode='practice';model=render();doc.querySelector<HTMLTextAreaElement>('#practiceAnswer:not([disabled])')?.focus();return receipt;};}


  if(!commands.commands.has('learn.attachStoredReference'))commands.register('learn.attachStoredReference','LearnDomainAdapter',T('ربط مرجع حقيقي','Attach stored reference'),async(payload:any)=>{const result=await learn.attachStoredReference(payload,createLocalPersistenceClient());if(result?.ok!==false){model=render();refreshContext?.();}return result;},()=>learn.sourceAvailable||T('المصدر غير متاح','Source unavailable'));
  doc.addEventListener('click',event=>{const button=(event.target as Element)?.closest<HTMLButtonElement>('[data-learn-detach-reference]');if(!button)return;button.disabled=true;void learn.detachStoredReference({documentId:button.dataset.learnDetachReference,expectedVersion:Number(button.dataset.referenceVersion)}).then(receipt=>{if(receipt?.ok!==true)throw Error(receipt?.code||'LEARN_UNLINK_UNVERIFIED');model=render();refreshContext?.();}).catch(error=>workspace.status(error.message,'error')).finally(()=>{if(button.isConnected)button.disabled=false;});});
  doc.addEventListener('click',event=>{
    const button=(event.target as Element)?.closest<HTMLElement>('[data-learn-attach-resource],[data-learn-attach-lesson]');
    if(!button)return;
    const kind=button.hasAttribute('data-learn-attach-lesson')?'related-learning':'library-resource';
    const sourceKind=kind==='related-learning'?'learn':'library',sourceDocumentId=structured.identity().id;
    const label=kind==='related-learning'?T('درس','Lesson'):T('مورد المكتبة','Library resource');
    const client=createLocalPersistenceClient();
    let completion:ReturnType<typeof mountContextualCompletion>|null=null;
    workspace.picker(label,`<form data-attach-resource><label>${e(label)}<input name="query" type="search" maxlength="240" autocomplete="off" dir="auto"></label>
      <button class="btn" type="submit" disabled>${T('ربط المورد','Attach resource')}</button><output role="status"></output></form>`,{
      compact:true,invoker:button,onClose:()=>completion?.dispose(),onMount:host=>{
        const form=host.querySelector('form'),input=form.elements.namedItem('query') as HTMLInputElement;
        const submit=form.querySelector('button'),output=form.querySelector('output');
        let chosen:{id:string;revision:string;title:string}|null=null,saving=false;
        const live=()=>form.isConnected&&!host.hidden&&structured.identity().id===sourceDocumentId;
        const error=err=>{if(live())output.textContent=String(err?.message||err);};
        input.addEventListener('input',()=>{chosen=null;submit.disabled=true;});
        completion=mountContextualCompletion<{id:string;revision:string;title:string}>(input,{inline:true,tabCycle:true,delay:90,error,
          candidates:async(query,signal)=>{
            const result=await client.request('GET','/v1/persistence/document-choices?'+new URLSearchParams({kind:sourceKind,q:query,exclude:sourceDocumentId}));
            if(signal.aborted||!live())return [];
            if(!result.ok)throw Error(result.code||'REFERENCE_SEARCH_UNAVAILABLE');
            output.textContent=result.rows.length?(result.more?T('ضيّق نطاق البحث لمزيد من الدقة.','Refine the search to narrow the results.'):''):
              T('لا توجد مصادر مطابقة','No matching sources');
            return result.rows.map(row=>({id:row.id,label:row.title||row.id,detail:row.id,record:row}));
          },
          select:choice=>{
            if(!live())return;
            chosen=choice.record;input.value=choice.label;submit.disabled=false;output.textContent='';
          }
        });
        form.onsubmit=async event=>{
          event.preventDefault();
          const selection=chosen;
          if(!live()||saving||!selection)return;
          saving=true;submit.disabled=true;
          try{
            const receipt=await client.readDocument(selection.id);
            if(chosen!==selection||!live())return;
            if(!receipt?.ok||receipt.document?.id!==selection.id||receipt.revisionId!==selection.revision)throw Error('RESOURCE_TARGET_REVISION_CHANGED');
            const saved=await commands.execute('learn.attachStoredReference',{documentId:selection.id,kind,sourceDocumentId,route:'learn-center-resource'});
            if(saved?.ok===false)throw Error(saved.code);
            if(live()){workspace.closeMenu();model=render();}
          }catch(failure){error(failure);}
          finally{saving=false;if(live())submit.disabled=!chosen;}
        };
      }
    });
  });
  doc.addEventListener('input',(event:any)=>{if(event.target?.id==='practiceAnswer')learn.updateDraftAnswer(event.target.value);});
  doc.addEventListener('click',event=>{
    const target=event.target as HTMLElement|null;
    const action=target?.closest?.('[data-learn-action]') as HTMLElement|null;
    if(action){
      const kind=action.dataset.learnAction;
      if(kind==='show-document'||kind==='show-practice'){learn.presentationMode=kind==='show-practice'?'practice':'document';model=render();return;}
      if(kind==='prepare-practice'){workspace.picker(T('إعداد تدريب محلي','Prepare local practice'),`<form data-prepare-practice><label>${T('سؤال أو مهمة التدريب','Practice question or task')}<textarea name="prompt" required dir="auto" rows="3" style="width:100%;box-sizing:border-box"></textarea></label><p>${T('تدريب شخصي على المادة؛ لا يمنح إتقانًا أو تقييمًا رسميًا.','Personal practice on this material; no mastery or formal assessment.')}</p><button class="btn">${T('حفظ التدريب','Save practice')}</button><output role="alert"></output></form>`,{invoker:action,onMount:host=>{host.querySelector('form').onsubmit=async event=>{event.preventDefault();const submit=host.querySelector('button');submit.disabled=true;try{const result=learn.preparePractice(String(new FormData(event.target).get('prompt')||''));if(!result.ok)throw Error(result.code);const saved=await learn.saveWorking();if(saved?.ok===false)throw Error(saved.code);workspace.closeMenu();model=render();}catch(error){host.querySelector('output').textContent=error.message;submit.disabled=false;}};}});return;}
      if(kind==='path-map'){pathMapDialog(model,workspace);return}
      if(kind==='practice-history'){historyDialog(model,workspace);return}
      if(kind==='brief-assessment'){briefDialog(model,'assessment',workspace);return}
      if(kind==='brief-lab'){briefDialog(model,'lab',workspace);return}
      const answer=(doc.querySelector('#practiceAnswer') as HTMLTextAreaElement|null)?.value||'';
      try{
        if(kind==='practice-start')commands.execute('learn.practice',{route:'learn-workbench'});
        if(kind==='practice-submit')commands.execute('learn.practice',{action:'submit',answer,route:'learn-workbench'});
        if(kind==='practice-review')commands.execute('learn.review',{route:'learn-workbench'});
      }catch(error:any){workspace.status(String(error?.message||error),'error')}
      model=render();
      // Opening practice is an explicit writing action: move keyboard focus
      // into the newly-rendered answer editor instead of the replaced button.
      if(kind==='practice-start'){
        const field=doc.querySelector<HTMLTextAreaElement>('#practiceAnswer');
        if(field&&!field.disabled)field.focus({preventScroll:true});
      }
      return;
    }
    const stage=target?.closest?.('[data-learn-stage]') as HTMLElement|null;
    if(stage){
      const key=stage.dataset.learnStage||'';
      if(key==='assessment'||key==='lab'){briefDialog(model,key==='assessment'?'assessment':'lab',workspace);return}
      if(key==='practice'){
        const field=doc.querySelector('#practiceAnswer') as HTMLTextAreaElement|null;
        if(field&&!field.disabled&&learn.attempt?.state==='IN_PROGRESS'){field.focus();field.scrollIntoView({block:'center'});return}
        try{commands.execute('learn.practice',{route:'learn-path-rail'})}catch{}
        model=render();
        // The rail is also an authoring entrypoint: focus the active response
        // created by render, not the button that render replaces.
        const answer=doc.querySelector<HTMLTextAreaElement>('#practiceAnswer');
        if(answer&&!answer.disabled){answer.focus({preventScroll:true});answer.scrollIntoView({block:'center'});}
        return;
      }
      try{commands.execute('learn.open',{route:'learn-path-rail'})}catch{}
      model=render();
      return;
    }
    const hostCommand=target?.closest?.('[data-foundation-command],[data-command]') as HTMLElement|null;
    const commandId=hostCommand?.getAttribute('data-foundation-command')||hostCommand?.getAttribute('data-command')||'';
    if(commandId.startsWith('learn.'))setTimeout(()=>{model=render()},0);
  },true);

  let observedCommittedRevision=structured.committedRevision;
  const observer=new MutationObserver(()=>{
    const work=doc.querySelector('[data-learn="work"]'),rail=doc.querySelector('#domainLeftRegion .lsr,[data-structure-pane="learn"]');
    const editor=doc.querySelector('#editorDocument');
    const projectionsStale=editor?syncProjectionGroups(editor):false;
    const revisionChanged=observedCommittedRevision!==structured.committedRevision;
    if(!work||!rail||projectionsStale||revisionChanged){
      observedCommittedRevision=structured.committedRevision;
      model=render();
      if(revisionChanged){workspace.refreshToolbar();refreshContext?.();}
    }
    renderActionInspectors();
  });
  if(doc.body)observer.observe(doc.body,{childList:true,subtree:true});
  // Selection changes are distinct from content edits; refresh only the thin
  // domain projection after the shared editor has processed its own event.
  doc.addEventListener('click',event=>{if((event.target as Element)?.closest?.('#blockList'))setTimeout(()=>{renderActionInspectors();},0);});
  doc.addEventListener('keyup',event=>{if((event.target as Element)?.closest?.('#blockList'))renderActionInspectors();});

  const previousPreferences=workspace.onPreferences;
  workspace.onPreferences=p=>{previousPreferences?.(p);model=render();refreshContext?.()};
  return {render,get model(){return model},locale:learnLocale(),dir:learnDir()};
}
