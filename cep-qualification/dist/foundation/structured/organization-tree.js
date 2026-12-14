import {createPointerDropIndicator} from '../global/drop-indicator.js';
import {projectContextInspectorHTML} from '../global/context-inspector.js';
import {renderStructuredOutlineNode,resolveStructuredOutlineKeyboardIntent} from './outline-host.js';
import {defineContextDescriptorProvider} from '../global/context-descriptor-contract.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {resolveOrganizationDrop} from './organization-drop.js';
import {bindExistingChoiceList} from '../global/contextual-completion.js';

const E=(v    )=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const semanticIcon=(key       )=>{
 const paths={'i-home':'M3 10 12 3l9 7v11H3ZM9 21v-8h6v8','i-route':'M5 4h12a4 4 0 0 1 0 8H7a4 4 0 0 0 0 8h12M4 2v4M20 18v4','i-grid':'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z','i-file':'M5 2h9l5 5v15H5ZM14 2v6h5M8 12h8M8 16h6','i-tag':'M3 3h8l10 10-8 8L3 11ZM7 7h.01','i-course':'M2 8 12 3l10 5-10 5ZM6 11v6c4 4 8 4 12 0v-6M22 8v9','i-lesson':'M5 3h14v18H5ZM8 7h8M8 11h8M8 15h4',
  'i-collection':'M4 8h16v12H4ZM7 8V5h10v3M9 5V2h6v3M8 12h8M8 16h5',
  'i-mirror':'M4 5h13v13H4ZM8 9h13v13H8ZM12 13h5M12 16h4',
  'i-collection-reference':'M4 11V5h13v6M7 5V2h7v3M4 14h7v7H4ZM14 17h7m-3-3 3 3-3 3'};
 return `<svg class="ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">${paths[key]?`<path d="${paths[key]}"/>`:`<use href="#${key}"/>`}</svg>`;
};
const organizationIcons                      ={root:'i-home',folder:'i-folder','folder-root':'i-home',collection:'i-collection','collection-reference':'i-collection-reference',document:'i-file','ku-reference':'i-link','library-resource':'i-link','related-learning':'i-route',journey:'i-route',course:'i-course',module:'i-grid',lesson:'i-lesson',activity:'i-check',resource:'i-link',tag:'i-tag',view:'i-panel',note:'i-note',mirror:'i-mirror','note-link':'i-link'};
const organizationKind=(node    )=>node.mirror?'mirror':node.linked?'note-link':node.kind==='folder'&&!node.parentId?'folder-root':node.kind||'collection';
const organizationIcon=(node    ,kind       )=>node.iconKey||organizationIcons[kind]||(node.folder?'i-folder':'i-file');
export const ORGANIZATION_TREE_CONTRACT=Object.freeze({id:'OrganizationTreePresentationOwner',domainMutation:false,selectionDistinctFromOpen:true,outlineRenderer:'StructuredOutlinePresentationHost'});

/** Matching identities plus contextual ancestors; the domain model stays whole. */
export function organizationProjection(nodes      ,{query='',documentIds=null,noteIds=null,placementIds=null,filtered=false}    ={}){
 const source=nodes.filter(n=>!n.archived),byId=new Map(source.map(n=>[n.id,n])),matches=new Set        (),included=new Set        (),q=query.trim().toLocaleLowerCase();
 for(const node of source){
  const auxiliary=['tags','views','tag','view'].includes(node.id)||['tag','view'].includes(node.kind);
  const eligible=node.noteId?(!noteIds||noteIds.has(node.noteId))&&(!placementIds||placementIds.has(node.id)):node.documentId?(!documentIds||documentIds.has(node.documentId)):!filtered||auxiliary||node.matchesOrganizationScope===true;
  if(eligible&&(!q||String(node.label).toLocaleLowerCase().includes(q)))matches.add(node.id);
 }
 for(const id of matches){
  for(let current=id;current&&byId.has(current)&&!included.has(current);current=byId.get(current).parentId)included.add(current);
 }
 return {source,byId,matches,included};
}

