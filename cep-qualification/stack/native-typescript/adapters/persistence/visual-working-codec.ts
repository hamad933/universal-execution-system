import {takePreparedWorkingTransport,domainWorkingSnapshotDigest} from './working-snapshot.js';
/** Lossless structural sharing for repeated Visualize map/view/history records.
 * The official working-state provider still owns CAS and digests.
 * No content/history is discarded and old unencoded payloads remain readable. */
const encoder=new TextEncoder(),bytes=(value:any)=>encoder.encode(JSON.stringify(value)).length;
const SCHEMA='cep.visualize.record-pool.v1';
const COMPRESSED_SCHEMA='cep.visualize.gzip-record-pool.v1';
const sha=async(bytes:Uint8Array<ArrayBuffer>)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
const base64=(bytes:Uint8Array)=>{let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(text);};
/** Compression changes only the lossless internal transport/storage envelope.
 * Length, gzip CRC and SHA bind the complete original record pool before decode. */
export async function encodeVisualWorkingCompressed(value:any):Promise<any>{
 if(value?.schema==='cep.domain.draft.v1')return {...value,payload:await encodeVisualWorkingCompressed(value.payload)};
 const packed=encodeVisualWorking(value,Infinity);if(packed?.schema!==SCHEMA||typeof CompressionStream!=='function')return packed;
 const raw=encoder.encode(JSON.stringify(packed)),compressed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()),data=base64(compressed);
 return data.length+256<raw.length?{schema:COMPRESSED_SCHEMA,encoding:'gzip+base64',uncompressedBytes:raw.length,sha256:await sha(raw),data}:packed;
}
export async function decodeVisualWorkingCompressed(value:any):Promise<any>{
 if(value?.schema==='cep.domain.draft.v1')return {...value,payload:await decodeVisualWorkingCompressed(value.payload)};
 if(value?.schema!==COMPRESSED_SCHEMA)return decodeVisualWorking(value,{shared:true});
 if(value.encoding!=='gzip+base64'||!Number.isSafeInteger(value.uncompressedBytes)||value.uncompressedBytes<2||typeof value.data!=='string'||!/^([0-9a-f]{64})$/.test(value.sha256))throw Error('VISUAL_WORKING_COMPRESSED_ENVELOPE_INVALID');
 const encoded=Uint8Array.from(atob(value.data),c=>c.charCodeAt(0)),reader=new Blob([encoded]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),chunks:Uint8Array[]=[];let total=0;
 try{for(;;){const next=await reader.read();if(next.done)break;total+=next.value.length;if(total>value.uncompressedBytes)throw Error('VISUAL_WORKING_COMPRESSED_LENGTH_INVALID');chunks.push(next.value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}
 if(total!==value.uncompressedBytes)throw Error('VISUAL_WORKING_COMPRESSED_LENGTH_INVALID');
 const raw=new Uint8Array(total);let offset=0;for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.length;}
 if(await sha(raw)!==value.sha256)throw Error('VISUAL_WORKING_COMPRESSED_DIGEST_INVALID');
 const packed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));if(packed?.schema!==SCHEMA)throw Error('VISUAL_WORKING_COMPRESSED_ROOT_INVALID');return decodeVisualWorking(packed,{shared:true,sourceBytes:raw.byteLength});
}
export function encodeVisualWorking(value:any,logicalLength?:number):any{
 if(value?.schema==='cep.domain.draft.v1')return {...value,payload:encodeVisualWorking(value.payload)};
 if(!['cep.visualize.working.v1','cep.visualize.working.v2'].includes(value?.schema))return value;
 const records:any[]=[],known=new Map<string,number>(),objects=new WeakMap<object,number>(),visiting=new WeakSet<object>();
 const intern=(node:any):number=>{
  const object=node!==null&&typeof node==='object';if(object){const cached=objects.get(node);if(cached!==undefined)return cached;if(visiting.has(node))throw Error('VISUAL_WORKING_RECORD_CYCLE_INVALID');visiting.add(node);}
  const item=node===null?['null']:Array.isArray(node)?['array',node.map(intern)]:typeof node==='object'?['object',Object.keys(node).sort().filter(k=>node[k]!==undefined).map(k=>[k,intern(node[k])])]:[typeof node,node];
  const key=JSON.stringify(item),prior=known.get(key);if(prior!==undefined){if(object){visiting.delete(node);objects.set(node,prior);}return prior;}
  const id=records.length;records.push(item);known.set(key,id);if(object){visiting.delete(node);objects.set(node,id);}return id;
 };
 const root=intern(value),packed={schema:SCHEMA,records,root};
 return JSON.stringify(packed).length<(logicalLength??JSON.stringify(value).length)?packed:value;
}
export function decodeVisualWorking(value:any,{shared=false,sourceBytes=undefined}:{shared?:boolean;sourceBytes?:number}={}):any{
 if(value?.schema==='cep.domain.draft.v1')return {...value,payload:decodeVisualWorking(value.payload,{shared})};
 if(value?.schema!==SCHEMA)return value;
 if(!Array.isArray(value.records)||value.root!==value.records.length-1)throw Error('VISUAL_WORKING_RECORD_POOL_INVALID');
 // The validated decompressed JSON byte length already measures this pool.
 // Re-stringifying its entire large record array only duplicates transient work.
 const expansionBudget=Math.max(64*1024*1024,(sourceBytes??bytes(value))*1024);
 const nodes:any[]=[],sizes:number[]=[],keySizes=new Map<string,number>();
 const ref=(id:any,index:number)=>{if(!Number.isSafeInteger(id)||id<0||id>=index)throw Error('VISUAL_WORKING_RECORD_REFERENCE_INVALID');return id;};
 for(let index=0;index<value.records.length;index++){
  const item=value.records[index];if(!Array.isArray(item))throw Error('VISUAL_WORKING_RECORD_INVALID');
  const [kind,data]=item;let node:any,size=0;
  if(kind==='null'){node=null;size=4;}
  else if(kind==='array'&&Array.isArray(data)){size=2;node=data.map(id=>{id=ref(id,index);size+=sizes[id]+1;return nodes[id];});}
  else if(kind==='object'&&Array.isArray(data)){
   size=2;const keys=new Set<string>();node=Object.create(null);
   for(const pair of data){if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||keys.has(pair[0]))throw Error('VISUAL_WORKING_RECORD_FIELD_INVALID');const [key,id]=pair;keys.add(key);ref(id,index);let keySize=keySizes.get(key);if(keySize===undefined){keySize=bytes(key);keySizes.set(key,keySize);}size+=keySize+sizes[id]+2;node[key]=nodes[id];}
  }else if(['string','number','boolean'].includes(kind)&&typeof data===kind&&(kind!=='number'||Number.isFinite(data))){node=data;size=bytes(data);}
  else throw Error('VISUAL_WORKING_RECORD_TYPE_INVALID');
  // Reject exponential reference expansion before allocating a decoded tree.
  if(!Number.isSafeInteger(size)||size>expansionBudget)throw Error('VISUAL_WORKING_RECORD_EXPANSION_INVALID');nodes.push(node);sizes.push(size);
 }
 // Only the private readback path may retain a DAG. Its capture owner detaches
 // and freezes every admitted object before exposing an owned snapshot. Public
 // mutable decoding continues to materialize independent JSON values.
 const decoded=shared?nodes[value.root]:JSON.parse(JSON.stringify(nodes[value.root]));
 if(!['cep.visualize.working.v1','cep.visualize.working.v2'].includes(decoded?.schema))throw Error('VISUAL_WORKING_RECORD_ROOT_INVALID');return decoded;
}
let codecWorker:Worker|null=null,workerSequence=0;
const detachedReadbacks=new WeakSet<object>();
const workerPending=new Map<number,{resolve:(value:any)=>void;reject:(error:Error)=>void}>();
/** Packing/unpacking large history belongs off the input/paint thread. The
 * same validated codec is used in Node and browsers without module workers. */
