import type {StructuredBlock} from '../structured.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {calculateTableValues,tableBlockText,tableNumericValue,type TableValue} from './table-values.js';
import type {StructuredTableView,TableEdit} from './table.js';

function displayValue(value:TableValue,raw:string,formula:boolean){
  if(value.state==='empty')return '';
  if(value.state!=='ready')return formula?T('خطأ في الحساب','Formula error'):raw;
  if(value.value===true)return T('نعم','Yes');
  if(value.value===false)return T('لا','No');
  if(Array.isArray(value.value))return value.value.join(', ');
  return formula?String(value.value):raw;
}
const palette=['#387db4','#3a9279','#bb7438','#8c75b2','#a8586c','#56838b'];
const svgNamespace='http://www.w3.org/2000/svg';
type ChartPoint={label:string;value:number;rows:number[]};
type TableView={open?:boolean;density?:string;valueColumn?:string;category?:string;group?:string;aggregation?:string;color?:string;projection?:string;sort?:string;filter?:string;savedViewId?:string};

type TablePrintPage={title:string;direction:string;summary:string;range:string;onError:()=>void};
function printDataView(doc:Document,content:HTMLElement,{title,direction,summary,range,onError}:TablePrintPage){
  if(doc.querySelector('[data-table-print-frame]'))return;
  const snapshot=content.cloneNode(true) as HTMLElement;
  const frame=doc.createElement('iframe');
  frame.dataset.tablePrintFrame='';frame.title=title;frame.tabIndex=-1;
  frame.style.cssText='position:fixed;inline-size:1px;block-size:1px;inset-inline-start:-10000px;border:0';
  frame.srcdoc='<!doctype html><meta charset="utf-8"><style>@page{margin:12mm}body{font:11pt system-ui,sans-serif;color:#111;background:#fff;margin:0}h1{font-size:16pt}p{margin:4pt 0}table{border-collapse:collapse;table-layout:fixed;width:100%;margin-block-start:8pt}thead{display:table-header-group}th,td{border:1px solid #777;padding:4pt;text-align:start;overflow-wrap:anywhere}tr,svg{break-inside:avoid}svg{max-width:100%;height:auto;display:block;print-color-adjust:exact}button{display:none}</style>';
  frame.addEventListener('load',()=>{
    const target=frame.contentDocument,printer=frame.contentWindow;
    if(!target||!printer||typeof printer.print!=='function'){frame.remove();onError();return;}
    target.documentElement.dir=direction;target.documentElement.lang=doc.documentElement.lang;target.title=title;
    const heading=target.createElement('h1'),caption=target.createElement('p'),page=target.createElement('p');
    heading.textContent=title;caption.textContent=summary;page.textContent=range;
    const projection=target.importNode(snapshot,true);
    for(const button of projection.querySelectorAll('button')){
      if(button.closest('td'))button.replaceWith(target.createTextNode(button.textContent||''));
      else button.remove();
    }
    target.body.append(heading,caption,page,projection);
    printer.addEventListener('afterprint',()=>frame.remove(),{once:true});
    try{printer.print();}catch{frame.remove();onError();}
  },{once:true});
  doc.body.append(frame);
}

