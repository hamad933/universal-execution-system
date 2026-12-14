import {StructuredAssetProvider} from './structured-asset-provider.mjs';
import {validateStructuredBlocks} from '../../../dist/foundation/structured/schema-validation.js';
import {applyBlockContentPatch,applyStructuredTreeEdit,blockContentPatchTargets} from '../../../dist/foundation/structured/block-content-patch.js';
import {losslessJson} from '../../../dist/foundation/structured/json-text.js';
import {readCellCutIdentity,clearCellClipboard,moveCellClipboard,rebaseCellCutBefore} from '../../../dist/foundation/structured/cell-clipboard.js';
import {CROSS_MOVE_PREFIX,lockedTransferIdentities,transferCustodyIssue,transferCommittedCut,readCrossMoveHistory,travelCrossMoveHistory,verifyCommittedCutSource,resolveStructuredReferenceTarget} from './structured-cross-document-transfer.mjs';
import {StructuredWritePreparationWorker,canonicalJson,prepareStructuredWrite,sha256,verifyStructuredPayload,verifiedStructuredMetadata} from './structured-write-provider-preparation.mjs';
export {canonicalJson,sha256,verifyStructuredPayload,verifiedStructuredMetadata} from './structured-write-provider-preparation.mjs';
import {StructuredRevisionStorage,chunkedRevisionFormat,inlineRevisionFormat,encodeIndependentPayload,expandIndependentPayload,canCompareCapturedSaveWitness,sameCapturedSaveWitness} from './structured-revision-storage.mjs';
import {NOTES_RETENTION_MIGRATION,migrateNotesRetention} from './notes-retention-migration.mjs';
import {migrateW03Publications,W03_PUBLICATIONS_MIGRATION} from './w03-publications-migration.mjs';
import {migrateW03EnterprisePublications,W03_ENTERPRISE_PUBLICATIONS_MIGRATION} from './w03-enterprise-publications-migration.mjs';
import {migrateFormalReviewSchema,FORMAL_REVIEW_MIGRATION} from './formal-review-schema-migration.mjs';
import {migrateNotesIntentSchema,NOTES_INTENT_MIGRATION} from './notes-intent-schema-migration.mjs';
import {migrateDomainSlots,DOMAIN_SLOTS_MIGRATION} from './domain-slots-migration.mjs';
import {migrateNotesMetadata,NOTES_MIGRATION_IDENTITY} from './notes-metadata-migration.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createSqliteConnectionAdapter} from './sqlite-connection-adapter.mjs';
import {StructuredSearchIndex,draftSearchRevision,structuredSearchFragments} from './structured-search-index.mjs';
const STRUCTURED_TITLE_HEADERS_V27_SQL=readFileSync(new URL('./schema-structured-title-headers-v27.sql',import.meta.url),'utf8');
const STRUCTURED_ASSETS_V26_SQL=readFileSync(new URL('./schema-structured-assets-v26.sql',import.meta.url),'utf8');
const SEARCH_FRAGMENTS_V25_SQL=readFileSync(new URL('./schema-search-fragments-v25.sql',import.meta.url),'utf8');
const G1_SCHEMA_SQL=readFileSync(new URL('./schema-g1.sql',import.meta.url),'utf8');
const CORR2_SQL=readFileSync(new URL('./schema-corr2.sql',import.meta.url),'utf8');
const CORR4_SQL=readFileSync(new URL('./schema-corr4.sql',import.meta.url),'utf8');
const INTERNAL_CLOSURE_SQL=readFileSync(new URL('./schema-internal-closure.sql',import.meta.url),'utf8');
const OPERATIONS_V6_SQL=readFileSync(new URL('./schema-operations-v6.sql',import.meta.url),'utf8');
const AAR_OPERATION_V9_SQL=readFileSync(new URL('./schema-aar-operation-v9.sql',import.meta.url),'utf8');
const SCHEMA_SQL=readFileSync(new URL('./schema-v1.sql',import.meta.url),'utf8');
const MASTERY_V15_SQL=readFileSync(new URL('./schema-mastery-v15.sql',import.meta.url),'utf8');
const ORGANIZATION_V16_SQL=readFileSync(new URL('./schema-organization-projection-v1.sql',import.meta.url),'utf8');
const NOTE_CONTEXT_V17_SQL=readFileSync(new URL('./schema-note-context-links-v17.sql',import.meta.url),'utf8');
const NOTE_CONTEXT_V18_SQL=readFileSync(new URL('./schema-note-context-operations-v18.sql',import.meta.url),'utf8');
const ORGANIZATION_V19_SQL=readFileSync(new URL('./schema-organization-links-v19.sql',import.meta.url),'utf8');
const CATALOG_V20_SQL=readFileSync(new URL('./schema-structured-catalog-v20.sql',import.meta.url),'utf8');
const SEARCH_ROWIDS_V21_SQL=readFileSync(new URL('./schema-search-rowids-v21.sql',import.meta.url),'utf8');
// Pinned immutable historical source from independently verified B31 predecessor.
// A modern test runner is NOT an admissible historical creation witness.
const B31_WITNESS_REL='recovery-witnesses/B31_IMMUTABLE_R7_NOTES_CREATION.mjs';
const B31_WITNESS_SHA='68de5e3210c382f3af595b39d841cb6299145bd4e72a0a13fa38a87894ea077c';
const B31_PREDECESSOR_MANIFEST_SHA='ab253a1dbc874e1a652cb7676241153db92008e722cf79faf3851890e16d29d3';
export const B31_ORIGINAL_NOTES_SOURCE_WITNESS=Object.freeze({kind:'IMMUTABLE_B31_R7_NOTES_CREATION',sourceSHA256:B31_WITNESS_SHA,predecessorManifestSHA256:B31_PREDECESSOR_MANIFEST_SHA});
const nowIso=()=>new Date().toISOString();
function structuredWriteIssue(document,assets,admittedAssets=null){
  if(typeof document?.id!=='string'||!document.id)return {ok:false,code:'DOCUMENT_IDENTITY_MISMATCH'};
  const result=validateStructuredBlocks(document.blocks);
  if(!result.ok)return {ok:false,code:'INVALID_STRUCTURED_TREE',treeCode:result.issues[0].code};
  for(const assetId of result.assetIds||[]){
    if(assets.manifest(assetId)?.ready!==1)return {ok:false,code:'IMAGE_ASSET_NOT_READY',assetId};
    admittedAssets?.add(assetId);
  }
  return null;
}

