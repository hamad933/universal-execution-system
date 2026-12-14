import type {Marked as MarkedParser} from 'marked';

const escapeHTML=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const mathMarkup=(source:string,display:boolean)=>'<span data-cep-math="'+(display?'display':'inline')+'">'+escapeHTML(source)+'</span>';
const delimiters=/\$|\\[([]/;

function inlineMath(source:string){
  const match=/^(?:\$\$((?:\\.|[^$\\\r\n])+?)\$\$(?!\$)|\$((?:\\.|[^$\\\r\n])+?)\$(?![\d$])|\\\(((?:\\(?!\))[^\r\n]|[^\\\r\n])+?)\\\)|\\\[((?:\\(?!\])[^\r\n]|[^\\\r\n])+?)\\\])/.exec(source);
  if(!match)return;
  const formula=match[1]??match[2]??match[3]??match[4];
  // Single dollars need adjacent delimiters and evidence beyond a currency amount.
  if(!formula.trim()||match[2]&&(
    /^\s|\s$/.test(formula)||/^\d[\d.,\s]*$/.test(formula)||
    !/^[a-z]$|[\\^_{}=+*/<>]|\d\s*[-−]\s*\d/u.test(formula)))return;
  return {type:'cepInlineMath',raw:match[0],source:formula,display:match[1]!==undefined||match[4]!==undefined};
}

/** Each caller gets an independent Marked instance. Markdown code and escaped
 * delimiters stay with Marked's built-in tokenizers. */
export function createStructuredMarkdownParser(Marked:typeof MarkedParser,{math=true}={}){
  const parser=new Marked({gfm:true,breaks:false,async:false});
  if(!math)return parser;
  parser.use({extensions:[
    {name:'cepDisplayMath',level:'block',start:source=>source.search(/\$\$|\\\[/),
      tokenizer(source){
        const match=/^(?:\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\])(?:[ \t]*\n|[ \t]*$)/.exec(source);
        const formula=match?.[1]??match?.[2];
        if(match&&formula?.trim())return {type:'cepDisplayMath',raw:match[0],source:formula};
      },renderer:token=>'<p>'+mathMarkup(token.source,true)+'</p>\n'},
    {name:'cepInlineMath',level:'inline',start:source=>source.search(delimiters),
      tokenizer:inlineMath,renderer:token=>mathMarkup(token.source,token.display)}
  ]});
  return parser;
}
