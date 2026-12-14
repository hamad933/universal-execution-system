import {AnalyticalCompareHost} from '../../foundation/analytical/compare-host.js';
import {TimelineReplayHost} from '../../foundation/timeline/replay-host.js';
import {resultsLocale,resultsT} from './i18n.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const attr=esc;
// Encoded tuples avoid collisions across distinct valid Result ID/revision pairs.
const refKey=ref=>ref?JSON.stringify([ref.resultId,ref.revisionId]):'';
const exactLabel=(item,locale)=>item?.label||item?.ref?.resultId||(locale==='ar'?'نتيجة':'Result');
const MODE_KEYS=Object.freeze(['result','replay','aar','compare']);

function shellStyle(){return `<style>
[data-results-studio]{--rs-border:color-mix(in srgb,currentColor 16%,transparent);--rs-soft:color-mix(in srgb,var(--text) 6%,transparent);--rs-strong:color-mix(in srgb,currentColor 12%,transparent);--rs-accent:Highlight;--rs-muted:color-mix(in srgb,currentColor 66%,transparent);display:grid;grid-template-rows:auto minmax(0,1fr);min-height:0;height:100%;background:var(--bg1,Canvas);color:var(--text,CanvasText);font:inherit;border:1px solid var(--rs-border);border-radius:16px;overflow:hidden}
[data-results-studio] *{box-sizing:border-box}[data-results-studio] button,[data-results-studio] textarea,[data-results-studio] select{font:inherit;color:inherit}[data-results-studio] button,[data-results-studio] select{min-height:36px;border:1px solid var(--rs-border);border-radius:9px;background:var(--bg1,Canvas);padding:7px 11px}[data-results-studio] button{cursor:pointer}[data-results-studio] button:hover{background:var(--rs-soft)}[data-results-studio] button:disabled{opacity:.45;cursor:not-allowed}[data-results-studio] button:focus-visible,[data-results-studio] textarea:focus-visible,[data-results-studio] select:focus-visible{outline:3px solid Highlight;outline-offset:2px}
[data-results-studio] .rs-workbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border-bottom:1px solid var(--rs-border);background:color-mix(in srgb,Canvas 94%,Highlight 6%);min-width:0}[data-results-studio] .rs-modes{display:flex;gap:4px;flex-wrap:wrap;min-width:0}[data-results-studio] .rs-mode[aria-selected=true]{border-color:var(--rs-accent);background:color-mix(in srgb,var(--accent) 13%,var(--bg1));font-weight:750}[data-results-studio] .rs-mode[aria-selected=true]::after{content:'';display:block;height:2px;background:Highlight;margin-top:5px;border-radius:99px}[data-results-studio] .rs-top-actions{display:flex;gap:6px;margin-inline-start:auto;align-items:center;flex-wrap:wrap}[data-results-studio] [data-results-status]{font-size:.78rem;opacity:.7;min-width:0;overflow-wrap:anywhere}
[data-results-studio] .rs-grid{display:grid;grid-template-columns:minmax(190px,240px) minmax(0,1fr) minmax(220px,300px);min-height:0;height:100%}[data-results-studio] .rs-left,[data-results-studio] .rs-right{padding:12px;background:var(--rs-soft);overflow:auto}[data-results-studio] .rs-left{border-inline-end:1px solid var(--rs-border)}[data-results-studio] .rs-right{border-inline-start:1px solid var(--rs-border)}[data-results-studio] .rs-center{padding:12px;min-width:0;min-height:0;overflow:auto}[data-results-studio] .rs-pane-title{display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:10px}[data-results-studio] .rs-pane-title h2,[data-results-studio] .rs-pane-title h3{font-size:.82rem;margin:0;text-transform:uppercase;letter-spacing:.05em;opacity:.72}[data-results-studio] .rs-results{display:grid;gap:6px}[data-results-studio] .rs-result{width:100%;text-align:start;display:grid;gap:3px;padding:10px}[data-results-studio] .rs-result[aria-current=true]{border-color:Highlight;background:color-mix(in srgb,var(--accent) 10%,var(--bg1))}[data-results-studio] .rs-result small{opacity:.65;overflow-wrap:anywhere}[data-results-studio] .rs-structure{display:grid;gap:5px;margin-top:14px}[data-results-studio] .rs-structure div{padding:7px 9px;border-radius:7px;font-size:.82rem}[data-results-studio] .rs-structure div:first-child{background:var(--rs-strong);font-weight:700}
[data-results-studio] .rs-card{border:1px solid var(--rs-border);border-radius:12px;background:var(--bg1,Canvas);padding:14px}[data-results-studio] .rs-card+.rs-card{margin-top:10px}[data-results-studio] .rs-card h2,[data-results-studio] .rs-card h3{margin:0 0 8px;font-size:.94rem}[data-results-studio] .rs-meta{display:grid;grid-template-columns:minmax(120px,.42fr) minmax(0,1fr);gap:1px;border:1px solid var(--rs-border);border-radius:10px;overflow:hidden}[data-results-studio] .rs-meta>div{display:contents}[data-results-studio] .rs-meta dt,[data-results-studio] .rs-meta dd{margin:0;padding:8px 10px;background:var(--rs-soft);overflow-wrap:anywhere}[data-results-studio] .rs-meta dt{font-weight:700}[data-results-studio] .rs-right{container-type:inline-size;container-name:results-context}@container results-context (max-width:360px){[data-results-studio] .rs-right .rs-meta{grid-template-columns:minmax(0,1fr)}[data-results-studio] .rs-right .rs-meta dt,[data-results-studio] .rs-right .rs-meta dd{min-width:0;overflow-wrap:anywhere;word-break:normal}}[data-results-studio] .rs-inert{white-space:pre-wrap;word-break:break-word;max-height:240px;overflow:auto;padding:10px;border:1px solid var(--rs-border);border-radius:9px;background:var(--rs-soft);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.78rem}
[data-results-studio] .rs-aar{display:grid;gap:12px}[data-results-studio] .rs-aar textarea{width:100%;min-height:210px;resize:vertical;border:1px solid var(--rs-border);border-radius:10px;background:var(--bg1,Canvas);padding:12px;line-height:1.55}[data-results-studio] .rs-aar-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}[data-results-studio] .rs-status{font-size:.8rem;opacity:.75}[data-results-studio] .rs-history{display:grid;gap:6px;margin-top:8px}[data-results-studio] .rs-history article{padding:9px;border:1px solid var(--rs-border);border-radius:9px;background:var(--rs-soft)}[data-results-studio] .rs-history li{list-style:none;padding:8px 9px;border:1px solid var(--rs-border);border-radius:9px;background:var(--rs-soft);display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 10px;align-items:baseline}[data-results-studio] .rs-history li strong{grid-column:1/-1;font-size:.88rem}[data-results-studio] .rs-history li small{font-size:.74rem;opacity:.72;overflow-wrap:anywhere}[data-results-studio] .rs-history ul{margin:0;padding:0;display:grid;gap:6px}
[data-results-studio] .rs-compare-select{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-bottom:10px}[data-results-studio] .rs-compare-select select{min-width:0}[data-results-studio] .rs-diffs{display:grid;gap:6px}[data-results-studio] .rs-diff{display:grid;grid-template-columns:minmax(130px,.55fr) 90px minmax(120px,1fr) minmax(120px,1fr);gap:1px;border:1px solid var(--rs-border);border-radius:9px;overflow:hidden}[data-results-studio] .rs-diff>*{padding:8px;background:var(--rs-soft);overflow-wrap:anywhere}[data-results-studio] .rs-diff strong{background:color-mix(in srgb,var(--accent) 8%,var(--bg1))}[data-results-studio] .rs-empty{display:grid;place-items:center;min-height:280px;text-align:center;padding:24px;opacity:.7}
@media(max-width:1100px){[data-results-studio] .rs-grid{grid-template-columns:minmax(170px,210px) minmax(0,1fr)}[data-results-studio] .rs-right{grid-column:1/-1;border-inline-start:0;border-top:1px solid var(--rs-border);max-height:260px}[data-results-studio] .rs-top-actions{margin-inline-start:0}[data-results-studio] .rs-compare-select{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}[data-results-studio] .rs-compare-select button{grid-column:1/-1}[data-results-studio] .rs-diff{grid-template-columns:minmax(110px,.7fr) 78px 1fr 1fr}}
@media(max-width:760px){[data-results-studio] .rs-grid{grid-template-columns:1fr}[data-results-studio] .rs-left{border-inline-end:0;border-bottom:1px solid var(--rs-border);max-height:220px}[data-results-studio] .rs-right{grid-column:auto}[data-results-studio] .rs-compare-select{grid-template-columns:1fr}[data-results-studio] .rs-diff{grid-template-columns:1fr 72px}[data-results-studio] .rs-diff>*:nth-child(n+3){grid-column:1/-1}[data-results-studio] .rs-meta{grid-template-columns:1fr}}
[data-results-studio][data-results-shell] .rs-grid{grid-template-columns:minmax(0,1fr)}
[data-results-studio][data-results-pane]{display:block;min-height:0;border:0;background:transparent;color:inherit}
[data-results-studio][data-results-pane] .rs-left,[data-results-studio][data-results-pane] .rs-right{border:0;max-height:none}
[data-results-studio][data-results-shell]{min-height:0;height:100%;border:0;border-radius:0;background:var(--panel,Canvas);color:inherit}
</style>`}

