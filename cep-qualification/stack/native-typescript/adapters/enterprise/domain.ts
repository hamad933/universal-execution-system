import {captureRemovalState,clearStructuralRemovalHistory,rememberStructuralRemoval,structuralRemovalAvailable,structuralRemovalIds,restoreStructuralRemoval} from '../../foundation/spatial/structural-removal-history.js';
import {authoredRolePatch,authoredExecutionRole} from '../runs/device-capabilities.js';
import {validSpatialIconKey} from '../../foundation/spatial/node-icons.js';
import {recordSpatialCreation,admitSpatialWorkingPresentation,storeSpatialPlacement,type SpatialWorkingPresentation,type SpatialPlacement} from '../../foundation/spatial/working-presentation.js';
import {commitW03EnterprisePublication,verifyW03EnterprisePublication} from './publication.js';
import type {RelationNode,RelationRecord} from '../../foundation/relations.js';
import {createEnterpriseAdapter} from '../w03-enterprise.js';
import type {Point} from '../../foundation/models.js';
import type {SpatialSelectedRef} from '../../foundation/spatial/selection-kernel.js';
type EnterpriseSelectionInput={refs?:SpatialSelectedRef[];frame?:SpatialPlacement;scopeId?:string;expectedVersion?:number;expectedRelationVersion?:number;allowEmpty?:boolean};
type EnterpriseTransferInput=Omit<EnterpriseSelectionInput,'refs'|'allowEmpty'>&{fragment?:ReturnType<W03EnterpriseDomain['captureSelectionTransfer']>;intent?:string;destinationRefs?:SpatialSelectedRef[];destinationPair?:string[];anchor?:Point};
const clone=<T>(value:T):T=>value==null?value:structuredClone(value);
/** Local object classification; no device privilege or inventory admission is implied. */
export const ENTERPRISE_OBJECT_TYPES=Object.freeze(['Application','Database','Security Control','Identity Service','Monitoring Service','Workstation','Service','Network Device','Firewall','Switch','Router']);
const freeze=<T>(value:T):T=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};
const normalizedAuthoring=value=>['DRAFT','DIRTY','VALIDATED','PUBLISHED'].includes(value)?value:'DRAFT';
const classification=value=>String(value||'').toLowerCase().includes('simulation')?'SIMULATION_LOCAL':'ENTERPRISE_BACKED';
const digestToken=value=>String(value||'UNAVAILABLE');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const stableStringify=value=>JSON.stringify(value&&typeof value==='object'?Array.isArray(value)?value.map(v=>JSON.parse(stableStringify(v))):Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,JSON.parse(stableStringify(value[k]))])):value);
const validEnterpriseWorkingEnvelope=payload=>{
  if(payload?.schema!=='cep.enterprise.working.v1'||payload.domain!=='enterprise'||payload.externalAuthority!==false)return false;
  if(!Number.isSafeInteger(payload.version)||payload.version<1||typeof payload.revisionId!=='string'||!payload.revisionId)return false;
  if(payload.enterpriseId!==null&&typeof payload.enterpriseId!=='string'||payload.twinId!==null&&typeof payload.twinId!=='string')return false;
  if(!['DRAFT','DIRTY','VALIDATED','PUBLISHED'].includes(payload.authoring)||typeof payload.dirty!=='boolean')return false;
  const validBaseline=entry=>entry&&typeof entry==='object'&&typeof entry.status==='string'&&['id','revision','digest'].every(key=>entry[key]===null||typeof entry[key]==='string');
  if(!validBaseline(payload.baseline)||!Array.isArray(payload.baselines)||payload.baselines.some(entry=>!validBaseline(entry)))return false;
  if(!['DETACHED','BOUND','BASELINE_STALE'].includes(payload.twinBinding))return false;
  if(!payload.selection||typeof payload.selection!=='object'||typeof payload.selection.kind!=='string'||(payload.selection.id!==null&&typeof payload.selection.id!=='string'))return false;
  if(!Array.isArray(payload.receipts)||!Array.isArray(payload.revisionLineage)||!Array.isArray(payload.publishedRevisions))return false;
  const relations=payload.relationState;
  if(!relations||relations.canonicalProductTruth!==false||!Number.isSafeInteger(relations.version)||relations.version<1||!Array.isArray(relations.nodes)||!Array.isArray(relations.records))return false;
  const nodes=new Set();for(const node of relations.nodes){if(!node||typeof node.id!=='string'||!node.id.trim()||nodes.has(node.id))return false;nodes.add(node.id);}
  const recordIds=new Set();for(const record of relations.records){if(!record||typeof record.id!=='string'||!record.id.trim()||recordIds.has(record.id)||!nodes.has(record.source)||!nodes.has(record.target)||record.source===record.target)return false;recordIds.add(record.id);}
  const revisions=new Set();for(const record of payload.publishedRevisions){
    if(!record||typeof record.revisionId!=='string'||!record.revisionId||revisions.has(record.revisionId)||record.authoring!=='PUBLISHED')return false;
    revisions.add(record.revisionId);
    if(record.sealedRelationState){const seal=record.sealedRelationState;
      if(!Array.isArray(seal.nodes)||!Array.isArray(seal.records)||!Number.isSafeInteger(seal.version)||seal.version<1||record.relationCount!==seal.records.length)return false;
      const ids=new Set();for(const node of seal.nodes){if(!node||typeof node.id!=='string'||!node.id.trim()||ids.has(node.id))return false;ids.add(node.id);}
      const links=new Set();for(const link of seal.records){if(!link||typeof link.id!=='string'||!link.id.trim()||links.has(link.id)||!ids.has(link.source)||!ids.has(link.target)||link.source===link.target)return false;links.add(link.id);}
    }
  }
  if(payload.authoring==='PUBLISHED'){
    if(!revisions.has(payload.revisionId))return false;
    const current=payload.publishedRevisions.find(record=>record.revisionId===payload.revisionId);
    const sealed=current.sealedRelationState;if(sealed&&(!equal(sealed.nodes,relations.nodes)||!equal(sealed.records,relations.records)||sealed.version!==relations.version||current.baselineDigest!==payload.baseline.digest||current.enterpriseId!==payload.enterpriseId||current.twinId!==payload.twinId))return false;
  }
  if(payload.authoring==='VALIDATED'&&payload.dirty!==true)return false;
  if(payload.validationSeal!==undefined&&payload.validationSeal!==null&&typeof payload.validationSeal!=='string')return false;
  return true;
};

/**
 * Enterprise/Digital-Twin domain owner.
 * Shared Spatial/Relation mechanics remain external; this class owns only W03 Enterprise lifecycle truth.
 */
type EnterpriseNode = RelationNode & {name?:string;source?:string;rels?:unknown[];classification?:string;deviceType?:string;runtimeConfiguration?:unknown;[key:string]:unknown};
type EnterpriseRelation = RelationRecord;
type EnterpriseBaseline = {status:string;id:string|null;revision:string|null;digest:string|null};
type EnterpriseSelection = {kind:string;id:string|null;code?:string;object?:EnterpriseNode;relation?:EnterpriseRelation;classification?:string};
type EnterpriseRelations = {
  mutationFence?:(()=>boolean)|null;nodes:EnterpriseNode[];records:EnterpriseRelation[];version:number;history?:EnterpriseRelation[][];future?:EnterpriseRelation[][];
  revisionId?:string;enterpriseId?:string|null;twinId?:string|null;sourceDigest?:string|null;
  sourceClassification?:string;canonicalProductTruth?:boolean;providerAvailability?:string;
  commit:(command:Record<string,unknown>)=>EnterpriseRelation;
  project:()=>EnterpriseRelation[];emit:()=>void;
  hydrateWorkingProjection:(projection:{nodes:EnterpriseNode[];records:EnterpriseRelation[];version:number})=>void;
  connectionAvailability?:(ids:string[])=>true|{enabled:boolean;code?:string;reason?:string};
};
type EnterprisePersistence = {save:(stateId:string,payload:Record<string,unknown>,workingBase?:unknown,opts?:Record<string,unknown>)=>Promise<unknown>;read?:(stateId:string)=>Promise<any>;readPublished?:(identity:any)=>Promise<any>;preserve?:(stateId:string,payload:any,opts:any)=>Promise<any>;reconcileSave?:(stateId:string,payload:any)=>Promise<any>};
export class W03EnterpriseDomain {
 workingStateId='current';
 creationPosition:((id:string)=>any)|null=null;
 spatialPresentation:SpatialWorkingPresentation={};
 setSpatialPlacement(scope:string,frame:SpatialPlacement){return storeSpatialPlacement(this,scope,frame);}

