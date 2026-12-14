import {revealViewportTarget,viewportIntentEpoch} from '../global/viewport-intent.js';
import {mountTableColumnWindow,applyTableColumnLayout,tableLayoutScale} from './table-column-window.js';
import type {StructuredBlock} from '../structured.js';
import {createTableGrid,hasTableCellContent,parseTableFormula,tableFormulaExpression,tableFormulaOperations,tableValueTypes,type TableEdit,type TableValueType} from './table.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {renderTableAnalysis,tableViewDensity} from './table-analysis.js';
import {contentPaneTrigger,type OpenContentPane} from './content-pane.js';
import {formatDelimitedTable,readDelimitedValues} from './table-clipboard.js';
import {findRenderedTableCell,mountTableRowWindow,revealStructuredTablePath} from './table-row-window.js';
import {createPointerDropIndicator} from '../global/drop-indicator.js';
import {downloadLocalFile} from '../global/local-file-download.js';
import {resolveTableAppearance} from './table-values.js';
import {openTableSearch} from './table-search.js';
import {inlinePoint,inlineOffset,inlineText} from './inline-position.js';
import {readStructuredSystemPaste,settleStructuredPaste,settleClipboardPresentation,attemptClipboardPresentation,structuredPasteMode} from './clipboard-intent.js';
import {inspectStructuredClipboardIntent,recoverStructuredClipboardPortable,normalizeStructuredClipboardText} from './clipboard-owner.js';
import {confirmClipboardAssets,resolvePortableClipboardImages,isStructuredImageFile,loadStructuredImageFile} from './image.js';
import {readStructuredHTML} from './table-clipboard.js';
import {createStructuredTable} from './table.js';
import {writeSystemClipboard,assertStructuredImageCutProjection,structuralClipboardKey,nativeClipboardKeyFallback} from '../global/system-clipboard.js';
import {captureEditorViewport,editorViewportMoved,restoreEditorViewport} from './viewport-anchor.js';
import {hasStructuredNativeCustody} from '../global/clipboard-custody.js';
import {captureEditorRenderViewport,settleEditorBlockPasteViewport} from './viewport-anchor.js';

function tableCommandCatalog(){
    const actions=[
      ['mark',T('تحديد الخلايا بالمؤشر','Mark cells')],
      ['select-all',T('تحديد الجدول','Select table')],['select-row',T('تحديد صف','Select row')],['select-column',T('تحديد عمود','Select column')],
      ['row-before',T('إدراج صف قبل','Insert row before')],['row-after',T('إدراج صف بعد','Insert row after')],
      ['column-before',T('إدراج عمود قبل','Insert column before')],['column-after',T('إدراج عمود بعد','Insert column after')],
      ['move-row-up',T('نقل الصف لأعلى','Move row up')],['move-row-down',T('نقل الصف لأسفل','Move row down')],
      ['move-column-earlier',T('نقل العمود قبل','Move column earlier')],['move-column-later',T('نقل العمود بعد','Move column later')],
      ['merge',T('دمج الخلايا','Merge cells')],['split',T('فك الدمج','Split merged cell')],['transpose',T('تبديل الصفوف والأعمدة','Transpose')],
      ['transfer-move',T('نقل التحديد','Move selected cells')],['transfer-copy',T('نسخ التحديد داخل الجدول','Copy selected cells')],['transfer-swap',T('مبادلة التحديد','Swap selected cells')],
      ['header',T('تبديل صف الرأس','Toggle header row')],
      ['formula-sum',T('مجموع الخلايا المحددة','Sum marked cells')],
      ['formula-average',T('متوسط الخلايا المحددة','Average marked cells')],
      ['formula-min',T('أدنى قيمة محددة','Minimum marked value')],
      ['formula-max',T('أعلى قيمة محددة','Maximum marked value')],
      ['formula-count',T('عدد الخلايا المحددة','Count marked cells')],
      ['formula-clear',T('إزالة الحساب من الخلية النشطة','Remove active cell formula')],
      ['copy-tsv',T('نسخ TSV','Copy TSV')],['copy-csv',T('نسخ CSV','Copy CSV')],
      ['paste-values',T('لصق القيم فقط','Paste values only')],
      ['paste-transposed',T('لصق القيم مع تبديل المحورين','Paste transposed values')],
      ['export-csv',T('تنزيل الخلايا المحددة بصيغة CSV','Download selected cells as CSV')],
      ['clear',T('مسح محتوى الخلايا','Clear cells')],['remove-row',T('حذف الصف','Delete row')],['remove-column',T('حذف العمود','Delete column')]
    ];
    const newActions=[
      ['duplicate-cell',T('تكرار الخلايا','Duplicate cells')],['formula-edit',T('تحرير صيغة','Edit formula')],
      ['fill-down',T('تعبئة لأسفل','Fill down')],['fill-across',T('تعبئة عبر الصف','Fill across')]
    ];
    const clipboardActions=[['copy-selection',T('نسخ الخلايا المحددة','Copy selected cells')],['cut-selection',T('قص الخلايا المحددة','Cut selected cells')],['paste-selection',T('لصق في الخلايا المحددة','Paste into selected cells')],['paste-column-before',T('لصق وإزاحة الخلايا أفقيًا قبل الموضع','Paste and shift cells before')],['paste-column-after',T('لصق وإزاحة الخلايا أفقيًا بعد الموضع','Paste and shift cells after')],['paste-row-before',T('لصق وإزاحة الخلايا لأعلى الموضع','Paste and shift cells above')],['paste-row-after',T('لصق وإزاحة الخلايا لأسفل الموضع','Paste and shift cells below')]];
    const axisCopies=[['duplicate-row',T('تكرار الصف','Duplicate row')],['duplicate-column',T('تكرار العمود','Duplicate column')]];
    const groups=[
      [T('الصفوف والأعمدة','Rows and columns'),[...actions.slice(4,12),...axisCopies]],
      [T('التحديد والخلايا','Selection and cells'),[...actions.slice(1,4),...actions.slice(12,15),newActions[0],...newActions.slice(2)]],
      [T('النقل والنسخ','Move and copy'),actions.slice(15,18)],
      [T('الحساب','Calculation'),[newActions[1],...actions.slice(18,25)]],
      [T('الحافظة والتصدير','Clipboard and export'),[...clipboardActions,...actions.slice(25,30)]],
      [T('المسح والحذف','Clear and delete'),actions.slice(30)]
    ] as const;
    return {actions,newActions,groups,clipboardActions};
}

function renderTableCommands(doc:Document,eligible:(command:string)=>boolean){
    const tools=doc.createElement('div');
    tools.className='structured-table-menu';
    const commands=doc.createElement('div');
    commands.className='structured-table-commands';
    const {actions,newActions,groups,clipboardActions}=tableCommandCatalog();
    const buttonFor=(entry:readonly string[])=>{
      const [command,label]=entry;
      const button=doc.createElement('button');
      button.type='button';button.className='btn';button.dataset.tableCommand=command;button.textContent=label;
      if(command==='export-csv'){button.disabled=true;button.title=T('حدد الخلايا أولاً','Select cells first');}
      return button;
    };
    const primary=doc.createElement('div');primary.className='structured-table-quick';primary.setAttribute('role','group');primary.setAttribute('aria-label',T('إجراءات سريعة','Quick actions'));
    for(const [entry,icon] of [[actions[0],'▧'],[clipboardActions[0],'⎘'],[clipboardActions[1],'✂'],[newActions[0],'⧉'],[actions[5],'⊞'],[actions[12],'⇥']] as const){
      if(!eligible(entry[0]))continue;
      const button=buttonFor(entry);button.setAttribute('aria-label',entry[1]);button.title=entry[1];button.textContent=icon;primary.append(button);
    }
    tools.append(primary);
    const overflow=doc.createElement('select');overflow.setAttribute('aria-label',T('إجراءات إضافية','More actions'));
    overflow.add(new Option(T('إجراءات إضافية','More actions'),''));
    const extra=doc.createElement('div');extra.hidden=true;
    for(const [label,entries] of groups){
      const group=doc.createElement('optgroup');group.label=label;
      for(const entry of entries){
        if(!eligible(entry[0])||primary.querySelector(`[data-table-command="${entry[0]}"]`))continue;
        const button=buttonFor(entry);extra.append(button);group.append(new Option(entry[1],entry[0]));
      }
      if(group.children.length)overflow.append(group);
    }
    overflow.onchange=()=>{const command=overflow.value;overflow.value='';if(command)extra.querySelector<HTMLButtonElement>(`[data-table-command="${CSS.escape(command)}"]`)?.click();};
    if(overflow.options.length>1)primary.append(overflow);
    commands.append(extra);
    const fill=doc.createElement('label'),color=doc.createElement('input');
    fill.textContent=T('تعبئة الخلية','Cell fill');color.type='color';color.dataset.tableFill='true';color.value='#dcebf5';
    fill.append(color);
    const appearance=doc.createElement('details'),appearanceTitle=doc.createElement('summary'),appearanceForm=doc.createElement('form');
    appearanceTitle.textContent=T('مظهر الجدول','Table appearance');appearanceForm.dataset.tableAppearance='';
    appearanceForm.className='structured-table-commands';
    const fields=new Map<string,HTMLLabelElement>();
    const field=(name:string,label:string,control:HTMLInputElement|HTMLSelectElement)=>{
      const wrap=doc.createElement('label');wrap.textContent=label;control.name=name;wrap.append(control);appearanceForm.append(wrap);fields.set(name,wrap);return control;
    };
    const choose=(name:string,label:string,items:Array<[string,string]>)=>{
      const input=doc.createElement('select');for(const [value,text] of items)input.add(new Option(text,value));return field(name,label,input);
    };
    const input=(name:string,label:string,type:string,value:string)=>{
      const element=doc.createElement('input');element.type=type;element.value=value;return field(name,label,element);
    };
    choose('scope',T('النطاق','Scope'),[['cells',T('الخلايا المحددة','Selected cells')],['rows',T('الصف النشط','Active row')],
      ['columns',T('العمود النشط','Active column')],['table',T('الجدول كله','Entire table')]]);
    const setting=choose('setting',T('الخاصية','Property'),[['fill',T('تعبئة','Fill')],['border',T('حدود','Border')],['padding',T('حشوة','Padding')],
      ['align',T('محاذاة','Alignment')],['band',T('صفوف متناوبة','Alternating rows')],['no-band',T('إزالة ألوان الصفوف','Remove alternating fills')],
      ['freeze',T('تبديل تثبيت الرأس','Toggle frozen header')],['conditional',T('تعبئة شرطية للعمود','Conditional column fill')],
      ['no-conditional',T('إزالة التعبئة الشرطية','Remove conditional fill')]]);
    input('color',T('اللون','Color'),'color','#dae7ee');
    choose('edge',T('الحافة','Edge'),[['all',T('الكل','All')],['top',T('أعلى','Top')],['right',T('يمين','Right')],['bottom',T('أسفل','Bottom')],['left',T('يسار','Left')]]);
    choose('pattern',T('نمط الحدود','Border pattern'),[['solid',T('متصل','Solid')],['dashed',T('متقطع','Dashed')],['dotted',T('منقط','Dotted')],['none',T('بدون','None')]]);
    choose('alignment',T('المحاذاة الأفقية','Horizontal alignment'),[['start',T('البداية','Start')],['center',T('الوسط','Center')],['end',T('النهاية','End')]]);
    choose('operator',T('الشرط','Condition'),[['gte',T('أكبر من أو يساوي','At least')],['lte',T('أقل من أو يساوي','At most')]]);
    input('amount',T('القيمة','Value'),'number','1').setAttribute('step','any');
    const relevant={fill:['scope','color'],border:['scope','color','edge','pattern','amount'],padding:['scope','amount'],align:['scope','alignment'],
      band:['color'],conditional:['color','operator','amount']};
    const showFields=()=>{for(const [name,wrap] of fields)wrap.hidden=name!=='setting'&&!relevant[setting.value]?.includes(name);};
    setting.addEventListener('change',showFields);showFields();
    const apply=doc.createElement('button');apply.type='submit';apply.className='btn';apply.textContent=T('تطبيق','Apply');appearanceForm.append(apply);
    appearance.append(appearanceTitle,appearanceForm);commands.append(appearance);
    const typeLabel=doc.createElement('label'),types=doc.createElement('select');
    typeLabel.textContent=T('نوع بيانات العمود النشط','Active column data type');
    types.dataset.tableColumnType='';
    types.add(new Option(T('اختر النوع','Choose type'),''));
    const names=[T('تلقائي','Automatic'),T('نص','Text'),T('رقم','Number'),T('نسبة مئوية','Percentage'),T('تاريخ','Date'),T('منطقي','Boolean'),T('حالة','Status'),T('خيار','Select'),T('خيارات متعددة','Multi-select')];
    for(const [index,value] of tableValueTypes.entries())types.add(new Option(names[index],value));
    typeLabel.append(types);if(eligible('duplicate-cell'))appearanceForm.prepend(fill,typeLabel);
    tools.append(commands);return tools;
}

