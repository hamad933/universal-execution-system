import {canonicalDomainWorkingState,captureSharedWorkingSnapshot} from './working-snapshot.js';
import {encodeVisualWorking} from './visual-working-codec.js';
const scope=globalThis as any;
scope.onmessage=({data}:MessageEvent)=>{
 try{
  const captured=captureSharedWorkingSnapshot(data.value),bytes=canonicalDomainWorkingState(captured),hasTransport=['cep.visualize.working.v1','cep.visualize.working.v2'].includes(captured?.schema);
  scope.postMessage({id:data.id,ok:true,stage:'snapshot',bytes,value:captured,hasTransport});
  if(hasTransport)try{scope.postMessage({id:data.id,ok:true,stage:'transport',value:encodeVisualWorking(captured,bytes.length)});}catch(error){scope.postMessage({id:data.id,ok:false,stage:'transport',code:String((error as Error).message||error)});}
 }catch(error){scope.postMessage({id:data.id,ok:false,stage:'snapshot',code:String((error as Error).message||error)});}
};
