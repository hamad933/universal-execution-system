import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';

async function installEditFixture(noteId,locale,scale,virtualized){
 const f=window.CEPFoundation,a=noteId?f.noteRuntime.documentAdapter(noteId):f.structured;
 const {createStructuredTable}=await import('/foundation/structured/table.js');
 const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 const policy=await import('/foundation/global/viewport-intent.js');
 const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 f.preferences.setMany({locale,chromeDirection:locale==='ar'?'rtl':'ltr',scale},'global');
 f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
 if(!noteId)f.api.setMode('edit');
 const prefix='cell-edit-camera-'+crypto.randomUUID(),table=createStructuredTable(prefix+'-table',{rows:virtualized?124:20,columns:2});
 table.table.headerRows=[table.table.rows[0].id];table.table.freezeHeaders=true;
 table.table.rows.forEach((row,i)=>row.size=i===0?92:54);
 table.table.columns.forEach(c=>c.size=180);
 table.children.forEach((c,i)=>{c.children[0].html=i<2?'Header text '+i:locale==='ar'?'نص عربي English row '+i:'Ordinary editing row '+i;c.children[0].dir=locale==='ar'?'rtl':'ltr';});
 const bodyIndex=6,headerId=table.children[0].children[0].id,bodyId=table.children[bodyIndex*2].children[0].id,plainId=prefix+'-plain';
 const render=()=>noteId?(f.api.syncNoteFromCanonical(noteId),f.api.renderNotes()):f.api.renderSurface('main');
 const root=()=>noteId?document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor[data-unified-editor]'):document.querySelector('#blockList');
 const find=id=>root()?.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]');
 const editable=id=>{const row=find(id);return row&&[...(row.matches('[contenteditable=true]')?[row]:[]),...row.querySelectorAll('[contenteditable=true]')].find(n=>n.closest('[data-structured-block-id]')===row);};
 const port=()=>root()?.querySelector('[data-structured-table="'+CSS.escape(table.id)+'"] > .structured-table-viewport');
 const header=()=>port()?.querySelector(':scope > table > tbody > tr > [data-table-frozen-header]');
 const read=()=>f.notesCatalog.client.readDocument(a.identity().id);
 const equal=(x,y)=>stringifyDeepJson(x,{canonical:true})===stringifyDeepJson(y,{canonical:true});
 const save=async()=>{const r=noteId?await f.notesCatalog.save(noteId):await a.commit();const d=await read();if(!r.persisted||!d.ok||!equal(d.document.blocks,a.snapshot().blocks))throw Error('CELL_EDIT_PROVIDER_EXACT:'+JSON.stringify({save:r.persisted,read:d.ok}));return {revision:d.revisionId||d.document.revision,exact:true};};
 a.transact('Isolated ordinary table-cell camera fixture',doc=>{doc.blocks=[table,{id:plainId,type:'paragraph',html:'Ordinary outside table donor'},...Array.from({length:20},(_,i)=>({id:prefix+'-tail-'+i,type:'paragraph',html:'Fixture tail '+i}))];});
 render();await frame();const initial=await save();await frame();
 const caret=()=>{
   const e=document.activeElement,s=getSelection();
   if(!e?.isContentEditable||!s?.focusNode||!e.contains(s.focusNode))return null;
   const n=s.focusNode,offset=s.focusOffset,r=document.createRange();r.setStart(n,offset);r.collapse(true);
   let b=Array.from(r.getClientRects()).find(q=>q.height>0)||r.getBoundingClientRect();
   // Chrome may expose a native endpoint at an element boundary after a
   // line break. Independently measure the first character on its following
   // line, or the rendered line-break box, without altering the selection.
   if(b.height<=0&&n.nodeType===1){
     const following=n.childNodes[offset],preceding=n.childNodes[offset-1],node=following||preceding;
     if(node){
       const texts=node.nodeType===3?[node]:Array.from((function*(){const w=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);for(let t=w.nextNode();t;t=w.nextNode())yield t;})()).filter(t=>t.length>0);
       const text=following?texts[0]:texts.at(-1);
       if(text?.length){const q=document.createRange();q.setStart(text,following?0:text.length-1);q.setEnd(text,following?1:text.length);const rect=Array.from(q.getClientRects()).find(z=>z.height>0);if(rect){const rtl=getComputedStyle(text.parentElement).direction==='rtl',x=(!!following===rtl)?rect.right:rect.left;b={left:x,right:x,width:0,top:rect.top,bottom:rect.bottom,height:rect.height};}}
       else if(node.nodeType===1&&node.tagName==='BR'){const rect=node.getBoundingClientRect();if(rect.height>0)b=rect;}
     }
   }
   if(b.height<=0)return null;
   return {e,s,b};
 };
 const scrollOwners=e=>{const out=[];for(let n=e;n;n=n.parentElement){const st=getComputedStyle(n);if(n===document.scrollingElement||/auto|scroll|overlay/.test(st.overflowX+' '+st.overflowY))out.push(n);}return out;};
 const clip=e=>{let left=0,top=0,right=innerWidth,bottom=innerHeight;for(let n=e;n;n=n.parentElement){if(n===document.scrollingElement)continue;const st=getComputedStyle(n),r=n.getBoundingClientRect(),sx=r.width/(n.offsetWidth||r.width||1),sy=r.height/(n.offsetHeight||r.height||1);if(/auto|scroll|overlay|hidden|clip/.test(st.overflowX)){left=Math.max(left,r.left+n.clientLeft*sx);right=Math.min(right,r.left+(n.clientLeft+n.clientWidth)*sx);}if(/auto|scroll|overlay|hidden|clip/.test(st.overflowY)){top=Math.max(top,r.top+n.clientTop*sy);bottom=Math.min(bottom,r.top+(n.clientTop+n.clientHeight)*sy);}}return {left,top,right,bottom};};
 const observe=()=>{
   const c=caret();if(!c)return {visible:false,reason:'NO_NATIVE_CARET',active:document.activeElement?.outerHTML?.slice(0,220)};
   const {e,s,b}=c,region=clip(e),x=b.left+Math.max(.25,b.width/2);
   const hits=[.15,.5,.85].map(f=>document.elementFromPoint(x,b.top+b.height*f));
   const owner=e.closest('[data-table-cell]'),block=e.closest('[data-structured-block-id]');
   const owned=hit=>!!hit&&(e===hit||e.contains(hit)||hit.contains(e)&&(owner?hit.closest('[data-table-cell]')===owner:hit.closest('[data-structured-block-id]')===block));
   const inside=b.top>=region.top-1&&b.bottom<=region.bottom+1&&b.left>=region.left-1&&b.right<=region.right+1;
   const h=header()?.getBoundingClientRect();
   return {id:block?.dataset.structuredBlockId,cell:owner?.dataset.tableCell,offset:s.focusOffset,collapsed:s.isCollapsed,visible:inside&&hits.every(owned),inside,product:policy.editorCaretVisible(e),box:{left:b.left,right:b.right,top:b.top,bottom:b.bottom},clip:region,header:h?{left:h.left,right:h.right,top:h.top,bottom:h.bottom}:null,hits:hits.map(n=>n?{html:n.outerHTML.slice(0,160),cell:n.closest('[data-table-cell]')?.dataset.tableCell,header:!!n.closest('[data-table-frozen-header]'),stack:getComputedStyle(n).zIndex}:null),frozenHit:hits.some(n=>!!n?.closest('[data-table-frozen-header]')&&!owned(n)),offsets:scrollOwners(e).map(n=>({id:n.id,cls:String(n.className),top:n.scrollTop,left:n.scrollLeft})),tableTop:port()?.scrollTop,window:port()?.dataset.tableWindow,revision:a.workingRevision};
 };
 const stable=(a,b)=>a.offsets?.length===b.offsets?.length&&a.offsets.every((x,i)=>x.id===b.offsets[i].id&&x.cls===b.offsets[i].cls&&Math.abs(x.top-b.offsets[i].top)<=2&&Math.abs(x.left-b.offsets[i].left)<=2);
 const place=async(kind,end=false)=>{
   const id=kind==='header'?headerId:kind==='plain'?plainId:bodyId;
   if(kind!=='plain'){port().scrollIntoView({block:'start',inline:'nearest'});if(!editable(id)&&kind!=='header'){port().dispatchEvent(new CustomEvent('structured-table-reveal-row',{detail:{index:bodyIndex}}));await frame();}}
   const e=editable(id);if(!e)throw Error('EDITABLE_NOT_REALIZED:'+kind);
   if(kind==='plain')e.scrollIntoView({block:'center',inline:'nearest'});
   e.focus({preventScroll:true});
   const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT),n=w.nextNode();if(!n)throw Error('MISSING_NATIVE_TEXT');
   const r=document.createRange();r.setStart(n,end?n.length:Math.min(4,n.length));r.collapse(true);getSelection().removeAllRanges();getSelection().addRange(r);
   if(kind==='header'){port().scrollTop=Math.max(port().scrollTop,220);await frame();}
   else if(kind!=='plain'){
     for(let attempt=0;attempt<3;attempt++){
       const p=port(),c=caret(),h=header()?.getBoundingClientRect(),b=p.getBoundingClientRect(),sy=b.height/(p.offsetHeight||b.height||1),usable=clip(e);
       if(!c||!h)throw Error('CARET_HEADER_PRECONDITION');
       const desired=kind==='hidden'?Math.max(usable.top+4,h.top+Math.min(18,h.height/3)):Math.max(usable.top+22,h.bottom+Math.min(35,Math.max(8,(usable.bottom-h.bottom-c.b.height)/2)));
       const delta=(c.b.top-desired)/sy;
       if(Math.abs(delta)<=1)break;p.scrollTop+=delta;await frame();
     }
   }
   await frame();const o=observe();
   if(o.id!==id||!o.collapsed||kind==='hidden'&&(!o.inside||!o.frozenHit||o.visible)||kind!=='hidden'&&!o.visible)throw Error('CELL_EDIT_SETUP:'+JSON.stringify({kind,id,o}));
   return o;
 };
 window.__cellEdit={f,a,root,port,header,headerId,bodyId,plainId,frame,observe,place,stable,save,read,equal,policy,initial,virtualized};
 return {noteId,locale,scale,virtualized,tableId:table.id,bodyId,headerId,initial};
}
async function prepareCameraOnly(){
 const p=window.__cellEdit,before=await p.place('hidden'),readBefore=await p.read(),working=p.a.workingRevision,blocks=p.a.snapshot().blocks;
 if(before.product!==false)throw Error('HIDDEN_CARET_FALSE_POSITIVE:'+JSON.stringify(before));
 const result=p.policy.revealEditorCaret(p.root());await p.frame();const after=p.observe(),readAfter=await p.read();
 if(!result||!after.visible||!after.product||after.id!==before.id||after.offset!==before.offset||p.a.workingRevision!==working||!p.equal(blocks,p.a.snapshot().blocks)||!readBefore.ok||!readAfter.ok||readBefore.revisionId!==readAfter.revisionId||!p.equal(readBefore.document.blocks,readAfter.document.blocks))throw Error('CAMERA_ONLY_INDEPENDENT_ORACLE:'+JSON.stringify({before,after,result}));
 return {before,after,providerUnchanged:true,selectionUnchanged:true};
}
async function editPrepare(kind,end=false){
 const p=window.__cellEdit,before=await p.place(kind,end),provider=await p.read();
 p.current={kind,before,providerRevision:provider.revisionId||provider.document.revision,working:p.a.workingRevision};return before;
}
async function editCheck(marker,stableRequired=false,save=true){
 const p=window.__cellEdit,c=p.current;await p.frame();const after=p.observe(),ref=p.a.findBlockRef(c.before.id);
 if(!after.visible||!after.product||after.id!==c.before.id||marker&&!JSON.stringify(ref?.block).includes(marker)||marker&&p.a.workingRevision<=c.working||stableRequired&&!p.stable(c.before,after))throw Error('CELL_EDIT_FINAL:'+JSON.stringify({kind:c.kind,marker,before:c.before,after,working:p.a.workingRevision,model:JSON.stringify(ref?.block).slice(0,200)}));
 await p.frame();const settled=p.observe();if(!settled.visible||!p.stable(after,settled))throw Error('CELL_EDIT_REPAINT_UNSTABLE:'+JSON.stringify({after,settled}));
 const provider=save?await p.save():null;await p.frame();const final=p.observe();
 if(save&&(!final.visible||!p.stable(settled,final)))throw Error('CELL_EDIT_SAVE_UNSTABLE:'+JSON.stringify({settled,final,provider}));
 return {before:c.before,after,settled,final,provider,stable:true};
}
async function beginManual(){
 const p=window.__cellEdit,before=p.observe(),port=p.port(),b=port.getBoundingClientRect(),h=p.header().getBoundingClientRect(),y=Math.min(before.clip.bottom-8,Math.max(h.bottom+12,b.top+120)),x=(Math.max(b.left,before.clip.left)+Math.min(b.right,before.clip.right))/2;
 if(!port.contains(document.elementFromPoint(x,y)))throw Error('MANUAL_WHEEL_HIT');return {x,y,before};
}
async function checkManual(){
 const p=window.__cellEdit;await p.frame();await p.frame();const manual=p.observe();await p.frame();const stable=p.observe();if(!p.stable(manual,stable))throw Error('MANUAL_SCROLL_CAMERA_PULLBACK:'+JSON.stringify({manual,stable}));p.current={kind:'fresh-after-manual',before:stable,working:p.a.workingRevision};return {manual,stable};
}