export function renderStructuredTable(doc:Document,block:StructuredBlock,editable:boolean,renderCell:(cell:StructuredBlock)=>HTMLElement,documentId?:string,projectionSeed=null){
  const definition=block.table!,container=doc.createElement('div');
  container.className='structured-table';
  container.dataset.structuredTable=block.id;
  container.dataset.tableDocumentId=documentId||'';
  const toolbar=doc.createElement('div'),mark=doc.createElement('button');
  toolbar.className='structured-table-actions';
  mark.className='btn';mark.type='button';mark.dataset.tableMark='';
  mark.textContent=T('تحديد الخلايا','Mark cells');mark.setAttribute('aria-pressed','false');
  toolbar.append(mark,contentPaneTrigger(doc,editable?T('إجراءات الجدول','Table actions'):T('عرض الجدول والبحث','Table view and find'),'table'));
  container.append(toolbar);

  const viewport=doc.createElement('div'),table=doc.createElement('table');
  viewport.className='structured-table-viewport';viewport.tabIndex=0;
  viewport.setAttribute('role','region');viewport.setAttribute('aria-label',definition.caption||T('جدول المستند','Document table'));
  table.setAttribute('role','grid');table.setAttribute('aria-multiselectable','true');table.setAttribute('aria-readonly',String(!editable));
  const colgroup=doc.createElement('colgroup');
  applyTableColumnLayout(table,definition.columns);
  viewport.dataset.tableColumnLayout=JSON.stringify(definition.columns.map(column=>[column.id,column.size??null]));
  const columnIndex=new Map(definition.columns.map((column,index)=>[column.id,index]));
  const rowIndex=new Map(definition.rows.map((row,index)=>[row.id,index]));
  const columnSpans=definition.merges.filter(merge=>merge.columnIds.length>1).map(merge=>({columns:[columnIndex.get(merge.columnIds[0])!,columnIndex.get(merge.columnIds.at(-1)!)!] as const,rows:[rowIndex.get(merge.rowIds[0])!,rowIndex.get(merge.rowIds.at(-1)!)!] as const}));
  const columnWindow=definition.columns.length>=80?mountTableColumnWindow(viewport,table,colgroup,definition.columns,columnSpans,projectionSeed):null;
  if(!columnWindow)for(const column of definition.columns){
    const col=doc.createElement('col');col.dataset.tableColumn=column.id;
    if(column.size!==undefined)col.style.width=column.size+'px';
    colgroup.append(col);
  }
  table.append(colgroup);
  if(definition.caption){const caption=doc.createElement('caption');caption.textContent=definition.caption;table.prepend(caption);}
  const body=doc.createElement('tbody'),grid=createTableGrid(block),appearanceFor=resolveTableAppearance(block,doc);
  const headerScope='table-header-'+crypto.randomUUID()+'-';
  const headerId=(key:string)=>headerScope+encodeURIComponent(key);
  const rowCount=definition.rows.length;
  const frozen=definition.freezeHeaders?definition.rows.findIndex(row=>definition.headerRows?.includes(row.id)):-1;
  const renderRow=(index:number)=>{
    const rowDefinition=definition.rows[index],header=definition.headerRows?.includes(rowDefinition.id);
    const tr=doc.createElement('tr');tr.dataset.tableRow=rowDefinition.id;
    if(rowDefinition.size!==undefined)tr.style.height=rowDefinition.size+'px';
    const renderCellAt=(cell:NonNullable<ReturnType<typeof grid>>)=>{
      const address=cell.primary.cell!,semantic=address.semantics;
      const isHeader=semantic?.header===true||header;
      const td=doc.createElement(isHeader?'th':'td');
      td.dataset.tableCell=cell.primary.id;td.dataset.tableRowAddress=address.rowId;td.dataset.tableColumnAddress=address.columnId;
      td.rowSpan=cell.rowSpan;td.colSpan=cell.columnSpan;td.tabIndex=-1;
      td.setAttribute('role',isHeader?semantic?.scope?.startsWith('row')?'rowheader':'columnheader':'gridcell');
      if(semantic?.scope)td.setAttribute('scope',semantic.scope);
      if(semantic?.key)td.id=headerId(semantic.key);
      if(semantic?.headers?.length)td.setAttribute('headers',semantic.headers.map(headerId).join(' '));
      if(semantic?.direction)td.dir=semantic.direction;
      td.setAttribute('aria-selected','false');
      const style=appearanceFor(cell.primary);
      if(style?.fill)td.style.backgroundColor=style.fill;
      if(style?.align)td.style.textAlign=style.align;
      if(style?.vertical)td.style.verticalAlign=style.vertical;
      if(style?.wrap===false)td.dataset.tableWrap='false';
      if(style.padding!==undefined)td.style.padding=style.padding+'px';
      for(const [edge,border] of Object.entries(style.borders||{}))td.style.setProperty('border-'+edge,border.width+'px '+border.pattern+' '+border.color);
      if(index===frozen)td.dataset.tableFrozenHeader='';
      const filled=cell.contents.filter(hasTableCellContent);
      const shown=filled.length?filled:editable?[cell.primary]:[];
      const omitted=cell.contents.filter(entry=>!shown.includes(entry));
      if(omitted.length)td.dataset.tableCoveredCells=omitted.map(entry=>encodeURIComponent(entry.id)).join(' ');
      for(const entry of shown){
        const content=renderCell(entry);content.classList.add('structured-table-cell-scope');content.dataset.tableCellScope=entry.id;
        td.append(content);
      }
      if(editable){
        for(const [axis,id] of [['rows',address.rowId],['columns',address.columnId]]){
          if(axis==='rows'&&cell.rowSpan>1||axis==='columns'&&cell.columnSpan>1)continue;
          const handle=doc.createElement('button');
          handle.type='button';handle.tabIndex=-1;handle.className='structured-table-resize';handle.dataset.tableResize=axis;handle.dataset.tableResizeId=id;
          const label=axis==='rows'?T('تغيير ارتفاع الصف','Resize row'):T('تغيير عرض العمود','Resize column');
          handle.setAttribute('aria-label',label);handle.title=label;
          td.append(handle);
        }
      }
      return td;
    };
    const renderColumn=(position:number)=>{const anchor=grid(index,position);return anchor&&renderCellAt(anchor);};
    if(columnWindow)columnWindow.register(tr,renderColumn,index);
    else for(let column=0;column<definition.columns.length;column++){const cell=renderColumn(column);if(cell)tr.append(cell);}
    return tr;
  };
  container.dataset.tableDensity=tableViewDensity(doc,documentId,block.id);
  viewport.append(table);container.append(viewport);
  if(rowCount>=120){
    table.append(body);
    const rowSpans=definition.merges.filter(merge=>merge.rowIds.length>1).map(merge=>[rowIndex.get(merge.rowIds[0])!,rowIndex.get(merge.rowIds.at(-1)!)!] as const);
    mountTableRowWindow(viewport,body,{
      rowCount,columnCount:definition.columns.length,initialHeights:definition.rows.map(row=>row.size??44),renderRow,pinnedRows:frozen<0?[]:[frozen],rowSpans,rowIndex,onRowsChanged:()=>columnWindow?.syncRows()
    },projectionSeed);
  }else{
    let previous='',section:HTMLTableSectionElement;
    for(let index=0;index<rowCount;index++){
      const group=definition.rows[index].section,identity=group?group.kind+':'+group.ordinal:'body';
      if(previous!==identity){
        section=doc.createElement(group?.kind==='head'?'thead':group?.kind==='foot'?'tfoot':'tbody');
        table.append(section);previous=identity;
      }
      section.append(renderRow(index));
    }
    columnWindow?.syncRows();
  }
  return container;
}

