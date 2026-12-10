import type {StructuredBlock} from '../structured.js';
import {layeredTableAppearance,type TableValueType} from './table.js';

export type TableValue={state:'empty'}|{state:'invalid'|'error';code:string}|{
  state:'ready';value:number|string|boolean|string[]
};
const numeric=/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[Ee][+-]?\d+)?$/;
const empty:TableValue={state:'empty'};
const invalid=(code:string):TableValue=>({state:'invalid',code});
const error=(code:string):TableValue=>({state:'error',code});
const ready=(value:number|string|boolean|string[]):TableValue=>({state:'ready',value});
export const tableNumericValue=(result:TableValue|undefined)=>result?.state==='ready'&&typeof result.value==='number'?result.value:null;

export function tableBlockText(doc:Document,block:StructuredBlock){
  const template=doc.createElement('template'),text:string[]=[],pending=[block];
  while(pending.length){
    const item=pending.pop()!;
    if(item.type==='table')continue;
    if(item.type==='image')text.push([item.image?.alt,item.image?.caption].filter(Boolean).join(' '));
    else if(item.type==='code')text.push(item.codeText||'');
    else{
      template.innerHTML=item.titleHtml??item.html??'';
      for(const br of template.content.querySelectorAll('br'))br.replaceWith(doc.createTextNode('\n'));
      text.push(template.content.textContent||item.title||'');
    }
    const children=item.children||[];
    for(let index=children.length-1;index>=0;index--)pending.push(children[index]);
  }
  return text.filter(Boolean).join('\n');
}

function typed(raw:string,type:TableValueType){
  if(!raw.trim())return empty;
  const value=raw.trim();
  if(type==='text'||type==='status'||type==='select')return ready(value);
  if(type==='multi-select')return ready([...new Set(value.split(/[،,]/).map(item=>item.trim()).filter(Boolean))]);
  if(type==='date'){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return invalid('TABLE_DATE_FORMAT');
    const date=new Date(value);
    return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value?ready(value):invalid('TABLE_DATE_FORMAT');
  }
  if(type==='boolean'){
    if(/^(true|yes|نعم)$/i.test(value))return ready(true);
    if(/^(false|no|لا)$/i.test(value))return ready(false);
    return invalid('TABLE_BOOLEAN_FORMAT');
  }
  const percentage=type==='percentage',number=percentage?value.replace(/\s*%$/,''):value;
  if(numeric.test(number)&&Number.isFinite(Number(number)))return ready(Number(number)/(percentage&&value.endsWith('%')?100:1));
  return type==='auto'?ready(value):invalid('TABLE_NUMBER_FORMAT');
}

/** Rich blocks own source text. A formula, when explicitly authored, owns
 * analytical projection only. Its operands are stable cell IDs, with no
 * script evaluation, external data access, or writes during recalculation. */
export function calculateTableValues(block:StructuredBlock,plain:(block:StructuredBlock)=>string){
  const definition=block.table!,cells=block.children!;
  const rows=new Map(definition.rows.map(row=>[row.id,row.valueType]));
  const columns=new Map(definition.columns.map(column=>[column.id,column.valueType]));
  const values=new Map<string,TableValue>(),formulas=new Map(cells.filter(cell=>cell.cell?.formula).map(cell=>[cell.id,cell.cell!.formula!]));
  for(const cell of cells){
    if(formulas.has(cell.id))continue;
    const address=cell.cell!,type=columns.get(address.columnId)||rows.get(address.rowId)||'auto';
    const parts=cell.children||[],simple=parts.length<=1&&parts.every(part=>part.type==='paragraph'&&!part.children?.length);
    const analytical=type==='number'||type==='percentage'||type==='date'||type==='boolean';
    if(!simple&&analytical)values.set(cell.id,invalid('TABLE_VALUE_REQUIRES_SIMPLE_TEXT'));
    else if(!simple&&type==='auto'){
      const text=parts.map(plain).filter(Boolean).join('\n');
      values.set(cell.id,text?ready(text):empty);
    }else values.set(cell.id,typed(parts.map(plain).join('\n'),type));
  }
  for(const id of formulas.keys()){
    if(values.has(id))continue;
    const stack=[{id,index:0}],path=new Map([[id,0]]);
    while(stack.length){
      const current=stack.at(-1)!,formula=formulas.get(current.id)!;
      if(current.index<formula.references.length){
        const dependency=formula.references[current.index++];
        if(values.has(dependency))continue;
        const prior=path.get(dependency);
        if(prior!==undefined){
          for(let i=prior;i<stack.length;i++)values.set(stack[i].id,error('TABLE_FORMULA_CYCLE'));
        }else if(!formulas.has(dependency))values.set(dependency,error('TABLE_FORMULA_REFERENCE_UNAVAILABLE'));
        else{path.set(dependency,stack.length);stack.push({id:dependency,index:0});}
        continue;
      }
      stack.pop();path.delete(current.id);
      if(values.has(current.id))continue;
      const inputs=formula.references.map(id=>values.get(id)!);
      const broken=inputs.find(input=>input.state==='error'||input.state==='invalid');
      if(broken){values.set(current.id,error('TABLE_FORMULA_DEPENDENCY_INVALID'));continue;}
      if(formula.operation==='count'){values.set(current.id,ready(inputs.filter(input=>input.state==='ready').length));continue;}
      let count=0,sum=0,min=Infinity,max=-Infinity;
      for(const input of inputs){
        const number=tableNumericValue(input);
        if(number===null)continue;
        count++;sum+=number;min=Math.min(min,number);max=Math.max(max,number);
      }
      if(!count){values.set(current.id,empty);continue;}
      const answer=formula.operation==='sum'?sum:formula.operation==='average'?sum/count:formula.operation==='min'?min:max;
      values.set(current.id,Number.isFinite(answer)?ready(answer):error('TABLE_FORMULA_RESULT_OUT_OF_RANGE'));
    }
  }
  return values;
}

/** One effective appearance feeds both the visible table and static rich
 * export. Explicit cell styling remains above conditional and inherited fill. */
export function resolveTableAppearance(block:StructuredBlock,doc?:Document|null){
  const table=block.table!,rules=table.conditionalFills||[];
  const values=rules.length&&doc?calculateTableValues(block,item=>tableBlockText(doc,item)):null;
  const rows=new Map(table.rows.map((row,index)=>[row.id,{row,index}])),columns=new Map(table.columns.map(column=>[column.id,column]));
  const byAxis={rows:new Map(rules.filter(rule=>rule.axis==='rows').map(rule=>[rule.axisId,rule])),
    columns:new Map(rules.filter(rule=>rule.axis==='columns').map(rule=>[rule.axisId,rule]))};
  return (cell:StructuredBlock)=>{
    const position=cell.cell!,row=rows.get(position.rowId),column=columns.get(position.columnId);
    const scalar=tableNumericValue(values?.get(cell.id));
    const band=row&&row.index%2===1&&table.bandFill?{fill:table.bandFill}:undefined;
    let conditionalFill:string|undefined;
    if(scalar!==null){
      for(const rule of [byAxis.columns.get(position.columnId),byAxis.rows.get(position.rowId)]){
        if(rule&&(rule.operator==='gte'?scalar>=rule.threshold:scalar<=rule.threshold))conditionalFill=rule.fill;
      }
    }
    return layeredTableAppearance(table.appearance,band,column?.appearance,row?.row.appearance,
      conditionalFill?{fill:conditionalFill}:undefined,position.style,position.appearance);
  };
}
