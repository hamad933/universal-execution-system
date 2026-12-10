import {placeAnchoredOverlay} from '../../global/anchored-overlay.js';
import {paletteSwatches,bindSelectionPalettes} from './selection-palette.js';
import {TransientHostOwner,TRANSIENT_HOST_OWNER} from '../../global/transient-host.js';
import {TRANSIENT_FOCUS_OWNER} from '../../global/transient-focus.js';
import type {TransientFocusOwner} from '../../global/transient-focus.js';
import {productText as T} from '../../global/preferences/language-policy.js';

/** One adjacent submenu grammar for structured and domain command descriptors. */
export function placeAdjacentCommandPanel(details){
 const panel=details.querySelector(':scope>.menu-flyout-panel'),summary=details.querySelector(':scope>summary');if(!details.open||!panel||!summary)return;
 if(details.closest('[data-context-search-active=true]')){Object.assign(panel.style,{position:'',maxHeight:'',top:'',left:'',right:''});return;}
 const r=summary.getBoundingClientRect(),menu=details.closest('[role="dialog"],[role="menu"]')?.getBoundingClientRect()||r;
 const width=Math.min(panel.offsetWidth||280,innerWidth-16),height=Math.min(panel.scrollHeight,innerHeight-24),rtl=details.ownerDocument.documentElement.dir==='rtl';
 const right=menu.right+6,left=menu.left-width-6,preferred=rtl?left:right,fallback=rtl?right:left;
 const x=preferred>=8&&preferred+width<=innerWidth-8?preferred:fallback>=8&&fallback+width<=innerWidth-8?fallback:Math.max(8,Math.min(innerWidth-width-8,preferred));
 Object.assign(panel.style,{position:'fixed',maxHeight:(innerHeight-24)+'px',top:Math.max(12,Math.min(r.top,innerHeight-height-12))+'px',left:x+'px',right:'auto'});
}
export function bindAdjacentCommandMenus(menu){
 menu.__adjacentCommandListeners?.abort();const listeners=new AbortController();menu.__adjacentCommandListeners=listeners;const signal=listeners.signal;
 const open=details=>{if(menu.dataset.contextSearchActive!=='true')for(const other of menu.querySelectorAll('details.menu-disclosure'))if(other!==details)other.open=false;details.open=true;placeAdjacentCommandPanel(details);};
 for(const details of menu.querySelectorAll('details.menu-disclosure')){
  const summary=details.querySelector(':scope>summary');
  details.addEventListener('toggle',()=>{summary?.setAttribute('aria-expanded',String(details.open));requestAnimationFrame(()=>placeAdjacentCommandPanel(details));},{signal});
  summary?.addEventListener('pointerenter',event=>{if(menu.dataset.contextSearchActive!=='true'&&event.pointerType!=='touch'&&!details.open){details.dataset.openedByHover='true';open(details);}},{signal});
  summary?.addEventListener('click',event=>{if(details.dataset.openedByHover==='true'){event.preventDefault();delete details.dataset.openedByHover;}},{signal});
 }
 menu.addEventListener('keydown',event=>{
  const rtl=menu.ownerDocument.documentElement.dir==='rtl',forward=rtl?'ArrowLeft':'ArrowRight',back=rtl?'ArrowRight':'ArrowLeft',summary=event.target.closest?.('summary'),details=event.target.closest?.('details.menu-disclosure');
  if(event.key===forward&&summary&&details){event.preventDefault();event.stopImmediatePropagation();open(details);details.querySelector('.menu-flyout-panel button:not(:disabled)')?.focus();}
  else if((event.key===back||event.key==='Escape')&&details?.open){event.preventDefault();event.stopImmediatePropagation();details.open=false;details.querySelector(':scope>summary')?.focus();}
 },{signal});
}

export const STRUCTURED_ACTION_SURFACE_PRESENTATION_HOST='StructuredActionSurfacePresentationHost';
/** Presentation taxonomy only. Eligibility and mutations stay with each
 * registered command owner; explicit domain grouping always wins. */
