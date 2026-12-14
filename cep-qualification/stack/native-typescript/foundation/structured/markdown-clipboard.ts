import type {Marked as BuildMarked} from 'marked';
import {createStructuredMarkdownParser} from './markdown-content.js';
import {readStructuredHTML} from './table-clipboard.js';
import {inlineText} from './inline-position.js';
import {readEditableCodeText} from './code-block.js';
import {resolveStructuredShorthand} from './shorthand.js';

const browserMarkedPath='../../vendor/marked/marked.mjs';

export async function readMarkdownClipboard(text:string,doc:Document,sanitize:(html:string)=>string){
  const {Marked}:{Marked:typeof BuildMarked}=await import(browserMarkedPath);
  const html=createStructuredMarkdownParser(Marked).parse(text.replace(/^\uFEFF/,''),{async:false});
  return readStructuredHTML(html,doc,sanitize,{explicit:true});
}

// A cheap admission prefilter only. Marked's actual tokens decide whether text is Markdown.
export function potentialClipboardMarkdown(text){return /\$|\\\(|[#*_~`\[\]<>|]|(?:^|\n)\s*(?:[-+]|\d+[.)])\s|(?:^|\n)\s*[-=]{3,}\s*(?:\n|$)| {2}\n/.test(text);}
export function clipboardHTMLIsSourceWrapper(html:string,text:string,doc:Document){
 if(!html)return true;const template=doc.createElement('template');template.innerHTML=html;
 for(const el of template.content.querySelectorAll<HTMLElement>('*')){if(!['DIV','P','SPAN','BR','PRE'].includes(el.tagName))return false;
  for(const attr of Array.from(el.attributes)){if(attr.name!=='style')return false;for(const property of Array.from(el.style))if(property!=='white-space')return false;}
 }
 return readEditableCodeText(template.content)===text.replace(/\r\n?/g,'\n');
}
export async function readAutomaticMarkdownClipboard(text,doc,sanitize,{force=false}={}){
 const {Marked}=await import(browserMarkedPath),source=text.replace(/^\uFEFF/,''),parser=createStructuredMarkdownParser(Marked);
 if(!force&&resolveStructuredShorthand({key:' ',beforeText:source}))return null;
 const tokens=parser.lexer(source);let semantic=false,unresolvedImage=false;
 parser.walkTokens(tokens,token=>{const raw=String(token.raw||'');if(['heading','table','list','blockquote','hr','strong','em','del','codespan','br','cepInlineMath','cepDisplayMath'].includes(token.type)||token.type==='code'&&/^\s*(?:`{3,}|~{3,})/.test(raw)||token.type==='link'&&/^\[/.test(raw))semantic=true;if(token.type==='image')unresolvedImage=true;});
 // Unadmitted remote images must not silently lose their URL or fetch on paste.
 if(unresolvedImage||!force&&!semantic&&!admissibleRichMarkdownIsland(source,doc))return null;
 const blocks=readStructuredHTML(parser.parser(tokens),doc,sanitize,{explicit:true});
 if(!blocks?.length)return null;
 return blocks.length===1&&blocks[0].type==='paragraph'&&!blocks[0].children?.length?{kind:'inline',html:blocks[0].html}:{kind:'blocks',blocks};
}

const escapeText=(text:string)=>text.replace(/[\\\x60*_[\]~<>|]/g,'\\$&');
const fence=(text:string,minimum:number)=>'\x60'.repeat([...text.matchAll(/\x60+/g)].reduce((width,match)=>Math.max(width,match[0].length+1),minimum));
const privateLink=/^(?:https?:\/\/(?:localhost|127(?:\.\d+){3}|\[::1\])(?:[/:]|$)|\/\/)/i;

// Markdown cannot express every CEP structure without loss. Use a restricted,
// single-line HTML island only when ordinary GFM cannot preserve the data.
const activeElements='script,style,iframe,object,embed,svg,math,template,link,meta,title,applet,frame,noscript,base,form,input,button,textarea,select';
const allowedHTML=new Set('p div section h1 h2 h3 h4 h5 h6 strong b em i s del strike u code pre br hr ol ul li blockquote aside details summary table caption colgroup col thead tbody tfoot tr th td a span mark bdi'.split(' '));
const styleNames=new Set('color background-color white-space text-align vertical-align font-weight font-style text-decoration-line width height padding border border-top border-right border-bottom border-left border-collapse'.split(' '));
const publicHref=(href:string)=>{
  if(privateLink.test(href))return false;
  if(/^(?:\/(?!\/)|#)/.test(href))return true;
  if(!/^https?:\/\//i.test(href))return false;
  try{const host=new URL(href).hostname.toLowerCase().replace(/\.$/,'');return host!=='localhost'&&!host.endsWith('.localhost')&&!host.startsWith('127.')&&host!=='[::1]'&&host!=='0.0.0.0';}catch{return false;}
};
const semanticHTMLAttribute=(tag:string,name:string,value:string)=>
  tag==='span'&&name==='data-cep-math'&&/^(?:inline|display)$/.test(value)||
  (tag==='th'||tag==='td')&&(
    name==='scope'&&/^(?:row|col|rowgroup|colgroup)$/.test(value)||
    name==='id'&&/^[^\s"'<>]+$/.test(value)||
    name==='headers'&&/^[^"'<>]+$/.test(value)
  );
function markdownHTMLIsland(element:HTMLElement,doc:Document){
  const clone=element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(activeElements).forEach(node=>node.remove());
  clone.querySelectorAll('img').forEach(image=>image.replaceWith(doc.createTextNode(image.alt)));
  for(const node of [clone,...Array.from(clone.querySelectorAll<HTMLElement>('*'))]){
    const tag=node.localName;
    if(!allowedHTML.has(tag)){node.replaceWith(...Array.from(node.childNodes));continue;}
    for(const attribute of [...node.attributes]){
      const {name,value}=attribute;
      if(name==='style'){
        const safe:string[]=[];
        for(const property of Array.from(node.style)){
          const val=node.style.getPropertyValue(property);
          if(styleNames.has(property)&&/^[#%(),.\-+\w\s/]+$/.test(val)&&!/(?:url|expression|javascript|vbscript|attr|var)\s*\(/i.test(val))safe.push(property+':'+val);
        }
        if(safe.length)node.setAttribute('style',safe.join(';'));else node.removeAttribute('style');
        continue;
      }
      const admit=semanticHTMLAttribute(tag,name,value)||name==='dir'&&/^(rtl|ltr|auto)$/.test(value)||
        name==='href'&&tag==='a'&&publicHref(value)||
        name==='class'&&tag==='code'&&/^(?:inline-code|language-[-\w+#]+)$/.test(value)||
        name==='open'&&tag==='details'||name==='reversed'&&tag==='ol'||
        name==='start'&&tag==='ol'&&/^-?\d+$/.test(value)||
        name==='value'&&tag==='li'&&/^-?\d+$/.test(value)||
        ['rowspan','colspan','span','width','height'].includes(name)&&['td','th','col','tr'].includes(tag)&&/^\d+(?:\.\d+)?(?:px|pt|%)?$/.test(value);
      if(!admit)node.removeAttribute(name);
    }
  }
  // A blank line terminates a GFM HTML block. Numeric references retain
  // literal line breaks, including blank code lines, inside the HTML island.
  return clone.outerHTML.replace(/\r\n?|\n/g,'&#10;')+'\n\n';
}

/** Recognize the restricted rich HTML islands emitted by this clipboard owner.
 * Ordinary text and generic wrappers remain literal; unsupported/active markup
 * cannot become a new automatic admission route. The existing sanitizer and
 * structured importer still own every admitted element. */
function admissibleRichMarkdownIsland(source:string,doc:Document){
  if(!/<\/(?:p|div|section|h[1-6]|span|mark|bdi|ol|ul|blockquote|aside|details|table|pre|strong|b|em|i|s|del|strike|u)\s*>/i.test(source))return false;
  const template=doc.createElement('template');template.innerHTML=source;
  const elements=Array.from(template.content.querySelectorAll<HTMLElement>('*'));
  if(!elements.length||template.content.querySelector(activeElements+',img'))return false;
  let rich=false;
  for(const node of elements){
    const tag=node.localName;if(!allowedHTML.has(tag))return false;
    if(['mark','bdi','details','aside','table','strong','b','em','i','s','del','strike','u'].includes(tag))rich=true;
    for(const {name,value} of Array.from(node.attributes)){
      if(name==='style'){
        if(!node.style.length)return false;
        for(const property of Array.from(node.style)){
          const val=node.style.getPropertyValue(property);
          if(!styleNames.has(property)||!/^[#%(),.\-+\w\s/]+$/.test(val)||/(?:url|expression|javascript|vbscript|attr|var)\s*\(/i.test(val))return false;
          if(['color','background-color','font-weight','font-style','text-decoration-line','text-align','white-space'].includes(property))rich=true;
        }
        continue;
      }
      if(name==='dir'&&/^(rtl|ltr|auto)$/.test(value)){rich=true;continue;}
      if(semanticHTMLAttribute(tag,name,value)){rich=true;continue;}
      if(!(name==='href'&&tag==='a'&&publicHref(value)||
        name==='class'&&tag==='code'&&/^(?:inline-code|language-[-\w+#]+)$/.test(value)||
        name==='open'&&tag==='details'||name==='reversed'&&tag==='ol'||
        name==='start'&&tag==='ol'&&/^-?\d+$/.test(value)||
        name==='value'&&tag==='li'&&/^-?\d+$/.test(value)||
        ['rowspan','colspan','span','width','height'].includes(name)&&['td','th','col','tr'].includes(tag)&&/^\d+(?:\.\d+)?(?:px|pt|%)?$/.test(value)))return false;
    }
  }
  return rich;
}

const richInlineSelector='[dir],[style],[data-cep-math],mark,bdi';
function orderedListNeedsHTML(element:HTMLOListElement){
  if(element.hasAttribute('reversed')||element.start<0)return true;
  let expected=element.start;
  for(const item of Array.from(element.children).filter(child=>child.tagName==='LI') as HTMLLIElement[]){
    if(item.hasAttribute('value')&&item.value!==expected)return true;
    expected++;
  }
  return false;
}

export function clipboardHTMLToMarkdown(html:string,doc:Document){
  const template=doc.createElement('template');
  template.innerHTML=html;
  // Mark every rich descendant and its ancestry once. Repeated descendant
  // scans and discarded HTML island clones are quadratic in nested content.
  const richNodes=new WeakSet();
  for(const element of template.content.querySelectorAll(richInlineSelector)){
    let current=element;
    while(!richNodes.has(current)){
      richNodes.add(current);
      const parent=current.parentElement;if(!parent)break;current=parent;
    }
  }
  const pieces=new Map<Node,string>();
  const pending=[{node:template.content as Node,expanded:false}];
  while(pending.length){
    const {node,expanded}=pending.pop()!;
    if(node.nodeType===1&&(node as Element).matches(activeElements)){pieces.set(node,'');continue;}
    // A rich island already serializes its complete sanitized subtree.
    // Do not visit children whose Markdown would be discarded.
    if(!expanded&&node.nodeType===1){
      const element=node as HTMLElement,tag=element.tagName;
      if((tag==='P'||/^H[1-6]$/.test(tag)||tag==='BLOCKQUOTE'||tag==='UL'||tag==='OL'||tag==='DIV')&&richNodes.has(element)){pieces.set(node,markdownHTMLIsland(element,doc));continue;}
      if(['SPAN','MARK','BDI','STRONG','B','EM','I','U','A','S'].includes(tag)&&element.matches(richInlineSelector)){pieces.set(node,markdownHTMLIsland(element,doc).trimEnd());continue;}
    }
    if(!expanded&&node.hasChildNodes()&&node.nodeType!==3){
      pending.push({node,expanded:true});
      for(let child=node.lastChild;child;child=child.previousSibling)pending.push({node:child,expanded:false});
      continue;
    }
    if(node.nodeType===3){pieces.set(node,escapeText(node.nodeValue||''));continue;}
    const element=node as HTMLElement,tag=element.tagName;
    const contents=Array.from(node.childNodes,child=>pieces.get(child)||'').join('');
    let value=contents;
    if(tag==='P')value=contents.replace(/^([#>\-+]|\d+[.)])(?=\s)/,marker=>/^\d/.test(marker)?marker.slice(0,-1)+'\\'+marker.slice(-1):'\\'+marker)+'\n\n';
    else if(/^H[1-6]$/.test(tag))value='#'.repeat(Number(tag[1]))+' '+contents.trimEnd()+'\n\n';
    else if(tag==='STRONG'||tag==='B')value='**'+contents+'**';
    else if(tag==='EM'||tag==='I')value='*'+contents+'*';
    else if(tag==='S'||tag==='DEL')value='~~'+contents+'~~';
    else if(tag==='U')value='<u>'+contents+'</u>';
    else if(tag==='BR')value='  \n';
    else if(tag==='HR')value='---\n\n';
    else if(tag==='LI'){
      value='';
      for(const child of node.childNodes){
        if(value&&!value.endsWith('\n')&&/^(?:UL|OL|P|BLOCKQUOTE|PRE|DETAILS|TABLE)$/.test(child.nodeName))value+='\n';
        value+=pieces.get(child)||'';
      }
    }
    else if(tag==='A'){
      const href=element.getAttribute('href');
      if(href&&publicHref(href))value='['+contents+'](<'+href.replace(/[<>\n\r]/g,c=>encodeURIComponent(c))+'>)';
    }else if(tag==='CODE'){
      const raw=element.textContent||'',marker=fence(raw,1);
      const pad=/^[\x60 ]|[\x60 ]$/.test(raw)&&raw.trim()?' ':'';
      value=marker+pad+raw+pad+marker;
    }else if(tag==='PRE'||element.getAttribute?.('data-cep-code')==='true'){
      const raw=inlineText(element);
      const marker=fence(raw,3),language=element.querySelector('code')?.className.match(/(?:^|\s)language-([-\w+#]+)(?:\s|$)/)?.[1]||'';
      value=marker+language+'\n'+raw+(raw.endsWith('\n')?'':'\n')+marker+'\n\n';
    }else if(tag==='OL'&&orderedListNeedsHTML(element as HTMLOListElement)){
      value=markdownHTMLIsland(element,doc);
    }else if(tag==='UL'||tag==='OL'){
      const ordered=tag==='OL';
      let ordinal=ordered?(element as HTMLOListElement).start:1;
      value=Array.from(element.children,item=>{
        if(ordered&&item.hasAttribute('value'))ordinal=(item as HTMLLIElement).value;
        const marker=ordered?String(ordinal++)+'. ':'- ';
        const lines=(pieces.get(item)||'').trimEnd().split('\n');
        return marker+lines[0]+lines.slice(1).map(line=>'\n'+(line?' '.repeat(marker.length)+line:'')).join('');
      }).join('\n')+'\n\n';
    }else if(tag==='ASIDE'||tag==='DETAILS'){
      value=markdownHTMLIsland(element,doc);
    }else if(tag==='BLOCKQUOTE'){
      value=contents.trimEnd().split('\n').map(line=>line?'> '+line:'>').join('\n')+'\n\n';
    }else if(tag==='IMG'){
      value=escapeText((element as HTMLImageElement).alt);
    }else if(tag==='TABLE'){
      const table=element as HTMLTableElement,rows=Array.from(table.rows);
      const simple=rows.length>0&&rows.slice(1).every(row=>Array.from(row.cells).every(cell=>cell.tagName==='TD')&&row.parentElement?.tagName!=='THEAD')&&!table.caption&&!richNodes.has(table)&&Array.from(rows[0].cells).every(cell=>cell.tagName==='TH')&&rows.every(row=>row.cells.length===rows[0].cells.length&&Array.from(row.cells).every(cell=>cell.rowSpan===1&&cell.colSpan===1&&!cell.querySelector('table,img,pre,ul,ol,blockquote,details,aside,br')&&cell.querySelectorAll('p,div').length<=1&&!Array.from(cell.querySelectorAll('code,a')).some(node=>(node.textContent||'').includes('|')||(node.getAttribute('href')||'').includes('|'))));
      if(simple){
        const lines=rows.map(row=>'| '+Array.from(row.cells,cell=>(pieces.get(cell)||'').trim().replace(/\s*\n+\s*/g,' ')).join(' | ')+' |');
        lines.splice(1,0,'| '+Array.from(rows[0].cells,cell=>cell.style.textAlign==='center'?':---:':cell.style.textAlign==='right'?'---:':'---').join(' | ')+' |');
        value=lines.join('\n')+'\n\n';
      }else{
        value=markdownHTMLIsland(table,doc);
      }
    }
    pieces.set(node,value);
    if(tag!=='TR'&&tag!=='THEAD'&&tag!=='TBODY'&&tag!=='TFOOT')
      for(const child of node.childNodes)pieces.delete(child);
  }
  return (pieces.get(template.content)||'').trimEnd();
}
