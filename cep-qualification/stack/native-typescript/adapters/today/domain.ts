const clone=value=>value===undefined?undefined:structuredClone(value);
const frozen=value=>Object.freeze(value);

export const TODAY_PROJECTION_OWNER='TodayProjectionDomainAdapter';
export const TODAY_PROJECTION_STATES=Object.freeze(['FETCHING','AVAILABLE_DATA','AVAILABLE_EMPTY','PARTIAL','STALE','UNAVAILABLE','ERROR']);
export const TODAY_CONTINUATION_STATES=Object.freeze(['RESOLVABLE','TARGET_REMOVED','TARGET_FORBIDDEN']);
export const TODAY_PROJECTION_KINDS=Object.freeze(['CONTINUE_SESSION','RECOMMENDATION','ATTENTION','RECENT_CONTEXT','PROGRESS']);
const KIND_ALIASES=Object.freeze({CONTINUATION:'CONTINUE_SESSION',CURRENT_SESSION:'CONTINUE_SESSION',NEXT_ACTION:'RECOMMENDATION',RECOMMENDED_ACTION:'RECOMMENDATION',ATTENTION_ITEM:'ATTENTION',RECENT:'RECENT_CONTEXT',PROGRESS_PROJECTION:'PROGRESS'});
const observedAtValue=value=>{if(!value)return null;const date=Date.parse(String(value));return Number.isFinite(date)?new Date(date).toISOString():null;};
const fingerprint=value=>{const str=JSON.stringify(value),bytes=new TextEncoder().encode(str);let h=0x811c9dc5;for(const byte of bytes){h^=byte;h=Math.imul(h,0x01000193)>>>0;}return h.toString(16).padStart(8,'0');};
const normalizeState=value=>{const raw=String(value||'').toUpperCase();return TODAY_PROJECTION_STATES.includes(raw)?raw:null;};
const normalizeKind=value=>{const raw=String(value||'').toUpperCase();const mapped=KIND_ALIASES[raw]||raw;return TODAY_PROJECTION_KINDS.includes(mapped)?mapped:null;};
const normalizeContinuationState=value=>{const raw=String(value||'').toUpperCase();return TODAY_CONTINUATION_STATES.includes(raw)?raw:null;};
const descriptorFor=value=>{try{return typeof value?.descriptor==='function'?(value.descriptor()||{}):{}}catch{return {}}};
const authorityFor=value=>String(descriptorFor(value)?.authority||'').toUpperCase();
const isFixtureAuthority=value=>/LOCAL_(DEV_)?ACCEPTANCE|FIXTURE|DEMO/.test(authorityFor(value));
const normalizeProvider=(provider,{allowFixtureProviders=false}={})=>provider&&typeof provider.read==='function'&&(allowFixtureProviders||!isFixtureAuthority(provider))?provider:null;
const normalizeResolver=(resolver,{allowFixtureResolvers=false}={})=>resolver&&typeof resolver.resolve==='function'&&(allowFixtureResolvers||!isFixtureAuthority(resolver))?resolver:null;

const aggregateState=sources=>{
  const states=sources.map(source=>source.state);
  if(!states.length||states.every(state=>state==='UNAVAILABLE'))return 'UNAVAILABLE';
  if(states.every(state=>state==='ERROR'))return 'ERROR';
  if(states.every(state=>state==='FETCHING'))return 'FETCHING';
  if(states.every(state=>state==='STALE'))return 'STALE';
  if(states.every(state=>state==='AVAILABLE_EMPTY'))return 'AVAILABLE_EMPTY';
  if(states.every(state=>state==='AVAILABLE_DATA'||state==='AVAILABLE_EMPTY'))return states.includes('AVAILABLE_DATA')?'AVAILABLE_DATA':'AVAILABLE_EMPTY';
  return 'PARTIAL';
};

/**
 * Surface-owned, read-side orchestration adapter. It projects provider observations and emits
 * handoff instructions only. It never becomes a canonical progress/Mastery/recommendation store.
 */
