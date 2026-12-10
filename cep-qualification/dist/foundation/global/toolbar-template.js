import {workspaceVisibility,readWorkspaceView} from './preferences/workspace-view.js';
export const TOOLBAR_TEMPLATE_OWNER = 'ReusableToolbarTemplateOwner';

export const TOOLBAR_TEMPLATE_CONTRACT = Object.freeze({
  id: TOOLBAR_TEMPLATE_OWNER,
  version: '1.0.0',
  layer: 'GLOBAL FOUNDATION',
  donorComponent: 'EditorToolbar',
  selector: '[data-component="EditorToolbar"]',
  semantics: Object.freeze({
    domainCommands: 'DESCRIPTORS_ONLY',
    saveTruth: 'CALLER_SUPPLIED_NO_PERSISTENCE_CLAIM',
    historyTruth: 'CALLER_SUPPLIED_AVAILABILITY',
    layout: 'DONOR_GRADE_STABLE_SLOT_GRAMMAR'
  })
});

export function saveStatusPresentation(input                                = {}) {
  return Object.freeze({
    state: String(input.state || 'clean'),
    label: String(input.label || input.state || '')
  });
}

export function historyActionPresentation(input                                                                                                                 = {}) {
  const enabled = Boolean(input.enabled);
  const fallback = String(input.fallbackLabel || '');
  const shortcut = String(input.shortcut || '');
  const reason = String(input.reason || '');
  const disabledFallback = String(input.disabledFallback || fallback);
  return Object.freeze({
    enabled,
    disabled: !enabled,
    availabilityCode: String(input.code || ''),
    title: enabled && shortcut ? `${fallback} — ${shortcut}` : (reason || disabledFallback)
  });
}

export function projectToolbarModeState(root, input                        = {}) {
  const mode = String(input.mode || 'read');
  if (!['read', 'edit'].includes(mode)) throw Error('INVALID_TOOLBAR_MODE_PROJECTION');
  let projected = false;
  root?.querySelectorAll?.('[data-action="set-mode"]').forEach(button => {
    const active = button.dataset.value === mode;
    button.setAttribute('aria-pressed', String(active));
    button.classList.toggle('active', active);
    button.dataset.presentationOwner = TOOLBAR_TEMPLATE_OWNER;
    projected = true;
  });
  const toolbar = root?.querySelector?.('[data-component="EditorToolbar"]');
  if (toolbar) toolbar.dataset.presentationOwner = TOOLBAR_TEMPLATE_OWNER;
  return Object.freeze({ owner: TOOLBAR_TEMPLATE_OWNER, projected, mode });
}

export function projectSaveStatus(root, input = {}) {
  const presentation = saveStatusPresentation(input);
  const status = root?.querySelector?.('#saveStatus');
  if (!status) return Object.freeze({ owner: TOOLBAR_TEMPLATE_OWNER, projected: false, ...presentation });
  status.dataset.state = presentation.state;
  status.dataset.presentationOwner = TOOLBAR_TEMPLATE_OWNER;
  const label = status.querySelector('.label');
  if (label) label.textContent = presentation.label;
  const toolbar = status.closest('[data-component="EditorToolbar"]');
  if (toolbar) toolbar.dataset.presentationOwner = TOOLBAR_TEMPLATE_OWNER;
  return Object.freeze({ owner: TOOLBAR_TEMPLATE_OWNER, projected: true, ...presentation });
}

function projectHistoryButton(button, input) {
  if (!button) return false;
  const presentation = historyActionPresentation(input);
  button.disabled = presentation.disabled;
  button.dataset.availabilityCode = presentation.availabilityCode;
  button.dataset.presentationOwner = TOOLBAR_TEMPLATE_OWNER;
  button.title = presentation.title;
  return true;
}

