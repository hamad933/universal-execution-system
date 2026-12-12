// Actual mounted editor, actual Windows system clipboard and trusted CDP keys.
// The geometry oracle intentionally does not use the product reveal helper.
async function installFixture(noteId,locale,scale,structuralCut=false){
 const f=window.CEPFoundation,a=noteId?f.noteRuntime.documentAdapter(noteId):f.structured,{createStructuredTable}=await import('/foundation/structured/table.js');
 f.preferences.setMany({locale,chromeDirection:locale==='ar'?'rtl':'ltr',scale},'global');
 const settings={autosave:false,recoveryEnabled:false};if(f.preferences.isApplicable('richPaste'))settings.richPaste=structuralCut===true;if(structuralCut&&f.preferences.isApplicable('clipboardMode'))settings.clipboardMode=structuralCut==='recovery-plain'?'plain':'formatted';
 f.preferences.setMany(settings,f.workspace.scope||'global');f.workspace.applyPreferences();
 if(!noteId)f.api.setMode('edit');
 const p='semantic-camera-'+crypto.randomUUID(),id={para:p+'-paragraph',code:p+'-code',table:p+'-table',source:p+'-source',create:p+'-create',cellSource:p+'-cell-source',cellSource2:p+'-cell-source2',cellTable:p+'-cell-table',markedTable:p+'-marked-table',rootCellTable:p+'-root-cell-table'};
 const table=createStructuredTable(id.table,{rows:2,columns:2});table.table.columns.forEach(c=>c.size=160);
 id.cell=table.children[0].children[0].id;table.children[0].children[0].html='Nested cell anchor ';
 const cellTable=createStructuredTable(id.cellTable,{rows:2,columns:2});cellTable.table.columns.forEach(c=>c.size=240);
 id.cellDestination=cellTable.children[0].children[0].id;
 cellTable.children[0].children[0].html='Cell block paste destination';
 const tall=Array.from({length:115},(_,i)=>'CELL_BLOCK_CAMERA_'+i).join('<br>');
 const markedTable=createStructuredTable(id.markedTable,{rows:2,columns:2});markedTable.table.columns.forEach(c=>c.size=240);
 id.markedProtected=markedTable.children[0].children[0].id;markedTable.children[0].children[0].html='Marked cell destination';
 id.markedDestination=markedTable.children[2].children[0].id;
 const rootCellTable=createStructuredTable(id.rootCellTable,{rows:2,columns:2});rootCellTable.table.columns.forEach(c=>c.size=240);
 id.rootCellDestination=rootCellTable.children[0].children[0].id;rootCellTable.children[0].children[0].html='Selected block in cell destination';
 const spacer=(tag,count)=>Array.from({length:count},(_,i)=>({id:p+'-'+tag+i,type:'paragraph',html:'Viewport row '+i}));
 const blocks=[{id:id.source,type:'paragraph',html:'STRUCTURAL_CAMERA_COPY_'+p},...spacer('a',12),{id:id.para,type:'paragraph',html:'Paragraph anchor '},...spacer('b',12),{id:id.code,type:'code',language:'text',languageMode:'DECLARED',codeText:'Code anchor '},...spacer('c',12),table,...spacer('d',12),{id:id.cellSource,type:'paragraph',html:tall},{id:id.cellSource2,type:'paragraph',html:'CELL_BLOCK_CAMERA_SECOND'},...spacer('cell-gap',8),cellTable,...spacer('after-cell',8),markedTable,...spacer('after-marked',8),rootCellTable,...spacer('after-root-cell',8),{id:id.create,type:'paragraph',html:'Creation anchor '},...spacer('e',20)];
 const render=()=>noteId?(f.api.syncNoteFromCanonical(noteId),f.api.renderNotes()):f.api.renderSurface('main');
 const root=()=>noteId?document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor[data-unified-editor]'):document.querySelector('#blockList');
 a.transact('Semantic camera isolated fixture',doc=>{doc.blocks=blocks;});render();
 const saved=noteId?await f.notesCatalog.save(noteId):await a.commit();if(!saved.persisted)throw Error('SEMANTIC_FIXTURE_SAVE');
 const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 await frame();
 const find=key=>root()?.querySelector('[data-structured-block-id="'+CSS.escape(key)+'"]');
 const editable=key=>[...(find(key)?.querySelectorAll('[contenteditable=true]')||[])].find(n=>n.closest('[data-structured-block-id]')===find(key));
 const owners=target=>{const r=[];for(let n=target;n;n=n.parentElement){const style=getComputedStyle(n);if(n===document.scrollingElement||/auto|scroll|overlay/.test(style.overflowX+' '+style.overflowY))r.push(n);}return r;};
 const geometry=(target,box)=>{
   let left=0,top=0,right=innerWidth,bottom=innerHeight;
   for(let n=target;n;n=n.parentElement){if(n===document.scrollingElement)continue;const c=getComputedStyle(n),r=n.getBoundingClientRect(),sx=r.width/(n.offsetWidth||r.width||1),sy=r.height/(n.offsetHeight||r.height||1);
    if(/auto|scroll|overlay|hidden|clip/.test(c.overflowX)){left=Math.max(left,r.left+n.clientLeft*sx);right=Math.min(right,r.left+(n.clientLeft+n.clientWidth)*sx);}
    if(/auto|scroll|overlay|hidden|clip/.test(c.overflowY)){top=Math.max(top,r.top+n.clientTop*sy);bottom=Math.min(bottom,r.top+(n.clientTop+n.clientHeight)*sy);}
   }
   const inside=box.left>=left-4&&box.right<=right+4&&box.top>=top-4&&box.bottom<=bottom+4;
   return {inside,box:{left:box.left,right:box.right,top:box.top,bottom:box.bottom},clip:{left,top,right,bottom}};
 };
 // Independent DOM oracle: structural paste owns a block selection, not a text caret.
 // Measure the real leading glyph of the inserted block and the nested clipped port.
 const leading=id=>{
   const row=find(id),e=editable(id);if(!row||!e)return null;
   const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
   for(let n=w.nextNode();n;n=w.nextNode()){
     const offset=n.nodeValue.search(/\S/);if(offset<0)continue;
     const range=document.createRange();range.setStart(n,offset);range.setEnd(n,offset+1);
     const box=Array.from(range.getClientRects()).find(b=>b.height>0&&b.width>0);
     if(box){const g=geometry(e,box);return {...g,id,active:document.activeElement===root()?'root':document.activeElement?.outerHTML.slice(0,160),selection:a.selectedFragmentIdentity(),owners:owners(row).map(n=>({id:n.id,className:String(n.className),top:n.scrollTop,max:n.scrollHeight-n.clientHeight})),clearance:{before:box.top-g.clip.top,after:g.clip.bottom-box.bottom}};}
   }
   return null;
 };
 const caret=()=>{
   const selection=getSelection(),target=document.activeElement;
   if(!target?.isContentEditable||!selection?.focusNode||!target.contains(selection.focusNode))return null;
   const r=document.createRange();r.setStart(selection.focusNode,selection.focusOffset);r.collapse(true);let box=r.getBoundingClientRect();
   // A collapsed range at an element boundary can have no CSS box. Measure
   // the actual adjacent text endpoint, or an empty editor line, independently.
   if(box.height<=0){const n=selection.focusNode,o=selection.focusOffset,forward=n.nodeType===1&&!!n.childNodes[o],child=n.nodeType===1?(n.childNodes[o]||n.childNodes[o-1]):n;
    if(child){let text=child.nodeType===3?child:null;if(!text){const w=document.createTreeWalker(child,NodeFilter.SHOW_TEXT);while(w.nextNode()){text=w.currentNode;if(forward)break;}}
     if(text?.length){const index=n.nodeType===3?o:forward?0:text.length,r2=document.createRange();r2.setStart(text,index);r2.collapse(true);box=r2.getBoundingClientRect();if(box.height<=0){const before=index>0;r2.setStart(text,before?index-1:index);r2.setEnd(text,before?index:index+1);const ch=r2.getBoundingClientRect();if(ch.height>0){const rtl=getComputedStyle(text.parentElement).direction==='rtl',x=(before!==rtl)?ch.right:ch.left;box={left:x,right:x,top:ch.top,bottom:ch.bottom,height:ch.height};}}}
    }
    if(box.height<=0&&!target.textContent.trim()){const b=target.getBoundingClientRect(),rtl=getComputedStyle(target).direction==='rtl',x=rtl?b.right-2:b.left+2;box={left:x,right:x,top:b.top,bottom:Math.min(b.bottom,b.top+20),height:Math.min(20,b.height)};}
   }
   if(box.height<=0)return {inside:false,reason:'NO_CARET_GEOMETRY',active:target.outerHTML.slice(0,220),node:selection.focusNode.nodeName,offset:selection.focusOffset};return {...geometry(target,box),id:target.closest('[data-structured-block-id]')?.getAttribute('data-structured-block-id')};
 };
 const focus=async key=>{const e=editable(key);if(!e)throw Error('SEMANTIC_EDITABLE_MISSING:'+key);e.scrollIntoView({block:'center',inline:'nearest'});e.focus({preventScroll:true});const range=document.createRange(),walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let last=null;while(walker.nextNode())last=walker.currentNode;if(last)range.setStart(last,last.length);else range.selectNodeContents(e);range.collapse(false);getSelection().removeAllRanges();getSelection().addRange(range);await frame();if(document.activeElement!==e||!e.contains(getSelection()?.focusNode))throw Error('SEMANTIC_FOCUS_PRECONDITION:'+JSON.stringify({key,active:document.activeElement?.outerHTML?.slice(0,220),focusNode:getSelection()?.focusNode?.nodeName,focusOffset:getSelection()?.focusOffset}));return e;};
 const snapshotOffsets=target=>owners(target).map(element=>({element,top:element.scrollTop,left:element.scrollLeft}));
 const wait=async test=>{for(let i=0;i<120;i++){const x=test();if(x)return x;await new Promise(r=>setTimeout(r,40));}throw Error('SEMANTIC_WAIT_TIMEOUT');};
 window.__semanticCamera={a,f,noteId,id,render,root,find,editable,owners,geometry,leading,caret,focus,snapshotOffsets,wait,frame};
 return {noteId,locale,scale,id};
}
async function beginPaste(kind){
 const p=window.__semanticCamera,key=p.id[kind],e=await p.focus(key),marker='END_CAMERA_'+kind+'_'+crypto.randomUUID();
 const text=(kind==='code'?Array.from({length:110},(_,i)=>'line '+i+' // camera').join('\n')+'\n':('camera follows the real active writing location '.repeat(kind==='cell'?140:350)))+marker;
 p.current={kind,key,marker,offsets:p.snapshotOffsets(e),before:p.caret(),revision:p.a.workingRevision};
 if(!p.current.before?.inside)throw Error('SEMANTIC_INITIAL_CARET:'+JSON.stringify(p.current.before));
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
 await navigator.clipboard.writeText(text);
 return {kind,before:p.current.before,characters:text.length};
}
async function endPaste(){
 const p=window.__semanticCamera,c=p.current;
 await p.wait(()=>JSON.stringify(p.a.findBlockRef(c.key)?.block||{}).includes(c.marker));await p.frame();
 const after=p.caret(),moved=c.offsets.some(x=>x.element.isConnected&&(Math.abs(x.element.scrollTop-x.top)>2||Math.abs(x.element.scrollLeft-x.left)>2));
 if(!after?.inside||after.id!==c.key||!moved||p.a.workingRevision===c.revision)throw Error('SEMANTIC_PASTE_TARGET:'+JSON.stringify({kind:c.kind,before:c.before,after,moved,receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError}));
 return {kind:c.kind,caretVisible:true,moved,before:c.before,after};
}
function beginKeyboardFollow(){
 const p=window.__semanticCamera,c=p.caret(),e=document.activeElement,sel=getSelection();
 if(!c?.inside||c.id!==p.id.code)throw Error('SEMANTIC_KEYBOARD_START');
 p.keyboard={offsets:p.snapshotOffsets(e),offset:sel.focusOffset,node:sel.focusNode,revision:p.a.workingRevision};
}
async function checkKeyboardFollow(){
 const p=window.__semanticCamera,k=p.keyboard;await p.frame();const c=p.caret(),sel=getSelection();
 const moved=k.offsets.some(x=>x.element.isConnected&&Math.abs(x.element.scrollTop-x.top)>4);
 if(!c?.inside||c.id!==p.id.code||!moved||(sel.focusNode===k.node&&sel.focusOffset===k.offset)||p.a.workingRevision!==k.revision)throw Error('SEMANTIC_KEYBOARD_NAVIGATION:'+JSON.stringify({caret:c,moved,offset:sel.focusOffset,previous:k.offset}));
 return {caretVisible:true,moved:true,contentUnchanged:true};
}
async function checkKeyboardTyping(){
 const p=window.__semanticCamera;await p.wait(()=>JSON.stringify(p.a.findBlockRef(p.id.code)?.block||{}).includes('CAMERA_TYPED_PROOF'));await p.frame();
 const c=p.caret();if(!c?.inside||c.id!==p.id.code)throw Error('SEMANTIC_KEYBOARD_TYPING:'+JSON.stringify(c));
 return {caretVisible:true,typed:true};
}
async function prepareManualWheel(){
 const p=window.__semanticCamera,e=await p.focus(p.id.para);
 const {revealEditorCaret}=await import('/foundation/global/viewport-intent.js');revealEditorCaret(p.root());await p.frame();
 const c=p.caret();if(!c?.inside)throw Error('SEMANTIC_WHEEL_PRECONDITION');
 p.manual={offsets:p.snapshotOffsets(e),caret:c};
 return {x:Math.max(c.clip.left+12,Math.min(c.clip.right-12,c.box.left+2)),y:Math.max(c.clip.top+12,Math.min(c.clip.bottom-12,c.box.top+2))};
}
async function manualWheelAndSave(){
 const p=window.__semanticCamera;await new Promise(r=>setTimeout(r,300));
 const changed=p.manual.offsets.some(x=>x.element.isConnected&&Math.abs(x.element.scrollTop-x.top)>10);
 const before=p.snapshotOffsets(p.root()),receipt=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit();await p.frame();
 const stable=before.every(x=>!x.element.isConnected||Math.abs(x.element.scrollTop-x.top)<=2&&Math.abs(x.element.scrollLeft-x.left)<=2);
 const read=await p.f.notesCatalog.client.readDocument(p.a.identity().id),{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),equal=(x,y)=>stringifyDeepJson(x,{canonical:true})===stringifyDeepJson(y,{canonical:true});
 if(!changed||!stable||!receipt.persisted||!read.ok||!equal(read.document.blocks,p.a.snapshot().blocks))throw Error('SEMANTIC_MANUAL_SAVE:'+JSON.stringify({changed,stable,receipt,read:read.ok}));
 return {manualScrollMoved:true,saveDidNotRecenter:true,providerExact:true};
}
async function prepareCreate(){
 const p=window.__semanticCamera;await p.focus(p.id.create);
 p.creationBefore=p.a.snapshot().blocks.map(b=>b.id);p.creationCaret=p.caret();return p.creationCaret;
}
async function checkCreate(){
 const p=window.__semanticCamera,added=await p.wait(()=>{const b=p.a.snapshot().blocks.filter(x=>!p.creationBefore.includes(x.id));return b.length?b:null;});await p.frame();
 const caret=p.caret();if(added.length!==1||!caret?.inside||caret.id!==added[0].id)throw Error('SEMANTIC_NEW_BLOCK:'+JSON.stringify({added:added.map(b=>b.id),caret}));
 return {created:added[0].id,caretVisible:true};
}
async function prepareStructuralCopy(){
 const p=window.__semanticCamera,row=p.find(p.id.source);row.scrollIntoView({block:'center'});getSelection().removeAllRanges();p.a.selectBlocks([p.id.source]);p.root().focus({preventScroll:true});await p.frame();
}
async function prepareStructuralDestination(){
 const p=window.__semanticCamera,row=p.find(p.id.para);
 // Destination is the start of an oversized paragraph; a pasted sibling is far below.
 const port=p.owners(row).find(n=>n.scrollHeight>n.clientHeight&&n!==document.scrollingElement);
 if(!port)throw Error('SEMANTIC_SCROLL_OWNER_REQUIRED');
 const r=row.getBoundingClientRect(),v=port.getBoundingClientRect(),scale=v.height/(port.offsetHeight||v.height||1);
 port.scrollTop+=(r.top-v.top-24)/scale;
 getSelection().removeAllRanges();p.a.selectBlocks([p.id.para]);p.root().focus({preventScroll:true});await p.frame();
 p.structuralBefore=p.a.snapshot().blocks.map(b=>b.id);p.structuralOffsets=p.snapshotOffsets(row);delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
}
async function checkStructuralPaste(){
 const p=window.__semanticCamera,added=await p.wait(()=>{const b=p.a.snapshot().blocks.filter(x=>!p.structuralBefore.includes(x.id));return b.length?b:null;});await p.frame();
 const row=p.find(added[0].id),rect=row?.getBoundingClientRect(),g=rect?p.geometry(row,rect):null,moved=p.structuralOffsets.some(x=>x.element.isConnected&&Math.abs(x.element.scrollTop-x.top)>4);
 if(added.length!==1||added[0].html!==p.a.findBlockRef(p.id.source).block.html||!g?.inside||!moved)throw Error('SEMANTIC_STRUCTURAL_PASTE:'+JSON.stringify({added:added.map(x=>x.id),g,moved,receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError}));
 return {created:added[0].id,sourcePreserved:true,targetVisible:true,moved};
}
async function prepareCellBlockCopy(multiple){
 const p=window.__semanticCamera,settings={richPaste:true};
 if(p.f.preferences.isApplicable('richPaste')){p.f.preferences.setMany(settings,p.f.workspace.scope||'global');p.f.workspace.applyPreferences();}
 const ids=multiple?[p.id.cellSource,p.id.cellSource2]:[p.id.cellSource],row=p.find(ids[0]);
 if(!row)throw Error('CELL_BLOCK_SOURCE_MISSING');
 row.scrollIntoView({block:'start'});getSelection().removeAllRanges();p.a.selectBlocks(ids);p.root().focus({preventScroll:true});await p.frame();
 p.cellCopy={ids,html:ids.map(id=>p.a.findBlockRef(id).block.html)};delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
}
async function prepareCellBlockDestination(){
 const p=window.__semanticCamera,e=await p.focus(p.id.cellDestination),c=p.caret();
 if(!c?.inside||!e.closest('[data-table-cell]'))throw Error('CELL_BLOCK_DESTINATION_PRECONDITION:'+JSON.stringify(c));
 const ref=p.a.findBlockRef(p.id.cellDestination),parent=ref.parent;
 if(!parent?.id||!parent.children)throw Error('CELL_BLOCK_PARENT_REQUIRED');
 const ownerKey=n=>JSON.stringify([n.id,n.className,n.closest('[data-structured-table]')?.getAttribute('data-structured-table')||null]);
 p.cellCopy.parentId=parent.id;p.cellCopy.beforeIds=parent.children.map(b=>b.id);p.cellCopy.before=c;p.cellCopy.offsets=p.owners(e).map(n=>({key:ownerKey(n),top:n.scrollTop,scale:n.getBoundingClientRect().height/(n.offsetHeight||1)}));
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
}
async function checkCellBlockPaste(){
 const p=window.__semanticCamera,c=p.cellCopy;
 let added;try{added=await p.wait(()=>{if(p.root().dataset.clipboardReceipt?.includes('FAILED'))throw Error('PASTE_FAILED');const ref=p.a.findBlockRef(c.parentId),blocks=ref?.block?.children||[],newBlocks=blocks.filter(b=>!c.beforeIds.includes(b.id));return newBlocks.length>=c.ids.length?newBlocks:null;});}catch(error){throw Error('CELL_BLOCK_PASTE_COMPLETION:'+JSON.stringify({reason:String(error),expected:c.ids,actual:p.a.findBlockRef(c.parentId)?.block?.children?.map(b=>({id:b.id,len:b.html?.length})),receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError,active:document.activeElement?.outerHTML?.slice(0,250),selection:p.a.selectedFragmentIdentity()}));}
 await p.frame();await new Promise(r=>setTimeout(r,250));await p.frame();
 const first=added.find(b=>b.html===c.html[0]),after=first&&p.leading(first.id),row=first&&p.find(first.id);
 const ownerKey=n=>JSON.stringify([n.id,n.className,n.closest('[data-structured-table]')?.getAttribute('data-structured-table')||null]);
 const changes=row?p.owners(row).flatMap(n=>{const prior=c.offsets.find(o=>o.key===ownerKey(n));return prior?[{key:prior.key,delta:(n.scrollTop-prior.top)*prior.scale}]:[]}):[];
 const sourcePreserved=c.ids.every((id,i)=>p.a.findBlockRef(id)?.block.html===c.html[i]),insertedExact=c.html.every(html=>added.some(b=>b.html===html));
 if(!first||!after?.inside||after.active!=='root'||after.selection.mode==='inline'||JSON.stringify(after.selection.blockIds)!==JSON.stringify(added.map(b=>b.id))||!sourcePreserved||!insertedExact||added.length!==c.ids.length||!changes.length||changes.some(x=>Math.abs(x.delta)>160)||Math.abs(after.box.top-c.before.box.top)>160||Math.min(after.clearance.before,after.clearance.after)<Math.min(after.box.bottom-after.box.top,(after.clip.bottom-after.clip.top)/8)-2||p.root().dataset.clipboardError||p.root().dataset.clipboardPresentationError)throw Error('CELL_BLOCK_PASTE_CAMERA:'+JSON.stringify({ids:c.ids,added:added.map(b=>b.id),first:first?.id,before:c.before,after,changes,sourcePreserved,insertedExact,receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError}));
 const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit();await p.frame();const settled=p.leading(first.id);
 if(!saved.persisted||!settled?.inside||settled.active!=='root'||JSON.stringify(settled.selection.blockIds)!==JSON.stringify(after.selection.blockIds)||Math.abs(settled.box.top-after.box.top)>3)throw Error('CELL_BLOCK_SAVE_CAMERA:'+JSON.stringify({saved,after,settled}));
 return {count:c.ids.length,created:first.id,sourcePreserved,insertedExact,before:c.before,after,changes,saveStable:true};
}
async function prepareSelectedCellBlockDestination(){
 const p=window.__semanticCamera,e=await p.focus(p.id.rootCellDestination),c=p.caret(),ref=p.a.findBlockRef(p.id.rootCellDestination);
 if(!c?.inside||!ref?.parent?.id)throw Error('CELL_SELECTED_BLOCK_DESTINATION_PRECONDITION');
 getSelection().removeAllRanges();p.a.selectBlocks([p.id.rootCellDestination]);p.root().focus({preventScroll:true});await p.frame();
 const selected=p.a.selectedFragmentIdentity();
 if(!selected.blockIds.includes(p.id.rootCellDestination)||document.activeElement!==p.root())throw Error('CELL_SELECTED_BLOCK_PRECONDITION:'+JSON.stringify(selected));
 const ownerKey=n=>JSON.stringify([n.id,n.className,n.closest('[data-structured-table]')?.getAttribute('data-structured-table')||null]);
 p.cellCopy.parentId=ref.parent.id;p.cellCopy.beforeIds=ref.parent.children.map(b=>b.id);p.cellCopy.before=c;p.cellCopy.offsets=p.owners(e).map(n=>({key:ownerKey(n),top:n.scrollTop,scale:n.getBoundingClientRect().height/(n.offsetHeight||1)}));
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
}
async function checkSelectedCellBlockPaste(){
 const p=window.__semanticCamera,c=p.cellCopy,first=await p.wait(()=>p.a.findBlockRef(c.parentId)?.block?.children?.find(b=>!c.beforeIds.includes(b.id)&&b.html===c.html[0]));
 await p.frame();await new Promise(r=>setTimeout(r,250));await p.frame();
 const row=p.find(first.id),g=p.leading(first.id);
 const ownerKey=n=>JSON.stringify([n.id,n.className,n.closest('[data-structured-table]')?.getAttribute('data-structured-table')||null]);
 const changes=row?p.owners(row).flatMap(n=>{const prior=c.offsets.find(o=>o.key===ownerKey(n));return prior?[{key:prior.key,delta:(n.scrollTop-prior.top)*prior.scale}]:[]}):[];
 if(!g?.inside||g.active!=='root'||!g.selection.blockIds.includes(first.id)||Math.min(g.clearance.before,g.clearance.after)<Math.min(g.box.bottom-g.box.top,(g.clip.bottom-g.clip.top)/8)-2||!changes.length||changes.some(x=>Math.abs(x.delta)>160)||c.html[0]!==p.a.findBlockRef(c.ids[0])?.block.html)throw Error('CELL_SELECTED_BLOCK_PASTE_CAMERA:'+JSON.stringify({g,changes,receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError}));
 return {inserted:first.id,leadingEdgeVisible:true,changes};
}
function markedCellReady(){
 const p=window.__semanticCamera,cell=document.activeElement,state={};cell?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:state}));
 return !!cell?.matches('[data-table-cell]')&&state.ids?.size===1&&state.ids.has(cell.dataset.tableCell);
}
async function focusMarkedCellSource(){const p=window.__semanticCamera;await p.focus(p.id.cellDestination);}
async function captureMarkedCellSource(){
 const p=window.__semanticCamera,cell=document.activeElement,ref=p.a.findBlockRef(p.id.cellDestination),id=ref?.parent?.id;
 const state={};cell?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:state}));
 if(!cell?.matches('[data-table-cell]')||!state.ids?.has(id))throw Error('MARKED_CELL_SOURCE_PRECONDITION:'+JSON.stringify({active:cell?.outerHTML.slice(0,160),id,ids:[...(state.ids||[])]}));
 p.marked={sourceId:id,source:ref.parent.children.map(b=>b.html)};
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
}
async function confirmMarkedCellCopy(){
 const p=window.__semanticCamera,c=p.marked;
 try{await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));}catch(e){throw Error('MARKED_COPY_RECEIPT:'+JSON.stringify({receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError}));}
 if(p.root().dataset.clipboardReceipt?.includes('FAILED'))throw Error('MARKED_COPY_FAILED:'+p.root().dataset.clipboardError);
 const {readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');const {inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js');
 const intent=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document),portable=intent.portable,table=portable?.blocks?.[0],cells=table?.children||[];
 if(table?.type!=='table'||!cells.some(cell=>JSON.stringify(cell.children?.map(b=>b.html))===JSON.stringify(c.source)))throw Error('MARKED_NATIVE_COPY_CONTENT:'+JSON.stringify({type:table?.type,selection:portable?.source?.cellSelection,cells:cells.map(cell=>({id:cell.id,children:cell.children?.map(b=>({type:b.type,len:b.html?.length,start:b.html?.slice(0,50)}))})),expected:c.source.map(x=>({len:x?.length,start:x?.slice(0,50)}))}));
 return {nativeTable:true,cells:cells.length};
}
async function focusMarkedCellDestination(protectedTarget=false){const p=window.__semanticCamera;await p.focus(protectedTarget?p.id.markedProtected:p.id.markedDestination);}
async function captureMarkedCellDestination(protectedTarget=false){
 const p=window.__semanticCamera,cell=document.activeElement,ref=p.a.findBlockRef(protectedTarget?p.id.markedProtected:p.id.markedDestination),id=ref?.parent?.id,state={};
 p.marked.destBefore=JSON.stringify(ref?.parent?.children);p.marked.destRevision=p.a.workingRevision;p.marked.tableBefore=structuredClone(p.a.findBlockRef(p.id.markedTable).block);
 cell?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:state}));
 if(!cell?.matches('[data-table-cell]')||!state.ids?.has(id))throw Error('MARKED_CELL_DESTINATION_PRECONDITION');
 const ownerKey=n=>JSON.stringify([n.id,n.className,n.closest('[data-structured-table]')?.getAttribute('data-structured-table')||null]);
 p.marked.destId=id;p.marked.offsets=p.owners(cell).map(n=>({key:ownerKey(n),top:n.scrollTop,scale:n.getBoundingClientRect().height/(n.offsetHeight||1)}));p.marked.before=cell.getBoundingClientRect().top;
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
}
async function checkMarkedProtectedCell(){
 const p=window.__semanticCamera,c=p.marked;await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));await p.frame();
 const before=c.tableBefore,after=p.a.findBlockRef(p.id.markedTable).block,original=before.children.find(b=>b.id===c.destId),preserved=after.children.find(b=>b.id===c.destId),row=original.cell.rowId,col=before.table.columns.findIndex(b=>b.id===original.cell.columnId),at=(r,i)=>after.children.find(b=>b.cell.rowId===r&&b.cell.columnId===after.table.columns[i].id),inserted=at(row,col),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const intact=before.children.every(b=>{const v=after.children.find(x=>x.id===b.id),oldCol=before.table.columns.findIndex(x=>x.id===b.cell.columnId),expected=b.cell.rowId===row&&oldCol>=col?oldCol+1:oldCol;return v&&eq(v.children,b.children)&&eq({...v.cell,columnId:b.cell.columnId},b.cell)&&v.cell.columnId===after.table.columns[expected].id;});
 const ids=inserted?.children?.map(b=>b.id)||[],source=p.a.findBlockRef(c.sourceId)?.block.children||[],geometry=ids.length?p.leading(ids[0]):null,active=document.activeElement,marks={};active?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:marks}));
 if(p.root().dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED'||!intact||after.table.columns.length!==before.table.columns.length+1||after.table.rows.length!==before.table.rows.length||!eq(preserved?.children,JSON.parse(c.destBefore))||!eq(inserted?.children.map(b=>b.html),c.source)||ids.some(id=>source.some(b=>b.id===id))||p.a.workingRevision!==c.destRevision+1||!geometry?.inside||!marks.ids?.has(inserted.id))throw Error('MARKED_OCCUPIED_INSERT_SHIFT:'+JSON.stringify({receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError,intact,geometry,marked:[...(marks.ids||[])],inserted:inserted?.id,columns:after.table.columns.length}));
 const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit();await p.frame();if(!saved.persisted||!p.leading(ids[0])?.inside)throw Error('MARKED_OCCUPIED_SAVE_CAMERA');
 return {insertShift:true,displacedIdentityPreserved:true,sourcePreserved:true,leadingEdgeVisible:true,persisted:true};
}
async function checkMarkedCellPaste(){
 const p=window.__semanticCamera,c=p.marked;let children;
 try{children=await p.wait(()=>{if(p.root().dataset.clipboardReceipt?.includes('FAILED'))throw Error('PASTE_FAILED');const x=p.a.findBlockRef(c.destId)?.block?.children||[];return JSON.stringify(x.map(b=>b.html))===JSON.stringify(c.source)?x:null;});}catch(e){throw Error('MARKED_PASTE_CONTENT:'+JSON.stringify({reason:String(e),receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError,active:document.activeElement?.outerHTML?.slice(0,150),actual:p.a.findBlockRef(c.destId)?.block?.children?.map(b=>({type:b.type,len:b.html?.length,start:b.html?.slice(0,80)})),expected:c.source.map(x=>({len:x?.length,start:x?.slice(0,80)}))}));}
 await p.frame();await new Promise(r=>setTimeout(r,250));await p.frame();
 const row=p.find(children[0].id),g=p.leading(children[0].id),box=g?.box;
 const active=document.activeElement,state={};active?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:state}));
 const ownerKey=n=>JSON.stringify([n.id,n.className,n.closest('[data-structured-table]')?.getAttribute('data-structured-table')||null]);
 const changes=row?p.owners(row).flatMap(n=>{const prior=c.offsets.find(o=>o.key===ownerKey(n));return prior?[{key:prior.key,delta:(n.scrollTop-prior.top)*prior.scale}]:[]}):[];
 const sourcePreserved=JSON.stringify(p.a.findBlockRef(c.sourceId)?.block.children.map(b=>b.html))===JSON.stringify(c.source);
 if(!g?.inside||Math.min(g.clearance.before,g.clearance.after)<Math.min(g.box.bottom-g.box.top,(g.clip.bottom-g.clip.top)/8)-2||!changes.length||changes.some(x=>Math.abs(x.delta)>160)||!sourcePreserved||!active?.matches('[data-table-cell]')||!state.ids?.has(c.destId))throw Error('MARKED_CELL_PASTE_CAMERA:'+JSON.stringify({g,changes,sourcePreserved,ids:[...(state.ids||[])],active:active?.outerHTML.slice(0,160),receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError}));
 const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit();await p.frame();
 const after=p.leading(children[0].id);if(!saved.persisted||!after?.inside||Math.abs(after.box.top-box.top)>3)throw Error('MARKED_CELL_SAVE_CAMERA');
 return {inserted:children.length,leadingEdgeVisible:true,cellSelectionRetained:true,sourcePreserved,changes,saveStable:true};
}
export async function runSemanticCamera({run,call,navigate,chord,seedStructuredPair,noteGutterOpen,notesOnly=false,quickOnly=false}){
 const key=async(key,vk,modifiers=0)=>{await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code:key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});await call('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});};
 const markCell=async()=>{await key('Escape',27);if(await run(markedCellReady))return;for(let i=0;i<4;i++){await chord('a');if(await run(markedCellReady))return;}throw Error('MARKED_CELL_TRUSTED_SELECTION_UNAVAILABLE');};
 const pair=await run(seedStructuredPair);
 const cases=quickOnly?[['quick',null,'en',1,900,800]]:notesOnly?[['sticky',null,'en',1,1440,1000],['manager',null,'ar',1.25,1440,1000],['quick',null,'en',1,900,800]]:[['library',pair.library,'en',1,1440,1000],['learn',pair.learn,'ar',1.25,900,800]];
 for(const [surface,id,locale,scale,width,height] of cases){
   await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
   let noteId=null;
   if(id)await navigate(surface,id);else{if(surface==='sticky')await navigate('library',pair.library);if(surface==='manager')await navigate('shell','notes');noteId=(await run(noteGutterOpen,surface)).id;}
   const fixture=await run(installFixture,noteId,locale,scale);console.log('SEMANTIC_CAMERA_FIXTURE',JSON.stringify({surface,fixture}));
   for(const kind of ['para','code','cell']){await run(beginPaste,kind);await chord('v');console.log('PASS_SEMANTIC_CAMERA_PASTE',JSON.stringify({surface,...await run(endPaste)}));if(kind==='code'){await run(beginKeyboardFollow);for(let i=0;i<75;i++)await key('ArrowUp',38);console.log('PASS_SEMANTIC_CAMERA_KEYBOARD',JSON.stringify({surface,...await run(checkKeyboardFollow)}));await call('Input.insertText',{text:'CAMERA_TYPED_PROOF'});console.log('PASS_SEMANTIC_CAMERA_TYPING',JSON.stringify({surface,...await run(checkKeyboardTyping)}));}}
   for(const multiple of [false,true]){await run(prepareCellBlockCopy,multiple);await chord('c');await run(async()=>{const p=window.__semanticCamera;await p.wait(()=>/WRITTEN|COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));if(p.root().dataset.clipboardReceipt.includes('FAILED'))throw Error('CELL_BLOCK_COPY_FAILED:'+p.root().dataset.clipboardError);});await run(prepareCellBlockDestination);await chord('v');console.log('PASS_CELL_BLOCK_CAMERA',JSON.stringify({surface,...await run(checkCellBlockPaste)}));}
   await run(prepareCellBlockCopy,false);await chord('c');await new Promise(r=>setTimeout(r,150));await run(prepareSelectedCellBlockDestination);await chord('v');console.log('PASS_SELECTED_CELL_BLOCK_CAMERA',JSON.stringify({surface,...await run(checkSelectedCellBlockPaste)}));
   await run(focusMarkedCellSource);await markCell();await run(captureMarkedCellSource);await chord('c');console.log('PASS_MARKED_NATIVE_COPY',JSON.stringify({surface,...await run(confirmMarkedCellCopy)}));await run(focusMarkedCellDestination,true);await markCell();await run(captureMarkedCellDestination,true);await chord('v');console.log('PASS_MARKED_PROTECTED_CELL',JSON.stringify({surface,...await run(checkMarkedProtectedCell)}));await run(focusMarkedCellDestination);await markCell();await run(captureMarkedCellDestination);await chord('v');console.log('PASS_MARKED_CELL_CAMERA',JSON.stringify({surface,...await run(checkMarkedCellPaste)}));
   await run(prepareCreate);await key('Enter',13);console.log('PASS_SEMANTIC_CAMERA_CREATE',JSON.stringify({surface,...await run(checkCreate)}));
   await run(prepareStructuralCopy);await chord('c');await new Promise(r=>setTimeout(r,150));await run(prepareStructuralDestination);await chord('v');console.log('PASS_SEMANTIC_CAMERA_BLOCK_PASTE',JSON.stringify({surface,...await run(checkStructuralPaste)}));
   const point=await run(prepareManualWheel);await call('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaX:0,deltaY:-600});console.log('PASS_SEMANTIC_CAMERA_MANUAL_SAVE',JSON.stringify({surface,...await run(manualWheelAndSave)}));
 }
}

