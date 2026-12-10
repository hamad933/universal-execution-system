// Deterministic selected-cell custody planner shared by editor and provider.
import type {StructuredBlock} from '../structured.js';
import {losslessJson,stringifyDeepJson} from './json-text.js';
import {hasTableCellContent,reseedStructuredBlocks,tableIdentities,prepareTableCopyPlacement,applyTableEdit,copyFormula} from './table.js';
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
    if(v.placementPolicy!==undefined&&v.placementPolicy!=='lossless-v2'||v.targetGap!=null&&(!['rows','columns'].includes(v.targetGap.axis)||!Number.isSafeInteger(v.targetGap.index)||v.targetGap.index<0))return {invalid:true};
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
function selected(table:StructuredBlock,ids:string[],{source=false,allowLocalReferences=false}={}){
  if(!idList(ids))throw Error('TABLE_CELL_SELECTION_REQUIRED');
  const model=grid(table),wanted=new Set(ids),cells=ids.map(value=>model.byId.get(value));
  if(cells.some(cell=>!cell))throw Error('TABLE_CELL_UNAVAILABLE');
  let top=Infinity,left=Infinity,bottom=-1,right=-1;
  for(const cell of cells){const {r,c}=model.position(cell);top=Math.min(top,r);left=Math.min(left,c);bottom=Math.max(bottom,r);right=Math.max(right,c);if(source&&cell.cell.formula?.references.some(ref=>!wanted.has(ref)&&(!allowLocalReferences||!model.byId.has(ref))))throw Error('TABLE_COPY_EXTERNAL_FORMULA_REFERENCE');}
  const merges=[];
  for(const span of table.table.merges){const ids=span.rowIds.flatMap(r=>span.columnIds.map(c=>model.at(model.rows.get(r),model.columns.get(c))?.id)),count=ids.filter(value=>wanted.has(value)).length;
    if(count&&count!==ids.length&&source)throw Error('TABLE_COPY_PARTIAL_MERGE');if(count===ids.length)merges.push(span);}
  return {model,wanted,cells,top,left,bottom,right,merges};
}
export function clearCellClipboard(blocks,meta){
  const next=clone(blocks),table=cellClipboardTable(next,meta.tableId),selection=selected(table,meta.cellIds,{source:true,allowLocalReferences:true});
  if(!idList(meta.blankIds)||meta.blankIds.length!==meta.cellIds.length)throw Error('TABLE_CUT_BLANK_IDENTITY_INVALID');
  const occupied=new Set(),pending=[...next];while(pending.length){const block=pending.pop();occupied.add(block.id);for(const axis of tableIdentities(block))occupied.add(axis);for(const child of block.children||[])pending.push(child);}
  if(meta.blankIds.some(value=>occupied.has(value)))throw Error('TABLE_CUT_BLANK_IDENTITY_OCCUPIED');
  selection.cells.forEach((cell,i)=>{cell.children=[{id:meta.blankIds[i],type:'paragraph',html:''}];delete cell.cell.formula;});
  return next;
}
// Reconstruct the original selected cells on the newest post-cut document.
 // Only the exact issued blank cells and stable table geometry are replaceable.
 // Every unrelated cell, block and document field remains the newest value.
