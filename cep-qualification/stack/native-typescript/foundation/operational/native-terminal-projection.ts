import {terminalLineAnsi} from './terminal-clipboard.js';

/** One persistent, unopened VT parser per native process. It has no DOM renderer,
 * process lifecycle or command history. Its native cursor never shares SIM's
 * coordinates. One existing visible xterm owns the chronological device log. */
export class NativeTerminalProjection {
 declare onClear:(projection:NativeTerminalProjection)=>void|Promise<void>;
 declare clearRequested:boolean;
 parser:any;display:any;active=false;input=false;prompt:any=null;tail:any=null;
 tailStart:number|null=null;lastPresented=-1;shownEnd=-1;alternate=false;
 queue:Promise<any>=Promise.resolve();lastPaint='';externalRows:string[]=[];disposed=false;restoring=false;offset=0;parsedCursor=0;parsing=false;resizing=false;
 constructor(Terminal:any,display:any,{onOsc=()=>{},onInput=()=>{},onBackground=()=>{},onClear=()=>{}}:any={}){
  this.display=display;this.onBackground=onBackground;this.onClear=onClear;this.clearRequested=false;
  this.parser=new Terminal({cols:display.cols,rows:display.rows,scrollback:display.options.scrollback,theme:display.options.theme,allowProposedApi:false,convertEol:false,disableStdin:false});
  let previousLength=this.parser.buffer.normal.length;
  this.parser.onScroll(()=>{const b=this.parser.buffer.normal,max=this.parser.rows+this.parser.options.scrollback;if(!this.resizing&&this.parser.buffer.active.type==='normal'&&b.length===max&&previousLength===max&&b.cursorY===this.parser.rows-1)this.offset++;previousLength=b.length;});
  this.parser.onData(data=>{if(!this.restoring)onInput(data);});
  this.parser.parser.registerOscHandler(633,data=>{if(data==='CEP;prompt'){this.prompt?.dispose();this.prompt=this.parser.registerMarker(0);this.input=true;}else if(data==='CEP;clear'){this.clearRequested=true;this.input=false;this.prompt?.dispose();this.prompt=null;}onOsc(data);return data.startsWith('CEP;');});
 }
 onBackground:()=>void;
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
 submitted(){this.input=false;}
 activate(){return this.enqueue(async()=>{if(!this.active){this.active=true;this.tailStart=null;this.lastPaint='';}await this.paint();});}
 suspend(){return this.enqueue(async()=>{if(!this.active)return;this.active=false;
  // lastPresented already ends at the last complete native row. The live
  // cursor row may be empty and subsequently receive the next output line.
  // Advancing through it here would silently lose that line after a switch.
  if(this.alternate){await this.write('\x1b[?1049l');this.alternate=false;if(this.externalRows.length)await this.write('\r\x1b[2K'+this.externalRows.splice(0).join('\r\n')+'\r\n');}
  else{const b=this.display.buffer.active;if(this.input&&this.tail&&!this.tail.isDisposed&&this.tail.line>=b.baseY){await this.write('\x1b['+(this.tail.line-b.baseY+1)+';1H\x1b[0J');}else if(b.cursorX||b.getLine(b.baseY+b.cursorY)?.translateToString(true))await this.write('\r\n');}
  this.tail?.dispose();this.tail=null;this.tailStart=null;this.lastPaint='';
 });}
 resize(cols:number,rows:number){void this.enqueue(async()=>{if(this.parser.cols===cols&&this.parser.rows===rows)return;this.parsing=true;this.resizing=true;try{this.parser.resize(cols,rows);this.resizing=false;this.lastPaint='';await this.paint();}finally{this.parsing=false;this.resizing=false;}});}
 /** A SIM acknowledgement may arrive while this device presents native input.
  * Append it before the native editable tail without writing to PowerShell. */
 appendExternal(text:string){return this.enqueue(async()=>{if(this.alternate){this.externalRows.push(text);return;}const b=this.display.buffer.active,origin=this.active&&this.tail&&!this.tail.isDisposed&&this.tail.line>=b.baseY?'\x1b['+(this.tail.line-b.baseY+1)+';1H\x1b[0J':'\r\x1b[2K';await this.write(origin+text+'\r\n');this.tail?.dispose();this.tail=null;this.tailStart=null;this.lastPaint='';if(this.active)await this.paint();});}
 private async paint(){
  const b=this.parser.buffer.active,isAlternate=b.type==='alternate',offset=isAlternate?0:this.offset,cursor=offset+b.baseY+b.cursorY,line=(row:number)=>b.getLine(row-offset);
  if(isAlternate){if(!this.active)return;if(!this.alternate){await this.write('\x1b[?1049h');this.alternate=true;}const body=Array.from({length:this.parser.rows},(_,i)=>'\x1b['+(i+1)+';1H\x1b[2K'+terminalLineAnsi(this.parser,b.getLine(i))).join('');await this.write(body+'\x1b['+(b.cursorY+1)+';'+(b.cursorX+1)+'H');return;}
  if(this.alternate){await this.write('\x1b[?1049l');this.alternate=false;if(this.externalRows.length){await this.write('\r\x1b[2K'+this.externalRows.splice(0).join('\r\n')+'\r\n');this.tail?.dispose();this.tail=null;this.tailStart=null;this.lastPaint='';}}
  const live=this.input&&this.prompt&&!this.prompt.isDisposed?Math.max(offset,offset+this.prompt.line):cursor;
  if(!this.active){
   // Only complete native lines enter an inactive device's shared transcript.
   // Its independent native input buffer remains with PSReadLine.
   const end=live-1,start=Math.max(offset,this.lastPresented+1);if(end<start)return;
   const lines=Array.from({length:end-start+1},(_,i)=>terminalLineAnsi(this.parser,line(start+i)));
   await this.write('\r\x1b[2K'+lines.map((row,i)=>(i&&!line(start+i)?.isWrapped?'\r\n':'')+row).join('')+'\r\n');this.lastPresented=end;this.onBackground();return;
  }
  let end=offset+b.length-1;while(end>cursor&&!line(end)?.translateToString(true))end--;end=Math.max(cursor,end);
  let start=Math.max(offset,this.tailStart??Math.min(live,Math.max(offset,this.lastPresented+1)));
  if(start>end)start=live;
  const rows=Array.from({length:end-start+1},(_,i)=>terminalLineAnsi(this.parser,line(start+i))),key=JSON.stringify([start,rows,cursor,b.cursorX]);if(key===this.lastPaint)return;
  let origin='';const visible=this.display.buffer.active;
  if(this.tail&&!this.tail.isDisposed&&this.tail.line>=visible.baseY)origin='\x1b['+(this.tail.line-visible.baseY+1)+';1H\x1b[0J';
  else if(visible.cursorX)origin='\r\n';
  this.tail?.dispose();this.tail=null;
  const cursorBack=end-cursor;
  const text=rows.map((row,i)=>(i&&!line(start+i)?.isWrapped?'\r\n':'')+row).join('');
  await this.write(origin+text+'\r'+(cursorBack?'\x1b['+cursorBack+'A':'')+(b.cursorX?'\x1b['+b.cursorX+'C':''));
  this.tail=this.display.registerMarker(live-cursor);this.tailStart=live;this.shownEnd=end;this.lastPresented=Math.max(this.lastPresented,live-1);this.lastPaint=JSON.stringify([live,rows.slice(live-start),cursor,b.cursorX]);
 }
 dispose(){this.disposed=true;this.prompt?.dispose();this.tail?.dispose();this.parser.dispose();}
}
