import type {StructuredBlock} from '../structured.js';
import {createStructuredTable,tableGrid,type TableCellStyle} from './table.js';
import {calculateTableValues,resolveTableAppearance,tableBlockText} from './table-values.js';
import {normalizeClipboardStyles} from './clipboard-styles.js';

const escape=(text:string)=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const id=()=>crypto.randomUUID();
const dimensions=(value:string|null)=>{
  const match=String(value||'').trim().match(/^([0-9]+(?:\.[0-9]+)?)(?:px|pt)?$/i);
  if(!match)return undefined;
  const result=Number(match[1])*(/pt$/i.test(value||'')?4/3:1);
  return result>=24&&result<=100000?result:undefined;
};
const color=(value:string)=>{
  const rgb=value.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/i);
  if(rgb&&rgb.slice(1).every(item=>Number(item)<=255))return '#'+rgb.slice(1).map(item=>Number(item).toString(16).padStart(2,'0')).join('');
  return /^#[a-f0-9]{6}$/i.test(value)?value:undefined;
};
const htmlBlock=(type:string,html:string):StructuredBlock=>({id:id(),type,html});

function excelCellStyles(fragment:DocumentFragment){
  const properties=['background-color','text-align','vertical-align','white-space','font-weight','font-style','color','text-decoration-line'];
  const rules=new Map<string,CSSStyleDeclaration>();
  if(typeof CSSStyleSheet==='undefined'||!CSSStyleSheet.prototype.replaceSync||!fragment.querySelector('td[class*="xl"],th[class*="xl"]'))return rules;
  for(const source of fragment.querySelectorAll('style')){
    const sheet=new CSSStyleSheet();
    sheet.replaceSync(source.textContent||'');
    for(const rule of sheet.cssRules){
      if(!(rule instanceof CSSStyleRule))continue;
      for(const selector of rule.selectorText.split(',')){
        const name=selector.trim().match(/^(?:td|th)?\.(xl[0-9]+)$/i)?.[1];
        if(!name)continue;
        const style=rules.get(name)||source.ownerDocument.createElement('span').style;
        for(const property of properties){
          const value=rule.style.getPropertyValue(property);
          if(value)style.setProperty(property,value);
        }
        rules.set(name,style);
      }
    }
  }
  return rules;
}

type ClipboardImageResolver=(source:HTMLImageElement)=>StructuredBlock;
interface StructuredHTMLPasteOptions {
  plainText?:string;
  resolveImage?:ClipboardImageResolver;
  tablesOnly?:boolean;
  explicit?:boolean;
  inline?:{html?:string};
  allocateId?:()=>string;
  onBlock?:(element:HTMLElement,block:StructuredBlock)=>void;
}
export function readHTMLTables(html:string,doc:Document,sanitize:(value:string)=>string,plainText='',resolveImage?:ClipboardImageResolver):StructuredBlock[]|null{
  return readStructuredHTML(html,doc,sanitize,{plainText,resolveImage,tablesOnly:true});
}

