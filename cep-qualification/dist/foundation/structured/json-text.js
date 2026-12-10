/** JSON's ordinary engine is fast. The explicit stack serves a legal deep
 * JSON tree when the engine's recursion limit would reject the same bytes. */
export function stringifyDeepJson(root        ,{canonical=false}={})                 {
  const tryScalar=(value        )=>typeof value==='object'&&value!==null?null:JSON.stringify(value);
  if(root===null||typeof root!=='object')return JSON.stringify(root);
  const pieces         =[],active=new WeakSet        ();
  const stack                                                                                               =[];
  const open=(value       )=>{
    if(active.has(value))throw new TypeError('Converting circular structure to JSON');
    const array=Array.isArray(value);
    if(!array&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw new TypeError('DEEP_PLAIN_JSON_REQUIRED');
    if(typeof (value                     ).toJSON==='function')throw new TypeError('DEEP_PLAIN_JSON_REQUIRED');
    let keys=array?null:Object.keys(value);
    if(keys&&canonical)keys=Object.keys(Object.fromEntries(keys.sort().map(key=>[key,null])));
    active.add(value);pieces.push(array?'[':'{');
    stack.push({value,array,keys,length:array?value.length:keys .length,index:0,written:false});
  };
  open(root);
  while(stack.length){
    const frame=stack.at(-1) ;
    if(frame.index===frame.length){
      pieces.push(frame.array?']':'}');active.delete(frame.value);stack.pop();
      continue;
    }
    const index=frame.index++,key=frame.array?String(index):frame.keys [index];
    const value=frame.value[key],scalar=tryScalar(value);
    if(scalar===undefined&&!frame.array)continue;
    if(frame.written)pieces.push(',');
    if(!frame.array)pieces.push(JSON.stringify(key),':');
    frame.written=true;
    if(scalar===null)open(value);
    else pieces.push(scalar??'null');
  }
  return pieces.join('');
}

export function losslessJson(value        ){
  try{return JSON.stringify(value);}
  catch(error){if(!(error instanceof RangeError))throw error;return stringifyDeepJson(value);}
}

export async function verifyStoredDocumentDigest(receipt){
  if(!receipt?.document||typeof receipt.digest!=='string'||!/^[a-f0-9]{64}$/.test(receipt.digest))return 'UNAVAILABLE';
  const stored={...receipt.document};
  if(receipt.storedRevisionPresent===true){
    if(!Object.hasOwn(receipt,'storedDocumentRevision'))return 'UNAVAILABLE';
    stored.revision=receipt.storedDocumentRevision;
  }else if(receipt.storedRevisionPresent===false)delete stored.revision;
  else if(receipt.storedRevisionPresent!==undefined)return 'UNAVAILABLE';
  try{
    const serialized=stringifyDeepJson(stored,{canonical:true});
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(serialized));
    const hex=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    return hex===receipt.digest?'MATCH':'MISMATCH';
  }catch{return 'UNAVAILABLE';}
}
