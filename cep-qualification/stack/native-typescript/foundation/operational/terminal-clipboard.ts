import {writeSystemClipboard} from '../global/system-clipboard.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Defaults are the installed xterm 6 Tango palette (browser/Types.ts).
// Explicit terminal theme entries and extended ANSI entries take precedence.
const palette=['#2e3436','#cc0000','#4e9a06','#c4a000','#3465a4','#75507b','#06989a','#d3d7cf','#555753','#ef2929','#8ae234','#fce94f','#729fcf','#ad7fa8','#34e2e2','#eeeeec'];
const names=['black','red','green','yellow','blue','magenta','cyan','white','brightBlack','brightRed','brightGreen','brightYellow','brightBlue','brightMagenta','brightCyan','brightWhite'];
function ansiColor(value,mode,fallback,term,bright=false){
 if(mode===0x3000000)return '#'+Number(value).toString(16).padStart(6,'0');
 if(mode!==0x1000000&&mode!==0x2000000)return fallback;
 if(value<8&&bright&&term.options.drawBoldTextInBrightColors!==false)value+=8;
 if(value<16)return term.options.theme?.[names[value]]||palette[value];
 if(term.options.theme?.extendedAnsi?.[value-16])return term.options.theme.extendedAnsi[value-16];
 if(value>=232){const c=(8+(value-232)*10).toString(16).padStart(2,'0');return '#'+c+c+c;}
 const n=value-16,level=i=>[0,95,135,175,215,255][i].toString(16).padStart(2,'0');return '#'+level(Math.floor(n/36))+level(Math.floor(n/6)%6)+level(n%6);
}
export function terminalCellStyle(term,cell){
 const theme=term.options.theme||{};let foreground=ansiColor(cell.getFgColor(),cell.getFgColorMode(),theme.foreground||'#ffffff',term,cell.isBold()),background=ansiColor(cell.getBgColor(),cell.getBgColorMode(),theme.background||'#000000',term);if(cell.isInverse())[foreground,background]=[background,foreground];
 // Theme values enter portable CSS only as color values, never declarations.
 if(!/^(?:#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%+-]+\)|[a-z]+)$/i.test(foreground))foreground='#000000';
 const decorations=[cell.isUnderline()?'underline':'',cell.isStrikethrough()?'line-through':''].filter(Boolean).join(' ');
 return {foreground,style:`color:${foreground};${cell.isBold()?'font-weight:700;':''}${cell.isItalic()?'font-style:italic;':''}${cell.isDim()?'opacity:.65;':''}${decorations?'text-decoration:'+decorations+';':''}`};
}
/** Resolve color/emphasis once per consecutive style run, using only public cells. */
function terminalStyleReader(term){let previousFg=-1,previousBg=-1,previousFlags=-1,previous:any=null;return cell=>{
 const fg=cell.getFgColorMode()|cell.getFgColor(),bg=cell.getBgColorMode()|cell.getBgColor(),flags=(cell.isBold()?1:0)|(cell.isDim()?2:0)|(cell.isItalic()?4:0)|(cell.isUnderline()?8:0)|(cell.isStrikethrough()?16:0)|(cell.isInverse()?32:0);
 if(fg===previousFg&&bg===previousBg&&flags===previousFlags)return previous;
 const result=terminalCellStyle(term,cell),hex=/^#([\da-f]{6})$/i.exec(result.foreground);let ansi='0';if(hex)ansi+=';38;2;'+[0,2,4].map(i=>parseInt(hex[1].slice(i,i+2),16)).join(';');if(flags&1)ansi+=';1';if(flags&2)ansi+=';2';if(flags&4)ansi+=';3';if(flags&8)ansi+=';4';if(flags&16)ansi+=';9';previousFg=fg;previousBg=bg;previousFlags=flags;return previous={...result,ansi};
 };}
/** Public cells are shared by native VT projection, transcript persistence and copy. */
export function terminalLineAnsi(term,line,start=0,end=term.cols,foregroundAt?:(column:number)=>string|undefined){
 if(!line)return '';const reusable=term.buffer?.active?.getNullCell?.(),format=terminalStyleReader(term);
 while(end>start){const cell=line.getCell(end-1,reusable);if(cell?.getChars()||cell?.getWidth()===0)break;end--;}
 let result='',style='';for(let x=start;x<end;x++){const cell=line.getCell(x,reusable);if(!cell||cell.getWidth()===0)continue;const foreground=foregroundAt?.(x),next=foreground?'0;'+foreground:format(cell).ansi;if(next!==style){result+='\x1b['+next+'m';style=next;}result+=cell.getChars()||' ';}return result+'\x1b[0m';
}

const terminalInputPalettes={
 sim:{command:'1;96',keyword:'1;94',argument:'36',operator:'95',string:'92',variable:'93',option:'94',number:'96',path:'32',comment:'90',property:'93'},
 ios:{command:'1;96',keyword:'1;94',argument:'37',operator:'95',string:'92',variable:'93',option:'94',number:'93',path:'36',comment:'90',property:'92'},
 container:{command:'1;92',keyword:'1;95',argument:'37',operator:'95',string:'93',variable:'96',option:'94',number:'95',path:'36',comment:'90',property:'92'}
};
const shellKeywords=new Set('if then elif else fi for while until do done case esac in function time select !'.split(' '));
const simSubjects=new Set('interface interfaces device route routes address gateway dns vlan service services configuration status network port hostname link'.split(' '));
const iosKeywords=new Set('configure terminal no enable disable show interface interfaces hostname ip address route access-list vlan description end exit copy running-config startup-config'.split(' '));
type InputPalette=keyof typeof terminalInputPalettes;

function *inputColorRuns(value:string,mode:InputPalette){
 const palette=terminalInputPalettes[mode];
 let command=true,redirect=false;
 for(const match of value.matchAll(/"(?:\\.|[^"\\])*(?:"|$)|'[^']*(?:'|$)|\$\{[^}\s]*(?:\}|$)|\$\(|[|&;<>]+|[()]|#[^\r\n]*|(?:\\.|[^\s"'|&;<>()\\])+/gu)){
   const token=match[0],operator=/^[|&;<>()]+$/.test(token);
   const comment=mode==='container'&&token.startsWith('#');
   const assignment=mode==='container'&&/^[A-Za-z_]\w*=/.test(token);
   const keyword=(mode==='container'?shellKeywords:mode==='ios'?iosKeywords:simSubjects).has(token.toLowerCase());
   const variable=mode==='container'&&/^(?:\$|[A-Za-z_]\w*=)/.test(token);
   const number=/^(?:\d[\d.:]*(?:\/\d+)?|(?:[\da-f]{0,4}:){2,}[\da-f:]+)$/i.test(token);
   const path=redirect||/[\\/~*?]/.test(token);
   const role=comment?'comment':operator?'operator':/^["']/.test(token)?'string':variable?'variable':
     keyword?'keyword':command?'command':/^--?[\p{L}]/u.test(token)?'option':number?'number':path?'path':
     token.includes('=')?'property':'argument';
   yield {start:match.index,end:match.index+token.length,foreground:palette[role]};
   if(comment)break;
   if(operator){redirect=/[<>]/.test(token);if(!redirect)command=/[|&;(]/.test(token);}
   else if(!redirect&&!assignment)command=mode==='container'&&keyword&&/^(?:then|elif|else|do|time|!)$/.test(token);
   else if(redirect)redirect=false;
 }
}

export function shellInputForeground(value:string,mode:'container'|'ios'='container'){
 const colors=new Map<number,string>();
 for(const {start,end,foreground} of inputColorRuns(value,mode)){
   for(let offset=start;offset<end;offset++)colors.set(offset,foreground);
 }
 return colors;
}
/** Uses public xterm buffer attributes, including truecolor, inverse and emphasis. */
export function terminalSelectionClipboard(term){
 const selection=term.getSelectionPosition();if(!selection)return {plain:'',html:''};
 const theme=term.options.theme||{},rows=[],reusable=term.buffer?.active?.getNullCell?.(),format=terminalStyleReader(term);
 for(let y=selection.start.y;y<=selection.end.y;y++){
  const line=term.buffer.active.getLine(y);if(!line)continue;let out='',lastStyle='',run='';
  const flush=()=>{if(run){out+=`<span style="${escape(lastStyle)}">${escape(run)}</span>`;run='';}};
  const start=y===selection.start.y?selection.start.x:0;let end=y===selection.end.y?selection.end.x:term.cols;
  while(end>start&&!line.getCell(end-1,reusable)?.getChars()&&line.getCell(end-1,reusable)?.getWidth()!==0)end--;
  for(let x=start;x<end;x++){
   const cell=line.getCell(x,reusable);if(!cell||cell.getWidth()===0)continue;
   const {style}=format(cell);
   if(style!==lastStyle){flush();lastStyle=style;}run+=(cell.getChars()||' ').replace(/\u00a0/g,' ');
  }flush();rows.push({html:out,wrapped:line.isWrapped});
 }
 return {plain:term.getSelection(),html:`<pre style="white-space:pre-wrap;font-family:Consolas,monospace;direction:ltr">${rows.map((r,i)=>(i&&!r.wrapped?'\n':'')+r.html).join('')}</pre>`,serializer:'XtermPublicBufferAttributes'};
}
/** Transient staleness guard over the selected cells, not unrelated live output.
 * Two independent rolling hashes avoid retaining/formatting a second huge HTML
 * selection merely to keep a context-menu invocation stable. */
export function terminalSelectionIdentity(term){
 const selection=term.getSelectionPosition();if(!selection)return null;let a=2166136261,b=0x9e3779b9;
 const add=(n:number)=>{a=Math.imul(a^n,16777619)>>>0;b=Math.imul(b+n+0x9e3779b9,0x85ebca6b)>>>0;};
 for(let y=selection.start.y;y<=selection.end.y;y++){const line=term.buffer.active.getLine(y);add(line?.isWrapped?1:0);for(let x=y===selection.start.y?selection.start.x:0,end=y===selection.end.y?selection.end.x:term.cols;x<end;x++){const cell=line?.getCell(x);if(!cell){add(-1);continue;}const chars=cell.getChars();add(chars.length);for(let i=0;i<chars.length;i++)add(chars.charCodeAt(i));for(const value of [cell.getWidth(),cell.getFgColorMode(),cell.getFgColor(),cell.getBgColorMode(),cell.getBgColor(),cell.isBold(),cell.isItalic(),cell.isDim(),cell.isUnderline(),cell.isStrikethrough(),cell.isInverse()])add(Number(value));}}
 // Scrollback eviction moves relative y coordinates while the same selected
 // cells remain selected. Copy has the same result whenever geometry/content/
 // styling match; absolute viewport row numbers are not clipboard identity.
 return JSON.stringify([{startX:selection.start.x,endX:selection.end.x,rows:selection.end.y-selection.start.y},a,b,term.options.theme,term.options.drawBoldTextInBrightColors]);
}
export async function writeTerminalSelection(term,{plainOnly=false}={}){const payload=plainOnly?{plain:term.getSelection(),html:''}:terminalSelectionClipboard(term);if(!payload.plain)return payload;const receipt=await writeSystemClipboard(plainOnly?{plain:payload.plain}:payload);if(!plainOnly&&receipt.mode!=='formatted')throw Error('TERMINAL_RICH_COPY_UNCONFIRMED');return {...payload,clipboardReceipt:receipt,nativeClipboard:receipt.nativeClipboard};}

/** Deterministic presentation only; the command sent to a provider is unchanged. */
export function colorTerminalInput(value,mode:InputPalette='sim'){
 const text=String(value);
 let colored='',offset=0;
 for(const {start,end,foreground} of inputColorRuns(text,mode)){
   colored+=text.slice(offset,start)+'\x1b['+foreground+'m'+text.slice(start,end)+'\x1b[0m';
   offset=end;
 }
 return colored+text.slice(offset);
}
export function colorTerminalOutput(value){const raw=String(value);if(raw.includes('\x1b['))return raw;return raw.split('\n').map(line=>{const color=/\b(error|failed|denied|invalid)\b/i.test(line)?31:/\b(warning|pending)\b/i.test(line)?33:/\b(success|ready|connected|enabled|passed)\b/i.test(line)?32:null;return color?`\x1b[${color}m${line}\x1b[0m`:line;}).join('\n');}
