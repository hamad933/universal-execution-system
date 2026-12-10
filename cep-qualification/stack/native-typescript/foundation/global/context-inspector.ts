import {productText as T} from './preferences/language-policy.js';
import {CONTEXT_DESCRIPTOR_CONTRACT,describeContextProvider,defineContextDescriptorProvider,normalizeContextDescriptor} from './context-descriptor-contract.js';

export const CONTEXT_INSPECTOR_OWNER_ID='ContextInspectorHost';
export const CONTEXT_INSPECTOR_CONTRACT=Object.freeze({
  id:CONTEXT_INSPECTOR_OWNER_ID,
  version:'1.0.0',
  compatibility:'SEMVER',
  descriptorContract:CONTEXT_DESCRIPTOR_CONTRACT.id,
  focusOwner:'TransientFocusOwner',
  stateClass:'PRESENTATION_ONLY',
  presentation:'DONOR_DERIVED_SHARED_PROJECTOR',
  policyTag:'context-inspector-host-v1'
});

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const clone=value=>structuredClone(value);
const CONTEXT_INSPECTOR_STYLE=`
    .context-inspector .sr-only{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%)}
    .context-inspector{min-inline-size:0;font-size:13px;line-height:1.5}
    .context-inspector .context-identity{padding:12px;border-block-end:1px solid var(--line)}
    .context-inspector .context-identity strong{overflow-wrap:anywhere;display:block;font-size:14px}
    .context-inspector .contextscope,.context-inspector .context-lenses{flex-wrap:wrap;max-block-size:32vh;overflow:auto;align-content:start}
    /* The shared host is not the fixed three-button donor scope strip. */
    #rightPane .context-inspector nav.contextscope:not([data-donor-semantic="suppressed"]){height:auto!important;max-block-size:28vh;position:static;display:flex!important;flex-wrap:wrap;overflow:auto;align-content:start}
    #rightPane .context-inspector nav.contextscope .btn{flex:0 1 auto;min-inline-size:72px;max-inline-size:100%;min-block-size:34px;height:auto!important;white-space:normal;overflow-wrap:anywhere;font-size:calc(12px * var(--foundation-scale,1))!important}
    #rightPane .context-inspector nav.context-lenses .lensbtn .lenslabel{display:inline!important;white-space:normal;overflow-wrap:anywhere}
    #rightPane .context-inspector nav.context-lenses .lensbtn{flex:0 0 auto;min-inline-size:48px;max-inline-size:100%}
    .context-inspector .context-field-full{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;max-inline-size:100%}
    .context-inspector .context-command-search{display:block;padding:8px}
    .context-inspector input[data-context-action-search]{box-sizing:border-box;inline-size:100%;min-block-size:36px;border:1px solid var(--line);background:var(--bg2);color:var(--text);border-radius:6px;padding:8px}
    .context-inspector .context-command-group{border-block-end:1px solid var(--line)}
    .context-inspector .context-command-group summary{display:flex;justify-content:space-between;gap:8px;cursor:pointer;padding:10px 8px;min-block-size:36px;box-sizing:border-box;font-weight:600}
    .context-inspector .context-command-group summary::before{content:'›'}
    .context-inspector .context-command-group[open]>summary::before{content:'⌄'}
    .context-inspector .context-command-group .menuitem{display:flex;flex-wrap:wrap;align-items:center;gap:8px;inline-size:100%;min-block-size:38px;box-sizing:border-box;padding:8px;text-align:start;white-space:normal}
    .context-inspector .context-command-group .menuitem>span{flex:1;min-inline-size:0}
    .context-inspector .context-command-reason{flex-basis:100%;font-size:11px;line-height:1.4}
    .context-inspector kbd{font-size:10px;direction:ltr;border:1px solid var(--line);border-radius:4px;padding:2px 5px}
    .context-inspector :is(summary,button,input):focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
    .context-inspector .context-row{min-inline-size:0;overflow-wrap:anywhere}
    .context-inspector .context-command-browser [hidden]{display:none!important}

 .context-inspector{font-size:calc(13px * var(--foundation-scale,1));line-height:1.5;min-inline-size:0}
 .context-inspector .context-row{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;padding:8px 0}
 .context-inspector .context-row dt{font-size:calc(12px * var(--foundation-scale,1));line-height:1.5;color:var(--text2)}
 .context-inspector .context-row dd{margin:0;font-size:calc(13px * var(--foundation-scale,1));line-height:1.5;overflow-wrap:anywhere}
 .context-inspector .lenssubject{font-size:calc(12px * var(--foundation-scale,1));line-height:1.6}
 .context-inspector .context-identity strong{font-size:calc(14px * var(--foundation-scale,1))}
 .context-inspector .context-lenses button{min-block-size:32px}
 .context-inspector .context-command-group .menuitem{font-size:calc(13px * var(--foundation-scale,1))}
 `;
