import {lstat,realpath} from 'node:fs/promises';
import {isAbsolute,join,parse,resolve,sep} from 'node:path';

// A selected local Windows path may be spelled using its 8.3 name or a
// different case. Resolve that spelling once at the admission boundary.
// Do not weaken the exact-path checks on internal managed descendants.
export async function selectedLocalPath(path,changedCode){
  if(typeof path!=='string'||path.includes('\0')||!isAbsolute(path)||path.startsWith('\\\\')||
      (process.platform==='win32'&&(!/^[a-z]:[\\/]/i.test(path)||path.slice(2).includes(':')))){
    throw Error('APPLIANCE_LOCAL_SOURCE_PATH_REQUIRED');
  }
  const requested=resolve(path),actual=await realpath(requested);
  if(actual===requested)return actual;
  const changed=()=>Error(changedCode);
  if(process.platform!=='win32')throw changed();
  const from=parse(requested).root,to=parse(actual).root;
  const a=requested.slice(from.length).split(sep).filter(Boolean);
  const b=actual.slice(to.length).split(sep).filter(Boolean);
  if(from.toLowerCase()!==to.toLowerCase()||a.length!==b.length)throw changed();
  let selected=from,canonical=to;
  for(let i=0;i<a.length;i++){
    selected=join(selected,a[i]);canonical=join(canonical,b[i]);
    const [left,right,observed]=await Promise.all([lstat(selected,{bigint:true}),lstat(canonical,{bigint:true}),realpath(selected)]);
    if(left.isSymbolicLink()||right.isSymbolicLink()||left.dev!==right.dev||left.ino!==right.ino||observed!==canonical)throw changed();
  }
  if(await realpath(requested)!==actual)throw changed();
  return actual;
}
