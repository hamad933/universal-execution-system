/**
 * W03-SCENARIOS · the four workbench projections of one scenario definition.
 *
 * The center is the surface's real work area: a time-ordered authoring surface, not a card
 * dashboard. Four projections exist because scenario authoring has four genuine questions:
 *   timeline  — what happens when (default work surface, reference-shaped)
 *   flow      — how the phases chain into one continuous sequence
 *   topology  — how elements relate once author links are added (shared spatial kernel)
 *   canvas     — a per-phase authoring board with the full authored field set
 * Every projection reads the SAME domain projection; none invents content.
 */
import {countText,esc,icon,kindColor,kindIcon,kindLabel,nodeSubtitle,phaseNumber,stateBlock} from './util.js';

export interface ScenarioViewContext{
  renderRows?:(key:string,rows:any[],rowId:(row:any)=>string,renderRow:(row:any,index:number)=>string)=>string;
  phaseColumns?:number;
  t:Record<string,string>;
  projection:any;
  selectedId:string|null;
  selectedPhaseId:string|null;
  relations:Array<{id:string;source:string;target:string;type:string}>;
  locale:string;
}

const nodeButton=(item:any,ctx:ScenarioViewContext)=>{
  const kind=String(item.kind||'event');
  const subtitle=nodeSubtitle(item);
  const pressed=ctx.selectedId===item.id;
  return `<button type="button" class="w03-node" data-node="${esc(item.id)}" data-window-focus-key="${esc(item.id)}" data-kind="${esc(kind)}" aria-pressed="${pressed}" style="--kn:${kindColor(kind)}">
    <span class="ic">${icon(kindIcon(kind))}</span>
    <span><span class="tt">${esc(item.title||item.id)}</span>${subtitle?`<span class="sb">${esc(subtitle)}</span>`:''}</span>
  </button>`;
};

const arrow=`<span class="w03-arrow" aria-hidden="true"></span>`;

const phaseTitle=(phase:any)=>String(phase?.name||phase?.id||'').replace(/^\d+\s*/,'');

/** Timeline · reference-shaped: numbered rail, horizontal element chain, add placeholder. */
export const renderTimeline=(ctx:ScenarioViewContext)=>{
  const {t,projection}=ctx;
  const phases=projection.phases||[];
  if(!phases.length)return stateBlock(t.empty,t.emptyHint);
  const phaseRow=(phase:any,index:number)=>{
    const items=phase.elements||[];
    const selected=ctx.selectedPhaseId===phase.id;
    const chain=items.map((item:any,i:number)=>`${i?arrow:''}${nodeButton(item,ctx)}`).join('');
    return `<section class="w03-row" role="listitem" data-phase-row="${esc(phase.id)}" data-selected="${selected}">
      <div class="w03-rail">
        <button type="button" class="w03-num" data-phase="${esc(phase.id)}" data-window-focus-key="phase:${esc(phase.id)}" aria-pressed="${selected}" title="${esc(t.phase)} ${esc(phaseNumber(phase,index))} · ${esc(phaseTitle(phase))}"><bdi dir="ltr">${esc(phaseNumber(phase,index))}</bdi></button>
        <span class="w03-conn" aria-hidden="true"></span>
      </div>
      <div class="w03-lane">
        <div class="w03-lane-head" data-phase-header="${esc(phase.id)}"><button type="button" class="w03-phase-name" data-phase="${esc(phase.id)}" data-phase-name="${esc(phase.id)}" aria-pressed="${selected}"><strong>${esc(phaseTitle(phase))}</strong></button></div>
        <div class="w03-chain" data-phase-slots="${esc(phase.id)}">${chain}</div>
        <button type="button" class="w03-add" data-add-to="${esc(phase.id)}">${icon('plus')}${esc(t.addElement)}</button>
      </div>
    </section>`;
  };return `<div class="w03-lanes" role="list" aria-label="${esc(t.ariaLanes)}">${ctx.renderRows?ctx.renderRows('Scenario timeline phases',phases,phase=>String(phase.id),phaseRow):phases.map(phaseRow).join('')}</div>`;
};

