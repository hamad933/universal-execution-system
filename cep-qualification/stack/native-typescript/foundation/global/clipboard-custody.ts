// An OS HTML witness is useful only with the exact payload issued in this live
// application. The HTML never contains or authorizes canonical JSON.
const fallbackStore='active-clipboard';
const fallbackPointer='cep:structured:clipboard-fallback';
function fallbackTransaction(mode,action){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('cep-structured-clipboard',1);
  open.onupgradeneeded=()=>open.result.createObjectStore(fallbackStore);
  open.onerror=()=>reject(open.error);
  open.onblocked=()=>reject(Error('CLIPBOARD_FALLBACK_STORAGE_UNAVAILABLE'));
  open.onsuccess=()=>{
   const db=open.result;
   const tx=db.transaction(fallbackStore,mode);
   const result=action(tx.objectStore(fallbackStore));
   tx.oncomplete=()=>{db.close();resolve(result.result);};
   tx.onabort=()=>{db.close();reject(tx.error);};
  };
 });
}
const clipboardText=value=>String(value??'').replace(/\r\n?/g,'\n');
export async function persistClipboardFallback(attempt,nonce,mime,wire,plain){
 if(lastWritten!==attempt)return false;
 try{
  await fallbackTransaction('readwrite',store=>store.put({nonce,mime,wire,plain:clipboardText(plain)},'current'));
  if(lastWritten!==attempt)return false;
  localStorage.setItem(fallbackPointer,nonce);
  return true;
 }catch{return false;}
}
export async function recoverClipboardFallback(html,plain,doc,mime,token){
 if(!token)return null;
 const template=doc.createElement('template');template.innerHTML=html;
 const markers=template.content.querySelectorAll('[data-cep-clipboard-custody]');
 if(markers.length!==1||markers[0].getAttribute('data-cep-clipboard-custody')!==token)return null;
 try{
  if(localStorage.getItem(fallbackPointer)!==token)return null;
  const record=await fallbackTransaction('readonly',store=>store.get('current')) as any;
  return record?.nonce===token&&record.mime===mime&&record.plain===clipboardText(plain)?record.wire:null;
 }catch{return null;}
}
let epoch=0;
let lastWritten=0;
let captured=null;
const sessionKey='cep.clipboard.bound-html.v1';
function retainSessionWitness(value){
 try{const storage=globalThis.sessionStorage;storage.removeItem(sessionKey);if(value)storage.setItem(sessionKey,JSON.stringify({nonce:value.nonce,mime:value.mime,wire:value.wire}));return true;}catch{return false;}
}
function sessionWitness(doc){
 try{const value=JSON.parse(doc.defaultView?.sessionStorage?.getItem(sessionKey)||'null');return value&&typeof value.nonce==='string'&&typeof value.mime==='string'&&typeof value.wire==='string'?value:null;}catch{return null;}
}
const receipts=new WeakMap();
export function beginClipboardCustody(){return ++epoch;}
export function noteClipboardWrite(attempt){
  if(attempt<lastWritten)return false;
  if(attempt>lastWritten){
    captured=null;retainSessionWitness(null);
    try{globalThis.localStorage?.removeItem(fallbackPointer);}catch{/* In-memory clipboard remains available. */}
  }
  lastWritten=attempt;
  return true;
}
export function completeClipboardCustody(attempt,receipt){
 if(receipt?.ok!==true)return receipt;
 if(attempt!==lastWritten)return {...receipt,ok:false,code:'CLIPBOARD_WRITE_SUPERSEDED'};
 return receipt;
}
export function sealClipboardCustody(attempt,nonce,mime,wire,projection,receipt){
 if(receipt?.ok!==true)return receipt;
 if(!noteClipboardWrite(attempt))return {...receipt,ok:false,code:'CLIPBOARD_WRITE_SUPERSEDED'};
 captured={nonce,mime,wire,attempt};
 const retained=retainSessionWitness(captured);
 receipt={...receipt,realmRecovery:retained?'PAGE_SESSION':'LIVE_REALM_ONLY'};
 receipts.set(receipt,{projection,wire:projection.customData,attempt});
 return receipt;
}
export function hasStructuredNativeCustody(projection,receipt){
 if(receipt?.ok!==true||!projection?.customMime||!projection?.customData)return false;
 const bound=receipts.get(receipt);
 return !!bound&&bound.attempt===lastWritten&&bound.projection===projection&&bound.wire===projection.customData&&receipt.types?.includes('text/html');
}
export function readBoundClipboardWire(html,doc,mime,transferToken=null,parsedContent=null){
 if(!html||!html.includes('data-cep-clipboard-custody'))return null;
 if(!parsedContent){const template=doc.createElement('template');template.innerHTML=html;parsedContent=template.content;}
 const markers=parsedContent.querySelectorAll('[data-cep-clipboard-custody]');
 if(!markers.length)return null;
 if(markers.length!==1)throw Error('STRUCTURED_CLIPBOARD_CUSTODY_CHANGED');
 const token=markers[0].getAttribute('data-cep-clipboard-custody');
 if(captured?.mime===mime&&token===captured.nonce)return captured.wire;
 const session=sessionWitness(doc);
 if(!captured&&session?.mime===mime&&token===session.nonce)return session.wire;
 // A different editor realm can recover only the matching real custom item.
 // The HTML token identifies what to recover, but cannot confer custody.
 if(transferToken&&token===transferToken)return null;
 throw Error('STRUCTURED_CLIPBOARD_CUSTODY_CHANGED');
}
