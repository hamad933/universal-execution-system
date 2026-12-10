import {revealViewportTarget} from '../global/viewport-intent.js';
/** Presentation window over a complete, caller-owned logical row sequence.
 * No records, selection IDs or domain commands are owned by this host. */
export function mountCollectionViewport   ({host,rows,rowId,renderRow,rowHeight,scrollRoot,onRender=()=>{},variable=false}                                                                                                                                                                      ){
 if(variable)return mountVariableCollectionViewport({host,rows,rowId,renderRow,rowHeight,scrollRoot,onRender});
 const height=Math.max(1,rowHeight),positions=new Map(rows.map((row,index)=>[rowId(row),index])),win=host.ownerDocument.defaultView;
 let disposed=false,queued=false,last='',focusedId            =null;
 host.dataset.collectionWindowOwner='CollectionViewportWindow';host.dataset.logicalRowCount=String(rows.length);host.style.cssText+=';position:relative;display:block;padding:0;min-height:0;height:'+rows.length*height+'px';
 const draw=()=>{queued=false;if(disposed||!host.isConnected)return;const box=host.getBoundingClientRect(),rootBox=scrollRoot.getBoundingClientRect(),viewport={top:Math.max(0,rootBox.top),bottom:Math.max(Math.max(0,rootBox.top),Math.min(win.innerHeight,rootBox.bottom))},scale=box.height/(host.offsetHeight||box.height||1)||1,start=Math.max(0,Math.floor((viewport.top-box.top)/(height*scale))-4),end=Math.min(rows.length,Math.ceil((viewport.bottom-box.top)/(height*scale))+4),indices=[];
  for(let i=start;i<end;i++)indices.push(i);const focused=focusedId===null?undefined:positions.get(focusedId);if(focused!==undefined&&!indices.includes(focused))indices.push(focused);indices.sort((a,b)=>a-b);host.dataset.renderedRowCount=String(indices.length);const key=indices.join(',');if(key===last)return;last=key;
  const active=host.contains(host.ownerDocument.activeElement)?host.ownerDocument.activeElement?.closest             ('[data-window-row]')?.dataset.windowRow:null;
  host.innerHTML=indices.map(index=>'<div data-window-row="'+index+'" style="position:absolute;inset-inline:0;top:'+index*height+'px;height:'+height+'px;overflow:hidden">'+renderRow(rows[index],index)+'</div>').join('');
  for(const wrapper of host.children                                 ){const row=wrapper.querySelector             ('button,[tabindex]');if(row){if(!row.hasAttribute('aria-posinset'))row.setAttribute('aria-posinset',String(Number(wrapper.dataset.windowRow)+1));if(!row.hasAttribute('aria-setsize'))row.setAttribute('aria-setsize',String(rows.length));row.style.height=height+'px';row.style.boxSizing='border-box';}}
  if(active!==null)host.querySelector             ('[data-window-row="'+active+'"] button,[data-window-row="'+active+'"] [tabindex]')?.focus({preventScroll:true});onRender();
 };
 const schedule=()=>{if(!queued&&!disposed){queued=true;win.requestAnimationFrame(draw);}};
 const reveal=(id       ,focusTarget=false)=>{const index=positions.get(id);if(index===undefined)return false;focusedId=id;draw();const element=host.querySelector             ('[data-window-row="'+index+'"]');if(focusTarget)element?.querySelector             ('button,[tabindex]')?.focus({preventScroll:true});if(element)revealViewportTarget(element,{scope:host});return true;};
 const focus=(id       )=>reveal(id,true);
 const remember=(event           )=>{const index=Number((event.target           )?.closest             ('[data-window-row]')?.dataset.windowRow);if(Number.isInteger(index)&&rows[index])focusedId=rowId(rows[index]);};
 const observer=new ResizeObserver(schedule);observer.observe(scrollRoot);host.addEventListener('focusin',remember);scrollRoot.addEventListener('scroll',schedule,{passive:true});win.addEventListener('scroll',schedule,true);win.addEventListener('resize',schedule);draw();
 return {focus,reveal,refresh:()=>{last='';draw();},dispose:()=>{disposed=true;observer.disconnect();host.removeEventListener('focusin',remember);scrollRoot.removeEventListener('scroll',schedule);win.removeEventListener('scroll',schedule,true);win.removeEventListener('resize',schedule);}};
}