function runCodec(kind:'encode'|'decode',value:any):Promise<any>{
 if(typeof Worker==='undefined')return kind==='encode'?encodeVisualWorkingCompressed(value):decodeVisualWorkingCompressed(value);
 if(!codecWorker){try{codecWorker=new Worker(new URL('./visual-working-worker.js',import.meta.url),{type:'module'});}catch{return kind==='encode'?encodeVisualWorkingCompressed(value):decodeVisualWorkingCompressed(value);}
  codecWorker.onmessage=({data})=>{const request=workerPending.get(data.id);if(!request)return;workerPending.delete(data.id);if(!workerPending.size){codecWorker?.terminate();codecWorker=null;}if(data.ok){if(data.value&&typeof data.value==='object')detachedReadbacks.add(data.value);request.resolve(data.value);}else request.reject(Error(data.code));};
  codecWorker.onerror=()=>{codecWorker?.terminate();codecWorker=null;for(const request of workerPending.values())request.reject(Error('VISUAL_WORKING_CODEC_WORKER_FAILED'));workerPending.clear();};
 }
 return new Promise((resolve,reject)=>{const id=++workerSequence;workerPending.set(id,{resolve,reject});try{codecWorker.postMessage({id,kind,value});}catch(error){workerPending.delete(id);reject(error);}});
}
export function visualWorkingTransport(client:any,{captureReadback=structuredClone,captureDetachedReadback=null}:{captureReadback?:(value:any)=>any;captureDetachedReadback?:((value:any)=>any)|null}={}){
 const capture=value=>detachedReadbacks.has(value)&&captureDetachedReadback?captureDetachedReadback(value):captureReadback(value);
 const encodedSnapshots=new WeakMap<object,any>();
 // Only the most recently encoded private snapshot is retained. A full wire
 // equality check permits reusing its logical expansion on provider readback;
 // every caller still receives detached records and all CAS/readback checks run.
 let recent:{wire:string;logical:any}|null=null;
 const decoding=new Map<string,Promise<any>>();
 const wire=(value:any)=>value?.schema===SCHEMA?JSON.stringify([value.schema,value.records,value.root]):value?.schema===COMPRESSED_SCHEMA?JSON.stringify([value.schema,value.encoding,value.uncompressedBytes,value.sha256,value.data]):null;
 const decodeSnapshot=(value:any):Promise<any>=>{
  if(value?.schema==='cep.domain.draft.v1')return decodeSnapshot(value.payload).then(payload=>captureReadback({...value,payload}));
  if(recent&&wire(value)===recent.wire)return Promise.resolve(captureReadback(recent.logical));
  // A clean atomic snapshot commonly carries the same complete payload in
  // COMMITTED and DRAFT. Validate/decode it once while that read is in flight;
  // the private capture owner makes the shared result detached and immutable.
  const key=wire(value);if(key===null&&(!value||typeof value!=='object'))return Promise.resolve(captureReadback(value));if(key===null)return runCodec('decode',value).then(capture);
  const pending=decoding.get(key);if(pending)return pending.then(capture);
  const decoded=runCodec('decode',value);decoding.set(key,decoded);decoded.finally(()=>{if(decoding.get(key)===decoded)decoding.delete(key);}).catch(()=>{});return decoded.then(capture);
 };
 const encodeSnapshot=(value:any)=>{if(!value||typeof value!=='object')return Promise.resolve(value);const cached=encodedSnapshots.get(value);if(cached)return cached;const prepared=takePreparedWorkingTransport(value),encoded=prepared?prepared.then(packed=>runCodec('encode',packed)):(value.schema==='cep.domain.draft.v1'?encodeSnapshot(value.payload).then(payload=>({...value,payload})):runCodec('encode',value));const retained=encoded.then(packed=>{const key=wire(packed);if(key!==null)recent={wire:key,logical:Object.isFrozen(value)?value:structuredClone(value)};return packed;});encodedSnapshots.set(value,retained);retained.catch(()=>{if(encodedSnapshots.get(value)===retained)encodedSnapshots.delete(value);});return retained;};
 return {
 // Internal intent deduplication hashes the deterministic lossless record pool.
 // Never expand a repeated map/history DAG merely to identify an intent. Both
 // dispatch and reconciliation use this identity; exact readback/CAS is separate.
 intentIdentity:async(value:any)=>domainWorkingSnapshotDigest({...value,payload:await encodeSnapshot(value.payload)}),
 payloadDigest:async(value:any)=>domainWorkingSnapshotDigest(await encodeSnapshot(value)),
 request:async(method:string,path:string,body?:any,{readPayload=true}:any={})=>{
  const encoded=body&&Object.hasOwn(body,'payload')&&['/v1/domain-state/intent','/v1/domain-state/save','/v1/domain-state/publish'].includes(path)?{...body,payload:await encodeSnapshot(body.payload)}:body;
  const receipt=await client.request(method,path,encoded);
  if(!receipt||receipt.ok!==true)return receipt;
  if(!readPayload){const {payload,...metadata}=receipt;return {...metadata,payloadOmitted:true};}
  if(Object.hasOwn(receipt,'payload'))return {...receipt,payload:await decodeSnapshot(receipt.payload)};
  if(receipt.atomicSnapshot===true)return {...receipt,...Object.fromEntries(await Promise.all(['committed','draft','recovery'].map(async k=>[k,{...receipt[k],payload:await decodeSnapshot(receipt[k]?.payload)}])))};
  return receipt;
 }};
}