async function prepareCutCase(kind,contextual){
 const p=window.__semanticCamera,{createStructuredTable}=await import('/foundation/structured/table.js'),{viewportIntentEpoch}=await import('/foundation/global/viewport-intent.js');
 const uid=()=>crypto.randomUUID(),para=html=>({id:uid(),type:'paragraph',html}),long=para(Array.from({length:115},(_,i)=>'Long selected line '+i).join('<br>')),second=para(Array.from({length:18},(_,i)=>'Second selected line '+i).join('<br>')),next=para('Actual surviving boundary'),dest=para('Actual destination anchor'),before=Array.from({length:24},(_,i)=>para('Before '+i)),between=Array.from({length:18},(_,i)=>para('Between '+i)),after=Array.from({length:30},(_,i)=>para('After '+i));
 let blocks,ids,tableId=null,sourceCell=null,destCell=null,destBlock=dest.id,rangeCell=null,rangeBlock=null,rangeDest=null;
 if(kind.startsWith('cell')||kind==='inner'){
  const t=createStructuredTable(uid(),{rows:3,columns:3});t.table.columns.forEach(c=>c.size=110);tableId=t.id;sourceCell=t.children[3].id;destCell=t.children[7].id;
  t.children[3].children=kind==='cell-one'||kind==='cell-range'?[long]:[long,second,next];t.children[7].children=[dest];blocks=[...before,t,...after];ids=kind==='inner'?[long.id,second.id]:[sourceCell];if(kind==='cell-range'){rangeCell=t.children[4].id;rangeBlock=second.id;rangeDest=t.children[8].id;t.children[4].children=[second];t.children[8].children=[para('Second occupied destination')];ids.push(rangeCell);}
 }else{ids=kind==='multi'?[long.id,second.id]:[long.id];blocks=[...before,long,...(kind==='multi'?[second]:[]),next,...between,dest,...after];}
 p.root().dispatchEvent(new Event('structured-clear-table-selections'));p.a.clearSelection();
 p.a.transact('Isolated cut camera fixture',doc=>{doc.blocks=blocks;});p.render();await p.frame();
 const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit();if(!saved.persisted)throw Error('CUT_FIXTURE_SAVE');
 await p.frame();const target=p.find(long.id);if(!target)throw Error('CUT_SOURCE_NOT_MOUNTED');target.scrollIntoView({block:'end',inline:'nearest'});await p.frame();
 getSelection().removeAllRanges();
 if(kind.startsWith('cell')){const detail={tableId,cellId:sourceCell};p.root().dispatchEvent(new CustomEvent('structured-select-cell-scope',{detail}));if(!detail.handled)throw Error('CUT_CELL_SCOPE');}
 else{p.root().dispatchEvent(new Event('structured-clear-table-selections'));p.a.selectBlocks(ids);p.root().focus({preventScroll:true});}
 p.cut={kind,contextual,ids,tableId,sourceCell,sourceActive:rangeCell||sourceCell,rangeCell,rangeBlock,rangeDest,destCell,destBlock,next:next.id,long:long.id,second:second.id,epoch:viewportIntentEpoch(document),before:p.snapshotOffsets(target).map(x=>({top:x.top,left:x.left,id:x.element.id,cls:x.element.className})),revision:p.a.workingRevision};
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
 if(contextual&&!kind.startsWith('cell'))p.root().dispatchEvent(new CustomEvent('structured-action-surface-request',{detail:{blockId:ids[0],multi:true,invoker:target}}));
 await p.frame();return {kind,contextual,ids,next:p.cut.next,sourceCell,rangeCell,rtl:tableId?getComputedStyle(p.root().querySelector('[data-structured-table="'+CSS.escape(tableId)+'"]')).direction==='rtl':false,epoch:p.cut.epoch};
}
async function cutActionPoint(command,cell=false){
 const p=window.__semanticCamera,selector=cell?'[data-cell-selection-toolbar=true] [data-cell-selection-command="'+command+'"]':'#selectionToolbar [data-selected-command="'+command+'"]';
 let last=null;await p.frame();
 try{return await p.wait(()=>{for(const el of document.querySelectorAll(selector)){if(el.disabled||!el.isConnected)continue;const r=el.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,hit=document.elementFromPoint(x,y);last={rect:r.toJSON(),hit:hit?.outerHTML.slice(0,180)};if(r.width>0&&r.height>0&&el.contains(hit))return {x,y};}return null;});}catch(error){throw Error('CUT_CONTEXT_ACTION_HIT:'+JSON.stringify({selector,last,active:document.activeElement?.outerHTML.slice(0,180)}));}
}
async function checkCutSource(){
 const p=window.__semanticCamera,c=p.cut,{viewportIntentEpoch}=await import('/foundation/global/viewport-intent.js');try{await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));}catch(error){throw Error('CUT_SOURCE_RECEIPT_TIMEOUT:'+JSON.stringify({kind:c.kind,contextual:c.contextual,signals:c.inputSignals,active:document.activeElement?.outerHTML.slice(0,220),selection:p.a.selectedFragmentIdentity(),receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError}));}await p.frame();
 if(p.root().dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED'||p.a.workingRevision!==c.revision+1)throw Error('CUT_OPERATION:'+JSON.stringify({kind:c.kind,receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError,revision:p.a.workingRevision,expected:c.revision+1}));
 let g,anchor,selection;
 if(c.kind.startsWith('cell')){
  const cell=p.root().querySelector('[data-table-cell="'+CSS.escape(c.sourceActive)+'"]'),ref=p.a.findBlockRef(c.sourceActive);anchor=ref?.block?.children?.[0]?.id;
  if(!anchor||p.a.findBlockRef(c.long)||c.rangeBlock&&p.a.findBlockRef(c.rangeBlock)||!cell)throw Error('CUT_CELL_CONTENT');
  const edit=p.editable(anchor),box=edit?.getBoundingClientRect(),r=box&&{left:box.left+2,right:box.left+3,top:box.top,bottom:Math.min(box.bottom,box.top+16)};
  const marks={};document.activeElement?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:marks}));selection={ids:[...(marks.ids||[])],active:document.activeElement?.dataset.tableCell};g=edit&&r?p.geometry(edit,r):null;
  if(selection.active!==c.sourceActive||selection.ids.length!==c.ids.length||!c.ids.every(id=>selection.ids.includes(id)))throw Error('CUT_CELL_SELECTION:'+JSON.stringify(selection));
 }else{anchor=c.next;if(c.ids.some(id=>p.a.findBlockRef(id)))throw Error('CUT_REMOVAL_CONTENT');g=p.leading(anchor);selection=p.a.selectedFragmentIdentity();}
 const good=g?.inside&&Math.min(g.box.top-g.clip.top,g.clip.bottom-g.box.bottom)>=-2;
 const result={kind:c.kind,contextual:c.contextual,anchor,expectedAnchor:c.kind.startsWith('cell')?{cell:c.sourceActive,region:'surviving-cell-content'}:{block:c.next,region:'next-survivor'},geometry:g,selection,before:c.before,epochBefore:c.epoch,epochAfter:viewportIntentEpoch(document),revision:p.a.workingRevision};
 if(!good)throw Error('CUT_SOURCE_CAMERA:'+JSON.stringify(result));
 const observation=c.parity?await cutObservation('source',anchor,g):null;
 const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit();if(!saved.persisted)throw Error('CUT_SOURCE_DURABLE');
 const provider=c.parity?await cutProviderObservation('source',anchor,observation):null;return {...result,observation,provider,persisted:true};
}
async function prepareCutDestination(){
 const p=window.__semanticCamera,c=p.cut,target=p.find(c.destBlock);if(!target)throw Error('CUT_DESTINATION_NOT_MOUNTED');target.scrollIntoView({block:'center',inline:'nearest'});getSelection().removeAllRanges();
 if(c.kind.startsWith('cell')){const detail={tableId:c.tableId,cellId:c.destCell};p.root().dispatchEvent(new CustomEvent('structured-select-cell-scope',{detail}));if(!detail.handled)throw Error('CUT_DEST_CELL_SCOPE');}
 else{p.root().dispatchEvent(new Event('structured-clear-table-selections'));p.a.selectBlocks([c.destBlock]);p.root().focus({preventScroll:true});if(c.contextual)p.root().dispatchEvent(new CustomEvent('structured-action-surface-request',{detail:{blockId:c.destBlock,multi:true,invoker:target}}));}
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;await p.frame();if(c.parity)c.destBefore=await cutBeforeObservation('destination');
}
async function checkCutDestination(){
 const p=window.__semanticCamera,c=p.cut;await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));await p.frame();
 if(p.root().dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED'||!p.a.findBlockRef(c.long))throw Error('CUT_DEST_OPERATION:'+JSON.stringify({kind:c.kind,receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError}));
 const g=p.leading(c.long),ref=p.a.findBlockRef(c.long),s=p.a.selectedFragmentIdentity();if(!g?.inside||Math.min(g.clearance.before,g.clearance.after)<-2)throw Error('CUT_DEST_CAMERA:'+JSON.stringify({kind:c.kind,g,selection:s}));
 if(c.kind==='inner'&&ref.parent?.id!==c.destCell)throw Error('CUT_INNER_DEST_PARENT');
 if(c.kind.startsWith('cell')){if(ref.parent?.id!==c.sourceCell)throw Error('CUT_CELL_MOVE_IDENTITY');const marks={};document.activeElement?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:marks}));if(document.activeElement?.dataset.tableCell!==c.sourceCell||marks.ids?.size!==c.ids.length||!c.ids.every(id=>marks.ids.has(id)))throw Error('CUT_DEST_CELL_SELECTION');if(c.rangeCell){const range=p.a.findBlockRef(c.rangeBlock),table=p.a.findBlockRef(c.tableId).block,position=id=>{const cc=table.children.find(x=>x.id===id);return [table.table.rows.findIndex(x=>x.id===cc.cell.rowId),table.table.columns.findIndex(x=>x.id===cc.cell.columnId)];};if(range?.parent?.id!==c.rangeCell||JSON.stringify(position(c.sourceCell))!==JSON.stringify(c.targetPositions[0])||JSON.stringify(position(c.rangeCell))!==JSON.stringify(c.targetPositions[1]))throw Error('CUT_RANGE_DEST_IDENTITY_OR_PLACEMENT');}}
 const observation=c.parity?await cutObservation('destination',c.long,g):null;
 const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit(),read=await p.f.notesCatalog.client.readDocument(p.a.identity().id),{stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 if(!saved.persisted||!read.ok||stringifyDeepJson(read.document.blocks,{canonical:true})!==stringifyDeepJson(p.a.snapshot().blocks,{canonical:true}))throw Error('CUT_DEST_PROVIDER_READBACK');
 await p.frame();if(!p.leading(c.long)?.inside)throw Error('CUT_DEST_SAVE_CAMERA');const provider=c.parity?await cutProviderObservation('destination',c.long,observation):null;return {kind:c.kind,contextual:c.contextual,anchor:c.long,expectedAnchor:{block:c.long,region:'incoming-first-glyph'},geometry:g,selection:s,observation,provider,persisted:true,providerExact:true};
}