function readTableView(doc:Document,documentId:string|undefined,blockId:string):TableView{
  if(!documentId)return {};try{return JSON.parse(doc.defaultView?.sessionStorage.getItem(JSON.stringify(['cep.structured.table-view.v1',documentId,blockId]))||'{}')||{};}catch{return {};}
}
export function tableViewDensity(doc:Document,documentId:string|undefined,blockId:string){const density=readTableView(doc,documentId,blockId).density;return density==='compact'||density==='expanded'?density:'grid';}
export function renderTableAnalysis(doc:Document,block:StructuredBlock,documentId?:string,editable=false,{host:targetHost,signal}: {host?:HTMLElement;signal?:AbortSignal}={}){
  const definition=block.table!,table=doc.createElement('details'),heading=doc.createElement('summary'),main=doc.createElement('div');
  table.className='structured-table-analysis';heading.textContent=T('عرض البيانات','Data view');table.append(heading,main);
  table.dir=doc.documentElement.dir==='rtl'?'rtl':'ltr';
  const preferenceKey=documentId?JSON.stringify(['cep.structured.table-view.v1',documentId,block.id]):null;
  let view=readTableView(doc,documentId,block.id);
  table.dataset.tableStoredLayout=['compact','expanded'].includes(view.density||'')?view.density:'grid';
  const retain=(patch:TableView)=>{
    view={...view,...patch};
    if(preferenceKey)try{doc.defaultView?.sessionStorage.setItem(preferenceKey,JSON.stringify(view));}catch{/* The current view still works. */}
  };
  table.open=targetHost?true:view.open===true;
  let source=block,refresh:()=>void;
  (targetHost||table).addEventListener('structured-table-analysis-content',event=>{
    source=(event as CustomEvent<StructuredBlock>).detail;
    refresh?.();
  },{signal});
  table.addEventListener('toggle',()=>{
    retain({open:table.open});
    if(!table.open)return;
    if(main.dataset.ready){refresh();return;}
    main.dataset.ready='true';
    const controls=doc.createElement('div');controls.className='structured-table-analysis-controls';
    const columns=definition.columns,headers=new Set(definition.headerRows||[]);
    const numberFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:3});
    const readRecords=()=>{
      const addresses=new Map(source.children!.map(cell=>[JSON.stringify([cell.cell!.rowId,cell.cell!.columnId]),cell]));
      const textCache=new WeakMap<StructuredBlock,string>();
      const blockText=(part:StructuredBlock)=>{
        const cached=textCache.get(part);
        if(cached!==undefined)return cached;
        const text=tableBlockText(doc,part);
        textCache.set(part,text);
        return text;
      };
      const values=calculateTableValues(source,blockText);
      return definition.rows.map((row,position)=>({
        id:row.id,position,values:columns.map(column=>{
          const cell=addresses.get(JSON.stringify([row.id,column.id]))!;
          const value=values.get(cell.id)!,raw=(cell.children||[]).map(blockText).join('\n').trim();
          const text=displayValue(value,raw,!!cell.cell?.formula);
          return {cellId:cell.id,text,searchText:text.normalize('NFKC').toLowerCase(),value};
        })
      }));
    };
    let records=readRecords(),projectedSource=source;
    const headerPosition=records.findIndex(row=>headers.has(row.id));
    const label=(index:number)=>records[headerPosition]?.values[index]?.text||T('عمود ','Column ')+(index+1);
    const select=(caption:string,items:Array<[string,string]>)=>{
      const wrap=doc.createElement('label'),input=doc.createElement('select');
      input.setAttribute('aria-label',caption);
      wrap.append(caption,input);
      for(const [value,text] of items)input.add(new Option(text,value));
      controls.append(wrap);return input;
    };
    const valueColumn=select(T('القيم','Values'),columns.map((_,index)=>[String(index),label(index)]));
    if(columns.length>1)valueColumn.value='1';
    const sort=select(T('الترتيب','Sort'),[['source',T('ترتيب الجدول','Table order')],['asc',T('تصاعدي','Ascending')],['desc',T('تنازلي','Descending')]]);
    const projection=select(T('المنظور','View'),[['table',T('جدول','Table')],['bar',T('أعمدة','Bar')],['line',T('خطّي','Line')],['pie',T('دائري','Pie')],['heat',T('حراري','Heatmap')]]);
    projection.dataset.tableAnalysisField='view';
    const chartControls=doc.createElement('div');chartControls.className='structured-table-analysis-controls';
    const chartField=(caption:string,choices:Array<[string,string]>,name:string)=>{
      const field=select(caption,choices);field.dataset.tableAnalysisField=name;
      chartControls.append(field.parentElement!);return field;
    };
    const columnChoices:Array<[string,string]>=columns.map((_,index)=>[String(index),label(index)]);
    const category=chartField(T('تسميات المخطط','Chart labels'),columnChoices,'category');
    const group=chartField(T('التجميع','Group by'),[['',T('صف لكل قيمة','One value per row')],...columnChoices],'group');
    const aggregation=chartField(T('الحساب لكل مجموعة','Group calculation'),[
      ['sum',T('المجموع','Sum')],['average',T('المتوسط','Average')],['min',T('الأدنى','Min')],['max',T('الأعلى','Max')],['count',T('العدد الرقمي','Numeric count')]
    ],'aggregation');
    const color=chartField(T('لون المخطط','Chart color'),[
      ['',T('ألوان تلقائية','Automatic colors')],['#387db4',T('أزرق','Blue')],['#3a9279',T('أخضر','Green')],['#8c75b2',T('بنفسجي','Purple')]
    ],'color');
    const scope=select(T('النطاق','Scope'),[['all',T('كل صفوف البيانات','All data rows')],['marked',T('خلايا القيم المحددة','Marked value cells')]]);
    scope.dataset.tableAnalysisField='scope';
    const density=select(T('عرض الجدول','Table layout'),[['grid',T('شبكة','Grid')],['compact',T('مضغوط','Compact')],['expanded',T('موسع','Expanded')]]);
    density.dataset.tableAnalysisField='density';
    const filter=doc.createElement('input');filter.type='search';filter.placeholder=T('تصفية الخلايا','Filter cells');filter.setAttribute('aria-label',filter.placeholder);controls.append(filter);
    filter.value=view.filter||'';
    controls.append(chartControls);
    const choose=(field:HTMLSelectElement,value:string|undefined)=>{
      if(value!==undefined&&Array.from(field.options).some(option=>option.value===value))field.value=value;
    };
    const restoreColumn=(field:HTMLSelectElement,id:string|undefined)=>{
      if(id)choose(field,String(columns.findIndex(column=>column.id===id)));
    };
    restoreColumn(valueColumn,view.valueColumn);restoreColumn(category,view.category);restoreColumn(group,view.group);
    for(const [field,preferred] of [[density,view.density],[aggregation,view.aggregation],[color,view.color],[projection,view.projection],[sort,view.sort]] as const)choose(field,preferred);
    const host=(targetHost||table.closest<HTMLElement>('[data-structured-table]'));
    const applyDensity=()=>{
      if(!host||host.dataset.tableDensity===density.value)return;
      host.dataset.tableDensity=density.value;
      host.querySelector(':scope > .structured-table-viewport')?.dispatchEvent(new Event('structured-table-layout-changed'));
    };
    applyDensity();
    const status=doc.createElement('output');status.setAttribute('role','status');
    const results=doc.createElement('div');results.className='structured-table-analysis-result';
    const pagination=doc.createElement('div'),previous=doc.createElement('button'),next=doc.createElement('button'),page=doc.createElement('output'),print=doc.createElement('button');
    pagination.className='structured-table-analysis-pages';
    previous.type=next.type='button';previous.className=next.className='btn';
    previous.textContent=T('السابق','Previous');next.textContent=T('التالي','Next');
    print.type='button';print.className='btn';print.dataset.tablePrintPage='';print.textContent=T('طباعة صفحة العرض','Print view page');
    print.onclick=()=>printDataView(doc,results,{title:definition.caption||T('عرض الجدول','Table view'),direction:table.dir,
      summary:status.textContent||'',range:page.textContent||'',onError:()=>{status.textContent=T('تعذرت معاينة الطباعة','Print preview unavailable');}});
    pagination.append(previous,page,next,print);main.append(controls,status,results,pagination);
    const pageSize=80;
    let currentPage=0,drill:ChartPoint|null=null;
    const savedViews=definition.savedViews||[],columnIds=new Set(columns.map(column=>column.id));
    const savedPicker=select(T('العروض المحفوظة','Saved views'),[['',T('اختر عرضًا','Choose a view')],...savedViews.map(item=>[item.id,item.name] as [string,string])]);
    savedPicker.dataset.tableSavedView='true';
    const viewName=doc.createElement('input'),saveViewButton=doc.createElement('button'),removeViewButton=doc.createElement('button');
    if(editable){
      viewName.placeholder=T('اسم العرض','View name');viewName.setAttribute('aria-label',viewName.placeholder);
      saveViewButton.type=removeViewButton.type='button';saveViewButton.className=removeViewButton.className='btn';
      saveViewButton.textContent=T('حفظ العرض','Save view');removeViewButton.textContent=T('حذف العرض','Delete view');
      controls.append(viewName,saveViewButton,removeViewButton);
    }
    const changeSavedView=(edit:TableEdit)=>(targetHost||table).dispatchEvent(new CustomEvent('structured-table-saved-view',{bubbles:true,detail:edit}));
    const viewNotice=doc.createElement('output');viewNotice.setAttribute('role','status');
    controls.append(viewNotice);
    const updateViewButtons=()=>{
      saveViewButton.disabled=scope.value==='marked'||!viewName.value.trim();
      saveViewButton.title=scope.value==='marked'?T('اختر كل صفوف البيانات لحفظ العرض','Use all data rows to save a view'):'';
      removeViewButton.disabled=!savedPicker.value;
    };
    const viewById=id=>savedViews.find(item=>item.id===id);
    const columnsAvailable=(saved:StructuredTableView)=>[saved.columns.value,saved.columns.category,saved.columns.group].every(id=>!id||columnIds.has(id));
    for(const option of savedPicker.options){
      const saved=viewById(option.value);
      if(saved&&!columnsAvailable(saved))option.text+=' · '+T('أعمدة غير متاحة','Unavailable columns');
    }
    if(view.savedViewId)choose(savedPicker,view.savedViewId);
    viewName.value=viewById(savedPicker.value)?.name||'';
    updateViewButtons();
    savedPicker.addEventListener('change',()=>{
      const saved=viewById(savedPicker.value);
      viewName.value=saved?.name||'';
      updateViewButtons();
      viewNotice.textContent='';
      if(!saved)return;
      if(!columnsAvailable(saved)){
        viewNotice.textContent=T('تعذر فتح العرض لأن أعمدته تغيرت.','The view’s columns have changed and it cannot open.');
        return;
      }
      restoreColumn(valueColumn,saved.columns.value);
      restoreColumn(category,saved.columns.category);
      choose(group,'');
      restoreColumn(group,saved.columns.group);
      choose(sort,saved.sort);choose(projection,saved.projection);choose(density,saved.density);
      choose(aggregation,saved.aggregation);choose(color,saved.color||'');choose(scope,'all');
      filter.value=saved.filter;
      retain({savedViewId:saved.id,...captureView()});
      applyDensity();currentPage=0;drill=null;render();
    });
    viewName.addEventListener('input',updateViewButtons);
    scope.addEventListener('change',updateViewButtons);
    saveViewButton.onclick=()=>{
      const name=viewName.value.trim(),value=selectedColumn(valueColumn),categoryId=selectedColumn(category),groupId=selectedColumn(group);
      if(!name||!value||!categoryId||scope.value==='marked')return;
      const existing=savedViews.find(item=>item.name===name);
      const saved={id:existing?.id||crypto.randomUUID(),name,filter:filter.value,columns:{value,category:categoryId,...(groupId?{group:groupId}:{})},
        projection:projection.value,sort:sort.value,density:density.value,aggregation:aggregation.value,...(color.value?{color:color.value}:{})} as StructuredTableView;
      retain({savedViewId:saved.id,...captureView()});
      changeSavedView({type:'saveView',view:saved});
    };
    removeViewButton.onclick=()=>{
      const selected=viewById(savedPicker.value);
      if(!selected||!doc.defaultView?.confirm(T('حذف العرض المحفوظ؟','Delete the saved view?')))return;
      retain({savedViewId:''});
      changeSavedView({type:'removeView',id:selected.id});
    };
    const jump=(cellId:string,row:number,column:number)=>{
      const host=(targetHost||table.closest('[data-structured-table]'));
      const viewport=host?.querySelector(':scope > .structured-table-viewport');
      viewport?.dispatchEvent(new CustomEvent('structured-table-reveal-row',{detail:{index:row}}));
      viewport?.dispatchEvent(new CustomEvent('structured-table-reveal-column',{detail:{index:column}}));
      const scope=viewport?.querySelector<HTMLElement>('[data-table-cell-scope="'+CSS.escape(cellId)+'"]');
      const target=scope?.querySelector<HTMLElement>('[data-editable-block]')||scope?.closest<HTMLElement>('[data-table-cell]');
      target?.scrollIntoView({block:'nearest',inline:'nearest'});target?.focus({preventScroll:true});
    };
    const render=()=>{
      const index=Number(valueColumn.value),query=filter.value.normalize('NFKC').trim().toLowerCase(),sortMode=sort.value,kind=projection.value;
      chartControls.hidden=kind==='table';
      category.disabled=!!group.value;aggregation.disabled=!group.value;
      color.disabled=kind==='pie'||kind==='table';
      const marked={ids:new Set<string>()};
      if(scope.value==='marked')(targetHost||table).dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:marked}));
      const rows=records.filter(row=>!headers.has(row.id)&&
        (scope.value==='all'||marked.ids.has(row.values[index].cellId))&&
        (!query||row.values.some(value=>value.searchText.includes(query))))
        .map(row=>({ ...row,amount:tableNumericValue(row.values[index].value)}));
      if(sortMode!=='source'){
        const direction=sortMode==='asc'?1:-1;
        rows.sort((a,b)=>{
          if(a.amount!==null&&b.amount!==null)return direction*(a.amount-b.amount);
          return direction*a.values[index].text.localeCompare(b.values[index].text);
        });
      }
      const amounts=rows.flatMap(row=>row.amount===null?[]:[row.amount]);
      let sum=0,min=Infinity,max=-Infinity;
      for(const amount of amounts){sum+=amount;min=Math.min(min,amount);max=Math.max(max,amount);}
      const format=value=>numberFormat.format(value);
      status.textContent=rows.length+' '+T('صفوف','rows');
      const invalidCount=rows.filter(row=>['invalid','error'].includes(row.values[index].value.state)).length;
      if(invalidCount)status.textContent+=' · '+T('قيم غير صالحة','Invalid values')+' '+invalidCount;
      if(amounts.length)status.textContent+=' · '+T('المجموع','Sum')+' '+format(sum)+' · '+T('المتوسط','Average')+' '+format(sum/amounts.length)+' · '+T('الأدنى','Min')+' '+format(min)+' · '+T('الأعلى','Max')+' '+format(max);
      results.replaceChildren();
      if(kind!=='table'){
        const points=rows.flatMap(row=>row.amount===null?[]:[{
          label:row.values[Number(group.value||category.value)].text||T('بدون تسمية','Unlabeled'),
          value:row.amount,rows:[row.position]
        }]);
        const series=group.value?groupChartPoints(points,aggregation.value):points;
        const chartTotal=series.reduce((total,point)=>total+point.value,0);
        if(!series.length||!series.every(point=>Number.isFinite(point.value))||
          kind==='pie'&&(!Number.isFinite(chartTotal)||chartTotal<=0||series.some(point=>point.value<0))){
          const unavailable=doc.createElement('p');unavailable.textContent=T('لا تتوفر قيم رقمية ملائمة لهذا المخطط.','No numeric values suit this chart.');results.append(unavailable);
        }else drawChart(doc,results,series,kind,label(index),color.value,point=>{
          if(point.rows.length===1){
            const position=point.rows[0];
            jump(records[position].values[index].cellId,position,index);
          }else{drill=point;currentPage=0;render();results.querySelector<HTMLButtonElement>('[data-table-clear-drill]')?.focus();}
        });
      }
      const drillRows=drill&&new Set(drill.rows);
      const visible=drillRows?rows.filter(row=>drillRows.has(row.position)):rows;
      if(drill){
        const back=doc.createElement('button');back.type='button';back.dataset.tableClearDrill='';
        back.textContent=T('عرض كل صفوف المخطط','Show all chart rows');
        back.onclick=()=>{drill=null;currentPage=0;render();projection.focus();};
        status.textContent=drill.label+' · '+visible.length+' '+T('صفوف المصدر','source rows');results.append(back);
      }
      const grid=doc.createElement('table'),head=doc.createElement('thead'),headerRow=doc.createElement('tr'),body=doc.createElement('tbody');
      for(let position=0;position<columns.length;position++){const th=doc.createElement('th');th.scope='col';th.textContent=label(position);headerRow.append(th);}
      head.append(headerRow);grid.append(head);
      currentPage=Math.max(0,Math.min(Math.ceil(visible.length/pageSize)-1,currentPage));
      previous.disabled=currentPage===0;next.disabled=(currentPage+1)*pageSize>=visible.length;
      print.disabled=!visible.length;
      page.textContent=visible.length?(currentPage*pageSize+1)+'–'+Math.min(visible.length,(currentPage+1)*pageSize)+' / '+visible.length:'0';
      for(const row of visible.slice(currentPage*pageSize,(currentPage+1)*pageSize)){
        const tr=doc.createElement('tr');
        for(const [column,value] of row.values.entries()){
          const cell=doc.createElement('td'),button=doc.createElement('button');
          button.type='button';button.textContent=value.text||'…';
          const issue='code' in value.value?value.value.code:null;
          button.title=issue||T('الانتقال إلى الخلية','Jump to cell');
          if(issue)cell.dataset.tableValueError=issue;
          button.onclick=()=>jump(value.cellId,row.position,column);
          cell.append(button);tr.append(cell);
        }
        body.append(tr);
      }
      const data=doc.createElement('div');data.className='structured-table-analysis-data';
      data.setAttribute('role','region');data.setAttribute('aria-label',T('صفوف المصدر','Source rows'));data.tabIndex=0;
      grid.append(body);data.append(grid);results.append(data);
    };
    previous.onclick=()=>{currentPage--;render();};next.onclick=()=>{currentPage++;render();};
    const selectedColumn=(field:HTMLSelectElement)=>field.value===''?undefined:columns[Number(field.value)]?.id;
    const captureView=()=>({density:density.value,valueColumn:selectedColumn(valueColumn),category:selectedColumn(category),group:selectedColumn(group),
      aggregation:aggregation.value,color:color.value,projection:projection.value,sort:sort.value,filter:filter.value});
    controls.addEventListener('input',event=>{
      if(event.target===savedPicker||event.target===viewName)return;
      if(event.target instanceof HTMLSelectElement||event.target===filter)retain(captureView());
      if(event.target===density){applyDensity();return;}
      drill=null;currentPage=0;render();
    });
    let selectionFrame=0;
    (targetHost||table.closest('[data-structured-table]'))?.addEventListener('structured-table-marked-changed',()=>{
      if(scope.value!=='marked'||!table.open||selectionFrame)return;
      selectionFrame=requestAnimationFrame(()=>{
        selectionFrame=0;
        if(!signal?.aborted&&scope.value==='marked'&&table.open&&table.isConnected){drill=null;currentPage=0;render();}
      });
    },{signal});
    let revisionFrame=0;
    refresh=()=>{
      if(!table.open||revisionFrame||source===projectedSource)return;
      revisionFrame=requestAnimationFrame(()=>{
        revisionFrame=0;if(signal?.aborted||!table.isConnected||!table.open||source===projectedSource)return;
        records=readRecords();projectedSource=source;
        for(const field of [valueColumn,category,group]){
          for(const option of field.options)if(option.value!=='')option.text=label(Number(option.value));
        }
        drill=null;render();
      });
    };
    render();
  });
  return table;
}

