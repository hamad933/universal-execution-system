import {cloneStructuredValue as clone,StructuredDocumentDomainAdapter} from '../foundation/structured.js';
import {bindCrossDocumentHistory} from './structured-cross-history.js';
import {projectStructuredCheckpoint} from '../foundation/structured/block-content-patch.js';
import {tableIdentities} from '../foundation/structured/table.js';
import {collectStructuredCutRoots} from '../foundation/structured/clipboard-placement.js';
import {CELL_CUT_BEFORE,CELL_CUT_RESULT,readCellCutIdentity,clearCellClipboard,moveCellClipboard,cellClipboardTable,rebaseCellCutBefore} from '../foundation/structured/cell-clipboard.js';
import {verifyStoredDocumentDigest,stringifyDeepJson,losslessJson} from '../foundation/structured/json-text.js';

const seedLabel=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const learnDocument={
  id:'learn-document-trust-boundaries',revision:'learn-rev-1',title:'دفتر التعلّم · حدود الثقة',tags:['Learning','Editable draft'],
  blocks:[
    {id:'learn-h1',type:'h2',html:'حدود الثقة والتحقق'},
    {id:'learn-p1',type:'paragraph',html:'اشرح أين تنتقل البيانات من نطاق غير موثوق إلى نطاق موثوق، ثم اربط الضابط الأمني بموضع التحقق.'},
    {id:'learn-callout-1',type:'callout',html:'هذا مستند تعلّم مستقل؛ لا يحتاج إلى حالة بحث المكتبة أو شجرة <bdi dir="ltr">KU</bdi>.'}
  ]
};

export function structuredConsumerSeed(surface,libraryBundle=null){
  if(surface==='library'){if(!libraryBundle)throw Error('LIBRARY_FIXTURE_BUNDLE_REQUIRED');const id=libraryBundle.initialDocumentId||Object.keys(libraryBundle.FIXTURES)[0];return clone(libraryBundle.FIXTURES[id])}
  if(surface==='learn')return clone(learnDocument);
  return {id:`structured-${surface}-document`,revision:'foundation-rev-1',title:`${surface} · empty Structured scaffold — no domain document bound`,tags:['Scaffold','No domain content bound'],blocks:[{id:`${surface}-placeholder`,type:'callout',html:`Empty Structured scaffold for <bdi dir="ltr">${seedLabel(surface)}</bdi> — this host holds no <bdi dir="ltr">${seedLabel(surface)}</bdi> product content. It is a composition placeholder, not a real <bdi dir="ltr">${seedLabel(surface)}</bdi> document: no identity, structure, records or facts are asserted here. Real content appears only when a bound <bdi dir="ltr">${seedLabel(surface)}</bdi> domain source supplies it.`}]};
}

// Restore editable content only. The current canonical identity, revision,
// provenance and authority metadata are never replaced by a stored snapshot.
export function applyStoredStructuredContent(working,stored){
  if(working.id!==stored?.id||typeof stored.title!=='string'||!Array.isArray(stored.blocks))throw Error('STORED_STRUCTURED_CONTENT_INVALID');
  if(Object.hasOwn(stored,'titleDirection')&&!['auto','rtl','ltr'].includes(stored.titleDirection))throw Error('STORED_TITLE_DIRECTION_INVALID');
  working.title=stored.title;
  if(Object.hasOwn(stored,'titleDirection'))working.titleDirection=stored.titleDirection;else delete working.titleDirection;
  working.blocks=clone(stored.blocks);
}

const CUT_RECOVERY_PREFIX='cep.structured.cut.before.v1:',MOVE_RESULT_PREFIX='cep.structured.cut.result.v1:';
const cutWireDigest=async wire=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(wire))),b=>b.toString(16).padStart(2,'0')).join('');
function cutRecoveryIdentity(reason,prefix=CUT_RECOVERY_PREFIX){
  if(typeof reason!=='string'||!reason.startsWith(prefix))return null;
  try{const value=JSON.parse(reason.slice(prefix.length));if(!/^[a-f0-9-]{36}$/i.test(value.token)||!Array.isArray(value.roots)||!value.roots.length||value.roots.some(id=>typeof id!=='string'||!id)||new Set(value.roots).size!==value.roots.length)return null;return value;}catch{return null;}
}
const PERSISTENCE_BINDINGS=new WeakMap();
const TRANSFER_CUSTODY=new Map(),TRANSFER_SOURCE_OWNERS=new Map();
export function isBoundStructuredPersistence(adapter){return PERSISTENCE_BINDINGS.get(adapter)===adapter?.transactionOwner?.saveBoundary;}

