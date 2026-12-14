import {mkdir,readFile,realpath,writeFile} from 'node:fs/promises';
import {isAbsolute,join,posix,relative,resolve,sep} from 'node:path';
import {
  nativeKnowledgeContentDigest,nativeKnowledgeSchema,portableKnowledgeDocumentKey,
  portableKnowledgeKey,portableKnowledgeSource
} from '../stack/local-runtime/persistence/native-knowledge-admission.mjs';
import {loadNativeCollection,publishPackage,sha256,validatePackage,withPackageUpdate} from './native-knowledge-package.mjs';
import {knowledgeDomainSchema,validateKnowledgeArtifacts} from '../stack/local-runtime/persistence/native-knowledge-domain-admission.mjs';
import {canonicalJson} from '../stack/local-runtime/persistence/structured-write-provider-preparation.mjs';

export const portableInputSchema='cep.knowledge-input.portable.v1';
const fragmentSchema='cep.knowledge.structured-fragment.v1';
const formats=new Map([['markdown','.md'],['html','.html'],['structured','.json']]);
const encodeHTML=text=>text.replaceAll('&','&amp;').replaceAll('"','&quot;');
const storageHost=/^(?:drive|docs)\.google\.com$|^drive\.(?:usercontent\.google\.com|googleusercontent\.com)$/i;
const walk=function*(blocks){for(const block of blocks){yield block;if(block.children)yield* walk(block.children);}};

function sourcePath(path){
  if(typeof path!=='string'||!/^[\p{L}\p{N} ._/-]+$/u.test(path)||path.startsWith('/')||
    path.split('/').some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)))throw Error('KNOWLEDGE_SOURCE_PATH_INVALID');
  return path;
}

async function acceptedBlob(root,item){
  const path=sourcePath(item.path);
  const full=await realpath(resolve(root,path)),rel=relative(root,full);
  if(!rel||isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))throw Error('KNOWLEDGE_SOURCE_PATH_OUTSIDE_ROOT');
  const bytes=await readFile(full);
  if(bytes.length!==item.bytes||sha256(bytes)!==item.sha256)throw Error('SOURCE_DIGEST_MISMATCH:'+path);
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}

async function acceptedDocuments(root,manifest){
  if(!Array.isArray(manifest.collections)||!manifest.collections.length)throw Error('PORTABLE_KNOWLEDGE_COLLECTIONS_REQUIRED');
  const collections=new Set(),sources=new Set(),paths=new Set();
  for(const collection of manifest.collections){
    const {id,sourceIdentity,acceptance,documents}=collection;
    if(!portableKnowledgeKey.test(id||'')||collections.has(id)||typeof sourceIdentity!=='string'||!sourceIdentity.trim()||
      sources.has(sourceIdentity)||sourceIdentity.startsWith('KOC:')||acceptance!=='OWNER_ACCEPTED_INPUT'||
      !Array.isArray(documents)||!documents.length)throw Error('PORTABLE_KNOWLEDGE_ACCEPTANCE_OR_IDENTITY_INVALID');
    collections.add(id);sources.add(sourceIdentity);
    const units=new Set();
    for(const item of documents){
      const path=sourcePath(item.path),{key,surface,format}=item;
      if(!portableKnowledgeKey.test(key||'')||units.has(key)||paths.has(path.toLowerCase())||
        !['library','learn'].includes(surface)||!formats.has(format)||posix.extname(path).toLowerCase()!==formats.get(format)||
        !Array.isArray(item.tags??[])||(item.tags??[]).some(tag=>typeof tag!=='string'))throw Error('PORTABLE_KNOWLEDGE_DOCUMENT_BINDING_INVALID');
      item.source=await acceptedBlob(root,item);
      units.add(key);paths.add(path.toLowerCase());
    }
    if(collection.domainIntents){
      const path=sourcePath(collection.domainIntents.path);
      if(paths.has(path.toLowerCase())||posix.extname(path)!=='.json')throw Error('PORTABLE_KNOWLEDGE_DOMAIN_INPUT_PATH_INVALID');
      paths.add(path.toLowerCase());
      collection.intents=JSON.parse(await acceptedBlob(root,collection.domainIntents));
      validateKnowledgeArtifacts(collection.intents);
      for(const record of collection.intents.artifacts){
        if(record.references[0].sourceIdentity!==sourceIdentity||record.previousDigests!==undefined)throw Error('PORTABLE_KNOWLEDGE_DOMAIN_SOURCE_INVALID');
      }
    }
  }
  return manifest.collections;
}

