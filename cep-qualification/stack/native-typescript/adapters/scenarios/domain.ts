import {assertAuthoredExecutionRole} from '../runs/device-capabilities.js';
import {validSpatialAppearance} from '../../foundation/spatial/node-icons.js';
import {recordSpatialCreation,admitSpatialWorkingPresentation,storeSpatialPlacement,retainSpatialHistoryValue,type SpatialWorkingPresentation,type SpatialPlacement} from '../../foundation/spatial/working-presentation.js';
import {spatialPasteTranslation} from '../../foundation/spatial/collections.js';
import {commitW03Publication,saveW03Working,verifyW03Publication} from '../persistence/w03-publication.js';
import type {DomainWorkingStateClient} from '../persistence/domain-state-client.js';
import type {RelationDomainAdapter} from '../../foundation/relations.js';
import {compileScenarioPlan,type ScenarioDecision} from './conditional.js';
export interface ScenarioElement {id:string;presentationState?:Record<string,unknown>;kind:string;runtimeRole?:string;deviceType?:string;iconKey?:string;title?:string;detail?:string;participant?:string;recipient?:string;trigger?:string;source?:string;delivery?:string;payloadType?:string;channel?:string;type?:string;branchImpact?:string;condition?:string;decision?:ScenarioDecision|null;next?:string|null;labRef?:{id:string;revision:string};} // Scenario authoring fields.
export interface ScenarioPhase {id:string;name?:string;title?:string;elements:ScenarioElement[];}
export interface ScenarioEnvironment {capabilities?:string[];contractDigest?:string;}
export interface ScenarioDefinition {id:string;revision:string;title?:string;digest?:string;enterpriseRef?:{id:string;revision:string}|null;roles?:{id:string;name:string;duty?:string}[];environment?:ScenarioEnvironment;phases:ScenarioPhase[];rules?:{id:string;name?:string;source?:string}[];observability?:{id:string;name?:string;channel?:string}[];completion?:{id:string;name?:string}[];references?:{id:string;revision?:string}[];}
interface ScenarioValidationContext {availableCapabilities?:string[];resolveLab?:(ref:{id:string;revision:string})=>unknown;resolveEnterprise?:(ref:{id:string;revision:string})=>unknown;binding?:ScenarioEnvironment;}
interface ScenarioOperation {op?:string;selectionIds?:string[];fragment?:any;intent?:'copy'|'cut';destinationPhaseId?:string|null;destinationElementId?:string|null;facet?:string;record?:{id:string;name?:string;duty?:string;source?:string;channel?:string;revision?:string};recordId?:string;templateId?:string;expectedVersion?:number;route?:string;phase?:Partial<ScenarioPhase>;phaseId?:string;targetPhaseId?:string;element?:Partial<ScenarioElement>;elementId?:string;toIndex?:number;patch?:Partial<ScenarioPhase>&Partial<ScenarioElement>;}
const clone=<T>(value:T):T=>value==null?value:structuredClone(value);
const freeze=<T>(value:T):T=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};
const revisionAfter=value=>{const n=Number(value);return Number.isFinite(n)&&String(n)===String(value).trim()?String(n+1):`${String(value||'0')}.1`};
const exactRef=ref=>ref&&typeof ref==='object'&&String(ref.id||'').trim()&&String(ref.revision||'').trim();
const labResolutionAvailable=(ref,result)=>{
  if(result===true)return true; // Existing trusted CEP resolver boolean contract.
  if(!result||typeof result!=='object'||typeof result.then==='function')return false;
  return result.id===ref.id&&result.revision===ref.revision
    &&(result.lifecycle==='PUBLISHED'||result.status==='PUBLISHED')
    &&result.available!==false&&result.found!==false&&result.immutable!==false;
};
const allowedKinds=new Set(['event','inject','decision','lab','task','rule','observability','completion']);
const editableFacets={roles:new Set(['id','name','duty']),rules:new Set(['id','name','source']),observability:new Set(['id','name','channel']),completion:new Set(['id','name']),references:new Set(['id','revision'])};
export const SCENARIO_AUTHORING_TEMPLATES=Object.freeze({
  'incident-response':Object.freeze(['Detect','Triage','Contain','Recover']),
  'tabletop':Object.freeze(['Briefing','Injects','Decisions','Debrief']),
  'validation-exercise':Object.freeze(['Prepare','Observe','Validate','Review'])
});

const facetForKind=kind=>kind==='lab'?'modules':kind==='observability'?'observability':kind==='completion'?'completion':`${kind}s`;

/** Blank local authoring draft. The historical illustrative scenario must never masquerade as provider truth. */
const newScenarioDraft=():ScenarioDefinition=>({id:`scenario-${crypto.randomUUID()}`,revision:'local-r1',title:'',roles:[],environment:{capabilities:[]},phases:[],rules:[],observability:[],completion:[],references:[]});

/** Enforce identity and referential consistency independently of provider validation. */
const structuralErrors=(definition:ScenarioDefinition):string[]=>{
  const errors:string[]=[],seen=new Set<string>();
  if(!definition||typeof definition!=='object'||!String(definition.id||'').trim()||!String(definition.revision||'').trim())errors.push('SCENARIO_ID_OR_REVISION_REQUIRED');
  if(!Array.isArray(definition?.phases))return [...errors,'SCENARIO_PHASES_ARRAY_REQUIRED'];
  const unique=(value:any,code:string)=>{
    if(typeof value!=='string'||!value.trim()||seen.has(value.trim()))errors.push(code);
    else seen.add(value.trim());
  };
  for(const phase of definition.phases){
    if(!phase||typeof phase!=='object'){errors.push('SCENARIO_PHASE_SHAPE_INVALID');continue}
    unique(phase.id,'SCENARIO_PHASE_ID_DUPLICATE_OR_INVALID');
    if(!Array.isArray(phase.elements)){errors.push('SCENARIO_ELEMENTS_ARRAY_REQUIRED');continue}
    for(const item of phase.elements){
      if(!item||typeof item!=='object'){errors.push('SCENARIO_ELEMENT_SHAPE_INVALID');continue}
      unique(item.id,'SCENARIO_ELEMENT_ID_DUPLICATE_OR_INVALID');
      if(!allowedKinds.has(item.kind))errors.push('SCENARIO_ELEMENT_KIND_INVALID');
    }
  }
  if(definition.enterpriseRef!==undefined&&definition.enterpriseRef!==null&&!exactRef(definition.enterpriseRef))errors.push('SCENARIO_ENTERPRISE_REF_INVALID');
  if(definition.environment?.capabilities!==undefined&&(!Array.isArray(definition.environment.capabilities)||definition.environment.capabilities.some(x=>typeof x!=='string'||!x.trim())))errors.push('SCENARIO_ENVIRONMENT_CAPABILITIES_INVALID');
  for(const k of ['roles','rules','observability','completion','references'] as const){
    if(definition[k]===undefined)continue;
    if(!Array.isArray(definition[k])){errors.push(`SCENARIO_${k.toUpperCase()}_ARRAY_REQUIRED`);continue}
    const ids=new Set();for(const item of definition[k]){
      // Older revisions containing a string facet remain readable; new commands write typed objects.
      if(typeof item==='string')continue;
      if(!item||typeof item!=='object'||typeof item.id!=='string'||!item.id.trim()||ids.has(item.id))errors.push(`SCENARIO_${k.toUpperCase()}_RECORD_INVALID_OR_DUPLICATE`);
      else ids.add(item.id);
    }
  }
  if(!errors.length){
    try{compileScenarioPlan(definition.phases.flatMap(phase=>phase.elements));}
    catch(error){errors.push(error.message);}
  }
  return errors;
};
const enterpriseResolutionAvailable=(ref:any,result:any)=>{
  if(result===true)return true;
  return !!result&&typeof result==='object'&&typeof result.then!=='function'&&result.id===ref.id&&result.revision===ref.revision
    &&(result.lifecycle==='PUBLISHED'||result.status==='PUBLISHED')&&result.immutable!==false&&result.available!==false&&result.found!==false;
};

