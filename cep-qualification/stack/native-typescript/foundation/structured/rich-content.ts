import {sameAuthoredColor} from '../global/preferences/editor-palette.js';
import {losslessJson} from './json-text.js';
import {structuredImageUrl} from './image.js';
import {formatTableClipboard} from './table-clipboard.js';
import {clipboardHTMLToMarkdown} from './markdown-clipboard.js';
import type {StructuredBlock} from '../structured.js';
import {inlineText,inlinePoint} from './inline-position.js';
import type {StructuredClipboardTrustOwner} from './clipboard-owner.js';
import {InputDirectionResolver} from '../global/input-direction.js';
import {StructuredDirectionAdapter} from './direction-adapter.js';
import {STRUCTURED_RICH_SANITIZATION_POLICY,sanitizeStructuredInlineHTML} from './sanitization-policy.js';
import {projectStructuredCodeBlock,renderStructuredCodeWithAnnotations,resolveCodeLanguageState,authoredCodeAnnotations,readEditableCodeText} from './code-block.js';

export const STRUCTURED_RICH_CONTENT_CONTRACT=Object.freeze({id:'StructuredRichContentOwner',version:'1.0.0',compatibility:'SEMVER',owner:'Structured Family',policyRevision:'structured-rich-content-w4c-r1'});
export const STRUCTURED_RICH_CONTENT_POLICY=Object.freeze({revision:'structured-rich-content-w4c-policy-r1',codeFallbackDirection:'ltr',inlineCodeDirection:'ltr',clipboardRole:'PORTABLE_REPRESENTATION_ONLY_CANONICAL_CLIPBOARD_OWNER_REQUIRED'});
const clone=value=>{try{return structuredClone(value);}catch(error){if(!(error instanceof RangeError))throw error;return JSON.parse(losslessJson(value));}};
const escape=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export const toggleTitleMarkup=(block:Pick<StructuredBlock,'titleHtml'|'title'>)=>block.titleHtml??escape(block.title).replace(/\r\n?|\n/g,'<br>');
const escapePortableHTML=value=>escape(value).replace(/\b(javascript|vbscript)\s*:/gi,'$1&#58;').replace(/data\s*:\s*text\/html/gi,'data&#58;text/html');
const INLINE_MARKS=Object.freeze({bold:'strong',italic:'em',underline:'u',strike:'s',mark:'mark'});
const COLOR_VALUE=/^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\(\s*[-+.%0-9,\s/]+\)|color\(srgb\s+[-+\d.%\s/]+\)|[a-z]{3,20}|var\(--[a-z0-9_-]+\))$/i;
const PORTABLE_INLINE_ANCESTORS=new Set(['STRONG','B','EM','I','U','S','CODE','MARK','SPAN','A','BDI']);

export class StructuredRichContentOwner{
  owner:string;contract:typeof STRUCTURED_RICH_CONTENT_CONTRACT;policy:typeof STRUCTURED_RICH_CONTENT_POLICY;sanitizationPolicy:typeof STRUCTURED_RICH_SANITIZATION_POLICY;directionResolver:InputDirectionResolver;directionAdapter:StructuredDirectionAdapter;clipboardOwner:StructuredClipboardTrustOwner|null;