  owner:string;relations:EnterpriseRelations;persistence:EnterprisePersistence|null;
  version:number;revisionId:string;enterpriseId:string|null;twinId:string|null;
  authoring:string;dirty:boolean;baseline:EnterpriseBaseline;baselines:EnterpriseBaseline[];
  twinBinding:string;selection:EnterpriseSelection;receipts:Record<string,unknown>[];
  revisionLineage:Array<{sourceRevisionId:string;sourceVersion:number;sourceAuthoring:string;successorRevisionId:string;reason:string;sourceBaselineDigest:string|null}>;
  publishedRevisions:Array<{revisionId:string;[key:string]:unknown}>;
  storageState:string|undefined;lastSavedVersion:number|null;workingPersistenceBinding?:{save:()=>Promise<unknown>;settle?:()=>Promise<unknown>;acceptCommittedSnapshot?:(payload:unknown)=>unknown;changed?:()=>void};validationSeal:string|null;
  publicationVerified:boolean;publicationPending:boolean;pendingPublication:any;publicationIdentity:any;
  constructor({
    relationAdapter,
    baseline={status:'UNAVAILABLE',id:null,revision:null,digest:null},
    persistence=null,
    authoring=null,
    revisionId=null,
    twinId=null
  }: {relationAdapter?:EnterpriseRelations;baseline?:EnterpriseBaseline;persistence?:EnterprisePersistence|null;authoring?:string|null;revisionId?:string|null;twinId?:string|null}={}){
    if(!relationAdapter?.commit||!relationAdapter?.project)throw Error('ENTERPRISE_RELATION_ADAPTER_REQUIRED');
    this.owner='W03EnterpriseDomain';
    this.relations=relationAdapter;
    this.persistence=persistence;
    this.relations.mutationFence=()=>this.authoring!=='PUBLISHED'&&!this.publicationPending&&!this.pendingPublication;
    this.validationSeal=null;this.publicationVerified=false;this.publicationPending=false;this.pendingPublication=null;this.publicationIdentity=null;
    this.version=1;
    this.revisionId=revisionId||relationAdapter.revisionId||'ENT-REV-LOCAL-1';
    this.enterpriseId=relationAdapter.enterpriseId||null;
    this.twinId=twinId||relationAdapter.twinId||null;
    this.authoring=normalizedAuthoring(authoring||(/PUBLISHED/i.test(this.revisionId)?'PUBLISHED':'DRAFT'));
    this.dirty=this.authoring==='DIRTY';
    const baselineStatus=baseline.status||'UNAVAILABLE';
    const sourceDigest=baseline.digest||(baselineStatus==='AVAILABLE'?relationAdapter.sourceDigest:null)||null;
    this.baseline=freeze({...clone(baseline),digest:sourceDigest,status:baselineStatus});
    this.baselines=[this.baseline];
    this.twinBinding=this.baseline.status==='STALE'?'BASELINE_STALE':this.baseline.status==='AVAILABLE'?'BOUND':'DETACHED';
    this.selection=freeze({kind:'NONE',id:null});
    this.receipts=[];
    this.revisionLineage=[];
    this.publishedRevisions=[];
    if(this.authoring==='PUBLISHED')this.#recordPublishedRevision({reason:'constructor-published-state'});
  }

  #objects(){return (this.relations.nodes||[]).map(node=>freeze({...clone(node),classification:this.relations.sourceClassification==='LOCAL_WORKING_DRAFT'?'LOCAL_WORKING_DRAFT':classification(node.source),canonicalEnterpriseInventory:this.relations.canonicalProductTruth===true&&classification(node.source)==='ENTERPRISE_BACKED'}))}
  #validationInputs(){return stableStringify({enterpriseId:this.enterpriseId,revisionId:this.revisionId,twinId:this.twinId,baseline:this.baseline,twinBinding:this.twinBinding,relationState:{nodes:this.relations.nodes,records:this.relations.records,version:this.relations.version},version:this.version});}
  #currentRevisionRecord(){return freeze({revisionId:this.revisionId,version:this.version,authoring:this.authoring,enterpriseId:this.enterpriseId,twinId:this.twinId,baselineId:this.baseline.id,baselineRevision:this.baseline.revision,baselineDigest:this.baseline.digest,relationVersion:this.relations.version,relationCount:this.relations.project().length})}
  #recordPublishedRevision({reason='publish'}={}){
    const existing=this.publishedRevisions.find(item=>item.revisionId===this.revisionId);if(existing)return existing;
    const sealedRelationState=freeze({nodes:clone(this.relations.nodes),records:clone(this.relations.records),version:this.relations.version});
    const record=freeze({...this.#currentRevisionRecord(),authoring:'PUBLISHED',reason,sealedRelationState,canonicalPublication:false});
    this.publishedRevisions.push(record);return record;
  }
  #assertDraftMutation(){if(this.pendingPublication||this.publicationPending)throw Error('ENTERPRISE_PUBLICATION_PENDING');if(this.authoring==='PUBLISHED')throw Error('PUBLISHED_REVISION_IMMUTABLE__CREATE_SUCCESSOR_REVISION');}
  #selectionFor(id,kind=null){
    if(!id)return freeze({kind:'NONE',id:null});
    const requested=String(kind||'').toUpperCase();
    const nodes=(this.relations.nodes||[]).filter(item=>item.id===id);
    const links=this.relations.project().filter(item=>item.id===id);
    if(nodes.length>1||links.length>1)return freeze({kind:'AMBIGUOUS',id,code:'ENTERPRISE_DUPLICATE_ENTITY_ID'});
    if(nodes.length&&links.length&&!['DEVICE','LINK'].includes(requested))return freeze({kind:'AMBIGUOUS',id,code:'ENTERPRISE_SELECTION_KIND_REQUIRED'});
    if(requested==='LINK'&&links.length)return freeze({kind:'LINK',id,relation:clone(links[0])});
    if(requested==='DEVICE'&&nodes.length){const node=nodes[0];return freeze({kind:'DEVICE',id,object:clone(node),classification:this.relations.sourceClassification==='LOCAL_WORKING_DRAFT'?'LOCAL_WORKING_DRAFT':classification(node.source)});}
    if(requested&&requested!=='DEVICE'&&requested!=='LINK')return freeze({kind:'NONE',id:null,code:'ENTERPRISE_SELECTION_KIND_INVALID'});
    if(nodes.length){const node=nodes[0];return freeze({kind:'DEVICE',id,object:clone(node),classification:this.relations.sourceClassification==='LOCAL_WORKING_DRAFT'?'LOCAL_WORKING_DRAFT':classification(node.source)});}
    if(links.length)return freeze({kind:'LINK',id,relation:clone(links[0])});
    return freeze({kind:'NONE',id:null});
  }

