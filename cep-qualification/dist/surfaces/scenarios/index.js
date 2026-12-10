import {SemanticCommandBus} from '../../foundation/global/commands.js';
import {W03ScenarioDomain} from '../../adapters/scenarios/domain.js';
import {mountScenarioTimelineIdentity} from './presentation.js';
export const SCENARIOS_SURFACE_CONTRACT=Object.freeze({id:'scenarios',workspace:'W03',owner:'W03ScenarioDomain',archetype:'ScenarioAuthoringWorkbench',families:['UnifiedEditor','SpatialInteraction'],interaction:'WORKSPACE_FIRST',centralWiring:'CONTROLLER_CONVERGENCE_REQUIRED'});
export function composeScenariosSurface({domain=new W03ScenarioDomain(),bus=new SemanticCommandBus(),shared={}}                                                                                                               ={}){
  if(!shared.structuredHost||!shared.spatialRelation)throw Error('SCENARIOS_SHARED_STRUCTURED_AND_SPATIAL_REQUIRED');
  const r=(id,label,run,available                            =()=>true)=>{const command=bus.registerCommand(id,domain.owner,label,run);command.available=available;return command;};
  r('scenarios.author','Author Scenario',p=>domain.author(p),()=>domain.storageState==='unavailable'?{enabled:false,code:'SCENARIO_STORAGE_UNAVAILABLE',reason:domain.storageError||'Scenario provider unavailable',availabilityOwner:domain.owner}:domain.pendingPublication||domain.publicationPending?{enabled:false,code:'W03_PUBLICATION_PENDING',reason:'Publication readback is pending; authoring is retained and locked.',availabilityOwner:domain.owner}:domain.lifecycle==='PUBLISHED'?{enabled:false,code:'PUBLISHED_REVISION_IMMUTABLE',reason:'Published Scenario revisions require scenarios.revise before mutation.',availabilityOwner:domain.owner}:true);
  r('scenarios.validate','Validate Scenario',p=>domain.recordValidation(p));
  r('scenarios.publish','Publish validated Scenario revision',p=>domain.publish(p),p=>{
    if(domain.publicationPending)return {enabled:false,code:'W03_PUBLICATION_PENDING',reason:'Publication readback is pending.',availabilityOwner:domain.owner};
    if(domain.pendingPublication)return true;
    if(domain.lifecycle==='PUBLISHED')return true;
    const context=p&&typeof p==='object'&&'validationContext' in p?p.validationContext:p||{};
    const validation=domain.validate(context);
    if(!validation.ok)return {enabled:false,code:'SCENARIO_VALIDATION_REQUIRED_BEFORE_PUBLISH',reason:'Scenario validation and required Lab/provider bindings are required before publish.',errors:validation.errors,availabilityOwner:domain.owner};
    return true;
  });
  r('scenarios.revise','Revise Scenario',p=>domain.revise(p),()=>domain.pendingPublication||domain.publicationPending?{enabled:false,code:'W03_PUBLICATION_PENDING',reason:'Resolve the pending publication before revising.',availabilityOwner:domain.owner}:true);
  r('scenarios.prepare','Prepare Scenario',p=>domain.prepare(p),p=>{if(domain.lifecycle!=='PUBLISHED')return {enabled:false,code:'SCENARIO_REVISION_NOT_PUBLISHED',reason:'Run preparation requires an exact published Scenario revision.',availabilityOwner:domain.owner};return domain.validate(p).ok?true:{enabled:false,code:'SCENARIO_VALIDATION_FAILED',reason:'Scenario validation must pass with exact Lab/provider bindings before preparation.',availabilityOwner:domain.owner}});
  let presentation    =null;
  const surface=Object.freeze({get presentation(){return presentation;},contract:SCENARIOS_SURFACE_CONTRACT,domain,bus,shared,slots:Object.freeze({TOP:'Scenario revision identity + lifecycle',LEFT:'orchestration facets and typed structure',CENTER:'ScenarioAuthoringWorkbench using shared Structured/Spatial owners',RIGHT:'selected phase/event/inject/decision/module/task context',BOTTOM:'validation + environment requirement/binding detail',TOOLBAR:'author/validate/revise/prepare plus typed creation commands',TRANSIENT:'shared transient owner'}),ownerBindings:Object.freeze(['WorkspaceFoundation','StructuredSurfaceHost','StructuredNavigationDescriptorOwner','SpatialInteractionKernel','RelationInteractionOwner','SemanticCommandBus','ContextInspectorHost']),truth:Object.freeze({portableScenario:true,labRefsExactRevision:true,environmentRequirementsDistinctFromBinding:true,publishedRevisionImmutable:true}),platformTruth:Object.freeze({activeKeyboardSource:'UNAVAILABLE_FALLBACK',nativeWindow:'UNAVAILABLE',osAlwaysOnTop:'UNAVAILABLE'})});
  try{presentation=mountScenarioTimelineIdentity(surface)}catch(error){if(typeof console!=='undefined')console.warn('scenario timeline identity not mounted',error)}
  return surface;
}
