import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';

async function installEditFixture(noteId,locale,scale,virtualized,variant='ordinary'){
 const f=window.CEPFoundation,a=noteId?f.noteRuntime.documentAdapter(noteId):f.structured;
 const {createStructuredTable}=await import('/foundation/structured/table.js');
 const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 const policy=await import('/foundation/global/viewport-intent.js');
 const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 f.preferences.setMany({locale,chromeDirection:locale==='ar'?'rtl':'ltr',scale},'global');
 f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
 if(!noteId)f.api.setMode('edit');
 const prefix='cell-edit-camera-'+crypto.randomUUID(),complex=['complex','chooser-wide'].includes(variant),wide=['column-window','combined-window'].includes(variant),columns=wide?80:complex?8:2,table=createStructuredTable(prefix+'-table',{rows:virtualized?(wide?120:124):20,columns});
 table.table.headerRows=[table.table.rows[0].id];table.table.freezeHeaders=!complex;
 table.table.rows.forEach((row,i)=>row.size=i===0?92:54);
 table.table.columns.forEach(c=>c.size=variant==='drag-cross'?130:180);
 table.children.forEach((c,i)=>{c.children[0].html=i<2?'Header text '+i:locale==='ar'?'نص عربي English row '+i:'Ordinary editing row '+i;c.children[0].dir=locale==='ar'?'rtl':'ltr';});
 const bodyIndex=variant==='chooser-late'?93:wide&&virtualized?36:6,bodyColumn=wide?34:complex?columns-2:0,headerId=table.children[0].children[0].id,bodyCell=table.children[bodyIndex*columns+bodyColumn],bodyId=bodyCell.children[0].id,plainId=prefix+'-plain';
 if(wide)bodyCell.children.push({id:prefix+'-closed-toggle',type:'toggle',title:'Closed',titleHtml:'Closed',open:false,children:[{id:prefix+'-hidden-child',type:'paragraph',html:'Ineligible hidden target'}]});
 if(variant==='combined-window')table.table.merges=[{rowIds:[table.table.rows[bodyIndex].id],columnIds:table.table.columns.slice(bodyColumn,bodyColumn+2).map(c=>c.id)}];
 if(['chooser','chooser-late','chooser-wide','chooser-split'].includes(variant)){
   bodyCell.children[0].html=(locale==='ar'?'نص عربي English line long ':'Long cell paragraph with several wrapped lines ').repeat(32)+'CHOOSER_TAIL';
 }
 if(variant==='chooser-empty')bodyCell.children[0].html='';
 if(variant.startsWith('drag-')){
   bodyCell.children[0].html='Source ZQ';
   const parent={id:prefix+'-drag-parent',type:'paragraph',html:'Parent ZQ',dir:'auto',children:[]};
   if(variant==='drag-multi'){
     bodyCell.children[0].children=[{id:prefix+'-drag-child',type:'paragraph',html:'Nested retained child'}];
     bodyCell.children.push({id:prefix+'-drag-second',type:'paragraph',html:'Second selected root'});
   }
   if(variant==='drag-nonempty')parent.children.push({id:prefix+'-drag-existing',type:'paragraph',html:'Existing child'});
   if(variant==='drag-cross'){
     bodyCell.children.push({id:prefix+'-source-sibling',type:'paragraph',html:'Retained source sibling'});
     const destination=table.children[bodyIndex*columns+1];
     destination.children=[parent];
   }else bodyCell.children.push(parent);
 }
 if(variant==='chooser-split')bodyCell.children[0].html='BEFORE SPLIT '+('wrapped text '.repeat(40))+'AFTER_SPLIT_ZQ';
 if(complex){
   const text=bodyCell.children[0];
   bodyCell.children=[{id:prefix+'-toggle',type:'toggle',title:'Nested editing block',titleHtml:'Nested editing block',open:true,children:[text]},{id:prefix+'-sibling',type:'paragraph',html:'Independent sibling content'}];
   table.table.merges=[{rowIds:[table.table.rows[bodyIndex].id],columnIds:table.table.columns.slice(-2).map(c=>c.id)}];
 }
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
   let emptyLine=false;
   if(b.height<=0&&n===e&&offset===0&&s.isCollapsed&&!e.textContent.trim()&&!e.querySelector('img,br')){
     // Native DOM range has no ink for an empty editing line. Use the actual
     // content-box line (not whole block) and require the subsequent real
     // text input witness to establish the active insertion position.
     const q=e.getBoundingClientRect(),st=getComputedStyle(e),sx=q.width/(e.offsetWidth||q.width||1),sy=q.height/(e.offsetHeight||q.height||1);
     const lo=q.left+(e.clientLeft+(parseFloat(st.paddingLeft)||0))*sx,hi=q.left+(e.clientLeft+e.clientWidth-(parseFloat(st.paddingRight)||0))*sx;
     const t=q.top+(e.clientTop+(parseFloat(st.paddingTop)||0))*sy,h=(parseFloat(st.lineHeight)||parseFloat(st.fontSize)*1.2)*sy;
     const rtl=st.direction==='rtl',align=st.textAlign,atRight=align==='right'||align==='end'&&!rtl||align==='start'&&rtl;
     const x=align==='center'?(lo+hi)/2:atRight?hi-1:lo+1;
     b={left:x,right:x+1,width:1,top:t,bottom:t+h,height:h};emptyLine=true;
   }
   if(b.height<=0)return null;
   return {e,s,b,emptyLine};
 };
 const scrollOwners=e=>{const out=[];for(let n=e;n;n=n.parentElement){const st=getComputedStyle(n);if(n===document.scrollingElement||/auto|scroll|overlay/.test(st.overflowX+' '+st.overflowY))out.push(n);}return out;};
 const clip=e=>{let left=0,top=0,right=innerWidth,bottom=innerHeight;for(let n=e;n;n=n.parentElement){if(n===document.scrollingElement)continue;const st=getComputedStyle(n),r=n.getBoundingClientRect(),sx=r.width/(n.offsetWidth||r.width||1),sy=r.height/(n.offsetHeight||r.height||1);if(/auto|scroll|overlay|hidden|clip/.test(st.overflowX)){left=Math.max(left,r.left+n.clientLeft*sx);right=Math.min(right,r.left+(n.clientLeft+n.clientWidth)*sx);}if(/auto|scroll|overlay|hidden|clip/.test(st.overflowY)){top=Math.max(top,r.top+n.clientTop*sy);bottom=Math.min(bottom,r.top+(n.clientTop+n.clientHeight)*sy);}}return {left,top,right,bottom};};
 const observe=()=>{
   const c=caret();if(!c)return {visible:false,reason:'NO_NATIVE_CARET',active:document.activeElement?.outerHTML?.slice(0,220)};
   const {e,s,b,emptyLine}=c,region=clip(e),x=b.left+Math.max(.25,b.width/2);
   const hits=[.15,.5,.85].map(f=>document.elementFromPoint(x,b.top+b.height*f));
   const owner=e.closest('[data-table-cell]'),block=e.closest('[data-structured-block-id]');
   const owned=hit=>!!hit&&(e===hit||e.contains(hit)||hit.contains(e)&&(owner?hit.closest('[data-table-cell]')===owner:hit.closest('[data-structured-block-id]')===block));
   const inside=b.top>=region.top-1&&b.bottom<=region.bottom+1&&b.left>=region.left-1&&b.right<=region.right+1;
   const h=header()?.getBoundingClientRect();
   return {id:block?.dataset.structuredBlockId,cell:owner?.dataset.tableCell,offset:s.focusOffset,collapsed:s.isCollapsed,emptyLine:!!emptyLine,visible:inside&&hits.every(owned),inside,product:policy.editorCaretVisible(e),box:{left:b.left,right:b.right,top:b.top,bottom:b.bottom},clip:region,header:h?{left:h.left,right:h.right,top:h.top,bottom:h.bottom}:null,hits:hits.map(n=>n?{html:n.outerHTML.slice(0,160),cell:n.closest('[data-table-cell]')?.dataset.tableCell,header:!!n.closest('[data-table-frozen-header]'),stack:getComputedStyle(n).zIndex}:null),frozenHit:hits.some(n=>!!n?.closest('[data-table-frozen-header]')&&!owned(n)),offsets:scrollOwners(e).map(n=>({id:n.id,cls:String(n.className),top:n.scrollTop,left:n.scrollLeft})),tableTop:port()?.scrollTop,window:port()?.dataset.tableWindow,revision:a.workingRevision};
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
 window.__cellEdit={f,a,root,port,header,headerId,bodyId,plainId,frame,observe,place,stable,save,read,equal,policy,initial,virtualized,find,editable,noteId,variant,tableId:table.id,bodyCellId:bodyCell.id,bodyIndex,bodyColumn,hiddenId:prefix+'-hidden-child',dragParentId:prefix+'-drag-parent'};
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
async function startEnterTrace(){
 const p=window.__cellEdit,doc=p.root().ownerDocument,win=doc.defaultView,descriptor=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop'),oldScroll=Element.prototype.scrollTo,trace=[];
 const sample=(kind,extra={})=>{try{const a=p.observe(),e=doc.activeElement,ancestors=[];if(e?.isContentEditable)for(let n=e;n;n=n.parentElement){const s=getComputedStyle(n);if(n===e||/auto|scroll|overlay|hidden|clip/.test(s.overflowX+' '+s.overflowY)||n===doc.scrollingElement)ancestors.push({tag:n.tagName,id:n.id,cls:String(n.className),rect:n.getBoundingClientRect().toJSON(),client:[n.clientWidth,n.clientHeight],size:[n.scrollWidth,n.scrollHeight],offset:[n.offsetWidth,n.offsetHeight],top:n.scrollTop,left:n.scrollLeft,overflow:[s.overflowX,s.overflowY]});}trace.push({kind,epoch:p.policy.viewportIntentEpoch(doc),id:a.id,visible:a.visible,product:a.product,tableTop:a.tableTop,box:a.box,productBox:e?.isContentEditable?p.policy.editorCaretBounds(e):null,active:e?.outerHTML?.slice(0,250),ancestors,...extra});if(trace.length>24)trace.shift();}catch(error){trace.push({kind,error:String(error)})}};
 const applicable=n=>n?.matches?.('.structured-table-viewport,#docScroll,.notebody');
 if(descriptor?.get&&descriptor?.set)Object.defineProperty(Element.prototype,'scrollTop',{...descriptor,set:function(value){if(applicable(this))sample('scrollTop-before',{target:String(this.className),requested:value,stack:Error().stack.split('\n').slice(2,5)});descriptor.set.call(this,value);if(applicable(this))sample('scrollTop-after');}});
 Element.prototype.scrollTo=function(...args){if(applicable(this))sample('scrollTo-before',{target:String(this.className),args,stack:Error().stack.split('\n').slice(2,5)});const r=oldScroll.apply(this,args);if(applicable(this))sample('scrollTo-after');return r;};
 const stop=new AbortController();
 doc.addEventListener('focusin',()=>sample('focusin'),{capture:true,signal:stop.signal});
 doc.addEventListener('structured-table-window-changed',()=>sample('window-changed'),{signal:stop.signal});
 p.stopEnterTrace=()=>{stop.abort();if(descriptor)Object.defineProperty(Element.prototype,'scrollTop',descriptor);Element.prototype.scrollTo=oldScroll;return trace;};
 sample('before-enter');
}
async function finishEnterTrace(){
 const p=window.__cellEdit,trace=p.stopEnterTrace(),before=p.observe(),editable=document.activeElement,productBox=editable?.isContentEditable?p.policy.editorCaretBounds(editable):null;
 const ancestors=[];if(editable?.isContentEditable)for(let n=editable;n;n=n.parentElement){let s=getComputedStyle(n);if(n===editable||/auto|scroll|overlay|hidden|clip/.test(s.overflowX+' '+s.overflowY)||n===document.scrollingElement)ancestors.push({id:n.id,cls:String(n.className),rect:n.getBoundingClientRect().toJSON(),client:[n.clientWidth,n.clientHeight],size:[n.scrollWidth,n.scrollHeight],offset:[n.offsetWidth,n.offsetHeight],top:n.scrollTop,left:n.scrollLeft,overflow:[s.overflowX,s.overflowY]})}
 const direct=p.policy.revealEditorCaret(p.root());await p.frame();const after=p.observe();
 return {trace,before,productBox,ancestors,direct,after};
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
 // Use the existing multiline block and its true native selection to test structural Enter.
 if(process.env.CEP_CELL_EDIT_KEYS==='enter-trace'){
   await run(startEnterTrace);let failure=null;await key('Enter');try{const o=await run(keyCheckpoint,'enter',true);console.log('PASS_CELL_KEY',JSON.stringify({surface,...o}));}catch(e){failure=e;console.log('FAIL_ENTER_NATURAL',String(e.message||e));}
   const trace=await run(finishEnterTrace);console.log('CELL_ENTER_TRACE',JSON.stringify({surface,...trace}));await screenshot('enter-trace');if(failure)throw failure;
 }else{await key('Enter');console.log('PASS_CELL_KEY',JSON.stringify({surface,...await run(keyCheckpoint,'enter',true)}));await screenshot('enter');}
 console.log('PASS_CELL_KEY_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA,provider:'ISOLATED_OFFICIAL_SQLITE'}));
}


async function completionPrepare(kind){
 const p=window.__cellEdit;await p.place('comfortable',true);
 const e=document.activeElement,s=getSelection(),n=s.focusNode;
 if(!n||n.nodeType!==3)throw Error('COMPLETION_TEXT_ENDPOINT_REQUIRED');
 if(kind==='format'){const r=document.createRange(),mid=Math.floor(n.length/2);r.setStart(n,Math.max(0,mid-4));r.setEnd(n,mid+4);s.removeAllRanges();s.addRange(r);p.policy.revealEditorCaret(p.root());await p.frame();}
 const before=p.observe(),ref=p.a.findBlockRef(before.id),provider=await p.read();
 if(!before.visible||!before.product||!ref||!provider.ok)throw Error('COMPLETION_PRECONDITION:'+JSON.stringify(before));
 p.completion={kind,before,blocks:p.a.snapshot().blocks,html:ref.block.html,text:e.textContent,selected:s.toString(),working:p.a.workingRevision,providerRevision:provider.revisionId||provider.document.revision};
 return {before,kind,text:p.completion.text,selected:p.completion.selected};
}
async function completionEnter(){
 const p=window.__cellEdit,c=p.completion;await p.frame();const after=p.observe(),ref=p.a.findBlockRef(after.id),old=p.a.findBlockRef(c.before.id);
 const expectedParent=p.a.findBlockRef(c.before.cell)?.block;
 if(!after.visible||!after.product||after.id===c.before.id||after.cell!==c.before.cell||!after.collapsed||after.offset!==0||!ref||ref.block.type!=='paragraph'||ref.block.html||old?.block.html!==c.html||!expectedParent?.children?.some(b=>b.id===after.id))throw Error('ENTER_NEW_EMPTY_LINE:'+JSON.stringify({before:c.before,after,old:old?.block,created:ref?.block,actual:document.activeElement?.outerHTML?.slice(0,600)}));
 await p.frame();const settled=p.observe();if(!settled.visible||!p.stable(after,settled))throw Error('ENTER_EMPTY_REPAINT');
 p.enter={before:c.before,after,settled,newId:after.id,oldHtml:c.html,working:p.a.workingRevision};
 return p.enter;
}
async function completionEnterText(marker){
 const p=window.__cellEdit,c=p.enter;await p.frame();const after=p.observe(),ref=p.a.findBlockRef(c.newId);
 if(!after.visible||!after.product||after.id!==c.newId||after.cell!==c.before.cell||!after.collapsed||document.activeElement.textContent!==marker||!ref?.block?.html?.includes(marker)||p.a.findBlockRef(c.before.id)?.block.html!==c.oldHtml||p.a.workingRevision<=c.working)throw Error('ENTER_NATIVE_INSERTION_EXACT:'+JSON.stringify({after,expected:c,ref:ref?.block}));
 const provider=await p.save();await p.frame();const final=p.observe();
 if(!final.visible||!p.stable(after,final))throw Error('ENTER_SAVE_MOVED:'+JSON.stringify({after,final}));
 return {emptyLine:c.after,typed:after,final,provider,exact:true};
}
async function completionFormat(){
 const p=window.__cellEdit,c=p.completion;await p.frame();const after=p.observe(),ref=p.a.findBlockRef(c.before.id),selected=getSelection()?.toString();
 if(!after.visible||!after.product||after.id!==c.before.id||after.cell!==c.before.cell||!/<(?:b|strong)(?:\s|>)/i.test(ref?.block?.html||'')||document.activeElement.textContent!==c.text||selected!==c.selected||p.a.workingRevision<=c.working)throw Error('FORMAT_SELECTION_CAMERA_EXACT:'+JSON.stringify({before:c.before,after,html:ref?.block?.html,selected,expected:c.selected,text:document.activeElement.textContent}));
 const provider=await p.save();await p.frame();const final=p.observe();
 if(!final.visible||!p.stable(after,final))throw Error('FORMAT_SAVE_MOVED:'+JSON.stringify({after,final}));
 p.formatted={blocks:p.a.snapshot().blocks,after:final,revision:p.a.workingRevision};return {before:c.before,after,final,provider,selected};
}
async function completionHistory(kind){
 const p=window.__cellEdit,c=p.completion,target=kind==='undo'?c.blocks:p.formatted.blocks;
 const started=performance.now();
 while(!p.equal(p.a.snapshot().blocks,target)&&performance.now()-started<7000)await new Promise(r=>setTimeout(r,40));
 await p.frame();const after=p.observe();
 if(!p.equal(p.a.snapshot().blocks,target)||!after.visible||!after.product||after.id!==c.before.id||after.cell!==c.before.cell)throw Error('HISTORY_CAMERA_EXACT:'+JSON.stringify({kind,before:c.before,after,modelExact:p.equal(p.a.snapshot().blocks,target),active:document.activeElement?.outerHTML?.slice(0,400)}));
 const provider=await p.save();await p.frame();const final=p.observe();
 if(!final.visible||!p.stable(after,final))throw Error('HISTORY_SAVE_MOVED:'+JSON.stringify({kind,after,final}));
 return {kind,after,final,provider,modelExact:true};
}
async function compositionStartWitness(){
 const p=window.__cellEdit;await p.place('comfortable',true);const e=document.activeElement;
 p.comp={before:p.observe(),working:p.a.workingRevision,blocks:p.a.snapshot().blocks,original:e.textContent,events:[]};
 for(const type of ['compositionstart','compositionupdate','compositionend','beforeinput','input'])e.addEventListener(type,event=>p.comp.events.push({type,trusted:event.isTrusted,data:event.data??null,composing:event.isComposing??null}));
 return p.comp.before;
}
async function compositionCheck(active,marker){
 const p=window.__cellEdit,c=p.comp;await p.frame();const e=document.activeElement,after=p.observe();
 if(active){
   if(e.dataset.composing!=='true'||!c.events.some(x=>x.type==='compositionstart'&&x.trusted)||p.a.workingRevision!==c.working||!p.equal(c.blocks,p.a.snapshot().blocks))throw Error('COMPOSITION_INTERIM_MUTATION:'+JSON.stringify({after,events:c.events,working:p.a.workingRevision,expected:c.working,composing:e.dataset.composing}));
   return {after,events:c.events,canonicalUnchanged:true};
 }
 const ref=p.a.findBlockRef(c.before.id);
 if(e.dataset.composing==='true'||!after.visible||!after.product||after.id!==c.before.id||e.textContent!==c.original+marker||!ref?.block?.html?.includes(marker)||c.events.filter(x=>x.type==='compositionend').length!==1||!c.events.some(x=>x.type==='compositionstart'&&x.trusted)||!c.events.some(x=>x.type==='input'&&x.trusted&&x.composing)||p.a.workingRevision!==c.working+1)throw Error('COMPOSITION_SETTLE_EXACT:'+JSON.stringify({before:c.before,after,events:c.events,model:ref?.block}));
 const provider=await p.save();await p.frame();const final=p.observe();
 if(!final.visible||!p.stable(after,final))throw Error('COMPOSITION_SAVE_MOVED');
 return {after,final,events:c.events,provider,canonicalCommitCount:p.a.workingRevision-c.working,compositionEndTrusted:c.events.find(x=>x.type==='compositionend').trusted,proofRoute:'CDP_COMPOSITION_EVENT_ONLY',physicalWindowsIME:false};
}
async function preparePassive(){
 const p=window.__cellEdit;await p.place('comfortable',true);
 const before=p.observe(),provider=await p.read(),e=document.activeElement;
 p.passive={before,revision:provider.revisionId||provider.document.revision,working:p.a.workingRevision,original:e.textContent};
 return before;
}
async function passiveDirty(marker){
 const p=window.__cellEdit,c=p.passive;await p.frame();const after=p.observe(),ref=p.a.findBlockRef(c.before.id);
 if(!after.visible||!after.product||after.id!==c.before.id||!ref?.block?.html?.includes(marker)||p.a.workingRevision<=c.working)throw Error('PASSIVE_FIXTURE_NOT_DIRTY');
 const wheel=await (async()=>{const port=p.port(),b=port.getBoundingClientRect(),h=p.header().getBoundingClientRect(),y=Math.min(after.clip.bottom-10,Math.max(h.bottom+14,b.top+120)),x=(Math.max(b.left,after.clip.left)+Math.min(b.right,after.clip.right))/2;if(!port.contains(document.elementFromPoint(x,y)))throw Error('PASSIVE_WHEEL_HIT');return {x,y};})();
 return {after,wheel};
}
async function passiveSave(marker){
 const p=window.__cellEdit,c=p.passive;await p.frame();await p.frame();const scrolled=p.observe();if(scrolled.visible||scrolled.tableTop===c.before.tableTop)throw Error('PASSIVE_MANUAL_NOT_HIDDEN:'+JSON.stringify({before:c.before,scrolled}));
 const provider=await p.save();await p.frame();const final=p.observe();
 if(final.visible||!p.stable(scrolled,final))throw Error('PASSIVE_SAVE_PULLBACK:'+JSON.stringify({scrolled,final}));
 const read=await p.read();if(!read.ok||!p.equal(read.document.blocks,p.a.snapshot().blocks))throw Error('PASSIVE_PROVIDER_EXACT');
 return {scrolled,final,provider,exact:true};
}
async function runCompletionCases({run,call,screenshot,surface,reset}){
 const failures=[];
 const key=async(name,modifiers=0)=>{
   const code=['b','z','y'].includes(name)?'Key'+name.toUpperCase():name,vk={Enter:13,b:66,z:90,y:89}[name];
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:name,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});
   await call('Input.dispatchKeyEvent',{type:'keyUp',key:name,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});
 };
 const cases=[
 ['enter',async()=>{
   await run(completionPrepare,'enter');await key('Enter');const empty=await run(completionEnter);console.log('PASS_CELL_EMPTY_ENTER',JSON.stringify({surface,...empty}));await screenshot('empty-enter');
   await call('Input.insertText',{text:'EMPTY_LINE_ZQ'});console.log('PASS_CELL_EMPTY_NATIVE_INPUT',JSON.stringify({surface,...await run(completionEnterText,'EMPTY_LINE_ZQ')}));await screenshot('empty-typed');
 }],
 ['format-history',async()=>{
   await run(completionPrepare,'format');await key('b',2);console.log('PASS_CELL_FORMAT',JSON.stringify({surface,...await run(completionFormat)}));await screenshot('format');
   await key('z',2);console.log('PASS_CELL_HISTORY',JSON.stringify({surface,...await run(completionHistory,'undo')}));
   await key('y',2);console.log('PASS_CELL_HISTORY',JSON.stringify({surface,...await run(completionHistory,'redo')}));await screenshot('redo');
 }],
 ['composition',async()=>{
   await run(compositionStartWitness);await call('Input.imeSetComposition',{text:'入力',selectionStart:2,selectionEnd:2});console.log('PASS_CELL_CDP_COMPOSITION_INTERIM',JSON.stringify({surface,...await run(compositionCheck,true,'入力')}));
   await call('Input.insertText',{text:'入力'});console.log('PASS_CELL_CDP_COMPOSITION_COMMIT',JSON.stringify({surface,...await run(compositionCheck,false,'入力')}));await screenshot('composition');
 }],
 ['passive',async()=>{
   await run(preparePassive);await call('Input.insertText',{text:'PASSIVE_ZQ'});const dirty=await run(passiveDirty,'PASSIVE_ZQ');await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:dirty.wheel.x,y:dirty.wheel.y,deltaX:0,deltaY:350});
   console.log('PASS_CELL_PASSIVE_SAVE',JSON.stringify({surface,...await run(passiveSave,'PASSIVE_ZQ')}));await screenshot('passive-save');
 }]];
 for(const [kind,fn] of cases){
   if(process.env.CEP_CELL_EDIT_KEYS==='empty-composition'&&!['enter','composition'].includes(kind))continue;
   try{await reset();await fn();console.log('PASS_CELL_COMPLETION_CASE',JSON.stringify({surface,kind}));}
   catch(error){failures.push({kind,error:String(error.message||error)});console.log('FAIL_CELL_COMPLETION_CASE',JSON.stringify({surface,kind,error:String(error.message||error)}));try{await screenshot('fail-'+kind);}catch{}}
 }
 if(failures.length)throw Error('CELL_COMPLETION_REMAINS:'+JSON.stringify(failures.map(f=>({kind:f.kind,error:f.error.slice(0,600)}))));
 console.log('PASS_CELL_COMPLETION_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA,provider:'ISOLATED_OFFICIAL_SQLITE',physicalWindowsIME:false}));
}