export function projectToolbarHistoryState(root, input                                                                                                              = {}) {
  const undo = projectHistoryButton(root?.querySelector?.('[data-action="undo"]'), {
    enabled: input.undo?.enabled,
    code: input.undo?.code,
    reason: input.undo?.reason,
    fallbackLabel: globalThis.document?.documentElement?.lang === 'en' ? 'Undo' : 'تراجع',
    disabledFallback: globalThis.document?.documentElement?.lang === 'en' ? 'Undo unavailable' : 'تراجع غير متاح',
    shortcut: 'Ctrl+Z'
  });
  const redo = projectHistoryButton(root?.querySelector?.('[data-action="redo"]'), {
    enabled: input.redo?.enabled,
    code: input.redo?.code,
    reason: input.redo?.reason,
    fallbackLabel: globalThis.document?.documentElement?.lang === 'en' ? 'Redo' : 'إعادة',
    disabledFallback: globalThis.document?.documentElement?.lang === 'en' ? 'Redo unavailable' : 'إعادة غير متاحة',
    shortcut: 'Ctrl+Shift+Z / Ctrl+Y'
  });
  const toolbar = root?.querySelector?.('[data-component="EditorToolbar"]');
  if (toolbar) toolbar.dataset.presentationOwner = TOOLBAR_TEMPLATE_OWNER;
  return Object.freeze({ owner: TOOLBAR_TEMPLATE_OWNER, projected: undo || redo, undo, redo });
}

export function applyToolbarCarrierPolicy(root,{documentSemantics='neutral',identity='hidden',allowExplicitSave=false,hasSaveLifecycle=allowExplicitSave}={}){
  const toolbar=root?.querySelector?.('.toolbar')||root?.querySelector?.('[data-component="EditorToolbar"]');
  if(!toolbar)return Object.freeze({owner:TOOLBAR_TEMPLATE_OWNER,applied:false,documentSemantics,identity});
  const donorMain=toolbar.querySelector(':scope > .tg.main'),donorIdentity=toolbar.querySelector(':scope > .tg.identity');
  const structured=documentSemantics==='library'||documentSemantics==='structured';
  if(donorMain){donorMain.hidden=!structured;donorMain.inert=!structured;donorMain.setAttribute('aria-hidden',String(!structured));donorMain.dataset.carrierSemantics=structured?documentSemantics:'neutral';}
  const explicitSave=toolbar.querySelector('[data-action="explicit-save"]'),saveStatus=toolbar.querySelector('#saveStatus');
  if(explicitSave){explicitSave.hidden=!allowExplicitSave;explicitSave.inert=!allowExplicitSave;explicitSave.setAttribute('aria-hidden',String(!allowExplicitSave));explicitSave.dataset.carrierSaveSemantics=allowExplicitSave?'bound':'suppressed';}
  if(saveStatus){saveStatus.hidden=!hasSaveLifecycle;saveStatus.setAttribute('aria-hidden',String(!hasSaveLifecycle));saveStatus.dataset.carrierSaveSemantics=hasSaveLifecycle?'bound':'suppressed';}
  const showIdentity=identity==='visible';
  if(donorIdentity){donorIdentity.hidden=!showIdentity;donorIdentity.inert=!showIdentity;donorIdentity.setAttribute('aria-hidden',String(!showIdentity));donorIdentity.dataset.carrierIdentity=showIdentity?'bound':'suppressed';}
  toolbar.dataset.documentSemantics=documentSemantics;
  toolbar.dataset.identitySemantics=showIdentity?'bound':'suppressed';
  return Object.freeze({owner:TOOLBAR_TEMPLATE_OWNER,applied:true,documentSemantics,identity});
}

