import {captureRemovalState,clearStructuralRemovalHistory,rememberStructuralRemoval,structuralRemovalAvailable,structuralRemovalIds,restoreStructuralRemoval} from '../../foundation/spatial/structural-removal-history.js';
import {assertAuthoredExecutionRole} from '../runs/device-capabilities.js';
import {validSpatialAppearance} from '../../foundation/spatial/node-icons.js';
import {recordSpatialCreation,admitSpatialWorkingPresentation,storeSpatialPlacement,type SpatialWorkingPresentation,type SpatialPlacement} from '../../foundation/spatial/working-presentation.js';
import {spatialPasteTranslation} from '../../foundation/spatial/collections.js';
import {commitW03Publication,saveW03Working,verifyW03Publication} from '../persistence/w03-publication.js';
import {DomainWorkingStateClient} from '../persistence/domain-state-client.js';
import {readApplianceReadiness,type ApplianceReadiness} from '../native-appliance-runtime.js';
import type {Point} from '../../foundation/models.js';
import type {SpatialSelectedRef} from '../../foundation/spatial/selection-kernel.js';
type LabSelectionInput={refs?:SpatialSelectedRef[];frame?:SpatialPlacement;scopeId?:string;expectedVersion?:number;allowEmpty?:boolean};
type LabTransferInput=Omit<LabSelectionInput,'refs'|'allowEmpty'>&{fragment?:ReturnType<W03LabDomain['captureSelectionTransfer']>;intent?:string;destinationRefs?:SpatialSelectedRef[];destinationPair?:string[];anchor?:Point};
export interface LabTask {id:string;runtimeRole?:string;nativeApplianceProfileId?:string;presentationState?:Record<string,unknown>;iconKey?:string;deviceType?:string;title?:string;nodeType?:string;validation?:string;expectedSignal?:string;description?:string;objectiveType?:string;requiredCapability?:string;toolRefs?:(string|{id:string;revision?:string})[];completion?:string;} // Optional authored metadata; runtime eligibility stays with the domain owner.
export interface LabEdge {id?:string;from:string;to:string;type?:string;label?:string;condition?:string;}
export interface LabEnvironment {capabilities?:string[];revision?:string;}
export interface GNS3LabSource {
  file:string;revision:string;
  project:{projectId:string;name:string;
    nodes:{sourceNodeId:string;name:string;engine:string;x:number;y:number;technical?:{platform?:string};
      dependencies?:{kind:string;locator:string;state:string;bytes?:number;digest?:string;custody?:string;reason?:string}[]}[];
    links:{sourceLinkId:string;endpoints:{sourceNodeId:string;adapter:number;port:number}[]}[]};
}
export type LabSessionStatus='PENDING'|'IN_PROGRESS'|'COMPLETED'|'FAILED'|'UNAVAILABLE'|'CLOSED';
export interface LabSessionArtifact {id:string;taskId?:string;kind:'NOTE'|'OUTPUT_REFERENCE'|'EVIDENCE_REFERENCE';content:string;}
export interface LabSessionRecord {id:string;requestId?:string;relationBasis?:{domain:string;objectId:string;revisionId:string;digest:string}[];definitionSnapshot?:LabDefinition;createdAt?:string;updatedAt?:string;labRef:{id:string;revision:string};scenarioRef?:{id:string;revision:string};enterpriseRef?:{id:string;revision:string};status:LabSessionStatus;taskStates:Record<string,{status:Exclude<LabSessionStatus,'CLOSED'>;evidence?:string}>;artifacts:LabSessionArtifact[];provenance:'LOCAL_USER_RECORDED_NOT_RUN_EXECUTION';}
export interface PortableNativeLabSource {
  manifestDigest:string;
  source:{runId:string;definitionId:string;definitionRevision:string;definitionDigest:string};
  links:{sourceLinkId:string;endpoints:{nodeId:string;portId:string}[]}[];
}
export interface LabDefinition {id:string;revision:string;title?:string;purpose?:string;digest?:string;requiredTools?:{id:string;name?:string;revision?:string;simulated?:boolean}[];environment?:LabEnvironment;tasks:LabTask[];dependencies?:LabEdge[];knowledgeLinks?:{id:string;revision?:string}[];expectedSignals?:string[];resultSchema?:Record<string,unknown>;completion?:string;safety?:Record<string,unknown>;gns3Source?:GNS3LabSource;portableNative?:PortableNativeLabSource;}
interface LabExecutionContext {tools?:Record<string,{revision?:string}>;environmentBinding?:LabEnvironment;executionContext?:string;scenarioRef?:{id:string;revision:string};}
interface LabOperation {expectedVersion?:number;route?:string;op?:string;task?:Partial<LabTask>;taskId?:string;edge?:Partial<LabEdge>;edgeId?:string;patch?:Partial<LabTask>&Partial<LabEdge>;gns3Source?:GNS3LabSource;}
const clone=<T>(value:T):T=>value==null?value:structuredClone(value);
const freeze=<T>(value:T):T=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};
const uniq=list=>new Set(list).size===list.length;
const revisionAfter=value=>{const n=Number(value);return Number.isFinite(n)&&String(n)===String(value).trim()?String(n+1):`${String(value||'0')}.1`};
const EDGE_TYPES=new Set(['depends','success','failure','conditional','optional','branch']);
const SESSION_STATES=new Set(['PENDING','IN_PROGRESS','COMPLETED','FAILED','UNAVAILABLE','CLOSED']);
const key=(value:unknown)=>typeof value==='string'&&value.trim().length>0&&value===value.trim()&&value.length<=120;
const exactRef=(r:any)=>!!r&&key(r.id)&&key(r.revision);
const terminal=new Set(['COMPLETED','FAILED','UNAVAILABLE','CLOSED']);
const evidenceRequired=new Set(['COMPLETED','FAILED','UNAVAILABLE']);
const assertSession=(session:LabSessionRecord,knownLabs:LabDefinition[])=>{
 if(!session||!key(session.id)||!exactRef(session.labRef)||!(session.definitionSnapshot||knownLabs.find(x=>x.id===session.labRef.id&&x.revision===session.labRef.revision))||!SESSION_STATES.has(session.status)||session.provenance!=='LOCAL_USER_RECORDED_NOT_RUN_EXECUTION'||!session.taskStates||typeof session.taskStates!=='object'||Array.isArray(session.taskStates)||!Array.isArray(session.artifacts))throw Error('LAB_SESSION_RECOVERY_INVALID');
 const exactLab=session.definitionSnapshot||knownLabs.find(x=>x.id===session.labRef.id&&x.revision===session.labRef.revision);
 if(!exactLab||exactLab.id!==session.labRef.id||exactLab.revision!==session.labRef.revision||!Array.isArray(exactLab.tasks)||new Set(exactLab.tasks.map(t=>t.id)).size!==exactLab.tasks.length||exactLab.tasks.some(t=>!key(t.id))||(session.requestId!==undefined&&!key(session.requestId)))throw Error('LAB_SESSION_SOURCE_SNAPSHOT_INVALID');
 const taskIds=new Set((exactLab?.tasks||[]).map(x=>x.id));
 if(Object.keys(session.taskStates).some(id=>!taskIds.has(id)))throw Error('LAB_SESSION_TASK_RECOVERY_REF_INVALID');
 if(session.scenarioRef&&!exactRef(session.scenarioRef))throw Error('LAB_SESSION_SCENARIO_REF_INVALID');
 if(session.enterpriseRef&&!exactRef(session.enterpriseRef))throw Error('LAB_SESSION_ENTERPRISE_REF_INVALID');
 // Recovery must preserve invariants enforced by createSessionFromOwners/transitionSession.
 // Local evidence is not a Run result, but a corrupted snapshot must never upgrade a session.
 const refs=[['scenarios',session.scenarioRef],['enterprise',session.enterpriseRef]].filter(([,ref])=>!!ref);
 const basis=session.relationBasis??[];
 if(!Array.isArray(basis)||basis.length!==refs.length||new Set(basis.map((x:any)=>x?.domain)).size!==basis.length||refs.some(([domain,ref])=>!basis.some((x:any)=>x?.domain===domain&&x.objectId===(ref as any).id&&x.revisionId===(ref as any).revision&&typeof x.digest==='string'&&x.digest.trim().length>0)))throw Error('LAB_SESSION_RELATION_BASIS_INVALID');
 if(session.status==='PENDING'&&Object.keys(session.taskStates).length)throw Error('LAB_SESSION_PENDING_WITH_TASK_STATES');
 if(session.status==='COMPLETED'){
   const required=exactLab.tasks.filter((t:any)=>!/^optional$/i.test(t.completion||''));
   if(required.some((t:any)=>session.taskStates[t.id]?.status!=='COMPLETED'))throw Error('LAB_SESSION_RECOVERY_REQUIRED_TASKS_INCOMPLETE');
 }
 if(session.artifacts.some((a,i)=>!key(a.id)||!['NOTE','OUTPUT_REFERENCE','EVIDENCE_REFERENCE'].includes(a.kind)||typeof a.content!=='string'||session.artifacts.some((b,j)=>i!==j&&a.id===b.id)||(a.taskId&&!taskIds.has(a.taskId))))throw Error('LAB_SESSION_ARTIFACT_INVALID');
 for(const state of Object.values(session.taskStates)){if(!state||!SESSION_STATES.has(state.status)||(evidenceRequired.has(state.status)&&!String(state.evidence||'').trim()))throw Error('LAB_SESSION_TASK_STATE_INVALID')}
};