async function quickLayerWitness(){
 const p=window.__cellEdit,q=document.querySelector('#quickNotesPane'),note=p.editable(p.bodyId)?.closest('.stickynote'),host=document.querySelector('#stickyNoteHost');
 if(!q||!note||!host||!q.isConnected)throw Error('QUICK_PEER_WINDOW_REQUIRED');
 const z=()=>({quick:Number(getComputedStyle(q).zIndex),sticky:Number(getComputedStyle(host).zIndex)});
 const qbox=q.getBoundingClientRect(),nbox=note.getBoundingClientRect(),overlap={left:Math.max(qbox.left,nbox.left),top:Math.max(qbox.top,nbox.top),right:Math.min(qbox.right,nbox.right),bottom:Math.min(qbox.bottom,nbox.bottom)};
 const search=q.querySelector('[data-quick-search]'),r=search?.getBoundingClientRect(),x=Math.min(r?.right-8,qbox.right-10),y=(r?.top+r?.bottom)/2;
 if(overlap.right<=overlap.left||overlap.bottom<=overlap.top||!search||!Number.isFinite(x)||!Number.isFinite(y)||!q.contains(document.elementFromPoint(x,y)))throw Error('QUICK_PEER_WITNESS_PRECONDITION:'+JSON.stringify({overlap,x,y,quick:qbox.toJSON(),note:nbox.toJSON()}));
 return {overlap,quickPoint:{x,y},focusZ:z(),noteGeometry:nbox.toJSON(),quickGeometry:qbox.toJSON(),revision:p.a.workingRevision,blocks:p.a.snapshot().blocks};
}
async function quickLayerAfterClick(before){
 const p=window.__cellEdit,q=document.querySelector('#quickNotesPane'),host=document.querySelector('#stickyNoteHost'),note=p.editable(p.bodyId)?.closest('.stickynote');
 await p.frame();
 const z={quick:Number(getComputedStyle(q).zIndex),sticky:Number(getComputedStyle(host).zIndex)},focused=q.contains(document.activeElement),sameGeometry=p.equal(note.getBoundingClientRect().toJSON(),before.noteGeometry)&&p.equal(q.getBoundingClientRect().toJSON(),before.quickGeometry);
 if(!focused||z.quick<=z.sticky||!sameGeometry||!p.equal(before.blocks,p.a.snapshot().blocks)||before.revision!==p.a.workingRevision)throw Error('QUICK_REFOCUS_ORDER:'+JSON.stringify({focused,z,sameGeometry,active:document.activeElement?.outerHTML.slice(0,200)}));
 return {focused,z,sameGeometry,contentUnchanged:true,quickOpen:true};
}
async function quickLayerAfterEditFocus(before){
 const p=window.__cellEdit,q=document.querySelector('#quickNotesPane'),host=document.querySelector('#stickyNoteHost'),note=p.editable(p.bodyId)?.closest('.stickynote'),e=p.editable(p.bodyId),s=getSelection();
 e.focus({preventScroll:true});const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT),n=w.nextNode(),r=document.createRange();r.setStart(n,n.length);r.collapse(true);s.removeAllRanges();s.addRange(r);await p.frame();
 const z={quick:Number(getComputedStyle(q).zIndex),sticky:Number(getComputedStyle(host).zIndex)},sameGeometry=p.equal(note.getBoundingClientRect().toJSON(),before.noteGeometry)&&p.equal(q.getBoundingClientRect().toJSON(),before.quickGeometry);
 if(z.sticky<=z.quick||!sameGeometry||!q.isConnected||!p.equal(before.blocks,p.a.snapshot().blocks)||before.revision!==p.a.workingRevision)throw Error('STICKY_REFOCUS_ORDER:'+JSON.stringify({z,sameGeometry,active:document.activeElement?.outerHTML.slice(0,200)}));
 return {z,sameGeometry,contentUnchanged:true,quickOpen:true};
}
async function complexPrepare(){
 const p=window.__cellEdit,port=p.port(),e=p.editable(p.bodyId),s=getSelection();
 if(!e||!port||port.scrollWidth<=port.clientWidth||p.header())throw Error('COMPLEX_FIXTURE_NOT_WIDE_OR_NONFROZEN:'+JSON.stringify({editable:!!e,port:!!port,width:port?.scrollWidth,client:port?.clientWidth,frozen:!!p.header()}));
 e.scrollIntoView({block:'center',inline:'center'});e.focus({preventScroll:true});
 const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT),n=w.nextNode(),r=document.createRange();if(!n)throw Error('COMPLEX_TEXT_MISSING');r.setStart(n,n.length);r.collapse(true);s.removeAllRanges();s.addRange(r);await p.frame();
 const comfortable=p.observe();
 if(!comfortable.visible||!comfortable.product||comfortable.id!==p.bodyId||comfortable.cell!==p.bodyCellId)throw Error('COMPLEX_VISIBLE_PRECONDITION:'+JSON.stringify(comfortable));
 port.scrollLeft=0;await p.frame();const hidden=p.observe();
 if(hidden.visible||hidden.product||hidden.id!==p.bodyId||!hidden.box||!(hidden.box.left<hidden.clip.left||hidden.box.right>hidden.clip.right))throw Error('COMPLEX_HORIZONTAL_PRECONDITION:'+JSON.stringify({comfortable,hidden}));
 const provider=await p.read();p.current={kind:'horizontal-complex',before:hidden,providerRevision:provider.revisionId||provider.document.revision,working:p.a.workingRevision};
 return {comfortable,hidden,tableId:p.tableId,cellId:p.bodyCellId};
}
async function complexCheck(marker){
 const p=window.__cellEdit,old=p.current,immediate=p.observe();await p.frame();
 const after=p.observe(),r=p.a.findBlockRef(p.bodyId),table=p.a.findBlockRef(p.tableId)?.block;
 const port=p.port(),rect=n=>n?.getBoundingClientRect().toJSON(),q=document.querySelector('#quickNotesPane'),host=p.editable(p.bodyId)?.closest('.sticky-note,.note-window,[data-note-id]');
 const geometry={immediate,after,port:{rect:rect(port),clientWidth:port.clientWidth,scrollWidth:port.scrollWidth,scrollLeft:port.scrollLeft,clientHeight:port.clientHeight,scrollHeight:port.scrollHeight,scrollTop:port.scrollTop,direction:getComputedStyle(port).direction},quick:rect(q),host:rect(host),viewport:{width:innerWidth,height:innerHeight}};
 console.log('CELL_COMPLEX_SETTLED_GEOMETRY',JSON.stringify(geometry));
 if(!after.visible||!after.product||after.id!==p.bodyId||after.cell!==p.bodyCellId||!r?.block.html?.includes(marker)||!table?.table?.merges?.length||table.table.freezeHeaders!==false||p.a.workingRevision!==old.working+1)throw Error('COMPLEX_HORIZONTAL_EDIT:'+JSON.stringify({before:old.before,after,geometry,html:r?.block?.html,merge:table?.table?.merges}));
 const cell=p.a.findBlockRef(p.bodyCellId)?.block;
 if(cell?.children[0]?.type!=='toggle'||cell.children[0].children[0].id!==p.bodyId||cell.children[1]?.html!=='Independent sibling content')throw Error('COMPLEX_NESTED_STRUCTURE_CHANGED');
 await p.frame();const settled=p.observe();if(!settled.visible||!p.stable(after,settled))throw Error('COMPLEX_REPAINT_MOVED');
 const provider=await p.save();await p.frame();const final=p.observe();if(!final.visible||!p.stable(settled,final))throw Error('COMPLEX_SAVE_MOVED');
 return {before:old.before,after,settled,final,provider,geometry,nestedExact:true,mergedExact:true};
}
async function noActiveCaret(){
 const p=window.__cellEdit,old=p.observe(),blocks=p.a.snapshot().blocks,rev=p.a.workingRevision,readBefore=await p.read(),port=p.port(),before={top:port.scrollTop,left:port.scrollLeft};
 document.activeElement.blur();getSelection()?.removeAllRanges();p.root().focus({preventScroll:true});
 const result=p.policy.revealEditorCaret(p.root());await p.frame();const after={top:port.scrollTop,left:port.scrollLeft},readAfter=await p.read();
 if(result||before.top!==after.top||before.left!==after.left||p.a.workingRevision!==rev||!p.equal(blocks,p.a.snapshot().blocks)||readBefore.revisionId!==readAfter.revisionId||!p.equal(readBefore.document.blocks,readAfter.document.blocks))throw Error('INACTIVE_CARET_NEGATIVE:'+JSON.stringify({before,after,result,old}));
 return {before,after,noMutation:true,providerUnchanged:true};
}
async function autosavePrepare(){
 const p=window.__cellEdit;
 p.f.preferences.setMany({autosave:true},p.f.workspace.scope||'global');p.f.workspace.applyPreferences();await p.frame();
 await p.place('comfortable',true);const before=p.observe(),provider=await p.read();
 p.auto={before,revision:provider.revisionId||provider.document.revision,working:p.a.workingRevision,documentId:p.a.identity().id,original:document.activeElement.textContent};
 return {before,documentId:p.auto.documentId};
}
async function autosaveDirty(marker){
 const p=window.__cellEdit,c=p.auto;await p.frame();const after=p.observe(),ref=p.a.findBlockRef(c.before.id);
 if(!after.visible||!after.product||after.id!==c.before.id||!ref?.block?.html?.includes(marker)||p.a.workingRevision<=c.working)throw Error('AUTOSAVE_DIRTY_PRECONDITION:'+JSON.stringify({after,ref:ref?.block}));
 const port=p.port(),b=port.getBoundingClientRect(),h=p.header().getBoundingClientRect(),y=Math.min(after.clip.bottom-10,Math.max(h.bottom+14,b.top+120)),x=(Math.max(b.left,after.clip.left)+Math.min(b.right,after.clip.right))/2;
 if(!port.contains(document.elementFromPoint(x,y)))throw Error('AUTOSAVE_WHEEL_HIT');
 return {after,wheel:{x,y}};
}
async function awaitAuto(marker,hiddenRequired){
 const p=window.__cellEdit,c=p.auto;await p.frame();await p.frame();
 const before=p.observe();if(hiddenRequired&&(before.visible||before.tableTop===c.before.tableTop))throw Error('AUTOSAVE_MANUAL_PRECONDITION:'+JSON.stringify({before,original:c.before}));
 const expected=p.a.snapshot().blocks,started=performance.now();let read;
 for(let i=0;i<100&&performance.now()-started<15000;i++){
   read=await p.read();if(read.ok&&p.equal(read.document.blocks,expected)&&(read.revisionId||read.document.revision)!==c.revision)break;
   await new Promise(r=>setTimeout(r,150));
 }
 if(!read?.ok||!p.equal(read.document.blocks,expected)||(read.revisionId||read.document.revision)===c.revision)throw Error('AUTOSAVE_PROVIDER_NOT_COMMITTED:'+JSON.stringify({documentId:c.documentId,elapsed:performance.now()-started,old:c.revision,new:read?.revisionId,ok:read?.ok,expectedMarker:marker}));
 await p.frame();const final=p.observe();
 if(hiddenRequired&&(final.visible||!p.stable(before,final))||!hiddenRequired&&(!final.visible||!final.product))throw Error('AUTOSAVE_CAMERA_CONFLICT:'+JSON.stringify({before,final,hiddenRequired}));
 const ref=p.a.findBlockRef(c.before.id);if(!ref?.block?.html?.includes(marker))throw Error('AUTOSAVE_MARKER_LOST');
 p.auto.revision=read.revisionId||read.document.revision;p.auto.working=p.a.workingRevision;
 return {before,final,providerRevision:p.auto.revision,providerExact:true,documentId:c.documentId,blockId:c.before.id,tableId:p.tableId,blocks:expected,elapsed:performance.now()-started,origin:performance.timeOrigin};
}
async function verifyReopened(record,marker){
 const f=window.CEPFoundation,a=f.structured,{stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 const equal=(x,y)=>stringifyDeepJson(x,{canonical:true})===stringifyDeepJson(y,{canonical:true});
 const read=await f.notesCatalog.client.readDocument(record.documentId),ref=a.findBlockRef(record.blockId);
 if(a.identity().id!==record.documentId||!read.ok||!equal(read.document.blocks,record.blocks)||!equal(a.snapshot().blocks,record.blocks)||!ref?.block?.html?.includes(marker)||performance.timeOrigin===record.origin)throw Error('AUTOSAVE_REOPEN_EXACT:'+JSON.stringify({identity:a.identity(),read:read.ok,model:!!ref,providerEqual:read.ok&&equal(read.document.blocks,record.blocks),workingEqual:equal(a.snapshot().blocks,record.blocks),origin:performance.timeOrigin,old:record.origin}));
 return {documentId:record.documentId,revision:read.revisionId||read.document.revision,exact:true,actualNewBrowserRealm:true,activeBlock:document.activeElement?.closest('[data-structured-block-id]')?.dataset.structuredBlockId||null};
}

async function beginFreshTrace(){
 const p=window.__cellEdit,port=p.port(),trace=[],doc=port.ownerDocument,win=doc.defaultView;
 const sample=(kind,extra={})=>{try{const a=p.observe(),row=doc.activeElement?.closest('tr[data-table-absolute-row]'),b=row?.getBoundingClientRect();trace.push({kind,t:Math.round(performance.now()*10)/10,top:port.scrollTop,outer:a.offsets?.[1]?.top,caret:a.box?.top,caretBottom:a.box?.bottom,visible:a.visible,product:a.product,headerBottom:a.header?.bottom,window:port.dataset.tableWindow,rowTop:b?.top,rowHeight:b?.height,offset:a.offset,id:a.id,epoch:p.policy.viewportIntentEpoch(doc),...extra});if(trace.length>90)trace.shift();}catch(e){trace.push({kind,error:String(e)});}};
 p.trace=trace;sample('fresh-start');
 const stop=new AbortController(),sig=stop.signal;
 for(const name of ['beforeinput','input','keydown','compositionend','wheel'])doc.addEventListener(name,event=>{if(event.target?.closest?.('[data-unified-editor],[data-structured-surface-owner]')){sample('capture-'+name,{trusted:event.isTrusted});if(name==='input'){win.requestAnimationFrame(()=>sample('raf-after-input'));}}},{capture:true,signal:sig});
 port.addEventListener('input',()=>sample('port-input'),{signal:sig});
 port.addEventListener('scroll',()=>sample('port-scroll'),{signal:sig});
 port.addEventListener('structured-table-window-changed',()=>sample('window-changed'),{signal:sig});
 const descriptor=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop'),original=port.scrollTo;
 if(descriptor?.get&&descriptor?.set){
   Object.defineProperty(port,'scrollTop',{configurable:true,get(){return descriptor.get.call(this)},set(value){sample('scrollTop-set-before',{requested:value,caller:Error().stack.split('\n').slice(2,4).join(' | ')});descriptor.set.call(this,value);sample('scrollTop-set-after');}});
 }
 port.scrollTo=function(...args){sample('scrollTo-before',{requested:args,caller:Error().stack.split('\n').slice(2,5).join(' | ')});const result=original.apply(this,args);sample('scrollTo-after');return result;};
 p.stopTrace=()=>{sample('trace-end');stop.abort();delete port.scrollTop;delete port.scrollTo;return trace;};
 return trace;
}
async function endFreshTrace(){return window.__cellEdit.stopTrace?.()||[];}


async function verifyReopenedNote(record,marker,noteId,surface){
 const f=window.CEPFoundation,{stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 if(surface==='quick')await f.notesManager.quick();
 await f.notesCatalog.open(noteId);
 const a=f.noteRuntime.documentAdapter(noteId),equal=(x,y)=>stringifyDeepJson(x,{canonical:true})===stringifyDeepJson(y,{canonical:true}),read=await f.notesCatalog.client.readDocument(record.documentId);
 const root=document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor[data-unified-editor]'),ref=a.findBlockRef(record.blockId);
 if(a.identity().id!==record.documentId||!read.ok||!equal(read.document.blocks,record.blocks)||!equal(a.snapshot().blocks,record.blocks)||!ref?.block?.html?.includes(marker)||!root?.isConnected||performance.timeOrigin===record.origin)throw Error('NOTE_AUTOSAVE_REOPEN_EXACT:'+JSON.stringify({identity:a.identity(),root:!!root,read:read.ok,model:!!ref,providerEqual:read.ok&&equal(read.document.blocks,record.blocks),workingEqual:equal(a.snapshot().blocks,record.blocks),origin:performance.timeOrigin,old:record.origin}));
 return {noteId,documentId:record.documentId,revision:read.revisionId||read.document.revision,exact:true,actualNewBrowserRealm:true,host:surface};
}

async function runEdgeCases({run,call,screenshot,surface,reset,navigate,noteId=null,libraryId=null}){
 const failures=[];
 const cases=[
 ['horizontal-merged-nested',async()=>{
   await reset('complex');const before=await run(complexPrepare);console.log('CELL_COMPLEX_HIDDEN',JSON.stringify({surface,...before}));await screenshot('horizontal-before');
   await call('Input.insertText',{text:'NESTED_HORIZONTAL_ZQ'});console.log('PASS_CELL_COMPLEX_HORIZONTAL',JSON.stringify({surface,...await run(complexCheck,'NESTED_HORIZONTAL_ZQ')}));await screenshot('horizontal-after');
    if(process.env.CEP_CELL_EDIT_KEYS==='quick-overlap'){const visual=await call('Page.captureScreenshot',{format:'jpeg',quality:45,captureBeyondViewport:false});console.log('CELL_QUICK_COMPLEX_JPEG '+visual.data);}
   console.log('PASS_CELL_INACTIVE_NEGATIVE',JSON.stringify({surface,...await run(noActiveCaret)}));
    if(process.env.CEP_CELL_EDIT_KEYS==='quick-overlap'){
      const before=await run(quickLayerWitness),point=before.quickPoint;
      await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});
      await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',buttons:0,clickCount:1});
      console.log('PASS_QUICK_CATALOG_REFOCUS',JSON.stringify({surface,...await run(quickLayerAfterClick,before)}));
      console.log('PASS_QUICK_STICKY_REFOCUS',JSON.stringify({surface,...await run(quickLayerAfterEditFocus,before)}));await screenshot('peer-window-focus');
    }
 }],
 ['autosave-reopen',async()=>{
   await reset('ordinary');await run(autosavePrepare);await call('Input.insertText',{text:'AUTO_FIRST_ZQ'});const dirty=await run(autosaveDirty,'AUTO_FIRST_ZQ');
   await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:dirty.wheel.x,y:dirty.wheel.y,deltaX:0,deltaY:350});
   const a=await run(awaitAuto,'AUTO_FIRST_ZQ',true);console.log('PASS_CELL_AUTOSAVE_MANUAL_HIDDEN',JSON.stringify({surface,...a,blocks:undefined}));await screenshot('autosave-hidden');
   let b;await run(beginFreshTrace);try{await call('Input.insertText',{text:'AUTO_FRESH_ZQ'});b=await run(awaitAuto,'AUTO_FRESH_ZQ',false);}finally{console.log('CELL_FRESH_TRACE',JSON.stringify({surface,trace:await run(endFreshTrace)}));}console.log('PASS_CELL_AUTOSAVE_FRESH_INPUT',JSON.stringify({surface,...b,blocks:undefined}));await screenshot('autosave-fresh');
   if(['resume-trace','notes-final'].includes(process.env.CEP_CELL_EDIT_KEYS)){
     const v=b.final.clip,clip={x:Math.max(0,v.left),y:Math.max(0,v.top),width:Math.max(1,v.right-v.left),height:Math.max(1,v.bottom-v.top),scale:.65};
     const visual=await call('Page.captureScreenshot',{format:'jpeg',quality:45,clip,captureBeyondViewport:false});
     console.log('CELL_FRESH_VISUAL_JPEG '+visual.data);
   }
   if(surface==='library'||surface==='learn'){
     await navigate(surface,b.documentId);console.log('PASS_CELL_AUTOSAVE_REOPEN',JSON.stringify({surface,...await run(verifyReopened,b,'AUTO_FRESH_ZQ')}));
   }else if(noteId&&process.env.CEP_CELL_EDIT_KEYS==='notes-final'){
     await navigate(surface==='manager'?'shell':'library',surface==='manager'?'notes':libraryId);
     console.log('PASS_CELL_NOTE_AUTOSAVE_REOPEN',JSON.stringify({surface,...await run(verifyReopenedNote,b,'AUTO_FRESH_ZQ',noteId,surface)}));
   }
 }]];
 for(const [kind,fn] of cases){if(process.env.CEP_CELL_EDIT_KEYS==='quick-overlap'&&kind!=='horizontal-merged-nested')continue;if((process.env.CEP_CELL_EDIT_KEYS==='resume-trace'||process.env.CEP_CELL_EDIT_KEYS==='notes-final'&&surface==='sticky')&&kind!=='autosave-reopen')continue;try{await fn();console.log('PASS_CELL_EDGE_CASE',JSON.stringify({surface,kind}));}catch(error){failures.push({kind,error:String(error.message||error)});console.log('FAIL_CELL_EDGE_CASE',JSON.stringify({surface,kind,error:String(error.message||error)}));try{await screenshot('fail-'+kind);}catch{}}}
 if(failures.length)throw Error('CELL_EDGE_REMAINS:'+JSON.stringify(failures.map(f=>({kind:f.kind,error:f.error.slice(0,500)}))));
 console.log('PASS_CELL_EDGE_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA,provider:'ISOLATED_OFFICIAL_SQLITE'}));
}