export function composeToolbarSlots(root,{globalHTML='',domainId='domainToolbar',documentSemantics='neutral',identity='hidden',allowExplicitSave=false,hasSaveLifecycle=allowExplicitSave}={}){
  const toolbar=root?.querySelector?.('.toolbar')||root?.querySelector?.('[data-component="EditorToolbar"]');
  if(!toolbar)return Object.freeze({owner:TOOLBAR_TEMPLATE_OWNER,composed:false});
  toolbar.dataset.slot='TOOLBAR';toolbar.dataset.presentationOwner=TOOLBAR_TEMPLATE_OWNER;
  let global=toolbar.querySelector(':scope > .foundation-global');if(!global){global=root.createElement?root.createElement('div'):globalThis.document.createElement('div');global.className='tg foundation-global';toolbar.insertBefore(global,toolbar.firstChild)}
  global.innerHTML=String(globalHTML);global.dataset.toolbarSlotOwner=TOOLBAR_TEMPLATE_OWNER;
  let domain=toolbar.querySelector(':scope > .foundation-domain');if(!domain){domain=(root.createElement?root:globalThis.document).createElement('div');domain.className='tg foundation-domain';toolbar.append(domain)}
  domain.id=domainId;domain.dataset.toolbarSlotOwner=TOOLBAR_TEMPLATE_OWNER;
  let controls=toolbar.querySelector(':scope > .foundation-toolbar-controls');if(!controls){controls=(root.createElement?root:globalThis.document).createElement('div');controls.className='tg foundation-toolbar-controls';controls.id='foundationToolbarControls';toolbar.insertBefore(controls,domain)}controls.dataset.toolbarSlotOwner=TOOLBAR_TEMPLATE_OWNER;controls.hidden=!controls.childElementCount;
  const carrier=applyToolbarCarrierPolicy(root,{documentSemantics,identity,allowExplicitSave,hasSaveLifecycle});
  if(hasSaveLifecycle){const status=toolbar.querySelector('#saveStatus');if(status){let slot=toolbar.querySelector('.foundation-save');if(!slot){slot=(root.createElement?root:globalThis.document).createElement('div');slot.className='tg foundation-save';toolbar.insertBefore(slot,domain);}slot.append(status);}}
  return Object.freeze({owner:TOOLBAR_TEMPLATE_OWNER,composed:true,slots:['foundation-global','foundation-domain'],carrier});
}

