import {sameAuthoredColor} from '../global/preferences/editor-palette.js';
import Prism from './vendor/prism-grammar.js';
interface StructuredCodePreferences {codeSyntax?:string;codeFocusLines?:boolean;codeLineNumbers?:boolean;codeWrap?:string;codeShowCopyControls?:boolean}
const escape=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const escapeAttribute=value=>escape(value).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export const editableCodeMarkup=(raw,markup)=>markup+(String(raw).endsWith('\n')?'<br data-caret-sentinel="true">':'');
const nativeCodeDocuments=new WeakMap<Document,any>();
const grammarWorkLimit=200000;
const nativeCodeSyntax=(raw)=>String(raw).length>=16000&&typeof globalThis.document!=='undefined'&&!!(globalThis as any).CSS?.highlights&&typeof (globalThis as any).Highlight==='function'&&typeof (globalThis as any).StaticRange==='function';
/** Dense editable code keeps a small DOM. Syntax is painted by the browser's
 * range-highlighting layer; canonical code, authored formats and rich copy keep
 * their existing owners. Unsupported browsers use the same span renderer. */
export function renderEditableStructuredCode(raw,language,preferences:StructuredCodePreferences={},annotations=[]){
 return editableCodeMarkup(raw,renderStructuredCodeWithAnnotations(raw,language,nativeCodeSyntax(raw)?{...preferences,codeSyntax:'off'}:preferences,annotations));
}
function publishNativeCodeSyntax(doc:Document,state:any){
 const win:any=doc.defaultView,combined=new Map<string,any>();
 for(const record of state.roots.values())for(const [name,group] of record.groups){let target=combined.get(name);if(!target){target={...group,ranges:[]};combined.set(name,target);}for(const range of group.ranges)target.ranges.push(range);}
 for(const name of state.names)if(!combined.has(name))win.CSS.highlights.delete(name);
 const rules=[];state.names=new Set(combined.keys());
 for(const [name,group] of combined){const highlight=new win.Highlight();for(const range of group.ranges)highlight.add(range);highlight.priority=group.authored?2:0;win.CSS.highlights.set(name,highlight);rules.push(`::highlight(${name}){color:${group.color}}`);if(!group.authored)rules.push(`html[data-theme="light"] ::highlight(${name}){color:${CODE_SYNTAX_LIGHT_COLORS[group.kind]||group.color}}`);}
 const css=rules.join('\n');if(state.style.textContent!==css)state.style.textContent=css;
}
function nativeCodeBounds(element,record){
 const doc=element.ownerDocument,win=doc.defaultView,rect=element.getBoundingClientRect();let top=0,bottom=win.innerHeight;
 for(let parent=element.parentElement;parent&&parent!==doc.body;parent=parent.parentElement){if(/auto|scroll|hidden|clip/.test(win.getComputedStyle(parent).overflowY)){const box=parent.getBoundingClientRect();top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);}}
 top=Math.max(top,rect.top);bottom=Math.min(bottom,rect.bottom);if(bottom<=top)return {start:0,end:0};
 const gutter=[...element.parentElement.children].find(node=>node.classList.contains('structured-code-gutter')),lines=gutter?.children;
 let first=0,last=record.lineStarts.length-1;
 if(lines?.length===record.lineStarts.length){
  let low=0,high=lines.length-1;while(low<high){const mid=(low+high)>>1;if(lines[mid].getBoundingClientRect().bottom<top)low=mid+1;else high=mid;}first=low;
  low=first;high=lines.length-1;while(low<high){const mid=(low+high+1)>>1;if(lines[mid].getBoundingClientRect().top>bottom)high=mid-1;else low=mid;}last=low;
 }else{const height=parseFloat(win.getComputedStyle(element).lineHeight)||20;first=Math.max(0,Math.floor((top-rect.top)/height));last=Math.min(last,Math.ceil((bottom-rect.top)/height));}
 return {start:record.lineStarts[Math.max(0,first-12)]||0,end:record.lineStarts[Math.min(record.lineStarts.length,last+14)]??record.raw.length};
}
function projectNativeCodeSyntax(element,record){
 if(element.dataset.composing==='true'||record.nodes.some(row=>!row.node.isConnected)||element.textContent.length!==record.raw.length)return false;
 const bounds=nativeCodeBounds(element,record),signature=bounds.start+':'+bounds.end;if(signature===record.viewport)return false;record.viewport=signature;
 const doc=element.ownerDocument,nodes=record.nodes,groups=new Map<string,any>();record.groups=groups;if(bounds.end<=bounds.start)return true;
 const windowStart=record.raw.length>grammarWorkLimit?Math.max(0,bounds.start-2048):0;
 const windowEnd=record.raw.length>grammarWorkLimit?Math.min(record.raw.length,bounds.end+2048):record.raw.length;
 const parseWindow=()=>syntaxTokens(record.raw.slice(windowStart,windowEnd),record.language).map(({kind,start,end})=>({kind,start:start+windowStart,end:end+windowStart}));
 const tokens=record.raw.length>grammarWorkLimit?parseWindow():(record.tokens??=parseWindow());
 const point=offset=>{let low=0,high=nodes.length-1;while(low<high){const mid=(low+high)>>1;if(nodes[mid].end<offset)low=mid+1;else high=mid;}return {node:nodes[low].node,offset:Math.max(0,Math.min(offset-nodes[low].start,nodes[low].node.textContent.length))};};
 const add=(name,kind,color,start,end,authored=false)=>{start=Math.max(start,bounds.start);end=Math.min(end,bounds.end);if(end<=start)return;let group=groups.get(name);if(!group){group={kind,color,authored,ranges:[]};groups.set(name,group);}const first=point(start),last=point(end),range=new (doc.defaultView as any).StaticRange({startContainer:first.node,startOffset:first.offset,endContainer:last.node,endOffset:last.offset});group.ranges.push(range);};
 let pending:any=null;const flush=()=>{if(pending)add('cep-code-'+pending.kind,pending.kind,CODE_SYNTAX_COLORS[pending.kind],pending.start,pending.end);pending=null;};
 for(const token of tokens){if(token.end<=bounds.start)continue;if(token.start>=bounds.end)break;if(!CODE_SYNTAX_COLORS[token.kind]){flush();continue;}if(pending?.kind===token.kind&&pending.end===token.start)pending.end=token.end;else{flush();pending={...token};}}flush();
 for(const annotation of record.annotations||[])if(annotation.kind==='color'){const color=safeAuthoredCodeColor(annotation.value);if(color)add('cep-code-authored-'+color.replace(/[^a-z0-9-]/gi,'-'),'authored',color,annotation.start,annotation.end,true);}
 return true;
}
function updateNativeCodeSyntax(element,raw,language,preferences,annotations){
 const doc=element.ownerDocument;let state=nativeCodeDocuments.get(doc);
 if(!nativeCodeSyntax(raw)||preferences.codeSyntax==='off'||language==='text'){
  delete element.dataset.nativeCodeSyntax;if(state?.roots.delete(element))publishNativeCodeSyntax(doc,state);return;
 }
 if(!state){
  const style=doc.createElement('style');style.dataset.nativeCodeSyntax='true';doc.head.append(style);state={roots:new Map(),names:new Set(),style,queued:false,frame:0};nativeCodeDocuments.set(doc,state);
  state.refresh=()=>{if(state.frame)return;state.frame=doc.defaultView.requestAnimationFrame(()=>{state.frame=0;let changed=false;for(const [root,record] of state.roots)if(root.isConnected&&projectNativeCodeSyntax(root,record))changed=true;if(changed)publishNativeCodeSyntax(doc,state);});};
  doc.addEventListener('scroll',state.refresh,true);doc.defaultView.addEventListener('resize',state.refresh);doc.addEventListener('structured-code-geometry',state.refresh,true);
  state.observer=new MutationObserver(()=>{if(state.queued)return;state.queued=true;queueMicrotask(()=>{state.queued=false;let removed=false;for(const root of state.roots.keys())if(!root.isConnected){state.roots.delete(root);removed=true;}if(removed)publishNativeCodeSyntax(doc,state);if(!state.roots.size){state.observer.disconnect();doc.removeEventListener('scroll',state.refresh,true);doc.defaultView.removeEventListener('resize',state.refresh);doc.removeEventListener('structured-code-geometry',state.refresh,true);if(state.frame)doc.defaultView.cancelAnimationFrame(state.frame);state.style.remove();if(nativeCodeDocuments.get(doc)===state)nativeCodeDocuments.delete(doc);}});});state.observer.observe(doc.body,{childList:true,subtree:true});
 }
 const walker=doc.createTreeWalker(element,NodeFilter.SHOW_TEXT),nodes=[];let node,total=0;while(node=walker.nextNode()){if(!node.textContent.length)continue;nodes.push({node,start:total,end:total+node.textContent.length});total+=node.textContent.length;}
 if(!nodes.length||total!==raw.length){if(state.roots.delete(element))publishNativeCodeSyntax(doc,state);return;}
 const annotationKey=JSON.stringify(annotations),prior=state.roots.get(element);if(prior?.raw===raw&&prior.language===language&&prior.annotationKey===annotationKey&&prior.first===nodes[0].node&&prior.last===nodes.at(-1).node)return;
 const lineStarts=[0];for(let index=raw.indexOf('\n');index>=0;index=raw.indexOf('\n',index+1))lineStarts.push(index+1);
 const record={raw,language,annotations,annotationKey,nodes,lineStarts,first:nodes[0].node,last:nodes.at(-1).node,groups:new Map(),viewport:null,tokens:prior?.raw===raw&&prior.language===language?prior.tokens:null};state.roots.set(element,record);element.dataset.nativeCodeSyntax='true';projectNativeCodeSyntax(element,record);publishNativeCodeSyntax(doc,state);state.refresh();
}
/** Read browser editing line boxes without CSS-dependent innerText double breaks. */
export function readEditableCodeText(element):string{
  const read=parent=>{
    let text='',seen=false,previousBlock=false;
    for(const child of parent.childNodes){
      if(child.nodeType===3){const value=child.textContent||'';if(value){if(previousBlock&&!text.endsWith('\n'))text+='\n';text+=value;seen=true;previousBlock=false;}continue;}
      if(child.nodeType!==1||child.hasAttribute('data-caret-sentinel'))continue;
      if(child.tagName==='BR'){if(parent.childNodes.length!==1)text+='\n';seen=true;previousBlock=false;continue;}
      const block=['DIV','P','PRE'].includes(child.tagName),value=read(child);
      if(block){if(seen&&(previousBlock||!text.endsWith('\n')))text+='\n';text+=value;seen=true;previousBlock=true;}
      else{if(previousBlock&&value&&!text.endsWith('\n'))text+='\n';text+=value;seen ||= !!value;previousBlock=false;}
    }return text;
  };return read(element).replace(/\r\n?/g,'\n');
}
export const CODE_SYNTAX_COLORS=Object.freeze({identifier:'#a4b5ca',tag:'#f2a8c8',attribute:'#83d6cf',selector:'#e5b078',escape:'#f3aadc',keyword:'#78c7ff',string:'#d9bd78',comment:'#6f987a',number:'#b5a5ef',variable:'#f2a8c8',command:'#83d6cf',function:'#83d6cf',operator:'#e5b078',property:'#9bd6dd',punctuation:'#b9c6d6',boolean:'#b5a5ef',constant:'#b5a5ef','class-name':'#83d6cf',parameter:'#f2a8c8',builtin:'#83d6cf',delimiter:'#b9c6d6'});
const CODE_SYNTAX_LIGHT_COLORS=Object.freeze({identifier:'#475569',tag:'#a32461',attribute:'#075c72',selector:'#7b4309',escape:'#8c3c71',keyword:'#075ca8',string:'#805000',comment:'#426d46',number:'#6845a7',variable:'#9a3763',command:'#176d68',function:'#176d68',operator:'#865315',property:'#276773',punctuation:'#506276',boolean:'#6845a7',constant:'#6845a7','class-name':'#176d68',parameter:'#9a3763',builtin:'#176d68',delimiter:'#506276'});
const currentSyntaxColors=()=>globalThis.document?.documentElement?.dataset.theme==='light'?CODE_SYNTAX_LIGHT_COLORS:CODE_SYNTAX_COLORS;
/** Decorate one live editable without replacing the host or losing a BIDI range. */
export function refreshEditableCodeDecoration(element,block,preferences={}){
  if(!element||block?.type!=='code'||element.dataset.composing==='true')return false;
  const doc=element.ownerDocument,selection=doc.defaultView.getSelection(),range=selection?.rangeCount?selection.getRangeAt(0):null;
  const inside=range&&element.contains(range.startContainer)&&element.contains(range.endContainer);
  let start=0,end=0,backward=false;
  if(inside){const prefix=range.cloneRange();prefix.selectNodeContents(element);prefix.setEnd(range.startContainer,range.startOffset);start=prefix.toString().length;prefix.setEnd(range.endContainer,range.endOffset);end=prefix.toString().length;backward=selection.anchorNode===range.endContainer&&selection.anchorOffset===range.endOffset;}
  const raw=String(block.codeText??'');if(inside&&range.collapsed){const tail=range.cloneRange();tail.selectNodeContents(element);tail.setStart(range.endContainer,range.endOffset);if(!tail.toString())start=end=raw.length;}const language=resolveCodeLanguageState(block,raw),code=element,markup=renderEditableStructuredCode(raw,language.resolved,preferences,block.annotations||[]);
  if(code.innerHTML!==markup){code.innerHTML=markup;if(inside){const point=offset=>{const walker=doc.createTreeWalker(code,4);let node,last=null;while(node=walker.nextNode()){last=node;if(offset<=node.length)return [node,offset];offset-=node.length;}return last?[last,last.length]:[code,0];};const a=point(start),b=point(end);selection.setBaseAndExtent(...(backward?b:a),...(backward?a:b));}}
  const row=element.closest('.block'),label=row?.querySelector('.codelang bdi,[data-code-language-label]');if(label)label.textContent=language.resolved;
  updateNativeCodeSyntax(element,raw,language.resolved,preferences,block.annotations||[]);
  element.dispatchEvent(new CustomEvent('structured-code-measure'));return true;
}
const pendingDecorations=new WeakMap<Element,ReturnType<typeof setTimeout>>();
/** Canonical input commits immediately. Expensive presentation catches up once
 * a dense-code typing burst settles, using the current owner state and caret. */
