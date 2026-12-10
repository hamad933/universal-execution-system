import {productText as T} from '../global/preferences/language-policy.js';

/** Typed, read-only views of the existing Notes/Structure providers. */
export const notePlacementMode=(placement:any)=>placement?.placementMode??(placement?.kind==='note-reference'?'mirror':null);

export function noteIdentityLabel(row:any,placement:any=null){
 if(notePlacementMode(placement)==='link')return T('رابط · مرجع أصلي','Link · Canonical reference');
 if(notePlacementMode(placement)==='mirror')return T('مرآة · محتوى مشترك','Mirror · Shared body');
 if(notePlacementMode(placement)==='standalone'||row.duplicatedFrom)return T('مستقلة · نسخة مستقلة','Standalone · Independent copy');
 return T('أصل · ملاحظة أساسية','Original · Primary note');
}
export function noteCollectionScope(collections:any[],query:any){
 if(!query.collection)return null;const scope=new Set<string>([String(query.collection)]);
  if(query.includeDescendants===true||query.includeDescendants==='true'){
  const children=new Map<any,string[]>();
  for(const row of collections){
   if(!children.has(row.parent_id))children.set(row.parent_id,[]);
   children.get(row.parent_id).push(row.collection_id);
  }
  for(const parent of scope)for(const child of children.get(parent)||[])scope.add(child);
 }
 return scope;
}
export function noteCollectionReferenceScope(collections:any[],query:any){
 if(!query.collection||!['all','recent'].includes(query.view||'all')||String(query.q||'').trim()||query.tag||query.bindingType||query.createdAfter||query.createdBefore||query.updatedAfter||query.updatedBefore)return null;
 return noteCollectionScope(collections,query);
}
export function projectNoteHierarchy(collections:any[],structure:any,rows:any[],{homePrefix='home:',includeEmpty=true,collectionScope=null,referenceScope=null}:any={}){
 const byCollection=new Map(collections.map(c=>[c.collection_id,c])),byNote=new Map(rows.map(n=>[n.note_id,n])),unfiled='unfiled',outside='__notes_other_primary';
 const nodes:any[]=collections.map(c=>({id:c.collection_id,parentId:byCollection.has(c.parent_id)?c.parent_id:null,label:c.name,kind:'collection',folder:true,record:c,order:c.manual_order,count:c.note_count,identityLabel:c.duplicatedFrom?T('نسخة مجموعة مستقلة','Independent collection copy'):T('مجموعة','Collection')}));
 nodes.push({id:unfiled,parentId:null,label:T('ملاحظات بلا مجموعة','Unplaced notes'),kind:'presentation-group',folder:true,virtual:true,order:2147483647});
 for(const row of rows){if(collectionScope&&!collectionScope.has(row.collection_id))continue;let parentId=row.collection_id||unfiled;if(row.collection_id&&!byCollection.has(row.collection_id)){parentId=outside;if(!nodes.some(n=>n.id===outside))nodes.push({id:outside,parentId:null,label:T('موضع أساسي خارج النطاق الحالي','Primary placement outside this scope'),kind:'presentation-group',folder:true,virtual:true});}nodes.push({id:homePrefix+row.note_id,parentId,label:row.title||T('بلا عنوان','Untitled'),kind:'note',noteId:row.note_id,record:row,order:row.manual_order,identityLabel:noteIdentityLabel(row),iconKey:row.duplicatedFrom?'i-file':'i-note'});}
 for(const placement of structure.nodes||[]){const row=byNote.get(placement.noteId);if(!row||placement.archived||!byCollection.has(placement.parentId)||collectionScope&&!collectionScope.has(placement.parentId))continue;const mode=notePlacementMode(placement);nodes.push({...placement,kind:'note',label:mode==='mirror'?placement.displayLabel||row.title:row.title,record:row,placement:true,mirror:mode==='mirror',linked:mode==='link',identityLabel:noteIdentityLabel(row,placement)});}
 for(const link of structure.links||[]){if(link.kind!=='reference'||!byCollection.has(link.targetId)||!byCollection.has(link.sourceId))continue;const source=byCollection.get(link.sourceId);nodes.push({id:'collection-reference:'+link.id,parentId:link.targetId,label:source.name,kind:'collection-reference',record:source,linkedCollectionId:source.collection_id,relationId:link.id,placement:true,virtual:true,identityLabel:T('رابط مجموعة · مرجع فقط','Linked collection · Reference only')});}
 if(!includeEmpty){const keep=new Set(nodes.filter(n=>n.kind==='note'||n.kind==='collection-reference'&&referenceScope?.has(n.parentId)).map(n=>n.id)),map=new Map(nodes.map(n=>[n.id,n]));for(const id of [...keep]){let parent=map.get(id)?.parentId;while(parent&&!keep.has(parent)){keep.add(parent);parent=map.get(parent)?.parentId;}}return nodes.filter(n=>keep.has(n.id));}
 return nodes;
}
export function noteRelationshipTarget(link:any){
 const params=new URLSearchParams({surface:link.surface_id});if(link.document_id)params.set('sourceDocumentId',link.document_id);if(link.object_id)params.set('contextObjectId',link.object_id);const stateParam=({scenarios:'scenarioStateId',labs:'labStateId',enterprise:'enterpriseStateId',visualize:'visualizeStateId'})[link.surface_id];if(link.state_id&&stateParam)params.set(stateParam,link.state_id);if(link.block_id)params.set('sourceBlockId',link.block_id);return '/?'+params;
}
