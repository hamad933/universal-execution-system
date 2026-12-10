import {productText as T} from '../foundation/global/preferences/language-policy.js';
import {verifyStoredDocumentDigest} from '../foundation/structured/json-text.js';
const documentToken=value=>JSON.stringify((function sorted(input){return Array.isArray(input)?input.map(sorted):input&&typeof input==='object'?Object.fromEntries(Object.keys(input).sort().filter(key=>input[key]!==undefined).map(key=>[key,sorted(input[key])])):input;})(value));
const documentDigest=async document=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(documentToken(document))))].map(n=>n.toString(16).padStart(2,'0')).join('');
export const libraryCatalogMember=row=>{const source=String(row?.source_kind||'').trim(),prov=row?.provenance||{};return source!=='cep-note'&&source!=='notes'&&(source==='library'||prov.surface==='library'||prov.domainKind==='library')&&(!prov.surface||prov.surface==='library');};

/** Library authoring uses the existing Structured provider, with one identity per intent. */
export async function createLocalLibraryDocument(client,{title,intentId}                                 ={}){
 const name=String(title||'').trim(),intent=String(intentId||'').toLowerCase();
 if(!name)return {ok:false,persisted:false,code:'LIBRARY_TITLE_REQUIRED'};
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(intent))return {ok:false,persisted:false,code:'LIBRARY_CREATE_INTENT_REQUIRED'};
 if(typeof client?.bootstrap!=='function'||typeof client?.readDocument!=='function')return {ok:false,persisted:false,code:'LIBRARY_CREATE_PROVIDER_UNAVAILABLE'};
 const id=`library-local-${intent}`,document={id,revision:'local-r1',title:name,tags:[],blocks:[{id:id+'-p1',type:'paragraph',html:'',dir:'auto'}],sources:[],provenance:{classification:'LOCAL_WORKING_DOCUMENT',truth:'LOCAL_AUTHORING_ONLY',canonicalSourceAdmitted:false,createIntentId:intent}};
 const verifyDigest=async(read    )=>{try{const raw={...read.document};if(read.storedRevisionPresent)raw.revision=read.storedDocumentRevision;else if(read.storedRevisionPresent===false)delete raw.revision;return typeof read.digest==='string'&&/^[a-f0-9]{64}$/.test(read.digest)&&await documentDigest(raw)===read.digest;}catch{return false;}};
 const verify=async(read    )=>{
  const actual=read?.document;if(read?.ok!==true||actual?.id!==id||read.revisionId!==actual.revision||actual.provenance?.createIntentId!==intent||actual.provenance?.classification!=='LOCAL_WORKING_DOCUMENT'||actual.provenance?.canonicalSourceAdmitted!==false||!await verifyDigest(read))return null;
  let seed=read;if(read.revisionId!=='local-r1'){if(typeof client.readRevision!=='function')return null;seed=await client.readRevision(id,'local-r1');}
  if(seed?.ok!==true||documentToken(seed.document)!==documentToken(document)||!await verifyDigest(seed))return null;
  return {ok:true,persisted:true,readback:true,digest:read.digest,documentId:id,revisionId:read.revisionId,document:actual,classification:'LOCAL_WORKING_DOCUMENT',canonicalSourceAdmitted:false,currentContentPreserved:true,...(read.revisionId!=='local-r1'?{existing:true,idempotentReplay:true}:{})};
 };
 let prior    ;try{prior=await client.readDocument(id);}catch{}
 if(prior?.ok===true){const verified=await verify(prior);return verified||{ok:false,persisted:false,code:'LIBRARY_CREATE_INTENT_EXISTING_SOURCE_CONFLICT',documentId:id,retrySameIntent:false};}
 let bootstrapCode=null;
 try{const receipt=await client.bootstrap(document,{domainKind:'library',surface:'library',sourceKind:'library',provenance:document.provenance});bootstrapCode=receipt?.code||null;}
 catch(error){bootstrapCode=String(error?.code||error?.message||'LIBRARY_CREATE_OUTCOME_UNKNOWN');}
 let read;try{read=await client.readDocument(id);}catch{}
 const verified=await verify(read);if(verified)return verified;
 return {ok:false,persisted:false,code:'LIBRARY_CREATE_READBACK_UNVERIFIED',documentId:id,retrySameIntent:true,bootstrapCode};
}
/** Local authoring context only. It has no imported/canonical Knowledge Unit authority. */
export function createLocalLibraryWorkingBundle(){
 const id='library-local-current',document={id,revision:'local-r1',title:'',tags:[],blocks:[{id:'library-local-initial-p',type:'paragraph',html:'',dir:'auto'}],sources:[],provenance:{classification:'LOCAL_WORKING_DOCUMENT',truth:'LOCAL_AUTHORING_ONLY',canonicalSourceAdmitted:false}};
 return {initialDocumentId:id,FIXTURES:{[id]:document},NOTE_FIXTURES:[],STRUCTURE_TREE:[{id:'library-local-context',kind:'domain',label:T('مستندات العمل','Working documents'),children:[{id:'library-local-document',kind:'ku',ku:id,label:T('مستند بلا عنوان','Untitled document'),children:[]}]}],classification:'LOCAL_WORKING_DOCUMENT',truth:'LOCAL_AUTHORING_ONLY',canonicalSourceAdmitted:false};
}

