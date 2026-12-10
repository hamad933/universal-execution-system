const missing=Symbol('missing');
const canonical=(v:any):string=>JSON.stringify(v,(_k,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item);
const same=(a:any,b:any)=>a===missing||b===missing?a===b:canonical(a)===canonical(b);
const copy=(v:any)=>v===missing?missing:structuredClone(v);
const pointer=(v:string)=>v.replace(/~/g,'~0').replace(/\//g,'~1');
/** Three-way reconciliation. Conflicting deletion/edit and array reorder never resurrect data. */
export function mergeWorkingState(base:any,local:any,remote:any){
 const conflicts:any[]=[];
 const visit=(b:any,l:any,r:any,path:string):any=>{
  if(same(l,r))return copy(l);if(same(b,l))return copy(r);if(same(b,r))return copy(l);
  if([b,l,r].every(v=>v!==missing&&v&&typeof v==='object'&&!Array.isArray(v))){const out:any={};for(const key of new Set([...Object.keys(b),...Object.keys(l),...Object.keys(r)])){const next=visit(Object.hasOwn(b,key)?b[key]:missing,Object.hasOwn(l,key)?l[key]:missing,Object.hasOwn(r,key)?r[key]:missing,path+'/'+pointer(key));if(next!==missing)Object.defineProperty(out,key,{value:next,enumerable:true,writable:true,configurable:true});}return out;}
  if([b,l,r].every(Array.isArray)){
   if(path.endsWith('/nodeIds')&&[b,l,r].every(rows=>rows.every(id=>typeof id==='string')&&new Set(rows).size===rows.length)){
    const sets=[b,l,r].map(rows=>new Set(rows)),all=[...new Set([...r,...l,...b])];return all.filter(id=>sets[0].has(id)?sets[1].has(id)&&sets[2].has(id):sets[1].has(id)||sets[2].has(id));
   }
   const identity=['id','representationId','mapId'].find(key=>[b,l,r].every(rows=>rows.every(row=>row&&typeof row[key]==='string')&&new Set(rows.map(row=>row[key])).size===rows.length));
   if(identity){const key=identity,ids=(rows:any[])=>rows.map(row=>row[key]),maps=[b,l,r].map(rows=>new Map(rows.map(row=>[row[key],row]))),orderBase=ids(b),orderLocal=ids(l),orderRemote=ids(r),common=new Set(orderBase.filter(id=>maps[1].has(id)&&maps[2].has(id))),order=(rows:string[])=>rows.filter(id=>common.has(id));
    if(!same(order(orderBase),order(orderLocal))&&!same(order(orderBase),order(orderRemote))&&!same(order(orderLocal),order(orderRemote))){conflicts.push({path,kind:'CONCURRENT_REORDER',base:copy(b),local:copy(l),remote:copy(r)});return copy(l);}
    const preferred=!same(order(orderBase),order(orderLocal))?orderLocal:orderRemote,all=[...new Set([...preferred,...orderLocal,...orderRemote,...orderBase])],out=[];
    for(const id of all){const next=visit(...(maps.map(map=>map.has(id)?map.get(id):missing) as [any,any,any]),path+'/'+pointer(id));if(next!==missing)out.push(next);}return out;
   }
  }
  conflicts.push({path,kind:l===missing||r===missing?'DELETE_EDIT_CONFLICT':'VALUE_CONFLICT',localMissing:l===missing,remoteMissing:r===missing,base:b===missing?null:copy(b),local:l===missing?null:copy(l),remote:r===missing?null:copy(r)});return copy(l);
 };
 const payload=visit(base,local,remote,'');return {ok:conflicts.length===0,payload,conflicts};
}
export function resolveWorkingMerge(base:any,local:any,remote:any,choices:Record<string,'local'|'remote'>){
 const merge=mergeWorkingState(base,local,remote);let payload=merge.payload;
 for(const conflict of merge.conflicts){const choice=choices[conflict.path];if(!['local','remote'].includes(choice))throw Error('WORKING_MERGE_EXPLICIT_CHOICE_REQUIRED');const value=structuredClone(conflict[choice]),deleted=conflict[choice+'Missing']===true,parts=conflict.path.split('/').slice(1).map(p=>p.replace(/~1/g,'/').replace(/~0/g,'~'));
  if(!parts.length){payload=value;continue;}let parent=payload;
  const index=(rows:any[],id:string)=>rows.findIndex(row=>row&&['id','representationId','mapId'].some(k=>row[k]===id));
  for(const part of parts.slice(0,-1)){parent=Array.isArray(parent)?parent[index(parent,part)]:Object.hasOwn(parent,part)?parent[part]:undefined;if(!parent||typeof parent!=='object')throw Error('WORKING_MERGE_PATH_STALE');}
  const key=parts.at(-1);if(Array.isArray(parent)){const i=index(parent,key);if(deleted){if(i>=0)parent.splice(i,1);}else if(i>=0)parent[i]=value;else parent.push(value);}else if(deleted)delete parent[key];else Object.defineProperty(parent,key,{value,enumerable:true,writable:true,configurable:true});
 }return payload;
}
