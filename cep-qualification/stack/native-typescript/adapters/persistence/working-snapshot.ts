const canonicalSnapshots=new WeakMap<object,string>();
const privateSnapshotValues=new WeakSet<object>();
// Canonical readback often already has sorted JSON keys. Preserve such subtrees
// while normalizing, instead of allocating a second complete document graph.
const normalize=(value:any):any=>{
 if(!value||typeof value!=='object'||canonicalSnapshots.has(value)||privateSnapshotValues.has(value))return value;
 if(Array.isArray(value)){let result:any[]=null;for(let index=0;index<value.length;index++){const next=normalize(value[index]);if(next!==value[index]&&!result)result=value.slice();if(result)result[index]=next;}return result||value;}
 const original=Object.keys(value),keys=original.filter(key=>value[key]!==undefined).sort(),plain=Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null;
 let result:any=null;if(!plain||keys.length!==original.length||keys.some((key,index)=>key!==original[index]))result={};
 for(const key of keys){const next=normalize(value[key]);if(next!==value[key]&&!result){result={};for(const prior of keys){if(prior===key)break;Object.defineProperty(result,prior,{value:value[prior],enumerable:true,writable:true,configurable:true});}}if(result)Object.defineProperty(result,key,{value:next,enumerable:true,writable:true,configurable:true});}
 return result||value;
};
export const canonicalDomainWorkingState=(value:any):string=>{
 if(value&&typeof value==='object'){
  if(canonicalSnapshots.has(value))return canonicalSnapshots.get(value);
  // Private immutable children already have exact canonical bytes. Compose the
  // shallow envelope without walking their entire document/history again.
  if(!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)&&Object.values(value).some(child=>child&&typeof child==='object'&&canonicalSnapshots.has(child))){
   return '{'+Object.keys(Object.fromEntries(Object.keys(value).sort().map(key=>[key,null]))).filter(key=>value[key]!==undefined&&typeof value[key]!=='function'&&typeof value[key]!=='symbol').map(key=>JSON.stringify(key)+':'+canonicalDomainWorkingState(value[key])).join(',')+'}';
  }
 }
 return JSON.stringify(normalize(value));
};

/** Private detached immutable capture, reusable across one owner's save/recovery
 * pipeline. Public caller objects stay mutable and cannot alter an admitted save. */
export function captureDomainWorkingSnapshot(value:any):any{
 if(value===undefined)return undefined;
 if(value&&typeof value==='object'&&(canonicalSnapshots.has(value)||privateSnapshotValues.has(value)))return value;
 const shared=value&&typeof value==='object'&&!Array.isArray(value)&&Object.values(value).some(child=>child&&typeof child==='object'&&(canonicalSnapshots.has(child)||privateSnapshotValues.has(child)));
 const detached=shared?Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,value[key]&&typeof value[key]==='object'&&(canonicalSnapshots.has(value[key])||privateSnapshotValues.has(value[key]))?value[key]:structuredClone(value[key])])):structuredClone(value);
 const bytes=canonicalDomainWorkingState(detached),captured=freezeSnapshot(shared?detached:JSON.parse(bytes));
 if(captured&&typeof captured==='object')canonicalSnapshots.set(captured,bytes);return captured;
}
const freezeSnapshot=(captured:any)=>{const pending=[captured];while(pending.length){const item=pending.pop();if(!item||typeof item!=='object'||Object.isFrozen(item))continue;for(const child of Object.values(item))if(child&&typeof child==='object')pending.push(child);Object.freeze(item);privateSnapshotValues.add(item);}return captured;};

/** Admit a surrendered JSON graph received from a terminated/private Worker.
 * No caller retains a mutable alias. Ordinary/public inputs must use capture.
 * Canonical key order and deep immutability remain the same owner contract. */
