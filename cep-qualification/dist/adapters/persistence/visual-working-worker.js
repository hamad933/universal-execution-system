import {encodeVisualWorkingCompressed,decodeVisualWorkingCompressed} from './visual-working-codec.js';
const scope=globalThis       ;
scope.onmessage=async({data}             )=>{const {id,kind,value}=data;try{if(!['encode','decode'].includes(kind))throw Error('VISUAL_WORKING_CODEC_OPERATION_INVALID');scope.postMessage({id,ok:true,value:kind==='encode'?await encodeVisualWorkingCompressed(value):await decodeVisualWorkingCompressed(value)});}catch(error){scope.postMessage({id,ok:false,code:String((error         ).message||error)});}};
