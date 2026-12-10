export async function ownerMarqueeSetup(config){
 const f=window.CEPFoundation,{structured:a,api,preferences}=f,{createStructuredTable}=await import('/foundation/structured/table.js');
 if(!a||!['library','learn'].includes(f.consumer))throw Error('MARQUEE_HOST_NOT_READY');
 const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 preferences.setMany({locale:config.locale,chromeDirection:config.locale==='ar'?'rtl':'ltr',scale:config.scale},'global');
 preferences.setMany({documentWidth:'custom',customWidth:440,autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();api.setMode('edit');
 if(!globalThis.__ownerMarqueeOriginal)globalThis.__ownerMarqueeOriginal=structuredClone(a.snapshot().blocks);
 const id='owner-gutter-'+crypto.randomUUID(),ids=[id+'-a',id+'-b',id+'-c'],table=createStructuredTable(id+'-table',{rows:2,columns:2});table.table.columns.forEach(c=>c.size=96);
 a.transact('Isolated actual marquee geometry',doc=>{doc.blocks=[...ids.map((x,i)=>({id:x,type:'paragraph',html:config.locale==='ar'?'نص '+i:'Owner block '+i,indent:2,dir:config.locale==='ar'?'rtl':'ltr'})),table];});api.renderSurface('main');await settle();
 const root=document.querySelector('#blockList'),rows=ids.map(id=>root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]')),body=row=>row.querySelector(':scope > .blockcontent > .blockbody'),first=body(rows[0]),last=body(rows[1]);
 if(!root||!first||!last)throw Error('MARQUEE_REAL_ROWS_MISSING');
 first.scrollIntoView({block:'nearest',inline:'nearest'});await settle();document.getSelection()?.removeAllRanges();a.selection.clear();f.m0Composition?.presentation?.refresh?.();
 const actualRoot=document.querySelector('#blockList'),r0=actualRoot.querySelector('[data-structured-block-id="'+CSS.escape(ids[0])+'"]'),r1=actualRoot.querySelector('[data-structured-block-id="'+CSS.escape(ids[1])+'"]'),b0=body(r0).getBoundingClientRect(),b1=body(r1).getBoundingClientRect(),rowRect=r0.getBoundingClientRect(),rootRect=actualRoot.getBoundingClientRect(),y=Math.round((b0.top+b0.bottom)/2);
 const points=[],left=config.side==='left',forbidden='button,input,textarea,select,a,summary,[role=button],[contenteditable=true],[data-structured-editable],[data-editable-block],[data-structured-block-handle],[data-structured-table],[data-image-resize],[data-input-owner]';
 for(let d=2;d<=120;d+=2){
  const x=Math.round(left?b0.left-d:b0.right+d);if(x<2||x>=innerWidth-2)continue;
  const hit=document.elementFromPoint(x,y);if(!hit||hit.closest(forbidden)||hit.closest('[hidden],[inert]'))continue;
  const withinRow=hit.closest('[data-structured-block-id]')===r0,outer=hit.contains(actualRoot)&&!actualRoot.contains(hit),rootBlank=actualRoot.contains(hit)&&!hit.closest('[data-structured-block-id]');
  if(withinRow||outer||rootBlank)points.push({x,y,kind:withinRow?'row-blank':outer?'outer-blank':'root-blank',hit:hit.tagName+'.'+String(hit.className).slice(0,80)});
 }
 const start=points.find(p=>p.kind==='row-blank')||points[0];
 if(!start)throw Error('NO_PHYSICAL_SIDE_GUTTER:'+JSON.stringify({config,root:rootRect.toJSON(),row:rowRect.toJSON(),body:b0.toJSON(),center:document.querySelector('#centerPane')?.getBoundingClientRect().toJSON()}));
 const end={x:Math.round((b1.left+b1.right)/2),y:Math.round((b1.top+b1.bottom)/2)};
 const pin={revision:a.workingRevision,blocks:JSON.stringify(a.snapshot().blocks)},events=[];
 actualRoot.ownerDocument.addEventListener('pointerdown',e=>{if(e.isTrusted)events.push({x:e.clientX,y:e.clientY,target:e.target?.tagName,at:performance.now()});},{capture:true,once:true});
 globalThis.__ownerMarquee={a,ids,table,root:actualRoot,config,pin,events,start,end};
 return {start:{x:start.x,y:start.y},end,kind:start.kind,config,root:rootRect.toJSON(),row:rowRect.toJSON(),body:b0.toJSON()};
}
export async function ownerMarqueePreview(){
 const p=globalThis.__ownerMarquee,overlay=document.querySelector('[data-marquee-overlay="StructuredBlockMarquee"]');
 if(!overlay||overlay.getBoundingClientRect().width<=1)throw Error('ACTUAL_BLOCK_MARQUEE_OVERLAY_MISSING:'+JSON.stringify({start:p.start,events:p.events,selection:p.a.selectedFragmentIdentity()}));
 return {selected:p.a.selectedFragmentIdentity().blockIds};
}
export async function ownerMarqueeFinish(){
 const p=globalThis.__ownerMarquee,{a,ids,root,pin}=p;
 const actual=a.selectedFragmentIdentity().blockIds;
 if(actual.length!==2||!ids.slice(0,2).every(id=>actual.includes(id))||p.events.length!==1||a.workingRevision!==pin.revision||JSON.stringify(a.snapshot().blocks)!==pin.blocks||document.querySelector('[data-marquee-overlay="StructuredBlockMarquee"]'))throw Error('ACTUAL_BLOCK_MARQUEE_SELECTION:'+JSON.stringify({actual,expected:ids.slice(0,2),events:p.events,config:p.config}));
 root.focus({preventScroll:true});const style=getComputedStyle(root),selected=ids.slice(0,2).map(id=>root.querySelector('[data-structured-block-id="'+CSS.escape(id)+'"]')?.getAttribute('data-selected'));
 if(style.outlineStyle!=='none'||style.boxShadow!=='none'||selected.some(x=>x!=='true'))throw Error('STRUCTURED_OUTER_FRAME_OR_SELECTION:'+JSON.stringify({outline:style.outlineStyle,shadow:style.boxShadow,selected}));
 return {host:window.CEPFoundation.consumer,config:p.config,physicalStart:p.start,exactSelected:actual,contentUnchanged:true,wholeFrame:false,gestureMsIncludingCdp:Math.round((performance.now()-p.events[0].at)*10)/10};
}
export async function ownerMarqueeTableSetup(side,unmarked=false){
 const p=globalThis.__ownerMarquee,{a,table,root}=p,f=window.CEPFoundation;
 // Dismiss the previous contextual selection surface without changing content.
 document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
 a.selection.clear();root.dispatchEvent(new Event('structured-clear-table-selections'));
 const c=root.querySelector('[data-structured-table="'+CSS.escape(table.id)+'"]'),v=c.querySelector(':scope > .structured-table-viewport'),t=v.querySelector(':scope > table');
 c.scrollIntoView({block:'center',inline:'nearest'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const mark=c.querySelector('[data-table-mark]');
 if(!unmarked){if(mark?.getClientRects().length&&!mark.disabled)mark.click();else{
  c.querySelector('[data-table-cell]').dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
  for(let i=0;i<80;i++){const search=document.querySelector('[data-object-context-menu="true"] [data-context-menu-search]');if(search){search.value='mark';search.dispatchEvent(new Event('input',{bubbles:true}));break;}await new Promise(r=>setTimeout(r,25));}
  const btn=[...document.querySelectorAll('[data-object-context-menu="true"] [data-foundation-command="mark"]')].find(b=>!b.disabled&&b.getClientRects().length);
  if(!btn)throw Error('MARK_TABLE_COMMAND_MISSING');btn.click();
 }}
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 if(!unmarked&&c.dataset.tableMarking!=='true'||unmarked&&c.dataset.tableMarking==='true')throw Error('TABLE_MARK_MODE_MISMATCH');
 const boxes=table.children.map(cell=>root.querySelector('[data-table-cell="'+CSS.escape(cell.id)+'"]').getBoundingClientRect()),top=boxes.slice(0,2).sort((a,b)=>a.left-b.left),bottom=boxes.slice(2).sort((a,b)=>a.left-b.left),grid=t.getBoundingClientRect(),viewport=v.getBoundingClientRect(),left=side==='left',origin=left?top[0]:top[1],dest=left?bottom[1]:bottom[0],y=Math.floor((origin.top+origin.bottom)/2);
 let start=null;
 for(let d=3;d<45;d+=2){const x=Math.round(left?grid.left-d:grid.right+d),hit=document.elementFromPoint(x,y);if(x>viewport.left+1&&x<viewport.right-1&&hit&&v.contains(hit)&&!hit.closest('[data-table-cell],button,a,input,textarea,select')){start={x,y};break;}}
 if(!start)throw Error('ACTUAL_TABLE_SIDE_GUTTER_NOT_AVAILABLE:'+JSON.stringify({side,grid:grid.toJSON(),viewport:viewport.toJSON(),config:p.config}));
 const end={x:Math.floor((dest.left+dest.right)/2),y:Math.floor((dest.top+dest.bottom)/2)};
 p.tableGesture={start,end,side,revision:a.workingRevision,blocks:JSON.stringify(a.snapshot().blocks)};
 return {start,end,side,unmarked,grid:grid.toJSON(),viewport:viewport.toJSON()};
}
export async function ownerMarqueeTableFinish(){
 const p=globalThis.__ownerMarquee,{root,table,a}=p,c=root.querySelector('[data-structured-table="'+CSS.escape(table.id)+'"]'),detail={ids:null};c.dispatchEvent(new CustomEvent('structured-table-marked-query',{detail,bubbles:true}));
 const ids=[...detail.ids||[]],expected=table.children.map(c=>c.id);
 if(ids.length!==4||!expected.every(id=>ids.includes(id))||a.workingRevision!==p.tableGesture.revision||JSON.stringify(a.snapshot().blocks)!==p.tableGesture.blocks||document.querySelector('.structured-table-marquee'))throw Error('ACTUAL_TABLE_SIDE_MARQUEE_SELECTION:'+JSON.stringify({ids,expected,config:p.config}));
 return {host:window.CEPFoundation.consumer,side:p.tableGesture.side,config:p.config,exactCellIds:ids,contentUnchanged:true};
}
