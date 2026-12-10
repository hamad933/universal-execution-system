import {writeRichFormats,writeHtmlClipboard,supportsWebClipboardMime} from '../global/system-clipboard.js';
import {captureSharedWorkingSnapshot,sameDomainWorkingSnapshots} from '../../adapters/persistence/working-snapshot.js';
// One in-memory transfer session per actual domain owner and channel. OS wire identity
// stays unchanged; the successful one-use move changes only its admitted effective intent.
const sessions=new WeakMap();
export function spatialClipboardSession(owner,channel){
 let channels=sessions.get(owner);if(!channels)sessions.set(owner,channels=new Map());
 let session=channels.get(channel);if(!session)channels.set(channel,session={capture:null,captureAttempt:null,pasteTail:null,busy:false,unsettled:new Map(),activePasteTarget:null});
 return session;
}
// The exact MIME and HTML marker must survive the native transport. A
// delayed native acknowledgement cannot replace a later spatial capture.
export async function writeSpatialClipboardCapture(session,capture,mime){
 session.captureAttempt=capture;
 const transport=supportsWebClipboardMime(mime)?await writeRichFormats({'text/plain':new Blob([capture.plain],{type:'text/plain'}),'text/html':new Blob([capture.html],{type:'text/html'}),['web '+mime]:new Blob([capture.wire],{type:mime})}):await writeHtmlClipboard(capture.plain,capture.html);
 if(!transport.ok)return transport;
 if(session.captureAttempt!==capture)return {ok:false,code:'SPATIAL_CLIPBOARD_CAPTURE_SUPERSEDED'};
 session.capture=capture;return transport;
}
export function spatialClipboardIntent(capture){return capture.moveSettled===true?'copy':capture.intent??capture.data?.intent;}
export function recordSpatialClipboardMutation(capture,intent,result,scope){
 if(capture.pending)throw Error('SPATIAL_CLIPBOARD_MUTATION_ALREADY_PENDING');
 capture.pending={intent,result,scope};
}
export async function reconcileSpatialClipboard(capture,scope,save,isCurrent=()=>true){
 const pending=capture.pending;
 if(!pending||pending.scope!==scope||!isCurrent())return {ok:false,code:'SPATIAL_CLIPBOARD_PENDING_SCOPE_MISMATCH',persistencePending:!!pending};
 let receipt;
 try{receipt=await save();}catch(error){return {...pending.result,ok:false,code:error?.code||error?.message||'SPATIAL_CLIPBOARD_SAVE_UNCONFIRMED',mutated:true,persistencePending:true};}
 // The save was requested after this exact mutation. Its captured generation
 // proves the transfer even when an unrelated newer generation is still dirty.
 if(receipt?.ok===true&&receipt.readback===true&&(receipt.persisted===true||receipt.persistedCapturedState===true)){
  if(pending.intent==='cut')capture.moveSettled=true;
  capture.pending=null;
  return {...pending.result,ok:true,receipt,moveSettled:capture.moveSettled===true};
 }
 return {...pending.result,ok:false,code:receipt?.code||receipt?.saveState||'SPATIAL_CLIPBOARD_SAVE_UNCONFIRMED',receipt,mutated:true,persistencePending:true};
}

/** Presentation recovery is independent of the canonical transfer and save.
 * Keep the existing scope/readback checks; never convert a UI exception into
 * a failed move or retry a mutation that has already been admitted. */
export async function settleSpatialTransferPresentation(capture,scope,save,isCurrent,present,report,afterSave=undefined){
 let presentationError=null;
 const presentation=async(action)=>{if(!action)return;try{await action();}catch(error){presentationError=String(error?.code||error?.message||error);try{report?.(presentationError);}catch{}}};
 await presentation(present);
 const result=await reconcileSpatialClipboard(capture,scope,save,save.recover?()=>true:isCurrent);
 if(result.ok)await presentation(afterSave);
 return {...result,presentationReceipt:presentationError?'PRESENTATION_FAILED':'PRESENTATION_SETTLED',...(presentationError?{presentationError}:{})};
}

