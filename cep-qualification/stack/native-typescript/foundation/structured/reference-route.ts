import {inlinePoint} from './inline-position.js';
import {libraryCatalogMember} from '../../adapters/library-working-source.js';
import {projectReferenceReturnControls} from '../global/top-region.js';
import {createLocalPersistenceClient} from '../../adapters/persistence/local-persistence-client.js';
import {STRUCTURED_TREE_KERNEL} from '../structured.js';
import {revealStructuredTablePath,resolveStructuredTablePath} from './table-row-window.js';
import {structuredLocalAnchorId,structuredQualifiedReference} from './sanitization-policy.js';
/** Cross-surface extension of the existing Library reference-return service. */
const key='cep.reference.origin.',ttl=30*60*1000;
const foundation=()=> (window as any).CEPFoundation;
const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
const validatedOrigins=new Set<string>();let lastEditing:any=null;
let revealReferenceToggle:((root:HTMLElement,block:any)=>boolean)|null=null;
function storedOrigin(token:string){
 try{const origin=JSON.parse(sessionStorage.getItem(key+token)||'null');if(!origin||origin.version!==2||!Number.isFinite(origin.createdAt)||Date.now()-origin.createdAt>ttl||Date.now()<origin.createdAt||new URL(origin.url).origin!==location.origin||!['library','learn'].includes(origin.surface)||!origin.documentId)return null;return {...origin,token};}catch{return null;}
}
export function readExternalReferenceOrigin(){
 const token=new URL(location.href).searchParams.get('referenceOrigin');if(!token)return null;
 const origin=storedOrigin(token),url=new URL(location.href);if(!origin||!validatedOrigins.has(token)||url.searchParams.get('sourceDocumentId')!==origin.target?.documentId||url.searchParams.get('surface')!==origin.target?.surface)return null;return origin;
}
async function verifiedDocument(documentId:string,surface:string){
 const client=createLocalPersistenceClient(),read=await client.readDocument(documentId);
 if(!read?.ok||read.document?.id!==documentId)throw Error(read?.code||'REFERENCE_SOURCE_UNAVAILABLE');
 const catalog=await client.listDocuments();if(!catalog.ok||!catalog.documents?.some(row=>row.document_id===documentId&&(surface==='library'?libraryCatalogMember(row):row.source_kind===surface)))throw Error('REFERENCE_SOURCE_KIND_OR_PERMISSION_INVALID');
 return read;
}
async function verifiedOriginDocument(origin:any){
 const read=await verifiedDocument(origin.documentId,origin.surface);
 if(origin.revision&&read.revisionId!==origin.revision)throw Error('REFERENCE_SOURCE_REVISION_CHANGED');
 if(origin.blockId&&!STRUCTURED_TREE_KERNEL.findRef(read.document.blocks,origin.blockId))throw Error('REFERENCE_SOURCE_BLOCK_UNAVAILABLE');
 return read;
}
export function returnExternalReference(){
 const origin=readExternalReferenceOrigin();if(!origin)return false;
 void (async()=>{try{
  await verifiedOriginDocument(origin);
  const depart=()=>{const url=new URL(origin.url);url.searchParams.set('restoreReference',origin.token);location.assign(url.href);};
  const f=foundation();if(f?.api.resolveUnsavedDeparture)await f.api.resolveUnsavedDeparture(depart);else depart();
 }catch(error){foundation()?.workspace.status(String(error.message||error),'error');}})();return true;
}
export async function navigateStructuredReference(href:string){
 try{
  const destination=new URL(href,location.origin);if(destination.origin!==location.origin)throw Error('REFERENCE_DESTINATION_ORIGIN_INVALID');
  const surface=destination.searchParams.get('surface'),documentId=destination.searchParams.get('sourceDocumentId');
  if(!['library','learn'].includes(surface)||!documentId)throw Error('REFERENCE_DESTINATION_ID_REQUIRED');
  // Capture the gesture before provider verification can yield to an editor
  // update or a focus change. Bind the stored revision after the dirty guard.
  const f=foundation(),active=document.activeElement as HTMLElement,documentIdAtClick=f?.structured?.identity?.().id;
  const selection=f?.structured?.selectedFragmentIdentity?.();
  const domRange=f?.structured?.selectionDescriptorFromDOM?.(getSelection(),{surfaceRoot:document.querySelector('#blockList'),includeCollapsed:true});
  const range=domRange??(lastEditing?.documentId===documentIdAtClick?lastEditing?.range:null);
  const presentation={url:location.href,surface:f?.consumer,documentId:documentIdAtClick,blockId:range?.blockId||selection?.focusBlockId||active?.closest('[data-block-id]')?.getAttribute('data-block-id'),selection,range,mode:f?.api.state?.surface?.mode,scrolls:['#docScroll','#leftPane .pbody','#centerPane .pbody','#rightPane .pbody','.inspector-scroll'].map(selector=>({selector,top:document.querySelector(selector)?.scrollTop||0})),focusId:active?.id||null,expanded:[...(f?.organizationTree?.expanded||[])],treeSelection:[...(f?.organizationTree?.selected||[])],centerClosedGroups:f?.preferences?.values().centerClosedGroups,panes:{left:f?.api.effectivePaneState?.('left'),right:f?.api.effectivePaneState?.('right')},leftDetails:[...document.querySelectorAll<HTMLDetailsElement>('#leftPane details')].map((node,index)=>({index,open:node.open})),contextInspector:f?.wave3Assembly?.contextInspector?.snapshot?.()};
  await verifiedDocument(documentId,surface);
  const depart=()=>{
   if(!documentIdAtClick||foundation()?.structured?.identity?.().id!==documentIdAtClick||location.href!==presentation.url)throw Error('REFERENCE_ORIGIN_CHANGED');
   const token=crypto.randomUUID();
   const origin={version:2,createdAt:Date.now(),...presentation,revision:foundation().structured.committedRevision,target:{surface,documentId}};
   sessionStorage.setItem(key+token,JSON.stringify(origin));destination.searchParams.set('referenceOrigin',token);location.assign(destination.href);
  };
  if(f?.api.resolveUnsavedDeparture)await f.api.resolveUnsavedDeparture(depart);else depart();
 }catch(error){foundation()?.workspace.status(String(error.message||error),'error');return {ok:false,code:String(error.message||error)};}
}
function restoreDOMRange(origin:any,f:any){
 if(!origin.blockId)return !origin.range;
 const root=document.querySelector('#blockList');
 if(root)revealStructuredTablePath(root,f.structured.structurePath(origin.blockId,f.structured.transactionOwner.readonlySnapshot().blocks),
   revealReferenceToggle?block=>revealReferenceToggle(root as HTMLElement,block):undefined);
 const block=root?.querySelector<HTMLElement>('[data-block-id="'+CSS.escape(origin.blockId)+'"]');
 if(!origin.range)return !!block;
 const editable=block?.querySelector<HTMLElement>('[data-editable-block],[data-structured-editable]');
 if(!editable||editable.closest('[data-block-id]')!==block)return false;
 editable.focus({preventScroll:true});
 const anchor=inlinePoint(editable,origin.range.anchorOffset??origin.range.start??0);
 const focus=inlinePoint(editable,origin.range.focusOffset??origin.range.end??origin.range.start??0);
 getSelection().setBaseAndExtent(anchor.node,anchor.offset,focus.node,focus.offset);return true;
}
function restorePresentation(origin:any,f:any){
 if(typeof origin.centerClosedGroups==='string'&&f.preferences?.values().centerClosedGroups!==origin.centerClosedGroups){f.preferences.set('centerClosedGroups',origin.centerClosedGroups,'surface:'+origin.surface);f.api.renderSurface?.('main');}
 for(const side of ['left','right']){const state=origin.panes?.[side];if(state==='open'){if(f.api.revealPane)f.api.revealPane(side);else f.api.setPaneState?.(side,'open');}else if(state==='collapsed'){if(f.api.collapsePane)f.api.collapsePane(side);else f.api.setPaneState?.(side,'collapsed');}}
 const details=[...document.querySelectorAll<HTMLDetailsElement>('#leftPane details')];for(const item of origin.leftDetails||[])if(details[item.index])details[item.index].open=item.open;
 const inspector=f.wave3Assembly?.contextInspector,saved=origin.contextInspector;
 if(saved?.activeProviderId){
  if(saved.activeProviderId==='organization-'+origin.surface&&f.organizationTree?.selected.size)f.organizationTree.projectContext();
  const result=inspector?.activate?.(saved.activeProviderId);if(result?.ok){if(saved.activeLensId)inspector.hostAction('inspector.lens',{id:saved.activeLensId},{});if(saved.activeTabId)inspector.hostAction('inspector.tab',{id:saved.activeTabId},{});inspector.setPinned(saved.pinned===true);}
 }
}
async function restoreOrigin(token:string){
 const origin=storedOrigin(token);if(!origin)throw Error('REFERENCE_ORIGIN_EXPIRED_OR_CONSUMED');
 const url=new URL(location.href);if(url.searchParams.get('sourceDocumentId')!==origin.documentId||url.searchParams.get('surface')!==origin.surface){url.searchParams.delete('restoreReference');history.replaceState(history.state,'',url.href);throw Error('REFERENCE_RESTORE_IDENTITY_MISMATCH');}
 const routeIdentity=()=>{const current=new URL(location.href);return current.searchParams.get('restoreReference')===token&&current.searchParams.get('surface')===origin.surface&&current.searchParams.get('sourceDocumentId')===origin.documentId;};
 await verifiedOriginDocument(origin);const deadline=performance.now()+30000;
 while(performance.now()<deadline){if(!routeIdentity())return;const f=foundation();if(document.body.dataset.cepHydrated==='true'&&f?.structured?.identity?.().id===origin.documentId&&(!origin.blockId||f.structured.findBlockRef(origin.blockId))){
  if(origin.mode&&origin.mode!==f.api.state.surface.mode&&f.api.setMode)f.api.setMode(origin.mode);
  const tree=f.organizationTree;if(tree){tree.expanded=new Set(origin.expanded||[]);tree.selected=new Set((origin.treeSelection||[]).filter(id=>tree.nodes.some(n=>n.id===id)));tree.render();}
  restorePresentation(origin,f);
  if(origin.range)f.structured.selectInlineRange(origin.range);else if(origin.selection?.blockIds?.length)f.structured.selectBlocks(origin.selection.blockIds);else if(origin.blockId)f.structured.selectBlocks([origin.blockId]);
  await frame();await frame();if(!routeIdentity())return;
  // Hydrated hosts still project their deferred sections and pane preferences.
  // Restore against the settled layout and retain the receipt until it sticks.
  let stable=0,previous='',settled=false;const settleDeadline=performance.now()+4000;
  while(performance.now()<settleDeadline){if(!routeIdentity())return;
   const rows=(origin.scrolls||[]).map(item=>({item,node:document.querySelector(item.selector)})).filter(row=>row.node);
   for(const {item,node} of rows)node.scrollTop=item.top;
   await new Promise(resolve=>setTimeout(resolve,60));
   const signature=JSON.stringify(rows.map(({node})=>[node.clientHeight,node.scrollHeight]));
   const retained=rows.every(({item,node})=>Math.abs(node.scrollTop-Math.min(item.top,Math.max(0,node.scrollHeight-node.clientHeight)))<2);
   stable=retained&&signature===previous?stable+1:0;previous=signature;
   if(stable>=8){settled=true;break;}
  }
  if(!settled)throw Error('REFERENCE_LAYOUT_RESTORE_NOT_SETTLED');
  if(!routeIdentity())return;
  // Project selection onto the final editable after delayed pane and editor renders.
  if(!restoreDOMRange(origin,f))throw Error('REFERENCE_BLOCK_RESTORE_UNAVAILABLE');
  if(!origin.blockId&&origin.focusId)document.getElementById(origin.focusId)?.focus({preventScroll:true});
  sessionStorage.removeItem(key+token);url.searchParams.delete('restoreReference');history.replaceState(history.state,'',url.href);document.dispatchEvent(new CustomEvent('cep-reference-restored',{detail:{documentId:origin.documentId,blockId:origin.blockId,token}}));return;
 }await new Promise(resolve=>setTimeout(resolve,60));}throw Error('REFERENCE_RESTORE_CONTENT_TIMEOUT');
}
async function openBlockReference(){
 const url=new URL(location.href),digitalId=url.hash.startsWith('#block-')?url.hash.slice(7):'';
 if(!digitalId||url.searchParams.has('restoreReference'))return;
 const blockId=decodeURIComponent(digitalId),source=url.searchParams.get('sourceDocumentId');
 if(!source)return;
 const deadline=performance.now()+12000;
 while(performance.now()<deadline){
  if(location.href!==url.href)return;
  const f=foundation(),root=document.querySelector('#blockList');
  if(root&&document.body.dataset.cepHydrated==='true'&&f?.structured?.identity?.().id===source){
   if(f.consumer==='learn'){
    const toggle=document.querySelector<HTMLButtonElement>('#learn-content-toggle[aria-expanded="false"]');
    if(toggle){toggle.click();await frame();if(location.href!==url.href||f.structured.identity().id!==source)return;}
   }
   const path=STRUCTURED_TREE_KERNEL.pathFor(f.structured.transactionOwner.readonlySnapshot().blocks,blockId);
   if(!path.length){
    const surface=url.searchParams.get('surface');
    if(!['library','learn'].includes(surface))throw Error('REFERENCE_SOURCE_BLOCK_UNAVAILABLE');
    const resolved=await createLocalPersistenceClient().request('GET','/v1/persistence/reference-target?'+new URLSearchParams({documentId:source,surface,blockId}));
    if(location.href!==url.href)return;
    if(!resolved?.ok||resolved.blockId!==blockId||!resolved.documentId||resolved.documentId===source||!['library','learn'].includes(resolved.surface))throw Error(resolved?.code||'REFERENCE_SOURCE_BLOCK_UNAVAILABLE');
    await verifiedDocument(resolved.documentId,resolved.surface);
    if(location.href!==url.href)return;
    const token=url.searchParams.get('referenceOrigin'),origin=token&&storedOrigin(token);
    if(origin?.target?.documentId===source&&origin.target.surface===surface)sessionStorage.setItem(key+token,JSON.stringify({...origin,target:{surface:resolved.surface,documentId:resolved.documentId}}));
    url.searchParams.set('surface',resolved.surface);url.searchParams.set('sourceDocumentId',resolved.documentId);
    location.replace(url.href);return;
   }
   const selector='[data-block-id="'+CSS.escape(blockId)+'"]';
   const mounted=root.querySelector<HTMLElement>(selector);
   const resolved=mounted&&!mounted.closest('[hidden],[inert]')?null:resolveStructuredTablePath(root,path,
     revealReferenceToggle?block=>revealReferenceToggle(root as HTMLElement,block):undefined);
   const target=resolved&&'target' in resolved?resolved.target as HTMLElement:resolved?null:mounted;
   if(!target)throw Error('REFERENCE_BLOCK_NOT_VISIBLE');
   const addressedCell=path.at(-1)?.cell?path.at(-1):path.at(-2)?.cell?path.at(-2):null;
   if(addressedCell&&target.matches('td,th'))root.dispatchEvent(new CustomEvent('structured-select-cell-scope',{
    detail:{tableId:target.closest<HTMLElement>('[data-structured-table]')?.dataset.structuredTable,cellId:addressedCell.id}
   }));
   else f.structured.selectBlocks([blockId]);
   const current=target.isConnected?target:root.querySelector<HTMLElement>(selector);
   if(!current)throw Error('REFERENCE_BLOCK_NOT_VISIBLE');
   const own=(name:string)=>[...current.querySelectorAll<HTMLElement>(name)].find(element=>element.closest('[data-block-id]')===current);
   const focus=own('[data-editable-block]')||own('.structured-image img')||own('[data-block-handle]:not(:disabled)')||current;
   if(focus.tabIndex<0&&!focus.hasAttribute('tabindex'))focus.tabIndex=-1;
   current.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
   focus.focus({preventScroll:true});
   return;
  }
  await new Promise(resolve=>setTimeout(resolve,60));
 }
 throw Error('REFERENCE_DOCUMENT_NOT_READY');
}
export function mountStructuredReferenceRoutes({revealToggle=null}:{revealToggle?:(root:HTMLElement,block:any)=>boolean}={}){
 revealReferenceToggle=revealToggle;
 let queued=false;const projected=new WeakMap<HTMLElement,string>();
 const project=()=>{
  queued=false;const f=foundation();if(!['learn','library'].includes(f?.consumer))return;
  if(['learn','library'].includes(f.consumer)){
   const carrier=document.querySelector('#rightPane .pbody');if(carrier&&!carrier.querySelector(':scope > .context-return-row')){
    const existing=carrier.querySelector<HTMLElement>('.context-return-row'),row=existing||document.createElement('div');row.className='context-return-row';row.dataset.referenceReturnRow='true';
    if(!existing){row.innerHTML='<button type="button" class="btn" data-reference-return-control="external-right" disabled aria-disabled="true"><span aria-hidden="true">↩</span><span data-ref-return-label></span></button>';row.querySelector<HTMLButtonElement>('button').onclick=event=>{event.preventDefault();event.stopPropagation();returnExternalReference();};}
    carrier.prepend(row);
   }
   carrier?.querySelectorAll('.context-return-row').forEach(row=>{if(row.parentElement!==carrier)row.remove();});
   const button=carrier?.querySelector<HTMLButtonElement>(':scope > .context-return-row [data-reference-return-control]');
   if(button&&!button.dataset.externalReturnBound){button.dataset.externalReturnBound='true';button.addEventListener('click',event=>{if(!readExternalReferenceOrigin())return;event.preventDefault();event.stopImmediatePropagation();returnExternalReference();},true);}
  }
  const origin=readExternalReferenceOrigin(),signature=JSON.stringify([origin?.token,origin?.documentId,document.documentElement.lang]),controls=[...document.querySelectorAll<HTMLButtonElement>('[data-reference-return-control]')].filter(button=>projected.get(button)!==signature);if(origin||f.consumer==='learn'){for(const button of controls)projected.set(button,signature);projectReferenceReturnControls(controls,{active:!!origin,targetLabel:origin?.documentId});}
 };
 const observer=new MutationObserver(()=>{if(!queued){queued=true;queueMicrotask(project);}}),pane=document.querySelector('#rightPane .pbody');if(pane)observer.observe(pane,{childList:true,subtree:true});
 document.addEventListener('selectionchange',()=>{const f=foundation(),root=document.querySelector('#blockList'),selection=getSelection();if(!root?.contains(selection?.anchorNode))return;const range=f?.structured?.selectionDescriptorFromDOM?.(selection,{surfaceRoot:root,includeCollapsed:true});if(range)lastEditing={documentId:f.structured.identity().id,range};});
 document.addEventListener('click',event=>{
  if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const link=(event.target as Element)?.closest<HTMLAnchorElement>('a[data-learn-reference],#blockList a[href]');
  if(!link)return;
  if(link.matches('[data-learn-reference]')){
    event.preventDefault();
    if(link.getAttribute('aria-disabled')==='true'){foundation()?.workspace.status(link.title||'REFERENCE_TARGET_UNAVAILABLE','error');return;}
    void navigateStructuredReference(link.href);return;
  }
  const href=link.getAttribute('href');
  if(structuredQualifiedReference(href)){
    const route=new URL(link.href);
    if(route.origin!==location.origin)return;
    event.preventDefault();void navigateStructuredReference(route.href);return;
  }
  const blockId=structuredLocalAnchorId(href),f=foundation();
  if(!blockId||!['library','learn'].includes(f?.consumer)||!f.structured?.identity().id)return;
  const route=new URL(location.href);
  route.searchParams.set('surface',f.consumer);route.searchParams.set('sourceDocumentId',f.structured.identity().id);
  route.hash='block-'+encodeURIComponent(blockId);
  event.preventDefault();void navigateStructuredReference(route.href);
 });
 project();const token=new URL(location.href).searchParams.get('restoreReference');if(token)void restoreOrigin(token).catch(error=>foundation()?.workspace.status(String(error.message||error),'error'));
 const blockLink=()=>void openBlockReference().catch(error=>foundation()?.workspace.status(String(error.message||error),'error'));
 window.addEventListener('hashchange',blockLink);blockLink();
 const incoming=new URL(location.href).searchParams.get('referenceOrigin'),origin=incoming&&storedOrigin(incoming);if(origin)void Promise.all([verifiedOriginDocument(origin),verifiedDocument(origin.target?.documentId,origin.target?.surface)]).then(()=>{validatedOrigins.add(incoming);project();}).catch(error=>{foundation()?.workspace.status(String(error.message||error),'error');project();});
 window.addEventListener('pagehide',()=>{observer.disconnect();window.removeEventListener('hashchange',blockLink);},{once:true});
}
