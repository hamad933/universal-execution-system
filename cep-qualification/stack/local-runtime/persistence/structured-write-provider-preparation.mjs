import {createHash} from 'node:crypto';
import {Worker,parentPort,workerData} from 'node:worker_threads';
import {applyBlockContentPatch,applyStructuredTreeEdit} from '../../../dist/foundation/structured/block-content-patch.js';
import {stringifyDeepJson} from '../../../dist/foundation/structured/json-text.js';
import {validateStructuredBlocks} from '../../../dist/foundation/structured/schema-validation.js';
import {expandCapturedRevision,planRevisionStorage,verifiedChunkedPayload} from './structured-revision-storage.mjs';
import {prepareStructuredSearch,prepareStructuredSearchDelta,structuredBlockSearchText,structuredSearchOrder} from './structured-search-index.mjs';

function canonicalize(value){if(Array.isArray(value))return value.map(canonicalize);if(value&&typeof value==='object'){const result=Object.create(null);for(const key of Object.keys(value).sort())result[key]=canonicalize(value[key]);return result;}return value}
export const canonicalJson=value=>{
  try{return JSON.stringify(canonicalize(value));}
  catch(error){if(!(error instanceof RangeError))throw error;return stringifyDeepJson(value,{canonical:true});}
};
// Only worker-owned JSON parse results enter this path. Retain sorted nodes
// when their children are already canonical; do not mutate the admitted tree.
// The general serializer remains authoritative for non-JSON callers.
function reuseCanonicalParsed(value){
  if(Array.isArray(value)){
    let result=value;
    for(let index=0;index<value.length;index++){
      const original=value[index],child=reuseCanonicalParsed(original);
      if(child!==original){if(result===value)result=value.slice();result[index]=child;}
    }
    return result;
  }
  if(!value||typeof value!=='object')return value;
  if(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)return canonicalize(value);
  const keys=Object.keys(value);let ordered=true;
  for(let index=1;index<keys.length;index++)if(keys[index-1]>keys[index]){ordered=false;break;}
  if(!ordered){const result=Object.create(null);for(const key of keys.sort())result[key]=reuseCanonicalParsed(value[key]);return result;}
  let result=value;
  for(const key of keys){
    const original=value[key],child=reuseCanonicalParsed(original);
    if(child!==original){if(result===value)result=Object.assign(Object.create(null),value);result[key]=child;}
  }
  return result;
}
export const canonicalParsedJson=value=>{
  try{return JSON.stringify(reuseCanonicalParsed(value));}
  catch(error){if(!(error instanceof RangeError))throw error;return stringifyDeepJson(value,{canonical:true});}
};
export const sha256=value=>createHash('sha256').update(value).digest('hex');
export function verifyStructuredPayload(row,table,documentId=row?.document_id){if(!row)return null;let document;try{document=JSON.parse(String(row.content_json))}catch{throw Object.assign(new Error('CONTENT_DIGEST_MISMATCH'),{code:'CONTENT_DIGEST_MISMATCH',table,documentId,revisionId:row.revision_id})}if((!row[verifiedChunkedPayload]&&sha256(String(row.content_json))!==String(row.content_sha256)&&sha256(canonicalJson(document))!==String(row.content_sha256))||!document?.id||(documentId&&document.id!==documentId))throw Object.assign(new Error('CONTENT_DIGEST_MISMATCH'),{code:'CONTENT_DIGEST_MISMATCH',table,documentId,revisionId:row.revision_id});return document}
// Explicit metadata reads validate the complete stored bytes without shipping
// or parsing another large body solely to compare the revision and digest.
// Historical noncanonical JSON retains its existing canonical verification.
export function verifiedStructuredMetadata(row){if(!row)return null;if(!row[verifiedChunkedPayload]&&sha256(String(row.content_json))!==String(row.content_sha256))verifyStructuredPayload(row,'structured_revisions');return {documentId:String(row.document_id),revisionId:String(row.revision_id),digest:String(row.content_sha256),metadataOnly:true,integrityScope:'STORED_BYTES_HASH_VERIFIED'};}

export function prepareStructuredWrite(document,context){
  return prepareStructuredWriteInternal(document,context,canonicalJson);
}
function prepareStructuredWriteInternal(document,context,serialize,encodeForStorage=false){
  const started=performance.now();
  const documentId=String(context.documentId||document?.id),expectedRevision=String(context.expectedRevision||'');
  const requestId=String(context.requestId||''),workingRevision=Number(context.workingRevision);
  if(!documentId||document?.id!==documentId||context.hasCommittedDocument&&context.committedId!==documentId)return {ok:false,code:'DOCUMENT_IDENTITY_MISMATCH'};
  if(!requestId)return {ok:false,code:'REQUEST_ID_REQUIRED'};
  if(!Number.isSafeInteger(workingRevision)||workingRevision<0)return {ok:false,code:'WORKING_REVISION_REQUIRED'};
  const validated=validateStructuredBlocks(document.blocks);
  if(!validated.ok)return {ok:false,code:'INVALID_STRUCTURED_TREE',treeCode:validated.issues[0].code};
  const payload=serialize(document),payloadBytes=encodeForStorage?Buffer.from(payload,'utf8'):null,digest=sha256(payloadBytes??payload);
  const intentDigest=sha256(canonicalJson({documentId,expectedRevision,workingRevision,digest,operation:'EXPLICIT_SAVE'}));
  return {ok:true,documentId,expectedRevision,requestId,workingRevision,payload,...(payloadBytes?{payloadBytes}:{}),digest,intentDigest,assetIds:validated.assetIds||[],validationAndCanonicalizationMs:performance.now()-started};
}

