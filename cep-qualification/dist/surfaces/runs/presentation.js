/**
 * W03-RUNS presentation orchestrator.
 *
 * Composes the Run operations workspace: lifecycle action bar, run identity strip, the
 * operational telemetry workbench (or preparation / timeline / topology projections), the
 * terminal deep-work tray and the runtime-truth status line — plus the shell LEFT "Run
 * Structure" and RIGHT context regions when a workspace handle is supplied.
 *
 * Composition, hierarchy, density and emphasis are surface-specific; only mechanics (command
 * bus, panes, terminal host) are shared. Nothing here fabricates run, terminal or persistence
 * success — unavailable platform capability is reported as UNVERIFIED_PLATFORM_GATE.
 */
import {RUNS_STYLE} from './styles.js';
import {runsT,runsLocale} from './i18n.js';
import {esc,ltr,pill,icon,stateTone} from './util.js';
import {renderView} from './views.js';
import {runsLeftRegion,runsRightRegion} from './regions.js';

const MODES=[['operations','operations'],['preflight','preflight'],['timeline','timeline'],['topology','topology']];
const MODE_DEFAULT_VIEW={operations:'telemetry',preflight:'preflight',timeline:'timeline',topology:'devices'};
const VIEW_MODE={telemetry:'operations',tasks:'operations',events:'operations',observations:'operations',artifacts:'operations',overview:'operations',preflight:'preflight',timeline:'timeline',devices:'topology'};
const mounts=new WeakMap();
let activeController=null;
let delegated=false;
const mintUiInvocation=()=>{if(typeof globalThis.crypto?.randomUUID==='function')return globalThis.crypto.randomUUID();if(typeof globalThis.crypto?.getRandomValues!=='function')throw Error('RUN_UI_SECURE_RANDOM_UNAVAILABLE');const b=new Uint8Array(16);globalThis.crypto.getRandomValues(b);return [...b].map(v=>v.toString(16).padStart(2,'0')).join('')};

const ensureStyle=doc=>{
  if(doc.getElementById('runs-local-style'))return;
  const holder=doc.createElement('div');holder.innerHTML=RUNS_STYLE;
  const node=holder.firstElementChild;if(node){node.id='runs-local-style';doc.head.appendChild(node)}
};

function collectPreserved(root){
  const box=root.__runsPreserved||(root.__runsPreserved={});
  if(!box.spatial){box.heading=root.querySelector('.domain-heading');box.spatial=root.querySelector('#spatialHost');box.domainView=root.querySelector('#domainView');box.terminal=root.querySelector('#operationalHost')}
  return box;
}
function detachPreserved(root){
  const box=collectPreserved(root);
  for(const node of [box.heading,box.spatial,box.domainView,box.terminal])if(node&&node.parentNode===root)root.removeChild(node);
  return box;
}
function restorePreserved(root,box,terminalTray){
  for(const node of [box.heading,box.spatial,box.domainView]){
    if(!node)continue;
    node.style.display='none';node.setAttribute('aria-hidden','true');node.inert=true;node.hidden=true;
    if(node.parentNode!==root)root.appendChild(node);
  }
  if(box.terminal){
    if(terminalTray&&box.terminal.parentNode!==terminalTray)terminalTray.appendChild(box.terminal);
    else if(box.terminal.parentNode!==root)root.appendChild(box.terminal);
  }
}