async function startQueueRace(){
 const p=window.__cellEdit;await p.place('comfortable',true);const port=p.port(),before=p.observe(),win=port.ownerDocument.defaultView,doc=port.ownerDocument,box=port.getBoundingClientRect(),header=p.header().getBoundingClientRect();
 const x=(Math.max(box.left,before.clip.left)+Math.min(box.right,before.clip.right))/2,y=Math.min(before.clip.bottom-10,Math.max(header.bottom+20,before.clip.top+120));
 if(!port.contains(doc.elementFromPoint(x,y)))throw Error('QUEUE_RACE_WHEEL_PRECONDITION');
 const original=win.requestAnimationFrame,cancel=win.cancelAnimationFrame,held=new Map(),events=[],abort=new AbortController();let sequence=-1000;
 // Test-only deterministic race gate: hold only the two real Product owners'
 // scheduled callbacks. Browser-native editing and scrolling are unchanged.
 win.requestAnimationFrame=function(callback){
   const stack=Error().stack||'';
   if(/\/foundation\/(?:global\/viewport-intent|structured\/table-row-window)\.js/.test(stack)){
     const id=sequence--;held.set(id,{callback,owner:stack.includes('/foundation/global/viewport-intent.js')?'viewport-intent':'table-row-window'});return id;
   }
   return original.call(win,callback);
 };
 win.cancelAnimationFrame=function(id){if(held.delete(id))return;return cancel.call(win,id);};
 for(const type of ['beforeinput','input','wheel'])doc.addEventListener(type,event=>events.push({type,trusted:event.isTrusted,epoch:p.policy.viewportIntentEpoch(doc)}),{capture:true,signal:abort.signal});
 const release=()=>{win.requestAnimationFrame=original;win.cancelAnimationFrame=cancel;abort.abort();const callbacks=[...held.values()];held.clear();for(const {callback} of callbacks)original.call(win,callback);return callbacks.map(x=>x.owner);};
 p.race={before,events,held,release,working:p.a.workingRevision,epoch:p.policy.viewportIntentEpoch(doc),old:p.a.snapshot().blocks};
 return {before,point:{x,y},epoch:p.race.epoch};
}
async function queueRaceEdited(marker){
 const p=window.__cellEdit,r=p.race;
 if(!r.events.some(e=>e.type==='input'&&e.trusted)||!p.a.findBlockRef(r.before.id)?.block.html?.includes(marker)||p.a.workingRevision!==r.working+1||!Array.from(r.held.values()).some(x=>x.owner==='viewport-intent')||!Array.from(r.held.values()).some(x=>x.owner==='table-row-window'))throw Error('QUEUE_RACE_EDIT_NOT_HELD:'+JSON.stringify({events:r.events,held:[...r.held.values()].map(x=>x.owner),revision:p.a.workingRevision}));
 r.edited=p.observe();r.editEpoch=p.policy.viewportIntentEpoch(document);r.editedRevision=p.a.workingRevision;r.editedBlocks=p.a.snapshot().blocks;
 return {edited:r.edited,editEpoch:r.editEpoch,held:[...r.held.values()].map(x=>x.owner)};
}
async function releaseQueueRace(){
 const p=window.__cellEdit,r=p.race;await p.frame();await p.frame();
 const manual=p.observe(),epoch=p.policy.viewportIntentEpoch(document),wheel=r.events.find(e=>e.type==='wheel'&&e.trusted&&e.epoch>r.editEpoch);
 if(!wheel||epoch<=r.editEpoch||manual.visible||manual.tableTop<r.edited.tableTop+70){r.release();throw Error('QUEUE_RACE_MANUAL_PRECONDITION:'+JSON.stringify({manual,edited:r.edited,events:r.events,epoch,editEpoch:r.editEpoch}));}
 const held=r.release();await p.frame();await p.frame();const final=p.observe();
 if(final.visible||final.product||!p.stable(manual,final)||final.id!==r.before.id||final.offset!==manual.offset||p.a.workingRevision!==r.editedRevision||!p.equal(r.editedBlocks,p.a.snapshot().blocks))throw Error('STALE_QUEUED_CAMERA_AFTER_TRUSTED_WHEEL:'+JSON.stringify({manual,final,held,events:r.events,epoch,editEpoch:r.editEpoch}));
 p.current={kind:'fresh-after-cancelled-queued-edit',before:final,working:p.a.workingRevision};
 return {manual,final,held,events:r.events,epoch,editEpoch:r.editEpoch,contentUnchangedByCamera:true};
}
async function abortQueueRace(){const r=window.__cellEdit?.race;if(r?.held?.size)r.release();}
async function runQueueRace({run,call,screenshot,surface}){
 const start=await run(startQueueRace);
 try{
   await call('Input.insertText',{text:' QUEUED_ZQ'});
   const edited=await run(queueRaceEdited,'QUEUED_ZQ');console.log('QUEUE_RACE_REAL_EDIT',JSON.stringify({surface,...edited}));
   await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:start.point.x,y:start.point.y,deltaX:0,deltaY:350});
   const released=await run(releaseQueueRace);console.log('PASS_CELL_QUEUED_REVEAL_CANCELLED',JSON.stringify({surface,...released}));await screenshot('queued-wheel');
   await call('Input.insertText',{text:' FRESH_AFTER_QUEUE_ZQ'});const fresh=await run(editCheck,'FRESH_AFTER_QUEUE_ZQ',false,true);
   console.log('PASS_CELL_QUEUED_FRESH_EDIT',JSON.stringify({surface,...fresh}));await screenshot('queued-fresh');
 }finally{await run(abortQueueRace);}
}


