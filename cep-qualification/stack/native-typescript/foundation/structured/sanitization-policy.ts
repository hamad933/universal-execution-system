export const STRUCTURED_RICH_SANITIZATION_POLICY=Object.freeze({
  revision:'structured-rich-sanitize-rev4-r4',
  allowTags:Object.freeze(['strong','b','em','i','u','s','code','bdi','br','mark','a','span']),
  codeClasses:Object.freeze(['inline-code']),
  bidiDirections:Object.freeze(['rtl','ltr','auto']),
  stripWholeElements:Object.freeze(['script','style','iframe','object','embed','svg','math','template']),
  rejectActiveAttributeNames:true,
  safeStyleProperties:Object.freeze(['color','background-color','white-space']),
  portableKind:'cep.structured.rich-fragment',
  portableVersion:1
});

const escapeText=value=>String(value??'').replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);)/gi,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\b(javascript|vbscript)\s*:/gi,'$1&#58;').replace(/data\s*:\s*text\/html/gi,'data&#58;text/html');
const escapeAttr=value=>String(value??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const attr=(attrs,name)=>{const pattern='\\b'+name+'\\s*=\\s*(?:\"([^\"]*)\"|\'([^\']*)\'|([^\\s\"\'=<>]+))';const m=String(attrs||'').match(new RegExp(pattern,'i'));return m?.[1]??m?.[2]??m?.[3]??null};
const SAFE_COLOR=/^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\(\s*[-+.%0-9,\s/]+\)|color\(srgb\s+[-+\d.%\s/]+\)|[a-z]{3,20}|var\(--[a-z0-9_-]+\))$/i;
const safeStyle=value=>{const out=[];for(const part of String(value||'').split(';')){const i=part.indexOf(':');if(i<1)continue;const key=part.slice(0,i).trim().toLowerCase(),val=part.slice(i+1).trim();if(key==='white-space'){if(['pre-wrap','break-spaces'].includes(val))out.push(`${key}:${val}`);continue;}if(!STRUCTURED_RICH_SANITIZATION_POLICY.safeStyleProperties.includes(key)||!SAFE_COLOR.test(val)||/url\s*\(|expression\s*\(|javascript|vbscript|behavior\s*:|-moz-binding/i.test(val))continue;out.push(`${key}:${val}`)}return out.join(';')};
function inlineStyleMarks(style:string|null):string[]{
  const values=new Map<string,string>();
  for(const part of String(style||'').split(';')){
    const boundary=part.indexOf(':');if(boundary<1)continue;
    const property=part.slice(0,boundary).trim().toLowerCase();
    const value=part.slice(boundary+1).trim().toLowerCase().replace(/\s*!important$/,'');
    values.set(property,value);
  }
  const marks=[],weight=values.get('font-weight')||'',emphasis=values.get('font-style')||'';
  const decoration=(values.get('text-decoration-line')||values.get('text-decoration')||'').split(/\s+/);
  if(weight==='bold'||/^(?:[6-9]00|1000)$/.test(weight))marks.push('strong');
  if(emphasis==='italic'||emphasis==='oblique')marks.push('em');
  if(decoration.includes('underline'))marks.push('u');
  if(decoration.includes('line-through'))marks.push('s');
  return marks;
}
const safeHref=value=>{const v=String(value||'').trim();return (/^(?:https?:\/\/|\/|#)/i.test(v)||v.startsWith('?')&&structuredQualifiedReference(v))&&!/^(?:javascript|vbscript|data):/i.test(v)?v:null};

// Inspect actual HTML syntax, never the authored text between tags.
const htmlTokenPattern=()=>/<!--[\s\S]*?(?:-->|$)|<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
const htmlAttributePattern=()=>/(?:\s|\/)+([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g;
const decodeInspectionValue=value=>String(value??'').replace(/&#(?:x([0-9a-f]+)|([0-9]+));?|&(colon|tab|newline|amp);/gi,(_,hex,dec,named)=>{if(named)return {colon:':',tab:'\t',newline:'\n',amp:'&'}[named.toLowerCase()];const n=parseInt(hex||dec,hex?16:10);return Number.isInteger(n)&&n>0&&n<=0x10ffff?String.fromCodePoint(n):'\ufffd';});

// Only canonical CEP block-local anchors have identity semantics. Parse actual
// anchor attributes, not displayed HTML examples, and preserve all other text.
function structuredHrefAttribute(token){
  const name=token.match(/^<a\b/i);if(!name)return null;
  const offset=name[0].length;
  for(const attr of token.slice(offset,-1).matchAll(htmlAttributePattern())){
    if(attr[1].toLowerCase()!=='href')continue;
    const value=attr[2]??attr[3]??attr[4];if(value===undefined)return null;
    return {value:decodeInspectionValue(value),start:offset+attr.index,end:offset+attr.index+attr[0].length};
  }
  return null;
}
export function structuredAnchorHrefs(html){
  return [...String(html??'').matchAll(htmlTokenPattern())].map(match=>structuredHrefAttribute(match[0])?.value).filter(value=>value!==undefined);
}
export function structuredLocalAnchorId(href){
  const value=String(href??'').trim();if(!value.startsWith('#block-')||value.length===7)return null;
  try{return decodeURIComponent(value.slice(7));}catch{return null;}
}
// Only the existing canonical local document route owns qualified block identity.
export function structuredQualifiedReference(href){
  const value=String(href??'').trim();
  if(!/^(?:\/(?!\/)|\?|https?:\/\/)/i.test(value))return null;
  try{
    const u=new URL(value,'http://127.0.0.1'),surface=u.searchParams.get('surface'),documentId=u.searchParams.get('sourceDocumentId'),blockId=structuredLocalAnchorId(u.hash);
    if(!['http:','https:'].includes(u.protocol)||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.username||u.password||!['/','/index.html'].includes(u.pathname)||!['library','learn'].includes(surface)||!documentId||u.hash&&!blockId||u.searchParams.getAll('surface').length!==1||u.searchParams.getAll('sourceDocumentId').length!==1)return null;
    return {surface,documentId,blockId};
  }catch{return null;}
}
export function remapStructuredQualifiedAnchors(html,resolve){
  return String(html??'').replace(htmlTokenPattern(),token=>{
    const attr=structuredHrefAttribute(token),ref=attr&&structuredQualifiedReference(attr.value),target=ref&&resolve(ref);
    if(!target||!target.documentId||!target.blockId||!['library','learn'].includes(target.surface))return token;
    const url=new URL(attr.value,'http://127.0.0.1');
    url.searchParams.set('surface',target.surface);url.searchParams.set('sourceDocumentId',target.documentId);
    for(const key of ['referenceOrigin','restoreReference','contextObjectId','visualizeStateId','labStateId','enterpriseStateId','scenarioStateId','utility'])url.searchParams.delete(key);
    url.hash='block-'+encodeURIComponent(target.blockId);
    const href=url.pathname+url.search+url.hash;
    return token.slice(0,attr.start)+' href="'+escapeAttr(href)+'"'+token.slice(attr.end);
  });
}
export function remapStructuredLocalAnchors(html,resolve){
  return String(html??'').replace(htmlTokenPattern(),token=>{
    const attr=structuredHrefAttribute(token),oldId=attr&&structuredLocalAnchorId(attr.value),next=oldId&&resolve(oldId);
    if(!next||next===oldId)return token;
    return token.slice(0,attr.start)+' href="#block-'+escapeAttr(encodeURIComponent(next))+'"'+token.slice(attr.end);
  });
}
export function hasActiveStructuredHTML(input){
  for(const match of String(input??'').matchAll(htmlTokenPattern())){
    const token=match[0],tag=token.match(/^<\/?([a-zA-Z][a-zA-Z0-9:-]*)/);
    if(!tag)continue;
    if(/^(?:script|style|iframe|object|embed|meta|link|base|svg|math|template)$/i.test(tag[1]))return true;
    if(token.startsWith('</'))continue;
    for(const a of token.slice(tag[0].length,-1).matchAll(htmlAttributePattern())){
      const name=a[1].toLowerCase(),value=decodeInspectionValue(a[2]??a[3]??a[4]??'');
      if(/^on[a-z0-9_-]+$/i.test(name)||name==='srcdoc')return true;
      if(/^(?:href|src|xlink:href|action|formaction|poster|data|background|srcset)$/i.test(name)&&/(?:javascript:|vbscript:|data:text\/html)/i.test(value.replace(/[\u0000-\u0020]/g,'')))return true;
      if(name==='style'&&/url\s*\(|expression\s*\(|(?:javascript|vbscript)\s*:|behavior\s*:|-moz-binding/i.test(value))return true;
    }
  }
  return false;
}

export function sanitizeStructuredInlineHTML(input,policy=STRUCTURED_RICH_SANITIZATION_POLICY){
  let source=String(input??'').replace(/\u0000/g,'');const violations=[];
  // CF_HTML/browser envelopes can wrap an already delimited fragment. Keep
  // authored whitespace inside the innermost fragment, excluding transport CRLF.
  const fragmentStart=/<!--\s*StartFragment\s*-->/gi,fragmentEnd=/<!--\s*EndFragment\s*-->/gi;
  let startMatch,lastStart=null,endMatch;
  while((startMatch=fragmentStart.exec(source)))lastStart=startMatch;
  if(lastStart){fragmentEnd.lastIndex=lastStart.index+lastStart[0].length;endMatch=fragmentEnd.exec(source);if(endMatch)source=source.slice(lastStart.index+lastStart[0].length,endMatch.index);}
  // HTML comments (including browser clipboard fragment delimiters) are
  // transport metadata, not authored visible text. Already-escaped literal
  // comments remain untouched, preserving what the user actually typed.
  source=source.replace(/<!--[\s\S]*?-->/g,()=>{violations.push({code:'HTML_COMMENT_REMOVED'});return '';});
  // Block clipboard containers have inline line-break equivalents. Preserve
  // their boundaries before the inline allow-list removes the container tags.
  source=source.replace(/<\/(?:p|div|li|h[1-6])>\s*(?=<(?:p|div|li|h[1-6])(?:\s|>))/gi,'<br>');
  for(const tag of policy.stripWholeElements){const re=new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`,'gi');if(re.test(source)){violations.push({code:'ACTIVE_ELEMENT_STRIPPED',tag});source=source.replace(re,'');}}
  const allow=new Set(policy.allowTags),voidTags=new Set(['br']),spanMarks:string[][]=[];let out='',cursor=0,preformatted=0;const tagRe=/<[^>]*>/g;let match;
  while((match=tagRe.exec(source))){out+=escapeText(source.slice(cursor,match.index)).replace(/\r\n?|\n/g,value=>preformatted?'<br>':value);cursor=match.index+match[0].length;const token=match[0];const close=token.match(/^<\s*\/\s*([a-z0-9-]+)\s*>$/i);if(close){const name=close[1].toLowerCase();if(name==='pre'||name==='code')preformatted=Math.max(0,preformatted-1);if(allow.has(name)&&!voidTags.has(name)){if(name==='span')for(const tag of (spanMarks.pop()||[]).reverse())out+=`</${tag}>`;out+=`</${name}>`;}else violations.push({code:'TAG_STRIPPED',tag:name});continue;}const open=token.match(/^<\s*([a-z0-9-]+)([^>]*)>$/i);if(!open){out+=escapeText(token);violations.push({code:'MALFORMED_TAG_ESCAPED'});continue;}const name=open[1].toLowerCase();if(name==='pre'||name==='code')preformatted++;if(!allow.has(name)){violations.push({code:'TAG_STRIPPED',tag:name});continue;}const attrs=open[2]||'';let admitted='',marks:string[]=[];
    if(/\son[a-z0-9_-]+\s*=/i.test(attrs))violations.push({code:'EVENT_HANDLER_STRIPPED',tag:name});
    if(name==='bdi'){const value=String(attr(attrs,'dir')||'').toLowerCase();if(policy.bidiDirections.includes(value))admitted=` dir="${escapeAttr(value)}"`;}
    else if(name==='code'){const value=attr(attrs,'class')||'';if(policy.codeClasses.includes(value))admitted=` class="${escapeAttr(value)}"`;}
    else if(name==='a'){const href=safeHref(decodeInspectionValue(attr(attrs,'href')));if(href)admitted=` href="${escapeAttr(href)}"`;else if(attr(attrs,'href')!=null)violations.push({code:'UNSAFE_URL_STRIPPED',tag:name});}
    else if(name==='span'||name==='mark'){const raw=attr(attrs,'style');const style=safeStyle(raw);if(name==='span'){marks=inlineStyleMarks(raw).filter(mark=>allow.has(mark));spanMarks.push(marks);const math=attr(attrs,'data-cep-math');if(math==='inline'||math==='display')admitted+=` data-cep-math="${math}"`;const direction=String(attr(attrs,'dir')||'').toLowerCase();if(policy.bidiDirections.includes(direction))admitted+=` dir="${direction}"`;}if(style)admitted+=` style="${escapeAttr(style)}"`;else if(raw&&!marks.length)violations.push({code:'UNSAFE_STYLE_STRIPPED',tag:name});}
    if(/\b(?:srcdoc|src)\s*=/i.test(attrs))violations.push({code:'ACTIVE_ATTRIBUTE_STRIPPED',tag:name});
    out+=voidTags.has(name)?`<${name}>`:`<${name}${admitted}>`;
    for(const tag of marks)out+=`<${tag}>`;
  }
  out+=escapeText(source.slice(cursor)).replace(/\r\n?|\n/g,value=>preformatted?'<br>':value);
  const unsafeLeak=hasActiveStructuredHTML(out);
  if(unsafeLeak)throw Error('STRUCTURED_RICH_SANITIZER_LEAK');
  return {html:out,changed:out!==String(input??''),safe:true,violations,policyRevision:policy.revision};
}
