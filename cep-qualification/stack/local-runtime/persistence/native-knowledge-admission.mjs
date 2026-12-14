import {validateStructuredBlocks} from '../../../dist/foundation/structured/schema-validation.js';
import {hasActiveStructuredHTML,structuredAnchorHrefs,structuredLocalAnchorId,structuredQualifiedReference} from '../../../dist/foundation/structured/sanitization-policy.js';
import {canonicalJson,sha256} from './structured-write-provider-preparation.mjs';

export const nativeKnowledgeSchema='cep.knowledge.native.v2';
export const portableKnowledgeSource='cep.knowledge.source.v1';
export const knowledgeCollectionKey=/^(?:[CM]\d{2}|[a-z][a-z0-9-]{0,62})$/;
export const portableKnowledgeDocumentKey=(sourceIdentity,key)=>'kb-'+sha256(sourceIdentity).slice(0,24)+'-'+key;
export const portableKnowledgeKey=/^[a-z][a-z0-9-]{0,62}$/;
const shaPattern=/^[0-9a-f]{64}$/;
const storagePattern=/(?:https?:)?\/\/(?:drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|drive\.googleusercontent\.com)(?:[/?#]|\b)/i;
const bad=(code,details={})=>Object.assign(Error(code),{code,...details});
export const nativeKnowledgeContentDigest=document=>sha256(canonicalJson({...document,revision:''}));

export function nativeKnowledgeDocumentReferences(document){
  const links=[],pending=[document.blocks];let external=0;
  while(pending.length){
    for(const block of pending.pop()){
      if(block.children)pending.push(block.children);
      for(const href of [...structuredAnchorHrefs(block.html),...structuredAnchorHrefs(block.titleHtml)]){
        const local=structuredLocalAnchorId(href);
        const target=local?{documentId:document.id,blockId:local}:structuredQualifiedReference(href);
        if(target)links.push({sourceDocumentId:document.id,sourceBlockId:block.id,...target});
        else if(/^https?:\/\//i.test(href))external++;
      }
    }
  }
  return {links,external};
}

export function validateNativeKnowledge(payload){
  const id=payload?.collectionId,source=payload?.source;
  const portable=source?.contract===portableKnowledgeSource;
  const logicalId=source?.logicalId;
  if(payload?.schema!==nativeKnowledgeSchema||!knowledgeCollectionKey.test(id||'')||source?.collectionId!==id||
    typeof logicalId!=='string'||!logicalId||logicalId.length>512||/[\x00-\x1f]/.test(logicalId)||
    !(portable?portableKnowledgeKey.test(id)&&!logicalId.startsWith('KOC:')&&source.acceptance==='OWNER_ACCEPTED_INPUT':/^[CM]\d{2}$/.test(id)&&logicalId.startsWith('KOC:'))||
    !shaPattern.test(source.sha256||'')||
    !Number.isSafeInteger(source.bytes)||source.bytes<1||!Array.isArray(payload.units)||!payload.units.length){
    throw bad('KNOWLEDGE_COLLECTION_INVALID');
  }
  const prefix='koc-'+id.toLowerCase()+'-';
  const classification=portable?'PREPARED_NATIVE_KNOWLEDGE':'PREPARED_KOC_LEARNING';
  const units=new Set(),targets=new Map();
  for(const [order,{document,surface}={}] of payload.units.entries()){
    const unit=document?.knowledge?.unit;
    const validIdentity=portable
      ? portableKnowledgeKey.test(unit||'')&&document?.id===portableKnowledgeDocumentKey(logicalId,unit)&&
        /^kb-[a-f0-9]{32}$/.test(document.revision)&&['library','learn'].includes(surface)
      : document?.id?.startsWith(prefix)&&/^koc-[cm]\d{2}-[a-z0-9.-]+$/.test(document.id)&&
        /^koc-[a-f0-9]{32}$/.test(document.revision)&&(order===0?surface==='library'&&document.id===prefix+'index':surface==='learn');
    if(!validIdentity||units.has(document.id)||typeof document.title!=='string'||!document.title.trim()||
      document.provenance?.surface!==surface||document.provenance?.classification!==classification||
      document.provenance?.sourceIdentity!==logicalId||document.provenance?.collectionId!==id||document.provenance?.canonicalSourceAdmitted!==false||
      document.knowledge?.schema!==nativeKnowledgeSchema||document.knowledge.order!==order||
      canonicalJson(document.knowledge.source)!==canonicalJson(source)){
      throw bad('KNOWLEDGE_DOCUMENT_IDENTITY_INVALID',{documentId:document?.id,order});
    }
    units.add(document.id);
    if(!document.blocks?.length)throw bad('KNOWLEDGE_DOCUMENT_EMPTY',{documentId:document.id});
    const blocks=validateStructuredBlocks(document.blocks);
    if(!blocks.ok)throw bad('KNOWLEDGE_STRUCTURED_BLOCKS_INVALID',{documentId:document.id,issues:blocks.issues});
    const pending=[document.blocks],blockIds=new Set();targets.set(document.id,blockIds);
    while(pending.length){
      for(const block of pending.pop()){
        blockIds.add(block.id);
        if(block.children)pending.push(block.children);
        for(const html of [block.html,block.titleHtml]){
          if(typeof html==='string'&&hasActiveStructuredHTML(html))throw bad('KNOWLEDGE_ACTIVE_CONTENT',{documentId:document.id,blockId:block.id});
          if(typeof html==='string'&&structuredAnchorHrefs(html).some(href=>storagePattern.test(href)))throw bad('KNOWLEDGE_STORAGE_LINK_PRESENT',{documentId:document.id,blockId:block.id});
        }
      }
    }
  }
  const payloadJSON=canonicalJson(payload);
  return {ok:true,collectionId:id,unitCount:units.size,packageDigest:sha256(payloadJSON),targets};
}

function prepareRequest(provider,{payload,packageDigest,previousContentDigests={}}){
  const validation=validateNativeKnowledge(payload);
  const {targets,...receipt}=validation;
  if(packageDigest!==validation.packageDigest)throw bad('KNOWLEDGE_PACKAGE_DIGEST_MISMATCH');
  const plan=()=>{
    const entries=[];
    for(const {document,surface} of payload.units){
      const current=provider.readCommitted(document.id);
      const currentContent=current&&nativeKnowledgeContentDigest(current.document);
      let action='CREATE';
      if(current){
        const currentSource=current.document?.knowledge?.source;
        const sameOwner=current.document?.provenance?.classification===document.provenance.classification&&
          currentSource?.logicalId===payload.source.logicalId&&currentSource.collectionId===payload.collectionId&&
          current.document.provenance.surface===surface;
        const expected=Object.hasOwn(previousContentDigests,document.id)?previousContentDigests[document.id]:null;
        if(sameOwner&&currentContent===nativeKnowledgeContentDigest(document))action='REPLAY';
        else if(sameOwner&&(Array.isArray(expected)?expected:[expected]).some(value=>shaPattern.test(value||'')&&value===currentContent)&&!provider.readDraftMetadata(document.id,{dirtyOnly:true}))action='UPDATE';
        else action='CONFLICT';
      }
      entries.push({document,surface,action,expectedRevision:current?.revisionId??null,currentDigest:current?.digest??null});
    }
    return entries;
  };
  const importId='knowledge:'+payload.collectionId+':'+packageDigest;
  const stage=()=>provider.stageImport({importId,sourceIdentity:payload.source.logicalId,sourceSha256:packageDigest,
    targetKind:nativeKnowledgeSchema,payload,valid:true});
  const apply=expectedPlan=>provider.connection.transaction(()=>{
    const entries=plan(),conflicts=entries.filter(entry=>entry.action==='CONFLICT');
    if(conflicts.length)throw bad('KNOWLEDGE_UPDATE_CONFLICT',{documents:conflicts.map(entry=>entry.document.id)});
    if(expectedPlan&&entries.some((entry,index)=>{
      const prior=expectedPlan[index];
      return prior.action!==entry.action||prior.expectedRevision!==entry.expectedRevision||prior.currentDigest!==entry.currentDigest;
    }))throw bad('KNOWLEDGE_PLAN_REVISION_CONFLICT');
    const staged=stage();
    if(!staged.ok)throw bad(staged.code||'KNOWLEDGE_STAGE_FAILED');
    const documents=[];
    for(const {document,surface,action,expectedRevision} of entries){
      let saved;
      if(action==='CREATE')saved=provider.bootstrap(document,{domainKind:surface,surface,sourceKind:surface,provenance:document.provenance});
      if(action==='UPDATE')saved=provider.saveStructuredDocument(document,{
        requestId:importId+':'+document.id,expectedRevision,workingRevision:0,reason:'native-knowledge-update'
      });
      if(saved?.ok===false)throw bad(saved.code||'KNOWLEDGE_COMMIT_FAILED',{documentId:document.id});
      const readback=provider.readCommitted(document.id);
      if(!readback||nativeKnowledgeContentDigest(readback.document)!==nativeKnowledgeContentDigest(document)){
        throw bad('KNOWLEDGE_READBACK_MISMATCH',{documentId:document.id});
      }
      documents.push({documentId:document.id,revisionId:readback.revisionId,digest:readback.digest,action});
    }
    return {...receipt,importId,stagedOnly:false,canonicalPublication:true,documents};
  });
  return {payload,targets,receipt,stage,apply,plan};
}

function preflight(provider,prepared){
  const requested=new Map(),links=[],pending=[];
  for(const item of prepared)for(const {document,surface} of item.payload.units){
    if(requested.has(document.id))throw bad('KNOWLEDGE_DUPLICATE_DOCUMENT',{documentId:document.id});
    requested.set(document.id,{surface,blocks:item.targets.get(document.id)});
    links.push(...nativeKnowledgeDocumentReferences(document).links);
    for(const citation of document.knowledge.citations??[]){
      if(citation.classification!=='SOURCE_PROVENANCE')pending.push({documentId:document.id,blockId:citation.blockId,classification:citation.classification});
    }
  }
  const committed=new Map(),missing=[];
  for(const link of links){
    const known=requested.get(link.documentId);
    if(known){
      if(link.surface&&known.surface!==link.surface||link.blockId&&!known.blocks.has(link.blockId))missing.push(link);
      continue;
    }
    const key=JSON.stringify([link.documentId,link.surface,link.blockId]);
    if(!committed.has(key)){
      if(link.blockId){
        const found=provider.resolveStructuredReferenceTarget({documentId:link.documentId,surface:link.surface,blockId:link.blockId});
        committed.set(key,found?.ok===true&&found.documentId===link.documentId&&found.surface===link.surface&&found.blockId===link.blockId);
      }else{
        const kind=provider.documentProvenance(link.documentId)?.source_kind;
        committed.set(key,kind===link.surface&&!!provider.readCommitted(link.documentId,{metadataOnly:true}));
      }
    }
    if(!committed.get(key))missing.push(link);
  }
  return {missing,pending,verifiedReferences:links.length-missing.length};
}

const planReceipt=({receipt},entries)=>({...receipt,stagedOnly:false,canonicalPublication:false,
  documents:entries.map(({document,action,expectedRevision,currentDigest})=>({documentId:document.id,action,expectedRevision,currentDigest}))});

export function nativeKnowledgeAdmission(provider,{mode,...input}){
  if(!['plan','stage','apply'].includes(mode))throw bad('KNOWLEDGE_ADMISSION_MODE_INVALID');
  const item=prepareRequest(provider,input);
  if(mode==='stage')return {...item.receipt,...item.stage()};
  if(mode==='plan')return planReceipt(item,item.plan());
  return nativeKnowledgeBatchAdmission(provider,{mode:'apply'},[item]).outcomes[0];
}

export function nativeKnowledgeBatchAdmission(provider,{mode,requests},singlePrepared=null){
  if(!['plan','apply'].includes(mode))throw bad('KNOWLEDGE_ADMISSION_MODE_INVALID');
  if(!singlePrepared&&(!Array.isArray(requests)||!requests.length))throw bad('KNOWLEDGE_REQUEST_SET_REQUIRED');
  const prepared=singlePrepared??requests.map(input=>prepareRequest(provider,input));
  if(new Set(prepared.map(item=>item.payload.collectionId)).size!==prepared.length)throw bad('KNOWLEDGE_DUPLICATE_COLLECTION');
  const graph=preflight(provider,prepared),plans=prepared.map(item=>item.plan());
  const outcomes=prepared.map((item,index)=>planReceipt(item,plans[index]));
  const conflicts=outcomes.flatMap(item=>item.documents.filter(row=>row.action==='CONFLICT'));
  const clean=!graph.missing.length&&!graph.pending.length&&!conflicts.length;
  if(mode==='plan')return {ok:true,status:clean?'PASS':'FAIL',...graph,conflicts,outcomes,canonicalPublication:false};
  if(!clean)throw bad(conflicts.length?'KNOWLEDGE_UPDATE_CONFLICT':'KNOWLEDGE_REQUIRED_REFERENCES_UNRESOLVED',
    {documents:conflicts.map(row=>row.documentId),issues:[...graph.missing,...graph.pending]});
  const applied=[];
  for(const [index,item] of prepared.entries()){
    try{applied.push(item.apply(plans[index]));}
    catch(error){
      if(!applied.length)throw error;
      return {ok:false,status:'PARTIAL',code:error.code??error.message,outcomes:applied,canonicalPublication:true,
        remainingCollections:prepared.slice(index).map(entry=>entry.payload.collectionId),verifiedReferences:graph.verifiedReferences};
    }
  }
  return {ok:true,status:'PASS',outcomes:applied,canonicalPublication:true,verifiedReferences:graph.verifiedReferences};
}
