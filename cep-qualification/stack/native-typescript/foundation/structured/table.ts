import type {StructuredBlock} from '../structured.js';
import {sanitizeStructuredInlineHTML,remapStructuredLocalAnchors,remapStructuredQualifiedAnchors} from './sanitization-policy.js';
import {transformCodeAnnotations} from './code-block.js';

type Dimension = 'rows' | 'columns';
export const tableValueTypes=['auto','text','number','percentage','date','boolean','status','select','multi-select'] as const;
export type TableValueType=typeof tableValueTypes[number];
export const tableFormulaOperations=['sum','average','min','max','count'] as const;
type TableReferenceMode={rowAbsolute:boolean;columnAbsolute:boolean};
export type TableFormula={operation:typeof tableFormulaOperations[number];references:string[];referenceModes?:TableReferenceMode[];expression?:string};
export interface TableCellStyle {fill?:string; align?:'start'|'center'|'end'; vertical?:'top'|'middle'|'bottom'; wrap?:boolean}
export type TableBorderEdge='top'|'right'|'bottom'|'left';
export type TableBorder={color:string;width:number;pattern:'solid'|'dashed'|'dotted'|'none'};
export interface TableAppearance extends TableCellStyle {padding?:number;borders?:Partial<Record<TableBorderEdge,TableBorder>>}
export interface TableAxis {id:string; size?:number; valueType?:TableValueType; appearance?:TableAppearance}
export interface TableRow extends TableAxis {section?:{kind:'head'|'body'|'foot';ordinal:number}}
export interface TableCellSemantics {header?:boolean;scope?:'row'|'col'|'rowgroup'|'colgroup';key?:string;headers?:string[];direction?:'rtl'|'ltr'|'auto'}
export interface TableCellAddress {rowId:string; columnId:string; style?:TableCellStyle; formula?:TableFormula; appearance?:TableAppearance;semantics?:TableCellSemantics}
export interface TableMerge {rowIds:string[]; columnIds:string[]}
export interface TableConditionalFill {axis:'rows'|'columns';axisId:string;operator:'gte'|'lte';threshold:number;fill:string}
export interface StructuredTableView {
  id:string; name:string; filter:string; columns:{value:string;category:string;group?:string};
  projection:'table'|'bar'|'line'|'pie'|'heat'; sort:'source'|'asc'|'desc';
  density:'grid'|'compact'|'expanded'; aggregation:typeof tableFormulaOperations[number]; color?:string;
}
export interface StructuredTable {
  version:1;
  rows:TableRow[];
  columns:TableAxis[];
  merges:TableMerge[];
  headerRows?:string[];
  caption?:string;
  appearance?:TableAppearance;
  bandFill?:string;
  freezeHeaders?:boolean;
  conditionalFills?:TableConditionalFill[];
  savedViews?:StructuredTableView[];
}
export type TableTextReplacement=
  | {id:string;field:'html'|'titleHtml';before:string|undefined;after:string;title?:string}
  | {id:string;field:'codeText';before:string;ranges:Array<{start:number;end:number}>;value:string};
export type TableEdit =
  | {type:'insert'; axis:Dimension; index:number}
  | {type:'remove'; axis:Dimension; id:string; discardContents?:boolean}
  | {type:'move'; axis:Dimension; id:string; index:number}
  | {type:'resize'; axis:Dimension; id:string; size?:number}
  | {type:'merge'; cells:string[]}
  | {type:'split'; cellId:string}
  | {type:'style'; cells:string[]; style:TableCellStyle}
  | {type:'columnType'; id:string; valueType:TableValueType}
  | {type:'formula'; cellId:string; formula?:TableFormula}
  | {type:'transfer'; cells:string[]; targetId:string; operation:'move'|'copy'|'swap'; gap?:{axis:Dimension;index:number}}
  | {type:'duplicateCell'; cells:string[]; placement?:'safeColumns'}
  | {type:'duplicateAxis'; axis:Dimension; id:string}
  | {type:'fill'; cells:string[]; axis:Dimension}
  | {type:'appearance'; target:'table'|'rows'|'columns'|'cells'; ids?:string[]; appearance:TableAppearance}
  | {type:'tableLayout'; bandFill?:string|null; freezeHeaders?:boolean}
  | {type:'conditionalFill'; axisId:string; rule?:Omit<TableConditionalFill,'axisId'|'axis'>}
  | {type:'pasteValues'; targetId:string; values:string[][]; replace:boolean}
  | {type:'replaceText'; changes:TableTextReplacement[]}
  | {type:'header'; id:string; enabled:boolean}
  | {type:'clear'; cells:string[]; discardContents?:boolean}
  | {type:'saveView'; view:StructuredTableView}
  | {type:'removeView'; id:string}
  | {type:'transpose'};

const addressKey=(rowId:string,columnId:string)=>JSON.stringify([rowId,columnId]);
const color=/^#[0-9a-f]{6}$/i;
const validColor=(value:unknown):value is string=>typeof value==='string'&&color.test(value);
const isId=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0;
const allocate=():string=>crypto.randomUUID();
const cell=(rowId:string,columnId:string,allocateId=allocate):StructuredBlock=>({
  id:allocateId(),type:'table-cell',cell:{rowId,columnId},children:[{id:allocateId(),type:'paragraph',html:''}]
});
const validAxis=(axis:TableAxis)=>isId(axis?.id)&&(axis.size===undefined||Number.isFinite(axis.size)&&axis.size>=24&&axis.size<=100000)&&
  (axis.valueType===undefined||tableValueTypes.includes(axis.valueType))&&validAppearance(axis.appearance);
const validSavedView=(view:StructuredTableView,columnIds?:Set<string>)=>!!view&&isId(view.id)&&isId(view.name)&&typeof view.filter==='string'&&
  !!view.columns&&isId(view.columns.value)&&isId(view.columns.category)&&(view.columns.group===undefined||isId(view.columns.group))&&
  (!columnIds||columnIds.has(view.columns.value)&&columnIds.has(view.columns.category)&&(!view.columns.group||columnIds.has(view.columns.group)))&&
  ['table','bar','line','pie','heat'].includes(view.projection)&&['source','asc','desc'].includes(view.sort)&&
  ['grid','compact','expanded'].includes(view.density)&&tableFormulaOperations.includes(view.aggregation)&&
  (view.color===undefined||validColor(view.color));
const validFormula=(formula:TableFormula|undefined)=>formula===undefined||!!(formula&&tableFormulaOperations.includes(formula.operation)&&
  Array.isArray(formula.references)&&formula.references.length&&formula.references.every(isId)&&
  (formula.referenceModes===undefined?new Set(formula.references).size===formula.references.length:
    Array.isArray(formula.referenceModes)&&formula.referenceModes.length===formula.references.length&&formula.referenceModes.every(mode=>
      typeof mode?.rowAbsolute==='boolean'&&typeof mode?.columnAbsolute==='boolean'))&&
  (formula.expression===undefined||typeof formula.expression==='string'));