export function scheduleEditableCodeDecoration(element,getBlock,getPreferences){
 if(!element)return false;const block=getBlock();if(block?.type!=='code')return false;
 const previous=pendingDecorations.get(element);if(previous!==undefined)clearTimeout(previous);
 if(String(block.codeText||'').length<8000){pendingDecorations.delete(element);return refreshEditableCodeDecoration(element,block,getPreferences());}
 element.dataset.codeDecorationPending='true';
 pendingDecorations.set(element,setTimeout(()=>{pendingDecorations.delete(element);element.dataset.codeDecorationPending='false';if(element.isConnected&&element.dataset.composing!=='true')refreshEditableCodeDecoration(element,getBlock(),getPreferences());},120));return true;
}
export const STRUCTURED_CODE_BLOCK_CONTRACT=Object.freeze({id:'StructuredCodeBlockBehavior',version:'1.1.0',owner:'StructuredRichContentOwner',policyRevision:'structured-code-pw06-donor-r1'});

export function projectStructuredCodeBlock(rawCode,direction='ltr'){
  const raw=String(rawCode??'');return {rawText:raw,html:`<pre dir="${direction==='rtl'?'rtl':'ltr'}"><code>${escape(raw)}</code></pre>`,direction:direction==='rtl'?'rtl':'ltr',copyText:raw,rawByteLength:new TextEncoder().encode(raw).length,contract:STRUCTURED_CODE_BLOCK_CONTRACT};
}