export function contextualCommandGroup(item:any){
 if(item.group)return item.group;const id=String(item.id||'');
 if(item.destructive||/delete|remove|archive|unlink|discard|purge/i.test(id))return T('إزالة وتجاهل','Remove & discard');
 if(/Terminal|NodeRun|^runs\.|^runtime\.|runtimeRole|deviceRole/i.test(id))return T('التشغيل والطرفية','Runtime & terminal');
 if(/undo|redo|recovery|restore/i.test(id))return T('السجل والاسترداد','History & recovery');
 if(/\.collection\.|^structure\.|membership|reparent|subtree|pathMove|treeMove|moveToGap/i.test(id))return T('البنية والعضوية','Structure & membership');
 if(/connect|relation|link|binding|rebind/i.test(id))return T('العلاقات والروابط','Relationships & links');
 if(/align|distribute|arrange|layout|\.move$|\.resize$|\.lock$|\.unlock$|position/i.test(id))return T('الترتيب والموضع','Arrange & position');
 if(/color|highlight|appearance|style|font|theme|format|icon/i.test(id))return T('المظهر والتنسيق','Appearance & format');
 if(/create|insert|new[A-Z]|duplicate|copy/i.test(id))return T('إنشاء ونسخ','Create & copy');
 if(/viewport|frame|legend|inspect|select|navigate|\.view\.|open|browse|jump|focus/i.test(id))return T('التنقل والتحديد','Navigate & select');
 if(/save|validate|preflight|export|import|revise|commit/i.test(id))return T('الحفظ والبيانات','Save & data');
 if(/note/i.test(id))return T('الملاحظات','Notes');
 return T('تحرير الخصائص','Edit properties');
}
export const STRUCTURED_ACTION_SURFACE_PRESENTATION_CONTRACT=Object.freeze({
  id:STRUCTURED_ACTION_SURFACE_PRESENTATION_HOST,
  version:'1.0.0',
  layer:'STRUCTURED_PRESENTATION_BINDING',
  semanticOwner:false,
  actionOwner:'StructuredActionDescriptorOwner',
  insertionOwner:'StructuredInsertionTargetOwner',
  selectionOwner:'StructuredSelectionKernel',
  transientOwner:TRANSIENT_HOST_OWNER,
  focusOwner:TRANSIENT_FOCUS_OWNER,
  confirmationOwner:'ConfirmationSafetyHost',
  donorPresentation:'W02_LIBRARY_EDITOR_v1.2.17'
});

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
function ensureTextSelectionToolbarStyle(doc){
  if(doc.getElementById('sharedTextSelectionToolbarStyle'))return;
  const style=doc.createElement('style');style.id='sharedTextSelectionToolbarStyle';style.textContent=`
  .selectionbar[data-selection-toolbar-owner]{box-sizing:border-box;max-inline-size:calc(100vw - 16px);padding:6px 10px;gap:3px;font-size:calc(12px * var(--foundation-scale,1));}
  .selectionbar[data-selection-toolbar-owner]>.btn.icononly,.selectionbar[data-selection-toolbar-owner]>details>summary{min-inline-size:calc(32px * var(--foundation-scale,1));min-block-size:calc(36px * var(--foundation-scale,1));font-size:inherit;box-sizing:border-box}
  .selectionbar[data-selection-toolbar-owner] .selection-context{font-size:inherit}
  .selectionbar[data-selection-toolbar-owner] .icon{inline-size:16px;block-size:16px}
  .selectionbar[data-selection-kind="blocks"]{inline-size:max-content!important;block-size:auto!important;min-block-size:40px;max-inline-size:calc(100vw - 16px);max-block-size:calc(100vh - 16px);flex-wrap:wrap;overflow:visible;align-items:center}
  `;doc.head.append(style);
}
export function renderTextSelectionColorSwatches(kind,options){return paletteSwatches(kind,options);}