/** The catalogue contains metadata only. Never hydrate every document to draw the tree. */
const catalogueRows=rows=>{
 const seen=new Set(),result=[];
 for(const row of rows||[]){
  const id=typeof row?.document_id==='string'?row.document_id:'';
  if(!id||seen.has(id)||!libraryCatalogMember(row))continue;
  const provenance=row.provenance||{};
  seen.add(id);
  result.push({id,title:String(row.title||provenance.title||''),revisionId:row.current_revision_id||null,sourceKind:row.source_kind||null,updatedAt:row.updated_at||null});
 }
 return result;
};

/** The quarantine document exists only so the existing Structured editor can mount.
 * It is explicitly NOT the requested or a canonical Library document and MUST NOT persist.
 * L03/main integration should replace it with a noneditable selection route. */
const unavailableSelection=(local,catalogDocuments,{requestedId=null,state,reason,readFailures=[]}                                                                                                ={})=>{
 const attemptedDocumentId=requestedId||null;
 const placeholder={...local.FIXTURES[local.initialDocumentId],
  provenance:{classification:'LIBRARY_SELECTION_QUARANTINE',truth:'NO_CANONICAL_DOCUMENT_LOADED',canonicalSourceAdmitted:false}};
 return {...local,classification:'LIBRARY_SELECTION_QUARANTINE',truth:'NO_CANONICAL_DOCUMENT_LOADED',
  providerState:'ERROR',providerError:reason,attemptedDocumentId,
  selectionGate:{state:'REQUIRES_RESELECTION',requestedId:attemptedDocumentId,reason:reason||state},
  FIXTURES:{[local.initialDocumentId]:placeholder},
  STRUCTURE_TREE:[{id:'persisted-library-catalog',kind:'domain',label:T('المستندات المخزنة','Stored documents'),presentationLabels:{ar:'المستندات المخزنة',en:'Stored documents'},children:catalogDocuments.map(row=>({id:'catalog-'+encodeURIComponent(row.id),kind:'ku',ku:row.id,label:row.title||row.id,children:[]}))}],
  catalogDocuments,readFailures,catalogSource:'CepSqlitePersistenceProvider',canonicalSourceAdmitted:false};
};

/** One selected provider read, identity/revision checked. Optional AbortSignal lets callers
 * invalidate an earlier navigation; callers must re-check route identity before mounting. */