  workingState(){return freeze({schema:'cep.enterprise.working.v1',domain:'enterprise',spatialPresentation:clone(this.spatialPresentation),externalAuthority:false,version:clone(this.version),revisionId:clone(this.revisionId),enterpriseId:clone(this.enterpriseId),twinId:clone(this.twinId),authoring:clone(this.authoring),dirty:clone(this.dirty),validationSeal:this.validationSeal,pendingPublication:clone(this.pendingPublication),publicationIdentity:clone(this.publicationIdentity),baseline:clone(this.baseline),baselines:clone(this.baselines),twinBinding:clone(this.twinBinding),selection:clone(this.selection),receipts:clone(this.receipts),revisionLineage:clone(this.revisionLineage),publishedRevisions:clone(this.publishedRevisions),relationState:{nodes:clone(this.relations.nodes),records:clone(this.relations.records),version:this.relations.version,sourceClassification:this.relations.sourceClassification,canonicalProductTruth:this.relations.canonicalProductTruth===true}})}
  restoreWorkingState(payload){
    const spatialPresentation=admitSpatialWorkingPresentation(payload?.spatialPresentation);
    if(!validEnterpriseWorkingEnvelope(payload))throw Error('ENTERPRISE_WORKING_STATE_INVALID');
    // Never let stale restore/recovery discard or rewrite already-observed published history.
    for(const existing of this.publishedRevisions){
      const incoming=payload.publishedRevisions.find(item=>item.revisionId===existing.revisionId);
      if(!incoming||!equal(incoming,existing))throw Error('ENTERPRISE_PUBLISHED_HISTORY_MISMATCH');
    }
    const prepared=clone(payload);
    this.relations.hydrateWorkingProjection(prepared.relationState);
    for(const key of ['version', 'revisionId', 'enterpriseId', 'twinId', 'authoring', 'dirty', 'baseline', 'baselines', 'twinBinding', 'selection', 'receipts', 'revisionLineage', 'publishedRevisions'])this[key]=prepared[key];
    this.pendingPublication=prepared.pendingPublication??null;this.publicationIdentity=prepared.publicationIdentity??null;this.publicationVerified=false; // Restored bytes are never proof of canonical provider publication.
    this.validationSeal=prepared.validationSeal??null;
    this.lastSavedVersion=this.version;this.storageState='saved';this.spatialPresentation=spatialPresentation;clearStructuralRemovalHistory(this);return this.snapshot();
  }
  async saveDraft(stateId='current'){
    if(!this.workingPersistenceBinding?.save&&!this.persistence)throw Error('WORKING_STATE_STORAGE_UNAVAILABLE');
    const binding=this.workingPersistenceBinding,capturedVersion=this.version;this.storageState='saving';
    try{
      // The shared binding performs CAS, intent settlement and exact SQLite readback.
      const receipt:any=binding?.save?await binding.save():await this.persistence!.save(stateId,this.workingState());
      if(receipt?.ok!==true||receipt.readback!==true||(receipt.persisted!==true&&receipt.persistedCapturedState!==true))throw Error(receipt?.code||'ENTERPRISE_SAVE_READBACK_REQUIRED');
      this.lastSavedVersion=capturedVersion;
      this.storageState=this.version===capturedVersion&&receipt.persisted===true&&receipt.workingStateRetained!==true?'saved':'unsaved';return receipt;
    }catch(error){this.storageState='unsaved';throw error;}
  }
  snapshot(){
    const objects=this.#objects();
    const selected=this.selection.id?this.#selectionFor(this.selection.id,this.selection.kind):freeze({kind:'NONE',id:null});
    return freeze({
      owner:this.owner,
      workspaceInteraction:'WORKSPACE_FIRST',
      surfaceReadOnly:false,
      version:this.version,
      revisionId:this.revisionId,
      authoring:this.authoring,
      enterpriseId:this.enterpriseId,
      twinId:this.twinId,
      twinBinding:this.twinBinding,
      baseline:clone(this.baseline),
      baselines:clone(this.baselines),
      dirty:this.dirty,
      selection:selected,
      objects,
      relationVersion:this.relations.version,
      relations:this.relations.project(),
      lineage:clone(this.revisionLineage),
      publishedRevisions:clone(this.publishedRevisions),
      publicationVerified:this.publicationVerified,publicationPending:this.publicationPending,publicationIdentity:clone(this.publicationIdentity),
      sourceTruth:freeze({classification:this.relations.sourceClassification||'UNCLASSIFIED',canonicalProductTruth:this.relations.canonicalProductTruth===true}),
      persistence:this.persistence||this.workingPersistenceBinding?{status:this.storageState||'unsaved',lastSavedVersion:this.lastSavedVersion||null}:{status:'UNAVAILABLE',reason:'No surface-local persistence owner; use the shared persistence boundary.'}
    })
  }

  inspect(payload:{id?:string;objectId?:string;kind?:string;entityKind?:string}={}){
    this.selection=this.#selectionFor(payload?.id||payload?.objectId||null,payload?.kind||payload?.entityKind||null);
    const receipt=freeze({owner:this.owner,action:'enterprise.inspect',selection:clone(this.selection)});
    this.receipts.push(receipt);
    return this.snapshot();
  }

  create({enterpriseId=undefined,twinId=undefined,revisionId=undefined,expectedVersion=undefined}:{enterpriseId?:string|null;twinId?:string|null;revisionId?:string|null;expectedVersion?:number}={}){
    if(expectedVersion!==undefined&&expectedVersion!==this.version)return freeze({ok:false,code:'ENTERPRISE_WORKING_VERSION_CONFLICT',mutated:false});
    if(this.pendingPublication||this.publicationPending)return freeze({ok:false,code:'ENTERPRISE_PUBLICATION_PENDING',mutated:false});
    if(this.authoring==='PUBLISHED')return freeze({ok:false,code:'PUBLISHED_REVISION_IMMUTABLE__CREATE_SUCCESSOR_REVISION',mutated:false});
    const nextEnterpriseId=enterpriseId!==undefined?(enterpriseId?String(enterpriseId).trim():null):this.enterpriseId;
    if(!nextEnterpriseId)return freeze({ok:false,code:'ENTERPRISE_ID_REQUIRED',reason:'Enterprise working revision requires an enterpriseId.',mutated:false});
    const nextRevisionId=revisionId!==undefined?(revisionId?String(revisionId).trim():null):this.revisionId;
    if(!nextRevisionId)return freeze({ok:false,code:'ENTERPRISE_REVISION_REQUIRED',reason:'Enterprise working revision requires a revisionId.',mutated:false});
    if(nextRevisionId!==this.revisionId&&this.publishedRevisions.some(item=>item.revisionId===nextRevisionId))return freeze({ok:false,code:'ENTERPRISE_PUBLISHED_REVISION_ID_REUSE',mutated:false});
    const nextTwinId=twinId!==undefined?(twinId?String(twinId).trim():null):this.twinId;
    const mutated=nextEnterpriseId!==this.enterpriseId||nextTwinId!==this.twinId||nextRevisionId!==this.revisionId;
    this.enterpriseId=nextEnterpriseId;
    this.twinId=nextTwinId;
    this.revisionId=nextRevisionId;
    if(mutated){this.version++;this.dirty=true;this.storageState='unsaved';this.authoring='DIRTY';}
    const receipt=freeze({owner:this.owner,action:'enterprise.create',enterpriseId:this.enterpriseId,twinId:this.twinId,revisionId:this.revisionId,canonicalPublication:false});
    this.receipts.push(receipt);
    return freeze({ok:true,mutated,receipt,snapshot:this.snapshot()});
  }