export function admitDetachedWorkingSnapshot(value:any):any{
 const pending:any[]=[value,false],visiting=new WeakSet<object>(),seen=new WeakSet<object>(),objects:any[]=[];
 // Validate the complete surrendered graph before branding/freezing any part.
 while(pending.length){const exit=pending.pop(),item=pending.pop();if(item===null)continue;const type=typeof item;if(type!=='object'){if(type!=='string'&&type!=='boolean'&&(type!=='number'||!Number.isFinite(item)))throw Error('DETACHED_WORKING_JSON_REQUIRED');continue;}if(privateSnapshotValues.has(item)||seen.has(item))continue;if(exit){visiting.delete(item);seen.add(item);objects.push(item);continue;}if(visiting.has(item))throw Error('WORKING_SNAPSHOT_CYCLE_INVALID');visiting.add(item);
  const array=Array.isArray(item),prototype=Object.getPrototypeOf(item);if(!array&&prototype!==Object.prototype&&prototype!==null||array&&Object.keys(item).length!==item.length)throw Error('DETACHED_WORKING_JSON_REQUIRED');pending.push(item,true);for(const child of Object.values(item)){if(child===null)continue;const type=typeof child;if(typeof child==='object'){if(!seen.has(child)&&!privateSnapshotValues.has(child))pending.push(child,false);}else if(type!=='string'&&type!=='boolean'&&(type!=='number'||!Number.isFinite(child)))throw Error('DETACHED_WORKING_JSON_REQUIRED');}
 }
 for(const item of objects){if(!Array.isArray(item)){const keys=Object.keys(item),sorted=keys.slice().sort();if(keys.some((key,index)=>key!==sorted[index])){const entries=sorted.map(key=>[key,item[key]]);for(const key of keys)delete item[key];for(const [key,child] of entries)Object.defineProperty(item,key,{value:child,enumerable:true,writable:true,configurable:true});}}Object.freeze(item);privateSnapshotValues.add(item);}return value;
}

/** Copy-on-write capture over already admitted immutable snapshot leaves.
 * Public mutable records are copied; only private canonical-branded leaves can
 * be shared. Readback may defer expanded canonical bytes until actually needed;
 * exact serialization remains with this same canonical owner. */
export function captureSharedWorkingSnapshot(value:any,{cacheCanonical=true,previousSnapshot=undefined}:any={}):any{
 const visiting=new WeakSet<object>();
 const capturedObjects=new WeakMap<object,{value:any;bytes:string}>();
 const capture=(item:any,arrayItem=false,previous:any=undefined):{value:any;bytes:string}=>{
  if(previous&&typeof previous==='object'&&!privateSnapshotValues.has(previous))previous=undefined;
  if(item&&typeof item==='object'&&(canonicalSnapshots.has(item)||privateSnapshotValues.has(item))){const bytes=cacheCanonical?(canonicalSnapshots.get(item)??canonicalDomainWorkingState(item)):undefined;if(cacheCanonical)canonicalSnapshots.set(item,bytes);return {value:item,bytes};}
  if(item&&typeof item==='object'&&capturedObjects.has(item))return capturedObjects.get(item);
  if(typeof item==='function'||typeof item==='symbol')throw new DOMException('Working snapshots require cloneable JSON','DataCloneError');
  if(!item||typeof item!=='object'){
   if(typeof item==='bigint')throw new TypeError('Working snapshots require JSON numbers');
   const value=item===undefined?(arrayItem?null:undefined):typeof item==='number'?Number.isFinite(item)?item===0?0:item:null:item;
   // Primitive values are immutable. Serializing and parsing every large text
   // leaf only duplicates strings; detached custody is required for objects.
   return {value,bytes:cacheCanonical?JSON.stringify(value):undefined};
  }
  if(visiting.has(item))throw Error('WORKING_SNAPSHOT_CYCLE_INVALID');visiting.add(item);
  let result:any,bytes:string;
  if(Array.isArray(item)){const entries=Array.from({length:item.length},(_,index)=>capture(item[index],true,Array.isArray(previous)?previous[index]:undefined));result=Array.isArray(previous)&&previous.length===entries.length&&entries.every((entry,index)=>entry.value===previous[index])?previous:entries.map(entry=>entry.value);if(cacheCanonical)bytes='['+entries.map(entry=>entry.bytes).join(',')+']';}
  else if(Object.getPrototypeOf(item)===Object.prototype||Object.getPrototypeOf(item)===null){const keys=Object.keys(Object.fromEntries(Object.keys(item).sort().map(key=>[key,null]))),entries=keys.filter(key=>item[key]!==undefined).map(key=>[key,capture(item[key],false,previous&&!Array.isArray(previous)?previous[key]:undefined)] as const);result=previous&&!Array.isArray(previous)&&Object.keys(previous).length===entries.length&&entries.every(([key,entry])=>Object.hasOwn(previous,key)&&entry.value===previous[key])?previous:Object.fromEntries(entries.map(([key,entry])=>[key,entry.value]));if(cacheCanonical)bytes='{'+entries.map(([key,entry])=>JSON.stringify(key)+':'+entry.bytes).join(',')+'}';}
  else{result=captureDomainWorkingSnapshot(item);bytes=canonicalDomainWorkingState(result);}
  visiting.delete(item);const captured={value:Object.freeze(result),bytes};capturedObjects.set(item,captured);privateSnapshotValues.add(captured.value);return captured;
 };
 const result=capture(value,false,previousSnapshot);if(cacheCanonical&&result.value&&typeof result.value==='object')canonicalSnapshots.set(result.value,result.bytes);return result.value;
}