const POLICY_KEYS=Object.freeze(['density','showDomainOwner','showRevision','emptyValue']);
const DEFAULT_POLICY=Object.freeze({density:'comfortable',showDomainOwner:false,showRevision:true,emptyValue:'—'});
const PRESENTATION_STATE_KEYS=Object.freeze(['ownerId','open','activeProviderId','activeDescriptorId','activeLensId','activeTabId','pinned','lastTransition','policyTag']);
const PRESENTATION_BRIDGE_KEY='__CEP_CONTEXT_INSPECTOR_PRESENTATION__';

const policyTag=policy=>`density=${policy.density};owner=${policy.showDomainOwner?'1':'0'};revision=${policy.showRevision?'1':'0'};empty=${policy.emptyValue}`;
const validatePolicy=policy=>{
  if(!['comfortable','compact'].includes(policy.density))throw Error('CONTEXT_POLICY_DENSITY_INVALID');
  if(typeof policy.showDomainOwner!=='boolean'||typeof policy.showRevision!=='boolean')throw Error('CONTEXT_POLICY_BOOLEAN_INVALID');
  if(typeof policy.emptyValue!=='string')throw Error('CONTEXT_POLICY_EMPTY_VALUE_INVALID');
  return Object.freeze({...policy});
};
type InspectorPolicy = { density:string;showDomainOwner:boolean;showRevision:boolean;emptyValue:string };
type InspectorState = {
  ownerId:string;open:boolean;activeProviderId:string|null;activeDescriptorId:string|null;
  activeLensId:string|null;activeTabId:string|null;pinned:boolean;lastTransition:string;policyTag:string;
};
type InspectorDescriptor = ReturnType<typeof normalizeContextDescriptor>;
type InspectorLens = InspectorDescriptor['lenses'][number];
type InspectorTab = InspectorLens['tabs'][number];
type InspectorProvider = ReturnType<typeof defineContextDescriptorProvider>;
type InspectorTransientOwner = {
  record(id:string): unknown;
  open(id:string, options:object): unknown;
  close(id:string, options:object): unknown;
  snapshot?():{lastDismissal?:{[key:string]:unknown}};
};

const focusOwnerCompatible=owner=>owner&&typeof owner.open==='function'&&typeof owner.close==='function'&&typeof owner.record==='function';
const normalizedLenses=lenses=>(Array.isArray(lenses)?lenses:[]).filter(lens=>lens&&typeof lens.id==='string'&&typeof lens.label==='string');
const keyboardHosts=new WeakSet<HTMLElement>();

function moveInspectorTab(event:KeyboardEvent,host:HTMLElement){
 const tab=(event.target as Element)?.closest<HTMLButtonElement>('button[role="tab"]');
 const list=tab?.closest('[role="tablist"]');
 if(!list?.closest('[data-context-inspector-owner="ContextInspectorHost"]')||!host.contains(list))return;
 const tabs=[...list.querySelectorAll<HTMLButtonElement>('button[role="tab"]:not([disabled]):not([hidden])')];
 const right=host.ownerDocument.defaultView?.getComputedStyle(list).direction==='rtl'?-1:1;
 const index=tabs.indexOf(tab);
 let next:HTMLButtonElement;
 switch(event.key){
  case 'Home':next=tabs[0];break;
  case 'End':next=tabs.at(-1);break;
  case 'ArrowLeft':next=tabs[(index-right+tabs.length)%tabs.length];break;
  case 'ArrowRight':next=tabs[(index+right+tabs.length)%tabs.length];break;
  default:return;
 }
 if(!next)return;
 event.preventDefault();
 event.stopPropagation();
 const attribute=next.hasAttribute('data-context-lens')?'data-context-lens':'data-context-tab',value=next.getAttribute(attribute);
 if(next!==tab)next.click();
 host.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(value)}"]`)?.focus();
}