const viewport=win=>{const vv=win?.visualViewport;return {left:vv?.offsetLeft||0,top:vv?.offsetTop||0,width:vv?.width||win?.innerWidth||1440,height:vv?.height||win?.innerHeight||900};};
const focusable=element=>element?.querySelector?.('button:not([disabled]):not([hidden]),summary:not([hidden]),input:not([disabled]):not([hidden]),[tabindex]:not([tabindex="-1"])')||null;
let disclosureInstance=0;
/** Multiple-open disclosure for searchable command hosts; menus keep menu semantics. */
export function renderGroupedActionSections(items,renderItem,{closedGroups=new Set<string>(),searching=false,namespace=`command-host-${++disclosureInstance}`}={}){
  const groups=new Map<string,any[]>();
  for(const item of items){const group=String(item.group||'');if(!groups.has(group))groups.set(group,[]);groups.get(group).push(item);}
  return [...groups].map(([group,children],index)=>`<details class="command-disclosure" data-command-group="${esc(group)}" ${searching||!closedGroups.has(group)?'open':''}><summary class="cmdgroup" aria-expanded="${searching||!closedGroups.has(group)}" aria-controls="${namespace}-group-${index}">${esc(group)} <span>${children.length}</span></summary><div id="${namespace}-group-${index}" role="group" aria-label="${esc(group)}">${children.map(renderItem).join('')}</div></details>`).join('');
}
export function mountActionDisclosureGroups(host,{selector='.shortcut-section',heading='h3'}={}){
  host?.querySelectorAll(selector).forEach(section=>{
    if(section.tagName==='DETAILS')return;
    const title=section.querySelector(heading);if(!title)return;
    const details=section.ownerDocument.createElement('details'),summary=section.ownerDocument.createElement('summary');
    details.className=section.className;details.open=true;summary.textContent=title.textContent;summary.setAttribute('aria-expanded','true');
    title.remove();details.append(summary,...section.childNodes);section.replaceWith(details);
    const sync=()=>summary.setAttribute('aria-expanded',String(details.open));
    summary.addEventListener('click',event=>{event.preventDefault();details.open=!details.open;sync();});details.addEventListener('toggle',sync);
  });
}
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

/** Project a CENTER section from the actual accepted Library header, retaining
 * its compact count/chevron grammar without inheriting document toggle state. */
export function mountCenterSection({parent,id,title,content,count='',preferences}:any){
  const doc=parent.ownerDocument,donor=doc.querySelector('#contentGroupToggle');
  if(!donor)throw Error('LIBRARY_GROUP_HEADER_REQUIRED');
  let section=parent.querySelector(`[data-center-section="${id}"]`);
  if(!section){section=doc.createElement('section');section.dataset.centerSection=id;section.dataset.presentationOwner=STRUCTURED_ACTION_SURFACE_PRESENTATION_HOST;const header=donor.cloneNode(true) as HTMLElement;
    header.id=id+'-toggle';header.hidden=false;header.style.removeProperty('display');header.removeAttribute('inert');header.removeAttribute('data-action');header.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));header.setAttribute('aria-controls',id+'-body');
    const body=doc.createElement('div');body.id=id+'-body';body.className='mainGroupBody';section.append(header,body);parent.append(section);
    header.addEventListener('click',()=>{const closed=new Set(String(preferences.values().centerClosedGroups).split(',').filter(Boolean));if(closed.has(id))closed.delete(id);else closed.add(id);preferences.set('centerClosedGroups',[...closed].join(','),'surface:'+preferences.context.surface);sync();});
  }
  const header=section.firstElementChild as HTMLElement,body=section.lastElementChild as HTMLElement;
  header.querySelector('.groupTitle').textContent=title;header.querySelector('.groupHint').textContent='';header.querySelector('.groupCount').textContent=String(count);
  if(content&&content.parentElement!==body)body.append(content);
  const sync=()=>{const closed=String(preferences.values().centerClosedGroups).split(',').includes(id);header.setAttribute('aria-expanded',String(!closed));body.hidden=closed;body.inert=closed;};sync();return {section,header,body};
}

/**
 * Bounded Structured Presentation host. It owns no action, selection, insertion,
 * confirmation, mutation, transaction, command-availability or focus semantics.
 * It reuses G2 TransientHostOwner/TransientFocusOwner for lifecycle + focus return
 * and only preserves the accepted Library donor's surface placement/presentation.
 */
