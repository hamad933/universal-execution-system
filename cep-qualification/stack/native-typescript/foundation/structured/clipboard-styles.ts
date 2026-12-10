// Clipboard fragments stay in a template. These declarations are never attached
// as a stylesheet, and only the properties carried by the Structured model enter it.
const properties=['color','background-color','font-weight','font-style','text-decoration-line','direction',
  'text-align','vertical-align','white-space','width','height','padding','border','border-top','border-right','border-bottom','border-left'];
const color=/^(?:#[\da-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d.,%+\- /]+\)|color\(srgb\s+[-+\d.%\s/]+\)|[a-z]{3,20})$/i;
const valid=(property:string,value:string)=>value&&
  !/(?:url|expression|javascript|vbscript|var|attr)\s*\(/i.test(value)&&
  (/color$/.test(property)?color.test(value):/^[#\w.%,()+\-/\s]+$/.test(value));
type Rule={selector:string;weight:number;style:CSSStyleDeclaration};

function clipboardRules(fragment:DocumentFragment){
  const rules:Rule[]=[];
  if(typeof CSSStyleSheet==='undefined'||!CSSStyleSheet.prototype.replaceSync)return rules;
  let sourceSize=0;
  for(const source of fragment.querySelectorAll('style')){
    const css=source.textContent||'';
    sourceSize+=css.length;
    if(sourceSize>512*1024)break;
    const sheet=new CSSStyleSheet();
    sheet.replaceSync(css);
    for(const rule of sheet.cssRules){
      if(!(rule instanceof CSSStyleRule))continue;
      for(const part of rule.selectorText.split(',')){
        const selector=part.trim();
        if(selector.length>160||!/^[-\w.#]+(?:\s*(?:>|\s)\s*[-\w.#]+)*$/.test(selector))continue;
        const weight=(selector.match(/#/g)?.length||0)*10000+(selector.match(/\./g)?.length||0)*100+
          (selector.match(/(?:^|[\s>])[a-z]/gi)?.length||0);
        rules.push({selector,weight,style:rule.style});
        if(rules.length===2048)return rules;
      }
    }
  }
  return rules;
}

type Marks={ink?:string;highlight?:string;weight?:string;italic?:string;line?:string;dir?:string;space?:string};
export function normalizeClipboardStyles(fragment:DocumentFragment){
  const originalStyles=new WeakMap<Element,string>();
  if(!fragment.querySelector('style,[style],font[color],[bgcolor],mark'))return originalStyles;
  const rules=clipboardRules(fragment),doc=fragment.ownerDocument;
  const pending:Array<{node:ChildNode;parent:Marks}>=Array.from(fragment.childNodes,node=>({node,parent:{}})).reverse();
  const replacedSemantics:HTMLElement[]=[];
  while(pending.length){
    const {node,parent}=pending.pop()!;
    if(node.nodeType===3){
      if(!node.nodeValue||!Object.values(parent).some(Boolean)||!node.nodeValue.trim()&&!node.parentElement?.closest('p,li,td,th,span,a'))continue;
      const span=doc.createElement('span');
      if(parent.ink)span.style.color=parent.ink;
      if(parent.highlight)span.style.backgroundColor=parent.highlight;
      if(parent.weight)span.style.fontWeight=parent.weight;
      if(parent.italic)span.style.fontStyle=parent.italic;
      if(parent.line)span.style.textDecorationLine=parent.line;
      if(parent.space==='pre-wrap'||parent.space==='break-spaces')span.style.whiteSpace=parent.space;
      const mark=parent.dir==='ltr'||parent.dir==='rtl'?doc.createElement('bdi'):null;
      if(mark){mark.dir=parent.dir;mark.append(span);}
      node.replaceWith(mark||span);span.append(node);
      continue;
    }
    if(node.nodeType!==1)continue;
    const element=node as HTMLElement;
    if(element.matches('script,style,iframe,object,embed,svg,math,template,link,meta,title,pre'))continue;
    const original=element.getAttribute('style');
    if(original)originalStyles.set(element,original);
    const winners=new Map<string,{value:string;weight:number}>();
    const offer=(property:string,value:string,weight:number)=>{
      if(valid(property,value)&&weight>=(winners.get(property)?.weight??-1))winners.set(property,{value,weight});
    };
    const offerStyle=(style:CSSStyleDeclaration,weight:number)=>{
      for(const property of properties)offer(property,style.getPropertyValue(property).trim(),weight+(style.getPropertyPriority(property)==='important'?1e8:0));
    };
    if(element.tagName==='FONT')offer('color',element.getAttribute('color')||'',0);
    offer('background-color',element.getAttribute('bgcolor')||'',0);
    for(const rule of rules){try{if(element.matches(rule.selector))offerStyle(rule.style,rule.weight+1);}catch{/* Ignore malformed external selectors. */}}
    offerStyle(element.style,1e7);
    const value=(name:string)=>winners.get(name)?.value;
    for(const [property,{value}] of winners)element.style.setProperty(property,value);
    const semantic=element.localName;
    const semanticWeight=/^(strong|b)$/.test(semantic)?'bold':undefined;
    const semanticItalic=/^(em|i)$/.test(semantic)?'italic':undefined;
    const semanticLine=semantic==='u'?'underline':/^(s|strike|del)$/.test(semantic)?'line-through':undefined;
    if(semanticWeight||semanticItalic||semanticLine||semantic==='font'||semantic==='mark')replacedSemantics.push(element);
    const ownInk=value('color');
    const ink=ownInk&&/^(?:inherit|currentcolor|unset)$/i.test(ownInk)?parent.ink:ownInk??parent.ink;
    const rawHighlight=value('background-color');
    const ownHighlight=rawHighlight&&/^currentcolor$/i.test(rawHighlight)?ink:rawHighlight&&/^inherit$/i.test(rawHighlight)?parent.highlight:rawHighlight;
    const cellSurface=/^(TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|COL|COLGROUP)$/.test(element.tagName);
    const next:Marks={ink,
      highlight:!cellSurface&&ownHighlight&&ownHighlight!=='transparent'?ownHighlight:semantic==='mark'?'yellow':parent.highlight,
      weight:value('font-weight')??semanticWeight??parent.weight,italic:value('font-style')??semanticItalic??parent.italic,
      line: ['underline','line-through'].filter(mark=>[parent.line,value('text-decoration-line'),semanticLine].some(line=>line?.split(/\s+/).includes(mark))).join(' ') || undefined,dir:value('direction')??element.getAttribute('dir')??parent.dir,
      space:value('white-space')??parent.space};
    if(next.dir==='ltr'||next.dir==='rtl')element.dir=next.dir;
    for(let child=element.lastChild;child;child=child.previousSibling)pending.push({node:child,parent:next});
    if(!cellSurface){for(const property of ['color','background-color','font-weight','font-style','text-decoration-line'])element.style.removeProperty(property);}
  }
  for(const element of replacedSemantics)element.replaceWith(...element.childNodes);
  return originalStyles;
}
