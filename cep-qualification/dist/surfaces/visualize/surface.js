import {revealViewportTarget,viewportIntentEpoch} from '../../foundation/global/viewport-intent.js';
import {orderedNavigationPort} from '../../foundation/spatial/navigator.js';
import {nativeTextSelectionWithin} from '../../foundation/global/system-clipboard.js';
import {spatialClipboardSession,spatialClipboardIntent,recordSpatialClipboardMutation,settleSpatialTransferPresentation,enqueueSpatialClipboardPaste,writeSpatialClipboardCapture,createSpatialClipboardSave} from '../../foundation/spatial/clipboard-session.js';
import {captureSharedWorkingSnapshot,sameDomainWorkingSnapshots} from '../../adapters/persistence/working-snapshot.js';
import {mountCollectionViewport} from '../../foundation/collection/viewport-window.js';
import {SpatialInteractionKernel} from '../../foundation/spatial/interaction-kernel.js';
import {createSpatialRectIndex} from '../../foundation/spatial/presentation.js';
import {mountTreeAuthoring} from '../../foundation/spatial/tree-authoring.js';
import {mountOrderedPath} from '../../foundation/spatial/ordered-path.js';
import {VISUALIZE_DOMAIN_OWNER,VISUALIZE_VIEW_MODES} from '../../adapters/visualize/domain.js';
import {mountOutlineAncestry,outlineHierarchyMarkup,renderStructuredOutline,resolveStructuredOutlineKeyboardIntent} from '../../foundation/structured/outline-host.js';
import {createStructuredOutlinePresentationDescriptor} from '../../foundation/structured/outline-descriptor.js';
const hasCommand=(registry,id)=>registry?.commands instanceof Map&&registry.commands.has(id);
const register=(registry,id,label,run,available                             =()=>true)=>{if(!hasCommand(registry,id))registry.register(id,VISUALIZE_DOMAIN_OWNER,label,run,payload=>localizeVisualizeAvailability(available(payload)));return id;};
const VISUALIZE_BOUND_SPATIAL_CALLBACKS=new WeakSet        ();
const VISUALIZE_BOUND_STAGE_KEYBOARD=new WeakSet             ();
let visualizeLeftClipboardBinding=null;
const SHARED_SPATIAL_COMMANDS=Object.freeze(['spatial.connect','spatial.relation.commit','relation.edit','relation.undo','relation.redo','spatial.fit','spatial.align','spatial.distribute','spatial.undo','spatial.redo']);
const VIEW_COMMANDS=Object.freeze(Object.fromEntries(VISUALIZE_VIEW_MODES.map(mode=>[mode,`visualize.view.${mode.toLowerCase()}`])));
const normalizeMode=value=>VISUALIZE_VIEW_MODES.includes(String(value||'').toUpperCase())?String(value).toUpperCase():null;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const groupKey=row=>{const id=String(row?.canonicalRef?.objectId||'');return id.match(/^KU-(D\d+)-/)?.[1]||'LOCAL';};
const selectedSet=adapter=>new Set([...adapter.model.selection]);
const selectedRecords=adapter=>{const selected=selectedSet(adapter);return adapter.representationNodes().filter(node=>selected.has(node.id)).map(node=>adapter.representationRecordFromNode(node));};

/* ── VISUALIZE presentation copy — Arabic and English are BOTH first-class; the active language
   is the Settings-owned document language. Direction is never baked into structure: it follows
   the active preference, and technical tokens are isolated with <bdi dir="ltr">. ───────────── */
const VIS_TEXT=Object.freeze({
  en:{
    eyebrow:'VISUALIZE',title:'Visualize',subtitle:'Spatial representation workspace',
    switcherLabel:'Representation view',
    views:{TREE:'Tree',PATH:'Path',GRAPH:'Graph',CANVAS:'Canvas'},
    viewDesc:{TREE:'Hierarchical structure of the knowledge graph',PATH:'Continuous presentation sequence',GRAPH:'Focused relationship projection around the selection',CANVAS:'Freeform spatial canvas for presentation layout'},
    metaSelection:'Selected',metaNone:'none',metaObjects:'objects',metaRelations:'relations',
    leftTitle:'Structure navigator',scopeTitle:'Active graph',statObjects:'Objects',statRelations:'Relations',statDomains:'Domains',
    domainsTitle:'Source domains',objectsTitle:'Graph objects',noSelection:'No object selected',selectHint:'Select an object to inspect its relationships.',
    treeTitle:'Tree structure',auxTitle:'Objects by source',
    hierarchyUnavailable:'No source hierarchy',hierarchyUnavailableBody:'These sources have no containment links. Arrange a working tree here, or add a source relationship in workspace tools.',
    sourceTruth:'Source truth',mutation:'Containment mutation',
    colObject:'Object',colKind:'Kind',colRelations:'Relations',colSource:'Source',
    pathTitle:'Path representation',pathBody:'Display order is independent of prerequisites. Only explicit links represent relationships.',pathStep:'Step',pathLanes:'lanes',
    legendTitle:'Edge types',legendCanonical:'Canonical',legendRelated:'Related',legendCurrentPath:'Current path',legendCanvasOnly:'Canvas only',
    rightTitle:'Selection context',rightObject:'Object',rightRelations:'Relationships',rightProvenance:'Provenance',
    noRelations:'No projected relationships for this object.',incoming:'Incoming',outgoing:'Outgoing',
    fieldKind:'Kind',fieldIdentifier:'Identifier',fieldDomain:'Source domain',fieldVersion:'Source version',fieldCanvas:'Canvas position',fieldViews:'Views in',fieldDigest:'Source digest',
    canvasStatusTitle:'Canvas representation status',canvasStatusBody:'Canvas presentation state only. These actions do not create or delete canonical objects, change canonical relationships, or persist a Saved Map.',
    actionHome:'Authoritative action home: Canvas Toolbar',truthLabel:'Provider truth'
  },
  ar:{
    eyebrow:'التصوّر',title:'التصوّر',subtitle:'مساحة عمل التمثيلات المكانية',
    switcherLabel:'طريقة عرض التمثيل',
    views:{TREE:'شجرة',PATH:'مسار',GRAPH:'شبكة',CANVAS:'لوحة'},
    viewDesc:{TREE:'البنية الهرمية لرسم المعرفة',PATH:'تسلسل عرض متصل',GRAPH:'إسقاط العلاقات المركّز حول التحديد',CANVAS:'لوحة مكانية حرة لتنسيق العرض'},
    metaSelection:'التحديد',metaNone:'لا شيء',metaObjects:'كائن',metaRelations:'علاقة',
    leftTitle:'مستكشف البنية',scopeTitle:'المخطط النشط',statObjects:'كائنات',statRelations:'علاقات',statDomains:'مجالات',
    domainsTitle:'مجالات المصدر',objectsTitle:'كائنات المخطط',noSelection:'لا يوجد كائن محدد',selectHint:'حدّد كائنًا لفحص علاقاته.',
    treeTitle:'الهيكل الشجري',auxTitle:'الكائنات بحسب المصدر',
    hierarchyUnavailable:'لا توجد شجرة للمصدر',hierarchyUnavailableBody:'لا توجد روابط احتواء لهذه المصادر. رتّب شجرة العمل هنا أو أضف علاقة للمصدر من أدوات مساحة العمل.',
    sourceTruth:'مصدر الحقيقة',mutation:'صلاحية تعديل الاحتواء',
    colObject:'الكائن',colKind:'النوع',colRelations:'العلاقات',colSource:'المصدر',
    pathTitle:'عرض المسار',pathBody:'ترتيب العرض مستقل عن المتطلبات السابقة. الروابط الصريحة وحدها تمثل العلاقات.',pathStep:'الخطوة',pathLanes:'مسار',
    legendTitle:'أنواع العلاقات',legendCanonical:'كانوني',legendRelated:'مرتبط',legendCurrentPath:'المسار الحالي',legendCanvasOnly:'للّوحة فقط',
    rightTitle:'سياق التحديد',rightObject:'الكائن',rightRelations:'العلاقات',rightProvenance:'المصدرية',
    noRelations:'لا توجد علاقات مُسقَطة لهذا الكائن.',incoming:'وارد',outgoing:'صادر',
    fieldKind:'النوع',fieldIdentifier:'المعرّف',fieldDomain:'مجال المصدر',fieldVersion:'إصدار المصدر',fieldCanvas:'موضع اللوحة',fieldViews:'حضور في',fieldDigest:'بصمة المصدر',
    canvasStatusTitle:'حالة تمثيل اللوحة',canvasStatusBody:'حالة عرض اللوحة فقط. هذه الإجراءات لا تنشئ كائنات كانونية ولا تحذفها ولا تغيّر علاقات كانونية ولا تحفظ خريطة.',
    actionHome:'المكان المرجعي للإجراء: شريط أدوات اللوحة',truthLabel:'حقيقة المزوّد'
  }
});
const visDir=()=>String(document?.documentElement?.getAttribute?.('dir')||'').toLowerCase()==='rtl'?'rtl':'ltr';const visLang=()=>String(document?.documentElement?.getAttribute?.('lang')||'').toLowerCase().startsWith('ar')?'ar':'en';
const T=key=>{const table=VIS_TEXT[visLang()]||VIS_TEXT.en;const value=key.split('.').reduce((node,part)=>node&&node[part],table);return value===undefined||value===null?VIS_TEXT.en[key.split('.')[0]]??key:value};
const bdi=(value,dir='ltr')=>`<bdi dir="${dir}">${esc(value)}</bdi>`;
const visDomainKey=row=>groupKey(row);
const visRelationCounts=adapter=>{const counts=new Map();for(const edge of adapter.relationProjection()){const source=String(edge?.source??''),target=String(edge?.target??'');if(counts.has(source))counts.get(source).out+=1;else counts.set(source,{in:0,out:1});if(counts.has(target))counts.get(target).in+=1;else counts.set(target,{in:1,out:0});}return counts;};

export function renderVisualizeHierarchyTree(nodes=[],selection=new Set()){
  const renderNode=node=>{const id=String(node?.representationId||node?.id||''),children=Array.isArray(node?.children)?node.children:[],label=node?.label||node?.title||id;return `<li data-visualize-hierarchy-node="${esc(id)}"><button type="button" class="visualize-tree-row" data-visualize-select="${esc(id)}" aria-pressed="${selection.has(id)}"><span>${esc(label)}</span><small>${esc(node?.kind||node?.canonicalRef?.objectId||id)}</small></button>${children.length?`<ul>${children.map(renderNode).join('')}</ul>`:''}</li>`;};
  return `<ul class="visualize-tree-hierarchy">${(nodes||[]).map(renderNode).join('')}</ul>`;
}

const VISUALIZE_OUTLINE_ICONS=Object.freeze({
  'i-chev':'<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M2 1l4 3-4 3z" fill="currentColor"/></svg>',
  'i-folder':'<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 3h3l1 1.4h5V10H1z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  'i-ku':'<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5h5l2 2v7h-7z" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4 6h4M4 8h4" stroke="currentColor" stroke-width="1.1"/></svg>',
  'i-rep':'<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>'
});
const visualizeOutlineIcon=key=>VISUALIZE_OUTLINE_ICONS[key]||VISUALIZE_OUTLINE_ICONS['i-rep'];
const visualizeOutlineKind=row=>{const id=String(row?.canonicalRef?.objectId||row?.representationId||row?.id||'');return /^KU[-_]/i.test(id)?'ku':String(row?.kind||row?.type||'representation')};
const visualizeOutlineNode=(node,selection)=>{
  const id=String(node?.representationId||node?.id||''),children=Array.isArray(node?.children)?node.children:[],label=String(node?.label||node?.title||id),kind=visualizeOutlineKind(node),objectId=String(node?.canonicalRef?.objectId||node?.kind||kind);
  return {id,kind,label,iconKey:kind==='ku'?'i-ku':'i-rep',secondary:[{text:objectId,direction:'ltr',element:'bdi'}],statusText:'',countText:children.length?String(children.length):null,selected:selection.has(id),current:selection.has(id),onActivePath:false,expanded:children.length>0,forceExpanded:children.length>0,focused:false,variantClass:'visualize-outline-row',activationDataset:{visualizeSelect:id,representationId:id},children:children.map(child=>visualizeOutlineNode(child,selection))};
};
export function createVisualizeHierarchyOutlineDescriptor(nodes=[],selection=new Set()){
  return createStructuredOutlinePresentationDescriptor({mode:'hierarchy',ariaLabel:'Visualize representation hierarchy',query:'',nodes:(nodes||[]).map(node=>visualizeOutlineNode(node,selection)),summary:{kind:'count',text:`${(nodes||[]).length} admitted hierarchy root(s)`}});
}
export function createVisualizeSourceFamilyOutlineDescriptor(groups=new Map(),selection=new Set()){
  const roots=[...groups].map(([key,items])=>({id:`source-family-${key}`,kind:'source-family',label:`${key} source-family group`,iconKey:'i-folder',secondary:[],statusText:'',countText:String(items.length),selected:false,current:false,onActivePath:false,expanded:true,forceExpanded:true,focused:false,variantClass:'visualize-source-family',activationDataset:{sourceFamily:key},children:items.map(row=>visualizeOutlineNode(row,selection))}));
  const count=[...groups.values()].reduce((total,items)=>total+items.length,0);
  return createStructuredOutlinePresentationDescriptor({mode:'hierarchy',ariaLabel:'Visualize source-family auxiliary navigation (not hierarchy)',query:'',nodes:roots,summary:{kind:'count',text:`${count} representation(s) in ${groups.size} source-family group(s)`}});
}
function mountVisualizeOutline(host,{descriptor}                                                                               ={}){
  if(!host)return null;
  const receipt=renderStructuredOutline(host,descriptor,{document:host.ownerDocument,iconRenderer:visualizeOutlineIcon});
  host.onkeydown=event=>{
    const item=event.target?.closest?.('.treeitem');if(!item)return;
    const items=[...host.querySelectorAll('.treeitem')],branch=item.closest('.treebranch'),children=branch?.querySelector(':scope > .treechildren'),parentBranch=branch?.parentElement?.closest?.('.treebranch'),parentId=parentBranch?.querySelector(':scope > .tree-row-frame > .treeitem')?.dataset?.treeId||null;
    const key=document.documentElement.dir==='rtl'?(event.key==='ArrowLeft'?'ArrowRight':event.key==='ArrowRight'?'ArrowLeft':event.key):event.key;const intent=resolveStructuredOutlineKeyboardIntent({key,item,items,hasChildren:!!children,expanded:item.getAttribute('aria-expanded')==='true',parentId});
    if(!intent.handled)return;event.preventDefault();
    if(intent.action==='focus')intent.target?.focus();
    else if(intent.action==='focus-id')host.querySelector(`[data-tree-id="${CSS.escape(intent.targetId)}"]`)?.focus();
    else if(intent.action==='activate')item.click();
  };
  return receipt;
}

/* Surface command labels are registered once per app lifetime, so each label is a single static
   bilingual string (EN / AR) — the exact convention shared commands already use
   ('New linked note / ملاحظة مرتبطة', 'Focus / التركيز'). Neither language is privileged. */
const VIS_CMD=Object.freeze({
  tree:['Tree','شجرة'],path:['Path','مسار'],graph:['Graph','شبكة'],canvas:['Canvas','لوحة'],
  select:['Select representation','تحديد التمثيل'],
  link:['Link canonical objects','ربط كائنات كانونية'],
  move:['Move representations','تحريك التمثيلات'],
  edit:['Edit canonical object','تحرير كائن كانوني'],
  viewport:['Fit active spatial view','ملاءمة العرض المكاني النشط'],
  duplicate:['Duplicate representation','تكرار التمثيل'],
  remove:['Remove from this view','إزالة من هذا العرض'],
  canvasLink:['Create Canvas-only link','إنشاء رابط للّوحة فقط'],
  undo:['Undo working edit','تراجع عن التعديل'],
  redo:['Redo working edit','إعادة التعديل']
});
const visCmdLabel=key=>`${VIS_CMD[key][0]} / ${VIS_CMD[key][1]}`;

// Presentation copy belongs to this surface. Preserve domain codes, ownership,
// enabled state and metadata; never turn a translated reason into authorization.
const VIS_AVAILABILITY_AR=Object.freeze({
  'Select one representation after the pending operation is resolved':'حدّد تمثيلًا واحدًا بعد تسوية العملية المعلّقة.',
  'Select two representations':'حدّد تمثيلين.',
  'Storage unavailable':'التخزين غير متاح.',
  'No pending map operation':'لا توجد عملية معلّقة للخريطة.',
  'Select two unlocked objects in Graph or Canvas':'حدّد كائنين غير مثبتين في عرض الشبكة أو اللوحة.',
  'Select three unlocked objects in Graph or Canvas':'حدّد ثلاثة كائنات غير مثبتة في عرض الشبكة أو اللوحة.',
  'Select objects in Graph or Canvas':'حدّد كائنات في عرض الشبكة أو اللوحة.',
  'Select two objects in Graph or Canvas':'حدّد كائنين في عرض الشبكة أو اللوحة.',
  'Select grouped objects in Graph or Canvas':'حدّد كائنات مجمّعة في عرض الشبكة أو اللوحة.',
  'Select two distinct Canvas representations for a presentation-only link.':'حدّد تمثيلين مختلفين في اللوحة لإنشاء رابط خاص بالعرض فقط.',
  'Canvas-only links require two Canvas representations.':'يتطلب رابط اللوحة تمثيلين من عرض اللوحة.',
  'Canvas presentation history is available only in Canvas author mode.':'يتاح سجل عرض اللوحة في وضع تحرير اللوحة فقط.',
  'No Canvas presentation transaction to redo.':'لا يوجد تعديل في عرض اللوحة لإعادته.',
  'No Canvas presentation transaction to undo.':'لا يوجد تعديل في عرض اللوحة للتراجع عنه.'
});
export function localizeVisualizeAvailability(value    ,locale=visLang()){
  if(locale!=='ar')return value;
  if(typeof value==='string')return VIS_AVAILABILITY_AR[value]||value;
  if(value&&typeof value==='object'&&typeof value.reason==='string'){
    const reason=VIS_AVAILABILITY_AR[value.reason];
    return reason?{...value,reason}:value;
  }
  return value;
}