export function structuredDocumentSearchText(document){
  const out=[String(document?.title??'')],pending=[...(document?.blocks||[])].reverse();
  while(pending.length){
    const block=pending.pop();
    out.push(String(block.title??''),String(block.html??'').replace(/<[^>]*>/g,' '),String(block.codeText??''),String(block.image?.alt??''),String(block.image?.caption??''),String(block.table?.caption??''));
    const children=block.children||[];
    for(let index=children.length-1;index>=0;index--)pending.push(children[index]);
  }
  return out.join(' ').replace(/\s+/g,' ').trim();
}
function hydrated(row){if(!row)return null;const document=verifyStructuredPayload(row,'structured_revisions'),storedRevisionPresent=Object.hasOwn(document,'revision'),storedDocumentRevision=document.revision;document.revision=String(row.revision_id);return {document,revisionId:String(row.revision_id),digest:String(row.content_sha256),storedRevisionPresent,...(storedRevisionPresent?{storedDocumentRevision}:{})}}
const METADATA_COVERING_V23_SQL=readFileSync(new URL('./schema-metadata-covering-v23.sql',import.meta.url),'utf8');
const REVISION_METADATA_V24_SQL=readFileSync(new URL('./schema-revision-metadata-v24.sql',import.meta.url),'utf8');
const DOMAIN_CATALOG_V22_SQL=readFileSync(new URL('./schema-domain-catalog-v22.sql',import.meta.url),'utf8');
const NOTE_CONTEXT_POLICY_V28_SQL=readFileSync(new URL('./schema-note-collection-context-policy-v28.sql',import.meta.url),'utf8');
const STRUCTURED_REVISION_SEQUENCE_V30_SQL=readFileSync(new URL('./schema-structured-revision-sequence-v30.sql',import.meta.url),'utf8');
const SEARCH_DRAFT_OVERLAYS_V29_SQL=readFileSync(new URL('./schema-search-draft-overlays-v29.sql',import.meta.url),'utf8');
const STRUCTURED_REVISION_CHUNKS_V31_SQL=readFileSync(new URL('./schema-structured-revision-chunks-v31.sql',import.meta.url),'utf8');
const NOTE_SEARCH_EPOCH_V32=[32,'transactional-notes-search-epoch',readFileSync(new URL('./schema-note-search-epoch-v32.sql',import.meta.url),'utf8')];
const STRUCTURED_TRANSFER_V33=[33,'structured-transfer-identity-custody',readFileSync(new URL('./schema-structured-transfer-custody-v33.sql',import.meta.url),'utf8')];
const STRUCTURED_CROSS_HISTORY_V34=[34,'structured-cross-document-paired-history',readFileSync(new URL('./schema-structured-cross-history-v34.sql',import.meta.url),'utf8')];
const STRUCTURED_REFERENCE_INDEX_V35=[35,'structured-reference-custody-indexes',readFileSync(new URL('./schema-structured-reference-index-v35.sql',import.meta.url),'utf8')];
const draftFormat='cep.structured.checkpoint.v1',draftPrefix='{"!structuredDraft":';
const draftBaseCacheBytes=64*1024*1024;
const isCompactDraft=row=>row?.content_json?.startsWith(draftPrefix);
function draftCheckpoint(row){
  if(sha256(row.content_json)!==row.content_sha256)throw Error('CONTENT_DIGEST_MISMATCH');
  const stored=JSON.parse(row.content_json);
  if(stored['!structuredDraft']!==draftFormat||stored.documentId!==row.document_id||stored.baseRevisionId!==row.base_revision_id)throw Error('DRAFT_CHECKPOINT_IDENTITY_MISMATCH');
  return stored;
}
export class CepSqlitePersistenceProvider{
  #savedSearchProjections=new WeakMap();
  #verifiedDraftBases=new Map();
  #verifiedDraftBaseBytes=0;
  #draftBaseDataVersion=null;
  #verifiedMetadataEpoch=null;
  #verifiedRevisionMetadata=new Map();
  savedSearchProjection(receipt){return this.#savedSearchProjections.get(receipt)||null;}
  constructor({databasePath,faultMode='none'}={}){
    const started=performance.now();
    this.driverId='node:sqlite';this.databasePath=databasePath;this.connection=createSqliteConnectionAdapter({databasePath});this.faultMode=faultMode;
    const connected=performance.now();
    const schemas=[[1,'schema-v1',SCHEMA_SQL],[2,'schema-g1',G1_SCHEMA_SQL],[4,'corr2-reconciliation-operation-ledger',CORR2_SQL],[5,'corr4-backup-operational-ledger',CORR4_SQL],[6,'corr4-operational-owner-authority',OPERATIONS_V6_SQL],[7,'internal-evidence-relations-owner',INTERNAL_CLOSURE_SQL],[9,'aar-operations-idempotency',AAR_OPERATION_V9_SQL],[15,'internal-governed-mastery',MASTERY_V15_SQL],[16,'indexed-organization-current-projection',ORGANIZATION_V16_SQL],[17,'typed-note-collection-context-links',NOTE_CONTEXT_V17_SQL],[18,'typed-context-association-idempotency',NOTE_CONTEXT_V18_SQL],[19,'typed-organization-advisory-links',ORGANIZATION_V19_SQL],[20,'revision-bound-structured-title-projection',CATALOG_V20_SQL],[21,'indexed-fts-identity-locators',SEARCH_ROWIDS_V21_SQL],[22,'revision-bound-domain-navigation-catalog',DOMAIN_CATALOG_V22_SQL],[23,'covering-large-payload-metadata',METADATA_COVERING_V23_SQL],[24,'covering-causal-revision-metadata',REVISION_METADATA_V24_SQL],[25,'revision-bound-incremental-search-fragments',SEARCH_FRAGMENTS_V25_SQL],[26,'canonical-document-asset-chunks',STRUCTURED_ASSETS_V26_SQL],[27,'depth-independent-structured-revision-titles',STRUCTURED_TITLE_HEADERS_V27_SQL],[28,'typed-note-collection-context-policy',NOTE_CONTEXT_POLICY_V28_SQL],[29,'revision-bound-sparse-draft-search',SEARCH_DRAFT_OVERLAYS_V29_SQL],[30,'transactional-structured-revision-sequence',STRUCTURED_REVISION_SEQUENCE_V30_SQL],[31,'exact-structured-revision-chunks',STRUCTURED_REVISION_CHUNKS_V31_SQL],NOTE_SEARCH_EPOCH_V32,STRUCTURED_TRANSFER_V33,STRUCTURED_CROSS_HISTORY_V34,STRUCTURED_REFERENCE_INDEX_V35,[36,'native-appliance-runtime',readFileSync(new URL('./schema-native-appliances-v36.sql',import.meta.url),'utf8')]];
    try{
      // Acquire the write lock before observing receipts. All migrations and their
      // checks are one atomic startup operation, including nested migration owners.
      this.connection.transaction(()=>{
        const exists=this.connection.prepare("SELECT 1 FROM sqlite_master WHERE name='schema_migrations'").get();
        const applied=exists?this.migrationHistory():[],versions=new Set(applied.map(row=>Number(row.version)));
        for(const row of applied){
          const version=Number(row.version),expected=version===14?W03_ENTERPRISE_PUBLICATIONS_MIGRATION:version===13?NOTES_RETENTION_MIGRATION:version===12?W03_PUBLICATIONS_MIGRATION:version===11?NOTES_INTENT_MIGRATION:version===10?FORMAL_REVIEW_MIGRATION:version===8?DOMAIN_SLOTS_MIGRATION:version===3?NOTES_MIGRATION_IDENTITY:schemas.find(x=>x[0]===version);
          if(!expected||row.name!==expected[1]||row.checksum!==([3,8,10,11,12,13,14].includes(version)?expected[2]:sha256(expected[2])))throw Object.assign(Error('SCHEMA_MIGRATION_IDENTITY_MISMATCH'),{code:'SCHEMA_MIGRATION_IDENTITY_MISMATCH',version:row.version});
        }
        for(const [version,name,sql] of schemas){
          if(version===22||version===23||version===32||versions.has(version))continue;
          this.connection.exec(sql);
          this.connection.prepare('INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(version,name,sha256(sql),nowIso());
        }
        if(this.faultMode==='migration-before-commit')throw Object.assign(Error('INJECTED_MIGRATION_INTERRUPTION'),{code:'INJECTED_MIGRATION_INTERRUPTION'});
        migrateNotesMetadata(this.connection);migrateDomainSlots(this.connection,canonicalJson);if(!this.connection.prepare('SELECT 1 FROM schema_migrations WHERE version=22').get()){this.connection.exec(DOMAIN_CATALOG_V22_SQL);this.connection.prepare('INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(22,'revision-bound-domain-navigation-catalog',sha256(DOMAIN_CATALOG_V22_SQL),nowIso());}if(!this.connection.prepare('SELECT 1 FROM schema_migrations WHERE version=23').get()){this.connection.exec(METADATA_COVERING_V23_SQL);this.connection.prepare('INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(23,'covering-large-payload-metadata',sha256(METADATA_COVERING_V23_SQL),nowIso());}migrateFormalReviewSchema(this.connection);migrateNotesIntentSchema(this.connection);migrateW03Publications(this.connection);migrateW03EnterprisePublications(this.connection);migrateNotesRetention(this.connection);
        if(!versions.has(32)){
          const [version,name,sql]=NOTE_SEARCH_EPOCH_V32;
          this.connection.exec(sql);
          this.connection.prepare('INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(version,name,sha256(sql),nowIso());
        }
        // Admit the required runtime projections even when their migration
        // receipts allow DDL replay to be skipped.
        this.connection.prepare(`SELECT o.draft_revision_id,s.last_sequence,e.revision
          FROM structured_fragment_draft_overlays o,structured_revision_sequence_heads s,note_search_epoch e LIMIT 0`);
        if(!this.connection.prepare('SELECT revision FROM note_search_epoch WHERE singleton=1').get())throw Error('NOTE_SEARCH_EPOCH_ROW_MISSING');
      });
      const migrated=performance.now();
      this.revisionStorage=new StructuredRevisionStorage(this.connection);
      this.searchIndex=new StructuredSearchIndex(this.connection);
      this.assets=new StructuredAssetProvider(this.connection);
      this.startupTiming={connectionMs:connected-started,migrationMs:migrated-connected,providerInitializationMs:performance.now()-migrated};
    }catch(error){this.connection.close();throw error;}
  }
  #structuredWriteWorker=new StructuredWritePreparationWorker();
  close(){this.#structuredWriteWorker.close();this.connection.close()}
  integrityCheck(){return this.connection.prepare('PRAGMA integrity_check').all()}
  foreignKeyCheck(){return this.connection.prepare('PRAGMA foreign_key_check').all()}
  currentRevision(documentId){return this.connection.prepare('SELECT current_revision_id FROM structured_documents WHERE document_id=?').get(documentId)?.current_revision_id}
  documentRevisionState(documentId){
    const row=this.connection.prepare(`SELECT d.document_id,d.current_revision_id,r.revision_id AS stored_revision_id
      FROM structured_documents d LEFT JOIN structured_revisions r
        ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id
      WHERE d.document_id=?`).get(documentId);
    if(!row)return {state:'MISSING',documentId};
    if(row.current_revision_id==null)return {state:'RESERVED',documentId};
    if(row.stored_revision_id==null)return {state:'BROKEN_CURRENT_REVISION',documentId,currentRevision:String(row.current_revision_id)};
    return {state:'COMMITTED',documentId,currentRevision:String(row.current_revision_id)};
  }
  #assertReadablePointer(documentId){const state=this.documentRevisionState(documentId);if(state.state==='BROKEN_CURRENT_REVISION')throw Object.assign(Error('DOCUMENT_REVISION_INTEGRITY_FAILURE'),{code:'DOCUMENT_REVISION_INTEGRITY_FAILURE',...state});return state}
  listRevisions(documentId,{metadataOnly=false}={}){
    if(typeof documentId!=='string'||!documentId.trim())throw Error('DOCUMENT_ID_REQUIRED');
    const state=this.#assertReadablePointer(documentId);
    if(state.state==='MISSING'||state.state==='RESERVED')return null;
    const chain=this.committedChainAudit(documentId,{metadataOnly});
    if(chain.issues.length)throw Object.assign(Error('DOCUMENT_REVISION_INTEGRITY_FAILURE'),{code:'DOCUMENT_REVISION_INTEGRITY_FAILURE',issues:chain.issues});
    // A causal walk from the committed HEAD, not an insertion or wall-clock sort.
    // Reconstructed historical roots may have no historically verified timestamp.
    const metadata=new Map(this.connection.prepare('SELECT revision_id,parent_revision_id,content_sha256,reason,committed_at,provenance_json FROM structured_revisions WHERE document_id=?').all(documentId).map(row=>[row.revision_id,row]));
    const revisions=chain.revisionIds.map(revisionId=>{
      const row=metadata.get(revisionId);
      const provenance=JSON.parse(row.provenance_json);
      const reconstructed=provenance.kind==='EVIDENCE_BOUND_RECONSTRUCTED_ROOT';
      return {revisionId:row.revision_id,parentRevisionId:row.parent_revision_id,digest:row.content_sha256,reason:row.reason,
        committedAt:row.committed_at||null,originalTimestampVerified:!reconstructed,
        ...(reconstructed?{historyClass:'EVIDENCE_BOUND_RECONSTRUCTED_HISTORY',reconstructedAt:provenance.reconstructedAt||null}:{} )};
    });
    return {documentId,currentRevision:state.currentRevision,revisions,order:'CAUSAL_HEAD_TO_ROOT',integrityScope:metadataOnly?'CAUSAL_METADATA_ONLY_CONTENT_VERIFIED_ON_OPEN':'FULL_REVISION_CHAIN_CONTENT_VERIFIED'};
  }
  revisionCount(documentId){return Number(this.connection.prepare('SELECT count(*) AS n FROM structured_revisions WHERE document_id=?').get(documentId)?.n??0)}
  nextCommittedRevisionSequence(documentId,{metadataOnly=false}={}){
    // Normal saves call within BEGIN IMMEDIATE. The witness is installed only
    // after a validated append, pointer CAS and receipt insert, in that same
    // transaction. Triggers invalidate it on revision, receipt or pointer
    // mutations including a different connection. Explicit full audits retain
    // their original contract; missing legacy witnesses adopt on demand.
    if(metadataOnly){
      const cached=this.connection.prepare(`SELECT h.last_sequence,h.revision_id,r.content_sha256 FROM structured_revision_sequence_heads h
        JOIN structured_documents d ON d.document_id=h.document_id AND d.current_revision_id=h.revision_id
        JOIN structured_revisions r ON r.document_id=h.document_id AND r.revision_id=h.revision_id WHERE h.document_id=?`).get(documentId);
      if(cached){
        const match=/^p([0-9]{8})-([a-f0-9]{12})$/.exec(cached.revision_id),last=Number(cached.last_sequence);
        if(!match||Number(match[1])!==last||match[2]!==String(cached.content_sha256).slice(0,12)||!Number.isSafeInteger(last)||last<1)
          throw Object.assign(Error('REVISION_SEQUENCE_WITNESS_INVALID'),{code:'REVISION_SEQUENCE_WITNESS_INVALID'});
        if(last>=99999999)throw Object.assign(Error('REVISION_SEQUENCE_EXHAUSTED'),{code:'REVISION_SEQUENCE_EXHAUSTED'});
        return last+1;
      }
    }
    const chain=this.committedChainAudit(documentId,{metadataOnly});
    if(!chain.head||chain.issues.length)throw Object.assign(Error('DOCUMENT_REVISION_INTEGRITY_FAILURE'),{code:'DOCUMENT_REVISION_INTEGRITY_FAILURE',issues:chain.issues});
    let max=0;
    for(const revisionId of chain.revisionIds){
      const match=/^p([0-9]{8})-[a-f0-9]{12}$/.exec(revisionId);
      if(match)max=Math.max(max,Number(match[1]));
      else if(/^r[0-9]+$/.test(revisionId))max=Math.max(max,Number(revisionId.slice(1)));
      else {
        // Only an owned bootstrap causal root establishes the initial sequence.
        // Named local roots remain valid after the first numeric successor save.
        const root=this.connection.prepare('SELECT parent_revision_id,reason FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,revisionId);
        if(revisionId!==chain.revisionIds.at(-1)||root?.parent_revision_id!==null||!['baseline-bind','lazy-baseline-bind'].includes(root.reason))throw Object.assign(Error('REVISION_SEQUENCE_UNPROVEN'),{code:'REVISION_SEQUENCE_UNPROVEN'});
        max=Math.max(max,1);
      }
    }
    // Prevent reuse of a previously acknowledged sequence even when its row
    // has been lost. Reject conflicting receipt identities rather than guessing.
    for(const {result_json} of this.connection.prepare('SELECT result_json FROM structured_save_requests WHERE document_id=?').all(documentId)){
      let result;try{result=JSON.parse(result_json)}catch{throw Object.assign(Error('REVISION_RECEIPT_UNVERIFIED'),{code:'REVISION_RECEIPT_UNVERIFIED'});}
      const match=/^p([0-9]{8})-([a-f0-9]{12})$/.exec(result.committedRevision||'');
      if(!match||!result.committed||!result.ok||result.digest?.slice(0,12)!==match[2])throw Object.assign(Error('REVISION_RECEIPT_UNVERIFIED'),{code:'REVISION_RECEIPT_UNVERIFIED'});
      max=Math.max(max,Number(match[1]));
    }
    if(!Number.isSafeInteger(max)||max>=99999999)throw Object.assign(Error('REVISION_SEQUENCE_EXHAUSTED'),{code:'REVISION_SEQUENCE_EXHAUSTED'});
    // A historical receipt that exceeds a numeric current parent is not a
    // license to skip a number and manufacture a causally invalid successor.
    const parent=/^p([0-9]{8})-[a-f0-9]{12}$/.exec(chain.head);
    if(parent&&Number(parent[1])!==max)throw Object.assign(Error('REVISION_CAUSAL_SEQUENCE_CONFLICT'),{code:'REVISION_CAUSAL_SEQUENCE_CONFLICT'});
    return max+1;
  }
  #recordRevisionSequence(documentId,revisionId,sequence){
    this.connection.prepare(`INSERT INTO structured_revision_sequence_heads(document_id,revision_id,last_sequence) VALUES(?,?,?)
      ON CONFLICT(document_id) DO UPDATE SET revision_id=excluded.revision_id,last_sequence=excluded.last_sequence`).run(documentId,revisionId,sequence);
  }
  #rememberRevisionMetadata(metadata,epoch){
    if(!metadata||epoch===null||Number(this.connection.transactionDepth||0)>0||this.integrityReadEpoch()!==epoch)return;
    if(this.#verifiedMetadataEpoch!==epoch){this.#verifiedRevisionMetadata.clear();this.#verifiedMetadataEpoch=epoch;}
    const key=JSON.stringify([metadata.documentId,metadata.revisionId]);
    // Small metadata-only witness. No document bodies or persisted trust cache.
    this.#verifiedRevisionMetadata.delete(key);this.#verifiedRevisionMetadata.set(key,Object.freeze({...metadata}));
    if(this.#verifiedRevisionMetadata.size>256)this.#verifiedRevisionMetadata.delete(this.#verifiedRevisionMetadata.keys().next().value);
  }
  #readRevisionMetadata(documentId,revisionId=null){
    const exact=revisionId!==null,params=exact?[documentId,revisionId]:[documentId];
    const source=exact?' FROM structured_revisions r WHERE r.document_id=? AND r.revision_id=?':' FROM structured_documents d JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id WHERE d.document_id=?';
    const columns='SELECT r.document_id,r.revision_id,r.content_sha256';
    // Never publish or consume an in-memory witness from a transaction that
    // can still roll back. First verification of each epoch reads real bytes.
    const epoch=Number(this.connection.transactionDepth||0)>0?null:this.integrityReadEpoch();
    if(epoch!==null&&this.#verifiedMetadataEpoch===epoch&&this.#verifiedRevisionMetadata.size){
      const row=this.connection.prepare(columns+source).get(...params);
      const key=row&&JSON.stringify([String(row.document_id),String(row.revision_id)]),witness=key&&this.#verifiedRevisionMetadata.get(key);
      if(witness&&witness.digest===String(row.content_sha256)&&this.integrityReadEpoch()===epoch)
        return {...witness,integrityScope:'STORED_BYTES_VERIFIED_AT_UNCHANGED_CONNECTION_EPOCH'};
    }
    const metadata=verifiedStructuredMetadata(this.revisionStorage.expand(this.connection.prepare(columns+',r.content_json,r.format_version'+source).get(...params)));
    this.#rememberRevisionMetadata(metadata,epoch);return metadata;
  }
  readCommitted(documentId,{metadataOnly=false}={}){const state=this.#assertReadablePointer(documentId);if(state.state!=='COMMITTED')return null;if(metadataOnly)return this.#readRevisionMetadata(documentId);const row=this.connection.prepare('SELECT d.document_id,d.current_revision_id AS revision_id,r.content_json,r.content_sha256,r.format_version FROM structured_documents d JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id WHERE d.document_id=?').get(documentId);return hydrated(this.revisionStorage.expand(row))}
  integrityReadEpoch(){return String(this.connection.prepare('PRAGMA data_version').get().data_version)+':'+String(this.connection.prepare('SELECT total_changes() AS n').get().n);}
  verifyCommittedIntegrity(documentId,epoch=this.integrityReadEpoch()){
    // Cache only successful integrity assertions, never bodies or mutable drafts.
    // Own writes and other SQLite connections independently invalidate the epoch.
    if(this.integrityVerificationEpoch!==epoch){this.integrityVerificationEpoch=epoch;this.integrityVerifications=new Map();}
    const revision=this.currentRevision(documentId);if(this.integrityVerifications.get(documentId)===revision&&revision)return true;
    if(!this.readCommitted(documentId))throw Object.assign(Error('NOTE_CONTENT_MISSING'),{code:'NOTE_CONTENT_MISSING'});
    if(this.integrityVerifications.size>=1000)this.integrityVerifications.clear();this.integrityVerifications.set(documentId,revision);return true;
  }
  bootstrap(document,{domainKind='structured',surface='unknown',provenance:sourceProvenance={},sourceKind=domainKind}={}){
    return this.connection.transaction(()=>{
      const state=this.#assertReadablePointer(document.id);
      if(state.state==='COMMITTED'){const existing=this.readCommitted(document.id);return {ok:true,created:false,...existing,semanticOwner:'StructuredTransactionHistoryRecoveryOwner'}}
      if(state.state==='RESERVED')throw Object.assign(Error('DOCUMENT_ID_RESERVED'),{code:'DOCUMENT_ID_RESERVED',documentId:document.id});
      const issue=structuredWriteIssue(document,this.assets);if(issue)return issue;
      const payload=canonicalJson(document),digest=sha256(payload),revisionId=String(document.revision),provenance=canonicalJson({kind:'CURRENT_STRUCTURED_SEMANTIC_OWNER_BASELINE',domainKind,surface,...sourceProvenance});
      this.connection.prepare('INSERT INTO structured_documents(document_id,current_revision_id,provenance_json,source_kind,updated_at) VALUES(?,?,?,?,?)').run(document.id,null,provenance,String(sourceKind||domainKind),nowIso());this.connection.prepare('INSERT INTO structured_revisions(document_id,revision_id,parent_revision_id,content_json,content_sha256,format_version,provenance_json,reason,committed_at) VALUES(?,?,?,?,?,?,?,?,?)').run(document.id,revisionId,null,payload,digest,'cep.structured-blocks.v1',provenance,'baseline-bind',nowIso());this.#recordRevisionTitle(document.id,revisionId,digest,document.title);this.connection.prepare('UPDATE structured_documents SET current_revision_id=?,updated_at=? WHERE document_id=?').run(revisionId,nowIso(),document.id);this.#replaceFts(document.id,revisionId,document,{fresh:true});
      return {ok:true,created:true,document:{...document,revision:revisionId},revisionId,digest,semanticOwner:'StructuredTransactionHistoryRecoveryOwner'}
    });
  }
  #insertRevision(documentId,revisionId,parent,payload,digest,provenance,reason,committedAt,plan=this.revisionStorage.prepare(payload)){
    const bytes=plan;
    this.connection.prepare(`INSERT INTO structured_revisions
      (document_id,revision_id,parent_revision_id,content_json,content_sha256,format_version,provenance_json,reason,committed_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(documentId,revisionId,parent,bytes?'{}':payload,digest,bytes?chunkedRevisionFormat:inlineRevisionFormat,provenance,reason,committedAt);
    return bytes?this.revisionStorage.write(documentId,revisionId,bytes):null;
  }
  #recordRevisionTitle(documentId,revisionId,digest,title){
    const binding=typeof title==='string'||typeof title==='number'?title:typeof title==='boolean'?Number(title):title==null?null:canonicalJson(title);
    this.connection.prepare('INSERT INTO structured_revision_titles(document_id,revision_id,content_sha256,title) VALUES(?,?,?,?)').run(documentId,revisionId,digest,binding);
  }
  #replaceFts(documentId,revisionId,document){return this.searchIndex.replaceDocument(document,'committed',revisionId);}
  #replaceLegacyFts(documentId,revisionId,document,{fresh=false}={}){
    const text=structuredDocumentSearchText(document);let rowid=this.connection.prepare('SELECT fts_rowid FROM structured_search_rowids WHERE document_id=?').get(documentId)?.fts_rowid;
    if(rowid!==undefined&&this.connection.prepare('UPDATE structured_fts SET revision_id=?,content_text=? WHERE rowid=? AND document_id=?').run(revisionId,text,rowid,documentId).changes)return text;
    const existing=fresh?[]:this.connection.prepare('SELECT rowid FROM structured_fts WHERE document_id=? LIMIT 2').all(documentId);
    if(existing.length>1)throw Object.assign(Error('STRUCTURED_FTS_DUPLICATE_IDENTITY'),{code:'STRUCTURED_FTS_DUPLICATE_IDENTITY'});
    if(existing.length){rowid=existing[0].rowid;this.connection.prepare('UPDATE structured_fts SET revision_id=?,content_text=? WHERE rowid=? AND document_id=?').run(revisionId,text,rowid,documentId);}
    else rowid=Number(this.connection.prepare('INSERT INTO structured_fts(document_id,revision_id,content_text) VALUES(?,?,?)').run(documentId,revisionId,text).lastInsertRowid);
    this.connection.prepare('INSERT INTO structured_search_rowids(document_id,fts_rowid) VALUES(?,?) ON CONFLICT(document_id) DO UPDATE SET fts_rowid=excluded.fts_rowid').run(documentId,rowid);
    return text;
  }

  documentProvenance(documentId){const row=this.connection.prepare('SELECT document_id,current_revision_id,provenance_json,source_kind,updated_at FROM structured_documents WHERE document_id=?').get(documentId);return row?{...row,provenance:JSON.parse(String(row.provenance_json))}:null}
  // Only a current-run fixture explicitly written through THIS provider may be
  // removed; normal structured documents have no generic hard-delete API.
  cleanupTestOwnedDocument({documentId,testRunId,expectedRevision,confirmed=false}={}){
    if(!confirmed||typeof testRunId!=='string'||!/^[0-9a-f-]{36}$/.test(testRunId)||
       ![`cep-test-${testRunId}-storage`,`library-local-${testRunId}`,`learn-local-${testRunId}`].includes(documentId))
      throw Object.assign(Error('STRUCTURED_TEST_CLEANUP_SCOPE_REQUIRED'),{code:'STRUCTURED_TEST_CLEANUP_SCOPE_REQUIRED'});
    return this.connection.transaction(()=>{
      const current=this.documentProvenance(documentId);
      if(!current)return {ok:true,testOwned:true,alreadyAbsent:true,documentId};
      if(current.source_kind!=='cep-test-fixture'||current.provenance?.testRunId!==testRunId)
        throw Object.assign(Error('STRUCTURED_TEST_OWNERSHIP_CONFLICT'),{code:'STRUCTURED_TEST_OWNERSHIP_CONFLICT'});
      if(current.current_revision_id!==expectedRevision)
        throw Object.assign(Error('STRUCTURED_TEST_REVISION_CONFLICT'),{code:'STRUCTURED_TEST_REVISION_CONFLICT'});
      if(this.connection.prepare('SELECT 1 FROM note_catalog WHERE document_id=?').get(documentId))
        throw Object.assign(Error('STRUCTURED_TEST_RELATED_NOTE_PRESERVATION'),{code:'STRUCTURED_TEST_RELATED_NOTE_PRESERVATION'});
      if(this.connection.prepare('SELECT 1 FROM note_context_links WHERE document_id=?').get(documentId)||this.connection.prepare('SELECT 1 FROM user_organization_nodes WHERE document_id=?').get(documentId))
        throw Object.assign(Error('STRUCTURED_TEST_ORGANIZATION_REFERENCE_PRESERVATION'),{code:'STRUCTURED_TEST_ORGANIZATION_REFERENCE_PRESERVATION'});
      this.searchIndex.clear(documentId);this.connection.prepare('DELETE FROM structured_fts WHERE document_id=?').run(documentId);
      const receipt=this.connection.prepare('DELETE FROM structured_documents WHERE document_id=? AND current_revision_id=?').run(documentId,expectedRevision);
      if(receipt.changes!==1)throw Error('STRUCTURED_TEST_DELETE_CAS_CONFLICT');
      return {ok:true,testOwned:true,deleted:true,documentId,revisionId:expectedRevision};
    });
  }

  // Current titles are committed document content, not immutable bootstrap provenance.
  // Project only the selected revision's title: no whole-document hydration or write.
  listDocuments(){return this.connection.prepare(`SELECT d.document_id,d.current_revision_id,d.provenance_json,d.source_kind,d.updated_at,c.title,
    CASE WHEN r.revision_id IS NULL THEN 'BROKEN_CURRENT_REVISION' WHEN c.revision_id IS NOT d.current_revision_id THEN 'BROKEN_CATALOG_REVISION' ELSE 'COMMITTED' END AS integrity_state
    FROM structured_documents d LEFT JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id
    LEFT JOIN structured_document_catalog c ON c.document_id=d.document_id
    WHERE d.current_revision_id IS NOT NULL ORDER BY d.document_id`).all().map(row=>({...row,provenance:JSON.parse(String(row.provenance_json))}));}
  documentChoices({kind,query='',exclude='',limit=30}={}){
    if(!['library','learn'].includes(kind)||typeof query!=='string'||query.length>240||typeof exclude!=='string'||exclude.length>512){
      throw Error('DOCUMENT_CHOICE_SCOPE_INVALID');
    }
    const needle=query.trim().toLowerCase(),size=Math.max(1,Math.min(80,Math.trunc(Number(limit)||30)));
    const rows=this.connection.prepare(`
      SELECT d.document_id AS id,d.current_revision_id AS revision,c.title,d.source_kind AS kind
      FROM structured_documents d
      JOIN structured_document_catalog c ON c.document_id=d.document_id AND c.revision_id=d.current_revision_id
      JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id
      WHERE d.source_kind=? AND d.document_id<>? AND (?='' OR instr(lower(d.document_id),?)>0 OR instr(lower(c.title),?)>0)
      ORDER BY (lower(d.document_id)=?) DESC,(lower(c.title)=?) DESC,c.title COLLATE NOCASE,d.document_id LIMIT ?`
    ).all(kind,exclude,needle,needle,needle,needle,needle,size+1);
    return {ok:true,rows:rows.slice(0,size),more:rows.length>size};
  }
  tableCounts(){const names=['structured_documents','structured_revisions','structured_working_drafts','structured_recovery_points','import_staging','structured_save_requests','structured_fts'];return Object.fromEntries(names.map(name=>[name,Number(this.connection.prepare(`SELECT count(*) AS n FROM ${name}`).get()?.n??0)]))}
  migrationHistory(){return this.connection.prepare('SELECT version,name,checksum,applied_at FROM schema_migrations ORDER BY version').all()}
  committedTruthFingerprint(){const rows=this.connection.prepare('SELECT d.document_id,d.current_revision_id,d.provenance_json,d.source_kind,r.content_sha256,r.content_json FROM structured_documents d LEFT JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id WHERE d.current_revision_id IS NOT NULL ORDER BY d.document_id').all();return sha256(canonicalJson(rows.map(row=>{
    const {format_version,...logical}=this.revisionStorage.expand({...row,revision_id:row.current_revision_id});
    delete logical.revision_id;
    return logical;
  })))}
  // Trace the *actual current parent chain*. Physical SQLite integrity and an
  // existing head row do not establish logical history or payload authenticity.
  committedChainAudit(documentId,{metadataOnly=false}={}){
    const head=this.currentRevision(documentId),visited=new Set(),issues=[];
    const all=this.connection.prepare(`SELECT document_id,revision_id,parent_revision_id,content_sha256${metadataOnly?'':',content_json,format_version'} FROM structured_revisions WHERE document_id=?`).all(documentId);
    const byId=new Map(all.map(r=>[r.revision_id,r]));
    let revisionId=head,depth=0,child=null;
    while(revisionId!=null){
      if(visited.has(revisionId)){issues.push({code:'REVISION_PARENT_CYCLE',documentId,revisionId});break;}
      visited.add(revisionId);
      const row=byId.get(revisionId);
      if(!row){issues.push({code:'MISSING_REVISION_PARENT_OR_HEAD',documentId,revisionId});break;}
      try{if(!metadataOnly)verifyStructuredPayload(this.revisionStorage.expand(row),'structured_revisions',documentId)}
      catch{issues.push({code:'REVISION_CONTENT_DIGEST_MISMATCH',documentId,revisionId});}
      const seq=/^p([0-9]{8})-([a-f0-9]{12})$/.exec(revisionId);
      if(seq&&seq[2]!==String(row.content_sha256).slice(0,12))issues.push({code:'REVISION_ID_DIGEST_CONFLICT',documentId,revisionId});
      const childSeq=child&&/^p([0-9]{8})-/.exec(child);
      if(seq&&childSeq&&Number(childSeq[1])!==Number(seq[1])+1)issues.push({code:'REVISION_CAUSAL_SEQUENCE_CONFLICT',documentId,revisionId,child});
      if(row.parent_revision_id===revisionId){issues.push({code:'REVISION_SELF_PARENT',documentId,revisionId});break;}
      if(row.parent_revision_id&&!byId.has(row.parent_revision_id)){
        const other=this.connection.prepare('SELECT document_id FROM structured_revisions WHERE revision_id=? AND document_id<>? LIMIT 1').get(row.parent_revision_id,documentId);
        if(other)issues.push({code:'REVISION_PARENT_WRONG_DOCUMENT',documentId,revisionId,parentRevisionId:row.parent_revision_id});
      }
      child=revisionId;revisionId=row.parent_revision_id;depth++;
      if(depth>100000){issues.push({code:'REVISION_CHAIN_DEPTH_LIMIT',documentId});break;}
    }
    for(const row of all)if(!visited.has(row.revision_id))issues.push({code:'REVISION_DISCONNECTED_OR_AMBIGUOUS_BRANCH',documentId,revisionId:row.revision_id});
    // A corrupted parent chain cannot be accepted merely because the current
    // revision row and the physical SQLite database remain readable.
    return {documentId,head,depth,issues,revisionIds:[...visited]};
  }
  logicalIntegrityReport(){
    const brokenPointers=this.connection.prepare(`SELECT d.document_id,d.current_revision_id FROM structured_documents d
      LEFT JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id
      WHERE d.current_revision_id IS NOT NULL AND r.revision_id IS NULL ORDER BY d.document_id`).all();
    const reservations=this.connection.prepare('SELECT document_id FROM structured_documents WHERE current_revision_id IS NULL ORDER BY document_id').all();
    const chains=this.connection.prepare('SELECT document_id FROM structured_documents WHERE current_revision_id IS NOT NULL ORDER BY document_id').all().map(row=>this.committedChainAudit(row.document_id));
    const invalidRevisionChains=chains.flatMap(chain=>chain.issues);
    const staleFts=this.connection.prepare(`SELECT f.document_id,f.revision_id FROM structured_fts f
      LEFT JOIN structured_documents d ON d.document_id=f.document_id
      LEFT JOIN structured_revisions r ON r.document_id=f.document_id AND r.revision_id=f.revision_id
      WHERE (d.document_id IS NULL OR r.revision_id IS NULL OR d.current_revision_id<>f.revision_id) AND NOT EXISTS(SELECT 1 FROM structured_fragment_heads h WHERE h.document_id=d.document_id AND h.scope='committed' AND h.revision_id=d.current_revision_id) ORDER BY f.document_id`).all();
    const missingFts=this.connection.prepare(`SELECT d.document_id,d.current_revision_id AS revision_id FROM structured_documents d
      JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id
      LEFT JOIN structured_fts f ON f.document_id=d.document_id AND f.revision_id=d.current_revision_id
      WHERE d.current_revision_id IS NOT NULL AND f.document_id IS NULL AND NOT EXISTS(SELECT 1 FROM structured_fragment_heads h WHERE h.document_id=d.document_id AND h.scope='committed' AND h.revision_id=d.current_revision_id AND h.fragment_count=(SELECT count(*) FROM structured_fragment_rows p WHERE p.document_id=h.document_id AND p.scope=h.scope)) ORDER BY d.document_id`).all();
    return {ok:brokenPointers.length===0&&invalidRevisionChains.length===0&&staleFts.length===0&&missingFts.length===0,
      brokenCurrentRevisionPointers:brokenPointers,invalidRevisionChains,reservedDocuments:reservations,staleFtsRows:staleFts,missingCurrentFtsRows:missingFts,
      fingerprint:sha256(canonicalJson({brokenPointers,invalidRevisionChains,reservations,staleFts,missingFts}))};
  }
  ftsRows(){
    const rows=new Map(this.connection.prepare('SELECT document_id,revision_id,content_text FROM structured_fts ORDER BY document_id').all().map(row=>[row.document_id,row]));
    for(const head of this.connection.prepare("SELECT h.* FROM structured_fragment_heads h JOIN structured_documents d ON d.document_id=h.document_id AND d.current_revision_id=h.revision_id WHERE h.scope='committed'").all()){
      const fragments=this.connection.prepare("SELECT f.content_text FROM structured_fragment_rows p JOIN structured_fragment_fts f ON f.rowid=p.fts_rowid WHERE p.document_id=? AND p.scope='committed' ORDER BY p.sequence").all(head.document_id);
      if(fragments.length!==head.fragment_count)throw Error('SEARCH_INDEX_INTEGRITY_FAILURE');
      rows.set(head.document_id,{document_id:head.document_id,revision_id:head.revision_id,content_text:fragments.map(row=>row.content_text).filter(Boolean).join(' ')});
    }return [...rows.values()].sort((a,b)=>a.document_id.localeCompare(b.document_id));
  }
  documentHeader(documentId){const row=this.connection.prepare('SELECT d.current_revision_id AS revisionId,c.title FROM structured_documents d JOIN structured_document_catalog c ON c.document_id=d.document_id AND c.revision_id=d.current_revision_id WHERE d.document_id=?').get(documentId);return row?{documentId,...row,metadataOnly:true,integrityScope:'REVISION_BOUND_TITLE_ONLY'}:null;}
  #searchEpoch(){
    const {external}=this.connection.prepare('SELECT data_version AS external FROM pragma_data_version').get();
    const {local}=this.connection.prepare('SELECT total_changes() AS local').get();
    const cached=this.searchEpochCache;
    if(cached?.external===external&&cached.local===local)return cached.epoch;
    const epoch=sha256(JSON.stringify(this.connection.prepare('SELECT document_id,current_revision_id FROM structured_documents ORDER BY document_id').all()));
    this.searchEpochCache={external,local,epoch};
    return epoch;
  }
  searchCommittedPage(query,{limit=100,offset=0,epoch=null,includeSnippets=true}={}){
    const q=String(query||'').trim(),words=q.split(/\s+/u),simple=words.every(word=>/^[\p{L}\p{N}\p{M}]+$/u.test(word));
    const currentEpoch=this.#searchEpoch();
    const size=Math.max(1,Math.min(100,Math.trunc(Number(limit)||100))),start=Math.min(Number.MAX_SAFE_INTEGER,Math.max(0,Math.trunc(Number(offset)||0)));
    if(epoch&&epoch!==currentEpoch)return {ok:false,code:'SEARCH_EPOCH_CHANGED',epoch:currentEpoch};
    if(q&&simple){
      const page=this.searchIndex.committedWordsPage(words,size,start);
      return {ok:true,rows:this.searchIndex.present(page.rows,{includeSnippets}),total:page.total,offset:start,nextOffset:start+page.rows.length<page.total?start+page.rows.length:null,epoch:currentEpoch};
    }
    let rows=[];
    if(q){
      // Most quoted punctuation phrases fit inside one block. Preserve exact
      // tokenizer semantics there without rebuilding unrelated large documents.
      rows=this.searchIndex.searchWords(words);const found=new Set(rows.map(row=>row.document_id));
      const coarseWords=q.match(/[\p{L}\p{N}\p{M}\p{Co}]+/gu)||[],candidates=coarseWords.length?this.searchIndex.searchWords(coarseWords):[];
      const crossing=candidates.filter(row=>!found.has(row.document_id)&&this.searchIndex.head(row.document_id,'committed')?.revision_id===row.revision_id).map(row=>row.document_id);
      if(crossing.length){
        this.connection.transaction(()=>{for(const documentId of crossing){const revisionId=this.currentRevision(documentId),stored=this.connection.prepare('SELECT f.c1 AS revision FROM structured_search_rowids p JOIN structured_fts_content f ON f.id=p.fts_rowid AND f.c0=p.document_id WHERE p.document_id=?').get(documentId);if(stored?.revision!==revisionId){const exact=this.readCommitted(documentId);this.#replaceLegacyFts(documentId,exact.revisionId,exact.document);}}});
        const match=words.map(word=>'"'+word.replace(/"/g,'""')+'"').join(' AND '),compat=this.connection.prepare("SELECT p.document_id,d.current_revision_id AS revision_id,p.fts_rowid AS hit_rowid,bm25(structured_fts) AS score FROM structured_fts f JOIN structured_search_rowids p ON p.fts_rowid=f.rowid JOIN structured_fts_content stored ON stored.id=p.fts_rowid AND stored.c0=p.document_id JOIN structured_documents d ON d.document_id=p.document_id AND d.current_revision_id=stored.c1 WHERE structured_fts MATCH ? AND p.document_id IN(SELECT value FROM json_each(?)) ORDER BY rank,p.document_id").all(match,JSON.stringify(crossing));
        rows.push(...compat.map(({hit_rowid,...row})=>({...row,_snippet:{table:'structured_fts',column:2,rowid:hit_rowid,match}})));
        rows.sort((a,b)=>a.score-b.score||a.document_id.localeCompare(b.document_id));
      }
    }
    const page=rows.slice(start,start+size);
    return {ok:true,rows:this.searchIndex.present(page,{includeSnippets}),total:rows.length,offset:start,nextOffset:start+page.length<rows.length?start+page.length:null,epoch:currentEpoch};
  }
  searchCommitted(query,{limit=20}={}){return this.searchCommittedPage(query,{limit}).rows||[];}
  rebuildFts(){
    const integrity=this.logicalIntegrityReport();
    if(integrity.brokenCurrentRevisionPointers.length||integrity.invalidRevisionChains.length)return {ok:false,code:'DOCUMENT_REVISION_INTEGRITY_FAILURE',...integrity};
    const rows=this.connection.prepare('SELECT d.document_id,d.current_revision_id AS revision_id,r.content_json,r.content_sha256,r.format_version FROM structured_documents d JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id ORDER BY d.document_id').all().map(row=>({...row,document:verifyStructuredPayload(this.revisionStorage.expand(row),'structured_revisions')}));
    const before=this.committedTruthFingerprint();
    return this.connection.transaction(()=>{
      // Plain-content FTS5 virtual table: bounded rowid deletes, never the
      // prohibited unscoped DELETE nor an FTS rebuild command affecting truth.
      const existing=this.connection.prepare('SELECT rowid FROM structured_fts ORDER BY rowid').all();
      for(const row of existing)this.connection.prepare('DELETE FROM structured_fts WHERE rowid=?').run(row.rowid);
      if(this.faultMode==='fts-before-commit')throw Object.assign(Error('INJECTED_FTS_REBUILD_FAILURE'),{code:'INJECTED_FTS_REBUILD_FAILURE'});
      for(const row of rows)this.#replaceFts(String(row.document_id),String(row.revision_id),row.document);
      const after=this.committedTruthFingerprint(),afterAudit=this.logicalIntegrityReport();
      if(after!==before||!afterAudit.ok)throw Error('FTS_REBUILD_POSTCONDITION_FAILED');
      return {ok:true,rebuilt:rows.length,committedTruthBefore:before,committedTruthAfter:after,committedTruthUnchanged:true,staleRowsRemoved:integrity.staleFtsRows.length,scopedDeletes:existing.length};
    });
  }

  planCommittedCustodyRecovery({documentId,expectedCurrentRevision,requestIds,sourceWitnessRoot=false}={}){
    if(!documentId||!expectedCurrentRevision||!Array.isArray(requestIds)||!requestIds.length||new Set(requestIds).size!==requestIds.length)throw Error('COMMITTED_RECOVERY_SCOPE_REQUIRED');
    const row=this.connection.prepare('SELECT * FROM structured_documents WHERE document_id=?').get(documentId);
    if(!row||row.current_revision_id!==expectedCurrentRevision)throw Error('COMMITTED_RECOVERY_CURRENT_POINTER_CHANGED');
    const revisions=[];
    for(const requestId of requestIds){
      const request=this.connection.prepare('SELECT * FROM structured_save_requests WHERE document_id=? AND request_id=?').get(documentId,requestId);
      if(!request)throw Error('COMMITTED_RECOVERY_AUTHENTIC_SAVE_REQUIRED');
      const result=JSON.parse(request.result_json),revisionId=result.committedRevision;
      if(result.ok!==true||result.committed!==true||result.operation!=='EXPLICIT_SAVE'||result.documentId!==documentId||result.revision!==revisionId||result.previousRevision!==request.expected_revision_id||!/^p[0-9]+-[a-f0-9]{12}$/.test(revisionId||'')||!revisionId.endsWith('-'+String(result.digest).slice(0,12)))throw Error('COMMITTED_RECOVERY_SAVE_IDENTITY_MISMATCH');
      const expectedIntent=sha256(canonicalJson({documentId,expectedRevision:request.expected_revision_id,workingRevision:request.working_revision,digest:result.digest,operation:'EXPLICIT_SAVE'}));
      if(result.intentDigest!==expectedIntent)throw Error('COMMITTED_RECOVERY_SAVE_INTENT_MISMATCH');
      const candidates=this.connection.prepare('SELECT * FROM structured_recovery_points WHERE document_id=? AND working_revision=? AND content_sha256=? ORDER BY created_at,recovery_id').all(documentId,request.working_revision,result.digest).map(expandIndependentPayload);
      const valid=candidates.filter(point=>point.created_at<=request.created_at&&sha256(canonicalJson(verifyStructuredPayload(point,'structured_recovery_points',documentId)))===result.digest);
      if(!valid.length||new Set(valid.map(point=>point.content_json)).size!==1)throw Error('COMMITTED_RECOVERY_MATCHED_CONTENT_REQUIRED');
      const point=valid[0],existing=this.connection.prepare('SELECT * FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,revisionId);
      if(existing&&(existing.content_sha256!==result.digest||existing.parent_revision_id!==request.expected_revision_id))throw Error('COMMITTED_RECOVERY_EXISTING_REVISION_CONFLICT');
      revisions.push({revisionId,parentRevision:request.expected_revision_id,content:point.content_json,digest:result.digest,committedAt:request.created_at,recoveryId:point.recovery_id,requestId,requestDigest:sha256(request.result_json),alreadyPresent:!!existing});
    }
    if(new Set(revisions.map(r=>r.revisionId)).size!==revisions.length||!revisions.some(r=>r.revisionId===expectedCurrentRevision))throw Error('COMMITTED_RECOVERY_EXACT_CURRENT_EVIDENCE_REQUIRED');
    const known=new Set(revisions.map(r=>r.revisionId)),missingHistoricalParents=[...new Set(revisions.map(r=>r.parentRevision).filter(id=>id&&!known.has(id)&&!this.connection.prepare('SELECT 1 FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,id)))];
    // A highly scoped witness is admissible as reconstructed history ONLY.
    // It cannot manufacture the missing original SQLite r1 row or its timestamp.
    let reconstructedRoot=null;
    if(sourceWitnessRoot!==false){
      if(!sourceWitnessRoot||typeof sourceWitnessRoot!=='object'||sourceWitnessRoot.kind!==B31_ORIGINAL_NOTES_SOURCE_WITNESS.kind||sourceWitnessRoot.sourceSHA256!==B31_WITNESS_SHA||sourceWitnessRoot.predecessorManifestSHA256!==B31_PREDECESSOR_MANIFEST_SHA)throw Error('RECOVERY_SOURCE_WITNESS_IDENTITY_REJECTED');
      const fixtureId='structured-note-content::cep-test-a04ac315-0f8c-4492-a035-0439e7d043f7-notes';
      const witness=readFileSync(new URL('./'+B31_WITNESS_REL,import.meta.url),'utf8');
      const witnessSHA256=sha256(witness);
      if(witnessSHA256!==B31_WITNESS_SHA)throw Error('RECOVERY_HISTORICAL_WITNESS_BYTES_MISMATCH');
      if(documentId!==fixtureId||!witness.includes("revision:'r1',title:'R7 Browser Test-owned Note'")||!witness.includes("html:'',dir:'auto'")||missingHistoricalParents.some(id=>id!=='r1'))throw Error('RECOVERY_SOURCE_WITNESS_SCOPE_REJECTED');
      const catalog=this.connection.prepare('SELECT note_id,document_id,title,created_at FROM note_catalog WHERE document_id=?').get(documentId);
      const first=revisions.find(r=>r.parentRevision==='r1'),firstRequest=this.connection.prepare('SELECT created_at FROM structured_save_requests WHERE document_id=? AND request_id=?').get(documentId,first?.requestId);
      const observed=first?JSON.parse(first.content):null;
      if(!catalog||catalog.document_id!==documentId||catalog.note_id!=='cep-test-a04ac315-0f8c-4492-a035-0439e7d043f7-notes'||catalog.title!=='R7 Browser Test-owned Note'||!firstRequest||catalog.created_at>firstRequest.created_at||
         !observed||observed.id!==documentId||observed.revision!=='r1'||observed.title!==catalog.title||!Array.isArray(observed.blocks)||observed.blocks.length!==1||
         observed.blocks[0].id!=='browser-test-paragraph-a04ac315-0f8c-4492-a035-0439e7d043f7'||observed.blocks[0].type!=='paragraph'||observed.blocks[0].dir!=='auto'||observed.blocks[0].html!=='R7 captured Arabic نص أول')throw Error('RECOVERY_SOURCE_WITNESS_INSUFFICIENT');
      const baseline={id:documentId,revision:'r1',title:catalog.title,blocks:[{id:observed.blocks[0].id,type:'paragraph',html:'',dir:'auto'}]};
      const rootRow=this.connection.prepare('SELECT * FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,'r1');
      const digest=sha256(canonicalJson(baseline));
      if(rootRow){
        const provenance=JSON.parse(rootRow.provenance_json);
        if(rootRow.parent_revision_id!==null||rootRow.content_sha256!==digest||provenance.kind!=='EVIDENCE_BOUND_RECONSTRUCTED_ROOT'||provenance.sourceWitnessSHA256!==witnessSHA256)throw Error('RECOVERY_ROOT_PROVENANCE_CONFLICT');
      }
      reconstructedRoot={revisionId:'r1',parentRevision:null,content:canonicalJson(baseline),digest,alreadyPresent:!!rootRow,sourceWitnessSHA256:witnessSHA256,sourceWitnessPath:'stack/local-runtime/persistence/'+B31_WITNESS_REL,predecessorManifestSHA256:B31_PREDECESSOR_MANIFEST_SHA,authenticOriginalRow:false,authenticOriginalTimestamp:false};
    }
    const unresolved=missingHistoricalParents.filter(id=>id!==reconstructedRoot?.revisionId);
    const storedRoot=this.connection.prepare('SELECT provenance_json FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,'r1');
    const historicalCompleteness=unresolved.length?'RECOVERY_REQUIRED':reconstructedRoot||storedRoot&&JSON.parse(storedRoot.provenance_json).kind==='EVIDENCE_BOUND_RECONSTRUCTED_ROOT'?'EVIDENCE_BOUND_RECONSTRUCTED_HISTORY':'ORIGINAL_HISTORY_EXACT';
    const plan={documentId,expectedCurrentRevision,revisions,reconstructedRoot,missingHistoricalParents:unresolved,sourceDocumentDigest:sha256(canonicalJson(row))};
    return {...plan,planDigest:sha256(canonicalJson(plan)),historicalCompleteness};
  }
  recoverCommittedCustody(input={}){
    if(!input.expectedPlanDigest)throw Error('COMMITTED_RECOVERY_REVIEWED_PLAN_REQUIRED');
    return this.connection.transaction(()=>{
      const plan=this.planCommittedCustodyRecovery(input);
      if(plan.planDigest!==input.expectedPlanDigest)throw Error('COMMITTED_RECOVERY_PLAN_CHANGED');
      if(plan.missingHistoricalParents.length)throw Error('COMMITTED_RECOVERY_UNRESOLVED_PARENT');
      let restored=0;
      if(plan.reconstructedRoot&&!plan.reconstructedRoot.alreadyPresent){
        const root=plan.reconstructedRoot;
        this.connection.prepare('INSERT INTO structured_revisions(document_id,revision_id,parent_revision_id,content_json,content_sha256,format_version,provenance_json,reason,committed_at) VALUES(?,?,?,?,?,?,?,?,?)').run(plan.documentId,'r1',null,root.content,root.digest,'cep.structured-blocks.v1',canonicalJson({kind:'EVIDENCE_BOUND_RECONSTRUCTED_ROOT',semanticOwner:'StructuredTransactionHistoryRecoveryOwner',sourceWitnessPath:root.sourceWitnessPath,sourceWitnessSHA256:root.sourceWitnessSHA256,predecessorManifestSHA256:root.predecessorManifestSHA256,authenticOriginalRow:false,authenticOriginalTimestamp:false,committedTimeStatus:'UNKNOWN_ORIGINAL_TIME',reconstructedAt:nowIso(),provenanceCeiling:'SOURCE_WITNESS_PLUS_COMMITTED_RECEIPT'}),'evidence-bound-root-reconstruction','');
        this.#recordRevisionTitle(plan.documentId,'r1',root.digest,JSON.parse(root.content).title);
        restored++;
      }
      if(this.faultMode==='recovery-mid-transaction')throw Object.assign(Error('INJECTED_RECOVERY_TRANSACTION_FAILURE'),{code:'INJECTED_RECOVERY_TRANSACTION_FAILURE'});
      for(const r of plan.revisions){if(r.alreadyPresent)continue;
        this.connection.prepare('INSERT INTO structured_revisions(document_id,revision_id,parent_revision_id,content_json,content_sha256,format_version,provenance_json,reason,committed_at) VALUES(?,?,?,?,?,?,?,?,?)').run(plan.documentId,r.revisionId,r.parentRevision,r.content,r.digest,'cep.structured-blocks.v1',canonicalJson({semanticOwner:'StructuredTransactionHistoryRecoveryOwner',kind:'AUTHENTIC_COMMIT_LEDGER_AND_MATCHED_RECOVERY',requestId:r.requestId,recoveryId:r.recoveryId,requestDigest:r.requestDigest}),'custody-reconstruction-of-proven-commit',r.committedAt);this.#recordRevisionTitle(plan.documentId,r.revisionId,r.digest,JSON.parse(r.content).title);restored++;
      }
      const current=this.readCommitted(plan.documentId);this.#replaceFts(plan.documentId,current.revisionId,current.document);
      return {ok:true,restoredCommittedRevisions:restored,currentRevision:current.revisionId,currentDigest:current.digest,pointerUnchanged:this.currentRevision(plan.documentId)===plan.expectedCurrentRevision,missingHistoricalParents:plan.missingHistoricalParents,historicalCompleteness:plan.historicalCompleteness,rootReconstructed:!!plan.reconstructedRoot,authenticOriginalRootRow:false,planDigest:plan.planDigest,originalRowsDeleted:0};
    });
  }
  lockedTransferIdentities(documentId){return lockedTransferIdentities(this.connection,documentId);}
  transferCommittedCut(input){return transferCommittedCut(this,input);}
  resolveStructuredReferenceTarget(input){return resolveStructuredReferenceTarget(this,input);}
  readCrossMoveHistory(documentId){return readCrossMoveHistory(this,documentId);}
  travelCrossMoveHistory(input){return travelCrossMoveHistory(this,input);}
  saveStructuredDocument(document,context={}){return this.#saveStructuredDocument(document,context,null);}
  async saveStructuredDocumentForHttp(document,context={}){
    const write=await this.#structuredWriteWorker.run('document',{source:losslessJson(document),context:this.#structuredWriteContext(context)});
    if(!write.ok)return write;
    return this.#saveStructuredDocument(write.document,context,null,write);
  }
  #structuredWriteContext(context){
    const {documentId,expectedRevision,requestId,workingRevision,committedDocument}=context;
    return {documentId,expectedRevision,requestId,workingRevision,committedId:committedDocument?.id,hasCommittedDocument:!!committedDocument};
  }
  #prepareStructuredWrite(document,context){
    return prepareStructuredWrite(document,this.#structuredWriteContext(context));
  }
  #saveStructuredDocument(document,context,prepared,write=this.#prepareStructuredWrite(document,context)){
    if(!write.ok)return write;
    const {documentId,expectedRevision,requestId,workingRevision,payload,digest,intentDigest,assetIds,validationAndCanonicalizationMs,storage,storagePreparationMs,searchPreparationMs,search,searchDelta}=write;
    for(const assetId of assetIds)if(this.assets.manifest(assetId)?.ready!==1)return {ok:false,code:'IMAGE_ASSET_NOT_READY',assetId};
    let savedSearchIndex,storageStats;
    const timing={validationAndCanonicalizationMs,...(storagePreparationMs!==undefined?{storagePreparationMs,searchPreparationMs}:{})};
    try{const saved=this.connection.transaction(()=>{
      const prior=this.connection.prepare('SELECT result_json FROM structured_save_requests WHERE document_id=? AND request_id=?').get(documentId,requestId);if(prior){const receipt=JSON.parse(prior.result_json);if(receipt.intentDigest!==intentDigest)return {ok:false,code:'IDEMPOTENCY_PAYLOAD_CONFLICT',legacyReceipt:!receipt.intentDigest};this.readCommitted(documentId,{metadataOnly:true});const currentRevision=this.currentRevision(documentId)||null;return {...receipt,duplicateReplay:true,historicalReplay:true,previouslyCommittedRevision:receipt.committedRevision||receipt.revision,currentRevision,currentIdentity:{documentId,revision:currentRevision},currentSaveMatch:currentRevision===(receipt.committedRevision||receipt.revision)};}
      for(const assetId of assetIds)if(this.assets.manifest(assetId)?.ready!==1)return {ok:false,code:'IMAGE_ASSET_NOT_READY',assetId};
      if(!prepared)this.readCommitted(documentId,{metadataOnly:true});
      let current=String(this.currentRevision(documentId)||'');
      const pointerState=this.documentRevisionState(documentId);if(pointerState.state==='BROKEN_CURRENT_REVISION')throw Object.assign(Error('DOCUMENT_REVISION_INTEGRITY_FAILURE'),{code:'DOCUMENT_REVISION_INTEGRITY_FAILURE',...pointerState});
      if(pointerState.state==='RESERVED')throw Object.assign(Error('DOCUMENT_ID_RESERVED'),{code:'DOCUMENT_ID_RESERVED',documentId});
      if(!current){const baseline=context.committedDocument;if(!baseline||String(baseline.id)!==documentId||String(expectedRevision)!==String(baseline.revision))throw Object.assign(new Error('DOCUMENT_NOT_BOOTSTRAPPED'),{code:'DOCUMENT_NOT_BOOTSTRAPPED'});const baselineIssue=structuredWriteIssue(baseline,this.assets);if(baselineIssue)return baselineIssue;const baselinePayload=canonicalJson(baseline),baselineDigest=sha256(baselinePayload),provenance=canonicalJson({kind:'STRUCTURED_SEMANTIC_OWNER_COMMITTED_BASELINE',semanticOwner:'StructuredTransactionHistoryRecoveryOwner'});this.connection.prepare('INSERT INTO structured_documents(document_id,current_revision_id,provenance_json,source_kind,updated_at) VALUES(?,?,?,?,?)').run(documentId,null,provenance,'structured',nowIso());this.connection.prepare('INSERT INTO structured_revisions(document_id,revision_id,parent_revision_id,content_json,content_sha256,format_version,provenance_json,reason,committed_at) VALUES(?,?,?,?,?,?,?,?,?)').run(documentId,expectedRevision,null,baselinePayload,baselineDigest,'cep.structured-blocks.v1',provenance,'lazy-baseline-bind',nowIso());this.#recordRevisionTitle(documentId,expectedRevision,baselineDigest,baseline.title);this.connection.prepare('UPDATE structured_documents SET current_revision_id=?,updated_at=? WHERE document_id=?').run(expectedRevision,nowIso(),documentId);this.#replaceFts(documentId,expectedRevision,baseline,{fresh:true});current=expectedRevision}
      if(current!==expectedRevision)throw Object.assign(new Error('STALE_BASE'),{code:'STALE_BASE',currentRevision:current});
      const locked=lockedTransferIdentities(this.connection,documentId);
      if(locked.length){const candidate=document.blocks?document:JSON.parse(payload??Buffer.from(storage.bytes).toString('utf8')),issue=transferCustodyIssue(this.connection,candidate,locked);if(issue)return issue;}
      if(prepared&&this.connection.prepare('SELECT content_sha256 FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,current)?.content_sha256!==prepared.baseDigest)
        throw Error('STRUCTURED_CONTENT_PATCH_BASE_CHANGED');
      // Sequence allocation proves causal identities, digest suffixes and durable
      // receipt maxima. It must not hydrate every historical body on each edit.
      // The current baseline was verified above; historical bodies remain fully
      // verified by exact opens and the default full-chain integrity audit.
      const sequence=this.nextCommittedRevisionSequence(documentId,{metadataOnly:true});
      const revisionId=`p${String(sequence).padStart(8,'0')}-${digest.slice(0,12)}`;
      const storageStart=performance.now();
      storageStats=this.#insertRevision(documentId,revisionId,current,payload,digest,canonicalJson({semanticOwner:'StructuredTransactionHistoryRecoveryOwner',provider:'CepSqlitePersistenceProvider',driver:'node:sqlite'}),String(context.reason||'explicit-save'),nowIso(),storage);
      timing.revisionStorageMs=performance.now()-storageStart;
      this.#recordRevisionTitle(documentId,revisionId,digest,document.title);
      const changed=this.connection.prepare('UPDATE structured_documents SET current_revision_id=?,updated_at=? WHERE document_id=? AND current_revision_id=?').run(revisionId,nowIso(),documentId,current).changes;if(changed!==1)throw Object.assign(new Error('ATOMIC_POINTER_UPDATE_FAILED'),{code:'ATOMIC_POINTER_UPDATE_FAILED'});
      const searchStarted=performance.now();
      savedSearchIndex=(prepared?.changes&&this.searchIndex.updateKnownContent(document,'committed',current,revisionId,prepared.changes))||
        (searchDelta&&this.searchIndex.updateKnownStructure(document,current,revisionId,searchDelta))||
        (search?this.searchIndex.replace(documentId,'committed',revisionId,search.fragments,document.title,search.manifest):
          this.#replaceFts(documentId,revisionId,document.blocks?document:JSON.parse(payload??Buffer.from(storage.bytes).toString('utf8'))));
      timing.searchIndexMs=performance.now()-searchStarted;
      // A committed exact working generation cannot remain a dirty recovery draft.
      // Never retire a later local generation or a different content hash: an old
      // asynchronous acknowledgement must not consume a newer unsaved edit.
      this.connection.prepare('DELETE FROM structured_working_drafts WHERE document_id=? AND base_revision_id=? AND working_revision<=? AND content_sha256=?').run(documentId,current,workingRevision,digest);
      const draft=this.connection.prepare(`SELECT * FROM structured_working_drafts WHERE document_id=? AND base_revision_id=? AND working_revision<=?
        AND substr(content_json,1,?)=?`).get(documentId,current,workingRevision,draftPrefix.length,draftPrefix);
      if(draft){
        const stored=draftCheckpoint(draft);
        const samePatch=prepared&&stored.baseDigest===prepared.baseDigest&&(stored.checkpoint.kind==='block-patch'||stored.checkpoint.kind==='tree-edit')&&canonicalJson(prepared.patch)===canonicalJson(stored.checkpoint.patch);
        if(samePatch||this.readDraft(documentId).content_sha256===digest)this.connection.prepare('DELETE FROM structured_working_drafts WHERE document_id=? AND base_revision_id=? AND working_revision=? AND content_sha256=?').run(documentId,current,draft.working_revision,draft.content_sha256);
      }
      if(!this.connection.prepare('SELECT 1 FROM structured_working_drafts WHERE document_id=? AND dirty=1').get(documentId))this.searchIndex.clear(documentId,'draft');
      if(this.faultMode==='before-commit')throw Object.assign(new Error('INJECTED_BEFORE_COMMIT_FAILURE'),{code:'INJECTED_BEFORE_COMMIT_FAILURE'});
      const result={ok:true,searchIndex:savedSearchIndex,operation:'EXPLICIT_SAVE',committed:true,revision:revisionId,committedRevision:revisionId,previousRevision:current,digest,intentDigest,documentId,driverId:'node:sqlite'};
      this.connection.prepare('INSERT INTO structured_save_requests(document_id,request_id,expected_revision_id,working_revision,result_json,created_at) VALUES(?,?,?,?,?,?)').run(documentId,requestId,expectedRevision,workingRevision,canonicalJson(result),nowIso());this.#recordRevisionSequence(documentId,revisionId,sequence);return result},timing);
      // Private immutable derived strings from this exact committed transaction;
      // never retain a mutable caller document or serialize these into a receipt.
      if(saved.ok){saved.durableTimingMs=timing;if(storageStats)saved.revisionStorage=storageStats;}
      if(saved.ok&&savedSearchIndex)this.#savedSearchProjections.set(saved,Object.freeze({documentId,revisionId:saved.revision,digest:saved.digest,title:String(document.title||''),index:Object.freeze({...savedSearchIndex})}));return saved;
    }catch(error){return {ok:false,operation:'EXPLICIT_SAVE',code:String(error?.code||error?.message||error),currentRevision:this.currentRevision(documentId)||null,expectedRevision,driverId:'node:sqlite'}}
  }
  #prepareStructuredContentPatch(patch,context){
    const documentId=String(context.documentId||''),base=String(context.expectedRevision||'');
    if(!documentId||!base)return {ok:false,code:'STRUCTURED_CONTENT_PATCH_BASE_REQUIRED'};
    const patchStarted=performance.now();
    const observed=this.readExactRevision(documentId,base);
    if(!observed)return {ok:false,code:'STALE_BASE',currentRevision:this.currentRevision(documentId)||null};
    const structural=patch?.version===2;
    let changes;
    try{if(structural)changes=applyStructuredTreeEdit(observed.document,patch);else{changes=new Map();applyBlockContentPatch(observed.document,patch,changes);}}
    catch(error){return {ok:false,code:error.message};}
    return {ok:true,document:observed.document,prepared:{baseDigest:observed.digest,patch,changes},
      patchPreparationMs:performance.now()-patchStarted,structural};
  }
  #commitStructuredContentPatch(input,context,write=undefined){
    const {document,prepared,patchPreparationMs,queuedPreparationMs,structural}=input;
    const receipt=this.#saveStructuredDocument(document,context,prepared,write);
    if(receipt.ok){
      receipt.durableTimingMs.patchPreparationMs=patchPreparationMs;
      if(queuedPreparationMs!==undefined)receipt.durableTimingMs.queuedPreparationMs=queuedPreparationMs;
      receipt.transport=structural?'STRUCTURED_TREE_EDIT_V2':'STRUCTURED_BLOCK_PATCH_V1';
      receipt.patchBlocks=prepared.patch.changes.length;
    }
    return receipt;
  }
  saveStructuredContentPatch(patch,context={}){
    const input=this.#prepareStructuredContentPatch(patch,context);
    return input.ok?this.#commitStructuredContentPatch(input,context):input;
  }
  async saveStructuredContentPatchForHttp(patch,context={}){
    const documentId=String(context.documentId||''),base=String(context.expectedRevision||'');
    if(!documentId||!base)return {ok:false,code:'STRUCTURED_CONTENT_PATCH_BASE_REQUIRED'};
    const started=performance.now();
    const row=this.connection.prepare('SELECT * FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,base);
    if(!row)return {ok:false,code:'STALE_BASE',currentRevision:this.currentRevision(documentId)||null};
    const write=await this.#structuredWriteWorker.run('patch',{
      capture:this.revisionStorage.capture(row),source:losslessJson(patch),context:this.#structuredWriteContext(context)
    });
    if(!write.ok)return write;
    return this.#commitStructuredContentPatch({document:write.document,structural:patch?.version===2,
      prepared:{baseDigest:row.content_sha256,patch,changes:write.changes},
      patchPreparationMs:write.patchPreparationMs,queuedPreparationMs:performance.now()-started},context,write);
  }
  readStructuredCheckpoint(input,{documentId,baseRevisionId}={}){
    if(!documentId||!baseRevisionId||input?.version!==1||
      !((input.kind==='exact-base'&&typeof input.documentRevision==='string'&&input.documentRevision&&Object.keys(input).length===3)||
        ((input.kind==='block-patch'||input.kind==='tree-edit')&&input.patch&&Object.keys(input).length===3)))
      return {ok:false,code:'STRUCTURED_CHECKPOINT_INPUT_INVALID'};
    const base=this.readExactRevision(String(documentId),String(baseRevisionId));
    if(!base)return {ok:false,code:'STALE_BASE',currentRevision:this.currentRevision(documentId)||null};
    try{
      if(input.kind==='block-patch')applyBlockContentPatch(base.document,input.patch);
      else if(input.kind==='tree-edit')applyStructuredTreeEdit(base.document,input.patch);
      else base.document.revision=input.documentRevision;
    }catch(error){return {ok:false,code:error.message};}
    return {ok:true,document:base.document,transport:input.kind==='tree-edit'?'STRUCTURED_TREE_EDIT_V2':input.kind==='block-patch'?'STRUCTURED_BLOCK_PATCH_V1':'STRUCTURED_EXACT_BASE_V1'};
  }
  readSaveOperation(documentId,requestId,{metadataOnly=false}={}){const row=this.connection.prepare('SELECT * FROM structured_save_requests WHERE document_id=? AND request_id=?').get(documentId,requestId);if(!row)return null;const result=JSON.parse(row.result_json),revision=result.committedRevision||result.revision;return {documentId,requestId,expectedRevision:row.expected_revision_id,workingRevision:Number(row.working_revision),result,snapshot:metadataOnly?this.#readRevisionMetadata(documentId,revision):this.readRevision(documentId,revision)};}
  #currentSaveRow(documentId,requestId){
    return this.connection.prepare(`SELECT d.document_id,r.revision_id,r.content_json,r.content_sha256,r.format_version,s.result_json
      FROM structured_documents d JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id
      JOIN structured_save_requests s ON s.document_id=d.document_id AND s.request_id=? WHERE d.document_id=?`).get(requestId,documentId);
  }
  #matchesSaveRow(row,receipt){
    const result=row&&JSON.parse(row.result_json);
    return result?.ok===true&&result.committed===true&&row.revision_id===receipt.revision&&result.committedRevision===receipt.revision&&
      result.intentDigest===receipt.intentDigest&&result.digest===receipt.digest&&row.content_sha256===receipt.digest;
  }
  #publishSaveReadback(row,verified,epoch){
    if(verified)this.#rememberRevisionMetadata(verified,epoch);
    return {currentSaveMatch:!!verified,currentRevision:row?.revision_id??null,readback:!!verified};
  }
  confirmCurrentSavedRevision(documentId,requestId,receipt){
    const epoch=Number(this.connection.transactionDepth||0)>0?null:this.integrityReadEpoch();
    const row=this.#currentSaveRow(documentId,requestId);
    const verified=this.#matchesSaveRow(row,receipt)?verifiedStructuredMetadata(this.revisionStorage.expand(row,{metadataOnly:true})):null;
    return this.#publishSaveReadback(row,verified,epoch);
  }
  async confirmCurrentSavedRevisionForHttp(documentId,requestId,receipt){
    // Take the bytes from the authoritative connection after commit. The
    // worker verifies the copied bytes and cannot query or mutate SQLite.
    // A concurrent unrelated commit invalidates the capture epoch, not the
    // durable write. Re-admit readback from fresh authoritative rows off-thread.
    // Bound retries; never replay the mutation or certify bytes across epochs.
    for(let attempt=0;attempt<3;attempt++){
      const epoch=this.integrityReadEpoch(),row=this.#currentSaveRow(documentId,requestId);
      if(!this.#matchesSaveRow(row,receipt))return this.#publishSaveReadback(row,null,epoch);
      const capture=this.revisionStorage.capture(row);
      const verified=await this.#structuredWriteWorker.run('readback',{capture});
      if(this.integrityReadEpoch()===epoch)return this.#publishSaveReadback(row,verified,epoch);
      // Reuse only a worker-verified witness if every relevant encoded byte,
      // ordered part, manifest and exact save receipt still matches during a
      // fresh stable connection epoch. A digest column alone is insufficient.
      if(verified&&canCompareCapturedSaveWitness(capture)){
        const freshEpoch=this.integrityReadEpoch(),freshRow=this.#currentSaveRow(documentId,requestId);
        if(!this.#matchesSaveRow(freshRow,receipt))return this.#publishSaveReadback(freshRow,null,freshEpoch);
        const freshCapture=this.revisionStorage.capture(freshRow);
        if(sameCapturedSaveWitness(capture,freshCapture)&&this.integrityReadEpoch()===freshEpoch)
          return this.#publishSaveReadback(freshRow,verified,freshEpoch);
      }
    }
    const epoch=this.integrityReadEpoch(),row=this.#currentSaveRow(documentId,requestId);
    return {...this.#publishSaveReadback(row,null,epoch),reconciliationRequired:true,code:'SAVE_READBACK_EPOCH_UNSTABLE'};
  }
  #draftBase(documentId,revision){
    const epoch=this.connection.prepare('PRAGMA data_version').get().data_version;
    if(epoch!==this.#draftBaseDataVersion){
      this.#verifiedDraftBases.clear();this.#verifiedDraftBaseBytes=0;this.#draftBaseDataVersion=epoch;
    }
    const metadata=this.connection.prepare(`SELECT r.content_sha256,COALESCE(m.byte_length,length(CAST(r.content_json AS BLOB))) AS bytes
      FROM structured_revisions r LEFT JOIN structured_revision_manifests m USING(document_id,revision_id)
      WHERE r.document_id=? AND r.revision_id=?`).get(documentId,revision);
    if(!metadata)throw Error('DRAFT_CHECKPOINT_BASE_UNAVAILABLE');
    const key=JSON.stringify([documentId,revision,metadata.content_sha256]),previous=this.#verifiedDraftBases.get(key);
    if(previous){
      for(const id of previous.assetIds)if(this.assets.manifest(id)?.ready!==1)throw Error('IMAGE_ASSET_NOT_READY');
      this.#verifiedDraftBases.delete(key);this.#verifiedDraftBases.set(key,previous);
      return previous;
    }
    const base=this.readExactRevision(documentId,revision),issue=structuredWriteIssue(base.document,this.assets);
    if(issue)throw Error(issue.code);
    const blocks=new Map(),assetIds=new Set(),pending=[...base.document.blocks];
    while(pending.length){const block=pending.pop();blocks.set(block.id,block);if(block.type==='image')assetIds.add(block.image.assetId);for(const child of block.children||[])pending.push(child);}
    const bytes=Number(metadata.bytes),entry={document:base.document,digest:base.digest,blocks,assetIds,bytes};
    while(this.#verifiedDraftBases.size&&(this.#verifiedDraftBases.size>=8||this.#verifiedDraftBaseBytes+bytes>draftBaseCacheBytes)){
      const first=this.#verifiedDraftBases.keys().next().value;
      this.#verifiedDraftBaseBytes-=this.#verifiedDraftBases.get(first).bytes;this.#verifiedDraftBases.delete(first);
    }
    this.#verifiedDraftBases.set(key,entry);this.#verifiedDraftBaseBytes+=bytes;
    return entry;
  }
  autosaveWorkingDraft({document,checkpoint,documentId=document?.id,baseRevisionId,workingRevision,dirty=true}={}){
    if(typeof documentId!=='string'||!documentId||!Number.isSafeInteger(workingRevision)||workingRevision<0)return {ok:false,code:'INVALID_DRAFT_IDENTITY'};
    const revision=String(baseRevisionId);
    return this.connection.transaction(()=>{
      if(this.#assertReadablePointer(documentId).currentRevision!==revision)return {ok:false,code:'STALE_BASE',persisted:false};
      const prior=this.connection.prepare(`SELECT document_id,base_revision_id,working_revision,content_sha256,dirty,
        CASE WHEN substr(content_json,1,?)=? THEN content_json ELSE NULL END AS content_json
        FROM structured_working_drafts WHERE document_id=?`).get(draftPrefix.length,draftPrefix,documentId);
      if(prior?.base_revision_id===revision&&workingRevision<prior.working_revision)return {ok:false,code:'STALE_WORKING_REVISION',persisted:false};
      const base=this.#draftBase(documentId,revision);
      let payload,updates=null,structuralDocument=null;
      if(checkpoint){
        const baseOnly=checkpoint.kind==='exact-base'&&typeof checkpoint.documentRevision==='string'&&checkpoint.documentRevision;
        const structural=checkpoint.kind==='tree-edit';
        if(checkpoint.version!==1||Object.keys(checkpoint).length!==3||!(baseOnly||(structural||checkpoint.kind==='block-patch')&&checkpoint.patch))return {ok:false,code:'STRUCTURED_CHECKPOINT_INPUT_INVALID'};
        if(structural){
          const applied=this.readStructuredCheckpoint(checkpoint,{documentId,baseRevisionId:revision});
          if(!applied.ok)return applied;
          structuralDocument=applied.document;
          const issue=structuredWriteIssue(structuralDocument,this.assets)||transferCustodyIssue(this.connection,structuralDocument);if(issue)return issue;
        }else updates=new Map();
        if(!baseOnly&&!structural){
          for(const [id,change] of blockContentPatchTargets(checkpoint.patch)){
            const source=base.blocks.get(id);
            if(!source)return {ok:false,code:'STRUCTURED_CONTENT_PATCH_TARGET_UNAVAILABLE'};
            const updated={...source,...change.set};
            for(const key of change.unset)delete updated[key];
            updates.set(id,updated);
          }
        }
        payload=canonicalJson({'!structuredDraft':draftFormat,documentId,baseRevisionId:revision,baseDigest:base.digest,checkpoint});
      }else{
        const issue=structuredWriteIssue(document,this.assets)||transferCustodyIssue(this.connection,document);if(issue)return issue;
        if(document.id!==documentId)return {ok:false,code:'DOCUMENT_IDENTITY_MISMATCH'};
        payload=canonicalJson(document);
      }
      const digest=sha256(payload),operation='AUTOSAVE_DRAFT_ONLY';
      const receipt={ok:true,operation,documentId,digest,committed:false,committedRevisionUnchanged:revision,storedBytes:Buffer.byteLength(payload),storage:checkpoint?draftFormat:'full-document'};
      const retiring=dirty===false&&prior?.dirty===1;
      if(retiring&&(checkpoint?checkpoint.kind!=='exact-base':payload!==canonicalJson({...base.document,revision:document.revision})))
        return {ok:false,code:'DISCARD_BASE_CONTENT_REQUIRED',persisted:false};
      if(prior?.base_revision_id===revision&&workingRevision===prior.working_revision&&!retiring){
        let same=digest===prior.content_sha256&&Number(dirty)===prior.dirty;
        if(same){
          if(prior.content_json)draftCheckpoint(prior);
          else {const stored=expandIndependentPayload(this.connection.prepare('SELECT content_json,content_sha256 FROM structured_working_drafts WHERE document_id=?').get(documentId));same=stored[verifiedChunkedPayload]||sha256(stored.content_json)===digest;}
        }
        if(!same)return {ok:false,code:'DRAFT_REVISION_CONFLICT',persisted:false};
        return {...receipt,idempotentReplay:true};
      }
      const row={base_revision_id:revision,working_revision:workingRevision,content_sha256:digest};
      this.connection.prepare(`INSERT INTO structured_working_drafts(document_id,base_revision_id,working_revision,content_json,content_sha256,dirty,autosaved_at)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(document_id) DO UPDATE SET base_revision_id=excluded.base_revision_id,
        working_revision=excluded.working_revision,content_json=excluded.content_json,content_sha256=excluded.content_sha256,
        dirty=excluded.dirty,autosaved_at=excluded.autosaved_at`).run(documentId,revision,workingRevision,checkpoint?payload:encodeIndependentPayload(payload),digest,dirty?1:0,nowIso());
      if(dirty){
        const signature=draftSearchRevision(row);
        if(updates&&prior?.dirty&&prior.base_revision_id===revision&&prior.content_json){
          const old=draftCheckpoint(prior);
          if(old.baseDigest!==base.digest)throw Error('DRAFT_CHECKPOINT_BASE_DIGEST_MISMATCH');
        }
        // A compact checkpoint is always relative to the committed base. Its
        // entire effective draft search index can share unchanged base rows.
        if(updates)receipt.searchIndex=this.searchIndex.replaceDraftOverlay(base.document,revision,signature,updates);
        if(!receipt.searchIndex&&updates&&prior?.dirty&&prior.base_revision_id===revision&&prior.content_json){
          const old=draftCheckpoint(prior);
          if(old.checkpoint.kind!=='tree-edit'){
            const affected=new Map(updates);
            for(const change of old.checkpoint.patch?.changes||[])if(!affected.has(change.id))affected.set(change.id,base.blocks.get(change.id));
            receipt.searchIndex=this.searchIndex.updateKnownContent(base.document,'draft',draftSearchRevision(prior),signature,affected);
          }
        }
        receipt.searchIndex??=updates?this.searchIndex.replace(documentId,'draft',signature,structuredSearchFragments(base.document,updates),base.document.title??''):
          this.searchIndex.replaceDocument(structuralDocument??document,'draft',signature);
      }else this.searchIndex.clear(documentId,'draft');
      return receipt;
    });
  }
  // Discovery and post-digest revalidation read only the row identity and
  // committed/base revision pointers. This is not a content-verification receipt.
  readDraftMetadata(documentId,{dirtyOnly=false}={}){
    const row=this.connection.prepare(`SELECT w.document_id,w.base_revision_id,w.working_revision,w.dirty,w.autosaved_at,
      w.content_sha256 AS storage_digest,d.current_revision_id,r.content_sha256 AS base_content_sha256
      FROM structured_working_drafts w LEFT JOIN structured_documents d ON d.document_id=w.document_id
      LEFT JOIN structured_revisions r ON r.document_id=w.document_id AND r.revision_id=w.base_revision_id
      WHERE w.document_id=?`+(dirtyOnly?' AND w.dirty=1':'')).get(documentId);
    return row?{...row,integrityScope:'DRAFT_METADATA_ONLY_CONTENT_VERIFIED_ON_OPEN'}:null;
  }
  readDraft(documentId,{dirtyOnly=false}={}){
    const row=this.connection.prepare(`SELECT w.*,w.content_sha256 AS storage_digest,d.current_revision_id,r.content_sha256 AS base_content_sha256
      FROM structured_working_drafts w LEFT JOIN structured_documents d ON d.document_id=w.document_id
      LEFT JOIN structured_revisions r ON r.document_id=w.document_id AND r.revision_id=w.base_revision_id
      WHERE w.document_id=?`+(dirtyOnly?' AND w.dirty=1':'')).get(documentId);
    if(!row)return null;
    if(!isCompactDraft(row)){const expanded=expandIndependentPayload(row);return {...expanded,document:verifyStructuredPayload(expanded,'structured_working_drafts',documentId)};}
    const stored=draftCheckpoint(row),base=this.readExactRevision(documentId,row.base_revision_id);
    if(!base||base.digest!==stored.baseDigest)throw Error('DRAFT_CHECKPOINT_BASE_DIGEST_MISMATCH');
    const {checkpoint}=stored,document=base.document;
    if(checkpoint.kind==='block-patch')applyBlockContentPatch(document,checkpoint.patch);
    else if(checkpoint.kind==='tree-edit')applyStructuredTreeEdit(document,checkpoint.patch);
    else document.revision=checkpoint.documentRevision;
    const content_json=canonicalJson(document);
    return {...row,content_json,content_sha256:sha256(content_json),storage_digest:row.content_sha256,document};
  }
  // The general recovery store intentionally admits historical snapshots.
  // Clipboard custody is different: it authorizes a destructive action or
  // reserves a one-use move. Fence those typed records inside the same SQLite
  // transaction as their insertion, not just in a browser-side preflight.
  #cutRecoveryIntent(reason){
    const cell=readCellCutIdentity(reason);if(cell)return {...cell,cellClipboard:true};
    const before='cep.structured.cut.before.v1:',result='cep.structured.cut.result.v1:',prefix=String(reason||'').startsWith(before)?before:String(reason||'').startsWith(result)?result:null;
    if(!prefix)return null;
    try{
      const value=JSON.parse(reason.slice(prefix.length));
      if(!/^[a-f0-9-]{36}$/i.test(value.token)||!Array.isArray(value.roots)||!value.roots.length||value.roots.some(id=>typeof id!=='string'||!id)||new Set(value.roots).size!==value.roots.length)return {invalid:true};
      return {...value,phase:prefix===before?'before':'result'};
    }catch{return {invalid:true};}
  }
  #cutRecoveryRoots(blocks,roots){
    const wanted=new Set(roots),found=new Map(),pending=blocks.map(block=>({block,selectedAncestor:false}));
    while(pending.length){
      const {block,selectedAncestor}=pending.pop(),selected=wanted.has(block.id);
      if(selected){if(selectedAncestor||found.has(block.id))return null;found.set(block.id,block);}
      for(const child of block.children||[])pending.push({block:child,selectedAncestor:selectedAncestor||selected});
    }
    return found.size===wanted.size?found:null;
  }
  #cutRecoveryWriteIssue(intent,{recoveryId,document,baseRevisionId,workingRevision}){
    if(!intent)return null;
    if(intent.cellClipboard)return this.#cellCutRecoveryWriteIssue(intent,{recoveryId,document,baseRevisionId,workingRevision});
    if(intent.invalid||recoveryId!==document.id+(intent.phase==='before'?'::cut::':'::cut-result::')+intent.token)return {ok:false,code:'CUT_RECOVERY_IDENTITY_INVALID'};
    const revision=String(baseRevisionId||''),current=this.currentRevision(document.id);
    if(!revision||current!==revision)return {ok:false,code:'CUT_RECOVERY_STALE_BASE',currentRevision:current||null};
    const roots=this.#cutRecoveryRoots(document.blocks,intent.roots);
    if(!roots)return {ok:false,code:'CUT_RECOVERY_FRAGMENT_INVALID'};
    if(intent.phase==='before'){
      if(typeof intent.domainKind!=='string'||!intent.domainKind||!/^[a-f0-9]{64}$/.test(intent.wireDigest||''))return {ok:false,code:'CUT_RECOVERY_IDENTITY_INVALID'};
      return null;
    }
    const preId=document.id+'::cut::'+intent.token,pre=this.readRecovery(preId),before=this.#cutRecoveryIntent(pre?.reason);
    if(!pre||pre.document_id!==document.id||pre.document?.id!==document.id||before?.phase!=='before'||before.token!==intent.token||canonicalJson(before.roots)!==canonicalJson(intent.roots)||!/^[a-f0-9]{64}$/.test(before.wireDigest||''))return {ok:false,code:'CUT_RECOVERY_PREIMAGE_REQUIRED'};
    const originals=this.#cutRecoveryRoots(pre.document.blocks,intent.roots);
    if(!originals||intent.roots.some(id=>canonicalJson(originals.get(id))!==canonicalJson(roots.get(id))))return {ok:false,code:'CUT_RECOVERY_FRAGMENT_CHANGED'};
    if(String(pre.base_revision_id)!==revision){
      const committed=verifyCommittedCutSource(this,{kind:'blocks',sourceDocumentId:document.id,token:intent.token,domainKind:before.domainKind,wireDigest:before.wireDigest},{requireOriginalGap:false});
      if(!committed.ok||committed.saved.revisionId!==revision)return {ok:false,code:'CUT_RECOVERY_COMMITTED_CUT_UNPROVED'};
    }
    return null;
  }
  #cellCutRecoveryWriteIssue(intent,{recoveryId,document,baseRevisionId,workingRevision}){
    if(intent.invalid||recoveryId!==document.id+(intent.phase==='before'?'::cell-cut::':'::cell-cut-result::')+intent.token)return {ok:false,code:'TABLE_CUT_RECOVERY_IDENTITY_INVALID'};
    const revision=String(baseRevisionId||'');if(!revision||this.currentRevision(document.id)!==revision)return {ok:false,code:'CUT_RECOVERY_STALE_BASE',currentRevision:this.currentRevision(document.id)||null};
    try{
      if(intent.phase==='before'){clearCellClipboard(document.blocks,intent);return null;}
      const pre=this.readRecovery(document.id+'::cell-cut::'+intent.token),meta=readCellCutIdentity(pre?.reason);
      if(!pre||meta?.invalid||meta?.phase!=='before'||meta.token!==intent.token||pre.document_id!==document.id||['domainKind','tableId','wireDigest'].some(key=>meta[key]!==intent[key])||canonicalJson(meta.cellIds)!==canonicalJson(intent.cellIds)||canonicalJson(meta.blankIds)!==canonicalJson(intent.blankIds))return {ok:false,code:'TABLE_CUT_RECOVERY_PREIMAGE_REQUIRED'};
      const after=clearCellClipboard(pre.document.blocks,meta);
      let sourceBefore=pre.document;
      if(intent.rebaseWitnessId!==undefined){
        const witnessRevision=workingRevision-1,id=document.id+'::cell-cut-rebase::'+intent.token+'::'+witnessRevision,witness=this.readRecovery(id);
        if(intent.placementPolicy!=='lossless-v2'||intent.rebaseWitnessId!==id||!witness||witness.document_id!==document.id||witness.document?.id!==document.id||String(witness.base_revision_id)!==revision||Number(witness.working_revision)!==witnessRevision||witness.reason!=='cep.structured.cell-cut.rebase.v1:'+intent.token)return {ok:false,code:'TABLE_CUT_REBASE_UNCONFIRMED'};
        if(String(pre.base_revision_id)!==revision){
          const committed=verifyCommittedCutSource(this,{kind:'cells',sourceDocumentId:document.id,token:intent.token,domainKind:meta.domainKind,wireDigest:meta.wireDigest,cellSelection:{tableId:meta.tableId,cellIds:meta.cellIds}});
          if(!committed.ok)return committed;
        }else if(witnessRevision<Number(pre.working_revision)+1)return {ok:false,code:'TABLE_MOVE_WORKING_REVISION_MISMATCH'};
        const restored=rebaseCellCutBefore(pre.document.blocks,witness.document.blocks,meta);
        if(!restored)return {ok:false,code:'TABLE_MOVE_SOURCE_CHANGED'};
        sourceBefore={...witness.document,blocks:restored};
      }else if(String(pre.base_revision_id)!==revision){
        const op=this.readSaveOperation(document.id,'cep.structured.cell-cut.commit.v1:'+intent.token,{metadataOnly:true}),committed=this.readCommitted(document.id);
        if(op?.expectedRevision!==pre.base_revision_id||op.workingRevision!==Number(pre.working_revision)+1||op.result?.committedRevision!==revision||op.snapshot?.revisionId!==revision||op.snapshot?.digest!==op.result?.digest||committed?.revisionId!==revision||canonicalJson({...pre.document,revision:committed.document.revision,blocks:after})!==canonicalJson(committed.document))return {ok:false,code:'TABLE_MOVE_CUT_COMMIT_UNPROVED'};
      }else if(workingRevision!==Number(pre.working_revision)+2)return {ok:false,code:'TABLE_MOVE_WORKING_REVISION_MISMATCH'};
      const planned=moveCellClipboard(sourceBefore.blocks,meta,intent.targetTableId,intent.targetCellIds,{gap:intent.targetGap,legacy:intent.placementPolicy!=='lossless-v2'});
      if(canonicalJson({...sourceBefore,revision:document.revision,blocks:planned.blocks})!==canonicalJson(document))return {ok:false,code:'TABLE_MOVE_RESULT_MISMATCH'};
      return null;
    }catch(error){return {ok:false,code:error?.code||error.message||'TABLE_CUT_RECOVERY_INVALID'};}
  }
  captureRecovery({recoveryId,document,baseRevisionId,workingRevision,reason}={}){if(String(reason||'').startsWith(CROSS_MOVE_PREFIX))return {ok:false,code:'STRUCTURED_TRANSFER_PROVIDER_ONLY'};if(!recoveryId||!document?.id||!Number.isSafeInteger(workingRevision))return {ok:false,code:'INVALID_RECOVERY_IDENTITY'};const issue=structuredWriteIssue(document,this.assets);if(issue)return issue;const payload=canonicalJson(document),digest=sha256(payload),cut=this.#cutRecoveryIntent(reason);return this.connection.transaction(()=>{const prior=this.connection.prepare('SELECT * FROM structured_recovery_points WHERE recovery_id=?').get(recoveryId);if(prior){verifyStructuredPayload(expandIndependentPayload(prior),'structured_recovery_points');if(prior.document_id!==document.id||prior.base_revision_id!==String(baseRevisionId)||prior.working_revision!==workingRevision||prior.content_sha256!==digest||prior.reason!==String(reason||'working-change'))return {ok:false,code:'RECOVERY_ID_CONFLICT'};if(cut?.phase==='before'&&this.currentRevision(document.id)!==String(baseRevisionId))return {ok:false,code:'CUT_RECOVERY_STALE_BASE',currentRevision:this.currentRevision(document.id)||null};return {ok:true,idempotentReplay:true,operation:'RECOVERY_POINT_ONLY',recoveryId,documentId:document.id,digest};}const custodyIssue=this.#cutRecoveryWriteIssue(cut,{recoveryId,document,baseRevisionId,workingRevision});if(custodyIssue)return custodyIssue;this.connection.prepare('INSERT INTO structured_recovery_points(recovery_id,document_id,base_revision_id,working_revision,content_json,content_sha256,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run(recoveryId,document.id,String(baseRevisionId),workingRevision,encodeIndependentPayload(payload),digest,String(reason||'working-change'),nowIso());return {ok:true,operation:'RECOVERY_POINT_ONLY',recoveryId,documentId:document.id,digest,committedRevisionUnchanged:this.currentRevision(document.id)}})}
  // Listing recovery points is metadata-only; do not read/hash every large
  // snapshot just to present its identity. Exact open and independent custody
  // reconstruction still verify the full retained bytes. Never claim PASS here.
  listRecovery(documentId){return this.connection.prepare(`SELECT recovery_id,document_id,base_revision_id,working_revision,content_sha256,reason,created_at
    FROM structured_recovery_points WHERE document_id=? ORDER BY created_at DESC`).all(documentId).map(row=>({...row,integrityScope:'RECOVERY_METADATA_ONLY_CONTENT_VERIFIED_ON_OPEN'}))}
  readRecovery(recoveryId){const row=expandIndependentPayload(this.connection.prepare('SELECT * FROM structured_recovery_points WHERE recovery_id=?').get(recoveryId));return row?{...row,document:verifyStructuredPayload(row,'structured_recovery_points')}:null}
  readRevision(documentId,revisionId){return hydrated(this.revisionStorage.expand(this.connection.prepare('SELECT * FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,revisionId)))}
  readExactRevision(documentId,revisionId){const row=this.connection.prepare('SELECT * FROM structured_revisions WHERE document_id=? AND revision_id=?').get(documentId,revisionId);if(!row)return null;const raw=verifyStructuredPayload(this.revisionStorage.expand(row),'structured_revisions',documentId),storedRevisionPresent=Object.hasOwn(raw,'revision');return {document:{...raw,revision:String(row.revision_id)},revisionId:String(row.revision_id),digest:String(row.content_sha256),storedRevisionPresent,...(storedRevisionPresent?{storedDocumentRevision:raw.revision}:{})};}
  async backupTo(targetPath){return this.connection.backupTo(targetPath)}
  stageImport({importId,sourceIdentity,sourceSha256,targetKind='structured',payload,valid}={}){if(!importId||!sourceIdentity||!sourceSha256||payload===undefined)return {ok:false,code:'IMPORT_IDENTITY_REQUIRED'};const status=valid?'validated':'rejected',validation={checksumValid:!!valid,canonicalPublication:false,stagedOnly:true},bytes=canonicalJson(payload);return this.connection.transaction(()=>{const prior=this.connection.prepare('SELECT * FROM import_staging WHERE import_id=?').get(importId);if(prior){if(prior.source_identity!==sourceIdentity||prior.source_sha256!==sourceSha256||prior.target_kind!==targetKind||prior.payload_json!==bytes||prior.status!==status)return {ok:false,code:'IMPORT_IDENTITY_CONFLICT',importId,stagedOnly:true,canonicalPublication:false};return {ok:!!valid,status,idempotentReplay:true,importId,validation:JSON.parse(prior.validation_json),stagedOnly:true,canonicalPublication:false};}this.connection.prepare('INSERT INTO import_staging(import_id,source_identity,source_sha256,target_kind,payload_json,status,validation_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(importId,sourceIdentity,sourceSha256,targetKind,bytes,status,canonicalJson(validation),nowIso());return {ok:!!valid,importId,status,canonicalPublication:false,stagedOnly:true,validation}})}
}