export function structuredCodeLineLabels(rawCode){
  const count=Math.max(1,String(rawCode??'').split('\n').length);
  return Array.from({length:count},(_,index)=>String(index+1)).join('\n');
}

export function resolveCodeLanguageState(block:{language?:string;languageMode?:string;codeText?:string;html?:string}={},rawCode=null){
  const raw=String(rawCode??block.codeText??block.html??'');
  const declared=String(block.language||'').trim();
  const explicit=block.languageMode==='DECLARED'||(block.languageMode==null&&!!declared);
  if(explicit)return {confidence:'DECLARED',confidenceSource:'USER_DECLARED',grammarAvailable:!!Prism.languages[normalizeCodeLanguage(declared,'')],mode:'DECLARED',resolved:normalizeCodeLanguage(declared,''),declared:normalizeCodeLanguage(declared,''),detected:null};
  const detected=inferCodeLanguage(raw),suggestion=suggestCodeLanguage(raw),ambiguous=detected==='text'&&suggestion.candidates.length>0;
  return {mode:'AUTO',resolved:detected==='text'?'auto':detected,declared:null,detected,confidence:ambiguous?'AMBIGUOUS_SUGGESTION':detected==='text'?'INSUFFICIENT_OR_MIXED':'UNAMBIGUOUS_RULE_MATCH',confidenceSource:ambiguous?suggestion.reason:detected==='text'?'AMBIGUOUS_OR_INSUFFICIENT_SYNTAX':'DETERMINISTIC_SYNTAX_RULE',candidates:suggestion.candidates};
}

/** A valid bare assignment is compatible with several languages. Prefer Python
 * coloring only as a labelled suggestion; literal contents are never evidence. */