// Pin the original provider slot and exact admitted working value. An inactive UI
// is not grounds to discard a pending operation or save a different scope.
export function createSpatialClipboardSave(owner,save,scopeCurrent){
 let witness=null;
 const invoke=async()=>{
  if(!scopeCurrent())return {ok:false,code:'SPATIAL_CLIPBOARD_PENDING_SCOPE_MISMATCH'};
  if(!witness){
   const binding=owner.workingPersistenceBinding,provider=binding?.client||owner.persistence,stateId=binding?.stateId||owner.workingStateId||'current';
   const snapshot=captureSharedWorkingSnapshot(owner.workingState({readonlySnapshots:true}),{cacheCanonical:false});
   witness={provider,stateId,snapshot,baseRevision:provider?.versions?.get(stateId)};
  }
  return save();
 };
 invoke.recover=async()=>{
  if(!witness)return invoke();
  const {provider,stateId,snapshot,baseRevision}=witness;
  if(!provider?.reconcileSave)return {ok:false,code:'SPATIAL_CLIPBOARD_PROVIDER_RECOVERY_UNAVAILABLE'};
  const receipt=await provider.reconcileSave(stateId,snapshot,null,{allowHistoricalCapturedState:true});
  if(receipt?.ok===true&&receipt.readback===true&&(receipt.persisted===true||receipt.persistedCapturedState===true))return {...receipt,persistedCapturedState:true};
  // Only a proven non-commit of this exact value may re-enter the normal save path.
  // Never write a stale snapshot back over a later generation or another scope.
  if(receipt?.knownNotCommitted===true&&scopeCurrent()&&provider.versions?.get(stateId)===baseRevision&&sameDomainWorkingSnapshots(owner.workingState({readonlySnapshots:true}),snapshot))return save();
  return receipt;
 };
 invoke.slot=()=>witness?{provider:witness.provider,stateId:witness.stateId}:null;
 return invoke;
}

/** Each deliberate gesture has its own FIFO admission. Durability recovery of
 * a previous admitted move is not a substitute for executing the new gesture.
 * Scope/target checks are evaluated before mutation, not at a later focus. */
export function enqueueSpatialClipboardPaste(session,capture,scope,isCurrent,save,admit,apply){
 const operation={capture,scope,isCurrent,save};
 const run=async()=>{
  for(const [key,previous] of session.unsettled){
   if(!previous.capture.pending){session.unsettled.delete(key);continue;}
   const recover=previous.save.recover;
   const receipt=await reconcileSpatialClipboard(previous.capture,previous.scope,recover||previous.save,recover?()=>true:previous.isCurrent);
   if(receipt.ok){session.unsettled.delete(key);continue;}
   // Distinct scopes can proceed through their own normal provider CAS. A
   // repeated gesture for the exact unresolved capture must never replay it.
   if(previous.capture===capture||previous.scope===scope)return {...receipt,acceptedNewPaste:false};
  }
  if(!admit())return {ok:false,code:'SPATIAL_CLIPBOARD_TARGET_CHANGED',acceptedNewPaste:false};
  if(capture.pending){const receipt=await reconcileSpatialClipboard(capture,scope,save,isCurrent);if(!receipt.ok)return {...receipt,acceptedNewPaste:false};if(!admit())return {ok:false,code:'SPATIAL_CLIPBOARD_TARGET_CHANGED',acceptedNewPaste:false};}
  try{return await apply();}finally{if(capture.pending)session.unsettled.set(capture,operation);}
 };
 const work=Promise.resolve(session.pasteTail).catch(()=>undefined).then(run),tail=work.then(()=>undefined,()=>undefined);
 session.pasteTail=tail;session.busy=true;
 void tail.then(()=>{if(session.pasteTail===tail){session.pasteTail=null;session.busy=false;session.activePasteTarget=null;}});
 return work;
}
