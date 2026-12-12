import {revealViewportTarget,viewportIntentEpoch} from '../../foundation/global/viewport-intent.js';
import {orderedNavigationPort} from '../../foundation/spatial/navigator.js';
import {nativeTextSelectionWithin} from '../../foundation/global/system-clipboard.js';
import {spatialClipboardSession,spatialClipboardIntent,recordSpatialClipboardMutation,settleSpatialTransferPresentation,enqueueSpatialClipboardPaste,writeSpatialClipboardCapture,createSpatialClipboardSave} from '../../foundation/spatial/clipboard-session.js';
import {CollectionMarqueeInteractionBridge} from '../../foundation/collection/collection-marquee-bridge.js';
import {createCollectionViewportPlan} from '../../foundation/collection/viewport-window.js';
import {mountLocalNavigation} from '../../foundation/local-navigation.js';
import {projectSpatialTypedInspector} from '../../adapters/context-spatial.js';
import {restoreSpatialCollections,applySpatialPlacement,captureSpatialPlacement,mountSpatialPlacementHistory} from '../../foundation/spatial/working-presentation.js';
import {mountScenarioCatalog} from './catalog.js';
import {bindTransientMenuLifecycle} from '../../foundation/global/menu-lifecycle.js';
import {SpatialSelectionNavigationKernel,createSpatialProjectionDescriptor} from '../../foundation/spatial/selection-kernel.js';
import {SpatialView} from '../../foundation/spatial.js';
import {SpatialInteractionKernel} from '../../foundation/spatial/interaction-kernel.js';
import {activeLocale,pickText} from './i18n.js';
import type {ScenarioLocale} from './i18n.js';
import {ensureScenarioStyle} from './styles.js';
import {renderStructure} from './structure.js';
import {renderInspector} from './inspector.js';
import {renderBoardBody,topologyGraph,labelOf} from './views.js';
import {countText,esc,icon,kindLabel,nextId,phaseNumber,stateBlock} from './util.js';
import {SCENARIO_AUTHORING_TEMPLATES} from '../../adapters/scenarios/domain.js';
import {authoredNodeTerminalEligible} from '../../adapters/runs/authored-input.js';

/* ------------------------------------------------------------------ truth objects */

/** Unbound state is never substituted with the historical design-fixture capability list. */
export const SCENARIO_ENVIRONMENT_BINDING=Object.freeze({
  provider:'UNBOUND',classification:'PROVIDER_NOT_BOUND',capabilities:Object.freeze([])
});

/** Binding MUST originate from the internal CEP Scenario/Environment/Lab owners. */
export const scenarioValidationContext=(source:any=null)=>{
  const trusted=source?.sourceKind==='CEP_INTERNAL_DOMAIN_PROVIDER'&&source?.current===true;
  const supplied=trusted?source.binding:null;
  const binding=supplied&&Array.isArray(supplied.capabilities)&&typeof source.resolveLab==='function'
    ?{...supplied,capabilities:[...supplied.capabilities]}
    :{...SCENARIO_ENVIRONMENT_BINDING,capabilities:[]};
  const resolveLab=trusted&&typeof source?.resolveLab==='function'&&supplied
    ?(ref:any)=>ref&&String(ref.id||'').trim()&&String(ref.revision||'').trim()?source.resolveLab({id:ref.id,revision:ref.revision}):false
    :(_ref:any)=>false;
  const resolveEnterprise=trusted&&typeof source?.resolveEnterprise==='function'&&supplied
    ?(ref:any)=>ref&&String(ref.id||'').trim()&&String(ref.revision||'').trim()?source.resolveEnterprise({id:ref.id,revision:ref.revision}):false
    :(_ref:any)=>false;
  return {binding,availableCapabilities:[...binding.capabilities],resolveLab,resolveEnterprise};
};


const VIEWS=['timeline','flow','topology','canvas'] as const;
const EXTRA_TOOLS=['task','rule','observability','completion'] as const;

interface MountState{
  view:(typeof VIEWS)[number];
  tool:string;
  facet:string;
  facetItem:string|null;
  collapsed:Set<string>;
  endpoints:string[];
  status:{tone:string;text:string}|null;
  scrollToPhase:string|null;
}

const foundation=()=>(globalThis as any).CEPFoundation||null;

/* ------------------------------------------------------------------ mount */

