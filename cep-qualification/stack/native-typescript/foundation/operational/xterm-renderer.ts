import {powerShellCaretInput,powerShellModeSubmitInput,windowsControlKeyInput} from './powershell-caret-input.js';
import {writeTerminalSelection,terminalSelectionClipboard,terminalSelectionIdentity,terminalLineAnsi,colorTerminalInput,colorTerminalOutput} from './terminal-clipboard.js';
import {NativeTerminalProjection} from './native-terminal-projection.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {normalizeOperationalTerminalState,operationalStateData,operationalInputAvailability} from './presentation.js';
import {TERMINAL_RENDERER_PORT_CONTRACT} from './terminal-renderer-port.js';
import {TerminalTranscript} from './terminal-transcript.js';
import {terminalModeIntent} from './session-router.js';

const html=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let modulePromise=null;
function ensureCss(){if(globalThis.document&&!document.querySelector('link[data-cep-xterm]')){const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('../../vendor/xterm/xterm.css',import.meta.url).href;link.dataset.cepXterm='true';document.head.append(link)}}
async function module(){ensureCss();if(modulePromise)return modulePromise;return modulePromise=import(new URL('../../vendor/xterm/xterm.mjs',import.meta.url).href);}
const rawBytes=session=>session?.rawOutputBase64?Uint8Array.from(atob(session.rawOutputBase64),character=>character.charCodeAt(0)):null;
const generationOf=session=>Number(session?.outputGeneration??session?.restartCount??0);

// The top-level POSIX prompt is composed locally until submission or explicit
// native handoff. Word/line editing must mutate that same draft, not the empty shell.
export function editPosixPromptDraft(draft,key){
  const {line,cursor,pasted}=draft;
  const segments=[...new Intl.Segmenter().segment(line)];
  let left=segments.filter(part=>part.index<cursor),right=segments.filter(part=>part.index>=cursor);
  let start=cursor,end=cursor;
  const word=part=>/[\p{L}\p{N}\p{M}_]/u.test(part.segment);
  if(key==='u')start=0;
  else if(key==='w'){
    const nonspace=part=>/\S/u.test(part.segment);
    while(left.length&&!nonspace(left.at(-1)))start=left.pop().index;
    while(left.length&&nonspace(left.at(-1)))start=left.pop().index;
  }else if(key==='backspace'){
    while(left.length&&!word(left.at(-1)))start=left.pop().index;
    while(left.length&&word(left.at(-1)))start=left.pop().index;
  }else if(key==='delete'){
    while(right.length&&!word(right[0])){const part=right.shift();end=part.index+part.segment.length;}
    while(right.length&&word(right[0])){const part=right.shift();end=part.index+part.segment.length;}
  }else return null;
  return {line:line.slice(0,start)+line.slice(end),cursor:start,pasted};
}
const bashBufferKey='\x1b[79;91~',bashSubmitKey='\x1b[79;95~';
const terminalReadOnly=(provider,session,forced=false)=>forced||session?.recorded===true||normalizeOperationalTerminalState(provider,session).state==='read-only'||!!((provider.rawTerminal||provider.pty||provider.conpty)&&!operationalInputAvailability(provider,session).enabled);

/** Match the real shell buffer's visible suffix, including hard wraps emitted by
 * ConPTY. Prompt redraws can move its OSC marker offscreen in a short viewport;
 * they cannot establish a trustworthy insertion origin by themselves. */
export function nativeInputCellMap(term,text){
 const buffer=term.buffer.active,cells=[];let flat='';
 for(let row=0;row<term.rows;row++)for(let column=0;column<term.cols;column++){
  const cell=buffer.getLine(buffer.viewportY+row)?.getCell(column),chars=cell?.getChars()||'';
  if(chars){cells.push({row,column,start:flat.length,end:flat.length+chars.length,width:cell.getWidth()});flat+=chars;}
 }
 let matched=0;while(matched<text.length&&matched<flat.length&&text[text.length-1-matched]===flat[flat.length-1-matched])matched++;
 if(!text||matched<Math.min(text.length,8))return null;
 const displayStart=flat.length-matched,sourceStart=text.length-matched;
 const mapped=cells.filter(cell=>cell.end>displayStart).map(cell=>({...cell,offset:Math.max(sourceStart,sourceStart+cell.start-displayStart)}));
 const last=mapped.at(-1);if(last&&last.column+last.width<term.cols)mapped.push({row:last.row,column:last.column+last.width,offset:text.length,start:flat.length,end:flat.length,width:1});
 return {text,sourceStart,cells:mapped};
}

export class XtermOperationalTerminalRenderer{
  id = 'XtermOperationalTerminalRenderer';
  kind = 'XTERM_JS';
  contract = TERMINAL_RENDERER_PORT_CONTRACT;
  instances = new Map();
  buffers = new Map();
  streams = new Map();
  mountGenerations = new Map();
  requestedPresentations = new Map<string,string>();
  restoredPresentations = new Set();
  onPageHide = ()=>{for(const entry of this.instances.values())this.captureTranscript(entry);};
  moduleLoader = module;
  fontSize = 13;
  constructor({moduleLoader=module}={}){this.id='XtermOperationalTerminalRenderer';this.kind='XTERM_JS';this.contract=TERMINAL_RENDERER_PORT_CONTRACT;this.instances=new Map();this.buffers=new Map();this.moduleLoader=moduleLoader;globalThis.window?.addEventListener('pagehide',this.onPageHide);}
  readPresentationState(id){try{const state=JSON.parse(sessionStorage.getItem('cep.operational.presentation:'+id)||'null');if(!state)return null;const transcript=JSON.parse(sessionStorage.getItem('cep.operational.transcript:'+id)||'null');return {...state,transcript:transcript||state.transcript};}catch{return null}}
  savePresentationState(id,entry){try{sessionStorage.setItem('cep.operational.presentation:'+id,JSON.stringify({draft:this.buffers.get(id)||'',cursor:entry.cursor||0,history:entry.history?.slice(-300)||[],viewportY:entry.term.buffer.active.viewportY,streams:[...this.streams].filter(([,stream])=>stream.ownerKey===id).map(([key,stream])=>({key,sourceEpoch:stream.sourceEpoch,lastOutputCursor:stream.lastOutputCursor,lastOutputBytes:stream.lastOutputBytes,lastLineCount:stream.lastLineCount,generation:stream.generation,promptRow:stream.promptRow}))}));entry.presentationStorageError=null;entry.host?.parentElement?.querySelector('[data-terminal-presentation-storage]')?.remove();}catch(error){entry.presentationStorageError=String(error?.message||error);const parent=entry.host?.parentElement;if(parent&&!parent.querySelector('[data-terminal-presentation-storage]')){const message=document.createElement('output');message.dataset.terminalPresentationStorage='unavailable';message.role='status';message.textContent=T('استعادة سجل العرض غير متاحة؛ الجلسة الحية ما زالت نشطة.','Transcript recovery is unavailable; the live session remains active.');parent.append(message);}}}
  captureTranscript(entry){
    if(!entry?.term||entry.clearPending)return;
    clearTimeout(entry.archiveTimer);entry.archiveTimer=null;
    if([...(entry.nativeSources?.values()||[])].some(native=>native.parsing)){this.scheduleTranscript(entry);return;}
    const buffer=entry.term.buffer.normal||entry.term.buffer.active;
    const start=Math.max(entry.transcriptHistory?.position||0,buffer.length-5000);
    const rows=Array.from({length:buffer.length-start},(_,index)=>buffer.getLine(start+index));
    entry.transcript={
      version:3,archivedPrefix:start,
      nativeStates:{...entry.nativeCheckpointStates,...Object.fromEntries([...(entry.nativeSources||[])].flatMap(([key,native])=>{const state=native.snapshot();return state?[[key,{sourceEpoch:this.streams.get(key)?.sourceEpoch,state}]]:[];}))},
      retentionLines:5000,lines:rows.map(line=>line?.translateToString(true)||''),
      ansiLines:rows.map(line=>terminalLineAnsi(entry.term,line)),wrapped:rows.map(line=>!!line?.isWrapped)
    };
    try{sessionStorage.setItem('cep.operational.transcript:'+entry.storageKey,JSON.stringify(entry.transcript));}
    catch(error){entry.presentationStorageError=String(error.message||error);}
    this.savePresentationState(entry.storageKey,entry);
  }
  scheduleTranscript(entry){clearTimeout(entry.archiveTimer);entry.archiveTimer=setTimeout(()=>this.captureTranscript(entry),1500);}

