import {mountLibrarySurfacePresentation} from './presentation.js';
import {createLocalLibraryDocument,comparePersistedLibraryRevisions} from '../../adapters/library-working-source.js';
import {productText as T} from '../../foundation/global/preferences/language-policy.js';
const OWNER='LibraryDomainAdapter';
const hasCommand=(registry,id)=>registry?.commands instanceof Map&&registry.commands.has(id);
const register=(registry,id,label,run,available:(payload?:any)=>any=()=>true,owner=OWNER)=>{if(!hasCommand(registry,id))registry.register(id,owner,label,run,available);return id;};
const unavailable=(code,reason)=>({enabled:false,code,reason,availabilityOwner:OWNER});
export function bindLibrarySurface({commands,structured,libraryRuntime=null,workspace=null,analyticalCompareOwner=null,bottomOwner=null,bottomProvider=null,bottomRenderer=null,api=null}:{commands?:any;structured?:any;libraryRuntime?:any;workspace?:any;analyticalCompareOwner?:any;bottomOwner?:any;bottomProvider?:any;bottomRenderer?:any;api?:any}={}){
  if(!commands||!structured)throw Error('LIBRARY_SURFACE_BINDING_REQUIRED');
  if(structured.owner!==OWNER)throw Error('LIBRARY_CANONICAL_ADAPTER_REQUIRED');
  structured.assertCanonicalMutationOwner();structured.assertCanonicalTransactionOwner();structured.assertCanonicalClipboardOwner();structured.assertCanonicalActionDescriptorOwner();structured.assertCanonicalDragDropOwner();
  if(libraryRuntime&&libraryRuntime.structured!==structured)throw Error('LIBRARY_RUNTIME_STRUCTURED_IDENTITY_MISMATCH');
  const sourceAvailability=()=>{
    const bundle=structured.fixtureBundle?.();
    if(bundle?.selectionGate)return unavailable('LIBRARY_SELECTION_REQUIRES_RESELECTION',bundle.selectionGate.reason||'Select an existing Library document before editing');
    if(['UNAVAILABLE','ERROR'].includes(bundle?.providerState))return unavailable('LIBRARY_SOURCE_UNAVAILABLE',bundle.providerError||'Library source is not available');
    return libraryRuntime?.sourceAvailability?.()||true;
  };
  const admitted=availability=>{const source=sourceAvailability();return source===true||source?.enabled!==false?availability:source;};
  /* No canonical Library source runtime is bound => there is no published source to protect, so a
     local working revision is admitted through the canonical Structured transaction owner.
     With a runtime bound the successor-revision provider gate below is preserved (S08). */
  const localRevisionAvailability=payload=>{
    if(sourceAvailability()!==true&&sourceAvailability()?.enabled===false)return sourceAvailability();
    if(libraryRuntime)return libraryRuntime.canRevise?.()?true:unavailable('LIBRARY_REVISION_PROVIDER_UNAVAILABLE','Successor-revision provider is not bound; published content must not be overwritten');
    if(!payload||typeof payload.title!=='string')return unavailable('LIBRARY_REVISION_TITLE_REQUIRED','No canonical Library source runtime is bound; a local working revision requires an explicit title.');
    return admitted(structured.availability('document.updateTitle',payload));
  };
  const localRevision=payload=>{
    if(!payload||typeof payload.title!=='string')return {ok:false,status:'LIBRARY_REVISION_TITLE_REQUIRED',mutated:false,persisted:false};
    const document=structured.updateTitle(payload.title);
    return {ok:true,changed:true,status:'LOCAL_WORKING_REVISION_CREATED',owner:structured.transactionOwner.owner,transactionOwner:structured.transactionOwner.owner,document,canonicalMutation:false,canonicalSourceBound:false,persisted:false};
  };
  const client=structured.persistence?.client;
  const createDocument=async payload=>{
    if(libraryRuntime)return libraryRuntime.create(payload);
    const receipt=await createLocalLibraryDocument(client,payload);
    if(receipt.ok){workspace?.closeDialog?.();const blueprint=globalThis.CEPBlueprint;const opened=await blueprint?.switchKU?.(receipt.documentId);if(opened!==true)workspace?.status?.(T('حُفظ المستند. اختره من المكتبة لفتحه.','Document saved. Select it in Library to open it.'),'info');}
    else workspace?.status?.('code' in receipt?receipt.code:'LIBRARY_CREATE_FAILED','error');
    return receipt;
  };

  const escapeHistory=(value:any)=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  let historyToken=0,historyView:any={documentId:null,rows:[],left:null,right:null,catalog:null,comparison:null,status:'IDLE'};
  const renderHistory=()=>bottomRenderer?.();
  const openHistoryRegion=()=>{if(api?.state?.surface)api.state.surface.bottomTab='compare';bottomOwner?.selectTab?.('compare',{reason:'library-committed-revisions'});bottomOwner?.open?.(undefined,{reason:'library-committed-revisions',invoker:typeof document!=='undefined'?document.activeElement:null});renderHistory();};
  if(bottomProvider?.adapter===structured)bottomProvider.presentationContribution=projection=>{
    if(projection.documentId!==historyView.documentId)return null;
    const options=(chosen:string)=>historyView.rows.map(row=>`<option value="${escapeHistory(row.revisionId)}" ${row.revisionId===chosen?'selected':''}>${escapeHistory(row.revisionId)}</option>`).join('');
    const pending=historyView.status==='LOADING'||historyView.status==='COMPARING';
    const state=historyView.status==='ERROR'?T('تعذرت قراءة المراجعات المحفوظة. أعد المحاولة.','Saved revisions could not be read. Try again.'):pending?T('جارٍ قراءة المراجعات…','Reading revisions…'):historyView.comparison?.state==='EXACT'?T('المحتوى مطابق.','Content is identical.'):historyView.comparison?.state==='DIFFERENT'&&historyView.comparisonScope==='METADATA_ONLY'?T('المحتوى متطابق، لكن بيانات الوصف تختلف.','Document content is unchanged; metadata differs.'):historyView.comparison?.state==='DIFFERENT'?T('تغيّر محتوى المستند بين المراجعتين.','Document content changed between revisions.'):T('اختر مراجعتين محفوظتين للمقارنة.','Choose two saved revisions to compare.');
    const fields=historyView.comparison?.differences||[];
    const differences=fields.map(field=>`<details class="library-revision-difference"><summary>${escapeHistory(({title:T('العنوان','Title'),blocks:T('البلوكات','Blocks'),tags:T('الوسوم','Tags'),sources:T('المصادر','Sources'),provenance:T('المصدر والسياق','Provenance'),titleDirection:T('اتجاه العنوان','Title direction')}[field.path]||field.path))}</summary><div><b>${T('قبل','Before')}</b><pre dir="auto">${escapeHistory(typeof field.leftValue==='string'?field.leftValue:JSON.stringify(field.leftValue,null,2))}</pre></div><div><b>${T('بعد','After')}</b><pre dir="auto">${escapeHistory(typeof field.rightValue==='string'?field.rightValue:JSON.stringify(field.rightValue,null,2))}</pre></div></details>`).join('');
    return {compare:{summary:T('المراجعات المحفوظة','Saved revisions')+' · '+projection.documentId,html:`<section class="library-revision-history" data-library-revision-history><h3>${T('مقارنة مراجعات محفوظة','Compare saved revisions')}</h3><form data-library-revision-pair><label>${T('المراجعة الأولى','First revision')}<select name="leftRevision" dir="ltr">${options(historyView.left)}</select></label><label>${T('المراجعة الثانية','Second revision')}<select name="rightRevision" dir="ltr">${options(historyView.right)}</select></label><button class="btn" type="submit" ${pending||!historyView.rows.length?'disabled':''}>${T('مقارنة','Compare')}</button></form><p role="status" dir="auto">${escapeHistory(state)}</p>${differences}</section>`}};
  };
  const compareHistory=async payload=>{
    const documentId=structured.identity().id,token=++historyToken;
    historyView={...historyView,documentId,left:payload.leftRevision,right:payload.rightRevision,status:'COMPARING',comparison:null};renderHistory();
    const result=await comparePersistedLibraryRevisions(client,analyticalCompareOwner,{documentId,...payload,catalog:historyView.catalog?.documentId===documentId?historyView.catalog:null});
    if(token!==historyToken||structured.identity().id!==documentId)return {ok:false,code:'LIBRARY_HISTORY_SELECTION_CHANGED',mutated:false};
    historyView={...historyView,status:result.ok?'READY':'ERROR',comparison:result.ok?result.comparison:null,comparisonScope:result.ok?result.comparisonScope:null};openHistoryRegion();return result;
  };
  const showHistory=async()=>{
    const documentId=structured.identity().id,token=++historyToken;historyView={documentId,rows:[],catalog:null,comparison:null,status:'LOADING'};openHistoryRegion();
    let catalog;
    try{catalog=await client.listRevisions(documentId,{metadataOnly:true});}catch(error){
      if(token!==historyToken||structured.identity().id!==documentId)return {ok:false,code:'LIBRARY_HISTORY_SELECTION_CHANGED',mutated:false};
      historyView={...historyView,status:'ERROR'};renderHistory();
      return {ok:false,code:'LIBRARY_REVISION_PROVIDER_UNAVAILABLE',reason:String(error?.message||error),mutated:false};
    }
    if(token!==historyToken||structured.identity().id!==documentId)return {ok:false,code:'LIBRARY_HISTORY_SELECTION_CHANGED',mutated:false};
    const revisions=catalog?.revisions;
    if(catalog?.ok!==true||catalog.documentId!==documentId||!Array.isArray(revisions)||!revisions.length||revisions.some(row=>!row||typeof row.revisionId!=='string'||!row.revisionId.trim()||/^(latest|current|active|head)$/i.test(row.revisionId)||!/^[a-f0-9]{64}$/.test(row.digest))||new Set(revisions.map(row=>row.revisionId)).size!==revisions.length||!revisions.some(row=>row.revisionId===catalog.currentRevision)){historyView.status='ERROR';renderHistory();return {ok:false,code:'LIBRARY_REVISION_CATALOG_INVALID',mutated:false};}
    historyView={...historyView,rows:catalog.revisions,catalog,left:catalog.revisions.at(-1).revisionId,right:catalog.currentRevision,status:'READY'};renderHistory();return {ok:true,status:'LIBRARY_SAVED_HISTORY_OPEN',readOnly:true,mutated:false};
  };
  const historyAvailability=payload=>libraryRuntime?(libraryRuntime.canCompareRevisions?.(payload)?true:unavailable('LIBRARY_EXACT_REVISION_PAIR_REQUIRED','Two exact revision identities and a comparison provider are required')):typeof client?.listRevisions!=='function'||typeof client?.readRevision!=='function'||analyticalCompareOwner?.owner!=='AnalyticalCompareOwner'?unavailable('LIBRARY_REVISION_PROVIDER_UNAVAILABLE','Saved revision reader is unavailable'):payload?.leftRevision||payload?.rightRevision?typeof payload.leftRevision==='string'&&typeof payload.rightRevision==='string'&&payload.leftRevision.trim()&&payload.rightRevision.trim()&&![payload.leftRevision,payload.rightRevision].some(value=>/^(latest|current|active|head)$/i.test(value.trim()))?true:unavailable('LIBRARY_EXACT_REVISION_PAIR_REQUIRED','Choose two exact saved revisions'):true;
  if(typeof document!=='undefined')document.addEventListener?.('submit',event=>{const form=(event.target as Element)?.closest?.('[data-library-revision-pair]') as HTMLFormElement|null;if(!form)return;event.preventDefault();const pair=new FormData(form);void commands.execute('library.history',{leftRevision:String(pair.get('leftRevision')),rightRevision:String(pair.get('rightRevision'))});});
  let currentCreateIntent:{title:string;intentId:string}|null=null;
  const openCreateDialog=()=>{
    if(!workspace)return {ok:false,code:'LIBRARY_TITLE_REQUIRED'};
    workspace.dialog(T('إنشاء مستند عمل','Create working document'),`<form data-library-create-form><label for="libraryCreateTitle">${T('عنوان المستند','Document title')}</label><input id="libraryCreateTitle" name="title" dir="auto" required autocomplete="off"><p>${T('يُحفظ كمستند عمل محلي؛ ولا يغيّر أي محتوى منشور.','Saved as a local working document; published content remains separate.')}</p><button class="btn" type="submit">${T('إنشاء المستند','Create document')}</button><output data-library-create-result aria-live="polite"></output></form>`,{onMount:(root:HTMLElement)=>{
      const form=root.querySelector<HTMLFormElement>('[data-library-create-form]')!,input=form.querySelector<HTMLInputElement>('input')!,button=form.querySelector<HTMLButtonElement>('button')!;
      const storageKey='cep.library.local-create.intent.v1';
      form.onsubmit=async event=>{event.preventDefault();const title=input.value.trim();if(!title)return;
        let saved=currentCreateIntent;try{saved=saved||JSON.parse(sessionStorage.getItem(storageKey)||'null');}catch{}
        const intentId=saved?.title===title&&typeof saved.intentId==='string'?saved.intentId:crypto.randomUUID();
        currentCreateIntent={title,intentId};
        try{sessionStorage.setItem(storageKey,JSON.stringify({title,intentId}));}catch{}
        button.disabled=true;input.readOnly=true;
        try{const receipt=await createDocument({title,intentId});form.querySelector('output')!.textContent=receipt.ok?T('تم الحفظ.','Saved.'):T('تعذّر تأكيد الحفظ. أعد المحاولة بالعنوان نفسه.','Save could not be confirmed. Retry with the same title.');if(receipt.ok)try{sessionStorage.removeItem(storageKey);}catch{}}
        finally{button.disabled=false;input.readOnly=false;}
      };input.focus();
    }});
    return {ok:true,status:'LIBRARY_CREATE_DIALOG_OPEN',persisted:false};
  };
  const ids=[
    register(commands,'library.create',T('مستند جديد','New document'),payload=>payload?.title?createDocument(payload):openCreateDialog(),()=>libraryRuntime?admitted(libraryRuntime.canCreate?.()?true:unavailable('LIBRARY_CREATE_PROVIDER_UNAVAILABLE','Library collection provider is not bound')):client?true:unavailable('LIBRARY_CREATE_PROVIDER_UNAVAILABLE','Library collection provider is not bound')),
    register(commands,'library.insert','Insert structured block',payload=>({ok:true,status:'INSERTED',document:structured.insertBlock(payload.block,payload.index)}),payload=>admitted(structured.availability('document.insertBlock',payload))),
    register(commands,'library.save','Save Library document',payload=>structured.commit(payload),payload=>admitted(structured.availability('document.commit',payload))),
    register(commands,'library.revise','Create successor Library revision',payload=>libraryRuntime?(libraryRuntime.revise?.(payload)||{ok:false,status:'LIBRARY_REVISION_PROVIDER_UNAVAILABLE',mutated:false}):localRevision(payload),localRevisionAvailability),
    register(commands,'library.history','Compare exact Library revisions',payload=>libraryRuntime?libraryRuntime.compareRevisions(payload):payload?.leftRevision||payload?.rightRevision?compareHistory(payload):showHistory(),payload=>admitted(historyAvailability(payload)),'StructuredTransactionHistoryRecoveryOwner')
  ];
  workspace?.status?.(document.documentElement.lang==='en'?'Library':'المكتبة');
  const source=sourceAvailability();
  /* Library-local composition: tree state, pane identity, document masthead, corpus summary.
     Shared mechanics stay with the donor runtime; only grouping/hierarchy/emphasis are local. */
  let presentation=null;
  try{presentation=mountLibrarySurfacePresentation({structured,workspace})}catch(error){presentation={mounted:false,reason:String(error?.message||error)}}
  if(client&&workspace&&typeof document!=='undefined'){
    const button=document.createElement('button');button.type='button';button.className='btn';button.dataset.libraryCreate='true';button.textContent=T('مستند جديد','New document');button.onclick=()=>commands.execute('library.create');
    workspace.toolbarControl('library.create',button,()=>{button.textContent=T('مستند جديد','New document');button.disabled=commands.availability('library.create').enabled===false;});
    const historyButton=document.createElement('button');historyButton.type='button';historyButton.className='btn';historyButton.dataset.libraryHistory='true';historyButton.onclick=()=>{void commands.execute('library.history')};workspace.toolbarControl('library.history',historyButton,()=>{historyButton.textContent=T('مراجعات محفوظة','Saved revisions');historyButton.disabled=commands.availability('library.history').enabled===false;});
  }
  return {surface:'library',owner:structured.owner,transactionOwner:structured.transactionOwner.owner,commands:ids,sourceAvailability:source,persistence:structured.persistence?.descriptor?.()||{available:false,status:'UNCONFIGURED'},consumerTruth:structured.sourceBinding?.truth||structured.metadata?.consumerTruth||'UNBOUND',fixtureClaimed:false,presentation};
}
