import type {LearnAdapter} from '../../adapters/learn.js';
import type {CommandRegistry} from '../../foundation/models.js';
import type {SemanticCommandBus} from '../../foundation/global/commands.js';
import type {WorkspaceFoundation} from '../../foundation/workspace.js';
import {createLocalLearnSource} from '../../adapters/learn-working-source.js';
import {createLocalPersistenceClient} from '../../adapters/persistence/local-persistence-client.js';
import {mountLearnSurfaceComposition} from './composition.js';
import {t} from './i18n.js';
const OWNER='LearnDomainAdapter';
const hasCommand=(registry,id)=>registry?.commands instanceof Map&&registry.commands.has(id);
const register=(registry:CommandRegistry|SemanticCommandBus,id:string,label:string,run:(payload:any)=>unknown,available:(payload:any)=>unknown=()=>true)=>{if(!hasCommand(registry,id))Reflect.apply(registry.register,registry,[id,OWNER,label,run,available]);return id;};
const combineAvailability=(...rows)=>rows.find(row=>row?.enabled===false)||rows.find(row=>row?.enabled===true)||true;
export function bindLearnSurface({commands,learn,structured,workspace=null,refreshContext=null}:{commands?:CommandRegistry|SemanticCommandBus;learn?:LearnAdapter;structured?:ReturnType<LearnAdapter['createStructuredAdapter']>;workspace?:WorkspaceFoundation|null;refreshContext?:(()=>void)|null}={}){
  if(!commands||!learn||!structured)throw Error('LEARN_SURFACE_BINDING_REQUIRED');
  if(structured.owner!=='LearnAdapter'&&structured.owner!==OWNER)throw Error('LEARN_CANONICAL_ADAPTER_REQUIRED');
  structured.assertCanonicalMutationOwner();structured.assertCanonicalTransactionOwner();
  const localCreateClient=createLocalPersistenceClient();
  const ids=[
    register(commands,'learn.createLocalActivity',t('commandCreateLocal'),async payload=>{const receipt=await createLocalLearnSource(localCreateClient,payload);if(receipt.ok){const target=new URL(location.href);target.searchParams.set('sourceDocumentId',receipt.documentId);location.assign(target.href);}else workspace?.status?.(receipt.code,'error');return receipt;},payload=>String(payload?.title||'').trim()?true:'LEARN_LOCAL_TITLE_REQUIRED'),
    register(commands,'learn.open',t('commandOpen'),()=>{const receipt=learn.openActivity();if(learn.sourceRevisionAvailability().enabled===false){const url=new URL(location.href);url.searchParams.set('sourceDocumentId',learn.source.document.id);for(const key of ['sourceNoteId','sourceBlockId'])url.searchParams.delete(key);void (workspace?.api as any)?.resolveUnsavedDeparture?.(()=>location.assign(url.href));}else document.querySelector<HTMLElement>('#blockList')?.scrollIntoView({block:'start'});return receipt;},()=>learn.sourceAvailability()),
    register(commands,'learn.edit',t('commandEdit'),payload=>({ok:true,status:'LEARNING_DOCUMENT_EDITED',document:structured.updateBlock(payload.blockId,payload.patch),masteryWrite:false}),payload=>combineAvailability(learn.editability(),structured.availability('document.updateBlock',payload))),
    register(commands,'learn.practice',t('commandPractice'),payload=>{if(payload?.action==='submit')return {ok:true,status:'PRACTICE_SUBMITTED',attempt:learn.submit(payload.answer),masteryWrite:false};const attempt=learn.start();return attempt&&'ok' in attempt&&attempt.ok===false?{...attempt,masteryWrite:false}:{ok:true,status:'PRACTICE_STARTED',attempt,masteryWrite:false};},()=>learn.practiceAvailability()),
    register(commands,'learn.saveProgress',t('commandSaveProgress'),async()=>{const receipt=await learn.saveWorking();composition?.render?.();refreshContext?.();workspace?.status?.(receipt.ok&&receipt.persisted?(globalThis.document?.documentElement?.lang==='ar'?'حُفظ التقدم المحلي':'Local progress saved'):receipt.status||receipt.code,receipt.ok&&receipt.persisted?'info':'error');return receipt;},()=>learn.sourceAvailable&&!!learn.persistence||'LEARN_WORKING_PROVIDER_UNAVAILABLE'),
    register(commands,'learn.review',t('commandReview'),payload=>learn.review(payload||{}),()=>learn.reviewAvailability())
  ];
  let composition=null;
  if(workspace&&typeof document!=='undefined'){
    try{composition=mountLearnSurfaceComposition({learn,structured,workspace,commands,refreshContext})}catch(error){workspace.status?.(`${t('surfaceStatusCompositionUnavailable')} · ${String(error?.message||error)}`,'error')}
  }
  if(!learn.sourceAvailable&&typeof document!=='undefined'){const host=document.querySelector('#editorDocument');const form=document.createElement('form');form.dataset.learnLocalAuthoring='';form.innerHTML=`<p data-learn-local-heading>${t('commandCreateLocal')}</p><label><span data-learn-local-label>${t('localActivityTitle')}</span><input data-learn-local-title dir="auto" required></label><button class="btn" type="submit" data-learn-local-create>${t('commandCreateLocal')}</button><output data-learn-local-result aria-live="polite"></output>`;const createButton=form.querySelector<HTMLButtonElement>('[data-learn-local-create]')!;
    let currentCreateIntent:{title:string;intentId:string}|null=null;
    form.onsubmit=async event=>{
      event.preventDefault();
      const title=form.querySelector<HTMLInputElement>('[data-learn-local-title]')?.value||'';
      // One stable intent across retries and refreshes. New title starts a distinct operation.
      const storageKey='cep.learn.local-create.intent.v1';
      let saved:any=currentCreateIntent;
      try{saved=saved||JSON.parse(sessionStorage.getItem(storageKey)||'null');}catch{}
      const intentId=saved?.title===title.trim()&&typeof saved?.intentId==='string'?saved.intentId:globalThis.crypto.randomUUID();
      currentCreateIntent={title:title.trim(),intentId};
      try{sessionStorage.setItem(storageKey,JSON.stringify({title:title.trim(),intentId}));}catch{}
      createButton.disabled=true;
      try{
        const receipt=await commands.execute('learn.createLocalActivity',{title,intentId});
        form.querySelector('[data-learn-local-result]')!.textContent=receipt.code||receipt.classification||'';
        if(receipt.ok===true)try{sessionStorage.removeItem(storageKey);}catch{}
      }catch(error){form.querySelector('[data-learn-local-result]')!.textContent=String(error?.message||error);}
      finally{createButton.disabled=false;}
    };host?.prepend(form);}
  // Historical attempts remain read-only; missing revision association sets are
  // carried only after typed target validation by the existing Learn owner.
  if(learn.sourceAvailable&&learn.persistence&&!learn.referenceHistoryHydrated){
    learn.referenceHydrationPending=!learn.workingSnapshotRestored;
    void (async()=>{
      try{
        const revisions=await learn.persistence!.client.listRevisions(learn.source.document.id,{metadataOnly:true});
        if(revisions?.ok!==true||!Array.isArray(revisions.revisions))throw Error('LEARN_HISTORY_REVISION_CATALOG_UNAVAILABLE');
        await learn.loadPreviousRevisionAttempts(revisions.revisions.map((row:any)=>row?.revisionId),id=>learn.persistence!.read(id),createLocalPersistenceClient());
      }catch{learn.historyReadback={status:'UNAVAILABLE',revisionsChecked:0,revisionsWithAttempts:0,unavailable:1};}
      finally{learn.referenceHydrationPending=false;}
      composition?.render?.();
    })();
  }
  return {surface:'learn',owner:OWNER,sourceOwner:structured.owner,transactionOwner:structured.transactionOwner.owner,commands:ids,masteryWrite:false,labRuntimeCreated:false,consumerTruth:structured.sourceBinding?.truth||'UNBOUND',fixtureClaimed:false,sourceStatus:t(learn.sourceAvailable?'surfaceStatusSourceBound':'surfaceStatusSourceUnavailable'),sourceAvailability:learn.sourceAvailable?'AVAILABLE':'UNAVAILABLE',composition};
}