async function chooserGap(parentId,index,diagnoseOverlap=false){
 const p=window.__cellEdit,root=p.root(),a=p.a;
 const {revealStructuredTablePath}=await import('/foundation/structured/table-row-window.js');
 const parent=a.findBlockRef(parentId)?.block;if(!parent||index<0||index>parent.children.length)throw Error('CHOOSER_PARENT');
 const selector='button[data-structured-insertion-trigger][data-structured-parent-id="'+CSS.escape(parentId)+'"][data-structured-index="'+index+'"]';
 const find=()=>root.querySelector(selector);
 const point=element=>{const b=element.getBoundingClientRect();return {x:(b.left+b.right)/2,y:(b.top+b.bottom)/2,rect:b.toJSON()};};
 let gap=find(),pt,hit,trace=[];
 // Only fixture positioning, never the Product caret reveal under test.
 // Resolve again after each actual row/column-window paint; focus pins the
 // same gap row and gives the intended note window its native focus layer.
 for(let attempt=0;attempt<8;attempt++){
   gap=find();
   if(!gap){revealStructuredTablePath(root,a.structurePath(parentId));await p.frame();gap=find();}
   if(!gap)throw Error('CHOOSER_GAP_NOT_MOUNTED:'+selector);
   gap.focus({preventScroll:true});
   if(attempt===0)gap.scrollIntoView({block:'center',inline:'center'});
   await p.frame();gap=find();if(!gap)continue;
   pt=point(gap);hit=document.elementFromPoint(pt.x,pt.y);
   if(gap.contains(hit))break;
   let left=0,top=0,right=innerWidth,bottom=innerHeight;
   const owners=[];
   for(let n=gap.parentElement;n;n=n.parentElement){
     const st=getComputedStyle(n),r=n.getBoundingClientRect(),sx=r.width/(n.offsetWidth||r.width||1),sy=r.height/(n.offsetHeight||r.height||1);
     if(/auto|scroll|overlay|hidden|clip/.test(st.overflowX)){left=Math.max(left,r.left+n.clientLeft*sx);right=Math.min(right,r.left+(n.clientLeft+n.clientWidth)*sx);}
     if(/auto|scroll|overlay|hidden|clip/.test(st.overflowY)){top=Math.max(top,r.top+n.clientTop*sy);bottom=Math.min(bottom,r.top+(n.clientTop+n.clientHeight)*sy);}
     if(/auto|scroll|overlay/.test(st.overflowX+' '+st.overflowY))owners.push({n,sx,sy});
   }
   const h=p.header()?.getBoundingClientRect();
   if(h&&h.right>pt.x&&h.left<pt.x&&h.bottom>top&&h.top<=top+2)top=Math.max(top,h.bottom);
   trace.push({attempt,pt,clip:{left,top,right,bottom},hit:hit?.outerHTML.slice(0,180),owners:owners.map(o=>({cls:String(o.n.className),top:o.n.scrollTop,left:o.n.scrollLeft}))});
   // Recompute inner/outer attainable scroll coordinates each frame, rather
   // than retaining a stale element or targeting a fixed bottom offset.
   if(bottom<=top||right<=left){gap.scrollIntoView({block:'center',inline:'center'});continue;}
   const wantX=(left+right)/2,wantY=(top+bottom)/2;
   let dx=pt.x-wantX,dy=pt.y-wantY;
   for(const {n,sx,sy} of owners){
     if(Math.abs(dx)>2&&n.scrollWidth>n.clientWidth&&sx>0){const old=n.scrollLeft;n.scrollLeft+=dx/sx;dx-=(n.scrollLeft-old)*sx;}
     if(Math.abs(dy)>2&&n.scrollHeight>n.clientHeight&&sy>0){const old=n.scrollTop;n.scrollTop+=dy/sy;dy-=(n.scrollTop-old)*sy;}
   }
   await p.frame();
 }
 gap=find();pt=gap&&point(gap);hit=pt&&document.elementFromPoint(pt.x,pt.y);
 if(!gap)throw Error('CHOOSER_GAP_UNMOUNTED_AFTER_POSITION');
 let overlap=null;
 if(!gap.contains(hit)){
   const identity=e=>{const b=e?.closest?.('[data-structured-insertion-trigger]');return b?{parent:b.dataset.structuredParentId,index:b.dataset.structuredIndex,key:b.dataset.structuredGapKey,rect:b.getBoundingClientRect().toJSON(),cell:b.closest('[data-table-cell]')?.dataset.tableCell,section:b.closest('[data-table-cell-scope]')?.dataset.tableCellScope}:null;};
   const samples=[];for(const fy of [.12,.35,.5,.65,.88])for(const fx of [.12,.35,.5,.65,.88]){
     const x=pt.rect.left+pt.rect.width*fx,y=pt.rect.top+pt.rect.height*fy,h=document.elementFromPoint(x,y);samples.push({x,y,owned:gap.contains(h),hit:identity(h)});
   }
   overlap={expected:identity(gap),actual:identity(hit),samples,clip:trace.at(-1)?.clip};
   const usable=samples.find(s=>s.owned);
   if(usable){pt={...pt,x:usable.x,y:usable.y};hit=document.elementFromPoint(pt.x,pt.y);}
   else if(!diagnoseOverlap)throw Error('CHOOSER_GAP_HIT:'+JSON.stringify({pt,overlap,cell:parentId,index,trace:trace.slice(-1)}));
 }
 const keyboardOnly=!gap.contains(hit);
 if(keyboardOnly&&document.activeElement!==gap)throw Error('OVERLAPPED_GAP_FOCUS_LOST');
 p.chooser={parentId,index,blocks:a.snapshot().blocks,children:parent.children.map(b=>b.id),revision:a.workingRevision,documentId:a.identity().id,point:pt};
 return {point:pt,parentId,index,children:p.chooser.children,overlap,keyboardOnly};
}
async function chooserOption(type){
 const p=window.__cellEdit,palette=document.querySelector('#insertionPalette'),grid=document.querySelector('#insertGrid');
 await p.frame();
 if(palette?.hidden||palette?.dataset.canonicalInsertionBinding!=='StructuredInsertionTargetOwner')throw Error('CHOOSER_NOT_CANONICAL:'+JSON.stringify({hidden:palette?.hidden,binding:palette?.dataset.canonicalInsertionBinding,active:document.activeElement?.outerHTML.slice(0,180)}));
 const button=grid.querySelector('[data-canonical-insert-type="'+type+'"]');
 const offered=[...grid.querySelectorAll('[data-canonical-insert-type]')].map(e=>e.dataset.canonicalInsertType);
 if(!button)return {available:false,offered};
 button.scrollIntoView({block:'nearest',inline:'nearest'});await p.frame();
 const b=button.getBoundingClientRect(),x=(b.left+b.right)/2,y=(b.top+b.bottom)/2,hit=document.elementFromPoint(x,y);
 if(!button.contains(hit))throw Error('CHOOSER_OPTION_HIT:'+JSON.stringify({type,x,y,hit:hit?.outerHTML.slice(0,240)}));
 return {available:true,offered,x,y};
}
async function chooserCheck(type,persist=true){
 const p=window.__cellEdit,c=p.chooser,started=performance.now();let parent,newBlock;
 do{parent=p.a.findBlockRef(c.parentId)?.block;newBlock=parent?.children[c.index];if(newBlock&&!c.children.includes(newBlock.id)&&p.a.workingRevision>c.revision)break;await new Promise(r=>setTimeout(r,20));}while(performance.now()-started<(type==='image'?15000:4000));
 if(!newBlock||newBlock.type!==type||parent.children.length!==c.children.length+1||!p.equal(parent.children.filter(b=>b.id!==newBlock.id).map(b=>b.id),c.children)||p.a.workingRevision!==c.revision+1||p.a.identity().id!==c.documentId)throw Error('CHOOSER_INSERT_MODEL:'+JSON.stringify({type,parentId:c.parentId,index:c.index,newBlock,old:c.children,new:parent?.children.map(b=>b.id),revision:p.a.workingRevision,oldRevision:c.revision}));
 const beforeModel=JSON.parse(JSON.stringify(c.blocks)),walk=items=>{for(const b of items){if(b.id===c.parentId)return b;const result=walk(b.children||[]);if(result)return result;}return null;};
 walk(beforeModel).children.splice(c.index,0,newBlock);
 if(!p.equal(beforeModel,p.a.snapshot().blocks))throw Error('CHOOSER_UNRELATED_CONTENT_CHANGED');
 if(type==='image'){const deadline=performance.now()+10000;while(performance.now()<deadline){const image=p.find(newBlock.id)?.querySelector('img');if(image?.complete&&image.naturalWidth)break;await new Promise(r=>setTimeout(r,50));}}
 await p.frame();await p.frame();const row=p.find(newBlock.id),editable=p.editable(newBlock.id),obs=p.observe(),active=document.activeElement;
 const ownPort=row?.closest('.structured-table-viewport'),leading=()=>{
   if(!row)return null;
   const target=(type==='image'?row.querySelector('.structured-image-frame'):row.querySelector(':scope > .structured-block-main'))||row,b=target.getBoundingClientRect();
   let top=0,left=0,right=innerWidth,bottom=innerHeight;
   for(let n=target;n;n=n.parentElement){let st=getComputedStyle(n),r=n.getBoundingClientRect(),sx=r.width/(n.offsetWidth||r.width||1),sy=r.height/(n.offsetHeight||r.height||1);if(/auto|scroll|overlay|hidden|clip/.test(st.overflowX)){left=Math.max(left,r.left+n.clientLeft*sx);right=Math.min(right,r.left+(n.clientLeft+n.clientWidth)*sx);}if(/auto|scroll|overlay|hidden|clip/.test(st.overflowY)){top=Math.max(top,r.top+n.clientTop*sy);bottom=Math.min(bottom,r.top+(n.clientTop+n.clientHeight)*sy);}}
   const x=(Math.max(left,b.left)+Math.min(right,b.right))/2,y=b.top+Math.min(12,b.height/2),hit=document.elementFromPoint(x,y);
   return {rect:b.toJSON(),clip:{left,top,right,bottom},hit:hit?.outerHTML.slice(0,150),visible:b.top>=top-1&&y<bottom&&x>=left&&x<right&&row.contains(hit)};
 };
 const lead=leading(),details={id:newBlock.id,type,parentId:c.parentId,index:c.index,cell:p.bodyCellId,caret:obs,leading:lead,editable:!!editable,active:active?.outerHTML.slice(0,200),portTop:ownPort?.scrollTop};
 if(!row||editable&&(!obs.visible||!obs.product||obs.id!==newBlock.id||!obs.collapsed||active!==editable)||!editable&&!lead?.visible)throw Error('CHOOSER_INSERT_CAMERA:'+JSON.stringify(details));
 const provider=persist?await p.save():null;await p.frame();const settled=p.observe(),finalLead=leading();
 if(editable&&(!settled.visible||settled.id!==newBlock.id||!p.stable(obs,settled))||!editable&&!finalLead?.visible)throw Error('CHOOSER_INSERT_SAVE_CAMERA:'+JSON.stringify({details,settled,finalLead}));
 p.lastChooser=newBlock;
 return {...details,provider,settled,finalLead};
}
async function chooserParent(){const p=window.__cellEdit;return {id:p.bodyCellId,count:p.a.findBlockRef(p.bodyCellId).block.children.length};}
async function chooserTyped(marker){
 const p=window.__cellEdit,id=p.lastChooser.id,ref=p.a.findBlockRef(id),o=p.observe();
 if(!o.visible||o.id!==id||!JSON.stringify(ref.block).includes(marker))throw Error('CHOOSER_NATIVE_EDIT:'+JSON.stringify({o,id}));
 return {id,provider:await p.save(),visible:true};
}
async function runInspectorChooser({run,call,screenshot,surface}){
 const click=async point=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',buttons:0,clickCount:1});};
 const failures=[];
 for(const type of ['paragraph','toggle','code','table']){
   try{
     const parent=await run(chooserParent),gap=await run(chooserGap,parent.id,parent.count);
     await click(gap.point);const option=await run(chooserOption,type);
     if(!option.available){console.log('CHOOSER_TYPE_NOT_OFFERED',JSON.stringify({surface,type,offered:option.offered}));await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});continue;}
     await click(option);const result=await run(chooserCheck,type);console.log('PASS_INSPECTOR_CELL_INSERT',JSON.stringify({surface,...result}));await screenshot('inspector-'+type);
     if(type==='paragraph'){await call('Input.insertText',{text:'CHOOSER_NATIVE_ZQ'});console.log('PASS_INSPECTOR_CELL_NATIVE_EDIT',JSON.stringify({surface,...await run(chooserTyped,'CHOOSER_NATIVE_ZQ')}));}
   }catch(error){failures.push({type,error:String(error.message||error)});console.log('FAIL_INSPECTOR_CELL_INSERT',JSON.stringify({surface,type,error:String(error.message||error)}));try{await screenshot('inspector-fail-'+type);}catch{}}
 }
 if(failures.length)throw Error('INSPECTOR_CELL_REMAINS:'+JSON.stringify(failures.map(f=>({type:f.type,error:f.error.slice(0,300)}))));
 console.log('PASS_INSPECTOR_CELL_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA,actualChooser:true,originalWindows:false}));
}


async function chooserGapFocus(parentId,index){
 const p=window.__cellEdit,button=p.root().querySelector('button[data-structured-insertion-trigger][data-structured-parent-id="'+CSS.escape(parentId)+'"][data-structured-index="'+index+'"]');button.focus({preventScroll:true});return document.activeElement===button;
}
async function chooserOptionFocus(type){
 const button=document.querySelector('#insertGrid [data-canonical-insert-type="'+type+'"]');button.focus({preventScroll:true});return document.activeElement===button;
}
async function chooserCustomFields(){
 const palette=document.querySelector('#insertionPalette'),rows=palette.querySelector('[data-table-size=rows]'),columns=palette.querySelector('[data-table-size=columns]'),button=palette.querySelector('[data-canonical-insert-type=table]');
 if(!rows||!columns||!button||palette.hidden)throw Error('CUSTOM_TABLE_FIELDS');
 const point=e=>{e.scrollIntoView({block:'nearest',inline:'nearest'});const b=e.getBoundingClientRect();return {x:(b.left+b.right)/2,y:(b.top+b.bottom)/2};};
 return {rows:point(rows),columns:point(columns),button:point(button)};
}
async function chooserLast(){return window.__cellEdit.lastChooser;}
async function chooserParentCount(id){return window.__cellEdit.a.findBlockRef(id).block.children.length;}
async function chooserTableWitness(rows,columns){
 const p=window.__cellEdit,b=p.lastChooser,o=p.observe(),first=b.children[0]?.children[0]?.id,ref=p.a.findBlockRef(b.id)?.block;
 if(ref?.table.rows.length!==rows||ref?.table.columns.length!==columns||o.id!==first||!o.visible||!o.product)throw Error('CUSTOM_TABLE_NATIVE_FIRST:'+JSON.stringify({id:b.id,first,o,rows:ref?.table.rows.length,columns:ref?.table.columns.length}));
 return {id:b.id,first,o,rows,columns};
}
async function startChooserRace(){
 const p=window.__cellEdit,c=p.chooser,win=window,original=win.requestAnimationFrame,cancel=win.cancelAnimationFrame,held=new Map(),events=[],abort=new AbortController();let seq=-3000;
 win.requestAnimationFrame=function(callback){const stack=Error().stack||'';if(callback.name==='settle'&&stack.includes('/foundation/structured/unified-editor.js')){const id=seq--;held.set(id,callback);return id;}return original.call(win,callback);};
 win.cancelAnimationFrame=function(id){if(held.delete(id))return;return cancel.call(win,id);};
 for(const type of ['pointerdown','wheel'])document.addEventListener(type,e=>events.push({type,trusted:e.isTrusted,epoch:p.policy.viewportIntentEpoch(document)}),{capture:true,signal:abort.signal});
 p.chooserRace={held,events,release:()=>{win.requestAnimationFrame=original;win.cancelAnimationFrame=cancel;abort.abort();const a=[...held.values()];held.clear();for(const callback of a)original.call(win,callback);return a.length;}};
 return true;
}
async function chooserRaceWheelPoint(){
 const p=window.__cellEdit,c=p.chooser,r=p.chooserRace;await p.frame();
 const parent=p.a.findBlockRef(c.parentId).block,b=parent.children[c.index];if(!b||c.children.includes(b.id)||b.type!=='paragraph'||r.held.size!==1||p.a.workingRevision!==c.revision+1)throw Error('CHOOSER_RACE_COMMIT_NOT_HELD:'+JSON.stringify({held:r.held.size,id:b?.id,revision:p.a.workingRevision}));
 const port=p.port(),brect=port.getBoundingClientRect(),h=p.header().getBoundingClientRect(),outer=p.root().closest('.docscroll,.notebody')?.getBoundingClientRect(),x=(Math.max(brect.left,outer?.left||0)+Math.min(brect.right,outer?.right||innerWidth))/2,y=Math.min(brect.bottom-12,outer?.bottom-12||innerHeight-12,Math.max(brect.top+120,h.bottom+18));
 let point={x,y};
 if(!port.contains(document.elementFromPoint(x,y))){
   let found=null;for(const fy of [.15,.35,.55,.75,.9])for(const fx of [.08,.2,.4,.6,.8,.95]){
     const px=brect.left+brect.width*fx,py=brect.top+brect.height*fy;
     if(px>0&&px<innerWidth&&py>0&&py<innerHeight&&port.contains(document.elementFromPoint(px,py))){found={x:px,y:py};break;}
   }
   if(found)point=found;
   else {const q=document.querySelector('#quickNotesPane'),search=q?.querySelector('[data-quick-search]'),r=search?.getBoundingClientRect();if(!r||!search.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2)))throw Error('CHOOSER_RACE_WHEEL_POINT');point={x:(r.left+r.right)/2,y:(r.top+r.bottom)/2,quickPointer:true};}
 }
 r.committed={id:b.id,revision:p.a.workingRevision,blocks:p.a.snapshot().blocks,epoch:p.policy.viewportIntentEpoch(document),top:port.scrollTop};
 return {...point,held:r.held.size,epoch:r.committed.epoch,top:r.committed.top};
}
async function releaseChooserRace(){
 const p=window.__cellEdit,r=p.chooserRace,c=r.committed,port=p.port();await p.frame();await p.frame();
 const snapshot=()=>({table:p.port()?.scrollTop,outer:p.root().closest('.docscroll,.notebody')?.scrollTop,active:document.activeElement,revision:p.a.workingRevision});
 const before=snapshot(),epoch=p.policy.viewportIntentEpoch(document),pointer=r.events.some(e=>e.type==='pointerdown'&&e.trusted&&e.epoch>c.epoch);
 if(!pointer&&(!r.events.some(e=>e.type==='wheel'&&e.trusted&&e.epoch>c.epoch)||Math.abs(before.table-c.top)<60)){r.release();throw Error('CHOOSER_RACE_WHEEL_NOT_ESTABLISHED:'+JSON.stringify({events:r.events,epoch,before:before.table,original:c.top}));}
 const held=r.release();await p.frame();await p.frame();const after=snapshot();
 if(Math.abs(after.table-before.table)>2||Math.abs((after.outer||0)-(before.outer||0))>2||after.active!==before.active||after.revision!==c.revision||!p.equal(c.blocks,p.a.snapshot().blocks))throw Error('STALE_CHOOSER_CAMERA:'+JSON.stringify({before:{table:before.table,outer:before.outer},after:{table:after.table,outer:after.outer},held,epoch,old:c.epoch,events:r.events}));
 const provider=await p.save();return {before:before.table,after:after.table,held,epoch,oldEpoch:c.epoch,events:r.events,provider,unchanged:true};
}
async function stopChooserRace(){const r=window.__cellEdit?.chooserRace;if(r?.held?.size)r.release();}
async function startChooserKeyTrace(){
 const p=window.__cellEdit,events=[],abort=new AbortController();
 for(const type of ['keydown','keypress','keyup','click'])document.addEventListener(type,e=>{events.push({type,key:e.key,trusted:e.isTrusted,defaultPrevented:e.defaultPrevented,target:e.target?.outerHTML.slice(0,240),active:document.activeElement?.outerHTML.slice(0,200)});queueMicrotask(()=>events.push({type:type+'-after',prevented:e.defaultPrevented}));},{capture:true,signal:abort.signal});
 p.keyTrace={events,abort};return true;
}
async function finishChooserKeyTrace(){const p=window.__cellEdit;await p.frame();p.keyTrace.abort.abort();return p.keyTrace.events;}

async function runInspectorExtended({run,call,screenshot,surface,reset}){
 const click=async point=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',buttons:0,clickCount:1});};
 const key=async(k,modifiers=0)=>{const vk={Enter:13,a:65,Escape:27}[k],code=k==='a'?'KeyA':k;await call('Input.dispatchKeyEvent',{type:'keyDown',key:k,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers,...(k==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});await call('Input.dispatchKeyEvent',{type:'keyUp',key:k,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});};
 const choose=async(parent,index,type,keyboard=false)=>{const gap=await run(chooserGap,parent,index);if(keyboard){if(!await run(chooserGapFocus,parent,index))throw Error('KEYBOARD_GAP_FOCUS');await key('Enter');}else await click(gap.point);const option=await run(chooserOption,type);if(!option.available)throw Error('EXPECTED_CHOOSER_TYPE:'+type);if(keyboard){if(!await run(chooserOptionFocus,type))throw Error('KEYBOARD_OPTION_FOCUS');await run(startChooserKeyTrace);await key('Enter');console.log('INSPECTOR_KEY_EVENTS',JSON.stringify({surface,events:await run(finishChooserKeyTrace)}));}else await click(option);};
 const cases=[
 ['nested-pointer',async()=>{
   await reset();const parent=await run(chooserParent);await choose(parent.id,parent.count,'toggle');await run(chooserCheck,'toggle');const t=await run(chooserLast),count=await run(chooserParentCount,t.id);
   await choose(t.id,count,'paragraph');const result=await run(chooserCheck,'paragraph');console.log('PASS_INSPECTOR_NESTED_POINTER',JSON.stringify({surface,...result}));await screenshot('inspector-nested-pointer');
   await call('Input.insertText',{text:'NESTED_POINTER_ZQ'});console.log('PASS_INSPECTOR_NESTED_NATIVE',JSON.stringify({surface,...await run(chooserTyped,'NESTED_POINTER_ZQ')}));
 }],
 ['nested-keyboard',async()=>{
   await reset();const parent=await run(chooserParent);await choose(parent.id,parent.count,'toggle');await run(chooserCheck,'toggle');const t=await run(chooserLast),count=await run(chooserParentCount,t.id);
   await choose(t.id,count,'paragraph',true);const result=await run(chooserCheck,'paragraph');console.log('PASS_INSPECTOR_NESTED_KEYBOARD',JSON.stringify({surface,...result}));await screenshot('inspector-nested-keyboard');
   await call('Input.insertText',{text:'NESTED_INSPECTOR_ZQ'});console.log('PASS_INSPECTOR_NESTED_NATIVE',JSON.stringify({surface,...await run(chooserTyped,'NESTED_INSPECTOR_ZQ')}));
 }],
 ['custom-table',async()=>{
   await reset();const parent=await run(chooserParent);await choose(parent.id,parent.count,'table-size');let fields=await run(chooserCustomFields);
   await click(fields.rows);await key('a',2);await call('Input.insertText',{text:'12'});
   fields=await run(chooserCustomFields);await click(fields.columns);await key('a',2);await call('Input.insertText',{text:'3'});
   fields=await run(chooserCustomFields);await click(fields.button);
   const result=await run(chooserCheck,'table'),witness=await run(chooserTableWitness,12,3);console.log('PASS_INSPECTOR_CUSTOM_TABLE',JSON.stringify({surface,...result,witness}));await screenshot('inspector-custom-table');
   const v=result.leading.clip,clip={x:Math.max(0,v.left),y:Math.max(0,v.top),width:Math.max(1,v.right-v.left),height:Math.max(1,v.bottom-v.top),scale:.55};
   const visual=await call('Page.captureScreenshot',{format:'jpeg',quality:43,clip,captureBeyondViewport:false});console.log('INSPECTOR_VISUAL_JPEG '+visual.data);
 }],
 ['cancelled-camera',async()=>{
   await reset();const parent=await run(chooserParent),gap=await run(chooserGap,parent.id,parent.count);await click(gap.point);const option=await run(chooserOption,'paragraph');
   await run(startChooserRace);
   try{await click(option);const wheel=await run(chooserRaceWheelPoint);if(wheel.quickPointer)await click(wheel);else await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:wheel.x,y:wheel.y,deltaX:0,deltaY:350});const result=await run(releaseChooserRace);console.log('PASS_INSPECTOR_MANUAL_CANCEL',JSON.stringify({surface,...result}));await screenshot('inspector-cancelled-camera');}
   finally{await run(stopChooserRace);}
 }]];
 const failures=[];for(const [kind,fn] of cases){if(process.env.CEP_CELL_EDIT_KEYS==='inspector-remaining'&&(kind==='custom-table'||kind==='cancelled-camera'&&surface!=='quick'))continue;try{await fn();}catch(error){failures.push({kind,error:String(error.message||error)});console.log('FAIL_INSPECTOR_EXTENDED',JSON.stringify({surface,kind,error:String(error.message||error)}));try{await screenshot('inspector-fail-'+kind);}catch{}}}
 if(failures.length)throw Error('INSPECTOR_EXTENDED_REMAINS:'+JSON.stringify(failures.map(f=>({kind:f.kind,error:f.error.slice(0,300)}))));
 console.log('PASS_INSPECTOR_EXTENDED_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA}));
}


