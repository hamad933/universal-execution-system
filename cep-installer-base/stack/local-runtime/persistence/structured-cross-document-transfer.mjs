import {prepareReferenceMoves,validateReferenceTravel,applyReferenceMoves} from './structured-reference-custody.mjs';
import {STRUCTURED_MUTATION_KERNEL,STRUCTURED_TREE_KERNEL,cloneStructuredValue} from '../../../dist/foundation/structured.js';
import {planStructuredClipboardInsertion,collectStructuredCutRoots} from '../../../dist/foundation/structured/clipboard-placement.js';
import {compatibleStructuredMoveDomains} from '../../../dist/foundation/structured/clipboard-contract.js';
import {tableIdentities} from '../../../dist/foundation/structured/table.js';
import {readCellCutIdentity,clearCellClipboard,cellClipboardTable,pasteCellClipboard} from '../../../dist/foundation/structured/cell-clipboard.js';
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
// Reference blocks with explicit external destinations are independent of
// document-local context. An unbound reference or local/ambiguous target still
// fails closed; no arbitrary link text or canonical binding is rewritten.
function hasContextualReference(blocks){
  const pending=[...blocks];
  while(pending.length){
    const b=pending.pop();
    // Canonical document-local anchors need a separate reference-owner
    // transaction. Ordinary external URLs and immutable image assets do not.
    const html=[b.html,b.titleHtml].filter(value=>typeof value==='string');
    if(b.type==='reference'){
      const links=html.flatMap(value=>[...value.matchAll(/\bhref\s*=\s*(["'])(.*?)\1/gi)].map(match=>match[2].trim()));
      const external=value=>{try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!!url.hostname&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&!url.searchParams.has('sourceDocumentId');}catch{return false;}};
      if(!links.length||links.some(value=>!external(value)))return true;
    }
    if(html.some(value=>/\bhref\s*=\s*["']\s*(?:#|cep:|\/|\.{1,2}\/)/i.test(value)))return true;
    for(const child of b.children||[])pending.push(child);
  }
  return false;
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
function sourcePreimage(provider,input){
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
  if(!saved||!op||op.expectedRevision!==record.base_revision_id||op.workingRevision!==Number(record.working_revision)+1||op.result?.committedRevision!==saved.revisionId||op.snapshot?.revisionId!==saved.revisionId||op.snapshot?.digest!==saved.digest||op.result?.digest!==saved.digest||!sameDocument({...record.document,blocks:after},saved.document))return fail('STRUCTURED_MOVE_REQUIRES_COMMITTED_CUT');
  return {ok:true,record,meta,saved,fragment,sourceTable};
}
// Exact transfer-intent reconciliation is not a second content mutation.
// The successful save operation and current revisions must still agree.
function transferIntentDigest(input){
  const {sourceDocumentId,targetDocumentId,kind,domainKind,targetDomainKind,token,wireDigest,target,targetRevision,targetWorkingRevision,inlinePlacement,cellSelection}=input;
  return sha256(canonicalJson({sourceDocumentId,targetDocumentId,kind,domainKind,...(targetDomainKind===undefined?{}:{targetDomainKind}),token,wireDigest,target,targetRevision,targetWorkingRevision,inlinePlacement:inlinePlacement??null,cellSelection:cellSelection??null}));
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
  const db=provider.connection;
  if(result.referenceMoves?.length){
    const history=readCrossMoveHistory(provider,input.targetDocumentId);
    if(!history||history.token!==input.token||history.state!=='MOVED'||history.epoch!==0)return fail('STRUCTURED_MOVE_RECONCILIATION_STALE');
    const references=validateReferenceTravel(db,{result,history,undo:true,moved:new Set(result.movedIdentities)});
    if(!references.ok)return references;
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
  if(!history)return {ok:true,settledCopy:false};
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
    const pre=sourcePreimage(provider,input);if(!pre.ok)return pre;
    const target=provider.readCommitted(input.targetDocumentId);
    if(!target||target.revisionId!==input.targetRevision)return fail('STRUCTURED_MOVE_TARGET_STALE');
    if(!eligibleDomain(provider,pre.saved.document,target.document,input.domainKind,input.targetDomainKind))return fail('STRUCTURED_MOVE_SCOPE_MISMATCH');
    const dirty=id=>db.prepare('SELECT 1 FROM structured_working_drafts WHERE document_id=? AND dirty=1').get(id);
    if(dirty(input.sourceDocumentId)||dirty(input.targetDocumentId))return fail('STRUCTURED_MOVE_REQUIRES_CLEAN_DOCUMENTS');
    const moved=transferIdentities(pre.fragment),occupied=transferIdentities(target.document.blocks);
    if([...moved].some(value=>occupied.has(value)))return fail('STRUCTURED_MOVE_IDENTITY_OCCUPIED');
    if(hasContextualReference(pre.record.document.blocks)||hasContextualReference(target.document.blocks))return fail('STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED');
    const movedBlocks=[...pre.fragment];while(movedBlocks.length){const block=movedBlocks.pop();if(block.readerReference)return fail('STRUCTURED_MOVE_REFERENCE_CUSTODY_REQUIRED');movedBlocks.push(...(block.children||[]));}
    const references=prepareReferenceMoves(db,{sourceId:input.sourceDocumentId,targetId:input.targetDocumentId,sourceDomain:input.domainKind,targetDomain:input.targetDomainKind??input.domainKind,moved});
    if(!references.ok)return references;
    let blocks,inserted=[],cellIds=[];
    if(cell){
      if(!id(input.target?.tableId)||!ids(input.target?.cellIds))return fail('TABLE_PASTE_TARGET_UNAVAILABLE');
      const result=pasteCellClipboard(target.document.blocks,pre.sourceTable,pre.meta.cellIds,input.target.tableId,input.target.cellIds,{move:true});
      blocks=result.blocks;cellIds=result.cellIds;
    }else{
      const targetGap=exactGap(target.document.blocks,input.target);
      if(input.inlinePlacement&&typeof input.inlinePlacement.sourceHtml!=='string')return fail('INVALID_INLINE_PASTE_TARGET');
      const result=planStructuredClipboardInsertion(target.document.blocks,targetGap,cloneStructuredValue(pre.fragment),{treeKernel:STRUCTURED_TREE_KERNEL,mutationKernel:STRUCTURED_MUTATION_KERNEL,clone:cloneStructuredValue,occupied:new Set([...occupied,...moved]),inlinePlacement:input.inlinePlacement});
      if(!result.ok)return fail(result.code||'STRUCTURED_MOVE_TARGET_INVALID');
      blocks=result.blocks;inserted=pre.meta.roots;
    }
    const prepared=[],read=db.prepare('SELECT origin_document_id,holder_document_id FROM structured_transfer_custody WHERE document_id=? AND identity_id=?');
    for(const identityId of moved){
      const from=read.get(input.sourceDocumentId,identityId),to=read.get(input.targetDocumentId,identityId),originDocumentId=from?.origin_document_id||input.sourceDocumentId;
      if(from&&from.holder_document_id!==input.sourceDocumentId||to&&(to.origin_document_id!==originDocumentId||to.holder_document_id!==input.sourceDocumentId))return fail('STRUCTURED_TRANSFER_IDENTITY_OWNED_ELSEWHERE',{identityId});
      prepared.push({identityId,originDocumentId});
    }
    const update=db.prepare('UPDATE structured_transfer_custody SET holder_document_id=?,transfer_token=? WHERE origin_document_id=? AND identity_id=?');
    const insert=db.prepare('INSERT INTO structured_transfer_custody(document_id,identity_id,origin_document_id,holder_document_id,transfer_token) VALUES(?,?,?,?,?) ON CONFLICT(document_id,identity_id) DO UPDATE SET holder_document_id=excluded.holder_document_id,transfer_token=excluded.transfer_token');
    for(const {identityId,originDocumentId} of prepared){
      update.run(input.targetDocumentId,input.token,originDocumentId,identityId);
      for(const documentId of [input.sourceDocumentId,input.targetDocumentId])insert.run(documentId,identityId,originDocumentId,input.targetDocumentId,input.token);
    }
    const requestId='cep.structured.cross-move.commit.v1:'+input.sourceDocumentId+':'+input.token;
    const document={...target.document,blocks};
    const save=provider.saveStructuredDocument(document,{documentId:document.id,expectedRevision:target.revisionId,workingRevision:input.targetWorkingRevision+1,requestId,reason:'structured-cross-document-move'});
    if(!save.ok||!save.committed||save.duplicateReplay)throw Object.assign(Error(save.code||'STRUCTURED_MOVE_COMMIT_FAILED'),{code:save.code||'STRUCTURED_MOVE_COMMIT_FAILED'});
    const referenceReceipts=applyReferenceMoves(db,references.links,{revision:save.committedRevision});
    const result={requestDigest,token:input.token,kind:input.kind,sourceDocumentId:input.sourceDocumentId,sourceRevision:pre.saved.revisionId,targetDocumentId:input.targetDocumentId,targetBaseRevision:target.revisionId,targetCommittedRevision:save.committedRevision,targetDigest:save.digest,targetRequestId:requestId,inserted,cellIds,movedIdentities:[...moved],referenceMoves:references.links,referenceReceipts};
    const payload=canonicalJson(pre.saved.document);
    db.prepare('INSERT INTO structured_recovery_points(recovery_id,document_id,base_revision_id,working_revision,content_json,content_sha256,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run(resultId,input.sourceDocumentId,pre.saved.revisionId,Number(pre.record.working_revision)+1,encodeIndependentPayload(payload),sha256(payload),CROSS_MOVE_PREFIX+JSON.stringify(result),new Date().toISOString());
    db.prepare("INSERT INTO structured_cross_move_history(token,source_document_id,target_document_id,recovery_id,domain_kind,target_domain_kind,source_revision,target_revision,state) VALUES(?,?,?,?,?,?,?,?,'MOVED')").run(input.token,input.sourceDocumentId,input.targetDocumentId,resultId,input.domainKind,input.targetDomainKind??input.domainKind,pre.saved.revisionId,save.committedRevision);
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
  const expectedSource=undo?sourceAfter.document:before.document,expectedTarget=undo?targetAfter.document:targetBefore.document;
  const nextSource=undo?before.document:sourceAfter.document,nextTarget=undo?targetBefore.document:targetAfter.document;
  if(!sameDocument(source.document,expectedSource)||!sameDocument(target.document,expectedTarget))return fail('STRUCTURED_CROSS_HISTORY_STALE');
  const moved=new Set(result.movedIdentities),holder=undo?targetId:sourceId,nextHolder=undo?sourceId:targetId;
  const references=validateReferenceTravel(db,{result,history,undo,moved});if(!references.ok)return references;
  const fromIds=transferIdentities((undo?target.document:source.document).blocks),otherIds=transferIdentities((undo?source.document:target.document).blocks),nextIds=transferIdentities((undo?nextSource:nextTarget).blocks),nextOther=transferIdentities((undo?nextTarget:nextSource).blocks);
  const find=db.prepare('SELECT origin_document_id,holder_document_id FROM structured_transfer_custody WHERE document_id=? AND identity_id=?'),prepared=[];
  for(const value of moved){
   const a=find.get(sourceId,value),b=find.get(targetId,value);
   if(!a||!b||a.origin_document_id!==b.origin_document_id||a.holder_document_id!==holder||b.holder_document_id!==holder||!fromIds.has(value)||otherIds.has(value)||!nextIds.has(value)||nextOther.has(value))return fail('STRUCTURED_CROSS_HISTORY_CUSTODY_CONFLICT',{identityId:value});
   prepared.push([a.origin_document_id,value]);
  }
  const update=db.prepare('UPDATE structured_transfer_custody SET holder_document_id=?,transfer_token=? WHERE origin_document_id=? AND identity_id=?');
  for(const [origin,value] of prepared)update.run(nextHolder,token,origin,value);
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
  const referenceReceipts=applyReferenceMoves(db,references.links,{undo,epoch:history.epoch+1,revision:undo?sourceReceipt.revisionId:targetReceipt.revisionId});
  const custody=db.prepare('SELECT DISTINCT document_id FROM structured_transfer_custody WHERE transfer_token=?').all(token).map(value=>({documentId:value.document_id,lockedIds:lockedTransferIdentities(db,value.document_id)}));
  const coordinatedHistory={token,sourceDocumentId:sourceId,targetDocumentId:targetId,sourceRevision:sourceReceipt.revisionId,targetRevision:targetReceipt.revisionId,state:undo?'UNDONE':'MOVED',epoch:epoch+1,available:true};
  const reply={ok:true,persisted:true,committed:true,operation:'STRUCTURED_CROSS_DOCUMENT_HISTORY',action,requestId,source:sourceReceipt,target:targetReceipt,coordinatedHistory,custody,referenceReceipts};
  const changed=db.prepare('UPDATE structured_cross_move_history SET source_revision=?,target_revision=?,state=?,epoch=?,last_request_id=?,last_intent_digest=?,last_result_json=? WHERE token=? AND epoch=?').run(coordinatedHistory.sourceRevision,coordinatedHistory.targetRevision,coordinatedHistory.state,coordinatedHistory.epoch,requestId,digest,JSON.stringify(reply),token,epoch).changes;
  if(changed!==1)reject('STRUCTURED_CROSS_HISTORY_ATOMIC_UPDATE_FAILED');
  return reply;
 });}catch(error){return fail(error?.code||error?.message||'STRUCTURED_CROSS_HISTORY_COMMIT_FAILED');}
}
