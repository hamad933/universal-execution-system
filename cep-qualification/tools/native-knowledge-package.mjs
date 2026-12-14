import {createHash} from 'node:crypto';
import {mkdir, open, readFile, rename, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {validateNativeKnowledge,nativeKnowledgeSchema,nativeKnowledgeDocumentReferences,nativeKnowledgeContentDigest,knowledgeCollectionKey} from '../stack/local-runtime/persistence/native-knowledge-admission.mjs';
import {knowledgeDomainSchema,validateKnowledgeArtifacts} from '../stack/local-runtime/persistence/native-knowledge-domain-admission.mjs';

export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const sha=/^[a-f0-9]{64}$/;
const admissibleCollectionId=id=>typeof id==='string'&&knowledgeCollectionKey.test(id)&&
  !/^(?:manifest|domains|con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(id);
const rowValid=row=>admissibleCollectionId(row?.collectionId)&&row.file===row.collectionId+'.json'&&sha.test(row.sha256);
const packageFile=file=>file==='domains.json'||typeof file==='string'&&file.endsWith('.json')&&admissibleCollectionId(file.slice(0,-5));
const filesOf=manifest=>[...manifest.collections,...(manifest.domainArtifacts??[])];
const json=bytes=>JSON.parse(bytes.toString('utf8'));
const absent=error=>error.code==='ENOENT';

function assertPackageManifest(manifest){
  if(manifest?.schema!==nativeKnowledgeSchema||!Array.isArray(manifest.collections)||!manifest.collections.length||
    !manifest.collections.every(rowValid)||new Set(manifest.collections.map(row=>row.collectionId.toLowerCase())).size!==manifest.collections.length||
    !Array.isArray(manifest.findings)||!Array.isArray(manifest.mathErrors))throw Error('NATIVE_KNOWLEDGE_MANIFEST_REQUIRED');
}

async function optional(file){
  try{return await readFile(file);}
  catch(error){if(!absent(error))throw error;return null;}
}

async function durableReplace(file,bytes){
  const temp=file+'.'+randomUUID()+'.tmp';
  try{
    const handle=await open(temp,'wx');
    try{await handle.writeFile(bytes);await handle.sync();}
    finally{await handle.close();}
    await rename(temp,file);
  }finally{await rm(temp,{force:true});}
}

function control(root){return join(root,'.revisions');}
function intentFile(root){return join(control(root),'transaction.json');}

export async function readPackage(root,{duringTransaction=false}={}){
  if(!duringTransaction&&await optional(intentFile(root)))throw Error('KNOWLEDGE_PACKAGE_RECOVERY_REQUIRED');
  const bytes=await readFile(join(root,'manifest.json'));
  const manifest=json(bytes);
  assertPackageManifest(manifest);
  return {manifest,bytes,digest:sha256(bytes)};
}

export async function loadNativeCollection(root,row,overlay=new Map()){
  if(!rowValid(row))throw Error('NATIVE_KNOWLEDGE_MANIFEST_IDENTITY_INVALID');
  const bytes=overlay.get(row.file)??await readFile(join(root,row.file));
  if(sha256(bytes)!==row.sha256)throw Error('NATIVE_KNOWLEDGE_MANIFEST_DIGEST_MISMATCH:'+row.file);
  const payload=json(bytes);
  if(payload.collectionId!==row.collectionId||payload.source?.sha256!==row.sourceSha256||
    payload.units?.length!==row.units)throw Error('NATIVE_KNOWLEDGE_PACKAGE_IDENTITY_MISMATCH:'+row.file);
  const validation=validateNativeKnowledge(payload);
  return {bytes,payload,validation};
}

export async function validatePackage(root,manifest,overlay){
  assertPackageManifest(manifest);
  const artifactRow=manifest.domainArtifacts?.[0]??null;
  let artifactGroup=null;
  if(artifactRow){
    if(manifest.domainArtifacts.length!==1||artifactRow.file!=='domains.json'||artifactRow.schema!==knowledgeDomainSchema||
      !sha.test(artifactRow.sha256))throw Error('KNOWLEDGE_ARTIFACT_MANIFEST_INVALID');
    const bytes=overlay?.get(artifactRow.file)??await readFile(join(root,artifactRow.file));
    if(sha256(bytes)!==artifactRow.sha256)throw Error('KNOWLEDGE_ARTIFACT_MANIFEST_DIGEST_MISMATCH');
    artifactGroup=json(bytes);
    if(artifactGroup.artifacts?.length!==artifactRow.records)throw Error('KNOWLEDGE_ARTIFACT_INVENTORY_MISMATCH');
    validateKnowledgeArtifacts(artifactGroup);
  }
  const artifactDocuments=new Set(artifactGroup?.artifacts.flatMap(row=>row.references.map(ref=>ref.documentId)));
  const known=new Map(),links=[],summaries=[],linkStats={external:0,resolved:0,pending:0,provenance:0};
  for(const row of manifest.collections){
    const {payload,validation:{targets,...summary}}=await loadNativeCollection(root,row,overlay);
    for(const {document,surface} of payload.units){
      if(known.has(document.id))throw Error('KNOWLEDGE_DUPLICATE_DOCUMENT:'+document.id);
      known.set(document.id,{blocks:targets.get(document.id),surface,collectionId:row.collectionId,
        ...(artifactDocuments.has(document.id)?{revision:document.revision,sourceIdentity:payload.source.logicalId,contentDigest:nativeKnowledgeContentDigest(document)}:{})});
      const refs=nativeKnowledgeDocumentReferences(document);
      links.push(...refs.links);linkStats.external+=refs.external;
      for(const citation of document.knowledge.citations??[]){
        if(['PENDING_C05','UNRESOLVED_REQUIRED_REFERENCE','AMBIGUOUS_REQUIRED_REFERENCE'].includes(citation.classification))linkStats.pending++;
        if(citation.classification==='SOURCE_PROVENANCE')linkStats.provenance++;
      }
    }
    for(const anchor of row.identityAnchors??[]){
      const target=known.get(anchor.documentId);
      if(target?.collectionId!==row.collectionId||target.surface!==anchor.surface||!target.blocks.has(anchor.blockId)){
        throw Error('KNOWLEDGE_MANIFEST_ANCHOR_TARGET_MISMATCH:'+row.file+':'+anchor.alias);
      }
    }
    summaries.push(summary);
  }
  const missing=links.filter(link=>{
    const target=known.get(link.documentId);
    return !target||link.surface&&target.surface!==link.surface||link.blockId&&!target.blocks.has(link.blockId);
  });
  linkStats.resolved=links.length-missing.length;
  if(artifactGroup)validateKnowledgeArtifacts(artifactGroup,known);
  return {known,links,missing,summaries,linkStats,artifactGroup};
}

async function recoverPackage(root){
  const transaction=await optional(intentFile(root));
  if(!transaction)return;
  const {base,next,files}=json(transaction);
  if(!sha.test(base)||!sha.test(next)||!Array.isArray(files)||files.some(file=>!packageFile(file)))throw Error('KNOWLEDGE_RECOVERY_INTENT_INVALID');
  const live=await readPackage(root,{duringTransaction:true});
  if(live.digest!==next){
    if(live.digest!==base)throw Error('KNOWLEDGE_RECOVERY_MANIFEST_CONFLICT');
    const basis=join(control(root),base);
    for(const file of files){
      const prior=filesOf(live.manifest).find(row=>row.file===file);
      if(!prior){await rm(join(root,file),{force:true});continue;}
      const original=await readFile(join(basis,file));
      if(sha256(original)!==prior.sha256)throw Error('KNOWLEDGE_RECOVERY_PREIMAGE_MISMATCH:'+file);
      await durableReplace(join(root,file),original);
    }
  }else{
    for(const file of files){
      const row=filesOf(live.manifest).find(item=>item.file===file);
      if(!row||sha256(await readFile(join(root,file)))!==row.sha256)throw Error('KNOWLEDGE_RECOVERY_PUBLISHED_PAYLOAD_MISMATCH:'+file);
    }
  }
  await rm(intentFile(root));
}

export async function withPackageUpdate(root,work){
  const dir=control(root),lock=join(dir,'writer.lock');
  await mkdir(dir,{recursive:true});
  let handle;
  try{handle=await open(lock,'wx');}
  catch(error){
    if(error.code!=='EEXIST')throw error;
    let owner;
    try{owner=Number((await readFile(lock,'utf8')).trim());}
    catch(race){if(!absent(race))throw race;}
    if(!Number.isSafeInteger(owner)||owner<=0)throw Error('KNOWLEDGE_PACKAGE_UPDATE_BUSY');
    try{process.kill(owner,0);throw Error('KNOWLEDGE_PACKAGE_UPDATE_BUSY');}
    catch(state){if(state.code!=='ESRCH')throw state;}
    await rename(lock,lock+'.stale-'+randomUUID());
    handle=await open(lock,'wx');
  }
  try{
    await handle.writeFile(String(process.pid));await handle.sync();
    await recoverPackage(root);
    return await work(await readPackage(root));
  }finally{
    await handle.close();
    await rm(lock,{force:true});
  }
}

export async function publishPackage(root,current,manifest,overlay){
  if(!overlay.size)return;
  assertPackageManifest(manifest);
  const nextFiles=new Map(filesOf(manifest).map(row=>[row.file,row]));
  const basisFiles=new Map(filesOf(current.manifest).map(row=>[row.file.toLowerCase(),row]));
  for(const [file,bytes] of overlay){
    const old=basisFiles.get(file.toLowerCase());
    if(!packageFile(file)||old&&old.file!==file||nextFiles.get(file)?.sha256!==sha256(bytes))throw Error('KNOWLEDGE_PACKAGE_PATH_OR_CONTENT_INVALID:'+file);
  }
  const basis=join(control(root),current.digest);
  await mkdir(basis,{recursive:true});
  await durableReplace(join(basis,'manifest.json'),current.bytes);
  for(const file of overlay.keys()){
    const old=basisFiles.get(file.toLowerCase());
    if(old){
      const previous=await readFile(join(root,file));
      if(sha256(previous)!==old.sha256)throw Error('KNOWLEDGE_PACKAGE_CHANGED:'+file);
      const retained=await optional(join(basis,file));
      if(retained&&!retained.equals(previous))throw Error('KNOWLEDGE_RECOVERY_PREIMAGE_MISMATCH:'+file);
      if(!retained)await durableReplace(join(basis,file),previous);
    }
  }
  const bytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  await durableReplace(intentFile(root),JSON.stringify({base:current.digest,next:sha256(bytes),files:[...overlay.keys()]}));
  try{
    for(const [file,payload] of overlay)await durableReplace(join(root,file),payload);
    await durableReplace(join(root,'manifest.json'),bytes);
  }finally{await recoverPackage(root);}
}