/** Read-only target selection reuses the same outline renderer and keyboard owner. */
export function mountOrganizationTargetPicker(host            ,nodes      ,{multiple=true,onChange=(_ids    )=>{},selected=new Set        (),drop=null,initialCollapsed=new Set        ()}    ={}){
 const folders=nodes.filter(n=>n.folder).map(n=>n.id),expanded=new Set(folders.filter(id=>!initialCollapsed.has(id))),filterCollapsed=new Set        ();let query='',focused            =null;
 const choose=(id       )=>{if(!nodes.some(row=>row.id===id))return;if(!multiple)selected.clear();if(multiple&&selected.has(id))selected.delete(id);else selected.add(id);focused=id;render();onChange(new Set(selected));};
 const render=()=>{
  const old=host.contains(document.activeElement)?(document.activeElement               ).dataset.treeId:null,map=new Map(nodes.map(n=>[n.id,n])),matches=new Set        ();
  for(const n of nodes)if(!query||n.label.toLocaleLowerCase().includes(query)){let id=n.id;while(id&&!matches.has(id)){matches.add(id);id=map.get(id)?.parentId;}}
  const children=new Map           ();for(const n of nodes){const parent=map.has(n.parentId)?n.parentId:null;if(!children.has(parent))children.set(parent,[]);children.get(parent).push(n);}
  const roots      =[],pending=[{parent:null               ,output:roots}],seen=new Set        ();
  while(pending.length){
   const {parent,output}=pending.pop() ;
   for(const n of children.get(parent)||[]){
    if(!matches.has(n.id)||seen.has(n.id))continue;
    seen.add(n.id);
    const descendants      =[],kind=organizationKind(n);
    output.push({id:n.id,kind:n.kind||'collection',label:n.label,children:descendants,expanded:query?!filterCollapsed.has(n.id):expanded.has(n.id),selected:selected.has(n.id),focused:(old||focused)===n.id,iconKey:organizationIcon(n,kind),secondary:n.identityLabel?[{element:'small',text:n.identityLabel}]:[],countText:n.count===undefined?null:String(n.count),activationDataset:{organizationGlyph:kind}});
    pending.push({parent:n.id,output:descendants});
   }
  }
  host.setAttribute('role','tree');host.setAttribute('aria-multiselectable',String(multiple));
  const fragment=host.ownerDocument.createDocumentFragment();
  roots.forEach((n,i)=>fragment.append(renderStructuredOutlineNode(host.ownerDocument,n,{query,level:1,pos:i+1,setSize:roots.length,iconRenderer:semanticIcon})));
  host.replaceChildren(fragment);
  const rows=[...host.querySelectorAll             ('.treeitem')];if(!rows.some(r=>r.tabIndex===0)&&rows[0])rows[0].tabIndex=0;
  const toggle=(id       )=>{if(query)filterCollapsed.has(id)?filterCollapsed.delete(id):filterCollapsed.add(id);else expanded.has(id)?expanded.delete(id):expanded.add(id);focused=id;render();};
  for(const row of rows){const id=row.dataset.treeId;row.onclick=event=>{if((event.target               ).closest('.treeexp')&&row.dataset.hasChildren==='true')toggle(id);else choose(id);};row.onkeydown=event=>{if([' ','Enter'].includes(event.key)){event.preventDefault();choose(id);return;}const rtl=document.documentElement.dir==='rtl',key=rtl?(event.key==='ArrowLeft'?'ArrowRight':event.key==='ArrowRight'?'ArrowLeft':event.key):event.key,intent    =resolveStructuredOutlineKeyboardIntent({key,item:row,items:rows,hasChildren:row.dataset.hasChildren==='true',expanded:row.getAttribute('aria-expanded')==='true',parentId:map.get(id)?.parentId});if(!intent.handled)return;event.preventDefault();if(['expand','collapse'].includes(intent.action))toggle(id);else{const target=intent.target||rows.find(r=>r.dataset.treeId===intent.targetId);target?.focus();}};}
  if(old)rows.find(r=>r.dataset.treeId===old)?.focus({preventScroll:true});
 };
 const life=new AbortController(),indicator=createPointerDropIndicator(host.ownerDocument);let drag    =null,suppressClick=false;
 const cancel=()=>{indicator.hide();const prior=drag;if(prior?.frame)cancelAnimationFrame(prior.frame);if(prior?.hoverTimer)clearTimeout(prior.hoverTimer);if(prior?.started){suppressClick=true;drop?.gesture?.(false);}drag=null;delete host.dataset.organizationDragging;host.querySelectorAll('[data-organization-drop]').forEach(n=>n.removeAttribute('data-organization-drop'));if(prior&&host.hasPointerCapture(prior.pointerId))host.releasePointerCapture(prior.pointerId);};
 if(drop){const signal=life.signal;
  host.addEventListener('dragstart',event=>event.preventDefault(),{signal});
  host.addEventListener('click',event=>{if(suppressClick){event.preventDefault();event.stopImmediatePropagation();suppressClick=false;}},{capture:true,signal});
  host.addEventListener('pointerdown',event=>{suppressClick=false;const row=(event.target           ).closest             ('[data-tree-id]'),node=nodes.find(n=>n.id===row?.dataset.treeId);if(event.button!==0||!node||!drop.canDrag(node)||(event.target           ).closest('.treeexp'))return;drag={id:node.id,pointerId:event.pointerId,x:event.clientX,y:event.clientY,token:drop.token(),started:false,target:null};},{signal});
  const move=(event             ,startAllowed=true)=>{
   if(!drag||drag.pointerId!==event.pointerId)return;if(drop.token()!==drag.token){cancel();return;}
   if(!drag.started){if(!startAllowed||Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<6)return;drag.started=true;host.dataset.organizationDragging='true';drop.gesture?.(true);host.setPointerCapture(event.pointerId);}
   event.preventDefault();drag.xNow=event.clientX;drag.yNow=event.clientY;if(drop.precise&&!host.contains(host.ownerDocument.elementFromPoint(event.clientX,event.clientY))){drag.valid=false;if(drag.hoverTimer)clearTimeout(drag.hoverTimer);drag.hoverTarget=null;indicator.hide();return;}const source=nodes.find(n=>n.id===drag.id),row=host.ownerDocument.elementFromPoint(event.clientX,event.clientY)?.closest             ('[data-tree-id]');
   const rows=[...host.querySelectorAll             ('[data-tree-id]')].filter(row=>row.checkVisibility?row.checkVisibility():!!row.getClientRects().length),slot=drop.precise?resolveOrganizationDrop({rows:rows.map(element=>({id:element.dataset.treeId,level:element.getAttribute('aria-level'),box:element.getBoundingClientRect(),expander:element.querySelector('.treeexp').getBoundingClientRect(),element})),nodes,x:event.clientX,y:event.clientY,rtl:document.documentElement.dir==='rtl',step:18*(Number(getComputedStyle(host).getPropertyValue('--cep-ui-scale'))||1),siblingEligible:node=>!drop.siblingEligible||drop.siblingEligible(source,node),canContain:node=>node.kind==='collection'||node.id==='unfiled'}):null;
   const target=slot?nodes.find(n=>n.id===slot.targetId):host.contains(row)?nodes.find(n=>n.id===row.dataset.treeId):null;
   drag.slot=slot;drag.target=target?.id||null;drag.valid=!!target&&drop.canDrop(source,target,slot);
   host.querySelectorAll('[data-organization-drop]').forEach(n=>n.removeAttribute('data-organization-drop'));const marker=slot?.element||row;if(drag.valid)marker?.setAttribute('data-organization-drop',slot?.slot||'into');drag.indicatorVisible=indicator.show({element:slot?.indicatorElement||marker,edgeElement:slot?.slot==='after'?marker:null,placement:slot?.slot||'into',valid:drag.valid,indent:slot?.slot==='into'?12:0,label:drag.valid?source.label+' → '+target.label:''});
   if(drop.precise){
    const hover=drag.valid&&slot?.slot==='into'&&marker?.getAttribute('aria-expanded')==='false'?target.id:null;
    if(hover!==drag.hoverTarget){if(drag.hoverTimer)clearTimeout(drag.hoverTimer);drag.hoverTarget=hover;if(hover){const current=drag;drag.hoverTimer=setTimeout(()=>{if(drag!==current||drop.token()!==current.token)return;expanded.add(hover);filterCollapsed.delete(hover);render();move({pointerId:current.pointerId,clientX:current.xNow,clientY:current.yNow,preventDefault(){}}                ,false);},550);}}
    if(!drag.frame){const current=drag;let scroll            =host;while(scroll.parentElement&&!(scroll.scrollHeight>scroll.clientHeight+1&&/(auto|scroll)/.test(getComputedStyle(scroll).overflowY)))scroll=scroll.parentElement;
     const tick=()=>{if(drag!==current)return;if(!host.isConnected){cancel();return;}const bounds=scroll.getBoundingClientRect(),inside=current.xNow>=bounds.left&&current.xNow<=bounds.right&&current.yNow>=bounds.top&&current.yNow<=bounds.bottom,speed=inside?(current.yNow<bounds.top+32?-12:current.yNow>bounds.bottom-32?12:0):0;
      if(!speed){current.frame=null;return;}const before=scroll.scrollTop;scroll.scrollBy(0,speed);if(scroll.scrollTop===before){current.frame=null;return;}move({pointerId:current.pointerId,clientX:current.xNow,clientY:current.yNow,preventDefault(){}}                ,false);if(drag===current)current.frame=requestAnimationFrame(tick);};current.frame=requestAnimationFrame(tick);
    }
   }
  };
  host.addEventListener('pointermove',event=>move(event),{signal});
  host.addEventListener('pointerup',event=>{if(!drag||drag.pointerId!==event.pointerId)return;if(drag.started)move(event,false);if(!drag)return;const visible=drag.valid&&drag.indicatorVisible&&indicator.refresh(),prior=drag;cancel();if(!prior.started)return;event.preventDefault();suppressClick=true;if(visible&&drop.token()===prior.token)Promise.resolve(drop.commit(nodes.find(n=>n.id===prior.id),nodes.find(n=>n.id===prior.target),prior.token,prior.slot)).catch(error=>drop.error?.(error));},{signal});
  for(const name of ['pointercancel','lostpointercapture'])host.addEventListener(name,cancel,{signal});window.addEventListener('blur',cancel,{signal});window.addEventListener('keydown',event=>{if(event.key==='Escape'&&drag?.started){event.preventDefault();event.stopImmediatePropagation();cancel();}},{capture:true,signal});
 }
 const filter=(value       )=>{cancel();query=value.trim().toLocaleLowerCase();filterCollapsed.clear();render();};
 const connectSearch=(input                 )=>{
  const rows=()=>[...host.querySelectorAll             ('.treeitem')].filter(row=>!row.closest('[hidden],[inert]'));
  const sync=()=>filter(input.value);
  input.addEventListener('input',sync,{signal:life.signal});
  input.setAttribute('aria-controls',host.id||=(`organization-target-${crypto.randomUUID()}`));
  bindExistingChoiceList(input,{items:rows,key:row=>row.dataset.treeId ,signal:life.signal,accept:row=>choose(row.dataset.treeId ),
    show:row=>{
      for(const previous of host.querySelectorAll('[data-completion-highlight]'))previous.removeAttribute('data-completion-highlight');
      if(!row){input.removeAttribute('aria-activedescendant');return;}
      row.id||=`organization-candidate-${crypto.randomUUID()}`;
      row.dataset.completionHighlight='true';input.setAttribute('aria-activedescendant',row.id);row.scrollIntoView({block:'nearest'});
    }});
  sync();
 };
 render();return {filter,connectSearch,selection:selected,collapsedFolders:()=>new Set(folders.filter(id=>!expanded.has(id))),dragState:()=>drag?{...drag}:null,dispose:()=>{cancel();life.abort();}};
}