export const validTableCellStyle=(style:TableCellStyle|undefined)=>style===undefined||!!(
  style&&typeof style==='object'&&!Array.isArray(style)&&
  Object.keys(style).every(key=>['fill','align','vertical','wrap'].includes(key))&&
  (style.fill===undefined||validColor(style.fill))&&
  (style.align===undefined||['start','center','end'].includes(style.align))&&
  (style.vertical===undefined||['top','middle','bottom'].includes(style.vertical))&&
  (style.wrap===undefined||typeof style.wrap==='boolean')
);
const borderEdges=['top','right','bottom','left'] as const;
function validAppearance(appearance:TableAppearance|undefined){
  if(appearance===undefined)return true;
  if(!appearance||typeof appearance!=='object'||Array.isArray(appearance))return false;
  const {padding,borders,...rest}=appearance;
  if(!validTableCellStyle(rest)||padding!==undefined&&(!Number.isSafeInteger(padding)||padding<0||padding>48))return false;
  return borders===undefined||!!(borders&&typeof borders==='object'&&!Array.isArray(borders)&&Object.entries(borders).every(([edge,border])=>
    borderEdges.includes(edge as TableBorderEdge)&&border&&validColor(border.color)&&Number.isFinite(border.width)&&border.width>=0&&border.width<=12&&['solid','dashed','dotted','none'].includes(border.pattern)));
}

export function layeredTableAppearance(...layers:Array<TableAppearance|undefined>){
  const result:TableAppearance={};
  for(const layer of layers){
    if(!layer)continue;
    const {borders,...values}=layer;
    Object.assign(result,values);
    if(borders)result.borders={...result.borders,...borders};
  }
  return result;
}

export function createStructuredTable(id:string,{rows=2,columns=2,allocateId=allocate}:{
  rows?:number;columns?:number;allocateId?:()=>string
}={}):StructuredBlock{
  if(![rows,columns].every(size=>Number.isSafeInteger(size)&&size>0))throw Error('TABLE_DIMENSIONS_INVALID');
  const table:StructuredTable={
    version:1,rows:Array.from({length:rows},()=>({id:allocateId()})),
    columns:Array.from({length:columns},()=>({id:allocateId()})),merges:[]
  };
  return {id,type:'table',table,children:table.rows.flatMap(row=>table.columns.map(column=>cell(row.id,column.id,allocateId)))};
}

function spanIndex(ids:string[],order:Map<string,number>){
  if(!Array.isArray(ids)||!ids.length)return null;
  const first=order.get(ids[0]);
  if(first===undefined||ids.some((id,index)=>order.get(id)!==first+index))return null;
  return first;
}

export function tableValidationIssue(block:StructuredBlock,usedIds:Set<string>):string|null{
  const definition=block.table;
  if(!definition||definition.version!==1||!Array.isArray(definition.rows)||!definition.rows.length||
    !Array.isArray(definition.columns)||!definition.columns.length||!Array.isArray(definition.merges)||
    !Array.isArray(block.children)||(definition.caption!==undefined&&typeof definition.caption!=='string')||!validAppearance(definition.appearance)||
    definition.bandFill!==undefined&&!validColor(definition.bandFill)||definition.freezeHeaders!==undefined&&typeof definition.freezeHeaders!=='boolean')return 'TABLE_SHAPE_INVALID';

  const orders=Object.fromEntries((['rows','columns'] as const).map(axis=>[axis,new Map<string,number>()]));
  for(const axis of ['rows','columns'] as const){
    for(const [position,entry] of definition[axis].entries()){
      if(!validAxis(entry))return 'TABLE_AXIS_INVALID';
      if(usedIds.has(entry.id))return 'DUPLICATE_BLOCK_ID';
      usedIds.add(entry.id);
      orders[axis].set(entry.id,position);
    }
  }
  if(definition.headerRows!==undefined&&(!Array.isArray(definition.headerRows)||
    new Set(definition.headerRows).size!==definition.headerRows.length||definition.headerRows.some(id=>!orders.rows.has(id))))return 'TABLE_HEADERS_INVALID';
  if(definition.conditionalFills!==undefined&&(!Array.isArray(definition.conditionalFills)||definition.conditionalFills.some(rule=>
    !rule||!['rows','columns'].includes(rule.axis)||!orders[rule.axis].has(rule.axisId)||!['gte','lte'].includes(rule.operator)||
      !Number.isFinite(rule.threshold)||!validColor(rule.fill))))return 'TABLE_CONDITIONAL_FILL_INVALID';
  if(definition.savedViews!==undefined&&(!Array.isArray(definition.savedViews)||
    definition.savedViews.some(view=>!validSavedView(view))||
    new Set(definition.savedViews.map(view=>view.id)).size!==definition.savedViews.length))return 'TABLE_SAVED_VIEW_INVALID';

  if(block.children.length!==definition.rows.length*definition.columns.length)return 'TABLE_CELL_COUNT_INVALID';
  const addresses=new Set<string>();
  for(const item of block.children){
    const position=item?.cell;
    if(item?.type!=='table-cell'||!position||!orders.rows.has(position.rowId)||!orders.columns.has(position.columnId)||
      !validTableCellStyle(position.style)||!validAppearance(position.appearance)||!validFormula(position.formula)||!Array.isArray(item.children))return 'TABLE_CELL_INVALID';
    const key=addressKey(position.rowId,position.columnId);
    if(addresses.has(key))return 'TABLE_CELL_ADDRESS_DUPLICATE';
    addresses.add(key);
  }
  const merged=new Set<string>();
  for(const entry of definition.merges){
    if(!entry||spanIndex(entry.rowIds,orders.rows)===null||spanIndex(entry.columnIds,orders.columns)===null||
      entry.rowIds.length*entry.columnIds.length<2)return 'TABLE_MERGE_INVALID';
    for(const rowId of entry.rowIds)for(const columnId of entry.columnIds){
      const key=addressKey(rowId,columnId);
      if(merged.has(key))return 'TABLE_MERGE_OVERLAP';
      merged.add(key);
    }
  }
  return null;
}

export function tableIdentities(block:StructuredBlock):string[]{
  return block?.type==='table'&&block.table?[...block.table.rows,...block.table.columns].map(entry=>entry.id):[];
}

/** Clone a validated block forest while remapping every contained identity.
 * Table axis IDs belong to the table, so the cell placements and merges are
 * translated together. Moves never use this copy path. */
