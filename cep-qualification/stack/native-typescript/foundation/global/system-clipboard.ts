import {embedPortableClipboardImages} from '../structured/image.js';
import {losslessJson} from '../structured/json-text.js';
import {beginClipboardCustody,noteClipboardWrite,completeClipboardCustody,persistClipboardFallback,sealClipboardCustody,hasStructuredNativeCustody} from './clipboard-custody.js';
export function supportsWebClipboardMime(mime){return !!mime&&typeof navigator.clipboard?.write==='function'&&!!globalThis.ClipboardItem&&ClipboardItem.supports?.('web '+mime)===true;}
// Use an actual OS HTML clipboard, never a plaintext-only substitute for a move.
export async function writeHtmlClipboard(plain,html,onWrite=()=>{}){
 if(navigator.clipboard?.write&&globalThis.ClipboardItem){
  const data=Promise.resolve(html).then(value=>new Blob([value],{type:'text/html'}));
  void data.catch(()=>{});
  const [transport]=await Promise.all([writeRichFormats({'text/plain':new Blob([plain],{type:'text/plain'}),'text/html':data},onWrite),data]);
  return {...transport,mode:'formatted',types:['text/plain','text/html']};
 }
 const foundation=globalThis.CEPFoundation,client=foundation?.persistence?.client||foundation?.notesCatalog?.client;
 const body=await html;
 if(!client||plain.length>524288||body.length>1048576)throw Error('SYSTEM_CLIPBOARD_UNAVAILABLE');
 const receipt=await client.request('POST','/v1/platform/terminal-clipboard',{plain,html:body});
 if(receipt?.ok!==true)throw Error(receipt?.code||'NATIVE_SYSTEM_CLIPBOARD_UNCONFIRMED');
 onWrite();
 return {ok:true,mode:'formatted',types:['text/plain','text/html'],nativeClipboard:receipt};
}
export function nativeTextSelectionWithin(target){
 const s=target?.ownerDocument?.getSelection();
 return !!(s&&!s.isCollapsed&&s.anchorNode&&s.focusNode&&target.contains(s.anchorNode)&&target.contains(s.focusNode));
}

// Native keyboard events take precedence. A noneditable structural owner may
// not receive a browser clipboard event; use its exact pinned command only
// when that physical chord was not claimed. Never replay a claimed operation.
const clipboardKeyOwners=new WeakSet<KeyboardEvent>();
type ClipboardKeyTicket={target:EventTarget;intent:string;nativeEvent:Event|null;current:()=>boolean};
type ClipboardKeyQueue={tickets:ClipboardKeyTicket[];observe:(event:Event)=>void};
const pendingClipboardKeys=new WeakMap<Document,ClipboardKeyQueue>();
export function structuralClipboardKey(event:KeyboardEvent){
 if(!event.isTrusted||event.defaultPrevented||event.isComposing||event.repeat||!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.getModifierState?.('AltGraph'))return null;
 const target=event.target as Element;
 if(!target?.closest||target.closest('input,textarea,select,[contenteditable=true],.xterm,[data-input-owner]'))return null;
 const key=event.code==='KeyC'?'c':event.code==='KeyX'?'x':event.code==='KeyV'?'v':event.key.toLowerCase();
 return key==='c'?'copy':key==='x'?'cut':key==='v'?'paste':null;
}
export function nativeClipboardKeyFallback(event:KeyboardEvent,intent:string,current:()=>boolean,invoke:()=>unknown){
 if(clipboardKeyOwners.has(event))return false;
 const doc=(event.target as Element)?.ownerDocument;
 if(!doc)return false;
 clipboardKeyOwners.add(event);
 let queue=pendingClipboardKeys.get(doc);
 if(!queue){
  const tickets:ClipboardKeyTicket[]=[];
  const observe=(e:Event)=>{
   if(!e.isTrusted)return;
   const candidates=tickets.filter(item=>item.intent===e.type&&!item.nativeEvent);
   const newest=candidates.reverse();
   const owner=newest.find(item=>item.target===e.target)||
    (e.target===doc.body?newest.find(item=>!((item.target as Node)?.isConnected)&&item.current()):null);
   if(owner)owner.nativeEvent=e;
  };
  queue={tickets,observe};pendingClipboardKeys.set(doc,queue);
  for(const type of ['copy','cut','paste'])doc.addEventListener(type,observe,true);
 }
 const {tickets,observe}=queue;
 const ticket:ClipboardKeyTicket={target:event.target,intent,nativeEvent:null,current};
 tickets.push(ticket);
 doc.defaultView!.setTimeout(()=>{
  tickets.splice(tickets.indexOf(ticket),1);
  if(!tickets.length){for(const type of ['copy','cut','paste'])doc.removeEventListener(type,observe,true);pendingClipboardKeys.delete(doc);}
  if(!event.defaultPrevented&&!ticket.nativeEvent?.defaultPrevented&&current())invoke();
 },0);
 return true;
}

