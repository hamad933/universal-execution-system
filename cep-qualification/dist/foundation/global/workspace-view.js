import {readWorkspaceView,workspaceVisibility,WORKSPACE_VIEW_CONTRACT} from './preferences/workspace-view.js';
import {productText as T} from './preferences/language-policy.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const entries=[
 ['toolbar','chrome','الشريط المشترك','Shared toolbar','.toolbar,.foundation-global,#domainToolbar'],
 ['globalNavigation','chrome','التنقل العام','Global navigation','.foundation-shell > .global-shell-primary'],
 ['surfaceNavigation','chrome','تنقل السطح','Surface navigation','.global-shell-contextbar,.global-shell-area-nav,.global-shell-history'],
 ['breadcrumbs','chrome','مسار السياق','Breadcrumbs','.global-shell-breadcrumbs'],
 ['left','panes','البنية / يسار','Structure / Left','#leftPane,#leftResizer,#leftCollapsedRail'],
 ['right','panes','السياق / يمين','Context / Right','#rightPane,#rightResizer'],
 ['top','panes','السياق العلوي','Top context','#topBanner'],
 ['bottom','panes','اللوحة السفلية','Bottom panel','#bottomShelf'],
 ['localNavigation','navigation','تنقل العرض المحلي','Local view navigation','[data-local-navigation]'],
 ['contextToolbar','actions','أدوات السياق','Context toolbar','[data-tree-authoring],.spatial-contextual-tools,[data-contextual-toolbar]'],
 ['selectionToolbar','actions','أدوات التحديد','Selection toolbar','#selectionToolbar,#blockSelectionToolbar,[data-structured-selection-toolbar],.spatial-selection-tools'],
 ['minimap','aids','الخريطة المصغرة','Minimap','.minimap,.minimap-fit'],
 ['grid','aids','الشبكة','Grid','[data-spatial-world] > rect[fill^="url("]'],
 ['legend','aids','مفتاح العرض','Legend','[data-workbench-aid]'],
 ['quickNotes','utilities','الملاحظات السريعة','Quick notes','#quickNotesPane'],
 ['stickyNotes','utilities','الملاحظات اللاصقة','Sticky notes','#stickyNoteHost'],
 ['terminal','utilities','لوحة الطرفية','Terminal panel','[data-operational-motion-owner=OperationalTerminalHost]']
].map(([id,group,ar,en,selector])=>({id,group,ar,en,selector}));
const nativeKeys={toolbar:['toolbarCollapsed','toolbarHeight','toolbar','toolbarOrder'],left:['left','leftWidth'],right:['right','rightWidth'],bottom:['bottomHeight'],localNavigation:['localNavigationCollapsed','localNavigationHeight'],grid:['grid'],minimap:['minimap'],legend:['workbenchLegend']};
const groups=[['chrome','الواجهة العامة','Global chrome'],['panes','لوحات مساحة العمل','Workspace panes'],['navigation','تنقل العرض المحلي','Local navigation'],['actions','أشرطة الأدوات','Toolbars and actions'],['aids','مكونات العرض','View components'],['utilities','الأدوات العائمة والمثبتة','Floating and docked utilities']];

