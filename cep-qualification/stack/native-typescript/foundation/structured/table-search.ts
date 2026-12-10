import type {StructuredBlock} from '../structured.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {inlinePoint,inlineText} from './inline-position.js';
import {toggleTitleMarkup} from './rich-content.js';
import type {TableTextReplacement} from './table.js';

type Field='html'|'titleHtml'|'codeText'|'image';
type CellPosition={row:number;column:number};
type Match={block:StructuredBlock;field:Field;text:string;start:number;end:number;position:CellPosition};
function locatedCells(table:StructuredBlock){
  const definition=table.table!,width=definition.columns.length;
  const rows=new Map(definition.rows.map((axis,index)=>[axis.id,index]));
  const columns=new Map(definition.columns.map((axis,index)=>[axis.id,index]));
  const cells:Array<{block:StructuredBlock;position:CellPosition}>=[];
  for(const block of table.children||[]){
    const row=rows.get(block.cell!.rowId)!,column=columns.get(block.cell!.columnId)!;
    cells[row*width+column]={block,position:{row:row+1,column:column+1}};
  }
  return cells;
}

function findMatches(table:StructuredBlock,query:string,doc:Document):Match[]{
  if(!query)return [];
  const matches:Match[]=[],parser=doc.createElement('div');
  const pending=locatedCells(table).reverse();
  while(pending.length){
    const {block,position}=pending.pop()!;
    const children=block.type==='table'?locatedCells(block):(block.children||[]).map(child=>({block:child,position}));
    for(let index=children.length-1;index>=0;index--)pending.push(children[index]);
    if(['table','table-cell','divider'].includes(block.type))continue;
    let field:Field='html',text='';
    if(block.type==='code'){field='codeText';text=block.codeText||'';}
    else if(block.type==='image'){field='image';text=[block.image?.alt,block.image?.caption].filter(Boolean).join('\n');}
    else{
      field=block.type==='toggle'?'titleHtml':'html';
      parser.innerHTML=field==='titleHtml'?toggleTitleMarkup(block):block.html||'';
      text=inlineText(parser);
    }
    for(let start=text.indexOf(query);start>=0;start=text.indexOf(query,start+query.length))
      matches.push({block,field,text,start,end:start+query.length,position});
  }
  return matches;
}

function buildChanges(matches:Match[],value:string,doc:Document):TableTextReplacement[]{
  const grouped=new Map<string,Match[]>();
  for(const match of matches){
    if(match.field==='image'||match.text.slice(match.start,match.end)===value)continue;
    const list=grouped.get(match.block.id)||[];
    list.push(match);grouped.set(match.block.id,list);
  }
  const host=doc.createElement('div'),range=doc.createRange(),changes:TableTextReplacement[]=[];
  for(const list of grouped.values()){
    const {block,field}=list[0];
    const ranges=list.map(({start,end})=>({start,end})).reverse();
    if(field==='codeText'){changes.push({id:block.id,field,before:block.codeText!,ranges,value});continue;}
    if(field==='image')continue;
    host.innerHTML=field==='titleHtml'?toggleTitleMarkup(block):block.html||'';
    for(const {start,end} of ranges){
      const from=inlinePoint(host,start),to=inlinePoint(host,end);
      range.setStart(from.node,from.offset);range.setEnd(to.node,to.offset);range.deleteContents();
      if(value)range.insertNode(doc.createTextNode(value));
    }
    changes.push({id:block.id,field,before:block[field],after:host.innerHTML,...(field==='titleHtml'?{title:inlineText(host)}:{})});
  }
  return changes;
}

type TableSearchOptions={
  lookup:()=>StructuredBlock|undefined;isEditable:()=>boolean;apply:(changes:TableTextReplacement[])=>void;
  jump:(match:Match)=>boolean;invoker:HTMLElement;dismiss?:()=>void
};