export function suggestCodeLanguage(raw){
 const code=String(raw??'').trim();
 const assignment=/^[A-Za-z_]\w*\s*=\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[-+]?\d+(?:\.\d+)?|True|False|None)\s*(?:#[^\n]*)?$/;
 const name=code.match(/^([A-Za-z_]\w*)\s*=/)?.[1],reserved=new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '));
 if(assignment.test(code)&&name&&!reserved.has(name)&&!/^\s*(?:const|let|var)\s+\w/.test(code))return {candidates:['python',...(['var','let','const'].includes(name)?['ruby']:['javascript','ruby'])],reason:'BARE_ASSIGNMENT_COMPATIBLE_WITH_MULTIPLE_GRAMMARS'};
 if(/^SELECT$/i.test(code))return {candidates:['sql'],reason:'QUERY_KEYWORD_WITHOUT_CLAUSE'};
 if(/^print$/.test(code))return {candidates:['python','ruby','lua'],reason:'SHARED_BUILTIN'};
 return {candidates:[],reason:'NO_RELIABLE_SHORT_SYNTAX_SIGNAL'};
}

export function transformCodeAnnotations(annotations,oldText,newText){
  const list=Array.isArray(annotations)?annotations:[],oldValue=String(oldText??''),next=String(newText??'');
  if(oldValue===next)return list.map(a=>({...a}));
  let prefix=0;while(prefix<oldValue.length&&prefix<next.length&&oldValue[prefix]===next[prefix])prefix++;
  let suffix=0;while(suffix<oldValue.length-prefix&&suffix<next.length-prefix&&oldValue[oldValue.length-1-suffix]===next[next.length-1-suffix])suffix++;
  const oldStart=prefix,oldEnd=oldValue.length-suffix,newEnd=next.length-suffix,delta=(newEnd-oldStart)-(oldEnd-oldStart),insertion=oldStart===oldEnd;
  const out=[];
  for(const original of list){const a={...original};let start=a.start,end=a.end;
    if(insertion){if(end<=oldStart){}else if(start>=oldStart){start+=delta;end+=delta}else end+=delta;}
    else if(end<=oldStart){}
    else if(start>=oldEnd){start+=delta;end+=delta;}
    else {start=start<oldStart?start:oldStart;end=end>oldEnd?end+delta:newEnd;}
    start=Math.max(0,Math.min(next.length,start));end=Math.max(0,Math.min(next.length,end));if(end>start)out.push({...a,start,end});
  }
  return out;
}

