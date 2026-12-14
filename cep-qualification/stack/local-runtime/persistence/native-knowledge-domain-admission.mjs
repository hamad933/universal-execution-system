import {VisualizeDomainAdapter} from '../../../dist/adapters/visualize/domain.js';
import {createEnterpriseAdapter} from '../../../dist/adapters/w03-enterprise.js';
import {W03EnterpriseDomain} from '../../../dist/adapters/enterprise/domain.js';
import {W03LabDomain} from '../../../dist/adapters/labs/domain.js';
import {W03ScenarioDomain} from '../../../dist/adapters/scenarios/domain.js';
import {describePersistedLearnSource} from '../../../dist/adapters/learn-working-source.js';
import {decodeVisualWorkingCompressed} from '../../../dist/adapters/persistence/visual-working-codec.js';
import {validateStructuredBlocks} from '../../../dist/foundation/structured/schema-validation.js';
import {hasActiveStructuredHTML} from '../../../dist/foundation/structured/sanitization-policy.js';
import {canonicalJson,sha256} from './structured-write-provider-preparation.mjs';
import {nativeKnowledgeContentDigest,nativeKnowledgeDocumentReferences} from './native-knowledge-admission.mjs';

export const knowledgeDomainSchema='cep.knowledge.domains.v1';
const digest=value=>sha256(canonicalJson(value));
const validHash=value=>/^[a-f0-9]{64}$/.test(value||'');
const required=(condition,code)=>{if(!condition)throw Error(code);};
const endpoint=ref=>JSON.stringify([ref.surface,ref.documentId,ref.blockId]);
const referencePin=ref=>JSON.stringify([endpoint(ref),ref.sourceIdentity,ref.preparedRevision,ref.sourceContentDigest]);

function embeddedReferences(domain,payload){
  switch(domain){
    case 'visualize': return [...payload.nodes,...(payload.savedMaps??[]).flatMap(map=>map.snapshot.frame.nodes)]
      .map(node=>node.presentationState?.knowledgeRef).filter(Boolean);
    case 'enterprise': return payload.relationState.nodes.map(node=>node.knowledgeRef).filter(Boolean);
    case 'labs': return payload.definition.knowledgeLinks??[];
    case 'scenarios': return (payload.definition.references??[]).filter(ref=>ref?.documentId&&ref?.blockId);
    default: return [];
  }
}