interface StructuredPresentationRecord {
  id:string;
  element:HTMLElement;
  invoker:HTMLElement | null;
  onClose:((receipt:{id:string;reason:string})=>void)|null;
}
type SurfaceRect = Pick<DOMRect,'left'|'top'|'right'|'bottom'> & Partial<Pick<DOMRect,'width'|'height'>>;
interface SurfacePlacement {
  element:HTMLElement;
  invoker?:HTMLElement|null;
  anchorRect?:SurfaceRect|null;
  fallbackFocus?:(()=>HTMLElement|null)|HTMLElement|null;
  onClose?:StructuredPresentationRecord['onClose'];
  actionOwner?:string;
}
export class StructuredActionSurfacePresentationHost{
  owner:string;
  contract:typeof STRUCTURED_ACTION_SURFACE_PRESENTATION_CONTRACT;
  document:Document;
  window:Window & typeof globalThis;
  transient:TransientHostOwner;
  records:Map<string,StructuredPresentationRecord>;
  constructor({transientFocus,document:doc=globalThis.document,window:win=globalThis.window}:{transientFocus?:TransientFocusOwner;document?:Document;window?:Window & typeof globalThis}={}){
    if(!transientFocus||transientFocus.constructor?.name!=='TransientFocusOwner')throw Error('PW08_G2_TRANSIENT_FOCUS_OWNER_REQUIRED');
    this.owner=STRUCTURED_ACTION_SURFACE_PRESENTATION_HOST;
    this.contract=STRUCTURED_ACTION_SURFACE_PRESENTATION_CONTRACT;
    this.document=doc;this.window=win;
    this.transient=new TransientHostOwner({transientFocus,document:doc});
    this.records=new Map();
  }
  annotate(element,surface,{actionOwner='StructuredActionDescriptorOwner',selectionOwner=null,insertionOwner=null,confirmationOwner=null}={}){
    if(!element)return element;
    element.dataset.structuredActionPresentation=STRUCTURED_ACTION_SURFACE_PRESENTATION_HOST;
    element.dataset.structuredActionSurface=surface;
    element.dataset.transientOwner=TRANSIENT_HOST_OWNER;
    element.dataset.focusOwner=TRANSIENT_FOCUS_OWNER;
    if(actionOwner)element.dataset.actionDescriptorOwner=actionOwner;
    if(selectionOwner)element.dataset.selectionOwner=selectionOwner;
    if(insertionOwner)element.dataset.insertionOwner=insertionOwner;
    if(confirmationOwner)element.dataset.confirmationOwner=confirmationOwner;
    return element;
  }
  _fallback(invoker,fallback){return ()=>{if(invoker?.isConnected)return invoker;const value=typeof fallback==='function'?fallback():fallback;return value?.isConnected?value:null;};}
  _release(id,{reason='external'}={}){const record=this.records.get(id);if(!record)return false;this.records.delete(id);record.onClose?.({id,reason});return true;}
  _register(id:string,{element,invoker=null,kind='structured-action-surface',modal=false,outsideDismiss=true,escapeDismiss=true,fallbackFocus=null,onClose=null}:SurfacePlacement & {kind?:string;modal?:boolean;outsideDismiss?:boolean;escapeDismiss?:boolean} = {} as SurfacePlacement){
    if(!element)return false;
    const existing=this.records.get(id),live=this.transient.transients.record?.(id);
    if(existing&&!live)this._release(id,{reason:'canonical-owner-closed'});
    const current=this.records.get(id);
    if(current?.element===element){current.invoker=invoker||current.invoker;current.onClose=onClose||current.onClose;element.hidden=false;return true;}
    if(current)this.close(id,{restore:false,reason:'replace'});
    this.records.set(id,{id,element,invoker,onClose});
    this.transient.open({id,element,invoker,kind,modal,outsideDismiss,escapeDismiss,fallbackFocus:this._fallback(invoker,fallbackFocus)});
    const canonicalRecord=this.transient.transients.record?.(id);
    if(canonicalRecord)canonicalRecord.onClose=event=>this._release(id,{reason:event?.reason||'canonical-owner-close'});
    return true;
  }
  placeAnchored(element,rect,options={}){return placeAnchoredOverlay(element,rect,{...options,window:this.window});}
  placeSelection(element,rect){
    if(!element||!rect)return false;
    const vp=viewport(this.window),width=element.offsetWidth||330,height=element.offsetHeight||40;
    if(rect.bottom<vp.top||rect.top>vp.top+vp.height||rect.right<vp.left||rect.left>vp.left+vp.width){element.hidden=true;return false;}
    let x=clamp(rect.left+((rect.width??(rect.right-rect.left))-width)/2,vp.left+6,Math.max(vp.left+6,vp.left+vp.width-width-6));
    let y=rect.top-height-8;if(y<vp.top+6)y=rect.bottom+8;
    y=clamp(y,vp.top+6,Math.max(vp.top+6,vp.top+vp.height-height-6));
    element.style.left=`${Math.round(x)}px`;element.style.top=`${Math.round(y)}px`;return true;
  }
  renderGenericMenu({title='Context actions',items=[],dismissLabel='Close'}={}){
    const groups=new Map<string,any[]>();
    for(const item of items){const group=contextualCommandGroup(item);if(!groups.has(group))groups.set(group,[]);groups.get(group).push(item);}
    const destructive=T('إزالة وتجاهل','Remove & discard');if(groups.has(destructive)){const items=groups.get(destructive);groups.delete(destructive);groups.set(destructive,items);}
    return `<div class="context-menu-header"><strong>${esc(title)}</strong><button class="btn iconbtn" type="button" data-menu-dismiss aria-label="${esc(dismissLabel)}">×</button></div><label class="context-menu-search"><svg class="icon" aria-hidden="true"><use href="#i-search"></use></svg><input type="search" data-context-menu-search aria-label="${T('بحث الإجراءات','Search actions')}" placeholder="${T('بحث الإجراءات…','Search actions…')}" autocomplete="off"></label>${[...groups].map(([group,children])=>`<details class="context-menu-group menu-disclosure"><summary aria-expanded="false" role="menuitem" aria-haspopup="menu">${esc(group)}<span>${children.length}</span></summary><div class="menu-flyout-panel" role="menu" aria-label="${esc(group)}">${children.map(item=>`<button class="menuitem" role="menuitem" data-foundation-command="${esc(item.id)}" ${item.enabled===false?'disabled':''} aria-disabled="${item.enabled===false}" title="${esc(item.reason||'')}"><svg class="icon" aria-hidden="true"><use href="#${/delete|remove/i.test(item.id)?'i-trash':/note/i.test(item.id)?'i-note':/connect|link/i.test(item.id)?'i-link':/Terminal|NodeRun/i.test(item.id)?'i-code':/save/i.test(item.id)?'i-save':'i-edit'}"></use></svg><span>${esc(item.label||item.id)}${item.reason?`<small>${esc(item.reason)}</small>`:''}</span><span class="kbd">${esc(item.shortcut||'')}</span></button>`).join('')}</div></details>`).join('')}<p data-context-menu-empty hidden>${T('لا توجد إجراءات مطابقة.','No matching actions.')}</p>`;
  }
  openGenericMenu({element,invoker,anchorRect,fallbackFocus=null,onClose=null,actionOwner='SemanticCommandBus'}:SurfacePlacement = {} as SurfacePlacement){
    if(element.querySelector('[data-context-menu-search]')){
      if(!this.document.getElementById('sharedDomainContextMenuStyle')){const style=this.document.createElement('style');style.id='sharedDomainContextMenuStyle';style.textContent=`#foundationMenu:has([data-context-menu-search]),.structured-object-pane[data-object-context-menu]{width:330px;max-width:calc(100vw - 16px);box-sizing:border-box;padding:8px;border:1px solid var(--line2);border-radius:12px;background:var(--bg2);box-shadow:0 20px 64px #0008} .context-menu-header{display:flex;justify-content:space-between;align-items:center;padding:4px 6px 8px;font-size:calc(13px * var(--foundation-scale,1))}.context-menu-search{display:flex;align-items:center;gap:8px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg)}.context-menu-search input{min-width:0;width:100%;border:0;background:transparent;color:var(--text);font:inherit;outline:none}.context-menu-group{border-block-start:1px solid var(--line);margin-top:6px;padding-top:4px}.context-menu-group>summary{list-style:none;display:flex;justify-content:space-between;align-items:center;cursor:pointer;padding:8px;font-size:calc(11px * var(--foundation-scale,1));color:var(--text3)}.context-menu-group>summary::after{content:'›'}.context-menu-group:not([open])>.menu-flyout-panel{display:none}.context-menu-group>.menu-flyout-panel{display:block;position:fixed;z-index:10000;inline-size:min(300px,calc(100vw - 16px));box-sizing:border-box;padding:8px;background:var(--bg2);border:1px solid var(--line2);border-radius:10px;box-shadow:0 14px 44px #0008;overflow:auto}[dir=rtl] .context-menu-group>summary::after{content:'‹'}.context-menu-group>summary:focus-visible{outline:2px solid var(--accent);border-radius:6px}.context-menu-group .menuitem{display:grid;grid-template-columns:18px minmax(0,1fr) auto;gap:10px;align-items:center;inline-size:100%;min-block-size:36px;padding:8px;border-radius:7px;font-size:calc(12px * var(--foundation-scale,1));text-align:start;white-space:normal}.context-menu-group .menuitem:hover{background:color-mix(in srgb,var(--accent) 9%,transparent)}.context-menu-group .menuitem small{display:block;line-height:1.4;margin-top:4px;color:var(--text3)}.context-menu-group .menuitem:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}.context-menu-group .menuitem:disabled{opacity:.5} [data-context-search-active=true] .context-menu-group>.menu-flyout-panel{position:static;inline-size:100%;max-height:none;overflow:visible;padding:0;background:transparent;border:0;box-shadow:none}`;this.document.head.append(style);}
      const search=element.querySelector<HTMLInputElement>('[data-context-menu-search]');element.dataset.contextSearchActive='false';search.oninput=()=>{const query=search.value.trim().toLocaleLowerCase();element.dataset.contextSearchActive=String(!!query);let count=0;element.querySelectorAll<HTMLElement>('[data-foundation-command]').forEach(button=>{button.hidden=!!query&&!`${button.textContent} ${button.dataset.foundationCommand}`.toLocaleLowerCase().includes(query);if(!button.hidden)count++;});element.querySelectorAll<HTMLDetailsElement>('.context-menu-group').forEach(group=>{group.hidden=![...group.querySelectorAll<HTMLElement>('[data-foundation-command]')].some(b=>!b.hidden);group.open=!!query&&!group.hidden;const panel=group.querySelector<HTMLElement>(':scope>.menu-flyout-panel');if(panel)Object.assign(panel.style,{position:'',maxHeight:'',top:'',left:'',right:''});});element.querySelector<HTMLElement>('[data-context-menu-empty]').hidden=count>0;element.scrollTop=0;};
      bindAdjacentCommandMenus(element);
      element.onkeydown=event=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key)||event.target===search&&!['ArrowDown','ArrowUp'].includes(event.key))return;const targets=[...element.querySelectorAll<HTMLElement>('button:not(:disabled),summary')].filter(n=>n.getClientRects().length&&!n.hidden&&!n.closest('[hidden]')&&!n.closest('details:not([open]) .menu-flyout-panel'));if(!targets.length)return;event.preventDefault();event.stopPropagation();const index=targets.indexOf(this.document.activeElement as HTMLElement),next=event.key==='Home'?0:event.key==='End'?targets.length-1:index<0?(event.key==='ArrowDown'?0:targets.length-1):(index+(event.key==='ArrowDown'?1:-1)+targets.length)%targets.length;targets[next].focus();};
    }else element.onkeydown=null;
    this.annotate(element,'generic-action-menu',{actionOwner});
    this._register('pw08:generic-action-menu',{element,invoker,kind:'menu',fallbackFocus,onClose});
    this.placeAnchored(element,anchorRect||invoker?.getBoundingClientRect?.());
    return true;
  }
  openBlockMenu({element,invoker,anchorRect,fallbackFocus=null,onClose=null}:SurfacePlacement = {} as SurfacePlacement){
    this.annotate(element,'block-menu');
    this._register('pw08:block-menu',{element,invoker,kind:'menu',fallbackFocus,onClose});
    this.placeAnchored(element,anchorRect||invoker?.getBoundingClientRect?.());
    return true;
  }
  openInsertionPalette({element,invoker,anchorRect,fallbackFocus=null,onClose=null}:SurfacePlacement = {} as SurfacePlacement){
    this.annotate(element,'insertion-palette',{insertionOwner:'StructuredInsertionTargetOwner'});
    this._register('pw08:insertion-palette',{element,invoker,kind:'palette',fallbackFocus,onClose});
    this.placeAnchored(element,anchorRect||invoker?.getBoundingClientRect?.());
    return true;
  }
  syncSelectionToolbar({element,anchorRect,invoker=null,onClose=null}:SurfacePlacement = {} as SurfacePlacement){
    this.annotate(element,'selection-toolbar',{selectionOwner:'StructuredSelectionKernel'});
    this._register('pw08:selection-toolbar',{element,invoker,kind:'selection-toolbar',outsideDismiss:true,escapeDismiss:true,onClose});
    if(this.placeSelection(element,anchorRect))return true;
    this.close('pw08:selection-toolbar',{restore:false,reason:'selection-outside-viewport'});
    return false;
  }
  syncBlockSelectionToolbar({element,anchorRect,invoker=null,onClose=null}:SurfacePlacement = {} as SurfacePlacement){
    ensureTextSelectionToolbarStyle(this.document);
    element.dataset.selectionToolbarOwner='StructuredActionSurfacePresentationHost';
    element.dataset.selectionKind='blocks';
    this.annotate(element,'block-selection-toolbar',{selectionOwner:'StructuredSelectionKernel'});
    this._register('pw08:block-selection-toolbar',{element,invoker,kind:'selection-toolbar',outsideDismiss:true,escapeDismiss:true,onClose});
    if(this.placeSelection(element,anchorRect))return true;
    this.close('pw08:block-selection-toolbar',{restore:false,reason:'selection-outside-viewport'});
    return false;
  }
  bindConfirmation({element,invoker=null,onClose=null}:SurfacePlacement = {} as SurfacePlacement){
    if(!element)return false;
    this.annotate(element,'destructive-confirmation',{confirmationOwner:'ConfirmationSafetyHost'});
    this._register('pw08:destructive-confirmation',{element,invoker,kind:'confirmation',modal:true,outsideDismiss:false,escapeDismiss:false,onClose});
    this.placeAnchored(element,invoker?.getBoundingClientRect?.()||{left:(this.window?.innerWidth||1440)/2,top:(this.window?.innerHeight||900)/2,right:(this.window?.innerWidth||1440)/2,bottom:(this.window?.innerHeight||900)/2},{gap:7});
    return true;
  }
  close(id,{restore=true,reason='explicit'}={}){
    const record=this.records.get(id);if(!record)return false;
    const closed=this.transient.close(id,{restore,reason,force:true});
    if(!closed)this._release(id,{reason});
    return closed;
  }
  closeSurface(surface,options={}){return this.close(`pw08:${surface}`,options);}
  topRecord(){const top=this.transient.transients.top?.();return top&&String(top.id).startsWith('pw08:')?top:null;}
  blocksDismissal(reason='escape'){const top=this.topRecord();return !!top&&!this.transient.canDismiss(top.id,reason);}
  dismissTop(reason='escape',{restore=true}={}){
    const top=this.topRecord();if(!top)return false;
    if(!this.transient.canDismiss(top.id,reason))return false;
    return this.close(top.id,{restore,reason});
  }
  outsidePointer(target,{restore=false}={}){
    const top=this.transient.transients.top?.();if(!top||!String(top.id).startsWith('pw08:')||!this.transient.canDismiss(top.id,'outside'))return false;
    if(top.element?.contains?.(target)||top.invoker?.contains?.(target))return false;
    return this.close(top.id,{restore,reason:'outside'});
  }
  focusFirst(surface){const record=this.records.get(`pw08:${surface}`),target=focusable(record?.element);target?.focus?.({preventScroll:true});return target||null;}
  snapshot(){return Object.freeze({owner:this.owner,contract:this.contract,transient:this.transient.snapshot(),active:[...this.records.keys()]});}
}


