import {projectNoteHierarchy,noteIdentityLabel,noteCollectionScope,noteCollectionReferenceScope} from '../foundation/notes/relationship-presentation.js';
import {createLocalPersistenceClient} from './persistence/local-persistence-client.js';
import {DomainWorkingStateClient} from './persistence/domain-state-client.js';
import {domainContextObjects} from './persistence/domain-context-targets.js';
import {createLocalLibraryDocument} from './library-working-source.js';
import {createLocalLearnSource} from './learn-working-source.js';
import {navigateStructuredReference} from '../foundation/structured/reference-route.js';
import {productText as T} from '../foundation/global/preferences/language-policy.js';

export const structureEscape=(v:any)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const E=structureEscape;
const labels:any={folder:['مجلد','Folder'],document:['مستند','Document'],'ku-reference':['مرجع معرفة','Knowledge reference'],journey:['رحلة','Journey'],course:['دورة','Course'],module:['وحدة تعليمية','Module'],lesson:['درس','Lesson'],activity:['نشاط','Activity'],'library-resource':['مصدر من المكتبة','Library resource'],'related-learning':['تعلّم ذو صلة','Related learning'],collection:['مجموعة','Collection'],tag:['وسم','Tag'],view:['منظور ذكي','Smart view'],note:['ملاحظة','Note'],group:['مجموعة عرض','Presentation group']};
const action=(id:string,ar:string,en:string,selection=false)=>({id,get label(){return T(ar,en);},selection});
const common=[action('expandAll','توسيع الكل','Expand all'),action('collapseAll','طي الكل','Collapse all'),action('relations','العلاقات التنظيمية…','Organization links…',true),action('open','فتح','Open',true),action('rename','إعادة تسمية','Rename',true),action('root','إضافة جذر','Add root'),action('child','إضافة فرع','Add child',true),action('sibling','إضافة نظير','Add sibling',true),action('newDocument','محتوى جديد','New content'),action('link','ربط محتوى موجود','Link existing content'),action('move','نقل…','Move…',true),action('up','لأعلى','Move up',true),action('down','لأسفل','Move down',true),action('subtree','تحديد الفرع','Select subtree',true),action('archive','أرشفة الموضع','Archive placement',true),action('restore','استعادة موضع','Restore placement'),action('undo','تراجع عن تنظيم','Undo organization'),action('redo','إعادة التنظيم','Redo organization'),action('retry','تحديث','Refresh')];
const exact=(r:any)=>{if(r?.ok!==true)throw Object.assign(Error(r?.code||'STRUCTURE_PROVIDER_UNAVAILABLE'),{receipt:r});return r;};
const learnPlacementOrder=['journey','course','module','lesson','activity','library-resource','related-learning'];
const learnFirstChild:Record<string,number>={journey:1,course:2,module:2,lesson:4,activity:5};

