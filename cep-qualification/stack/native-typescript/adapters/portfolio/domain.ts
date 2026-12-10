import {ActionAvailabilityCore} from '../../foundation/models.js';
import {createAnalyticalProviderBoundary,canonicalAnalyticalIdentityKey} from '../../foundation/contracts/analysis-provider.js';

export const PORTFOLIO_DOMAIN_OWNER='W04PortfolioDomain';
export const PORTFOLIO_AUTHORITY_REF='ORACLE-011/A03';
export const PORTFOLIO_CANONICAL_GROUP_KINDS=Object.freeze(['PROJECT','LEARNING_OBJECTIVE']);
export const PORTFOLIO_USER_GROUP_KINDS=Object.freeze(['PERSONAL_COLLECTION']);
export const CANONICAL_GROUP_SOURCE_UNAVAILABLE='CANONICAL_GROUP_SOURCE_UNAVAILABLE';
export const APPROVED_GROUPING_REGISTRY='APPROVED_GROUPING_REGISTRY';
const clone=value=>structuredClone(value),freeze=value=>Object.freeze(clone(value));
const demoInitial=()=>[
 {id:'member-1',revisionId:'pm-001',refType:'Evidence',sourceRef:'ev-beta@evr-002',state:'RESOLVABLE',groupingRef:null,groupingKind:null,groupingCanonical:false,groupingState:'UNGROUPED',title:'Configuration transcript',truthClass:'SYNTHETIC_DEMO_SEED'},
 {id:'member-2',revisionId:'pm-002',refType:'Mastery',sourceRef:'mastery-crypto@mr-001',state:'SOURCE_SUPERSEDED',groupingRef:null,groupingKind:null,groupingCanonical:false,groupingState:'UNGROUPED',title:'Crypto mastery snapshot',truthClass:'SYNTHETIC_DEMO_SEED'}
];
const validRefType=value=>['Evidence','Mastery','Project'].includes(value);
const exactSourceRef=value=>typeof value==='string'&&value.length<=512&&/^[^\s@]+@[^\s@]+$/.test(value);
const textField=(v,max=4096)=>typeof v==='string'&&v.length<=max&&![...v].some(c=>c==='\u0000');
const safeId=v=>typeof v==='string'&&v.length<=200&&/^[^\s<>]+$/.test(v);
const canonicalMember=row=>({id:String(row.id),revisionId:String(row.revisionId),refType:String(row.refType),sourceRef:String(row.sourceRef),state:String(row.state||'UNVERIFIED_PROVIDER_UNBOUND'),groupingRef:row.groupingRef??null,groupingKind:row.groupingKind??null,groupingCanonical:row.groupingCanonical===true,groupingState:String(row.groupingState||'UNGROUPED'),title:String(row.title||row.sourceRef),annotation:row.annotation??null,description:row.description??null,truthClass:'CURATION_REFERENCE'});
const sourceSnapshot=(provider,ref)=>{if(!provider||typeof provider.inspect!=='function')return {state:'UNVERIFIED_PROVIDER_UNBOUND',ref};try{const observed=provider.inspect(ref);if(!observed||typeof observed!=='object'||typeof observed.digest!=='string'||!observed.digest||!Number.isInteger(observed.rowCount)||observed.rowCount<0)return freeze({state:'UNAVAILABLE',ref,reason:'SOURCE_INTEGRITY_ENVELOPE_UNAVAILABLE'});return freeze({...observed,ref,state:['SOURCE_SUPERSEDED','SOURCE_WITHDRAWN'].includes(observed.state)?observed.state:'RESOLVED'});}catch(error){return freeze({state:'UNAVAILABLE',ref,reason:String(error?.message||error)});}};
const sameSourceSnapshot=(a,b)=>a.state==='RESOLVED'&&b.state==='RESOLVED'?a.digest===b.digest&&a.rowCount===b.rowCount:null;

const providerDescriptor=provider=>{if(!provider||typeof provider.resolve!=='function'||typeof provider.descriptor!=='function')return null;let d=null;try{d=provider.descriptor()}catch{return null}const providerId=String(d?.providerId||'').trim(),registryId=String(d?.registryId||'').trim(),revision=String(d?.revision||'').trim(),authority=String(d?.authority||'').trim();if(!providerId||!registryId||!revision||authority!==APPROVED_GROUPING_REGISTRY)return null;return freeze({providerId,registryId,revision,authority});};

