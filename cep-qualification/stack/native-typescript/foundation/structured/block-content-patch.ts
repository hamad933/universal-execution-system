import {losslessJson} from './json-text.js';
import type {StructuredBlock,StructuredDocument} from '../structured.js';

export const STRUCTURED_NON_STRUCTURAL_PATCH_FIELDS:readonly string[]=Object.freeze([
  'html','title','titleHtml','open','align','dir','bg','background','codeText','annotations','language','languageMode'
]);
import type {StructuredTable,TableAxis} from './table.js';

type BlockContentChange={id:string;set:Record<string,unknown>;unset:string[]};
type TableAxisChange={upsert:TableAxis[];order?:string[]};
type TableMetadataChange={set:Record<string,unknown>;unset:string[];rows?:TableAxisChange;columns?:TableAxisChange};
type TreeContentChange=BlockContentChange&{tableMetadata?:TableMetadataChange};
export type StructuredBlockContentPatch={version:1;documentRevision:string;changes:BlockContentChange[]};
type ChildItem={id:string;insert?:StructuredBlock};
type ChildSplice={parentId:string|null;afterId:string|null;remove:string[];items:ChildItem[];removeChildren?:true};
export type StructuredTreeEdit={version:2;documentRevision:string;title?:string;changes:TreeContentChange[];splices:ChildSplice[]};
export type StructuredCheckpointInput={version:1;kind:'exact-base';documentRevision:string}|{version:1;kind:'block-patch';patch:StructuredBlockContentPatch}|{version:1;kind:'tree-edit';patch:StructuredTreeEdit};
const allowed=new Set(STRUCTURED_NON_STRUCTURAL_PATCH_FIELDS);
const has=(object:object,key:string)=>Object.hasOwn(object,key);
const equal=(a:unknown,b:unknown)=>a===b||losslessJson(a)===losslessJson(b);
const isObject=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const treeFields=new Set([...allowed,'table','cell']);
const tableFields=new Set(['merges','headerRows','caption','appearance','bandFill','freezeHeaders','conditionalFills','savedViews']);
const tableAxes=['rows','columns'] as const;
const validId=(id:unknown):id is string=>typeof id==='string'&&id.length>0;

function projectTableMetadata(before:StructuredTable,after:StructuredTable):TableMetadataChange|null{
  if(before===after)return null;
  if(before.version!==1||after.version!==1)return null;
  const edit:TableMetadataChange={set:{},unset:[]};
  for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
    if(key==='version'||key==='rows'||key==='columns'||equal(before[key],after[key]))continue;
    if(!tableFields.has(key))return null;
    if(after[key]===undefined)edit.unset.push(key);else edit.set[key]=after[key];
  }
  for(const axis of tableAxes){
    const left=before[axis],right=after[axis];
    if(left===right)continue;
    const prior=new Map(left.map(item=>[item.id,item]));
    const upsert=right.filter(item=>!equal(prior.get(item.id),item));
    const reordered=left.length!==right.length||right.some((item,index)=>left[index]?.id!==item.id);
    if(upsert.length||reordered)edit[axis]={upsert,...(reordered?{order:right.map(item=>item.id)}:{})};
  }
  return Object.keys(edit.set).length||edit.unset.length||edit.rows||edit.columns?edit:null;
}