  release(presentationId){const entry=this.instances.get(presentationId);if(entry){this.captureTranscript(entry);clearTimeout(entry.archiveTimer);for(const disposable of entry.disposables)disposable.dispose?.();entry.term.dispose();this.instances.delete(presentationId);}this.buffers.delete(presentationId);this.mountGenerations.delete(presentationId);this.requestedPresentations.delete(presentationId);}
  descriptor(){return {id:this.id,kind:this.kind,contract:this.contract,package:'@xterm/xterm',rendererOnly:true,semanticCommandOwnership:false,canonicalStateOwnership:false,processLifecycleOwnership:false};}
  selectionToken(id){const e=this.instances.get(id);return e?JSON.stringify([id,terminalSelectionIdentity(e.term)]):null;}
  async copySelection(id,{plainOnly=false,token=null}={}){const e=this.instances.get(id);if(!e||token!==null&&token!==this.selectionToken(id))throw Error('TERMINAL_SELECTION_CHANGED');const result=await writeTerminalSelection(e.term,{plainOnly});e.clipboardReceipt=result.plain?'COPIED':'NO_SELECTION';return result;}
  render({session,provider,presentationId,logicalPresentationId=presentationId,readOnly=false,prompt=null,identity=null}){const state=normalizeOperationalTerminalState(provider,session),inputReadOnly=terminalReadOnly(provider,session,readOnly);return `<div class="terminal-state"><span class="state-token" data-state="${html(operationalStateData(state.state))}" role="status" aria-live="polite">${html(state.label)}</span>${state.detail?`<span>${html(state.detail)}</span>`:''}</div><div class="terminal-output xterm-host" role="application" aria-label="${html(provider.label||provider.id||'Runtime')} terminal" aria-readonly="${inputReadOnly}" tabindex="0" dir="ltr" data-xterm-presentation="${html(logicalPresentationId)}" data-terminal-state="${html(state.state)}"></div>`;}
  async mount({root,session,provider,providerRuntime=null,presentationId,logicalPresentationId=presentationId,readOnly=false,prompt=null,focus=false,routeInput,routeResize,onModeCommand=null,onCompleteCommand=null}){
    const streamKey=presentationId,renderKey=logicalPresentationId,savedPresentation=this.instances.has(renderKey)?null:this.readPresentationState(renderKey);
    this.requestedPresentations.set(renderKey,presentationId);
    if(!this.restoredPresentations.has(renderKey)){this.restoredPresentations.add(renderKey);for(const row of savedPresentation?.streams||[])if(typeof row.key==='string'&&Number.isSafeInteger(row.lastOutputCursor)&&row.lastOutputCursor>=0)this.streams.set(row.key,{...row,ownerKey:renderKey,streamSubscription:null,welcomeRendered:true,promptRendered:false});}
    let stream=this.streams.get(streamKey);if(stream?.sourceEpoch&&stream.sourceEpoch!==session.epoch){stream=null;this.streams.delete(streamKey);}if(!stream){stream={ownerKey:renderKey,sourceEpoch:session.epoch,lastOutputBytes:0,lastOutputCursor:0,lastLineCount:0,generation:generationOf(session),streamSubscription:null,welcomeRendered:false,promptRendered:false};this.streams.set(streamKey,stream);}
    const mountGeneration=(this.mountGenerations.get(renderKey)||0)+1;this.mountGenerations.set(renderKey,mountGeneration);
    const escCss=value=>globalThis.CSS?.escape?globalThis.CSS.escape(value):String(value).replace(/["\\]/g,'\\$&');
    const host=root.querySelector(`[data-xterm-presentation="${escCss(renderKey)}"]`);if(!host)return;
    let entry=this.instances.get(renderKey),buffering=true;if(entry)entry.mounting=true;
    const buffered=[];
    const applyStreamEvent=event=>{
      if(buffering){buffered.push(event);return}
      if(!entry)return;
      if(entry.presentationId===streamKey&&this.requestedPresentations.get(renderKey)===streamKey&&['state','error','closed','reset'].includes(event?.type)){
        const session=event.session||entry.providerRuntime?.session?.(entry.sessionId);
        if(session){const state=normalizeOperationalTerminalState(entry.provider,session);entry.readOnly=terminalReadOnly(entry.provider,session,entry.forcedReadOnly);entry.term.options.disableStdin=entry.readOnly;host.setAttribute('aria-readonly',String(entry.readOnly));host.dataset.terminalState=state.state;const status=host.parentElement?.querySelector('.terminal-state');if(status)status.innerHTML=`<span class="state-token" data-state="${html(operationalStateData(state.state))}" role="status" aria-live="polite">${html(state.label)}</span>${state.detail?`<span>${html(state.detail)}</span>`:''}`;}
      }
      if(event?.type==='reset'){entry.term.write('\r\n[provider output generation changed]\r\n');stream.lastOutputBytes=0;stream.lastOutputCursor=0;stream.generation=Number(event.generation)||0;return}
      if(Number.isFinite(Number(event?.generation))&&Number(event.generation)<stream.generation)return;
      if(event?.type==='output'&&event.data){const cursor=Number(event.cursor);if(Number.isFinite(cursor)&&cursor<=stream.lastOutputCursor)return;const skip=Number.isFinite(cursor)?Math.max(0,(stream.lastOutputCursor||0)-(cursor-event.data.length)):0,chunk=skip?event.data.slice(skip):event.data;if(chunk.length){void entry.nativeSources?.get(streamKey)?.feed(chunk,{cursor});this.scheduleTranscript(entry);}stream.lastOutputBytes+=chunk.length;if(Number.isFinite(cursor))stream.lastOutputCursor=cursor;return}
      if(event?.type==='error')entry.term.writeln(`\r\n[provider error] ${String(event.error||'unknown')}`);
    };
    // Subscribe before the async renderer load so provider output cannot fall into the mount gap.
    let earlySubscription=null;
    if(providerRuntime?.subscribe&&!stream?.streamSubscription)earlySubscription=providerRuntime.subscribe(session.id,applyStreamEvent);
    const {Terminal}=await this.moduleLoader();
    if(this.mountGenerations.get(renderKey)!==mountGeneration||!host.isConnected){earlySubscription?.dispose?.();return;}
    entry=this.instances.get(renderKey);
    const reconciledSession=providerRuntime?.session?.(session.id)||session;
    const state=normalizeOperationalTerminalState(provider,reconciledSession),inputReadOnly=terminalReadOnly(provider,reconciledSession,readOnly);
    const bindInput=(term,target)=>{
      const presentationId=renderKey,isMounting=()=>target.mounting||this.requestedPresentations.get(renderKey)!==target.presentationId;
      const requested=()=>this.requestedPresentations.get(renderKey)||target.presentationId;
      const defer=(kind,payload,{id=requested(),before=false}={})=>{target.deferredInputs??=new Map();if(!target.deferredInputs.has(id))target.deferredInputs.set(id,[]);const queue=target.deferredInputs.get(id);queue[before?'unshift':'push']({kind,payload});};
      const inputWaiting=()=>!target.replayingDeferred&&(isMounting()||!!target.deferredInputs?.get(requested())?.length);
      const saved=this.readPresentationState(presentationId);if(saved&&typeof saved.draft==='string'&&!this.buffers.has(presentationId))this.buffers.set(presentationId,saved.draft);target.pending=Promise.resolve();target.restoreViewportY=saved?.viewportY===undefined?null:Math.max(0,saved.viewportY-(saved.transcript?.archivedPrefix||0));target.cursor=Math.min(Array.from(this.buffers.get(presentationId)||'').length,Math.max(0,Number(saved?.cursor??Array.from(this.buffers.get(presentationId)||'').length)));target.history=Array.isArray(saved?.history)?saved.history:[...(session.history||[])];target.historyIndex=target.history.length;
      const draw=()=>{this.savePresentationState(presentationId,target);const chars=Array.from(this.buffers.get(presentationId)||'');term.write('\r\x1b[2K'+'\x1b[36m'+target.prompt+'\x1b[0m'+colorTerminalInput(chars.join('')));const tail=chars.length-target.cursor;if(tail)term.write('\x1b['+tail+'D');};
      target.draw=draw;target.integrated=session.profile?.shellIntegration==='CEP_PSREADLINE_V1';
      target.disposables.push(term.parser.registerOscHandler(633,data=>{
        if(data.startsWith('CEP;output;')){target.outputSource=data.slice(11);return true;}
        if(data==='CEP;prompt'){const source=this.streams.get(target.outputSource||target.presentationId);if(source)source.promptRow=term.buffer.active.cursorY;target.nativePrompt?.marker?.dispose?.();target.nativePrompt={marker:term.registerMarker(0),column:term.buffer.active.cursorX};target.nativePromptReady=true;return true;}
        if(data.startsWith('CEP;caret;')){try{target.nativeCaretReceipt=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(data.slice(10)),c=>c.charCodeAt(0))));target.nativeCaretSequence=(target.nativeCaretSequence||0)+1;target.nativeInputMap=nativeInputCellMap(term,target.nativeCaretReceipt.line);host.dataset.nativeCaretReceipt=JSON.stringify(target.nativeCaretReceipt);}catch{}return true;}return false;
      }));
      const nativeInput=()=>!!(target.provider.rawTerminal||target.provider.pty||target.provider.conpty);
      const currentSession=()=>target.providerRuntime?.session?.(target.sessionId);
      const idleCopy=()=>term.hasSelection()&&(nativeInput()?
        (target.integrated||target.provider.runtimeTruth==='CONTAINER')&&target.nativePromptReady===true&&!target.nativeProjection?.parsing:
        !!currentSession()&&currentSession().presentation?.state!=='running');
      const isCopyKey=event=>{const key=String(event.code||event.key||'').toLowerCase();return (event.ctrlKey||event.metaKey)&&!event.altKey&&!event.isComposing&&!target.composing&&(key==='keyc'||key==='c')&&(event.shiftKey||idleCopy());};
      target.clearLogicalPresentation=async(source=null)=>{
        // A native clear marker or acknowledged SIM clear addresses this one logical display.
        if(target.clearPending)await target.clearPending;
        const work=(async()=>{
          const archive=target.transcriptHistory?.clear();
          for(const native of target.nativeSources?.values()||[]){if(native===source)continue;native.forgetPresented();}
          // Enqueue the display clear before awaiting archive I/O: later provider output stays later.
          await new Promise(resolve=>term.write('\x1b[2J\x1b[3J\x1b[H',resolve));
          try{await archive;target.transcript=null;target.restoreViewportY=null;for(const [key,stream] of this.streams){if(stream.ownerKey===target.storageKey){const native=target.nativeSources?.get(key);if(native)stream.lastOutputCursor=Math.max(stream.lastOutputCursor||0,native.parsedCursor||0);}}}
          finally{target.transcriptHistory?.resumeAfterClear();}
        })();
        target.clearPending=work;
        try{await work;}finally{if(target.clearPending===work)target.clearPending=false;}
        this.captureTranscript(target);
      };
      const handleKey=event=>{
        if(event.type==='keydown'&&event.key==='Tab'&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!target.composing&&!event.isComposing&&!target.readOnly&&!nativeInput()){
          const id=target.presentationId,draft=this.buffers.get(presentationId)||'';
          if(onCompleteCommand?.(id,draft,command=>{
            if(target.presentationId!==id||this.buffers.get(presentationId)!==draft&&this.buffers.has(presentationId))return;
            this.buffers.set(presentationId,command);target.cursor=Array.from(command).length;draw();
          })){event.preventDefault();event.stopPropagation();return false;}
        }
        if(event.type!=='keydown'||!(event.ctrlKey||event.metaKey)||event.altKey||event.getModifierState?.('AltGraph')||event.isComposing||target.composing)return true;
        const physical=String(event.code||'').match(/^Key([A-Z])$/)?.[1]?.toLowerCase();
        const key=physical||String(event.key).toLowerCase();
        const nativeDraft=target.nativeProjection;
        if((['backspace','delete'].includes(key)||event.ctrlKey&&!event.shiftKey&&['w','u'].includes(key))&&
          currentSession()?.profile?.shellIntegration==='CEP_POSIX_PROMPT_V1'&&nativeDraft?.canComposePrompt()){
          event.preventDefault();event.stopPropagation();
          if(!target.readOnly)nativeDraft.setPromptDraft(editPosixPromptDraft(nativeDraft.promptDraft??{line:'',cursor:0,pasted:false},key));
          return false;
        }
        if(!event.isComposing&&['backspace','delete'].includes(key)){
          event.preventDefault();event.stopPropagation();
          if(target.readOnly)return false;
          if(target.provider.rawTerminal||target.provider.pty||target.provider.conpty){void dispatch(key==='backspace'?(target.provider.conpty?windowsControlKeyInput('w'):'\x17'):'\x1b[3;5~',true);return false;}
          const chars=Array.from(this.buffers.get(presentationId)||''),cursor=target.cursor;
          const word=character=>/[\p{L}\p{N}_]/u.test(character||'');let end=cursor,start=cursor;
          if(key==='backspace'){while(start>0&&!word(chars[start-1]))start--;while(start>0&&word(chars[start-1]))start--;}else{while(end<chars.length&&!word(chars[end]))end++;while(end<chars.length&&word(chars[end]))end++;}
          chars.splice(start,end-start);target.cursor=start;this.buffers.set(presentationId,chars.join(''));draw();return false;
        }
        if(key==='c'){
          event.preventDefault();event.stopPropagation();
          if(event.shiftKey||idleCopy()){
            if(!term.hasSelection()){target.clipboardReceipt='NO_SELECTION';return false;}
            Promise.resolve(this.copySelection(target.storageKey)).catch(error=>{target.clipboardReceipt='COPY_FAILED';term.writeln('\r\n[clipboard] '+String(error.message||error));});return false;
          }
          if(target.readOnly){target.clipboardReceipt='READ_ONLY';return false;}
          if(nativeInput()){
            target.nativeProjection?.finishPromptDraft(true);
            target.nativePromptReady=false;target.nativeProjection?.submitted();
            void dispatch(target.provider.conpty?windowsControlKeyInput('c'):'\x03',true,'keyboard-interrupt');return false;
          }
          const active=currentSession();
          if(active?.presentation?.state==='running'){
            // No simulated foreground interrupt capability is advertised by the current provider.
            target.clipboardReceipt='INTERRUPT_UNAVAILABLE';term.writeln('\r\n'+T('المقاطعة غير متاحة لهذا الأمر في المحاكاة.','Interrupt unavailable for this simulated command.'));return false;
          }
          this.buffers.set(target.presentationId,'');target.cursor=0;target.historyIndex=target.history.length;term.write('^C\r\n');draw();return false;
        }
        if(key==='v'){
          event.preventDefault();event.stopPropagation();if(target.readOnly){target.clipboardReceipt='READ_ONLY';return false;}
          const id=target.presentationId,paste={ready:false,text:'',error:null};defer('paste',paste,{id,before:target.replayingDeferred===true});target.clipboardReceipt='PASTE_PENDING';
          // Reserve the paste's position before reading the OS clipboard. A
          // following Enter must not reach a provider ahead of this paste.
          Promise.resolve(navigator.clipboard.readText()).then(text=>paste.text=text,error=>paste.error=error).finally(()=>{paste.ready=true;if(target.presentationId===id&&!isMounting())target.flushDeferredInput?.();});return false;
        }
        // xterm's legacy Ctrl+letter mapping can emit the Arabic character
        // instead of the control byte. Physical shortcut identity is stable;
        // ordinary text, AltGr and composition stay on xterm's normal route.
        if(event.ctrlKey&&physical&&(target.provider.rawTerminal||target.provider.pty||target.provider.conpty)){
          event.preventDefault();event.stopPropagation();if(!target.readOnly){const control=String.fromCharCode(physical.charCodeAt(0)-96);if(/[\r\n\x03]/.test(control)){target.nativePromptReady=false;target.nativeProjection?.submitted();}void dispatch(target.provider.conpty?windowsControlKeyInput(physical):control,true);}return false;
        }
        return true;
      };
      term.attachCustomKeyEventHandler(event=>{const copy=isCopyKey(event);if(inputWaiting()&&event.type==='keydown'&&(event.ctrlKey||event.metaKey)&&!event.isComposing&&!target.composing&&!copy){event.preventDefault();event.stopPropagation();defer('key',Object.fromEntries(['type','key','code','ctrlKey','metaKey','altKey','shiftKey','isComposing'].map(key=>[key,event[key]])));return false;}return handleKey(event);});
      const nextInputIntent=()=>target.providerRuntime?.nextInputOperationId?.(target.sessionId)||crypto.randomUUID();
      const dispatch=(rawInput,rawStream=false,inputOrigin=target.pasting?'paste':'keyboard',invocationId:string|null=null,rawBinary=false)=>{
        invocationId??=nextInputIntent();const submitted={presentationId:target.presentationId,routeInput:target.routeInput,providerRuntime:target.providerRuntime,sessionId:target.sessionId},started=performance.now();target.pending=target.pending.catch(()=>{}).then(async()=>{
          try{
            const result=await submitted.routeInput?.({presentationId:submitted.presentationId,rawInput,rawStream,inputOrigin,invocationId,rawBinary});
            if(!result||result.ok===false)throw Error(result?.reason||result?.code||'INPUT_ACKNOWLEDGMENT_REQUIRED');
            if(rawStream)return result;
            if(result.clearLiveView){
              if(target.presentationId!==submitted.presentationId)throw Error('TERMINAL_CLEAR_TARGET_CHANGED');
              await target.clearLogicalPresentation();
            }
            const latest=submitted.providerRuntime?.session?.(submitted.sessionId),lines=latest?.lines||[],source=this.streams.get(submitted.presentationId);
            if(result?.ok===false)throw Error(result.reason||result.code||'INPUT_REJECTED');
            const completed=[];if(source&&lines.length>source.lastLineCount){for(let i=source.lastLineCount;i<lines.length;i++)completed.push(colorTerminalOutput(lines[i].output??''));source.lastLineCount=lines.length;}
            else if((!source||!lines.length)&&result&&'output' in result)completed.push(colorTerminalOutput(result.output??''));
            // Background native output can redraw the SIM prompt while its
            // command is in flight. A receipt is a complete transcript row,
            // never text to append at the end of that editable prompt.
            if(completed.length){const text=completed.join('\r\n');if(target.nativeProjection?.active)await target.nativeProjection.appendExternal(text);else await new Promise<void>(resolve=>term.write('\r\x1b[2K'+text+'\r\n',resolve));}
            target.timings.push({input:rawInput,providerAndRenderMs:performance.now()-started});
            this.scheduleTranscript(target);if(!rawStream&&target.presentationId===submitted.presentationId)draw();return {...result,ok:true};
          }catch(error){term.writeln('\x1b[31m'+String(error.message||error)+'\x1b[0m');if(!rawStream)draw();return {ok:false,code:String(error.message||error)};}
        });return target.pending;
      };
      let viewportSave:ReturnType<typeof setTimeout>|null=null;
      target.disposables.push(term.onScroll(()=>{
        if(viewportSave)return;
        viewportSave=setTimeout(()=>{viewportSave=null;this.savePresentationState(presentationId,target);},180);
      }),{dispose(){if(viewportSave)clearTimeout(viewportSave);}});
      target.disposables.push(term.onBinary(data=>{if(inputWaiting()){defer('binary',data);return;}if(!target.readOnly&&(target.provider.rawTerminal||target.provider.pty||target.provider.conpty))void dispatch(data,true,'binary',null,true);}));
      let rejectedPosixInput:{native:NativeTerminalProjection;sequence:number;line:string;invocationId:string}|null=null;
      const handleData=data=>{
        if(target.readOnly)return;
        if(target.provider.rawTerminal||target.provider.pty||target.provider.conpty){
          const native=target.nativeProjection,session=currentSession(),bash=session?.profile?.shellIntegration==='CEP_BASH_READLINE_V1';
          if(session?.profile?.shellIntegration==='CEP_POSIX_PROMPT_V1'&&native?.canComposePrompt()){
            const draft=native.promptDraft??{line:'',cursor:0,pasted:false};
            const text=String(data).replace(/^\x1b\[200~|\x1b\[201~$/g,'');
            if(data==='\r'&&!target.pasting&&!target.composing){
              const intent=!draft.pasted&&terminalModeIntent(draft.line,'container');
              native.finishPromptDraft(!intent);
              if(intent){
                void Promise.resolve(target.onModeCommand?.({presentationId:target.presentationId,sessionId:session.id,
                  epoch:session.epoch,sequence:native.promptSequence++,command:draft.line}))
                  .catch(error=>term.writeln('\r\n'+String(error?.message||error)));
              }else{
                target.nativePromptReady=false;
                const sequence=native.promptSequence;
                const retry=rejectedPosixInput;
                const invocationId=retry?.native===native&&retry.sequence===sequence&&retry.line===draft.line
                  ?retry.invocationId:nextInputIntent();
                rejectedPosixInput=null;
                void dispatch(draft.line+'\r',true,'posix-prompt',invocationId).then(async result=>{
                  if(result?.ok||target.nativeProjection!==native||currentSession()?.id!==session.id||currentSession()?.epoch!==session.epoch)return;
                  // A retry of the same bytes must use the original provider receipt key.
                  rejectedPosixInput={native,sequence,line:draft.line,invocationId};
                  if(await native.restoreRejectedPromptDraft(draft,sequence)&&target.nativeProjection===native)target.nativePromptReady=true;
                });
              }
              return;
            }
            // Also accept the equivalent control bytes emitted through xterm's
            // native data callback, but never interpret clipboard content as editing.
            if(!target.pasting&&!target.composing){
              const controlKey=data==='\x17'?'w':data==='\x15'?'u':data==='\x1b[3;5~'?'delete':null;
              if(controlKey){native.setPromptDraft(editPosixPromptDraft(draft,controlKey));return;}
            }
            const points=[...new Intl.Segmenter().segment(draft.line)].map(part=>part.index);
            const before=points.filter(point=>point<draft.cursor).at(-1)??0;
            const after=points.find(point=>point>draft.cursor)??draft.line.length;
            if(['\x1b[D','\x1b[C','\x1b[H','\x1b[F','\u007f','\b','\x1b[3~'].includes(data)){
              const back=data==='\u007f'||data==='\b',del=data==='\x1b[3~';
              const line=back?draft.line.slice(0,before)+draft.line.slice(draft.cursor):
                del?draft.line.slice(0,draft.cursor)+draft.line.slice(after):draft.line;
              const cursor=back||data==='\x1b[D'?before:data==='\x1b[C'?after:data==='\x1b[H'?0:data==='\x1b[F'?line.length:draft.cursor;
              native.setPromptDraft({line,cursor,pasted:draft.pasted});
              return;
            }
            if(/^[^\x00-\x1f\x7f]+$/u.test(text)&&draft.line.length+text.length<=8192){
              native.setPromptDraft({line:draft.line.slice(0,draft.cursor)+text+draft.line.slice(draft.cursor),
                cursor:draft.cursor+text.length,pasted:draft.pasted||target.pasting});
              return;
            }
            // Native completion, history, continuation and arbitrary control
            // sequences keep their own shell behavior. Commit the pending
            // draft bytes to its real editor and wait for the next real PS1.
            native.finishPromptDraft(true);target.nativePromptReady=false;
            void dispatch(draft.line+data,true,'posix-native-passthrough');
            return;
          }
          if(!bash&&!target.integrated&&session?.profile?.shellIntegration==='CEP_POSIX_PROMPT_V1'){
            if(/[\r\n\x03]/.test(data)){target.nativePromptReady=false;native?.submitted();}
            void dispatch(data,true);
            return;
          }
          if(data==='\r'&&!target.pasting&&!target.composing){
            const invocation=nextInputIntent();
            if(native?.armModeSubmit(invocation)){
              target.nativePromptReady=false;native.submitted({keepMode:true});
              void dispatch(bash?bashSubmitKey:powerShellModeSubmitInput(),true,'keyboard-mode-submit',invocation);
              return;
            }
          }
          if(/[\r\n\x03]/.test(data)){target.nativePromptReady=false;native?.submitted();}
          const canSample=bash&&native?.modeReady&&native.input&&term.buffer.active.type==='normal'&&term.modes.mouseTrackingMode==='none';
          const editable=/^[^\x00-\x1f]+$/u.test(data)||/^(?:\t|\x1b\[(?:[A-DHFZ]|[13-8]~)|\x1b\[200~[\s\S]*\x1b\[201~)$/.test(data);
          void dispatch(canSample&&editable&&!target.composing?data+bashBufferKey:data,true);
          return;
        }
        // xterm may bracket a native clipboard paste; these are transport markers, not CLI input.
        const pasted=target.pasting||data.includes('\x1b[200~')||data.length>1&&/[\r\n]/.test(data);data=data.replace(/\x1b\[20[01]~/g,'');
        let chars=Array.from(this.buffers.get(presentationId)||'');
        if(['\x1b[A','\x1b[B'].includes(data)){target.historyIndex=Math.max(0,Math.min(target.history.length,target.historyIndex+(data==='\x1b[A'?-1:1)));const value=target.history[target.historyIndex]||'';this.buffers.set(presentationId,value);target.cursor=Array.from(value).length;draw();return;}
        if(['\x1b[D','\x1b[C','\x01','\x05','\x1b[H','\x1b[F','\x1b[3~'].includes(data)){
          if(data==='\x1b[D')target.cursor=Math.max(0,target.cursor-1);else if(data==='\x1b[C')target.cursor=Math.min(chars.length,target.cursor+1);else if(['\x01','\x1b[H'].includes(data))target.cursor=0;else if(data==='\x1b[3~')chars.splice(target.cursor,1);else target.cursor=chars.length;
          this.buffers.set(presentationId,chars.join(''));draw();return;
        }
        if(data.startsWith('\x1b'))return;
        for(const character of data){
          if(character==='\r'||character==='\n'){
            if(character==='\n'&&target.lastCR){target.lastCR=false;continue;}target.lastCR=character==='\r';
            const command=chars.join('');chars=[];target.cursor=0;this.buffers.set(presentationId,'');term.write('\r\n');
            if(command.trim()){target.history.push(command);target.historyIndex=target.history.length;void dispatch(command,false,pasted?'paste':'keyboard');}else draw();
          }else if(character==='\u007f'||character==='\b'){target.lastCR=false;if(target.cursor>0)chars.splice(--target.cursor,1);this.buffers.set(presentationId,chars.join(''));draw();}
          else if(character>=' '||character==='\t'){target.lastCR=false;chars.splice(target.cursor++,0,character);this.buffers.set(presentationId,chars.join(''));draw();}
        }
      };
      target.flushDeferredInput=()=>{const id=target.presentationId,queue=target.deferredInputs?.get(id);if(!queue?.length||isMounting()||target.replayingDeferred)return;target.replayingDeferred=true;
        try{while(queue.length&&!isMounting()){
          const item=queue[0];if(item.kind==='paste'&&!item.payload.ready)break;queue.shift();
          if(item.kind==='paste'){if(item.payload.error){target.clipboardReceipt='PASTE_FAILED';term.writeln('\r\n[clipboard] '+String(item.payload.error.message||item.payload.error));}else if(!target.readOnly){target.pasting=true;try{term.paste(item.payload.text);}finally{target.pasting=false;}target.clipboardReceipt='PASTED';}}
          else if(item.kind==='key')handleKey({...item.payload,preventDefault(){},stopPropagation(){}});
          else if(item.kind==='binary'){if(!target.readOnly&&(target.provider.rawTerminal||target.provider.pty||target.provider.conpty))void dispatch(item.payload,true,'binary',null,true);}
          else{const pasting=target.pasting;target.pasting=item.payload.pasting;try{handleData(item.payload.data);}finally{target.pasting=pasting;}}
        }}finally{target.replayingDeferred=false;if(!queue.length)target.deferredInputs.delete(id);}
      };
      target.disposables.push(term.onData(data=>{if(inputWaiting()){defer('data',{data,pasting:target.pasting});return;}handleData(data);}));
      // A native shell owns its cursor. An explicit shared composer gives safe
      // pointer editing without guessing shell arrow-control support.
      const controls=document.createElement('details');controls.dataset.terminalComposer=presentationId;controls.className='terminal-command-composer';
      controls.innerHTML=`<summary>${T('تحرير نص بالمؤشر','Compose input with pointer')}</summary><label>${target.provider.rawTerminal?T('نص يُرسل إلى إدخال الجلسة الأصلية','Text to send to native session input'):T('الأمر الحالي؛ لا يُرسل حتى تختار إرسال','Current command; sent only when you choose Send')}<textarea dir="ltr" rows="3" spellcheck="false" aria-label="${T('محرر أمر الطرفية','Terminal command editor')}"></textarea></label><button class="btn" type="button">${T('إرسال إلى الجلسة','Send to session')}</button>`;
      controls.style.cssText='padding:8px;border-block-start:1px solid var(--line);font-size:12px;max-height:180px;overflow:auto;';const field=controls.querySelector('textarea'),send=controls.querySelector('button');field.style.cssText='display:block;width:100%;box-sizing:border-box;min-height:60px;resize:vertical;white-space:pre;font:13px Consolas,monospace;background:var(--bg);color:var(--text);border:1px solid var(--line2);padding:8px';
      const sendStatus=document.createElement('output');sendStatus.setAttribute('role','status');controls.append(sendStatus);
      const composeStates=new Map<string,{draft:string|null;sentCount:number;intent:string|null}>();
      const composeState=(id:string)=>{
        if(!composeStates.has(id)){
          let draft=null;try{draft=sessionStorage.getItem('cep.operational.composer:'+id);}catch{}
          composeStates.set(id,{draft,sentCount:0,intent:null});
        }
        return composeStates.get(id);
      };
      target.syncComposer=()=>{
        field.value=composeState(target.presentationId).draft??(target.provider.rawTerminal?'':this.buffers.get(target.presentationId)||'');
        host.dataset.composerReceipt='';
      };
      field.addEventListener('input',()=>{
        const id=target.presentationId,state=composeState(id);
        state.draft=field.value;state.sentCount=0;state.intent=null;
        try{sessionStorage.setItem('cep.operational.composer:'+id,field.value);}catch{}
      });
      target.syncComposer();
      controls.addEventListener('toggle',()=>{if(controls.open){target.syncComposer();field.focus();}});
      send.onclick=async()=>{
        if(target.readOnly||send.disabled)return;
        send.disabled=true;field.readOnly=true;controls.setAttribute('aria-busy','true');
        const submittingId=target.presentationId,composer=composeState(submittingId);
        const intent=composer.intent??=nextInputIntent();
        const value=field.value.replace(/\r\n?/g,'\n');
        sendStatus.textContent=T('بانتظار إقرار الجلسة','Waiting for session acknowledgment');
        host.dataset.composerReceipt='PENDING';
        try{
          if(target.provider.rawTerminal||target.provider.pty||target.provider.conpty){
            target.nativePromptReady=false;
            target.nativeProjection?.submitted();
            const receipt=await dispatch(value.replace(/\n/g,'\r')+'\r',true,'composer',intent);
            if(receipt?.ok!==true)throw Error(receipt?.code||'INPUT_ACKNOWLEDGMENT_REQUIRED');
          }else{
            this.buffers.set(presentationId,'');target.cursor=0;
            const commands=value.split('\n').filter(command=>command.trim());
            for(let i=composer.sentCount;i<commands.length;i++){
              term.write('\r\n'+colorTerminalInput(commands[i])+'\r\n');
              const receipt=await dispatch(commands[i],false,'composer',intent+':'+i);
              if(receipt?.ok!==true)throw Error(receipt?.code||'INPUT_ACKNOWLEDGMENT_REQUIRED');
              composer.sentCount=i+1;
            }
          }
          if(composer.intent===intent){
            if(target.presentationId===submittingId)field.value='';
            composer.draft='';composer.sentCount=0;composer.intent=null;
            try{sessionStorage.removeItem('cep.operational.composer:'+submittingId)}catch{}
          }
          sendStatus.textContent=T('تم تسليم الإدخال للجلسة','Input acknowledged by session');
          host.dataset.composerReceipt='ACKNOWLEDGED';
        }catch(error){
          sendStatus.textContent=T('لم يُؤكد الإرسال؛ المسودة محفوظة. ','Send not acknowledged; draft retained. ')+String(error.message||error);
          host.dataset.composerReceipt='FAILED_DRAFT_RETAINED';
        }finally{
          send.disabled=false;field.readOnly=false;controls.removeAttribute('aria-busy');
        }
      };
      host.after(controls);target.disposables.push({dispose:()=>controls.remove()});
      host.addEventListener('pointerup',async event=>{if(event.button!==0||target.readOnly||term.hasSelection()||target.composing)return;const screen=term.element?.querySelector('.xterm-screen'),rect=screen?.getBoundingClientRect();if(!rect)return;const row=Math.floor((event.clientY-rect.top)/(rect.height/term.rows)),column=Math.floor((event.clientX-rect.left)/(rect.width/term.cols));
        if(target.provider.rawTerminal||target.provider.pty||target.provider.conpty){
          const bash=currentSession()?.profile?.shellIntegration==='CEP_BASH_READLINE_V1';
          if(!target.integrated&&!bash||!target.nativePromptReady||term.buffer.active.type!=='normal'||target.nativeProjection?.parser.modes.mouseTrackingMode!=='none'||row<0||row>=term.rows)return;
          const sequence=target.nativeCaretSequence||0,query=await dispatch(bash?bashBufferKey:powerShellCaretInput(),true,'pointer-buffer-query');if(query?.ok!==true)return;
          const deadline=performance.now()+1200;while((target.nativeCaretSequence||0)<=sequence&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,15));
          if((target.nativeCaretSequence||0)<=sequence||!target.nativePromptReady||target.composing||target.readOnly||term.hasSelection()||term.modes.mouseTrackingMode!=='none')return;
          const map=nativeInputCellMap(term,target.nativeCaretReceipt.line);target.nativeInputMap=map;if(!map)return;
          const candidates=map.cells.filter(cell=>cell.row===row),first=candidates[0],last=candidates.at(-1);if(!first||column<first.column)return;
          const cell=candidates.find(cell=>column>=cell.column&&column<cell.column+Math.max(1,cell.width));
          if(!cell&&column<last.column)return;const offset=cell?.offset??(row===map.cells.at(-1).row?map.text.length:null);if(offset===null)return;
          const key=bash?Array.from(String(Array.from(map.text.slice(0,offset)).length),digit=>'\x1b'+digit).join('')+'\x1b[79;93~':powerShellCaretInput(offset);
          void dispatch(key,true,'pointer-caret');return;
        }
        const cursor=term.buffer.active.cursorY;if(row!==cursor)return;const length=Array.from(this.buffers.get(presentationId)||'').length;target.cursor=Math.max(0,Math.min(length,column-Array.from(target.prompt.replace(/\x1b\[[0-9;]*m/g,'')).length));draw();});
      host.addEventListener('compositionstart',()=>target.composing=true,true);host.addEventListener('compositionend',()=>target.composing=false,true);
      target.disposables.push(term.onResize(size=>{
        target.nativeProjection?.resize(size.cols,size.rows);
        return target.routeResize?.({presentationId:target.presentationId,cols:size.cols,rows:size.rows});
      }));
      const copy=(event:ClipboardEvent)=>{if(!term.hasSelection()||!event.clipboardData)return;const payload=terminalSelectionClipboard(term);event.preventDefault();event.stopPropagation();event.clipboardData.setData('text/plain',payload.plain);event.clipboardData.setData('text/html',payload.html);target.clipboardReceipt='COPIED';};term.element.addEventListener('copy',copy,true);target.disposables.push({dispose:()=>term.element?.removeEventListener('copy',copy,true)});
      target.disposables.push(term.onWriteParsed(()=>target.writeGeneration=(target.writeGeneration||0)+1));
    };
    if(!entry||!entry.term.element?.isConnected){
      if(entry){this.captureTranscript(entry);clearTimeout(entry.archiveTimer);for(const disposable of entry.disposables)disposable.dispose?.();entry.term.dispose();this.instances.delete(renderKey)}
      const term=new Terminal({convertEol:!(provider.rawTerminal||provider.pty||provider.conpty),cursorBlink:true,scrollback:5000,allowProposedApi:false,disableStdin:inputReadOnly,screenReaderMode:true,fontFamily:'Cascadia Code, Consolas, monospace',fontSize:this.fontSize,theme:{background:'#071521',foreground:'#d5e6f2',cursor:'#60d5ed',selectionBackground:'#335d78',black:'#102331',red:'#f08080',green:'#83caa2',yellow:'#e5bf79',blue:'#88b9ed',magenta:'#bda1e3',cyan:'#72cbe5',white:'#e3edf5'}});term.open(host);
      entry={term,host,presentationId,mounting:true,storageKey:renderKey,integrated:session.profile?.shellIntegration==='CEP_PSREADLINE_V1',disposables:[],lastOutputBytes:0,lastOutputCursor:0,lastLineCount:0,generation:generationOf(reconciledSession),readOnly:inputReadOnly,forcedReadOnly:readOnly,provider,routeInput,routeResize,onModeCommand,providerRuntime,sessionId:session.id,prompt:String(prompt||''),timings:[],streamSubscription:null,nativeCheckpointStates:{...savedPresentation?.transcript?.nativeStates}};
      this.instances.set(renderKey,entry);bindInput(term,entry);if(Array.isArray(savedPresentation?.transcript?.lines)&&savedPresentation.transcript.lines.length<=5000&&savedPresentation.transcript.lines.every(line=>typeof line==='string'&&line.length<=20000)){entry.transcript=savedPresentation.transcript;const lines=Array.isArray(entry.transcript.ansiLines)&&entry.transcript.ansiLines.length===entry.transcript.lines.length?entry.transcript.ansiLines:entry.transcript.lines;term.write(lines.map((line,i)=>(i&&!entry.transcript.wrapped?.[i]?'\r\n':'')+line).join('')+'\r\n');}
      entry.transcriptHistory=new TerminalTranscript(term,renderKey);
      entry.disposables.push(entry.transcriptHistory);
    }else{entry.host=host;const switched=entry.presentationId!==presentationId;entry.presentationId=presentationId;entry.integrated=session.profile?.shellIntegration==='CEP_PSREADLINE_V1';entry.sessionId=session.id;entry.term.options.convertEol=!(provider.rawTerminal||provider.pty||provider.conpty);if(switched){entry.readOnly=true;await entry.nativeProjection?.suspend();this.scheduleTranscript(entry);stream.promptRendered=false;}entry.readOnly=inputReadOnly;entry.forcedReadOnly=readOnly;entry.provider=provider;entry.providerRuntime=providerRuntime;entry.prompt=String(prompt||'');entry.routeInput=routeInput;entry.routeResize=routeResize;entry.onModeCommand=onModeCommand;entry.term.options.disableStdin=inputReadOnly;if(switched)entry.syncComposer?.();host.setAttribute('aria-readonly',String(inputReadOnly));}
    entry.transcriptHistory?.attach(host);
    if(provider.rawTerminal||provider.pty||provider.conpty){
      entry.nativeSources??=new Map();let native=entry.nativeSources.get(streamKey);
      if(!native){native=new NativeTerminalProjection(Terminal,entry.term,{modeKey:session.profile?.modeKey,
        promptGrammar:provider.runtimeTruth==='DEVICE'&&session.deviceBinding?.engine==='dynamips'?'ios':null,onMode:({line,sequence})=>{
        queueMicrotask(()=>{
          if(entry.presentationId!==streamKey||this.requestedPresentations.get(renderKey)!==streamKey||entry.readOnly)return;
          void Promise.resolve(entry.onModeCommand?.({presentationId:streamKey,sessionId:session.id,epoch:session.epoch,sequence,command:line})).catch(error=>{
            if(entry.presentationId===streamKey)entry.term.writeln('\r\n'+String(error?.message||error));
          });
        });
      },onReadline:receipt=>{
        if(entry.presentationId!==streamKey)return;
        entry.nativeCaretReceipt=receipt;entry.nativeCaretSequence=(entry.nativeCaretSequence||0)+1;
        entry.host.dataset.nativeCaretReceipt=JSON.stringify(receipt);
      },onInput:data=>{void routeInput({presentationId,rawInput:data,rawStream:true,inputOrigin:'native-terminal-response'});},onBackground:(text,source)=>{
        const name=provider.runtimeTruth==='CONTAINER'?String(session.containerBinding?.target?.name||'').replace(/[\x00-\x1f\x7f]/g,''):'';
        const caption=provider.runtimeTruth==='DEVICE'?(session.profile?.label||'Device'):provider.runtimeTruth==='CONTAINER'?'Container '+name:'PowerShell';
        const attributed='\x1b[36m['+caption+']\x1b[0m\r\n'+text;
        if(entry.nativeProjection?.active&&entry.nativeProjection!==source)void entry.nativeProjection.appendExternal(attributed);
        else{entry.term.write('\r\x1b[2K'+attributed+'\r\n');if(!entry.provider.rawTerminal&&!entry.provider.pty&&!entry.provider.conpty)entry.draw?.();}
        return true;
      },onClear:async source=>{try{await entry.clearLogicalPresentation(source);if(!entry.provider.rawTerminal&&!entry.provider.pty&&!entry.provider.conpty)entry.draw?.();}catch(error){entry.clipboardReceipt='TRANSCRIPT_CLEAR_FAILED';entry.term.writeln('\r\n'+String(error.message||error));}},onOsc:data=>{
        if(data==='CEP;prompt'&&entry.presentationId===streamKey)entry.nativePromptReady=true;
        if(data.startsWith('CEP;caret;')){try{entry.nativeCaretReceipt=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(data.slice(10)),c=>c.charCodeAt(0))));entry.nativeCaretSequence=(entry.nativeCaretSequence||0)+1;entry.host.dataset.nativeCaretReceipt=JSON.stringify(entry.nativeCaretReceipt);}catch{}}
      }});entry.nativeSources.set(streamKey,native);entry.disposables.push({dispose:()=>native.dispose()});const checkpoint=entry.nativeCheckpointStates?.[streamKey];if(checkpoint?.sourceEpoch===session.epoch){await native.restore(checkpoint.state);delete entry.nativeCheckpointStates[streamKey];stream.lastOutputCursor=checkpoint.state.parsedCursor;native.resize(entry.term.cols,entry.term.rows);}else{
        // A cold attachment has no local VT screen checkpoint. Synchronize
        // ConPTY's real viewport once so its repaint establishes authoritative
        // cursor coordinates; replaying old absolute VT at a new size cannot.
        if(provider.conpty&&reconciledSession.attachedExisting===true){const synced=await routeResize?.({presentationId,cols:entry.term.cols,rows:entry.term.rows});if(synced?.ok===false)throw Error('NATIVE_REATTACH_VIEWPORT_UNCONFIRMED');}
        const retained=rawBytes(reconciledSession);if(retained?.length&&stream.lastOutputCursor>0)await native.feed(retained,{restore:true,cursor:stream.lastOutputCursor});}}
      entry.nativeProjection=native;
    }else entry.nativeProjection=null;
    if(earlySubscription){stream.streamSubscription=earlySubscription;entry.disposables.push(earlySubscription)}
    if(provider.rawTerminal||provider.pty||provider.conpty){
      const generation=generationOf(reconciledSession);if(generation!==stream.generation){entry.term.write('\r\n[provider output generation changed]\r\n');stream.lastOutputBytes=0;stream.lastOutputCursor=0;stream.generation=generation}
      const raw=rawBytes(reconciledSession),reconciledCursor=Number(reconciledSession?.outputCursor??raw?.length??stream.lastOutputCursor);if(raw&&reconciledCursor>stream.lastOutputCursor){await entry.nativeProjection.feed(raw.slice(Math.max(0,raw.length-(reconciledCursor-stream.lastOutputCursor))),{cursor:reconciledCursor});stream.lastOutputBytes=raw.length;this.scheduleTranscript(entry);}
      stream.lastOutputCursor=Math.max(stream.lastOutputCursor||0,reconciledCursor);
      if(entry.nativeProjection.parser.cols!==entry.term.cols||entry.nativeProjection.parser.rows!==entry.term.rows){
        const result=await routeResize?.({presentationId,cols:entry.term.cols,rows:entry.term.rows});
        if(result?.ok===true)entry.nativeProjection.resize(entry.term.cols,entry.term.rows);
      }
      entry.nativePromptReady=!!entry.nativeProjection.input;await entry.nativeProjection.activate();buffering=false;
      for(const event of buffered){if(Number.isFinite(Number(event?.generation))&&Number(event.generation)<stream.generation)continue;if(event?.type==='output'&&Number.isFinite(Number(event.cursor))&&Number(event.cursor)<=reconciledCursor)continue;applyStreamEvent(event)}
      if(providerRuntime?.subscribe&&!stream.streamSubscription){stream.streamSubscription=providerRuntime.subscribe(session.id,applyStreamEvent);entry.disposables.push(stream.streamSubscription)}
    }else{
      buffering=false;earlySubscription?.dispose?.();
      const lines=Array.isArray(reconciledSession?.lines)?reconciledSession.lines:[];for(let index=stream.lastLineCount;index<lines.length;index++){const line=lines[index];entry.term.writeln(colorTerminalInput(line.command));entry.term.writeln(colorTerminalOutput(line.output??''))}stream.lastLineCount=lines.length;if(!lines.length&&provider.help&&!stream.welcomeRendered){entry.term.writeln(provider.help);stream.welcomeRendered=true;}if(!stream.promptRendered){entry.term.write('\x1b[36m'+entry.prompt+'\x1b[0m'+colorTerminalInput(this.buffers.get(presentationId)||''));stream.promptRendered=true;}
    }
    if(!entry.fitObserver&&typeof ResizeObserver==='function'){
      const fit=()=>{if(!host.isConnected)return;const cell=entry.term._core?._renderService?.dimensions?.css?.cell;if(!cell?.width||!cell?.height)return;const style=getComputedStyle(host),w=host.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-16,h=host.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);if(w>0&&h>0){const cols=Math.max(10,Math.floor(w/cell.width)),rows=Math.max(2,Math.floor(h/cell.height));if(cols!==entry.term.cols||rows!==entry.term.rows)entry.term.resize(cols,rows);}};
      entry.fit=fit;entry.fitObserver=new ResizeObserver(fit);entry.fitObserver.observe(host);entry.disposables.push({dispose:()=>entry.fitObserver.disconnect()});requestAnimationFrame(fit);
    }
    if(Number.isFinite(entry.restoreViewportY)){const viewportY=entry.restoreViewportY;entry.restoreViewportY=null;entry.term.write('',()=>entry.term.scrollToLine(Math.min(viewportY,entry.term.buffer.active.baseY)));}
    if(this.mountGenerations.get(renderKey)!==mountGeneration||this.requestedPresentations.get(renderKey)!==presentationId)return;
    entry.mounting=false;entry.flushDeferredInput?.();
    if(focus)queueMicrotask(()=>entry.term.focus());
  }
  setFontSize(value){this.fontSize=Math.max(10,Math.min(24,Number(value)||13));for(const entry of this.instances.values()){entry.term.options.fontSize=this.fontSize;requestAnimationFrame(()=>entry.fit?.());}return this.fontSize;}
  async clearPresentation(id){
    const entry=this.instances.get(id);
    if(!entry?.clearLogicalPresentation)throw Error('TERMINAL_PRESENTATION_UNAVAILABLE');
    await entry.clearLogicalPresentation();
    entry.term.focus();
  }
  dispose(presentationId?:string){if(presentationId===undefined){globalThis.window?.removeEventListener('pagehide',this.onPageHide);for(const id of [...this.instances.keys()])this.dispose(id);return;}const entry=this.instances.get(presentationId);if(entry){this.captureTranscript(entry);clearTimeout(entry.archiveTimer);for(const disposable of entry.disposables)disposable.dispose?.();entry.term.dispose();this.instances.delete(presentationId);this.buffers.delete(presentationId)}this.requestedPresentations.delete(presentationId);this.mountGenerations.delete(presentationId)}
}