export function rebaseCellCutBefore(before,current,meta){
  try{
    const cleared=cellClipboardTable(clearCellClipboard(before,meta),meta.tableId),original=cellClipboardTable(before,meta.tableId),next=clone(current),actual=cellClipboardTable(next,meta.tableId);
    const geometry=t=>({rows:t.table.rows.map(row=>row.id),columns:t.table.columns.map(col=>col.id),merges:t.table.merges});
    if(!same(geometry(cleared),geometry(actual)))return null;
    const expected=grid(cleared).byId,old=grid(original).byId,latest=grid(actual).byId;
    for(const id of meta.cellIds)if(!latest.has(id)||!same(latest.get(id),expected.get(id)))return null;
    const occupied=new Set(),pending=[...current];while(pending.length){const b=pending.pop();occupied.add(b.id);for(const axis of tableIdentities(b))occupied.add(axis);for(const child of b.children||[])pending.push(child);}
    const moved=meta.cellIds.flatMap(id=>old.get(id).children),seen=new Set(),stack=[...moved];
    while(stack.length){const b=stack.pop();for(const id of [b.id,...tableIdentities(b)]){if(occupied.has(id)||seen.has(id))return null;seen.add(id);}for(const child of b.children||[])stack.push(child);}
    const wanted=new Set(meta.cellIds);
    actual.children=actual.children.map(cell=>wanted.has(cell.id)?clone(old.get(cell.id)):cell);
    return same(clearCellClipboard(next,meta),current)?next:null;
  }catch{return null;}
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
function legacyPasteCellClipboard(blocks,sourceTable,sourceIds,targetTableId,targetIds,{move=false,allocateId=()=>crypto.randomUUID(),sameTable=false,origin={rowOffset:0,columnOffset:0}}={}){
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
// Keep historical pre-v2 recovery receipts reproducible. New placement uses
// the shared table owner and never overwrites an occupied destination.
export const CELL_PLACEMENT_POLICY='lossless-v2';
function placementAllocator(token,forests){
  const occupied=new Set(),pending=forests.flatMap(x=>x);
  while(pending.length){const b=pending.pop();occupied.add(b.id);for(const axis of tableIdentities(b))occupied.add(axis);for(const child of b.children||[])pending.push(child);}
  let n=0;return ()=>{let id;do{id=token+':cell-placement:'+ ++n;}while(occupied.has(id));occupied.add(id);return id;};
}
function validateGap(gap){if(gap!=null&&(!['rows','columns'].includes(gap.axis)||!Number.isSafeInteger(gap.index)||gap.index<0))throw Error('TABLE_GAP_OPERATION_INVALID');return gap||null;}
function pastePayload(pairs,from,to,{move=false,sameTable=false,origin={rowOffset:0,columnOffset:0},allocateId,copyGeometry=null,referenceScope=null}={}){
  const mapping=new Map(pairs.map(p=>[p.source.id,p.destination.id])),forest=pairs.flatMap(p=>p.source.children),copied=move?clone(forest):reseedStructuredBlocks(forest,allocateId,referenceScope);
  let offset=0;
  for(const {source,destination} of pairs){
    const {rowId,columnId}=destination.cell;
    destination.children=copied.slice(offset,offset+source.children.length);offset+=source.children.length;
    destination.cell={...clone(source.cell),rowId,columnId};
    if(source.cell.formula)destination.cell.formula=copyGeometry?copyFormula(source.cell.formula,source,destination,copyGeometry.from,copyGeometry.after,mapping,{sameTable,origin}):remapFormula(source.cell.formula,mapping,from,to,source,destination,{move,sameTable,origin});
  }
}
export function pasteCellClipboard(blocks,sourceTable,sourceIds,targetTableId,targetIds,{move=false,allocateId=()=>crypto.randomUUID(),sameTable=false,origin={rowOffset:0,columnOffset:0},gap=null,localReferenceSource=false,referenceScope=null}={}){
  if(move)return legacyPasteCellClipboard(blocks,sourceTable,sourceIds,targetTableId,targetIds,{move,allocateId,sameTable,origin});
  if(!Number.isSafeInteger(origin.rowOffset)||origin.rowOffset<0||!Number.isSafeInteger(origin.columnOffset)||origin.columnOffset<0)throw Error('TABLE_CLIPBOARD_ORIGIN_INVALID');
  const next=clone(blocks),target=cellClipboardTable(next,targetTableId),from=selected(sourceTable,sourceIds,{source:true,allowLocalReferences:sameTable&&localReferenceSource&&sourceTable.id===targetTableId});
  const plan=prepareTableCopyPlacement(target,sourceTable,sourceIds,targetIds,allocateId,validateGap(gap));
  pastePayload(plan.pairs,from.model,grid(target),{allocateId,sameTable,origin,copyGeometry:plan,referenceScope});
  sortCellRecords(target);
  return {blocks:next,cellIds:plan.pairs.map(p=>p.destination.id)};
}
function sortCellRecords(table){const model=grid(table);table.children.sort((a,b)=>{const x=model.position(a),y=model.position(b);return x.r-y.r||x.c-y.c;});}
function destinationFootprint(source,target,ids){
  const to=selected(target,ids),height=source.bottom-source.top+1,width=source.right-source.left+1;
  if(source.cells.length!==height*width)throw Error('TABLE_TRANSFER_RANGE_NOT_RECTANGULAR');
  if(to.top+height>target.table.rows.length||to.left+width>target.table.columns.length)throw Error('TABLE_PASTE_RANGE_OUTSIDE_TABLE');
  const cells=source.cells.map(item=>{const p=source.model.position(item);return to.model.at(to.top+p.r-source.top,to.left+p.c-source.left);});
  const chosen=new Set(cells.map(x=>x.id));
  if(ids.length>1&&(ids.length!==chosen.size||ids.some(id=>!chosen.has(id))))throw Error('TABLE_PASTE_SELECTION_SHAPE_MISMATCH');
  return {to,cells,anchor:to.model.at(to.top,to.left)};
}
function includesBlock(forest,identity){
  const pending=[...forest];while(pending.length){const b=pending.pop();if(b.id===identity)return true;for(const child of b.children||[])pending.push(child);}return false;
}
function removeSelectedMerges(table,selection){table.table.merges=table.table.merges.filter(span=>!selection.merges.some(m=>same(m,span)));}
function translatedMerges(selection,target,mapping){
  const to=grid(target);
  return selection.merges.map(span=>{
    const mapped=span.rowIds.flatMap(r=>span.columnIds.map(c=>mapping.get(selection.model.at(selection.model.rows.get(r),selection.model.columns.get(c)).id)));
    const points=mapped.map(id=>to.position(to.byId.get(id))),rows=Array.from(new Set(points.map(p=>p.r))).sort((a,b)=>a-b),columns=Array.from(new Set(points.map(p=>p.c))).sort((a,b)=>a-b);
    if(rows.length*columns.length!==points.length||rows.some((x,i)=>x!==rows[0]+i)||columns.some((x,i)=>x!==columns[0]+i))throw Error('TABLE_TRANSFER_MERGED_RANGE');
    return {rowIds:rows.map(i=>target.table.rows[i].id),columnIds:columns.map(i=>target.table.columns[i].id)};
  });
}
/** Cross-table moves preserve address-shell IDs (table-local formula
 * references), and travel complete content forests, styles and internal
 * formula references in both directions. No foreign identity is silently
 * substituted. The provider owns document-level custody/revision checks. */
export function planCrossCellMove(before,meta,destinationBlocks,targetTableId,targetIds,{sameDocument=false,gap=null}={}){
  gap=validateGap(gap);
  const sourceTable=cellClipboardTable(before,meta.tableId),from=selected(sourceTable,meta.cellIds,{source:true}),cut=clearCellClipboard(before,meta);
  const targetBlocks=sameDocument?cut:clone(destinationBlocks),source=cellClipboardTable(cut,meta.tableId),target=cellClipboardTable(targetBlocks,targetTableId),targetBefore=clone(target);
  if(includesBlock(from.cells.flatMap(c=>c.children),targetTableId))throw Error('TABLE_TRANSFER_DESCENDANT_TARGET');
  const allocateId=placementAllocator(meta.token,sameDocument?[cut]:[cut,targetBlocks]);
  const sourceSlots=grid(source),sourcePairs=from.cells.map(c=>sourceSlots.byId.get(c.id));
  removeSelectedMerges(source,from);
  let incoming,reverse=[];
  if(gap){
    if(targetIds.length!==1||from.cells.length!==(from.bottom-from.top+1)*(from.right-from.left+1))throw Error('TABLE_TRANSFER_RANGE_NOT_RECTANGULAR');
    const plan=prepareTableCopyPlacement(target,sourceTable,meta.cellIds,targetIds,allocateId,gap);
    incoming=plan.pairs.map(p=>({source:from.model.byId.get(p.source.id),destination:p.destination}));
    pastePayload(incoming,from.model,grid(target),{move:true});
    for(const cell of sourcePairs){delete cell.cell.style;delete cell.cell.appearance;}
    // Relocate only the newly vacated blanks to the tail of their own
    // lanes, not unrelated meaningful emptiness or metadata. If a merge
    // prevents compaction the original rectangular vacancy is required.
    const candidate=clone(source),axis=gap.axis,anchor=sourceSlots.at(from.top,from.left);
    try{
      applyTableEdit(candidate,{type:'transfer',operation:'move',cells:meta.cellIds,targetId:anchor.id,gap:{axis,index:candidate.table[axis].length}},allocateId);
      source.table=candidate.table;source.children=candidate.children;
    }catch(error){if(error.message!=='TABLE_TRANSFER_MERGED_RANGE')throw error;}
  }else{
    const dest=destinationFootprint(from,targetBefore,targetIds),displaced=selected(targetBefore,dest.cells.map(c=>c.id),{source:true}),targetGrid=grid(target);
    if(includesBlock(displaced.cells.flatMap(c=>c.children),meta.tableId))throw Error('TABLE_TRANSFER_DESCENDANT_TARGET');
    incoming=from.cells.map((c,i)=>({source:c,destination:targetGrid.byId.get(dest.cells[i].id)}));
    reverse=dest.cells.map((c,i)=>({source:c,destination:sourcePairs[i]}));
    removeSelectedMerges(target,displaced);
    const forwardMap=new Map(incoming.map(p=>[p.source.id,p.destination.id])),reverseMap=new Map(reverse.map(p=>[p.source.id,p.destination.id]));
    source.table.merges.push(...translatedMerges(displaced,source,reverseMap));
    target.table.merges.push(...translatedMerges(from,target,forwardMap));
    pastePayload(incoming,from.model,targetGrid,{move:true});
    pastePayload(reverse,displaced.model,sourceSlots,{move:true});
  }
  sortCellRecords(source);sortCellRecords(target);
  return {blocks:targetBlocks,sourceBlocks:cut,cellIds:incoming.map(p=>p.destination.id),displaced:reverse.flatMap(p=>p.source.children)};
}
export function moveCellClipboard(before,meta,targetTableId,targetCellIds,{gap=null,legacy=false}={}){
  gap=validateGap(gap);
  if(legacy){
    const cut=clearCellClipboard(before,meta),source=cellClipboardTable(before,meta.tableId);
    return legacyPasteCellClipboard(cut,source,meta.cellIds,targetTableId,targetCellIds,{move:true});
  }
  if(meta.tableId!==targetTableId)return planCrossCellMove(before,meta,null,targetTableId,targetCellIds,{sameDocument:true,gap});
  // Validate the exact cut preimage; then use the same canonical record
  // permutation as pointer movement, including overlapping footprints.
  clearCellClipboard(before,meta);
  const next=clone(before),table=cellClipboardTable(next,meta.tableId),from=selected(table,meta.cellIds),to=selected(table,targetCellIds);
  const target=gap?(targetCellIds.length===1?to.model.at(to.top,to.left):null):destinationFootprint(from,table,targetCellIds).anchor;
  if(!target)throw Error('TABLE_PASTE_SELECTION_SHAPE_MISMATCH');
  applyTableEdit(table,{type:'transfer',operation:'move',cells:meta.cellIds,targetId:target.id,...(gap?{gap}:{})},placementAllocator(meta.token,[before]));
  return {blocks:next,cellIds:meta.cellIds.slice()};
}