async function prepareResidualSlash(kind){
 const p=window.__cellEdit,a=p.a;
 const {revealStructuredTablePath}=await import('/foundation/structured/table-row-window.js');
 const {inlinePoint,inlineText}=await import('/foundation/structured/inline-position.js');
 revealStructuredTablePath(p.root(),a.structurePath(p.bodyId));await p.frame();
 const e=p.editable(p.bodyId);
 if(!e)throw Error('SLASH_FIXTURE_EDITABLE_MISSING');
 e.focus({preventScroll:true});
 const text=inlineText(e),offset=kind==='empty'?0:text.lastIndexOf('AFTER_SPLIT_ZQ');
 if(offset<0||kind==='empty'&&text.length!==0||kind==='split'&&text[offset-1]!==' ')throw Error('SLASH_FIXTURE_OFFSET');
 const point=inlinePoint(e,offset),r=document.createRange();r.setStart(point.node,point.offset);r.collapse(true);getSelection().removeAllRanges();getSelection().addRange(r);
 p.policy.revealEditorCaret(p.root());await p.frame();
 const before=p.observe();if(!before.visible||before.id!==p.bodyId)throw Error('SLASH_FIXTURE_CAMERA:'+JSON.stringify(before));
 const parent=a.findBlockRef(p.bodyCellId).block;
 p.slash={kind,old:JSON.parse(JSON.stringify(a.snapshot().blocks)),revision:a.workingRevision,oldId:p.bodyId,parent:p.bodyCellId,index:parent.children.findIndex(x=>x.id===p.bodyId),beforeText:text.slice(0,offset),afterText:text.slice(offset)};
 return {before,kind,offset};
}
async function checkResidualSlash(type){
 const p=window.__cellEdit,a=p.a,c=p.slash;
 const parent=()=>a.findBlockRef(c.parent).block;
 const deadline=performance.now()+3000;while(a.workingRevision===c.revision&&performance.now()<deadline)await new Promise(r=>setTimeout(r,20));
 const blocks=parent().children,inserted=blocks[c.index+(c.kind==='split'?1:0)];
 if(!inserted||inserted.type!==type||a.workingRevision!==c.revision+1)throw Error('SLASH_MODEL:'+JSON.stringify({kind:c.kind,type,blocks:blocks.map(b=>({id:b.id,type:b.type})),old:c.revision,new:a.workingRevision}));
 const expected=JSON.parse(JSON.stringify(c.old)),walk=(nodes)=>{for(const b of nodes){if(b.id===c.parent)return b;const found=walk(b.children||[]);if(found)return found;}return null;},prior=walk(expected);
 const textOf=b=>{const el=document.createElement('div');el.innerHTML=b.html||'';return el.textContent;};
 if(c.kind==='empty'){
   if(inserted.id!==c.oldId||prior.children.length!==blocks.length)throw Error('SLASH_REPLACE_IDENTITY');
   prior.children.splice(c.index,1,inserted);
 }else{
   const first=blocks[c.index],tail=blocks[c.index+2];
   if(first.id!==c.oldId||inserted.id===first.id||!tail||tail.id===first.id||tail.id===inserted.id||textOf(first)!==c.beforeText||textOf(tail)!==c.afterText||blocks.length!==prior.children.length+2)throw Error('SLASH_SPLIT_CONTENT:'+JSON.stringify({first,tail,expectedBefore:c.beforeText,expectedAfter:c.afterText}));
   prior.children.splice(c.index,1,first,inserted,tail);
 }
 if(!p.equal(expected,a.snapshot().blocks))throw Error('SLASH_OTHER_CONTENT_CHANGED');
 await p.frame();await p.frame();const before=p.observe(),row=p.find(inserted.id);
 if(!row||before.id!==inserted.id||!before.visible||!before.product||!before.collapsed)throw Error('SLASH_CAMERA:'+JSON.stringify({kind:c.kind,id:inserted.id,obs:before}));
 const provider=await p.save();await p.frame();const after=p.observe();
 if(!after.visible||after.id!==inserted.id||!p.stable(before,after))throw Error('SLASH_POST_SAVE_CAMERA:'+JSON.stringify({before,after}));
 p.lastChooser=inserted;return {kind:c.kind,id:inserted.id,type,before,after,provider};
}
async function residualChooserSave(){
 const p=window.__cellEdit,before=p.observe(),provider=await p.save();await p.frame();const after=p.observe();if(!before.visible||!after.visible||after.id!==before.id||!p.stable(before,after))throw Error('RESIDUAL_BATCH_SAVE:'+JSON.stringify({before,after}));return {before,after,provider};
}

function createTallImageFile(){
 const width=360,height=1440,raw=Buffer.alloc((width*3+1)*height);
 for(let y=0;y<height;y++){let o=y*(width*3+1);for(let x=0;x<width;x++){raw[o+1+x*3]=y<40?245:30;raw[o+2+x*3]=y<40?180:80;raw[o+3+x*3]=y<40?20:125;}}
 const crc=b=>{let n=0xffffffff;for(const value of b){n^=value;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);}return (n^0xffffffff)>>>0;};
 const chunk=(name,bytes)=>{const tag=Buffer.from(name),len=Buffer.alloc(4),check=Buffer.alloc(4);len.writeUInt32BE(bytes.length);check.writeUInt32BE(crc(Buffer.concat([tag,bytes])));return Buffer.concat([len,tag,bytes,check]);};
 const h=Buffer.alloc(13);h.writeUInt32BE(width,0);h.writeUInt32BE(height,4);h[8]=8;h[9]=2;
 const path=join(process.env.RUNNER_TEMP||'.','cep-inspector-tall-fixture.png');writeFileSync(path,Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));return path;
}
async function inspectImageSettled(){
 const p=window.__cellEdit,b=p.lastChooser,row=p.find(b.id),image=row?.querySelector('img'),deadline=performance.now()+5000;
 while(image&&(!image.complete||!image.naturalWidth||!row.querySelector('[data-image-geometry=settled]'))&&performance.now()<deadline)await new Promise(r=>setTimeout(r,50));
 await p.frame();await p.frame();
 const live=p.find(b.id),im=live?.querySelector('img'),frame=live?.querySelector('.structured-image-frame');
 if(!live||!im?.complete||im.naturalWidth!==360||im.naturalHeight!==1440||!frame)throw Error('IMAGE_NATIVE_LOAD_NOT_ESTABLISHED');
 let top=0,left=0,right=innerWidth,bottom=innerHeight;
 for(let n=live;n;n=n.parentElement){const s=getComputedStyle(n),r=n.getBoundingClientRect(),sx=r.width/(n.offsetWidth||r.width||1),sy=r.height/(n.offsetHeight||r.height||1);if(/auto|scroll|overlay|hidden|clip/.test(s.overflowX)){left=Math.max(left,r.left+n.clientLeft*sx);right=Math.min(right,r.left+(n.clientLeft+n.clientWidth)*sx);}if(/auto|scroll|overlay|hidden|clip/.test(s.overflowY)){top=Math.max(top,r.top+n.clientTop*sy);bottom=Math.min(bottom,r.top+(n.clientTop+n.clientHeight)*sy);}}
 const rect=frame.getBoundingClientRect(),x=(Math.max(rect.left,left)+Math.min(rect.right,right))/2,y=rect.top+Math.min(12,rect.height/2),hit=document.elementFromPoint(x,y),visible=y>=top&&y<bottom&&x>=left&&x<right&&frame.contains(hit);
 const result={id:b.id,rect:rect.toJSON(),clip:{left,top,right,bottom},hit:hit?.outerHTML.slice(0,200),visible,tableTop:p.port().scrollTop,provider:await p.save()};
 if(!visible)throw Error('IMAGE_LEADING_CAMERA_AFTER_LOAD:'+JSON.stringify(result));
 return result;
}

async function runInspectorResidual({run,call,screenshot,surface,reset}){
 const click=async point=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',buttons:0,clickCount:1});};
 const choose=async(parent,index,type,persist=true)=>{const gap=await run(chooserGap,parent,index,true);if(gap.overlap)throw Error('MERGED_GAP_HIT_STILL_OVERLAPPED:'+JSON.stringify({surface,type,keyboardOnly:gap.keyboardOnly,...gap.overlap}));if(gap.keyboardOnly){await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',unmodifiedText:'\r',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});}else await click(gap.point);const option=await run(chooserOption,type);if(!option.available)throw Error('RESIDUAL_TYPE_UNAVAILABLE:'+type);await click(option);return run(chooserCheck,type,persist);};
 const cases=[
 ['image',async()=>{
   await reset('chooser',true);const parent=await run(chooserParent),gap=await run(chooserGap,parent.id,parent.count);await click(gap.point);const option=await run(chooserOption,'image');if(!option.available)throw Error('IMAGE_OPTION_NOT_AVAILABLE');
   const imagePath=createTallImageFile();await call('Page.setInterceptFileChooserDialog',{enabled:true});try{await click(option);const {root}=await call('DOM.getDocument',{});const {nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector:'body > input[type=file][hidden][accept*="image/"]'});if(!nodeId)throw Error('IMAGE_NATIVE_PICKER_NOT_MOUNTED');await call('DOM.setFileInputFiles',{nodeId,files:[imagePath]});const result=await run(chooserCheck,'image');console.log('PASS_INSPECTOR_IMAGE_INSERT',JSON.stringify({surface,...result}));const settled=await run(inspectImageSettled);console.log('PASS_INSPECTOR_IMAGE_LOAD',JSON.stringify({surface,...settled}));await screenshot('image-loaded');}finally{await call('Page.setInterceptFileChooserDialog',{enabled:false});}
 }],
 ['late-batch',async()=>{
   await reset('chooser-late',true);
   const parent=await run(chooserParent);
   for(const [type,position] of [['h2','start'],['paragraph','end'],['quote','middle'],['callout','end'],['bullet','start'],['number','end']]){
     const count=await run(chooserParentCount,parent.id),index=position==='start'?0:position==='middle'?Math.floor(count/2):count;
     const result=await choose(parent.id,index,type,false);console.log('PASS_INSPECTOR_LATE_INSERT',JSON.stringify({surface,position,...result}));await screenshot('late-'+type);
   }
   console.log('PASS_INSPECTOR_LATE_BATCH_SAVE',JSON.stringify({surface,...await run(residualChooserSave)}));
 }],
 ['wide-merged',async()=>{
   await reset('chooser-wide',false);
   const parent=await run(chooserParent);
   for(const [type,index] of [['paragraph',0],['h3',2],['quote',4]]){
     const result=await choose(parent.id,index,type,true);console.log('PASS_INSPECTOR_WIDE_MERGED',JSON.stringify({surface,...result}));await screenshot('wide-'+type);
   }
 }],
 ['replace-empty',async()=>{
   await reset('chooser-empty',true);await run(prepareResidualSlash,'empty');
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:'/',code:'Slash',text:'/',unmodifiedText:'/',windowsVirtualKeyCode:191,nativeVirtualKeyCode:191});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'/',code:'Slash',windowsVirtualKeyCode:191});
   const option=await run(chooserOption,'h2');if(!option.available)throw Error('SLASH_OPTION');await click(option);
   console.log('PASS_INSPECTOR_REPLACE_EMPTY',JSON.stringify({surface,...await run(checkResidualSlash,'h2')}));await screenshot('replace-empty');
 }],
 ['split',async()=>{
   await reset('chooser-split',true);await run(prepareResidualSlash,'split');
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:'/',code:'Slash',text:'/',unmodifiedText:'/',windowsVirtualKeyCode:191,nativeVirtualKeyCode:191});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'/',code:'Slash',windowsVirtualKeyCode:191});
   const option=await run(chooserOption,'paragraph');if(!option.available)throw Error('SLASH_OPTION');await click(option);
   console.log('PASS_INSPECTOR_SPLIT',JSON.stringify({surface,...await run(checkResidualSlash,'paragraph')}));await screenshot('split');
 }]];
 const failures=[];
 for(const [kind,fn] of cases){if(kind!=='image')continue;try{await fn();}catch(e){const error=String(e.message||e);failures.push({kind,error});console.log('FAIL_INSPECTOR_RESIDUAL',JSON.stringify({surface,kind,error}));try{await screenshot('residual-fail-'+kind);}catch{}}}
 if(failures.length)throw Error('INSPECTOR_RESIDUAL_REMAINS:'+JSON.stringify(failures.map(f=>({kind:f.kind,error:f.error.slice(0,250)}))));
 console.log('PASS_INSPECTOR_RESIDUAL_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA}));
}

// Actual native creation on the mounted host, plus a controlled late-layout
// falsifier. The temporary style is never saved or written to the provider.
async function outsideCreationPrepare(){
 const p=window.__cellEdit,before=await p.place('plain',true);
 p.creation={id:before.id,revision:p.a.workingRevision,blocks:p.a.snapshot().blocks.map(b=>b.id)};
 return before;
}
async function outsideCreationCheck(kind,id=null){
 const p=window.__cellEdit,c=p.creation,blocks=p.a.snapshot().blocks;
 const deadline=performance.now()+2500;
 while(p.a.workingRevision===c.revision&&performance.now()<deadline)await new Promise(r=>setTimeout(r,20));
 const actual=p.a.snapshot().blocks,created=kind==='replace'?actual.find(b=>b.id===id):actual.find(b=>!c.blocks.includes(b.id));
 if(!created||p.a.workingRevision!==c.revision+1||created.type!==(kind==='replace'?'h2':'paragraph')||actual.length!==c.blocks.length+(kind==='replace'?0:1))throw Error('OUTSIDE_CREATION_MODEL:'+JSON.stringify({kind,created,old:c,actual:actual.map(b=>({id:b.id,type:b.type}))}));
 await p.frame();
 const before=p.observe();
 if(!before.visible||!before.product||before.id!==created.id||!before.collapsed)throw Error('OUTSIDE_CREATION_INITIAL_CAMERA:'+JSON.stringify({kind,before,created:created.id}));
 const preceding=p.find(c.id),active=document.activeElement;
 if(!preceding||!active?.isContentEditable||preceding.contains(active))throw Error('OUTSIDE_CREATION_FIXTURE_OWNER');
 let scrollOwner=null;
 for(let n=active.parentElement;n;n=n.parentElement){const st=getComputedStyle(n);if(/auto|scroll|overlay/.test(st.overflowY)&&n.scrollHeight>n.clientHeight){scrollOwner=n;break;}}
 if(!scrollOwner)throw Error('OUTSIDE_CREATION_SCROLL_OWNER');
 // Witness a late passive viewport restoration on the real scroll owner.
 // Measure displacement before yielding to the product's scroll observer.
 // No synthetic user input and no fixture/content changes occur here.
 let displaced,settled;
 const oldTop=scrollOwner.scrollTop;
 await new Promise(r=>setTimeout(r,140));
 const candidates=[scrollOwner.scrollHeight-scrollOwner.clientHeight,0].sort((a,b)=>Math.abs(b-oldTop)-Math.abs(a-oldTop));
 for(const top of candidates){
   scrollOwner.scrollTo({top,left:scrollOwner.scrollLeft,behavior:'instant'});
   displaced=p.observe();
   if(!displaced.visible)break;
 }
 if(!displaced||displaced.visible||displaced.id!==created.id||scrollOwner.scrollTop===oldTop)throw Error('OUTSIDE_CREATION_LATE_LAYOUT_FALSIFIER_NOT_DISPLACED:'+JSON.stringify({before,displaced,oldTop,actualTop:scrollOwner.scrollTop}));
 await p.frame();await p.frame();
 settled=p.observe();
 if(!settled.visible||!settled.product||settled.id!==created.id||p.a.workingRevision!==c.revision+1)throw Error('OUTSIDE_CREATION_LATE_LAYOUT_CAMERA:'+JSON.stringify({kind,before,displaced,settled}));
 await p.frame();await p.frame();
 const restored=p.observe(),provider=await p.save();await p.frame();const final=p.observe();
 if(!restored.visible||!final.visible||final.id!==created.id||!p.stable(restored,final))throw Error('OUTSIDE_CREATION_SAVE_CAMERA:'+JSON.stringify({restored,final,provider}));
 return {kind,id:created.id,before,displaced,settled,restored,final,provider,lateLayoutFalsifier:true};
}
async function outsideReplacePrepare(id){
 const p=window.__cellEdit,o=p.observe();
 if(o.id!==id||!o.visible||!o.collapsed)throw Error('OUTSIDE_REPLACE_PRECONDITION');
 const blocks=p.a.snapshot().blocks,index=blocks.findIndex(b=>b.id===id);
 p.creation={id:blocks[index-1].id,revision:p.a.workingRevision,blocks:blocks.map(b=>b.id)};
 return {id,previous:p.creation.id};
}
async function outsideGapPrepare(){
 const p=window.__cellEdit,blocks=p.a.snapshot().blocks,index=blocks.findIndex(b=>b.id===p.plainId)+1;
 const gaps=[...p.root().querySelectorAll('button[data-structured-insertion-trigger]')].filter(e=>!e.closest('[data-structured-block-id]')&&Number(e.dataset.structuredIndex)===index);
 const gap=gaps.find(e=>!e.dataset.structuredParentId)||gaps[0];if(!gap)throw Error('OUTSIDE_TOP_LEVEL_GAP_MISSING:'+index);
 gap.focus({preventScroll:true});gap.scrollIntoView({block:'center',inline:'nearest'});await p.frame();
 const r=gap.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
 if(!gap.contains(document.elementFromPoint(x,y)))throw Error('OUTSIDE_TOP_LEVEL_GAP_HIT');
 p.creation={id:p.plainId,revision:p.a.workingRevision,blocks:blocks.map(b=>b.id)};
 return {x,y};
}

/** Structural movement witness: independent of the production reveal result.
 * Capture connected scrollports, synchronous writes, native scroll and frames.
 * Zero travel is asserted only when the resulting caret fits the pre-gesture
 * unobscured port with clearance, after undoing observed camera displacement. */