export async function createPersistedLibraryWorkingBundle(client,requestedId=null,{signal=null}={}){
 const local=createLocalLibraryWorkingBundle();
 let catalog;
 try{catalog=await client.listDocuments();}catch(error){
  return unavailableSelection(local,[],{requestedId,state:'UNAVAILABLE',reason:String(error?.code||error?.message||'CATALOG_UNAVAILABLE')});
 }
 if(signal?.aborted)return unavailableSelection(local,[],{requestedId,state:'CANCELLED',reason:'LIBRARY_SELECTION_CANCELLED'});
 if(!catalog?.ok)return unavailableSelection(local,[],{requestedId,state:'UNAVAILABLE',reason:catalog?.code||'LIBRARY_CATALOG_UNAVAILABLE'});
 // A successful provider response must never be reinterpreted as an empty library
 // when its catalog is malformed or contains colliding identities.
 const catalogRows=catalog.documents;
 if(!Array.isArray(catalogRows))
  return unavailableSelection(local,[],{requestedId,state:'INVALID_CATALOG',reason:'LIBRARY_CATALOG_INVALID'});
 // A duplicate provider row can be a harmless repeated page item. Permit only
 // byte-equivalent repeats; never hide conflicting metadata under the same ID.
 const admittedRows=[],known=new Map();
 for(const row of catalogRows){
  if(!row||typeof row.document_id!=='string'||!row.document_id.trim())
   return unavailableSelection(local,[],{requestedId,state:'INVALID_CATALOG',reason:'LIBRARY_CATALOG_INVALID'});
  if(!libraryCatalogMember(row))continue;
  if(typeof row.current_revision_id!=='string'||!row.current_revision_id.trim()||!row.provenance||typeof row.provenance!=='object'||Array.isArray(row.provenance))
   return unavailableSelection(local,[],{requestedId,state:'INVALID_CATALOG',reason:'LIBRARY_CATALOG_INVALID'});
  const token=documentToken(row);
  if(known.has(row.document_id)){
   if(known.get(row.document_id)!==token)
    return unavailableSelection(local,[],{requestedId,state:'DUPLICATE_CONFLICT',reason:'LIBRARY_CATALOG_IDENTITY_COLLISION'});
   continue;
  }
  known.set(row.document_id,token);admittedRows.push(row);
 }
 const rows=catalogueRows(admittedRows);
 const catalogDocuments=rows.map(row=>({...row}));
 if(!rows.length){
  if(requestedId)return unavailableSelection(local,catalogDocuments,{requestedId,state:'MISSING',reason:'LIBRARY_DOCUMENT_NOT_FOUND'});
  return {...local,providerState:'AVAILABLE_EMPTY',catalogDocuments,catalogSource:'CepSqlitePersistenceProvider',readFailures:[]};
 }
 const selected=requestedId?rows.find(row=>row.id===requestedId):rows[0];
 if(!selected)return unavailableSelection(local,catalogDocuments,{requestedId,state:'MISSING',reason:'LIBRARY_DOCUMENT_NOT_FOUND'});
 let read;
 const digestInTransport=typeof client.readVerifiedDocument==='function';
 try{read=await (digestInTransport?client.readVerifiedDocument(selected.id):client.readDocument(selected.id));}catch(error){
  const code=String(error?.code||error?.message||'DOCUMENT_READ_ERROR');
  return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'READ_ERROR',reason:code,readFailures:[{id:selected.id,code}]});
 }
 if(signal?.aborted)return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'CANCELLED',reason:'LIBRARY_SELECTION_CANCELLED'});
 if(!read?.ok||!read.document){
  const code=read?.code||'DOCUMENT_READ_ERROR';
  return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'READ_ERROR',reason:code,readFailures:[{id:selected.id,code}]});
 }
 if(!Array.isArray(read.document.blocks)||read.document.blocks.some(block=>!block||typeof block!=='object'||Array.isArray(block))||typeof read.document.title!=='string'||(read.document.tags!==undefined&&!Array.isArray(read.document.tags))||(read.document.sources!==undefined&&!Array.isArray(read.document.sources))){
  return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'INVALID_DOCUMENT',reason:'LIBRARY_DOCUMENT_SHAPE_INVALID'});
 }
 if(read.document.id!==selected.id){
  return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'IDENTITY_MISMATCH',reason:'LIBRARY_DOCUMENT_IDENTITY_MISMATCH'});
 }
 const receiptRevision=read.revisionId||read.revision_id||null;
 if(!receiptRevision||receiptRevision!==selected.revisionId||read.document.revision!==receiptRevision){
  return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'STALE_REVISION',reason:'LIBRARY_DOCUMENT_REVISION_CHANGED'});
 }
 if(typeof read.digest!=='string'||!/^[a-f0-9]{64}$/.test(read.digest)){
  return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'INVALID_DIGEST',reason:'LIBRARY_DOCUMENT_DIGEST_INVALID'});
 }
 // Preserve the same exact digest check while the HTTP worker still owns the
 // decoded document. Alternate transports verify the same bytes locally.
 const digestStatus=digestInTransport?read.storedDigestStatus:await verifyStoredDocumentDigest(read);
 if(digestStatus==='MISMATCH')return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'DIGEST_MISMATCH',reason:'LIBRARY_SELECTED_DOCUMENT_DIGEST_MISMATCH'});
 if(digestStatus!=='MATCH'){
  return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'DIGEST_UNAVAILABLE',reason:'LIBRARY_SELECTED_DOCUMENT_DIGEST_UNAVAILABLE'});
 }
 if(signal?.aborted)return unavailableSelection(local,catalogDocuments,{requestedId:selected.id,state:'CANCELLED',reason:'LIBRARY_SELECTION_CANCELLED'});
 const document=read.document;
 return {...local,initialDocumentId:selected.id,FIXTURES:{[selected.id]:document},
  STRUCTURE_TREE:[{id:'persisted-library-catalog',kind:'domain',label:T('المستندات المخزنة','Stored documents'),presentationLabels:{ar:'المستندات المخزنة',en:'Stored documents'},children:catalogDocuments.map(row=>({id:'catalog-'+encodeURIComponent(row.id),kind:'ku',ku:row.id,label:row.title||row.id,children:[]}))}],
  catalogDocuments,readFailures:[],selectedRead:{documentId:selected.id,revisionId:receiptRevision||selected.revisionId,digest:read.digest,contentVerified:true,source:'SELECTED_PROVIDER_READ'},
  catalogSource:'CepSqlitePersistenceProvider',canonicalSourceAdmitted:false,providerState:'AVAILABLE'};
}

