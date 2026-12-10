/* CONFIGURATION SURFACE RUNTIME — owns the surface's view state, semantic revision commands and
 * the presentation governor that keeps the composed surface in place.
 *
 * Architecture: SHARED MECHANICS (SemanticCommandBus, WorkspaceFoundation regions/toolbar, shared
 * dialog) + SURFACE-SPECIFIC COMPOSITION (revision workspace) + SURFACE-SPECIFIC PRESENTATION
 * (this file + presentation.ts). The shared W05 mount renders a generic typed-collection stage;
 * the governor re-asserts the surface-owned composition whenever shared code rewrites a host, so
 * the surface never degrades into the generic workbench and never fights a re-render loop.
 */

import {SemanticCommandBus} from '../../foundation/global/commands.js';
import {PREFERENCE_DEFINITIONS} from '../../foundation/global/preferences/schema.js';
import {applyDocumentShellLanguage,resolveActiveLocale,resolveActiveDirection} from '../../foundation/global/preferences/language-policy.js';
import {
  projectDraftChanges,summarizeDraft,CONFIGURATION_DOMAINS,DRAFT_OPERATIONAL_PROPOSALS,
  REVISION_TABS,preferenceValidationToken,type DraftChange,type DraftSummary,type RevisionTab
} from './revision-model.js';
import {
  injectConfigurationStyle,renderCenter,renderLeft,renderRight,localizeToolbar,toolbarLabelFor,bannerCopy,
  TOOLBAR_COMMANDS,initialViewState,BASE_REVISION,DRAFT_REVISION,NEXT_REVISION,type RenderContext,type ObservationView
} from './presentation.js';

type Locale='ar'|'en';
const OWNER='ConfigurationRevisionOwner';
const $=(selector:string)=>typeof document==='undefined'?null:document.querySelector<HTMLElement>(selector);
const coerceToPreferenceType=(key:string,value:string)=>{
  const definition=(PREFERENCE_DEFINITIONS as any)[key];
  if(!definition)return value;
  if(typeof definition.safeDefault==='boolean')return value==='true';
  if(typeof definition.safeDefault==='number')return Number(value);
  return value;
};
const localeNow=():Locale=>(typeof document!=='undefined'&&document.documentElement.lang==='en')?'en':'ar';

let activeRuntime:any=null;