type PortfolioMember = {
 id:string;revisionId:string;refType:string;sourceRef:string;state:string;
 groupingRef:string|null;groupingKind:string|null;groupingCanonical:boolean;
 groupingState:string;title:string;annotation?:string|null;description?:string|null;truthClass?:string;
};
type PortfolioCollection={id:string;title:string;kind:'PERSONAL_COLLECTION';canonical:false;userOwned:true};
type GroupProvider={resolve:(id:string)=>{id?:string;state?:string;canonical?:boolean}|null;descriptor:()=>{providerId?:string;registryId?:string;revision?:string;authority?:string}};
type SourceInspector={inspect:(sourceRef:string)=>{digest:string;rowCount:number;[key:string]:unknown}};

/** Integration seam only. Canonical Project/Learning Objective definitions remain owned by their providers. */
export class PortfolioGroupingAuthorityRegistry{
 declare projectProvider:GroupProvider|null;
 declare learningObjectiveProvider:GroupProvider|null;
 declare projectDescriptor:ReturnType<typeof providerDescriptor>;
 declare learningObjectiveDescriptor:ReturnType<typeof providerDescriptor>;
 declare personalCollections:Map<string,PortfolioCollection>;
 constructor({projectProvider=null,learningObjectiveProvider=null,personalCollections=[]}={}){
  this.projectProvider=projectProvider;this.learningObjectiveProvider=learningObjectiveProvider;
  this.projectDescriptor=providerDescriptor(projectProvider);this.learningObjectiveDescriptor=providerDescriptor(learningObjectiveProvider);
  this.personalCollections=new Map();
  for(const item of personalCollections||[])this.registerPersonalCollection(item);
 }
 descriptor(){return freeze({authority:'PORTFOLIO_GROUPING_AUTHORITY_REGISTRY',providerId:'w04.portfolio.grouping-authority-registry',revision:'1.0.0',canonicalKinds:PORTFOLIO_CANONICAL_GROUP_KINDS,userKinds:PORTFOLIO_USER_GROUP_KINDS,projectProvider:this.projectDescriptor,learningObjectiveProvider:this.learningObjectiveDescriptor});}
 capability(kind){if(kind==='PERSONAL_COLLECTION')return freeze({kind,available:true,canonical:false});const provider=kind==='PROJECT'?this.projectProvider:kind==='LEARNING_OBJECTIVE'?this.learningObjectiveProvider:null,descriptor=kind==='PROJECT'?this.projectDescriptor:kind==='LEARNING_OBJECTIVE'?this.learningObjectiveDescriptor:null;return provider&&descriptor?freeze({kind,available:true,canonical:true,providerId:descriptor.providerId,registryId:descriptor.registryId,revision:descriptor.revision,authority:descriptor.authority}):freeze({kind,available:false,canonical:true,code:CANONICAL_GROUP_SOURCE_UNAVAILABLE});}
 canonicalCapability(){const project=this.capability('PROJECT'),learningObjective=this.capability('LEARNING_OBJECTIVE');return freeze({state:(project.available||learningObjective.available)?'AVAILABLE':CANONICAL_GROUP_SOURCE_UNAVAILABLE,project,learningObjective});}
 personalCollectionSnapshot(){return freeze([...this.personalCollections.values()]);}
 registerPersonalCollection(input){if(!input||!String(input.id||'').trim())throw Error('PERSONAL_COLLECTION_ID_REQUIRED');const cid=String(input.id).trim();if(this.personalCollections.has(cid))throw Error('PERSONAL_COLLECTION_ID_CONFLICT');const item=freeze({id:cid,title:String(input.title||input.id),kind:'PERSONAL_COLLECTION',canonical:false,userOwned:true});this.personalCollections.set(item.id,item);return item;}
 resolve(groupingRef,{kind='PROJECT'}={}){
  if(!groupingRef)return freeze({state:'MISSING',kind,canonical:kind!=='PERSONAL_COLLECTION'});
  if(kind==='PERSONAL_COLLECTION'){const item=this.personalCollections.get(String(groupingRef));return item?freeze({state:'RESOLVED',id:item.id,kind,canonical:false,userOwned:true,title:item.title}):freeze({state:'MISSING',id:String(groupingRef),kind,canonical:false});}
  if(!PORTFOLIO_CANONICAL_GROUP_KINDS.includes(kind))return freeze({state:'UNSUPPORTED_KIND',kind,canonical:false});
  const provider=kind==='PROJECT'?this.projectProvider:this.learningObjectiveProvider,descriptor=kind==='PROJECT'?this.projectDescriptor:this.learningObjectiveDescriptor;
  if(!provider||!descriptor)return freeze({state:CANONICAL_GROUP_SOURCE_UNAVAILABLE,kind,canonical:true});
  let resolved;try{resolved=provider.resolve(groupingRef);}catch(error){return freeze({state:'UNAVAILABLE',kind,canonical:true,reason:String(error?.message||error)});}
  if(!resolved)return freeze({state:'MISSING',id:String(groupingRef),kind,canonical:true});
  const accepted=['APPROVED','RESOLVED','READY'].includes(String(resolved.state||'').toUpperCase())&&resolved.canonical===true;
  const id=String(resolved.id??groupingRef);
  return accepted&&id===String(groupingRef)?freeze({state:'RESOLVED',id,kind,canonical:true,providerId:descriptor.providerId,registryId:descriptor.registryId,providerRevision:descriptor.revision}):freeze({state:'MISSING',id:String(groupingRef),kind,canonical:true});
 }
}

