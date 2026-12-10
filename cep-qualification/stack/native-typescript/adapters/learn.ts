import {cloneStructuredValue as clone,StructuredDocumentDomainAdapter} from '../foundation/structured.js';
import {productText as T} from '../foundation/global/preferences/language-policy.js';
import {StructuredNavigationDescriptorOwner,createStructuredOutlinePresentationDescriptor} from '../foundation/structured/outline-descriptor.js';
import {renderStructuredOutline,resolveStructuredOutlineKeyboardIntent} from '../foundation/structured/outline-host.js';
import {createStructuredStickyNoteRuntimeComposition} from './library-note-runtime-composition.js';
import {learnNoteBindingInput} from './note-binding-domains.js';
import type {DomainWorkingStateClient} from './persistence/domain-state-client.js';

const progressToken=value=>{if(value?.schema==='cep.learn.working.v1')value={...value,relatedReferences:value.relatedReferences??[],practiceDeclaration:value.practiceDeclaration??null};return JSON.stringify((function sorted(v){return v&&typeof v==='object'?Array.isArray(v)?v.map(sorted):Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,sorted(v[k])])):v})(value));};
const unsafeTruth=value=>/(FIXTURE|DEMO|SYNTHETIC|HARNESS|PROOF|NON_PRODUCTION|ACCEPTANCE_SEED|NOT_CANONICAL_RUNTIME_IMPORT)/i.test(String(value||''));
/* Two-tier Learn source admission (W02-LEARN LRN-1):
   tier 1 — the source's own `classification` declares the ARTIFACT to be a fixture/demo/synthetic/harness/proof
            artifact → hard admission error, no composition object is ever created from it (throws, mirroring
            Library's assertGenuineLibrarySource → LIBRARY_FIXTURE_SOURCE_FORBIDDEN);
   tier 2 — a product/runtime classification whose provenance `truth` (or a non-production marker such as
            ACCEPTANCE_SEED / NON_PRODUCTION / NOT_CANONICAL_RUNTIME_IMPORT) is non-canonical → composition
            succeeds in a truthful UNAVAILABLE state with rejectionReason LEARN_FIXTURE_OR_SYNTHETIC_SOURCE_FORBIDDEN,
            never synthetic learning content (C5-002 / A12-PF-002 / d08 A03-PF-014, N3).
   Both tiers carry the identical rejection code. */
const fabricatedArtifact=value=>/(FIXTURE|DEMO|SYNTHETIC|HARNESS|PROOF)/i.test(String(value||''));
const unavailableDocument=()=>({id:'learn-unavailable',revision:'UNAVAILABLE',title:'Learning source unavailable',tags:['Learning','Unavailable'],blocks:[{id:'learn-unavailable-p1',type:'paragraph',html:'Learning source is not bound. This placeholder is not canonical learning content and is not editable.'}]});
const unavailableSource=(source,reason)=>({available:false,truth:reason==='LEARN_PROVIDER_UNBOUND'?'UNAVAILABLE_PROVIDER_UNBOUND':'UNAVAILABLE',classification:'UNAVAILABLE',providerRef:source?.providerRef||null,rejectionReason:reason,rejectedSource:{truth:String(source?.truth||source?.sourceTruth||'UNAVAILABLE'),classification:String(source?.classification||source?.kind||'UNAVAILABLE'),reason},activity:{id:'learn-unavailable',revision:1,title:'Learning source unavailable',kind:'unavailable',editable:false,prerequisiteState:'UNKNOWN'},document:unavailableDocument()});
const normalizeSource=(source,{allowTestSource=false}={})=>{
  if(!source)return unavailableSource(source,'LEARN_PROVIDER_UNBOUND');
  const admitted=allowTestSource===true&&source.testOnly===true;
  if(!admitted&&fabricatedArtifact(source.classification))throw Error('LEARN_FIXTURE_OR_SYNTHETIC_SOURCE_FORBIDDEN: '+String(source.classification));
  if((unsafeTruth(source.classification)||unsafeTruth(source.truth))&&!admitted)return unavailableSource(source,'LEARN_FIXTURE_OR_SYNTHETIC_SOURCE_FORBIDDEN');
  if(!source.activity?.id||source.activity.revision===undefined||!source.document?.id||!source.document?.revision||!Array.isArray(source.document?.blocks))return unavailableSource(source,'LEARN_EXACT_CANONICAL_SOURCE_REQUIRED');
  return {available:true,truth:String(source.truth||'BOUND_CANONICAL_LEARNING_SOURCE'),classification:String(source.classification||'PRODUCT_RUNTIME_BOUND_SOURCE'),providerRef:source.providerRef||null,activity:clone(source.activity),document:clone(source.document)};
};

type LearnActivity = {
  id: string;
  revision: string | number;
  title: string;
  kind: string;
  editable?: boolean;
  prerequisiteState?: string;
};
type LearnSource = {
  available: boolean;
  truth: string;
  classification: string;
  providerRef: unknown;
  rejectionReason?: string;
  rejectedSource?: {reason: string; truth: string; classification: string};
  activity: LearnActivity;
  document: {readOnly?:boolean;id: string; revision: string; title: string; tags: string[]; blocks: Array<{id: string; type: string; html?: string; dir?: string}>}; // Bound source material.
};
type LearnAttempt = {
  id: string;
  activityId: string;
  activityRevision: string | number;
  revision: string | number;
  actor: string;
  state: 'IN_PROGRESS' | 'SUBMITTED';
  answer: string;
  sourceSnapshot: {activityId: string; activityRevision: string | number; title: string; kind: string};
  feedback?: string;
  score?: string;
};

