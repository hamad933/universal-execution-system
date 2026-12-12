import {columnSpansForMountedRows,orderTableWindow,tableOwnedAncestor,tableWindowIndices,type TableWindowSpan,type ScopedTableColumnSpan} from './table-window-spans.js';
import {activeStructuralViewportMutation} from '../global/viewport-intent.js';

/** Layout sizes are CSS layout pixels, not transformed screen pixels. */
export function tableLayoutScale(element:Element){const zoom=Number((element as Element&{currentCSSZoom?:number}).currentCSSZoom);return Number.isFinite(zoom)&&zoom>0?zoom:1;}
/** Explicit widths must not be stretched by a 100%-wide fixed-layout table.
 * Auto columns consume remaining width; virtual columns use authored offsets.
 * Preview and committed mount share this exact policy. */
export function applyTableColumnLayout(table:HTMLTableElement,columns:{id:string;size?:number}[],preview?:{id:string;size:number}){
  const sizes=columns.map(column=>column.id===preview?.id?preview.size:column.size),total=sizes.reduce((sum,size)=>sum+(size??96),0);
  table.style.minWidth=total+'px';table.style.width=columns.length>=80||sizes.every(size=>size!==undefined)?total+'px':'100%';
  return total;
}

type Piece={start:number;end:number;visible:boolean};
type RenderColumn=(index:number)=>HTMLTableCellElement|undefined;

/** Column coordinates are logical and stable. Wide tables keep spacer sizes
 * from the authored widths and mount only the current horizontal window. */
