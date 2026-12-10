import type {CommandRegistry} from '../../foundation/models.js';
import type {WorkspaceFoundation} from '../../foundation/workspace.js';
import type {TodayProjectionDomainAdapter} from '../../adapters/today/domain.js';
import {TODAY_PROJECTION_OWNER,TODAY_PROJECTION_KINDS} from '../../adapters/today/domain.js';
import {renderTodayOrchestrationProjection} from './presentation.js';
const commandField=(payload:unknown,key:'itemId'|'version'|'value')=>payload&&typeof payload==='object'&&key in payload?payload[key]:undefined;
const hasCommand=(registry,id)=>registry?.commands instanceof Map&&registry.commands.has(id);
const register=(registry,id,label,run,available:(payload?:unknown)=>unknown=()=>true)=>{if(!hasCommand(registry,id))registry.register(id,TODAY_PROJECTION_OWNER,label,run,available);return id;};

/**
 * The Today adapter whose presentation is currently mounted (CBF-002 repair).
 *
 * The semantic bus registers each `today.*` command exactly once —
 * `SemanticCommandBus.registerCommand` rejects `DUPLICATE_COMMAND_OWNER` — so the registered
 * closure is created by the FIRST Today composition and permanently captures that composition's
 * adapter. The shared shell re-mounts Today with a fresh adapter on every Back/Forward restore
 * (`main.ts#handleShellNavigate` -> `mountM0ControllerComposition({consumer:'today'})`), and that
 * mount re-renders the stage from the NEW adapter. With a captured (first-mount) closure,
 * `today.filter` kept mutating the orphaned adapter while the rendered projection never moved:
 * the route came back, the semantic context silently did not — the measured CBF-002 defect
 * (`tools/w01-cbf-probe.mjs`, observation 05-07: `today.filter` receipts are emitted, the DOM
 * pressed state never moves).
 *
 * Resolving the target at call time keeps ONE command owner and ONE registration (no competing
 * bus, no duplicate mechanics) while guaranteeing a command always drives the adapter the stage
 * is actually rendering.
 */
// Command buses can coexist (unit hosts, detached surfaces, independent workspace trees).
// Bind the current adapter to its *own* registry so one instance cannot drive another.
const mountedAdapters=new WeakMap<object,TodayProjectionDomainAdapter>();
const mountedResumeHandoffs=new WeakMap<object,(itemId:unknown)=>Promise<unknown>|unknown>();
let lastMountedAdapter:TodayProjectionDomainAdapter|null=null;
/** Active binding for a specific command registry; no global command cross-talk. */
export function currentTodayAdapter(registry?:object){return registry?mountedAdapters.get(registry)||null:lastMountedAdapter;}
/** Local-calendar rollover only. Never infer data freshness from the clock alone. */
export function todayLocalDayKey(now:Date=new Date()){
  if(!Number.isFinite(now?.getTime?.()))return null;
  const two=(v:number)=>String(v).padStart(2,'0');
  return `${now.getFullYear()}-${two(now.getMonth()+1)}-${two(now.getDate())}`;
}
const mountedDayWatchers=new WeakMap<HTMLElement,()=>void>();

/** Thin semantic-command binding over read-side Today projection truth. */
export function bindTodaySurface({commands,adapter,workspace=null,resumeHandoff=null}:{commands?:CommandRegistry;adapter?:TodayProjectionDomainAdapter;workspace?:WorkspaceFoundation|null;resumeHandoff?:((itemId:unknown)=>Promise<unknown>|unknown)|null}={}){
  if(!commands||!adapter)throw Error('TODAY_SURFACE_BINDING_REQUIRED');
  mountedAdapters.set(commands,adapter);
  if(resumeHandoff)mountedResumeHandoffs.set(commands,resumeHandoff);else mountedResumeHandoffs.delete(commands);
  lastMountedAdapter=adapter;
  const active=()=>mountedAdapters.get(commands)||adapter;
  const ids=[
    register(commands,'today.resume','Resume projected work',payload=>mountedResumeHandoffs.get(commands)?.(commandField(payload,'itemId'))??active().resume(commandField(payload,'itemId')),payload=>active().canResume(commandField(payload,'itemId'))),
    register(commands,'today.refresh','Refresh Today projection',()=>active().refreshAsync()),
    register(commands,'today.select','Select observed Today context',payload=>active().selectItem(commandField(payload,'itemId'))),
    register(commands,'today.filter','Filter Today projection',payload=>{
      try{return {ok:true,filter:active().setFilter(payload.value),projection:active().project(),mutated:false};}
      catch(error){return {ok:false,status:String(error?.message||error),mutated:false};}
    },payload=>{const value=String(commandField(payload,'value')||'ALL').toUpperCase();return value==='ALL'||TODAY_PROJECTION_KINDS.includes(value)||'Choose a recognized Today projection kind';}),
    register(commands,'today.why','Explain recommendation source',payload=>active().why(commandField(payload,'itemId'),commandField(payload,'version')),payload=>active().canExplain(commandField(payload,'itemId'),commandField(payload,'version')))
  ];
  const projection=adapter.project();
  // AVAILABLE_DATA and AVAILABLE_EMPTY are already shown in Today’s inline
  // projection readout. Repeating them in the fixed global status overlay can
  // cover the bottom of the recent-context list on short viewports.
  if(!['AVAILABLE_DATA','AVAILABLE_EMPTY'].includes(projection.state))workspace?.status?.(`Today · ${projection.state}`);
  return {
    surface:'today',owner:adapter.owner,commands:ids,projection,
    presentationOwner:'TodayOrchestrationPresentation',sharedWorkspaceOwner:'WorkspaceFoundation',canonicalWrites:false,
    providerBoundary:'CENTRAL_REAL_PROVIDER_COMPOSITION_REQUIRED',masteryAuthority:'W04_OWNED',recommendationAuthority:'SOURCE_BACKED_ONLY'
  };
}

