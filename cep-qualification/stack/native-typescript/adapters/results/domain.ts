import {CollectionTableMatrixHost} from '../../foundation/collection/table-matrix-host.js';
import type {CollectionTableMatrixDomainAdapter} from '../../foundation/collection/table-matrix.js';
import type {TransientHostOwner} from '../../foundation/global/transient-host.js';
import {TimelineReplayHost} from '../../foundation/timeline/replay-host.js';
import type {TimelineReplayOwner} from '../../foundation/timeline/replay.js';
import {AnalyticalCompareHost} from '../../foundation/analytical/compare-host.js';
import type {AnalyticalCompareOwner} from '../../foundation/analytical/compare.js';
import {createResultsCompareProvider} from '../analytical/results-compare-provider.js';
import {createResultsTimelineProvider} from './timeline-replay-provider.js';

type SealedResultRef={resultId:string;revisionId:string;manifestDigest:string};
type ResultRecordedEvent={eventId?:string;id?:string;seq?:number;[detail:string]:unknown};
type SealedResultRecord=SealedResultRef&{
  sealed:true;recordedEvents:ResultRecordedEvent[];schemaVersion?:string;comparatorVersion?:string;
  label?:string;title?:string;runId?:string;sourceRunInputRef?:{runId?:string}|null;
  status?:string;outcome?:string;provenanceRefs?:unknown[];limitations?:unknown[];
};
type AarRevision={analysisId:string;revision:number;state:string;text:string;
  anchoredEventRefs:string[];analysisDigest:string;resultRef:SealedResultRef;
  resultManifestDigest:string;factMutation:false};
type AarEntry=AarRevision&{revisions:AarRevision[]};
type AarDraft={resultRef:SealedResultRef;resultManifestDigest:string;
  expectedRevision:number;text:string;anchoredEventRefs:string[];
  factMutation:false;formalTransition:false;state:'DRAFT'};
