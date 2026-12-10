import {bindDomainWorkingPersistence} from '../persistence/domain-state-client.js';
import {CollectionTableMatrixHost} from '../../foundation/collection/table-matrix-host.js';
import {AnalyticalCompareHost} from '../../foundation/analytical/compare-host.js';
import {AnalyticalCompareOwner} from '../../foundation/analytical/compare.js';
import {DomainWorkingStateClient} from '../persistence/domain-state-client.js';
import {TransientHostOwner} from '../../foundation/global/transient-host.js';
import type {CollectionTableMatrixDomainAdapter} from '../../foundation/collection/table-matrix.js';
import {createRqCompareProvider} from '../analytical/rq-compare-provider.js';
const clone=value=>value===undefined?undefined:structuredClone(value);
const nonEmpty=value=>typeof value==='string'&&value.trim().length>0;
const exactSourceRevision=ref=>!!ref&&['sourceId','revision','digest','locator'].every(key=>nonEmpty(ref[key]));
const normalizeScope=scope=>Array.isArray(scope)?[...new Set(scope.map(value=>String(value||'').trim()).filter(Boolean))].sort():[];

export const RQ_DOMAIN_OWNER='RQDomainAdapter';

type SourceRevisionRef={sourceId:string;revision:string;digest:string;locator:string};
type RqRecord=SourceRevisionRef & {title?:string;label?:string;status?:string;excluded?:boolean;[key:string]:unknown};
type RqSessionContext={workingAnalysisId:string;scope:string[];left:SourceRevisionRef|null;right:SourceRevisionRef|null};
type RqWorkingMetadata={title:string;query:string;notes:string};
type RqWorkingConflict={id:string;author:string;revision:string;classification:string;rationale:string;workingAnalysisId:string;formalReview:false};
type RqDomainOptions={
  persistence?:DomainWorkingStateClient|null;
  analyticalCompareOwner?:AnalyticalCompareOwner|null;
  providerClassification?:string;
  providerAdmitted?:boolean;
  readModel?:{presentation?:unknown;[key:string]:unknown}|null;
  providerEpistemicState?:string|null;
  providerId?:string;
  comparatorVersion?:string;
};
/** Domain owns analysis working state; comparison semantics remain owned by AnalyticalCompareOwner. */
export class RQDomainAdapter{
  declare owner:typeof RQ_DOMAIN_OWNER;
  declare providerAdmitted:boolean;
  declare providerClassification:string;
  declare providerEpistemicState:string;
  declare readModel:RqDomainOptions['readModel'];
  declare records:RqRecord[];
  declare compareOwner:AnalyticalCompareOwner;
  declare provider:ReturnType<typeof createRqCompareProvider>;
  declare providerId:string;
  declare workingBindings:Map<string,ReturnType<typeof bindDomainWorkingPersistence>>;
  declare sessions:Set<string>;
  declare sessionContexts:Map<string,RqSessionContext>;
  declare workingConflicts:Map<string,RqWorkingConflict>;
  declare persistence:DomainWorkingStateClient|null;
  declare analysisMetadata:Map<string,RqWorkingMetadata>;
  constructor(records:RqRecord[]=[],options:RqDomainOptions={}){
    this.owner=RQ_DOMAIN_OWNER;
    const {persistence=null,analyticalCompareOwner=null,providerClassification='ADMITTED_CURRENT_PROVIDER',providerAdmitted=Array.isArray(records)&&records.length>0,readModel=null,providerEpistemicState=null,...providerOptions}=options||{};
    this.providerAdmitted=providerAdmitted===true;
    this.providerClassification=String(providerClassification||'UNSPECIFIED_PROVIDER_CLASSIFICATION');
    this.providerEpistemicState=String(providerEpistemicState||(this.providerAdmitted?'AVAILABLE':'UNAVAILABLE'));
    this.readModel=clone(readModel);
    this.records=clone(this.providerAdmitted?records:[]);
    if(!analyticalCompareOwner)throw Error('RQ_SHARED_ANALYTICAL_COMPARE_OWNER_REQUIRED');
    this.compareOwner=analyticalCompareOwner;
    if(this.compareOwner?.ownerToken!=='AnalyticalCompare')throw Error('CENTRAL_ANALYTICAL_COMPARE_REQUIRED');
    this.provider=createRqCompareProvider(this.records,providerOptions);
    this.compareOwner.registerProvider(this.provider);
    this.providerId=this.provider.descriptor().providerId;
    this.workingBindings=new Map();this.sessions=new Set();
    this.sessionContexts=new Map();
    this.workingConflicts=new Map();this.persistence=persistence;this.analysisMetadata=new Map();
  }
  descriptor(){return {
    owner:this.owner,
    compareOwner:this.compareOwner.owner,
    providerId:this.providerId,
    providerAdmitted:this.providerAdmitted,
    providerClassification:this.providerClassification,
    providerTruth:this.providerAdmitted?'ADMITTED_CURRENT_PROVIDER':this.providerEpistemicState==='EMPTY'?'EMPTY_CURRENT_PROVIDER':'UNAVAILABLE_NO_ADMITTED_CURRENT_PROVIDER',
    epistemicState:this.providerEpistemicState,
    analysisSessionPersistence:this.persistence?'BOUND_LOCAL_SQLITE':'UNAVAILABLE',
    formalReviewAuthority:false,
    visualReferenceCeiling:'REVIEWED_FINAL_CANDIDATE',
    exactCompareContext:{left:'SourceRevision',right:'SourceRevision',workingAnalysisId:'required',scope:'required-non-empty'}
  };}
  presentationModel(){return clone(this.readModel?.presentation||null);}
  providerReadModel(){return clone(this.readModel||null);}
  providerAvailability(){return this.providerAdmitted?{enabled:true,code:'AVAILABLE',epistemicState:'AVAILABLE',reason:'Admitted current RQ provider is bound.'}:this.providerEpistemicState==='EMPTY'?{enabled:false,code:'RQ_CURRENT_PROVIDER_EMPTY',epistemicState:'EMPTY',reason:'The bound current RQ provider is available but contains no SourceRevision rows.'}:{enabled:false,code:'RQ_CURRENT_PROVIDER_UNAVAILABLE',epistemicState:'UNAVAILABLE',reason:'No admitted current RQ provider is bound.'};}
  search(query='',options:{includeExcluded?:boolean;includeExcludedIds?:string[]}={}){
    if(!this.providerAdmitted){const state=this.providerAvailability();return {ok:false,status:state.code,epistemicState:state.epistemicState,query,items:[],excluded:[],trace:[],providerAdmitted:false,providerClassification:this.providerClassification,persisted:false,formalReview:false};}
    const q=String(query||'').trim().toLocaleLowerCase('en-US'),includeExcluded=options.includeExcluded===true,requestedExcludedIds=new Set((options.includeExcludedIds||[]).map(String));
    const list=clone(this.records),matches=item=>!q||JSON.stringify(item).toLocaleLowerCase('en-US').includes(q),isExcluded=item=>item?.excluded===true||String(item?.status||'').toUpperCase()==='EXCLUDED';
    const trace=list.filter(matches).map(item=>({sourceRevision:clone(item),excluded:isExcluded(item),included:!isExcluded(item)||includeExcluded||requestedExcludedIds.has(String(item?.sourceId||'')),reason:isExcluded(item)?'EXCLUDED_SOURCE_TRACEABLE':'IN_SCOPE_SOURCE'}));
    const items=trace.filter(item=>item.included).map(item=>clone(item.sourceRevision));
    return {ok:true,status:'WORKING_SEARCH',epistemicState:items.length?'AVAILABLE':'EMPTY',query,items,excluded:trace.filter(item=>item.excluded&&!item.included),trace,providerAdmitted:true,providerClassification:this.providerClassification,persisted:false,formalReview:false};
  }
  compareContext(payload:{workingAnalysisId?:string;sessionId?:string;scope?:string[];left?:SourceRevisionRef;right?:SourceRevisionRef}={}){
    const workingAnalysisId=String(payload.workingAnalysisId||payload.sessionId||'').trim(),scope=normalizeScope(payload.scope),left=payload.left,right=payload.right;
    return {workingAnalysisId,scope,left:clone(left),right:clone(right),exactPair:exactSourceRevision(left)&&exactSourceRevision(right)};
  }
  compareAvailability(payload:Parameters<RQDomainAdapter['compareContext']>[0]={}){
    const context=this.compareContext(payload);
    if(!this.providerAdmitted){const state=this.providerAvailability();return {...state,context};}
    if(!context.exactPair)return {enabled:false,code:'RQ_COMPARE_EXACT_SOURCE_REVISION_PAIR_REQUIRED',reason:'rq.compare requires two exact SourceRevision references.'};
    if(!context.workingAnalysisId)return {enabled:false,code:'RQ_COMPARE_WORKING_ANALYSIS_CONTEXT_REQUIRED',reason:'rq.compare requires a workingAnalysisId/sessionId.'};
    if(!context.scope.length)return {enabled:false,code:'RQ_COMPARE_SCOPE_REQUIRED',reason:'rq.compare requires explicit non-empty scope context.'};
    try{
      const current=(ref:SourceRevisionRef)=>this.records.find(row=>row.sourceId===ref.sourceId&&row.revision===ref.revision&&row.digest===ref.digest&&row.locator===ref.locator);
      const exactLeft=current(context.left),exactRight=current(context.right);
      if([exactLeft,exactRight].some(row=>row&&(row.excluded===true||String(row.status).toUpperCase()==='EXCLUDED')))return {enabled:false,code:'RQ_COMPARE_EXCLUDED_REVISION_DENIED',reason:'An explicitly excluded SourceRevision is traceable but cannot be compared as an admitted source.',context};
      const left=this.provider.resolve(context.left),right=this.provider.resolve(context.right);
      if(left?.state!=='RESOLVED')return {enabled:false,code:`RQ_COMPARE_LEFT_${String(left?.state||'UNAVAILABLE')}`,reason:left?.reason||'Left SourceRevision is not resolved by the bound provider.',context};
      if(right?.state!=='RESOLVED')return {enabled:false,code:`RQ_COMPARE_RIGHT_${String(right?.state||'UNAVAILABLE')}`,reason:right?.reason||'Right SourceRevision is not resolved by the bound provider.',context};
      const exactPair=this.compareOwner.createPair({
        left:{providerId:this.providerId,ref:context.left},
        right:{providerId:this.providerId,ref:context.right}
      });
      const compatibility=this.provider.preflightCompatibility(left,right,exactPair);
      if(compatibility&&compatibility.compatible===false)return {enabled:false,code:compatibility.reasonCode||'RQ_COMPARE_INCOMPATIBLE',reason:compatibility.reason||'SourceRevision pair is not comparable.',context};
      return {enabled:true,code:'AVAILABLE',reason:'',context,providerResolution:{left:'RESOLVED',right:'RESOLVED'}};
    }catch(error){return {enabled:false,code:'RQ_COMPARE_PROVIDER_RESOLUTION_ERROR',reason:String(error?.message||error),context};}
  }
  compare(payload:Parameters<RQDomainAdapter['compareContext']>[0]={}){
    const availability=this.compareAvailability(payload);
    if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,persisted:false,formalReview:false,canonicalMutation:false};
    const context=availability.context,sessionId=context.workingAnalysisId;
    try{
      const pair=this.compareOwner.createPair({left:{providerId:this.providerId,ref:context.left},right:{providerId:this.providerId,ref:context.right}});
      const result=this.compareOwner.sessions.has(sessionId)?this.compareOwner.replaceSessionPair(sessionId,pair):this.compareOwner.openSession(sessionId,pair);
      if(result.state!=='ERROR'){
        this.sessions.add(sessionId);
        this.sessionContexts.set(sessionId,{workingAnalysisId:sessionId,scope:clone(context.scope),left:clone(context.left),right:clone(context.right)});this.ensureWorkingBinding(sessionId)?.changed();
      }
      return {ok:result.state!=='ERROR',status:result.state,sessionId,pair,result,context:this.sessionContexts.get(sessionId)||clone(context),persisted:false,formalReview:false,canonicalMutation:false};
    }catch(error){return {ok:false,status:'RQ_COMPARE_REJECTED',reason:String(error?.message||error),sessionId,persisted:false,formalReview:false,canonicalMutation:false};}
  }
  project(sessionId){const context=this.sessionContexts.get(sessionId);if(context&&!context.left&&!context.right)return {state:'EMPTY',context:clone(context),provenance:[],receipt:null};if(!this.providerAdmitted)return {state:'UNAVAILABLE',context:clone(context),provenance:[],receipt:null,reason:'RQ_CURRENT_PROVIDER_UNAVAILABLE'};return this.compareOwner.projectSession(sessionId);}
  filter(sessionId,value){return this.compareOwner.setFilter(sessionId,value);}
  review(sessionId:string,payload:{conflict?:{id:string;author:string;revision:string;classification?:string;rationale?:string}}={}){
    if(!this.sessions.has(sessionId))return {ok:false,status:'ANALYSIS_SESSION_UNKNOWN',sessionId,formalReview:false,reviewDecisionAuthority:false,evidenceDecisionWrites:0};
    const projection=this.project(sessionId),conflict=payload?.conflict;
    let workingConflict=null;
    if(conflict){
      if(!nonEmpty(conflict.id)||!nonEmpty(conflict.author)||!nonEmpty(conflict.revision))return {ok:false,status:'RQ_WORKING_CONFLICT_IDENTITY_REQUIRED',sessionId,formalReview:false,reviewDecisionAuthority:false,evidenceDecisionWrites:0};
      workingConflict={id:String(conflict.id),author:String(conflict.author),revision:String(conflict.revision),classification:String(conflict.classification||'UNRESOLVED'),rationale:String(conflict.rationale||''),workingAnalysisId:sessionId,formalReview:false};
      const prior=this.workingConflicts.get(`${sessionId}:${workingConflict.id}`);
      if(prior&&(prior.author!==workingConflict.author||prior.revision!==workingConflict.revision))return {ok:false,status:'RQ_WORKING_CONFLICT_IDENTITY_COLLISION',sessionId,formalReview:false,reviewDecisionAuthority:false,evidenceDecisionWrites:0};
      this.workingConflicts.set(`${sessionId}:${workingConflict.id}`,clone(workingConflict));this.ensureWorkingBinding(sessionId)?.changed();
    }
    return {ok:true,status:'WORKING_REVIEW_ONLY',sessionId,projection,workingConflict,formalReview:false,reviewDecisionAuthority:false,evidenceDecisionWrites:0,persisted:false};
  }
  provenance(sessionId:string,payload:{originalBytesAvailable?:boolean;originalHash?:string}={}){
    if(!this.sessions.has(sessionId))return {ok:false,status:'ANALYSIS_SESSION_UNKNOWN',sessionId,formalReview:false};
    const projection=this.project(sessionId),callerClaimsOriginalBytes=payload.originalBytesAvailable===true;
    // Caller input is not source-byte custody. The read/compare provider only offers
    // derived SourceRevision evidence; no original-byte verifier is bound here.
    return {ok:true,status:'PROVENANCE_PROJECTION',sessionId,provenance:clone(projection.provenance),receipt:clone(projection.receipt),formalReview:false,sourceAuthority:'DERIVED_ONLY',originalHashAssertion:callerClaimsOriginalBytes?'UNVERIFIED_CALLER_ASSERTION':'FORBIDDEN_DERIVED_ONLY',persisted:false};
  }
  createAnalysisSession({workingAnalysisId,scope=['working-analysis'],title='',query='',notes=''}:{workingAnalysisId?:string;scope?:string[];title?:string;query?:string;notes?:string}={}){const id=String(workingAnalysisId||globalThis.crypto.randomUUID());if(this.sessions.has(id))throw Error('ANALYSIS_SESSION_ALREADY_EXISTS');this.sessions.add(id);this.sessionContexts.set(id,{workingAnalysisId:id,scope:normalizeScope(scope),left:null,right:null});this.analysisMetadata.set(id,{title:String(title),query:String(query),notes:String(notes)});this.ensureWorkingBinding(id)?.changed();return {ok:true,sessionId:id,persisted:false,formalReview:false};}
  updateAnalysisWorking(sessionId:string,patch:Partial<RqWorkingMetadata>={}){if(!this.sessions.has(sessionId))throw Error('ANALYSIS_SESSION_UNKNOWN');const existing=this.analysisMetadata.get(sessionId)||{title:'',query:'',notes:''};for(const key of Object.keys(patch))if(!['title','query','notes'].includes(key))throw Error('RQ_WORKING_FIELD_NOT_AUTHORIZED');this.analysisMetadata.set(sessionId,{...existing,...Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,String(v)]))});this.ensureWorkingBinding(sessionId)?.changed();return this.analysisWorkingProjection(sessionId);}
  analysisWorkingProjection(sessionId){if(!this.sessions.has(sessionId))throw Error('ANALYSIS_SESSION_UNKNOWN');return {workingAnalysisId:sessionId,context:clone(this.sessionContexts.get(sessionId)),metadata:clone(this.analysisMetadata.get(sessionId)||{title:'',query:'',notes:''}),conflicts:[...this.workingConflicts.entries()].filter(([key])=>key.startsWith(sessionId+':')).map(([,value])=>clone(value)),formalReview:false,sourceAuthorityAdmitted:false};}
  ensureWorkingBinding(sessionId){if(!this.persistence||!this.sessions.has(sessionId))return null;if(!this.workingBindings.has(sessionId))this.workingBindings.set(sessionId,bindDomainWorkingPersistence({adapter:this,client:this.persistence,stateId:sessionId,disposePrevious:false,snapshot:()=>this.analysisWorkingProjection(sessionId),binding:()=>({workingAnalysisId:sessionId,left:this.sessionContexts.get(sessionId)?.left||null,right:this.sessionContexts.get(sessionId)?.right||null}),mutations:[],onReceipt:receipt=>(this as any).onWorkingPersistenceReceipt?.(sessionId,receipt),restore:(payload)=>this.restoreAnalysisWorking(sessionId,payload)}));return this.workingBindings.get(sessionId);}
  restoreAnalysisWorking(sessionId,state){
    // Validate the complete untrusted storage envelope before touching live working state.
    if(!state||typeof state!=='object'||state.workingAnalysisId!==sessionId||state.formalReview!==false||state.sourceAuthorityAdmitted!==false||state.context?.workingAnalysisId!==sessionId)throw Error('RQ_WORKING_CONTEXT_MISMATCH');
    const context=state.context,metadata=state.metadata,conflicts=state.conflicts;
    if(!Array.isArray(context.scope)||!context.scope.length||context.scope.some(value=>!nonEmpty(value))||
       !((context.left===null&&context.right===null)||(exactSourceRevision(context.left)&&exactSourceRevision(context.right))))throw Error('RQ_WORKING_PINNED_CONTEXT_INVALID');
    if(!metadata||!['title','query','notes'].every(key=>typeof metadata[key]==='string')||!Array.isArray(conflicts))throw Error('RQ_WORKING_METADATA_INVALID');
    const ids=new Set();
    for(const row of conflicts){
      if(!row||!['id','author','revision','classification'].every(key=>nonEmpty(row[key]))||row.workingAnalysisId!==sessionId||row.formalReview!==false||ids.has(row.id))throw Error('RQ_WORKING_CONFLICT_IDENTITY_MISMATCH');
      ids.add(row.id);
    }
    const previous=this.workingConflicts;
    const next=new Map([...previous].filter(([key])=>!key.startsWith(sessionId+':')));
    for(const row of conflicts)next.set(sessionId+':'+row.id,clone(row));
    this.sessions.add(sessionId);this.sessionContexts.set(sessionId,clone(context));this.analysisMetadata.set(sessionId,clone(metadata));this.workingConflicts=next;
    this.ensureWorkingBinding(sessionId);return this.analysisWorkingProjection(sessionId);
  }
  async restoreAnalysisSession(sessionId,options:{canApply?:()=>boolean}={}){
    if(!this.persistence)return {ok:false,status:'RQ_ANALYSIS_SESSION_PERSISTENCE_UNAVAILABLE'};
    // Explicit Restore means the last explicit Save. Autosave/recovery drafts remain
    // independently recoverable through DomainWorkingStateClient's recovery command.
    const receipt=await this.persistence.read(sessionId);
    if(!receipt.payload)return receipt;
    const state=receipt.payload;
    // A remote read must not overwrite a local edit made while the read was in flight.
    if(options.canApply&&options.canApply()!==true)return {ok:false,status:'RQ_RESTORE_LOCAL_EDIT_RACE',payload:null,workingStatePreserved:true};
    this.restoreAnalysisWorking(sessionId,state);
    let status='RESTORED_WORKING_ANALYSIS';
    if(state.context.left&&state.context.right){
      const availability=this.compareAvailability(state.context);
      if(!availability.enabled)status='PINNED_SOURCE_UNRESOLVED';
      else{
        try{
          const context=availability.context;
          const pair=this.compareOwner.createPair({
            left:{providerId:this.providerId,ref:context.left},
            right:{providerId:this.providerId,ref:context.right}
          });
          const result=this.compareOwner.sessions.has(sessionId)?this.compareOwner.replaceSessionPair(sessionId,pair):this.compareOwner.openSession(sessionId,pair);
          if(result.state==='ERROR')status='PINNED_SOURCE_UNRESOLVED';
        }catch{status='PINNED_SOURCE_UNRESOLVED';}
      }
    }
    return {...receipt,status,workingStatePreserved:true,restoredFrom:'EXPLICIT_WORKING_STATE'};
  }
  saveAnalysisSession(sessionId){if(!this.sessions.has(sessionId))return {ok:false,status:'ANALYSIS_SESSION_UNKNOWN',persisted:false};if(!this.persistence)return {ok:false,status:'RQ_ANALYSIS_SESSION_PERSISTENCE_UNAVAILABLE',persisted:false,canonicalMutation:false,sessionId};return this.ensureWorkingBinding(sessionId).save();}

}