/** Flow · one continuous cross-phase sequence with inline phase gates. */
export const renderFlow=(ctx:ScenarioViewContext)=>{
  const {t,projection,relations}=ctx;
  const phases=projection.phases||[];
  if(!phases.length)return stateBlock(t.empty,t.emptyHint);
  const ids=new Set<string>();
  phases.forEach((p:any)=>(p.elements||[]).forEach((e:any)=>ids.add(e.id)));
  const phaseRow=(phase:any,index:number)=>{
    const items=phase.elements||[];
    const inner=items.map((item:any,i:number)=>`${i?arrow:''}${nodeButton(item,ctx)}`).join('');
    const conditional=relations.filter(r=>ids.has(r.source)&&ids.has(r.target)&&items.some((e:any)=>e.id===r.source))
      .map(r=>`<span class="w03-cond"><i aria-hidden="true"></i><span>${esc(labelOf(projection,r.source))} → ${esc(labelOf(projection,r.target))} · ${esc(t.conditional)}</span></span>`).join('');
    const markup=`<button type="button" class="w03-gate w03-phase-name" data-phase="${esc(phase.id)}" data-phase-name="${esc(phase.id)}" data-window-focus-key="phase:${esc(phase.id)}" aria-pressed="${ctx.selectedPhaseId===phase.id}"><b><bdi dir="ltr">${esc(phaseNumber(phase,index))}</bdi></b><span>${esc(phaseTitle(phase))}</span><small>${esc(countText(items.length,'element',ctx.locale))}</small></button>
      <div class="w03-chain" data-phase-slots="${esc(phase.id)}">${inner}${conditional}</div>`;
    return `<section class="w03-flow-phase" data-phase-row="${esc(phase.id)}">${markup}</section>`;
  };return `<div class="w03-flow"${ctx.renderRows?' style="display:block"':''}>${ctx.renderRows?ctx.renderRows('Scenario flow phases',phases,phase=>String(phase.id),phaseRow):phases.map(phaseRow).join('')}</div>`;
};

/** Canvas · per-phase authoring board showing the full authored field set. */
export const renderCanvas=(ctx:ScenarioViewContext)=>{
  const {t,projection,locale}=ctx;
  const phases=projection.phases||[];
  if(!phases.length)return stateBlock(t.empty,t.emptyHint);
  const rowsOf=(item:any)=>{
    const rows:Array<[string,string]>=[];
    const push=(k:string,v:any)=>{if(v!==undefined&&v!==null&&String(v).trim()!=='')rows.push([k,String(v)])};
    push(t.type,kindLabel(String(item.kind||'event'),t));
    push(locale==='ar'?'التفاصيل':'Details',item.detail);
    push(t.recipient,item.recipient||item.participant);
    push(t.trigger,item.trigger);
    push(t.source,item.source);
    push(t.delivery,item.delivery);
    push(t.payloadType,item.payloadType);
    push(t.channel,item.channel);
    push(t.condition,item.condition);
    push(t.branchImpact,item.branchImpact);
    if(item.labRef)push(t.modules,`${item.labRef.id}@${item.labRef.revision}`);
    return rows;
  };
  const phaseRow=(phase:any,index:number)=>{
    const items=phase.elements||[];
    return `<section class="w03-col" data-phase-col="${esc(phase.id)}">
      <header class="w03-col-head" data-phase-header="${esc(phase.id)}"><button type="button" class="w03-phase-name" data-phase="${esc(phase.id)}" aria-pressed="${ctx.selectedPhaseId===phase.id}"><bdi dir="ltr">${esc(phaseNumber(phase,index))}</bdi></button><button type="button" class="w03-phase-name" data-phase="${esc(phase.id)}" data-phase-name="${esc(phase.id)}" data-window-focus-key="phase:${esc(phase.id)}" aria-pressed="${ctx.selectedPhaseId===phase.id}"><span>${esc(phaseTitle(phase))}</span></button><small>${esc(countText(items.length,'element',ctx.locale))}</small></header>
      <div class="w03-col-body" data-phase-slots="${esc(phase.id)}">${items.length?items.map((item:any)=>{
        const kind=String(item.kind||'event'),rows=rowsOf(item);
        return `<button type="button" class="w03-card" data-node="${esc(item.id)}" data-window-focus-key="${esc(item.id)}" data-kind="${esc(kind)}" aria-pressed="${ctx.selectedId===item.id}" style="--kn:${kindColor(kind)}">
          <span class="kk">${icon(kindIcon(kind))}${esc(kindLabel(kind,t))}</span>
          <span class="tt">${esc(item.title||item.id)}</span>
          <dl>${rows.map(([k,v])=>`<dt>${esc(k)}</dt><dd><bdi dir="auto">${esc(v)}</bdi></dd>`).join('')}</dl>
        </button>`;
      }).join(''):`<p class="w03-snote">${esc(t.emptyFacet)}</p>`}</div>
      <footer class="w03-col-foot"><button type="button" class="w03-add" data-add-to="${esc(phase.id)}">${icon('plus')}${esc(t.addElement)}</button></footer>
    </section>`;
  };
  if(ctx.renderRows){const columns=Math.max(1,ctx.phaseColumns||2),groups=[];for(let index=0;index<phases.length;index+=columns)groups.push(phases.slice(index,index+columns));return `<div class="w03-columns" style="display:block;padding:0">${ctx.renderRows('Scenario canvas phase rows',groups,group=>String(group[0].id),(group,index)=>`<div class="w03-columns">${group.map((phase,j)=>phaseRow(phase,index*columns+j)).join('')}</div>`)}</div>`;}
  return `<div class="w03-columns">${phases.map(phaseRow).join('')}</div>`;
};

