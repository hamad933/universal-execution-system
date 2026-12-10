export type TableWindowSpan=readonly [number,number];

export function connectedTableWindowSpans(spans:readonly TableWindowSpan[]){
  const connected:Array<[number,number]>=[];
  for(const [start,last] of [...spans].sort((left,right)=>left[0]-right[0])){
    const previous=connected.at(-1);
    if(previous&&start<=previous[1])previous[1]=Math.max(previous[1],last);
    else connected.push([start,last]);
  }
  return connected;
}

/** No spacer may replace a row or column covered by a mounted merge. */
export function tableWindowIndices(first:number,end:number,retained:number[],connected:readonly TableWindowSpan[]){
  const indices=new Set(retained);
  for(let index=first;index<end;index++)indices.add(index);
  for(const [start,last] of connected){
    if(start<end&&last>=first||retained.some(index=>start<=index&&index<=last)){
      for(let index=start;index<=last;index++)indices.add(index);
    }
  }
  return [...indices].sort((left,right)=>left-right);
}


export type ScopedTableColumnSpan={columns:TableWindowSpan;rows:TableWindowSpan};
/** Native HTML spans must not cross a compressed column spacer. Only merges
 * intersecting mounted rows constrain the shared physical column grid. Unknown
 * row membership deliberately keeps the conservative all-spans fallback. */
export function columnSpansForMountedRows(spans:readonly (TableWindowSpan|ScopedTableColumnSpan)[],mountedRows:readonly number[]|null){
  const intersects=(range:TableWindowSpan)=>{
    if(mountedRows===null)return true;
    let low=0,high=mountedRows.length;
    while(low<high){const mid=(low+high)>>>1;if(mountedRows[mid]<range[0])low=mid+1;else high=mid;}
    return low<mountedRows.length&&mountedRows[low]<=range[1];
  };
  return connectedTableWindowSpans(spans.flatMap(span=>'columns' in span?(intersects(span.rows)?[span.columns]:[]):[span]));
}
/** Focus may be inside a nested table. Retain the ancestor in this table,
 * not the nearest cell/row belonging to an unrelated inner table. */
export function tableOwnedAncestor(node:Node|null|undefined,selector:string,table:HTMLTableElement){
  let element=node?.nodeType===1?node as Element:node?.parentElement;
  while(element&&element!==table){
    const match=element.closest<HTMLElement>(selector);
    if(!match||!table.contains(match))return null;
    if(match.closest('table')===table)return match;
    element=match.parentElement;
  }
  return null;
}

/** Reorder spacers around the focused native editor. Moving the focused row or
 * cell itself with insertBefore detaches its composed DOM selection. */
export function orderTableWindow(parent:HTMLElement,desired:HTMLElement[]){
  const active=parent.ownerDocument.activeElement;
  let next:HTMLElement|null=null;
  for(let index=desired.length-1;index>=0;index--){
    const item=desired[index];
    if(item.parentElement!==parent||item.nextElementSibling!==next&&!item.contains(active))parent.insertBefore(item,next);
    next=item;
  }
}