/** Measured-height variant for complete rich projection rows. Estimates only
 * allocate scroll space; materialized content keeps its natural full height. */
function mountVariableCollectionViewport   ({host,rows,rowId,renderRow,rowHeight,scrollRoot,onRender}                                                                                                                                                   ){
 const win=host.ownerDocument.defaultView,positions=new Map(rows.map((row,index)=>[rowId(row),index])),heights=rows.map(()=>Math.max(1,rowHeight));let offsets=[0],disposed=false,queued=false,key='',focusedId            =null;
 const prefix=()=>{offsets=[0];for(const height of heights)offsets.push(offsets.at(-1)+height);host.style.height=offsets.at(-1)+'px';};
 host.dataset.collectionWindowOwner='CollectionViewportWindow';host.dataset.variableRows='true';host.dataset.logicalRowCount=String(rows.length);host.style.cssText+=';position:relative;display:block;padding:0;min-height:0';prefix();
 const indexAt=(position       )=>{let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>1;if(offsets[mid+1]<position)lo=mid+1;else hi=mid;}return Math.max(0,Math.min(rows.length-1,lo));};
 const viewport=()=>{const box=scrollRoot.getBoundingClientRect();return {top:Math.max(0,box.top),bottom:Math.min(win.innerHeight,box.bottom)};};
 const schedule=()=>{if(!queued&&!disposed){queued=true;win.requestAnimationFrame(draw);}};
 const measure=()=>{if(disposed||!host.isConnected)return;const box=host.getBoundingClientRect(),view=viewport(),scale=box.height/(host.offsetHeight||box.height||1)||1,anchor=indexAt(Math.max(0,(view.top-box.top)/scale)),oldOffset=offsets[anchor];let changed=false;for(const element of host.children                                 ){const index=Number(element.dataset.windowRow),height=element.getBoundingClientRect().height/scale;if(height>0&&Math.abs(height-heights[index])>.5){heights[index]=height;changed=true;}}if(changed){prefix();const portScale=scrollRoot.getBoundingClientRect().height/(scrollRoot.offsetHeight||1)||1;scrollRoot.scrollTop+=(offsets[anchor]-oldOffset)*scale/portScale;for(const element of host.children                                 )element.style.top=offsets[Number(element.dataset.windowRow)]+'px';schedule();}};
 const measured=new ResizeObserver(measure);
 const draw=()=>{queued=false;if(disposed||!host.isConnected)return;const box=host.getBoundingClientRect(),view=viewport(),scale=box.height/(host.offsetHeight||box.height||1)||1,start=indexAt(Math.max(0,(view.top-box.top-400)/scale)),end=indexAt(Math.max(0,(view.bottom-box.top+400)/scale)),indices=[];if(rows.length&&view.bottom>view.top)for(let index=start;index<=end;index++)indices.push(index);const focused=focusedId===null?undefined:positions.get(focusedId);if(focused!==undefined&&!indices.includes(focused))indices.push(focused);indices.sort((a,b)=>a-b);host.dataset.renderedRowCount=String(indices.length);const next=indices.join(',');if(next===key)return;key=next;const active=host.contains(host.ownerDocument.activeElement)?host.ownerDocument.activeElement?.closest             ('[data-window-row]')?.dataset.windowRow:null,activeKey=host.contains(host.ownerDocument.activeElement)?host.ownerDocument.activeElement?.closest             ('[data-window-focus-key]')?.dataset.windowFocusKey:null;measured.disconnect();host.innerHTML=indices.map(index=>'<div data-window-row="'+index+'" style="position:absolute;inset-inline:0;top:'+offsets[index]+'px;display:flow-root">'+renderRow(rows[index],index)+'</div>').join('');for(const element of host.children                                 )measured.observe(element);if(activeKey)host.querySelector             ('[data-window-focus-key="'+CSS.escape(activeKey)+'"]')?.focus({preventScroll:true});else if(active!==null)host.querySelector             ('[data-window-row="'+active+'"] button,[data-window-row="'+active+'"] [tabindex]')?.focus({preventScroll:true});onRender();measure();};
 const reveal=(id       ,focusTarget=false)=>{const index=positions.get(id);if(index===undefined)return false;focusedId=id;draw();const element=host.querySelector             ('[data-window-row="'+index+'"]');if(element)revealViewportTarget(element,{scope:host});if(focusTarget)element?.querySelector             ('button,[tabindex]')?.focus({preventScroll:true});return true;};
 const focus=(id       )=>reveal(id,true),remember=(event           )=>{const index=Number((event.target           )?.closest             ('[data-window-row]')?.dataset.windowRow);if(Number.isInteger(index)&&rows[index])focusedId=rowId(rows[index]);};
 const observer=new ResizeObserver(schedule);observer.observe(scrollRoot);host.addEventListener('focusin',remember);scrollRoot.addEventListener('scroll',schedule,{passive:true});win.addEventListener('scroll',schedule,true);win.addEventListener('resize',schedule);draw();
 return {focus,reveal,refresh:()=>{key='';draw();},dispose:()=>{disposed=true;measured.disconnect();observer.disconnect();host.removeEventListener('focusin',remember);scrollRoot.removeEventListener('scroll',schedule);win.removeEventListener('scroll',schedule,true);win.removeEventListener('resize',schedule);}};
}