export function readStructuredHTML(html:string,doc:Document,sanitize:(value:string)=>string,
  {plainText='',resolveImage,tablesOnly=false,explicit=false,inline,allocateId=id,onBlock}:StructuredHTMLPasteOptions={}):StructuredBlock[]|null{
  if(!html)return null;
  const htmlBlock=(type:string,html:string):StructuredBlock=>({id:allocateId(),type,html});
  const note=(element:HTMLElement,block:StructuredBlock)=>{onBlock?.(element,block);return block;};
  const template=doc.createElement('template');
  const wordLists=new Map<string,string>();
  const office=/\bmso-|\bMsoNormal\b|office:office/i.test(html);
  if(office){
    for(const list of html.matchAll(/@list\s+(l\d+):level(\d+)\s*\{([^}]*)}/gi)){
      const format=list[3].match(/mso-level-number-format\s*:\s*([-\w]+)/i)?.[1]||'decimal';
      wordLists.set(list[1]+':'+list[2],format.toLowerCase());
    }
    html=html.replace(/<\/?o:p(?:\s[^>]*)?>/gi,'');
    // Word can emit its namespace tag as escaped markup after the browser
    // reconstructs CF_HTML. Use the companion Unicode format as a witness.
    if(plainText&&!plainText.includes('</o:p>'))html=html.replace(/&lt;\/o:p&gt;/gi,'');
    if(plainText.includes('·')&&!plainText.includes('Â·'))html=html.replaceAll('Â·','·');
  }
  if(/^Version:[\d.]+\r?\nStartHTML:/i.test(html)){
    const start=html.search(/<html\b|<!--StartFragment-->/i);
    if(start>=0)html=html.slice(start);
  }
  template.innerHTML=html.replace(/<(\/?)body\b([^>]*)>/gi,'<$1div$2>');
  if(tablesOnly&&!template.content.querySelector(resolveImage?'table,img':'table'))return null;
  const classStyles=excelCellStyles(template.content);
  if(classStyles.size){
    // Excel folds HTML source lines between words and uses BR/NBSP for
    // authored line breaks and spacing.
    for(const cell of template.content.querySelectorAll('td,th')){
      for(const child of cell.childNodes){
        if(child.nodeType===3&&/[\t\r\n]/.test(child.textContent||''))child.textContent=(child.textContent||'').replace(/[ \t\r\n]+/g,' ');
      }
    }
  }
  const blockElements=new Set(['P','H1','H2','H3','H4','H5','H6','LI','BLOCKQUOTE','PRE','HR','DETAILS','ASIDE']);
  const skip='script,style,iframe,object,embed,svg,math,template,link,meta,title,applet,frame,noscript';
  const originalStyles=normalizeClipboardStyles(template.content);
  template.content.querySelectorAll(skip).forEach(node=>node.remove());
  if(!office&&html.includes('<!--StartFragment-->')){
    const walker=doc.createTreeWalker(template.content,128);
    let start:Node|null=null,end:Node|null=null;
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(node.nodeValue?.trim()==='StartFragment'){start=node;end=null;}
      if(start&&!end&&node.nodeValue?.trim()==='EndFragment')end=node;
    }
    if(start&&end){
      const before=doc.createRange(),after=doc.createRange();
      before.setStart(template.content,0);before.setEndAfter(start);
      after.setStartBefore(end);after.setEnd(template.content,template.content.childNodes.length);
      after.deleteContents();before.deleteContents();
    }
  }
  for(const old of template.content.querySelectorAll('del,strike')){
    const next=doc.createElement('s');
    while(old.firstChild)next.append(old.firstChild);
    old.replaceWith(next);
  }
  for(const old of template.content.querySelectorAll<HTMLElement>('span[dir]')){
    const direction=old.getAttribute('dir')?.toLowerCase();
    if(direction!=='rtl'&&direction!=='ltr')continue;
    const isolate=doc.createElement('bdi');
    isolate.dir=direction;
    while(old.firstChild)isolate.append(old.firstChild);
    old.append(isolate);
  }
  if(tablesOnly&&!resolveImage&&template.content.querySelector('img'))throw Error('TABLE_IMAGE_IMPORT_REQUIRES_ASSET_TRANSFER');
  // Markdown/external fragments without an admitted asset resolver must not
  // fetch images or silently lose authored alternative text inside paragraphs.
  if(!resolveImage)template.content.querySelectorAll('img').forEach(image=>image.replaceWith(doc.createTextNode(image.alt)));
  const structuredDescendants='table,img,p,div,ul,ol,blockquote,pre,h1,h2,h3,h4,h5,h6,hr,details,aside';
  const authored=(element:HTMLElement,type:string,markup=element.innerHTML)=>{
    const {textAlign,fontWeight,fontStyle,textDecorationLine,color,backgroundColor}=element.style;
    const align=textAlign==='left'?'start':textAlign==='right'?'end':textAlign;
    const dir=element.getAttribute('dir');
    if(fontWeight==='bold'||Number(fontWeight)>=600)markup='<strong>'+markup+'</strong>';
    if(fontStyle==='italic')markup='<em>'+markup+'</em>';
    if(textDecorationLine.includes('underline'))markup='<u>'+markup+'</u>';
    if(textDecorationLine.includes('line-through'))markup='<s>'+markup+'</s>';
    if(color||backgroundColor)markup='<span style="'+escape((color?'color:'+color+';':'')+(backgroundColor?'background-color:'+backgroundColor:''))+'">'+markup+'</span>';
    const headingLevel=/^H[1-6]$/.test(element.tagName)?Number(element.tagName[1]):null;
    return note(element,{...htmlBlock(type,sanitize(markup)),...(['start','end','center'].includes(align)?{align}:{}),
      ...(['rtl','ltr','auto'].includes(dir||'')?{dir}:{}),...(headingLevel?{headingLevel}:{})});
  };
  const container=(element:HTMLElement,type:string,head?:HTMLElement)=>{
    const children=paragraphs([...element.childNodes].filter(node=>node!==head));
    const lead=!head&&children[0]?.type==='paragraph'?children.shift():null;
    const block=authored(element,type,head?.innerHTML??lead?.html??'');
    if(children.length)block.children=children;
    return block;
  };
  const paragraphs=(nodes:Iterable<ChildNode>):StructuredBlock[]=>{
    const blocks:StructuredBlock[]=[],inline:string[]=[];
    const listStack:Array<{group:string;level:number;block:StructuredBlock}>=[];
    const flush=()=>{
      if(!inline.length)return;
      const fragment=sanitize(inline.join('').trim());
      if(fragment)blocks.push(htmlBlock('paragraph',fragment));
      inline.length=0;
    };
    for(const node of nodes){
      if(node.nodeType===3){inline.push(escape(node.textContent||''));continue;}
      if(node.nodeType!==1)continue;
      const element=node as HTMLElement;
      const wordList=element.tagName==='P'&&(originalStyles.get(element)||element.getAttribute('style'))?.match(/\bmso-list\s*:\s*(l\d+)\s+level(\d+)\s+(lfo\d+)/i);
      if(wordList){
        flush();
        const level=Number(wordList[2]),group=wordList[1]+':'+wordList[3];
        const marker=Array.from(element.querySelectorAll<HTMLElement>('span')).find(node=>/\bmso-list\s*:\s*Ignore\b/i.test(originalStyles.get(node)||node.getAttribute('style')||''));
        const markerText=marker?.textContent?.trim()||'';
        const type=wordLists.get(wordList[1]+':'+level)==='bullet'||/^[•●○▪◦·\uf0b7]$/.test(markerText)?'bullet':'number';
        if(marker){
          const wrapper=marker.parentElement;
          if(wrapper!==element&&wrapper?.textContent===marker.textContent)wrapper.remove();else marker.remove();
        }
        const block=authored(element,type),ordinal=markerText.match(/^(\d+)[.)]/)?.[1];
        if(type==='number'&&ordinal)block.listOrdinal=Number(ordinal);
        while(listStack.length&&(listStack.at(-1)!.group!==group||listStack.at(-1)!.level>=level))listStack.pop();
        const parent=listStack.at(-1)?.block;
        if(parent)(parent.children??=[]).push(block);else blocks.push(block);
        listStack.push({group,level,block});
        continue;
      }
      listStack.length=0;
      if(element.tagName==='IMG'&&resolveImage){flush();blocks.push(resolveImage(element as HTMLImageElement));continue;}
      if(element.tagName==='IMG'){const alt=element.getAttribute('alt');if(alt)inline.push(escape(alt));continue;}
      if(element.tagName==='TABLE'){flush();blocks.push(table(element as HTMLTableElement));continue;}
      if(element.tagName==='UL'||element.tagName==='OL'){
        flush();
        const ordered=element.tagName==='OL';
        let ordinal=ordered?(element as HTMLOListElement).start:1;
        for(const item of [...element.children].filter(el=>el.tagName==='LI') as HTMLLIElement[]){
          if(ordered&&item.hasAttribute('value'))ordinal=item.value;
          const block=container(item,ordered?'number':'bullet');
          if(ordered){block.listOrdinal=ordinal;ordinal+=element.hasAttribute('reversed')?-1:1;}
          blocks.push(block);
        }
        continue;
      }
      if(blockElements.has(element.tagName)){
        flush();
        if(element.tagName==='DETAILS'){
          const summary=[...element.children].find(child=>child.tagName==='SUMMARY') as HTMLElement|undefined;
          const block=container(element,'toggle',summary);
          blocks.push({...block,titleHtml:block.html,open:element.hasAttribute('open')});
          continue;
        }
        if(element.tagName==='BLOCKQUOTE'||element.tagName==='ASIDE'){blocks.push(container(element,element.tagName==='ASIDE'?'callout':'quote'));continue;}
        if(element.tagName==='HR'){blocks.push(note(element,htmlBlock('paragraph','────────')));continue;}
        if(element.tagName==='PRE'){
          const language=element.querySelector('code')?.className.match(/(?:^|\s)language-([-\w+#]+)(?:\s|$)/)?.[1];
          const holder=element.cloneNode(true) as HTMLElement;
          holder.querySelectorAll('br').forEach(br=>br.replaceWith(doc.createTextNode('\n')));
          blocks.push(note(element,{id:allocateId(),type:'code',codeText:holder.textContent||'',languageMode:language?'DECLARED':'AUTO',...(language?{language}:{})}));
          continue;
        }
        if(element.querySelector('table,img')&&resolveImage){blocks.push(...paragraphs(element.childNodes));continue;}
        const type=element.tagName==='H1'||element.tagName==='H2'?'h2':element.tagName.startsWith('H')?'h3':element.classList.contains('MsoQuote')?'quote':'paragraph';
        blocks.push(authored(element,type));
        continue;
      }
      if(element.querySelector(structuredDescendants)||element.tagName==='DIV'||element.tagName==='SECTION'){flush();blocks.push(...paragraphs(element.childNodes));}
      else inline.push(element.outerHTML);
    }
    flush();
    return blocks;
  };
  function table(element:HTMLTableElement):StructuredBlock{
    const rows=[...element.rows];
    if(!rows.length)throw Error('EXTERNAL_TABLE_ROWS_REQUIRED');
    const occupied=new Map<number,Set<number>>(),sections=new Map<Element,number>();
    const ends=new Map<Element,number>();
    for(const [index,row] of rows.entries()){
      const group=row.parentElement;
      if(!sections.has(group))sections.set(group,sections.size);
      ends.set(group,index+1);
    }
    const positions:Array<{element:HTMLTableCellElement;row:number;column:number;rows:number;columns:number}>=[];
    let columns=0;
    for(const [row,current] of rows.entries()){
      let column=0;
      for(const source of [...current.cells]){
        while(occupied.get(row)?.has(column))column++;
        const end=ends.get(current.parentElement)??rows.length;
        const height=source.rowSpan||end-row,width=source.colSpan||1;
        if(row+height>end)throw Error('EXTERNAL_TABLE_SPAN_INVALID');
        for(let r=row;r<row+height;r++){
          if(!occupied.has(r))occupied.set(r,new Set());
          const used=occupied.get(r)!;
          for(let c=column;c<column+width;c++){
            if(used.has(c))throw Error('EXTERNAL_TABLE_SPAN_OVERLAP');
            used.add(c);
          }
        }
        positions.push({element:source,row,column,rows:height,columns:width});
        columns=Math.max(columns,column+width);column+=width;
      }
    }
    if(!columns)throw Error('EXTERNAL_TABLE_COLUMNS_REQUIRED');
    const block=note(element,createStructuredTable(allocateId(),{rows:rows.length,columns,allocateId})),definition=block.table!;
    if(element.caption?.textContent)definition.caption=element.caption.textContent;
    definition.headerRows=rows.flatMap((row,index)=>row.parentElement?.tagName==='THEAD'||[...row.cells].length>0&&[...row.cells].every(cell=>cell.tagName==='TH')?[definition.rows[index].id]:[]);
    for(const [index,row] of rows.entries()){
      const size=dimensions(row.style.height||row.getAttribute('height'));
      if(size!==undefined)definition.rows[index].size=size;
      const group=row.parentElement;
      definition.rows[index].section={kind:group?.tagName==='THEAD'?'head':group?.tagName==='TFOOT'?'foot':'body',ordinal:sections.get(group)??0};
    }
    const colChildren=[...element.querySelectorAll('col')].filter(item=>item.closest('table')===element);
    for(const [index,col] of colChildren.entries()){
      if(index>=columns)break;
      const size=dimensions(col.style.width||col.getAttribute('width'));
      if(size!==undefined)definition.columns[index].size=size;
    }
    for(const position of positions){
      const {element,row,column}=position,cell=block.children![row*columns+column],style:TableCellStyle={};
      const contents=paragraphs(element.childNodes);
      const namedStyle=[...element.classList].reverse().map(name=>classStyles.get(name)).filter(Boolean);
      const inherit=(property:string)=>element.style.getPropertyValue(property)||namedStyle.find(item=>item?.getPropertyValue(property))?.getPropertyValue(property)||'';
      const dir=element.getAttribute('dir')?.toLowerCase(),scope=element.getAttribute('scope')?.toLowerCase();
      const headers=(element.getAttribute('headers')||'').trim().split(/\s+/).filter(Boolean);
      const semantics:NonNullable<typeof cell.cell.semantics>={};
      if(element.tagName==='TH')semantics.header=true;
      if(scope==='row'||scope==='col'||scope==='rowgroup'||scope==='colgroup')semantics.scope=scope;
      if(element.id)semantics.key=element.id;
      if(headers.length)semantics.headers=headers;
      if(dir==='rtl'||dir==='ltr'||dir==='auto')semantics.direction=dir;
      if(Object.keys(semantics).length)cell.cell.semantics=semantics;
      note(element,cell);
      for(const part of contents){
        if(part.type!=='paragraph')continue;
        if(!part.dir&&(dir==='rtl'||dir==='ltr'||dir==='auto'))part.dir=dir;
      }
      if(contents.length)cell.children=contents;
      const rowElement=element.parentElement;
      const fill=color(inherit('background-color')||rowElement?.style.backgroundColor||element.getAttribute('bgcolor')||'');
      if(fill)style.fill=fill;
      const alignment=inherit('text-align')||element.getAttribute('align')||'',vertical=inherit('vertical-align')||element.getAttribute('valign')||'';
      if(['left','start'].includes(alignment))style.align='start';
      if(['right','end'].includes(alignment))style.align='end';
      if(alignment==='center')style.align='center';
      if(['top','middle','bottom'].includes(vertical))style.vertical=vertical as TableCellStyle['vertical'];
      if(inherit('white-space')==='nowrap')style.wrap=false;
      cell.cell!.style=style;
      const width=position.columns===1?dimensions(element.style.width||element.getAttribute('width')):undefined;
      if(width!==undefined&&definition.columns[column].size===undefined)definition.columns[column].size=width;
      if(position.rows*position.columns>1)definition.merges.push({rowIds:definition.rows.slice(row,row+position.rows).map(item=>item.id),columnIds:definition.columns.slice(column,column+position.columns).map(item=>item.id)});
    }
    return block;
  }
  const blocks=paragraphs(template.content.childNodes);
  if(inline&&blocks.length===1&&blocks[0].type==='paragraph')inline.html=blocks[0].html;
  return explicit||tablesOnly||blocks.length>1||blocks.some(block=>block.type!=='paragraph')?blocks:null;
}

function pipeFields(input:string){
  const source=input.trim(),fields:string[]=[];
  if(!source.includes('|'))return null;
  let value='',codeFence=0;
  for(let index=0;index<source.length;index++){
    const character=source[index];
    if(character==='\\'&&source[index+1]==='|'){value+='|';index++;continue;}
    if(character==='\x60'){
      let run=1;
      while(source[index+run]==='\x60')run++;
      if(!codeFence)codeFence=run;else if(run===codeFence)codeFence=0;
      value+=source.slice(index,index+run);index+=run-1;continue;
    }
    if(character==='|'&&!codeFence){fields.push(value.trim());value='';}else value+=character;
  }
  fields.push(value.trim());
  if(source.startsWith('|'))fields.shift();
  if(source.endsWith('|')&&!source.endsWith('\\|'))fields.pop();
  return fields.length?fields:null;
}

export function readMarkdownTables(text:string,sanitize:(value:string)=>string):StructuredBlock[]|null{
  const lines=text.replace(/\r\n?/g,'\n').split('\n'),result:StructuredBlock[]=[];
  let found=false,fence='',paragraph:string[]=[];
  const emit=()=>{
    if(paragraph.length)result.push(htmlBlock('paragraph',escape(paragraph.join('\n')).replace(/\n/g,'<br>')));
    paragraph=[];
  };
  for(let index=0;index<lines.length;index++){
    const current=lines[index],marker=current.match(/^\s{0,3}(\x60{3,}|~{3,})/);
    if(marker&&(!fence||fence[0]===marker[1][0]&&marker[1].length>=fence.length))fence=fence?'':marker[1];
    const headers=fence?null:pipeFields(current),separators=headers?pipeFields(lines[index+1]||''):null;
    if(!headers||!separators||headers.length!==separators.length||separators.some(value=>!/^:?-{3,}:?$/.test(value))){
      paragraph.push(current);continue;
    }
    const rows=[headers];
    while(index+2<lines.length){
      const next=pipeFields(lines[index+2]);
      if(!next||next.length!==headers.length)break;
      rows.push(next);index++;
    }
    index++;emit();found=true;
    const block=createStructuredTable(id(),{rows:rows.length,columns:headers.length});
    block.table!.headerRows=[block.table!.rows[0].id];
    for(const [row,values] of rows.entries())for(const [column,input] of values.entries()){
      const cell=block.children![row*headers.length+column],separator=separators[column];
      const markup=escape(input).replace(/\x60([^\x60]+)\x60/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
      cell.children=[htmlBlock('paragraph',sanitize(markup))];
      const align=separator.endsWith(':')?(separator.startsWith(':')?'center':'end'):'start';
      cell.cell!.style={align};
    }
    result.push(block);
  }
  emit();
  return found?result:null;
}

export function formatTableClipboard(block:StructuredBlock,format:(children:StructuredBlock[])=>{plain:string;html:string},doc?:Document|null,{nestedPlain=false,plainOnly=false}={}){
  const definition=block.table!;
  const appearanceFor=plainOnly?null:resolveTableAppearance(block,doc);
  const textRows:string[]=[],htmlGroups:Array<{key:string;tag:'thead'|'tbody'|'tfoot';rows:string[]}>=[];
  const cols=plainOnly?'':definition.columns.map(column=>'<col'+(column.size===undefined?'':' style="width:'+column.size+'px"')+'>').join('');
  for(const [index,row] of tableGrid(block).entries()){
    const values:string[]=[],cells:string[]=[],rowId=definition.rows[index].id,rowSize=definition.rows[index].size;
    for(const cell of row){
      const children=cell.contents.map(item=>format(item.children||[]));
      const raw=children.map(item=>item.plain).filter(Boolean).join('\n');
      values.push(!nestedPlain&&/[\t\r\n"]/.test(raw)?'"'+raw.replace(/"/g,'""')+'"':raw);
      if(!appearanceFor)continue;
      const style=appearanceFor(cell.primary),semantics=cell.primary.cell?.semantics;
      const tag=semantics?.header||definition.headerRows?.includes(rowId)?'th':'td';
      const css=['border:1px solid #747c86',style.fill?'background-color:'+style.fill:'',style.align?'text-align:'+(style.align==='start'?'left':style.align==='end'?'right':'center'):'',style.vertical?'vertical-align:'+style.vertical:'',style.wrap===false?'white-space:nowrap':'',
        style.padding===undefined?'':'padding:'+style.padding+'px',...Object.entries(style.borders||{}).map(([edge,border])=>'border-'+edge+':'+border.width+'px '+border.pattern+' '+border.color)
      ].filter(Boolean).join(';');
      const attributes=[
        semantics?.key&&['id',semantics.key],semantics?.scope&&['scope',semantics.scope],
        semantics?.direction&&['dir',semantics.direction],semantics?.headers?.length&&['headers',semantics.headers.join(' ')]
      ].filter(Boolean).map(([name,value])=>' '+name+'="'+escape(value)+'"').join('');
      cells.push('<'+tag+attributes+' rowspan="'+cell.rowSpan+'" colspan="'+cell.columnSpan+'" style="'+escape(css)+'">'+children.map(item=>item.html).filter(Boolean).join('<br>')+'</'+tag+'>');
    }
    textRows.push(values.join('\t'));
    if(!plainOnly){
      const section=definition.rows[index].section,key=section?section.kind+':'+section.ordinal:'body';
      if(htmlGroups.at(-1)?.key!==key)htmlGroups.push({key,tag:section?.kind==='head'?'thead':section?.kind==='foot'?'tfoot':'tbody',rows:[]});
      htmlGroups.at(-1).rows.push('<tr'+(rowSize===undefined?'':' style="height:'+rowSize+'px"')+'>'+cells.join('')+'</tr>');
    }
  }
  const rows=htmlGroups.map(section=>'<'+section.tag+'>'+section.rows.join('')+'</'+section.tag+'>').join('');
  return {plain:textRows.join('\n'),html:plainOnly?'':'<table style="border-collapse:collapse">'+(definition.caption?'<caption>'+escape(definition.caption)+'</caption>':'')+'<colgroup>'+cols+'</colgroup>'+rows+'</table>'};
}


export function readDelimitedValues(text:string,separator:'\t'|','):string[][]|null{
  const rows:string[][]=[];
  let row:string[]=[],field='',inQuotes=false,closedQuote=false;
  let endedWithLineBreak=false;
  const push=()=>{row.push(field);field='';closedQuote=false;};
  for(let index=0;index<text.length;index++){
    const value=text[index];
    if(inQuotes){
      if(value==='"'&&text[index+1]==='"'){field+='"';index++;}
      else if(value==='"'){inQuotes=false;closedQuote=true;}
      else field+=value;
      continue;
    }
    if(value==='"'){
      if(field||closedQuote)return null;
      inQuotes=true;endedWithLineBreak=false;continue;
    }
    if(value===separator){push();endedWithLineBreak=false;continue;}
    if(value==='\n'||value==='\r'){
      if(value==='\r'&&text[index+1]==='\n')index++;
      push();rows.push(row);row=[];endedWithLineBreak=true;continue;
    }
    if(closedQuote)return null;
    field+=value;endedWithLineBreak=false;
  }
  if(inQuotes)return null;
  if(!endedWithLineBreak){push();rows.push(row);}
  const columns=rows[0]?.length||0;
  return columns&&rows.every(item=>item.length===columns)?rows:null;
}

export function readDelimitedTable(text:string,separator:'\t'|','):StructuredBlock[]|null{
  const rows=readDelimitedValues(text,separator),columns=rows?.[0]?.length||0;
  if(!rows||columns<2)return null;
  const block=createStructuredTable(id(),{rows:rows.length,columns});
  for(const [row,cells] of rows.entries())for(const [column,value] of cells.entries()){
    const item=block.children![row*columns+column];
    item.children=[htmlBlock('paragraph',escape(value).replace(/\r\n?|\n/g,'<br>'))];
  }
  return [block];
}

export function formatDelimitedTable(block:StructuredBlock,separator:'\t'|',',doc:Document,selected?:ReadonlySet<string>,{calculated=false}={}){
  let rows=block.table!.rows,columns=block.table!.columns;
  if(selected?.size){
    const cells=block.children!.filter(item=>selected.has(item.id));
    if(!cells.length||cells.length!==selected.size)throw Error('TABLE_CELL_UNAVAILABLE');
    const scoped=(axis:typeof rows,ids:Set<string>)=>{
      const first=axis.findIndex(entry=>ids.has(entry.id));
      let last=axis.length-1;
      while(last>first&&!ids.has(axis[last].id))last--;
      return axis.slice(first,last+1);
    };
    rows=scoped(rows,new Set(cells.map(item=>item.cell!.rowId)));
    columns=scoped(columns,new Set(cells.map(item=>item.cell!.columnId)));
  }
  const cells=new Map(block.children!.map(item=>[JSON.stringify([item.cell!.rowId,item.cell!.columnId]),item]));
  const values=calculated&&block.children!.some(cell=>cell.cell?.formula&&(!selected?.size||selected.has(cell.id)))
    ?calculateTableValues(block,part=>tableBlockText(doc,part)):null;
  const template=doc.createElement('template');
  const raw=(item:StructuredBlock):string=>{
    if(item.type==='code')return item.codeText||'';
    if(item.type==='image')return [item.image?.alt,item.image?.caption].filter(Boolean).join('\n');
    if(item.type==='table')return formatDelimitedTable(item,separator,doc,undefined,{calculated});
    template.innerHTML=item.titleHtml??item.html??escape(item.title||'');
    for(const br of template.content.querySelectorAll('br'))br.replaceWith(doc.createTextNode('\n'));
    const text=template.content.textContent||'';
    return [text,...(item.children||[]).map(raw)].filter(Boolean).join('\n');
  };
  const field=(value:string)=>{
    // Delimited exports open as literal text in spreadsheets, including
    // untrusted formula-looking values authored in an ordinary paragraph.
    const literal=/^[\s]*[=+\-@]/.test(value)&&!/^[-+]?\d+(?:\.\d+)?$/.test(value)?'\''+value:value;
    return literal.includes(separator)||/["\r\n]/.test(literal)?'"'+literal.replace(/"/g,'""')+'"':literal;
  };
  return rows.map(row=>columns.map(column=>{
    const cell=cells.get(JSON.stringify([row.id,column.id]));
    if(selected?.size&&!selected.has(cell?.id||''))return '';
    if(values&&cell?.cell?.formula){
      const result=values.get(cell.id)!;
      return result.state==='ready'?field(String(result.value)):result.state==='empty'?'':result.code;
    }
    return field((cell?.children||[]).map(raw).join('\n'));
  }).join(separator)).join('\r\n');
}