export function bindStructuredPersistence(adapter,persistenceClient,{onReceipt=null,autosaveDelayMs=350,autosavePreference=null,recoveryPreference=null}={}){
  if(!adapter||!persistenceClient)return {available:false,reason:'PERSISTENCE_CLIENT_UNAVAILABLE'};
  // The provider's indexed custody is authoritative. A shared synchronous
  // projection protects already-mounted source history in this browser.
  const custodyKey=persistenceClient.baseUrl||persistenceClient;
  if(!TRANSFER_CUSTODY.has(custodyKey))TRANSFER_CUSTODY.set(custodyKey,new Map());
  const custody=TRANSFER_CUSTODY.get(custodyKey),coordinatedHistory=bindCrossDocumentHistory(adapter,persistenceClient,custody),transferPending=coordinatedHistory.pending;
  if(!TRANSFER_SOURCE_OWNERS.has(custodyKey))TRANSFER_SOURCE_OWNERS.set(custodyKey,new Map());
  const sourceOwners=TRANSFER_SOURCE_OWNERS.get(custodyKey);
  const rememberCut=(documentId,token)=>sourceOwners.set(documentId,{token,owner:new WeakRef(adapter)});
  const refreshCustody=async documentId=>{
    if(typeof persistenceClient.request!=='function')return false;
    try{const reply=await persistenceClient.request('GET','/v1/persistence/transfer-custody?'+new URLSearchParams({documentId}));
      if(reply?.ok===true&&reply.documentId===documentId&&Array.isArray(reply.lockedIds)){custody.set(documentId,new Set(reply.lockedIds));coordinatedHistory.remember(reply.coordinatedHistory);return true;}
    }catch{}
    return false;
  };
  const custodyGuard=document=>{
    if(transferPending.has(document.id))return 'STRUCTURED_MOVE_IN_FLIGHT';
    const locked=custody.get(document.id);if(!locked?.size)return null;
    const pending=[...document.blocks];
    while(pending.length){const block=pending.pop();if(locked.has(block.id)||tableIdentities(block).some(id=>locked.has(id)))return 'STRUCTURED_TRANSFER_IDENTITY_OWNED_ELSEWHERE';for(const child of block.children||[])pending.push(child);}
    return null;
  };
  adapter.transactionOwner.bindTransferCustodyGuard(custodyGuard);
  // Load only this active document's metadata, never historical bodies.
  void refreshCustody(adapter.identity().id);
  const operationReceipt=(operation,receipt={},extra={})=>({...(receipt&&typeof receipt==='object'?receipt:{ok:false,status:'INVALID_PROVIDER_RECEIPT'}),...extra,operation});
  const scopedReceipts=new Map();
  Object.defineProperty(adapter,'persistenceReceipts',{configurable:true,get:()=>scopedReceipts.get(adapter.identity().id)});
  const recordBoundary=receipt=>{
    const documentId=receipt.documentId??adapter.identity().id;
    const records=scopedReceipts.get(documentId)??{};
    records[receipt.operation]=structuredClone(receipt);scopedReceipts.set(documentId,records);
    return receipt;
  };
  const notify=receipt=>{recordBoundary(receipt);try{if(!receipt.documentId||receipt.documentId===adapter.identity().id)onReceipt?.(receipt)}catch{}return receipt};
  const unavailable=(operation,status)=>notify(operationReceipt(operation,{ok:false,status,code:status},{attempted:false,persisted:false,durableCommit:false}));
  const autosaveContext=reason=>({baseRevisionId:adapter.committedRevision,workingRevision:adapter.workingRevision,dirty:adapter.dirty,reason,semanticOwner:adapter.transactionOwner.owner});
  const checkpointContext=(context,snapshot)=>{
    if(persistenceClient.acceptsStructuredCheckpointInput!==true)return context;
    const base=adapter.transactionOwner.readonlyCommittedSnapshot(snapshot.id);
    const checkpoint=projectStructuredCheckpoint(base,snapshot);
    return checkpoint?{...context,checkpoint}:context;
  };
  const explicitSave=(snapshot,context)=>{
    if(typeof persistenceClient.explicitSave!=='function')return unavailable('EXPLICIT_SAVE','PERSISTENCE_PROVIDER_UNAVAILABLE');
    const documentId=snapshot.id;
    const failed=error=>recordBoundary(operationReceipt('EXPLICIT_SAVE',{ok:false,documentId,status:'EXPLICIT_SAVE_FAILED',code:error?.code||'EXPLICIT_SAVE_FAILED',reason:String(error?.message||error)},{attempted:true,persisted:false,durableCommit:false}));
    const cutRequestId=adapter.clipboardOwner.cutCommitRequestId(context);
    const current=adapter.transactionOwner.descriptor(documentId);
    const unchanged=!cutRequestId&&current.dirty===false&&current.workingRevision===context.workingRevision&&current.committedRevision===context.expectedRevision&&typeof persistenceClient.confirmUnchangedSave==='function'&&persistenceClient.requiresCommittedBaseline?.(documentId,context.expectedRevision)===false;
    let result;try{result=unchanged?persistenceClient.confirmUnchangedSave(documentId,context.expectedRevision):persistenceClient.explicitSave(snapshot,cutRequestId?{...context,requestId:cutRequestId}:context)}catch(error){return failed(error);}
    return Promise.resolve(result).then(receipt=>{const mismatch=receipt?.currentSaveMatch===false||receipt?.historicalReplay===true||receipt?.reconciliationRequired===true;const durable=receipt?.ok===true&&!mismatch&&(receipt?.persisted===true||receipt?.committed===true);return recordBoundary(operationReceipt('EXPLICIT_SAVE',{...receipt,documentId,ok:durable,persisted:durable,...(mismatch?{code:'SAVE_CURRENT_IDENTITY_MISMATCH',status:'SAVE_CURRENT_IDENTITY_MISMATCH',reconciliationRequired:true}:{})},{attempted:true,durableCommit:durable}));},failed);
  };
  (explicitSave                                                                                           ).requiresCommittedBaseline=(id,revision)=>persistenceClient.requiresCommittedBaseline?.(id,revision)!==false;
  (explicitSave                                                              ).acceptsImmutableSnapshots=persistenceClient.acceptsImmutableSnapshots===true;
  (explicitSave                                                             ).acceptsBlockContentPatch=persistenceClient.acceptsBlockContentPatch===true;
  adapter.transactionOwner.saveBoundary=explicitSave;PERSISTENCE_BINDINGS.set(adapter,explicitSave);
  // Draft recovery and a durable autosave are distinct operations. Automatic
  // saving uses the same revision-fenced commit/readback boundary as Save.
  const saveStates=new Map(),departureProofs=new Map();
  const stateFor=documentId=>{
    if(!saveStates.has(documentId))saveStates.set(documentId,{status:'clean',documentId,receipt:null,failedRevision:null});
    return saveStates.get(documentId);
  };
  const automaticCommits=new Map();
  const commitAutomatically=({documentId=adapter.identity().id,reason='autosave'}={})=>{
    if(automaticCommits.has(documentId))return automaticCommits.get(documentId);
    const saveState=stateFor(documentId);
    const work=Promise.resolve().then(async()=>{
      let receipt;
      const enabled=()=>typeof autosavePreference!=='function'||autosavePreference()===true;
      const retainNewerEdit=()=>{
        const canSave=enabled();
        if(canSave)scheduleAutosave({enabled:true,reason:'edit-during-save',documentId});
        saveState.status=canSave?'pending':'autosaveOff';
        return notify({ok:false,persisted:false,durableCommit:false,status:canSave?'AUTOSAVE_PENDING_NEWER_EDIT':'AUTOSAVE_DISABLED_NEWER_EDIT_RETAINED',operation:'AUTOSAVE_COMMIT',documentId,saveState:saveState.status,draftRetained:true,previouslyCommittedRevision:receipt?.committedRevision??receipt?.revision??null});
      };
      for(let pass=0;pass<8;pass++){
        const projection=adapter.transactionOwner.projection(documentId);
        if(!projection.descriptor.dirty){
          saveState.status=saveState.receipt?.persisted===true?'persisted':'clean';
          notify({operation:'SAVE_STATUS',documentId,saveState:saveState.status==='persisted'?'saved':saveState.status,persisted:saveState.status==='persisted'});
          return receipt?.persisted===true?receipt:{ok:true,persisted:true,status:'CLEAN',documentId};
        }
        if(!enabled())return retainNewerEdit();
        const workingRevision=projection.descriptor.workingRevision;
        if(saveState.failedRevision===workingRevision)return saveState.receipt;
        saveState.status='saving';notify({operation:'SAVE_STATUS',documentId,saveState:'saving',persisted:false});
        try{receipt=await adapter.commit({documentId,expectedWorkingRevision:workingRevision,reason,automatic:true});}
        catch(error){receipt={ok:false,documentId,code:error?.code||'AUTOSAVE_FAILED',reason:String(error?.message||error)};}
        if(!receipt.ok&&receipt.status==='SAVE_IN_FLIGHT'){
          await adapter.transactionOwner.pendingCommit(documentId);continue;
        }
        saveState.receipt=receipt;
        if(!receipt.ok){saveState.failedRevision=workingRevision;saveState.status=/CONFLICT|STALE|MISMATCH/.test(JSON.stringify(receipt))?'conflict':/TIMEOUT/.test(JSON.stringify(receipt))?'ambiguous':'failed';return notify({...receipt,documentId,operation:'AUTOSAVE_COMMIT',saveState:saveState.status});}
        saveState.failedRevision=null;
        if(!adapter.transactionOwner.projection(documentId).descriptor.dirty){saveState.status='persisted';return notify({...receipt,documentId,operation:'AUTOSAVE_COMMIT',saveState:'persisted'});}
      }
      return retainNewerEdit();
    }).finally(()=>automaticCommits.delete(documentId));
    automaticCommits.set(documentId,work);return work;
  };
  const scheduledAutosaves=new Map();
  let lastAutosave=Promise.resolve(operationReceipt('AUTOSAVE_DRAFT_ONLY',{ok:true,status:'NOT_SCHEDULED'},{attempted:false,persisted:false,durableCommit:false})),lastRecovery=Promise.resolve(operationReceipt('RECOVERY_POINT_ONLY',{ok:true,status:'NOT_CAPTURED'},{attempted:false,persisted:false,durableCommit:false}));
  const autosave=async({enabled,reason='working-change'}                                  ={})=>{
    if(enabled!==true)return unavailable('AUTOSAVE_DRAFT_ONLY','AUTOSAVE_DISABLED');
    if(typeof persistenceClient.autosave!=='function')return unavailable('AUTOSAVE_DRAFT_ONLY','PERSISTENCE_PROVIDER_UNAVAILABLE');
    let receipt;
    try{
      const snapshot=persistenceClient.acceptsImmutableSnapshots===true?adapter.transactionOwner.readonlySnapshot():adapter.snapshot();
      receipt=await persistenceClient.autosave(snapshot,checkpointContext(autosaveContext(reason),snapshot));
    }catch(error){receipt={ok:false,status:'AUTOSAVE_FAILED',code:error?.code||'AUTOSAVE_FAILED',reason:String(error?.message||error)}}
    return notify(operationReceipt('AUTOSAVE_DRAFT_ONLY',receipt,{attempted:true,persisted:false,durableCommit:false,draftStored:receipt?.ok===true&&receipt?.operation==='AUTOSAVE_DRAFT_ONLY'}));
  };
  // Coalesce within one document only. Switching editor documents must not
  // cancel another document's only scheduled durable save or reset its deadline.
  const cancelScheduledAutosave=(status,documentId=null)=>{
    let cancelled=false;
    for(const [id,pending] of scheduledAutosaves){
      if(documentId!==null&&id!==documentId)continue;
      clearTimeout(pending.timer);scheduledAutosaves.delete(id);cancelled=true;
      pending.resolve(operationReceipt('AUTOSAVE_DRAFT_ONLY',{ok:false,status},{attempted:false,persisted:false,durableCommit:false}));
    }
    return cancelled;
  };
  const runScheduledAutosave=pending=>{
    if(scheduledAutosaves.get(pending.documentId)===pending){clearTimeout(pending.timer);scheduledAutosaves.delete(pending.documentId);}
    if(typeof autosavePreference==='function'&&autosavePreference()!==true){
      pending.resolve(operationReceipt('AUTOSAVE_DRAFT_ONLY',{ok:false,status:'AUTOSAVE_DISABLED',documentId:pending.documentId},{attempted:false,persisted:false,durableCommit:false}));
      return pending.promise;
    }
    const work=commitAutomatically(pending);
    work.then(pending.resolve,error=>pending.resolve(operationReceipt('AUTOSAVE_COMMIT',{ok:false,code:error?.code||'AUTOSAVE_FAILED',reason:String(error?.message||error)},{attempted:true,persisted:false,durableCommit:false})));
    return pending.promise;
  };
  const scheduleAutosave=({enabled,reason='working-change',delayMs=autosaveDelayMs,documentId=adapter.identity().id}                                                                     ={})=>{
    const saveState=stateFor(documentId);
    if(enabled!==true){cancelScheduledAutosave('AUTOSAVE_DISABLED');saveState.status='autosaveOff';notify({operation:'SAVE_STATUS',documentId,saveState:'autosaveOff',persisted:false});lastAutosave=Promise.resolve(unavailable('AUTOSAVE_DRAFT_ONLY','AUTOSAVE_DISABLED'));return {ok:false,status:'AUTOSAVE_DISABLED',operation:'AUTOSAVE_DRAFT_ONLY',attempted:false}}
    const started=scheduledAutosaves.get(documentId)?.started||Date.now();
    cancelScheduledAutosave('AUTOSAVE_SUPERSEDED',documentId);
    let resolve;const promise=new Promise                                     (done=>{resolve=done}),pending={resolve,promise,reason,documentId,started,timer:null};lastAutosave=promise;scheduledAutosaves.set(documentId,pending);
    saveState.status=automaticCommits.has(documentId)?'saving':'pending';notify({operation:'SAVE_STATUS',documentId,saveState:saveState.status,persisted:false});
    pending.timer=setTimeout(()=>{if(scheduledAutosaves.get(documentId)===pending)void runScheduledAutosave(pending);},Math.max(0,Math.min(Number(delayMs)||0,3000-(Date.now()-started))));
    return {ok:true,status:'AUTOSAVE_SCHEDULED',operation:'AUTOSAVE_COMMIT',attempted:false,delayMs:Math.max(0,Number(delayMs)||0)};
  };
  const flushAutosave=async()=>{
    const canCommit=typeof autosavePreference!=='function'||autosavePreference()===true;
    const recoverAfterSave=[...recoverySchedules.keys()];
    for(const [documentId,pending] of recoverySchedules){clearTimeout(pending.timer);recoverySchedules.delete(documentId);}
    if(!canCommit)cancelScheduledAutosave('AUTOSAVE_DISABLED');
    let failedSave=null;const failedDocuments=new Set();
    for(const pending of [...scheduledAutosaves.values()]){if(scheduledAutosaves.get(pending.documentId)!==pending)continue;const receipt=await runScheduledAutosave(pending);if(!receipt?.ok){failedSave??=receipt;failedDocuments.add(pending.documentId);}}
    const inFlight=await Promise.all([...automaticCommits.entries()].map(async ([documentId,work])=>({documentId,receipt:await work})));for(const {documentId,receipt} of inFlight)if(!receipt?.ok){failedSave??=receipt;failedDocuments.add(documentId);}
    if(canCommit)for(const [documentId] of adapter.transactionOwner.documents)if(!failedDocuments.has(documentId)&&adapter.transactionOwner.projection(documentId).descriptor.dirty){const receipt=await commitAutomatically({documentId,reason:'departure-flush'});if(!receipt?.ok){failedSave??=receipt;failedDocuments.add(documentId);}}
    for(const documentId of recoverAfterSave)await captureAutomaticRecovery(documentId,'departure-flush');
    await Promise.all([...automaticRecoveries.values()].map(entry=>entry.promise));await lastRecovery;
    // A document visited earlier can acquire a newer edit while another save
    // or recovery is awaited. Never authorize departure on a stale clean view.
    const dirtyDocumentIds=[...adapter.transactionOwner.documents.keys()].filter(documentId=>adapter.transactionOwner.descriptor(documentId).dirty);
    if(dirtyDocumentIds.length)return {...failedSave,ok:false,persisted:false,code:failedSave?.code||failedSave?.status||((typeof autosavePreference!=='function'||autosavePreference()===true)?'AUTOSAVE_NEWER_EDIT_RETAINED':'EXPLICIT_SAVE_REQUIRED'),draftRetained:true,dirtyDocumentIds};
    if(failedSave)return failedSave;
    return {ok:true,persisted:true,status:'PERSISTED',operation:'AUTOSAVE_COMMIT'};
  };
  const departureReady=(documentId=adapter.identity().id)=>{
    const tx=adapter.transactionOwner,descriptor=tx.descriptor(documentId);
    if(tx.documents.get(documentId)?.commitInFlight||automaticCommits.has(documentId))return false;
    if(!descriptor.dirty)return true;
    const proof=departureProofs.get(documentId);
    return !!proof&&proof.revision===descriptor.workingRevision&&proof.base===descriptor.committedRevision&&proof.snapshot===tx.readonlySnapshot(documentId);
  };
  const prepareDeparture=async(documentId=adapter.identity().id)=>{
    const tx=adapter.transactionOwner;
    await tx.pendingCommit(documentId);
    if(!tx.descriptor(documentId).dirty&&!automaticCommits.has(documentId))return {ok:true,preserved:true,committed:true,mutated:false,documentId};
    if((typeof autosavePreference==='function'&&autosavePreference()!==true)&&(typeof recoveryPreference==='function'&&recoveryPreference()!==true))return {ok:false,code:'DRAFT_PRESERVATION_DISABLED',documentId,workingStateRetained:true};
    if(typeof persistenceClient.autosave!=='function'||typeof persistenceClient.readDraft!=='function'||typeof persistenceClient.readDraftMetadata!=='function')return {ok:false,code:'DEPARTURE_DRAFT_PROVIDER_UNAVAILABLE',documentId};
    const descriptor=tx.descriptor(documentId),snapshot=tx.readonlySnapshot(documentId),revision=descriptor.workingRevision,base=descriptor.committedRevision;
    const current=()=>{const d=tx.descriptor(documentId);return d.workingRevision===revision&&d.committedRevision===base&&tx.readonlySnapshot(documentId)===snapshot&&!tx.documents.get(documentId)?.commitInFlight&&!automaticCommits.has(documentId);};
    const fields=['document_id','base_revision_id','working_revision','dirty','autosaved_at','storage_digest','current_revision_id','base_content_sha256'];
    const compatible=row=>!!row?.dirty&&row.document_id===documentId&&row.base_revision_id===base&&row.current_revision_id===base&&row.working_revision===revision&&/^[a-f0-9]{64}$/.test(row.storage_digest||'')&&/^[a-f0-9]{64}$/.test(row.base_content_sha256||'');
    const exact=async()=>{
      const receipt=await persistenceClient.readDraft(documentId),row=receipt?.draft;
      if(receipt?.ok!==true||!compatible(row)||row.document?.id!==documentId||!current())return false;
      if(await verifyStoredDocumentDigest({document:row.document,digest:row.content_sha256})!=='MATCH'||!current())return false;
      // Provider-normalized revision is covered by the separate exact base
      // fence. Every other authored/document field must match the capture.
      if(stringifyDeepJson({...snapshot,revision:row.document.revision},{canonical:true})!==stringifyDeepJson(row.document,{canonical:true}))return false;
      const meta=await persistenceClient.readDraftMetadata(documentId);
      return current()&&meta?.ok===true&&meta.metadataOnly===true&&compatible(meta.draft)&&fields.every(k=>row[k]===meta.draft[k])?row:false;
    };
    try{
      if(!current())throw Error('DEPARTURE_DRAFT_NEWER_EDIT_RETAINED');
      const priorProof=departureReady(documentId);let row=priorProof?await exact():false;if(priorProof&&!row)throw Error('DEPARTURE_DRAFT_CHANGED');
      if(!row){
        if(!current())throw Error('DEPARTURE_DRAFT_NEWER_EDIT_RETAINED');
        const admitted=await persistenceClient.autosave(snapshot,checkpointContext({baseRevisionId:base,workingRevision:revision,dirty:true,reason:'departure-recoverable-draft',semanticOwner:tx.owner},snapshot));
        if(admitted?.ok!==true||admitted.operation!=='AUTOSAVE_DRAFT_ONLY')throw Error(admitted?.code||'DEPARTURE_DRAFT_WRITE_UNCONFIRMED');
        row=await exact();
      }
      if(!row||!current())throw Error('DEPARTURE_DRAFT_READBACK_UNCONFIRMED');
      departureProofs.set(documentId,{revision,base,snapshot,storageDigest:row.storage_digest});
      return notify({ok:true,preserved:true,persisted:false,durableCommit:false,draftStored:true,readback:true,recoverableOnReturn:true,documentId,workingRevision:revision,baseRevisionId:base,operation:'AUTOSAVE_DRAFT_ONLY',code:'DEPARTURE_DRAFT_PRESERVED'});
    }catch(error){departureProofs.delete(documentId);return {ok:false,code:String(error?.message||error),documentId,workingStateRetained:true};}
  };
  const discardWorking=async({documentId=adapter.identity().id}={})=>{
    const revision=adapter.transactionOwner.descriptor(documentId).workingRevision;
    cancelScheduledAutosave('AUTOSAVE_CANCELLED',documentId);await adapter.transactionOwner.pendingCommit(documentId);
    if(adapter.transactionOwner.descriptor(documentId).workingRevision!==revision)return {ok:false,code:'DISCARD_NEWER_EDIT_RETAINED'};
    const pendingRecovery=recoverySchedules.get(documentId);
    if(pendingRecovery){clearTimeout(pendingRecovery.timer);recoverySchedules.delete(documentId);}
    // Retire any legacy stored draft as clean; a discarded draft must not be
    // offered for resume after reload. Recovery/history remain independent.
    if(typeof persistenceClient.autosave==='function'){
      const tx=adapter.transactionOwner.descriptor(documentId),snapshot=persistenceClient.acceptsImmutableSnapshots===true?adapter.transactionOwner.readonlyCommittedSnapshot(documentId):adapter.transactionOwner.committedSnapshot(documentId);
      const receipt=await persistenceClient.autosave(snapshot,checkpointContext({baseRevisionId:tx.committedRevision,workingRevision:revision,dirty:false,reason:'explicit-discard'},snapshot));
      if(!receipt?.ok)return {ok:false,code:receipt?.code||'DISCARD_PROVIDER_UNRESOLVED'};
      if(adapter.transactionOwner.descriptor(documentId).workingRevision!==revision)return {ok:false,code:'DISCARD_NEWER_EDIT_RETAINED'};
    }
    const result=adapter.discardWorking(documentId);if(result.ok){saveStates.delete(documentId);departureProofs.delete(documentId);}return notify({...result,operation:'DISCARD_WORKING',documentId,persisted:result.ok===true});
  };
  const captureRecovery=async(reason='working-change',{enabled=true,record=null}={})=>{
    if(enabled!==true)return unavailable('RECOVERY_POINT_ONLY','RECOVERY_DISABLED');
    if(typeof persistenceClient.captureRecovery!=='function')return unavailable('RECOVERY_POINT_ONLY','PERSISTENCE_PROVIDER_UNAVAILABLE');
    const localRecord=record||adapter.transactionOwner.captureRecovery(reason,adapter.identity().id),captured=adapter.transactionOwner.readonlyRecoverySnapshot(localRecord.id,localRecord.documentId),snapshot=persistenceClient.acceptsImmutableSnapshots===true?captured:clone(captured),tx=adapter.transactionOwner.descriptor(localRecord.documentId);
    const recoveryId=`${localRecord.documentId}::${localRecord.id}::${globalThis.crypto.randomUUID()}`;
    let receipt;try{receipt=await persistenceClient.captureRecovery(snapshot,checkpointContext({recoveryId,baseRevisionId:tx.committedRevision,workingRevision:localRecord.workingRevision,reason:localRecord.reason,semanticOwner:adapter.transactionOwner.owner},snapshot))}catch(error){receipt={ok:false,status:'RECOVERY_CAPTURE_FAILED',code:error?.code||'RECOVERY_CAPTURE_FAILED',reason:String(error?.message||error)}}
    return notify(operationReceipt('RECOVERY_POINT_ONLY',receipt,{documentId:localRecord.documentId,attempted:true,persisted:false,durableCommit:false,recoveryId:receipt?.recoveryId||recoveryId,recoveryRecorded:receipt?.ok===true&&receipt?.operation==='RECOVERY_POINT_ONLY'}));
  };
  // Keep all transaction history. Coalesce automatic recovery snapshots instead
  // of cloning and sending the entire document on every input event. Explicit
  // recovery requests remain immediate and independently provider verified.
  const recoverySchedules=new Map();
  const automaticRecoveries=new Map();
  const captureAutomaticRecovery=(documentId,reason)=>{
    const active=automaticRecoveries.get(documentId);if(active){active.requested=true;active.reason=reason;return active.promise;}
    const entry={requested:true,reason,lastRevision:null,promise:null};automaticRecoveries.set(documentId,entry);
    entry.promise=(async()=>{while(entry.requested){
      entry.requested=false;
      // Durable autosave has priority. Its acknowledgement may reveal newer
      // edits, so wait for the whole coalesced chain before capturing recovery.
      // A failed commit still falls through to recovery of the retained draft.
      while(automaticCommits.has(documentId)||scheduledAutosaves.has(documentId))await (automaticCommits.get(documentId)||scheduledAutosaves.get(documentId).promise);
      const revision=adapter.transactionOwner.descriptor(documentId).workingRevision;if(revision===entry.lastRevision)continue;entry.lastRevision=revision;adapter.captureRecovery(entry.reason,{documentId});const receipt    =await lastRecovery;if(receipt?.ok===false)break;
    }})().finally(()=>automaticRecoveries.delete(documentId));return entry.promise;
  };
  const scheduleRecovery=label=>{const documentId=adapter.identity().id,previous=recoverySchedules.get(documentId),started=previous?.started||Date.now();clearTimeout(previous?.timer);const timer=setTimeout(()=>{recoverySchedules.delete(documentId);void captureAutomaticRecovery(documentId,label);},Math.max(0,Math.min(400,1000-(Date.now()-started))));recoverySchedules.set(documentId,{timer,started});};
  // Reuse the official recovery store. An acknowledged destructive cut is
  // not optional background recovery and does not create a parallel ledger.
  // Read back a lost checkpoint acknowledgement only after uncertain transport.
  // A known duplicate, conflict or rejection remains a rejection.
  const uncertainWrite=receipt=>receipt?.httpStatus===0||['RUNTIME_UNAVAILABLE','RUNTIME_TIMEOUT','INVALID_JSON_RESPONSE'].includes(receipt?.code);
  const writeCutCheckpoint=async(snapshot,context,failureCode)=>{
    let receipt;
    try{receipt=await persistenceClient.captureRecovery(snapshot,checkpointContext(context,snapshot));}
    catch(error){receipt={ok:false,httpStatus:0,code:error?.code||failureCode};}
    if(!uncertainWrite(receipt))return receipt;
    const {recoveryId,baseRevisionId,workingRevision,reason}=context;
    try{
      const record=await persistenceClient.readRecovery(recoveryId);
      if(record?.ok!==true||record.recovery_id!==recoveryId||record.document_id!==snapshot.id||record.document?.id!==snapshot.id||record.reason!==reason||record.base_revision_id!==baseRevisionId||Number(record.working_revision)!==workingRevision)return {ok:false,code:'STRUCTURED_CHECKPOINT_RECONCILIATION_REQUIRED'};
      const digest=record.content_sha256;
      if(await verifyStoredDocumentDigest({document:snapshot,digest})!=='MATCH'||await verifyStoredDocumentDigest({document:record.document,digest})!=='MATCH')return {ok:false,code:'STRUCTURED_CHECKPOINT_RECONCILIATION_REQUIRED'};
      const head=await persistenceClient.request('GET','/v1/persistence/document/'+encodeURIComponent(snapshot.id)+'?metadataOnly=true');
      if(head?.ok!==true||head.revisionId!==baseRevisionId)return {ok:false,code:'CUT_RECOVERY_STALE_BASE'};
      return {ok:true,operation:'RECOVERY_POINT_ONLY',documentId:snapshot.id,recoveryId,digest,reconciled:true};
    }catch{return {ok:false,code:'STRUCTURED_CHECKPOINT_RECONCILIATION_REQUIRED'};}
  };
  const captureCutRecovery=async(snapshot,{token,roots,wire,domainKind,baseRevisionId,workingRevision})=>{
    if(typeof persistenceClient.captureRecovery!=='function')return {ok:false,code:'STRUCTURED_CUT_RECOVERY_PROVIDER_REQUIRED'};
    const recoveryId=snapshot.id+'::cut::'+token,reason=CUT_RECOVERY_PREFIX+JSON.stringify({token,roots,domainKind,wireDigest:await cutWireDigest(wire)});
    const context={recoveryId,baseRevisionId,workingRevision,reason,semanticOwner:adapter.transactionOwner.owner};
    const receipt=await writeCutCheckpoint(snapshot,context,'STRUCTURED_CUT_RECOVERY_UNAVAILABLE');
    if(receipt?.ok!==true||receipt.operation!=='RECOVERY_POINT_ONLY'||receipt.documentId!==snapshot.id||receipt.recoveryId!==recoveryId||await verifyStoredDocumentDigest({document:snapshot,digest:receipt.digest})!=='MATCH')return {ok:false,code:receipt?.code||'STRUCTURED_CUT_RECOVERY_UNCONFIRMED'};
    rememberCut(snapshot.id,token);
    notify(operationReceipt('RECOVERY_POINT_ONLY',receipt,{documentId:snapshot.id,recoveryRecorded:true,persisted:false,durableCommit:false,reason:'document.cut'}));
    return {ok:true,recoveryId,digest:receipt.digest};
  };
  adapter.clipboardOwner.bindCutRecoveryBoundary(captureCutRecovery);
  const readCutPreimage=async(documentId,token)=>{
    if(typeof persistenceClient.readRecovery!=='function')return {ok:false,code:'STRUCTURED_MOVE_RECOVERY_UNAVAILABLE'};
    const recoveryId=documentId+'::cut::'+token,record=await persistenceClient.readRecovery(recoveryId),cut=cutRecoveryIdentity(record?.reason);
    if(record?.ok!==true||record.recovery_id!==recoveryId||record.document_id!==documentId||record.document?.id!==documentId||cut?.token!==token)return {ok:false,code:'STRUCTURED_MOVE_RECOVERY_UNAVAILABLE'};
    if(await verifyStoredDocumentDigest({document:record.document,digest:record.content_sha256})!=='MATCH')return {ok:false,code:'STRUCTURED_MOVE_RECOVERY_CORRUPT'};
    const removed=adapter.mutationKernel.apply(record.document.blocks,{type:'removeMany',blockIds:cut.roots});
    if(!removed.ok||removed.meta?.removedCount!==cut.roots.length)return {ok:false,code:'CUT_RECOVERY_FRAGMENT_INVALID'};
    const blocks=collectStructuredCutRoots(record.document.blocks,cut.roots,adapter.treeKernel);
    if(!blocks)return {ok:false,code:'CUT_RECOVERY_FRAGMENT_INVALID'};
    return {ok:true,record,cut,recoveryId,blocks,after:{...record.document,blocks:removed.blocks}};
  };
  const exactContent=(a,b)=>stringifyDeepJson({...a,revision:b.revision},{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const resumeDurableMove=async(portable,{current})=>{
    const requested=adapter.identity(),snapshot=adapter.transactionOwner.readonlySnapshot(),token=portable.source.moveToken;
    if(!current()||typeof persistenceClient.request!=='function'||typeof persistenceClient.readDocument!=='function')return {ok:false,code:'STRUCTURED_MOVE_REQUIRES_COMMITTED_CUT'};
    const pre=await readCutPreimage(requested.id,token);
    if(!current())return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
    if(!pre.ok)return pre;
    if(pre.cut.domainKind!==adapter.domainKind||!/^[a-f0-9]{64}$/.test(pre.cut.wireDigest||'')||await cutWireDigest(losslessJson(portable.blocks))!==pre.cut.wireDigest)return {ok:false,code:'STRUCTURED_MOVE_PAYLOAD_MISMATCH'};
    const occupied=new Set();adapter.treeKernel.walk(snapshot.blocks,block=>{occupied.add(block.id);for(const id of tableIdentities(block))occupied.add(id);});
    let conflict=false;adapter.treeKernel.walk(pre.blocks,block=>{if(occupied.has(block.id)||tableIdentities(block).some(id=>occupied.has(id)))conflict=true;});
    if(conflict)return {ok:false,code:'STRUCTURED_MOVE_SOURCE_CHANGED'};
    const requestId='cep.structured.cut.commit.v1:'+token;
    const opReply=await persistenceClient.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId:requested.id,requestId,metadataOnly:'true'})),op=opReply?.operation;
    if(!current())return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
    if(opReply?.ok!==true||op?.requestId!==requestId||op.documentId!==requested.id||op.expectedRevision!==pre.record.base_revision_id||op.workingRevision<Number(pre.record.working_revision)+1||op.result?.committed!==true||op.snapshot?.revisionId!==op.result?.committedRevision||op.snapshot?.digest!==op.result?.digest)return {ok:false,code:'STRUCTURED_MOVE_CUT_COMMIT_UNPROVED'};
    const observed=await persistenceClient.readDocument(requested.id);
    if(!current())return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
    if(observed?.ok!==true||observed.revisionId!==requested.committedRevision||!exactContent(observed.document,requested.dirty?adapter.transactionOwner.committedSnapshot():snapshot)||await verifyStoredDocumentDigest(observed)!=='MATCH')return {ok:false,code:'STRUCTURED_MOVE_SOURCE_CHANGED'};
    const consumed=await persistenceClient.readRecovery(requested.id+'::cut-result::'+token);
    if(!current())return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
    if(consumed?.ok===true)return {ok:false,code:'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED'};
    if(consumed?.httpStatus!==404||consumed?.code!=='RECOVERY_NOT_FOUND')return {ok:false,code:'STRUCTURED_MOVE_RECOVERY_UNAVAILABLE'};
    return {ok:true,blocks:pre.blocks,recoveryId:pre.recoveryId,baseRevisionId:pre.record.base_revision_id};
  };
  const captureMoveResult=async(snapshot,{token,roots,baseRevisionId,workingRevision})=>{
    const recoveryId=snapshot.id+'::cut-result::'+token,reason=MOVE_RESULT_PREFIX+JSON.stringify({token,roots});
    const receipt=await writeCutCheckpoint(snapshot,{recoveryId,baseRevisionId,workingRevision,reason,semanticOwner:adapter.transactionOwner.owner},'STRUCTURED_MOVE_RECOVERY_UNAVAILABLE');
    if(receipt?.idempotentReplay||receipt?.code==='RECOVERY_ID_CONFLICT')return {ok:false,consumed:true,code:'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED'};
    if(receipt?.ok!==true||receipt.operation!=='RECOVERY_POINT_ONLY'||receipt.documentId!==snapshot.id||receipt.recoveryId!==recoveryId||await verifyStoredDocumentDigest({document:snapshot,digest:receipt.digest})!=='MATCH')return {ok:false,code:receipt?.code||'STRUCTURED_MOVE_RECOVERY_UNCONFIRMED'};
    notify(operationReceipt('RECOVERY_POINT_ONLY',receipt,{documentId:snapshot.id,recoveryRecorded:true,persisted:false,durableCommit:false,reason:'document.movePaste'}));
    return {ok:true,recoveryId,digest:receipt.digest};
  };
  adapter.clipboardOwner.bindDurableMoveBoundaries({resume:resumeDurableMove,complete:captureMoveResult});
  // Use the existing official recovery store and exact save-operation witness.
  const readCellPreimage=async(documentId,token)=>{
    if(typeof persistenceClient.readRecovery!=='function')return {ok:false,code:'TABLE_CUT_RECOVERY_UNAVAILABLE'};
    const recoveryId=documentId+'::cell-cut::'+token,record=await persistenceClient.readRecovery(recoveryId),meta=readCellCutIdentity(record?.reason);
    if(record?.ok!==true||record.recovery_id!==recoveryId||record.document_id!==documentId||record.document?.id!==documentId||meta?.invalid||meta?.phase!=='before'||meta.token!==token)return {ok:false,code:'TABLE_CUT_RECOVERY_UNAVAILABLE'};
    if(await verifyStoredDocumentDigest({document:record.document,digest:record.content_sha256})!=='MATCH')return {ok:false,code:'TABLE_CUT_RECOVERY_CORRUPT'};
    return {ok:true,record,meta,before:record.document,after:clearCellClipboard(record.document.blocks,meta),recoveryId};
  };
  const captureCellRecovery=async(phase,snapshot,input)=>{
    const {wire,baseRevisionId,workingRevision,postCutSnapshot,...fields}=input,meta={...fields,wireDigest:await cutWireDigest(wire)},prefix=phase==='before'?CELL_CUT_BEFORE:CELL_CUT_RESULT;
    if(phase==='result'&&postCutSnapshot){
      const witnessRevision=workingRevision-1,rebaseWitnessId=snapshot.id+'::cell-cut-rebase::'+meta.token+'::'+witnessRevision,reason='cep.structured.cell-cut.rebase.v1:'+meta.token;
      const witness=await writeCutCheckpoint(postCutSnapshot,{recoveryId:rebaseWitnessId,baseRevisionId,workingRevision:witnessRevision,reason,semanticOwner:adapter.transactionOwner.owner},'TABLE_CUT_REBASE_UNAVAILABLE');
      if(witness?.ok!==true||witness.operation!=='RECOVERY_POINT_ONLY'||witness.documentId!==snapshot.id||witness.recoveryId!==rebaseWitnessId||await verifyStoredDocumentDigest({document:postCutSnapshot,digest:witness.digest})!=='MATCH')return {ok:false,code:witness?.code||'TABLE_CUT_REBASE_UNCONFIRMED'};
      meta.rebaseWitnessId=rebaseWitnessId;
    }
    const recoveryId=snapshot.id+(phase==='before'?'::cell-cut::':'::cell-cut-result::')+meta.token,reason=prefix+JSON.stringify(meta);
    const receipt=await writeCutCheckpoint(snapshot,{recoveryId,baseRevisionId,workingRevision,reason,semanticOwner:adapter.transactionOwner.owner},'TABLE_CUT_RECOVERY_UNAVAILABLE');
    if(phase==='result'&&(receipt?.idempotentReplay||receipt?.code==='RECOVERY_ID_CONFLICT'))return {ok:false,consumed:true,code:'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED'};
    if(receipt?.ok!==true||receipt.operation!=='RECOVERY_POINT_ONLY'||receipt.documentId!==snapshot.id||receipt.recoveryId!==recoveryId||await verifyStoredDocumentDigest({document:snapshot,digest:receipt.digest})!=='MATCH')return {ok:false,code:receipt?.code||'TABLE_CUT_RECOVERY_UNCONFIRMED'};
    if(phase==='before')rememberCut(snapshot.id,meta.token);
    notify(operationReceipt('RECOVERY_POINT_ONLY',receipt,{documentId:snapshot.id,recoveryRecorded:true,persisted:false,durableCommit:false,reason:phase==='before'?'table.cellCut':'table.cellMovePaste'}));
    return {ok:true,recoveryId,digest:receipt.digest};
  };
  const resumeCellMove=async(portable,{current})=>{
    const identity=adapter.identity(),snapshot=adapter.transactionOwner.readonlySnapshot(),token=portable.source.moveToken;
    if(!current()||typeof persistenceClient.request!=='function'||typeof persistenceClient.readDocument!=='function')return {ok:false,code:'TABLE_MOVE_REQUIRES_COMMITTED_CUT'};
    const pre=await readCellPreimage(identity.id,token);
    if(!pre.ok)return pre;
    if(pre.meta.domainKind!==adapter.domainKind||await cutWireDigest(losslessJson(portable.blocks))!==pre.meta.wireDigest)return {ok:false,code:'TABLE_MOVE_PAYLOAD_MISMATCH'};
    const restored=rebaseCellCutBefore(pre.before.blocks,snapshot.blocks,pre.meta);
    if(!restored)return {ok:false,code:'TABLE_MOVE_SOURCE_CHANGED'};
    const rebased=!exactContent(snapshot,{...pre.before,blocks:pre.after});
    const requestId='cep.structured.cell-cut.commit.v1:'+token,reply=await persistenceClient.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId:identity.id,requestId,metadataOnly:'true'})),op=reply?.operation;
    if(reply?.ok!==true||op?.requestId!==requestId||op.documentId!==identity.id||op.expectedRevision!==pre.record.base_revision_id||op.workingRevision<Number(pre.record.working_revision)+1||op.result?.committed!==true||op.snapshot?.revisionId!==op.result?.committedRevision||op.snapshot?.digest!==op.result?.digest)return {ok:false,code:'TABLE_MOVE_CUT_COMMIT_UNPROVED'};
    const observed=await persistenceClient.readDocument(identity.id);
    if(!current()||observed?.ok!==true||observed.revisionId!==identity.committedRevision||!exactContent(observed.document,identity.dirty?adapter.transactionOwner.committedSnapshot():snapshot)||await verifyStoredDocumentDigest(observed)!=='MATCH')return {ok:false,code:'TABLE_MOVE_SOURCE_CHANGED'};
    const consumed=await persistenceClient.readRecovery(identity.id+'::cell-cut-result::'+token);
    if(consumed?.ok)return {ok:false,code:'STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED'};
    if(consumed?.httpStatus!==404||consumed?.code!=='RECOVERY_NOT_FOUND')return {ok:false,code:'TABLE_CUT_RECOVERY_UNAVAILABLE'};
    const {phase,...meta}=pre.meta;return {...pre,meta,...(rebased||identity.dirty||op.result.committedRevision!==identity.committedRevision?{before:{...snapshot,blocks:restored},after:snapshot.blocks,rebased:true}:{}),baseRevisionId:pre.record.base_revision_id};
  };
  adapter.clipboardOwner.bindCellRecoveryBoundary({capture:captureCellRecovery,resume:resumeCellMove});
  adapter.clipboardOwner.bindSettledMoveBoundary(async({portable,kind,state,wire})=>{
    const source=portable.source,wireDigest=await cutWireDigest(wire),input={sourceDocumentId:source.documentId,targetDocumentId:state.documentId,kind,domainKind:source.domainKind,targetDomainKind:adapter.domainKind,token:source.moveToken,wireDigest,settledCopyOnly:true,...(kind==='cells'?{cellSelection:source.cellSelection}:{})};
    const reply=await persistenceClient.request('POST','/v1/persistence/cross-document-move',input);
    if(reply?.ok!==true||reply.settledCopy===false)return reply;
    if(reply.settledCopy!==true||reply.operation!=='STRUCTURED_SETTLED_COPY_READ_ONLY'||reply.token!==input.token||reply.kind!==kind||reply.sourceDocumentId!==input.sourceDocumentId||reply.targetDocumentId!==input.targetDocumentId||reply.wireDigest!==wireDigest)return {ok:false,code:'STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED'};
    // Only the same owning document may recover its full reference context.
    // The provider-approved settled witness and exact preimage digest fence
    // this read; portable HTML/TSV never supplies the missing authority.
    if(kind==='cells'&&source.documentId===state.documentId){
      const pre=await readCellPreimage(source.documentId,source.moveToken);
      if(!pre.ok||pre.meta.wireDigest!==wireDigest||pre.meta.domainKind!==source.domainKind||pre.meta.tableId!==source.cellSelection?.tableId||stringifyDeepJson(pre.meta.cellIds,{canonical:true})!==stringifyDeepJson(source.cellSelection?.cellIds,{canonical:true}))return {ok:false,code:'TABLE_MOVE_PAYLOAD_MISMATCH'};
      return {...reply,cellReferenceSource:cellClipboardTable(pre.before.blocks,pre.meta.tableId)};
    }
    return reply;
  });
  adapter.clipboardOwner.bindCrossDocumentMoveBoundary(async({portable,target,kind,current,state,inlinePlacement,wire})=>{
    if(typeof persistenceClient.request!=='function'||typeof persistenceClient.readDocument!=='function')return {ok:false,code:'STRUCTURED_TRANSFER_PROVIDER_REQUIRED'};
    const source=portable.source,documentId=state.documentId,wireDigest=await cutWireDigest(wire);
    if(!current()||transferPending.has(documentId))return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
    // Settle the exact pending cut, not a later unrelated source revision.
    const witness=sourceOwners.get(source.documentId),sourceOwner=witness?.token===source.moveToken?witness.owner.deref():null;
    if(sourceOwner){
      const captured=sourceOwner.transactionOwner.descriptor(source.documentId);
      if(captured.dirty){
        const requestId=(kind==='cells'?'cep.structured.cell-cut.commit.v1:':'cep.structured.cut.commit.v1:')+source.moveToken;
        if(sourceOwner.clipboardOwner.cutCommitRequestId({documentId:source.documentId,workingRevision:captured.workingRevision,expectedRevision:captured.committedRevision})!==requestId){
          const previous=await persistenceClient.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId:source.documentId,requestId,metadataOnly:'true'})),op=previous?.operation;
          if(!current()||previous?.ok!==true||op?.requestId!==requestId||op.documentId!==source.documentId||op.result?.committed!==true||op.snapshot?.revisionId!==op.result.committedRevision||op.snapshot?.digest!==op.result.digest)return {ok:false,code:'STRUCTURED_MOVE_SOURCE_CHANGED'};
        }
        const saved=await sourceOwner.commit({documentId:source.documentId,expectedWorkingRevision:captured.workingRevision,reason:'clipboard-cross-document-source'});
        if(!saved?.ok||!saved.persisted)return {ok:false,code:saved?.providerFailure?.code||'STRUCTURED_MOVE_SOURCE_SAVE_UNCONFIRMED'};
      }
    }
    if(!current()||transferPending.has(documentId))return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
    if(state.dirty){
      // Persist the exact destination working snapshot; do not replace it by
      // an older committed body. Preserve the live caret until the transfer.
      const saved=await adapter.transactionOwner.commit({documentId,expectedWorkingRevision:state.workingRevision,reason:'clipboard-cross-document-target'});
      if(!saved?.ok||!saved.persisted)return {ok:false,code:saved?.providerFailure?.code||'STRUCTURED_MOVE_TARGET_SAVE_UNCONFIRMED'};
      if(!current())return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
      state=adapter.transactionOwner.descriptor(documentId);
    }
    if(!current()||state.dirty||transferPending.has(documentId))return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
    const capturedSource=kind==='cells'?coordinatedHistory.captureTransferParticipants(source.documentId):{ok:true,pins:[]};
    if(!capturedSource.ok)return capturedSource;
    let sourceBase=null;
    if(kind==='cells'){
      if(transferPending.has(source.documentId))return {ok:false,code:'STRUCTURED_MOVE_IN_FLIGHT'};
      sourceBase=await persistenceClient.readDocument(source.documentId);
      if(sourceBase?.ok!==true||sourceBase.document?.id!==source.documentId||await verifyStoredDocumentDigest(sourceBase)!=='MATCH'||!coordinatedHistory.verifyTransferParticipants(capturedSource.pins,sourceBase.revisionId))return {ok:false,code:'STRUCTURED_MOVE_SOURCE_CHANGED'};
      if(!current()||transferPending.has(documentId)||transferPending.has(source.documentId))return {ok:false,code:'STRUCTURED_MOVE_TARGET_CHANGED'};
    }
    let transferPlacement=null;
    if(inlinePlacement){if(typeof inlinePlacement.sourceHtml!=='string')return {ok:false,code:'INVALID_INLINE_PASTE_TARGET'};transferPlacement={...inlinePlacement,sourceHtmlDigest:await cutWireDigest(inlinePlacement.sourceHtml)};delete transferPlacement.sourceHtml;if(!current())return {ok:false,code:'STRUCTURED_MOVE_STALE'};}
    const input={sourceDocumentId:source.documentId,targetDocumentId:documentId,kind,domainKind:source.domainKind,...(source.domainKind!==adapter.domainKind?{targetDomainKind:adapter.domainKind}:{}),token:source.moveToken,wireDigest,target,targetRevision:state.committedRevision,targetWorkingRevision:state.workingRevision,...(transferPlacement?{inlinePlacement:transferPlacement}:{}),...(kind==='cells'?{cellSelection:source.cellSelection}:{})};
    transferPending.add(documentId);if(kind==='cells')transferPending.add(source.documentId);
    let reply,providerCommitted=false;
    try{
      try{reply=await persistenceClient.request('POST','/v1/persistence/cross-document-move',input);}
      catch(error){reply={ok:false,httpStatus:0,code:error?.code||'STRUCTURED_MOVE_TRANSPORT_UNCERTAIN'};}
      if(uncertainWrite(reply)||reply?.code==='STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED'){
        let recovered;
        try{recovered=await persistenceClient.request('POST','/v1/persistence/cross-document-move',{...input,reconcileOnly:true});}
        catch(error){return {ok:false,code:error?.code||'STRUCTURED_MOVE_TRANSPORT_UNCERTAIN',reconciliationRequired:true};}
        if(recovered?.ok===true&&recovered.reconciled===true)reply=recovered;
        else if(uncertainWrite(reply))return {ok:false,code:recovered?.code==='STRUCTURED_MOVE_RESULT_NOT_FOUND'?reply.code:recovered?.code||reply.code,reconciliationRequired:true};
      }
      if(!reply?.ok)return {ok:false,code:reply?.code||'STRUCTURED_MOVE_COMMIT_FAILED',providerCommitted:reply?.committed===true};
      providerCommitted=reply.committed===true&&reply.persisted===true;
      if(!providerCommitted||reply.operation!=='STRUCTURED_CROSS_DOCUMENT_MOVE'||reply.sourceDocumentId!==source.documentId||reply.targetDocumentId!==documentId||reply.targetBaseRevision!==state.committedRevision||reply.token!==source.moveToken||reply.kind!==kind||reply.committedRevision!==reply.targetCommittedRevision||reply.digest!==reply.targetDigest||!Array.isArray(reply.custody)||reply.currentSaveMatch===false)return {ok:false,code:'STRUCTURED_MOVE_PROVIDER_RECEIPT_INVALID',providerCommitted};
      for(const row of reply.custody)if(typeof row.documentId==='string'&&Array.isArray(row.lockedIds))custody.set(row.documentId,new Set(row.lockedIds));
      const read=await persistenceClient.readDocument(documentId);
      if(read?.ok!==true||read.document?.id!==documentId||read.revisionId!==reply.committedRevision||read.digest!==reply.digest||await verifyStoredDocumentDigest(read)!=='MATCH')return {ok:false,code:'STRUCTURED_MOVE_PROVIDER_READBACK_UNCONFIRMED',providerCommitted:true,reconciliationRequired:true};
      let sourceRead=null;
      if(kind==='cells'){
        sourceRead=await persistenceClient.readDocument(source.documentId);
        if(sourceRead?.ok!==true||sourceRead.document?.id!==source.documentId||sourceRead.revisionId!==reply.sourceRevision||await verifyStoredDocumentDigest(sourceRead)!=='MATCH'||(reply.sourceRequestId?(reply.sourceBaseRevision!==sourceBase.revisionId||sourceRead.digest!==reply.sourceDigest):reply.sourceRevision!==sourceBase.revisionId||sourceRead.digest!==sourceBase.digest)||!coordinatedHistory.verifyTransferParticipants(capturedSource.pins,sourceBase.revisionId))return {ok:false,code:'STRUCTURED_MOVE_SOURCE_READBACK_UNCONFIRMED',providerCommitted:true,reconciliationRequired:true};
      }
      const stillCurrent=current();
      // A successful provider transaction must be admitted to its exact owner,
      // even if presentation navigated. Never select a different active host.
      transferPending.delete(documentId);if(kind==='cells')transferPending.delete(source.documentId);
      if(sourceRead&&reply.sourceRequestId){
        const sourceAdmitted=coordinatedHistory.admitTransferParticipants(capturedSource.pins,sourceRead,reply);
        if(!sourceAdmitted.ok)return {ok:false,code:sourceAdmitted.code,providerCommitted:true,reconciliationRequired:true};
      }
      const admitted=adapter.admitProviderCommittedTransaction({document:read.document,receipt:reply,expectedCommittedRevision:state.committedRevision,expectedWorkingRevision:state.workingRevision,label:'Cross-document move',preserveNewerWorking:false});
      if(admitted?.ok!==true)return {ok:false,code:admitted?.status||'STRUCTURED_MOVE_RECONCILIATION_REQUIRED',providerCommitted:true,reconciliationRequired:true};
      coordinatedHistory.remember(reply.coordinatedHistory);
      if(sourceRead&&reply.sourceRequestId){
        const f=globalThis.window?.CEPFoundation;
        if(f?.notesCatalog?.rows&&f?.api?.syncNoteFromCanonical){
          let changed=false;for(const [noteId,row] of f.notesCatalog.rows.entries())if(row.document_id===source.documentId){f.api.syncNoteFromCanonical(noteId);f.notesCatalog.projectStatus?.(noteId,'saved');changed=true;}
          if(changed)f.api.renderNotes?.();
        }
      }
      notify(operationReceipt('EXPLICIT_SAVE',reply,{documentId,persisted:true,durableCommit:true,reason:'structured-cross-document-move'}));
      if(sourceOwners.get(source.documentId)?.token===source.moveToken)sourceOwners.delete(source.documentId);
      // An admitted, readback-confirmed move is durable even if the user
      // changed focus or document during its ACK. Return its actual outcome;
      // the clipboard/presentation owners decide whether to select or reveal it.
      return {...reply,presentationCurrent:stillCurrent,wireDigest,...(!stillCurrent?{targetDocument:read.document}:{})};
    }catch(error){return {ok:false,code:error?.code||error?.message||'STRUCTURED_MOVE_RECONCILIATION_REQUIRED',providerCommitted};}
    finally{transferPending.delete(documentId);if(kind==='cells')transferPending.delete(source.documentId);}
  });


  const originalTransact=adapter.transact.bind(adapter);
  adapter.transact=(label,mutator,options={})=>{const result=originalTransact(label,mutator,options);if(result?.changed){if(typeof autosavePreference==='function')scheduleAutosave({enabled:autosavePreference()===true,reason:label});if(typeof recoveryPreference==='function'&&recoveryPreference()===true)scheduleRecovery(label);}return result};
  for(const name of ['undo','redo','acceptExternalTransaction','recoverAsNew','restoreHistoryAsNew']){const original=adapter[name].bind(adapter);adapter[name]=(...args)=>{const before=adapter.workingRevision,result=['undo','redo'].includes(name)?coordinatedHistory.route(name,original,args):original(...args);const finish=value=>{if(adapter.workingRevision!==before&&adapter.dirty&&autosavePreference?.()===true)scheduleAutosave({enabled:true,reason:name});return value;};return result&&typeof result.then==='function'?result.then(finish):finish(result);};}
  // A previously inactive document can be mounted again without constructing
  // another adapter. Refresh just its provider custody/history metadata.
  for(const name of ['activateExternalDocument','hydratePersistenceBaseline']){
    const original=adapter[name].bind(adapter);adapter[name]=(...args)=>{const result=original(...args);void refreshCustody(adapter.identity().id);return result;};
  }
  const originalCapture=adapter.captureRecovery.bind(adapter);
  adapter.captureRecovery=(reason='working-change',options={})=>{const record=originalCapture(reason,options),enabled=typeof recoveryPreference==='function'?recoveryPreference()===true:true;lastRecovery=captureRecovery(reason,{enabled,record});return record};
  const originalCommit=adapter.commit.bind(adapter);
  adapter.commit=options=>{
    const documentId=options?.documentId??adapter.identity().id;
    const tag=receipt=>{
      const automatic=options?.automatic===true,marked={...receipt,documentId,operation:automatic?'AUTOSAVE_COMMIT':'EXPLICIT_SAVE',durableCommit:receipt?.persisted===true||receipt?.persistedCapturedState===true};
      if(automatic)return marked;
      const state=stateFor(documentId),dirty=adapter.transactionOwner.descriptor(documentId).dirty;
      state.receipt=marked;
      if(receipt?.persisted===true||receipt?.persistedCapturedState===true){
        state.failedRevision=null;state.status=dirty?'pending':'persisted';
        if(!dirty)cancelScheduledAutosave('AUTOSAVE_SUPERSEDED',documentId);
      }
      return notify(marked);
    };
    const result=originalCommit(options);return result&&typeof result.then==='function'?result.then(tag):tag(result);
  };
  adapter.persistence={
    owner:'StructuredPersistenceConsumerBinding',client:persistenceClient,
    workingChanged:(reason='document.updateBlock')=>{if(typeof autosavePreference==='function')scheduleAutosave({enabled:autosavePreference()===true,reason});if(recoveryPreference?.()===true)scheduleRecovery(reason);},
    descriptor:()=>({...(typeof persistenceClient.descriptor==='function'?persistenceClient.descriptor():{}),operations:['AUTOSAVE_DRAFT_ONLY','AUTOSAVE_COMMIT','EXPLICIT_SAVE','RECOVERY_POINT_ONLY'],autosavePreferenceBound:typeof autosavePreference==='function',recoveryPreferenceBound:typeof recoveryPreference==='function'}),
    autosave,scheduleAutosave,commitAutomatically,prepareDeparture,departureReady,discardWorking,state:(documentId=adapter.identity().id)=>({...stateFor(documentId)}),
    receipts:(documentId=adapter.identity().id)=>structuredClone(scopedReceipts.get(documentId)??{}),
    cancelAutosave:()=>cancelScheduledAutosave('AUTOSAVE_CANCELLED'),flushAutosave,lastAutosave:()=>lastAutosave,
    captureRecovery,lastRecovery:()=>lastRecovery,
    recoveryState:()=>({inFlight:automaticRecoveries.size,scheduled:recoverySchedules.size}),
    listRecovery:()=>typeof persistenceClient.listRecovery==='function'?persistenceClient.listRecovery(adapter.identity().id):Promise.resolve(unavailable('RECOVERY_POINT_ONLY','PERSISTENCE_PROVIDER_UNAVAILABLE')),
    restorePersistedRecoveryAsWorking:async (recoveryId,{isCurrent=()=>true}={})=>{if(typeof persistenceClient.readRecovery!=='function')return unavailable('RECOVERY_POINT_ONLY','PERSISTENCE_PROVIDER_UNAVAILABLE');
      const requested=adapter.identity(),requestedSnapshot=adapter.transactionOwner.readonlySnapshot(requested.id);
      const activation=adapter.transactionOwner.activeDocumentGeneration;
      const targetChanged=()=>{const current=adapter.identity();return !isCurrent()||adapter.transactionOwner.activeDocumentGeneration!==activation||current.id!==requested.id||current.workingRevision!==requested.workingRevision||adapter.transactionOwner.readonlySnapshot(requested.id)!==requestedSnapshot;};
      const stale=()=>({ok:false,status:'RECOVERY_TARGET_CHANGED',operation:'RECOVERY_POINT_ONLY',documentId:requested.id});
      if(targetChanged())return stale();
      let recovered;try{recovered=await persistenceClient.readRecovery(recoveryId)}catch(error){return targetChanged()?stale():{ok:false,status:'RECOVERY_UNAVAILABLE',reason:String(error?.message||error),operation:'RECOVERY_POINT_ONLY'}};
      if(targetChanged())return stale();
      if(!recovered?.ok||!recovered.document)return {ok:false,status:'RECOVERY_UNAVAILABLE',operation:'RECOVERY_POINT_ONLY',receipt:recovered};
      const document=recovered.document;
      if(recovered.recovery_id!==recoveryId||!recovered.content_sha256||!recovered.base_revision_id)return {ok:false,status:'RECOVERY_IDENTITY_OR_INTEGRITY_REQUIRED',operation:'RECOVERY_POINT_ONLY'};
      if(document.id!==adapter.identity().id||recovered.document_id&&recovered.document_id!==document.id)return {ok:false,status:'RECOVERY_DOCUMENT_MISMATCH',operation:'RECOVERY_POINT_ONLY'};
      const cellCut=readCellCutIdentity(recovered.reason);
      if(cellCut?.invalid)return {ok:false,status:'TABLE_CUT_RECOVERY_IDENTITY_INVALID',operation:'RECOVERY_POINT_ONLY'};
      const cut=cutRecoveryIdentity(recovered.reason),moveResult=cutRecoveryIdentity(recovered.reason,MOVE_RESULT_PREFIX);
      if(String(recovered.reason||'').startsWith(CUT_RECOVERY_PREFIX)&&!cut)return {ok:false,status:'CUT_RECOVERY_IDENTITY_INVALID',operation:'RECOVERY_POINT_ONLY'};
      if(String(recovered.reason||'').startsWith(MOVE_RESULT_PREFIX)&&!moveResult)return {ok:false,status:'CUT_RECOVERY_IDENTITY_INVALID',operation:'RECOVERY_POINT_ONLY'};
      if(!cellCut&&!cut&&!moveResult&&recovered.base_revision_id&&String(recovered.base_revision_id)!==String(adapter.identity().committedRevision))return {ok:false,status:'RECOVERY_BASE_REVISION_STALE',operation:'RECOVERY_POINT_ONLY'};
      let valid=false;try{valid=typeof document.title==='string'&&Array.isArray(document.blocks)&&adapter.mutationReceipt(document.blocks).valid}catch{};if(!valid)return {ok:false,status:'RECOVERY_DOCUMENT_INVALID',operation:'RECOVERY_POINT_ONLY'};
      // Use the same depth-safe canonical digest contract as stored document
      // reads. Recovery content is still independently verified before apply.
      const digestStatus=await verifyStoredDocumentDigest({document,digest:recovered.content_sha256});
      if(targetChanged())return stale();
      if(digestStatus!=='MATCH')return {ok:false,status:digestStatus==='MISMATCH'?'RECOVERY_CONTENT_CORRUPT':'RECOVERY_VALIDATION_UNAVAILABLE',operation:'RECOVERY_POINT_ONLY'};
      await refreshCustody(document.id);if(targetChanged())return stale();
      const custodyIssue=custodyGuard(document);if(custodyIssue)return {ok:false,status:custodyIssue,operation:'RECOVERY_POINT_ONLY'};
      const committedRevision=adapter.identity().committedRevision;
      if(cellCut){
        const pre=await readCellPreimage(document.id,cellCut.token);if(targetChanged())return stale();
        const expectedId=document.id+(cellCut.phase==='before'?'::cell-cut::':'::cell-cut-result::')+cellCut.token;
        if(!pre.ok||recoveryId!==expectedId||!exactContent(requestedSnapshot,{...pre.before,blocks:pre.after}))return {ok:false,status:'TABLE_CUT_RECOVERY_POST_CUT_STATE_CHANGED',operation:'RECOVERY_POINT_ONLY'};
        if(cellCut.phase==='result'&&!exactContent(document,{...pre.before,blocks:moveCellClipboard(pre.before.blocks,pre.meta,cellCut.targetTableId,cellCut.targetCellIds,{gap:cellCut.targetGap,legacy:cellCut.placementPolicy!=='lossless-v2'}).blocks}))return {ok:false,status:'TABLE_MOVE_RESULT_MISMATCH',operation:'RECOVERY_POINT_ONLY'};
      }else if(cut){
        // Reopen/committed cut recovery may restore the exact prior tree only
        // if the current document equals that tree minus its selected roots.
        if(recoveryId!==document.id+'::cut::'+cut.token)return {ok:false,status:'CUT_RECOVERY_IDENTITY_INVALID',operation:'RECOVERY_POINT_ONLY'};
        const removed=adapter.mutationKernel.apply(document.blocks,{type:'removeMany',blockIds:cut.roots});
        if(!removed.ok||removed.meta?.removedCount!==cut.roots.length)return {ok:false,status:'CUT_RECOVERY_FRAGMENT_INVALID',operation:'RECOVERY_POINT_ONLY'};
        const expected={...document,blocks:removed.blocks},observed={...requestedSnapshot,revision:document.revision};
        if(stringifyDeepJson(expected,{canonical:true})!==stringifyDeepJson(observed,{canonical:true}))return {ok:false,status:'CUT_RECOVERY_POST_CUT_STATE_CHANGED',operation:'RECOVERY_POINT_ONLY'};
      }else if(moveResult){
        if(recoveryId!==document.id+'::cut-result::'+moveResult.token)return {ok:false,status:'CUT_RECOVERY_IDENTITY_INVALID',operation:'RECOVERY_POINT_ONLY'};
        const pre=await readCutPreimage(document.id,moveResult.token);
        if(targetChanged())return stale();
        if(!pre.ok||JSON.stringify(pre.cut.roots)!==JSON.stringify(moveResult.roots)||!exactContent(requestedSnapshot,pre.after))return {ok:false,status:'CUT_RECOVERY_POST_CUT_STATE_CHANGED',operation:'RECOVERY_POINT_ONLY'};
        for(const block of pre.blocks)if(stringifyDeepJson(adapter.treeKernel.findRef(document.blocks,block.id)?.block,{canonical:true})!==stringifyDeepJson(block,{canonical:true}))return {ok:false,status:'CUT_RECOVERY_FRAGMENT_INVALID',operation:'RECOVERY_POINT_ONLY'};
      }else if(String(recovered.base_revision_id)!==String(committedRevision))return {ok:false,status:'RECOVERY_BASE_REVISION_STALE',operation:'RECOVERY_POINT_ONLY'};
      try{const result=adapter.transact('provider.recovery.restoreAsWorking',working=>applyStoredStructuredContent(working,document),{source:'StructuredPersistenceConsumerBinding'});if(result?.ok!==true)return {ok:false,status:result?.status||'RECOVERY_RESTORE_REJECTED',operation:'RECOVERY_POINT_ONLY'};return {ok:true,status:'RECOVERY_RESTORED_AS_WORKING',operation:'RECOVERY_POINT_ONLY',recoveryId,result,dirty:adapter.dirty,committedRevision}}
      catch(error){return {ok:false,status:'RECOVERY_DOCUMENT_INVALID',operation:'RECOVERY_POINT_ONLY',reason:String(error?.message||error)}}}

  };
  return adapter.persistence;
}

