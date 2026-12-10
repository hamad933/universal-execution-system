import {STRUCTURED_TREE_KERNEL,cloneStructuredValue} from '../../../dist/foundation/structured.js';
import {reseedStructuredBlocks} from '../../../dist/foundation/structured/table.js';
import {domainContextObjects} from '../../../dist/adapters/persistence/domain-context-targets.js';
import {randomUUID} from 'node:crypto';
import {constants as bufferLimits} from 'node:buffer';
import {gunzipSync} from 'node:zlib';
import {canonicalJson,sha256} from './sqlite-persistence-provider.mjs';
import {createDomainBindingInputAdapter,validateNoteBindingInput} from '../../../dist/foundation/notes/note-binding.js';
import {draftSearchRevision} from './structured-search-index.mjs';
import {decodeIndependentPayload} from './structured-revision-storage.mjs';
const now=()=>new Date().toISOString(),norm=x=>String(x||'').normalize('NFKC').toLocaleLowerCase('und').trim();
const failure=(code)=>{throw Object.assign(new Error(code),{code,status:/CONFLICT/.test(code)?409:/NOT_FOUND/.test(code)?404:422})};
const requireId=x=>{if(typeof x!=='string'||!x.trim()||x.length>300)failure('INVALID_ID');return x};
const documentId=id=>`structured-note-content::${encodeURIComponent(id)}`;
const validatedBinding=(noteId,binding)=>{if(!binding||typeof binding!=='object'||Array.isArray(binding))failure('NOTE_BINDING_REQUIRED');if(binding.noteId!==undefined&&binding.noteId!==noteId)failure('NOTE_ID_MISMATCH');const domain=binding.domain||{kind:'notes',surfaceId:'global-notes'},adapter=createDomainBindingInputAdapter({id:`${domain.surfaceId}NoteBindingInputAdapter`,domainKind:domain.kind,surfaceId:domain.surfaceId});return validateNoteBindingInput(noteId,adapter.input({...binding,noteId,domainKind:domain.kind,surfaceId:domain.surfaceId,source:binding.source||{},route:binding.route||'PERSONAL:CEP/notes',availability:binding.availability||{state:'not-applicable'}}));};
const queryKeys=new Set(['q','view','collection','tag','surface','domain','ku','source','object','bindingType','block','createdAfter','createdBefore','updatedAfter','updatedBefore','sort','group','offset','limit','includeDescendants']);
const collectionContextKey=link=>JSON.stringify([link.surface_id,link.document_id,link.state_id,link.object_id,link.block_id]);
const collectionContextPolicy=(db,id)=>{
  const row=db.prepare('SELECT mode,exclusions_json FROM note_collection_context_policy WHERE collection_id=?').get(id);
  return row?{mode:row.mode,exclusions:JSON.parse(row.exclusions_json)}:{mode:'inherit',exclusions:[]};
};
function noteContextPayload(domain,stored){
  const payload=JSON.parse(stored);
  if(domain!=='visualize'||payload?.schema!=='cep.visualize.gzip-record-pool.v1')return payload;
  const {data,encoding,sha256:digest,uncompressedBytes}=payload;
  if(encoding!=='gzip+base64'||typeof data!=='string'||!Number.isSafeInteger(uncompressedBytes)||uncompressedBytes<2||uncompressedBytes>bufferLimits.MAX_LENGTH)failure('NOTE_CONTEXT_VISUALIZE_PAYLOAD_INVALID');
  let decoded,unpacked;
  try{
    decoded=gunzipSync(Buffer.from(data,'base64'),{maxOutputLength:uncompressedBytes});
    unpacked=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decoded));
  }catch{failure('NOTE_CONTEXT_VISUALIZE_PAYLOAD_INVALID');}
  if(decoded.length!==uncompressedBytes||sha256(decoded)!==digest)failure('NOTE_CONTEXT_VISUALIZE_PAYLOAD_INVALID');
  if(unpacked?.schema!=='cep.visualize.record-pool.v1')failure('NOTE_CONTEXT_VISUALIZE_PAYLOAD_INVALID');
  return unpacked;
}
export class NotesProvider{
  constructor(provider){this.provider=provider;this.db=provider.connection;this.contextObjectIndexes=new Map();}
  contextObjectIndex(domain,stateId){
    const state=this.db.prepare("SELECT revision,digest FROM domain_working_slots WHERE domain=? AND state_id=? AND slot_kind='COMMITTED'").get(domain,stateId);
    if(!state)return null;
    const cached=this.contextObjectIndexes.get(domain);
    const external=this.db.prepare('PRAGMA data_version').get().data_version;
    if(cached?.stateId===stateId&&cached.revision===state.revision&&cached.digest===state.digest&&cached.external===external)return cached;
    const stored=this.db.prepare("SELECT payload_json FROM domain_working_slots WHERE domain=? AND state_id=? AND slot_kind='COMMITTED' AND revision=?").get(domain,stateId,state.revision);
    if(!stored)return null;
    const bytes=decodeIndependentPayload(stored.payload_json);
    if(sha256(bytes)!==state.digest)failure('NOTE_CONTEXT_WORKING_DIGEST_MISMATCH');
    const ids=new Set(domainContextObjects(domain,noteContextPayload(domain,bytes)).map(row=>row.id));
    const result={stateId,revision:state.revision,digest:state.digest,external,ids};this.contextObjectIndexes.set(domain,result);return result;
  }
  structureIndex(input={}){
    const projection=this.query(input,{identityOnly:true}),lifecycle=input.view==='archived'?'archived':input.view==='trash'?'trash':'active';
    const rows=this.db.prepare(`SELECT n.*,(SELECT related_id FROM note_relations WHERE note_id=n.note_id AND kind='DUPLICATED_FROM' LIMIT 1) AS duplicatedFrom,m.collection_id,m.manual_order,d.current_revision_id AS committedRevision
      FROM note_catalog n LEFT JOIN note_effective_collection_membership m USING(note_id)
      JOIN structured_documents d USING(document_id) WHERE n.lifecycle=? ORDER BY n.note_id`).all(lifecycle)
      .map(row=>({...row,binding:JSON.parse(row.binding_json),storage_state:'metadata',contentState:'NOT_HYDRATED',tags:[]}));
    return {ok:true,rows,total:rows.length,matchedIds:projection.ids,matchedTotal:projection.total,scope:'STRUCTURE_METADATA_ONLY__CONTENT_VERIFIED_ON_OPEN'};
  }
  contextLinks({kind,id}){
    if(!['note','collection'].includes(kind))failure('NOTE_CONTEXT_ENTITY_KIND_INVALID');requireId(id);
    const entity=kind==='note'?this.row(id):this.db.prepare('SELECT * FROM note_collections WHERE collection_id=?').get(id);if(!entity)failure('NOTE_CONTEXT_ENTITY_NOT_FOUND');
    const links=this.db.prepare('SELECT * FROM note_context_links WHERE '+(kind==='note'?'note_id':'collection_id')+'=? AND active=1 ORDER BY surface_id,link_id').all(id);
    if(kind==='note')return {ok:true,kind,id,entityVersion:entity.version,links};
    const policy=collectionContextPolicy(this.db,id),parents=[],seen=new Set([id]);
    for(let parent=entity.parent_id;parent&&!seen.has(parent)&&this.organizationActive('collection',parent);){
      seen.add(parent);parents.push(parent);
      parent=this.db.prepare('SELECT parent_id FROM note_collections WHERE collection_id=?').get(parent)?.parent_id;
    }
    let inherited=new Map();
    for(const parent of parents.reverse()){
      const rules=collectionContextPolicy(this.db,parent);
      if(rules.mode==='override')inherited.clear();
      for(const excluded of rules.exclusions)inherited.delete(JSON.stringify(excluded));
      for(const link of this.db.prepare('SELECT * FROM note_context_links WHERE collection_id=? AND active=1 ORDER BY link_id').all(parent))
        inherited.set(collectionContextKey(link),link);
    }
    return {ok:true,kind,id,entityVersion:entity.version,links,policy,inherited:[...inherited.entries()].map(([key,link])=>({key:JSON.parse(key),origin:link.collection_id}))};
  }
  contextLink(input){return this.db.transaction(()=>{
    const {kind,id,expectedVersion,operationId,action='link',target={}}=input,op=this.operation('context-link',requireId(operationId),input);if(op.prior)return {...op.prior,idempotentReplay:true};
    const current=this.contextLinks({kind,id});if(current.entityVersion!==expectedVersion)failure('NOTE_CONTEXT_ENTITY_VERSION_CONFLICT');
    let receipt;
    if(action==='policy'){
      if(kind!=='collection'||!this.organizationActive('collection',id))failure('NOTE_COLLECTION_CONTEXT_POLICY_REQUIRED');
      const {mode,exclusions=[]}=input;
      if(!['inherit','extend','override'].includes(mode)||!Array.isArray(exclusions))failure('NOTE_COLLECTION_CONTEXT_POLICY_INVALID');
      for(const key of exclusions){
        if(!Array.isArray(key)||key.length!==5||!['library','learn','labs','enterprise','scenarios','visualize'].includes(key[0])||
          key.slice(1).some(value=>value!==null&&(typeof value!=='string'||!value.trim()))||key[1]&&key[2]||key[3]&&!key[2]||key[4]&&!key[1])failure('NOTE_COLLECTION_CONTEXT_EXCLUSION_INVALID');
      }
      const exact=[...new Map(exclusions.map(key=>[JSON.stringify(key),key])).values()];
      if(current.policy.mode===mode&&canonicalJson(current.policy.exclusions)===canonicalJson(exact))receipt={ok:true,persisted:true,existing:true,entityVersion:expectedVersion};
      else{
        this.db.prepare('INSERT INTO note_collection_context_policy(collection_id,mode,exclusions_json) VALUES(?,?,?) ON CONFLICT(collection_id) DO UPDATE SET mode=excluded.mode,exclusions_json=excluded.exclusions_json').run(id,mode,canonicalJson(exact));
        this.db.prepare('UPDATE note_collections SET version=version+1 WHERE collection_id=?').run(id);
        receipt={ok:true,persisted:true,entityVersion:expectedVersion+1,policy:{mode,exclusions:exact}};
      }
    }else if(action==='label'){
      const link=current.links.find(row=>row.link_id===input.linkId),provenance=link&&JSON.parse(link.provenance_json);
      if(!link||kind!=='note'||provenance.placementMode!=='mirror')failure('NOTE_CONTEXT_MIRROR_REQUIRED');if(link.version!==input.expectedLinkVersion)failure('NOTE_CONTEXT_LINK_VERSION_CONFLICT');if(typeof input.displayLabel!=='string')failure('NOTE_CONTEXT_LABEL_INVALID');
      provenance.displayLabel=input.displayLabel.trim();this.db.prepare('UPDATE note_context_links SET provenance_json=?,version=version+1 WHERE link_id=?').run(canonicalJson(provenance),link.link_id);receipt={ok:true,persisted:true,linkId:link.link_id,version:link.version+1,displayLabel:provenance.displayLabel,canonicalTitleUnchanged:true};
    }else if(action==='unlink'){
      const link=current.links.find(row=>row.link_id===input.linkId);if(!link)failure('NOTE_CONTEXT_LINK_NOT_FOUND');if(link.version!==input.expectedLinkVersion)failure('NOTE_CONTEXT_LINK_VERSION_CONFLICT');this.db.prepare('UPDATE note_context_links SET active=0,version=version+1 WHERE link_id=?').run(link.link_id);receipt={ok:true,persisted:true,unlinked:true,linkId:link.link_id,version:link.version+1};
    }else{
      if(action!=='link'||!['library','learn','labs','enterprise','scenarios','visualize'].includes(target.surface))failure('NOTE_CONTEXT_TARGET_SURFACE_INVALID');
      let revision=null;
      if(target.documentId){const doc=this.provider.listDocuments().find(row=>row.document_id===target.documentId&&row.source_kind===target.surface);if(!doc)failure('NOTE_CONTEXT_DOCUMENT_NOT_FOUND');const read=this.provider.readCommitted(doc.document_id);revision=read.revisionId;if(target.blockId){if(!STRUCTURED_TREE_KERNEL.containsId({children:read.document.blocks},target.blockId))failure('NOTE_CONTEXT_BLOCK_NOT_FOUND');}}
      else if(target.blockId)failure('NOTE_CONTEXT_DOCUMENT_REQUIRED');
      if(target.documentId&&target.stateId)failure('NOTE_CONTEXT_TARGET_SCOPE_AMBIGUOUS');
      if(target.objectId&&!target.stateId)failure('NOTE_CONTEXT_STATE_REQUIRED');
      if(target.stateId){
        requireId(target.stateId);
        const state=target.objectId?this.contextObjectIndex(target.surface,target.stateId):this.db.prepare("SELECT revision FROM domain_working_slots WHERE domain=? AND state_id=? AND slot_kind='COMMITTED'").get(target.surface,target.stateId);
        if(!state)failure('NOTE_CONTEXT_STATE_NOT_FOUND');
        if(target.objectId&&!state.ids.has(target.objectId))failure('NOTE_CONTEXT_OBJECT_NOT_FOUND');
        revision=String(state.revision);
      }
      const placementMode=input.placementMode==='mirror'?'mirror':'link';if(input.displayLabel!==undefined&&(typeof input.displayLabel!=='string'))failure('NOTE_CONTEXT_LABEL_INVALID');
      const duplicate=current.links.find(row=>row.surface_id===target.surface&&(row.document_id||null)===(target.documentId||null)&&(row.state_id||null)===(target.stateId||null)&&(row.object_id||null)===(target.objectId||null)&&(row.block_id||null)===(target.blockId||null)&&(JSON.parse(row.provenance_json).placementMode||'link')===placementMode);
      if(duplicate)receipt={ok:true,persisted:true,linkId:duplicate.link_id,version:duplicate.version,existing:true};
      else{const linkId=input.linkId||randomUUID(),domain=target.surface==='visualize'?'spatial':target.surface;this.db.prepare('INSERT INTO note_context_links VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(linkId,kind==='note'?id:null,kind==='collection'?id:null,target.surface,domain,target.documentId||null,target.stateId||null,target.objectId||null,target.blockId||null,revision,1,1,canonicalJson({owner:'NotesProvider',operationId,createdAt:now(),semantic:'ADDITIONAL_CONTEXT_ASSOCIATION__CANONICAL_BINDING_UNCHANGED',placementMode,displayLabel:placementMode==='mirror'?String(input.displayLabel||'').trim():''}));receipt={ok:true,persisted:true,linkId,version:1,canonicalBindingUnchanged:true};}
    }
    this.operationCommit(op,receipt);return {...receipt,current:this.contextLinks({kind,id})};
  });}
  organizationActive(kind,id){return this.db.prepare('SELECT active FROM note_organization_lifecycle WHERE kind=? AND object_id=?').get(kind,id)?.active!==0;}
  organizationEvent(kind,objectId,action,before,after,noteId=null){this.db.prepare('INSERT INTO note_organization_events VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),kind,objectId,noteId,action,canonicalJson(before),canonicalJson(after),now());}
  organizationArchive(kind,id,before){this.db.prepare('INSERT INTO note_organization_lifecycle(kind,object_id,active,version,updated_at) VALUES(?,?,0,1,?) ON CONFLICT(kind,object_id) DO UPDATE SET active=0,version=note_organization_lifecycle.version+1,updated_at=excluded.updated_at').run(kind,id,now());this.organizationEvent(kind,id,'ARCHIVE_RETAINED',before,{active:false});}
  archivedOrganization(){const specs=[['collection','note_collections','collection_id','name'],['tag','note_tags','tag_id','label'],['view','note_smart_views','view_id','name']];return specs.flatMap(([kind,table,key,label])=>this.db.prepare(`SELECT t.${key} AS id,t.${label} AS label,t.version FROM ${table} t JOIN note_organization_lifecycle l ON l.object_id=t.${key} AND l.kind=? WHERE l.active=0 ORDER BY t.${label},t.${key}`).all(kind).map(row=>({...row,kind})));}
  restoreOrganization({kind,id,expectedVersion}){const spec={collection:['note_collections','collection_id'],tag:['note_tags','tag_id'],view:['note_smart_views','view_id']}[kind];if(!spec)failure('ORGANIZATION_KIND_INVALID');return this.db.transaction(()=>{const [table,key]=spec,current=this.db.prepare(`SELECT * FROM ${table} WHERE ${key}=?`).get(requireId(id));if(!current)failure('ORGANIZATION_NOT_FOUND');if(current.version!==expectedVersion)failure('ORGANIZATION_CONFLICT');if(this.organizationActive(kind,id))failure('ORGANIZATION_ALREADY_ACTIVE');this.db.prepare('UPDATE note_organization_lifecycle SET active=1,version=version+1,updated_at=? WHERE kind=? AND object_id=?').run(now(),kind,id);this.db.prepare(`UPDATE ${table} SET version=version+1 WHERE ${key}=?`).run(id);this.organizationEvent(kind,id,'RESTORE_RETAINED',current,{active:true,assignmentsRestored:false});return {ok:true,persisted:true,restored:true,recordsRetained:true,assignmentsRestored:false,kind,id,version:current.version+1};});}
  assignCollection(noteId,collectionId,order=0,beforeState=null){const before=beforeState||this.row(noteId);this.db.prepare('INSERT INTO note_collection_assignments(note_id,collection_id,manual_order) VALUES(?,?,?) ON CONFLICT(note_id) DO UPDATE SET collection_id=excluded.collection_id,manual_order=excluded.manual_order').run(noteId,collectionId,order);this.organizationEvent('collection-assignment',noteId,'ASSIGN_RETAINED',{collectionId:before.collection_id,order:before.manual_order},{collectionId,order},noteId);}
  assignTag(noteId,tagId,active){this.db.prepare('INSERT INTO note_tag_assignment_state(note_id,tag_id,active) VALUES(?,?,?) ON CONFLICT(note_id,tag_id) DO UPDATE SET active=excluded.active').run(noteId,tagId,active?1:0);this.organizationEvent('tag-assignment',tagId,active?'ADD_RETAINED':'REMOVE_RETAINED',{}, {active},noteId);}
  // Journaling schema is owned by L05.  Never silently create or migrate it here.
  operation(action,operationId,payload){
    if(operationId===undefined||operationId===null)return null;
    requireId(operationId);
    const intentDigest=sha256(canonicalJson({action,payload})),journal=action==='context-link'?'note_context_link_operations':'note_operation_journal';
    let row;
    try{row=this.db.prepare('SELECT action,intent_digest,receipt_json FROM '+journal+' WHERE operation_id=?').get(operationId)}
    catch(error){if(/no such table:\s*note_operation_journal/i.test(String(error.message)))failure('NOTE_OPERATION_JOURNAL_SCHEMA_REQUIRED');throw error}
    if(row&&(row.action!==action||row.intent_digest!==intentDigest))failure('NOTE_OPERATION_INTENT_CONFLICT');
    return {operationId,action,intentDigest,journal,prior:row?JSON.parse(row.receipt_json):null};
  }
  operationCommit(op,receipt){
    if(op)this.db.prepare('INSERT INTO '+(op.journal==='note_context_link_operations'?'note_context_link_operations':'note_operation_journal')+'(operation_id,action,intent_digest,receipt_json,committed_at) VALUES(?,?,?,?,?)').run(op.operationId,op.action,op.intentDigest,canonicalJson(receipt),now());
  }
  operationReplay(op){
    if(!op?.prior)return null;
    const prior=op.prior;
    if(prior.noteId){
      const note=this.row(prior.noteId),content=this.provider.readCommitted(note.document_id);
      if(!content)failure('NOTE_OPERATION_RESULT_MISSING');
      return {...prior,idempotentReplay:true,note,content,committedRevision:prior.committedRevision,currentRevision:content.revisionId,historicalReplay:prior.committedRevision!==content.revisionId};
    }
    if(prior.provenance){
      const current=this.exact(prior.provenance.destinationNoteId);
      return {...prior,idempotentReplay:true,currentRevision:current.revisionId,historicalReplay:current.revisionId!==prior.revisionId};
    }
    failure('NOTE_OPERATION_RECEIPT_MALFORMED');
  }
  reconcileDocument(documentId,options={}){try{this.refreshDocument(documentId,options);this.db.prepare("UPDATE note_projection_reconciliation SET status='CURRENT',error=NULL,updated_at=? WHERE document_id=?").run(now(),documentId);return {status:'CURRENT'}}catch(error){try{this.db.prepare('INSERT INTO note_projection_reconciliation(document_id,status,error,updated_at) VALUES(?,?,?,?) ON CONFLICT(document_id) DO UPDATE SET status=excluded.status,error=excluded.error,updated_at=excluded.updated_at').run(documentId,'PENDING_RETRY',error.code||error.message,now());}catch{}return {status:'PENDING_RETRY',code:error.code||error.message}}}
  mirrorPlacements(noteId){return this.db.prepare("SELECT p.node_id AS placement_id,c.collection_id,c.name,json_extract(p.payload_json,'$.placementMode') AS placementMode,json_extract(p.payload_json,'$.displayLabel') AS displayLabel FROM user_organization_nodes p JOIN note_collections c ON c.collection_id=p.note_collection_id WHERE p.surface='notes' AND p.kind='note-reference' AND p.archived=0 AND p.note_id=? AND COALESCE((SELECT active FROM note_organization_lifecycle l WHERE l.kind='collection' AND l.object_id=c.collection_id),1)=1 ORDER BY c.name,c.collection_id").all(noteId);}
  row(id){const row=this.db.prepare("SELECT n.*,(SELECT related_id FROM note_relations WHERE note_id=n.note_id AND kind='DUPLICATED_FROM' LIMIT 1) AS duplicatedFrom,m.collection_id,m.manual_order,CASE WHEN EXISTS(SELECT 1 FROM structured_working_drafts w JOIN structured_documents d USING(document_id) WHERE w.document_id=n.document_id AND w.dirty=1 AND w.base_revision_id=d.current_revision_id) THEN 'draft' ELSE 'saved' END AS storage_state FROM note_catalog n LEFT JOIN note_effective_collection_membership m USING(note_id) WHERE n.note_id=?").get(requireId(id));if(!row)failure('NOTE_NOT_FOUND');return {...row,placements:this.mirrorPlacements(id),binding:JSON.parse(row.binding_json),tags:this.db.prepare('SELECT t.* FROM note_tags t JOIN note_effective_tag_memberships m USING(tag_id) WHERE m.note_id=? ORDER BY t.search_value').all(id)};}
  exact(id){const note=this.row(id),content=this.provider.readCommitted(note.document_id);if(!content)failure('NOTE_CONTENT_MISSING');const draft=this.provider.readDraft(note.document_id);return {note,...content,workingDraft:draft?.dirty&&draft.base_revision_id===content.revisionId?draft:null};}
  create({noteId,document,binding={},operationId}){
    requireId(noteId);binding=validatedBinding(noteId,binding);
    if(!document||document.id!==documentId(noteId))failure('NOTE_CONTENT_IDENTITY_MISMATCH');
    return this.db.transaction(()=>{
      const op=this.operation('create',operationId,{noteId,document,binding}),replay=this.operationReplay(op);
      if(replay)return {...replay,persisted:true};
      if(this.db.prepare('SELECT 1 FROM note_catalog WHERE note_id=?').get(noteId))failure('NOTE_ID_ALREADY_EXISTS');
      const result=this.provider.bootstrap(document,{domainKind:'notes',surface:'global-notes',sourceKind:'cep-note'}),stamp=now();
      // A note must never adopt a pre-existing structured document owned by another domain.
      if(!result.created)failure('NOTE_CONTENT_ALREADY_OWNED');
      this.db.prepare('INSERT INTO note_catalog(note_id,document_id,title,title_search,binding_json,created_at,updated_at,lifecycle) VALUES(?,?,?,?,?,?,?,?)').run(noteId,document.id,String(document.title||''),norm(document.title),canonicalJson(binding),stamp,stamp,'active');
      this.refresh(noteId,{fresh:true});
      const receipt={ok:true,persisted:true,note:this.row(noteId),content:result,committedRevision:this.provider.currentRevision(document.id),noteId};
      this.operationCommit(op,receipt);
      return receipt;
    });
  }
  searchMetadata(row,admitted=null){
    // A sweep may supply exact joined metadata from the same transaction.
    // Other callers retain the individual current-source reads. Dirty drafts
    // always use the shared index owner's generation/overlay admission.
    const header=admitted?admitted.header:this.provider.documentHeader(row.document_id);if(!header)failure('NOTE_CONTENT_MISSING');
    const draft=admitted?admitted.draft:this.db.prepare('SELECT document_id,base_revision_id,working_revision,content_sha256 FROM structured_working_drafts WHERE document_id=? AND dirty=1 AND base_revision_id=?').get(row.document_id,header.revisionId);
    let title=header.title;
    if(draft){const signature=draftSearchRevision(draft);let head=this.provider.searchIndex.head(row.document_id,'draft');
      if(head?.revision_id!==signature){const exact=this.provider.readDraft(row.document_id,{dirtyOnly:true});this.provider.searchIndex.replaceDocument(exact.document,'draft',signature);head=this.provider.searchIndex.head(row.document_id,'draft');}title=head.title;}
    const collection=admitted?admitted.collection:(row.collection_id?this.db.prepare('SELECT name FROM note_collections WHERE collection_id=?').get(row.collection_id)?.name||'':'');
    // Metadata remains small; committed/draft bodies use the same block index.
    // Mixing terms across committed and draft bodies would invent a false match.
    const text=[collection,...row.tags.map(tag=>tag.label),JSON.stringify(row.binding)].join(' ').replace(/\s+/gu,' ').trim(),signature=sha256(text);
    if((admitted?admitted.metadataRevision:this.provider.searchIndex.head(row.document_id,'metadata')?.revision_id)!==signature)this.provider.searchIndex.replace(row.document_id,'metadata',signature,[{key:'metadata',text}],title);
    return {title,revisionId:header.revisionId};
  }
  refresh(id){return this.db.transaction(()=>{const row=this.row(id),metadata=this.searchMetadata(row);this.db.prepare('UPDATE note_catalog SET title=?,title_search=?,updated_at=? WHERE note_id=?').run(metadata.title,norm(metadata.title),now(),id);return this.row(id);});}
  /** Reuse a completed sweep at the same Notes input revision. Schema
   * triggers cover local dependency writes and rollback with them. External
   * changes invalidate independently through SQLite's data_version. */
  prepareSearchMetadata(){
    const outer=Number(this.db.transactionDepth||0)>0;
    const epoch=()=>{const local=this.db.prepare('SELECT revision FROM note_search_epoch WHERE singleton=1').get()?.revision,external=this.db.prepare('PRAGMA data_version').get()?.data_version;return Number.isSafeInteger(local)&&Number.isSafeInteger(external)?`${local}:${external}`:null;};
    let completed=null,reused=false,rowsRead=0;
    this.db.transaction(()=>{
      const before=epoch();if(!outer&&before!==null&&before===this.searchMetadataEpoch){completed=before;reused=true;return;}
      // Search preparation consumes only binding, effective collection/tags,
      // revision-bound title and active draft identity. Do not hydrate note
      // placements, relations or run N repeated metadata queries just to
      // determine which small search projections are already current.
      const rows=this.db.prepare(`SELECT n.note_id,n.document_id,n.binding_json,m.collection_id,c.name AS collection_name,
        h.revision_id AS header_revision,h.title AS header_title,w.base_revision_id,w.working_revision,w.content_sha256 AS draft_digest,
        mh.revision_id AS metadata_revision
        FROM note_catalog n
        LEFT JOIN note_effective_collection_membership m ON m.note_id=n.note_id
        LEFT JOIN note_collections c ON c.collection_id=m.collection_id
        LEFT JOIN structured_documents d ON d.document_id=n.document_id
        LEFT JOIN structured_document_catalog h ON h.document_id=n.document_id AND h.revision_id=d.current_revision_id
        LEFT JOIN structured_working_drafts w ON w.document_id=n.document_id AND w.dirty=1 AND w.base_revision_id=h.revision_id
        LEFT JOIN structured_fragment_heads mh ON mh.document_id=n.document_id AND mh.scope='metadata'
        ORDER BY n.note_id`).all();
      rowsRead=rows.length;
      // Match the existing row() semantics if a legacy view presents more
      // than one row for a note. Do not silently choose a different membership.
      const duplicate=rows.some((row,i)=>i>0&&rows[i-1].note_id===row.note_id);
      if(duplicate){for(const {note_id} of this.db.prepare('SELECT note_id FROM note_catalog ORDER BY note_id').all())this.searchMetadata(this.row(note_id));}
      else{
        const tags=new Map();
        for(const tag of this.db.prepare(`SELECT m.note_id,t.label FROM note_effective_tag_memberships m JOIN note_tags t USING(tag_id)
          JOIN note_catalog n ON n.note_id=m.note_id ORDER BY m.note_id,t.search_value`).all()){
          if(!tags.has(tag.note_id))tags.set(tag.note_id,[]);tags.get(tag.note_id).push(tag);
        }
        for(const row of rows){
          requireId(row.note_id);
          const input={document_id:row.document_id,collection_id:row.collection_id,binding:JSON.parse(row.binding_json),tags:tags.get(row.note_id)||[]};
          const header=row.header_revision==null?null:{documentId:row.document_id,revisionId:row.header_revision,title:row.header_title};
          const draft=row.base_revision_id==null?null:{document_id:row.document_id,base_revision_id:row.base_revision_id,working_revision:row.working_revision,content_sha256:row.draft_digest};
          this.searchMetadata(input,{header,draft,collection:row.collection_name||'',metadataRevision:row.metadata_revision??undefined});
        }
      }
      completed=epoch();
    });
    if(!outer)this.searchMetadataEpoch=completed;
    return {reused,rowsRead};
  }
  refreshDocument(id,options={}){const row=this.db.prepare('SELECT note_id FROM note_catalog WHERE document_id=?').get(id);return row?this.refresh(row.note_id,options):null;}
  query(input={},{identityOnly=false}={}){for(const key of Object.keys(input))if(!queryKeys.has(key))failure('UNKNOWN_NOTE_QUERY_FIELD');const where=[],args=[],view=input.view||'all',state=view==='archived'?'archived':view==='trash'?'trash':'active';where.push('n.lifecycle=?');args.push(state);
    if(view==='pinned')where.push('n.pinned=1');else if(view==='favorites')where.push('n.favorite=1');else if(view==='unfiled')where.push("((m.collection_id IS NULL OR NOT EXISTS(SELECT 1 FROM note_collections c WHERE c.collection_id=m.collection_id)) AND NOT EXISTS(SELECT 1 FROM domain_working_slots ds,json_each(ds.payload_json,'$.nodes') p JOIN note_collections c ON c.collection_id=json_extract(p.value,'$.parentId') WHERE ds.domain='notes' AND ds.state_id='user-structure' AND ds.slot_kind='COMMITTED' AND json_extract(p.value,'$.kind')='note-reference' AND json_extract(p.value,'$.archived')=0 AND json_extract(p.value,'$.noteId')=n.note_id AND COALESCE((SELECT active FROM note_organization_lifecycle l WHERE l.kind='collection' AND l.object_id=c.collection_id),1)=1))");else if(!['all','recent','archived','trash'].includes(view))failure('INVALID_NOTE_VIEW');
    if(input.collection){
      if(input.includeDescendants!==undefined&&!['true','false',true,false].includes(input.includeDescendants))failure('INVALID_DESCENDANT_SCOPE');
      const ids=input.includeDescendants===true||input.includeDescendants==='true'?this.db.prepare('WITH RECURSIVE branch(id) AS (SELECT collection_id FROM note_collections WHERE collection_id=? UNION SELECT c.collection_id FROM note_collections c JOIN branch b ON c.parent_id=b.id) SELECT id FROM branch').all(input.collection).map(r=>r.id):[input.collection];
      if(!ids.length)where.push('0');else{const marks=ids.map(()=>'?').join(',');where.push(`(m.collection_id IN(${marks}) OR EXISTS(SELECT 1 FROM user_organization_nodes u WHERE u.surface='notes' AND u.archived=0 AND u.note_id=n.note_id AND u.note_collection_id IN(${marks})))`);args.push(...ids,...ids);}
    }if(input.tag){where.push('EXISTS(SELECT 1 FROM note_effective_tag_memberships tm WHERE tm.note_id=n.note_id AND tm.tag_id=?)');args.push(input.tag);}
    if(input.collection&&!this.organizationActive('collection',input.collection))where.push('0');
    let ftsMatch=null,searchPreparation=null;
    if(String(input.q||'').trim()){const words=String(input.q).normalize('NFC').match(/[\p{L}\p{N}\p{M}]+/gu)||[];if(!words.length)where.push('0');else{searchPreparation=this.prepareSearchMetadata();ftsMatch=JSON.stringify(this.provider.searchIndex.searchWords(words,{notes:true}));where.push("n.document_id IN(SELECT json_extract(value,'$.document_id') FROM json_each(?))");args.push(ftsMatch);}}
    let contextSeed=null;
    const bindings={surface:'$.domain.surfaceId',domain:'$.domain.kind',ku:'$.source.documentId',source:'$.source.documentId',object:'$.source.objectId',block:'$.source.blockId',bindingType:'$.availability.state'},requested=Object.entries(bindings).filter(([key])=>input[key]);
    if(requested.length){
      const primary=requested.map(()=> 'json_extract(n.binding_json,?)=?').join(' AND '),primaryArgs=requested.flatMap(([key,path])=>[path,input[key]]),linked=[],linkArgs=[];
      for(const [key] of requested){const field={surface:'surface_id',domain:'domain_kind',ku:'document_id',source:'document_id',object:'object_id',block:'block_id'}[key];if(key==='bindingType'){linked.push(input[key]==='available'?'1':'0');continue;}if(['ku','source'].includes(key)&&input.surface){linked.push('(l.document_id=? OR l.document_id IS NULL)');linkArgs.push(input[key]);}else if(key==='block'||key==='object'&&input.surface){linked.push('(l.'+field+'=? OR l.'+field+' IS NULL)');linkArgs.push(input[key]);}else{linked.push('l.'+field+'=?');linkArgs.push(input[key]);}}
      // Resolve current authored objects through the same codec/projection as the
      // picker. SQL json_tree over a record pool cannot establish object identity.
      const projected=new Map(),staleTargets=[];
      for(const row of this.db.prepare("SELECT l.link_id,l.surface_id,l.state_id,l.object_id FROM note_context_links l WHERE l.active=1 AND l.object_id IS NOT NULL AND "+linked.join(' AND ')).all(...linkArgs)){
        const key=JSON.stringify([row.surface_id,row.state_id]);
        if(!projected.has(key)){
          try{projected.set(key,this.contextObjectIndex(row.surface_id,row.state_id)?.ids||null);}
          catch{projected.set(key,null);}
        }
        if(!projected.get(key)?.has(row.object_id))staleTargets.push(row.link_id);
      }
      // Index rows bind ordinary targets to the exact committed head. For a
      // legacy or missing index, open via the provider's exact body reader.
      const targetRows=this.db.prepare(`SELECT l.link_id,l.document_id,l.block_id,d.current_revision_id,h.revision_id AS indexed_revision,f.fragment_key
        FROM note_context_links l LEFT JOIN structured_documents d ON d.document_id=l.document_id
        LEFT JOIN structured_fragment_heads h ON h.document_id=d.document_id AND h.scope='committed' AND h.revision_id=d.current_revision_id
        LEFT JOIN structured_fragment_rows f ON f.document_id=h.document_id AND f.scope=h.scope AND f.fragment_key=json_array('block',l.block_id)
        WHERE l.active=1 AND l.block_id IS NOT NULL AND `+linked.join(' AND ')).all(...linkArgs);
      const fallback=new Map();
      for(const row of targetRows){
        if(row.indexed_revision!=null){if(!row.fragment_key)staleTargets.push(row.link_id);continue;}
        if(!row.current_revision_id){staleTargets.push(row.link_id);continue;}
        if(!fallback.has(row.document_id)){
          const document=this.provider.readCommitted(row.document_id)?.document,ids=new Set();
          if(document)STRUCTURED_TREE_KERNEL.walk(document.blocks,block=>ids.add(block.id));
          fallback.set(row.document_id,ids);
        }
        if(!fallback.get(row.document_id).has(row.block_id))staleTargets.push(row.link_id);
      }
      linkArgs.unshift(JSON.stringify(staleTargets));
      const liveTarget=`l.link_id NOT IN(SELECT value FROM json_each(?)) AND (l.state_id IS NULL OR EXISTS(SELECT 1 FROM domain_working_slots cs WHERE cs.domain=l.surface_id AND cs.state_id=l.state_id AND cs.slot_kind='COMMITTED'))`;
      const applicable=this.db.prepare(`WITH RECURSIVE inherited(id,target) AS (
        SELECT l.collection_id,json_array(l.surface_id,l.document_id,l.state_id,l.object_id,l.block_id)
        FROM note_context_links l JOIN note_collections c ON c.collection_id=l.collection_id
        WHERE l.active=1 AND COALESCE((SELECT active FROM note_organization_lifecycle ol WHERE ol.kind='collection' AND ol.object_id=c.collection_id),1)=1 AND ${liveTarget} AND ${linked.join(' AND ')}
        UNION
        SELECT c.collection_id,p.target FROM note_collections c JOIN inherited p ON c.parent_id=p.id
        LEFT JOIN note_collection_context_policy policy USING(collection_id)
        WHERE COALESCE((SELECT active FROM note_organization_lifecycle ol WHERE ol.kind='collection' AND ol.object_id=c.collection_id),1)=1
          AND COALESCE(policy.mode,'inherit')<>'override'
          AND NOT EXISTS(SELECT 1 FROM json_each(policy.exclusions_json) excluded WHERE json(excluded.value)=p.target)
      ) SELECT DISTINCT id FROM inherited`).all(...linkArgs).map(row=>row.id);
      contextSeed=JSON.stringify(applicable);
      const extra=`EXISTS(SELECT 1 FROM note_context_links l WHERE l.active=1 AND l.note_id=n.note_id AND ${liveTarget} AND ${linked.join(' AND ')})`;
      where.push(`((${primary}) OR ${extra} OR m.collection_id IN(SELECT value FROM json_each(?)) OR EXISTS(
        SELECT 1 FROM user_organization_nodes u WHERE u.surface='notes' AND u.note_id=n.note_id AND u.archived=0 AND u.note_collection_id IN(SELECT value FROM json_each(?))))`);
      args.push(...primaryArgs,...linkArgs,contextSeed,contextSeed);
    }
    for(const [key,field,op] of [['createdAfter','created_at','>='],['createdBefore','created_at','<='],['updatedAfter','updated_at','>='],['updatedBefore','updated_at','<=']])if(input[key]){if(!Number.isFinite(Date.parse(input[key])))failure('INVALID_DATE_FILTER');where.push(`n.${field}${op}?`);args.push(new Date(/^\d{4}-\d{2}-\d{2}$/.test(input[key])&&/Before$/.test(key)?input[key]+'T23:59:59.999Z':input[key]).toISOString());}
    const sorts={modified:'n.updated_at DESC,n.note_id',created:'n.created_at DESC,n.note_id',title:'n.title_search,n.note_id',source:"json_extract(n.binding_json,'$.source.documentId'),n.note_id",manual:'COALESCE(m.manual_order,0),n.note_id',relevance:'n.title_search,n.updated_at DESC,n.note_id'};
    const sort=input.sort||(view==='recent'?'modified':'modified');if(!sorts[sort])failure('INVALID_NOTE_SORT');if(input.group&&!['none','collection','ku','source','surface','domain','period'].includes(input.group))failure('INVALID_NOTE_GROUP');
    const boundedWindow=(value,fallback,{min,max})=>{
      if(value===undefined)return fallback;
      if(!(typeof value==='number'&&Number.isSafeInteger(value))&&!(typeof value==='string'&&/^(0|[1-9]\d*)$/.test(value)))failure('INVALID_QUERY_WINDOW');
      const parsed=Number(value);if(!Number.isSafeInteger(parsed)||parsed<min||parsed>max)failure('INVALID_QUERY_WINDOW');return parsed;
    };
    const limit=boundedWindow(input.limit,50,{min:1,max:100}),offset=boundedWindow(input.offset,0,{min:0,max:Number.MAX_SAFE_INTEGER});
    const groupSort={collection:"COALESCE(m.collection_id,''),",ku:"COALESCE(json_extract(n.binding_json,'$.source.documentId'),''),",source:"COALESCE(json_extract(n.binding_json,'$.source.documentId'),''),",surface:"COALESCE(json_extract(n.binding_json,'$.domain.surfaceId'),''),",domain:"COALESCE(json_extract(n.binding_json,'$.domain.kind'),''),",period:"substr(n.updated_at,1,7),"}[input.group]||'';
    const base=`FROM note_catalog n LEFT JOIN note_effective_collection_membership m USING(note_id) WHERE ${where.join(' AND ')}`;
    const total=Number(this.db.prepare('SELECT count(*) AS n '+base).get(...args).n);
    const activeCollection="COALESCE((SELECT active FROM note_organization_lifecycle ol WHERE ol.kind='collection' AND ol.object_id=c.collection_id),1)=1";
    let contextCollections;
    if(contextSeed){
      const linked=this.db.prepare('SELECT c.* FROM note_collections c WHERE c.collection_id IN(SELECT value FROM json_each(?))').all(contextSeed);
      const homes=this.db.prepare('SELECT DISTINCT c.* FROM note_collections c WHERE '+activeCollection+' AND c.collection_id IN(SELECT m.collection_id '+base+' AND m.collection_id IS NOT NULL)').all(...args);
      contextCollections=[...new Map([...linked,...homes].map(row=>[row.collection_id,row])).values()].sort((a,b)=>a.manual_order-b.manual_order||a.name.localeCompare(b.name));
    }else contextCollections=this.db.prepare('SELECT c.* FROM note_collections c WHERE '+activeCollection+' ORDER BY c.manual_order,c.name,c.collection_id').all();

    // Scores come from the exact matching snapshot, with all existing facets.
    const ranked=sort==='relevance'&&ftsMatch!==null;
    const joins=ranked?" LEFT JOIN (SELECT json_extract(value,'$.document_id') AS document_id,json_extract(value,'$.score') AS score FROM json_each(?)) sr ON sr.document_id=n.document_id":'';
    const order=ranked?'sr.score,n.updated_at DESC,n.note_id':sort==='relevance'?sorts.modified:sorts[sort];
    const ids=this.db.prepare('SELECT n.note_id FROM note_catalog n LEFT JOIN note_effective_collection_membership m USING(note_id)'+joins+' WHERE '+where.join(' AND ')+' ORDER BY '+groupSort+order+(identityOnly?'':' LIMIT ? OFFSET ?')).all(...(ranked?[ftsMatch]:[]),...args,...(identityOnly?[]:[limit,offset]));
    if(identityOnly)return {ok:true,ids:ids.map(row=>row.note_id),total};
    const integrityIssues=[];
    const rows=ids.map(r=>{const row=this.row(r.note_id),pointer=this.provider.documentRevisionState(row.document_id);let contentState='NOT_HYDRATED';
      // This endpoint enumerates metadata, never claims a body digest check.
      // Exact/open retains readCommitted's full identity and hash verification.
      if(pointer.state!=='COMMITTED'){
        contentState='RECOVERY_REQUIRED';integrityIssues.push({noteId:row.note_id,documentId:row.document_id,currentRevisionId:pointer.currentRevision||null,code:pointer.state==='BROKEN_CURRENT_REVISION'?'DOCUMENT_REVISION_INTEGRITY_FAILURE':'NOTE_CONTENT_MISSING'});
      }
      let presentation=null;
      if(input.collection){const placement=this.db.prepare("SELECT node_id,payload_json FROM user_organization_nodes WHERE surface='notes' AND note_id=? AND note_collection_id=? AND archived=0 ORDER BY sequence LIMIT 1").get(row.note_id,input.collection);if(placement){const p=JSON.parse(placement.payload_json);presentation={placementId:placement.node_id,kind:p.placementMode==='link'?'link':p.placementMode==='standalone'?'standalone':'mirror',displayLabel:!p.placementMode||p.placementMode==='mirror'?p.displayLabel||row.title:row.title};}}
      if(!presentation&&input.surface){const links=this.contextLinks({kind:'note',id:row.note_id}).links.filter(l=>l.surface_id===input.surface&&(!(input.ku||input.source)||!l.document_id||l.document_id===(input.ku||input.source))&&(!input.object||!l.object_id||l.object_id===input.object)&&(!input.block||!l.block_id||l.block_id===input.block)).sort((a,b)=>Number(!!b.block_id)-Number(!!a.block_id)||Number(!!b.document_id)-Number(!!a.document_id));const link=links.find(l=>JSON.parse(l.provenance_json).placementMode==='mirror')||links[0];if(link){const p=JSON.parse(link.provenance_json);presentation={placementId:'context:'+link.link_id,kind:p.placementMode==='mirror'?'mirror':'link',displayLabel:p.placementMode==='mirror'?p.displayLabel||row.title:row.title};}}
      return {...row,...(presentation?{presentation}:{}),contentState,collectionState:row.collection_id&&!this.db.prepare('SELECT 1 FROM note_collections WHERE collection_id=?').get(row.collection_id)?'ORPHANED_COLLECTION_REFERENCE':'CURRENT',searchSourceClass:contentState==='RECOVERY_REQUIRED'?'METADATA_ONLY_RECOVERY_REQUIRED':row.storage_state==='draft'?'WORKING_DRAFT_SEARCH':'COMMITTED_SEARCH',committedRevision:this.provider.currentRevision(row.document_id),notesProjection:contentState==='RECOVERY_REQUIRED'?'RECOVERY_REQUIRED':this.db.prepare('SELECT status FROM note_projection_reconciliation WHERE document_id=?').get(row.document_id)?.status||'CURRENT'};});
    return {ok:true,state:integrityIssues.length?'PARTIAL':total?'READY':'EMPTY',total,offset,limit,rows,contextCollections,integrityIssues,...(searchPreparation?{searchPreparation}:{}),integrityScope:'CATALOG_POINTERS_ONLY_CONTENT_VERIFIED_ON_OPEN',group:input.group||'none',sort};}
  organization(){const collectionRows=this.db.prepare("SELECT c.*,(SELECT count(*) FROM note_catalog n LEFT JOIN note_effective_collection_membership m USING(note_id) WHERE n.lifecycle='active' AND (m.collection_id=c.collection_id OR EXISTS(SELECT 1 FROM user_organization_nodes placement WHERE placement.surface='notes' AND placement.kind='note-reference' AND placement.archived=0 AND placement.note_id=n.note_id AND placement.note_collection_id=c.collection_id))) AS note_count FROM note_collections c WHERE COALESCE((SELECT active FROM note_organization_lifecycle l WHERE l.kind='collection' AND l.object_id=c.collection_id),1)=1 ORDER BY manual_order,name,collection_id").all(),children=new Map();for(const row of collectionRows){const provenance=this.db.prepare("SELECT after_json FROM note_organization_events WHERE kind='collection' AND object_id=? AND action='TRANSFER_COPY_MODE' ORDER BY created_at DESC LIMIT 1").get(row.collection_id);if(provenance){const copy=JSON.parse(provenance.after_json);row.duplicatedFrom=copy.sourceId;row.copyMode=copy.mode;}const key=row.parent_id||null;if(!children.has(key))children.set(key,[]);children.get(key).push(row);}const collections=[],knownIds=new Set(collectionRows.map(row=>row.collection_id)),roots=collectionRows.filter(row=>!row.parent_id||!knownIds.has(row.parent_id)).map(row=>({...row,...(row.parent_id&&!knownIds.has(row.parent_id)?{orphanState:'MISSING_PARENT__REPAIRABLE'}:{})})),pending=[...roots].reverse(),seen=new Set();while(pending.length){const row=pending.pop();if(seen.has(row.collection_id))failure('COLLECTION_HIERARCHY_INVALID');seen.add(row.collection_id);collections.push(row);pending.push(...[...(children.get(row.collection_id)||[])].reverse());}if(collections.length!==collectionRows.length)failure('COLLECTION_HIERARCHY_INVALID');return {ok:true,collections,archived:this.archivedOrganization(),tags:this.db.prepare("SELECT t.*,(SELECT count(*) FROM note_effective_tag_memberships m JOIN note_catalog n USING(note_id) WHERE m.tag_id=t.tag_id AND n.lifecycle='active') AS note_count FROM note_tags t WHERE COALESCE((SELECT active FROM note_organization_lifecycle l WHERE l.kind='tag' AND l.object_id=t.tag_id),1)=1 ORDER BY manual_order,search_value,tag_id").all(),smartViews:this.db.prepare("SELECT * FROM note_smart_views v WHERE COALESCE((SELECT active FROM note_organization_lifecycle l WHERE l.kind='view' AND l.object_id=v.view_id),1)=1 ORDER BY manual_order,name,view_id").all().map(row=>({...row,query:JSON.parse(row.query_json)}))};}
  collection({id=randomUUID(),name,parentId=null,order=0,expectedVersion=null}){requireId(id);if(!Number.isSafeInteger(order)||order<0)failure('COLLECTION_ORDER_INVALID');if(!String(name||'').trim())failure('COLLECTION_NAME_REQUIRED');return this.db.transaction(()=>{const current=this.db.prepare('SELECT * FROM note_collections WHERE collection_id=?').get(id);if(current&&current.version!==expectedVersion)failure('COLLECTION_CONFLICT');let next=parentId,visited=new Set([id]);while(next){if(visited.has(next))failure('COLLECTION_CYCLE');visited.add(next);const row=this.db.prepare('SELECT parent_id FROM note_collections WHERE collection_id=?').get(requireId(next));if(!row||!this.organizationActive('collection',next))failure('COLLECTION_NOT_FOUND');next=row.parent_id;}this.db.prepare('INSERT INTO note_collections(collection_id,parent_id,name,manual_order,version) VALUES(?,?,?,?,1) ON CONFLICT(collection_id) DO UPDATE SET parent_id=excluded.parent_id,name=excluded.name,manual_order=excluded.manual_order,version=note_collections.version+1').run(id,parentId,String(name).trim(),Number(order)||0);for(const row of this.db.prepare('SELECT note_id FROM note_effective_collection_membership WHERE collection_id=?').all(id))this.refresh(row.note_id);return {ok:true,persisted:true,collection:this.db.prepare('SELECT * FROM note_collections WHERE collection_id=?').get(id)};});}
  deleteCollection({id,expectedVersion,confirmed=false}){if(!confirmed)failure('COLLECTION_DELETE_CONFIRMATION_REQUIRED');return this.db.transaction(()=>{const current=this.db.prepare('SELECT * FROM note_collections WHERE collection_id=?').get(requireId(id));if(!current||!this.organizationActive('collection',id))failure('COLLECTION_NOT_FOUND');if(current.version!==expectedVersion)failure('COLLECTION_CONFLICT');const affected=this.db.prepare('SELECT note_id,collection_id,manual_order FROM note_effective_collection_membership WHERE collection_id=?').all(id);this.organizationArchive('collection',id,current);this.db.prepare('UPDATE note_collections SET version=version+1 WHERE collection_id=?').run(id);this.db.prepare('UPDATE note_collections SET parent_id=?,version=version+1 WHERE parent_id=?').run(current.parent_id,id);for(const row of affected){this.assignCollection(row.note_id,null,0,row);this.db.prepare('UPDATE note_catalog SET version=version+1,updated_at=? WHERE note_id=?').run(now(),row.note_id);this.refresh(row.note_id);}return {ok:true,persisted:true,archived:true,recordsRetained:true,notesDeleted:false,childrenPreserved:true};});}
  tag({id=randomUUID(),label,expectedLabel=null,expectedVersion=null,action='rename',confirmed=false,order=undefined}){return this.db.transaction(()=>{
    requireId(id);if(!['create','rename','order','delete'].includes(action))failure('UNKNOWN_TAG_ACTION');
    const current=this.db.prepare('SELECT * FROM note_tags WHERE tag_id=?').get(id);
    if(action==='create'&&current)failure('TAG_ID_ALREADY_EXISTS');if(action!=='create'&&!current)failure('TAG_NOT_FOUND');
    if(current&&(current.version!==expectedVersion||current.label!==expectedLabel))failure('TAG_CONFLICT');
    const nextOrder=order===undefined?current?.manual_order||0:order;if(!Number.isSafeInteger(nextOrder)||nextOrder<0)failure('TAG_ORDER_INVALID');
    const notes=current?this.db.prepare('SELECT note_id FROM note_effective_tag_memberships WHERE tag_id=?').all(id):[];
    if(action==='delete'){if(!confirmed)failure('TAG_DELETE_CONFIRMATION_REQUIRED');for(const row of notes)this.assignTag(row.note_id,id,false);this.organizationArchive('tag',id,current);this.db.prepare('UPDATE note_tags SET version=version+1 WHERE tag_id=?').run(id);}
    else{const nextLabel=action==='order'?current.label:String(label||'').trim(),search=norm(nextLabel);if(!search)failure('INVALID_TAG');if(this.db.prepare('SELECT 1 FROM note_tags WHERE search_value=? AND tag_id<>?').get(search,id))failure('TAG_NAME_ALREADY_EXISTS');
      if(current)this.db.prepare('UPDATE note_tags SET label=?,search_value=?,manual_order=?,version=version+1 WHERE tag_id=?').run(nextLabel,search,nextOrder,id);
      else this.db.prepare('INSERT INTO note_tags(tag_id,label,search_value,manual_order) VALUES(?,?,?,?)').run(id,nextLabel,search,nextOrder);
    }
    for(const row of notes){this.db.prepare('UPDATE note_catalog SET version=version+1,updated_at=? WHERE note_id=?').run(now(),row.note_id);this.refresh(row.note_id);}
    return {ok:true,persisted:true,notesDeleted:false,tag:this.db.prepare('SELECT * FROM note_tags WHERE tag_id=?').get(id)||null};
  });}
  deleteSmartView({id,expectedVersion}){return this.db.transaction(()=>{const current=this.db.prepare('SELECT * FROM note_smart_views WHERE view_id=?').get(requireId(id));if(!current||!this.organizationActive('view',id))failure('VIEW_NOT_FOUND');if(current.version!==expectedVersion)failure('VIEW_CONFLICT');this.organizationArchive('view',id,current);this.db.prepare('UPDATE note_smart_views SET version=version+1 WHERE view_id=?').run(id);return {ok:true,persisted:true,archived:true,recordsRetained:true,notesDeleted:false};});}
  smartView({id=randomUUID(),name,query,expectedVersion=null,order=undefined}){requireId(id);if(!String(name||'').trim())failure('VIEW_NAME_REQUIRED');this.query({...query,limit:1,offset:0});return this.db.transaction(()=>{const current=this.db.prepare('SELECT version,manual_order FROM note_smart_views WHERE view_id=?').get(id);if(current&&current.version!==expectedVersion)failure('VIEW_CONFLICT');const nextOrder=order===undefined?current?.manual_order||0:order;if(!Number.isSafeInteger(nextOrder)||nextOrder<0)failure('VIEW_ORDER_INVALID');this.db.prepare('INSERT INTO note_smart_views(view_id,name,query_json,manual_order) VALUES(?,?,?,?) ON CONFLICT(view_id) DO UPDATE SET name=excluded.name,query_json=excluded.query_json,manual_order=excluded.manual_order,version=note_smart_views.version+1').run(id,String(name).trim(),canonicalJson(query),nextOrder);return {ok:true,persisted:true,id};});}
  bulk({notes,action,value}){if(!Array.isArray(notes)||!notes.length)failure('NOTE_SELECTION_REQUIRED');if(new Set(notes.map(n=>n.noteId)).size!==notes.length)failure('DUPLICATE_NOTE_SELECTION');return this.db.transaction(()=>{
    const rows=notes.map(ref=>{const row=this.row(ref.noteId);if(row.version!==ref.version)failure('NOTE_METADATA_CONFLICT');return row;});
    if(action==='move'&&value&&(!this.db.prepare('SELECT 1 FROM note_collections WHERE collection_id=?').get(value)||!this.organizationActive('collection',value)))failure('COLLECTION_NOT_FOUND');
    if(!['move','order','pin','favorite','archive','trash','restore','add-tags','remove-tags'].includes(action))failure('UNKNOWN_NOTE_ACTION');
    for(const row of rows){if(action==='move'){this.assignCollection(row.note_id,value||null,0);}
      else if(action==='order'){if(!Number.isSafeInteger(value)||value<0)failure('NOTE_COLLECTION_ORDER_REQUIRED');this.assignCollection(row.note_id,row.collection_id,value);}
      else if(action==='add-tags'||action==='remove-tags'){if(!Array.isArray(value))failure('INVALID_TAGS');for(const label of value){const search=norm(label);if(!search)failure('INVALID_TAG');let tag=this.db.prepare('SELECT tag_id FROM note_tags WHERE search_value=?').get(search);if(!tag&&action==='add-tags'){tag={tag_id:randomUUID()};this.db.prepare('INSERT INTO note_tags(tag_id,label,search_value) VALUES(?,?,?)').run(tag.tag_id,String(label).trim(),search);}if(tag){if(action==='add-tags'){if(!this.organizationActive('tag',tag.tag_id))failure('TAG_ARCHIVED_RESTORE_REQUIRED');this.db.prepare('INSERT OR IGNORE INTO note_tag_memberships(note_id,tag_id) VALUES(?,?)').run(row.note_id,tag.tag_id);}this.assignTag(row.note_id,tag.tag_id,action==='add-tags');}}}
      else if(action==='pin'||action==='favorite')this.db.prepare(`UPDATE note_catalog SET ${action==='pin'?'pinned':'favorite'}=? WHERE note_id=?`).run(value?1:0,row.note_id);
      else this.db.prepare('UPDATE note_catalog SET lifecycle=? WHERE note_id=?').run(action==='archive'?'archived':action==='trash'?'trash':'active',row.note_id);
      this.db.prepare('UPDATE note_catalog SET version=version+1,updated_at=? WHERE note_id=?').run(now(),row.note_id);this.refresh(row.note_id);
    }return {ok:true,persisted:true,notes:rows.map(r=>this.row(r.note_id))};});}
  relation({noteId,relatedId}){this.row(noteId);this.row(relatedId);if(noteId===relatedId)failure('SELF_RELATION');this.db.prepare('INSERT OR IGNORE INTO note_relations(note_id,related_id,kind,provenance_json) VALUES(?,?,?,?)').run(noteId,relatedId,'RELATED_TO',canonicalJson({createdAt:now()}));return {ok:true,persisted:true};}
  rebind({noteId,binding,expectedVersion}){return this.db.transaction(()=>{const row=this.row(noteId);if(row.version!==expectedVersion)failure('NOTE_METADATA_CONFLICT');binding=validatedBinding(noteId,binding);
    if(binding.source?.documentId){
      const target=this.db.prepare('SELECT source_kind,provenance_json FROM structured_documents WHERE document_id=?').get(binding.source.documentId);
      if(!target)failure('NOTE_SOURCE_TARGET_NOT_FOUND');
      const provenance=JSON.parse(target.provenance_json||'{}');
      if(![target.source_kind,provenance.surface,provenance.domainKind].includes(binding.domain.surfaceId))failure('NOTE_SOURCE_TARGET_DOMAIN_MISMATCH');
      if(binding.source.blockId){const content=this.provider.readCommitted(binding.source.documentId);if(!content||!STRUCTURED_TREE_KERNEL.containsId({children:content.document.blocks},binding.source.blockId))failure('NOTE_SOURCE_BLOCK_NOT_FOUND');}
    }
    this.db.prepare('UPDATE note_catalog SET binding_json=?,version=version+1 WHERE note_id=?').run(canonicalJson(binding),noteId);return {ok:true,persisted:true,note:this.refresh(noteId)};});}
  // A draft witness is part of the plan, never a permission to overwrite a newer edit.
  operationDraftWitness(row){return row.workingDraft?{draftRevision:row.workingDraft.working_revision,draftDigest:row.workingDraft.content_sha256}:{};}
  settleOperationDraft(id,expected){
    const row=this.exact(id),draft=row.workingDraft;
    if(!draft||draft.working_revision!==expected.draftRevision||draft.content_sha256!==expected.draftDigest)failure('NOTE_OPERATION_DRAFT_CONFLICT');
    const requestId='note-operation-draft-'+sha256(canonicalJson([row.note.document_id,row.revisionId,draft.working_revision,draft.content_sha256]));
    const saved=this.provider.saveStructuredDocument(draft.document,{expectedRevision:row.revisionId,requestId,workingRevision:draft.working_revision,reason:'notes.operation-draft'});
    if(!saved.ok)failure(saved.code||'NOTE_OPERATION_DRAFT_SAVE_FAILED');
    this.refresh(id);const current=this.exact(id);
    if(current.workingDraft||current.revisionId!==saved.revision||current.digest!==saved.digest)failure('NOTE_OPERATION_DRAFT_READBACK_CONFLICT');
    return current;
  }
  mergePlan({destinationId,sourceIds}){if(!Array.isArray(sourceIds)||!sourceIds.length)failure('MERGE_SOURCES_REQUIRED');if(new Set(sourceIds).size!==sourceIds.length)failure('DUPLICATE_MERGE_SOURCE');if(sourceIds.includes(destinationId))failure('MERGE_DESTINATION_IS_SOURCE');const destination=this.exact(destinationId),sources=[...sourceIds].sort((a,b)=>a<b?-1:a>b?1:0).map(id=>this.exact(id));if([destination,...sources].some(x=>x.note.lifecycle!=='active'))failure('MERGE_REQUIRES_ACTIVE_NOTES');return {ok:true,destination:{noteId:destinationId,revisionId:destination.revisionId,digest:destination.digest,metadataVersion:destination.note.version,bindingDigest:sha256(canonicalJson(destination.note.binding)),...this.operationDraftWitness(destination)},sources:sources.map(s=>({noteId:s.note.note_id,revisionId:s.revisionId,digest:s.digest,metadataVersion:s.note.version,bindingDigest:sha256(canonicalJson(s.note.binding)),...this.operationDraftWitness(s)})),ordering:'NOTE_ID_CODEPOINT_ASCENDING'};}
  merge({plan,archiveSources=false,operationId}){
    if(!plan?.destination||!Array.isArray(plan.sources))failure('MERGE_PLAN_REQUIRED');
    return this.db.transaction(()=>{
      const op=this.operation('merge',operationId,{plan,archiveSources:Boolean(archiveSources)}),replay=this.operationReplay(op);
      if(replay)return replay;
      let current=this.mergePlan({destinationId:plan.destination.noteId,sourceIds:plan.sources.map(s=>s.noteId)});
      if(canonicalJson(current.destination)!==canonicalJson(plan.destination)||canonicalJson(current.sources)!==canonicalJson(plan.sources))failure('MERGE_SOURCE_REVISION_CONFLICT');
      const dirty=[current.destination,...current.sources].filter(ref=>ref.draftDigest!==undefined);for(const ref of dirty)this.settleOperationDraft(ref.noteId,ref);if(dirty.length)current=this.mergePlan({destinationId:plan.destination.noteId,sourceIds:plan.sources.map(s=>s.noteId)});
      const destination=this.exact(plan.destination.noteId),sources=current.sources.map(ref=>this.exact(ref.noteId)),blocks=cloneStructuredValue(destination.document.blocks),contexts=[];
      for(const source of sources){
        const ids=new Map();
        const transferred=reseedStructuredBlocks(source.document.blocks,sourceId=>{const id='merged-'+randomUUID();ids.set(sourceId,id);return id;});
        for(const block of transferred)blocks.push(block);
        STRUCTURED_TREE_KERNEL.walk(source.document.blocks,block=>contexts.push({destinationBlockId:ids.get(block.id),sourceBlockId:block.id,sourceNoteId:source.note.note_id,sourceRevisionId:source.revisionId,sourceDigest:source.digest,binding:source.note.binding}));
      }
      const document={...destination.document,blocks},mergeId=randomUUID();
      const result=this.provider.saveStructuredDocument(document,{expectedRevision:destination.revisionId,requestId:'note-merge-'+(operationId||mergeId),workingRevision:1,reason:'notes.merge'});
      if(!result.ok)failure(result.code);
      const provenance={mergeId,destinationNoteId:destination.note.note_id,destinationPriorRevision:destination.revisionId,destinationNewRevision:result.revision,sources:current.sources,sourceContexts:contexts,createdAt:now(),actor:null,archiveSources:Boolean(archiveSources),sourceLifecycle:sources.map(source=>({noteId:source.note.note_id,priorLifecycle:source.note.lifecycle,priorVersion:source.note.version,archiveVersion:source.note.version+1,mergeOwnedArchive:Boolean(archiveSources)})),ordering:current.ordering};
      this.db.prepare('INSERT INTO note_merge_provenance(merge_id,destination_id,provenance_json) VALUES(?,?,?)').run(mergeId,destination.note.note_id,canonicalJson(provenance));
      for(const source of sources)this.db.prepare('INSERT INTO note_relations(note_id,related_id,kind,provenance_json) VALUES(?,?,?,?) ON CONFLICT(note_id,related_id,kind) DO UPDATE SET provenance_json=excluded.provenance_json').run(destination.note.note_id,source.note.note_id,'MERGED_FROM',canonicalJson(provenance));
      if(archiveSources)this.bulk({notes:sources.map(s=>({noteId:s.note.note_id,version:s.note.version})),action:'archive'});
      this.refresh(destination.note.note_id);
      const receipt={ok:true,persisted:true,provenance,...this.exact(destination.note.note_id)};
      this.operationCommit(op,receipt);
      return receipt;
    });
  }
  duplicate({sourceId,noteId,expectedRevision,digest,operationId}){
    return this.db.transaction(()=>{
      const op=this.operation('duplicate',operationId,{sourceId,noteId:noteId??null,expectedRevision,digest}),replay=this.operationReplay(op);
      if(replay)return {...replay,persisted:true};
      const source=this.exact(sourceId);
      if(source.revisionId!==expectedRevision||source.digest!==digest)failure('DUPLICATE_SOURCE_REVISION_CONFLICT');
      const targetId=noteId||randomUUID();
      const document={...source.document,id:documentId(targetId),revision:'structured-note-content-r1',blocks:reseedStructuredBlocks(source.document.blocks,()=>'duplicate-'+randomUUID())};
      const result=this.create({noteId:targetId,document,binding:{...source.note.binding,noteId:targetId}});
      this.db.prepare('INSERT INTO note_relations(note_id,related_id,kind,provenance_json) VALUES(?,?,?,?)').run(targetId,sourceId,'DUPLICATED_FROM',canonicalJson({sourceNoteId:sourceId,sourceRevisionId:source.revisionId,sourceDigest:source.digest,createdAt:now()}));
      this.operationCommit(op,{...result,noteId:targetId});
      return result;
    });
  }
  restoreMerge({noteId,mergeId,expectedRevision}){return this.db.transaction(()=>{const row=this.db.prepare('SELECT provenance_json FROM note_merge_provenance WHERE merge_id=? AND destination_id=?').get(mergeId,noteId);if(!row)failure('MERGE_NOT_FOUND');const merge=JSON.parse(row.provenance_json);if(merge.undoReceipt)return {...merge.undoReceipt,idempotentReplay:true,...this.exact(noteId)};const current=this.exact(noteId);if(current.workingDraft||current.revisionId!==expectedRevision||current.revisionId!==merge.destinationNewRevision)failure('MERGE_UNDO_REVISION_CONFLICT');if(merge.archiveSources&&!merge.sourceLifecycle)failure('MERGE_LEGACY_LIFECYCLE_UNVERIFIED');const eligible=(merge.sourceLifecycle||[]).filter(x=>x.mergeOwnedArchive);for(const source of eligible){const note=this.row(source.noteId),content=this.exact(source.noteId),original=merge.sources.find(x=>x.noteId===source.noteId);if(content.workingDraft||content.revisionId!==original?.revisionId||content.digest!==original?.digest)failure('MERGE_UNDO_SOURCE_REVISION_CONFLICT');if(note.version!==source.archiveVersion||note.lifecycle!=='archived')failure('MERGE_UNDO_SOURCE_LIFECYCLE_CONFLICT');}const prior=this.provider.readRevision(current.note.document_id,merge.destinationPriorRevision);if(!prior)failure('MERGE_PRIOR_REVISION_MISSING');const result=this.provider.saveStructuredDocument(prior.document,{expectedRevision:current.revisionId,requestId:'merge-undo-'+mergeId,workingRevision:1,reason:'notes.merge.undo'});if(!result.ok)failure(result.code);for(const source of eligible){this.db.prepare('UPDATE note_catalog SET lifecycle=?,version=version+1,updated_at=? WHERE note_id=?').run(source.priorLifecycle,now(),source.noteId);this.refresh(source.noteId);}merge.reversedAt=now();merge.undoReceipt={ok:true,persisted:true,restoredMergeId:mergeId,revision:result.revision,sourceLifecycleRestored:eligible.map(x=>x.noteId)};this.db.prepare('UPDATE note_merge_provenance SET provenance_json=? WHERE merge_id=?').run(canonicalJson(merge),mergeId);this.db.prepare("UPDATE note_relations SET provenance_json=? WHERE note_id=? AND kind='MERGED_FROM' AND json_extract(provenance_json,'$.mergeId')=?").run(canonicalJson(merge),noteId,mergeId);this.refresh(noteId);return {...merge.undoReceipt,...this.exact(noteId)};});}
  // Explicit hard-purge of a positively identified TEST-OWNED, already trashed
  // fixture. User notes retain recoverable trash/restore semantics; a generic
  // user-facing permanent-delete workflow requires its own retention contract.
  deletePermanently({noteId,expectedVersion,confirmed=false,testRunId}={}){
    requireId(noteId);
    if(!confirmed)failure('NOTE_DELETE_CONFIRMATION_REQUIRED');
    if(typeof testRunId!=='string'||!/^[A-Za-z0-9-]{12,80}$/.test(testRunId)||!noteId.startsWith('cep-test-'+testRunId+'-'))failure('NOTE_TEST_OWNERSHIP_REQUIRED');
    return this.db.transaction(()=>{
      const note=this.row(noteId);
      if(note.version!==expectedVersion)failure('NOTE_METADATA_CONFLICT');
      if(note.lifecycle!=='trash')failure('NOTE_TRASH_BEFORE_PERMANENT_DELETE_REQUIRED');
      if(this.db.prepare('SELECT 1 FROM note_relations WHERE note_id=? OR related_id=? LIMIT 1').get(noteId,noteId))failure('NOTE_RELATED_RECORD_PRESERVATION_REQUIRED');
      if(this.db.prepare('SELECT 1 FROM note_merge_provenance WHERE destination_id=? LIMIT 1').get(noteId))failure('NOTE_MERGE_PROVENANCE_PRESERVATION_REQUIRED');
      if(this.db.prepare('SELECT 1 FROM note_context_links WHERE note_id=? OR document_id=? LIMIT 1').get(noteId,note.document_id))failure('NOTE_CONTEXT_REFERENCE_PRESERVATION_REQUIRED');
      if(this.db.prepare('SELECT 1 FROM user_organization_nodes WHERE note_id=? OR document_id=? LIMIT 1').get(noteId,note.document_id))failure('NOTE_ORGANIZATION_PLACEMENT_PRESERVATION_REQUIRED');
      const draft=this.provider.readDraft(note.document_id);
      if(draft?.dirty&&draft.content_sha256!==this.provider.readCommitted(note.document_id)?.digest)
        failure('NOTE_UNSAVED_DRAFT_PRESERVATION_REQUIRED');
      // Order matters for restrictive FK tables; ON DELETE CASCADE handles
      // structured revisions and remaining child relations inside one transaction.
      this.db.prepare('DELETE FROM note_collection_assignments WHERE note_id=?').run(noteId);
      this.db.prepare('DELETE FROM note_tag_assignment_state WHERE note_id=?').run(noteId);
      this.db.prepare('DELETE FROM note_metadata_fts WHERE note_id=?').run(noteId);
      const removed=this.db.prepare('DELETE FROM note_catalog WHERE note_id=? AND version=?').run(noteId,expectedVersion);
      if(removed.changes!==1)failure('NOTE_METADATA_CONFLICT');
      this.provider.searchIndex.clear(note.document_id);
      this.db.prepare('DELETE FROM structured_fts WHERE document_id=?').run(note.document_id);
      if(this.db.prepare('DELETE FROM structured_documents WHERE document_id=?').run(note.document_id).changes!==1)failure('NOTE_CONTENT_OWNERSHIP_CONFLICT');
      return {ok:true,persisted:true,permanentlyDeleted:true,testOwned:true,noteId,documentId:note.document_id};
    });
  }
  details(id){const row=this.row(id);return {ok:true,note:row,contextLinks:this.contextLinks({kind:'note',id}).links,relations:this.db.prepare('SELECT * FROM note_relations WHERE note_id=? OR related_id=?').all(id,id).map(r=>({...r,provenance:JSON.parse(r.provenance_json)})),merges:this.db.prepare('SELECT provenance_json FROM note_merge_provenance WHERE destination_id=?').all(id).map(r=>JSON.parse(r.provenance_json))};}
}