export function validateKnowledgeArtifacts(group,known=null){
  required(group?.schema===knowledgeDomainSchema&&group.status==='PREPARED'&&
    Array.isArray(group.artifacts)&&group.artifacts.length,'KNOWLEDGE_ARTIFACT_GROUP_INVALID');
  const identities=new Set();
  for(const record of group.artifacts){
    const relation=record.kind==='canonical-relation';
    const practice=record.kind==='learn-practice';
    const id=relation||practice?record.id:record.stateId;
    const identity=JSON.stringify([record.kind,record.domain,id]);
    const portable=/^kb-[a-f0-9]{24}-[a-z][a-z0-9-]{0,62}$/.test(id||'');
    required((portable||/^koc-[a-z0-9-]+$/.test(id||''))&&!identities.has(identity),'KNOWLEDGE_ARTIFACT_IDENTITY_INVALID');
    identities.add(identity);
    required(Array.isArray(record.references)&&record.references.length>0,'KNOWLEDGE_ARTIFACT_PROVENANCE_REQUIRED');
    if(portable){
      const source=record.references[0]?.sourceIdentity;
      required(typeof source==='string'&&id.startsWith('kb-'+sha256(source).slice(0,24)+'-'),'KNOWLEDGE_ARTIFACT_SOURCE_NAMESPACE_INVALID');
    }
    for(const ref of record.references){
      const logical=ref.sourceIdentity;
      const sourceValid=typeof logical==='string'&&(
        logical.startsWith('KOC:')&&/^koc-[cm]\d{2}-/.test(ref.documentId||'')&&/^koc-[a-f0-9]{32}$/.test(ref.preparedRevision||'')||
        portable&&logical.length>0&&ref.documentId?.startsWith('kb-'+sha256(logical).slice(0,24)+'-')&&/^kb-[a-f0-9]{32}$/.test(ref.preparedRevision||''));
      required(sourceValid&&['library','learn'].includes(ref.surface)&&typeof ref.blockId==='string'&&ref.blockId.length>0&&validHash(ref.sourceContentDigest),'KNOWLEDGE_ARTIFACT_REFERENCE_INVALID');
      if(known){
        const target=known.get(ref.documentId);
        required(target?.surface===ref.surface&&target.blocks.has(ref.blockId)&&target.revision===ref.preparedRevision&&
          target.sourceIdentity===ref.sourceIdentity&&target.contentDigest===ref.sourceContentDigest,
          'KNOWLEDGE_ARTIFACT_REFERENCE_MISMATCH:'+ref.documentId+':'+ref.blockId);
      }
    }
    if(relation){
      required(record.owner==='RelationInteractionOwner'&&record.type==='RELATES_TO'&&record.references.length===2&&
        record.references[0].documentId!==record.references[1].documentId&&typeof record.justification==='string'&&record.justification.trim(),
        'KNOWLEDGE_ARTIFACT_RELATION_INVALID');
      continue;
    }
    if(practice){
      const document=record.document;
      required(record.owner==='LearnAdapter'&&document?.id===id&&document?.learningActivity?.editable===true&&
        document.provenance?.preparedArtifactId===id&&!!describePersistedLearnSource({ok:true,document,revisionId:document.revision},id)&&
        Array.isArray(document.blocks)&&document.blocks.length>1&&validateStructuredBlocks(document.blocks).ok,
        'KNOWLEDGE_LEARN_PRACTICE_INVALID');
      const pending=[...document.blocks];
      while(pending.length){
        const block=pending.pop();
        required(!hasActiveStructuredHTML(block.html||'')&&!hasActiveStructuredHTML(block.titleHtml||''),'KNOWLEDGE_LEARN_PRACTICE_ACTIVE_CONTENT');
        if(block.children)pending.push(...block.children);
      }
      const references=nativeKnowledgeDocumentReferences(document);
      const exact=new Set(record.references.map(endpoint));
      for(const link of references.links)required(exact.delete(endpoint(link)),'KNOWLEDGE_LEARN_PRACTICE_REFERENCE_INVALID');
      required(!exact.size&&!references.external,'KNOWLEDGE_LEARN_PRACTICE_REFERENCE_MISMATCH');
      if(record.previousDigests!==undefined)required(Array.isArray(record.previousDigests)&&record.previousDigests.every(validHash),'KNOWLEDGE_LEARN_PRACTICE_BASIS_INVALID');
      continue;
    }
    const payload=record.payload;
    required(record.kind==='domain-working'&&payload?.domain===record.domain&&payload.externalAuthority===false&&
      (record.previousDigests===undefined||Array.isArray(record.previousDigests)&&record.previousDigests.every(validHash)),'KNOWLEDGE_ARTIFACT_WORKING_PAYLOAD_INVALID');
    let owner;
    switch(record.domain){
      case 'visualize':
        owner=new VisualizeDomainAdapter({workingStateId:id});owner.verifyMapState(payload);break;
      case 'enterprise':
        owner=new W03EnterpriseDomain({relationAdapter:createEnterpriseAdapter({fixture:false,workingState:payload})});
        required(payload.enterpriseId===id&&['DRAFT','DIRTY','VALIDATED'].includes(payload.authoring),'KNOWLEDGE_ENTERPRISE_DRAFT_REQUIRED');
        owner.restoreWorkingState(payload);
        for(const edge of owner.relations.records)owner.relations.validate(edge);
        required(owner.validate().ok,'KNOWLEDGE_ENTERPRISE_ARTIFACT_INVALID');
        break;
      case 'labs':
        owner=new W03LabDomain();
        required(payload.definition?.id===id&&payload.lifecycle==='DRAFT'&&!payload.sessions?.length,'KNOWLEDGE_LAB_DRAFT_REQUIRED');
        owner.restoreWorkingState(payload);required(owner.validate().ok,'KNOWLEDGE_LAB_ARTIFACT_INVALID');break;
      case 'scenarios':
        owner=new W03ScenarioDomain();
        required(payload.definition?.id===id&&payload.lifecycle==='DRAFT','KNOWLEDGE_SCENARIO_DRAFT_REQUIRED');
        owner.restoreWorkingState(payload);required(owner.validate().ok,'KNOWLEDGE_SCENARIO_ARTIFACT_INVALID');break;
      default: throw Error('KNOWLEDGE_ARTIFACT_DOMAIN_UNSUPPORTED');
    }
    required(owner.owner===record.owner,'KNOWLEDGE_ARTIFACT_OWNER_MISMATCH:'+record.domain);
    const declared=new Set(record.references.map(referencePin)),embedded=new Set(embeddedReferences(record.domain,payload).map(referencePin));
    required(embedded.size>0&&[...embedded].every(ref=>declared.has(ref)),'KNOWLEDGE_ARTIFACT_EMBEDDED_REFERENCE_MISMATCH:'+id);
  }
  return {artifacts:group.artifacts.length};
}