export function hasStructuredClipboardImages(projection){
  if(typeof projection?.html==='string'&&projection.html.includes('data-cep-image-asset='))return true;
  const pending=Array.isArray(projection?.canonicalPayload?.blocks)?projection.canonicalPayload.blocks.slice():[];
  while(pending.length){const block=pending.pop();if(block?.type==='image')return true;if(Array.isArray(block?.children))for(const child of block.children)pending.push(child);}
  return false;
}

/** Never clear a rich image selection after a text-only or nonportable transfer. */
export function assertStructuredImageCutProjection(projection){
  if(hasStructuredClipboardImages(projection)&&(!projection.html?.includes('data-cep-image-asset=')||!projection.customMime||!projection.customData))throw Error('IMAGE_CUT_REQUIRES_PORTABLE_CLIPBOARD');
}

// Bind native source metadata removal to this successful clipboard write.
// Once the browser has written, a normalization failure is not a reason to
// retry the copy through a different format and overwrite a newer clipboard.
export async function writeRichFormats(formats,onWrite=()=>{}){
  const foundation=globalThis.CEPFoundation,client=foundation?.persistence?.client||foundation?.notesCatalog?.client;
  const witnessType='web application/x-cep-clipboard-write-witness';
  const normalize=!!formats['text/html']&&!!client&&/Windows/i.test(navigator.userAgent)&&!/HeadlessChrome/i.test(navigator.userAgent)&&ClipboardItem.supports?.(witnessType);
  const witness=normalize?crypto.randomUUID():null;
  const item=witness?{...formats,[witnessType]:new Blob([witness],{type:'application/x-cep-clipboard-write-witness'})}:formats;
  await navigator.clipboard.write([new ClipboardItem(item)]);
  onWrite();
  if(!witness)return {ok:true,attribution:'NATIVE_NORMALIZATION_NOT_APPLICABLE'};
  let result;
  try{
    // Browser completion may precede release of the native clipboard lock
    // for a large delayed-rendered format. Only retry explicit lock contention;
    // every native attempt checks the same exact witness before any write.
    for(const delay of [0,12,32,72,140]){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      result=await client.request('POST','/v1/platform/clipboard-no-source-url',{witness});
      if(result?.code!=='CLIPBOARD_NATIVE_BUSY')break;
    }
  }
  catch{/* A browser write may be complete even if native normalization could not return a receipt. */}
  if(result?.ok===true)return {ok:true,attribution:result.code};
  if(['UNKNOWN_OPERATION','WINDOWS_PLATFORM_UNAVAILABLE','NOT_FOUND'].includes(result?.code)||result?.httpStatus===404)return {ok:true,attribution:'NATIVE_NORMALIZATION_UNAVAILABLE'};
  try{
    const items=await navigator.clipboard.read();
    const current=items.length===1&&items[0];
    if(current&&Object.keys(formats).every(type=>current.types.includes(type))&&current.types.includes(witnessType)&&await (await current.getType(witnessType)).text()===witness)
      return {ok:true,attribution:'UNCONFIRMED',normalizationCode:result?.code||'CLIPBOARD_NATIVE_RECONCILIATION_UNCONFIRMED'};
  }catch{/* A changed, unreadable or incomplete OS clipboard cannot settle a cut. */}
  return {ok:false,code:result?.code||'CLIPBOARD_NATIVE_RECONCILIATION_UNCONFIRMED',attribution:'UNCONFIRMED'};
}