interface SelectedCells {anchor:string;active:string;ids:Set<string>;kind?:'contents'|'cell'|'range'|'set'|'row'|'column'|'table'}
function tableSelectionGeometry(block:StructuredBlock){
  const model=block.table!,rows=new Map(model.rows.map((item,index)=>[item.id,index]));
  const columns=new Map(model.columns.map((item,index)=>[item.id,index]));
  const cells=new Map(block.children!.map(item=>[item.id,item]));
  const position=(id:string)=>{const address=cells.get(id)?.cell;return address?{row:rows.get(address.rowId)!,column:columns.get(address.columnId)!}:null;};
  const occupied=new Array<string>(rows.size*columns.size);
  for(const id of cells.keys()){const {row,column}=position(id)!;occupied[row*columns.size+column]=id;}
  const spans=model.merges.map(merge=>{const top=rows.get(merge.rowIds[0])!,left=columns.get(merge.columnIds[0])!;
    return {top,left,bottom:top+merge.rowIds.length-1,right:left+merge.columnIds.length-1};});
  const range=(from:string,to:string)=>{
    const first=position(from),last=position(to);
    if(!first||!last)return [];
    let top=Math.min(first.row,last.row),bottom=Math.max(first.row,last.row);
    let left=Math.min(first.column,last.column),right=Math.max(first.column,last.column),changed=true;
    while(changed){
      changed=false;
      for(const span of spans){
        if(span.top>bottom||span.bottom<top||span.left>right||span.right<left)continue;
        if(span.top<top||span.bottom>bottom||span.left<left||span.right>right){
          top=Math.min(top,span.top);bottom=Math.max(bottom,span.bottom);left=Math.min(left,span.left);right=Math.max(right,span.right);changed=true;
        }
      }
    }
    const ids:string[]=[];
    for(let row=top;row<=bottom;row++)for(let column=left;column<=right;column++)ids.push(occupied[row*columns.size+column]);
    return ids;
  };
  const footprint=(ids:Iterable<string>)=>{
    let top=Infinity,left=Infinity,bottom=-1,right=-1,count=0;
    for(const id of ids){const point=position(id);if(!point)return null;count++;top=Math.min(top,point.row);bottom=Math.max(bottom,point.row);left=Math.min(left,point.column);right=Math.max(right,point.column);}
    if(!count||count!==(bottom-top+1)*(right-left+1))return null;
    const overlaps=spans.filter(span=>span.top<=bottom&&span.bottom>=top&&span.left<=right&&span.right>=left);
    return {top,bottom,left,right,merged:overlaps.length>0,partialMerge:overlaps.some(span=>span.top<top||span.bottom>bottom||span.left<left||span.right>right)};
  };
  return {cells,position,range,footprint,at:(row:number,column:number)=>occupied[row*columns.size+column]};
}
type StructuredTableBinding={
  cellClipboard?:any;clipboardFence?:(pinRevision?:boolean)=>()=>boolean;projectCells?:(id:string,ids:string[],cut?:boolean)=>any;selectContent?:(ids:string[])=>void;contentSelectionMatches?:(ids:string[])=>boolean;signal:AbortSignal;lookup:(id:string)=>StructuredBlock|undefined;path:(id:string)=>StructuredBlock[];revealToggle?:(block:StructuredBlock)=>boolean;edit:(id:string,change:TableEdit)=>void;isEditable:()=>boolean;status:(code:string)=>void;openPane?:OpenContentPane
};
export function bindStructuredTables(root:HTMLElement,{signal,lookup,path,revealToggle,edit,isEditable,status,openPane,projectCells,clipboardFence,selectContent,contentSelectionMatches,cellClipboard}:StructuredTableBinding){
  let startMarkedGutter=null;
  const selections=new Map<string,SelectedCells>(),marking=new Set<string>();
  const selectionGeometries=new WeakMap<StructuredBlock,ReturnType<typeof tableSelectionGeometry>>();
  const geometry=(block:StructuredBlock)=>{let value=selectionGeometries.get(block);if(!value){value=tableSelectionGeometry(block);selectionGeometries.set(block,value);}return value;};
  let transfer:{table:StructuredBlock;ids:string[];operation:'move'|'copy'|'swap';message:HTMLOutputElement}|null=null;
  const cancelTransfer=()=>{transfer?.message.remove();transfer=null;};
  signal.addEventListener('abort',cancelTransfer,{once:true});
  const domCell=findRenderedTableCell;
  const paint=(container:HTMLElement)=>{const id=container.dataset.structuredTable!,state=selections.get(id);
    container.dataset.tableMarking=String(marking.has(id));
    for(const element of container.querySelectorAll<HTMLElement>('[data-table-cell]')){
      if(element.closest('[data-structured-table]')!==container)continue;
      element.setAttribute('aria-selected',String(state?.ids.has(element.dataset.tableCell!)===true));
      const active=state?.active;
      const containsActive=!!active&&(element.dataset.tableCell===active||element.dataset.tableCoveredCells?.split(' ').includes(encodeURIComponent(active))||Array.from(element.querySelectorAll<HTMLElement>(':scope > [data-table-cell-scope]')).some(scope=>scope.dataset.tableCellScope===active));
      for(const handle of element.querySelectorAll<HTMLButtonElement>(':scope > [data-table-resize]'))handle.tabIndex=containsActive?0:-1;
    }
  };
  let cellSelectionFrame=0,cellMarqueeActive=false,cellSelectionPane:null|{container:HTMLElement;state:SelectedCells;close:(restore?:boolean)=>void}=null;
  const closeCellSelectionPane=()=>{const pane=cellSelectionPane;cellSelectionPane=null;pane?.close(false);};
  const scheduleCellSelectionPane=(container:HTMLElement)=>{
    cancelAnimationFrame(cellSelectionFrame);
    const state=selections.get(container.dataset.structuredTable!);
    if(!state?.ids.size){if(cellSelectionPane?.container===container)closeCellSelectionPane();return;}
    if(cellMarqueeActive)return;
    cellSelectionFrame=requestAnimationFrame(()=>{
      if(signal.aborted||!container.isConnected||!root.contains(container)||selections.get(container.dataset.structuredTable!)!==state||!root.contains(root.ownerDocument.activeElement))return;
      if(cellSelectionPane?.container===container&&cellSelectionPane.state===state)return;
      showCellSelectionPane(container,state);
    });
  };
  signal.addEventListener('abort',()=>{cancelAnimationFrame(cellSelectionFrame);closeCellSelectionPane();},{once:true});
  const projectSelection=(container:HTMLElement)=>{
    paint(container);container.dispatchEvent(new Event('structured-table-marked-changed'));scheduleCellSelectionPane(container);
  };
  const focused=(block:StructuredBlock):StructuredBlock|undefined=>{
    const state=selections.get(block.id);
    return block.children?.find(item=>item.id===state?.active);
  };
  const select=(container:HTMLElement,block:StructuredBlock,id:string,{range=false,add=false,subtract=false,base=selections.get(block.id)}: {range?:boolean;add?:boolean;subtract?:boolean;base?:SelectedCells|null}={})=>{
    const model=geometry(block);
    if(!model.cells.has(id))return;
    const anchor=range&&base&&model.cells.has(base.anchor)?base.anchor:id;
    const covered=model.range(anchor,id),ids=new Set<string>(add||subtract?base?.ids:undefined);
    const remove=subtract||add&&!range&&covered.every(cell=>ids.has(cell));
    for(const cell of covered){if(remove)ids.delete(cell);else ids.add(cell);}
    root.ownerDocument.getSelection()?.removeAllRanges();selections.set(block.id,{ids,anchor,active:id,kind:add||subtract?'set':range?'range':'cell'});projectSelection(container);
  };

  const locate=(target:Element)=>{
    const container=target.closest<HTMLElement>('[data-structured-table]');
    const block=container&&lookup(container.dataset.structuredTable!);
    return block?.type==='table'&&container?{container,block}:null;
  };
  const clearOtherTableSelections=(except=null)=>{
    for(const tableId of new Set([...selections.keys(),...marking])){
      if(tableId===except)continue;
      selections.delete(tableId);marking.delete(tableId);
      const container=root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(tableId)+'"]');
      if(container){container.querySelector(':scope > .structured-table-actions > [data-table-mark]')?.setAttribute('aria-pressed','false');projectSelection(container);}
    }
  };
  root.addEventListener('structured-clear-table-selections',()=>clearOtherTableSelections(),{signal});
  root.addEventListener('pointerdown',event=>{
    if(event.button!==0||!(event.target instanceof Element))return;
    const target=event.target,located=locate(target);
    if(located&&startTableMarquee(event,located))return;
    if(!located&&startMarkedGutter?.(event))return;
    if(located||!target.closest('button,input,select,textarea,a,summary,[role=button]')||target.closest('[data-block-handle]'))clearOtherTableSelections(located?.block.id??null);
  },{signal,capture:true});
  root.addEventListener('focusin',event=>{
    if(!(event.target instanceof Element))return;const target=event.target,located=locate(target);
    if(located||target.closest('[contenteditable=true][data-structured-editable],[contenteditable=true][data-editable-block]'))clearOtherTableSelections(located?.block.id??null);
  },{signal,capture:true});
  root.addEventListener('structured-table-window-changed',event=>{
    const host=(event.target as Element).closest<HTMLElement>('[data-structured-table]');
    if(host)paint(host);
  },{signal});
  root.addEventListener('structured-table-marked-query',event=>{
    const host=(event.target as Element).closest<HTMLElement>('[data-structured-table]');
    if(host){const state=selections.get(host.dataset.structuredTable!);Object.assign((event as CustomEvent).detail,{ids:state?.ids||new Set(),anchor:state?.anchor,active:state?.active,kind:state?.kind});}
  },{signal});
  const enterCellContent=(target:Element)=>{
    const editable=target.closest('[contenteditable="true"],[data-structured-editable="true"]'),located=editable&&locate(editable),scope=editable?.closest('[data-table-cell-scope]'),cell=editable?.closest('[data-table-cell]');
    if(!located||!cell||cell.closest('[data-structured-table]')!==located.container)return;
    const id=scope?.closest('[data-structured-table]')===located.container?scope.getAttribute('data-table-cell-scope'):cell.getAttribute('data-table-cell');
    if(!id||!located.block.children?.some(item=>item.id===id))return;
    const previous=selections.get(located.block.id);if(!previous?.ids.size&&!marking.has(located.block.id)&&previous?.active===id&&previous.kind!=='contents')return;
    if(previous?.kind==='contents')selectContent?.([]);cancelTransfer();marking.delete(located.block.id);selections.set(located.block.id,{anchor:id,active:id,ids:new Set()});located.container.querySelector(':scope > .structured-table-actions > [data-table-mark]')?.setAttribute('aria-pressed','false');projectSelection(located.container);
  };
  root.addEventListener('pointerdown',event=>{if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;const target=event.target instanceof Element?event.target:null,located=target&&locate(target),cell=target?.closest('[data-table-cell]');if(located&&marking.has(located.block.id)&&cell?.closest('[data-structured-table]')===located.container&&!target.closest('button,input,select,textarea,a,summary,[data-block-handle],[data-table-resize]'))return;if(target)enterCellContent(target);},{signal,capture:true});
  root.addEventListener('beforeinput',event=>enterCellContent(event.target as Element),{signal,capture:true});
  root.addEventListener('compositionstart',event=>enterCellContent(event.target as Element),{signal,capture:true});
  // A secondary pointer opens actions for the marked cells; it is not an edit gesture.
  let secondaryTarget=null;
  root.addEventListener('pointerdown',event=>{
    secondaryTarget=null;if(event.button!==2)return;
    const target=event.target instanceof Element?event.target:null,located=target&&locate(target);
    if(!located||!selections.get(located.block.id)?.ids.size||target.closest('a,button,input,select,textarea,[data-table-resize]'))return;
    secondaryTarget=located.container;event.preventDefault();
  },{signal,capture:true});
  root.addEventListener('mousedown',event=>{if(event.button===2&&secondaryTarget?.contains(event.target))event.preventDefault();},{signal,capture:true});
  root.addEventListener('pointercancel',()=>{secondaryTarget=null;},{signal,capture:true});
  root.addEventListener('contextmenu',()=>{queueMicrotask(()=>{secondaryTarget=null;});},{signal,capture:true});
  root.addEventListener('focusin',event=>{
    if(secondaryTarget?.contains(event.target))return;
    enterCellContent(event.target as Element);
    const target=event.target as Element,located=locate(target),scope=target.closest<HTMLElement>('[data-table-cell-scope]'),cell=target.closest<HTMLElement>('[data-table-cell]');
    if(!located||!cell||cell.closest('[data-structured-table]')!==located.container)return;
    const previous=selections.get(located.block.id),sameMerged=target===cell&&previous?.active&&domCell(located.container,previous.active)===cell;const id=sameMerged?previous.active:scope?.closest('[data-structured-table]')===located.container?scope.dataset.tableCellScope!:cell.dataset.tableCell!;
    if(!located.block.children?.some(item=>item.id===id))return;
    const state=selections.get(located.block.id);
    if(state){if(state.active!==id)selections.set(located.block.id,{...state,active:id});}
    else selections.set(located.block.id,{anchor:id,active:id,ids:new Set()});
    paint(located.container);
  },{signal});
  // The table selection owner is authoritative even when focus is temporarily
  // held by a command surface or the editor root rather than a rendered cell.
  let tableClipboardGesture=0,tablePasteTail=Promise.resolve();
  const captureMarkedClipboard=(origin=null)=>{
    const located=origin instanceof Element?locate(origin):null;
    // An explicitly focused non-table block is not the marked table target.
    if(!located&&origin instanceof Element&&origin!==root&&origin.closest('[data-structured-block-id]'))return null;
    const candidates=[...selections.entries()].filter(([id,state])=>state.ids.size&&(!located||located.block.id===id));
    if(!candidates.length)return null;
    if(candidates.length!==1)return {available:false,current:()=>false};
    const [tableId,state]=candidates[0],block=lookup(tableId),container=root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(tableId)+'"]'),ids=[...state.ids],fence=clipboardFence?.()||(()=>true),activationFence=clipboardFence?.(false)||(()=>true);
    const current=()=>!!projectCells&&!signal.aborted&&root.isConnected&&!!container?.isConnected&&root.contains(container)&&!root.closest('[hidden],[inert]')&&block?.type==='table'&&lookup(tableId)===block&&selections.get(tableId)===state&&ids.length===state.ids.size&&ids.every(id=>state.ids.has(id)&&geometry(block).cells.has(id))&&fence();
    const transfer=async(kind,{event=null,guard=()=>root.contains(root.ownerDocument.activeElement)||root.ownerDocument.activeElement===root.ownerDocument.body}={})=>{
      const gesture=++tableClipboardGesture,cut=kind==='cut';let prepared=null;
      const valid=()=>gesture===tableClipboardGesture&&current()&&guard()&&(!cut||isEditable());
      const fail=error=>{const code=String(error?.code||error?.message||error);if(gesture===tableClipboardGesture){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=code;status(code);}return {ok:false,code};};
      try{
        if(!valid())throw Error('TABLE_CLIPBOARD_TARGET_CHANGED');
        const projection=projectCells(tableId,ids,cut);
        if(cut){assertStructuredImageCutProjection(projection);if(!projection.html||!projection.customData||!projection.customMime)throw Error('TABLE_CUT_REQUIRES_PORTABLE_CLIPBOARD');if(!cellClipboard)throw Error('TABLE_CUT_OWNER_UNAVAILABLE');prepared=cellClipboard.owner.prepareCellCut(projection);}
        root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardError;
        let receipt;
        if(event&&!cut&&!(projection.html&&projection.customData)){
          event.clipboardData.setData('text/plain',projection.plain);if(projection.html)event.clipboardData.setData('text/html',projection.html);if(projection.markdown)try{event.clipboardData.setData('text/markdown',projection.markdown)}catch{}
          receipt={ok:true,mode:projection.html?'formatted':'plain',types:[...event.clipboardData.types]};
        }else receipt=await writeSystemClipboard(prepared||projection);
        if(receipt?.ok!==true||receipt.mode==='plain-fallback')throw Error('TABLE_CLIPBOARD_UNCONFIRMED');
        if(cut){
          if(!hasStructuredNativeCustody(prepared,receipt)||!receipt.types.includes('text/html'))throw Error('TABLE_NATIVE_CLIPBOARD_UNCONFIRMED');
          if(!valid())throw Error('TABLE_CUT_TARGET_CHANGED');
          const active=root.ownerDocument.activeElement,cutViewport=attemptClipboardPresentation(root,()=>captureEditorRenderViewport(root,active)),epoch=cutViewport?.intentEpoch??viewportIntentEpoch(root.ownerDocument);
          await cellClipboard.owner.completeCellCut(prepared,receipt,{mode:'edit',current:valid});
          settleClipboardPresentation(root,()=>{
            const retainFocus=viewportIntentEpoch(root.ownerDocument)===epoch&&activationFence()&&(active===root.ownerDocument.activeElement||root.ownerDocument.activeElement===root.ownerDocument.body)&&root.contains(active);
            cellClipboard.changed(tableId);
            if(retainFocus){const updated=root.querySelector('[data-structured-table="'+CSS.escape(tableId)+'"]'),fresh=lookup(tableId);if(updated&&fresh){
              selections.set(tableId,{ids:new Set(ids),anchor:state.anchor,active:state.active,kind:state.kind});projectSelection(updated);
              const pos=geometry(fresh).position(state.active),viewport=updated.querySelector(':scope > .structured-table-viewport');
              if(pos&&!domCell(updated,state.active)){viewport?.dispatchEvent(new CustomEvent('structured-table-reveal-row',{detail:{index:pos.row}}));viewport?.dispatchEvent(new CustomEvent('structured-table-reveal-column',{detail:{index:pos.column}}));}
              const focus=domCell(updated,state.active);focus?.focus({preventScroll:true});if(focus){const contentId=fresh.children?.find(cell=>cell.id===state.active)?.children?.[0]?.id,content=contentId&&focus.querySelector('[data-structured-block-id="'+CSS.escape(contentId)+'"]');return cutViewport?settleEditorBlockPasteViewport(cutViewport,content||focus):false;}
            }}
            return retainFocus?false:'superseded';
          });
        }
        if(gesture===tableClipboardGesture)root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';
        return {ok:true,owner:'StructuredClipboardTrustOwner',transport:receipt,tableId,cellIds:ids};
      }catch(error){if(prepared)cellClipboard.owner.abandonCellCut(prepared);return fail(error);}
    };
    const paste=async(input:DataTransfer|Promise<DataTransfer>,{event=null,gap=null,guard=()=>root.contains(root.ownerDocument.activeElement)||root.ownerDocument.activeElement===root.ownerDocument.body}={})=>{
      const gesture=++tableClipboardGesture,admitted=current()&&guard()&&isEditable(),mode=event?structuredPasteMode(event):'source',cameraEpoch=viewportIntentEpoch(root.ownerDocument);
      // A native DataTransfer is only readable within its event dispatch.
      const snapshot=event?(()=>{const data=new DataTransfer();for(const type of (input as DataTransfer).types||[]){if(type!=='Files')data.setData(type,(input as DataTransfer).getData(type));}for(const file of (input as DataTransfer).files||[])data.items.add(file);return data;})():input;
      const dataTask=Promise.resolve(snapshot);void dataTask.catch(()=>undefined);
      // Retain actual document activation and stable destination IDs, not the
      // working revision or the selection object changed by an earlier paste.
      const valid=()=>{const table=lookup(tableId);return admitted&&!signal.aborted&&root.isConnected&&!root.closest('[hidden],[inert]')&&activationFence()&&isEditable()&&table?.type==='table'&&(!gap||table===block&&selections.get(tableId)===state)&&ids.every(id=>geometry(table).cells.has(id));};
      const fail=error=>{const code=String(error?.code||error?.message||error);if(gesture===tableClipboardGesture){root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_FAILED';root.dataset.clipboardError=code;status(code);}if(event)settleStructuredPaste(event,{ok:false,code});return {ok:false,code};};
      const apply=async()=>{
        const activeAtApply=root.ownerDocument.activeElement,cellViewport=activeAtApply instanceof HTMLElement&&root.contains(activeAtApply)?captureEditorViewport(activeAtApply):null;
        try{
        if(!cellClipboard||!valid())throw Error('TABLE_PASTE_TARGET_CHANGED');
        const data=await dataTask;
        if(!valid())throw Error('TABLE_PASTE_TARGET_CHANGED');
        const doc=root.ownerDocument,intent=inspectStructuredClipboardIntent(data,doc),html=data.getData('text/html'),plain=data.getData('text/plain'),policy=cellClipboard.owner.richContentOwner.sanitizationPolicy;
        if(mode==='markdown'||mode==='plain'&&(intent.nativeMove||intent.markedMove))throw Error('STRUCTURED_MOVE_NATIVE_TARGET_REQUIRED');
        root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardError;
        let portable=intent.portable;
        if((intent.markedMove&&!intent.nativeMove)||(intent.markedCopy&&!intent.nativeCopy&&mode!=='plain'))portable=await recoverStructuredClipboardPortable(html,doc);
        if(!valid())throw Error('TABLE_PASTE_TARGET_CHANGED');
        // Ordinary native cell fragments take precedence. External table and
        // text ingress uses the existing structured import and trust owners.
        if(!portable||mode==='plain'){
          if(intent.markedMove||intent.nativeMove)throw Error('TABLE_NATIVE_FRAGMENT_REQUIRED');
          const sanitize=value=>cellClipboard.owner.richContentOwner.sanitizeInline(value).html,files=Array.from(data.files||[]).filter(isStructuredImageFile);
          let blocks=null;
          if(mode!=='plain'&&html){
            const resolveImage=/<img\b/i.test(html)?await resolvePortableClipboardImages(html,doc,files,{current:valid}):undefined;
            blocks=readStructuredHTML(html,doc,sanitize,{plainText:plain,resolveImage,explicit:true});
          }
          if(!blocks?.length&&mode!=='plain'&&files.length)blocks=await Promise.all(files.map(file=>loadStructuredImageFile(file,{current:valid})));
          if(!blocks?.length){
            const csv=data.getData('text/csv'),tsv=data.getData('text/tab-separated-values'),raw=csv||tsv||plain;
            if(!raw&&!Array.from(data.types||[]).includes('text/plain'))throw Error('EMPTY_CLIPBOARD_FRAGMENT');
            const values=csv?readDelimitedValues(csv,','):tsv||plain.includes('\t')?readDelimitedValues(tsv||plain,'\t'):[[normalizeStructuredClipboardText(plain)]];
            if(!values?.length||!values[0]?.length)throw Error('TABLE_PASTE_VALUES_INVALID');
            const source=createStructuredTable(crypto.randomUUID(),{rows:values.length,columns:values[0].length}),escape=value=>{const node=doc.createElement('span');node.textContent=value;return node.innerHTML.replace(/\n/g,'<br>');};
            values.forEach((row,r)=>row.forEach((value,c)=>{source.children[r*values[0].length+c].children[0].html=sanitize(escape(normalizeStructuredClipboardText(value)));}));
            blocks=[source];
          }
          if(blocks.length!==1||blocks[0].type!=='table'){
            const source=createStructuredTable(crypto.randomUUID(),{rows:1,columns:1});source.children[0].children=blocks;blocks=[source];
          }
          portable={kind:policy.portableKind,version:policy.portableVersion,blocks};
        }
        if(portable?.blocks?.length!==1||portable.blocks[0].type!=='table')throw Error('TABLE_NATIVE_FRAGMENT_REQUIRED');
        await confirmClipboardAssets(portable.blocks,{html,document:doc,current:valid});
        if(!valid())throw Error('TABLE_PASTE_TARGET_CHANGED');
        const pasteViewport=attemptClipboardPresentation(root,()=>captureEditorRenderViewport(root,doc.activeElement));
        const result=await cellClipboard.owner.pasteTableCells(portable,{tableId,cellIds:ids,...(gap?{gap}:{})},{mode:'edit',current:valid,reuseSettledMove:true});
        settleClipboardPresentation(root,()=>{
          const active=doc.activeElement,selection=selections.get(tableId),retainSelection=(!cellViewport||!editorViewportMoved(cellViewport))&&result.presentationCurrent!==false&&cameraEpoch===viewportIntentEpoch(doc)&&activationFence()&&root.isConnected&&!root.closest('[hidden],[inert]')&&(root.contains(active)||active===doc.body)&&selection?.ids.size===ids.length&&ids.every(id=>selection.ids.has(id));
          cellClipboard.changed(tableId);
          const updated=root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(tableId)+'"]'),fresh=lookup(tableId);
          if(retainSelection&&cameraEpoch===viewportIntentEpoch(doc)&&activationFence()&&updated&&fresh&&result.cellIds.length){
            const first=result.cellIds[0];selections.set(tableId,{ids:new Set(result.cellIds),anchor:first,active:first,kind:result.cellIds.length>1?'range':'cell'});projectSelection(updated);
            const pos=geometry(fresh).position(first),viewport=updated.querySelector(':scope > .structured-table-viewport'),realized=!!pos&&!domCell(updated,first);
            if(pos&&realized){viewport?.dispatchEvent(new CustomEvent('structured-table-reveal-row',{detail:{index:pos.row}}));viewport?.dispatchEvent(new CustomEvent('structured-table-reveal-column',{detail:{index:pos.column}}));}
            const focus=domCell(updated,first);focus?.focus({preventScroll:true});
            if(focus){
              const contentId=fresh.children?.find(cell=>cell.id===first)?.children?.[0]?.id;
              const inserted=contentId&&focus.querySelector<HTMLElement>('[data-structured-block-id="'+CSS.escape(contentId)+'"]');
              // Retain the structural cell selection, but reveal the actual
              // pasted content's leading edge instead of fitting the whole cell.
              return pasteViewport?settleEditorBlockPasteViewport(pasteViewport,inserted||focus,{realizedPort:realized?viewport:null}):false;
            }
          }
          return retainSelection?false:'superseded';
        });
        if(gesture===tableClipboardGesture)root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_EVENT_COMPLETED';if(event)settleStructuredPaste(event,result);return result;
      }catch(error){return fail(error);}};
      const work=tablePasteTail.catch(()=>undefined).then(apply);tablePasteTail=work.then(()=>undefined,()=>undefined);return work;
    };
    return {available:current(),tableId,ids,current,transfer,paste};
  };
  root.addEventListener('structured-table-clipboard-query',event=>{if(event.target===root&&event instanceof CustomEvent)event.detail.target=captureMarkedClipboard(event.detail.origin);},{signal});
  for(const kind of ['copy','cut'])root.addEventListener(kind,event=>{
    const e=event as ClipboardEvent,target=e.target as Element;
    if(!target||target.closest('input,textarea,select,[contenteditable="true"]'))return;
    const native=root.ownerDocument.getSelection();if(native&&!native.isCollapsed)return;
    const bound=captureMarkedClipboard(target);if(!bound)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!bound.available||!e.clipboardData){status('TABLE_CLIPBOARD_UNAVAILABLE');return;}
    const active=root.ownerDocument.activeElement;
    void bound.transfer(kind,{event:e,guard:()=>root.ownerDocument.activeElement===active});
  },{signal,capture:true});
  // On a structural cell selection, keep native C/X when present and use
  // the same exact cell owner if the browser has no native clipboard event.
  root.addEventListener('keydown',event=>{
    const command=structuralClipboardKey(event);if(command!=='copy'&&command!=='cut')return;
    const bound=captureMarkedClipboard(event.target);if(!bound?.available||command==='cut'&&!isEditable())return;
    const active=root.ownerDocument.activeElement;
    nativeClipboardKeyFallback(event,command,()=>root.ownerDocument.activeElement===active&&bound.current(),()=>{void bound.transfer(command,{guard:()=>root.ownerDocument.activeElement===active});});
  },{signal,capture:true});
  // On a focused noneditable table cell Chromium may not dispatch a
  // native paste event. Admit the real trusted shortcut via the same OS
  // read and typed selection owner, without stealing an inline input.
  root.addEventListener('keydown',event=>{
    const target=event.target as Element|null;
    if(!event.isTrusted||event.defaultPrevented||event.isComposing||event.repeat||!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.getModifierState?.('AltGraph')||!(event.code==='KeyV'||event.key.toLowerCase()==='v')||!target?.closest?.('[data-table-cell]')||target.closest('input,textarea,select,button,[contenteditable="true"]'))return;
    const native=root.ownerDocument.getSelection();if(native&&!native.isCollapsed)return;
    const bound=captureMarkedClipboard(target);if(!bound)return;
    event.preventDefault();event.stopImmediatePropagation();
    const active=root.ownerDocument.activeElement;
    if(!bound.available||!isEditable()){status('TABLE_PASTE_TARGET_CHANGED');return;}
    root.dataset.clipboardReceipt='SYSTEM_CLIPBOARD_PENDING';delete root.dataset.clipboardError;
    void bound.paste(readStructuredSystemPaste(root.ownerDocument),{guard:()=>root.ownerDocument.activeElement===active});
  },{signal,capture:true});
  root.addEventListener('paste',event=>{
    const target=event.target as Element|null;if(!target?.closest||target.closest('input,textarea,select,[contenteditable="true"]'))return;
    const native=root.ownerDocument.getSelection();if(native&&!native.isCollapsed)return;
    const bound=captureMarkedClipboard(target);if(!bound)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(!bound.available||!event.clipboardData){settleStructuredPaste(event,{ok:false,code:'TABLE_PASTE_TARGET_UNAVAILABLE'});status('TABLE_PASTE_TARGET_UNAVAILABLE');return;}
    const active=root.ownerDocument.activeElement;void bound.paste(event.clipboardData,{event,guard:()=>root.ownerDocument.activeElement===active});
  },{signal,capture:true});
  const run=(block:StructuredBlock,change:TableEdit)=>{
    try{edit(block.id,change);}
    catch(error){status(error.message);}
  };
  const doc=root.ownerDocument,indicator=createPointerDropIndicator(doc);
  let gap:{block:StructuredBlock;axis:'rows'|'columns';before:string|null;after:string|null}|null=null;
  let hideTimer:ReturnType<typeof setTimeout>|null=null;
  let plus:HTMLButtonElement|null=null;
  const hideGap=()=>{
    if(hideTimer)clearTimeout(hideTimer);
    hideTimer=null;gap=null;indicator.hide();plus?.remove();plus=null;
  };
  const deferHide=()=>{if(!hideTimer)hideTimer=setTimeout(hideGap,180);};
  signal.addEventListener('abort',hideGap,{once:true});
  doc.addEventListener('scroll',hideGap,{capture:true,signal});
  doc.defaultView?.addEventListener('resize',hideGap,{signal});
  doc.defaultView?.addEventListener('blur',hideGap,{signal});
  root.addEventListener('pointerleave',deferHide,{signal});
  root.addEventListener('pointermove',event=>{
    if(event.buttons||event.shiftKey||event.ctrlKey||event.metaKey||event.altKey||event.pointerType==='touch'||!isEditable()||!root.isConnected){hideGap();return;}
    const target=event.target as HTMLElement,located=locate(target);
    const cell=target.closest<HTMLElement>('[data-table-cell]');
    if(!cell||!located||cell.closest('[data-structured-table]')!==located.container||marking.has(located.block.id)){deferHide();return;}
    const {container,block}=located,viewport=cell.closest<HTMLElement>('.structured-table-viewport')!;
    const table=cell.closest('table')!,box=cell.getBoundingClientRect(),limit=viewport.getBoundingClientRect(),tableBox=table.getBoundingClientRect();
    const rtl=getComputedStyle(table).direction==='rtl',inlineStart=rtl?Math.min(limit.right,tableBox.right):Math.max(limit.left,tableBox.left);
    const endRow=event.clientY>(box.top+box.bottom)/2,rowEdge=endRow?box.bottom:box.top;
    const endColumn=rtl?event.clientX<(box.left+box.right)/2:event.clientX>(box.left+box.right)/2;
    const columnEdge=rtl===endColumn?box.left:box.right;
    const top=Math.max(limit.top,tableBox.top),bottom=Math.min(limit.bottom,tableBox.bottom);
    const nearRow=Math.abs(event.clientX-inlineStart)<=11&&Math.abs(event.clientY-rowEdge)<=6&&cell.getAttribute('rowspan')==='1';
    const nearColumn=event.clientY>=top&&event.clientY-top<=10&&Math.abs(event.clientX-columnEdge)<=7&&cell.getAttribute('colspan')==='1';
    if(!nearRow&&!nearColumn){deferHide();return;}
    if(hideTimer)clearTimeout(hideTimer);
    hideTimer=null;
    const axis=nearRow?'rows':'columns',model=block.table![axis];
    const id=nearRow?cell.dataset.tableRowAddress:cell.dataset.tableColumnAddress;
    const position=model.findIndex(item=>item.id===id);
    if(position<0){hideGap();return;}
    const index=position+Number(nearRow?endRow:endColumn);
    gap={block,axis,before:model[index]?.id??null,after:model[index-1]?.id??null};
    const label=nearRow?T('إدراج صف في هذا الموضع','Insert row at this gap'):T('إدراج عمود في هذا الموضع','Insert column at this gap');
    const x=nearRow?inlineStart:columnEdge,y=nearRow?rowEdge:top;
    const shown=indicator.show({element:table,label,orientation:nearRow?'horizontal':'vertical',
      rect:nearRow?{left:tableBox.left,top:y,width:tableBox.width,height:0}:{left:x,top,width:2,bottom},placement:'before'});
    if(!shown){hideGap();return;}
    if(!plus){
      plus=doc.createElement('button');plus.type='button';plus.className='btn structured-table-gap-trigger';plus.textContent='+';
      plus.dataset.tableGapTrigger='';
      plus.onpointerenter=()=>{if(hideTimer)clearTimeout(hideTimer);hideTimer=null;};
      plus.onpointerleave=deferHide;
      plus.onpointerdown=event=>event.preventDefault();
      plus.onclick=()=>{
        const pinned=gap,current=pinned&&lookup(pinned.block.id);
        hideGap();
        if(!pinned||current!==pinned.block||!isEditable()){status('TABLE_GAP_STALE');return;}
        const order=current.table![pinned.axis],at=pinned.before?order.findIndex(item=>item.id===pinned.before):order.length;
        if(at<0||(order[at-1]?.id??null)!==pinned.after){status('TABLE_GAP_STALE');return;}
        run(current,{type:'insert',axis:pinned.axis,index:at});
        const updated=lookup(current.id),key=pinned.axis==='rows'?'rowId':'columnId',axisId=updated?.table?.[pinned.axis][at]?.id;
        if(!axisId||order.some(item=>item.id===axisId))return;
        const cameraEpoch=viewportIntentEpoch(doc);
        requestAnimationFrame(()=>{
          if(signal.aborted||!root.isConnected||viewportIntentEpoch(doc)!==cameraEpoch)return;
          const table=root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(current.id)+'"]');
          if(!table)return;
          if(pinned.axis==='rows')table.querySelector(':scope > .structured-table-viewport')?.dispatchEvent(new CustomEvent('structured-table-reveal-row',{detail:{index:at}}));
          const id=updated.children?.find(item=>item.cell?.[key]===axisId)?.id;
          const target=id&&domCell(table,id);
          if(target){target.focus({preventScroll:true});revealViewportTarget(target,{scope:root});}
        });
      };
      doc.body.append(plus);
    }
    plus.setAttribute('aria-label',label);plus.title=label;
    plus.style.left=Math.max(16,Math.min(doc.defaultView.innerWidth-16,x+(nearRow?(rtl?16:-16):0)))+'px';
    plus.style.top=Math.max(16,Math.min(doc.defaultView.innerHeight-16,y+(nearColumn?-16:0)))+'px';
  },{signal});
  // The contextual clipboard command and its preview consume the same
  // logical gap address. Neither route uses a pixel coordinate to mutate.
  const clipboardGapIndicator=createPointerDropIndicator(doc);
  const hideClipboardGap=()=>clipboardGapIndicator.hide();
  signal.addEventListener('abort',hideClipboardGap,{once:true});
  const resolveClipboardGap=(container,block,command)=>{
    if(!/^paste-(row|column)-(before|after)$/.test(command)||lookup(block.id)!==block||!isEditable())return null;
    const selected=selections.get(block.id);if(selected?.ids.size!==1)return null;
    const id=[...selected.ids][0],pos=geometry(block).position(id),cell=domCell(container,id);if(!pos||!cell)return null;
    const axis=command.startsWith('paste-row-')?'rows':'columns',after=command.endsWith('-after');
    return {axis,index:(axis==='rows'?pos.row:pos.column)+Number(after),after,cell};
  };
  const previewClipboardGap=(container,block,command)=>{
    hideClipboardGap();const slot=resolveClipboardGap(container,block,command);if(!slot)return false;
    hideGap();const r=slot.cell.getBoundingClientRect(),horizontal=slot.axis==='rows',rtl=getComputedStyle(container).direction==='rtl',x=(rtl===slot.after?r.left:r.right);
    return clipboardGapIndicator.show({element:slot.cell,rect:horizontal?{left:r.left,top:slot.after?r.bottom:r.top,width:r.width,height:0}:{left:Math.max(r.left,Math.min(r.right-2,x-1)),top:r.top,width:2,height:r.height},placement:'before',orientation:horizontal?'horizontal':'vertical',label:T('موضع نقل أو إدراج الخلايا','Cell transfer insertion gap')});
  };
  const handleAction=(container:HTMLElement,block:StructuredBlock,command:string)=>{
    if(command==='paste-selection'||/^paste-(row|column)-(before|after)$/.test(command)){
      const bound=captureMarkedClipboard(container);if(!bound?.available||!isEditable()){status('TABLE_PASTE_TARGET_UNAVAILABLE');return;}
      let gap=null;
      if(command!=='paste-selection'){
        const slot=resolveClipboardGap(container,block,command);
        if(!slot){status('TABLE_PASTE_GAP_REQUIRES_SINGLE_ANCHOR');return;}
        gap={axis:slot.axis,index:slot.index};
      }
      void readStructuredSystemPaste(root.ownerDocument).then(data=>bound.paste(data,{gap})).catch(error=>status(error.message));return;
    }
    if(command==='copy-selection'||command==='cut-selection'){
      const bound=captureMarkedClipboard(container);if(!bound?.available){status('TABLE_CLIPBOARD_REQUIRES_SELECTION');return;}
      if(command==='cut-selection'&&!isEditable()){status('READ_ONLY');return;}
      void bound.transfer(command==='cut-selection'?'cut':'copy');return;
    }
    if(command==='export-csv'){
      const selected=selections.get(block.id)?.ids;
      if(!selected?.size){status('TABLE_EXPORT_REQUIRES_SELECTION');return;}
      try{
        const csv=formatDelimitedTable(block,',',doc,selected,{calculated:true});
        downloadLocalFile(doc,new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}),'cep-table-selection.csv');
      }catch(error){status(error.message);}
      return;
    }
    if(command==='copy-tsv'||command==='copy-csv'){
      if(!navigator.clipboard?.writeText){status('TABLE_CLIPBOARD_UNAVAILABLE');return;}
      void Promise.resolve().then(()=>navigator.clipboard.writeText(formatDelimitedTable(block,command==='copy-csv'?',':'\t',root.ownerDocument,selections.get(block.id)?.ids))).catch(error=>status(error.message));
      return;
    }
    if(command==='transpose')return run(block,{type:'transpose'});
    if(command==='select-all'){
      const active=focused(block)||block.children?.[0];if(!active)return;
      selections.set(block.id,{ids:new Set(block.children!.map(item=>item.id)),anchor:active.id,active:active.id,kind:'table'});projectSelection(container);return;
    }
    if(command==='mark'){
      if(marking.has(block.id))marking.delete(block.id);
      else marking.add(block.id);
      paint(container);
      container.querySelector(':scope > .structured-table-actions > [data-table-mark]')?.setAttribute('aria-pressed',String(marking.has(block.id)));
      return;
    }
    const active=focused(block);
    if(!active)return;
    const {rowId,columnId}=active.cell!,model=block.table!,selected=selections.get(block.id);
    const grid=geometry(block);
    const ids=[...(selected?.ids?.size?selected.ids:grid.range(active.id,active.id))];
    if(command==='duplicate-cell'){
      let safeColumns=false;
      try{edit(block.id,{type:'duplicateCell',cells:ids});}catch(error){
        if(error.message!=='TABLE_DUPLICATE_REQUIRES_SAFE_PLACEMENT'){status(error.message);return;}
        if(!doc.defaultView?.confirm(T('يتداخل الموضع المجاور مع دمج موجود. هل تضيف أعمدة في أقرب فجوة آمنة لنسخ التحديد؟','The adjacent cells cross an existing merge. Insert columns at the nearest safe gap to duplicate this selection?')))return;
        if(lookup(block.id)!==block||!isEditable()){status('TABLE_ACTION_TARGET_CHANGED');return;}
        safeColumns=true;run(block,{type:'duplicateCell',cells:ids,placement:'safeColumns'});
      }
      const updated=lookup(block.id);if(!updated||updated===block)return;
      const previous=new Set(model.columns.map(item=>item.id)),row=model.rows.findIndex(item=>item.id===rowId);
      let right=-1,left=Infinity,top=Infinity,bottom=-1;
      for(const id of ids){const position=grid.position(id)!;left=Math.min(left,position.column);right=Math.max(right,position.column);top=Math.min(top,position.row);bottom=Math.max(bottom,position.row);}
      const after=geometry(updated),destination=updated.children!.filter(item=>{
        const {row,column}=after.position(item.id)!;return !grid.cells.has(item.id)&&row>=top&&row<=bottom&&(safeColumns?!previous.has(item.cell!.columnId):column>right&&column<=right+right-left+1);
      });
      const next=destination.find(item=>after.position(item.id)?.row===row)||destination[0];
      if(!next||updated.table!.columns.every(item=>previous.has(item.id)))return;
      const current=root.querySelector<HTMLElement>(`[data-structured-table="${CSS.escape(block.id)}"]`);
      if(!current)return;
      selections.set(block.id,{anchor:destination[0].id,active:next.id,ids:new Set(destination.map(item=>item.id)),kind:destination.length>1?'range':'cell'});
      if(!domCell(current,next.id))current.querySelector(':scope > .structured-table-viewport')?.dispatchEvent(new CustomEvent('structured-table-reveal-column',{detail:{index:after.position(next.id)!.column}}));
      projectSelection(current);domCell(current,next.id)?.focus({preventScroll:true});return;
    }
    if(command==='duplicate-row'||command==='duplicate-column')return run(block,{type:'duplicateAxis',axis:command==='duplicate-row'?'rows':'columns',id:command==='duplicate-row'?rowId:columnId});
    if(command==='fill-down'||command==='fill-across')return run(block,{type:'fill',cells:ids,axis:command==='fill-down'?'rows':'columns'});
    if(command==='paste-values'||command==='paste-transposed'){
      if(!navigator.clipboard?.readText){status('TABLE_CLIPBOARD_UNAVAILABLE');return;}
      const targetCurrent=()=>!signal.aborted&&root.isConnected&&container.isConnected&&root.contains(container)&&lookup(block.id)===block&&isEditable()&&selections.get(block.id)===selected&&focused(block)?.id===active.id;
      void readStructuredSystemPaste(root.ownerDocument,{textOnly:true}).then(data=>{
        const text=data.getData('text/plain');
        if(!text)throw Error('TABLE_CLIPBOARD_EMPTY');
        if(!targetCurrent())throw Error('TABLE_PASTE_TARGET_CHANGED');
        let values=readDelimitedValues(text,'\t');
        if(!values)throw Error('TABLE_PASTE_VALUES_INVALID');
        if(command==='paste-transposed')values=values[0].map((_,index)=>values!.map(row=>row[index]));
        const change:TableEdit={type:'pasteValues',targetId:active.id,values,replace:false};
        try{edit(block.id,change);}
        catch(error){
          if(error.message!=='TABLE_CONTENT_CONFIRMATION_REQUIRED')throw error;
          const count=values.length*values[0].length;
          if(root.ownerDocument.defaultView?.confirm(T('هل تريد استبدال بيانات نطاق الخلايا؟','Replace the contents in the destination range?')+' '+count)){
            if(!targetCurrent())throw Error('TABLE_PASTE_TARGET_CHANGED');
            edit(block.id,{...change,replace:true});
          }
        }
      }).catch(error=>status(error.message));
      return;
    }
    if(command.startsWith('select-')){
      if(command!=='select-row'&&command!=='select-column')return;
      const {row,column}=grid.position(active.id)!,byRow=command==='select-row';
      const next=grid.range(grid.at(byRow?row:0,byRow?0:column),grid.at(byRow?row:model.rows.length-1,byRow?model.columns.length-1:column));
      selections.set(block.id,{ids:new Set(next),anchor:active.id,active:active.id,kind:byRow?'row':'column'});projectSelection(container);
      return;
    }
    if(command==='merge')return run(block,{type:'merge',cells:ids});
    if(command==='split')return run(block,{type:'split',cellId:active.id});
    if(command==='header')return run(block,{type:'header',id:rowId,enabled:!model.headerRows?.includes(rowId)});
    if(command.startsWith('transfer-')){
      cancelTransfer();
      const operation=command.slice('transfer-'.length) as 'move'|'copy'|'swap';
      const message=doc.createElement('output');
      message.dataset.tableTransfer='';message.setAttribute('role','status');
      message.textContent=T('اختر خلية بداية الوجهة أو اسحب إليها من التحديد. Escape للإلغاء.','Choose the first destination cell or drag to it from the selection. Escape cancels.');
      container.append(message);
      transfer={table:block,ids,operation,message};
      domCell(container,active.id)?.focus({preventScroll:true});
      return;
    }
    if(command.startsWith('formula-')){
      if(command==='formula-clear')return run(block,{type:'formula',cellId:active.id});
      if(command==='formula-edit'){
        const expression=doc.defaultView?.prompt(T('صيغة الخلية، مثل =SUM(A1,$B$2)','Cell formula, such as =SUM(A1,$B$2)'),tableFormulaExpression(block,active.cell?.formula));
        if(!expression||lookup(block.id)!==block)return;
        try{return run(block,{type:'formula',cellId:active.id,formula:parseTableFormula(block,expression)});}catch(error){status(error.message);return;}
      }
      const operation=tableFormulaOperations.find(value=>command==='formula-'+value),references=ids.filter(id=>id!==active.id);
      if(!operation||!references.length){status('TABLE_FORMULA_SELECT_OPERAND_CELLS');return;}
      return run(block,{type:'formula',cellId:active.id,formula:{operation,references}});
    }
    if(command.startsWith('move-')){
      const axis=command.startsWith('move-row')?'rows':'columns',id=axis==='rows'?rowId:columnId;
      const previous=model[axis].findIndex(item=>item.id===id),delta=command.endsWith('-up')||command.endsWith('-earlier')?-1:1;
      const index=previous+delta;
      if(index>=0&&index<model[axis].length)run(block,{type:'move',axis,id,index});
      return;
    }
    if(command==='clear'||command==='remove-row'||command==='remove-column'){
      const affected=block.children!.filter(cell=>command==='clear'?ids.includes(cell.id):command==='remove-row'?cell.cell!.rowId===rowId:cell.cell!.columnId===columnId);
      if(affected.some(hasTableCellContent)&&!root.ownerDocument.defaultView?.confirm(T('هل تريد حذف محتوى الخلايا المحددة؟','Remove the contents of the affected cells?')))return;
      return run(block,command==='clear'?{type:'clear',cells:ids,discardContents:true}:{type:'remove',axis:command==='remove-row'?'rows':'columns',id:command==='remove-row'?rowId:columnId,discardContents:true});
    }
    if(!/^(row|column)-(before|after)$/.test(command)){status('TABLE_COMMAND_UNKNOWN');return;}
    const axis=command.startsWith('row-')?'rows':'columns',id=axis==='rows'?rowId:columnId;
    const index=model[axis].findIndex(item=>item.id===id);
    run(block,{type:'insert',axis,index:index+Number(command.endsWith('-after'))});
  };

  const tableEligibility=(block:StructuredBlock)=>{
        const active=focused(block),selected=selections.get(block.id)?.ids;
        let footprint:ReturnType<ReturnType<typeof tableSelectionGeometry>['footprint']>|undefined;
        const selectionFootprint=()=>footprint===undefined?(footprint=geometry(block).footprint(selected?.size?selected:active?geometry(block).range(active.id,active.id):[])):footprint;
        const whole=new Set(['mark','select-all','transpose','copy-tsv','copy-csv']);
        const viewing=new Set(['mark','select-all','select-row','select-column','copy-tsv','copy-csv','export-csv','copy-selection']);
        return (command:string)=>{
          if(!isEditable()&&!viewing.has(command))return false;
          if(command==='export-csv'||command==='copy-selection'||command==='cut-selection'||command==='paste-selection')return !!selected?.size;
          if(/^paste-(row|column)-(before|after)$/.test(command))return selected?.size===1;
          if(!whole.has(command)&&!active)return false;
          const model=block.table!;
          if(command==='remove-row')return model.rows.length>1;
          if(command==='remove-column')return model.columns.length>1;
          if(command.startsWith('move-row-')||command.startsWith('move-column-')){const axis=command.startsWith('move-row-')?model.rows:model.columns,id=command.startsWith('move-row-')?active!.cell!.rowId:active!.cell!.columnId,index=axis.findIndex(item=>item.id===id);return index>=0&&(command.endsWith('-up')||command.endsWith('-earlier')?index>0:index<axis.length-1);}
          if(command==='split')return model.merges.some(merge=>merge.rowIds.includes(active!.cell!.rowId)&&merge.columnIds.includes(active!.cell!.columnId));
          if(command==='merge'){const f=selectionFootprint();return (selected?.size||0)>1&&!!f&&!f.merged;}
          if(command==='fill-down'||command==='fill-across'){const f=selectionFootprint();return (selected?.size||0)>1&&!!f&&!f.merged&&(command==='fill-down'?f.bottom>f.top:f.right>f.left);}
          if(command.startsWith('transfer-')){const f=selectionFootprint();return !!f&&!f.partialMerge;}
          if(command==='duplicate-cell'){const f=selectionFootprint();return !!f&&!f.partialMerge;}
          if(command==='duplicate-row')return !model.merges.some(m=>m.rowIds.includes(active!.cell!.rowId)&&m.rowIds.length>1);
          if(command==='duplicate-column')return !model.merges.some(m=>m.columnIds.includes(active!.cell!.columnId)&&m.columnIds.length>1);
          if(command==='formula-clear')return !!active?.cell?.formula;
          if(tableFormulaOperations.some(operation=>command==='formula-'+operation))return !!selected&&[...selected].some(id=>id!==active?.id);
          return true;
        };
  };
  const showTablePane=(container:HTMLElement,block:StructuredBlock,anchor:HTMLElement,control:string|null=null)=>{
    if(!openPane){status('STRUCTURED_CONTEXT_PANE_UNAVAILABLE');return;}
    const content=doc.createElement('div'),tabs=doc.createElement('div'),body=doc.createElement('div');
    tabs.className='structured-object-pane-tabs';content.append(tabs,body);
    const lifetime=new AbortController();let section:AbortController|null=null,handle:ReturnType<OpenContentPane>=null;
    const current=()=>root.contains(container)&&container.isConnected?lookup(block.id):undefined;
    const admitted=()=>{if(current()===block&&isEditable())return true;status('TABLE_ACTION_TARGET_CHANGED');handle?.close(false);return false;};
    const choices=[['actions',T('الإجراءات','Actions')],['analysis',T('عرض البيانات','Data view')],['find',T('بحث','Find')]];
    const show=(kind:string)=>{
      section?.abort();section=new AbortController();body.replaceChildren();
      for(const button of tabs.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.tablePaneTab===kind));
      if(!current()){handle?.close(false);return;}
      if(kind==='actions'){
        const active=focused(block),selected=selections.get(block.id)?.ids,eligible=tableEligibility(block),actionSelection=selections.get(block.id),actionMode=isEditable();
        const actionCurrent=()=>current()===block&&isEditable()===actionMode&&selections.get(block.id)===actionSelection;
        const admitAction=()=>{if(actionCurrent())return true;status('TABLE_ACTION_TARGET_CHANGED');handle?.close(false);return false;};
        const commands=renderTableCommands(doc,eligible);body.append(commands);if(control&&isEditable()){const detail=commands.querySelector<HTMLDetailsElement>('details');if(detail)detail.open=true;}
        if(!isEditable())commands.querySelector('details')?.remove();
        for(const button of commands.querySelectorAll<HTMLButtonElement>('[data-table-command]')){
          const command=button.dataset.tableCommand!;
          button.disabled=!eligible(command);
          if(command==='mark')button.setAttribute('aria-pressed',String(marking.has(block.id)));
          if(button.disabled)button.title=T('يلزم تحديد صالح','A valid selection is required');
        }
        for(const control of commands.querySelectorAll<HTMLInputElement|HTMLSelectElement>('[data-table-fill],[data-table-column-type]'))control.disabled=!active;
        const preview=event=>{const button=event.target.closest?.('[data-table-command]');if(button&&!button.disabled&&actionCurrent())previewClipboardGap(container,block,button.dataset.tableCommand);else hideClipboardGap();};
        commands.addEventListener('pointerover',preview,{signal:section.signal});commands.addEventListener('focusin',preview,{signal:section.signal});commands.addEventListener('pointerleave',hideClipboardGap,{signal:section.signal});section.signal.addEventListener('abort',hideClipboardGap,{once:true});
        commands.addEventListener('click',event=>{
          const button=(event.target as Element).closest<HTMLButtonElement>('[data-table-command]');
          if(!button||button.disabled||!admitAction()||!eligible(button.dataset.tableCommand!))return;
          event.preventDefault();event.stopPropagation();const command=button.dataset.tableCommand!;
          handle?.close(false);handleAction(container,block,command);
          if(!command.startsWith('transfer-')){
            const updated=root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(block.id)+'"]'),fresh=lookup(block.id),cell=fresh&&focused(fresh);
            if(updated)(cell&&domCell(updated,cell.id)||updated.querySelector<HTMLElement>(':scope > .structured-table-viewport'))?.focus({preventScroll:true});
          }
        },{signal:section.signal});
        commands.addEventListener('change',event=>{if((event.target as Element).matches('[data-table-fill],[data-table-column-type]')&&admitted()&&admitAction())changeControl(event,block);},{signal:section.signal});
        commands.addEventListener('submit',event=>{if(admitted()&&admitAction())submitAppearance(event,block);else event.preventDefault();},{signal:section.signal});
      }else if(kind==='analysis'){
        body.append(renderTableAnalysis(doc,current()!,container.dataset.tableDocumentId||undefined,isEditable(),{host:container,signal:section.signal}));
      }else if(kind==='find'){
      openTableSearch(body,{lookup:current,isEditable:()=>!!current()&&isEditable(),invoker:anchor,dismiss:()=>handle?.close(true),apply:changes=>{if(!current()||!isEditable())throw Error('TABLE_ACTION_TARGET_CHANGED');edit(block.id,{type:'replaceText',changes});},jump:match=>{
        const ancestry=path(match.block.id);revealStructuredTablePath(root,ancestry,revealToggle);
        const row=root.querySelector<HTMLElement>(`[data-structured-block-id="${CSS.escape(match.block.id)}"]`);
        const editable=row?.querySelector<HTMLElement>(`[data-editable-block="${CSS.escape(match.block.id)}"]`);
        const focus=editable||row;
        if(!focus)return false;
        focus.scrollIntoView({block:'nearest',inline:'nearest'});
        if(focus.tabIndex<0&&!focus.isContentEditable)focus.tabIndex=-1;
        focus.focus({preventScroll:true});
        if(editable){
          const start=inlinePoint(editable,match.start),end=inlinePoint(editable,match.end);
          root.ownerDocument.getSelection()?.setBaseAndExtent(start.node,start.offset,end.node,end.offset);
        }
        return Boolean(row);
      }});
      }
      handle?.reposition?.();
    };
    for(const [kind,label] of choices){const button=doc.createElement('button');button.type='button';button.className='btn';button.dataset.tablePaneTab=kind;button.textContent=label;button.onclick=()=>show(kind);tabs.append(button);}
    const target=focused(block),targetId=target?.id;
    handle=openPane({anchor,blockId:block.id,title:T('أدوات الجدول','Table tools'),owner:'StructuredTableOwner',content,signal:lifetime.signal,
      inlineAfter:container.querySelector<HTMLElement>(':scope > .structured-table-actions')??undefined,
      initialFocus:()=>control?body.querySelector<HTMLElement>(control):null,
      visualAnchor:()=>targetId&&domCell(container,targetId)||container.querySelector<HTMLElement>(':scope > .structured-table-viewport'),
      onClose:()=>{section?.abort();lifetime.abort();}});
    if(!handle){lifetime.abort();return;}
    signal.addEventListener('abort',()=>handle?.close(false),{once:true,signal:lifetime.signal});
    show(isEditable()?'actions':'find');
  };
  function showCellSelectionPane(container:HTMLElement,state:SelectedCells){
    const block=lookup(container.dataset.structuredTable!),anchor=domCell(container,state.active);
    if(!openPane||!block||!anchor)return;
    closeCellSelectionPane();
    const content=doc.createElement('div'),lifetime=new AbortController(),eligible=tableEligibility(block);
    content.style.cssText='display:flex;align-items:center;gap:4px;flex-wrap:wrap';
    const count=doc.createElement('span');count.textContent=state.ids.size+' '+T('خلايا','cells');content.append(count);
    let handle:ReturnType<OpenContentPane>=null;
    const current=()=>container.isConnected&&lookup(block.id)===block&&selections.get(block.id)===state&&!signal.aborted;
    for(const [command,label] of [['copy-selection',T('نسخ','Copy')],['cut-selection',T('قص','Cut')],['paste-selection',T('لصق','Paste')],['more',T('المزيد','More')]]){
      const button=doc.createElement('button');button.type='button';button.className='btn';button.dataset.cellSelectionCommand=command;button.textContent=label;button.disabled=command!=='more'&&!eligible(command);
      button.onclick=()=>{if(!current()){closeCellSelectionPane();status('TABLE_ACTION_TARGET_CHANGED');return;}anchor.focus({preventScroll:true});if(command==='more'){closeCellSelectionPane();showTablePane(container,block,anchor);return;}handleAction(container,block,command);};
      content.append(button);
    }
    handle=openPane({anchor:anchor as HTMLElement,blockId:block.id,title:T('أوامر الخلايا المحددة','Selected cell actions'),owner:'StructuredTableOwner',content,signal:lifetime.signal,selectionToolbar:true,onClose:()=>{lifetime.abort();if(cellSelectionPane?.state===state)cellSelectionPane=null;}});
    if(handle)cellSelectionPane={container,state,close:handle.close};else lifetime.abort();
  }
  root.addEventListener('structured-select-cell-scope',event=>{if(!(event instanceof CustomEvent)||!selectContent)return;const detail=event.detail,block=lookup(detail?.tableId),container=block&&root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(block.id)+'"]'),item=block?.children?.find(child=>child.id===detail.cellId),cell=container instanceof HTMLElement&&item&&domCell(container,item.id);if(block?.type!=='table'||!(container instanceof HTMLElement)||!item||!cell)return;doc.getSelection()?.removeAllRanges();cell.focus({preventScroll:true});marking.delete(block.id);container.querySelector(':scope > .structured-table-actions > [data-table-mark]')?.setAttribute('aria-pressed','false');if(detail.contents){selections.set(block.id,{anchor:item.id,active:item.id,ids:new Set(),kind:'contents'});selectContent(item.children?.map(child=>child.id)||[]);projectSelection(container);}else{selectContent([]);select(container,block,item.id);}detail.handled=true;},{signal});
  root.addEventListener('structured-table-saved-view',event=>{
    if(!isEditable())return;
    const located=locate(event.target as Element),change=(event as CustomEvent<TableEdit>).detail;
    if(!located||!change||!['saveView','removeView'].includes(change.type))return;
    event.stopPropagation();
    edit(located.block.id,change);
  },{signal});
  root.addEventListener('click',event=>{
    const target=event.target as HTMLElement,located=locate(target);
    if(!located)return;
    const {container,block}=located;
    if(target.closest('[data-table-mark]')){event.preventDefault();event.stopPropagation();handleAction(container,block,'mark');return;}
    const trigger=target.closest<HTMLElement>('[data-structured-object-trigger=table]');
    if(trigger){event.preventDefault();event.stopPropagation();showTablePane(container,block,trigger);return;}
    const td=target.closest<HTMLElement>('[data-table-cell]');
    if(marking.has(block.id)&&td&&event.detail>0&&!target.closest('button,input,select,a,summary'))return;
    if(transfer&&td){
      event.preventDefault();event.stopImmediatePropagation();
      const pinned=transfer;cancelTransfer();
      if(block!==pinned.table){status('TABLE_TRANSFER_TARGET_CHANGED');return;}
      run(block,{type:'transfer',cells:pinned.ids,targetId:td.dataset.tableCell!,operation:pinned.operation});
      return;
    }
    if(target.closest('[contenteditable="true"],button,input,select,a,summary'))return;
    if(!td||td.closest('[data-structured-table]')!==container)return;
    select(container,block,td.dataset.tableCell!,{range:event.shiftKey,add:event.ctrlKey||event.metaKey});td.focus({preventScroll:true});
  },{signal,capture:true});
  const showTableContextActions=(target:HTMLElement)=>{
    const located=locate(target),cell=target.closest<HTMLElement>('[data-table-cell]');
    if(!openPane||!located||target.closest('a,button,input,select,textarea,[data-table-resize]'))return false;
    const {container,block}=located,viewport=container.querySelector<HTMLElement>(':scope > .structured-table-viewport');
    if(cell&&cell.closest('[data-structured-table]')!==container||!cell&&!(target===container||viewport?.contains(target)))return false;
    const anchor=cell||viewport;if(!anchor)return false;
    const textSelection=doc.getSelection();
    if(target.closest('[contenteditable="true"]')&&textSelection&&!textSelection.isCollapsed&&cell?.contains(textSelection.anchorNode)&&cell.contains(textSelection.focusNode))return false;
    const state=selections.get(block.id),scope=target.closest<HTMLElement>('[data-table-cell-scope]'),scopedId=scope?.closest('[data-structured-table]')===container?scope.dataset.tableCellScope:null;
    if(cell){const id=scopedId||(state?.active&&domCell(container,state.active)===cell?state.active:cell.dataset.tableCell);if(!id||!geometry(block).cells.has(id))return false;if(!state?.ids.has(id))select(container,block,id);else if(state.active!==id){selections.set(block.id,{...state,active:id});projectSelection(container);}}
    const wholeTarget=!cell&&!selections.get(block.id)?.ids.size;
    const tableOnly=new Set(['mark','select-all','transpose','copy-tsv','copy-csv']);
    const pin=selections.get(block.id),mode=isEditable(),baseEligibility=tableEligibility(block),eligible=command=>(!wholeTarget||tableOnly.has(command))&&baseEligibility(command),lifetime=new AbortController();
    const {actions,groups}=tableCommandCatalog(),reason=T('الإجراء غير متاح للتحديد الحالي','Unavailable for the current selection');
    const groupItems=[[T('التحديد والخلايا','Selection and cells'),[actions[0]]],...groups] as const;
    const items=groupItems.flatMap(([group,entries])=>entries.map(([id,label])=>({id,label,group,enabled:eligible(id),reason:eligible(id)?'':reason})));
    const appearance=T('المظهر ونوع البيانات','Appearance & data type'),appearanceEnabled=mode&&!wholeTarget&&!!focused(block);
    for(const [id,label] of [['table-cell-fill',T('تعبئة الخلية','Cell fill')],['table-column-type',T('نوع بيانات العمود','Column data type')],['table-appearance',T('مظهر الجدول','Table appearance')]])items.push({id,label,group:appearance,enabled:id==='table-appearance'?mode:appearanceEnabled,reason:(id==='table-appearance'?mode:appearanceEnabled)?'':reason});
    items.push({id:'table-tools',label:T('أدوات الجدول وعرض البيانات والبحث','Table tools, data view and find'),group:T('الأدوات والعرض','Tools & view'),enabled:true,reason:''});
    const handle=openPane({anchor,blockId:block.id,title:T('إجراءات السياق','Context actions'),owner:'StructuredTableOwner',content:doc.createElement('div'),signal:lifetime.signal,onClose:()=>{hideClipboardGap();lifetime.abort();},contextMenu:{items,preview:command=>{if(command&&root.contains(container)&&lookup(block.id)===block&&selections.get(block.id)===pin&&eligible(command))previewClipboardGap(container,block,command);else hideClipboardGap();},invoke:command=>{
      if(!root.contains(container)||!container.isConnected||lookup(block.id)!==block||isEditable()!==mode||selections.get(block.id)!==pin){status('TABLE_ACTION_TARGET_CHANGED');return;}
      if(command==='table-tools'){showTablePane(container,block,anchor);return;}
      const controls={'table-cell-fill':'[data-table-fill]','table-column-type':'[data-table-column-type]','table-appearance':'[data-table-appearance] [name=setting]'};
      if(Object.hasOwn(controls,command)){if(mode&&(command==='table-appearance'||!wholeTarget&&focused(block)))showTablePane(container,block,anchor,controls[command]);return;}
      if(!eligible(command)||!tableEligibility(block)(command)){status('TABLE_ACTION_UNAVAILABLE');return;}
      handleAction(container,block,command);
      if(!command.startsWith('transfer-')){const updated=root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(block.id)+'"]'),fresh=lookup(block.id),active=fresh&&focused(fresh);if(updated)(!wholeTarget&&active&&domCell(updated,active.id)||updated.querySelector<HTMLElement>(':scope > .structured-table-viewport'))?.focus({preventScroll:true});}
    }}});
    if(!handle){lifetime.abort();return false;}
    signal.addEventListener('abort',()=>handle.close(false),{once:true,signal:lifetime.signal});return true;
  };
  root.addEventListener('contextmenu',event=>{if(showTableContextActions(event.target as HTMLElement)){event.preventDefault();event.stopImmediatePropagation();}},{signal,capture:true});
  const changeControl=(event:Event,block:StructuredBlock)=>{
    const target=event.target as HTMLInputElement|HTMLSelectElement;
    if(!target.matches('[data-table-fill],[data-table-column-type]')||!isEditable())return;
    const active=focused(block),state=selections.get(block.id);
    if(!active)return;
    if(target.matches('[data-table-column-type]')){
      if(target.value)run(block,{type:'columnType',id:active.cell!.columnId,valueType:target.value as TableValueType});
      target.value='';
    }else run(block,{type:'style',cells:state?.ids.size?[...state.ids]:[active.id],style:{fill:target.value}});
  };
  const submitAppearance=(event:Event,block:StructuredBlock)=>{
    const form=event.target as HTMLFormElement;
    if(!form.matches('[data-table-appearance]')||!isEditable())return;
    event.preventDefault();event.stopPropagation();
    const active=focused(block);
    const formData=new FormData(form),read=key=>String(formData.get(key)||'');
    const setting=read('setting'),fill=read('color'),value=Number(read('amount'));
    if(setting==='freeze')return run(block,{type:'tableLayout',freezeHeaders:!block.table!.freezeHeaders});
    if(setting==='band'||setting==='no-band')return run(block,{type:'tableLayout',bandFill:setting==='band'?fill:null});
    if(setting==='conditional'||setting==='no-conditional'){if(!active){status('TABLE_CELL_SELECTION_REQUIRED');return;}return run(block,{type:'conditionalFill',axisId:active.cell!.columnId,
      ...(setting==='conditional'?{rule:{operator:read('operator') as 'gte'|'lte',threshold:value,fill}}:{})});}
    const scope=read('scope') as 'table'|'rows'|'columns'|'cells',selected=selections.get(block.id)?.ids;
    if(scope!=='table'&&!active){status('TABLE_CELL_SELECTION_REQUIRED');return;}
    const ids=scope==='table'?[]:scope==='rows'?[active!.cell!.rowId]:scope==='columns'?[active!.cell!.columnId]:selected?.size?[...selected]:[active!.id];
    const border={width:value,color:fill,pattern:read('pattern') as 'solid'|'dashed'|'dotted'|'none'};
    const edges=read('edge')==='all'?['top','right','bottom','left']:[read('edge')];
    const appearance=setting==='fill'?{fill}:setting==='padding'?{padding:value}:setting==='align'?{align:read('alignment') as 'start'|'center'|'end'}:
      {borders:Object.fromEntries(edges.map(edge=>[edge,border]))};
    run(block,{type:'appearance',target:scope,ids,appearance});
  };
  root.addEventListener('keydown',event=>{
    const target=event.target as HTMLElement,located=locate(target);
    if(!located||event.isComposing||target.dataset.composing==='true')return;
    if((event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey)&&showTableContextActions(target)){event.preventDefault();event.stopImmediatePropagation();return;}
    const {container,block}=located;
    const selectAllKey=(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&!event.getModifierState?.('AltGraph')&&(event.code==='KeyA'||event.key.toLowerCase()==='a');
    if(selectAllKey&&!target.closest('[data-table-cell],input,textarea,select,button,[contenteditable=true]')&&selectContent){
      event.preventDefault();event.stopImmediatePropagation();doc.getSelection()?.removeAllRanges();
      const state=selections.get(block.id);
      if(state?.ids.size&&block.children?.every(child=>state.ids.has(child.id))){clearOtherTableSelections();selectContent([block.id]);root.focus({preventScroll:true});}
      else{selectContent([]);handleAction(container,block,'select-all');}
      return;
    }
    const ownCell=target.closest<HTMLElement>('[data-table-cell]'),inner=target.closest<HTMLElement>('[contenteditable="true"][data-structured-editable],[contenteditable="true"][data-editable-block]');
    if(ownCell&&ownCell.closest('[data-structured-table]')===container&&!target.closest('input,textarea,select,button')&&selectContent&&contentSelectionMatches){
      const scope=target.closest<HTMLElement>('[data-table-cell-scope]'),id=scope?.dataset.tableCellScope||ownCell.dataset.tableCell!,item=block.children?.find(x=>x.id===id),state=selections.get(block.id),contents=item?.children?.map(x=>x.id)||[],native=doc.getSelection();
      const fullText=()=>{if(!inner||!native?.rangeCount||native.isCollapsed||!inner.contains(native.anchorNode)||!inner.contains(native.focusNode))return false;const r=native.getRangeAt(0);return inlineOffset(inner,r.startContainer,r.startOffset)===0&&inlineOffset(inner,r.endContainer,r.endOffset)===inlineText(inner).length;};
      const selectText=()=>{const e=inner||ownCell.querySelector<HTMLElement>('[contenteditable="true"][data-structured-editable],[contenteditable="true"][data-editable-block]');if(!e)return false;e.focus({preventScroll:true});const r=doc.createRange();r.selectNodeContents(e);native?.removeAllRanges();native?.addRange(r);return true;};
      const selectContents=(roots=contents)=>{native?.removeAllRanges();ownCell.focus({preventScroll:true});selections.set(block.id,{anchor:id,active:id,ids:new Set(),kind:'contents'});selectContent(roots);projectSelection(container);};
      const primary=(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey;
      if(primary&&(event.code==='KeyA'||event.key.toLowerCase()==='a')&&!event.getModifierState?.('AltGraph')&&item){event.preventDefault();event.stopImmediatePropagation();
        if(inner&&!fullText()&&inlineText(inner).length){selectText();return;}
        if(inner){const innerId=inner.closest('[data-structured-block-id]')?.getAttribute('data-structured-block-id');if(innerId&&innerId!==id&&path(innerId).some(parent=>parent.id===id))selectContents([innerId]);else if(contents.length)selectContents();else{selectContent([]);select(container,block,id);ownCell.focus({preventScroll:true});}return;}
        if(state?.kind==='contents'&&!contentSelectionMatches(contents)){const detail={cellId:id,handled:false};root.dispatchEvent(new CustomEvent('structured-cell-advance',{detail}));if(detail.handled)return;selectContents();return;}
        if(state?.kind==='contents'&&state.active===id&&contentSelectionMatches(contents)){selectContent([]);select(container,block,id);return;}
        if(state?.ids.size&&block.children?.every(child=>state.ids.has(child.id))){selections.delete(block.id);marking.delete(block.id);container.querySelector(':scope > .structured-table-actions > [data-table-mark]')?.setAttribute('aria-pressed','false');projectSelection(container);selectContent([block.id]);root.focus({preventScroll:true});return;}
        if(state?.ids.size){selectContent([]);handleAction(container,block,'select-all');return;}
        if(contents.length)selectContents();else{selectContent([]);select(container,block,id);}return;
      }
      if(event.key==='Escape'&&item&&!transfer&&state?.kind){
        if(state.kind==='table'){select(container,block,id);event.preventDefault();event.stopImmediatePropagation();return;}
        if(state.ids.size){selectContents();event.preventDefault();event.stopImmediatePropagation();return;}
        if(state.kind==='contents'&&contentSelectionMatches(contents)){selectContent([]);selections.set(block.id,{anchor:id,active:id,ids:new Set()});projectSelection(container);selectText();event.preventDefault();event.stopImmediatePropagation();return;}
      }
    }
    if(event.key==='Escape'&&transfer){cancelTransfer();event.preventDefault();event.stopImmediatePropagation();return;}
    if(transfer&&event.key==='Enter'&&target.matches('[data-table-cell]')){
      event.preventDefault();event.stopImmediatePropagation();target.click();return;
    }
    if(event.key==='Escape'&&gap){hideGap();event.preventDefault();event.stopImmediatePropagation();return;}
    if(event.key==='Escape'&&(selections.has(block.id)||marking.has(block.id))){
      const ownCell=target.closest<HTMLElement>('[data-table-cell]');
      if(target.isContentEditable&&ownCell&&ownCell.closest('[data-structured-table]')===container){select(container,block,ownCell.dataset.tableCell!);ownCell.focus({preventScroll:true});}
      else{marking.delete(block.id);container.querySelector(':scope > .structured-table-actions > [data-table-mark]')?.setAttribute('aria-pressed','false');selections.delete(block.id);projectSelection(container);}
      event.preventDefault();event.stopImmediatePropagation();return;
    }
    const resize=target.closest<HTMLElement>('[data-table-resize]');
    if(resize&&isEditable()&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(event.key)){
      const axis=resize.dataset.tableResize as 'rows'|'columns',id=resize.dataset.tableResizeId!,td=resize.closest<HTMLElement>('td,th')!;
      if(event.key!=='Home'&&!(axis==='rows'?['ArrowUp','ArrowDown']:['ArrowLeft','ArrowRight']).includes(event.key))return;
      event.preventDefault();event.stopImmediatePropagation();
      const node=axis==='rows'?td.closest('tr'):container.querySelector<HTMLElement>(':scope > .structured-table-viewport > table > colgroup > col[data-table-column="'+CSS.escape(id)+'"]');
      if(!node)return;
      const size=(axis==='rows'?node.getBoundingClientRect().height:node.getBoundingClientRect().width)/tableLayoutScale(node);
      const direction=(['ArrowRight','ArrowDown'].includes(event.key)?1:-1)*(axis==='columns'&&getComputedStyle(container).direction==='rtl'?-1:1);
      run(block,{type:'resize',axis,id,size:event.key==='Home'?undefined:Math.max(24,Math.min(100000,Math.round(size+direction*(event.shiftKey?24:8))))});
      return;
    }
    if(!target.matches('[data-table-cell]'))return;
    const cell=block.children!.find(item=>item.id===target.dataset.tableCell),definition=block.table!;
    if(!cell)return;
    if(event.key==='Enter'&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&isEditable()){
      const editable=target.querySelector<HTMLElement>('[data-structured-editable="true"]');
      if(editable){event.preventDefault();event.stopImmediatePropagation();editable.focus({preventScroll:true});}return;
    }
    if((event.code==='Space'||event.key===' ')&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.getModifierState?.('AltGraph')&&!event.repeat){
      // The actual focused cell is the authority, not a possibly stale
      // focusin projection left by a render or a closing command palette.
      const previous=selections.get(block.id);
      const active=previous?.active&&domCell(container,previous.active)===target?previous.active:cell.id;
      event.preventDefault();event.stopImmediatePropagation();
      clearOtherTableSelections(block.id);
      selections.set(block.id,{anchor:active,active,ids:new Set()});
      selectContent?.([]);doc.getSelection()?.removeAllRanges();
      handleAction(container,block,event.shiftKey?'select-all':'select-column');return;
    }
    const tab=event.key==='Tab'&&!event.altKey&&!event.ctrlKey&&!event.metaKey;
    const previousCell=event.key==='Enter'&&event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey;
    if(!tab&&!previousCell&&!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
    const rtl=getComputedStyle(container).direction==='rtl',row=definition.rows.findIndex(item=>item.id===cell.cell!.rowId),column=definition.columns.findIndex(item=>item.id===cell.cell!.columnId);
    const mergeAt=(rowId:string,columnId:string)=>definition.merges.find(item=>item.rowIds.includes(rowId)&&item.columnIds.includes(columnId));
    const span=mergeAt(cell.cell!.rowId,cell.cell!.columnId);
    const [dr,dc]=event.key==='ArrowUp'||previousCell?[-1,0]:event.key==='ArrowDown'?[1,0]:[0,(event.key==='ArrowRight'?1:-1)*(rtl?-1:1)];
    let nextRow=row+(dr===1?(span?.rowIds.length??1):dr),nextColumn=column+(dc===1?(span?.columnIds.length??1):dc);
    if(tab){const linear=row*definition.columns.length+column+(event.shiftKey?-1:span?.columnIds.length??1);nextRow=Math.floor(linear/definition.columns.length);nextColumn=linear%definition.columns.length;}
    else if(dr&&(event.ctrlKey||event.metaKey))nextRow=dr<0?0:definition.rows.length-1;
    const rowId=definition.rows[nextRow]?.id,columnId=definition.columns[nextColumn]?.id;
    if(!rowId||!columnId)return;
    const mergedDestination=mergeAt(rowId,columnId);
    const address=block.children!.find(item=>item.cell!.rowId===(mergedDestination?.rowIds[0]??rowId)&&item.cell!.columnId===(mergedDestination?.columnIds[0]??columnId));
    const viewport=container.querySelector<HTMLElement>(':scope > .structured-table-viewport');
    if(address&&!domCell(container,address.id)){
      const position=geometry(block).position(address.id)!;
      viewport?.dispatchEvent(new CustomEvent('structured-table-reveal-row',{detail:{index:position.row}}));
      viewport?.dispatchEvent(new CustomEvent('structured-table-reveal-column',{detail:{index:position.column}}));
    }
    const destination=address&&domCell(container,address.id);
    if(destination){
      event.preventDefault();event.stopImmediatePropagation();
      const base=selections.get(block.id)??{anchor:cell.id,active:cell.id,ids:new Set<string>()};
      select(container,block,address!.id,{range:event.shiftKey&&!tab&&!previousCell,add:event.shiftKey&&(event.ctrlKey||event.metaKey),base});destination.focus({preventScroll:true});revealViewportTarget(destination,{scope:root});
    }
  },{signal,capture:true});

  root.addEventListener('pointerdown',event=>{
    const handle=(event.target as HTMLElement).closest<HTMLElement>('[data-table-resize]');
    const located=handle&&locate(handle);
    if(!located||!isEditable()||event.button!==0)return;
    event.preventDefault();event.stopImmediatePropagation();
    const {container,block}=located,axis=handle.dataset.tableResize as 'rows'|'columns',id=handle.dataset.tableResizeId!;
    const viewport=container.querySelector<HTMLElement>(':scope > .structured-table-viewport'),table=viewport?.querySelector<HTMLTableElement>(':scope > table');
    const td=handle.closest<HTMLElement>('td,th')!,node=axis==='rows'?td.closest('tr'):table?.querySelector<HTMLElement>(':scope > colgroup > col[data-table-column="'+CSS.escape(id)+'"]');
    if(!node||!viewport||!table||viewport.dataset.tableResizeActive)return;
    const scale=tableLayoutScale(node),start=axis==='rows'?event.clientY:event.clientX,initial=(axis==='rows'?node.getBoundingClientRect().height:node.getBoundingClientRect().width)/scale;
    const direction=axis==='columns'&&getComputedStyle(container).direction==='rtl'?-1:1;
    const property=axis==='rows'?'height':'width',prior=node.style.getPropertyValue(property),priorWidth=table.style.width,priorMinimum=table.style.minWidth,gesture=new AbortController();
    const pointer=event.pointerId,ownerDocumentId=container.dataset.tableDocumentId;
    let size=initial,finished=false,frame=0,observer:MutationObserver|null=null;
    const valid=()=>handle.isConnected&&root.contains(handle)&&isEditable()&&container.dataset.tableDocumentId===ownerDocumentId&&lookup(block.id)===block;
    const paint=()=>{frame=0;if(!valid()){finish(false);return;}node.style.setProperty(property,size+'px');if(axis==='columns')applyTableColumnLayout(table,block.table!.columns,{id,size});};
    const finish=(commit:boolean)=>{
      if(finished)return;finished=true;const accepted=commit&&valid();
      gesture.abort();observer?.disconnect();if(frame)cancelAnimationFrame(frame);node.style.setProperty(property,prior);table.style.width=priorWidth;table.style.minWidth=priorMinimum;
      delete viewport.dataset.tableResizeActive;
      if(handle.hasPointerCapture(pointer))handle.releasePointerCapture(pointer);
      if(accepted&&Math.abs(size-initial)>=1)run(block,{type:'resize',axis,id,size});
      if(viewport.isConnected)viewport.dispatchEvent(new Event('structured-table-resize-finished'));
    };
    viewport.dataset.tableResizeActive=axis;
    try{handle.setPointerCapture(pointer);}catch{finish(false);return;}
    observer=new MutationObserver(()=>{if(!valid())finish(false);});observer.observe(root,{childList:true,subtree:true});
    const update=(move:PointerEvent)=>{size=Math.max(24,Math.min(100000,Math.round(initial+direction*((axis==='rows'?move.clientY:move.clientX)-start)/scale)));};
    handle.addEventListener('pointermove',move=>{
      if(move.pointerId!==pointer)return;
      if(!valid()){finish(false);return;}
      update(move);if(!frame)frame=requestAnimationFrame(paint);
    },{signal:gesture.signal});
    handle.addEventListener('pointerup',up=>{if(up.pointerId===pointer){update(up);finish(true);}},{signal:gesture.signal});
    handle.addEventListener('pointercancel',()=>finish(false),{signal:gesture.signal});
    handle.addEventListener('lostpointercapture',()=>finish(false),{signal:gesture.signal});
    doc.defaultView?.addEventListener('blur',()=>finish(false),{signal:gesture.signal});
    doc.defaultView?.addEventListener('keydown',key=>{if(key.key==='Escape'){key.preventDefault();key.stopImmediatePropagation();finish(false);}},{signal:gesture.signal,capture:true});
    signal.addEventListener('abort',()=>finish(false),{signal:gesture.signal,once:true});
  },{signal,capture:true});

  root.addEventListener('dblclick',event=>{
    const handle=(event.target as HTMLElement).closest<HTMLElement>('[data-table-resize]'),located=handle&&locate(handle);
    if(!handle||!located||!isEditable())return;
    event.preventDefault();event.stopImmediatePropagation();
    run(located.block,{type:'resize',axis:handle.dataset.tableResize as 'rows'|'columns',id:handle.dataset.tableResizeId!});
  },{signal,capture:true});
  root.addEventListener('pointerdown',event=>{
    const target=event.target as HTMLElement,from=target.closest<HTMLElement>('[data-table-cell]');
    if(!from||!isEditable()||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||target.closest('[contenteditable="true"],button,input,select,a,summary,[data-block-handle],[data-table-resize]'))return;
    const located=locate(from);if(!located||from.closest('[data-structured-table]')!==located.container)return;
    const selection=selections.get(located.block.id),explicit=transfer,ids=explicit?.ids??[...(selection?.ids||[])];
    const pinned=explicit??{table:located.block,ids,operation:'swap' as const};
    if(located.block!==pinned.table||!pinned.ids.includes(from.dataset.tableCell!))return;
    const {container,block}=located,viewport=from.closest<HTMLElement>('.structured-table-viewport')!;
    const gesture=new AbortController(),pointerId=event.pointerId,originX=event.clientX,originY=event.clientY;
    const dragIndicator=createPointerDropIndicator(doc);let preview:HTMLElement|null=null,dragged=false;
    let x=originX,y=originY,frame=0;
    const clearPreview=()=>{preview?.removeAttribute('data-table-transfer-preview');preview=null;dragIndicator.hide();};
    const hitTest=(x:number,y:number)=>{
      const hit=doc.elementFromPoint(x,y)?.closest<HTMLElement>('[data-table-cell]');
      if(hit?.closest('[data-structured-table]')!==container)return null;
      const id=hit.dataset.tableCell,position=geometry(block).position(id);if(!position)return null;
      const r=hit.getBoundingClientRect(),rtl=getComputedStyle(container).direction==='rtl',threshold=Math.min(7*tableLayoutScale(container),r.width/5,r.height/5),distances=[y-r.top,r.bottom-y,x-r.left,r.right-x],side=distances.indexOf(Math.min(...distances));let gap=null;
      if(distances[side]<=threshold){const axis=side<2?'rows':'columns',index=side<2?position.row+side:position.column+(rtl?3-side:side-2);gap={axis,index,side};}
      return {hit,id,gap};
    };
    const paintPreview=()=>{
      frame=0;
      const bounds=viewport.getBoundingClientRect();
      if(x<bounds.left||x>bounds.right||y<bounds.top||y>bounds.bottom){clearPreview();return;}
      const edgeStep=(value:number,first:number,last:number)=>value<first+18?-9:value>last-18?9:0;
      viewport.scrollBy(edgeStep(x,bounds.left,bounds.right),edgeStep(y,bounds.top,bounds.bottom));
      const hit=hitTest(x,y);
      if(hit?.gap){preview?.removeAttribute('data-table-transfer-preview');preview=null;const r=hit.hit.getBoundingClientRect(),side=hit.gap.side;dragIndicator.show({element:hit.hit,rect:side<2?{left:r.left,top:side===0?r.top:r.bottom,width:r.width,height:0}:{left:side===2?r.left:r.right-2,top:r.top,width:2,height:r.height},placement:'before',orientation:side<2?'horizontal':'vertical'});}
      else if(hit?.hit!==preview||!hit){clearPreview();if(hit){preview=hit.hit;preview.dataset.tableTransferPreview='';}}

      frame=requestAnimationFrame(paintPreview);
    };
    const finish=(commit:boolean,released?:PointerEvent)=>{
      gesture.abort();cancelAnimationFrame(frame);
      const destination=released&&hitTest(released.clientX,released.clientY);
      if(viewport.hasPointerCapture(pointerId))viewport.releasePointerCapture(pointerId);
      clearPreview();
      if(!dragged&&commit){if(!explicit){select(container,block,from.dataset.tableCell!);from.focus({preventScroll:true});}return;}
      if(explicit?transfer!==pinned:selections.get(block.id)!==selection)return;
      if(explicit)cancelTransfer();
      if(!commit||!destination)return;
      if(!isEditable()||lookup(block.id)!==block){status('TABLE_TRANSFER_TARGET_CHANGED');return;}
      run(block,{type:'transfer',cells:pinned.ids,targetId:destination.id,operation:pinned.operation,...(destination.gap?{gap:{axis:destination.gap.axis,index:destination.gap.index}}:{})});
    };
    event.preventDefault();event.stopImmediatePropagation();viewport.setPointerCapture(pointerId);
    viewport.addEventListener('pointermove',move=>{
      if(move.pointerId!==pointerId)return;
      x=move.clientX;y=move.clientY;
      if(!dragged&&Math.hypot(x-originX,y-originY)>=5){dragged=true;paintPreview();}
      else if(dragged&&!frame)paintPreview();
    },{signal:gesture.signal});
    viewport.addEventListener('pointerup',up=>{if(up.pointerId===pointerId)finish(true,up);},{signal:gesture.signal});
    viewport.addEventListener('pointercancel',()=>finish(false),{signal:gesture.signal});
    viewport.addEventListener('lostpointercapture',()=>finish(false),{signal:gesture.signal});
    doc.defaultView?.addEventListener('keydown',key=>{
      if(key.key==='Escape'){key.preventDefault();key.stopImmediatePropagation();finish(false);}
    },{capture:true,signal:gesture.signal});
    signal.addEventListener('abort',()=>finish(false),{signal:gesture.signal,once:true});
  },{signal,capture:true});
  const targetBlocked=target=>!!target.closest('button,input,select,textarea,a,summary,[role=button],[data-block-handle],[data-structured-block-handle],[data-table-resize],[data-image-resize],.xterm,[data-input-owner]');
  const visibleTableGrid=container=>{
    const viewport=container.querySelector(':scope > .structured-table-viewport'),table=viewport?.querySelector(':scope > table');
    if(!viewport||!table)return null;
    const a=viewport.getBoundingClientRect(),b=table.getBoundingClientRect();
    const bounds={left:Math.max(a.left,b.left),right:Math.min(a.right,b.right),top:Math.max(a.top,b.top),bottom:Math.min(a.bottom,b.bottom)};
    return bounds.right-bounds.left>2&&bounds.bottom-bounds.top>2?{viewport,bounds}:null;
  };
  const gridCellAt=(container,x,y)=>doc.elementsFromPoint(x,y).map(element=>element.closest<HTMLElement>('[data-table-cell]')).find(element=>element?.closest('[data-structured-table]')===container);
  const startTableMarquee=(event,override=null)=>{
    if(event.defaultPrevented||event.button!==0||!(event.target instanceof Element)||targetBlocked(event.target))return false;
    const target=event.target,located=override||locate(target);
    if(!located)return false;
    const {container,block}=located,grid=visibleTableGrid(container);
    if(!grid)return false;
    const {viewport,bounds:initialBounds}=grid;
    let from=target.closest('[data-table-cell]'),gutter=false;
    if(from?.closest('[data-structured-table]')!==container)from=null;
    if(from&&!marking.has(block.id))return false;
    if(!from){
      if(target.closest('[contenteditable=true]'))return false;
      if(event.clientY<initialBounds.top||event.clientY>=initialBounds.bottom||event.clientX>=initialBounds.left&&event.clientX<=initialBounds.right)return false;
      const x=event.clientX<initialBounds.left?initialBounds.left+1:initialBounds.right-1;
      from=gridCellAt(container,x,event.clientY);
      if(!from)return false;
      gutter=true;
    }
    const previous=selections.get(block.id),wasMarked=marking.has(block.id),origin=from.dataset.tableCell;
    if(!origin||!geometry(block).cells.has(origin))return false;
    const additive=event.ctrlKey||event.metaKey,subtract=event.altKey,start={x:event.clientX,y:event.clientY};
    const base={anchor:event.shiftKey&&previous?previous.anchor:origin,active:origin,ids:new Set(additive||subtract?previous?.ids:undefined)};
    const gesture=new AbortController();
    let pointer={...start},moved=false,timer=0,lastCell=null;
    const scrollOrigin={x:viewport.scrollLeft,y:viewport.scrollTop};
    const overlay=doc.createElement('div');overlay.className='structured-table-marquee';overlay.setAttribute('aria-hidden','true');
    overlay.dataset.selectionMode=subtract?'subtract':additive?'add':'replace';
    const setMark=value=>{if(value)marking.add(block.id);else marking.delete(block.id);container.querySelector(':scope > .structured-table-actions > [data-table-mark]')?.setAttribute('aria-pressed',String(value));};
    const restore=()=>{setMark(wasMarked);if(previous)selections.set(block.id,previous);else selections.delete(block.id);projectSelection(container);};
    const selectAtPointer=()=>{
      timer=0;
      if(gesture.signal.aborted)return;
      if(!container.isConnected||lookup(block.id)!==block){finish(false);return;}
      const bounds=viewport.getBoundingClientRect(),visible=visibleTableGrid(container);
      if(!visible){finish(false);return;}
      const intersects=!gutter||Math.max(start.x,pointer.x)>=visible.bounds.left&&Math.min(start.x,pointer.x)<=visible.bounds.right;
      const clip=(value,start,end)=>Math.max(start,Math.min(end,value));
      const x0=clip(start.x+scrollOrigin.x-viewport.scrollLeft,gutter?Math.min(bounds.left,start.x):bounds.left,gutter?Math.max(bounds.right,start.x):bounds.right),y0=clip(start.y+scrollOrigin.y-viewport.scrollTop,bounds.top,bounds.bottom);
      const ox=clip(pointer.x,Math.min(bounds.left,x0),Math.max(bounds.right,x0)),oy=clip(pointer.y,bounds.top,bounds.bottom);
      Object.assign(overlay.style,{left:Math.min(ox,x0)+'px',top:Math.min(oy,y0)+'px',width:Math.max(1,Math.abs(ox-x0))+'px',height:Math.max(1,Math.abs(oy-y0))+'px'});
      if(!intersects){if(lastCell){lastCell=null;restore();}return;}
      const step=(value,low,high)=>value<low+20?-Math.min(22,low+20-value):value>high-20?Math.min(22,value-high+20):0;
      const dx=step(pointer.x,bounds.left,bounds.right),dy=step(pointer.y,bounds.top,bounds.bottom),beforeX=viewport.scrollLeft,beforeY=viewport.scrollTop;
      if(dx||dy)viewport.scrollBy(dx,dy);
      const x=clip(pointer.x,visible.bounds.left+1,visible.bounds.right-1),y=clip(pointer.y,visible.bounds.top+1,visible.bounds.bottom-1);
      const hit=gridCellAt(container,x,y);
      if(hit&&hit.dataset.tableCell!==lastCell){
        if(gutter&&!lastCell){setMark(true);clearOtherTableSelections(block.id);selectContent?.([]);}
        lastCell=hit.dataset.tableCell;
        select(container,block,lastCell,{range:true,add:additive,subtract,base});
      }
      if(beforeX!==viewport.scrollLeft||beforeY!==viewport.scrollTop)timer=requestAnimationFrame(selectAtPointer);
    };
    const finish=commit=>{
      if(gesture.signal.aborted)return;
      gesture.abort();cancelAnimationFrame(timer);overlay.remove();
      if(container.hasPointerCapture(event.pointerId))container.releasePointerCapture(event.pointerId);
      cellMarqueeActive=false;
      if(!commit)restore();
      else if(!gutter||lastCell){if(!moved)select(container,block,origin,{range:event.shiftKey,add:additive,subtract,base:previous??null});const active=selections.get(block.id)?.active;if(active)domCell(container,active)?.focus({preventScroll:true});scheduleCellSelectionPane(container);}
    };
    try{container.setPointerCapture(event.pointerId);}catch{return false;}
    cellMarqueeActive=true;closeCellSelectionPane();
    event.preventDefault();event.stopImmediatePropagation();doc.getSelection()?.removeAllRanges();if(!gutter)selectContent?.([]);
    container.addEventListener('pointermove',move=>{
      if(move.pointerId!==event.pointerId)return;
      pointer={x:move.clientX,y:move.clientY};
      if(!moved&&Math.hypot(pointer.x-start.x,pointer.y-start.y)>=4){moved=true;doc.body.append(overlay);}
      if(moved&&!timer)timer=requestAnimationFrame(selectAtPointer);
    },{signal:gesture.signal});
    container.addEventListener('pointerup',up=>{if(up.pointerId===event.pointerId){if(moved){cancelAnimationFrame(timer);selectAtPointer();}finish(true);}},{signal:gesture.signal});
    container.addEventListener('pointercancel',()=>finish(false),{signal:gesture.signal});
    container.addEventListener('lostpointercapture',()=>finish(false),{signal:gesture.signal});
    doc.defaultView?.addEventListener('keydown',key=>{if(key.key==='Escape'){key.preventDefault();key.stopImmediatePropagation();finish(false);}},{signal:gesture.signal,capture:true});
    doc.defaultView?.addEventListener('blur',()=>finish(false),{signal:gesture.signal});
    signal.addEventListener('abort',()=>finish(false),{signal:gesture.signal,once:true});
    return true;
  };
  startMarkedGutter=event=>{
    const target=event.target;
    if(!(target instanceof Element)||targetBlocked(target)||target.closest('[contenteditable=true]'))return false;
    // A blank physical gutter next to one visible table is an explicit
    // cell-area gesture, even before Mark is enabled. Never steal a sibling
    // block or a native text/control gesture.
    if(target.closest('[hidden],[inert]'))return false;
    const scope=root.contains(target)?target:target.contains(root)?root:null;
    if(!scope)return false;
    const candidates=[];
    for(const container of scope.querySelectorAll('[data-structured-table]')){
      const located=locate(container),grid=visibleTableGrid(container);
      if(!located||!grid||container.closest('[hidden],[inert]'))continue;
      const b=grid.bounds,x=event.clientX,y=event.clientY;
      if(y<b.top||y>=b.bottom||x>=b.left&&x<=b.right)continue;
      const edge=x<b.left?b.left:b.right;
      candidates.push({located,distance:Math.abs(x-edge),marked:marking.has(located.block.id)});
    }
    candidates.sort((a,b)=>Number(b.marked)-Number(a.marked)||a.distance-b.distance);
    if(!candidates.length||candidates[1]&&candidates[0].marked===candidates[1].marked&&candidates[0].distance===candidates[1].distance)return false;
    return startTableMarquee(event,candidates[0].located);
  };
  root.addEventListener('structured-table-gutter-marquee',event=>{if(event instanceof CustomEvent&&event.detail?.pointerEvent)event.detail.handled=startMarkedGutter(event.detail.pointerEvent);},{signal});
  root.addEventListener('pointerdown',event=>startTableMarquee(event),{signal,capture:true});

  return {paint:()=>root.querySelectorAll<HTMLElement>('[data-structured-table]').forEach(paint)};
}