export function reseedStructuredBlocks(blocks:StructuredBlock[],allocateId:(id:string)=>string,referenceScope=null):StructuredBlock[]{
  const result:StructuredBlock[]=[];
  const allocated=new Map<string,string>();
  const mapped=(id:string)=>{
    if(!allocated.has(id))allocated.set(id,allocateId(id));
    return allocated.get(id)!;
  };
  const blockIds=new Set();
  const pending=[{blocks,target:result,axes:null as Map<string,string>|null,cells:null as Map<string,string>|null}];
  while(pending.length){
    const frame=pending.pop()!;
    for(const source of frame.blocks){
      const {children,table,cell,...properties}=source;
      const copy:StructuredBlock={...structuredClone(properties),id:mapped(source.id)};
      let axes:Map<string,string>|null=null,cells:Map<string,string>|null=null;
      if(table){
        axes=new Map(tableIdentities(source).map(id=>[id,mapped(id)]));
        cells=new Map((children||[]).map(item=>[item.id,mapped(item.id)]));
        const shape=structuredClone(table);
        copy.table={
          ...shape,rows:shape.rows.map(row=>({...row,id:axes!.get(row.id)!})),
          columns:shape.columns.map(column=>({...column,id:axes!.get(column.id)!})),
          merges:table.merges.map(merge=>({rowIds:merge.rowIds.map(id=>axes!.get(id)!),columnIds:merge.columnIds.map(id=>axes!.get(id)!)}))
        };
        if(table.headerRows)copy.table.headerRows=table.headerRows.map(id=>axes!.get(id)!);
        if(table.conditionalFills)copy.table.conditionalFills=table.conditionalFills.map(rule=>({...rule,axisId:axes!.get(rule.axisId)!}));
        if(table.savedViews)copy.table.savedViews=table.savedViews.map(view=>({...view,columns:{
          value:axes!.get(view.columns.value)??view.columns.value,category:axes!.get(view.columns.category)??view.columns.category,
          ...(view.columns.group?{group:axes!.get(view.columns.group)??view.columns.group}:{})
        }}));
      }
      if(cell){
        copy.cell={...structuredClone(cell),rowId:frame.axes?.get(cell.rowId)??cell.rowId,columnId:frame.axes?.get(cell.columnId)??cell.columnId};
        if(cell.formula)copy.cell.formula={...cell.formula,references:cell.formula.references.map(id=>frame.cells?.get(id)??id)};
      }
      blockIds.add(source.id);
      frame.target.push(copy);
      if(children){copy.children=[];pending.push({blocks:children,target:copy.children,axes,cells});}
    }
  }
  // Complete allocation first so forward and nested references follow the copy.
  const copied=[...result];
  while(copied.length){const block=copied.pop();for(const field of ['html','titleHtml','contentHtml'])if(typeof block[field]==='string'){block[field]=remapStructuredLocalAnchors(block[field],id=>blockIds.has(id)?allocated.get(id):null);if(referenceScope)block[field]=remapStructuredQualifiedAnchors(block[field],ref=>ref.documentId===referenceScope.source?.documentId&&ref.surface===referenceScope.source?.domainKind&&blockIds.has(ref.blockId)?{documentId:referenceScope.target?.documentId,surface:referenceScope.target?.domainKind,blockId:allocated.get(ref.blockId)}:null);}copied.push(...(block.children||[]));}
  return result;
}

