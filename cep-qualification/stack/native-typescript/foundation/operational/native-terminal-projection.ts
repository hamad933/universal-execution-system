import {colorTerminalInput,shellInputForeground,terminalLineAnsi} from './terminal-clipboard.js';

/** One persistent, unopened VT parser per native process. It has no DOM renderer,
 * process lifecycle or command history. Its native cursor never shares SIM's
 * coordinates. One existing visible xterm owns the chronological device log. */
export class NativeTerminalProjection {
 declare onClear:(projection:NativeTerminalProjection)=>void|Promise<void>;
 declare clearRequested:boolean;
 parser:any;display:any;active=false;input=false;prompt:any=null;tail:any=null;
 tailStart:number|null=null;lastPresented=-1;shownEnd=-1;alternate=false;
 queue:Promise<any>=Promise.resolve();lastPaint='';externalRows:string[]=[];disposed=false;restoring=false;offset=0;parsedCursor=0;parsing=false;resizing=false;
 modeKey:string|null=null;modeReady=false;topPrompt=false;modeSubmit:{operationId:string;deadline:number}|null=null;
 inputOrigin:{marker:any;column:number}|null=null;readline:{line:string;cursor:number}|null=null;
 promptDraft:{line:string;cursor:number;pasted:boolean}|null=null;
 promptSequence=0;
 ttyModes='';
 promptGrammar:'ios'|null=null;
 constructor(Terminal:any,display:any,{modeKey=null,promptGrammar=null,onMode=()=>{},onReadline=()=>{},onOsc=()=>{},onInput=()=>{},onBackground=()=>{},onClear=()=>{}}:any={}){
  this.display=display;this.onBackground=onBackground;this.onClear=onClear;this.clearRequested=false;
  this.promptGrammar=promptGrammar==='ios'?'ios':null;
  this.modeKey=/^[a-f0-9]{32}$/.test(modeKey||'')?modeKey:null;
  this.parser=new Terminal({cols:display.cols,rows:display.rows,scrollback:display.options.scrollback,theme:display.options.theme,allowProposedApi:false,convertEol:false,disableStdin:false});
  let previousLength=this.parser.buffer.normal.length;
  this.parser.onScroll(()=>{const b=this.parser.buffer.normal,max=this.parser.rows+this.parser.options.scrollback;if(!this.resizing&&this.parser.buffer.active.type==='normal'&&b.length===max&&previousLength===max&&b.cursorY===this.parser.rows-1)this.offset++;previousLength=b.length;});
  this.parser.onData(data=>{if(!this.restoring)onInput(data);});
  this.parser.parser.registerOscHandler(633,data=>{
   if(data==='CEP;prompt'){this.prompt?.dispose();this.prompt=this.parser.registerMarker(0);if(!this.modeKey||this.topPrompt)this.input=true;}
   else if(data==='CEP;continuation'){this.modeReady=false;this.topPrompt=false;this.modeSubmit=null;}
   else if(data==='CEP;clear'){this.clearRequested=true;this.submitted();this.prompt?.dispose();this.prompt=null;}
   else if(this.modeKey){
    const [prefix,kind,key,number,encoded]=data.split(';',5);
    if(prefix==='CEP'&&key===this.modeKey){
     if(kind==='new-prompt'){
      this.modeReady=false;this.topPrompt=true;this.input=true;this.readline=null;this.modeSubmit=null;this.promptDraft=null;this.promptSequence++;
     }else if(kind==='input-origin'&&this.topPrompt&&this.parser.buffer.active.type==='normal'){
      this.modeReady=true;this.inputOrigin?.marker?.dispose();
      this.inputOrigin={marker:this.parser.registerMarker(0),column:this.parser.buffer.active.cursorX};
     }else if((kind==='readline'||kind==='mode')&&/^\d+$/.test(number||'')&&typeof encoded==='string'&&encoded.length<1_048_576){
      try{
       const line=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));
       if(kind==='readline'&&this.modeReady&&this.input){this.readline={line,cursor:Number(number)};onReadline(this.readline);}
       if(kind==='mode'&&this.active&&!this.restoring&&this.modeSubmit&&performance.now()<this.modeSubmit.deadline){
        const {operationId}=this.modeSubmit;this.modeSubmit=null;onMode({line,sequence:Number(number),operationId});
       }
      }catch{}
     }
    }
   }
   onOsc(data);return data.startsWith('CEP;');
  });
 }
 onBackground:(text:string,source:NativeTerminalProjection)=>boolean|void;
 private write(bytes:string){return new Promise<void>(resolve=>this.display.write(bytes,resolve));}
 private enqueue(work:()=>Promise<any>){const next=this.queue.catch(()=>{}).then(async()=>{if(!this.disposed)return work();});this.queue=next;return next;}
 feed(bytes:Uint8Array,{restore=false,cursor=null}:{restore?:boolean;cursor?:number|null}={}){return this.enqueue(async()=>{
  this.parsing=true;this.restoring=restore;
  try{
    // Continuous VT parser state handles CSI/UTF-8 across boundaries. Limit
    // each burst so it cannot erase older unprojected screen rows.
    for(let start=0;start<bytes.length;start+=4096){
      await new Promise<void>(resolve=>this.parser.write(bytes.subarray(start,start+4096),resolve));
      if(this.clearRequested){
        this.clearRequested=false;this.offset=0;this.tail?.dispose();this.tail=null;this.tailStart=null;this.lastPresented=-1;this.shownEnd=-1;this.lastPaint='';
        if(!restore)await this.onClear(this);
      }
      if(!restore)await this.paint();
    }
    this.restoring=false;
    if(restore){const b=this.parser.buffer.active;this.lastPresented=this.offset+b.baseY+b.cursorY-1;}
    if(Number.isSafeInteger(cursor))this.parsedCursor=cursor;
  }
  finally{this.parsing=false;this.restoring=false;}
 });}
 /** A presentation checkpoint, never native process/input history. Captured only
  * between complete VT writes and paired with the exact parsed byte cursor. */
 snapshot(){if(this.parsing||this.parser.buffer.active.type!=='normal')return null;const b=this.parser.buffer.normal,prompt=this.prompt&&!this.prompt.isDisposed?this.prompt.line:null,start=Math.max(0,Math.min(b.baseY,this.input&&prompt!==null?prompt:b.baseY));
  // Completed chronological history already belongs to the visible transcript.
  // Native replay needs its screen and any still-editable wrapped input only.
  return {version:1,cols:this.parser.cols,rows:this.parser.rows,offset:this.offset+start,parsedCursor:this.parsedCursor,input:this.input,cursorX:b.cursorX,cursorY:b.cursorY,promptLine:prompt!==null&&prompt>=start?prompt-start:null,lines:Array.from({length:b.length-start},(_,i)=>({ansi:terminalLineAnsi(this.parser,b.getLine(start+i)),wrapped:i>0&&!!b.getLine(start+i)?.isWrapped}))};}
 restore(state:any){return this.enqueue(async()=>{if(state?.version!==1||!Number.isSafeInteger(state.parsedCursor)||state.parsedCursor<0||!Number.isSafeInteger(state.offset)||state.offset<0||![state.cols,state.rows].every(n=>Number.isSafeInteger(n)&&n>0)||!Number.isSafeInteger(state.cursorX)||state.cursorX<0||state.cursorX>state.cols||!Number.isSafeInteger(state.cursorY)||state.cursorY<0||state.cursorY>=state.rows||typeof state.input!=='boolean'||!Array.isArray(state.lines)||!state.lines.length||state.lines.length>state.rows+this.parser.options.scrollback||state.lines.some(line=>typeof line?.ansi!=='string'||typeof line?.wrapped!=='boolean')||state.promptLine!==null&&(!Number.isSafeInteger(state.promptLine)||state.promptLine<0||state.promptLine>=state.lines.length))throw Error('NATIVE_PRESENTATION_CHECKPOINT_INVALID');this.parsing=true;this.restoring=true;this.parser.resize(state.cols,state.rows);const text=state.lines.map((line:any,i:number)=>(i&&!line.wrapped?'\r\n':'')+line.ansi).join('')+'\x1b['+(state.cursorY+1)+';'+(state.cursorX+1)+'H';await new Promise<void>(resolve=>this.parser.write(text,resolve));this.restoring=false;this.parsing=false;this.offset=state.offset;this.parsedCursor=state.parsedCursor;this.input=state.input;const b=this.parser.buffer.normal;if(state.promptLine!==null)this.prompt=this.parser.registerMarker(state.promptLine-b.baseY-b.cursorY);this.lastPresented=this.offset+b.baseY+b.cursorY-1;});}
 forgetPresented(){const b=this.parser.buffer.active,cursor=this.offset+b.baseY+b.cursorY,live=this.input&&this.prompt&&!this.prompt.isDisposed?this.offset+this.prompt.line:cursor;this.tail?.dispose();this.tail=null;this.tailStart=live;this.lastPresented=live-1;this.shownEnd=live-1;this.lastPaint='';}
 armModeSubmit(operationId:string){
  if(!this.active||!this.input||!this.modeReady||this.parser.buffer.active.type!=='normal'||this.parser.modes.mouseTrackingMode!=='none')return false;
  this.modeSubmit={operationId,deadline:performance.now()+5000};
  return true;
 }
 submitted({keepMode=false}={}){this.input=false;this.modeReady=false;this.topPrompt=false;this.promptDraft=null;if(!keepMode)this.modeSubmit=null;}
 canComposePrompt(){
  return this.active&&this.input&&this.modeReady&&this.topPrompt&&this.inputOrigin?.marker?.line===this.parser.buffer.active.baseY+this.parser.buffer.active.cursorY&&
    this.inputOrigin.column===this.parser.buffer.active.cursorX&&
    this.parser.buffer.active.type==='normal'&&this.parser.modes.mouseTrackingMode==='none';
 }
 setPromptDraft(draft:NonNullable<NativeTerminalProjection['promptDraft']>){
  if(!this.canComposePrompt())return false;
  this.promptDraft=draft;
  void this.enqueue(()=>this.paint());
  return true;
 }
 finishPromptDraft(sendToShell:boolean){
  const draft=this.promptDraft;
  this.promptDraft=null;
  if(sendToShell)this.submitted();
  void this.enqueue(()=>this.paint());
  return draft;
 }
 restoreRejectedPromptDraft(draft:NonNullable<NativeTerminalProjection['promptDraft']>,sequence:number){
  return this.enqueue(async()=>{
   // A new prompt or foreground application may have arrived before the receipt.
   if(this.promptSequence!==sequence||!this.active||this.promptDraft)return false;
   const {input,modeReady,topPrompt}=this;
   this.input=this.modeReady=this.topPrompt=true;
   if(!this.canComposePrompt()){
    Object.assign(this,{input,modeReady,topPrompt});
    return false;
   }
   this.promptDraft=draft;
   await this.paint();
   return this.promptDraft===draft;
  });
 }
 private inputColors(){
  const origin=this.inputOrigin,buffer=this.parser.buffer.active,text=this.readline?.line;
  if(!origin?.marker||origin.marker.isDisposed||!text||buffer.type!=='normal'||/[\r\n\x00-\x1f]/.test(text))return null;
  const colors=shellInputForeground(text),rows=new Map<number,Map<number,string>>();
  let offset=0;
  for(let y=origin.marker.line;y<buffer.length&&offset<text.length;y++){
   const row=buffer.getLine(y),start=y===origin.marker.line?origin.column:0;
   const cells=new Map<number,string>();
   for(let x=start;x<this.parser.cols&&offset<text.length;x++){
    const cell=row?.getCell(x);
    if(!cell||cell.getWidth()===0)continue;
    const chars=cell.getChars()||' ';
    if(!text.startsWith(chars,offset))return null;
    const foreground=colors.get(offset);
    if(foreground)cells.set(x,foreground);
    offset+=chars.length;
   }
   if(cells.size)rows.set(y,cells);
  }
  return offset===text.length?rows:null;
 }
 private projectIosLine(line:any) {
  if (this.promptGrammar!=='ios'||!line||line.isWrapped) return undefined;
  const text=line.translateToString(true);
  const boundary=/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}(?:\([a-zA-Z0-9-]+\))?[>#]/.exec(text)?.[0].length;
  if (!boundary) return undefined;
  const colors=shellInputForeground(text.slice(boundary),'ios');
  const cells=new Map<number,string>();
  let offset=0;
  for (let column=0;column<this.parser.cols&&offset<text.length;column++) {
   const cell=line.getCell(column);
   if (!cell||!cell.getWidth()) continue;
   const characters=cell.getChars()||' ';
   if (!text.startsWith(characters,offset)) return undefined;
   const color=offset<boundary?'36':colors.get(offset-boundary);
   if (color&&!cell.getFgColorMode()&&!cell.isInverse()) cells.set(column,color);
   offset+=characters.length;
  }
  return (column:number)=>cells.get(column);
 }
 activate(){return this.enqueue(async()=>{if(!this.active){this.active=true;this.tailStart=null;this.lastPaint='';}await this.paint();});}
 suspend(){return this.enqueue(async()=>{if(!this.active)return;this.active=false;
  // lastPresented already ends at the last complete native row. The live
  // cursor row may be empty and subsequently receive the next output line.
  // Advancing through it here would silently lose that line after a switch.
  if(this.alternate){await this.write('\x1b[?1049l');this.alternate=false;if(this.externalRows.length)await this.write('\r\x1b[2K'+this.externalRows.splice(0).join('\r\n')+'\r\n');}
  else{const b=this.display.buffer.active;if(this.input&&this.tail&&!this.tail.isDisposed&&this.tail.line>=b.baseY){await this.write('\x1b['+(this.tail.line-b.baseY+1)+';1H\x1b[0J');}else if(b.cursorX||b.getLine(b.baseY+b.cursorY)?.translateToString(true))await this.write('\r\n');}
  this.tail?.dispose();this.tail=null;this.tailStart=null;this.lastPaint='';
  this.ttyModes='';await this.write('\x1b[?1l\x1b[?2004l\x1b[?1004l\x1b>');
 });}
 resize(cols:number,rows:number){void this.enqueue(async()=>{if(this.parser.cols===cols&&this.parser.rows===rows)return;this.parsing=true;this.resizing=true;try{this.parser.resize(cols,rows);this.resizing=false;this.lastPaint='';await this.paint();}finally{this.parsing=false;this.resizing=false;}});}
 /** A SIM acknowledgement may arrive while this device presents native input.
  * Append it before the native editable tail without writing to PowerShell. */
 appendExternal(text:string){return this.enqueue(async()=>{if(this.alternate){this.externalRows.push(text);return;}const b=this.display.buffer.active,origin=this.active&&this.tail&&!this.tail.isDisposed&&this.tail.line>=b.baseY?'\x1b['+(this.tail.line-b.baseY+1)+';1H\x1b[0J':'\r\x1b[2K';await this.write(origin+text+'\r\n');this.tail?.dispose();this.tail=null;this.tailStart=null;this.lastPaint='';if(this.active)await this.paint();});}
 private async paint(){
  const b=this.parser.buffer.active,isAlternate=b.type==='alternate',offset=isAlternate?0:this.offset,cursor=offset+b.baseY+b.cursorY,line=(row:number)=>b.getLine(row-offset);
  if(this.active){
   const modes=this.parser.modes;
   const next='\x1b[?1'+(modes.applicationCursorKeysMode?'h':'l')+'\x1b[?2004'+(modes.bracketedPasteMode?'h':'l')+
    '\x1b[?1004'+(modes.sendFocusMode?'h':'l')+(modes.applicationKeypadMode?'\x1b=':'\x1b>');
   if(this.ttyModes!==next){this.ttyModes=next;await this.write(next);}
  }
  if(isAlternate){if(!this.active)return;if(!this.alternate){await this.write('\x1b[?1049h');this.alternate=true;}const body=Array.from({length:this.parser.rows},(_,i)=>'\x1b['+(i+1)+';1H\x1b[2K'+terminalLineAnsi(this.parser,b.getLine(i))).join('');await this.write(body+'\x1b['+(b.cursorY+1)+';'+(b.cursorX+1)+'H');return;}
  if(this.alternate){await this.write('\x1b[?1049l');this.alternate=false;if(this.externalRows.length){await this.write('\r\x1b[2K'+this.externalRows.splice(0).join('\r\n')+'\r\n');this.tail?.dispose();this.tail=null;this.tailStart=null;this.lastPaint='';}}
  const live=this.input&&this.prompt&&!this.prompt.isDisposed?Math.max(offset,offset+this.prompt.line):cursor;
  if(!this.active){
   // Only complete native lines enter an inactive device's shared transcript.
   // Its independent native input buffer remains with PSReadLine.
   const end=live-1,start=Math.max(offset,this.lastPresented+1);if(end<start)return;
   const lines=Array.from({length:end-start+1},(_,i)=>terminalLineAnsi(this.parser,line(start+i)));
   const text=lines.map((row,i)=>(i&&!line(start+i)?.isWrapped?'\r\n':'')+row).join('');
   this.lastPresented=end;
   if(this.onBackground(text,this)!==true)await this.write('\r\x1b[2K'+text+'\r\n');
   return;
  }
  let end=offset+b.length-1;while(end>cursor&&!line(end)?.translateToString(true))end--;end=Math.max(cursor,end);
  let start=Math.max(offset,this.tailStart??Math.min(live,Math.max(offset,this.lastPresented+1)));
  if(start>end)start=live;
  const colorRows=this.inputColors();
  const rows=Array.from({length:end-start+1},(_,i)=>{
   const colors=colorRows?.get(start+i-offset);
   const row=line(start+i);
   return terminalLineAnsi(this.parser,row,0,this.parser.cols,colors?column=>colors.get(column):this.projectIosLine(row));
  }),draft=this.canComposePrompt()?this.promptDraft:null,key=JSON.stringify([start,rows,cursor,b.cursorX,draft]);if(key===this.lastPaint)return;
  let origin='';const visible=this.display.buffer.active;
  if(this.tail&&!this.tail.isDisposed&&this.tail.line>=visible.baseY)origin='\x1b['+(this.tail.line-visible.baseY+1)+';1H\x1b[0J';
  else if(visible.cursorX)origin='\r\n';
  this.tail?.dispose();this.tail=null;
  const cursorBack=end-cursor;
  const text=rows.map((row,i)=>(i&&!line(start+i)?.isWrapped?'\r\n':'')+row).join('');
  await this.write(origin+text+'\r'+(cursorBack?'\x1b['+cursorBack+'A':'')+(b.cursorX?'\x1b['+b.cursorX+'C':''));
  this.tail=this.display.registerMarker(live-cursor);this.tailStart=live;this.shownEnd=end;this.lastPresented=Math.max(this.lastPresented,live-1);this.lastPaint=JSON.stringify([live,rows.slice(live-start),cursor,b.cursorX]);
  if(draft?.line){
   const colored=colorTerminalInput(draft.line,'container');
   // Use xterm's own cell cursor for wide and combining characters. The draft
   // belongs to the prompt editor and is never written to the native VT parser.
   if(draft.cursor===draft.line.length)await this.write(colored);
   else await this.write(draft.line.slice(0,draft.cursor)+'\x1b7\r'+(b.cursorX?'\x1b['+b.cursorX+'C':'')+colored+'\x1b8');
   this.lastPaint=JSON.stringify([live,rows.slice(live-start),cursor,b.cursorX,draft]);
  }else this.lastPaint=JSON.stringify([live,rows.slice(live-start),cursor,b.cursorX,draft]);
 }
 dispose(){this.disposed=true;this.prompt?.dispose();this.tail?.dispose();this.inputOrigin?.marker?.dispose();this.parser.dispose();}
}