async function beginStructuralTravel(kind='enter',anchorId=null,destinationId=null){
 const p=window.__cellEdit,doc=p.root().ownerDocument,win=doc.defaultView;
 const target=p.editable(anchorId||p.bodyId)||p.find(anchorId),ports=[];
 if(!target)throw Error('STRUCTURAL_TRACE_ANCHOR_ABSENT');
 const destination=destinationId&&(p.editable(destinationId)||p.find(destinationId)||p.root().querySelector('[data-table-cell-scope="'+CSS.escape(destinationId)+'"]'));
 for(const start of [target,destination])for(let n=start;n;n=n.parentElement){
   const s=getComputedStyle(n);
   if((n===doc.scrollingElement||/auto|scroll|overlay/.test(s.overflowX+' '+s.overflowY))&&!ports.some(o=>o.node===n)){
     const table=n.matches('.structured-table-viewport')?n.parentElement?.dataset.structuredTable:null;
     ports.push({node:n,table,top:n.scrollTop,left:n.scrollLeft,sy:n.getBoundingClientRect().height/(n.offsetHeight||1)||1,sx:n.getBoundingClientRect().width/(n.offsetWidth||1)||1});
   }
 }
 const resolve=o=>o.table?p.root().querySelector('[data-structured-table="'+CSS.escape(o.table)+'"] > .structured-table-viewport'):o.node;
 const snapshot=()=>ports.map(o=>{const n=resolve(o);return n?.isConnected?{top:n.scrollTop,left:n.scrollLeft,maxTop:Math.max(0,n.scrollHeight-n.clientHeight),maxLeft:Math.max(0,n.scrollWidth-n.clientWidth),key:o.table||n.id||String(n.className)}:null});
 const geometry=node=>{
   let left=0,top=0,right=innerWidth,bottom=innerHeight;
   for(let n=node;n;n=n.parentElement){
     if(n===doc.scrollingElement)continue;
     const st=getComputedStyle(n),r=n.getBoundingClientRect(),sx=r.width/(n.offsetWidth||r.width||1),sy=r.height/(n.offsetHeight||r.height||1);
     if(/auto|scroll|overlay|hidden|clip/.test(st.overflowX)){left=Math.max(left,r.left+n.clientLeft*sx);right=Math.min(right,r.left+(n.clientLeft+n.clientWidth)*sx);}
     if(/auto|scroll|overlay|hidden|clip/.test(st.overflowY)){top=Math.max(top,r.top+n.clientTop*sy);bottom=Math.min(bottom,r.top+(n.clientTop+n.clientHeight)*sy);}
   }
   const h=p.header()?.getBoundingClientRect();
   return {clip:{left,top,right,bottom},header:h?{left:h.left,right:h.right,top:h.top,bottom:h.bottom}:null};
 };
 const before=snapshot(),origin={...p.observe(),...geometry(target)},trace=[],abort=new AbortController(),restores=[];
 // For drag, capture the actual pointerup boundary before any Product
 // handler commits the move. Active-drag travel is a different phase.
 let baseline=before,baselineOrigin=origin;
 if(kind==='drag')doc.addEventListener('pointerup',()=>{baseline=snapshot();baselineOrigin={...p.observe(),...geometry(target)};trace.length=0;},{capture:true,once:true,signal:abort.signal});
 let frame=0,sequence=0;
 const capture=(kind,extra={})=>{const offsets=snapshot();if(kind==='frame'&&JSON.stringify(offsets)===JSON.stringify(trace.at(-1)?.offsets))return;trace.push({sequence:++sequence,time:performance.now(),kind,offsets,...extra});};
 const matching=n=>ports.some(o=>resolve(o)===n&&n.isConnected);
 for(const key of ['scrollTop','scrollLeft']){
   const d=Object.getOwnPropertyDescriptor(Element.prototype,key);if(!d?.set)continue;
   Object.defineProperty(Element.prototype,key,{...d,set:function(value){const match=matching(this),previous=d.get.call(this);d.set.call(this,value);if(match)capture(key,{previous,requested:value,applied:d.get.call(this),writer:Error().stack.split('\n').slice(2,5)});}});
   restores.push(()=>Object.defineProperty(Element.prototype,key,d));
 }
 for(const key of ['scrollTo','scrollBy','scrollIntoView']){
   const old=Element.prototype[key];
   Element.prototype[key]=function(...args){const match=matching(this)||key==='scrollIntoView'&&p.root().contains(this);const result=old.apply(this,args);if(match)capture(key,{args,writer:Error().stack.split('\n').slice(2,5)});return result;};
   restores.push(()=>{Element.prototype[key]=old;});
 }
 doc.addEventListener('scroll',e=>{if(e.target===doc||matching(e.target))capture('native-scroll');},{capture:true,signal:abort.signal});
 doc.addEventListener('focusin',()=>capture('focusin'),{capture:true,signal:abort.signal});
 const tick=()=>{capture('frame');frame=win.requestAnimationFrame(tick);};frame=win.requestAnimationFrame(tick);
 let stopped=false;
 p.structuralTravel={ports,get before(){return baseline;},get origin(){return baselineOrigin;},geometry,snapshot,trace,stop:()=>{if(stopped)return;stopped=true;abort.abort();win.cancelAnimationFrame(frame);restores.reverse().forEach(fn=>fn());}};
 return {before,origin};
}
async function finishStructuralTravel(kind,expectedId){
 const p=window.__cellEdit,t=p.structuralTravel;
 try{
   await p.frame();await new Promise(r=>setTimeout(r,1850));await p.frame();
   let after=p.observe();const final=t.snapshot();
   const target=p.editable(expectedId),row=p.find(expectedId);
   if(kind==='drag'){
     const working=target||row?.querySelector(':scope > .blockcontent,:scope > .structured-block-main')||row;
     if(!working)throw Error('MOVED_FRAGMENT_NOT_MOUNTED');
     const region=t.geometry(working),rect=working.getBoundingClientRect(),x=(Math.max(region.clip.left,rect.left)+Math.min(region.clip.right,rect.right))/2;
     const line=Math.min(rect.height,parseFloat(getComputedStyle(working).lineHeight)||rect.height),y=rect.top+line/2;
     const hit=document.elementFromPoint(x,y);
     after={id:expectedId,visible:rect.top>=region.clip.top-1&&y<region.clip.bottom&&working.contains(hit),box:{left:x,right:x+1,top:rect.top,bottom:rect.top+line},...region};
   }
   if(!row||after.id!==expectedId||!after.visible||kind!=='drag'&&(!target||!after.collapsed))throw Error('STRUCTURAL_TARGET_NOT_VISIBLE:'+JSON.stringify({kind,expectedId,after}));
   const delta=t.ports.reduce((a,o,i)=>{const f=final[i],b=t.before[i];if(f&&b){a.x+=(f.left-b.left)*o.sx;a.y+=(f.top-b.top)*o.sy;}return a;},{x:0,y:0});
   const initialBox={left:after.box.left+delta.x,right:after.box.right+delta.x,top:after.box.top+delta.y,bottom:after.box.bottom+delta.y};
   // Fixture starts at a real native caret. Use its actual clip and frozen
   // header, independently of production adaptive-reveal calculations.
   const c=t.origin.clip,h=t.origin.header,top=Math.max(c?.top??Infinity,h&&h.right>initialBox.left&&h.left<initialBox.right&&h.top<=c.top+2&&h.bottom>c.top?h.bottom:-Infinity);
   const clearance=12;
   const comfortable=!!c&&initialBox.left>=c.left-1&&initialBox.right<=c.right+1&&initialBox.top>=top+clearance&&initialBox.bottom<=c.bottom-clearance;
   const movement=t.before.map((b,i)=>{const f=final[i];if(!b||!f)return {missing:true};const values=t.trace.map(r=>r.offsets[i]).filter(Boolean);let last=b,totalY=0,totalX=0,maxY=0,maxX=0;
     for(const v of [...values,f]){totalY+=Math.abs(v.top-last.top);totalX+=Math.abs(v.left-last.left);maxY=Math.max(maxY,Math.abs(v.top-b.top));maxX=Math.max(maxX,Math.abs(v.left-b.left));last=v;}
     return {key:b.key,topBefore:b.top,topAfter:f.top,leftBefore:b.left,leftAfter:f.left,maxY,maxX,totalY,totalX,clamp:b.top>f.maxTop,clampY:b.top>f.maxTop?b.top-f.maxTop:0,clampX:Math.abs(b.left)>f.maxLeft?Math.abs(b.left)-f.maxLeft:0};});
   return {kind,expectedId,initialBox,comfortable,before:t.before,after,movement,trace:t.trace};
 }finally{p.provisionalTrace?.stop();t.stop();}
}
async function runStructuralTravel({run,call,screenshot,surface,reset}){
 const failures=[];
 const key=async()=>{await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});};
 for(const virtual of [false,true]){
  let measured;
  try{
   await reset('ordinary',virtual);
   await run(completionPrepare,'enter');
   await run(beginStructuralTravel);
   await key();
   const inserted=await run(completionEnter);
   measured=await run(finishStructuralTravel,'enter',inserted.newId);
   console.log('STRUCTURAL_TRAVEL_WITNESS',JSON.stringify({surface,virtual,...measured,trace:measured.trace.filter(r=>r.kind!=='frame').slice(0,80)}));
   if(!measured.comfortable)throw Error('STRUCTURAL_ZERO_TRAVEL_PRECONDITION');
   if(measured.movement.some(x=>x.missing||x.maxY>(x.clampY||0)+2||x.maxX>(x.clampX||0)+2))throw Error('STRUCTURAL_EXCESS_TRAVEL:'+JSON.stringify(measured.movement));
   await call('Input.insertText',{text:'STRUCTURAL_TRAVEL_ZQ'});
   console.log('PASS_STRUCTURAL_TRAVEL_ENTER',JSON.stringify({surface,virtual,provider:await run(completionEnterText,'STRUCTURAL_TRAVEL_ZQ'),movement:measured.movement}));
   await screenshot('structural-travel-enter-'+virtual);
  }catch(e){failures.push({virtual,error:String(e.message||e)});console.log('FAIL_STRUCTURAL_TRAVEL_ENTER',JSON.stringify({surface,virtual,error:String(e.message||e)}));try{await screenshot('structural-travel-enter-fail-'+virtual);}catch{}}
 }
 if(failures.length)throw Error('STRUCTURAL_TRAVEL_REMAINS:'+JSON.stringify(failures));
}

