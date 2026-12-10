/** Learn owns local activity declarations; the existing structured provider owns storage. */
export async function readPersistedLearnSource(client,documentId=null){
 if(!documentId)return null;
 let receipt;
 try{receipt=await client.readDocument(documentId);}catch{return null;}
 const declared=describePersistedLearnSource(receipt,documentId);if(declared)return declared;
 // Historical stored materials remain readable without inventing assessment
 // declarations or promoting their source to canonical learning authority.
 const catalog=await client.listDocuments();
 const row=catalog?.ok&&(catalog.documents||[]).find(row=>row.document_id===documentId&&row.source_kind==='learn');
 if(!row||receipt?.ok!==true||receipt.document?.id!==documentId||receipt.revisionId!==receipt.document.revision||!Array.isArray(receipt.document.blocks))return null;
 // A real locally stored Learn document is authorable through its existing CAS
 // provider. Absence of an assessment declaration is not a read-only permission.
 // Explicit immutable/read-only declarations still constrain the shared editor.
 const editable=receipt.document.readOnly!==true&&receipt.document.immutable!==true&&receipt.document.learningActivity?.editable!==false;
 return {activity:{id:documentId,title:receipt.document.title,revision:receipt.revisionId,kind:'STORED_MATERIAL',editable,prerequisiteState:'NOT_APPLICABLE'},document:receipt.document,truth:'STORED_PROVIDER_MATERIAL',classification:'STORED_LEARNING_MATERIAL',providerRef:{providerId:'CepSqlitePersistenceProvider',documentId,revisionId:receipt.revisionId,sourceKind:row.source_kind,externalAssessment:false}};
}
/** An omitted route may choose real stored content; an invalid explicit ID never falls back. */
export async function readInitialLearnSource(client,documentId=null){
 if(documentId)return readPersistedLearnSource(client,documentId);
 try{
  const catalog=await client.listDocuments();if(catalog?.ok!==true)return null;
  const materials=(catalog.documents||[]).filter(row=>row.source_kind==='learn').sort((a,b)=>String(b.updated_at||'').localeCompare(String(a.updated_at||''))||String(a.document_id).localeCompare(String(b.document_id)));
  for(const row of materials){
   const source=await readPersistedLearnSource(client,row.document_id);if(source)return source;
  }
 }catch{}
 return null;
}
/** Synchronous read-side admission shared with internal consumers of committed Learn sources. */
export function describePersistedLearnSource(receipt:any,documentId:string){
 if(receipt?.ok!==true||!receipt.document||receipt.document.id!==documentId)return null;
 const document=receipt.document,declaration=document.learningActivity;
 if(!declaration?.id||declaration.id!==document.id||typeof document.revision!=='string'||!document.revision||receipt.revisionId!==document.revision||typeof document.title!=='string'||typeof declaration.revision!=='string'||!declaration.revision||declaration.kind!=='LOCAL_PRACTICE'||document.provenance?.classification!=='LOCAL_WORKING_LEARNING_SOURCE'||document.provenance?.canonicalSourceAdmitted!==false||document.provenance?.externalAssessment!==false)return null;
 // The immutable creation declaration is not the current title/revision after a
 // Structured save. Bind local practice to the exact committed source revision,
 // retaining historical attempts under their old activity revision.
 const activity={...declaration,title:document.title,revision:document.revision};
 return {activity,document,truth:'LOCAL_AUTHORING_ONLY',classification:'LOCAL_WORKING_LEARNING_SOURCE',providerRef:{providerId:'CepSqlitePersistenceProvider',documentId:document.id,revisionId:receipt.revisionId,externalAssessment:false}};
}
/** Creation identity is an operation identity, not a title or an unverified ACK. */
type LearnCreateOperation={document: any; pending?: Promise<any>};
const perClientOperations=new WeakMap<object,Map<string,LearnCreateOperation>>();
const validIntent=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const exactDocumentToken=(value:any):string=>JSON.stringify((function sorted(x:any):any{return x&&typeof x==='object'?Array.isArray(x)?x.map(sorted):Object.fromEntries(Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>[k,sorted(x[k])])):x;})(value));
const operationsFor=(client:object)=>{let entries=perClientOperations.get(client);if(!entries){entries=new Map();perClientOperations.set(client,entries);}return entries;};