function groupChartPoints(points:ChartPoint[],aggregation:string){
  const groups=new Map<string,{point:ChartPoint;sum:number;min:number;max:number}>();
  for(const point of points){
    const group=groups.get(point.label)||{point:{label:point.label,value:0,rows:[]},sum:0,min:Infinity,max:-Infinity};
    group.sum+=point.value;group.min=Math.min(group.min,point.value);group.max=Math.max(group.max,point.value);group.point.rows.push(...point.rows);
    groups.set(point.label,group);
  }
  return [...groups.values()].map(({point,sum,min,max})=>({
    ...point,value:{sum,average:sum/point.rows.length,min,max,count:point.rows.length}[aggregation]??sum
  }));
}

function drawChart(doc:Document,container:HTMLElement,series:ChartPoint[],kind:string,label:string,color:string,onPoint:(point:ChartPoint)=>void){
  if(series.length>120){
    const step=Math.ceil(series.length/120),groups=[];
    for(let index=0;index<series.length;index+=step){
      const values=series.slice(index,index+step),sum=values.reduce((total,item)=>total+item.value,0);
      groups.push({label:values[0].label+' – '+values.at(-1).label,value:kind==='bar'||kind==='pie'?sum:sum/values.length,rows:values.flatMap(item=>item.rows)});
    }
    series=groups;
    label+=' · '+T('مجموعات صفوف متتالية','Consecutive row groups');
  }
  const svg=doc.createElementNS(svgNamespace,'svg'),width=640,height=210;
  svg.setAttribute('viewBox','0 0 '+width+' '+height);svg.setAttribute('role','group');svg.setAttribute('aria-label',label);svg.classList.add('structured-table-chart');
  container.append(svg);
  const shape=(tag,attributes,index)=>{
    const item=doc.createElementNS(svgNamespace,tag);
    for(const [key,value] of Object.entries(attributes))item.setAttribute(key,String(value));
    if(index>=0){
      const point=series[index],title=doc.createElementNS(svgNamespace,'title');
      title.textContent=point.label+' · '+point.value;item.append(title);
      item.setAttribute('role','button');item.setAttribute('tabindex','0');item.setAttribute('aria-label',title.textContent);
      item.addEventListener('click',()=>onPoint(point));
      item.addEventListener('keydown',event=>{
        if(event.key===' '||event.key==='Enter'){event.preventDefault();onPoint(point);}
      });
    }
    svg.append(item);return item;
  };
  if(kind==='pie'){
    const sum=series.reduce((total,point)=>total+point.value,0);let start=0;
    for(const [index,item] of series.entries()){
      const fraction=item.value/sum,end=start+fraction,angle=t=>t*Math.PI*2-Math.PI/2,x=t=>width/2+Math.cos(angle(t))*88,y=t=>height/2+Math.sin(angle(t))*88;
      if(fraction===1)shape('circle',{cx:width/2,cy:height/2,r:88,fill:palette[index%palette.length]},index);
      else if(fraction>0)shape('path',{d:'M '+width/2+' '+height/2+' L '+x(start)+' '+y(start)+' A 88 88 0 '+(fraction>.5?1:0)+' 1 '+x(end)+' '+y(end)+' Z',fill:palette[index%palette.length]},index);
      start=end;
    }
    return;
  }
  let min=0,max=0;for(const item of series){min=Math.min(min,item.value);max=Math.max(max,item.value);}
  const divisor=Math.max(Math.abs(min),Math.abs(max))||1;
  const lower=min/divisor,range=max/divisor-lower||1,step=(width-32)/series.length;
  const normalized=value=>(value/divisor-lower)/range;
  const showLabels=series.length<=12;
  const base=showLabels?height-28:height-12;
  const y=value=>base-normalized(value)*(base-12),zero=y(0);
  const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:3});
  if(kind!=='heat')shape('line',{x1:16,x2:width-16,y1:zero,y2:zero,stroke:'currentColor',opacity:.35},-1);
  if(kind==='line')shape('polyline',{points:series.map((item,index)=>(16+(index+.5)*step)+','+y(item.value)).join(' '),fill:'none',stroke:color||palette[0],'stroke-width':2},-1);
  for(const [index,item] of series.entries()){
    const x=16+index*step;
    if(kind==='heat')shape('rect',{x,y:25,width:step,height:base-36,fill:color||palette[0],opacity:.15+.85*normalized(item.value)},index);
    else if(kind==='bar')shape('rect',{x:x+step*.125,y:Math.min(zero,y(item.value)),width:Math.max(1,step*.75),height:Math.max(1,Math.abs(zero-y(item.value))),fill:color||palette[index%palette.length]},index);
    else shape('circle',{cx:x+step*.5,cy:y(item.value),r:3,fill:color||palette[0]},index);
    if(showLabels){
      const segment=Array.from(item.label),maximum=Math.max(3,Math.floor(step/9));
      const visible=segment.length>maximum?segment.slice(0,maximum-1).join('')+'…':item.label;
      const caption=shape('text',{x:x+step*.5,y:height-7,fill:'currentColor','font-size':13,'text-anchor':'middle','aria-hidden':'true'},-1);
      caption.style.unicodeBidi='plaintext';caption.textContent=series.length<=5?visible+' · '+format.format(item.value):visible;
    }
  }
}