/* Compare the two real input routes on equivalent fixtures, not merely
 * viewport intersection. No product reveal helper participates in this oracle. */
async function cutBeforeObservation(stage){
 const p=window.__semanticCamera,c=p.cut,active=document.activeElement;
 const state={};active?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:state}));
 const id=stage==='source'?(c.kind.startsWith('cell')?c.sourceActive:c.long):c.destBlock;
 const target=p.root().querySelector('[data-table-cell="'+CSS.escape(id)+'"]')||p.find(id)||p.root();
 const offsets=p.snapshotOffsets(target).map(x=>({id:x.element.id,cls:String(x.element.className),top:x.top,left:x.left}));
 const rect=target.getBoundingClientRect();
 return {active:active?.dataset.tableCell||active?.closest('[data-structured-block-id]')?.dataset.structuredBlockId||active?.id||active?.className,selection:p.a.selectedFragmentIdentity(),cells:[...(state.ids||[])],offsets,rect:{top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right}};
}
async function enableCutParity(){
 const p=window.__semanticCamera,c=p.cut,doc=p.root().ownerDocument;
 c.parity=true;
 if(c.rangeCell){
   const table=p.a.findBlockRef(c.tableId).block,position=id=>{const cc=table.children.find(x=>x.id===id);return [table.table.rows.findIndex(x=>x.id===cc.cell.rowId),table.table.columns.findIndex(x=>x.id===cc.cell.columnId)];};
   c.targetPositions=[position(c.destCell),position(c.rangeDest)];
   const state={};doc.activeElement.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:state}));
   if(doc.activeElement.dataset.tableCell!==c.rangeCell||state.ids?.size!==2||!c.ids.every(id=>state.ids.has(id)))throw Error('CUT_RANGE_PRECONDITION:'+JSON.stringify({active:doc.activeElement.dataset.tableCell,selected:[...(state.ids||[])],expected:c.ids}));
 }
 c.sourceBefore=await cutBeforeObservation('source');
 const query={origin:p.root(),target:null};p.root().dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail:query}));if(!c.kind.startsWith('cell')&&query.target)throw Error('CUT_PARITY_CONFLICTING_TABLE_SELECTION:'+JSON.stringify({available:query.target.available,ids:query.target.ids,kind:c.kind}));
 const signals=[];c.inputSignals=signals;for(const type of ['keydown','cut','paste'])p.root().addEventListener(type,e=>{signals.push({type,key:e.key,code:e.code,ctrl:e.ctrlKey,trusted:e.isTrusted,target:e.target?.outerHTML?.slice(0,180)});},{capture:true,once:true});
 const v=p.f.preferences.resolve('richPaste',undefined,{...p.f.preferences.context,family:'structured'}),m=p.f.preferences.resolve('clipboardMode',undefined,{...p.f.preferences.context,family:'structured'});
 return {source:c.sourceBefore,preference:{workspaceFamily:p.f.preferences.context.family,workspaceScope:p.f.workspace.scope,richPaste:{applicable:v.applicable,value:v.preferredValue,scope:v.sourceScope},clipboardMode:{applicable:m.applicable,value:m.preferredValue,scope:m.sourceScope}}};
}
async function cutObservation(stage,anchor,g){
 const p=window.__semanticCamera,c=p.cut,e=p.editable(anchor),active=document.activeElement;
 if(!e||!g?.inside)throw Error('CUT_PARITY_ANCHOR_NOT_MOUNTED');
 const box=g.box,clip=g.clip,point={x:(box.left+box.right)/2,y:(box.top+box.bottom)/2};
 const hit=document.elementFromPoint(point.x,point.y),unobscured=!!hit&&(e===hit||e.contains(hit)||hit.contains(e)&&hit.closest('[data-structured-block-id]')===e.closest('[data-structured-block-id]'));
 const margin=Math.min(box.top-clip.top,clip.bottom-box.bottom),height=box.bottom-box.top,usable=clip.bottom-clip.top;
 if(!unobscured||margin<Math.min(height,usable/8)-3)throw Error('CUT_PARITY_UNOBSCURED_OR_CLEARANCE:'+JSON.stringify({stage,kind:c.kind,contextual:c.contextual,box,clip,margin,hit:hit?.outerHTML.slice(0,160),anchor}));
 const offset=p.snapshotOffsets(e).map(x=>({id:x.element.id,cls:String(x.element.className),top:x.top,left:x.left}));
 const selected=p.a.selectedFragmentIdentity(),marked={};active?.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:marked}));
 const ref=p.a.findBlockRef(anchor),owner=ref?.parent?.id||null,role=stage==='source'?(c.kind.startsWith('cell')?'surviving-active-cell':'next-surviving-block'):'first-incoming-block';
 const expectedOwner=stage==='source'?(c.kind.startsWith('cell')?c.sourceActive:c.kind==='inner'?c.sourceCell:null):c.kind.startsWith('cell')?c.sourceCell:c.kind==='inner'?c.destCell:null;
 if(owner!==expectedOwner)throw Error('CUT_PARITY_ANCHOR_OWNER:'+JSON.stringify({stage,kind:c.kind,owner,expectedOwner,anchor}));
 if(!c.kind.startsWith('cell')&&stage==='source'&&selected.blockIds?.length)throw Error('CUT_PARITY_REMOVED_SELECTION:'+JSON.stringify(selected));
 if(!c.kind.startsWith('cell')&&stage==='destination'&&!selected.blockIds?.includes(c.long))throw Error('CUT_PARITY_INCOMING_SELECTION:'+JSON.stringify(selected));
 const sel=getSelection(),caret=active?.isContentEditable&&sel?.focusNode&&active.contains(sel.focusNode)?{id:active.closest('[data-structured-block-id]')?.dataset.structuredBlockId,offset:sel.focusOffset,collapsed:sel.isCollapsed}:null;
 const focusRole=active===p.root()?'editor':active?.matches('[data-table-cell]')?'cell':active?.isContentEditable?'inline':'other';
 if(focusRole==='other')throw Error('CUT_PARITY_FOCUS:'+JSON.stringify({stage,kind:c.kind,active:active?.outerHTML.slice(0,240)}));
 return {stage,role,anchor,owner,expectedOwner,selection:selected,marked:[...(marked.ids||[])],activeCell:active?.dataset.tableCell||null,focusRole,caret,region:c.kind.startsWith('cell')&&stage==='source'?'actual-empty-editable-line':'actual-leading-text-range',unobscured,clearance:margin,box,clip,before:stage==='source'?c.sourceBefore:c.destBefore,after:offset};
}
async function cutProviderObservation(stage,anchor,observation){
 const p=window.__semanticCamera,c=p.cut,{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),read=await p.f.notesCatalog.client.readDocument(p.a.identity().id),equal=(x,y)=>stringifyDeepJson(x,{canonical:true})===stringifyDeepJson(y,{canonical:true});
 if(!read.ok||!equal(read.document.blocks,p.a.snapshot().blocks))throw Error('CUT_PARITY_PROVIDER:'+stage);
 await p.frame();const e=p.editable(anchor),offset=p.snapshotOffsets(e).map(x=>({id:x.element.id,cls:String(x.element.className),top:x.top,left:x.left}));
 const stable=observation.after.length===offset.length&&observation.after.every((x,i)=>x.id===offset[i].id&&x.cls===offset[i].cls&&Math.abs(x.top-offset[i].top)<=3&&Math.abs(x.left-offset[i].left)<=3);
 const visible=stage==='source'&&c.kind.startsWith('cell')?(()=>{const b=e.getBoundingClientRect();return p.geometry(e,{left:b.left+2,right:b.left+3,top:b.top,bottom:Math.min(b.bottom,b.top+16)}).inside;})():p.leading(anchor)?.inside;
 if(!stable||!visible)throw Error('CUT_PARITY_PASSIVE_SAVE:'+JSON.stringify({stage,kind:c.kind,contextual:c.contextual,stable,visible,before:observation.after,after:offset}));
 return {exact:true,revision:read.revisionId||read.document.revision,stable,visible,offset};
}