export function applyTableEdit(block:StructuredBlock,edit:TableEdit,allocateId=allocate){
  const table=block.table,cells=block.children;
  if(block.type!=='table'||!table||!cells)throw Error('TABLE_TARGET_REQUIRED');
  if(edit.type==='replaceText'){
    if(!Array.isArray(edit.changes)||edit.changes.some(change=>!change?.id||!['html','titleHtml','codeText'].includes(change.field)))throw Error('TABLE_TEXT_REPLACEMENT_INVALID');
    const changes=new Map(edit.changes.map(change=>[change.id,change]));
    if(!changes.size||changes.size!==edit.changes.length)throw Error('TABLE_TEXT_REPLACEMENT_INVALID');
    const pending=[...cells];
    while(pending.length&&changes.size){
      const item=pending.pop()!,change=changes.get(item.id);
      for(const child of item.children||[])pending.push(child);
      if(!change)continue;
      if(item[change.field]!==change.before)throw Error('TABLE_TEXT_REPLACEMENT_STALE');
      if(change.field==='codeText'){
        if(item.type!=='code'||typeof change.value!=='string'||!Array.isArray(change.ranges)||!change.ranges.length)throw Error('TABLE_TEXT_REPLACEMENT_INVALID');
        let text=change.before,limit=text.length,annotations=item.annotations;
        for(const {start,end} of change.ranges){
          if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=end||end>limit)throw Error('TABLE_TEXT_REPLACEMENT_INVALID_RANGE');
          const next=text.slice(0,start)+change.value+text.slice(end);
          if(annotations)annotations=transformCodeAnnotations(annotations,text,next);
          text=next;limit=start;
        }
        item.codeText=text;
        if(annotations)item.annotations=annotations;
      }else{
        if(typeof change.after!=='string'||change.field==='titleHtml'&&typeof change.title!=='string')throw Error('TABLE_TEXT_REPLACEMENT_INVALID');
        if(change.field==='titleHtml'?item.type!=='toggle':['table','table-cell','code','toggle','image','divider'].includes(item.type))throw Error('TABLE_TEXT_REPLACEMENT_INVALID');
        item[change.field]=sanitizeStructuredInlineHTML(change.after).html;
        if(change.field==='titleHtml')item.title=change.title;
      }
      changes.delete(item.id);
    }
    if(changes.size)throw Error('TABLE_TEXT_REPLACEMENT_STALE');
    return block;
  }
  const column=edit.type==='insert'||edit.type==='remove'||edit.type==='move'||edit.type==='resize'?edit.axis:null;
  const axis=column&&table[column],coordinate=column==='rows'?'rowId':'columnId';
  if(edit.type==='insert'&&axis){
    if(!Number.isSafeInteger(edit.index)||edit.index<0||edit.index>axis.length)throw Error('TABLE_AXIS_POSITION_INVALID');
    const entry={id:allocateId()};
    axis.splice(edit.index,0,entry);
    if(column==='rows'){for(const item of table.columns)cells.push(cell(entry.id,item.id,allocateId));}
    else {for(const item of table.rows)cells.push(cell(item.id,entry.id,allocateId));}
    const key=column==='rows'?'rowIds':'columnIds';
    for(const merge of table.merges){
      const ids=merge[key],start=axis.findIndex(item=>item.id===ids[0]),end=axis.findIndex(item=>item.id===ids.at(-1));
      if(edit.index>start&&edit.index<end)ids.splice(edit.index-start,0,entry.id);
    }
  }else if((edit.type==='remove'||edit.type==='move'||edit.type==='resize')&&axis){
    const index=axis.findIndex(entry=>entry.id===edit.id);
    if(index<0)throw Error('TABLE_AXIS_TARGET_UNAVAILABLE');
    if(edit.type==='remove'){
      if(axis.length===1)throw Error('TABLE_AXIS_LAST_ENTRY');
      const removed=cells.filter(item=>item.cell?.[coordinate]===edit.id);
      if(!edit.discardContents&&removed.some(hasTableCellContent))throw Error('TABLE_CONTENT_CONFIRMATION_REQUIRED');
      const span=column==='rows'?'rowIds':'columnIds';
      for(const merge of table.merges)merge[span]=merge[span].filter(id=>id!==edit.id);
      table.merges=table.merges.filter(merge=>merge.rowIds.length*merge.columnIds.length>1);
      if(column==='rows'&&table.headerRows)table.headerRows=table.headerRows.filter(id=>id!==edit.id);
      if(table.conditionalFills)table.conditionalFills=table.conditionalFills.filter(rule=>rule.axis!==column||rule.axisId!==edit.id);
      block.children=cells.filter(item=>item.cell?.[coordinate]!==edit.id);
      axis.splice(index,1);
    }else if(edit.type==='resize'){
      if(edit.size===undefined)delete axis[index].size;
      else axis[index].size=edit.size;
    }else{
      if(!Number.isSafeInteger(edit.index)||edit.index<0||edit.index>=axis.length)throw Error('TABLE_AXIS_POSITION_INVALID');
      const [entry]=axis.splice(index,1);axis.splice(edit.index,0,entry);
      const key=column==='rows'?'rowIds':'columnIds',order=new Map(axis.map((entry,position)=>[entry.id,position]));
      for(const merge of table.merges)merge[key].sort((left,right)=>order.get(left)!-order.get(right)!);
    }
  }else if(edit.type==='columnType'){
    const entry=table.columns.find(item=>item.id===edit.id);
    if(!entry)throw Error('TABLE_AXIS_TARGET_UNAVAILABLE');
    if(edit.valueType==='auto')delete entry.valueType;
    else entry.valueType=edit.valueType;
  }else if(edit.type==='formula'){
    const position=cells.find(item=>item.id===edit.cellId)?.cell;
    if(!position)throw Error('TABLE_CELL_UNAVAILABLE');
    if(edit.formula)position.formula=structuredClone(edit.formula);
    else delete position.formula;
  }else if(edit.type==='appearance'){
    if(!validAppearance(edit.appearance))throw Error('TABLE_APPEARANCE_INVALID');
    const targets=edit.target==='table'?[table]:edit.target==='rows'||edit.target==='columns'?table[edit.target].filter(item=>edit.ids?.includes(item.id)):
      edit.target==='cells'?cells.filter(item=>edit.ids?.includes(item.id)).map(item=>item.cell!):[];
    if(!targets.length||edit.target!=='table'&&targets.length!==new Set(edit.ids).size)throw Error('TABLE_APPEARANCE_TARGET_UNAVAILABLE');
    for(const target of targets)target.appearance=layeredTableAppearance(target.appearance,edit.appearance);
  }else if(edit.type==='tableLayout'){
    if(edit.bandFill===null)delete table.bandFill;
    else if(edit.bandFill!==undefined)table.bandFill=edit.bandFill;
    if(edit.freezeHeaders!==undefined)table.freezeHeaders=edit.freezeHeaders;
  }else if(edit.type==='saveView'){
    if(!validSavedView(edit.view,new Set(table.columns.map(axis=>axis.id))))throw Error('TABLE_SAVED_VIEW_INVALID');
    const views=table.savedViews||[],index=views.findIndex(view=>view.id===edit.view.id);
    if(index<0)table.savedViews=[...views,structuredClone(edit.view)];
    else views[index]=structuredClone(edit.view);
  }else if(edit.type==='removeView'){
    if(!table.savedViews?.some(view=>view.id===edit.id))throw Error('TABLE_SAVED_VIEW_UNAVAILABLE');
    table.savedViews=table.savedViews.filter(view=>view.id!==edit.id);
  }else if(edit.type==='conditionalFill'){
    if(!table.columns.some(item=>item.id===edit.axisId))throw Error('TABLE_AXIS_TARGET_UNAVAILABLE');
    table.conditionalFills=(table.conditionalFills||[]).filter(rule=>rule.axis!=='columns'||rule.axisId!==edit.axisId);
    if(edit.rule)table.conditionalFills.push({...edit.rule,axis:'columns',axisId:edit.axisId});
  }else if(edit.type==='pasteValues'){
    const anchor=cells.find(item=>item.id===edit.targetId);
    if(!anchor)throw Error('TABLE_CELL_UNAVAILABLE');
    const values=edit.values,width=values?.[0]?.length||0;
    if(!Array.isArray(values)||!values.length||!width||values.some(row=>!Array.isArray(row)||row.length!==width||row.some(value=>typeof value!=='string')))throw Error('TABLE_PASTE_VALUES_INVALID');
    const firstRow=table.rows.findIndex(row=>row.id===anchor.cell!.rowId),firstColumn=table.columns.findIndex(column=>column.id===anchor.cell!.columnId);
    if(firstRow+values.length>table.rows.length||firstColumn+width>table.columns.length)throw Error('TABLE_PASTE_RANGE_OUTSIDE_TABLE');
    const addresses=new Map(cells.map(item=>[addressKey(item.cell!.rowId,item.cell!.columnId),item]));
    const merged=new Set(table.merges.flatMap(item=>item.rowIds.flatMap(rowId=>item.columnIds.map(columnId=>addressKey(rowId,columnId)))));
    const replacements=values.flatMap((row,y)=>row.map((value,x)=>{
      const address=addressKey(table.rows[firstRow+y].id,table.columns[firstColumn+x].id),destination=addresses.get(address)!;
      if(merged.has(address))throw Error('TABLE_PASTE_TARGET_MERGED');
      if(!edit.replace&&(hasTableCellContent(destination)||destination.cell!.formula))throw Error('TABLE_CONTENT_CONFIRMATION_REQUIRED');
      return {destination,value};
    }));
    for(const {destination,value} of replacements){
      const html=value.replace(/[&<>]/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[character]!)).replace(/\r\n?|\n/g,'<br>');
      destination.children=[{id:allocateId(),type:'paragraph',html}];
      delete destination.cell!.formula;
    }
  }else if(edit.type==='transfer'){
    transferCells(cells,table,edit,allocateId);
  }else if(edit.type==='duplicateCell'||edit.type==='fill'){
    copyTableFootprint(block,edit,allocateId);
  }else if(edit.type==='duplicateAxis'){
    duplicateTableAxis(block,edit,allocateId);
  }else if(edit.type==='transpose'){
    [table.rows,table.columns]=[table.columns,table.rows];
    for(const item of cells){const position=item.cell!;[position.rowId,position.columnId]=[position.columnId,position.rowId];
      const formula=position.formula;if(formula?.referenceModes)formula.referenceModes=formula.referenceModes.map(({rowAbsolute,columnAbsolute})=>({rowAbsolute:columnAbsolute,columnAbsolute:rowAbsolute}));}
    for(const item of table.merges)[item.rowIds,item.columnIds]=[item.columnIds,item.rowIds];
    for(const rule of table.conditionalFills||[])rule.axis=rule.axis==='rows'?'columns':'rows';
    delete table.headerRows;
  }else if(edit.type==='header'){
    if(!table.rows.some(row=>row.id===edit.id))throw Error('TABLE_AXIS_TARGET_UNAVAILABLE');
    const ids=new Set(table.headerRows);
    if(edit.enabled)ids.add(edit.id);else ids.delete(edit.id);
    table.headerRows=[...ids];
  }else if(edit.type==='split'){
    const position=cells.find(item=>item.id===edit.cellId)?.cell;
    if(!position)throw Error('TABLE_CELL_UNAVAILABLE');
    const index=table.merges.findIndex(merge=>merge.rowIds.includes(position.rowId)&&merge.columnIds.includes(position.columnId));
    if(index<0)throw Error('TABLE_MERGE_UNAVAILABLE');
    table.merges.splice(index,1);
  }else if(edit.type==='merge'||edit.type==='style'||edit.type==='clear'){
    const ids=new Set(edit.cells),selection=cells.filter(item=>ids.has(item.id));
    if(!selection.length||selection.length!==ids.size)throw Error('TABLE_CELL_UNAVAILABLE');
    if(edit.type==='style'){for(const item of selection)item.cell!.style={...item.cell!.style,...edit.style};}
    else if(edit.type==='clear'){
      if(!edit.discardContents&&selection.some(hasTableCellContent))throw Error('TABLE_CONTENT_CONFIRMATION_REQUIRED');
      for(const item of selection){
        item.children=[{id:allocateId(),type:'paragraph',html:''}];
        delete item.cell!.formula;
      }
    }else{
      const selectedRows=new Set(selection.map(item=>item.cell!.rowId)),selectedColumns=new Set(selection.map(item=>item.cell!.columnId));
      if(selectedRows.size*selectedColumns.size!==selection.length)throw Error('TABLE_MERGE_RANGE_NOT_RECTANGULAR');
      table.merges.push({rowIds:table.rows.map(item=>item.id).filter(id=>selectedRows.has(id)),columnIds:table.columns.map(item=>item.id).filter(id=>selectedColumns.has(id))});
    }
  }else throw Error('TABLE_EDIT_INVALID');
  const issue=tableValidationIssue(block,new Set([block.id]));
  if(issue)throw Error(issue);
  const rows=new Map(table.rows.map((item,index)=>[item.id,index])),columns=new Map(table.columns.map((item,index)=>[item.id,index]));
  block.children!.sort((a,b)=>rows.get(a.cell!.rowId)!-rows.get(b.cell!.rowId)!||columns.get(a.cell!.columnId)!-columns.get(b.cell!.columnId)!);
  return block;
}