/** Topology projects actual relations only. Phase membership/order remain structural, not edges. */
export const topologyGraph=(projection:any,relations:Array<any>)=>{
  const phases=projection.phases||[];
  const nodes:any[]=[],edges:any[]=[];
  phases.forEach((phase:any,pi:number)=>{
    const phaseNode=`phase:${phase.id}`;
    nodes.push({id:phaseNode,label:phaseTitle(phase),type:'phase',status:`${(phase.elements||[]).length}`,x:70+pi*262,y:46});
    (phase.elements||[]).forEach((item:any,ei:number)=>{
      nodes.push({id:item.id,label:item.title||item.id,type:String(item.presentationState?.displayType||item.kind||'event'),deviceType:item.deviceType||item.type,iconKey:item.iconKey,status:phaseTitle(phase),x:70+pi*262,y:172+ei*132});
    });
  });
  const known=new Set(nodes.map(n=>n.id));
  relations.filter(r=>known.has(r.source)&&known.has(r.target)).forEach(r=>edges.push({id:r.id,source:r.source,target:r.target,type:r.type||'Authored link',label:r.label||'',direction:r.direction||'directed',canonicalId:r.canonicalId||r.id,canonicalVersion:r.canonicalVersion,kind:'domain-projection'}));
  return {nodes,edges};
};

export const labelOf=(projection:any,id:string)=>{
  for(const phase of projection.phases||[])for(const item of phase.elements||[])if(item.id===id)return item.title||item.id;
  return id;
};

export const renderBoardBody=(view:string,ctx:ScenarioViewContext)=>{
  const label=esc((ctx.t as any)[view]||ctx.t.ariaBoard);
  const body=view==='flow'?renderFlow(ctx)
    :view==='canvas'?renderCanvas(ctx)
    :view==='topology'?`<div class="w03-topo" data-topology aria-label="${esc(ctx.t.ariaBoard)}"></div>`
    :renderTimeline(ctx);
  /* tab + panel wiring: every view is a labelled, focusable tabpanel (keyboard-reachable) */
  return `<div class="w03-viewpanel" role="tabpanel" tabindex="0" aria-label="${label}">${body}</div>`;
};