/** Thin Learn-domain owner. Shared workbench/editor mechanics remain Foundation-owned. */
export class LearnAdapter {
  presentationMode:'document'|'practice'='document';
  relatedReferences:Array<{documentId:string;revisionId:string;title:string;kind?:'library-resource'|'related-learning';relationId?:string;version?:number;unavailableReason?:string}>=[];
  workingSnapshotRestored=false;referenceHydrationPending=false;referenceHistoryHydrated=false;referenceCarryForward:any=null;
  referenceAvailability=new Map<string,string>();
  practiceDeclaration:{id:string;sourceRevision:string;prompt:string}|null=null;
  owner: 'LearnAdapter';
  source: LearnSource;
  sourceAvailable: boolean;
  activity: LearnActivity;
  attempt: LearnAttempt | null;
  attemptHistory: LearnAttempt[];
  saveInFlight: Promise<any> | null = null;
  saveInFlightToken: string | null = null;
  workingPersistenceBinding:any=null;
  previousRevisionAttempts: LearnAttempt[] = [];
  historyReadback: {status:string;revisionsChecked:number;revisionsWithAttempts:number;unavailable:number} = {status:'NOT_CHECKED',revisionsChecked:0,revisionsWithAttempts:0,unavailable:0};
  progress: 'INCOMPLETE' | 'COMPLETE';
  sequence: number;
  structured: StructuredDocumentDomainAdapter | null;
  navigation: StructuredNavigationDescriptorOwner | null;
  noteRuntime: ReturnType<typeof createStructuredStickyNoteRuntimeComposition> | null;
  noteRouteBound: boolean;
  workingPersistenceBound: boolean;
  committedLearnAttemptId: string | null;
  committedLearnProof: {revision: number; payload: string; attemptId: string; readback: true} | null;
  savePending: boolean;
  saveError: string | null = null;
  persistence: DomainWorkingStateClient | null = null;
  sourceRevision: string | null = null;