function renderBaseTextSelectionToolbar(b,c,{readFormat=false,T,TYPE,svg,colorSwatches,esc}){if(!b||!c)return;ensureTextSelectionToolbarStyle(b.ownerDocument);b.dataset.selectionToolbarOwner=STRUCTURED_ACTION_SURFACE_PRESENTATION_HOST;b.classList.toggle('selection-read',readFormat);const code=c.type==='code';if(code){b.classList.add('selection-code');b.innerHTML=`<span class="selection-context">${svg('i-code')}<span>${readFormat?T('قراءة · تنسيق كود','Read · code formatting'):T('كود','Code')}</span></span><button class="btn icononly" data-selection-action="copy-selection" aria-label="${T('نسخ المحدد','Copy selection')}" title="${T('نسخ المحدد','Copy selection')}">${svg('i-copy')}</button><details class="selection-picker"><summary aria-label="${T('لون الكود اليدوي','Manual code color')}" title="${T('لون يدوي','Manual color')}" class="btn icononly color-control"><span class="color-a">A</span></summary><div class="selection-picker-panel"><strong>${T('لون الكود','Code color')}</strong>${colorSwatches('color',true)}</div></details><details class="selection-picker"><summary aria-label="${T('تمييز الكود اليدوي','Manual code highlight')}" title="${T('تمييز يدوي','Manual highlight')}" class="btn icononly highlight-control"><span class="highlight-a">A</span></summary><div class="selection-picker-panel"><strong>${T('تمييز الكود','Code highlight')}</strong>${colorSwatches('highlight',true)}</div></details><button class="btn icononly" data-selection-code-clear aria-label="${T('مسح التنسيق اليدوي من المحدد','Clear manual formatting from selection')}" title="${T('مسح تنسيق المحدد','Clear selection formatting')}">${svg('i-close')}</button><div class="vline"></div><button class="btn icononly" data-selection-action="block-menu" aria-label="${T('تنسيق نوع كتلة الكود','Format code block type')}" title="${T('تنسيق / تحويل البلوك','Format / convert block')}">${svg('i-more')}</button>`;return}b.classList.remove('selection-code');b.innerHTML=`<span class="selection-context"><strong>Aa</strong><span>${readFormat?T('قراءة · ','Read · '):''}${esc(TYPE(c.type).label)}</span></span><button class="btn icononly" data-selection-action="copy-selection" aria-label="${T('نسخ المحدد','Copy selection')}" title="${T('نسخ المحدد','Copy selection')}">${svg('i-copy')}</button><button aria-label="${T('عريض','Bold')}" aria-keyshortcuts="Control+B Meta+B" title="${T('عريض — Ctrl+B','Bold — Ctrl+B')}" class="btn icononly" data-inline="bold"><strong>B</strong></button><button aria-label="${T('مائل','Italic')}" aria-keyshortcuts="Control+I Meta+I" title="${T('مائل — Ctrl+I','Italic — Ctrl+I')}" class="btn icononly" data-inline="italic"><em>I</em></button><button aria-label="${T('يتوسطه خط','Strikethrough')}" title="${T('يتوسطه خط','Strikethrough')}" class="btn icononly" data-inline="strike"><s>S</s></button><button aria-label="${T('تسطير','Underline')}" aria-keyshortcuts="Control+U Meta+U" title="${T('تسطير — Ctrl+U','Underline — Ctrl+U')}" class="btn icononly" data-inline="underline"><u>U</u></button><div class="vline"></div><button aria-label="${T('رابط','Link')}" aria-keyshortcuts="Control+K Meta+K" title="${T('رابط — Ctrl+K','Link — Ctrl+K')}" class="btn icononly" data-inline="link">${svg('i-link')}</button><button aria-label="${T('كود ضمن السطر','Inline code')}" title="${T('كود ضمن السطر','Inline code')}" class="btn icononly" data-inline="code">&lt;/&gt;</button><details class="selection-picker"><summary aria-label="${T('لون النص','Text color')}" title="${T('لون النص','Text color')}" class="btn icononly color-control"><span class="color-a">A</span></summary><div class="selection-picker-panel"><strong>${T('لون النص','Text color')}</strong>${colorSwatches('color')}</div></details><details class="selection-picker"><summary aria-label="${T('تمييز النص','Text highlight')}" title="${T('تمييز','Highlight')}" class="btn icononly highlight-control"><span class="highlight-a">A</span></summary><div class="selection-picker-panel"><strong>${T('تمييز','Highlight')}</strong>${colorSwatches('highlight')}</div></details><details class="selection-more"><summary aria-label="${T('المزيد من أدوات النص','More text tools')}" title="${T('المزيد','More')}" class="btn icononly">${svg('i-more')}</summary><div class="selection-more-panel"><button class="menuitem" data-inline="unlink">${svg('i-link')}<span>${T('إزالة الرابط','Remove link')}</span><span></span></button><button class="menuitem" data-inline="clear">${svg('i-edit')}<span>${T('مسح التنسيق','Clear formatting')}</span><span></span></button><button class="menuitem" data-selection-action="block-menu">${svg('i-more')}<span>${T('أوامر العنصر','Element commands')}</span><span></span></button></div></details>`}

export function renderTextSelectionToolbar(b,c,options){renderBaseTextSelectionToolbar(b,c,options);if(b&&c)bindSelectionPalettes(b);}