async function structuralDragPrepare(kind){
 const p=window.__cellEdit;
 await p.place('comfortable',true);
 if(kind==='cross'){
   // This is a neutral-edge move, distinct from the active-edge qualification.
   // Center the destination body within the real usable vertical intersection,
   // before starting the native gesture, rather than assuming the source
   // caret's comfortable typing position is a neutral drag position.
   for(let attempt=0;attempt<3;attempt++){
     const body=p.editable(p.dragParentId),port=p.port(),b=body?.getBoundingClientRect(),h=p.header()?.getBoundingClientRect(),c=p.observe().clip;
     if(!b||!h||!c)throw Error('DRAG_CROSS_NEUTRAL_GEOMETRY');
     const middle=(Math.max(c.top,h.bottom)+c.bottom)/2,sy=port.getBoundingClientRect().height/(port.offsetHeight||1);
     const delta=((b.top+b.bottom)/2-middle)/sy;
     if(Math.abs(delta)<=1)break;
     port.scrollTop+=delta;await p.frame();
   }
 }
 const parent=p.a.findBlockRef(p.dragParentId);
 if(!parent||!p.a.treeKernel.canOwnChildren(parent.block.type))throw Error('DRAG_PARENT_FIXTURE_INVALID');
 const source=p.a.findBlockRef(p.bodyId),row=p.find(p.bodyId),handle=row?.querySelector(':scope > .handlecol [data-structured-block-handle="true"]'),body=p.editable(p.dragParentId);
 if(!source||!handle||handle.disabled||handle.dataset.structuredDragEnabled!=='true'||!body)throw Error('DRAG_HANDLES_UNAVAILABLE');
 // Keep the native gesture in the same visible cell, away from an edge.
 const b=body.getBoundingClientRect(),h=handle.getBoundingClientRect();
 const from={x:(h.left+h.right)/2,y:(h.top+h.bottom)/2},to={x:(b.left+b.right)/2,y:(b.top+b.bottom)/2};
 if(!body.contains(document.elementFromPoint(to.x,to.y)))throw Error('DRAG_DESTINATION_HIT:'+JSON.stringify({to,body:b.toJSON(),hit:document.elementFromPoint(to.x,to.y)?.outerHTML.slice(0,200)}));
 const expectedParent=kind==='reorder'?p.bodyCellId:p.dragParentId,expectedIndex=kind==='reorder'?parent.index+1:(parent.block.children||[]).length;
 if(kind==='reorder')to.y=b.top+b.height*.85;
 p.structuralDrag={kind,sourceId:source.block.id,parentId:expectedParent,index:expectedIndex,depth:kind==='reorder'?source.depth:parent.depth+1,source:structuredClone(source.block),blocks:p.a.snapshot().blocks,revision:p.a.workingRevision,from,to};
 return {from,to,sourceId:source.block.id,parentId:expectedParent,index:expectedIndex};
}
async function structuralDragHandleHit(){
 const p=window.__cellEdit,c=p.structuralDrag,hit=document.elementFromPoint(c.from.x,c.from.y),handle=p.find(c.sourceId)?.querySelector(':scope > .handlecol [data-structured-block-handle="true"]');
 if(!handle?.contains(hit))throw Error('DRAG_SOURCE_HIT:'+JSON.stringify({point:c.from,hit:hit?.outerHTML.slice(0,300)}));
 return true;
}
async function structuralDragLivePoint(){
 const p=window.__cellEdit,c=p.structuralDrag;await p.frame();
 const body=p.editable(p.dragParentId),b=body?.getBoundingClientRect();
 if(!b||b.height<=0||b.width<=0)throw Error('DRAG_DESTINATION_UNMOUNTED');
 const point={x:(b.left+b.right)/2,y:b.top+b.height*(c.kind==='reorder'?.85:.5)};
 const hit=document.elementFromPoint(point.x,point.y),row=hit?.closest('[data-structured-block-id]');
 if(!body.contains(hit)||row?.dataset.structuredBlockId!==p.dragParentId)throw Error('DRAG_LIVE_DESTINATION_HIT:'+JSON.stringify({point,box:b.toJSON(),hit:hit?.outerHTML.slice(0,300)}));
 return {point,neutral:!p.policy.structuredDragScrollPort(p.root(),point.x,point.y),body:b.toJSON()};
}
async function structuralDragPreview(){
 const p=window.__cellEdit,c=p.structuralDrag;
 await p.frame();
 const raw=p.root().dataset.structuredDropTarget,target=raw&&JSON.parse(raw);
 if(!target||target.parentId!==c.parentId||target.index!==c.index||target.depth!==c.depth)throw Error('DRAG_PREVIEW_EXACT:'+JSON.stringify({target,expected:{parentId:c.parentId,index:c.index,depth:c.depth},reason:p.root().dataset.structuredDropReason}));
 c.preview=target;return target;
}
async function structuralDragCommit(cancel=false){
 const p=window.__cellEdit,c=p.structuralDrag;
 await p.frame();await p.frame();
 const ref=p.a.findBlockRef(c.sourceId),before=c.blocks;
 if(cancel){if(p.a.workingRevision!==c.revision||!p.equal(p.a.snapshot().blocks,before))throw Error('DRAG_CANCEL_MUTATED');return {cancelled:true};}
 const after=p.a.snapshot().blocks,expected=structuredClone(before),find=(arr,id)=>{for(let i=0;i<arr.length;i++){const b=arr[i];if(b.id===id)return {b,arr,i};const v=find(b.children||[],id);if(v)return v;}return null;};
 const source=find(expected,c.sourceId),parent=find(expected,c.parentId),list=parent?.b.children||[];
 const same=source.arr===list,index=c.index-(same&&source.i<c.index?1:0);
 source.arr.splice(source.i,1);list.splice(index,0,source.b);
 if(!ref||ref.parent?.id!==c.parentId||ref.index!==index||ref.depth!==c.depth||!p.equal(ref.block,c.source)||!p.equal(expected,after)||p.a.workingRevision!==c.revision+1)throw Error('DRAG_COMMIT_EXACT:'+JSON.stringify({parent:ref?.parent?.id,index:ref?.index,depth:ref?.depth,expectedParent:c.parentId,expectedIndex:index,expectedDepth:c.depth,exact:p.equal(expected,after),revision:p.a.workingRevision,old:c.revision}));
 const provider=await p.save();return {sourceId:c.sourceId,parentId:c.parentId,index,depth:ref.depth,preview:c.preview,provider,exact:true};
}
async function runStructuralRoutes({run,call,screenshot,surface,reset}){
 const click=async(point,button='left')=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button,buttons:button==='right'?2:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button,buttons:0,clickCount:1});};
 const failures=[];
 for(const [route,virtual] of [['chooser',false],['chooser',true],['direct',true]]){
   try{
     await reset('ordinary',virtual);await run(completionPrepare,'enter');
     const parent=await run(chooserParent),gap=await run(chooserGap,parent.id,0);
     if(route==='chooser'){await click(gap.point);const option=await run(chooserOption,'paragraph');if(!option.available)throw Error('STRUCTURAL_CHOOSER_UNAVAILABLE');await run(beginStructuralTravel,'chooser');await click(option);}
     else{await run(beginStructuralTravel,'direct');await click(gap.point,'right');}
     const result=await run(chooserCheck,'paragraph',true),m=await run(finishStructuralTravel,route,result.id);
     console.log('STRUCTURAL_ROUTE_WITNESS',JSON.stringify({surface,route,virtual,comfortable:m.comfortable,movement:m.movement,provider:result.provider,trace:m.trace.filter(r=>r.kind!=='frame').slice(0,30)}));
     if(!m.comfortable)throw Error('STRUCTURAL_ZERO_TRAVEL_PRECONDITION:'+route);
     if(m.movement.some(x=>x.missing||x.maxY>(x.clampY||0)+2||x.maxX>(x.clampX||0)+2))throw Error('STRUCTURAL_EXCESS_TRAVEL:'+JSON.stringify(m.movement));
     await screenshot('structural-'+route+'-'+virtual);
   }catch(e){failures.push({route,virtual,error:String(e.message||e).slice(0,1800)});console.log('FAIL_STRUCTURAL_ROUTE',JSON.stringify({surface,route,virtual,error:String(e.message||e).slice(0,2200)}));}
 }
 for(const [kind,virtual] of [['empty',false],['empty',true],['nonempty',true],['reorder',true],['cross',true],['cancel',true]]){
   try{
     await reset(kind==='nonempty'?'drag-nonempty':kind==='cross'?'drag-cross':'drag-empty',virtual);
     const c=await run(structuralDragPrepare,kind==='cancel'?'empty':kind);
     await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:c.from.x,y:c.from.y});await run(structuralDragHandleHit);
     await call('Input.dispatchMouseEvent',{type:'mousePressed',x:c.from.x,y:c.from.y,button:'left',buttons:1,clickCount:1});
     for(let i=1;i<=5;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:c.from.x+(c.to.x-c.from.x)*i/5,y:c.from.y+(c.to.y-c.from.y)*i/5,button:'left',buttons:1});
     let end=c.to;
     if(kind==='cross'){
       for(let attempt=0;attempt<4;attempt++){
         const live=await run(structuralDragLivePoint);
         if(!live.neutral)throw Error('DRAG_CROSS_NOT_NEUTRAL:'+JSON.stringify(live));
         if(Math.hypot(live.point.x-end.x,live.point.y-end.y)<.5)break;
         end=live.point;await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:end.x,y:end.y,button:'left',buttons:1});
       }
     }
     const preview=await run(structuralDragPreview);
     if(kind==='cancel'){
       await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
       await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:c.to.x,y:c.to.y,button:'left',buttons:0,clickCount:1});
       console.log('PASS_STRUCTURAL_DRAG_CANCEL',JSON.stringify({surface,virtual,...await run(structuralDragCommit,true)}));continue;
     }
     await run(beginStructuralTravel,'drag',c.sourceId,c.parentId);
     await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:end.x,y:end.y,button:'left',buttons:0,clickCount:1});
     const result=await run(structuralDragCommit),m=await run(finishStructuralTravel,'drag',c.sourceId);
     console.log('STRUCTURAL_DRAG_WITNESS',JSON.stringify({surface,kind,virtual,preview,result,comfortable:m.comfortable,movement:m.movement,trace:m.trace.filter(r=>r.kind!=='frame').slice(0,30)}));
     if(!m.comfortable)throw Error('DRAG_ZERO_TRAVEL_PRECONDITION');
     if(m.movement.some(x=>x.missing||x.maxY>(x.clampY||0)+2||x.maxX>(x.clampX||0)+2))throw Error('DRAG_EXCESS_TRAVEL:'+JSON.stringify(m.movement));
     await screenshot('structural-drag-'+kind+'-'+virtual);
   }catch(e){failures.push({kind,virtual,error:String(e.message||e).slice(0,1800)});console.log('FAIL_STRUCTURAL_DRAG',JSON.stringify({surface,kind,virtual,error:String(e.message||e).slice(0,2200)}));}
 }
 if(failures.length)throw Error('STRUCTURAL_ROUTES_REMAIN:'+JSON.stringify(failures));
}
async function edgeDragPrepare(){
 const p=window.__cellEdit,c=p.structuralDrag,port=p.port(),b=port.getBoundingClientRect(),h=p.header().getBoundingClientRect(),st=getComputedStyle(port);
 let l=b.left+port.clientLeft,r=l+port.clientWidth,t=b.top+port.clientTop,bt=t+port.clientHeight;
 const sy=b.height/(port.offsetHeight||b.height||1);
 l=b.left+port.clientLeft*b.width/(port.offsetWidth||b.width||1);r=l+port.clientWidth*b.width/(port.offsetWidth||b.width||1);t=b.top+port.clientTop*sy;bt=t+port.clientHeight*sy;
 for(let n=port.parentElement;n;n=n.parentElement){const style=getComputedStyle(n),q=n.getBoundingClientRect(),sx=q.width/(n.offsetWidth||q.width||1),v=q.height/(n.offsetHeight||q.height||1);
   if(/auto|scroll|overlay|hidden|clip/.test(style.overflowX)){l=Math.max(l,q.left+n.clientLeft*sx);r=Math.min(r,q.left+(n.clientLeft+n.clientWidth)*sx);}
   if(/auto|scroll|overlay|hidden|clip/.test(style.overflowY)){t=Math.max(t,q.top+n.clientTop*v);bt=Math.min(bt,q.top+(n.clientTop+n.clientHeight)*v);}
 }
 t=Math.max(t,0,h.bottom);bt=Math.min(bt,innerHeight);l=Math.max(l,0);r=Math.min(r,innerWidth);
 const choose=y=>{for(const f of [.3,.55,.75,.15,.9]){const x=l+(r-l)*f;if(port.contains(document.elementFromPoint(x,y)))return {x,y};}throw Error('ACTIVE_EDGE_NO_REAL_TABLE_HIT:'+JSON.stringify({l,r,t,bt,y}));};
 if(bt-t<112||port.scrollHeight-port.clientHeight-port.scrollTop<250)throw Error('ACTIVE_EDGE_FIXTURE_NOT_SCROLLABLE');
 p.edgeWitness={before:p.structuralTravel.snapshot(),start:performance.now(),scale:sy,revision:c.revision};
 return {edge:choose(bt-7),center:choose((t+bt)/2),usable:{l,r,t,bt},scale:sy};
}
async function edgeDragMeasure(stage){
 const p=window.__cellEdit,w=p.edgeWitness,t=p.structuralTravel,offsets=t.snapshot(),now=performance.now();
 if(stage==='active'){
   w.active=offsets;
   const dy=offsets[0].top-w.before[0].top,elapsed=now-w.start;
   if(dy<=2||dy>(24/16.67*elapsed+48)/w.scale||offsets.slice(1).some((v,i)=>!v||Math.abs(v.top-w.before[i+1].top)>2||Math.abs(v.left-w.before[i+1].left)>2))throw Error('ACTIVE_DRAG_SCROLL_OWNER_OR_SPEED:'+JSON.stringify({dy,elapsed,before:w.before,offsets}));
   return {dy,elapsed,offsets};
 }
 if(stage==='center'){w.center=offsets;return offsets;}
 if(stage==='center-stable'){
   if(offsets.some((v,i)=>!v||Math.abs(v.top-w.center[i].top)>2||Math.abs(v.left-w.center[i].left)>2))throw Error('ACTIVE_DRAG_EDGE_EXIT_MOVEMENT:'+JSON.stringify({before:w.center,offsets}));
   return offsets;
 }
 if(stage==='cancel'){w.cancel=offsets;return offsets;}
 if(stage==='cancel-stable'){
   try{if(offsets.some((v,i)=>!v||Math.abs(v.top-w.cancel[i].top)>2||Math.abs(v.left-w.cancel[i].left)>2))throw Error('ACTIVE_DRAG_POST_CANCEL_MOVEMENT:'+JSON.stringify({before:w.cancel,offsets}));
     const after=await p.read();if(!after.ok||!p.equal(after.document.blocks,p.a.snapshot().blocks)||p.a.workingRevision!==w.revision)throw Error('CANCELLED_EDGE_DRAG_PROVIDER_OR_MODEL_CHANGED');
     return {before:w.before,active:w.active,center:w.center,cancel:w.cancel,final:offsets,providerUnchanged:true,trace:t.trace.filter(r=>r.kind!=='frame').slice(0,40)};
   }finally{t.stop();}
 }
}
async function runActiveEdgeDrag({run,call,screenshot,surface,reset}){
 await reset('drag-empty',true);const c=await run(structuralDragPrepare,'empty');
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:c.from.x,y:c.from.y});await run(structuralDragHandleHit);
 await run(beginStructuralTravel,'edge',c.sourceId);const p=await run(edgeDragPrepare);
 try{
   await call('Input.dispatchMouseEvent',{type:'mousePressed',x:c.from.x,y:c.from.y,button:'left',buttons:1,clickCount:1});
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.edge.x,y:p.edge.y,button:'left',buttons:1});
   await new Promise(r=>setTimeout(r,150));const active=await run(edgeDragMeasure,'active');
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.center.x,y:p.center.y,button:'left',buttons:1});await new Promise(r=>setTimeout(r,80));await run(edgeDragMeasure,'center');
   await new Promise(r=>setTimeout(r,180));await run(edgeDragMeasure,'center-stable');
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.edge.x,y:p.edge.y,button:'left',buttons:1});await new Promise(r=>setTimeout(r,80));
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
   await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.edge.x,y:p.edge.y,button:'left',buttons:0,clickCount:1});
   await run(edgeDragMeasure,'cancel');await new Promise(r=>setTimeout(r,250));const proof=await run(edgeDragMeasure,'cancel-stable');
   console.log('PASS_ACTIVE_EDGE_DRAG',JSON.stringify({surface,active,proof,cancelled:await run(structuralDragCommit,true)}));await screenshot('active-edge-drag-cancel');
 }finally{await run(()=>window.__cellEdit.structuralTravel?.stop());}
}
async function wideWindowPrepare(){
 const p=window.__cellEdit,port=p.port(),{resolveStructuredTablePath}=await import('/foundation/structured/table-row-window.js');
 port.scrollIntoView({block:'start',inline:'nearest'});
 if(p.virtualized){port.dispatchEvent(new CustomEvent('structured-table-reveal-row',{detail:{index:p.bodyIndex}}));await p.frame();}
 const canonical=p.a.structurePath(p.bodyId),cell=canonical.at(-2),rowId=cell.cell.rowId;
 if(!port.querySelector(':scope > table > tbody > tr[data-table-row="'+CSS.escape(rowId)+'"]')||p.find(p.bodyId)||port.dataset.tableColumnWindow===undefined||p.virtualized&&port.dataset.tableWindow===undefined)throw Error('COLUMN_ONLY_REALIZATION_PRECONDITION');
 const model=p.a.snapshot().blocks,revision=p.a.workingRevision,before={top:port.scrollTop,left:port.scrollLeft},events={row:0,column:0};
 const row=()=>events.row++,column=()=>events.column++;
 port.addEventListener('structured-table-reveal-row',row);port.addEventListener('structured-table-reveal-column',column);
 const m=p.policy.beginStructuralViewportMutation(p.root(),p.a,'qualification-realization',p.plainId);
 try{
   p.policy.commitStructuralViewportMutation(m,p.bodyId);
   const result=resolveStructuredTablePath(p.root(),canonical),hidden=resolveStructuredTablePath(p.root(),p.a.structurePath(p.hiddenId));
   const after={top:port.scrollTop,left:port.scrollLeft};
   if(result.status!=='mounted'||!p.find(p.bodyId)||result.target!==p.find(p.bodyId)||hidden.status!=='ineligible'||p.find(p.hiddenId)||events.row!==0||events.column!==1||Math.abs(after.top-before.top)>2||Math.abs(after.left-before.left)>2||p.a.workingRevision!==revision||!p.equal(model,p.a.snapshot().blocks))throw Error('COLUMN_ONLY_REALIZATION_EXACT:'+JSON.stringify({before,after,events,status:result.status,hidden:hidden.status,mounted:!!p.find(p.bodyId)}));
   const rect=result.target.getBoundingClientRect(),clip=port.getBoundingClientRect();
   if(rect.left>=clip.left&&rect.right<=clip.right)throw Error('MOUNT_ONLY_MUST_NOT_CONFLATE_VISIBILITY');
   return {before,after,events,mounted:result.status,hidden:hidden.status,modelUnchanged:true,explicitHelperQualification:true};
 }finally{p.policy.finishStructuralViewportMutation(m);port.removeEventListener('structured-table-reveal-row',row);port.removeEventListener('structured-table-reveal-column',column);}
}
async function wideWindowPosition(){
 const p=window.__cellEdit,port=p.port();
 port.dispatchEvent(new CustomEvent('structured-table-reveal-column',{detail:{index:p.bodyColumn}}));await p.frame();
 if(!p.editable(p.bodyId)||Math.abs(port.scrollLeft)<100)throw Error('WIDE_NATIVE_TARGET_POSITION');
 return {left:port.scrollLeft,top:port.scrollTop,window:port.dataset.tableColumnWindow,rowWindow:port.dataset.tableWindow};
}
async function runWideStructuralWindow({run,call,screenshot,surface,reset}){
 const virtual=surface==='learn',variant=virtual?'combined-window':'column-window';
 await reset(variant,virtual);const mount=await run(wideWindowPrepare),position=await run(wideWindowPosition);
 await run(completionPrepare,'enter');await run(beginStructuralTravel);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
 let created,m;
 try{created=await run(completionEnter);m=await run(finishStructuralTravel,'enter',created.newId);}catch(e){
   console.log('WIDE_STRUCTURAL_FAILURE_TRACE',JSON.stringify(await run(()=>{const t=window.__cellEdit.structuralTravel;return {before:t.before,trace:t.trace.slice(0,80),after:t.snapshot(),observation:window.__cellEdit.observe()};})));
   await run(()=>window.__cellEdit.structuralTravel?.stop());throw e;
 }
 console.log('WIDE_STRUCTURAL_WITNESS',JSON.stringify({surface,variant,mount,position,comfortable:m.comfortable,movement:m.movement,trace:m.trace.filter(r=>r.kind!=='frame').slice(0,30)}));
 if(!m.comfortable||m.movement.some(x=>x.missing||x.maxY>(x.clampY||0)+2||x.maxX>(x.clampX||0)+2))throw Error('WIDE_STRUCTURAL_TRAVEL_EXCESS:'+JSON.stringify(m.movement));
 await call('Input.insertText',{text:'WIDE_STRUCTURAL_ZQ'});const provider=await run(completionEnterText,'WIDE_STRUCTURAL_ZQ');console.log('PASS_WIDE_STRUCTURAL_WINDOW',JSON.stringify({surface,variant,mount,position,movement:m.movement,provider}));await screenshot('wide-structural-window');
}
async function supplementalDragPrepare(kind){
 const p=window.__cellEdit;
 if(kind==='multi'||kind==='invalid'||kind==='noop')await p.place('comfortable',true);
 const source=p.a.findBlockRef(p.bodyId),ids=kind==='multi'||kind==='return'?p.a.findBlockRef(kind==='multi'?p.bodyCellId:p.dragParentId).block.children.filter(b=>b.id!==p.dragParentId).map(b=>b.id):[p.bodyId];
 if(kind==='multi'&&ids.length!==2||kind==='return'&&ids.length!==2)throw Error('MULTI_FIXTURE_IDS:'+JSON.stringify(ids));
 const parent=p.a.findBlockRef(p.dragParentId);
 const destId=kind==='invalid'?source.block.children[0]?.id:kind==='noop'?p.bodyId:p.dragParentId;
 const fraction=kind==='return'||kind==='noop'?.15:.5;
 const handle=p.find(p.bodyId)?.querySelector(':scope > .handlecol [data-structured-block-handle="true"]'),body=p.editable(destId);
 if(!handle||!body||handle.disabled||handle.dataset.structuredDragEnabled!=='true')throw Error('SUPPLEMENTAL_TARGET_MISSING:'+kind);
 const point=()=>{
   const h=handle.getBoundingClientRect(),b=body.getBoundingClientRect();
   return {from:{x:(h.left+h.right)/2,y:(h.top+h.bottom)/2},to:{x:(b.left+b.right)/2,y:b.top+b.height*fraction}};
 };
 // Determine the clipping geometry from the actual source before block selection removes its caret.
 const port=p.port(),header=p.header()?.getBoundingClientRect(),c={left:0,top:0,right:innerWidth,bottom:innerHeight};
 for(let n=handle;n;n=n.parentElement){const st=getComputedStyle(n),r=n.getBoundingClientRect(),sx=r.width/(n.offsetWidth||r.width||1),sy=r.height/(n.offsetHeight||r.height||1);if(/auto|scroll|overlay|hidden|clip/.test(st.overflowX)){c.left=Math.max(c.left,r.left+n.clientLeft*sx);c.right=Math.min(c.right,r.left+(n.clientLeft+n.clientWidth)*sx);}if(/auto|scroll|overlay|hidden|clip/.test(st.overflowY)){c.top=Math.max(c.top,r.top+n.clientTop*sy);c.bottom=Math.min(c.bottom,r.top+(n.clientTop+n.clientHeight)*sy);}}
 p.a.selectBlocks(ids);p.root().focus({preventScroll:true});await p.frame();
 const selected=p.a.selectedFragmentIdentity().blockIds;if(!p.equal(selected,ids))throw Error('SUPPLEMENTAL_SELECTION_EXACT:'+JSON.stringify({selected,ids}));
 let g=point();
 if(!c||!header)throw Error('SUPPLEMENTAL_CLIP');
 const dy=(g.from.y+g.to.y)/2-(Math.max(c.top,header.bottom)+c.bottom)/2;
 if(Math.abs(dy)>1){const sy=port.getBoundingClientRect().height/(port.offsetHeight||1);port.scrollTop+=dy/sy;await p.frame();g=point();}
 if(!body.contains(document.elementFromPoint(g.to.x,g.to.y))||p.policy.structuredDragScrollPort(p.root(),g.to.x,g.to.y))throw Error('SUPPLEMENTAL_HIT_OR_EDGE:'+JSON.stringify({kind,g,hit:document.elementFromPoint(g.to.x,g.to.y)?.outerHTML.slice(0,200)}));
 const parentId=kind==='return'?p.bodyCellId:p.dragParentId,index=kind==='return'?parent.index:parent.block.children.length,depth=kind==='return'?parent.depth:parent.depth+1;
 p.structuralDrag={kind,sourceId:p.bodyId,parentId,index,depth,blocks:p.a.snapshot().blocks,revision:p.a.workingRevision,from:g.from,to:g.to,ids,history:p.a.transactionDescriptor().historyIndex};
 return g;
}
async function supplementalDragPreview(kind){
 const p=window.__cellEdit,c=p.structuralDrag;await p.frame();
 const target=JSON.parse(p.root().dataset.structuredDropTarget||'null'),reason=p.root().dataset.structuredDropReason;
 if(kind==='invalid'){if(target||!reason)throw Error('INVALID_TARGET_ACCEPTED:'+JSON.stringify({target,reason}));return {target,reason};}
 if(kind==='noop'){if(target&&(target.parentId!==p.bodyCellId||target.index!==p.a.findBlockRef(p.bodyId).index))throw Error('NOOP_WRONG_TARGET:'+JSON.stringify({target,reason}));return {target,reason};}
 if(!target||target.parentId!==c.parentId||target.index!==c.index||target.depth!==c.depth)throw Error('SUPPLEMENTAL_PREVIEW_EXACT:'+JSON.stringify({kind,target,expected:{parentId:c.parentId,index:c.index,depth:c.depth},reason}));
 return {target,reason};
}
async function supplementalDragCheck(kind){
 const p=window.__cellEdit,c=p.structuralDrag;await p.frame();await p.frame();
 const expected=structuredClone(c.blocks),find=(arr,id)=>{for(let i=0;i<arr.length;i++){if(arr[i].id===id)return {b:arr[i],arr,i};const r=find(arr[i].children||[],id);if(r)return r;}return null;};
 const unchanged=kind==='invalid'||kind==='noop';
 if(!unchanged){
   const moved=c.ids.map(id=>find(expected,id).b);
   for(const id of c.ids){const f=find(expected,id);f.arr.splice(f.i,1);}
   const parent=find(expected,c.parentId).b;parent.children??=[];parent.children.splice(kind==='return'?0:c.index,0,...moved);
 }
 const revision=p.a.workingRevision,history=p.a.transactionDescriptor().historyIndex,exact=p.equal(expected,p.a.snapshot().blocks);
 if(!exact||revision!==c.revision+(unchanged?0:1)||history!==c.history+(unchanged?0:1))throw Error('SUPPLEMENTAL_MODEL_EXACT:'+JSON.stringify({kind,exact,revision,history,expectedRevision:c.revision+(unchanged?0:1)}));
 return {kind,ids:c.ids,unchanged,exact,provider:await p.save()};
}
async function runSupplementalStructuralDrag({run,call,screenshot,surface,reset}){
 for(const kind of ['multi','return','invalid','noop']){
   if(kind!=='return')await reset(kind==='noop'?'drag-empty':'drag-multi',true);
   const g=await run(supplementalDragPrepare,kind);
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.from});await run(structuralDragHandleHit);
   await call('Input.dispatchMouseEvent',{type:'mousePressed',...g.from,button:'left',buttons:1,clickCount:1});
   for(let i=1;i<=6;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:g.from.x+(g.to.x-g.from.x)*i/6,y:g.from.y+(g.to.y-g.from.y)*i/6,button:'left',buttons:1});
   const preview=await run(supplementalDragPreview,kind);
   await run(beginStructuralTravel,'drag',(await run(()=>window.__cellEdit.bodyId)));
   await call('Input.dispatchMouseEvent',{type:'mouseReleased',...g.to,button:'left',buttons:0,clickCount:1});
   const result=await run(supplementalDragCheck,kind),id=await run(()=>window.__cellEdit.bodyId),m=await run(finishStructuralTravel,'drag',id);
   if(!m.comfortable||m.movement.some(x=>x.missing||x.maxY>(x.clampY||0)+2||x.maxX>(x.clampX||0)+2))throw Error('SUPPLEMENTAL_TRAVEL:'+JSON.stringify({kind,movement:m.movement,comfortable:m.comfortable}));
   console.log('PASS_SUPPLEMENTAL_STRUCTURAL_DRAG',JSON.stringify({surface,kind,preview,result,movement:m.movement}));await screenshot('supplemental-'+kind);
 }
}


async function beginProvisionalGeometryTrace(){
 const p=window.__cellEdit,events=[];
 const rect=n=>{if(!n)return null;const r=n.getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(v=>Math.round(v*10)/10)};
 const geom=()=>{
  const port=p.port(),a=document.activeElement,source=p.find(p.bodyId),row=source?.closest('tr'),tbody=port?.querySelector('tbody'),t=port?.querySelector('table'),outer=port?.closest('.docscroll,.notebody'),scope=source?.closest('[data-table-cell-scope]'),cell=source?.closest('td,th');
  return {port:[port?.clientHeight,port?.clientWidth,port?.scrollHeight,port?.scrollWidth,port?.scrollTop],portBox:rect(port),outer:rect(outer),outerScroll:outer?.scrollHeight,table:rect(t),sourceRow:rect(row),source:rect(source),body:rect(p.editable(p.bodyId)),scope:rect(scope),cell:rect(cell),target:rect(a),caret:p.observe().box,rows:[...tbody?.rows||[]].map(n=>[n.dataset.tableAbsoluteRow||'s',Math.round(n.getBoundingClientRect().top*10)/10,Math.round(n.getBoundingClientRect().height*10)/10]),css:[getComputedStyle(port).maxHeight,getComputedStyle(port).height,getComputedStyle(cell||port).width,getComputedStyle(p.editable(p.bodyId)||port).fontSize],paint:{root:p.root().dataset.structuredViewportPaint,source:source&&getComputedStyle(source).contentVisibility,outside:getComputedStyle(p.find(p.plainId)).contentVisibility,table:getComputedStyle(port.closest('[data-structured-block-id]')).contentVisibility},window:port?.dataset.tableWindow};
 };
 let last='',raf=0;const capture=(kind,extra={})=>{const g=geom(),sig=JSON.stringify(g);if(kind==='frame'&&sig===last)return;last=sig;events.push({kind,time:performance.now(),...g,...extra});};
 const orig=Element.prototype.scrollTo;Element.prototype.scrollTo=function(...args){if(this===p.port())capture('before-scroll',{args});const result=orig.apply(this,args);if(this===p.port())capture('after-scroll');return result;};
 const tick=()=>{capture('frame');raf=requestAnimationFrame(tick)};raf=requestAnimationFrame(tick);capture('origin');
 let stopped=false;
 p.provisionalTrace={events,stop(){if(stopped)return;stopped=true;cancelAnimationFrame(raf);Element.prototype.scrollTo=orig;}};
}

