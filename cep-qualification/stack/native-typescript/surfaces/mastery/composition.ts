import {CollectionTableMatrixPresentationCore,type CollectionTableMatrixDomainAdapter} from '../../foundation/collection/table-matrix.js';
import {defineContextDescriptorProvider} from '../../foundation/global/context-descriptor-contract.js';
import {createFamilyWorkspaceBinding} from '../../foundation/workspace-host.js';
import {AuditProvenanceInteractionCore} from '../../foundation/audit/provenance.js';
import {W04MasteryDomain,createMasteryCompareProvider,createMasteryProvenanceProvider} from '../../adapters/mastery/domain.js';
import {activeLocale,pickText} from './i18n.js';
import {installMasteryLeftComposition} from './left-views.js';

export const MASTERY_SURFACE_ID='mastery';
const JUDGMENT_LABEL_KEYS:any={MASTERED:'queueMastered',NOT_MASTERED:'queueNotMastered',INCONCLUSIVE:'queueInconclusive',INSUFFICIENT_EVIDENCE:'queueEvidenceGap',NOT_EVALUATED:'queueNotEvaluated'};
const productCopy=()=>activeLocale()==='ar'?{
  evaluation:'تفاصيل التقييم',evaluationTab:'التقييم',freshness:'الحداثة',freshnessTab:'إعادة التحقق',request:'إعادة التقييم',requestTab:'التوفر',
  noSelection:'لا توجد حالة إتقان محددة',summaryNone:'حدّد حالة إتقان لعرض أساسها وسجلها.',record:'السجل',evaluated:'وقت التقييم',policy:'السياسة',history:'التقييمات المسجلة',basis:'أساس التقييم',basisReady:'المراجع المطلوبة متاحة',basisMissing:'بعض مراجع الأساس غير متاحة',state:'الحالة الحالية',trigger:'متى يلزم التحقق مجددًا',triggerText:'تتغير الحداثة فقط عند صدور حالة إتقان مُحكَمة جديدة بأساس أحدث.',availability:'توفر إعادة التقييم',available:'متاحة عبر المقيّم المتصل',unavailable:'غير متاحة لأن مقيّم الإتقان غير متصل',conflict:'تعارض القرارات',conflictYes:'يوجد تعارض يحتاج إلى تقييم مُحكَم',conflictNo:'لا يوجد تعارض ظاهر',missing:'مراجع غير متاحة'}:{
  evaluation:'Evaluation details',evaluationTab:'Evaluation',freshness:'Freshness',freshnessTab:'Revalidation',request:'Re-evaluation',requestTab:'Availability',
  noSelection:'No Mastery State selected',summaryNone:'Select a Mastery State to inspect its basis and history.',record:'Record',evaluated:'Evaluated at',policy:'Policy',history:'Recorded evaluations',basis:'Evaluation basis',basisReady:'Required references are available',basisMissing:'Some basis references are unavailable',state:'Current state',trigger:'When revalidation changes',triggerText:'Freshness changes only when a new governed Mastery State is issued with a fresher basis.',availability:'Re-evaluation availability',available:'Available through the connected evaluator',unavailable:'Not available because no mastery evaluator is connected',conflict:'Decision conflict',conflictYes:'A conflict is present and requires governed evaluation',conflictNo:'No decision conflict is visible',missing:'Unavailable references'};