export async function knowledgeDomainAdmission(provider,working,relations,{mode,group,plannedDocumentIds=[]}){
  validateKnowledgeArtifacts(group);
  required(['plan','apply'].includes(mode)&&Array.isArray(plannedDocumentIds),'KNOWLEDGE_ARTIFACT_ADMISSION_MODE_INVALID');
  const planned=new Set(mode==='plan'?plannedDocumentIds:[]),documents=new Map();
  const getDocument=ref=>{
    const key=ref.documentId;
    if(!documents.has(key))documents.set(key,provider.readCommitted(key));
    const current=documents.get(key);
    if(!current||current.document?.provenance?.surface!==ref.surface||
      current.document?.knowledge?.source?.logicalId!==ref.sourceIdentity||
      nativeKnowledgeContentDigest(current.document)!==ref.sourceContentDigest)return null;
    const found=provider.resolveStructuredReferenceTarget(ref);
    return found?.ok===true&&found.documentId===key&&found.blockId===ref.blockId?current:null;
  };
  const workingDigest=async(domain,payload)=>digest(domain==='visualize'?await decodeVisualWorkingCompressed(payload):payload);
  const rows=await Promise.all(group.artifacts.map(async record=>{
    const pinned=record.references.map(ref=>({ref,current:getDocument(ref)}));
    const dependencies=pinned.filter(row=>!row.current).map(({ref})=>({documentId:ref.documentId,blockId:ref.blockId,planned:planned.has(ref.documentId)}));
    if(record.kind==='canonical-relation'){
      const current=relations.read(record.id);
      const endpoint=({ref,current})=>({sourceDomain:'structured',objectId:ref.documentId,revision:current.revisionId,sourceIdentity:'StructuredTransactionHistoryRecoveryOwner'});
      const [sourceRef,targetRef]=dependencies.length?[null,null]:pinned.map(endpoint);
      const match=current&&!current.deleted&&current.type===record.type&&current.sourceRef.objectId===record.references[0].documentId&&
        current.targetRef.objectId===record.references[1].documentId;
      const exact=match&&sourceRef&&canonicalJson(current.sourceRef)===canonicalJson(sourceRef)&&canonicalJson(current.targetRef)===canonicalJson(targetRef);
      const action=!current?'CREATE':exact?'REPLAY':'CONFLICT';
      return {record,id:record.id,action,expectedRevision:current?.revision??0,dependencies,sourceRef,targetRef};
    }
    if(record.kind==='learn-practice'){
      const current=provider.readCommitted(record.id),contentDigest=nativeKnowledgeContentDigest(record.document);
      const actual=current&&nativeKnowledgeContentDigest(current.document);
      const sameOwner=current?.document?.provenance?.preparedArtifactId===record.id;
      const dirty=provider.readDraftMetadata(record.id,{dirtyOnly:true});
      const action=sameOwner&&actual===contentDigest?'REPLAY':dirty?'CONFLICT':!current?'CREATE':
        sameOwner&&record.previousDigests?.includes(actual)?'UPDATE':'CONFLICT';
      return {record,id:record.id,contentDigest,action,expectedRevision:current?.revisionId??null,dependencies};
    }
    const identity={domain:record.domain,stateId:record.stateId,slotKind:'COMMITTED'};
    const current=working.read(identity),contentDigest=digest(record.payload);
    const draft=working.read({...identity,slotKind:'DRAFT'});
    const currentDigest=current.state==='READY'?await workingDigest(record.domain,current.payload):null;
    const dirty=draft.state==='READY'&&await workingDigest(record.domain,draft.payload?.payload??draft.payload)!==currentDigest;
    const action=currentDigest===contentDigest?'REPLAY':dirty?'CONFLICT':current.state==='EMPTY'?'CREATE':
      record.previousDigests?.includes(currentDigest)?'UPDATE':'CONFLICT';
    return {record,id:record.stateId,identity,contentDigest,action,expectedRevision:current.revision,expectedDraftRevision:draft.revision,dependencies};
  }));
  const ready=rows.every(row=>row.action!=='CONFLICT'&&row.dependencies.every(dep=>dep.planned));
  const summarize=({record,id,action,expectedRevision,dependencies})=>({id,owner:record.owner,domain:record.domain,action,expectedRevision,dependencies});
  if(mode==='plan')return {ok:true,status:ready?'PASS':'FAIL',outcomes:rows.map(summarize),canonicalPublication:false};
  required(ready,'KNOWLEDGE_ARTIFACT_ADMISSION_CONFLICT_OR_DEPENDENCY');
  const outcomes=[];
  for(const row of rows){
    const {record,id,action,identity,contentDigest,expectedRevision,sourceRef,targetRef}=row;
    try{
      let committed;
      if(action!=='REPLAY'&&record.kind==='domain-working'){
        const draft=working.read({...identity,slotKind:'DRAFT',metadataOnly:true});
        required(draft.revision===row.expectedDraftRevision,'KNOWLEDGE_ARTIFACT_DRAFT_REVISION_CONFLICT');
        const operationId='knowledge-domain:'+digest([record.domain,id,contentDigest,expectedRevision]);
        const intent=working.intent({...identity,expectedRevision,operationId,payload:record.payload});
        committed=working.save({...identity,expectedRevision,operationId,intentDigest:intent.intentDigest,commitAdmittedPayload:true});
        required(committed.ok&&committed.persisted,'KNOWLEDGE_ARTIFACT_PROVIDER_SAVE_FAILED');
        const confirmed=working.confirm({...identity,expectedRevision,operationId,intentDigest:intent.intentDigest,
          revision:committed.revision,digest:committed.digest});
        required(confirmed?.confirmed===true,'KNOWLEDGE_ARTIFACT_PROVIDER_CONFIRM_FAILED');
      }
      if(action!=='REPLAY'&&record.kind==='canonical-relation'){
        const operationId='knowledge-relation:'+digest([id,record.type,sourceRef,targetRef]);
        committed=relations.commit({relationId:id,operationId,expectedRevision,type:record.type,sourceRef,targetRef});
        required(committed.ok&&committed.committed,committed.code||'KNOWLEDGE_RELATION_PROVIDER_SAVE_FAILED');
      }
      if(action!=='REPLAY'&&record.kind==='learn-practice'){
        provider.connection.transaction(()=>{
          required((provider.readCommitted(id)?.revisionId??null)===expectedRevision&&!provider.readDraftMetadata(id,{dirtyOnly:true}),'KNOWLEDGE_LEARN_PRACTICE_REVISION_CONFLICT');
          if(action==='CREATE')committed=provider.bootstrap(record.document,{domainKind:'learn',surface:'learn',sourceKind:'learn',provenance:record.document.provenance});
          else committed=provider.saveStructuredDocument(record.document,{requestId:'knowledge-learn:'+digest([id,contentDigest,expectedRevision]),expectedRevision,workingRevision:0,reason:'native-knowledge-practice'});
          required(committed?.ok!==false,'KNOWLEDGE_LEARN_PRACTICE_SAVE_FAILED');
          required(nativeKnowledgeContentDigest(provider.readCommitted(id).document)===contentDigest,'KNOWLEDGE_LEARN_PRACTICE_READBACK_MISMATCH');
        });
      }
      const readback=record.kind==='domain-working'?working.read(identity):record.kind==='learn-practice'?provider.readCommitted(id):relations.read(id);
      const matches=record.kind==='domain-working'?await workingDigest(record.domain,readback.payload)===contentDigest:
        record.kind==='learn-practice'?nativeKnowledgeContentDigest(readback.document)===contentDigest:
        readback.type===record.type&&canonicalJson(readback.sourceRef)===canonicalJson(sourceRef)&&canonicalJson(readback.targetRef)===canonicalJson(targetRef);
      required(matches,'KNOWLEDGE_ARTIFACT_PROVIDER_READBACK_MISMATCH');
      outcomes.push({...summarize(row),revision:readback.revisionId??readback.revision,digest:readback.digest??null,readback:true});
    }catch(error){
      return {ok:false,status:'PARTIAL',code:error.code??error.message,outcomes,remaining:rows.slice(outcomes.length).map(row=>row.id)};
    }
  }
  return {ok:true,status:'PASS',outcomes,canonicalPublication:false};
}
