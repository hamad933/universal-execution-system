import {runResidualUI} from './ues-r03-dispatch.mjs';
import {editorNativeInputProof,spatialNativeInputProof,sourceRelationNativeProof} from './owner-native-input-ui-cdp-proof.mjs';
import {ownerReferenceMoveProof,ownerLargeTransferProof} from './owner-reference-move-cdp-proof.mjs';
import {ownerQualifiedReferenceProof} from './owner-qualified-reference-cdp-proof.mjs';
import {noteGutterOpen,noteGutterSetup,noteGutterCheckPreview,noteGutterFinish,noteDeferredPasteSetup,noteDeferredPasteMoveFocus,noteDeferredPasteFinish} from './owner-notes-gutter-cdp-proof.mjs';
import {actualVisualizeCrossViewMoveProof,coordinateNativeCapture,coordinateNativeDestination,coordinateNativeMoved,coordinateNativeHistory} from './owner-coordinated-view-move-cdp-proof.mjs';
import {seedOwnerStructuralRemovalUI,ownerStructuralRemovalUI,ownerStructuralRemovalCheck} from './owner-structural-removal-ui-cdp-proof.mjs';
import {ownerMarqueeSetup,ownerMarqueePreview,ownerMarqueeFinish,ownerMarqueeTableSetup,ownerMarqueeTableFinish} from './owner-marquee-ui-cdp-proof.mjs';
import {ownerTransferCapture,ownerTransferDestination,ownerTransferFinish} from './owner-transfer-ui-cdp-proof.mjs';
import {seedOwnerSpatialUI,ownerSpatialUIProof,ownerRenameSetup,ownerRenameCommit,seedOwnerScenarioUI,ownerScenarioSetup,ownerScenarioRename,ownerScenarioLayout} from './owner-spatial-ui-cdp-proof.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { actualStructuredHostSetup,actualStructuredHostAfterCut,actualStructuredHostFinish,actualNotesUtilityClipboardProof,actualLearnClipboardCreate,actualLearnClipboardSetup,actualLearnMarkedCopySetup,actualLearnMarkedAfterCopy,actualLearnMarkedAfterCut,actualLearnMarkedPlainSetup,actualLearnMarkedPlainAfter,actualLearnMarkedFinish,actualLearnCellResumeSetup,actualLearnCellResumeAfterPaste,actualLearnCellResumeAfterReplay,actualLearnFocusedCellCopySetup,actualLearnFocusedCellAfterCopy,actualLearnFocusedCellAfterCut,actualLearnFocusedCellFinish,actualCellClipboardParity,actualLearnColumnInputReady,actualCrossDocumentClipboardProof,actualWorkingFingerprintProof,actualLearnCellResumePointerReady,actualLearnCellResumeCheckHit,actualSparseSelectionIndexProof,actualLearnMarkedGutterSetup,actualLearnMarkedGutterPreview,actualLearnMarkedGutterFinish,actualVisualizeCrossViewCopyProof } from './actual-structured-host-cdp-proof.mjs';
import { clipboardIntentNavigationProof } from './structured-intent-navigation-cdp-proof.mjs';
import { cutProviderFenceProof } from './structured-cut-provider-fence-cdp-proof.mjs';
import { durableResumeSetup,durableResumeAfterCut,durableResumeAfterPaste,durableResumeFinish } from './structured-durable-resume-cdp-proof.mjs';
import { durableCutProofSetup,durableCutProofAfterCut,durableCutProofFinish } from './structured-durable-cut-cdp-proof.mjs';
import { structuredInlineProofSetup,structuredInlineAfterCut,structuredInlineAfterPaste,structuredToggleAfterCut,structuredToggleAfterPaste,structuredCodeAfterCut,structuredCodeAfterPaste,structuredInlineFinish } from './structured-inline-cdp-proof.mjs';
import { structuredClipboardProof } from './structured-clipboard-cdp-proof.mjs';
import { structuredMoveProofSetup,structuredMoveAfterCut,structuredMoveAfterPaste,structuredMoveAfterReplay,structuredMoveAfterWholeCut,structuredMoveAfterWholePaste,structuredCopyAfterCopy,structuredMoveFinish } from './structured-move-cdp-proof.mjs';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const target=process.argv[2];
const ownerReferenceMoveOnly=process.argv[3]==='owner-reference-move-ui';
const ownerResidualOnly=process.argv[3]==='owner-residual-ui';
const ownerNotesGutterOnly=process.argv[3]==='owner-notes-gutter-ui';
const ownerCrossDocumentHistoryOnly=process.argv[3]==='owner-cross-document-history-ui';
const ownerCrossViewMoveOnly=process.argv[3]==='owner-cross-view-move-ui';
const ownerAuthoredRenameOnly=process.argv[3]==='owner-authored-rename-ui';
const ownerMarqueeOnly=process.argv[3]==='owner-marquee-ui',ownerRemovalOnly=process.argv[3]==='owner-removal-ui';
const ownerClipboardOnly=process.argv[3]==='owner-clipboard-ui';
const ownerSpatialClipboardOnly=process.argv[3]==='owner-spatial-clipboard-ui';
const ownerTransferOnly=process.argv[3]==='owner-transfer-ui'||ownerSpatialClipboardOnly,ownerSpatialOnly=process.argv[3]==='owner-spatial-ui'||ownerTransferOnly;
if(!/^http:\/\/127\.0\.0\.1:\d+\//.test(target||''))throw Error('CEP_LOCAL_BROWSER_URL_REQUIRED');
const browserPath=[
  process.env.CEP_CHROME_BINARY,
  join(process.env.ProgramFiles||'C:/Program Files','Google','Chrome','Application','chrome.exe'),
  join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Google','Chrome','Application','chrome.exe'),
  join(process.env.LOCALAPPDATA||'C:/Users/Public/AppData/Local','Google','Chrome','Application','chrome.exe')
].filter(Boolean).find(existsSync);
if(!browserPath)throw Error('GOOGLE_CHROME_NOT_INSTALLED_ON_RUNNER');
const profile=mkdtempSync(join(tmpdir(),'cep-win-cdp-'));
const options=[
  ...((ownerResidualOnly||ownerClipboardOnly||ownerMarqueeOnly||ownerSpatialClipboardOnly||ownerAuthoredRenameOnly||ownerCrossViewMoveOnly||ownerCrossDocumentHistoryOnly||ownerNotesGutterOnly||ownerReferenceMoveOnly)?['--window-size=1440,1000']:['--headless=new']),'--disable-gpu','--no-first-run','--no-default-browser-check',
  '--disable-extensions','--disable-background-networking',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding',
  '--no-proxy-server','--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
];
const child=spawn(browserPath,options,{stdio:['ignore','ignore','pipe'],windowsHide:true});
let browserError='',chromeClosed=false,connection=null,last={},events=[];
child.stderr.on('data',part=>{if(browserError.length<16000)browserError+=part.toString()});
child.on('error',err=>{browserError+='CHROME_SPAWN_ERROR:'+String(err);chromeClosed=true});
child.on('exit',()=>{chromeClosed=true});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hardTimeout=setTimeout(()=>{console.error('CHROME_CDP_HARD_TIMEOUT');try{child.kill()}catch{}process.exit(1)},ownerResidualOnly?420000:(ownerClipboardOnly||ownerSpatialClipboardOnly)?180000:(ownerSpatialOnly||ownerMarqueeOnly||ownerRemovalOnly||ownerAuthoredRenameOnly||ownerCrossViewMoveOnly||ownerCrossDocumentHistoryOnly||ownerNotesGutterOnly||ownerReferenceMoveOnly)?130000:85000);

async function verify(){
  let port=null;
  const until=Date.now()+60000;
  while(Date.now()<until){
    if(chromeClosed)throw Error('CHROME_EXITED_BEFORE_CDP_START');
    const active=join(profile,'DevToolsActivePort');
    if(existsSync(active)){
      // Chrome may create DevToolsActivePort before releasing the Windows file handle.
      // Only transient startup-file errors retry within the existing deadline.
      try{
        const first=readFileSync(active,'utf8').split(/\r?\n/)[0];
        const observed=/^\d+$/.test(first)?Number(first):0;
        if(Number.isInteger(observed)&&observed>0&&observed<=65535){port=observed;break}
      }catch(error){if(!['EBUSY','EPERM','EACCES','ENOENT'].includes(error?.code))throw error;}
    }
    await sleep(200);
  }
  if(!port)throw Error('CHROME_CDP_LISTEN_TIMEOUT:'+browserError.slice(-1000));
  let page=null;
  for(let i=0;i<30;i++){
    try{
      const response=await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1500)});
      const pages=await response.json();
      page=pages.find(p=>p.type==='page'&&p.webSocketDebuggerUrl);
      if(page)break;
    }catch{}
    await sleep(200);
  }
  if(!page)throw Error('CHROME_CDP_PAGE_UNAVAILABLE');
  connection=new WebSocket(page.webSocketDebuggerUrl);
  await Promise.race([
    new Promise((resolve,reject)=>{
      connection.addEventListener('open',resolve,{once:true});
      connection.addEventListener('error',()=>reject(Error('CHROME_CDP_WEBSOCKET_ERROR')),{once:true});
    }),
    sleep(10000).then(()=>{throw Error('CHROME_CDP_WEBSOCKET_TIMEOUT')})
  ]);
  let seq=0;
  const requests=new Map();
  const networkUrls=new Map();
  connection.addEventListener('message',event=>{
    let message;try{message=JSON.parse(event.data)}catch{return}
    if(message.id&&requests.has(message.id)){
      const receiver=requests.get(message.id);requests.delete(message.id);
      if(message.error)receiver.reject(Error(message.error.message||'CDP_ERROR'));
      else receiver.resolve(message.result||{});
    }else if(message.method==='Page.javascriptDialogOpening'){
      const dialog=message.params||{};
      console.error('CDP_NAVIGATION_DIALOG',JSON.stringify({type:dialog.type,url:dialog.url}));
      if(ownerResidualOnly&&process.env.CEP_OWNER_RESIDUAL_CASE==='spatial-ack-recovery'&&dialog.type==='beforeunload'){
        // A test-owned committed fixture is deliberately leaving the realm.
        // Record the real browser confirmation rather than silently blocking CDP.
        call('Page.handleJavaScriptDialog',{accept:true},10000).then(()=>console.log('PASS_ACK_TEST_BROWSER_NAVIGATION_CONFIRMATION')).catch(error=>events.push('ACK_NAVIGATION_DIALOG:'+String(error.message||error)));
      }
    }else if(message.method==='Runtime.exceptionThrown'){
      events.push('JS_EXCEPTION:'+String(message.params?.exceptionDetails?.text||''));
    }else if(message.method==='Network.requestWillBeSent'){
      networkUrls.set(message.params?.requestId,String(message.params?.request?.url||''));
    }else if(message.method==='Network.loadingFailed'){
      events.push('NETWORK:'+String(networkUrls.get(message.params?.requestId)||'?')+':'+String(message.params?.errorText||''));
    }
  });
  function call(method,params={},timeout=6000){
    const id=++seq;
    const response=new Promise((resolve,reject)=>requests.set(id,{resolve,reject}));
    connection.send(JSON.stringify({id,method,params}));
    return Promise.race([response,sleep(timeout).then(()=>{requests.delete(id);throw Error('CDP_COMMAND_TIMEOUT:'+method)})]);
  }
  await call('Runtime.enable');
  await call('Page.enable');
  await call('Network.enable');
  await call('Page.navigate',{url:target});
  const expression="(()=>({href:location.href,title:document.title,readyState:document.readyState,hydrated:document.body?.dataset?.cepHydrated??null,sourceState:document.body?.dataset?.cepSourceState??null,shell:!!document.querySelector('.foundation-shell'),center:!!document.getElementById('centerPane'),foundation:!!window.CEPFoundation,consumer:window.CEPFoundation?.consumer??null,documentId:window.CEPFoundation?.structured?.identity?.()?.id??null,bootstrap:window.CEPFoundation?.persistence?.bootstrap?.code??null,bootstrapOk:window.CEPFoundation?.persistence?.bootstrap?.ok??null,clientBaseUrl:window.CEPFoundation?.persistence?.client?.baseUrl??null,lastReceipt:window.CEPFoundation?.persistence?.client?.lastReceipt??null,routeTrace:(window.CEPRouteTrace||[]).slice(-3),bodyText:(document.body?.innerText||'').slice(0,160)}))()";
  const deadline=Date.now()+45000;
  while(Date.now()<deadline){
    if(chromeClosed)throw Error('CHROME_EXITED_DURING_CDP_NAVIGATION');
    const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    last=result.result?.value||{};
    if(last.hydrated==='true'&&last.sourceState==='ready'&&last.shell&&last.center&&last.foundation){
      console.log('PASS_CHROME_CDP_HYDRATED_LIBRARY_DOM',JSON.stringify(last));
      await call('Page.bringToFront');
      await call('Emulation.setFocusEmulationEnabled',{enabled:true});
      const focus=await call('Runtime.evaluate',{expression:'document.hasFocus()',returnByValue:true});
      if(focus.result?.value!==true)throw Error('CLIPBOARD_BROWSER_FOCUS_NOT_ESTABLISHED');
      await call('Browser.grantPermissions',{origin:new URL(target).origin,permissions:['clipboardReadWrite','clipboardSanitizedWrite']});
      if(ownerResidualOnly){
        const run=async(fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},65000);if(result.exceptionDetails)throw Error('RESIDUAL_UI:'+JSON.stringify(result.exceptionDetails));return result.result?.value;};
        await runResidualUI({run,call,target,caseName:process.env.CEP_OWNER_RESIDUAL_CASE||'transfer'});return;
      }
      if(ownerReferenceMoveOnly){
        const large=process.env.CEP_OWNER_RESIDUAL_CASE==='large-transfer',qualified=process.env.CEP_OWNER_RESIDUAL_CASE==='qualified-reference',proof=large?ownerLargeTransferProof:qualified?ownerQualifiedReferenceProof:ownerReferenceMoveProof;
        const result=await call('Runtime.evaluate',{expression:'('+proof.toString()+')()',returnByValue:true,awaitPromise:true,userGesture:true},large?240000:65000);
        if(result.exceptionDetails)throw Error('OWNER_REFERENCE_MOVE_FAILURE:'+JSON.stringify(result.exceptionDetails));
        if(!result.result?.value?.checks?.length)throw Error('OWNER_REFERENCE_MOVE_PROOF_MISSING');
        console.log(large?'PASS_OWNER_LARGE_TRANSFER':qualified?'PASS_OWNER_QUALIFIED_REFERENCE':'PASS_OWNER_REFERENCE_MOVE',JSON.stringify(result.result.value));
        if(qualified){
          const witness=result.result.value.route;
          const url=new URL(target);url.searchParams.set('surface','library');url.searchParams.set('sourceDocumentId',witness.documentId);url.hash='block-'+encodeURIComponent(witness.blockId);
          await call('Runtime.evaluate',{expression:'setTimeout(()=>location.assign('+JSON.stringify(url.href)+'),50);true',returnByValue:true,userGesture:true},10000);
          const deadline=Date.now()+35000;let actual=null;
          while(Date.now()<deadline){
            try{actual=(await call('Runtime.evaluate',{expression:'(()=>({url:location.href,ready:document.body?.dataset.cepHydrated,documentId:window.CEPFoundation?.structured?.identity?.().id,selected:window.CEPFoundation?.structured?.selectedFragmentIdentity?.()?.focusBlockId}))()',returnByValue:true},5000)).result?.value;if(actual?.ready==='true'&&actual.documentId===witness.holder&&actual.selected===witness.blockId)break;}catch{}
            await sleep(100);
          }
          if(actual?.documentId!==witness.holder||actual?.selected!==witness.blockId)throw Error('QUALIFIED_HISTORICAL_ROUTE_UNRESOLVED:'+JSON.stringify({witness,actual}));
          console.log('PASS_OWNER_QUALIFIED_HISTORICAL_ROUTE',JSON.stringify({witness,actual}));
        }
        return;
      }
      if(ownerNotesGutterOnly){
        const run=async(fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},30000);if(result.exceptionDetails)throw Error('OWNER_NOTES_GUTTER_FAILURE:'+JSON.stringify(result.exceptionDetails));return result.result?.value;};
        const escape=async()=>{await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});};
        const drag=async(g,preview=null,cancel=false)=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.start});await call('Input.dispatchMouseEvent',{type:'mousePressed',...g.start,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.end,button:'left',buttons:1});await sleep(40);if(preview)await run(preview);if(cancel)await escape();await call('Input.dispatchMouseEvent',{type:'mouseReleased',...g.end,button:'left',buttons:0,clickCount:1});};
        const chord=async key=>{const code='Key'+key.toUpperCase(),vk=key.toUpperCase().charCodeAt(0);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});};
        await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
        for(const kind of ['sticky','manager','quick']){
          if(kind==='manager'){
            const url=new URL(target);url.searchParams.set('surface','shell');url.searchParams.set('utility','notes');url.searchParams.delete('sourceDocumentId');await call('Page.navigate',{url:url.href},20000);
            let ready=false;for(let attempt=0;attempt<120;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,utility:document.body?.dataset?.utility,ready:!!document.querySelector('#notesManager [data-notes-action=new]')})",returnByValue:true});if(state.result?.value?.consumer==='shell'&&state.result.value.utility==='notes'&&state.result.value.ready){ready=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}
            if(!ready)throw Error('NOTES_GUTTER_MANAGER_NOT_READY');await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
          }
          const configs=kind==='sticky'?[{locale:'en',scale:1,width:1440,height:1000,side:'left'},{locale:'ar',scale:1.25,width:850,height:850,side:'right'}]:kind==='manager'?[{locale:'ar',scale:1,width:1440,height:1000,side:'left'},{locale:'en',scale:1.25,width:850,height:850,side:'right'}]:[{locale:'en',scale:1,width:1440,height:1000,side:'right'},{locale:'ar',scale:1.25,width:850,height:850,side:'left'}];
          await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
          console.log('OWNER_NOTES_GUTTER_MOUNT',JSON.stringify(await run(noteGutterOpen,kind)));
          if(process.env.CEP_OWNER_NATIVE_INPUT_PROOF==='1'){
            if(process.env.CEP_OWNER_NATIVE_NOTE&&process.env.CEP_OWNER_NATIVE_NOTE!==kind)continue;
            const exercise=()=>editorNativeInputProof({run,call,setup:async config=>{const fixture=await run(noteGutterSetup,config);await run(()=>{globalThis.__ownerMarquee.noteId=globalThis.__ownerNoteGutter.id;});return fixture;},tableSetup:(side,unmarked)=>run(ownerMarqueeTableSetup,side,unmarked),tableFinish:()=>run(ownerMarqueeTableFinish)});
            await exercise();continue;
          }
          for(const config of configs){
            await call('Emulation.setDeviceMetricsOverride',{width:config.width,height:config.height,deviceScaleFactor:1,mobile:false});
            const g=await run(noteGutterSetup,config);console.log('OWNER_NOTES_REAL_GUTTER',JSON.stringify(g));await drag(g,noteGutterCheckPreview);console.log('PASS_OWNER_NOTES_BLOCK_GUTTER',JSON.stringify(await run(noteGutterFinish,false)));await escape();
          }
          const cancel=await run(noteGutterSetup,configs[1]);await drag(cancel,noteGutterCheckPreview,true);console.log('PASS_OWNER_NOTES_CANCEL_GUTTER',JSON.stringify(await run(noteGutterFinish,true)));
          const deferred=await run(noteDeferredPasteSetup);await chord('v');const moved=await run(noteDeferredPasteMoveFocus);console.log('PASS_OWNER_NOTES_DEFERRED_VIEWPORT',JSON.stringify({deferred,moved,result:await run(noteDeferredPasteFinish)}));
        }return;
      }
      if(ownerCrossDocumentHistoryOnly){
        const notesUrl=new URL(target);notesUrl.searchParams.set('surface','shell');notesUrl.searchParams.set('utility','notes');notesUrl.searchParams.delete('sourceDocumentId');
        await call('Page.navigate',{url:notesUrl.href});
        let ready=false;
        for(let attempt=0;attempt<100;attempt++){
          try{const state=await call('Runtime.evaluate',{expression:"({utility:document.body?.dataset?.utility,consumer:window.CEPFoundation?.consumer,ready:!!document.querySelector('#notesManager [data-notes-action=new]')})",returnByValue:true});if(state.result?.value?.utility==='notes'&&state.result.value.consumer==='shell'&&state.result.value.ready){ready=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}
          await sleep(250);
        }
        if(!ready)throw Error('OWNER_CROSS_HISTORY_NOTES_NOT_READY');
        await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
        const result=await call('Runtime.evaluate',{expression:'('+actualNotesUtilityClipboardProof.toString()+')(('+actualCellClipboardParity.toString()+'),('+actualCrossDocumentClipboardProof.toString()+'))',returnByValue:true,awaitPromise:true,userGesture:true},65000);
        if(result.exceptionDetails)throw Error('OWNER_CROSS_HISTORY_PROOF_FAILED:'+JSON.stringify(result.exceptionDetails));
        if(!result.result?.value?.tests?.length)throw Error('OWNER_CROSS_HISTORY_PROOF_MISSING');
        console.log('PASS_OWNER_CROSS_DOCUMENT_HISTORY',JSON.stringify(result.result.value));return;
      }
      if(ownerCrossViewMoveOnly){
        const run=async(fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},35000);if(result.exceptionDetails)throw Error('OWNER_CROSS_VIEW_MOVE_FAILURE:'+JSON.stringify(result.exceptionDetails));return result.result?.value;};
        console.log('PASS_OWNER_COORDINATED_VIEW_MOVE_DOMAIN',JSON.stringify(await run(actualVisualizeCrossViewMoveProof)));
        console.log('PASS_OWNER_CROSS_VIEW_COPY_REGRESSION',JSON.stringify(await run(actualVisualizeCrossViewCopyProof)));
        const seed=await run(seedOwnerSpatialUI),url=new URL(target);url.searchParams.set('surface','visualize');url.searchParams.delete('sourceDocumentId');url.searchParams.set('visualizeStateId',seed.stateId);
        await call('Page.navigate',{url:url.href},20000);let ready=false,observed={};
        for(let attempt=0;attempt<140;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,stateId:window.CEPFoundation?.m0Composition?.adapter?.workingStateId,ready:!!window.CEPFoundation?.spatialTools?.view()?.svg?.isConnected})",returnByValue:true});observed=state.result?.value||{};if(observed.consumer==='visualize'&&observed.stateId===seed.stateId&&observed.ready){ready=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}
        if(!ready)throw Error('COORDINATED_UI_MOUNT:'+JSON.stringify(observed));
        await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
        const chord=async key=>{const code='Key'+key.toUpperCase(),vk=key.toUpperCase().charCodeAt(0);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});};
        console.log('OWNER_COORDINATED_CAPTURE_SETUP',JSON.stringify(await run(coordinateNativeCapture)));await chord('x');
        const capture=await run(coordinateNativeDestination);await chord('v');
        console.log('PASS_OWNER_COORDINATED_NATIVE_CUT_PASTE',JSON.stringify({capture,moved:await run(coordinateNativeMoved)}));
        await chord('z');const undone=await run(coordinateNativeHistory,false);
        await chord('y');const redone=await run(coordinateNativeHistory,true);
        console.log('PASS_OWNER_COORDINATED_NATIVE_UNDO_REDO',JSON.stringify({undone,redone}));return;
      }
      if(ownerAuthoredRenameOnly){
        const run=async(fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},25000);if(result.exceptionDetails)throw Error('OWNER_AUTHORED_RENAME_UI_FAILURE:'+JSON.stringify(result.exceptionDetails));return result.result?.value;};
        const f2=async()=>{await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'F2',code:'F2',windowsVirtualKeyCode:113,nativeVirtualKeyCode:113});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'F2',code:'F2',windowsVirtualKeyCode:113,nativeVirtualKeyCode:113});};
        const seeds=[await run(seedOwnerStructuralRemovalUI,'labs'),await run(seedOwnerStructuralRemovalUI,'enterprise'),{surface:'scenarios',...await run(seedOwnerScenarioUI,true)}];
        for(const seed of seeds){
          const url=new URL(target);url.searchParams.set('surface',seed.surface);url.searchParams.delete('sourceDocumentId');url.searchParams.set(seed.surface==='labs'?'labStateId':seed.surface==='enterprise'?'enterpriseStateId':'scenarioStateId',seed.stateId);await call('Page.navigate',{url:url.href},20000);let ready=false,observed={};
          for(let attempt=0;attempt<120;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,stateId:window.CEPFoundation?.m0Composition?.domain?.workingStateId,ready:!!window.CEPFoundation?.spatialTools?.view()?.host?.isConnected})",returnByValue:true});observed=state.result?.value||{};if(observed.consumer===seed.surface&&observed.stateId===seed.stateId&&observed.ready){ready=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}
          if(!ready)throw Error('OWNER_RENAME_MOUNT_NOT_READY:'+JSON.stringify(observed));
          await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
          if(seed.surface==='scenarios')await run(async()=>{document.querySelector('[data-view="topology"]').click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
          for(const id of seed.surface==='scenarios'?['phase:p','a']:['a']){
            const setup=await run(async(surface,id)=>{
              const f=window.CEPFoundation,d=f.m0Composition.domain,phase=id.startsWith('phase:'),target=phase?id.slice(6):id,view=()=>f.spatialTools.view();
              const record=payload=>surface==='labs'?payload.definition.tasks.find(t=>t.id===target):surface==='enterprise'?payload.relationState.nodes.find(n=>n.id===target):phase?payload.definition.phases.find(p=>p.id===target):payload.definition.phases.flatMap(p=>p.elements).find(e=>e.id===target);
              const value=payload=>{const node=record(payload);return phase?node.name||node.title:surface==='enterprise'?node.label||node.name:node.title;};
              view().selectTyped({kind:'node',id},{source:'owner-authored-rename-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
              const element=view().svg.querySelector('[data-node="'+CSS.escape(id)+'"]');if(!element||!element.isConnected)throw Error('RENAME_TARGET_NOT_MOUNTED:'+id);element.focus({preventScroll:true});
              const refs=view().model.selectionKernel.selectedRefs(),expected=value(d.workingState()),camera=structuredClone(view().model.camera),positions=Object.fromEntries(view().model.nodes.map(n=>[n.id,[n.x,n.y]])),version=d.version;
              if(refs.length!==1||refs[0].id!==id||document.activeElement!==element||phase&&expected!=='Phase one')throw Error('RENAME_EXACT_FOCUS:'+JSON.stringify({refs,id,expected,active:document.activeElement?.outerHTML?.slice(0,300)}));
              const requested=surface==='enterprise'?'  Enterprise renamed  ':phase?'Phase renamed exactly':surface==='labs'?'Lab renamed exactly':'Scenario event renamed',label=surface==='enterprise'?requested.trim():requested;
              globalThis.__ownerRenameExact={surface,id,target,phase,expected,requested,label,record,value,view,camera,positions,version,d};
              return {surface,id,expected,label,version,camera};
            },seed.surface,id);
            await f2();
            const result=await run(async()=>{
              const f=window.CEPFoundation,p=globalThis.__ownerRenameExact,{d,surface,id,target,phase,expected,requested,label,value,view,camera,positions,version}=p,input=document.querySelector('[data-inline-value]');
              if(!input||input.value!==expected)throw Error('RENAME_F2_INPUT:'+JSON.stringify({surface,id,expected,actual:input?.value}));
              input.value=requested;input.closest('form').requestSubmit();
              for(let i=0;i<150;i++){if(!f.workspace.popover||!input.isConnected||input.closest('[hidden]'))break;if(input.closest('form')?.querySelector('[data-inline-error]')?.textContent)throw Error('RENAME_INLINE_ERROR:'+input.closest('form').querySelector('[data-inline-error]').textContent);await new Promise(r=>setTimeout(r,40));}
              const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
              const check=async(name,expectedLabel,expectedVersion)=>{
                const read=await d.persistence.read(d.workingStateId,null,'COMMITTED',true),live=value(d.workingState()),saved=read.ok?value(read.payload):null,now=Object.fromEntries(view().model.nodes.map(n=>[n.id,[n.x,n.y]]));
                if(live!==expectedLabel||saved!==expectedLabel||d.version!==expectedVersion||!equal(view().model.camera,camera)||!equal(now,positions)||!read.ok)throw Error('RENAME_EXACT_PROVIDER:'+JSON.stringify({name,surface,id,live,saved,expectedLabel,version:d.version,expectedVersion,camera:view().model.camera,before:camera,now,positions}));
                return read.revision;
              };
              let revision=await check('F2',label,version+1);
              const entry=d.receipts.filter(r=>r.action===surface+'.labelEdit').at(-1);
              if(!entry||entry.before!==expected||entry.after!==label||entry.id!==target||!entry.scope)throw Error('RENAME_HISTORY_RECEIPT:'+JSON.stringify({entry,expected,label}));
              const retry=await f.registry.execute(surface+'.renameNode',{id:target,scope:entry.scope,expectedVersion:version,operationId:entry.operationId,label:requested,route:'owner-rename-retry'});
              if(!retry?.ok||d.version!==version+1)throw Error('RENAME_IDEMPOTENT_RETRY:'+JSON.stringify(retry));
              revision=await check('retry',label,version+1);
              const noop=await f.registry.execute(surface+'.renameNode',{id:target,scope:entry.scope,expectedVersion:version+1,label:requested,route:'owner-rename-noop'});
              if(!noop?.ok||noop.changed!==false||await check('no-op',label,version+1)!==revision)throw Error('RENAME_NOOP:'+JSON.stringify(noop));
              const stale=await f.registry.execute(surface+'.renameNode',{id:target,scope:'different-owner-scope',expectedVersion:version+1,label:'must not apply'});
              const wrong=await f.registry.execute(surface+'.renameNode',{id:target,scope:entry.scope,expectedVersion:version+1,operationId:entry.operationId,label:'must not apply'});
              const forged=await f.registry.execute(surface+'.renameNode',{id:target,scope:entry.scope,expectedVersion:version+1,historyKind:'undo',label:'must not apply'});
              if(stale?.ok!==false||wrong?.ok!==false||forged?.ok!==false||await check('negative',label,version+1)!==revision)throw Error('RENAME_SCOPE_NEGATIVE:'+JSON.stringify({stale,wrong,forged}));
              for(const [redo,want,rev] of [[false,expected,version+2],[true,label,version+3]]){
                const command=surface+(redo?'.redoLabel':'.undoLabel');if(!f.registry.availability(command).enabled)throw Error('RENAME_HISTORY_UNAVAILABLE:'+JSON.stringify({command,entry,value:value(d.workingState())}));
                const history=await f.registry.execute(command,{route:'owner-rename-history'});if(!history?.ok||!history.receipt?.readback)throw Error('RENAME_HISTORY_FAILED:'+JSON.stringify(history));await check(command,want,rev);
              }
              return {surface,id,original:expected,after:label,exactProvider:true,exactCamera:true,exactPlacement:true,idempotentRetry:true,noopNoWrite:true,staleScopeRejected:true,forgedHistoryRejected:true,undoRedo:true};
            });
            console.log('PASS_OWNER_AUTHORED_F2_RENAME_HISTORY',JSON.stringify({setup,result}));
            if(seed.surface!=='scenarios'){
              const point=await run(async()=>{
                const f=window.CEPFoundation,p=globalThis.__ownerRenameExact,v=p.view(),d=p.d;
                const {authoredNodeTerminalEligible}=await import('/adapters/runs/authored-input.js');
                if(authoredNodeTerminalEligible(p.surface,p.record(d.workingState())))throw Error('RENAME_NONTERMINAL_FIXTURE_REQUIRED');
                const wrong=v.svg.querySelector('[data-node="b"]');if(!wrong)throw Error('RENAME_MISMATCH_FOCUS_MISSING');wrong.focus({preventScroll:true});
                if(v.model.selectionKernel.selectedRefs()?.[0]?.id!==p.id)throw Error('RENAME_MISMATCH_FOCUS_NOT_INDEPENDENT');
                return {wrong:document.activeElement===wrong};
              });
              if(!point.wrong)throw Error('WRONG_NODE_FOCUS_NOT_REACHED');
              await f2();
              const hit=await run(async()=>{
                const f=window.CEPFoundation,p=globalThis.__ownerRenameExact,v=p.view(),d=p.d;
                if(f.workspace.popover?.dataset.inlineEditor==='true'&&!f.workspace.popover.hidden)throw Error('F2_WRONG_FOCUS_RENAMED_SELECTION');
                const node=v.svg.querySelector('[data-node="'+CSS.escape(p.id)+'"]'),r=node.getBoundingClientRect();
                const candidates=[[.5,.5],[.35,.4],[.65,.4],[.35,.6],[.65,.6],[.2,.5],[.8,.5]].map(([x,y])=>({x:Math.round(r.left+r.width*x),y:Math.round(r.top+r.height*y)}));
                const point=candidates.find(q=>{const hit=document.elementFromPoint(q.x,q.y);return hit?.closest('[data-node]')===node&&!hit.closest('[data-port],[data-resize-handle],button,a,input,textarea,[contenteditable=true]');});
                if(!point)throw Error('RENAME_DOUBLECLICK_HIT:'+JSON.stringify(r.toJSON()));
                p.doubleVersion=d.version;p.doubleLabel=p.value(d.workingState());p.doubleCamera=structuredClone(v.model.camera);return point;
              });
              for(let n=1;n<=2;n++){await call('Input.dispatchMouseEvent',{type:'mouseMoved',...hit});await call('Input.dispatchMouseEvent',{type:'mousePressed',...hit,button:'left',buttons:1,clickCount:n});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...hit,button:'left',buttons:0,clickCount:n});}
              const armed=await run(async()=>{
                const f=window.CEPFoundation,p=globalThis.__ownerRenameExact,d=p.d,input=document.querySelector('[data-inline-value]');
                if(!input?.isConnected||input.value!==p.doubleLabel||f.workspace.popover?.dataset.inlineEditor!=='true')throw Error('AUTHORED_DOUBLECLICK_RENAME_NOT_OPEN:'+JSON.stringify({surface:p.surface,actual:input?.value,expected:p.doubleLabel,selection:p.view().model.selectionKernel.selectedRefs()}));
                const original=d.saveDraft.bind(d);let release,entered=false;const gate=new Promise(r=>release=r);
                p.deferred={original,release,get entered(){return entered;},input};
                d.saveDraft=async(...args)=>{const result=await original(...args);entered=true;await gate;return result;};
                p.deferredLabel='Deferred '+p.surface+' label';input.value=p.deferredLabel;input.closest('form').requestSubmit();return {value:p.doubleLabel,opened:true};
              });
              const deferred=await run(async()=>{
                const f=window.CEPFoundation,p=globalThis.__ownerRenameExact,d=p.d,stage=p.view().svg,hold=p.deferred;
                try{
                  for(let i=0;i<150&&!hold.entered;i++)await new Promise(r=>setTimeout(r,20));
                  if(!hold.entered)throw Error('DEFERRED_RENAME_PROVIDER_NOT_ENTERED');
                  const focus=[...document.querySelectorAll('button:not([disabled])')].find(e=>!e.closest('#centerPane,#domainLeftRegion,#domainContext,[data-inline-editor],[hidden],[inert]')&&e.getClientRects().length>0&&e.offsetWidth>0);
                  if(!focus)throw Error('DEFERRED_RENAME_EXTERNAL_FOCUS_MISSING');focus.focus({preventScroll:true});if(document.activeElement!==focus)throw Error('DEFERRED_RENAME_FOCUS_FAILED');
                  hold.release();for(let i=0;i<150&&f.workspace.popover?.dataset.inlineEditor==='true';i++)await new Promise(r=>setTimeout(r,20));
                  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const read=await d.persistence.read(d.workingStateId,null,'COMMITTED',true);
                  if(document.activeElement!==focus||!read.ok||p.value(read.payload)!==p.deferredLabel||p.value(d.workingState())!==p.deferredLabel||d.version!==p.doubleVersion+1||JSON.stringify(p.view().model.camera)!==JSON.stringify(p.doubleCamera))throw Error('DEFERRED_RENAME_FOCUS_OR_PROVIDER:'+JSON.stringify({surface:p.surface,active:document.activeElement?.outerHTML?.slice(0,300),expectedFocus:focus.outerHTML.slice(0,300),saved:read.ok?p.value(read.payload):read.code,camera:p.view().model.camera,expectedCamera:p.doubleCamera,version:d.version}));
                  return {surface:p.surface,wrongFocusRejected:true,trustedDoubleclick:true,focusRetained:true,cameraRetained:true,readback:true,revision:read.revision};
                }finally{d.saveDraft=hold.original;hold.release();}
              });console.log('PASS_OWNER_AUTHORED_DOUBLECLICK_DEFERRED_RENAME',JSON.stringify({armed,deferred}));
            }
          }
        }return;
      }
      if(ownerRemovalOnly){
        const run=async(fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},25000);if(result.exceptionDetails)throw Error('OWNER_REMOVAL_UI_FAILURE:'+JSON.stringify(result.exceptionDetails));return result.result?.value;};
        const seeds=[await run(seedOwnerStructuralRemovalUI,'labs'),await run(seedOwnerStructuralRemovalUI,'enterprise')];
        for(const seed of seeds){
          const url=new URL(target);url.searchParams.set('surface',seed.surface);url.searchParams.delete('sourceDocumentId');url.searchParams.set(seed.surface==='labs'?'labStateId':'enterpriseStateId',seed.stateId);await call('Page.navigate',{url:url.href},20000);let ready=false,observed={};
          for(let attempt=0;attempt<120;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,stateId:window.CEPFoundation?.m0Composition?.domain?.workingStateId,ready:!!window.CEPFoundation?.spatialTools?.view()?.svg?.isConnected})",returnByValue:true});observed=state.result?.value||{};if(observed.consumer===seed.surface&&observed.stateId===seed.stateId&&observed.ready){ready=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}
          if(!ready)throw Error('OWNER_REMOVAL_MOUNT_NOT_READY:'+JSON.stringify(observed));
          await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});console.log('PASS_OWNER_STRUCTURAL_REMOVE',JSON.stringify(await run(ownerStructuralRemovalUI,seed)));
          for(const redo of [false,true,false]){const key=redo?'y':'z',code=redo?'KeyY':'KeyZ',vk=redo?89:90;await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers:2});await call('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers:2});console.log('PASS_OWNER_STRUCTURAL_REMOVAL_HISTORY',JSON.stringify(await run(ownerStructuralRemovalCheck,redo)));}
        }return;
      }
      if(ownerMarqueeOnly){
        const run=async(fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},25000);if(result.exceptionDetails)throw Error('OWNER_MARQUEE_UI_FAILURE:'+JSON.stringify(result.exceptionDetails));return result.result?.value;};
        if(process.env.CEP_OWNER_NATIVE_INPUT_PROOF==='1'){
          const exercise=()=>editorNativeInputProof({run,call,setup:config=>run(ownerMarqueeSetup,config),tableSetup:(side,unmarked)=>run(ownerMarqueeTableSetup,side,unmarked),tableFinish:()=>run(ownerMarqueeTableFinish)});
          await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
          await exercise();
          const source=await run(actualLearnClipboardCreate),url=new URL(target);url.searchParams.set('surface','learn');url.searchParams.set('sourceDocumentId',source.documentId);await call('Page.navigate',{url:url.href},20000);
          let ready=false;for(let attempt=0;attempt<100;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,id:window.CEPFoundation?.structured?.identity?.()?.id,ready:!!document.querySelector('#blockList [data-structured-block-id]')})",returnByValue:true});if(state.result?.value?.consumer==='learn'&&state.result.value.id===source.documentId&&state.result.value.ready){ready=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}if(!ready)throw Error('NATIVE_INPUT_LEARN_NOT_READY');
          await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});await exercise();return;
        }
        const drag=async(g,preview)=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.start});await call('Input.dispatchMouseEvent',{type:'mousePressed',...g.start,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.end,button:'left',buttons:1});await sleep(50);if(preview)await run(preview);await call('Input.dispatchMouseEvent',{type:'mouseReleased',...g.end,button:'left',buttons:0,clickCount:1});};
        for(const config of [{locale:'en',scale:1,width:1440,height:1000,side:'left'},{locale:'ar',scale:1.25,width:850,height:850,side:'right'}]){
          await call('Emulation.setDeviceMetricsOverride',{width:config.width,height:config.height,deviceScaleFactor:1,mobile:false});
          const g=await run(ownerMarqueeSetup,config);console.log('OWNER_REAL_BLOCK_GUTTER',JSON.stringify(g));await drag(g,ownerMarqueePreview);console.log('PASS_OWNER_BLOCK_GUTTER',JSON.stringify(await run(ownerMarqueeFinish)));
          await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
          await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
        }
        const saved=await run(async()=>{const f=window.CEPFoundation,a=f.structured,{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),original=globalThis.__ownerMarqueeOriginal;a.selection.clear();const restored=a.transact('Restore isolated marquee fixture',doc=>{doc.blocks=structuredClone(original);});f.api.renderSurface('main');const receipt=await a.commit(),read=await f.persistence.client.readDocument(a.identity().id),equal=stringifyDeepJson(read.document?.blocks,{canonical:true})===stringifyDeepJson(original,{canonical:true});if(!restored.ok||!receipt.persisted||!read.ok||read.revisionId!==receipt.committedRevision||!equal)throw Error('MARQUEE_FIXTURE_SAVE_READBACK:'+JSON.stringify({restored:restored.ok,receipt:{ok:receipt.ok,persisted:receipt.persisted,code:receipt.code,revision:receipt.committedRevision},read:{ok:read.ok,revision:read.revisionId,code:read.code},equal}));return {persisted:receipt.persisted,revision:read.revisionId};});console.log('PASS_OWNER_MARQUEE_FIXTURE_SAVE',JSON.stringify(saved));
        const source=await run(actualLearnClipboardCreate),url=new URL(target);url.searchParams.set('surface','learn');url.searchParams.set('sourceDocumentId',source.documentId);
        await call('Page.navigate',{url:url.href},20000);let ready=false;
        for(let attempt=0;attempt<100;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,id:window.CEPFoundation?.structured?.identity?.()?.id,ready:!!document.querySelector('#blockList [data-structured-block-id]')})",returnByValue:true});if(state.result?.value?.consumer==='learn'&&state.result.value.id===source.documentId&&state.result.value.ready){ready=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}
        if(!ready)throw Error('OWNER_MARQUEE_LEARN_NOT_READY');
        await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
        for(const config of [{locale:'ar',scale:1,width:1440,height:1000,side:'left'},{locale:'en',scale:1,width:850,height:850,side:'right'}]){
          await call('Emulation.setDeviceMetricsOverride',{width:config.width,height:config.height,deviceScaleFactor:1,mobile:false});
          const g=await run(ownerMarqueeSetup,config);console.log('OWNER_REAL_LEARN_BLOCK_GUTTER',JSON.stringify(g));await drag(g,ownerMarqueePreview);console.log('PASS_OWNER_BLOCK_GUTTER',JSON.stringify(await run(ownerMarqueeFinish)));
          await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
          const table=await run(ownerMarqueeTableSetup,config.side,true);console.log('OWNER_REAL_TABLE_GUTTER',JSON.stringify(table));await drag(table,null);console.log('PASS_OWNER_TABLE_GUTTER',JSON.stringify(await run(ownerMarqueeTableFinish)));
        }return;
      }
      if(ownerClipboardOnly){
        const run=async(fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},25000);if(result.exceptionDetails)throw Error('OWNER_CLIPBOARD_UI_FAILURE:'+JSON.stringify(result.exceptionDetails));return result.result?.value;};
        if(process.env.CEP_OWNER_FIVE_FALLBACK_PROOF==='1'){
          const chord=async key=>{const code='Key'+key.toUpperCase(),vk=key.toUpperCase().charCodeAt(0);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});};
          await run(durableCutProofSetup);await chord('x');await run(durableCutProofAfterCut);console.log('PASS_OWNER_DURABLE_CUT_AFTER_ACTIVATION',JSON.stringify(await run(durableCutProofFinish)));
          await run(()=>{const supported=ClipboardItem.supports.bind(ClipboardItem);Object.defineProperty(ClipboardItem,'supports',{configurable:true,value:type=>type==='web application/x-cep-structured+json'?false:supported(type)});globalThis.__cepForceHtmlCustody=true;});
          await run(structuredMoveProofSetup);await chord('x');await run(structuredMoveAfterCut);await chord('v');await run(structuredMoveAfterPaste);await chord('v');await run(structuredMoveAfterReplay);
          await chord('x');await run(structuredMoveAfterWholeCut);await chord('v');await run(structuredMoveAfterWholePaste);await chord('c');await run(structuredCopyAfterCopy);await chord('v');console.log('PASS_OWNER_BOUND_HTML_CLIPBOARD',JSON.stringify(await run(structuredMoveFinish)));return;
        }
        const nativeHeader=()=>{
          const ps="Add-Type -AssemblyName System.Windows.Forms; $d=[System.Windows.Forms.Clipboard]::GetDataObject(); if($null -eq $d){'{\"available\":false}'; exit}; $html=$d.GetData('HTML Format',$false); $text=$d.GetData('UnicodeText',$false); [pscustomobject]@{available=($null -ne $html);formats=@($d.GetFormats($false));header=(([string]$html -split '<html',2)[0]);hasSentinel=([string]$html).Contains('English');plainLength=([string]$text).Length} | ConvertTo-Json -Compress";
          const p=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-Command',ps],{encoding:'utf8',timeout:12000,windowsHide:true});if(p.status!==0)return {available:false,error:String(p.stderr||p.error||p.status).slice(0,300)};try{return JSON.parse(p.stdout.trim());}catch(error){return {available:false,error:String(error.message)};}
        };
        await run(structuredInlineProofSetup);
        await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key:'c',code:'KeyC',windowsVirtualKeyCode:67,nativeVirtualKeyCode:67});
        await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key:'c',code:'KeyC',windowsVirtualKeyCode:67,nativeVirtualKeyCode:67});
        const eventCopy=await run(async()=>{const p=globalThis.__cepInlineProof,r=await p.wait(),c=await p.clipboard();if(!c.html.includes('English')||!c.html.includes('strong')||c.plain!==p.mixed||!p.events.some(e=>e.type==='copy'&&e.trusted))throw Error('TRUSTED_INLINE_COPY:'+JSON.stringify({r,c}));return {receipt:r,types:c.types,plain:c.plain,html:c.html};});
        const syncHeader=nativeHeader();console.log('OWNER_NATIVE_SYNC_CF_HTML',JSON.stringify({native:syncHeader,browser:eventCopy}));
        const asyncCopy=await run(async()=>{const p=globalThis.__cepInlineProof,{writeSystemClipboard}=await import('/foundation/global/system-clipboard.js');p.range('mixed',0,p.mixed.length);const projection=p.adapter.projectSystemClipboard({inlineDescriptor:{blockId:'mixed',start:0,end:p.mixed.length},clipboardMode:'formatted',preferences:p.preferences,document});const receipt=await writeSystemClipboard(projection),c=await p.clipboard();if(receipt.ok!==true||c.plain!==p.mixed||!c.html.includes('strong')||!c.html.includes('English'))throw Error('ASYNC_INLINE_COPY:'+JSON.stringify({receipt,c}));return {receipt,types:c.types,plain:c.plain,html:c.html};});
        const asyncHeader=nativeHeader();console.log('OWNER_NATIVE_ASYNC_CF_HTML',JSON.stringify({native:asyncHeader,browser:asyncCopy}));
        if(!syncHeader.available||!asyncHeader.available||/SourceURL:/i.test(asyncHeader.header||'')||!['SOURCE_URL_REMOVED','ALREADY_SOURCE_FREE'].includes(asyncCopy.receipt.attribution)||!asyncCopy.types.includes('web application/x-cep-structured+json')||!asyncCopy.types.includes('web text/markdown'))throw Error('NATIVE_ATTRIBUTION_NOT_REMOVED:'+JSON.stringify({asyncHeader,asyncCopy}));
        console.log('PASS_OWNER_NATIVE_ATTRIBUTION',JSON.stringify({syncHeaderObserved:syncHeader.available===true&&syncHeader.hasSentinel===true,asyncHeaderObserved:asyncHeader.available===true&&asyncHeader.hasSentinel===true,syncSource:syncHeader.header?.match(/SourceURL:[^\r\n]*/)?.[0]||null,asyncSource:asyncHeader.header?.match(/SourceURL:[^\r\n]*/)?.[0]||null,actualOfficePaste:'NOT_RUN'}));
        // Exercise exact custom payload, authored link and literal SourceURL text,
        // stale witness refusal, and a real cut/paste after native ownership changes.
        const rich=await run(async()=>{
          const {writeSystemClipboard}=await import('/foundation/global/system-clipboard.js');
          const plain='Arabic English SourceURL: authored text',html='<p><mark>Arabic</mark> <strong>English</strong> <a href="https://example.org/a?q=1">authored link</a> SourceURL: authored text</p>',customMime='application/x-cep-structured+json',customData=JSON.stringify({kind:'probe',version:1,source:{blockBoundary:false},blocks:[]}),markdown='**English** [authored link](https://example.org/a?q=1)';
          const receipt=await writeSystemClipboard({plain,html,customMime,customData,markdown});
          const item=(await navigator.clipboard.read())[0],read={};
          for(const type of ['text/plain','text/html','web '+customMime,'web text/markdown','web application/x-cep-clipboard-write-witness'])read[type]=await(await item.getType(type)).text();
          const actual=JSON.parse(read['web '+customMime]),token=actual.source?.copyToken,template=document.createElement('template');template.innerHTML=read['text/html'];const custody=template.content.querySelectorAll('[data-cep-clipboard-custody]'),copy=template.content.querySelectorAll('[data-cep-structured-copy]');if(typeof token!=='string'||!token||custody.length!==1||copy.length!==1||custody[0].getAttribute('data-cep-clipboard-custody')!==token||copy[0].getAttribute('data-cep-structured-copy')!==token)throw Error('RICH_CUSTODY_WITNESS_MISMATCH');delete actual.source.copyToken;
          if(receipt.ok!==true||read['text/plain']!==plain||JSON.stringify(actual)!==customData||read['web text/markdown']!==markdown||!read['text/html'].includes('https://example.org/a?q=1')||!read['text/html'].includes('SourceURL: authored text')||!read['text/html'].includes('<mark>'))throw Error('RICH_EXACT_READBACK:'+JSON.stringify({receipt,read}));
          const witness=read['web application/x-cep-clipboard-write-witness'],client=window.CEPFoundation.persistence.client;
          const repeat=await client.request('POST','/v1/platform/clipboard-no-source-url',{witness});if(repeat?.ok!==true||repeat.code!=='ALREADY_SOURCE_FREE')throw Error('IDEMPOTENT_HEADER:'+JSON.stringify(repeat));
          return {receipt,witness,read};
        });
        const richHeader=nativeHeader();if(!richHeader.available||/SourceURL:/i.test(richHeader.header))throw Error('RICH_NATIVE_HEADER:'+JSON.stringify(richHeader));
        console.log('PASS_OWNER_NATIVE_RICH_EXACT_READBACK',JSON.stringify({receipt:rich.receipt,types:Object.keys(rich.read),native:richHeader}));
        const stale=await run(async witness=>{
          const client=window.CEPFoundation.persistence.client;
          await navigator.clipboard.writeText('Newer clipboard must remain');
          let result;try{result=await client.request('POST','/v1/platform/clipboard-no-source-url',{witness});}catch(error){result={ok:false,code:error.code||error.message};}
          const text=await navigator.clipboard.readText();
          if(result?.ok!==false||text!=='Newer clipboard must remain')throw Error('STALE_WITNESS_MUTATION:'+JSON.stringify({result,text}));
          return {result,text};
        },rich.witness);
        console.log('PASS_OWNER_NATIVE_STALE_WITNESS',JSON.stringify(stale));
        const chord=async key=>{const code='Key'+key.toUpperCase(),vk=key.toUpperCase().charCodeAt(0);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});};
        await run(async()=>{const p=globalThis.__cepInlineProof;p.range('mixed',p.mixed.length,0);});
        await chord('x');const cut=await run(structuredInlineAfterCut),cutHeader=nativeHeader();
        if(!cutHeader.available||/SourceURL:/i.test(cutHeader.header))throw Error('CUT_NATIVE_HEADER:'+JSON.stringify(cutHeader));
        await chord('v');const pasted=await run(structuredInlineAfterPaste);
        console.log('PASS_OWNER_NATIVE_INLINE_CUT_PASTE',JSON.stringify({cut,pasted,header:cutHeader}));
        await run(async()=>{const p=globalThis.__cepInlineProof;p.editor.dispose();p.shell.remove();delete globalThis.__cepInlineProof;});
        // The same real Windows native path must retain the exact move marker,
        // table identities, image transport, one-use cut and reusable copy.
        await run(structuredMoveProofSetup);await chord('x');const movedCut=await run(structuredMoveAfterCut),moveHeader=nativeHeader();
        if(!moveHeader.available||/SourceURL:/i.test(moveHeader.header))throw Error('BLOCK_IMAGE_CUT_HEADER:'+JSON.stringify(moveHeader));
        await chord('v');await run(structuredMoveAfterPaste);await chord('v');await run(structuredMoveAfterReplay);
        await chord('x');await run(structuredMoveAfterWholeCut);await chord('v');await run(structuredMoveAfterWholePaste);await chord('c');await run(structuredCopyAfterCopy);await chord('v');
        const move=await run(structuredMoveFinish);console.log('PASS_OWNER_NATIVE_BLOCK_IMAGE_TABLE_MOVE',JSON.stringify({...move,chrome:'HEADED_WINDOWS_CDP_TRUSTED_INPUT',nativeHeader:moveHeader}));
        const perf=await run(async()=>{
          const {writeSystemClipboard}=await import('/foundation/global/system-clipboard.js'),samples=[];
          for(const bytes of [1024*1024,50*1024*1024]){
            const customMime='application/x-cep-size-proof',data='0123456789abcdef'.repeat(bytes/16),plain='Large custom payload',html='<strong>Large custom payload</strong>',type='web '+customMime;
            const formats={'text/plain':new Blob([plain],{type:'text/plain'}),'text/html':new Blob([html],{type:'text/html'}),[type]:new Blob([data],{type:customMime})};
            const start=performance.now();await navigator.clipboard.write([new ClipboardItem(formats)]);const browserOnlyMs=performance.now()-start;
            const normalizedStart=performance.now();const receipt=await writeSystemClipboard({plain,html,customMime,customData:data});const normalizedMs=performance.now()-normalizedStart;
            const item=(await navigator.clipboard.read())[0],read=await(await item.getType(type)).text();
            if(receipt.ok!==true||receipt.attribution!=='SOURCE_URL_REMOVED'||read!==data)throw Error('LARGE_NATIVE_EXACT_READBACK:'+JSON.stringify({bytes,receipt,readLength:read.length}));
            samples.push({bytes,browserOnlyMs,normalizedMs,deltaMs:normalizedMs-browserOnlyMs,exactReadback:true});
          }return samples;
        });
        const largeHeader=nativeHeader();if(!largeHeader.available||/SourceURL:/i.test(largeHeader.header))throw Error('LARGE_NATIVE_HEADER');
        console.log('PASS_OWNER_NATIVE_TRANSPORT_PERFORMANCE',JSON.stringify({samples:perf,scope:'MATCHED_SINGLE_WINDOWS_BROWSER_TRANSPORT_SAMPLE_PER_SIZE_NOT_INPUT_TO_PAINT'}));
        // Existing platform owner still admits the terminal clipboard contract.
        const sidecar=await run(async()=>{const client=window.CEPFoundation.persistence.client,describe=await client.request('GET','/v1/platform/describe'),direction=await client.request('GET','/v1/platform/input-direction'),terminal=await client.request('POST','/v1/platform/terminal-clipboard',{plain:'English terminal',html:'<strong>English terminal</strong>'});if(!describe.ok||!direction.ok||!terminal.ok)throw Error('PLATFORM_REGRESSION:'+JSON.stringify({describe,direction,terminal}));return {describe:describe.providerId,direction:direction.recognized,terminal:terminal.format};});
        const terminalHeader=nativeHeader();if(!terminalHeader.available||/SourceURL:/i.test(terminalHeader.header)||!terminalHeader.hasSentinel)throw Error('TERMINAL_CLIPBOARD_NATIVE_HEADER');
        console.log('PASS_OWNER_EXISTING_NATIVE_PLATFORM',JSON.stringify({sidecar,terminalHeader}));
        return;
      }
      if(ownerSpatialOnly){
        const run=async(fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},25000);if(result.exceptionDetails)throw Error('OWNER_SPATIAL_UI_FAILURE:'+JSON.stringify(result.exceptionDetails));return result.result?.value;};
        const seed=process.env.CEP_OWNER_NATIVE_RELATION_PROOF==='1'?{stateId:'current'}:await run(seedOwnerSpatialUI),url=new URL(target);url.searchParams.set('surface','visualize');url.searchParams.delete('sourceDocumentId');url.searchParams.set('visualizeStateId',seed.stateId);
        await call('Page.navigate',{url:url.href});let ready=false,observed={};
        // M0 consumers can render a different hydration marker than Library.
        // Require the actual mounted adapter, active stage, provider identity
        // and contextual tools instead of a Library-specific readiness flag.
        for(let attempt=0;attempt<160;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({href:location.href,consumer:window.CEPFoundation?.consumer,ready:!!window.CEPFoundation?.m0Composition?.adapter&&!!window.CEPFoundation?.spatialTools,hydrated:document.body?.dataset?.cepHydrated,stage:document.querySelector('[data-visualize-active-view]')?.dataset.visualizeActiveView,stateId:window.CEPFoundation?.m0Composition?.adapter?.workingStateId,storageError:window.CEPFoundation?.m0Composition?.adapter?.storageError,body:(document.body?.innerText||'').slice(-1200)})",returnByValue:true});observed=state.result?.value||observed;if(observed.consumer==='visualize'&&observed.ready&&observed.stage&&observed.stateId===seed.stateId&&!observed.storageError){ready=true;break;}if(observed.consumer==='visualize'&&observed.storageError)throw Error('OWNER_VISUALIZE_STORAGE:'+observed.storageError);}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}
        if(!ready)throw Error('OWNER_VISUALIZE_MOUNT_NOT_READY:'+JSON.stringify(observed));
        await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
        if(process.env.CEP_OWNER_NATIVE_RELATION_PROOF==='1'){await sourceRelationNativeProof({run,call});return;}
        if(ownerSpatialClipboardOnly&&process.env.CEP_OWNER_NATIVE_INPUT_PROOF==='1'){
          const surface=process.env.CEP_OWNER_NATIVE_SURFACE||'visualize';
          if(!['visualize','labs','enterprise','scenarios'].includes(surface))throw Error('NATIVE_SURFACE_SCOPE');
          for(const [caseKind,caseIntent] of [['node','copy'],['node','cut'],...(surface==='scenarios'?[]:[['collection','copy'],['collection','cut']])]){
            // Independent durable fixture per case avoids overlapping repeated
            // copies covering the next physical source hit target.
            const item=surface==='visualize'?await run(seedOwnerSpatialUI):surface==='scenarios'?await run(seedOwnerScenarioUI,true):await run(seedOwnerStructuralRemovalUI,surface);
            const uri=new URL(target);uri.searchParams.set('surface',surface);uri.searchParams.delete('sourceDocumentId');uri.searchParams.set(surface==='visualize'?'visualizeStateId':surface==='labs'?'labStateId':surface==='enterprise'?'enterpriseStateId':'scenarioStateId',item.stateId);
            await call('Page.navigate',{url:uri.href},20000);let mounted=false;
            for(let attempt=0;attempt<120;attempt++){try{const result=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,stateId:(window.CEPFoundation?.m0Composition?.adapter||window.CEPFoundation?.m0Composition?.domain)?.workingStateId,ready:!!window.CEPFoundation?.spatialTools?.view()?.host?.isConnected})",returnByValue:true});const x=result.result?.value;if(x?.consumer===surface&&x.stateId===item.stateId&&x.ready){mounted=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}if(!mounted)throw Error('NATIVE_SPATIAL_MOUNT:'+surface);
            await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
            if(surface==='visualize'){await run(()=>window.CEPFoundation.m0Composition.binding.setView('PATH'));await sleep(150);}
            if(surface==='scenarios'){await run(async()=>{document.querySelector('[data-view="topology"]').click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});}
            await spatialNativeInputProof({run,call,surface,stateId:item.stateId,sourceId:surface==='visualize'?'owner-ui-a':'a',targetId:surface==='visualize'?'owner-ui-c':'c',groupId:surface==='visualize'?'owner-ui-group':'group-ab',caseKind,caseIntent});
          }return;
        }
        if(ownerTransferOnly){
          const readNativeSpatialHeader=proof=>{
            const ps="Add-Type -AssemblyName System.Windows.Forms; $d=[System.Windows.Forms.Clipboard]::GetDataObject(); if($null -eq $d){'{\"available\":false}'; exit}; $html=$d.GetData('HTML Format',$false); $text=$d.GetData('UnicodeText',$false); [pscustomobject]@{available=($null -ne $html);header=(([string]$html -split '<html',2)[0]);plainLength=([string]$text).Length} | ConvertTo-Json -Compress";
            const native=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-Command',ps],{encoding:'utf8',timeout:12000,windowsHide:true});
            if(native.status!==0)throw Error('SPATIAL_NATIVE_HEADER_READ:'+String(native.stderr||native.error||native.status));
            const header=JSON.parse(native.stdout.trim());
            if(!header.available||/SourceURL:/i.test(header.header||'')||header.plainLength!==proof.plainLength)throw Error('SPATIAL_NATIVE_HEADER:'+JSON.stringify({header,proof}));
            console.log('PASS_OWNER_SPATIAL_NATIVE_ATTRIBUTION',JSON.stringify({proof,header}));
          };
          const chord=async key=>{const code='Key'+key.toUpperCase(),vk=key.toUpperCase().charCodeAt(0);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});};
          for(const [kind,intent] of [['node','copy'],['collection','copy'],['collection','cut'],['node','cut']]){
            console.log('OWNER_NATIVE_TRANSFER_CAPTURE',JSON.stringify(await run(ownerTransferCapture,kind,intent)));
            if(ownerSpatialClipboardOnly){
              if(process.env.CEP_OWNER_FIVE_FALLBACK_PROOF==='1'){
                const fallback=await run(async intent=>{
                  const f=window.CEPFoundation,p=globalThis.__ownerTransfer,original=ClipboardItem.supports;
                  Object.defineProperty(ClipboardItem,'supports',{configurable:true,value:type=>type==='web application/x-cep-visualize-selection'?false:original.call(ClipboardItem,type)});
                  try{const receipt=await f.registry.execute('visualize.'+intent+'Selection',{route:'owner-html-transfer-proof'}),item=(await navigator.clipboard.read())[0],html=await(await item.getType('text/html')).text(),t=document.createElement('template');t.innerHTML=html;
                  const c=p.session.capture;if(!receipt?.ok||item.types.includes('web application/x-cep-visualize-selection')||!c||decodeURIComponent(t.content.querySelector('[data-cep-visualize-transfer]')?.getAttribute('data-cep-visualize-transfer')||'')!==c.wire)throw Error('SPATIAL_HTML_CUSTODY:'+JSON.stringify({receipt,types:item.types}));
                  return {kind:p.kind,intent,actualTypes:item.types,exactWire:true};}
                  finally{Object.defineProperty(ClipboardItem,'supports',{configurable:true,value:original});}
                },intent);console.log('PASS_OWNER_SPATIAL_HTML_CAPTURE',JSON.stringify(fallback));
              }else{
              const proof=await run(async intent=>{
                const f=window.CEPFoundation,p=globalThis.__ownerTransfer;
                const receipt=await f.registry.execute('visualize.'+intent+'Selection',{route:'owner-native-spatial-proof'}),c=p.session.capture;
                if(receipt?.ok!==true||!['SOURCE_URL_REMOVED','ALREADY_SOURCE_FREE'].includes(receipt.attribution)||!c||c===p.prior||c.data.intent!==intent||p.session.captureAttempt!==c)throw Error('SPATIAL_NATIVE_ASYNC_RECEIPT:'+JSON.stringify({receipt,capture:c?.data}));
                const item=(await navigator.clipboard.read())[0],type='web application/x-cep-visualize-selection',witnessType='web application/x-cep-clipboard-write-witness';
                const plain=await(await item.getType('text/plain')).text(),html=await(await item.getType('text/html')).text(),wire=await(await item.getType(type)).text(),witness=await(await item.getType(witnessType)).text();
                const t=document.createElement('template');t.innerHTML=html;const marker=t.content.querySelector('[data-cep-visualize-transfer]')?.getAttribute('data-cep-visualize-transfer');
                if(plain.replace(/\r\n/g,'\n')!==c.plain||wire!==c.wire||decodeURIComponent(marker||'')!==c.wire||!witness.match(/^[a-f0-9-]{36}$/)||c.fragment.refs[0].id!==p.sourceId)throw Error('SPATIAL_NATIVE_WIRE_READBACK:'+JSON.stringify({plain,wire,marker,expected:c.wire,types:item.types}));
                return {intent,kind:p.kind,receipt,types:item.types,plainLength:plain.length,identity:c.data.token};
              },intent);
              readNativeSpatialHeader(proof);}
            }else await chord(intent==='copy'?'c':'x');
            for(let step=1;step<=2;step++){await run(ownerTransferDestination,step);await chord('v');console.log('PASS_OWNER_NATIVE_REPEAT_TRANSFER',JSON.stringify(await run(ownerTransferFinish)));}
          }
          if(ownerSpatialClipboardOnly&&process.env.CEP_OWNER_FIVE_FALLBACK_PROOF==='1')return;
          if(ownerSpatialClipboardOnly){
            const fenced=await run(async()=>{
              const {writeSpatialClipboardCapture}=await import('/foundation/spatial/clipboard-session.js'),f=window.CEPFoundation,client=f.persistence?.client||f.notesCatalog?.client;
              const original=client.request,session={capture:null,captureAttempt:null},mime='application/x-cep-spatial-fence-proof';
              let firstResponse,release,seen=false;
              const entered=new Promise(r=>firstResponse=r),gate=new Promise(r=>release=r);
              client.request=async function(method,path,body,...args){
                const result=await original.call(this,method,path,body,...args);
                if(path==='/v1/platform/clipboard-no-source-url'&&!seen){seen=true;firstResponse();await gate;}
                return result;
              };
              const older={plain:'Older capture',html:'<b>Older capture</b>',wire:'older'},newer={plain:'Newer capture',html:'<b>Newer capture</b>',wire:'newer'};
              let pending;
              try{
                pending=writeSpatialClipboardCapture(session,older,mime);await Promise.race([entered,new Promise((_,reject)=>setTimeout(()=>reject(Error('SPATIAL_FENCE_FIRST_RECEIPT_TIMEOUT')),6000))]);
                const recent=await writeSpatialClipboardCapture(session,newer,mime);release();const stale=await pending;
                const item=(await navigator.clipboard.read())[0],wire=await(await item.getType('web '+mime)).text();
                if(recent.ok!==true||stale.ok!==false||stale.code!=='SPATIAL_CLIPBOARD_CAPTURE_SUPERSEDED'||session.capture!==newer||wire!==newer.wire)throw Error('SPATIAL_CAPTURE_COMPLETION_FENCE:'+JSON.stringify({recent,stale,wire}));
                return {recent,stale,wire};
              }finally{release();client.request=original;if(pending)await pending.catch(()=>{});}
            });console.log('PASS_OWNER_SPATIAL_CAPTURE_COMPLETION_FENCE',JSON.stringify(fenced));
            const seeds=[await run(seedOwnerStructuralRemovalUI,'labs'),await run(seedOwnerStructuralRemovalUI,'enterprise'),{surface:'scenarios',...await run(seedOwnerScenarioUI)}];
            for(const item of seeds){
              const surface=item.surface,uri=new URL(target);uri.searchParams.set('surface',surface);uri.searchParams.delete('sourceDocumentId');uri.searchParams.set(surface==='labs'?'labStateId':surface==='enterprise'?'enterpriseStateId':'scenarioStateId',item.stateId);
              await call('Page.navigate',{url:uri.href},20000);let mounted=false,lastState={};
              for(let attempt=0;attempt<120;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,stateId:window.CEPFoundation?.m0Composition?.domain?.workingStateId,ready:!!window.CEPFoundation?.spatialTools?.view()?.host?.isConnected})",returnByValue:true});lastState=state.result?.value||{};if(lastState.consumer===surface&&lastState.stateId===item.stateId&&lastState.ready){mounted=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}
              if(!mounted)throw Error('SPATIAL_NATIVE_MOUNT:'+JSON.stringify({surface,lastState}));
              await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
              if(surface==='scenarios')await run(async()=>{document.querySelector('[data-view="topology"]').click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
              for(const intent of ['copy','cut']){
                const proof=await run(async(surface,intent)=>{
                  const f=window.CEPFoundation,d=f.m0Composition.domain,{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js'),session=spatialClipboardSession(d,surface),prior=session.capture;
                  const v=f.spatialTools.view();v.selectTyped({kind:'node',id:'a'},{source:'native-spatial-command-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                  f.spatialTools.view().svg.focus({preventScroll:true});
                  const before=d.version,receipt=await f.registry.execute(surface+'.'+intent+'Selection',{route:'native-spatial-command-proof'}),c=session.capture;
                  const mime=surface==='labs'?'application/x-cep-lab-selection':surface==='enterprise'?'application/x-cep-enterprise-selection':'application/x-cep-scenario-selection',marker=surface==='scenarios'?'data-cep-scenario-transfer':'data-cep-lab-transfer';
                  if(!receipt?.ok||!['SOURCE_URL_REMOVED','ALREADY_SOURCE_FREE'].includes(receipt.attribution)||!c||c===prior||c.intent!==intent||session.captureAttempt!==c||d.version!==before)throw Error('STRUCTURAL_NATIVE_CAPTURE:'+JSON.stringify({surface,intent,receipt,capture:c?.intent,before,after:d.version}));
                  const item=(await navigator.clipboard.read())[0],plain=await(await item.getType('text/plain')).text(),html=await(await item.getType('text/html')).text(),wire=await(await item.getType('web '+mime)).text(),t=document.createElement('template');t.innerHTML=html;
                  if(plain.replace(/\r\n/g,'\n')!==c.plain||wire!==c.wire||decodeURIComponent(t.content.querySelector('['+marker+']')?.getAttribute(marker)||'')!==c.wire||!item.types.includes('web application/x-cep-clipboard-write-witness'))throw Error('STRUCTURAL_NATIVE_EXACT_WIRE:'+JSON.stringify({surface,intent,wire,expected:c.wire,plain,expectedPlain:c.plain,types:item.types}));
                  return {surface,intent,receipt,plainLength:plain.length,types:item.types};
                },surface,intent);readNativeSpatialHeader(proof);
                const transfer=await run(async(surface,intent)=>{
                  const f=window.CEPFoundation,d=f.m0Composition.domain,{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js'),session=spatialClipboardSession(d,surface),c=session.capture;
                  const nodeIds=()=>surface==='labs'?d.definition.tasks.map(n=>n.id):surface==='enterprise'?d.relations.nodes.map(n=>n.id):d.definition.phases.flatMap(p=>p.elements.map(n=>n.id));
                  const before=nodeIds();f.spatialTools.view().selectTyped({kind:'node',id:'c'},{source:'native-spatial-destination-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                  const result=await f.registry.execute(surface+'.pasteSelection',{route:'native-spatial-command-proof'}),after=nodeIds(),fresh=after.filter(id=>!before.includes(id));
                  if(!result?.ok||!result.receipt?.persisted||!result.receipt?.readback||before.some(id=>!after.includes(id))||fresh.length!==(intent==='copy'?1:0)||intent==='cut'&&!c.moveSettled||new Set(after).size!==after.length)throw Error('STRUCTURAL_NATIVE_PASTE:'+JSON.stringify({surface,intent,result,before,after,fresh,moveSettled:c.moveSettled}));
                  const stored=await d.persistence.read(d.workingStateId,null,'COMMITTED',true),payload=stored.payload,ids=surface==='labs'?payload?.definition?.tasks?.map(n=>n.id):surface==='enterprise'?payload?.relationState?.nodes?.map(n=>n.id):payload?.definition?.phases?.flatMap(p=>p.elements.map(n=>n.id));
                  if(!stored.ok||!ids||ids.length!==after.length||after.some(id=>!ids.includes(id))||surface==='scenarios'&&intent==='cut'&&!payload.definition.phases.find(p=>p.id==='q')?.elements.some(n=>n.id==='a'))throw Error('STRUCTURAL_NATIVE_PASTE_READBACK:'+JSON.stringify({surface,intent,ids,after}));
                  return {surface,intent,fresh,retainedIds:true,readback:true,moveSettled:c.moveSettled===true};
                },surface,intent);console.log('PASS_OWNER_STRUCTURAL_NATIVE_PASTE',JSON.stringify(transfer));
              }
            }
          }return;
        }
        const ownerProof=await run(ownerSpatialUIProof,seed);if(!ownerProof?.tests?.length)throw Error('OWNER_SPATIAL_UI_PROOF_MISSING');console.log('PASS_OWNER_SPATIAL_UI',JSON.stringify(ownerProof));
        // Exercise the new on-demand controls in the actual mounted runtime.
        const navCheck=(name,ok,detail)=>{if(!ok)throw Error('OWNER_NAVIGATOR:'+name+':'+JSON.stringify(detail));};
        const navRect=selector=>run(selector=>{const e=document.querySelector(selector);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};},selector);
        const navClick=async selector=>{const r=await navRect(selector);navCheck('visible-control',r&&r.width>0&&r.height>0,{selector,r});const x=r.x+r.width/2,y=r.y+r.height/2;const hit=await run((selector,x,y)=>{const t=document.querySelector(selector),h=document.elementFromPoint(x,y);return {ok:!!t&&t.contains(h),target:h?.outerHTML?.slice(0,240)};},selector,x,y);navCheck('control-hit-target',hit.ok,{selector,r,hit});await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});await sleep(100);};
        const navDrag=async (from,to)=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:from.x,y:from.y});await call('Input.dispatchMouseEvent',{type:'mousePressed',x:from.x,y:from.y,button:'left',buttons:1,clickCount:1});for(let i=1;i<=8;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:from.x+(to.x-from.x)*i/8,y:from.y+(to.y-from.y)*i/8,button:'left',buttons:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:to.x,y:to.y,button:'left',buttons:0,clickCount:1});await sleep(100);};
        const navSelector='[data-cep-spatial-navigator]',triggerSelector='[data-cep-navigator-trigger]';
        const navModes=async (surface,modes,restore)=>{for(const mode of modes){
          const state=await run((surface,mode)=>{const f=window.CEPFoundation;if(surface==='visualize')f.m0Composition.binding.setView(mode);else document.querySelector('[data-view="'+mode+'"]')?.click();f.spatialTools.navigator.sync();return {mode,actual:surface==='visualize'?f.m0Composition.adapter.activeViewMode:document.querySelector('[data-view="'+mode+'"]')?.isConnected,trigger:!!document.querySelector('[data-cep-navigator-trigger]')};},surface,mode);
          await sleep(150);navCheck('mode-binding',state.trigger,state);
          await navClick(triggerSelector);
          const open=await run(()=>({windows:document.querySelectorAll('[data-cep-spatial-navigator]').length,edges:document.querySelectorAll('[data-cep-spatial-navigator] [data-navigator-resize]').length,search:!!document.querySelector('[data-cep-spatial-navigator] input[type=search]')}));
          navCheck('open-one-window-eight-edges',open.windows===1&&open.edges===8&&open.search,{surface,mode,open});
          if(surface==='visualize'&&mode==='PATH'){
            const old=await navRect(navSelector),head=await navRect(navSelector+' header strong');const from={x:head.x+Math.min(30,head.width/2),y:head.y+head.height/2};await navDrag(from,{x:Math.max(24,from.x-70),y:from.y+30});const moved=await navRect(navSelector);navCheck('physical-window-drag',Math.abs(moved.x-old.x)>30||Math.abs(moved.y-old.y)>20,{old,moved});
            const resize=await navRect(navSelector+' [data-navigator-resize="bottom-right"]');const a={x:resize.x+resize.width/2,y:resize.y+resize.height/2};await navDrag(a,{x:a.x-35,y:a.y-25});const resized=await navRect(navSelector);navCheck('physical-window-resize',resized.width<moved.width-20,{moved,resized});
          }
          const search=await run(surface=>{const input=document.querySelector('[data-cep-spatial-navigator] input[type=search]');input.value=surface==='visualize'?'owner-ui-c':'Event';input.dispatchEvent(new Event('input',{bubbles:true}));return !!input;},surface);await sleep(100);
          navCheck('search-input',search,{surface,mode});
          const count=await run(()=>document.querySelectorAll('[data-cep-spatial-navigator] button[title="owner-ui-c"],[data-cep-spatial-navigator] button[title="c"]').length);
          navCheck('actual-owner-search-result',count>0,{surface,mode,count});
          await navClick(triggerSelector);navCheck('reclick-close',!(await navRect(navSelector)),{surface,mode});
          console.log('PASS_OWNER_NAVIGATOR_MODE',JSON.stringify({surface,mode,open,searchResult:count}));
        }await run((surface,mode)=>{const f=window.CEPFoundation;if(surface==='visualize')f.m0Composition.binding.setView(mode);else document.querySelector('[data-view="'+mode+'"]')?.click();},surface,restore);await sleep(100);};
        await navModes('visualize',['PATH','CANVAS','GRAPH','TREE'],'PATH');
        await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
        const featureErrors=[];try{
        const direct=await run(async()=>{const f=window.CEPFoundation,a=f.m0Composition.adapter;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const v=f.spatialTools.view();v.frame?.(['owner-ui-a','owner-ui-c']);v.selectTyped({kind:'node',id:'owner-ui-a'},{source:'owner-interactive-proof'});v.reveal?.(['owner-ui-a','owner-ui-c']);f.spatialTools.refreshNavigation();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return {before:a.relationProjection('PATH').map(e=>e.id),mode:a.activeViewMode,selected:v.model.selectionKernel.selectedRefs(),availability:f.registry.availability('spatial.selection.connect'),viewport:{width:v.svg.clientWidth,height:v.svg.clientHeight}};});await sleep(150);
        const handle=await navRect('[data-cep-connection-handle="connect"]'),destination=await run(()=>{const v=window.CEPFoundation.spatialTools.view(),e=v.svg.querySelector('[data-node="owner-ui-c"] .node-surface');if(!e)return null;const r=e.getBoundingClientRect();const points=[.5,.25,.75,.1,.9].flatMap(x=>[.5,.25,.75].map(y=>({x:r.x+r.width*x,y:r.y+r.height*y})));const hit=points.find(p=>document.elementFromPoint(p.x,p.y)?.closest('[data-node]')?.getAttribute('data-node')==='owner-ui-c');return {x:r.x,y:r.y,width:r.width,height:r.height,hit,centerHit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('[data-node]')?.getAttribute('data-node')};});
        navCheck('physical-connection-handle-and-target',handle&&destination?.hit&&handle.width&&destination.width,{handle,destination,direct});
        await navDrag({x:handle.x+handle.width/2,y:handle.y+handle.height/2},destination.hit);
        const admitted=await run(async before=>{const f=window.CEPFoundation,a=f.m0Composition.adapter,form=document.querySelector('form[data-spatial-connect]');if(form){if(form.elements.source.value!=='owner-ui-a'||form.elements.target.value!=='owner-ui-c')return {ok:false,code:'WRONG_ENDPOINTS',actualSource:form.elements.source.value,actualTarget:form.elements.target.value,form:form.outerHTML.slice(0,1200),selection:f.spatialTools.view().model.selectionKernel.selectedRefs()};form.requestSubmit();for(let i=0;i<150&&form.isConnected;i++){if(form.querySelector('output')?.textContent)return {ok:false,code:form.querySelector('output').textContent};await new Promise(r=>setTimeout(r,30));}}const edge=a.relationProjection('PATH').find(e=>!before.includes(e.id)&&e.source==='owner-ui-a'&&e.target==='owner-ui-c');if(!edge)return {ok:false,code:'NEW_EDGE_MISSING'};const saved=await f.registry.execute('visualize.saveWorking',{route:'owner-interactive-proof'});const read=await a.persistence.read(a.workingStateId,null,'COMMITTED',true);return {ok:saved?.persisted===true&&saved?.readback===true&&read?.payload?.edges?.some(e=>e.id===edge.id&&e.source===edge.source&&e.target===edge.target),edge:edge.id,source:edge.source,target:edge.target};},direct.before);
        navCheck('physical-direct-connection-durable',admitted.ok,admitted);console.log('PASS_OWNER_DIRECT_CONNECTION',JSON.stringify(admitted));}catch(error){featureErrors.push(String(error.message||error));console.error('FAIL_OWNER_DIRECT_CONNECTION',String(error.message||error));await run(()=>window.CEPFoundation.workspace.closeMenu(false));}

        const f2=async()=>{await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'F2',code:'F2',windowsVirtualKeyCode:113,nativeVirtualKeyCode:113});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'F2',code:'F2',windowsVirtualKeyCode:113,nativeVirtualKeyCode:113});};
        await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
        for(const kind of ['left','collection']){const setup=await run(ownerRenameSetup,kind);await f2();console.log('PASS_OWNER_F2',JSON.stringify(await run(ownerRenameCommit,kind,setup)));}
        const scenario=await run(seedOwnerScenarioUI);url.searchParams.set('surface','scenarios');url.searchParams.delete('visualizeStateId');url.searchParams.set('scenarioStateId',scenario.stateId);
        await call('Page.navigate',{url:url.href});ready=false;observed={};
        for(let attempt=0;attempt<120;attempt++){try{const state=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,ready:!!window.CEPFoundation?.spatialTools&&!!document.querySelector('[data-view=topology]'),stateId:window.CEPFoundation?.m0Composition?.domain?.workingStateId,body:document.body?.innerText?.slice(-700)})",returnByValue:true});observed=state.result?.value||observed;if(observed.consumer==='scenarios'&&observed.ready&&observed.stateId===scenario.stateId){ready=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}
        if(!ready)throw Error('OWNER_SCENARIOS_MOUNT_NOT_READY:'+JSON.stringify(observed));
        await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
        try{await navModes('scenarios',['topology','timeline','flow','canvas'],'topology');}catch(error){featureErrors.push(String(error.message||error));console.error('FAIL_OWNER_SCENARIO_NAV',String(error.message||error));await run(()=>{const f=window.CEPFoundation;if(f.spatialTools.navigator.active())f.spatialTools.navigator.toggle();document.querySelector('[data-view="topology"]')?.click();});}
        for(const mode of ['timeline','flow','canvas']){
          try{
            const state=await run(async mode=>{const f=window.CEPFoundation;document.querySelector('[data-view="'+mode+'"]').click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));if(!document.querySelector('[data-scenario-relationship="ab"]'))document.querySelector('[data-scenario-relations-trigger]')?.click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return {visible:!!document.querySelector('[data-scenario-relationship="ab"]')};},mode);
            navCheck('ordered-relation-list',state.visible,{mode,state});await navClick('[data-scenario-relationship="ab"]');
            const exact=await run(()=>{const f=window.CEPFoundation,v=f.spatialTools.view(),refs=v.model.selectionKernel.selectedRefs(),bar=v.host.querySelector('[data-spatial-selection-tools]');return {refs,edit:f.registry.availability('spatial.selection.editEdge'),unlink:f.registry.availability('spatial.selection.unlinkEdge'),buttons:!!bar?.querySelector('[data-spatial-action="spatial.selection.editEdge"]:not(:disabled)')&&!!bar?.querySelector('[data-spatial-action="spatial.selection.unlinkEdge"]:not(:disabled)')};});
            navCheck('ordered-relation-real-actions',exact.refs.length===1&&exact.refs[0].id==='ab'&&exact.edit.enabled&&exact.unlink.enabled&&exact.buttons,{mode,exact});console.log('PASS_OWNER_ORDERED_RELATION_ACTIONS',JSON.stringify({mode,exact}));
          }catch(error){featureErrors.push(String(error.message||error));console.error('FAIL_OWNER_ORDERED_RELATION_ACTIONS',mode,String(error.message||error));}
        }
        await run(()=>document.querySelector('[data-view="topology"]')?.click());await sleep(150);
        const phase=await run(ownerScenarioSetup);console.log('PASS_OWNER_TOPOLOGY_EDGE_SELECTION',JSON.stringify(phase));
        await f2();console.log('PASS_OWNER_PHASE_RENAME',JSON.stringify(await run(ownerScenarioRename,phase)));
        for(const [width,height] of [[1280,900],[850,850]]){await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});const before=await run(ownerScenarioLayout);console.log('PASS_OWNER_TOPOLOGY_LAYOUT',JSON.stringify(before));await run(()=>window.CEPFoundation.workspace.toggleFocus());const focused=await run(ownerScenarioLayout);if(JSON.stringify(focused.camera)!==JSON.stringify(before.camera)||focused.scen.width+2<before.scen.width)throw Error('TOPOLOGY_FOCUS_REFLOW');console.log('PASS_OWNER_TOPOLOGY_FOCUS_LAYOUT',JSON.stringify(focused));await run(()=>window.CEPFoundation.workspace.toggleFocus());const restored=await run(ownerScenarioLayout);if(JSON.stringify(restored.camera)!==JSON.stringify(before.camera))throw Error('TOPOLOGY_RESTORE_CAMERA');}
        // Test the shared owner on actual mounted Enterprise and Labs domains too.
        for(const surface of ['labs','enterprise'])try{
          const item=await run(seedOwnerStructuralRemovalUI,surface),uri=new URL(target);uri.searchParams.set('surface',surface);uri.searchParams.delete('sourceDocumentId');uri.searchParams.set(surface==='labs'?'labStateId':'enterpriseStateId',item.stateId);
          await call('Page.navigate',{url:uri.href},20000);let mounted=false;
          for(let attempt=0;attempt<120;attempt++){try{const result=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,stateId:window.CEPFoundation?.m0Composition?.domain?.workingStateId,ready:!!window.CEPFoundation?.spatialTools?.view()?.host?.isConnected})",returnByValue:true});const x=result.result?.value;if(x?.consumer===surface&&x.stateId===item.stateId&&x.ready){mounted=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}await sleep(250);}navCheck('structural-surface-mounted',mounted,surface);
          await call('Page.bringToFront');await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await sleep(100);
          await navClick(triggerSelector);const open=await run(()=>!!document.querySelector('[data-cep-spatial-navigator] input[type=search]'));navCheck('structural-navigator-open',open,surface);await navClick(triggerSelector);navCheck('structural-navigator-close',!(await navRect(navSelector)),surface);
          const exact=await run(async()=>{const f=window.CEPFoundation,v=f.spatialTools.view();const projected=v.model.projectedEdges().find(e=>(e.id==='ab'||e.id==='edge:ab')&&e.source==='a'&&e.target==='b');if(!projected)throw Error('OWNER_RELATION_PROJECTION_ABSENT:'+JSON.stringify(v.model.projectedEdges()));v.selectTyped({kind:'edge',id:projected.id},{source:'owner-relationship-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const live=f.spatialTools.view(),bar=live.host.querySelector('[data-spatial-selection-tools]');return {projectedId:projected.id,refs:live.model.selectionKernel.selectedRefs(),edit:f.registry.availability('spatial.selection.editEdge'),unlink:f.registry.availability('spatial.selection.unlinkEdge'),buttons:!!bar?.querySelector('[data-spatial-action="spatial.selection.editEdge"]:not(:disabled)')&&!!bar?.querySelector('[data-spatial-action="spatial.selection.unlinkEdge"]:not(:disabled)')};});
          navCheck('structural-relationship-actions',exact.refs.length===1&&exact.refs[0].id===exact.projectedId&&exact.edit.enabled&&exact.unlink.enabled&&exact.buttons,{surface,exact});
          await navClick('[data-spatial-selection-tools] [data-spatial-action="spatial.selection.editEdge"]');
          const changed=await run(async surface=>{const f=window.CEPFoundation,d=f.m0Composition.domain,form=document.querySelector('form[data-spatial-connect]');if(!form)return {ok:false,code:'EDIT_FORM_ABSENT'};if(form.elements.source.value!=='a'||form.elements.target.value!=='b')return {ok:false,code:'EDIT_FORM_ENDPOINTS',source:form.elements.source.value,target:form.elements.target.value};form.elements.label.value='Shared relation edit';form.requestSubmit();for(let i=0;i<150&&form.isConnected;i++){if(form.querySelector('output')?.textContent)return {ok:false,code:form.querySelector('output').textContent};await new Promise(r=>setTimeout(r,30));}const before=await d.persistence.read(d.workingStateId,null,'COMMITTED',true);const stored=surface==='labs'?before.payload?.definition?.dependencies:before.payload?.relationState?.records;return {ok:before.ok&&stored?.some(e=>e.id==='ab'&&e.label==='Shared relation edit'),stored};},surface);
          navCheck('structural-relationship-edit-readback',changed.ok,{surface,changed});await run(async()=>{const f=window.CEPFoundation;const v=f.spatialTools.view(),projected=v.model.projectedEdges().find(e=>(e.id==='ab'||e.id==='edge:ab')&&e.source==='a'&&e.target==='b');if(!projected)throw Error('OWNER_EDITED_RELATION_PROJECTION_ABSENT');v.selectTyped({kind:'edge',id:projected.id},{source:'owner-unlink-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
          const removed=await run(async surface=>{const f=window.CEPFoundation,d=f.m0Composition.domain;const result=await f.registry.execute('spatial.selection.unlinkEdge',{route:'owner-unlink-proof'});const saved=await d.persistence.read(d.workingStateId,null,'COMMITTED',true),records=surface==='labs'?saved.payload?.definition?.dependencies:saved.payload?.relationState?.records;return {ok:result?.ok!==false&&saved.ok&&!records?.some(e=>e.id==='ab')&&records?.some(e=>e.id==='bc'),result,records};},surface);
          navCheck('structural-relationship-unlink-readback',removed.ok,{surface,removed});console.log('PASS_OWNER_STRUCTURAL_RELATIONSHIP_NAVIGATOR',JSON.stringify({surface,exact,changed:changed.ok,removed:removed.ok}));
        }catch(error){featureErrors.push(String(error.message||error));console.error('FAIL_OWNER_STRUCTURAL_RELATIONSHIP_NAVIGATOR',surface,String(error.message||error));}
        if(featureErrors.length)throw Error('OWNER_INTERACTION_REMAINDER:'+JSON.stringify(featureErrors));return;
      }
      const proof=await call('Runtime.evaluate',{expression:'('+structuredClipboardProof.toString()+')()',returnByValue:true,awaitPromise:true,userGesture:true},25000);
      if(proof.exceptionDetails)throw Error('STRUCTURED_CLIPBOARD_PROOF_FAILED:'+JSON.stringify(proof.exceptionDetails));
      if(!proof.result?.value?.tests?.length)throw Error('STRUCTURED_CLIPBOARD_PROOF_MISSING');
      console.log('PASS_STRUCTURED_CLIPBOARD_REAL_CHROME_PROVIDER',JSON.stringify(proof.result.value));
      const evaluateMove=async (fn,...args)=>{const result=await call('Runtime.evaluate',{expression:'('+fn.toString()+')('+args.map(arg=>typeof arg==='function'?'('+arg.toString()+')':JSON.stringify(arg)).join(',')+')',returnByValue:true,awaitPromise:true,userGesture:true},25000);if(result.exceptionDetails)throw Error('STRUCTURED_MOVE_PROOF_FAILED:'+JSON.stringify(result.exceptionDetails));console.log('STRUCTURED_MOVE_PHASE',fn.name,JSON.stringify(result.result?.value));return result.result?.value;};
      const chord=async key=>{const code='Key'+key.toUpperCase(),vk=key.toUpperCase().charCodeAt(0);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});};
      const visualCrossView=await evaluateMove(actualVisualizeCrossViewCopyProof);console.log('PASS_VISUALIZE_CROSS_VIEW_COPY_PROVIDER',JSON.stringify(visualCrossView));
       const sparseSelection=await evaluateMove(actualSparseSelectionIndexProof);
      console.log('PASS_ACTUAL_SPARSE_SELECTION_INDEX',JSON.stringify(sparseSelection));
      const fingerprint=await evaluateMove(actualWorkingFingerprintProof);
      if(!fingerprint?.tests?.length)throw Error('ACTUAL_WORKING_FINGERPRINT_PROOF_MISSING');
      console.log('PASS_ACTUAL_WORKING_FINGERPRINT_CHROME',JSON.stringify(fingerprint));
      await evaluateMove(structuredMoveProofSetup);await chord('x');await evaluateMove(structuredMoveAfterCut);
      await chord('v');await evaluateMove(structuredMoveAfterPaste);await chord('v');await evaluateMove(structuredMoveAfterReplay);
      await chord('x');await evaluateMove(structuredMoveAfterWholeCut);await chord('v');await evaluateMove(structuredMoveAfterWholePaste);await chord('c');await evaluateMove(structuredCopyAfterCopy);await chord('v');const move=await evaluateMove(structuredMoveFinish);
      if(!move?.tests?.length)throw Error('STRUCTURED_MOVE_PROOF_MISSING');
      console.log('PASS_STRUCTURED_MOVE_TRUSTED_WINDOWS_PROVIDER',JSON.stringify(move));
      await evaluateMove(structuredInlineProofSetup);await chord('x');await evaluateMove(structuredInlineAfterCut);await chord('v');await evaluateMove(structuredInlineAfterPaste);
      await chord('x');await evaluateMove(structuredToggleAfterCut);await chord('v');await evaluateMove(structuredToggleAfterPaste);
      await chord('x');await evaluateMove(structuredCodeAfterCut);await chord('v');await evaluateMove(structuredCodeAfterPaste);await chord('c');const inline=await evaluateMove(structuredInlineFinish);
      if(!inline?.tests?.length)throw Error('STRUCTURED_INLINE_PROOF_MISSING');
      console.log('PASS_STRUCTURED_INLINE_CLIPBOARD_WINDOWS_PROVIDER',JSON.stringify(inline));
      await evaluateMove(durableCutProofSetup);await chord('x');await evaluateMove(durableCutProofAfterCut);const durable=await evaluateMove(durableCutProofFinish);
      if(!durable?.tests?.length)throw Error('DURABLE_CUT_PROOF_MISSING');
      console.log('PASS_STRUCTURED_DURABLE_CUT_RECOVERY_WINDOWS_PROVIDER',JSON.stringify(durable));
      await evaluateMove(durableResumeSetup);await chord('x');await evaluateMove(durableResumeAfterCut);await chord('v');await evaluateMove(durableResumeAfterPaste);await chord('x');const resumed=await evaluateMove(durableResumeFinish);
      if(!resumed?.tests?.length)throw Error('DURABLE_RESUME_PROOF_MISSING');
      console.log('PASS_STRUCTURED_DURABLE_CUT_RESUME_WINDOWS_PROVIDER',JSON.stringify(resumed));
      const fence=await evaluateMove(cutProviderFenceProof);
      if(!fence?.tests?.length)throw Error('CUT_PROVIDER_FENCE_PROOF_MISSING');
      console.log('PASS_STRUCTURED_CUT_PROVIDER_FENCE_WINDOWS',JSON.stringify(fence));
      const intent=await evaluateMove(clipboardIntentNavigationProof);
      if(!intent?.tests?.length)throw Error('CLIPBOARD_INTENT_NAVIGATION_PROOF_MISSING');
      console.log('PASS_STRUCTURED_CLIPBOARD_INTENT_NAVIGATION_WINDOWS',JSON.stringify(intent));
      await evaluateMove(actualStructuredHostSetup,actualCellClipboardParity);await chord('x');await evaluateMove(actualStructuredHostAfterCut);await chord('v');const actual=await evaluateMove(actualStructuredHostFinish,actualCellClipboardParity);
      if(!actual?.tests?.length)throw Error('ACTUAL_STRUCTURED_HOST_PROOF_MISSING');
      console.log('PASS_ACTUAL_STRUCTURED_HOST_CLIPBOARD_WINDOWS',JSON.stringify(actual));
      const notesUrl=new URL(target);notesUrl.searchParams.set('surface','shell');notesUrl.searchParams.set('utility','notes');notesUrl.searchParams.delete('sourceDocumentId');
      await call('Page.navigate',{url:notesUrl.href});
      let notesReady=false;
      for(let attempt=0;attempt<80;attempt++){
        try{const state=await call('Runtime.evaluate',{expression:"({utility:document.body?.dataset?.utility,consumer:window.CEPFoundation?.consumer,ready:!!document.querySelector('#notesManager [data-notes-action=new]')})",returnByValue:true});if(state.result?.value?.utility==='notes'&&state.result.value.consumer==='shell'&&state.result.value.ready){notesReady=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}
        await sleep(250);
      }
      if(!notesReady)throw Error('ACTUAL_NOTES_UTILITY_NOT_READY');
      await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
      const notes=await evaluateMove(actualNotesUtilityClipboardProof,actualCellClipboardParity,actualCrossDocumentClipboardProof);
      if(!notes?.tests?.length)throw Error('ACTUAL_NOTES_UTILITY_CLIPBOARD_PROOF_MISSING');
      console.log('PASS_ACTUAL_NOTES_UTILITY_CLIPBOARD_WINDOWS',JSON.stringify(notes));
      const learnSource=await evaluateMove(actualLearnClipboardCreate),learnUrl=new URL(target);
      learnUrl.searchParams.set('surface','learn');learnUrl.searchParams.delete('utility');learnUrl.searchParams.set('sourceDocumentId',learnSource.documentId);
      await call('Page.navigate',{url:learnUrl.href});
      let learnReady=false;
      for(let attempt=0;attempt<80;attempt++){
        try{const result=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,id:window.CEPFoundation?.structured?.identity?.()?.id,ready:!!document.querySelector('#blockList [data-structured-block-id]')})",returnByValue:true});if(result.result?.value?.consumer==='learn'&&result.result.value.id===learnSource.documentId&&result.result.value.ready){learnReady=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}
        await sleep(250);
      }
      if(!learnReady)throw Error('ACTUAL_LEARN_NOT_READY');
      await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
      const selectColumn=async()=>{await evaluateMove(actualLearnColumnInputReady);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key:' ',code:'Space',windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key:' ',code:'Space',windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});};
      await evaluateMove(actualLearnClipboardSetup);
       const gutter=await evaluateMove(actualLearnMarkedGutterSetup);
       await call('Input.dispatchMouseEvent',{type:'mouseMoved',...gutter.start});
       await call('Input.dispatchMouseEvent',{type:'mousePressed',...gutter.start,button:'left',buttons:1,clickCount:1});
       await call('Input.dispatchMouseEvent',{type:'mouseMoved',...gutter.end,button:'left',buttons:1});
       await new Promise(resolve=>setTimeout(resolve,50));await evaluateMove(actualLearnMarkedGutterPreview);
       await call('Input.dispatchMouseEvent',{type:'mouseReleased',...gutter.end,button:'left',buttons:0,clickCount:1});
       await evaluateMove(actualLearnMarkedGutterFinish);
       await selectColumn();await evaluateMove(actualLearnMarkedCopySetup);await chord('c');await evaluateMove(actualLearnMarkedAfterCopy);await chord('x');await evaluateMove(actualLearnMarkedAfterCut);
      await evaluateMove(actualLearnMarkedPlainSetup);await selectColumn();await evaluateMove(actualLearnMarkedCopySetup);await chord('x');await evaluateMove(actualLearnMarkedPlainAfter);
      await selectColumn();await evaluateMove(actualLearnMarkedCopySetup);const learn=await evaluateMove(actualLearnMarkedFinish);
      if(!learn?.tests?.length)throw Error('ACTUAL_LEARN_CLIPBOARD_PROOF_MISSING');
      console.log('PASS_ACTUAL_LEARN_MARKED_CELL_CLIPBOARD_WINDOWS',JSON.stringify(learn));
      await call('Page.reload',{ignoreCache:true});await sleep(500);
      let cellResumeReady=false;
      for(let attempt=0;attempt<80;attempt++){
        try{const result=await call('Runtime.evaluate',{expression:"({consumer:window.CEPFoundation?.consumer,id:window.CEPFoundation?.structured?.identity?.()?.id,ready:!!document.querySelector('#blockList [data-table-cell]')})",returnByValue:true});if(result.result?.value?.consumer==='learn'&&result.result.value.id===learn.resume.documentId&&result.result.value.ready){cellResumeReady=true;break;}}catch(error){if(!String(error.message).includes('context'))throw error;}
        await sleep(250);
      }
      if(!cellResumeReady)throw Error('ACTUAL_LEARN_CELL_REMOUNT_NOT_READY');
      await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true});
      const trustedCellGesture=async setup=>{
        let point=null,lastHit=null;
        // Inspect the actual post-hover hit, then perform exactly one click.
        for(const candidate of setup.points){
          await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:candidate.x,y:candidate.y});
          lastHit=await evaluateMove(actualLearnCellResumeCheckHit,candidate);
          if(lastHit?.eligible){point=candidate;break;}
        }
        if(!point)throw Error('ACTUAL_LEARN_CELL_STABLE_HIT_NOT_FOUND:'+JSON.stringify(lastHit));
        const {x,y}=point;
        await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});
        await evaluateMove(actualLearnCellResumePointerReady);
      };
      await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
      await trustedCellGesture(await evaluateMove(actualLearnCellResumeSetup,learn.resume));
      await chord('v');await trustedCellGesture(await evaluateMove(actualLearnCellResumeAfterPaste));
      await chord('v');await trustedCellGesture(await evaluateMove(actualLearnCellResumeAfterReplay));
      await selectColumn();await evaluateMove(actualLearnFocusedCellCopySetup);await chord('c');await evaluateMove(actualLearnFocusedCellAfterCopy);await chord('x');
      await trustedCellGesture(await evaluateMove(actualLearnFocusedCellAfterCut));await chord('v');const cellResume=await evaluateMove(actualLearnFocusedCellFinish);
      if(!cellResume?.tests?.length)throw Error('ACTUAL_LEARN_CELL_RESUME_PROOF_MISSING');
      console.log('PASS_ACTUAL_LEARN_CELL_RESUME_WINDOWS_PROVIDER',JSON.stringify(cellResume));
      return;
    }
    if(last.hydrated==='error')break;
    await sleep(400);
  }
  try{
    const probe=await call('Runtime.evaluate',{expression:"(async()=>{const base=window.CEPFoundation?.persistence?.client?.baseUrl||'http://127.0.0.1:4174';const r=await fetch(base+'/v1/persistence/documents');const j=await r.json();return {status:r.status,ok:j.ok,count:Array.isArray(j.documents)?j.documents.length:null,first:j.documents?.[0]?.document_id||null}})()",returnByValue:true,awaitPromise:true});
    console.error('CHROME_PROVIDER_CATALOG_PROBE',JSON.stringify(probe.result?.value||probe.exceptionDetails||{}));
  }catch(error){console.error('CHROME_PROVIDER_CATALOG_PROBE_FAILED',String(error));}
  throw Error('CHROME_HYDRATION_NOT_PROVED');
}

let exitCode=0;
try{await verify()}
catch(error){
  exitCode=1;
  console.error('CHROME_CDP_FAILURE',error.message);
  console.error('CHROME_LAST_DOM_STATE',JSON.stringify(last));
  for(const event of events.slice(-12))console.error('CHROME_EVENT',event);
  console.error('CHROME_STDERR_TAIL',browserError.slice(-4500));
}finally{
  clearTimeout(hardTimeout);
  try{connection?.close()}catch{}
  try{child.kill()}catch{}
  await sleep(150);
  try{rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:200})}catch{}
}
process.exit(exitCode);