export const hasTableCellContent=(cell:StructuredBlock)=>!!cell.cell?.formula||cell.children?.some(block=>(
  block.type!=='paragraph'||!!block.children?.length||!!block.html
))===true;

function cellCoordinates(table:StructuredTable,cells:StructuredBlock[]){
  const rows=new Map(table.rows.map((entry,index)=>[entry.id,index])),columns=new Map(table.columns.map((entry,index)=>[entry.id,index]));
  const byId=new Map(cells.map(item=>[item.id,item]));
  const positions=new Map(cells.map(item=>[item.id,{row:rows.get(item.cell!.rowId)!,column:columns.get(item.cell!.columnId)!}]));
  const position=(item:StructuredBlock)=>positions.get(item.id)!;
  const byAddress=new Map(cells.map(item=>[addressKey(item.cell!.rowId,item.cell!.columnId),item]));
  return {rows,columns,byId,position,at:(row:number,column:number)=>byAddress.get(addressKey(table.rows[row]?.id,table.columns[column]?.id))};
}

export function parseTableFormula(block:StructuredBlock,expression:string):TableFormula{
  const parsed=expression.trim().match(/^=(SUM|AVERAGE|MIN|MAX|COUNT)\(([^()]*)\)$/i);
  if(!parsed)throw Error('TABLE_FORMULA_EXPRESSION_INVALID');
  const grid=cellCoordinates(block.table!,block.children!);
  const reference=(text:string)=>{
    const match=text.trim().match(/^(\$?)([A-Z]+)(\$?)([1-9]\d*)$/i);
    if(!match)throw Error('TABLE_FORMULA_REFERENCE_INVALID');
    const column=Array.from(match[2].toUpperCase()).reduce((value,letter)=>value*26+letter.charCodeAt(0)-64,0)-1;
    const row=Number(match[4])-1;
    if(!grid.at(row,column))throw Error('TABLE_FORMULA_REFERENCE_OUTSIDE_TABLE');
    return {row,column,rowAbsolute:!!match[3],columnAbsolute:!!match[1]};
  };
  const references:string[]=[],referenceModes:TableReferenceMode[]=[];
  for(const argument of parsed[2].split(',')){
    const parts=argument.split(':'),first=reference(parts[0]),last=parts.length===2?reference(parts[1]):first;
    if(parts.length>2||first.rowAbsolute!==last.rowAbsolute||first.columnAbsolute!==last.columnAbsolute)throw Error('TABLE_FORMULA_RANGE_INVALID');
    for(let row=Math.min(first.row,last.row);row<=Math.max(first.row,last.row);row++)for(let column=Math.min(first.column,last.column);column<=Math.max(first.column,last.column);column++){
      references.push(grid.at(row,column)!.id);referenceModes.push({rowAbsolute:first.rowAbsolute,columnAbsolute:first.columnAbsolute});
    }
  }
  return {operation:parsed[1].toLowerCase() as TableFormula['operation'],references,referenceModes,expression:expression.trim()};
}

// Resolved identities own meaning; derive editable A1 notation from their
// current placements. A moved reference must not be re-authored at its old address.
function resolvedFormulaExpression(formula,grid){
  const columnLabel=index=>{let text='';for(let n=index+1;n>0;n=Math.floor((n-1)/26))text=String.fromCharCode(65+(n-1)%26)+text;return text;};
  return '='+formula.operation.toUpperCase()+'('+formula.references.map((id,i)=>{
    const item=grid.byId.get(id),p=item&&grid.position(item),mode=formula.referenceModes?.[i];
    return p?(mode?.columnAbsolute?'$':'')+columnLabel(p.column)+(mode?.rowAbsolute?'$':'')+(p.row+1):'#REF!';
  }).join(',')+')';
}
export function tableFormulaExpression(block,formula){return formula?resolvedFormulaExpression(formula,cellCoordinates(block.table,block.children)):'';}
// The frozen source coordinate map and final cell identity map are the
// single copy semantic owner for direct and Clipboard table placements.
export function copyFormula(formula,source,destination,before,after,remapped,{sameTable=true,origin={rowOffset:0,columnOffset:0}}={}){
  const src=before.position(source),dst=after.position(destination);
  const references=!formula.referenceModes?formula.references.map(id=>remapped.get(id)??id):formula.references.map((id,index)=>{
    const item=before.byId.get(id);
    if(!item)return id;
    const previous=before.position(item),original=after.byId.get(id),current=original&&after.position(original),mode=formula.referenceModes[index];
    if(sameTable&&mode.rowAbsolute&&mode.columnAbsolute)return original?id:'#REF!';
    const row=mode.rowAbsolute?(sameTable?current?.row:previous.row+origin.rowOffset):previous.row+dst.row-src.row;
    const column=mode.columnAbsolute?(sameTable?current?.column:previous.column+origin.columnOffset):previous.column+dst.column-src.column;
    return after.at(row,column)?.id??'#REF!';
  });
  const result={...formula,references};
  if(formula.expression!==undefined)result.expression=resolvedFormulaExpression(result,after);
  return result;
}