/** Preferred geometry is persisted once per user intent, never per pointer frame. */
export function bindToolbarGeometry({root=document,preferences,onChange=()=>{}}){
  const toolbar=root.querySelector             ('.toolbar');if(!toolbar)return null;
  const style=root.createElement('style');style.textContent=`
  .toolbar[data-resizable-toolbar]{position:relative!important;box-sizing:border-box!important;flex-shrink:0!important;min-height:0!important;min-block-size:0!important;max-height:none!important;overflow:visible!important;flex-wrap:nowrap!important}
  .toolbar[data-resizable-toolbar]{overflow-x:auto!important;overflow-y:hidden!important;align-items:center!important;scrollbar-width:thin;gap:8px!important}
  .toolbar[data-resizable-toolbar]>.tg,.toolbar[data-resizable-toolbar]>[role=tablist]{flex:0 0 auto!important;inline-size:auto!important;max-inline-size:none!important;overflow:visible!important;white-space:nowrap;flex-wrap:nowrap!important;min-height:0!important;max-height:none!important}
  .toolbar[data-resizable-toolbar]>.tg.identity{display:none!important}
  .toolbar[data-resizable-toolbar]>.tg{position:static!important;inset:auto!important;transform:none!important}
  .toolbar[data-resizable-toolbar]>.foundation-global{z-index:auto!important}
  .toolbar[data-resizable-toolbar]>.foundation-save{margin-inline-start:auto;min-inline-size:130px;order:10}
  .toolbar[data-resizable-toolbar] #saveStatus{position:static!important;inset:auto!important;flex:0 0 auto!important;transform:none!important}
  .toolbar[data-resizable-toolbar] .foundation-save #saveStatus{inline-size:140px!important;max-inline-size:140px!important;white-space:nowrap}
  .toolbar[data-resizable-toolbar] .foundation-save #saveStatus .label{display:inline!important}
  .toolbar[data-resizable-toolbar] [data-migrated-commands]{overflow:visible!important}
  .toolbar[data-toolbar-collapsed=true]{padding:0!important;border:0!important;gap:0!important}
  .toolbar[data-toolbar-collapsed=true]>*{display:none!important}
  [data-toolbar-resizer]{position:absolute;inset-inline:0;bottom:-3px;height:6px;cursor:ns-resize;touch-action:none;z-index:25}
  [data-toolbar-resizer]:focus-visible{outline:2px solid var(--accent)}
  [data-toolbar-reveal]{position:fixed;inset-inline-end:8px;top:4px;z-index:1500;padding:2px 8px;min-height:24px}
  `;root.head.append(style);toolbar.dataset.resizableToolbar='true';
  const handle=root.createElement('div');handle.dataset.toolbarResizer='true';handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','horizontal');handle.setAttribute('aria-label','Resize toolbar / تغيير ارتفاع شريط الأدوات');root.body.append(handle);
  const reveal=root.createElement('button');reveal.className='btn';reveal.dataset.toolbarReveal='true';reveal.textContent='Toolbar / شريط الأدوات';reveal.setAttribute('aria-label','Show toolbar / إظهار شريط الأدوات');root.body.append(reveal);
  let preview            =null,drag    =null;
  const maximum=()=>Math.max(48,Math.floor(innerHeight*.45));
  const apply=()=>{const p=preferences.values(),visibility=workspaceVisibility(p,'toolbar').mode,collapsed=preview===null?(visibility==='auto'?p.toolbarCollapsed:visibility==='hide'):preview===0,height=collapsed?0:Math.min(maximum(),preview??p.toolbarHeight);
    toolbar.dataset.toolbarCollapsed=String(collapsed);toolbar.style.setProperty('height',height+'px','important');toolbar.style.setProperty('block-size',height+'px','important');reveal.hidden=!collapsed;handle.setAttribute('aria-valuemin','0');handle.setAttribute('aria-valuemax',String(maximum()));handle.setAttribute('aria-valuenow',String(Math.round(height)));const rect=toolbar.getBoundingClientRect();Object.assign(handle.style,{position:'fixed',left:rect.left+'px',right:'auto',top:(rect.bottom-3)+'px',bottom:'auto',width:rect.width+'px',display:collapsed?'none':''});return height;};
  const commit=(height       )=>{preview=null;const view=readWorkspaceView(preferences.values().workspaceViewSurface);view.components.toolbar=height===0?'hide':'show';if(height>0)view.groups.chrome='show';preferences.setMany({toolbarCollapsed:height===0,workspaceViewSurface:JSON.stringify(view),...(height>0?{toolbarHeight:height}:{})},'surface:'+preferences.context.surface);apply();onChange();};
  reveal.onclick=()=>{commit(Math.max(32,preferences.values().toolbarHeight));[...toolbar.querySelectorAll             ('button:not([disabled])')].find(node=>node.getClientRects().length&&!node.closest('[hidden],[inert]'))?.focus({preventScroll:true});};
  handle.addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();drag={id:event.pointerId,y:event.clientY,height:toolbar.getBoundingClientRect().height};handle.setPointerCapture(event.pointerId);});
  handle.addEventListener('pointermove',event=>{if(drag?.id!==event.pointerId)return;event.preventDefault();preview=Math.max(0,Math.min(maximum(),drag.height+event.clientY-drag.y));apply();});
  const release=(event             ,cancel=false)=>{if(drag?.id!==event.pointerId)return;const height=preview??drag.height;drag=null;if(handle.hasPointerCapture(event.pointerId))handle.releasePointerCapture(event.pointerId);if(cancel){preview=null;apply();}else commit(height);};
  handle.addEventListener('pointerup',event=>release(event));handle.addEventListener('pointercancel',event=>release(event,true));handle.addEventListener('lostpointercapture',event=>{if(drag)release(event,true);});
  handle.addEventListener('keydown',event=>{const key=event.key;if(!['Home','End','ArrowUp','ArrowDown'].includes(key)||event.isComposing)return;event.preventDefault();commit(key==='Home'?0:key==='End'?maximum():Math.max(0,Math.min(maximum(),apply()+(key==='ArrowUp'?-4:4))));});
  window.addEventListener('resize',apply);apply();return {apply,collapse:()=>commit(0),reveal:()=>reveal.click()};
}