export function createConfigurationRevisionRuntime({adapter,commands}:{adapter:any;commands:SemanticCommandBus}){
  const id=`w05-configuration-${Math.random().toString(36).slice(2,9)}`;
  const view=initialViewState();
  const validatedKeys=new Set<string>();
  const dismissed=new Set<string>();
  let lastReceipt:string|null=null;
  let receiptKind:'ok'|'warning'|'error'='warning';
  let publishing=false;
  let pendingPreferenceWrite:null|{keys:string[];values:Record<string,any>}=null;
  let saving=false;
  let renderedLocale:Locale|null=null;
  let renderedDir:string|null=null;
  let discardGuard:null|string=null;
  let toolbarSignature='';
  let pending=false;
  let governorPending=false;
  let observerInstalled=false;

  const preferences=()=>{
    const owner=(globalThis as any).CEPFoundation?.preferences;
    return owner&&typeof owner.resolve==='function'?owner:null;
  };
  const workspace=()=>(globalThis as any).CEPFoundation?.workspace||null;

  const allChanges=():DraftChange[]=>projectDraftChanges({preferences:preferences(),adapter,validatedKeys})
    .filter(change=>!dismissed.has(change.key));
  const liveChanges=()=>allChanges().filter(change=>change.kind!=='NO_OP');
  const summary=():DraftSummary=>summarizeDraft(allChanges());
  const observations=():ObservationView[]=>{
    try{return adapter.rows().map((row:any)=>({key:row.key,presentVersion:row.presentVersion,redactedValue:row.redactedValue,source:row.source,observedAt:row.observedAt,restartRequired:row.restartRequired,state:row.state}))}
    catch{return []}
  };
  const values=()=>{
    const map:Record<string,string>={};
    const owner=preferences();
    for(const domain of CONFIGURATION_DOMAINS){
      if(domain.kind!=='preference')continue;
      for(const key of domain.keys){
        if(owner){const resolved=owner.resolve(key);map[key]=String(resolved.preferredValue)}
        else{const definition=(PREFERENCE_DEFINITIONS as any)[key];map[key]=String(definition?.safeDefault??'—')}
      }
    }
    for(const row of observations())map[row.key]=row.redactedValue;
    return map;
  };
  const validatedCount=()=>liveChanges().filter(change=>change.state==='VALIDATED').length;
  const authorityParked=()=>liveChanges().filter(change=>change.scope==='operational').length;
  const readiness=()=>{
    const total=summary().total;
    if(!total)return 0;
    return Math.min(100,Math.round(100*(validatedCount()+authorityParked())/total));
  };
  const context=():RenderContext=>({
    locale:localeNow(),changes:allChanges(),summary:summary(),view,values:values(),observations:observations(),
    readiness:readiness(),validatedCount:validatedCount(),lastReceipt,receiptKind,
    storageStatus:adapter.workingPersistenceBinding?.needsPreservation?.()?'UNSAVED_DRAFT':lastReceipt==='WORKING_DRAFT_SAVED'?'SAVED_WITH_READBACK':'UNVERIFIED',
    applicableKeys:CONFIGURATION_DOMAINS.flatMap(d=>d.kind==='preference'?d.keys:[]).filter(key=>{try{return !!preferences()?.isApplicable(key)}catch{return false}})
  });

  /* ── semantic commands (canonical bus) ── */
  const log=(kind:string,text:{ar:string;en:string})=>{
    const now=new Date();
    view.log=[...view.log,{at:`${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`,kind,text}];
  };
  const applyShell=()=>{const owner=preferences();if(owner)applyDocumentShellLanguage(owner)};
  const requestRender=()=>{if(pending)return;pending=true;queueMicrotask(()=>{pending=false;try{renderAll()}catch(error){console.warn('[W05-CONFIGURATION] render failed',error)}})};

  /** The actual destructive step. Reached only after shared-dialog confirmation. */
  const markReceipt=(code:string,kind:'ok'|'warning'|'error')=>{lastReceipt=code;receiptKind=kind;requestRender();};
  const runDiscard=()=>{
    if(pendingPreferenceWrite)return {ok:false,code:'PREFERENCES_RETRY_OR_RECONCILE_REQUIRED'};
    const result=adapter.discardWorkingProposals();
    if(!result.ok){markReceipt(result.code,'error');return result;}
    dismissed.clear();validatedKeys.clear();
    adapter.workingPersistenceBinding?.changed?.();
    markReceipt('WORKING_PROPOSALS_DISCARDED','ok');
    log('CHANGES_DISCARDED',{ar:'أُلغيت مقترحات المسودة فقط — دون تغيير القيم المحفوظة أو الحالة التشغيلية',en:'Only working proposals discarded — saved preferences and operational values were not changed'});
    return {ok:true,code:'CHANGES_DISCARDED',removed:result.removed,liveConfigMutation:false,factoryReset:false};
  };

  const actions={
    stagePreference(key:string,rawValue:string){
      const owner=preferences();if(!owner)return {ok:false,code:'PREFERENCES_OWNER_UNAVAILABLE'};
      const domain=CONFIGURATION_DOMAINS.find(d=>d.id===view.selectedDomain);
      if(!domain||domain.kind!=='preference'||!domain.keys.includes(key))return {ok:false,code:'CONFIG_PREFERENCE_SCOPE_REJECTED'};
      if(!owner.isApplicable(key))return {ok:false,code:'PREFERENCE_NOT_APPLICABLE_IN_CURRENT_CONTEXT'};
      if(pendingPreferenceWrite)return {ok:false,code:'PREFERENCES_RETRY_OR_RECONCILE_REQUIRED'};
      try{
        const definition=(PREFERENCE_DEFINITIONS as any)[key];
        const typed=coerceToPreferenceType(key,rawValue);
        if(typeof definition.safeDefault==='boolean'&&!['true','false'].includes(rawValue))throw Error('INVALID_BOOLEAN');
        if(typeof definition.safeDefault==='number'&&(rawValue.trim()===''||!Number.isFinite(typed)))throw Error('INVALID_NUMBER');
        owner.validate(key,typed);
        const base=owner.resolve(key);
        if(!['default','global'].includes(base.sourceScope))throw Error('CANONICAL_SETTINGS_SCOPE_REQUIRED');
        const proposed=adapter.setPreferenceProposal(key,String(typed),String(base.preferredValue),String(base.sourceScope||'default'));
        validatedKeys.clear();adapter.workingPersistenceBinding?.changed?.();
        markReceipt('PREFERENCE_STAGED_UNSAVED','warning');
        log('PREFERENCE_STAGED',{ar:'سُجّل تغيير في المسودة دون تعديل التفضيلات المحفوظة',en:'Preference change staged; stored preferences unchanged'});
        return {ok:true,code:'PREFERENCE_STAGED',proposal:proposed,persisted:false,operationalApplied:false};
      }catch(error){const code=String((error as any)?.message||error);markReceipt(code,'error');return {ok:false,code};}
    },
    unstagePreference(key:string){
      if(pendingPreferenceWrite)return {ok:false,code:'PREFERENCES_RETRY_OR_RECONCILE_REQUIRED'};
      const result=adapter.resetPreferenceProposal(key);if(result.ok){validatedKeys.clear();adapter.workingPersistenceBinding?.changed?.();markReceipt('PREFERENCE_DRAFT_DISCARDED','ok');}return result;
    },
    async saveDraft(){
      const binding=adapter.workingPersistenceBinding;
      if(!binding?.save)return {ok:false,code:'DRAFT_PROVIDER_UNAVAILABLE',persisted:false,published:false};
      if(saving)return {ok:false,code:'DRAFT_SAVE_IN_PROGRESS',persisted:false};
      saving=true;
      try{
        const captured=JSON.stringify(adapter.workingState());
        const receipt=await binding.save();
        const saved=receipt?.ok===true&&receipt?.persisted===true&&receipt?.readback===true&&JSON.stringify(adapter.workingState())===captured;
        markReceipt(saved?'WORKING_DRAFT_SAVED':String(receipt?.code||'DRAFT_WRITE_UNCONFIRMED'),saved?'ok':'error');
        return {...receipt,ok:saved,persisted:saved,workingStateRetained:!saved,published:false,operationalApplied:false,formalTransition:false};
      }catch(error){const code=String((error as any)?.message||error);markReceipt(code,'error');return {ok:false,code,persisted:false,workingStateRetained:true,published:false};}
      finally{saving=false;requestRender();}
    },
    validate(){
      const owner=preferences();if(!owner){markReceipt('PREFERENCES_OWNER_UNAVAILABLE','error');return {ok:false,code:'PREFERENCES_OWNER_UNAVAILABLE'};}
      let operationalOk=0,operationalInvalid=0,preferenceOk=0,preferenceInvalid=0;
      validatedKeys.clear();
      for(const entry of (adapter.diagnosticProjection?.().proposals||[])){
        if(dismissed.has(entry.key))continue;
        try{const proposal=adapter.validate(entry.key);if(proposal?.state==='VALIDATED')operationalOk++;else operationalInvalid++;}catch{operationalInvalid++;}
      }
      for(const change of allChanges()){
        if(change.scope!=='preference'||change.kind==='NO_OP')continue;
        try{
          if(change.state==='INVALID')throw Error(change.reason);
          const typed=coerceToPreferenceType(change.key,change.to);
          if(typeof (PREFERENCE_DEFINITIONS as any)[change.key].safeDefault==='boolean'&&!['true','false'].includes(change.to))throw Error('INVALID_BOOLEAN');
          if(!owner.isApplicable(change.key))throw Error('PREFERENCE_NOT_APPLICABLE_IN_CURRENT_CONTEXT');
          owner.validate(change.key,typed);
          const resolved=owner.resolve(change.key);
          if(!['default','global'].includes(resolved.sourceScope))throw Error('CANONICAL_SETTINGS_SCOPE_REQUIRED');
          if(String(resolved.preferredValue)!==change.from||resolved.sourceScope!==change.sourceScope)throw Error('PREFERENCE_SOURCE_CHANGED');
          validatedKeys.add(preferenceValidationToken(change));preferenceOk++;
        }catch{preferenceInvalid++;}
      }
      const total=summary().total;
      const code=preferenceInvalid||operationalInvalid?'VALIDATED_WITH_FINDINGS':'VALIDATED';
      markReceipt(code,preferenceInvalid?'error':'warning');
      log('REVISION_VALIDATED',{ar:`جرى فحص ${preferenceOk} تفضيلات و${operationalOk} مقترحات تشغيلية دون تطبيق`,en:`Checked ${preferenceOk} preferences and ${operationalOk} operational proposals without applying`});
      return {ok:preferenceInvalid===0,code,validatedPreference:preferenceOk,preferenceInvalid,operationalOk,operationalInvalid,total,operationalApplied:false};
    },
    compare(){view.tab='diff';return {ok:true,code:'DIFF_OPENED',tab:'diff'}},
    async publish(){
      const owner=preferences();
      if(!owner)return {ok:false,code:'PREFERENCES_OWNER_UNAVAILABLE'};
      if(publishing)return {ok:false,code:'PUBLISH_IN_PROGRESS'};
      const retry=pendingPreferenceWrite;
      const entries=allChanges().filter(change=>change.scope==='preference'&&change.kind!=='NO_OP');
      if(!retry&&!entries.length)return {ok:false,code:'NO_PUBLISHABLE_PREFERENCES'};
      if(!retry&&entries.some(change=>change.state!=='VALIDATED'||!validatedKeys.has(preferenceValidationToken(change))))return {ok:false,code:'VALIDATION_REQUIRED'};
      const batch:Record<string,any>={};
      if(retry){
        for(const key of retry.keys){
          const proposal=adapter.preferenceProposals.find((p:any)=>p.key===key);
          if(!proposal||String(proposal.proposedValue)!==String(retry.values[key])||String(owner.resolve(key).preferredValue)!==String(retry.values[key])){
            markReceipt('PREFERENCES_RETRY_SOURCE_CONFLICT','error');return {ok:false,code:'PREFERENCES_RETRY_SOURCE_CONFLICT'};
          }
        }
        Object.assign(batch,retry.values);
      }else{
        for(const change of entries){
          const resolved=owner.resolve(change.key);
          if(String(resolved.preferredValue)!==change.from||resolved.sourceScope!==change.sourceScope){validatedKeys.clear();markReceipt('PREFERENCE_SOURCE_CHANGED','error');return {ok:false,code:'PREFERENCE_SOURCE_CHANGED'};}
          if(!['default','global'].includes(resolved.sourceScope)){markReceipt('CANONICAL_SETTINGS_SCOPE_REQUIRED','error');return {ok:false,code:'CANONICAL_SETTINGS_SCOPE_REQUIRED'};}
          if(!owner.isApplicable(change.key))return {ok:false,code:'PREFERENCE_NOT_APPLICABLE_IN_CURRENT_CONTEXT'};
          batch[change.key]=coerceToPreferenceType(change.key,change.to);
          owner.validate(change.key,batch[change.key]);
        }
      }
      const keys=Object.keys(batch);
      publishing=true;
      try{
        // Only the canonical owner writes persisted preferences. On failure its in-memory
        // state is dirty, so retain a bound retry rather than publishing an invented ACK.
        pendingPreferenceWrite={keys,values:{...batch}};
        const write=retry?owner.save():owner.setMany(batch,'global');
        const receipt=write?.pending?await write.pending:write;
        const durable=receipt?.ok===true&&receipt?.durable===true&&owner.storageStatus?.().durable===true&&!owner.needsPreservation?.();
        if(!durable){
          markReceipt(String(receipt?.code||'PREFERENCES_SAVE_UNCONFIRMED'),'error');
          return {ok:false,code:String(receipt?.code||'PREFERENCES_SAVE_UNCONFIRMED'),persisted:false,dirty:true,workingStateRetained:true,operationalApplied:false,providerReceipt:receipt};
        }
        pendingPreferenceWrite=null;
        const unchanged=keys.every(key=>adapter.preferenceProposals.some((draft:any)=>draft.key===key&&String(draft.proposedValue)===String(batch[key])));
        if(!unchanged){
          markReceipt('PREFERENCES_DURABLE_NEWER_DRAFT_RETAINED','warning');
          return {ok:false,code:'PREFERENCES_DURABLE_NEWER_DRAFT_RETAINED',persisted:true,workingStateRetained:true,operationalApplied:false};
        }
        for(const key of keys)adapter.resetPreferenceProposal(key);
        validatedKeys.clear();
        adapter.workingPersistenceBinding?.changed?.();
        (globalThis as any).CEPFoundation?.workspace?.applyPreferences?.();applyShell();
        let cleanup:any=null;
        if(adapter.workingPersistenceBinding?.save){
          try{cleanup=await adapter.workingPersistenceBinding.save();}
          catch(error){cleanup={ok:false,code:'DRAFT_CLEANUP_SAVE_FAILED',reason:String(error)};}
        }
        const draftClean=cleanup?.ok===true&&cleanup?.persisted===true&&cleanup?.readback===true;
        const code=draftClean?'PREFERENCES_PUBLISHED_WITH_READBACK':'PREFERENCES_DURABLE_DRAFT_CLEANUP_UNCONFIRMED';
        markReceipt(code,draftClean?'ok':'warning');
        log('REVISION_PUBLISHED',{ar:'حُفظت التفضيلات دون تطبيق إعداد تشغيلي؛ وحالة حفظ المسودة مذكورة بصورة مستقلة',en:'Preferences persisted without operational application; draft cleanup has an independent storage result'});
        return {ok:true,code,persisted:true,workingDraftSaved:draftClean,draftCleanupReceipt:cleanup,applied:keys,operationalApplied:false,authorityPending:authorityParked()};
      }catch(error){const code=String((error as any)?.message||error);markReceipt('PREFERENCES_SAVE_FAILED','error');return {ok:false,code:'PREFERENCES_SAVE_FAILED',reason:code,persisted:false,workingStateRetained:true,operationalApplied:false};}
      finally{publishing=false;requestRender();}
    },
    discard(){
      const live=liveChanges();
      if(live.length&&discardGuard!=='confirmed'){
        const ws=workspace();
        if(ws&&typeof ws.dialog==='function'){
          const locale=localeNow();
          try{
            const title=locale==='ar'?'إلغاء تغييرات المسودة':'Discard draft changes';
            const body=`<p>${locale==='ar'
              ?`سيُزال ${live.length} تغييرًا من ${DRAFT_REVISION}. لا يُعاد ضبط أي إعداد تشغيلي ولا أي تفضيل منشور — الإلغاء يمسّ المسودة فقط.`
              :`${live.length} change(s) will be removed from ${DRAFT_REVISION}. No operational configuration and no published preference is reset — discarding touches the draft only.`}</p>`
              +`<div class="dialogfoot"><button type="button" class="btn" data-cfg-discard-cancel>${locale==='ar'?'تراجع':'Cancel'}</button>`
              +`<button type="button" class="btn" data-cfg-discard-confirm>${locale==='ar'?'إلغاء التغييرات':'Discard changes'}</button></div>`;
            ws.dialog(title,body,{onMount:(backdrop)=>{
              backdrop.querySelector('[data-cfg-discard-cancel]')?.addEventListener('click',event=>{event.preventDefault();ws.closeDialog('discard-cancelled')});
              backdrop.querySelector('[data-cfg-discard-confirm]')?.addEventListener('click',event=>{
                event.preventDefault();
                ws.closeDialog('discard-confirmed');
                discardGuard='confirmed';
                const result=actions.discard();
                discardGuard=null;
                ws.status?.(locale==='ar'?'أُلغيت تغييرات المسودة — لا تفضيل ولا إعداد تشغيلي أُعيد ضبطه':'Draft changes discarded — no preference or operational configuration was reset','info');
                requestRender();
                return result;
              });
            }});
            return {ok:false,code:'CONFIRMATION_REQUIRED',pendingChanges:live.length,destructive:true};
          }catch(error){/* fall through to the unguarded path if the shared dialog is unavailable */}
        }
      }
      return runDiscard();
    },
    selectDomain(domainId:string){if(!CONFIGURATION_DOMAINS.some(domain=>domain.id===domainId))return false;view.selectedDomain=domainId;return true},
    setTab(tab:RevisionTab){if(!REVISION_TABS.includes(tab))return false;view.tab=tab;return true},
    setFilter(filter:'all'|'preference'|'operational'){view.filter=filter;return true},
    setQuery(query:string){view.query=String(query||'');return true},
    gotoLog(){view.tab='log';return true}
  };

  const register=()=>{
    const def=(id:string,label:string,run:()=>any,available:()=>boolean|string)=>{
      try{Reflect.apply(commands.registerCommand,commands,[id,OWNER,label,()=>{const result=run();requestRender();if(result&&typeof result.then==='function')return result.then((value:any)=>{requestRender();return value;});return result},available])}catch{/* already registered */}
    };
    def('configuration.saveDraft','Save draft',actions.saveDraft,()=>adapter.workingPersistenceBinding?.save&&!saving?true:'DRAFT_PROVIDER_UNAVAILABLE_OR_BUSY');
    def('configuration.validateRevision','Validate revision',actions.validate,()=>liveChanges().length?true:'No draft changes to validate');
    def('configuration.compare','Compare revisions',actions.compare,()=>true);
    def('configuration.publish','Publish revision',actions.publish,()=>publishing?'Publication pending':pendingPreferenceWrite?true:allChanges().some(change=>change.scope==='preference'&&change.kind!=='NO_OP')&&allChanges().filter(change=>change.scope==='preference'&&change.kind!=='NO_OP').every(change=>change.state==='VALIDATED')?true:'Validate publishable preference changes first');
    def('configuration.discardRevision','Discard changes',actions.discard,()=>liveChanges().length?true:'No draft changes to discard');
  };
  register();

  /* ── rendering ── */
  const mark=(host:Element|null)=>{
    const element=host?.firstElementChild||null;
    if(!element)return false;
    element.setAttribute('data-w05-owned','configuration');
    (element as any).__w05Runtime=id;
    return true;
  };
  const owned=(host:Element|null)=>{
    const element=host?.firstElementChild||null;
    return Boolean(element&&element.getAttribute('data-w05-owned')==='configuration'&&(element as any).__w05Runtime===id);
  };
  const ensureStyle=()=>{try{injectConfigurationStyle()}catch{}};

  const toolbarNeedsWork=(ctx:RenderContext)=>{
    const host=$('#domainToolbar');
    if(!host)return true;
    const nodes=[...host.querySelectorAll('[data-foundation-command]')] as HTMLElement[];
    for(const command of TOOLBAR_COMMANDS){
      const node=nodes.find(item=>item.dataset.foundationCommand===command);
      if(!node)return true;
      const label=toolbarLabelFor(command,ctx.locale);
      if(label&&node.textContent!==label)return true;
    }
    return false;
  };
  const ensureToolbar=(ws:any,ctx:RenderContext)=>{
    const host=$('#domainToolbar');
    if(!host)return;
    /* Re-render the toolbar only when its command set is foreign or when the draft state that the
       enable/disable depends on has changed. Re-rendering on every check would un-localise the
       labels, which mutates the DOM, which re-runs the governor — an infinite loop. */
    const signature=`${ctx.locale}|${ctx.validatedCount}|${ctx.summary.total}|${ctx.summary.publishable}|${view.selectedDomain}`;
    if(signature!==toolbarSignature||toolbarNeedsWork(ctx)){
      try{ws.toolbar([...TOOLBAR_COMMANDS],{contextProvider:()=>({surface:'configuration',revision:DRAFT_REVISION,domain:view.selectedDomain})})}catch{}
      toolbarSignature=signature;
    }
    localizeToolbar(host,ctx.locale);
  };
  const ensureBanner=(ctx:RenderContext)=>{
    const copy=bannerCopy(ctx.locale);
    const title=$('#topBanner .title');
    if(title&&title.textContent!==copy.title)title.textContent=copy.title;
    const lock=$('#topBanner .lock span');
    if(lock&&lock.textContent!==copy.detail)lock.textContent=copy.detail;
    const badge=$('#topBanner .badge');
    if(badge&&badge.textContent!==copy.badge)badge.textContent=copy.badge;
  };

  const bindCenter=(ctx:RenderContext)=>{
    const stage=$('#foundationStage');
    if(!stage)return;
    stage.querySelectorAll('[data-cfg-domain]').forEach(node=>node.addEventListener('click',event=>{
      event.preventDefault();
      if(actions.selectDomain((node as HTMLElement).dataset.cfgDomain||'')){view.selectedPreferenceKey=CONFIGURATION_DOMAINS.find(d=>d.id===view.selectedDomain)?.keys[0]||'';renderAll();}
    }));
    stage.querySelectorAll('[data-cfg-tab]').forEach(node=>node.addEventListener('click',event=>{
      event.preventDefault();
      if(actions.setTab(((node as HTMLElement).dataset.cfgTab||'diff') as RevisionTab))renderCenterOnly();
    }));
    const editor=stage.querySelector('[data-cfg-edit]') as HTMLFormElement|null;
    editor?.querySelector('[data-cfg-key]')?.addEventListener('change',event=>{
      const key=(event.target as HTMLSelectElement).value;
      if(CONFIGURATION_DOMAINS.find(d=>d.id===view.selectedDomain)?.keys.includes(key)){view.selectedPreferenceKey=key;renderCenterOnly();}
    });
    editor?.addEventListener('submit',event=>{event.preventDefault();const key=(editor.querySelector('[data-cfg-key]') as HTMLSelectElement)?.value;const value=(editor.querySelector('[data-cfg-value]') as HTMLInputElement)?.value;actions.stagePreference(key,value);renderAll();});
    editor?.querySelector('[data-cfg-unstage]')?.addEventListener('click',event=>{event.preventDefault();const key=(editor.querySelector('[data-cfg-key]') as HTMLSelectElement)?.value;actions.unstagePreference(key);renderAll();});
    stage.querySelectorAll('[data-cfg-goto]').forEach(node=>node.addEventListener('click',event=>{
      event.preventDefault();
      if(actions.gotoLog())renderCenterOnly();
    }));
    const filter=stage.querySelector('[data-cfg-filter]') as HTMLSelectElement|null;
    filter?.addEventListener('change',event=>{
      event.preventDefault();
      actions.setFilter(((event.target as HTMLSelectElement).value||'all') as any);
      renderCenterOnly();
    });
    const search=stage.querySelector('[data-cfg-search]') as HTMLInputElement|null;
    search?.addEventListener('input',event=>{
      actions.setQuery((event.target as HTMLInputElement).value);
      renderCenterOnly();
      const next=($('#foundationStage') as HTMLElement|null)?.querySelector('[data-cfg-search]') as HTMLInputElement|null;
      if(next){next.focus();try{next.setSelectionRange(next.value.length,next.value.length)}catch{}}
    });
  };

  const renderCenterOnly=()=>{
    const stage=$('#foundationStage');
    const ws=workspace();
    if(!stage||!ws||stage.dataset.m0Composition!=='configuration')return false;
    ensureStyle();
    const ctx=context();
    stage.classList.add('cfg-stage');
    stage.innerHTML=renderCenter(ctx);
    mark(stage);
    renderedLocale=ctx.locale;renderedDir=(globalThis as any).document?.documentElement?.dir||'';
    bindCenter(ctx);
    return true;
  };

  const renderAll=()=>{
    const stage=$('#foundationStage');
    const ws=workspace();
    if(!stage||!ws||stage.dataset.m0Composition!=='configuration')return false;
    ensureStyle();
    const ctx=context();
    stage.classList.add('cfg-stage');
    stage.innerHTML=renderCenter(ctx);
    mark(stage);
    const leftLabel=ctx.locale==='ar'?'الإعداد التشغيلي':'Configuration';
    const rightLabel=ctx.locale==='ar'?'مسودة الإصدار':'Revision draft';
    try{mark(ws.region('LEFT',{html:renderLeft(ctx),label:leftLabel}))}catch(error){console.warn('[W05-CONFIGURATION] left region failed',error)}
    try{mark(ws.region('RIGHT',{html:renderRight(ctx),label:rightLabel}))}catch(error){console.warn('[W05-CONFIGURATION] right region failed',error)}
    ensureToolbar(ws,ctx);
    ensureBanner(ctx);
    renderedLocale=ctx.locale;
    renderedDir=(globalThis as any).document?.documentElement?.dir||'';
    bindCenter(ctx);
    bindLeft();
    return true;
  };
  const bindLeft=()=>{
    const host=$('#domainLeftRegion');
    host?.querySelectorAll('[data-cfg-domain]').forEach(node=>node.addEventListener('click',event=>{
      event.preventDefault();
      if(actions.selectDomain((node as HTMLElement).dataset.cfgDomain||'')){view.selectedPreferenceKey=CONFIGURATION_DOMAINS.find(d=>d.id===view.selectedDomain)?.keys[0]||'';renderAll();}
    }));
  };

  const isStale=()=>{
    const ws=workspace();
    if(!ws)return false;
    const stage=$('#foundationStage');
    if(!stage||stage.dataset.m0Composition!=='configuration')return false;
    if(!owned(stage))return true;
    if(!owned($('#domainLeftRegion')))return true;
    if(!owned($('#domainContext')))return true;
    const locale=localeNow();
    if(renderedLocale!==locale)return true;
    const dir=(globalThis as any).document?.documentElement?.dir||'';
    if(renderedDir!==dir)return true;
    if(toolbarNeedsWork(context()))return true;
    return false;
  };
  /** Diagnostic breakdown used by the burst guard and by evidence. */
  const staleBreakdown=()=>{
    const stage=$('#foundationStage');
    return {stageOwned:!!owned(stage),leftOwned:!!owned($('#domainLeftRegion')),rightOwned:!!owned($('#domainContext')),
      composition:stage?.dataset?.m0Composition||null,renderedLocale,renderedLocaleNow:localeNow(),
      renderedDir,dirNow:(globalThis as any).document?.documentElement?.dir||'',
      toolbarNeedsWork:toolbarNeedsWork(context()),signature:toolbarSignature};
  };
  /* Burst guard: a governor that re-renders on every mutation would starve the event loop
     (microtask chains never yield). Cap consecutive renders inside one macrotask turn; when the
     cap trips, stop, record WHY the surface still looked stale, and let the loop recover. */
  let burst=0,burstReset:any=null,suspended=false;
  const spendBudget=()=>{
    burst+=1;
    if(!burstReset)burstReset=setTimeout(()=>{burst=0;burstReset=null},300);
    if(burst<=16)return true;
    suspended=true;
    const breakdown=staleBreakdown();
    (globalThis as any).__w05Governor={suspended:true,burst,breakdown,at:new Date().toISOString()};
    console.warn('[W05-CONFIGURATION] governor burst guard',JSON.stringify(breakdown));
    setTimeout(()=>{suspended=false;burst=0},2000);
    return false;
  };
  const run=()=>{
    if(activeRuntime!==self)return;
    if(suspended)return;
    try{
      if(!isStale()){burst=0;return}
      if(!spendBudget())return;
      renderAll();
    }catch(error){console.warn('[W05-CONFIGURATION] governor pass failed',error)}
  };
  const self={id};
  const schedule=()=>{if(governorPending)return;governorPending=true;queueMicrotask(()=>{governorPending=false;run()})};

  const installGovernor=()=>{
    if(typeof document==='undefined'||observerInstalled)return;
    observerInstalled=true;
    activeRuntime=self;
    try{
      const observer=new MutationObserver(schedule);
      observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['lang','dir','data-m0-composition']});
    }catch{}
    setTimeout(run,0);setTimeout(run,150);setTimeout(run,450);
    try{run()}catch{}
  };

  const runtime={
    id,view,actions,
    get changes(){return allChanges()},
    get summary(){return summary()},
    context,renderAll,installGovernor,
    preferenceAuthority:()=>{const owner=preferences();return owner?{locale:resolveActiveLocale(owner),direction:resolveActiveDirection(owner)}:null}
  };
  return runtime;
}