const rqCollectionAdapter=(domain:RQDomainAdapter):CollectionTableMatrixDomainAdapter<RqRecord>=>({
  adapterId:'rq.source-revisions',
  rows:()=>clone(domain.records),
  rowId:row=>`${row.sourceId}@${row.revision}`,
  rowLabel:row=>String(row.title||row.label||row.sourceId),
  searchableText:row=>JSON.stringify(row),
  columns:Object.freeze([
    {id:'source',label:'Source',cell:row=>({text:String(row.title||row.label||row.sourceId),secondary:`${row.sourceId}@${row.revision}`,direction:'auto'})},
    {id:'digest',label:'Digest',cell:row=>({text:String(row.digest),direction:'ltr',tone:'muted'})},
    {id:'status',label:'Status',cell:row=>String(row.status||'CURRENT')}
  ]),
  actions:row=>Object.freeze([{id:'rq.compare.pin',label:'Pin for comparison',ariaLabel:`Pin ${row.sourceId} revision ${row.revision}`}])
});

/** Reusable D03C host binding; final RQ route composition remains downstream-owned. */
export function bindRqReusableHosts({domain,roots={},transientHost}:{domain?:RQDomainAdapter;roots?:{collection?:HTMLElement};transientHost?:TransientHostOwner}={}){
  if(domain?.owner!==RQ_DOMAIN_OWNER)throw Error('RQ_DOMAIN_REQUIRED_FOR_SHARED_HOSTS');
  if(!roots.collection)throw Error('RQ_COLLECTION_HOST_ROOT_REQUIRED');
  if(!transientHost)throw Error('RQ_SHARED_TRANSIENT_HOST_REQUIRED');
  const collection=new CollectionTableMatrixHost({root:roots.collection,adapter:rqCollectionAdapter(domain),title:'RQ Source Revisions',transientHost});
  const analytical=new AnalyticalCompareHost(domain.compareOwner);
  return Object.freeze({
    owner:'RqReusableHostBinding',domainOwner:domain.owner,
    collection,analytical,
    ownerIdentity:Object.freeze({analytical:analytical.owner===domain.compareOwner}),
    reachable:true,finalRouteMounted:false,reviewMounted:false,downstreamOwner:'D09/D13'
  });
}