  constructor({source=null,noteRuntime=null,noteRouteBound=false,allowTestSource=false}={}){
    this.owner='LearnAdapter';this.source=normalizeSource(source,{allowTestSource});this.sourceAvailable=this.source.available;
    this.activity=clone(this.source.activity);this.attempt=null;this.attemptHistory=[];this.progress='INCOMPLETE';this.sequence=0;this.structured=null;this.navigation=null;this.noteRuntime=noteRuntime;this.noteRouteBound=noteRouteBound===true;this.workingPersistenceBound=false;this.committedLearnAttemptId=null;this.committedLearnProof=null;this.savePending=false;
  }
  createStructuredAdapter(){
    if(this.structured)return this.structured;
    const document=clone(this.source.document);
    this.structured=new StructuredDocumentDomainAdapter({
      owner:'LearnAdapter',domainKind:'learn',document,
      metadata:{surface:'learn',domainOwner:'LearnAdapter',activityId:this.activity.id,activityRevision:this.activity.revision,libraryIndependent:true,persistence:this.workingPersistenceBound?'LOCAL_DURABLE_WORKING_STATE':'UNCONFIGURED_LOCAL_WORKING_STATE',consumerTruth:this.source.truth,sourceAvailability:this.sourceAvailable?'AVAILABLE':'UNAVAILABLE'},
      sourceBinding:{sources:this.sourceAvailable?[{id:this.activity.id,title:this.activity.title,kind:'LearningActivity',revision:this.activity.revision,status:'BOUND'}]:[],truth:this.source.truth,classification:this.source.classification,providerRef:this.source.providerRef},
      noteBinding:{route:'PERSONAL:CEP/W02/learn'}
    });
    this.navigation=new StructuredNavigationDescriptorOwner({adapter:this.structured});
    return this.structured;
  }
  sourceAvailability(){return this.sourceAvailable?{enabled:true,code:'AVAILABLE',reason:'',availabilityOwner:'LearnAdapter'}:{enabled:false,code:'LEARN_CANONICAL_SOURCE_UNAVAILABLE',reason:this.source.rejectedSource?.reason||'No canonical learning-object source is bound; local fallback content is not product truth.',availabilityOwner:'LearnAdapter',rejectedSource:clone(this.source.rejectedSource||null)};}
  bindNoteRuntime(noteRuntime,{routeBound=false}={}){if(!noteRuntime||noteRuntime.owner!=='StructuredStickyNoteRuntimeComposition')throw Error('LEARN_SHARED_STRUCTURED_STICKY_RUNTIME_REQUIRED');this.noteRuntime=noteRuntime;this.noteRouteBound=routeBound===true;return this.noteCapability();}
  noteCapability({routeBound=this.noteRouteBound}={}){if(!this.sourceAvailable)return {enabled:false,code:'LEARN_CANONICAL_SOURCE_UNAVAILABLE',reason:'No canonical learning object is bound for linked-note context.',availabilityOwner:'LearnAdapter',familyAvailable:false,finalRouteBound:routeBound===true};if(!this.noteRuntime)return {enabled:false,code:'STRUCTURED_STICKY_RUNTIME_UNAVAILABLE',reason:'Shared Structured Sticky runtime is not composed.',availabilityOwner:'LearnAdapter',familyAvailable:false,finalRouteBound:routeBound===true};return this.noteRuntime.capability({sourceAvailable:true,routeBound});}
  createLinkedNote({noteId=`learn-note-${++this.sequence}`,title='',titleDirection='auto',blockId=null,sourceRange=null,blocks=null,contextLens='notes',open=true,pinned=false}={}){
    if(!this.sourceAvailable)return {ok:false,status:'LEARN_CANONICAL_SOURCE_UNAVAILABLE',capability:this.noteCapability()};
    if(!this.noteRuntime)return {ok:false,status:'STRUCTURED_STICKY_RUNTIME_UNAVAILABLE',capability:this.noteCapability()};
    const firstBlockId=blockId||this.source.document.blocks?.[0]?.id||null,note={id:String(noteId),title:String(title),titleDirection,binding:{documentId:this.source.document.id,objectId:this.activity.id,blockId:firstBlockId,sourceRange,route:'PERSONAL:CEP/W02/learn',domainRef:{surface:'learn',objectId:this.activity.id}},working:{blocks:clone(blocks||[{id:`${noteId}-p1`,type:'paragraph',html:''}]),history:[],historyIndex:-1,selectedBlock:null,dirty:true},window:{closed:open!==true,pinned:pinned===true}};
    const adapter=this.noteRuntime.ensure(note,{owningSurfaceContext:{surfaceId:'learn',domainKind:'learn',route:note.binding.route,documentId:note.binding.documentId,objectId:note.binding.objectId,blockId:firstBlockId,sourceRange,contextLens,selectionFocus:{blockId:firstBlockId,sourceRange}}});
    return {ok:true,status:'D05_FAMILY_CAPABILITY_IMPLEMENTED_AND_FALSIFIED',classification:'REAL_PRODUCTION_COMPOSITION_HARNESS__NOT_FINAL_ROUTE_BINDING',finalProductRouteBinding:this.noteRouteBound?'BOUND':'PENDING_D13',note,adapter,capability:this.noteCapability()};
  }
  collapsedOutlineIds=new Set<string>();
  private mountedOutlineProjections=new WeakMap<HTMLElement,{blocks:unknown;key:string;result:ReturnType<typeof renderStructuredOutline>}>();
  outlineDescriptor({query=''}={}){
    if(!this.structured)this.createStructuredAdapter();
    const selected=new Set(this.structured.selectedFragmentIdentity?.().blockIds||[]),outline=this.navigation.outline();
    const project=item=>({id:item.descriptorId,kind:item.kind==='heading'?'journey-stage':'journey-activity-step',label:item.label,iconKey:item.kind==='heading'?'i-journey':'i-activity',blockId:item.target.blockId,journeyStage:item.kind});
    // A real material made only of paragraphs still has a navigable structure.
    // Heading-only projection previously made these valid records look empty.
    const blocks=this.structured.transactionOwner.readonlySnapshot().blocks;
    const materialNode=block=>({id:`learn-block-${block.id}`,kind:'material-block',label:String(block.codeText||block.html?.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ')||block.title||block.type).trim().slice(0,100)||block.type,iconKey:'i-activity',blockId:block.id});
    const describe:(item:any)=>ReturnType<typeof materialNode>&{journeyStage?:string}=outline.hierarchy.length?project:materialNode,nodes:any[]=[];
    const pending=[{source:outline.hierarchy.length?outline.hierarchy:blocks,target:nodes}];
    while(pending.length){
      const {source,target}=pending.pop()!;
      for(const item of source){
        const {id,blockId,journeyStage,...presentation}=describe(item),children:any[]=[];
        target.push({id,...presentation,selected:selected.has(blockId),current:selected.has(blockId),expanded:!this.collapsedOutlineIds.has(id),forceExpanded:!!query,activationDataset:{blockId,journeyStage},children});
        if(item.children?.length)pending.push({source:item.children,target:children});
      }
    }
    return createStructuredOutlinePresentationDescriptor({mode:'hierarchy',ariaLabel:T('أقسام المادة التعليمية','Learn material sections'),query,nodes,summary:{kind:'count',text:T(`${nodes.length} قسم`,`${nodes.length} section(s)`)}});
  }
  journeyDescriptor(){return {semanticOwner:'JourneyNavigationOwner',journeyBound:true,activityId:this.activity.id,activityTitle:this.activity.title,progress:this.progress,mastery:'NOT_INFERRED',gradingProvider:'UNAVAILABLE'};}
  mountOutline(host,{query='',onActivate=null}={}){
    if(!host)throw Error('LEARN_OUTLINE_HOST_REQUIRED');
    if(!this.structured)this.createStructuredAdapter();
    const render=()=>{
      const blocks=this.structured.transactionOwner.readonlySnapshot().blocks;
      const key=JSON.stringify([query,this.structured.selectedFragmentIdentity?.().blockIds,[...this.collapsedOutlineIds],this.navigation.policy()]);
      const previous=this.mountedOutlineProjections.get(host);
      if(previous?.blocks===blocks&&previous.key===key){
        host.setAttribute('aria-label',T('أقسام المادة التعليمية','Learn material sections'));
        return previous.result;
      }
      const result=renderStructuredOutline(host,this.outlineDescriptor({query}),{document:host.ownerDocument,flatAfterDepth:32});
      this.mountedOutlineProjections.set(host,{blocks,key,result});
      return result;
    };
    const activate=item=>{const blockId=item?.dataset?.blockId;if(!blockId)return false;this.structured.selectBlocks([blockId]);onActivate?.(blockId);return true;};
    const toggle=(item,expanded=item.getAttribute('aria-expanded')!=='true')=>{const id=item.dataset.treeId,scroll=host.parentElement?.scrollTop||0;if(expanded)this.collapsedOutlineIds.delete(id);else this.collapsedOutlineIds.add(id);render();host.querySelector(`[data-tree-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});if(host.parentElement)host.parentElement.scrollTop=scroll;};
    host.onclick=event=>{const item=event.target.closest?.('.treeitem');if(!item)return;if(item.dataset.hasChildren==='true')toggle(item);else activate(item)};
    host.onkeydown=event=>{
      const item=event.target.closest?.('.treeitem');if(!item||event.isComposing)return;
      const items=[...host.querySelectorAll('.treeitem')],parentBranch=item.closest('.treebranch')?.parentElement?.closest('.treebranch');
      const parentId=item.dataset.treeParentId||parentBranch?.querySelector(':scope > .tree-row-frame > .treeitem')?.dataset?.treeId||null;
      const intent=resolveStructuredOutlineKeyboardIntent({key:event.key,item,items,hasChildren:item.dataset.hasChildren==='true',expanded:item.getAttribute('aria-expanded')==='true',parentId});
      if(!intent.handled)return;event.preventDefault();
      if(intent.action==='focus'||intent.action==='focus-id'){
        const target=intent.action==='focus'?intent.target:host.querySelector(`[data-tree-id="${CSS.escape(intent.targetId)}"]`);
        if(target){for(const row of items)row.tabIndex=row===target?0:-1;target.focus();}
      }else if(intent.action==='expand'||intent.action==='collapse')toggle(item,intent.action==='expand');
      else if(intent.action==='activate'){if(item.dataset.hasChildren==='true')toggle(item);else activate(item);}
    };
    return render();
  }
  openActivity(){const availability=this.sourceAvailability();if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,masteryWrite:false};const before=this.learningProgress();return {ok:true,status:'LEARNING_ACTIVITY_OPEN',activity:clone(this.activity),prerequisiteNavigationLocked:false,progressBefore:before.state,progressAfter:this.learningProgress().state,masteryWrite:false};}
  editability(){const source=this.sourceAvailability();if(!source.enabled)return source;if(this.activity.editable!==true)return {enabled:false,code:'LEARN_ACTIVITY_NOT_EDITABLE',reason:'Selected learning object does not permit Structured authoring',availabilityOwner:'LearnAdapter'};return {enabled:true,code:'AVAILABLE',reason:'',availabilityOwner:'LearnAdapter'};}
  sourceRevisionAvailability(){const localSource=this.source.classification==='LOCAL_WORKING_LEARNING_SOURCE'&&this.activity.id===this.source.document.id,current=this.structured?.committedRevision||this.source.document.revision;return !localSource||current===this.source.document.revision?{enabled:true,code:'AVAILABLE',reason:'',availabilityOwner:'LearnAdapter'}:{enabled:false,code:'LEARN_CURRENT_SOURCE_REOPEN_REQUIRED',reason:T('أعد فتح مصدر التعلّم المحفوظ قبل بدء التدريب على المراجعة المحدّثة.','Reopen the saved learning source before practicing its updated revision.'),availabilityOwner:'LearnAdapter'};}
  practiceAvailability(){if(this.activity.kind==='STORED_MATERIAL'&&this.practiceDeclaration?.sourceRevision!==this.source.document.revision)return {enabled:false,code:'LEARN_MATERIAL_HAS_NO_PRACTICE_DECLARATION',reason:T('المادة متاحة للقراءة؛ لا توجد لها مواصفات تدريب محفوظة.','Material is readable; no stored practice declaration exists.'),availabilityOwner:'LearnAdapter'};const source=this.sourceAvailability();if(!source.enabled)return source;return this.sourceRevisionAvailability();}
  reviewAvailability(){const source=this.sourceAvailability();if(!source.enabled)return source;if(!this.attempt)return {enabled:false,code:'LEARN_ATTEMPT_REQUIRED',reason:'A current exact learning attempt is required.',availabilityOwner:'LearnAdapter'};if(this.attempt.activityId!==this.activity.id||this.attempt.activityRevision!==this.activity.revision||!this.sourceRevisionAvailability().enabled)return {enabled:false,code:'LEARN_CURRENT_ATTEMPT_REVISION_REQUIRED',reason:'The previous attempt remains in history but cannot complete the current revision.',availabilityOwner:'LearnAdapter'};return {enabled:true,code:'AVAILABLE',reason:'',availabilityOwner:'LearnAdapter'};}
  preparePractice(prompt:string){const source=this.sourceAvailability();if(!source.enabled||this.source.document.readOnly===true)return {ok:false,code:'LEARN_PRACTICE_PREPARATION_UNAVAILABLE'};if(!String(prompt).trim())return {ok:false,code:'LEARN_PRACTICE_PROMPT_REQUIRED'};this.practiceDeclaration={id:'practice-'+crypto.randomUUID(),sourceRevision:this.source.document.revision,prompt:String(prompt).trim()};return {ok:true,declaration:clone(this.practiceDeclaration),externalAssessment:false,masteryWrite:false};}
  start(){const availability=this.practiceAvailability();if(!availability.enabled)return {ok:false,status:availability.code,reason:availability.reason,mutated:false};if(this.attempt?.state==='SUBMITTED'){this.attemptHistory.push(clone(this.attempt));this.attempt=null;}if(!this.attempt)this.attempt={id:`attempt-${++this.sequence}`,activityId:this.activity.id,activityRevision:this.activity.revision,revision:this.activity.revision,actor:'LOCAL_SESSION',state:'IN_PROGRESS',answer:'',sourceSnapshot:{activityId:this.activity.id,activityRevision:this.activity.revision,title:this.activity.title,kind:this.activity.kind}};this.progress='INCOMPLETE';return clone(this.attempt);}
  async attachStoredReference({documentId,kind='library-resource',sourceDocumentId=null}:any,client:any){
    if(this.referenceHydrationPending)return {ok:false,code:'LEARN_REFERENCES_LOADING'};
    if(!this.sourceAvailable||sourceDocumentId&&sourceDocumentId!==this.source.document.id)return {ok:false,code:'LEARN_REFERENCE_SOURCE_CHANGED'};
    if(!['library-resource','related-learning'].includes(kind)||documentId===this.source.document.id)return {ok:false,code:'LEARN_REFERENCE_KIND_OR_TARGET_INVALID'};
    const catalog=await client.listDocuments(),sourceKind=kind==='related-learning'?'learn':'library';
    if(catalog?.ok!==true||!catalog.documents?.some(row=>row.document_id===documentId&&row.source_kind===sourceKind))return {ok:false,code:'LEARN_REFERENCE_TARGET_DOMAIN_MISMATCH'};
    const read=await client.readDocument(documentId);if(read?.ok!==true||read.document?.id!==documentId||read.document.revision!==read.revisionId)return {ok:false,code:'LEARN_REFERENCE_READBACK_REQUIRED'};
    const existing=this.relatedReferences.find(row=>row.documentId===documentId);
    if(existing&&(existing.kind||'library-resource')!==kind)return {ok:false,code:'LEARN_REFERENCE_KIND_CONFLICT'};
    if(!existing)this.relatedReferences.push({documentId,revisionId:read.revisionId,title:read.document.title,kind,relationId:'learn-reference-'+crypto.randomUUID(),version:1});
    const receipt=await this.saveWorking();return {...receipt,referenceKind:kind,sourceDocumentId:this.source.document.id,targetDocumentId:documentId,masteryWrite:false};
  }
  async detachStoredReference({documentId,expectedVersion}:any){
    if(!this.sourceAvailable||this.referenceHydrationPending)return {ok:false,code:'LEARN_REFERENCE_SOURCE_UNAVAILABLE'};
    const reference=this.relatedReferences.find(row=>row.documentId===documentId);if(!reference)return {ok:false,code:'LEARN_REFERENCE_NOT_FOUND'};
    if(expectedVersion!==(reference.version||1))return {ok:false,code:'LEARN_REFERENCE_VERSION_CONFLICT'};
    this.relatedReferences=this.relatedReferences.filter(row=>row!==reference);return this.saveWorking();
  }
  async refreshStoredReferenceAvailability(client:any){
    const catalog=await client.listDocuments();this.referenceAvailability.clear();
    for(let offset=0;offset<this.relatedReferences.length;offset+=8)await Promise.all(this.relatedReferences.slice(offset,offset+8).map(async reference=>{
      const targetKind=(reference.kind||'library-resource')==='related-learning'?'learn':'library';
      if(!catalog?.ok||!catalog.documents?.some(row=>row.document_id===reference.documentId&&row.source_kind===targetKind)){this.referenceAvailability.set(reference.documentId,'LEARN_REFERENCE_TARGET_DOMAIN_UNAVAILABLE');return;}
      let target:any;try{target=await client.readDocument(reference.documentId);}catch{}
      if(!target?.ok||target.document?.id!==reference.documentId||target.document.revision!==target.revisionId)this.referenceAvailability.set(reference.documentId,'LEARN_REFERENCE_TARGET_UNAVAILABLE');
    }));
    return {ok:!this.referenceAvailability.size,unavailable:[...this.referenceAvailability.keys()],readOnly:true};
  }
  persistenceBinding(){return {activityId:this.activity.id,activityRevision:this.activity.revision,documentId:this.source.document.id,documentRevision:this.source.document.revision,providerRef:this.source.providerRef};}
  workingStateId(){return `${this.activity.id}@${this.activity.revision||this.sourceRevision||'local'}`;}
  workingState(){return {schema:'cep.learn.working.v1',domain:'learn',externalAuthority:false,binding:this.persistenceBinding(),relatedReferences:clone(this.relatedReferences),practiceDeclaration:clone(this.practiceDeclaration),attempt:clone(this.attempt),attemptHistory:clone(this.attemptHistory),progress:this.progress,sequence:this.sequence};}
  restoreWorkingState(payload){
    if(!this.sourceAvailable||payload?.schema!=='cep.learn.working.v1'||payload.domain!=='learn'||payload.externalAuthority!==false||progressToken(payload.binding)!==progressToken(this.persistenceBinding()))throw Error('LEARN_WORKING_SOURCE_IDENTITY_MISMATCH');
    const references=payload.relatedReferences||[];if(!Array.isArray(references)||references.some(r=>!r||typeof r.documentId!=='string'||!r.documentId||typeof r.revisionId!=='string'||typeof r.title!=='string'||r.kind!==undefined&&!['library-resource','related-learning'].includes(r.kind))||new Set(references.map(r=>r.documentId)).size!==references.length)throw Error('LEARN_RELATED_REFERENCES_INVALID');
    const declaration=payload.practiceDeclaration;if(declaration&&(typeof declaration.id!=='string'||!declaration.id||typeof declaration.prompt!=='string'||!declaration.prompt.trim()||declaration.sourceRevision!==this.source.document.revision))throw Error('LEARN_PRACTICE_DECLARATION_INVALID');
    const attempt=payload.attempt,history=payload.attemptHistory===undefined?[]:payload.attemptHistory;
    if(Array.isArray(history)){const ids=[...history.map(row=>row?.id),...(attempt?[attempt.id]:[])];if(new Set(ids).size!==ids.length)throw Error('LEARN_WORKING_ATTEMPT_HISTORY_INVALID');}
    const validAttempt=(entry)=>entry&&typeof entry.id==='string'&&entry.id.length>0&&entry.activityId===this.activity.id&&entry.activityRevision===this.activity.revision&&['IN_PROGRESS','SUBMITTED'].includes(entry.state)&&typeof entry.answer==='string'&&entry.sourceSnapshot?.activityId===this.activity.id&&entry.sourceSnapshot?.activityRevision===this.activity.revision;
    if((attempt!==null&&attempt!==undefined&&!validAttempt(attempt))||!Array.isArray(history)||history.some(row=>!validAttempt(row)||row.state!=='SUBMITTED'))throw Error('LEARN_WORKING_ATTEMPT_INVALID');
    const ids=[...history.map(row=>row.id),...(attempt?[attempt.id]:[])];
    if(new Set(ids).size!==ids.length)throw Error('LEARN_WORKING_DUPLICATE_ATTEMPT_ID');
    const maxId=ids.reduce((max,id)=>{const matched=/^attempt-(\d+)$/.exec(id);return matched?Math.max(max,Number(matched[1])):max;},0);
    if(payload.sequence!==undefined&&(!Number.isSafeInteger(payload.sequence)||payload.sequence<maxId||payload.sequence<0))throw Error('LEARN_WORKING_SEQUENCE_INVALID');
    // Validate in full before changing live state; an invalid restore never erases an earlier attempt.
    this.relatedReferences=clone(references);this.practiceDeclaration=declaration?clone(declaration):null;this.attempt=attempt?clone(attempt):null;this.attemptHistory=clone(history);this.progress=attempt?.state==='SUBMITTED'?'COMPLETE':'INCOMPLETE';this.committedLearnAttemptId=null;this.committedLearnProof=null;this.sequence=payload.sequence===undefined?maxId:payload.sequence;
    return this.learningProgress();
  }
  acceptCommittedWorking(receipt,captured=this.workingState()){
    if(receipt?.ok!==true||receipt.readback!==true||!Number.isSafeInteger(receipt.revision)||receipt.revision<1||progressToken(receipt.payload)!==progressToken(captured))throw Error('LEARN_EXACT_COMMIT_READBACK_REQUIRED');
    // The readback is real, but it cannot certify a newer local edit or attempt.
    if(progressToken(this.workingState())!==progressToken(captured))return {ok:false,code:'LEARN_NEWER_DRAFT_RETAINED',committedOlderRevision:receipt.revision};
    this.committedLearnProof={revision:receipt.revision,payload:progressToken(captured),attemptId:captured.attempt?.id||null,readback:true};this.committedLearnAttemptId=captured.attempt?.id||null;
    return this.learningProgress();
  }
  async bindWorkingPersistence(persistence){
    if(!this.sourceAvailable)return {ok:false,code:'LEARN_CANONICAL_SOURCE_UNAVAILABLE'};
    if(!persistence||persistence.domain!=='learn'||typeof persistence.read!=='function'||typeof persistence.save!=='function')return {ok:false,code:'LEARN_WORKING_PROVIDER_INVALID'};
    this.persistence=persistence;
    try{
      const receipt=await (typeof persistence.readWorking==='function'?persistence.readWorking(this.workingStateId(),{binding:this.persistenceBinding(),emptySnapshot:()=>this.workingState()}):persistence.read(this.workingStateId()));
      this.workingSnapshotRestored=receipt.payload!==null&&receipt.payload!==undefined;
      if(receipt.payload!==null&&receipt.payload!==undefined){
        this.restoreWorkingState(receipt.payload);
        if(receipt.restoredFrom!=='AUTOSAVE_DRAFT_ONLY'&&receipt.revision>0&&receipt.readback!==false)this.acceptCommittedWorking({...receipt,readback:true});
      }
      this.workingPersistenceBound=true;this.saveError=null;
      return {ok:true,restored:!!receipt.payload,readback:true,revision:receipt.revision};
    }catch(error){
      this.workingPersistenceBound=false;this.saveError=String(error?.message||error);
      return {ok:false,code:'LEARN_WORKING_REOPEN_UNVERIFIED',reason:this.saveError,draftRetained:true};
    }
  }
  async saveWorking(){
    const revisionGate=this.sourceRevisionAvailability();
    if(this.sourceAvailable&&!revisionGate.enabled)return {ok:false,persisted:false,code:revisionGate.code,draftRetained:true,masteryWrite:false};
    if(!this.persistence||!this.sourceAvailable)return {ok:false,persisted:false,code:'LEARN_WORKING_PROVIDER_UNAVAILABLE'};
    const stateId=this.workingStateId(),captured=this.workingState(),token=progressToken(captured);
    if(this.saveInFlight&&this.saveInFlightToken===token)return this.saveInFlight;
    const operation=async()=>{
      this.savePending=true;this.saveError=null;
      try{
        if(!this.persistence.versions.has(stateId))await this.persistence.read(stateId);
        const saved=await this.persistence.save(stateId,captured);
        const readback=await this.persistence.read(stateId);
        if(saved.ok!==true||saved.readback!==true||saved.currentStateMatches!==true||saved.revision!==readback.revision||progressToken(readback.payload)!==token)throw Error('LEARN_SAVE_READBACK_REVISION_MISMATCH');
        const accepted=this.acceptCommittedWorking({...readback,readback:true},captured);
        if('ok' in accepted&&accepted.ok===false)return {ok:false,persisted:false,persistedCapturedState:true,code:accepted.code,draftRetained:true,committedOlderRevision:readback.revision,masteryWrite:false};
        this.workingPersistenceBinding?.acceptCommittedSnapshot?.(captured);
        return {ok:true,persisted:true,status:'LOCAL_PROGRESS_COMMITTED',revision:readback.revision,attemptId:captured.attempt?.id||null,masteryWrite:false,readback:true};
      }catch(error){this.saveError=String(error?.message||error);return {ok:false,persisted:false,code:this.saveError,draftRetained:true,masteryWrite:false};}
      finally{this.savePending=false;}
    };
    const work=this.workingPersistenceBinding?.runExclusiveSave?this.workingPersistenceBinding.runExclusiveSave(operation):(this.saveInFlight||Promise.resolve()).catch(()=>undefined).then(operation);
    this.saveInFlight=work;this.saveInFlightToken=token;
    try{return await work;}finally{if(this.saveInFlight===work){this.saveInFlight=null;this.saveInFlightToken=null;}}
  }
  updateDraftAnswer(answer){if(!this.sourceAvailable||!this.attempt||this.attempt.state!=='IN_PROGRESS')return {ok:false,status:'LEARN_CURRENT_DRAFT_ATTEMPT_REQUIRED',mutated:false};this.attempt={...this.attempt,answer:String(answer)};return {ok:true,status:'LEARN_ANSWER_DRAFT_UPDATED',completionWrite:false,masteryWrite:false};}
  submit(answer){if(!this.sourceRevisionAvailability().enabled)throw Error('LEARN_CURRENT_SOURCE_REOPEN_REQUIRED');if(!this.attempt)throw Error('START_REQUIRED');if(this.attempt.state==='SUBMITTED')return this.attempt;if(!String(answer||'').trim())throw Error('ANSWER_REQUIRED');this.attempt={...this.attempt,state:'SUBMITTED',answer:String(answer),feedback:T('سُجّلت الإجابة كمسودة محلية. استخدم حفظ التقدم المحلي لتأكيد التخزين؛ التقييم الخارجي والإتقان منفصلان.','Submitted as a local draft. Save confirms durable local progress; external assessment and Mastery remain separate.'),score:'NOT_INFERRED'};this.progress='COMPLETE';return this.attempt;}
  review({attemptId=this.attempt?.id}={}){if(!this.sourceAvailable)return {ok:false,status:'LEARN_CANONICAL_SOURCE_UNAVAILABLE',masteryWrite:false,formalReviewCreated:false};const attempt=[this.attempt,...this.attemptHistory].find(row=>row&&String(row.id)===String(attemptId));if(!attempt||attempt.activityId!==this.activity.id)return {ok:false,status:'LEARN_EXACT_ATTEMPT_ACTIVITY_PAIR_REQUIRED',masteryWrite:false,formalReviewCreated:false};const historical=attempt!==this.attempt||attempt.activityRevision!==this.activity.revision||!this.sourceRevisionAvailability().enabled;return {ok:true,status:historical?'LOCAL_HISTORICAL_LEARNING_REVIEW':'LOCAL_LEARNING_REVIEW',attempt:clone(attempt),historical,countsForCurrentCompletion:!historical&&attempt.state==='SUBMITTED',progress:this.learningProgress(),assessment:this.assessmentDescriptor(),mastery:'NOT_INFERRED',masteryWrite:false,formalReviewCreated:false,w04DecisionCreated:false};}
  /** Read-only historical progress projection. Never import old completion or
   * committed state into the active revision. All prior state slots remain owned
   * by the canonical local domain provider and are not rewritten here. */
  async loadPreviousRevisionAttempts(revisionIds:string[],readState:(stateId:string)=>Promise<any>,referenceClient:any=null){
    const previous=[...new Set(revisionIds.filter(id=>typeof id==='string'&&id&&id!==String(this.activity.revision)))];
    const attempts:LearnAttempt[]=[],keys=new Set<string>();let unavailable=0,revisionsWithAttempts=0,referenceSource:any=null;
    const historical=new Map<string,any>();
    for(let offset=0;offset<previous.length;offset+=8)await Promise.all(previous.slice(offset,offset+8).map(async revision=>{try{historical.set(revision,await readState(`${this.activity.id}@${revision}`));}catch{historical.set(revision,null);}}));
    for(const revision of previous){
      const receipt=historical.get(revision);
      if(receipt?.ok!==true){unavailable++;continue;}
      const payload=receipt.payload;
      if(payload===null||payload===undefined)continue;
      const binding=payload.binding;
      if(payload.schema!=='cep.learn.working.v1'||payload.domain!=='learn'||payload.externalAuthority!==false||
        binding?.activityId!==this.activity.id||String(binding?.activityRevision)!==revision||
        binding?.documentId!==this.source.document.id||String(binding?.documentRevision)!==revision){unavailable++;continue;}
      if(!referenceSource&&Array.isArray(payload.relatedReferences))referenceSource={revision,references:payload.relatedReferences};
      if(payload.attemptHistory!==undefined&&!Array.isArray(payload.attemptHistory)){unavailable++;continue;}
      const rows=[...(payload.attemptHistory||[]),...(payload.attempt?[payload.attempt]:[])];
      if(rows.some(row=>!row||typeof row.id!=='string'||!row.id||row.activityId!==this.activity.id||
        String(row.activityRevision)!==revision||row.sourceSnapshot?.activityId!==this.activity.id||
        String(row.sourceSnapshot?.activityRevision)!==revision||!['IN_PROGRESS','SUBMITTED'].includes(row.state)||
        typeof row.answer!=='string')){unavailable++;continue;}
      let found=false;
      for(const row of rows){
        if(row.state!=='SUBMITTED')continue;
        const key=revision+'\u0000'+row.id;
        if(keys.has(key))continue;
        keys.add(key);attempts.push(clone(row));found=true;
      }
      if(found)revisionsWithAttempts++;
    }
    this.previousRevisionAttempts=attempts;
    this.historyReadback={status:unavailable?'PARTIAL_READBACK':'COMPLETE_READBACK',revisionsChecked:previous.length,revisionsWithAttempts,unavailable};
    // Only stable associations cross content revisions, after current target
    // readback. Attempts, answers, practice and mastery remain revision-bound.
    if(referenceClient&&!this.workingSnapshotRestored&&!this.relatedReferences.length&&referenceSource){
      const catalog=await referenceClient.listDocuments();if(!catalog?.ok)throw Error('LEARN_REFERENCE_CATALOG_UNAVAILABLE');
      const carried=[],rejected=[];
      for(const reference of referenceSource.references){
        if(!reference||typeof reference.documentId!=='string'||!reference.documentId){rejected.push(null);continue;}
        const kind=reference?.kind||'library-resource',targetKind=kind==='related-learning'?'learn':kind==='library-resource'?'library':null;
        if(!targetKind||reference.documentId===this.source.document.id||typeof reference.title!=='string'||typeof reference.revisionId!=='string'){rejected.push(reference.documentId);continue;}
        if(carried.some(row=>row.documentId===reference.documentId))continue;
        const retained={...reference,kind,relationId:reference.relationId||'learn-reference-'+crypto.randomUUID(),version:reference.version||1};
        delete retained.unavailableReason;
        if(!catalog.documents.some(row=>row.document_id===reference.documentId&&row.source_kind===targetKind)){carried.push(retained);this.referenceAvailability.set(reference.documentId,'LEARN_REFERENCE_TARGET_DOMAIN_UNAVAILABLE');rejected.push(reference.documentId);continue;}
        let target:any;try{target=await referenceClient.readDocument(reference.documentId);}catch{}
        if(!target?.ok||target.document?.id!==reference.documentId||target.document.revision!==target.revisionId){carried.push(retained);this.referenceAvailability.set(reference.documentId,'LEARN_REFERENCE_TARGET_UNAVAILABLE');rejected.push(reference.documentId);continue;}
        carried.push({...retained,title:target.document.title,revisionId:target.revisionId});
      }
      if(!this.relatedReferences.length&&!this.workingSnapshotRestored){this.relatedReferences=carried;const saved=await this.saveWorking();if(saved?.ok!==true)throw Error(saved?.code||'LEARN_REFERENCE_CARRY_FORWARD_UNVERIFIED');this.workingSnapshotRestored=true;this.referenceCarryForward={fromRevision:referenceSource.revision,currentRevision:this.activity.revision,carried:carried.length,rejected,receipt:saved,attemptsTransferred:0,masteryWrite:false};}
    }
    return clone(this.historyReadback);
  }
  learningAttemptHistory(){return clone([...this.previousRevisionAttempts,...this.attemptHistory,...(this.attempt?[this.attempt]:[])]);}
  learningProgress(){const attempt=this.attempt,sameActivity=!!attempt&&attempt.activityId===this.activity.id,sameRevision=sameActivity&&attempt.activityRevision===this.activity.revision&&this.sourceRevisionAvailability().enabled,countsForCurrentCompletion=this.sourceAvailable&&!!attempt&&sameRevision&&attempt.state==='SUBMITTED'&&this.progress==='COMPLETE';const attemptTruth=!this.sourceAvailable?'SOURCE_UNAVAILABLE':!attempt?'NO_ATTEMPT':!sameActivity?'STALE_ACTIVITY_ATTEMPT':!sameRevision?'STALE_REVISION_ATTEMPT':attempt.state==='SUBMITTED'?'CURRENT_REVISION_SUBMITTED':'CURRENT_REVISION_IN_PROGRESS';return {activityId:this.activity.id,activityRevision:this.activity.revision,state:!this.sourceAvailable?'UNKNOWN':countsForCurrentCompletion?'COMPLETE':'INCOMPLETE',scope:'LEARNING_PROJECTION',sourceTruth:this.source.truth,mastery:'NOT_INFERRED',persisted:this.sourceRevisionAvailability().enabled&&!!this.committedLearnProof&&this.committedLearnProof.payload===progressToken(this.workingState())&&this.committedLearnProof.attemptId===(attempt?.id??null),savePending:this.savePending===true,saveError:this.saveError||null,committedRevision:this.committedLearnProof?.revision||null,persistenceBound:this.workingPersistenceBound===true,attemptTruth,attempt:attempt?{id:attempt.id,activityId:attempt.activityId,activityRevision:attempt.activityRevision,state:attempt.state,historicalProgress:this.progress,countsForCurrentCompletion}:null};}
  recommendation(){if(!this.sourceAvailable)return T('اربط مصدر تعلّم معتمدًا للمتابعة.','Bind a canonical learning source to continue.');if(!this.sourceRevisionAvailability().enabled)return T('أعد فتح مصدر التعلّم المحفوظ للتدريب على مراجعته المحدّثة.','Reopen the saved learning source to practice its updated revision.');if(!this.attempt)return T('ابدأ محاولة تدريب عندما تكون جاهزًا.','Start a practice attempt when ready.');if(this.attempt.state==='IN_PROGRESS')return T('تابع التحرير، ثم أرسل الإجابة عندما تكون جاهزًا.','Continue editing, then submit when ready.');return T('راجع التعليق المحلي أو ابدأ محاولة جديدة.','Review the local feedback or start a new attempt.');}
  assessmentDescriptor(){return {kind:'ASSESSMENT_BRIEF',availability:this.sourceAvailable?'LOCAL_BRIEF_ONLY':'UNAVAILABLE',gradingProvider:'UNAVAILABLE',masteryWrite:false,w04DecisionCreated:false};}
  labDescriptor(){return {kind:'LAB_LEARNING_BRIEF',runtime:'NOT_CREATED',operationalAdapter:'UNBOUND',w03RuntimeCreated:false};}
}

export function createLearnRuntimeComposition({source=null,viewport=undefined,platformWindowBridge=undefined,inputDirectionBridge=undefined,noteRouteBound=false,allowTestSource=false}={}){const noteRuntime=createStructuredStickyNoteRuntimeComposition({domainKind:'learn',surfaceId:'learn',bindingInputFactory:learnNoteBindingInput,routePrefix:'PERSONAL:CEP/W02/learn',viewport,platformWindowBridge,inputDirectionBridge,finalRouteBound:noteRouteBound}),learn=new LearnAdapter({source,noteRuntime,noteRouteBound,allowTestSource}),structured=learn.createStructuredAdapter();return {learn,structured,noteRuntime,noteCapability:learn.noteCapability(),descriptor:{owner:'LearnAdapter',domainKind:'learn',semanticOwner:'JourneyNavigationOwner',journeyBound:true,activityId:learn.activity.id,structuredOwner:structured.owner,stickyCompositionOwner:noteRuntime.owner,sourceTruth:structured.sourceBinding?.truth||null,sourceAvailability:learn.sourceAvailable?'AVAILABLE':'UNAVAILABLE',realConsumer:learn.sourceAvailable&&!allowTestSource,explicitTestSource:allowTestSource&&learn.sourceAvailable,fixtureFallback:false,noteFamilyCapability:noteRuntime.capability({sourceAvailable:learn.sourceAvailable,routeBound:true}),finalProductRouteBinding:noteRouteBound?'BOUND':'PENDING_D13'}};}

/** Learn owns the meaning of persisted progress; Today only projects its result.
 * A prior source revision stays in history and never completes the current source. */
export function projectCommittedLearnProgress(source:any,record:any){
 if(!source||record?.ok!==true||record.state!=='READY'||!Number.isSafeInteger(record.revision)||record.revision<1||
   record.slotIdentity?.domain!=='learn'||record.slotIdentity?.slotKind!=='COMMITTED')return null;
 const adapter=new LearnAdapter({source});
 if(record.slotIdentity.stateId!==adapter.workingStateId())return null;
 try{adapter.restoreWorkingState(record.payload);}catch{return null;}
 // Restore normalizes malformed/omitted fields for interactive recovery. A current
 // progress claim requires the exact unmodified owner payload, not that coercion.
 if(!adapter.attempt||progressToken(adapter.workingState())!==progressToken(record.payload))return null;
 const progress=adapter.learningProgress();
 return {activityId:adapter.activity.id,activityRevision:adapter.activity.revision,sourceDocumentId:adapter.source.document.id,
  sourceRevisionId:adapter.source.document.revision,title:adapter.activity.title,state:progress.state,
  attemptId:adapter.attempt.id,attemptState:adapter.attempt.state,externalAssessment:false,masteryWrite:false};
}
