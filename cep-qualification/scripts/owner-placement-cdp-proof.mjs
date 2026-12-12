// Bounded independent model oracle plus real mounted pointer/clipboard routes.
async function tableModel(){
 const {createStructuredTable,applyTableEdit}=await import('/foundation/structured/table.js'),{pasteCellClipboard,moveCellClipboard,planCrossCellMove}=await import('/foundation/structured/cell-clipboard.js');
 const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 const eq=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true}),check=(n,v,d)=>{if(!v)throw Error('CELL_PLACEMENT:'+n+':'+JSON.stringify(d));},make=(values,rows=1)=>{const t=createStructuredTable(crypto.randomUUID(),{rows,columns:values.length/rows});t.children.forEach((c,i)=>c.children[0].html=values[i]);return t;},vals=t=>t.children.map(c=>c.children[0].html),meta=(t,ids)=>({tableId:t.id,cellIds:ids,token:crypto.randomUUID(),blankIds:ids.map(()=>crypto.randomUUID())});
 const t=make(['A','B','C','D']),ids=t.children.map(c=>c.id),copy=pasteCellClipboard([t],t,[ids[0]],t.id,[ids[1]],{sameTable:true}).blocks[0],direct=structuredClone(t);
 applyTableEdit(direct,{type:'transfer',operation:'copy',cells:[ids[0]],targetId:ids[1]},()=>crypto.randomUUID());
 check('copy-occupied',eq(vals(copy),['A','A','B','C','D'])&&eq(vals(copy),vals(direct))&&copy.children[2].id===ids[1]&&copy.children[1].id!==ids[0]&&copy.children[1].children[0].id!==t.children[0].children[0].id,copy);
 const swap=moveCellClipboard([t],meta(t,[ids[0],ids[1]]),t.id,[ids[1]]).blocks[0],swapDirect=structuredClone(t);
 applyTableEdit(swapDirect,{type:'transfer',operation:'move',cells:[ids[0],ids[1]],targetId:ids[1]},()=>crypto.randomUUID());
 check('overlap-bijection',eq(vals(swap),['C','A','B','D'])&&eq(swap,swapDirect),swap);
 const gap=moveCellClipboard([t],meta(t,[ids[0]]),t.id,[ids[2]],{gap:{axis:'columns',index:3}}).blocks[0];
 check('gap-compaction',eq(vals(gap),['B','C','A','D'])&&gap.table.columns.length===4,gap);
 const empty=make(['A','','C']),em=moveCellClipboard([empty],meta(empty,[empty.children[0].id]),empty.id,[empty.children[1].id]).blocks[0];check('empty-exchange',eq(vals(em),['','A','C']),em);
 const a=make(['A','B']),b=make(['C','D']);a.children[0].cell.style={fill:'#aabbcc'};b.children[0].cell.style={fill:'#ddeeaa'};
 const cross=planCrossCellMove([a],meta(a,[a.children[0].id]),[b],b.id,[b.children[0].id]),x=cross.sourceBlocks[0],y=cross.blocks[0];check('cross-exchange-both-forests',eq(vals(x),['C','B'])&&eq(vals(y),['A','D'])&&x.children[0].children[0].id===b.children[0].children[0].id&&y.children[0].children[0].id===a.children[0].children[0].id&&x.children[0].cell.style.fill==='#ddeeaa'&&y.children[0].cell.style.fill==='#aabbcc',cross);
 const lane=make(['A','B','C','D','E','F'],2),la=moveCellClipboard([lane],meta(lane,[lane.children[0].id]),lane.id,[lane.children[4].id],{gap:{axis:'columns',index:1}}).blocks[0];check('cross-lane-compaction',eq(vals(la),['B','C','','','D','A','E','F']),la);
 return {copy:'occupied insertion',overlap:'bijection',gap:'closed',empty:'exchange',cross:'both exact identities',lane:'necessary padding'};
}
async function fixture(noteId,locale){
 const f=window.CEPFoundation,a=noteId?f.noteRuntime.documentAdapter(noteId):f.structured;
 f.preferences.setMany({locale,chromeDirection:locale==='ar'?'rtl':'ltr'},'global');f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();if(!noteId)f.api.setMode('edit');
 const root=()=>noteId?document.querySelector('[data-note-id="'+CSS.escape(noteId)+'"] .noteeditor[data-unified-editor]'):document.querySelector('#blockList'),render=()=>noteId?(f.api.syncNoteFromCanonical(noteId),f.api.renderNotes()):f.api.renderSurface('main');
 const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 window.__placement={f,a,noteId,root,render,frame};return {locale,noteId};
}
async function prepareDrag(kind){
 const {a,root,render,frame}=window.__placement,{createStructuredTable}=await import('/foundation/structured/table.js'),p='drop-'+crypto.randomUUID(),source={id:p+'-source',type:'paragraph',html:'MOVE EXACT CHILD'},id=p+'-parent';
 let target={id,type:kind,html:'Target '+kind};if(kind==='toggle')target={id,type:'toggle',title:'Collapsed target',titleHtml:'Collapsed target',open:false,children:[]};if(kind==='code')target={id,type:'code',language:'text',languageMode:'DECLARED',codeText:'target code'};if(kind==='table-cell'){target=createStructuredTable(id,{rows:1,columns:1});target.children[0].children=[];}
 const targetId=kind==='table-cell'?target.children[0].id:id;
 a.selection.clear();a.transact('Isolated containment proof',doc=>{doc.blocks=[source,target];});render();await frame();root().focus({preventScroll:true});document.getSelection()?.removeAllRanges();await frame();
 const r=root(),row=r.querySelector('[data-structured-block-id="'+CSS.escape(source.id)+'"]'),handle=row?.querySelector('[data-structured-block-handle=true]'),parent=kind==='table-cell'?r.querySelector('[data-table-cell-scope="'+CSS.escape(targetId)+'"],[data-table-cell="'+CSS.escape(targetId)+'"]'):r.querySelector('[data-structured-block-id="'+CSS.escape(targetId)+'"]'),body=kind==='table-cell'?parent:parent?.querySelector(':scope > .blockcontent > .blockbody,:scope > .structured-block-main > [data-structured-editable],:scope > .structured-block-main > .structured-block-content')||parent;
 if(!handle||!body)throw Error('CONTAINMENT_MOUNT:'+kind);
 row.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});await frame();
 if(!window.__placement.noteId){const scroll=r.closest('#docScroll'),rail=document.querySelector('#centerPane>.centerrail');if(scroll&&rail&&scroll.getBoundingClientRect().top+1<rail.getBoundingClientRect().bottom)throw Error('PANE_RAIL_SCROLLPORT_OVERLAP:'+JSON.stringify({rail:rail.getBoundingClientRect().toJSON(),scroll:scroll.getBoundingClientRect().toJSON()}));}
 const point=(el,vertical=.5)=>{const b=el.getBoundingClientRect();for(const frac of [.5,.65,.35,.8,.2]){const x=b.left+b.width*frac,y=b.top+b.height*vertical,hit=document.elementFromPoint(x,y);if(hit&&(hit===el||el.contains(hit)))return {x,y};}throw Error('CONTAINMENT_HIT:'+kind+':'+el.outerHTML.slice(0,150)+':'+JSON.stringify({rect:b.toJSON(),hits:document.elementsFromPoint(b.left+b.width/2,b.top+b.height/2).slice(0,5).map(n=>n.outerHTML.slice(0,200)),pointer:getComputedStyle(el).pointerEvents}));};
 window.__placement.current={source:source.id,target:targetId,before:a.snapshot(),kind,handle,body,point};return {hover:point(row.querySelector(':scope > .blockcontent > .blockbody')||row)};
}
async function dragCoordinates(){const p=window.__placement;await p.frame();return {from:p.current.point(p.current.handle),to:p.current.point(p.current.body)};}
async function currentDropPoint(){const p=window.__placement;await p.frame();const c=p.current,point=c.point(c.body),hit=document.elementFromPoint(point.x,point.y);return {point,hit:hit?.outerHTML.slice(0,160),rect:c.body.getBoundingClientRect().toJSON()};}
async function verifyDrag(stage){
 const {a,root,current}=window.__placement,p=current;
 if(stage==='preview'){const target=JSON.parse(root().dataset.structuredDropTarget||'null');if(target?.parentId!==p.target||target.index!==0||!root().querySelector('[data-structured-drop-valid=true]'))throw Error('CONTAINMENT_PREVIEW:'+p.kind+':'+JSON.stringify(target)+':'+root().dataset.structuredDropReason);return target;}
 const ref=a.findBlockRef(p.source),ok=ref?.parent?.id===p.target&&ref.index===0;
 if(stage==='cancel'){if(ok||a.snapshot().blocks.length!==2)throw Error('CONTAINMENT_CANCEL_CHANGED');return {cancelled:true};}
 if(!ok||root().dataset.structuredDropTarget)throw Error('CONTAINMENT_COMMIT:'+p.kind+':'+JSON.stringify({ref:ref?.parent?.id,target:p.target}));
 const saved=window.__placement.noteId?await window.__placement.f.notesCatalog.save(window.__placement.noteId):await a.commit();if(!saved.persisted)throw Error('CONTAINMENT_SAVE:'+p.kind);const read=await window.__placement.f.notesCatalog.client.readDocument(a.identity().id),stored=a.treeKernel.findRef(read.document.blocks,p.source);if(!read.ok||stored?.parent?.id!==p.target||stored.index!==0)throw Error('CONTAINMENT_PROVIDER_READBACK:'+p.kind);return {kind:p.kind,parent:p.target,persisted:saved.persisted,revision:read.revisionId};
}
export async function runPlacement({run,call,navigate,chord,escape,seedStructuredPair,noteGutterOpen,remainingOnly=false,quickOnly=false}){
 if(!remainingOnly&&!quickOnly)console.log('PASS_CELL_MODEL',JSON.stringify(await run(tableModel)));
 const seed=await run(seedStructuredPair);
 for(const surface of quickOnly?['quick']:remainingOnly?['learn','sticky','manager','quick']:['library','learn','sticky','manager','quick']){
  if(surface==='quick'){await call('Emulation.setDeviceMetricsOverride',{width:900,height:800,deviceScaleFactor:1,mobile:false});await navigate('library',seed.library);}else if(surface==='library'||surface==='learn')await navigate(surface,seed[surface]);else if(surface==='manager')await navigate('shell','notes');
  let note=null;if(!['library','learn'].includes(surface))note=(await run(noteGutterOpen,surface)).id;
  for(const locale of ['en','ar']){
   if(remainingOnly&&surface==='learn'&&locale==='en')continue;
   await run(fixture,note,locale);
   if(surface==='quick'){
    // Quick Notes opens an independent floating editor. Its search window
    // is a separate user-dismissible transient, not the editor host.
    // Dismiss through its actual visible Close button (no CSS/DOM override).
    // A floating editor may overlap the peer search window. Use a real
    // hit-tested click to activate the peer before its Close button, as a
    // user would. Never alter z-index, visibility or DOM to force a test.
    const activate=await run(async()=>{
      const pane=document.querySelector('#quickNotesPane'),button=pane?.querySelector('[data-quick-close]');if(!pane)return null;
      const r=button?.getBoundingClientRect();if(r&&button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))return null;
      const search=pane.querySelector('[data-quick-search]'),b=search?.getBoundingClientRect(),q=pane.getBoundingClientRect();
      const candidates=b?[{x:Math.min(b.right-8,q.right-10),y:(b.top+b.bottom)/2},{x:b.left+8,y:(b.top+b.bottom)/2}]:[];
      for(let y=q.top+10;y<Math.min(q.bottom,innerHeight);y+=18)for(let x=q.left+10;x<Math.min(q.right,innerWidth);x+=18)candidates.push({x,y});
      const point=candidates.find(v=>v.x>=0&&v.y>=0&&v.x<innerWidth&&v.y<innerHeight&&pane.contains(document.elementFromPoint(v.x,v.y))&&!document.elementFromPoint(v.x,v.y)?.closest('button'));
      if(!point)throw Error('QUICK_PEER_ACTIVATION_NOT_HITTABLE:'+JSON.stringify({pane:q.toJSON(),close:r?.toJSON()}));return point;
    });
    if(activate){await call('Input.dispatchMouseEvent',{type:'mouseMoved',...activate});await call('Input.dispatchMouseEvent',{type:'mousePressed',...activate,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...activate,button:'left',buttons:0,clickCount:1});await run(()=>window.__placement.frame());}
    const close=await run(async()=>{const pane=document.querySelector('#quickNotesPane'),button=pane?.querySelector('[data-quick-close]');if(!pane)return null;const r=button?.getBoundingClientRect();if(!r||!button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))throw Error('QUICK_SEARCH_CLOSE_NOT_HITTABLE');return {x:r.x+r.width/2,y:r.y+r.height/2};});
    if(close){await call('Input.dispatchMouseEvent',{type:'mousePressed',...close,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...close,button:'left',buttons:0,clickCount:1});}
    await run(async()=>{const p=window.__placement;await p.frame();if(document.querySelector('#quickNotesPane')||!p.root()?.isConnected)throw Error('QUICK_EDITOR_NOT_INDEPENDENT_AFTER_DISMISS');});
   }
   const kinds=surface==='library'?['paragraph','h2','h3','bullet','number','toggle','callout','quote','code','reference','table-cell']:['paragraph','toggle','table-cell'];
   for(const kind of kinds){if(remainingOnly&&surface==='learn'&&kind==='paragraph')continue;const prepared=await run(prepareDrag,kind);await call('Input.dispatchMouseEvent',{type:'mouseMoved',...prepared.hover});const g=await run(dragCoordinates);await call('Input.dispatchMouseEvent',{type:'mouseMoved',...g.from});await call('Input.dispatchMouseEvent',{type:'mousePressed',...g.from,button:'left',buttons:1,clickCount:1});for(let i=1;i<=6;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:g.from.x+(g.to.x-g.from.x)*i/6,y:g.from.y+(g.to.y-g.from.y)*i/6,button:'left',buttons:1});
    let end=g.to;for(let attempt=0;attempt<4;attempt++){const live=await run(currentDropPoint);if(Math.hypot(live.point.x-end.x,live.point.y-end.y)<1)break;console.log('PASS_DRAG_LIVE_TARGET_REACQUISITION',JSON.stringify({surface,locale,kind,previous:end,current:live}));end=live.point;await call('Input.dispatchMouseEvent',{type:'mouseMoved',...end,button:'left',buttons:1});}
    await run(verifyDrag,'preview');await call('Input.dispatchMouseEvent',{type:'mouseReleased',...end,button:'left',buttons:0,clickCount:1});
    console.log('PASS_FIRST_CHILD',JSON.stringify({surface,locale,...await run(verifyDrag,'commit')}));
   }
  }
 }
}
