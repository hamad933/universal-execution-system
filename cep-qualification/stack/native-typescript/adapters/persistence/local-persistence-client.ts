import {losslessJson,verifyStoredDocumentDigest} from '../../foundation/structured/json-text.js';
import {ContentHttpTransport} from './content-transport.js';
import type {StructuredBlockContentPatch,StructuredCheckpointInput,StructuredTreeEdit} from '../../foundation/structured/block-content-patch.js';
const DEFAULT_RUNTIME_PORT=4174;
const LOOPBACK_HOST='127.0.0.1';
const REQUEST_TIMEOUT_MS=5000;

const numericPort=value=>{const parsed=Number(value);return Number.isInteger(parsed)&&parsed>=1024&&parsed<=65535?parsed:DEFAULT_RUNTIME_PORT};
const currentPort=()=>{try{return numericPort(new URLSearchParams(globalThis.location?.search||'').get('persistencePort'))}catch{return DEFAULT_RUNTIME_PORT}};
const clone=<T>(value:T):T=>structuredClone(value);
/** Transport diagnostics never own another copy of the canonical body. The
 * complete provider reply is returned unchanged to its actual consumer. */
const diagnosticReceipt=(receipt:Record<string,any>)=>({...Object.fromEntries(Object.entries(receipt).filter(([,value])=>value===null||['string','number','boolean'].includes(typeof value))),documentId:receipt.document?.id||receipt.documentId||null,diagnosticOnly:true,payloadRetained:false});
const verifiedImmutable=new WeakSet<object>();
/** Frozen plain JSON snapshots cannot change across asynchronous key preparation.
 * Shallow freezing alone is insufficient; mutable callers keep detached custody. */
const immutableJson=(value:any):boolean=>{
  const pending=[value],seen=new WeakSet<object>(),verified=[];
  while(pending.length){
    const item=pending.pop();
    if(!item||typeof item!=='object'||verifiedImmutable.has(item)||seen.has(item))continue;
    if(!Object.isFrozen(item)||!Array.isArray(item)&&Object.getPrototypeOf(item)!==Object.prototype&&Object.getPrototypeOf(item)!==null)return false;
    seen.add(item);verified.push(item);
    for(const child of Object.values(item))pending.push(child);
  }
  for(const item of verified)verifiedImmutable.add(item);
  return true;
};
/** The caller-provided revision fence, not a locally invented revision. */
export interface PersistenceSaveContext {
  documentId?: string;
  workingRevision?: number;
  expectedRevision?: number|string|null;
  requestId?: string;
  committedDocument?: unknown;
  blockContentPatch?:StructuredBlockContentPatch|StructuredTreeEdit;
}
/** A save receipt is authoritative only after current revision readback. */
export interface PersistenceSaveResult {
  ok: boolean;
  requestId?: string;
  logicalSaveKey?: string;
  revision?: string;
  currentSaveMatch?: boolean;
  reconciliationRequired?: boolean;
  historicalReplay?: boolean;
  code?: string;
  reason?: string;
  [key:string]: unknown;
}

export const LOCAL_PERSISTENCE_CLIENT_CONTRACT=Object.freeze({
  id:'LocalPersistenceClient',version:'1.0.0',transport:'HTTP_JSON_LOOPBACK_ONLY',host:LOOPBACK_HOST,
  semanticOwner:'StructuredTransactionHistoryRecoveryOwner'
});