export function openCollectionTargetPicker(workspace    ,collections      ,{value='',label=T('المجموعة','Collection'),allowUnfiled=true,emptyLabel=T('بلا مجموعة / المستوى الأعلى','Unfiled / Top level'),onSelect=(_id    )=>{}}    ={}){
 let tree                                                      =null;
 return workspace.picker(label,`<input type="search" data-collection-tree-search aria-label="${T('بحث المجموعات','Search collections')}"><div data-collection-target-tree class="transfer-tree"></div>`,{onClose:()=>tree?.dispose(),onMount:(root    )=>{
  const nodes=collections.map(c=>({id:c.collection_id,parentId:c.parent_id,label:c.name,kind:'collection',folder:true}));
  if(allowUnfiled)nodes.unshift({id:'__presentation_unfiled',parentId:null,label:emptyLabel,kind:'group',folder:false});
  tree=mountOrganizationTargetPicker(root.querySelector('[data-collection-target-tree]'),nodes,{multiple:false,selected:new Set(value?[value]:[]),onChange:ids=>{const id=[...ids][0];workspace.closeMenu();onSelect(id==='__presentation_unfiled'?'':id);}});tree.connectSearch(root.querySelector('input'));
 }});
}

/** One presenter; domain adapters own records, validation, persistence and commands. */
export class OrganizationTree {
 foundation    ;adapter    ;root            ;tree            ;scroll            ;selected=new Set        ();expanded=new Set        ();focused            =null;anchor            =null;query='';busy=false;generation=0;nodes      =[];error='';revision    ;scrollTop=0;dropIndicator                                                   =null;storageKey       ;pending    =null;hasSavedView=false;drag    =null;suppressClick=false;
 catalogFilter                 =null;catalogScopeKey='';projectionEpoch=0;
 catalogFilterActive=false;noteFilter                 =null;notePlacementFilter                 =null;filterCollapsed=new Set        ();
 queryLoading=false;
 sectionTrees=new Map                    ();selectionBar            ;boundScroll                 =null;onPaneScroll=()=>{this.scrollTop=this.scroll.scrollTop;this.saveView();};
 rows(){return [this.tree,...this.sectionTrees.values()].flatMap(host=>[...host.querySelectorAll             ('.treeitem')]);}
 row(id       ){return this.rows().find(row=>row.dataset.treeId===id);}
 constructor(foundation    ,adapter    ){
  this.foundation=foundation;this.adapter=adapter;this.storageKey='cep.organization-tree.'+adapter.surface;
  try{const raw=localStorage.getItem(this.storageKey);this.hasSavedView=!!raw;const saved=JSON.parse(raw||'{}');this.expanded=new Set(saved.expanded||[]);this.selected=new Set(saved.selected||[]);this.focused=saved.focused||null;this.scrollTop=saved.scrollTop||0;}catch{}
  for(const action of adapter.actions){const id=this.commandId(action.id);if(!foundation.registry.commands.has(id))foundation.registry.register(id,adapter.owner,action.label,async(payload    ={})=>{
   if(payload.selectionToken&&payload.selectionToken!==this.token())return {ok:false,code:'STRUCTURE_SELECTION_CHANGED'};
   return this.execute(action.id,payload);
  },()=>this.busy?T('عملية قيد التنفيذ','An operation is pending'):this.queryLoading&&action.id!=='retry'?T('جارٍ تحديث البنية','Updating the matching structure'):adapter.available(action.id,this.selection(),this.nodes));}
  const inspector=foundation.wave3Assembly?.contextInspector;
  if(inspector){const provider=defineContextDescriptorProvider({id:'organization-'+adapter.surface,family:'structured',owner:adapter.owner,isApplicable:()=>this.selected.size>0,describe:()=>this.contextDescriptor()});inspector.registerProvider(provider);}
  window.addEventListener('blur',()=>this.cancelDrag());window.addEventListener('keydown',event=>{if(event.key==='Escape'&&this.drag?.started){event.preventDefault();event.stopImmediatePropagation();this.cancelDrag();}},true);
 }
 commandId(action       ){return 'structure.'+this.adapter.surface+'.'+action;}
 token(){return JSON.stringify([this.revision,this.projectionEpoch,[...this.selected].sort()]);}
 setCatalogProjection(ids            ,active        ,scopeKey       ){
  if(scopeKey!==this.catalogScopeKey||active!==this.catalogFilterActive||!this.catalogFilter||ids.size!==this.catalogFilter.size||[...ids].some(id=>!this.catalogFilter .has(id))){this.cancelDrag();this.projectionEpoch++;}
  this.catalogFilter=ids;this.catalogFilterActive=active;this.catalogScopeKey=scopeKey;
 }
 selection(){return this.nodes.filter(n=>this.selected.has(n.id));}
         savedViewToken            =null;
 saveView(){
  try{
   const token=JSON.stringify({expanded:[...this.expanded],selected:[...this.selected],focused:this.focused,scrollTop:this.scroll?.scrollTop??this.scrollTop});
   if(token===this.savedViewToken)return;
   localStorage.setItem(this.storageKey,token);
   this.savedViewToken=token;
  }catch{/* The mounted tree can still retain the current state. */}
 }
 mount(host            ){
  if(this.root?.isConnected&&host.contains(this.root))return;
  this.cancelDrag();
  this.root=document.createElement('section');this.root.dataset.structurePane=this.adapter.surface;this.root.className='organization-pane';
  this.root.innerHTML=`<div class="organization-heading"><label><span class="sr-only">${T('بحث داخل الشجرة','Search within tree')}</span><input type="search" data-organization-search placeholder="${T('بحث داخل الشجرة…','Search within tree…')}" value="${E(this.query)}"></label><button class="btn iconbtn" data-organization-menu aria-label="${T('إجراءات البنية','Structure actions')}">⋯</button></div><div data-organization-selection role="toolbar" aria-label="${T('إجراءات التحديد','Selection actions')}" hidden></div><p data-organization-status role="status"></p><div class="organization-scroll" tabindex="-1"><div role="tree" aria-multiselectable="true" aria-label="${T('البنية','Structure')}"></div></div>`;
  host.append(this.root);this.tree=this.root.querySelector('[role="tree"]');this.scroll=host.closest             ('#leftPane .pbody')||this.root.querySelector('.organization-scroll');this.selectionBar=this.root.querySelector('[data-organization-selection]');
  if(this.boundScroll!==this.scroll){this.boundScroll?.removeEventListener('scroll',this.onPaneScroll);this.scroll.addEventListener('scroll',this.onPaneScroll,{passive:true});this.boundScroll=this.scroll;}
  this.root.querySelector                  ('[data-organization-search]').oninput=(event    )=>{if(this.query!==event.target.value){this.cancelDrag();this.projectionEpoch++;}this.query=event.target.value;this.render();};
  this.root.querySelector                   ('[data-organization-menu]').onclick=(event    )=>this.menu(event.currentTarget,null);
  this.tree.oncontextmenu=(event    )=>{if(!event.target.closest('.treeitem,[data-organization-row-menu]')){event.preventDefault();this.selected.clear();this.renderSelection();this.projectContext();this.menu(this.root.querySelector                   ('[data-organization-menu]'),event);}};
  let firstClick                                   =null;
  this.root.addEventListener('click',event=>{
   if(this.suppressClick){event.preventDefault();event.stopImmediatePropagation();this.suppressClick=false;firstClick=null;return;}
   if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey){firstClick=null;return;}
   const target=event.target           ,row=target.closest             ('[data-tree-id]');
   if(event.detail===1){
    firstClick=row?.dataset.treeId&&!(row.dataset.hasChildren==='true'&&target.closest('.treeexp'))?{id:row.dataset.treeId,x:event.clientX,y:event.clientY}:null;
    return;
   }
   const prior=firstClick;firstClick=null;
   const current=prior&&this.row(prior.id);
   // Selecting a row can reveal the toolbar and move the row before the
   // browser's second click. Keep activation bound to the first row.
   if(event.detail!==2||!prior||Math.hypot(event.clientX-prior.x,event.clientY-prior.y)>5||
     this.selected.size!==1||!this.selected.has(prior.id)||!current||!(current.checkVisibility?.()??current.getClientRects().length))return;
   event.preventDefault();event.stopImmediatePropagation();this.invoke('open');
  },true);
  this.root.addEventListener('pointerdown',()=>{this.suppressClick=false;},true);
  this.root.onpointermove=event=>this.dragMove(event);this.root.onpointerup=event=>this.dragEnd(event);this.root.onpointercancel=()=>this.cancelDrag();this.root.onlostpointercapture=()=>this.cancelDrag();
  this.render();
 }
 async refresh(){
  const generation=++this.generation;
  try{const result=await this.adapter.read();if(generation!==this.generation)return;this.queryLoading=false;this.root?.setAttribute('aria-busy','false');if(this.root?.isConnected&&this.revision===result.revision&&JSON.stringify(this.nodes)===JSON.stringify(result.nodes)){this.error='';return;}this.nodes=result.nodes;this.revision=result.revision;this.error='';this.selected=new Set([...this.selected].filter(id=>this.nodes.some(n=>n.id===id&&!n.archived)));this.render();const inspector=this.foundation.wave3Assembly?.contextInspector,inspectorState=inspector?.snapshot?.();if(inspectorState?.open===true&&inspectorState.activeProviderId==='organization-'+this.adapter.surface)this.projectContext();}
  catch(error){if(generation!==this.generation||error.message==='STRUCTURE_QUERY_SUPERSEDED')return;this.error=String(error.message||error);this.render();}
 }
 descriptors(){
  const projection=organizationProjection(this.nodes,{query:this.query,documentIds:this.catalogFilter,noteIds:this.noteFilter,placementIds:this.notePlacementFilter,filtered:this.catalogFilterActive}),{source,byId:map,matches,included}=projection,children=new Map                   ();
  for(const n of source){const parent=map.has(n.parentId)?n.parentId:null;if(!children.has(parent))children.set(parent,[]);children.get(parent) .push(n);}
  const q=this.query.trim().toLocaleLowerCase();
  const result      =[],seen=new Set        (),pending=[{parent:null               ,target:result}];
  while(pending.length){
   const {parent,target}=pending.pop() ;
   const siblings=children.get(parent)||[];
   siblings.sort((a,b)=>(a.order||0)-(b.order||0)||(a.sortIndex||0)-(b.sortIndex||0)||a.id.localeCompare(b.id));
   for(const n of siblings){
    if(!included.has(n.id)||seen.has(n.id))continue;
    seen.add(n.id);
    const contextOnly=!matches.has(n.id),descendants      =[],kind=organizationKind(n);
    target.push({id:n.id,kind:n.mirror?'mirror':n.kind,label:n.label,children:descendants,
     expanded:q||this.catalogFilterActive?!this.filterCollapsed.has(n.id):this.expanded.has(n.id),
     focused:n.id===this.focused,current:n.current===true,selected:this.selected.has(n.id),
     countText:(children.get(n.id)||[]).filter(child=>included.has(child.id)).length||null,
     secondary:[{element:'small',text:contextOnly?T('مسار إلى نتيجة','Path to a match'):n.identityLabel||this.adapter.kindLabel(n.kind)}],
     activationDataset:{organizationTarget:n.id,organizationGlyph:kind,contextOnly:String(contextOnly)},statusText:n.status||'',
     iconKey:organizationIcon(n,kind)});
    pending.push({parent:n.id,target:descendants});
   }
  }
  return result;
 }
 render(){
  if(!this.root?.isConnected)return;
  const search=this.root.querySelector                  ('[data-organization-search]');if(search){search.placeholder=T('بحث داخل الشجرة…','Search within tree…');search.setAttribute('aria-label',T('بحث داخل الشجرة','Search within tree'));}
  this.root.querySelector('[data-organization-menu]')?.setAttribute('aria-label',T('إجراءات البنية','Structure actions'));
  this.foundation.workspace.setRegionLabel('LEFT',this.adapter.surface==='learn'?T('مسارات التعلّم','Learning structure'):this.adapter.surface==='notes'?T('تنظيم الملاحظات','Note organization'):T('بنية المكتبة','Library structure'));
  const outlineLabel=this.root.querySelector('.organization-outline > summary');if(outlineLabel)outlineLabel.textContent=T('مخطط المستند الحالي','Current document outline');
  const oldFocus=this.rows().includes(document.activeElement               )?(document.activeElement               ).dataset.treeId:null;
  const scroll=this.scroll.scrollTop||this.scrollTop;
  const descriptors=this.descriptors(),included=new Set        ();
  const pending=[descriptors];
  while(pending.length)for(const node of pending.pop() ){included.add(node.id);if(node.children?.length)pending.push(node.children);}
  const selectionChanged=[...this.selected].some(id=>!included.has(id));
  if(selectionChanged){this.cancelDrag();this.selected=new Set([...this.selected].filter(id=>included.has(id)));}
  if(this.focused&&!included.has(this.focused))this.focused=null;if(this.anchor&&!included.has(this.anchor))this.anchor=null;
  const renderNodes=(host            ,nodes      )=>host.replaceChildren(...nodes.map((n,i)=>renderStructuredOutlineNode(document,n,{query:this.query,level:1,pos:i+1,setSize:nodes.length,iconRenderer:semanticIcon})));
  if(this.adapter.surface==='notes'&&this.sectionTrees.size){renderNodes(this.tree,descriptors.find(n=>n.id==='collections')?.children||[]);for(const [kind,host] of this.sectionTrees)renderNodes(host,descriptors.find(n=>n.id===kind)?.children||[]);}else renderNodes(this.tree,descriptors);
  const rows=this.rows(),byId=new Map(this.nodes.map(n=>[n.id,n]));
  if(!rows.some(row=>row.tabIndex===0)&&rows.length)rows[0].tabIndex=0;
  for(const row of rows){
   const id=row.dataset.treeId,node=byId.get(id);
   row.title=node.label;
   const more=document.createElement('button');more.type='button';more.className='btn iconbtn organization-row-menu';more.dataset.organizationRowMenu=id;more.textContent='⋯';more.setAttribute('aria-label',T('إجراءات: ','Actions: ')+node.label);row.after(more);
   more.onclick=(event    )=>{event.stopPropagation();if(!this.selected.has(id))this.select(id,{});this.menu(more,null);};
   row.onclick=(event    )=>{if(event.target.closest('.treeexp')&&row.dataset.hasChildren==='true'){this.toggle(id);return;}this.select(id,event);};
   row.oncontextmenu=(event    )=>{event.preventDefault();if(!this.selected.has(id))this.select(id,{});this.menu(row,event);};
   row.onkeydown=(event    )=>this.keydown(event,row);
   row.draggable=false;row.ondragstart=event=>event.preventDefault();
   row.onpointerdown=event=>{if(event.button!==0||node.virtual&&!node.documentId&&!node.noteId||this.busy||this.queryLoading||(event.target               ).closest('.treeexp'))return;this.drag={pointerId:event.pointerId,id,x:event.clientX,y:event.clientY,started:false,targetId:null};};
   row.ondragover=(event    )=>{if(this.adapter.canContain(node))event.preventDefault();};
   row.ondrop=(event    )=>{event.preventDefault();const noteId=event.dataTransfer.getData('text/cep-note-id');if(noteId&&this.adapter.surface==='notes'&&node.kind==='collection'){this.commit(()=>this.adapter.moveExternalNote(noteId,id));return;}try{const data=JSON.parse(event.dataTransfer.getData('application/x-cep-structure'));if(data.surface!==this.adapter.surface||data.token!==this.token())return;this.invoke('move',{parentId:id});}catch{}};
  }
  this.renderSelection({persistView:false});
  if(selectionChanged)this.projectContext();
  const countedRows=this.adapter.surface==='notes'?[...this.tree.querySelectorAll             ('.treeitem')]:rows,count=countedRows.filter(row=>!row.closest('.treechildren[hidden]')).length,contextCount=countedRows.filter(row=>row.dataset.contextOnly==='true').length;
  const status=this.root.querySelector             ('[data-organization-status]');status.textContent=this.error?T('تعذرت العملية. أعد المحاولة: ','Operation unavailable. Retry: ')+this.error:countedRows.length?`${count} ${this.adapter.surface==='notes'?T('صفًا في شجرة المجموعات','collection tree rows'):T('صفًا في الشجرة','tree rows')}${contextCount?' · '+contextCount+' '+T('مسارات سياقية','context paths'):''}`:T('لا توجد عناصر مطابقة. استخدم إجراءات البنية للإنشاء.','No matching items. Use Structure actions to create.');
  status.dataset.error=String(!!this.error);this.scroll.scrollTop=scroll;this.scrollTop=this.scroll.scrollTop;
  if(oldFocus)this.row(oldFocus)?.focus({preventScroll:true});
  this.saveView();
 }
 select(id       ,event    ){
  const visible=this.rows().filter(row=>row.checkVisibility?row.checkVisibility():!!row.getClientRects().length).map(row=>row.dataset.treeId);
  if(event.shiftKey&&this.anchor&&visible.includes(this.anchor)){const a=visible.indexOf(this.anchor),b=visible.indexOf(id);if(!event.ctrlKey&&!event.metaKey)this.selected.clear();visible.slice(Math.min(a,b),Math.max(a,b)+1).forEach(id=>this.selected.add(id));}
  else if(event.ctrlKey||event.metaKey){if(this.selected.has(id))this.selected.delete(id);else this.selected.add(id);this.anchor=id;}
  else{this.selected=new Set([id]);this.anchor=id;}
  this.focused=id;this.renderSelection();if(!this.drag?.started)this.projectContext();
 }
 renderSelection({persistView=true}={}){
  if(!this.root?.isConnected)return;
  this.root.dataset.hasSelection=String(this.selected.size>0);
  this.rows().forEach(row=>{row.setAttribute('aria-selected',String(this.selected.has(row.dataset.treeId)));row.tabIndex=row.dataset.treeId===this.focused?0:-1;});
  const bar=this.selectionBar;if(this.drag?.started)return;bar.replaceChildren();bar.hidden=!this.selected.size;
  const section=this.row(this.focused)?.closest('[data-notes-nav-section]');if(section&&section!==this.root.parentElement)section.querySelector('summary')?.after(bar);else this.root.querySelector('.organization-heading')?.after(bar);
  if(this.selected.size){for(const a of (this.adapter.contextActions?.(this.selection())||this.adapter.actions).filter(a=>a.selection&&['rename','child','move','up','down','edit','properties','relations','copyTo','contextLinks','assignTag'].includes(a.id))){const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=a.label;button.dataset.organizationAction=a.id;const available=this.foundation.registry.availability(this.commandId(a.id));button.disabled=!available.enabled;button.title=available.reason||a.label;button.onclick=()=>this.invoke(a.id);bar.append(button);}const more=document.createElement('button');more.type='button';more.className='btn';more.textContent=T('المزيد','More');more.onclick=()=>this.menu(more,null);bar.append(more);}
  if(this.adapter.surface==='notes'){
   const node=this.selected.size===1?this.selection()[0]:null,eligible=node&&['note','collection','collection-reference'].includes(node.kind);let relations=this.root.querySelector             ('[data-notes-left-relations]');
   if(!eligible)relations?.remove();else{
    if(!relations){relations=document.createElement('section');relations.dataset.notesLeftRelations='true';relations.setAttribute('aria-label',T('علاقات عنصر البنية المحدد','Selected Structure item relationships'));relations.style.cssText='padding:6px 10px;max-block-size:220px;overflow:auto;min-inline-size:0;overflow-wrap:anywhere';}
    bar.after(relations);const key=JSON.stringify([this.token(),node.id,document.documentElement.lang]);if(relations.dataset.selectionKey!==key){relations.dataset.selectionKey=key;this.foundation.notesManager?.mountRelationshipSection?.(relations,node,{compact:true});}
   }
  }
  if(persistView)this.saveView();
 }
 toggle(id       ){if(this.query||this.catalogFilterActive){if(this.filterCollapsed.has(id))this.filterCollapsed.delete(id);else this.filterCollapsed.add(id);}else if(this.expanded.has(id))this.expanded.delete(id);else this.expanded.add(id);this.focused=id;this.render();}
 cancelDrag(){
  const drag=this.drag;this.drag=null;if(drag?.frame)cancelAnimationFrame(drag.frame);clearTimeout(drag?.expandTimer);this.dropIndicator?.hide();if(drag?.started){this.suppressClick=true;this.renderSelection();}this.root?.querySelectorAll('[data-organization-drop]').forEach(node=>node.removeAttribute('data-organization-drop'));
  if(drag&&this.root?.hasPointerCapture?.(drag.pointerId))this.root.releasePointerCapture(drag.pointerId);
 }
 dragMove(event             ,autoscroll=true){
  const drag=this.drag;if(!drag||drag.pointerId!==event.pointerId)return;
  if(!drag.started){if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<6)return;drag.started=true;this.root.setPointerCapture(event.pointerId);if(!this.selected.has(drag.id))this.select(drag.id,{});drag.token=this.token();}
  event.preventDefault();if(drag.token!==this.token()){this.cancelDrag();return;}
  drag.xNow=event.clientX;drag.yNow=event.clientY;
  const rect=this.scroll.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom){drag.valid=false;this.dropIndicator?.hide();return;}
  const velocity=event.clientY<rect.top+32?-12:event.clientY>rect.bottom-32?12:0;
  if(autoscroll&&velocity&&!drag.frame){const tick=()=>{if(this.drag!==drag)return;const bounds=this.scroll.getBoundingClientRect(),inside=drag.xNow>=bounds.left&&drag.xNow<=bounds.right&&drag.yNow>=bounds.top&&drag.yNow<=bounds.bottom,speed=inside?(drag.yNow<bounds.top+32?-12:drag.yNow>bounds.bottom-32?12:0):0;if(!speed){drag.frame=null;return;}const before=this.scroll.scrollTop;this.scroll.scrollBy(0,speed);if(this.scroll.scrollTop===before){drag.frame=null;return;}this.dragMove({pointerId:drag.pointerId,clientX:drag.xNow,clientY:drag.yNow,preventDefault(){}}                ,false);drag.frame=requestAnimationFrame(tick);};drag.frame=requestAnimationFrame(tick);}else if(!velocity&&drag.frame){cancelAnimationFrame(drag.frame);drag.frame=null;}
  const selected=this.selection(),rows=[...this.tree.querySelectorAll             ('.treeitem')].filter(row=>row.checkVisibility?row.checkVisibility():!!row.getClientRects().length),scale=Number(this.foundation.preferences.values().scale)||1;
  const canPlace=node=>this.adapter.canPlace(node,selected);
  const resolved=resolveOrganizationDrop({rows:rows.map(element=>({id:element.dataset.treeId,level:element.getAttribute('aria-level'),box:element.getBoundingClientRect(),expander:element.querySelector('.treeexp').getBoundingClientRect(),element})),nodes:this.nodes,x:event.clientX,y:event.clientY,rtl:document.documentElement.dir==='rtl',step:18*scale,rootParent:this.adapter.surface==='notes'?'collections':null,siblingEligible:node=>this.adapter.surface!=='notes'||node.kind===selected[0]?.kind,canContain:node=>canPlace(node)||['unplaced','unfiled','collections'].includes(node.id)});
  if(!resolved){drag.valid=false;this.dropIndicator?.hide();return;}
  const {slot,parentId}=resolved,target=resolved.element,node=this.nodes.find(n=>n.id===resolved.targetId),parent=this.nodes.find(n=>n.id===parentId);
  const unplace=!!node&&slot==='into'&&(node.id==='unplaced'&&selected.every(n=>!!n.documentId&&!n.virtual)||node.id==='unfiled'&&selected.every(n=>n.kind==='note')||node.id==='collections'&&selected.every(n=>n.kind==='collection'));
  let allowed=(!node||!this.selected.has(node.id))&&(slot==='into'?!!node&&(canPlace(node)||unplace):!node?.virtual&&(!parent||canPlace(parent)||parent.id==='collections'||parent.id==='unfiled'))&&this.foundation.registry.availability(this.commandId('move')).enabled;
  if(this.adapter.surface==='notes'&&slot!=='into')allowed=allowed&&selected.every(n=>n.kind===(node?.kind||'collection')&&(n.kind!=='note'||!!n.placement===!!selected[0].placement));
  if(allowed){let id=parentId;const seen=new Set();while(id&&!seen.has(id)){if(this.selected.has(id)){allowed=false;break;}seen.add(id);id=this.nodes.find(n=>n.id===id)?.parentId;}}
  drag.valid=allowed;drag.targetId=allowed?resolved.targetId:null;drag.parentId=parentId;drag.slot=slot;drag.siblingIndex=Math.max(0,resolved.siblingIndex-selected.filter(n=>(n.parentId||null)===parentId&&(slot==='into'||n.order<resolved.siblingIndex)).length);this.root.querySelectorAll('[data-organization-drop]').forEach(n=>n.removeAttribute('data-organization-drop'));if(allowed)target?.setAttribute('data-organization-drop',slot);this.dropIndicator??=createPointerDropIndicator(this.root.ownerDocument);drag.indicatorVisible=this.dropIndicator.show({element:resolved.indicatorElement||target||this.tree,edgeElement:slot==='after'?target:null,placement:slot,valid:allowed,label:allowed?`${selected.length} → ${parent?.label||T('المستوى الأعلى','Top level')} · ${resolved.siblingIndex+1}`:'',indent:slot==='into'?12:0});
  if(allowed&&slot==='into'&&node&&target?.getAttribute('aria-expanded')==='false'&&drag.expandId!==node.id){clearTimeout(drag.expandTimer);drag.expandId=node.id;drag.expandTimer=setTimeout(()=>{if(this.drag===drag&&drag.valid&&drag.targetId===node.id){this.expanded.add(node.id);this.filterCollapsed.delete(node.id);this.render();this.dragMove({pointerId:drag.pointerId,clientX:drag.xNow,clientY:drag.yNow,preventDefault(){}}                ,false);}},550);}else if(slot!=='into'){clearTimeout(drag.expandTimer);drag.expandId=null;}
 }
 dragEnd(event             ){
  const drag=this.drag;if(!drag||drag.pointerId!==event.pointerId)return;this.dragMove(event,false);if(this.drag!==drag)return;const visible=drag.indicatorVisible&&this.dropIndicator?.refresh();this.cancelDrag();if(!drag.started)return;
  event.preventDefault();this.suppressClick=true;
  if(visible&&drag.valid&&drag.token===this.token())this.foundation.registry.execute(this.commandId('move'),{selectionToken:drag.token,parentId:drag.parentId,...(drag.targetId&&drag.slot==='before'?{beforeId:drag.targetId}:drag.targetId&&drag.slot==='after'?{afterId:drag.targetId}:{siblingIndex:drag.siblingIndex}),route:'structure-pointer-drop'});
 }
 keydown(event              ,row            ){
  if(event.isComposing)return;
  const id=row.dataset.treeId;
  if(event.key==='F2'){event.preventDefault();if(!this.selected.has(id))this.select(id,{});this.invoke('rename');return;}
  if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){event.preventDefault();if(!this.selected.has(id))this.select(id,{});this.menu(row,null);return;}
  if(event.key==='Enter'){event.preventDefault();if(!this.selected.has(id))this.select(id,{});this.invoke('open');return;}
  if(event.key===' '){event.preventDefault();this.select(id,{ctrlKey:true,shiftKey:event.shiftKey});return;}
  if(event.key==='Escape'){this.selected.clear();this.render();this.projectContext();return;}
  const rtl=document.documentElement.dir==='rtl',key=rtl?(event.key==='ArrowLeft'?'ArrowRight':event.key==='ArrowRight'?'ArrowLeft':event.key):event.key;
  const intent    =resolveStructuredOutlineKeyboardIntent({key,item:row,items:this.rows().filter(row=>row.checkVisibility?row.checkVisibility():!!row.getClientRects().length),hasChildren:row.dataset.hasChildren==='true',expanded:row.getAttribute('aria-expanded')==='true',parentId:this.nodes.find(n=>n.id===id)?.parentId});
  if(!intent.handled)return;event.preventDefault();
  if(intent.action==='expand'||intent.action==='collapse')this.toggle(id);
  else{const target=intent.target||this.row(intent.targetId||'');if(target){this.focused=target.dataset.treeId;this.rows().forEach(el=>el.tabIndex=el===target?0:-1);target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});if(event.shiftKey)this.select(this.focused,{shiftKey:true,ctrlKey:event.ctrlKey});this.saveView();}}
 }
 invoke(action       ,payload    ={}){return this.foundation.registry.execute(this.commandId(action),{selectionToken:this.token(),route:'structure',...payload});}
 menu(anchor            ,event    ){const rect=anchor.getBoundingClientRect(),token=this.token();this.foundation.workspace.menu((this.adapter.contextActions?.(this.selection())||this.adapter.actions).map(a=>this.commandId(a.id)),event?.clientX??rect.left,event?.clientY??rect.bottom,{invoker:anchor,contextProvider:()=>({selectionToken:token,route:'structure-menu'})});}
 async execute(action       ,payload    ){
  if(this.busy)return {ok:false,code:'STRUCTURE_BUSY'};
  try{const result=await this.adapter.execute(action,this.selection(),payload,this);if(result?.ok===false){this.error=result.code||'STRUCTURE_OPERATION_FAILED';this.render();}return result;}
  catch(error){this.error=String(error.message||error);this.render();return {ok:false,code:this.error};}
 }
 async commit(task                 ){
  this.busy=true;this.render();try{const receipt=await task();if(receipt?.ok===false)throw Error(receipt.code||'STRUCTURE_WRITE_FAILED');await this.adapter.afterCommit?.(receipt);await this.refresh();return receipt;}finally{this.busy=false;this.render();this.projectContext();}
 }
 inline(title       ,value       ,commit                             ){
  return this.foundation.workspace.inlineEdit({title,value,anchor:this.row(this.focused||'')||document.activeElement,attribute:'data-organization-name',commit:async name=>{if(!String(name).trim())return {ok:false,code:'STRUCTURE_NAME_REQUIRED'};return this.commit(()=>commit(name));}});
 }
 contextDescriptor(){
  const selected=this.selection(),node=selected[0],ids=selected.map(n=>n.id);
  const fields=[{id:'name',label:T('الاسم','Name'),value:selected.length===1?node.label:`${selected.length} ${T('عناصر','items')}`},{id:'kind',label:T('النوع','Type'),value:[...new Set(selected.map(n=>this.adapter.kindLabel(n.kind)))].join(' · ')},{id:'identity',label:T('المعرفات','IDs'),value:ids.join(', '),technical:true},{id:'parent',label:T('الموقع','Location'),value:selected.length===1?this.nodes.find(n=>n.id===node.parentId)?.label||T('المستوى الأعلى','Top level'):T('تحديد متعدد','Multiple selection')},{id:'source',label:T('مرجع المحتوى','Content reference'),value:selected.length===1?node.documentId||node.noteId||'':'',technical:true}];
  if(selected.length===1){
   fields.push({id:'order',label:T('الترتيب','Order'),value:node.order??0});
   if(node.description)fields.push({id:'description',label:T('الوصف','Description'),value:node.description});
   if(node.objective)fields.push({id:'objective',label:T('هدف إرشادي','Advisory objective'),value:node.objective});
   const links=(this.adapter.receipt.links||[]).filter(link=>link.sourceId===node.id||link.targetId===node.id);if(links.length)fields.push({id:'organization-links',label:T('العلاقات الواردة والصادرة','Incoming and outgoing links'),value:links.map(link=>(this.nodes.find(n=>n.id===link.sourceId)?.label||link.sourceId)+' → '+(this.nodes.find(n=>n.id===link.targetId)?.label||link.targetId)+' · '+link.kind).join(' / ')});
   if(node.count!=null)fields.push({id:'count',label:T('العناصر المرتبطة','Linked items'),value:node.count});
   if(node.kind==='view')fields.push({id:'query',label:T('الاستعلام المحفوظ','Saved query'),value:JSON.stringify(node.record.query)});
   if(node.kind==='note'){fields.push({id:'canonical-note',label:T('الملاحظة الأصلية','Canonical note'),value:node.record.title||node.noteId},{id:'placement-kind',label:T('نوع الموضع','Placement type'),value:node.identityLabel||''},{id:'placement-id',label:T('هوية الموضع','Placement identity'),value:node.id,technical:true},{id:'canonical-note-id',label:T('هوية الملاحظة','Canonical note identity'),value:node.noteId,technical:true});if(node.mirror)fields.push({id:'local-label',label:T('التسمية المحلية للمرآة','Mirror local label'),value:node.displayLabel||''});if(node.record.duplicatedFrom)fields.push({id:'duplicated-from',label:T('نسخة مستقلة من','Independent copy from'),value:node.record.duplicatedFrom,technical:true});}
   if(node.kind==='note')fields.push({id:'binding',label:T('المصدر المرتبط','Bound source'),value:node.record.binding?.source?.documentId||T('ملاحظة شخصية','Personal note')});
   if(node.kind==='note')for(const [id,label,value] of [['tags',T('الوسوم','Tags'),(node.record.tags||[]).map(tag=>tag.label).join(' · ')],['pinned',T('مثبتة','Pinned'),node.record.pinned?T('نعم','Yes'):T('لا','No')],['favorite',T('مفضلة','Favorite'),node.record.favorite?T('نعم','Yes'):T('لا','No')],['lifecycle',T('الحالة','State'),node.record.lifecycle],['modified',T('آخر تعديل','Modified'),node.record.updated_at]])fields.push({id,label,value:value||''});
  }
  return {id:'structure-'+this.adapter.surface,providerId:'organization-'+this.adapter.surface,family:'structured',subject:selected.length===1?node.label:T('تحديد البنية','Structure selection'),eyebrow:T('البنية','Structure'),summary:T('الخصائص والإجراءات المسموحة لهذا التحديد.','Properties and permitted actions for this selection.'),domainOwner:this.adapter.owner,revisionToken:node?.version!=null?String(node.version):typeof this.revision==='number'?String(this.revision):null,lenses:[{id:'properties',label:T('الخصائص','Properties'),tabs:[{id:'details',label:T('التفاصيل','Details'),fields}]},{id:'actions',label:T('إجراءات','Actions'),tabs:[{id:'edit',label:T('تحرير وتنظيم','Edit and organize'),fields:[],actions:(this.adapter.contextActions?.(selected)||this.adapter.actions).map(a=>{const availability=this.foundation.registry.availability(this.commandId(a.id));return {id:this.commandId(a.id),label:a.label,enabled:availability.enabled,reason:availability.reason,payload:{selectionToken:this.token(),route:'structure-right'}};})}]}]};
 }
 projectContext(){
  const wave=this.foundation.wave3Assembly;if(!wave?.contextInspector)return;
  if(!this.selected.size){const host=document.querySelector             ('[data-organization-context]');if(host){wave.contextInspector.close('structure-selection-empty',{restore:false});wave.contextInspector.deactivate('structure-selection-empty');host.innerHTML=`<p role="status">${T('حدد عنصرًا لعرض خصائصه.','Select an item to inspect its properties.')}</p>`;}return;}
  const result=wave.contextInspector.open('organization-'+this.adapter.surface,{},{});
  if(result.ok){
   if(this.adapter.surface!=='notes'||document.body.dataset.responsiveBand!=='narrow')this.foundation.api.revealPane?.('right');
   let host=document.querySelector             ('[data-organization-context]');
   if(!host){host=document.createElement('section');host.dataset.organizationContext=this.adapter.surface;}
   this.foundation.workspace.region('RIGHT',{node:host,label:T('خصائص البنية','Structure properties')});
   const render=()=>{
    projectContextInspectorHTML(host,wave.contextInspector.renderHTML({}));
    host.querySelectorAll             ('[data-context-host-action]').forEach(button=>button.onclick=()=>{const action=button.dataset.contextHostAction;wave.contextInspector.hostAction(action,action==='inspector.lens'?{id:button.dataset.contextLens}:action==='inspector.tab'?{id:button.dataset.contextTab}:{},{});if(action==='inspector.close')this.foundation.api.collapsePane?.('right');else render();});
    host.querySelectorAll             ('[data-context-command]').forEach(button=>button.onclick=()=>this.foundation.registry.execute(button.dataset.contextCommand,JSON.parse(button.dataset.contextCommandPayload||'{}')));
    const search=host.querySelector                  ('[data-context-action-search]');if(search)search.oninput=()=>host.querySelectorAll             ('[data-context-command]').forEach(button=>button.hidden=!button.textContent.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()));
    const selected=this.selection(),node=selected[0];
    if(this.adapter.surface==='notes'&&selected.length===1&&['note','collection','collection-reference'].includes(node.kind)){
     this.foundation.notesManager?.mountRelationshipSection?.(host,node);
    }
   };render();
  }
 }
}
