import {describePersistedLearnSource} from '../../dist/adapters/learn-working-source.js';
import {projectCommittedLearnProgress} from '../../dist/adapters/learn.js';
/** Read-only projection over existing committed owner data; no Today progress store. */
export function readLocalTodayProjection(provider,workingStates){return provider.connection.transaction(()=>{const observedAt=new Date().toISOString(),recent=[],progress=[],integrityIssues=[];
 // Active Notes only; archived and trash remain intact at the Notes owner.
 // Filter and bound in the same SQLite snapshot before committed payload reads.
 const excluded=['FIXTURE','DEMO','SYNTHETIC','ACCEPTANCE','NON_PRODUCTION','UNAVAILABLE'];
 // Classifications belong to declared provenance fields and source kind, not
 // arbitrary authored descriptions. Token boundaries avoid treating e.g.
 // DEMONSTRATION as DEMO, while retaining compound DEMO_TEST classifications.
 const declaredClassification=`('_'||upper(replace(replace(replace(
  coalesce(d.source_kind,'')||'_'||coalesce(json_extract(d.provenance_json,'$.kind'),'')||'_'||
  coalesce(json_extract(d.provenance_json,'$.classification'),'')||'_'||
  coalesce(json_extract(d.provenance_json,'$.truth'),'')||'_'||
  coalesce(json_extract(d.provenance_json,'$.sourceClassification'),''),'-','_'),':','_'),' ','_'))||'_')`;
 const rows=provider.connection.prepare(`SELECT d.document_id,d.current_revision_id,d.source_kind,d.provenance_json,n.note_id,c.title,
  CASE WHEN n.note_id IS NULL THEN d.updated_at ELSE n.updated_at END AS updated_at
  FROM structured_documents d LEFT JOIN note_catalog n ON n.document_id=d.document_id
  LEFT JOIN structured_document_catalog c ON c.document_id=d.document_id AND c.revision_id=d.current_revision_id
  WHERE (n.note_id IS NULL OR n.lifecycle='active') AND d.document_id<>'learn-unavailable'
  AND (n.note_id IS NULL OR (n.note_id NOT LIKE 'cep-test-%' AND n.note_id NOT LIKE 'r7-%'))
  AND ${excluded.map(()=>`instr(${declaredClassification},?)=0`).join(' AND ')}
  ORDER BY updated_at DESC,d.document_id ASC LIMIT 20`).all(...excluded.map(marker=>'_'+marker+'_'));
 for(const row of rows){let record;try{record=provider.readCommitted(row.document_id,{metadataOnly:true})}catch(error){if(!['DOCUMENT_REVISION_INTEGRITY_FAILURE','CONTENT_DIGEST_MISMATCH'].includes(error?.code))throw error;integrityIssues.push({documentId:row.document_id,currentRevisionId:row.current_revision_id,code:error.code});continue;}if(!record)continue;
 const authoredTitle=row.title;
 const title=typeof authoredTitle==='string'&&authoredTitle.trim()?authoredTitle:row.note_id?{ar:'ملاحظة بلا عنوان',en:'Untitled note'}:row.document_id;
 const recentRow={id:row.document_id,kind:'RECENT_CONTEXT',title,sourceRef:row.document_id+'@'+row.current_revision_id,updatedAt:row.updated_at,sourceClassification:'LOCAL_COMMITTED_READ_SIDE',canonicalProgress:false,masteryWrite:false};
 recent.push(recentRow);
}
 // Read at most the newest 20 committed attempts, not an unbounded historical list.
 const progressIntegrityIssues=[],progressSources=new Map();
 for(const row of workingStates.list({domain:'learn'}).rows.slice(0,20)){
  let record;
  try{record=workingStates.read({domain:'learn',stateId:row.state_id});}catch(error){
   if(error?.code!=='WORKING_STATE_DIGEST_MISMATCH')throw error;
   progressIntegrityIssues.push({domain:'learn',stateId:row.state_id,slotKind:row.slot_kind,storageRevision:row.revision,code:error.code});continue;
  }
  const documentId=record.payload?.binding?.documentId;
  if(typeof documentId!=='string'||!documentId)continue;
  let committed;
  try{if(!progressSources.has(documentId))progressSources.set(documentId,provider.readCommitted(documentId));committed=progressSources.get(documentId)}catch(error){
   if(!['DOCUMENT_REVISION_INTEGRITY_FAILURE','CONTENT_DIGEST_MISMATCH'].includes(error?.code))throw error;
   const issue={documentId,currentRevisionId:provider.currentRevision(documentId),code:error.code};
   progressIntegrityIssues.push(issue);continue;
  }
  const source=describePersistedLearnSource(committed?{ok:true,...committed}:null,documentId);
  const current=projectCommittedLearnProgress(source,record);if(!current)continue;
  progress.push({id:row.state_id,kind:'PROGRESS',title:current.title,activityId:current.activityId,
   activityRevision:current.activityRevision,sourceDocumentId:current.sourceDocumentId,sourceRevisionId:current.sourceRevisionId,
   attemptId:current.attemptId,value:current.state,updatedAt:row.updated_at,state:current.state,
   sourceRef:row.state_id+'@storage-'+record.revision,sourceClassification:'LOCAL_COMMITTED_LEARNING_PROGRESS',
   persisted:true,externalAssessment:false,masteryWrite:false});
 }
 const recentState=integrityIssues.length?'PARTIAL':recent.length?'AVAILABLE_DATA':'AVAILABLE_EMPTY';
 return {ok:true,canonicalWrites:false,masteryWrites:false,integrityIssues:[...integrityIssues,...progressIntegrityIssues],providers:[{id:'today.local-recent-context',observation:{state:recentState,reason:integrityIssues.length?'TODAY_SOURCE_INTEGRITY_PARTIAL':'',errorRef:integrityIssues.length?'persistence:integrity:broken-current-revision':null,integrityIssues,observedAt,items:recent}},{id:'today.local-learning-progress',observation:{state:progressIntegrityIssues.length?'PARTIAL':progress.length?'AVAILABLE_DATA':'AVAILABLE_EMPTY',reason:progressIntegrityIssues.length?'TODAY_SOURCE_INTEGRITY_PARTIAL':'',errorRef:progressIntegrityIssues.length?'persistence:integrity:broken-current-revision':null,integrityIssues:progressIntegrityIssues,observedAt,items:progress}}]};});}