async function runCloseoutOffscreen({run,call,screenshot,surface,reset}){
 await reset('chooser',true);
 await run(completionPrepare,'enter');
 const setup=await run(async()=>{
   const p=window.__cellEdit,port=p.port(),sy=port.getBoundingClientRect().height/port.offsetHeight;
   for(let i=0;i<4;i++){const o=p.observe(),desired=o.clip.bottom-o.box.bottom-2; if(Math.abs(desired)<1)break;port.scrollTop-=desired/sy;await p.frame();}
   const o=p.observe();if(!o.visible||Math.abs(o.clip.bottom-o.box.bottom)>4)throw Error('OFFSCREEN_NEAR_EDGE_SETUP:'+JSON.stringify(o));
   p.completion.before=o;
   return {table:p.tableId,sy,clip:o.clip,before:o.box};
 });
 const start=await run(beginStructuralTravel,'enter');
 await run(beginProvisionalGeometryTrace);
 try{
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
   await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
   const id=await run(async()=>{const p=window.__cellEdit,c=p.completion,deadline=performance.now()+2500;while(p.a.workingRevision===c.working&&performance.now()<deadline)await p.frame();const ref=p.a.findBlockRef(c.before.id),parent=p.a.findBlockRef(c.before.cell).block,newBlock=parent.children[ref.index+1];if(!newBlock||newBlock.id===c.before.id||newBlock.type!=='paragraph'||newBlock.html)throw Error('OFFSCREEN_CANONICAL_CREATE');return newBlock.id;});
   const m=await run(finishStructuralTravel,'enter',id),table=m.movement.find(x=>x.key===setup.table);
   const necessary=Math.max(0,(m.initialBox.bottom-start.origin.clip.bottom)/setup.sy),actual=table?.topAfter-table?.topBefore;
   const exterior=m.movement.filter(x=>x.key!==setup.table);
   const result={surface,necessary,actual,setup,initialBox:m.initialBox,after:m.after,movement:m.movement,trace:m.trace.filter(r=>r.kind!=='frame').slice(0,25)};
   const geometry=await run(()=>{const p=window.__cellEdit;p.provisionalTrace.stop();return p.provisionalTrace.events;});
   const origin=geometry[0],actualWrite=geometry.find(e=>e.kind==='before-scroll'&&e.caret&&Math.abs(e.port[4]-origin.port[4])<=.5&&Math.abs(e.args?.[0]?.top-e.port[4])>.5);
   const independent=actualWrite?Math.max(0,(actualWrite.caret.bottom-start.origin.clip.bottom)/setup.sy):null;
   console.log('PROVISIONAL_GEOMETRY_TRACE',JSON.stringify({surface,events:geometry}));
   if(origin.paint.root!=='auto'||origin.paint.source!=='visible'||origin.paint.table!=='visible'||origin.paint.outside!=='auto'||geometry.some(e=>!e.source||Math.abs(e.source[3]-origin.source[3])>1)||independent===null||Math.abs(actual-independent)>3||Math.abs(independent-necessary)>3)throw Error('TABLE_LAYOUT_AUTHORITY_OR_INDEPENDENT_REVEAL:'+JSON.stringify({paint:origin.paint,heights:geometry.map(e=>e.source?.[3]),actual,independent,necessary}));
   console.log('PASS_TABLE_LAYOUT_AUTHORITY',JSON.stringify({surface,paint:origin.paint,sourceHeight:origin.source[3],independent,actual}));
   console.log('CLOSEOUT_OFFSCREEN_WITNESS',JSON.stringify(result));
   if(!table||necessary<=2||Math.abs(actual-necessary)>3||table.maxY>necessary+3||table.totalY>necessary+4||table.maxX>2||exterior.some(x=>x.missing||x.maxY>2||x.maxX>2))throw Error('OFFSCREEN_MINIMUM_REVEAL:'+JSON.stringify({necessary,actual,movement:m.movement}));
   const inserted=await run(completionEnter);if(inserted.newId!==id)throw Error('OFFSCREEN_WRONG_TARGET');
   await call('Input.insertText',{text:'OFFSCREEN_NATIVE_ZQ'});const persisted=await run(completionEnterText,'OFFSCREEN_NATIVE_ZQ');
   console.log('PASS_CLOSEOUT_OFFSCREEN',JSON.stringify({surface,necessary,actual,provider:persisted.provider,movement:m.movement}));await screenshot('closeout-offscreen');
 }finally{await run(()=>{window.__cellEdit.provisionalTrace?.stop();window.__cellEdit.structuralTravel?.stop();});}
}
async function runCloseoutOcclusion({run,screenshot,surface,reset}){
 await reset('ordinary',false);
 const result=await run(async()=>{
   const p=window.__cellEdit,before=await p.place('comfortable',true),row=p.find(p.bodyId);
   const cover=document.createElement('div');cover.style.cssText='position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.15);pointer-events:auto';document.body.append(cover);
   try{
     const r=row.getBoundingClientRect(),hit=document.elementFromPoint(Math.max(0,r.left+12),Math.max(0,r.top+12));
     const returned=p.policy.revealViewportTarget(row,{scope:p.root(),blockStart:true,margin:0}),after=p.observe();
     if(hit!==cover||returned!==false||after.visible||!p.stable(before,after))throw Error('STRUCTURAL_OCCLUSION_FALSE_PASS:'+JSON.stringify({returned,before,after}));
   }finally{cover.remove();}
   const returned=p.policy.revealViewportTarget(row,{scope:p.root(),blockStart:true,margin:0}),after=p.observe();
   if(!returned||!after.visible||!p.stable(before,after))throw Error('STRUCTURAL_OCCLUSION_RECOVERY');
   return {blockedFalse:true,unblockedTrue:true,movementZero:true};
 });
 console.log('PASS_CLOSEOUT_OCCLUSION',JSON.stringify({surface,...result}));await screenshot('closeout-occlusion-recovered');
}
async function runCloseoutLateImage({run,call,screenshot,surface,reset}){
 const click=async point=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',buttons:0,clickCount:1});};
 for(const stale of [false,true]){
   await reset('ordinary',true);const parent=await run(chooserParent),gap=await run(chooserGap,parent.id,parent.count);await click(gap.point);const option=await run(chooserOption,'image');
   if(!option.available)throw Error('LATE_IMAGE_OPTION');
   await run(()=>{
     const p=window.__cellEdit,descriptor=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'complete'),old=EventTarget.prototype.addEventListener;
     const eligible=image=>image instanceof HTMLImageElement&&image.isConnected&&p.root().contains(image)&&image.closest('.structured-image-frame');
     p.lateImage={captured:null,restore:()=>{Object.defineProperty(HTMLImageElement.prototype,'complete',descriptor);EventTarget.prototype.addEventListener=old;}};
     Object.defineProperty(HTMLImageElement.prototype,'complete',{...descriptor,get:function(){return eligible(this)?false:descriptor.get.call(this);}});
     EventTarget.prototype.addEventListener=function(type,fn,opts){if(type==='load'&&eligible(this)&&typeof fn==='function'&&String(fn).includes('waitingImage')){const operation=p.policy.activeStructuralViewportMutation(p.root());if(operation)p.lateImage.captured={image:this,fn,operation};return;}return old.call(this,type,fn,opts);};
   });
   try{
     const imagePath=createTallImageFile();await call('Page.setInterceptFileChooserDialog',{enabled:true});await click(option);
     const {root}=await call('DOM.getDocument',{}),{nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector:'body > input[type=file][hidden][accept*="image/"]'});
     if(!nodeId)throw Error('LATE_IMAGE_NATIVE_PICKER');await call('DOM.setFileInputFiles',{nodeId,files:[imagePath]});
     const created=await run(chooserCheck,'image',false);
     const prepared=await run(async()=>{const p=window.__cellEdit,l=p.lateImage;const deadline=performance.now()+1200;while(!l.captured&&performance.now()<deadline)await p.frame();l.restore();if(!l.captured)throw Error('LATE_IMAGE_CALLBACK_NOT_CAPTURED');const op=l.captured.operation;if(!op)throw Error('LATE_IMAGE_INITIAL_OPERATION_MISSING');l.operation=op;const remaining=Math.max(0,op.expires-performance.now()+75);await new Promise(r=>setTimeout(r,remaining));if(p.policy.activeStructuralViewportMutation(p.root()))throw Error('LATE_IMAGE_LEASE_NOT_EXPIRED');return {id:op.targetId,epoch:op.epoch,revision:op.revision};});
     if(prepared.id!==created.id)throw Error('LATE_IMAGE_WRONG_ID');
     if(stale){const at=await run(()=>{const p=window.__cellEdit,r=p.port().getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+Math.min(r.height/2,150)};});await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:at.x,y:at.y,deltaX:0,deltaY:90});await run(()=>window.__cellEdit.frame());}
     const receipt=await run(async stale=>{
       const p=window.__cellEdit,l=p.lateImage,port=p.port(),before={top:port.scrollTop,left:port.scrollLeft},epoch=p.policy.viewportIntentEpoch(document);
       l.captured.fn.call(l.captured.image,new Event('load'));
       const active=p.policy.activeStructuralViewportMutation(p.root());await p.frame();await p.frame();const after={top:port.scrollTop,left:port.scrollLeft};
       if(stale){if(active||epoch===l.operation.epoch||Math.abs(after.top-before.top)>2||Math.abs(after.left-before.left)>2)throw Error('LATE_IMAGE_STALE_REARM');}
       else if(!active||active===l.operation||!active.lateResume||active.targetId!==l.operation.targetId||active.revision!==l.operation.revision||epoch!==l.operation.epoch||Math.abs(after.top-before.top)>2||Math.abs(after.left-before.left)>2)throw Error('LATE_IMAGE_OWNED_REARM:'+JSON.stringify({active:!!active,before,after,epoch}));
       return {stale,resumed:!!active,before,after,provider:await p.save(),controlledCallbackDelay:true};
     },stale);
     console.log('PASS_CLOSEOUT_LATE_IMAGE',JSON.stringify({surface,...receipt}));await screenshot('closeout-late-image-'+stale);
   }finally{await call('Page.setInterceptFileChooserDialog',{enabled:false});await run(()=>window.__cellEdit.lateImage?.restore());}
 }
}

async function runCreationCamera({run,call,screenshot,surface,reset}){
 const failures=[];
 const witness=async(name,fn)=>{try{await fn();}catch(e){failures.push({name,error:String(e.message||e).slice(0,6000)});console.log('FAIL_CREATION_SUBSCOPE',JSON.stringify({surface,name,error:String(e.message||e).slice(0,6000)}));}};
 await witness('enter-travel',()=>runStructuralTravel({run,call,screenshot,surface,reset}));
 if(['library','learn','quick'].includes(surface))await witness('offscreen-minimum',()=>runCloseoutOffscreen({run,call,screenshot,surface,reset}));
 if(surface==='library'){await witness('structural-occlusion',()=>runCloseoutOcclusion({run,screenshot,surface,reset}));await witness('late-image-lease',()=>runCloseoutLateImage({run,call,screenshot,surface,reset}));}
 await witness('structural-routes',()=>runStructuralRoutes({run,call,screenshot,surface,reset}));
 await witness('active-edge-drag',()=>runActiveEdgeDrag({run,call,screenshot,surface,reset}));
 if(surface==='library')await witness('supplemental-structural-drag',()=>runSupplementalStructuralDrag({run,call,screenshot,surface,reset}));
 if(surface==='library'||surface==='learn')await witness('wide-structural-window',()=>runWideStructuralWindow({run,call,screenshot,surface,reset}));
 const click=async p=>{await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y});await call('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',buttons:0,clickCount:1});};
 const key=async(key,code,vk,text)=>{await call('Input.dispatchKeyEvent',{type:'keyDown',key,code,text,unmodifiedText:text,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk});};
 await witness('outside-creation',async()=>{
 await reset('ordinary',true);await run(outsideCreationPrepare);await key('Enter','Enter',13,'\r');
 const enter=await run(outsideCreationCheck,'enter');console.log('PASS_OUTSIDE_CREATION_ENTER',JSON.stringify({surface,...enter}));await screenshot('outside-creation-enter');
 await run(outsideReplacePrepare,enter.id);await key('/','Slash',191,'/');
 let option=await run(chooserOption,'h2');if(!option.available)throw Error('OUTSIDE_REPLACE_OPTION');await click(option);
 console.log('PASS_OUTSIDE_CREATION_REPLACE',JSON.stringify({surface,...await run(outsideCreationCheck,'replace',enter.id)}));await screenshot('outside-creation-replace');
 await reset('ordinary',true);await click(await run(outsideGapPrepare));option=await run(chooserOption,'paragraph');if(!option.available)throw Error('OUTSIDE_GAP_OPTION');await click(option);
 console.log('PASS_OUTSIDE_CREATION_GAP',JSON.stringify({surface,...await run(outsideCreationCheck,'gap')}));await screenshot('outside-creation-gap');
 });
 // Existing table-cell chooser and native typing are retained as affected
 // shared-consumer regressions rather than replaying unrelated suites.
 await witness('long-cell-inspector',async()=>{await reset('chooser',true);await runInspectorChooser({run,call,screenshot,surface});});
 if(failures.length)throw Error('CREATION_CAMERA_SCOPE_REMAINS:'+JSON.stringify(failures));
 console.log('PASS_CREATION_CAMERA_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA,provider:'ISOLATED_OFFICIAL_SQLITE'}));
}

export async function runCellEditCamera({run,call,navigate,seedStructuredPair,noteGutterOpen}){
 const surface=process.env.CEP_OWNER_ACK_SURFACE||'library';
 const config={library:['en',1,1440,1000,true],learn:['ar',1.25,900,800,true],sticky:['en',1,1440,1000,false],manager:['ar',1.25,1440,1000,false],quick:['en',1,900,800,false]}[surface];
 if(!config)throw Error('UNKNOWN_CELL_EDIT_SURFACE:'+surface);
 const [locale,scale,width,height,virtualized]=config,pair=await run(seedStructuredPair);
 await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
 let noteId=null;if(surface==='library'||surface==='learn')await navigate(surface,pair[surface]);else{if(surface==='manager')await navigate('shell','notes');else await navigate('library',pair.library);noteId=(await run(noteGutterOpen,surface)).id;}
 const fixture=await run(installEditFixture,noteId,locale,scale,virtualized,['inspector','inspector-extended','inspector-remaining'].includes(process.env.CEP_CELL_EDIT_KEYS)?'chooser':'ordinary');console.log('CELL_EDIT_FIXTURE',JSON.stringify({surface,fixture,candidate:process.env.GITHUB_SHA}));
 const evidence=join(process.env.RUNNER_TEMP||'.','cep-cell-edit-evidence');mkdirSync(evidence,{recursive:true});
 const screenshot=async label=>{const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(join(evidence,surface+'-'+label+'.png'),Buffer.from(data,'base64'));};
 if(process.env.CEP_CELL_EDIT_KEYS==='supplemental-structural-drag'){await runSupplementalStructuralDrag({run,call,screenshot,surface,reset:(variant,virt)=>run(installEditFixture,noteId,locale,scale,virt,variant)});return;}
 else if(process.env.CEP_CELL_EDIT_KEYS==='creation-camera'){await runCreationCamera({run,call,screenshot,surface,reset:(variant,virt)=>run(installEditFixture,noteId,locale,scale,virt,variant)});return;}
 if(process.env.CEP_CELL_EDIT_KEYS==='provisional-trace'){await runCloseoutOffscreen({run,call,screenshot,surface,reset:(variant,virt)=>run(installEditFixture,noteId,locale,scale,virt,variant)});return;}
 if(process.env.CEP_CELL_EDIT_KEYS==='inspector-residual'){await runInspectorResidual({run,call,screenshot,surface,reset:(variant,virt)=>run(installEditFixture,noteId,locale,scale,virt,variant)});return;}
 if(['inspector-extended','inspector-remaining'].includes(process.env.CEP_CELL_EDIT_KEYS)){await runInspectorExtended({run,call,screenshot,surface,reset:()=>run(installEditFixture,noteId,locale,scale,virtualized,'chooser')});return;}
 if(process.env.CEP_CELL_EDIT_KEYS==='inspector'){await runInspectorChooser({run,call,screenshot,surface});return;}
 if(process.env.CEP_CELL_EDIT_KEYS==='notes-final'){
   const failures=[];
   if(surface!=='sticky')try{await runCompletionCases({run,call,screenshot,surface,reset:()=>run(installEditFixture,noteId,locale,scale,false)});}catch(e){failures.push(String(e.message||e));}
   try{await runEdgeCases({run,call,screenshot,surface,navigate,noteId,libraryId:pair.library,reset:variant=>run(installEditFixture,noteId,locale,scale,variant!=='complex',variant)});}catch(e){failures.push(String(e.message||e));}
   if(failures.length)throw Error('NOTE_FINAL_REMAINS:'+JSON.stringify(failures));console.log('PASS_NOTE_FINAL_SCOPE',JSON.stringify({surface,candidate:process.env.GITHUB_SHA}));return;
 }
 if(['edges','resume-trace','quick-overlap'].includes(process.env.CEP_CELL_EDIT_KEYS)){await runEdgeCases({run,call,screenshot,surface,navigate,reset:variant=>run(installEditFixture,noteId,locale,scale,variant==='complex'?false:virtualized,variant)});return;}
 if(['completion','empty-composition'].includes(process.env.CEP_CELL_EDIT_KEYS)){await runCompletionCases({run,call,screenshot,surface,reset:()=>run(installEditFixture,noteId,locale,scale,virtualized)});return;}
 if(process.env.CEP_CELL_EDIT_KEYS==='final-virtual'){const errors=[];try{await runKeyCases(run,call,screenshot,surface);}catch(e){errors.push('keys: '+String(e.message||e));console.log('FAIL_FINAL_VIRTUAL_KEYS',JSON.stringify({surface,error:String(e.message||e)}));}try{await run(installEditFixture,noteId,locale,scale,true);await runQueueRace({run,call,screenshot,surface});}catch(e){errors.push('race: '+String(e.message||e));console.log('FAIL_FINAL_VIRTUAL_RACE',JSON.stringify({surface,error:String(e.message||e)}));}if(errors.length)throw Error('FINAL_VIRTUAL_REMAINS:'+JSON.stringify(errors));return;}
 if(['1','breaks','enter-trace'].includes(process.env.CEP_CELL_EDIT_KEYS)){await runKeyCases(run,call,screenshot,surface);return;}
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
