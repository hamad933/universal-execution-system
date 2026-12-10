import {defineContextDescriptorProvider} from '../foundation/global/context-descriptor-contract.js';
import {productText as T} from '../foundation/global/preferences/language-policy.js';

const priorContextCarriers=new WeakMap<object,HTMLElement>();
/** Adopt the actual accepted RIGHT region for auxiliary/mixed objects. Domain
 * node inspectors retain their existing facts; no hidden donor sheet competes. */
export function projectSpatialTypedInspector(container:HTMLElement,foundation:any=(globalThis as any).CEPFoundation){
  const assembly=foundation?.wave3Assembly,host=assembly?.contextInspector,view=foundation?.spatialTools?.view?.(),refs=view?.model.selectionKernel.selectedRefs()||[];
  if(!container||!assembly||!host)return false;
  const authoredLabEdge=foundation.consumer==='labs'&&refs.length===1&&refs[0].kind==='edge';
  if(authoredLabEdge||refs.length<=1&&!refs.some(ref=>ref.kind!=='node')){if(assembly.contextContainer===container&&priorContextCarriers.has(assembly))assembly.contextContainer=priorContextCarriers.get(assembly);delete container.dataset.spatialTypedInspector;return false;}
  if(!host.providerIds().includes('spatial-context'))host.registerProvider(defineContextDescriptorProvider({id:'spatial-context',family:'spatial',owner:'SpatialContextDescriptorProvider',isApplicable:()=>!!foundation.spatialTools?.view()?.model.selectionKernel.selectedRefs().length,describe:()=>spatialTypedContextDescriptor(foundation.spatialTools.view().model,{commands:foundation.registry,actionIds:foundation.spatialTools.actions(),semanticRefs:foundation.spatialTools.semanticRefs?.(),domainOwner:foundation.m0Composition?.domain?.owner||'SpatialSelectionNavigationKernel'})}));
  if(assembly.contextContainer!==container){if(assembly.contextContainer){priorContextCarriers.set(assembly,assembly.contextContainer);assembly.contextContainer.hidden=true;}assembly.contextContainer=container;}
  container.hidden=false;container.inert=false;container.removeAttribute('aria-hidden');container.dataset.spatialTypedInspector='true';assembly.refreshContext();return true;
}

export function spatialSelectionCommandActions(commands,actionIds:string[]=[]){
  return [...new Set(actionIds)].map(id=>{const command=commands?.commands?.get(id),allowed=commands?.availability(id);if(!command)return null;const labels=String(command.label).split(' / '),ar=labels.find(label=>/[\u0600-\u06ff]/.test(label)),en=labels.find(label=>!/[\u0600-\u06ff]/.test(label));return {id,label:T(ar||command.label,en||command.label),enabled:allowed.enabled,reason:allowed.reason,payload:{route:'context-inspector'}};}).filter(Boolean);
}

/** Typed selection facts come from the registered active projection. They do
 * not confer canonical relation ownership or new mutation permissions. */
export function spatialTypedContextDescriptor(model,{commands=null,actionIds=[],domainOwner='SpatialSelectionNavigationKernel',semanticRefs=null}:any={}){
  const receipt=model.selectionReceipt('typed-context-inspector-read'),refs=semanticRefs||receipt.selectedRefs||[],nodes=new Map(model.nodes.map(node=>[node.id,node])),edges=new Map(model.edges.map(edge=>[edge.id,edge])),collections=new Map(model.collections.map(group=>[group.id,group])),kind=ref=>ref.kind==='phase'?T('مرحلة','Phase'):ref.kind==='node'?T('عقدة','Node'):ref.kind==='edge'?T('علاقة','Relationship'):T('مجموعة','Collection'),record=ref=>ref.kind==='phase'?nodes.get(ref.projectionId):ref.kind==='node'?nodes.get(ref.id):ref.kind==='edge'?edges.get(ref.id):collections.get(ref.id),primary=refs.length===1?refs[0]:null,item:any=primary?record(primary):null;
  const fields=[{id:'selected-count',label:T('العناصر المحددة','Selected objects'),value:refs.length},{id:'node-count',label:T('العقد','Nodes'),value:refs.filter(ref=>ref.kind==='node').length},...(refs.some(ref=>ref.kind==='phase')?[{id:'phase-count',label:T('المراحل','Phases'),value:refs.filter(ref=>ref.kind==='phase').length}]:[]),{id:'edge-count',label:T('العلاقات','Relationships'),value:refs.filter(ref=>ref.kind==='edge').length},{id:'collection-count',label:T('المجموعات','Collections'),value:refs.filter(ref=>ref.kind==='collection').length},{id:'selected-ids',label:T('معرفات الأهداف بأنواعها','Typed target IDs'),value:refs.map(ref=>ref.kind+':'+ref.id).join('\n'),technical:true},{id:'active-mode',label:T('الوضع','Mode'),value:receipt.activeMode,technical:true}];
  if(primary)fields.push({id:'target-kind',label:T('نوع الهدف','Target kind'),value:kind(primary)},{id:'target-id',label:T('المعرف','ID'),value:primary.id,technical:true});
  if(primary?.kind==='edge'&&item)fields.push({id:'source-id',label:T('المصدر','Source'),value:String(item.source),technical:true},{id:'target-endpoint',label:T('الوجهة','Target'),value:String(item.target),technical:true});
  if(primary?.kind==='collection'&&item)fields.push({id:'member-count',label:T('الأعضاء','Members'),value:item.nodeIds.length});
  const actions=spatialSelectionCommandActions(commands,actionIds);
  return {id:`spatial-typed:${receipt.activeMode}:${receipt.revision}`,providerId:'spatial-context',family:'spatial',subject:primary?kind(primary)+' · '+String(item?.name||item?.label||item?.type||primary.id):refs.length+' '+T('عناصر محددة','selected objects'),eyebrow:T('سياق التحديد المكاني','Spatial selection context'),summary:T('أهداف التحديد الحالي؛ تبقى التعديلات لدى مالكها وصلاحياتها الفعلية.','Current selection targets; edits retain their actual owner and permissions.'),domainOwner,revisionToken:`selection:${receipt.revision}|history:${model.history.length}`,lenses:[{id:'selection',label:T('التحديد','Selection'),tabs:[{id:'objects',label:T('الأهداف','Targets'),fields,actions}]}]};
}