/**
 * VISUAL_REAUDIT DEF-LAB-1 (V4): the live route composed `new W03LabDomain()` with an empty
 * definition, so the lab **non-linear task graph identity** had nothing to render.
 *
 * Representative Lab definition already described by the CURRENT_FINAL_REFERENCE
 * (`Cybersecurity Lab Task Graph Dashboard(2).png`, `09f9d53b`): five tasks where task 3 fans
 * out to a required successor and an optional branch, which is what makes the graph non-linear.
 * DRAFT authoring definition owned by this domain — not a Run instance, not provider truth.
 */
const REPRESENTATIVE_LAB_DEFINITION=Object.freeze({
  id:'LAB-SQLI-01',revision:'2',title:'SQL Injection Fundamentals',
  purpose:'Practice detecting and exploiting a simulated vulnerable web-input flow and interpreting resulting signals.',
  requiredTools:[
    {id:'tool-browser',name:'Browser',revision:'1'},
    {id:'tool-request-inspector',name:'Request Inspector',revision:'1'}
  ],
  environment:{capabilities:['SIM_NET','WEB_TIER']},
  tasks:[
    {id:'TASK-1',title:'Discover Input Surface',nodeType:'objective',validation:'Injection-condition rule',expectedSignal:'Reachable input points enumerated.',description:'Identify reachable input points.',objectiveType:'State confirmation',requiredCapability:'HTTP interaction',toolRefs:['tool-browser'],completion:'Required'},
    {id:'TASK-2',title:'Test Input Behavior',nodeType:'action',validation:'Injection-condition rule',expectedSignal:'Application responses recorded.',description:'Probe and observe application responses.',objectiveType:'Behavior probe',requiredCapability:'HTTP interaction',toolRefs:['tool-browser','tool-request-inspector'],completion:'Required'},
    {id:'TASK-3',title:'Confirm Injection Condition',nodeType:'check',validation:'Injection-condition rule',expectedSignal:'Vulnerable response behavior observed.',description:'Determine if input manipulation is accepted.',objectiveType:'Condition check',requiredCapability:'Response interpretation',toolRefs:['tool-request-inspector'],completion:'Required'},
    {id:'TASK-4',title:'Inspect Simulated Database Effect',nodeType:'action',validation:'Injection-condition rule',expectedSignal:'Expected change observed in simulated data.',description:'Verify expected changes in simulated data.',objectiveType:'Effect inspection',requiredCapability:'Simulated data access',toolRefs:['tool-request-inspector'],completion:'Required'},
    {id:'TASK-5',title:'Interpret Generated Signals',nodeType:'interpret',validation:'Injection-condition rule',expectedSignal:'Logs and outputs explain the behavior.',description:'Analyze logs and outputs to explain behavior.',objectiveType:'Interpretation',requiredCapability:'Telemetry reading',toolRefs:['tool-browser'],completion:'Optional'}
  ],
  dependencies:[
    {id:'EDGE-1',from:'TASK-1',to:'TASK-2',type:'depends',label:'Linear Dependency'},
    {id:'EDGE-2',from:'TASK-2',to:'TASK-3',type:'depends',label:'Linear Dependency'},
    {id:'EDGE-3',from:'TASK-3',to:'TASK-4',type:'depends',label:'Linear Dependency'},
    {id:'EDGE-4',from:'TASK-3',to:'TASK-5',type:'optional',label:'Optional Branch',condition:'Optional when generated signals are already explained'}
  ]
});

/** Lab definition truth only. Structured/Spatial mechanics remain shared Foundation owners. */
export class W03LabDomain {
  private nativeReadiness?:{scope:string;facts:Map<string,ApplianceReadiness>};
  private nativeReadinessRequest=0;
 workingStateId='current';
 creationPosition:((id:string)=>any)|null=null;
 spatialPresentation:SpatialWorkingPresentation={};
 setSpatialPlacement(scope:string,frame:SpatialPlacement){return storeSpatialPlacement(this,scope,frame);}

 owner:string;definition:LabDefinition;persistence:DomainWorkingStateClient;version:number;lifecycle:string;selection:{kind:string;id:string};publishedRevisions:LabDefinition[];sourceLineage:{id:string;revision:string;digest:string;lifecycle:string};receipts:{owner:string;action:string;version:number;lifecycle:string;[key:string]:any}[];lastSavedVersion:number;storageState:string;catalog:any[];sessions:LabSessionRecord[];activeSessionId:string|null;

