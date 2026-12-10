/** Text offsets and direction use rendered characters, never entity spellings. */
export function renderedInlineText(html        )       {
  const raw=String(html??'');
  // Most authored prose is already plain text. Avoid building a detached DOM
  // merely to classify direction/count offsets for each large paragraph.
  if(!/[<&]/.test(raw))return raw.replace(/\r\n?/g,'\n');
  const source=raw.replace(/<br\s*\/?\s*>/gi,'\n');
  if(globalThis.document?.createElement){
    // Sanitized inline prose often has only a few span/mark tags around a very
    // large string. Strip those known tokens and let the browser decode only
    // tiny entity spellings; unfamiliar markup retains native parsing.
    const plain=source.replace(/<\/?(?:strong|b|em|i|u|s|code|bdi|br|mark|a|span)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi,'');
    const host=document.createElement('template');
    if(!plain.includes('<'))return plain.replace(/\r\n?/g,'\n').replace(/&(?:#x[\da-f]+|#\d+|[a-z][a-z0-9]*);?/gi,entity=>{host.innerHTML=entity;return host.content.textContent||'';});
    host.innerHTML=source;return host.content.textContent||'';
  }
  const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',lrm:'\u200e',rlm:'\u200f'};
  return source.replace(/<[^>]*>/g,'').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(entity,key)=>{
    if(key[0]!=='#')return named[key.toLowerCase()]??entity;
    const value=parseInt(key.slice(/^#x/i.test(key)?2:1),/^#x/i.test(key)?16:10);
    return value>0&&value<=0x10ffff&&!(value>=0xd800&&value<=0xdfff)?String.fromCodePoint(value):'\ufffd';
  });
}
