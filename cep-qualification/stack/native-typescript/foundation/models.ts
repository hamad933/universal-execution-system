import type {SpatialCollection} from './spatial/collections.js'; // Spatial frames retain their container membership.
import {SpatialSelectionNavigationKernel,createSpatialProjectionDescriptor,type SpatialProjectionDescriptor} from './spatial/selection-kernel.js';
import {SpatialInteractionKernel} from './spatial/interaction-kernel.js';
import {SemanticCommandBus} from './global/commands.js';
import {ScopedPreferencesOwner,PREFERENCE_DEFINITIONS} from './global/preferences/store.js';
export {PREFERENCE_DEFINITIONS} from './global/preferences/store.js';
export type CommandId = string;
export type ScopeKey = string;
export type Point = {x:number;y:number};
                               
                              
                                        
                               
                              
                                        
                               
                              
                                        
                               
                              
                                        
                               
                              
                                        
/** Pure shared mechanisms. No domain entities, host process, network or product backend. */
export const clone =    (x  )   => structuredClone(x);
export const clamp = (x       ,a       ,b       )        => Math.min(b,Math.max(a,x));
export class CommandRegistry {
  bus:SemanticCommandBus;
  constructor(bus=new SemanticCommandBus()){this.bus=bus;}
  get commands(){return this.bus.commands;} get receipts(){return this.bus.receipts;} get sequence(){return this.bus.sequence;}
  register(id,owner,label,run,available=()=>true){return this.bus.registerCommand(id,owner,label,run,available);}
  availability(id,p={}){return this.bus.availability(id,p);}
  execute(id,p={}){return this.bus.execute(id,p);}
  items(p={}){return this.bus.items(p);}
}
export class CapabilityRegistry {
  bus:SemanticCommandBus;
  constructor(bus=new SemanticCommandBus()){this.bus=bus;}
  get capabilities(){return this.bus.capabilities;}
  register(id,owner,resolve,unavailableReason='Capability unavailable'){return this.bus.registerCapability(id,owner,resolve,unavailableReason);}
  inspect(id,context={}){return this.bus.inspectCapability(id,context);}
}
export class ActionSurfaceRegistry {
  readonly commands: CommandRegistry | SemanticCommandBus;
  readonly bus: SemanticCommandBus;
  constructor(commands: CommandRegistry | SemanticCommandBus){
    this.commands=commands;
    this.bus=commands instanceof CommandRegistry ? commands.bus : commands;
    if(!this.bus?.registerActionSurface)throw Error('SEMANTIC_COMMAND_BUS_REQUIRED');
  }
  get surfaces(){return this.bus.actionSurfaces;}
  register(id,owner,descriptor){return this.bus.registerActionSurface(id,owner,descriptor);}
  validate(){return this.bus.validateActionSurfaces();}
}
export const ACTION_AVAILABILITY_CONTRACT=Object.freeze({id:'ActionAvailability',version:'1.2.1',compatibility:'SEMVER'});
const BUILTIN_ACTION_POLICIES=Object.freeze({
  connect:{id:'connect',selection:{min:2,max:2,bulkWhen:({selection,domain})=>selection.length>2&&domain?.bulkRelationSemantics?.deterministic===true},activeModes:['author'],domainCapability:'relationAuthoring',domainPredicate:({domain,selection,activeMode,canonicalState})=>domain?.connectionAvailability?.(selection,activeMode,{canonicalState})||{enabled:false,reason:'Relation adapter does not declare endpoint compatibility',code:'ADAPTER_CONTRACT_MISSING'},hideOnSelectionFailure:true},
  delete:{id:'delete',selection:{min:1},activeModes:['author'],destructive:true},
  align:{id:'align',selection:{min:2},activeModes:['author'],mixedTypePolicy:'allow'},
  inspect:{id:'inspect',selection:{min:1},activeModes:['author','recorded','review'],destructive:false}
});
/** Generic availability policy shared by presentation and SemanticCommand preflight. */
export class ActionAvailabilityCore {
  // Shared registry identity, not a second command or domain owner.
  policies: Map<string, Record<string, any>>;
  constructor(policies={}){this.policies=new Map(Object.entries(BUILTIN_ACTION_POLICIES).map(([id,policy])=>[id,{...policy,selection:{...(policy.selection||{})}}]));for(const [id,policy] of Object.entries(policies))this.register(id,policy);}
  register(action,policy){if(!action||!policy)throw Error('ACTION_POLICY_REQUIRED');this.policies.set(action,{id:action,...policy,selection:{...(policy.selection||{})}});return this;}
  declaration(action,override=null){return {...(this.policies.get(action)||{id:action,selection:{min:1}}),...(override||{}),selection:{...(this.policies.get(action)?.selection||{min:1}),...(override?.selection||{})}};}
  evaluate(action,{selection=[],entities=[],domain=null,activeMode='author',destructivePolicy='allow',commandRegistered=true,commandEnabled=true,domainCapability=true,canonicalState=null,customContext=null}={},override=null){
    const policy=this.declaration(action,override),ids=[...new Set(selection)],selected=entities.filter(entity=>ids.includes(entity.id)),types=[...new Set(selected.map(entity=>entity.type||entity.kind||'unspecified'))];
    const result=(visible,enabled,reason,code,extra={})=>({action,policyId:policy.id||action,visible,enabled,reason,code,selectionCount:ids.length,selectedTypes:types,...extra});
    const selectionRule=policy.selection||{},bulk=typeof selectionRule.bulkWhen==='function'&&selectionRule.bulkWhen({selection:ids,selected,entities,domain,canonicalState,customContext});
    const min=selectionRule.exact??selectionRule.min??0,max=bulk?Infinity:(selectionRule.exact??selectionRule.max??Infinity),countOk=ids.length>=min&&ids.length<=max;
    if(!countOk){const hidden=policy.hideOnSelectionFailure!==false;const reason=bulk?'Selection is outside declared bulk semantics':selectionRule.exact?`Select exactly ${selectionRule.exact} eligible object(s)`:`Selection cardinality must be between ${min} and ${Number.isFinite(max)?max:'unbounded'}`;return result(!hidden,false,reason,ids.length>max&&!bulk?'BULK_SEMANTICS_UNDECLARED':'SELECTION_COUNT');}
    if(selected.length!==ids.length)return result(true,false,'Selection contains an unknown entity','UNKNOWN_ENDPOINT');
    if(policy.acceptedEntityTypes){const accepted=new Set(policy.acceptedEntityTypes),bad=selected.filter(entity=>!accepted.has(entity.type||entity.kind));if(bad.length)return result(true,false,'Selection contains an unsupported entity type','ENTITY_TYPE_NOT_ACCEPTED');}
    if(policy.mixedTypePolicy==='forbid'&&types.length>1)return result(true,false,'Mixed entity types are not allowed for this action','MIXED_TYPES_FORBIDDEN');
    if(policy.activeModes&&!policy.activeModes.includes(activeMode))return result(false,false,'Active mode does not permit this action','MODE_FORBIDS_ACTION');
    if(policy.destructive&&destructivePolicy==='forbid')return result(true,false,'Destructive actions are forbidden by policy','DESTRUCTIVE_POLICY');
    if(!commandRegistered)return result(true,false,'Semantic command is not registered','COMMAND_UNREGISTERED');
    if(commandEnabled===false)return result(true,false,'Semantic command is unavailable','COMMAND_UNAVAILABLE');
    let capability=domainCapability;
    if(typeof policy.domainCapability==='string')capability=capability!==false&&domain?.capabilities?.[policy.domainCapability]===true;
    else if(typeof policy.domainCapability==='function')capability=policy.domainCapability({domain,selection:ids,selected,canonicalState,customContext});
    if(capability===false)return result(true,false,'Domain capability does not permit this action','DOMAIN_CAPABILITY_DISABLED');
    if(typeof policy.canonicalPredicate==='function'){const a=policy.canonicalPredicate({domain,selection:ids,selected,canonicalState,customContext});if(a!==true)return result(true,false,typeof a==='string'?a:a?.reason||'Canonical state does not permit this action',a?.code||'CANONICAL_STATE');}
    if(typeof policy.domainPredicate==='function'){const a=policy.domainPredicate({domain,selection:ids,selected,activeMode,canonicalState,customContext});if(a===false)return result(true,false,'Domain predicate denied this action','DOMAIN_CONSTRAINT');if(a!==true&&a?.enabled!==undefined)return result(true,!!a.enabled,a.reason||'',a.code||(a.enabled?'AVAILABLE':'DOMAIN_CONSTRAINT'));}
    if(typeof policy.customPredicate==='function'){const a=policy.customPredicate({domain,selection:ids,selected,activeMode,canonicalState,customContext});if(a!==true)return result(true,false,typeof a==='string'?a:a?.reason||'Action predicate denied this action',a?.code||'CUSTOM_CONSTRAINT');}
    return result(true,true,'','AVAILABLE');
  }
  commandGuard(action,contextProvider,override=null){return payload=>{const context=contextProvider(payload),availability=this.evaluate(action,context,override);return availability.enabled||availability.reason;};}
}
/** Backward-compatible facade only; canonical owner identity is ScopedPreferencesOwner. */
export class ScopedPreferences extends ScopedPreferencesOwner {}
export type SpatialNodeRecord = {locked?:boolean;spatialGroupId?:string;id:string;x:number;y:number;label?:string;type?:string;kind?:string;representationId?:string;visualizeRepresentation?:boolean;canonicalRef?:{sourceDomain?:string;domain?:string;objectId?:string;projectionObjectId?:string;revision?:string};views?:string[];presentationState?:Record<string,unknown>&{localTreeParentId?:string};sourceUnavailable?:boolean};
export type SpatialRelationRecord = {id:string;label?:string;source:string;target:string;type:string;direction?:string;kind?:string;canonicalProjection?:boolean;views?:string[]};
export type SpatialFrame = {collections?:SpatialCollection[];nodes:SpatialNodeRecord[];edges:SpatialRelationRecord[];camera:{x:number;y:number;zoom:number}}; // Complete geometry and collection checkpoint.
export class SpatialModel {
  collections:SpatialCollection[]=[];
  nodes:SpatialNodeRecord[];edges:SpatialRelationRecord[];camera:SpatialFrame['camera'];history:SpatialFrame[];future:SpatialFrame[];
  snap:boolean;grid:number;activeMode:string;selectionKernel:SpatialSelectionNavigationKernel;interactionKernel:SpatialInteractionKernel;interaction:SpatialInteractionKernel;
  mutationFence:(()=>{enabled:boolean;code:string;reason:string})|null=null;
  projectionFilter:((node:SpatialNodeRecord)=>boolean)|null=null;
  relationProjectionFilter:((edge:SpatialRelationRecord)=>boolean)|null=null;
  constructor(nodes:SpatialNodeRecord[],edges:SpatialRelationRecord[]=[]){this.nodes=clone(nodes);this.edges=clone(edges);this.camera={x:24,y:36,zoom:1};this.history=[];this.future=[];this.snap=true;this.grid=20;this.activeMode='author';this.selectionKernel=new SpatialSelectionNavigationKernel(this.projectionDescriptor());this.interactionKernel=new SpatialInteractionKernel(this);this.interaction=this.interactionKernel;}
  projectedNodes(){return this.projectionFilter?this.nodes.filter(this.projectionFilter):this.nodes;}
  projectedEdges(nodes=this.projectedNodes()){
    const ids=new Set(nodes.map(node=>node.id));
    return this.edges.filter(edge=>ids.has(edge.source)&&ids.has(edge.target)&&(!this.relationProjectionFilter||this.relationProjectionFilter(edge)));
  }
  setProjectionFilter(filter:((node:SpatialNodeRecord)=>boolean)|null){this.projectionFilter=filter;return this.syncSelectionProjection();}
  projectionDescriptor(previous:SpatialProjectionDescriptor|null=null){return createSpatialProjectionDescriptor(this.projectedNodes(),{id:'SpatialModelProjection',owner:'SpatialModelCompatibilityProjection',activeMode:this.activeMode,previous});}
  syncSelectionProjection({retainEquivalent=false}={}){
    const current=this.selectionKernel.descriptor,next=this.projectionDescriptor(retainEquivalent?current:null);
    return next===current?this.selectionKernel.receipt('projection-reconcile'):this.selectionKernel.reconcile(next);
  }
  setActiveMode(mode='author'){return this.interactionKernel.setActiveMode(mode);}
  geometryMutationAvailability(options={}){return this.interactionKernel.geometryMutationAvailability(options);}
  canMutateGeometry(){return this.interactionKernel.canMutateGeometry();}
  get selection():Set<string>{return this.selectionKernel.selected}
  set selection(value:Set<string>){this.selectionKernel.replace([...value],{focus:false,anchor:false,source:'compat-selection-setter'});}
  selectionReceipt(action='compatibility'){return this.selectionKernel.receipt(action)}
  snapshot(scope=null){return this.interactionKernel.snapshot(scope);}
  checkpoint(scope=null){return this.interactionKernel.checkpoint(scope);}
  restore(snapshot,scope=null){return this.interactionKernel.restore(snapshot,scope);}
  undo(scope=null){return this.interactionKernel.undo(scope);}
  redo(scope=null){return this.interactionKernel.redo(scope);}
  select(id,add=false){this.syncSelectionProjection();if(!id){if(!add)this.selectionKernel.clear({source:'compat-select-clear'});return this.selectionReceipt('compat-select-clear')}const node=this.nodes.find(n=>n.id===id),group=!add&&node?.spatialGroupId?this.projectedNodes().filter(n=>n.spatialGroupId===node.spatialGroupId).map(n=>n.id):[id];return add?this.selectionKernel.toggle(id,{source:'compat-select-toggle'}):this.selectionKernel.replace(group,{source:'compat-select-single'});}
  world(x,y){return this.interactionKernel.world(x,y);}
  pan(dx,dy){return this.interactionKernel.pan(dx,dy);}
  zoomAt(f,x,y){return this.interactionKernel.zoomAt(f,x,y);}
  fit(w,h){return this.interactionKernel.fit(w,h);}
  move(ids,dx,dy,scope=null){return this.interactionKernel.move(ids,dx,dy,scope);}
  snapSelection(){return this.interactionKernel.snapSelection();}
  marquee(a,b,add=false,options={}){return this.interactionKernel.marquee(a,b,add,options);}
  align(axis,scope=null){return this.interactionKernel.align(axis,scope);}
  distribute(axis,scope=null){return this.interactionKernel.distribute(axis,scope);}
  relations(intents,scope=null){if(!this.canMutateGeometry())throw Error('MODE_FORBIDS_ACTION');if(!Array.isArray(intents))throw Error('INVALID_RELATION_BATCH');const nodes=new Set(this.nodes.filter(node=>!scope||node[scope]===true).map(node=>node.id)),known=new Set(this.edges.map(edge=>edge.id)),staged=[];let sequence=this.edges.length+1;for(const intent of intents){const {source,target,type,direction='directed'}=intent;if(!['directed','bidirectional'].includes(direction))throw Error('INVALID_DIRECTION');if(source===target||!nodes.has(source)||!nodes.has(target))throw Error('INVALID_ENDPOINTS');if(!['relates','depends','connects'].includes(type))throw Error('INVALID_RELATION_TYPE');let id=intent.id;if(id&&known.has(id))throw Error('DUPLICATE_RELATION_ID');if(!id){while(known.has('edge-'+sequence))sequence++;id='edge-'+sequence++;}known.add(id);staged.push({id,source,target,type,direction,kind:'representation'});}if(!staged.length)return [];if(this.checkpoint(scope)===false)throw Error('SPATIAL_HISTORY_UNAVAILABLE');for(const edge of staged)this.edges.push(edge);return staged;}
  relation(source,target,type,direction='directed',id=null,scope=null){if(!id)return this.relations([{source,target,type,direction}],scope)[0];if(!['directed','bidirectional'].includes(direction))throw Error('INVALID_DIRECTION');if(source===target||!this.nodes.some(n=>n.id===source)||!this.nodes.some(n=>n.id===target))throw Error('INVALID_ENDPOINTS');if(!['relates','depends','connects'].includes(type))throw Error('INVALID_RELATION_TYPE');let nextId=this.edges.length+1;while(this.edges.some(e=>e.id===`edge-${nextId}`))nextId++;if(id&&!this.edges.some(e=>e.id===id))throw Error('UNKNOWN_EDGE');this.checkpoint(scope);const e={id:id||`edge-${nextId}`,source,target,type,direction,kind:'representation'};if(id){const i=this.edges.findIndex(e=>e.id===id);if(i<0){this.history.pop();throw Error('UNKNOWN_EDGE')}this.edges[i]=e}else this.edges.push(e);return e;}
}
export class SessionPresentation {
  sessions:Array<{id:string}>;active:string|null;mode:string;minimized:boolean;geometry:{x:number;y:number;width:number;height:number};
  constructor(){this.sessions=[];this.active=null;this.mode='dock';this.minimized=false;this.geometry={x:100,y:150,width:650,height:360};}
  attach(session){if(!this.sessions.some(s=>s.id===session.id))this.sessions.push(session);this.active=session.id;this.minimized=false;return session;}
  present(mode){if(!['dock','float','split'].includes(mode))throw Error('INVALID_PRESENTATION');this.mode=mode;}
  reorder(id,delta){const i=this.sessions.findIndex(s=>s.id===id),j=clamp(i+delta,0,this.sessions.length-1);if(i<0)return;const [s]=this.sessions.splice(i,1);this.sessions.splice(j,0,s);}
  select(id){if(!this.sessions.some(s=>s.id===id))throw Error('UNKNOWN_SESSION');this.active=id;}
  detach(id){this.sessions=this.sessions.filter(s=>s.id!==id);if(this.active===id)this.active=this.sessions[0]?.id||null;}
}