export class UserOrganizationAdapter {
 surface:string;owner:string;foundation:any;client:any;receipt:any={nodes:[],documents:[],revision:0};actions=common;pending=new Map<string,any>();undoRevision:number|null=null;redoRevision:number|null=null;historyExpectedRevision:number|null=null;
 constructor(foundation:any,surface:string){this.foundation=foundation;this.surface=surface;this.owner=surface==='library'?'LibraryOrganizationDomainAdapter':'LearnCurriculumDomainAdapter';this.client=foundation.persistence.client||createLocalPersistenceClient();this.actions=[...common,action('properties','خصائص التنظيم…','Organization properties…',true)];}
 kindLabel(kind:string){const label=labels[kind];return label?T(label[0],label[1]):kind;}
 canContain(node:any){return !node.virtual&&(this.surface==='library'?node.kind==='folder':['journey','course','module','lesson','activity'].includes(node.kind));}
 canPlace(node:any,selected:any[]){
  if(!this.canContain(node))return false;
  if(this.surface!=='learn')return true;
  const first=learnFirstChild[node.kind];
  return selected.every(child=>learnPlacementOrder.indexOf(child.kind)>=first);
 }
 async read(){
  const r=exact(await this.client.request('GET','/v1/structure/read?'+new URLSearchParams({surface:this.surface})));this.receipt=r;
  if(this.surface==='library'&&this.foundation.organizationTree&&this.foundation.api.librarySearchResults){const tree=this.foundation.organizationTree,state=this.foundation.api.state.structure;tree.setCatalogProjection(new Set(this.foundation.api.librarySearchResults().map(row=>row.ku)),!!state.search||state.filters?.domain!=='all'||state.filters?.view!=='all',JSON.stringify([state.search||'',state.filters?.domain||'all',state.filters?.view||'all']));}
  const map=new Map<string,any>([...r.documents,...(r.referencedDocuments||[])].map(d=>[d.document_id,d])),placed=new Set(r.nodes.filter(n=>!n.archived&&n.documentId).map(n=>n.documentId));
  const nodes=r.nodes.map(n=>({...n,label:n.documentId&&map.has(n.documentId)?map.get(n.documentId).title||n.label:n.label,folder:this.canContain(n),sourceAvailable:!n.documentId||map.has(n.documentId),current:n.documentId===this.foundation.structured?.identity?.().id,status:n.documentId===this.foundation.structured?.identity?.().id?(this.surface==='learn'&&this.foundation.learn.learningProgress().state==='COMPLETE'?T('مكتمل','Complete'):T('الحالي','Current')):''}));
  const remaining=r.documents.filter(d=>!placed.has(d.document_id));
  {nodes.push({id:'unplaced',parentId:null,kind:'group',label:T('محتوى بلا موضع','Unplaced content'),virtual:true,folder:true,order:100000,count:remaining.length});for(const [i,d] of remaining.entries())nodes.push({id:'unplaced:'+d.document_id,parentId:'unplaced',kind:this.surface==='library'?'document':'lesson',documentId:d.document_id,label:d.title||d.document_id,virtual:true,order:i});}
  return {revision:r.revision,nodes};
 }
 available(id:string,selected:any[],nodes:any[]){
  if(['expandAll','collapseAll','root','newDocument','link','retry'].includes(id))return true;
  if(id==='redo')return this.redoRevision!==null||T('لا يوجد تغيير لإعادته','No organization change to redo');
  if(id==='undo')return this.undoRevision!==null||T('لا يوجد تغيير تنظيمي للتراجع','No organization change to undo');
  if(id==='restore')return this.receipt.nodes.some(n=>n.archived)||T('لا توجد مواضع مؤرشفة','No archived placements');
  if(!selected.length)return T('حدد عنصرًا','Select an item');
  if(id==='subtree')return true;
  if(id==='open')return selected.length===1&&selected[0].sourceAvailable!==false||T('حدد عنصرًا واحدًا','Select one item');
  if(id==='rename')return selected.length===1&&(selected[0].documentId||!selected[0].virtual)||T('لا يمكن إعادة تسمية مجموعة العرض','Presentation group cannot be renamed');
  if(id==='move'&&selected.every(n=>!n.virtual||n.documentId))return true;
  if(selected.some(n=>n.virtual))return T('اربط المحتوى بموضع أولًا','Link content to a placement first');
  if(id==='child')return selected.length===1&&this.canContain(selected[0])||T('هذا النوع لا يستقبل أبناء','This type cannot contain children');
  if(['sibling','up','down'].includes(id))return selected.length===1||T('حدد عنصرًا واحدًا','Select one item');
  return true;
 }
 async mutate(action:string,body:any,tree:any){
  const base=this.receipt.revision,key=JSON.stringify([action,base,body]);let intent=this.pending.get(key);if(!intent){intent={surface:this.surface,expectedRevision:base,operationId:crypto.randomUUID(),action,...body};if(action==='move'&&Array.isArray(body.placements))intent.placements=body.placements.map(placement=>placement.documentId?{...placement,id:crypto.randomUUID()}:placement);this.pending.set(key,intent);}
  const receipt=exact(await this.client.request('POST','/v1/structure/mutate',intent));
  const verified=exact(await this.client.request('GET','/v1/structure/read?'+new URLSearchParams({surface:this.surface})));
  if(verified.revision<receipt.revision||verified.surface!==this.surface)throw Error('STRUCTURE_READBACK_MISMATCH');
  this.pending.delete(key);if(!['restore-history','revert-position'].includes(action)){this.undoRevision=this.surface==='notes'&&verified.positionUndoAvailable?receipt.revision:base;this.redoRevision=null;}this.historyExpectedRevision=receipt.revision;this.receipt=verified;return receipt;
 }
 async execute(id:string,selected:any[],payload:any,tree:any){
  const node=selected[0],workspace=this.foundation.workspace;
  if(id==='retry')return tree.refresh();
  if(id==='expandAll'||id==='collapseAll'){tree.expanded=id==='expandAll'?new Set(tree.nodes.filter(n=>n.folder).map(n=>n.id)):new Set();tree.render();return {ok:true,presentationOnly:true};}
  if(id==='subtree'){const ids=new Set(selected.map(n=>n.id));for(let size=-1;size!==ids.size;){size=ids.size;for(const n of tree.nodes)if(ids.has(n.parentId))ids.add(n.id);}tree.selected=ids;tree.render();tree.projectContext();return {ok:true};}
  if(id==='relations')return this.relationsPicker(node,tree);
  if(id==='properties')return this.propertiesPicker(node,tree);
  if(id==='open'){
   if(!node.documentId){tree.expanded.add(node.id);tree.render();return {ok:true};}
   const target=new URL(location.href);target.searchParams.set('surface',node.kind==='library-resource'?'library':this.surface);target.searchParams.set('sourceDocumentId',node.documentId);for(const key of ['utility','sourceNoteId','sourceBlockId','contextObjectId','detachedNoteId','detachedContextToken'])target.searchParams.delete(key);
   if(node.kind==='library-resource'||node.kind==='related-learning')return navigateStructuredReference(target.href);
   return this.foundation.api.resolveUnsavedDeparture(()=>location.assign(target.href));
  }
  if(id==='rename'){
   if(node.documentId)return tree.inline(T('عنوان المحتوى','Content title'),node.label,async title=>{
    if(this.foundation.structured?.identity().id===node.documentId){this.foundation.api.flushEditableInput?.();this.foundation.structured.updateTitle(title);this.foundation.api.renderSurface?.('main');this.foundation.api.syncFixtureHeader?.();const r=await this.foundation.structured.commit({reason:'structure-title'});return exact(r);}
    const current=exact(await this.client.readDocument(node.documentId));if(current.document.readOnly||current.document.immutable)throw Error('STRUCTURE_CONTENT_READ_ONLY');return exact(await this.client.explicitSave({...current.document,title},{expectedRevision:current.revisionId,workingRevision:1,requestId:crypto.randomUUID()}));
   });
   return tree.inline(T('إعادة تسمية','Rename'),node.label,label=>this.mutate('rename',{id:node.id,label},tree));
  }
  if(['root','child','sibling'].includes(id)){
   const parentId=id==='child'?node.id:id==='sibling'?node.parentId:null;
   const kind=this.surface==='library'?'folder':id==='root'?'journey':id==='sibling'?node.kind:({journey:'course',course:'module',module:'lesson',lesson:'activity',activity:'library-resource'})[node.kind];
   if(['lesson','activity','library-resource','related-learning'].includes(kind))return this.createContent(tree,parentId,kind);
   const creationId=crypto.randomUUID();return tree.inline(T('إنشاء ','Create ')+this.kindLabel(kind),'',label=>this.mutate('create',{node:{id:creationId,kind,label,parentId}},tree));
  }
  if(id==='newDocument')return this.createContent(tree,node&&this.canContain(node)?node.id:null,this.surface==='library'?'document':'lesson');
  if(id==='link')return this.linkPicker(tree,node&&this.canContain(node)?node.id:null);
  if(id==='move'){
   if(payload.parentId==='unplaced'){
    if(selected.some(n=>!n.documentId||n.virtual))return {ok:false,code:'STRUCTURE_DOCUMENT_PLACEMENT_REQUIRED'};
    return tree.commit(()=>this.mutate('archive',{ids:selected.map(n=>n.id)},tree));
   }
   const place=parentId=>{
    const parent=parentId&&tree.nodes.find(item=>item.id===parentId);
    if(parent&&!this.canPlace(parent,selected))return {ok:false,code:'STRUCTURE_PARENT_KIND_INVALID'};
    const placement=selected.some(n=>n.virtual)
      ?{placements:selected.map(n=>n.virtual?{documentId:n.documentId,label:n.label}:{id:n.id})}
      :{ids:selected.map(n=>n.id)};
    return tree.commit(()=>this.mutate('move',{...placement,parentId,beforeId:payload.beforeId,afterId:payload.afterId,siblingIndex:payload.siblingIndex},tree));
   };
   if(Object.hasOwn(payload,'parentId'))return place(payload.parentId);
   const excluded=new Set(selected.map(n=>n.id));for(let size=-1;size!==excluded.size;){size=excluded.size;for(const n of tree.nodes)if(excluded.has(n.parentId))excluded.add(n.id);}
   return this.choose(T('نقل إلى','Move to'),[{id:'',label:T('المستوى الأعلى','Top level')},...tree.nodes.filter(n=>!excluded.has(n.id)&&this.canPlace(n,selected))],parentId=>place(parentId||null));
  }
  if(id==='up'||id==='down')return tree.commit(()=>this.mutate('reorder',{id:node.id,direction:id},tree));
  if(id==='archive')return tree.commit(()=>this.mutate('archive',{ids:selected.map(n=>n.id)},tree));
  if(id==='restore')return this.choose(T('استعادة موضع','Restore placement'),this.receipt.nodes.filter(n=>n.archived),id=>tree.commit(()=>this.mutate('restore',{id},tree)));
  if(id==='undo'||id==='redo'){if(this.historyExpectedRevision!==this.receipt.revision)return {ok:false,code:'STRUCTURE_UNDO_SUPERSEDED'};const revision=id==='undo'?this.undoRevision:this.redoRevision,before=this.receipt.revision;const inverse=this.surface==='notes'&&this.receipt.positionUndoAvailable;const result=await tree.commit(()=>this.mutate(inverse?'revert-position':'restore-history',{historyRevision:inverse?before:revision},tree));if(id==='undo'){this.redoRevision=before;this.undoRevision=null;}else{this.undoRevision=before;this.redoRevision=null;}return result;}
 }
 createContent(tree:any,parentId:string|null,kind:string){
  if(kind==='library-resource'||kind==='related-learning')return this.linkPicker(tree,parentId,kind);
  const intentId=crypto.randomUUID();return tree.inline(T('محتوى جديد','New content'),'',async title=>{
   const created=exact(await (this.surface==='library'?createLocalLibraryDocument(this.client,{title,intentId}):createLocalLearnSource(this.client,{title,intentId})));
   const placed=await this.mutate('create',{node:{id:intentId,kind,label:title,parentId,documentId:created.documentId}},tree);tree.selected=new Set([intentId]);tree.focused=intentId;if(parentId)tree.expanded.add(parentId);return placed;
  });
 }
 async linkPicker(tree:any,parentId:string|null,kind:string|null=null){
  const catalog=exact(await this.client.listDocuments()),parent=tree.nodes.find(n=>n.id===parentId),sourceBound=this.surface==='learn'&&['lesson','activity'].includes(parent?.kind),placementId=crypto.randomUUID();
  if(sourceBound&&this.foundation.structured.identity().id!==parent.documentId)throw Error('LEARN_OPEN_SOURCE_BEFORE_ATTACHING_REFERENCE');
  const rows=catalog.documents.filter(d=>kind==='library-resource'?d.source_kind==='library':this.surface==='library'?this.receipt.documents.some(r=>r.document_id===d.document_id):d.source_kind==='learn'||sourceBound&&d.source_kind==='library').filter(d=>!sourceBound||d.document_id!==parent.documentId);
  return this.choose(T('ربط محتوى موجود','Link existing content'),rows.map(d=>({id:d.document_id,label:d.title||d.document_id})),documentId=>tree.commit(async()=>{
   const row=rows.find(d=>d.document_id===documentId),referenceKind=kind||(this.surface==='library'?'ku-reference':row.source_kind==='library'?'library-resource':sourceBound?'related-learning':'lesson');
   if(sourceBound){const attached=await this.foundation.registry.execute('learn.attachStoredReference',{documentId,kind:referenceKind,sourceDocumentId:parent.documentId,route:'structure-reference'});exact(attached);}
   return this.mutate('create',{node:{id:placementId,parentId,documentId,label:row.title||documentId,kind:referenceKind}},tree);
  }));
 }
 propertiesPicker(node:any,tree:any){
  const token=tree.token(),workspace=this.foundation.workspace;return workspace.picker(T('خصائص التنظيم','Organization properties'),`<form data-organization-properties><label>${T('الوصف','Description')}<textarea name="description" rows="3" maxlength="4000" dir="auto">${E(node.description||'')}</textarea></label>${this.surface==='learn'?`<label>${T('هدف تعلّم إرشادي','Advisory learning objective')}<textarea name="objective" rows="3" maxlength="4000" dir="auto">${E(node.objective||'')}</textarea></label><p>${T('تنظيم إرشادي؛ لا يغيّر الإتقان أو درجات التقييم أو صلاحية الفتح.','Advisory organization; no mastery, grade or navigation permission changes.')}</p>`:''}<button class="btn">${T('حفظ','Save')}</button><output role="alert"></output></form>`,{onMount:root=>{root.querySelector('form').onsubmit=async event=>{event.preventDefault();const submit=root.querySelector('button');submit.disabled=true;try{if(tree.token()!==token)throw Error('STRUCTURE_SELECTION_CHANGED');await tree.commit(()=>this.mutate('properties',{id:node.id,patch:Object.fromEntries(new FormData(event.target))},tree));workspace.closeMenu();}catch(error){root.querySelector('output').textContent=String(error.message||error);submit.disabled=false;}};}});
 }
 relationsPicker(node:any,tree:any){
  const token=tree.token(),workspace=this.foundation.workspace,links=(this.receipt.links||[]).filter(link=>link.sourceId===node.id||link.targetId===node.id),targets=tree.nodes.filter(target=>!target.virtual&&!target.archived&&target.id!==node.id&&(this.surface!=='notes'||target.kind==='collection'));
  const kinds=this.surface==='learn'?[['prerequisite',T('متطلب سابق إرشادي','Advisory prerequisite')],['related-learning',T('تعلّم ذو صلة','Related learning')],['resource',T('مصدر داعم','Supporting resource')]]:this.surface==='notes'?[['related-collection',T('مجموعة ذات صلة','Related collection')],['reference',T('مرجع تنظيمي','Organization reference')]]:[['related',T('ذو صلة','Related')],['reference',T('مرجع','Reference')]];
  return workspace.picker(T('العلاقات التنظيمية','Organization links'),`<p>${T('روابط مستقلة عن المجلد الأب؛ لا تنسخ المحتوى ولا تقيّد التقدم.','Links are separate from parent containment; they neither copy content nor gate progress.')}</p><form data-organization-links><label>${T('نوع العلاقة','Relationship type')}<select name="kind">${kinds.map(([id,label])=>`<option value="${id}">${E(label)}</option>`).join('')}</select></label><label>${T('الهدف','Target')}<select name="target" required></select></label><button class="btn">${T('إضافة رابط','Add link')}</button><output role="alert"></output></form><section aria-label="${T('العلاقات الواردة والصادرة','Incoming and outgoing links')}">${links.map(link=>`<p data-organization-link="${E(link.id)}"><bdi dir="auto">${E(tree.nodes.find(row=>row.id===link.sourceId)?.label||link.sourceId)} → ${E(tree.nodes.find(row=>row.id===link.targetId)?.label||link.targetId)} · ${E(kinds.find(([id])=>id===link.kind)?.[1]||link.kind)}</bdi><button type="button" class="btn" data-unlink-organization="${E(link.id)}">${T('فك الرابط فقط','Unlink only')}</button></p>`).join('')||`<p>${T('لا توجد علاقات تنظيمية لهذا العنصر.','No organization links for this item.')}</p>`}</section>`,{onMount:root=>{
   const form=root.querySelector('form'),kind=form.elements.kind,target=form.elements.target,output=root.querySelector('output'),operationId=crypto.randomUUID();const populate=()=>{target.replaceChildren();for(const row of targets.filter(row=>{if(this.surface!=='learn')return true;if(kind.value==='resource')return row.kind==='library-resource';return kind.value!=='prerequisite'||![row.kind,node.kind].some(kind=>['library-resource','related-learning'].includes(kind));}))target.add(new Option(row.label,row.id));form.querySelector('button').disabled=!target.options.length;};kind.onchange=populate;populate();
   form.onsubmit=async event=>{event.preventDefault();const submit=form.querySelector('button');submit.disabled=true;try{if(tree.token()!==token)throw Error('STRUCTURE_SELECTION_CHANGED');await tree.commit(()=>this.mutate('link',{edge:{id:operationId,sourceId:node.id,targetId:target.value,kind:kind.value},...(this.surface==='notes'?{expectedObjectVersion:node.version}:{})},tree));workspace.closeMenu();}catch(error){output.textContent=String(error.message||error);submit.disabled=false;}};
   root.querySelectorAll('[data-unlink-organization]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{if(tree.token()!==token)throw Error('STRUCTURE_SELECTION_CHANGED');await tree.commit(()=>this.mutate('unlink',{linkId:button.dataset.unlinkOrganization},tree));workspace.closeMenu();}catch(error){output.textContent=String(error.message||error);button.disabled=false;}});
  }});
 }
 choose(title:string,rows:any[],commit:(id:string)=>any){
  const collections=(this as any).organization?.collections,structure=(this as any).receipt?.nodes||[],targets=this.surface==='notes'?(collections||[]).map(c=>({id:c.collection_id,parentId:c.parent_id,kind:'collection',folder:true})):structure.map(n=>({...n,folder:this.canContain(n)}));if(targets.length&&rows.every(r=>!r.id||targets.some(n=>n.id===r.id)))return this.foundation.workspace.picker(title,`<input data-organization-picker-search type="search" aria-label="${T('بحث','Search')}"><div data-organization-target-tree class="transfer-tree"></div><output role="alert"></output>`,{onMount:async(root:any)=>{const {mountOrganizationTargetPicker}=await import('../foundation/structured/organization-tree.js'),nodes=rows.map(r=>{const c=targets.find(n=>n.id===r.id);return {id:r.id||'__presentation_unfiled',parentId:c?.parentId,label:r.label,kind:c?.kind||'group',folder:!!c?.folder};});let pending=false;const picker=mountOrganizationTargetPicker(root.querySelector('[data-organization-target-tree]'),nodes,{multiple:false,onChange:async ids=>{if(pending)return;pending=true;try{const id=[...ids][0],r=await commit(id==='__presentation_unfiled'?'':id);if(r?.ok===false)throw Error(r.code);this.foundation.workspace.closeMenu();}catch(error){root.querySelector('output').textContent=String(error.message||error);}finally{pending=false;}}});root.querySelector('input').oninput=event=>picker.filter(event.target.value);}});
  const workspace=this.foundation.workspace;return workspace.picker(title,`<input data-organization-picker-search type="search" aria-label="${T('بحث','Search')}"><div class="organization-picker">${rows.map(r=>`<button type="button" class="btn" data-organization-choice="${E(r.id)}"><bdi>${E(r.label)}</bdi></button>`).join('')||`<p>${T('لا توجد عناصر مؤهلة','No eligible items')}</p>`}</div><output role="alert" data-organization-picker-error></output>`,{onMount:(root:any)=>{
   root.querySelector('[data-organization-picker-search]').oninput=(event:any)=>root.querySelectorAll('[data-organization-choice]').forEach(el=>el.hidden=!el.textContent.toLocaleLowerCase().includes(event.target.value.toLocaleLowerCase()));
   root.querySelectorAll('[data-organization-choice]').forEach(el=>el.onclick=async()=>{try{el.disabled=true;const r=await commit(el.dataset.organizationChoice);if(r?.ok===false)throw Error(r.code);workspace.closeMenu();}catch(error){root.querySelector('output').textContent=String(error.message||error);el.disabled=false;}});
  }});
 }
}

export class NotesOrganizationAdapter extends UserOrganizationAdapter {
 manager:any;organization:any;placements:any;
 constructor(foundation:any){super(foundation,'notes');this.owner='NotesOrganizationDomainAdapter';this.manager=foundation.notesManager;this.actions=[action('browseRelationships','استعراض العلاقات والمراجع…','Browse relationships and references…',true),...common.filter(a=>!['newDocument','link'].includes(a.id)).map(a=>a.id==='archive'?action('archive','أرشفة العنصر','Archive item',true):a.id==='undo'?action('undo','التراجع عن التنظيم','Undo organization'):a),action('tag','وسم جديد','New tag'),action('view','منظور ذكي جديد','New smart view'),action('edit','تحرير الخصائص','Edit properties',true),action('copyTo','نسخ إلى…','Copy To…',true),action('linkTo','ربط إلى…','Link To…',true),action('contextLinks','ربط بسطح أو مصدر…','Link to surface or source…',true),action('mirror','مرآة في مجموعة…','Mirror in collection…',true),action('unlinkPlacement','فك الموضع فقط','Unlink placement only',true),action('unlinkReference','فك مرجع المجموعة فقط','Unlink collection reference only',true),action('duplicate','نسخة مستقلة','Standalone duplicate',true),action('assignTag','إسناد/إزالة الوسوم','Assign/unassign tags',true),action('binding','ربط بمصدر…','Bind to source…',true),action('related','ملاحظة ذات صلة','Related note',true),action('noteActions','إجراءات الملاحظة','Note actions',true),action('newNote','ملاحظة جديدة في المجموعة','New note in collection',true)];}
 contextActions(selected:any[]){
  const node=selected[0];if(node?.kind==='collection-reference')return this.actions.filter(a=>['open','browseRelationships','unlinkReference','retry','undo','redo'].includes(a.id));const ids=!selected.length?['root','tag','view','restore','undo','redo','retry','expandAll','collapseAll']:selected.length>1?['move','copyTo','assignTag','archive','subtree','retry']:node.kind==='collection'?['browseRelationships','open','rename','edit','copyTo','linkTo','child','sibling','newNote','move','up','down','subtree','relations','contextLinks','archive','retry','undo','redo']:node.kind==='tag'||node.kind==='view'?['open','rename','edit','up','down','archive','retry']:node.kind==='note'?['browseRelationships','open','rename','edit','copyTo','linkTo','move','up','down','assignTag','binding','contextLinks','related','noteActions','archive',...(node.placement?['unlinkPlacement']:[]),'retry']:['root','tag','view','retry'];
  return this.actions.filter(action=>ids.includes(action.id));
 }
 async afterCommit(){await this.manager.refresh();}
 async moveExternalNote(noteId:string,parentId:string){const read=await this.manager.catalog.request('read?'+new URLSearchParams({noteId}));return this.manager.collections.bulk([read.note],'move',parentId);}
 canContain(node:any){return node.kind==='collection';}
 async readPlacementState(){
  const [organization,placements]=await Promise.all([this.manager.catalog.request('organization'),this.client.request('GET','/v1/structure/read?surface=notes').then(exact)]);
  this.organization=organization;
  this.placements=this.receipt=placements;
  return placements;
 }
 async read(){
  const projectionQuery={...this.manager.query.query},projectionToken=JSON.stringify(projectionQuery);
  const [organization,placements,query]=await Promise.all([this.manager.catalog.request('organization'),this.client.request('GET','/v1/structure/read?surface=notes').then(exact),this.client.request('GET','/v1/structure/note-index?'+new URLSearchParams(Object.entries(projectionQuery).filter(([,v])=>v!==undefined&&v!=='').map(([k,v])=>[k,String(v)]))).then(exact)]);
  if(projectionToken!==JSON.stringify(this.manager.query.query))throw Error('STRUCTURE_QUERY_SUPERSEDED');
  const tree=this.foundation.organizationTree;
  this.organization=organization;this.receipt=placements;const rows:any[]=query.rows;
  const nodes:any[]=[{id:'collections',kind:'group',label:T('المجموعات','Collections'),virtual:true,folder:true,order:0},{id:'tags',kind:'group',label:T('الوسوم','Tags'),virtual:true,folder:true,order:1},{id:'views',kind:'group',label:T('المنظورات الذكية','Smart views'),virtual:true,folder:true,order:2}];
  const referenceScope=noteCollectionReferenceScope(organization.collections,projectionQuery);
  nodes.push(...projectNoteHierarchy(organization.collections,placements,rows).map(n=>({...n,parentId:n.parentId||(n.id==='unfiled'?'collections':n.kind==='collection'?'collections':null),version:n.record?.version,folder:n.folder||false,matchesOrganizationScope:n.kind==='collection-reference'&&referenceScope?.has(n.parentId)===true})));
  for(const [sortIndex,r] of organization.tags.entries())nodes.push({id:r.tag_id,parentId:'tags',kind:'tag',label:r.label,order:r.manual_order,count:r.note_count,sortIndex,version:r.version,record:r});
  for(const [sortIndex,r] of organization.smartViews.entries())nodes.push({id:r.view_id,parentId:'views',kind:'view',label:r.name,order:r.manual_order,sortIndex,version:r.version,record:r});
  if(tree?.adapter===this){
   const placementScope=noteCollectionScope(organization.collections,projectionQuery);
   tree.noteFilter=new Set(query.matchedIds);
   tree.catalogFilterActive=Object.entries(projectionQuery).some(([k,v])=>!['offset','limit','sort','group'].includes(k)&&v!==undefined&&v!==''&&(k!=='view'||!['all','recent'].includes(String(v))));
   tree.notePlacementFilter=placementScope?new Set(nodes.filter(n=>n.noteId&&placementScope.has(n.parentId)).map(n=>n.id)):null;
  }
  this.placements=placements;return {revision:JSON.stringify([placements.revision,organization.collections,organization.tags,organization.smartViews,rows.map(r=>[r.note_id,r.version,r.title]),projectionToken]),nodes};
 }
 available(id:string,selected:any[]){
  if(id==='browseRelationships')return selected.length===1&&['note','collection','collection-reference'].includes(selected[0].kind)||T('حدد ملاحظة أو مجموعة','Select a note or collection');
  if(['expandAll','collapseAll','root','tag','view','retry','restore'].includes(id))return true;
  if(selected[0]?.kind==='collection-reference')return selected.length===1&&['open','unlinkReference','undo'].includes(id)||T('هذا مرجع؛ افتح الأصل أو فك هذا الرابط فقط','This is a reference; open the original or unlink only');
  if(id==='move'){
   if(selected.some(n=>n.placement)&&selected.some(n=>!n.placement))return T('انقل المواضع الأساسية أو المواضع المرجعية في مجموعة تحديد منفصلة','Move primary notes or reference placements in separate selections');
   return selected.length>0&&(selected.every(n=>n.kind==='note')||selected.length===1&&selected[0].kind==='collection')||T('حدد ملاحظات أو مجموعة واحدة','Select notes or one collection');
  }
  if(id==='archive'&&selected.length>0&&selected.every(n=>n.kind==='note'))return selected.every(n=>!!n.placement===!!selected[0].placement)||T('افصل الملاحظات الأصلية عن المواضع المرجعية قبل الأرشفة','Separate original notes from reference placements before archiving');
  if(id==='rename'&&selected[0]?.linked)return T('عنوان الرابط يتبع الملاحظة الأصلية؛ افتح الأصل لإعادة تسميته','Link title follows the original note; open the original to rename it');
  if(id==='redo')return this.redoRevision!==null||T('لا يوجد تغيير لإعادته','No organization change to redo');
  if(id==='undo')return this.undoRevision!==null||T('لا يوجد تعديل مواضع للتراجع','No placement change to undo');
  if(!selected.length)return T('حدد عنصرًا','Select an item');
  if(id==='subtree')return true;
  if(['child','newNote','sibling'].includes(id))return selected.length===1&&selected[0].kind==='collection'||T('حدد مجموعة أم','Select a parent collection');
  if(id==='relations')return selected.length===1&&selected[0].kind==='collection'||T('حدد مجموعة واحدة','Select one collection');
  if(['copyTo','linkTo'].includes(id))return selected.length===1&&['note','collection'].includes(selected[0].kind)||T('حدد ملاحظة أو مجموعة','Select a note or collection');
  if(id==='contextLinks')return selected.length===1&&['note','collection'].includes(selected[0].kind)||T('حدد ملاحظة أو مجموعة','Select a note or collection');
  if(['copyTo','mirror','duplicate','assignTag','binding','related','noteActions'].includes(id))return selected.every(n=>n.kind==='note')&&(['copyTo','mirror','duplicate','assignTag'].includes(id)||selected.length===1)||T('حدد ملاحظة مؤهلة','Select eligible notes');
  if(id==='unlinkPlacement')return selected.every(n=>n.placement)||T('حدد موضعًا مرجعيًا؛ يحتفظ الموضع الأساسي بالملاحظة','Select a reference placement; the primary home retains the note');
  if(['rename','edit','sibling','move','up','down','open','archive'].includes(id))return selected.length===1&&!selected[0].virtual||T('حدد عنصرًا واحدًا قابلًا للتحرير','Select one editable item');
  return false;
 }
 async execute(id:string,selected:any[],payload:any,tree:any){
  const node=selected[0],manager=this.manager,catalog=manager.catalog,rows=selected.filter(n=>n.noteId).map(n=>n.record);
  const refresh=async task=>tree.commit(task);
  if(id==='retry')return tree.refresh();
  if(node?.kind==='collection-reference'){if(id==='open')return manager.change({view:'all',collection:node.linkedCollectionId,offset:0});if(id==='unlinkReference')return refresh(()=>this.mutate('unlink',{linkId:node.relationId},tree));}
  if(id==='expandAll'||id==='collapseAll'){tree.expanded=id==='expandAll'?new Set(tree.nodes.filter(n=>n.folder).map(n=>n.id)):new Set();tree.render();return {ok:true,presentationOnly:true};}
  if(id==='browseRelationships')return manager.relationshipPicker(node,document.activeElement);
  if(id==='relations')return this.relationsPicker(node,tree);
  if(id==='contextLinks')return this.contextLinksPicker(node,tree);
  if(['copyTo','linkTo'].includes(id)){const {openNotesTransferPicker}=await import('../foundation/notes/transfer-picker.js');return openNotesTransferPicker(this.foundation,{kind:node.kind==='collection'?'collection':'note',id:node.noteId||node.id,placementId:node.placement?node.id:null,intent:id==='copyTo'?'copy':'link'});}
  if(id==='noteActions')return manager.context(node.noteId,document.activeElement);
  if(id==='newNote')return refresh(async()=>{const id=await catalog.create();return manager.collections.bulk([catalog.rows.get(id)],'move',node.id);});
  if(['subtree','expandAll','collapseAll'].includes(id))return super.execute(id,selected,payload,tree);
  if(id==='root'||id==='child'||id==='sibling'){const creationId=crypto.randomUUID(),parentId=id==='child'?node.id:id==='sibling'&&node.kind==='collection'?node.record.parent_id:null;return tree.inline(T('مجموعة جديدة','New collection'),'',name=>this.createOrganization('collection',{id:creationId,name,parentId}));}
  if(id==='tag'){const creationId=crypto.randomUUID();return tree.inline(T('وسم جديد','New tag'),'',label=>this.createOrganization('tag',{id:creationId,label,action:'create'}));}
  if(id==='view'){const creationId=crypto.randomUUID(),query={...manager.query.query,offset:0};return tree.inline(T('منظور ذكي جديد','New smart view'),'',name=>this.createOrganization('smartView',{id:creationId,name,query}));}
  if(id==='restore')return {ok:true,pending:true,committed:false,presentation:manager.organizationArchiveDialog()};
  if(id==='open'){
   if(node.kind==='note')return catalog.open(node.noteId,{placementId:node.mirror?node.id:null});
   if(node.kind==='collection')manager.change({view:'all',collection:node.id,tag:'',offset:0});
   if(node.kind==='tag')manager.change({view:'all',tag:node.id,collection:'',offset:0});
   if(node.kind==='view')await manager.change({limit:100,offset:0,...node.record.query},{replace:true});return {ok:true};
  }
  if(id==='rename')return tree.inline(T('إعادة تسمية','Rename'),node.label,async value=>{
   if(node.placement&&node.mirror)return this.mutate('placement-label',{id:node.id,displayLabel:value},tree);
   if(node.kind==='collection')return catalog.request('collection',{id:node.id,expectedVersion:node.version,name:value,parentId:node.record.parent_id,order:node.record.manual_order});
   if(node.kind==='tag')return catalog.request('tag',{id:node.id,expectedVersion:node.version,expectedLabel:node.label,label:value,order:node.record.manual_order,action:'rename'});
   if(node.kind==='view')return catalog.request('smartView',{id:node.id,expectedVersion:node.version,name:value,query:node.record.query,order:node.record.manual_order});
   const adapter=await catalog.load(node.noteId);adapter.updateTitle(value);return catalog.save(node.noteId);
  });
  if(id==='edit')return this.editProperties(node,tree);
  if(id==='move'&&(payload.beforeId||payload.afterId||payload.siblingIndex!==undefined))return refresh(()=>this.mutate('position-notes',{items:selected.map(n=>({id:n.id,noteId:n.noteId||null,kind:n.kind,version:n.version})),parentId:payload.parentId==='collections'||payload.parentId==='unfiled'?null:payload.parentId,beforeId:payload.beforeId||null,afterId:payload.afterId||null,...(payload.siblingIndex!==undefined?{siblingIndex:payload.siblingIndex}:{})},tree));
  if(id==='move'||id==='mirror'){
   const placementId=crypto.randomUUID(),commit=async parentId=>{
    if(node.kind==='collection')return refresh(()=>this.mutate('position-notes',{items:selected.map(n=>({id:n.id,kind:n.kind,version:n.version})),parentId:parentId||null,siblingIndex:this.organization.collections.filter(c=>(c.parent_id||null)===(parentId||null)&&!selected.some(n=>n.id===c.collection_id)).length},tree));
    if(node.kind==='note'&&id==='mirror')return refresh(async()=>{const receipts=[];for(const selectedNode of selected){const existing=selectedNode.record.collection_id===parentId||this.receipt.nodes.some(placement=>!placement.archived&&placement.noteId===selectedNode.noteId&&placement.parentId===parentId);if(existing)receipts.push({ok:true,existing:true,noteId:selectedNode.noteId,parentId,providerId:'StructureOrganizationProvider',revision:this.receipt.revision});else receipts.push(await this.mutate('create',{node:{id:selectedNode===node?placementId:crypto.randomUUID(),kind:'note-reference',noteId:selectedNode.noteId,parentId,label:selectedNode.label}},tree));}return {ok:true,persisted:true,receipts};});
    if(node.kind==='note'&&node.placement)return refresh(()=>this.mutate('move',{ids:selected.map(n=>n.id),parentId},tree));
    if(node.kind==='note')return refresh(()=>this.mutate('position-notes',{items:selected.map(n=>({id:n.id,noteId:n.noteId,kind:'note',version:n.version})),parentId:parentId||null,siblingIndex:tree.nodes.filter(n=>n.kind==='note'&&(n.parentId||null)===(parentId||'unfiled')&&!selected.some(s=>s.id===n.id)).length},tree));
    throw Error('STRUCTURE_MOVE_TYPE_UNSUPPORTED');
   };
   if(payload.parentId==='unfiled'){
    if(node.kind!=='note')return {ok:false,code:'UNFILED_NOTE_REQUIRED'};
    return node.placement?refresh(()=>this.mutate('archive',{ids:selected.map(n=>n.id)},tree)):commit(null);
   }
   if(payload.parentId==='collections'&&node.kind==='collection')return commit(null);
   if(Object.hasOwn(payload,'parentId'))return commit(payload.parentId);
   const excluded=new Set([node.id]);for(let size=-1;size!==excluded.size;){size=excluded.size;for(const n of tree.nodes)if(excluded.has(n.parentId))excluded.add(n.id);}
   const targets=this.organization.collections.filter(c=>!excluded.has(c.collection_id)).map(c=>({id:c.collection_id,label:c.name}));if(id==='move'&&!node.placement)targets.unshift({id:'',label:T('المستوى الأعلى / بلا مجموعة','Top level / Unfiled')});return this.choose(T('المجموعة الوجهة','Destination collection'),targets,commit);
  }
  if(id==='unlinkPlacement')return refresh(()=>this.mutate('archive',{ids:selected.map(n=>n.id)},tree));
  if(id==='duplicate')return this.choose(T('وجهة النسخة المستقلة','Standalone copy destination'),[{id:'',label:T('بلا مجموعة','Unfiled')},...this.organization.collections.map(c=>({id:c.collection_id,label:c.name}))],parentId=>refresh(async()=>{const receipts=[];for(const selectedNode of selected){const copy=await catalog.duplicate(selectedNode.noteId,{open:false});if(parentId)await manager.collections.bulk([copy.note],'move',parentId);receipts.push(copy);}return {ok:true,persisted:true,receipts};}));
  if(id==='assignTag'){manager.selection.clearSelection();for(const row of rows)manager.query.selectionRows.set(row.note_id,row);manager.selection.selectRowIds(rows.map(r=>r.note_id),{replace:true});return manager.tagAssignmentDialog?manager.tagAssignmentDialog(rows):manager.action('tags');}
  if(id==='related')return manager.relatedDialog(node.record);
  if(id==='binding')return this.bindingPicker(node,tree);
  if(id==='archive'){
   if(node.kind==='note'&&selected.every(n=>n.placement))return refresh(()=>this.mutate('archive',{ids:selected.map(n=>n.id)},tree));
   if(node.kind==='note'){if(selected.some(n=>n.placement))throw Error('NOTES_MIXED_ARCHIVE_REJECTED');return manager.confirm(T('أرشفة الملاحظة الأصلية وكل مواضعها؟','Archive the original note and all its placements?'),()=>refresh(()=>manager.collections.bulk(rows,'archive')));}
   return manager.confirm(T('أرشفة العنصر مع الاحتفاظ بالمحتوى؟','Archive this item while retaining content?'),()=>node.kind==='collection'?catalog.request('delete-collection',{id:node.id,expectedVersion:node.version,confirmed:true}):node.kind==='tag'?catalog.request('tag',{id:node.id,expectedVersion:node.version,expectedLabel:node.label,action:'delete',confirmed:true}):catalog.request('delete-smartView',{id:node.id,expectedVersion:node.version}));
  }
  if(id==='up'||id==='down'){
   if(node.kind==='note')return refresh(()=>this.mutate('reorder-note-placement',{id:node.id,noteId:node.noteId,expectedObjectVersion:node.record.version,direction:id},tree));
   return refresh(()=>this.mutate('reorder-organization',{id:node.id,kind:node.kind,expectedObjectVersion:node.version,direction:id},tree));
  }
  if(id==='undo'||id==='redo')return super.execute(id,selected,payload,tree);
 }
 async createOrganization(kind:string,body:any){
  try{return await this.manager.catalog.request(kind,body);}catch(error){
   const org=await this.manager.catalog.request('organization'),row=(kind==='collection'?org.collections:kind==='tag'?org.tags:org.smartViews).find(row=>(row.collection_id||row.tag_id||row.view_id)===body.id);
   const canonical=(value:any):string=>JSON.stringify((function sorted(x:any):any{return x&&typeof x==='object'?Array.isArray(x)?x.map(sorted):Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;})(value));
   if(row&&row.version===1&&(body.name===undefined||row.name===body.name)&&(body.label===undefined||row.label===body.label)&&(body.parentId===undefined||(row.parent_id||null)===(body.parentId||null))&&(body.query===undefined||canonical(row.query)===canonical(body.query)))return {ok:true,persisted:true,idempotentReplay:true,readback:true,id:body.id};
   throw error;
  }
 }
 editProperties(node:any,tree:any){
  if(node.kind==='note')return this.bindingPicker(node,tree);
  const w=this.foundation.workspace,record=node.record;
  return w.picker(T('تحرير الخصائص','Edit properties'),`<form data-organization-properties><label>${T('الاسم','Name')}<input name="name" value="${E(node.label)}" required></label><label>${T('الترتيب','Order')}<input name="order" type="number" min="0" value="${node.order||0}"></label>${node.kind==='view'?`<label>${T('الاستعلام المحفوظ','Saved query')}<textarea name="query" dir="ltr" rows="7">${E(JSON.stringify(record.query,null,2))}</textarea></label>`:''}<button class="btn" type="submit">${T('حفظ','Save')}</button><output role="alert"></output></form>`,{onMount:(root:any)=>root.querySelector('form').onsubmit=async(event:any)=>{
   event.preventDefault();const data=new FormData(event.target);try{const body:any={id:node.id,expectedVersion:node.version,order:Number(data.get('order'))};let endpoint=node.kind==='collection'?'collection':node.kind==='tag'?'tag':'smartView';if(node.kind==='tag')Object.assign(body,{label:data.get('name'),expectedLabel:node.label,action:'rename'});else Object.assign(body,{name:data.get('name'),...(node.kind==='view'?{query:JSON.parse(String(data.get('query')))}:{parentId:record.parent_id})});await tree.commit(()=>this.manager.catalog.request(endpoint,body));w.closeMenu();await this.manager.refresh();}catch(error){root.querySelector('output').textContent=String(error.message||error);}
  }});
 }
 async contextLinksPicker(node:any,tree:any){
  const kind=node.kind==='collection'?'collection':'note',id=kind==='note'?node.noteId:node.id,catalog=this.manager.catalog,identity={kind,id};
  const current=await catalog.request('context-links?'+new URLSearchParams(identity)),documents=exact(await this.client.listDocuments()).documents,token=tree.token(),w=this.foundation.workspace;
  const surfaces=['library','learn','labs','enterprise','scenarios','visualize'];
  return w.picker(T('روابط السياق الإضافية','Additional context links'),`<form data-note-context-links><p>${T('هذه روابط إضافية؛ لا تنقل الملاحظة ولا تستبدل مصدرها الأصلي.','These additional links keep the note and its original source unchanged.')}</p><label>${T('السطح','Surface')}<select name="surface">${surfaces.map(surface=>`<option value="${surface}">${surface}</option>`).join('')}</select></label><label>${T('المستند','Document')}<select name="document"></select></label><label>${T('بنية محفوظة اختيارية','Optional stored definition')}<select name="state"></select></label><label>${T('عنصر اختياري','Optional object')}<select name="object"></select></label><button class="btn" type="submit">${T('إضافة رابط','Add link')}</button><output role="alert"></output></form><div>${current.links.map(link=>`<p><bdi>${E(link.surface_id)}${link.document_id?' · '+E(documents.find(d=>d.document_id===link.document_id)?.title||link.document_id):''}${link.object_id?' · '+E(link.object_id):''}</bdi><button type="button" class="btn" data-unlink-context="${E(link.link_id)}">${T('فك الرابط فقط','Unlink only')}</button></p>`).join('')}</div>`,{onMount:root=>{
   const form=root.querySelector('form'),surface=form.elements.surface,documentField=form.elements.document,state=form.elements.state,object=form.elements.object,output=root.querySelector('output');let generation=0,readGeneration=0,operationId=crypto.randomUUID();
   const clear=(field:HTMLSelectElement,label:string)=>field.replaceChildren(new Option(label,''));
   const load=async()=>{const wave=++generation;clear(documentField,T('السطح كاملًا','Whole surface'));clear(state,T('بلا بنية محددة','No specific definition'));clear(object,T('البنية كاملة','Whole definition'));for(const d of documents.filter(d=>d.source_kind===surface.value))documentField.add(new Option(d.title||d.document_id,d.document_id));try{const result=exact(await this.client.request('GET','/v1/domain-state/list?'+new URLSearchParams({domain:surface.value,slotKind:'COMMITTED'})));if(wave!==generation||!root.isConnected)return;for(const row of result.rows||[])if(row.state_id!=='user-structure')state.add(new Option(row.state_id,row.state_id));}catch(error){if(wave===generation&&root.isConnected)output.textContent=String(error.message||error);}};
   surface.onchange=()=>{readGeneration++;operationId=crypto.randomUUID();void load();};documentField.onchange=()=>{readGeneration++;state.value='';clear(object,T('البنية كاملة','Whole definition'));operationId=crypto.randomUUID();};
   state.onchange=async()=>{documentField.value='';const wave=++readGeneration;clear(object,T('البنية كاملة','Whole definition'));operationId=crypto.randomUUID();if(!state.value)return;try{const domain=surface.value,stateId=state.value,result=await new DomainWorkingStateClient(domain,this.client).read(stateId,null,'COMMITTED',true);if(wave!==readGeneration||!root.isConnected)return;for(const row of domainContextObjects(domain,result.payload))object.add(new Option(row.title||row.label||row.name||row.id,row.id));}catch(error){output.textContent=String(error.message||error);}};
   object.onchange=()=>operationId=crypto.randomUUID();
   form.onsubmit=async event=>{event.preventDefault();const submit=form.querySelector('button');submit.disabled=true;try{if(tree.token()!==token)throw Error('STRUCTURE_SELECTION_CHANGED');await tree.commit(()=>catalog.request('context-link',{...identity,expectedVersion:current.entityVersion,operationId,action:'link',target:{surface:surface.value,...(documentField.value?{documentId:documentField.value}:{}),...(state.value?{stateId:state.value}:{}),...(object.value?{objectId:object.value}:{})}}));w.closeMenu();}catch(error){output.textContent=String(error.message||error);submit.disabled=false;}};
   root.querySelectorAll('[data-unlink-context]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{if(tree.token()!==token)throw Error('STRUCTURE_SELECTION_CHANGED');const link=current.links.find(link=>link.link_id===button.dataset.unlinkContext);await tree.commit(()=>catalog.request('context-link',{...identity,expectedVersion:current.entityVersion,operationId:crypto.randomUUID(),action:'unlink',linkId:link.link_id,expectedLinkVersion:link.version}));w.closeMenu();}catch(error){output.textContent=String(error.message||error);button.disabled=false;}});void load();
  }});
 }
 async bindingPicker(node:any,tree:any){
  const catalog=exact(await this.client.listDocuments()),rows=catalog.documents.filter(d=>['library','learn','labs','scenarios'].includes(d.source_kind));
  const w=this.foundation.workspace,current=node.record.binding?.source||{};
  return w.picker(T('ربط الملاحظة بمصدر','Bind note to source'),`<form data-organization-binding><label>${T('المصدر','Source')}<select name="source"><option value="">${T('ملاحظة شخصية بلا ارتباط','Personal note without source')}</option>${rows.map(d=>`<option value="${E(d.document_id)}" ${d.document_id===current.documentId?'selected':''}>${E(d.title||d.document_id)}</option>`).join('')}</select></label><label>${T('كتلة اختيارية','Optional block')}<select name="block"><option value="">${T('المستند كاملًا','Whole document')}</option></select></label><button class="btn" type="submit">${T('حفظ الارتباط','Save binding')}</button><output role="alert"></output></form>`,{onMount:(root:any)=>{
   const source=root.querySelector('[name="source"]'),block=root.querySelector('[name="block"]'),output=root.querySelector('output');let generation=0,loaded:any=null;
   const load=async()=>{const token=++generation;loaded=null;block.replaceChildren(new Option(T('المستند كاملًا','Whole document'),''));try{if(!source.value)return;const read=exact(await this.client.readDocument(source.value));if(token!==generation||!root.isConnected)return;loaded=read;const walk=(blocks:any[])=>{for(const b of blocks||[]){block.add(new Option(b.title||b.type+' · '+b.id,b.id));if(b.children)walk(b.children);}};walk(read.document.blocks);if(source.value===current.documentId)block.value=current.blockId||'';}catch(error){output.textContent=String(error.message||error);}};
   source.onchange=load;load();root.querySelector('form').onsubmit=async(event:any)=>{event.preventDefault();try{
    let binding=null;if(source.value){if(!loaded||loaded.document.id!==source.value)throw Error('NOTE_SOURCE_READ_REQUIRED');const verified=exact(await this.client.readDocument(source.value));if(verified.revisionId!==loaded.revisionId)throw Error('NOTE_SOURCE_REVISION_CHANGED');const record=rows.find(d=>d.document_id===source.value);binding={surface:record.source_kind,domain:record.source_kind,documentId:source.value,revision:verified.revisionId,blockId:block.value||null};}
    await tree.commit(()=>this.manager.catalog.rebind(node.noteId,binding));w.closeMenu();await this.manager.refresh();
   }catch(error){output.textContent=String(error.message||error);}};
  }});
 }
}
