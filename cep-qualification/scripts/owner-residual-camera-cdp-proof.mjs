// Scoped residual UI proof. All mutations are on disposable provider fixtures.
async function fixture(noteId,locale,scale){
 const f=window.CEPFoundation,a=noteId?f.noteRuntime.documentAdapter(noteId):f.structured;
 const {createStructuredTable}=await import('/foundation/structured/table.js');
 const {STRUCTURED_BLOCK_TYPES}=await import('/foundation/structured.js');
 const {storeStructuredImage}=await import('/foundation/structured/image.js');
 f.preferences.setMany({locale,chromeDirection:locale==='ar'?'rtl':'ltr',scale},'global');
 f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
 if(!noteId)f.api.setMode('edit');
 const prefix='camera-'+crypto.randomUUID(),blocks=[],targets=[];
 const canvas=document.createElement('canvas');canvas.width=64;canvas.height=48;canvas.getContext('2d').fillRect(0,0,64,48);
 const image=await storeStructuredImage(await new Promise(r=>canvas.toBlob(r,'image/png')),{alt:'Camera proof'});
 for(const [i,entry] of STRUCTURED_BLOCK_TYPES.entries()){
  const type=entry.type,id=prefix+'-'+type;
  for(let k=0;k<3;k++)blocks.push({id:prefix+'-spacer-'+i+'-'+k,type:'paragraph',html:'Viewport spacer '+k});
  let b={id,type,html:'Camera '+type};
  if(type==='toggle')b={id,type,title:'Camera toggle',titleHtml:'Camera toggle',open:true,children:[{id:id+'-child',type:'paragraph',html:'Nested proof'}]};
  if(type==='code')b={id,type,codeText:'const value = 7;',language:'javascript',languageMode:'DECLARED'};
  if(type==='reference')b.html='<a href="https://example.org/">Reference proof</a>';
  if(type==='table'){b=createStructuredTable(id,{rows:2,columns:2});b.children[0].children[0].html='Camera cell';targets.push({id:b.children[0].children[0].id,type:'table-cell-content'});}
  if(type==='image')b={...image,id,image:{...image.image,width:100}};
  blocks.push(b);targets.push({id,type});
 }
 for(let i=0;i<16;i++)blocks.push({id:prefix+'-tail-'+i,type:'paragraph',html:'Tail '+i});
 a.transact('residual camera fixture',doc=>{doc.blocks=blocks});
 const render=()=>noteId?(f.api.syncNoteFromCanonical(noteId),f.api.renderNotes()):f.api.renderSurface('main');
 const root=()=>noteId?document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor[data-unified-editor]'):document.querySelector('#blockList');
 render();const receipt=noteId?await f.notesCatalog.save(noteId):await a.commit();if(!receipt.persisted)throw Error('CAMERA_FIXTURE_SAVE');
 await new Promise(r=>setTimeout(r,250));
 window.__resCamera={a,root,targets,render,noteId};
 return targets;
}
async function setup(t){
 const p=window.__resCamera,root=p.root(),find=()=>p.root()?.querySelector('[data-structured-block-id="'+CSS.escape(t.id)+'"]');
 const row=find();if(!row)throw Error('CAMERA_ROW_MISSING '+JSON.stringify(t));
 row.scrollIntoView({block:'center',inline:'nearest'});await new Promise(r=>setTimeout(r,80));
 const editable=[...row.querySelectorAll('[contenteditable=true]')].find(n=>n.closest('[data-structured-block-id]')===row);
 if(editable){editable.focus({preventScroll:true});const range=document.createRange();range.selectNodeContents(editable);range.collapse(false);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);}
 else{p.a.selectBlocks([t.id]);root.focus({preventScroll:true});}
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const q=find().getBoundingClientRect(),{captureEditorViewport}=await import('/foundation/structured/viewport-anchor.js');p.find=find;p.target=t;p.before={top:q.top,left:q.left,right:q.right,width:q.width,revision:p.a.workingRevision};p.viewport=captureEditorViewport(find());p.horizontal=(rect,tolerance)=>{if(Math.abs(rect.left-p.before.left)<=tolerance)return true;const resized=Math.abs(rect.width-p.before.width)>1&&Math.abs(rect.right-p.before.right)<=tolerance;return resized&&p.viewport.owners.every(x=>x.element.isConnected&&Math.abs(x.element.scrollLeft-x.left)<=1);};
 return {editable:!!editable,top:q.top,left:q.left};
}
async function afterInput(){
 const p=window.__resCamera,after=p.find()?.getBoundingClientRect(),block=p.a.findBlockRef(p.target.id)?.block;
 if(!after||!block||!JSON.stringify(block).includes('Z9')||p.a.workingRevision===p.before.revision||Math.abs(after.top-p.before.top)>6||!p.horizontal(after,6))throw Error('CAMERA_INPUT '+JSON.stringify({type:p.target.type,before:p.before,after:after?.toJSON(),block}));
 return {type:p.target.type,operation:'native input',delta:after.top-p.before.top};
}
async function menuOpen(){
 const p=window.__resCamera,row=p.find(),handle=row?.querySelector('[data-block-handle],[data-structured-block-handle]');
 if(!handle)throw Error('CAMERA_HANDLE_MISSING '+p.target.type);
 handle.click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const menu=document.querySelector('#blockMenu');
 if(!menu||menu.hidden)throw Error('CAMERA_MENU_MISSING '+p.target.type);
 const q=p.find()?.getBoundingClientRect();if(!q||Math.abs(q.top-p.before.top)>6)throw Error('CAMERA_MENU_JUMP '+p.target.type);
 const button=menu.querySelector('[data-menu-cmd="duplicate"]');
 if(!button||button.disabled)throw Error('CAMERA_DUPLICATE_UNAVAILABLE '+p.target.type);
 button.click();
 await new Promise(r=>setTimeout(r,100));
 const after=p.find()?.getBoundingClientRect();
 if(!after||p.a.workingRevision===p.before.revision||Math.abs(after.top-p.before.top)>8||!p.horizontal(after,8))throw Error('CAMERA_DUPLICATE '+JSON.stringify({type:p.target.type,before:p.before,after:after?.toJSON(),revision:p.a.workingRevision}));
 return {type:p.target.type,operation:'contextual duplicate',delta:after.top-p.before.top};
}
async function saveProof(){
 const p=window.__resCamera,b=p.find()?.getBoundingClientRect(),receipt=p.noteId?await window.CEPFoundation.notesCatalog.save(p.noteId):await p.a.commit();
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const a=p.find()?.getBoundingClientRect();if(!b||!a||Math.abs(a.top-b.top)>6||Math.abs(a.left-b.left)>6||!receipt?.ok||!receipt.persisted)throw Error('CAMERA_SAVE '+JSON.stringify({receipt,b:b?.toJSON(),a:a?.toJSON()}));
 const read=await window.CEPFoundation.notesCatalog.client.readDocument(p.a.identity().id),{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),equal=(x,y)=>stringifyDeepJson(x,{canonical:true})===stringifyDeepJson(y,{canonical:true});if(!read.ok||!equal(read.document.blocks,p.a.snapshot().blocks))throw Error('CAMERA_PROVIDER_READBACK');return {operation:'provider save',delta:a.top-b.top,providerReadback:true};
}
export async function runResidualCamera({run,call,navigate,click,chord,escape,seedStructuredPair,noteGutterOpen,notesOnly=false}){
 if(notesOnly){
  const cases=[['manager','ar',1,1440,1000],['quick','en',1,900,800]];
  for(const [kind,locale,scale,width,height] of cases){
   await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
   if(kind==='manager')await navigate('shell','notes');
   const note=await run(noteGutterOpen,kind),targets=await run(fixture,note.id,locale,scale),results=[];
   for(const t of (kind==='manager'?targets.filter(t=>['table-cell-content','table','image'].includes(t.type)):targets)){const s=await run(setup,t);if(s.editable){await call('Input.insertText',{text:'Z9'});results.push(await run(afterInput));}await run(setup,t);results.push(await run(menuOpen));await escape();}
   results.push(await run(saveProof));console.log('PASS_RESIDUAL_CAMERA '+JSON.stringify({surface:kind,locale,scale,results}));
  }
  return;
 }
 const pair=await run(seedStructuredPair);
 const cases=[['library',pair.library,'en',1,1440,1000],['learn',pair.learn,'ar',1.25,900,800]];
 for(const [surface,id,locale,scale,width,height] of cases){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await navigate(surface,id);
  const targets=await run(fixture,null,locale,scale);
  const results=[];
  for(const t of targets){const s=await run(setup,t);if(s.editable){await call('Input.insertText',{text:'Z9'});results.push(await run(afterInput));}await run(setup,t);results.push(await run(menuOpen));await escape();}
  results.push(await run(saveProof));console.log('PASS_RESIDUAL_CAMERA '+JSON.stringify({surface,locale,scale,results}));
 }
}