async function keyPrepare(kind){
 const p=window.__cellEdit;await p.place('comfortable',true);
 const e=document.activeElement,n=e.firstChild;if(n?.nodeType!==3)throw Error('KEY_FIXTURE_NOT_PLAIN_TEXT');
 const s=getSelection(),r=document.createRange(),offset=kind==='format'?Math.min(5,n.length):Math.floor(n.length/2);
 r.setStart(n,kind==='format'?Math.min(1,n.length):offset);r.setEnd(n,offset);
 s.removeAllRanges();s.addRange(r);p.policy.revealEditorCaret(p.root());await p.frame();
 const before=p.observe();if(!before.visible||!before.product)throw Error('KEY_FIXTURE_NOT_VISIBLE:'+JSON.stringify(before));
 const model=p.a.findBlockRef(before.id)?.block;
 p.keyCurrent={before,html:model?.html,text:n.data,offset:s.focusOffset,working:p.a.workingRevision,blocks:p.a.snapshot().blocks};return before;
}
async function keyCheckpoint(kind,save=false){
 const p=window.__cellEdit,c=p.keyCurrent;await p.frame();let after=p.observe(),ref=p.a.findBlockRef(after.id);
 const fail=(code,details={})=>{const s=getSelection();throw Error(code+':'+JSON.stringify({kind,before:c.before,after,html:ref?.block?.html?.slice(0,500),native:{focus:s?.focusNode?.nodeName,offset:s?.focusOffset,html:document.activeElement?.innerHTML?.slice(0,500)},...details}));};
 if(!after.visible||!after.product||after.cell!==c.before.cell)fail('KEY_CARET_NOT_VISIBLE_OR_WRONG_CELL');
 if(kind.startsWith('Arrow')){
   if(after.id!==c.before.id||after.offset===c.before.offset||p.a.workingRevision!==c.working||!p.equal(c.blocks,p.a.snapshot().blocks))fail('KEY_NAVIGATION_EXACT');
 }else if(kind==='Backspace'||kind==='Delete'){
   const e=document.activeElement,expected=kind==='Backspace'?c.text.slice(0,c.offset-1)+c.text.slice(c.offset):c.text.slice(0,c.offset)+c.text.slice(c.offset+1);
   if(after.id!==c.before.id||e.textContent!==expected||p.a.workingRevision<=c.working)fail('KEY_DELETE_EXACT',{expected,actual:e.textContent});
 }else if(kind==='format'){
   if(after.id!==c.before.id||!/<(?:b|strong)(?:\s|>)/i.test(ref?.block?.html||'')||p.a.workingRevision<=c.working)fail('KEY_FORMAT_EXACT');
 }else if(kind==='soft-break'){
   if(after.id!==c.before.id||!/<br(?:\s|\/|>)/i.test(ref?.block?.html||'')||p.a.workingRevision<=c.working)fail('KEY_SOFT_BREAK_EXACT');
 }else if(kind==='enter'){
   if(after.id===c.before.id||!ref||p.a.workingRevision<=c.working)fail('KEY_ENTER_EXACT');
 }
 await p.frame();const settled=p.observe();if(!settled.visible||!p.stable(after,settled))fail('KEY_REPAINT_UNSTABLE',{settled});
 const provider=save?await p.save():null;await p.frame();const final=p.observe();
 if(save&&(!final.visible||!p.stable(settled,final)))fail('KEY_SAVE_UNSTABLE',{settled,final,provider});
 const e=document.activeElement,s=getSelection();p.keyCurrent={before:final,html:p.a.findBlockRef(final.id)?.block?.html,text:e.textContent,offset:s.focusOffset,working:p.a.workingRevision,blocks:p.a.snapshot().blocks};
 return {kind,before:c.before,after,final,provider};
}
async function runKeyCases(run,call,screenshot,surface){
 const key=async(name,modifiers=0)=>{
  const code=name==='b'?'KeyB':name,virtual={ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Backspace:8,Delete:46,Enter:13,b:66}[name];
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:name,code,windowsVirtualKeyCode:virtual,nativeVirtualKeyCode:virtual,modifiers});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:name,code,windowsVirtualKeyCode:virtual,nativeVirtualKeyCode:virtual,modifiers});
 };
 await run(editPrepare,'comfortable',true);await call('Input.insertText',{text:' Native keyboard witness '.repeat(10)+'END_KEYS_ZQ'});
 console.log('PASS_CELL_KEY_FIXTURE',JSON.stringify({surface,...await run(editCheck,'END_KEYS_ZQ',false,true)}));
 if(process.env.CEP_CELL_EDIT_KEYS!=='breaks'){
 await run(keyPrepare,'arrows');
 for(const name of ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight']){
   await key(name);console.log('PASS_CELL_KEY',JSON.stringify({surface,...await run(keyCheckpoint,name,false)}));
 }
 for(const name of ['Backspace','Delete']){
   await run(keyPrepare,name);await key(name);console.log('PASS_CELL_KEY',JSON.stringify({surface,...await run(keyCheckpoint,name,true)}));
 }
 }
 await run(keyPrepare,'soft-break');await key('Enter',8);console.log('PASS_CELL_KEY',JSON.stringify({surface,...await run(keyCheckpoint,'soft-break',true)}));await screenshot('soft-break');
 // Use the existing multiline block and its true native selection to test
 // structural Enter. Do not assume the first child is still the whole text.
 await key('Enter');console.log('PASS_CELL_KEY',JSON.stringify({surface,...await run(keyCheckpoint,'enter',true)}));await screenshot('enter');
 console.log('PASS_CELL_KEY_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA,provider:'ISOLATED_OFFICIAL_SQLITE'}));
}

