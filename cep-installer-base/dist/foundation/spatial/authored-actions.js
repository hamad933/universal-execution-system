import {authoredNodeTerminalEligible} from '../../adapters/runs/authored-input.js';
import {productText as T} from '../global/preferences/language-policy.js';
const replayLabelHistory=(domain    ,action       ,scope=null)=>{const done      =[],undone      =[];for(const receipt of domain.receipts.filter(r=>r.action===action&&(!scope||r.scope===undefined||r.scope===scope))){if(receipt.historyKind==='undo'){const entry=done.pop();if(entry)undone.push(entry);}else if(receipt.historyKind==='redo'){const entry=undone.pop();if(entry)done.push(entry);}else{done.push(receipt);undone.length=0;}}return {done,undone};};
/** Thin domain command adapters. Editing presentation and focus remain in WorkspaceFoundation. */
export const selectedAuthoredNode=(domain    )=>{const selection=domain.selectionContext?.()||domain.selection||{};if(['branch','edge','missing','LINK','relation','phase'].includes(selection.kind))return null;const nodes=domain.relations?.nodes||domain.definition?.tasks||domain.definition?.phases?.flatMap(phase=>phase.elements||[])||[];return nodes.find(node=>node.id===selection.id)||null;};
// Exact authored double-click dispatch, after the pointer projection settles.
export function openAuthoredSpatialNode(surface,domain,id,context                ={}){
 const f=window.CEPFoundation;
 if(f?.consumer!==surface||f?.m0Composition?.domain!==domain)return;
 if(context.route!=='pointer-doubleclick'||authoredNodeTerminalEligible(surface,selectedAuthoredNode(domain))){void f.nodeSessionRoute?.activate?.({nodeId:id,route:context.route||'node-body-open'});return;}
 const version=domain.version,view=f.spatialTools?.view?.();
 queueMicrotask(()=>{if(window.CEPFoundation!==f||f.consumer!==surface||f.m0Composition?.domain!==domain||f.spatialTools?.view?.()!==view||domain.version!==version||selectedAuthoredNode(domain)?.id!==id)return;const refs=view?.model?.selectionKernel?.selectedRefs?.()||[];if(refs.length!==1||refs[0].kind!=='node'||refs[0].id!==id||f.registry.availability(surface+'.renameNode')?.enabled!==true)return;void Promise.resolve(f.registry.execute(surface+'.renameNode',{id,expectedVersion:version,route:'pointer-doubleclick'})).catch(error=>f.workspace.status(error.message,'error'));});
}
export function mountAuthoredSpatialActions({surface,domain,workspace,registry}    ){
 const selected=()=>selectedAuthoredNode(domain);
 const renameTarget=()=>{const selection=domain.selectionContext?.();return surface==='scenarios'&&selection?.kind==='phase'?domain.definition.phases.find(phase=>phase.id===selection.id):selected();};
 const phaseSelected=()=>surface==='scenarios'&&domain.selectionContext?.()?.kind==='phase';
 const labelFor=(node,phase=phaseSelected())=>phase?(node?.name||node?.title||node?.id):surface==='enterprise'?(node?.label||node?.name||node?.id):(node?.title||node?.label||node?.name||node?.id);
 const renameScope=()=>JSON.stringify([surface,domain.workingStateId??null,domain.definition?.id??domain.enterpriseId??null,domain.definition?.revision??domain.revisionId??null]);
 const currentOwner=()=>window.CEPFoundation?.consumer===surface&&window.CEPFoundation?.m0Composition?.domain===domain;
 const labelHistory=()=>replayLabelHistory(domain,surface+'.labelEdit',renameScope());
 const renameMutable=()=>!domain.pendingPublication&&!domain.publicationPending&&domain.storageState!=='unavailable'&&!['PUBLISHED'].includes(domain.lifecycle||domain.authoring)&&!!renameTarget();
 const renameAnchor=id=>{
  const phase=phaseSelected(),escaped=CSS.escape(id),selector=phase?`[data-phase-name="${escaped}"],[data-node="phase:${escaped}"]`:`[data-node="${escaped}"]`,visible=node=>node?.isConnected&&!node.closest('[hidden],[inert],[aria-hidden=true]')&&node.getClientRects().length>0;
  const active=document.activeElement?.closest?.(selector);if(visible(active))return active;
  const view=window.CEPFoundation?.spatialTools?.view?.(),stage=view?.svg?.querySelector(selector);if(visible(stage))return stage;
  return [...document.querySelectorAll('#centerPane '+selector.split(',').join(',#centerPane ')+',#domainLeftRegion '+selector.split(',').join(',#domainLeftRegion '))].find(visible)||null;
 };
 if(surface==='labs'){
  for(const redo of [false,true])registry.register('labs.'+(redo?'redoRelationship':'undoRelationship'),domain.owner,redo?T('إعادة العلاقة','Redo relationship'):T('التراجع عن العلاقة','Undo relationship'),async()=>{domain.restoreRelationship(redo);const receipt=await domain.saveDraft();(window       ).CEPFoundation.m0Composition.presentation.refresh();return receipt;},()=>domain.lifecycle!=='PUBLISHED'&&!domain.pendingPublication&&!domain.publicationPending&&!!domain.relationshipHistoryTarget(redo)||T('لا توجد خطوة علاقة صالحة للأهداف الحالية.','No relationship history step is available for the current targets.'));
  const edge=()=>domain.selectionContext?.()?.kind==='branch'?domain.selectionContext().object:null;
  registry.register('labs.edgeLabel',domain.owner,T('تحرير عنوان الوصلة','Edit connector label'),async(payload    ={})=>{
   const record=domain._edges().find(e=>e.id===(payload.id||edge()?.id));if(!record)return {ok:false,code:'LAB_EDGE_NOT_FOUND'};
   const version=payload.expectedVersion??domain.version;
   if(typeof payload.label!=='string'){const operationId=crypto.randomUUID();workspace.inlineEdit({title:T('عنوان الوصلة','Connector label'),value:record.label||'',allowEmpty:true,anchor:()=>document.querySelector(`[data-edge="edge:${CSS.escape(record.id)}"] [data-relation-label],[data-edge="edge:${CSS.escape(record.id)}"]`),commit:label=>registry.execute('labs.edgeLabel',{id:record.id,expectedVersion:version,operationId,label,route:'inline-edge-label'})});return {ok:true,status:'INLINE_EDGE_EDITOR_OPENED'};}
   const prior=payload.operationId&&domain.receipts.find(r=>r.action==='labs.edgeLabel'&&r.operationId===payload.operationId);if(version!==domain.version&&!(prior?.version===domain.version&&prior.id===record.id&&prior.after===payload.label))return {ok:false,code:'STALE_EDGE_REVISION'};const before=record.label||'';
   if(!prior){domain.author({op:'updateEdge',edgeId:record.id,patch:{label:payload.label},expectedVersion:version});domain.receipts.push({action:'labs.edgeLabel',id:record.id,before,after:payload.label,version:domain.version,operationId:payload.operationId||crypto.randomUUID(),historyKind:payload.historyKind||'apply'});}
   const receipt=await domain.saveDraft();if(receipt.persisted!==true)return {ok:false,code:'EDGE_LABEL_SAVE_UNCONFIRMED'};(window       ).CEPFoundation.m0Composition.presentation.refresh();return {ok:true,receipt};
  },()=>!!edge()&&!['PUBLISHED'].includes(domain.lifecycle)&&!domain.pendingPublication);
  for(const redo of [false,true])registry.register('labs.'+(redo?'redoEdgeLabel':'undoEdgeLabel'),domain.owner,redo?T('إعادة عنوان الوصلة','Redo connector label'):T('التراجع عن عنوان الوصلة','Undo connector label'),()=>{const entry=replayLabelHistory(domain,'labs.edgeLabel')[redo?'undone':'done'].at(-1);return registry.execute('labs.edgeLabel',{id:entry.id,label:redo?entry.after:entry.before,expectedVersion:domain.version,historyKind:redo?'redo':'undo',route:'edge-label-history'});},()=>{const entry=replayLabelHistory(domain,'labs.edgeLabel')[redo?'undone':'done'].at(-1);return !!entry&&entry.id===edge()?.id&&edge().label===(redo?entry.before:entry.after)&&domain.lifecycle!=='PUBLISHED';});
 }
 if(surface==='scenarios')for(const redo of [false,true])registry.register('scenarios.'+(redo?'redoRelationship':'undoRelationship'),domain.owner,redo?T('إعادة العلاقة','Redo relationship'):T('التراجع عن العلاقة','Undo relationship'),async()=>{const adapter=domain.relationAdapter;if(!adapter?.[redo?'redo':'undo']())return {ok:false,code:'RELATION_HISTORY_EMPTY'};const receipt=await domain.saveDraft();(window       ).CEPFoundation.m0Composition.presentation.refresh();return receipt;},()=>domain.lifecycle!=='PUBLISHED'&&!!domain.relationAdapter?.[redo?'future':'history']?.length);
 const mutable=()=>!domain.pendingPublication&&!domain.publicationPending&&!['PUBLISHED'].includes(domain.lifecycle||domain.authoring)&&!!selected();
 const sourceScope=()=>domain.definition?.id||domain.enterpriseId;
 registry.register(surface+'.position',domain.owner,T('موضع العقدة','Node position'),(payload    ={})=>{
  const node=selected(),targetId=payload.id||node?.id;if(!targetId)return {ok:false,code:'NODE_SELECTION_REQUIRED'};if(targetId!==node?.id)return {ok:false,code:'NODE_SELECTION_CHANGED'};if(payload.expectedVersion!==undefined&&payload.expectedVersion!==domain.version)return {ok:false,code:'STALE_NODE_REVISION'};
  const elements=[...document.querySelectorAll            ('#centerPane [data-node]')],positions=Object.fromEntries(elements.map(e=>{const parts=e.getAttribute('transform')?.match(/translate\(\s*(-?[\d.]+)[, ]+(-?[\d.]+)/);return [e.dataset.node,parts?{x:Number(parts[1]),y:Number(parts[2])}:{x:0,y:0}];}));
  const frame=domain.spatialPresentation?.[sourceScope()]||{positions};
  if(Number.isFinite(payload.x)&&Number.isFinite(payload.y)){if(Math.abs(payload.x)>100000||Math.abs(payload.y)>100000)return {ok:false,code:'POSITION_OUT_OF_BOUNDS'};domain.setSpatialPlacement(sourceScope(),{...frame,positions:{...positions,...frame.positions,[targetId]:{x:payload.x,y:payload.y}}});return domain.workingPersistenceBinding?.flush().then(receipt=>{(window       ).CEPFoundation.m0Composition.presentation?.refresh?.();return receipt;});}
  const anchor=()=>document.querySelector(`[data-node="${CSS.escape(targetId)}"]`),point=frame.positions[targetId]||positions[targetId]||{x:0,y:0},baseVersion=domain.version;
  workspace.picker(T('موضع العقدة','Node position'),`<form data-position-form><label>X <input name="x" type="number" value="${point.x}" required></label><label>Y <input name="y" type="number" value="${point.y}" required></label><button class="btn">${T('تطبيق','Apply')}</button><output role="status"></output></form>`,{invoker:anchor(),onMount:host=>host.querySelector('form').onsubmit=async event=>{event.preventDefault();try{const receipt=await registry.execute(surface+'.position',{id:targetId,expectedVersion:baseVersion,x:Number(host.querySelector('[name=x]').value),y:Number(host.querySelector('[name=y]').value),route:'position-control'});if(receipt?.ok===false)throw Error(receipt.code);workspace.closeMenu();}catch(failure){host.querySelector('output').textContent=failure.message;}}});return {ok:true,host:'ANCHORED_POSITION_CONTROL'};
 },()=>mutable());
 registry.register(surface+'.renameNode',domain.owner,T('إعادة تسمية العقدة','Rename node'),async(payload    ={})=>{
  const node=renameTarget(),targetId=payload.id||node?.id,phase=phaseSelected(),scope=renameScope();
  if(!currentOwner()||payload.scope!==undefined&&payload.scope!==scope)return {ok:false,code:'STALE_NODE_SCOPE'};
  if(!renameMutable()||!node||targetId!==node.id)return {ok:false,code:'NODE_SELECTION_CHANGED'};
  const version=payload.expectedVersion??domain.version;
  if(typeof payload.label!=='string'){const operationId=crypto.randomUUID();workspace.inlineEdit({title:T('إعادة تسمية العقدة','Rename node'),value:labelFor(node,phase),anchor:()=>currentOwner()&&renameScope()===scope?renameAnchor(targetId):null,commit:label=>registry.execute(surface+'.renameNode',{id:targetId,scope,expectedVersion:version,operationId,label,route:'inline'})});return {ok:true,status:'INLINE_EDITOR_OPENED'};}
  if(!payload.label.trim()||payload.label.length>500)return {ok:false,code:'NODE_LABEL_REQUIRED'};
  const label=surface==='enterprise'?payload.label.trim():payload.label,kind=payload.historyKind||'apply',before=labelFor(node,phase);
  if(!['apply','undo','redo'].includes(kind))return {ok:false,code:'NODE_LABEL_HISTORY_KIND_INVALID'};
  const prior=payload.operationId&&domain.receipts.find(r=>r.action===surface+'.labelEdit'&&r.operationId===payload.operationId);
  if(prior&&(prior.id!==targetId||prior.scope!==undefined&&prior.scope!==scope||prior.after!==label||prior.historyKind!==kind||prior.version!==domain.version||before!==label))return {ok:false,code:'NODE_LABEL_OPERATION_CONFLICT'};
  if(!prior&&domain.version!==version)return {ok:false,code:'STALE_NODE_REVISION'};
  if(!prior&&kind!=='apply'){const entry=labelHistory()[kind==='redo'?'undone':'done'].at(-1);if(!entry||entry.id!==targetId||before!==(kind==='redo'?entry.before:entry.after)||label!==(kind==='redo'?entry.after:entry.before))return {ok:false,code:'NODE_LABEL_HISTORY_STALE'};}
  if(!prior&&kind==='apply'&&before===label)return {ok:true,changed:false,id:targetId};
  if(!prior){
   if(surface==='enterprise')domain.renameObject({id:targetId,label,expectedVersion:version});
   else domain.author(surface==='labs'?{op:'updateTask',taskId:targetId,patch:{title:label},expectedVersion:version}:phase?{op:'updatePhase',phaseId:targetId,patch:{name:label},expectedVersion:version}:{op:'updateElement',phaseId:domain.definition.phases.find(p=>p.elements.some(e=>e.id===targetId))?.id,elementId:targetId,patch:{title:label},expectedVersion:version});
   const actual=phase?domain.definition.phases.find(p=>p.id===targetId):surface==='enterprise'?domain.relations.nodes.find(n=>n.id===targetId):surface==='labs'?domain.definition.tasks.find(t=>t.id===targetId):domain.definition.phases.flatMap(p=>p.elements).find(e=>e.id===targetId);
   if(labelFor(actual,phase)!==label)return {ok:false,code:'NODE_LABEL_MUTATION_UNCONFIRMED'};
   domain.receipts.push({action:surface+'.labelEdit',scope,id:targetId,before,after:label,version:domain.version,historyKind:kind,operationId:payload.operationId||crypto.randomUUID()});
  }
  const receipt=await domain.saveDraft(domain.workingStateId||'current');if(receipt?.persisted!==true||receipt.readback!==true)return {ok:false,code:'NODE_LABEL_SAVE_UNCONFIRMED',receipt};
  if(!currentOwner()||renameScope()!==scope)return {ok:false,code:'STALE_NODE_SCOPE_AFTER_SAVE',receipt};
  window.CEPFoundation.m0Composition.presentation?.refresh?.();return {ok:true,receipt,id:targetId,changed:!prior};
 },()=>renameMutable());
 for(const redo of [false,true])registry.register(surface+(redo?'.redoLabel':'.undoLabel'),domain.owner,redo?T('إعادة العنوان','Redo label'):T('التراجع عن العنوان','Undo label'),()=>{const entry=labelHistory()[redo?'undone':'done'].at(-1);return registry.execute(surface+'.renameNode',{id:entry.id,scope:renameScope(),label:redo?entry.after:entry.before,expectedVersion:domain.version,historyKind:redo?'redo':'undo',route:'label-history'});},()=>{const entry=labelHistory()[redo?'undone':'done'].at(-1),node=renameTarget();return renameMutable()&&entry?.id===node?.id&&labelFor(node)===(redo?entry.before:entry.after);});
 document.addEventListener('keydown',event=>{
  const active=window.CEPFoundation;
  if(event.key!=='F2'||event.isComposing||event.getModifierState?.('AltGraph')||event.defaultPrevented||event.repeat||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||active?.consumer!==surface||active?.m0Composition?.domain!==domain||!renameMutable())return;
  const hit=(event.target                )?.closest?.('#centerPane,#domainLeftRegion,#domainContext');
  if(!hit||(event.target                )?.closest?.('input,textarea,select,[contenteditable=true],.xterm,[data-input-owner],[role=dialog],[role=menu]'))return;
  const target=renameTarget(),view=active.spatialTools?.view?.(),refs=view?.model?.selectionKernel?.selectedRefs?.()||[];
  if(!target||refs.length!==1||refs[0].kind!=='node'||![target.id,'phase:'+target.id].includes(refs[0].id)||registry.availability(surface+'.renameNode')?.enabled===false)return;
  const focused=(event.target                )?.closest?.('[data-node],[data-phase-name]');if(focused&&![target.id,'phase:'+target.id].includes(focused.getAttribute('data-node')||focused.getAttribute('data-phase-name')))return;
  event.preventDefault();event.stopPropagation();void Promise.resolve(registry.execute(surface+'.renameNode',{id:target.id,scope:renameScope(),route:'keyboard'})).catch(error=>workspace.status(error.message,'error'));
 });
}