export function mountTableColumnWindow(viewport:HTMLElement,table:HTMLTableElement,colgroup:HTMLElement,columns:{id:string;size?:number}[],columnSpans:(TableWindowSpan|ScopedTableColumnSpan)[]=[],initialViewport=null){
  const doc=table.ownerDocument,offsets=[0],count=columns.length;
  let connectedSpans:TableWindowSpan[]=[],rowSignature:string|null=null;
  for(const column of columns)offsets.push(offsets.at(-1)!+(column.size??96));
  applyTableColumnLayout(table,columns);
  table.setAttribute('aria-colcount',String(count));
  const rows=new Map<HTMLTableRowElement,{render:RenderColumn;cells:Map<string,HTMLTableCellElement>;index?:number;painted:boolean}>();
  let pieces:Piece[]=[{start:0,end:count,visible:false}],pending=false,signature='';
  function indexAt(pixel:number){
    let low=0,high=count;
    while(low<high){
      const index=(low+high)>>>1;
      if(offsets[index+1]>pixel)high=index;else low=index+1;
    }
    return Math.min(count-1,low);
  }
  function paintRow(row:HTMLTableRowElement,entry:ReturnType<typeof rows.get>){
    const desired:HTMLTableCellElement[]=[];
    for(const piece of pieces){
      const key=(piece.visible?'cell:':'spacer:')+piece.start+':'+piece.end;
      let cell=entry!.cells.get(key);
      if(!cell){
        if(piece.visible){
          cell=entry!.render(piece.start);
          if(!cell)continue;
          cell.dataset.tableAbsoluteColumn=String(piece.start);
          cell.setAttribute('aria-colindex',String(piece.start+1));
        }else{
          cell=doc.createElement('td');cell.dataset.tableColumnSpacer='';
          cell.setAttribute('aria-hidden','true');cell.style.padding='0';
        }
        entry!.cells.set(key,cell);
      }
      desired.push(cell);
    }
    const wanted=new Set(desired);
    for(const [key,cell] of entry!.cells)if(!wanted.has(cell)){cell.remove();entry!.cells.delete(key);}
    orderTableWindow(row,desired);
    entry!.painted=true;
  }
  const paint=(requested?:number)=>{
    pending=false;
    if(viewport.dataset.tableResizeActive)return;
    const structural=activeStructuralViewportMutation(viewport),mountOnly=!!structural;
    const initial=!viewport.isConnected?initialViewport:null;
    const left=requested===undefined||mountOnly?(initial?.inline??Math.abs(viewport.scrollLeft)):offsets[requested];
    const first=Math.max(0,indexAt(left)-4);
    const end=Math.min(count,indexAt(left+Math.max(520,initial?.layoutWidth??viewport.clientWidth))+5);
    for(const [row] of rows)if(row.closest('table')!==table)rows.delete(row);
    const rowIndices=[...rows.values()].map(entry=>entry.index);
    const mounted=rowIndices.some(index=>!Number.isSafeInteger(index))?null:(rowIndices as number[]).sort((a,b)=>a-b);
    const rowKey=mounted===null?'unknown':mounted.join(',');
    if(rowKey!==rowSignature){rowSignature=rowKey;connectedSpans=columnSpansForMountedRows(columnSpans,mounted);}
    const retained=[doc.activeElement,doc.getSelection()?.anchorNode,doc.getSelection()?.focusNode].flatMap(node=>{
      const owner=tableOwnedAncestor(node,'[data-table-absolute-column]',table),pinned=Number(owner?.dataset.tableAbsoluteColumn);
      return Number.isSafeInteger(pinned)&&pinned>=0&&pinned<count?[pinned]:[];
    });
    const placement=structural?.realizations?.get(viewport.parentElement?.dataset.structuredTable)||initial?.placement;
    if(placement)retained.push(placement.column);
    if(mountOnly&&requested!==undefined)retained.push(requested);
    const indices=tableWindowIndices(first,end,retained,connectedSpans),key=indices.join(',');
    if(key===signature){for(const [row,entry] of rows)if(!entry.painted)paintRow(row,entry);return;}
    signature=key;pieces=[];
    let cursor=0;
    for(const index of indices){
      if(index>cursor)pieces.push({start:cursor,end:index,visible:false});
      pieces.push({start:index,end:index+1,visible:true});cursor=index+1;
    }
    if(cursor<count)pieces.push({start:cursor,end:count,visible:false});
    viewport.dataset.tableColumnSlots=String(pieces.length);
    colgroup.replaceChildren(...pieces.map(piece=>{
      const col=doc.createElement('col');col.style.width=(offsets[piece.end]-offsets[piece.start])+'px';
      if(piece.visible)col.dataset.tableColumn=columns[piece.start].id;
      return col;
    }));
    for(const [row,entry] of rows)paintRow(row,entry);
    for(const spacer of table.querySelectorAll<HTMLTableCellElement>(':scope > tbody > tr[data-table-spacer] > td'))spacer.colSpan=pieces.length;
    viewport.dataset.tableColumnWindow=first+'-'+end;
    viewport.dispatchEvent(new CustomEvent('structured-table-window-changed',{bubbles:true}));
    // A different physical column window can change authored wrap/row height.
    viewport.dispatchEvent(new Event('structured-table-layout-changed'));
  };
  viewport.addEventListener('scroll',()=>{if(pending)return;pending=true;requestAnimationFrame(()=>paint());},{passive:true});
  viewport.addEventListener('structured-table-scroll-restored',()=>paint());
  viewport.addEventListener('structured-table-resize-finished',()=>paint());
  viewport.addEventListener('structured-table-reveal-column',event=>{
    const index=Number((event as CustomEvent).detail?.index);
    if(!Number.isSafeInteger(index)||index<0||index>=count)return;
    if(!activeStructuralViewportMutation(viewport))viewport.scrollLeft=(getComputedStyle(viewport).direction==='rtl'?-1:1)*offsets[index];
    paint(index);
  });
  paint();requestAnimationFrame(()=>paint());
  return {
    register(row:HTMLTableRowElement,render:RenderColumn,index?:number){
      rows.set(row,{render,cells:new Map<string,HTMLTableCellElement>(),index,painted:false});
    },
    syncRows(){paint();}
  };
}
