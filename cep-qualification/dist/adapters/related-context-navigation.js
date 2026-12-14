import {createLocalPersistenceClient} from './persistence/local-persistence-client.js';
import {DomainWorkingStateClient} from './persistence/domain-state-client.js';
import {readPersistedLearnSource} from './learn-working-source.js';

export function relatedContextIdentity(record,kind='source'){
  const ref=record?.canonicalRef||record?.identity||record?.targetRef||record;
  const objectId=ref?.objectId||ref?.documentId||record?.documentId||record?.target||record?.id;
  const domain=ref?.sourceDomain||ref?.surfaceId||ref?.surface||ref?.domain||record?.sourceDomain||record?.surfaceId||record?.domain||({source:'library',lab:'labs',evidence:'evidence',project:'enterprise'}[kind]);
  const stateId=ref?.stateId??record?.stateId;
  const blockId=ref?.blockId??record?.blockId;
  if(stateId!==undefined&&(typeof stateId!=='string'||!stateId.trim()||stateId.length>512||/[\u0000-\u001f]/.test(stateId)))return null;
  if(blockId!==undefined&&(!['library','learn'].includes(domain)||typeof blockId!=='string'||!blockId.trim()||blockId.length>512||/[\u0000-\u001f]/.test(blockId)))return null;
  return typeof objectId==='string'&&objectId.trim()&&objectId.length<=512&&!/[\u0000-\u001f]/.test(objectId)&&['library','learn','labs','scenarios','enterprise','evidence'].includes(domain)?{
    domain,objectId,...(stateId!==undefined?{stateId}:{}),...(blockId!==undefined?{blockId}:{})
  }:null;
}

const htmlEsc=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
export function structuredKnowledgeReferenceButton(ref,label,cssClass='btn'){
  const identity=relatedContextIdentity(ref);
  if(!identity?.blockId)return '';
  return '<button type="button" class="'+htmlEsc(cssClass)+'" data-context-reference="'+htmlEsc(JSON.stringify(identity))+'"><bdi>'+htmlEsc(label)+'</bdi></button>';
}

/** A label or guessed URL never establishes that an object exists. */
export async function resolveRelatedContext(record,kind='source',client=createLocalPersistenceClient()){
  const identity=relatedContextIdentity(record,kind);if(!identity)return {ok:false,code:'RELATED_TARGET_IDENTITY_UNAVAILABLE'};
  const {domain,objectId,blockId}=identity;const stateId=identity.stateId||'current';let available=false,targetId=objectId;
  if(blockId){
    const target=await client.request('GET','/v1/persistence/reference-target?'+new URLSearchParams({documentId:objectId,surface:domain,blockId}));
    available=target?.ok===true&&target.documentId===objectId&&target.surface===domain&&target.blockId===blockId;
  }else if(domain==='learn')available=!!await readPersistedLearnSource(client,objectId);
  else if(domain==='library'){const read=await client.readDocument(objectId);available=read?.ok===true&&read.document?.id===objectId;}
  else if(domain==='evidence'){const catalog=await client.request('GET','/v1/evidence-owner/catalog'),row=catalog?.ok===true&&(catalog.evidence||[]).find(row=>row.ref===objectId||row.evidenceId===objectId);available=!!row;targetId=row?.revision?.evidenceId||row?.evidenceId||objectId;}
  else{
    const read=await new DomainWorkingStateClient(domain,client).readWorking(stateId),payload=read?.payload;
    if(domain==='labs')available=[payload?.definition,...(payload?.catalog||[]).map(row=>row.definition)].some(def=>def&&(def.id===objectId||(def.tasks||[]).some(row=>row.id===objectId)));
    else if(domain==='scenarios')available=payload?.definition?.id===objectId||(payload?.definition?.phases||[]).some(phase=>phase.id===objectId||'phase:'+phase.id===objectId||(phase.elements||[]).some(row=>row.id===objectId));
    else available=!!payload&&(payload.enterpriseId===objectId||(payload.relationState?.nodes||[]).some(row=>row.id===objectId));
  }
  if(!available)return {ok:false,code:'RELATED_TARGET_UNAVAILABLE',identity};
  const url=new URL(location.href);url.search='';url.searchParams.set('surface',domain);url.searchParams.set(domain==='library'||domain==='learn'?'sourceDocumentId':'contextObjectId',targetId);
  url.hash=blockId?'block-'+encodeURIComponent(blockId):'';
  const stateKey={labs:'labStateId',scenarios:'scenarioStateId',enterprise:'enterpriseStateId'}[domain];if(stateKey&&identity.stateId!==undefined)url.searchParams.set(stateKey,stateId);
  return {ok:true,identity,url:url.href};
}