  constructor({directionResolver=new InputDirectionResolver(),clipboardOwner=null,sanitizationPolicy=STRUCTURED_RICH_SANITIZATION_POLICY,policy=STRUCTURED_RICH_CONTENT_POLICY}:{directionResolver?:InputDirectionResolver;clipboardOwner?:StructuredClipboardTrustOwner|null;sanitizationPolicy?:typeof STRUCTURED_RICH_SANITIZATION_POLICY;policy?:typeof STRUCTURED_RICH_CONTENT_POLICY}={}){
    this.owner='StructuredRichContentOwner';this.contract=STRUCTURED_RICH_CONTENT_CONTRACT;this.policy=policy;this.sanitizationPolicy=sanitizationPolicy;this.directionResolver=directionResolver;this.directionAdapter=new StructuredDirectionAdapter(directionResolver);this.clipboardOwner=clipboardOwner;
    if(clipboardOwner&&clipboardOwner.owner!=='StructuredClipboardTrustOwner')throw Error('CANONICAL_STRUCTURED_CLIPBOARD_OWNER_REQUIRED');
  }
  descriptor(){return {owner:this.owner,contract:this.contract,policy:this.policy,sanitizationPolicyRevision:this.sanitizationPolicy.revision,directionOwner:this.directionResolver.owner,clipboardOwner:this.clipboardOwner?.owner||null,clipboardOwnership:false,clipboardRole:this.policy.clipboardRole};}
  sanitizeInline(html){return sanitizeStructuredInlineHTML(html,this.sanitizationPolicy);}
  formatInline(text,mark,value=null){const escaped=escape(text);if(mark==='code')return this.isolateInline(`<code class="inline-code">${escaped}</code>`,this.policy.inlineCodeDirection,{alreadySafeHtml:true});if(mark==='color'||mark==='highlight'){const v=String(value||'').trim();if(!COLOR_VALUE.test(v))throw Error('INVALID_RICH_COLOR_VALUE');const prop=mark==='color'?'color':'background-color';return this.sanitizeInline(`<span style="${prop}:${escape(v)}">${escaped}</span>`);}if(mark==='link'){const href=String(value||'').trim();return this.sanitizeInline(`<a href="${escape(href)}">${escaped}</a>`);}const tag=INLINE_MARKS[mark];if(!tag)throw Error('UNSUPPORTED_RICH_INLINE_MARK');return this.sanitizeInline(`<${tag}>${escaped}</${tag}>`);}
  isolateInline(value,direction,{alreadySafeHtml=false}={}){if(direction!=='rtl'&&direction!=='ltr')throw Error('EXPLICIT_BIDI_DIRECTION_REQUIRED');const inner=alreadySafeHtml?String(value):escape(value);return this.sanitizeInline(`<bdi dir="${direction}">${inner}</bdi>`);}
  projectBlock(block,{fallbackDirection=null}={}){
    // Projection reads fields only. Cloning every block's entire subtree here
    // repeats descendant content at each depth and retains needless large copies.
    const value=block||{},isCode=value.type==='code',content=isCode?(value.codeText??value.html??''):(value.type==='toggle'?(value.titleHtml??value.html??toggleTitleMarkup(value)):(value.html??value.title??''));const resolution=this.directionAdapter.resolveBlock(value,{fallbackDirection});
    if(isCode){const code=projectStructuredCodeBlock(content,resolution.direction);return {owner:this.owner,blockId:value.id||null,type:'code',direction:resolution.direction,directionResolution:resolution,html:code.html,rawText:code.rawText,copyText:code.copyText,rawByteLength:code.rawByteLength,sanitized:true};}
    const sanitized=this.sanitizeInline(content);return {owner:this.owner,blockId:value.id||null,type:value.type||'paragraph',direction:resolution.direction,directionResolution:resolution,html:sanitized.html,rawText:null,copyText:String(content).replace(/<[^>]*>/g,''),sanitization:sanitized,sanitized:true};
  }
  _document(document){if(!document?.createElement||!document?.createRange||!document?.createTreeWalker)throw Error('STRUCTURED_RICH_DOM_PROJECTION_REQUIRED');return document;}
  _root(html,document){const doc=this._document(document),root=doc.createElement('div');root.innerHTML=this.sanitizeInline(html).html;return root;}
  _point(root,offset,document){
    this._document(document);return inlinePoint(root,offset);
  }
  _range(root,descriptor,document){
    const doc=this._document(document),length=inlineText(root).length,start=Math.max(0,Math.min(length,Number(descriptor?.start??descriptor?.anchorOffset)||0)),end=Math.max(start,Math.min(length,Number(descriptor?.end??descriptor?.focusOffset)||0)),a=this._point(root,start,doc),b=this._point(root,end,doc),range=doc.createRange();range.setStart(a.node,a.offset);range.setEnd(b.node,b.offset);return {range,start,end};
  }
  _selectionFragment(range,root,document){
    const doc=this._document(document),box=doc.createElement('div');let fragment=range.cloneContents(),ancestor=range.commonAncestorContainer?.nodeType===3?range.commonAncestorContainer.parentElement:range.commonAncestorContainer,wrappers=[];
    for(let node=ancestor;node&&node!==root;node=node.parentElement)if(PORTABLE_INLINE_ANCESTORS.has(node.tagName))wrappers.push(node);
    for(const node of wrappers){const shell=node.cloneNode(false);shell.append(fragment);fragment=shell}
    box.append(fragment);return this.sanitizeInline(box.innerHTML).html;
  }
  projectInlineSelection(html,descriptor,{document}:{document?:Document|null}={}){
    const root=this._root(html,document),{range,start,end}=this._range(root,descriptor,document);return {html:this._selectionFragment(range,root,document),text:inlineText(range.cloneContents()),start,end,owner:this.owner};
  }
  replaceInlineSelection(html,descriptor,replacementHtml,{document,preserveSingleBreak=false}:{document?:Document|null;preserveSingleBreak?:boolean}={}){
    const root=this._root(html,document);if(!preserveSingleBreak&&root.childNodes.length===1&&root.firstElementChild?.tagName==='BR')root.replaceChildren();
    const {range,start,end}=this._range(root,descriptor,document),safe=this.sanitizeInline(replacementHtml).html,holder=this._document(document).createElement('div');holder.innerHTML=safe;const fragment=this._document(document).createDocumentFragment();while(holder.firstChild)fragment.append(holder.firstChild);range.deleteContents();range.insertNode(fragment);return {html:this.sanitizeInline(root.innerHTML).html,start,end,owner:this.owner};
  }
  completeInlineShorthand(html,inline:import('./shorthand.js').InlineShorthand,document:Document){
    const content=this.projectInlineSelection(html,{start:inline.contentStart,end:inline.contentEnd},{document});
    const matched=this.projectInlineSelection(html,{start:inline.start,end:inline.end},{document});
    const projected=this._root(matched.html,document);
    if(!content.text||projected.querySelector('a,code,pre,[data-cep-math],br'))return null;
    const marked=inline.mark==='code'?this.formatInline(content.text,'code').html:
      '<'+INLINE_MARKS[inline.mark]+'>'+content.html+'</'+INLINE_MARKS[inline.mark]+'>';
    const replacement=this.replaceInlineSelection(html,{start:inline.start,end:inline.end},marked,{document});
    return {html:replacement.html,text:inlineText(this._root(replacement.html,document)),offset:inline.start+content.text.length};
  }
  _matchesMark(element,mark){
    const tag=element?.tagName;if(!tag)return false;
    if(mark==='bold')return tag==='STRONG'||tag==='B';if(mark==='italic')return tag==='EM'||tag==='I';if(mark==='underline')return tag==='U';if(mark==='strike')return tag==='S';if(mark==='code')return tag==='CODE';if(mark==='link')return tag==='A';
    if(mark==='color')return !!element.style?.getPropertyValue?.('color');if(mark==='highlight')return !!element.style?.getPropertyValue?.('background-color');return false;
  }
  _textNodes(root,document){
    const doc=this._document(document),SHOW_TEXT=doc.defaultView?.NodeFilter?.SHOW_TEXT??globalThis.NodeFilter?.SHOW_TEXT??4,walker=doc.createTreeWalker(root,SHOW_TEXT),nodes=[];let node;while((node=walker.nextNode()))if(node.nodeValue?.length)nodes.push(node);return nodes;
  }
  _fragmentFullyMarked(root,mark,document,value=null){
    const nodes=this._textNodes(root,document).filter(node=>node.nodeValue.trim().length);if(!nodes.length)return false;
    return nodes.every(node=>{for(let el=node.parentElement;el&&el!==root;el=el.parentElement)if(this._matchesMark(el,mark)){if(value!==null&&['color','highlight'].includes(mark))return sameAuthoredColor(el.style.getPropertyValue(mark==='color'?'color':'background-color'),value,document);return true;}return false});
  }
  _unwrap(element){const parent=element.parentNode;if(!parent)return;while(element.firstChild)parent.insertBefore(element.firstChild,element);element.remove();}
  _removeMark(root,mark){
    const elements=[...root.querySelectorAll('*')];
    for(const element of elements.reverse()){
      if(mark==='color'||mark==='highlight'){
        const prop=mark==='color'?'color':'background-color';if(element.style?.getPropertyValue?.(prop)){element.style.removeProperty(prop);if(!element.getAttribute('style'))element.removeAttribute('style');if(element.tagName==='SPAN'&&!element.attributes.length)this._unwrap(element)}continue;
      }
      if(this._matchesMark(element,mark))this._unwrap(element);
    }
  }
  _clearMarks(root){
    for(const element of [...root.querySelectorAll('*')].reverse()){if(element.tagName==='BDI'||element.tagName==='BR')continue;if(['STRONG','B','EM','I','U','S','CODE','MARK','A','SPAN'].includes(element.tagName))this._unwrap(element)}
  }
  _isolateReplacement(root,range,html,document){
    const doc=this._document(document),marker=doc.createElement('span');marker.setAttribute('data-structured-transform-marker','true');const holder=doc.createElement('div');holder.innerHTML=this.sanitizeInline(html).html;while(holder.firstChild)marker.append(holder.firstChild);range.deleteContents();range.insertNode(marker);
    while(marker.parentNode&&marker.parentNode!==root){
      const parent=marker.parentNode,grand=parent.parentNode,after=parent.cloneNode(false);while(marker.nextSibling)after.append(marker.nextSibling);grand.insertBefore(marker,parent.nextSibling);if(after.childNodes.length)grand.insertBefore(after,marker.nextSibling);if(!parent.childNodes.length)parent.remove();
    }
    const fragment=doc.createDocumentFragment();while(marker.firstChild)fragment.append(marker.firstChild);marker.replaceWith(fragment);
    for(const element of [...root.querySelectorAll('a,strong,b,em,i,u,s,code,mark,span')].reverse())if(!element.textContent&&!element.querySelector('br'))element.remove();
  }
  inlineMarkState(html,descriptor,mark,{document}:{document?:Document|null}={}){
    const projected=this.projectInlineSelection(html,descriptor,{document}),root=this._root(projected.html,document);return {active:this._fragmentFullyMarked(root,mark,document),owner:this.owner};
  }
  transformInlineSelection(html,descriptor,mark,value=null,{document,operation='toggle'}:{document?:Document|null;operation?:string}={}){
    if(mark!=='clear'&&!['bold','italic','underline','strike','code','link','color','highlight'].includes(mark))throw Error('UNSUPPORTED_RICH_INLINE_MARK');
    const root=this._root(html,document),{range,start,end}=this._range(root,descriptor,document);if(end<=start)return {html:this.sanitizeInline(root.innerHTML).html,changed:false,active:false,start,end,owner:this.owner};
    const selectedHTML=this._selectionFragment(range,root,document),fragmentRoot=this._root(selectedHTML,document),active=mark==='clear'?false:this._fragmentFullyMarked(fragmentRoot,mark,document,['color','highlight'].includes(mark)?value:null),remove=operation==='remove'||(operation==='toggle'&&active)||(['color','highlight'].includes(mark)&&(!value||value==='transparent'));
    if(mark==='clear')this._clearMarks(fragmentRoot);
    else if(remove)this._removeMark(fragmentRoot,mark);
    else{
      this._removeMark(fragmentRoot,mark);
      let markup;if(mark==='color'||mark==='highlight'){const v=String(value||'').trim();if(!COLOR_VALUE.test(v))throw Error('INVALID_RICH_COLOR_VALUE');const prop=mark==='color'?'color':'background-color';markup=`<span style="${prop}:${escape(v)}"></span>`}
      else if(mark==='link'){const href=String(value||'').trim();if(!href)throw Error('RICH_LINK_VALUE_REQUIRED');markup=`<a href="${escape(href)}"></a>`}
      else if(mark==='code')markup='<code class="inline-code"></code>';
      else markup=`<${INLINE_MARKS[mark]}></${INLINE_MARKS[mark]}>`;
      const shell=this._root(markup,document).firstElementChild;if(!shell)throw Error('RICH_INLINE_MARK_PROJECTION_FAILED');while(fragmentRoot.firstChild)shell.append(fragmentRoot.firstChild);fragmentRoot.append(shell);
    }
    this._isolateReplacement(root,range,fragmentRoot.innerHTML,document);const result=this.sanitizeInline(root.innerHTML).html;return {html:result,changed:result!==this.sanitizeInline(html).html,activeBefore:active,activeAfter:mark==='clear'?false:!remove,start,end,owner:this.owner};
  }
  authoredCodeAnnotationsFromHTML(html,rawText,{document}:{document?:Document|null}={}){
    // Use the same admitted logical text as the actual Code paste. DOM
    // textContent omits authored BRs, silently dropping every multiline mark.
    const doc=this._document(document),root=this._root(String(html||''),doc),text=String(rawText??'').replace(/\r\n?/g,'\n');
    if(readEditableCodeText(root)!==text)return [];
    const out=[];let offset=0;
    const walker=doc.createTreeWalker(root,5);let node:Node|null;
    while(node=walker.nextNode()){
      if(node.nodeType===1){const el=node as Element;if(el.tagName==='BR'&&!el.hasAttribute('data-caret-sentinel')&&el.parentNode!.childNodes.length!==1)offset++;continue;}
      const value=String(node.nodeValue||'').replace(/\r\n?/g,'\n'),start=offset,end=start+value.length;offset=end;if(end===start)continue;
      let color=null,highlight=null;
      for(let el=node.parentElement;el&&el!==root;el=el.parentElement){const ink=el.style?.getPropertyValue?.('color'),fill=el.style?.getPropertyValue?.('background-color');if(!color&&ink&&!/^(?:inherit|currentcolor|unset)$/i.test(ink))color=ink;if(!highlight&&fill&&!/^(?:inherit|unset|transparent)$/i.test(fill))highlight=/^currentcolor$/i.test(fill)?color:fill;}
      if(color)out.push({kind:'color',start,end,value:color});if(highlight)out.push({kind:'highlight',start,end,value:highlight});
    }
    if(offset!==text.length)return [];
    return authoredCodeAnnotations(out,text.length);
  }
  _walkPortable(blocks:StructuredBlock[]){
    const root:StructuredBlock[]=[],pending=[{source:blocks,target:root,index:0}],active=new Set([blocks]);
    while(pending.length){
      const level=pending.at(-1)!;
      if(level.index===level.source.length){active.delete(level.source);pending.pop();continue;}
      const block=level.source[level.index++],projected=this.projectBlock(block);
      const copy:StructuredBlock={id:block.id,type:block.type,dir:projected.direction,html:block.type==='code'?escapePortableHTML(projected.rawText):projected.html};
      if(block.type==='code'){
        copy.codeText=projected.rawText;
        copy.annotations=authoredCodeAnnotations(block.annotations,projected.rawText.length);
        if(block.language!=null)copy.language=String(block.language);
        if(block.languageMode!=null)copy.languageMode=String(block.languageMode);
      }
      if(block.title!=null)copy.title=String(block.title);
      if(block.open!=null)copy.open=!!block.open;
      if(block.align!=null)copy.align=block.align;
      if(block.bg!=null)copy.bg=block.bg;else if(block.background!=null)copy.background=block.background;
      if(block.indent!=null)copy.indent=block.indent;
      if(block.type==='number'&&Number.isSafeInteger(block.listOrdinal))copy.listOrdinal=block.listOrdinal;
      if((block.type==='h2'||block.type==='h3')&&Number.isInteger(block.headingLevel)&&block.headingLevel>=1&&block.headingLevel<=6)copy.headingLevel=block.headingLevel;
      if(block.table)copy.table=clone(block.table);
      if(block.cell)copy.cell=clone(block.cell);
      if(block.image)copy.image=clone(block.image);
      if(block.type==='toggle')copy.titleHtml=projected.html;
      level.target.push(copy);
      if(block.children===undefined)continue;
      if(!Array.isArray(block.children))throw Error('INVALID_CHILDREN_SHAPE');
      if(active.has(block.children))throw Error('CYCLIC_CLIPBOARD_PAYLOAD');
      copy.children=[];
      active.add(block.children);pending.push({source:block.children,target:copy.children,index:0});
    }
    return root;
  }
  portableFromCanonicalClipboard(payload){
    const owner=this._canonicalClipboard();const admitted=owner.compatibility(payload);if(!admitted.enabled)throw Error(`CANONICAL_CLIPBOARD_REJECTED:${admitted.code}`);const blocks=this._walkPortable(admitted.payload.blocks);return {kind:this.sanitizationPolicy.portableKind,version:this.sanitizationPolicy.portableVersion,source:{canonicalClipboardOwner:owner.owner,documentId:payload.source?.documentId||null,domainKind:payload.source?.domainKind||null,...(Object.hasOwn(payload.source||{},'moveToken')?{moveToken:payload.source.moveToken,blockBoundary:true}:{})},blocks,security:{sanitizerPolicyRevision:this.sanitizationPolicy.revision,activeHtmlAllowed:false,eventHandlersAllowed:false},ownership:{richContentOwner:this.owner,clipboardOwner:owner.owner,clipboardOwnership:false}};
  }
  canonicalClipboardFromPortable(portable,{documentId='portable-rich-source',domainKind='portable-rich'}={}){
    if(Object.hasOwn(portable?.source||{},'moveToken'))throw Error('PORTABLE_MOVE_REQUIRES_CANONICAL_OWNER');
    const owner=this._canonicalClipboard();if(portable?.kind!==this.sanitizationPolicy.portableKind||portable?.version!==this.sanitizationPolicy.portableVersion||!Array.isArray(portable.blocks))throw Error('INVALID_PORTABLE_RICH_FRAGMENT');const blocks=this._walkPortable(portable.blocks);const blockIds=blocks.map(block=>block.id);const scope=portable.source;if(typeof scope?.documentId==='string'&&scope.documentId&&['library','learn'].includes(scope.domainKind)){documentId=scope.documentId;domainKind=scope.domainKind;}const payload={kind:owner.contract.payloadKind,version:owner.contract.payloadVersion,schema:{id:owner.schema.id,version:owner.schema.version},source:{documentId,domainKind,owner:this.owner},selection:{mode:'blocks',blockIds,coveredBlockIds:blockIds,coveredCount:blockIds.length,count:blockIds.length,anchorBlockId:blockIds[0]||null,focusBlockId:blockIds.at(-1)||null},trust:{boundary:owner.owner,state:'SANITIZED_THEN_CANONICAL_VALIDATION_REQUIRED',htmlPolicy:owner.policy.htmlTrustPolicy},blocks};const admitted=owner.compatibility(payload);if(!admitted.enabled)throw Error(`CANONICAL_CLIPBOARD_REJECTED:${admitted.code}`);return {payload:admitted.payload,validation:{owner:admitted.owner,code:admitted.code,trust:admitted.trust},ownership:{richContentOwner:this.owner,clipboardOwner:owner.owner,clipboardOwnership:false}};
  }
  codeSelectionHTML(block,range,preferences={}){const raw=String(block.codeText??''),language=resolveCodeLanguageState(block,raw),annotations=authoredCodeAnnotations(block.annotations,raw.length);const blockBoundary=range.start===0&&range.end===raw.length||/[\r\n]/.test(raw.slice(range.start,range.end));const content=renderStructuredCodeWithAnnotations(raw,language.resolved,preferences,annotations,range);if(!blockBoundary)return `<code style="white-space:pre-wrap">${content}</code>`;return `<span data-cep-code="true" dir="${block.dir==='rtl'?'rtl':block.dir==='ltr'?'ltr':'auto'}" style="font-family:Consolas,monospace">${renderStructuredCodeWithAnnotations(raw,language.resolved,preferences,annotations,range).replace(/\n/g,'<br>').replace(/ {2,}/g,spaces=>`<span style="mso-spacerun:yes">${spaces}</span>`)}</span>`;}
  systemClipboardFromPortable(portable,{clipboardMode='formatted',preferences={},document=null,retainPortable=true}={}){
    if(portable?.kind!==this.sanitizationPolicy.portableKind||!Array.isArray(portable.blocks))throw Error('INVALID_PORTABLE_RICH_FRAGMENT');
    const tables: Array<{block:StructuredBlock;nested:boolean}>=[],pending=portable.blocks.map(block=>({block,nested:false}));
    const formatted=new Map<StructuredBlock,{plain:string;html:string}>(),seen=new Set<StructuredBlock>(),plainOnly=clipboardMode==='plain';
    while(pending.length){
      const {block,nested}=pending.pop()!;
      if(!block||typeof block!=='object'||seen.has(block))throw Error('INVALID_PORTABLE_RICH_FRAGMENT');
      seen.add(block);
      if(block.type==='table')tables.push({block,nested});
      for(const child of block.children||[])pending.push({block:child,nested:nested||block.type==='table'});
    }
    const format=(blocks:StructuredBlock[],inline=false)=>{
      const rows:string[]=[],markup:string[]=[];
      const remaining:Array<{blocks:StructuredBlock[];index:number;list?:string;close?:string}>= [{blocks,index:0}];
      const emit=(html:string)=>{if(!plainOnly)markup.push(html);};
      while(remaining.length){
        const frame=remaining.at(-1)!;
        const block=frame.blocks[frame.index++];
        const list=inline?undefined:block?.type==='bullet'?'ul':block?.type==='number'?'ol':undefined;
        if(frame.list!==list){
          if(frame.list)emit('</'+frame.list+'>');
          if(list)emit('<'+list+(list==='ol'&&Number.isSafeInteger(block.listOrdinal)?' start="'+block.listOrdinal+'"':'')+'>');
          frame.list=list;
        }
        if(!block){if(frame.close)emit(frame.close);remaining.pop();continue;}
        if(block.type==='table'){const table=formatted.get(block)!;rows.push(table.plain);emit(table.html);continue;}
        if(block.type==='image'){
          const image=block.image,label=[image?.alt,image?.caption].filter(Boolean).join('\n');
          const html=plainOnly?'':image?'<img src="'+escape(structuredImageUrl(image.assetId))+'" data-cep-image-asset="'+escape(image.assetId)+'" alt="'+escape(image.alt)+'"'+(image.width?' width="'+image.width+'"':'')+'>'+(image.caption?'<br>'+escape(image.caption).replace(/\n/g,'<br>'):''):escape(label).replace(/\n/g,'<br>');
          rows.push(label);emit(html);continue;
        }
        const direction=block.dir==='rtl'||block.dir==='ltr'?' dir="'+block.dir+'"':'';
        const align=['start','end','center','justify'].includes(block.align||'')?' style="text-align:'+block.align+'"':'';
        let close='';
        if(block.type==='code'){
          const raw=String(block.codeText??'');
          rows.push(raw);
          if(!plainOnly){
            const projected=this.codeSelectionHTML(block,{start:0,end:raw.length},preferences);
            const language=String(block.language||'text').replace(/[^-\w+#]/g,'');
            emit(inline?projected:'<pre'+direction+'><code class="language-'+language+'">'+projected+'</code></pre>');
          }
        }else{
          const html=this.sanitizeInline(block.type==='toggle'?(block.titleHtml??block.html??toggleTitleMarkup(block)):(block.html??'')).html;
          let plain=String(html).replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,'');
          if(document?.createElement&&/[<&\r\u0000]/.test(html)){
            const holder=document.createElement('div');holder.innerHTML=html;
            holder.querySelectorAll('br').forEach(br=>br.replaceWith(document.createTextNode('\n')));
            plain=holder.textContent||'';
          }
          rows.push(plain);
          if(inline)emit(html);
          else if(block.type==='toggle'){
            emit('<details'+(block.open!==false?' open':'')+direction+'><summary>'+html+'</summary>');
            close='</details>';
          }else if(list){
            emit('<li'+(list==='ol'&&Number.isSafeInteger(block.listOrdinal)?' value="'+block.listOrdinal+'"':'')+direction+align+'>'+html);
            close='</li>';
          }else if(block.type==='quote'||block.type==='callout'){
            const tag=block.type==='quote'?'blockquote':'aside';
            emit('<'+tag+direction+align+'><p>'+html+'</p>');
            close='</'+tag+'>';
          }else{
            const tag=block.type==='h2'||block.type==='h3'?(block.headingLevel?'h'+block.headingLevel:block.type):'p';
            emit('<'+tag+direction+align+'>'+html+'</'+tag+'>');
          }
        }
        if(block.children?.length)remaining.push({blocks:block.children,index:0,close});
        else if(close)emit(close);
      }
      return {plain:rows.join('\n'),html:markup.join('')};
    };
    // Build each table after its descendants. Nested plain rows are quoted
    // once by their containing outer cell, rather than at every nesting level.
    for(const {block,nested} of tables.reverse())formatted.set(block,formatTableClipboard(block,format,document,{nestedPlain:nested,plainOnly}));
    const projected=format(portable.blocks,portable.source?.blockBoundary===false);
    if(clipboardMode==='markdown')return {plain:clipboardHTMLToMarkdown(projected.html,this._document(document)),html:'',portable:null,owner:this.owner};
    // Native and HTML remain authoritative. Plain selection/Code and tabular TSV retain their existing interoperability.
    let markdown='';if(!plainOnly&&projected.html&&/<(?:h[1-6]|ul|ol|li|blockquote|aside|details|pre|table|strong|em|s|u|code|mark|a|span|bdi)\b/i.test(projected.html)){try{markdown=clipboardHTMLToMarkdown(projected.html,this._document(document));}catch{/* Optional projection must never prevent the valid rich/native copy. */}}
    const semanticWhole=portable.source?.blockBoundary!==false&&!tables.length&&!portable.blocks.every(block=>block.type==='code')&&portable.blocks.some(block=>['h2','h3','bullet','number','quote','callout','toggle'].includes(block.type)||block.type!=='code'&&/<(?:strong|b|em|i|s|u|mark|span|a|bdi|code)\b/i.test(block.html||block.titleHtml||''));
    return {...projected,plain:semanticWhole&&markdown?markdown:projected.plain,...(markdown?{markdown}:{}),portable:retainPortable?clone(portable):null,owner:this.owner};
  }
  authoredCodeAnnotationsFromPortable(portable,rawText,{unmatched=[]}:any={}){
    const text=String(rawText??''),stack=Array.isArray(portable?.blocks)?portable.blocks.slice().reverse():[];
    while(stack.length){
      const block=stack.pop();
      if(block?.type==='code'&&String(block.codeText??'')===text)return authoredCodeAnnotations(block.annotations,text.length);
      if(Array.isArray(block?.children))for(let index=block.children.length-1;index>=0;index--)stack.push(block.children[index]);
    }
    // An exact native Code match with zero authored marks is authoritative.
    // Distinguish it from a non-Code/incompatible fragment so callers can
    // preserve admitted external HTML colors without importing syntax paint.
    return unmatched;
  }
  _canonicalClipboard(){if(!this.clipboardOwner||this.clipboardOwner.owner!=='StructuredClipboardTrustOwner')throw Error('CANONICAL_STRUCTURED_CLIPBOARD_OWNER_REQUIRED');return this.clipboardOwner;}
}
