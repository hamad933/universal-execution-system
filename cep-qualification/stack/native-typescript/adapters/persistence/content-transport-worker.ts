import {losslessJson,verifyStoredDocumentDigest} from '../../foundation/structured/json-text.js';
const scope=globalThis as any;
const active=new Map<number,AbortController>();
// One-shot transport custody only. No provider operation is replayed from this
// cache; the exact bytes hashed for logical-save identity are consumed once.
const preparedDocuments=new Map<string,string>();
scope.onmessage=async({data}:MessageEvent)=>{
  if(data.releaseDocument){preparedDocuments.delete(data.releaseDocument);return;}
  if(data.cancel){active.get(data.id)?.abort();return;}
  const {id,url,method,body}=data,controller=new AbortController();active.set(id,controller);
  try{
    if(method==='PREPARE_CONTENT_KEY'){
      scope.postMessage({id,stage:'PREPARING_DOCUMENT'});
      const serialized=losslessJson(body),bytes=new TextEncoder().encode(serialized),digest=await crypto.subtle.digest('SHA-256',bytes),contentKey=[...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join(''),token=crypto.randomUUID();
      if(controller.signal.aborted)throw new DOMException('Request aborted','AbortError');
      preparedDocuments.set(token,serialized);scope.postMessage({id,ok:true,response:{status:200,ok:true,payload:{contentKey,token}}});return;
    }
    scope.postMessage({id,stage:'SERIALIZING_REQUEST'});let serialized:string|undefined;
    if(data.preparedDocument){const document=preparedDocuments.get(data.preparedDocument);preparedDocuments.delete(data.preparedDocument);if(document===undefined)throw Error('PREPARED_CONTENT_DOCUMENT_UNAVAILABLE');const envelope=losslessJson(body);serialized=envelope.slice(0,-1)+',"document":'+document+'}';}
    else serialized=body===undefined?undefined:losslessJson(body);
    scope.postMessage({id,stage:'SENDING_REQUEST',bytesUpperBound:serialized===undefined?0:serialized.length*3});let response:Response;for(let attempt=0;;attempt++){try{response=await fetch(url,{method,headers:serialized===undefined?undefined:{'content-type':'application/json'},body:serialized,signal:controller.signal});break;}catch(error){if(method!=='GET'||attempt>=1||controller.signal.aborted)throw error;}}
    scope.postMessage({id,stage:'READING_RESPONSE',bytesUpperBound:Number(response.headers.get('content-length')||0)});
    let payload;try{payload=await response.json();}catch{payload={ok:false,code:'INVALID_JSON_RESPONSE'};}
    const storedDigestStatus=data.verifyStoredDigest&&payload?.ok===true?await verifyStoredDocumentDigest(payload):undefined;
    try{scope.postMessage({id,ok:true,response:{status:response.status,ok:response.ok,payload,storedDigestStatus}});}
    catch(error){if(method!=='GET')throw error;scope.postMessage({id,ok:false,code:'CONTENT_RESPONSE_POST_FAILED'});}
  }catch(error){scope.postMessage({id,ok:false,code:String(error?.message||error)});}finally{active.delete(id);}
};

export {};
