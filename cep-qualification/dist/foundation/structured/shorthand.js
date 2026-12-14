export const STRUCTURED_SHORTHAND_CONTRACT=Object.freeze({
  id:'StructuredShorthandRouter',
  version:'2.0.0',
  role:'pure-routing-table',
  semanticOwner:'StructuredInputKeymapOwner',
  mutationOwner:'StructuredMutationKernel',
  policyTag:'structured-input-shorthand-v2'
});


export const STRUCTURED_SHORTHAND_RULES                         =Object.freeze([
  ...Array.from({length:6},(_,index)=>Object.freeze({
    marker:'#'.repeat(index+1),to:index<2?'h2':'h3',id:'heading-'+(index+1),headingLevel:index+1
  })),
  Object.freeze({marker:'-',to:'bullet',id:'bullet-dash'}),
  Object.freeze({marker:'*',to:'bullet',id:'bullet-star'}),
  Object.freeze({marker:'+',to:'bullet',id:'bullet-plus'}),
  Object.freeze({marker:'>',to:'toggle',id:'toggle'}),
  Object.freeze({marker:'>>',to:'quote',id:'quote'}),
  Object.freeze({marker:'!',to:'callout',id:'callout'}),
  Object.freeze({marker:"'''",to:'code',id:'code-apostrophes'}),
  Object.freeze({marker:'```',to:'code',id:'code-fence'})
]);


export function resolveStructuredShorthand({key,beforeText='',afterText='',blockType='paragraph',compositionActive=false,rules=STRUCTURED_SHORTHAND_RULES}                         ={}){
  if(compositionActive||key!==' '||blockType!=='paragraph')return null;
  const marker=String(beforeText);
  const ordinal=/^[+-]?\d+\.$/.test(marker)?Number(marker.slice(0,-1)):NaN;
  const rule=rules.find(item=>item.marker===marker)??(Number.isSafeInteger(ordinal)?{marker,to:'number',id:'number-ordinal',listOrdinal:ordinal}:null);
  if(!rule)return null;
  return Object.freeze({contract:STRUCTURED_SHORTHAND_CONTRACT,ruleId:rule.id,marker:rule.marker,to:rule.to,headingLevel:rule.headingLevel,listOrdinal:rule.listOrdinal,sourceText:String(afterText||'')});
}


const pairedMarkup=[
  {key:'*',marker:'**',mark:'bold'},
  {key:'*',marker:'*',mark:'italic'},
  {key:'~',marker:'~~',mark:'strike'},
  {key:'\x60',marker:'\x60',mark:'code'}
]         ;

/** A closing key can only complete a bounded, unescaped pair at the caret.
 * Rich DOM ranges, authority and history are handled by the command owner. */
export function resolveInlineShorthand(before       ,after       ,key       )                     {
  if(/^\p{L}|^\p{N}/u.test(after))return null;
  const lookback=before.slice(-4096),left=before.length-lookback.length;
  const text=lookback+key;
  for(const {key:closer,marker,mark} of pairedMarkup){
    if(key!==closer||!text.endsWith(marker))continue;
    const end=text.length-marker.length;
    const start=text.lastIndexOf(marker,end-marker.length);
    if(start<0||left&&start===0||start>0&&!/[\s([{“"]/u.test(text[start-1]))continue;
    const content=text.slice(start+marker.length,end);
    if(!content||content!==content.trim()||/[\r\n]/.test(content)||content.includes(marker[0])||
      /^(?:[a-z][a-z+.-]*:\/\/|www\.)/i.test(content))continue;
    return {mark,start:left+start,contentStart:left+start+marker.length,contentEnd:left+end,end:before.length};
  }
  return null;
}