function applyTableMetadata(table:StructuredTable,edit:TableMetadataChange,invalid:()=>never){
  if(!isObject(edit)||!isObject(edit.set)||!Array.isArray(edit.unset)||
    Object.keys(edit).some(key=>!['set','unset','rows','columns'].includes(key))||
    [...Object.keys(edit.set),...edit.unset].some(key=>!tableFields.has(key))||
    new Set(edit.unset).size!==edit.unset.length||edit.unset.some(key=>has(edit.set,key)))invalid();
  const next={...table,...edit.set};
  for(const key of edit.unset)delete next[key];
  for(const axis of tableAxes){
    const update=edit[axis];
    if(update===undefined)continue;
    if(!isObject(update)||!Array.isArray(update.upsert)||
      Object.keys(update).some(key=>!['upsert','order'].includes(key)))invalid();
    const current=new Map(table[axis].map(item=>[item.id,item]));
    const order=update.order===undefined?[...current.keys()]:update.order;
    if(!Array.isArray(order)||order.some(id=>!validId(id))||new Set(order).size!==order.length)invalid();
    const ordered=new Set(order),updates=new Set<string>();
    for(const item of update.upsert){
      if(!isObject(item)||!validId(item.id)||!ordered.has(item.id)||updates.has(item.id))invalid();
      updates.add(item.id);
      current.set(item.id,item);
    }
    next[axis]=order.map(id=>current.get(id)??invalid());
  }
  return next;
}
const treeEditLimit=1024*1024;

/** Small content-only wire representation for an otherwise identical tree.
 * A structural/metadata edit, large replacement or unknown shape uses the
 * existing full-document request and the same durable revision owner. */
export function projectBlockContentPatch(base:StructuredDocument,document:StructuredDocument):StructuredBlockContentPatch|null{
  if(typeof document.revision!=='string'||document.id!==base.id)return null;
  const metadata=new Set([...Object.keys(base),...Object.keys(document)]);
  if([...metadata].some(key=>key!=='blocks'&&!equal(base[key],document[key])))return null;
  const pending=[[base.blocks,document.blocks]],changes:BlockContentChange[]=[];
  while(pending.length){
    const [before,after]=pending.pop()!;
    if(before===after)continue;
    if(before.length!==after.length)return null;
    for(let index=0;index<before.length;index++){
      const left=before[index],right=after[index];
      if(left===right)continue;
      if(left.id!==right.id||left.type!==right.type||has(left,'children')!==has(right,'children'))return null;
      const set:Record<string,unknown>={},unset=[];
      for(const key of new Set([...Object.keys(left),...Object.keys(right)])){
        if(key==='children'||equal(left[key],right[key]))continue;
        if(!allowed.has(key))return null;
        if(right[key]===undefined)unset.push(key);else set[key]=right[key];
      }
      if(unset.length||Object.keys(set).length){
        changes.push({id:right.id,set,unset});
        if(changes.length>128)return null;
      }
      if(left.children&&right.children)pending.push([left.children,right.children]);
    }
  }
  if(!changes.length)return null;
  const patch={version:1 as const,documentRevision:document.revision,changes};
  return losslessJson(patch).length<=16384?patch:null;
}

export function projectStructuredCheckpoint(base:StructuredDocument,document:StructuredDocument):StructuredCheckpointInput|null{
  if(base.id!==document.id||typeof document.revision!=='string'||!document.revision)return null;
  if(base===document||base.blocks===document.blocks&&
    [...new Set([...Object.keys(base),...Object.keys(document)])].every(key=>key==='blocks'||equal(base[key],document[key]))){
    return {version:1,kind:'exact-base',documentRevision:document.revision};
  }
  const patch=projectBlockContentPatch(base,document);
  if(patch)return {version:1,kind:'block-patch',patch};
  const edit=projectStructuredTreeEdit(base,document);
  return edit?{version:1,kind:'tree-edit',patch:edit}:null;
}

function positionedBlocks(blocks:StructuredBlock[]){
  const found=new Map<string,StructuredBlock>(),pending=[blocks];
  while(pending.length)for(const block of pending.pop()!){
    found.set(block.id,block);
    if(block.children?.length)pending.push(block.children);
  }
  return found;
}

/** Editor-owned identity and child-list changes; unsupported fields keep the
 * full-document route. Deleting or moving a subtree needs no copy of its body. */
