// Deterministic selected-cell custody planner shared by editor and provider.
import type {StructuredBlock} from '../structured.js';
import {losslessJson,stringifyDeepJson} from './json-text.js';
import {hasTableCellContent,reseedStructuredBlocks,tableIdentities} from './table.js';
const clone=value=>JSON.parse(losslessJson(value));
const same=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
const address=(r,c)=>JSON.stringify([r,c]);
export const CELL_CUT_BEFORE='cep.structured.cell-cut.before.v1:';
export const CELL_CUT_RESULT='cep.structured.cell-cut.result.v1:';
const id=value=>typeof value==='string'&&value.length>0;
const idList=value=>Array.isArray(value)&&value.length>0&&value.every(id)&&new Set(value).size===value.length;
export function readCellCutIdentity(reason){
  const prefix=String(reason||'').startsWith(CELL_CUT_BEFORE)?CELL_CUT_BEFORE:String(reason||'').startsWith(CELL_CUT_RESULT)?CELL_CUT_RESULT:null;
  if(!prefix)return null;
  try{
    const v=JSON.parse(reason.slice(prefix.length));
    if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v.token)||!id(v.domainKind)||!id(v.tableId)||!idList(v.cellIds)||!idList(v.blankIds)||v.blankIds.length!==v.cellIds.length||!/^[a-f0-9]{64}$/.test(v.wireDigest||''))return {invalid:true};
    if(prefix===CELL_CUT_RESULT&&(!id(v.targetTableId)||!idList(v.targetCellIds)))return {invalid:true};
    return {...v,phase:prefix===CELL_CUT_BEFORE?'before':'result'};
  }catch{return {invalid:true};}
}
export function cellClipboardTable(blocks,tableId){
  const pending=[...blocks];
  while(pending.length){const block=pending.pop();if(block.id===tableId){if(block.type!=='table'||!block.table||!Array.isArray(block.children))throw Error('TABLE_CLIPBOARD_SOURCE_INVALID');return block;}for(const child of block.children||[])pending.push(child);}
  throw Error('TABLE_CLIPBOARD_TARGET_UNAVAILABLE');
}
function grid(table:StructuredBlock){
  const rows=new Map(table.table.rows.map((entry,i)=>[entry.id,i])),columns=new Map(table.table.columns.map((entry,i)=>[entry.id,i])),byId=new Map(table.children.map(cell=>[cell.id,cell])),byAddress=new Map(table.children.map(cell=>[address(cell.cell.rowId,cell.cell.columnId),cell]));
  return {rows,columns,byId,position:(cell:StructuredBlock)=>({r:rows.get(cell.cell.rowId),c:columns.get(cell.cell.columnId)}),at:(r,c)=>byAddress.get(address(table.table.rows[r]?.id,table.table.columns[c]?.id))};
}
function selected(table:StructuredBlock,ids:string[],{source=false}={}){
  if(!idList(ids))throw Error('TABLE_CELL_SELECTION_REQUIRED');
  const model=grid(table),wanted=new Set(ids),cells=ids.map(value=>model.byId.get(value));
  if(cells.some(cell=>!cell))throw Error('TABLE_CELL_UNAVAILABLE');
  let top=Infinity,left=Infinity,bottom=-1,right=-1;
  for(const cell of cells){const {r,c}=model.position(cell);top=Math.min(top,r);left=Math.min(left,c);bottom=Math.max(bottom,r);right=Math.max(right,c);if(source&&cell.cell.formula?.references.some(ref=>!wanted.has(ref)))throw Error('TABLE_COPY_EXTERNAL_FORMULA_REFERENCE');}
  const merges=[];
  for(const span of table.table.merges){const ids=span.rowIds.flatMap(r=>span.columnIds.map(c=>model.at(model.rows.get(r),model.columns.get(c))?.id)),count=ids.filter(value=>wanted.has(value)).length;
    if(count&&count!==ids.length&&source)throw Error('TABLE_COPY_PARTIAL_MERGE');if(count===ids.length)merges.push(span);}
  return {model,wanted,cells,top,left,bottom,right,merges};
}
export function clearCellClipboard(blocks,meta){
  const next=clone(blocks),table=cellClipboardTable(next,meta.tableId),selection=selected(table,meta.cellIds,{source:true});
  if(!idList(meta.blankIds)||meta.blankIds.length!==meta.cellIds.length)throw Error('TABLE_CUT_BLANK_IDENTITY_INVALID');
  const occupied=new Set(),pending=[...next];while(pending.length){const block=pending.pop();occupied.add(block.id);for(const axis of tableIdentities(block))occupied.add(axis);for(const child of block.children||[])pending.push(child);}
  if(meta.blankIds.some(value=>occupied.has(value)))throw Error('TABLE_CUT_BLANK_IDENTITY_OCCUPIED');
  selection.cells.forEach((cell,i)=>{cell.children=[{id:meta.blankIds[i],type:'paragraph',html:''}];delete cell.cell.formula;});
  return next;
}
function columnLabel(index){let text='';for(let n=index+1;n>0;n=Math.floor((n-1)/26))text=String.fromCharCode(65+(n-1)%26)+text;return text;}
function remapFormula(formula,ids,from,to,source,destination,{move,sameTable,origin}){
  if(!formula)return undefined;
  const copy=clone(formula),src=from.position(source),dst=to.position(destination);
  copy.references=copy.references.map((ref,i)=>{
    const mapped=ids.get(ref),item=from.byId.get(ref);
    if(!mapped||!item)throw Error('TABLE_COPY_EXTERNAL_FORMULA_REFERENCE');
    // Moving selected contents follows the transferred reference target.
    // Copy uses the existing A1 relative/$absolute coordinate contract.
    const mode=copy.referenceModes?.[i];if(move||!mode)return mapped;
    const point=from.position(item);
    const r=mode.rowAbsolute?(sameTable?to.rows.get(item.cell.rowId):point.r+origin.rowOffset):dst.r+point.r-src.r;
    const c=mode.columnAbsolute?(sameTable?to.columns.get(item.cell.columnId):point.c+origin.columnOffset):dst.c+point.c-src.c;
    return to.at(r,c)?.id??'#REF!';
  });
  // Keep the authored expression when coordinates cannot be represented;
  // the canonical resolved IDs expose the explicit invalid-reference state.
  if(copy.expression!==undefined&&copy.references.every(ref=>to.byId.has(ref)))copy.expression='='+copy.operation.toUpperCase()+'('+copy.references.map((ref,i)=>{const {r,c}=to.position(to.byId.get(ref)),mode=copy.referenceModes?.[i];return (mode?.columnAbsolute?'$':'')+columnLabel(c)+(mode?.rowAbsolute?'$':'')+(r+1);}).join(',')+')';
  return copy;
}
export function pasteCellClipboard(blocks,sourceTable,sourceIds,targetTableId,targetIds,{move=false,allocateId=()=>crypto.randomUUID(),sameTable=false,origin={rowOffset:0,columnOffset:0}}={}){
  if(!Number.isSafeInteger(origin.rowOffset)||origin.rowOffset<0||!Number.isSafeInteger(origin.columnOffset)||origin.columnOffset<0)throw Error('TABLE_CLIPBOARD_ORIGIN_INVALID');
  const next=clone(blocks),target=cellClipboardTable(next,targetTableId),from=selected(sourceTable,sourceIds,{source:true}),to=selected(target,targetIds);
  if(to.top+from.bottom-from.top>=target.table.rows.length||to.left+from.right-from.left>=target.table.columns.length)throw Error('TABLE_PASTE_RANGE_OUTSIDE_TABLE');
  const pairs=from.cells.map(source=>{const {r,c}=from.model.position(source),destination=to.model.at(to.top+r-from.top,to.left+c-from.left);if(!destination)throw Error('TABLE_CELL_UNAVAILABLE');if(hasTableCellContent(destination))throw Error('TABLE_CONTENT_CONFIRMATION_REQUIRED');return {source,destination};});
  const destinationIds=new Set(pairs.map(pair=>pair.destination.id));
  if(targetIds.length>1&&(targetIds.length!==destinationIds.size||targetIds.some(value=>!destinationIds.has(value))))throw Error('TABLE_PASTE_SELECTION_SHAPE_MISMATCH');
  const mapping=new Map(pairs.map(pair=>[pair.source.id,pair.destination.id]));
  const translated=from.merges.map(span=>({rowIds:span.rowIds.map(value=>target.table.rows[to.top+from.model.rows.get(value)-from.top].id),columnIds:span.columnIds.map(value=>target.table.columns[to.left+from.model.columns.get(value)-from.left].id)}));
  for(const span of target.table.merges){
    const intersects=span.rowIds.some(r=>span.columnIds.some(c=>destinationIds.has(to.model.at(to.model.rows.get(r),to.model.columns.get(c))?.id)));
    if(intersects&&!translated.some(value=>same(value,span)))throw Error('TABLE_PASTE_TARGET_MERGED');
  }
  for(const span of translated)if(!target.table.merges.some(value=>same(value,span)))target.table.merges.push(span);
  const forest=from.cells.flatMap(cell=>cell.children),copied=move?clone(forest):reseedStructuredBlocks(forest,allocateId);
  let offset=0;
  for(const {source,destination} of pairs){
    const {rowId,columnId}=destination.cell;
    destination.children=copied.slice(offset,offset+source.children.length);offset+=source.children.length;
    destination.cell={...clone(source.cell),rowId,columnId};
    if(source.cell.formula)destination.cell.formula=remapFormula(source.cell.formula,mapping,from.model,to.model,source,destination,{move,sameTable,origin});
  }
  return {blocks:next,cellIds:pairs.map(pair=>pair.destination.id)};
}
export function moveCellClipboard(before,meta,targetTableId,targetCellIds){
  const cut=clearCellClipboard(before,meta),source=cellClipboardTable(before,meta.tableId);
  return pasteCellClipboard(cut,source,meta.cellIds,targetTableId,targetCellIds,{move:true});
}
