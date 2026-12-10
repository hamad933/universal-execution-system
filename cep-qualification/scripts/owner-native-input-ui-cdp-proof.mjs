// Isolated Windows runner only. A mounted host is seeded, but selection and
// clipboard input are physical CDP mouse/key gestures, never selectTyped or focus().
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function chord(call,key){
 const code='Key'+key.toUpperCase(),vk=key.toUpperCase().charCodeAt(0);
 await call('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
 await call('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
}
async function click(call,p,ctrl=false){
 const point={x:p.x,y:p.y,modifiers:ctrl?2:0};
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
 await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
 await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',buttons:0,clickCount:1});
}
export async function editorNativeInputProof({run,call,setup,tableSetup,tableFinish}){
 await setup({locale:'en',scale:1,width:1440,height:1000,side:'left'});
 const seed=await run(async()=>{
  const p=globalThis.__ownerMarquee,{a,table}=p;
  const cell=table.children[0],source=cell.children[0];const extra={id:crypto.randomUUID(),type:'paragraph',html:'Nested destination'};
  a.transact('Isolated native input witnesses',doc=>{const t=doc.blocks.find(b=>b.id===table.id);t.children.forEach((c,i)=>c.children[0].html='Cell witness '+i);t.children[0].children.push(extra);});
  const f=window.CEPFoundation;if(p.noteId){f.api.syncNoteFromCanonical(p.noteId);f.api.renderNotes();}else f.api.renderSurface('main');
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  p.root=p.noteId?document.querySelector('[data-note-id="'+CSS.escape(p.noteId)+'"] .noteeditor'):document.querySelector('#blockList');if(!p.root)throw Error('NATIVE_EDITOR_REMOUNT_MISSING');
  p.table=a.findBlockRef(table.id).block;
  globalThis.__nativeInput={a,root:p.root,source:p.ids[0],target:p.ids[1],nested:source.id,nestedTarget:extra.id,tableId:table.id,events:[]};
  const s=globalThis.__nativeInput;
  document.addEventListener('keydown',e=>{if(e.isTrusted&&e.ctrlKey&&['KeyC','KeyX','KeyV'].includes(e.code))s.events.push(e.code);},{capture:true});
  return {host:p.noteId?'notes-'+globalThis.__ownerNoteGutter.kind:window.CEPFoundation.consumer,source:s.source,target:s.target,nested:s.nested,nestedTarget:s.nestedTarget};
 });
 async function point(id){return run(async id=>{
  const p=globalThis.__nativeInput,root=p.root,row=root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]');if(!row)throw Error('NATIVE_INPUT_ROW_MISSING:'+id);
  const body=row.querySelector(':scope > .blockcontent > .blockbody')||row;body.scrollIntoView({block:'center',inline:'nearest'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const r=body.getBoundingClientRect();for(const fy of [.5,.3,.7])for(const fx of [.25,.5,.75]){const x=Math.round(r.left+r.width*fx),y=Math.round(r.top+r.height*fy),hit=document.elementFromPoint(x,y);if(hit?.closest('[data-structured-block-id]')===row&&!hit.closest('button,input,textarea,select,[data-block-handle]'))return {x,y};}throw Error('NATIVE_INPUT_ROW_HIT:'+id);
 },id);}
 async function selected(id){return run(async id=>{
  const p=globalThis.__nativeInput;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const actual=p.a.selectedFragmentIdentity(),bar=document.querySelector('#selectionToolbar');if(actual.blockIds.length!==1||actual.blockIds[0]!==id||!p.root.contains(document.activeElement)||!bar||bar.hidden||!bar.querySelector('[data-selected-command=copy]'))throw Error('NATIVE_INPUT_SELECTION:'+JSON.stringify({id,actual,focus:document.activeElement?.outerHTML?.slice(0,200),bar:bar?.hidden}));
  delete p.root.dataset.clipboardReceipt;delete p.root.dataset.clipboardError;return {id,mode:actual.mode};
 },id);}
 async function capture(id,intent){return run(async(id,intent)=>{
  const p=globalThis.__nativeInput,{inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');
  for(let i=0;i<200;i++){try{const v=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);if(v.portable?.blocks?.[0]?.id===id&&(intent==='copy'?v.nativeCopy:v.nativeMove)&&(intent==='copy'||!p.a.findBlockRef(id)))return {id,intent,types:v.nativeMove?'move':'copy',sourcePresent:!!p.a.findBlockRef(id)};}catch{}if(p.root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_FAILED')break;await new Promise(r=>setTimeout(r,25));}
  throw Error('NATIVE_INPUT_CAPTURE:'+JSON.stringify({id,intent,status:p.root.dataset.clipboardReceipt,error:p.root.dataset.clipboardError,events:p.events}));
 },id,intent);}
 async function markPaste(){return run(()=>{
  const p=globalThis.__nativeInput;p.before=JSON.stringify(p.a.snapshot().blocks);p.revision=p.a.workingRevision;delete p.root.dataset.clipboardReceipt;delete p.root.dataset.clipboardError;return p.revision;
 });}
 async function pasted(id,moving){return run(async(id,moving)=>{
  const p=globalThis.__nativeInput;for(let i=0;i<250&&p.a.workingRevision===p.revision;i++)await new Promise(r=>setTimeout(r,20));
  for(let i=0;i<200&&p.root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_PENDING';i++)await new Promise(r=>setTimeout(r,20));
  const ids=p.a.selectedFragmentIdentity().blockIds;
  if(p.a.workingRevision!==p.revision+1||ids.length!==1||moving!==ids.includes(id)||!p.root.contains(document.activeElement)||JSON.stringify(p.a.snapshot().blocks)===p.before)throw Error('NATIVE_INPUT_REPEAT:'+JSON.stringify({moving,id,ids,rev:p.a.workingRevision,expected:p.revision+1,active:document.activeElement?.outerHTML?.slice(0,160),error:p.root.dataset.clipboardError,events:p.events}));
  return ids[0];
 },id,moving);}
 async function clearSelection(){
  for(let i=0;i<3;i++){await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});}
  const count=await run(()=>globalThis.__nativeInput.a.selectedFragmentIdentity().count);if(count)throw Error('NATIVE_INPUT_CLEAR_SELECTION:'+count);
 }
 for(const [source,target] of [[seed.source,seed.target],[seed.nested,seed.nestedTarget]]){
  for(const intent of ['copy','cut']){
   await clearSelection();await click(call,await point(source),true);await selected(source);
   await chord(call,intent==='copy'?'c':'x');await capture(source,intent);
   if(intent==='copy'||source===seed.source){await clearSelection();await click(call,await point(target),true);await selected(target);}
   const inserted=[];for(let step=0;step<3;step++){await markPaste();await chord(call,'v');inserted.push(await pasted(source,intent==='cut'&&step===0));}
   if(new Set(inserted).size!==3)throw Error('NATIVE_INPUT_DUPLICATE_IDS');
   console.log('PASS_OWNER_REAL_EDITOR_REPEAT',JSON.stringify({host:seed.host,source,intent,inserted}));
  }
 }
 // Re-seed only before the new independent table selection case.
 await setup({locale:'en',scale:1,width:1440,height:1000,side:'left'});
 await run(async()=>{const p=globalThis.__ownerMarquee,{createStructuredTable}=await import('/foundation/structured/table.js');const targets=[1,2].map(()=>createStructuredTable('owner-repeat-'+crypto.randomUUID(),{rows:2,columns:2}));for(const t of targets)t.table.columns.forEach(c=>c.size=112);p.a.transact('Cell clipboard witness',doc=>{const source=doc.blocks.find(b=>b.id===p.table.id);source.table.columns.forEach(c=>c.size=112);source.children.forEach((c,i)=>c.children[0].html=String(i+1));doc.blocks.push(...targets);});const f=window.CEPFoundation;if(p.noteId){f.api.syncNoteFromCanonical(p.noteId);f.api.renderNotes();}else f.api.renderSurface('main');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));p.root=p.noteId?document.querySelector('[data-note-id="'+CSS.escape(p.noteId)+'"] .noteeditor'):document.querySelector('#blockList');p.table=p.a.findBlockRef(p.table.id).block;globalThis.__nativeCellTargets=targets.map(t=>t.id);});
 const t=await tableSetup('left',true);
 console.log('NOTE_TABLE_TARGET',JSON.stringify(t));
 await run(()=>{const p=globalThis.__ownerMarquee,g=p.tableGesture,describe=e=>e?{tag:e.tagName,cls:String(e.className).slice(0,100),editable:!!e.closest('[contenteditable=true]'),table:e.closest('[data-structured-table]')?.dataset.structuredTable,cell:e.closest('[data-table-cell]')?.dataset.tableCell}:null;g.diagnostic={root:p.root.getBoundingClientRect().toJSON(),start:describe(document.elementFromPoint(g.start.x,g.start.y)),end:describe(document.elementFromPoint(g.end.x,g.end.y)),events:[]};const ac=new AbortController();g.ac=ac;for(const name of ['pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture'])document.addEventListener(name,e=>{if(!e.isTrusted)return;const row={name,x:e.clientX,y:e.clientY,target:describe(e.target)};g.diagnostic.events.push(row);queueMicrotask(()=>{row.prevented=e.defaultPrevented;row.overlay=!!document.querySelector('.structured-table-marquee');row.ids=p.a.selectedFragmentIdentity().blockIds;});},{capture:true,signal:ac.signal});});
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',...t.start});await call('Input.dispatchMouseEvent',{type:'mousePressed',...t.start,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseMoved',...t.end,button:'left',buttons:1});await pause(80);await call('Input.dispatchMouseEvent',{type:'mouseReleased',...t.end,button:'left',buttons:0,clickCount:1});
 console.log('NOTE_TABLE_DIAGNOSTIC',JSON.stringify(await run(()=>{const g=globalThis.__ownerMarquee.tableGesture;g.ac.abort();return g.diagnostic;})));
 await tableFinish();
 await run(async()=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const p=globalThis.__ownerMarquee,bar=document.querySelector('[data-cell-selection-toolbar=true]');
  if(!bar||!bar.getClientRects().length||!bar.querySelector('[data-cell-selection-command=copy-selection]:not(:disabled)')||!p.root.contains(document.activeElement))throw Error('CELL_CONTEXTUAL_PANE_MISSING');
  globalThis.__nativeCellProof={p,before:p.table.children.map(c=>({id:c.id,children:c.children.map(b=>({id:b.id,html:b.html}))}))};
  delete p.root.dataset.clipboardReceipt;delete p.root.dataset.clipboardError;
 });
 await chord(call,'c');
 await run(async()=>{const {p,before}=globalThis.__nativeCellProof,{inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js'),{readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js');for(let i=0;i<200;i++){try{const v=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document);if(v.nativeCopy&&v.portable.source.cellSelection?.tableId===p.table.id&&v.portable.blocks[0].children.length===before.length)return true;}catch{}await new Promise(r=>setTimeout(r,25));}throw Error('CELL_NATIVE_COPY:'+p.root.dataset.clipboardError);});
 await chord(call,'x');
 await run(async()=>{const {p}=globalThis.__nativeCellProof;for(let i=0;i<200;i++){const t=p.a.findBlockRef(p.table.id).block;if(t.children.every(c=>c.children.every(b=>!b.html)))return true;await new Promise(r=>setTimeout(r,25));}throw Error('CELL_NATIVE_CUT:'+p.root.dataset.clipboardError);});
 const cellReceipts=[];for(let step=0;step<3;step++){
  if(step>0){
   await run(step=>{const p=globalThis.__ownerMarquee;p.table=p.a.findBlockRef(globalThis.__nativeCellTargets[step-1]).block;},step);
   const t=await tableSetup('left',true);
   await call('Input.dispatchMouseEvent',{type:'mouseMoved',...t.start});await call('Input.dispatchMouseEvent',{type:'mousePressed',...t.start,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseMoved',...t.end,button:'left',buttons:1});await pause(80);await call('Input.dispatchMouseEvent',{type:'mouseReleased',...t.end,button:'left',buttons:0,clickCount:1});await tableFinish();
  }
  await run(()=>{const q=globalThis.__nativeCellProof;q.revision=q.p.a.workingRevision;delete q.p.root.dataset.clipboardReceipt;delete q.p.root.dataset.clipboardError;});
  await chord(call,'v');
  cellReceipts.push(await run(async step=>{const q=globalThis.__nativeCellProof,{p,before}=q;for(let i=0;i<250&&p.a.workingRevision===q.revision;i++)await new Promise(r=>setTimeout(r,20));for(let i=0;i<200&&p.root.dataset.clipboardReceipt==='SYSTEM_CLIPBOARD_PENDING';i++)await new Promise(r=>setTimeout(r,20));const actual=p.a.findBlockRef(p.table.id).block.children.map(c=>({id:c.id,children:c.children.map(b=>({id:b.id,html:b.html}))}));if(p.a.workingRevision!==q.revision+1||actual.some((c,i)=>(step===0&&c.id!==before[i].id)||c.children.some((b,j)=>b.html!==before[i].children[j].html||((b.id===before[i].children[j].id)!==(step===0))))||!p.root.contains(document.activeElement))throw Error('CELL_NATIVE_REPEAT:'+JSON.stringify({step,actual,before,receipt:p.root.dataset.clipboardReceipt,error:p.root.dataset.clipboardError}));return actual.flatMap(c=>c.children.map(b=>b.id));},step));
 }
 if(new Set(cellReceipts.flat()).size!==cellReceipts.flat().length)throw Error('CELL_NATIVE_REPEAT_DUPLICATE_IDENTITIES');
 console.log('PASS_OWNER_REAL_CELL_REPEAT',JSON.stringify({host:seed.host,steps:cellReceipts.length,pane:true}));
 // Occupied cells are protected, including a repeated native paste. Then
 // exercise independent empty target ranges while the first admission waits.
 await run(()=>{const q=globalThis.__nativeCellProof;q.occupiedRevision=q.p.a.workingRevision;q.occupiedSnapshot=JSON.stringify(q.p.a.findBlockRef(q.p.table.id).block);delete q.p.root.dataset.clipboardReceipt;delete q.p.root.dataset.clipboardError;});
 await chord(call,'v');
 await run(async()=>{const q=globalThis.__nativeCellProof;for(let i=0;i<160&&q.p.root.dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_FAILED';i++)await new Promise(r=>setTimeout(r,25));if(q.p.root.dataset.clipboardError!=='TABLE_CONTENT_CONFIRMATION_REQUIRED'||q.p.a.workingRevision!==q.occupiedRevision||JSON.stringify(q.p.a.findBlockRef(q.p.table.id).block)!==q.occupiedSnapshot)throw Error('CELL_OCCUPIED_PASTE_PROTECTION');});
 await run(async()=>{const q=globalThis.__nativeCellProof,p=q.p,{createStructuredTable}=await import('/foundation/structured/table.js'),targets=Array.from({length:5},()=>createStructuredTable('owner-burst-'+crypto.randomUUID(),{rows:2,columns:2}));for(const t of targets)t.table.columns.forEach(c=>c.size=112);p.a.transact('Independent empty cell paste targets',doc=>{doc.blocks.push(...targets);});const f=window.CEPFoundation;if(p.noteId){f.api.syncNoteFromCanonical(p.noteId);f.api.renderNotes();}else f.api.renderSurface('main');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));p.root=p.noteId?document.querySelector('[data-note-id="'+CSS.escape(p.noteId)+'"] .noteeditor'):document.querySelector('#blockList');q.burstTargets=targets.map(t=>t.id);q.burstRevision=p.a.workingRevision;const owner=p.a.clipboardOwner,original=owner.pasteTableCells;q.burstStarted=false;let release;const gate=new Promise(r=>release=r);q.releaseBurst=()=>{release();owner.pasteTableCells=original;};let first=true;owner.pasteTableCells=async function(...args){if(first){first=false;q.burstStarted=true;await gate;}return original.apply(this,args);};});
 try{for(let i=0;i<5;i++){await run(i=>{const q=globalThis.__nativeCellProof;q.p.table=q.p.a.findBlockRef(q.burstTargets[i]).block;},i);const g=await tableSetup('left',true);await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.start});await call('Input.dispatchMouseEvent',{type:'mousePressed',...g.start,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.end,button:'left',buttons:1});await pause(80);await call('Input.dispatchMouseEvent',{type:'mouseReleased',...g.end,button:'left',buttons:0,clickCount:1});await tableFinish();await chord(call,'v');}await run(async()=>{const q=globalThis.__nativeCellProof;for(let i=0;i<120&&!q.burstStarted;i++)await new Promise(r=>setTimeout(r,25));if(!q.burstStarted)throw Error('CELL_BURST_NOT_ADMITTED');});}finally{await run(()=>globalThis.__nativeCellProof.releaseBurst());}
 const burstCells=await run(async()=>{const q=globalThis.__nativeCellProof,{p,before}=q;for(let i=0;i<400&&p.a.workingRevision<q.burstRevision+5;i++)await new Promise(r=>setTimeout(r,25));const actual=q.burstTargets.map(id=>p.a.findBlockRef(id).block.children.map(c=>({id:c.id,children:c.children.map(b=>({id:b.id,html:b.html}))}))),ids=actual.flatMap(t=>t.flatMap(c=>c.children.map(b=>b.id)));if(p.a.workingRevision!==q.burstRevision+5||actual.some(t=>t.some((c,i)=>c.children.some((b,j)=>b.html!==before[i].children[j].html||b.id===before[i].children[j].id)))||new Set(ids).size!==ids.length||!p.root.contains(document.activeElement))throw Error('CELL_BURST_DROPPED:'+JSON.stringify({revision:p.a.workingRevision,expected:q.burstRevision+5,actual,receipt:p.root.dataset.clipboardReceipt,error:p.root.dataset.clipboardError}));return {gestures:5,revisions:5,targets:q.burstTargets,occupiedPreserved:true};});console.log('PASS_OWNER_REAL_CELL_BURST',JSON.stringify({host:seed.host,...burstCells}));
 const saved=await run(async()=>{const f=window.CEPFoundation,p=globalThis.__ownerMarquee,a=p.a,{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),expected=stringifyDeepJson(a.snapshot().blocks,{canonical:true}),r=p.noteId?await f.notesCatalog.save(p.noteId):await a.commit(),read=await a.persistence.client.readDocument(a.identity().id),exact=stringifyDeepJson(read.document?.blocks,{canonical:true})===expected;if(!read.ok||!exact||(!p.noteId&&!r.persisted))throw Error('NATIVE_INPUT_PROVIDER_NOT_SAVED:'+JSON.stringify({noteId:p.noteId,receipt:r?.status||r?.code,read:read?.code,exact}));return {revision:read.revisionId,readback:true,exact};});console.log('PASS_OWNER_REAL_EDITOR_PROVIDER',JSON.stringify(saved));
}
export async function spatialNativeInputProof({run,call,surface,stateId,sourceId,targetId,groupId,caseKind,caseIntent}){
 const ids=await run(async(surface,sourceId,targetId,groupId)=>{
  const f=window.CEPFoundation,owner=surface==='visualize'?f.m0Composition.adapter:f.m0Composition.domain,{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js'),session=spatialClipboardSession(owner,surface);
  const nodes=()=>surface==='visualize'?owner.model.nodes:surface==='labs'?owner.definition.tasks:surface==='enterprise'?owner.relations.nodes:owner.definition.phases.flatMap(p=>p.elements);
  const groups=()=>f.spatialTools.view().model.collections;
  globalThis.__nativeSpatial={surface,owner,session,nodes,groups,events:[],diagnostics:[]};const q=globalThis.__nativeSpatial;const status=f.workspace.status,transfer=owner.transferSelection;f.workspace.status=function(...args){if(args[1]==='error')q.diagnostics.push({status:String(args[0])});return status.apply(this,args);};if(typeof transfer==='function')owner.transferSelection=function(...args){try{const result=transfer.apply(this,args);q.diagnostics.push({transfer:args[0]?.intent,result:result?.ok,refs:args[0]?.destinationRefs});return result;}catch(e){q.diagnostics.push({transfer:args[0]?.intent,error:e.message,refs:args[0]?.destinationRefs});throw e;}};
  document.addEventListener('keydown',e=>{if(e.isTrusted&&e.ctrlKey&&['KeyC','KeyX','KeyV'].includes(e.code)){q.events.push(e.code);if(e.code==='KeyV')q.diagnostics.push({key:'V',focus:document.activeElement?.outerHTML?.slice(0,180),target:e.target?.outerHTML?.slice(0,180),busy:q.session.busy});}},{capture:true});
  return {nodes:nodes().map(n=>n.id),groups:groups().map(g=>g.id)};
 },surface,sourceId,targetId,groupId);
 const hit=async(kind,id)=>run(async(kind,id)=>{const sel=kind==='collection'?'[data-collection-header="'+CSS.escape(id)+'"]':'[data-node="'+CSS.escape(id)+'"]';let diagnostic=null;for(let attempt=0;attempt<20;attempt++){await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const v=window.CEPFoundation.spatialTools.view(),element=v.svg.querySelector(sel);if(!element){diagnostic={missing:true};continue;}const r=element.getBoundingClientRect(),view=v.svg.getBoundingClientRect(),left=Math.max(r.left,view.left,0),right=Math.min(r.right,view.right,innerWidth),top=Math.max(r.top,view.top,0),bottom=Math.min(r.bottom,view.bottom,innerHeight),blockers=[];if(right>left&&bottom>top)for(const fy of [.5,.25,.75,.1,.9])for(const fx of [.5,.25,.75,.1,.9,.05,.95,.15,.85]){const x=Math.round(left+(right-left)*fx),y=Math.round(top+(bottom-top)*fy),target=document.elementFromPoint(x,y);if(target?.closest(sel)===element&&!target.closest('[data-collection-resize]'))return {x,y};if(blockers.length<5)blockers.push(target?.outerHTML?.slice(0,160));}diagnostic={rect:r.toJSON(),view:view.toJSON(),blockers};}throw Error('NATIVE_SPATIAL_HIT:'+id+':'+JSON.stringify(diagnostic));},kind,id);
 const selected=async(kind,id)=>run(async(kind,id)=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const v=window.CEPFoundation.spatialTools.view(),refs=v.model.selectionKernel.selectedRefs();if(refs.length!==1||refs[0].kind!==kind||refs[0].id!==id||!v.host.contains(document.activeElement))throw Error('NATIVE_SPATIAL_SELECTION:'+JSON.stringify({kind,id,refs,focus:document.activeElement?.outerHTML?.slice(0,200)}));return refs;},kind,id);
 if(caseKind==='collection'&&!ids.groups.includes(groupId))throw Error('NATIVE_SPATIAL_GROUP_NOT_MOUNTED:'+JSON.stringify(ids));
 for(const [kind,id] of [[caseKind,caseKind==='collection'?groupId:sourceId]]){
  for(const intent of [caseIntent]){
   await click(call,await hit(kind,id));await selected(kind,id);
   await run(()=>{const p=globalThis.__nativeSpatial;p.prior=p.session.capture;});
   await chord(call,intent==='copy'?'c':'x');
   await run(async intent=>{const p=globalThis.__nativeSpatial;for(let i=0;i<200&&p.session.capture===p.prior;i++)await new Promise(r=>setTimeout(r,25));if(!p.session.capture||p.session.capture===p.prior||(p.session.capture.intent??p.session.capture.data?.intent)!==intent)throw Error('NATIVE_SPATIAL_CAPTURE:'+JSON.stringify({surface:p.surface,intent,events:p.events,observedIntent:p.session.capture?.intent??p.session.capture?.data?.intent}));const c=p.session.capture,items=await navigator.clipboard.read();let exact=false;for(const item of items){if(!item.types.includes('text/html'))continue;const html=await(await item.getType('text/html')).text(),t=document.createElement('template');t.innerHTML=html;for(const marker of ['data-cep-visualize-transfer','data-cep-lab-transfer','data-cep-scenario-transfer']){const raw=t.content.querySelector('['+marker+']')?.getAttribute(marker);if(raw&&decodeURIComponent(raw)===c.wire)exact=true;}}if(!exact)throw Error('NATIVE_SPATIAL_OS_CUSTODY');return true;},intent);
   await click(call,await hit('node',targetId));await selected('node',targetId);
   // Five independent trusted native gestures while the first real save
   // acknowledgement is delayed. Never replace the real provider receipt.
   const burst=5;
   await run(()=>{const p=globalThis.__nativeSpatial,method=p.surface==='visualize'?'saveWorking':'saveDraft',original=p.owner[method];p.before=p.nodes().map(n=>n.id);p.beforeGroups=p.groups().map(g=>g.id);p.burstEvents=p.events.filter(e=>e==='KeyV').length;let release;const gate=new Promise(r=>release=r);p.releaseBurst=()=>{release();p.owner[method]=original;};let first=true;p.owner[method]=async function(...args){const hold=first;first=false;const result=await original.apply(this,args);if(hold){p.burstAcknowledged=true;await gate;}return result;};});
   try{
    for(let step=0;step<burst;step++)await chord(call,'v');
    await run(async burst=>{const p=globalThis.__nativeSpatial;for(let i=0;i<150&&!p.burstAcknowledged;i++)await new Promise(r=>setTimeout(r,25));if(!p.burstAcknowledged||!p.session.busy||p.events.filter(e=>e==='KeyV').length-p.burstEvents!==burst)throw Error('NATIVE_SPATIAL_BURST_NOT_OVERLAPPED:'+JSON.stringify({busy:p.session.busy,ack:p.burstAcknowledged,events:p.events}));},burst);
   }finally{await run(()=>globalThis.__nativeSpatial.releaseBurst());}
   const burstResult=await run(async(kind,intent,burst,stateId)=>{const p=globalThis.__nativeSpatial,c=p.session.capture,copies=burst-(intent==='cut'?1:0),expected=copies*(kind==='collection'?2:1);for(let i=0;i<600;i++){if(!p.session.busy&&!c.pending&&p.nodes().length===p.before.length+expected)break;await new Promise(r=>setTimeout(r,25));}const after=p.nodes().map(n=>n.id),fresh=after.filter(id=>!p.before.includes(id)),newGroups=p.groups().map(g=>g.id).filter(id=>!p.beforeGroups.includes(id));if(p.session.busy||c.pending||fresh.length!==expected||new Set(after).size!==after.length||!p.before.every(id=>after.includes(id))||newGroups.length!==(kind==='collection'?copies:0)||intent==='cut'&&!c.moveSettled)throw Error('NATIVE_SPATIAL_BURST_DROPPED:'+JSON.stringify({surface:p.surface,intent,kind,fresh,newGroups,expected,busy:p.session.busy,pending:c.pending?.result,events:p.events,diagnostics:p.diagnostics}));const read=await p.owner.persistence.read(stateId,null,'COMMITTED',true),payload=read.payload,stored=p.surface==='visualize'?payload.nodes?.map(n=>n.id):p.surface==='labs'?payload.definition?.tasks?.map(n=>n.id):p.surface==='enterprise'?payload.relationState?.nodes?.map(n=>n.id):payload.definition?.phases?.flatMap(ph=>ph.elements.map(n=>n.id));if(!read.ok||!stored||after.some(id=>!stored.includes(id)))throw Error('NATIVE_SPATIAL_BURST_READBACK');return {fresh,newGroups,readback:true,overlap:true};},kind,intent,burst,stateId);
   console.log('PASS_OWNER_REAL_SPATIAL_BURST',JSON.stringify({surface,kind,intent,burst,result:burstResult}));
   // Verify one further naturally focused gesture after the queue settles.
   for(let step=1;step<2;step++){
    const count=await run(()=>{const p=globalThis.__nativeSpatial;p.before=p.nodes().map(n=>n.id);p.beforeGroups=p.groups().map(g=>g.id);return p.before.length;});
    await chord(call,'v');
    const result=await run(async(kind,intent,step,stateId)=>{
     const p=globalThis.__nativeSpatial,moving=intent==='cut'&&step===0,expected=moving?0:kind==='collection'?2:1,c=p.session.capture;
     for(let i=0;i<300;i++){const delta=p.nodes().length-p.before.length;if(!p.session.busy&&!c.pending&&(moving?c.moveSettled:delta===expected))break;await new Promise(r=>setTimeout(r,25));}
     const after=p.nodes().map(n=>n.id),groups=p.groups().map(g=>g.id),fresh=after.filter(n=>!p.before.includes(n)),newGroups=groups.filter(g=>!p.beforeGroups.includes(g));
     if(p.session.busy||c.pending||fresh.length!==expected||p.before.some(id=>!after.includes(id))||new Set(after).size!==after.length||newGroups.length!==(moving||kind==='node'?0:1)||intent==='cut'&&!c.moveSettled||!window.CEPFoundation.spatialTools.view().host.contains(document.activeElement))throw Error('NATIVE_SPATIAL_REPEAT:'+JSON.stringify({surface:p.surface,kind,intent,step,fresh,newGroups,busy:p.session.busy,pending:c.pending?.result,events:p.events,focus:document.activeElement?.outerHTML?.slice(0,180)}));
     const read=await p.owner.persistence.read(stateId,null,'COMMITTED',true);if(!read.ok)throw Error('NATIVE_SPATIAL_PROVIDER_READBACK');const payload=read.payload,stored=p.surface==='visualize'?payload.nodes?.map(n=>n.id):p.surface==='labs'?payload.definition?.tasks?.map(n=>n.id):p.surface==='enterprise'?payload.relationState?.nodes?.map(n=>n.id):payload.definition?.phases?.flatMap(ph=>ph.elements.map(n=>n.id));if(!stored||!fresh.every(id=>stored.includes(id))||!p.before.every(id=>stored.includes(id)))throw Error('NATIVE_SPATIAL_DURABLE_IDS:'+JSON.stringify({surface:p.surface,fresh,storedCount:stored?.length}));return {fresh,newGroups,readback:true};
    },kind,intent,step,stateId);console.log('PASS_OWNER_REAL_SPATIAL_REPEAT',JSON.stringify({surface,kind,intent,step,count,result}));
   }
  }
 }
}

