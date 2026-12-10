// Actual StickyNoteEditorSurface on all three entry routes. All geometry is
// observed in the mounted host, never supplied by a scratch DOM.
export async function noteGutterOpen(kind){
 const f=window.CEPFoundation,{api,notesCatalog,noteRuntime}=f;
 const wait=async test=>{for(let i=0;i<120;i++){const value=test();if(value)return value;await new Promise(r=>setTimeout(r,30));}throw Error('NOTE_GUTTER_MOUNT_TIMEOUT:'+kind);};
 let id;
 if(kind==='sticky'){id=await notesCatalog.create();}
 else{
  if(kind==='quick')await f.notesManager.quick();
  const selector=kind==='manager'?'#notesManager [data-notes-action="new"]':'#quickNotesPane [data-notes-new]',before=new Set(Object.keys(api.state.notes)),button=await wait(()=>document.querySelector(selector));
  button.click();id=await wait(()=>Object.keys(api.state.notes).find(id=>!before.has(id)&&noteRuntime.has(id)&&noteRuntime.documentAdapter(id).persistence&&!f.notesManager.busy));
 }
 const root=await wait(()=>document.querySelector('[data-note-id="'+CSS.escape(id)+'"] .noteeditor[data-unified-editor]'));
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 if(!root.isConnected)throw Error('NOTE_EDITOR_NOT_CONNECTED');
 globalThis.__ownerNoteGutter={kind,id,adapter:noteRuntime.documentAdapter(id)};
 return {kind,id,documentId:noteRuntime.documentAdapter(id).identity().id};
}
export async function noteGutterSetup(config){
 const f=window.CEPFoundation,p=globalThis.__ownerNoteGutter,a=p.adapter,{createStructuredTable}=await import('/foundation/structured/table.js'),{structuredBlockSideGutter}=await import('/foundation/collection/collection-marquee-bridge.js');
 const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 f.preferences.setMany({locale:config.locale,chromeDirection:config.locale==='ar'?'rtl':'ltr',scale:config.scale},'global');
 f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
 const id='note-gutter-'+crypto.randomUUID(),ids=[id+'-a',id+'-b',id+'-c'],table=createStructuredTable(id+'-table',{rows:2,columns:2});table.table.columns.forEach(c=>c.size=64);
 a.transact('Isolated note-side gesture fixture',doc=>{doc.blocks=[...ids.map((id,i)=>({id,type:'paragraph',html:config.locale==='ar'?'نص '+i:'Note block '+i,indent:2,dir:config.locale==='ar'?'rtl':'ltr'})),table];});
 f.api.syncNoteFromCanonical(p.id);f.api.renderNotes();await settle();
 const root=document.querySelector('[data-note-id="'+CSS.escape(p.id)+'"] .noteeditor'),row=id=>root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]'),body=id=>row(id)?.querySelector(':scope > .blockcontent > .blockbody');
 if(!root||!body(ids[0])||!body(ids[1]))throw Error('NOTE_GUTTER_REAL_ROWS_MISSING');
 root.scrollTop=0;root.scrollLeft=0;body(ids[0]).scrollIntoView({block:'center',inline:'nearest'});root.focus({preventScroll:true});document.getSelection()?.removeAllRanges();a.selection.clear();await settle();
 const b0=body(ids[0]).getBoundingClientRect(),b1=body(ids[1]).getBoundingClientRect(),r=root.getBoundingClientRect(),y=Math.round((b0.top+b0.bottom)/2),left=config.side==='left',startCandidates=[];
 const forbidden='button,input,select,textarea,a,summary,[role=button],[contenteditable=true],[data-structured-editable],[data-editable-block],[data-structured-block-handle],[data-structured-table],[data-image-resize],[data-input-owner]';
 for(let delta=2;delta<=Math.ceil(r.width);delta+=2){
  const x=Math.round(left?b0.left-delta:b0.right+delta);if(x<Math.max(2,r.left+1)||x>Math.min(innerWidth-2,r.right-1)||y<r.top||y>=r.bottom)continue;
  const hit=document.elementFromPoint(x,y);if(!hit||!root.contains(hit)||hit.closest(forbidden)||hit.closest('[hidden],[inert]'))continue;
  if(!hit.closest('[data-structured-block-id]')||structuredBlockSideGutter(root,hit,{clientX:x,clientY:y}))startCandidates.push({x,y,hit:hit.tagName+'.'+String(hit.className).slice(0,100)});
 }
 const start=startCandidates[0],end={x:Math.round((b1.left+b1.right)/2),y:Math.round((b1.top+b1.bottom)/2)};
 if(!start||end.y>=r.bottom)throw Error('NOTE_GUTTER_PHYSICAL_SIDE_UNAVAILABLE:'+JSON.stringify({kind:p.kind,config,root:r.toJSON(),first:b0.toJSON(),second:b1.toJSON()}));
 const other=f.structured&&f.structured!==a?{adapter:f.structured,revision:f.structured.workingRevision,blocks:JSON.stringify(f.structured.snapshot().blocks)}:null,events=[];
 root.addEventListener('pointerdown',e=>{if(e.isTrusted)events.push({x:e.clientX,y:e.clientY,at:performance.now()});},{capture:true,once:true});
 Object.assign(p,{root,ids,table,config,start,end,events,other,pin:{revision:a.workingRevision,blocks:JSON.stringify(a.snapshot().blocks)}});
 globalThis.__ownerMarquee={a,ids,table,root,config};
 return {kind:p.kind,config,start:{x:start.x,y:start.y},end,hit:start.hit,root:r.toJSON(),body:b0.toJSON()};
}
export async function noteGutterCheckPreview(){
 const p=globalThis.__ownerNoteGutter,overlay=document.querySelector('[data-marquee-overlay="StructuredBlockMarquee"]');
 if(!overlay||overlay.getBoundingClientRect().width<=1||p.events.length!==1)throw Error('NOTE_GUTTER_NO_REAL_OVERLAY:'+JSON.stringify({kind:p.kind,events:p.events,selection:p.adapter.selectedFragmentIdentity()}));
 return {active:true};
}
export async function noteGutterFinish(cancelled=false){
 const p=globalThis.__ownerNoteGutter,{adapter:a,root,ids,pin,other}=p,actual=a.selectedFragmentIdentity().blockIds,expected=cancelled?[]:ids.slice(0,2);
 if(actual.length!==expected.length||!expected.every(id=>actual.includes(id))||a.workingRevision!==pin.revision||JSON.stringify(a.snapshot().blocks)!==pin.blocks||document.querySelector('[data-marquee-overlay="StructuredBlockMarquee"]')||other&&(other.adapter.workingRevision!==other.revision||JSON.stringify(other.adapter.snapshot().blocks)!==other.blocks))throw Error('NOTE_GUTTER_EXACT_SELECTION:'+JSON.stringify({kind:p.kind,actual,expected,events:p.events,config:p.config}));
 if(!cancelled){root.focus({preventScroll:true});const style=getComputedStyle(root),marked=expected.map(id=>root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]')?.dataset.selected);if(style.outlineStyle!=='none'||style.boxShadow!=='none'||marked.some(value=>value!=='true'))throw Error('NOTE_GUTTER_OUTER_FRAME_OR_LOCAL_MARK:'+JSON.stringify({outline:style.outlineStyle,shadow:style.boxShadow,marked}));}
 return {kind:p.kind,config:p.config,cancelled,selected:actual,exact:true,contentUnchanged:true,otherOwnerUnchanged:true,msIncludingCDP:Math.round((performance.now()-p.events[0].at)*10)/10};
}
export async function noteDeferredPasteSetup(){
 const p=globalThis.__ownerNoteGutter,{adapter:a,root}=p,f=window.CEPFoundation;
 const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const marker='note-deferred-'+crypto.randomUUID(),blocks=Array.from({length:90},(_,i)=>({id:marker+'-'+i,type:'paragraph',html:'Scroll proof '+i}));
 a.transact('Isolated note scroll/focus fixture',doc=>{doc.blocks=blocks;});f.api.syncNoteFromCanonical(p.id);f.api.renderNotes();await settle();
 const source=root.querySelector('[data-structured-block-id="'+CSS.escape(blocks[4].id)+'"]');
 source.scrollIntoView({block:'nearest',inline:'nearest'});document.getSelection()?.removeAllRanges();a.selectBlocks([blocks[4].id]);root.focus({preventScroll:true});await settle();
 const {captureEditorViewport}=await import('/foundation/structured/viewport-anchor.js'),viewport=captureEditorViewport(root);
 const scrollOwner=viewport.owners.find(x=>root.closest('.stickynote').contains(x.element)&&x.element.scrollHeight>x.element.clientHeight)?.element;
 if(!scrollOwner)throw Error('NOTE_ROOT_SCROLL_OWNER_NOT_CAPTURED:'+JSON.stringify({root:{height:root.clientHeight,scrollHeight:root.scrollHeight,overflow:getComputedStyle(root).overflowY},owners:viewport.owners.map(x=>({tag:x.element.tagName,cl:x.element.className,height:x.element.clientHeight,scrollHeight:x.element.scrollHeight,overflow:getComputedStyle(x.element).overflowY})),blocks:root.querySelectorAll('[data-structured-block-id]').length}));
 p.scrollOwner=scrollOwner;
 const original=a.pastePortableRich,old=a.workingRevision,text='Exact deferred paste '+marker;
 let release;const gate=new Promise(r=>release=r);const deferred={original,release,old,text,entered:false};
 p.deferred=deferred;
 a.pastePortableRich=function(...args){const result=original.apply(this,args);return Promise.resolve(result).then(value=>{deferred.result=value;deferred.entered=true;return gate.then(()=>value);});};
 await navigator.clipboard.writeText(text);delete root.dataset.clipboardReceipt;delete root.dataset.clipboardError;
 return {scrollOwnerCaptured:true,old,rootScroll:scrollOwner.scrollTop};
}
export async function noteDeferredPasteMoveFocus(){
 const p=globalThis.__ownerNoteGutter,{adapter:a,root,deferred:d}=p;
 for(let i=0;i<150&&!d.entered;i++)await new Promise(r=>setTimeout(r,20));
 if(!d.entered||!d.result?.inserted?.length||a.workingRevision!==d.old+1){d.release();a.pastePortableRich=d.original;throw Error('NOTE_DEFERRED_NATIVE_PASTE_NOT_ENTERED:'+JSON.stringify({entered:d.entered,revision:a.workingRevision,result:d.result}));}
 const focus=root.closest('.stickynote').querySelector('[data-note-title]');if(!focus){d.release();a.pastePortableRich=d.original;throw Error('NOTE_DEFERRED_TITLE_MISSING');}
 p.scrollOwner.scrollTop=Math.floor((p.scrollOwner.scrollHeight-p.scrollOwner.clientHeight)*.7);focus.focus({preventScroll:true});d.focus=focus;d.scroll=p.scrollOwner.scrollTop;d.release();
 return {focus:focus.getAttribute('data-note-title'),scroll:d.scroll,entered:true,inserted:d.result.inserted};
}
export async function noteDeferredPasteFinish(){
 const p=globalThis.__ownerNoteGutter,{adapter:a,root,deferred:d}=p;
 try{
  for(let i=0;i<150&&root.dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED';i++)await new Promise(r=>setTimeout(r,20));
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const inserted=a.findBlockRef(d.result.inserted[0])?.block;
  if(root.dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED'||document.activeElement!==d.focus||Math.abs(p.scrollOwner.scrollTop-d.scroll)>2||a.workingRevision!==d.old+1||!inserted?.html?.includes(d.text))throw Error('NOTE_DEFERRED_PASTE_STOLE_VIEWPORT:'+JSON.stringify({kind:p.kind,receipt:root.dataset.clipboardReceipt,active:document.activeElement?.outerHTML?.slice(0,200),scroll:p.scrollOwner.scrollTop,expected:d.scroll,revision:a.workingRevision,inserted}));
  const saved=await window.CEPFoundation.notesCatalog.save(p.id),read=await a.persistence.client.readDocument(a.identity().id);
  if(!saved.persisted||!read.ok||!read.document.blocks.some(b=>b.id===inserted.id&&b.html===inserted.html))throw Error('NOTE_DEFERRED_PASTE_DURABLE_READBACK');
  return {kind:p.kind,focusRetained:true,scrollRetained:true,exactMutation:true,readback:true,revision:read.revisionId};
 }finally{a.pastePortableRich=d.original;d.release();}
}