export class W03ScenarioDomain {
 creationPosition:((id:string)=>any)|null=null;
 spatialPresentation:SpatialWorkingPresentation={};
 setSpatialPlacement(scope:string,frame:SpatialPlacement){return storeSpatialPlacement(this,scope,frame);}

  owner:string;definition:ScenarioDefinition;persistence:DomainWorkingStateClient;version:number;lifecycle:string;validationStatus:string;bindingStatus:string;receipts:{owner:string;action:string;version:number;lifecycle:string}[];selection:{kind:string;id:string};publishedRevisions:ScenarioDefinition[];sourceLineage:{id:string;revision:string;digest:string;lifecycle:string};lastSavedVersion:number;storageState:string;relationAdapter:RelationDomainAdapter;relationWorking:Pick<RelationDomainAdapter,'nodes'|'records'|'version'|'history'|'future'>;

  pendingPublication:any=null;publicationIdentity:any=null;publicationPending=false;publicationVerified=false;workingPersistenceBinding:any=null;
  constructor({definition=newScenarioDraft(),persistence=null,status='DRAFT'}:{definition?:ScenarioDefinition;persistence?:DomainWorkingStateClient;status?:string}={}){
    this.owner='W03ScenarioDomain';this.definition=clone(definition);this.persistence=persistence;this.version=1;this.lifecycle=status;this.validationStatus='UNVALIDATED';this.bindingStatus='UNBOUND';this.receipts=[];this.selection=null;this.publishedRevisions=[];this.sourceLineage=null;
  }
  workingState(){if(this.relationAdapter){const ids=new Set(this.definition.phases.flatMap(p=>(p.elements||[]).map(e=>e.id)));if(this.relationAdapter.records.some(r=>!ids.has(r.source)||!ids.has(r.target)))throw Error('SCENARIO_RELATION_ENDPOINT_DELETED_REQUIRES_UNLINK');this.relationWorking={nodes:clone(this.relationAdapter.nodes),records:clone(this.relationAdapter.records),version:this.relationAdapter.version,history:clone(this.relationAdapter.history),future:clone(this.relationAdapter.future)};}return freeze({schema:'cep.scenarios.working.v1',domain:'scenarios',spatialPresentation:clone(this.spatialPresentation),externalAuthority:false,definition:clone(this.definition),version:clone(this.version),lifecycle:clone(this.lifecycle),selection:clone(this.selection),sourceLineage:clone(this.sourceLineage),relationWorking:clone(this.relationWorking||null),publishedRevisions:clone(this.publishedRevisions),pendingPublication:clone(this.pendingPublication),publicationIdentity:clone(this.publicationIdentity),receipts:clone(this.receipts),validationStatus:clone(this.validationStatus),bindingStatus:clone(this.bindingStatus)})}
  restoreWorkingState(payload){
    const spatialPresentation=admitSpatialWorkingPresentation(payload?.spatialPresentation);
    if(payload?.schema!=='cep.scenarios.working.v1'||payload.domain!=='scenarios'||payload.externalAuthority!==false||!payload.definition?.id||!payload.definition?.revision||!Number.isSafeInteger(payload.version)||payload.version<1||!['DRAFT','DIRTY','PUBLISHED'].includes(payload.lifecycle)||!Array.isArray(payload.publishedRevisions))throw Error('SCENARIOS_WORKING_STATE_INVALID');
    if(structuralErrors(payload.definition).length)throw Error('SCENARIOS_WORKING_STRUCTURE_INVALID');
    for(const key of ['definition', 'version', 'lifecycle', 'selection', 'sourceLineage', 'relationWorking', 'publishedRevisions', 'pendingPublication', 'publicationIdentity', 'receipts', 'validationStatus', 'bindingStatus'])this[key]=clone(payload[key]);
    this._removalPast=[];this._removalFuture=[];this.spatialPresentation=spatialPresentation;this.publicationVerified=false;this.lastSavedVersion=this.version;this.storageState='saved';return this.snapshot();
  }
  storageError:string|null=null;
  workingStateId='current';
  async restoreDraft(stateId=this.workingStateId){if(!this.persistence)throw Error('WORKING_STATE_STORAGE_UNAVAILABLE');const receipt=await this.persistence.readWorking(stateId,{emptySnapshot:()=>this.workingState()});if(receipt.payload){this.restoreWorkingState(receipt.payload);if(this.lifecycle==='PUBLISHED'){try{await verifyW03Publication(this,receipt.payload);this.publicationVerified=true;}catch(error){this.lifecycle='DIRTY';this.storageState='publication-unverified';throw error;}}if(receipt.restoredFrom!=='EXPLICIT_WORKING_STATE')this.storageState='draft-stored';}return receipt;}
  saveDraft(stateId=this.workingStateId){return saveW03Working(this,stateId);}
  snapshot(){return freeze({owner:this.owner,version:this.version,status:this.lifecycle,lifecycle:this.lifecycle,validationStatus:this.validationStatus,bindingStatus:this.bindingStatus,selection:clone(this.selection),sourceLineage:clone(this.sourceLineage),definition:clone(this.definition),publishedRevisions:clone(this.publishedRevisions.map(x=>({id:x.id,revision:x.revision,digest:x.digest||null}))),persistence:this.persistence?{status:this.storageState||'unsaved',lastSavedVersion:this.lastSavedVersion||null}:{status:'UNAVAILABLE',reason:'Shared persistence not bound in this composition.'}})}
  captureSelectionFragment(selectionIds:string[],explicitRelationIds:string[]=[]){
    const ids=new Set(selectionIds||[]),phases=this.definition.phases,known=new Set(phases.flatMap(phase=>['phase:'+phase.id,...phase.elements.map(item=>item.id)]));
    const explicit=new Set(explicitRelationIds),allRelations=this.relationAdapter?.records||this.relationWorking?.records||[];if(!ids.size&&!explicit.size||ids.size!==(selectionIds||[]).length||[...ids].some(id=>!known.has(id))||explicit.size!==explicitRelationIds.length||[...explicit].some(id=>!allRelations.some(edge=>edge.id===id)))throw Error('SCENARIO_SELECTION_STALE');
    const selectedPhases=phases.filter(phase=>ids.has('phase:'+phase.id)),loose=phases.filter(phase=>!ids.has('phase:'+phase.id)).flatMap(phase=>phase.elements.filter(item=>ids.has(item.id)).map(element=>({phaseId:phase.id,element})));
    const memberIds=new Set([...selectedPhases.flatMap(phase=>phase.elements.map(item=>item.id)),...loose.map(row=>row.element.id)]);
    const records=allRelations.filter(edge=>explicit.has(edge.id)||memberIds.has(edge.source)&&memberIds.has(edge.target));
    const normalized=phases.flatMap(phase=>ids.has('phase:'+phase.id)?['phase:'+phase.id]:phase.elements.filter(item=>ids.has(item.id)).map(item=>item.id));
    return clone({schema:'cep.scenario.selection.v1',scopeId:this.definition.id,revision:this.definition.revision,selectionIds:normalized,phases:selectedPhases,loose,relations:records,...(explicit.size?{explicitRelationIds:records.filter(e=>explicit.has(e.id)).map(e=>e.id)}:{}),sourceVersion:this.version,relationVersion:this.relationAdapter?.version??this.relationWorking?.version??0});
  }
  transferSelection(operation){
    this._assertMutable();if(operation.expectedVersion!==undefined&&operation.expectedVersion!==this.version)throw Error('STALE_SCENARIO_VERSION');
    const {fragment,intent,destinationPhaseId,destinationElementId,spatialPlacement}=operation;
    if(!fragment||fragment.schema!=='cep.scenario.selection.v1'||fragment.scopeId!==this.definition.id||fragment.revision!==this.definition.revision||!['copy','cut'].includes(intent))throw Error('SCENARIO_CLIPBOARD_SCOPE_INVALID');
    const before=clone(this.definition),phases=clone(this.definition.phases),selectionBefore=clone(this.selection),versionBefore=this.version,relation=this.relationAdapter,relationNodesBefore=relation?.nodes;
    if(intent==='cut'){
      const live=this.captureSelectionFragment(fragment.selectionIds,fragment.explicitRelationIds||[]);
      if(JSON.stringify({...live,sourceVersion:0,relationVersion:0})!==JSON.stringify({...fragment,sourceVersion:0,relationVersion:0}))throw Error('SCENARIO_CUT_STALE');
    }
    if(!Array.isArray(fragment.phases)||!Array.isArray(fragment.loose)||!Array.isArray(fragment.relations)||!fragment.phases.length&&!fragment.loose.length&&!fragment.explicitRelationIds?.length)throw Error('SCENARIO_CLIPBOARD_FRAGMENT_INVALID');
    const explicit=new Set(fragment.explicitRelationIds||[]);
    if(explicit.size!==(fragment.explicitRelationIds||[]).length||[...explicit].some(id=>!fragment.relations.some(edge=>edge.id===id)))throw Error('SCENARIO_CLIPBOARD_RELATION_UNAVAILABLE');
    if(!fragment.phases.length&&!fragment.loose.length){
      const pair=operation.destinationPair||[],refs=operation.destinationRefs||[],known=new Set(phases.flatMap(p=>p.elements.map(e=>e.id)));
      if(!relation||relation.readOnly||relation.capabilities.relationAuthoring===false||operation.expectedRelationVersion!==relation.version||explicit.size!==1||fragment.relations.length!==1||pair.length!==2||new Set(pair).size!==2||refs.length!==2||refs.some(ref=>ref.kind!=='node'||!pair.includes(ref.id))||pair.some(id=>!known.has(id)))throw Error('SCENARIO_CLIPBOARD_EDGE_DESTINATION_REQUIRED');
      const [source,target]=pair,edge=fragment.relations[0];if(intent==='cut'&&source===edge.source&&target===edge.target)throw Error('SCENARIO_CLIPBOARD_NO_CHANGE');
      const [accepted]=relation.commitBatch([{...clone(edge),id:intent==='cut'?edge.id:undefined,source,target,direction:edge.direction||'directed',expectedVersion:relation.version}],relation.version,{notify:false});
      this.lifecycle='DIRTY';this.validationStatus='UNVALIDATED';this.bindingStatus='UNBOUND';this.storageState='unsaved';this.selection=null;
      relation.emit();if(this.version===versionBefore)this.version++;
      return {ok:true,mutated:true,selectionIds:[],relationIds:[accepted.id],receipt:this._receipt('scenarios.author',{operation:'transferSelection',intent,selectedIds:[],selectedRelationIds:[accepted.id]}),snapshot:this.snapshot()};
    }
    const target=destinationPhaseId?phases.find(p=>p.id===destinationPhaseId):null,selectedPhases=new Set(fragment.phases.map(p=>p.id)),selectedMembers=new Set([...fragment.phases.flatMap(p=>p.elements.map(item=>item.id)),...fragment.loose.map(row=>row.element.id)]);
    if(destinationPhaseId&&!target||destinationElementId&&!target?.elements.some(item=>item.id===destinationElementId))throw Error('SCENARIO_CLIPBOARD_DESTINATION_STALE');
    if(fragment.loose.length&&!target&&(!spatialPlacement||fragment.loose.some(row=>!phases.some(p=>p.id===row.phaseId))))throw Error('SCENARIO_CLIPBOARD_PHASE_REQUIRED');
    if(intent==='cut'&&(selectedPhases.has(destinationPhaseId)||selectedMembers.has(destinationElementId)))throw Error('SCENARIO_CUT_SELF_DESTINATION');
    const allIds=new Set(phases.flatMap(phase=>[phase.id,...phase.elements.map(item=>item.id)])),idMap=new Map(),createdIds=[];
    const mint=(kind,id)=>{if(intent==='cut')return id;let next;do{next=kind+'-'+crypto.randomUUID();}while(allIds.has(next));allIds.add(next);idMap.set(id,next);return next;};
    for(const phase of fragment.phases)mint('phase',phase.id);for(const id of selectedMembers)mint('item',id);
    const remap=id=>intent==='copy'?(idMap.get(id)||id):id;
    const elementCopy=element=>{const item=clone(element);item.id=remap(item.id);if(item.next)item.next=remap(item.next);if(item.decision)item.decision={...item.decision,branches:item.decision.branches.map(branch=>({...branch,target:remap(branch.target)}))};if(intent==='copy'){if(!validSpatialAppearance(item))throw Error('SCENARIO_APPEARANCE_INVALID');assertAuthoredExecutionRole('scenarios',item);}return item;};
    const incomingPhases=fragment.phases.map(phase=>({...clone(phase),id:remap(phase.id),elements:phase.elements.map(elementCopy)}));
    const incomingLoose=fragment.loose.map(row=>elementCopy(row.element));
    let nextPhases=phases;
    const spatialOnlyMove=intent==='cut'&&spatialPlacement&&!destinationPhaseId&&!destinationElementId;
    if(!spatialOnlyMove){
      if(intent==='cut')nextPhases=phases.filter(phase=>!selectedPhases.has(phase.id)).map(phase=>({...phase,elements:phase.elements.filter(item=>!selectedMembers.has(item.id))}));
      const phasePosition=destinationPhaseId?nextPhases.findIndex(phase=>phase.id===destinationPhaseId)+1:nextPhases.length;
      nextPhases.splice(phasePosition,0,...incomingPhases);
      if(incomingLoose.length){if(destinationPhaseId){const dest=nextPhases.find(phase=>phase.id===destinationPhaseId);if(!dest)throw Error('SCENARIO_CLIPBOARD_PHASE_REQUIRED');const at=destinationElementId?dest.elements.findIndex(item=>item.id===destinationElementId)+1:dest.elements.length;dest.elements.splice(at,0,...incomingLoose);}else for(let i=0;i<incomingLoose.length;i++){const dest=nextPhases.find(p=>p.id===fragment.loose[i].phaseId);if(!dest)throw Error('SCENARIO_CLIPBOARD_PHASE_REQUIRED');dest.elements.push(incomingLoose[i]);}}
    }
    for(const phase of incomingPhases)createdIds.push('phase:'+phase.id);for(const item of incomingLoose)createdIds.push(item.id);
    const next={...this.definition,phases:nextPhases},errors=structuralErrors(next);if(errors.length)throw Error(errors[0]);
    if(fragment.relations.some(edge=>!selectedMembers.has(edge.source)&&!selectedMembers.has(edge.target)))throw Error('SCENARIO_CLIPBOARD_EDGE_DESTINATION_REQUIRED');
    const newRelations=intent==='copy'?fragment.relations.map(edge=>({source:remap(edge.source),target:remap(edge.target),type:edge.type,direction:edge.direction||'directed',label:edge.label||'',condition:edge.condition||'',expectedVersion:relation?.version})): [];
    if(newRelations.length&&(!relation||relation.readOnly||relation.capabilities.relationAuthoring===false||fragment.relations.some(edge=>(!selectedMembers.has(edge.source)||!selectedMembers.has(edge.target))&&!explicit.has(edge.id))))throw Error('SCENARIO_CLIPBOARD_RELATION_UNAVAILABLE');
    let nextPresentation=null,spatialRevealIds=[];
    if(spatialPlacement){
      const {anchor,sourcePositions,frame}=spatialPlacement,sourceIds=[...fragment.phases.map(p=>'phase:'+p.id),...selectedMembers];
      if(!frame?.positions||!anchor||!sourceIds.length||sourceIds.some(id=>!sourcePositions?.[id]||![sourcePositions[id].x,sourcePositions[id].y].every(Number.isFinite)))throw Error('SCENARIO_CLIPBOARD_PLACEMENT_INVALID');
      if(intent==='cut'&&sourceIds.some(id=>!frame.positions[id]||frame.positions[id].x!==sourcePositions[id].x||frame.positions[id].y!==sourcePositions[id].y))throw Error('SCENARIO_CLIPBOARD_GEOMETRY_STALE');
      const {dx,dy}=spatialPasteTranslation(sourceIds.map(id=>({id,...sourcePositions[id]})),[],anchor),positions={...frame.positions};
      for(const id of sourceIds){const mapped=id.startsWith('phase:')?'phase:'+remap(id.slice(6)):remap(id);positions[mapped]={x:sourcePositions[id].x+dx,y:sourcePositions[id].y+dy};spatialRevealIds.push(mapped);}
      const scratch={spatialPresentation:this.spatialPresentation};storeSpatialPlacement(scratch,this.definition.id,{...frame,positions});nextPresentation=admitSpatialWorkingPresentation(scratch.spatialPresentation);
    }
    if(JSON.stringify(next)===JSON.stringify(before)&&!nextPresentation)return {ok:true,mutated:false,selectionIds:createdIds,snapshot:this.snapshot()};
    const priorNodes=new Map((relation?.nodes||[]).map(node=>[node.id,node]));let acceptedRelations=[];
    try{
      this.definition=next;
      if(relation){relation.nodes=nextPhases.flatMap(phase=>phase.elements.map(item=>({...priorNodes.get(item.id),id:item.id,label:item.title||item.id})));if(newRelations.length)acceptedRelations=relation.commitBatch(newRelations,relation.version,{notify:false});}
    }catch(error){this.definition=before;this.selection=selectionBefore;if(relation)relation.nodes=relationNodesBefore;throw error;}
    if(nextPresentation)this.spatialPresentation=nextPresentation;
    this.lifecycle='DIRTY';this.validationStatus='UNVALIDATED';this.bindingStatus='UNBOUND';
    const selected=createdIds.at(-1);this.selection=selected?.startsWith('phase:')?{kind:'phase',id:selected.slice(6)}:selected?{kind:'element',id:selected}:null;
    if(newRelations.length)relation.emit();
    if(this.version===versionBefore)this.version++;
    if(nextPresentation)this.workingPersistenceBinding?.changed?.();
    const relationIds=fragment.relations.flatMap((edge,index)=>explicit.has(edge.id)?[intent==='copy'?acceptedRelations[index].id:edge.id]:[]);return {ok:true,mutated:true,selectionIds:createdIds,relationIds,spatialRevealIds,receipt:this._receipt('scenarios.author',{operation:'transferSelection',intent,selectedIds:createdIds,selectedRelationIds:relationIds}),snapshot:this.snapshot()};
  }
  _assertMutable(){if(this.storageState==='unavailable')throw Error('SCENARIO_STORAGE_UNAVAILABLE');if(this.pendingPublication||this.publicationPending)throw Error('W03_PUBLICATION_PENDING');if(this.lifecycle==='PUBLISHED')throw Error('SCENARIO_PUBLISHED_REVISION_IMMUTABLE')}
  _receipt(action:string,detail:Record<string,unknown>={}){const receipt=freeze({owner:this.owner,action,version:this.version,lifecycle:this.lifecycle,...clone(detail)});this.receipts.push(receipt);return receipt}
  _allItems(){return (this.definition.phases||[]).flatMap(phase=>(phase.elements||[]).map(item=>({phaseId:phase.id,...item})))}
  studioProjection(){
    const items=this._allItems(),facets={events:[],injects:[],decisions:[],modules:[],tasks:[],rules:clone(this.definition.rules||[]),observability:clone(this.definition.observability||[]),completion:clone(this.definition.completion||[])};
    for(const item of items){const facet=facetForKind(item.kind);if(facets[facet])facets[facet].push(clone(item))}
    return freeze({owner:this.owner,lifecycle:this.lifecycle,revision:String(this.definition.revision||''),identity:{id:this.definition.id,revision:this.definition.revision},title:this.definition.title||'',roles:clone(this.definition.roles||[]),environment:clone(this.definition.environment||{}),phases:clone(this.definition.phases||[]),references:clone(this.definition.references||[]),facets,selection:this.selectionContext(),sharedOwnerRequirements:['StructuredSurfaceHost','SpatialInteractionKernel','RelationInteractionOwner']});
  }
  selectionContext(){
    if(!this.selection)return freeze({kind:'scenario',id:this.definition.id,title:this.definition.title||'',editable:this.lifecycle!=='PUBLISHED'});
    if(this.selection.kind==='phase'){const phase=(this.definition.phases||[]).find(x=>x.id===this.selection.id);return freeze(phase?{kind:'phase',phaseId:phase.id,id:phase.id,title:phase.name||phase.title||phase.id,editable:this.lifecycle!=='PUBLISHED',object:clone(phase)}:{kind:'missing',id:this.selection.id,editable:false})}
    const item=this._allItems().find(x=>x.id===this.selection.id);return freeze(item?{kind:item.kind,phaseId:item.phaseId,id:item.id,title:item.title||item.id,editable:this.lifecycle!=='PUBLISHED',object:clone(item)}:{kind:'missing',id:this.selection.id,editable:false});
  }
  select(selection:{kind:string;id:string}=null){this.selection=selection?clone(selection):null;return this.selectionContext()}
  _applyOperation(operation:ScenarioOperation){
    const op=operation?.op;if(!op)throw Error('SCENARIO_AUTHOR_OPERATION_REQUIRED');
    const phases=clone(this.definition.phases||[]);
    if(op==='applyTemplate'){
      const names=SCENARIO_AUTHORING_TEMPLATES[operation.templateId];
      if(!names)throw Error('SCENARIO_TEMPLATE_UNKNOWN');
      if(phases.length)throw Error('SCENARIO_TEMPLATE_REQUIRES_EMPTY_DRAFT');
      this.definition={...this.definition,phases:names.map((name,i)=>({id:`phase-${i+1}-${crypto.randomUUID()}`,name,elements:[]}))};return;
    }
    if(op==='upsertFacet'||op==='removeFacet'){
      const facet=operation.facet,fields=editableFacets[facet];
      if(!fields)throw Error('SCENARIO_FACET_UNSUPPORTED');
      const records=clone(this.definition[facet]||[]);
      if(op==='upsertFacet'){
        const record=clone(operation.record);
        if(!record||typeof record!=='object'||!String(record.id||'').trim()||Object.keys(record).some(k=>!fields.has(k)))throw Error('SCENARIO_FACET_RECORD_INVALID');
        if(facet==='references'){
          if(!exactRef(record))throw Error('SCENARIO_FACET_REFERENCE_REVISION_REQUIRED');
        }else if(!String(record.name||'').trim())throw Error('SCENARIO_FACET_NAME_REQUIRED');
        const i=records.findIndex(r=>r&&typeof r==='object'&&r.id===record.id);
        if(i>=0)records[i]={...records[i],...record};else records.push(record);
      }else{
        const i=records.findIndex(r=>r&&typeof r==='object'&&r.id===operation.recordId);
        if(i<0)throw Error('SCENARIO_FACET_RECORD_NOT_FOUND');records.splice(i,1);
      }
      this.definition={...this.definition,[facet]:records};return;
    }
    if(op==='addPhase'){const phase=clone(operation.phase||{});if(!phase.id)throw Error('SCENARIO_PHASE_ID_REQUIRED');if(phases.some(x=>x.id===phase.id))throw Error('SCENARIO_PHASE_ID_DUPLICATE');phases.push({id:phase.id,name:phase.name||phase.title||'New phase',elements:clone(phase.elements||[])});this.definition={...this.definition,phases};return}
    if(op==='updatePhase'){const i=phases.findIndex(x=>x.id===operation.phaseId);if(i<0)throw Error('SCENARIO_PHASE_NOT_FOUND');if(Object.keys(operation.patch||{}).some(k=>!['name','title'].includes(k)))throw Error('SCENARIO_PHASE_PATCH_FIELDS_INVALID');phases[i]={...phases[i],...clone(operation.patch||{}),id:phases[i].id};this.definition={...this.definition,phases};return}
    if(op==='reorderPhase'){const i=phases.findIndex(x=>x.id===operation.phaseId),j=Math.max(0,Math.min(phases.length-1,Number(operation.toIndex)));if(i<0)throw Error('SCENARIO_PHASE_NOT_FOUND');if(!Number.isSafeInteger(operation.toIndex)||operation.toIndex<0)throw Error('SCENARIO_POSITION_INVALID');const [phase]=phases.splice(i,1);phases.splice(j,0,phase);this.definition={...this.definition,phases};return}
    if(op==='removePhase'){const i=phases.findIndex(x=>x.id===operation.phaseId);if(i<0)throw Error('SCENARIO_PHASE_NOT_FOUND');const ids=new Set((phases[i].elements||[]).map(e=>e.id));phases.splice(i,1);this.definition={...this.definition,phases};if(this.selection?.id===operation.phaseId||ids.has(this.selection?.id))this.selection=null;return}
    if(op==='removeSelection'){const targets=new Set(operation.selectionIds||[]);if(!targets.size||targets.size!==(operation.selectionIds||[]).length)throw Error('SCENARIO_SELECTION_REQUIRED');const known=new Set(phases.flatMap(phase=>['phase:'+phase.id,...phase.elements.map(item=>item.id)]));if([...targets].some(id=>!known.has(id)))throw Error('SCENARIO_SELECTION_STALE');const members=new Set(phases.flatMap(phase=>phase.elements.filter(item=>targets.has('phase:'+phase.id)||targets.has(item.id)).map(item=>item.id)));const remaining=phases.filter(phase=>!targets.has('phase:'+phase.id)).map(phase=>({...phase,elements:phase.elements.filter(item=>!members.has(item.id))}));this.definition={...this.definition,phases:remaining};if(this.selection&&(targets.has('phase:'+this.selection.id)||members.has(this.selection.id)))this.selection=null;return;}
    const pi=phases.findIndex(x=>x.id===operation.phaseId);if(pi<0)throw Error('SCENARIO_PHASE_NOT_FOUND');const elements=clone(phases[pi].elements||[]);
    if(op==='addElement'){const element=clone(operation.element||{});if(!validSpatialAppearance(element))throw Error('SCENARIO_APPEARANCE_INVALID');if(element.kind==='lab'&&element.runtimeRole!==undefined)throw Error('SCENARIO_EXECUTION_ROLE_INVALID');assertAuthoredExecutionRole('scenarios',element);if(!element.id||!allowedKinds.has(element.kind))throw Error('SCENARIO_ELEMENT_SHAPE_INVALID');if(this._allItems().some(x=>x.id===element.id))throw Error('SCENARIO_ELEMENT_ID_DUPLICATE');elements.push({...element,id:element.id,kind:element.kind})}
    else if(op==='updateElement'){if(!validSpatialAppearance(operation.patch))throw Error('SCENARIO_APPEARANCE_INVALID');const i=elements.findIndex(x=>x.id===operation.elementId);if(i<0)throw Error('SCENARIO_ELEMENT_NOT_FOUND');const patch=clone(operation.patch||{});if(Object.keys(patch).some(k=>!['kind','title','detail','participant','recipient','trigger','source','delivery','payloadType','channel','type','branchImpact','condition','decision','next','labRef','iconKey','deviceType','runtimeRole','presentationState'].includes(k)))throw Error('SCENARIO_ELEMENT_PATCH_FIELDS_INVALID');if(patch.runtimeRole!==undefined&&(!['object','device'].includes(patch.runtimeRole)||elements[i].kind==='lab'))throw Error('SCENARIO_EXECUTION_ROLE_INVALID');assertAuthoredExecutionRole('scenarios',{...elements[i],...patch});if(patch.kind&&!allowedKinds.has(patch.kind))throw Error('SCENARIO_ELEMENT_KIND_INVALID');elements[i]={...elements[i],...patch,id:elements[i].id}}
    else if(op==='removeElement'){const i=elements.findIndex(x=>x.id===operation.elementId);if(i<0)throw Error('SCENARIO_ELEMENT_NOT_FOUND');elements.splice(i,1);if(this.selection?.id===operation.elementId)this.selection=null}
    else if(op==='moveElement'){const i=elements.findIndex(x=>x.id===operation.elementId);if(i<0)throw Error('SCENARIO_ELEMENT_NOT_FOUND');const [item]=elements.splice(i,1),target=phases.findIndex(x=>x.id===(operation.targetPhaseId||operation.phaseId));if(target<0)throw Error('SCENARIO_TARGET_PHASE_NOT_FOUND');if(operation.toIndex!==undefined&&(!Number.isSafeInteger(operation.toIndex)||operation.toIndex<0))throw Error('SCENARIO_POSITION_INVALID');phases[pi]={...phases[pi],elements};const targetElements=clone(phases[target].elements||[]);targetElements.splice(Math.max(0,Math.min(targetElements.length,Number(operation.toIndex??targetElements.length))),0,item);phases[target]={...phases[target],elements:targetElements};this.definition={...this.definition,phases};return}
    else throw Error('SCENARIO_AUTHOR_OPERATION_UNKNOWN:'+op);
    phases[pi]={...phases[pi],elements};this.definition={...this.definition,phases};
  }
  // A removal changes the domain, its owned relations and visual positions
  // together. History is scoped to the exact current facts, never stale overwrite.
  _removalPast=[];
  _removalFuture=[];
  _captureRemovalFrame(){
    const relation=this.relationAdapter||this.relationWorking;
    return {definition:clone(this.definition),selection:clone(this.selection),relation:relation?{nodes:clone(relation.nodes),records:clone(relation.records),history:clone(relation.history||[]),future:clone(relation.future||[])}:null,placement:clone(this.spatialPresentation[this.definition.id]||null)};
  }
  _removalComparable(frame){
    return JSON.stringify([frame.definition,frame.relation,frame.placement?{...frame.placement,camera:undefined}:null]);
  }
  _planRemovalFrame(before){
    const next=this._captureRemovalFrame(),ids=new Set(this.definition.phases.flatMap(p=>p.elements.map(e=>e.id))),visualIds=new Set(this.definition.phases.flatMap(p=>['phase:'+p.id,...p.elements.map(e=>e.id)]));
    const removed=new Set(before.definition.phases.flatMap(p=>p.elements.map(e=>e.id)).filter(id=>!ids.has(id)));
    if(this.definition.phases.some(p=>p.elements.some(e=>removed.has(e.next)||e.decision?.branches?.some(b=>removed.has(b.target)))))throw Error('SCENARIO_PROTECTED_CONDITIONAL_DEPENDENCY');
    if(before.relation){
      const relation=this.relationAdapter,keep=r=>!removed.has(r.source)&&!removed.has(r.target),incident=before.relation.records.filter(r=>!keep(r));
      if(incident.length&&(!relation||incident.some(r=>!relation.removeAvailability(r.id).enabled)))throw Error('SCENARIO_PROTECTED_RELATION_DEPENDENCY');
      const priorNodes=new Map<string,import('../../foundation/relations.js').RelationNode>(before.relation.nodes.map(n=>[n.id,n]));
      next.relation={nodes:this.definition.phases.flatMap(p=>p.elements.map(e=>({...priorNodes.get(e.id),id:e.id,label:e.title||e.id}))),records:before.relation.records.filter(keep),history:before.relation.history.map(rows=>rows.filter(keep)),future:[]};
    }
    const prune=frame=>{if(!frame)return frame;const {history,future,...base}=frame;return {...base,positions:Object.fromEntries(Object.entries(base.positions).filter(([id])=>visualIds.has(id))),...(base.collections?{collections:base.collections.map(g=>({...g,nodeIds:g.nodeIds.filter(id=>visualIds.has(id))}))}:{}),...(history?{history:history.map(prune)}:{}),...(future?{future:future.map(prune)}:{})};};
    next.placement=prune(before.placement);
    if(next.placement)admitSpatialWorkingPresentation({[this.definition.id]:next.placement});
    return next;
  }
  _installRemovalFrame(frame){
    const relation=this.relationAdapter,scope=frame.definition.id,priorVersion=this.version,currentCamera=this.spatialPresentation[scope]?.camera;
    this.definition=clone(frame.definition);this.selection=clone(frame.selection);
    const nextPlacement=clone(frame.placement);
    if(nextPlacement&&currentCamera)nextPlacement.camera=clone(currentCamera);
    const spatial={...this.spatialPresentation};if(nextPlacement)spatial[scope]=nextPlacement;else delete spatial[scope];this.spatialPresentation=spatial;
    if(frame.relation){
      if(relation){Object.assign(relation,clone(frame.relation));relation.version++;}
      this.relationWorking={...clone(frame.relation),version:relation?.version??((this.relationWorking?.version||0)+1)};
    }
    this.lifecycle='DIRTY';this.validationStatus='UNVALIDATED';this.bindingStatus='UNBOUND';this.storageState='unsaved';
    if(relation&&frame.relation)relation.emit();
    if(this.version===priorVersion)this.version++;
    this.workingPersistenceBinding?.changed?.();
  }
  removalHistoryAvailable(redo=false){
    if(this.lifecycle==='PUBLISHED'||this.pendingPublication||this.publicationPending||this.storageState==='unavailable')return false;
    const frame=(redo?this._removalFuture:this._removalPast).at(-1);
    if(!frame||frame.before.definition.id!==this.definition.id||frame.before.definition.revision!==this.definition.revision)return false;
    if(this.relationAdapter&&(this.relationAdapter.readOnly||this.relationAdapter.capabilities.relationAuthoring===false||this.relationAdapter.mutationFence&&!this.relationAdapter.mutationFence()))return false;
    return this._removalComparable(this._captureRemovalFrame())===this._removalComparable(redo?frame.before:frame.after);
  }
  restoreRemoval(redo=false){
    this._assertMutable();if(!this.removalHistoryAvailable(redo))return {ok:false,code:'SCENARIO_REMOVAL_HISTORY_STALE'};
    const from=redo?this._removalFuture:this._removalPast,to=redo?this._removalPast:this._removalFuture,frame=from.at(-1);
    this._installRemovalFrame(redo?frame.after:frame.before);from.pop();to.push(frame);
    return {ok:true,mutated:true,receipt:this._receipt('scenarios.author',{operation:redo?'redoRemoval':'undoRemoval'}),snapshot:this.snapshot()};
  }
  author(patch:Partial<ScenarioDefinition>&ScenarioOperation={}){
    this._assertMutable();
    const createdId=patch.op==='addElement'?patch.element?.id:patch.op==='addPhase'?'phase:'+patch.phase?.id:null,placement=createdId?this.creationPosition?.(createdId):null;if(placement&&![placement.x,placement.y].every(Number.isFinite))throw Error('SPATIAL_CREATION_POSITION_INVALID');
    if(patch.expectedVersion!==undefined&&patch.expectedVersion!==this.version)throw Error('STALE_SCENARIO_VERSION');
    if(patch.op==='transferSelection')return this.transferSelection(patch);
    const priorDefinition=clone(this.definition),priorSelection=clone(this.selection),removal=['removePhase','removeElement','removeSelection'].includes(patch.op),beforeRemoval=removal?this._captureRemovalFrame():null;let afterRemoval=null;
    try{
      if(patch?.op)this._applyOperation(patch);
      else{
        for(const key of Object.keys(patch))if(!['title','roles','phases','environment','enterpriseRef','rules','observability','completion','references','expectedVersion','route'].includes(key))throw Error('SCENARIO_FIELD_OUT_OF_SCOPE:'+key);
        const {expectedVersion:ignored,route:ignoredRoute,...fields}=patch;
        this.definition={...this.definition,...clone(fields)};
      }
      const errors=structuralErrors(this.definition);if(errors.length)throw Error(errors[0]);
      if(removal)afterRemoval=this._planRemovalFrame(beforeRemoval);
      else {const ids=new Set(this.definition.phases.flatMap(p=>p.elements.map(e=>e.id)));if((this.relationAdapter?.records||this.relationWorking?.records||[]).some(r=>!ids.has(r.source)||!ids.has(r.target)))throw Error('SCENARIO_PROTECTED_RELATION_DEPENDENCY');}
    }catch(error){this.definition=priorDefinition;this.selection=priorSelection;throw error}
    if(JSON.stringify(priorDefinition)===JSON.stringify(this.definition))return {ok:true,mutated:false,snapshot:this.snapshot()};
    if(removal){this._installRemovalFrame(afterRemoval);const retainedBefore=retainSpatialHistoryValue(beforeRemoval,this._removalPast.at(-1)?.after),retainedAfter=retainSpatialHistoryValue(this._captureRemovalFrame(),retainedBefore);this._removalPast.push({before:retainedBefore,after:retainedAfter});this._removalFuture=[];return {ok:true,mutated:true,receipt:this._receipt('scenarios.author',{operation:patch.op}),snapshot:this.snapshot()};}
    if(this.relationAdapter){const prior=new Map(this.relationAdapter.nodes.map(node=>[node.id,node]));this.relationAdapter.nodes=this.definition.phases.flatMap(phase=>(phase.elements||[]).map(element=>({...prior.get(element.id),id:element.id,label:element.title||element.id})));}
    this.version++;this.lifecycle='DIRTY';if(placement)recordSpatialCreation(this,this.definition.id,createdId,placement);this.validationStatus='UNVALIDATED';this.bindingStatus='UNBOUND';return {receipt:this._receipt('scenarios.author',{operation:patch?.op||'patch'}),snapshot:this.snapshot()};
  }
  publish({digest=null,validationContext={}}:{digest?:string;validationContext?:ScenarioValidationContext}={}){if(this.pendingPublication)return commitW03Publication(this);if(this.lifecycle==='PUBLISHED'&&this.publicationVerified)return freeze({ok:true,mutated:false,snapshot:this.snapshot()});const validation=this.validate(validationContext);if(!validation.ok)return freeze({ok:false,code:'SCENARIO_VALIDATION_REQUIRED_BEFORE_PUBLISH',validation,mutated:false});return commitW03Publication(this,{availableCapabilities:validationContext.availableCapabilities||[],binding:validationContext.binding||null});}
  revise({expectedVersion=this.version}={}){
    if(this.pendingPublication||this.publicationPending)throw Error('W03_PUBLICATION_PENDING');if(expectedVersion!==this.version)throw Error('STALE_SCENARIO_VERSION');this.publicationVerified=false;const source=freeze(clone(this.definition)),sourceLifecycle=this.lifecycle,sourceDigest=this.definition.digest||null;if(sourceLifecycle==='PUBLISHED'&&!this.publishedRevisions.some(item=>item.id===source.id&&item.revision===source.revision))this.publishedRevisions.push(source);this.version++;this.definition={...clone(source),revision:revisionAfter(source.revision),digest:null};this.sourceLineage=freeze({id:source.id,revision:source.revision,digest:sourceDigest,lifecycle:sourceLifecycle});this.lifecycle='DRAFT';this.validationStatus='UNVALIDATED';this.bindingStatus='UNBOUND';return {receipt:this._receipt('scenarios.revise',{sourceLineage:this.sourceLineage,successorRevision:this.definition.revision}),snapshot:this.snapshot(),source:source};
  }
  validate({availableCapabilities=[],resolveLab=null,resolveEnterprise=null,binding=null}:ScenarioValidationContext={}){
    const errors=[],results=[],seen=new Set(),phases=Array.isArray(this.definition.phases)?this.definition.phases:[];if(!phases.length)errors.push('phases:required');
    const push=(id,ok,code,reason='')=>{results.push({id,status:ok?'PASS':'BLOCKED',code,reason});if(!ok)errors.push(`${id}:${code}`)};
    push('scenario.title',!!String(this.definition.title||'').trim(),'SCENARIO_TITLE_REQUIRED','Scenario needs an authored title');
    const structural=structuralErrors(this.definition);for(const code of structural)push(`structure.${code}`,false,code,code);
    for(const phase of phases){push(`phase.${phase?.id||'missing'}.identity`,!!phase?.id&&!seen.has(phase.id),'PHASE_ID_INVALID',!phase?.id?'Phase id required':'Phase id duplicated');if(phase?.id)seen.add(phase.id);push(`phase.${phase?.id||'missing'}.name`,!!String(phase?.name||'').trim(),'PHASE_NAME_REQUIRED','Phase name required');for(const item of phase.elements||[]){push(`element.${item?.id||'missing'}.identity`,!!item?.id&&!seen.has(item.id)&&allowedKinds.has(item.kind),'ELEMENT_ID_OR_KIND_INVALID','Element requires unique id and governed kind');if(item?.id)seen.add(item.id);if(item?.kind==='lab'){push(`element.${item.id}.labRef`,!!exactRef(item.labRef),'EXACT_LAB_REVISION_REQUIRED','Portable Lab module must pin id + revision');if(exactRef(item.labRef)){if(typeof resolveLab!=='function')push(`element.${item.id}.labResolved`,false,'LAB_REVISION_RESOLVER_UNBOUND','Pinned Lab revision cannot be treated as resolved without a bound Lab revision resolver');else push(`element.${item.id}.labResolved`,labResolutionAvailable(item.labRef,resolveLab(item.labRef)),'LAB_REVISION_UNAVAILABLE','Pinned Lab revision is unavailable')}}if(item?.kind==='decision')push(`element.${item.id}.condition`,!!String(item.condition||'').trim(),'DECISION_CONDITION_REQUIRED','Decision requires condition')}}
    if(this.definition.enterpriseRef){const ref=this.definition.enterpriseRef;if(typeof resolveEnterprise!=='function')push('enterprise.ref',false,'ENTERPRISE_REVISION_RESOLVER_UNBOUND','Exact Enterprise revision resolver is required');else push('enterprise.ref',enterpriseResolutionAvailable(ref,resolveEnterprise(ref)),'ENTERPRISE_REVISION_UNAVAILABLE','Enterprise revision must resolve to the exact immutable published reference')}
    const required=this.definition.environment?.capabilities||[],available=binding?.capabilities||availableCapabilities||[];for(const cap of required)push(`environment.capability.${cap}`,available.includes(cap),'MISSING_REQUIRED_CAPABILITY',`Required capability ${cap} is unavailable`);
    const requiredDigest=this.definition.environment?.contractDigest||null,boundDigest=binding?.contractDigest||null;if(requiredDigest)push('environment.contractDigest',boundDigest===requiredDigest,'ENVIRONMENT_CONTRACT_DIGEST_MISMATCH',`Expected ${requiredDigest}; got ${boundDigest||'UNBOUND'}`);
    const bindingStatus=errors.some(x=>x.includes('environment.'))?'INCOMPATIBLE':(required.length||requiredDigest)?'COMPATIBLE':'COMPATIBLE';
    return freeze({owner:this.owner,status:errors.length?'VALIDATION_FAILED':'VALIDATED',bindingStatus,ok:!errors.length,errors,requirements:results,mutated:false,queryOnly:true,runtimeProvisioned:false});
  }
  recordValidation(context:ScenarioValidationContext={}){const validation=this.validate(context);this.validationStatus=validation.status;this.bindingStatus=validation.bindingStatus;const receipt=this._receipt('scenarios.validate',{status:this.validationStatus,bindingStatus:this.bindingStatus,errors:[...validation.errors]});return freeze({...validation,mutated:true,receipt})}
  prepare(context:ScenarioValidationContext={}){
    if(this.lifecycle!=='PUBLISHED'||!this.publicationVerified)return freeze({ok:false,code:'SCENARIO_REVISION_NOT_PUBLISHED',reason:'Run preparation requires an exact published Scenario revision.',mutated:false,runStarted:false,deploymentMutated:false,preview:true});
    const validation=this.validate(context);if(!validation.ok)return freeze({ok:false,code:'SCENARIO_VALIDATION_FAILED',validation,mutated:false,runStarted:false,deploymentMutated:false});
    const labRefs=(this.definition.phases||[]).flatMap(p=>(p.elements||[]).filter(x=>x.kind==='lab').map(x=>clone(x.labRef))),manifest=freeze({scenarioRef:{id:this.definition.id,revision:this.definition.revision},enterpriseRef:clone(this.definition.enterpriseRef||null),environmentRequirements:clone(this.definition.environment||{}),environmentBinding:clone(context.binding||{capabilities:context.availableCapabilities||[]}),labRefs,contractDigest:this.definition.environment?.contractDigest||null,preparedFromLifecycle:this.lifecycle});
    return freeze({ok:true,code:'RUN_INPUT_MANIFEST_READY',inputManifest:manifest,scenarioRef:manifest.scenarioRef,environment:manifest.environmentRequirements,labRefs:manifest.labRefs,bindingStatus:validation.bindingStatus,preview:this.lifecycle!=='PUBLISHED',runStarted:false,deploymentMutated:false,canonicalPublication:false,mutated:false});
  }
}
