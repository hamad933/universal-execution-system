/** A successful transfer and its presentation are independent outcomes.
 * Use only AFTER the canonical mutation/transport has returned successfully.
 * Never retry or abandon a committed transfer because rendering failed. */
// A preferred text-only import is not an explicit Paste Plain command.
// Native structural intent must remain intact through an ordinary paste.
export function structuredClipboardRichMode(mode,preferred,intent,structuralCopy=false){
 if(mode)return mode==='source';
 return preferred!==false||!!(intent.nativeMove||intent.markedMove||structuralCopy&&(intent.nativeCopy||intent.markedCopy));
}
// Camera preparation must not acquire ownership of the clipboard transfer.
export function attemptClipboardPresentation(root,work){
 try{return work();}catch(error){
  root.dataset.clipboardPresentationPreparationError=String(error?.code||error?.message||error);
  return null;
 }
}
export function settleClipboardPresentation(root,present){
 try{
   const result=present();
   if(result==='pending'||result==='superseded'){
     delete root.dataset.clipboardPresentationError;
     root.dataset.clipboardPresentationReceipt=result==='pending'?'PRESENTATION_PENDING':'PRESENTATION_SUPERSEDED';
     return false;
   }
   if(result===false)throw Error('CLIPBOARD_VIEWPORT_NOT_REVEALED');
   delete root.dataset.clipboardPresentationError;
   root.dataset.clipboardPresentationReceipt='PRESENTATION_SETTLED';delete root.dataset.clipboardPresentationPreparationError;
   return true;
 }catch(error){
   root.dataset.clipboardPresentationReceipt='PRESENTATION_FAILED';
   root.dataset.clipboardPresentationError=String(error?.code||error?.message||error);
   // Keep a visible diagnostic without overwriting the authoritative transfer receipt.
   try{root.ownerDocument.defaultView?.CEPFoundation?.workspace?.status?.('Clipboard transfer completed; presentation needs recovery: '+root.dataset.clipboardPresentationError,'error');}catch{}
   return false;
 }
}
export type StructuredPasteMode='markdown'|'plain'|'source';
const pasteCompletions=new WeakMap();
export function settleStructuredPaste(event,result){
  const listeners=pasteCompletions.get(event);
  if(!listeners)return;
  pasteCompletions.delete(event);
  for(const complete of listeners)complete(result);
}
export function watchStructuredPaste(event:ClipboardEvent){
  return new Promise(resolve=>{
    const listeners=pasteCompletions.get(event)||[];
    listeners.push(resolve);pasteCompletions.set(event,listeners);
  });
}
const editorPasteModes=new WeakMap<ClipboardEvent,StructuredPasteMode>();
const admittedPasteGestures=new WeakSet<ClipboardEvent>();
export const isStructuredPasteGesture=(event:ClipboardEvent)=>event.isTrusted||admittedPasteGestures.has(event);

export function dispatchStructuredPaste(target:HTMLElement,data:DataTransfer,mode:StructuredPasteMode,{awaitCompletion=false,queue=false}={}){
  const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data});
  editorPasteModes.set(event,mode);
  if(queue)admittedPasteGestures.add(event);
  if(!awaitCompletion){target.dispatchEvent(event);return;}
  const completion=watchStructuredPaste(event);
  target.dispatchEvent(event);
  if(!event.defaultPrevented)settleStructuredPaste(event,{ok:false,code:'STRUCTURED_PASTE_TARGET_UNHANDLED'});
  return completion;
}

// Explicit text-only commands must inspect the same OS clipboard item before
// projecting it to text. A structural cut may not be silently downgraded.
import {retainStructuredClipboardIntent,CEP_STRUCTURED_CLIPBOARD_MIME,readCoherentStructuredClipboardItem} from './clipboard-owner.js';
import {imageMimeTypes} from './image.js';
import {confirmedStructuredSystemCopy,structuredSystemCopyCurrent} from '../global/system-clipboard.js';
import {recoverStructuredClipboardPortable} from './clipboard-owner.js';
import {losslessJson} from './json-text.js';
/** Re-read the actual OS item after the pending copy, never replay a cached projection. */
export async function readPendingStructuredCopy(doc,ticket){
  const token=await confirmedStructuredSystemCopy(ticket);
  const data=await readStructuredSystemPaste(doc);
  const intent=retainStructuredClipboardIntent(data,doc);
  const portable=intent.portable|| (intent.markedCopy?await recoverStructuredClipboardPortable(data.getData('text/html'),doc):null);
  if(!structuredSystemCopyCurrent(ticket)||portable?.source?.copyToken!==token||intent.nativeMove||intent.markedMove)
    throw Error('STRUCTURED_COPY_CLIPBOARD_CHANGED');
  if(!intent.portable){
    data.setData('web '+CEP_STRUCTURED_CLIPBOARD_MIME,losslessJson(portable));
    retainStructuredClipboardIntent(data,doc);
  }
  return data;
}
export async function readStructuredSystemPaste(doc,{textOnly=false}={}){
  const clipboard=doc.defaultView.navigator.clipboard;
  if(typeof clipboard?.read==='function'){
    const items=await clipboard.read(),{data,item}=await readCoherentStructuredClipboardItem(items);
    // The native item is now a coherent, privately captured DataTransfer.
    // Reuse its admitted representation through the subsequent paste bridge.
    const intent=retainStructuredClipboardIntent(data,doc);
    if(textOnly){
      if(intent.nativeMove||intent.markedMove)throw Error('STRUCTURED_MOVE_NATIVE_TARGET_REQUIRED');
      const plain=new DataTransfer();plain.setData('text/plain',data.getData('text/plain'));return plain;
    }
    const nativeIntent=intent.nativeMove||intent.markedMove||intent.nativeCopy||intent.markedCopy;
    for(const imageItem of items){
      // Multiple image MIME representations of one ClipboardItem describe
      // that same item. Do not insert one image for every alternative.
      const type=imageItem.types.find(type=>imageMimeTypes.includes(type));
      if(!type)continue;
      if(nativeIntent&&imageItem!==item)throw Error('STRUCTURED_CLIPBOARD_MULTIPLE_ITEMS_AMBIGUOUS');
      data.items.add(new File([await imageItem.getType(type)],'clipboard-image',{type}));
    }
    return data;
  }
  if(typeof clipboard?.readText!=='function')throw Error('SYSTEM_CLIPBOARD_UNAVAILABLE');
  if(globalThis.ClipboardItem?.supports?.('web '+CEP_STRUCTURED_CLIPBOARD_MIME))throw Error('STRUCTURED_CLIPBOARD_INTENT_UNVERIFIABLE');
  const data=new DataTransfer();data.setData('text/plain',await clipboard.readText());return data;
}
export function structuredPasteMode(event:ClipboardEvent){return editorPasteModes.get(event);}
