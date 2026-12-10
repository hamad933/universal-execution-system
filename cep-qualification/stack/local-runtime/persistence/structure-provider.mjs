import {randomUUID} from 'node:crypto';
import {DomainWorkingStateProvider,ORGANIZATION_WRITE_AUTHORITY} from './domain-state-provider.mjs';
import {canonicalJson,sha256} from './sqlite-persistence-provider.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const surfaces=new Set(['library','learn','notes']);
const kinds={library:new Set(['folder','document','ku-reference']),learn:new Set(['journey','course','module','lesson','activity','library-resource','related-learning']),notes:new Set(['note-reference'])};
const key=value=>{if(typeof value!=='string'||!value.trim()||value.length>300)fail('STRUCTURE_ID_INVALID');return value;};
const stateId='user-structure';
/** Parent-first independently of the catalog's enumeration order. */
export function orderTransferCollections(collections,rootId){
 const byId=new Map(collections.map(c=>[c.id,c]));if(byId.size!==collections.length||!byId.has(rootId))fail('NOTE_TRANSFER_COLLECTION_SCOPE_INVALID');
 const done=new Set(),ordered=[];
 for(const first of [...collections].sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id))){
  if(done.has(first.id))continue;
  const chain=[],visiting=new Set();let current=first;
  while(!done.has(current.id)){
   if(visiting.has(current.id))fail('NOTE_TRANSFER_COLLECTION_CYCLE');
   visiting.add(current.id);chain.push(current);
   if(current.id===rootId)break;
   current=byId.get(current.parentId);
   if(!current)fail('NOTE_TRANSFER_COLLECTION_SCOPE_INVALID');
  }
  for(let index=chain.length-1;index>=0;index--){const collection=chain[index];done.add(collection.id);ordered.push(collection);}
 }
 return ordered;
}


/** Typed organization over the existing atomic, versioned SQLite slot owner.
 * Bodies, progress, canonical taxonomy and immutable publications stay with their owners.
 */