export function bindVisualizeSurface({commands,adapter,workspace=null,initialView=null,contextProvider=null,onViewChange=null,beforeViewChange=null,onRepresentationChange=null}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               ={}){
  if(!commands||!adapter)throw Error('VISUALIZE_SURFACE_BINDING_REQUIRED');
  let activeView=normalizeMode(initialView||adapter.activeViewMode)||'TREE';
  let activeMap=adapter.activeMapId;
  let saveStatusRequest=0;
  const baseContext=()=>{try{const value=typeof contextProvider==='function'?contextProvider():{};return value&&typeof value==='object'?value:{}}catch{return {}}};
  const payloadWithView=(payload        ={})=>{const input=payload&&typeof payload==='object'&&!Array.isArray(payload)?payload                                                   :{};const explicit=String('mode' in input?input.mode:'').trim();return {...baseContext(),...input,mode:explicit?explicit.toUpperCase():activeView};};
  const setView=(mode,{route='view-selector'}={})=>{const next=normalizeMode(mode);if(!next)return {ok:false,status:'VISUALIZE_VIEW_MODE_REQUIRED',canonicalMutation:false};if(next!==activeView)beforeViewChange?.();const activated=adapter.activateView(next);if(activated.ok!==true)return activated;activeView=next;workspace?.refreshToolbar?.();onViewChange?.({...activated,route});return {...activated,route};};
  const notify=(id,result,payload)=>{const observed=(receipt    )=>{
    if(id.startsWith('visualize.map.')&&receipt?.ok===true&&activeMap!==adapter.activeMapId){
      activeMap=adapter.activeMapId;activeView=normalizeMode(adapter.activeViewMode)||activeView;
    }
    onRepresentationChange?.({id,result:receipt,payload:payloadWithView(payload)});return receipt;
  };return result?.then?result.then(observed):observed(result)};
  const viewIds=VISUALIZE_VIEW_MODES.map(mode=>register(commands,VIEW_COMMANDS[mode],visCmdLabel(mode.toLowerCase()),payload=>setView(mode,{route:payload?.route||'view-command'})));
  const ids=[
    register(commands,'visualize.setAppearance','Type & icon / النوع والأيقونة',payload=>notify('visualize.setAppearance',adapter.setRepresentationAppearance({...payloadWithView(payload),representationId:payload?.representationId}),payload),()=>adapter.authoringAvailability()),
    register(commands,'visualize.setMembership','Set view membership / عضوية العروض',payload=>notify('visualize.setMembership',adapter.setRepresentationViews(payload),payload),()=>adapter.authoringAvailability()),
    register(commands,'visualize.manageMembership','View membership / عضوية العروض',()=>{
      if(!workspace)return {ok:false,code:'VISUALIZE_WORKSPACE_REQUIRED'};const ar=visLang()==='ar',mapId=adapter.activeMapId;
      const title=ar?'عضوية العروض':'View membership',initial=adapter.selectionTruth(activeView).primaryRepresentationId;
      workspace.picker(title,`<form data-vz-membership><label>${ar?'بحث':'Search'}<input type="search" data-vz-membership-search dir="auto"></label><label>${ar?'العنصر':'Object'}<select data-vz-membership-object size="6" required></select></label><button type="button" data-vz-membership-prev>${ar?'السابق':'Previous'}</button><output data-vz-membership-count aria-live="polite"></output><button type="button" data-vz-membership-next>${ar?'التالي':'Next'}</button><fieldset><legend>${title}</legend>${VISUALIZE_VIEW_MODES.map(mode=>`<label><input type="checkbox" value="${mode}" data-vz-membership-mode>${esc(ar?({TREE:'الشجرة',PATH:'المسار',GRAPH:'الرسم',CANVAS:'اللوحة'}[mode]):mode)}</label>`).join('')}</fieldset><button class="btn" type="submit">${ar?'تطبيق':'Apply'}</button><output role="alert"></output></form>`,{onMount:(root            )=>{
        const form=root.querySelector                 ('[data-vz-membership]'),search=form.querySelector                  ('[data-vz-membership-search]'),select=form.querySelector                   ('[data-vz-membership-object]'),fields=[...form.querySelectorAll                  ('[data-vz-membership-mode]')],output=form.querySelector                   ('[role="alert"]'),apply=form.querySelector                   ('button[type="submit"]');let expected         =[];
        const load=()=>{const record=adapter.representationRecord(select.value);expected=record?.views||[];fields.forEach(field=>{field.checked=expected.includes(field.value);field.disabled=!record;});apply.disabled=!record;};
        const prev=form.querySelector                   ('[data-vz-membership-prev]'),next=form.querySelector                   ('[data-vz-membership-next]');
        const pageSize=100;let offset=0;
        const list=(preferred='')=>{
          const term=search.value.trim().toLocaleLowerCase(),rows=adapter.representationNodes().filter(n=>!term||`${n.label||''} ${n.id}`.toLocaleLowerCase().includes(term));
          const match=preferred?rows.findIndex(node=>node.id===preferred):-1;
          if(match>=0)offset=Math.floor(match/pageSize)*pageSize;
          const shown=rows.slice(offset,offset+pageSize);
          select.replaceChildren(...shown.map(n=>{const opt=document.createElement('option');opt.value=n.id;opt.textContent=n.label||n.id;return opt;}));
          if(match>=0)select.value=preferred;
          prev.disabled=offset===0;next.disabled=offset+shown.length>=rows.length;
          form.querySelector('[data-vz-membership-count]').textContent=rows.length?`${offset+1}–${offset+shown.length} / ${rows.length}`:'0';load();
        };
        prev.onclick=()=>{offset-=pageSize;list();};next.onclick=()=>{offset+=pageSize;list();};
        search.oninput=()=>{offset=0;list();};select.onchange=load;form.onsubmit=event=>{event.preventDefault();const result=commands.execute('visualize.setMembership',{representationId:select.value,views:fields.filter(f=>f.checked).map(f=>f.value),expectedMapId:mapId,expectedViews:expected});if(result?.ok===true)workspace.closeMenu();else output.textContent=String(result?.code||'VISUALIZE_MEMBERSHIP_REJECTED');};list(initial||'');
      }});return {ok:true,status:'VISUALIZE_MEMBERSHIP_OPENED'};
    },()=>adapter.authoringAvailability()),
    register(commands,'visualize.retrySource','Retry pending source title / إعادة محاولة عنوان المصدر',(payload    )=>notify('visualize.retrySource',adapter.provider.retryObject(payload.operationId),payload),(payload    )=>adapter.provider?.objectPendingState?.().some(intent=>intent.operationId===payload.operationId)||'Select an existing pending source operation'),
    register(commands,'visualize.discardStaleSource','Discard stale pending title / تجاهل العنوان المعلق القديم',(payload    )=>notify('visualize.discardStaleSource',adapter.provider.discardStaleObject(payload.operationId),payload),(payload    )=>adapter.provider?.objectPendingState?.().some(intent=>intent.operationId===payload.operationId)||'Select an existing pending source operation'),
    register(commands,'visualize.createWorking','Create representation / إنشاء عنصر',payload=>notify('visualize.createWorking',adapter.createWorkingRepresentation(payloadWithView(payload)),payload),()=>true),
    register(commands,'visualize.editWorking','Edit representation / تحرير عنصر',payload=>{
      const mapId=adapter.activeMapId;if(payload?.expectedMapId!==undefined&&payload.expectedMapId!==mapId)return {ok:false,code:'VISUALIZE_STALE_MAP'};const selected    =payloadWithView(payload),id=selected.representationId||selected.representationIds?.[0]||adapter.selectionTruth(activeView).primaryRepresentationId,node=adapter.model.nodes.find(n=>n.id===id);
      if(!node||!adapter.view(selected.mode).containsNode(node)||selected.mode!==adapter.activeViewMode)return {ok:false,code:'VISUALIZE_SELECTION_OUTSIDE_VIEW'};
      const editLabel=(label       )=>{
        if(!node||adapter.activeMapId!==mapId||adapter.model.nodes.find(n=>n.id===id)!==node||node.visualizeRepresentation!==true||!adapter.view(adapter.activeViewMode).containsNode(node)||selected.mode!==adapter.activeViewMode)return {ok:false,code:'STALE_SELECTION'};
        if(!node.canonicalRef?.objectId)return adapter.editWorkingRepresentation({...selected,representationId:id,label});
        // Source-backed titles are owned by the real canonical provider, not a
        // persisted presentation label. This is a NEW user action, not a retry
        // of an existing pending operation: allocate a distinct exact intent ID.
        const objectId=String(node.canonicalRef.projectionObjectId||node.canonicalRef.objectId);
        const allowed=adapter.editAvailability({objectId});
        if(!allowed.enabled)return {ok:false,code:allowed.code,reason:allowed.reason,canonicalMutation:false};
        if(typeof label!=='string'||!label.trim())return {ok:false,code:'CANONICAL_SOURCE_PATCH_UNSUPPORTED',canonicalMutation:false};
        return adapter.edit({objectId,patch:{title:label},context:{expectedRevision:node.canonicalRef.revision,operationId:'visualize-title-'+globalThis.crypto.randomUUID()}});
      };
      if(typeof payload?.label==='string')return notify('visualize.editWorking',editLabel(payload.label),payload);
      if(node?.canonicalRef?.objectId){const allowed=adapter.editAvailability({objectId:node.canonicalRef.projectionObjectId||node.canonicalRef.objectId});if(!allowed.enabled){workspace.status(allowed.reason,'error');return {ok:false,code:allowed.code};}}
      const originalLabel=node.label,originalRevision=node.canonicalRef?.revision;workspace.inlineEdit({title:'Edit title / تحرير العنوان',value:node?.label||'',attribute:'data-vz-label',anchor:()=>document.querySelector(`[data-vis-row="${CSS.escape(id)}"]`)||Array.from(document.querySelectorAll             (`[data-visualize-select="${CSS.escape(id)}"],[data-node="${CSS.escape(id)}"],[data-representation-id="${CSS.escape(id)}"]`)).find(element=>element.getClientRects().length&&!element.closest('[hidden],[inert]')),commit:async label=>{
        const current=adapter.model.nodes.find(n=>n.id===id);if(adapter.activeMapId!==mapId||adapter.activeViewMode!==selected.mode||!current||current.label!==originalLabel||current.canonicalRef?.revision!==originalRevision)return {ok:false,code:'STALE_RENAME_TARGET'};
        const result    =await commands.execute('visualize.editWorking',{...selected,label,expectedMapId:mapId,route:'inline'});
        if(result?.ok===false)return result;
        if(!node.canonicalRef?.objectId&&workspace.preferences.values().autosave){const saved=await adapter.workingPersistenceBinding?.flush();if(saved?.persisted!==true)return {ok:false,code:'REPRESENTATION_SAVE_UNCONFIRMED'};}
        return result;
      }});return {ok:true,status:'INLINE_EDITOR_OPENED'};
    },()=>adapter.authoringAvailability().enabled&&(adapter.model.selection.size===1)||'Select one representation after the pending operation is resolved'),
    register(commands,'visualize.linkWorking','Link representations / ربط العناصر',payload=>notify('visualize.linkWorking',adapter.linkWorkingRepresentations(payloadWithView(payload)),payload),payload=>{const p=payloadWithView(payload)       ,ids=p.source&&p.target?[p.source,p.target]:p.representationIds;return adapter.authoringAvailability().enabled&&Array.isArray(ids)&&ids.length===2&&ids[0]!==ids[1]&&p.mode===adapter.activeViewMode&&adapter.view(p.mode).eligibleIds(ids).size===2||'Select two eligible representations';}),
    register(commands,'visualize.removeWorkingRelation','Unlink working relationship / إلغاء علاقة العمل',payload=>notify('visualize.removeWorkingRelation',adapter.removeWorkingRelation(payload),payload),()=>adapter.authoringAvailability()),
    register(commands,'visualize.updateWorkingRelation','Edit working relationship / تحرير علاقة العمل',payload=>notify('visualize.updateWorkingRelation',adapter.updateWorkingRelation(payload),payload),()=>adapter.authoringAvailability()),
    register(commands,'visualize.treeReorderWorking','Reorder tree sibling / ترتيب الشقيق',payload=>notify('visualize.treeReorderWorking',adapter.reorderWorkingTree(payload),payload),()=>true),
    register(commands,'visualize.treeReparentWorking','Reparent working tree / إعادة إسناد العقدة',payload=>notify('visualize.treeReparentWorking',adapter.reparentWorkingRepresentation(payload),payload),()=>true),
    register(commands,'visualize.pathMoveStep','Reorder working path / ترتيب خطوة المسار',payload=>notify('visualize.pathMoveStep',adapter.moveWorkingPathStep(payload),payload),()=>true),
    register(commands,'visualize.saveWorking','Save working visualization / حفظ التصور',async()=>{
      const request=++saveStatusRequest;
      workspace?.projectSaveLifecycle('saving');
      const result=await adapter.saveWorking();
      if(request===saveStatusRequest){
        const state=result.persisted===true&&result.readback===true?'saved':result.persistedCapturedState===true?'dirty':/CONFLICT/.test(result.code||'')?'conflict':'failed';
        workspace?.projectSaveLifecycle(state);
      }
      return notify('visualize.saveWorking',result,{});
    },()=>adapter.persistence?adapter.authoringAvailability():visLang()==='ar'?'التخزين غير متاح':'Storage unavailable'),
    register(commands,'visualize.resolveWorkingConflict','Resolve save conflict / معالجة تعارض الحفظ',()=>{
      const conflict=adapter.workingMergeConflict;if(conflict?.code!=='WORKING_MERGE_CONFLICT')return {ok:false,code:'NO_WORKING_MERGE_CONFLICT'};const ar=visLang()==='ar';
      workspace.picker(ar?'معالجة تعارض الحفظ':'Resolve save conflict',`<form data-vz-working-conflict><p>${ar?'نسختك محفوظة أيضًا كنقطة استرداد. اختر النسخة المطلوبة لكل تعارض؛ التعديلات غير المتعارضة تُدمج.':'Your local version is also preserved as a recovery point. Choose each conflicting value; nonconflicting edits are merged.'}</p>${conflict.conflicts.map((c,i)=>`<details open><summary><bdi>${esc(c.path||'/')}</bdi></summary><label>${ar?'محلي':'Local'}<pre dir="auto">${esc(JSON.stringify(c.local).slice(0,800))}</pre></label><label>${ar?'محفوظ حاليًا':'Current saved'}<pre dir="auto">${esc(JSON.stringify(c.remote).slice(0,800))}</pre></label><select data-merge-choice="${i}" required aria-label="${esc(c.path||'/')}"><option value="">${ar?'اختر':'Choose'}</option><option value="local">${ar?'نسختي المحلية':'My local version'}</option><option value="remote">${ar?'النسخة المحفوظة':'Current saved version'}</option></select></details>`).join('')}<button type="submit" class="btn">${ar?'دمج الاختيارات وحفظ':'Merge choices and save'}</button><button type="button" class="btn" data-copy-merge>${ar?'نسخ النسخ الكاملة للاسترداد':'Copy complete recovery versions'}</button><output role="alert"></output></form>`,{onMount:root=>{const form=root.querySelector('form'),output=root.querySelector('output');root.querySelector('[data-copy-merge]').onclick=async()=>{try{await navigator.clipboard.writeText(JSON.stringify({schema:'cep.working.merge.recovery.v1',base:conflict.base,local:conflict.local,remote:conflict.remote,conflicts:conflict.conflicts},null,2));output.textContent=ar?'نُسخت نسخ الاسترداد.':'Recovery versions copied.';}catch(error){output.textContent=error.message;}};form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('button[type=submit]');button.disabled=true;try{const choices=Object.fromEntries([...form.querySelectorAll('[data-merge-choice]')].map((select    )=>[conflict.conflicts[Number(select.dataset.mergeChoice)].path,select.value]));const result=await adapter.resolveWorkingConflict(choices);if(!result.ok)throw Error(result.code);workspace.closeMenu();notify('visualize.resolveWorkingConflict',result,{});}catch(error){output.textContent=error.message;}finally{button.disabled=false;}};}});return {ok:true,status:'WORKING_MERGE_REVIEW_OPEN'};
    },()=>adapter.workingMergeConflict?.code==='WORKING_MERGE_CONFLICT'||'No unresolved save conflict'),
    register(commands,'visualize.map.create','New empty map / خريطة فارغة جديدة',payload=>notify('visualize.map.create',adapter.createSavedMap(payload),payload)),
    register(commands,'visualize.map.rename','Rename saved map / إعادة تسمية الخريطة',payload=>notify('visualize.map.rename',adapter.renameSavedMap(payload),payload)),
    register(commands,'visualize.map.duplicate','Duplicate saved map / نسخ الخريطة',payload=>notify('visualize.map.duplicate',adapter.duplicateSavedMap(payload),payload)),
    register(commands,'visualize.map.mirror','Mirror saved graph / مرآة الرسم المحفوظ',payload=>notify('visualize.map.mirror',adapter.mirrorSavedMap(payload),payload)),
    register(commands,'visualize.map.switch','Switch saved map / تبديل الخريطة',payload=>notify('visualize.map.switch',adapter.switchSavedMap(payload),payload)),
    register(commands,'visualize.map.reconcile','Retry map operation / إعادة التحقق من الخريطة',payload=>notify('visualize.map.reconcile',adapter.reconcileSavedMapOperation(),payload),()=>!!adapter.mapReconciliation||'No pending map operation'),
    register(commands,'visualize.map.delete','Delete saved map / حذف الخريطة',payload=>notify('visualize.map.delete',adapter.deleteSavedMap(payload),payload)),
    register(commands,'visualize.select',visCmdLabel('select'),payload=>{const p=payloadWithView(payload);return notify('visualize.select',adapter.select(p),p)},payload=>adapter.selectionAvailability(payloadWithView(payload))),
    register(commands,'visualize.link',visCmdLabel('link'),payload=>adapter.link(payload),payload=>adapter.linkAvailability(payload)),
    register(commands,'visualize.align','Align positions / محاذاة المواضع',payload=>notify('visualize.align',adapter.align(payload?.axis||'y'),payload),()=>['GRAPH','CANVAS'].includes(activeView)&&adapter.model.geometryMutationAvailability({minimumSelection:2,action:'spatial.align'}).enabled||'Select two unlocked objects in Graph or Canvas'),
    register(commands,'visualize.distribute','Distribute positions / توزيع المواضع',payload=>notify('visualize.distribute',adapter.distribute(payload?.axis||'x'),payload),()=>['GRAPH','CANVAS'].includes(activeView)&&adapter.model.geometryMutationAvailability({minimumSelection:3,action:'spatial.distribute'}).enabled||'Select three unlocked objects in Graph or Canvas'),
    register(commands,'visualize.lock','Lock positions / تثبيت المواضع',payload=>notify('visualize.lock',adapter.setSelectionLocked({locked:true}),payload),()=>['GRAPH','CANVAS'].includes(activeView)&&adapter.model.selection.size>0||'Select objects in Graph or Canvas'),
    register(commands,'visualize.unlock','Unlock positions / تحرير المواضع',payload=>notify('visualize.unlock',adapter.setSelectionLocked({locked:false}),payload),()=>['GRAPH','CANVAS'].includes(activeView)&&adapter.model.selection.size>0||'Select objects in Graph or Canvas'),
    register(commands,'visualize.group','Group representations / تجميع التمثيلات',payload=>commands.commands.has('spatial.collection.create')?commands.execute('spatial.collection.create',payload):notify('visualize.group',adapter.groupSelection(),payload),()=>adapter.model.selection.size>=1||'Select one or more representations'),
    register(commands,'visualize.ungroup','Ungroup representations / فك التجميع',payload=>notify('visualize.ungroup',adapter.groupSelection({ungroup:true}),payload),()=>['GRAPH','CANVAS'].includes(activeView)&&adapter.model.selection.size>0||'Select grouped objects in Graph or Canvas'),
    register(commands,'visualize.move',visCmdLabel('move'),payload=>{const p=payloadWithView(payload);return notify('visualize.move',adapter.view(p.mode).move(p),p)},payload=>adapter.moveAvailability(payloadWithView(payload))),
    register(commands,'visualize.edit',visCmdLabel('edit'),payload=>adapter.edit(payload),payload=>adapter.editAvailability(payload)),
    register(commands,'visualize.viewport',visCmdLabel('viewport'),payload=>{const p=payloadWithView(payload);return notify('visualize.viewport',adapter.view(p.mode).viewport(p),p)},payload=>adapter.viewportAvailability(payloadWithView(payload))),
    register(commands,'visualize.duplicateRepresentation',visCmdLabel('duplicate'),payload=>{const p=payloadWithView(payload);return notify('visualize.duplicateRepresentation',adapter.duplicateRepresentation(p),p)},payload=>adapter.duplicateRepresentationAvailability(payloadWithView(payload))),
    register(commands,'visualize.removeRepresentation',visCmdLabel('remove'),payload=>{const p=payloadWithView(payload);return notify('visualize.removeRepresentation',adapter.removeRepresentation(p),p)},payload=>adapter.removeRepresentationAvailability(payloadWithView(payload))),
    register(commands,'visualize.removeCollectionContents','Delete collection and contents / حذف المجموعة ومحتوياتها',payload=>{const p=payloadWithView(payload);if(!p.context?.collectionId)return {ok:false,code:'COLLECTION_SELECTION_REQUIRED'};return notify('visualize.removeCollectionContents',adapter.removeRepresentation(p),p)},payload=>{const p=payloadWithView(payload);return p.context?.collectionId?adapter.removeRepresentationAvailability(p):{enabled:false,code:'COLLECTION_SELECTION_REQUIRED'};}),
    register(commands,'visualize.canvasLink',visCmdLabel('canvasLink'),payload=>{const p=payloadWithView(payload);return notify('visualize.canvasLink',adapter.createCanvasOnlyLink(p),p)},payload=>adapter.canvasLinkAvailability(payloadWithView(payload))),
    register(commands,'visualize.undoPresentation',visCmdLabel('undo'),payload=>notify('visualize.undoPresentation',adapter.undoPresentation(),payloadWithView(payload)),()=>adapter.presentationHistoryAvailability({action:'undo'})),
    register(commands,'visualize.redoPresentation',visCmdLabel('redo'),payload=>notify('visualize.redoPresentation',adapter.redoPresentation(),payloadWithView(payload)),()=>adapter.presentationHistoryAvailability({action:'redo'}))
  ];
  setView(activeView,{route:'surface-bind'});
  const canonical=adapter.canonicalProjection(),providerTruth=adapter.providerTruth(),sharedCommandOwners=Object.fromEntries(SHARED_SPATIAL_COMMANDS.filter(id=>hasCommand(commands,id)).map(id=>[id,commands.commands.get(id).owner])),missingSharedCommands=SHARED_SPATIAL_COMMANDS.filter(id=>!hasCommand(commands,id));
  return {surface:'visualize',owner:adapter.owner,registeredCommands:ids,viewCommands:viewIds,viewCommandIds:{...VIEW_COMMANDS},activeView:()=>activeView,setView,context:(payload={})=>payloadWithView(payload),requiredSharedCommands:[...SHARED_SPATIAL_COMMANDS],sharedCommandOwners,missingSharedCommands,spatialOwner:adapter.model.interactionKernel.ownerId,viewAdapters:adapter.viewDescriptors(),providerId:providerTruth.providerId,providerAuthority:providerTruth.authority,providerEditability:providerTruth.editability,relationMutation:providerTruth.relationMutation,objectEdit:providerTruth.objectEdit,canonical:providerTruth.canonical,canonicalDataProvider:canonical.ok?(canonical.canonical===true?'BOUND_CANONICAL':'BOUND_LOCAL_ACCEPTANCE_PROJECTION'):'UNAVAILABLE',canonicalTruth:canonical.ok?(canonical.canonical===true?'PROVIDER_BOUND_CANONICAL':'LOCAL_ACCEPTANCE_PROJECTION_ONLY'):'UNAVAILABLE',localGraphTruth:canonical.ok?(canonical.canonical===true?'REPRESENTATION_ONLY':'LOCAL_ACCEPTANCE_REPRESENTATION_ONLY'):'SYNTHETIC_REPRESENTATION_ONLY',fixtureIsCanonical:false,universalVirtualizationOwner:false};
}

