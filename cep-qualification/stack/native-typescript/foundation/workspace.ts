import {WorkspaceViewPresentation} from './global/workspace-view.js';
import {workspaceVisibility} from './global/preferences/workspace-view.js';
import type {CommandRegistry} from './models.js';
import type {ScopedPreferencesOwner} from './global/preferences/store.js';
import type {mountWorkspaceHost} from './workspace-host.js';
import {productText as T,commandPresentationLabel} from './global/preferences/language-policy.js';
import {applyGuidancePolicy} from './global/guidance.js';
import {clamp,PREFERENCE_DEFINITIONS} from './models.js';
import {TransientFocusOwner} from './global/transient-focus.js';
import {projectSaveStatus,projectToolbarModeState,composeToolbarSlots,bindToolbarGeometry} from './global/toolbar-template.js';
import {eventTargetElement} from './global/input-ownership-contract.js';
import {StructuredActionSurfacePresentationHost} from './structured/action-surfaces/presentation-host.js';
import {bindBottomShelfResize} from './global/bottom-shelf.js';
import {mountMovablePicker} from './movable-picker.js';
import {mountContextualCompletion} from './global/contextual-completion.js';
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const button=(id,label,extra='')=>`<button class="btn" data-foundation-command="${esc(id)}" ${extra}>${esc(label)}</button>`;
const RTL_STRONG=/[\u0590-\u08FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const LTR_STRONG=/[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0530-\u058F]/;
export const firstStrongDirection=value=>{for(const char of String(value??'')){if(RTL_STRONG.test(char))return 'rtl';if(LTR_STRONG.test(char))return 'ltr'}return 'ltr'};
export class ContextDescriptorProvider {
  declare id: string;
  declare describe: () => {subject: string; eyebrow?: string; summary?: string; owner?: string; fields?: Array<{label: string; value: string; technical?: boolean}>; actions?: Array<{id: string; label: string}>; details?: {label?: string; value: unknown}};
  constructor(id,describe){if(!id||typeof describe!=='function')throw Error('INVALID_CONTEXT_DESCRIPTOR_PROVIDER');this.id=id;this.describe=describe;}
}
export class ContextInspectorPresentation {
  render(provider){const descriptor=provider.describe();if(!descriptor?.subject)throw Error('CONTEXT_DESCRIPTOR_SUBJECT_REQUIRED');const fields=(descriptor.fields||[]).map(field=>`<div class="domain-card"><strong>${esc(field.label)}</strong><p ${field.technical?'dir="ltr"':''}>${esc(field.value)}</p></div>`).join('');const actions=(descriptor.actions||[]).map(action=>button(action.id,action.label)).join('');const details=descriptor.details?`<details><summary>${esc(descriptor.details.label||'Details')}</summary><pre dir="ltr">${esc(JSON.stringify(descriptor.details.value,null,2))}</pre></details>`:'';return `<header class="context-identity" data-context-provider="${esc(provider.id)}"><div class="context-eyebrow">${esc(descriptor.eyebrow||'Context')}</div><strong>${esc(descriptor.subject)}</strong><p>${esc(descriptor.summary||'')}</p></header>${fields}${actions}${descriptor.owner&&(()=>{try{const m=new URLSearchParams(location.search).get('diagnostics');return m==='foundation'||m==='1'}catch{return false}})()?`<p>Canonical owner: ${esc(descriptor.owner)}</p>`:''}${details}`;}
}
export class WorkspaceFoundation {
  declare api: ReturnType<typeof mountWorkspaceHost>;
  declare commands: CommandRegistry;
  declare preferences: ScopedPreferencesOwner;
  declare consumer: string;
  declare transients: TransientFocusOwner;
  declare scope: string;
  declare popover: HTMLElement | null;
  declare dialogInvoker: HTMLElement | null;
  declare inspectorPresentation: ContextInspectorPresentation;
  declare actionPresentation: StructuredActionSurfacePresentationHost;
  declare toolbarIds: string[];
  toolbarControls=new Map<string,{node:HTMLElement;refresh:()=>void}>();
  migratedControlLayouts=new Map();
  declare toolbarResizeObserver: ResizeObserver | null;
  declare toolbarContextProvider: (() => object) | null;
  declare toolbarContextSubscribe: ((notify: () => void) => () => void) | null;
  declare toolbarContextUnsubscribe: (() => void) | null;
  declare regionHosts: Map<string, HTMLElement>;
  declare dictionary: Record<string, Record<string, string>>;
  declare saveStatusState: string | null;
  declare dialogOutsideSafe: boolean;
  declare menuInvoker: HTMLElement | null;
  declare menuContextProvider: (()=>any) | null;
  declare menuContextToken: string | null;
  declare statusTimer: number | null;
  declare utilityIdentity: string | null;
  declare utilityProjection: object | null;
  declare onUtilityProjection: ((projection: object) => void) | null;
  declare onPreferences: ((preferences: object) => void) | null;
  toolbarGeometry:ReturnType<typeof bindToolbarGeometry>|null=null;
  workspaceView:WorkspaceViewPresentation|null=null;
  openWorkspaceView(invoker=document.activeElement){return this.workspaceView.open(invoker);}
  toggleFocus(){return this.workspaceView.toggleFocus();}
  constructor(api,commands,preferences,consumer,transientOwner=null){this.api=api;this.commands=commands;this.preferences=preferences;this.consumer=consumer;this.transients=transientOwner||api.transients||new TransientFocusOwner({fallbackFocus:()=>document.querySelector<HTMLElement>('#centerPane')});this.scope='global';this.popover=null;this.dialogInvoker=null;this.inspectorPresentation=new ContextInspectorPresentation();this.actionPresentation=new StructuredActionSurfacePresentationHost({transientFocus:this.transients,document,window});this.toolbarIds=[];this.toolbarResizeObserver=null;this.toolbarContextProvider=null;this.toolbarContextSubscribe=null;this.toolbarContextUnsubscribe=null;this.regionHosts=new Map();this.dictionary={ar:{library:'المكتبة',learn:'التعلّم',visualize:'التصوّر',enterprise:'W03 المؤسسة',runs:'W03 التشغيل',golden:'منصة الاختبار',settings:'التفضيلات',focus:'تركيز',note:'ملاحظة',notes:'الملاحظات',exitFocus:'إنهاء التركيز',preferences:'التفضيلات',scope:'النطاق',search:'بحث',contextActions:'إجراءات السياق',close:'إغلاق',savePersisted:'محفوظ',saveUnavailable:'التخزين غير متاح',saveFailed:'فشل الحفظ الصريح؛ المسودة ما تزال محلية'},en:{library:'Library',learn:'Learn',visualize:'Visualize',enterprise:'W03 Enterprise',runs:'W03 Runs',golden:'Golden Harness',settings:'Settings',focus:'Focus',note:'Note',notes:'Notes',exitFocus:'Exit Focus',preferences:'Preferences',scope:'Scope',search:'Search',contextActions:'Context Actions',close:'Close',savePersisted:'Saved',saveUnavailable:'Storage unavailable',saveFailed:'Explicit save failed; the draft remains local'}};this.saveStatusState=null;this.createChrome();this.workspaceView=new WorkspaceViewPresentation(this);bindBottomShelfResize({preferences:this.preferences,onResize:()=>{const shelf=document.querySelector<HTMLElement>('#bottomShelf');const height=shelf?.dataset.state==='open'?shelf.getBoundingClientRect().height:0;document.documentElement.style.setProperty('--bottom-live',height+'px');}});this.bind();globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change',()=>{if(this.preferences.values().themeBehavior==='system')this.applyPreferences()});this.applyPreferences();}
  text(key){return this.dictionary[this.preferences.resolve('locale').preferredValue]?.[key]||key;}
  noteCapability(){const fallback={enabled:false,code:'STRUCTURED_STICKY_RUNTIME_UNAVAILABLE',reason:'Shared Structured Sticky runtime is not bound to this route.',availabilityOwner:'WorkspaceFoundation',familyAvailable:false,finalRouteBound:false};try{return this.api.noteCapability?.()||fallback}catch(error){return {...fallback,code:'STRUCTURED_STICKY_CAPABILITY_ERROR',reason:String(error?.message||error)}}}
  applyNoteCapability(){const capability=this.noteCapability();document.querySelectorAll<HTMLButtonElement>('[data-foundation-command="foundation.note"],[data-foundation-command="foundation.notes"]').forEach(control=>{control.disabled=!capability.enabled;control.setAttribute('aria-disabled',String(!capability.enabled));control.dataset.noteCapability=capability.code;control.dataset.noteCapabilityOwner=capability.availabilityOwner||'WorkspaceFoundation';control.title=capability.enabled?'':capability.reason||capability.code});return capability;}
  projectExplicitSaveStatus(state){
    const table={persisted:{state:'saved',key:'savePersisted'},unavailable:{state:'not-persisted',key:'saveUnavailable'},failed:{state:'failed',key:'saveFailed'}},entry=table[state];
    if(!entry)return null;this.saveStatusState=state;return projectSaveStatus(document,{state:entry.state,label:this.text(entry.key)});
  }
  projectSaveLifecycle(state:string){
    if(state==='persisted')return this.projectExplicitSaveStatus('persisted');
    const indicator=document.querySelector<HTMLElement>('#saveStatus');if(indicator){let slot=document.querySelector<HTMLElement>('.toolbar>.foundation-save');if(!slot){slot=document.createElement('div');slot.className='tg foundation-save';document.querySelector('.toolbar')?.append(slot);}if(indicator.parentElement!==slot)slot.append(indicator);indicator.hidden=false;indicator.removeAttribute('aria-hidden');}
    const labels={saved:T('حُفظ','Saved'),clean:T('لا تغييرات محلية','No local changes'),failed:T('تعذر الحفظ؛ التغييرات باقية','Save failed; changes retained'),dirty:T('تغييرات غير محفوظة','Unsaved changes'),pending:T('بانتظار الحفظ','Save pending'),saving:T('جارٍ الحفظ','Saving'),autosaveOff:T('الحفظ التلقائي معطل','Autosave off'),conflict:T('تعارض حفظ؛ التغييرات محفوظة هنا','Save conflict; changes retained here')};
    if(!labels[state])return false;this.saveStatusState=null;return projectSaveStatus(document,{state,label:labels[state]});
  }
  createChrome(){
    document.body.dataset.consumer=this.consumer;const g=document.querySelector<HTMLElement>('.global');if(g)g.hidden=true;const w02=document.querySelector<HTMLElement>('.w02nav');if(w02)w02.hidden=true;
    const shell=document.querySelector<HTMLElement>('.foundation-shell')||document.createElement('header');shell.className='foundation-shell';shell.dataset.shellHost='GlobalShellNavigationOwner';shell.setAttribute('aria-busy','true');if(!shell.parentElement)document.querySelector<HTMLElement>('.app')?.prepend(shell);
    const family=this.api.binding?.family||null,documentSemantics=this.consumer==='library'?'library':this.consumer==='learn'?'structured':'neutral',identity=this.consumer==='library'?'visible':'hidden';
    composeToolbarSlots(document,{globalHTML:`${button('foundation.palette','⌘','aria-label="'+T('لوحة الأوامر','Command palette')+'" aria-controls="commandBackdrop" aria-expanded="false"')}${button('foundation.workspaceView','▦','aria-label="'+T('عرض مساحة العمل','Workspace view')+'"')}${button('foundation.focus',this.text('focus'),'data-i18n="focus"')}${button('foundation.note',this.text('note'),'data-i18n="note"')}${button('foundation.notes',this.text('notes'),'data-i18n="notes"')}`,documentSemantics,identity,allowExplicitSave:this.consumer==='library'||this.consumer==='learn'});
    this.toolbarGeometry=bindToolbarGeometry({preferences:this.preferences});
    this.applyNoteCapability();
    this.applyCarrierPolicy({documentSemantics,identity});
    const menu=document.createElement('div');menu.id='foundationMenu';menu.className='popover';menu.setAttribute('role','menu');menu.hidden=true;document.body.append(menu);
    const bd=document.createElement('div');bd.id='foundationDialog';bd.className='backdrop';bd.hidden=true;bd.innerHTML=`<section class="dialog" role="dialog" aria-modal="true" aria-labelledby="foundationDialogTitle"><header class="dialoghead"><h2 id="foundationDialogTitle"></h2><button class="btn" data-foundation-close="dialog" aria-label="Close dialog">×</button></header><div class="dialogbody"></div><footer class="dialogfoot"><button class="btn" data-foundation-close="dialog">${T('إلغاء','Cancel')}</button> </footer></section>`;document.body.append(bd);
    // Explicit palette pointer reversal uses its original backdrop/focus owner.
    const command=document.querySelector<HTMLElement>('#commandBackdrop .cmdsearch');if(command&&!command.querySelector('[data-foundation-close]'))command.insertAdjacentHTML('beforeend','<button class="btn" data-foundation-close="palette" aria-label="Close command palette">×</button>');
    const context=document.createElement('div');context.id='domainContext';context.hidden=true;document.querySelector<HTMLElement>('#rightPane .pbody').append(context);
    const focusReturn=document.createElement('button');focusReturn.className='btn foundation-focus-return';focusReturn.type='button';focusReturn.dataset.focusExitControl='true';focusReturn.innerHTML='<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 2H2v5m11-5h5v5M2 13v5h5m11-5v5h-5M6 6l8 8m0-8-8 8"/></svg>';focusReturn.setAttribute('aria-label',this.text('exitFocus'));focusReturn.title=this.text('exitFocus');focusReturn.dataset.foundationCommand='foundation.focus';focusReturn.setAttribute('aria-keyshortcuts','Escape');focusReturn.addEventListener('keydown',event=>{if(event.key!=='Escape'||event.isComposing||!this.api.state.surface.focusMode)return;event.preventDefault();event.stopImmediatePropagation();this.api.Commands.execute('foundation.focus',{route:'focus-exit-keyboard'});});document.body.append(focusReturn);
    const status=document.createElement('output');status.id='foundationStatus';status.className='foundation-status';status.setAttribute('aria-live','polite');document.body.append(status);
  }
  applyCarrierPolicy({documentSemantics='neutral',identity='hidden'}={}){
    document.body.dataset.carrierDocumentSemantics=documentSemantics;document.body.dataset.carrierIdentitySemantics=identity;
    const donorCompatible=this.consumer==='library'||this.consumer==='learn';
    if(!donorCompatible){
      document.querySelectorAll<HTMLElement>('#topBanner .crumbs,#topBanner .secondary,#topBanner .tags').forEach(node=>{node.hidden=true;node.inert=true;node.setAttribute('aria-hidden','true');node.dataset.donorSemantic='suppressed'});
    }
    if(documentSemantics==='neutral'){
      const selectors=['#leftPane .treesearch','#leftPane .fixture','#leftPane .treetitle','#leftPane #kuList','#leftPane .mapbtn','#rightPane .contextscope','#rightPane #inspectorContent','#bottomShelf .bottomtabs'];
      document.querySelectorAll<HTMLElement>(selectors.join(',')).forEach(node=>{node.hidden=true;node.inert=true;node.setAttribute('aria-hidden','true');node.dataset.donorSemantic='suppressed'});
    }
    return {documentSemantics,identity,donorCompatible};
  }
  toolbarControl(id:string,node:HTMLElement,refresh:()=>void){const host=document.querySelector<HTMLElement>('#foundationToolbarControls');if(!host)return false;this.toolbarControls.set(id,{node,refresh});if(node.parentElement!==host)host.append(node);host.hidden=false;refresh();return true;}
  migrateWorkbenchControls(id:string,node:HTMLElement){
    if(!node)return false;
    const previous=this.toolbarControls.get(id)?.node;this.migratedControlLayouts.get(id)?.dispose();if(previous&&previous!==node){if(this.menuInvoker&&previous.contains(this.menuInvoker))this.closeMenu(false,'replace');previous.remove();}
    node.setAttribute('role','group');node.dataset.migratedCommands=id;
    node.style.cssText='display:flex;align-items:center;gap:4px;flex-wrap:nowrap;max-width:100%;overflow:auto;min-width:0';
    node.querySelectorAll<HTMLElement>('[data-menu-panel]').forEach(panel=>{panel.style.position='fixed';panel.style.zIndex='600';panel.style.insetInlineEnd='auto';panel.style.maxHeight='calc(100vh - 24px)';panel.style.overflow='auto';const place=()=>{const trigger=[...node.querySelectorAll<HTMLElement>('[data-menu]')].find(button=>button.dataset.menu===panel.dataset.menuPanel);if(!panel.hidden&&trigger)this.actionPresentation.placeAnchored(panel,trigger.getBoundingClientRect());};new MutationObserver(place).observe(panel,{attributes:true,attributeFilter:['hidden']});});
    node.querySelectorAll<HTMLButtonElement>('button').forEach(button=>{
      const key=button.dataset.zoom?'viewport.'+button.dataset.zoom:button.dataset.tool?'tool.'+button.dataset.tool:button.dataset.spatialHistoryAction?'placement.'+button.dataset.spatialHistoryAction:button.hasAttribute('data-spatial-arrange')?'placement.arrange':button.dataset.scenarioTemplate?'template.'+button.dataset.scenarioTemplate:button.hasAttribute('data-scenario-relations-trigger')?'relationships.toggle':button.dataset.action&&!this.commands.commands.has(this.consumer+'.'+button.dataset.action)?'action.'+button.dataset.action:null;
      if(!key){const existingId=button.dataset.action&&this.consumer+'.'+button.dataset.action;if(existingId&&this.commands.commands.has(existingId))button.dataset.semanticCommand=existingId;return;}const commandId=this.consumer+'.'+key;
      const label=button.getAttribute('aria-label')||button.textContent.trim()||button.title||commandId;const available=()=>({enabled:button.isConnected&&!button.disabled,reason:!button.isConnected?T('تغير عنصر التحكم','Control target changed'):button.disabled?(button.title||T('غير متاح في الحالة الحالية','Unavailable in the current state')):''});const execute=()=>{if(!available().enabled)return {ok:false,code:'WORKBENCH_CONTROL_UNAVAILABLE'};button.click();return {ok:true,commandId,route:'original-domain-control'};};
      const existing=this.commands.commands.get(commandId);
      if(existing)Object.assign(existing,{label,run:execute,available});
      else Reflect.apply(this.commands.register,this.commands,[commandId,id,label,execute,available]);
      button.dataset.semanticCommand=commandId;
    });
    const mounted=this.toolbarControl(id,node,()=>this.migratedControlLayouts.get(id)?.refresh());if(mounted)this.migratedControlLayouts.set(id,this.bindMigratedControlLayout(id,node));return mounted;
  }

  // Presentation-only overflow: the original controls and registered handlers
  // remain authoritative. Hidden-by-overflow buttons are invoked by the same bus.
  bindMigratedControlLayout(id,node){
    const toolbar=node.closest('.toolbar'),domain=toolbar?.querySelector('#domainToolbar'),more=document.createElement('button');more.type='button';more.className='btn';more.dataset.workbenchMore=id;more.hidden=true;more.setAttribute('aria-haspopup','menu');node.prepend(more);
    const candidates=[...node.querySelectorAll('button[data-semantic-command]')].filter(button=>!button.closest('[data-menu-panel]')&&!button.matches('[data-tool="select"],[data-scenario-relations-trigger],[data-menu]'));
    const idsFor=button=>{if(button.dataset.semanticCommand)return [button.dataset.semanticCommand];const panel=[...node.querySelectorAll('[data-menu-panel]')].find(item=>item.dataset.menuPanel===button.dataset.menu);if(!panel||panel.querySelector('input,select,textarea,[contenteditable=true],a[href]'))return [];const actions=[...panel.querySelectorAll('button')];return actions.length&&actions.every(action=>action.dataset.semanticCommand&&this.commands.commands.has(action.dataset.semanticCommand))?actions.map(action=>action.dataset.semanticCommand):[];};
    for(const trigger of node.querySelectorAll('button[data-menu]'))if(idsFor(trigger).length)candidates.push(trigger);
    for(const button of node.querySelectorAll('button')){
      const label=button.getAttribute('aria-label')||button.title||button.textContent.trim();
      if(label&&!button.hasAttribute('aria-label'))button.setAttribute('aria-label',label);
      if(!button.title&&label)button.title=label;
      if(!button.querySelector(':scope > svg'))continue;
      for(const part of [...button.childNodes]){
        if(part.nodeType===Node.TEXT_NODE&&part.textContent.trim()){
          const span=document.createElement('span');span.dataset.workbenchLabel='true';part.replaceWith(span);span.append(part);
        }else if(part instanceof HTMLElement&&part.matches('[data-scenario-control-label]'))part.dataset.workbenchLabel='true';
      }
    }
    let frame=0,disposed=false,overflow=[];
    const layout=()=>{
      frame=0;if(disposed||!node.isConnected||!toolbar?.isConnected||toolbar.clientWidth===0||toolbar.dataset.toolbarCollapsed==='true')return;
      const locale=this.preferences.values().locale;more.textContent=locale==='ar'?'المزيد':'More';more.setAttribute('aria-label',locale==='ar'?'المزيد من إجراءات مساحة العمل':'More workbench actions');
      const oldOverflow=overflow.join('|'),focused=document.activeElement,wasMore=focused===more;
      for(const button of candidates)delete button.dataset.workbenchOverflow;
      delete node.dataset.workbenchCompact;if(domain?.dataset.workbenchOverflowOwner===id){delete domain.dataset.workbenchOverflowMerged;delete domain.dataset.workbenchOverflowOwner;}more.hidden=true;
      const fits=()=>toolbar.scrollWidth<=toolbar.clientWidth+2;
      if(!fits())node.dataset.workbenchCompact='true';
      overflow=[];
      if(!fits()){
        more.hidden=false;
        for(const button of [...candidates].reverse()){
          if(fits())break;
          if(button.hidden||button.closest('[hidden],[inert]'))continue;
          button.dataset.workbenchOverflow='true';overflow.unshift(...idsFor(button));
        }
        more.hidden=!overflow.length;
      }
      if(!fits()&&domain&&this.migratedControlLayouts.size===1&&this.toolbarIds.length){
        domain.dataset.workbenchOverflowMerged='true';domain.dataset.workbenchOverflowOwner=id;
        for(const button of candidates)delete button.dataset.workbenchOverflow;
        overflow=[...new Set(this.toolbarIds.filter(command=>this.commands.commands.has(command)))];
        more.hidden=!overflow.length;
        for(const button of [...candidates].reverse()){
          if(fits())break;
          if(button.hidden||button.closest('[hidden],[inert]'))continue;
          button.dataset.workbenchOverflow='true';overflow.unshift(...idsFor(button));
        }
        overflow=[...new Set(overflow)];more.hidden=!overflow.length;
      }
      overflow=[...new Set(overflow)];node.dataset.workbenchOverflowIds=JSON.stringify(overflow);node.dataset.workbenchOverflowCount=String(overflow.length);
      if(this.popover&&this.menuInvoker===more&&(oldOverflow!==overflow.join('|')||more.hidden))this.closeMenu(false,'replace');
      if(!more.hidden&&(focused as HTMLElement|null)?.dataset?.workbenchOverflow==='true')more.focus({preventScroll:true});
      else if(wasMore&&more.hidden)node.querySelector('button:not([disabled]):not([hidden])')?.focus({preventScroll:true});
    };
    const schedule=()=>{if(!disposed&&!frame)frame=requestAnimationFrame(layout);};
    more.onclick=()=>{if(this.popover&&this.menuInvoker===more){this.closeMenu(true,'toggle');return;}if(!overflow.length)return;const rect=more.getBoundingClientRect();this.menu(overflow,rect.left,rect.bottom,{contextProvider:()=>this.toolbarContext(),invoker:more});};
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(schedule):null;if(toolbar)observer?.observe(toolbar);
    schedule();
    return {refresh:schedule,dispose:()=>{disposed=true;if(frame)cancelAnimationFrame(frame);observer?.disconnect();if(this.popover&&this.menuInvoker===more)this.closeMenu(false,'replace');for(const button of candidates)delete button.dataset.workbenchOverflow;delete node.dataset.workbenchCompact;delete node.dataset.workbenchOverflowCount;delete node.dataset.workbenchOverflowIds;if(domain?.dataset.workbenchOverflowOwner===id){delete domain.dataset.workbenchOverflowMerged;delete domain.dataset.workbenchOverflowOwner;}more.remove();}};
  }

  workbenchAids(root:HTMLElement,selectors:string){
    const id=this.consumer+'.legend',apply=()=>root.querySelectorAll<HTMLElement>(selectors).forEach(node=>{node.dataset.workbenchAid='true';node.querySelectorAll<HTMLElement>('.w03l-status,.w03-status,[data-operational-status]').forEach(status=>{node.before(status);status.dataset.operationalStatus='true';});const aidValues=this.preferences.values(),aidMode=workspaceVisibility(aidValues,'legend').mode,visible=aidMode==='auto'?aidValues.workbenchLegend:aidMode==='show';node.hidden=!visible;node.inert=!visible;node.style.display=visible?'':'none';});
    const run=()=>{this.preferences.set('workbenchLegend',!this.preferences.values().workbenchLegend,'surface:'+this.preferences.context.surface);apply();return {ok:true,visible:this.preferences.values().workbenchLegend};};
    const command=this.commands.commands.get(id);if(command)command.run=run;else this.commands.register(id,'WorkspaceFoundation',T('إظهار أو إخفاء دليل الرسم','Show or hide workbench legend'),run);
    apply();
  }
  toolbarContext(){
    if(typeof this.toolbarContextProvider!=='function')return {};
    try{const value=this.toolbarContextProvider();return value&&typeof value==='object'?value:{}}catch(error){this.status(`Toolbar context unavailable · ${String(error?.message||error)}`,'error');return {}}
  }
  commandLabel(label,locale=this.preferences.values().locale){return commandPresentationLabel(label,locale);}
  toolbarMeasuredWidth:number|null=null;
  refreshToolbar(){
    const host=document.querySelector<HTMLElement>('#domainToolbar');if(!host)return false;
    for(const control of this.toolbarControls.values())control.refresh();
    const payload=this.toolbarContext(),{locale,toolbar,guidance}=this.preferences.values();
    // Shared responsive mechanics, not a Visualize-local toolbar clone.
    // Save/Undo/Redo are first-class reachable controls at narrow widths;
    // secondary commands remain accessible through the shared contextual menu.
    if(!this.toolbarResizeObserver&&typeof ResizeObserver!=='undefined'){
      this.toolbarResizeObserver=new ResizeObserver(entries=>{const width=entries.at(-1)?.contentRect.width;if(width!==undefined&&width!==this.toolbarMeasuredWidth){this.toolbarMeasuredWidth=width;this.refreshToolbar();}});
      this.toolbarResizeObserver.observe(host);
    }
    const width=this.toolbarMeasuredWidth??(this.toolbarMeasuredWidth=host.getBoundingClientRect().width||window.innerWidth);
    const longToolbar=this.toolbarIds.length>6;
    const narrow=width<760||window.innerWidth<880;
    const medium=width<1060||window.innerWidth<1200;
    const compact=toolbar==='compact'||longToolbar||medium;
    let primary:string[];
    if(compact){
      const critical=this.toolbarIds.filter(id=>/saveWorking|undoPresentation|redoPresentation/.test(id));
      const optional=this.toolbarIds.filter(id=>/workspaceTools/.test(id));
      const maxCommands=narrow?3:medium?4:5;
      primary=[...new Set([...critical,...(!medium?optional:[]),...this.toolbarIds])].slice(0,maxCommands);
      // Never spend a narrow toolbar slot on a secondary command before Save.
      if(narrow&&critical.length)primary=[...new Set([...critical,...primary])].slice(0,maxCommands);
    }else primary=this.toolbarIds;
    const overflow=this.toolbarIds.filter(id=>!primary.includes(id));
    const markup=primary.map(id=>{const command=this.commands.commands.get(id);if(!command)return '';const registered=this.commands.availability(id,payload),note=(id==='foundation.note'||id==='foundation.notes')?this.noteCapability():null,availability=note?.enabled===false?note:registered;const fullLabel=this.commandLabel(command.label,locale),short=window.innerWidth<=840?({'visualize.saveWorking':locale==='ar'?'حفظ':'Save','visualize.undoPresentation':locale==='ar'?'تراجع':'Undo','visualize.redoPresentation':locale==='ar'?'إعادة':'Redo'}[id]||fullLabel):fullLabel;return button(id,short,`${availability.enabled?'':'disabled'} title="${esc(availability.reason||fullLabel)}" data-contextual-command="true" data-note-capability="${esc(availability.code||'AVAILABLE')}"`)}).join('');
    const state=JSON.stringify([markup,overflow,narrow,locale,guidance]);
    host.dataset.contextBound=String(Boolean(this.toolbarContextProvider));if(host.dataset.toolbarState===state)return true;host.dataset.toolbarState=state;host.innerHTML=markup;
    if(overflow.length){const more=document.createElement('button');more.type='button';more.className='btn';more.dataset.foundationToolbarMore='true';more.textContent=locale==='ar'?'المزيد':'More';more.setAttribute('aria-haspopup','menu');more.onclick=()=>{if(this.popover&&this.menuInvoker===more){this.closeMenu(true,'toggle');return;}const box=more.getBoundingClientRect();this.menu(overflow,box.left,box.bottom,{contextProvider:()=>this.toolbarContext(),invoker:more});};host.append(more);
      // At high UI Scale a narrow toolbar may scroll its command row. Keep the
      // sole disclosure of *all* secondary actions visible at scroll-start;
      // otherwise it can be outside the initial viewport with no discoverable
      // route to the hidden actions. Never replace provider availability.
      if(narrow&&host.scrollWidth>host.clientWidth){
        host.prepend(more);
        more.dataset.toolbarLeadingDisclosure='true';
      }
    }
    applyGuidancePolicy(document,guidance);return true;
  }
  bindToolbarContext({contextProvider=null,subscribe=null}={}, {refresh=true}={}){
    if(contextProvider!==null)this.toolbarContextProvider=typeof contextProvider==='function'?contextProvider:()=>contextProvider||{};
    if(subscribe!==this.toolbarContextSubscribe){
      this.toolbarContextUnsubscribe?.();this.toolbarContextUnsubscribe=null;this.toolbarContextSubscribe=subscribe;
      if(typeof subscribe==='function'){const cleanup=subscribe(()=>this.refreshToolbar());if(typeof cleanup==='function')this.toolbarContextUnsubscribe=cleanup;}
    }
    if(refresh)this.refreshToolbar();return {contextBound:Boolean(this.toolbarContextProvider),subscribed:Boolean(this.toolbarContextUnsubscribe)};
  }
  region(role,{html='',node=null,label='',summary='',open=null}={}){
    const key=String(role||'').toUpperCase();let host:HTMLElement|null=null,pane:HTMLElement|null=null;
    if(key==='LEFT'){pane=document.querySelector<HTMLElement>('#leftPane');host=document.querySelector<HTMLElement>('#domainLeftRegion');if(!host){host=document.createElement('div');host.id='domainLeftRegion';host.dataset.foundationRegion='LEFT';pane?.querySelector<HTMLElement>('.pbody')?.append(host)}}
    else if(key==='RIGHT'){pane=document.querySelector<HTMLElement>('#rightPane');host=document.querySelector<HTMLElement>('#domainContext');if(host)host.dataset.foundationRegion='RIGHT';}
    else if(key==='BOTTOM'){pane=document.querySelector<HTMLElement>('#bottomShelf');host=document.querySelector<HTMLElement>('#domainBottomRegion');if(!host){host=document.createElement('div');host.id='domainBottomRegion';host.dataset.foundationRegion='BOTTOM';document.querySelector<HTMLElement>('#bottomContent')?.append(host)}}
    else if(key==='TOOLBAR')host=document.querySelector<HTMLElement>('#domainToolbar');
    else if(key==='CENTER')host=document.querySelector<HTMLElement>('#foundationStage')||document.querySelector<HTMLElement>('#centerPane');
    if(!host)return null;
    if(key==='LEFT'||key==='RIGHT')this.bindActiveRegion(pane?.querySelector<HTMLElement>('.pbody'),host);
    host.replaceChildren();if(node)host.append(node);else host.innerHTML=String(html||'');host.hidden=false;host.inert=false;host.removeAttribute('aria-hidden');host.dataset.regionBindingOwner='WorkspaceFoundationHost';
    if(label)this.setRegionLabel(key,label);
    if(key==='BOTTOM'){const title=document.querySelector<HTMLElement>('#bottomShelf .bottomtitle'),sum=document.querySelector<HTMLElement>('#bottomSummary');if(label&&title)title.textContent=label;if(summary&&sum)sum.textContent=summary;if(open!==null){this.api.state.surface.bottomOpen=Boolean(open);document.querySelector<HTMLElement>('#bottomShelf').dataset.state=open?'open':'closed';const content=document.querySelector<HTMLElement>('#bottomContent');if(content){content.inert=!open;content.hidden=false}}}
    this.regionHosts.set(key,host);return host;
  }
  releaseRegion(role){
    const key=String(role||'').toUpperCase();if(!['LEFT','RIGHT'].includes(key))return false;const pane=document.querySelector<HTMLElement>(key==='RIGHT'?'#rightPane':'#leftPane'),carrier=pane?.querySelector<HTMLElement>('.pbody');
    if(!carrier)return false;const activeId=carrier.dataset.sharedActiveRegion;delete carrier.dataset.sharedActiveRegion;
    for(const element of [...carrier.children]){const child=element as HTMLElement&{__sharedRegionOriginalState?:{hidden:boolean;inert:boolean;aria:string|null}},prior=child.__sharedRegionOriginalState;
      if(child.dataset.sharedRegionSuppressed){const display=child.dataset.sharedRegionPriorDisplay||'',priority=child.dataset.sharedRegionPriorDisplayPriority||'';display?child.style.setProperty('display',display,priority):child.style.removeProperty('display');delete child.dataset.sharedRegionSuppressed;delete child.dataset.sharedRegionPriorDisplay;delete child.dataset.sharedRegionPriorDisplayPriority;}
      if(prior){child.hidden=prior.hidden;child.inert=prior.inert;prior.aria===null?child.removeAttribute('aria-hidden'):child.setAttribute('aria-hidden',prior.aria);delete child.__sharedRegionOriginalState;}
      if(child.id===activeId){child.hidden=true;child.inert=true;}delete child.dataset.sharedRegionActive;
    }
    this.regionHosts.delete(key);return true;
  }
  setRegionLabel(key,label){const selector=key==='LEFT'?'#leftPane .phead h2':key==='RIGHT'?'#rightPane .phead h2':null;if(!selector||!label)return false;const heading=document.querySelector<HTMLElement>(selector);if(!heading)return false;const direction=firstStrongDirection(label);if(heading.textContent!==label)heading.textContent=label;heading.setAttribute('dir','auto');heading.style.setProperty('unicode-bidi','isolate');heading.style.setProperty('direction',direction,'important');return true;}
  bindActiveRegion(carrier,host){
    if(!carrier||!host)return;
    carrier.dataset.sharedActiveRegion=host.id;host.dataset.sharedRegionActive='true';
    const enforce=()=>{const active=[...carrier.children].find(child=>child.id===carrier.dataset.sharedActiveRegion);if(!active)return;
      for(const child of [...carrier.children]){const suppressed=child!==active&&!child.hasAttribute('data-reference-return-row');if(suppressed&&!child.__sharedRegionOriginalState)child.__sharedRegionOriginalState={hidden:child.hidden,inert:child.inert,aria:child.getAttribute('aria-hidden')};if(child.hidden!==suppressed)child.hidden=suppressed;if(child.inert!==suppressed)child.inert=suppressed;if(suppressed){if(!child.dataset.sharedRegionSuppressed){child.dataset.sharedRegionSuppressed='true';child.dataset.sharedRegionPriorDisplay=child.style.getPropertyValue('display')||'';child.dataset.sharedRegionPriorDisplayPriority=child.style.getPropertyPriority('display')||'';}if(child.style.getPropertyValue('display')!=='none'||child.style.getPropertyPriority('display')!=='important')child.style.setProperty('display','none','important');if(child.getAttribute('aria-hidden')!=='true')child.setAttribute('aria-hidden','true');delete child.dataset.sharedRegionActive;}else{if(child.dataset.sharedRegionSuppressed){const prior=child.dataset.sharedRegionPriorDisplay||'',priority=child.dataset.sharedRegionPriorDisplayPriority||'';prior?child.style.setProperty('display',prior,priority):child.style.removeProperty('display');delete child.dataset.sharedRegionSuppressed;delete child.dataset.sharedRegionPriorDisplay;delete child.dataset.sharedRegionPriorDisplayPriority;}if(child.hasAttribute('aria-hidden'))child.removeAttribute('aria-hidden');child.dataset.sharedRegionActive='true';}}
    };
    if(!carrier.__sharedRegionObserver){carrier.__sharedRegionObserver=new MutationObserver(enforce);carrier.__sharedRegionObserver.observe(carrier,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','inert','aria-hidden','style','class']});}
    enforce();
  }
  projectUtilityIdentity(label,projection=null){this.utilityIdentity=label;if(projection)this.utilityProjection=projection;if(this.utilityProjection)this.onUtilityProjection?.(this.utilityProjection);for(const selector of ['#bannerTitle','#toolbarTitle']){const node=document.querySelector<HTMLElement>(selector);if(node){node.textContent=label;node.dataset.identityOwner='WorkspaceFoundationHost';}}}
  commandRoute(element){if(element?.closest?.('#foundationMenu'))return 'menu';if(element?.closest?.('#domainContext'))return 'context';if(element?.closest?.('#domainToolbar,.foundation-global,.toolbar'))return 'toolbar';return 'action-surface';}
  bind(){const structuredDocumentMode=this.api.hostKind==='DONOR_FREE_WORKSPACE_HOST'&&this.api.binding?.family==='structured'&&typeof this.api.binding?.setMode==='function';if(structuredDocumentMode){const canonicalSetMode=this.api.setMode.bind(this.api);this.api.setMode=mode=>{const result=canonicalSetMode(mode);projectToolbarModeState(document,{mode:this.api.state.surface.mode==='read'?'read':'edit'});return result};projectToolbarModeState(document,{mode:this.api.state.surface.mode==='read'?'read':'edit'})}document.addEventListener('click',async e=>{const target=eventTargetElement(e.target);const toolbarAction=structuredDocumentMode?target?.closest?.('[data-action="set-mode"],[data-action="explicit-save"],[data-action="toolbar-more"]'):null;if(toolbarAction){e.preventDefault();try{const action=toolbarAction.dataset.action;if(action==='set-mode'){this.api.setMode(toolbarAction.dataset.value);return}if(action==='explicit-save'){const receipt=await this.api.Commands.execute('document.commit',{route:'toolbar',reason:'explicit-save'});if(receipt?.ok===true&&(receipt.dirtyAfterCommit===true||receipt.workingStateRetained===true&&receipt.status==='NEWER_EDITS_PENDING'))this.projectSaveLifecycle('pending');else if(receipt?.ok===true&&receipt.persisted===true&&receipt.currentStateMatches!==false&&receipt.workingStateRetained!==true)this.projectExplicitSaveStatus('persisted');else if(receipt?.status==='SAVE_BOUNDARY_UNAVAILABLE')this.projectExplicitSaveStatus('unavailable');else this.projectExplicitSaveStatus('failed');return}if(action==='toolbar-more'){const rect=toolbarAction.getBoundingClientRect();this.menu([...new Set([...this.toolbarIds,'foundation.palette','foundation.settings'])],rect.left,rect.bottom,{invoker:toolbarAction,contextProvider:()=>this.toolbarContext()});return}}catch(err){this.status(err.message,'error')}return}const cmd=target?.closest?.('[data-foundation-command]');if(cmd){if(cmd.closest?.('#commandResults'))return;e.preventDefault();if((cmd.dataset.foundationCommand==='foundation.note'||cmd.dataset.foundationCommand==='foundation.notes')&&!this.noteCapability().enabled){const capability=this.noteCapability();this.status(`${capability.reason||capability.code} · ${capability.code}`,'info');return}const route=this.commandRoute(cmd),inMenu=!!cmd.closest('#foundationMenu'),menuContext=inMenu?this.menuContextProvider?.():null;if(inMenu&&JSON.stringify(menuContext)!==this.menuContextToken){this.closeMenu(true,'stale-context');this.status('CONTEXT_CHANGED_REOPEN_ACTIONS','info');return}if(cmd.dataset.foundationCommand!=='foundation.workspaceView')this.closeMenu(true,'command');try{const contextual=inMenu?(menuContext||{}):route==='toolbar'?this.toolbarContext():{};const result=this.api.Commands.execute(cmd.dataset.foundationCommand,{...contextual,invoker:cmd,route});if(result&&typeof result.then==='function')result.then(receipt=>{if(receipt?.ok===true&&receipt.persisted===true&&receipt.currentStateMatches!==false&&receipt.workingStateRetained!==true)this.projectSaveLifecycle('saved');}).catch(error=>this.status(this.preferences.values().locale==='ar'?'لم تكتمل العملية؛ التغييرات باقية في هذه الجلسة.':'The operation did not complete; changes remain in this session.','error'));}catch(err){this.status(err.message,'error')}return}const close=target?.closest?.('[data-foundation-close]');if(close){if(close.dataset.foundationClose==='palette')this.closeCommandPalette('explicit');else this.closeDialog('explicit');return}if(e.target===document.querySelector<HTMLElement>('#foundationDialog')&&this.dialogOutsideSafe)this.closeDialog('outside');if(e.target===document.querySelector<HTMLElement>('#commandBackdrop')){const id=(e.target as HTMLElement).id;if(!this.transients.record(id)||this.transients.canDismiss(id,'outside'))this.closeCommandPalette('outside')}});
    document.addEventListener('pointerdown',e=>{if(this.popover&&e.target instanceof Node&&!this.popover.contains(e.target)&&!(this.actionPresentation.topRecord()?.invoker?.matches?.('[data-foundation-command="foundation.workspaceView"],#workspaceViewButton,[data-workbench-more],[data-foundation-toolbar-more],[data-select-terminal-mode="container"]')&&this.actionPresentation.topRecord()?.invoker?.contains?.(e.target))&&this.transients.canDismiss(this.actionPresentation.topRecord()?.id||'','outside'))this.closeMenu(false,'outside')},true);
    document.addEventListener('keydown',e=>{if(e.isComposing)return;if(e.key==='Escape'){if(e.target instanceof Element&&e.target.matches('[role=combobox][aria-expanded=true]'))return;const dialog=document.querySelector<HTMLElement>('#foundationDialog');if(!dialog.hidden&&this.transients.canDismiss(dialog.id,'escape')){e.preventDefault();e.stopImmediatePropagation();this.closeDialog('escape');return}if(this.popover&&this.transients.canDismiss(this.actionPresentation.topRecord()?.id||'','escape')){e.preventDefault();e.stopImmediatePropagation();this.closeMenu(true,'escape');return}const command=document.querySelector<HTMLElement>('#commandBackdrop');if(command&&!command.hidden&&(!this.transients.record(command.id)||this.transients.canDismiss(command.id,'escape'))){e.preventDefault();e.stopImmediatePropagation();this.closeCommandPalette('escape');return}}if(this.popover&&!e.defaultPrevented&&!(e.target instanceof Element&&e.target.closest('[role=tree],input,select,textarea,[contenteditable=true]'))&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const a=[...this.popover.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];let i=a.findIndex(node=>node===document.activeElement);i=e.key==='Home'?0:e.key==='End'?a.length-1:(i+(e.key==='ArrowDown'?1:-1)+a.length)%a.length;a[i]?.focus()}},true);
  }
  openCommandPalette({invoker=document.activeElement,toggle=true}={}){this.closeMenu(false,'replace');return this.api.openCommandPalette({invoker,toggle});}
  closeCommandPalette(reason='explicit'){const bd=document.querySelector<HTMLElement>('#commandBackdrop');return bd?this.api.closeBackdrop(bd,{reason}):false;}
  status(message,tone='info'){const el=document.querySelector<HTMLElement>('#foundationStatus');el.textContent=message;el.dataset.tone=tone;clearTimeout(this.statusTimer);this.statusTimer=setTimeout(()=>el.textContent='',6000);}
  menu(ids,x,y,{contextProvider=null,invoker=null}:any={}){this.api.closePrimaryTransients();this.closeMenu(false,'replace');const el=document.querySelector<HTMLElement>('#foundationMenu');this.menuInvoker=invoker||(document.activeElement instanceof HTMLElement?document.activeElement:null);this.menuContextProvider=contextProvider||(()=>this.toolbarContext());const context=this.menuContextProvider();this.menuContextToken=JSON.stringify(context);const items=ids.map(id=>{const c=this.commands.commands.get(id);if(!c)return null;const registered=this.commands.availability(id,context),a=(id==='foundation.note'||id==='foundation.notes')&&!this.noteCapability().enabled?this.noteCapability():registered;return {id,label:this.commandLabel(c.label),group:(c as typeof c & {group?:string}).group||'',enabled:a.enabled,reason:a.reason||''}}).filter(Boolean);el.style.maxHeight='min(60vh, 480px)';el.style.overflowY='auto';el.innerHTML=this.actionPresentation.renderGenericMenu({title:this.text('contextActions'),items,dismissLabel:this.text('close')});el.hidden=false;el.querySelector<HTMLButtonElement>('[data-menu-dismiss]').onclick=()=>this.closeMenu(true,'explicit');this.popover=el;this.actionPresentation.openGenericMenu({element:el,invoker:this.menuInvoker,anchorRect:{left:x,right:x,top:y,bottom:y,width:0,height:0},fallbackFocus:()=>document.querySelector<HTMLElement>('#centerPane'),actionOwner:'SemanticCommandBus',onClose:()=>{el.hidden=true;if(this.popover===el)this.popover=null}});el.querySelector<HTMLElement>('summary,button.menuitem:not(:disabled)')?.focus({preventScroll:true});}
  closeMenu(focus=true,reason='explicit'){if(this.popover){const el=this.popover;this.popover=null;el.hidden=true;return this.actionPresentation.close('pw08:generic-action-menu',{restore:focus,reason})}return false;}
  dialog(title,body,{safeOutside=false,onMount=null}={}){this.closeMenu(false,'replace');this.api.closePrimaryTransients();const command=document.querySelector<HTMLElement>('#commandBackdrop');if(command&&!command.hidden)this.api.closeBackdrop(command,{restore:false,reason:'primary-reset'});const bd=document.querySelector<HTMLElement>('#foundationDialog');this.dialogOutsideSafe=safeOutside;document.querySelector<HTMLElement>('#foundationDialogTitle').textContent=title;bd.querySelector('.dialogbody').innerHTML=body;bd.querySelector('.dialogfoot [data-foundation-close]').textContent=T('إلغاء','Cancel');bd.querySelector('.dialoghead [data-foundation-close]').setAttribute('aria-label',T('إغلاق الحوار','Close dialog'));const invoker=document.activeElement;if(this.api.transients!==this.transients)this.transients.open(bd.id,{invoker,element:bd,kind:'dialog',modal:true,outsideDismiss:safeOutside,escapeDismiss:true,fallbackFocus:()=>document.querySelector<HTMLElement>('#centerPane')});this.api.openBackdrop(bd,invoker,{outsideDismiss:safeOutside,escapeDismiss:true});onMount?.(bd);return bd;}
  picker(title,body,{invoker=document.activeElement,onMount=null,onClose=null,compact=false}:any={}){
    let disposeMotion:(()=>void)|null=null;
    const disposers:(()=>void)[]=[];
    this.api.closePrimaryTransients();this.closeMenu(false,'replace');
    const el=document.querySelector<HTMLElement>('#foundationMenu');
    el.style.maxHeight='min(60vh, 420px)';el.style.overflowY='auto';
    el.setAttribute('role','dialog');el.setAttribute('aria-modal','false');el.setAttribute('aria-label',title);
    el.innerHTML=`<div class="menutitle">${esc(title)}</div><div class="context-picker">${body}</div><button class="menuitem" data-menu-dismiss>${T('إغلاق','Close')}</button>`;
    el.hidden=false;this.popover=el;
    this.actionPresentation.openGenericMenu({element:el,invoker,anchorRect:invoker?.getBoundingClientRect?.(),onClose:()=>{
      for(const dispose of disposers)dispose();
      disposeMotion?.();el.hidden=true;el.setAttribute('role','menu');
      if(this.popover===el)this.popover=null;onClose?.();
    }});
    el.querySelector('[data-menu-dismiss]').addEventListener('click',()=>this.closeMenu(true));
    onMount?.(el);
    for(const input of el.querySelectorAll<HTMLInputElement>('input[list]')){
      const source=input.list;
      if(!source?.options.length)continue;
      const listId=input.getAttribute('list')!;
      input.removeAttribute('list');
      const completion=mountContextualCompletion(input,{inline:true,tabCycle:true,
        candidates:query=>Array.from(source.options).filter(option=>[option.value,option.label].some(value=>value.toLowerCase().includes(query.toLowerCase()))).map(option=>({
          id:option.value,label:option.value,detail:option.label===option.value?'':option.label,record:option.value
        })),
        select:choice=>{input.value=choice.record;input.dispatchEvent(new Event('change',{bubbles:true}));}
      });
      disposers.push(()=>{completion.dispose();input.setAttribute('list',listId);});
    }
    if(!compact)disposeMotion=mountMovablePicker(el,this,title);
    el.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]),select:not([disabled]),button:not([disabled])')?.focus({preventScroll:true});
    return el;
  }
  inlineEdit({title,value,anchor,commit,onCommitted=null,onClose=null,attribute='data-inline-value',allowEmpty=false}:any){
    const target=typeof anchor==='function'?anchor:()=>anchor;
    const invoker=target()||document.activeElement;
    let pending=false,composing=false,finished=false,frame=0;
    const host=this.picker(title,`<form data-inline-form><input dir="auto" ${attribute} aria-label="${esc(title)}" autocomplete="off"><output data-inline-error role="status"></output><div class="btn-row"><button type="submit" class="btn">${T('حفظ','Save')}</button><button type="button" class="btn" data-inline-cancel>${T('إلغاء','Cancel')}</button></div></form>`,{invoker,onClose});
    host.dataset.inlineEditor='true';host.style.width='min(340px, calc(100vw - 24px))';
    const input=host.querySelector<HTMLInputElement>('input'),error=host.querySelector<HTMLOutputElement>('output'),form=host.querySelector('form');input.value=value;input.select();
    this.transients.setDismissalPolicy('pw08:generic-action-menu',{outsideDismiss:false,escapeDismiss:true});
    const follow=()=>{if(this.popover!==host||host.hidden){cancelAnimationFrame(frame);return;}const node=target();if(node?.isConnected&&!host.dataset.pickerMoved)this.actionPresentation.placeAnchored(host,node.getBoundingClientRect());frame=requestAnimationFrame(follow);};follow();
    input.addEventListener('compositionstart',()=>composing=true);input.addEventListener('compositionend',()=>composing=false);
    form.onsubmit=async event=>{event.preventDefault();if(pending||composing||finished)return;const text=input.value;if(!allowEmpty&&!text.trim()){error.textContent=T('أدخل عنوانًا صالحًا.','Enter a valid title.');input.focus();return;}pending=true;host.setAttribute('aria-busy','true');
      try{this.transients.setDismissalPolicy('pw08:generic-action-menu',{escapeDismiss:false});const result=await commit(text);if(result?.ok===false||result?.persisted===false)throw Error(result.reason||result.code||'SAVE_UNCONFIRMED');finished=true;if(this.popover===host&&host.isConnected&&!host.hidden){const restore=host.contains(document.activeElement)||document.activeElement===document.body;this.closeMenu(restore,'inline-committed');const liveTarget=target();if(restore&&liveTarget?.isConnected)liveTarget.focus?.({preventScroll:true});}onCommitted?.(result);}
      catch(failure){error.textContent=String(failure.message||failure);if(this.popover===host&&host.contains(document.activeElement))input.focus();}
      finally{pending=false;host.removeAttribute('aria-busy');if(!finished&&this.popover===host)this.transients.setDismissalPolicy('pw08:generic-action-menu',{escapeDismiss:true});}
    };
    host.querySelector<HTMLButtonElement>('[data-inline-cancel]').onclick=()=>{if(!pending){this.closeMenu(true,'inline-cancel');const liveTarget=target();if(liveTarget?.isConnected)liveTarget.focus?.({preventScroll:true});}};
    input.addEventListener('keydown',event=>{if(event.isComposing||composing)return;if(event.key==='Escape'&&pending){event.preventDefault();event.stopPropagation();}if(event.key==='Enter'&&event.keyCode===229)event.preventDefault();});
    return {host,input,blurPolicy:'PRESERVE_DRAFT',tabPolicy:'MOVE_WITHIN_NONMODAL_FORM'};
  }
  activeDepartureDialog=null;
  retireUnsavedDecision(intent){if(this.activeDepartureDialog?.intent===intent)this.activeDepartureDialog.cancel('SUPERSEDED');}
  unsavedDecision({save,discard,leave,message=null,canLeave=()=>true,isCurrent=()=>true,intent=null}:any){
    if(!isCurrent())return Promise.resolve({ok:false,decision:'SUPERSEDED'});
    return new Promise(resolve=>{
      let finishing=false;
      const root=this.dialog(T('تغييرات غير محفوظة','Unsaved changes'),`<p role="status" data-departure-status>${esc(message||T('احفظ التغييرات أو تجاهلها أو ألغِ المغادرة.','Save changes, discard them, or cancel departure.'))}</p><div class="btn-row"><button class="btn" data-departure-save>${T('حفظ ومتابعة','Save & Continue')}</button><button class="btn" data-departure-discard>${T('تجاهل التغييرات ومتابعة','Discard Changes & Continue')}</button><button class="btn" data-departure-stay>${T('البقاء هنا','Stay')}</button></div>`,{safeOutside:false});
      const status=root.querySelector('[data-departure-status]');
      const owned=()=>!root.hidden&&status.isConnected;
      const live=()=>owned()&&isCurrent();
      const finish=(result,close=false)=>{if(finishing)return;finishing=true;observer.disconnect();if(this.activeDepartureDialog?.cancel===cancel)this.activeDepartureDialog=null;if(close&&owned())this.closeDialog();resolve(result);};
      const cancel=(decision='CANCELED')=>finish({ok:false,decision},true);
      const observer=new MutationObserver(()=>{if(!live()&&!finishing)finish({ok:false,decision:isCurrent()?'CANCELED':'SUPERSEDED'},!isCurrent());});
      if(intent)this.activeDepartureDialog={intent,cancel};
      observer.observe(root,{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true});
      const run=async(action,decision)=>{
        if(!live()){cancel(isCurrent()?'CANCELED':'SUPERSEDED');return;}
        const controls=[...root.querySelectorAll<HTMLButtonElement>('[data-departure-save],[data-departure-discard]')];
        controls.forEach(button=>button.disabled=true);
        try{
          const receipt=await action();
          if(!live()){cancel(isCurrent()?'CANCELED':'SUPERSEDED');return;}
          if(receipt?.ok!==true)throw Error(receipt?.code||receipt?.status||'PRESERVATION_UNRESOLVED');
          if(!canLeave())throw Error('NEWER_CHANGES_RETAINED');
          const started=await leave(live),result=started?.completion?await started.completion:started;
          if(!live()){cancel(isCurrent()?'CANCELED':'SUPERSEDED');return;}
          if(result?.ok!==true&&result?.dispatched!==true)throw Error(result?.code||result?.status||'DEPARTURE_UNCONFIRMED');
          finish({ok:result?.ok===true,dispatched:result?.dispatched===true,decision,result},true);
        }catch(error){
          if(finishing)return;
          if(live())status.textContent=T('تعذر إكمال الإجراء. راجع السبب وأعد المحاولة أو ابق هنا. ','The action could not finish. Review the reason and retry, or stay here. ')+String(error.message);
          else cancel(isCurrent()?'CANCELED':'SUPERSEDED');
        }finally{controls.forEach(button=>button.disabled=false);}
      };
      root.querySelector<HTMLButtonElement>('[data-departure-save]').onclick=()=>void run(save,'SAVED');root.querySelector<HTMLButtonElement>('[data-departure-discard]').onclick=()=>void run(discard,'DISCARDED');root.querySelector<HTMLButtonElement>('[data-departure-stay]').onclick=()=>{if(live())this.closeDialog();};
    });
  }

  closeDialog(reason='explicit'){const bd=document.querySelector<HTMLElement>('#foundationDialog');const shared=this.api.transients===this.transients;this.api.closeBackdrop(bd,{reason});if(!shared&&this.transients.record(bd.id))this.transients.close(bd.id,{restore:true,reason});}
  toolbar(ids:string[],options={}){this.toolbarIds=[...new Set(ids||[])];this.bindToolbarContext(options,{refresh:false});return this.refreshToolbar();}
  inspector(html){const d=this.region('RIGHT',{html,label:'Context'});if(!d)return;const payload=this.toolbarContext();d.querySelectorAll<HTMLButtonElement>('[data-foundation-command]').forEach(b=>{const a=this.commands.availability(b.dataset.foundationCommand,payload);b.disabled=!a.enabled;b.title=a.reason||''});}
  inspectorDescriptor(provider){this.inspector(this.inspectorPresentation.render(provider));}
  restoreInspector(){const p=document.querySelector<HTMLElement>('#rightPane .pbody');if(p?.dataset.sharedActiveRegion){this.bindActiveRegion(p,this.regionHosts.get('RIGHT'));return;}[...p.children].forEach(c=>{if(c instanceof HTMLElement)c.hidden=c.id==='domainContext'});this.api.renderInspector();}
  applyPreferences(){const p=this.preferences.values();const focusExit=document.querySelector<HTMLElement>('[data-focus-exit-control]');if(focusExit){focusExit.setAttribute('aria-label',this.text('exitFocus'));focusExit.title=this.text('exitFocus');}const theme=p.themeBehavior==='system'?(globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.matches?p.systemDarkTheme:'light'):p.theme;document.documentElement.dataset.theme=theme;document.body.dataset.theme=theme;const direction=p.chromeDirection==='auto'?(p.locale==='ar'?'rtl':'ltr'):p.chromeDirection;document.documentElement.dir=direction;document.documentElement.lang=p.locale;document.body.dataset.foundationDirection=direction;this.api.applyPreferenceSnapshot({preferences:p});document.body.dataset.foundationToolbar=p.toolbar;document.body.dataset.toolbarOrder=p.toolbarOrder;document.body.dataset.density=p.density;document.documentElement.style.setProperty('--foundation-scale',String(p.scale));document.documentElement.style.setProperty('--ui',`${p.font},system-ui,Arial,sans-serif`);document.querySelector<HTMLElement>('#editorDocument').style.textAlign=p.alignment;document.body.dataset.contentDirection=p.contentDirection;document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el=>el.textContent=this.text(el.dataset.i18n));document.querySelectorAll<HTMLElement>('[data-pane-toggle="left"],[data-region="left"]').forEach(el=>{el.setAttribute('aria-label',p.locale==='ar'?'إظهار أو إخفاء البنية':'Show or hide Structure');el.title=p.locale==='ar'?'إظهار أو إخفاء البنية':'Show or hide Structure'});document.querySelectorAll<HTMLElement>('[data-pane-toggle="right"],[data-region="right"]').forEach(el=>{el.setAttribute('aria-label',p.locale==='ar'?'إظهار أو إخفاء السياق':'Show or hide Context');el.title=p.locale==='ar'?'إظهار أو إخفاء السياق':'Show or hide Context'});const chromeCopy=p.locale==='ar'?{read:'قراءة',edit:'تحرير',save:'حفظ',view:'عرض مساحة العمل',fold:'طي الكل',structure:'البنية',context:'السياق',skip:'تجاوز التنقل إلى المستند'}:{read:'Read',edit:'Edit',save:'Save',view:'Workspace view',fold:'Collapse all',structure:'Structure',context:'Context',skip:'Skip to document'};document.querySelectorAll<HTMLElement>('[data-action="set-mode"]').forEach(node=>node.textContent=chromeCopy[node.dataset.value]);for(const [selector,label] of [['[data-action="explicit-save"] .lbl',chromeCopy.save],['#workspaceViewButton .lbl',chromeCopy.view],['#toggleAllWorkspaceLabel',chromeCopy.fold],['#leftLocalReveal [data-pane-toggle-label]',chromeCopy.structure],['#rightLocalReveal [data-pane-toggle-label]',chromeCopy.context],['a.skiplink',chromeCopy.skip]]){const node=document.querySelector<HTMLElement>(selector);if(node)node.textContent=label;}const bottomTitle=document.querySelector<HTMLElement>('#bottomShelf .bottomtitle');if(bottomTitle&&['عمل عميق','Deep work'].includes(bottomTitle.textContent.trim()))bottomTitle.textContent=p.locale==='ar'?'عمل عميق':'Deep work';this.refreshToolbar();this.applyNoteCapability();if(this.saveStatusState)this.projectExplicitSaveStatus(this.saveStatusState);else if(document.querySelector<HTMLElement>('#saveStatus')?.dataset.state==='clean')projectSaveStatus(document,{state:'clean',label:p.locale==='ar'?'لا تغييرات محلية':'No local changes'});this.onPreferences?.(p);const palette=document.querySelector<HTMLElement>('#commandBackdrop');if(palette&&!palette.hidden)this.api.renderCommandResults(palette.querySelector<HTMLInputElement>('#commandSearch')?.value||'');this.toolbarGeometry?.apply();applyGuidancePolicy(document,p.guidance);this.workspaceView?.apply();}
  settings(){return this.commands.execute('foundation.settings',{route:'workspace-foundation-settings-delegate',invoker:document.activeElement});}
}
