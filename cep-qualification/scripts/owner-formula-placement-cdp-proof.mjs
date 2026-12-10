// Independent expected identities and coordinates, not a second call to the mapper.
export async function formulaModelOracle(){
 const {createStructuredTable,parseTableFormula,tableFormulaExpression,projectSelectedTable,applyTableEdit,tableValidationIssue}=await import('/foundation/structured/table.js'),{pasteCellClipboard,clearCellClipboard,moveCellClipboard,planCrossCellMove}=await import('/foundation/structured/cell-clipboard.js'),{calculateTableValues}=await import('/foundation/structured/table-values.js'),{stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 const uid=()=>crypto.randomUUID(),eq=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true}),check=(n,v,d)=>{if(!v)throw Error('FORMULA_ORACLE:'+n+':'+JSON.stringify(d));},reject=(n,fn,code)=>{let got;try{fn()}catch(e){got=e.message;}check(n,got===code,{got,code});},make=(values,rows=1)=>{const t=createStructuredTable(uid(),{rows,columns:values.length/rows});t.children.forEach((c,i)=>c.children[0].html=String(values[i]));return t;},formula=(t,i,s)=>t.children[i].cell.formula=parseTableFormula(t,s),ids=t=>t.children.map(c=>c.id),val=(t,i)=>calculateTableValues(t,b=>b.html||'').get(t.children[i].id),number=(t,i,n)=>val(t,i)?.state==='ready'&&val(t,i).value===n,meta=(t,ids)=>({token:uid(),tableId:t.id,cellIds:ids,blankIds:ids.map(uid)}),valid=t=>tableValidationIssue(t,new Set([t.id]))===null;
 const cases=[];
 for(const expr of ['=SUM($C$1)','=SUM(C1)','=SUM($C1)','=SUM(C$1)','=SUM($C$1:$D$1)']){
  const t=make([1,2,3,4]);formula(t,1,expr);const old=ids(t),selection=expr.includes(':')?old.slice(1):old.slice(1,3),count=selection.length,fragment=projectSelectedTable(t,selection),copy=pasteCellClipboard([t],fragment,selection,t.id,[old[0]],{sameTable:true,origin:{rowOffset:0,columnOffset:1},allocateId:uid}).blocks[0],direct=structuredClone(t);
  applyTableEdit(direct,{type:'transfer',operation:'copy',cells:selection,targetId:old[0]},uid);
  const expected=expr.includes(':')?[old[2],old[3]]:expr.includes('$C')?[old[2]]:[copy.children[1].id];
  check('copy-order-'+expr,eq(ids(copy).slice(count),old)&&copy.children.slice(0,count).every(c=>!old.includes(c.id))&&eq(copy.children.map(c=>c.children[0].html),[...t.children.slice(1,count+1),...t.children].map(c=>c.children[0].html)),copy);
  check('copy-reference-'+expr,eq(copy.children[0].cell.formula.references,expected),{actual:copy.children[0].cell.formula,expected,order:ids(copy)});
  check('copy-value-'+expr,number(copy,0,expr.includes(':')?7:3)&&number(copy,count+1,expr.includes(':')?7:3),{copied:val(copy,0),original:val(copy,count+1)});
  const refPositions=x=>x.children[0].cell.formula.references.map(id=>ids(x).indexOf(id));
  check('direct-parity-'+expr,eq(refPositions(copy),refPositions(direct))&&valid(copy)&&valid(direct)&&eq(copy.children[count+1].cell.formula,t.children[1].cell.formula)&&copy.children[0].children[0].id!==t.children[1].children[0].id,{copy,direct});
  cases.push({expression:expr,finalReferencePositions:refPositions(copy),value:val(copy,0),resolvedExpression:tableFormulaExpression(copy,copy.children[0].cell.formula)});
 }
 // Both axes shift on vertical insertion; mixed row/column absolutes are independently resolved.
 const mixed=make([1,2,3,4,5,6],3);formula(mixed,2,'=SUM(B$2,$B2)');const mi=ids(mixed),mcopy=pasteCellClipboard([mixed],mixed,[mi[2],mi[3]],mixed.id,[mi[0]],{sameTable:true,gap:{axis:'rows',index:0},allocateId:uid}).blocks[0];
 check('vertical-mixed',eq(mcopy.children[0].cell.formula.references,[mi[3],mcopy.children[1].id])&&number(mcopy,0,8)&&valid(mcopy),{actual:mcopy.children[0].cell.formula,order:ids(mcopy),value:val(mcopy,0)});
 const t=make(['',2,3,4]);formula(t,0,'=SUM($B$1)');formula(t,3,'=SUM($B$1)');const old=ids(t),m=meta(t,[old[0]]);
 reject('ordinary-portable-external',()=>projectSelectedTable(t,[old[0]]),'TABLE_COPY_EXTERNAL_FORMULA_REFERENCE');
 const projected=projectSelectedTable(t,[old[0]],uid,{forCut:true});check('cut-wire-bounded',projected.children.length===1&&eq(projected.children[0].cell.formula.references,[old[1]]),projected);
 const cut=clearCellClipboard([t],m);check('clear-retains-address',!cut[0].children[0].cell.formula&&cut[0].children[0].id===old[0],cut);
 const swap=moveCellClipboard([t],m,t.id,[old[2]]).blocks[0],direct=structuredClone(t);applyTableEdit(direct,{type:'transfer',cells:[old[0]],targetId:old[2],operation:'move'},uid);
 check('external-same-table-swap',eq(ids(swap),[old[2],old[1],old[0],old[3]])&&eq(swap,direct)&&eq(swap.children[2].cell.formula.references,[old[1]])&&number(swap,2,2)&&number(swap,3,2)&&valid(swap),swap);
 const repeated=pasteCellClipboard([swap],t,[old[0]],t.id,[old[3]],{sameTable:true,localReferenceSource:true,allocateId:uid}).blocks[0];
 check('settled-copy-formula',repeated.children[3].id!==old[0]&&eq(repeated.children[3].cell.formula.references,[old[1]])&&number(repeated,3,2)&&repeated.children[3].children[0].id!==t.children[0].children[0].id,repeated);
 const gap=moveCellClipboard([t],m,t.id,[old[2]],{gap:{axis:'columns',index:3}}).blocks[0];check('external-gap',eq(ids(gap),[old[1],old[2],old[0],old[3]])&&eq(gap.children[2].cell.formula.references,[old[1]])&&number(gap,2,2)&&valid(gap),gap);
 const empty=make(['',8,'']);formula(empty,0,'=SUM(B1)');const ei=ids(empty),em=moveCellClipboard([empty],meta(empty,[ei[0]]),empty.id,[ei[2]]).blocks[0];check('external-empty-target',eq(ids(em),[ei[2],ei[1],ei[0]])&&number(em,2,8)&&valid(em),em);
 const other=make([7,8]);reject('cross-table-unselected-ref',()=>planCrossCellMove([t],m,[other],other.id,[other.children[0].id]),'TABLE_COPY_EXTERNAL_FORMULA_REFERENCE');
 reject('untrusted-same-table-copy',()=>pasteCellClipboard([t],projected,[old[0]],t.id,[old[2]],{sameTable:true}),'TABLE_COPY_EXTERNAL_FORMULA_REFERENCE');
 const stale=structuredClone(t);stale.children[0].cell.formula.references=[uid()];reject('unresolved-cut',()=>clearCellClipboard([stale],m),'TABLE_COPY_EXTERNAL_FORMULA_REFERENCE');
 const merged=make([1,2,3,4]);formula(merged,0,'=SUM($B$1)');const mr=ids(merged);applyTableEdit(merged,{type:'merge',cells:mr.slice(0,2)},uid);
 const mc=pasteCellClipboard([merged],projectSelectedTable(merged,mr.slice(0,2)),mr.slice(0,2),merged.id,[mr[2]],{sameTable:true,allocateId:uid}).blocks[0];check('whole-merge-copy',mc.table.merges.length===2&&number(mc,2,2)&&eq(mc.children[2].cell.formula.references,[mr[1]])&&valid(mc),mc);
 const source=make([1,5]),dest=make(['','']);formula(source,0,'=SUM(B1)');const sr=ids(source),dr=ids(dest),cross=planCrossCellMove([source],meta(source,sr),[dest],dest.id,[dr[0]]);check('compatible-cross-table',eq(cross.blocks[0].children[0].cell.formula.references,[dr[1]])&&number(cross.blocks[0],0,5)&&valid(cross.blocks[0])&&valid(cross.sourceBlocks[0]),cross);
 return {cases,verticalMixed:true,sameTableUnselectedReference:true,swap:true,empty:true,gap:true,settledIndependentCopy:true,merge:true,foreignStaleRejected:true,crossTable:true};
}