function copyTableFootprint(block:StructuredBlock,edit:Extract<TableEdit,{type:'duplicateCell'|'fill'}>,allocateId:()=>string){
  const table=block.table!,cells=block.children!,before=cellCoordinates(table,cells),ids=new Set(edit.cells);
  const selection=Array.from(ids,id=>before.byId.get(id));
  if(!selection.length||selection.some(item=>!item))throw Error('TABLE_CELL_UNAVAILABLE');
  let top=Infinity,left=Infinity,bottom=-1,right=-1;
  for(const item of selection){const {row,column}=before.position(item!);top=Math.min(top,row);left=Math.min(left,column);bottom=Math.max(bottom,row);right=Math.max(right,column);}
  const width=right-left+1;
  if(ids.size!==width*(bottom-top+1))throw Error('TABLE_TRANSFER_RANGE_NOT_RECTANGULAR');
  const copiedMerges:TableMerge[]=[],shiftedMerges:Array<{merge:TableMerge;column:number}>=[];
  for(const merge of table.merges){
    const r=before.rows.get(merge.rowIds[0])!,endRow=r+merge.rowIds.length-1;
    const c=before.columns.get(merge.columnIds[0])!,endColumn=c+merge.columnIds.length-1;
    if(endRow<top||r>bottom||endColumn<left)continue;
    if(edit.type==='fill'){
      if(c<=right)throw Error('TABLE_TRANSFER_MERGED_RANGE');
    }else if(c>right){
      if(edit.placement==='safeColumns')continue;
      if(r<top||endRow>bottom)throw Error('TABLE_DUPLICATE_REQUIRES_SAFE_PLACEMENT');
      shiftedMerges.push({merge,column:c});
    }else{
      if(c<left||endColumn>right||r<top||endRow>bottom)throw Error('TABLE_DUPLICATE_REQUIRES_SAFE_PLACEMENT');
      copiedMerges.push(merge);
    }
  }
  const pairs:Array<{source:StructuredBlock;destination:StructuredBlock}>=[];
  if(edit.type==='duplicateCell'&&edit.placement==='safeColumns'){
    let gap=right+1;
    for(let previous=-1;previous!==gap;){
      previous=gap;
      for(const merge of table.merges){const start=before.columns.get(merge.columnIds[0])!,end=start+merge.columnIds.length;
        if(start<gap&&gap<end)gap=end;}
    }
    const axes=table.columns.slice(left,right+1).map(column=>({...structuredClone(column),id:allocateId()}));
    for(let row=0;row<table.rows.length;row++)for(let offset=0;offset<width;offset++){
      const rowId=table.rows[row].id,columnId=axes[offset].id;
      const source=row>=top&&row<=bottom?before.at(row,left+offset):null;
      const destination=source?{...source,id:allocateId(),cell:{...source.cell!,columnId}}:cell(rowId,columnId,allocateId);
      cells.push(destination);if(source)pairs.push({source,destination});
    }
    for(const merge of copiedMerges){const start=before.columns.get(merge.columnIds[0])!-left;table.merges.push({rowIds:[...merge.rowIds],columnIds:axes.slice(start,start+merge.columnIds.length).map(axis=>axis.id)});}
    table.columns.splice(gap,0,...axes);
  }else if(edit.type==='duplicateCell'){
    const oldWidth=table.columns.length;
    for(let offset=0;offset<width;offset++)table.columns.push({...structuredClone(table.columns[left+offset]),id:allocateId()});
    for(let row=0;row<table.rows.length;row++){
      if(row<top||row>bottom){for(let column=oldWidth;column<table.columns.length;column++)cells.push(cell(table.rows[row].id,table.columns[column].id,allocateId));continue;}
      for(let column=right+1;column<oldWidth;column++)before.at(row,column)!.cell!.columnId=table.columns[column+width].id;
      for(let column=left;column<=right;column++){
        const source=before.at(row,column)!,destination={...source,id:allocateId(),cell:{...source.cell!,columnId:table.columns[column+width].id}};
        cells.push(destination);pairs.push({source,destination});
      }
    }
    for(const {merge,column} of shiftedMerges)merge.columnIds=table.columns.slice(column+width,column+width+merge.columnIds.length).map(entry=>entry.id);
    for(const merge of copiedMerges){const start=before.columns.get(merge.columnIds[0])!+width;table.merges.push({rowIds:[...merge.rowIds],columnIds:table.columns.slice(start,start+merge.columnIds.length).map(entry=>entry.id)});}
  }else{
    for(let row=top;row<=bottom;row++)for(let column=left;column<=right;column++){
      if(edit.axis==='rows'?row===top:column===left)continue;
      const destination=before.at(row,column)!;
      if(hasTableCellContent(destination))throw Error('TABLE_CONTENT_CONFIRMATION_REQUIRED');
      pairs.push({source:before.at(edit.axis==='rows'?top:row,edit.axis==='columns'?left:column)!,destination});
    }
  }
  const after=cellCoordinates(table,cells),remapped=new Map(edit.type==='duplicateCell'?pairs.map(({source,destination})=>[source.id,destination.id]):[]);
  for(const {source,destination} of pairs){
    const formula=source.cell!.formula,{rowId,columnId}=destination.cell!;
    destination.children=reseedStructuredBlocks(source.children!,allocateId);
    destination.cell={...structuredClone(source.cell!),rowId,columnId};
    if(formula)destination.cell.formula=copyFormula(formula,source,destination,before,after,remapped);
  }
}

function duplicateTableAxis(block:StructuredBlock,edit:Extract<TableEdit,{type:'duplicateAxis'}>,allocateId:()=>string){
  if(edit.axis!=='rows'&&edit.axis!=='columns')throw Error('TABLE_AXIS_TARGET_UNAVAILABLE');
  const table=block.table!,cells=block.children!,before=cellCoordinates(table,cells);
  const axes=table[edit.axis],index=axes.findIndex(axis=>axis.id===edit.id);
  if(index<0)throw Error('TABLE_AXIS_TARGET_UNAVAILABLE');
  const mergeKey=edit.axis==='rows'?'rowIds':'columnIds',addressKey=edit.axis==='rows'?'rowId':'columnId';
  const affected=table.merges.filter(merge=>merge[mergeKey].includes(edit.id));
  if(affected.some(merge=>merge[mergeKey].length!==1))throw Error('TABLE_DUPLICATE_REQUIRES_SAFE_PLACEMENT');
  const axis={...structuredClone(axes[index]),id:allocateId()},pairs=cells.filter(item=>item.cell![addressKey]===edit.id).map(source=>({source,
    destination:{...source,id:allocateId(),cell:{...structuredClone(source.cell!),[addressKey]:axis.id},children:reseedStructuredBlocks(source.children!,allocateId)}}));
  axes.splice(index+1,0,axis);cells.push(...pairs.map(pair=>pair.destination));
  for(const merge of affected)table.merges.push({...structuredClone(merge),[mergeKey]:[axis.id]});
  if(edit.axis==='rows'&&table.headerRows?.includes(edit.id))table.headerRows=[...table.headerRows,axis.id];
  for(const rule of [...(table.conditionalFills||[])])if(rule.axis===edit.axis&&rule.axisId===edit.id)table.conditionalFills!.push({...rule,axisId:axis.id});
  const after=cellCoordinates(table,cells),remapped=new Map(pairs.map(({source,destination})=>[source.id,destination.id]));
  for(const {source,destination} of pairs){const formula=source.cell!.formula;if(formula)destination.cell.formula=copyFormula(formula,source,destination,before,after,remapped);}
}