export function createSpatialContextProvider({spatialModel,relationAdapter,resolveSpatialModel=()=>spatialModel,commands=null,actionIds=()=>[]}:{spatialModel:any;relationAdapter:any;resolveSpatialModel?:()=>any;commands?:any;actionIds?:()=>string[]}){
  if(!spatialModel||!spatialModel.selectionKernel||typeof spatialModel.selectionReceipt!=='function')throw Error('SPATIAL_MODEL_REQUIRED');
  if(!relationAdapter||typeof relationAdapter.project!=='function')throw Error('RELATION_DOMAIN_ADAPTER_REQUIRED');
  const selected=()=>[...resolveSpatialModel().selection];
  return defineContextDescriptorProvider({
    id:'spatial-context',
    family:'spatial',
    owner:'SpatialContextDescriptorProvider',
    isApplicable:()=>resolveSpatialModel().selectionKernel.selectedRefs().length>0,
    describe:()=>{
      const current=resolveSpatialModel();if(current.selectionKernel.selectedRefs().length>1||current.selectionKernel.selectedRefs().some(ref=>ref.kind!=='node'))return spatialTypedContextDescriptor(current,{commands,actionIds:actionIds()});
      const ids=selected(),receipt=current.selectionReceipt('context-inspector-read'),selectedIds=new Set(ids),nodes=current.nodes.filter(node=>selectedIds.has(node.id)),relations=relationAdapter.project().filter(record=>selectedIds.has(record.source)||selectedIds.has(record.target));
      return {
        id:`spatial:${receipt.activeMode}:${receipt.revision}`,
        providerId:'spatial-context',
        family:'spatial',
        subject:ids.length===1?(nodes[0]?.label||ids[0]):`${ids.length} selected objects`,
        eyebrow:'Spatial context',
        summary:'Read-only active Spatial selection and records from the supplied relation owner.',
        domainOwner:`${receipt.ownerId} + ${relationAdapter.owner}`,
        revisionToken:`selection:${receipt.revision}|relations:${relationAdapter.version}`,
        lenses:[
          {id:'selection',label:'Selection',tabs:[
            {id:'objects',label:'Objects',actions:spatialSelectionCommandActions(commands,actionIds()),fields:[
              {id:'selected-count',label:'Selected objects',value:ids.length,technical:true},
              {id:'selected-ids',label:'Selected IDs',value:ids.join(', '),technical:true},
              {id:'focus-id',label:'Focus',value:receipt.focusId||'',technical:true},
              {id:'active-mode',label:'Mode',value:receipt.activeMode||spatialModel.activeMode||'',technical:true}
            ]}
          ]},
          {id:'relations',label:'Relations',tabs:[
            {id:'linked',label:'Linked',emptyMessage:'No canonical relationships touch the active selection',fields:[
              {id:'relation-count',label:'Canonical relations',value:relations.length,technical:true},
              {id:'relation-ids',label:'Relation IDs',value:relations.map(record=>record.id).join(', '),technical:true},
              {id:'relation-version',label:'Relation version',value:relationAdapter.version,technical:true}
            ]}
          ]}
        ]
      };
    }
  });
}
