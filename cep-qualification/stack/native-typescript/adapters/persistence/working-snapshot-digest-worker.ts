import {canonicalDomainWorkingState} from './working-snapshot.js';
const scope=globalThis as any;
// Keep large digest operations serial, including asynchronous crypto completion.
let pending=Promise.resolve();
scope.onmessage=({data}:MessageEvent)=>{pending=pending.catch(()=>undefined).then(async()=>{
 try{const bytes=new TextEncoder().encode(typeof data.canonical==='string'?data.canonical:canonicalDomainWorkingState(data.value)),hash=await crypto.subtle.digest('SHA-256',bytes),digest=Array.from(new Uint8Array(hash)).map(byte=>byte.toString(16).padStart(2,'0')).join('');scope.postMessage({id:data.id,ok:true,digest,logicalBytes:bytes.byteLength});}
 catch(error){scope.postMessage({id:data.id,ok:false,code:String((error as Error).message||error)});}
});};
