import {connectedTableWindowSpans,orderTableWindow,tableOwnedAncestor,tableWindowIndices,type TableWindowSpan} from './table-window-spans.js';
import type {StructuredBlock} from '../structured.js';
import {tableLayoutScale} from './table-column-window.js';
import {activeStructuralViewportMutation,editorCaretVisible,revealEditorCaret,viewportIntentEpoch,leaseStructuralViewportAnchor,writeViewportScroll} from '../global/viewport-intent.js';

/** A row window retains logical table and cell identities. Measurements come
 * from actual mounted rows and are carried into their offscreen spacers. */
type RowWindowOptions={
  rowCount:number;columnCount:number;initialHeights:number[];renderRow:(index:number)=>HTMLTableRowElement;pinnedRows?:number[];rowSpans?:TableWindowSpan[];rowIndex?:ReadonlyMap<string,number>;onRowsChanged?:()=>void
};
export function mountTableRowWindow(viewport:HTMLElement,body:HTMLTableSectionElement,{rowCount,columnCount,initialHeights,renderRow,pinnedRows=[],rowSpans=[],rowIndex,onRowsChanged}:RowWindowOptions,initialViewport=null){
  const doc=body.ownerDocument,heights=[...initialHeights],rows=new Map<number,HTMLTableRowElement>();
  viewport.style.overflowAnchor='none';
  const measuredRows=new Map<string,{height:number;initial:number}>();
  if(initialViewport?.columnLayout===viewport.dataset.tableColumnLayout){
    for(const [id,value] of initialViewport?.measured||[]){const index=rowIndex?.get(id);if(index!==undefined&&initialHeights[index]===value.initial){heights[index]=value.height;measuredRows.set(id,value);}}
  }
  const overscan=6,spacers=new Map<string,HTMLTableRowElement>();
  const connectedSpans=connectedTableWindowSpans(rowSpans);
  let pending=false,offsets:number[]=[];
  // A bounded intent belongs to this mounted viewport and native editor.
  // A later wheel/pointer/key/focus transition cancels it through the shared epoch.
  let editFollow=null;
  const calculateOffsets=()=>{
    offsets=new Array(rowCount+1);offsets[0]=0;
    for(let index=0;index<rowCount;index++)offsets[index+1]=offsets[index]+heights[index];
  };
  const firstAt=(pixel:number)=>{
    let low=0,high=rowCount;
    while(low<high){const middle=(low+high)>>>1;if(offsets[middle+1]>pixel)high=middle;else low=middle+1;}
    return Math.min(low,rowCount-1);
  };
  const spacer=(start:number,end:number)=>{
    const key=start+':'+end;
    let row=spacers.get(key);
    if(!row){row=doc.createElement('tr');row.setAttribute('aria-hidden','true');row.dataset.tableSpacer='true';const cell=doc.createElement('td');cell.colSpan=columnCount;row.append(cell);spacers.set(key,row);}
    row.firstElementChild?.setAttribute('colspan',viewport.dataset.tableColumnSlots||String(columnCount));
    row.firstElementChild?.setAttribute('style','height:'+Math.max(0,offsets[end]-offsets[start])+'px');
    return row;
  };
  const repaint=(requestedRow?:number,adjustScroll=true)=>{
    pending=false;
    if(viewport.dataset.tableResizeActive)return;
    const structural=activeStructuralViewportMutation(viewport);
    if(structural){adjustScroll=false;editFollow=null;}
    // A native edit may grow a mounted row before this frame and Chrome may
    // already have scrolled to the new caret. Old estimated offsets are then
    // not a real scroll anchor; compensating by their delta double-scrolls.
    const portTop=viewport.getBoundingClientRect().top+viewport.clientTop*tableLayoutScale(viewport);
    let changed=false,anchor=null;
    for(const [index,row] of rows){
      const rect=row.getBoundingClientRect(),height=rect.height/tableLayoutScale(row);
      if(adjustScroll&&viewport.isConnected&&rect.bottom>portTop&&rect.top<=portTop+1&&(!anchor||rect.top>anchor.top))anchor={index,top:rect.top};
      if(height>0){
        if(row.dataset.tableRow)measuredRows.set(row.dataset.tableRow,{height,initial:initialHeights[index]});
        if(Math.abs(height-heights[index])>.5){heights[index]=height;changed=true;}
      }
    }
    if(changed||!offsets.length)calculateOffsets();
    const active=doc.activeElement;
    const currentEdit=adjustScroll&&editFollow&&editFollow.active===active&&viewport.contains(active)&&editFollow.epoch===viewportIntentEpoch(doc)&&active.dataset.composing!=='true'&&active.contains(doc.getSelection()?.focusNode)?editFollow:null;
    if(adjustScroll&&editFollow&&!currentEdit)editFollow=null;
    const keepCaret=changed&&adjustScroll&&active&&viewport.contains(active)&&editorCaretVisible(active);
    const initial=!viewport.isConnected?initialViewport:null,top=initial?.top??viewport.scrollTop,height=initial?.clientHeight??viewport.clientHeight;
    const first=Math.max(0,firstAt(top)-overscan);
    const end=Math.min(rowCount,firstAt(top+Math.max(360,height))+1+overscan);
    const retained=[...pinnedRows],placement=structural?.realizations?.get(viewport.parentElement?.dataset.structuredTable)||initial?.placement;
    if(placement)retained.push(placement.row);
    const table=body.closest('table')!;
    for(const node of [doc.activeElement,doc.getSelection()?.anchorNode,doc.getSelection()?.focusNode]){
      const active=tableOwnedAncestor(node,'tr[data-table-absolute-row]',table),pinned=Number(active?.dataset.tableAbsoluteRow);
      if(active?.parentElement===body&&Number.isSafeInteger(pinned)&&pinned>=0&&pinned<rowCount)retained.push(pinned);
    }
    if(changed&&anchor)retained.push(anchor.index);
    if(requestedRow!==undefined)retained.push(requestedRow);
    let cursor=0;
    const desired:HTMLTableRowElement[]=[];
    for(const index of tableWindowIndices(first,end,retained,connectedSpans)){
      if(index>cursor)desired.push(spacer(cursor,index));
      let row=rows.get(index);
      if(!row){row=renderRow(index);row.dataset.tableAbsoluteRow=String(index);row.setAttribute('aria-rowindex',String(index+1));rows.set(index,row);}
      desired.push(row);cursor=index+1;
    }
    if(cursor<rowCount)desired.push(spacer(cursor,rowCount));
    const membershipChanged=desired.length!==body.rows.length||desired.some((row,index)=>body.rows[index]!==row);
    const wanted=new Set(desired);
    for(const row of Array.from(body.rows))if(!wanted.has(row))row.remove();
    for(const [index,row] of rows)if(!wanted.has(row))rows.delete(index);
    for(const [key,row] of spacers)if(!wanted.has(row))spacers.delete(key);
    orderTableWindow(body,desired);
    onRowsChanged?.();
    // Correct only a displacement caused by replacing actual rows with
    // spacers (or vice versa), not the height the DOM has already applied.
    // The active edit owns the camera during reconciliation. A temporary
    // mounted-row/spacer displacement is not an additional scroll request.
    if(changed&&anchor&&adjustScroll&&viewport.isConnected&&!currentEdit){
      const row=rows.get(anchor.index);
      if(row){const delta=(row.getBoundingClientRect().top-anchor.top)/tableLayoutScale(viewport);if(Math.abs(delta)>.5)viewport.scrollTop+=delta;}
    }
    // Preserve a caret that was visible before reconciliation. A manually
    // scrolled-away caret remains away until a new deliberate edit.
    if((currentEdit||keepCaret)&&doc.activeElement===active&&!editorCaretVisible(active)){
      const root=active.closest('[data-unified-editor],[data-structured-surface-owner]');
      if(root)revealEditorCaret(root);
    }
    viewport.dataset.tableWindow=String(first)+'-'+end;
    viewport.dispatchEvent(new CustomEvent('structured-table-window-changed',{bubbles:true}));
    // A changed window can settle its new row heights only in the following
    // frame. Reconcile that real layout at most twice more for the same
    // current edit. Stable typing schedules no extra work; a newer user
    // gesture or focus/selection change prevents a delayed camera pullback.
    if(currentEdit&&editFollow===currentEdit){
      if((changed||membershipChanged)&&--currentEdit.remaining>0&&currentEdit.epoch===viewportIntentEpoch(doc)&&doc.activeElement===active)request();
      else editFollow=null;
    }
  };
  const request=()=>{if(pending)return;pending=true;requestAnimationFrame(()=>repaint());};
  viewport.addEventListener('scroll',request,{passive:true});
  const requestEdit=event=>{
    const active=doc.activeElement;
    const navigation=event.type==='keydown';
    if(navigation&&(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown','Enter','Backspace','Delete','Tab'].includes(event.key)||event.altKey))return;
    if(!event.isComposing&&active?.matches('[contenteditable=true][data-structured-editable],[contenteditable=true][data-editable-block]')&&viewport.contains(active)&&active.contains(event.target)&&active.dataset.composing!=='true'&&active.contains(doc.getSelection()?.focusNode)){
      editFollow={active,epoch:viewportIntentEpoch(doc),remaining:3};
    }
    request();
  };
  viewport.addEventListener('keydown',requestEdit);
  viewport.addEventListener('input',requestEdit);
  viewport.addEventListener('compositionend',requestEdit);
  viewport.addEventListener('structured-table-layout-changed',request);
  viewport.addEventListener('structured-table-resize-finished',request);
  viewport.addEventListener('structured-table-scroll-snapshot',event=>{(event as CustomEvent).detail.measured=[...measuredRows];});
  viewport.addEventListener('structured-table-scroll-restored',event=>{
    const {anchor,measured=[],columnLayout,layoutWidth,top}=(event as CustomEvent).detail||{},index=anchor&&rowIndex?.get(anchor.id);
    if(index===undefined){repaint();return;}
    const sameLayout=columnLayout===viewport.dataset.tableColumnLayout&&layoutWidth===viewport.clientWidth;
    for(const [id,value] of sameLayout?measured:[]){const position=rowIndex?.get(id);if(position!==undefined&&initialHeights[position]===value.initial){heights[position]=value.height;measuredRows.set(id,value);}}
    calculateOffsets();
    // Structural placement keeps the captured port offset. The old row may
    // have changed height or moved; its old rectangle is not a camera target.
    if(activeStructuralViewportMutation(viewport)){
      // Rebuild the logical window with the carried measurements before
      // restoring a raw offset that may have clamped in the new viewport.
      if(Number.isFinite(top)&&Math.abs(viewport.scrollTop-top)>0.5)viewport.scrollTop=top;
      repaint(undefined,false);repaint(undefined,false);
      if(Number.isFinite(top)&&Math.abs(viewport.scrollTop-top)>0.5&&top<=viewport.scrollHeight-viewport.clientHeight)viewport.scrollTop=top;
      return;
    }
    viewport.scrollTop=offsets[index]+anchor.offset;
    repaint(index,false);
    const row=rows.get(index);
    if(row)viewport.scrollTop+=(row.getBoundingClientRect().top-viewport.getBoundingClientRect().top)/tableLayoutScale(viewport)-viewport.clientTop+anchor.offset;
    repaint(index,false);
  });
  viewport.addEventListener('structured-table-reveal-row',event=>{
    const index=Number((event as CustomEvent).detail?.index);
    if(Number.isSafeInteger(index)&&index>=0&&index<rowCount){if(activeStructuralViewportMutation(viewport))repaint(index,false);else{viewport.scrollTop=offsets[index];repaint(index);}}
  });
  body.closest('table')?.setAttribute('aria-rowcount',String(rowCount));
  repaint();request();
}

export function captureStructuredTableScroll(root:ParentNode){
  return [...root.querySelectorAll<HTMLElement>('[data-structured-table] > .structured-table-viewport')]
    .filter(viewport=>viewport.scrollTop!==0||viewport.scrollLeft!==0||!!activeStructuralViewportMutation(viewport)?.realizations?.has(viewport.parentElement?.dataset.structuredTable))
    .map(viewport=>{
      const scale=tableLayoutScale(viewport),top=viewport.getBoundingClientRect().top+viewport.clientTop*scale;
      const row=viewport.scrollTop>0&&[...viewport.querySelectorAll<HTMLElement>(':scope > table > tbody > tr[data-table-absolute-row]')]
        .find(candidate=>candidate.getBoundingClientRect().bottom>top);
      const anchor=row?{id:row.dataset.tableRow!,offset:(top-row.getBoundingClientRect().top)/scale}:undefined;
      const measurement={measured:[] as Array<[string,{height:number;initial:number}]>};
      if(anchor||viewport.dataset.tableWindow!==undefined)viewport.dispatchEvent(new CustomEvent('structured-table-scroll-snapshot',{detail:measurement}));
      return {id:viewport.parentElement!.dataset.structuredTable!,top:viewport.scrollTop,inline:Math.abs(viewport.scrollLeft),anchor,measured:measurement.measured,columnLayout:viewport.dataset.tableColumnLayout,layoutWidth:viewport.clientWidth,clientHeight:viewport.clientHeight};
    });
}

export function restoreStructuredTableScroll(root:ParentNode,positions:ReturnType<typeof captureStructuredTableScroll>){
  for(const {id,top,inline,anchor,measured,columnLayout,layoutWidth} of positions){
    const viewport=root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(id)+'"] > .structured-table-viewport');
    if(!viewport)continue;
    const structural=activeStructuralViewportMutation(viewport),left=inline*(getComputedStyle(viewport).direction==='rtl'?-1:1);
    // Restore the replacement port in one two-axis transaction. A wide
    // table must never expose a spurious zero-inline camera between writes.
    if(structural&&(viewport.dataset.tableWindow!==undefined||viewport.dataset.tableColumnWindow!==undefined))leaseStructuralViewportAnchor(structural,viewport);
    writeViewportScroll(viewport,left,top);
    viewport.dispatchEvent(new CustomEvent('structured-table-scroll-restored',{detail:{anchor,measured,columnLayout,layoutWidth,top}}));
  }
}

export function findRenderedTableCell(table:HTMLElement,id:string){
  const value=CSS.escape(id);
  const selector='td[data-table-cell="'+value+'"],th[data-table-cell="'+value+'"],[data-table-covered-cells~="'+value+'"],[data-table-cell-scope="'+value+'"]';
  const entry=Array.from(table.querySelectorAll<HTMLElement>(selector)).find(node=>node.closest('[data-structured-table]')===table);
  return entry?.closest<HTMLElement>('td,th')??null;
}

/** Reveal every table-cell scope along one canonical block trail. The DOM
 * contains only visible rows, so it cannot determine the target's logical index. */
export function resolveStructuredTablePath(root:ParentNode,path:StructuredBlock[],revealToggle?:(block:StructuredBlock)=>boolean){
  const terminal=path?.at(-1);
  if(!terminal)return {status:'failed',reason:'missing-canonical-path'};
  const mutation=activeStructuralViewportMutation(root),pending=reason=>({status:mutation?'pending':'failed',reason});
  let owningCell:HTMLElement|null=null;
  for(let position=0;position+1<path.length;position++){
    const table=path[position],cell=path[position+1];
    if(table.type==='toggle'){
      if(revealToggle){if(!revealToggle(table))return {status:'ineligible',reason:'toggle-not-revealed'};}
      else if(table.open===false)return {status:'ineligible',reason:'collapsed-toggle'};
    }
    if(!table.table||!cell.cell)continue;
    const host=root.querySelector<HTMLElement>('[data-structured-table="'+CSS.escape(table.id)+'"]');
    if(!host)return pending('table-not-mounted');
    if(host.closest('[hidden],[inert]'))return {status:'ineligible',reason:'hidden-table'};
    const cellScope=()=>{const rendered=findRenderedTableCell(host,cell.id);return rendered&&!rendered.closest('[hidden],[inert]')&&rendered.getClientRects().length>0?rendered:null;};
    owningCell=cellScope();
    if(owningCell)continue;
    const row=table.table.rows.findIndex(item=>item.id===cell.cell!.rowId);
    const column=table.table.columns.findIndex(item=>item.id===cell.cell!.columnId);
    if(row<0||column<0)return {status:'failed',reason:'invalid-cell-coordinate'};
    const viewport=host.querySelector(':scope > .structured-table-viewport');
    if(!viewport)return pending('viewport-not-mounted');
    const rowMounted=viewport.querySelector(':scope > table > tbody > tr[data-table-row="'+CSS.escape(cell.cell.rowId)+'"]');
    if(!mutation||!rowMounted)viewport.dispatchEvent(new CustomEvent('structured-table-reveal-row',{detail:{index:row}}));
    if(!cellScope())viewport.dispatchEvent(new CustomEvent('structured-table-reveal-column',{detail:{index:column}}));
    owningCell=cellScope();
    if(!owningCell)return pending('canonical-cell-not-mounted');
  }
  const direct=root.querySelector('[data-structured-block-id="'+CSS.escape(terminal.id)+'"],[data-table-cell-scope="'+CSS.escape(terminal.id)+'"]');
  const parent=path.at(-2),omittedCell=terminal.cell?terminal:parent?.cell?parent:null;
  const target=direct??(omittedCell&&owningCell?.dataset.tableCoveredCells?.split(' ').includes(encodeURIComponent(omittedCell.id))?owningCell:null);
  if(!target)return pending('canonical-target-not-mounted');
  if(target.closest('[hidden],[inert]'))return {status:'ineligible',reason:'hidden-target'};
  if(!target.getClientRects().length)return pending('target-has-no-layout');
  return {status:'mounted',target};
}
export function revealStructuredTablePath(root:ParentNode,path:StructuredBlock[],revealToggle?:(block:StructuredBlock)=>boolean){
  return resolveStructuredTablePath(root,path,revealToggle).status==='mounted';
}