/** Keep the shared sheet mounted across descriptor refreshes. */
export function projectContextInspectorHTML(host:HTMLElement,html:string){
 const doc=host.ownerDocument;let style=doc.getElementById('cepContextInspectorStyle');if(!style){style=doc.createElement('style');style.id='cepContextInspectorStyle';style.textContent=CONTEXT_INSPECTOR_STYLE;doc.head.append(style);}
 if(!keyboardHosts.has(host)){host.addEventListener('keydown',event=>moveInspectorTab(event,host));keyboardHosts.add(host);}
 const markup=html.replace('<style>'+CONTEXT_INSPECTOR_STYLE+'</style>','');
 if((host as any).__contextMarkup===markup&&host.querySelector('[data-context-inspector-owner="ContextInspectorHost"]'))return false;(host as any).__contextMarkup=markup;host.innerHTML=markup;return true;
}

class ContextInspectorPresentation {
  ownerId:string;
  semanticHost:ContextInspectorHost|null;
  policyTag:string;
  constructor(){this.ownerId=CONTEXT_INSPECTOR_OWNER_ID;this.semanticHost=null;this.policyTag='accepted-library-donor-context-presentation-v1';}
  attachSemanticHost(host){if(!host||host.ownerId!==this.ownerId)throw Error('CONTEXT_PRESENTATION_HOST_INVALID');this.semanticHost=host;return this;}
  activeDescriptor(context={}){
    const host=this.semanticHost,state=host?.snapshot?.();if(!host||!state?.activeProviderId)return null;
    const result=host.inspect(state.activeProviderId,context);return result?.ok===true && 'descriptor' in result ? result.descriptor : null;
  }
  syncSemanticState({lensId=null,pinned=false,context={}}={}){
    const host=this.semanticHost,state=host?.snapshot?.();if(!host||!state?.activeProviderId)return null;
    const activated=host.activate(state.activeProviderId,context);if(!activated?.ok)return activated;
    const inspected=host.inspect(state.activeProviderId,context);
    const descriptor='descriptor' in inspected ? inspected.descriptor : null;
    if(lensId&&descriptor?.lenses?.some(lens=>lens.id===lensId))host.selectLens(lensId,context);
    host.setPinned(pinned===true);return host.snapshot();
  }
  renderLensTabs(lenses:ReadonlyArray<{id:string;label:string}>,activeLensId:string,{iconHTML=(id:string)=>'',controlsId='inspectorContent'}={}){
    return normalizedLenses(lenses).map(item=>{const on=item.id===activeLensId,icon=iconHTML(item.id)||'';return `<button class="lensbtn${on?' active':''}" id="context-tab-${esc(item.id)}" type="button" role="tab" data-lens="${esc(item.id)}" data-context-host-action="inspector.lens" data-context-lens="${esc(item.id)}" aria-selected="${on}" aria-controls="${esc(controlsId)}" aria-label="${esc(item.label)}" title="${esc(item.label)}" tabindex="${on?0:-1}">${icon}<span class="lenslabel">${esc(item.label)}</span></button>`}).join('');
  }
  syncScopeButtons(buttons:Iterable<HTMLButtonElement>|ArrayLike<HTMLButtonElement>,{activeScope='ku',blockAvailable=false,selectionAvailable=false}={}){
    for(const button of Array.from(buttons||[])){const value=button?.dataset?.value,on=value===activeScope;button.classList?.toggle('active',on);button.setAttribute?.('aria-pressed',String(on));if(value==='block')button.disabled=!blockAvailable;if(value==='selection')button.disabled=!selectionAvailable;}
    return true;
  }
  renderIdentity({lensLabel='',scopeLabel='',subjectHTML='',intro='',pinned=false,pinIconHTML='',showClose=false}={}){
    const close=showClose?`<button type="button" class="btn iconbtn context-close-control" data-context-host-action="inspector.close" aria-label="${T('إغلاق مفتش السياق','Close context inspector')}">×</button>`:'';
    return `<header class="context-identity" data-context-presentation-owner="${esc(this.ownerId)}"><div class="context-eyebrow"><span>${esc(lensLabel)}</span><span class="scopechip">${esc(scopeLabel)}</span><span class="context-host-actions"><button type="button" class="context-pin-control" data-context-pin data-context-host-action="inspector.toggle-pin" aria-pressed="${pinned}" aria-label="${pinned?T('إلغاء تثبيت السياق','Unpin context'):T('تثبيت السياق','Pin context')}">${pinIconHTML}</button>${close}</span></div><strong dir="auto">${subjectHTML}</strong><span class="lenssubject">${pinned?T('مثبت · ','Pinned · '):''}${esc(intro)}</span></header>`;
  }
  applyDonorPanel(host,{scope='ku',lensId='overview',identityHTML='',bodyHTML=''}={}){
    if(!host)return false;host.dataset.contextScope=scope;host.dataset.lens=lensId;host.dataset.contextPresentationOwner=this.ownerId;host.dataset.contextPresentationProvenance='AcceptedLibraryDonor';host.setAttribute('role','tabpanel');host.setAttribute('tabindex','0');host.setAttribute('aria-labelledby',`context-tab-${lensId}`);projectContextInspectorHTML(host,identityHTML+bodyHTML);return true;
  }
  renderCommandGroups(lens,activeTabId){
    const groups=lens.tabs.filter(item=>item.actions?.length);
    if(!groups.length)return '';
    const search=T('ابحث عن إجراء…','Search actions…');
    return `<div class="context-command-browser"><label class="context-command-search"><span class="sr-only">${search}</span><input type="search" data-context-action-search placeholder="${search}" aria-label="${search}" autocomplete="off"></label>${groups.map(group=>`<details class="context-command-group" data-context-action-group="${esc(group.id)}" ${group.id===activeTabId?'open':''}><summary aria-expanded="${group.id===activeTabId}">${esc(group.label)}<span class="context-command-count">${group.actions.length}</span></summary><div class="context-command-actions">${group.actions.map(action=>`<button type="button" class="menuitem" data-context-command="${esc(action.id)}" data-context-command-payload="${esc(JSON.stringify(action.payload))}" ${action.enabled?'':'disabled'} title="${esc(action.reason||action.label)}"><span dir="auto">${esc(action.label)}</span><kbd data-context-shortcut hidden></kbd>${!action.enabled&&action.reason?`<small class="context-command-reason">${esc(action.reason)}</small>`:''}</button>`).join('')}</div></details>`).join('')}<p data-context-actions-empty role="status" hidden>${T('لا توجد إجراءات مطابقة','No matching actions')}</p></div>`;
  }
  renderDescriptor({descriptor,lens,tab,state,policy,ownerId=this.ownerId}:{descriptor?:InspectorDescriptor;lens?:InspectorLens;tab?:InspectorTab;state?:InspectorState;policy?:InspectorPolicy;ownerId?:string}={}){
    if(!descriptor||!lens||!tab)return `<aside class="context-inspector" data-context-inspector-owner="${esc(ownerId)}" data-context-status="NO_ACTIVE_DESCRIPTOR" aria-label="${T('مفتش السياق','Context inspector')}"></aside>`;
    const lensTabs=this.renderLensTabs(descriptor.lenses,lens.id,{controlsId:'context-inspector-panel'});
    const detailTabs=lens.tabs.map(item=>`<button class="btn${item.id===tab.id?' active':''}" type="button" role="tab" data-context-host-action="inspector.tab" data-context-tab="${esc(item.id)}" aria-controls="context-inspector-panel" aria-selected="${item.id===tab.id}" tabindex="${item.id===tab.id?0:-1}">${esc(item.label)}</button>`).join('');
    const fields=tab.fields.length?`<dl class="context-fields context-section">${tab.fields.map(field=>`<div class="context-row" data-context-field="${esc(field.id)}"><dt>${esc(field.label)}</dt><dd dir="${esc(field.direction)}">${field.action?`<button type="button" class="btn contextaction" data-context-reference="${esc(JSON.stringify(field.action))}">${esc(field.value)}</button>`:(typeof field.value==='string'&&field.value.length>180?`<details><summary>${esc(field.value.slice(0,180))}…</summary><pre class="context-field-full">${esc(field.value)}</pre></details>`:esc(field.value===null||field.value===''?policy.emptyValue:field.value))}</dd></div>`).join('')}</dl>`:tab.actions?.length?'':`<div class="contextempty" data-context-empty><strong>${esc(tab.emptyMessage||policy.emptyValue)}</strong></div>`;
    const owner=policy.showDomainOwner?`<div class="context-boundary">${T('المالك الأصلي','Canonical owner')}: <bdi dir="ltr">${esc(descriptor.domainOwner)}</bdi></div>`:'';
    const revision=policy.showRevision&&descriptor.revisionToken!==null?`<div class="context-boundary">${T('المراجعة','Revision')}: <bdi dir="ltr">${esc(descriptor.revisionToken)}</bdi></div>`:'';
    const identity=this.renderIdentity({lensLabel:lens.label,scopeLabel:descriptor.eyebrow,subjectHTML:esc(descriptor.subject),intro:descriptor.summary,pinned:state.pinned,showClose:true});
    const commandsOnly=lens.tabs.every(item=>!item.fields.length&&item.actions?.length);
    const commandGroups=this.renderCommandGroups(commandsOnly?lens:{...lens,tabs:[tab]},tab.id);
    return `<aside class="context-inspector" role="complementary" aria-label="${T('مفتش السياق','Context inspector')}" data-context-inspector-owner="${esc(ownerId)}" data-context-presentation-owner="${esc(this.ownerId)}" data-context-provider="${esc(descriptor.providerId)}" data-context-descriptor="${esc(descriptor.id)}" data-context-lens-active="${esc(lens.id)}" data-context-tab-active="${esc(tab.id)}" data-density="${esc(policy.density)}"><style>${CONTEXT_INSPECTOR_STYLE}</style><nav class="context-lenses context-tabs" role="tablist" aria-label="${T('منظورات السياق','Context lenses')}">${lensTabs}</nav>${identity}${commandsOnly?'':`<nav class="contextscope" role="tablist" aria-label="${T('تفاصيل السياق','Context details')}">${detailTabs}</nav>`}<section id="context-inspector-panel" role="tabpanel" aria-label="${esc(tab.label)}">${fields}${commandGroups}${owner}${revision}</section></aside>`;
  }
}