  addObject(input:{id?:string;label?:string;type?:string;iconKey?:string;deviceClass?:string;runtimeRole?:string;deviceType?:string;expectedVersion?:number;initializeDraft?:boolean}={}){const {expectedVersion,initializeDraft,...item}=input;return this.addObjects({items:[item],expectedVersion,initializeDraft});}
  /** One canonical admission/notification for a batch; all targets validate before any mutation. */
  addObjects(input){return this.#admitObjects(input);}
  // A duplicate batch uses the same admission rules as new authored objects.
  // Trusted source metadata is prepared before the single version/notification boundary.
  #copyAuthoredMetadata(source:EnterpriseNode,renewInterfaces=false,pinMap=new Map<string,string>()){
    const metadata:Partial<EnterpriseNode>={originObjectId:source.id};
    for(const key of ['label','name','type','iconKey','description','purpose','deviceClass','runtimeRole','deviceType','capabilities','behavior','telemetry','validation','tags'])if(source[key]!==undefined)metadata[key]=clone(source[key]);
    if(source.runtimeConfiguration!==undefined){
      const config=clone(source.runtimeConfiguration),forbidden=value=>value&&typeof value==='object'&&Object.entries(value).some(([key,child])=>/credential|password|secret|token|sessionId|providerId|runId|privateKey/i.test(key)||forbidden(child));
      if(forbidden(config))throw Error('ENTERPRISE_CLIPBOARD_RUNTIME_CONFIGURATION_REQUIRES_REVIEW');metadata.runtimeConfiguration=config;
    }
    const ports=source.interfaces||[];if(new Set(ports.map(port=>port.id)).size!==ports.length||ports.some(port=>typeof port.id!=='string'||!port.id))throw Error('ENTERPRISE_CLIPBOARD_INTERFACE_ID_AMBIGUOUS');
    metadata.interfaces=ports.map(port=>{const id=renewInterfaces?'interface-'+crypto.randomUUID():port.id;pinMap.set(JSON.stringify([source.id,port.id]),id);return {id,...Object.fromEntries(['name','type','ip'].filter(key=>port[key]!==undefined).map(key=>[key,clone(port[key])]))};});
    return metadata;
  }
  #admitObjects({items,expectedVersion,initializeDraft=false},duplicateSources=null){
    if(this.pendingPublication||this.publicationPending)return freeze({ok:false as const,code:'ENTERPRISE_PUBLICATION_PENDING',mutated:false});
    if(this.authoring==='PUBLISHED')return freeze({ok:false as const,code:'PUBLISHED_REVISION_IMMUTABLE',mutated:false});
    if(this.storageState==='unavailable')return freeze({ok:false as const,code:'SOURCE_HYDRATION_REQUIRED',mutated:false});
    if(!this.enterpriseId&&!initializeDraft)return freeze({ok:false as const,code:'ENTERPRISE_ID_REQUIRED',mutated:false});
    if(expectedVersion!==this.version)return freeze({ok:false as const,code:'ENTERPRISE_WORKING_VERSION_CONFLICT',mutated:false});
    const ids=new Set(this.relations.nodes.map(node=>node.id)),nodes=[],placements=[];
    if(!Array.isArray(items)||!items.length)return freeze({ok:false as const,code:'ENTERPRISE_OBJECTS_REQUIRED',mutated:false});
    for(const item of items){
      const {id,label,type,iconKey=null,deviceClass=null,runtimeRole,deviceType}=item||{};
      if(typeof id!=='string'||!id.trim()||id!==id.trim()||id.length>300||/[\u0000-\u001f\u007f]/.test(id))return freeze({ok:false as const,code:'ENTERPRISE_OBJECT_ID_REQUIRED',mutated:false});
      if(ids.has(id))return freeze({ok:false as const,code:'ENTERPRISE_OBJECT_ID_ALREADY_EXISTS',mutated:false});
      if(typeof label!=='string'||!label.trim())return freeze({ok:false as const,code:'ENTERPRISE_OBJECT_LABEL_REQUIRED',mutated:false});
      if(typeof type!=='string'||!type.trim()||type.length>80||/[\u0000-\u001f\u007f]/.test(type))return freeze({ok:false as const,code:'ENTERPRISE_OBJECT_TYPE_REQUIRED',mutated:false});
      if(!validSpatialIconKey(iconKey)||deviceClass&&!['object','network-device','workstation'].includes(deviceClass))return freeze({ok:false as const,code:'ENTERPRISE_OBJECT_APPEARANCE_INVALID',mutated:false});
      let rolePatch={};try{if(runtimeRole!==undefined||deviceType!==undefined)rolePatch=authoredRolePatch('enterprise',{type,deviceClass},runtimeRole||authoredExecutionRole('enterprise',{type,deviceClass}),deviceType);}catch(error){return freeze({ok:false as const,code:error.message,mutated:false});}
      const source=duplicateSources?.get(id),metadata=source?this.#copyAuthoredMetadata(source):{interfaces:[]};
      const count=this.relations.nodes.length+nodes.length,node={...metadata,id,name:label.trim(),label:label.trim(),type:type.trim(),iconKey,deviceClass,...rolePatch,source:'Local working draft',rels:[],x:count*220,y:count*130};
      ids.add(id);nodes.push(node);
    }
    // No creation/placement callback is invoked for a partially invalid batch.
    for(const node of nodes){const placement=this.creationPosition?.(node.id);if(placement&&![placement.x,placement.y].every(Number.isFinite))throw Error('SPATIAL_CREATION_POSITION_INVALID');if(placement){node.x=placement.x;node.y=placement.y;placements.push({id:node.id,placement});}}
    const scope=this.enterpriseId||'local-enterprise-'+crypto.randomUUID(),scratch={spatialPresentation:this.spatialPresentation};
    if(placements.length){const prior=this.spatialPresentation[scope];storeSpatialPlacement(scratch,scope,{...prior,positions:{...prior?.positions,...Object.fromEntries(placements.map(({id,placement})=>[id,{x:placement.x,y:placement.y}]))},...(placements.at(-1).placement.camera?{camera:structuredClone(placements.at(-1).placement.camera)}:{})});}
    this.enterpriseId=scope;this.spatialPresentation=scratch.spatialPresentation;
    this.relations.nodes=[...this.relations.nodes,...nodes];this.relations.version++;this.relations.sourceClassification='LOCAL_WORKING_DRAFT';this.relations.canonicalProductTruth=false;this.relations.providerAvailability='LOCAL_WORKING_STATE';this.version++;this.dirty=true;this.storageState='unsaved';this.authoring='DIRTY';
    const idMap=duplicateSources?Object.fromEntries([...duplicateSources].map(([id,source])=>[source.id,id])):null;
    const receipt=freeze({owner:this.owner,action:idMap?'enterprise.duplicateObjects':items.length===1?'enterprise.addObject':'enterprise.addObjects',...(idMap?{idMap}:items.length===1?{objectId:nodes[0].id}:{objectIds:nodes.map(node=>node.id)}),revisionId:this.revisionId,canonicalEnterpriseInventory:false});this.receipts.push(receipt);this.relations.emit();return freeze({ok:true as const,mutated:true,receipt,snapshot:this.snapshot()});
  }

  duplicateObjects(ids,expectedVersion=this.version){
    this.#assertDraftMutation();if(expectedVersion!==this.version)throw Error('STALE_ENTERPRISE_VERSION');
    const selected=new Set(ids),sources=this.relations.nodes.filter(n=>selected.has(n.id));
    if(!sources.length||sources.length!==selected.size)throw Error('ENTERPRISE_DUPLICATE_SELECTION_INVALID');
    const duplicateSources=new Map(),items=[];
    for(const source of sources){const id='local-enterprise-'+crypto.randomUUID(),role=authoredExecutionRole('enterprise',source);duplicateSources.set(id,source);items.push({id,label:source.label||source.name,type:source.type,iconKey:source.iconKey||'',runtimeRole:role,deviceType:role==='device'?source.deviceType||(['workstation'].includes(source.deviceClass)?'workstation':'network-device'):undefined});}
    const result=this.#admitObjects({items,expectedVersion},duplicateSources);if(result.ok===false)throw Error(result.code);return 'idMap' in result.receipt?result.receipt.idMap:undefined;
  }

  #structuralFragments=new WeakSet();
  #structuralFragmentsConsumedMoves=new WeakSet();
  #admitStructuralSelection({refs=[],frame,scopeId,expectedVersion,expectedRelationVersion,allowEmpty=false}:EnterpriseSelectionInput={}){
    this.#assertDraftMutation();
    if(this.storageState==='unavailable'||this.relations.canonicalProductTruth!==false)throw Error('ENTERPRISE_LOCAL_DRAFT_REQUIRED');
    if(!scopeId||scopeId!==this.enterpriseId||expectedVersion!==this.version||expectedRelationVersion!==this.relations.version)throw Error('STALE_ENTERPRISE_SELECTION');
    if(!Array.isArray(refs)||!allowEmpty&&!refs.length||!frame?.positions)throw Error('ENTERPRISE_SELECTION_REQUIRED');
    const nodes=this.relations.nodes,records=this.relations.records,admitted=admitSpatialWorkingPresentation({[scopeId]:frame})[scopeId],groups=admitted.collections||[],nodeIds=new Set(nodes.map(n=>n.id)),edgeIds=new Set(records.map(e=>e.id)),groupIds=new Set(groups.map(g=>g.id));
    if(nodeIds.size!==nodes.length||edgeIds.size!==records.length||groupIds.size!==groups.length||Object.keys(admitted.positions).length!==nodes.length||Object.keys(admitted.positions).some(id=>!nodeIds.has(id)))throw Error('ENTERPRISE_SELECTION_PROJECTION_STALE');
    const selectedNodes=new Set(),selectedEdges=new Set(),selectedGroups=new Set(),seen=new Set(),edgeFor=id=>edgeIds.has(id)?id:typeof id==='string'&&id.startsWith('edge:')&&edgeIds.has(id.slice(5))?id.slice(5):null;
    for(const ref of refs){
      const key=JSON.stringify([ref?.kind,ref?.id]);if(seen.has(key))throw Error('ENTERPRISE_SELECTION_DUPLICATE');seen.add(key);
      if(ref.kind==='node'&&nodeIds.has(ref.id))selectedNodes.add(ref.id);
      else if(ref.kind==='edge'&&edgeFor(ref.id))selectedEdges.add(edgeFor(ref.id));
      else if(ref.kind==='collection'&&groupIds.has(ref.id))selectedGroups.add(ref.id);
      else throw Error('ENTERPRISE_SELECTION_TARGET_STALE');
    }
    return {nodes,records,groups,admitted,nodeIds,edgeFor,selectedNodes,selectedEdges,selectedGroups};
  }
  #assertOwnedNodes(nodes,ids){
    if(nodes.some(n=>ids.has(n.id)&&n.source!=='Local working draft'))throw Error('ENTERPRISE_OWNED_DRAFT_OBJECT_REQUIRED');
  }
  #commitStructuralFacts(nodes,records,placement,action,detail,removedNodes=new Set(),removedEdges=new Set(),beforeRemoval=null){
    const r=this.relations,previous=clone(r.records),prune=frame=>frame.filter(e=>!removedNodes.has(e.source)&&!removedNodes.has(e.target));
    r.nodes=nodes;r.records=records;r.version++;this.version++;this.authoring='DIRTY';this.dirty=true;this.storageState='unsaved';this.validationSeal=null;
    if(removedNodes.size){r.history=(r.history||[]).map(prune);r.future=[];}else if(!equal(previous,records)){r.history=[...(r.history||[]),previous];r.future=[];}
    this.spatialPresentation=placement;this.selection=freeze({kind:'NONE',id:null});
    if(beforeRemoval)rememberStructuralRemoval(this,beforeRemoval,this.#removalState(),detail.taskIds);
    this.receipts.push(freeze({owner:this.owner,action,revisionId:this.revisionId,...detail}));r.emit();
    this.workingPersistenceBinding?.changed?.();
  }
  previewSelectionRemoval(input){
    const {scopeId,withContents=false}=input,{nodes,records,groups,admitted,selectedNodes,selectedEdges,selectedGroups}=this.#admitStructuralSelection(input);
    if(withContents&&!selectedGroups.size)throw Error('ENTERPRISE_COLLECTION_SELECTION_REQUIRED');
    if(withContents)for(const g of groups)if(selectedGroups.has(g.id))for(const id of g.nodeIds)selectedNodes.add(id);
    this.#assertOwnedNodes(nodes,selectedNodes);
    for(const e of records)if(selectedNodes.has(e.source)||selectedNodes.has(e.target))selectedEdges.add(e.id);
    const prune=frame=>({...frame,positions:Object.fromEntries(Object.entries(frame.positions||{}).filter(([id])=>!selectedNodes.has(id))),collections:(frame.collections||[]).filter(g=>!selectedGroups.has(g.id)).map(g=>({...g,nodeIds:g.nodeIds.filter(id=>!selectedNodes.has(id))}))});
    const facts=!!(selectedNodes.size||selectedEdges.size),prior=this.spatialPresentation[scopeId],basis=facts&&prior?{...this.spatialPresentation,[scopeId]:{...prune(prior),history:(prior.history||[]).map(prune),future:(prior.future||[]).map(prune)}}:this.spatialPresentation,scratch={spatialPresentation:basis};
    storeSpatialPlacement(scratch,scopeId,prune(admitted));
    return {facts,taskIds:[...selectedNodes],edgeIds:[...selectedEdges],collectionIds:[...selectedGroups],nodes:nodes.filter(n=>!selectedNodes.has(n.id)),records:records.filter(e=>!selectedEdges.has(e.id)),placement:admitSpatialWorkingPresentation(scratch.spatialPresentation)};
  }
  #removalState(frame=null){const r=this.relations;return captureRemovalState(this,this.enterpriseId,this.revisionId,{nodes:r.nodes,records:r.records,history:r.history||[],future:r.future||[]},frame);}
  removalHistoryAvailable(redo=false){return this.authoring!=='PUBLISHED'&&!this.pendingPublication&&!this.publicationPending&&this.storageState!=='unavailable'&&this.relations.canonicalProductTruth===false&&structuralRemovalAvailable(this,this.#removalState(),redo);}
  removalHistoryIds(redo=false){return this.removalHistoryAvailable(redo)?structuralRemovalIds(this,this.#removalState(),redo):[];}
  restoreRemoval(redo=false){
    this.#assertDraftMutation();if(!this.removalHistoryAvailable(redo))return {ok:false,code:'ENTERPRISE_REMOVAL_HISTORY_STALE'};
    return restoreStructuralRemoval(this,this.#removalState(),redo,(facts,placement)=>{const r=this.relations;r.nodes=facts.nodes;r.records=facts.records;r.history=facts.history;r.future=facts.future;r.version++;this.version++;this.authoring='DIRTY';this.dirty=true;this.storageState='unsaved';this.validationSeal=null;this.spatialPresentation=placement;this.selection=freeze({kind:'NONE',id:null});this.receipts.push(freeze({owner:this.owner,action:'enterprise.restoreRemoval',revisionId:this.revisionId,historyKind:redo?'redo':'undo'}));r.emit();this.workingPersistenceBinding?.changed?.();});
  }
  removeSelection(input){
    const plan=this.previewSelectionRemoval(input),before=plan.facts?structuredClone(this.#removalState(input.frame)):null,detail={taskIds:plan.taskIds,edgeIds:plan.edgeIds,collectionIds:plan.collectionIds};
    if(plan.facts)this.#commitStructuralFacts(plan.nodes,plan.records,plan.placement,'enterprise.removeSelection',detail,new Set(plan.taskIds),new Set(plan.edgeIds),before);else{this.spatialPresentation=plan.placement;this.workingPersistenceBinding?.changed?.();}
    return {ok:true,mutated:true,presentationOnly:!plan.facts,...detail,version:this.version};
  }
  captureSelectionTransfer(input:EnterpriseSelectionInput){
    const {nodes,records,groups,admitted,selectedNodes,selectedEdges,selectedGroups}=this.#admitStructuralSelection(input),collections=groups.filter(g=>selectedGroups.has(g.id));
    for(const group of collections)for(const id of group.nodeIds)selectedNodes.add(id);
    this.#assertOwnedNodes(nodes,selectedNodes);
    const selected=nodes.filter(n=>selectedNodes.has(n.id)),fragment=freeze(clone({scopeId:this.enterpriseId,revision:this.revisionId,version:this.version,relationVersion:this.relations.version,refs:input.refs,nodes:selected,edges:records.filter(e=>selectedEdges.has(e.id)||selectedNodes.has(e.source)&&selectedNodes.has(e.target)),collections,positions:Object.fromEntries(selected.map(n=>[n.id,admitted.positions[n.id]]))}));
    this.#structuralFragments.add(fragment);return fragment;
  }
  transferSelection({fragment,intent,frame,scopeId,expectedVersion,expectedRelationVersion,destinationRefs=[],destinationPair=[],anchor}:EnterpriseTransferInput={}){
    if(!fragment||!this.#structuralFragments.has(fragment)||intent==='cut'&&this.#structuralFragmentsConsumedMoves.has(fragment)||!['copy','cut'].includes(intent)||fragment.scopeId!==scopeId||fragment.revision!==this.revisionId)throw Error('ENTERPRISE_CLIPBOARD_STALE_OR_UNAVAILABLE');
    const context=this.#admitStructuralSelection({refs:destinationRefs,frame,scopeId,expectedVersion,expectedRelationVersion,allowEmpty:true}),{nodes,records,groups,admitted}=context,cut=intent==='cut',sourceIds=new Set(fragment.nodes.map(n=>n.id)),nodeMap=new Map(),edgeMap=new Map(),collectionMap=new Map(),pinMap=new Map();
    if(cut){const live=this.captureSelectionTransfer({refs:fragment.refs,frame,scopeId,expectedVersion,expectedRelationVersion});if(stableStringify({...live,version:0,relationVersion:0})!==stableStringify({...fragment,version:0,relationVersion:0}))throw Error('ENTERPRISE_CLIPBOARD_CUT_STALE');}
    const nextNodes=nodes.slice(),nextGroups=clone(groups),positions=clone(admitted.positions),payloads=[],pairOnly=!sourceIds.size&&!fragment.collections.length;
    const pin=(oldNode,oldPin,newNode)=>{
      if(!oldPin)return '';
      const mapped=pinMap.get(JSON.stringify([oldNode,oldPin]));if(mapped)return mapped;
      const candidate=nextNodes.find(n=>n.id===newNode),ports=(candidate?.interfaces||[]).filter(p=>p.type==='ethernet');
      if(oldNode===newNode){if((candidate?.interfaces||[]).some(p=>p.id===oldPin))return oldPin;throw Error('ENTERPRISE_CLIPBOARD_INTERFACE_DESTINATION_REQUIRED');}
      if(ports.length!==1)throw Error('ENTERPRISE_CLIPBOARD_INTERFACE_DESTINATION_REQUIRED');
      return ports[0].id;
    };
    const edgePayload=(e,source,target,id)=>({...clone(e),id,source,target,...(e.type==='CONNECTS_TO'?{sourcePin:pin(e.source,e.sourcePin,source),targetPin:pin(e.target,e.targetPin,target)}:{}),direction:e.direction||'directed',expectedVersion:expectedRelationVersion});
    if(pairOnly){
      if(fragment.edges.length!==1||destinationRefs.length!==2||destinationRefs.some(r=>r.kind!=='node')||destinationPair.length!==2||new Set(destinationPair).size!==2||destinationPair.some(id=>!context.selectedNodes.has(id)))throw Error('ENTERPRISE_CLIPBOARD_EDGE_DESTINATION_REQUIRED');
      const [source,target]=destinationPair,e=fragment.edges[0];if(cut&&e.source===source&&e.target===target)throw Error('ENTERPRISE_CLIPBOARD_NO_CHANGE');
      payloads.push(edgePayload(e,source,target,cut?e.id:undefined));
    }else{
      if(!anchor||![anchor.x,anchor.y].every(Number.isFinite))throw Error('ENTERPRISE_CLIPBOARD_PLACEMENT_REQUIRED');
      const points=[...Object.values(fragment.positions),...fragment.collections.filter(g=>!g.nodeIds.length).map(g=>g.bounds||{x:0,y:0})],dx=anchor.x-Math.min(...points.map(p=>p.x)),dy=anchor.y-Math.min(...points.map(p=>p.y));if(![dx,dy].every(Number.isFinite)||cut&&dx===0&&dy===0)throw Error('ENTERPRISE_CLIPBOARD_NO_CHANGE');
      for(const n of fragment.nodes){
        const id=cut?n.id:'local-enterprise-'+crypto.randomUUID();nodeMap.set(n.id,id);const p=fragment.positions[n.id];positions[id]={x:p.x+dx,y:p.y+dy};
        if(!cut){
          const node={...this.#copyAuthoredMetadata(n,true,pinMap),id,source:'Local working draft',rels:[],x:positions[id].x,y:positions[id].y};
          if(!node.label&&!node.name||!node.type||!validSpatialIconKey(node.iconKey))throw Error('ENTERPRISE_CLIPBOARD_OBJECT_INVALID');
          Object.assign(node,authoredRolePatch('enterprise',node,authoredExecutionRole('enterprise',node),authoredExecutionRole('enterprise',node)==='device'?(node.deviceType|| (node.deviceClass==='workstation'?'workstation':'network-device')):undefined));
          nextNodes.push(node);
        }
      }
      for(const e of fragment.edges){
        if(!sourceIds.has(e.source)&&!sourceIds.has(e.target))throw Error('ENTERPRISE_CLIPBOARD_EDGE_DESTINATION_REQUIRED');
        if(cut){edgeMap.set(e.id,e.id);continue;}
        payloads.push(edgePayload(e,nodeMap.get(e.source)||e.source,nodeMap.get(e.target)||e.target,undefined));
      }
      for(const g of fragment.collections){
        const id=cut?g.id:'spatial-collection-'+crypto.randomUUID(),copied={...clone(g),id,name:cut?g.name:g.name+' · copy',nodeIds:g.nodeIds.map(id=>nodeMap.get(id))};
        if(g.bounds)copied.bounds={...g.bounds,x:g.bounds.x+dx,y:g.bounds.y+dy};else if(!g.nodeIds.length)copied.bounds={x:anchor.x,y:anchor.y,width:240,height:140};
        if(cut)nextGroups[nextGroups.findIndex(x=>x.id===id)]=copied;else nextGroups.push(copied);collectionMap.set(g.id,id);
      }
    }
    let nextRecords=records;
    if(payloads.length){
      // Admit the complete prospective graph through the same Enterprise relation validator, without touching the live adapter.
      const shadow=createEnterpriseAdapter({fixture:false,workingState:{enterpriseId:this.enterpriseId,revisionId:this.revisionId,twinId:this.twinId,relationState:{nodes:nextNodes,records,version:expectedRelationVersion,sourceClassification:'LOCAL_WORKING_DRAFT',canonicalProductTruth:false}}}),accepted=shadow.commitBatch(payloads,expectedRelationVersion,{notify:false});
      nextRecords=shadow.records;const originals=pairOnly?fragment.edges:fragment.edges.filter(e=>!cut);for(let i=0;i<accepted.length;i++)edgeMap.set(originals[i].id,accepted[i].id);
    }
    const refs=fragment.refs.map(ref=>({kind:ref.kind,id:ref.kind==='node'?nodeMap.get(ref.id):ref.kind==='edge'?((ref.id.startsWith('edge:')?'edge:':'')+edgeMap.get(fragment.edges.find(e=>e.id===ref.id||'edge:'+e.id===ref.id)?.id)):collectionMap.get(ref.id)}));
    if(refs.some(ref=>!ref.id||ref.id==='undefined'||ref.id==='edge:undefined'))throw Error('ENTERPRISE_CLIPBOARD_RESULT_INVALID');
    const scratch={spatialPresentation:this.spatialPresentation};storeSpatialPlacement(scratch,scopeId,{...admitted,positions,collections:nextGroups});const placement=admitSpatialWorkingPresentation(scratch.spatialPresentation);
    const facts=pairOnly||!cut&&nodeMap.size>0,detail={intent,refs:clone(refs),nodeMap:Object.fromEntries(nodeMap),edgeMap:Object.fromEntries(edgeMap),collectionMap:Object.fromEntries(collectionMap)};
    if(facts)this.#commitStructuralFacts(nextNodes,nextRecords,placement,'enterprise.transferSelection',detail);else{this.spatialPresentation=placement;this.workingPersistenceBinding?.changed?.();}
    if(cut)this.#structuralFragmentsConsumedMoves.add(fragment);
    return {ok:true,mutated:true,presentationOnly:!facts,...detail,revealIds:[...nodeMap.values()],version:this.version};
  }

  setObjectAppearance({id,type,iconKey,deviceClass,runtimeRole,deviceType,expectedVersion}:{id:string;type?:string;iconKey?:string;deviceClass?:string;runtimeRole?:string;deviceType?:string;expectedVersion:number}){
    this.#assertDraftMutation();if(expectedVersion!==this.version)throw Error('STALE_ENTERPRISE_VERSION');
    const node=this.relations.nodes.find(n=>n.id===id);if(!node)throw Error('ENTERPRISE_OBJECT_NOT_FOUND');
    if(type!==undefined&&(typeof type!=='string'||!type.trim()||type.length>80||/[\u0000-\u001f\u007f]/.test(type)))throw Error('ENTERPRISE_OBJECT_TYPE_REQUIRED');
    if(!validSpatialIconKey(iconKey)||deviceClass!==undefined&&!['object','network-device','workstation'].includes(deviceClass))throw Error('ENTERPRISE_OBJECT_APPEARANCE_INVALID');
    const rolePatch=runtimeRole!==undefined||deviceType!==undefined?authoredRolePatch('enterprise',node,runtimeRole||authoredExecutionRole('enterprise',node),deviceType):{};
    const patch={...(type!==undefined?{type:type.trim()}:{}),...(iconKey!==undefined?{iconKey}:{}),...(deviceClass!==undefined?{deviceClass}:{}),...rolePatch};
    this.relations.nodes=this.relations.nodes.map(n=>n.id===id?{...n,...patch}:n);this.relations.version++;this.version++;this.authoring='DIRTY';this.dirty=true;this.storageState='unsaved';this.receipts.push({owner:this.owner,action:'enterprise.objectAppearance',id,before:node,after:patch});this.relations.emit();return {ok:true,id};
  }

  renameObject({id,label,expectedVersion}:{id:string;label:string;expectedVersion:number}){
    this.#assertDraftMutation();if(expectedVersion!==this.version)throw Error('STALE_ENTERPRISE_VERSION');
    if(!label?.trim())throw Error('ENTERPRISE_OBJECT_LABEL_REQUIRED');const node=this.relations.nodes.find(n=>n.id===id);if(!node)throw Error('ENTERPRISE_OBJECT_NOT_FOUND');
    const before=node.label||node.name;this.relations.nodes=this.relations.nodes.map(n=>n.id===id?{...n,label:label.trim(),name:label.trim()}:n);this.relations.version++;this.version++;this.authoring='DIRTY';this.dirty=true;this.storageState='unsaved';this.receipts.push({owner:this.owner,action:'enterprise.renameObject',id,before,after:label.trim()});this.relations.emit();(this.workingPersistenceBinding as any)?.changed?.();return {ok:true,id,label:label.trim()};
  }
  pinBaseline({baseline}:{baseline?:EnterpriseBaseline}={}){
    if(this.pendingPublication||this.publicationPending)return freeze({ok:false,code:'ENTERPRISE_PUBLICATION_PENDING',mutated:false});
    if(this.authoring==='PUBLISHED')return freeze({ok:false,code:'PUBLISHED_REVISION_IMMUTABLE__CREATE_SUCCESSOR_REVISION',mutated:false});
    if(!baseline?.id||!baseline?.revision||!baseline?.digest||baseline?.status!=='AVAILABLE')return freeze({ok:false,code:'PINNED_BASELINE_IDENTITY_REQUIRED',mutated:false});
    const pinned=freeze({status:'AVAILABLE',id:String(baseline.id),revision:String(baseline.revision),digest:String(baseline.digest)});
    if(this.baseline.status===pinned.status&&this.baseline.id===pinned.id&&this.baseline.revision===pinned.revision&&this.baseline.digest===pinned.digest&&this.twinBinding==='BOUND')
      return freeze({ok:true,mutated:false,snapshot:this.snapshot()});
    this.baseline=pinned;if(!this.baselines.some(item=>item.id===pinned.id&&item.revision===pinned.revision&&item.digest===pinned.digest))this.baselines.push(pinned);this.twinBinding='BOUND';
    this.version++;this.authoring='DIRTY';this.dirty=true;this.storageState='unsaved';
    const receipt=freeze({owner:this.owner,action:'enterprise.baseline',baseline:clone(pinned),canonicalPublication:false});this.receipts.push(receipt);
    return freeze({ok:true,mutated:true,receipt,snapshot:this.snapshot()});
  }

  validate({commit=false}:{commit?:boolean}={}){
    if(commit&&(this.pendingPublication||this.publicationPending))return freeze({ok:false,code:'ENTERPRISE_PUBLICATION_PENDING',mutated:false});
    const errors=[];
    if(!this.enterpriseId)errors.push('ENTERPRISE_ID_REQUIRED');
    if(!this.revisionId)errors.push('ENTERPRISE_REVISION_REQUIRED');
    if(this.baseline.status!=='AVAILABLE'||!this.baseline.id||!this.baseline.revision||!this.baseline.digest)errors.push('PINNED_BASELINE_IDENTITY_REQUIRED');
    if(this.twinBinding==='BASELINE_STALE')errors.push('BASELINE_STALE');
    if(this.relations.canonicalProductTruth===true)errors.push('ENTERPRISE_WORKING_TRUTH_MISCLASSIFIED');
    if(commit&&this.authoring==='PUBLISHED')return freeze({ok:false,code:'PUBLISHED_REVISION_IMMUTABLE',errors,mutated:false});
    if(!errors.length&&commit&&this.authoring!=='PUBLISHED'&&(this.authoring!=='VALIDATED'||this.validationSeal!==this.#validationInputs())){
      this.authoring='VALIDATED';this.dirty=true;this.version++;this.storageState='unsaved';this.validationSeal=this.#validationInputs();
      this.receipts.push(freeze({owner:this.owner,action:'enterprise.validate',revisionId:this.revisionId,version:this.version,canonicalPublication:false}));
      return freeze({ok:true,status:'VALIDATED',errors,mutated:true,version:this.version,canonicalPublication:false});
    }
    return freeze({ok:errors.length===0,status:errors.length?'VALIDATION_FAILED':'VALIDATED',errors,mutated:false,canonicalPublication:false});
  }

  verifyCanonicalPublication(){return verifyW03EnterprisePublication(this);}

  publish(){
    if(this.authoring==='PUBLISHED')return this.persistence?.readPublished&&!this.publicationVerified ? this.verifyCanonicalPublication() : freeze({ok:true,mutated:false,snapshot:this.snapshot()});
    const validation=this.validate();if(!validation.ok||this.authoring!=='VALIDATED'||this.validationSeal!==this.#validationInputs())return freeze({ok:false,code:'ENTERPRISE_VALIDATION_REQUIRED_BEFORE_PUBLISH',validation,mutated:false});
    if(this.persistence?.save&&this.persistence?.readPublished)return commitW03EnterprisePublication(this);
    this.authoring='PUBLISHED';this.dirty=false;this.version++;this.storageState='unsaved';const published=this.#recordPublishedRevision({reason:'explicit-publish'});
    const receipt=freeze({owner:this.owner,action:'enterprise.publish',revisionId:this.revisionId,baselineDigest:this.baseline.digest,canonicalPublication:false});this.receipts.push(receipt);
    return freeze({ok:true,mutated:true,published,receipt,snapshot:this.snapshot()});
  }

  edit(payload:Record<string,unknown> & {expectedVersion?:number}={}){
    this.#assertDraftMutation();
    const before=this.relations.version;
    const baselineDigest=this.baseline.digest;
    if(payload?.domainVersion!==undefined&&payload.domainVersion!==this.version)throw Error('STALE_ENTERPRISE_VERSION');
    const relation=this.relations.commit({...payload,expectedVersion:payload?.expectedVersion??before});
    this.authoring='DIRTY';this.dirty=true;this.storageState='unsaved';this.version++;
    if(this.baseline.digest!==baselineDigest)throw Error('BASELINE_IMMUTABILITY_BREACH');
    const receipt=freeze({owner:this.owner,action:'enterprise.edit',relationId:relation.id,relationVersion:this.relations.version,authoring:this.authoring,baselineDigest});
    this.receipts.push(receipt);
    return {relation,receipt,snapshot:this.snapshot()};
  }

  /** Creates a successor working revision and never mutates the source revision or pinned baseline. */
  revise({expectedVersion=this.version,reason='explicit successor revision'}:{expectedVersion?:number;reason?:string}={}){
    if(this.pendingPublication||this.publicationPending)throw Error('ENTERPRISE_PUBLICATION_PENDING');
    if(expectedVersion!==this.version)throw Error('STALE_ENTERPRISE_VERSION');
    const source=freeze({...this.#currentRevisionRecord(),authoring:this.authoring});
    const sourceBaselineDigest=this.baseline.digest;
    if(this.authoring==='PUBLISHED')this.#recordPublishedRevision({reason:'source-of-successor'});
    this.version++;
    let candidate=`ENT-REV-LOCAL-${String(this.version).padStart(3,'0')}-DRAFT`;
    while(this.publishedRevisions.some(item=>item.revisionId===candidate)||candidate===source.revisionId)candidate=`ENT-REV-LOCAL-${String(++this.version).padStart(3,'0')}-DRAFT`;
    this.revisionId=candidate;
    this.authoring='DRAFT';this.dirty=true;this.storageState='unsaved';
    const lineage=freeze({sourceRevisionId:source.revisionId,sourceVersion:source.version,sourceAuthoring:source.authoring,successorRevisionId:this.revisionId,reason,sourceBaselineDigest});
    this.revisionLineage.push(lineage);
    if(this.baseline.digest!==sourceBaselineDigest)throw Error('BASELINE_IMMUTABILITY_BREACH');
    const receipt=freeze({owner:this.owner,action:'enterprise.revise',revisionId:this.revisionId,lineage});
    this.receipts.push(receipt);
    return {receipt,source,snapshot:this.snapshot()};
  }

  /**
   * Twin binding/rebase. Overlay classification is mandatory for rebase so Simulation-local
   * objects can never be silently promoted into Enterprise inventory.
   */
  setTwinBinding(payload:{
    action?:string;baselineId?:string;baselineRevision?:string;baselineDigest?:string;
    baselineStatus?:string;overlayRefs?:Array<{classification:string}>;
    conflictsResolved?:boolean;targetBaseline?:EnterpriseBaseline;
  }={}){
    const action=payload.action||'setBindingState';
    const identityChange=
      (payload.baselineId!==undefined&&String(payload.baselineId)!==String(this.baseline.id))||
      (payload.baselineRevision!==undefined&&String(payload.baselineRevision)!==String(this.baseline.revision))||
      (payload.baselineDigest!==undefined&&String(payload.baselineDigest)!==String(this.baseline.digest));
    if(this.pendingPublication||this.publicationPending)return freeze({ok:false,code:'ENTERPRISE_PUBLICATION_PENDING',mutated:false});
    if(this.authoring==='PUBLISHED')return freeze({ok:false,code:'PUBLISHED_REVISION_IMMUTABLE__CREATE_SUCCESSOR_REVISION',reason:'Published Enterprise/Twin revision state is immutable. Create a successor revision before changing the Baseline or binding.',mutated:false,revisionId:this.revisionId,baseline:clone(this.baseline)});
    if(action==='rebaseTwin'){
      const refs=Array.isArray(payload.overlayRefs)?payload.overlayRefs:[];
      const invalid=refs.filter(ref=>!['ENTERPRISE_BACKED','SIMULATION_LOCAL'].includes(ref?.classification));
      if(invalid.length)return freeze({ok:false,code:'OVERLAY_CLASSIFICATION_REQUIRED',reason:'Every overlay reference must explicitly classify Enterprise-backed versus Simulation-local.',mutated:false,invalidCount:invalid.length});
      if(payload.conflictsResolved!==true)return freeze({ok:false,code:'TWIN_REBASE_CONFLICT_RESOLUTION_REQUIRED',reason:'Twin rebase remains a preview until conflicts are explicitly resolved.',mutated:false});
      const target=payload.targetBaseline;
      if(!target?.id||!target?.revision||!target?.digest)return freeze({ok:false,code:'PINNED_BASELINE_IDENTITY_REQUIRED',reason:'Twin rebase requires exact target baseline identity and digest.',mutated:false});
      const beforeSimulationLocal=this.#objects().filter(item=>item.classification==='SIMULATION_LOCAL').map(item=>item.id).sort();
      const immutableTarget=freeze({status:'AVAILABLE',id:String(target.id),revision:String(target.revision),digest:String(target.digest)});
      if(!this.baselines.some(item=>item.id===immutableTarget.id&&item.revision===immutableTarget.revision))this.baselines.push(immutableTarget);
      this.baseline=immutableTarget;this.twinBinding='BOUND';this.version++;this.authoring='DIRTY';this.dirty=true;this.storageState='unsaved';
      const afterSimulationLocal=this.#objects().filter(item=>item.classification==='SIMULATION_LOCAL').map(item=>item.id).sort();
      if(JSON.stringify(beforeSimulationLocal)!==JSON.stringify(afterSimulationLocal))throw Error('SIMULATION_LOCAL_PROMOTION_BREACH');
      const receipt=freeze({owner:this.owner,action:'enterprise.twin',operation:'rebaseTwin',baselineId:this.baseline.id,baselineRevision:this.baseline.revision,simulationLocalPreserved:afterSimulationLocal});
      this.receipts.push(receipt);
      return {ok:true,receipt,snapshot:this.snapshot()};
    }
    const nextStatus=payload.baselineStatus||this.baseline.status;
    if(!['AVAILABLE','UNAVAILABLE','STALE'].includes(nextStatus))return freeze({ok:false,code:'ENTERPRISE_BASELINE_STATUS_INVALID',mutated:false});
    const next=freeze({
      status:nextStatus,
      id:payload.baselineId||this.baseline.id,
      revision:payload.baselineRevision||this.baseline.revision,
      digest:payload.baselineDigest||this.baseline.digest
    });
    const changed=this.baseline.status!==next.status||this.baseline.id!==next.id||this.baseline.revision!==next.revision||this.baseline.digest!==next.digest;
    this.baseline=next;
    if(!this.baselines.some(item=>item.id===next.id&&item.revision===next.revision&&item.digest===next.digest))this.baselines.push(next);
    this.twinBinding=next.status==='STALE'?'BASELINE_STALE':next.status==='AVAILABLE'?'BOUND':'DETACHED';
    if(changed){this.version++;this.authoring='DIRTY';this.dirty=true;this.storageState='unsaved';}
    const receipt=freeze({owner:this.owner,action:'enterprise.twin',operation:action,twinBinding:this.twinBinding,baselineId:next.id});
    this.receipts.push(receipt);
    return this.snapshot();
  }

  commandAvailability(id,payload:{source?:string;target?:string;action?:string;baselineId?:string;baselineRevision?:string;baselineDigest?:string}={}){
    if((this.pendingPublication||this.publicationPending)&&id!=='enterprise.publish'&&id!=='enterprise.inspect')return {enabled:false,code:'ENTERPRISE_PUBLICATION_PENDING',reason:'Formal publication is awaiting provider reconciliation.',availabilityOwner:this.owner};
    if(['enterprise.create','enterprise.baseline','enterprise.validate','enterprise.publish'].includes(id)){
      if(['enterprise.create','enterprise.baseline','enterprise.validate'].includes(id)&&this.authoring==='PUBLISHED')return {enabled:false,code:'PUBLISHED_REVISION_IMMUTABLE',reason:'Create a successor revision before changing Enterprise identity or baseline.',availabilityOwner:this.owner};
      if(id==='enterprise.publish'&&(!this.validate().ok||this.authoring!=='VALIDATED'||this.validationSeal!==this.#validationInputs()))return {enabled:false,code:'ENTERPRISE_VALIDATION_REQUIRED_BEFORE_PUBLISH',reason:'Validate this exact Enterprise working revision before publication.',availabilityOwner:this.owner};
      return true;
    }
    if(id==='enterprise.addObject'){if(this.authoring==='PUBLISHED')return {enabled:false,code:'PUBLISHED_REVISION_IMMUTABLE',reason:'Create a successor revision before adding an object.',availabilityOwner:this.owner};return this.storageState==='unavailable'?{enabled:false,code:'SOURCE_HYDRATION_REQUIRED',reason:'The working state is unavailable.',availabilityOwner:this.owner}:true;}
    if(id==='enterprise.edit'){
      if(this.authoring==='PUBLISHED')return {enabled:false,code:'PUBLISHED_REVISION_IMMUTABLE',reason:'Published Enterprise/Twin revisions are immutable. Create a successor revision before editing.',availabilityOwner:this.owner};
      const ids=[payload?.source,payload?.target].filter(Boolean);
      if(ids.length===2)return this.relations.connectionAvailability?.(ids)||true;
      return true;
    }
    if(id==='enterprise.revise')return true;
    if(id==='enterprise.twin'){
      const identityChange=
        (payload?.baselineId!==undefined&&String(payload.baselineId)!==String(this.baseline.id))||
        (payload?.baselineRevision!==undefined&&String(payload.baselineRevision)!==String(this.baseline.revision))||
        (payload?.baselineDigest!==undefined&&String(payload.baselineDigest)!==String(this.baseline.digest));
      if(this.authoring==='PUBLISHED')return {enabled:false,code:'PUBLISHED_REVISION_IMMUTABLE__CREATE_SUCCESSOR_REVISION',reason:'Create a successor Enterprise/Twin revision before changing the Twin binding.',availabilityOwner:this.owner};
      return true;
    }
    if(id==='enterprise.handoff'){
      if(this.twinBinding==='BASELINE_STALE')return {enabled:false,code:'BASELINE_STALE',reason:'Rebase the Twin explicitly before Run preparation.',availabilityOwner:this.owner};
      if(this.baseline.status!=='AVAILABLE')return {enabled:false,code:'BASELINE_UNAVAILABLE',reason:'Run preparation requires an available pinned baseline.',availabilityOwner:this.owner};
      if(this.authoring!=='PUBLISHED')return {enabled:false,code:'REVISION_NOT_PUBLISHED',reason:'Run preparation requires a published Enterprise/Twin revision.',availabilityOwner:this.owner};
      if(!this.baseline.digest)return {enabled:false,code:'PINNED_SOURCE_DIGEST_UNAVAILABLE',reason:'Run preparation requires exact pinned source digests.',availabilityOwner:this.owner};
      return true;
    }
    return true;
  }

  handoff(){
    const availability=this.commandAvailability('enterprise.handoff');
    if(availability!==true)return freeze({ok:false,code:availability.code,reason:availability.reason,mutated:false,runStarted:false,liveDeviceChanges:0});
    return freeze({ok:true,code:'HANDOFF_READY',owner:this.owner,enterpriseId:this.enterpriseId,enterpriseRevision:this.revisionId,baseline:clone(this.baseline),twinId:this.twinId,canonicalPublication:false,runStarted:false,liveDeviceChanges:0,preflightOnly:true});
  }
}
