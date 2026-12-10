import {writeRichFormats,writeHtmlClipboard,supportsWebClipboardMime} from '../global/system-clipboard.js';
// One in-memory transfer session per actual domain owner and channel. OS wire identity
// stays unchanged; the successful one-use move changes only its admitted effective intent.
const sessions=new WeakMap();
export function spatialClipboardSession(owner,channel){
 let channels=sessions.get(owner);if(!channels)sessions.set(owner,channels=new Map());
 let session=channels.get(channel);if(!session)channels.set(channel,session={capture:null,captureAttempt:null,pasteTail:null,busy:false,unsettled:null,activePasteTarget:null});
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
 const result=await reconcileSpatialClipboard(capture,scope,save,isCurrent);
 if(result.ok)await presentation(afterSave);
 return {...result,presentationReceipt:presentationError?'PRESENTATION_FAILED':'PRESENTATION_SETTLED',...(presentationError?{presentationError}:{})};
}

/** Each deliberate gesture has its own FIFO admission. Durability recovery of
 * a previous admitted move is not a substitute for executing the new gesture.
 * Scope/target checks are evaluated before mutation, not at a later focus. */
export function enqueueSpatialClipboardPaste(session,capture,scope,isCurrent,save,admit,apply){
 const operation={capture,scope,isCurrent,save};
 const run=async()=>{
  const previous=session.unsettled;
  if(previous?.capture.pending){
   if(!previous.isCurrent())return {ok:false,code:'SPATIAL_CLIPBOARD_PREVIOUS_OWNER_PENDING',persistencePending:true,acceptedNewPaste:false};
   const receipt=await reconcileSpatialClipboard(previous.capture,previous.scope,previous.save,previous.isCurrent);
   if(!receipt.ok)return {...receipt,acceptedNewPaste:false};
   if(session.unsettled===previous)session.unsettled=null;
  }
  if(!admit())return {ok:false,code:'SPATIAL_CLIPBOARD_TARGET_CHANGED',acceptedNewPaste:false};
  if(capture.pending){const receipt=await reconcileSpatialClipboard(capture,scope,save,isCurrent);if(!receipt.ok)return {...receipt,acceptedNewPaste:false};if(!admit())return {ok:false,code:'SPATIAL_CLIPBOARD_TARGET_CHANGED',acceptedNewPaste:false};}
  try{return await apply();}finally{if(capture.pending)session.unsettled=operation;}
 };
 const work=Promise.resolve(session.pasteTail).catch(()=>undefined).then(run),tail=work.then(()=>undefined,()=>undefined);
 session.pasteTail=tail;session.busy=true;
 void tail.then(()=>{if(session.pasteTail===tail){session.pasteTail=null;session.busy=false;session.activePasteTarget=null;}});
 return work;
}