/** System transport only; canonical content and preference resolution belong to callers. */
let latestSystemWrite=null,pendingStructuredCopy=null;
// A user paste that arrives before the actual OS write must not consume the preceding item.
export function pendingStructuredSystemCopy(){return pendingStructuredCopy;}
export async function confirmedStructuredSystemCopy(ticket){
  let timer;
  try{
    const receipt=await Promise.race([ticket.completion,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('STRUCTURED_COPY_WRITE_TIMEOUT')),5000);})]);
    if(latestSystemWrite!==ticket||!hasStructuredNativeCustody(ticket.projection,receipt)||!receipt.copyToken)throw Error('STRUCTURED_COPY_CLIPBOARD_CHANGED');
    return receipt.copyToken;
  }finally{clearTimeout(timer);}
}
export function structuredSystemCopyCurrent(ticket){return latestSystemWrite===ticket;}
export async function writeSystemClipboard(projection){
  const attempt=beginClipboardCustody();
  const ticket={projection,completion:null};
  latestSystemWrite=ticket;
  pendingStructuredCopy=!projection.moveToken&&projection.customMime==='application/x-cep-structured+json'&&projection.customData&&projection.html?ticket:null;
  ticket.completion=(async()=>completeClipboardCustody(attempt,await writeSystemClipboardAttempt(projection,attempt)))();
  try{return await ticket.completion;}
  finally{if(pendingStructuredCopy===ticket)pendingStructuredCopy=null;}
}
async function writeSystemClipboardAttempt(projection,attempt){
  const plain=String(projection.plain??'');
  // Mark only the rich native copy written with its matching web custom MIME.
  // HTML-only fallback stays unmarked and cannot masquerade as native content.
  let nativeHTML=projection.html,nativeData=projection.customData,transferToken=projection.moveToken;
  if(!projection.moveToken&&projection.customMime==='application/x-cep-structured+json'&&projection.customData&&projection.html){
    const payload=JSON.parse(projection.customData);
    transferToken=crypto.randomUUID();
    payload.source={...payload.source,copyToken:transferToken};
    nativeData=losslessJson(payload);
    nativeHTML='<div data-cep-structured-copy="'+transferToken+'">'+projection.html+'</div>';
  }
  const structured=!!(nativeHTML&&nativeData&&projection.customMime==='application/x-cep-structured+json');
  const nonce=structured?transferToken||crypto.randomUUID():null;
  if(nonce)nativeHTML='<div data-cep-clipboard-custody="'+nonce+'">'+nativeHTML+'</div>';
  // Install the witness as soon as the exact write reaches the OS. A native
  // normalization request may still be pending when the next paste arrives.
  const wrote=()=>{noteClipboardWrite(attempt);if(nonce)sealClipboardCustody(attempt,nonce,projection.customMime,nativeData,projection,{ok:true});};
  const result=(transport,types)=>transport?.ok!==true?transport:nonce
    ? sealClipboardCustody(attempt,nonce,projection.customMime,nativeData,projection,{...transport,mode:'formatted',types,custody:'BOUND_HTML',...(!projection.moveToken?{copyToken:transferToken}:{})})
    : {...transport,mode:'formatted',types};
  const writeFormats=formats=>writeRichFormats(formats,wrote);
  const boundHtml=async(html)=>{
    const transport=await writeHtmlClipboard(plain,html,wrote);
    if(transport.ok!==true)return transport;
    const persisted=await persistClipboardFallback(attempt,nonce,projection.customMime,nativeData,plain);
    if(!persisted&&projection.moveToken)return {...transport,ok:false,code:'STRUCTURED_CUT_BOUND_CLIPBOARD_UNCONFIRMED'};
    return result(transport,['text/plain','text/html']);
  };
  if(structured&&!supportsWebClipboardMime(projection.customMime)){
    const html=projection.html.includes('data-cep-image-asset=')?embedPortableClipboardImages(nativeHTML,document):nativeHTML;
    return boundHtml(html);
  }
  // Begin the OS write during the originating user gesture; resolve bytes
  // asynchronously without a text-only or private-provider-URL fallback.
  if(projection.html?.includes('data-cep-image-asset=')){
    if(!navigator.clipboard?.write||!globalThis.ClipboardItem)throw Error('IMAGE_PORTABLE_CLIPBOARD_UNAVAILABLE');
    const customType=projection.customMime?'web '+projection.customMime:null;
    if(projection.customData&&(!customType||!ClipboardItem.supports?.(customType)))throw Error('IMAGE_PORTABLE_CLIPBOARD_UNAVAILABLE');
    const htmlData=embedPortableClipboardImages(nativeHTML,document).then(html=>new Blob([html],{type:'text/html'}));
    void htmlData.catch(()=>{});
    const formats={'text/plain':new Blob([plain],{type:'text/plain'}),'text/html':htmlData};
    if(projection.customData)formats[customType]=new Blob([nativeData],{type:projection.customMime});
    if(projection.markdown){const mdType=ClipboardItem.supports?.('text/markdown')?'text/markdown':ClipboardItem.supports?.('web text/markdown')?'web text/markdown':null;if(mdType)formats[mdType]=new Blob([projection.markdown],{type:'text/markdown'});}
    try{
      const [transport]=await Promise.all([writeFormats(formats),htmlData]);
      return result(transport,Object.keys(formats));
    }catch(error){
      if(!structured)throw error;
      return boundHtml(htmlData.then(blob=>blob.text()));
    }
  }
  const html=projection.html;
  if(projection.moveToken){
    const customType='web '+projection.customMime;
    if(!projection.customData||!navigator.clipboard?.write||!globalThis.ClipboardItem||!ClipboardItem.supports?.(customType))throw Error('STRUCTURED_CUT_NATIVE_CUSTODY_UNAVAILABLE');
    const formats={'text/plain':new Blob([plain],{type:'text/plain'}),[customType]:new Blob([projection.customData],{type:projection.customMime})};
    if(html)formats['text/html']=new Blob([nativeHTML],{type:'text/html'});
    if(projection.markdown){const mdType=ClipboardItem.supports?.('text/markdown')?'text/markdown':ClipboardItem.supports?.('web text/markdown')?'web text/markdown':null;if(mdType)formats[mdType]=new Blob([projection.markdown],{type:'text/markdown'});}
    try{
      const transport=await writeFormats(formats);
      return result(transport,Object.keys(formats));
    }catch(error){
      if(!structured)throw error;
      return boundHtml(nativeHTML);
    }
  }
  const foundation=(globalThis as any).CEPFoundation,client=foundation?.persistence?.client||foundation?.notesCatalog?.client;
  if(projection.markdown&&navigator.clipboard?.write&&globalThis.ClipboardItem){
    const mdType=ClipboardItem.supports?.('text/markdown')?'text/markdown':ClipboardItem.supports?.('web text/markdown')?'web text/markdown':null;
    if(mdType){const formats={'text/plain':new Blob([plain],{type:'text/plain'})};const customType='web '+projection.customMime,custom=projection.customData&&projection.customMime&&ClipboardItem.supports?.(customType);if(html)formats['text/html']=new Blob([structured?nativeHTML:html],{type:'text/html'});if(custom)formats[customType]=new Blob([nativeData],{type:projection.customMime});formats[mdType]=new Blob([projection.markdown],{type:'text/markdown'});try{const transport=await writeFormats(formats);return result(transport,Object.keys(formats));}catch{/* Preserve established rich/native fallback. */}}
  }
  if(html&&projection.customData&&projection.customMime&&navigator.clipboard?.write&&globalThis.ClipboardItem){
    const customType='web '+projection.customMime;
    if(ClipboardItem.supports?.(customType)){
      try{
        const transport=await writeFormats({
          'text/plain':new Blob([plain],{type:'text/plain'}),
          'text/html':new Blob([nativeHTML],{type:'text/html'}),
          [customType]:new Blob([nativeData],{type:projection.customMime})
        });
        return result(transport,['text/plain','text/html',customType]);
      }catch{/* Windows and browser rich transports remain available below. */}
    }
  }
  if(structured){
    return boundHtml(nativeHTML);
  }
  // The small native sidecar command envelope is a transport constraint, not a
  // logical clipboard-content limit. Larger selections use the browser's real
  // OS clipboard transport without sending a doomed control request first.
  const nativeEnvelope=plain.length<=524288&&(!html||html.length<=1048576);
  let nativeError=null;
  if(html&&client&&nativeEnvelope){try{const receipt=await client.request('POST','/v1/platform/terminal-clipboard',{plain,html});if(receipt?.ok===true){noteClipboardWrite(attempt);return {ok:true,mode:'formatted',types:['text/plain','text/html'],nativeClipboard:receipt};}nativeError=receipt?.code||'NATIVE_SYSTEM_CLIPBOARD_UNCONFIRMED';}catch(error){nativeError=String(error?.message||error);}}
  if(html&&navigator.clipboard?.write&&globalThis.ClipboardItem){
    try{const transport=await writeRichFormats({'text/plain':new Blob([plain],{type:'text/plain'}),'text/html':new Blob([html],{type:'text/html'})},()=>noteClipboardWrite(attempt));return {...transport,mode:'formatted',types:['text/plain','text/html']};}
    catch(error){if(!navigator.clipboard?.writeText)throw error;await navigator.clipboard.writeText(plain);noteClipboardWrite(attempt);return {ok:true,mode:'plain-fallback',types:['text/plain'],richError:[nativeError,String(error?.message||error)].filter(Boolean).join('; ')};}
  }
  if(!navigator.clipboard?.writeText)throw Error('SYSTEM_CLIPBOARD_UNAVAILABLE');
  await navigator.clipboard.writeText(plain);noteClipboardWrite(attempt);return {ok:true,mode:html?'plain-fallback':'plain',types:['text/plain'],...(html&&nativeError?{richError:nativeError}:{})};
}