import {createAnalyticalProviderBoundary,canonicalAnalyticalIdentityKey} from '../foundation/contracts/analysis-provider.js';
const exactLibraryRevision=value=>typeof value==='string'&&!!value.trim()&&!/^(latest|current|active|head)$/i.test(value.trim());
/** Immutable committed snapshots stay in SQLite; the existing shared compare owner derives differences. */
export async function comparePersistedLibraryRevisions(client,compareOwner,{documentId,leftRevision,rightRevision,catalog=null}    ){
  if(!exactLibraryRevision(documentId)||!exactLibraryRevision(leftRevision)||!exactLibraryRevision(rightRevision))return {ok:false,code:'LIBRARY_EXACT_REVISION_PAIR_REQUIRED',mutated:false};
  if(typeof client?.listRevisions!=='function'||typeof client?.readRevision!=='function'||compareOwner?.owner!=='AnalyticalCompareOwner')return {ok:false,code:'LIBRARY_REVISION_PROVIDER_UNAVAILABLE',mutated:false};
  try{
    const metadata=catalog||await client.listRevisions(documentId,{metadataOnly:true});
    if(metadata?.ok!==true||metadata.documentId!==documentId||!Array.isArray(metadata.revisions)||!metadata.revisions.length||(metadata.currentRevision!==undefined&&(!exactLibraryRevision(metadata.currentRevision)||!metadata.revisions.some(row=>row?.revisionId===metadata.currentRevision)))||metadata.revisions.some(row=>!row||!exactLibraryRevision(row.revisionId)||typeof row.digest!=='string'||!/^[a-f0-9]{64}$/.test(row.digest))||new Set(metadata.revisions.map(row=>row.revisionId)).size!==metadata.revisions.length)return {ok:false,code:'LIBRARY_REVISION_CATALOG_INVALID',mutated:false};
    const revisions=[leftRevision,rightRevision],snapshots=await Promise.all(revisions.map(revision=>client.readRevision(documentId,revision))),refs=[];
    for(let i=0;i<snapshots.length;i++){
      const row=snapshots[i],pinned=metadata.revisions.find(item=>item.revisionId===revisions[i]);
      if(!pinned||row?.ok!==true||row.revisionId!==revisions[i]||row.document?.id!==documentId||row.document?.revision!==revisions[i]||!Array.isArray(row.document.blocks)||typeof row.digest!=='string'||!/^[a-f0-9]{64}$/.test(row.digest)||row.digest!==pinned.digest)return {ok:false,code:'LIBRARY_EXACT_REVISION_READBACK_REQUIRED',mutated:false};
      if(typeof row.storedRevisionPresent!=='boolean'||row.storedRevisionPresent&&!Object.hasOwn(row,'storedDocumentRevision'))return {ok:false,code:'LIBRARY_REVISION_PAYLOAD_METADATA_REQUIRED',mutated:false};
      const stored=structuredClone(row.document);if(row.storedRevisionPresent)stored.revision=row.storedDocumentRevision;else delete stored.revision;
      const actual=await documentDigest(stored);
      if(actual!==row.digest)return {ok:false,code:'LIBRARY_REVISION_CONTENT_DIGEST_MISMATCH',mutated:false};
      refs.push({documentId,revisionId:revisions[i],digest:row.digest});
    }
    const providerId=canonicalAnalyticalIdentityKey('library-committed-revisions',['library-structured-revisions/1.1.0',...refs.map(ref=>JSON.stringify(ref))]);
    const refKey=ref=>canonicalAnalyticalIdentityKey('library-committed-revision',[ref.documentId,ref.revisionId,ref.digest]);
    if(!compareOwner.providers.has(providerId)){
      const provider=createAnalyticalProviderBoundary({
        descriptor:{providerId,domainKind:'library',schemaVersion:'cep.structured-blocks.v1',comparatorVersion:'library-structured-revisions/1.1.0',identityShape:'documentId + revisionId + digest'},
        validateExactRef(ref){if(ref?.documentId!==documentId||!exactLibraryRevision(ref?.revisionId)||typeof ref?.digest!=='string'||!/^[a-f0-9]{64}$/.test(ref.digest))throw Error('LIBRARY_EXACT_REVISION_REF_REQUIRED');return {...ref};},refKey,
        resolve(ref){const index=refs.findIndex(row=>row.revisionId===ref.revisionId&&row.digest===ref.digest);if(index<0)return {state:'MISSING',reason:'Exact Library revision absent',reasonCode:'LIBRARY_REVISION_ABSENT',provenanceRefs:[]};const source=snapshots[index].document;return {state:'RESOLVED',objectId:documentId,revisionId:ref.revisionId,digest:ref.digest,schemaVersion:'cep.structured-blocks.v1',provenanceRefs:[refKey(ref)],fields:[...new Set(snapshots.flatMap(row=>Object.keys(row.document)))].filter(key=>!['id','revision'].includes(key)).sort().map(key=>({path:key,label:key,type:'json',present:Object.hasOwn(source,key),...(Object.hasOwn(source,key)?{value:structuredClone(source[key])}:{})}))};},
        preflightCompatibility(){return {compatible:true,reason:'',reasonCode:'',comparatorVersion:'library-structured-revisions/1.1.0'};}
      });compareOwner.registerProvider(provider);
    }
    const pair=compareOwner.createPair({left:{providerId,ref:refs[0]},right:{providerId,ref:refs[1]}}),sessionId='library:'+pair.pairId;
    const comparison=compareOwner.sessions.has(sessionId)?compareOwner.replaceSessionPair(sessionId,pair):compareOwner.openSession(sessionId,pair);
    // 'DIFFERENT' is a truthful full-document comparison state. Distinguish
    // descriptive metadata-only edits without incorrectly calling them EXACT.
    const metadataFields=new Set(['tags','sources','provenance']);
    const differences=Array.isArray(comparison.differences)?comparison.differences:[];
    const comparisonScope=comparison.state==='EXACT'?'EXACT':comparison.state==='DIFFERENT'&&differences.length&&differences.every(field=>metadataFields.has(field.path))?'METADATA_ONLY':comparison.state==='DIFFERENT'?'CONTENT_CHANGED':'UNVERIFIED';
    return {ok:['EXACT','DIFFERENT'].includes(comparison.state),code:comparison.state,comparisonScope,comparison,documentId,leftRevision,rightRevision,mutated:false,readOnly:true};
  }catch(error){return {ok:false,code:'LIBRARY_REVISION_COMPARISON_FAILED',reason:String(error?.message||error),mutated:false};}
}