export async function createLocalLearnSource(client,{title,intentId}:{title?:string;intentId?:string}={}){
 const normalizedTitle=String(title||'').trim();
 if(!normalizedTitle)return {ok:false,code:'LEARN_LOCAL_TITLE_REQUIRED'};
 if(intentId!==undefined&&!validIntent.test(String(intentId)))return {ok:false,code:'LEARN_CREATE_INTENT_ID_INVALID'};
 if(!client||typeof client!=='object')return {ok:false,code:'LEARN_WORKING_PROVIDER_UNAVAILABLE'};
 const explicit=intentId!==undefined;
 const operations=operationsFor(client),key=explicit?`intent:${String(intentId).toLowerCase()}`:`legacy:${normalizedTitle}`;
 let op=operations.get(key);
 if(op&&op.document.title!==normalizedTitle)return {ok:false,code:'LEARN_CREATE_INTENT_TITLE_CONFLICT'};
 if(!op){
  const id=`learn-local-${explicit?String(intentId).toLowerCase():globalThis.crypto.randomUUID()}`;
  const document={id,revision:'local-r1',title:normalizedTitle,tags:[],blocks:[{id:id+'-p1',type:'paragraph',html:'',dir:'auto'}],learningActivity:{id,revision:'local-r1',title:normalizedTitle,kind:'LOCAL_PRACTICE',editable:true,prerequisiteState:'NOT_APPLICABLE'},provenance:{classification:'LOCAL_WORKING_LEARNING_SOURCE',truth:'LOCAL_AUTHORING_ONLY',canonicalSourceAdmitted:false,externalAssessment:false}};
  op={document};operations.set(key,op);
 }
 if(op.pending)return op.pending;
 const chosen=op;
 const action=(async()=>{
  // An explicit intent has deterministic identity across restarts and separate clients.
  // Always inspect existing committed truth before a bootstrap: a late retry must never
  // replace or mislabel a user's subsequent Structured edits as the original seed.
  let existing:any;
  try{existing=await client.readDocument(chosen.document.id);}catch{existing=null;}
  if(existing?.ok===true){
   const d=existing.document,expected=chosen.document;
   const sameOrigin=d?.id===expected.id&&existing.revisionId===d?.revision&&
    d.learningActivity?.id===expected.id&&d.learningActivity?.kind==='LOCAL_PRACTICE'&&
    d.learningActivity?.title===expected.title&&
    d.provenance?.classification==='LOCAL_WORKING_LEARNING_SOURCE'&&
    d.provenance?.canonicalSourceAdmitted===false&&d.provenance?.externalAssessment===false&&
    Array.isArray(d.blocks)&&typeof d.title==='string';
   if(!sameOrigin)return {ok:false,persisted:false,code:'LEARN_CREATE_INTENT_EXISTING_SOURCE_CONFLICT',documentId:expected.id,retrySameIntent:false};
   operations.delete(key);
   return {ok:true,persisted:true,readback:true,reconciled:true,existing:true,idempotentReplay:true,currentContentPreserved:true,documentId:expected.id,revision:existing.revisionId,classification:'LOCAL_WORKING_LEARNING_SOURCE',masteryWrite:false,externalAssessment:false};
  }
  let receipt:any;
  try{receipt=await client.bootstrap(chosen.document,{domainKind:'learn',surface:'learn',sourceKind:'learn',provenance:chosen.document.provenance});}
  catch(error){receipt={ok:false,code:'LEARN_BOOTSTRAP_UNKNOWN_OUTCOME',reason:String(error?.message||error)};}
  let observed:any;
  try{observed=await client.readDocument(chosen.document.id);}
  catch(error){observed={ok:false,code:'LEARN_READBACK_UNAVAILABLE',reason:String(error?.message||error)};}
  const actual=observed?.document,expected=chosen.document;
  const verified=observed?.ok===true&&actual?.id===expected.id&&
   observed.revisionId===expected.revision&&actual.revision===expected.revision&&
   actual.title===expected.title&&actual.learningActivity?.id===expected.learningActivity.id&&
   actual.learningActivity?.revision===expected.learningActivity.revision&&
   actual.learningActivity?.title===expected.learningActivity.title&&
   actual.learningActivity?.kind==='LOCAL_PRACTICE'&&
   actual.provenance?.classification==='LOCAL_WORKING_LEARNING_SOURCE'&&
   actual.provenance?.canonicalSourceAdmitted===false&&actual.provenance?.externalAssessment===false&&
   Array.isArray(actual.blocks)&&actual.blocks[0]?.id===expected.blocks[0].id&&
   exactDocumentToken(actual)===exactDocumentToken(expected);
  if(!verified){
    // A competing Structured edit may commit between the initial read and the
    // bootstrap ACK. The canonical provider's bootstrap is non-destructive on
    // an existing document; preserve the later revision instead of overwriting.
    const advanced=observed?.ok===true&&actual?.id===expected.id&&observed.revisionId===actual.revision&&
      actual.learningActivity?.id===expected.id&&actual.learningActivity?.kind==='LOCAL_PRACTICE'&&
      actual.learningActivity?.title===expected.title&&actual.learningActivity?.revision===expected.revision&&
      actual.provenance?.classification==='LOCAL_WORKING_LEARNING_SOURCE'&&
      actual.provenance?.canonicalSourceAdmitted===false&&actual.provenance?.externalAssessment===false&&
      typeof actual.title==='string'&&Array.isArray(actual.blocks);
    if(advanced){operations.delete(key);return {ok:true,persisted:true,readback:true,reconciled:true,existing:true,idempotentReplay:true,currentContentPreserved:true,documentId:expected.id,revision:observed.revisionId,classification:'LOCAL_WORKING_LEARNING_SOURCE',masteryWrite:false,externalAssessment:false};}
    return {ok:false,persisted:false,code:'LEARN_LOCAL_CREATE_READBACK_UNVERIFIED',documentId:expected.id,retrySameIntent:true,bootstrapCode:receipt?.code||null,readbackCode:observed?.code||null};
  }
  operations.delete(key);
  return {ok:true,persisted:true,readback:true,reconciled:receipt?.ok!==true,documentId:expected.id,revision:observed.revisionId,classification:'LOCAL_WORKING_LEARNING_SOURCE',masteryWrite:false,externalAssessment:false};
 })();
 chosen.pending=action;
 try{return await action;}finally{if(chosen.pending===action)chosen.pending=undefined;}
}