function runPreparation(operation,{source,capture,context}){
  if(operation==='readback')return verifiedStructuredMetadata(expandCapturedRevision(capture,{metadataOnly:true}));
  const started=performance.now();
  let document,changes=null,readableChunks=null,orderedBefore=null,structuralChanges=null;
  if(operation==='patch'){
    const patch=JSON.parse(source);
    readableChunks=new Map();
    const row=expandCapturedRevision(capture,{readableChunks});
    document=verifyStructuredPayload(row,'structured_revisions',row.document_id);
    document.revision=String(row.revision_id);
    try{
      if(patch?.version===2){
        if(Array.isArray(patch.splices)&&patch.splices.length)orderedBefore=structuredSearchOrder(document);
        changes=applyStructuredTreeEdit(document,patch);
        structuralChanges=new Set(patch.changes.map(change=>change.id));
        // An inserted subtree may contain identities retained from the base.
        // Their final text can differ without an explicit patch.changes record.
        // Mark only identities carried by inserted subtrees; the index compares
        // content digests and leaves unchanged postings untouched.
        const inserted=patch.splices.flatMap(splice=>splice.items.filter(item=>item.insert).map(item=>item.insert));
        while(inserted.length){
          const block=inserted.pop();
          structuralChanges.add(block.id);
          if(Array.isArray(block.children))for(const child of block.children)inserted.push(child);
        }
      }
      else{changes=new Map();applyBlockContentPatch(document,patch,changes);}
    }catch(error){return {ok:false,code:error.message};}
  }else{
    document=source===undefined?undefined:JSON.parse(source);
  }
  const patchPreparationMs=performance.now()-started;
  const prepared=prepareStructuredWriteInternal(document,context,canonicalParsedJson,true);
  if(!prepared.ok)return prepared;
  const {payloadBytes,...write}=prepared;
  const storageStarted=performance.now(),storage=planRevisionStorage(payloadBytes,{captured:capture,readableChunks});
  const storagePreparationMs=performance.now()-storageStarted;
  const searchStarted=performance.now();
  const searchDelta=orderedBefore&&prepareStructuredSearchDelta(document,orderedBefore,structuralChanges);
  const search=changes||searchDelta?null:prepareStructuredSearch(document);
  const searchPreparationMs=performance.now()-searchStarted;
  const projection={id:document.id,title:document.title};
  const contentUpdates=changes&&new Map([...changes].map(([id,block])=>[id,structuredBlockSearchText(block)]));
  return {...write,payload:storage?null:write.payload,storage,storagePreparationMs,searchPreparationMs,
    document:projection,search,searchDelta,changes:contentUpdates,patchPreparationMs};
}

const purpose='cep-structured-write-preparation';
if(workerData===purpose&&parentPort){
  parentPort.on('message',({id,operation,input})=>{
    try{
      const output=runPreparation(operation,input);
      parentPort.postMessage({id,output},output?.storage?[output.storage.bytes.buffer]:[]);
    }catch(error){
      parentPort.postMessage({id,failure:{message:String(error?.message||error),code:error?.code}});
    }
  });
}

export class StructuredWritePreparationWorker{
  #worker=null;
  #pending=new Map();
  #sequence=0;
  #closed=false;

  #start(){
    const worker=new Worker(new URL(import.meta.url),{workerData:purpose,execArgv:process.execArgv.filter(arg=>!arg.startsWith('--input-type'))});
    const stop=error=>{
      if(this.#worker!==worker)return;
      this.#worker=null;
      for(const {reject} of this.#pending.values())reject(error);
      this.#pending.clear();
    };
    worker.on('error',stop);
    worker.on('exit',code=>stop(Error('STRUCTURED_WRITE_PREPARATION_STOPPED:'+code)));
    worker.on('message',({id,output,failure})=>{
      const pending=this.#pending.get(id);
      if(!pending)return;
      this.#pending.delete(id);
      if(!this.#pending.size)worker.unref();
      if(failure)pending.reject(Object.assign(Error(failure.message),{code:failure.code}));
      else pending.resolve(output);
    });
    this.#worker=worker;
    return worker;
  }

  run(operation,input){
    if(this.#closed)return Promise.reject(Error('STRUCTURED_WRITE_PREPARATION_CLOSED'));
    const worker=this.#worker??this.#start(),id=++this.#sequence;
    return new Promise((resolve,reject)=>{
      this.#pending.set(id,{resolve,reject});
      worker.ref();
      try{worker.postMessage({id,operation,input});}
      catch(error){this.#pending.delete(id);if(!this.#pending.size)worker.unref();reject(error);}
    });
  }

  close(){
    this.#closed=true;
    for(const {reject} of this.#pending.values())reject(Error('STRUCTURED_WRITE_PREPARATION_CLOSED'));
    this.#pending.clear();
    const worker=this.#worker;
    this.#worker=null;
    if(worker)void worker.terminate();
  }
}
