/**
 * W04 Mastery — surface-owned LEFT queue semantics.
 *
 * The shared W04 collection shell is intentionally kept unchanged. It emits the common queue
 * host, while this surface owns the filter vocabulary inside that host. This prevents Evidence
 * intake labels from becoming Mastery navigation without granting Mastery ownership of shared
 * shell geometry or global Presentation.
 */

import {activeLocale,pickText} from './i18n.js';

type MasteryRow = { judgment?: string; freshness?: string };
type MasteryDomain = { records: MasteryRow[] };
type MasteryCollection = { setFilter: (query: string) => void };

type Segment = Readonly<{key:string; query:string; match:(row:MasteryRow)=>boolean}>;

const SEGMENTS: readonly Segment[] = Object.freeze([
  Object.freeze({key:'queueAll',query:'',match:()=>true}),
  Object.freeze({key:'queueMastered',query:'MASTERED',match:r=>r.judgment==='MASTERED'}),
  Object.freeze({key:'queueNotMastered',query:'NOT_MASTERED',match:r=>r.judgment==='NOT_MASTERED'}),
  Object.freeze({key:'queueInconclusive',query:'INCONCLUSIVE',match:r=>r.judgment==='INCONCLUSIVE'}),
  Object.freeze({key:'queueEvidenceGap',query:'INSUFFICIENT_EVIDENCE',match:r=>r.judgment==='INSUFFICIENT_EVIDENCE'}),
  Object.freeze({key:'queueNotEvaluated',query:'NOT_EVALUATED',match:r=>r.judgment==='NOT_EVALUATED'}),
  Object.freeze({key:'queueRevalidation',query:'REVALIDATION_REQUIRED',match:r=>r.freshness==='REVALIDATION_REQUIRED'})
]);

const escapeHtml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'} as Record<string,string>)[c] as string);

let activeQuery='';

function syncMasteryEmptyVocabulary(domain:MasteryDomain):void{
  if(document.body?.dataset?.consumer!=='mastery')return;
  const ar=activeLocale()==='ar';
  const leftEmpty=document.querySelector('#domainLeftRegion .m0-collection .state-token[data-state="empty"]');
  if(leftEmpty){const value=ar?'لا توجد تقييمات إتقان حتى الآن.':'No mastery evaluations yet.';if(leftEmpty.textContent!==value)leftEmpty.textContent=value;}
  const queueNote=document.querySelector('#domainLeftRegion .w04-queue-note');
  if(queueNote){const count=domain.records.length;const value=ar?`تقييمات الإتقان: ${count} · إكمال النشاط وحده لا ينشئ حكم إتقان.`:`${count} ${count===1?'evaluation':'evaluations'} · Completion alone does not create a mastery judgment.`;if(queueNote.textContent!==value)queueNote.textContent=value;}
}

function render():void{
  try{(globalThis as any).CEPFoundation?.m0Composition?.mounted?.render?.();}catch{/* presentation refresh only */}
}

function sync(domain:MasteryDomain,collection:MasteryCollection):void{
  if(document.body?.dataset?.consumer!=='mastery')return;
  const head=document.querySelector('#domainLeftRegion [data-w04-queue-head]');
  if(!head)return;
  const host=head.querySelector<HTMLElement>(':scope > .w04-segments');
  if(!host)return;
  const T:any=pickText(activeLocale());
  const key=`${activeLocale()}::${activeQuery}::${domain.records.length}::${SEGMENTS.map(s=>`${s.key}:${domain.records.filter(s.match).length}`).join('|')}`;
  if(host.dataset.masteryQueueKey===key)return;
  host.dataset.masteryQueueKey=key;
  host.setAttribute('aria-label',T.queueAria);
  host.innerHTML=SEGMENTS.map(segment=>{
    const pressed=activeQuery===segment.query?'true':'false';
    const count=domain.records.filter(segment.match).length;
    return `<button type="button" class="w04-segment" data-mastery-filter="${escapeHtml(segment.query)}" aria-pressed="${pressed}">`
      +`<span dir="auto">${escapeHtml(T[segment.key])}</span><bdi class="w04-seg-count">${count}</bdi></button>`;
  }).join('');
  host.querySelectorAll<HTMLButtonElement>('[data-mastery-filter]').forEach(button=>{
    button.addEventListener('click',event=>{
      event.preventDefault();event.stopPropagation();
      const query=button.getAttribute('data-mastery-filter')||'';
      if(activeQuery===query)return;
      activeQuery=query;
      try{collection.setFilter(query);}catch{/* collection remains authoritative */}
      render();
    });
  });
}

export function installMasteryLeftComposition(domain:MasteryDomain,collection:MasteryCollection):void{
  if(typeof document==='undefined'||typeof MutationObserver==='undefined')return;
  const run=()=>{try{sync(domain,collection);syncMasteryEmptyVocabulary(domain);}catch{/* local presentation must never fabricate domain state */}};
  run();
  const observer=new MutationObserver(run);
  observer.observe(document.documentElement,{childList:true,subtree:true});
}

export default installMasteryLeftComposition;
