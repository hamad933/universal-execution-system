import {openAuthoredSpatialNode} from '../../foundation/spatial/authored-actions.js';
import {createCollectionViewportPlan} from '../../foundation/collection/viewport-window.js';
import {restoreSpatialCollections,applySpatialPlacement,captureSpatialPlacement,mountSpatialPlacementHistory} from '../../foundation/spatial/working-presentation.js';
import {projectSpatialTypedInspector} from '../../adapters/context-spatial.js';
import {bindTransientMenuLifecycle} from '../../foundation/global/menu-lifecycle.js';
/**
 * W03-LABS · the lab task-graph workbench (center + LEFT/RIGHT regions).
 *
 * Surface identity: this workspace exists so a lab author can compose ONE lab as a
 * dependency graph of discrete technical tasks and carry it validate → publish → run handoff.
 * The task graph IS the work surface: it occupies the whole board, and everything else in this
 * module exists to serve it — an authoring palette above it, a relationship legend and state
 * under it, the definition structure to its left, the authored context of the selected node to
 * its right.
 *
 * Anti-cloning: no composition is inherited from Library, Learn or Scenarios. Shared mechanics
 * used here are exactly the shared ones — SpatialInteractionKernel/SpatialView for the graph,
 * workspace.region() for the panes, SemanticCommandBus for the commands, and the global chrome.
 * Everything visible (grouping, hierarchy, density, emphasis, copy) is local to this surface.
 */
import {SpatialView} from '../../foundation/spatial.js';
import {activeLocale,pickText,esc,fill,countText,type LabLocale} from './i18n.js';
import {icon} from './icons.js';
import {ensureLabStyle} from './styles.js';
import {renderStructure} from './structure.js';
import {renderContext} from './context.js';

const foundation=()=>((globalThis as any).CEPFoundation||null);

/** Until the CEP-internal provider supplies an exact current snapshot, no fixture grants capabilities. */
export const LAB_ENVIRONMENT_BINDING=Object.freeze({
  provider:'UNBOUND',classification:'PROVIDER_NOT_BOUND',capabilities:Object.freeze([]),revision:null
});
export const LAB_TOOL_CONTEXT=Object.freeze({tools:Object.freeze({}),environmentBinding:Object.freeze({capabilities:Object.freeze([])})});

/** Dedicated owned adapter seam for read-only CEP Lab tool/environment provider snapshots. */
export const labExecutionContext=(snapshot:any=null)=>{
  if(snapshot?.sourceKind!=='CEP_INTERNAL_DOMAIN_PROVIDER'||snapshot?.current!==true||!snapshot.environmentBinding||!Array.isArray(snapshot.environmentBinding.capabilities))
    return {tools:{},environmentBinding:{capabilities:[]},classification:'PROVIDER_NOT_BOUND'};
  return {tools:structuredClone(snapshot.tools||{}),environmentBinding:structuredClone(snapshot.environmentBinding),classification:'CEP_INTERNAL_DOMAIN_PROVIDER'};
};

/* Reference-shaped node placement: a three-step spine, then task 3 fanning out to the required
 * successor above and the optional branch below — the fan-out is what makes the graph non-linear.
 * Column pitch (210) is derived from the Labs node card width so neighbouring cards never touch. */
const LAB_LAYOUT:Record<string,[number,number]>={
  'TASK-1':[20,150],'TASK-2':[236,150],'TASK-3':[452,150],'TASK-4':[630,20],'TASK-5':[630,284]
};
const layoutOf=(id:string,index:number):[number,number]=>
  LAB_LAYOUT[id]||[20+(index%3)*216,150+Math.floor(index/3)*164];

const edgeKind=(type:string)=>/optional/i.test(type)?'optional':/conditional|branch/i.test(type)?'conditional':'linear';

interface LabState{
  facet:string;
  tool:'select'|'connect';
  branchArmed:boolean;
  endpoints:string[];
  menu:string|null;
  status:{tone:'ok'|'warn'|'error'|'accent';text:string}|null;
}