export function projectStructuredTreeEdit(base:StructuredDocument,document:StructuredDocument):StructuredTreeEdit|null{
  if(base.id!==document.id||!document.revision)return null;
  const keys=new Set([...Object.keys(base),...Object.keys(document)]);
  for(const key of keys)if(!['blocks','title','revision'].includes(key)&&!equal(base[key],document[key]))return null;
  const originals=positionedBlocks(base.blocks),next=positionedBlocks(document.blocks);
  const changes:TreeContentChange[]=[],splices:ChildSplice[]=[];
  const patch:StructuredTreeEdit={version:2,documentRevision:document.revision,changes,splices};
  if(base.title!==document.title)patch.title=document.title;
  const splice=(parentId:string|null,before:StructuredBlock[]|undefined,after:StructuredBlock[]|undefined)=>{
    if(before===after)return;
    const left=before??[],right=after??[];
    let first=0,lastLeft=left.length,lastRight=right.length;
    while(first<lastLeft&&first<lastRight&&left[first].id===right[first].id)first++;
    while(first<lastLeft&&first<lastRight&&left[lastLeft-1].id===right[lastRight-1].id){lastLeft--;lastRight--;}
    if(first===lastLeft&&first===lastRight&&Boolean(before)===Boolean(after))return;
    splices.push({parentId,afterId:left[first-1]?.id??null,remove:left.slice(first,lastLeft).map(block=>block.id),
      items:right.slice(first,lastRight).map(block=>originals.has(block.id)?{id:block.id}:{id:block.id,insert:block}),
      ...(!after?{removeChildren:true}: {})});
  };
  splice(null,base.blocks,document.blocks);
  for(const [id,after] of next){
    const before=originals.get(id);
    if(!before||before===after)continue;
    if(before.type!==after.type)return null;
    const set:Record<string,unknown>={},unset:string[]=[];
    let tableMetadata:TableMetadataChange|undefined;
    for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
      if(key==='children')continue;
      if(key==='table'&&before.type==='table'&&before.table&&after.table){
        const metadata=projectTableMetadata(before.table,after.table);
        if(metadata){tableMetadata=metadata;continue;}
      }
      if(equal(before[key],after[key]))continue;
      if(!treeFields.has(key))return null;
      if(after[key]===undefined)unset.push(key);else set[key]=after[key];
    }
    if(unset.length||Object.keys(set).length||tableMetadata)changes.push({id,set,unset,...(tableMetadata?{tableMetadata}:{})});
    splice(id,before.children,after.children);
  }
  if(!changes.length&&!splices.length&&patch.title===undefined)return null;
  return losslessJson(patch).length<=treeEditLimit?patch:null;
}