export const createW04PortfolioDemoRecords=()=>freeze(demoInitial());

export class W04PortfolioDomain{
 declare owner:string;
 declare records:PortfolioMember[];
 declare groupingAuthority:PortfolioGroupingAuthorityRegistry;
 declare groupingAuthorityDescriptor:ReturnType<PortfolioGroupingAuthorityRegistry['descriptor']>;
 declare sourceResolver:SourceInspector|null;
 declare receipts:Array<Record<string,unknown>>;
 declare seq:number;
 declare removed:Array<{record:PortfolioMember;index:number}>;
 declare filterText:string;
 declare persistence:{mode:string;durable:boolean;status:string;reason:string};
 declare availability:ActionAvailabilityCore;
 constructor(records=undefined,{groupingAuthority=null,groupingRegistry=null,projectProvider=null,learningObjectiveProvider=null,personalCollections=[],sourceResolver=null}={}){
  this.owner=PORTFOLIO_DOMAIN_OWNER;const initialRecords=records===undefined?[]:records;
  this.records=clone(initialRecords).map(record=>({...record,groupingRef:record.groupingRef??null,groupingKind:record.groupingKind??null,groupingCanonical:record.groupingCanonical===true,groupingState:record.groupingRef?'REGISTRY_BOUND':'UNGROUPED'}));
  this.groupingAuthority=groupingRegistry instanceof PortfolioGroupingAuthorityRegistry?groupingRegistry:groupingAuthority instanceof PortfolioGroupingAuthorityRegistry?groupingAuthority:new PortfolioGroupingAuthorityRegistry({projectProvider,learningObjectiveProvider,personalCollections});
  this.groupingAuthorityDescriptor=this.groupingAuthority.descriptor();
  this.sourceResolver=sourceResolver;this.receipts=[];this.seq=0;this.removed=[];this.filterText='';
  this.persistence={mode:'SESSION_LOCAL_CURATED_PROJECTION',durable:false,status:'UNAVAILABLE',reason:'Portfolio owns curation references only; durable binding must use shared persistence.'};
  this.availability=new ActionAvailabilityCore();for(const id of ['portfolio.curate','portfolio.filter','portfolio.export','portfolio.group'])this.availability.register(id,{selection:{min:0},activeModes:['review']});
 }
 groupingCapability(){return this.groupingAuthority.canonicalCapability();}
 createPersonalCollection(input){const cid=String(input?.id||'').trim();if(!cid)return freeze({ok:false,code:'PERSONAL_COLLECTION_ID_REQUIRED',mutated:false});if(this.groupingAuthority.personalCollections.has(cid))return freeze({ok:false,code:'PERSONAL_COLLECTION_ID_CONFLICT',mutated:false});const collection=this.groupingAuthority.registerPersonalCollection(input);const receipt=freeze({sequence:++this.seq,command:'portfolio.personalCollection.create',owner:this.owner,id:collection.id,kind:'PERSONAL_COLLECTION',canonical:false,canonicalSourceWrite:false});this.receipts.push(receipt);return freeze({ok:true,collection,receipt,mutated:true});}
 workingState(){return {schema:'cep.portfolio.working.v1',domain:'portfolio',externalAuthority:false,records:clone(this.records),removed:clone(this.removed),personalCollections:clone(this.groupingAuthority.personalCollectionSnapshot()),filterText:this.filterText};}
 restoreWorkingState(payload){
  if(payload?.schema!=='cep.portfolio.working.v1'||payload.domain!=='portfolio'||payload.externalAuthority!==false||!Array.isArray(payload.records)||!(payload.personalCollections===undefined||Array.isArray(payload.personalCollections)))throw Error('PORTFOLIO_WORKING_STATE_INVALID');
  const ids=new Set(),personal=Array.isArray(payload.personalCollections)?payload.personalCollections:[],personalIds=new Set(),stagedPersonal=new Map();
  for(const item of personal){if(!item?.id||item.kind!=='PERSONAL_COLLECTION'||item.canonical!==false||personalIds.has(item.id))throw Error('PORTFOLIO_WORKING_PERSONAL_COLLECTION_INVALID');personalIds.add(item.id);stagedPersonal.set(item.id,freeze({id:String(item.id),title:String(item.title||item.id),kind:'PERSONAL_COLLECTION',canonical:false,userOwned:true}));}
  if(!Array.isArray(payload.removed)&&payload.removed!==undefined)throw Error('PORTFOLIO_WORKING_TRASH_INVALID');
  const validateRow=(row:any)=>{if(!row||!safeId(row.id)||!safeId(row.revisionId)||ids.has(row.id)||!exactSourceRef(row.sourceRef)||!validRefType(row.refType)||!textField(row.title,512)||!(row.annotation===undefined||row.annotation===null||textField(row.annotation))||!(row.description===undefined||row.description===null||textField(row.description)))throw Error('PORTFOLIO_WORKING_REFERENCE_INVALID');ids.add(row.id);};
  for(const row of payload.records)validateRow(row);
  const removed=payload.removed||[];for(const item of removed){if(!Number.isSafeInteger(item?.index)||item.index<0||item.index>100000||!item.record)throw Error('PORTFOLIO_WORKING_TRASH_INVALID');validateRow(item.record);}

  const candidate=new PortfolioGroupingAuthorityRegistry({projectProvider:this.groupingAuthority.projectProvider,learningObjectiveProvider:this.groupingAuthority.learningObjectiveProvider,personalCollections:[...stagedPersonal.values()]});
  const next=payload.records.map(row=>{const observed=sourceSnapshot(this.sourceResolver,String(row.sourceRef));let groupingRef=null,groupingKind=null,groupingCanonical=false,groupingState='UNGROUPED';if(row.groupingRef&&row.groupingKind){const resolved=candidate.resolve(row.groupingRef,{kind:row.groupingKind});if(row.groupingKind==='PERSONAL_COLLECTION'&&resolved.state!=='RESOLVED')throw Error('PORTFOLIO_WORKING_PERSONAL_COLLECTION_INVALID');if(resolved.state==='RESOLVED'){groupingRef=String(row.groupingRef);groupingKind=resolved.kind;groupingCanonical=resolved.canonical===true;groupingState='REGISTRY_BOUND';}else if(PORTFOLIO_CANONICAL_GROUP_KINDS.includes(row.groupingKind)){groupingRef=String(row.groupingRef);groupingKind=row.groupingKind;groupingCanonical=false;groupingState='REFERENCE_UNVERIFIED';}}return {...canonicalMember(row),state:observed.state==='RESOLVED'?'RESOLVABLE':observed.state,groupingRef,groupingKind,groupingCanonical,groupingState};});
  const archived=removed.map(item=>({index:item.index,record:{...canonicalMember(item.record),state:'UNVERIFIED_PROVIDER_UNBOUND',groupingCanonical:false,groupingState:item.record.groupingRef?'REFERENCE_UNVERIFIED':'UNGROUPED'}}));
  if(!textField(payload.filterText||'',512))throw Error('PORTFOLIO_FILTER_INVALID');
  this.groupingAuthority.personalCollections=stagedPersonal;this.records=next;this.removed=archived;this.filterText=String(payload.filterText||'');return this.workingState();
 }
 snapshot(){return freeze({owner:this.owner,authorityRef:PORTFOLIO_AUTHORITY_REF,records:this.records,removedCount:this.removed.length,filterText:this.filterText,persistence:this.persistence,receipts:this.receipts,groupingCapability:this.groupingCapability()});}
 get(id){const r=this.records.find(x=>x.id===id);if(!r)throw Error('PORTFOLIO_MEMBER_UNKNOWN:'+id);return r;}
 curate({action='add',member=null,id=null,expectedRevisionId=null}={}){
  if(action==='remove'){const i=this.records.findIndex(x=>x.id===id);if(i<0)return freeze({ok:false,code:'MEMBER_UNKNOWN',mutated:false});const current=this.records[i];if(!expectedRevisionId)return freeze({ok:false,code:'REVISION_ENVELOPE_REQUIRED',mutated:false,currentRevisionId:current.revisionId});if(expectedRevisionId!==current.revisionId)return freeze({ok:false,code:'REVISION_CONFLICT',mutated:false,currentRevisionId:current.revisionId,expectedRevisionId});const sourceBefore=sourceSnapshot(this.sourceResolver,current.sourceRef);const [removed]=this.records.splice(i,1);this.removed.push({record:clone(removed),index:i});const sourceAfter=sourceSnapshot(this.sourceResolver,current.sourceRef),verifiedUnchanged=sameSourceSnapshot(sourceBefore,sourceAfter);const receipt=freeze({sequence:++this.seq,command:'portfolio.curate',action:'remove',owner:this.owner,id,sourceRef:removed.sourceRef,sourcePreserved:true,sourceVerification:verifiedUnchanged===true?'VERIFIED_DIGEST_AND_ROW_COUNT_UNCHANGED':verifiedUnchanged===false?'SOURCE_CHANGED_EXTERNALLY':'UNAVAILABLE',canonicalSourceWrite:false});this.receipts.push(receipt);return freeze({ok:true,removed,sourcePreserved:true,sourceBefore,sourceAfter,verifiedUnchanged,receipt,mutated:true});}
  if(action!=='add')return freeze({ok:false,code:'CURATION_ACTION_UNSUPPORTED',mutated:false});
  if(!member||!safeId(member.id)||!(member.revisionId===undefined||safeId(member.revisionId))||!exactSourceRef(member.sourceRef)||!validRefType(member.refType)||!(member.title===undefined||textField(member.title,512))||!(member.annotation===undefined||textField(member.annotation))||!(member.description===undefined||textField(member.description)))return freeze({ok:false,code:'EXACT_SOURCE_REF_REQUIRED',mutated:false});if(this.records.some(x=>x.id===member.id)||this.removed.some(x=>x.record.id===member.id))return freeze({ok:false,code:'MEMBERSHIP_ID_CONFLICT',mutated:false});
  const observed=sourceSnapshot(this.sourceResolver,String(member.sourceRef)),sourceState=observed.state==='RESOLVED'?'RESOLVABLE':observed.state;
  const rec={id:String(member.id),revisionId:String(member.revisionId||`pm-${this.seq+3}`),refType:String(member.refType),sourceRef:String(member.sourceRef),state:sourceState,groupingRef:null,groupingKind:null,groupingCanonical:false,groupingState:'UNGROUPED',title:String(member.title||member.sourceRef),annotation:member.annotation?String(member.annotation):null,description:member.description?String(member.description):null,truthClass:'CURATION_REFERENCE'};
  this.records.push(rec);const receipt=freeze({sequence:++this.seq,command:'portfolio.curate',action:'add',owner:this.owner,id:rec.id,sourceRef:rec.sourceRef,sourceResolution:observed.state,canonicalSourceWrite:false});this.receipts.push(receipt);return freeze({ok:true,record:rec,receipt,mutated:true});
 }
 /** Read-side source freshness; the local curation record and exact ref are never rewritten. */
 projectMembers(){return this.records.map(row=>{const observed=sourceSnapshot(this.sourceResolver,row.sourceRef);const state=observed.state==='RESOLVED'?'RESOLVABLE':observed.state;return {...row,state};});}
 matches(row,query){const q=String(query||'').trim().toLowerCase();if(!q)return true;return `${row.title} ${row.description||''} ${row.annotation||''} ${row.refType} ${row.sourceRef} ${row.state} ${row.groupingRef||''} ${row.groupingKind||''} ${row.groupingState}`.toLowerCase().includes(q);}
 filter(query=''){this.filterText=String(query);return freeze({ok:true,query:this.filterText,records:this.projectMembers().filter(row=>this.matches(row,this.filterText)),mutated:false,taxonomyCreated:false,sourceWrites:0});}
 view(){const query=String(this.filterText||''),records=this.projectMembers().filter(row=>this.matches(row,query)),byType=type=>records.filter(row=>row.refType===type).length,attention=records.filter(row=>row.state!=='RESOLVABLE').length;return freeze({query,ordering:'CURATION_SEQUENCE',records,counts:freeze({references:records.length,evidence:byType('Evidence'),mastery:byType('Mastery'),project:byType('Project'),resolvable:records.filter(row=>row.state==='RESOLVABLE').length,attention,exportMembers:this.records.length})});}
 export(){return freeze({ok:true,exportKind:'LOCAL_PREPARATION_ONLY',published:false,certificationsVerified:false,masteryAsserted:false,canonicalPublication:false,owner:this.owner,authorityRef:PORTFOLIO_AUTHORITY_REF,members:this.projectMembers().map(({id,revisionId,refType,sourceRef,state,groupingRef,groupingKind,groupingCanonical,groupingState,annotation,title,description})=>({id,revisionId,refType,sourceRef,state,groupingRef,groupingKind,groupingCanonical,groupingState,title,annotation:annotation??null,description:description??null,descriptionTruthClass:'USER_ENTERED_UNVERIFIED'})),limitations:['Projection only','Canonical Evidence/Mastery/project truth remains with source owner','Unavailable/superseded/withdrawn state is retained'],note:'Export carries exact refs, curation metadata and source disposition only; it does not duplicate canonical Evidence/Mastery truth.',mutated:false});}
 group(id,groupingRef,{expectedRevisionId=null,groupingKind='PROJECT'}={}){
  const r=this.get(id);if(!expectedRevisionId)return freeze({ok:false,code:'REVISION_ENVELOPE_REQUIRED',mutated:false,currentRevisionId:r.revisionId});if(expectedRevisionId!==r.revisionId)return freeze({ok:false,code:'REVISION_CONFLICT',mutated:false,currentRevisionId:r.revisionId,expectedRevisionId});
  if(groupingRef===null||groupingRef===''){if(r.groupingRef===null&&r.groupingKind===null&&r.groupingState==='UNGROUPED')return freeze({ok:true,record:r,mutated:false,code:'GROUPING_UNCHANGED'});r.groupingRef=null;r.groupingKind=null;r.groupingCanonical=false;r.groupingState='UNGROUPED';r.revisionId=`${r.revisionId}-u${this.seq+1}`;const receipt=freeze({sequence:++this.seq,command:'portfolio.group',owner:this.owner,id,groupingRef:null,groupingKind:null,groupingState:'UNGROUPED',canonicalGroupingAuthorityClaim:false,canonicalSourceWrite:false});this.receipts.push(receipt);return freeze({ok:true,record:r,receipt,mutated:true});}
  const resolved=this.groupingAuthority.resolve(groupingRef,{kind:groupingKind});
  if(resolved.state===CANONICAL_GROUP_SOURCE_UNAVAILABLE)return freeze({ok:false,code:CANONICAL_GROUP_SOURCE_UNAVAILABLE,mutated:false,groupingRef,groupingKind,reason:'The canonical Project or Learning Objective provider is not available.'});
  if(resolved.state!=='RESOLVED')return freeze({ok:false,code:'GROUPING_REFERENCE_UNAVAILABLE',mutated:false,groupingRef,groupingKind,reason:'The requested grouping reference could not be resolved.'});
  if(r.groupingRef===String(groupingRef)&&r.groupingKind===resolved.kind&&r.groupingCanonical===(resolved.canonical===true)&&r.groupingState==='REGISTRY_BOUND')return freeze({ok:true,record:r,mutated:false,code:'GROUPING_UNCHANGED'});
  r.groupingRef=String(groupingRef);r.groupingKind=resolved.kind;r.groupingCanonical=resolved.canonical===true;r.groupingState='REGISTRY_BOUND';r.revisionId=`${r.revisionId}-g${this.seq+1}`;
  const receipt=freeze({sequence:++this.seq,command:'portfolio.group',owner:this.owner,id,groupingRef:r.groupingRef,groupingKind:r.groupingKind,groupingState:r.groupingState,canonicalGroupingAuthorityClaim:r.groupingCanonical,canonicalSourceWrite:false,providerId:resolved.providerId||null,providerRevision:resolved.providerRevision||null});this.receipts.push(receipt);return freeze({ok:true,record:r,receipt,mutated:true});
 }
  updateEntry(id,patch,{expectedRevisionId=null}={}){
   const row=this.records.find(r=>r.id===id);if(!row)return freeze({ok:false,code:'MEMBER_UNKNOWN',mutated:false});
   if(!expectedRevisionId)return freeze({ok:false,code:'REVISION_ENVELOPE_REQUIRED',mutated:false,currentRevisionId:row.revisionId});
   if(expectedRevisionId!==row.revisionId)return freeze({ok:false,code:'REVISION_CONFLICT',mutated:false,currentRevisionId:row.revisionId});
   if(!patch||typeof patch!=='object'||Array.isArray(patch)||!Object.keys(patch).length||Object.keys(patch).some(k=>!['title','annotation','description'].includes(k)))return freeze({ok:false,code:'USER_DESCRIPTION_ONLY',mutated:false});
   if(Object.entries(patch).some(([k,v])=>v!==null&&!textField(v,k==='title'?512:4096))||patch.title!==undefined&&!String(patch.title||'').trim())return freeze({ok:false,code:'PORTFOLIO_TEXT_INVALID',mutated:false});
   const fields=Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,v===null?null:String(v)]));
   if(Object.entries(fields).every(([k,v])=>(row as any)[k]===v))return freeze({ok:true,mutated:false,record:clone(row)});
   Object.assign(row,fields);row.revisionId=`${row.revisionId}-e${++this.seq}`;
   const receipt=freeze({sequence:this.seq,command:'portfolio.updateEntry',id,sourceRef:row.sourceRef,userEntered:true,validatedOutcome:false,canonicalSourceWrite:false});this.receipts.push(receipt);
   return freeze({ok:true,mutated:true,record:clone(row),receipt});
  }
  moveEntry(id,toIndex,{expectedRevisionId=null}={}){
   const from=this.records.findIndex(r=>r.id===id);if(from<0)return freeze({ok:false,code:'MEMBER_UNKNOWN',mutated:false});const row=this.records[from];
   if(!expectedRevisionId)return freeze({ok:false,code:'REVISION_ENVELOPE_REQUIRED',mutated:false,currentRevisionId:row.revisionId});
   if(expectedRevisionId!==row.revisionId)return freeze({ok:false,code:'REVISION_CONFLICT',mutated:false,currentRevisionId:row.revisionId});
   if(!Number.isSafeInteger(toIndex)||toIndex<0||toIndex>=this.records.length)return freeze({ok:false,code:'ORDER_INDEX_INVALID',mutated:false});
   if(from===toIndex)return freeze({ok:true,mutated:false,record:clone(row)});
   this.records.splice(from,1);this.records.splice(toIndex,0,row);row.revisionId=`${row.revisionId}-o${++this.seq}`;
   const receipt=freeze({sequence:this.seq,command:'portfolio.moveEntry',id,from,toIndex,canonicalSourceWrite:false});this.receipts.push(receipt);
   return freeze({ok:true,mutated:true,record:clone(row),receipt});
  }
  restoreEntry(id,{expectedRevisionId=null}={}){
   const at=this.removed.findIndex(r=>r.record.id===id);if(at<0)return freeze({ok:false,code:'REMOVED_MEMBER_UNKNOWN',mutated:false});const item=this.removed[at];
   if(!expectedRevisionId)return freeze({ok:false,code:'REVISION_ENVELOPE_REQUIRED',mutated:false,currentRevisionId:item.record.revisionId});
   if(expectedRevisionId!==item.record.revisionId)return freeze({ok:false,code:'REVISION_CONFLICT',mutated:false,currentRevisionId:item.record.revisionId});
   if(this.records.some(r=>r.id===id))return freeze({ok:false,code:'MEMBERSHIP_ID_CONFLICT',mutated:false});
   const observed=sourceSnapshot(this.sourceResolver,item.record.sourceRef),row={...clone(item.record),state:observed.state==='RESOLVED'?'RESOLVABLE':observed.state,revisionId:`${item.record.revisionId}-r${++this.seq}`};
   if(row.groupingRef&&row.groupingKind){const group=this.groupingAuthority.resolve(row.groupingRef,{kind:row.groupingKind});row.groupingCanonical=group.state==='RESOLVED'&&group.canonical===true;row.groupingState=group.state==='RESOLVED'?'REGISTRY_BOUND':'REFERENCE_UNVERIFIED';}
   this.removed.splice(at,1);this.records.splice(Math.min(item.index,this.records.length),0,row);
   const receipt=freeze({sequence:this.seq,command:'portfolio.restoreEntry',id,sourceRef:row.sourceRef,canonicalSourceWrite:false,sourceVerified:observed.state==='RESOLVED'});this.receipts.push(receipt);
   return freeze({ok:true,mutated:true,record:clone(row),receipt});
  }
  removedEntries(){return freeze(this.removed.map(r=>({id:r.record.id,title:r.record.title,revisionId:r.record.revisionId,sourceRef:r.record.sourceRef,index:r.index})));}
 setSourceState(id,state,{expectedRevisionId=null}={}){if(!['RESOLVABLE','SOURCE_SUPERSEDED','SOURCE_WITHDRAWN','UNAVAILABLE'].includes(state))return freeze({ok:false,code:'PORTFOLIO_SOURCE_STATE_INVALID',mutated:false});const r=this.get(id);if(!expectedRevisionId)return freeze({ok:false,code:'REVISION_ENVELOPE_REQUIRED',mutated:false,currentRevisionId:r.revisionId});if(expectedRevisionId!==r.revisionId)return freeze({ok:false,code:'REVISION_CONFLICT',mutated:false,currentRevisionId:r.revisionId,expectedRevisionId});if(r.state===state)return freeze({ok:true,record:r,mutated:false,revisionId:r.revisionId,canonicalSourceWrite:false});return freeze({ok:false,code:'SOURCE_STATE_OWNER_REQUIRED',mutated:false,canonicalSourceWrite:false,currentRevisionId:r.revisionId});}
}