export function createMasterySurfaceComposition({domain=new W04MasteryDomain(),analyticalCompareOwner=null}={}){
 const tableAdapter:CollectionTableMatrixDomainAdapter<any>={
  adapterId:'mastery.states',rows:()=>domain.records,rowId:r=>r.id,rowLabel:r=>r.capability,searchableText:r=>`${r.capability} ${r.path||''} ${r.subject} ${r.judgment} ${r.freshness} ${r.policyRef}`,
  columns:[{id:'target',get label(){return pickText(activeLocale()).colTarget},cell:r=>({text:r.capability,secondary:r.path||r.subject,direction:'auto'})},{id:'judgment',get label(){return pickText(activeLocale()).colJudgment},cell:r=>({text:pickText(activeLocale())[JUDGMENT_LABEL_KEYS[r.judgment]]||r.judgment,direction:'auto'})}],
  actions:()=>[{id:'mastery.inspect',label:activeLocale()==='ar'?'فحص الإتقان':'Inspect',enabled:true},{id:'mastery.explain',label:activeLocale()==='ar'?'تفسير الأساس':'Explain',enabled:true},{id:'mastery.reevaluate',label:activeLocale()==='ar'?'طلب إعادة التقييم':'Request re-evaluation',enabled:!!domain.evaluatorDescriptor}]
 };
 const collection=new CollectionTableMatrixPresentationCore(tableAdapter);
 if(typeof document!=='undefined')installMasteryLeftComposition(domain as any,collection as any);
 const compareProvider=createMasteryCompareProvider(domain),compareOwner=analyticalCompareOwner;
 if(compareOwner){if(compareOwner.ownerToken!=='AnalyticalCompare')throw Error('CENTRAL_ANALYTICAL_COMPARE_REQUIRED');if(!compareOwner.providerIds().includes(compareProvider.descriptor().providerId))compareOwner.registerProvider(compareProvider);}
 const provenanceProvider=createMasteryProvenanceProvider(domain),provenance=new AuditProvenanceInteractionCore(provenanceProvider);if(domain.records[0])provenance.refresh({id:domain.records[0].id});
 const contextProvider=defineContextDescriptorProvider({id:'mastery.context',family:'mastery',owner:domain.owner,describe:({id}:any={})=>{
  const P=productCopy(),row=domain.records.find(item=>item.id===(id??domain.records[0]?.id))||null,evaluator=domain.evaluatorDescriptor;
  const history=row?domain.history.filter(item=>item.recordId===row.id):[],last=history.length?history[history.length-1]:null;
  let conflict=false,missingRefs:string[]=[],evidenceStatus='UNVERIFIED';if(row){try{const ex=domain.explain(row.id);conflict=ex.conflict;missingRefs=(ex.missingRefs||[]) as string[];evidenceStatus=ex.evidenceStatus;}catch{/* unavailable basis remains truthful */}}
  return {id:'mastery:'+(row?row.id:'empty'),providerId:'mastery.context',family:'mastery',subject:row?row.capability:P.noSelection,eyebrow:activeLocale()==='ar'?'الإتقان':'Mastery',summary:row?`${row.judgment} · ${row.freshness}`:P.summaryNone,domainOwner:domain.owner,revisionToken:row?.revisionId||null,lenses:[
   {id:'evaluation',label:P.evaluation,tabs:[{id:'evaluation',label:P.evaluationTab,fields:row?[
    {id:'record',label:P.record,value:`${row.id} @ ${row.revisionId}`,technical:true},{id:'evaluated',label:P.evaluated,value:last?.evaluatedAt||'—'},{id:'policy',label:P.policy,value:row.policyRef||'—',technical:true},{id:'history',label:P.history,value:String(history.length)},{id:'basis',label:P.basis,value:evidenceStatus==='VERIFIED'?P.basisReady:P.basisMissing}
   ]:[{id:'empty',label:P.evaluation,value:P.noSelection}]}]},
   {id:'freshness',label:P.freshness,tabs:[{id:'freshness',label:P.freshnessTab,fields:[{id:'state',label:P.state,value:row?.freshness||'—',technical:Boolean(row)},{id:'trigger',label:P.trigger,value:P.triggerText},{id:'conflict',label:P.conflict,value:conflict?P.conflictYes:P.conflictNo}]}]},
   {id:'request',label:P.request,tabs:[{id:'availability',label:P.requestTab,fields:[{id:'availability',label:P.availability,value:evaluator?P.available:P.unavailable},{id:'missing',label:P.missing,value:missingRefs.length?missingRefs.join(' · '):'—',technical:missingRefs.length>0},{id:'relationships',label:activeLocale()==='ar'?'المراجع المرتبطة':'Related source refs',value:row?Object.entries(domain.relatedSources(row.id).relationships).flatMap(([kind,refs])=>(refs as any[]).map((ref)=>`${kind}: ${ref.ref} [${ref.state}]`)).join(' · ')||'—':'—',technical:true}]}]}
  ]};
 }});
 return {surface:MASTERY_SURFACE_ID,workspaceBinding:createFamilyWorkspaceBinding({id:'mastery.workspace',family:'global',domainKind:'mastery',label:'Mastery'}),domain,collection,tableAdapter,compareOwner,compareProvider,provenance,provenanceProvider,contextProvider,toolbarCommandIds:['mastery.inspect','mastery.explain','mastery.reevaluate'],bottomProjection:(id=domain.records[0]?.id)=>id?{history:domain.history.filter(item=>item.recordId===id),provenance:provenanceProvider.read({id}),diagnostics:{canonicalWriterBound:false,reevaluateLocalWrite:false}}:{history:[],provenance:provenanceProvider.read({}),diagnostics:{canonicalWriterBound:false}},slots:{TOP:'shared',TOOLBAR:'shared',LEFT:'collection',CENTER:'ExplainabilityProjectionWorkbench',RIGHT:'shared-context-inspector',BOTTOM:'shared-bottom-shell/domain-projection',TRANSIENT:'shared'},truth:{masteryFromCompletion:false,canonicalMasteryWriter:'UNBOUND',reevaluate:'ZERO_LOCAL_MASTERY_WRITE'}};
}