type TodayProvider = {id?:string;read:(request:{actorId:string})=>{state?:string;observedAt?:string;reason?:string;errorRef?:string;items?:unknown[];then?:unknown}|null;refresh?:(request:{actorId:string})=>Promise<unknown>|unknown;descriptor?:()=>Record<string,unknown>};
type TodayResolver={resolve:(request:{actorId:string;itemId:string;providerId:string;destination:string;objectId:string;bookmark:unknown;projectionVersion:string|null})=>{state?:string;destination?:string;objectId?:string;providerId?:string;observedAt?:string;resolutionRef?:string;then?:unknown}|null;descriptor?:()=>Record<string,unknown>};
type TodayViewItem={id:string;providerId:string;kind:string;continuation?:{destination:string;objectId:string;bookmark:unknown};recommendation?:{sourceRef:string;version:string;observedAt:string;providerId:string};[key:string]:unknown};
type TodayView={items:TodayViewItem[];projectionVersion:string;[key:string]:unknown};
export class TodayProjectionDomainAdapter{
  declare owner:string;
  declare actorId:string;
  declare providers:TodayProvider[];
  declare rejectedProviderIds:string[];
  declare continuationResolver:TodayResolver|null;
  declare rejectedContinuationResolver:boolean;
  declare filter:string;
  declare lastProjection:TodayView|null;
  declare lastSuccessfulObservation:{projectionVersion:string;items:TodayViewItem[];sources:unknown[]}|null;
  declare lastSuccessfulByProvider:Map<string,{source:{providerId:string;state:string;items:unknown[]};items:TodayViewItem[]}>;
  declare selectedRecommendation:{itemId:string;version:string;sourceRef:string;providerId:string;observedAt:string}|null;
  declare selectedItemRef:{providerId:string;itemId:string}|null;
  declare selectionTouched:boolean;
  declare errorSequence:number;
  declare refreshEpoch:number;
  constructor({providers=[],actorId='local-user',continuationResolver=null,allowFixtureProviders=false,allowFixtureResolvers=false}={}){
    this.owner=TODAY_PROJECTION_OWNER;
    this.actorId=String(actorId||'local-user');
    const candidates=Array.isArray(providers)?providers:[];
    this.providers=candidates.map(provider=>normalizeProvider(provider,{allowFixtureProviders})).filter(Boolean);
    this.rejectedProviderIds=candidates.filter(provider=>!normalizeProvider(provider,{allowFixtureProviders})).map(provider=>String(provider?.id||descriptorFor(provider)?.providerId||'provider'));
    const seenProviders=new Set();
    for(const provider of this.providers){const id=String(provider?.id||descriptorFor(provider)?.providerId||'provider');if(seenProviders.has(id))throw Error('TODAY_DUPLICATE_PROVIDER_ID:'+id);seenProviders.add(id);}
    this.continuationResolver=normalizeResolver(continuationResolver,{allowFixtureResolvers});
    this.rejectedContinuationResolver=!!continuationResolver&&!this.continuationResolver;
    this.filter='ALL';
    this.lastProjection=null;
    this.lastSuccessfulObservation=null;
    this.lastSuccessfulByProvider=new Map();
    this.selectedRecommendation=null;this.selectedItemRef=null;this.selectionTouched=false;
    this.errorSequence=0;
    this.refreshEpoch=0;
  }
  descriptor(){return frozen({
    owner:this.owner,actorId:this.actorId,providerCount:this.providers.length,rejectedProviderIds:clone(this.rejectedProviderIds),canonicalWrites:false,masteryWrites:false,
    recommendationJudgment:false,accessDecisionOwner:false,states:TODAY_PROJECTION_STATES,continuationStates:TODAY_CONTINUATION_STATES,kinds:TODAY_PROJECTION_KINDS,
    providerBoundary:'READ_SIDE_OBSERVATION_ONLY',continuationResolverBound:!!this.continuationResolver,rejectedContinuationResolver:this.rejectedContinuationResolver
  });}
  setFilter(value='ALL'){
    const next=String(value||'ALL').toUpperCase();
    if(next!=='ALL'&&!TODAY_PROJECTION_KINDS.includes(next))throw Error('TODAY_FILTER_KIND_UNRECOGNIZED:'+next);
    this.filter=next;return this.filter;
  }
  _unavailable(providerId='today.current-provider',reason='TODAY_PROVIDER_UNBOUND'){return {providerId,state:'UNAVAILABLE',reason,observedAt:null,errorRef:null,items:[]};}
  _errorSource(providerId='provider',reason='TODAY_PROVIDER_READ_FAILED',observedAt=null,errorRef=null){
    this.errorSequence+=1;
    return {providerId:String(providerId||'provider'),state:'ERROR',reason:String(reason||'TODAY_PROVIDER_READ_FAILED'),observedAt:observedAtValue(observedAt),errorRef:String(errorRef||`today-error:${this.errorSequence}:${providerId||'provider'}`),items:[]};
  }
  _read(provider){
    const providerId=String(provider?.id||descriptorFor(provider)?.providerId||'provider');
    try{
      const raw=provider.read({actorId:this.actorId});
      if(raw&&typeof raw.then==='function')return this._errorSource(providerId,'TODAY_ASYNC_PROVIDER_REQUIRES_REFRESH_ASYNC');
      return this._normalizeObservation(providerId,raw);
    }catch{return this._errorSource(providerId);}
  }
  _normalizeObservation(providerId,raw){
    const state=normalizeState(raw?.state);
    if(!raw||!state)return this._errorSource(providerId,'TODAY_PROVIDER_STATE_INVALID',raw?.observedAt,raw?.errorRef);
    if(state==='ERROR')return this._errorSource(providerId,raw.reason||'TODAY_PROVIDER_REPORTED_ERROR',raw.observedAt,raw.errorRef);
    if(['AVAILABLE_DATA','AVAILABLE_EMPTY','PARTIAL'].includes(state)&&!observedAtValue(raw.observedAt))return this._errorSource(providerId,'TODAY_AVAILABLE_OBSERVED_AT_REQUIRED');
    if(raw.observedAt&&!observedAtValue(raw.observedAt))return this._errorSource(providerId,'TODAY_INVALID_OBSERVED_AT',null,raw.errorRef);
    if(state==='STALE'&&!observedAtValue(raw.observedAt))return this._errorSource(providerId,'TODAY_STALE_OBSERVED_AT_REQUIRED');
    if(['AVAILABLE_DATA','AVAILABLE_EMPTY','PARTIAL','STALE'].includes(state)&&!Array.isArray(raw.items))return this._errorSource(providerId,'TODAY_ITEMS_ARRAY_REQUIRED',raw.observedAt,raw.errorRef);
    const integrityIssues=raw.integrityIssues??[];
    if(!Array.isArray(integrityIssues)||integrityIssues.some(issue=>{
      if(!issue)return true;
      if(issue.code==='DOCUMENT_REVISION_INTEGRITY_FAILURE')return typeof issue.documentId!=='string'||!issue.documentId.trim()||typeof issue.currentRevisionId!=='string'||!issue.currentRevisionId.trim();
      if(issue.code==='WORKING_STATE_DIGEST_MISMATCH')return issue.domain!=='learn'||typeof issue.stateId!=='string'||!issue.stateId.trim()||issue.slotKind!=='COMMITTED'||!Number.isSafeInteger(issue.storageRevision)||issue.storageRevision<1;
      return true;
    }))return this._errorSource(providerId,'TODAY_INTEGRITY_ISSUES_INVALID',raw.observedAt,raw.errorRef);
    if(state==='AVAILABLE_DATA'&&!raw.items.length)return this._errorSource(providerId,'TODAY_AVAILABLE_DATA_REQUIRES_ITEMS',raw.observedAt,raw.errorRef);
    if(state==='AVAILABLE_EMPTY'&&raw.items.length)return this._errorSource(providerId,'TODAY_AVAILABLE_EMPTY_CONTRADICTION',raw.observedAt,raw.errorRef);
    if(['AVAILABLE_DATA','PARTIAL','STALE'].includes(state)){
      const seen=new Set(),source={providerId,state,observedAt:observedAtValue(raw.observedAt)};
      for(const item of raw.items){
        if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.id!=='string'||!item.id.trim()||!normalizeKind(item.kind))return this._errorSource(providerId,'TODAY_ITEM_INVALID',raw.observedAt,raw.errorRef);
        if(seen.has(item.id.trim()))return this._errorSource(providerId,'TODAY_PROVIDER_DUPLICATE_ITEM_ID',raw.observedAt,raw.errorRef);
        seen.add(item.id.trim());
        if(normalizeKind(item.kind)==='CONTINUE_SESSION'&&(!item.continuation||typeof item.continuation.destination!=='string'||!item.continuation.destination.trim()||typeof item.continuation.objectId!=='string'||!item.continuation.objectId.trim()))return this._errorSource(providerId,'TODAY_CONTINUATION_INVALID',raw.observedAt,raw.errorRef);
        if(normalizeKind(item.kind)==='RECOMMENDATION'&&(!item.recommendation||typeof item.recommendation.sourceRef!=='string'||!item.recommendation.sourceRef.trim()||!String(item.recommendation.version||item.recommendation.revision||'').trim()))return this._errorSource(providerId,'TODAY_RECOMMENDATION_INVALID',raw.observedAt,raw.errorRef);
        if(!this._normalizeItem(source,item))return this._errorSource(providerId,'TODAY_ITEM_INVALID',raw.observedAt,raw.errorRef);
      }
    }
    return {providerId,state,reason:String(raw.reason||''),observedAt:observedAtValue(raw.observedAt),errorRef:raw.errorRef?String(raw.errorRef):null,integrityIssues:clone(integrityIssues),items:['AVAILABLE_DATA','PARTIAL','STALE'].includes(state)?clone(raw.items):[]};
  }
  _normalizeItem(source,item){
    const id=String(item?.id||'').trim(),kind=normalizeKind(item?.kind);
    if(!id||!kind)return null;
    const continuation=item.continuation?{
      destination:String(item.continuation.destination||''),objectId:String(item.continuation.objectId||''),bookmark:clone(item.continuation.bookmark??null),
      exists:item.continuation.exists===true,readable:item.continuation.readable===true,targetState:String(item.continuation.targetState||'').toUpperCase()
    }:null;
    const recommendation=item.recommendation?{
      sourceRef:String(item.recommendation.sourceRef||''),reasonCode:String(item.recommendation.reasonCode||''),rationale:String(item.recommendation.rationale||''),
      version:String(item.recommendation.version||item.recommendation.revision||''),observedAt:observedAtValue(item.recommendation.observedAt||source.observedAt),
      providerId:source.providerId
    }:null;
    return {...clone(item),id,kind,continuation,recommendation,providerId:source.providerId,providerState:source.state,sourceObservedAt:source.observedAt,
      // Stale provider data is visible context, not executable routing or fresh advice.
      retainedStale:source.state==='STALE'||item.retainedStale===true};
  }
  _filterItems(items){return this.filter==='ALL'?items:items.filter(item=>item.kind===this.filter);}
  project(sourcesOverride=null){
    const sources=sourcesOverride||(this.providers.length?this.providers.map(provider=>this._read(provider)):[this._unavailable(this.rejectedProviderIds[0]||'today.current-provider',this.rejectedProviderIds.length?'TODAY_FIXTURE_PROVIDER_NOT_ADMITTED':'TODAY_PROVIDER_UNBOUND')]);
    const freshItems=[],retainedItems=[],retainedSources=[];
    for(const source of sources){
      const normalized=[];
      for(const raw of source.items){const item=this._normalizeItem(source,raw);if(item){normalized.push(item);freshItems.push(item);}}
      if(['AVAILABLE_DATA','AVAILABLE_EMPTY','PARTIAL','STALE'].includes(source.state))this.lastSuccessfulByProvider.set(source.providerId,{source:clone(source),items:clone(normalized)});
      if(source.state==='ERROR'&&this.lastSuccessfulByProvider.has(source.providerId)){
        const prior=this.lastSuccessfulByProvider.get(source.providerId);
        retainedSources.push(clone(prior.source));
        for(const item of prior.items)retainedItems.push({...clone(item),retainedStale:true,retainedBecause:'PROVIDER_ERROR'});
      }
    }
    const state=aggregateState(sources);
    const projectionVersion=`providers:${fingerprint(sources.map(s=>({providerId:s.providerId,state:s.state,observedAt:s.observedAt,errorRef:s.errorRef,items:s.items})))}`;
    const effectiveItems=[...freshItems,...retainedItems],items=this._filterItems(effectiveItems),sourceTotalCount=effectiveItems.length;
    const filteredEmpty=this.filter!=='ALL'&&sourceTotalCount>0&&items.length===0;
    const retaining=retainedItems.length>0;
    const projection={
      owner:this.owner,projectionId:`today:${this.actorId}`,actorId:this.actorId,projectionVersion,
      state,filter:this.filter,viewState:filteredEmpty?'FILTERED_EMPTY':state,sourceTotalCount,visibleCount:items.length,filteredEmpty,
      items,sources,retainedFromLastSuccess:retaining,retainedProjectionVersion:retaining?this.lastSuccessfulObservation?.projectionVersion||null:null,
      retainedSources,retainedSourceProviderIds:retainedSources.map(source=>source.providerId),errorRefs:sources.filter(source=>source.state==='ERROR'&&source.errorRef).map(source=>source.errorRef),
      canonicalWrites:false,progress:'PROJECTED_NOT_OWNED',mastery:'NOT_INFERRED__W04_OWNED',recommendationAuthority:'SOURCE_VERSION_BOUND_PROJECTION_ONLY',
      accessAuthority:'NOT_OWNED_BY_TODAY'
    };
    if(['AVAILABLE_DATA','AVAILABLE_EMPTY','PARTIAL','STALE'].includes(state)&&freshItems.length)this.lastSuccessfulObservation={items:clone(freshItems),sources:clone(sources),projectionVersion};
    this.lastProjection=clone(projection);
    if(this.selectedRecommendation&&!items.some(item=>item.id===this.selectedRecommendation.itemId&&item.recommendation?.version===this.selectedRecommendation.version&&item.recommendation?.sourceRef===this.selectedRecommendation.sourceRef&&item.providerId===this.selectedRecommendation.providerId))this.selectedRecommendation=null;
    if(this.selectedItemRef&&!items.some(item=>item.providerId===this.selectedItemRef.providerId&&item.id===this.selectedItemRef.itemId))this.selectedItemRef=null;
    return frozen(projection);
  }
  refresh(){this.refreshEpoch++;return this.project();}
  async refreshAsync(){
    const epoch=++this.refreshEpoch;
    const observations=await Promise.all(this.providers.map(async provider=>{
      const providerId=String(provider?.id||descriptorFor(provider)?.providerId||'provider');
      try{
        const raw=typeof provider.refresh==='function'?await provider.refresh({actorId:this.actorId}):await provider.read({actorId:this.actorId});
        return this._normalizeObservation(providerId,raw);
      }catch{return this._errorSource(providerId);}
    }));
    if(epoch!==this.refreshEpoch)return {ok:false,status:'TODAY_STALE_ASYNC_READ_DISCARDED',mutated:false,projection:this.lastProjection};
    const projection=this.project(observations.length?observations:[this._unavailable()]);
    const usable=projection.state==='AVAILABLE_DATA'||projection.state==='AVAILABLE_EMPTY';
    return {ok:usable,status:usable?'TODAY_READ_COMMITTED':`TODAY_READ_${projection.state}`,mutated:false,projection};
  }
  _findItem(ref,kind=null){
    let providerId=null,itemId=null;
    if(ref&&typeof ref==='object'&&!Array.isArray(ref)){providerId=ref.providerId;itemId=ref.itemId;}
    else if(typeof ref==='string'){
      try{const tuple=JSON.parse(ref);if(Array.isArray(tuple)&&tuple.length===2&&tuple.every(x=>typeof x==='string'))[providerId,itemId]=tuple;else itemId=ref;}
      catch{itemId=ref;}
    }
    const items=(this.lastProjection||this.project()).items.filter(item=>item.id===itemId&&(providerId===null||item.providerId===providerId)&&(!kind||item.kind===kind));
    return items.length===1?{item:items[0]}:{item:null,code:items.length?'TODAY_ITEM_ID_AMBIGUOUS':'TODAY_ITEM_NOT_FOUND'};
  }
  selectItem(itemId){const {item,code}=this._findItem(itemId);this.selectionTouched=true;if(!item)return {ok:false,status:code,mutated:false};this.selectedItemRef={providerId:item.providerId,itemId:item.id};return {ok:true,status:'TODAY_SELECTION_CHANGED',ref:clone(this.selectedItemRef),mutated:false};}
  selectedItem(){const ref=this.selectedItemRef;return ref?(this.lastProjection?.items||[]).find(item=>item.providerId===ref.providerId&&item.id===ref.itemId)||null:null;}
  selectRecommendation(itemId,version=''){
    const {item,code}=this._findItem(itemId,'RECOMMENDATION');
    if(!item)return {ok:false,status:code,mutated:false};
    const recommendation=item?.recommendation,exact=String(version||recommendation?.version||'');
    if(item.retainedStale===true)return {ok:false,status:'RECOMMENDATION_RATIONALE_RETAINED_STALE',mutated:false};
    if(!recommendation||!exact||recommendation.version!==exact||!recommendation.sourceRef||!recommendation.providerId||!recommendation.observedAt){this.selectedRecommendation=null;return {ok:false,status:'RECOMMENDATION_PROVENANCE_UNRESOLVED',mutated:false};}
    this.selectItem(itemId);this.selectedRecommendation={itemId:item.id,version:exact,sourceRef:recommendation.sourceRef,providerId:recommendation.providerId,observedAt:recommendation.observedAt};
    return {ok:true,status:'RECOMMENDATION_SELECTED',...clone(this.selectedRecommendation),mutated:false};
  }
  _resolveContinuation(item){
    const continuation=item?.continuation;
    if(!item||!continuation)return {enabled:false,reason:'Continuation is unavailable',code:'CONTINUATION_UNAVAILABLE'};
    if(item.retainedStale===true)return {enabled:false,reason:'Refresh the source before resuming retained or stale work',code:'CONTINUATION_SOURCE_STALE'};
    if(!continuation.destination||!continuation.objectId)return {enabled:false,reason:'Continuation target identity is incomplete',code:'CONTINUATION_INVALID'};
    if(!this.continuationResolver)return {enabled:false,reason:'No admitted current continuation resolver is bound',code:this.rejectedContinuationResolver?'CONTINUATION_FIXTURE_RESOLVER_NOT_ADMITTED':'CONTINUATION_RESOLVER_UNBOUND'};
    let raw;
    try{raw=this.continuationResolver.resolve({actorId:this.actorId,itemId:item.id,providerId:item.providerId,destination:continuation.destination,objectId:continuation.objectId,bookmark:clone(continuation.bookmark),projectionVersion:this.lastProjection?.projectionVersion||null});}
    catch{return {enabled:false,reason:'Continuation target resolution failed',code:'CONTINUATION_RESOLUTION_ERROR'};}
    if(raw&&typeof raw.then==='function')return {enabled:false,reason:'Asynchronous continuation resolution is not available in this boundary',code:'CONTINUATION_ASYNC_RESOLUTION_UNSUPPORTED'};
    const state=normalizeContinuationState(raw?.state);
    if(!state)return {enabled:false,reason:'Continuation target resolution is invalid',code:'CONTINUATION_TARGET_UNRESOLVED'};
    if(String(raw?.destination||'')!==continuation.destination||String(raw?.objectId||'')!==continuation.objectId)return {enabled:false,reason:'Continuation resolution does not bind the exact requested target',code:'CONTINUATION_TARGET_MISMATCH'};
    const resolution={state,destination:continuation.destination,objectId:continuation.objectId,providerId:String(raw?.providerId||descriptorFor(this.continuationResolver)?.providerId||''),observedAt:observedAtValue(raw?.observedAt),resolutionRef:String(raw?.resolutionRef||'')};
    if(!resolution.providerId||!resolution.observedAt||!resolution.resolutionRef)return {enabled:false,reason:'Continuation resolution proof is incomplete',code:'CONTINUATION_RESOLUTION_PROOF_INCOMPLETE',resolution};
    if(state==='TARGET_REMOVED')return {enabled:false,reason:'Continuation target was removed',code:'CONTINUATION_TARGET_REMOVED',resolution};
    if(state==='TARGET_FORBIDDEN')return {enabled:false,reason:'Continuation target is not readable in the current context',code:'CONTINUATION_TARGET_FORBIDDEN',resolution};
    return {enabled:true,reason:'',code:'AVAILABLE',resolution};
  }
  canResume(itemId){
    const {item,code}=this._findItem(itemId);
    return frozen(item?this._resolveContinuation(item):{enabled:false,code,reason:'Exact provider-qualified item identity required'});
  }
  resume(itemId){
    const projection=this.lastProjection||this.project(),availability=this.canResume(itemId),item=this._findItem(itemId).item;
    if(!availability.enabled)return {ok:false,status:availability.code,mutated:false,progressMutation:false,masteryMutation:false,accessDecisionMade:false};
    const continuation=clone(item.continuation);
    return {
      ok:true,status:'CONTINUATION_READY',mutated:false,continuation,resolution:clone(availability.resolution),
      returnBookmark:continuation.bookmark||{surface:'today',projectionVersion:projection.projectionVersion,itemId:item.id},
      progressMutation:false,masteryMutation:false,accessDecisionMade:false
    };
  }
  canExplain(itemId,version=''){
    const {item,code}=this._findItem(itemId,'RECOMMENDATION'),recommendation=item?.recommendation;
    if(!item)return {enabled:false,reason:'Exact provider-qualified item identity required',code};
    if(!recommendation)return {enabled:false,reason:'Recommendation rationale is unavailable',code:'RECOMMENDATION_RATIONALE_UNAVAILABLE'};
    const selected=this.selectedRecommendation;
    if(!selected||selected.itemId!==item.id||selected.providerId!==item.providerId)return {enabled:false,reason:'Select the exact recommendation before requesting rationale',code:'RECOMMENDATION_NOT_SELECTED'};
    if(item.retainedStale===true)return {enabled:false,reason:'Rationale retained from a failed provider read; refresh provider before relying on current advice',code:'RECOMMENDATION_RATIONALE_RETAINED_STALE'};
    const exact=String(version||selected.version||'');
    if(!exact||selected.version!==exact||recommendation.version!==exact)return {enabled:false,reason:'Exact recommendation version is not selected or no longer resolves',code:'RECOMMENDATION_VERSION_UNRESOLVED'};
    if(!recommendation.sourceRef||!recommendation.providerId||!recommendation.observedAt||(!recommendation.reasonCode&&!recommendation.rationale))return {enabled:false,reason:'Source-backed rationale is unavailable',code:'RECOMMENDATION_RATIONALE_UNAVAILABLE'};
    if(selected.sourceRef!==recommendation.sourceRef||selected.providerId!==recommendation.providerId||selected.observedAt!==recommendation.observedAt)return {enabled:false,reason:'Recommendation provenance no longer matches the selected version',code:'RECOMMENDATION_PROVENANCE_MISMATCH'};
    return {enabled:true,reason:'',code:'AVAILABLE'};
  }
  why(itemId,version=''){
    const availability=this.canExplain(itemId,version),item=this._findItem(itemId,'RECOMMENDATION').item;
    if(!availability.enabled)return {ok:false,status:availability.code,mutated:false,unlockLogicFabricated:false,accessDecisionMade:false};
    return {ok:true,status:'RATIONALE_PROJECTION',mutated:false,recommendation:clone(item.recommendation),sourceBinding:{providerId:item.providerId,sourceRef:item.recommendation.sourceRef,version:item.recommendation.version,observedAt:item.recommendation.observedAt},unlockLogicFabricated:false,accessDecisionMade:false};
  }
}
