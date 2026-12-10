import {prepareReferenceMoves,validateReferenceTravel,applyReferenceMoves} from './structured-reference-custody.mjs';
import {STRUCTURED_MUTATION_KERNEL,STRUCTURED_TREE_KERNEL,cloneStructuredValue} from '../../../dist/foundation/structured.js';
import {planStructuredClipboardInsertion,collectStructuredCutRoots} from '../../../dist/foundation/structured/clipboard-placement.js';
import {compatibleStructuredMoveDomains} from '../../../dist/foundation/structured/clipboard-contract.js';
import {tableIdentities} from '../../../dist/foundation/structured/table.js';
import {structuredAnchorHrefs,structuredLocalAnchorId,structuredQualifiedReference,remapStructuredQualifiedAnchors} from '../../../dist/foundation/structured/sanitization-policy.js';
import {readCellCutIdentity,clearCellClipboard,cellClipboardTable,planCrossCellMove,rebaseCellCutBefore} from '../../../dist/foundation/structured/cell-clipboard.js';
import {canonicalJson,sha256} from './structured-write-provider-preparation.mjs';
import {encodeIndependentPayload} from './structured-revision-storage.mjs';

export const CROSS_MOVE_PREFIX='cep.structured.cross-move.result.v1:';
const CUT_PREFIX='cep.structured.cut.before.v1:';
const id=value=>typeof value==='string'&&!!value;
const ids=value=>Array.isArray(value)&&value.length>0&&value.every(id)&&new Set(value).size===value.length;
const equal=(a,b)=>canonicalJson(a)===canonicalJson(b);
const sameDocument=(a,b)=>equal({...a,revision:b.revision},b);
const fail=(code,extra={})=>({ok:false,code,...extra});
const reject=code=>{throw Object.assign(Error(code),{code});};
const tokenValid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
export function transferIdentities(blocks){
  const seen=new Set(),pending=[...blocks];
  while(pending.length){const b=pending.pop();seen.add(b.id);for(const axis of tableIdentities(b))seen.add(axis);for(const child of b.children||[])pending.push(child);}
  return seen;
}
export function lockedTransferIdentities(connection,documentId){
  return connection.prepare('SELECT identity_id FROM structured_transfer_custody WHERE document_id=? AND (holder_document_id IS NULL OR holder_document_id<>document_id)').all(documentId).map(row=>row.identity_id);
}
export function transferCustodyIssue(connection,document,locked=lockedTransferIdentities(connection,document.id)){
  if(!locked.length)return null;
  const present=transferIdentities(document.blocks),identityId=locked.find(value=>present.has(value));
  return identityId?fail('STRUCTURED_TRANSFER_IDENTITY_OWNED_ELSEWHERE',{identityId}):null;
}
// Canonical local anchors may travel unchanged when their exact referenced
// block is in the same moved fragment and both surfaces own block navigation.
// Unbound or cross-boundary references still require their semantic owner.
const blockAnchorIds=blocks=>{const result=new Set(),pending=[...blocks];while(pending.length){const b=pending.pop();result.add(b.id);pending.push(...(b.children||[]));}return result;};
const blockReferenceHrefs=b=>[b.html,b.titleHtml,b.contentHtml].filter(value=>typeof value==='string').flatMap(structuredAnchorHrefs);
function hasInboundLocalAnchor(blocks,moved){
  const pending=[...blocks];
  while(pending.length){
    const b=pending.pop();
    if(!moved.has(b.id))for(const raw of blockReferenceHrefs(b)){
      const href=raw.trim();if(!href.startsWith('#'))continue;
      const canonical=structuredLocalAnchorId(href);let anchor=href.slice(1);try{anchor=decodeURIComponent(anchor)}catch{}
      if(moved.has(anchor)||canonical&&moved.has(canonical))return true;
    }
    pending.push(...(b.children||[]));
  }
  return false;
}
function hasContextualReference(blocks,allowLocal=false,qualified=()=>false){
  const pending=[...blocks],localIds=allowLocal?blockAnchorIds(blocks):new Set();
  const coTravel=value=>{const target=structuredLocalAnchorId(value);return !!target&&localIds.has(target);};
  const external=value=>{try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!!url.hostname&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&!url.searchParams.has('sourceDocumentId');}catch{return false;}};
  while(pending.length){
    const b=pending.pop(),links=blockReferenceHrefs(b).map(value=>value.trim());
    if(b.type==='reference'&&(!links.length||links.some(value=>!external(value)&&!coTravel(value)&&!qualified(value))))return true;
    if(links.some(value=>structuredQualifiedReference(value)?!qualified(value):/^(?:#|cep:|\/|\.{1,2}\/|\?)/i.test(value)&&!coTravel(value)))return true;
    pending.push(...(b.children||[]));
  }
  return false;
}
// Resolve the existing canonical identity lineage; never scan other documents.
function referenceSurface(provider,documentId){
 const row=provider.documentProvenance(documentId),prov=row?.provenance||{},kind=row?.source_kind;
 if(kind==='learn')return 'learn';
 if(kind!=='cep-note'&&kind!=='notes'&&(kind==='library'||prov.surface==='library'||prov.domainKind==='library')&&(!prov.surface||prov.surface==='library'))return 'library';
 return null;
}
export function resolveStructuredReferenceTarget(provider,{documentId,surface,blockId}={},beforeDocuments=null){
 if(!id(documentId)||!id(blockId)||!['library','learn'].includes(surface)||referenceSurface(provider,documentId)!==surface)return fail('REFERENCE_SOURCE_KIND_OR_PERMISSION_INVALID');
 const custody=provider.connection.prepare('SELECT holder_document_id FROM structured_transfer_custody WHERE document_id=? AND identity_id=?').get(documentId,blockId),holder=custody?custody.holder_document_id:documentId;
 if(!holder)return fail('REFERENCE_SOURCE_BLOCK_UNAVAILABLE');
 const holderSurface=referenceSurface(provider,holder),read=holderSurface&&(beforeDocuments?.get(holder)||provider.readCommitted(holder));
 if(!read||!STRUCTURED_TREE_KERNEL.findRef(read.document.blocks,blockId))return fail('REFERENCE_SOURCE_BLOCK_UNAVAILABLE');
 return {ok:true,documentId:holder,surface:holderSurface,blockId,revisionId:read.revisionId,rebound:holder!==documentId};
}
function eligibleDocument(provider,document,domainKind){
  const meta=provider.documentProvenance(document.id);
  if(!meta||document.readOnly===true||document.immutable===true)return false;
  if(meta.source_kind==='cep-note'&&domainKind==='note-content')return !!provider.connection.prepare("SELECT 1 FROM note_catalog WHERE document_id=? AND lifecycle='active'").get(document.id);
  if(meta.source_kind==='learn'&&domainKind==='learn')return document.learningActivity?.editable===true&&document.learningActivity?.kind==='LOCAL_PRACTICE'&&meta.provenance?.classification==='LOCAL_WORKING_LEARNING_SOURCE';
  if(meta.source_kind==='library'&&domainKind==='library')return meta.provenance?.domainKind==='library';
  return false;
}
function eligibleDomain(provider,source,target,domainKind,targetDomainKind=domainKind){
  return compatibleStructuredMoveDomains(domainKind,targetDomainKind)&&eligibleDocument(provider,source,domainKind)&&eligibleDocument(provider,target,targetDomainKind);
}
function exactGap(blocks,target){
  if(target?.kind!=='gap'||!Number.isSafeInteger(target.index)||target.index<0||!Number.isSafeInteger(target.depth)||target.depth<0||!(target.parentId===null||id(target.parentId)))reject('STRUCTURED_MOVE_TARGET_INVALID');
  if(target.parentId===null){if(target.depth!==0||target.index>blocks.length)reject('STRUCTURED_MOVE_TARGET_INVALID');return target;}
  const ref=STRUCTURED_TREE_KERNEL.findRef(blocks,target.parentId);
  if(!ref||target.depth!==ref.depth+1||target.index>(ref.block.children?.length||0))reject('STRUCTURED_MOVE_TARGET_INVALID');
  return target;
}
// Restore only the cut roots into the newest source. Stable surviving siblings
// define the old gap; never overwrite a newer edit or guess a missing parent.
function rebaseBlockCutBefore(original,current,roots,fragment){
  const moved=transferIdentities(fragment),present=transferIdentities(current.blocks);
  if([...moved].some(value=>present.has(value)))return null;
  const wanted=new Set(roots),next=cloneStructuredValue(current),pending=[{array:original.blocks,parentId:null}],seen=new Set();
  while(pending.length){
    const {array,parentId}=pending.pop();
    for(let i=0;i<array.length;){
      if(!wanted.has(array[i].id)){const node=array[i++];if(node.children?.length)pending.push({array:node.children,parentId:node.id});continue;}
      const start=i,group=[];
      while(i<array.length&&wanted.has(array[i].id)){group.push(array[i]);seen.add(array[i++].id);}
      const parent=parentId===null?null:STRUCTURED_TREE_KERNEL.findRef(next.blocks,parentId);
      if(parentId!==null&&(!parent||!STRUCTURED_TREE_KERNEL.canOwnChildren(parent.block.type)))return null;
      const siblings=parentId===null?next.blocks:(parent.block.children??=[]);
      if(!Array.isArray(siblings))return null;
      let left=-1,right=-1;
      for(let j=start-1;j>=0;j--){if(wanted.has(array[j].id))continue;left=siblings.findIndex(b=>b.id===array[j].id);if(left>=0)break;}
      for(let j=i;j<array.length;j++){if(wanted.has(array[j].id))continue;right=siblings.findIndex(b=>b.id===array[j].id);if(right>=0)break;}
      if(left>=0&&right>=0&&left>=right||left<0&&right<0&&siblings.length)return null;
      siblings.splice(right>=0?right:left+1,0,...cloneStructuredValue(group));
    }
  }
  if(seen.size!==wanted.size||!STRUCTURED_TREE_KERNEL.validate(next.blocks).ok)return null;
  const removed=STRUCTURED_MUTATION_KERNEL.apply(next.blocks,{type:'removeMany',blockIds:roots});
  return removed.ok&&removed.meta?.removedCount===roots.length&&sameDocument({...next,blocks:removed.blocks},current)?next:null;
}
// Check only the affected lineage since the cut. A restored cut identity
// invalidates the old move even when a later edit removes it again.
function cutLineageUnchanged(provider,documentId,head,cutRevision,moved,compatible=null){
  const parent=provider.connection.prepare('SELECT parent_revision_id FROM structured_revisions WHERE document_id=? AND revision_id=?'),visited=new Set();
  for(let revision=head;revision!==cutRevision;){
    if(!revision||visited.has(revision))return false;visited.add(revision);
    const exact=provider.readExactRevision(documentId,revision);if(!exact)return false;
    const occupied=transferIdentities(exact.document.blocks);
    if([...moved].some(value=>occupied.has(value))||compatible&&!compatible(exact.document))return false;
    revision=parent.get(documentId,revision)?.parent_revision_id;
  }
  return true;
}

export function verifyCommittedCutSource(provider,input,{requireOriginalGap=true}={}){
  const cell=input.kind==='cells',cutId=input.sourceDocumentId+(cell?'::cell-cut::':'::cut::')+input.token,record=provider.readRecovery(cutId);
  if(!record||record.document_id!==input.sourceDocumentId||record.document?.id!==input.sourceDocumentId)return fail('STRUCTURED_MOVE_RECOVERY_UNAVAILABLE');
  let meta;
  try{
    meta=cell?readCellCutIdentity(record.reason):String(record.reason||'').startsWith(CUT_PREFIX)?JSON.parse(record.reason.slice(CUT_PREFIX.length)):null;
  }catch{return fail('STRUCTURED_MOVE_RECOVERY_UNAVAILABLE');}
  if(!meta||meta.invalid||meta.token!==input.token||meta.domainKind!==input.domainKind||meta.wireDigest!==input.wireDigest)return fail('STRUCTURED_MOVE_PAYLOAD_MISMATCH');
  let after,fragment,sourceTable=null;
  if(cell){
    if(meta.phase!=='before'||meta.tableId!==input.cellSelection?.tableId||!equal(meta.cellIds,input.cellSelection?.cellIds))return fail('TABLE_MOVE_PAYLOAD_MISMATCH');
    sourceTable=cellClipboardTable(record.document.blocks,meta.tableId);
    fragment=meta.cellIds.flatMap(value=>sourceTable.children.find(c=>c.id===value)?.children||[]);
    after=clearCellClipboard(record.document.blocks,meta);
  }else{
    if(!ids(meta.roots))return fail('STRUCTURED_MOVE_RECOVERY_UNAVAILABLE');
    fragment=collectStructuredCutRoots(record.document.blocks,meta.roots,STRUCTURED_TREE_KERNEL);
    if(!fragment)return fail('STRUCTURED_MOVE_RECOVERY_UNAVAILABLE');
    const planned=STRUCTURED_MUTATION_KERNEL.apply(record.document.blocks,{type:'removeMany',blockIds:meta.roots});
    if(!planned.ok||planned.meta?.removedCount!==meta.roots.length)return fail('STRUCTURED_MOVE_RECOVERY_UNAVAILABLE');
    after=planned.blocks;
  }
  const saved=provider.readCommitted(input.sourceDocumentId),op=provider.readSaveOperation(input.sourceDocumentId,(cell?'cep.structured.cell-cut.commit.v1:':'cep.structured.cut.commit.v1:')+input.token,{metadataOnly:true});
  const cutRevision=op?.result?.committedRevision;
  if(!saved||!op||op.result?.committed!==true||op.expectedRevision!==record.base_revision_id||op.workingRevision<Number(record.working_revision)+1||!cutRevision||op.snapshot?.revisionId!==cutRevision||op.snapshot?.digest!==op.result?.digest)return fail('STRUCTURED_MOVE_REQUIRES_COMMITTED_CUT');
  const committedCut=cutRevision===saved.revisionId?saved:provider.readExactRevision(input.sourceDocumentId,cutRevision);
  if(!committedCut||committedCut.digest!==op.result.digest)return fail('STRUCTURED_MOVE_REQUIRES_COMMITTED_CUT');
  const exactCut=sameDocument({...record.document,blocks:after},committedCut.document);
  if(cell){
    if(exactCut&&cutRevision===saved.revisionId)return {ok:true,record,meta,saved,fragment,sourceTable,sourceBefore:record.document};
    const compatible=doc=>rebaseCellCutBefore(record.document.blocks,doc.blocks,meta),moved=transferIdentities(fragment);
    if(!exactCut&&!compatible(committedCut.document)||!cutLineageUnchanged(provider,input.sourceDocumentId,saved.revisionId,cutRevision,moved,compatible))return fail('TABLE_MOVE_SOURCE_CHANGED');
    const restored=compatible(saved.document);if(!restored)return fail('TABLE_MOVE_SOURCE_CHANGED');
    return {ok:true,record,meta,saved,fragment,sourceTable,sourceBefore:{...saved.document,blocks:restored},sourceRebased:true};
  }
  if(exactCut&&cutRevision===saved.revisionId)return {ok:true,record,meta,saved,fragment,sourceTable,sourceBefore:record.document};
  const moved=transferIdentities(fragment);
  const cutOccupied=transferIdentities(committedCut.document.blocks),savedOccupied=transferIdentities(saved.document.blocks);
  if([...moved].some(value=>cutOccupied.has(value)||savedOccupied.has(value))||!cutLineageUnchanged(provider,input.sourceDocumentId,saved.revisionId,cutRevision,moved))return fail('STRUCTURED_MOVE_SOURCE_CHANGED');
  if(!requireOriginalGap)return {ok:true,record,meta,saved,fragment,sourceTable,sourceRebased:true};
  if(!exactCut&&!rebaseBlockCutBefore(record.document,committedCut.document,meta.roots,fragment))return fail('STRUCTURED_MOVE_SOURCE_CHANGED');
  const sourceBefore=rebaseBlockCutBefore(record.document,saved.document,meta.roots,fragment);
  if(!sourceBefore)return fail('STRUCTURED_MOVE_SOURCE_CHANGED');
  return {ok:true,record,meta,saved,fragment,sourceTable,sourceBefore,sourceRebased:true};
}
// Exact transfer-intent reconciliation is not a second content mutation.
// The successful save operation and current revisions must still agree.
function transferIntentDigest(input){
  const {sourceDocumentId,targetDocumentId,kind,domainKind,targetDomainKind,token,wireDigest,target,targetRevision,targetWorkingRevision,inlinePlacement,cellSelection}=input;
  return sha256(canonicalJson({sourceDocumentId,targetDocumentId,kind,domainKind,...(targetDomainKind===undefined?{}:{targetDomainKind}),token,wireDigest,target,targetRevision,targetWorkingRevision,inlinePlacement:inlinePlacement??null,cellSelection:cellSelection??null}));
}
// A cell exchange owns two directed transfers. Older block moves retain
// their existing single direction. Reference witnesses and custody travel
// use the same provider contract independently for each direction.
function reverseHistory(history){return {...history,sourceDocumentId:history.targetDocumentId,targetDocumentId:history.sourceDocumentId,sourceRevision:history.targetRevision,targetRevision:history.sourceRevision};}
function reverseResult(result){return {...result,referenceMoves:result.reverseReferenceMoves||[]};}
function verifyExchangeSource(provider,result){
 if(!result.sourceRequestId)return true;
 const op=provider.readSaveOperation(result.sourceDocumentId,result.sourceRequestId,{metadataOnly:true});
 return !!op&&op.expectedRevision===result.sourceBaseRevision&&op.result?.committed===true&&op.result.committedRevision===result.sourceRevision&&op.result.digest===result.sourceDigest&&op.snapshot?.revisionId===result.sourceRevision&&op.snapshot?.digest===result.sourceDigest;
}
function reconcileCommittedCut(provider,input,resultId,requestDigest){
  const record=provider.readRecovery(resultId);
  if(!record)return fail('STRUCTURED_MOVE_RESULT_NOT_FOUND');
  let result;
  try{if(String(record.reason||'').startsWith(CROSS_MOVE_PREFIX))result=JSON.parse(record.reason.slice(CROSS_MOVE_PREFIX.length));}catch{}
  if(!result||record.document_id!==input.sourceDocumentId||record.document?.id!==input.sourceDocumentId||record.base_revision_id!==result.sourceRevision||result.requestDigest!==requestDigest||result.token!==input.token||result.sourceDocumentId!==input.sourceDocumentId||result.targetDocumentId!==input.targetDocumentId||result.targetBaseRevision!==input.targetRevision||result.kind!==input.kind)return fail('STRUCTURED_MOVE_RECONCILIATION_MISMATCH');
  const op=provider.readSaveOperation(input.targetDocumentId,result.targetRequestId,{metadataOnly:true});
  if(!op||op.expectedRevision!==input.targetRevision||op.workingRevision!==input.targetWorkingRevision+1||op.result?.committed!==true||op.result.committedRevision!==result.targetCommittedRevision||op.result.digest!==result.targetDigest||op.snapshot?.revisionId!==result.targetCommittedRevision||op.snapshot?.digest!==result.targetDigest)return fail('STRUCTURED_MOVE_RECONCILIATION_UNCONFIRMED');
  if(provider.currentRevision(input.targetDocumentId)!==result.targetCommittedRevision||provider.currentRevision(input.sourceDocumentId)!==result.sourceRevision)return fail('STRUCTURED_MOVE_RECONCILIATION_STALE');
  if(!verifyExchangeSource(provider,result))return fail('STRUCTURED_MOVE_RECONCILIATION_UNCONFIRMED');
  const db=provider.connection;
  if(result.referenceMoves?.length||result.reverseReferenceMoves?.length){
    const history=readCrossMoveHistory(provider,input.targetDocumentId);
    if(!history||history.token!==input.token||history.state!=='MOVED'||history.epoch!==0)return fail('STRUCTURED_MOVE_RECONCILIATION_STALE');
    const references=validateReferenceTravel(db,{result,history,undo:true,moved:new Set(result.movedIdentities)});
    if(!references.ok)return references;
    const reverse=validateReferenceTravel(db,{result:reverseResult(result),history:reverseHistory(history),undo:true,moved:new Set(result.reverseMovedIdentities||[])});if(!reverse.ok)return reverse;
  }
  const participants=db.prepare('SELECT DISTINCT document_id FROM structured_transfer_custody WHERE transfer_token=?').all(input.token);
  const custody=participants.map(row=>({documentId:row.document_id,lockedIds:lockedTransferIdentities(db,row.document_id)}));
  if(!custody.some(row=>row.documentId===input.sourceDocumentId)||!custody.some(row=>row.documentId===input.targetDocumentId))return fail('STRUCTURED_MOVE_RECONCILIATION_UNCONFIRMED');
  return {...op.result,...result,recoveryId:resultId,operation:'STRUCTURED_CROSS_DOCUMENT_MOVE',requestId:result.targetRequestId,persisted:true,custody,reconciled:true,coordinatedHistory:readCrossMoveHistory(provider,input.targetDocumentId)};
}
// Read-only authorization to reuse a durably completed cross-document cut
// as an independent copy after a new browser realm. No target placement or
// write is accepted here, and a missing proof never authorizes a copy.
function settledCrossMoveCopy(provider,input){
  const {sourceDocumentId,targetDocumentId,kind,domainKind,targetDomainKind=domainKind,token,wireDigest}=input;
  if(!tokenValid(token)||!id(sourceDocumentId)||!id(targetDocumentId)||!['blocks','cells'].includes(kind)||!id(domainKind)||!/^[a-f0-9]{64}$/.test(wireDigest||''))return fail('STRUCTURED_MOVE_IDENTITY_INVALID');
  const history=provider.connection.prepare('SELECT * FROM structured_cross_move_history WHERE token=? AND source_document_id=?').get(token,sourceDocumentId);
  if(!history){
    // A same-document structural cell move has no paired cross-history row.
    // Only a durable exact result save, not the recovery reservation alone,
    // authorizes independent copying after a fresh browser realm.
    if(kind==='blocks'){
      const cut=provider.readRecovery(sourceDocumentId+'::cut::'+token),record=provider.readRecovery(sourceDocumentId+'::cut-result::'+token);
      if(!record)return {ok:true,settledCopy:false};
      let meta,result;
      try{meta=String(cut?.reason||'').startsWith(CUT_PREFIX)?JSON.parse(cut.reason.slice(CUT_PREFIX.length)):null;const prefix='cep.structured.cut.result.v1:';result=String(record.reason).startsWith(prefix)?JSON.parse(record.reason.slice(prefix.length)):null;}catch{return fail('STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');}
      if(!meta||!result||meta.token!==token||result.token!==token||meta.domainKind!==domainKind||meta.wireDigest!==wireDigest||!ids(meta.roots)||!equal(meta.roots,result.roots)||cut.document_id!==sourceDocumentId||record.document_id!==sourceDocumentId)return fail('STRUCTURED_MOVE_PAYLOAD_MISMATCH');
      const op=provider.readSaveOperation(sourceDocumentId,'cep.structured.block-move.commit.v2:'+token,{metadataOnly:true});
      if(!op)return {ok:true,settledCopy:false};
      const exact=provider.readExactRevision(sourceDocumentId,op.result?.committedRevision);
      if(!exact||op.expectedRevision!==record.base_revision_id||op.workingRevision!==Number(record.working_revision)||op.result?.committed!==true||op.result.digest!==exact.digest||op.snapshot?.revisionId!==exact.revisionId||!sameDocument(exact.document,record.document))return fail('STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');
      const src=provider.readCommitted(sourceDocumentId),dst=sourceDocumentId===targetDocumentId?src:provider.readCommitted(targetDocumentId);
      if(!src||!dst||!eligibleDomain(provider,src.document,dst.document,domainKind,targetDomainKind))return fail('STRUCTURED_MOVE_SCOPE_MISMATCH');
      return {ok:true,settledCopy:true,token,kind,sourceDocumentId,targetDocumentId,wireDigest,operation:'STRUCTURED_SETTLED_COPY_READ_ONLY'};
    }
    const cut=provider.readRecovery(sourceDocumentId+'::cell-cut::'+token),record=provider.readRecovery(sourceDocumentId+'::cell-cut-result::'+token);
    if(!record)return {ok:true,settledCopy:false};
    const meta=readCellCutIdentity(cut?.reason),result=readCellCutIdentity(record.reason);
    if(!cut||meta?.invalid||meta?.phase!=='before'||result?.invalid||result?.phase!=='result'||result.placementPolicy!=='lossless-v2'||meta.token!==token||result.token!==token||meta.domainKind!==domainKind||meta.wireDigest!==wireDigest||result.wireDigest!==wireDigest||meta.tableId!==input.cellSelection?.tableId||!equal(meta.cellIds,input.cellSelection?.cellIds)||cut.document_id!==sourceDocumentId||record.document_id!==sourceDocumentId)return fail('STRUCTURED_MOVE_PAYLOAD_MISMATCH');
    const op=provider.readSaveOperation(sourceDocumentId,'cep.structured.cell-move.commit.v2:'+token,{metadataOnly:true});
    if(!op)return {ok:true,settledCopy:false};
    const exact=provider.readExactRevision(sourceDocumentId,op.result?.committedRevision);
    if(op.expectedRevision!==record.base_revision_id||op.workingRevision!==Number(record.working_revision)||op.result?.committed!==true||op.result.digest!==exact?.digest||op.snapshot?.revisionId!==exact?.revisionId||!sameDocument(exact.document,record.document))return fail('STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');
    const src=provider.readCommitted(sourceDocumentId),dst=sourceDocumentId===targetDocumentId?src:provider.readCommitted(targetDocumentId);
    if(!src||!dst||!eligibleDomain(provider,src.document,dst.document,domainKind,targetDomainKind))return fail('STRUCTURED_MOVE_SCOPE_MISMATCH');
    return {ok:true,settledCopy:true,token,kind,sourceDocumentId,targetDocumentId,wireDigest,operation:'STRUCTURED_SETTLED_COPY_READ_ONLY'};
  }
  if(history.state!=='MOVED'||history.domain_kind!==domainKind)return fail('STRUCTURED_MOVE_SETTLED_COPY_NOT_AUTHORIZED');
  const cell=kind==='cells',resultId=sourceDocumentId+(cell?'::cell-cut-result::':'::cut-result::')+token;
  const record=provider.readRecovery(resultId),cut=provider.readRecovery(sourceDocumentId+(cell?'::cell-cut::':'::cut::')+token);
  if(!record||!cut||history.recovery_id!==resultId||record.document_id!==sourceDocumentId||cut.document_id!==sourceDocumentId||record.document?.id!==sourceDocumentId||cut.document?.id!==sourceDocumentId)return fail('STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');
  let result,meta;
  try{
    result=String(record.reason||'').startsWith(CROSS_MOVE_PREFIX)?JSON.parse(record.reason.slice(CROSS_MOVE_PREFIX.length)):null;
    meta=cell?readCellCutIdentity(cut.reason):String(cut.reason||'').startsWith(CUT_PREFIX)?JSON.parse(cut.reason.slice(CUT_PREFIX.length)):null;
  }catch{return fail('STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');}
  if(!result||!meta||meta.invalid||meta.token!==token||meta.domainKind!==domainKind||meta.wireDigest!==wireDigest||result.token!==token||result.kind!==kind||result.sourceDocumentId!==sourceDocumentId||result.targetDocumentId!==history.target_document_id||record.base_revision_id!==result.sourceRevision)return fail('STRUCTURED_MOVE_PAYLOAD_MISMATCH');
  if(cell&&(meta.phase!=='before'||meta.tableId!==input.cellSelection?.tableId||!equal(meta.cellIds,input.cellSelection?.cellIds)))return fail('TABLE_MOVE_PAYLOAD_MISMATCH');
  const src=provider.readCommitted(sourceDocumentId),dst=sourceDocumentId===targetDocumentId?src:provider.readCommitted(targetDocumentId);
  if(!src||!dst||!eligibleDomain(provider,src.document,dst.document,domainKind,targetDomainKind))return fail('STRUCTURED_MOVE_SCOPE_MISMATCH');
  const op=provider.readSaveOperation(result.targetDocumentId,result.targetRequestId,{metadataOnly:true});
  if(!op||op.expectedRevision!==result.targetBaseRevision||op.result?.committed!==true||op.result.committedRevision!==result.targetCommittedRevision||op.result.digest!==result.targetDigest||op.snapshot?.revisionId!==result.targetCommittedRevision||op.snapshot?.digest!==result.targetDigest)return fail('STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');
  if(!verifyExchangeSource(provider,result))return fail('STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');
  return {ok:true,settledCopy:true,token,kind,sourceDocumentId,targetDocumentId,wireDigest,operation:'STRUCTURED_SETTLED_COPY_READ_ONLY'};
}
export function transferCommittedCut(provider,input={}){
  if(input.settledCopyOnly===true){
    if(input.reconcileOnly===true||input.target!==undefined)return fail('STRUCTURED_MOVE_SETTLED_COPY_REQUEST_INVALID');
    try{return provider.connection.transaction(()=>settledCrossMoveCopy(provider,input));}catch(error){return fail(error?.code||error?.message||'STRUCTURED_MOVE_SETTLED_COPY_UNCONFIRMED');}
  }
  if(!tokenValid(input.token)||!id(input.sourceDocumentId)||!id(input.targetDocumentId)||input.sourceDocumentId===input.targetDocumentId||!['blocks','cells'].includes(input.kind)||!id(input.domainKind)||!id(input.targetRevision)||!/^[a-f0-9]{64}$/.test(input.wireDigest||'')||!Number.isSafeInteger(input.targetWorkingRevision)||input.targetWorkingRevision<0)return fail('STRUCTURED_MOVE_IDENTITY_INVALID');
  const db=provider.connection,cell=input.kind==='cells',resultId=input.sourceDocumentId+(cell?'::cell-cut-result::':'::cut-result::')+input.token;
  try{return db.transaction(()=>{
    const requestDigest=transferIntentDigest(input);
    if(input.reconcileOnly===true)return reconcileCommittedCut(provider,input,resultId,requestDigest);
    const consumed=db.prepare('SELECT 1 FROM structured_recovery_points WHERE recovery_id=?').get(resultId);
    if(consumed)return fail('STRUCTURED_MOVE_UNKNOWN_OR_CONSUMED',{recoveryId:resultId});
    if(!provider.currentRevision(input.sourceDocumentId))return fail('STRUCTURED_MOVE_SCOPE_MISMATCH');
    const pre=verifyCommittedCutSource(provider,input);if(!pre.ok)return pre;
    const target=provider.readCommitted(input.targetDocumentId);
    if(!target||target.revisionId!==input.targetRevision)return fail('STRUCTURED_MOVE_TARGET_STALE');
    if(!eligibleDomain(provider,pre.saved.document,target.document,input.domainKind,input.targetDomainKind))return fail('STRUCTURED_MOVE_SCOPE_MISMATCH');
    const dirty=id=>db.prepare('SELECT 1 FROM structured_working_drafts WHERE document_id=? AND dirty=1').get(id);
    if(dirty(input.sourceDocumentId)||dirty(input.targetDocumentId))return fail('STRUCTURED_MOVE_REQUIRES_CLEAN_DOCUMENTS');
    const moved=transferIdentities(pre.fragment),occupied=transferIdentities(target.document.blocks);
    if([...moved].some(value=>occupied.has(value)))return fail('STRUCTURED_MOVE_IDENTITY_OCCUPIED');
    const localAnchorTravel=['library','learn'].includes(input.domainKind)&&['library','learn'].includes(input.targetDomainKind??input.domainKind);
    const beforeDocuments=new Map([[input.sourceDocumentId,{document:pre.sourceBefore,revisionId:pre.saved.revisionId}],[input.targetDocumentId,target]]),qualifiedCache=new Map();
    const qualified=value=>{
      const ref=localAnchorTravel&&structuredQualifiedReference(value);if(!ref)return false;
      const key=JSON.stringify(ref);if(!qualifiedCache.has(key))qualifiedCache.set(key,ref.blockId?resolveStructuredReferenceTarget(provider,ref,beforeDocuments):{ok:referenceSurface(provider,ref.documentId)===ref.surface});
      return qualifiedCache.get(key).ok;
    };
    // Qualified references retain their literal target identity, which is
    // resolved through the same atomic custody ledger after moves and swaps.
    if(hasContextualReference(pre.fragment,localAnchorTravel,qualified)||hasInboundLocalAnchor(pre.sourceBefore.blocks,moved))return fail('STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED');
    const movedBlocks=[...pre.fragment];while(movedBlocks.length){const block=movedBlocks.pop();if(block.readerReference)return fail('STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED');movedBlocks.push(...(block.children||[]));}
    const references=prepareReferenceMoves(db,{sourceId:input.sourceDocumentId,targetId:input.targetDocumentId,sourceDomain:input.domainKind,targetDomain:input.targetDomainKind??input.domainKind,moved});
    if(!references.ok)return references;
    let blocks,sourceBlocks=null,reverseMoved=new Set(),reverseReferences={ok:true,links:[]},inserted=[],cellIds=[];
    if(cell){
      if(!id(input.target?.tableId)||!ids(input.target?.cellIds))return fail('TABLE_PASTE_TARGET_UNAVAILABLE');
      const result=planCrossCellMove(pre.sourceBefore.blocks,pre.meta,target.document.blocks,input.target.tableId,input.target.cellIds,{gap:input.target.gap||null});
      blocks=result.blocks;sourceBlocks=result.sourceBlocks;cellIds=result.cellIds;reverseMoved=transferIdentities(result.displaced);
      const sourceOccupied=transferIdentities(pre.sourceBefore.blocks);
      if([...reverseMoved].some(value=>sourceOccupied.has(value)||moved.has(value)))return fail('STRUCTURED_MOVE_IDENTITY_OCCUPIED');
      if(hasContextualReference(result.displaced,localAnchorTravel,qualified)||hasInboundLocalAnchor(target.document.blocks,reverseMoved))return fail('STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED');
      const reverseForest=[...result.displaced];while(reverseForest.length){const block=reverseForest.pop();if(block.readerReference)return fail('STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED');reverseForest.push(...(block.children||[]));}
      reverseReferences=prepareReferenceMoves(db,{sourceId:input.targetDocumentId,targetId:input.sourceDocumentId,sourceDomain:input.targetDomainKind??input.domainKind,targetDomain:input.domainKind,moved:reverseMoved});
      if(!reverseReferences.ok)return reverseReferences;
      const finalSource=transferIdentities(sourceBlocks),finalTarget=transferIdentities(blocks);
      if([...moved].some(id=>!finalTarget.has(id)||finalSource.has(id))||[...reverseMoved].some(id=>!finalSource.has(id)||finalTarget.has(id)))return fail('STRUCTURED_MOVE_IDENTITY_CUSTODY_MISMATCH');
    }else{
      const targetGap=exactGap(target.document.blocks,input.target);
      if(input.inlinePlacement&&typeof input.inlinePlacement.sourceHtml!=='string'){
        const block=STRUCTURED_TREE_KERNEL.findRef(target.document.blocks,input.inlinePlacement.blockId)?.block;
        if(!block||typeof input.inlinePlacement.sourceHtmlDigest!=='string'||sha256(block.html||'')!==input.inlinePlacement.sourceHtmlDigest)return fail('INVALID_INLINE_PASTE_TARGET');
      }
      const result=planStructuredClipboardInsertion(target.document.blocks,targetGap,cloneStructuredValue(pre.fragment),{treeKernel:STRUCTURED_TREE_KERNEL,mutationKernel:STRUCTURED_MUTATION_KERNEL,clone:cloneStructuredValue,occupied:new Set([...occupied,...moved]),inlinePlacement:input.inlinePlacement});
      if(!result.ok)return fail(result.code||'STRUCTURED_MOVE_TARGET_INVALID');
      blocks=result.blocks;inserted=pre.meta.roots;
    }
    // Rebase only references whose link and target are both travelling.
    // Other qualified references stay literal and resolve their stable
    // historical document/identity pair through the custody ledger.
    const rebindForest=(forest,travelling,documentId,surface)=>{
      if(!localAnchorTravel||!travelling.size)return forest;
      const pending=[...forest];
      while(pending.length){
        const block=pending.pop();
        if(travelling.has(block.id))for(const field of ['html','titleHtml','contentHtml'])if(typeof block[field]==='string'&&block[field].includes('sourceDocumentId')){
          block[field]=remapStructuredQualifiedAnchors(block[field],ref=>{
            const found=qualifiedCache.get(JSON.stringify(ref));
            return found?.ok&&travelling.has(ref.blockId)?{surface,documentId,blockId:ref.blockId}:null;
          });
        }
        pending.push(...(block.children||[]));
      }
      return forest;
    };
    blocks=rebindForest(blocks,moved,input.targetDocumentId,input.targetDomainKind??input.domainKind);
    if(sourceBlocks)sourceBlocks=rebindForest(sourceBlocks,reverseMoved,input.sourceDocumentId,input.domainKind);
    const prepared=[],read=db.prepare('SELECT origin_document_id,holder_document_id FROM structured_transfer_custody WHERE document_id=? AND identity_id=?');
    for(const [identities,fromId,toId] of [[moved,input.sourceDocumentId,input.targetDocumentId],[reverseMoved,input.targetDocumentId,input.sourceDocumentId]])for(const identityId of identities){
      const from=read.get(fromId,identityId),to=read.get(toId,identityId),originDocumentId=from?.origin_document_id||fromId;
      if(from&&from.holder_document_id!==fromId||to&&(to.origin_document_id!==originDocumentId||to.holder_document_id!==fromId))return fail('STRUCTURED_TRANSFER_IDENTITY_OWNED_ELSEWHERE',{identityId});
      prepared.push({identityId,originDocumentId,toId});
    }
    const update=db.prepare('UPDATE structured_transfer_custody SET holder_document_id=?,transfer_token=? WHERE origin_document_id=? AND identity_id=?');
    const insert=db.prepare('INSERT INTO structured_transfer_custody(document_id,identity_id,origin_document_id,holder_document_id,transfer_token) VALUES(?,?,?,?,?) ON CONFLICT(document_id,identity_id) DO UPDATE SET holder_document_id=excluded.holder_document_id,transfer_token=excluded.transfer_token');
    for(const {identityId,originDocumentId,toId} of prepared){
      update.run(toId,input.token,originDocumentId,identityId);
      for(const documentId of [input.sourceDocumentId,input.targetDocumentId])insert.run(documentId,identityId,originDocumentId,toId,input.token);
    }
    let sourceRevision=pre.saved.revisionId,sourceSave=null,sourceRequestId=null,sourceDigest=null;
    if(sourceBlocks&&!equal(sourceBlocks,pre.saved.document.blocks)){
      sourceRequestId='cep.structured.cross-move.exchange.v2:'+input.sourceDocumentId+':'+input.token;
      const sourceDocument={...pre.saved.document,blocks:sourceBlocks};
      sourceSave=provider.saveStructuredDocument(sourceDocument,{documentId:sourceDocument.id,expectedRevision:pre.saved.revisionId,workingRevision:Number(pre.record.working_revision)+2,requestId:sourceRequestId,reason:'structured-cross-document-cell-exchange'});
      if(!sourceSave.ok||!sourceSave.committed||sourceSave.duplicateReplay)reject(sourceSave.code||'STRUCTURED_MOVE_SOURCE_COMMIT_FAILED');
      const read=provider.readCommitted(sourceDocument.id);
      if(read?.revisionId!==sourceSave.committedRevision||read.digest!==sourceSave.digest||!sameDocument(read.document,sourceDocument))reject('STRUCTURED_MOVE_SOURCE_READBACK_UNCONFIRMED');
      sourceRevision=sourceSave.committedRevision;sourceDigest=sourceSave.digest;
    }
    const requestId='cep.structured.cross-move.commit.v1:'+input.sourceDocumentId+':'+input.token;
    const document={...target.document,blocks};
    const save=provider.saveStructuredDocument(document,{documentId:document.id,expectedRevision:target.revisionId,workingRevision:input.targetWorkingRevision+1,requestId,reason:'structured-cross-document-move'});
    if(!save.ok||!save.committed||save.duplicateReplay)throw Object.assign(Error(save.code||'STRUCTURED_MOVE_COMMIT_FAILED'),{code:save.code||'STRUCTURED_MOVE_COMMIT_FAILED'});
    const observedTarget=provider.readCommitted(document.id);
    if(observedTarget?.revisionId!==save.committedRevision||observedTarget.digest!==save.digest||!sameDocument(observedTarget.document,document))reject('STRUCTURED_MOVE_TARGET_READBACK_UNCONFIRMED');
    const referenceReceipts=[...applyReferenceMoves(db,references.links,{revision:save.committedRevision}),...applyReferenceMoves(db,reverseReferences.links,{revision:sourceRevision})];
    const result={requestDigest,token:input.token,kind:input.kind,sourceDocumentId:input.sourceDocumentId,sourceRevision,...(pre.sourceRebased?{sourceRebased:true}:{}),...(sourceRequestId?{sourceBaseRevision:pre.saved.revisionId,sourceRequestId,sourceDigest}:{}),targetDocumentId:input.targetDocumentId,targetBaseRevision:target.revisionId,targetCommittedRevision:save.committedRevision,targetDigest:save.digest,targetRequestId:requestId,inserted,cellIds,movedIdentities:[...moved],reverseMovedIdentities:[...reverseMoved],referenceMoves:references.links,reverseReferenceMoves:reverseReferences.links,referenceReceipts};
    const payload=canonicalJson(sourceRequestId?provider.readCommitted(input.sourceDocumentId).document:pre.saved.document);
    db.prepare('INSERT INTO structured_recovery_points(recovery_id,document_id,base_revision_id,working_revision,content_json,content_sha256,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run(resultId,input.sourceDocumentId,sourceRevision,Number(pre.record.working_revision)+(sourceRequestId?2:1),encodeIndependentPayload(payload),sha256(payload),CROSS_MOVE_PREFIX+JSON.stringify(result),new Date().toISOString());
    db.prepare("INSERT INTO structured_cross_move_history(token,source_document_id,target_document_id,recovery_id,domain_kind,target_domain_kind,source_revision,target_revision,state) VALUES(?,?,?,?,?,?,?,?,'MOVED')").run(input.token,input.sourceDocumentId,input.targetDocumentId,resultId,input.domainKind,input.targetDomainKind??input.domainKind,sourceRevision,save.committedRevision);
    const participants=db.prepare('SELECT DISTINCT document_id FROM structured_transfer_custody WHERE transfer_token=?').all(input.token);
    const custody=participants.map(row=>({documentId:row.document_id,lockedIds:lockedTransferIdentities(db,row.document_id)}));
    return {...save,...result,recoveryId:resultId,operation:'STRUCTURED_CROSS_DOCUMENT_MOVE',requestId,persisted:true,custody,coordinatedHistory:readCrossMoveHistory(provider,input.targetDocumentId)};
  });}catch(error){return fail(error?.code||error?.message||'STRUCTURED_MOVE_COMMIT_FAILED');}
}

const pairedProjection=(provider,row)=>row?{
 token:row.token,sourceDocumentId:row.source_document_id,targetDocumentId:row.target_document_id,
 sourceRevision:row.source_revision,targetRevision:row.target_revision,state:row.state,epoch:Number(row.epoch),
 available:provider.currentRevision(row.source_document_id)===row.source_revision&&provider.currentRevision(row.target_document_id)===row.target_revision
}:null;
export function readCrossMoveHistory(provider,documentId){
 const revision=provider.currentRevision(documentId);if(!revision)return null;
 const row=provider.connection.prepare("SELECT * FROM structured_cross_move_history WHERE (source_document_id=? AND source_revision=?) OR (target_document_id=? AND target_revision=?) ORDER BY rowid DESC LIMIT 1").get(documentId,revision,documentId,revision);
 return pairedProjection(provider,row);
}
// A coordinated traversal is one provider transaction, including both document
// revisions, all lineage holders, and the exact replay witness. No new content
// or identity is accepted from the requesting client.
export function travelCrossMoveHistory(provider,input={}){
 const {token,action,epoch,sourceRevision,targetRevision,requestId}=input;
 if(!tokenValid(token)||!tokenValid(requestId)||!['undo','redo'].includes(action)||!Number.isSafeInteger(epoch)||epoch<0||!id(sourceRevision)||!id(targetRevision))return fail('STRUCTURED_CROSS_HISTORY_INTENT_INVALID');
 const db=provider.connection,digest=sha256(canonicalJson({token,action,epoch,sourceRevision,targetRevision,requestId}));
 try{return db.transaction(()=>{
  const row=db.prepare('SELECT * FROM structured_cross_move_history WHERE token=?').get(token);if(!row)return fail('STRUCTURED_CROSS_HISTORY_NOT_FOUND');
  const sourceId=row.source_document_id,targetId=row.target_document_id;
  const history=pairedProjection(provider,row);
  if(row.last_request_id===requestId){
   if(row.last_intent_digest!==digest)return fail('STRUCTURED_CROSS_HISTORY_REPLAY_CONFLICT');
   if(!history.available)return fail('STRUCTURED_CROSS_HISTORY_STALE');
   return {...JSON.parse(row.last_result_json),reconciled:true};
  }
  if(input.reconcileOnly===true)return fail('STRUCTURED_CROSS_HISTORY_RESULT_NOT_FOUND');
  const undo=action==='undo';
  if(history.epoch!==epoch||history.state!==(undo?'MOVED':'UNDONE')||history.sourceRevision!==sourceRevision||history.targetRevision!==targetRevision||!history.available)return fail('STRUCTURED_CROSS_HISTORY_STALE');
  if([sourceId,targetId].some(value=>db.prepare('SELECT 1 FROM structured_working_drafts WHERE document_id=? AND dirty=1').get(value)))return fail('STRUCTURED_CROSS_HISTORY_DIRTY_DOCUMENT');
  const source=provider.readCommitted(sourceId),target=provider.readCommitted(targetId);
  if(!source||!target||!eligibleDomain(provider,source.document,target.document,row.domain_kind,row.target_domain_kind))return fail('STRUCTURED_CROSS_HISTORY_SCOPE_MISMATCH');
  const move=provider.readRecovery(row.recovery_id);
  let result;
  try{if(String(move?.reason||'').startsWith(CROSS_MOVE_PREFIX))result=JSON.parse(move.reason.slice(CROSS_MOVE_PREFIX.length));}catch{}
  if(!result||result.token!==token||result.sourceDocumentId!==sourceId||result.targetDocumentId!==targetId||!Array.isArray(result.movedIdentities)||new Set(result.movedIdentities).size!==result.movedIdentities.length)return fail('STRUCTURED_CROSS_HISTORY_WITNESS_INVALID');
  const before=provider.readRecovery(sourceId+(result.kind==='cells'?'::cell-cut::':'::cut::')+token);
  const sourceAfter=provider.readExactRevision(sourceId,result.sourceRevision),targetBefore=provider.readExactRevision(targetId,result.targetBaseRevision),targetAfter=provider.readExactRevision(targetId,result.targetCommittedRevision);
  if(!before||before.document_id!==sourceId||!sourceAfter||!targetBefore||!targetAfter||targetAfter.digest!==result.targetDigest)return fail('STRUCTURED_CROSS_HISTORY_WITNESS_INVALID');
  let sourceBefore=before.document;
  if(result.sourceRebased===true){
    if(result.kind==='cells'){
      const meta=readCellCutIdentity(before.reason),cutState=provider.readExactRevision(sourceId,result.sourceBaseRevision||result.sourceRevision);
      if(!cutState||meta?.invalid||meta?.phase!=='before'||meta.token!==token)return fail('STRUCTURED_CROSS_HISTORY_WITNESS_INVALID');
      const restored=rebaseCellCutBefore(before.document.blocks,cutState.document.blocks,meta);sourceBefore=restored&&{...cutState.document,blocks:restored};
    }else{
      let meta;try{meta=JSON.parse(before.reason.slice(CUT_PREFIX.length));}catch{return fail('STRUCTURED_CROSS_HISTORY_WITNESS_INVALID');}
      if(!String(before.reason).startsWith(CUT_PREFIX)||meta?.token!==token||!ids(meta.roots))return fail('STRUCTURED_CROSS_HISTORY_WITNESS_INVALID');
      const fragment=collectStructuredCutRoots(before.document.blocks,meta.roots,STRUCTURED_TREE_KERNEL);
      sourceBefore=fragment&&rebaseBlockCutBefore(before.document,sourceAfter.document,meta.roots,fragment);
    }
    if(!sourceBefore)return fail('STRUCTURED_CROSS_HISTORY_WITNESS_INVALID');
  }
  const expectedSource=undo?sourceAfter.document:sourceBefore,expectedTarget=undo?targetAfter.document:targetBefore.document;
  const nextSource=undo?sourceBefore:sourceAfter.document,nextTarget=undo?targetBefore.document:targetAfter.document;
  if(!sameDocument(source.document,expectedSource)||!sameDocument(target.document,expectedTarget))return fail('STRUCTURED_CROSS_HISTORY_STALE');
  const moved=new Set(result.movedIdentities),reverseMoved=new Set(result.reverseMovedIdentities||[]);
  if(reverseMoved.size!==(result.reverseMovedIdentities||[]).length||[...reverseMoved].some(id=>moved.has(id)))return fail('STRUCTURED_CROSS_HISTORY_WITNESS_INVALID');
  const references=validateReferenceTravel(db,{result,history,undo,moved});if(!references.ok)return references;
  const reverseReferences=validateReferenceTravel(db,{result:reverseResult(result),history:reverseHistory(history),undo,moved:reverseMoved});if(!reverseReferences.ok)return reverseReferences;
  const find=db.prepare('SELECT origin_document_id,holder_document_id FROM structured_transfer_custody WHERE document_id=? AND identity_id=?'),prepared=[];
  const directions=[[moved,undo?targetId:sourceId,undo?sourceId:targetId,undo?target.document:source.document,undo?source.document:target.document,undo?nextSource:nextTarget,undo?nextTarget:nextSource],
    [reverseMoved,undo?sourceId:targetId,undo?targetId:sourceId,undo?source.document:target.document,undo?target.document:source.document,undo?nextTarget:nextSource,undo?nextSource:nextTarget]];
  for(const [identities,holder,nextHolder,from,other,next,remaining] of directions){
   const fromIds=transferIdentities(from.blocks),otherIds=transferIdentities(other.blocks),nextIds=transferIdentities(next.blocks),nextOther=transferIdentities(remaining.blocks);
   for(const value of identities){
    const a=find.get(sourceId,value),b=find.get(targetId,value);
    if(!a||!b||a.origin_document_id!==b.origin_document_id||a.holder_document_id!==holder||b.holder_document_id!==holder||!fromIds.has(value)||otherIds.has(value)||!nextIds.has(value)||nextOther.has(value))return fail('STRUCTURED_CROSS_HISTORY_CUSTODY_CONFLICT',{identityId:value});
    prepared.push([a.origin_document_id,value,nextHolder]);
   }
  }
  const update=db.prepare('UPDATE structured_transfer_custody SET holder_document_id=?,transfer_token=? WHERE origin_document_id=? AND identity_id=?');
  for(const [origin,value,nextHolder] of prepared)update.run(nextHolder,token,origin,value);
  const commit=(document,expected,role)=>{
   const request='cep.structured.cross-history.v1:'+token+':'+requestId+':'+role;
   const save=provider.saveStructuredDocument({...document,revision:expected},{documentId:document.id,expectedRevision:expected,workingRevision:0,requestId:request,reason:'structured-cross-document-'+action});
   if(!save?.ok||!save.committed||save.duplicateReplay)reject(save?.code||'STRUCTURED_CROSS_HISTORY_COMMIT_FAILED');
   const observed=provider.readCommitted(document.id);
   if(observed?.revisionId!==save.committedRevision||observed.digest!==save.digest||!sameDocument(observed.document,document))reject('STRUCTURED_CROSS_HISTORY_READBACK_UNCONFIRMED');
   return {documentId:document.id,revisionId:save.committedRevision,digest:save.digest,requestId:request};
  };
  // The holder is updated before either save, so the normal identity-custody
  // checks apply unchanged. Any failure (including the second save) rolls back.
  const sourceReceipt=commit(nextSource,sourceRevision,'source'),targetReceipt=commit(nextTarget,targetRevision,'target');
  const referenceReceipts=[...applyReferenceMoves(db,references.links,{undo,epoch:history.epoch+1,revision:undo?sourceReceipt.revisionId:targetReceipt.revisionId}),...applyReferenceMoves(db,reverseReferences.links,{undo,epoch:history.epoch+1,revision:undo?targetReceipt.revisionId:sourceReceipt.revisionId})];
  const custody=db.prepare('SELECT DISTINCT document_id FROM structured_transfer_custody WHERE transfer_token=?').all(token).map(value=>({documentId:value.document_id,lockedIds:lockedTransferIdentities(db,value.document_id)}));
  const coordinatedHistory={token,sourceDocumentId:sourceId,targetDocumentId:targetId,sourceRevision:sourceReceipt.revisionId,targetRevision:targetReceipt.revisionId,state:undo?'UNDONE':'MOVED',epoch:epoch+1,available:true};
  const reply={ok:true,persisted:true,committed:true,operation:'STRUCTURED_CROSS_DOCUMENT_HISTORY',action,requestId,source:sourceReceipt,target:targetReceipt,coordinatedHistory,custody,referenceReceipts};
  const changed=db.prepare('UPDATE structured_cross_move_history SET source_revision=?,target_revision=?,state=?,epoch=?,last_request_id=?,last_intent_digest=?,last_result_json=? WHERE token=? AND epoch=?').run(coordinatedHistory.sourceRevision,coordinatedHistory.targetRevision,coordinatedHistory.state,coordinatedHistory.epoch,requestId,digest,JSON.stringify(reply),token,epoch).changes;
  if(changed!==1)reject('STRUCTURED_CROSS_HISTORY_ATOMIC_UPDATE_FAILED');
  return reply;
 });}catch(error){return fail(error?.code||error?.message||'STRUCTURED_CROSS_HISTORY_COMMIT_FAILED');}
}