function ensureVisualizeStyle(){
  if(document.querySelector('#visualizeFourViewStyle'))return;
  const style=document.createElement('style');style.id='visualizeFourViewStyle';style.textContent=`
  /* ── VISUALIZE TREE-VIEW · surface presentation system ───────────────────────────────────
     Surface-owned: composition, hierarchy, density, grouping, emphasis, inline presentation.
     Direction is NEVER baked: every container inherits the active preference; technical tokens
     are isolated with <bdi dir="ltr"> or scoped .vis-mono { direction:ltr; unicode-bidi:isolate }. */
  .m0-visualize-four-view{display:grid;grid-template-rows:auto auto minmax(0,1fr);gap:10px;overflow:hidden;padding:12px 14px 14px!important;background:var(--bg0)}
  .m0-visualize-four-view .domain-heading{direction:inherit;align-items:center;gap:14px;flex-wrap:wrap;padding:11px 14px;border:1px solid var(--line);border-radius:12px;background:linear-gradient(180deg,color-mix(in srgb,var(--elev) 92%,transparent),color-mix(in srgb,var(--bg1) 92%,transparent));min-width:0}
  .vis-headid{display:grid;gap:2px;min-width:0;margin-inline-end:auto}
  .vis-eyebrow{font:600 9.5px/1.2 var(--mono);letter-spacing:.14em;color:var(--accent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .vis-headid strong{font-size:15px;font-weight:700;line-height:1.25;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .vis-headid small{font-size:11.5px;color:var(--text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .vis-switcher{display:flex;gap:2px;padding:3px;border:1px solid var(--line2);border-radius:10px;background:color-mix(in srgb,var(--bg0) 70%,transparent);min-width:0;flex-wrap:wrap}
  .vis-switcher .btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--text2);font-size:12.5px;font-weight:600;white-space:nowrap;transition:background .12s,color .12s,border-color .12s}
  .vis-switcher .btn:hover{background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--text)}
  .vis-switcher .btn[aria-selected="true"]{border-color:color-mix(in srgb,var(--accent) 55%,transparent);background:var(--as);color:var(--accent2);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 18%,transparent)}
  .vis-switcher .btn:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
  .vis-switcher .btn svg{flex:none;opacity:.9}
  .vis-headtruth{display:grid;gap:4px;justify-items:end;min-width:0}
  .vis-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 8px;border:1px solid var(--line2);border-radius:999px;background:color-mix(in srgb,var(--bg1) 80%,transparent);font-size:10.5px;color:var(--text2);white-space:nowrap;max-width:100%;overflow:hidden}
  .vis-chip b{font-weight:700;color:var(--text)}
  .vis-chip[data-tone="accent"]{border-color:color-mix(in srgb,var(--accent) 45%,transparent);background:var(--as);color:var(--accent2)}
  .vis-chip[data-tone="warn"]{border-color:color-mix(in srgb,var(--warn) 45%,transparent);background:var(--warns);color:var(--warn)}
  .vis-chip .vis-mono,.vis-mono{direction:ltr;unicode-bidi:isolate;font-family:var(--mono);font-size:10px;letter-spacing:.02em}
  .vis-dot{width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}

  /* view context strip */
  #visualizeViewMeta{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:color-mix(in srgb,var(--panel) 78%,transparent);font-size:12px;color:var(--text2);min-width:0}
  #visualizeViewMeta .vis-stripview{display:inline-flex;align-items:center;gap:7px;font-weight:700;color:var(--text);font-size:12.5px;white-space:nowrap}
  #visualizeViewMeta .vis-stripview::before{content:"";width:3px;height:14px;border-radius:2px;background:var(--accent);flex:none}
  #visualizeViewMeta .vis-stripdesc{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1 1 220px}
  #visualizeViewMeta .vis-striptruth{margin-inline-start:auto;display:inline-flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
  #visualizeViewMeta .vis-striptruth .vis-mono{color:var(--text3)}
  #visualizeViewMeta .vis-striptruth .vis-mono[data-flag="false"]{color:var(--warn)}

  /* center body */
  .m0-visualize-four-view #spatialHost,.m0-visualize-four-view #domainView{min-height:0;height:100%;overflow:auto;border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--bg1) 60%,transparent)}
  .m0-visualize-four-view #domainView.domain-readonly{direction:inherit;padding:0}
  /* Both representation hosts share the single 1fr content track (rows: heading / view strip /
     content). Exactly one host is visible in normal use; if a host is revealed while the other is
     still visible, both stay in the content row instead of the revealed host collapsing into a
     zero-height implicit row (revealed-host must never have zero bounds). */
  .m0-visualize-four-view #spatialHost,.m0-visualize-four-view #domainView{grid-row:3;grid-column:1}
  .m0-visualize-four-view #spatialHost{position:relative;overflow:hidden;background:radial-gradient(circle at 50% 42%,color-mix(in srgb,var(--accent) 7%,transparent),transparent 55%),color-mix(in srgb,var(--bg0) 92%,transparent)}
  .m0-visualize-four-view #spatialHost[data-visualize-view="CANVAS"]{background:color-mix(in srgb,var(--bg1) 88%,transparent)}

  /* shared spatial node cards — inline presentation inside a shared component (surface-owned) */
  .m0-visualize-four-view .spatial-canvas .spatial-node-card .node-surface{fill:var(--bg2)}
  .m0-visualize-four-view .spatial-canvas .spatial-node-card:hover .node-surface{stroke:color-mix(in srgb,var(--accent) 55%,var(--line2))}
  .m0-visualize-four-view .spatial-canvas .node-title{font-family:var(--ui)}
  .m0-visualize-four-view .spatial-canvas .relation-label{font-family:var(--ui);paint-order:stroke;stroke:color-mix(in srgb,var(--bg0) 85%,transparent);stroke-width:3px;stroke-linejoin:round}
  .vis-spatial-overlay{position:absolute;inset-block-start:10px;inset-inline-start:10px;display:grid;gap:8px;max-width:246px;pointer-events:none;z-index:2}
  .vis-legend{display:grid;gap:6px;padding:9px 11px;border:1px solid var(--line);border-radius:10px;background:color-mix(in srgb,var(--elev) 92%,transparent);box-shadow:0 6px 18px rgba(0,0,0,.28)}
  .vis-legend h4{margin:0 0 1px;font-size:10.5px;font-weight:700;color:var(--text3);letter-spacing:.06em}
  html[lang^="en"] .vis-legend h4{text-transform:uppercase}
  .vis-legend ul{list-style:none;margin:0;padding:0;display:grid;gap:5px}
  .vis-legend li{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--text2)}
  .vis-swatch{display:inline-block;width:22px;height:0;border-top-width:2px;border-top-style:solid;flex:none;border-radius:2px}
  .vis-swatch.k-canonical{border-top-color:color-mix(in srgb,var(--accent) 45%,#10b981);border-top-style:solid}
  .vis-swatch.k-related{border-top-color:color-mix(in srgb,var(--accent) 60%,#3b82f6);border-top-style:dashed}
  .vis-swatch.k-currentPath{border-top-color:color-mix(in srgb,var(--accent) 55%,#a78bfa);border-top-style:solid}
  .vis-swatch.k-canvasOnly{border-top-color:color-mix(in srgb,var(--accent) 70%,#f59e0b);border-top-style:dashed}
  .vis-spacer{}

  /* ── CENTER · TREE (reference-shaped hierarchy table) ───────────────────────────────── */
  .visualize-tree,.visualize-path{display:grid;gap:10px;align-content:start;padding:12px;min-height:100%;box-sizing:border-box}
  .vis-path-actions{display:flex;gap:8px;padding:8px 12px;flex-wrap:wrap;align-items:center}
  .vis-panel{border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--panel) 90%,transparent);overflow:hidden}
  .vis-panelhead{display:flex;align-items:center;gap:9px;padding:10px 13px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--elev) 70%,transparent)}
  .vis-panelhead .vis-phicon{display:grid;place-items:center;width:22px;height:22px;border-radius:6px;background:var(--as);color:var(--accent2);flex:none}
  .vis-panelhead h3{margin:0;font-size:13px;font-weight:700;color:var(--text);min-width:0;white-space:normal;line-height:1.35}
  .vis-panelhead .vis-phmeta{margin-inline-start:auto;display:flex;gap:7px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
  .vis-truthstrip{display:flex;gap:8px 12px;flex-wrap:wrap;align-items:baseline;padding:8px 13px;border-bottom:1px solid var(--line);border-inline-start:3px solid var(--warn);background:color-mix(in srgb,var(--warn) 8%,transparent);font-size:11.5px;color:var(--text2)}
  .vis-truthstrip b{color:var(--text);font-size:12px}
  .vis-truthstrip .vis-mono{color:var(--text3)}
  .vis-colhead,.visualize-tree-row{display:grid;grid-template-columns:16px minmax(0,1fr) 96px 76px 104px;gap:10px;align-items:center}
  .vis-colhead{padding:7px 13px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--bg0) 65%,transparent);font-size:10.5px;font-weight:700;color:var(--text3);letter-spacing:.04em}
  html[lang^="en"] .vis-colhead{text-transform:uppercase}
  .vis-colhead span:not(:first-child){text-align:start}
  .vis-exp{display:grid;place-items:center;width:16px;height:16px;border-radius:4px;color:var(--text3);flex:none}
  [data-vis-toggle]{cursor:pointer}
  [data-vis-toggle]:hover{color:var(--accent2);background:color-mix(in srgb,var(--accent) 14%,transparent)}
  [data-vis-toggle][aria-expanded="false"] svg,[data-vis-toggle][data-collapsed="true"] svg{transform:rotate(-90deg)}
  .vis-exp svg{transition:transform .14s}
  .visualize-tree-row>span.vis-exp:empty{visibility:hidden}
  .vis-rows{display:grid;padding:5px}
  .vis-group{border-bottom:1px solid color-mix(in srgb,var(--line) 60%,transparent)}
  .vis-group:last-child{border-bottom:0}
  .vis-grouphead{display:flex;align-items:center;gap:9px;width:100%;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:inherit;text-align:start;cursor:pointer}
  .vis-grouphead:hover{background:rgba(255,255,255,.04)}
  .vis-grouphead .vis-gicon{color:var(--accent2);display:grid;place-items:center;flex:none}
  .vis-grouphead strong{font-size:12.5px;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .vis-grouphead .vis-badge{margin-inline-start:auto;display:inline-flex;gap:6px;align-items:center;font:600 10.5px var(--mono);color:var(--text3);direction:ltr;unicode-bidi:isolate}
  .visualize-tree-row{display:grid;width:100%;padding:7px 10px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;cursor:pointer;text-align:start;font-size:12.5px}
  .visualize-tree-row:hover{background:rgba(255,255,255,.045);border-color:var(--line)}
  .visualize-tree-row[aria-pressed="true"]{border-color:color-mix(in srgb,var(--accent) 55%,transparent);background:var(--as)}
  .visualize-tree-row:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
  .visualize-tree-row .vis-label{display:flex;gap:8px;align-items:center;min-width:0}
  .visualize-tree-row .vis-label .vis-li{color:var(--text3);display:grid;place-items:center;flex:none}
  .visualize-tree-row .vis-label .vis-lt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .visualize-tree-row .vis-label small{color:var(--text3);font-size:10.5px}
  .visualize-tree-row .vis-cell{min-width:0;font-size:11.5px;color:var(--text2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .visualize-tree-row .vis-cell.vis-mono{font-size:10.5px;color:var(--text3)}
  .visualize-tree-row .vis-rel{display:inline-flex;gap:5px;align-items:center;font:600 11px var(--mono);direction:ltr;unicode-bidi:isolate}
  .visualize-tree-row .vis-rel[data-zero="true"]{color:var(--text3);opacity:.75}
  .visualize-tree-row .vis-rel:not([data-zero="true"]){color:var(--accent2)}
  .vis-rows .tree-row-frame>.visualize-tree-row{box-sizing:border-box;padding-inline-start:calc(6px * var(--cep-ui-scale,1));grid-template-columns:calc(16px * var(--cep-ui-scale,1)) minmax(120px,1fr) 90px 85px minmax(80px,.45fr)}
  .vis-rows .vis-exp{inline-size:calc(16px * var(--cep-ui-scale,1))}
  .visualize-tree-row[data-vis-kind="domain"]{background:color-mix(in srgb,var(--elev) 68%,transparent);border-color:color-mix(in srgb,var(--line) 85%,transparent);border-radius:8px}
  .visualize-tree-row[data-vis-kind="domain"] .vis-lt{font-weight:700;color:var(--text)}
  .visualize-tree-row[data-vis-kind="domain"] .vis-lt small{color:var(--accent2)}
  .visualize-tree-row[data-vis-kind="domain"] .vis-li{color:var(--accent2)}
  .vis-statechip{display:inline-flex;align-items:center;gap:5px;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:600;border:1px solid}
  .vis-statechip[data-tone="ok"]{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 45%,transparent);background:var(--oks)}
  .vis-statechip[data-tone="muted"]{color:var(--text3);border-color:var(--line2);background:color-mix(in srgb,var(--bg1) 70%,transparent)}

  /* ── CENTER · PATH ─────────────────────────────────────────────────────────────────── */
  .vis-pathlegend{display:flex;gap:8px 16px;flex-wrap:wrap;align-items:center;padding:9px 13px;border:1px solid var(--line);border-radius:10px;background:color-mix(in srgb,var(--elev) 72%,transparent);font-size:11.5px;color:var(--text2)}
  .visualize-path-workbench{display:grid!important;grid-template-rows:minmax(0,1fr);height:100%;overflow:hidden;gap:0}.visualize-ordered-path-stage{position:relative;min-height:0;overflow:hidden}.visualize-ordered-path-stage .spatial-canvas{width:100%;height:100%;touch-action:none}.vis-path-current{flex:1 1 180px;min-inline-size:0;padding:4px 8px;color:var(--text2);font-size:calc(11px * var(--foundation-scale,1));font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vis-pathlegend span{display:inline-flex;gap:7px;align-items:center}
  .visualize-path-lanes{display:grid;gap:12px}
  .visualize-path-lane{border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--panel) 88%,transparent);overflow:hidden}
  .visualize-path-lane>header{display:flex;align-items:center;gap:9px;padding:9px 13px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--elev) 65%,transparent)}
  .visualize-path-lane>header .vis-lanetoken{display:inline-grid;place-items:center;min-width:34px;height:20px;padding:0 7px;border-radius:6px;background:var(--as);color:var(--accent2);font:700 10.5px var(--mono);direction:ltr;unicode-bidi:isolate}
  .visualize-path-lane>header strong{font-size:12.5px;font-weight:700}
  .visualize-path-lane>header .vis-lanemeta{margin-inline-start:auto;font-size:11px;color:var(--text3)}
  .visualize-path-track{display:flex;flex-wrap:wrap;gap:10px 0;align-items:stretch;padding:12px;overflow-x:auto}
  .visualize-path-node{display:grid;gap:4px;align-content:start;width:176px;flex:none;padding:10px 11px;text-align:start;border:1px solid var(--line2);border-radius:10px;background:var(--bg2);color:inherit;cursor:pointer;position:relative}
  .visualize-path-node:hover{border-color:color-mix(in srgb,var(--accent) 50%,var(--line2))}
  .visualize-path-node:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
  .visualize-path-node[aria-pressed="true"]{border-color:var(--accent);background:var(--as);box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 35%,transparent)}
  .visualize-path-node .vis-step{display:inline-grid;place-items:center;width:17px;height:17px;border-radius:50%;background:color-mix(in srgb,var(--accent) 22%,transparent);color:var(--accent2);font:700 10px var(--mono)}
  .visualize-path-node strong{font-size:12.5px;font-weight:650;line-height:1.35;color:var(--text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .visualize-path-node small{font-size:10.5px;color:var(--text3);font-family:var(--mono);direction:ltr;unicode-bidi:isolate;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .visualize-path-node .vis-nodefoot{display:flex;gap:6px;align-items:center;margin-top:2px}
  .vis-connector{display:grid;place-items:center;flex:none;width:34px;color:color-mix(in srgb,var(--accent) 65%,var(--text3))}
  .vis-connector svg{transition:transform .12s}
  html[dir="rtl"] .vis-connector svg{transform:scaleX(-1)}
  .vis-laneempty{padding:14px;color:var(--text3);font-size:12px}
  .vis-pathnote{margin:0;padding:9px 13px;border-top:1px solid var(--line);font-size:11.5px;color:var(--text2);line-height:1.55}
  .vis-pathlegend b{color:var(--text);font-size:11px}
  .visualize-path-node .vis-rel{font:600 10.5px var(--mono);color:var(--text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .visualize-path-node .vis-rel[data-zero="false"]{color:var(--accent2)}

  /* ── LEFT · structure navigator ───────────────────────────────────────────────────── */
  .visualize-left{display:grid;gap:12px;align-content:start}
  .vis-card{border:1px solid var(--line);border-radius:10px;background:color-mix(in srgb,var(--panel) 88%,transparent);overflow:hidden}
  .vis-card>header{display:flex;align-items:center;gap:8px;padding:8px 11px;border-bottom:1px solid var(--line)}
  .vis-card>header h3{margin:0;font-size:11.5px;font-weight:700;color:var(--text2);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  html[lang^="en"] .vis-card>header h3{text-transform:uppercase;letter-spacing:.05em;font-size:10.5px}
  .vis-card>header .vis-badge{margin-inline-start:auto;font:600 10.5px var(--mono);color:var(--text3);direction:ltr;unicode-bidi:isolate}
  .vis-scope{display:grid;gap:8px;padding:11px}
  .vis-scope .vis-scopetop{display:flex;gap:8px;align-items:flex-start}
  .vis-scope .vis-scopeicon{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:var(--as);color:var(--accent2);flex:none}
  .vis-scope .vis-scopename{display:grid;gap:2px;min-width:0}
  .vis-scope .vis-scopename strong{font-size:13px;font-weight:700;line-height:1.3}
  .vis-scope .vis-scopename small{font-size:11px;color:var(--text3);overflow-wrap:anywhere}
  .vis-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
  .vis-stat{display:grid;gap:1px;padding:7px 6px;border:1px solid var(--line);border-radius:8px;background:color-mix(in srgb,var(--bg1) 70%,transparent);text-align:center}
  .vis-stat b{font-size:15px;font-weight:700;color:var(--accent2);line-height:1.1}
  .vis-stat span{font-size:10px;color:var(--text3)}
  .vis-domains{display:grid;gap:2px;padding:6px}
  .vis-domainrow{display:flex;gap:8px;align-items:center;padding:7px 8px;border-radius:8px;font-size:12px;color:var(--text2)}
  .vis-domainrow .vis-dtoken{display:inline-grid;place-items:center;min-width:30px;height:18px;padding:0 6px;border-radius:5px;background:color-mix(in srgb,var(--violet) 22%,transparent);color:color-mix(in srgb,var(--violet) 70%,var(--text));font:700 10px var(--mono);direction:ltr;unicode-bidi:isolate;flex:none}
  .vis-domainrow .vis-dcount{margin-inline-start:auto;font:600 10.5px var(--mono);color:var(--text3);direction:ltr;unicode-bidi:isolate}
  .vis-domainrow .vis-dlabel{font-size:11px;color:var(--text3);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .vis-objectlist{display:grid;gap:2px;padding:6px}
  .vis-objectrow{display:grid;gap:2px;width:100%;padding:7px 9px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;text-align:start;cursor:pointer}
  .vis-objectrow:hover{background:rgba(255,255,255,.045);border-color:var(--line)}
  .vis-objectrow[aria-pressed="true"]{border-color:color-mix(in srgb,var(--accent) 55%,transparent);background:var(--as)}
  .vis-objectrow:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
  .vis-objectrow .vis-orow{display:flex;gap:7px;align-items:flex-start;min-width:0}
  .vis-objectrow .vis-orow span{font-size:12.5px;font-weight:600;min-width:0;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.4}
  .vis-objectrow .vis-orow .vis-rel{margin-inline-start:auto;margin-block-start:3px;font:600 10.5px var(--mono);color:var(--text3);direction:ltr;unicode-bidi:isolate;flex:none}
  .vis-objectrow .vis-orow .vis-rel[data-zero="false"]{color:var(--accent2)}
  .vis-objectrow small{font-size:10.5px;color:var(--text3);font-family:var(--mono);direction:ltr;unicode-bidi:isolate;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .vis-emptystate{display:grid;gap:5px;padding:12px 11px;color:var(--text2);font-size:12px;text-align:center}
  .vis-emptystate strong{color:var(--text);font-size:12.5px}
  .vis-emptystate span{color:var(--text3);font-size:11.5px}

  /* ── RIGHT · selection context ────────────────────────────────────────────────────── */
  .visualize-selection{display:grid;gap:0;border:1px solid var(--line);border-radius:12px;background:color-mix(in srgb,var(--panel) 90%,transparent);overflow:hidden;margin-bottom:12px}
  .visualize-selection>header{display:flex;gap:9px;align-items:center;padding:10px 12px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--elev) 70%,transparent)}
  .visualize-selection>header .vis-selicon{display:grid;place-items:center;width:26px;height:26px;border-radius:8px;background:var(--as);color:var(--accent2);flex:none}
  .visualize-selection>header h2{margin:0;font-size:13px;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .visualize-selection>header .vis-badge{margin-inline-start:auto;font:600 10px var(--mono);color:var(--text3);direction:ltr;unicode-bidi:isolate}
  .vis-selbody{display:grid;gap:11px;padding:11px 12px}
  .vis-seltitle{display:grid;gap:3px}
  .vis-seltitle strong{font-size:14px;font-weight:700;line-height:1.35;overflow-wrap:anywhere}
  .vis-seltitle .vis-selid{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .vis-sectitle{display:flex;gap:7px;align-items:center;margin:0;font-size:10.5px;font-weight:700;color:var(--text3);letter-spacing:.05em}
  html[lang^="en"] .vis-sectitle{text-transform:uppercase}
  .vis-sectitle::after{content:"";flex:1;height:1px;background:var(--line)}
  .vis-dl{display:grid;gap:7px;margin:0}
  .vis-dl>div{display:grid;grid-template-columns:minmax(84px,.42fr) minmax(0,1fr);gap:8px;align-items:baseline}
  .vis-dl dt{font-size:11px;color:var(--text3)}
  .vis-dl dd{margin:0;font-size:12px;color:var(--text);overflow-wrap:anywhere;min-width:0}
  .vis-rellist{display:grid;gap:5px}
  .vis-relrow{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;align-items:center;padding:7px 8px;border:1px solid var(--line);border-radius:8px;background:color-mix(in srgb,var(--bg1) 65%,transparent);font-size:11.5px}
  .vis-relrow .vis-reldir{display:inline-grid;place-items:center;width:17px;height:17px;border-radius:5px;font:700 11px var(--mono);background:color-mix(in srgb,var(--accent) 18%,transparent);color:var(--accent2)}
  .vis-relrow .vis-relbody{display:grid;gap:1px;min-width:0}
  .vis-relrow .vis-relbody span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .vis-relrow .vis-relbody small{font-size:10px;color:var(--text3);font-family:var(--mono);direction:ltr;unicode-bidi:isolate}
  .vis-relrow[data-kind="canvas-presentation"]{border-style:dashed;border-color:color-mix(in srgb,var(--warn) 40%,var(--line))}
  .visualize-representation-actions{display:grid;gap:7px;padding:11px 12px;border-top:1px solid var(--line);background:color-mix(in srgb,var(--bg0) 55%,transparent)}
  .visualize-representation-actions h3{margin:0;font-size:12px}
  .visualize-representation-actions p{margin:0;color:var(--text2);font-size:11.5px;line-height:1.5}
  .visualize-representation-actions .vis-actionhome{font-weight:700;color:var(--accent2)}
  .visualize-selection-truth{font:10.5px var(--mono);direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere;color:var(--text3)}
  .visualize-context>*:first-child{margin-top:0}

  /* responsive */
  @media(max-width:1180px){.vis-colhead,.visualize-tree-row{grid-template-columns:16px minmax(0,1fr) 96px 76px}.vis-colhead span:nth-child(4),.visualize-tree-row>span:nth-child(5){display:none}}
  @media(max-width:1024px){#visualizeViewMeta .vis-stripdesc{flex-basis:100%;order:3}}
  @media(max-width:760px){.m0-visualize-four-view{padding:8px!important;gap:8px}.m0-visualize-four-view .domain-heading{padding:9px 11px;gap:10px}.vis-headtruth{display:none}.vis-switcher{width:100%;flex-wrap:nowrap!important;flex-direction:row!important;overflow:auto;min-width:0}.vis-switcher .btn{flex:1 0 auto;justify-content:center;padding:0 8px}.vis-colhead,.visualize-tree-row{grid-template-columns:16px minmax(0,1fr) 76px}.vis-colhead span:nth-child(2),.visualize-tree-row>span:nth-child(3){display:none}.vis-stats{grid-template-columns:repeat(3,minmax(0,1fr))}.visualize-path-node{width:168px}.vis-dl>div{grid-template-columns:1fr;gap:1px}}
  @media(prefers-reduced-motion:reduce){.m0-visualize-four-view *{transition:none!important}}
  `;document.head.append(style);
}