function refOptions(items,selected,locale){return items.map(item=>`<option value="${attr(refKey(item.ref))}" ${refKey(item.ref)===refKey(selected)?'selected':''}>${esc(exactLabel(item,locale))} · ${esc(item.ref.revisionId)}</option>`).join('')}
function ownershipMarkup(t,ownership){
  return `<section class="rs-card" data-results-ownership aria-label="${attr(t.ownership.title)}"><h3>${esc(t.ownership.title)}</h3><dl class="rs-meta"><div><dt>${esc(t.ownership.replay)}</dt><dd dir="ltr"><bdi class="m0-technical-token" dir="ltr">${esc(ownership.timelineReplayOwner)}</bdi></dd></div><div><dt>${esc(t.ownership.instances)}</dt><dd dir="ltr">1</dd></div><div><dt>${esc(t.ownership.compare)}</dt><dd dir="ltr"><bdi class="m0-technical-token" dir="ltr">${esc(ownership.analyticalCompareOwner)}</bdi></dd></div><div><dt>${esc(t.ownership.review)}</dt><dd>${esc(t.ownership.reviewNone)}</dd></div><div><dt>${esc(t.ownership.inert)}</dt><dd dir="ltr">${esc(t.ownership.inertNo)}</dd></div></dl></section>`;
}
function contextMarkup(t,locale,mode,projection,replay,aar,compare,ownership){
  const loop=new URLSearchParams(globalThis.location?.search||'').get('diagnostics')==='foundation'?ownershipMarkup(t,ownership):'';
  if(!projection)return `${loop}<div class="rs-empty">${esc(t.context.empty)}</div>`;
  if(mode==='replay')return `${loop}<div class="rs-card"><h3>${esc(t.context.replay.title)}</h3><dl class="rs-meta"><div><dt>${esc(t.context.replay.event)}</dt><dd dir="ltr">${esc(replay.selectedEventId||'—')}</dd></div><div><dt>${esc(t.context.replay.state)}</dt><dd>${esc(replay.state)}</dd></div><div><dt>${esc(t.context.replay.runtime)}</dt><dd dir="ltr">false</dd></div></dl></div>`;
  if(mode==='aar')return `${loop}<div class="rs-card"><h3>${esc(t.context.aar.title)}</h3><dl class="rs-meta"><div><dt>${esc(t.context.aar.analysis)}</dt><dd dir="ltr">${esc(aar.analysisId||t.context.aar.none)}</dd></div><div><dt>${esc(t.context.aar.revision)}</dt><dd>${esc(aar.revision||0)}</dd></div><div><dt>${esc(t.context.aar.state)}</dt><dd>${esc(aar.state)}</dd></div><div><dt>${esc(t.context.aar.facts)}</dt><dd dir="ltr">false</dd></div></dl></div>`;
  if(mode==='compare'&&compare)return `${loop}<div class="rs-card"><h3>${esc(t.context.compare.title)}</h3><dl class="rs-meta"><div><dt>${esc(t.context.compare.state)}</dt><dd>${esc(compare.state)}</dd></div><div><dt>${esc(t.context.compare.diffs)}</dt><dd>${esc(compare.differences?.length||0)}</dd></div><div><dt>${esc(t.context.compare.comparator)}</dt><dd dir="ltr">${esc(compare.receipt?.comparatorVersion||'—')}</dd></div></dl></div>`;
  return `${loop}<div class="rs-card"><h3>${esc(t.context.result.title)}</h3><dl class="rs-meta"><div><dt>${esc(t.context.result.result)}</dt><dd dir="ltr">${esc(projection.ref.resultId)}</dd></div><div><dt>${esc(t.context.result.revision)}</dt><dd dir="ltr">${esc(projection.ref.revisionId)}</dd></div><div><dt>${esc(t.context.result.digest)}</dt><dd dir="ltr">${esc(projection.ref.manifestDigest)}</dd></div><div><dt>${esc(t.context.result.sealed)}</dt><dd>${esc(t.context.result.yes)}</dd></div></dl></div><div class="rs-card"><h3>${esc(t.context.result.boundary)}</h3><p>${esc(t.context.result.boundaryText)}</p></div>`;
}