// Canonical cell placement geometry. A cell record is a stable identity;
// every placement is planned from a frozen coordinate map before applying it.
export const hasTableCellPayload=item=>hasTableCellContent(item)||!!item.cell?.style||!!item.cell?.appearance;
function transferBox(table,cells,ids){
  const model=cellCoordinates(table,cells),selected=new Set(ids),items=ids.map(id=>model.byId.get(id));
  if(!items.length||items.some(item=>!item)||selected.size!==items.length)throw Error('TABLE_CELL_UNAVAILABLE');
  let top=Infinity,left=Infinity,bottom=-1,right=-1;
  for(const item of items){const p=model.position(item);top=Math.min(top,p.row);left=Math.min(left,p.column);bottom=Math.max(bottom,p.row);right=Math.max(right,p.column);}
  return {model,items,selected,top,left,bottom,right,height:bottom-top+1,width:right-left+1,rectangular:selected.size===(bottom-top+1)*(right-left+1)};
}
function mergeMembers(table,model){
  return table.merges.map(span=>span.rowIds.flatMap(r=>span.columnIds.map(c=>model.at(model.rows.get(r),model.columns.get(c)).id)));
}
function assertWholeMerges(merges,selected){
  for(const ids of merges){const n=ids.filter(id=>selected.has(id)).length;if(n&&n!==ids.length)throw Error('TABLE_TRANSFER_MERGED_RANGE');}
}
function projectedMerges(merges,positions,rows,columns){
  return merges.map(ids=>{
    const points=ids.map(id=>positions.get(id));
    if(points.some(p=>!p))throw Error('TABLE_TRANSFER_MERGED_RANGE');
    const rs=Array.from(new Set(points.map(p=>p.row))).sort((a,b)=>a-b),cs=Array.from(new Set(points.map(p=>p.column))).sort((a,b)=>a-b);
    if(rs.length*cs.length!==ids.length||rs.some((v,i)=>v!==rs[0]+i)||cs.some((v,i)=>v!==cs[0]+i))throw Error('TABLE_TRANSFER_MERGED_RANGE');
    return {rowIds:rs.map(i=>rows[i].id),columnIds:cs.map(i=>columns[i].id)};
  });
}
function installCellPositions(table,cells,positions,rows,columns,merges,allocateId){
  const occupied=new Set();
  for(const item of cells){const p=positions.get(item.id),key=addressKey(rows[p.row].id,columns[p.column].id);if(occupied.has(key))throw Error('TABLE_CELL_ADDRESS_DUPLICATE');occupied.add(key);}
  table.rows=rows;table.columns=columns;table.merges=merges;
  for(const item of cells){const p=positions.get(item.id);item.cell.rowId=rows[p.row].id;item.cell.columnId=columns[p.column].id;}
  for(const r of rows)for(const c of columns)if(!occupied.has(addressKey(r.id,c.id)))cells.push(cell(r.id,c.id,allocateId));
}
/** The same lossless insertion/fill projection serves pointer copy and clipboard.
 * Existing records, styles, formulas and axis metadata are never overwritten
 * when an occupied footprint is inserted. A gap is always an insertion. */
export function prepareTableCopyPlacement(target,source,sourceIds,targetIds,allocateId=allocate,gap=null){
  const snapshot=structuredClone(source),from=transferBox(snapshot.table,snapshot.children,sourceIds),table=target.table,cells=target.children,to=transferBox(table,cells,targetIds);
  const sourceMerges=mergeMembers(snapshot.table,from.model),existingMerges=mergeMembers(table,to.model);
  assertWholeMerges(sourceMerges,from.selected);
  const axis=gap?.axis||'columns',vertical=axis==='rows';
  if(!['rows','columns'].includes(axis)||gap&&(!Number.isSafeInteger(gap.index)||gap.index<0||gap.index>table[axis].length))throw Error('TABLE_GAP_OPERATION_INVALID');
  const top=vertical&&gap?gap.index:to.top,left=!vertical&&gap?gap.index:to.left;
  const footprint=from.items.map(item=>{const p=from.model.position(item);return {source:item,row:top+p.row-from.top,column:left+p.column-from.left};});
  const beforeIds=new Set(footprint.map(p=>to.model.at(p.row,p.column)?.id).filter(Boolean));
  if(targetIds.length>1&&(gap||targetIds.length!==beforeIds.size||targetIds.some(id=>!beforeIds.has(id))))throw Error('TABLE_PASTE_SELECTION_SHAPE_MISMATCH');
  const mergedIds=new Set(existingMerges.flat());
  const shift=!!gap||footprint.some(p=>{const item=to.model.at(p.row,p.column);return item&&(hasTableCellPayload(item)||mergedIds.has(item.id));});
  const rows=table.rows.slice(),columns=table.columns.slice(),positions=new Map();
  let rowCount=Math.max(rows.length,top+from.height),columnCount=Math.max(columns.length,left+from.width);
  if(shift){if(vertical)rowCount=Math.max(rowCount,rows.length+from.height);else columnCount=Math.max(columnCount,columns.length+from.width);}
  while(rows.length<rowCount)rows.push({id:allocateId()});
  while(columns.length<columnCount)columns.push({id:allocateId()});
  for(const item of cells){
    const p={...to.model.position(item)};
    if(shift){
      if(vertical&&p.column>=left&&p.column<left+from.width&&p.row>=top)p.row+=from.height;
      if(!vertical&&p.row>=top&&p.row<top+from.height&&p.column>=left)p.column+=from.width;
    }
    positions.set(item.id,p);
  }
  const merges=projectedMerges(existingMerges,positions,rows,columns);
  installCellPositions(table,cells,positions,rows,columns,merges,allocateId);
  const after=cellCoordinates(table,cells),pairs=footprint.map(p=>({source:p.source,destination:after.at(p.row,p.column)}));
  const mapping=new Map(pairs.map(p=>[p.source.id,p.destination.id]));
  for(const group of sourceMerges){
    if(group.every(id=>from.selected.has(id))){
      const mapped=group.map(id=>mapping.get(id)),positions=new Map(mapped.map(id=>[id,after.position(after.byId.get(id))]));
      table.merges.push(...projectedMerges([mapped],positions,rows,columns));
    }
  }
  return {snapshot,from:from.model,after,pairs,mapping,shift,axis};
}
function transferCells(cells,table,edit,allocateId){
  if(!['move','copy','swap'].includes(edit.operation))throw Error('TABLE_TRANSFER_OPERATION_REQUIRED');
  const box=transferBox(table,cells,edit.cells),target=box.model.byId.get(edit.targetId);
  if(!target||!box.rectangular)throw Error(target?'TABLE_TRANSFER_RANGE_NOT_RECTANGULAR':'TABLE_CELL_UNAVAILABLE');
  if(edit.operation==='copy'){
    const block={table,children:cells},plan=prepareTableCopyPlacement(block,block,edit.cells,[edit.targetId],allocateId,edit.gap);
    const forest=plan.pairs.flatMap(p=>p.source.children),copied=reseedStructuredBlocks(forest,allocateId);let offset=0;
    for(const {source,destination} of plan.pairs){
      const {rowId,columnId}=destination.cell;destination.children=copied.slice(offset,offset+source.children.length);offset+=source.children.length;
      destination.cell={...structuredClone(source.cell),rowId,columnId};
      if(source.cell.formula)destination.cell.formula=copyFormula(source.cell.formula,source,destination,plan.from,plan.after,plan.mapping);
    }
    return;
  }
  const merges=mergeMembers(table,box.model);assertWholeMerges(merges,box.selected);
  if(edit.gap){transferGap(cells,table,box,edit,target,allocateId,merges);return;}
  const {row,column}=box.model.position(target);
  if(row===box.top&&column===box.left)return;
  if(row+box.height>table.rows.length||column+box.width>table.columns.length)throw Error('TABLE_TRANSFER_OUT_OF_RANGE');
  const pairs=box.items.map(source=>{const p=box.model.position(source);return {source,destination:box.model.at(row+p.row-box.top,column+p.column-box.left)};});
  assertWholeMerges(merges,new Set(pairs.map(p=>p.destination.id)));
  // Bijection: resolve destination-only records back through the inverse
  // translation to a vacated original position, including overlapping ranges.
  const inverse=new Map(pairs.map(p=>[p.destination.id,p.source])),positions=new Map(cells.map(item=>[item.id,{...box.model.position(item)}]));
  for(const {source,destination} of pairs)positions.set(source.id,{...box.model.position(destination)});
  for(const {destination} of pairs)if(!box.selected.has(destination.id)){let hole=inverse.get(destination.id);while(inverse.has(hole.id))hole=inverse.get(hole.id);positions.set(destination.id,{...box.model.position(hole)});}
  const nextMerges=projectedMerges(merges,positions,table.rows,table.columns);
  installCellPositions(table,cells,positions,table.rows.slice(),table.columns.slice(),nextMerges,allocateId);
}
/** A gap move compacts the vacated source lanes. Padding is allocated only
 * to preserve rectangular geometry and existing row/column metadata. */