  private relationReadbacks=new Map<string,any>();
  pendingPublication:any=null;publicationIdentity:any=null;publicationPending=false;publicationVerified=false;workingPersistenceBinding:any=null;
  constructor({definition=REPRESENTATIVE_LAB_DEFINITION,persistence=null,status='DRAFT'}:{definition?:LabDefinition;persistence?:DomainWorkingStateClient;status?:string}={}){this.owner='W03LabDomain';this.definition=clone(definition);this.persistence=persistence;this.version=1;this.lifecycle=status;this.selection=null;this.publishedRevisions=[];this.sourceLineage=null;this.receipts=[];this.catalog=[];this.sessions=[];this.activeSessionId=null}
  workingState(){return freeze({schema:'cep.labs.working.v1',domain:'labs',spatialPresentation:clone(this.spatialPresentation),externalAuthority:false,definition:clone(this.definition),version:clone(this.version),lifecycle:clone(this.lifecycle),selection:clone(this.selection),sourceLineage:clone(this.sourceLineage),publishedRevisions:clone(this.publishedRevisions),pendingPublication:clone(this.pendingPublication),publicationIdentity:clone(this.publicationIdentity),receipts:clone(this.receipts),catalog:clone(this.catalog),sessions:clone(this.sessions),activeSessionId:this.activeSessionId})}
  restoreWorkingState(payload){
    const spatialPresentation=admitSpatialWorkingPresentation(payload?.spatialPresentation);
    if(payload?.schema!=='cep.labs.working.v1'||payload.domain!=='labs'||payload.externalAuthority!==false||!payload.definition?.id||!payload.definition?.revision||!Number.isSafeInteger(payload.version)||payload.version<1||!['DRAFT','DIRTY','PUBLISHED'].includes(payload.lifecycle)||!Array.isArray(payload.publishedRevisions))throw Error('LABS_WORKING_STATE_INVALID');
    if(!Array.isArray(payload.definition.tasks))throw Error('LABS_WORKING_STRUCTURE_REQUIRED');
    const catalog=payload.catalog??[],sessions=payload.sessions??[];
    if(!Array.isArray(catalog)||!Array.isArray(sessions)||catalog.some(x=>!x||!exactRef(x.definition)||!Array.isArray(x.definition.tasks)||!['DRAFT','DIRTY','PUBLISHED'].includes(x.lifecycle)||!Number.isSafeInteger(x.version)||x.version<1)||catalog.some(x=>x.definition.id===payload.definition.id)||new Set(catalog.map(x=>x.definition.id)).size!==catalog.length||new Set(sessions.map(x=>x.id)).size!==sessions.length)throw Error('LAB_CATALOG_RECOVERY_INVALID');
    const known=[payload.definition,...catalog.map(x=>x.definition),...(payload.publishedRevisions||[]),...catalog.flatMap(x=>x.publishedRevisions||[])];
    for(const session of sessions)assertSession(session,known);
    if(payload.activeSessionId!=null&&!sessions.some(x=>x.id===payload.activeSessionId))throw Error('LAB_SESSION_SELECTION_INVALID');
    for(const key of ['definition', 'version', 'lifecycle', 'selection', 'sourceLineage', 'publishedRevisions', 'pendingPublication', 'publicationIdentity', 'receipts'])this[key]=clone(payload[key]);
    this.catalog=clone(catalog);this.sessions=clone(sessions);this.activeSessionId=payload.activeSessionId??null;this.spatialPresentation=spatialPresentation;this.publicationVerified=false;this.lastSavedVersion=this.version;this.storageState='saved';clearStructuralRemovalHistory(this);return this.snapshot();
  }
  async restoreDraft(stateId='current'){if(!this.persistence)throw Error('WORKING_STATE_STORAGE_UNAVAILABLE');const receipt=await this.persistence.readWorking(stateId,{emptySnapshot:()=>this.workingState()});if(receipt.payload){this.restoreWorkingState(receipt.payload);if(this.lifecycle==='PUBLISHED'){try{await verifyW03Publication(this,receipt.payload);this.publicationVerified=true;}catch(error){this.lifecycle='DIRTY';this.storageState='publication-unverified';throw error;}}if(receipt.restoredFrom!=='EXPLICIT_WORKING_STATE')this.storageState='draft-stored';}return receipt;}
  saveDraft(stateId=this.workingStateId){return saveW03Working(this,stateId);}
  snapshot(){return freeze({owner:this.owner,version:this.version,status:this.lifecycle,lifecycle:this.lifecycle,selection:clone(this.selection),sourceLineage:clone(this.sourceLineage),definition:clone(this.definition),publishedRevisions:clone(this.publishedRevisions.map(x=>({id:x.id,revision:x.revision,digest:x.digest||null}))),catalog:clone(this.catalogProjection()),sessions:clone(this.sessionProjection()),persistence:this.persistence?{status:this.storageState||'unsaved',lastSavedVersion:this.lastSavedVersion||null}:{status:'UNAVAILABLE',reason:'Shared persistence not bound in this composition.'}})}
  /** Durable collection of Lab authoring objects; never a Run registry or external provider. */
  catalogProjection(){return [{id:this.definition.id,revision:this.definition.revision,title:this.definition.title||this.definition.id,lifecycle:this.lifecycle,active:true},...this.catalog.map(x=>({id:x.definition.id,revision:x.definition.revision,title:x.definition.title||x.definition.id,lifecycle:x.lifecycle,active:false}))]}
  _stashActive(){return {definition:clone(this.definition),version:this.version,lifecycle:this.lifecycle,selection:clone(this.selection),publishedRevisions:clone(this.publishedRevisions),sourceLineage:clone(this.sourceLineage),pendingPublication:clone(this.pendingPublication),publicationIdentity:clone(this.publicationIdentity),receipts:clone(this.receipts)}}
  createDefinition({id,title='Untitled Lab'}:{id:string;title?:string}){
    if(!key(id)||!String(title).trim())throw Error('LAB_DEFINITION_ID_TITLE_REQUIRED');
    if(this.catalogProjection().some(x=>x.id===id))throw Error('LAB_DEFINITION_DUPLICATE');
    if(this.pendingPublication||this.publicationPending)throw Error('W03_PUBLICATION_PENDING');
    this.catalog.push(this._stashActive());
    this.definition={id,revision:'1',title,requiredTools:[],environment:{capabilities:[]},tasks:[],dependencies:[]};
    this.version=1;this.lifecycle='DRAFT';this.selection=null;this.publishedRevisions=[];this.sourceLineage=null;this.pendingPublication=null;this.publicationIdentity=null;this.publicationVerified=false;this.activeSessionId=null;this.receipts=[];
    return {ok:true,definition:clone(this.definition),catalog:this.catalogProjection(),storage:'WORKING_MEMORY_NOT_SAVED'};
  }
  async openDefinition({id}:{id:string}){
    if(id===this.definition.id)return {ok:true,unchanged:true,catalog:this.catalogProjection()};
    if(this.pendingPublication||this.publicationPending)throw Error('W03_PUBLICATION_PENDING');
    const idx=this.catalog.findIndex(x=>x.definition.id===id);
    if(idx<0)throw Error('LAB_DEFINITION_NOT_FOUND');
    const next=this.catalog.splice(idx,1)[0];this.catalog.push(this._stashActive());
    for(const prop of ['definition','version','lifecycle','selection','publishedRevisions','sourceLineage','pendingPublication','publicationIdentity','receipts'])this[prop]=clone(next[prop]);
    this.activeSessionId=null;this.publicationVerified=false;
    if(this.lifecycle==='PUBLISHED'){
      try{await verifyW03Publication(this,this.workingState());this.publicationVerified=true}
      catch(error){this.storageState='publication-unverified';return {ok:false,code:'LAB_PUBLICATION_READBACK_FAILED',error:String(error?.message||error),catalog:this.catalogProjection()}}
    }
    return {ok:true,catalog:this.catalogProjection(),storage:'WORKING_MEMORY_NOT_SAVED'};
  }
  /** Lab sessions record author observations; they do not allocate, start, or seal Runs. */
  sessionProjection(){return {activeSessionId:this.activeSessionId,items:this.sessions.filter(s=>s.labRef.id===this.definition.id).map(s=>({id:s.id,labRef:clone(s.labRef),status:s.status,taskCount:Object.keys(s.taskStates).length,artifactCount:s.artifacts.length,provenance:s.provenance,active:s.id===this.activeSessionId}))}}
  createSession({id,requestId=null,labRef=null,scenarioRef=null,enterpriseRef=null}:{id:string;requestId?:string;labRef?:{id:string;revision:string};scenarioRef?:{id:string;revision:string};enterpriseRef?:{id:string;revision:string}}){
    if(!key(id))throw Error('LAB_SESSION_ID_REQUIRED');
    if(requestId!==null){if(!key(requestId))throw Error('LAB_SESSION_REQUEST_ID_INVALID');const prior=this.sessions.find(x=>x.requestId===requestId);if(prior){const target=labRef||{id:this.definition.id,revision:this.definition.revision};if(prior.id!==id||JSON.stringify(prior.labRef)!==JSON.stringify(target)||JSON.stringify(prior.scenarioRef||null)!==JSON.stringify(scenarioRef)||JSON.stringify(prior.enterpriseRef||null)!==JSON.stringify(enterpriseRef))throw Error('LAB_SESSION_IDEMPOTENCY_CONFLICT');return {ok:true,session:clone(prior),idempotentReplay:true,runCreated:false,providerVerified:false,storage:'WORKING_MEMORY_NOT_SAVED'};}}
    if(this.sessions.some(x=>x.id===id))throw Error('LAB_SESSION_DUPLICATE');
    const ref=labRef||{id:this.definition.id,revision:this.definition.revision};
    if(!exactRef(ref)||ref.id!==this.definition.id||ref.revision!==this.definition.revision)throw Error('LAB_SESSION_LAB_REF_MISMATCH');
    if(scenarioRef&&!exactRef(scenarioRef))throw Error('LAB_SESSION_SCENARIO_REF_INVALID');
    if(enterpriseRef&&!exactRef(enterpriseRef))throw Error('LAB_SESSION_ENTERPRISE_REF_INVALID');
    const relationBasis=[];for(const [domain,foreign] of [['scenarios',scenarioRef],['enterprise',enterpriseRef]] as const){if(!foreign)continue;const receipt=this.relationReadbacks.get(JSON.stringify([domain,foreign]));if(receipt?.ok!==true||receipt.found!==true||receipt.immutable!==true||receipt.objectId!==foreign.id||receipt.revisionId!==foreign.revision||typeof receipt.definitionDigest!=='string')throw Error('LAB_SESSION_RELATION_READBACK_REQUIRED');relationBasis.push({domain,objectId:foreign.id,revisionId:foreign.revision,digest:receipt.definitionDigest});} 
    const createdAt=new Date().toISOString();
    const item:LabSessionRecord={id,...(requestId?{requestId}:{}),relationBasis,definitionSnapshot:clone(this.definition),createdAt,updatedAt:createdAt,labRef:clone(ref),...(scenarioRef?{scenarioRef:clone(scenarioRef)}:{}),...(enterpriseRef?{enterpriseRef:clone(enterpriseRef)}:{}),status:'PENDING',taskStates:{},artifacts:[],provenance:'LOCAL_USER_RECORDED_NOT_RUN_EXECUTION'};
    this.sessions.push(item);this.activeSessionId=id;return {ok:true,session:clone(item),runCreated:false,providerVerified:false,storage:'WORKING_MEMORY_NOT_SAVED'};
  }
  /** Resolve immutable related definitions through the existing internal publication owner. */
  async createSessionFromOwners(input:any){
    if((input.scenarioRef||input.enterpriseRef)&&!this.persistence?.client)throw Error('LAB_SESSION_RELATION_READBACK_REQUIRED');
    const pins=clone(input);
    for(const [domain,ref] of [['scenarios',pins.scenarioRef],['enterprise',pins.enterpriseRef]] as const){
      if(!ref)continue;if(!exactRef(ref))throw Error('LAB_SESSION_RELATION_READBACK_REQUIRED');
      const receipt=await new DomainWorkingStateClient(domain,this.persistence.client).readPublished({objectId:ref.id,revisionId:ref.revision});
      if(receipt?.ok!==true||receipt.found!==true||receipt.immutable!==true||receipt.domain!==domain||receipt.objectId!==ref.id||receipt.revisionId!==ref.revision||!receipt.definitionDigest)throw Error('LAB_SESSION_RELATION_READBACK_REQUIRED');
      this.relationReadbacks.set(JSON.stringify([domain,ref]),clone(receipt));
    }
    if(pins.labRef&&(pins.labRef.id!==this.definition.id||pins.labRef.revision!==this.definition.revision))throw Error('LAB_SESSION_LAB_REF_MISMATCH');
    return this.createSession(pins);
  }
  selectSession({id}:{id:string|null}){if(id!==null&&!this.sessions.some(s=>s.id===id&&s.labRef.id===this.definition.id))throw Error('LAB_SESSION_NOT_FOUND_FOR_DEFINITION');this.activeSessionId=id;return this.sessionProjection()}
  _session(id:string){const found=this.sessions.find(x=>x.id===id);if(!found||found.labRef.id!==this.definition.id)throw Error('LAB_SESSION_NOT_FOUND_FOR_DEFINITION');return found}
  recordTask({sessionId,taskId,status,evidence=''}:{sessionId:string;taskId:string;status:LabSessionStatus;evidence?:string}){
    const s=this._session(sessionId);
    if(s.status==='CLOSED'||terminal.has(s.status))throw Error('LAB_SESSION_TERMINAL');
    if(!(s.definitionSnapshot||this.definition).tasks.some(t=>t.id===taskId))throw Error('LAB_SESSION_TASK_REF_MISMATCH');
    if(!SESSION_STATES.has(status)||status==='CLOSED')throw Error('LAB_TASK_STATE_INVALID');
    if(evidenceRequired.has(status)&&!String(evidence).trim())throw Error('LAB_TASK_EVIDENCE_REQUIRED');
    if(terminal.has(s.taskStates[taskId]?.status))throw Error('LAB_TASK_TERMINAL');
    s.taskStates[taskId]={status,evidence:String(evidence)};s.updatedAt=new Date().toISOString();
    if(s.status==='PENDING')s.status='IN_PROGRESS';
    return {ok:true,session:clone(s),providerVerified:false,runCreated:false};
  }
  transitionSession({id,status,evidence=''}:{id:string;status:LabSessionStatus;evidence?:string}){
    const s=this._session(id);
    if(terminal.has(s.status)||!SESSION_STATES.has(status)||status==='PENDING')throw Error('LAB_SESSION_TRANSITION_INVALID');
    if(evidenceRequired.has(status)&&!String(evidence).trim())throw Error('LAB_SESSION_EVIDENCE_REQUIRED');
    if(status==='COMPLETED'){
      const required=(s.definitionSnapshot||this.definition).tasks.filter(t=>!/^optional$/i.test(t.completion||''));
      if(required.some(t=>s.taskStates[t.id]?.status!=='COMPLETED'))throw Error('LAB_SESSION_REQUIRED_TASKS_INCOMPLETE');
    }
    s.status=status;s.updatedAt=new Date().toISOString();
    if(evidence){let n=1;while(s.artifacts.some(a=>a.id===`SESSION-STATUS-${n}`))n++;s.artifacts.push({id:`SESSION-STATUS-${n}`,kind:'NOTE',content:String(evidence)})};
    return {ok:true,session:clone(s),providerVerified:false,runCreated:false};
  }
  appendArtifact({sessionId,artifact}:{sessionId:string;artifact:LabSessionArtifact}){
    const s=this._session(sessionId);
    if(terminal.has(s.status))throw Error('LAB_SESSION_TERMINAL');
    if(!artifact||!key(artifact.id)||s.artifacts.some(x=>x.id===artifact.id)||!['NOTE','OUTPUT_REFERENCE','EVIDENCE_REFERENCE'].includes(artifact.kind)||typeof artifact.content!=='string'||(artifact.taskId&&!(s.definitionSnapshot||this.definition).tasks.some(t=>t.id===artifact.taskId)))throw Error('LAB_SESSION_ARTIFACT_INVALID');
    s.artifacts.push(clone(artifact));s.updatedAt=new Date().toISOString();return {ok:true,session:clone(s),providerVerified:false};
  }
  _assertMutable(){if(this.pendingPublication||this.publicationPending)throw Error('W03_PUBLICATION_PENDING');if(this.lifecycle==='PUBLISHED')throw Error('LAB_PUBLISHED_REVISION_IMMUTABLE')}
  _receipt(action:string,detail:Record<string,unknown>={}){const receipt=freeze({owner:this.owner,action,version:this.version,lifecycle:this.lifecycle,...clone(detail)});this.receipts.push(receipt);return receipt}
  _edges(){return (this.definition.dependencies||[]).map((edge,index)=>({id:edge.id||`EDGE-${index+1}`,type:EDGE_TYPES.has(edge.type)?edge.type:'depends',...clone(edge)}))}
  graphProjection(){return freeze({owner:this.owner,identity:{id:this.definition.id,revision:this.definition.revision},lifecycle:this.lifecycle,title:this.definition.title||'',purpose:this.definition.purpose||'',tasks:clone(this.definition.tasks||[]),edges:this._edges(),environment:clone(this.definition.environment||{}),requiredTools:clone(this.definition.requiredTools||[]),catalog:this.catalogProjection(),sessions:this.sessionProjection(),selection:this.selectionContext(),sharedOwnerRequirements:['StructuredSurfaceHost','SpatialInteractionKernel','RelationInteractionOwner']})}
  selectionContext(){if(!this.selection)return freeze({kind:'lab',id:this.definition.id,title:this.definition.title||'',editable:this.lifecycle!=='PUBLISHED'});if(this.selection.kind==='edge'){const edge=this._edges().find(x=>x.id===this.selection.id);return freeze(edge?{kind:'branch',id:edge.id,title:edge.label||edge.condition||edge.type,editable:this.lifecycle!=='PUBLISHED',object:clone(edge)}:{kind:'missing',id:this.selection.id,editable:false})}const task=(this.definition.tasks||[]).find(x=>x.id===this.selection.id);return freeze(task?{kind:'task',id:task.id,title:task.title||task.id,editable:this.lifecycle!=='PUBLISHED',object:clone(task)}:{kind:'missing',id:this.selection.id,editable:false})}
  select(selection:{kind:string;id:string}=null){this.selection=selection?clone(selection):null;return this.selectionContext()}
  _applyOperation(operation:LabOperation){
    const op=operation?.op;if(!op)throw Error('LAB_AUTHOR_OPERATION_REQUIRED');let tasks=clone(this.definition.tasks||[]),dependencies=clone(this.definition.dependencies||[]);
    if(op==='updateGns3Source'){
      const source=operation.gns3Source;
      if(!/^[a-f0-9]{64}$/.test(source?.revision)||!source?.file||!source?.project?.projectId||
          this.definition.gns3Source?.project.projectId!==source.project.projectId||
          !Array.isArray(source.project.nodes)||!Array.isArray(source.project.links))throw Error('GNS3_LAB_IMPORT_IDENTITY_CONFLICT');
      this.definition={...this.definition,gns3Source:clone(source)};return;
    }
    if(op==='addTask'){const task=clone(operation.task||{});if(!validSpatialAppearance(task))throw Error('LAB_APPEARANCE_INVALID');assertAuthoredExecutionRole('labs',task);if(!key(task.id))throw Error('LAB_TASK_ID_REQUIRED');if(tasks.some(x=>x.id===task.id))throw Error('LAB_TASK_ID_DUPLICATE');tasks.push({...task,id:String(task.id),title:task.title||'New task',nodeType:task.nodeType||'action',validation:task.validation||'UNBOUND',expectedSignal:task.expectedSignal||'',toolRefs:clone(task.toolRefs||[])});this.definition={...this.definition,tasks};return}
    if(op==='updateTask'){if(!validSpatialAppearance(operation.patch))throw Error('LAB_APPEARANCE_INVALID');const i=tasks.findIndex(x=>x.id===operation.taskId);if(i<0)throw Error('LAB_TASK_NOT_FOUND');const next={...tasks[i],...clone(operation.patch||{}),id:tasks[i].id};assertAuthoredExecutionRole('labs',next);tasks[i]=next;this.definition={...this.definition,tasks};return}
    if(op==='removeTask'){const i=tasks.findIndex(x=>x.id===operation.taskId);if(i<0)throw Error('LAB_TASK_NOT_FOUND');tasks.splice(i,1);dependencies=dependencies.filter(x=>x.from!==operation.taskId&&x.to!==operation.taskId);this.definition={...this.definition,tasks,dependencies};return}
    if(op==='connect'){const edge=clone(operation.edge||{});if(!edge.from||!edge.to||edge.from===edge.to)throw Error('LAB_EDGE_ENDPOINTS_INVALID');if(!tasks.some(x=>x.id===edge.from)||!tasks.some(x=>x.id===edge.to))throw Error('LAB_EDGE_ENDPOINT_UNKNOWN');if(dependencies.some(x=>x.from===edge.from&&x.to===edge.to))throw Error('LAB_EDGE_DUPLICATE');if(edge.type&&!EDGE_TYPES.has(edge.type))throw Error('LAB_EDGE_TYPE_INVALID');const type=edge.type||'depends';dependencies.push({id:edge.id||`EDGE-${dependencies.length+1}`,from:edge.from,to:edge.to,type,label:edge.label||'',condition:edge.condition||''});this.definition={...this.definition,dependencies};return}
    if(op==='updateEdge'){const edges=this._edges(),match=edges.find(x=>x.id===operation.edgeId);if(!match)throw Error('LAB_EDGE_NOT_FOUND');const index=edges.findIndex(x=>x.id===operation.edgeId),patch=clone(operation.patch||{});if(Object.keys(patch).some(key=>!['from','to','type','label','condition'].includes(key)))throw Error('LAB_EDGE_PATCH_FIELDS_INVALID');const next={...dependencies[index],...patch,id:dependencies[index].id||match.id};if(!next.from||!next.to||next.from===next.to||!tasks.some(task=>task.id===next.from)||!tasks.some(task=>task.id===next.to))throw Error('LAB_EDGE_ENDPOINTS_INVALID');if(next.type&&!EDGE_TYPES.has(next.type))throw Error('LAB_EDGE_TYPE_INVALID');if(edges.some((edge,i)=>i!==index&&edge.from===next.from&&edge.to===next.to))throw Error('LAB_EDGE_DUPLICATE');dependencies[index]=next;this.definition={...this.definition,dependencies};return}
    if(op==='removeEdge'){const edges=this._edges(),index=edges.findIndex(x=>x.id===operation.edgeId);if(index<0)throw Error('LAB_EDGE_NOT_FOUND');dependencies.splice(index,1);this.definition={...this.definition,dependencies};return}
    throw Error('LAB_AUTHOR_OPERATION_UNKNOWN:'+op);
  }
  #selectionFragments=new WeakSet();
  #selectionFragmentsConsumedMoves=new WeakSet();
  #admitSelectionTargets({refs=[],frame,scopeId,expectedVersion,allowEmpty=false}:LabSelectionInput={}){
    this._assertMutable();
    if(this.storageState==='unavailable')throw Error('SOURCE_HYDRATION_REQUIRED');
    if(scopeId!==this.definition.id||expectedVersion!==this.version)throw Error('STALE_LAB_VERSION');
    if(!Array.isArray(refs)||!allowEmpty&&!refs.length||!frame||!frame.positions)throw Error('LAB_SELECTION_REQUIRED');
    const tasks=this.definition.tasks,taskIds=new Set(tasks.map(t=>t.id)),edges=(this.definition.dependencies||[]).map((e,i)=>({...e,id:e.id||'EDGE-'+(i+1)}));
    const edgeIds=new Set(edges.map(e=>e.id)),groups=frame.collections||[],groupIds=new Set(groups.map(g=>g.id));
    if(taskIds.size!==tasks.length||edgeIds.size!==edges.length||groupIds.size!==groups.length)throw Error('LAB_SELECTION_ID_AMBIGUOUS');
    const admitted=admitSpatialWorkingPresentation({[scopeId]:frame})[scopeId];
    if(Object.keys(admitted.positions).length!==taskIds.size||Object.keys(admitted.positions).some(id=>!taskIds.has(id)))throw Error('LAB_SELECTION_PLACEMENT_STALE');
    const selectedTasks=new Set(),selectedEdges=new Set(),selectedGroups=new Set(),seen=new Set();
    for(const ref of refs){
      const token=JSON.stringify([ref?.kind,ref?.id]);if(seen.has(token))throw Error('LAB_SELECTION_DUPLICATE');seen.add(token);
      if(ref.kind==='node'&&taskIds.has(ref.id))selectedTasks.add(ref.id);
      else if(ref.kind==='edge'&&typeof ref.id==='string'&&ref.id.startsWith('edge:')&&edgeIds.has(ref.id.slice(5)))selectedEdges.add(ref.id.slice(5));
      else if(ref.kind==='collection'&&groupIds.has(ref.id))selectedGroups.add(ref.id);
      else throw Error('LAB_SELECTION_TARGET_STALE');
    }
    return {tasks,edges,groups,taskIds,edgeIds,groupIds,admitted,selectedTasks,selectedEdges,selectedGroups};
  }
  // Typed structural removal: all targets and resulting placement frames are admitted before mutation.
  previewSelectionRemoval(input){
    const {refs,withContents=false,scopeId,expectedVersion}=input;
    const {tasks,edges,groups,admitted,selectedTasks:removeTasks,selectedEdges:removeEdges,selectedGroups:removeGroups}=this.#admitSelectionTargets(input);
    if(withContents&&!removeGroups.size)throw Error('LAB_COLLECTION_SELECTION_REQUIRED');
    if(withContents)for(const group of groups)if(removeGroups.has(group.id))for(const id of group.nodeIds)removeTasks.add(id);
    // Same incident-dependency policy as removeTask; never remove unrelated edges.
    for(const edge of edges)if(removeTasks.has(edge.from)||removeTasks.has(edge.to))removeEdges.add(edge.id);
    const prune=(source,dropGroups=true)=>({...source,positions:Object.fromEntries(Object.entries(source.positions||{}).filter(([id])=>!removeTasks.has(id))),collections:(source.collections||[]).filter(g=>!dropGroups||!removeGroups.has(g.id)).map(g=>({...g,nodeIds:g.nodeIds.filter(id=>!removeTasks.has(id))}))});
    const facts=removeTasks.size>0||removeEdges.size>0;
    // A visual-only removal retains the existing placement undo path. Factual deletion
    // cannot restore orphaned members via an old presentation-only history frame.
    const current=prune(admitted),prior=this.spatialPresentation[scopeId];
    const basis=facts&&prior?{...this.spatialPresentation,[scopeId]:{...prune(prior),history:(prior.history||[]).map(f=>prune(f)),future:(prior.future||[]).map(f=>prune(f))}}:this.spatialPresentation;
    const scratch={spatialPresentation:basis};storeSpatialPlacement(scratch,scopeId,current);
    const spatialPresentation=admitSpatialWorkingPresentation(scratch.spatialPresentation);
    return {scopeId,expectedVersion,refs:clone(refs),taskIds:[...removeTasks],edgeIds:[...removeEdges],collectionIds:[...removeGroups],facts,spatialPresentation,tasks:tasks.filter(t=>!removeTasks.has(t.id)),dependencies:edges.filter(e=>!removeEdges.has(e.id))};
  }
  #removalState(frame=null){return captureRemovalState(this,this.definition.id,this.definition.revision,{definition:this.definition},frame);}
  removalHistoryAvailable(redo=false){return this.lifecycle!=='PUBLISHED'&&!this.pendingPublication&&!this.publicationPending&&this.storageState!=='unavailable'&&structuralRemovalAvailable(this,this.#removalState(),redo);}
  removalHistoryIds(redo=false){return this.removalHistoryAvailable(redo)?structuralRemovalIds(this,this.#removalState(),redo):[];}
  restoreRemoval(redo=false){
    this._assertMutable();if(!this.removalHistoryAvailable(redo))return {ok:false,code:'LAB_REMOVAL_HISTORY_STALE'};
    return restoreStructuralRemoval(this,this.#removalState(),redo,(facts,placement)=>{this.definition=facts.definition;this.spatialPresentation=placement;this.version++;this.lifecycle='DIRTY';this.storageState='unsaved';this.selection=null;this._receipt('labs.restoreRemoval',{historyKind:redo?'redo':'undo'});this.workingPersistenceBinding?.changed?.();});
  }
  removeSelection(input){
    const plan=this.previewSelectionRemoval(input),before=plan.facts?structuredClone(this.#removalState(input.frame)):null;
    if(plan.facts){this.definition={...this.definition,tasks:plan.tasks,dependencies:plan.dependencies};this.version++;this.lifecycle='DIRTY';this.storageState='unsaved';this.selection=null;this._receipt('labs.removeSelection',{taskIds:plan.taskIds,edgeIds:plan.edgeIds,collectionIds:plan.collectionIds});}
    this.spatialPresentation=plan.spatialPresentation;
    if(before)rememberStructuralRemoval(this,before,this.#removalState(),plan.taskIds);
    this.workingPersistenceBinding?.changed?.();
    return {ok:true,mutated:true,presentationOnly:!plan.facts,taskIds:plan.taskIds,edgeIds:plan.edgeIds,collectionIds:plan.collectionIds,version:this.version};
  }
  captureSelectionTransfer(input:LabSelectionInput){
    const {tasks,edges,groups,admitted,selectedTasks,selectedEdges,selectedGroups}=this.#admitSelectionTargets(input);
    const selectedCollections=groups.filter(g=>selectedGroups.has(g.id));
    for(const group of selectedCollections)for(const id of group.nodeIds)selectedTasks.add(id);
    const selected=tasks.filter(t=>selectedTasks.has(t.id));
    const fragment=freeze(clone({scopeId:this.definition.id,revision:this.definition.revision,version:this.version,refs:input.refs,tasks:selected,edges:edges.filter(e=>selectedEdges.has(e.id)||selectedTasks.has(e.from)&&selectedTasks.has(e.to)),collections:selectedCollections,positions:Object.fromEntries(selected.map(t=>[t.id,admitted.positions[t.id]]))}));
    this.#selectionFragments.add(fragment);return fragment;
  }
  transferSelection({fragment,intent,frame,scopeId,expectedVersion,destinationRefs=[],destinationPair=[],anchor}:LabTransferInput={}){
    if(!fragment||!this.#selectionFragments.has(fragment)||intent==='cut'&&this.#selectionFragmentsConsumedMoves.has(fragment)||!['copy','cut'].includes(intent)||fragment.scopeId!==scopeId||fragment.revision!==this.definition.revision)throw Error('LAB_CLIPBOARD_STALE_OR_UNAVAILABLE');
    const context=this.#admitSelectionTargets({refs:destinationRefs,frame,scopeId,expectedVersion,allowEmpty:true}),{tasks,edges,groups,admitted,taskIds}=context;
    const cut=intent==='cut',sourceIds=new Set(fragment.tasks.map(t=>t.id)),sourceGroups=new Set(fragment.collections.map(g=>g.id));
    if(cut){
      const live=this.captureSelectionTransfer({refs:fragment.refs,frame,scopeId,expectedVersion});
      if(JSON.stringify({...live,version:0})!==JSON.stringify({...fragment,version:0}))throw Error('LAB_CLIPBOARD_CUT_STALE');
    }
    const nextTasks=tasks.slice(),nextEdges=edges.slice(),nextGroups=clone(groups),positions=clone(admitted.positions),nodeMap=new Map(),edgeMap=new Map(),groupMap=new Map();
    const pairOnly=!sourceIds.size&&!sourceGroups.size;
    if(pairOnly){
      if(fragment.edges.length!==1||destinationRefs.length!==2||destinationRefs.some(r=>r.kind!=='node')||destinationPair.length!==2||new Set(destinationPair).size!==2||destinationPair.some(id=>!context.selectedTasks.has(id)))throw Error('LAB_CLIPBOARD_EDGE_DESTINATION_REQUIRED');
      const [from,to]=destinationPair,original=fragment.edges[0];if(!EDGE_TYPES.has(original.type||'depends'))throw Error('LAB_EDGE_TYPE_INVALID');
      if(!taskIds.has(from)||!taskIds.has(to)||edges.some(e=>e.from===from&&e.to===to&&(!cut||e.id!==original.id)))throw Error('LAB_EDGE_DUPLICATE');
      if(cut&&original.from===from&&original.to===to)throw Error('LAB_CLIPBOARD_NO_CHANGE');
      const id=cut?original.id:'LAB-EDGE-'+crypto.randomUUID(),edge={...clone(original),id,from,to};
      if(cut){const index=nextEdges.findIndex(e=>e.id===id);if(index<0)throw Error('LAB_CLIPBOARD_CUT_STALE');nextEdges[index]=edge;}else nextEdges.push(edge);
      edgeMap.set(original.id,id);
    }else{
      if(!anchor||![anchor.x,anchor.y].every(Number.isFinite))throw Error('LAB_CLIPBOARD_PLACEMENT_REQUIRED');
      const {dx,dy}=spatialPasteTranslation(Object.entries(fragment.positions).map(([id,p])=>({id,...p})),fragment.collections,anchor);
      if(![dx,dy].every(Number.isFinite)||cut&&dx===0&&dy===0)throw Error('LAB_CLIPBOARD_NO_CHANGE');
      for(const source of fragment.tasks){
        const id=cut?source.id:'local-labs-'+crypto.randomUUID();nodeMap.set(source.id,id);
        if(!cut){const copied={...clone(source),id};if(!validSpatialAppearance(copied))throw Error('LAB_APPEARANCE_INVALID');assertAuthoredExecutionRole('labs',copied);nextTasks.push(copied);}
        const point=fragment.positions[source.id];positions[id]={x:point.x+dx,y:point.y+dy};
      }
      for(const original of fragment.edges){
        if(!sourceIds.has(original.from)&&!sourceIds.has(original.to))throw Error('LAB_CLIPBOARD_EDGE_DESTINATION_REQUIRED');
        if(cut){edgeMap.set(original.id,original.id);continue;}
        const from=nodeMap.get(original.from)||original.from,to=nodeMap.get(original.to)||original.to,id='LAB-EDGE-'+crypto.randomUUID();
        if(from===to||!nextTasks.some(t=>t.id===from)||!nextTasks.some(t=>t.id===to)||nextEdges.some(e=>e.from===from&&e.to===to)||!EDGE_TYPES.has(original.type||'depends'))throw Error('LAB_CLIPBOARD_EDGE_TARGET_INVALID');
        nextEdges.push({...clone(original),id,from,to});edgeMap.set(original.id,id);
      }
      for(const source of fragment.collections){
        const id=cut?source.id:'spatial-collection-'+crypto.randomUUID(),copied={...clone(source),id,name:cut?source.name:source.name+' · copy',nodeIds:source.nodeIds.map(id=>nodeMap.get(id))};
        if(source.bounds)copied.bounds={...source.bounds,x:source.bounds.x+dx,y:source.bounds.y+dy};
        else if(!source.nodeIds.length)copied.bounds={x:anchor.x,y:anchor.y,width:240,height:140};
        if(cut){const index=nextGroups.findIndex(g=>g.id===id);if(index<0)throw Error('LAB_CLIPBOARD_CUT_STALE');nextGroups[index]=copied;}else nextGroups.push(copied);
        groupMap.set(source.id,id);
      }
    }
    const facts=pairOnly||!cut&&nodeMap.size>0;
    const nextFrame={...admitted,positions,collections:nextGroups},scratch={spatialPresentation:this.spatialPresentation};
    storeSpatialPlacement(scratch,scopeId,nextFrame);const nextPresentation=admitSpatialWorkingPresentation(scratch.spatialPresentation);
    const refs=fragment.refs.map(ref=>({kind:ref.kind,id:ref.kind==='node'?nodeMap.get(ref.id):ref.kind==='edge'?'edge:'+edgeMap.get(ref.id.slice(5)):groupMap.get(ref.id)}));
    if(refs.some(ref=>!ref.id||ref.id==='edge:undefined'))throw Error('LAB_CLIPBOARD_RESULT_INVALID');
    if(facts){this.definition={...this.definition,tasks:nextTasks,dependencies:nextEdges};this.version++;this.lifecycle='DIRTY';this.storageState='unsaved';this._receipt('labs.transferSelection',{intent,refs:clone(refs),nodeMap:Object.fromEntries(nodeMap),edgeMap:Object.fromEntries(edgeMap),collectionMap:Object.fromEntries(groupMap)});}
    this.spatialPresentation=nextPresentation;if(cut)this.#selectionFragmentsConsumedMoves.add(fragment);
    this.workingPersistenceBinding?.changed?.();
    return {ok:true,mutated:true,presentationOnly:!facts,refs,revealIds:[...nodeMap.values()],nodeMap:Object.fromEntries(nodeMap),edgeMap:Object.fromEntries(edgeMap),collectionMap:Object.fromEntries(groupMap),version:this.version};
  }
  relationshipHistory(){const done:any[]=[],undone:any[]=[];for(const receipt of this.receipts.filter(r=>r.action==='labs.relationship')){if(receipt.historyKind==='undo'){const frame=done.pop();if(frame)undone.push(frame);}else if(receipt.historyKind==='redo'){const frame=undone.pop();if(frame)done.push(frame);}else{done.push(receipt);undone.length=0;}}return {done,undone};}
  relationshipHistoryTarget(redo=false){
    const frame=this.relationshipHistory()[redo?'undone':'done'].at(-1);
    if(!frame||JSON.stringify(this.definition.dependencies)!==JSON.stringify(redo?frame.before:frame.after))return null;
    const taskIds=new Set(this.definition.tasks.map(task=>task.id)),target=redo?frame.after:frame.before;
    return Array.isArray(target)&&target.every(edge=>taskIds.has(edge.from)&&taskIds.has(edge.to))?target:null;
  }
  restoreRelationship(redo=false){this._assertMutable();const target=this.relationshipHistoryTarget(redo);if(!target)throw Error('LAB_RELATIONSHIP_HISTORY_STALE');this.author({dependencies:clone(target)});this.receipts.push({owner:this.owner,action:'labs.relationship',version:this.version,lifecycle:this.lifecycle,historyKind:redo?'redo':'undo'});return {ok:true,version:this.version};}
  author(patch:Partial<LabDefinition>&LabOperation={}){this._assertMutable();if(patch.expectedVersion!==undefined&&patch.expectedVersion!==this.version)throw Error('STALE_LAB_VERSION');const placement=patch.op==='addTask'?this.creationPosition?.(patch.task?.id):null;if(placement&&![placement.x,placement.y].every(Number.isFinite))throw Error('SPATIAL_CREATION_POSITION_INVALID');const relationshipBefore=['connect','updateEdge','removeEdge'].includes(patch?.op)?clone(this.definition.dependencies):null;if(patch?.op)this._applyOperation(patch);else{const allowed=['title','purpose','tasks','dependencies','requiredTools','environment','knowledgeLinks','expectedSignals','resultSchema','completion','safety'];const {expectedVersion,route,...fields}=patch;for(const key of Object.keys(fields))if(!allowed.includes(key))throw Error('LAB_FIELD_OUT_OF_SCOPE:'+key);this.definition={...this.definition,...clone(fields)}}this.version++;this.lifecycle='DIRTY';if(placement)recordSpatialCreation(this,this.definition.id,patch.task.id,placement);if(relationshipBefore)this.receipts.push({owner:this.owner,action:'labs.relationship',version:this.version,lifecycle:this.lifecycle,before:relationshipBefore,after:clone(this.definition.dependencies),historyKind:'apply'});return {receipt:this._receipt('labs.author',{operation:patch?.op||'patch'}),snapshot:this.snapshot()}}
  publish({digest=null,tools={},environmentBinding=null}:LabExecutionContext&{digest?:string}={}){if(this.pendingPublication)return commitW03Publication(this);if(this.lifecycle==='PUBLISHED'&&this.publicationVerified)return freeze({ok:true,mutated:false,snapshot:this.snapshot()});const validation=this.validate();if(!validation.ok)return freeze({ok:false,code:'LAB_VALIDATION_REQUIRED_BEFORE_PUBLISH',validation,mutated:false});const capabilityPreflight=this.capabilityPreflight({tools,environmentBinding});if(capabilityPreflight.status!=='READY')return freeze({ok:false,code:'LAB_PROVIDER_PREFLIGHT_REQUIRED_BEFORE_PUBLISH',capabilityPreflight,mutated:false});return commitW03Publication(this,{tools,environmentBinding});}
  revise({expectedVersion=this.version}={}){if(this.pendingPublication||this.publicationPending)throw Error('W03_PUBLICATION_PENDING');if(expectedVersion!==this.version)throw Error('STALE_LAB_VERSION');this.publicationVerified=false;const source=freeze(clone(this.definition)),sourceLifecycle=this.lifecycle,sourceDigest=this.definition.digest||null;if(sourceLifecycle==='PUBLISHED'&&!this.publishedRevisions.some(item=>item.id===source.id&&item.revision===source.revision))this.publishedRevisions.push(source);this.version++;this.definition={...clone(source),revision:revisionAfter(source.revision),digest:null};this.sourceLineage=freeze({id:source.id,revision:source.revision,digest:sourceDigest,lifecycle:sourceLifecycle});this.lifecycle='DRAFT';const receipt=this._receipt('labs.revise',{sourceLineage:this.sourceLineage,successorRevision:this.definition.revision});return {receipt,snapshot:this.snapshot(),source}}
  validate(){
    const errors=[],tasks=this.definition.tasks||[],ids=tasks.map(x=>x.id),toolIds=new Set((this.definition.requiredTools||[]).map(x=>x.id));if(!tasks.length)errors.push('tasks:at-least-one-required');if(!uniq(ids))errors.push('tasks:duplicate-id');if(ids.some(x=>!key(x)))errors.push('tasks:id-invalid');
    for(const t of tasks){if(!t?.id||!String(t.title||'').trim())errors.push(`${t?.id||'task'}:title-required`);if(!t?.validation||t.validation==='UNBOUND')errors.push(`${t?.id||'task'}:validation-required`);if(!t?.expectedSignal)errors.push(`${t?.id||'task'}:expected-signal-required`);for(const ref of t.toolRefs||[])if(!toolIds.has(typeof ref==='string'?ref:ref?.id))errors.push(`${t.id}:tool-ref-unresolved:${typeof ref==='string'?ref:ref?.id||'missing'}`)}
    if(!uniq((this.definition.requiredTools||[]).map(x=>x.id)))errors.push('tools:duplicate-id');if((this.definition.requiredTools||[]).some(x=>!key(x.id)))errors.push('tools:id-invalid');const idSet=new Set(ids),outDegree=new Map<string,number>();const edges=this._edges(),edgeIds=edges.map(x=>x.id);if(!uniq(edgeIds))errors.push('dependencies:duplicate-id');for(const e of edges){if(!idSet.has(e.from)||!idSet.has(e.to)||e.from===e.to)errors.push(`${e.from}->${e.to}:invalid-dependency`);if(!EDGE_TYPES.has(e.type))errors.push(`${e.id}:edge-type-invalid`);if(['conditional','branch'].includes(e.type)&&!String(e.condition||e.label||'').trim())errors.push(`${e.id}:branch-condition-required`)}
    const adjacency=new Map<string,string[]>(ids.map(id=>[id,[]])),indegree=new Map<string,number>(ids.map(id=>[id,0]));for(const edge of edges){if(idSet.has(edge.from))outDegree.set(edge.from,(outDegree.get(edge.from)||0)+1);if(adjacency.has(edge.from)&&adjacency.has(edge.to)){adjacency.get(edge.from).push(edge.to);indegree.set(edge.to,indegree.get(edge.to)+1);}}
    const ready=ids.filter(id=>indegree.get(id)===0);let visited=0;for(let cursor=0;cursor<ready.length;cursor++){const id=ready[cursor];visited++;for(const to of adjacency.get(id)||[]){const remaining=indegree.get(to)-1;indegree.set(to,remaining);if(remaining===0)ready.push(to);}}if(visited<adjacency.size)errors.push('dependencies:cycle');
    return freeze({ok:errors.length===0,errors,graph:{taskCount:tasks.length,edgeCount:edges.length,nonLinear:[...outDegree.values()].some(count=>count>1)||edges.some(e=>['conditional','branch','optional'].includes(e.type))},mutated:false});
  }
  capabilityPreflight({tools={},environmentBinding=null}:LabExecutionContext={}){
    const checks=(this.definition.requiredTools||[]).map(req=>{const provider=tools[req.id];if(!provider)return {kind:'tool',id:req.id,status:'UNAVAILABLE',reason:'Required tool provider unavailable'};if(req.revision&&provider.revision!==req.revision)return {kind:'tool',id:req.id,status:'STALE',reason:'Required tool revision changed'};return {kind:'tool',id:req.id,status:req.simulated===true?'SIMULATED':'READY',reason:req.simulated===true?'Explicit simulation-only tool':''}}),requiredCaps=this.definition.environment?.capabilities||[],boundCaps=environmentBinding?.capabilities||[];
    for(const cap of requiredCaps)checks.push({kind:'environment',id:cap,status:boundCaps.includes(cap)?'READY':'UNAVAILABLE',reason:boundCaps.includes(cap)?'':`Required environment capability ${cap} unavailable`});
    const requiredRevision=this.definition.environment?.revision||null,boundRevision=environmentBinding?.revision||null;if(requiredRevision)checks.push({kind:'environment',id:'revision',status:requiredRevision===boundRevision?'READY':'STALE',reason:requiredRevision===boundRevision?'':`Environment revision ${requiredRevision} required`});const blocked=checks.some(x=>['UNAVAILABLE','STALE','BLOCKED'].includes(x.status));return freeze({owner:this.owner,status:blocked?'BLOCKED':'READY',checks,simulationExplicit:checks.some(x=>x.status==='SIMULATED'),mutated:false});
  }
  private nativeReadinessScope(){return JSON.stringify([this.definition.id,this.definition.revision,this.version]);}

  refreshPreflight(context:LabExecutionContext={}){
    const profiles=[...new Set(this.definition.tasks.flatMap(task=>task.nativeApplianceProfileId?[task.nativeApplianceProfileId]:[]))];
    if(!profiles.length)return this.preflight(context);
    const scope=this.nativeReadinessScope(),request=++this.nativeReadinessRequest;
    return readApplianceReadiness(profiles).catch(()=>profiles.map(profileId=>({profileId,revision:null,
      status:'UNAVAILABLE' as const,reason:'APPLIANCE_READINESS_PROVIDER_UNAVAILABLE'}))).then(facts=>{
      if(request===this.nativeReadinessRequest&&scope===this.nativeReadinessScope()){
        this.nativeReadiness={scope,facts:new Map(facts.map(fact=>[fact.profileId,fact] as const))};
      }
      return this.preflight(context);
    });
  }

  preflight({tools={},environmentBinding=null}:LabExecutionContext={}){
    const validation=this.validate(),capabilityPreflight=this.capabilityPreflight({tools,environmentBinding}),checks=clone(capabilityPreflight.checks);
    const facts=this.nativeReadiness?.scope===this.nativeReadinessScope()?this.nativeReadiness.facts:null;
    for(const task of this.definition.tasks){
      if(!task.nativeApplianceProfileId)continue;
      const fact=facts?.get(task.nativeApplianceProfileId);
      checks.push({kind:'device',id:task.id,status:fact?.status??'BLOCKED',reason:fact?.reason??(fact?'':'APPLIANCE_READINESS_CHECK_REQUIRED')});
    }
    checks.unshift({kind:'definition',id:'publication',status:this.lifecycle==='PUBLISHED'&&this.publicationVerified?'READY':'BLOCKED',reason:this.lifecycle==='PUBLISHED'?(this.publicationVerified?'':'Published Lab revision requires canonical readback'):'Run handoff requires an exact published Lab revision'});const blocked=!validation.ok||capabilityPreflight.status!=='READY'||checks.some(x=>['UNAVAILABLE','STALE','BLOCKED'].includes(x.status));return freeze({owner:this.owner,status:blocked?'BLOCKED':'READY',validation,checks,simulationExplicit:capabilityPreflight.simulationExplicit,runStartAllowed:!blocked&&this.lifecycle==='PUBLISHED'&&this.publicationVerified,sourceLifecycle:this.lifecycle,mutated:false});
  }
  handoff(context:LabExecutionContext={}){if(this.lifecycle!=='PUBLISHED'||!this.publicationVerified)return freeze({ok:false,code:'LAB_REVISION_NOT_PUBLISHED',reason:'Run/Lab-module handoff requires an exact published Lab revision.',preflight:this.preflight(context),mutated:false,runCreated:false,runtimeStateCreated:false,preview:true});const preflight=this.preflight(context);if(preflight.status!=='READY')return freeze({ok:false,code:'LAB_PREFLIGHT_BLOCKED',preflight,mutated:false,runCreated:false,runtimeStateCreated:false});const executionContext=context.executionContext||'STANDALONE';
  if(executionContext==='SCENARIO_MODULE'&&(!context.scenarioRef||!String(context.scenarioRef.id||'').trim()||!String(context.scenarioRef.revision||'').trim()))return freeze({ok:false,code:'LAB_SCENARIO_SOURCE_REF_REQUIRED',reason:'Scenario-module handoff requires the exact published Scenario revision.',mutated:false,runCreated:false,runtimeStateCreated:false});
  const frozenInput=freeze({labRef:{id:this.definition.id,revision:this.definition.revision},environmentRequirements:clone(this.definition.environment||{}),environmentBinding:clone(context.environmentBinding||{}),executionContext,scenarioRef:executionContext==='SCENARIO_MODULE'?clone(context.scenarioRef||null):null});return freeze({ok:true,code:'LAB_MODULE_REF_READY',labRef:frozenInput.labRef,inputManifest:frozenInput,preflight,runIdentityAllocation:'DELEGATED_TO_RUNS',runCreated:false,runtimeStateCreated:false,canonicalPublication:false,preview:this.lifecycle!=='PUBLISHED'})}
}
