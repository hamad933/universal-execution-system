import {createPointerDropIndicator} from '../global/drop-indicator.js';
import {structuredBlockSideGutter} from '../collection/collection-marquee-bridge.js';
import type {StructuredBlock,StructuredDocument} from '../structured.js';
import type {StructuredViewPreferences} from './presentation-bridge.js';
import type {StructuredInputKeymapOwner} from './input-keymap.js';
import {transformCodeAnnotations,resolveCodeLanguageState} from './code-block.js';
import {
  STRUCTURED_SHARED_COMMAND_IDS,
  StructuredDocumentDomainAdapter,
  STRUCTURED_TREE_KERNEL,
  STRUCTURED_MUTATION_KERNEL,
  StructuredCommandAvailabilityOwner
} from '../structured.js';
import {SemanticCommandBus,SEMANTIC_COMMAND_BUS_OWNER} from '../global/commands.js';
import {GlobalInputKeymapOwner,GLOBAL_INPUT_KEYMAP_OWNER} from '../global/input-keymap.js';
import {InputDirectionResolver} from '../global/input-direction.js';
import {localeDirection,resolveSystemLocale} from '../global/preferences/language-policy.js';
import {StructuredSelectionKernel} from './selection-kernel.js';
import {StructuredRichContentOwner} from './rich-content.js';
import {StructuredBlockRenderer} from './block-renderer.js';
import {StructuredPresentationBridge,structuredInteractionGapKey,STRUCTURED_INTERACTION_PRESENTATION_CONTRACT,invalidateStructuredMeasuredPaint} from './presentation-bridge.js';

import {beginStructuralViewportMutation,commitStructuralViewportMutation,finishStructuralViewportMutation,structuredDragScrollPort,writeViewportScroll,revealViewportTarget} from '../global/viewport-intent.js';
const clone=value=>structuredClone(value);
const CLIPBOARD_COMMANDS=Object.freeze(['document.copy','document.cut','document.paste']);
const STRUCTURED_COMMAND_IDS=Object.freeze([...STRUCTURED_SHARED_COMMAND_IDS,...CLIPBOARD_COMMANDS]);
const CONTENT_PATCH_KEYS=new Set(['html','title','titleHtml','codeText','open','annotations','language','languageMode']);
const FORMAT_PATCH_KEYS=new Set(['align','dir','bg','background']);
const CODE_ANNOTATION_KINDS=new Set(['color','highlight','bold','italic','underline','strike']);
const HTML_CONTENT_BLOCK_TYPES=new Set(['paragraph','h2','h3','bullet','number','callout','quote','reference']);

export const STRUCTURED_SURFACE_HOST_CONTRACT=Object.freeze({
  id:'StructuredSurfaceHost',
  version:'1.2.0',
  compatibility:'SEMVER',
  owner:'Structured Family Presentation/Orchestration',
  policyRevision:'structured-surface-host-od054-gap-routing-r3',
  canonicalTruthOwnership:false
});

const isPlainObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const exactPrototype=(value,prototype)=>!!value&&Object.getPrototypeOf(value)===prototype;

const assertCanonicalCommandBus=commands=>{
  if(!exactPrototype(commands,SemanticCommandBus.prototype)||!(commands.commands instanceof Map)||typeof commands.execute!=='function'||typeof commands.availability!=='function')throw Error('CANONICAL_SEMANTIC_COMMAND_BUS_REQUIRED');
  return true;
};

const assertCanonicalGlobalInputOwner=(owner,commands)=>{
  if(!exactPrototype(owner,GlobalInputKeymapOwner.prototype)||owner.owner!==GLOBAL_INPUT_KEYMAP_OWNER)throw Error('CANONICAL_GLOBAL_INPUT_KEYMAP_OWNER_REQUIRED');
  if(owner.commands!==commands)throw Error('GLOBAL_INPUT_KEYMAP_COMMAND_BUS_MISMATCH');
  return true;
};

const assertCanonicalAdapterGraph=(adapter,{requireInput=false,commands=null,globalInputKeymapOwner=null}={})=>{
  if(!exactPrototype(adapter,StructuredDocumentDomainAdapter.prototype))throw Error('CANONICAL_STRUCTURED_DOMAIN_ADAPTER_REQUIRED');
  const criticalMethods=['assertCanonicalMutationOwner','assertCanonicalTransactionOwner','assertCanonicalClipboardOwner','assertCanonicalActionDescriptorOwner','assertCanonicalDragDropOwner','assertCanonicalInputKeymapOwner','attachInputKeymap','bindSharedCommands','bindSemanticCommands','updateBlock','_allocateCommandBlockId'];
  for(const method of criticalMethods)if(adapter[method]!==StructuredDocumentDomainAdapter.prototype[method])throw Error(`STRUCTURED_DOMAIN_ADAPTER_CANONICAL_METHOD_DRIFT:${method}`);
  adapter.assertCanonicalMutationOwner();
  adapter.assertCanonicalTransactionOwner();
  adapter.assertCanonicalClipboardOwner();
  adapter.assertCanonicalActionDescriptorOwner();
  adapter.assertCanonicalDragDropOwner();
  if(adapter.treeKernel!==STRUCTURED_TREE_KERNEL)throw Error('SECOND_STRUCTURED_TREE_KERNEL_DETECTED');
  if(adapter.mutationKernel!==STRUCTURED_MUTATION_KERNEL)throw Error('SECOND_STRUCTURED_MUTATION_OWNER_DETECTED');
  if(!(adapter.commandAvailabilityOwner instanceof StructuredCommandAvailabilityOwner)||adapter.commandAvailabilityOwner.adapter!==adapter)throw Error('SECOND_STRUCTURED_COMMAND_AVAILABILITY_OWNER_DETECTED');
  if(!(adapter.selection instanceof StructuredSelectionKernel)||adapter.selection.treeKernel!==adapter.treeKernel)throw Error('SECOND_STRUCTURED_SELECTION_OWNER_DETECTED');
  if(!(adapter.inputDirectionResolver instanceof InputDirectionResolver))throw Error('SECOND_INPUT_DIRECTION_RESOLVER_DETECTED');
  if(!(adapter.richContentOwner instanceof StructuredRichContentOwner)||adapter.richContentOwner.clipboardOwner!==adapter.clipboardOwner||adapter.richContentOwner.directionResolver!==adapter.inputDirectionResolver||adapter.richContentOwner.directionAdapter?.resolver!==adapter.inputDirectionResolver)throw Error('SECOND_STRUCTURED_RICH_CONTENT_OWNER_DETECTED');
  if(adapter.dropTargetOwner?.treeKernel!==adapter.treeKernel||adapter.dropTargetOwner?.mutationKernel!==adapter.mutationKernel||adapter.dropTargetOwner?.commandAvailabilityOwner!==adapter.commandAvailabilityOwner)throw Error('SECOND_STRUCTURED_DROP_TARGET_OWNER_DETECTED');
  if(adapter.inputKeymapOwner){
    adapter.assertCanonicalInputKeymapOwner();
    if(commands&&adapter.inputKeymapOwner.commands!==commands)throw Error('SECOND_STRUCTURED_INPUT_KEYMAP_OWNER_DETECTED');
    if(globalInputKeymapOwner&&adapter.inputKeymapOwner.globalInputKeymapOwner!==globalInputKeymapOwner)throw Error('SECOND_STRUCTURED_INPUT_KEYMAP_OWNER_DETECTED');
  }else if(requireInput)throw Error('SECOND_STRUCTURED_INPUT_KEYMAP_OWNER_DETECTED');
  return true;
};

const commandOwnerFor=id=>CLIPBOARD_COMMANDS.includes(id)?'StructuredClipboardTrustOwner':'StructuredDocumentDomainAdapter';
const inspectCommandBindingPlan=(adapter,commands)=>{
  const map=commands.commands;
  const present=STRUCTURED_COMMAND_IDS.filter(id=>map.has(id));
  if(present.length===0)return Object.freeze({status:'BIND_REQUIRED',count:STRUCTURED_COMMAND_IDS.length});
  if(present.length!==STRUCTURED_COMMAND_IDS.length)throw Error('PARTIAL_STRUCTURED_CANONICAL_COMMAND_BINDING');
  for(const id of STRUCTURED_COMMAND_IDS){
    const binding=map.get(id),expectedOwner=commandOwnerFor(id);
    if(!binding||binding.id!==id||binding.owner!==expectedOwner||typeof binding.run!=='function'||typeof binding.available!=='function')throw Error(`STRUCTURED_CANONICAL_COMMAND_BINDING_MISMATCH:${id}`);
  }
  return Object.freeze({status:'REUSE_CANDIDATE',count:STRUCTURED_COMMAND_IDS.length});
};

const captureCommandBindings=(commands)=>new Map(STRUCTURED_COMMAND_IDS.map(id=>{
  const binding=commands.commands.get(id);
  if(!binding)throw Error(`STRUCTURED_CANONICAL_COMMAND_BINDING_MISSING:${id}`);
  return [id,Object.freeze({binding,id:binding.id,owner:binding.owner,label:binding.label,run:binding.run,available:binding.available})];
}));

const restoreMap=(target,snapshot)=>{target.clear();for(const [key,value] of snapshot)target.set(key,value);};