/** Exact JSON-value comparison for admitted snapshots, without expanding DAGs
 * into repeated canonical strings. Array order and every field remain material. */
export function sameDomainWorkingSnapshots(left:any,right:any):boolean{
 const pending:[any,any,boolean][]=[[left,right,false]],seen=new WeakMap<object,WeakSet<object>>();
 const primitive=(value:any,arrayItem:boolean)=>value===undefined&&arrayItem?null:typeof value==='number'&&!Number.isFinite(value)?null:value;
 while(pending.length){let [a,b,arrayItem]=pending.pop();a=primitive(a,arrayItem);b=primitive(b,arrayItem);
  if([typeof a,typeof b].some(type=>['bigint','function','symbol'].includes(type)))throw new TypeError('Working snapshots require admitted JSON values');
  if(a===b)continue;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  if(Array.isArray(a)!==Array.isArray(b))return false;let matched=seen.get(a);if(matched?.has(b))continue;if(!matched){matched=new WeakSet();seen.set(a,matched);}matched.add(b);
  if(Array.isArray(a)){if(a.length!==b.length)return false;for(let i=0;i<a.length;i++)pending.push([a[i],b[i],true]);}
  else{const keys=Object.keys(a).filter(key=>a[key]!==undefined),other=Object.keys(b).filter(key=>b[key]!==undefined);if(keys.length!==other.length)return false;for(const key of keys){if(!Object.hasOwn(b,key)||b[key]===undefined)return false;pending.push([a[key],b[key],false]);}}
 }
 return true;
}

let digestWorker:Worker|null=null,digestSequence=0;
const digestPending=new Map();
const fingerprintCache=new WeakMap();
/** One exact fingerprint per private immutable payload. Large canonical
 * strings stay out of the intent map; browser digest preparation stays in
 * the worker. The same independent wire digest also fences confirmation. */
async function computeSnapshotFingerprint(value){
 const cached=value&&typeof value==='object'?canonicalSnapshots.get(value):undefined;
 // A bounded known-small canonical string does not need another Worker.
 if(typeof Worker==='undefined'||cached!==undefined&&cached.length<=65536){
  const bytes=new TextEncoder().encode(cached??canonicalDomainWorkingState(value)),hash=await crypto.subtle.digest('SHA-256',bytes);
  return Object.freeze({digest:Array.from(new Uint8Array(hash)).map(byte=>byte.toString(16).padStart(2,'0')).join(''),logicalBytes:bytes.byteLength});
 }
 if(!digestWorker){
  digestWorker=new Worker(new URL('./working-snapshot-digest-worker.js',import.meta.url),{type:'module'});
  digestWorker.onmessage=({data})=>{
   const request=digestPending.get(data.id);if(!request)return;digestPending.delete(data.id);
   if(!digestPending.size){digestWorker?.terminate();digestWorker=null;}
   if(data.ok&&/^[a-f0-9]{64}$/.test(data.digest||'')&&Number.isSafeInteger(data.logicalBytes)&&data.logicalBytes>=0)request.resolve(Object.freeze({digest:data.digest,logicalBytes:data.logicalBytes}));else request.reject(Error(data.code||'WORKING_DIGEST_WORKER_RECEIPT_INVALID'));
  };
  digestWorker.onerror=()=>{digestWorker?.terminate();digestWorker=null;for(const request of digestPending.values())request.reject(Error('WORKING_DIGEST_WORKER_FAILED'));digestPending.clear();};
 }
 return new Promise((resolve,reject)=>{
  const id=++digestSequence;digestPending.set(id,{resolve,reject});
  try{digestWorker.postMessage({id,...(cached===undefined?{value}:{canonical:cached})});}
  catch(error){digestPending.delete(id);if(!digestPending.size){digestWorker?.terminate();digestWorker=null;}reject(error);}
 });
}
export function domainWorkingSnapshotFingerprint(value){
 const immutable=value&&typeof value==='object'&&(canonicalSnapshots.has(value)||privateSnapshotValues.has(value));
 if(!immutable)return computeSnapshotFingerprint(value);
 const known=fingerprintCache.get(value);if(known)return known;
 const result=computeSnapshotFingerprint(value);fingerprintCache.set(value,result);
 result.catch(()=>{if(fingerprintCache.get(value)===result)fingerprintCache.delete(value);});
 return result;
}
export async function domainWorkingSnapshotDigest(value){return (await domainWorkingSnapshotFingerprint(value)).digest;}