const existingPresentation=globalThis[PRESENTATION_BRIDGE_KEY];
if(existingPresentation&&existingPresentation.ownerId!==CONTEXT_INSPECTOR_OWNER_ID)throw Error('CONTEXT_INSPECTOR_PRESENTATION_OWNER_CONFLICT');
export const CONTEXT_INSPECTOR_PRESENTATION=existingPresentation||new ContextInspectorPresentation();
globalThis[PRESENTATION_BRIDGE_KEY]=CONTEXT_INSPECTOR_PRESENTATION;

export class ContextInspectorHost {
  ownerId:string;
  contract:typeof CONTEXT_INSPECTOR_CONTRACT;
  transientOwner:InspectorTransientOwner;
  fallbackFocus:unknown;
  transientId:string;
  providers:Map<string,InspectorProvider>;
  policy:InspectorPolicy;
  state:InspectorState;
  presentation:ContextInspectorPresentation;
  constructor({transientOwner,fallbackFocus=null,policy={}}:{transientOwner?:InspectorTransientOwner;fallbackFocus?:unknown;policy?:Partial<InspectorPolicy>}={}){
    if(!focusOwnerCompatible(transientOwner))throw Error('TRANSIENT_FOCUS_OWNER_REQUIRED');
    this.ownerId=CONTEXT_INSPECTOR_OWNER_ID;
    this.contract=CONTEXT_INSPECTOR_CONTRACT;
    this.transientOwner=transientOwner;
    this.fallbackFocus=fallbackFocus;
    this.transientId='context-inspector-host';
    this.providers=new Map();
    this.policy=validatePolicy({...DEFAULT_POLICY,...policy});
    this.state={ownerId:this.ownerId,open:false,activeProviderId:null,activeDescriptorId:null,activeLensId:null,activeTabId:null,pinned:false,lastTransition:'initialize',policyTag:policyTag(this.policy)};
    this.presentation=CONTEXT_INSPECTOR_PRESENTATION.attachSemanticHost(this);
    this.assertPresentationOnlyState();
  }
  registerProvider(provider){
    if(!provider||provider.contract!==CONTEXT_DESCRIPTOR_CONTRACT)throw Error('CONTEXT_PROVIDER_CONTRACT_REQUIRED');
    if(this.providers.has(provider.id))throw Error('DUPLICATE_CONTEXT_PROVIDER:'+provider.id);
    if(provider.owner===this.ownerId)throw Error('PROVIDER_CANNOT_OWN_CONTEXT_HOST_SEMANTICS');
    this.providers.set(provider.id,provider);return provider.id;
  }
  unregisterProvider(id){
    if(!this.providers.has(id))return false;
    if(this.state.activeProviderId===id)this.reconcileActiveInvalidation(Object.freeze({ok:false,code:'PROVIDER_UNREGISTERED',providerId:id}),'unregister');
    return this.providers.delete(id);
  }
  providerIds(){return [...this.providers.keys()];}
  snapshot(){return clone(this.state);}
  snapshotPolicy(){return clone(this.policy);}
  setPolicy(patch={}){
    const unknown=Object.keys(patch).filter(key=>!POLICY_KEYS.includes(key));if(unknown.length)throw Error('CONTEXT_POLICY_KEY_INVALID:'+unknown.join(','));
    this.policy=validatePolicy({...this.policy,...patch});this.state.policyTag=policyTag(this.policy);this.state.lastTransition='policy';return this.snapshotPolicy();
  }
  assertPresentationOnlyState(){
    const keys=Object.keys(this.state);if(keys.some(key=>!PRESENTATION_STATE_KEYS.includes(key)))throw Error('CONTEXT_HOST_DOMAIN_STATE_FORBIDDEN:'+keys.filter(key=>!PRESENTATION_STATE_KEYS.includes(key)).join(','));
    for(const forbidden of ['document','metadata','relations','records','runtime','device','selection','save','blocks','nodes'])if(forbidden in this.state)throw Error('CONTEXT_HOST_DOMAIN_STATE_FORBIDDEN:'+forbidden);
    return true;
  }
  inspect(providerId,context={}){
    const provider=this.providers.get(providerId);if(!provider)return Object.freeze({ok:false,code:'UNKNOWN_CONTEXT_PROVIDER',providerId});
    return describeContextProvider(provider,context);
  }
  activate(providerId,context={}){
    const result=this.inspect(providerId,context);if(!result.ok)return result;
    const descriptor=result.descriptor,previous=this.snapshot(),sameProvider=previous.activeProviderId===providerId;
    const preferredLens=sameProvider?previous.activeLensId:null,lens=descriptor.lenses.find(item=>item.id===preferredLens)||descriptor.lenses[0];
    const preferredTab=sameProvider?previous.activeTabId:null,tab=lens.tabs.find(item=>item.id===preferredTab)||lens.tabs[0];
    this.state.activeProviderId=providerId;this.state.activeDescriptorId=descriptor.id;this.state.activeLensId=lens.id;this.state.activeTabId=tab.id;this.state.lastTransition=sameProvider&&previous.activeDescriptorId!==descriptor.id?'descriptor-refresh':'activate';
    this.assertPresentationOnlyState();return Object.freeze({ok:true,code:'ACTIVE',descriptorId:descriptor.id,providerId,lensId:lens.id,tabId:tab.id});
  }
  deactivate(reason='deactivate'){
    this.state.activeProviderId=null;this.state.activeDescriptorId=null;this.state.activeLensId=null;this.state.activeTabId=null;this.state.pinned=false;this.state.lastTransition=reason;this.assertPresentationOnlyState();return this.snapshot();
  }
  reconcileActiveInvalidation(result,source='project'){
    const code=String(result?.code||'DESCRIPTOR_INVALID'),reason=code.toLowerCase().replaceAll('_','-'),wasOpen=this.state.open,hadTransient=Boolean(this.transientOwner.record(this.transientId));
    if(hadTransient)this.transientOwner.close(this.transientId,{restore:true,reason:`context-reconcile:${reason}`});
    this.state.open=false;
    this.deactivate(`reconcile:${source}:${reason}:${wasOpen||hadTransient?'closed':'inactive'}`);
    const focusReceipt=typeof this.transientOwner.snapshot==='function'?this.transientOwner.snapshot().lastDismissal:null;
    return Object.freeze({...result,reconciled:true,reconciliation:wasOpen||hadTransient?'CLOSED_NO_REPLACEMENT':'DEACTIVATED_NO_REPLACEMENT',reason,hostState:this.snapshot(),transientActive:Boolean(this.transientOwner.record(this.transientId)),focusReturn:focusReceipt?Object.freeze({...focusReceipt}):null});
  }
  open(providerId,context={},options:{invoker?:HTMLElement;element?:HTMLElement;fallbackFocus?:unknown}={}){
    const activated=this.activate(providerId,context);if(!activated.ok)return activated;
    if(!this.transientOwner.record(this.transientId))this.transientOwner.open(this.transientId,{invoker:options.invoker||null,element:options.element||null,kind:'context-inspector',modal:false,outsideDismiss:false,escapeDismiss:!this.state.pinned,fallbackFocus:options.fallbackFocus||this.fallbackFocus});
    this.state.open=true;this.state.lastTransition='open';return Object.freeze({...activated,open:true});
  }
  close(reason='explicit',{restore=true}={}){
    if(this.transientOwner.record(this.transientId))this.transientOwner.close(this.transientId,{restore,reason});
    this.state.open=false;this.state.lastTransition=`close:${reason}`;return this.snapshot();
  }
  selectLens(id,context={}){
    const projection=this.project(context);if(!projection.ok)throw Error('CONTEXT_DESCRIPTOR_NOT_ACTIVE');
    const lens=projection.descriptor.lenses.find(item=>item.id===id);if(!lens)throw Error('UNKNOWN_CONTEXT_LENS:'+id);
    this.state.activeLensId=id;this.state.activeTabId=lens.tabs[0].id;this.state.lastTransition='lens';return this.snapshot();
  }
  selectTab(id,context={}){
    const projection=this.project(context);if(!projection.ok)throw Error('CONTEXT_DESCRIPTOR_NOT_ACTIVE');
    const lens=projection.descriptor.lenses.find(item=>item.id===this.state.activeLensId)||projection.descriptor.lenses[0],tab=lens.tabs.find(item=>item.id===id);if(!tab)throw Error('UNKNOWN_CONTEXT_TAB:'+id);
    this.state.activeLensId=lens.id;this.state.activeTabId=tab.id;this.state.lastTransition='tab';return this.snapshot();
  }
  setPinned(value=true){this.state.pinned=value===true;const owner=this.transientOwner as InspectorTransientOwner & {setDismissalPolicy?(id:string,policy:{escapeDismiss?:boolean;outsideDismiss?:boolean}):boolean};owner.setDismissalPolicy?.(this.transientId,{escapeDismiss:!this.state.pinned});this.state.lastTransition=this.state.pinned?'pin':'unpin';return this.snapshot();}
  hostAction(action,payload:{reason?:string;restore?:boolean;id?:string}={},context={}){
    if(action==='inspector.pin')return this.setPinned(true);
    if(action==='inspector.unpin')return this.setPinned(false);
    if(action==='inspector.toggle-pin')return this.setPinned(!this.state.pinned);
    if(action==='inspector.close')return this.close(payload.reason||'explicit',{restore:payload.restore!==false});
    if(action==='inspector.lens')return this.selectLens(payload.id,context);
    if(action==='inspector.tab')return this.selectTab(payload.id,context);
    throw Error('UNKNOWN_CONTEXT_HOST_ACTION:'+action);
  }
  project(context={}){
    const providerId=this.state.activeProviderId;if(!providerId)return Object.freeze({ok:false,code:'NO_ACTIVE_DESCRIPTOR'});
    const result=this.inspect(providerId,context);
    if(!result.ok)return this.reconcileActiveInvalidation(result,'project');
    const descriptor=result.descriptor;
    const lens=descriptor.lenses.find(item=>item.id===this.state.activeLensId)||descriptor.lenses[0],tab=lens.tabs.find(item=>item.id===this.state.activeTabId)||lens.tabs[0];
    this.state.activeDescriptorId=descriptor.id;this.state.activeLensId=lens.id;this.state.activeTabId=tab.id;this.state.lastTransition='project';this.assertPresentationOnlyState();
    return Object.freeze({ok:true,descriptor,lens,tab,policy:this.policy,state:this.snapshot()});
  }
  renderHTML(context={}){
    const projection=this.project(context);if(!projection.ok)return `<aside class="context-inspector" data-context-inspector-owner="${esc(this.ownerId)}" data-context-status="${esc(projection.code)}" aria-label="${T('مفتش السياق','Context inspector')}"></aside>`;
    return this.presentation.renderDescriptor({...projection,ownerId:this.ownerId});
  }
}