export function applyStructuredTreeEdit(document:StructuredDocument,patch:StructuredTreeEdit){
  const invalid=():never=>{throw Error('STRUCTURED_TREE_EDIT_INVALID');};
  if(patch?.version!==2||typeof patch.documentRevision!=='string'||!patch.documentRevision||
     !Array.isArray(patch.splices)||!Array.isArray(patch.changes)||losslessJson(patch).length>treeEditLimit||
     Object.keys(patch).some(key=>!['version','documentRevision','title','splices','changes'].includes(key))||
     (Object.hasOwn(patch,'title')&&typeof patch.title!=='string'))invalid();
  const blocks=positionedBlocks(document.blocks),parents=new Set<string|null>(),changed=new Map<string,StructuredBlock>();
  const resolved=[];
  for(const edit of patch.splices){
    if(!edit||!(edit.parentId===null||typeof edit.parentId==='string')||!(edit.afterId===null||typeof edit.afterId==='string')||
       !Array.isArray(edit.remove)||!Array.isArray(edit.items)||parents.has(edit.parentId)||
       (edit.removeChildren!==undefined&&(edit.removeChildren!==true||edit.parentId===null)))invalid();
    parents.add(edit.parentId);
    const parent=edit.parentId===null?null:blocks.get(edit.parentId);
    if(edit.parentId!==null&&!parent)invalid();
    const current=(parent?parent.children:document.blocks)??[];
    const anchor=edit.afterId===null?-1:current.findIndex(block=>block.id===edit.afterId);
    if(anchor<0&&edit.afterId!==null)invalid();
    if(edit.remove.some((id,i)=>current[anchor+1+i]?.id!==id))invalid();
    const insertions=edit.items.map(item=>{
      if(!item||typeof item.id!=='string'||!item.id)invalid();
      if(item.insert){if(item.insert.id!==item.id||blocks.has(item.id))invalid();return item.insert;}
      const existing=blocks.get(item.id);
      if(!existing)invalid();
      return existing!;
    });
    const children=[...current.slice(0,anchor+1),...insertions,...current.slice(anchor+1+edit.remove.length)];
    if(edit.removeChildren&&children.length)invalid();
    resolved.push({parent,children,removeChildren:edit.removeChildren});
  }
  for(const change of patch.changes){
    const block=blocks.get(change?.id);
    if(!block||changed.has(change.id)||!isObject(change.set)||!Array.isArray(change.unset)||
       Object.keys(change).some(key=>!['id','set','unset','tableMetadata'].includes(key))||
       [...Object.keys(change.set),...change.unset].some(key=>!treeFields.has(key)||(key==='table'&&block.type!=='table')||(key==='cell'&&block.type!=='table-cell'))||
       new Set(change.unset).size!==change.unset.length||change.unset.some(key=>has(change.set,key)))invalid();
    if(change.tableMetadata!==undefined){
      if(block.type!=='table'||!block.table||has(change.set,'table')||change.unset.includes('table'))invalid();
      block.table=applyTableMetadata(block.table,change.tableMetadata,invalid);
    }
    changed.set(change.id,block);
    for(const key of change.unset)delete block![key];
    Object.assign(block!,change.set);
  }
  for(const {parent,children,removeChildren} of resolved){
    if(!parent)document.blocks=children;
    else if(removeChildren)delete parent.children;
    else parent.children=children;
  }
  if(patch.title!==undefined)document.title=patch.title;
  document.revision=patch.documentRevision;
  return resolved.length?null:changed;
}

/** The provider calls this only on an exact, verified revision it owns. */
export function blockContentPatchTargets(patch:StructuredBlockContentPatch){
  if(patch?.version!==1||typeof patch.documentRevision!=='string'||!patch.documentRevision||
    !Array.isArray(patch.changes)||!patch.changes.length||patch.changes.length>128||losslessJson(patch).length>16384)
    throw Error('STRUCTURED_CONTENT_PATCH_INVALID');
  const updates=new Map<string,BlockContentChange>();
  for(const change of patch.changes){
    if(typeof change?.id!=='string'||!change.id||updates.has(change.id)||!isObject(change.set)||!Array.isArray(change.unset)||
      [...Object.keys(change.set),...change.unset].some(key=>!allowed.has(key))||new Set(change.unset).size!==change.unset.length||
      change.unset.some(key=>has(change.set,key))||!change.unset.length&&!Object.keys(change.set).length)
      throw Error('STRUCTURED_CONTENT_PATCH_INVALID');
    updates.set(change.id,change);
  }
  return updates;
}

export function applyBlockContentPatch(document:StructuredDocument,patch:StructuredBlockContentPatch,applied?:Map<string,StructuredBlock>){
  const updates=blockContentPatchTargets(patch);
  const pending:StructuredBlock[]=[...document.blocks];
  const targets=new Map<string,StructuredBlock>();
  while(pending.length&&targets.size<updates.size){
    const block=pending.pop()!;
    if(updates.has(block.id))targets.set(block.id,block);
    for(const child of block.children||[])pending.push(child);
  }
  if(targets.size!==updates.size)throw Error('STRUCTURED_CONTENT_PATCH_TARGET_UNAVAILABLE');
  for(const [id,update] of updates){
    const block=targets.get(id)!;
    for(const key of update.unset)delete block[key];
    Object.assign(block,update.set);
    applied?.set(id,block);
  }
  document.revision=patch.documentRevision;
  return document;
}
