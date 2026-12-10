/**
 * W03-LABS · LEFT region — Lab Structure.
 *
 * This pane answers "what is this lab made of?" for the lab-authoring task: the eleven
 * definition facets the author steps through, then the graph itself as a numbered task rail
 * plus its authored branches. It is a structure pane for ONE lab definition — not a document
 * collection, not a course tree, not a borrowed Library/Learn composition.
 */
import {esc,countText,type LabLocale} from './i18n.js';
import {icon} from './icons.js';

export const FACETS=[
  {id:'overview',icon:'overview'},
  {id:'knowledge',icon:'knowledge'},
  {id:'environment',icon:'environment'},
  {id:'initial',icon:'initial'},
  {id:'taskGraph',icon:'graph'},
  {id:'tools',icon:'tools'},
  {id:'signals',icon:'signals'},
  {id:'validation',icon:'validation'},
  {id:'safety',icon:'safety'},
  {id:'result',icon:'result'},
  {id:'completion',icon:'completion'}
] as const;

export interface StructureContext{
  t:Record<string,string>;
  locale:LabLocale;
  projection:any;
  facet:string;
  selectedId:string|null;
  selectedKind:string;
  validation:any;
  renderRows?:(key:string,rows:any[],rowId:(row:any,index?:number)=>string,renderRow:(row:any,index:number)=>string)=>string;
}

export function renderStructure(ctx:StructureContext){
  const {t,projection,facet,selectedId,selectedKind,validation}=ctx;
  const tasks=projection.tasks||[],edges=projection.edges||[];
  const branches=edges.filter((e:any)=>['branch','conditional','optional'].includes(e.type));
  const toolCount=(projection.requiredTools||[]).length;
  const counts:Record<string,number|null>={taskGraph:tasks.length,tools:toolCount,signals:tasks.filter((x:any)=>x.expectedSignal).length,completion:tasks.length,validation:(validation?.errors||[]).length,knowledge:(projection.knowledgeLinks||[]).length};
  const facetItem=(f:{id:string;icon:string})=>{
    const label=t[f.id]||f.id;
    const n=counts[f.id];
    return `<button type="button" class="w03l-navitem" data-facet="${esc(f.id)}" aria-current="${facet===f.id}">${icon(f.icon)}<span>${esc(label)}</span>${n===undefined||n===null?'':`<small>${n}</small>`}</button>`;
  };
  const step=(task:any,index:number)=>`<button type="button" class="w03l-step" data-step="${esc(task.id)}" data-selected="${selectedKind==='task'&&selectedId===task.id}" aria-pressed="${selectedKind==='task'&&selectedId===task.id}">
      <span class="num" aria-hidden="true">${index+1}</span>
      <span class="lbl">${esc(task.title||task.id)}${String(task.completion||'')==='Optional'?`<span class="opt" style="margin-inline-start:6px">${esc(t.optionalCompletion)}</span>`:''}</span>
    </button>`;
  const branchItem=(edge:any)=>`<button type="button" class="w03l-step" data-branch="${esc(edge.id)}" data-selected="${selectedKind==='branch'&&selectedId===edge.id}" aria-pressed="${selectedKind==='branch'&&selectedId===edge.id}">
      <span class="num" aria-hidden="true">${icon('branch',11)}</span>
      <span class="lbl">${esc(edge.label||edge.condition||t[edge.type]||edge.type)} <bdi dir="ltr">${esc(edge.from)}→${esc(edge.to)}</bdi></span>
    </button>`;
  const catalogs=projection.catalog||[],sessionState=projection.sessions||{items:[],activeSessionId:null};
  const labList=catalogs.map((l:any)=>`<button type="button" class="w03l-step" data-lab-open="${esc(l.id)}" data-selected="${l.active}" aria-current="${l.active?'true':'false'}" title="${esc(l.id+' @ '+l.revision)}"><span class="num" aria-hidden="true">${icon('graph',11)}</span><span class="lbl">${esc(l.title||l.id)} · <bdi dir="ltr">${esc(l.revision)}</bdi></span></button>`).join('');
  const sessionList=(sessionState.items||[]).map((s:any)=>`<button type="button" class="w03l-step" data-session-select="${esc(s.id)}" data-selected="${s.active}" aria-pressed="${s.active}"><span class="num" aria-hidden="true">${icon('check',11)}</span><span class="lbl"><bdi dir="ltr">${esc(s.id)}</bdi> · ${esc(s.status)}</span></button>`).join('');
  return `<section class="w03l-struct" data-lab-region-owner="W03-LABS" aria-label="${esc(t.structureAria)}">
    <header class="w03l-struct-head">${icon('graph',15)}<h3>${esc(t.structure)}</h3><span class="w03l-count" title="${esc(countText(tasks.length,'tasks',ctx.locale))}">${tasks.length}</span></header>
    <div class="w03l-collection" aria-label="${esc(t.labCatalog)}"><div class="w03l-group">${esc(t.labCatalog)} <button type="button" class="w03l-mini-action" data-lab-create>${esc(t.newLab)}</button></div><div class="w03l-steps">${labList}</div></div>
    <div class="w03l-collection" aria-label="${esc(t.labSessions)}"><div class="w03l-group">${esc(t.labSessions)} <button type="button" class="w03l-mini-action" data-session-create>${esc(t.newSession)}</button></div><details><summary>${esc(t.sessionRelations)}</summary>${['scenario','enterprise'].map(kind=>`<label class="w03l-input-row">${esc(t[kind+'Ref'])}<input dir="auto" data-session-ref="${kind}-id" placeholder="ID"><input dir="auto" data-session-ref="${kind}-revision" placeholder="${esc(t.revision)}"></label>`).join('')}</details><div class="w03l-steps">${sessionList||`<p class="w03l-empty">${esc(t.noSessions)}</p>`}</div><p class="w03l-truth-note">${esc(t.sessionTruth)}</p></div>
    <nav class="w03l-nav" aria-label="${esc(t.structureAria)}">${FACETS.map(facetItem).join('')}</nav>
    <div class="w03l-rule" role="separator"></div>
    <div class="w03l-group">${esc(t.taskGraph)}<span class="n">${tasks.length}</span></div>
    <div class="w03l-steps">${(ctx.renderRows?ctx.renderRows('Lab tasks',tasks,task=>String(task.id),step):tasks.map(step).join(''))||`<p class="w03l-empty">${esc(t.emptyGraph)} — ${esc(t.emptyGraphHint)}</p>`}</div>
    <div class="w03l-rule" role="separator"></div>
    <div class="w03l-group">${esc(t.branches)}<span class="n">${branches.length}</span></div>
    <div class="w03l-steps">${(ctx.renderRows?ctx.renderRows('Lab branches',branches,edge=>String(edge.id),branchItem):branches.map(branchItem).join(''))||`<p class="w03l-empty">${esc(t.noBranches)}</p>`}</div>
  </section>`;
}