/** One presenter under WorkspaceFoundation; preferences, panes, utilities and data keep their owners. */
export class WorkspaceViewPresentation {
          contract=WORKSPACE_VIEW_CONTRACT;
         style                 ;
         menu                 =null;
         focusSnapshot                                                                                                                                            =null;
         focusGeneration=0;
         workspace    ;
 constructor(workspace    ){
  this.workspace=workspace;
  this.style=document.createElement('style');this.style.dataset.workspaceViewStyle='true';document.head.append(this.style);
  const recovery=document.createElement('button');recovery.type='button';recovery.className='btn workspace-view-recovery';recovery.dataset.foundationCommand='foundation.workspaceView';recovery.setAttribute('aria-label',T('عرض مساحة العمل واستعادة الواجهة','Workspace view and recover layout'));recovery.textContent='▦';document.body.append(recovery);
  workspace.preferences.subscribe(()=>{workspace.applyPreferences();this.refreshMenu();});
 }
         available(){return entries.filter(entry=>(!['quickNotes','stickyNotes'].includes(entry.id)||this.workspace.noteCapability().enabled)&&(document.querySelector(entry.selector)||(entry.id==='grid'&&document.querySelector('.spatial-canvas'))));}
         scopeKey(scope){return scope==='global'?'workspaceViewGlobal':'workspaceViewSurface';}
         values(){return this.workspace.preferences.values();}
         state(scope){return readWorkspaceView(this.values()[this.scopeKey(scope)]);}
         async write(scope,state){
  const prefs=this.workspace.preferences,key=this.scopeKey(scope);prefs.set(key,JSON.stringify(state),scope==='global'?'global':'surface:'+prefs.context.surface);
  this.workspace.applyPreferences();this.refreshMenu();const receipt=await prefs.flush();
  if(receipt?.ok!==true||!prefs.persistence.durable)throw Error(receipt?.code||'WORKSPACE_VIEW_SAVE_UNCONFIRMED');
  return receipt;
 }
         terminal(){const f=(window       ).CEPFoundation;return [f?.operational,f?.nodeSessionRoute?.terminal,f?.nodeSessionRoute?.nativeTerminal].find(host=>host?.root?.isConnected&&host?.owner);}
         utilities(){
  const f=(window       ).CEPFoundation,notes=[...document.querySelectorAll             ('.stickynote[data-note-id]')].filter(n=>!n.hidden).map(n=>({id:n.dataset.noteId,title:n.querySelector('[data-note-title]')?.textContent||n.dataset.noteId})),terminal=this.terminal();
  return `${notes.map(note=>{const state=f?.noteRuntime?.windowOwner?.window(note.id);if(!state)return '';const geometry=state.geometry;return `<details data-workspace-note="${esc(note.id)}"><summary>${esc(note.title)}</summary><button type="button" data-workspace-note-pin="${esc(note.id)}" aria-pressed="${!!state.pinned}">${T('تثبيت / إلغاء التثبيت','Pin / unpin')}</button><fieldset><legend>${T('الموضع والحجم','Position and size')}</legend>${['x','y','width','height'].map(key=>`<label>${key}<input type="number" data-workspace-note-geometry="${key}" value="${geometry[key]}"></label>`).join('')}<button type="button" data-workspace-note-apply="${esc(note.id)}">${T('تطبيق','Apply')}</button></fieldset></details>`;}).join('')}${terminal?`<details open data-workspace-terminal><summary>${T('عرض الطرفية','Terminal presentation')}</summary><button type="button" data-workspace-terminal-placement="bottom">${T('إرساء','Dock')}</button><button type="button" data-workspace-terminal-placement="floating">${T('عائم','Float')}</button><button type="button" data-workspace-terminal-pin aria-pressed="${!!terminal.owner.snapshot().chrome.pinned}">${T('تثبيت / إلغاء','Pin / unpin')}</button>${terminal.onGeometryRequest?`<button type="button" data-workspace-terminal-geometry>${T('تحريك / حجم','Move / resize')}</button>`:''}</details>`:''}`;
 }
         async resetNative(ids,scope){const prefs=this.workspace.preferences,keys=[...new Set(ids.flatMap(id=>nativeKeys[id]||[]))]            ;if(keys.length)prefs.resetMany(keys,scope==='global'?'global':'surface:'+prefs.context.surface);const receipt=await prefs.flush();if(receipt?.ok!==true)throw Error(receipt?.code);}
 async setComponent(id,mode,scope='surface'){
  if(['left','right'].includes(id)&&mode==='show'&&this.workspace.api.effectivePaneState(id)!=='open'&&(this.workspace.api.panes?.snapshot?.().responsiveBand||document.body.dataset.responsiveBand)!=='wide')this.workspace.api.togglePane(id);
  const state=this.state(scope);if(mode==='reset'){delete state.components[id];await this.resetNative([id],scope);}else state.components[id]=mode;
  return this.write(scope,state);
 }
 apply(){
  const values=this.values(),rules=[];
  for(const entry of entries){const projection=workspaceVisibility(values,entry.id);document.body.setAttribute('data-workspace-'+entry.id.toLowerCase(),projection.mode);if(projection.mode==='hide')rules.push(`body[data-consumer][data-workspace-${entry.id.toLowerCase()}="hide"] :is(${entry.selector}){display:none!important}`);}
  if(workspaceVisibility(values,'toolbar').mode==='hide')rules.push(':root{--toolbar-live:0px!important}');
  if(workspaceVisibility(values,'globalNavigation').mode==='hide'&&workspaceVisibility(values,'surfaceNavigation').mode==='hide')rules.push('.foundation-shell{display:none!important}');
  this.style.textContent=rules.join('\n');
  document.querySelectorAll             ('[data-local-navigation]').forEach(nav=>nav.dispatchEvent(new Event('workspace-view-preferences')));
  this.refreshMenu();
 }
         spatialView(){const view=(window       ).CEPFoundation?.spatialTools?.view?.();return view?.host?.isConnected&&view.svg?.getClientRects().length?view:null;}
 toggleFocus(){
  const entering=!this.workspace.api.state.surface.focusMode,generation=++this.focusGeneration;
  if(entering){const selection=getSelection(),range=selection?.rangeCount?selection.getRangeAt(0).cloneRange():null;
   const nodes=[...document.querySelectorAll             ('#centerPane,#editorDocument,#blockList,#leftPane,#rightPane,#bottomShelf,[data-local-navigation],.vis-body,.treebody,.stickynote .snbody')],view=this.spatialView();
   this.focusSnapshot={active:document.activeElement               ,range,scroll:nodes.map(node=>({node,x:node.scrollLeft,y:node.scrollTop})),viewport:view?.suspendViewportReframe?{view,resume:view.suspendViewportReframe()}:null};
  }
  const snapshot=this.focusSnapshot,view=!entering?this.spatialView():null,resumeNewView=view&&view!==snapshot?.viewport?.view?view.suspendViewportReframe?.():null;
  const result=this.workspace.api.toggleFocus();this.workspace.applyPreferences();
  if(!entering){this.focusSnapshot=null;document.body.getBoundingClientRect();
   const animations=document.getAnimations().filter(animation=>{const target=(animation.effect                  )?.target                ;return animation.playState==='running'&&Number.isFinite(animation.effect?.getComputedTiming().endTime)&&target?.matches('.app,.frame,.stage,.pane,.foundation-shell,.toolbar,#topBanner,#bottomShelf,[data-local-navigation],[data-local-navigation-allocation]');});
   void Promise.allSettled(animations.map(animation=>animation.finished)).then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    try{if(generation!==this.focusGeneration||this.workspace.api.state.surface.focusMode)return;
     for(const item of snapshot?.scroll||[])if(item.node.isConnected){item.node.scrollLeft=item.x;item.node.scrollTop=item.y;}
     if(snapshot?.active?.isConnected&&snapshot.active.getClientRects().length)snapshot.active.focus({preventScroll:true});
     if(snapshot?.range?.startContainer.isConnected&&snapshot.range.endContainer.isConnected){const selection=getSelection();selection.removeAllRanges();selection.addRange(snapshot.range);}
    }finally{snapshot?.viewport?.resume();resumeNewView?.();}
   })));
  }
  return result;
 }

         effective(entry){
  if(['left','right'].includes(entry.id))return this.workspace.api.effectivePaneState?.(entry.id)==='open';
  return [...document.querySelectorAll             (entry.selector)].some(node=>node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden');
 }
         refreshMenu(){
  if(!this.menu?.isConnected||this.menu.hidden)return;
  const values=this.values(),scope=(this.menu.querySelector('[data-workspace-scope]')                     )?.value||'surface',state=this.state(scope);
  for(const entry of this.available()){
   const select=this.menu.querySelector                   (`[data-workspace-component="${entry.id}"]`);if(select&&document.activeElement!==select)select.value=state.components[entry.id]||'auto';
   const output=this.menu.querySelector             (`[data-workspace-effective="${entry.id}"]`),projection=workspaceVisibility(values,entry.id);if(output)output.textContent=(this.effective(entry)?T('ظاهر','Visible'):T('مخفي','Hidden'))+' · '+(this.workspace.api.state.surface.focusMode?T('تركيز','Focus'):projection.source);
  }
  // A transient toolbar being closed does not mean its preference group is
  // disabled. Reflect the configured gate; report current visibility above.
  const globalState=readWorkspaceView(values.workspaceViewGlobal),surfaceState=readWorkspaceView(values.workspaceViewSurface);
  for(const [group] of groups){const children=this.available().filter(e=>e.group===group),count=children.filter(e=>workspaceVisibility(values,e.id).mode!=='hide').length,input=this.menu.querySelector                  (`[data-workspace-group="${group}"]`);if(input){input.checked=(surfaceState.groups[group]??globalState.groups[group]??'show')!=='hide';input.indeterminate=input.checked&&count>0&&count<children.length;input.setAttribute('aria-checked',input.indeterminate?'mixed':String(input.checked));}}
 }
 open(invoker=document.activeElement){
  if(this.menu?.isConnected&&!this.menu.hidden){this.workspace.closeMenu();this.menu=null;return {ok:true,status:'WORKSPACE_VIEW_CLOSED'};}
  const eligible=this.available(),prefs=this.workspace.preferences;
  const sizing=entry=>['left','right'].includes(entry.id)?`<label>${T('العرض','Width')}<input data-workspace-size="${entry.id}Width" type="number" min="1" max="${entry.id==='left'?420:520}" value="${this.values()[entry.id+'Width']}"></label>`:entry.id==='localNavigation'?`<label>${T('الارتفاع المفضل','Preferred height')}<input data-workspace-size="localNavigationHeight" type="number" min="36" max="600" value="${this.values().localNavigationHeight}"></label><button type="button" data-workspace-local-toggle>${T('طي / إعادة فتح','Collapse / reopen')}</button>`:'';
  const body=`<section data-workspace-view data-workspace-owner="WorkspaceFoundation"><label>${T('بحث المكونات','Find components')}<input type="search" data-workspace-search></label><label>${T('نطاق التغيير','Change scope')}<select data-workspace-scope><option value="surface">${T('السطح الحالي','Current surface')}</option><option value="global">${T('عام لكل الأسطح','Global for all surfaces')}</option></select></label><p>${T('تلقائي يتبع تفضيلات المالك والعرض المتجاوب. إخفاء المجموعة يحفظ خيارات عناصرها.','Auto follows owner preferences and responsive layout. Hiding a group preserves its child choices.')}</p>
  ${groups.map(([id,ar,en])=>{const children=eligible.filter(e=>e.group===id);if(!children.length)return '';return `<details data-workspace-group-section="${id}" open><summary>${esc(T(ar,en))}</summary><div class="workspace-view-group-actions"><label><input type="checkbox" data-workspace-group="${id}">${T('إظهار المجموعة','Show group')}</label><button type="button" data-workspace-all="${id}:show">${T('إظهار الكل','Show all')}</button><button type="button" data-workspace-all="${id}:hide">${T('إخفاء الكل','Hide all')}</button><button type="button" data-workspace-reset-group="${id}">${T('إعادة ضبط المجموعة','Reset group')}</button></div><ul>${children.map(e=>`<li data-workspace-row="${e.id}"><div><label>${esc(T(e.ar,e.en))}<select data-workspace-component="${e.id}" aria-label="${esc(T(e.ar,e.en))}"><option value="auto">${T('تلقائي','Auto')}</option><option value="show">${T('إظهار','Show')}</option><option value="hide">${T('إخفاء','Hide')}</option></select></label><small data-workspace-effective="${e.id}"></small><button type="button" data-workspace-reset="${e.id}" aria-label="${esc(T('إعادة ضبط ','Reset ')+T(e.ar,e.en))}">↺</button></div>${sizing(e)}</li>`).join('')}</ul></details>`;}).join('')}
  ${this.utilities()}
  <details open><summary>${T('ملفات العرض والكثافة','Layout profiles and density')}</summary><label>${T('ملف العرض','Profile')}<select data-workspace-profile><option value="">${T('اختر ملفًا','Choose profile')}</option>${[['preset-default','افتراضي','Default'],['focus','تركيز مؤقت','Temporary focus'],['preset-editing','تحرير','Editing'],['preset-exploration','استكشاف','Exploration'],['preset-presentation','عرض','Presentation'],['preset-custom','مخصص','Custom'],...Object.entries(prefs.profiles).map(([id,p]    )=>[id,p.title,p.title])].map(([id,ar,en])=>`<option value="${esc(id)}">${esc(T(ar,en))}</option>`).join('')}</select></label><label>${T('الكثافة','Density')}<select data-workspace-setting="density">${['compact','comfortable','relaxed'].map(v=>`<option ${this.values().density===v?'selected':''}>${v}</option>`).join('')}</select></label><label>${T('ترتيب الأدوات','Toolbar order')}<select data-workspace-setting="toolbarOrder">${['standard','domain-first'].map(v=>`<option ${this.values().toolbarOrder===v?'selected':''}>${v}</option>`).join('')}</select></label><input data-workspace-profile-title aria-label="${T('اسم ملف محفوظ','Saved profile name')}"><button type="button" data-workspace-save-profile>${T('حفظ ملف العرض','Save layout profile')}</button></details>
  <div class="workspace-view-recovery-actions"><button type="button" data-workspace-reset-surface>${T('إعادة ضبط السطح الحالي','Reset current surface')}</button><button type="button" data-workspace-reset-global>${T('إعادة ضبط العرض العام','Reset global layout')}</button><button type="button" data-workspace-recover>${T('استعادة الواجهة','Recover layout')}</button><button type="button" data-workspace-focus>${this.workspace.api.state.surface.focusMode?T('إنهاء التركيز','Exit focus'):T('تركيز','Focus')}</button></div><output data-workspace-result role="status"></output></section>`;
  this.menu=this.workspace.picker(T('عرض مساحة العمل','Workspace view'),body,{invoker,onClose:()=>{this.menu=null;},onMount:root=>{
   this.menu=root;const scope=()=>root.querySelector('[data-workspace-scope]').value;
   const run=async(work,persisted=true)=>{const output=root.querySelector('[data-workspace-result]');try{output.textContent=persisted?T('جارٍ الحفظ','Saving'):T('جارٍ التطبيق','Applying');await work();output.textContent=persisted?T('حُفظ العرض','Layout saved'):T('طُبق العرض في الجلسة','Presentation applied in this session');}catch(error){output.textContent=String(error.message||error);this.workspace.status(String(error.message||error),'error');}this.refreshMenu();};
   root.addEventListener('change',event=>{const target=event.target                    ;
    if(target.matches('[data-workspace-scope]'))return this.refreshMenu();
    if(target.matches('[data-workspace-component]'))return void run(()=>this.setComponent(target.dataset.workspaceComponent,target.value,scope()));
    if(target.matches('[data-workspace-group]'))return void run(()=>{const state=this.state(scope());state.groups[target.dataset.workspaceGroup]=target.checked?'show':'hide';return this.write(scope(),state);});
    if(target.matches('[data-workspace-size],[data-workspace-setting]'))return void run(async()=>{prefs.set(target.dataset.workspaceSize||target.dataset.workspaceSetting,target.dataset.workspaceSize?Number(target.value):target.value,scope()==='global'?'global':'surface:'+prefs.context.surface);this.workspace.applyPreferences();const result=await prefs.flush();if(result?.ok!==true)throw Error(result?.code);});
    if(target.matches('[data-workspace-profile]'))return void run(async()=>{if(!target.value)return;if(target.value==='focus'){if(!this.workspace.api.state.surface.focusMode)this.toggleFocus();return;}prefs.applyProfile(target.value);this.workspace.applyPreferences();const r=await prefs.flush();if(r?.ok!==true)throw Error(r?.code);});
   });
   root.addEventListener('click',event=>{const target=(event.target           ).closest                   ('button');if(!target)return;
    if(target.dataset.workspaceNotePin)return void run(async()=>{const f=(window       ).CEPFoundation,id=target.dataset.workspaceNotePin,state=f.noteRuntime.windowOwner.window(id);await f.notesCatalog.setPinned(id,!state.pinned);target.setAttribute('aria-pressed',String(f.noteRuntime.windowOwner.window(id).pinned));},false);
    if(target.dataset.workspaceNoteApply)return void run(async()=>{const f=(window       ).CEPFoundation,id=target.dataset.workspaceNoteApply,section=target.closest('[data-workspace-note]'),geometry={};for(const input of section.querySelectorAll                  ('[data-workspace-note-geometry]'))geometry[input.dataset.workspaceNoteGeometry]=Number(input.value);if(!Object.values(geometry).every(Number.isFinite))throw Error('INVALID_WINDOW_GEOMETRY');f.noteRuntime.windowOwner.setGeometry(id,geometry,{reason:'workspace-view'});this.workspace.api.syncNoteFromCanonical?.(id);this.workspace.api.renderNotes();},false);
    if(target.matches('[data-workspace-terminal-placement],[data-workspace-terminal-pin],[data-workspace-terminal-geometry]'))return void run(async()=>{const terminal=this.terminal();if(!terminal)throw Error('TERMINAL_PRESENTATION_CHANGED');if(target.dataset.workspaceTerminalPlacement){terminal.owner.setLayout('single');terminal.owner.setPlacement(target.dataset.workspaceTerminalPlacement);}else if(target.hasAttribute('data-workspace-terminal-pin')){terminal.owner.setPinned(!terminal.owner.snapshot().chrome.pinned);target.setAttribute('aria-pressed',String(terminal.owner.snapshot().chrome.pinned));}else return terminal.onGeometryRequest?.(terminal.owner.snapshot().chrome.geometry);terminal.render();},false);
    if(target.dataset.workspaceReset)return void run(()=>this.setComponent(target.dataset.workspaceReset,'reset',scope()));
    if(target.dataset.workspaceAll)return void run(()=>{const [group,mode]=target.dataset.workspaceAll.split(':'),state=this.state(scope());state.groups[group]='show';for(const e of eligible.filter(e=>e.group===group))state.components[e.id]=mode                 ;return this.write(scope(),state);});
    if(target.dataset.workspaceResetGroup)return void run(()=>{const group=target.dataset.workspaceResetGroup,state=this.state(scope());delete state.groups[group];const ids=eligible.filter(e=>e.group===group).map(e=>e.id);for(const id of ids)delete state.components[id];return this.resetNative(ids,scope()).then(()=>this.write(scope(),state));});
    if(target.matches('[data-workspace-local-toggle]'))return void run(async()=>{const collapsed=document.querySelector('[data-local-navigation]')?.getAttribute('data-collapsed')!=='true';prefs.set('localNavigationCollapsed',collapsed,'surface:'+prefs.context.surface);const state=this.state('surface');state.groups.navigation='show';state.components.localNavigation=collapsed?'hide':'show';await this.write('surface',state);this.workspace.applyPreferences();});
    if(target.matches('[data-workspace-save-profile]'))return void run(async()=>{const result=prefs.saveProfile(root.querySelector('[data-workspace-profile-title]').value);const r=await prefs.flush();if(r?.ok!==true)throw Error(r?.code);const option=document.createElement('option');option.value=result.profileId;option.textContent=prefs.profiles[result.profileId].title;root.querySelector('[data-workspace-profile]').append(option);});
    if(target.matches('[data-workspace-focus]'))return void this.toggleFocus();
    if(target.matches('[data-workspace-reset-surface],[data-workspace-reset-global],[data-workspace-recover]'))return void run(async()=>{const global=target.matches('[data-workspace-reset-global]'),recover=target.matches('[data-workspace-recover]'),state={version:1,components:{},groups:{}};await this.resetNative(eligible.map(e=>e.id),global?'global':'surface');await this.write(global?'global':'surface',state);if(recover){await this.write('global',state);if(this.workspace.api.state.surface.focusMode)this.toggleFocus();for(const key of ['toolbarCollapsed','localNavigationCollapsed'])prefs.set(key,false,'surface:'+prefs.context.surface);this.workspace.applyPreferences();await prefs.flush();}});
   });
   root.querySelector('[data-workspace-search]').oninput=event=>{const query=event.target.value.trim().toLocaleLowerCase();for(const e of eligible){const item=root.querySelector(`[data-workspace-row="${e.id}"]`);item.hidden=!!query&&!`${e.ar} ${e.en}`.toLocaleLowerCase().includes(query);}for(const section of root.querySelectorAll('[data-workspace-group-section]')){section.hidden=!!query&&![...section.querySelectorAll('[data-workspace-row]')].some((row            )=>!row.hidden);if(query)section.open=true;}};
  }});
  this.refreshMenu();return {ok:true,status:'WORKSPACE_VIEW_OPEN',owner:this.contract.owner};
 }
}