/**
 * Candidate presentation composer. Central route wiring is intentionally not owned by Stage-A S07;
 * Coverage/Global Convergence may call this function after binding the real provider composition.
 */
export function composeTodayOrchestrationPresentation({host,commands,adapter,workspace=null,lang=null,resumeHandoff=null}:{host?:HTMLElement;commands?:CommandRegistry;adapter?:TodayProjectionDomainAdapter;workspace?:WorkspaceFoundation|null;lang?:string|null;resumeHandoff?:((itemId:unknown)=>Promise<unknown>|unknown)|null}={}){
  if(!host||!commands||!adapter)throw Error('TODAY_COMPOSITION_BINDING_REQUIRED');
  const binding=bindTodaySurface({commands,adapter,workspace,resumeHandoff});
  const focusKey=invoker=>invoker?{id:invoker.id||'',action:invoker.dataset?.todayAction||'',filter:invoker.dataset?.filter||'',itemId:invoker.dataset?.itemId||''}:null;
  const restoreFocus=key=>{
    if(!key)return;
    const candidates=[...host.querySelectorAll<HTMLElement>('[data-today-action]')];
    // IDs can contain CSS metacharacters. Search the existing candidate set instead
    // of interpolating an untrusted ID into a CSS selector.
    const target=(key.id&&candidates.find(node=>node.id===key.id))||candidates.find(node=>node.dataset.todayAction===key.action&&(node.dataset.filter||'')===key.filter&&(node.dataset.itemId||'')===key.itemId);
    target?.focus?.({preventScroll:true});
  };
  const render=(restore=null)=>{
    const presentation=renderTodayOrchestrationProjection({
      host,projection:adapter.lastProjection||adapter.project(),adapter,lang,
      onAction:async({action,itemId,version,filter,invoker})=>{
        const invokerFocus=focusKey(invoker);
        let result=null;if(itemId)adapter.selectItem(itemId);
        if(action==='resume')result=await commands.execute('today.resume',{itemId,route:'today-orchestration',invoker});
        else if(action==='refresh')result=await commands.execute('today.refresh',{route:'today-orchestration',invoker});
        else if(action==='filter')result=await commands.execute('today.filter',{value:filter,route:'today-orchestration',invoker});
        else if(action==='select')result=await commands.execute('today.select',{itemId,route:'today-orchestration',invoker});
        else if(action==='why')result=await commands.execute('today.why',{itemId,version,route:'today-orchestration',invoker});
        // refreshAsync already committed the exact observations. Do not re-read them
        // immediately or overwrite the async result with a second provider snapshot.
        if(['select','why','resume'].includes(action))adapter.project(adapter.lastProjection?.sources||null);
        else if(action!=='refresh'&&action!=='filter')adapter.project();
        if(host.isConnected)render(invokerFocus);
        return result;
      }
    });
    restoreFocus(restore);
    return presentation;
  };
  // No polling and no synthetic date-based data: re-observe real providers only when
  // the user returns to a mounted Today page after a *local calendar day* change.
  mountedDayWatchers.get(host)?.();
  let dayKey=todayLocalDayKey();
  let dayRefresh:Promise<unknown>|null=null;
  const observeRollover=()=>{
    if(!host.isConnected||document.visibilityState==='hidden')return;
    const next=todayLocalDayKey();
    if(!next||next===dayKey||dayRefresh)return;
    dayKey=next;
    dayRefresh=Promise.resolve().then(()=>commands.execute('today.refresh',{route:'today-orchestration',trigger:'LOCAL_DAY_ROLLOVER'}))
      .then(()=>{if(host.isConnected)render();})
      .catch(()=>{if(host.isConnected)render();})
      .finally(()=>{dayRefresh=null;});
  };
  document.addEventListener('visibilitychange',observeRollover);
  window.addEventListener('focus',observeRollover);
  const dispose=()=>{document.removeEventListener('visibilitychange',observeRollover);window.removeEventListener('focus',observeRollover);if(mountedDayWatchers.get(host)===dispose)mountedDayWatchers.delete(host);};
  mountedDayWatchers.set(host,dispose);
  const presentation=render();
  return {binding,presentation,render,dispose,owner:'TodayOrchestrationPresentation',canonicalWrites:false};
}