export function createPortfolioCompareProvider(domain){return createAnalyticalProviderBoundary({descriptor:{providerId:'w04.portfolio.analysis',domainKind:'Portfolio',schemaVersion:'1.2.0',comparatorVersion:'1.0.0',identityShape:'{id,revisionId}'},validateExactRef(ref){if(!ref||typeof ref.id!=='string'||typeof ref.revisionId!=='string')throw Error('PORTFOLIO_EXACT_REF_REQUIRED');return {id:ref.id,revisionId:ref.revisionId};},refKey(ref){return canonicalAnalyticalIdentityKey('w04-portfolio',[ref.id,ref.revisionId]);},resolve(ref){const r=domain.records.find(x=>x.id===ref.id&&x.revisionId===ref.revisionId);if(!r)return {state:'MISSING',reason:'Exact Portfolio membership revision is not present.',reasonCode:'EXACT_REVISION_MISSING',provenanceRefs:[]};return {state:'RESOLVED',objectId:r.id,revisionId:r.revisionId,schemaVersion:'1.2.0',fields:[['refType','Reference type',r.refType],['sourceRef','Source reference',r.sourceRef],['state','Source state',r.state],['groupingState','Grouping state',r.groupingState],['groupingKind','Grouping kind',r.groupingKind??'NONE'],['groupingRef','Grouping',r.groupingRef??'UNGROUPED']].map(([path,label,value])=>({path,label,type:'string',present:true,value,provenanceRefs:[{membershipId:r.id,sourceRef:r.sourceRef}]})),provenanceRefs:[{membershipId:r.id,sourceRef:r.sourceRef}],domainContext:{owner:PORTFOLIO_DOMAIN_OWNER,authorityRef:PORTFOLIO_AUTHORITY_REF,canonicalSourceCopied:false}};},preflightCompatibility(){return {compatible:true,comparatorVersion:'1.0.0'};}});}