function resolvePortableLink(link,source,documentsByPath){
  if(/^https?:\/\//i.test(link.href)){
    if(storageHost.test(new URL(link.href).hostname))throw Error('PORTABLE_KNOWLEDGE_STORAGE_REFERENCE_UNBOUND:'+source.path);
    return link.href;
  }
  if(link.href.startsWith('/?surface='))return link.href;
  const [path,alias]=link.href.split('#',2);
  const destination=path?documentsByPath.get(posix.normalize(posix.join(posix.dirname(source.path),decodeURIComponent(path)))):source;
  if(!destination)throw Error('PORTABLE_KNOWLEDGE_REQUIRED_REFERENCE_MISSING:'+source.path+':'+link.href);
  const matches=alias?destination.targets.filter(target=>target.alias===decodeURIComponent(alias)):[];
  const blockIds=[...new Set(matches.map(target=>target.blockId))];
  if(alias&&blockIds.length!==1)throw Error('PORTABLE_KNOWLEDGE_REFERENCE_'+(blockIds.length?'AMBIGUOUS':'MISSING')+':'+source.path+':'+link.href);
  if(destination.id===source.id&&alias)return '#block-'+encodeURIComponent(blockIds[0]);
  return '/?surface='+destination.surface+'&sourceDocumentId='+encodeURIComponent(destination.id)+
    (alias?'#block-'+encodeURIComponent(blockIds[0]):'');
}

function sourceFragment(item){
  const value=JSON.parse(item.source);
  if(value?.schema!==fragmentSchema||!Array.isArray(value.blocks)||!value.blocks.length||
    !Array.isArray(value.anchors??[])||typeof value.title!=='string'||!value.title.trim())throw Error('KNOWLEDGE_STRUCTURED_FRAGMENT_INVALID');
  return value;
}

async function mergeDomainIntents(entries,outputPath,current,overlay,manifest){
  const authored=entries.flatMap(entry=>entry.intents?.artifacts??[]);
  if(!authored.length)return;
  const file='domains.json',prior=current?.manifest.domainArtifacts?.[0];
  const original=prior?await readFile(join(outputPath,prior.file)):null;
  if(original&&sha256(original)!==prior.sha256)throw Error('KNOWLEDGE_DOMAIN_BASIS_DIGEST_MISMATCH');
  const key=record=>JSON.stringify([record.kind,record.domain,record.id??record.stateId]);
  const records=new Map((original?JSON.parse(original).artifacts:[]).map(record=>[key(record),record]));
  const authoredKeys=new Set();
  const contentDigest=record=>record.kind==='learn-practice'?nativeKnowledgeContentDigest(record.document):sha256(canonicalJson(record.payload));
  for(const record of authored){
    const id=key(record),former=records.get(id);
    if(authoredKeys.has(id)||former&&former.references[0].sourceIdentity!==record.references[0].sourceIdentity)throw Error('KNOWLEDGE_DOMAIN_PORTABLE_OWNER_CONFLICT');
    authoredKeys.add(id);
    if(former&&record.kind!=='canonical-relation'){
      const previous=contentDigest(former);
      const basis=former.previousDigests??[];
      const retained=previous!==contentDigest(record)?[previous,...basis]:basis;
      if(retained.length)record.previousDigests=[...new Set(retained)];
    }
    records.set(id,record);
  }
  const group={schema:knowledgeDomainSchema,status:'PREPARED',artifacts:[...records.values()]};
  const bytes=Buffer.from(JSON.stringify(group,null,2)+'\n'),digest=sha256(bytes);
  if(digest!==prior?.sha256)overlay.set(file,bytes);
  manifest.domainArtifacts=[{schema:knowledgeDomainSchema,file,sha256:digest,records:group.artifacts.length}];
}