export async function sourceRelationNativeProof({run,call}){
 const seed=await run(async()=>{
  const f=window.CEPFoundation,a=f.m0Composition.adapter,projection=a.canonicalProjection(),truth=a.providerTruth();
  if(!projection.canonical||truth.relationMutation!=='AVAILABLE_BY_PROVIDER_CONTRACT')throw Error('SOURCE_RELATION_TEST_PROVIDER_UNAVAILABLE:'+JSON.stringify(truth));
  const eligible=projection.objects.filter(row=>row.canonicalRef?.sourceDomain==='structured');
  const pair=eligible.slice(0,12).flatMap(source=>eligible.slice(0,12).filter(target=>source.objectId!==target.objectId&&!projection.relations.some(e=>e.sourceObjectId===source.objectId&&e.targetObjectId===target.objectId)).map(target=>[source.objectId,target.objectId]))[0];
  if(!pair)throw Error('SOURCE_RELATION_ISOLATED_FIXTURE_PAIR_UNAVAILABLE');
  const operationId=crypto.randomUUID(),payload={sourceObjectId:pair[0],targetObjectId:pair[1],type:'RELATES_TO',context:{action:'CREATE',expectedRevision:0,operationId}},created=await a.link(payload);
  if(!created.ok||!created.readback)throw Error('SOURCE_RELATION_FIXTURE_CREATE:'+JSON.stringify(created));
  a.syncCanonicalProjection();
  const id=created.readback.id,edgeId='cep-relation:'+id,edge=a.model.edges.find(e=>e.id===edgeId);
  if(!edge)throw Error('SOURCE_RELATION_FIXTURE_EDGE_MISSING');
  // The isolated current slot has real provider data, but Path membership is
  // independent from other views. Give the two fixture endpoints explicit
  // membership, and keep the rest of the source data intact.
  const endpointIds=new Set([edge.source,edge.target]);
  for(const n of a.representationNodes()){
    const views=a.representationRecord(n.id).views;
    if(endpointIds.has(n.id)&&!views.includes('PATH')||!endpointIds.has(n.id)&&views.includes('PATH')){
      const changed=a.setRepresentationViews({representationId:n.id,views:endpointIds.has(n.id)?[...views,'PATH']:views.filter(m=>m!=='PATH'),expectedMapId:a.activeMapId,expectedViews:views});
      if(!changed.ok)throw Error('SOURCE_RELATION_FIXTURE_MEMBERSHIP:'+JSON.stringify(changed));
    }
  }
  f.m0Composition.binding.setView('PATH');f.m0Composition.presentation.render();
  if(!a.relationProjection('PATH').some(e=>e.id===edgeId))throw Error('SOURCE_RELATION_PATH_PROJECTION_MISSING');
  const v=f.spatialTools.view();v.render();v.frame([edge.source,edge.target]);
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const saved=await a.saveWorking();
  if(!saved.ok||!saved.persisted||!saved.readback)throw Error('SOURCE_RELATION_FIXTURE_SAVE:'+JSON.stringify({ok:saved.ok,persisted:saved.persisted,code:saved.code,saveState:saved.saveState,readback:saved.readback,currentStateMatches:saved.currentStateMatches}));
  const pendingReceipts=[],original=a.provider.onPendingChange;
  a.provider.onPendingChange=async function(...args){const receipt=await original.apply(this,args);if(args[0]==='PERSIST_BEFORE_COMMIT')pendingReceipts.push({ok:receipt?.ok,persisted:receipt?.persisted,readback:receipt?.readback,currentStateMatches:receipt?.currentStateMatches,code:receipt?.code,saveState:receipt?.saveState,revision:receipt?.revision,digest:!!receipt?.digest,slotIdentity:receipt?.slotIdentity,persistedCapturedState:receipt?.persistedCapturedState});return receipt;};
  globalThis.__ownerSourceRelation={a,id,edgeId,pair,revision:created.readback.revision,unrelated:projection.relations.map(e=>[e.id,e.revision]),pendingReceipts};
  return {id,edgeId,pair,revision:created.readback.revision,authority:truth.authority};
 });
 const edgePoint=()=>run(async()=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const q=globalThis.__ownerSourceRelation,v=window.CEPFoundation.spatialTools.view(),selector='[data-edge="'+CSS.escape(q.edgeId)+'"]',edge=v.svg.querySelector(selector),line=edge?.querySelector('.relation-line');
  if(!line)throw Error('SOURCE_RELATION_REAL_EDGE_MISSING:'+JSON.stringify({mode:q.a.activeViewMode,rows:q.a.workingPathProjection().map(n=>n.representationId),edges:v.model.edges.map(e=>[e.id,e.source,e.target]),projection:q.a.relationProjection('PATH').map(e=>e.id)}));
  const n=line.getTotalLength(),m=line.getScreenCTM();for(const k of [.5,.4,.6,.3,.7,.2,.8]){const p=line.getPointAtLength(n*k),screen=new DOMPoint(p.x,p.y).matrixTransform(m),x=Math.round(screen.x),y=Math.round(screen.y);for(const dy of [0,-2,2,-4,4]){if(document.elementFromPoint(x,y+dy)?.closest(selector)===edge)return {x,y:y+dy};}}
  throw Error('SOURCE_RELATION_PHYSICAL_HIT_UNAVAILABLE:'+JSON.stringify({rect:edge.getBoundingClientRect().toJSON(),edge:q.edgeId}));
 });
 const controlPoint=selector=>run(async selector=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const b=document.querySelector(selector);if(!b||b.disabled||!b.getClientRects().length)throw Error('SOURCE_RELATION_CONTROL_UNAVAILABLE:'+selector);
  b.scrollIntoView({block:'nearest',inline:'nearest'});const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
 },selector);
 const selectSource=async()=>{
  await click(call,await edgePoint());
  await run(()=>{const q=globalThis.__ownerSourceRelation,f=window.CEPFoundation,v=f.spatialTools.view(),refs=v.model.selectionKernel.selectedRefs(),edit=f.registry.availability('spatial.selection.editEdge'),unlink=f.registry.availability('spatial.selection.unlinkEdge');if(refs.length!==1||refs[0].id!==q.edgeId||!edit.enabled||!unlink.enabled)throw Error('SOURCE_RELATION_SELECTED_OWNER:'+JSON.stringify({refs,edit,unlink,truth:q.a.providerTruth(),workingStateId:q.a.workingStateId,journal:typeof q.a.workingPersistenceBinding?.runExclusiveSave,authoring:q.a.authoringAvailability(),viewEdge:v.model.projectedEdges().find(e=>e.id===q.edgeId),ownerEdge:q.a.relationProjection('PATH').find(e=>e.id===q.edgeId),row:q.a.canonicalProjection().relations.find(e=>e.id===q.id)}));});
 };
 await selectSource();
 await click(call,await controlPoint('[data-spatial-action="spatial.selection.editEdge"]'));
 await run(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const c=document.querySelector('form[data-spatial-source-relation]');if(!c||!c.elements.type||c.elements.type.value!=='RELATES_TO')throw Error('SOURCE_RELATION_EXACT_CONTEXT_NOT_OPEN');c.elements.type.value='DEPENDS_ON';});
 await click(call,await controlPoint('form[data-spatial-source-relation] button[type="submit"]'));
 const updated=await run(async()=>{
  const q=globalThis.__ownerSourceRelation;
  for(let i=0;i<200;i++){const row=q.a.canonicalProjection().relations.find(e=>e.id===q.id);if(row?.revision===q.revision+1&&row.type==='DEPENDS_ON'){const read=await q.a.provider.client.request('GET','/v1/canonical-relations/read?'+new URLSearchParams({relationId:q.id}));if(!read.ok||read.relation?.revision!==row.revision||read.relation.type!=='DEPENDS_ON'||row.sourceObjectId!==q.pair[0]||row.targetObjectId!==q.pair[1])throw Error('SOURCE_RELATION_UPDATE_READBACK');q.revision=row.revision;return {revision:row.revision,exact:true};}await new Promise(r=>setTimeout(r,25));}throw Error('SOURCE_RELATION_UPDATE_FAILED:'+JSON.stringify({message:document.querySelector('form[data-spatial-source-relation] output')?.textContent,pendingReceipts:q.pendingReceipts}));
 });
 await selectSource();
 await click(call,await controlPoint('[data-spatial-action="spatial.selection.unlinkEdge"]'));
 const removed=await run(async()=>{const q=globalThis.__ownerSourceRelation;for(let i=0;i<200;i++){if(!q.a.canonicalProjection().relations.some(e=>e.id===q.id)){const read=await q.a.provider.client.request('GET','/v1/canonical-relations/read?'+new URLSearchParams({relationId:q.id})),remaining=new Map(q.a.canonicalProjection().relations.map(e=>[e.id,e.revision]));if(!read.ok||read.relation?.revision!==q.revision+1||read.relation.deleted!==true||q.unrelated.some(([id,rev])=>remaining.get(id)!==rev)||q.a.model.edges.some(e=>e.id===q.edgeId))throw Error('SOURCE_RELATION_DELETE_READBACK:'+JSON.stringify(read));return {revision:read.relation.revision,deleted:true,unrelatedPreserved:true};}await new Promise(r=>setTimeout(r,25));}throw Error('SOURCE_RELATION_DELETE_FAILED:'+JSON.stringify({message:document.querySelector('[data-vz-canonical-result]')?.textContent,pendingReceipts:q.pendingReceipts}));});
 console.log('PASS_OWNER_REAL_SOURCE_RELATION',JSON.stringify({seed,updated,removed}));
}