export function mountLabTaskGraphIdentity(composition:any){
  if(typeof document==='undefined'||!composition?.domain)return null;
  const doc=document.querySelector('#centerPane .docscroll');if(!doc)return null;
  let host=document.querySelector('#m0StructuredSpatial') as HTMLElement|null;
  if(!host){host=document.createElement('section');host.id='m0StructuredSpatial';host.className='m0-structured-spatial';doc.prepend(host)}
  host.dataset.m0StructuredStudio='true';

  const domain=composition.domain,bus=composition.bus;
  const currentExecutionContext=()=>labExecutionContext(composition?.shared?.labRuntimeBinding?.()??foundation()?.nodeSessionRoute?.labRuntimeBinding?.());
  const state:LabState={facet:'taskGraph',tool:'select',branchArmed:false,endpoints:[],menu:null,status:null};
  // Rendering preserves the exact restored selection, including no selection.
  let view:SpatialView|null=null;
  let selectionScope:string|null=null;
  let chromeInstalled=false;
  let commandLocale:LabLocale|null=null;
  let paneObserver:MutationObserver|null=null;
  let lastFocus:string|null=null;

  const FOCUS_ATTRS=['data-step','data-facet','data-branch','data-tool','data-action','data-menu'];
  const focusKey=(el:Element|null)=>{
    if(!el||el===document.body)return null;
    for(const attr of FOCUS_ATTRS){const v=el.getAttribute?.(attr);if(v!==null&&v!==undefined)return `[${attr}="${v.replace(/"/g,'\\"')}"]`}
    return null;
  };

  const availability=(id:string)=>{
    try{
      const value=bus.availability(id,currentExecutionContext());
      if(value===true)return {enabled:true,reason:''};
      if(value===false)return {enabled:false,reason:''};
      return {enabled:value?.enabled!==false,reason:String(value?.reason||value?.code||'')};
    }catch{return {enabled:false,reason:''}}
  };

  const toolNames=(refs:any)=>{
    const list=Array.isArray(refs)?refs:[],tools=composition.domain.graphProjection().requiredTools||[];
    return list.map((ref:any)=>{
      const id=typeof ref==='string'?ref:ref?.id;
      const tool=tools.find((x:any)=>x.id===id);
      return String(tool?.name||id||'—');
    });
  };

  const labIdentity=()=>JSON.stringify([domain.definition.id,domain.definition.revision]);
  const labStatusScope=()=>JSON.stringify([labIdentity(),domain.version,domain.lifecycle,domain.publicationVerified]);
  let statusScope='',actionSequence=0;
  const setStatus=(tone:'ok'|'warn'|'error'|'accent',text:string)=>{statusScope=labStatusScope();state.status={tone,text}};
  const readyForRun=(preflight)=>preflight?.status==='READY'&&preflight.runStartAllowed===true;
  const projectedStatus=(projection,validation,preflight,t)=>{
    if(state.status&&statusScope===labStatusScope())return state.status;
    state.status=null;
    const n=(validation?.errors||[]).length;
    if(projection.lifecycle!=='PUBLISHED')return {tone:'warn',text:n?fill(t.stDraftFindings,{n}):t.stDraft};
    if(readyForRun(preflight))return {tone:'ok',text:t.stReady};
    return {tone:'warn',text:preflight?.status==='BLOCKED'?t.stPublishedBlocked:t.stPreflightUnknown};
  };

  const runCommand=async(id:string,payload:any,okText:string)=>{
    const identity=labIdentity(),initialScope=labStatusScope(),sequence=++actionSequence;
    const t=pickText(activeLocale());
    const stillCurrent=()=>sequence===actionSequence&&identity===labIdentity()&&(id==='labs.publish'||initialScope===labStatusScope());
    try{
      const pending=bus.execute(id,payload);
      if(pending&&typeof pending.then==='function'&&stillCurrent()){
        setStatus('accent',activeLocale()==='ar'?'جارٍ التحقق من الحفظ…':'Confirming saved publication…');render();
      }
      const result=await pending;
      if(!stillCurrent())return;
      if(id==='labs.validateDefinition'){
        state.facet='validation';
        if(result?.ok===true)setStatus('ok',t.stDefinitionValid);
        else if(result?.ok===false)setStatus('error',fill(t.stValidationFailed,{n:(result.errors||[]).length}));
        else setStatus('error',t.stPreflightUnknown);
      }else if(id==='labs.preflight'){
        state.facet='validation';
        if(readyForRun(result))setStatus('ok',t.stReady);
        else setStatus('error',result?.status==='BLOCKED'?t.stPublishedBlocked:t.stPreflightUnknown);
      }else if(result?.ok===false||result?.validation?.ok===false){
        state.facet='validation';setStatus('error',String(result.reason||result.code||t.blocked));
      }else if(id==='labs.publish'&&result?.canonicalPublication!==true&&domain.publicationVerified!==true){
        state.facet='validation';setStatus('error','W03_PUBLICATION_CANONICAL_READBACK_REQUIRED');
      }else if(id==='labs.handoff'&&(result?.ok!==true||!readyForRun(result.preflight))){
        state.facet='validation';setStatus('error',String(result?.code||t.stPublishedBlocked));
      }else if(id==='labs.publish'&&!result){
        state.facet='validation';setStatus('error','W03_PUBLICATION_CANONICAL_READBACK_REQUIRED');
      }else setStatus('ok',okText);
    }catch(error:any){if(!stillCurrent())return;state.facet='validation';setStatus('error',String(error?.message||error))}
    render();foundation()?.workspace?.refreshToolbar?.();
  };

  /* ---------------------------------------------------------------- selection + authoring */

  const selectTask=(id:string,event?:MouseEvent)=>{if(view?.model.nodes.some(node=>node.id===id)){view.selectTyped({kind:'node',id},{toggle:!!(event?.ctrlKey||event?.metaKey),range:!!event?.shiftKey,union:!!(event?.ctrlKey||event?.metaKey),source:'lab-structure-body'});return;}domain.select({kind:'task',id});state.facet='taskGraph';render()};
  const selectBranch=(id:string)=>{
    const selected=view?.model.selectionKernel.selectedRefs(),edgeId='edge:'+id;
    if(view&&!(selected?.length===1&&selected[0].kind==='edge'&&selected[0].id===edgeId)){
      view.selectTyped({kind:'edge',id:edgeId},{source:'labs-relationship-selection'});return;
    }
    domain.select({kind:'edge',id});state.facet='taskGraph';renderRegions();bindPaneControls(activeLocale());
  };

  const addTask=()=>{
    const projection=domain.graphProjection(),tasks=projection.tasks||[];
    let n=tasks.length+1,id=`TASK-${n}`;
    const ids=new Set(tasks.map((x:any)=>x.id));
    while(ids.has(id))id=`TASK-${++n}`;
    const locale=activeLocale();
    try{
      const result=bus.execute('labs.author',{op:'addTask',task:{
        id,title:locale==='ar'?`مهمة ${n}`:`Task ${n}`,nodeType:'action',
        validation:'UNBOUND',expectedSignal:'',
        description:locale==='ar'?'وصف المهمة المألفة.':'Description of the authored task.',
        objectiveType:locale==='ar'?'فحص سلوكي':'Behavior probe',
        requiredCapability:'',toolRefs:[],completion:'Required'
      },route:'labs-workbench'});
      if(result?.ok===false)setStatus('error',String(result.reason||result.code||''));
      else{state.facet='taskGraph';domain.select({kind:'task',id});setStatus('ok',String(pickText(locale).stTaskAdded))}
    }catch(error:any){setStatus('error',String(error?.message||error))}
    render();
  };

  const armConnect=(branch:boolean)=>{
    const t=pickText(activeLocale());
    state.tool='connect';state.branchArmed=branch;state.endpoints=[];
    setStatus('accent',t.connectArmed);render();
  };

  const onNodeClick=(id:string)=>{
    const t=pickText(activeLocale());
    if(state.tool==='connect'){
      if(!state.endpoints.length){state.endpoints=[id];domain.select({kind:'task',id});setStatus('accent',t.connectSource);render();return}
      const source=state.endpoints[0];
      state.endpoints=[];
      if(source===id){setStatus('error',t.connectBlocked.replace({reason:t.select} as any,String(t.select)));render();return}
      try{
        const result=bus.execute('labs.author',{op:'connect',edge:{
          from:source,to:id,type:state.branchArmed?'branch':'depends',
          condition:state.branchArmed?'Optional when generated signals are already explained':'',
          label:state.branchArmed?String(t.addBranch):String(t.linear)
        },route:'labs-workbench'});
        if(result?.ok===false)setStatus('error',String(result.reason||result.code||''));
        else{
          const projection=domain.graphProjection(),title=(x:string)=>(projection.tasks||[]).find((p:any)=>p.id===x)?.title||x;
          state.tool='select';state.branchArmed=false;
          setStatus('ok',fill(String(t.connected),{a:title(source),b:title(id)}));
        }
      }catch(error:any){state.tool='select';state.branchArmed=false;setStatus('error',String(error?.message||error))}
      domain.select({kind:'task',id});render();return;
    }
    selectTask(id);
  };

  const exportSummary=()=>{
    const t=pickText(activeLocale()),p=domain.graphProjection();
    const lines=[`${p.title} · ${p.identity.id}@${p.identity.revision} · ${p.lifecycle}`];
    if(p.purpose)lines.push(String(t.purpose)+': '+p.purpose);
    (p.tasks||[]).forEach((task:any,i:number)=>lines.push(`${i+1}. ${task.title||task.id} [${task.nodeType||'task'}] → ${task.expectedSignal||''}`));
    (p.edges||[]).forEach((edge:any)=>lines.push(`   ${edge.from} → ${edge.to} (${edge.type})`));
    const done=(ok:boolean)=>{setStatus(ok?'ok':'error',ok?String(t.stExported):String(t.stExportBlocked));render()};
    try{
      const clip=(navigator as any)?.clipboard;
      if(clip?.writeText)clip.writeText(lines.join('\n')).then(()=>done(true),()=>done(false));
      else done(false);
    }catch{done(false)}
  };

  const action=(name:string)=>{
    const locale=activeLocale(),t=pickText(locale);
    if(name==='validate'){runCommand('labs.validateDefinition',{},String(t.stDefinitionValid));return}
    if(name==='publish'){runCommand('labs.publish',{...currentExecutionContext(),route:'labs-workbench'},String(t.stPublished));return}
    if(name==='prepare'){runCommand('labs.handoff',currentExecutionContext(),String(t.stPrepared));return}
    if(name==='revise'){
      try{
        const result=bus.execute('labs.revise',{expectedVersion:domain.version,route:'labs-workbench'});
        setStatus(result?.snapshot?'ok':'error',result?.snapshot?String(t.stRevised):String(result?.reason||result?.code||''));
      }catch(error:any){setStatus('error',String(error?.message||error))}
      render();return;
    }
    if(name==='export'){exportSummary();return}
    if(name==='clear'){domain.select(null);state.menu=null;setStatus('accent',String(t.stCleared));render()}
  };

  /* ---------------------------------------------------------------- shared region projection */

  const renderBottomDeepContext=(projection:any,validation:any,preflight:any,t:Record<string,string>,locale:LabLocale)=>{
    const tasks=projection.tasks||[],edges=projection.edges||projection.dependencies||[],errors=validation?.errors||[];
    const preflightState=readyForRun(preflight)?String(t.ready):preflight?.status==='BLOCKED'?String(t.blocked):String(t.unknown);
    return `<section class="m0-bottom-projection" data-w03-bottom-deep="labs" aria-label="${esc(String(t.bottomTitle))}">
      <dl class="m0-semantic-list">
        <div><dt>${esc(String(t.revision))}</dt><dd><bdi dir="ltr">${esc(projection.identity?.revision||'—')}</bdi></dd></div>
        <div><dt>${esc(String(t.lifecycle))}</dt><dd><bdi dir="ltr">${esc(projection.lifecycle||'DRAFT')}</bdi></dd></div>
        <div><dt>${esc(String(t.taskGraph))}</dt><dd>${esc(countText(tasks.length,'tasks',locale))} · ${esc(countText(edges.length,'edges',locale))}</dd></div>
        <div><dt>${esc(String(t.validationResult))}</dt><dd>${errors.length?`${esc(String(errors.length))} ${esc(String(t.failed))}`:esc(String(t.passed))}</dd></div>
        <div><dt>${esc(String(t.preflightResult))}</dt><dd>${esc(preflightState)}</dd></div>
        <div><dt>${esc(String(t.boundEnvironment))}</dt><dd><bdi dir="ltr">${esc(currentExecutionContext().classification)}</bdi></dd></div>
      </dl>
    </section>`;
  };

  /** This surface owns its command registrations, so their toolbar labels follow the language too. */
  const localizeCommands=(t:Record<string,string>,locale:LabLocale,ws:any)=>{
    if(commandLocale===locale)return;
    commandLocale=locale;
    const labels:Record<string,string>={
      'labs.author':String(t.cmdAuthor),'labs.revise':String(t.cmdRevise),
      'labs.validateDefinition':String(t.validate),'labs.preflight':String(t.cmdPreflight),'labs.handoff':String(t.cmdHandoff),
      'labs.publish':String(t.publish)
    };
    try{
      const write=(map:any)=>{if(!map||typeof map.get!=='function')return;for(const [id,label] of Object.entries(labels)){const c=map.get(id);if(c&&c.owner===domain.owner&&typeof label==='string')c.label=label}};
      write((bus as any)?.commands);
      write(ws?.commands?.commands);
      ws?.refreshToolbar?.();
    }catch(error){if(typeof console!=='undefined')console.warn('lab command labels',error)}
  };

  /** Shared code can re-reveal generic donor panes after a region call; suppress them for labs only.
   *  `[hidden]` is not enough — some donor hosts force their own `display`, which leaves a dead
   *  strip of foreign chrome above the context region. Inline `display:none!important` is applied
   *  to this surface's pane siblings only; no shared file is modified. */
  const suppressPaneSiblings=()=>{
    document.querySelectorAll<HTMLElement>('#leftPane .pbody > :not(#domainLeftRegion),#rightPane .pbody > :not(#domainContext)').forEach(node=>{
      if(node.hidden&&node.getAttribute('aria-hidden')==='true'&&getComputedStyle(node).display==='none')return;
      node.hidden=true;node.inert=true;node.setAttribute('aria-hidden','true');
      (node as HTMLElement).style.setProperty('display','none','important');
      (node as HTMLElement).dataset.donorSemantic='suppressed';
    });
    const donor=document.querySelector<HTMLElement>('#editorDocument');
    if(donor&&!donor.hidden){donor.hidden=true;donor.setAttribute('aria-hidden','true');(donor as HTMLElement).dataset.donorSemantic='suppressed'}
  };

  const projectionOf=()=>domain.graphProjection();
  const validationOf=()=>domain.validate();
  const preflightOf=()=>{try{return domain.preflight(currentExecutionContext())}catch{return null}};

  const structureViewport=createCollectionViewportPlan();
  const renderRegions=()=>{
    const ws=foundation()?.workspace;
    if(!ws)return;
    const locale=activeLocale(),t=pickText(locale) as Record<string,string>;
    const projection=projectionOf(),selection=domain.selectionContext(),validation=validationOf(),preflight=preflightOf();
    const status=host?.querySelector('.w03l-status');
    if(status){const current=projectedStatus(projection,validation,preflight,t);status.setAttribute('data-tone',current.tone);status.textContent=current.text;}
    try{
      structureViewport.reset();ws.region('LEFT',{html:renderStructure({t,locale,projection,facet:state.facet,renderRows:structureViewport.rows,
        selectedId:selection?.id&&selection?.kind!=='lab'?String(selection.id):null,
        selectedKind:String(selection?.kind||''),validation}),label:String(t.structure)});
      ws.region('RIGHT',{html:renderContext({t,locale,projection,facet:state.facet,selection,validation,preflight,toolNames}),
        label:String(t.context)});
      projectSpatialTypedInspector(document.querySelector<HTMLElement>('#domainContext'),foundation());
      ws.region('BOTTOM',{html:renderBottomDeepContext(projection,validation,preflight,t,locale),
        label:String(t.bottomTitle),summary:String(t.bottomSummary)});
      /* Ownership is stamped on the region HOSTS, so the observer can tell "already mine"
         from "shared code re-rendered the pane" without ever re-entering a render loop. */
      structureViewport.mount(document.querySelector<HTMLElement>('#domainLeftRegion'),{scrollRoot:document.querySelector<HTMLElement>('.w03l-struct'),rowHeight:40*(Number(foundation()?.preferences.values().scale)||1),onRender:()=>bindPaneControls(locale)});
      document.querySelector('#domainLeftRegion')?.setAttribute('data-lab-region-owner','W03-LABS');
      document.querySelector('#domainContext')?.setAttribute('data-lab-region-owner','W03-LABS');
    }catch(error){if(typeof console!=='undefined')console.warn('lab region projection',error)}
    suppressPaneSiblings();
    localizeCommands(t,locale,ws);
  };

  let asserting=false;
  const assertRegions=()=>{
    if(asserting)return;
    const left=document.querySelector('#domainLeftRegion'),right=document.querySelector('#domainContext');
    if(left?.getAttribute('data-lab-region-owner')==='W03-LABS'&&right?.getAttribute('data-lab-region-owner')==='W03-LABS')return;
    asserting=true;
    try{renderRegions()}finally{asserting=false}
  };

  const observePanes=()=>{
    if(paneObserver||typeof MutationObserver==='undefined')return;
    paneObserver=new MutationObserver(()=>assertRegions());
    ['#leftPane .pbody','#rightPane .pbody'].forEach(sel=>{
      const pbody=document.querySelector(sel);if(!pbody)return;
      paneObserver?.observe(pbody,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','aria-hidden','inert']});
    });
  };

  /* ---------------------------------------------------------------- center render */

  const graphModel=(tasks:any[],edges:any[])=>{
    const nodes=tasks.map((task:any,index:number)=>{
      const pt=layoutOf(String(task.id),index);
      return {
        id:String(task.id),label:String(task.title||task.id),
        /* completion is carried by the tag row instead of the status chip: a 200px Labs card has
           room for two chips (kind + completion) and the chip column would sit mid-card. */
        status:'',
        subtitle:String(task.description||task.expectedSignal||''),
        iconKey:task.iconKey,deviceType:task.deviceType,idChip:String(task.id),
        kind:String(task.nodeType||'task'),type:String(task.presentationState?.displayType||task.nodeType||'task'),
        tags:[String(task.nodeType||'task'),String(task.completion||'Required')],
        x:pt[0],y:pt[1]
      };
    });
    const relations=edges.map((edge:any)=>{
      const kindLabel=edgeKind(String(edge.type||'depends'));
      const type=kindLabel==='linear'?String(pickText(activeLocale()).linear)
        :kindLabel==='conditional'?String(pickText(activeLocale()).conditional)
        :String(pickText(activeLocale()).optional);
      /* `type` carries the LOCALIZED label (visible relation label + accessible name). The shared
         relation classifier resolves its stroke class from English tokens only, so an Arabic
         label fell through to `related` and painted every edge dashed/blue in RTL while EN drew
         linear edges solid — i.e. the stroke depended on the active language. The shared
         presentation honours an explicit `styleClass` first, so the class is stated here and
         stays direction-independent. Display stays local; no shared file is edited. */
      const styleClass=kindLabel==='linear'?'canonical':'related';
      return {id:`edge:${edge.id}`,source:String(edge.from),target:String(edge.to),type,direction:'directed',kind:'representation',styleClass};
    });
    return {nodes:applySpatialPlacement(nodes,domain.spatialPresentation?.[domain.definition.id]),relations};
  };

  /**
   * Post-render correction pass, run through the shared SpatialView `change` hook (called at the
   * end of every shared render, so it survives pan/zoom/select/keyboard).
   *
   * Two reference-fidelity corrections the shared presentation cannot express itself:
   *  1. relation endpoints are authored at the node *centre* (`x+half`), so arrowheads and line
   *     ends were painted underneath the opaque card. They are re-seated onto the card border,
   *     which is where the reference puts them.
   *  2. SVG `<text>` does not wrap, so long authored titles/descriptions must be ellipsised to the
   *     card's inner width instead of spilling over the neighbour. The full string stays on the
   *     node's accessible name, the structure pane and the context pane.
   */
  const paintGraph=(instance:SpatialView|null)=>{
    const svg=instance?.svg;if(!svg)return;
    const model=(instance as any)?.model;
    const zoom=Number(model?.camera?.zoom)||1;
    const surface=svg.querySelector('.node-surface') as SVGRectElement|null;
    let halfW=100,halfH=38;
    if(surface){const r=surface.getBoundingClientRect();if(r.width>0&&r.height>0){halfW=r.width/zoom/2;halfH=r.height/zoom/2}}
    const nodes=new Map<string,any>((model?.nodes||[]).map((n:any)=>[String(n.id),n]));
    const edges=(model?.edges||[]) as any[];
    svg.querySelectorAll('[data-edge]').forEach(group=>{
      const edge=edges.find(e=>String(e.id)===group.getAttribute('data-edge'));
      const s=edge?nodes.get(String(edge.source)):null,t=edge?nodes.get(String(edge.target)):null;
      const line=group.querySelector('line.relation-line') as SVGLineElement|null;
      if(!s||!t||!line)return;
      const ax=s.x+halfW,ay=s.y+halfH,bx=t.x+halfW,by=t.y+halfH,dx=bx-ax,dy=by-ay;
      if(!Number.isFinite(dx)||!Number.isFinite(dy)||(!dx&&!dy))return;
      const k=Math.min(Math.abs(dx)>0.01?halfW/Math.abs(dx):Infinity,Math.abs(dy)>0.01?halfH/Math.abs(dy):Infinity,0.49);
      line.setAttribute('x1',String(ax+dx*k));line.setAttribute('y1',String(ay+dy*k));
      line.setAttribute('x2',String(bx-dx*k));line.setAttribute('y2',String(by-dy*k));
    });
    const NS='http://www.w3.org/2000/svg';
    /* 2px tolerance: sub-pixel glyph advance must not trigger a wrap. */
    const available=Math.max(48,2*halfW-31-6)+2;
    const widthOf=(el:SVGTextElement,s:string)=>{el.textContent=s;return el.getComputedTextLength()};
    const fits=(el:SVGTextElement,s:string)=>widthOf(el,s)<=available;
    /** Longest word-aligned prefix that fits; hard-cuts only when a single word cannot fit. */
    const clipToWidth=(el:SVGTextElement,text:string)=>{
      const words=text.trim().split(/\s+/);
      let line='';
      for(const w of words){
        const trial=line?`${line} ${w}`:w;
        if(fits(el,trial)){line=trial;continue}
        if(line)break;
        let single='';
        for(const ch of w){if(widthOf(el,`${single}${ch}…`)<=available)single+=ch;else break}
        return single||w.slice(0,1);
      }
      return line||text.slice(0,1);
    };
    /** Split into at most two lines, preferring the split that leaves both lines balanced. */
    const wrapToTwo=(el:SVGTextElement,text:string):string[]=>{
      const full=text.trim();
      if(fits(el,full))return [full];
      const words=full.split(/\s+/);
      for(let i=words.length-1;i>=1;i--){
        const first=words.slice(0,i).join(' '),rest=words.slice(i).join(' ');
        if(fits(el,first)&&fits(el,rest))return [first,rest];
      }
      const first=clipToWidth(el,full);
      const rest=full.slice(first.length).trim();
      if(!rest)return [first];
      return [first,fits(el,rest)?rest:`${clipToWidth(el,rest)}…`];
    };
    const putLines=(el:SVGTextElement,lines:string[],ySingle:number,yFirst:number,ySecond:number)=>{
      if(lines.length<2){el.textContent=lines[0];el.setAttribute('y',String(ySingle));return}
      el.textContent='';
      for(let i=0;i<lines.length;i++){
        const ts=document.createElementNS(NS,'tspan');
        ts.setAttribute('x','31');ts.setAttribute('y',String(i===0?yFirst:ySecond));
        ts.textContent=lines[i];el.appendChild(ts);
      }
    };
    svg.querySelectorAll<SVGTextElement>('.node-title,.node-secondary-line').forEach(el=>{
      if(el.closest('[data-node-presentation="glyph-first"]'))return;
      const full=el.getAttribute('data-full')??String(el.textContent||'');
      if(!el.hasAttribute('data-full'))el.setAttribute('data-full',full);
      const lines=wrapToTwo(el,full);
      if(el.classList.contains('node-title'))putLines(el,lines,38,30,42);
      else putLines(el,lines,58,58,69);
    });
    const readable=(id:string)=>{
      const n=nodes.get(id);if(!n)return id;
      const tags=(n.tags||[]).filter(Boolean).join(' · ');
      return `${n.label||id}${n.subtitle?` — ${n.subtitle}`:''}${tags?` [${tags}]`:''}`;
    };
    svg.querySelectorAll<SVGGElement>('[data-node]').forEach(g=>{
      const id=g.getAttribute('data-node')||'';
      g.setAttribute('aria-label',readable(id));
      if(!g.querySelector(':scope > title')){
        const tip=document.createElementNS('http://www.w3.org/2000/svg','title');
        tip.textContent=String(nodes.get(id)?.label||id);
        g.insertBefore(tip,g.firstChild);
      }
    });
  };

  /**
   * The shared `fit()` bounds a node at the shared default 132×62 card size with 30px padding.
   * Labs cards are bigger, so a shared fit would clip the last card against the canvas edge.
   * This is the same camera maths with the Labs card box read back from the rendered card.
   */
  const fitToBox=(instance:SpatialView|null)=>{
    const svg=instance?.svg;if(!svg)return;
    const model=(instance as any)?.model,nodes=model?.nodes||[];
    if(!nodes.length)return;
    const w=svg.clientWidth||svg.getBoundingClientRect().width;
    const h=svg.clientHeight||svg.getBoundingClientRect().height;
    if(!w||!h)return;
    const zoom0=Number(model.camera?.zoom)||1;
    const surface=svg.querySelector('.node-surface') as SVGRectElement|null;
    let cw=156,ch=104;
    if(surface){const r=surface.getBoundingClientRect();if(r.width>0&&r.height>0){cw=r.width/zoom0;ch=r.height/zoom0}}
    const xs=nodes.map((n:any)=>Number(n.x)),ys=nodes.map((n:any)=>Number(n.y));
    const minX=Math.min(...xs),minY=Math.min(...ys),maxX=Math.max(...xs)+cw,maxY=Math.max(...ys)+ch;
    const bw=maxX-minX,bh=maxY-minY,pad=18;
    if(![bw,bh].every(v=>Number.isFinite(v)&&v>0))return;
    const z=Math.max(0.15,Math.min(2,Math.min((w-2*pad)/bw,(h-2*pad)/bh)));
    // The overview is illegible on narrow canvases. Preserve the full-graph fit at
    // desktop sizes, but open a readable selected/first node with native SpatialView
    // pan/zoom and accessible navigator remaining available on a narrow viewport.
    const isNarrow=z<0.88;
    const selected=isNarrow?domain.selectionContext():null;
    const target=isNarrow?(nodes.find((n:any)=>String(n.id)===String(selected?.id))||nodes[0]):null;
    const cameraZoom=isNarrow?Math.max(0.88,z):z;
    model.camera=target?{x:w/2-(Number(target.x)+cw/2)*cameraZoom,y:h/2-(Number(target.y)+ch/2)*cameraZoom,zoom:cameraZoom}
      :{x:(w-bw*z)/2-minX*z,y:(h-bh*z)/2-minY*z,zoom:z};
    instance?.render();
  };

  const render=()=>{
    const priorSelection=view&&selectionScope===domain.definition.id?view.selectionReceipt('lab-presentation-remount'):null;selectionScope=domain.definition.id;
    view?.dispose();view=null;
    const active=document.activeElement as Element|null;
    if(active&&active!==document.body&&active.closest('#m0StructuredSpatial,#domainLeftRegion,#domainContext'))lastFocus=focusKey(active);
    const locale=activeLocale(),t=pickText(locale) as Record<string,string>;
    const projection=projectionOf(),tasks=projection.tasks||[],edges=projection.edges||[];
    const selection=domain.selectionContext(),validation=validationOf(),preflight=preflightOf();
    const published=projection.lifecycle==='PUBLISHED';
    const errors=validation?.errors||[];
    const branches=edges.filter((e:any)=>['optional','conditional','branch'].includes(e.type));

    const handoffA=availability('labs.handoff'),publishA=availability('labs.publish'),preflightA=availability('labs.validateDefinition');
    const palette=[['select','select',t.select,true],['addTask','plus',t.addTask,false],['connect','connect',t.connect,true],['addBranch','branch',t.addBranch,true]] as const;
    const paletteHtml=palette.map(([id,glyph,label,toggle])=>
      `<button type="button" class="w03l-btn" data-tool="${id}"${toggle?` aria-pressed="${id==='select'?state.tool==='select':id==='connect'?(state.tool==='connect'&&!state.branchArmed):state.branchArmed}"`:''}>${icon(glyph)}<span>${esc(String(label))}</span></button>`).join('');

    const lifecycle=[['validate','shieldCheck',t.validate,preflightA],['publish','publish',t.publish,publishA],['prepare','run',t.prepare,handoffA]] as const;
    const lifecycleHtml=lifecycle.map(([id,glyph,label,a])=>
      `<button type="button" class="w03l-btn" data-action="${id}" data-primary="${id==='prepare'}" ${a.enabled?'':'disabled'} title="${esc(a.reason||'')}">${icon(glyph)}<span>${esc(String(label))}</span></button>`).join('');

    const {tone:statusTone,text:statusText}=projectedStatus(projection,validation,preflight,t);

    /* Geometry is owned by the local flex/grid chain. Do not inject viewport-derived fixed
       heights: the task graph grows through min-height:0 + 1fr instead. */
    host!.style.minHeight='';
    host!.innerHTML=`<div class="w03l" data-w03-surface="labs" aria-label="${esc(t.boardAria)}">
      <div class="w03l-actions" role="toolbar" aria-label="${esc(t.boardAria)}">
        <div class="w03l-group">${paletteHtml}</div>
        <span class="w03l-sep" aria-hidden="true"></span>
        <div class="w03l-group w03l-group-end">
          ${lifecycleHtml}
          <div class="w03l-menuwrap">
            <button type="button" class="w03l-btn" data-menu="more" aria-haspopup="true" aria-expanded="${state.menu==='more'}" aria-label="${esc(t.more)}" title="${esc(t.more)}">${icon('more')}</button>
            <div class="w03l-menu" data-menu-panel="more" role="menu" ${state.menu==='more'?'':'hidden'}>
              <button type="button" role="menuitem" data-action="revise">${icon('save')}${esc(t.newRevision)}</button>
              <button type="button" role="menuitem" data-action="export">${icon('publish')}${esc(t.exportSummary)}</button>
              <button type="button" role="menuitem" data-action="clear">${icon('close')}${esc(t.clearSelection)}</button>
            </div>
          </div>
        </div>
      </div>
      <article class="w03l-board">
        <div class="w03l-canvas" data-lab-graph aria-label="${esc(t.graphAria)}"></div>
        <footer class="w03l-foot">
          <div class="w03l-legend" role="list">
            <span class="w03l-legend-title">${esc(t.legend)}</span>
            <span class="w03l-key" role="listitem"><i aria-hidden="true"></i>${esc(t.linear)}</span>
            <span class="w03l-key" role="listitem"><i class="dash" aria-hidden="true"></i>${esc(t.conditional)}</span>
            <span class="w03l-key" role="listitem"><i class="dash dot" aria-hidden="true"></i>${esc(t.optional)}</span>
          </div>
          <span class="w03l-status" data-tone="${statusTone}" role="status">${esc(statusText)}</span>
        </footer>
      </article>
    </div>`;
    ensureLabStyle(host!);mountSpatialPlacementHistory(host!.querySelector('.w03l-actions'),domain,domain.definition.id,render,()=>{domain.setSpatialPlacement(domain.definition.id,{positions:Object.fromEntries(tasks.map((task,index)=>{const [x,y]=layoutOf(String(task.id),index);return [task.id,{x,y}];}))});});
    /* Regions first, then bind: renderRegions() replaces the pane subtrees, so binding before it
       would attach handlers to nodes that are immediately discarded (dead pane clicks). */
    renderRegions();
    bind(host!,locale);
    const sharedWorkspace=(window as any).CEPFoundation?.workspace;
    sharedWorkspace?.migrateWorkbenchControls('LabsWorkbenchCommands',host!.querySelector('.w03l-actions'));
    if(sharedWorkspace)host!.querySelector<HTMLElement>('.w03l').style.gridTemplateRows='minmax(0,1fr)';
    sharedWorkspace?.workbenchAids(host!,'.w03l-foot');

    const graphHost=host!.querySelector('[data-lab-graph]') as HTMLElement|null;
    if(graphHost){
      const {nodes,relations}=graphModel(tasks,edges);
      if(!nodes.length){
        graphHost.innerHTML=`<p class="w03l-hint" style="margin:24px">${esc(t.emptyGraph)} — ${esc(t.emptyGraphHint)}</p>`;
      }else{
        const holder:{current:SpatialView|null}={current:null};let placementReady=false;const savedPlacement=domain.spatialPresentation?.[domain.definition.id];
        view=new SpatialView(graphHost,nodes,relations,{
          afterRender:()=>paintGraph(holder.current),
          change:()=>{if(placementReady&&holder.current&&!holder.current.gesture)domain.setSpatialPlacement(domain.definition.id,captureSpatialPlacement(holder.current));},
          select:(ids:string[])=>{if(holder.current?.selectedEdge)return;const id=ids.at(-1);if(!id){domain.select(null);renderRegions();bindPaneControls(activeLocale());return;}if(state.tool==='connect'){onNodeClick(String(id));return;}domain.select({kind:'task',id:String(id)});state.facet='taskGraph';renderRegions();bindPaneControls(activeLocale());},
          edgeSelect:(id:any)=>{if(!id)return;selectBranch(String(id).replace(/^edge:/,''))},
          relation:(id:string)=>{selectBranch(String(id).replace(/^edge:/,''));(window as any).CEPFoundation?.registry.execute('labs.edgeLabel',{route:'edge-label-doubleclick'});},
          open:(id:any,context={})=>{if(!id)return;domain.select({kind:'task',id:String(id)});renderRegions();bindPaneControls(activeLocale());openAuthoredSpatialNode('labs',domain,String(id),context);},
          context:(x:number,y:number,target)=>{const ws=(window as any).CEPFoundation?.workspace;ws?.menu(target?.kind==='workspace'?['labs.tool.addTask','labs.tool.connect','labs.legend']:target?.kind==='edge'?['labs.edgeLabel','labs.undoEdgeLabel','labs.redoEdgeLabel','labs.preflight','labs.save']:['labs.openTerminal','labs.prepareNodeRun','labs.renameNode','labs.position','labs.undoLabel','labs.redoLabel','labs.preflight','labs.revise','labs.save','foundation.note'],x,y,{contextProvider:()=>({selection:domain.selectionContext(),route:'lab-node-context'})});}
        });
        holder.current=view;restoreSpatialCollections(view,savedPlacement);
        view.setActiveMode(published?'review':'author');
        const focusId=selection?.kind==='task'?String(selection.id):null;
        if(priorSelection)view.restoreTransientSelection(priorSelection);else if(focusId&&nodes.some((n:any)=>n.id===focusId)){try{view.model.select?.(focusId);view.render?.()}catch{}}
        requestAnimationFrame(()=>{if(savedPlacement?.camera)view.model.camera=structuredClone(savedPlacement.camera);else fitToBox(view);placementReady=true;view.render();paintGraph(view);});

      }
    }
    (globalThis.CEPFoundation)?.spatialTools?.refreshNavigation?.();
    if(lastFocus){
      const target=document.querySelector(lastFocus) as HTMLElement|null;
      if(target&&target!==document.activeElement&&typeof target.focus==='function')target.focus({preventScroll:true});
      lastFocus=null;
    }
  };

  /* ---------------------------------------------------------------- binding */

  const closeMenus=(root:ParentNode)=>{
    root.querySelectorAll('.w03l-menu[data-menu-panel]').forEach(p=>p.setAttribute('hidden',''));
    root.querySelectorAll('[data-menu]').forEach(b=>b.setAttribute('aria-expanded','false'));
  };

  const bind=(root:HTMLElement,locale:LabLocale)=>{
    const t=pickText(locale) as Record<string,string>;
    root.querySelectorAll<HTMLElement>('[data-tool]').forEach(node=>node.onclick=()=>{
      const tool=node.dataset.tool;
      if(tool==='select'){state.tool='select';state.branchArmed=false;state.endpoints=[];setStatus('accent',String(t.toolActive).replace('{tool}',String(t.select)));render();return}
      if(tool==='connect'){state.tool='connect';state.branchArmed=false;state.endpoints=[];setStatus('accent',String(t.connectArmed));render();return}
      if(tool==='addBranch'){armConnect(true);return}
      if(tool==='addTask'){state.tool='select';addTask()}
    });
    root.querySelectorAll<HTMLElement>('[data-action]').forEach(node=>node.onclick=()=>{state.menu=null;action(String(node.dataset.action))});
    root.querySelectorAll<HTMLElement>('[data-menu]').forEach(node=>node.onclick=event=>{
      event.stopPropagation();
      const menuRoot=node.closest<HTMLElement>('.w03l-actions')||root;
      const panel=menuRoot.querySelector(`[data-menu-panel="${node.dataset.menu}"]`) as HTMLElement|null;
      const open=panel?.hasAttribute('hidden')!==false;
      closeMenus(menuRoot);
      if(panel&&open){panel.removeAttribute('hidden');node.setAttribute('aria-expanded','true');state.menu=String(node.dataset.menu)}
      else state.menu=null;
    });
    const menuRoot=root.querySelector<HTMLElement>('.w03l-actions')||root;
    bindTransientMenuLifecycle(menuRoot,{wrapper:'.w03l-menuwrap',trigger:'[data-menu]',panel:'[data-menu-panel]',close:()=>{state.menu=null;closeMenus(menuRoot);}});
    bindPaneControls(locale);
  };
  const bindPaneControls=(locale:LabLocale)=>{
    const t=pickText(locale) as Record<string,string>;
    const struct=document.querySelector('#domainLeftRegion');
    struct?.querySelectorAll<HTMLElement>('[data-lab-create]').forEach(node=>node.onclick=()=>{
      let n=1;while(domain.catalogProjection().some((x:any)=>x.id===`LAB-NEW-${n}`))n++;
      try{domain.createDefinition({id:`LAB-NEW-${n}`,title:activeLocale()==='ar'?`مختبر ${n}`:`New Lab ${n}`});domain.workingPersistenceBinding?.changed?.();setStatus('accent',String(t.newLab))}catch(error:any){setStatus('error',String(error.message||error))}render();
    });
    struct?.querySelectorAll<HTMLElement>('[data-lab-open]').forEach(node=>node.onclick=async()=>{
      try{const result=await domain.openDefinition({id:String(node.dataset.labOpen)});if(result?.ok===false)setStatus('error',result.code);else{domain.workingPersistenceBinding?.changed?.();setStatus('accent',String(t.labCatalog))}}catch(error:any){setStatus('error',String(error.message||error))}render();
    });
    struct?.querySelectorAll<HTMLElement>('[data-session-create]').forEach(node=>node.onclick=async()=>{
      if(node.dataset.pending==='true')return;node.dataset.pending='true';node.setAttribute('aria-busy','true');
      const input:any={id:'LAB-SESSION-'+crypto.randomUUID(),requestId:crypto.randomUUID(),labRef:{id:domain.definition.id,revision:domain.definition.revision}};
      for(const kind of ['scenario','enterprise']){const id=(struct.querySelector(`[data-session-ref="${kind}-id"]`) as HTMLInputElement|null)?.value.trim(),revision=(struct.querySelector(`[data-session-ref="${kind}-revision"]`) as HTMLInputElement|null)?.value.trim();if(id||revision)input[kind+'Ref']={id,revision};}
      try{await domain.createSessionFromOwners(input);domain.workingPersistenceBinding?.changed?.();setStatus('accent',String(t.newSession));render();}catch(error:any){setStatus('error',String(error.message||error));}finally{delete node.dataset.pending;node.removeAttribute('aria-busy');}
    });
    struct?.querySelectorAll<HTMLElement>('[data-session-select]').forEach(node=>node.onclick=()=>{
      try{domain.selectSession({id:String(node.dataset.sessionSelect)});domain.workingPersistenceBinding?.changed?.();setStatus('accent',String(t.labSessions))}catch(error:any){setStatus('error',String(error.message||error))}render();
    });
    struct?.querySelectorAll<HTMLElement>('[data-facet]').forEach(node=>node.onclick=()=>{
      state.facet=node.dataset.facet||'taskGraph';render();
    });
    struct?.querySelectorAll<HTMLElement>('[data-step]').forEach(node=>node.onclick=event=>selectTask(String(node.dataset.step),event));
    struct?.querySelectorAll<HTMLElement>('[data-branch]').forEach(node=>node.onclick=()=>selectBranch(String(node.dataset.branch)));
    const ctx=document.querySelector('#domainContext');
    ctx?.querySelectorAll<HTMLElement>('[data-lab-finding-task]').forEach(node=>node.onclick=()=>selectTask(String(node.dataset.labFindingTask)));
    ctx?.querySelectorAll<HTMLElement>('[data-lab-finding-edge]').forEach(node=>node.onclick=()=>selectBranch(String(node.dataset.labFindingEdge)));
    ctx?.querySelectorAll<HTMLElement>('[data-lab-finding-facet]').forEach(node=>node.onclick=()=>{state.facet=String(node.dataset.labFindingFacet);render()});
    ctx?.querySelectorAll<HTMLButtonElement>('[data-lab-relationship-actions]').forEach(button=>button.onclick=()=>{
      const active=domain.selectionContext(),f=foundation();
      if(active.kind!=='branch'||active.id!==button.dataset.labRelationshipActions||!f?.spatialTools)return;
      const rect=button.getBoundingClientRect();
      f.workspace.menu(f.spatialTools.actions(),rect.left,rect.bottom,{invoker:button,contextProvider:()=>({route:'lab-context-inspector'})});
    });
    ctx?.querySelectorAll<HTMLElement>('[data-lab-edit-task]').forEach(node=>node.onclick=()=>{
      const taskId=String(node.dataset.labEditTask),patch:any={};
      ctx.querySelectorAll<HTMLInputElement>('[data-lab-edit-field]').forEach(input=>{patch[String(input.dataset.labEditField)]=input.value});
      try{bus.execute('labs.author',{op:'updateTask',taskId,patch});setStatus('accent',String(t.applyChanges))}catch(error:any){setStatus('error',String(error.message||error))}render();
    });
    ctx?.querySelectorAll<HTMLElement>('[data-lab-edit-definition]').forEach(node=>node.onclick=()=>{
      const title=(ctx.querySelector('[data-lab-edit-title]') as HTMLInputElement|null)?.value||'';
      try{if(!title.trim())throw Error('LAB_TITLE_REQUIRED');bus.execute('labs.author',{title});setStatus('accent',String(t.applyChanges))}catch(error:any){setStatus('error',String(error.message||error))}render();
    });
    ctx?.querySelectorAll<HTMLElement>('[data-session-record]').forEach(node=>node.onclick=()=>{
      const sessionId=domain.activeSessionId,taskId=String(node.dataset.sessionTask),status=String(node.dataset.sessionRecord);
      const evidence=(ctx.querySelector('[data-session-evidence]') as HTMLTextAreaElement|null)?.value||'';
      try{domain.recordTask({sessionId,taskId,status,evidence});domain.workingPersistenceBinding?.changed?.();setStatus('accent',`${status} · ${t.sessionTruth}`)}catch(error:any){setStatus('error',String(error.message||error))}render();
    });
    ctx?.querySelectorAll<HTMLElement>('[data-session-transition]').forEach(node=>node.onclick=()=>{
      const evidence=(ctx.querySelector('[data-session-outcome-note]') as HTMLTextAreaElement|null)?.value||'';
      try{domain.transitionSession({id:domain.activeSessionId,status:node.dataset.sessionTransition,evidence});domain.workingPersistenceBinding?.changed?.();setStatus('accent',String(t.sessionTruth));}catch(error:any){setStatus('error',String(error.message||error));}render();
    });
    ctx?.querySelectorAll<HTMLElement>('[data-session-artifact-add]').forEach(node=>node.onclick=()=>{
      const content=(ctx.querySelector('[data-session-artifact-content]') as HTMLTextAreaElement|null)?.value||'',kind=(ctx.querySelector('[data-session-artifact-kind]') as HTMLSelectElement|null)?.value;
      try{if(!content.trim())throw Error('LAB_SESSION_ARTIFACT_CONTENT_REQUIRED');domain.appendArtifact({sessionId:domain.activeSessionId,artifact:{id:'ARTIFACT-'+crypto.randomUUID(),kind,content}});domain.workingPersistenceBinding?.changed?.();setStatus('accent',String(t.sessionTruth));}catch(error:any){setStatus('error',String(error.message||error));}render();
    });
    ctx?.querySelectorAll<HTMLElement>('[data-session-close]').forEach(node=>node.onclick=()=>{
      try{domain.transitionSession({id:String(node.dataset.sessionClose),status:'CLOSED'});domain.workingPersistenceBinding?.changed?.();setStatus('accent',String(t.closeSession))}catch(error:any){setStatus('error',String(error.message||error))}render();
    });
    ctx?.querySelectorAll<HTMLElement>('[data-lab-close]').forEach(node=>node.onclick=()=>{
      const toggle=document.querySelector('#rightPane .phead [data-pane-toggle-label]')?.closest('button')
        ||document.querySelector('#rightLocalReveal');
      (toggle as HTMLElement|null)?.click?.();
    });
  };

  /* ---------------------------------------------------------------- boot */

  const installChrome=()=>{
    const ws=foundation()?.workspace;
    if(!ws)return false;
    if(!chromeInstalled){
      try{
        ws.toolbar(['working.recovery','labs.addAppliance','labs.author','labs.save','labs.revise','labs.preflight','labs.publish','labs.handoff']);
        ws.bindToolbarContext?.({contextProvider:()=>({route:'labs-workbench'})});
      }catch(error){if(typeof console!=='undefined')console.warn('lab toolbar binding',error)}
      chromeInstalled=true;
      try{
        const inspector=foundation()?.wave3Assembly?.contextInspector;
        if(inspector?.snapshot?.().open)inspector.close('labs-local-inspector',{restore:false});
      }catch{}
      observePanes();
    }
    const original=ws.onPreferences;
    ws.onPreferences=(preferences:any)=>{try{original?.(preferences)}catch{};commandLocale=null;render()};
    return true;
  };

  let retries=0;
  const boot=()=>{
    if(!foundation()?.workspace){if(++retries<60){setTimeout(boot,40)}else{render()}return}
    if(installChrome())render();else if(++retries<60)setTimeout(boot,40);
  };

  document.addEventListener('pointerdown',event=>{
    // SpatialView consumes its own pointer events. Dismiss in capture phase
    // without re-rendering the clicked target out from under its own handler.
    if(state.menu&&!(event.target as Element)?.closest?.('.w03l-menuwrap')){
      state.menu=null;if(host)closeMenus(host);
    }
  },true);

  render();
  setTimeout(boot,0);
  return {host,refresh:render,spatial:()=>view,owner:'LabTaskGraphIdentity'};
}