export async function preparePortableKnowledge({inputPath,outputPath,inputManifest,inPlace,convert,retainIdentities,parseMarkdown}){
  const entries=await acceptedDocuments(await realpath(inputPath),inputManifest);
  const prepare=async current=>{
    const previousRows=new Map(current?.manifest.collections.map(row=>[row.collectionId,row])??[]);
    const documentsByPath=new Map();
    const collections=[];
    for(const entry of entries){
      const prior=previousRows.get(entry.id);
      const basis=prior?await loadNativeCollection(outputPath,prior):null;
      if(basis&&basis.payload.source.logicalId!==entry.sourceIdentity)throw Error('PORTABLE_KNOWLEDGE_COLLECTION_OWNER_CONFLICT:'+entry.id);
      const previousDocuments=new Map(basis?.payload.units.map(({document})=>[document.id,document])??[]);
      const documents=[];
      for(const item of entry.documents){
        const id=portableKnowledgeDocumentKey(entry.sourceIdentity,item.key),{surface}=item;
        const before=previousDocuments.get(id);
        if(before&&before.provenance.surface!==surface)throw Error('PORTABLE_KNOWLEDGE_SURFACE_CHANGE_REQUIRES_MIGRATION:'+id);
        let parsed;
        if(item.format==='structured'){
          const fragment=sourceFragment(item);
          parsed={title:fragment.title,blocks:fragment.blocks,links:[],blockCount:0,
            targets:(fragment.anchors??[]).map(({alias,blockId})=>({alias,blockId,documentId:id,surface,explicit:true}))};
        }else{
          const html=item.format==='markdown'?parseMarkdown(item.source):item.source;
          const converted=await convert(html,{id,surface},item.title||item.key);
          if(converted.sourceWarnings.length||converted.documents.length!==1)throw Error('PORTABLE_KNOWLEDGE_SOURCE_REQUIRES_REVIEW:'+item.path+':'+JSON.stringify(converted.sourceWarnings));
          parsed={...converted.documents[0],targets:converted.targets,links:converted.links};
          if(before)retainIdentities(parsed,before,parsed.targets,(prior.identityAnchors??[]).filter(anchor=>anchor.documentId===id),prior.identityHighWater?.[id]??0);
        }
        const document={...parsed,id,surface,path:item.path,key:item.key,format:item.format,tags:item.tags??[],before};
        documents.push(document);documentsByPath.set(item.path,document);
        previousDocuments.delete(id);
      }
      if(previousDocuments.size)throw Error('PORTABLE_KNOWLEDGE_REMOVAL_REQUIRES_MIGRATION:'+entry.id);
      collections.push({entry,prior,documents});
    }
    const overlay=new Map(),updated=new Map();
    for(const {entry,prior,documents} of collections){
      const members=entry.documents.map(({path,key,format,sha256,bytes})=>({path,key,format,sha256,bytes}));
      const source={contract:portableKnowledgeSource,collectionId:entry.id,logicalId:entry.sourceIdentity,
        acceptance:entry.acceptance,sha256:sha256(JSON.stringify(members)),bytes:members.reduce((sum,member)=>sum+member.bytes,0),members};
      const previousContentDigests={...prior?.previousContentDigests};
      const units=documents.map((item,order)=>{
        const hrefs=new Map(item.links.map(link=>[link.id,resolvePortableLink(link,item,documentsByPath)]));
        for(const block of walk(item.blocks)){
          for(const field of ['html','titleHtml']){
            if(typeof block[field]==='string')block[field]=block[field].replace(/ href="#cep-import-link-(\d+)"/g,
              (_,id)=>' href="'+encodeHTML(hrefs.get(Number(id)))+'"');
          }
        }
        const provenance={classification:'PREPARED_NATIVE_KNOWLEDGE',canonicalSourceAdmitted:false,
          surface:item.surface,collectionId:entry.id,sourceIdentity:entry.sourceIdentity};
        const document={id:item.id,title:item.title,titleDirection:'auto',tags:item.tags,blocks:item.blocks,provenance,
          knowledge:{schema:nativeKnowledgeSchema,order,unit:item.key,source,citations:[]}};
        document.revision='kb-'+sha256(JSON.stringify(document)).slice(0,32);
        if(item.before&&nativeKnowledgeContentDigest(item.before)!==nativeKnowledgeContentDigest(document)){
          previousContentDigests[item.id]=[...new Set([nativeKnowledgeContentDigest(item.before),...previousContentDigests[item.id]??[]])];
        }
        return {surface:item.surface,document};
      });
      const file=entry.id+'.json',bytes=Buffer.from(JSON.stringify({schema:nativeKnowledgeSchema,collectionId:entry.id,units,source})+'\n');
      const digest=sha256(bytes);
      if(prior?.sha256===digest)continue;
      overlay.set(file,bytes);
      updated.set(entry.id,{collectionId:entry.id,file,sha256:digest,sourceSha256:source.sha256,units:units.length,
        blocks:units.reduce((sum,{document})=>sum+[...walk(document.blocks)].length,0),formulas:0,
        identityAnchors:documents.flatMap(document=>document.targets),previousContentDigests,
        identityHighWater:Object.fromEntries(documents.map(document=>[document.id,document.blockCount]))});
    }
    const manifest={schema:nativeKnowledgeSchema,findings:[],mathErrors:[],preparationStatus:'PREPARED',staged:false,committed:false,
      ...current?.manifest,
      collections:[...new Map([...previousRows,...updated]).values()]};
    await mergeDomainIntents(entries,outputPath,current,overlay,manifest);
    const checked=await validatePackage(outputPath,manifest,overlay);
    if(checked.missing.length||checked.linkStats.pending)throw Error('PORTABLE_KNOWLEDGE_GRAPH_REQUIRES_REVIEW:'+JSON.stringify(checked.missing));
    manifest.linkStats=checked.linkStats;
    if(current)await publishPackage(outputPath,current,manifest,overlay);
    else{
      await mkdir(outputPath,{recursive:true});
      for(const [file,bytes] of overlay)await writeFile(join(outputPath,file),bytes,{flag:'wx'});
      await writeFile(join(outputPath,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
    }
    console.log(JSON.stringify({status:'PREPARED',changed:[...updated.keys()],reused:manifest.collections.length-updated.size,links:manifest.linkStats}));
  };
  if(inPlace)await withPackageUpdate(outputPath,prepare);
  else await prepare(null);
}