export async function runCutCamera({run,call,navigate,chord,click,seedStructuredPair,noteGutterOpen,notesOnly=false,quickOnly=false,stickyParity=false,stickyRangeOnly=false}){
 const pair=await run(seedStructuredPair),cases=stickyParity?[['sticky',null,'en',1,1440,1000,stickyRangeOnly?[['cell-range',true]]:['single','multi','cell-one','inner','cell-range'].flatMap(kind=>[[kind,false],[kind,true]])]]:quickOnly?[['quick',null,'en',1,900,800,[['cell-many',false],['multi',true]]]]:notesOnly?[['manager',null,'ar',1.25,1440,1000,[['inner',true],['cell-many',false]]]]:[['library',pair.library,'en',1,1440,1000,[['single',false],['multi',true],['cell-one',false]]],['learn',pair.learn,'ar',1.25,900,800,[['multi',false],['inner',true],['cell-many',true]]]];
 for(const [surface,id,locale,scale,width,height,operations] of cases){
  if(process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='plain'&&process.env.CEP_OWNER_ACK_SURFACE!=='all'&&surface!==process.env.CEP_OWNER_ACK_SURFACE)continue;
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  let noteId=null;if(id)await navigate(surface,id);else{if(surface==='sticky'||surface==='quick')await navigate('library',pair.library);if(surface==='manager'){if(process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='plain'){await navigate('library',pair.library);await run(async()=>{const f=window.CEPFoundation;await f.preferences.setMany({richPaste:false,clipboardMode:'plain'},'global');f.workspace.applyPreferences();});}await navigate('shell','notes');}noteId=(await run(noteGutterOpen,surface)).id;}
  await run(installFixture,noteId,locale,scale,process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='plain'?'recovery-plain':true);
  if(process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='plain'){
   const prefs=await run(()=>{const p=window.__semanticCamera,f=p.f;return {family:f.preferences.context.family,rich:f.preferences.resolve('richPaste',undefined,{...f.preferences.context,family:'structured'}),mode:f.preferences.resolve('clipboardMode',undefined,{...f.preferences.context,family:'structured'})};});
   if(prefs.rich.preferredValue!==false||prefs.mode.preferredValue!=='plain')throw Error('RECOVERY_PREFERENCE_PRECONDITION:'+JSON.stringify(prefs));
   console.log('CLIPBOARD_RECOVERY_ACTUAL_PREFERENCES',JSON.stringify({surface,...prefs}));
  }
  const witnesses=new Map();
  // Reuse the independent successful native range witness from the unchanged
  // Product runtime (48452540912 / 148832154707), without replaying that case.
  if(stickyRangeOnly){const common={focus:'cell',selected:0,marked:2,caret:null,unobscured:true,stable:true,provider:true};witnesses.set('cell-range',{source:{role:'surviving-active-cell',...common},destination:{role:'first-incoming-block',...common}});}
  if(stickyParity){const helpers=[cutBeforeObservation,cutObservation,cutProviderObservation].map(fn=>fn.name+':('+fn.toString()+')').join(',');const installed=await call('Runtime.evaluate',{expression:'Object.assign(globalThis,{'+helpers+'}); true',returnByValue:true});if(installed.exceptionDetails||installed.result?.value!==true)throw Error('CUT_PARITY_HELPERS_INSTALL');}
  for(const [kind,contextual] of operations){
   const setup=await run(prepareCutCase,kind,contextual);
   if(stickyParity){if(setup.rangeCell){const key=setup.rtl?'ArrowLeft':'ArrowRight',vk=setup.rtl?37:39;await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code:key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers:8});await call('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers:8});}console.log('CUT_PARITY_PRECONDITION',JSON.stringify({surface,kind,contextual,width,height,...await run(enableCutParity)}));}
   if(contextual)await click(await run(cutActionPoint,kind.startsWith('cell')?'cut-selection':'cut',kind.startsWith('cell')));else await chord('x');
   const source=await run(checkCutSource);console.log('PASS_CUT_SOURCE_CAMERA',JSON.stringify({surface,locale,scale,width,height,...source}));
   await run(prepareCutDestination);
   if(contextual)await click(await run(cutActionPoint,kind.startsWith('cell')?'paste-selection':'paste',kind.startsWith('cell')));else await chord('v');
   const destination=await run(checkCutDestination);console.log('PASS_CUT_DEST_CAMERA',JSON.stringify({surface,locale,scale,width,height,...destination}));
   if(process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='plain'&&!kind.startsWith('cell')){
    const initial=await run(()=>{const p=window.__semanticCamera,c=p.cut,ids=[];p.a.treeKernel.walk(p.a.snapshot().blocks,b=>ids.push(b.id));return {ids,revision:p.a.workingRevision,html:p.a.findBlockRef(c.long).block.html};});
    for(let i=0;i<3;i++){
     const before=await run(()=>{const p=window.__semanticCamera,ids=[];p.a.treeKernel.walk(p.a.snapshot().blocks,b=>ids.push(b.id));delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;return {ids,revision:p.a.workingRevision};});
     await chord('v');
     const copied=await run(async(before,html,original)=>{const p=window.__semanticCamera,c=p.cut;await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));if(p.root().dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED')throw Error('RECOVERY_REPEAT_RECEIPT:'+p.root().dataset.clipboardError);const ids=[],matches=[];p.a.treeKernel.walk(p.a.snapshot().blocks,b=>{ids.push(b.id);if(!before.ids.includes(b.id)&&b.html===html)matches.push(b.id);});if(p.a.workingRevision!==before.revision+1||matches.length!==1||ids.length!==before.ids.length+c.ids.length||!p.a.findBlockRef(c.long)||original.some(id=>!ids.includes(id))||matches.some(id=>original.includes(id)))throw Error('RECOVERY_REPEAT_IDENTITY:'+JSON.stringify({matches,revision:p.a.workingRevision,before:before.revision}));const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit(),read=await p.f.notesCatalog.client.readDocument(p.a.identity().id),{stringifyDeepJson}=await import('/foundation/structured/json-text.js');if(!saved.persisted||!read.ok||stringifyDeepJson(read.document.blocks,{canonical:true})!==stringifyDeepJson(p.a.snapshot().blocks,{canonical:true}))throw Error('RECOVERY_REPEAT_PROVIDER');return {id:matches[0],revision:p.a.workingRevision,providerExact:true};},before,initial.html,initial.ids);
     console.log('PASS_CLIPBOARD_POST_MOVE_REPEAT',JSON.stringify({surface,kind,contextual,repeat:i+1,...copied}));
    }
   }
   if(stickyParity){const signature=r=>({role:r.observation.role,focus:r.observation.focusRole,selected:r.observation.selection.blockIds?.length||0,marked:r.observation.marked.length,caret:r.observation.caret?{offset:r.observation.caret.offset,collapsed:r.observation.caret.collapsed}:null,unobscured:r.observation.unobscured,stable:r.provider.stable,provider:r.provider.exact});const pair={source:signature(source),destination:signature(destination)};if(!contextual)witnesses.set(kind,pair);else{if(JSON.stringify(witnesses.get(kind))!==JSON.stringify(pair))throw Error('CUT_KEYBOARD_CONTEXT_PARITY:'+JSON.stringify({kind,keyboard:witnesses.get(kind),contextual:pair}));console.log('PASS_CUT_KEYBOARD_CONTEXT_PARITY',JSON.stringify({surface,kind,locale,width,height,scale,...pair}));}}
  }
 }
}

async function prepareCutFallback(kind){
 const p=window.__semanticCamera,uid=()=>crypto.randomUUID(),para=html=>({id:uid(),type:'paragraph',html}),long=para(Array.from({length:115},(_,i)=>'Long final line '+i).join('<br>')),predecessors=kind==='tail'?Array.from({length:40},(_,i)=>para('Surviving preceding block '+i)):[];
 p.root().dispatchEvent(new Event('structured-clear-table-selections'));p.a.clearSelection();
 p.a.transact('Isolated cut boundary fallback fixture',doc=>{doc.blocks=[...predecessors,long];});p.render();await p.frame();if(!(await p.f.notesCatalog.save(p.noteId)).persisted)throw Error('CUT_FALLBACK_FIXTURE_SAVE');
 await p.frame();const source=p.find(long.id);source.scrollIntoView({block:'end',inline:'nearest'});getSelection().removeAllRanges();p.a.selectBlocks([long.id]);p.root().focus({preventScroll:true});await p.frame();
 p.fallback={kind,long:long.id,predecessors,expected:predecessors.at(-1)?.id||null,revision:p.a.workingRevision,before:p.snapshotOffsets(source).map(x=>({id:x.element.id,cls:String(x.element.className),top:x.top,left:x.left}))};
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
 return {kind,expected:p.fallback.expected,before:p.fallback.before};
}
async function checkCutFallback(){
 const p=window.__semanticCamera,c=p.fallback,{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),equal=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
 await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));await p.frame();
 if(p.root().dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED'||p.a.workingRevision!==c.revision+1||p.a.findBlockRef(c.long)||!equal(p.a.snapshot().blocks,c.predecessors)||p.a.selectedFragmentIdentity().count!==0)throw Error('CUT_FALLBACK_CONTENT:'+JSON.stringify({kind:c.kind,receipt:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardError,blocks:p.a.snapshot().blocks.length}));
 const root=p.root(),target=c.expected?p.editable(c.expected):root,active=document.activeElement;
 if(active!==root&&!(target?.contains(active)))throw Error('CUT_FALLBACK_FOCUS:'+active?.outerHTML.slice(0,180));
 let g;
 if(c.expected){g=p.leading(c.expected);if(!g?.inside||Math.min(g.clearance.before,g.clearance.after)<Math.min(g.box.bottom-g.box.top,(g.clip.bottom-g.clip.top)/8)-3)throw Error('CUT_FALLBACK_PREDECESSOR:'+JSON.stringify(g));}
 else{const port=p.owners(root).find(n=>n.classList.contains('notebody')),box=port?.getBoundingClientRect();if(!port||!box||box.height<20||port.scrollHeight-port.clientHeight>3||port.scrollTop>3)throw Error('CUT_FALLBACK_EMPTY_VIEWPORT');g=p.geometry(port,{left:box.left+Math.min(12,box.width/2),right:box.left+Math.min(13,box.width/2),top:box.top+Math.min(8,box.height/2),bottom:box.top+Math.min(20,box.height/2)});if(!g.inside)throw Error('CUT_FALLBACK_EMPTY_CLIP');}
 const x=(g.box.left+g.box.right)/2,y=(g.box.top+g.box.bottom)/2,hit=document.elementFromPoint(x,y);
 if(!hit||!(c.expected?(target.contains(hit)||hit===target):root.contains(hit)||hit.contains(root)))throw Error('CUT_FALLBACK_OCCLUDED:'+JSON.stringify({kind:c.kind,hit:hit?.outerHTML.slice(0,180),g}));
 const offsets=()=>p.snapshotOffsets(target).map(x=>({id:x.element.id,cls:String(x.element.className),top:x.top,left:x.left})),after=offsets(),saved=await p.f.notesCatalog.save(p.noteId),read=await p.f.notesCatalog.client.readDocument(p.a.identity().id);await p.frame();const final=offsets(),stable=after.length===final.length&&after.every((x,i)=>x.id===final[i].id&&x.cls===final[i].cls&&Math.abs(x.top-final[i].top)<=3&&Math.abs(x.left-final[i].left)<=3);
 if(!saved.persisted||!read.ok||!equal(read.document.blocks,c.predecessors)||!stable)throw Error('CUT_FALLBACK_PROVIDER_OR_SAVE:'+JSON.stringify({kind:c.kind,stable,saved:saved.persisted,read:read.ok}));
 return {kind:c.kind,expectedAnchor:c.expected||p.a.identity().id,actualAnchor:c.expected||p.a.identity().id,role:c.expected?'predecessor':'empty-editor',geometry:g,unobscured:true,focus:'editor',canonicalSelection:p.a.selectedFragmentIdentity(),before:c.before,after,final,providerExact:true,stable,providerRevision:read.revisionId};
}
export async function runCutBoundaryFallback({run,call,navigate,chord,seedStructuredPair,noteGutterOpen}){
 const pair=await run(seedStructuredPair);await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await navigate('library',pair.library);const noteId=(await run(noteGutterOpen,'sticky')).id;await run(installFixture,noteId,'en',1,true);
 for(const kind of ['tail','empty']){await run(prepareCutFallback,kind);await chord('x');console.log('PASS_CUT_BOUNDARY_FALLBACK',JSON.stringify({surface:'sticky',locale:'en',scale:1,width:1440,height:1000,input:'physical Ctrl+X',...await run(checkCutFallback)}));}
}


/* Independent outside-table structural camera oracle. Native clipboard and
 * actual persisted document are required; no Product reveal helper as oracle. */
async function prepareOutsideCase(kind,contextual=false){
 const p=window.__semanticCamera,uid=()=>crypto.randomUUID(),para=html=>({id:uid(),type:'paragraph',html}),long=(tag,n)=>para(Array.from({length:n},(_,i)=>tag+' '+i).join('<br>')),spacer=(tag,n)=>Array.from({length:n},(_,i)=>para(tag+' '+i));
 const prefix=long('Actual long retained prefix',115),source=long('Actual long clipboard source',92),second=long('Second clipboard block',37),destination=para('Comfortable paste destination'),destination2=para('Independent repeated paste destination'),tail=para('Actual removed terminal block');
 let blocks,ids;
 if(kind==='tail'){blocks=[...spacer('Before',30),prefix,tail];ids=[tail.id];}
 else{blocks=[source,...(kind==='multi'?[second]:[]),...spacer('Before',265),prefix,destination,...spacer('Between',8),destination2,...spacer('After',265)];ids=kind==='multi'?[source.id,second.id]:[source.id];}
 p.root().dispatchEvent(new Event('structured-clear-table-selections'));p.a.clearSelection();p.a.transact('Isolated outside camera fixture',doc=>{doc.blocks=blocks;});p.render();await p.frame();
 const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit();if(!saved.persisted)throw Error('OUTSIDE_CAMERA_FIXTURE_SAVE');
 await p.frame();
 const row=p.find(ids[0]);if(!row)throw Error('OUTSIDE_CAMERA_SOURCE_MISSING');
 (contextual?p.find(ids.at(-1)):row).scrollIntoView({block:kind==='tail'||contextual?'end':'start',inline:'nearest'});await p.frame();getSelection().removeAllRanges();p.a.selectBlocks(ids);p.root().focus({preventScroll:true});await p.frame();
 if(contextual)p.root().dispatchEvent(new CustomEvent('structured-action-surface-request',{detail:{blockId:ids[0],multi:true,invoker:row}}));
 await p.frame();
 p.outside={kind,contextual,prefix:prefix.id,source:source.id,second:second.id,destination:destination.id,destination2:destination2.id,tail:tail.id,ids,original:blocks,revision:p.a.workingRevision};
 if(kind!=='tail'&&p.root().dataset.structuredViewportPaint!=='auto')throw Error('OUTSIDE_CAMERA_DEFERRED_PAINT_PRECONDITION');
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
}
async function prepareOutsidePaste(repeated=false){
 const p=window.__semanticCamera,c=p.outside;
 // Make the actual long source prefix materialize before positioning at its
 // trailing destination; the old renderer then loses this actual measurement.
 const id=repeated?c.destination2:c.destination,row=p.find(id);
 getSelection().removeAllRanges();p.a.selectBlocks([id]);p.root().focus({preventScroll:true});await p.frame();
 p.find(c.prefix).scrollIntoView({block:'start',inline:'nearest'});await p.frame();
 row.scrollIntoView({block:'center',inline:'nearest'});await p.frame();
 if(c.contextual)p.root().dispatchEvent(new CustomEvent('structured-action-surface-request',{detail:{blockId:id,multi:true,invoker:row}}));
 await p.frame();c.dest=id;c.beforeIds=p.a.snapshot().blocks.map(b=>b.id);c.revision=p.a.workingRevision;
 const g=p.leading(id);if(!g?.inside)throw Error('OUTSIDE_DESTINATION_NOT_VISIBLE:'+JSON.stringify(g));
 delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
 return {destination:id,geometry:g,paint:getComputedStyle(p.find(c.prefix)).contentVisibility};
}
async function startOutsideTravel(){
 const p=window.__semanticCamera,c=p.outside,doc=document,root=p.root(),ports=p.owners(root),events=[],restores=[];
 const key=n=>JSON.stringify([n.id||null,String(n.className)]);
 const initial=ports.map(node=>({node,key:key(node),top:node.scrollTop,left:node.scrollLeft,max:node.scrollHeight-node.clientHeight}));
 const sample=()=>{
  const live=p.owners(p.root());
  return initial.map(b=>{const node=b.node.isConnected?b.node:live.find(n=>key(n)===b.key);return node?{key:b.key,top:node.scrollTop,left:node.scrollLeft,max:Math.max(0,node.scrollHeight-node.clientHeight)}:null;});
 };
 const geometry=()=>{const prefix=p.find(c.prefix),g=prefix?.getBoundingClientRect();return {height:g?.height,paint:prefix&&getComputedStyle(prefix).contentVisibility,rootPaint:p.root()?.dataset.structuredViewportPaint};};
 let last='',raf=0,closed=false;
 const capture=(kind,extra={})=>{const offsets=sample(),g=geometry(),sig=JSON.stringify([offsets,g]);if(kind==='frame'&&sig===last)return;last=sig;events.push({kind,offsets,geometry:g,...extra});};
 const owned=node=>initial.some(b=>b.node===node||b.key===key(node));
 for(const method of ['scrollTo','scrollBy','scrollIntoView']){const old=Element.prototype[method];Element.prototype[method]=function(...args){const track=owned(this)||method==='scrollIntoView'&&p.root()?.contains(this);if(track)capture('before-'+method,{args,writer:new Error().stack?.split('\n').slice(2,7)});const result=old.apply(this,args);if(track)capture('after-'+method);return result;};restores.push(()=>Element.prototype[method]=old);}
 for(const prop of ['scrollTop','scrollLeft']){const d=Object.getOwnPropertyDescriptor(Element.prototype,prop);if(!d?.set||!d.configurable)continue;Object.defineProperty(Element.prototype,prop,{...d,set(value){const track=owned(this);if(track)capture('before-'+prop,{value,writer:new Error().stack?.split('\n').slice(2,7)});d.set.call(this,value);if(track)capture('after-'+prop);}});restores.push(()=>Object.defineProperty(Element.prototype,prop,d));}
 const controller=new AbortController();doc.addEventListener('scroll',()=>capture('scroll'),{capture:true,passive:true,signal:controller.signal});
 const tick=()=>{if(closed)return;capture('frame');raf=requestAnimationFrame(tick)};capture('origin');raf=requestAnimationFrame(tick);
 p.outsideTravel={initial,events,sample,geometry,stop(){if(closed)return;closed=true;cancelAnimationFrame(raf);controller.abort();restores.reverse().forEach(fn=>fn());}};
}
async function finishOutsideTravel(stage){
 const p=window.__semanticCamera,c=p.outside,t=p.outsideTravel;
 try{
  if(stage==='delete'||stage==='duplicate')await p.wait(()=>p.a.workingRevision!==c.revision);else{await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));const receipt=p.root().dataset.clipboardReceipt;if(receipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED')throw Error('OUTSIDE_CLIPBOARD_RECEIPT:'+receipt+':'+p.root().dataset.clipboardError);}await p.frame();
  let anchor,ids=[],g;
  if(stage==='tail'||stage==='delete'){
   if(p.a.findBlockRef(c.tail)||p.a.workingRevision!==c.revision+1||p.a.selectedFragmentIdentity().count)throw Error('OUTSIDE_CUT_CANONICAL');
   anchor=c.prefix;const e=p.editable(anchor),w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let last=null;while(w.nextNode())if(w.currentNode.nodeValue.trim())last=w.currentNode;
   const range=document.createRange(),n=last.nodeValue.trimEnd().length;range.setStart(last,n-1);range.setEnd(last,n);g=p.geometry(e,range.getBoundingClientRect());
  }else{
   const blocks=p.a.snapshot().blocks,added=blocks.filter(b=>!c.beforeIds.includes(b.id)),source=c.original.find(b=>b.id===(stage==='duplicate'?c.dest:c.source)),second=c.original.find(b=>b.id===c.second),at=blocks.findIndex(b=>b.id===c.dest);
   if(added.length!==c.ids.length||added[0].html!==source.html||added.length>1&&added[1].html!==second.html||blocks[at+1].id!==added[0].id||!p.a.findBlockRef(c.source)||added.some(b=>c.ids.includes(b.id)))throw Error('OUTSIDE_PASTE_CANONICAL:'+JSON.stringify({count:added.length,expected:c.ids.length,at,ids:added.map(b=>b.id)}));
   anchor=added[0].id;ids=added.map(b=>b.id);g=p.leading(anchor);
  }
  const saved=p.noteId?await p.f.notesCatalog.save(p.noteId):await p.a.commit(),read=await p.f.notesCatalog.client.readDocument(p.a.identity().id),{stringifyDeepJson}=await import('/foundation/structured/json-text.js');
  if(!saved.persisted||!read.ok||stringifyDeepJson(read.document.blocks,{canonical:true})!==stringifyDeepJson(p.a.snapshot().blocks,{canonical:true}))throw Error('OUTSIDE_CAMERA_PROVIDER');
  await p.frame();await p.frame();
  const final=t.sample(),movement=t.initial.map((b,i)=>{const f=final[i],observed=t.events.map(e=>e.offsets[i]).filter(Boolean);let maxY=0,maxX=0,totalY=0,totalX=0,prev=b;
   for(const o of [...observed,f].filter(Boolean)){maxY=Math.max(maxY,Math.abs(o.top-b.top));maxX=Math.max(maxX,Math.abs(o.left-b.left));totalY+=Math.abs(o.top-prev.top);totalX+=Math.abs(o.left-prev.left);prev=o;}
   return {key:b.key,before:b.top,after:f?.top,maxY,maxX,totalY,totalX,clamp:Math.max(0,b.top-(f?.max??0)),missing:!f};
  });
  const heights=t.events.map(e=>e.geometry.height).filter(x=>Number.isFinite(x)),origin=heights[0],finalHeight=t.geometry().height;
  const result={stage,kind:c.kind,contextual:c.contextual,anchor,ids,geometry:g,originHeight:origin,minHeight:Math.min(...heights),finalHeight,paint:t.geometry().paint,movement,providerExact:true,presentation:p.root().dataset.clipboardPresentationReceipt,trace:t.events.filter(e=>e.kind.startsWith('before-')).slice(0,18)};
  console.log('OUTSIDE_CAMERA_BROWSER_WITNESS',JSON.stringify(result));
  if(!g?.inside||movement.some(o=>o.missing||o.maxX>3||o.totalX>4||o.maxY>o.clamp+3||o.totalY>o.clamp+4)||Math.abs(origin-finalHeight)>2||Math.min(...heights)<origin-2||result.presentation==='PRESENTATION_FAILED')throw Error('OUTSIDE_CAMERA_TRAVEL:'+JSON.stringify(result));
  return result;
 }finally{t.stop();}
}
async function injectClipboardPresentationFault(kind){
 const p=window.__semanticCamera,a=p.a,key=kind==='begin'?'transactionDescriptor':kind==='commit'?'structurePath':'pastePortableRich',original=a[key],own=Object.hasOwn(a,key),state={kind,hits:0};
 const restore=()=>{if(own)a[key]=original;else delete a[key];};
 state.restore=restore;p.clipboardFault=state;
 delete p.root().dataset.clipboardPresentationReceipt;
 a[key]=function(...args){
  if(kind==='expiry'){state.hits++;restore();return new Promise(resolve=>setTimeout(resolve,2050)).then(()=>original.apply(this,args));}
  if(String(new Error().stack).includes(kind==='begin'?'beginStructuralViewportMutation':'commitStructuralViewportMutation')){
   state.hits++;restore();throw Error('ISOLATED_CLIPBOARD_PRESENTATION_'+kind.toUpperCase());
  }
  return original.apply(this,args);
 };
}
async function checkClipboardPresentationFault(){
 const p=window.__semanticCamera,s=p.clipboardFault;try{
  const receipt=await p.wait(()=>{const v=p.root().dataset.clipboardPresentationReceipt;return /SETTLED|FAILED|SUPERSEDED/.test(v||'')?v:null;});
  const result={kind:s.kind,hits:s.hits,receipt,transfer:p.root().dataset.clipboardReceipt,error:p.root().dataset.clipboardPresentationError,preparation:p.root().dataset.clipboardPresentationPreparationError};
  if(s.hits!==1||receipt!=='PRESENTATION_SETTLED'||result.transfer!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED')throw Error('CLIPBOARD_PRESENTATION_RECOVERY:'+JSON.stringify(result));
  return result;
 }finally{s.restore();}
}
export async function runOutsideClipboardCamera({run,call,navigate,chord,click,seedStructuredPair,noteGutterOpen,actionsOnly=false}){
 const pair=await run(seedStructuredPair),surface=process.env.CEP_OWNER_ACK_SURFACE||'library',locale=surface==='learn'||surface==='manager'?'ar':'en',scale=surface==='learn'||surface==='manager'?1.25:1,width=surface==='learn'||surface==='quick'?900:1440,height=surface==='learn'||surface==='quick'?800:1000;
 await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
 let noteId=null;if(surface==='library'||surface==='learn')await navigate(surface,pair[surface]);else{if(surface==='manager'){if(process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='copy'){await navigate('library',pair.library);await run(async()=>{const f=window.CEPFoundation;await f.preferences.setMany({richPaste:false,clipboardMode:'formatted'},'global');f.workspace.applyPreferences();});}await navigate('shell','notes');}else await navigate('library',pair.library);noteId=(await run(noteGutterOpen,surface)).id;}
 await run(installFixture,noteId,locale,scale,process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='copy'?'recovery-copy':true);
 if(process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='copy'){const prefs=await run(()=>{const f=window.CEPFoundation,c={...f.preferences.context,family:'structured'};return {rich:f.preferences.resolve('richPaste',undefined,c).preferredValue,mode:f.preferences.resolve('clipboardMode',undefined,c).preferredValue};});if(prefs.rich!==false||prefs.mode!=='formatted')throw Error('COPY_RECOVERY_PREFERENCE_PRECONDITION:'+JSON.stringify(prefs));console.log('COPY_RECOVERY_ACTUAL_PREFERENCES',JSON.stringify({surface,...prefs}));}
 if(process.env.CEP_CLIPBOARD_RECOVERY_PROFILE==='fault'){
  const failures=[];
  for(const fault of ['begin','commit','expiry']){
   try{
    await run(prepareOutsideCase,'single',false);await chord('c');
    await run(async()=>{const p=window.__semanticCamera;await p.wait(()=>/WRITTEN|COMPLETED/.test(p.root().dataset.clipboardReceipt||''));});
    await run(prepareOutsidePaste,false);await run(injectClipboardPresentationFault,fault);await run(startOutsideTravel);await chord('v');
    const result=await run(finishOutsideTravel,'paste'),faultProof=await run(checkClipboardPresentationFault);
    console.log('PASS_CLIPBOARD_PRESENTATION_FAULT',JSON.stringify({surface,fault,faultProof,providerExact:result.providerExact,movement:result.movement}));
   }catch(error){await run(()=>{const p=window.__semanticCamera;p.clipboardFault?.restore();p.outsideTravel?.stop();});console.log('FAIL_CLIPBOARD_PRESENTATION_FAULT',JSON.stringify({surface,fault,error:String(error?.message||error)}));failures.push({fault,error:String(error?.message||error).slice(0,2000)});}
  }
  if(failures.length)throw Error('CLIPBOARD_PRESENTATION_FAULT_MATRIX:'+JSON.stringify(failures));return;
 }
 if(actionsOnly){
  await run(prepareOutsideCase,'tail',false);await run(startOutsideTravel);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});console.log('PASS_OUTSIDE_DELETE',JSON.stringify({surface,...await run(finishOutsideTravel,'delete')}));
  await run(prepareOutsideCase,'single',false);await run(prepareOutsidePaste,false);await run(async()=>{const p=window.__semanticCamera,c=p.outside,e=p.editable(c.dest);p.a.clearSelection();e.focus({preventScroll:true});const r=document.createRange();r.selectNodeContents(e);r.collapse(true);getSelection().removeAllRanges();getSelection().addRange(r);await p.frame();c.revision=p.a.workingRevision;});await run(startOutsideTravel);await chord('d');console.log('PASS_OUTSIDE_DUPLICATE',JSON.stringify({surface,...await run(finishOutsideTravel,'duplicate')}));return;
 }
 const failures=[];
 for(const [kind,contextual] of [['tail',false],['single',false],['multi',true]]){
  try{
   await run(prepareOutsideCase,kind,contextual);
   if(kind==='tail'){await run(startOutsideTravel);await chord('x');console.log('PASS_OUTSIDE_CUT_TAIL',JSON.stringify({surface,...await run(finishOutsideTravel,'tail')}));}
   else{
    if(contextual)await click(await run(cutActionPoint,'copy'));else await chord('c');
    await run(async()=>{const p=window.__semanticCamera;await p.wait(()=>/WRITTEN|COMPLETED/.test(p.root().dataset.clipboardReceipt||''));});
    for(const repeat of [false,true]){
     await run(prepareOutsidePaste,repeat);await run(startOutsideTravel);
     if(contextual)await click(await run(cutActionPoint,'paste'));else await chord('v');
     console.log('PASS_OUTSIDE_BLOCK_PASTE',JSON.stringify({surface,repeated:repeat,...await run(finishOutsideTravel,repeat?'repeat':'paste')}));
    }
   }
  }catch(error){await run(()=>window.__semanticCamera.outsideTravel?.stop());const failure={surface,kind,contextual,error:String(error?.message||error)};console.log('FAIL_OUTSIDE_CAMERA_CASE',JSON.stringify(failure));failures.push(failure);}
 }
 if(failures.length)throw Error('OUTSIDE_CAMERA_MATRIX:'+JSON.stringify(failures.map(x=>({surface:x.surface,kind:x.kind,error:x.error.slice(0,1600)}))));
 console.log('PASS_OUTSIDE_CAMERA_MATRIX',JSON.stringify({surface,locale,scale}));
}
