import {verifyStoredDocumentDigest} from '../foundation/structured/json-text.js';

// One browser-realm registry per official provider. Weak references retain
// neither unmounted editors nor document bodies. Only explicit paired travel
// walks live participants; ordinary history remains synchronous and local.
const scopes=new Map();
const uncertain=reply=>reply?.httpStatus===0||['RUNTIME_UNAVAILABLE','RUNTIME_TIMEOUT','INVALID_JSON_RESPONSE'].includes(reply?.code);
const failed=(code,extra={})=>({ok:false,changed:false,code,status:code,...extra});
const ownRevision=(entry,id)=>id===entry.sourceDocumentId?entry.sourceRevision:entry.targetRevision;
const frameId=(owner,id)=>{const state=owner.transactionOwner.documents.get(id);return state?.history[state.historyIndex]?.id||null;};
function scopeFor(key){
 if(!scopes.has(key))scopes.set(key,{owners:new Set(),boundaries:new Map(),pending:new Set(),active:new Set(),uncertain:new Map()});
 return scopes.get(key);
}
export function bindCrossDocumentHistory(adapter,client,custody){
 const scope=scopeFor(client.baseUrl||client),owner=adapter.transactionOwner,anchor=new Map(),binding={ref:new WeakRef(adapter),anchor};
 scope.owners.add(binding);
 const participants=ids=>{
  const result=[];
  for(const item of scope.owners){const a=item.ref.deref();if(!a){scope.owners.delete(item);continue;}
   for(const id of ids)if(a.transactionOwner.documents.has(id))result.push({adapter:a,id,binding:item,state:a.transactionOwner.documents.get(id)});
  }
  return result;
 };
 const remember=entry=>{
  if(!entry?.token||entry.sourceDocumentId===entry.targetDocumentId||!['MOVED','UNDONE'].includes(entry.state))return;
  const ids=[entry.sourceDocumentId,entry.targetDocumentId];
  for(const id of ids)scope.boundaries.set(id,entry);
  for(const item of participants(ids))if(!item.state.dirty&&item.state.committedRevision===ownRevision(entry,item.id)){
   item.binding.anchor.set(item.id,{token:entry.token,epoch:entry.epoch,frameId:frameId(item.adapter,item.id)});
  }
 };
 const boundary=(id,action)=>{
  const entry=scope.boundaries.get(id),mark=anchor.get(id);
  if(!entry||!mark||mark.token!==entry.token||mark.epoch!==entry.epoch||mark.frameId!==frameId(adapter,id)||entry.state!==(action==='undo'?'MOVED':'UNDONE'))return null;
  return entry;
 };
 const descriptor=owner.descriptor.bind(owner);
 owner.descriptor=(id=owner.activeDocumentId)=>{
  const result=descriptor(id);
  return {...result,canUndo:result.canUndo||!!boundary(id,'undo'),canRedo:result.canRedo||!!boundary(id,'redo')};
 };
 owner.coordinatedHistoryGuard=(id,action)=>boundary(id,action)?'STRUCTURED_COORDINATED_HISTORY_REQUIRED':null;
 const travel=async(action,entry)=>{
  const ids=[entry.sourceDocumentId,entry.targetDocumentId],key=entry.token+':'+entry.epoch+':'+action;
  const existing=scope.uncertain.get(key);
  if(ids.some(id=>scope.active.has(id))||ids.some(id=>scope.pending.has(id))&&!existing)return failed('STRUCTURED_MOVE_IN_FLIGHT');
  if(!entry.available)return failed('STRUCTURED_CROSS_HISTORY_STALE');
  const owners=participants(ids),pins=[];
  for(const item of owners){
   const s=item.state;
   if(s.dirty||s.commitInFlight||s.committedRevision!==ownRevision(entry,item.id))return failed('STRUCTURED_CROSS_HISTORY_PARTICIPANT_DIRTY_OR_STALE',{documentId:item.id});
   pins.push({...item,revision:s.workingRevision,committed:s.committedRevision,frame:frameId(item.adapter,item.id)});
  }
  if(!pins.some(pin=>pin.adapter===adapter&&pin.id===owner.activeDocumentId))return failed('STRUCTURED_CROSS_HISTORY_TARGET_CHANGED');
  const input=existing||{token:entry.token,action,epoch:entry.epoch,sourceRevision:entry.sourceRevision,targetRevision:entry.targetRevision,requestId:crypto.randomUUID()};
  const stillCurrent=()=>pins.every(pin=>{const s=pin.adapter.transactionOwner.documents.get(pin.id);return s===pin.state&&!s.dirty&&!s.commitInFlight&&s.workingRevision===pin.revision&&s.committedRevision===pin.committed&&frameId(pin.adapter,pin.id)===pin.frame;});
  for(const id of ids){scope.pending.add(id);scope.active.add(id);}
  let retain=false;
  try{
   let reply;
   try{reply=await client.request('POST','/v1/persistence/cross-document-history',existing?{...input,reconcileOnly:true}:input);}
   catch(error){reply={ok:false,httpStatus:0,code:error?.code||'RUNTIME_UNAVAILABLE'};}
   if(uncertain(reply)&&!existing){
    try{reply=await client.request('POST','/v1/persistence/cross-document-history',{...input,reconcileOnly:true});}
    catch(error){reply={ok:false,httpStatus:0,code:error?.code||'RUNTIME_UNAVAILABLE'};}
   }
   if(uncertain(reply)){retain=true;scope.uncertain.set(key,input);return failed('STRUCTURED_CROSS_HISTORY_RECONCILIATION_REQUIRED',{reconciliationRequired:true});}
   if(!reply?.ok){scope.uncertain.delete(key);return failed(reply?.code||'STRUCTURED_CROSS_HISTORY_COMMIT_FAILED');}
   // A successful write must be independently read back for BOTH participants
   // before any local working copy or history cursor is advanced.
   const next=reply.coordinatedHistory,valid=reply.persisted===true&&reply.committed===true&&reply.operation==='STRUCTURED_CROSS_DOCUMENT_HISTORY'&&reply.action===action&&reply.requestId===input.requestId&&next?.token===entry.token&&next.epoch===entry.epoch+1&&next.state===(action==='undo'?'UNDONE':'MOVED')&&next.sourceDocumentId===ids[0]&&next.targetDocumentId===ids[1]&&next.available===true&&reply.source?.documentId===ids[0]&&reply.target?.documentId===ids[1]&&reply.source.revisionId===next.sourceRevision&&reply.target.revisionId===next.targetRevision&&Array.isArray(reply.custody);
   if(!valid){retain=true;scope.uncertain.set(key,input);return failed('STRUCTURED_CROSS_HISTORY_RECEIPT_INVALID',{providerCommitted:true,reconciliationRequired:true});}
   const observed=await Promise.all(ids.map(id=>client.readDocument(id)));
   for(let i=0;i<ids.length;i++){
    const side=i===0?reply.source:reply.target,read=observed[i];
    if(read?.ok!==true||read.document?.id!==ids[i]||read.revisionId!==side.revisionId||read.digest!==side.digest||await verifyStoredDocumentDigest(read)!=='MATCH'){
     retain=true;scope.uncertain.set(key,input);return failed('STRUCTURED_CROSS_HISTORY_READBACK_UNCONFIRMED',{providerCommitted:true,reconciliationRequired:true});
    }
   }
   if(!stillCurrent()){retain=true;scope.uncertain.set(key,input);return failed('STRUCTURED_CROSS_HISTORY_LOCAL_CONFLICT',{providerCommitted:true,reconciliationRequired:true});}
   // All owners are pinned and fenced; apply all verified snapshots first,
   // then project only the active documents. Never re-render an inactive
   // participant through another document's host.
   for(const row of reply.custody)if(typeof row.documentId==='string'&&Array.isArray(row.lockedIds))custody.set(row.documentId,new Set(row.lockedIds));
   for(const pin of pins){
    const read=observed[ids.indexOf(pin.id)],applied=pin.adapter.transactionOwner.admitCoordinatedHistory({document:read.document,revisionId:read.revisionId,expectedCommittedRevision:pin.committed,expectedWorkingRevision:pin.revision,action});
    if(!applied.ok)throw Error(applied.code||'STRUCTURED_CROSS_HISTORY_LOCAL_CONFLICT');
   }
   remember(next);scope.uncertain.delete(key);
   for(const pin of pins)if(pin.adapter.identity().id===pin.id){pin.adapter._project();pin.adapter.presentationBridge?.markSaved?.(ownRevision(next,pin.id));}
   // The note catalog owns the note-window projection, not the history service.
   const f=globalThis.window?.CEPFoundation;
   if(f?.notesCatalog?.rows&&f?.api?.syncNoteFromCanonical){
    let changed=false;
    for(const [noteId,row] of f.notesCatalog.rows.entries())if(ids.includes(row.document_id)){f.api.syncNoteFromCanonical(noteId);f.notesCatalog.projectStatus?.(noteId,'saved');changed=true;}
    if(changed)f.api.renderNotes?.();
   }
   return {...reply,changed:true,status:action==='undo'?'UNDONE':'REDONE',projection:owner.projection()};
  }catch(error){retain=true;scope.uncertain.set(key,input);return failed(error?.code||error?.message||'STRUCTURED_CROSS_HISTORY_RECONCILIATION_REQUIRED',{reconciliationRequired:true});}
  finally{for(const id of ids){scope.active.delete(id);if(!retain)scope.pending.delete(id);}}
 };
 // Exchange admission shares the existing provider-scoped participants and
 // fence. Only the explicitly changed source document is pinned here.
 const captureTransferParticipants=id=>{
  const pins=participants([id]).map(item=>({...item,revision:item.state.workingRevision,committed:item.state.committedRevision,frame:frameId(item.adapter,id)}));
  if(pins.some(pin=>pin.state.dirty||pin.state.commitInFlight))return failed('STRUCTURED_MOVE_SOURCE_CHANGED');
  return {ok:true,pins};
 };
 const verifyTransferParticipants=(pins,revision)=>pins.every(pin=>{const state=pin.adapter.transactionOwner.documents.get(pin.id);return state===pin.state&&!state.dirty&&!state.commitInFlight&&state.workingRevision===pin.revision&&state.committedRevision===pin.committed&&pin.committed===revision&&frameId(pin.adapter,pin.id)===pin.frame;});
 const admitTransferParticipants=(pins,observed,receipt)=>{
  if(!verifyTransferParticipants(pins,receipt.sourceBaseRevision))return failed('STRUCTURED_MOVE_SOURCE_LOCAL_CONFLICT');
  for(const pin of pins){
   const applied=pin.adapter.transactionOwner.admitProviderCommittedTransaction({document:observed.document,receipt:{ok:true,persisted:true,committed:true,committedRevision:observed.revisionId,digest:observed.digest},expectedCommittedRevision:pin.committed,expectedWorkingRevision:pin.revision,label:'Cross-document cell exchange'});
   if(!applied.ok)return failed(applied.status||'STRUCTURED_MOVE_SOURCE_LOCAL_CONFLICT');
  }
  for(const pin of pins)if(pin.adapter.identity().id===pin.id){pin.adapter._project();pin.adapter.presentationBridge?.markSaved?.(observed.revisionId);}
  return {ok:true};
 };
 return {pending:scope.pending,remember,captureTransferParticipants,verifyTransferParticipants,admitTransferParticipants,route:(action,original,args)=>{const entry=boundary(owner.activeDocumentId,action);return entry?travel(action,entry):original(...args);}};
}