export class LocalPersistenceClient{
  readonly acceptsImmutableSnapshots=true;
  readonly acceptsBlockContentPatch=true;
  readonly acceptsStructuredCheckpointInput=true;
  declare port: number;
  declare baseUrl: string;
  declare fetchImpl: typeof fetch;
  declare inFlightSaves: Map<string, Promise<PersistenceSaveResult>>;
  declare logicalSaveRequestIds: Map<string,string>;
  confirmedDocuments=new Map<string,string>();
  private nativeFetch:boolean;
  private contentTransport=new ContentHttpTransport();
  get transportDiagnostics(){return this.contentTransport.diagnostics();}
  declare lastReceipt: Record<string,unknown>|null;
  constructor({port=currentPort(),fetchImpl=globalThis.fetch}={}){
    const resolvedFetch=fetchImpl===globalThis.fetch&&typeof fetchImpl==='function'?fetchImpl.bind(globalThis):fetchImpl;
    this.nativeFetch=fetchImpl===globalThis.fetch;
    this.port=numericPort(port);this.baseUrl=`http://${LOOPBACK_HOST}:${this.port}`;this.fetchImpl=resolvedFetch;this.inFlightSaves=new Map();this.logicalSaveRequestIds=new Map();this.lastReceipt=null;
  }
  descriptor(){return {contract:LOCAL_PERSISTENCE_CLIENT_CONTRACT,baseUrl:this.baseUrl,host:LOOPBACK_HOST,port:this.port,arbitraryHost:false};}
  requiresCommittedBaseline(documentId:string,revision:string){return this.confirmedDocuments.get(String(documentId))!==String(revision);}
  async request(method,path,body=undefined,{preparedDocument=undefined,readPayload=undefined,verifyStoredDigest=false}:{preparedDocument?:string;readPayload?:boolean;verifyStoredDigest?:boolean}={}){
    if(typeof this.fetchImpl!=='function')return {ok:false,status:0,code:'FETCH_UNAVAILABLE',reason:'FETCH_UNAVAILABLE'};
    const content=/^\/v1\/(?:domain-state|persistence|notes|structure|import|export)\//.test(path),background=this.nativeFetch&&content&&this.contentTransport.available,serialized=background||body===undefined?undefined:losslessJson(body),timeout=background?90000:content?Math.max(30000,REQUEST_TIMEOUT_MS+Math.ceil((serialized?.length||0)/1048576)*1000):REQUEST_TIMEOUT_MS;
    const controller=new AbortController();let timer=setTimeout(()=>controller.abort('timeout'),timeout);
    // Deadline follows actual off-thread payload preparation. A 128 MiB Save
    // must not inherit a small-request fixed deadline while the same provider
    // is still processing its exact admitted bytes. Unknown writes still fail
    // truthfully and are never replayed by this progress/deadline mechanism.
    const progress=({bytesUpperBound})=>{if(controller.signal.aborted||!Number.isSafeInteger(bytesUpperBound)||bytesUpperBound<=0)return;clearTimeout(timer);timer=setTimeout(()=>controller.abort('timeout'),Math.max(timeout,30000+Math.ceil(bytesUpperBound/1048576)*2000));};
    try{
      const direct=async()=>{let response:Response;for(let attempt=0;;attempt++){try{response=await this.fetchImpl(this.baseUrl+path,{method,headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(this.nativeFetch&&typeof window==='undefined'&&(globalThis as any).process?.versions?.node?{connection:'close'}:{})},body:body===undefined?undefined:serialized??losslessJson(body),signal:controller.signal});break;}catch(error){if(method!=='GET'||attempt>=1||controller.signal.aborted)throw error;}}let payload;try{payload=await response.json()}catch{payload={ok:false,code:'INVALID_JSON_RESPONSE'}}return {status:response.status,ok:response.ok,payload};};
      const response=background?await this.contentTransport.request(this.baseUrl+path,method,body,controller.signal,preparedDocument,progress,verifyStoredDigest).catch(error=>{if(error?.beforeSend||method==='GET'&&error?.message==='CONTENT_RESPONSE_POST_FAILED')return direct();throw error;}):await direct(),payload=response.payload;
      const receipt={...payload,httpStatus:response.status,transportOk:response.ok};
      if(verifyStoredDigest&&receipt.ok===true)receipt.storedDigestStatus=('storedDigestStatus' in response&&response.storedDigestStatus)||await verifyStoredDocumentDigest(receipt);
      if(method==='GET'&&receipt.ok===true&&(!verifyStoredDigest||receipt.storedDigestStatus==='MATCH')&&typeof receipt.revisionId==='string'&&receipt.document?.id){const id=String(receipt.document.id),direct=path.startsWith('/v1/persistence/document/')&&decodeURIComponent(path.slice('/v1/persistence/document/'.length))===id,note=path.startsWith('/v1/notes/read?')&&receipt.note?.document_id===id&&new URLSearchParams(path.split('?')[1]).get('noteId')===receipt.note?.note_id;if(direct||note)this.confirmedDocuments.set(id,receipt.revisionId);}
      this.lastReceipt=diagnosticReceipt(receipt);return receipt;
    }catch(error){const receipt={ok:false,httpStatus:0,transportOk:false,code:controller.signal.aborted||error?.name==='AbortError'?'RUNTIME_TIMEOUT':'RUNTIME_UNAVAILABLE',reason:String(error?.message||error)};this.lastReceipt=clone(receipt);return receipt}
    finally{clearTimeout(timer);if(preparedDocument)this.contentTransport.releaseDocument(preparedDocument);}
  }
  capabilities(){return this.request('GET','/v1/capabilities')}
  readVerifiedDocument(documentId){return this.request('GET','/v1/persistence/document/'+encodeURIComponent(documentId),undefined,{verifyStoredDigest:true});}
  health(){return this.request('GET','/v1/persistence/health')}
  bootstrap(document,{domainKind='structured',surface='unknown',provenance=document?.provenance||{},sourceKind=domainKind}={}){return this.request('POST','/v1/persistence/bootstrap',{document,domainKind,surface,provenance,sourceKind})}
  readDocument(documentId){return this.request('GET',`/v1/persistence/document/${encodeURIComponent(documentId)}`)}
  listRevisions(documentId,{metadataOnly=false}={}){return this.request('GET',`/v1/persistence/revisions/${encodeURIComponent(documentId)}${metadataOnly?'?metadataOnly=true':''}`)}
  readRevision(documentId,revisionId){return this.request('GET','/v1/persistence/revision?'+new URLSearchParams({documentId,revisionId}))}
  listDocuments(){return this.request('GET','/v1/persistence/documents')}
  async searchCommitted(q){
    const rows=[],seen=new Set<string>();let offset=0,epoch=null,total=null;
    for(;;){
      const receipt=await this.request('GET','/v1/persistence/search?'+new URLSearchParams({q,limit:'100',includeSnippets:'false',offset:String(offset),...(epoch?{epoch}:{})}));
      if(!receipt.ok)return receipt;
      if(!Array.isArray(receipt.rows)||!Number.isSafeInteger(receipt.total)||receipt.total<0||typeof receipt.epoch!=='string'||epoch&&receipt.epoch!==epoch||total!==null&&receipt.total!==total)return {ok:false,code:'SEARCH_PAGE_IDENTITY_INVALID'};
      epoch=receipt.epoch;total=receipt.total;
      for(const row of receipt.rows){if(typeof row.document_id!=='string'||seen.has(row.document_id))return {ok:false,code:'SEARCH_PAGE_IDENTITY_INVALID'};seen.add(row.document_id);rows.push(row);}
      if(receipt.nextOffset===null)return rows.length===total?{...receipt,rows,total}:{ok:false,code:'SEARCH_PAGE_INCOMPLETE'};
      if(receipt.nextOffset!==offset+receipt.rows.length||receipt.nextOffset<=offset)return {ok:false,code:'SEARCH_PAGE_IDENTITY_INVALID'};
      offset=receipt.nextOffset;
    }
  }
  readDraft(documentId){return this.request('GET','/v1/persistence/draft?'+new URLSearchParams({documentId,representation:'verified-document-v1'}))}
  readDraftMetadata(documentId){return this.request('GET','/v1/persistence/draft?'+new URLSearchParams({documentId,metadataOnly:'true'}))}
  private async documentContentKey(document:unknown){
    if(this.nativeFetch&&this.contentTransport.available){try{return await this.contentTransport.prepareDocument(document);}catch{/* Pure key preparation has no provider side effect; native fallback is safe. */}}
    const serialized=losslessJson(document),contentKey=globalThis.crypto?.subtle?Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(serialized))),byte=>byte.toString(16).padStart(2,'0')).join(''):serialized;return {contentKey,token:undefined};
  }
  // A clean, previously confirmed owner baseline needs a current provider
  // acknowledgement, not another authored revision. Never accept a cached ACK
  // across a competing provider change or an unreadable committed head.
  async confirmUnchangedSave(documentId:string,expectedRevision:string):Promise<PersistenceSaveResult>{
    if(this.requiresCommittedBaseline(documentId,expectedRevision))return {ok:false,code:'SAVE_BASELINE_UNCONFIRMED'};
    const head=await this.request('GET','/v1/persistence/document/'+encodeURIComponent(documentId)+'?metadataOnly=true');
    if(head?.ok!==true)return {...head,ok:false,code:head?.code||'SAVE_READBACK_FAILED'};
    if(head.metadataOnly!==true||head.documentId!==documentId||head.revisionId!==expectedRevision||typeof head.digest!=='string'||!head.digest)
      return {ok:false,code:'STALE_BASE',currentRevision:head?.revisionId??null,currentSaveMatch:false,reconciliationRequired:true};
    return {ok:true,persisted:true,committed:true,revision:expectedRevision,committedRevision:expectedRevision,documentId,digest:head.digest,currentSaveMatch:true,readback:true,noContentChange:true,status:'COMMITTED_UNCHANGED'};
  }
  async explicitSave(document:{id?:string;[key:string]:unknown},context:PersistenceSaveContext={}):Promise<PersistenceSaveResult>{
    if(!immutableJson(document)){
      try{document=clone(document);}
      catch(error){if(!(error instanceof RangeError))throw error;document=JSON.parse(losslessJson(document));}
    }
    const documentId=String(context.documentId||document.id),known=this.confirmedDocuments.get(documentId)===String(context.expectedRevision);
    const {blockContentPatch:proposedPatch,...fence}=context,patch=known&&proposedPatch;
    context=clone(known?Object.fromEntries(Object.entries(fence).filter(([key])=>key!=='committedDocument')):fence);
    const workingRevision=Number(context.workingRevision),prepared=await this.documentContentKey(patch||document),contentKey=prepared.contentKey;
    const key=JSON.stringify({documentId,expectedRevision:context.expectedRevision,workingRevision,operation:'EXPLICIT_SAVE',...(patch?{transport:patch.version===2?'tree-edit-v2':'block-patch-v1'}:{}),contentKey});
    if(this.inFlightSaves.has(key)){if(prepared.token)this.contentTransport.releaseDocument(prepared.token);return this.inFlightSaves.get(key);}
    const suppliedRequestId=String(context.requestId||'').trim(),requestId=suppliedRequestId||this.logicalSaveRequestIds.get(key)||globalThis.crypto?.randomUUID?.()||`save-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    this.logicalSaveRequestIds.set(key,requestId);
    const full=token=>this.request('POST','/v1/persistence/save',{operation:'EXPLICIT_SAVE',requestId,document,context:{...context,documentId}},{preparedDocument:token});
    const send=async()=>{
      if(!patch)return full(prepared.token);
      if(prepared.token)this.contentTransport.releaseDocument(prepared.token);
      const reply=await this.request('POST',patch.version===2?'/v1/persistence/save-edit':'/v1/persistence/save-patch',{operation:'EXPLICIT_SAVE',requestId,patch,context:{...context,documentId}});
      // Compatibility with an older provider is proved by its route-missing
      // response. An ambiguous write or actual application refusal is retained.
      if(reply.httpStatus===404&&reply.code==='NOT_FOUND'){
        const documentPayload=await this.documentContentKey(document);
        return full(documentPayload.token);
      }
      return reply;
    };
    const work=send()
      .then(async receipt=>{
        if(receipt?.ok!==true)return {ok:false,reason:receipt?.code||receipt?.reason||'PERSISTENCE_SAVE_FAILED',...receipt,requestId,logicalSaveKey:key};
        const revision=receipt.revision||receipt.committedRevision;
        if(receipt.currentSaveMatch!==undefined){if(receipt.currentSaveMatch===true&&revision)this.confirmedDocuments.set(documentId,String(revision));return {...receipt,requestId,logicalSaveKey:key,revision,currentSaveMatch:receipt.currentSaveMatch===true};}
        const operation=await this.request('GET','/v1/persistence/save-operation?'+new URLSearchParams({documentId,requestId,metadataOnly:'true'})),current=await this.request('GET',`/v1/persistence/document/${encodeURIComponent(documentId)}?metadataOnly=true`),op=operation.operation;
        const match=operation.ok===true&&current.ok===true&&op?.requestId===requestId&&op.documentId===documentId&&op.result?.digest===receipt.digest&&op.snapshot?.digest===receipt.digest&&op.snapshot?.revisionId===revision&&current.revisionId===revision&&current.digest===receipt.digest;
        if(match)this.confirmedDocuments.set(documentId,String(revision));return {...receipt,requestId,logicalSaveKey:key,revision,currentRevision:current.revisionId||null,currentSaveMatch:match,historicalReplay:receipt.historicalReplay===true||!match,reconciliationRequired:!match};
      })
      .finally(()=>this.inFlightSaves.delete(key));
    this.inFlightSaves.set(key,work);return work;
  }
  private async writeCheckpoint(path,operation,document,{checkpoint=null,...context}:Record<string,unknown>&{checkpoint?:StructuredCheckpointInput|null}={}){
    const documentId=String(document.id||'');
    const full=()=>this.request('POST',path,{operation,document,context});
    if(!checkpoint||this.requiresCommittedBaseline(documentId,String(context.baseRevisionId)))return full();
    const result=await this.request('POST',path+(checkpoint.kind==='tree-edit'?'-edit':'-patch'),{operation,checkpoint,context:{...context,documentId}});
    return result.httpStatus===404&&result.code==='NOT_FOUND'?full():result;
  }
  autosave(document,context={}){return this.writeCheckpoint('/v1/persistence/autosave','AUTOSAVE_DRAFT_ONLY',document,context)}
  captureRecovery(document,context={}){return this.writeCheckpoint('/v1/persistence/recovery','RECOVERY_POINT_ONLY',document,context)}
  listRecovery(documentId){return this.request('GET',`/v1/persistence/recovery/${encodeURIComponent(documentId)}`)}
  readRecovery(recoveryId){return this.request('GET',`/v1/persistence/recovery-point/${encodeURIComponent(recoveryId)}?representation=verified-document-v1`)}
}

export function createLocalPersistenceClient(options={}){return new LocalPersistenceClient(options)}