const assertCodeAnnotations=(annotations,codeText)=>{
  if(!Array.isArray(annotations))throw Error('STRUCTURED_CODE_ANNOTATIONS_ARRAY_REQUIRED');
  const length=String(codeText??'').length;
  for(const annotation of annotations){
    if(!isPlainObject(annotation))throw Error('STRUCTURED_CODE_ANNOTATION_INVALID');
    const keys=Object.keys(annotation);if(keys.some(key=>!['kind','start','end','value'].includes(key)))throw Error('STRUCTURED_CODE_ANNOTATION_SCHEMA_WIDENING_FORBIDDEN');
    if(!CODE_ANNOTATION_KINDS.has(annotation.kind))throw Error('STRUCTURED_CODE_ANNOTATION_KIND_INVALID');
    if(!Number.isInteger(annotation.start)||!Number.isInteger(annotation.end)||annotation.start<0||annotation.end<=annotation.start||annotation.end>length)throw Error('STRUCTURED_CODE_ANNOTATION_RANGE_INVALID');
    if('value' in annotation&&annotation.value!=null&&typeof annotation.value!=='string')throw Error('STRUCTURED_CODE_ANNOTATION_VALUE_INVALID');
  }
  return true;
};

/**
 * Final Structured family surface convergence host.
 * Owns orchestration and presentation only; all semantic routes delegate to accepted owners.
 */