export function renderRunsSurface(root,composition,{dir=null,locale=null,initialMode='operations',initialView=null,regions='shell',workspace=null}={}){
  if(!root||!composition)throw Error('RUNS_PRESENTATION_INPUT_REQUIRED');
  const domain=composition.domain;
  const prior=mounts.get(root);
  if(prior&&prior.composition===composition){prior.api.rebind({dir,locale,regions,workspace});prior.draw();return prior.api}
  ensureStyle(root.ownerDocument||document);

  let boundDir=dir,boundLocale=locale,boundRegions=regions,boundWorkspace=workspace;
  const state={
    mode:MODES.some(([id])=>id===initialMode)?initialMode:'operations',
    view:initialView||MODE_DEFAULT_VIEW[initialMode==='operations'?'operations':initialMode]||'telemetry',
    source:'ALL',highOnly:false,selectedId:null,detailTab:'timeline',query:'',highlight:false,overflow:false
  };
  let statusMessage='';
  let statusTone='';

  const dirOf=()=>{
    const doc=root.ownerDocument||document;
    if(boundDir)return boundDir;
    return doc.documentElement.dir||doc.body.dir||'ltr';
  };
  const localeOf=()=>boundLocale||runsLocale(root.ownerDocument||document);
  const avail=(id,payload={})=>{try{return composition.bus.availability(id,payload)}catch{return {enabled:false,reason:'Command unavailable',code:'ERROR'}}};
  let commandGeneration=0;
  const execute=(id,payload={})=>{
    const generation=++commandGeneration,selectedAtDispatch=state.selectedId;
    const finish=receipt=>{if(generation!==commandGeneration||selectedAtDispatch!==state.selectedId)return receipt;if(id==='OPEN_TERMINAL'&&receipt?.ok===true){const host=(globalThis       ).CEPFoundation?.operational;host?.render({focusInput:receipt.tab?.presentationId});}const ok=!!receipt&&receipt.ok!==false&&!receipt.error&&!receipt.code;statusTone=ok?'ok':'error';statusMessage=ok?`${id}: ${receipt.lifecycle||receipt.status||receipt.operation||(localeOf()==='ar'?'اكتملت العملية':'Operation completed')} · ${localeOf()==='ar'?'محاكاة داخلية':'Internal simulation'}${domain.runtime.storageState==='saving'?(localeOf()==='ar'?' · الحفظ قيد التحقق':' · save verification pending'):''}`:`${receipt?.code||id}: ${receipt?.reason||receipt?.error||'Command refused'}`;draw();return receipt;};
    try{const result=composition.bus.execute(id,payload);if(result?.then){statusMessage=localeOf()==='ar'?'جارٍ تنفيذ العملية':'Operation pending';statusTone='info';return Promise.resolve(result).then(finish,error=>finish({ok:false,code:error?.code||'COMMAND_FAILED',reason:error?.message||String(error)}));}return finish(result);}
    catch(error){return finish({ok:false,code:error?.code||'COMMAND_FAILED',reason:error?.message||String(error)});}
  };

  const actions=(w,t)=>{
    const lifecycle=w.run.lifecycle;
    const running=lifecycle==='RUNNING',paused=lifecycle==='PAUSED',active=running||paused;
    const start=avail('runs.start'),prepare=avail('runs.prepare');
    const disabledAttr=id=>{const availability=avail(id);return availability.enabled?'':`disabled title="${esc(availability.reason||'Action unavailable')}"`};
    const buttons=active
      ? [
          `<button class="runs-btn" type="button" data-command="${running?'runs.pause':'runs.resume'}" data-icon ${disabledAttr(running?'runs.pause':'runs.resume')}>${icon(running?'pause':'play',12)}${esc(running?t.actions.pause:t.actions.resume)}</button>`,
          `<button class="runs-btn" type="button" data-kind="danger" data-command="runs.stop" data-icon ${disabledAttr('runs.stop')}>${icon('stop',12)}${esc(t.actions.stop)}</button>`,
          `<button class="runs-btn" type="button" data-command="runs.captureSnapshot" data-icon ${disabledAttr('runs.captureSnapshot')}>${icon('camera',12)}${esc(t.actions.snapshot)}</button>`
        ]
      : [
          `<button class="runs-btn" type="button" data-kind="primary" data-command="runs.start" data-icon ${start.enabled?'':'disabled title="'+esc(start.reason||'')+'"'}>${icon('play',12)}${esc(t.actions.start)}</button>`,
          `<button class="runs-btn" type="button" data-command="runs.prepare" data-icon ${prepare.enabled?'':'disabled title="'+esc(prepare.reason||'')+'"'}>${icon('layers',12)}${esc(t.actions.prepare)}</button>`,
          `<button class="runs-btn" type="button" data-command="runs.preflight" data-icon>${icon('shield',12)}${esc(t.actions.preflight)}</button>`
        ];
    buttons.push(`<button class="runs-btn" type="button" data-overflow data-icon aria-haspopup="menu" aria-expanded="${state.overflow?'true':'false'}" aria-label="${esc(t.actions.more)}" title="${esc(t.actions.more)}"><span aria-hidden="true" style="font-size:16px;line-height:.8;letter-spacing:.06em">⋯</span></button>`);
    const overflow=`<div class="runs-menu" role="menu" ${state.overflow?'':'hidden'}>
      <button class="runs-menuitem" role="menuitem" type="button" data-view="preflight">${icon('shield',12)}${esc(t.actions.preflight)}</button>
      <button class="runs-menuitem" role="menuitem" type="button" data-command="runs.captureSnapshot" ${disabledAttr('runs.captureSnapshot')}>${icon('camera',12)}${esc(t.actions.snapshot)}</button>
      <button class="runs-menuitem" role="menuitem" type="button" data-command="runs.seal" ${disabledAttr('runs.seal')}>${icon('archive',12)}${esc(localeOf()==='ar'?'معاينة الختم':'Seal handoff preview')}</button>
      <button class="runs-menuitem" role="menuitem" type="button" data-command="view.recorded">${icon('eye',12)}${esc(localeOf()==='ar'?'عرض الحقيقة المسجّلة':'View recorded truth')}</button>
      <div class="runs-menuhint">${esc(t.right.platformNote)}</div></div>`;
    return `<div class="runs-actions">${buttons.join('')}${overflow}</div>`;
  };
  const tabBar=t=>`<div class="runs-tabs" role="tablist" aria-label="${esc(t.workspace)}">
    ${MODES.map(([id,key])=>`<button class="runs-tab" type="button" role="tab" data-runs-tab="${id}" aria-selected="${state.mode===id?'true':'false'}">${esc(t.tabs[key])}</button>`).join('')}</div>`;
  const statusLine=(w,t)=>`<div class="runs-status">
      ${pill(w.provider.connected?t.status.connected:t.status.disconnected,w.provider.connected?'success':'danger')}
      ${pill(t.status.truth,'info',true)}${pill(t.status.unverified,'warning',true)}
      <bdi dir="ltr" class="runs-mono">${esc(w.provider.id)} · epoch ${esc(w.provider.epoch)}</bdi>
      <span class="runs-spacer"></span>
      <span class="runs-statusmsg" data-tone="${statusTone}">${esc(statusMessage||t.readiness.noWrite)}</span>
    </div>`;

  const draw=()=>{
    const w=domain.workspace();
    const t=runsT(localeOf());
    const activeElement=root.contains((root.ownerDocument||document).activeElement)?(root.ownerDocument||document).activeElement:null;
    const focusKey=['data-command','data-runs-tab','data-overflow','data-view','data-detail-tab','data-select','data-event-filter'].find(key=>activeElement?.hasAttribute?.(key));
    const focusValue=focusKey?activeElement.getAttribute(focusKey):null;
    const preserved=detachPreserved(root);
    const rows=state.source==='ALL'?w.alerts:w.alerts.filter(a=>a.source===state.source);
    const filtered=state.highOnly?rows.filter(a=>a.sev==='High'):rows;
    const selected=w.alerts.find(a=>a.id===state.selectedId)||filtered[0]||w.alerts[0]||null;
    state.selectedId=selected?selected.id:null;
    const ctx={t,locale:localeOf(),state,selected,composition,avail,
      can:{start:avail('runs.start').enabled,startReason:avail('runs.start').reason||'',terminal:avail('OPEN_TERMINAL').enabled}};

    const shellRegions=boundRegions==='shell'&&boundWorkspace;
    if(shellRegions){
      try{
        boundWorkspace.region('LEFT',{html:runsLeftRegion(w,ctx,{heading:false}),label:t.structure.title});
        boundWorkspace.region('RIGHT',{html:runsRightRegion(w,ctx,{heading:false}),label:t.right.title});
      }catch(error){
        boundRegions='embedded';
        statusMessage=`Region binding unavailable: ${error?.message||error}; rendering embedded regions.`;
        statusTone='error';
      }
    }
    const embedded=boundRegions!=='shell'||!boundWorkspace;
    const rails=embedded?`<aside class="runs-rail" data-side="start" aria-label="${esc(t.nav.label)}">${runsLeftRegion(w,ctx)}</aside>`:'';
    const endRail=embedded?`<aside class="runs-rail" data-side="end" aria-label="${esc(t.workspace)}">${runsRightRegion(w,ctx)}</aside>`:'';

    root.setAttribute('data-runs-root','1');
    root.setAttribute('dir',dirOf());
    root.setAttribute('aria-label',t.workspace);
    root.innerHTML=`<section class="runs-workspace" dir="${dirOf()}">
      <div class="runs-bar">${tabBar(t)}${actions(w,t)}</div>
      <div class="runs-body">${rails}<div class="runs-pane" data-runs-center tabindex="-1" style="min-width:0">${renderView(state.view,w,ctx)}</div>${endRail}</div>
      <div class="runs-terminal" data-runs-terminal>
        <div class="runs-terminalbar"><span class="runs-terminallabel">${icon('terminal',13)}${esc(t.status.terminal)}</span>
          <span class="runs-terminalhint">${esc(w.openSessions().some(session=>session.attached)?t.status.terminalBound:t.status.terminalIdle)}</span>
          <button class="runs-chipbtn" type="button" data-view="devices">${icon('box',11)}${esc(t.structure.devices)}</button></div>
      </div>
      ${statusLine(w,t)}
    </section>`;
    restorePreserved(root,preserved,root.querySelector('[data-runs-terminal]'));
    wire();
    if(focusKey){const eligible=[...root.querySelectorAll(`[${focusKey}]`)];const replacement=eligible.find(el=>el.getAttribute(focusKey)===focusValue&&!el.disabled);replacement?.focus({preventScroll:true});}
  };

  const rerender=()=>{
    const doc=root.ownerDocument||document;
    const active=doc.activeElement;
    const hadFilter=active&&active.matches&&active.matches('[data-event-filter]');
    const caret=hadFilter?active.selectionStart:null;
    draw();
    if(hadFilter){const next=root.querySelector('[data-event-filter]');if(next){next.focus();try{next.setSelectionRange(caret,caret)}catch{}}}
  };

  const setSelection=id=>{state.selectedId=id;state.detailTab='timeline'};
  const exportEvents=w=>{
    const doc=root.ownerDocument||document;
    const t=runsT(localeOf());
    const rows=(state.source==='ALL'?w.events:w.events.filter(e=>e.source===state.source));
    try{
      const header=['sequence','time_utc','source','event_type','details','actor'];
      const csv=[header.join(',')].concat(rows.map(e=>[e.seq,e.time,e.source,e.type,e.detail,e.actor].map(v=>`"${String(v).replace(/"/g,'""')}"`).join(','))).join('\n');
      const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
      const url=URL.createObjectURL(blob);const a=doc.createElement('a');
      a.href=url;a.download=`${w.identity.runId}-observed-events.csv`;doc.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
      statusMessage=t.detail.exported(rows.length);statusTone='ok';
    }catch(error){statusMessage=t.detail.exportFail;statusTone='error'}
  };

  const controller={
    composition,state,draw,
    handleClick:el=>{
      const w=composition.domain.workspace(),t=runsT(localeOf());
      if(el.dataset.runsTab){state.mode=el.dataset.runsTab;state.view=MODE_DEFAULT_VIEW[state.mode];state.overflow=false;draw();return}
      if(el.dataset.view){state.view=el.dataset.view;state.mode=VIEW_MODE[state.view]||state.mode;state.overflow=false;draw();return}
      if(el.hasAttribute('data-overflow')){state.overflow=!state.overflow;draw();return}
      if(el.dataset.source){state.source=el.dataset.source;state.selectedId=null;draw();return}
      if(el.dataset.select){setSelection(el.dataset.select);draw();return}
      if(el.dataset.detailTab){state.detailTab=el.dataset.detailTab;draw();return}
      if(el.hasAttribute('data-highlight')){state.highlight=!state.highlight;draw();return}
      if(el.hasAttribute('data-filter-high')){state.highOnly=!state.highOnly;state.selectedId=null;draw();return}
      if(el.hasAttribute('data-refresh')){statusMessage=`${t.alerts.refresh} · ${w.counts.alerts}/${w.counts.events} observed · ${w.provider.id}`;statusTone='ok';draw();return}
      if(el.hasAttribute('data-export')){exportEvents(w);draw();return}
      if(el.dataset.command){
        const payload                                        ={};if(el.dataset.device)payload.deviceId=el.dataset.device;
        if(['runs.pause','runs.resume','runs.stop','runs.start'].includes(el.dataset.command))payload.invocationId=`ui-${el.dataset.command}-${mintUiInvocation()}`;
        execute(el.dataset.command,payload);
        if(el.dataset.command==='runs.preflight'){state.mode='preflight';state.view='preflight'}
        draw();boundWorkspace?.refreshToolbar?.();return;
      }
    },
    handleDeviceOpen:deviceId=>{const receipt=execute('OPEN_TERMINAL',{deviceId});draw();return receipt;},
    handleInput:event=>{state.query=event.target.value;if(!event.isComposing)rerender()},
    handleCompositionEnd:event=>{state.query=event.target.value;rerender()},
    handleKeydown:event=>{
      if(!event.isComposing&&event.key==='Enter'&&event.target instanceof HTMLElement&&event.target.matches('tr[data-runs-device]')){event.preventDefault();execute('OPEN_TERMINAL',{deviceId:event.target.dataset.runsDevice});draw();return;}
      if(event.key==='Escape'&&state.overflow){state.overflow=false;draw();return}
      if((event.key==='Enter'||event.key===' ')&&event.target instanceof HTMLElement&&event.target.matches('tr[data-select]')){event.preventDefault();setSelection(event.target.dataset.select);draw()}
    },
    api:{
      refresh:draw,
      focus:()=>root.querySelector('[data-runs-center]')?.focus(),
      state:()=>({mode:state.mode,view:state.view,selectedId:state.selectedId,locale:localeOf(),dir:dirOf()}),
      setMode:value=>{if(MODES.some(([id])=>id===value)){state.mode=value;state.view=MODE_DEFAULT_VIEW[value];draw()}},
      setView:value=>{state.view=value;state.mode=VIEW_MODE[value]||state.mode;draw()},
      mode:()=>state.mode,
      rebind:patch=>{if(!patch)return;if('dir' in patch)boundDir=patch.dir;if('locale' in patch)boundLocale=patch.locale;if('regions' in patch)boundRegions=patch.regions||'shell';if('workspace' in patch)boundWorkspace=patch.workspace||null},
      execute
    }
  };
  mounts.set(root,controller);activeController=controller;

  // One document-level listener routes through the clicked Runs root, never through the
  // last mounted workspace's state. Region projections may use the active shell controller.
  function wire(){
    if(delegated)return;
    delegated=true;
    const closest=target=>target?.closest?.('[data-view],[data-source],[data-select],[data-detail-tab],[data-command],[data-highlight],[data-export],[data-refresh],[data-filter-high],[data-runs-tab],[data-overflow]');
    const targetController=target=>mounts.get(target?.closest?.('[data-runs-root]'))||target?.closest?.('[data-runs-region]')&&activeController||null;
    document.addEventListener('dblclick',event=>{const row=(event.target               )?.closest?.             ('[data-runs-device]');if(row&&!((event.target               )?.closest?.('button')))targetController(event.target)?.handleDeviceOpen(row.dataset.runsDevice);});
    document.addEventListener('click',event=>{
      const el=closest(event.target);if(!el||el.disabled)return;
      const ctl=targetController(el);if(ctl)ctl.handleClick(el);
    },false);
    document.addEventListener('input',event=>{
      if(!(event.target instanceof HTMLInputElement)||!event.target.matches('[data-event-filter]'))return;
      targetController(event.target)?.handleInput(event);
    },false);
    document.addEventListener('compositionend',event=>{
      if(event.target instanceof HTMLInputElement&&event.target.matches('[data-event-filter]'))targetController(event.target)?.handleCompositionEnd(event);
    },false);
    document.addEventListener('keydown',event=>{
      targetController(event.target)?.handleKeydown(event);
    },false);
  }
  draw();
  return controller.api;
}
