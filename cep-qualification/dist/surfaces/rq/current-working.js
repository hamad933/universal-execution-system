import {registerDomainRecoveryCommand} from '../../adapters/persistence/domain-state-client.js';

const exactRef=(source    )=>source&&({sourceId:String(source.sourceId||''),revision:String(source.revision||''),digest:String(source.digest||''),locator:String(source.locator||'')});

/**
 * Bounded working-analysis bridge consumed by the rich RQ workbench.
 * It deliberately owns no page/renderer. Persistence is a capability of the workbench,
 * never a switch that replaces rq.source-claim-reconciliation.
 */
export function createRqWorkingAnalysisBridge({adapter,registry,workspace,refresh,onState}    ){
  const state    ={id:null,persistenceState:adapter?.persistence?'LOADING':'UNAVAILABLE',lastStatus:'',lastDiagnostic:'',initialized:false,dirty:false,editRevision:0};
  const requested=()=>{try{return new URLSearchParams(location.search).get('analysis')||'rq-rich-working-analysis'}catch{return 'rq-rich-working-analysis'}};
  const projection=()=>state.id&&adapter?.sessions?.has?.(state.id)?adapter.analysisWorkingProjection(state.id):null;
  const copy=(en       ,ar       )=>{try{return String(document?.documentElement?.lang||'').toLowerCase().startsWith('ar')?ar:en}catch{return en}};
  const setStatus=(status       ,message='',diagnostic='')=>{const changed=state.persistenceState!==status||state.lastStatus!==message||state.lastDiagnostic!==(diagnostic||status);state.persistenceState=status;state.lastStatus=message;state.lastDiagnostic=diagnostic||status;try{if(changed&&message&&['ERROR','STALE'].includes(status))workspace?.status?.(message,status==='ERROR'?'error':'info')}catch{};try{onState?.()}catch{};return status;};
  adapter.onWorkingPersistenceReceipt=(id,receipt)=>{
    if(id!==state.id)return;
    if(receipt.operation==='AUTOSAVE_COMMIT'&&receipt.persisted===true&&receipt.readback===true){state.dirty=adapter.ensureWorkingBinding(id)?.hasUncommittedChanges()===true;setStatus(state.dirty?'WORKING':'SAVED',state.dirty?'':copy('Working analysis saved.','تم حفظ تحليل العمل.'));}
    else if(receipt.ok===false)setStatus('ERROR',copy('Working analysis could not be saved.','تعذر حفظ تحليل العمل.'),receipt.code);

  };
  const initialize=async()=>{
    if(state.initialized)return projection();state.initialized=true;state.id=requested();
    if(!adapter?.persistence){setStatus('UNAVAILABLE',copy('Working persistence is unavailable.','الحفظ الدائم غير متاح.'));return null;}
    try{
      const receipt=await adapter.restoreAnalysisSession(state.id);
      if(receipt?.payload){setStatus(receipt.status==='PINNED_SOURCE_UNRESOLVED'?'STALE':'SAVED',receipt.status==='PINNED_SOURCE_UNRESOLVED'?copy('Analysis restored; a pinned source needs attention.','تمت استعادة التحليل؛ أحد المصادر المثبتة يحتاج إلى مراجعة.'):copy('Analysis restored.','تمت استعادة التحليل.'),receipt.status||'SAVED');return projection();}
      if(receipt?.ok===true&&receipt.state==='EMPTY'&&receipt.revision===0){setStatus('IDLE',copy('Ready to start a working analysis.','جاهز لبدء تحليل عمل.'));return null;}
      throw Error(receipt?.code||receipt?.status||'RQ_WORKING_READBACK_UNCONFIRMED');
    }catch(error    ){
      const code=String(error?.message||error);
      setStatus('ERROR',copy('Working analysis could not be restored.','تعذر استعادة تحليل العمل.'),code);return null;
    }
  };
  const ensureSession=()=>{
    if(state.persistenceState==='LOADING')throw Error('RQ_WORKING_INITIALIZATION_PENDING');
    if(!state.id)state.id=requested();
    let current=projection();
    if(!current){adapter.createAnalysisSession({workingAnalysisId:state.id,scope:['rq-rich-workbench'],title:'RQ working analysis'});current=projection();}
    return current;
  };
  const update=(patch    )=>{if(!ensureSession())return null;const value=adapter.updateAnalysisWorking(state.id,patch);state.dirty=true;state.editRevision++;setStatus('WORKING',copy('Unsaved working changes.','تغييرات تحليل العمل غير محفوظة.'));return value;};
  const save=async()=>{if(!projection())return {ok:false,status:'ANALYSIS_SESSION_UNKNOWN'};try{const receipt=await adapter.saveAnalysisSession(state.id);const earlier=receipt?.persisted===false&&receipt?.saveState==='EARLIER_SNAPSHOT_SAVED_NEWER_EDITS_PENDING';if(receipt?.ok!==true||(!earlier&&receipt?.persisted!==true)||receipt?.readback!==true||receipt?.persistedCapturedState!==true)throw Error(receipt?.code||receipt?.status||'ANALYSIS_SAVE_READBACK_UNCONFIRMED');const binding=adapter.ensureWorkingBinding(state.id);state.dirty=binding?binding.hasUncommittedChanges()===true:earlier;setStatus(state.dirty?'WORKING':'SAVED',state.dirty?copy('Newer working changes are pending.','توجد تغييرات عمل أحدث قيد الحفظ.'):copy('Working analysis saved.','تم حفظ تحليل العمل.'),state.dirty&&earlier?receipt.saveState:'');return receipt}catch(error    ){setStatus('ERROR',copy('Working analysis could not be saved.','تعذر حفظ تحليل العمل.'),String(error?.message||error));return {ok:false,status:'ERROR',reason:String(error?.message||error)}}};
  const restore=async()=>{if(!state.id)return {ok:false,status:'ANALYSIS_SESSION_UNKNOWN'};if(state.persistenceState==='LOADING'||state.dirty===true)return {ok:false,status:state.dirty===true?'RQ_UNSAVED_WORKING_CHANGES_RESTORE_DENIED':'RQ_WORKING_INITIALIZATION_PENDING',workingStatePreserved:true};try{const editRevision=state.editRevision;const receipt=await adapter.restoreAnalysisSession(state.id,{canApply:()=>state.editRevision===editRevision&&state.dirty!==true});if(receipt?.status==='RQ_RESTORE_LOCAL_EDIT_RACE')return receipt;if(!receipt?.payload)throw Error(receipt?.status||receipt?.code||'ANALYSIS_NOT_FOUND');setStatus(receipt.status==='PINNED_SOURCE_UNRESOLVED'?'STALE':'SAVED',receipt.status==='PINNED_SOURCE_UNRESOLVED'?copy('Analysis restored; a pinned source needs attention.','تمت استعادة التحليل؛ أحد المصادر المثبتة يحتاج إلى مراجعة.'):copy('Analysis restored.','تمت استعادة التحليل.'),receipt.status||'RESTORED');state.dirty=false;return receipt}catch(error    ){setStatus('ERROR',copy('Working analysis could not be restored.','تعذرت استعادة تحليل العمل.'),String(error?.message||error));return {ok:false,status:'ERROR',reason:String(error?.message||error)}}};
  const compare=(left    ,right    )=>{if(state.persistenceState==='LOADING')return {ok:false,status:'RQ_WORKING_INITIALIZATION_PENDING'};if(!ensureSession())return {ok:false,status:'ANALYSIS_SESSION_UNKNOWN'};const result=adapter.compare({workingAnalysisId:state.id,scope:['rq-rich-workbench'],left:exactRef(left),right:exactRef(right)});if(result?.ok){state.dirty=true;setStatus('WORKING',copy('Exact source revision comparison opened.','تم فتح مقارنة دقيقة لإصداري المصدر.'));}else setStatus(result?.status?.includes('UNRESOLVED')?'STALE':'ERROR',copy('The selected source revisions could not be compared.','تعذر مقارنة إصداري المصدر المحددين.'),result?.reason||result?.status||'COMPARE_FAILED');return result;};
  const discard=async()=>{
    const binding=state.id?adapter.ensureWorkingBinding(state.id):null;
    if(!binding||!state.dirty||state.persistenceState==='LOADING')return {ok:false,status:'RQ_NO_DISCARDABLE_WORKING_EDITS'};
    try{
      const receipt=await binding.cancelWorking();
      if(receipt?.ok!==true||receipt.readback!==true)throw Error(receipt?.code||'ANALYSIS_DISCARD_READBACK_UNCONFIRMED');
      state.dirty=binding.hasUncommittedChanges();
      if(!state.dirty){state.editRevision++;setStatus('RESTORED',copy('Working edits discarded.','تم تجاهل تغييرات العمل.'));}
      return receipt;
    }catch(error){setStatus('ERROR',copy('Working edits could not be discarded.','تعذر تجاهل تغييرات العمل.'),error.message);return {ok:false,status:'ERROR',reason:error.message};}
  };
  try{registerDomainRecoveryCommand({registry,workspace,currentBinding:()=>state.id?adapter.ensureWorkingBinding(state.id):null,refresh:()=>refresh?.()});}catch{}
  return {state,initialize,projection,update,save,restore,compare,discard,exactRef,ensureSession};
}
