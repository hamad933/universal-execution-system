// Real Windows Chrome keyboard and native clipboard proof, isolated provider only.
// Synthetic negative cases inject transport failure/delay; never claim Office acceptance.
export async function structuredInlineProofSetup(){
  const {StructuredDocumentDomainAdapter}=await import('/foundation/structured.js');
  const {UnifiedEditor}=await import('/foundation/structured/unified-editor.js');
  const {StructuredSurfaceHost}=await import('/foundation/structured/surface-host.js');
  const {SemanticCommandBus}=await import('/foundation/global/commands.js');
  const {GlobalInputKeymapOwner}=await import('/foundation/global/input-keymap.js');
  const {inlineText,inlinePoint,inlineOffset}=await import('/foundation/structured/inline-position.js');
  const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
  const {createLocalPersistenceClient}=await import('/adapters/persistence/local-persistence-client.js');
  const {CEP_STRUCTURED_CLIPBOARD_MIME:mime}=await import('/foundation/structured/clipboard-owner.js');
  const images=await import('/foundation/structured/image.js');
  const tests=[],events=[],check=(name,ok,detail='')=>{if(!ok)throw Error('INLINE_CLIPBOARD_REGRESSION:'+name+':'+detail);tests.push(name);};
  const equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
  const arabic='\u0639\u0631\u0628\u064a',mixed=arabic+'English';
  const baseline={id:'cep-inline-clipboard-'+crypto.randomUUID(),revision:'r1',title:'Inline clipboard proof',blocks:[
    {id:'mixed',type:'paragraph',html:'<span style="color:#2357a9">'+arabic+'</span><strong>English</strong><br><mark>tail</mark>'},
    {id:'dest',type:'paragraph',html:'X'},
    {id:'toggle',type:'toggle',title:'Alpha\n'+arabic+'\n',titleHtml:'Alpha<br><span style="background-color:#ffff00">'+arabic+'</span><br>',open:true,children:[{id:'toggle-child',type:'paragraph',html:'body remains'}]},
    {id:'toggle-dest',type:'toggle',title:'Z',titleHtml:'Z',open:true,children:[{id:'toggle-dest-child',type:'paragraph',html:'destination body'}]},
    {id:'source-code',type:'code',language:'javascript',languageMode:'DECLARED',codeText:'const x=1;\nlet y=2;',annotations:[{kind:'color',start:0,end:5,value:'#123456'},{kind:'highlight',start:6,end:7,value:'#ffee00'}]},
    {id:'dest-code',type:'code',language:'javascript',languageMode:'DECLARED',codeText:'// ',annotations:[]},
    {id:'image-anchor',type:'paragraph',html:'Image target'}
  ]};
  const client=createLocalPersistenceClient(),boot=await client.bootstrap(baseline,{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_WINDOWS_INLINE_CLIPBOARD'}});
  check('provider-bootstrap',boot.ok===true&&boot.created===true);
  const adapter=new StructuredDocumentDomainAdapter({owner:'InlineClipboardFixture',domainKind:'library',document:boot.document,commit:(doc,context)=>client.explicitSave(doc,context)});
  const commands=new SemanticCommandBus(),globalInputKeymapOwner=new GlobalInputKeymapOwner({commands});
  const host=new StructuredSurfaceHost({adapter,commands,globalInputKeymapOwner,mode:'edit'});
  const shell=document.createElement('section'),root=document.createElement('div'),title=document.createElement('div');
  shell.style.cssText='position:fixed;inset:20px;z-index:999999;background:white;overflow:auto;';shell.append(title,root);document.body.append(shell);
  const preferences={richPaste:true,clipboardMode:'formatted'};
  const editor=new UnifiedEditor(adapter,{surface:{mode:'edit'},editor:{}},{root,title,canonicalHost:host,preferences:()=>preferences});editor.render();
  const block=id=>adapter.findBlockRef(id)?.block,revision=()=>adapter.transactionDescriptor().workingRevision;
  const editable=id=>root.querySelector('[data-block-id="'+CSS.escape(id)+'"] [data-structured-editable],[data-block-id="'+CSS.escape(id)+'"] [data-editable-block]');
  const clear=()=>{delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;};
  const range=(id,a,b=a,reset=true)=>{const node=editable(id);if(!node)throw Error('MISSING_EDITABLE:'+id);node.scrollIntoView({block:'center',inline:'nearest'});node.focus({preventScroll:true});const x=inlinePoint(node,a),y=inlinePoint(node,b),selection=document.getSelection();selection.removeAllRanges();selection.setBaseAndExtent(x.node,x.offset,y.node,y.offset);if(reset)clear();return node;};
  const textOf=id=>inlineText(editable(id));
  const wait=async()=>{for(let i=0;i<160;i++){const r=root.dataset.clipboardReceipt;if(r&&r!=='SYSTEM_CLIPBOARD_PENDING')return r;await new Promise(resolve=>setTimeout(resolve,25));}return 'NO_FINAL_RECEIPT';};
  const send=(kind,node,data=new DataTransfer())=>node.dispatchEvent(new ClipboardEvent(kind,{bubbles:true,cancelable:true,clipboardData:data}));
  const clipboard=async()=>{const items=await navigator.clipboard.read(),item=items[0];let out={types:item?.types||[]};for(const type of out.types.filter(type=>['text/plain','text/html','web '+mime].includes(type)))out[type]=await(await item.getType(type)).text();return {...out,plain:String(out['text/plain']||'').replace(/\r\n?/g,'\n'),html:out['text/html']||'',native:out['web '+mime]?JSON.parse(out['web '+mime]):null};};
  const logicalHTML=html=>{const t=document.createElement('template');t.innerHTML=html;return t.content;};
  const snapshot=()=>adapter.snapshot();
  for(const type of ['copy','cut','paste'])root.addEventListener(type,event=>events.push({type,trusted:event.isTrusted,formats:[...event.clipboardData?.types||[]]}),{capture:true});
  const original=structuredClone(snapshot()),r0=revision();
  check('mixed-rendered-logical-text',textOf('mixed')===mixed+'\ntail',JSON.stringify(textOf('mixed')));
  send('cut',range('mixed',2));check('collapsed-caret-no-structural-cut',await wait()==='SYSTEM_CLIPBOARD_EMPTY'&&revision()===r0&&equal(snapshot(),original),root.dataset.clipboardError);
  preferences.clipboardMode='plain';
  const nativeClipboard=navigator.clipboard,ownWrite=Object.getOwnPropertyDescriptor(nativeClipboard,'writeText'),realWrite=nativeClipboard.writeText.bind(nativeClipboard);
  const override=fn=>Object.defineProperty(nativeClipboard,'writeText',{configurable:true,writable:true,value:fn});
  const restore=()=>{if(ownWrite)Object.defineProperty(nativeClipboard,'writeText',ownWrite);else delete nativeClipboard.writeText;};
  try{
    override(async()=>{throw Error('INJECTED_NATIVE_WRITE_FAILURE');});
    send('cut',range('mixed',mixed.length,0));
    check('failed-native-cut-keeps-exact-source',await wait()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='INJECTED_NATIVE_WRITE_FAILURE'&&revision()===r0&&equal(snapshot(),original),root.dataset.clipboardError);
    let release,entered;const ready=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
    override(async text=>{await realWrite(text);entered();await gate;});
    send('cut',range('mixed',mixed.length,0));check('cut-waits-for-native-acknowledgement',root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_PENDING'&&revision()===r0&&equal(snapshot(),original));
    await ready;range('mixed',1,3,false);release();
    check('stale-range-after-real-write-no-delete',await wait()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='INLINE_CUT_TARGET_CHANGED'&&revision()===r0&&equal(snapshot(),original),root.dataset.clipboardError);
    let release2,entered2;const ready2=new Promise(resolve=>entered2=resolve),gate2=new Promise(resolve=>release2=resolve);
    override(async text=>{await realWrite(text);entered2();await gate2;});
    send('cut',range('mixed',mixed.length,0));await ready2;send('cut',range('mixed',1));release2();await new Promise(resolve=>setTimeout(resolve,80));
    check('new-gesture-supersedes-pending-cut',root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_EMPTY'&&revision()===r0&&equal(snapshot(),original));
  }finally{restore();}
  preferences.clipboardMode='formatted';
  range('mixed',mixed.length,0);
  const sel=document.getSelection(),node=editable('mixed');
  check('backward-bidi-range-exact',inlineOffset(node,sel.anchorNode,sel.anchorOffset)===mixed.length&&inlineOffset(node,sel.focusNode,sel.focusOffset)===0&&sel.toString()===mixed,JSON.stringify({selection:sel.toString(),anchor:inlineOffset(node,sel.anchorNode,sel.anchorOffset),focus:inlineOffset(node,sel.focusNode,sel.focusOffset)}));
  globalThis.__cepInlineProof={tests,events,check,equal,arabic,mixed,adapter,client,host,editor,root,shell,preferences,block,revision,range,textOf,wait,send,clipboard,logicalHTML,snapshot,original,r0,images};
  return {ready:true,tests:tests.slice()};
}

export async function structuredInlineAfterCut(){
  const p=globalThis.__cepInlineProof,{check,wait,root,clipboard,events,textOf,mixed,block,original,revision,range,logicalHTML}=p;
  const status=await wait(),native=await clipboard(),fragment=logicalHTML(native.html);
  check('trusted-inline-Ctrl-X-exact-range',events.some(e=>e.type==='cut'&&e.trusted)&&status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&textOf('mixed')==='\ntail'&&block('mixed').id==='mixed'&&revision()===p.r0+1,status+':'+root.dataset.clipboardError+':'+JSON.stringify(block('mixed')));
  check('native-inline-cut-rich-and-literal',native.plain===mixed&&fragment.textContent===mixed&&!!fragment.querySelector('strong,b')&&!!Array.from(fragment.querySelectorAll('[style]')).find(e=>e.style.color==='rgb(35, 87, 169)'||e.style.color==='#2357a9'),JSON.stringify(native));
  check('cut-keeps-unselected-rich-tail',block('mixed').html.includes('tail')&&block('mixed').html.includes('mark'));
  range('dest',1);
  return {ready:true,tests:p.tests.slice()};
}
export async function structuredInlineAfterPaste(){
  const p=globalThis.__cepInlineProof,{check,wait,root,events,textOf,mixed,block,revision,range,adapter,editor,original,snapshot,equal}=p;
  const status=await wait();
  check('trusted-inline-Ctrl-V-rich-text',events.some(e=>e.type==='paste'&&e.trusted)&&status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&textOf('dest')==='X'+mixed&&block('dest').html.includes('strong')&&/color:/.test(block('dest').html)&&revision()===p.r0+2,status+':'+root.dataset.clipboardError+':'+JSON.stringify(block('dest')));
  const changed=structuredClone(snapshot());adapter.undo();adapter.undo();editor.render();
  check('inline-cut-paste-two-exact-undo-steps',equal(snapshot().blocks,original.blocks));
  adapter.redo();adapter.redo();editor.render();check('inline-cut-paste-redo',equal(snapshot().blocks,changed.blocks));
  p.toggleOriginal=structuredClone(block('toggle'));p.toggleDestination=structuredClone(block('toggle-dest'));p.toggleRevision=revision();
  range('toggle',5+1+p.arabic.length+1,5);
  return {ready:true,tests:p.tests.slice()};
}
export async function structuredToggleAfterCut(){
  const p=globalThis.__cepInlineProof,{check,wait,root,clipboard,block,textOf,revision,range,equal,arabic}=p;
  const status=await wait(),native=await clipboard();
  check('toggle-title-cut-authored-breaks-and-body',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&textOf('toggle')==='Alpha'&&block('toggle').title==='Alpha'&&block('toggle').open===p.toggleOriginal.open&&equal(block('toggle').children,p.toggleOriginal.children)&&revision()===p.toggleRevision+1,status+':'+root.dataset.clipboardError+':'+JSON.stringify(block('toggle')));
  check('toggle-title-native-leading-trailing-breaks',native.plain==='\n'+arabic+'\n'&&native.html.includes('<br'),JSON.stringify(native));
  range('toggle-dest',1);
  return {ready:true,tests:p.tests.slice()};
}
export async function structuredToggleAfterPaste(){
  const p=globalThis.__cepInlineProof,{check,wait,root,block,textOf,revision,range,equal,arabic}=p;
  const status=await wait();
  check('toggle-title-paste-keeps-logical-lines-and-children',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&textOf('toggle-dest')==='Z\n'+arabic+'\n'&&block('toggle-dest').title==='Z\n'+arabic+'\n'&&equal(block('toggle-dest').children,p.toggleDestination.children)&&block('toggle-dest').open===p.toggleDestination.open&&revision()===p.toggleRevision+2,status+':'+root.dataset.clipboardError+':'+JSON.stringify(block('toggle-dest')));
  p.codeRevision=revision();p.codeOriginal=structuredClone(block('source-code'));
  range('source-code',7,0);
  return {ready:true,tests:p.tests.slice()};
}
export async function structuredCodeAfterCut(){
  const p=globalThis.__cepInlineProof,{check,wait,root,clipboard,block,revision,range,equal}=p;
  const status=await wait(),native=await clipboard();
  check('code-partial-cut-native-custody',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&block('source-code').codeText==='=1;\nlet y=2;'&&block('source-code').annotations.length===0&&revision()===p.codeRevision+1,status+':'+root.dataset.clipboardError+':'+JSON.stringify(block('source-code')));
  check('code-partial-native-annotation-recipe',native.plain==='const x'&&native.native?.source?.blockBoundary===false&&!!native.native.source.copyToken&&native.native.blocks[0].codeText==='const x'&&equal(native.native.blocks[0].annotations,p.codeOriginal.annotations)&&native.html.includes('data-cep-structured-copy'),JSON.stringify(native));
  range('dest-code',3);
  return {ready:true,tests:p.tests.slice()};
}
export async function structuredCodeAfterPaste(){
  const p=globalThis.__cepInlineProof,{check,wait,root,block,revision,range,equal}=p;
  const status=await wait(),dest=block('dest-code'),expected=p.codeOriginal.annotations.map(a=>({...a,start:a.start+3,end:a.end+3}));
  check('code-native-paste-exact-authored-marks-no-syntax-promotion',status==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&dest.codeText==='// const x'&&equal(dest.annotations,expected)&&revision()===p.codeRevision+2,status+':'+root.dataset.clipboardError+':'+JSON.stringify(dest));
  p.codeCopyRevision=revision();p.codeCopy=structuredClone(dest);range('dest-code',10,3);
  return {ready:true,tests:p.tests.slice()};
}
export async function structuredInlineFinish(){
  const p=globalThis.__cepInlineProof,{check,wait,root,clipboard,block,revision,range,events,equal,snapshot,send,client,adapter,images,editor,shell}=p;
  try{
    const status=await wait(),native=await clipboard();
    check('trusted-code-Ctrl-C-nonmutating-native-fragment',status==='SYSTEM_CLIPBOARD_WRITTEN'&&events.some(e=>e.type==='copy'&&e.trusted)&&native.plain==='const x'&&native.native?.source?.blockBoundary===false&&equal(native.native.blocks[0].annotations,p.codeOriginal.annotations)&&equal(block('dest-code'),p.codeCopy)&&revision()===p.codeCopyRevision,status+':'+root.dataset.clipboardError+':'+JSON.stringify(native));
    const canvas=document.createElement('canvas');canvas.width=17;canvas.height=13;const context=canvas.getContext('2d');context.fillStyle='#ab2378';context.fillRect(0,0,17,13);context.fillStyle='#234abc';context.fillRect(2,4,5,6);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png')),bytes=new Uint8Array(await blob.arrayBuffer()),assetId='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    const file=new File([blob],'stale-inline-target.png',{type:'image/png'}),makeFile=()=>{const data=new DataTransfer();data.items.add(file);return data;},r=revision(),before=structuredClone(snapshot());
    const url=images.structuredImageUrl(assetId)+'?metadataOnly=true';
    check('new-image-initially-unregistered',(await fetch(url)).status===404);
    send('paste',range('image-anchor',2),makeFile());range('image-anchor',5,5,false);
    check('stale-file-paste-rejects-before-document-write',await wait()==='SYSTEM_CLIPBOARD_FAILED'&&root.dataset.clipboardError==='IMAGE_INSERT_TARGET_CHANGED'&&revision()===r&&equal(snapshot(),before),root.dataset.clipboardError);
    check('stale-file-paste-no-provider-asset-write',(await fetch(url)).status===404);
    send('paste',range('image-anchor',2),makeFile());
    const ready=await wait(),blocks=snapshot().blocks,index=blocks.findIndex(b=>b.id==='image-anchor');
    check('valid-file-paste-inserts-one-asset',ready==='SYSTEM_CLIPBOARD_EVENT_COMPLETED'&&blocks[index+1]?.type==='image'&&blocks[index+1].image?.assetId===assetId&&blocks.filter(b=>b.type==='image'&&b.image?.assetId===assetId).length===1&&revision()===r+1,ready+':'+root.dataset.clipboardError);
    check('valid-file-paste-provider-asset-readback',(await fetch(url).then(r=>r.json())).assetId===assetId);
    const saved=await adapter.commit(),read=await client.readDocument(adapter.identity().id);
    check('inline-and-image-durable-provider-readback',saved.persisted===true&&read.ok===true&&read.revisionId===saved.committedRevision&&equal(read.document.blocks,snapshot().blocks),JSON.stringify({saved,revision:read.revisionId}));
    // The actual command-dispatched paste must resolve with a final receipt,
    // including after async recovery of an HTML-only native marker. A timeout
    // is a proof failure, not an application-side substitute for settlement.
    const {dispatchStructuredPaste}=await import('/foundation/structured/clipboard-intent.js');
    const bounded=async promise=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('PASTE_COMPLETION_TIMEOUT')),2000))]);}finally{clearTimeout(timer);}};
    const makeText=(text,html=null)=>{const data=new DataTransfer();data.setData('text/plain',text);if(html!==null)data.setData('text/html',html);return data;};
    const dispatch=(node,data,mode='source')=>bounded(dispatchStructuredPaste(node,data,mode,{awaitCompletion:true}));
    const beforePlain=revision(),plain=await dispatch(range('dest',1),makeText('!'),'plain');
    check('command-inline-plain-final-receipt',plain?.ok===true&&plain.changed&&plain.blockId==='dest'&&revision()===beforePlain+1&&p.textOf('dest')==='X!'+p.mixed,JSON.stringify(plain));
    const beforeRich=revision(),rich=await dispatch(range('dest',1),makeText('Rich','<mark>Rich</mark>'));
    const richMark=[...p.logicalHTML(block('dest').html).querySelectorAll('mark,span[style]')].find(node=>node.textContent==='Rich'&&(node.tagName==='MARK'||['yellow','rgb(255, 255, 0)','#ffff00'].includes(node.style.backgroundColor)));
    check('command-inline-rich-final-receipt',rich?.ok===true&&revision()===beforeRich+1&&!!richMark&&p.textOf('dest')==='XRich!'+p.mixed,JSON.stringify({rich,html:block('dest').html,revision:revision(),beforeRich}));
    // Use the actual previously copied code fragment (not a fabricated
    // token), omit the native MIME from this event, and recover it from OS.
    const beforeCode=revision(),codeData=makeText(native.plain,native.html),code=await dispatch(range('dest-code',10),codeData);
    check('command-marker-recovery-final-receipt',code?.ok===true&&code.blockId==='dest-code'&&revision()===beforeCode+1&&block('dest-code').codeText==='// const xconst x'&&block('dest-code').annotations.some(a=>a.kind==='highlight'&&a.start===16&&a.end===17),JSON.stringify({code,block:block('dest-code')}));
    const beforeEmpty=revision(),empty=await dispatch(range('dest-code',0),makeText(''));
    check('command-empty-code-final-receipt',empty?.ok===false&&empty.code==='EMPTY_CLIPBOARD_FRAGMENT'&&revision()===beforeEmpty,JSON.stringify(empty));
    const badData=makeText('bad','<div data-cep-structured-move>bad</div>'),bad=await dispatch(range('dest',0),badData);
    check('command-invalid-marker-final-receipt',bad?.ok===false&&bad.code==='STRUCTURED_CLIPBOARD_MARKER_INVALID'&&revision()===beforeEmpty,JSON.stringify(bad));
    const beforeStale=revision(),pending=dispatchStructuredPaste(range('image-anchor',2),makeFile(),'source',{awaitCompletion:true});range('image-anchor',5,5,false);
    const stale=await bounded(pending);
    check('command-stale-image-final-receipt',stale?.ok===false&&stale.code==='IMAGE_INSERT_TARGET_CHANGED'&&revision()===beforeStale,JSON.stringify(stale));
    const imageReceipt=await dispatch(range('image-anchor',2),makeFile());
    check('command-image-final-receipt',imageReceipt?.ok===true&&imageReceipt.inserted?.length===1&&revision()===beforeStale+1&&adapter.findBlockRef(imageReceipt.inserted[0])?.block.image?.assetId===assetId,JSON.stringify(imageReceipt));
    const markdown=await dispatch(range('dest',0),makeText('**Receipt**'),'markdown');
    check('command-async-markdown-final-receipt',markdown?.ok===true&&block('dest').html.includes('<strong>Receipt</strong>'),JSON.stringify(markdown));
    const finalSave=await adapter.commit(),finalRead=await client.readDocument(adapter.identity().id);
    check('command-paste-final-provider-readback',finalSave.persisted===true&&equal(finalRead.document.blocks,snapshot().blocks));
    return {tests:p.tests.slice(),events,provider:'ISOLATED_RELEASE_FIXTURE',chrome:'HEADLESS_WINDOWS_CDP_TRUSTED_INPUT',nativeOffice:'NOT_RUN'};
  }finally{editor.dispose();shell.remove();delete globalThis.__cepInlineProof;}
}