export function openTableSearch(container:HTMLElement,{lookup,isEditable,apply,jump,invoker,dismiss:closePane}:TableSearchOptions){
  const previous=container.querySelector<HTMLInputElement>(':scope > [data-table-search] [data-table-find-query]');
  if(previous){previous.focus();return;}
  const doc=container.ownerDocument,panel=doc.createElement('section'),form=doc.createElement('form');
  const title=T('البحث والاستبدال في الجدول','Find and replace in table');
  panel.dataset.tableSearch='';panel.setAttribute('aria-label',title);panel.className='structured-table-analysis';
  form.className='structured-table-analysis-controls';
  const field=(label:string,key:string,type:string)=>{
    const wrap=doc.createElement('label'),control=doc.createElement('input');
    control.type=type;control.dataset[key]='';wrap.append(label,control);form.append(wrap);return control;
  };
  const action=(label:string,key:string,submit=false)=>{
    const control=doc.createElement('button');control.type=submit?'submit':'button';control.className='btn';
    control.dataset[key]='';control.textContent=label;form.append(control);return control;
  };
  const query=field(T('النص المطابق حرفيًا','Exact text'),'tableFindQuery','search');
  action(T('بحث','Find'),'tableFind',true);
  const previousHit=action(T('السابق','Previous'),'tableFindPrevious');
  const nextHit=action(T('التالي','Next'),'tableFindNext');
  const reveal=action(T('انتقال إلى النتيجة','Jump to match'),'tableFindJump');
  const replacement=field(T('الاستبدال بـ','Replace with'),'tableFindValue','text');
  const replaceOne=action(T('استبدال النتيجة','Replace match'),'tableFindReplace');
  const replaceAll=action(T('استبدال كل النصوص المطابقة','Replace all matching text'),'tableFindReplaceAll');
  const close=action(T('إغلاق البحث','Close search'),'tableFindClose');
  const scope=doc.createElement('p'),status=doc.createElement('p'),sample=doc.createElement('p');
  scope.textContent=T('النطاق هو الجدول الكامل بما في ذلك الخلايا غير المعروضة والجداول المتداخلة. أوصاف الصور قابلة للبحث وتحفظ كما هي.','Scope includes the entire table, hidden cells, and nested tables. Image descriptions are searchable and remain intact.');
  status.setAttribute('role','status');status.dataset.tableFindStatus='';sample.dir='auto';sample.dataset.tableFindPreview='';
  panel.append(form,scope,status,sample);container.prepend(panel);
  let source:StructuredBlock|undefined,matches:Match[]=[],active=0;
  const refresh=()=>{
    const hit=matches[active],editable=isEditable();
    previousHit.disabled=nextHit.disabled=matches.length<2;reveal.disabled=!hit;
    replacement.disabled=!editable;replaceOne.disabled=!editable||!hit||hit.field==='image';
    replaceAll.disabled=!editable||!matches.some(item=>item.field!=='image');
    status.textContent=hit?T('النتيجة ','Match ')+(active+1)+' / '+matches.length+' · '+T('صف ','Row ')+hit.position.row+' · '+T('عمود ','Column ')+hit.position.column:(source?T('لا توجد نتائج','No matches'):'');
    sample.replaceChildren();
    if(!hit)return;
    const lead=hit.text.slice(Math.max(0,hit.start-60),hit.start),tail=hit.text.slice(hit.end,hit.end+60),marked=doc.createElement('mark');
    marked.textContent=hit.text.slice(hit.start,hit.end);
    sample.append(lead,marked,tail);
    if(editable&&hit.field!=='image'){
      const preview=doc.createElement('bdi');preview.textContent=lead+replacement.value+tail;sample.append(' → ',preview);
    }
  };
  const requireCurrent=()=>{
    if(source&&source===lookup())return true;
    matches=[];refresh();status.textContent=T('تغير الجدول. أعد البحث قبل المتابعة.','The table changed. Find the matches again.');return false;
  };
  form.onsubmit=event=>{event.preventDefault();source=lookup();matches=source?findMatches(source,query.value,doc):[];active=0;refresh();};
  query.oninput=()=>{source=undefined;matches=[];refresh();};
  replacement.oninput=refresh;
  previousHit.onclick=()=>{active=(active+matches.length-1)%matches.length;refresh();};
  nextHit.onclick=()=>{active=(active+1)%matches.length;refresh();};
  reveal.onclick=()=>{if(requireCurrent()&&!jump(matches[active]))status.textContent=T('النتيجة داخل قسم مطوي. وسّع القسم المحدد للوصول إليها.','The match is inside a collapsed section. Expand the focused section to reach it.');};
  const replace=(hits:Match[],all:boolean)=>{
    if(!isEditable()||!requireCurrent())return;
    const changes=buildChanges(hits,replacement.value,doc);if(!changes.length)return;
    if(all&&!doc.defaultView?.confirm(T('استبدال النصوص في عدد الكتل التالية، بما فيها الخلايا غير المعروضة؟ ','Replace text in this many blocks, including hidden cells? ')+changes.length))return;
    try{
      apply(changes);
      const target=hits.find(hit=>hit.field!=='image');
      if(target)jump({...target,end:target.start+replacement.value.length});
      if(panel.isConnected){source=lookup();matches=source?findMatches(source,query.value,doc):[];active=Math.max(0,Math.min(active,matches.length-1));refresh();}
    }
    catch(error){status.textContent=String((error as Error).message);}
  };
  replaceOne.onclick=()=>replace([matches[active]],false);replaceAll.onclick=()=>replace(matches,true);
  const dismiss=()=>{if(closePane){closePane();return;}panel.remove();invoker.focus({preventScroll:true});};
  close.onclick=dismiss;
  panel.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismiss();}};
  refresh();query.focus();
}