/** Render-time defense: authored colors must not introduce extra CSS declarations. */
const safeAuthoredCodeColor=value=>{
  const color=String(value??'').trim();
  if(!color||color.length>96)return null;
  if(/^(?:#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|[a-z]{2,28})$/i.test(color))return color;
  if(/^var\(--[a-z0-9_-]{1,60}\)$/i.test(color))return color;
  if(/^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([a-z0-9.,%+\/\-\s]+\)$/i.test(color))return color;
  return null;
};
const AUTHORED_CODE_ANNOTATION_KINDS=new Set(['color','highlight']);
const normalizedCodeAnnotation=(annotation,length)=>{
  if(!annotation||!AUTHORED_CODE_ANNOTATION_KINDS.has(annotation.kind))return null;
  const start=Math.max(0,Math.min(length,Number(annotation.start)||0)),end=Math.max(0,Math.min(length,Number(annotation.end)||0));
  if(end<=start)return null;
  const value=safeAuthoredCodeColor(annotation.value);if(!value)return null;
  return {kind:annotation.kind,start,end,value};
};
const rangeCoveredByKind=(annotations,kind,start,end,value)=>{
  if(end<=start||value===null)return false;
  const ranges=(annotations||[]).map((a,index)=>({...a,index})).filter(a=>a.kind===kind&&a.end>start&&a.start<end);
  const cuts=[...new Set([start,end,...ranges.flatMap(a=>[Math.max(start,a.start),Math.min(end,a.end)])])].sort((a,b)=>a-b);
  // Last admitted annotation wins, exactly as the Code renderer does.
  for(let i=0;i<cuts.length-1;i++){const top=ranges.findLast(a=>a.start<=cuts[i]&&a.end>=cuts[i+1]);if(!top||!sameAuthoredColor(top.value,value,globalThis.document))return false;}
  return cuts.length>1;
};
export function replaceCodeAnnotationKind(annotations,{kind='',start=0,end=0,value=null,operation='replace'}:{kind?:string;start?:number;end?:number;value?:string|null;operation?:string}={}){
  if(!AUTHORED_CODE_ANNOTATION_KINDS.has(kind))throw Error('UNSUPPORTED_AUTHORED_CODE_ANNOTATION_KIND');
  start=Math.max(0,Number(start)||0);end=Math.max(start,Number(end)||0);
  const list=(Array.isArray(annotations)?annotations:[]).map(a=>({...a})),remove=operation==='remove'||(operation==='toggle'&&rangeCoveredByKind(list,kind,start,end,value));
  const out=[];
  for(const a of list){
    if(a.kind!==kind||a.end<=start||a.start>=end){out.push(a);continue}
    if(a.start<start)out.push({...a,end:start});
    if(a.end>end)out.push({...a,start:end});
  }
  if(!remove&&end>start){
    const normalized=normalizedCodeAnnotation({kind,start,end,value},Number.MAX_SAFE_INTEGER);
    if(!normalized)throw Error('INVALID_AUTHORED_CODE_ANNOTATION');
    out.push(normalized);
  }
  return out.sort((a,b)=>a.start-b.start||a.end-b.end||String(a.kind).localeCompare(String(b.kind)));
}
export function replaceCodeRangeWithAnnotations(annotations,oldText,start,end,insertText,importedAnnotations=[]){
  const source=String(oldText??''),insert=String(insertText??'');start=Math.max(0,Math.min(source.length,Number(start)||0));end=Math.max(start,Math.min(source.length,Number(end)||0));
  const delta=insert.length-(end-start),nextText=source.slice(0,start)+insert+source.slice(end),out=[];
  for(const original of Array.isArray(annotations)?annotations:[]){
    const a={...original};
    if(a.end<=start){out.push(a);continue}
    if(a.start>=end){out.push({...a,start:a.start+delta,end:a.end+delta});continue}
    if(a.start<start)out.push({...a,end:start});
    if(a.end>end)out.push({...a,start:start+insert.length,end:a.end+delta});
  }
  for(const imported of Array.isArray(importedAnnotations)?importedAnnotations:[]){
    const normalized=normalizedCodeAnnotation(imported,insert.length);if(!normalized)continue;
    out.push({...normalized,start:start+normalized.start,end:start+normalized.end});
  }
  return {codeText:nextText,annotations:out.filter(a=>a.end>a.start).sort((a,b)=>a.start-b.start||a.end-b.end||String(a.kind).localeCompare(String(b.kind)))};
}
export function authoredCodeAnnotations(annotations,length){
  return (Array.isArray(annotations)?annotations:[]).map(a=>normalizedCodeAnnotation(a,Math.max(0,Number(length)||0))).filter(Boolean);
}

export function renderStructuredCodeWithAnnotations(raw,language,preferences:StructuredCodePreferences={},annotations=[],range:{start?:number;end?:number}|null=null){
  const text=String(raw??''),lang=normalizeCodeLanguage(language,text),tokens=preferences.codeSyntax==='off'||lang==='text'?[{kind:'plain',text,start:0,end:text.length}]:syntaxTokens(text,lang);
  const rangeStart=Math.max(0,Math.min(text.length,range?.start??0)),rangeEnd=Math.max(rangeStart,Math.min(text.length,range?.end??text.length));const points=new Set([0,text.length,rangeStart,rangeEnd]);for(const t of tokens){points.add(t.start);points.add(t.end)}for(const a of annotations||[]){points.add(Math.max(0,Math.min(text.length,a.start)));points.add(Math.max(0,Math.min(text.length,a.end)))}const cuts=[...points].sort((a,b)=>a-b);let html='';let tokenIndex=0;
  const colors=currentSyntaxColors();
  const intervalRecords=(annotations||[]).map((annotation,index)=>({annotation,index,start:Math.max(0,Math.min(text.length,annotation?.start)),end:Math.max(0,Math.min(text.length,annotation?.end))})).filter(record=>Number.isFinite(record.start)&&Number.isFinite(record.end)&&record.end>record.start);
  const intervalByIndex=new Map(intervalRecords.map(record=>[record.index,record]));
  const starts=intervalRecords.slice().sort((left,right)=>left.start-right.start||left.index-right.index);
  const colorHeap=[],highlightHeap=[],formatHeaps={bold:[],italic:[],underline:[],strike:[]};let nextStart=0;
  const pushIndex=(heap,index)=>{let cursor=heap.length;heap.push(index);while(cursor>0){const parent=(cursor-1)>>1;if(heap[parent]>=index)break;heap[cursor]=heap[parent];cursor=parent;}heap[cursor]=index;};
  const popMax=heap=>{const last=heap.pop();if(!heap.length)return;let cursor=0;while(cursor*2+1<heap.length){let child=cursor*2+1;if(child+1<heap.length&&heap[child+1]>heap[child])child++;if(heap[child]<=last)break;heap[cursor]=heap[child];cursor=child;}heap[cursor]=last;};
  const latestAnnotation=(heap,end)=>{while(heap.length&&intervalByIndex.get(heap[0]).end<end)popMax(heap);return heap.length?intervalByIndex.get(heap[0]).annotation:null;};
  for(let i=0;i<cuts.length-1;i++){
    const start=cuts[i],end=cuts[i+1];
    while(tokenIndex<tokens.length&&tokens[tokenIndex].end<=start)tokenIndex++;
    while(nextStart<starts.length&&starts[nextStart].start<=start){const record=starts[nextStart++];if(record.annotation.kind==='color')pushIndex(colorHeap,record.index);else if(record.annotation.kind==='highlight')pushIndex(highlightHeap,record.index);else if(formatHeaps[record.annotation.kind])pushIndex(formatHeaps[record.annotation.kind],record.index);}
    if(end<=start||start<rangeStart||end>rangeEnd)continue;
    const part=text.slice(start,end),token=tokens[tokenIndex]?.start<=start&&tokens[tokenIndex]?.end>=end?tokens[tokenIndex]:{kind:'plain'};
    const fg=safeAuthoredCodeColor(latestAnnotation(colorHeap,end)?.value),bg=safeAuthoredCodeColor(latestAnnotation(highlightHeap,end)?.value);
    const cls=token.kind==='plain'?'':` class="syn syn-${token.kind}" data-render-only="syntax"`;
    const style=[(fg||colors[token.kind])?`color:${fg||colors[token.kind]}`:'',bg?`background-color:${bg}`:'',latestAnnotation(formatHeaps.bold,end)?'font-weight:700':'',latestAnnotation(formatHeaps.italic,end)?'font-style:italic':'',latestAnnotation(formatHeaps.underline,end)||latestAnnotation(formatHeaps.strike,end)?`text-decoration:${[latestAnnotation(formatHeaps.underline,end)?'underline':'',latestAnnotation(formatHeaps.strike,end)?'line-through':''].filter(Boolean).join(' ')}`:''].filter(Boolean).join(';');
    html+=cls||style?`<span${cls}${style?` style="${escapeAttribute(style)}"${fg||bg?' data-authored-code-format="true"':''}`:''}>${escape(part)}</span>`:escape(part);
  }
  return html;
}

/**
 * Donor-derived code-view projection. Presentation only: it never changes code text,
 * syntax annotations, persistence state, or semantic document ownership.
 */
const scheduledFocusLines=new WeakMap<Element,{first:number;second:number;options:()=>any}>();
/** Focus-line decoration reads native Selection only after a painted frame. */
export function scheduleStructuredCodeFocusLine(row,options){
 if(!row?.isConnected)return;const previous=scheduledFocusLines.get(row);if(previous){previous.options=options;return;}
 const win=row.ownerDocument.defaultView,entry={first:0,second:0,options};scheduledFocusLines.set(row,entry);
 entry.first=win.requestAnimationFrame(()=>{entry.second=win.requestAnimationFrame(()=>{scheduledFocusLines.delete(row);if(row.isConnected&&row.contains(row.ownerDocument.activeElement))syncStructuredCodeFocusLine(row,entry.options());});});
}
export function syncStructuredCodeFocusLine(row,{selection=globalThis.getSelection?.(),preferences={}}:{selection?:Selection|null;preferences?:StructuredCodePreferences}={}){
  if(!row)return {active:false,line:null};
  const body=row.querySelector?.('.blockbody'),gutter=row.querySelector?.('.structured-code-gutter');
  if(!body)return {active:false,line:null};
  gutter?.querySelectorAll?.('[data-code-focus-line]').forEach(node=>node.removeAttribute('data-code-focus-line'));
  if(preferences?.codeFocusLines===false){row.dataset.codeFocusActive='false';return {active:false,line:null};}
  row.dataset.codeFocusActive='true';
  if(!selection?.rangeCount||!body.contains(selection.anchorNode))return {active:true,line:null};
  const caret=selection.getRangeAt(0).cloneRange(),prefix=selection.getRangeAt(0).cloneRange();
  prefix.selectNodeContents(body);
  try{prefix.setEnd(caret.startContainer,caret.startOffset)}catch{return {active:true,line:null}}
  const line=Math.max(1,prefix.toString().split('\n').length),marker=gutter?.querySelector?.(`[data-code-line="${line}"]`);
  marker?.setAttribute('data-code-focus-line','true');
  return {active:true,line:marker?line:null};
}

export function clearStructuredCodeFocusLine(row){
  const pending=scheduledFocusLines.get(row);if(pending){const win=row.ownerDocument.defaultView;win.cancelAnimationFrame(pending.first);win.cancelAnimationFrame(pending.second);scheduledFocusLines.delete(row);}
  if(!row)return false;
  row.dataset.codeFocusActive='false';
  row.querySelectorAll?.('[data-code-focus-line]').forEach(node=>node.removeAttribute('data-code-focus-line'));
  return true;
}

export function applyStructuredCodeViewPreferences(element,block,{preferences,rawCode}:{preferences?:StructuredCodePreferences;rawCode?:((block:{type?:string;codeText?:string})=>string)}={}){
  if(!element||block?.type!=='code')return false;
  const prefs=preferences||{};
  element.dataset.codeWrap=String(prefs.codeWrap??'wrap');element.style.whiteSpace=prefs.codeWrap==='scroll'?'pre':'pre-wrap';element.style.overflowWrap=prefs.codeWrap==='scroll'?'normal':'anywhere';
  element.dataset.codeLineNumbers=String(prefs.codeLineNumbers!==false);
  element.dataset.codeFocusLines=String(prefs.codeFocusLines!==false);
  if(prefs.codeLineNumbers!==false)element.dataset.lineLabels=structuredCodeLineLabels(typeof rawCode==='function'?rawCode(block):block?.codeText??'');
  else delete element.dataset.lineLabels;
  mountStructuredCodeGutter(element,typeof rawCode==='function'?rawCode(block):block?.codeText??'',prefs);
  {const raw=String(typeof rawCode==='function'?rawCode(block):block?.codeText??''),language=resolveCodeLanguageState(block,raw);updateNativeCodeSyntax(element,raw,language.resolved,prefs,block.annotations||[]);}
  const bar=element.parentElement?.querySelector?.('.codebar');
  if(bar){bar.dataset.copyControls=String(prefs.codeShowCopyControls!==false);const select=bar.querySelector('select');if(select){Object.assign(select.style,{background:'var(--bg2)',color:'var(--text)',border:'1px solid var(--line2)',borderRadius:'6px',padding:'4px 8px',font:'inherit',minHeight:'28px'});const language=resolveCodeLanguageState(block,typeof rawCode==='function'?rawCode(block):block.codeText);select.title=language.mode==='DECLARED'?'Manual language override / لغة محددة يدويًا':language.confidence==='AMBIGUOUS_SUGGESTION'?'AUTO: multiple grammars fit. Choose a language to override. / اقتراح قابل للتغيير':language.resolved==='auto'?'AUTO: insufficient or ambiguous syntax / صياغة غير كافية أو ملتبسة':'AUTO: unambiguous syntax rule; not a probability / مطابقة صياغة واضحة؛ ليست نسبة احتمال';}}
  return true;
}


const syntaxAliases={asm:'asm',assembly:'asm','c++':'cpp','c#':'csharp',yml:'yaml',dockerfile:'docker',html:'markup',ps1:'powershell',pwsh:'powershell',plain:'text',plaintext:'text',text:'text'};
const visibleGrammars=['javascript','typescript','python','powershell','sql','php','json','markup','css','bash','c','cpp','csharp','java','kotlin','go','rust','swift','ruby','yaml','toml','ini','docker','makefile','nasm','mermaid','diff','regex','http','markdown','lua','r','matlab','graphql','jsx','tsx','scss','less'];
export function structuredCodeLanguages(declared=''){
 const language=normalizeCodeLanguage(declared);
 const available=['auto','text',...visibleGrammars.filter(name=>Object.hasOwn(Prism.languages,name))];
 return available.includes(language)?available:[...available,language];
}
export function normalizeCodeLanguage(language,raw=''){
 const key=String(language||'').toLowerCase().trim();
 if(!key||key==='auto'){
  const inferred=inferCodeLanguage(raw);
  return inferred==='text'?'auto':inferred;
 }
 return Object.hasOwn(syntaxAliases,key)?syntaxAliases[key]:key;
}
const roleAliases={'function-definition':'function','method':'function','function-variable':'function','namespace':'class-name','type':'class-name','attr-name':'attribute','attr-value':'string','string-property':'property','key':'property','interpolation-punctuation':'punctuation','entity':'escape','symbol':'constant','important':'keyword','prolog':'comment'};
const lexicalParts=/\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|\b(?:0x[0-9a-f]+|\d+(?:\.\d+)?)\b|[$_\p{L}][$_\p{L}\p{N}\p{M}]*|[=+*/<>!%&|^-]+|[.,;:(){}\[\]]/giu;

export function syntaxTokens(raw,lang){
 const language=normalizeCodeLanguage(lang,raw),grammar=Object.hasOwn(Prism.languages,language)?Prism.languages[language]:null;
 if(language==='text')return [{kind:'plain',text:raw,start:0,end:raw.length}];
 const output=[];let offset=0;
 const push=(kind,text)=>{if(text){output.push({kind,text,start:offset,end:offset+text.length});offset+=text.length;}};
 const lexical=text=>{
  let end=0;
  for(const match of text.matchAll(lexicalParts)){
   push('plain',text.slice(end,match.index));
   const value=match[0],kind=/^['"]/.test(value)?'string':/^\d/.test(value)?'number':/^\/[/*]/.test(value)?'comment':
    /^[$_\p{L}]/u.test(value)?(/^(?:true|false|null|undefined)$/i.test(value)?'constant':/^\$/.test(value)?'variable':/^\s*\(/.test(text.slice(match.index+value.length,match.index+value.length+64))?'function':'identifier'):
    /^[.,;:(){}\[\]]$/.test(value)?'punctuation':'operator';
   push(kind,value);end=match.index+value.length;
  }
  push('plain',text.slice(end));
 };
 const flatten=(tokens,inherited='plain')=>{
  for(const token of Array.isArray(tokens)?tokens:[tokens]){
   if(typeof token==='string'){if(inherited==='plain')lexical(token);else push(inherited,token);continue;}
   const aliases=Array.isArray(token.alias)?token.alias:[token.alias];
   const kind=[token.type,...aliases].map(role=>roleAliases[role]||role).find(role=>Object.hasOwn(CODE_SYNTAX_COLORS,role));
   flatten(token.content,kind||inherited);
  }
 };
 if(grammar&&raw.length<=grammarWorkLimit)flatten(Prism.tokenize(raw,grammar));
 else lexical(raw);
 return output;
}
export function renderStructuredCodeSyntax(raw,language,preferences:StructuredCodePreferences={}){
 language=normalizeCodeLanguage(language,raw);
 return preferences.codeSyntax==='off'||language==='text'?escape(raw):syntaxTokens(String(raw),language).map(token=>token.kind==='plain'?escape(token.text):'<span class="syn syn-'+token.kind+'" data-render-only="syntax">'+escape(token.text)+'</span>').join('');
}
export function inferCodeLanguage(raw){
 const original=String(raw||'');
 if(/^\s*<\?(?:php\b|=)/i.test(original))return 'php';
 if(original.length<200000&&/^\s*[\[{]/.test(original)){try{const value=JSON.parse(original);if(value&&typeof value==='object')return 'json';}catch{}}
 if(/^\s*(?:<!doctype\s+html|<\?xml|<[a-z][\w:-]*(?:\s[^<>]*?)?>)[\s\S]*<\/[a-z]/i.test(original))return 'markup';
 if(/^\uFEFF?#![^\r\n]*(?:\/(?:ba|z|k)?sh|env[ \t]+(?:ba|z|k)?sh)(?:\s|$)/.test(original))return 'bash';
 if(/^\s*[.#][\w-]+[\w\s.#:>\[\]=\"'-]*\s*\{[^}]*\b(?:color|display|background|padding|margin|font|border|width|height)\s*:/mi.test(original))return 'css';
 // Inspect code outside strings/comments, so SQL inside a JS string cannot win.
 if(/^\s*#include\s*[<"]/.test(original))return 'c';
 if(/^\s*(?:graph|flowchart|sequenceDiagram|classDiagram)(?:\s+(?:TD|LR|RL|TB|BT)|\s*$)/m.test(original))return 'mermaid';
 const text=original.replace(/(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g,' ');
 if(/\b(?:interface\s+\w+|type\s+\w+\s*=)|\b(?:const|let)\s+\w+\s*:\s*(?:string|number|boolean|Record|Array)\b/.test(text))return 'typescript';
 if(/^(?:[.#][\w-]+|[a-z][\w-]*)[\w\s.#:>\[\]="'-]*\s*\{[^}]*\b(?:color|display|background|padding|margin|font|border|width|height)\s*:/mi.test(text))return 'css';
 if(/\b(?:sudo\s+|chmod\s+|systemctl\s+|export\s+\w+=)/.test(text))return 'bash';
 if(/\$(?:env:|[a-z_]\w*\s*=)/i.test(text))return 'powershell';
 const votes:Array<[string,number]>=[
 ['rust',/\b(?:fn\s+\w+\s*\(|impl\s+\w+|let\s+mut\s+\w+)/.test(text)?3:0],
 ['go',/^\s*package\s+\w+\s*$|\bfunc\s+\w+\(/m.test(text)?3:0],
 ['java',/\b(?:public\s+(?:static\s+void\s+main|class)|System\.out\.)/.test(text)?3:0],
 ['powershell',/\b(?:Get|Set|New|Remove|Invoke|Import|Export|Test|Write|Start|Stop)-[A-Z][\w-]+\b|\bparam\s*\(/i.test(text)?3:0],
 ['python',/^\s*(?:(?:async\s+)?def\s+\w+\s*\(|(?:from\s+[\w.]+\s+)?import\s+\w|class\s+\w+[^\n]*:|(?:for|while|if|elif|else|try|except|with)\b[^\n]*:)/m.test(text)?3:0],
 ['sql',/\b(?:SELECT\b[\s\S]*?\bFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE)\b/i.test(text)?3:0],
 ['javascript',/\b(?:const|let|var)\s+[\w$]+|\bfunction\s*[\w$]*\s*\(|=>|\b(?:console|document)\./.test(text)?3:0]
 ];const hits=votes.filter(([,score])=>score>0);return hits.length===1?hits[0][0]:'text';
}

function mountStructuredCodeGutter(body,raw,prefs){
 body.__codeGutterDispose?.();body.parentElement?.querySelector(':scope>.structured-code-gutter')?.remove();if(prefs.codeLineNumbers===false){if(body.__codeGutterOriginalPadding!==undefined){body.style.paddingLeft=body.__codeGutterOriginalPadding.left;body.style.paddingRight=body.__codeGutterOriginalPadding.right;body.style.paddingInlineStart=body.__codeGutterOriginalPadding.inlineStart;delete body.__codeGutterOriginalPadding;}if(body.__codeGutterOriginalMinHeight!==undefined){body.style.minHeight=body.__codeGutterOriginalMinHeight;delete body.__codeGutterOriginalMinHeight;delete body.__codeGutterBaselineMinHeight;}return;}
 const doc=body.ownerDocument,win=doc?.defaultView;if(!win?.getComputedStyle)return;
 if(body.__codeGutterBaselineMinHeight===undefined){body.__codeGutterOriginalMinHeight=body.style.minHeight;body.__codeGutterBaselineMinHeight=parseFloat(win.getComputedStyle(body).minHeight)||0;}if(body.__codeGutterOriginalPadding===undefined)body.__codeGutterOriginalPadding={left:body.style.paddingLeft,right:body.style.paddingRight,inlineStart:body.style.paddingInlineStart};
 const parent=body.parentElement,gutter=doc.createElement('div');gutter.className='structured-code-gutter';gutter.setAttribute('aria-hidden','true');gutter.contentEditable='false';gutter.dataset.renderOnly='line-numbers';gutter.style.cssText='position:absolute;left:0;right:auto;width:34px;pointer-events:none;user-select:none;text-align:end;direction:ltr;border-inline-end:1px solid var(--line);padding-inline-end:6px;color:var(--text3);';parent.style.position='relative';body.style.paddingLeft='46px';body.style.paddingRight='8px';body.style.paddingInlineStart='';parent.append(gutter);delete body.dataset.lineLabels;
 let scheduled=0,disposed=false,lastText='',lastLayout='',heightCache=new Map<string,number>();
 const measure=()=>{
  scheduled=0;if(disposed||!body.isConnected)return;
  const code=body.querySelector('code')||body,css=win.getComputedStyle(code),bodyCSS=win.getComputedStyle(body);
  const width=Math.max(1,body.clientWidth-parseFloat(bodyCSS.paddingLeft||'0')-parseFloat(bodyCSS.paddingRight||'0'));
  const text=readEditableCodeText(code),layout=JSON.stringify([width,css.font,css.lineHeight,css.letterSpacing,prefs.codeWrap]);
  if(text===lastText&&layout===lastLayout)return;if(layout!==lastLayout)heightCache.clear();lastText=text;lastLayout=layout;
  const logicalLines=text.split('\n'),lineHeight=parseFloat(css.lineHeight)||18;
  let heights:number[];
  if(prefs.codeWrap==='scroll')heights=logicalLines.map(()=>lineHeight);
  else{
   // Write all measuring lines once, then read all heights without interleaving
   // DOM writes. The old per-line write/read forced a layout for every line.
   const metric=doc.createElement('div');metric.style.cssText='position:fixed;visibility:hidden;pointer-events:none;left:-10000px;top:0;padding:0;border:0;';
   Object.assign(metric.style,{font:css.font,lineHeight:css.lineHeight,letterSpacing:css.letterSpacing,whiteSpace:'pre-wrap',overflowWrap:css.overflowWrap,width:width+'px'});
   const missing=[...new Set(logicalLines.filter(line=>!heightCache.has(line)))],lines=missing.map(line=>{const element=doc.createElement('div');element.textContent=line||' ';metric.append(element);return element;});
   if(lines.length){doc.body.append(metric);lines.forEach((line,index)=>heightCache.set(missing[index],Math.max(lineHeight,line.getBoundingClientRect().height)));metric.remove();}
   heights=logicalLines.map(line=>heightCache.get(line));
   // Retain only the current document's lines, not every prior typing version.
   heightCache=new Map(logicalLines.map((line,index)=>[line,heights[index]]));
  }
  while(gutter.children.length>heights.length)gutter.lastElementChild.remove();
  const fragment=doc.createDocumentFragment();heights.forEach((height,index)=>{let number=gutter.children[index] as HTMLElement;if(!number){number=doc.createElement('span');number.textContent=String(index+1);number.dataset.codeLine=String(index+1);number.style.display='block';fragment.append(number);}if(number.style.height!==height+'px')number.style.height=height+'px';});if(fragment.childNodes.length)gutter.append(fragment);
  const minHeight=Math.ceil(Math.max(body.__codeGutterBaselineMinHeight,heights.reduce((sum,height)=>sum+height,0)+parseFloat(bodyCSS.paddingTop||'0')+parseFloat(bodyCSS.paddingBottom||'0')));
  body.style.minHeight=minHeight+'px';Object.assign(gutter.style,{top:body.offsetTop+parseFloat(bodyCSS.paddingTop||'0')+'px',font:css.font,lineHeight:css.lineHeight});body.dispatchEvent(new CustomEvent('structured-code-geometry',{bubbles:true}));
 };
 const schedule=()=>{if(!scheduled&&!disposed)scheduled=win.requestAnimationFrame(measure);};
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;observer?.observe(body);
 body.addEventListener('input',schedule);body.addEventListener('structured-code-measure',schedule);
  body.__codeGutterDispose=()=>{disposed=true;if(scheduled)win.cancelAnimationFrame(scheduled);observer?.disconnect();body.removeEventListener('input',schedule);body.removeEventListener('structured-code-measure',schedule);};schedule();
}