export class StructureOrganizationProvider {
 constructor(provider,notes){this.provider=provider;this.db=provider.connection;this.slots=new DomainWorkingStateProvider(provider);this.notes=notes;
  this.db.transaction(()=>{for(const surface of surfaces){const receipt=this.slots.read(this.identity(surface)),epoch=this.db.prepare('SELECT revision,digest FROM user_organization_epochs WHERE surface=?').get(surface);if(!epoch||epoch.revision!==receipt.revision||epoch.digest!==(receipt.digest||null))this.syncProjection(surface,receipt);}});
 }
 syncProjection(surface,receipt){
  this.db.prepare('DELETE FROM user_organization_links WHERE surface=?').run(surface);
  this.db.prepare('DELETE FROM user_organization_nodes WHERE surface=?').run(surface);
  const insert=this.db.prepare('INSERT INTO user_organization_nodes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  for(const [sequence,node] of (receipt.payload?.nodes||[]).entries()){const text=canonicalJson(node);insert.run(surface,node.id,surface==='notes'?null:node.parentId||null,surface==='notes'?node.parentId||null:null,node.kind,node.documentId||null,node.noteId||null,node.order,sequence,node.archived?1:0,text,sha256(text));}
  const insertLink=this.db.prepare('INSERT INTO user_organization_links VALUES(?,?,?,?,?,?,?,?,?)');
  for(const link of receipt.payload?.links||[]){const text=canonicalJson(link);insertLink.run(surface,link.id,surface==='notes'?null:link.sourceId,surface==='notes'?null:link.targetId,surface==='notes'?link.sourceId:null,surface==='notes'?link.targetId:null,link.kind,text,sha256(text));}
  this.db.prepare('INSERT INTO user_organization_epochs VALUES(?,?,?) ON CONFLICT(surface) DO UPDATE SET revision=excluded.revision,digest=excluded.digest').run(surface,receipt.revision,receipt.digest||null);
 }
 identity(surface){if(!surfaces.has(surface))fail('STRUCTURE_SURFACE_INVALID');return {domain:surface,stateId,slotKind:'COMMITTED'};}
 transferPlan({kind,id,placementId=null}){
  if(!['note','collection'].includes(kind))fail('NOTE_TRANSFER_SOURCE_KIND_INVALID');key(id);
  const contextual=typeof placementId==='string'&&placementId.startsWith('context:');const link=contextual&&kind==='note'?this.notes.contextLinks({kind:'note',id}).links.find(l=>'context:'+l.link_id===placementId):null;const sourcePlacement=contextual?(link?{...JSON.parse(link.provenance_json),id:placementId,noteId:id}:null):placementId?this.read('notes').nodes.find(n=>n.id===placementId&&!n.archived&&n.noteId===id):null;if(placementId&&(kind!=='note'||!sourcePlacement))fail('NOTE_TRANSFER_SOURCE_PLACEMENT_INVALID');
  const collections=this.notes.organization().collections,byId=new Map(collections.map(c=>[c.collection_id,c]));
  if(kind==='collection'&&!byId.has(id))fail('NOTE_TRANSFER_COLLECTION_NOT_FOUND');
  const branch=new Set();
  if(kind==='collection'){
   const children=new Map();
   for(const collection of collections){const siblings=children.get(collection.parent_id)||[];siblings.push(collection.collection_id);children.set(collection.parent_id,siblings);}
   const pending=[id];
   while(pending.length){const collectionId=pending.pop();if(branch.has(collectionId))continue;branch.add(collectionId);for(const child of children.get(collectionId)||[])pending.push(child);}
  }
  const members=kind==='note'?[{id:'note:'+id,noteId:id,parentId:null,order:0}]:this.db.prepare(`SELECT 'home:'||n.note_id AS id,n.note_id AS noteId,m.collection_id AS parentId,m.manual_order AS 'order'
    FROM note_catalog n JOIN note_effective_collection_membership m USING(note_id) WHERE n.lifecycle='active'`).all().filter(n=>branch.has(n.parentId));
  if(kind==='collection')for(const n of this.read('notes').nodes)if(!n.archived&&branch.has(n.parentId))members.push({id:n.id,noteId:n.noteId,parentId:n.parentId,order:n.order,displayLabel:n.displayLabel||''});
  if(sourcePlacement)Object.assign(members[0],{id:sourcePlacement.id,displayLabel:sourcePlacement.placementMode==='link'?'':sourcePlacement.displayLabel||''});
  members.sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
  const placements=new Map(this.read('notes').nodes.map(n=>[n.id,n]));
  for(const member of members){const p=sourcePlacement?.id===member.id?sourcePlacement:placements.get(member.id);member.placementMode=p?.placementMode||'original';member.explicitMode=member.placementMode==='link'?null:p?.copyMode||(p?.placementMode==='mirror'?'mirror':null)||(this.db.prepare("SELECT 1 FROM note_relations WHERE note_id=? AND kind='DUPLICATED_FROM'").get(member.noteId)?'standalone':null);}
  const content=[...new Set(members.map(n=>n.noteId))].map(noteId=>{const r=this.notes.exact(noteId);if(r.note.lifecycle!=='active')fail('NOTE_TRANSFER_SOURCE_INACTIVE');return {noteId,version:r.note.version,revision:r.revisionId,digest:r.digest,dirty:!!r.workingDraft,...this.notes.operationDraftWitness(r),title:r.note.title};});
  const plan={source:{kind,id,...(placementId?{placementId}:{})},collections:collections.filter(c=>branch.has(c.collection_id)).map(c=>{const mode=this.db.prepare("SELECT after_json FROM note_organization_events WHERE object_id=? AND action='TRANSFER_COPY_MODE' ORDER BY created_at DESC LIMIT 1").get(c.collection_id);return {id:c.collection_id,parentId:c.parent_id,name:c.name,version:c.version,order:c.manual_order,...(mode?{explicitMode:JSON.parse(mode.after_json).mode}:{})};}),members,content};
  return {ok:true,...plan,digest:sha256(canonicalJson(plan))};
 }
 transfer(input,nodes,links){
  const {source,targets,mode='mirror',intent='copy',overrides={}}=input;
  if(!source||!['copy','link'].includes(intent)||!['mirror','standalone'].includes(mode)||!Array.isArray(targets)||!targets.length)fail('NOTE_TRANSFER_INPUT_INVALID');
  let plan=this.transferPlan(source);if(plan.digest!==input.planDigest)fail('NOTE_TRANSFER_SOURCE_CONFLICT');const dirty=plan.content.filter(n=>n.dirty);for(const ref of dirty)this.notes.settleOperationDraft(ref.noteId,ref);if(dirty.length)plan=this.transferPlan(source);
  const allowed=new Set([...plan.collections.map(c=>c.id),...plan.members.map(n=>n.id)]);
  for(const [id,value] of Object.entries(overrides)){if(!allowed.has(id)||!['mirror','standalone'].includes(value))fail('NOTE_TRANSFER_OVERRIDE_INVALID');if(plan.members.some(m=>m.id===id&&m.placementMode==='link'))fail('NOTE_TRANSFER_LINK_OVERRIDE_INVALID');}
  const unique=new Set();
  for(const target of targets){
   let identity;
   if(target?.kind==='collection'){
    const id=key(target.id),collection=this.db.prepare('SELECT * FROM note_collections WHERE collection_id=?').get(id);
    if(!collection||!this.notes.organizationActive('collection',id))fail('NOTE_TRANSFER_DESTINATION_UNAVAILABLE');
    if(plan.collections.some(c=>c.id===id))fail('NOTE_TRANSFER_COLLECTION_SELF_TARGET');
    identity=['collection',id];
   }else if(target?.kind==='context'&&target.target){
    const {surface,documentId,stateId,objectId,blockId}=target.target;
    identity=['context',surface,documentId||null,stateId||null,objectId||null,blockId||null];
   }else fail('NOTE_TRANSFER_TARGET_KIND_INVALID');
   const destination=canonicalJson(identity);
   if(unique.has(destination))fail('NOTE_TRANSFER_DUPLICATE_TARGET');
   unique.add(destination);
  }
  const results=[],createdCollections=[];
  const place=(noteId,parentId,placementMode,displayLabel='',order=null,sourcePlacementId=null)=>{
   const note=this.notes.row(noteId),existing=!sourcePlacementId&&placementMode==='link'&&note.collection_id===parentId?{id:'home:'+noteId}:nodes.find(n=>!n.archived&&n.noteId===noteId&&n.parentId===parentId&&(n.placementMode||'mirror')===placementMode&&(!sourcePlacementId||n.sourcePlacementId===sourcePlacementId));
   if(existing)return {noteId,parentId,placementId:existing.id,existing:true};
   const id=randomUUID();nodes.push({id,parentId,kind:'note-reference',noteId,documentId:null,label:note.title||'Untitled',displayLabel,placementMode,...(placementMode!=='link'?{copyMode:placementMode}:{}),...(sourcePlacementId?{sourcePlacementId}:{}),order:order??nodes.filter(n=>n.parentId===parentId&&!n.archived).length,archived:false});return {noteId,parentId,placementId:id};
  };
  const duplicate=noteId=>{const r=plan.content.find(n=>n.noteId===noteId);return this.notes.duplicate({sourceId:noteId,noteId:randomUUID(),expectedRevision:r.revision,digest:r.digest}).note.note_id;};
  const associate=(kind,id,target)=>this.notes.contextLink({kind,id,expectedVersion:kind==='note'?this.notes.row(id).version:this.db.prepare('SELECT version FROM note_collections WHERE collection_id=?').get(id).version,operationId:randomUUID(),target:target.target,placementMode:intent==='copy'&&mode==='mirror'?'mirror':'link',...(kind==='note'&&intent==='copy'&&mode==='mirror'?{displayLabel:plan.members[0]?.displayLabel||''}:{})});
  for(const target of targets){
   if(source.kind==='note'){
    const noteId=intent==='copy'&&mode==='standalone'?duplicate(source.id):source.id;
    if(target.kind==='collection')results.push({...place(noteId,target.id,intent==='link'?'link':mode,intent==='copy'&&mode==='mirror'?plan.members[0]?.displayLabel||'':'',null,intent==='copy'&&mode==='mirror'?source.placementId||null:null),target});else results.push({noteId,target,context:associate('note',noteId,target)});
   }else if(intent==='link'){
    if(target.kind==='collection'){const existing=links.find(l=>l.sourceId===source.id&&l.targetId===target.id&&l.kind==='reference');if(!existing)links.push({id:randomUUID(),sourceId:source.id,targetId:target.id,kind:'reference'});results.push({collectionId:source.id,target,linked:true});}
    else results.push({collectionId:source.id,target,context:associate('collection',source.id,target)});
   }else{
    const mapped=new Map(),effective=new Map(),copies=new Map();
    for(const collection of orderTransferCollections(plan.collections,source.id)){const parentId=collection.id===source.id?(target.kind==='collection'?target.id:null):mapped.get(collection.parentId),selectedMode=overrides[collection.id]||collection.explicitMode||effective.get(collection.parentId)||mode,id=randomUUID();
     this.notes.collection({id,name:collection.name,parentId,order:collection.order});this.notes.organizationEvent('collection',id,'TRANSFER_COPY_MODE',{sourceId:collection.id},{mode:selectedMode,sourceId:collection.id});mapped.set(collection.id,id);effective.set(collection.id,selectedMode);createdCollections.push({id,sourceId:collection.id,mode:selectedMode,parentId});}
    for(const member of plan.members){const selectedMode=member.placementMode==='link'?'link':overrides[member.id]||member.explicitMode||effective.get(member.parentId)||mode;let noteId=member.noteId;if(selectedMode==='standalone'){if(!copies.has(noteId))copies.set(noteId,duplicate(noteId));noteId=copies.get(noteId);}results.push({...place(noteId,mapped.get(member.parentId),selectedMode,member.displayLabel||'',member.order,member.id),sourcePlacementId:member.id,target,mode:selectedMode});}
    const root=mapped.get(source.id);if(target.kind==='context')associate('collection',root,target);results.push({collectionId:root,sourceCollectionId:source.id,target});
   }
  }
  return {source,intent,mode,results,createdCollections,sourceDigest:input.planDigest,...(plan.digest!==input.planDigest?{settledSourceDigest:plan.digest}:{}),provenance:'EXPLICIT_SOURCE_AND_PER_DESTINATION_INDEPENDENT_COPY__CHILD_OVERRIDE_PRECEDENCE'};
 }
 read(surface){
  const receipt=this.slots.read(this.identity(surface));
  const nodes=this.db.prepare('SELECT payload_json,payload_digest FROM user_organization_nodes WHERE surface=? ORDER BY sequence').all(surface).map(row=>{if(sha256(row.payload_json)!==row.payload_digest)fail('STRUCTURE_PROJECTION_DIGEST_MISMATCH');return JSON.parse(row.payload_json);});
  const links=this.db.prepare('SELECT payload_json,payload_digest FROM user_organization_links WHERE surface=? ORDER BY link_id').all(surface).map(row=>{if(sha256(row.payload_json)!==row.payload_digest)fail('STRUCTURE_LINK_PROJECTION_DIGEST_MISMATCH');return JSON.parse(row.payload_json);});
  const all=surface==='notes'?[]:this.provider.listDocuments(),documents=all.filter(row=>surface==='learn'?row.source_kind==='learn':row.source_kind!=='cep-note'&&row.source_kind!=='notes'&&(row.source_kind==='library'||row.provenance?.surface==='library'||row.provenance?.domainKind==='library'));
  const references=new Set(nodes.map(n=>n.documentId));
  return {ok:true,surface,revision:receipt.revision,digest:receipt.digest||null,positionUndoAvailable:!!receipt.payload?.positionInverse,nodes,links,documents,referencedDocuments:all.filter(row=>references.has(row.document_id)),providerId:'StructureOrganizationProvider',storage:'SQLITE_INDEXED_REVISION_BOUND_PROJECTION',canonicalContentCopied:false};
 }
 validate(surface,nodes){
  if(!Array.isArray(nodes))fail('STRUCTURE_SIZE_INVALID');
  const map=new Map(),documents=new Map(),readDocument=this.db.prepare('SELECT source_kind,provenance_json FROM structured_documents WHERE document_id=?');
  const noteCollections=surface==='notes'?new Set(this.db.prepare('SELECT collection_id FROM note_collections').all().map(row=>row.collection_id)):null;
  const noteIds=new Set();
  for(const n of nodes){
   key(n.id);if(map.has(n.id))fail('STRUCTURE_ID_DUPLICATE');map.set(n.id,n);
   if(!kinds[surface].has(n.kind)||typeof n.label!=='string'||!n.label.trim()||!Number.isSafeInteger(n.order)||n.order<0||typeof n.archived!=='boolean')fail('STRUCTURE_NODE_INVALID');
   if(['description','objective'].some(field=>n[field]!==undefined&&(typeof n[field]!=='string')))fail('STRUCTURE_PROPERTIES_INVALID');
   if(n.kind==='folder'&&n.documentId)fail('STRUCTURE_FOLDER_CONTENT_FORBIDDEN');
   if(['document','ku-reference','lesson','activity','library-resource','related-learning'].includes(n.kind)){
    const documentId=key(n.documentId);if(!documents.has(documentId))documents.set(documentId,readDocument.get(documentId));const doc=documents.get(documentId);
    if(!doc)fail('STRUCTURE_DOCUMENT_NOT_FOUND');
    const p=JSON.parse(doc.provenance_json||'{}'),isLibrary=doc.source_kind==='library'||p.surface==='library'||p.domainKind==='library';
    if(surface==='library'&&!isLibrary||surface==='learn'&&['lesson','activity','related-learning'].includes(n.kind)&&doc.source_kind!=='learn'||n.kind==='library-resource'&&!isLibrary)fail('STRUCTURE_DOCUMENT_DOMAIN_MISMATCH');
   }
   if(surface==='notes'){
    const noteId=key(n.noteId);
    if(!noteIds.has(noteId)){if(!this.notes.row(noteId))fail('STRUCTURE_NOTE_COLLECTION_INVALID');noteIds.add(noteId);}
    if(!n.parentId||!noteCollections.has(n.parentId))fail('STRUCTURE_NOTE_COLLECTION_INVALID');
   }
  }
  if(surface!=='notes'){
   const verified=new Set();
   for(const node of nodes){
    const path=new Set();let child=node;
    while(child&&!verified.has(child.id)){
     if(path.has(child.id))fail('STRUCTURE_CYCLE');
     path.add(child.id);
     if(!child.parentId)break;
     const parent=map.get(child.parentId);
     if(!parent||parent.archived&&!child.archived)fail('STRUCTURE_PARENT_INVALID');
     const valid=surface==='library'?parent.kind==='folder':({journey:['course','module','lesson','activity','library-resource','related-learning'],course:['module','lesson','activity','library-resource','related-learning'],module:['module','lesson','activity','library-resource','related-learning'],lesson:['activity','library-resource','related-learning'],activity:['library-resource','related-learning']})[parent.kind]?.includes(child.kind);
     if(!valid)fail('STRUCTURE_PARENT_KIND_INVALID');
     child=parent;
    }
    for(const id of path)verified.add(id);
   }
  }
  const refs=new Set();for(const n of nodes.filter(n=>!n.archived&&n.kind==='note-reference')){const ref=canonicalJson([n.parentId,n.noteId,n.placementMode||'mirror',n.sourcePlacementId||null]);if(refs.has(ref))fail('STRUCTURE_PLACEMENT_DUPLICATE');refs.add(ref);}
 }
 validateLinks(surface,nodes,links){
  if(!Array.isArray(links))fail('STRUCTURE_LINK_SIZE_INVALID');
  const ids=new Set(),pairs=new Set(),allowed=surface==='learn'?['prerequisite','related-learning','resource']:surface==='notes'?['related-collection','reference']:['related','reference'];
  const byId=new Map(nodes.map(node=>[node.id,node])),targets=surface==='notes'?new Set(this.db.prepare('SELECT collection_id FROM note_collections').all().map(row=>row.collection_id)):byId;
  for(const link of links){key(link.id);key(link.sourceId);key(link.targetId);if(surface==='learn'){const source=byId.get(link.sourceId),target=byId.get(link.targetId);if(link.kind==='prerequisite'&&[source,target].some(node=>['library-resource','related-learning'].includes(node?.kind))||link.kind==='resource'&&target?.kind!=='library-resource')fail('STRUCTURE_LINK_KIND_TARGET_INVALID');}if(ids.has(link.id)||link.sourceId===link.targetId||!targets.has(link.sourceId)||!targets.has(link.targetId)||!allowed.includes(link.kind))fail('STRUCTURE_LINK_INVALID');ids.add(link.id);const pair=canonicalJson([link.sourceId,link.targetId,link.kind]);if(pairs.has(pair))fail('STRUCTURE_LINK_DUPLICATE');pairs.add(pair);}
  const prerequisites=links.filter(link=>link.kind==='prerequisite'),degrees=new Map(),next=new Map();
  for(const link of prerequisites){degrees.set(link.sourceId,degrees.get(link.sourceId)||0);degrees.set(link.targetId,(degrees.get(link.targetId)||0)+1);if(!next.has(link.sourceId))next.set(link.sourceId,[]);next.get(link.sourceId).push(link.targetId);}
  const ready=[...degrees].filter(([,degree])=>degree===0).map(([id])=>id);for(let i=0;i<ready.length;i++)for(const target of next.get(ready[i])||[]){degrees.set(target,degrees.get(target)-1);if(degrees.get(target)===0)ready.push(target);}if(ready.length!==degrees.size)fail('STRUCTURE_PREREQUISITE_CYCLE');
 }
 mutate(input){
  const {surface,expectedRevision,operationId,action}=input,t=this.identity(surface);key(operationId);
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)fail('STRUCTURE_EXPECTED_REVISION_REQUIRED');
  const requestDigest=sha256(canonicalJson(input));
  return this.db.transaction(()=>{
   const prior=this.slots.operation({...t,operationId});
   if(prior.found){const saved=this.slots.read({...t,storageRevision:prior.revision});if(saved.payload?.requestDigest!==requestDigest)fail('STRUCTURE_OPERATION_CONFLICT');return {...prior,...(saved.payload.transferReceipt?{transferReceipt:saved.payload.transferReceipt}:{}),idempotentReplay:true,current:this.read(surface)};}
   const current=this.slots.read(t);if(current.revision!==expectedRevision)fail('STRUCTURE_REVISION_CONFLICT');
   let nodes=structuredClone(current.payload?.nodes||[]),links=structuredClone(current.payload?.links||[]),transferReceipt=null;
   const positionSnapshot=()=>surface!=='notes'?[]:[...this.db.prepare("SELECT c.collection_id AS id,'collection' AS kind,c.parent_id AS parentId,c.manual_order AS ordering,c.version FROM note_collections c WHERE COALESCE((SELECT active FROM note_organization_lifecycle l WHERE l.kind='collection' AND l.object_id=c.collection_id),1)=1").all(),...this.db.prepare("SELECT n.note_id AS id,'note' AS kind,m.collection_id AS parentId,m.manual_order AS ordering,n.version FROM note_catalog n LEFT JOIN note_effective_collection_membership m USING(note_id) WHERE n.lifecycle='active'").all()];
   const positionTracked=surface==='notes'&&['position-notes','move','reorder-organization','reorder-note-placement','revert-position'].includes(action),positionsBefore=positionTracked?positionSnapshot():[],nodesBefore=positionTracked?structuredClone(nodes):null,linksBefore=positionTracked?structuredClone(links):null;
   const ids=input.ids||[input.id],chosen=()=>{const selected=nodes.filter(n=>ids.includes(n.id));if(!selected.length||selected.length!==new Set(ids).size)fail('STRUCTURE_SELECTION_INVALID');return selected;};
   if(action==='revert-position'&&surface==='notes'){
    if(input.historyRevision!==current.revision)fail('STRUCTURE_UNDO_SUPERSEDED');const history=current.payload?.positionInverse;if(!history)fail('STRUCTURE_POSITION_HISTORY_UNAVAILABLE');
    const actual=new Map(positionsBefore.map(row=>[row.kind+':'+row.id,row]));for(const row of history.after)if(canonicalJson(actual.get(row.kind+':'+row.id))!==canonicalJson(row))fail('STRUCTURE_OBJECT_VERSION_CONFLICT');
    const collections=history.before.filter(row=>row.kind==='collection'),pending=new Map(collections.map(row=>[row.id,row]));
    while(pending.size){let advanced=false;for(const [id,row] of pending){if(pending.has(row.parentId))continue;const c=this.db.prepare('SELECT * FROM note_collections WHERE collection_id=?').get(id);this.notes.collection({id,name:c.name,parentId:row.parentId,order:row.ordering,expectedVersion:c.version});pending.delete(id);advanced=true;}if(!advanced)fail('STRUCTURE_PARENT_CYCLE');}
    for(const row of history.before.filter(row=>row.kind==='note')){let note=this.notes.row(row.id);if((note.collection_id||null)!==(row.parentId||null)){this.notes.bulk({notes:[{noteId:row.id,version:note.version}],action:'move',value:row.parentId||null});note=this.notes.row(row.id);}if(note.manual_order!==row.ordering)this.notes.bulk({notes:[{noteId:row.id,version:note.version}],action:'order',value:row.ordering});}
    nodes=structuredClone(history.nodes);links=structuredClone(history.links);
   }else if(action==='transfer'&&surface==='notes'){
    transferReceipt=this.transfer(input,nodes,links);
   }else if(action==='create'){
    const n=input.node||{};nodes.push({id:n.id||randomUUID(),kind:n.kind,label:String(n.label||'').trim(),parentId:n.parentId||null,documentId:n.documentId||null,noteId:n.noteId||null,order:n.order??nodes.filter(x=>x.parentId===(n.parentId||null)).length,archived:false});
    if(input.beforeId||input.afterId||input.siblingIndex!==undefined){if(input.beforeId&&input.afterId)fail('STRUCTURE_POSITION_ANCHOR_INVALID');const created=nodes.at(-1),siblings=nodes.filter(row=>row!==created&&!row.archived&&row.parentId===created.parentId).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));let at=input.siblingIndex;if(input.beforeId||input.afterId){at=siblings.findIndex(row=>row.id===(input.beforeId||input.afterId));if(at>=0&&input.afterId)at++;}if(!Number.isSafeInteger(at)||at<0||at>siblings.length)fail('STRUCTURE_POSITION_ANCHOR_INVALID');siblings.splice(at,0,created);siblings.forEach((row,order)=>row.order=order);}
    if(surface==='notes'&&(!this.notes.organizationActive('collection',n.parentId)||this.notes.row(n.noteId).lifecycle!=='active'))fail('STRUCTURE_NOTE_COLLECTION_INVALID');
    if(surface==='notes'&&this.notes.row(n.noteId).collection_id===n.parentId)fail('STRUCTURE_PLACEMENT_DUPLICATE');
   }else if(action==='link'){
    const edge=input.edge||{};if(surface==='notes'){const source=this.db.prepare('SELECT version FROM note_collections WHERE collection_id=?').get(edge.sourceId);if(!source||source.version!==input.expectedObjectVersion||!this.notes.organizationActive('collection',edge.sourceId)||!this.notes.organizationActive('collection',edge.targetId))fail('STRUCTURE_OBJECT_VERSION_CONFLICT');}else if([edge.sourceId,edge.targetId].some(id=>!nodes.some(node=>node.id===id&&!node.archived)))fail('STRUCTURE_LINK_TARGET_UNAVAILABLE');
    links.push({id:edge.id||randomUUID(),sourceId:edge.sourceId,targetId:edge.targetId,kind:edge.kind});
   }else if(action==='unlink'){
    if(!links.some(link=>link.id===input.linkId))fail('STRUCTURE_LINK_NOT_FOUND');links=links.filter(link=>link.id!==input.linkId);
   }else if(action==='properties'){
    if(surface==='notes')fail('STRUCTURE_PROPERTIES_DOMAIN_OWNER_REQUIRED');const selected=chosen();if(selected.length!==1)fail('STRUCTURE_SINGLE_SELECTION_REQUIRED');const patch=input.patch||{};if(Object.keys(patch).some(field=>!['description',...(surface==='learn'?['objective']:[])].includes(field)))fail('STRUCTURE_PROPERTIES_INVALID');Object.assign(selected[0],patch);
   }else if(action==='placement-label'&&surface==='notes'){
    const selected=chosen();if(selected.length!==1||selected[0].archived||selected[0].kind!=='note-reference'||(selected[0].placementMode??'mirror')!=='mirror')fail('STRUCTURE_MIRROR_REQUIRED');
    if(typeof input.displayLabel!=='string')fail('STRUCTURE_LABEL_INVALID');selected[0].displayLabel=input.displayLabel.trim();
   }else if(action==='rename'){
    const selected=chosen();if(selected.length!==1)fail('STRUCTURE_SINGLE_SELECTION_REQUIRED');selected[0].label=String(input.label||'').trim();
   }else if(action==='position-notes'&&surface==='notes'){
    const items=input.items;if(!Array.isArray(items)||!items.length||new Set(items.map(item=>item.id)).size!==items.length||!['note','collection'].includes(items[0].kind)||items.some(item=>item.kind!==items[0].kind))fail('STRUCTURE_SELECTION_INVALID');
    const parentId=input.parentId||null;if(parentId&&!this.notes.organizationActive('collection',parentId))fail('STRUCTURE_NOTE_COLLECTION_INVALID');
    const anchorId=input.beforeId||input.afterId;if(!anchorId&&input.siblingIndex===undefined||input.beforeId&&input.afterId||items.some(item=>item.id===anchorId))fail('STRUCTURE_POSITION_ANCHOR_INVALID');
    const insertion=siblings=>{const at=anchorId?siblings.findIndex(row=>(row.collection_id||row.id)===anchorId)+(input.afterId?1:0):input.siblingIndex;if(anchorId&&!siblings.some(row=>(row.collection_id||row.id)===anchorId)||!Number.isSafeInteger(at)||at<0||at>siblings.length)fail('STRUCTURE_POSITION_ANCHOR_INVALID');return at;};
    if(items[0].kind==='collection'){
     const all=this.notes.organization().collections,selected=items.map(item=>{const c=all.find(c=>c.collection_id===item.id);if(!c||c.version!==item.version)fail('STRUCTURE_OBJECT_VERSION_CONFLICT');return c;});
     const siblings=all.filter(c=>(c.parent_id||null)===parentId&&!items.some(item=>item.id===c.collection_id)).sort((a,b)=>a.manual_order-b.manual_order||a.collection_id.localeCompare(b.collection_id));
     siblings.splice(insertion(siblings),0,...selected);
     siblings.forEach((c,order)=>{if(c.manual_order!==order||(c.parent_id||null)!==parentId)this.notes.collection({id:c.collection_id,name:c.name,parentId,order,expectedVersion:c.version});});
    }else{
     const selected=items.map(item=>{const note=this.notes.row(item.noteId);if(note.version!==item.version||note.lifecycle!=='active')fail('STRUCTURE_OBJECT_VERSION_CONFLICT');const home=item.id==='home:'+item.noteId,p=home?null:nodes.find(n=>n.id===item.id&&!n.archived&&n.noteId===item.noteId);if(!home&&!p)fail('STRUCTURE_SELECTION_INVALID');if(!home&&!parentId)fail('STRUCTURE_NOTE_COLLECTION_INVALID');if(p&&note.collection_id===parentId)fail('STRUCTURE_PLACEMENT_DUPLICATE');return {id:item.id,noteId:item.noteId,home,p};});
     const homes=this.db.prepare("SELECT m.note_id,m.manual_order FROM note_effective_collection_membership m JOIN note_catalog n USING(note_id) WHERE m.collection_id IS ? AND n.lifecycle='active'").all(parentId).map(row=>({id:'home:'+row.note_id,noteId:row.note_id,order:row.manual_order,home:true}));
     const siblings=[...homes,...nodes.filter(n=>!n.archived&&n.parentId===parentId).map(p=>({...p,p,home:false}))].filter(row=>!items.some(item=>item.id===row.id)).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
     siblings.splice(insertion(siblings),0,...selected);
     for(const item of selected)if(item.home){const note=this.notes.row(item.noteId);if((note.collection_id||null)!==parentId)this.notes.bulk({notes:[{noteId:item.noteId,version:note.version}],action:'move',value:parentId});}else item.p.parentId=parentId;
     siblings.forEach((row,order)=>{if(row.home){const note=this.notes.row(row.noteId);this.notes.bulk({notes:[{noteId:row.noteId,version:note.version}],action:'order',value:order});}else row.p.order=order;});
    }
   }else if(action==='move'){
    if(surface==='notes'&&!this.notes.organizationActive('collection',input.parentId))fail('STRUCTURE_NOTE_COLLECTION_INVALID');
    if(surface==='notes'&&chosen().some(n=>this.notes.row(n.noteId).collection_id===input.parentId))fail('STRUCTURE_PLACEMENT_DUPLICATE');
    const byId=new Map(nodes.map(n=>[n.id,n])),parentId=input.parentId||null;
    let selected;
    if(input.placements!==undefined){
     if(surface==='notes'||!Array.isArray(input.placements)||!input.placements.length)fail('STRUCTURE_SELECTION_INVALID');
     const placed=new Set(nodes.filter(node=>!node.archived&&node.documentId).map(node=>node.documentId)),selectedIds=new Set();
     selected=input.placements.map(placement=>{
      const id=key(placement.id);
      if(selectedIds.has(id))fail('STRUCTURE_SELECTION_INVALID');selectedIds.add(id);
      if(!placement.documentId){
       const node=byId.get(id);if(!node||node.archived)fail('STRUCTURE_SELECTION_INVALID');return node;
      }
      const documentId=key(placement.documentId);
      if(byId.has(id)||placed.has(documentId))fail('STRUCTURE_DOCUMENT_ALREADY_PLACED');
      placed.add(documentId);
      return {id,documentId,kind:surface==='library'?'document':'lesson',label:String(placement.label||'').trim(),parentId:null,order:0,archived:false};
     });
    }else selected=chosen();
    const selectedIds=new Set(selected.map(n=>n.id));
    const roots=selected.filter(n=>{let parent=n.parentId;const seen=new Set();while(parent&&!seen.has(parent)){if(selectedIds.has(parent))return false;seen.add(parent);parent=byId.get(parent)?.parentId;}return true;}),rootIds=new Set(roots.map(n=>n.id));
    const siblings=nodes.filter(n=>!n.archived&&n.parentId===parentId&&!rootIds.has(n.id)).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
    let at=input.siblingIndex??siblings.length;if(input.beforeId||input.afterId){if(input.beforeId&&input.afterId)fail('STRUCTURE_POSITION_ANCHOR_INVALID');at=siblings.findIndex(n=>n.id===(input.beforeId||input.afterId));if(at<0)fail('STRUCTURE_POSITION_ANCHOR_INVALID');if(input.afterId)at++;}if(!Number.isSafeInteger(at)||at<0||at>siblings.length)fail('STRUCTURE_POSITION_ANCHOR_INVALID');
    for(const n of roots){n.parentId=parentId;if(!byId.has(n.id))nodes.push(n);}let order=0;for(let index=0;index<=siblings.length;index++){if(index===at)for(const n of roots)n.order=order++;if(index<siblings.length)siblings[index].order=order++;}
   }else if(action==='reorder-note-placement'&&surface==='notes'){
    const note=this.notes.row(input.noteId);if(note.version!==input.expectedObjectVersion)fail('STRUCTURE_OBJECT_VERSION_CONFLICT');
    const mirror=nodes.find(n=>n.id===input.id&&!n.archived&&n.noteId===input.noteId),collectionId=mirror?.parentId||(input.id==='home:'+input.noteId?note.collection_id:null);
    if(!collectionId||!this.notes.organizationActive('collection',collectionId))fail('STRUCTURE_NOTE_COLLECTION_INVALID');
    const homes=this.db.prepare('SELECT m.note_id,m.manual_order FROM note_effective_collection_membership m JOIN note_catalog n USING(note_id) WHERE m.collection_id=? AND n.lifecycle=\'active\'').all(collectionId).map(row=>({id:'home:'+row.note_id,noteId:row.note_id,order:row.manual_order,home:true}));
    const homeIds=new Set(homes.map(row=>row.noteId)),siblings=[...homes,...nodes.filter(n=>!n.archived&&n.parentId===collectionId&&!homeIds.has(n.noteId))].sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id)),index=siblings.findIndex(n=>n.id===input.id),next=index+(input.direction==='up'?-1:1);
    if(index<0||next<0||next>=siblings.length)fail('STRUCTURE_SIBLING_BOUNDARY');
    [siblings[index],siblings[next]]=[siblings[next],siblings[index]];
    siblings.forEach((row,order)=>{if(row.order===order)return;if(row.home){const current=this.notes.row(row.noteId);this.notes.bulk({notes:[{noteId:row.noteId,version:current.version}],action:'order',value:order});}else row.order=order;});
   }else if(action==='reorder-organization'&&surface==='notes'){
    const kind=input.kind,org=this.notes.organization(),rows=kind==='collection'?org.collections.filter(r=>(r.parent_id||null)===(org.collections.find(c=>c.collection_id===input.id)?.parent_id||null)):kind==='tag'?org.tags:kind==='view'?org.smartViews:null;
    if(!rows)fail('STRUCTURE_ORGANIZATION_KIND_INVALID');
    const idKey=kind==='collection'?'collection_id':kind==='tag'?'tag_id':'view_id',index=rows.findIndex(r=>r[idKey]===input.id),next=index+(input.direction==='up'?-1:1);
    if(index<0||rows[index].version!==input.expectedObjectVersion)fail('STRUCTURE_OBJECT_VERSION_CONFLICT');
    if(next<0||next>=rows.length)fail('STRUCTURE_SIBLING_BOUNDARY');
    [rows[index],rows[next]]=[rows[next],rows[index]];
    rows.forEach((row,order)=>{if(row.manual_order===order)return;if(kind==='collection')this.notes.collection({id:row.collection_id,name:row.name,parentId:row.parent_id,order,expectedVersion:row.version});else if(kind==='tag')this.notes.tag({id:row.tag_id,label:row.label,expectedLabel:row.label,expectedVersion:row.version,action:'rename',order});else this.notes.smartView({id:row.view_id,name:row.name,query:row.query,expectedVersion:row.version,order});});
   }else if(action==='reorder'){
    const selected=chosen();if(selected.length!==1)fail('STRUCTURE_SINGLE_SELECTION_REQUIRED');const n=selected[0],siblings=nodes.filter(x=>!x.archived&&x.parentId===n.parentId).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id)),index=siblings.indexOf(n),next=index+(input.direction==='up'?-1:1);if(next<0||next>=siblings.length)fail('STRUCTURE_SIBLING_BOUNDARY');[siblings[index],siblings[next]]=[siblings[next],siblings[index]];siblings.forEach((row,i)=>row.order=i);
   }else if(action==='archive'||action==='restore'){
    chosen();const affected=new Set(ids);for(let size=-1;size!==affected.size;){size=affected.size;for(const n of nodes)if(affected.has(n.parentId))affected.add(n.id);}for(const n of nodes)if(affected.has(n.id))n.archived=action==='archive';
   }else if(action==='restore-history'){
    if(!Number.isSafeInteger(input.historyRevision)||input.historyRevision<0||input.historyRevision>=current.revision)fail('STRUCTURE_HISTORY_INVALID');const historical=input.historyRevision===0?{nodes:[],links:[]}:this.slots.read({...t,storageRevision:input.historyRevision}).payload;nodes=historical?.nodes;links=historical?.links||[];if(!nodes)fail('STRUCTURE_HISTORY_NOT_FOUND');
   }else fail('STRUCTURE_ACTION_INVALID');
   this.validate(surface,nodes);this.validateLinks(surface,nodes,links);
   const after=positionTracked?positionSnapshot():[],beforeById=new Map(positionsBefore.map(row=>[row.kind+':'+row.id,row])),changed=after.filter(row=>{const previous=beforeById.get(row.kind+':'+row.id);return previous&&(previous.parentId!==row.parentId||previous.ordering!==row.ordering);}),positionInverse=positionTracked?{nodes:nodesBefore,links:linksBefore,before:changed.map(row=>beforeById.get(row.kind+':'+row.id)),after:changed}:null;
   const result=this.slots.save({...t,expectedRevision,operationId,[ORGANIZATION_WRITE_AUTHORITY]:true,payload:{schema:'cep.user-structure.v1',surface,nodes,links,requestDigest,sourceAuthorityMutation:false,...(positionInverse?{positionInverse}:{}),...(transferReceipt?{transferReceipt}:{})}});
   this.syncProjection(surface,this.slots.read(t));
   return {...result,surface,...(transferReceipt?{transferReceipt}:{}),current:this.read(surface)};
  });
 }
}