let worker:Worker|null=null,sequence=0;
type SnapshotResult={bytes:string;value:any;transport:Promise<any>|null};
const pending=new Map<number,{resolve:(result:SnapshotResult)=>void;reject:(error:Error)=>void;transport:Promise<any>;resolveTransport:(value:any)=>void;rejectTransport:(error:Error)=>void}>();
const preparedTransports=new WeakMap<object,Promise<any>>();
/** One-shot private preparation from the same captured worker graph. Consumers
 * receive a detached transport; a failed preparation cannot poison a retry. */
export function takePreparedWorkingTransport(value:any):Promise<any>|null{
 const prepared=value&&typeof value==='object'?preparedTransports.get(value):null;if(!prepared)return null;
 preparedTransports.delete(value);return prepared.then(packed=>structuredClone(packed));
}
/** Capture graph ownership synchronously in postMessage. The worker publishes
 * canonical bytes first, then prepares transport while the UI freezes its copy. */
export function captureDomainWorkingSnapshotAsync(value:any):Promise<any>{
 if(value===undefined||value&&typeof value==='object'&&canonicalSnapshots.has(value))return Promise.resolve(value);
 if(typeof Worker==='undefined')return Promise.resolve(captureDomainWorkingSnapshot(value));
 if(!worker){try{worker=new Worker(new URL('./working-snapshot-worker.js',import.meta.url),{type:'module'});}catch{return Promise.resolve(captureDomainWorkingSnapshot(value));}
  worker.onmessage=({data})=>{const request=pending.get(data.id);if(!request)return;
   if(data.stage==='transport'){pending.delete(data.id);if(data.ok)request.resolveTransport(data.value);else request.rejectTransport(Error(data.code));return;}
   if(!data.ok){pending.delete(data.id);const error=Error(data.code);request.reject(error);request.rejectTransport(error);return;}
   request.resolve({bytes:data.bytes,value:data.value,transport:data.hasTransport?request.transport:null});if(!data.hasTransport){pending.delete(data.id);request.resolveTransport(undefined);}
  };
  worker.onerror=()=>{worker?.terminate();worker=null;for(const request of pending.values()){const error=Error('WORKING_SNAPSHOT_WORKER_FAILED');request.reject(error);request.rejectTransport(error);}pending.clear();};
 }
 return new Promise<SnapshotResult>((resolve,reject)=>{const id=++sequence;let resolveTransport:(value:any)=>void,rejectTransport:(error:Error)=>void;const transport=new Promise((ok,fail)=>{resolveTransport=ok;rejectTransport=fail;});transport.catch(()=>undefined);pending.set(id,{resolve,reject,transport,resolveTransport,rejectTransport});try{worker.postMessage({id,value});}catch(error){pending.delete(id);rejectTransport(error);reject(error);}}).then(({bytes,value:captured,transport})=>{
  return freezeSnapshotAsync(captured).then(()=>{if(captured&&typeof captured==='object'){canonicalSnapshots.set(captured,bytes);if(transport)preparedTransports.set(captured,transport);}return captured;});
 });
}

const freezeSnapshotAsync=async(captured:any)=>{const pending=[captured];while(pending.length){const deadline=performance.now()+5;do{const item=pending.pop();if(!item||typeof item!=='object'||Object.isFrozen(item))continue;for(const child of Object.values(item))if(child&&typeof child==='object')pending.push(child);Object.freeze(item);privateSnapshotValues.add(item);}while(pending.length&&performance.now()<deadline);if(pending.length)await new Promise(resolve=>setTimeout(resolve,0));}return captured;};