export async function runCellEditCamera({run,call,navigate,seedStructuredPair,noteGutterOpen}){
 const surface=process.env.CEP_OWNER_ACK_SURFACE||'library';
 const config={library:['en',1,1440,1000,true],learn:['ar',1.25,900,800,true],sticky:['en',1,1440,1000,false],manager:['ar',1.25,1440,1000,false],quick:['en',1,900,800,false]}[surface];
 if(!config)throw Error('UNKNOWN_CELL_EDIT_SURFACE:'+surface);
 const [locale,scale,width,height,virtualized]=config,pair=await run(seedStructuredPair);
 await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
 let noteId=null;if(surface==='library'||surface==='learn')await navigate(surface,pair[surface]);else{if(surface==='manager')await navigate('shell','notes');else await navigate('library',pair.library);noteId=(await run(noteGutterOpen,surface)).id;}
 const fixture=await run(installEditFixture,noteId,locale,scale,virtualized);console.log('CELL_EDIT_FIXTURE',JSON.stringify({surface,fixture,candidate:process.env.GITHUB_SHA}));
 const evidence=join(process.env.RUNNER_TEMP||'.','cep-cell-edit-evidence');mkdirSync(evidence,{recursive:true});
 const screenshot=async label=>{const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(join(evidence,surface+'-'+label+'.png'),Buffer.from(data,'base64'));};
 if(['1','breaks'].includes(process.env.CEP_CELL_EDIT_KEYS)){await runKeyCases(run,call,screenshot,surface);return;}
 const camera=await run(prepareCameraOnly);console.log('PASS_CELL_EDIT_CAMERA_ONLY',JSON.stringify({surface,...camera}));await screenshot('camera-only');
 const cases=[['hidden','QZ',false],['comfortable','WX',true],['header','JQ',true],['plain','PZ',false]];
 for(const [kind,marker,stableRequired] of cases){
   const before=await run(editPrepare,kind);console.log('CELL_EDIT_BEFORE',JSON.stringify({surface,kind,before}));if(kind==='hidden')await screenshot('hidden-before');
   await call('Input.insertText',{text:marker});const result=await run(editCheck,marker,stableRequired,true);console.log('PASS_CELL_EDIT_NATIVE',JSON.stringify({surface,kind,...result}));if(kind==='hidden')await screenshot('hidden-after');
 }
 if(virtualized){
   await run(editPrepare,'comfortable',true);await call('Input.insertText',{text:' Wrap witness '.repeat(32)+'WRAP_END_ZQ'});console.log('PASS_CELL_EDIT_VIRTUAL_WRAP',JSON.stringify({surface,...await run(editCheck,'WRAP_END_ZQ',false,true)}));await screenshot('virtual-wrap');
   const wheel=await run(beginManual);await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:wheel.x,y:wheel.y,deltaX:0,deltaY:260});
   const manual=await run(checkManual);console.log('CELL_EDIT_MANUAL_SCROLL',JSON.stringify({surface,...manual}));await call('Input.insertText',{text:'FRESH_ZQ'});console.log('PASS_CELL_EDIT_FRESH_INPUT',JSON.stringify({surface,...await run(editCheck,'FRESH_ZQ',false,true)}));
 }
 console.log('PASS_CELL_EDIT_MOUNTED_SCOPE',JSON.stringify({surface,locale,scale,virtualized,candidate:process.env.GITHUB_SHA,provider:'ISOLATED_OFFICIAL_SQLITE',originalWindows:false}));
}
