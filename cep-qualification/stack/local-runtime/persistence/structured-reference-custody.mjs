// Typed contextual associations are provider-owned, not copied HTML. Admit
// only exact mutable Note associations between supported authored destinations.
// Primary bindings and inherited collection policy have distinct owners and
// may not be silently repointed by the structured clipboard.
const fail=code=>({ok:false,code});
const domains=new Set(['library','learn']);
const linkedRows=(db,id)=>db.prepare('SELECT * FROM note_context_links WHERE document_id=? AND active=1 AND block_id IS NOT NULL').all(id);
const canonicalBinding=(db,id,moved)=>db.prepare("SELECT json_extract(binding_json,'$.source.blockId') AS block_id FROM note_catalog WHERE json_extract(binding_json,'$.source.documentId')=? AND json_extract(binding_json,'$.source.blockId') IS NOT NULL").all(id).some(row=>moved.has(row.block_id));
const stableFields=row=>({link_id:row.link_id,note_id:row.note_id,collection_id:row.collection_id,state_id:row.state_id,object_id:row.object_id,block_id:row.block_id,active:row.active,provenance_json:row.provenance_json});
const exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function prepareReferenceMoves(db,{sourceId,targetId,sourceDomain,targetDomain,moved}){
 if(canonicalBinding(db,sourceId,moved)||canonicalBinding(db,targetId,moved))return fail('STRUCTURED_MOVE_PRIMARY_REFERENCE_CUSTODY_REQUIRED');
 const source=linkedRows(db,sourceId).filter(row=>moved.has(row.block_id)),target=linkedRows(db,targetId).filter(row=>moved.has(row.block_id));
 if(target.length)return fail('STRUCTURED_MOVE_REFERENCE_DESTINATION_CONFLICT');
 if(!source.length)return {ok:true,links:[]};
 if(!domains.has(sourceDomain)||!domains.has(targetDomain))return fail('STRUCTURED_MOVE_REFERENCE_DESTINATION_UNSUPPORTED');
 const links=[];
 for(const row of source){
  if(!row.note_id||row.collection_id!==null||row.state_id!==null||row.object_id!==null||row.surface_id!==sourceDomain||row.domain_kind!==sourceDomain)return fail('STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED');
  links.push({...stableFields(row),sourceDocumentId:sourceId,targetDocumentId:targetId,sourceDomain,targetDomain,sourceTargetRevision:row.target_revision,sourceVersion:row.version});
 }
 return {ok:true,links};
}
export function validateReferenceTravel(db,{result,history,undo,moved}){
 const links=result.referenceMoves||[],fromId=undo?history.targetDocumentId:history.sourceDocumentId,toId=undo?history.sourceDocumentId:history.targetDocumentId;
 if(canonicalBinding(db,fromId,moved)||canonicalBinding(db,toId,moved))return fail('STRUCTURED_MOVE_PRIMARY_REFERENCE_CUSTODY_REQUIRED');
 const existing=linkedRows(db,fromId).filter(row=>moved.has(row.block_id)),destination=linkedRows(db,toId).filter(row=>moved.has(row.block_id));
 if(destination.length||existing.length!==links.length)return fail('STRUCTURED_CROSS_HISTORY_REFERENCE_CONFLICT');
 const byId=new Map(existing.map(row=>[row.link_id,row]));
 for(const witness of links){
  const row=byId.get(witness.link_id),domain=undo?witness.targetDomain:witness.sourceDomain,expectedRevision=undo?history.targetRevision:history.sourceRevision;
  if(!row||row.document_id!==fromId||row.surface_id!==domain||row.domain_kind!==domain||row.version!==witness.sourceVersion+1+history.epoch||row.target_revision!==expectedRevision||!exact(stableFields(row),stableFields(witness)))return fail('STRUCTURED_CROSS_HISTORY_REFERENCE_CONFLICT');
 }
 return {ok:true,links};
}
export function applyReferenceMoves(db,links,{undo=false,epoch=0,revision}){
 const update=db.prepare('UPDATE note_context_links SET document_id=?,surface_id=?,domain_kind=?,target_revision=?,version=version+1 WHERE link_id=? AND document_id=? AND surface_id=? AND domain_kind=? AND version=? AND active=1'),receipts=[];
 for(const witness of links){
  const initial=epoch===0,from=undo?witness.targetDocumentId:witness.sourceDocumentId,to=undo?witness.sourceDocumentId:witness.targetDocumentId,fromDomain=undo?witness.targetDomain:witness.sourceDomain,toDomain=undo?witness.sourceDomain:witness.targetDomain;
  const version=witness.sourceVersion+epoch;
  const changed=update.run(to,toDomain,toDomain,revision,witness.link_id,from,fromDomain,fromDomain,version).changes;
  if(changed!==1)throw Object.assign(Error('STRUCTURED_REFERENCE_CUSTODY_CONFLICT'),{code:'STRUCTURED_REFERENCE_CUSTODY_CONFLICT'});
  receipts.push({linkId:witness.link_id,documentId:to,surface:toDomain,blockId:witness.block_id,revision,version:version+1});
 }
 return receipts;
}