export function mountScenarioTimelineIdentity(composition:any){
  if(typeof document==='undefined'||!composition?.domain)return null;
  const doc=document.querySelector('#centerPane .docscroll');if(!doc)return null;
  let host=document.querySelector('#m0StructuredSpatial') as HTMLElement|null;
  if(!host){host=document.createElement('section');host.id='m0StructuredSpatial';host.className='m0-structured-spatial';doc.prepend(host)}
  host.dataset.m0StructuredStudio='true';

  const domain=composition.domain,bus=composition.bus;
  const validationContext=()=>scenarioValidationContext(composition?.shared?.scenarioRuntimeBinding?.());
  const state:MountState={view:'timeline',tool:'select',facet:'overview',facetItem:null,
    collapsed:new Set(['injects','decisions','modules','tasks','rules','observability','completion','knowledge','labs']),
    endpoints:[],status:null,scrollToPhase:null};
  let topology:SpatialView|null=null,contextEdge:string|null=null;let semanticPointer:ReturnType<typeof SpatialInteractionKernel.bindSemanticDrop>|null=null;
  let topologyScope:string|null=null;let collectionMarquee:CollectionMarqueeInteractionBridge|null=null;let marqueeReceipt:any=null;
  const selectionKernel=new SpatialSelectionNavigationKernel(createSpatialProjectionDescriptor([],{id:'scenario-mode-selection',owner:'ScenarioTimelineIdentity'}));
  let selectionModeNodes:any[]=[];
  const selectionProjection:any={presentationOnly:true,get navigationScope(){return state.view;},navigationPort:()=>{const scrollRoot=host.querySelector<HTMLElement>('.w03-viewpanel');if(!scrollRoot)return null;const records=()=>selectionModeNodes.map(n=>({id:n.id,label:n.label,kind:n.id.startsWith('phase:')?'phase':'node'}));return orderedNavigationPort({host:selectionProjection.host,scrollRoot,records,selected:()=>records().filter(n=>selectionKernel.selected.has(n.id)),reveal:(row)=>{if(centerWindowByNode.has(row.id))centerViewport.reveal(centerWindowByNode.get(row.id));const id=CSS.escape(row.id.startsWith('phase:')?row.id.slice(6):row.id),target=host.querySelector<HTMLElement>(row.id.startsWith('phase:')?'[data-phase-name="'+id+'"],[data-phase="'+id+'"]':'[data-node="'+id+'"]');if(!target)return false;const a=target.getBoundingClientRect(),b=scrollRoot.getBoundingClientRect(),sx=b.width/(scrollRoot.offsetWidth||b.width||1),sy=b.height/(scrollRoot.offsetHeight||b.height||1);scrollRoot.scrollLeft+=(a.left+a.width/2-b.left-b.width/2)/sx;scrollRoot.scrollTop+=(a.top+a.height/2-b.top-b.height/2)/sy;return true;}});},clearSelection:()=>{selectionKernel.clear({source:'scenario-selection-clear'});contextEdge=null;domain.select(null);state.facet='overview';state.facetItem=null;state.endpoints=[];},get host(){return host.querySelector('.w03-board')},get svg(){return this.host},get selectedEdge(){return contextEdge||null},setSelectedEdge(id){contextEdge=id;if(id){if(selectionKernel.selectedRefs().length!==1||selectionKernel.selectedRefs()[0].id!==id)selectionKernel.projectTyped([{kind:'edge',id}],{source:'scenario-edge-owner'});}else if(selectionKernel.selectedRefs().some(ref=>ref.kind==='edge'))selectionKernel.projectTyped(selectionKernel.selectedRefs().filter(ref=>ref.kind!=='edge'),{source:'scenario-edge-clear'});},get model(){return {get selection(){return selectionKernel.selected},selectionKernel,projectedNodes:()=>selectionModeNodes,nodes:selectionModeNodes,projectedEdges:()=>relations(),get edges(){return relations();},collections:[],history:[],selectionReceipt:action=>selectionKernel.receipt(action),geometryMutationAvailability:()=>({enabled:false,code:'NON_SPATIAL_MODE',reason:'This mode has no free spatial geometry.'})}},callbacks:{select:(ids)=>{const id=ids.at(-1);domain.select(id?(id.startsWith('phase:')?{kind:'phase',id:id.slice(6)}:{kind:'element',id}):null);state.facet=id?'selection':'overview';state.facetItem=null;renderPanesOnly();}},render:()=>renderSelectionOnly(),frame:()=>{}};

  let lastDomainSelectionKey:string|null=null;
  let pendingCreationReveal=null;
  let topologyCameraBasis=null,topologyCameraReady=false;
  const syncSelectionProjection=(projection:any)=>{
    selectionModeNodes=projection.phases.flatMap(phase=>[{id:'phase:'+phase.id,label:phase.name||phase.id,type:'phase'},...phase.elements.map(element=>({...element,label:element.title||element.id}))]);selectionKernel.reconcile(createSpatialProjectionDescriptor(selectionModeNodes,{id:'scenario-mode-selection',owner:'ScenarioTimelineIdentity'}));if(state.view!=='topology'){selectionKernel.setTypedProjection(relations().map(edge=>({kind:'edge',id:edge.id})));const refs=selectionKernel.selectedRefs();contextEdge=refs.length===1&&refs[0].kind==='edge'?refs[0].id:null;}
    const selection=domain.selectionContext(),id=selection?.kind==='phase'?'phase:'+selection.id:selection?.phaseId&&selectionModeNodes.some(node=>node.id===selection.id)?selection.id:null,key=JSON.stringify([domain.definition.id,selection?.kind||null,id||null]);if(key!==lastDomainSelectionKey){lastDomainSelectionKey=key;if(id&&selectionKernel.descriptor.order.includes(id)){if(!selectionKernel.selected.has(id))selectionKernel.replace([id]);}else if(!contextEdge)selectionKernel.replace([]);}
  };
  for(const [id,label,run] of [
    ['scenarios.inspectPhase','Inspect phase / فحص المرحلة',()=>{state.facet='selection';state.facetItem=null;renderPanesOnly();foundation()?.api?.setPaneState?.('right','open');return {ok:true,selection:domain.selectionContext()};}],
    ['scenarios.inspectNode','Inspect node / فحص العنصر',()=>{state.facet='selection';state.facetItem=null;renderPanesOnly();foundation()?.api?.setPaneState?.('right','open');return {ok:true,selection:domain.selectionContext()};}],
    ['scenarios.editNode','Edit node / تحرير العنصر',()=>{state.facet='selection';state.facetItem=null;renderPanesOnly();const field=document.querySelector<HTMLElement>('[data-scenario-edit] input,[data-scenario-edit] textarea,.w03-edit-field input');field?.focus();return {ok:!!field};}]
  ] as const){if(!bus.commands.has(id)){const command=bus.registerCommand(id,domain.owner,label,run);command.available=()=>{const selected=domain.selectionContext(),phase=selected?.kind==='phase';if(!selected?.id||(id==='scenarios.inspectPhase'? !phase:phase))return {enabled:false,reason:'Select an eligible target.'};return id==='scenarios.editNode'?availability('scenarios.author'):true;};}}

  let chromeInstalled=false,relationshipsOpen=false;
  let commandLocale:ScenarioLocale|null=null;
  let documentBound=false;

  const relations=()=>{try{return composition?.shared?.spatialRelation?.project?.()||[]}catch{return []}};
  const availability=(id:string)=>{
    try{
      const value=bus.availability(id,validationContext());
      if(value===true)return {enabled:true,reason:''};
      if(value===false)return {enabled:false,reason:''};
      return {enabled:value?.enabled!==false,reason:String(value?.reason||value?.code||'')};
    }catch{return {enabled:false,reason:''}}
  };
  const setStatus=(tone:string,text:string)=>{state.status={tone,text}};
  const removableSelection=()=>{const refs=selectionKernel.selectedRefs(),ids=refs.filter(ref=>ref.kind==='node').map(ref=>ref.id),known=new Set(domain.definition.phases.flatMap(phase=>['phase:'+phase.id,...phase.elements.map(item=>item.id)]));return refs.length&&ids.length===refs.length&&ids.every(id=>known.has(id))?ids:[];};
  const selectionRemoveAvailability=()=>{const ids=removableSelection();return ids.length&&availability('scenarios.author').enabled?{enabled:true,reason:''}:{enabled:false,reason:'Select editable scenario objects.'};};
  if(!bus.commands.has('scenarios.removeSelection')){const command=bus.registerCommand('scenarios.removeSelection',domain.owner,'Remove selected scenario objects / حذف عناصر السيناريو المحددة',async()=>{const ids=removableSelection(),version=domain.version;if(!ids.length||!selectionRemoveAvailability().enabled)return {ok:false,code:'SCENARIO_SELECTION_REQUIRED'};if(version!==domain.version||JSON.stringify(removableSelection())!==JSON.stringify(ids))return {ok:false,code:'SCENARIO_SELECTION_STALE'};try{const result=bus.execute('scenarios.author',{op:'removeSelection',selectionIds:ids,expectedVersion:version,route:'scenario-selection-remove'});if(result?.ok===false)return result;selectionKernel.clear({source:'scenario-selection-removed'});contextEdge=null;domain.select(null);state.facet='overview';state.facetItem=null;state.endpoints=[];render();const receipt=await domain.saveDraft(domain.workingStateId||'current');return {ok:receipt?.persisted===true,receipt};}catch(error){setStatus('error',String(error.message||error));render();return {ok:false,code:String(error.message||error)};}});command.available=selectionRemoveAvailability;}

  for(const redo of [false,true]){const id='scenarios.'+(redo?'redoRemoval':'undoRemoval');if(!bus.commands.has(id)){const command=bus.registerCommand(id,domain.owner,redo?'Redo object removal / إعادة حذف العناصر':'Undo object removal / تراجع عن حذف العناصر',async()=>{const result=domain.restoreRemoval(redo);if(!result.ok)return result;selectionKernel.clear({source:'scenario-removal-history'});contextEdge=null;state.facet=domain.selectionContext()?.id?'selection':'overview';state.facetItem=null;render();const receipt=await domain.saveDraft(domain.workingStateId||'current');return {ok:receipt?.persisted===true,receipt};});command.available=()=>domain.removalHistoryAvailable(redo)?{enabled:true,reason:''}:{enabled:false,reason:'No current object removal history.'};}}
  const scenarioClipboardMime='application/x-cep-scenario-selection';
  const clipboardSession=spatialClipboardSession(domain,'scenarios');
  const clipboardOwns=event=>{const target=event.target;return !event.defaultPrevented&&state.tool==='select'&&target?.closest?.('.w03-board')&&!target.closest('input,textarea,select,[contenteditable=true],.xterm,[data-input-owner]')&&!nativeTextSelectionWithin(target)&&!!event.clipboardData;};
  const scenarioRefs=()=>{const refs=selectionKernel.selectedRefs();return refs.length?refs:contextEdge?[{kind:'edge',id:contextEdge}]:[];};
  const scenarioCapture=intent=>{
    const refs=scenarioRefs(),ids=refs.filter(ref=>ref.kind==='node').map(ref=>ref.id),edges=refs.filter(ref=>ref.kind==='edge').map(ref=>ref.id);
    if(!refs.length||ids.length+edges.length!==refs.length||intent==='cut'&&!availability('scenarios.author').enabled)throw Error('SCENARIO_SELECTION_REQUIRED');
    const fragment=domain.captureSelectionFragment(ids,edges),token=crypto.randomUUID(),wire=JSON.stringify({version:1,scopeId:domain.definition.id,token,intent});
    const plain=[...fragment.phases.map(phase=>phase.name||phase.id),...fragment.loose.map(row=>row.element.title||row.element.id),...fragment.relations.filter(e=>edges.includes(e.id)).map(e=>e.label||e.id)].join('\n'),html='<span data-cep-scenario-transfer="'+esc(encodeURIComponent(wire))+'">'+esc(plain).replace(/\n/g,'<br>')+'</span>';
    const sourceNodes=topology?.model?.nodes||applySpatialPlacement(topologyGraph({phases:domain.definition.phases},[]).nodes,domain.spatialPresentation?.[domain.definition.id]);
    const spatialPositions=Object.fromEntries(sourceNodes.map(n=>[n.id,{x:n.x,y:n.y}]));
    return {token,intent,fragment,wire,plain,html,spatialPositions};
  };
  const scenarioWireFromHtml=html=>{try{if(!html||!html.includes('data-cep-scenario-transfer'))return '';const template=document.createElement('template');template.innerHTML=html;const markers=template.content.querySelectorAll('[data-cep-scenario-transfer]');return markers.length===1?decodeURIComponent(markers[0].getAttribute('data-cep-scenario-transfer')||''):'';}catch{return '';}};
  const captureScenarioClipboard=(event,intent)=>{
    if(!clipboardOwns(event)||!scenarioRefs().length)return;
    try{const captured=scenarioCapture(intent);event.clipboardData.setData(scenarioClipboardMime,captured.wire);event.clipboardData.setData('text/plain',captured.plain);event.clipboardData.setData('text/html',captured.html);clipboardSession.captureAttempt=captured;clipboardSession.capture=captured;event.preventDefault();event.stopPropagation();foundation()?.spatialTools?.render?.(topology||selectionProjection);}catch(error){setStatus('error',String(error.message||error));render();}
  };
  const scenarioPasteIdentity=()=>JSON.stringify([domain.definition.id,domain.definition.revision,domain.version,domain.relationAdapter?.version,state.view,scenarioRefs(),selectionKernel.receipt().typedAnchor,selectionKernel.receipt().typedFocus]);
  const scenarioPasteTarget=()=>{const selected=domain.selectionContext();let phaseId=selected?.kind==='phase'?selected.id:selected?.phaseId||null,elementId=selected?.phaseId&&selected.kind!=='phase'?selected.id:null;const destinationRefs=scenarioRefs(),receipt=selectionKernel.receipt(),destinationPair=[receipt.typedAnchor,receipt.typedFocus].map(key=>{try{const [kind,id]=JSON.parse(key||'null')||[];return kind==='node'&&destinationRefs.some(ref=>ref.kind==='node'&&ref.id===id)?id:null;}catch{return null;}});const captured=clipboardSession.capture,anchor=state.view==='topology'?foundation()?.spatialTools?.takePasteAnchor?.(topology):null,freePlacement=anchor?.exact===true&&!!(captured?.fragment?.phases?.length||captured?.fragment?.loose?.length);if(freePlacement){phaseId=null;elementId=null;}return {captured,scopeId:domain.definition.id,revision:domain.definition.revision,phaseId,elementId,destinationRefs:freePlacement?[]:destinationRefs,destinationPair:freePlacement?[]:destinationPair,activeBefore:document.activeElement,retainFocus:host.contains(document.activeElement),cameraEpoch:viewportIntentEpoch(document),view:state.view,anchor};};
  const applyScenarioClipboard=async(raw,target=scenarioPasteTarget())=>{
    let incoming;try{incoming=JSON.parse(raw);}catch{return {ok:false,code:'SCENARIO_CLIPBOARD_UNAVAILABLE'};}
    const {captured,scopeId,revision,phaseId,elementId,destinationRefs,destinationPair,activeBefore,retainFocus,cameraEpoch,view,anchor}=target;
    if(incoming?.version!==1||incoming.scopeId!==scopeId||!captured||captured.token!==incoming.token||captured.intent!==incoming.intent)return {ok:false,code:'SCENARIO_CLIPBOARD_STALE_OR_UNAVAILABLE'};
    const pendingScope=JSON.stringify([scopeId,revision]),currentScope=()=>pendingScope===JSON.stringify([domain.definition.id,domain.definition.revision])&&foundation()?.m0Composition?.domain===domain,saveTransfer=createSpatialClipboardSave(domain,()=>domain.saveDraft(domain.workingStateId||'current'),()=>pendingScope===JSON.stringify([domain.definition.id,domain.definition.revision])),admit=()=>currentScope()&&state.view===view&&availability('scenarios.author').enabled;
    if(captured.fragment.loose.length&&!phaseId&&!anchor)return {ok:false,code:'SCENARIO_CLIPBOARD_PHASE_REQUIRED'};
    return enqueueSpatialClipboardPaste(clipboardSession,captured,pendingScope,currentScope,saveTransfer,admit,async()=>{
      const intent=spatialClipboardIntent(captured);
      const scope=domain.definition.id,revision=domain.definition.revision,prior=domain.spatialPresentation?.[scope],spatialFrame=topology?.svg?.isConnected?captureSpatialPlacement(topology):{...prior,positions:Object.fromEntries(applySpatialPlacement(topologyGraph({phases:domain.definition.phases},[]).nodes,prior).map(n=>[n.id,{x:n.x,y:n.y}]))},spatialPlacement=anchor&&view==='topology'&&(captured.fragment.phases.length||captured.fragment.loose.length)?{anchor,sourcePositions:captured.spatialPositions,frame:spatialFrame}:null,result=bus.execute('scenarios.author',{op:'transferSelection',fragment:captured.fragment,intent,destinationPhaseId:phaseId,destinationElementId:elementId,destinationRefs,destinationPair,...(spatialPlacement?{spatialPlacement}:{}),expectedVersion:domain.version,expectedRelationVersion:domain.relationAdapter?.version,route:'scenario-clipboard-'+intent});
      if(result?.ok!==true)throw Error(result?.code||'SCENARIO_TRANSFER_REJECTED');
      recordSpatialClipboardMutation(captured,intent,result,pendingScope);foundation()?.spatialTools?.completePasteAnchor?.(anchor);
      const cameraCurrent=()=>currentScope()&&state.view===view&&viewportIntentEpoch(document)===cameraEpoch;
      return await settleSpatialTransferPresentation(captured,pendingScope,saveTransfer,currentScope,async()=>{
        const ids=result.selectionIds||[],edges=result.relationIds||[],refs=[...ids.map(id=>({kind:'node',id})),...edges.map(id=>({kind:'edge',id}))];
        contextEdge=!ids.length&&edges.length===1?edges[0]:null;state.facet=ids.length?'selection':'overview';state.facetItem=null;state.endpoints=[];pendingCreationReveal=null;if(contextEdge)relationshipsOpen=true;
        render();selectionKernel.projectTyped(refs,{source:'scenario-clipboard-result'});(topology||selectionProjection).render();foundation()?.spatialTools?.render?.(topology||selectionProjection);if(cameraCurrent()&&topology){topology.revealTyped?.([...refs,...(result.spatialRevealIds||[]).filter(id=>!refs.some(ref=>ref.kind==='node'&&ref.id===id)).map(id=>({kind:'node',id}))],{anchor});if(retainFocus&&(document.activeElement===activeBefore||document.activeElement===document.body||!activeBefore?.isConnected))topology.svg.focus({preventScroll:true});}else if(cameraCurrent()&&refs.length){
          // Ordered modes follow the real first inserted semantic result, not
          // the domain's last-selected item or a synthetic XY location.
          const ref=refs[0],id=ref.id,key=CSS.escape(id.startsWith('phase:')?id.slice(6):id),selector=ref.kind==='edge'?'[data-scenario-relationship="'+key+'"]':id.startsWith('phase:')?'[data-phase-name="'+key+'"],[data-phase="'+key+'"]':'[data-node="'+key+'"]';
          if(!host.querySelector(selector)&&centerWindowByNode.has(id))centerViewport.reveal(centerWindowByNode.get(id));
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          if(cameraCurrent()&&selectionKernel.selectedRefs().some(r=>r.id===id&&r.kind===ref.kind)){const target=host.querySelector<HTMLElement>(selector);if(target){if(retainFocus)target.focus({preventScroll:true});revealViewportTarget(target,{scope:host});}}
        }
        if(contextEdge){await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));if(cameraCurrent()&&domain.definition.id===scope&&domain.definition.revision===revision){const target=topology?topology.svg.querySelector<SVGElement>('[data-edge="'+CSS.escape(contextEdge)+'"]'):host.querySelector<HTMLElement>('[data-scenario-relationship="'+CSS.escape(contextEdge)+'"]');if(document.activeElement===activeBefore||!document.activeElement?.isConnected||document.activeElement===document.body||host.contains(document.activeElement))target?.focus?.({preventScroll:true});}}
      },error=>setStatus('error','Clipboard presentation: '+error));
    });
  };
  const pasteScenarioClipboard=event=>{
    if(!clipboardOwns(event))return;const raw=event.clipboardData.getData(scenarioClipboardMime)||event.clipboardData.getData('web '+scenarioClipboardMime)||scenarioWireFromHtml(event.clipboardData.getData('text/html'));if(!raw)return;event.preventDefault();event.stopPropagation();void applyScenarioClipboard(raw).then(result=>{if(!result.ok){setStatus('error',result.code);render();}}).catch(error=>{setStatus('error',String(error.message||error));render();});
  };
  for(const intent of ['copy','cut'])if(!bus.commands.has('scenarios.'+intent+'Selection')){
    const command=bus.registerCommand('scenarios.'+intent+'Selection',domain.owner,intent==='copy'?'Copy selection / نسخ المحدد':'Cut selection / قص المحدد',async()=>{const captured=scenarioCapture(intent),type='web '+scenarioClipboardMime;const transport=await writeSpatialClipboardCapture(clipboardSession,captured,scenarioClipboardMime);if(!transport.ok)return transport;foundation()?.spatialTools?.render?.(topology||selectionProjection);return {...transport,intent};});command.available=()=>({enabled:!!scenarioRefs().length&&(intent==='copy'||availability('scenarios.author').enabled),reason:'Select eligible scenario objects.'});
  }
  if(!bus.commands.has('scenarios.pasteSelection')){
    const command=bus.registerCommand('scenarios.pasteSelection',domain.owner,'Paste selection / لصق المحدد',async()=>{if(!navigator.clipboard?.read)return {ok:false,code:'SCENARIO_TYPED_CLIPBOARD_UNAVAILABLE'};const target=scenarioPasteTarget();for(const item of await navigator.clipboard.read()){let raw='';for(const type of [scenarioClipboardMime,'web '+scenarioClipboardMime])if(item.types.includes(type)){raw=await(await item.getType(type)).text();break;}if(!raw&&item.types.includes('text/html'))raw=scenarioWireFromHtml(await(await item.getType('text/html')).text());if(!raw)continue;return applyScenarioClipboard(raw,target);}return {ok:false,code:'SCENARIO_CLIPBOARD_UNAVAILABLE'};});command.available=()=>({enabled:!!clipboardSession.capture&&availability('scenarios.author').enabled,reason:'No eligible scenario selection ready to paste.'});
  }

  const targetPhase=(projection:any)=>{
    const phases=projection.phases||[];
    const selected=domain.selectionContext();
    const fromSelection=selected?.kind==='phase'?selected.id:selected?.phaseId;
    return fromSelection?phases.find((p:any)=>p.id===fromSelection)||null:phases[0]||null;
  };

  const addElement=(kind:string,phaseId:string|null)=>{
    const projection=domain.studioProjection();syncSelectionProjection(projection);
    const phase=phaseId||(targetPhase(projection)?.id||null);
    if(!phase){setStatus('error',pickText(activeLocale()).emptyHint);render();return}
    const phases=projection.phases||[];
    const bucket=phases.flatMap((p:any)=>p.elements||[]);
    const id=nextId(String(kind).toUpperCase().slice(0,3),bucket);
    const title=`${kindLabel(kind,pickText(activeLocale()))} ${bucket.filter((e:any)=>e.kind===kind).length+1}`;
    const element:any={id,kind,title};
    if(kind==='decision')element.condition=pickText(activeLocale()).condition;
    if(kind==='lab'){element.labRef=null;element.bindingState='UNBOUND_LOCAL_DRAFT';}
    if(kind==='observability')element.channel='Simulated SIEM';
    try{
      const result=bus.execute('scenarios.author',{op:'addElement',phaseId:phase,element,expectedVersion:domain.version,route:'scenarios-workbench'});
      if(result?.ok===false)setStatus('error',String(result.reason||result.code||''));
      else{
        const phaseName=String(phases.find((p:any)=>p.id===phase)?.name||phase).replace(/^\d+\s*/,'');
        setStatus('ok',pickText(activeLocale()).stElementAdded.replace('{kind}',kindLabel(kind,pickText(activeLocale()))).replace('{phase}',phaseName));
        domain.select({kind:'element',id});pendingCreationReveal=id;state.tool='select';
      }
    }catch(error:any){setStatus('error',String(error?.message||error))}
    state.facet='selection';state.facetItem=null;render();
  };

  const addPhase=()=>{
    const projection=domain.studioProjection();syncSelectionProjection(projection);
    const id=nextId('PHASE',projection.phases||[]);
    const number=(projection.phases||[]).length+1;
    const name=activeLocale()==='ar'?`مرحلة ${number}`:`Phase ${number}`;
    try{
      const result=bus.execute('scenarios.author',{op:'addPhase',phase:{id,name,elements:[]},expectedVersion:domain.version,route:'scenarios-workbench'});
      if(result?.ok===false)setStatus('error',String(result.reason||result.code||''));
      else {setStatus('ok',pickText(activeLocale()).stPhaseAdded);domain.select({kind:'phase',id});pendingCreationReveal='phase:'+id;}
    }catch(error:any){setStatus('error',String(error?.message||error))}
    render();
  };

  const renderSelectionOnly=(anchorId:string|null=null)=>{
    if(anchorId&&centerWindowByNode.has(anchorId))centerViewport.reveal(centerWindowByNode.get(anchorId));
    if(state.view==='topology'){render();return;}
    const anchor=anchorId?host.querySelector<HTMLElement>('[data-node="'+CSS.escape(anchorId)+'"]'):null,panel=anchor?.closest<HTMLElement>('.w03-viewpanel');if(anchor&&panel){const box=anchor.getBoundingClientRect(),view=panel.getBoundingClientRect();if(box.bottom<view.top||box.top>view.bottom||box.right<view.left||box.left>view.right)revealViewportTarget(anchor,{scope:host});}
    const top=anchor?.getBoundingClientRect().top;
    host.querySelectorAll<HTMLElement>('[data-node]').forEach(node=>node.setAttribute('aria-pressed',String(selectionKernel.selected.has(node.dataset.node))));
    host.querySelectorAll<HTMLElement>('[data-phase-row],[data-phase-col],[data-phase-slots]').forEach(row=>row.dataset.selected=String(selectionKernel.selected.has('phase:'+(row.dataset.phaseRow||row.dataset.phaseCol||row.dataset.phaseSlots))));
    host.querySelectorAll<HTMLElement>('[data-phase]').forEach(node=>node.setAttribute('aria-pressed',String(selectionKernel.selected.has('phase:'+node.dataset.phase))));
    host.querySelectorAll<HTMLElement>('[data-scenario-relationship]').forEach(node=>node.setAttribute('aria-pressed',String(selectionKernel.selectedRefs().some(ref=>ref.kind==='edge'&&ref.id===node.dataset.scenarioRelationship))));
    renderPanesOnly();foundation()?.spatialTools?.render?.(selectionProjection);
    // Showing the contextual row must not move the clicked card under the
    // second click. Keep its screen anchor inside the existing scroll owner.
    if(panel&&anchor&&top!==undefined){const delta=anchor.getBoundingClientRect().top-top;if(Math.abs(delta)>.5)panel.scrollTop+=delta;}
  };
  const selectTypedStructure=(id:string,event?:MouseEvent)=>{const modifiers={toggle:!!(event?.ctrlKey||event?.metaKey),range:!!event?.shiftKey,union:!!(event?.ctrlKey||event?.metaKey),source:'scenario-structure-body'};if(topology){topology.selectTyped({kind:'node',id},modifiers);return;}syncSelectionProjection(domain.studioProjection());const receipt=selectionKernel.selectTyped({kind:'node',id},modifiers);selectionProjection.callbacks.select(receipt.selectedIds);renderSelectionOnly(id);};
  const selectPhase=(id:string,event?:MouseEvent)=>{contextEdge=null;selectTypedStructure('phase:'+id,event);};
  const selectElement=(id:string,event?:MouseEvent)=>{contextEdge=null;selectTypedStructure(id,event)};

  const nodeClick=(id:string)=>{
    if(state.tool==='connect'){
      if(!state.endpoints.length){state.endpoints=[id];selectElement(id);setStatus('accent',pickText(activeLocale()).stConnectSource);render();return}
      const [source]=state.endpoints;
      if(source===id){state.endpoints=[];setStatus('error',pickText(activeLocale()).stConnectBlocked.replace('{reason}',pickText(activeLocale()).select));render();return}
      commitRelation(source,id);
      return;
    }
    selectElement(id);
  };

  const commitRelation=(source:string,target:string)=>{
    const adapter=composition?.shared?.spatialRelation;
    const t=pickText(activeLocale());
    if(!adapter){state.endpoints=[];setStatus('error',t.stConnectBlocked.replace('{reason}','UNBOUND'));render();return}
    try{
      const projection=domain.studioProjection();syncSelectionProjection(projection);
      adapter.nodes=(projection.phases||[]).flatMap((p:any)=>(p.elements||[]).map((e:any)=>({id:e.id,label:e.title||e.id})));
      const check=adapter.connectionAvailability([source,target],'author');
      if(check.enabled===false){state.endpoints=[];setStatus('error',t.stConnectBlocked.replace('{reason}',String(check.reason||check.code||'')));render();return}
      adapter.commit({source,target,type:'connects',direction:'directed',expectedVersion:adapter.version});
      const label=(pid:string)=>{for(const p of projection.phases||[])for(const e of p.elements||[])if(e.id===pid)return e.title||pid;return pid};
      state.endpoints=[];
      setStatus('ok',t.stConnected.replace('{a}',label(source)).replace('{b}',label(target)));
    }catch(error:any){state.endpoints=[];setStatus('error',t.stConnectBlocked.replace('{reason}',String(error?.message||error)))}
    render();
  };

  const runCommand=async(id:string,payload:any,okText:string)=>{
    try{
      const pending=bus.execute(id,payload);
      if(pending&&typeof pending.then==='function'){
        setStatus('accent',activeLocale()==='ar'?'جارٍ التحقق من الحفظ…':'Confirming saved publication…');render();
      }
      const result=await pending;
      if(result?.ok===false)setStatus('error',String(result.reason||result.code||''));
      else if(result?.validation&&result.validation.ok===false)setStatus('error',String(result.code||''));
      else if(id.endsWith('.publish')&&result?.canonicalPublication!==true&&domain.publicationVerified!==true)setStatus('error','W03_PUBLICATION_CANONICAL_READBACK_REQUIRED');
      else setStatus('ok',okText);
    }catch(error:any){setStatus('error',String(error?.message||error))}
    render();foundation()?.workspace?.refreshToolbar?.();
  };

  const exportSummary=()=>{
    const t=pickText(activeLocale()),p=domain.studioProjection();
    const lines=[`${p.title} · ${p.identity.id}@${p.identity.revision} · ${p.lifecycle}`];
    (p.phases||[]).forEach((phase:any,i:number)=>{
      lines.push(`${phaseNumber(phase,i)} ${String(phase.name||phase.id).replace(/^\d+\s*/,'')}`);
      (phase.elements||[]).forEach((e:any)=>lines.push(`   · [${kindLabel(String(e.kind||'event'),t)}] ${e.title||e.id}`));
    });
    const text=lines.join('\n');
    const done=(ok:boolean)=>{setStatus(ok?'ok':'error',ok?t.stExported:t.stExportBlocked);render()};
    try{
      const clip=(navigator as any)?.clipboard;
      if(clip?.writeText)clip.writeText(text).then(()=>done(true),()=>done(false));
      else{setStatus('error',t.stExportBlocked);render()}
    }catch{setStatus('error',t.stExportBlocked);render()}
  };

  const action=async(name:string)=>{
    const t=pickText(activeLocale());
    if(['validate','publish','prepare'].includes(name)){
      try{await composition?.shared?.scenarioRevisionRefresh?.();}
      catch(error:any){setStatus('error',String(error?.message||'SCENARIO_REVISION_PROVIDER_UNAVAILABLE'));render();return}
    }
    if(name==='validate'){
      const result=bus.execute('scenarios.validate',validationContext());
      const passed=(result?.requirements||[]).filter((r:any)=>r.status==='PASS').length;
      setStatus(result?.ok===false?'error':'ok',result?.ok===false?t.stValidationFailed.replace('{n}',String((result?.requirements||[]).length-passed)):t.stValidated.replace('{n}',String(passed)));
      render();return;
    }
    if(name==='publish')return runCommand('scenarios.publish',{validationContext:validationContext(),route:'scenarios-workbench'},t.stPublished);
    if(name==='prepare')return runCommand('scenarios.prepare',{...validationContext(),route:'scenarios-workbench'},t.stPrepared);
    if(name==='revise')return runCommand('scenarios.revise',{expectedVersion:domain.version,route:'scenarios-workbench'},t.stRevised);
    if(name==='export')return exportSummary();
    if(name==='clear'){domain.select(null);state.facet='overview';state.facetItem=null;state.endpoints=[];setStatus('accent',t.stCleared);render();return}
  };

  /** Scenario-owned direct editing; no duplicated Enterprise or Labs mutations. */
  const editPanel=(projection:any,selection:any,locale:ScenarioLocale)=>{
    if(projection.lifecycle==='PUBLISHED'||domain.pendingPublication||domain.publicationPending)return '';
    const ar=locale==='ar';
    const L=(a:string,e:string)=>ar?a:e;
    const input=(name:string,label:string,value:any,required=false)=>`<label class="w03-edit-field"><span>${esc(label)}</span><input dir="auto" name="${esc(name)}" value="${esc(value??'')}" ${required?'required':''} autocomplete="off"></label>`;
    const textArea=(name:string,label:string,value:any)=>`<label class="w03-edit-field"><span>${esc(label)}</span><textarea dir="auto" name="${esc(name)}" rows="2">${esc(value??'')}</textarea></label>`;
    const selected=selection?.kind||'scenario';
    let body='',kind='scenario';
    const editableFacets=new Set(['roles','rules','observability','completion']);
    if(editableFacets.has(state.facet)){
      kind='facet';
      const items=(projection.facets?.[state.facet]||projection[state.facet]||[]) as any[];
      const selectedId=String(state.facetItem||'').startsWith(state.facet+':')?String(state.facetItem).slice(state.facet.length+1):'';
      const record=items.find(item=>item&&typeof item==='object'&&item.id===selectedId)||null;
      const extra=state.facet==='roles'?'duty':state.facet==='rules'?'source':state.facet==='observability'?'channel':null;
      const options=items.filter(item=>item&&typeof item==='object'&&item.id).map(item=>`<option value="${esc(item.id)}" ${item.id===selectedId?'selected':''}>${esc(item.name||item.id)}</option>`).join('');
      body=`<label class="w03-edit-field"><span>${L('اختر سجلًا للتحرير، أو أنشئ جديدًا','Choose an existing record or create new')}</span><select name="facetRecord"><option value="">${L('سجل جديد','New record')}</option>${options}</select></label>`+
        input('name',L('الاسم','Name'),record?.name||'',true)+
        (extra?textArea('facetExtra',L(extra==='duty'?'المسؤولية':extra==='source'?'المصدر':'القناة',extra==='duty'?'Duty':extra==='source'?'Source':'Channel'),record?.[extra]||''):'');
    }else if(selected==='scenario'){
      body=input('title',L('عنوان السيناريو','Scenario title'),projection.title,true)
        +textArea('capabilities',L('قدرات البيئة المطلوبة (افصل بفاصلة)','Required environment capabilities (comma separated)'),(projection.environment?.capabilities||[]).join(', '))
        +input('enterpriseId',L('هوية المؤسسة المرتبطة (اختياري)','Enterprise ID (optional)'),domain.definition.enterpriseRef?.id||'')
        +input('enterpriseRevision',L('مراجعة المؤسسة المنشورة','Published Enterprise revision'),domain.definition.enterpriseRef?.revision||'');
    }else if(selected==='phase'){
      kind='phase';body=input('name',L('اسم المرحلة','Phase name'),selection.object?.name||selection.title,true);
    }else if(selection?.object){
      kind='element';const e=selection.object;
      body=input('title',L('عنوان العنصر','Element title'),e.title||'',true)
        +textArea('detail',L('التفاصيل','Details'),e.detail);
      if(e.kind==='task')body+=input('type',L('نوع المهمة (device = جهاز محاكاة داخلي)','Task type (device = internal simulated device)'),e.type||'');
      if(e.kind==='decision')body+=textArea('condition',L('وصف القرار','Decision description'),e.condition)
        +textArea('branchImpact',L('تأثير الفرع','Branch impact'),e.branchImpact)
        +textArea('decision',L('الانتقالات حسب النتيجة (JSON)','Outcome transitions (JSON)'),e.decision?JSON.stringify(e.decision,null,2):'')
        +`<p>${esc(L('لكل فرع target (معرّف العنصر) وpriority (عدد صحيح فريد). قيم outcome هي passed وfailed وskipped. احذف outcome لمسار احتياطي.', 'Each branch takes a target element ID and a unique integer priority. Use passed, failed, or skipped for outcome. Omit outcome for a fallback.'))}</p><p><bdi>${esc(domain.definition.phases.flatMap(phase=>phase.elements.map(item=>`${item.title||item.id} [${item.id}]`)).join(' · '))}</bdi></p>`;
      else if(domain.definition.phases.some(phase=>phase.elements.some(item=>item.decision)))body+=input('next',L('معرّف خطوة المتابعة','Next step ID'),e.next||'');
      if(e.kind==='lab')body+=input('labId',L('هوية المختبر','Lab ID'),e.labRef?.id||'')+input('labRevision',L('مراجعة المختبر','Lab revision'),e.labRef?.revision||'');
      body+=`<details class="w03-edit-more"><summary>${L('خصائص إضافية','Additional properties')}</summary><div class="w03-edit-more-fields">`
        +input('recipient',L('المستلم','Recipient'),e.recipient)
        +input('trigger',L('شرط التحفيز','Trigger'),e.trigger)
        +input('source',L('المصدر','Source'),e.source)
        +input('delivery',L('طريقة التسليم','Delivery'),e.delivery)
        +input('payloadType',L('نوع الحمولة','Payload type'),e.payloadType)
        +input('channel',L('القناة','Channel'),e.channel)
        +`</div></details>`;
      const options=(projection.phases||[]).map((p:any)=>`<option value="${esc(p.id)}" ${selection.phaseId===p.id?'selected':''}>${esc(p.name||p.id)}</option>`).join('');
      body+=`<label class="w03-edit-field"><span>${L('نقل إلى مرحلة','Move to phase')}</span><select name="moveTarget">${options}</select></label>`;
    }else return '';
    return `<section class="w03-editor" data-scenario-edit-owner="${esc(kind)}" aria-label="${L('محرر السيناريو','Scenario editor')}">
      <h4>${L('تحرير مباشر','Direct editing')}</h4>
      <form data-scenario-edit="${kind}" data-selected-id="${esc(selection?.id||'')}" data-scenario-version="${domain.version}">
        ${body}<div class="w03-edit-actions">
        <button type="submit" class="w03-btn">${L('حفظ التعديل','Apply edit')}</button>
        ${kind==='element'?`<button type="button" class="w03-btn" data-scenario-move="true">${L('نقل','Move')}</button>`:''}
        ${kind==='facet'?`<button type="button" class="w03-btn" data-scenario-new="true">${L('سجل جديد','New record')}</button>`:''}
        ${kind!=='scenario'?`<button type="button" class="w03-btn" data-scenario-remove="true">${L('حذف','Remove')}</button>`:''}
        </div></form></section>`;
  };

  const bindEditPanel=(projection:any,selection:any,locale:ScenarioLocale)=>{
    const root=document.querySelector<HTMLElement>('#domainContext');
    const form=root?.querySelector<HTMLFormElement>('[data-scenario-edit]');if(!form)return;
    const kind=form.dataset.scenarioEdit,id=form.dataset.selectedId||'';
    const val=(key:string)=>String((form.elements.namedItem(key) as HTMLInputElement|null)?.value||'').trim();
    const apply=(operation:any)=>{
      try{
        const result=bus.execute('scenarios.author',{...operation,expectedVersion:Number(form.dataset.scenarioVersion),route:'scenarios-workbench'});
        if(result?.ok===false)setStatus('error',String(result.code||result.reason||'SCENARIO_EDIT_REJECTED'));
        else setStatus('ok',locale==='ar'?'تم تحديث المسودة.':'Draft updated.');
      }catch(error:any){setStatus('error',String(error?.message||error))}
      render();
    };
    form.onsubmit=event=>{
      event.preventDefault();
      if(kind==='scenario'){
        const enterpriseId=val('enterpriseId'),enterpriseRevision=val('enterpriseRevision');
        if(Boolean(enterpriseId)!==Boolean(enterpriseRevision)){setStatus('error','SCENARIO_ENTERPRISE_REF_INCOMPLETE');render();return}
        const capabilities=val('capabilities').split(',').map(x=>x.trim()).filter(Boolean);
        apply({title:val('title'),environment:{...domain.definition.environment,capabilities:[...new Set(capabilities)]},enterpriseRef:enterpriseId?{id:enterpriseId,revision:enterpriseRevision}:null});
      }else if(kind==='facet'){
        const facet=state.facet,chosen=val('facetRecord'),extra=facet==='roles'?'duty':facet==='rules'?'source':facet==='observability'?'channel':null;
        const record:any={id:chosen||`${facet}-${crypto.randomUUID()}`,name:val('name')};
        if(extra)record[extra]=val('facetExtra');
        apply({op:'upsertFacet',facet,record});
        state.facetItem=`${facet}:${record.id}`;
      }else if(kind==='phase')apply({op:'updatePhase',phaseId:id,patch:{name:val('name')}});
      else{
        const existing=selection.object||{};
        const patch:any={};for(const k of ['title','detail','recipient','trigger','source','delivery','payloadType','channel'])patch[k]=val(k);
        if(existing.kind==='task')patch.type=val('type');
        if(existing.kind==='decision'){
          patch.condition=val('condition');patch.branchImpact=val('branchImpact');
          try{patch.decision=val('decision')?JSON.parse(val('decision')):null;}
          catch{setStatus('error',activeLocale()==='ar'?'تعريف الانتقالات غير صالح.':'Invalid transition JSON.');return;}
        }
        if(existing.kind!=='decision'&&form.elements.namedItem('next'))patch.next=val('next')||null;
        if(existing.kind==='lab'){
          const labId=val('labId'),labRevision=val('labRevision');
          if(Boolean(labId)!==Boolean(labRevision)){
            setStatus('error','SCENARIO_LAB_REF_INCOMPLETE');render();return;
          }
          patch.labRef=labId?{id:labId,revision:labRevision}:null;
        }
        apply({op:'updateElement',phaseId:selection.phaseId,elementId:id,patch});
      }
    };
    if(kind==='facet'){
      const rows=(projection.facets?.[state.facet]||projection[state.facet]||[]) as any[];
      const sel=form.elements.namedItem('facetRecord') as HTMLSelectElement;
      sel.onchange=()=>{
        const record=rows.find(item=>item&&typeof item==='object'&&item.id===sel.value);
        (form.elements.namedItem('name') as HTMLInputElement).value=record?.name||'';
        const extra=form.elements.namedItem('facetExtra') as HTMLTextAreaElement|null;
        if(extra)extra.value=String(record?.duty||record?.source||record?.channel||'');
      };
      const fresh=form.querySelector<HTMLElement>('[data-scenario-new]');
      if(fresh)fresh.onclick=()=>{sel.value='';sel.onchange?.(new Event('change'));(form.elements.namedItem('name') as HTMLInputElement)?.focus();};
    }
    const move=form.querySelector<HTMLElement>('[data-scenario-move]');
    if(move)move.onclick=()=>apply({op:'moveElement',phaseId:selection.phaseId,elementId:id,targetPhaseId:val('moveTarget')});
    const remove=form.querySelector<HTMLElement>('[data-scenario-remove]');
    if(remove)remove.onclick=()=>{
      const prompt=locale==='ar'?'هل تريد حذف العنصر المحدد من المسودة؟':'Remove the selected item from this draft?';
      if(kind==='facet'&&typeof window.confirm==='function'&&!window.confirm(prompt))return;
      if(kind==='facet'){
        const recordId=val('facetRecord');
        if(!recordId){setStatus('error','SCENARIO_FACET_RECORD_NOT_SELECTED');render();return}
        state.facetItem=null;apply({op:'removeFacet',facet:state.facet,recordId});
      }else apply(kind==='phase'?{op:'removePhase',phaseId:id}:{op:'removeElement',phaseId:selection.phaseId,elementId:id});
    };
  };

  /* ---------------------------------------------------------------- panes + shared region projection */

  const renderBottomDeepContext=(projection:any,validation:any,t:any,locale:string)=>{
    const phases=projection.phases||[];
    const elementCount=phases.reduce((sum:number,phase:any)=>sum+(phase.elements||[]).length,0);
    const relationCount=relations().length;
    return `<section class="m0-bottom-projection" data-w03-bottom-deep="scenarios" aria-label="${esc(t.bottomTitle)}">
      <dl class="m0-semantic-list">
        <div><dt>${esc(t.revision)}</dt><dd><bdi dir="ltr">${esc(projection.identity?.revision||'—')}</bdi></dd></div>
        <div><dt>${esc(t.lifecycle)}</dt><dd><bdi dir="ltr">${esc(projection.lifecycle||'DRAFT')}</bdi></dd></div>
        <div><dt>${esc(t.structureFacet)}</dt><dd>${esc(countText(phases.length,'phase',locale))} · ${esc(countText(elementCount,'element',locale))} · ${esc(String(relationCount))} ${esc(t.links)}</dd></div>
        <div><dt>${esc(t.validation)}</dt><dd><bdi dir="ltr">${esc(String(domain.validationStatus||'UNVALIDATED'))}</bdi></dd></div>
        <div><dt>${esc(t.binding)}</dt><dd><bdi dir="ltr">${esc(String(validationContext().binding.classification||'PROVIDER_NOT_BOUND'))}</bdi></dd></div>
      </dl>
    </section>`;
  };

  /**
   * The shell's LEFT/RIGHT region hosts hide their siblings once (workspace.region). Shared
   * code can re-reveal the generic donor panes afterwards (context-inspector re-render,
   * inspector restore), which would leak Library donor semantics and a second, generic
   * composition into this surface. Re-apply the product's own neutral carrier policy for
   * SCENARIOS only, and keep it asserted with a terminating MutationObserver. No shared file
   * is modified; only this surface's pane siblings are suppressed.
   */
  const suppressPaneSiblings=()=>{
    if(typeof document==='undefined')return;
    document.querySelectorAll<HTMLElement>('#rightPane .pbody > :not(#domainContext),#leftPane .pbody > :not(#domainLeftRegion)').forEach(node=>{
      if(node.hidden&&node.getAttribute('aria-hidden')==='true')return;
      node.hidden=true;node.inert=true;node.setAttribute('aria-hidden','true');(node as HTMLElement).dataset.donorSemantic='suppressed';
    });
  };
  const paneObservers:MutationObserver[]=[];   /* strong refs: observers must not be collected */
  const observePanes=()=>{
    if(paneObservers.length||typeof MutationObserver==='undefined')return;
    ['#rightPane .pbody','#leftPane .pbody'].forEach(selector=>{
      const pbody=document.querySelector(selector);if(!pbody)return;
      const observer=new MutationObserver(()=>suppressPaneSiblings());
      observer.observe(pbody,{subtree:true,attributes:true,attributeFilter:['hidden','aria-hidden','inert','style','class']});
      paneObservers.push(observer);
    });
  };

  const structureViewport=createCollectionViewportPlan(),centerViewport=createCollectionViewportPlan();let centerWindowByNode=new Map<string,string>();
  const renderPanes=(projection:any,selection:any,validation:any,t:any,locale:ScenarioLocale)=>{
    const ws=foundation()?.workspace;
    if(!ws)return;
    const knowledge=(projection.references||[]).map((ref:any)=>({id:String(ref.id),title:String(ref.title||ref.id),relation:ref.revision?String(ref.revision):''}));
    const labRefs:any[]=[];
    (projection.phases||[]).forEach((phase:any)=>(phase.elements||[]).forEach((e:any)=>{
      if(e.labRef&&!labRefs.some(l=>l.id===e.labRef.id&&l.revision===e.labRef.revision))
        labRefs.push({id:e.labRef.id,revision:e.labRef.revision,available:(validation?.requirements||[]).some((r:any)=>r.id===`element.${e.id}.labResolved`&&r.status==='PASS')});
    }));
    structureViewport.reset();const structureCtx={t,projection,locale,facet:state.facet,collapsed:state.collapsed,renderRows:structureViewport.rows,
      selectedId:selection?.id&&selection?.kind!=='scenario'?selection.id:null,
      selectedPhaseId:selection?.kind==='phase'?selection.id:selection?.phaseId||null,
      knowledgeUnits:knowledge,labRefs};
    const inspectorCtx={t,projection,selection,facet:state.facet,facetItem:state.facetItem,validation,
      validationStatus:String(domain.validationStatus||'UNVALIDATED'),
      binding:validationContext().binding,locale,knowledgeUnits:knowledge,labRefs,
      selectedPhaseId:selection?.kind==='phase'?selection.id:selection?.phaseId||null};
    try{
      const leftRegion=ws.region('LEFT',{html:renderStructure(structureCtx),label:t.structure});if(leftRegion)leftRegion.dataset.scenarioRegionOwner='W03-SCENARIOS';
      ws.region('RIGHT',{html:renderInspector(inspectorCtx)+editPanel(projection,selection,locale),label:t.inspector});
      projectSpatialTypedInspector(document.querySelector<HTMLElement>('#domainContext'),foundation());
      ws.region('BOTTOM',{html:renderBottomDeepContext(projection,validation,t,locale),label:t.bottomTitle,summary:t.bottomSummary});
    }catch(error){if(typeof console!=='undefined')console.warn('scenario region projection',error)}
    suppressPaneSiblings();
    structureViewport.mount(document.querySelector<HTMLElement>('#domainLeftRegion'),{scrollRoot:document.querySelector<HTMLElement>('[data-scenario-structure]'),rowHeight:40*(Number(foundation()?.preferences.values().scale)||1),onRender:()=>bindStructureControls()});
    bindStructureControls();
    bindEditPanel(projection,selection,locale);
    const donor=document.querySelector<HTMLElement>('#editorDocument');
    if(donor&&!donor.hidden){donor.hidden=true;donor.setAttribute('aria-hidden','true');donor.dataset.donorSemantic='suppressed'}
    localizeCommandLabels(t,locale,ws);
  };

  /**
   * This surface OWNS its semantic command registrations, so their labels are localized too:
   * no English-only button survives in an Arabic session. Labels are mutated on the commands
   * this domain owns (never another surface's), and the shell toolbar is refreshed only when
   * the active locale actually changed.
   */
  const localizeCommandLabels=(t:any,locale:ScenarioLocale,ws:any)=>{
    if(commandLocale===locale)return;
    commandLocale=locale;
    try{
      const map=(bus as any)?.commands;
      if(map&&typeof map.get==='function'){
        const labels:any={ 'scenarios.author':t.cmdAuthor,'scenarios.revise':t.cmdRevise,'scenarios.validate':t.cmdValidate,'scenarios.publish':t.cmdPublish,'scenarios.prepare':t.cmdPrepare };
        for(const [id,label] of Object.entries(labels)){
          const command=map.get(id);
          if(command&&command.owner===domain.owner&&typeof label==='string')command.label=label;
        }
      }
      ws?.refreshToolbar?.();
    }catch(error){if(typeof console!=='undefined')console.warn('scenario command labels',error)}
  };

  const installShell=()=>{
    const ws=foundation()?.workspace;
    if(!ws){return false}
    if(!chromeInstalled){
      try{
        ws.toolbar(['working.recovery','scenarios.author','scenarios.save','scenarios.revise','scenarios.validate','scenarios.publish','scenarios.prepare','scenarios.conditionalRun']);
        ws.bindToolbarContext({contextProvider:()=>validationContext()});
      }catch(error){if(typeof console!=='undefined')console.warn('scenario toolbar binding',error)}
      chromeInstalled=true;
      try{
        const inspector=foundation()?.wave3Assembly?.contextInspector;
        if(inspector?.snapshot?.().open)inspector.close('scenarios-local-inspector',{restore:false});
        foundation()?.wave3Assembly?.renderContext?.();
      }catch(error){if(typeof console!=='undefined')console.warn('scenario context handover',error)}
      observePanes();
      try{
        const donor=document.querySelector<HTMLElement>('#editorDocument');
        if(donor){donor.hidden=true;donor.setAttribute('aria-hidden','true');donor.dataset.donorSemantic='suppressed'}
      }catch{}
    }
    const original=ws.onPreferences;
    ws.onPreferences=(preferences:any)=>{try{original?.(preferences)}catch{};render()};
    return true;
  };

  /* ---------------------------------------------------------------- board render */

  /** Keyboard focus must survive a re-render (R7: focus is always visible and follows order). */
  const FOCUS_ATTRS=['data-node','data-element','data-facet-item','data-phase','data-view','data-tool','data-action','data-menu','data-add-to','data-group','data-facet'];
  const focusKey=(element:Element|null)=>{
    if(!element||element===document.body)return null;
    for(const attr of FOCUS_ATTRS){
      const value=element.getAttribute?.(attr);
      if(value!==null&&value!==undefined)return `[${attr}="${value.replace(/"/g,'\\\"')}"]`;
    }
    return null;
  };

  let renderedPanelScope=null;
  const render=()=>{
    const panelScope=JSON.stringify([domain.definition.id,domain.definition.revision,state.view]),oldPanel=host.querySelector('.w03-viewpanel'),retainedScroll=renderedPanelScope===panelScope&&oldPanel?{left:oldPanel.scrollLeft,top:oldPanel.scrollTop}:null;
    renderedPanelScope=panelScope;
    const retainedTopologySelection=topology&&topologyScope===domain.definition.id?topology.selectionReceipt('scenario-presentation-remount'):null;
    const retainedCamera=retainedTopologySelection&&topologyCameraReady?{camera:{...topology.model.camera},width:topology.svg.clientWidth,height:topology.svg.clientHeight,basis:topologyCameraBasis}:null;
    semanticPointer?.dispose();semanticPointer=null;collectionMarquee?.dispose();collectionMarquee=null;
    const active=document.activeElement as Element|null;
    const restoreKey=(active&&active!==document.body&&(active.closest('#m0StructuredSpatial,#domainLeftRegion,#domainContext')))?focusKey(active):null;
    const locale:ScenarioLocale=activeLocale()==='ar'?'ar':'en',t=pickText(locale);
    const projection=domain.studioProjection();syncSelectionProjection(projection);
    const selection=domain.selectionContext();
    const validation=domain.validate(validationContext());
    const phases=projection.phases||[];
    const elementCount=phases.reduce((n:number,p:any)=>n+(p.elements?.length||0),0);
    const selectedPhaseId=selection?.kind==='phase'?selection.id:null;
    const relationList=relations();
    const published=projection.lifecycle==='PUBLISHED';
    const passedChecks=(validation.requirements||[]).filter((r:any)=>r.status==='PASS').length;
    const lifecycleStatus=domain.validationStatus;
    const statusText=state.status?state.status.text:
      lifecycleStatus==='VALIDATED'?t.stValidated.replace('{n}',String(passedChecks)):
      lifecycleStatus==='VALIDATION_FAILED'?t.stValidationFailed.replace('{n}',String((validation.requirements||[]).length-passedChecks)):t.notStarted;
    const statusTone=state.status?state.status.tone:(lifecycleStatus==='VALIDATED'?'ok':lifecycleStatus==='VALIDATION_FAILED'?'error':'');

    centerViewport.reset();const itemCount=projection.phases.reduce((n,phase)=>n+phase.elements.length,0),windowed=state.view!=='topology'&&itemCount>500,columns=Math.max(1,Math.floor(((host.querySelector('.w03-viewpanel')?.getBoundingClientRect().width||700)-32)/248));centerWindowByNode=new Map();projection.phases.forEach((phase,index)=>{const windowId=state.view==='canvas'?projection.phases[Math.floor(index/columns)*columns].id:phase.id;centerWindowByNode.set('phase:'+phase.id,windowId);for(const element of phase.elements)centerWindowByNode.set(element.id,windowId);});
    const viewCtx={t,projection,selectedId:selection?.kind!=='scenario'&&selection?.kind!=='phase'?selection?.id:null,
      selectedPhaseId,relations:relationList,locale};

    const tabs=VIEWS.map(view=>`<button type="button" class="w03-tab" role="tab" data-view="${view}" aria-selected="${state.view===view}">${esc(t[view])}</button>`).join('');
    const lifecycleActions=[['validate','shield',t.validate],['publish','check',t.publish],['prepare','lab',t.prepare]].map(([id,glyph,label])=>{
      const a=availability(`scenarios.${id}`);
      /* published revisions are immutable: publish is a completed action, not a live one */
      const enabled=a.enabled&&!(id==='publish'&&published);
      const reason=id==='publish'&&published?t.alreadyPublished:a.reason;
      return `<button type="button" class="w03-btn" data-action="${id}" ${enabled?'':'disabled'} title="${esc(reason||label)}" aria-label="${esc(label)}">${icon(glyph)}<span data-scenario-control-label>${esc(label)}</span></button>`;
    }).join('');
    const palette=[['select','focus',t.select],['phase','plus',t.addPhase],['event','note',t.addEvent],['inject','edit',t.addInject],
      ['decision','move',t.addDecision],['lab','lab',t.addLab]].map(([id,glyph,label])=>
      `<button type="button" class="w03-btn" data-tool="${id}" aria-label="${esc(label)}" title="${esc(label)}" ${id==='select'?`aria-pressed="${state.tool==='select'}"`:''}>${icon(glyph)}<span data-scenario-control-label>${esc(label)}</span></button>`).join('');

    host.innerHTML=`<section class="w03-scen" data-w03-surface="scenarios" aria-label="${esc(t.ariaBoard)}">
      <div class="w03-bar">
        <div class="w03-tabs" role="tablist" aria-label="${esc(t.ariaToolbar)}">${tabs}</div>
        <div class="w03-palette" role="toolbar" aria-label="${esc(t.ariaPalette)}">
          ${palette}${relationList.length?`<button type="button" class="w03-btn" data-scenario-relations-toggle data-scenario-relations-trigger aria-expanded="${relationshipsOpen}" title="${locale==='ar'?'العلاقات':'Relationships'} (${relationList.length})">${icon('link')}<span data-scenario-control-label>${locale==='ar'?'العلاقات':'Relationships'} (${relationList.length})</span></button>`:''}
          <span class="w03-sep" aria-hidden="true"></span>
          <button type="button" class="w03-btn" data-tool="connect" aria-pressed="${state.tool==='connect'}">${icon('link')}${esc(t.connect)}</button>
          <span class="w03-sep" aria-hidden="true"></span>
          <div class="w03-menuwrap">
            <button type="button" class="w03-btn" data-shape="icon" data-menu="authoring" aria-haspopup="true" aria-expanded="false" aria-label="${esc(t.more)}" title="${esc(t.more)}"><span class="w03-more-glyph" aria-hidden="true">⋯</span></button>
            <div class="w03-menu" data-menu-panel="authoring" role="menu" hidden>
              ${EXTRA_TOOLS.map(kind=>`<button type="button" role="menuitem" data-tool="${kind}">${icon(kind==='task'?'list':kind==='rule'?'shield':kind==='observability'?'focus':'check')}${esc(({task:t.addTask,rule:t.addRule,observability:t.addObservability,completion:t.addCompletion} as any)[kind])}</button>`).join('')}
            </div>
          </div>
        </div>
        <div class="w03-bar-actions">
          ${lifecycleActions}
          <div class="w03-menuwrap">
            <button type="button" class="w03-btn" data-shape="icon" data-menu="lifecycle" aria-haspopup="true" aria-expanded="false" aria-label="${esc(t.more)}" title="${esc(t.more)}"><span class="w03-more-glyph" aria-hidden="true">⋯</span></button>
            <div class="w03-menu" data-menu-panel="lifecycle" role="menu" hidden>
              <button type="button" role="menuitem" data-action="revise">${icon('redo')}${esc(t.revise)}</button>
              <button type="button" role="menuitem" data-action="export">${icon('copy')}${esc(t.exportSummary)}</button>
              <button type="button" role="menuitem" data-action="clear">${icon('close')}${esc(t.clearSelection)}</button>
              ${Object.entries(SCENARIO_AUTHORING_TEMPLATES).map(([id])=>`<button type="button" role="menuitem" data-scenario-template="${esc(id)}">${icon('layout')}${esc((activeLocale()==='ar'?'قالب: ':'Template: ')+id.replaceAll('-',' '))}</button>`).join('')}
            </div>
          </div>
        </div>
      </div>
      <article class="w03-board" tabindex="0" aria-label="${esc(t.ariaBoard)}">
        ${renderBoardBody(state.view,{t,projection,selectedId:viewCtx.selectedId,selectedPhaseId,relations:relationList,locale,...(windowed?{phaseColumns:columns,renderRows:(key,rows,rowId,renderRow)=>centerViewport.rows(key,rows,rowId,renderRow,{virtualize:true})}:{})})}${relationList.length&&relationshipsOpen?`<nav class="scenario-relationships" aria-label="${locale==='ar'?'العلاقات':'Relationships'}"><button type="button" class="btn" data-scenario-relations-toggle aria-label="${locale==='ar'?'إغلاق العلاقات':'Close relationships'}">×</button>${relationList.map(relation=>`<button class="btn" data-scenario-relationship="${esc(relation.id)}" aria-pressed="${selectionKernel.selectedRefs().some(ref=>ref.kind==='edge'&&ref.id===relation.id)}">${esc(relation.label||relation.type)} · <bdi dir="auto">${esc(labelOf(projection,relation.source))} → ${esc(labelOf(projection,relation.target))}</bdi></button>`).join('')}</nav>`:''}
        <footer class="w03-legend">
          <strong>${esc(t.legend)}</strong>
          <span class="w03-key"><span class="line" aria-hidden="true"></span>${esc(t.sequence)}</span>
          <span class="w03-key"><span class="line dash" aria-hidden="true"></span>${esc(t.conditional)}</span>
          <span class="w03-status" data-tone="${esc(statusTone)}" role="status">${esc(statusText)}</span>
        </footer>
      </article>
    </section>`;
    ensureScenarioStyle(host);
    renderPanes(projection,selection,validation,t,locale);mountScenarioCatalog(document.querySelector('[data-scenario-structure]'),domain,render);
    mountSpatialPlacementHistory(host.querySelector('.w03-palette'),domain,domain.definition.id,render,()=>domain.setSpatialPlacement(domain.definition.id,{positions:Object.fromEntries(topologyGraph(projection,relationList).nodes.map(n=>[n.id,{x:n.x,y:n.y}]))}));
    bind(host,projection,locale);
    if(windowed)centerViewport.mount(host.querySelector<HTMLElement>('.w03-viewpanel'),{scrollRoot:host.querySelector<HTMLElement>('.w03-viewpanel'),rowHeight:state.view==='canvas'?8000:4000,variable:true,keyboardRows:false,onRender:target=>bindViewNodes(target)});
    const sharedWorkspace=foundation()?.workspace;
    // Tabs retain domain meaning; action controls move intact to the canonical row.
    const oldPalette=host.querySelector<HTMLElement>('.w03-palette');
    const lifecycle=host.querySelector<HTMLElement>('.w03-bar-actions');if(oldPalette&&lifecycle)oldPalette.append(lifecycle);
    sharedWorkspace?.migrateWorkbenchControls('ScenarioWorkbenchCommands',oldPalette);
    sharedWorkspace?.workbenchAids(host,'.w03-legend');
    if(foundation()?.workspace)mountLocalNavigation(foundation().workspace,host.querySelector('.w03-tabs'),{allocationHost:host.querySelector('.w03-bar')});
    mountTopology(host,projection,relationList,retainedTopologySelection,retainedCamera);
    foundation()?.spatialTools?.render?.(topology||selectionProjection);
    const revealingCreation=!!pendingCreationReveal;
    if(pendingCreationReveal){
      const id=pendingCreationReveal;pendingCreationReveal=null;
      const scope=domain.definition.id,view=state.view,stillCurrent=()=>{const selected=domain.selectionContext();return scope===domain.definition.id&&view===state.view&&(id.startsWith('phase:')?selected?.kind==='phase'&&selected.id===id.slice(6):selected?.id===id);};
      if(view!=='topology'&&centerWindowByNode.has(id))centerViewport.reveal(centerWindowByNode.get(id));
      const revealTopology=topology,revealCamera=topology?JSON.stringify(topology.model.camera):null,epoch=viewportIntentEpoch(host.ownerDocument);requestAnimationFrame(()=>{if(!stillCurrent()||viewportIntentEpoch(host.ownerDocument)!==epoch)return;if(view==='topology'){if(topology!==revealTopology||JSON.stringify(topology?.model.camera)!==revealCamera)return;if(topology?.model?.selectionKernel?.descriptor?.order?.includes(id)){if(!selectionKernel.selected.has(id))topology.selectTyped({kind:'node',id},{});topology.reveal([...selectionKernel.selected]);topology.render({focusId:id});}return;}const escaped=CSS.escape(id.startsWith('phase:')?id.slice(6):id),selector=id.startsWith('phase:')?'[data-phase-name="'+escaped+'"],[data-phase="'+escaped+'"]':'[data-node="'+escaped+'"]';const reveal=()=>{if(!stillCurrent()||viewportIntentEpoch(host.ownerDocument)!==epoch)return;const target=host.querySelector<HTMLElement>(selector);if(target){target.focus?.({preventScroll:true});revealViewportTarget(target,{scope:host});}};if(host.querySelector(selector))reveal();else requestAnimationFrame(reveal);});
    }
    if(retainedScroll&&!revealingCreation){const panel=host.querySelector('.w03-viewpanel');if(panel){panel.scrollLeft=retainedScroll.left;panel.scrollTop=retainedScroll.top;}}
    state.scrollToPhase=null;
    if(restoreKey){
      const target=document.querySelector(restoreKey) as HTMLElement|null;
      if(target&&target!==document.activeElement&&typeof target.focus==='function')target.focus({preventScroll:true});
    }
  };

  const mountTopology=(root:HTMLElement,projection:any,relationList:any[],retainedSelection:any=null,retainedCamera=null)=>{
    topology?.dispose();topology=null;topologyCameraReady=false;
    if(state.view!=='topology'){selectionKernel.setTypedProjection(relationList.map(edge=>({kind:'edge',id:edge.id})));const refs=selectionKernel.selectedRefs();contextEdge=refs.length===1&&refs[0].kind==='edge'?refs[0].id:null;topologyScope=null;return;}
    const target=root.querySelector('[data-topology]') as HTMLElement|null;
    if(!target)return;
    const {nodes,edges}=topologyGraph(projection,relationList);let placementReady=false;const savedPlacement=domain.spatialPresentation?.[domain.definition.id];topologyCameraBasis=JSON.stringify(savedPlacement?.camera||null);
    if(!nodes.length){target.innerHTML=stateBlock(pickText(activeLocale()).empty,pickText(activeLocale()).emptyHint);return}
    topology=new SpatialView(target,applySpatialPlacement(nodes,domain.spatialPresentation?.[domain.definition.id]),edges,{
      change:()=>{if(placementReady&&topology&&!topology.gesture){domain.setSpatialPlacement(domain.definition.id,captureSpatialPlacement(topology));topologyCameraBasis=JSON.stringify(domain.spatialPresentation?.[domain.definition.id]?.camera||null);}},
      select:(ids:string[])=>{const raw=ids.at(-1);contextEdge=raw?null:topology?.selectedEdge||null;if(!raw){domain.select(null);state.facet='overview';state.facetItem=null;state.endpoints=[];renderPanesOnly();return;}if(raw.startsWith('phase:'))domain.select({kind:'phase',id:raw.slice(6)});else domain.select({kind:'element',id:raw});state.facet='selection';state.facetItem=null;renderPanesOnly()},
      edgeSelect:id=>{contextEdge=id||null;if(id&&!selectionKernel.selected.size){domain.select(null);state.facet='overview';state.facetItem=null;state.endpoints=[];}renderPanesOnly();foundation()?.spatialTools?.render?.(topology||selectionProjection);},
      relation:id=>{topology?.setSelectedEdge(id);const registry=foundation()?.registry;if(registry?.availability('spatial.selection.editEdge')?.enabled)void registry.execute('spatial.selection.editEdge',{route:'scenario-topology-edge'});},
      context:(x:number,y:number,target)=>{
        const workspace=(window as any).CEPFoundation?.workspace;if(!workspace)return;
        if(target?.kind==='edge'&&foundation()?.spatialTools?.context?.(topology,x,y,target))return;
        workspace.menu(target?.kind==='workspace'?['scenarios.tool.phase','scenarios.tool.event','scenarios.legend']:target?.kind==='edge'?['scenarios.validate','relation.edit','relation.remove']:['scenarios.inspectNode','scenarios.editNode','scenarios.openTerminal','scenarios.prepareNodeRun','scenarios.renameNode','scenarios.removeSelection','scenarios.position','scenarios.undoLabel','scenarios.redoLabel','scenarios.validate','scenarios.revise','scenarios.prepare','relation.remove','foundation.note'],x,y,{contextProvider:()=>({selection:domain.selectionContext(),route:'scenario-node-context'})});
      },
      open:(id:string)=>{if(String(id).startsWith('phase:'))domain.select({kind:'phase',id:String(id).slice(6)});else domain.select({kind:'element',id:String(id)});state.facet='selection';state.facetItem=null;renderPanesOnly();const access=(window as any).CEPFoundation?.nodeSessionRoute;if(state.tool==='select'){const selected=domain.selectionContext();if(selected?.kind!=='phase'&&authoredNodeTerminalEligible('scenarios',selected?.object))void access?.activate?.({nodeId:String(id),route:'scenario-topology-double-click'});else if(foundation()?.registry?.availability('scenarios.renameNode')?.enabled)void Promise.resolve(foundation().registry.execute('scenarios.renameNode',{route:'scenario-topology-double-click'})).catch(error=>setStatus('error',String(error.message||error)));}}
    });
    topologyScope=domain.definition.id;restoreSpatialCollections(topology,savedPlacement);topology.model.selectionKernel=selectionKernel;topology.model.syncSelectionProjection();
    topology.setActiveMode(projection.lifecycle==='PUBLISHED'?'review':'author');
    const retained=retainedCamera&&retainedCamera.basis===topologyCameraBasis;
    if(retained){topology.model.camera={...retainedCamera.camera};}
    else if(savedPlacement?.camera)topology.model.camera=structuredClone(savedPlacement.camera);
    topologyCameraReady=!!retained||!!savedPlacement?.camera;
    const selection=domain.selectionContext(),selectedId=selection?.kind==='phase'?'phase:'+selection.id:selection?.id;
    if(retainedSelection&&!pendingCreationReveal)topology.restoreTransientSelection(retainedSelection);else if(selectedId&&nodes.some(n=>n.id===selectedId)){try{topology.model.select(selectedId);topology.render()}catch{}}
    const mountedTopology=topology,cameraAtMount=JSON.stringify(topology.model.camera),revealPending=!!pendingCreationReveal;requestAnimationFrame(()=>{if(topology!==mountedTopology||!mountedTopology.host.isConnected)return;if(!revealPending&&!topologyCameraReady&&JSON.stringify(topology.model.camera)===cameraAtMount)topology.frame(selectedId?[selectedId]:nodes.slice(0,3).map(n=>n.id),{notifyChange:false});placementReady=true;topologyCameraReady=true;topology.render();});
  };

  let renderPanesOnly=()=>{
    const locale:ScenarioLocale=activeLocale()==='ar'?'ar':'en',t=pickText(locale);
    renderPanes(domain.studioProjection(),domain.selectionContext(),domain.validate(validationContext()),t,locale);mountScenarioCatalog(document.querySelector('[data-scenario-structure]'),domain,render);
  };

  /* ---------------------------------------------------------------- binding */

  let currentViewAuthoring:any={enabled:false,reason:''};
  const bindViewNodes=(root:HTMLElement,authoring=currentViewAuthoring)=>{
    root.querySelectorAll('[data-phase-header]').forEach(header=>header.addEventListener('click',event=>{if(event.target.closest('button,input,textarea,select,a,[contenteditable=true]'))return;event.stopPropagation();selectPhase(header.dataset.phaseHeader,event);}));
    root.querySelectorAll<HTMLElement>('[data-node]').forEach(node=>{node.ondblclick=event=>{const control=event.target instanceof Element?event.target.closest('input,textarea,[contenteditable=true],[data-port],[data-resize-handle],button,a,select'):null;if(state.tool!=='select'||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||control&&control!==node||!node.isConnected)return;const id=node.dataset.node;if(!id||domain.selectionContext()?.id!==id)return;event.preventDefault();event.stopPropagation();const access=foundation()?.nodeSessionRoute;if(authoredNodeTerminalEligible('scenarios',domain.selectionContext()?.object)){if(access?.activate)void access.activate({nodeId:id,route:'scenario-'+state.view+'-double-click'});else setStatus('hint','NODE_SESSION_ROUTE_UNAVAILABLE');}else if(foundation()?.registry?.availability('scenarios.renameNode')?.enabled)void Promise.resolve(foundation().registry.execute('scenarios.renameNode',{route:'scenario-'+state.view+'-double-click'})).catch(error=>setStatus('error',String(error.message||error)));};node.onclick=event=>{contextEdge=null;const id=node.dataset.node!;if(state.tool==='select'&&(event.ctrlKey||event.metaKey||event.shiftKey)){selectTypedStructure(id,event);}else{selectionKernel.replace([id]);nodeClick(id)}};node.oncontextmenu=event=>{if(state.view==='topology')return;event.preventDefault();event.stopPropagation();contextEdge=null;if(!selectionKernel.selected.has(node.dataset.node))selectionKernel.replace([node.dataset.node]);domain.select({kind:'element',id:node.dataset.node});renderPanesOnly();foundation()?.spatialTools?.render?.(selectionProjection);foundation()?.spatialTools?.context?.(selectionProjection,event.clientX,event.clientY,{kind:'node'});};node.onkeydown=event=>{if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){event.preventDefault();event.stopPropagation();contextEdge=null;if(!selectionKernel.selected.has(node.dataset.node))selectionKernel.replace([node.dataset.node]);domain.select({kind:'element',id:node.dataset.node});renderPanesOnly();foundation()?.spatialTools?.render?.(selectionProjection);const box=node.getBoundingClientRect();foundation()?.spatialTools?.context?.(selectionProjection,box.left,box.bottom,{kind:'node'});}};});
    // A genuine empty phase-body click is an explicit semantic destination.
    // Keep it distinct from node clicks, add controls and drag/drop gestures.
    root.querySelectorAll<HTMLElement>('[data-phase-slots]').forEach(slot=>{const eligible=event=>state.view!=='topology'&&state.tool==='select'&&!event.defaultPrevented&&!event.target?.closest?.('button,input,textarea,select,a,[contenteditable=true],[data-node],[data-phase]');slot.onclick=event=>{if(!eligible(event)||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.stopPropagation();selectPhase(slot.dataset.phaseSlots);host.querySelector<HTMLElement>('[data-phase-name="'+CSS.escape(slot.dataset.phaseSlots)+'"]')?.focus({preventScroll:true});};slot.oncontextmenu=event=>{if(!eligible(event))return;event.preventDefault();event.stopPropagation();selectPhase(slot.dataset.phaseSlots);foundation()?.spatialTools?.context?.(selectionProjection,event.clientX,event.clientY,{kind:'phase'});};});
    root.querySelectorAll<HTMLElement>('[data-add-to]').forEach(node=>node.onclick=()=>{
      const kind=state.tool==='select'||state.tool==='connect'?'event':state.tool;
      addElement(kind,node.dataset.addTo!);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-add-to]').forEach(button=>{button.disabled=!authoring.enabled;button.setAttribute('aria-disabled',String(!authoring.enabled));if(!authoring.enabled)button.title=authoring.reason;});
    root.querySelectorAll<HTMLElement>('[data-phase]').forEach(node=>{node.onclick=event=>selectPhase(node.dataset.phase,event);node.ondblclick=event=>{if(state.tool!=='select'||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||domain.selectionContext()?.id!==node.dataset.phase||domain.selectionContext()?.kind!=='phase')return;const registry=foundation()?.registry;if(!registry?.availability('scenarios.renameNode')?.enabled)return;event.preventDefault();event.stopPropagation();void Promise.resolve(registry.execute('scenarios.renameNode',{route:'scenario-phase-double-click'})).catch(error=>setStatus('error',String(error.message||error)));};node.oncontextmenu=event=>{event.preventDefault();event.stopPropagation();selectPhase(node.dataset.phase);foundation()?.spatialTools?.context?.(selectionProjection,event.clientX,event.clientY,{kind:'phase'});};});
  };
  const bind=(root:HTMLElement,projection:any,locale:ScenarioLocale)=>{
    const t=pickText(locale);
    root.querySelectorAll<HTMLElement>('[data-scenario-relations-toggle]').forEach(node=>node.onclick=()=>{relationshipsOpen=!relationshipsOpen;render();document.querySelector<HTMLElement>('[data-scenario-relations-trigger]')?.focus({preventScroll:true});});
    root.querySelectorAll<HTMLElement>('[data-view]').forEach(node=>node.onclick=()=>{state.view=node.dataset.view as any;render()});
    root.querySelectorAll<HTMLElement>('[data-menu]').forEach(node=>node.onclick=event=>{
      event.stopPropagation();
      const menuRoot=node.closest<HTMLElement>('.w03-palette')||root;
      const panel=menuRoot.querySelector(`[data-menu-panel="${node.dataset.menu}"]`) as HTMLElement|null;
      const open=panel?.hidden!==false;
      menuRoot.querySelectorAll<HTMLElement>('[data-menu-panel]').forEach(p=>{p.hidden=true});
      menuRoot.querySelectorAll<HTMLElement>('[data-menu]').forEach(b=>b.setAttribute('aria-expanded','false'));
      if(panel){panel.hidden=!open;node.setAttribute('aria-expanded',String(open))}
    });
    const authoring=availability('scenarios.author');currentViewAuthoring=authoring;
    root.querySelectorAll<HTMLButtonElement>('[data-tool]:not([data-tool="select"]),[data-add-to],[data-scenario-template]').forEach(button=>{button.disabled=!authoring.enabled;button.setAttribute('aria-disabled',String(!authoring.enabled));if(!authoring.enabled)button.title=authoring.reason;});
    const menuRoot=root.querySelector<HTMLElement>('.w03-palette')||root;
    bindTransientMenuLifecycle(menuRoot,{wrapper:'.w03-menuwrap',trigger:'[data-menu]',panel:'[data-menu-panel]',close:()=>closeMenus(menuRoot)});
    root.querySelectorAll<HTMLElement>('[data-tool]').forEach(node=>node.onclick=()=>{
      const tool=node.dataset.tool!;
      if(tool!=='select'&&availability('scenarios.author').enabled===false)return;
      if(tool==='select'){state.tool='select';state.endpoints=[];setStatus('accent',t.stTool.replace('{tool}',t.select));render();return}
      if(tool==='phase'){state.tool='select';addPhase();return}
      if(tool==='connect'){state.tool='connect';state.endpoints=[];setStatus('accent',t.stConnectArmed);render();return}
      state.tool=tool;
      addElement(tool,targetPhase(projection)?.id||null);
    });
    root.querySelectorAll<HTMLElement>('[data-action]').forEach(node=>node.onclick=()=>{closeMenus(root);action(node.dataset.action!)});
    root.querySelectorAll<HTMLElement>('[data-scenario-template]').forEach(node=>node.onclick=()=>{
      closeMenus(root);
      try{const receipt=bus.execute('scenarios.author',{op:'applyTemplate',templateId:node.dataset.scenarioTemplate,expectedVersion:domain.version});
        setStatus(receipt?.ok===false?'error':'ok',String(receipt?.ok===false?receipt.code:(locale==='ar'?'تم تطبيق القالب.':'Template structure created.')));
      }catch(error:any){setStatus('error',String(error?.message||error))}
      render();
    });
    bindViewNodes(root,authoring);
    root.querySelectorAll<HTMLElement>('[data-scenario-relationship]').forEach(node=>{
      const select=(event=null)=>{const id=node.dataset.scenarioRelationship,modifiers={toggle:!!(event?.ctrlKey||event?.metaKey),range:!!event?.shiftKey,union:!!(event?.ctrlKey||event?.metaKey),source:'scenario-relationship-control'};if(topology){topology.selectTyped({kind:'edge',id},modifiers);return;}const receipt=selectionKernel.selectTyped({kind:'edge',id},modifiers),refs=receipt.selectedRefs;contextEdge=refs.length===1&&refs[0].kind==='edge'?refs[0].id:null;const primary=receipt.selectedIds.at(-1);domain.select(primary?(primary.startsWith('phase:')?{kind:'phase',id:primary.slice(6)}:{kind:'element',id:primary}):null);state.facet=primary?'selection':'overview';state.facetItem=null;state.endpoints=[];renderSelectionOnly();root.querySelectorAll<HTMLElement>('[data-scenario-relationship]').forEach(button=>button.setAttribute('aria-pressed',String(refs.some(ref=>ref.kind==='edge'&&ref.id===button.dataset.scenarioRelationship))));foundation()?.spatialTools?.render?.(topology||selectionProjection);};
      node.onclick=select;
      node.oncontextmenu=event=>{event.preventDefault();event.stopPropagation();if(!scenarioRefs().some(ref=>ref.kind==='edge'&&ref.id===node.dataset.scenarioRelationship))select();foundation()?.spatialTools?.context?.(topology||selectionProjection,event.clientX,event.clientY,{kind:'edge'});};
      node.onkeydown=event=>{if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){event.preventDefault();event.stopPropagation();select();const box=node.getBoundingClientRect();foundation()?.spatialTools?.context?.(topology||selectionProjection,box.left,box.bottom,{kind:'edge'});}};
    });
    const board=root.querySelector<HTMLElement>('.w03-board');
    if(board){
      board.addEventListener('keydown',event=>{if(event.defaultPrevented||event.isComposing||!(event.ctrlKey||event.metaKey)||event.altKey||(event.target as Element|null)?.closest?.('input,textarea,select,[contenteditable=true],.xterm,[data-input-owner]'))return;const key=event.key.toLowerCase();if(!['z','y'].includes(key))return;const redo=key==='y'||event.shiftKey;if(!domain.removalHistoryAvailable(redo))return;event.preventDefault();event.stopImmediatePropagation();void Promise.resolve(bus.execute('scenarios.'+(redo?'redoRemoval':'undoRemoval'),{route:'scenario-removal-keyboard'})).catch(error=>setStatus('error',String(error.message||error)));},true);
      board.addEventListener('copy',event=>captureScenarioClipboard(event,'copy'));
      board.addEventListener('cut',event=>captureScenarioClipboard(event,'cut'));
      board.addEventListener('paste',pasteScenarioClipboard);
      board.addEventListener('keydown',event=>{if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||state.tool!=='select'||!['Delete','Backspace'].includes(event.key)||(event.target as Element|null)?.closest?.('input,textarea,select,[contenteditable=true],.xterm,[data-input-owner]'))return;const registry=foundation()?.registry;if(!registry?.availability('scenarios.removeSelection')?.enabled)return;event.preventDefault();event.stopPropagation();void Promise.resolve(registry.execute('scenarios.removeSelection',{route:'scenario-keyboard'})).catch(error=>setStatus('error',String(error.message||error)));});
      const item=(id:string)=>{for(const phase of domain.definition.phases){const index=phase.elements.findIndex(e=>e.id===id);if(index>=0)return {phase,index,element:phase.elements[index]};}return null;};
      semanticPointer=SpatialInteractionKernel.bindSemanticDrop({root:board,
        token:()=>JSON.stringify([domain.definition.id,domain.version,domain.lifecycle,!!domain.pendingPublication,!!domain.publicationPending,composition.shared.spatialRelation.version,state.view,state.tool]),
        source:event=>{const node=(event.target as Element).closest<HTMLElement>('[data-node]'),id=node?.dataset.node;if(!id||!item(id)||topology?.space||availability('scenarios.author').enabled===false)return null;if(state.tool!=='connect'&&state.view==='topology')return null;return {id,kind:state.tool==='connect'?'relation':'slot',version:domain.version,relationVersion:composition.shared.spatialRelation.version};},
        project:(source,event)=>{
          const hit=document.elementFromPoint(event.clientX,event.clientY),ar=activeLocale()==='ar';if(!hit||!board.contains(hit))return {ok:false,label:ar?'اختر موضعًا داخل هذا السيناريو':'Choose a destination in this scenario'};const node=hit.closest<HTMLElement>('[data-node]'),targetId=node?.dataset.node,target=targetId?item(targetId):null;
          if(source.kind==='relation'){
            const adapter=composition.shared.spatialRelation,check=adapter.connectionAvailability([source.id,targetId],'author');let reason=check.reason||'';
            if(check.enabled){try{adapter.validate({source:source.id,target:targetId,type:'connects',direction:'directed',expectedVersion:source.relationVersion});}catch(error){reason=String(error.message||error);}}
            return {ok:check.enabled&&!reason,element:node,source:source.id,target:targetId,label:check.enabled&&!reason?(ar?'ربط ':'Connect ')+source.id+' → '+targetId:reason||(ar?'اختر عنصرًا آخر للربط':'Choose another endpoint')};
          }
          const carrier=hit.closest('[data-phase-slots],[data-phase-header],[data-phase],[data-phase-row],[data-phase-col]'),phaseId=target?.phase.id||carrier?.getAttribute('data-phase-slots')||carrier?.getAttribute('data-phase-header')||carrier?.getAttribute('data-phase')||carrier?.getAttribute('data-phase-row')||carrier?.getAttribute('data-phase-col'),phase=domain.definition.phases.find(p=>p.id===phaseId);
          if(!phase)return {ok:false,label:ar?'اختر موضعًا في مرحلة':'Choose a phase slot'};
          const rtl=getComputedStyle(board).direction==='rtl',horizontal=state.view!=='canvas';
          const slot=target?node:board.querySelector('[data-phase-slots="'+CSS.escape(phase.id)+'"]')||carrier;
          const candidates=phase.elements.map((member,i)=>{const element=board.querySelector('[data-node="'+CSS.escape(member.id)+'"]');if(!element)return null;return {element,i};}).filter(Boolean);
          const boundary=(element,after)=>{const r=element.getBoundingClientRect();if(horizontal){const x=(after!==rtl)?r.right:r.left;return {left:x-1.5,top:r.top,width:3,height:r.height,bottom:r.bottom};}return {left:r.left,top:after?r.bottom:r.top,width:r.width,height:0,bottom:after?r.bottom:r.top};};
          let index=0,position='into',element=slot,indicatorOrientation='horizontal',indicatorPlacement='gap',indicatorRect=null;
          if(phase.elements.length){
            let choice=null;
            if(target){const r=node.getBoundingClientRect(),after=horizontal?(rtl?event.clientX<r.left+r.width/2:event.clientX>r.left+r.width/2):event.clientY>r.top+r.height/2;choice={element:node,i:target.index,after};}
            else{for(const candidate of candidates)for(const after of [false,true]){const rect=boundary(candidate.element,after),dx=event.clientX-Math.max(rect.left,Math.min(event.clientX,rect.left+rect.width)),dy=event.clientY-Math.max(rect.top,Math.min(event.clientY,rect.bottom)),distance=dx*dx+dy*dy;if(!choice||distance<choice.distance)choice={...candidate,after,distance};}}
            if(!choice)return {ok:false,label:'PHASE_INSERTION_BOUNDARY_NOT_RENDERED'};
            index=choice.i+(choice.after?1:0);position=choice.after?'after':'before';element=choice.element;indicatorOrientation=horizontal?'vertical':'horizontal';indicatorPlacement='gap';indicatorRect=()=>boundary(choice.element,choice.after);
          }else if(!slot)return {ok:false,label:'EMPTY_PHASE_TARGET_NOT_RENDERED'};
          const from=item(source.id);if(!from)return {ok:false,label:'UNKNOWN_SCENARIO_ELEMENT'};if(from.phase.id===phase.id&&from.index<index)index--;
          return {ok:true,element,phaseId:phase.id,index,position,slot:position,key:JSON.stringify([phase.id,index,position]),strictPreview:true,indicatorOrientation,indicatorPlacement,indicatorRect,label:(ar?'نقل ':'Move ')+source.id+' → '+phase.id+' · '+position+' · '+(ar?'الموضع ':'slot ')+(index+1)};
        },
        commit:(source,target)=>{if(source.kind==='relation')composition.shared.spatialRelation.commit({source:source.id,target:target.target,type:'connects',direction:'directed',expectedVersion:source.relationVersion});else bus.execute('scenarios.author',{op:'moveElement',phaseId:item(source.id)?.phase.id,elementId:source.id,targetPhaseId:target.phaseId,toIndex:target.index,expectedVersion:source.version,route:'scenario-'+state.view+'-pointer-slot'});state.endpoints=[];render();},
        status:message=>{setStatus('error',message);const output=host.querySelector('[data-scenario-pointer-status]')||document.createElement('p');output.setAttribute('data-scenario-pointer-status','true');output.setAttribute('role','status');output.textContent=message;if(!output.isConnected)board.append(output);}
      });
    }
    if(board&&state.view!=='topology'){
      let suppressBackgroundClick=false;
      collectionMarquee=new CollectionMarqueeInteractionBridge({root:board,scrollRoot:board.querySelector<HTMLElement>('.w03-viewpanel'),clipToRoot:true,
        rows:()=>[...board.querySelectorAll<HTMLElement>('[data-node]')],rowId:row=>row.dataset.node!,readSelection:()=>selectionKernel.selected,
        safeTarget:target=>state.tool==='select'&&!target.closest('[data-node],[data-phase],[data-phase-gate]'),
        onStart:()=>{marqueeReceipt=selectionKernel.receipt('scenario-marquee-start');},
        writeSelection:ids=>{selectionKernel.replace(ids,{source:'scenario-marquee-preview',anchor:false,focus:false});board.querySelectorAll<HTMLElement>('[data-node]').forEach(node=>node.setAttribute('aria-pressed',String(selectionKernel.selected.has(node.dataset.node))));},
        onFinish:cancelled=>{suppressBackgroundClick=true;setTimeout(()=>{suppressBackgroundClick=false;},0);if(cancelled&&marqueeReceipt)selectionKernel.restoreTransientReceipt(marqueeReceipt,{source:'scenario-marquee-cancel'});contextEdge=null;selectionProjection.callbacks.select([...selectionKernel.selected]);renderSelectionOnly();marqueeReceipt=null;},owner:'ScenarioCollectionMarqueeBridge'});
      const openBackground=(x:number,y:number)=>{contextEdge=null;selectionKernel.replace([]);domain.select(null);state.facet='overview';state.facetItem=null;state.endpoints=[];renderSelectionOnly();foundation()?.spatialTools?.context?.(selectionProjection,x,y,{kind:'workspace'});};
      board.onclick=event=>{if(suppressBackgroundClick||event.defaultPrevented||state.tool!=='select'||!(event.target instanceof Element)||!event.target.closest('.w03-viewpanel')||event.target.closest('[data-node],[data-phase],[data-scenario-relationship],[data-spatial-selection-tools],button,input,textarea,select,a,[contenteditable=true],[data-phase-gate]'))return;contextEdge=null;selectionKernel.replace([]);domain.select(null);state.facet='overview';state.facetItem=null;state.endpoints=[];renderSelectionOnly();};
      board.oncontextmenu=event=>{if((event.target as Element).closest('[data-node],[data-phase],[data-scenario-relationship],[data-spatial-selection-tools]'))return;event.preventDefault();openBackground(event.clientX,event.clientY);};
      board.onkeydown=event=>{if(event.target===board&&(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')){event.preventDefault();const box=board.getBoundingClientRect();openBackground(box.left+8,box.top+8);}};
    }
    root.querySelectorAll<HTMLElement>('[data-phase]').forEach(node=>node.onclick=event=>selectPhase(node.dataset.phase!,event));

    bindStructureControls();
  };

  const bindStructureControls=()=>{
    const structure=document.querySelector('[data-scenario-structure]');
    structure?.querySelectorAll<HTMLElement>('button[data-group],button[data-facet],button[data-phase],button[data-element]').forEach(node=>node.onclick=event=>{
      const group=node.dataset.group;
      if(group){if(state.collapsed.has(group))state.collapsed.delete(group);else state.collapsed.add(group)}
      if(node.dataset.facetItem){state.facetItem=node.dataset.facetItem;state.facet=node.dataset.facet||state.facet}
      else if(node.dataset.facet&&!node.dataset.element&&!node.dataset.phase){state.facet=node.dataset.facet;state.facetItem=null}
      if(node.dataset.phase)return selectPhase(node.dataset.phase,event);
      if(node.dataset.element)return selectElement(node.dataset.element,event);
      render();
    });
  };

  const closeMenus=(root:HTMLElement)=>{
    root.querySelectorAll<HTMLElement>('[data-menu-panel]').forEach(p=>p.hidden=true);
    root.querySelectorAll<HTMLElement>('[data-menu]').forEach(b=>b.setAttribute('aria-expanded','false'));
  };

  if(!documentBound){
    documentBound=true;
    document.addEventListener('click',event=>{
      if(!(event.target as Element)?.closest?.('.w03-menuwrap'))closeMenus(host as HTMLElement);
    });
  }

  let retries=0;
  const boot=()=>{
    if(!foundation()?.workspace){if(++retries<50){setTimeout(boot,40)}else{render()}return}
    if(installShell())render();else if(++retries<50)setTimeout(boot,40);
  };
  render();
  setTimeout(boot,0);
  return {host,refresh:render,spatial:()=>topology,selectionView:()=>topology||selectionProjection,owner:'ScenarioTimelineIdentity'};
}