export function createPortfolioProvenanceProvider(domain){return Object.freeze({descriptor:()=>({providerId:'w04.portfolio.provenance',domainKind:'Portfolio',schemaVersion:'1.0.0',authorityRef:PORTFOLIO_AUTHORITY_REF,label:'Portfolio reference provenance'}),read:({id}:{id?:string}={})=>{const r=id?domain.get(id):domain.records[0];if(!r)return {state:'EMPTY',identity:{id:'portfolio:none',label:'No Portfolio member selected',revision:null,provenanceRefs:[]},entries:[],message:'Portfolio is an empty curation projection.'};const entries: Array<{id:string;label:string;kind:string;summary:string;provenanceRefs:string[];attributes:Record<string,unknown>}>=[{id:`source:${r.sourceRef}`,label:`Canonical source ${r.sourceRef}`,kind:`${r.refType.toUpperCase()}_REFERENCE`,summary:`Source state: ${r.state}. Portfolio stores the reference, not a canonical copy.`,provenanceRefs:[r.sourceRef],attributes:{sourceState:r.state,canonicalCopy:false}}];if(r.groupingRef)entries.push({id:`group:${r.groupingRef}`,label:`Grouping ${r.groupingRef}`,kind:'GROUPING_REFERENCE',summary:`Grouping: ${r.groupingKind} · ${r.groupingState} · canonical ${String(r.groupingCanonical===true)}.`,provenanceRefs:[r.groupingRef],attributes:{groupingState:r.groupingState,groupingKind:r.groupingKind,canonical:r.groupingCanonical===true}});return {state:r.state==='UNAVAILABLE'?'STALE':'READY',identity:{id:r.id,label:r.title,revision:r.revisionId,provenanceRefs:[r.sourceRef,...(r.groupingRef?[r.groupingRef]:[])]},entries,freshness:{sourceState:r.state,groupingState:r.groupingState},message:'Portfolio membership is curation metadata over canonical references; source truth is never duplicated or deleted here.'};}});}