export function mountVisualizeFourViewComposition({stage,workspace,registry,adapter,binding,spatialView,providerTruth=null,refreshContext=null,contextInspector=null}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             ={}){
  if(!stage||!workspace||!registry||!adapter||!binding||!spatialView)throw Error('VISUALIZE_FOUR_VIEW_COMPOSITION_REQUIRED');
  if(spatialView.model!==adapter.model)throw Error('VISUALIZE_SHARED_SPATIAL_ENGINE_REQUIRED');
  ensureVisualizeStyle();if(!document.querySelector('[data-continuous-path-style]')){const style=document.createElement('style');style.dataset.continuousPathStyle='true';style.textContent='.visualize-path{min-inline-size:0;block-size:100%;grid-template-rows:minmax(0,1fr);align-content:stretch}.visualize-path-continuous{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));align-content:start;align-items:stretch;gap:14px;block-size:100%;min-block-size:0;box-sizing:border-box;padding:18px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;background:var(--bg);border:1px solid var(--line);border-radius:12px}.visualize-path-continuous .visualize-path-node{display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:6px;box-sizing:border-box;inline-size:100%;min-block-size:106px;min-inline-size:0;max-inline-size:100%;overflow-wrap:anywhere}.visualize-path-continuous .visualize-path-node[aria-pressed=true]{outline:2px solid var(--accent)}.visualize-path-continuous .vis-connector{display:none}.visualize-path-continuous small{overflow-wrap:anywhere}@media(max-width:520px){.visualize-path-continuous{padding:12px;gap:10px}.visualize-path-continuous .visualize-path-node{min-block-size:92px}}';document.head.append(style)}stage.classList.add('m0-visualize-four-view');stage.dataset.visualizeSharedSpatialOwner=adapter.model.interactionKernel.ownerId;
  const heading=stage.querySelector             ('.domain-heading'),spatialHost=stage.querySelector             ('#spatialHost'),body=stage.querySelector             ('#domainView');if(!heading||!spatialHost||!body)throw Error('VISUALIZE_CARRIER_STAGE_REQUIRED');
  const VIEW_ICON=Object.freeze({
    TREE:'<svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><path d="M2.5 2.5v6a1 1 0 0 0 1 1h2M2.5 5.5h4M7.5 4.5h4M7.5 4.5v4h3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><rect x="9.5" y="2.5" width="3.5" height="3.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="9" y="8" width="3.5" height="3.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="1" y="1" width="3" height="3" rx="1" fill="currentColor"/></svg>',
    PATH:'<svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><path d="M1.5 7h11M9.5 4.5 12.5 7l-3 2.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="3" cy="7" r="1.8" fill="currentColor"/></svg>',
    GRAPH:'<svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><path d="M4 4.2 10 3m0 0-1.6 4.4M10 3 6.4 9.6" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="3.4" cy="3.9" r="2" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="10.6" cy="2.8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="6.6" cy="10.4" r="2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
    CANVAS:'<svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="3 2"/><rect x="4" y="4" width="3.4" height="3.4" rx="1" fill="currentColor"/></svg>'
  });
  heading.innerHTML=`<div class="vis-headid"><strong>${esc(T('title'))}</strong></div><nav class="vis-switcher" role="tablist" aria-label="${esc(T('switcherLabel'))}">${VISUALIZE_VIEW_MODES.map(mode=>`<button type="button" class="btn" role="tab" aria-selected="false" aria-controls="domainView" data-foundation-command="${binding.viewCommandIds[mode]}" data-visualize-view-tab="${mode}">${VIEW_ICON[mode]}<span>${esc(T('views.'+mode))}</span></button>`).join('')}</nav>`;
  const viewSwitcher=heading.querySelector             ('.vis-switcher');
  let meta=stage.querySelector('#visualizeViewMeta');if(!meta){meta=document.createElement('div');meta.id='visualizeViewMeta';meta.className='visualize-view-meta';heading.insertAdjacentElement('afterend',meta)}
  const truth=providerTruth||adapter.providerTruth(),projectionFor=mode=>{const allowed=new Set(adapter.view(mode).representationIds());return adapter.representationNodes().filter(node=>allowed.has(node.id)).map(node=>({representationId:node.id,label:node.label,type:node.type,canonicalRef:node.canonicalRef,views:node.views}));},selectionText=()=>{const rows=selectedRecords(adapter);return rows.length?rows.map(row=>row.label||row.representationId).join(' · '):'No representation selected';};
  const canonicalControls=document.createElement('details');canonicalControls.dataset.visualizeCanonicalControls='true';canonicalControls.className='m0-domain-nav';canonicalControls.innerHTML=`<summary><span data-vz-canonical-i18n="heading"></span></summary><div class="m0-field-grid"><label><span data-vz-canonical-i18n="source"></span><select data-vz-canonical-source></select></label><label><span data-vz-canonical-i18n="title"></span><input data-vz-canonical-title dir="auto"></label><button class="btn" type="button" data-vz-canonical-edit data-vz-canonical-i18n="saveTitle"></button><button class="btn" type="button" data-vz-canonical-retry data-vz-canonical-i18n="retryTitle" disabled></button><label><span data-vz-canonical-i18n="target"></span><select data-vz-canonical-target></select></label><label><span data-vz-canonical-i18n="type"></span><select data-vz-canonical-type><option>RELATES_TO</option><option>DEPENDS_ON</option><option>CONTAINS</option></select></label><button class="btn" type="button" data-vz-canonical-link data-vz-canonical-i18n="createRelation"></button><label><span data-vz-canonical-i18n="existing"></span><select data-vz-canonical-relation></select></label><button class="btn" type="button" data-vz-canonical-update data-vz-canonical-i18n="updateRelation"></button><button class="btn" type="button" data-vz-canonical-delete data-vz-canonical-i18n="deleteRelation"></button></div><output data-vz-canonical-result aria-live="polite"></output>`;
  const renderCanonicalLocale=()=>{
    const ar=visLang()==='ar';
    const translations=ar?{heading:'المصادر والعلاقات الدلالية',source:'عنصر المصدر',title:'العنوان',saveTitle:'حفظ عنوان المصدر',retryTitle:'إعادة محاولة العنوان',target:'العنصر المقابل',type:'نوع العلاقة',createRelation:'إنشاء علاقة دلالية',existing:'العلاقة الحالية',updateRelation:'تعديل العلاقة',deleteRelation:'حذف العلاقة'}:{heading:'Canonical sources and relations',source:'Source object',title:'Title',saveTitle:'Save source title',retryTitle:'Retry pending title',target:'Target object',type:'Relation type',createRelation:'Create semantic relation',existing:'Existing relation',updateRelation:'Update relation',deleteRelation:'Delete relation'};
    canonicalControls.querySelectorAll             ('[data-vz-canonical-i18n]').forEach(el=>{const caption=translations[el.dataset.vzCanonicalI18n];if(caption)el.textContent=caption;});
    const discard=canonicalControls.querySelector                   ('[data-vz-canonical-discard]');if(discard)discard.textContent=ar?'تجاهل العنوان المعلق القديم':'Discard stale pending title';
  };

  const mapControls=document.createElement('section');mapControls.dataset.visualizeSavedMaps='true';mapControls.className='m0-domain-nav';mapControls.innerHTML='<label><span data-vz-map-label-text></span> <select data-vz-map-current></select></label><button class="btn" type="button" data-vz-map-create></button><button class="btn" type="button" data-vz-map-rename></button><button class="btn" type="button" data-vz-map-duplicate></button><button class="btn" type="button" data-vz-map-mirror></button><button class="btn" type="button" data-vz-map-delete></button><output aria-live="polite" data-vz-map-status></output>';
  let sourceRelationPin                                 =null;
  register(registry,'visualize.workspaceTools','Maps and sources / الخرائط والمصادر',(payload    ={})=>{
    const sourceRow=payload.sourceRelationId===undefined?null:adapter.canonicalProjection().relations.find(r=>String(r.id)===String(payload.sourceRelationId)&&String(r.revision)===String(payload.sourceRelationRevision));
    if(payload.sourceRelationId!==undefined&&(!sourceRow||adapter.providerTruth().relationMutation!=='AVAILABLE_BY_PROVIDER_CONTRACT'))return {ok:false,code:'SOURCE_RELATION_TARGET_CHANGED'};
    sourceRelationPin=sourceRow?{id:String(sourceRow.id),revision:String(sourceRow.revision)}:null;
    workspace.dialog(visLang()==='ar'?'الخرائط والمصادر':'Maps and sources','<div data-vz-tools-slot></div>',{safeOutside:true,onMount:(root            )=>{const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=visLang()==='ar'?'عضوية العروض':'View membership';button.onclick=()=>{workspace.closeMenu();registry.execute('visualize.manageMembership');};root.querySelector('[data-vz-tools-slot]').append(mapControls,button,canonicalControls);if(sourceRow){canonicalControls.open=true;fillCanonicalOptions();relationInput.value=String(sourceRow.id);sourceInput.value=String(sourceRow.sourceObjectId);targetInput.value=String(sourceRow.targetObjectId);canonicalControls.querySelector                   ('[data-vz-canonical-type]').value=sourceRow.type;canonicalOutput.textContent=visLang()==='ar'?'تحرير علاقة المصدر الأصلية؛ التغييرات تؤثر على المصدر.':'Edit the original source relationship; changes affect its source.';}}});
    return {ok:true,status:'VISUALIZE_TOOLS_OPENED',canonicalMutation:false};
  });
  const mapSelect=mapControls.querySelector                   ('[data-vz-map-current]'),mapStatus=mapControls.querySelector('[data-vz-map-status]');
  const toolbarMap=document.createElement('label');toolbarMap.className='visualize-map-toolbar';toolbarMap.innerHTML='<span data-vz-map-label></span><select data-vz-map-toolbar dir="auto"></select><button type="button" class="btn" data-vz-map-retry hidden></button>';
  const toolbarSelect=toolbarMap.querySelector                   ('[data-vz-map-toolbar]'),retryMap=toolbarMap.querySelector                   ('[data-vz-map-retry]');
  if(!document.querySelector('[data-vz-map-toolbar-style]')){const style=document.createElement('style');style.dataset.vzMapToolbarStyle='true';style.textContent='.foundation-toolbar-controls{flex:0 1 260px;min-inline-size:110px;max-inline-size:28%;}.visualize-map-toolbar{display:flex;align-items:center;gap:6px;min-inline-size:0;max-inline-size:100%;font-size:12px}.visualize-map-toolbar select{flex:1;min-inline-size:0;max-inline-size:200px;inline-size:170px;padding:5px 22px 5px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg1);color:var(--text);text-overflow:ellipsis}.visualize-map-toolbar select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.visualize-map-toolbar select option,.visualize-map-toolbar select optgroup,[data-vz-map-current] option{background:var(--bg1);color:var(--text)}.visualize-map-toolbar select,[data-vz-map-current]{color-scheme:dark}html[data-theme=light] .visualize-map-toolbar select,html[data-theme=light] [data-vz-map-current]{color-scheme:light}@media(max-width:840px){.foundation-toolbar-controls{max-inline-size:24%;flex-basis:150px}.visualize-map-toolbar{gap:4px}.visualize-map-toolbar select{inline-size:110px}.foundation-domain .btn{padding-inline:6px}}';document.head.append(style);}
  const renderMaps=()=>{
    const result=adapter.savedMapProjection(),ar=visLang()==='ar',busy=adapter.mapOperationPending,blocked=busy||!!adapter.mapReconciliation,unavailable=adapter.storageError;
    // Saved-map controls belong to the active locale; map titles remain user-owned data.
    const labels=ar?{current:'الخرائط المحفوظة',create:'خريطة فارغة',rename:'إعادة تسمية',duplicate:'نسخة مستقلة',mirror:'نسخة مرآة',remove:'حذف'}:{current:'Saved maps',create:'New empty',rename:'Rename',duplicate:'Copy as standalone',mirror:'Copy as mirror',remove:'Delete'};
    mapControls.querySelector             ('[data-vz-map-label-text]').textContent=labels.current;
    mapSelect.setAttribute('aria-label',labels.current);
    for(const [key,caption] of [['create',labels.create],['rename',labels.rename],['duplicate',labels.duplicate],['mirror',labels.mirror],['delete',labels.remove]]         ){const control=mapControls.querySelector                   (`[data-vz-map-${key}]`);control.textContent=caption;control.setAttribute('aria-label',caption);}

    toolbarMap.querySelector('[data-vz-map-label]').textContent=ar?'الخريطة':'Map';toolbarSelect.setAttribute('aria-label',ar?'الخريطة المحفوظة الحالية':'Current saved map');toolbarSelect.setAttribute('aria-busy',String(busy));toolbarMap.title=result.maps.find(m=>m.active)?.title||'';
    const titleCounts=new Map               ();
    for(const map of result.maps)titleCounts.set(map.title,(titleCounts.get(map.title)||0)+1);
    const options=result.maps.map(map=>({
      id:map.mapId,
      label:(map.mirrorOf?(ar?'مرآة · ':'Mirror · '):'')+map.title+(titleCounts.get(map.title)>1?' · '+map.mapId.slice(-8):'')
    }));
    const catalogKey=JSON.stringify(options);
    for(const select of [mapSelect,toolbarSelect]){
      if(select.dataset.catalog!==catalogKey){
        const fragment=select.ownerDocument.createDocumentFragment();
        for(const map of options){const option=select.ownerDocument.createElement('option');option.value=map.id;option.textContent=map.label;option.dir='auto';fragment.append(option);}
        select.replaceChildren(fragment);select.dataset.catalog=catalogKey;
      }
      select.value=result.activeMapId;select.disabled=blocked||!!unavailable||result.maps.length<2;
    }
    retryMap.hidden=!adapter.mapReconciliation;retryMap.disabled=busy;retryMap.textContent=ar?'تحقق':'Retry';retryMap.title=ar?'إعادة التحقق من نتيجة العملية الأصلية':'Read back the original map operation';
    if(unavailable)mapStatus.textContent=unavailable;
    mapControls.querySelectorAll                   ('button').forEach(button=>button.disabled=blocked||!!unavailable);stage.inert=blocked;renderCanonicalLocale();
  };
  const mapCommand=async(id,payload)=>{
    let receipt;try{const operation=registry.execute(id,payload);renderMaps();workspace.refreshToolbar();receipt=await operation;}catch(error){receipt={ok:false,code:String(error?.message||error)};}
    mapStatus.textContent=receipt?.status||receipt?.code||'VISUALIZE_MAP_UNCONFIRMED';renderMaps();workspace.refreshToolbar();if(receipt?.ok){render();workspace.status(visLang()==='ar'?'تم تأكيد الخريطة المحفوظة.':'Saved map confirmed.','info');}else workspace.status(visLang()==='ar'?'لم تتأكد العملية؛ ما زالت الخريطة الحالية وتعديلاتها محفوظة للعمل.':'Map operation is unconfirmed; the current map and its edits are retained.','error');return receipt;
  };
  const requestMapSwitch=(mapId       )=>{
    renderMaps();const origin=adapter.activeMapId;if(mapId===origin||!adapter.authoringAvailability().enabled||!adapter.savedMapProjection().maps.some(map=>map.mapId===mapId))return;
    const current=()=>adapter.activeMapId===origin&&adapter.authoringAvailability().enabled&&adapter.savedMapProjection().maps.some(map=>map.mapId===mapId)&&!adapter.hasUnsavedMapEdits();
    if(!adapter.hasUnsavedMapEdits())return mapCommand('visualize.map.switch',{mapId});
    const ar=visLang()==='ar';
    return workspace.unsavedDecision({message:ar?'احفظ تغييرات الخريطة أو تجاهلها أو ابق في الخريطة الحالية.':'Save the current map, discard its uncommitted edits, or stay in this map.',
      save:async()=>{const saved=await registry.execute('visualize.saveWorking');return saved?.ok===true&&saved.persisted===true&&saved.readback===true&&saved.currentStateMatches!==false&&saved.workingStateRetained!==true?saved:{...saved,ok:false,code:saved?.code||'VISUALIZE_SAVE_CURRENT_STATE_UNCONFIRMED'};},
      discard:async()=>{const owner=adapter.workingPersistenceBinding;if(adapter.activeMapId!==origin||!owner?.cancelWorking)return {ok:false,code:'VISUALIZE_DISCARD_UNAVAILABLE'};const intent=owner.captureDiscardIntent();return owner.cancelWorking(intent);},
      canLeave:current,leave:live=>live()&&current()?mapCommand('visualize.map.switch',{mapId}):{ok:false,code:'VISUALIZE_MAP_SWITCH_STALE'}});
  };
  mapSelect.onchange=()=>requestMapSwitch(mapSelect.value);toolbarSelect.onchange=()=>requestMapSwitch(toolbarSelect.value);retryMap.onclick=()=>mapCommand('visualize.map.reconcile',{});
  workspace.toolbarControl('visualize.savedMap',toolbarMap,renderMaps);
  mapControls.querySelector                   ('[data-vz-map-create]').onclick=()=>mapCommand('visualize.map.create',{title:(visLang()==='ar'?'خريطة ':'Map ')+(adapter.savedMapProjection().maps.length+1)});
  mapControls.querySelector                   ('[data-vz-map-rename]').onclick=()=>{const current=adapter.savedMapProjection().maps.find(m=>m.active),ar=visLang()==='ar';workspace.dialog(ar?'إعادة تسمية الخريطة':'Rename map',`<input data-vz-map-name dir="auto" aria-label="${ar?'اسم الخريطة':'Map title'}"><button type="button" class="btn" data-vz-map-submit>${ar?'حفظ':'Save'}</button>`,{onMount:(root            )=>{const input=root.querySelector                  ('[data-vz-map-name]');input.value=current?.title||'';root.querySelector                   ('[data-vz-map-submit]').onclick=async()=>{const result=await mapCommand('visualize.map.rename',{mapId:current?.mapId,title:input.value});if(result?.ok)workspace.closeDialog();};}});};
  mapControls.querySelector                   ('[data-vz-map-mirror]').onclick=()=>mapCommand('visualize.map.mirror',{mapId:mapSelect.value});
  mapControls.querySelector                   ('[data-vz-map-duplicate]').onclick=()=>mapCommand('visualize.map.duplicate',{mapId:mapSelect.value});
  mapControls.querySelector                   ('[data-vz-map-delete]').onclick=()=>mapCommand('visualize.map.delete',{mapId:mapSelect.value});
  renderMaps();
  const sourceInput=canonicalControls.querySelector                   ('[data-vz-canonical-source]'),targetInput=canonicalControls.querySelector                   ('[data-vz-canonical-target]'),relationInput=canonicalControls.querySelector                   ('[data-vz-canonical-relation]'),canonicalOutput=canonicalControls.querySelector('[data-vz-canonical-result]');
  const retrySource=canonicalControls.querySelector                   ('[data-vz-canonical-retry]');
  const discardSource=document.createElement('button');discardSource.type='button';discardSource.className='btn';discardSource.dataset.vzCanonicalDiscard='true';discardSource.textContent='Discard stale pending title / تجاهل العنوان المعلق القديم';discardSource.disabled=true;retrySource.after(discardSource);
  const refreshSourceRetry=()=>{const unavailable=!adapter.provider?.objectPendingState?.().some(intent=>intent.objectId===sourceInput.value);retrySource.disabled=unavailable;discardSource.disabled=unavailable;};
  sourceInput.addEventListener('change',refreshSourceRetry);
  const openSelectedRelationship=route=>{
    for(const command of ['spatial.selection.sourceEdge','spatial.selection.editEdge']){
      if(registry.availability(command).enabled)return registry.execute(command,{route});
    }
  };
  const fillCanonicalOptions=()=>{const projection=adapter.canonicalProjection(),ar=visLang()==='ar';for(const select of [sourceInput,targetInput]){const selected=select.value;select.innerHTML='<option value="">'+(ar?'اختر عنصرًا':'Select object')+'</option>'+projection.objects.map(row=>`<option value="${esc(row.objectId)}">${esc(row.title)} · ${esc(row.canonicalRef?.sourceDomain||'')}</option>`).join('');if(projection.objects.some(row=>row.objectId===selected))select.value=selected;}const selectedRelation=relationInput.value;relationInput.innerHTML='<option value="">'+(ar?'اختر علاقة':'Select relation')+'</option>'+projection.relations.map(row=>`<option value="${esc(row.id)}">${esc(row.type)} · ${esc(row.id)}</option>`).join('');if(projection.relations.some(row=>row.id===selectedRelation))relationInput.value=selectedRelation;};
  const canonicalOperations=new Map(),operationIdFor=intent=>{const key=JSON.stringify(intent);if(!canonicalOperations.has(key))canonicalOperations.set(key,crypto.randomUUID());return canonicalOperations.get(key);};
  const reportCanonical=async(work)=>{try{const receipt=await work();canonicalOutput.textContent=receipt?.ok&&!!receipt?.readback&&receipt?.currentStateMatches!==false&&receipt?.providerReceipt?.currentStateMatches!==false?(receipt.status||'CANONICAL_COMMITTED_AND_READ_BACK'):(receipt?.code||receipt?.status||'CANONICAL_UNCONFIRMED');if(receipt?.ok&&!!receipt?.readback&&receipt?.currentStateMatches!==false&&receipt?.providerReceipt?.currentStateMatches!==false){adapter.syncCanonicalProjection();fillCanonicalOptions();render();}return receipt;}catch(error){canonicalOutput.textContent=String(error?.message||error);return {ok:false};}finally{refreshSourceRetry();}};
  canonicalControls.querySelector                   ('[data-vz-canonical-edit]').onclick=()=>{const row=adapter.canonicalProjection().objects.find(row=>row.objectId===sourceInput.value);return reportCanonical(()=>registry.execute('visualize.edit',{objectId:sourceInput.value,patch:{title:canonicalControls.querySelector                  ('[data-vz-canonical-title]').value.trim()},context:{canonicalRef:row?.canonicalRef,expectedRevision:row?.revision,operationId:operationIdFor({kind:'title',objectId:sourceInput.value,revision:row?.revision,title:canonicalControls.querySelector                  ('[data-vz-canonical-title]').value.trim()}),workingRevision:0}}));};
  retrySource.onclick=async()=>{const pending=adapter.provider?.objectPendingState?.().find(intent=>intent.objectId===sourceInput.value);if(!pending)return;retrySource.disabled=true;try{return await reportCanonical(()=>registry.execute('visualize.retrySource',{operationId:pending.operationId}));}finally{refreshSourceRetry();}};
  discardSource.onclick=async()=>{const pending=adapter.provider?.objectPendingState?.().find(intent=>intent.objectId===sourceInput.value);if(!pending)return;const input=canonicalControls.querySelector                  ('[data-vz-canonical-title]'),before=input.value;discardSource.disabled=true;try{const receipt    =await reportCanonical(()=>registry.execute('visualize.discardStaleSource',{operationId:pending.operationId}));if(receipt?.ok&&typeof receipt.discardedInputTitle==='string'&&input.value===before)input.value=receipt.discardedInputTitle;return receipt;}finally{refreshSourceRetry();}};
  canonicalOutput.setAttribute('id','visualize-canonical-result');retrySource.setAttribute('aria-describedby','visualize-canonical-result');
  const relationPayload=(action='CREATE')=>{const old=adapter.canonicalProjection().relations.find(row=>row.id===relationInput.value);if(sourceRelationPin&&(action!=='UPDATE'||!old||String(old.id)!==sourceRelationPin.id||String(old.revision)!==sourceRelationPin.revision))throw Error('SOURCE_RELATION_TARGET_CHANGED');return {sourceObjectId:sourceInput.value,targetObjectId:targetInput.value,type:canonicalControls.querySelector                   ('[data-vz-canonical-type]').value,context:{action,relationId:action==='CREATE'?undefined:old?.id,expectedRevision:action==='CREATE'?0:old?.revision,operationId:(adapter.provider.pendingState?.().find(i=>i.action===action&&i.expectedRevision===(action==='CREATE'?0:old?.revision)&&i.relationId===(action==='CREATE'?'relation:'+i.operationId:old?.id)&&i.sourceRef&&JSON.stringify([i.sourceRef.sourceDomain,i.sourceRef.objectId])===sourceInput.value&&i.targetRef&&JSON.stringify([i.targetRef.sourceDomain,i.targetRef.objectId])===targetInput.value&&i.type===canonicalControls.querySelector                   ('[data-vz-canonical-type]').value)?.operationId||crypto.randomUUID())}};};
  canonicalControls.querySelector                   ('[data-vz-canonical-link]').onclick=()=>reportCanonical(()=>registry.execute('visualize.link',relationPayload()));
  canonicalControls.querySelector                   ('[data-vz-canonical-update]').onclick=()=>reportCanonical(()=>registry.execute('visualize.link',relationPayload('UPDATE')));
  canonicalControls.querySelector                   ('[data-vz-canonical-delete]').onclick=()=>{const row=adapter.canonicalProjection().relations.find(row=>row.id===relationInput.value);if(sourceRelationPin&&(!row||String(row.id)!==sourceRelationPin.id||String(row.revision)!==sourceRelationPin.revision)){canonicalOutput.textContent='SOURCE_RELATION_TARGET_CHANGED';return {ok:false,code:'SOURCE_RELATION_TARGET_CHANGED'};}return reportCanonical(()=>adapter.provider.deleteRelation({relationId:row?.id,expectedRevision:row?.revision,operationId:(adapter.provider.pendingState?.().find(i=>i.action==='DELETE'&&i.relationId===row?.id&&i.expectedRevision===row?.revision)?.operationId||crypto.randomUUID())}));};
  fillCanonicalOptions();
  refreshSourceRetry();
  let treeAuthoring    =null;
  const commandPayload=()=>binding.context({representationIds:[...adapter.model.selection],primaryRepresentationId:adapter.selectionTruth(binding.activeView()).primaryRepresentationId,width:spatialView.lastViewport?.width||spatialView.svg?.clientWidth||0,height:spatialView.lastViewport?.height||spatialView.svg?.clientHeight||0,action:'fit'});
  const governedViewNav=heading.querySelector('.vis-switcher'),topHost=document.querySelector('#toolbar,.toolbar');if(governedViewNav&&topHost)topHost.append(governedViewNav);
  let metaMarkup='';
  const renderMeta=()=>{const truth=adapter.providerTruth(),mode=binding.activeView(),hierarchy=mode==='TREE'?adapter.hierarchyProjection():null,objects=rightRelations(mode).objectCount,relations=rightRelations(mode).count,kernel=mode==='PATH'?orderedPathView?.model.selectionKernel:adapter.model.selectionKernel,selected=kernel?.selectedRefs().length??adapter.model.selection.size;const markup=`<span class="vis-stripview">${esc(T('views.'+mode))}</span><span class="vis-stripdesc">${esc(T('viewDesc.'+mode))}</span><span class="vis-chip">${esc(T('metaSelection'))}&nbsp;<b>${selected?selected:esc(T('metaNone'))}</b></span><span class="vis-chip"><b>${objects}</b>&nbsp;${esc(T('metaObjects'))}</span><span class="vis-chip"><b>${relations}</b>&nbsp;${esc(T('metaRelations'))}</span>${mode==='TREE'&&!hierarchy.ok?`<span class="vis-chip" data-tone="warn"><span class="vis-dot"></span>${esc(T('hierarchyUnavailable'))}</span>`:''}`;if(metaMarkup!==markup){metaMarkup=markup;meta.innerHTML=markup;}const chip=heading.querySelector('[data-vis-truth]');if(chip&&chip.textContent!==`${truth.authority} · canonical:${truth.canonical}`)chip.textContent=`${truth.authority} · canonical:${truth.canonical}`;};
  let rightRelationIndex                                                                                                  =null;
  const rightRelations=(mode       )=>{
    if(rightRelationIndex?.mode===mode)return rightRelationIndex;
    const byNode=new Map              (),edges=adapter.relationProjection(mode);
    const add=(id,edge)=>{const related=byNode.get(id);if(related)related.push(edge);else byNode.set(id,[edge]);};
    for(const edge of edges){add(edge.source,edge);if(edge.source!==edge.target)add(edge.target,edge);}
    return rightRelationIndex={mode,count:edges.length,objectCount:adapter.view(mode).representationIds().length,nodes:new Map(adapter.representationNodes().map(node=>[node.id,node])),byNode};
  };
  const selectionPanelHTML=()=>{const mode=binding.activeView(),view=adapter.view(mode).descriptor(),selection=adapter.selectionTruth(mode),rows=selectedRecords(adapter),primary=rows.find(row=>row.representationId===selection.primaryRepresentationId)||rows[0]||null,relations=rightRelations(mode);const edges=primary?relations.byNode.get(primary.representationId)||[]:[],peerNodes=relations.nodes;const relList=edges.length?`<div class="vis-rellist">${edges.map(edge=>{const outgoing=String(edge.source)===primary.representationId,peerId=String(outgoing?edge.target:edge.source),peer=peerNodes?.get(peerId),label=String(peer?.label||peerId);return `<div class="vis-relrow" data-kind="${esc(edge.kind||edge.type||'')}"><span class="vis-reldir" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12"><circle cx="3" cy="4" r="1.8" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="9" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.4 5.1 7.6 6.9" stroke="currentColor" stroke-width="1.3"/></svg></span><span class="vis-relbody"><span dir="auto">${esc(T(outgoing?'outgoing':'incoming'))}: ${esc(label)}</span><small>${bdi(edge.type||edge.kind||'relation')}</small></span></div>`}).join('')}</div>`:`<div class="vis-emptystate"><span>${esc(T('noRelations'))}</span></div>`;const rel=edges.length;const body=primary?`<div class="vis-seltitle"><strong dir="auto">${esc(primary.label||primary.representationId)}</strong><span class="vis-selid"><span class="vis-chip" data-tone="accent">${esc(visKindLabel(visKindOf(primary)))}</span><span class="vis-chip"><bdi>${esc(primary.canonicalRef?.objectId||primary.representationId)}</bdi></span><span class="vis-chip"><b>${rel}</b>&nbsp;${esc(T('metaRelations'))}</span></span></div><div><p class="vis-sectitle">${esc(T('rightRelations'))}</p>${relList}</div><div><p class="vis-sectitle">${esc(T('rightObject'))}</p><dl class="vis-dl"><div><dt>${esc(T('fieldDomain'))}</dt><dd>${bdi(visDomainKey(primary))}</dd></div><div><dt>${esc(T('fieldVersion'))}</dt><dd>${bdi(primary.canonicalRef?.sourceVersion||'—')}</dd></div><div><dt>${esc(T('fieldCanvas'))}</dt><dd>${bdi(`x=${primary.x} · y=${primary.y}`)}</dd></div><div><dt>${esc(T('fieldViews'))}</dt><dd>${(primary.views||[]).map(v=>bdi(v)).join(' · ')||'—'}</dd></div><div><dt>${esc(T('fieldIdentifier'))}</dt><dd>${bdi(primary.representationId)}</dd></div><div><dt>${esc(T('fieldDigest'))}</dt><dd>${bdi(String(primary.canonicalRef?.sourceSha256||'—').slice(0,16))}…</dd></div></dl></div>`:`<div class="vis-emptystate"><strong>${esc(T('noSelection'))}</strong><span>${esc(T('selectHint'))}</span></div><div class="vis-stats"><div class="vis-stat"><b>${relations.objectCount}</b><span>${esc(T('statObjects'))}</span></div><div class="vis-stat"><b>${relations.count}</b><span>${esc(T('statRelations'))}</span></div><div class="vis-stat"><b>${selection.selectedIds?.length||0}</b><span>${esc(T('metaSelection'))}</span></div></div>`;return `<section class="visualize-selection" aria-label="${esc(T('rightTitle'))}"><header><span class="vis-selicon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="7" cy="7" r="1.8" fill="currentColor"/><path d="M7 .8v2.4M7 10.8v2.4M.8 7h2.4M10.8 7h2.4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg></span><h2>${esc(T('rightTitle'))}</h2><span class="vis-badge">${bdi(mode)}</span></header><div class="vis-selbody">${body}</div></section>`;};
  const renderRightSelection=()=>{
    workspace.setRegionLabel?.('RIGHT',T('rightTitle'));
    const host=workspace.regionHosts?.get?.('RIGHT');
    host?.querySelectorAll('.visualize-selection,.visualize-representation-actions').forEach(node=>node.remove());
    if(contextInspector){contextInspector.setPolicy({density:'compact',showRevision:false});refreshContext?.();}
    if(host)host.dataset.visualizeSelectionCardinality=String(adapter.selectionTruth(binding.activeView()).selectedIds.length);
  };
  const fallbackRight=()=>{workspace.region('RIGHT',{html:`<section class="visualize-context">${selectionPanelHTML()}</section>`,label:T('rightTitle')});};
  // Existing semantic commands live in the shared toolbar; framing uses the
  // same view owner as the former CENTER ribbon, with discoverable command IDs.
  const frameView=(selected        )=>{const mode=binding.activeView();if(mode==='TREE'){const id=[...adapter.model.selection][0],row=id&&body.querySelector             (`[data-visualize-select="${CSS.escape(id)}"]`);if(selected&&row)row.scrollIntoView({block:'nearest'});else body.scrollTo({top:0});}else{const target=mode==='PATH'?orderedPathView:spatialView;if(selected)target?.frame([...adapter.model.selection]);else target?.fit();}return {ok:true,mode,selected};};
  register(registry,'visualize.frameSelection','Focus selection / توسيط التحديد',()=>frameView(true));
  register(registry,'visualize.frameAll','Fit all / ملاءمة الكل',()=>frameView(false));
  const renderRightActions=()=>{heading.hidden=true;};
  const openProjectionContext=(event,button)=>{
    if(!button){if(binding.activeView()==='TREE'){event.preventDefault();event.stopPropagation();if(!event.target?.closest?.('[data-vis-row],button,input,textarea,select,a,[contenteditable=true]')){registry.execute('visualize.select',{representationIds:[],action:'replace',route:'tree-background-context'});refreshSelection();body.focus({preventScroll:true});}workspace.menu(['visualize.tree.addRoot','visualize.pasteSelection','visualize.undoPresentation','visualize.redoPresentation','visualize.saveWorking'],event.clientX,event.clientY,{contextProvider:commandPayload});}return;}
    event.preventDefault();event.stopPropagation();
    const id=button.dataset.visualizeSelect;
    if(!adapter.model.selection.has(id))registry.execute('visualize.select',{representationIds:[id],action:'replace',route:'context-target'});
    refreshSelection();button=body.querySelector(`[data-visualize-select="${CSS.escape(id)}"]`)||button;button.focus();
    const rect=button.getBoundingClientRect(),keyboard=event.type==='keydown';
    workspace.menu([...(binding.activeView()==='TREE'?['visualize.tree.addChild','visualize.tree.addSibling','visualize.tree.chooseParent','visualize.treeRoot']:[]),'visualize.copySelection','visualize.cutSelection','visualize.pasteSelection','visualize.editWorking','spatial.selection.connect','visualize.duplicateRepresentation','visualize.removeSelection','visualize.manageMembership','visualize.undoPresentation','visualize.redoPresentation','visualize.saveWorking','foundation.note'],keyboard?rect.left:event.clientX,keyboard?rect.bottom:event.clientY,{contextProvider:commandPayload,invoker:button});
  };
  let treeRangeAnchorId=null;
  let treePointerBinding    =null;
  const bindSelectionHost=host=>{if(!host)return;
    host.oncontextmenu=event=>openProjectionContext(event,event.target?.closest?.('[data-visualize-select]'));
    if(!host.__visualizeContextKeyBound){host.addEventListener('keydown',event=>{if(!event.isComposing&&((event.key==='F10'&&event.shiftKey)||event.key==='ContextMenu'))openProjectionContext(event,event.target?.closest?.('[data-visualize-select]'));});host.__visualizeContextKeyBound=true;}
    if(host===body)host.dataset.spatialSelectionOwner=adapter.model.selectionKernel.ownerId;
    let dragIdentity    =null,dropSlot    =null;
    const clearDrop=()=>{host.querySelectorAll('[data-vz-drop-slot]').forEach(row=>{row.removeAttribute('data-vz-drop-slot');row.style.removeProperty('outline');});document.querySelector('[data-vz-drop-preview]')?.remove();dropSlot=null;};
    host.ondragstart=event=>{const row=(event.target           )?.closest             ('[data-visualize-select]');if(binding.activeView()==='TREE'){event.preventDefault();return;}if(!row||!event.dataTransfer)return;dragIdentity={id:row.dataset.visualizeSelect,map:adapter.activeMapId,history:adapter.presentationHistory().history.length};event.dataTransfer.setData('application/x-cep-visualize-representation',row.dataset.visualizeSelect);event.dataTransfer.effectAllowed='move';};
    host.ondragend=()=>{clearDrop();dragIdentity=null;};
    host.ondragover=event=>{
      const row=(event.target           )?.closest             ('[data-visualize-select]'),mode=binding.activeView();if(!dragIdentity||!row||mode!=='PATH')return;
      event.preventDefault();clearDrop();const targetId=row.dataset.visualizeSelect;if(targetId===dragIdentity.id)return;
      const box=row.getBoundingClientRect(),ratio=(event.clientY-box.top)/Math.max(1,box.height),node=adapter.representationNodes().find(n=>n.id===targetId);if(!node)return;
      const slot=ratio<.2?'BEFORE':ratio>.8?'AFTER':ratio<.5?'AS_FIRST_CHILD':'AS_LAST_CHILD';
      const parent=mode==='PATH'?null:['BEFORE','AFTER'].includes(slot)?node.presentationState?.localTreeParentId||null:targetId;
      const siblings=adapter.representationNodes().filter(n=>n.id!==dragIdentity.id&&String(n.presentationState?.localTreeParentId||'')===String(parent||'')),index=slot==='BEFORE'?siblings.findIndex(n=>n.id===targetId):slot==='AFTER'?siblings.findIndex(n=>n.id===targetId)+1:slot==='AS_FIRST_CHILD'?0:siblings.length;
      dropSlot={targetId,slot,parent,index};row.dataset.vzDropSlot=slot;row.style.outline='2px solid var(--accent)';
      const preview=document.createElement('output');preview.dataset.vzDropPreview='true';preview.role='status';preview.textContent=(visLang()==='ar'?'إفلات: ':'Drop: ')+slot+' · '+(node.label||targetId)+' · '+index;preview.style.cssText='position:fixed;pointer-events:none;z-index:10000;background:var(--bg1);color:var(--text);padding:6px;border:1px solid var(--accent);max-width:80vw';preview.style.left=Math.max(8,Math.min(innerWidth-240,event.clientX+12))+'px';preview.style.top=Math.max(8,Math.min(innerHeight-50,event.clientY+12))+'px';document.body.append(preview);
      const viewport=host.getBoundingClientRect();if(event.clientY<viewport.top+24)host.scrollBy(0,-12);else if(event.clientY>viewport.bottom-24)host.scrollBy(0,12);
    };
    host.ondrop=event=>{
      const id=event.dataTransfer?.getData('application/x-cep-visualize-representation'),slot=dropSlot,identity=dragIdentity,mode=binding.activeView();event.preventDefault();clearDrop();dragIdentity=null;
      if(!id||!slot||id!==identity?.id||identity.map!==adapter.activeMapId||identity.history!==adapter.presentationHistory().history.length)return;
      const payload=mode==='TREE'?{representationId:id,parentRepresentationId:slot.parent,insertionIndex:slot.index,route:'tree-pointer-'+slot.slot}:{representationId:id,beforeRepresentationId:slot.targetId,route:'path-pointer-'+slot.slot};
      Promise.resolve(registry.execute(mode==='TREE'?'visualize.treeReparentWorking':'visualize.pathMoveStep',payload)).then(result=>{if(result?.ok===false)workspace.status(result.code,'info');}).catch(error=>workspace.status(error.message,'error'));
    };
    host.onclick=event=>{
      const toggle=event.target?.closest?.('[data-vis-toggle]');
      if(toggle){event.preventDefault();const id=toggle.dataset.visToggle;if(!id)return;if(collapsedGroups.has(id))collapsedGroups.delete(id);else collapsedGroups.add(id);renderTree();body.querySelector             (`[data-vis-row="${CSS.escape(id)}"]`)?.focus();return;}
      const actionButton=event.target?.closest?.('[data-vz-work-action]');
      if(actionButton){event.preventDefault();const selected=[...adapter.model.selection],work=actionButton.dataset.vzWorkAction;let result;if(work==='tree-root')result=registry.execute('visualize.treeReparentWorking',{representationId:selected[0],parentRepresentationId:null,route:'tree-control'});else if(work==='tree-parent')result=registry.execute('visualize.treeReparentWorking',{representationId:selected[0],parentRepresentationId:selected[1],route:'tree-control'});else if(work==='path-up'||work==='path-down')result=registry.execute('visualize.pathMoveStep',{representationId:selected[0],representationIds:selected,direction:work==='path-up'?'up':'down',route:'path-control'});else return;workspace.status?.(result.ok?result.status:result.code);if(result.ok&&result.status!=='NO_CHANGE')render();return;}
      const button=event.target?.closest?.('[data-visualize-select]');
      if(!button){if(binding.activeView()==='TREE'&&event.button===0&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&!event.target?.closest?.('[data-vis-row],button,input,textarea,select,a,[contenteditable=true]')){registry.execute('visualize.select',{representationIds:[],action:'replace',route:'tree-background-click'});body.focus({preventScroll:true});}return;}
      event.preventDefault();
      const id=button.dataset.visualizeSelect,mode=binding.activeView(),toggleModifier=event.ctrlKey||event.metaKey;
      let action=toggleModifier?'toggle':'replace',representationIds=[id];
      if(mode==='TREE'&&event.shiftKey){
        const visible=treeLogicalRows.map(item=>String(item.node.representationId||item.node.id)).filter(id=>treeSelectableIds.has(id)),anchor=visible.indexOf(treeRangeAnchorId),target=visible.indexOf(id);
        if(anchor>=0&&target>=0){representationIds=visible.slice(Math.min(anchor,target),Math.max(anchor,target)+1);if(representationIds.at(-1)!==id)representationIds.reverse();action=toggleModifier?'add':'replace';}
      }
      if(mode==='TREE'&&!event.shiftKey)treeRangeAnchorId=id;
      registry.execute('visualize.select',{representationIds,action,route:`${mode.toLowerCase()}-projection`});
    };
  };
  const collapsedSourceGroups=new Set        ();
  let leftContentKey='',leftContextStamp='',leftContentDirty=true;
  let leftWindows      =[];let treeWindow    =null;let treeLogicalRows      =[];let treeSelectableIds=new Set        ();
  const renderLeft=()=>{const mode=binding.activeView(),stamp=JSON.stringify([mode,visLang(),workspace.preferences.values().scale]);if(!leftContentDirty&&leftContextStamp===stamp&&workspace.regionHosts?.get?.('LEFT')?.querySelector('.visualize-object-list'))return;leftContentDirty=false;leftContextStamp=stamp;const rows=projectionFor(mode),nextKey=JSON.stringify([visLang(),mode,rows.map(row=>[row.representationId,row.label,row.canonicalRef,row.type]),adapter.model.edges.map(edge=>[edge.id,edge.source,edge.target])]);if(leftContentKey===nextKey&&workspace.regionHosts?.get?.('LEFT')?.querySelector('.visualize-object-list'))return;leftContentKey=nextKey;const selection=selectedSet(adapter),relCounts=visRelationCounts(adapter),groups=new Map();for(const row of rows){const key=groupKey(row);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row)}const totalRel=rightRelations(mode).count;const structure=[...groups].map(([key,items])=>{const memberIds=new Set(items.map(row=>row.representationId));let groupRel=0;for(const id of memberIds)groupRel+=relCounts.get(id)?.out||0;return `<details data-vis-source-group="${esc(key)}" ${collapsedSourceGroups.has(key)?'':'open'}><summary class="vis-domainrow" aria-expanded="${!collapsedSourceGroups.has(key)}"><span class="vis-dtoken">${bdi(key)}</span><span class="vis-dlabel">${items.length}&nbsp;${esc(T('metaObjects'))} · ${groupRel}&nbsp;${esc(T('metaRelations'))}</span></summary><div data-vis-group-window="${esc(key)}"></div></details>`}).join('');const previousLeft=workspace.regionHosts?.get?.('LEFT'),activeEl=document.activeElement,restoreId=previousLeft&&activeEl&&previousLeft.contains(activeEl)?(activeEl instanceof HTMLElement ? activeEl.dataset.visualizeSelect||activeEl.dataset.visToggle : null):null;const host=workspace.region('LEFT',{html:`<section class="visualize-left" aria-label="${esc(T('leftTitle'))}"><div class="vis-card"><header><h3>${esc(T('scopeTitle'))}</h3><span class="vis-badge">${visLang()==='ar'?'محلي':'Local'}</span></header><div class="vis-scope"><div class="vis-scopetop"><span class="vis-scopeicon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16"><circle cx="4" cy="4" r="2.4" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="6.5" r="2.1" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="6.5" cy="12" r="2.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6 5.2 10.2 6M5.4 6.2 6.4 9.7M10.8 8.3 8.2 10.6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg></span><span class="vis-scopename"><strong>${visLang()==='ar'?'مخطط عمل محلي':'Local working graph'}</strong><small>${visLang()==='ar'?'تمثيلات للمصادر في مساحة عملك':'Source representations in your workspace'}</small></span></div><div class="vis-stats"><div class="vis-stat"><b>${rows.length}</b><span>${esc(T('statObjects'))}</span></div><div class="vis-stat"><b>${totalRel}</b><span>${esc(T('statRelations'))}</span></div><div class="vis-stat"><b>${groups.size}</b><span>${esc(T('statDomains'))}</span></div></div></div></div><div class="vis-card"><header><h3>${esc(T('objectsTitle'))}</h3><span class="vis-badge">${rows.length}</span></header><div class="vis-objectlist visualize-object-list">${structure||`<div class="vis-emptystate"><strong>${esc(T('noSelection'))}</strong><span>${esc(T('selectHint'))}</span></div>`}</div></div></section>`,label:T('leftTitle')});bindSelectionHost(host);leftWindows.forEach(window=>window.dispose());leftWindows=[];for(const [key,items] of groups){const target=host.querySelector             ('[data-vis-group-window="'+CSS.escape(key)+'"]');leftWindows.push(mountCollectionViewport({host:target,rows:items,rowId:(row    )=>row.representationId,rowHeight:50*(Number(workspace.preferences.values().scale)||1),scrollRoot:host.closest             ('.pbody')||host,onRender:()=>updateSelectionStyles(),renderRow:(row    )=>{const id=row.representationId,count=relCounts.get(id),rel=count?count.in+count.out:0;return `<button type="button" class="vis-objectrow" data-visualize-select="${esc(id)}" aria-pressed="${adapter.model.selection.has(id)}" title="${esc(row.label||id)}"><span class="vis-orow"><span>${esc(row.label||id)}</span><span class="vis-rel" data-zero="${rel===0}">${rel}</span></span><small>${esc(row.canonicalRef?.objectId||id)}</small></button>`;}}));}host.onkeydown=event=>{const button=(event.target           )?.closest             ('[data-visualize-select]'),ids=rows.map(row=>row.representationId),index=ids.indexOf(button?.dataset.visualizeSelect);if(index<0||!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?ids.length-1:event.key==='ArrowUp'?Math.max(0,index-1):Math.min(ids.length-1,index+1);leftWindows.some(window=>window.focus(ids[next]));};host.querySelectorAll                    ('[data-vis-source-group]').forEach(group=>group.addEventListener('toggle',()=>{group.querySelector('summary').setAttribute('aria-expanded',String(group.open));if(group.open)collapsedSourceGroups.delete(group.dataset.visSourceGroup);else collapsedSourceGroups.add(group.dataset.visSourceGroup);}));if(restoreId&&host)host.querySelector             (`[data-visualize-select="${CSS.escape(restoreId)}"]`)?.focus();};
  const collapsedGroups=new Set();
  const KIND_ICON=Object.freeze({
    domain:'<svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 3.6h3.2l1 1.4h6.8v6.4H1.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M1.5 6.4h11.5" stroke="currentColor" stroke-width="1.1"/></svg>',
    ku:'<svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true"><rect x="2.6" y="1.8" width="7.4" height="10.4" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.8 4.8h4M4.8 7.2h4M4.8 9.6h2.6" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>',
    representation:'<svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="7" cy="7" r="1.6" fill="currentColor"/></svg>',
    chevron:'<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.4 3.6 5 6.4l2.6-2.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  });
  const visKindOf=node=>{const id=String(node?.canonicalRef?.objectId||node?.representationId||node?.id||''),raw=String(node?.kind||node?.type||'');if(raw==='domain'||node?.__group)return 'domain';if(/^KU[-_]/i.test(id)||/^ku$/i.test(raw))return 'ku';return raw||'representation'};
  const visKindLabel=kind=>({domain:['Domain','مجال'],ku:['Knowledge unit','وحدة معرفة'],representation:['Representation','تمثيل']}[kind]||[kind,kind])[visLang()==='ar'?1:0];
  const visRelOf=(relCounts,id)=>{const c=relCounts.get(id);return c?c.in+c.out:0};
  const visRowMarkup=(node,level,selection,relCounts)=>{
    const id=String(node?.representationId||node?.id||''),label=String(node?.label||node?.title||id),kind=visKindOf(node),isGroup=Boolean(node?.__group),kids=Array.isArray(node?.children)?node.children:[],selectable=!isGroup&&treeSelectableIds.has(id),selected=selectable&&selection.has(id),rel=isGroup?Number(node?.__rel||0):visRelOf(relCounts,id),objectId=isGroup?'—':String(node?.canonicalRef?.objectId||node?.objectId||id),collapsed=kids.length?collapsedGroups.has(id):false;
    const controls=`<span class="vis-exp" aria-hidden="true" data-vis-toggle="${esc(id)}" data-collapsed="${collapsed}">${KIND_ICON.chevron}</span>`;
    const attrs=selectable?`draggable="false" data-visualize-select="${esc(id)}" aria-pressed="${selected}"`:`data-vis-toggle="${esc(id)}" aria-expanded="${!collapsed}" aria-disabled="false"`;
    return `<button type="button" class="visualize-tree-row" role="treeitem" aria-selected="${selected}" ${kids.length?`aria-expanded="${!collapsed}"`:""} ${attrs} aria-level="${level}" data-vis-row="${esc(id)}" data-vis-kind="${esc(kind)}">${kids.length?controls:`<span class="vis-exp" aria-hidden="true"></span>`}<span class="vis-label"><span class="vis-li" aria-hidden="true">${KIND_ICON[kind]||KIND_ICON.representation}</span><span class="vis-lt" dir="auto">${esc(label)}${isGroup?`<small>&nbsp;·&nbsp;${kids.length}</small>`:''}</span></span><span class="vis-cell">${esc(visKindLabel(kind))}</span><span class="vis-cell"><span class="vis-rel" data-zero="${rel===0}" title="${rel} ${esc(T('metaRelations'))}"><svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><circle cx="3" cy="4" r="1.7" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="9" cy="8" r="1.7" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4.4 5.1 7.6 6.9" stroke="currentColor" stroke-width="1.2"/></svg>${rel}</span></span><span class="vis-cell vis-mono">${isGroup?'—':bdi(objectId)}</span></button>`;
  };
  const visBranchMarkup=(node,level,selection,relCounts,pos=1,setSize=1)=>{
    const kids=Array.isArray(node?.children)?node.children:[],collapsed=kids.length?collapsedGroups.has(String(node?.representationId||node?.id||'')):false;
    return outlineHierarchyMarkup(visRowMarkup(node,level,selection,relCounts).replace('aria-level="'+level+'"','aria-level="'+level+'" aria-posinset="'+pos+'" aria-setsize="'+setSize+'"'),kids.map((child,index)=>visBranchMarkup(child,level+1,selection,relCounts,index+1,kids.length)).join(''),{level,pos,setSize,expanded:!collapsed});
  };
  const visTreeKeydown=event=>{if(treeWindow){const row=event.target?.closest?.('.visualize-tree-row'),id=row?.dataset.visRow,index=treeLogicalRows.findIndex(item=>String(item.node.representationId||item.node.id)===id);if(index>=0){const item=treeLogicalRows[index],kids=item.node.children||[],expanded=!collapsedGroups.has(id),forward=visDir()==='rtl'?'ArrowLeft':'ArrowRight',backward=visDir()==='rtl'?'ArrowRight':'ArrowLeft';let target=null;if(event.key==='Home')target=treeLogicalRows[0];else if(event.key==='End')target=treeLogicalRows.at(-1);else if(event.key==='ArrowDown')target=treeLogicalRows[Math.min(index+1,treeLogicalRows.length-1)];else if(event.key==='ArrowUp')target=treeLogicalRows[Math.max(0,index-1)];else if(event.key===forward&&kids.length){if(!expanded){event.preventDefault();collapsedGroups.delete(id);renderTree();treeWindow?.focus(id);return;}target=treeLogicalRows[index+1];}else if(event.key===backward){if(kids.length&&expanded){event.preventDefault();collapsedGroups.add(id);renderTree();treeWindow?.focus(id);return;}target=treeLogicalRows.find(row=>String(row.node.representationId||row.node.id)===item.parentId);}if(target){event.preventDefault();treeWindow.focus(String(target.node.representationId||target.node.id));return;}}}if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;const row=event.target?.closest?.('.visualize-tree-row');if(!row)return;const all=[...body.querySelectorAll('.visualize-tree-row')].filter(el=>!el.closest('[hidden]')),index=all.indexOf(row);if(index<0)return;const toggle=row.querySelector('[data-vis-toggle]'),expanded=toggle?(row.getAttribute('aria-expanded')==='true'):null;const hop=next=>{if(next){event.preventDefault();next.focus()}};if(event.key==='ArrowDown')return hop(all[index+1]);if(event.key==='ArrowUp')return hop(all[index-1]);if(event.key==='Home')return hop(all[0]);if(event.key==='End')return hop(all.at(-1));if(!toggle){if(event.key===(visDir()==='rtl'?'ArrowRight':'ArrowLeft'))hop(row.closest('.treebranch')?.parentElement?.closest('.treebranch')?.querySelector(':scope > .tree-row-frame > .visualize-tree-row'));return;}if(event.key===(visDir()==='rtl'?'ArrowLeft':'ArrowRight')){event.preventDefault();if(expanded===false)toggle.click();else hop(all[index+1]);return}if(event.key===(visDir()==='rtl'?'ArrowRight':'ArrowLeft')){event.preventDefault();if(expanded===true)toggle.click();else{const parent=row.closest('.treebranch')?.parentElement?.closest('.treebranch')?.querySelector(':scope > .tree-row-frame > .visualize-tree-row');hop(parent)}}};
  const renderTree=()=>{body.tabIndex=0;mountOutlineAncestry(document);const rows=projectionFor('TREE'),selection=selectedSet(adapter),hierarchy=adapter.hierarchyProjection(),relCounts=visRelationCounts(adapter),groups=new Map();for(const row of rows){const key=groupKey(row);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row)}const working=adapter.workingHierarchyProjection();treeSelectableIds=new Set(rows.map(row=>row.representationId));treeWindow?.dispose();treeWindow=null;const roots=working.ok&&'nodes' in working&&Array.isArray(working.nodes)?working.nodes:hierarchy.ok?adapter.treePresentationProjection(hierarchy.nodes):[...groups].map(([key,items])=>({id:'domain-'+key,kind:'domain',label:key,__group:true,children:items.map(row=>({...row,id:row.representationId}))}));treeLogicalRows=[];const stack=roots.map((node,index)=>({node,level:1,pos:index+1,setSize:roots.length,parentId:null})).reverse();while(stack.length){const item=stack.pop();treeLogicalRows.push(item);const id=String(item.node.representationId||item.node.id);if(!collapsedGroups.has(id)){const children=item.node.children||[];for(let i=children.length-1;i>=0;i--)stack.push({node:children[i],level:item.level+1,pos:i+1,setSize:children.length,parentId:id});}}const virtualTree=treeLogicalRows.length>160;const branchMarkup=virtualTree?'':roots.map((node,index)=>visBranchMarkup(node,1,selection,relCounts,index+1,roots.length)).join('');const totalRel=rightRelations('TREE').count;body.innerHTML=`<section class="visualize-tree" data-visualize-projection="TREE" ${hierarchy.ok?'data-tree-hierarchy-status="AVAILABLE"':'data-tree-hierarchy-status="UNAVAILABLE_NOT_OBSERVED"'}><div class="vis-panel"><div class="vis-panelhead"><span class="vis-phicon" aria-hidden="true">${KIND_ICON.domain}</span><h3>${esc(hierarchy.ok?T('treeTitle'):T('auxTitle'))}</h3><div class="vis-phmeta"><span class="vis-chip"><b>${rows.length}</b>&nbsp;${esc(T('metaObjects'))}</span><span class="vis-chip"><b>${totalRel}</b>&nbsp;${esc(T('metaRelations'))}</span><span class="vis-chip" data-tone="accent"><span class="vis-dot"></span>${esc(T('views.TREE'))}</span></div></div>${working.ok?'<span class="vis-chip" data-truth="LOCAL_WORKING_ONLY">Local working hierarchy / شجرة العمل المحلية</span>':''}${hierarchy.ok?'':`<div class="vis-truthstrip" role="status"><b>${esc(T('hierarchyUnavailable'))}</b><span>${esc(T('hierarchyUnavailableBody'))}</span></div>`}<div class="vis-colhead" aria-hidden="true"><span></span><span>${esc(T('colObject'))}</span><span>${esc(T('colKind'))}</span><span>${esc(T('colRelations'))}</span><span>${esc(T('colSource'))}</span></div><div class="vis-rows" role="tree" aria-label="${esc(T('treeTitle'))}">${branchMarkup||`<div class="vis-emptystate"><strong>${esc(T('noSelection'))}</strong><span>${esc(T('selectHint'))}</span></div>`}</div></div></section>`;bindSelectionHost(body);body.onkeydown=visTreeKeydown;treeAuthoring?.render(body);
    const tree=body.querySelector             ('.vis-rows');
    if(virtualTree){treeWindow=mountCollectionViewport({host:tree,rows:treeLogicalRows,rowId:(item    )=>String(item.node.representationId||item.node.id),rowHeight:38*(Number(workspace.preferences.values().scale)||1),scrollRoot:body,onRender:()=>updateSelectionStyles(),renderRow:(item    )=>{const markup=visRowMarkup(item.node,item.level,selectedSet(adapter),relCounts).replace('aria-level="'+item.level+'"','aria-level="'+item.level+'" aria-posinset="'+item.pos+'" aria-setsize="'+item.setSize+'"');return '<div style="margin-inline-start:'+((item.level-1)*24)+'px">'+outlineHierarchyMarkup(markup,'',{level:item.level,pos:item.pos,setSize:item.setSize,expanded:!collapsedGroups.has(String(item.node.representationId||item.node.id))})+'</div>';}});}
    treePointerBinding?.dispose();
    treePointerBinding=SpatialInteractionKernel.bindSemanticDrop({root:body,
      source:event=>{const row=(event.target           )?.closest             ('.visualize-tree-row[data-visualize-select]');if(binding.activeView()!=='TREE'||!row||!body.contains(row)||(event.target           ).closest('[data-vis-toggle]'))return null;const id=row.dataset.visualizeSelect;return adapter.representationNodes().some(n=>n.id===id)?{id,token:adapter.treePlacementToken()}:null;},
      token:()=>adapter.treePlacementToken(),
      project:(source,point)=>{
        const hit=document.elementFromPoint(point.clientX,point.clientY)               ;if(!hit||!body.contains(hit)||!tree.contains(hit))return {ok:false,label:visLang()==='ar'?'اختر موضعًا في هذه الشجرة':'Choose a destination in this tree'};
        const nodes=adapter.representationNodes(),byId=new Map(nodes.map(node=>[node.id,node])),rootOrder=nodes.filter(n=>!n.presentationState?.localTreeParentId),treeRect=tree.getBoundingClientRect(),rtl=visDir()==='rtl',scale=Number(document.documentElement.dataset.cepUiScale)||1;
        const rows=[...tree.querySelectorAll             ('.visualize-tree-row[data-visualize-select]')].filter(row=>byId.has(row.dataset.visualizeSelect)&&row.getClientRects().length),rootRows=rows.filter(row=>!byId.get(row.dataset.visualizeSelect).presentationState?.localTreeParentId);
        let row=hit.closest             ('.visualize-tree-row[data-visualize-select]'),parent=null,index=0,slot='',targetId=null,geometry        ,element            =null;
        const gutter=(rtl?treeRect.right-point.clientX:point.clientX-treeRect.left)<=Math.max(12,12*scale);
        if(gutter||!row){
          const candidates=rootRows.flatMap(row=>{const branch=row.closest('.treebranch'),r=branch.getBoundingClientRect();return [{row,branch,after:false,y:r.top},{row,branch,after:true,y:r.bottom}];});
          const nearest=candidates.sort((a,b)=>Math.abs(a.y-point.clientY)-Math.abs(b.y-point.clientY))[0];if(!nearest)return {ok:false,label:'VISUALIZE_TREE_FOREIGN_OR_STALE_CHILD'};
          row=nearest.row;element=row;targetId=row.dataset.visualizeSelect;slot=nearest.after?'ROOT_AFTER':'ROOT_BEFORE';const original=rootOrder.findIndex(n=>n.id===targetId);index=rootOrder.slice(0,original+(nearest.after?1:0)).filter(n=>n.id!==source.id).length;
          geometry=()=>{const r=nearest.branch.getBoundingClientRect(),bounds=tree.getBoundingClientRect();return {left:bounds.left,top:nearest.after?r.bottom:r.top,width:bounds.width,height:0};};
        }else{
          if(!body.contains(row))return {ok:false,label:'VISUALIZE_TREE_FOREIGN_OR_STALE_CHILD'};targetId=row.dataset.visualizeSelect;element=row;const target=byId.get(targetId);if(!target)return {ok:false,element,label:'VISUALIZE_TREE_FOREIGN_OR_STALE_CHILD'};
          const r=row.getBoundingClientRect(),ratio=(point.clientY-r.top)/Math.max(1,r.height);slot=ratio<.23?'BEFORE':ratio>.77?'AFTER':ratio<.5?'FIRST_CHILD':'LAST_CHILD';parent=['BEFORE','AFTER'].includes(slot)?target.presentationState?.localTreeParentId||null:targetId;
          const siblings=nodes.filter(n=>n.id!==source.id&&String(n.presentationState?.localTreeParentId||'')===String(parent||''));index=slot==='BEFORE'?siblings.findIndex(n=>n.id===targetId):slot==='AFTER'?siblings.findIndex(n=>n.id===targetId)+1:slot==='FIRST_CHILD'?0:siblings.length;
          geometry=()=>{const r=row.getBoundingClientRect(),branch=row.closest('.treebranch'),box=branch.getBoundingClientRect(),children=branch.querySelector(':scope > .treechildren'),indent=['FIRST_CHILD','LAST_CHILD'].includes(slot)?(children?parseFloat(getComputedStyle(children).marginInlineStart):24*scale):0;return {left:r.left+(rtl?0:indent),top:slot==='BEFORE'?r.top:slot==='FIRST_CHILD'?r.bottom:box.bottom,width:Math.max(1,r.width-indent),height:0};};
        }
        const payload={representationId:source.id,parentRepresentationId:parent,insertionIndex:index,expectedPlacementToken:source.token},preview=adapter.inspectWorkingTreePlacement(payload),name=id=>byId.get(id)?.label||id;
        const label=preview.ok?`${name(source.id)} → ${parent?name(parent):'ROOT'} · ${slot} · ${name(targetId)} · ${index} · ${preview.operation}`:preview.code;
        return {...preview,element,payload,slot,targetId,key:JSON.stringify([parent,index,slot]),label,indicatorRect:geometry,indicatorPlacement:['FIRST_CHILD','LAST_CHILD'].includes(slot)?'into':'gap'};
      },
      hover:target=>{if(!['FIRST_CHILD','LAST_CHILD'].includes(target.slot)||!collapsedGroups.has(target.targetId))return;const row=body.querySelector             (`[data-vis-row="${CSS.escape(target.targetId)}"]`),children=row?.closest('.treebranch')?.querySelector             (':scope > .treechildren');if(children){collapsedGroups.delete(target.targetId);children.hidden=false;row.setAttribute('aria-expanded','true');const toggle=row.querySelector('[data-vis-toggle]');if(toggle)toggle.textContent=visDir()==='rtl'?'▾':'▾';}},
      commit:async(source,target)=>{const result=await registry.execute('visualize.treeReparentWorking',{...target.payload,route:'tree-native-pointer-'+target.slot});body.dataset.semanticDropResult=result?.ok?result.status:result.code;if(result?.ok===false)workspace.status(result.code,'info');},
      status:message=>workspace.status(message,'info')
    });
  };
  let orderedPathView    =null;let orderedPathMap=null,pathCameraBasis=null;
  const renderPath=()=>{
    const nodeById=new Map(adapter.model.nodes.map(node=>[node.id,node])),rows=adapter.workingPathProjection().map(row=>({...nodeById.get(row.representationId),...row})),selection=selectedSet(adapter),ids=new Set(rows.map(row=>row.representationId)),ar=visLang()==='ar';
    const links=adapter.relationProjection('PATH').filter(edge=>ids.has(edge.source)&&ids.has(edge.target));
    const selected=rows.find(row=>selection.has(row.representationId));
    const canMoveUp=selection.size>0&&!selection.has(rows[0]?.representationId),canMoveDown=selection.size>0&&!selection.has(rows.at(-1)?.representationId);
    const focused=document.activeElement                ,pathHadFocus=Boolean(focused&&orderedPathView?.host.contains(focused)),pathFocusId=pathHadFocus?(focused?.closest            ('[data-node]')?.dataset.node||adapter.selectionTruth('PATH').focusId||[...selection][0]):null;
    const samePath=orderedPathMap===adapter.activeMapId&&lastRenderedMode==='PATH'&&orderedPathView?.svg?.isConnected,storedCamera={...spatialView.model.camera},basis=JSON.stringify(storedCamera),retainedCamera=samePath&&pathCameraBasis===basis?{...orderedPathView.model.camera}:storedCamera,retainedFocusEdge=samePath&&pathHadFocus?focused?.closest('[data-edge]')?.getAttribute('data-edge'):null,retainedEdge=samePath?orderedPathView?.selectedEdge:null,retainedAuxiliary=samePath?orderedPathView?.model.selectionKernel.selectedRefs().filter(ref=>ref.kind!=='node')||[]:[];orderedPathView?.dispose();orderedPathMap=adapter.activeMapId;pathCameraBasis=basis;
    body.innerHTML=`<section class="visualize-path visualize-path-workbench" data-visualize-projection="PATH"><div class="visualize-ordered-path-stage" data-path-continuous></div></section>`;
    orderedPathView=mountOrderedPath(body.querySelector             ('[data-path-continuous]'),rows,links,{collectionModel:adapter.model,collectionHistoryScope:()=>adapter.historyScope(),collectionChange:()=>adapter.workingPersistenceBinding?.changed?.(),selected:[...selection],select:(ids,receipt)=>{const kernel=adapter.model.selectionKernel;if(orderedPathView&&receipt){adapter.model.syncSelectionProjection();kernel.setTypedProjection([...orderedPathView.model.edges.map(edge=>({kind:'edge'         ,id:edge.id})),...orderedPathView.model.collections.map(group=>({kind:'collection'         ,id:group.id}))]);kernel.projectTyped(receipt.selectedRefs,{source:'ordered-path-domain-selection',typedAnchor:receipt.typedAnchor,typedFocus:receipt.typedFocus});}if(receipt?.selectedRefs?.some(ref=>ref.kind!=='node')){refreshSelection();return;}return registry.execute('visualize.select',{representationIds:receipt?[...kernel.selected]:ids,focusId:receipt?.focusId,anchorId:receipt?.anchorId,mode:'PATH',route:receipt?'ordered-path-shared-spatial':'ordered-path'});},camera:retainedCamera,viewport:camera=>{spatialView.model.camera={...camera};pathCameraBasis=JSON.stringify(spatialView.model.camera);adapter.workingPersistenceBinding?.changed?.();},move:(ids,dx,dy)=>registry.execute('visualize.move',{representationIds:ids,mode:'PATH',dx,dy,route:'ordered-path-drag'}),open:id=>registry.execute('visualize.editWorking',{representationIds:[id],mode:'PATH',route:'ordered-path-doubleclick'}),edgeSelect:id=>{const v=orderedPathView;if(v?.host.isConnected)(window       ).CEPFoundation?.spatialTools?.render(v);},relation:id=>{orderedPathView?.setSelectedEdge(id);openSelectedRelationship('ordered-path-edge-doubleclick');},context:(x,y,target)=>{const tools=(window       ).CEPFoundation?.spatialTools;if(target?.kind==='edge'&&tools?.context?.(orderedPathView,x,y,target))return;return workspace.menu(['visualize.editWorking','visualize.linkWorking','visualize.removeRepresentation','visualize.undoPresentation','visualize.redoPresentation','visualize.saveWorking'],x,y,{contextProvider:commandPayload});}});
    if(retainedEdge&&orderedPathView.model.edges.some(edge=>edge.id===retainedEdge))orderedPathView.setSelectedEdge(retainedEdge);const edgeIds=new Set(orderedPathView.model.edges.map(edge=>edge.id)),collectionIds=new Set(orderedPathView.model.collections.map(group=>group.id)),retained=retainedAuxiliary.filter(ref=>ref.kind==='edge'?edgeIds.has(ref.id):collectionIds.has(ref.id));if(retained.length)orderedPathView.model.selectionKernel.projectTyped([...selectedSet(adapter)].map(id=>({kind:'node',id})).concat(retained),{source:'ordered-path-typed-projection-refresh'});orderedPathView.render({focusId:retainedFocusEdge?null:pathFocusId||null});if(retainedFocusEdge)orderedPathView.svg.querySelector(`[data-edge="${CSS.escape(retainedFocusEdge)}"]`)?.focus({preventScroll:true});
    // The constructor renders before the active Path owner is assigned. Mount
    // shared gestures after assignment even when the next paint is unchanged.
    (window       ).CEPFoundation?.spatialTools?.render(orderedPathView);
    body.querySelectorAll             ('[data-path-camera]').forEach(button=>button.onclick=()=>{const action=button.dataset.pathCamera;if(action==='fit')orderedPathView.fit();else if(action==='focus')orderedPathView.frame([...adapter.model.selection],{minZoom:1.1});else orderedPathView.zoom(action==='in'?1.2:1/1.2);});
  };
  const labelFitCache=new Map               (),labelSegments=new Intl.Segmenter('und',{granularity:'grapheme'});
  let fittedSpatialProjection    =null;
  const fitSpatialLabels=()=>{const mode=binding.activeView(),svg=spatialView.svg;if((mode!=='GRAPH'&&mode!=='CANVAS')||!svg)return;
    const prefs=workspace.preferences.values(),quick={spatialKey:spatialView.renderCache?.key,width:spatialView.lastViewport?.width,height:spatialView.lastViewport?.height,zoom:spatialView.model.camera.zoom,locale:visLang(),font:prefs.font,scale:prefs.scale,theme:prefs.theme,fontStatus:document.fonts.status},priorQuick=fittedSpatialProjection?.quick;
    if(priorQuick&&Object.keys(quick).every(key=>quick[key]===priorQuick[key])){
      const changed=spatialView.renderCache?.changedNodeIds||[];
      const elements=changed.flatMap(id=>[...svg.querySelectorAll                (`[data-node="${CSS.escape(id)}"] .node-title,[data-node="${CSS.escape(id)}"] .node-secondary-line`)]);
      if(spatialView.renderCache?.full)elements.push(...svg.querySelectorAll                ('.relation-label'));
      for(const el of elements){const key=JSON.stringify([el.closest('[data-node]')?.getAttribute('data-node')||el.closest('[data-edge]')?.getAttribute('data-edge'),el.getAttribute('class'),el.getAttribute('x'),el.getAttribute('y')]),prior=fittedSpatialProjection.labels.get(key);if(!prior||prior.element===el)continue;el.dataset.visFull=el.dataset.visFull||el.textContent;el.textContent=prior.text;if(prior.text!==el.dataset.visFull){const title=el.ownerDocument.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=el.dataset.visFull;el.append(title);}if(el.classList.contains('relation-label')){el.dataset.visLabelTransform=prior.base||'';el.setAttribute('transform',prior.transform||'');}prior.element=el;}
      return;
    }

    const labels=[...svg.querySelectorAll                ('.spatial-node-card .node-title,.spatial-node-card .node-secondary-line,.relation-label')].map(el=>({el,full:el.dataset.visFull??(el.dataset.visFull=el.textContent),limit:el.classList.contains('relation-label')?150:96,labelKey:JSON.stringify([el.closest('[data-node]')?.getAttribute('data-node')||el.closest('[data-edge]')?.getAttribute('data-edge'),el.getAttribute('class'),el.getAttribute('x'),el.getAttribute('y')]),key:'',text:'',low:0,high:0,parts:[]            }));
    const fontSignature=['.node-title','.node-secondary-line','.relation-label'].map(selector=>{const el=svg.querySelector(selector);if(!el)return '';const css=getComputedStyle(el);return [css.fontFamily,css.fontSize,css.fontWeight,css.fontStyle,css.letterSpacing,css.direction,css.fontStretch,css.fontVariant,css.fontFeatureSettings,css.fontVariationSettings];});
    const projectionKey=JSON.stringify([adapter.activeMapId,binding.activeView(),visLang(),document.fonts.status,svg.clientWidth,svg.clientHeight,spatialView.model.camera.zoom,fontSignature,labels.map(row=>[row.labelKey,row.full,row.limit]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),spatialView.model.projectedNodes().map(n=>[n.id,n.x,n.y]),spatialView.model.edges.map(e=>[e.id,e.source,e.target,(e       ).label,e.type])]);
    const restoreText=(row,text)=>{row.el.textContent=text;if(text!==row.full){const title=row.el.ownerDocument.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=row.full;row.el.append(title);}};
    if(fittedSpatialProjection?.key===projectionKey){fittedSpatialProjection.quick=quick;for(const row of labels){const prior=fittedSpatialProjection.labels.get(row.labelKey);if(prior&&prior.element!==row.el){restoreText(row,prior.text);if(row.el.classList.contains('relation-label')){row.el.dataset.visLabelTransform=prior.base||'';row.el.setAttribute('transform',prior.transform||'');}prior.element=row.el;}}return;}
    // All writes precede each measurement pass. Cache only exact text/font/limit
    // inputs; no canonical title, relation or accessible name is shortened.
    for(const row of labels)row.el.textContent=row.full;
    const pending=labels.filter(row=>{const style=getComputedStyle(row.el);row.key=JSON.stringify([row.full,row.limit,style.fontFamily,style.fontSize,style.fontWeight,style.fontStyle,style.fontStretch,style.letterSpacing,style.fontVariant,style.fontFeatureSettings,style.fontVariationSettings,style.direction,document.fonts.status]);const cached=labelFitCache.get(row.key);if(cached!==undefined){row.text=cached;return false;}return typeof row.el.getComputedTextLength==='function';});
    let clipping=pending.filter(row=>{if(row.el.getComputedTextLength()<=row.limit){row.text=row.full;return false;}row.parts=Array.from(labelSegments.segment(row.full),part=>part.segment);row.high=row.parts.length;return true;});
    while(clipping.length){
      for(const row of clipping){const middle=Math.ceil((row.low+row.high)/2);row.el.textContent=row.parts.slice(0,middle).join('')+'…';}
      for(const row of clipping){const middle=Math.ceil((row.low+row.high)/2);if(row.el.getComputedTextLength()<=row.limit)row.low=middle;else row.high=middle-1;}
      clipping=clipping.filter(row=>row.low<row.high);
    }
    for(const row of pending){if(row.parts.length)row.text=row.parts.slice(0,row.low).join('')+'…';labelFitCache.set(row.key,row.text);if(labelFitCache.size>2048)labelFitCache.delete(labelFitCache.keys().next().value);}
    for(const row of labels){const text=row.text||row.full;row.el.textContent=text;if(text!==row.full){const title=row.el.ownerDocument.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=row.full;row.el.append(title);}}
    const relationLabels=[...svg.querySelectorAll                ('.relation-label')];
    for(const el of relationLabels){const base=el.dataset.visLabelTransform??(el.dataset.visLabelTransform=el.getAttribute('transform')||'');el.style.visibility='';el.setAttribute('transform',base);}
    const obstacles=createSpatialRectIndex();for(const el of svg.querySelectorAll('.spatial-node-card')){const b=el.getBoundingClientRect();obstacles.insert({x:b.left,y:b.top,w:b.width,h:b.height},b);}
    const labelGeometry=relationLabels.map(el=>({el,box:el.getBoundingClientRect(),matrix:(el.parentElement                                 )?.getScreenCTM?.()}));
    const overlap=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
    for(const {el,box:baseBox,matrix} of labelGeometry){
      if(!matrix)continue;const base=el.dataset.visLabelTransform,inverse=new DOMMatrix([matrix.a,matrix.b,matrix.c,matrix.d,0,0]).inverse();let best={score:Infinity,transform:base,box:{left:baseBox.left,right:baseBox.right,top:baseBox.top,bottom:baseBox.bottom}};
      // A screen-space translation leaves dimensions unchanged. Compare exact
      // translated rectangles in memory, then write the chosen transform once.
      for(const dy of [0,-18,18,-36,36,-54,54,-72,72]){const offset=new DOMPoint(0,dy).matrixTransform(inverse),transform=`translate(${offset.x} ${offset.y}) ${base}`,box={left:baseBox.left,right:baseBox.right,top:baseBox.top+dy,bottom:baseBox.bottom+dy},score=obstacles.query({x:box.left,y:box.top,w:box.right-box.left,h:box.bottom-box.top}).reduce((sum,obstacle)=>sum+overlap(box,obstacle),0);if(score<best.score)best={score,transform,box};if(score===0)break;}
      el.setAttribute('transform',best.transform);obstacles.insert({x:best.box.left,y:best.box.top,w:best.box.right-best.box.left,h:best.box.bottom-best.box.top},best.box);
    }
    spatialView.labelLayoutEpoch++;fittedSpatialProjection={key:projectionKey,quick,labels:new Map(labels.map(row=>[row.labelKey,{element:row.el,text:row.text||row.full,transform:row.el.getAttribute('transform')||'',base:row.el.dataset.visLabelTransform||''}]))};
  };
  const syncSpatialOverlay=()=>{const mode=binding.activeView(),existing=spatialHost.querySelector             (':scope > .vis-spatial-overlay');if(mode!=='GRAPH'&&mode!=='CANVAS'){existing?.remove();return}const locale=visLang();if(existing&&existing.dataset.visLocale===locale)return;existing?.remove();spatialHost.insertAdjacentHTML('beforeend',`<div class="vis-spatial-overlay" data-vis-locale="${locale}"><div class="vis-legend"><h4>${esc(T('legendTitle'))}</h4><ul><li><i class="vis-swatch k-canonical"></i>${esc(T('legendCanonical'))}</li><li><i class="vis-swatch k-related"></i>${esc(T('legendRelated'))}</li><li><i class="vis-swatch k-currentPath"></i>${esc(T('legendCurrentPath'))}</li><li><i class="vis-swatch k-canvasOnly"></i>${esc(T('legendCanvasOnly'))}</li></ul></div></div>`);};
  let exploration                                                                     =null;
  const explore=(action                            )=>{
    if(action==='overview')exploration=null;
    else{
      const origins=action==='start'?adapter.selectionTruth('GRAPH').selectedIds:exploration?.origins;
      if(!origins?.length)return {ok:false,code:'VISUALIZE_EXPLORE_SELECTION_REQUIRED'};
      const hops=action==='start'?1:exploration .hops+1;
      exploration={mapId:adapter.activeMapId,origins,hops,visible:adapter.graphNeighborhoodIds(hops,origins)};
    }
    spatialView.render();syncSpatialVisibility();refreshSelection();
    return {ok:true,hops:exploration?.hops||0,visible:spatialView.model.projectedNodes().length};
  };
  const syncSpatialVisibility=()=>fitSpatialLabels();
  const updateSelectionStyles=()=>{const selection=selectedSet(adapter),sync=button=>{const on=String(selection.has(button.dataset.visualizeSelect));if(button.getAttribute('aria-pressed')!==on)button.setAttribute('aria-pressed',on);if(button.getAttribute('role')==='treeitem'&&button.getAttribute('aria-selected')!==on)button.setAttribute('aria-selected',on)};stage.querySelectorAll('[data-visualize-select]').forEach(sync);const left=workspace.regionHosts?.get?.('LEFT');left?.querySelectorAll?.('[data-visualize-select]').forEach(sync);};
  let selectionRefreshPending=false;
  const refreshSelection=()=>{if(!selectionRefreshPending){selectionRefreshPending=true;queueMicrotask(()=>{selectionRefreshPending=false;refreshSelectionNow();});}return {mode:binding.activeView(),selection:[...adapter.model.selection]};};
  const refreshSelectionNow=()=>{(window       ).CEPFoundation?.spatialTools?.refreshNavigation?.();const mode=binding.activeView();if(mode==='PATH'&&orderedPathView){const selected=[...adapter.model.selection];if(JSON.stringify(selected)!==JSON.stringify([...orderedPathView.model.selection]))orderedPathView.model.selectionKernel.replace(selected,{source:'ordered-path-domain-selection'});orderedPathView.render();}
    // Tree controls are rendered in CENTER and are deliberately not rebuilt on
    // selection alone (to preserve keyboard focus). Reconcile disabled state
    // against the live canonical selection kernel after Ctrl/Shift selection.
    if(mode==='TREE'){
      const n=adapter.model.selection.size;
      const parent=body.querySelector                   ('[data-vz-work-action="tree-parent"]');
      const root=body.querySelector                   ('[data-vz-work-action="tree-root"]');
      if(parent)parent.disabled=n!==2;
      if(root)root.disabled=n!==1;
    }
    renderMeta();renderLeft();if(!contextInspector){if(refreshContext)refreshContext();else fallbackRight();}renderRightSelection();renderRightActions();updateSelectionStyles();treeAuthoring?.render(body);syncSpatialVisibility();workspace.refreshToolbar?.();return {mode,selection:[...adapter.model.selection],selectionTruth:adapter.selectionTruth(mode),selectionText:selectionText()};};
  let lastRenderedMap=adapter.activeMapId;let lastRenderedMode=null,spatialCameraInitialized=adapter.workingCameraRestored===true;
  const render=()=>{leftContentDirty=true;rightRelationIndex=null;treePointerBinding?.dispose();treePointerBinding=null;renderMaps();const title=heading.querySelector             ('.vis-headid strong');if(title)title.textContent=T('title');viewSwitcher?.setAttribute('aria-label',T('switcherLabel'));viewSwitcher?.querySelectorAll             ('[data-visualize-view-tab]').forEach(button=>{const label=button.querySelector('span');if(label)label.textContent=T('views.'+button.dataset.visualizeViewTab);});adapter.syncCanonicalProjection();const mode=binding.activeView();if(lastRenderedMap!==adapter.activeMapId){exploration=null;spatialView.renderCache=null;lastRenderedMap=adapter.activeMapId;}if(workspace.preferences.context.view!==mode.toLowerCase()){workspace.preferences.updateContext({view:mode.toLowerCase()});workspace.applyPreferences();}const enteringSpatial=(mode==='GRAPH'||mode==='CANVAS')&&!(lastRenderedMode==='GRAPH'||lastRenderedMode==='CANVAS');stage.dataset.visualizeActiveView=mode;document.querySelectorAll                   ('[data-visualize-view-tab]').forEach(button=>{const active=button.dataset.visualizeViewTab===mode;button.setAttribute('aria-selected',String(active));button.setAttribute('aria-pressed',String(active));button.tabIndex=active?0:-1});const spatialMode=mode==='GRAPH'||mode==='CANVAS';if(mode!=='TREE'){treeWindow?.dispose();treeWindow=null;body.removeAttribute('tabindex');}spatialHost.hidden=!spatialMode;body.hidden=spatialMode;spatialHost.dataset.visualizeView=mode;syncSpatialOverlay();workspace.workbenchAids(stage,'.vis-spatial-overlay,.vis-pathlegend');spatialView.grid=mode==='CANVAS';spatialView.minimap=mode==='CANVAS';if(mode==='TREE')renderTree();else if(mode==='PATH')renderPath();else{const canvasHadFocus=spatialView.host.contains(document.activeElement);spatialView.render({focusId:canvasHadFocus?adapter.selectionTruth(mode).focusId:null});syncSpatialVisibility();}if(enteringSpatial&&!spatialCameraInitialized){spatialCameraInitialized=true;const frameMap=adapter.activeMapId,frameMode=mode,frameCamera={...spatialView.model.camera},frameSelection=[...adapter.model.selection];requestAnimationFrame(()=>{if(adapter.activeMapId!==frameMap||binding.activeView()!==frameMode||Object.keys(frameCamera).some(key=>spatialView.model.camera[key]!==frameCamera[key])||JSON.stringify([...adapter.model.selection])!==JSON.stringify(frameSelection)){spatialCameraInitialized=false;return;}if(spatialView.svg?.isConnected&&spatialView.svg.clientWidth>0&&spatialView.svg.clientHeight>0){spatialView.frame([],{notifyChange:false});syncSpatialVisibility();refreshSelection();}});}lastRenderedMode=mode;const toolbar=['visualize.duplicateRepresentation','visualize.removeRepresentation','visualize.manageMembership','visualize.createWorking','visualize.editWorking','spatial.selection.connect','visualize.move','visualize.align','visualize.distribute','visualize.group','visualize.ungroup','visualize.lock','visualize.unlock','visualize.viewport','visualize.canvasLink','visualize.undoPresentation','visualize.redoPresentation','visualize.workspaceTools','visualize.exploreGraph','visualize.expandGraphExplore','visualize.graphOverview','visualize.frameSelection','visualize.frameAll','visualize.saveWorking','working.recovery',...(adapter.workingMergeConflict?['visualize.resolveWorkingConflict']:[]),'foundation.note'];workspace.toolbar(toolbar,{contextProvider:commandPayload});refreshSelection();return {mode,engineOwner:adapter.model.interactionKernel.ownerId,selection:[...adapter.model.selection],canonical:adapter.providerTruth().canonical,providerAuthority:adapter.providerTruth().authority};};
  spatialView.model.setProjectionFilter(node=>{
    const mode=binding.activeView();
    return adapter.views[mode].containsNode(node)&&
      (mode!=='GRAPH'||!exploration||exploration.mapId!==adapter.activeMapId||exploration.visible.has(node.id));
  });
  spatialView.model.relationProjectionFilter=edge=>adapter.relationInView(edge,binding.activeView());
  spatialView.callbacks.historyScope=()=>adapter.historyScope();
  spatialView.callbacks.open=id=>registry.execute('visualize.editWorking',{representationIds:[id],mode:binding.activeView(),route:'visualize-node-open'});
  if(!VISUALIZE_BOUND_SPATIAL_CALLBACKS.has(spatialView)){spatialView.callbacks.relation=id=>{spatialView.setSelectedEdge(id);openSelectedRelationship('visualize-edge-doubleclick');};const originalChange=spatialView.callbacks.change,originalContext=spatialView.callbacks.context;spatialView.callbacks.select=(ids,receipt)=>{if(receipt?.selectedRefs?.some(ref=>ref.kind!=='node')){refreshSelection();return;}try{registry.execute('visualize.select',{representationIds:[...(ids||[])],action:'replace',route:`${binding.activeView().toLowerCase()}-shared-spatial`})}catch{refreshSelection();}};const presentationToken=(previousSnapshot         )=>captureSharedWorkingSnapshot([adapter.activeMapId,adapter.activeViewMode,spatialView.model.nodes,spatialView.model.edges,spatialView.model.camera,spatialView.model.collections,adapter.presentationHistory().history.length,adapter.presentationHistory().future.length],{cacheCanonical:false,previousSnapshot});let observedWorkingState=presentationToken();spatialView.callbacks.change=(...args)=>{const result=originalChange?.(...args);if(spatialView.gesture)return result;const nextWorkingState=presentationToken(observedWorkingState);if(!sameDomainWorkingSnapshots(nextWorkingState,observedWorkingState)){observedWorkingState=nextWorkingState;adapter.workingPersistenceBinding?.changed?.();refreshSelection();}return result};spatialView.callbacks.context=(x,y)=>workspace.menu(['visualize.editWorking','visualize.duplicateRepresentation','visualize.removeRepresentation','visualize.manageMembership','visualize.linkWorking','visualize.align','visualize.distribute','visualize.group','visualize.ungroup','visualize.lock','visualize.unlock','visualize.canvasLink','visualize.undoPresentation','visualize.redoPresentation','visualize.saveWorking','visualize.viewport','foundation.note'],x,y,{contextProvider:commandPayload,invoker:spatialView.svg});VISUALIZE_BOUND_SPATIAL_CALLBACKS.add(spatialView);}
  stage.setAttribute('aria-keyshortcuts','Control+z Control+Shift+z Control+y');
  if(!VISUALIZE_BOUND_STAGE_KEYBOARD.has(stage)){
    const clipboardMime='application/x-cep-visualize-selection';
    const objectClipboardTarget=event=>!event.defaultPrevented&&event.target?.closest&&!event.target.closest('input,textarea,select,[contenteditable=true],.xterm,[data-input-owner]')&&!nativeTextSelectionWithin(event.target);
    const clipboardSession=spatialClipboardSession(adapter,'visualize');
    const selectionKernel=()=>window.CEPFoundation?.spatialTools?.view?.()?.model.selectionKernel||adapter.model.selectionKernel;
    const typedRefs=()=>selectionKernel().selectedRefs();
    const captureObjects=intent=>{const refs=typedRefs(),result=adapter.captureTypedTransfer(refs);if(!result.ok)throw Error(result.code);const available=adapter.typedTransferAvailability(refs,intent,result);if(!available.enabled)throw Error(available.code);const fragment=result.fragment,data={version:2,mapId:fragment.mapId,mode:fragment.mode,intent,token:crypto.randomUUID()},wire=JSON.stringify(data),plain=fragment.nodes.map(n=>n.label||n.id).concat(fragment.groups.map(g=>g.name),fragment.edges.filter(e=>fragment.refs.some(r=>r.kind==='edge'&&r.id===e.id)).map(e=>e.label||e.id)).join('\n');return {data,fragment,wire,plain,html:'<span data-cep-visualize-transfer="'+encodeURIComponent(wire)+'">'+esc(plain)+'</span>'};};
    const wireFromHtml=html=>{if(!html)return '';const t=document.createElement('template');t.innerHTML=html;try{return decodeURIComponent(t.content.querySelector('[data-cep-visualize-transfer]')?.getAttribute('data-cep-visualize-transfer')||'');}catch{return '';}};
    const identity=()=>JSON.stringify([adapter.activeMapId,binding.activeView(),typedRefs(),adapter.treePlacementToken()]);
    const pasteTarget=()=>{const receipt=selectionKernel().receipt(),destinationRefs=typedRefs(),parse=key=>{try{return JSON.parse(key)?.[1];}catch{return null;}},destinationOrder=[parse(receipt.typedAnchor),parse(receipt.typedFocus)].filter(Boolean),map=adapter.activeMapId,mode=binding.activeView(),activeBefore=document.activeElement,priorView=window.CEPFoundation?.spatialTools?.view?.(),retainFocus=!!(priorView?.host?.contains(activeBefore)||workspace.regionHosts?.get?.('LEFT')?.contains(activeBefore)),position=['PATH','GRAPH','CANVAS'].includes(mode)?window.CEPFoundation?.spatialTools?.takePasteAnchor?.(priorView,{fallback:!destinationRefs.length}):undefined;const captured=clipboardSession.capture,freePlacement=position?.exact===true&&!!(captured?.fragment?.nodes?.length||captured?.fragment?.groups?.length);return {captured,destinationRefs:freePlacement?[]:destinationRefs,destinationOrder:freePlacement?[]:destinationOrder,map,mode,activeBefore,retainFocus:retainFocus||mode==='TREE'&&body.contains(activeBefore),position,cameraEpoch:viewportIntentEpoch(document)};};
    const applyClipboard=async(raw,target=pasteTarget())=>{
      const {captured,destinationRefs,destinationOrder,map,mode,activeBefore,retainFocus,position,cameraEpoch}=target;let data;try{data=JSON.parse(raw);}catch{return {ok:false,code:'VISUALIZE_CLIPBOARD_INVALID'};}
      if(!captured||JSON.stringify(data)!==JSON.stringify(captured.data))return {ok:false,code:'VISUALIZE_CLIPBOARD_STALE_OR_UNAVAILABLE'};
      const scope=JSON.stringify([map]),current=()=>map===adapter.activeMapId&&window.CEPFoundation?.m0Composition?.adapter===adapter,admit=()=>current()&&mode===binding.activeView()&&adapter.authoringAvailability().enabled,save=createSpatialClipboardSave(adapter,()=>adapter.saveWorking(),()=>map===adapter.activeMapId);
      return enqueueSpatialClipboardPaste(clipboardSession,captured,scope,current,save,admit,async()=>{
        const intent=spatialClipboardIntent(captured),result=adapter.transferTypedSelection({fragment:captured.fragment,intent,destinationRefs,destinationOrder,...(position?{position}:{})});
        if(!result.ok)return result;
        recordSpatialClipboardMutation(captured,intent,result,scope);window.CEPFoundation?.spatialTools?.completePasteAnchor?.(position);
        
        let restorePasteFocus=()=>{};
        return await settleSpatialTransferPresentation(captured,scope,save,current,()=>{
          adapter.model.selectionKernel.replace(result.refs.filter(r=>r.kind==='node').map(r=>r.id),{source:'visualize-clipboard-result'});adapter.workingPersistenceBinding?.changed?.();render();
          const v=window.CEPFoundation?.spatialTools?.view?.(),kernel=v?.model.selectionKernel||adapter.model.selectionKernel;
          const revealCurrent=()=>viewportIntentEpoch(document)===cameraEpoch&&current()&&binding.activeView()===mode;
          kernel.projectTyped(result.refs,{source:'visualize-clipboard-result'});if(v){v.render();window.CEPFoundation?.spatialTools?.render?.(v);if(revealCurrent())v.revealTyped?.([...result.refs,...result.representationIds.filter(id=>!result.refs.some(ref=>ref.kind==='node'&&ref.id===id)).map(id=>({kind:'node',id}))],{anchor:position});if(revealCurrent()&&retainFocus&&(document.activeElement===activeBefore||!activeBefore?.isConnected||document.activeElement===document.body)){const ref=result.refs[0],target=ref?.kind==='collection'?v.svg.querySelector('[data-collection-header="'+CSS.escape(ref.id)+'"]'):ref?.kind==='edge'?v.svg.querySelector('[data-edge="'+CSS.escape(ref.id)+'"]'):null;(target||v.svg).focus?.({preventScroll:true});}}else if(mode==='TREE'&&result.representationIds.length&&revealCurrent()){revealTreePasteResult(result.refs.filter(ref=>ref.kind==='node').map(ref=>ref.id).concat(result.representationIds),retainFocus);}
          refreshSelection();
          restorePasteFocus=()=>{const live=window.CEPFoundation?.spatialTools?.view?.(),active=document.activeElement;if(!retainFocus||!revealCurrent()||!current()||binding.activeView()!==mode||window.CEPFoundation?.m0Composition?.adapter!==adapter||!live?.svg?.isConnected)return;const refs=live.model.selectionKernel.selectedRefs();if(JSON.stringify(refs)!==JSON.stringify(result.refs))return;if(active===activeBefore||active===document.body||!active?.isConnected)live.svg.focus({preventScroll:true});};
          restorePasteFocus();
        },error=>workspace.status('Clipboard presentation: '+error,'error'),()=>restorePasteFocus());
      });
    };
    visualizeLeftClipboardBinding?.abort();visualizeLeftClipboardBinding=new AbortController();
    const leftClipboardTarget=event=>stage.isConnected&&window.CEPFoundation?.consumer==='visualize'&&window.CEPFoundation?.m0Composition?.adapter===adapter&&!stage.contains(event.target)&&!!event.target?.closest?.('.visualize-object-list [data-visualize-select]')&&workspace.regionHosts?.get?.('LEFT')?.contains(event.target);
    const renameSelected=event=>{if(event.key!=='F2'||event.isComposing||event.defaultPrevented||event.repeat||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.getModifierState?.('AltGraph')||!event.target?.closest||event.target.closest('input,textarea,select,[contenteditable=true],.xterm,[data-input-owner],[data-edge],[data-collection-header],[role=dialog],[role=menu]'))return;const refs=typedRefs(),mode=binding.activeView();if(refs.length!==1||refs[0].kind!=='node')return;const payload={representationIds:[refs[0].id],mode,route:'keyboard'};if(!registry.availability('visualize.editWorking',payload)?.enabled)return;event.preventDefault();event.stopPropagation();Promise.resolve(registry.execute('visualize.editWorking',payload)).catch(error=>workspace.status(error.message,'error'));};
    document.addEventListener('keydown',event=>{if(leftClipboardTarget(event))renameSelected(event);},{signal:visualizeLeftClipboardBinding.signal});
    for(const intent of ['copy','cut']){
      const writeNative=event=>{if(!objectClipboardTarget(event)||!event.clipboardData)return;try{const c=captureObjects(intent);event.clipboardData.setData(clipboardMime,c.wire);event.clipboardData.setData('text/plain',c.plain);event.clipboardData.setData('text/html',c.html);clipboardSession.captureAttempt=c;clipboardSession.capture=c;event.preventDefault();event.stopPropagation();workspace.refreshToolbar();}catch(error){workspace.status(error.message,'error');}};stage.addEventListener(intent,writeNative);document.addEventListener(intent,event=>{if(leftClipboardTarget(event))writeNative(event);},{capture:true,signal:visualizeLeftClipboardBinding.signal});
      register(registry,'visualize.'+intent+'Selection',intent==='copy'?'Copy selection / نسخ المحدد':'Cut selection / قص المحدد',async()=>{const c=captureObjects(intent),type='web '+clipboardMime;const transport=await writeSpatialClipboardCapture(clipboardSession,c,clipboardMime);return {...transport,intent};},()=>adapter.typedTransferAvailability(typedRefs(),intent));
    }
    const readNative=event=>{if(!objectClipboardTarget(event)||!event.clipboardData)return;const raw=event.clipboardData.getData(clipboardMime)||event.clipboardData.getData('web '+clipboardMime)||wireFromHtml(event.clipboardData.getData('text/html'));if(!raw)return;event.preventDefault();event.stopPropagation();void applyClipboard(raw).then(r=>{if(!r.ok)workspace.status(r.code||r.receipt?.code||'VISUALIZE_CLIPBOARD_SAVE_UNCONFIRMED',r.persistencePending&&r.receipt?.persistedCapturedState?'info':'error');}).catch(error=>workspace.status(error.message,'error'));};stage.addEventListener('paste',readNative);document.addEventListener('paste',event=>{if(leftClipboardTarget(event))readNative(event);},{capture:true,signal:visualizeLeftClipboardBinding.signal});
    register(registry,'visualize.pasteSelection','Paste selection / لصق المحدد',async()=>{if(!navigator.clipboard?.read)return {ok:false,code:'VISUALIZE_TYPED_CLIPBOARD_UNAVAILABLE'};const target=pasteTarget();for(const item of await navigator.clipboard.read()){let raw='';for(const type of [clipboardMime,'web '+clipboardMime])if(item.types.includes(type)){raw=await(await item.getType(type)).text();break;}if(!raw&&item.types.includes('text/html'))raw=wireFromHtml(await(await item.getType('text/html')).text());if(!raw)continue;return applyClipboard(raw,target);}return {ok:false,code:'VISUALIZE_CLIPBOARD_UNAVAILABLE'};},()=>({enabled:!!clipboardSession.capture&&adapter.authoringAvailability().enabled,reason:'No eligible selection ready to paste.'}));
    for(const withContents of [false,true]){
      const id=withContents?'visualize.removeSelectionWithContents':'visualize.removeSelection';
      register(registry,id,withContents?'Remove collection and contents / حذف المجموعة ومحتوياتها':'Remove selected objects / حذف المحدد',async()=>{
        const refs=typedRefs(),admitted=adapter.inspectTypedRemoval(refs,withContents);if(!admitted.ok)return admitted;
        // Exact view-local removal has one reversible history checkpoint.
        // The domain still enforces locked/foreign/protected selection fences.
        const result=adapter.removeTypedSelection(refs,withContents);if(!result.ok)return result;
        adapter.workingPersistenceBinding?.changed?.();render();const v=window.CEPFoundation?.spatialTools?.view?.();if(v){v.model.selectionKernel.clear({source:'visualize-typed-removal'});v.render();v.svg.focus({preventScroll:true});window.CEPFoundation?.spatialTools?.render?.(v);}refreshSelection();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        if(result.mapId!==adapter.activeMapId)return {...result,ok:false,code:'VISUALIZE_CONTEXT_CHANGED_AFTER_MUTATION'};
        const receipt=await registry.execute('visualize.saveWorking',{route:'typed-removal-save'});return {...result,ok:receipt?.ok===true&&receipt.persisted===true&&receipt.readback===true,receipt};
      },()=>{const result=adapter.inspectTypedRemoval(typedRefs(),withContents);return {enabled:result.ok===true,code:result.code||'AVAILABLE',reason:result.ok?'':'Select eligible local working objects.'};});
    }
    stage.addEventListener('keydown',event=>{if(event.isComposing||event.defaultPrevented)return;const target=event.target                ,tag=String(target instanceof Element?target.tagName:'').toLowerCase();if(['input','textarea','select'].includes(tag)||(target instanceof HTMLElement&&target.isContentEditable))return;const mode=binding.activeView(),selected=[...adapter.model.selection];if(event.key==='F2'){renameSelected(event);return;}if((event.ctrlKey||event.metaKey)&&!event.altKey&&['z','y'].includes(event.key.toLowerCase())){const id=event.shiftKey||event.key.toLowerCase()==='y'?'visualize.redoPresentation':'visualize.undoPresentation';if(registry.availability(id,commandPayload()).enabled){event.preventDefault();event.stopPropagation();registry.execute(id,{...commandPayload(),route:'visualize-history-keyboard'});}return;}if(event.key==='Escape'&&['TREE','PATH'].includes(mode)){event.preventDefault();registry.execute('visualize.select',{representationIds:[],action:'replace',route:'keyboard'});return;}if(event.altKey&&mode==='PATH'&&['ArrowUp','ArrowDown'].includes(event.key)&&selected.length>=1){event.preventDefault();registry.execute('visualize.pathMoveStep',{representationId:selected[0],representationIds:selected,direction:event.key==='ArrowUp'?'up':'down',route:'keyboard'});return;}if(mode==='PATH'&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(event.key)){const current=target instanceof HTMLElement?target.closest             ('.visualize-path-node'):null;if(current&&body.contains(current)){const nodes=[...body.querySelectorAll             ('.visualize-path-node')].filter(node=>node.getClientRects().length>0),at=nodes.indexOf(current);if(at>=0){const forward=event.key==='ArrowDown'||event.key===(visDir()==='rtl'?'ArrowLeft':'ArrowRight'),backward=event.key==='ArrowUp'||event.key===(visDir()==='rtl'?'ArrowRight':'ArrowLeft'),next=event.key==='Home'?nodes[0]:event.key==='End'?nodes.at(-1):nodes[at+(forward?1:backward?-1:0)];if(next){event.preventDefault();next.focus({preventScroll:true});revealViewportTarget(next,{scope:body});}return;}}}if(event.defaultPrevented||event.altKey||event.shiftKey||!['Delete','Backspace'].includes(event.key)||target?.closest?.('.xterm,[data-input-owner],[contenteditable=true]'))return;if(event.repeat||document.getSelection()?.toString()||event.getModifierState?.('AltGraph'))return;const id=event.ctrlKey||event.metaKey?'visualize.removeSelectionWithContents':'visualize.removeSelection';if(!registry.availability(id).enabled)return;event.preventDefault();event.stopPropagation();Promise.resolve(registry.execute(id,{route:'keyboard'})).catch(error=>workspace.status(error.message,'error'));});VISUALIZE_BOUND_STAGE_KEYBOARD.add(stage);}
  const contextualActions=[
    ['visualize.exploreGraph','Explore neighbors / استكشاف الجوار',()=>explore('start'),()=>binding.activeView()==='GRAPH'&&adapter.model.selection.size>0],
    ['visualize.expandGraphExplore','Expand exploration / توسيع الاستكشاف',()=>explore('expand'),()=>binding.activeView()==='GRAPH'&&!!exploration&&exploration.mapId===adapter.activeMapId],
    ['visualize.graphOverview','Return to overview / عودة إلى العرض العام',()=>explore('overview'),()=>binding.activeView()==='GRAPH'&&!!exploration&&exploration.mapId===adapter.activeMapId],
    ['visualize.pathEarlier','Earlier step / تقديم الخطوة',()=>registry.execute('visualize.pathMoveStep',{...commandPayload(),representationId:[...adapter.model.selection][0],representationIds:[...adapter.model.selection],direction:'up'}),()=>binding.activeView()==='PATH'&&adapter.model.selection.size>0],
    ['visualize.pathLater','Later step / تأخير الخطوة',()=>registry.execute('visualize.pathMoveStep',{...commandPayload(),representationId:[...adapter.model.selection][0],representationIds:[...adapter.model.selection],direction:'down'}),()=>binding.activeView()==='PATH'&&adapter.model.selection.size>0],
    ['visualize.treeNest','Nest first selection under second / إسناد الأول للثاني',()=>registry.execute('visualize.treeReparentWorking',{representationId:[...adapter.model.selection][0],parentRepresentationId:[...adapter.model.selection][1]}),()=>binding.activeView()==='TREE'&&adapter.model.selection.size===2],
    ['visualize.treeRoot','Make root / جعلها جذرًا',()=>registry.execute('visualize.tree.chooseParent',{rootOnly:true}),()=>binding.activeView()==='TREE'&&adapter.model.selection.size===1],
    ['visualize.zoomIn','Zoom in / تكبير',()=>binding.activeView()==='PATH'?orderedPathView.zoom(1.2):spatialView.zoom(1.2),()=>binding.activeView()!=='TREE'],
    ['visualize.zoomOut','Zoom out / تصغير',()=>binding.activeView()==='PATH'?orderedPathView.zoom(1/1.2):spatialView.zoom(1/1.2),()=>binding.activeView()!=='TREE']
  ]         ;
  for(const [id,label,run,available] of contextualActions)register(registry,id,label,run,()=>available()||'Select the appropriate working view and objects');
  workspace.toolbar([...workspace.toolbarIds,...contextualActions.map(row=>row[0])]);
  treeAuthoring=mountTreeAuthoring({adapter,registry,workspace,activeView:binding.activeView,refresh:()=>render()});
  const renderWithAids=()=>{render();workspace.workbenchAids(stage,'.vis-spatial-overlay,.vis-pathlegend');(window       ).CEPFoundation?.spatialTools?.navigator?.sync();};
  // Tree owns a hierarchy and a scrollport, not arbitrary XY coordinates.
  // Expand only ancestors needed to expose the actual pasted result.
  const revealTreePasteResult=(resultIds         ,retainFocus        )=>{
    const ids=[...new Set(resultIds)],parents=new Map(adapter.model.nodes.map(n=>[n.id,n.presentationState?.localTreeParentId||'']));
    let expanded=false;
    for(const id of ids){const seen=new Set([id]);let parent=parents.get(id);while(parent&&!seen.has(parent)){seen.add(parent);expanded=collapsedGroups.delete(parent)||expanded;parent=parents.get(parent);}}
    if(expanded){const before={top:body.scrollTop,left:body.scrollLeft};renderTree();body.scrollTop=before.top;body.scrollLeft=before.left;}
    const id=ids.find(id=>treeLogicalRows.some(item=>String(item.node.representationId||item.node.id)===id));if(!id)return false;
    const find=()=>body.querySelector             ('[data-visualize-select="'+CSS.escape(id)+'"]');
    if(!find())treeWindow?.reveal(id);const target=find();if(!target)return false;
    if(retainFocus)target.focus({preventScroll:true});
    revealViewportTarget(target,{scope:body});return true;
  };
  const revealContext=(id       )=>{
    if(binding.activeView()!=='TREE'||treeWindow?.reveal(id))return;
    const row=body.querySelector             (`[data-vis-row="${CSS.escape(id)}"]`);if(row)revealViewportTarget(row,{scope:body});
  };
  const treeNavigationView    ={presentationOnly:true,navigationOnly:true,navigationScope:'TREE',get host(){return body;},get svg(){return body;},get model(){return adapter.model;},navigationPort:()=>orderedNavigationPort({host:body,scrollRoot:body,records:()=>treeLogicalRows.filter(item=>treeSelectableIds.has(String(item.node.representationId||item.node.id))).map(item=>({id:String(item.node.representationId||item.node.id),label:item.node.label||item.node.title||item.node.id,kind:'node'})),selected:()=>treeLogicalRows.filter(item=>adapter.model.selection.has(String(item.node.representationId||item.node.id))).map(item=>({id:String(item.node.representationId||item.node.id),label:item.node.label||item.node.id,kind:'node'})),reveal:row=>{if(!treeLogicalRows.some(item=>String(item.node.representationId||item.node.id)===row.id))return false;if(treeWindow?.reveal(row.id))return true;const target=body.querySelector             ('[data-vis-row="'+CSS.escape(row.id)+'"]');if(!target)return false;const a=target.getBoundingClientRect(),b=body.getBoundingClientRect();body.scrollTop+=(a.top+a.height/2-b.top-b.height/2)/(b.height/(body.offsetHeight||b.height||1));return true;}}),nodeElement:(id       )=>body.querySelector('[data-vis-row="'+CSS.escape(id)+'"]'),callbacks:{select:ids=>registry.execute('visualize.select',{representationIds:ids,action:'replace',route:'tree-connection-selection'})},render:refreshSelection,clearSelection:()=>registry.execute('visualize.select',{representationIds:[],action:'replace',route:'tree-selection-clear'}),setSelectedEdge:()=>{}};
  renderWithAids();
  return {render:renderWithAids,refresh:refreshSelection,revealContext,navigationView:()=>binding.activeView()==='TREE'?treeNavigationView:binding.activeView()==='PATH'?orderedPathView:spatialView,spatial:()=>binding.activeView()==='TREE'?null:binding.activeView()==='PATH'?orderedPathView:spatialView,activeView:binding.activeView,sharedSpatialOwner:adapter.model.interactionKernel.ownerId,spatialViewId:spatialView.instanceId};
}