async function installFormulaUI(kind,locale){
 const f=window.CEPFoundation,a=f.structured,{createStructuredTable,parseTableFormula}=await import('/foundation/structured/table.js');
 f.preferences.setMany({locale,chromeDirection:locale==='ar'?'rtl':'ltr',scale:1},'global');f.preferences.setMany({autosave:false,recoveryEnabled:false,richPaste:true,clipboardMode:'formatted'},f.workspace.scope||'global');f.workspace.applyPreferences();f.api.setMode('edit');
 const uid=()=>crypto.randomUUID(),rows=kind==='vertical'?4:kind==='lane'?2:1,columns=kind==='vertical'?1:4,t=createStructuredTable(uid(),{rows,columns});t.table.columns.forEach(c=>c.size=115);t.children.forEach((c,i)=>c.children[0].html=String(i+1));const old=t.children.map(c=>c.id);
 if(kind==='copy')t.children[1].cell.formula=parseTableFormula(t,'=SUM($C$1)');
 else t.children[0].cell.formula=parseTableFormula(t,kind==='vertical'?'=SUM($A$2)':'=SUM($B$1)');
 if(kind==='empty')t.children[2].children[0].html='';
 const source=kind==='copy'?[old[1],old[2]]:kind==='multi'?[old[0],old[1]]:[old[0]],target=kind==='copy'?old[0]:kind==='lane'?old[5]:old[2],command=kind==='vertical'?'paste-row-after':kind==='gap'||kind==='multi'||kind==='lane'?'paste-column-after':null;
 a.transact('Isolated formula Clipboard fixture',doc=>{doc.blocks=[{id:uid(),type:'paragraph',html:'Formula placement fixture'},t];});f.api.renderSurface('main');
 const saved=await a.commit();if(!saved.persisted)throw Error('FORMULA_FIXTURE_SAVE');
 const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))),root=()=>document.querySelector('#blockList'),table=()=>a.findBlockRef(t.id).block,wait=async test=>{for(let i=0;i<120;i++){const v=test();if(v)return v;await new Promise(r=>setTimeout(r,40));}throw Error('FORMULA_UI_TIMEOUT:'+JSON.stringify({kind,receipt:root().dataset.clipboardReceipt,error:root().dataset.clipboardError}));};
 window.__formulaUI={f,a,kind,locale,t,old,source,target,command,frame,root,table,wait,original:structuredClone(a.snapshot().blocks)};await frame();
 return {kind,locale,source,target,command};
}
async function selectFormulaCell(which,second=false){
 const p=window.__formulaUI,id=which==='source'?p.source[0]:which==='repeat'?p.old[3]:p.target,cell=p.root().querySelector('[data-table-cell="'+CSS.escape(id)+'"]');
 if(!cell)throw Error('FORMULA_CELL_NOT_MOUNTED');cell.scrollIntoView({block:'nearest',inline:'nearest'});const detail={tableId:p.t.id,cellId:id};p.root().dispatchEvent(new CustomEvent('structured-select-cell-scope',{detail}));if(!detail.handled)throw Error('FORMULA_CELL_SELECTION');
 await p.frame();delete p.root().dataset.clipboardReceipt;delete p.root().dataset.clipboardError;
 const state={};document.activeElement.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:state}));if(!state.ids?.has(id))throw Error('FORMULA_MARKED_TARGET');
 return {id,rtl:getComputedStyle(cell.closest('[data-structured-table]')).direction==='rtl',range:which==='source'&&p.source.length>1};
}
async function verifyFormulaSelection(){
 const p=window.__formulaUI,state={};document.activeElement.dispatchEvent(new CustomEvent('structured-table-marked-query',{bubbles:true,detail:state}));if(p.source.length!==state.ids?.size||!p.source.every(id=>state.ids.has(id)))throw Error('FORMULA_MARKED_RANGE:'+JSON.stringify({expected:p.source,actual:[...(state.ids||[])]}));
}
async function checkFormulaCutOrCopy(){
 const p=window.__formulaUI;await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));if(p.root().dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED')throw Error('FORMULA_NATIVE_SOURCE:'+JSON.stringify({kind:p.kind,error:p.root().dataset.clipboardError}));
 const {readStructuredSystemPaste}=await import('/foundation/structured/clipboard-intent.js'),{inspectStructuredClipboardIntent}=await import('/foundation/structured/clipboard-owner.js');
 const intent=inspectStructuredClipboardIntent(await readStructuredSystemPaste(document),document),source=intent.portable?.source;
 if(!source?.cellSelection||source.cellSelection.cellIds.length!==p.source.length||!p.source.every(id=>source.cellSelection.cellIds.includes(id))||(p.kind==='copy'?!!source.moveToken:!source.moveToken))throw Error('FORMULA_NATIVE_WITNESS:'+JSON.stringify(source));
 if(p.kind!=='copy'){if(p.source.some(id=>p.table().children.find(c=>c.id===id)?.cell.formula))throw Error('FORMULA_CUT_NOT_CLEARED');const saved=await p.a.commit();if(!saved.persisted)throw Error('FORMULA_CUT_PROVIDER');p.cut=structuredClone(p.a.snapshot().blocks);}
 else p.cut=p.original;
 return {native:true,move:!!source.moveToken,custody:p.kind==='copy'?'copy':source.moveToken};
}
async function formulaGapCommandPoint(open=false){
 const p=window.__formulaUI,menu=await p.wait(()=>document.querySelector('[data-object-context-menu=true]')),button=menu.querySelector('[data-foundation-command="'+p.command+'"]');
 if(!button||button.disabled)throw Error('FORMULA_GAP_ACTION_UNAVAILABLE');const group=button.closest('details'),target=!open&&group&&!group.open?group.querySelector('summary'):button;target.scrollIntoView({block:'nearest'});await p.frame();const r=target.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,hit=document.elementFromPoint(x,y);if(!target.contains(hit))throw Error('FORMULA_GAP_ACTION_HIT:'+JSON.stringify({command:p.command,open,rect:r.toJSON(),hit:hit?.outerHTML.slice(0,220),groupOpen:group?.open}));return {x,y,needsOpen:target!==button};
}
async function verifyFormulaGapPreview(){
 const p=window.__formulaUI;await p.frame();const n=document.querySelector('.shared-drop-indicator'),cell=p.root().querySelector('[data-table-cell="'+CSS.escape(p.target)+'"]'),r=cell.getBoundingClientRect(),b=n?.getBoundingClientRect(),horizontal=p.command.includes('row'),rtl=getComputedStyle(cell.closest('[data-structured-table]')).direction==='rtl',edge=horizontal?r.bottom:rtl?r.left:r.right;
 if(!n||!b||n.dataset.dropOrientation!==(horizontal?'horizontal':'vertical')||Math.abs((horizontal?b.top:b.left)-edge)>4)throw Error('FORMULA_GAP_PREVIEW:'+JSON.stringify({command:p.command,rtl,edge,actual:b?.toJSON(),orientation:n?.dataset.dropOrientation}));
 return {axis:horizontal?'rows':'columns',rtl,edge,indicator:b.toJSON()};
}
async function checkFormulaPlacement(repeated=false){
 const p=window.__formulaUI,{calculateTableValues}=await import('/foundation/structured/table-values.js'),{tableValidationIssue,tableFormulaExpression}=await import('/foundation/structured/table.js'),{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),eq=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
 await p.wait(()=>/COMPLETED|FAILED/.test(p.root().dataset.clipboardReceipt||''));await p.frame();
 if(p.root().dataset.clipboardReceipt!=='SYSTEM_CLIPBOARD_EVENT_COMPLETED')throw Error('FORMULA_NATIVE_DEST:'+JSON.stringify({kind:p.kind,error:p.root().dataset.clipboardError,repeated}));
 const t=p.table(),ids=t.children.map(c=>c.id),old=p.old,source=p.kind==='copy'?t.children[0]:repeated?t.children.find(c=>!p.beforeRepeat.includes(c.id)&&c.cell.formula):t.children.find(c=>c.id===old[0]),expectedRef=p.kind==='copy'?old[2]:old[1];
 let ordered=true;if(!repeated){
  if(p.kind==='copy')ordered=eq(ids.slice(2),old)&&!old.includes(ids[0])&&!old.includes(ids[1]);
  if(p.kind==='swap'||p.kind==='empty')ordered=eq(ids,[old[2],old[1],old[0],old[3]]);
  if(p.kind==='gap'||p.kind==='vertical')ordered=eq(ids,[old[1],old[2],old[0],old[3]]);
  if(p.kind==='multi')ordered=eq(ids,[old[2],old[0],old[1],old[3]]);
  if(p.kind==='lane')ordered=eq(ids.slice(0,3),old.slice(1,4))&&eq(ids.slice(5),[old[4],old[5],old[0],old[6],old[7]])&&ids.length===10;
 }
 const value=source&&calculateTableValues(t,b=>b.html||'').get(source.id),valid=tableValidationIssue(t,new Set([t.id]))===null;
 if(!ordered||!source||!eq(source.cell.formula?.references,[expectedRef])||value?.state!=='ready'||value.value!==(p.kind==='copy'?3:2)||!valid)throw Error('FORMULA_UI_SEMANTIC:'+JSON.stringify({kind:p.kind,ordered,ids,old,source:source?.id,formula:source?.cell.formula,value,expectedRef,repeated,valid}));
 if(p.kind==='copy'&&source.children[0].id===p.t.children[1].children[0].id||repeated&&source.children[0].id===p.t.children[0].children[0].id)throw Error('FORMULA_UI_COPY_IDENTITY');
 if(!repeated){p.after=structuredClone(p.a.snapshot().blocks);p.beforeRepeat=ids;}
 const saved=await p.a.commit(),read=await p.f.notesCatalog.client.readDocument(p.a.identity().id);if(!saved.persisted||!read.ok||!eq(read.document.blocks,p.a.snapshot().blocks))throw Error('FORMULA_UI_PROVIDER');
 return {kind:p.kind,repeated,ids,source:source.id,reference:expectedRef,value:value.value,expression:tableFormulaExpression(t,source.cell.formula),providerExact:true};
}
async function verifyFormulaHistory(redo){
 const p=window.__formulaUI,{stringifyDeepJson}=await import('/foundation/structured/json-text.js'),eq=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});try{await p.wait(()=>eq(p.a.snapshot().blocks,redo?p.after:p.cut));}catch(error){throw Error('FORMULA_HISTORY_DIAGNOSTIC:'+JSON.stringify({kind:p.kind,redo,active:document.activeElement?.outerHTML.slice(0,350),mode:p.f.workspace.scope,dirty:p.a.dirty,actual:p.a.snapshot().blocks,expected:redo?p.after:p.cut}));}const saved=await p.a.commit();if(!saved.persisted)throw Error('FORMULA_HISTORY_SAVE');return {redo,exact:true,persisted:true};
}
async function verifyFormulaReopen(expected){
 const f=window.CEPFoundation,{stringifyDeepJson}=await import('/foundation/structured/json-text.js');if(stringifyDeepJson(f.structured.snapshot().blocks,{canonical:true})!==expected)throw Error('FORMULA_REOPEN_MISMATCH');return {reopened:true};
}
export async function runFormulaPlacementUI({run,call,navigate,chord,click,seedStructuredPair}){
 const pair=await run(seedStructuredPair);
 const key=async(key,vk,modifiers=0)=>{await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code:key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});await call('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});};
 for(const [surface,locale,kinds] of [['learn','ar',['vertical','multi','lane']]]){
  const id=pair[surface];await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await navigate(surface,id);
  for(const kind of kinds){
   const scenario=await run(installFormulaUI,kind,locale),selection=await run(selectFormulaCell,'source');
   if(selection.range)await key(selection.rtl?'ArrowLeft':'ArrowRight',selection.rtl?37:39,8);
   await run(verifyFormulaSelection);await chord(kind==='copy'?'c':'x');console.log('PASS_FORMULA_NATIVE_SOURCE',JSON.stringify({surface,kind,...await run(checkFormulaCutOrCopy)}));
   await run(selectFormulaCell,'target');
   if(scenario.command){await key('F10',121,8);let point=await run(formulaGapCommandPoint,false);if(point.needsOpen){await click(point);point=await run(formulaGapCommandPoint,true);}await call('Input.dispatchMouseEvent',{type:'mouseMoved',...point});console.log('PASS_FORMULA_GAP_PREVIEW',JSON.stringify({surface,kind,...await run(verifyFormulaGapPreview)}));await click(point);}else await chord('v');
   console.log('PASS_FORMULA_NATIVE_PLACEMENT',JSON.stringify({surface,...await run(checkFormulaPlacement,false)}));
   console.log('FORMULA_HISTORY_BEFORE',JSON.stringify(await run(()=>({kind:window.__formulaUI.kind,active:document.activeElement?.outerHTML.slice(0,350),scope:window.CEPFoundation.workspace.scope}))));await chord('z');console.log('PASS_FORMULA_HISTORY',JSON.stringify({surface,kind,...await run(verifyFormulaHistory,false)}));await chord('y');console.log('PASS_FORMULA_HISTORY',JSON.stringify({surface,kind,...await run(verifyFormulaHistory,true)}));
   if(kind==='gap'){await run(selectFormulaCell,'repeat');await chord('v');console.log('PASS_FORMULA_NATIVE_REPEAT',JSON.stringify({surface,...await run(checkFormulaPlacement,true)}));}
   const expected=await run(async()=>{const p=window.__formulaUI,{stringifyDeepJson}=await import('/foundation/structured/json-text.js');return stringifyDeepJson(p.a.snapshot().blocks,{canonical:true});});
   await navigate(surface,id);console.log('PASS_FORMULA_REOPEN',JSON.stringify({surface,kind,...await run(verifyFormulaReopen,expected)}));
  }
 }
}
