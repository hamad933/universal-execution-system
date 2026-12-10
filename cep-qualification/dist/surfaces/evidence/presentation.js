/** W04 Evidence — product-facing CENTER composition. Domain truth stays in the domain/right lens. */
const EMPTY_VALUE = '—';
const locale = () => typeof document !== 'undefined' && String(document.documentElement?.lang || '').toLowerCase().startsWith('ar') ? 'ar' : 'en';
const COPY = Object.freeze({
  en:Object.freeze({
    title:'Evidence', noSelection:'No evidence is selected.', selection:'Selection', noSelected:'No evidence selected',
    emptyBody:'Import or select a Candidate Evidence record to inspect its claim, source and admission readiness.',
    candidateState:'Candidate state', lifecycle:'Evidence lifecycle', sourceStatus:'Source status', reviewStatus:'Review status',
    admitted:'Admitted Evidence', candidate:'Candidate Evidence', record:'Evidence record', claim:'Evidence claim', subject:'Subject', purpose:'Purpose', criteria:'Capability / criterion scope', nonePinned:'None pinned',
    source:'Source handoff', sourceDomain:'Source domain', sourceType:'Source type', admittedSource:'Admitted Evidence revision', candidateSource:'Candidate handoff', handoff:'Handoff', received:'Received', submittedBy:'Submitted by', note:'Submission note',
    noHandoff:'No handoff receipt recorded', noTimestamp:'No source timestamp recorded', noProducer:'No producer identity recorded', refs:'Supporting references', noRefs:'No supporting reference is pinned to this Candidate.',
    track:'Intake and admission', handoffReceived:'Handoff received', prepared:'Candidate prepared', submitted:'Submitted for intake', admittedStep:'Admitted as Evidence',
    inspect:'Inspect the immutable Evidence revision.', amend:'Prepare an amendment if the source changes.', withdrawn:'This Evidence revision is withdrawn and remains visible for lineage.', verify:'Verify the source before admission.', validate:'Complete intake validation before admission.', authority:'Admission is not currently available.', ready:'Admission requirements are satisfied; the Candidate can be admitted.', returned:'Add the requested context, then submit the Candidate again.', declined:'This Candidate was declined and remains visible for lineage.', withdrawnCandidate:'This Candidate was withdrawn and remains visible for lineage.', prepare:'Prepare and submit the Candidate for intake.', superseded:'The source has been superseded; choose update, retain the historical source, or withdraw.'
  }),
  ar:Object.freeze({
    title:'الأدلة', noSelection:'لا يوجد دليل محدد.', selection:'التحديد', noSelected:'لا يوجد دليل محدد',
    emptyBody:'استورد أو حدّد سجل Candidate Evidence لفحص الادعاء والمصدر والاستعداد للقبول.',
    candidateState:'حالة المرشح', lifecycle:'دورة حياة الدليل', sourceStatus:'حالة المصدر', reviewStatus:'حالة المراجعة',
    admitted:'دليل مقبول', candidate:'دليل مرشح', record:'سجل الدليل', claim:'ادعاء الدليل', subject:'الموضوع', purpose:'الغرض', criteria:'نطاق القدرة / المعيار', nonePinned:'لا يوجد معيار مثبت',
    source:'تسليم المصدر', sourceDomain:'مجال المصدر', sourceType:'نوع المصدر', admittedSource:'مراجعة دليل مقبولة', candidateSource:'تسليم دليل مرشح', handoff:'التسليم', received:'وقت الاستلام', submittedBy:'مقدّم الدليل', note:'ملاحظة الإرسال',
    noHandoff:'لا يوجد إيصال تسليم مسجل', noTimestamp:'لا يوجد وقت مصدر مسجل', noProducer:'لا توجد هوية مقدّم مسجلة', refs:'المراجع الداعمة', noRefs:'لا يوجد مرجع داعم مثبت لهذا المرشح.',
    track:'الاستقبال والقبول', handoffReceived:'تم استلام التسليم', prepared:'تم إعداد المرشح', submitted:'أُرسل للاستقبال', admittedStep:'قُبل كدليل',
    inspect:'افحص مراجعة الدليل غير القابلة للتغيير.', amend:'أنشئ تعديلًا إذا تغيّر المصدر.', withdrawn:'مراجعة الدليل هذه مسحوبة وتبقى ظاهرة للتتبّع.', verify:'تحقق من المصدر قبل القبول.', validate:'أكمل تحقق الاستقبال قبل القبول.', authority:'القبول غير متاح حاليًا.', ready:'اكتملت متطلبات القبول ويمكن قبول المرشح.', returned:'أضف السياق المطلوب ثم أعد إرسال المرشح.', declined:'رُفض هذا المرشح ويبقى ظاهرًا للتتبّع.', withdrawnCandidate:'سُحب هذا المرشح ويبقى ظاهرًا للتتبّع.', prepare:'جهّز المرشح وأرسله للاستقبال.', superseded:'استُبدل المصدر؛ اختر التحديث أو الاحتفاظ بالمصدر التاريخي أو السحب.'
  })
});
const t=()=>COPY[locale()];
const show=(value,fallback=EMPTY_VALUE)=>{if(value===null||value===undefined)return fallback;const text=String(value).trim();return text||fallback;};
const CANDIDATE_TRACK=Object.freeze([{id:'RECEIVED',key:'handoffReceived'},{id:'PREPARED',key:'prepared'},{id:'SUBMITTED_FOR_INTAKE',key:'submitted'},{id:'ADMITTED',key:'admittedStep'}]);
const TRACK_POSITION=Object.freeze({RECEIVED:0,DRAFT:0,PREPARED:1,SUBMITTED_FOR_INTAKE:2,ADMITTED:3,RETURNED_FOR_CONTEXT:1,DECLINED:2,WITHDRAWN:3});
function nextActions(row,T){
  const actions=[]; const state=row.candidateState;
  if(row.status==='ADMITTED'){
    actions.push({text:T.inspect,tone:'info'});
    actions.push({text:row.lineage?.lifecycle==='WITHDRAWN'?T.withdrawn:T.amend,tone:row.lineage?.lifecycle==='WITHDRAWN'?'warning':'info'});
  }else if(state==='SUBMITTED_FOR_INTAKE'){
    if(row.verification?.status!=='VERIFIED')actions.push({text:T.verify,tone:'warning'});
    else if(row.intakeValidation?.status!=='VALIDATED')actions.push({text:T.validate,tone:'warning'});
    else if(row.admissionAuthority?.available!==true)actions.push({text:T.authority,tone:'warning'});
    else actions.push({text:T.ready,tone:'success'});
  }else if(state==='RETURNED_FOR_CONTEXT')actions.push({text:T.returned,tone:'warning'});
  else if(state==='DECLINED')actions.push({text:T.declined,tone:'danger'});
  else if(state==='WITHDRAWN')actions.push({text:T.withdrawnCandidate,tone:'warning'});
  else actions.push({text:T.prepare,tone:'info'});
  if(row.sourceStatus==='SUPERSEDED')actions.push({text:T.superseded,tone:'warning'});
  return actions;
}
export function describeEvidenceEmpty(){const T=t();return {key:`evidence:EMPTY:${locale()}`,empty:true,header:{icon:'evidence',title:T.noSelected,titleDir:'auto',sub:T.emptyBody,pills:[]},blocks:[]};}
export function describeEvidenceRecord(domain,selectedId){
  const T=t(),row=domain.inspect(selectedId),revision=row.recordRevision,admitted=row.status==='ADMITTED';
  const lifecycle=row.lineage?.lifecycle||(row.status==='WITHDRAWN'?'WITHDRAWN':admitted?'ACTIVE':null),stateValue=admitted?lifecycle:row.candidateState;
  const position=TRACK_POSITION[admitted?'ADMITTED':(row.candidateState||'RECEIVED')]??0;
  const fixtureLabel=row.verification?.testOnly===true||row.admissionAuthority?.testOnly===true?'FIXTURE':null;
  const pills=[
    {label:admitted?T.lifecycle:T.candidateState,value:show(stateValue),tone:stateValue==='WITHDRAWN'||stateValue==='DECLINED'?'danger':stateValue==='RETURNED_FOR_CONTEXT'?'warning':admitted?'success':'info',badge:fixtureLabel},
    {label:T.sourceStatus,value:show(row.sourceStatus),tone:row.sourceStatus==='SUPERSEDED'?'warning':'success'},
    {label:T.reviewStatus,value:show(row.reviewStatus||'UNREVIEWED'),tone:'neutral'}
  ];
  const criterionRefs=[...(row.criterionRefs||[])];
  const blocks=[
    {kind:'rows',id:'record',title:T.record,rows:[
      {label:T.claim,value:show(revision?.evidenceClaim||row.evidenceClaim),dir:'auto',wide:true,icon:'claim'},
      {label:T.subject,value:show(row.subject),dir:'auto',icon:'person'},
      {label:T.purpose,value:show(row.governedPurpose),dir:'auto',wide:true,icon:'rationale'},
      {label:T.criteria,value:criterionRefs.length?criterionRefs.join(' · '):T.nonePinned,dir:criterionRefs.length?'ltr':'auto',tone:criterionRefs.length?'link':'muted',icon:'criterion'}]},
    {kind:'rows',id:'source-handoff',icon:'handoff',title:T.source,rows:[
      {label:T.sourceDomain,value:show(row.sourceType),dir:'auto',icon:'domain'},
      {label:T.sourceType,value:admitted?T.admittedSource:T.candidateSource,dir:'auto',icon:'file'},
      {label:T.source,value:`${show(row.sourceId)} @ ${show(row.sourceRevision)}`,dir:'ltr',mono:true,icon:'stack'},
      {label:T.handoff,value:show(row.handoffReceiptRef,T.noHandoff),dir:'ltr',icon:'reference'},
      {label:T.received,value:show(row.sourceTimestamp,T.noTimestamp),dir:'ltr',icon:'clock'},
      {label:T.submittedBy,value:show(row.producerIdentity,T.noProducer),dir:'ltr',icon:'person'},
      {label:T.note,value:show(row.notes||row.governedPurpose),dir:'auto',wide:true,icon:'note'}]},
    {kind:'cards',id:'supporting-references',icon:'reference',title:T.refs,emptyMessage:T.noRefs,cards:(row.selectedMaterialRefs||[]).map(ref=>({title:ref,subtitle:'Reference',external:true,tone:'link'}))},
    {kind:'track',id:'intake',title:T.track,steps:CANDIDATE_TRACK.map((step,index)=>({label:T[step.key],state:index<position?'done':index===position?'current':'future'})),next:nextActions(row,T)}
  ];
  return {key:`evidence:${locale()}:${row.id}:${row.revisionId}:${row.candidateState}:${row.sourceStatus}:${row.status}:${row.verification?.status}:${row.intakeValidation?.status}:${row.admissionAuthority?.available}`,empty:false,header:{icon:'evidence',title:row.title||row.evidenceId||row.id,titleDir:'auto',sub:`${admitted?T.admitted:T.candidate} · ${row.evidenceId||row.id} · ${revision?.revisionId||row.revisionId}`,pills},blocks};
}
export default describeEvidenceRecord;