export function renderResultsSurface(root,composition,{dir=null,refs=[],locale=null,regions=null,workspace=null,onProjectionChanged=null}={}){
  if(!root||!composition)throw Error('RESULTS_PRESENTATION_INPUT_REQUIRED');
  const doc=root.ownerDocument||(typeof document!=='undefined'?document:null);
  let L=locale||resultsLocale(doc),t=resultsT(L);
  let modeNames=Object.freeze({result:t.modes.result,replay:t.modes.replay,aar:t.modes.aar,compare:t.modes.compare});
  const ownership=Object.freeze({timelineReplayOwner:String(composition.domain.replayOwner?.owner||'UNBOUND'),analyticalCompareOwner:String(composition.domain.compareOwner?.owner||'UNBOUND')});
  const docDir=String(doc?.documentElement?.dir||'').toLowerCase();
  root.dir=dir||(['rtl','ltr'].includes(docDir)?docDir:(L==='ar'?'rtl':'ltr'));
  root.lang=L;root.dataset.locale=L;root.dataset.surface='results';
  const catalog=composition.domain.listResults();
  const provider=composition.domain.providerAvailability();
  const normalizedRefs=(refs.length?refs:catalog.map(item=>item.ref)).map(ref=>catalog.find(item=>refKey(item.ref)===refKey(ref))?.ref||ref).filter(Boolean);
  const state={selectionEpoch:0,mode:'replay',selected:normalizedRefs[0]||catalog[0]?.ref||null,left:normalizedRefs[0]||catalog[0]?.ref||null,right:normalizedRefs[1]||catalog[1]?.ref||(catalog.length===1?catalog[0].ref:null),compare:null};
  let timelineHost=null,contextNode=null;
  const compareHost=new AnalyticalCompareHost(composition.domain.compareOwner);
  let comparedPair='';
  const status=message=>{const node=root.querySelector('[data-results-status]');if(node)node.textContent=message};
  const selectRef=key=>catalog.find(item=>refKey(item.ref)===key)?.ref||null;
  /** The ownership loop: replay/compare execute only through the injected shared owners, and the
   *  shared TimelineReplayOwner is never re-instantiated here (count stays exactly 1). */
  const attachReplay=ref=>{
    const current=composition.domain.replayState();
    if(current.ref&&refKey(current.ref)===refKey(ref)&&current.state!=='UNAVAILABLE')return current;
    return composition.bus.execute('results.replay',ref);
  };
  const renderCenter=()=>{
    const center=root.querySelector('[data-results-center]');if(!center)return;
    if(!state.selected){const messages={UNAVAILABLE:t.empty.UNAVAILABLE,EMPTY:t.empty.EMPTY,ERROR:`${t.resultMode.status}: ${provider.reason||''}`.trim()};center.innerHTML=`<div class="rs-empty" data-results-provider-state="${attr(provider.state)}">${esc(messages[provider.state]||t.empty.fallback)}</div>`;return}
    if(state.mode==='replay'){
      attachReplay(state.selected);
      center.innerHTML='<div data-results-timeline></div>';
      const recorded=composition.domain.recordedTimeline(state.selected).events;
      const captures=recorded.filter(event=>
        event.presentationMeta?.sourceEvent?.evidenceRef?.kind==='NATIVE_PCAP');
      const native=recorded.find(event=>event.presentationMeta?.sourceEvent?.runtimeTruth==='NATIVE_DEVICE');
      if(workspace&&native){
        const links=doc.createElement('div');links.className='rs-top-actions';
        const disks=doc.createElement('button');disks.type='button';disks.dataset.resultsNativeDisks='true';
        disks.textContent=L==='ar'?'أقراص التشغيل':'Run disks';
        disks.onclick=async()=>{
          try{
            const {openApplianceDisks}=await import('../../foundation/operational/appliance-actions.js');
            if(disks.isConnected)await openApplianceDisks(workspace,disks,native.presentationMeta.sourceEvent.runId);
          }catch(error){status(String(error.message||error));}
        };links.append(disks);
        for(const event of captures){
          const reference=event.presentationMeta.sourceEvent.evidenceRef,button=doc.createElement('button');
          button.type='button';button.dataset.resultsPcap=event.eventId;
          button.textContent=(L==='ar'?'عرض التقاط الشبكة':'Inspect network capture')+' · '+reference.digest.slice(0,8);
          button.onclick=async()=>{
            const {openApplianceCapture}=await import('../../foundation/operational/appliance-actions.js');
            if(button.isConnected)openApplianceCapture(workspace,button,reference.runId,reference.operationId);
          };
          links.append(button);
        }
        center.prepend(links);
      }
      timelineHost=new TimelineReplayHost(center.querySelector('[data-results-timeline]'),composition.domain.replayOwner,{onReceipt:receipt=>status(t.status.replay((receipt as {owner?:string;action?:string}).owner,(receipt as {owner?:string;action?:string}).action))});
      timelineHost.render();return;
    }
    if(state.mode==='aar'){
      const aar=composition.domain.aarProjection(state.selected),latest=aar.revisions?.at(-1),projection=composition.domain.resultProjection(state.selected),timeline=composition.domain.recordedTimeline(state.selected);
      const selectedAnchors=aar.workingAnchoredEventRefs??aar.anchoredEventRefs??[];
      const sequence=timeline.events.length?timeline.events.map((event,index)=>`<li class="rs-event"><strong dir="auto">${esc(index+1)}. ${esc(event.label)}</strong><small dir="ltr">${esc(event.eventId)}</small><small dir="auto">${esc(event.timestampLabel||'—')}</small>${event.kindLabel?`<small dir="ltr">${esc(event.kindLabel)}</small>`:''}${event.presentationMeta?.syntheticDisplayId?'' :`<button type="button" data-aar-anchor="${attr(event.eventId)}" aria-pressed="${selectedAnchors.includes(event.eventId)}" aria-label="${attr(t.aar.anchored)}: ${attr(event.label)}">${esc(t.aar.anchored)}</button>`}</li>`).join(''):`<p class="rs-status">${esc(t.aar.sequenceNone)}</p>`;
      const sources=`${(projection.provenanceRefs||[]).map(refValue=>`<li dir="ltr"><bdi class="m0-technical-token" dir="ltr">${esc(refValue)}</bdi></li>`).join('')}${projection.sourceRunInputRef?.runId?`<li dir="ltr"><bdi class="m0-technical-token" dir="ltr">${esc(t.aar.run)}: ${esc(projection.sourceRunInputRef.runId)}${projection.sourceRunInputRef.revisionId?`@${esc(projection.sourceRunInputRef.revisionId)}`:''}</bdi></li>`:''}`;
      center.innerHTML=`<section class="rs-aar"><div class="rs-card"><h2>${esc(t.aar.title)}</h2><p>${esc(t.aar.lede)}</p><textarea data-aar-text dir="auto" aria-label="${attr(t.aar.analysis)}">${esc(aar.workingText??latest?.text??'')}</textarea><div class="rs-aar-actions"><button type="button" data-aar-save>${esc(t.aar.save)}</button><span class="rs-status">${esc(t.aar.current)}: ${esc(aar.revision||0)} · ${esc(t.aar.digestRemains)}</span></div></div><div class="rs-card"><h3>${esc(t.aar.sequence)}</h3><p class="rs-status">${esc(t.aar.sequenceNote)}</p><ol class="rs-history" data-aar-sequence>${sequence}</ol></div><details class="rs-card"><summary>${esc(t.aar.sources)}</summary>${sources?`<ul class="rs-history">${sources}</ul>`:`<p class="rs-status">${esc(t.aar.sourcesNone)}</p>`}</details><div class="rs-card"><h3>${esc(t.aar.history)}</h3><div class="rs-history">${aar.revisions?.length?aar.revisions.map(rev=>`<article><strong>${esc(t.aar.current)} ${esc(rev.revision)}</strong><details><summary>${esc(t.aar.sources)}</summary><bdi dir="ltr">${esc(rev.analysisId)} · ${esc(rev.analysisDigest)}</bdi></details>${rev.anchoredEventRefs?.length?`<div dir="ltr">${esc(t.aar.anchored)}: <bdi dir="ltr">${esc(rev.anchoredEventRefs.join(', '))}</bdi></div>`:''}<p dir="auto">${esc(rev.text||'—')}</p></article>`).join(''):`<p>${esc(t.aar.none)}</p>`}</div></div></section>`;
      center.querySelector('[data-aar-text]')?.addEventListener('input',event=>composition.domain.updateAarDraft({ref:state.selected,text:event.target.value}));
      center.querySelectorAll('[data-aar-anchor]').forEach(button=>button.addEventListener('click',()=>{
        const ref=state.selected,text=center.querySelector('[data-aar-text]')?.value??'';
        const aarNow=composition.domain.aarProjection(ref),prior=aarNow.workingAnchoredEventRefs??aarNow.anchoredEventRefs??[];
        const id=button.dataset.aarAnchor,anchors=prior.includes(id)?prior.filter(value=>value!==id):[...prior,id];
        composition.domain.updateAarDraft({ref,text,anchoredEventRefs:anchors});
        button.setAttribute('aria-pressed',String(anchors.includes(id)));
      }));
      center.querySelector('[data-aar-save]')?.addEventListener('click',async(event)=>{
        const ref=structuredClone(state.selected),epoch=state.selectionEpoch,current=composition.domain.aarProjection(ref),text=center.querySelector('[data-aar-text]').value,button=event.currentTarget;
        button.disabled=true;status('PENDING');
        const stillCurrent=()=>root.isConnected&&state.selectionEpoch===epoch&&refKey(state.selected)===refKey(ref)&&state.mode==='aar';
        try{
          const result=await Promise.resolve(composition.bus.execute('results.annotate',{ref,text,analysisId:current.analysisId||undefined,expectedRevision:current.revision||0,state:'SAVED',anchoredEventRefs:current.workingAnchoredEventRefs??current.anchoredEventRefs??[]}));
          if(!stillCurrent())return;
          const committed=result?.ok===true&&result.persisted===true&&result.durabilityReceipt?.ok===true&&refKey(result.resultRef)===refKey(ref)&&result.revision===(current.revision||0)+1;
          status(committed?t.status.aarSaved(result.revision):result?.conflict||result?.state==='CONFLICT'?t.status.aarConflict:String(result?.storageCode||result?.code||'AAR_COMMIT_RECEIPT_INVALID'));
          renderCenter();renderContext();onProjectionChanged?.();
        }catch(error){if(stillCurrent())status(String(error?.message||'AAR_SAVE_FAILED'));}
        finally{if(button.isConnected)button.disabled=false;}
      });return;
    }
    if(state.mode==='compare'){
      center.innerHTML=`<div class="rs-compare-select"><select data-compare-left aria-label="${attr(t.compare.left)}">${refOptions(catalog,state.left,L)}</select><select data-compare-right aria-label="${attr(t.compare.right)}">${refOptions(catalog,state.right,L)}</select><button type="button" data-compare-run ${!state.left||!state.right?'disabled':''}>${esc(t.compare.run)}</button></div><p class="rs-status" data-compare-owner>${esc(t.compare.pinnedNote)}</p><div data-compare-outcome></div>`;
      const button=center.querySelector('[data-compare-run]'),out=center.querySelector('[data-compare-outcome]');
      const pairKey=()=>JSON.stringify([refKey(state.left),refKey(state.right)]);
      const run=()=>{
        if(!state.left||!state.right)return;
        const key=pairKey();
        if(!state.compare||comparedPair!==key||state.compare.state==='ERROR'){
          state.compare=composition.bus.execute('results.compare',{left:state.left,right:state.right});comparedPair=key;
        }
        if(state.compare.state==='ERROR')out.textContent=state.compare.reason||t.compare.failFallback;
        else compareHost.mount(out,state.compare.sessionId);
        renderContext();
      };
      const choose=(side,event)=>{
        state[side]=selectRef(event.target.value);button.disabled=!state.left||!state.right;
        if(pairKey()!==comparedPair){state.compare=null;out.replaceChildren();renderContext();}
      };
      center.querySelector('[data-compare-left]')?.addEventListener('change',event=>choose('left',event));
      center.querySelector('[data-compare-right]')?.addEventListener('change',event=>choose('right',event));
      button?.addEventListener('click',run);if(state.left&&state.right)run();return;
    }
    const projection=composition.domain.resultProjection(state.selected);
    const sourceRun=projection.sourceRunInputRef;
    // Historical facts stay inert; display only actual persisted Run bindings and provenance.
    const sourceRows=sourceRun?.runId?[ [t.resultMode.run,sourceRun.runId],[t.resultMode.runRevision,sourceRun.storageRevision],[t.resultMode.runDigest,sourceRun.storageDigest] ].filter(([,value])=>value!==undefined&&value!==null&&String(value)!=='').map(([label,value])=>`<div><dt>${esc(label)}</dt><dd dir="ltr"><bdi dir="ltr">${esc(value)}</bdi></dd></div>`).join(''):`<div><dt>${esc(t.resultMode.run)}</dt><dd>${esc(t.resultMode.notRecorded)}</dd></div>`;
    const provenance=(projection.provenanceRefs||[]).map(ref=>`<li dir="ltr"><bdi dir="ltr">${esc(ref)}</bdi></li>`).join('');
    const limitations=(projection.limitations||[]).map(value=>`<li dir="auto">${esc(typeof value==='string'?value:JSON.stringify(value))}</li>`).join('');
    center.innerHTML=`<div class="rs-card"><h2>${esc(projection.label)}</h2><p>${esc(t.resultMode.lede)}</p><dl class="rs-meta"><div><dt>${esc(t.resultMode.id)}</dt><dd dir="ltr">${esc(projection.ref.resultId)}</dd></div><div><dt>${esc(t.context.result.revision)}</dt><dd dir="ltr">${esc(projection.ref.revisionId)}</dd></div><div><dt>${esc(t.resultMode.status)}</dt><dd>${esc(projection.status)}</dd></div><div><dt>${esc(t.resultMode.schema)}</dt><dd dir="ltr">${esc(projection.schemaVersion||'—')}</dd></div><div><dt>${esc(t.resultMode.comparator)}</dt><dd dir="ltr">${esc(projection.comparatorVersion||'—')}</dd></div></dl></div><section class="rs-card" data-results-lineage><h3>${esc(t.resultMode.run)}</h3><dl class="rs-meta">${sourceRows}<div><dt>${esc(t.resultMode.manifest)}</dt><dd dir="ltr"><bdi dir="ltr">${esc(projection.ref.manifestDigest)}</bdi></dd></div><div><dt>${esc(t.resultMode.events)}</dt><dd>${esc(projection.recordedEventCount)}</dd></div></dl>${provenance?`<details><summary>${esc(t.resultMode.provenance)}</summary><ul>${provenance}</ul></details>`:''}${limitations?`<details><summary>${esc(t.resultMode.limitations)}</summary><ul>${limitations}</ul></details>`:''}</section>`;
  };
  const renderContext=()=>{const projection=state.selected?composition.domain.resultProjection(state.selected):null,replay=composition.domain.replayState(),aar=state.selected?composition.domain.aarProjection(state.selected):{},right=contextNode||root.querySelector('[data-results-context]');if(right)right.innerHTML=projection?contextMarkup(t,L,state.mode,projection,replay,aar,state.compare,ownership):`<p data-results-provider-state="${attr(provider.state)}">${esc(t.empty[provider.state]||t.empty.fallback)}</p>`};
  const renderShell=()=>{
    L=locale||resultsLocale(doc);t=resultsT(L);modeNames=Object.freeze({result:t.modes.result,replay:t.modes.replay,aar:t.modes.aar,compare:t.modes.compare});root.lang=L;root.dataset.locale=L;root.dir=dir||doc.documentElement.dir;
    root.innerHTML=`${shellStyle()}<section data-results-studio aria-label="${attr(t.aria.studio)}"><div class="rs-workbar"><div class="rs-modes" role="tablist" aria-label="${attr(t.aria.modes)}">${MODE_KEYS.map(key=>`<button type="button" class="rs-mode" role="tab" data-mode="${key}" aria-selected="${state.mode===key}">${esc(modeNames[key])}</button>`).join('')}</div><div class="rs-top-actions"><button type="button" data-handoff ${state.selected?'':'disabled'}>${esc(t.top.handoff)}</button><span role="status" aria-live="polite" data-results-status>${esc(t.bottom.ready)}</span></div></div><div class="rs-grid"><aside class="rs-left" aria-label="${attr(t.aria.structure)}"><div class="rs-pane-title"><h2>${esc(t.structure.title)}</h2><span>${catalog.length}</span></div><div class="rs-results">${catalog.map(item=>`<button type="button" class="rs-result" data-result-ref="${attr(refKey(item.ref))}" aria-current="${refKey(item.ref)===refKey(state.selected)}"><strong dir="auto">${esc(exactLabel(item,L))}</strong><small dir="ltr">${esc(item.ref.resultId)}@${esc(item.ref.revisionId)}</small><small>${esc(t.identity.events(item.eventCount))}</small></button>`).join('')}</div><div class="rs-structure" aria-label="${attr(t.structure.title)}">${t.structure.facets.map(facet=>`<div dir="auto">${esc(facet)}</div>`).join('')}</div></aside><main class="rs-center" data-results-center></main><aside class="rs-right" aria-label="${attr(t.aria.context)}"><div class="rs-pane-title"><h3>${esc(t.aria.context)}</h3></div><div data-results-context></div></aside></div></section>`;
    root.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>{if(!MODE_KEYS.includes(button.dataset.mode))return;state.mode=button.dataset.mode;state.compare=null;renderShell()}));
    root.querySelectorAll('[data-result-ref]').forEach(button=>button.addEventListener('click',()=>{state.selectionEpoch++;state.selected=selectRef(button.dataset.resultRef);if(!state.left)state.left=state.selected;renderShell()}));
    root.querySelector('[data-handoff]')?.addEventListener('click',()=>{const envelope=composition.bus.execute('results.handoff',{ref:state.selected});status(t.status.handoff(envelope.resultRef.resultId,envelope.resultRef.revisionId))});
    contextNode=root.querySelector('[data-results-context]');
    if(regions==='shell'&&workspace){
      const studio=root.querySelector('[data-results-studio]');studio.dataset.resultsShell='true';
      for(const [slot,selector,label] of [['LEFT','.rs-left',t.aria.structure],['RIGHT','.rs-right',t.aria.context]]){
        const pane=root.querySelector(selector),wrap=doc.createElement('section');wrap.dataset.resultsStudio='';wrap.dataset.resultsPane='true';wrap.append(pane);workspace.region(slot,{node:wrap,label});
      }
    }
    renderCenter();renderContext();onProjectionChanged?.();
  };
  renderShell();
  return {refresh:renderShell,focus:()=>root.querySelector('[data-mode]')?.focus(),setMode:mode=>{if(modeNames[mode]){state.mode=mode;renderShell()}},state:()=>({...state})};
}
