import {createHash} from 'node:crypto';
import {lstat,stat,readFile} from 'node:fs/promises';
import {dirname,extname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {selectedLocalPath} from './local-path-custody.mjs';
import {relativeMedia,readVmdkDescriptor,backingPath} from './catalog-import.mjs';
import {inspectNativeSource} from './source-maintenance.mjs';
import {runTool} from './engine-tools.mjs';

const helper=fileURLToPath(new URL('./source-access-win.py',import.meta.url));
const normalized=id=>String(id||'').replace(/[{}]/g,'').toLowerCase();
const reason=e=>e.code||e.message;
export async function diagnoseNativeSourceAccess(input,signal){
  const path=await selectedLocalPath(input?.path,'APPLIANCE_SOURCE_DEFINITION_PATH_CHANGED');
  if(!['.vmx','.vbox'].includes(extname(path).toLowerCase())||!(await stat(path)).isFile())
    throw Error('APPLIANCE_SOURCE_DEFINITION_INVALID');
  const selected=new Map([[path,{path,kind:'DEFINITION'}]]),unresolved=[];
  let source=null;
  const add=(path,kind)=>{if(!selected.has(path))selected.set(path,{path,kind});};
  const issue=(locator,e)=>unresolved.push({locator,reason:reason(e)});
  const mediaPath=async(locator)=>{
    const p=await selectedLocalPath(resolve(dirname(path),locator),'APPLIANCE_SOURCE_MEDIA_PATH_CHANGED');
    if(!(await stat(p)).isFile())throw Error('APPLIANCE_SOURCE_MEDIA_NOT_FILE');
    return p;
  };
  try{source=await inspectNativeSource({path},signal);}
  catch(e){if(signal?.aborted)throw e;issue(path,e);}
  if(source?.provider==='vmware'){
    for(const slot of source.mediaGraph.attachments||[]){
      try{
        let member=await relativeMedia(path,slot.locator),child=null;
        const scope=dirname(member),visited=new Set();
        while(member){
          signal?.throwIfAborted();
          add(member,'MEDIA');
          if(visited.has(member)||visited.size>=32)throw Error('APPLIANCE_DISK_CHAIN_CYCLE_OR_DEPTH');
          visited.add(member);
          const descriptor=await readVmdkDescriptor(member);
          if(child&&child.parentCid!==descriptor.cid)throw Error('APPLIANCE_VMDK_PARENT_CID_MISMATCH');
          for(const locator of descriptor.extents){
            try{add(await backingPath(scope,member,locator),'MEDIA_EXTENT');}catch(e){issue(locator,e);}
          }
          child=descriptor;
          member=descriptor.parent?await backingPath(scope,member,descriptor.parent):null;
        }
      }catch(e){if(signal?.aborted)throw e;issue(slot.locator,e);}
    }
  }else if(source?.provider==='virtualbox'){
    const graph=source.mediaGraph,byId=new Map();
    for(const disk of graph.media||[]){
      const id=normalized(disk.id);
      if(!id||byId.has(id)){issue(disk.location,Error('APPLIANCE_SOURCE_MEDIA_IDENTITY_AMBIGUOUS'));continue;}
      byId.set(id,disk);
    }
    for(const attached of graph.attachments||[]){
      if(attached.owner!=='current'||attached.kind!=='HardDisk')continue;
      let id=normalized(attached.image);const seen=new Set();
      do{
        const disk=byId.get(id);
        if(!disk||seen.has(id)||seen.size>=32){issue(id,Error('APPLIANCE_SOURCE_MEDIA_GRAPH_UNRESOLVED'));break;}
        seen.add(id);
        try{add(await mediaPath(disk.location),'MEDIA');}catch(e){issue(disk.location,e);}
        id=normalized(disk.parent);
      }while(id);
    }
  }
  if(source?.savedState?.path)add(source.savedState.path,'SAVED_STATE');
  else if(source?.savedState?.reference)issue(source.savedState.reference,Error(source.savedState.status));
  const resources=[];
  // Explicit selected-source diagnosis only. Batches fit the native Windows
  // command-line limit; no corpus scan or full image-content hashing.
  const chunks=[];let batch=[];
  for(const resource of selected.values()){
    if(batch.length&&JSON.stringify([...batch,resource]).length>10000){chunks.push(batch);batch=[];}
    batch.push(resource);
  }
  if(batch.length)chunks.push(batch);
  for(const group of chunks){
    signal?.throwIfAborted();
    if(process.platform!=='win32'){
      resources.push(...group.map(x=>({...x,access:{state:'WINDOWS_SHARE_PROVIDER_UNAVAILABLE'},custodyHeld:false,staleLockEstablished:false})));
      continue;
    }
    try{
      const result=await runTool(process.env.CEP_APPLIANCE_PYTHON||'python',[helper,JSON.stringify(group)],{timeout:45000,signal});
      const rows=JSON.parse(result.stdout);
      if(!Array.isArray(rows)||rows.length!==group.length||rows.some((x,i)=>x.path!==group[i].path||x.kind!==group[i].kind||x.custodyHeld!==false||x.staleLockEstablished!==false))
        throw Error('APPLIANCE_SOURCE_ACCESS_PROVIDER_RESULT_INVALID');
      resources.push(...rows);
    }catch(e){
      if(signal?.aborted)throw e;
      resources.push(...group.map(x=>({...x,access:{state:'ACCESS_OBSERVATION_UNAVAILABLE',reason:reason(e)},custodyHeld:false,staleLockEstablished:false})));
    }
  }
  for(const resource of resources){
    try{
      const marker=resource.path+'.lck';await lstat(marker);
      resource.advisoryMarker={path:marker,ownership:'NOT_ESTABLISHED'};
    }catch(e){if(e.code!=='ENOENT'&&e.code!=='ENOTDIR')resource.markerObservation=reason(e);}
  }
  let descriptorStable=false;
  if(source){
    try{const bytes=await readFile(path);descriptorStable=createHash('sha256').update(bytes).digest('hex')===source.descriptorDigest;}catch{}
    if(!descriptorStable)issue(path,Error('APPLIANCE_SOURCE_DEFINITION_CHANGED_DURING_INSPECTION'));
  }
  return {path,provider:source?.provider??null,resources,unresolved,descriptorStable,
    dependencyScope:source&&descriptorStable&&!unresolved.length?'DECLARED_SELECTED_RESOURCE_GRAPH':'PARTIAL_DECLARED_RESOURCE_GRAPH',
    custodyHeld:false,staleLockEstablished:false,
    observedAt:new Date().toISOString()};
}