export class StructuredSurfaceHost{
  owner:string;contract:typeof STRUCTURED_SURFACE_HOST_CONTRACT;adapter:StructuredDocumentDomainAdapter;commands:SemanticCommandBus;globalInputKeymapOwner:GlobalInputKeymapOwner;
  clipboardStore:{value:unknown};clipboardTransport:{write?:(payload:unknown)=>unknown;read?:()=>unknown}|null;mode:string;sequence:number;receipts:Array<{sequence:number;kind:string;owner:string}>;
  renderer:StructuredBlockRenderer;presentationBridge:StructuredPresentationBridge;inputKeymapOwner:StructuredInputKeymapOwner;presentationPreferences?:()=>StructuredViewPreferences;
  commandBinding:ReturnType<StructuredSurfaceHost['_bindCanonicalCommands']>;_commandRegistry:SemanticCommandBus['commands'];_canonicalCommandBindings:ReturnType<typeof captureCommandBindings>;
  _canonicalOwners:Readonly<Pick<StructuredDocumentDomainAdapter,'treeKernel'|'mutationKernel'|'transactionOwner'|'commandAvailabilityOwner'|'selection'|'clipboardOwner'|'actionDescriptorOwner'|'inputDirectionResolver'|'richContentOwner'|'dropTargetOwner'|'dragDropOwner'>&{inputKeymapOwner:StructuredInputKeymapOwner;renderer:StructuredBlockRenderer;presentationBridge:StructuredPresentationBridge;commands:SemanticCommandBus;globalInputKeymapOwner:GlobalInputKeymapOwner}>;
  _boundRoots:WeakMap<HTMLElement,{suppressNextHandleClick:boolean;cancel?:(reason:string)=>unknown}>;_domDrag:WeakMap<HTMLElement,{sourceBlockId:string;pointerId:number|null;handle:HTMLElement;active:boolean;target:ReturnType<StructuredSurfaceHost['_gapTargetFromElement']>|null;scroller:HTMLElement;count:number;point?:{clientX:number;clientY:number};frame?:number;gap?:HTMLElement;indicator?:ReturnType<typeof createPointerDropIndicator>;indicatorVisible?:boolean;abort:AbortController}>;
  constructor({adapter,commands,globalInputKeymapOwner,mode='edit',renderer=null,presentationBridge=null,clipboardStore={value:null},clipboardTransport=null,allocateBlockId=null}:{adapter?:StructuredDocumentDomainAdapter;commands?:SemanticCommandBus;globalInputKeymapOwner?:GlobalInputKeymapOwner;mode?:string;renderer?:StructuredBlockRenderer|null;presentationBridge?:StructuredPresentationBridge|null;clipboardStore?:{value:unknown};clipboardTransport?:StructuredSurfaceHost['clipboardTransport'];allocateBlockId?:StructuredInputKeymapOwner['allocateBlockId']}={}){
    if(!['read','edit'].includes(mode))throw Error('INVALID_STRUCTURED_SURFACE_MODE');
    assertCanonicalCommandBus(commands);
    assertCanonicalGlobalInputOwner(globalInputKeymapOwner,commands);
    assertCanonicalAdapterGraph(adapter,{commands,globalInputKeymapOwner});
    if(!isPlainObject(clipboardStore)||!('value' in clipboardStore))throw Error('STRUCTURED_CLIPBOARD_STORE_REQUIRED');

    const resolvedRenderer=renderer??new StructuredBlockRenderer({treeKernel:adapter.treeKernel,richContentOwner:adapter.richContentOwner});
    if(!(resolvedRenderer instanceof StructuredBlockRenderer)||resolvedRenderer.treeKernel!==adapter.treeKernel||resolvedRenderer.richContentOwner!==adapter.richContentOwner)throw Error('STRUCTURED_RENDERER_CANONICAL_OWNER_MISMATCH');
    const resolvedBridge=presentationBridge??new StructuredPresentationBridge({renderer:resolvedRenderer});
    if(!(resolvedBridge instanceof StructuredPresentationBridge)||resolvedBridge.renderer!==resolvedRenderer)throw Error('STRUCTURED_PRESENTATION_BRIDGE_CANONICAL_OWNER_MISMATCH');
    const commandPlan=inspectCommandBindingPlan(adapter,commands);

    this.owner='StructuredSurfaceHost';this.contract=STRUCTURED_SURFACE_HOST_CONTRACT;this.adapter=adapter;this.commands=commands;this.globalInputKeymapOwner=globalInputKeymapOwner;this.clipboardStore=clipboardStore;this.clipboardTransport=clipboardTransport;this.mode=mode;this.sequence=0;this.receipts=[];this.renderer=resolvedRenderer;this.presentationBridge=resolvedBridge;this._boundRoots=new WeakMap();this._domDrag=new WeakMap();

    const beforeInputOwner=adapter.inputKeymapOwner,beforeCommandMap=new Map(commands.commands);
    try{
      this.inputKeymapOwner=adapter.attachInputKeymap({commands:this.commands,globalInputKeymapOwner:this.globalInputKeymapOwner,allocateBlockId});
      adapter.assertCanonicalInputKeymapOwner();
      if(this.inputKeymapOwner!==adapter.inputKeymapOwner||this.inputKeymapOwner.commands!==this.commands||this.inputKeymapOwner.globalInputKeymapOwner!==this.globalInputKeymapOwner)throw Error('STRUCTURED_INPUT_KEYMAP_OWNER_GRAPH_MISMATCH');
      this.commandBinding=this._bindCanonicalCommands(commandPlan);
      this._commandRegistry=this.commands.commands;
      this._canonicalCommandBindings=captureCommandBindings(this.commands);
      this._canonicalOwners=Object.freeze({
        treeKernel:adapter.treeKernel,mutationKernel:adapter.mutationKernel,transactionOwner:adapter.transactionOwner,commandAvailabilityOwner:adapter.commandAvailabilityOwner,
        selection:adapter.selection,clipboardOwner:adapter.clipboardOwner,actionDescriptorOwner:adapter.actionDescriptorOwner,inputDirectionResolver:adapter.inputDirectionResolver,
        richContentOwner:adapter.richContentOwner,dropTargetOwner:adapter.dropTargetOwner,dragDropOwner:adapter.dragDropOwner,inputKeymapOwner:this.inputKeymapOwner,
        renderer:this.renderer,presentationBridge:this.presentationBridge,commands:this.commands,globalInputKeymapOwner:this.globalInputKeymapOwner
      });
      this.assertCanonicalOwners();
    }catch(error){
      adapter.inputKeymapOwner=beforeInputOwner;
      restoreMap(commands.commands,beforeCommandMap);
      throw error;
    }
    this.setMode(mode);
  }
  _receipt(kind,detail={}){const receipt={sequence:++this.sequence,kind,owner:this.owner,policyRevision:this.contract.policyRevision,...clone(detail)};this.receipts.push(receipt);return receipt;}
  _assertCanonicalCommandBindings(){
    if(this.commands!==this._canonicalOwners.commands||this.commands.commands!==this._commandRegistry)throw Error('STRUCTURED_COMMAND_REGISTRY_DRIFT_DETECTED');
    for(const [id,expected] of this._canonicalCommandBindings){
      const binding=this.commands.commands.get(id);
      if(binding!==expected.binding||binding?.id!==expected.id||binding?.owner!==expected.owner||binding?.label!==expected.label||binding?.run!==expected.run||binding?.available!==expected.available)throw Error(`STRUCTURED_CANONICAL_COMMAND_BINDING_DRIFT:${id}`);
    }
    return true;
  }
  assertCanonicalOwners(){
    assertCanonicalCommandBus(this.commands);assertCanonicalGlobalInputOwner(this.globalInputKeymapOwner,this.commands);assertCanonicalAdapterGraph(this.adapter,{requireInput:true,commands:this.commands,globalInputKeymapOwner:this.globalInputKeymapOwner});
    const c=this._canonicalOwners;if(!c)throw Error('STRUCTURED_SURFACE_CANONICAL_GRAPH_UNINITIALIZED');
    for(const key of ['treeKernel','mutationKernel','transactionOwner','commandAvailabilityOwner','selection','clipboardOwner','actionDescriptorOwner','inputDirectionResolver','richContentOwner','dropTargetOwner','dragDropOwner','inputKeymapOwner'])if(this.adapter[key]!==c[key])throw Error(`STRUCTURED_CANONICAL_OWNER_DRIFT:${key}`);
    if(this.inputKeymapOwner!==c.inputKeymapOwner||this.renderer!==c.renderer||this.presentationBridge!==c.presentationBridge||this.renderer.treeKernel!==c.treeKernel||this.renderer.richContentOwner!==c.richContentOwner||this.presentationBridge.renderer!==this.renderer)throw Error('STRUCTURED_SURFACE_PRESENTATION_GRAPH_DRIFT');
    this._assertCanonicalCommandBindings();
    return true;
  }
  _bindCanonicalCommands(plan){
    if(plan.status==='BIND_REQUIRED'){
      this.adapter.bindSharedCommands(this.commands);
      this.adapter.bindSemanticCommands(this.commands,{clipboardStore:this.clipboardStore,transport:this.clipboardTransport});
      return Object.freeze({status:'BOUND_BY_ACCEPTED_ADAPTER',count:STRUCTURED_COMMAND_IDS.length});
    }
    inspectCommandBindingPlan(this.adapter,this.commands);
    return Object.freeze({status:'REUSED_EXISTING_CANONICAL_BINDINGS',count:STRUCTURED_COMMAND_IDS.length});
  }
  descriptor(){this.assertCanonicalOwners();return Object.freeze({owner:this.owner,contract:this.contract,domainOwner:this.adapter.owner,domainKind:this.adapter.domainKind,mode:this.mode,canonicalTruthOwnership:false,commands:SEMANTIC_COMMAND_BUS_OWNER,globalInputOwner:this.globalInputKeymapOwner.owner,treeOwner:this.adapter.treeKernel.owner,mutationOwner:this.adapter.mutationKernel.owner,transactionOwner:this.adapter.transactionOwner.owner,availabilityOwner:this.adapter.commandAvailabilityOwner.owner,selectionOwner:this.adapter.selection.owner,clipboardOwner:this.adapter.clipboardOwner.owner,inputKeymapOwner:this.inputKeymapOwner.owner,actionOwner:this.adapter.actionDescriptorOwner.owner,insertionOwner:this.adapter.actionDescriptorOwner.insertionTargets.owner,directionOwner:this.adapter.inputDirectionResolver.owner,richContentOwner:this.adapter.richContentOwner.owner,dragDropOwner:this.adapter.dragDropOwner.owner,rendererOwner:this.renderer.owner,presentationBridgeOwner:this.presentationBridge.owner,interactionPresentation:STRUCTURED_INTERACTION_PRESENTATION_CONTRACT.id,commandBinding:this.commandBinding});}
  setMode(mode){this.assertCanonicalOwners();if(!['read','edit'].includes(mode))throw Error('INVALID_STRUCTURED_SURFACE_MODE');const cancelledPointerDrag=mode==='read'&&!!this.adapter.dragDropOwner.pointer;if(cancelledPointerDrag)this.adapter.dragDropOwner.cancelPointer('structured-surface-read-mode');this.mode=mode;return this._receipt('mode.project',{mode,canonicalDocumentMutation:false,cancelledPointerDrag});}
  _gapPosition(nodes,parentId,index){
    const list=Array.isArray(nodes)?nodes:[];
    if(list.length===0)return parentId?{position:'first-child',blockId:parentId,actionId:'insert.firstChild'}:{position:'document-start',blockId:null,actionId:null};
    if(index<list.length)return {position:'before',blockId:list[index].canonicalBlockId??list[index].id,actionId:'insert.before'};
    return {position:'after',blockId:list[list.length-1].canonicalBlockId??list[list.length-1].id,actionId:'insert.after'};
  }
  _gapState(list,parentId,depth,index){
    const insertionOwner=this.adapter.actionDescriptorOwner.insertionTargets;
    const expectedKey=structuredInteractionGapKey({parentId,index,depth}),route=this._gapPosition(list,parentId,index),resolved=this.adapter.insertionTarget(route.position,{blockId:route.blockId,mode:this.mode,type:'paragraph'});
    const target=resolved.ok?resolved.target:null;
    if(target&&structuredInteractionGapKey(target)!==expectedKey)throw Error(`STRUCTURED_INSERTION_PRESENTATION_TARGET_DRIFT:${expectedKey}:${structuredInteractionGapKey(target)}`);
    return Object.freeze({key:expectedKey,enabled:this.mode==='edit'&&!!resolved.ok&&('enabled' in resolved&&resolved.enabled===true),code:resolved.code||('availability' in resolved?resolved.availability?.code:undefined)||'UNAVAILABLE',reason:resolved.reason||('availability' in resolved?resolved.availability?.reason:undefined)||'',target:target?clone(target):null,position:route.position,anchorBlockId:route.blockId,actionId:route.actionId,insertionOwner:insertionOwner.owner,actionOwner:this.adapter.actionDescriptorOwner.owner,availabilityOwner:this.adapter.commandAvailabilityOwner.owner,mutationOwner:this.adapter.mutationKernel.owner,transactionOwner:this.adapter.transactionOwner.owner});
  }
  _interactionProjection(render){
    const blocks={},gaps={},insertionOwner=this.adapter.actionDescriptorOwner.insertionTargets;
    const levels=[{list:render.blocks,parentId:null,depth:0,index:-1}];
    while(levels.length){
      const level=levels.at(-1)!,{list,parentId,depth}=level;
      if(level.index===-1){
        for(let index=0;index<=list.length;index++){
          const state=this._gapState(list,parentId,depth,index);gaps[state.key]=state;
        }
        level.index=0;
      }
      if(level.index===list.length){levels.pop();continue;}
      const node=list[level.index++],enabled=this.mode==='edit'&&!this.adapter.readOnly;
      const actions=()=>this.adapter.actionDescriptors('block-menu',{mode:this.mode,blockId:node.canonicalBlockId,route:'structured-surface-host:interaction-projection'});
      // Rendering a handle does not execute its menu preflight.
      blocks[node.canonicalBlockId]=Object.freeze({blockId:node.canonicalBlockId,handleEnabled:enabled,dragEnabled:enabled,selectionOwner:this.adapter.selection.owner,actionOwner:this.adapter.actionDescriptorOwner.owner,dragDropOwner:this.adapter.dragDropOwner.owner,availabilityOwner:this.adapter.commandAvailabilityOwner.owner,get actionTruthKeys(){return Object.freeze(actions().truthKeys.slice());}});
      if(node.childrenVisible!==false&&(node.children?.length||node.isToggle||node.type==='table-cell'))levels.push({list:node.children||[],parentId:node.canonicalBlockId,depth:node.depth+1,index:-1});
    }
    return Object.freeze({owner:this.owner,presentationOwner:this.presentationBridge.owner,interactionPresentation:STRUCTURED_INTERACTION_PRESENTATION_CONTRACT.id,canonicalTruthOwnership:false,blocks:Object.freeze(blocks),gaps:Object.freeze(gaps),selectionOwner:this.adapter.selection.owner,actionOwner:this.adapter.actionDescriptorOwner.owner,insertionOwner:insertionOwner.owner,availabilityOwner:this.adapter.commandAvailabilityOwner.owner,mutationOwner:this.adapter.mutationKernel.owner,transactionOwner:this.adapter.transactionOwner.owner,dragDropOwner:this.adapter.dragDropOwner.owner});
  }
  project({fallbackDirection=null,includeHTML=true}={}){
    return this.adapter.withProjectionRead(()=>this._projectRead({fallbackDirection,includeHTML}));
  }
  _projectRead({fallbackDirection=null,includeHTML=true}={}){
    this.assertCanonicalOwners();
    const document=this.adapter.snapshot(),selection=this.adapter.selectedFragmentIdentity(),render=this.renderer.project(document,{mode:this.mode,selection,surface:this.adapter.domainKind,fallbackDirection}),interaction=this._interactionProjection(render),html=includeHTML?this.presentationBridge.toHTML(render,{interaction}):undefined;
    if(document!==this.adapter.transactionOwner.readonlySnapshot())throw Error('STRUCTURED_PRESENTATION_MUTATED_CANONICAL_DOCUMENT');
    return Object.freeze({owner:this.owner,contract:this.contract,canonicalTruthOwnership:false,mode:this.mode,documentId:document.id,identity:clone(this.adapter.identity()),transaction:clone(this.adapter.transactionDescriptor()),selection,render,interaction,html,delegates:this.descriptor()});
  }
  refreshDerivedTables(rows:Element[],document:StructuredDocument){
    const tables=new Set<HTMLElement>();
    for(const row of rows){
      for(let table=row.closest<HTMLElement>('[data-structured-table]');table;table=table.parentElement?.closest<HTMLElement>('[data-structured-table]'))tables.add(table);
    }
    for(const table of tables){
      const updated=this.adapter.treeKernel.findRef(document.blocks,table.dataset.structuredTable)?.block;
      if(updated?.table)table.dispatchEvent(new CustomEvent('structured-table-analysis-content',{detail:updated}));
    }
  }
  /** Repaint rich text through the same renderer when tree/appearance mechanics
   * are unchanged. Prepare every target before touching DOM; structural or code
   * changes continue through the full accepted presentation bridge. */
  renderContentChangesInto(root,previous,current){
    this.cancelDOMGesture(root,'structured-content-update');
    this.assertCanonicalOwners();if(!previous||previous.id!==current.id||!Object.isFrozen(previous)||!Object.isFrozen(current))return false;
    const changed:any[]=[],pending=[[previous.blocks,current.blocks]];
    while(pending.length){
      const [before,after]=pending.pop()!;
      if(before===after)continue;
      if(before.length!==after.length)return false;
      for(const [index,block] of after.entries()){
        const old=before[index];
        if(block===old)continue;
        if(!old||old.id!==block.id||old.type!==block.type)return false;
        for(const key of new Set([...Object.keys(old),...Object.keys(block)])){
          if(['html','titleHtml','title','children'].includes(key)||old[key]===block[key])continue;
          // History restores clone serialized table and cell descriptors even for text-only edits.
          if((key==='table'||key==='cell')&&JSON.stringify(old[key])===JSON.stringify(block[key]))continue;
          return false;
        }
        const oldChildren=old.children||[],children=block.children||[];
        if(oldChildren!==children&&(oldChildren.length||children.length))pending.push([oldChildren,children]);
        if(old.html!==block.html||old.titleHtml!==block.titleHtml||old.title!==block.title){
          if(block.type==='code')return false;
          changed.push(block);
        }
      }
    }
    const preferences=this.presentationPreferences?.()||{},empty=(preferences as any).emptyBlockDirection,fallbackDirection=empty==='rtl'||empty==='ltr'?empty:localeDirection(resolveSystemLocale());
    const patches=changed.map(block=>{const row=root.querySelector(`[data-structured-block-id="${CSS.escape(block.id)}"]`),body=row?.querySelector('[data-structured-editable]');return {row,body,rich:this.renderer._richProjection(block,{fallbackDirection})};});
    if(patches.some(p=>!p.body))return false;
    for(const {row,body,rich} of patches){invalidateStructuredMeasuredPaint(row);this.presentationBridge.patchRichContent(body,rich.html);body.dir=rich.direction;body.style.direction=rich.direction;body.dataset.resolvedDirection=rich.direction;row.dataset.resolvedDirection=rich.direction;row.style.setProperty('--structured-block-direction',rich.direction);}
    this.refreshDerivedTables(patches.map(patch=>patch.row),current);
    this.adapter.withProjectionRead(()=>this._syncSelectionPresentation(root));return true;
  }
  renderInto(root){
    this.cancelDOMGesture(root,'structured-content-rerender');
    this.assertCanonicalOwners();const preferences=this.presentationPreferences?.()||{},emptyDirection=(preferences as {emptyBlockDirection?:string}).emptyBlockDirection;
    // Explicit block direction and a real OS input hint still win in the resolver.
    // Its no-context fallback must not hardcode RTL in a donor-free Notes host.
    const fallbackDirection=emptyDirection==='rtl'||emptyDirection==='ltr'?emptyDirection:localeDirection(resolveSystemLocale());
    const projection=this.project({fallbackDirection,includeHTML:false}),document=this.adapter.transactionOwner.readonlySnapshot(),blocks=new Map<string,any>();
    this.adapter.treeKernel.walk(document.blocks,block=>blocks.set(block.id,block));
    root.dataset.structuredViewportPaint=projection.render.blockCount>=512?'auto':'full';
    const result=this.presentationBridge.renderInto(root,projection.render,{interaction:projection.interaction,preferences,resolveBlock:id=>blocks.get(id),selection:this.adapter.selection});
    this._bindInteractionDOM(root);this._syncSelectionPresentation(root);
    return {...result,hostOwner:this.owner,projection};
  }
  routePointerSelection(blockId,{additive=false,toggle=false,rangeAnchor=null}={}){this.assertCanonicalOwners();let result;if(toggle)result=this.adapter.toggleSelectedBlock(blockId);else if(rangeAnchor)result=this.adapter.selectBlockRange(rangeAnchor,blockId,{mode:additive?'add':'replace'});else result=this.adapter.selectBlocks([blockId],{mode:additive?'add':'replace',anchor:blockId,focus:blockId});return {...result,routeOwner:this.owner,delegatedOwner:this.adapter.selection.owner,receipt:this._receipt('pointer.selection',{blockId,delegatedOwner:this.adapter.selection.owner})};}
  routeHandleAction(blockId,{surface='block-menu',route='handle',select=true}={}){
    this.assertCanonicalOwners();if(this.mode!=='edit')return {ok:false,code:'EDIT_MODE_REQUIRED',reason:'Structured block handles are edit-mode interaction presentation',owner:this.owner,hostOwner:this.owner,delegatedOwner:this.adapter.actionDescriptorOwner.owner,selectionOwner:this.adapter.selection.owner};
    const before=this.adapter.transactionOwner.readonlySnapshot(),selection=select?this.routePointerSelection(blockId):this.adapter.selectedFragmentIdentity(),actions=this.adapter.actionDescriptors(surface,{mode:this.mode,blockId,route:`structured-surface-host:${route}`}),after=this.adapter.transactionOwner.readonlySnapshot();
    if(before!==after)throw Error('STRUCTURED_HANDLE_ACTION_MUTATED_CANONICAL_DOCUMENT');
    return {ok:true,code:'ACTION_SURFACE_REQUEST',owner:this.owner,hostOwner:this.owner,blockId,surface,selection,actions,delegatedOwner:this.adapter.actionDescriptorOwner.owner,selectionOwner:this.adapter.selection.owner,mutationDelegated:false,receipt:this._receipt('handle.action.request',{blockId,surface,actionOwner:this.adapter.actionDescriptorOwner.owner,selectionOwner:this.adapter.selection.owner})};
  }
  _currentInteractionProjection(){return this.adapter.withProjectionRead(()=>{const document=this.adapter.snapshot(),selection=this.adapter.selectedFragmentIdentity(),render=this.renderer.project(document,{mode:this.mode,selection,surface:this.adapter.domainKind});return this._interactionProjection(render);});}
  /** Validate only the requested visible canonical boundary. A read of a gap
   * must not rebuild or sanitize every block (or clone the entire document).
   * The normal insertion/drag mutation owners still authorize execution. */
  _canonicalGapState(targetOrKey){
    const key=typeof targetOrKey==='string'?targetOrKey:structuredInteractionGapKey(targetOrKey||{});
    const unknown=()=>({ok:false,code:'UNKNOWN_STRUCTURED_GAP',key,state:null});
    const parsed=/^(.+)::(\d+)::(\d+)$/.exec(key);if(!parsed)return unknown();
    return this.adapter.withProjectionRead(()=>{
      const document=this.adapter.transactionOwner.readonlySnapshot(),index=Number(parsed[2]),depth=Number(parsed[3]);
      if(!Number.isSafeInteger(index)||!Number.isSafeInteger(depth))return unknown();
      // Depth disambiguates the historical ROOT sentinel from a legitimate
      // block ID named ROOT. The key and complete neighbor metadata must agree.
      const parentId=depth===0&&parsed[1]==='ROOT'?null:parsed[1];
      let list=document.blocks;
      if(parentId!==null){
        const path=this.adapter.treeKernel.pathFor(document.blocks,parentId),parent=path.at(-1);
        if(!parent||path.length!==depth||path.some(block=>block.type==='toggle'&&block.open===false))return unknown();
        if(!parent.children?.length&&parent.type!=='toggle'&&parent.type!=='table-cell')return unknown();
        list=parent.children||[];
      }else if(depth!==0)return unknown();
      if(index<0||index>list.length||structuredInteractionGapKey({parentId,index,depth})!==key)return unknown();
      const state=this._gapState(list,parentId,depth,index);
      if(!state.target)return unknown();
      if(targetOrKey&&typeof targetOrKey==='object')for(const field of ['parentId','index','depth','beforeBlockId','afterBlockId']){const expected=state.target[field]??null,actual=targetOrKey[field]??null;if(expected!==actual)return {ok:false,code:'FORGED_STRUCTURED_GAP_METADATA',key,field,expected,actual,state:null};}
      return {ok:true,key,state};
    });
  }
  routeInsertionGap(target,{block=null,intent=null,type=null}={}){
    this.assertCanonicalOwners();const canonical=this._canonicalGapState(target);if(!canonical.ok)return {ok:false,status:'UNAVAILABLE',owner:this.owner,hostOwner:this.owner,code:canonical.code,reason:'Structured insertion gap metadata is not canonical',insertionOwner:this.adapter.actionDescriptorOwner.insertionTargets.owner};
    const state=canonical.state;if(this.mode!=='edit'||!state.enabled)return {ok:false,status:'UNAVAILABLE',owner:this.owner,hostOwner:this.owner,code:this.mode!=='edit'?'EDIT_MODE_REQUIRED':state.code,reason:this.mode!=='edit'?'Structured insertion requires edit mode':state.reason,target:clone(state.target),insertionOwner:state.insertionOwner,actionOwner:state.actionOwner,availabilityOwner:state.availabilityOwner};
    if(!block&&!intent)return {ok:true,status:'INSERTION_REQUEST',code:'INSERTION_PAYLOAD_REQUIRED',owner:this.owner,hostOwner:this.owner,target:clone(state.target),position:state.position,anchorBlockId:state.anchorBlockId,actionId:state.actionId,insertionOwner:state.insertionOwner,actionOwner:state.actionOwner,availabilityOwner:state.availabilityOwner,mutationOwner:state.mutationOwner,transactionOwner:state.transactionOwner,mutationDelegated:false,receipt:this._receipt('insertion.request',{gapKey:canonical.key,position:state.position,actionId:state.actionId,insertionOwner:state.insertionOwner})};
    let result;
    if(state.actionId&&state.anchorBlockId)result=this.routeAction(state.actionId,{blockId:state.anchorBlockId,block,intent,type:type||block?.type||'paragraph',surface:'block-menu',route:'structured-surface-host:insertion-gap'});
    else result=this.routeCommand('block.insert',{target:clone(state.target),block,intent,type:type||block?.type||'paragraph',route:'structured-surface-host:insertion-gap'});
    return {...result,hostOwner:this.owner,target:clone(state.target),insertionOwner:state.insertionOwner,actionOwner:state.actionOwner,availabilityOwner:state.availabilityOwner,mutationOwner:state.mutationOwner,transactionOwner:state.transactionOwner,receipt:this._receipt('insertion.execute',{gapKey:canonical.key,actionId:state.actionId,changed:!!result?.changed,delegatedOwner:result?.delegatedOwner||result?.descriptorOwner||result?.commandOwner||null})};
  }
  _gapTargetFromElement(element,{drag=false}={}){
    const gap=element?.closest?.('[data-structured-gap-key]');if(!gap)return null;
    if(drag){const d=gap.dataset;return {kind:'gap',parentId:d.structuredParentId||null,index:Number(d.structuredIndex),depth:Number(d.structuredDepth),beforeBlockId:d.structuredBeforeBlockId||null,afterBlockId:d.structuredAfterBlockId||null};}
    const key=gap.getAttribute('data-structured-gap-key'),canonical=this._canonicalGapState(key);if(!canonical.ok)return null;
    const target=clone(canonical.state.target),attr=(name)=>gap.getAttribute(name)||'';
    const expected={parentId:target.parentId||'',index:String(target.index),depth:String(target.depth),afterBlockId:target.afterBlockId||'',beforeBlockId:target.beforeBlockId||''},actual={parentId:attr('data-structured-parent-id'),index:attr('data-structured-index'),depth:attr('data-structured-depth'),afterBlockId:attr('data-structured-after-block-id'),beforeBlockId:attr('data-structured-before-block-id')};
    if(JSON.stringify(expected)!==JSON.stringify(actual))return null;
    return target;
  }
  _syncSelectionPresentation(root){
    if(!root?.querySelectorAll)return;const selection=this.adapter.selectedFragmentIdentity(),selected=new Set(selection?.blockIds||[]);
    for(const row of root.querySelectorAll('[data-structured-block-id]')){const active=selected.has(row.getAttribute('data-structured-block-id'));if(row.getAttribute('data-selected')!==String(active))row.setAttribute('data-selected',String(active));if(row.classList?.contains('is-selected')!==active)row.classList?.toggle?.('is-selected',active);}
  }
  _dispatchInteractionRequest(root,name,detail,invoker){
    const EventCtor=root?.ownerDocument?.defaultView?.CustomEvent||globalThis.CustomEvent;if(typeof EventCtor!=='function'||typeof root?.dispatchEvent!=='function')return false;
    const returnFocus=()=>{if(invoker?.isConnected!==false&&typeof invoker?.focus==='function')invoker.focus({preventScroll:true});};
    return root.dispatchEvent(new EventCtor(name,{bubbles:true,cancelable:true,detail:{...detail,returnFocus,invoker}}));
  }
  _activateHandle(root,handle,{surface='block-menu',route='handle'}={}){
    if(!handle||handle.disabled||this.mode!=='edit')return null;const blockId=handle.getAttribute('data-block-handle')||this.presentationBridge.blockIdFromTarget(handle);if(!blockId)return null;
    const selected=this.adapter.selectedFragmentIdentity(),multi=surface==='shift-f10'&&selected.count>1&&selected.blockIds.includes(blockId);
    const request=this.routeHandleAction(blockId,{surface,route,select:!multi});this._syncSelectionPresentation(root);this._dispatchInteractionRequest(root,'structured-action-surface-request',{request,blockId,surface,multi,actionOwner:this.adapter.actionDescriptorOwner.owner},handle);return request;
  }
  routeInsertionGapDirectParagraph(target){
    this.assertCanonicalOwners();const canonical=this._canonicalGapState(target);
    if(!canonical.ok)return {ok:false,status:'UNAVAILABLE',owner:this.owner,hostOwner:this.owner,code:canonical.code,reason:'Structured insertion gap metadata is not canonical',insertionOwner:this.adapter.actionDescriptorOwner.insertionTargets.owner,interaction:'SECONDARY_DIRECT_PARAGRAPH'};
    const state=canonical.state;if(this.mode!=='edit'||!state.enabled)return {ok:false,status:'UNAVAILABLE',owner:this.owner,hostOwner:this.owner,code:this.mode!=='edit'?'EDIT_MODE_REQUIRED':state.code,reason:this.mode!=='edit'?'Structured direct insertion requires edit mode':state.reason,target:clone(state.target),insertionOwner:state.insertionOwner,actionOwner:state.actionOwner,availabilityOwner:state.availabilityOwner,interaction:'SECONDARY_DIRECT_PARAGRAPH'};
    const block={id:this.adapter._allocateCommandBlockId('paragraph-gap'),type:'paragraph',html:'',align:'start',dir:'auto',bg:'none',indent:0};
    const result=this.routeInsertionGap(state.target,{block,type:'paragraph'});
    return {...result,interaction:'SECONDARY_DIRECT_PARAGRAPH',insertedBlockId:result?.changed?block.id:null,insertedBlockType:result?.changed?'paragraph':null,chooserRequested:false};
  }
  _activateGap(root,trigger,{activation='chooser'}={}){
    if(!trigger||trigger.disabled||this.mode!=='edit')return null;const target=this._gapTargetFromElement(trigger);if(!target)return null;
    if(activation==='secondary-direct-paragraph'){
      const cameraMutation=beginStructuralViewportMutation(root,this.adapter,'create',target.parentId||target.blockId||null);
      const result=this.routeInsertionGapDirectParagraph(target);
      if(result?.changed){
        commitStructuralViewportMutation(cameraMutation,result.insertedBlockId);
        if(this._dispatchInteractionRequest(root,'structured-document-change',{result,cameraMutation},trigger)){
          this.renderInto(root);this._dispatchInteractionRequest(root,'structured-focus-request',{blockId:result.insertedBlockId,offset:0},trigger);
        }
      }else finishStructuralViewportMutation(cameraMutation);
      return result;
    }
    const request=this.routeInsertionGap(target);this._dispatchInteractionRequest(root,'structured-insertion-request',{request,target:clone(target),insertionOwner:this.adapter.actionDescriptorOwner.insertionTargets.owner,actionOwner:this.adapter.actionDescriptorOwner.owner},trigger);return request;
  }
  _gapElementAtPointer(root,event){
    const doc=root?.ownerDocument,x=Number(event?.clientX)||0,y=Number(event?.clientY)||0,hit=doc?.elementFromPoint?.(x,y);if(!hit||!root.contains(hit))return null;const direct=hit.closest?.('[data-structured-gap-key]');if(direct)return direct;
    // Pointer capture retargets events to the source handle; use the actual hit.
    let nearest=null,distance=13;for(const gap of root.querySelectorAll('[data-structured-gap-key]')){const r=gap.getBoundingClientRect();if(r.width<=0||r.height<=0||x<r.left||x>r.right)continue;const delta=Math.abs(y-(r.top+r.bottom)/2);if(delta<distance){nearest=gap;distance=delta;}}return nearest;
  }
  /** Resolve a body drop from canonical identities, never from fabricated child rows.
   * Existing explicit gaps remain authoritative; the middle of a parent's own body
   * denotes containment, while its outer portions resolve sibling boundaries. */
  _dropProjectionAtPointer(root,event){
    const doc=root.ownerDocument,x=Number(event.clientX)||0,y=Number(event.clientY)||0,hit=doc.elementFromPoint(x,y);
    if(!hit||!root.contains(hit))return {element:null,target:null,placement:'gap'};
    const direct=hit.closest('[data-structured-gap-key]');
    if(direct)return {element:direct,target:this._gapTargetFromElement(direct,{drag:true}),placement:'gap'};
    const row=hit.closest('[data-structured-block-id]'),scope=hit.closest('[data-table-cell-scope]'),cell=hit.closest('[data-table-cell]');
    const cellId=scope?.getAttribute('data-table-cell-scope')||cell?.getAttribute('data-table-cell'),rowId=row?.getAttribute('data-structured-block-id');
    const document=this.adapter.transactionOwner.readonlySnapshot(),tree=this.adapter.treeKernel;
    let ref=rowId?tree.findRef(document.blocks,rowId):null;
    const cellRef=cellId?tree.findRef(document.blocks,cellId):null;
    if(cellRef?.block.type==='table-cell'&&(!ref||ref.block.type==='table'||ref.block.id===cellId)){ref=cellRef;}
    if(ref){
      const ownCell=ref.block.type==='table-cell',body=ownCell?(scope||cell):row?.querySelector(':scope > .blockcontent > .blockbody,:scope > .blockcontent > .structured-image,:scope > .blockcontent > [data-structured-table],:scope > .structured-block-main > [data-structured-editable],:scope > .structured-block-main > .structured-block-content,:scope > .structured-block-main > figure,:scope > .structured-block-main > [data-structured-table]')||row;
      if(body?.isConnected){
        const r=body.getBoundingClientRect(),fraction=(y-r.top)/Math.max(1,r.height);
        if(x>=r.left&&x<=r.right&&fraction>=0&&fraction<=1){
          const middle=fraction>=.25&&fraction<=.75;
          if(middle){
            const list=ref.block.children||[],index=list.length,target={kind:'gap',parentId:ref.block.id,index,depth:ref.depth+1,beforeBlockId:null,afterBlockId:list[index-1]?.id||null};
            // The existing target-policy owner rejects illegal parent/child types,
            // source/descendant cycles, stale identities and read-only routes.
            return {element:body,target,placement:'into'};
          }
          if(!ownCell){
            const index=ref.index+(fraction>.5?1:0),list=ref.array,target={kind:'gap',parentId:ref.parent?.id||null,index,depth:ref.depth,beforeBlockId:list[index]?.id||null,afterBlockId:list[index-1]?.id||null};
            return {element:row,target,placement:fraction>.5?'after':'before'};
          }
        }
      }
    }
    const gap=this._gapElementAtPointer(root,event);return {element:gap,target:gap?this._gapTargetFromElement(gap,{drag:true}):null,placement:'gap'};
  }
  _bindInteractionDOM(root){
    if(!root?.addEventListener||this._boundRoots.has(root))return false;
    const state:{suppressNextHandleClick:boolean;cancel?:(reason:string)=>unknown}={suppressNextHandleClick:false};this._boundRoots.set(root,state);
    const clearDrag=()=>{const drag=this._domDrag.get(root);if(!drag)return null;this._domDrag.delete(root);drag.abort.abort();if(drag.frame)cancelAnimationFrame(drag.frame);drag.handle?.closest?.('[data-structured-block-id]')?.removeAttribute?.('data-dragging');drag.gap?.removeAttribute('data-structured-drop-valid');drag.indicator?.dispose();delete root.dataset.structuredDropTarget;delete root.dataset.structuredDropReason;if(drag.handle?.hasPointerCapture?.(drag.pointerId))drag.handle.releasePointerCapture(drag.pointerId);return drag;};
    const cancelDrag=reason=>{const drag=clearDrag();if(drag){state.suppressNextHandleClick=drag.active;this.cancelPointerDrag(reason);}return drag;};
    state.cancel=cancelDrag;
    const dragFrameTimes=new WeakMap();
    const updateDrag=(event,autoscroll=true,frameTime=null)=>{
      const drag=this._domDrag.get(root);if(!drag)return;drag.point={clientX:event.clientX,clientY:event.clientY};const projection=this._dropProjectionAtPointer(root,event),gap=projection.element,target=projection.target,port=structuredDragScrollPort(root,event.clientX,event.clientY),update=this.updatePointerDrag({...drag.point,target,viewportTop:port?.top??0,viewportBottom:port?.bottom??0});drag.active=('active' in update&&update.active===true);drag.target=target;drag.previewKey=target?JSON.stringify([target.parentId,target.index,target.depth,target.beforeBlockId,target.afterBlockId,projection.placement]):null;
      if(!drag.active)return;event.preventDefault?.();drag.handle.closest('[data-structured-block-id]')?.setAttribute('data-dragging','true');if(drag.gap!==gap){drag.gap?.removeAttribute('data-structured-drop-valid');drag.gap=gap;}
      const validation='validation' in update?update.validation:null;if(gap)gap.setAttribute('data-structured-drop-valid',String(!!validation?.ok));
      const ar=root.ownerDocument.documentElement.lang==='ar',label=validation?.ok?(ar?`نقل ${drag.count} — الموضع ${target.index+1}، المستوى ${target.depth}`:`Move ${drag.count} — position ${target.index+1}, level ${target.depth}`):(validation?.reason||(ar?'اختر موضع الإدراج':'Choose an insertion boundary'));
      root.dataset.structuredDropReason=validation?.ok?'':label;root.dataset.structuredDropTarget=validation?.ok?JSON.stringify(validation.target):'';
      const into=projection.placement==='into',message=into&&validation?.ok?(ar?'داخل الكتلة — ':'Inside block — ')+label:label;
      drag.indicator??=createPointerDropIndicator(root.ownerDocument);drag.indicatorVisible=drag.indicator.show({element:gap,placement:projection.placement,valid:!!validation?.ok,label:message});
      if(autoscroll&&port&&'autoscroll' in update&&update.autoscroll.deltaY){
        if(frameTime!==null){const previous=dragFrameTimes.get(drag)??frameTime-16.67;dragFrameTimes.set(drag,frameTime);const dt=Math.max(0,Math.min(24,frameTime-previous));writeViewportScroll(port.element,port.element.scrollLeft,port.element.scrollTop+update.autoscroll.deltaY*dt/16.67/port.scale);}
        if(!drag.frame)drag.frame=requestAnimationFrame(time=>{drag.frame=null;if(this._domDrag.get(root)===drag)updateDrag(drag.point,true,time);});
      }else if(autoscroll){dragFrameTimes.delete(drag);if(drag.frame){cancelAnimationFrame(drag.frame);drag.frame=null;}}
    };
    const focusStructuralSelection=()=>{root.ownerDocument.getSelection()?.removeAllRanges();root.focus({preventScroll:true});};
    let bodySelectionPointer:number|null=null;
    root.addEventListener('pointercancel',()=>{bodySelectionPointer=null;});
    root.addEventListener('pointerdown',event=>{
      bodySelectionPointer=null;
      if(event.button!==0||this.mode!=='edit'||event.isComposing)return;
      const target=event.target as Element,row=target?.closest?.('[data-structured-block-id]');
      if(!row||target.closest('button,a,input,textarea,select,summary,[role=button],[data-structured-block-handle],[data-structured-toggle-trigger]'))return;
      // The table body and its viewport (including a captured pointer's click)
      // belong to the table input owner. Generic
      // block selection must not prevent its native focus or open a second
      // selection toolbar. Explicit nested block handles remain independent.
      const cellTable=target.closest('[data-structured-table]');
      if(cellTable?.closest('[data-structured-block-id]')===row)return;
      if(structuredBlockSideGutter(root,target,event))return;
      const modified=event.ctrlKey||event.metaKey||event.shiftKey,structural=root.dataset.structuredSelectionMode==='blocks';
      if(target.closest('[data-table-cell]')?.closest('[data-structured-table]')?.getAttribute('data-table-marking')==='true')return;
      if(!modified&&structural&&!target.closest('[data-structured-table],[data-image-resize]'))return;
      if(!modified&&!structural&&target.closest('[contenteditable=true]'))return;
      const id=row.getAttribute('data-structured-block-id'),prior=this.adapter.selectedFragmentIdentity();if(!id)return;
      event.preventDefault();bodySelectionPointer=event.pointerId;
      root.dispatchEvent(new Event('structured-clear-table-selections'));focusStructuralSelection();
      this.routePointerSelection(id,{toggle:!!(event.ctrlKey||event.metaKey)&&!event.shiftKey,rangeAnchor:event.shiftKey?prior.anchorBlockId||id:null,additive:!!(event.ctrlKey||event.metaKey)});
      this._syncSelectionPresentation(root);
      this._dispatchInteractionRequest(root,'structured-action-surface-request',{blockId:id,multi:true,surface:'selection-toolbar'},row);
    },true);
    root.addEventListener('click',event=>{
      if(bodySelectionPointer!==null){bodySelectionPointer=null;event.preventDefault();return;}
      const gapTrigger=event.target?.closest?.('[data-structured-insertion-trigger="true"]');if(gapTrigger){event.preventDefault();this._activateGap(root,gapTrigger);return;}
      const handle=event.target?.closest?.('[data-structured-block-handle="true"]');if(handle){event.preventDefault();if(event.shiftKey||event.ctrlKey||event.metaKey){const id=handle.getAttribute('data-block-handle'),prior=this.adapter.selectedFragmentIdentity();root.dispatchEvent(new Event('structured-clear-table-selections'));focusStructuralSelection();this.routePointerSelection(id,{toggle:!event.shiftKey,rangeAnchor:event.shiftKey?prior.anchorBlockId||id:null,additive:event.ctrlKey||event.metaKey});this._syncSelectionPresentation(root);this._dispatchInteractionRequest(root,'structured-action-surface-request',{blockId:id,multi:true,surface:'selection-toolbar'},handle);return;}if(state.suppressNextHandleClick){state.suppressNextHandleClick=false;return;}this._activateHandle(root,handle,{surface:'block-menu',route:'handle-click'});return;}
      if(event.defaultPrevented||event.target?.closest?.('[data-table-cell]')?.closest('[data-structured-table]')?.getAttribute('data-table-marking')==='true')return;
      const row=event.target?.closest?.('[data-structured-block-id]'),cellTable=event.target?.closest?.('[data-structured-table]');
      if(row&&cellTable?.closest('[data-structured-block-id]')===row)return;
      if(row&&this.mode==='edit'&&!event.target?.closest?.('button,a,input,textarea,select,summary,[contenteditable=true]')){const blockId=row.getAttribute('data-structured-block-id');if(blockId){root.dispatchEvent(new Event('structured-clear-table-selections'));focusStructuralSelection();this.routePointerSelection(blockId,{toggle:!!(event.ctrlKey||event.metaKey)&&!event.shiftKey,additive:!!(event.ctrlKey||event.metaKey),rangeAnchor:event.shiftKey?this.adapter.selectedFragmentIdentity()?.anchorBlockId||blockId:null});this._syncSelectionPresentation(root);this._dispatchInteractionRequest(root,'structured-action-surface-request',{blockId,multi:true,surface:'selection-toolbar'},row);}}
    });
    root.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&this._domDrag.has(root)){event.preventDefault();event.stopPropagation();cancelDrag('structured-pointer-escape');return;}
      const selectionHandle=event.target?.closest?.('[data-structured-block-handle="true"]');
      if(selectionHandle&&event.key===' '&&(event.ctrlKey||event.metaKey||event.shiftKey)){
        event.preventDefault();event.stopPropagation();const id=selectionHandle.getAttribute('data-block-handle'),prior=this.adapter.selectedFragmentIdentity();
        root.dispatchEvent(new Event('structured-clear-table-selections'));focusStructuralSelection();
        this.routePointerSelection(id,{toggle:!event.shiftKey,rangeAnchor:event.shiftKey?prior.anchorBlockId||id:null,additive:event.ctrlKey||event.metaKey});
        this._syncSelectionPresentation(root);this._dispatchInteractionRequest(root,'structured-action-surface-request',{blockId:id,multi:true,surface:'selection-toolbar'},selectionHandle);return;
      }
      const handle=event.target?.closest?.('[data-structured-block-handle="true"]');if(handle&&((event.key==='Enter'||event.key===' ')||(event.key==='F10'&&event.shiftKey)||event.key==='ContextMenu')){event.preventDefault();this._activateHandle(root,handle,{surface:(event.key==='F10'||event.key==='ContextMenu')?'shift-f10':'block-menu',route:'handle-keyboard'});return;}
      const gap=event.target?.closest?.('[data-structured-insertion-trigger="true"]');if(gap&&(event.key==='Enter'||event.key===' ')){event.preventDefault();this._activateGap(root,gap);}
    });
    root.addEventListener('contextmenu',event=>{
      const gapTrigger=event.target?.closest?.('[data-structured-insertion-trigger="true"]');if(gapTrigger&&this.mode==='edit'&&!gapTrigger.disabled){event.preventDefault();event.stopPropagation?.();this._activateGap(root,gapTrigger,{activation:'secondary-direct-paragraph'});return;}
      const handle=event.target?.closest?.('[data-structured-block-handle="true"]')||event.target?.closest?.('[data-structured-block-id]')?.querySelector?.(':scope>.handlecol [data-structured-block-handle="true"]');if(handle){event.preventDefault();if(this.mode==='edit')this._activateHandle(root,handle,{surface:'shift-f10',route:'block-contextmenu'});else{const blockId=handle.getAttribute('data-block-handle');if(blockId)this._dispatchInteractionRequest(root,'structured-action-surface-request',{blockId,surface:'shift-f10',actionOwner:this.adapter.actionDescriptorOwner.owner,request:{ok:true,code:'READ_ONLY_ACTION_SURFACE',actions:this.adapter.actionDescriptors('shift-f10',{mode:this.mode,blockId})}},handle);}}
    });
    root.addEventListener('pointerdown',event=>{
      // Suppress only the click generated by the completed/cancelled drag.
      // A new pointer gesture is an independent intent, even if that earlier
      // generated click landed on a gap and never visited a handle.
      state.suppressNextHandleClick=false;
      const handle=event.target?.closest?.('[data-structured-block-handle="true"]');if(!handle||event.shiftKey||event.ctrlKey||event.metaKey||event.button!==0||this.mode!=='edit'||handle.getAttribute('data-structured-drag-enabled')!=='true')return;
      const sourceBlockId=handle.getAttribute('data-block-handle');if(!sourceBlockId)return;const selected=this.adapter.selectedFragmentIdentity();if(!selected.blockIds.includes(sourceBlockId))this.routePointerSelection(sourceBlockId);const sourceBlockIds=this.adapter.selectedFragmentIdentity().blockIds;this._syncSelectionPresentation(root);const begin=this.beginPointerDrag({sourceBlockId,sourceBlockIds,pointerId:event.pointerId??null,startX:event.clientX,startY:event.clientY});if(!begin.ok)return;
      let scroller=root;while(scroller.parentElement&&(!/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)||scroller.scrollHeight<=scroller.clientHeight))scroller=scroller.parentElement;
      const abort=new AbortController();this._domDrag.set(root,{sourceBlockId,pointerId:event.pointerId??null,handle,active:false,target:null,scroller,count:sourceBlockIds.length,abort});root.ownerDocument.defaultView.addEventListener('blur',()=>cancelDrag('structured-window-blur'),{once:true,signal:abort.signal});root.ownerDocument.defaultView.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();cancelDrag('structured-pointer-escape');}},{capture:true,signal:abort.signal});const reflow=()=>{const current=this._domDrag.get(root);if(current?.active&&current.point)updateDrag(current.point,false);};root.ownerDocument.defaultView.addEventListener('resize',reflow,{signal:abort.signal});root.ownerDocument.addEventListener('scroll',reflow,{capture:true,signal:abort.signal});handle.setPointerCapture?.(event.pointerId);
    });
    root.addEventListener('pointermove',event=>{
      if(this._domDrag.get(root)?.pointerId===event.pointerId)updateDrag(event);}
    );
    root.addEventListener('pointerup',event=>{
      if(this._domDrag.get(root)?.pointerId!==event.pointerId)return;
      const previous=this._domDrag.get(root),shown=previous.previewKey,wasActive=previous.active;updateDrag(event,false);const current=this._domDrag.get(root),visible=wasActive&&shown===current.previewKey&&current.indicatorVisible&&current.indicator?.refresh();const drag=clearDrag();if(!drag)return;
      if(!drag.active){this.cancelPointerDrag('structured-handle-click');return;}
      event.preventDefault();state.suppressNextHandleClick=true;
      const cameraMutation=drag.target&&visible?beginStructuralViewportMutation(root,this.adapter,'move',drag.sourceBlockId):null;
      const result=drag.target&&visible?this.commitPointerDrag({target:drag.target,transactionLabel:'Structured handle pointer reorder'}):this.cancelPointerDrag('structured-handle-drag-no-target');
      if(result?.changed){
        commitStructuralViewportMutation(cameraMutation,drag.sourceBlockId);
        if(this._dispatchInteractionRequest(root,'structured-document-change',{result,cameraMutation},drag.handle)){
          this.renderInto(root);
          const target=root.querySelector('[data-structured-block-id="'+CSS.escape(drag.sourceBlockId)+'"]');
          if(target)revealViewportTarget(target,{scope:root,blockStart:true,margin:0});
        }
      }else finishStructuralViewportMutation(cameraMutation);
    });
    root.addEventListener('pointercancel',()=>cancelDrag('structured-pointer-cancel'));
    root.addEventListener('lostpointercapture',()=>cancelDrag('structured-pointer-capture-lost'));
    return true;
  }
  cancelDOMGesture(root,reason='structured-owner-cancel'){return this._boundRoots.get(root)?.cancel?.(reason);}
  routeKeydown(event:{key?:string;target?:EventTarget;[key:string]:unknown}={},context:{allowedGlobalCommands?:string[];target?:EventTarget;[key:string]:unknown}={}){
    this.assertCanonicalOwners();
    const ownership=this.inputKeymapOwner.inputOwnershipDescriptor({allowedGlobalCommands:context.allowedGlobalCommands||[],familyShortcut:event.key==='Enter'||(event.ctrlKey||event.metaKey)&&!event.altKey&&(event.code==='Space'||event.key===' ')}),familyKeymap=this.inputKeymapOwner.descriptor();
    const globalResult=this.globalInputKeymapOwner.handleKeydown(event,{...context,inputOwnership:ownership,familyKeymap,target:context.target||event.target});
    const result=this.inputKeymapOwner.handleKeydown(event,{...context,caret:context.caret||(context.blockId?context:undefined),mode:this.mode,globalResult});
    this._receipt('keyboard.route',{key:event.key||null,globalOwner:this.globalInputKeymapOwner.owner,inputOwner:this.inputKeymapOwner.owner,globalCode:globalResult.code,structuredCode:result.code});
    return {hostOwner:this.owner,globalResult,result,inputOwner:this.inputKeymapOwner.owner};
  }
  routeComposition(kind,event={},context={}){this.assertCanonicalOwners();const method=kind==='start'?'handleCompositionStart':kind==='update'?'handleCompositionUpdate':kind==='end'?'handleCompositionEnd':null;if(!method)throw Error('UNKNOWN_COMPOSITION_ROUTE');const result=this.inputKeymapOwner[method](event,{...context,mode:this.mode});return {...result,hostOwner:this.owner,delegatedOwner:this.inputKeymapOwner.owner};}
  routeClipboard(command,payload={}){this.assertCanonicalOwners();if(!CLIPBOARD_COMMANDS.includes(command))throw Error('UNKNOWN_STRUCTURED_CLIPBOARD_COMMAND');const result=this.commands.execute(command,{...payload,mode:this.mode,route:'structured-surface-host:clipboard'});return {...result,hostOwner:this.owner,delegatedOwner:this.adapter.clipboardOwner.owner};}
  routeAction(actionId,context:{surface?:string;[key:string]:unknown}={}){this.assertCanonicalOwners();const result=this.adapter.executeStructuredAction(actionId,{...context,mode:this.mode,surface:context.surface||'block-menu',route:'structured-surface-host:action'});return {...result,hostOwner:this.owner,delegatedOwner:this.adapter.actionDescriptorOwner.owner};}
  routeCommand(command,payload:{route?:string;[key:string]:unknown}={}){this.assertCanonicalOwners();const result=this.commands.execute(command,{...payload,mode:this.mode,route:payload.route||'structured-surface-host:command'});return {...result,hostOwner:this.owner};}
  _readModeDragDenial(route){return {ok:false,changed:false,code:'EDIT_MODE_REQUIRED',reason:'Structured reorder requires edit mode',owner:this.owner,hostOwner:this.owner,delegatedOwner:this.adapter.dragDropOwner.owner,availabilityOwner:this.adapter.commandAvailabilityOwner.owner,route};}
  beginPointerDrag(payload={}){this.assertCanonicalOwners();if(this.mode!=='edit'){if(this.adapter.dragDropOwner.pointer)this.adapter.dragDropOwner.cancelPointer('structured-surface-read-mode');return this._readModeDragDenial('pointer-begin');}return {...this.adapter.dragDropOwner.beginPointer(payload),hostOwner:this.owner,delegatedOwner:this.adapter.dragDropOwner.owner};}
  updatePointerDrag(payload={}){this.assertCanonicalOwners();if(this.mode!=='edit'){if(this.adapter.dragDropOwner.pointer)this.adapter.dragDropOwner.cancelPointer('structured-surface-read-mode');return this._readModeDragDenial('pointer-update');}return {...this.adapter.dragDropOwner.updatePointer(payload),hostOwner:this.owner,delegatedOwner:this.adapter.dragDropOwner.owner};}
  commitPointerDrag(payload={}){this.assertCanonicalOwners();if(this.mode!=='edit'){if(this.adapter.dragDropOwner.pointer)this.adapter.dragDropOwner.cancelPointer('structured-surface-read-mode');return this._readModeDragDenial('pointer-commit');}return {...this.adapter.dragDropOwner.commitPointer(payload),hostOwner:this.owner,delegatedOwner:this.adapter.dragDropOwner.owner};}
  cancelPointerDrag(reason='cancelled'){this.assertCanonicalOwners();return {...this.adapter.dragDropOwner.cancelPointer(reason),hostOwner:this.owner,delegatedOwner:this.adapter.dragDropOwner.owner};}
  reorderKeyboard(blockId,direction,options={}){this.assertCanonicalOwners();if(this.mode!=='edit'){const availability=this.adapter.commandAvailabilityOwner.inspect(direction==='up'?'block.moveUp':'block.moveDown',{mode:this.mode,blockId,route:'structured-surface-host:keyboard-reorder'});return {...this._readModeDragDenial(`keyboard-${direction}`),code:availability.code,reason:availability.reason,availability};}return {...this.adapter.dragDropOwner.reorderKeyboard(blockId,direction,options),hostOwner:this.owner,delegatedOwner:this.adapter.dragDropOwner.owner};}
  _validateContentPatch(blockId,patch){
    if(!isPlainObject(patch))throw Error('STRUCTURED_CONTENT_PATCH_MUST_USE_ACCEPTED_NON_STRUCTURAL_FIELDS');
    const keys=Object.keys(patch);if(!keys.length)throw Error('STRUCTURED_CONTENT_PATCH_MUST_USE_ACCEPTED_NON_STRUCTURAL_FIELDS');
    const formatKeys=keys.filter(key=>FORMAT_PATCH_KEYS.has(key));
    if(formatKeys.length)return {ok:false,formatKeys:formatKeys.sort()};
    if(keys.some(key=>!CONTENT_PATCH_KEYS.has(key)))throw Error('STRUCTURED_CONTENT_PATCH_MUST_USE_ACCEPTED_NON_STRUCTURAL_FIELDS');
    const document=this.adapter.transactionOwner.readonlySnapshot(),ref=this.adapter.treeKernel.findRef(document.blocks,blockId);if(!ref)throw Error('UNKNOWN_STRUCTURED_BLOCK');
    const block=ref.block,type=block.type;
    if(type==='toggle'){
      for(const key of keys){if(!['title','titleHtml','open'].includes(key))throw Error(`STRUCTURED_CONTENT_FIELD_NOT_APPLICABLE:${type}:${key}`);if(key==='open'&&typeof patch[key]!=='boolean')throw Error('STRUCTURED_TOGGLE_OPEN_BOOLEAN_REQUIRED');if((key==='title'||key==='titleHtml')&&typeof patch[key]!=='string')throw Error(`STRUCTURED_TOGGLE_${key==='title'?'TITLE':'TITLE_HTML'}_STRING_REQUIRED`);}
    }else if(type==='code'){
      for(const key of keys)if(!['codeText','annotations','language','languageMode'].includes(key))throw Error(`STRUCTURED_CONTENT_FIELD_NOT_APPLICABLE:${type}:${key}`);
      if('codeText' in patch&&typeof patch.codeText!=='string')throw Error('STRUCTURED_CODE_TEXT_STRING_REQUIRED');
      if('language' in patch&&typeof patch.language!=='string')throw Error('STRUCTURED_CODE_LANGUAGE_STRING_REQUIRED');
      if('languageMode' in patch&&!['AUTO','DECLARED'].includes(patch.languageMode))throw Error('STRUCTURED_CODE_LANGUAGE_MODE_INVALID');
      const effectiveText='codeText' in patch?patch.codeText:String(block.codeText??block.html??'');
      if('annotations' in patch)assertCodeAnnotations(patch.annotations,effectiveText);
    }else{
      for(const key of keys)if(key!=='html')throw Error(`STRUCTURED_CONTENT_FIELD_NOT_APPLICABLE:${type}:${key}`);
      if(!HTML_CONTENT_BLOCK_TYPES.has(type))throw Error(`STRUCTURED_HTML_CONTENT_NOT_APPLICABLE:${type}`);
      if(typeof patch.html!=='string')throw Error('STRUCTURED_HTML_CONTENT_STRING_REQUIRED');
    }
    return {ok:true,blockType:type,document};
  }
  updateContent(blockId,patch:Partial<StructuredBlock>={}, {readonlyProjection=false}={}){
    this.assertCanonicalOwners();
    if(this.mode!=='edit')return {ok:false,changed:false,code:'EDIT_MODE_REQUIRED',owner:this.owner,delegatedOwner:this.adapter.transactionOwner.owner};
    const validation=this._validateContentPatch(blockId,patch);
    if(!validation.ok)return {ok:false,changed:false,code:'FORMAT_UPDATE_REQUIRES_CANONICAL_COMMAND',reason:'Direction, alignment, and background must route through StructuredCommandAvailabilityOwner-backed commands',owner:this.owner,delegatedOwner:this.adapter.commandAvailabilityOwner.owner,rejectedKeys:validation.formatKeys};
    const beforeDocument=validation.document,beforeRef=this.adapter.treeKernel.findRef(beforeDocument.blocks,blockId),beforeBlock=beforeRef?.block,normalizedPatch:Partial<StructuredBlock>={...patch};if(validation.blockType==='code'&&'codeText' in normalizedPatch){if(!('annotations' in normalizedPatch))normalizedPatch.annotations=transformCodeAnnotations(beforeBlock?.annotations,beforeBlock?.codeText??beforeBlock?.html??'',normalizedPatch.codeText);if(!('languageMode' in normalizedPatch)&&!('language' in normalizedPatch)){const state=resolveCodeLanguageState(beforeBlock||{},normalizedPatch.codeText);normalizedPatch.languageMode=state.mode;normalizedPatch.language=state.resolved;}}if(Object.entries(normalizedPatch).every(([key,value])=>JSON.stringify(beforeBlock?.[key])===JSON.stringify(value)))return {ok:true,changed:false,code:'NO_CHANGE',owner:this.owner,delegatedOwner:this.adapter.transactionOwner.owner,mutationByHost:false,historyFrameDelta:0,workingRevisionDelta:0,document:readonlyProjection?beforeDocument:clone(beforeDocument)};const before=this.adapter.transactionDescriptor(),document=this.adapter.updateBlock(blockId,normalizedPatch,{readonlyProjection}),after=this.adapter.transactionDescriptor(),historyFrameDelta=after.historyLength-before.historyLength,workingRevisionDelta=after.workingRevision-before.workingRevision;
    if(historyFrameDelta===0&&workingRevisionDelta===0&&JSON.stringify(beforeDocument)===JSON.stringify(document))return {ok:true,changed:false,code:'NO_CHANGE',owner:this.owner,delegatedOwner:this.adapter.transactionOwner.owner,mutationByHost:false,historyFrameDelta:0,workingRevisionDelta:0,document};
    const historyIndexDelta=after.historyIndex-before.historyIndex;if(historyIndexDelta!==1||after.historyLength!==after.historyIndex+1||workingRevisionDelta!==1)throw Error(`STRUCTURED_CONTENT_UPDATE_NON_ATOMIC_TRANSACTION:${historyIndexDelta}:${workingRevisionDelta}`);
    return {ok:true,changed:true,code:'CONTENT_UPDATED_THROUGH_ACCEPTED_TRANSACTION_OWNER',owner:this.owner,delegatedOwner:this.adapter.transactionOwner.owner,mutationByHost:false,historyFrameCreated:1,historyFrameDelta,workingRevisionDelta,document,receipt:this._receipt('content.update',{blockId,blockType:validation.blockType,transactionOwner:this.adapter.transactionOwner.owner,historyFrameDelta,workingRevisionDelta})};
  }
}