type ResultsPersistence={saveAar?:(input:{ref:SealedResultRef;expectedRevision:number;analysis:AarEntry})=>Promise<{ok:boolean;code?:string;persisted?:boolean;readback?:boolean;currentStateMatches?:boolean;resultRef?:SealedResultRef;revision?:number;analysisId?:string;factMutation?:boolean}>};
type ResultsReplayOwner=TimelineReplayOwner&{owner:string};
type ResultsCompareOwner=AnalyticalCompareOwner&{owner:string;sessions:Map<string,unknown>};
type ResultsDomainOptions={records?:SealedResultRecord[];providerState?:string;
  providerError?:{code?:string;message?:string}|null;
  determinismVerifier?:((input:{result:SealedResultRecord})=>unknown)|null;
  persistence?:ResultsPersistence|null;
  timelineReplayOwner?:ResultsReplayOwner|null;
  analyticalCompareOwner?:ResultsCompareOwner|null;
};
const clone=value=>value==null?value:structuredClone(value);
const freeze=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};
const required=(value,code)=>{if(typeof value!=='string'||!value.trim())throw Error(code);return value.trim()};
const exactRef=record=>freeze({resultId:required(record?.resultId,'RESULT_ID_REQUIRED'),revisionId:required(record?.revisionId,'RESULT_REVISION_ID_REQUIRED'),manifestDigest:required(record?.manifestDigest,'RESULT_MANIFEST_DIGEST_REQUIRED')});
// A tuple key must be unambiguous: valid Result IDs/revisions can each contain '@'.
const keyOf=ref=>JSON.stringify([ref.resultId,ref.revisionId]);
// Synthetic replay positions must never become durable event provenance.
const eventIdentity=(event,index)=>event?.eventId||event?.id||(event?.seq!==undefined?`seq:${String(event.seq)}`:event?.sequence!==undefined?`seq:${String(event.sequence)}`:null);
const anchorableEventIds=record=>new Set((record.recordedEvents||[]).map(eventIdentity).filter(x=>x!==null).map(String));
const hash=text=>{let h=0x811c9dc5;for(const ch of String(text)){h^=ch.codePointAt(0);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')};

function sealedRecord(input){
  const record=clone(input),ref=exactRef(record);
  if(record.sealed!==true)throw Error('RESULT_REVISION_NOT_SEALED');
  if(record.recordedEvents!==undefined&&!Array.isArray(record.recordedEvents))throw Error('RESULT_RECORDED_EVENTS_ARRAY_REQUIRED');
  const seen=new Set();
  for(const [index,event] of (record.recordedEvents||[]).entries()){
    if(!event||typeof event!=='object'||Array.isArray(event))throw Error(`RESULT_RECORDED_EVENT_INVALID:${index}`);
    const id=eventIdentity(event,index);
    if(id!==null){if(seen.has(String(id)))throw Error(`RESULT_RECORDED_EVENT_ID_DUPLICATE:${String(id)}`);seen.add(String(id));}
  }
  return freeze({...record,...ref,recordedEvents:clone(record.recordedEvents||[])});
}
function sourceEventFrom(projected){return clone(projected?.selection?.selectedEvent?.presentationMeta?.sourceEvent??null)}
function gapSelected(projected){return projected?.selection?.selectedEvent?.presentationMeta?.recordedGap===true}

export class W03ResultsDomain {
  declare owner:'W03ResultsDomain';
  declare providerState:string;
  declare providerError:{code?:string;message?:string}|null;
  declare records:ReadonlyArray<SealedResultRecord>;
  declare byId:Map<string,SealedResultRecord>;
  declare aar:Map<string,AarEntry>;
  declare aarDrafts:Map<string,AarDraft>;
  declare pendingAar:Map<string,{expectedRevision:number;analysisId:string}>;
  declare persistence:ResultsPersistence|null;
  declare determinismVerifier:ResultsDomainOptions['determinismVerifier'];
  declare replayOwner:ResultsReplayOwner;
  declare replayRef:SealedResultRef|null;
  declare replayProvider:ReturnType<typeof createResultsTimelineProvider>|null;
  declare compareOwner:ResultsCompareOwner;
  declare provider:ReturnType<typeof createResultsCompareProvider>;
  constructor(options:ResultsDomainOptions={}){
    const {records=[],providerState=undefined,providerError=null,determinismVerifier=null,persistence=null,timelineReplayOwner=null,analyticalCompareOwner=null}=options;
    this.owner='W03ResultsDomain';
    const requestedState=String(providerState||((records?.length||0)>0?'AVAILABLE':'UNAVAILABLE')).toUpperCase();
    if(!['AVAILABLE','EMPTY','UNAVAILABLE','ERROR'].includes(requestedState))throw Error('RESULTS_PROVIDER_STATE_INVALID');
    if(requestedState==='EMPTY'&&(records?.length||0)>0)throw Error('RESULTS_EMPTY_PROVIDER_HAS_RECORDS');
    this.providerState=requestedState==='AVAILABLE'&&!(records?.length||0)?'EMPTY':requestedState;
    this.providerError=clone(providerError);
    this.records=freeze(['AVAILABLE','EMPTY'].includes(this.providerState)?records.map(sealedRecord):[]);
    this.byId=new Map(this.records.map(record=>[keyOf(record),record]));
    this.aar=new Map();this.aarDrafts=new Map();this.pendingAar=new Map();
    this.persistence=persistence;
    this.determinismVerifier=determinismVerifier;
    if(!timelineReplayOwner)throw Error('RESULTS_SHARED_TIMELINE_REPLAY_OWNER_REQUIRED');
    this.replayOwner=timelineReplayOwner;
    if(this.replayOwner?.owner!=='TimelineReplayOwner')throw Error('RESULTS_TIMELINE_REPLAY_OWNER_REQUIRED');
    this.replayRef=null;this.replayProvider=null;
    if(!analyticalCompareOwner)throw Error('RESULTS_SHARED_ANALYTICAL_COMPARE_OWNER_REQUIRED');
    this.compareOwner=analyticalCompareOwner;
    if(this.compareOwner?.owner!=='AnalyticalCompareOwner')throw Error('RESULTS_ANALYTICAL_COMPARE_OWNER_REQUIRED');
    this.provider=createResultsCompareProvider(this.records);
    this.compareOwner.registerProvider(this.provider);
  }
  hydrateAar(entries=[],{catalogMode='FULL'}={}){
    if(!Array.isArray(entries)||!['FULL','PARTIAL'].includes(catalogMode))throw Error('RESULT_AAR_CATALOG_INVALID');
    const staged=catalogMode==='FULL'?new Map():new Map(this.aar),seen=new Set();
    const fields=['analysisId','revision','state','text','anchoredEventRefs','analysisDigest','resultRef','resultManifestDigest','factMutation'];
    const semantic=value=>JSON.stringify(fields.map(field=>value?.[field]));
    for(const raw of entries){
      const entry=clone(raw),record=this._record(entry.resultRef),key=keyOf(record);
      if(seen.has(key))throw Error('RESULT_AAR_DUPLICATE_REF');seen.add(key);
      if(entry.resultManifestDigest!==record.manifestDigest||entry.factMutation!==false||entry.state!=='SAVED'||typeof entry.analysisId!=='string'||!entry.analysisId.trim()||!Number.isSafeInteger(entry.revision)||entry.revision<1||!Array.isArray(entry.revisions)||entry.revisions.length!==entry.revision)throw Error('RESULT_AAR_HYDRATION_CONTEXT_MISMATCH');
      const eventRefs=anchorableEventIds(record);
      for(const [index,row] of entry.revisions.entries()){
        if(row.revision!==index+1||row.analysisId!==entry.analysisId||row.state!=='SAVED'||typeof row.text!=='string'||row.factMutation!==false||JSON.stringify(exactRef(row.resultRef))!==JSON.stringify(exactRef(record))||row.resultManifestDigest!==record.manifestDigest||!Array.isArray(row.anchoredEventRefs)||row.anchoredEventRefs.some(ref=>!eventRefs.has(String(ref))))throw Error('RESULT_AAR_HISTORY_INVALID');
      }
      if(semantic(entry)!==semantic(entry.revisions.at(-1)))throw Error('RESULT_AAR_LATEST_HISTORY_MISMATCH');
      const old=this.aar.get(key);if(old?.state==='SAVED'&&(entry.revision<old.revision||entry.analysisId!==old.analysisId||entry.revisions.slice(0,old.revision).some((row,index)=>semantic(row)!==semantic(old.revisions[index]))))throw Error('RESULT_AAR_COMMITTED_HISTORY_CONFLICT');
      staged.set(key,freeze(entry));
    }
    this.aar=staged;return this.aar.size;
  }
  providerAvailability(){return freeze({state:this.providerState,enabled:this.providerState==='AVAILABLE',code:`RESULTS_PROVIDER_${this.providerState}`,reason:this.providerState==='UNAVAILABLE'?'Results provider is not bound.':this.providerState==='EMPTY'?'Results provider is available and returned no sealed Results.':this.providerState==='ERROR'?String(this.providerError?.code||this.providerError?.message||'Results provider failed.'):'',error:clone(this.providerError),availabilityOwner:this.owner});}
  _record(ref){
    const exact=exactRef(ref),record=this.byId.get(keyOf(exact));
    if(!record)throw Error('RESULT_REVISION_ABSENT');
    if(record.manifestDigest!==exact.manifestDigest)throw Error('RESULT_MANIFEST_DIGEST_REVISION_CONTRADICTION');
    return record;
  }
  listResults(){return freeze(this.records.map(record=>({ref:exactRef(record),sealed:true,schemaVersion:record.schemaVersion||'',comparatorVersion:record.comparatorVersion||'',label:record.label||record.title||record.resultId,runId:record.runId||record.sourceRunInputRef?.runId||'',status:record.status||record.outcome||'SEALED',eventCount:record.recordedEvents.length,provenanceRefs:clone(record.provenanceRefs||[])})))}
  resultProjection(ref){const record=this._record(ref);return freeze({ref:exactRef(record),sealed:true,label:record.label||record.title||record.resultId,status:record.status||record.outcome||'SEALED',runId:record.runId||record.sourceRunInputRef?.runId||'',schemaVersion:record.schemaVersion||'',comparatorVersion:record.comparatorVersion||'',sourceRunInputRef:clone(record.sourceRunInputRef||null),provenanceRefs:clone(record.provenanceRefs||[]),limitations:clone(record.limitations||[]),recordedEventCount:record.recordedEvents.length,historicalTerminalBytesInert:true})}
  /**
   * Read-only projection of the sealed Result's own recorded event stream for AAR/Replay
   * presentation. It reuses the same thin timeline provider the shared TimelineReplayOwner
   * consumes, so presentation can never derive an event the owner would not expose; no event,
   * timestamp, phase or gap is reconstructed and nothing is mutated.
   */
  recordedTimeline(ref){
    const record=this._record(ref),snapshot=createResultsTimelineProvider(record).readTimeline();
    return freeze({resultRef:exactRef(record),status:snapshot.status,truthClass:snapshot.truthClass,streamId:snapshot.streamId,revision:snapshot.revision,label:snapshot.label,stateMessage:snapshot.stateMessage,events:clone(snapshot.events||[]),eventCount:(snapshot.events||[]).length,recordedOnly:true,eventsReconstructed:false,replayExecutesRuntime:false});
  }
  hasReplaySelection(){return !!this.replayRef}
  replayResult(ref){
    const record=this._record(ref);
    const nextProvider=createResultsTimelineProvider(record);
    this.replayOwner.attachProvider(nextProvider);
    this.replayProvider=nextProvider;this.replayRef=exactRef(record);
    return this.replayState();
  }
  /**
   * Advance the shared TimelineReplayOwner cursor. Boundary/invalid deltas are passed through
   * unchanged so the shared owner can refuse them truthfully (`TIMELINE_STEP_INVALID`); they are
   * never coerced into a real step. The returned receipt carries the unchanged replay state plus
   * the owner's acceptance truth.
   */
  step(delta){
    if(!this.replayRef)throw Error('RESULT_REPLAY_NOT_SELECTED');
    const requested=delta===undefined||delta===null||delta===''?1:Number(delta);
    // The shared TimelineReplayOwner can be rebound by another surface.
    // Never step a foreign provider under the retained Results selection.
    if(this.replayState().state==='UNAVAILABLE')throw Error('RESULT_REPLAY_PROVIDER_DRIFT');
    const receipt=this.replayOwner.step(requested);
    return freeze({...this.replayState(),accepted:receipt?.accepted!==false,code:receipt?.code||null,action:receipt?.action||null,stepRequested:String(requested)});
  }
  replayState(){
    const projected=this.replayOwner.project(),hasSelection=!!this.replayRef;
    const ownerMatches=hasSelection&&this.replayProvider!==null&&
      this.replayOwner.provider===this.replayProvider&&projected.provider.domainKind==='results'&&
      projected.timeline.streamId===keyOf(this.replayRef)&&
      projected.timeline.revision===this.replayRef.revisionId;
    const state=!hasSelection?'IDLE':!ownerMatches?'UNAVAILABLE':projected.timeline.status==='EMPTY'?'EMPTY':gapSelected(projected)?'GAP':'PAUSED';
    return freeze({owner:this.owner,replayOwner:projected.owner,replayOwnerToken:projected.ownerToken,ref:clone(this.replayRef),key:this.replayRef?keyOf(this.replayRef):null,index:ownerMatches?projected.timeline.index:-1,state,event:ownerMatches?sourceEventFrom(projected):null,selectedEventId:ownerMatches?projected.selection.selectedEventId:null,timelineStatus:ownerMatches?projected.timeline.status:'UNAVAILABLE',total:ownerMatches?projected.timeline.total:0,replayExecutesRuntime:false,historicalTerminalBytesInert:true,canonicalHistoryClaimByGenericOwner:false,providerCanonicalHistoryClaim:ownerMatches&&projected.provider.providerCanonicalClaim===true,presentationTruth:clone(projected.presentationTruth),...(hasSelection&&!ownerMatches?{code:'RESULT_REPLAY_PROVIDER_DRIFT'}:{})})
  }
  compare({left,right}:{left:SealedResultRef;right:SealedResultRef}){const id=this.provider.descriptor().providerId,pair=this.compareOwner.createPair({left:{providerId:id,ref:left},right:{providerId:id,ref:right}}),sessionId='results:'+pair.pairId;const outcome=this.compareOwner.sessions.has(sessionId)?this.compareOwner.replaceSessionPair(sessionId,pair):this.compareOwner.openSession(sessionId,pair);return freeze({...clone(outcome),sessionId})}
  workingState(){return {schema:'cep.results.working.v1',domain:'results',externalAuthority:false,drafts:[...this.aarDrafts.values()].map(clone)};}
  restoreWorkingState(payload:{schema:string;domain:string;externalAuthority:boolean;drafts:AarDraft[]}){
    if(payload?.schema!=='cep.results.working.v1'||payload.domain!=='results'||payload.externalAuthority!==false||!Array.isArray(payload.drafts))throw Error('AAR_WORKING_STATE_INVALID');
    const valid=new Map();
    for(const draft of payload.drafts){
      const record=this._record(draft.resultRef),key=keyOf(record),saved=this.aar.get(key);
      if(valid.has(key))throw Error('AAR_WORKING_DUPLICATE_REF');
      if(this.pendingAar.has(key))throw Error('AAR_WORKING_SAVE_IN_FLIGHT');
      if(draft.factMutation!==false||draft.formalTransition!==false||draft.state!=='DRAFT'||draft.resultManifestDigest!==record.manifestDigest||typeof draft.text!=='string'||!Array.isArray(draft.anchoredEventRefs)||draft.anchoredEventRefs.some(id=>!anchorableEventIds(record).has(String(id))))throw Error('AAR_WORKING_EXACT_SEALED_CONTEXT_REQUIRED');
      if(draft.expectedRevision!==(saved?.revision||0))throw Error('AAR_WORKING_STALE_REVISION');
      valid.set(key,freeze(clone({...draft,resultRef:exactRef(record)})));
    }
    this.aarDrafts=valid;return this.workingState();
  }
  updateAarDraft({ref,text,anchoredEventRefs}:{ref:SealedResultRef;text:string;anchoredEventRefs?:string[]}={ref:undefined,text:''}){
    const record=this._record(ref),key=keyOf(record),existing=this.aar.get(key),prior=this.aarDrafts.get(key),events=anchorableEventIds(record);
    const anchors=anchoredEventRefs===undefined?(prior?.anchoredEventRefs??existing?.anchoredEventRefs??[]):anchoredEventRefs;
    if(Array.isArray(anchors)&&new Set(anchors).size!==anchors.length)throw Error('RESULT_AAR_DUPLICATE_EVENT_ANCHOR');
    if(!Array.isArray(anchors)||anchors.some(id=>typeof id!=='string'||!events.has(id)))throw Error('AAR_WORKING_EVENT_REF_ABSENT');
    const draft=freeze({resultRef:exactRef(record),resultManifestDigest:record.manifestDigest,expectedRevision:existing?.revision||0,text:String(text),anchoredEventRefs:clone(anchors),factMutation:false,formalTransition:false,state:'DRAFT'});
    this.aarDrafts.set(key,draft);return clone(draft);
  }
  aarProjection(ref){
    const record=this._record(ref),entry=this.aar.get(keyOf(record));
    const draft=this.aarDrafts.get(keyOf(record));if(!entry)return freeze({resultRef:exactRef(record),state:draft?'DRAFT':'EMPTY',analysisId:null,revision:0,analysisDigest:null,revisions:[],resultManifestDigest:record.manifestDigest,factMutation:false,...(draft?{workingText:draft.text,workingAnchoredEventRefs:clone(draft.anchoredEventRefs)}:{} )});
    return freeze({...clone(entry),...(draft?{state:'DRAFT',workingText:draft.text,workingAnchoredEventRefs:clone(draft.anchoredEventRefs)}:{} )});
  }
  annotate({ref,text,analysisId=null,expectedRevision=null,state='DRAFT',anchoredEventRefs}:{ref:SealedResultRef;text:string;analysisId?:string|null;expectedRevision?:number|null;state?:string;anchoredEventRefs?:string[]}={ref:undefined,text:''}){
    const record=this._record(ref),key=keyOf(record),existing=this.aar.get(key),normalizedState=String(state||'DRAFT').toUpperCase();
    if(!['DRAFT','SAVED'].includes(normalizedState))throw Error(`RESULT_AAR_STATE_INVALID:${normalizedState}`);
    const expected=expectedRevision===null||expectedRevision===undefined?(existing?.revision??0):Number(expectedRevision);
    const current=existing?.revision??0;
    if(this.pendingAar.has(key)&&normalizedState==='SAVED')return freeze({ok:false,persisted:false,conflict:true,state:'CONFLICT',code:'AAR_SAVE_IN_FLIGHT',resultRef:exactRef(record),revision:current,factMutation:false});
    if(!Number.isInteger(expected)||expected<0)throw Error('RESULT_AAR_EXPECTED_REVISION_INVALID');
    if(expected!==current)return freeze({resultRef:exactRef(record),state:'CONFLICT',analysisId:existing?.analysisId||analysisId||null,expectedRevision:expected,currentRevision:current,analysisDigest:existing?.analysisDigest||null,resultManifestDigest:record.manifestDigest,factMutation:false,conflict:true});
    const nextRevision=current+1,id=analysisId||existing?.analysisId||`AAR-${record.resultId}-${record.revisionId}`;
    if(existing&&analysisId&&analysisId!==existing.analysisId)throw Error('RESULT_AAR_ANALYSIS_ID_CONTRADICTION');
    const requestedAnchors=anchoredEventRefs===undefined?(this.aarDrafts.get(key)?.anchoredEventRefs??existing?.anchoredEventRefs??[]):anchoredEventRefs;
    if(!Array.isArray(requestedAnchors)||requestedAnchors.some(value=>typeof value!=='string')||new Set(requestedAnchors).size!==requestedAnchors.length)throw Error('RESULT_AAR_EVENT_REFS_ARRAY_REQUIRED');
    const anchors=clone(requestedAnchors);
    const eventRefs=anchorableEventIds(record);
    for(const anchor of anchors)if(!eventRefs.has(anchor))throw Error(`RESULT_AAR_EVENT_REF_ABSENT:${anchor}`);
    const body=String(text||'');
    const analysisDigest=`aar-fnv1a32:${hash(JSON.stringify({id,revision:nextRevision,state:normalizedState,text:body,anchoredEventRefs:anchors,resultId:record.resultId,resultRevisionId:record.revisionId,resultManifestDigest:record.manifestDigest}))}`;
    const revision=freeze({analysisId:id,revision:nextRevision,state:normalizedState,text:body,anchoredEventRefs:anchors,analysisDigest,resultRef:exactRef(record),resultManifestDigest:record.manifestDigest,factMutation:false});
    const revisions=freeze([...(existing?.revisions||[]),revision]);
    const entry=freeze({...revision,revisions});
    if(normalizedState==='SAVED'&&this.persistence?.saveAar){
      const inFlight={expectedRevision:expected,analysisId:id};
      this.pendingAar.set(key,inFlight);
      if(!this.aarDrafts.has(key))this.updateAarDraft({ref,text:body,anchoredEventRefs:anchors});
      return Promise.resolve().then(()=>this.persistence!.saveAar!({ref:exactRef(record),expectedRevision:expected,analysis:clone(entry)})).then(receipt=>{
        if(receipt?.ok!==true)throw Error(receipt?.code||'AAR_SAVE_FAILED');
        if(receipt.persisted!==true||receipt.readback!==true||receipt.currentStateMatches!==true||receipt.factMutation!==false||receipt.revision!==nextRevision||receipt.analysisId!==id||!receipt.resultRef||receipt.resultRef.resultId!==record.resultId||receipt.resultRef.revisionId!==record.revisionId||receipt.resultRef.manifestDigest!==record.manifestDigest)throw Error('AAR_EXACT_DURABLE_READBACK_REQUIRED');
        // Do not overwrite newer committed history hydrated while the write was in flight.
        if((this.aar.get(key)?.revision??0)!==expected)return freeze({ok:false,persisted:false,conflict:true,state:'CONFLICT',code:'AAR_STALE_ACK_IGNORED',resultRef:exactRef(record),revision:this.aar.get(key)?.revision??0,factMutation:false});
        this.aar.set(key,entry);
        const newer=this.aarDrafts.get(key);
        if(newer&&(newer.text!==body||JSON.stringify(newer.anchoredEventRefs)!==JSON.stringify(anchors)))this.aarDrafts.set(key,freeze({...clone(newer),expectedRevision:nextRevision}));
        else this.aarDrafts.delete(key);
        return freeze({...clone(entry),ok:true,code:'AAR_SAVED',persisted:true,durabilityReceipt:clone(receipt)});
      }).catch(error=>{
        const newer=this.aarDrafts.get(key),committed=this.aar.get(key);
        if(!newer&&!committed)this.updateAarDraft({ref,text:body,anchoredEventRefs:anchors});
        const working=this.aarDrafts.get(key);
        return freeze({resultRef:exactRef(record),analysisId:committed?.analysisId||id,revisions:clone(committed?.revisions||[]),resultManifestDigest:record.manifestDigest,factMutation:false,state:'DRAFT',revision:committed?.revision??0,workingText:working?.text??body,persisted:false,analysisDigest:committed?.analysisDigest||null,ok:false,code:error?.receipt?.code||String(error?.message||error),conflict:/CONFLICT/.test(String(error?.message||''))});
      }).finally(()=>{if(this.pendingAar.get(key)===inFlight)this.pendingAar.delete(key)});
    }
    if(normalizedState==='SAVED'){this.updateAarDraft({ref,text:body,anchoredEventRefs:anchors});return freeze({ok:false,code:'AAR_PERSISTENCE_UNAVAILABLE',state:'DRAFT',persisted:false,resultRef:exactRef(record),revision:current,workingText:body,factMutation:false});}
    // A draft is working state, never a revision of the committed AAR journal.
    // Keep the return's prospective revision for existing draft callers while
    // reporting the last real committed revision explicitly.
    this.updateAarDraft({ref,text:body,anchoredEventRefs:anchors});
    return freeze({...clone(entry),ok:true,code:'AAR_LOCAL_DRAFT',persisted:false,committedRevision:current});
  }
  handoff({ref}:{ref:SealedResultRef}={ref:undefined}){
    const record=this._record(ref),resultRef=exactRef(record);
    return freeze({ok:true,owner:this.owner,envelopeVersion:'candidate-evidence/results-source/1',resultRef,sourceRunInputRef:clone(record.sourceRunInputRef||null),schemaVersion:record.schemaVersion||'',comparatorVersion:record.comparatorVersion||'',provenanceRefs:clone(record.provenanceRefs||[]),limitations:clone(record.limitations||[]),sealed:true,candidateEvidenceOnly:true,formalAdmissionPerformed:false,reviewDecisionPerformed:false,masteryMutation:false,portfolioMutation:false,auditAuthority:false});
  }
  verifyDeterminism({ref}:{ref:SealedResultRef}={ref:undefined}){const record=this._record(ref);if(typeof this.determinismVerifier!=='function')return freeze({ok:false,code:'DETERMINISM_PROVIDER_UNAVAILABLE',reason:'Determinism verification requires a separately admitted execution provider.',runExecuted:false,mutated:false});return this.determinismVerifier({result:clone(record)})}
}

const resultsCollectionAdapter=(domain:W03ResultsDomain):CollectionTableMatrixDomainAdapter<ReturnType<W03ResultsDomain['listResults']>[number]>=>({
  adapterId:'results.sealed-revisions',
  rows:()=>domain.listResults(),
  rowId:row=>keyOf(row.ref),
  rowLabel:row=>String(row.label||row.ref.resultId),
  searchableText:row=>JSON.stringify({label:row.label,ref:row.ref,status:row.status,runId:row.runId}),
  columns:Object.freeze([
    {id:'result',label:'Result',cell:row=>({text:String(row.label||row.ref.resultId),secondary:`${row.ref.resultId}@${row.ref.revisionId}`,direction:'auto'})},
    {id:'status',label:'Status',cell:row=>({text:String(row.status),tone:'accent'})},
    {id:'events',label:'Events',align:'end',cell:row=>String(row.eventCount)}
  ]),
  actions:row=>Object.freeze([{id:'results.replay',label:'Replay recorded Result',ariaLabel:`Replay ${row.ref.resultId}`}])
});

/**
 * Reusable D03C host binding only. It deliberately does not mount a route, select
 * a Result, open an AAR, or claim the D09/D13 integration boundary.
 */
export function bindResultsReusableHosts({domain,roots={},transientHost}:{domain?:W03ResultsDomain;roots?:{collection?:HTMLElement;timeline?:HTMLElement};transientHost?:TransientHostOwner}={}){
  if(domain?.owner!=='W03ResultsDomain')throw Error('RESULTS_DOMAIN_REQUIRED_FOR_SHARED_HOSTS');
  if(!roots.collection)throw Error('RESULTS_COLLECTION_HOST_ROOT_REQUIRED');
  if(!roots.timeline)throw Error('RESULTS_TIMELINE_HOST_ROOT_REQUIRED');
  if(!transientHost)throw Error('RESULTS_SHARED_TRANSIENT_HOST_REQUIRED');
  const collection=new CollectionTableMatrixHost({root:roots.collection,adapter:resultsCollectionAdapter(domain),title:'Sealed Results',transientHost});
  const timeline=new TimelineReplayHost(roots.timeline,domain.replayOwner);
  const analytical=new AnalyticalCompareHost(domain.compareOwner);
  return Object.freeze({
    owner:'ResultsReusableHostBinding',domainOwner:domain.owner,
    collection,timeline,analytical,
    ownerIdentity:Object.freeze({timeline:timeline["owner"]===domain.replayOwner,analytical:analytical["owner"]===domain.compareOwner}),
    reachable:true,finalRouteMounted:false,aarMounted:false,downstreamOwner:'D09/D13'
  });
}