/** Let existing domain markup retain its handlers while scheduling large rows
 * through the same complete logical window. No domain or selection store. */
export function createCollectionViewportPlan(){
 let jobs      =[],mounted      =[],retainedFocus                            =null;
 const dispose=()=>{mounted.forEach(item=>item.dispose());mounted=[];};
 const reset=()=>{retainedFocus=null;for(const item of mounted){const active=item.target.ownerDocument.activeElement;if(item.target.contains(active)){const index=Number(active?.closest?.('[data-window-row]')?.getAttribute('data-window-row'));const entry=item.entries[index];if(entry)retainedFocus={key:item.key,id:entry.id};}}dispose();jobs=[];};
 const rows=(key       ,values      ,rowId                                ,renderRow                               ,{virtualize=values.length>160}={})=>{
  if(!virtualize)return values.map(renderRow).join('');
  const slot=jobs.length;const entries=values.map((value,index)=>({value,index,id:rowId(value,index)}));
  if(new Set(entries.map(row=>row.id)).size!==entries.length)throw Error('COLLECTION_WINDOW_DUPLICATE_ROW_ID');
  jobs.push({slot,key,entries,renderRow});return `<div data-collection-window-slot="${slot}" aria-label="${key}"></div>`;
 };
 const mount=(root            ,{scrollRoot=root?.closest             ('.pbody')||root,rowHeight=40,onRender=(_root            )=>{},variable=false,keyboardRows=true}={})=>{
  if(!root)return;
  for(const job of jobs){const target=root.querySelector             ('[data-collection-window-slot="'+job.slot+'"]');if(!target)continue;
   const window=mountCollectionViewport({host:target,rows:job.entries,rowId:(entry    )=>entry.id,renderRow:(entry    )=>job.renderRow(entry.value,entry.index),scrollRoot,rowHeight,variable,onRender:()=>onRender(target)});
   const keydown=(event              )=>{const row=(event.target           )?.closest             ('[data-window-row]');if(!keyboardRows||!row||!target.contains(row)||!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;const index=Number(row.dataset.windowRow),next=event.key==='Home'?0:event.key==='End'?job.entries.length-1:event.key==='ArrowUp'?Math.max(0,index-1):Math.min(job.entries.length-1,index+1);event.preventDefault();window.focus(job.entries[next].id);};
   target.addEventListener('keydown',keydown);mounted.push({target,key:job.key,entries:job.entries,focus:window.focus,reveal:window.reveal,dispose:()=>{target.removeEventListener('keydown',keydown);window.dispose();}});if(retainedFocus?.key===job.key&&job.entries.some(entry=>entry.id===retainedFocus.id)){window.focus(retainedFocus.id);retainedFocus=null;}
  }
 };
 return {rows,reset,mount,dispose,focus:(id       )=>mounted.some(window=>window.focus(id)),reveal:(id       )=>mounted.some(window=>window.reveal(id))};
}