function transferGap(cells,table,box,edit,target,allocateId,merges){
  const {axis,index}=edit.gap,vertical=axis==='rows';
  if(!['rows','columns'].includes(axis)||!Number.isInteger(index)||index<0||index>table[axis].length)throw Error('TABLE_GAP_OPERATION_INVALID');
  const along=table[axis],across=table[vertical?'columns':'rows'],first=vertical?box.top:box.left,last=vertical?box.bottom:box.right,lane=vertical?box.left:box.top,endLane=vertical?box.right:box.bottom;
  const targetPoint=box.model.position(target),dest=vertical?targetPoint.column:targetPoint.row,width=endLane-lane+1,count=last-first+1;
  if(dest+width>across.length)throw Error('TABLE_TRANSFER_OUT_OF_RANGE');
  if(dest!==lane&&dest<=endLane&&dest+width-1>=lane)throw Error('TABLE_GAP_PARTIAL_LANE_OVERLAP');
  if(dest===lane&&index>=first&&index<=last+1)return;
  const positions=new Map(cells.map(item=>[item.id,{...box.model.position(item)}]));
  const at=(a,b)=>vertical?box.model.at(a,b):box.model.at(b,a),put=(item,a,b)=>positions.set(item.id,vertical?{row:a,column:b}:{row:b,column:a});
  if(dest===lane){
    for(let b=lane;b<=endLane;b++){const list=along.map((_,a)=>at(a,b)),moved=list.splice(first,count);list.splice(index>last?index-count:index,0,...moved);list.forEach((item,a)=>put(item,a,b));}
  }else{
    for(let i=0;i<width;i++){
      const src=lane+i,b=dest+i,source=along.map((_,a)=>at(a,src)),moved=source.splice(first,count),destination=along.map((_,a)=>at(a,b));
      destination.splice(index,0,...moved);source.forEach((item,a)=>put(item,a,src));destination.forEach((item,a)=>put(item,a,b));
    }
  }
  const rows=table.rows.slice(),columns=table.columns.slice(),axes=vertical?rows:columns;
  if(dest!==lane)for(let i=0;i<count;i++)axes.push({id:allocateId()});
  const nextMerges=projectedMerges(merges,positions,rows,columns);
  installCellPositions(table,cells,positions,rows,columns,nextMerges,allocateId);
}

/** Canonical bounded table projection; sparse holes are blank, never other cells' data. */
export function projectSelectedTable(block:StructuredBlock,ids:string[],allocateId=allocate,{forCut=false}={}){
  const table=block.table;if(block.type!=='table'||!table||!Array.isArray(ids)||!ids.length)throw Error('TABLE_CELL_SELECTION_REQUIRED');
  const wanted=new Set(ids),chosen=block.children.filter(item=>wanted.has(item.id));if(chosen.length!==wanted.size)throw Error('TABLE_CELL_UNAVAILABLE');
  if(chosen.length===block.children.length)return structuredClone(block);
  const rows=new Map(table.rows.map((v,i)=>[v.id,i])),cols=new Map(table.columns.map((v,i)=>[v.id,i]));let top=Infinity,bottom=-1,left=Infinity,right=-1;
  for(const item of chosen){const r=rows.get(item.cell.rowId),c=cols.get(item.cell.columnId);top=Math.min(top,r);bottom=Math.max(bottom,r);left=Math.min(left,c);right=Math.max(right,c);if(item.cell.formula?.references.some(id=>!wanted.has(id)&&(!forCut||!block.children.some(c=>c.id===id))))throw Error('TABLE_COPY_EXTERNAL_FORMULA_REFERENCE');}
  const byAddress=new Map(chosen.map(item=>[addressKey(item.cell.rowId,item.cell.columnId),item]));const merges=[];
  for(const span of table.merges){let included=0;for(const r of span.rowIds)for(const c of span.columnIds)if(byAddress.has(addressKey(r,c)))included++;if(included&&included!==span.rowIds.length*span.columnIds.length)throw Error('TABLE_COPY_PARTIAL_MERGE');if(included)merges.push(structuredClone(span));}
  const rowSlice=structuredClone(table.rows.slice(top,bottom+1)),colSlice=structuredClone(table.columns.slice(left,right+1)),rowIds=new Set(rowSlice.map(r=>r.id)),colIds=new Set(colSlice.map(c=>c.id)),children=[];
  for(const r of rowSlice)for(const c of colSlice){const source=byAddress.get(addressKey(r.id,c.id));children.push(source?structuredClone(source):cell(r.id,c.id,allocateId));}
  const {caption,savedViews,conditionalFills,headerRows,...rest}=table;
  return {...block,children,table:{...structuredClone(rest),rows:rowSlice,columns:colSlice,merges,...(headerRows?{headerRows:headerRows.filter(id=>rowIds.has(id))}:{}),...(conditionalFills?{conditionalFills:structuredClone(conditionalFills.filter(rule=>(rule.axis==='rows'?rowIds:colIds).has(rule.axisId)))}:{})}};
}

export function createTableGrid(block:StructuredBlock){
  const definition=block.table!;
  const rows=new Map(definition.rows.map((row,index)=>[row.id,index]));
  const columns=new Map(definition.columns.map((column,index)=>[column.id,index]));
  const cells:StructuredBlock[]=new Array(rows.size*columns.size);
  for(const item of block.children!){
    const row=rows.get(item.cell!.rowId)!,column=columns.get(item.cell!.columnId)!;
    cells[row*columns.size+column]=item;
  }
  const covered=Array.from({length:rows.size},()=>[] as {top:number;left:number;right:number;bottom:number}[]);
  for(const merge of definition.merges){
    const top=rows.get(merge.rowIds[0])!,left=columns.get(merge.columnIds[0])!;
    const range={top,left,bottom:top+merge.rowIds.length-1,right:left+merge.columnIds.length-1};
    for(let row=range.top;row<=range.bottom;row++)covered[row].push(range);
  }
  for(const spans of covered)spans.sort((a,b)=>a.left-b.left);
  return (row:number,column:number)=>{
    const spans=covered[row];
    let low=0,high=spans.length;
    while(low<high){const mid=(low+high)>>>1;if(spans[mid].right<column)low=mid+1;else high=mid;}
    const merge=spans[low];
    const primary=cells[row*columns.size+column];
    if(!merge||merge.left>column)return {primary,rowSpan:1,columnSpan:1,contents:[primary]};
    if(merge.top!==row||merge.left!==column)return undefined;
    const contents:StructuredBlock[]=[];
    for(let r=merge.top;r<=merge.bottom;r++)for(let c=merge.left;c<=merge.right;c++)contents.push(cells[r*columns.size+c]);
    return {primary,rowSpan:merge.bottom-row+1,columnSpan:merge.right-column+1,contents};
  };
}

export function tableGrid(block:StructuredBlock){
  const at=createTableGrid(block),definition=block.table!;
  return definition.rows.map((_,row)=>definition.columns.flatMap((_,column)=>{
    const cell=at(row,column);return cell?[cell]:[];
  }));
}