export function createStructuredConsumerAdapter(surface,libraryBundle=null,{document=null,persistenceClient=null,onPersistenceReceipt=null,inputDirectionBridge=null}={}){
  const initial=document?clone(document):structuredConsumerSeed(surface,libraryBundle);
  const adapter=new StructuredDocumentDomainAdapter({owner:surface==='library'?'LibraryDomainAdapter':surface==='learn'?'LearnDomainAdapter':'StructuredFoundationHost',domainKind:surface,document:initial,metadata:surface==='library'?{surface,sourceTruth:libraryBundle?.truth||'UNSPECIFIED',sourceClassification:libraryBundle?.classification||'UNSPECIFIED',canonicalSourceAdmitted:libraryBundle?.canonicalSourceAdmitted===true}:{surface,libraryIndependent:true},sourceBinding:{truth:surface==='library'?libraryBundle?.truth:null,classification:surface==='library'?libraryBundle?.classification:null,sources:surface==='library'?(initial.sources||[]):surface==='learn'?[{title:'Local learning fixture',kind:'Practice',status:'Unassessed'}]:[]},noteBinding:{route:`PERSONAL:CEP/${surface}`}});
  if(inputDirectionBridge)adapter.inputDirectionResolver.bridge=inputDirectionBridge;
  if(surface==='library')adapter.fixtureBundle=()=>libraryBundle;
  if(persistenceClient)bindStructuredPersistence(adapter,persistenceClient,{onReceipt:onPersistenceReceipt});
  return adapter;
}
