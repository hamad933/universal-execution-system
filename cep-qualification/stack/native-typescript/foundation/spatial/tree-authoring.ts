import {mountOrganizationTargetPicker} from '../structured/organization-tree.js';
import {productText as T} from '../global/preferences/language-policy.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/** Thin Tree domain routes: all facts/history stay in VisualizeDomainAdapter. */
export function mountTreeAuthoring({adapter,registry,workspace,activeView,refresh}){
 const selected=()=>adapter.representationNodes().find(n=>adapter.model.selection.size===1&&adapter.model.selection.has(n.id));
 const ready=()=>activeView()==='TREE'&&adapter.authoringAvailability().enabled;
 const availability=()=>ready()&&!!selected()||T('حدد عنصر عمل واحدًا في الشجرة.','Select one working item in Tree.');
 const anchor=()=>{const id=selected()?.id;return id?document.querySelector(`[data-visualize-select="${CSS.escape(id)}"]`):document.querySelector('[data-visualize-active-view="TREE"]');};
 const create=relation=>{
  const source=selected(),parent=relation==='child'?source?.id:relation==='sibling'?source?.presentationState?.localTreeParentId:null;
  if(relation!=='root'&&!source)return {ok:false,code:'TREE_SELECTION_REQUIRED'};
  const base=adapter.model.history.length;
  workspace.inlineEdit({title:relation==='root'?T('جذر جديد','New root'):relation==='child'?T('إضافة ابن','Add child'):T('إضافة شقيق','Add sibling'),value:'',attribute:'data-tree-name',anchor,commit:async label=>{
   if(!String(label).trim())return {ok:false,code:'TREE_NAME_REQUIRED'};
   if(adapter.model.history.length!==base)return {ok:false,code:'TREE_CONTEXT_CHANGED'};
   const result=await registry.execute('visualize.createWorking',{label:String(label).trim(),mode:'TREE',route:'tree-'+relation});
   if(result?.ok===false)return result;
   if(parent){const nested=await registry.execute('visualize.treeReparentWorking',{representationId:result.representationId,parentRepresentationId:parent,route:'tree-'+relation});if(nested?.ok===false){await registry.execute('visualize.undoPresentation');return nested;}}
   refresh();return {...result,parentRepresentationId:parent||null};
  }});return {ok:true,status:'TREE_NAME_EDITOR_OPEN'};
 };
 for(const [suffix,label,relation] of [['addRoot','New root / جذر جديد','root'],['addChild','Add child / إضافة ابن','child'],['addSibling','Add sibling / إضافة شقيق','sibling']])registry.register('visualize.tree.'+suffix,'VisualizeDomainAdapter',label,()=>create(relation),relation==='root'?()=>ready()||T('افتح شجرة قابلة للتحرير.','Open an editable Tree.'):availability);
 registry.register('visualize.tree.chooseParent','VisualizeDomainAdapter','Choose parent and position… / اختيار الأب والموضع…',(payload:{rootOnly?:boolean}={})=>{
  const node=selected(),base=adapter.treePlacementToken();if(!node)return {ok:false,code:'TREE_SELECTION_REQUIRED'};
  const parent=payload.rootOnly?'':node.presentationState?.localTreeParentId||'';
  workspace.picker(T('الأب والموضع الدقيق','Parent and exact position'),`<form data-tree-parent><label>${T('الأب','Parent')}<input type="hidden" name="parent" value="${esc(parent)}"><input type="search" data-tree-parent-search aria-label="${T('بحث الأب','Search parent')}"></label><div data-tree-parent-picker class="transfer-tree"></div><label>${T('الموضع بين الأشقاء','Sibling position')}<select name="index" data-tree-position></select></label><output data-tree-preview role="status"></output><button class="btn">${T('تطبيق','Apply')}</button><output data-tree-error role="alert"></output></form>`,{onMount:root=>{
   const nodes=adapter.representationNodes().filter(n=>n.id!==node.id).map(n=>({id:n.id,label:n.label||n.id,parentId:n.presentationState?.localTreeParentId||null,folder:true}));nodes.unshift({id:'__tree_root',label:T('جذر مستقل','Independent root'),parentId:null,folder:false});
   const input=root.querySelector('[name=parent]'),position=root.querySelector('[name=index]'),preview=root.querySelector('[data-tree-preview]');
   const inspect=()=>{const result=adapter.inspectWorkingTreePlacement({representationId:node.id,parentRepresentationId:input.value||null,insertionIndex:Number(position.value),expectedPlacementToken:base});preview.textContent=result.ok?`${result.operation} · ${input.value||'ROOT'} · ${result.insertionIndex} · ${result.siblingIds.join(' / ')}`:result.code;};
   const positions=()=>{const siblings=adapter.representationNodes().filter(n=>n.id!==node.id&&String(n.presentationState?.localTreeParentId||'')===input.value);position.innerHTML=Array.from({length:siblings.length+1},(_,index)=>`<option value="${index}">${index+1} · ${index===0?T('قبل الأول','Before first'):index===siblings.length?T('بعد الأخير','After last'):T('قبل ','Before ')+(siblings[index].label||siblings[index].id)}</option>`).join('');const current=adapter.representationNodes().filter(n=>String(n.presentationState?.localTreeParentId||'')===input.value).findIndex(n=>n.id===node.id);position.value=String(current<0?siblings.length:current);inspect();};
   const picker=mountOrganizationTargetPicker(root.querySelector('[data-tree-parent-picker]'),nodes,{multiple:false,selected:new Set([parent||'__tree_root']),onChange:ids=>{input.value=[...ids][0]==='__tree_root'?'':[...ids][0];positions();}});positions();position.onchange=inspect;
   root.querySelector('[data-tree-parent-search]').oninput=event=>picker.filter(event.target.value);
   root.querySelector('form').onsubmit=async event=>{event.preventDefault();const result=await registry.execute('visualize.treeReparentWorking',{representationId:node.id,parentRepresentationId:input.value||null,insertionIndex:Number(position.value),expectedPlacementToken:base,route:'tree-parent-position-picker'});if(result?.ok===false)root.querySelector('[data-tree-error]').textContent=result.code;else{workspace.closeMenu();refresh();}};
  }});
  return {ok:true,status:'TREE_PARENT_PICKER_OPEN'};
 },availability);
 for(const [direction,label] of [['up','Move up / نقل لأعلى'],['down','Move down / نقل لأسفل']])registry.register('visualize.tree.'+direction,'VisualizeDomainAdapter',label,async()=>{const result=await registry.execute('visualize.treeReorderWorking',{representationId:selected()?.id,direction,route:'tree-sibling-order'});if(result.ok)refresh();return result;},()=>{if(availability()!==true)return availability();const node=selected(),siblings=adapter.representationNodes().filter(n=>String(n.presentationState?.localTreeParentId||'')===String(node.presentationState?.localTreeParentId||'')),index=siblings.indexOf(node);return (direction==='up'?index>0:index<siblings.length-1)||T('نهاية المستوى.','Sibling boundary.');});
 const commands=['visualize.tree.addRoot','visualize.tree.up','visualize.tree.down','visualize.tree.addChild','visualize.tree.addSibling','visualize.tree.chooseParent','visualize.treeRoot'];
 const render=host=>{
  host.querySelector('[data-tree-authoring]')?.remove();if(activeView()!=='TREE')return;
  const ids=selected()?commands:['visualize.tree.addRoot'];const bar=document.createElement('div');bar.dataset.treeAuthoring='true';bar.role='toolbar';bar.setAttribute('aria-label',T('تأليف الشجرة','Tree authoring'));bar.style.cssText='display:flex;gap:6px;overflow:auto;padding:8px 12px;flex-wrap:nowrap;position:sticky;inset-block-start:0;z-index:4;background:var(--bg1);border-block-end:1px solid var(--line)';
  for(const id of ids){const command=registry.commands.get(id),a=registry.availability(id);if(!command)continue;const button=document.createElement('button');button.type='button';button.className='btn';button.dataset.treeAction=id;button.textContent=workspace.commandLabel(command.label);button.disabled=!a.enabled;button.title=a.reason||'';button.style.flex='none';button.onclick=()=>Promise.resolve(registry.execute(id,{route:'tree-contextual-toolbar'})).then(result=>{if(!String(result?.status||'').endsWith('_OPEN')){const node=selected();if(node)document.querySelector<HTMLElement>(`.visualize-tree-row[data-visualize-select="${CSS.escape(node.id)}"]`)?.focus({preventScroll:true});}return result;}).catch(error=>workspace.status(error.message,'error'));bar.append(button);}host.prepend(bar);
 };
 return {render,commands:['visualize.tree.addRoot',...commands]};
}
