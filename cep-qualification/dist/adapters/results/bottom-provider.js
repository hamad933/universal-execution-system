import {BOTTOM_DEEP_WORK_PROVIDER_CONTRACT} from '../../foundation/global/bottom-provider-contract.js';
import {productText as T} from '../../foundation/global/preferences/language-policy.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

/** Historical read projection. Does not create events, alter replay, or write AAR. */
export function createResultsBottomProvider(domain,selectedRef){
 const providerId='results.recorded-history',sourceOwner=domain.owner;
 return {
  descriptor:()=>({contract:BOTTOM_DEEP_WORK_PROVIDER_CONTRACT,id:providerId,label:T('سجل النتيجة','Result history'),family:'operational',sourceOwner,readOnly:true,ownsCanonicalContent:false,tabs:['history','domain-diagnostics']}),
  read:()=>{
   const ref=selectedRef(),timeline=ref?domain.recordedTimeline(ref):null,aar=ref?domain.aarProjection(ref):null;
   const empty=T('لا توجد أحداث مسجلة للنتيجة المحددة.','No recorded events for the selected Result.');
   const events=timeline?.events||[],history=events.length?`<ol>${events.map(event=>`<li><bdi>${esc(event.eventId)}</bdi> <span dir="auto">${esc(event.label)}</span> <bdi>${esc(event.timestampLabel||'')}</bdi></li>`).join('')}</ol>`:`<p role="status">${esc(empty)}</p>`;
   const annotation=aar?`<section><h3>AAR</h3><p dir="auto">${esc(aar.workingText??aar.text??'')}</p><small><bdi>${esc(aar.analysisId||'')} · ${esc(aar.revision)}</bdi></small><ul>${(aar.workingAnchoredEventRefs??aar.anchoredEventRefs??[]).map(id=>`<li><bdi>${esc(id)}</bdi></li>`).join('')}</ul></section>`:'';
   return {providerId,family:'operational',sourceOwner,readOnly:true,ownsCanonicalContent:false,recordedOnly:true,eventsReconstructed:false,replayExecutesRuntime:false,events,sessions:[],devices:[],ref,tabContent:{history:{summary:T('أحداث النتيجة','Result events')+' · '+events.length,html:history},'domain-diagnostics':{summary:T('مراجعة AAR','AAR inspection'),html:annotation||`<p>${esc(T('لا توجد نتيجة محددة','No Result selected'))}</p>`}}};
  }
 };
}
