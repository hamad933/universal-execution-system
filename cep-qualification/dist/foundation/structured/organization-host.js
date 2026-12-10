import {OrganizationTree} from './organization-tree.js';
import {UserOrganizationAdapter,NotesOrganizationAdapter} from '../../adapters/organization-structure.js';
import {productText as T} from '../global/preferences/language-policy.js';

/** Surface composition only; the shared presenter never chooses a domain's hierarchy. */
export async function mountOrganizationStructure(foundation    ){
 const notes=new URLSearchParams(location.search).get('utility')==='notes';
 const surface=notes?'notes':foundation.consumer;if(!['notes','library','learn'].includes(surface))return null;
 const adapter=notes?new NotesOrganizationAdapter(foundation):new UserOrganizationAdapter(foundation,surface),tree=new OrganizationTree(foundation,adapter);
 foundation.organizationTree=tree;
 let queued=false,refreshQueued    ;
 const attach=()=>{
  queued=false;
  const pane=document.querySelector             ('#leftPane .pbody');if(!pane)return;
  const nav=notes?pane.querySelector             ('[data-notes-projection="LEFT"]'):null;
  if(notes&&!nav)return;
  let host            =nav||pane;
  if(tree.root?.isConnected&&host.contains(tree.root))return;
  if(surface==='library'){
   foundation.workspace.releaseRegion('LEFT');
   const catalog=pane.querySelector             ('.structurewrap .tree-scroll');if(!catalog)return;
   const shell=catalog.closest             ('.structurewrap');shell.dataset.structureComposition='library';
   const old=pane.querySelector             ('#structureTree');
   // The persisted catalog is projected by the same adapter as collections.
   // Keep the existing search/filter controls and every other LEFT section.
   if(old&&!old.closest('[data-structure-pane]'))old.remove();
   pane.querySelector('[data-library-pane-projections]')?.remove();
   let group=catalog.querySelector             ('[data-library-organization]');
   if(!group){group=document.createElement('details');(group                      ).open=true;group.dataset.libraryOrganization='true';group.innerHTML=`<summary>${T('المستندات والمجموعات','Documents & collections')}</summary>`;catalog.append(group);}
   shell.querySelector             ('.library-search')?.removeAttribute('hidden');
   host=group;host.dataset.organizationSection='library';shell.dataset.libraryProjection='unified';
   const corpus=catalog.querySelector             ('.lib-corpus');if(corpus){corpus.setAttribute('aria-label',T('إجمالي فهرس المكتبة، مستقل عن المرشحات','Whole Library catalog, independent of filters'));shell.querySelector('.library-footer')?.append(corpus);}
  }else if(surface==='learn'){
   const rail=pane.querySelector             ('[data-learn="rail"]');if(!rail)return;
   let section=rail.querySelector             ('[data-learn-left-group="curriculum"]');
   if(!section){section=document.createElement('details');(section                      ).open=true;section.dataset.learnLeftGroup='curriculum';section.innerHTML=`<summary>${T('تنظيم التعلّم','Learning organization')}</summary>`;rail.prepend(section);}
   host=section;rail.dataset.structureComposition='learn';rail.prepend(section);
  }
  if(notes){
   tree.sectionTrees.clear();nav.dataset.structureComposition='notes';
   const views=nav.querySelector             ('.notes-nav-views');if(views){views.setAttribute('aria-label',T('منظورات الملاحظات','Note views'));views.classList.add('structure-quick-views');}
   for(const key of ['collections','smart','tags']){const section=nav.querySelector             ('[data-notes-nav-section="'+key+'"]');if(section)nav.append(section);}
   const archive=nav.querySelector             ('[data-notes-action="organization-archive"]');if(archive)nav.append(archive);
   nav.querySelector('[data-notes-nav-section="collections"] [data-notes-action="collection"]')?.remove();
   for(const [section,kind] of [['tags','tags'],['smart','views']]){
    const group=nav.querySelector             (`[data-notes-nav-section="${section}"]`);if(!group)continue;
    group.querySelectorAll(':scope > .notes-nav-item').forEach(node=>node.remove());
    const slot=document.createElement('div');slot.dataset.organizationAuxTree=kind;slot.className='organization-pane';slot.setAttribute('role','tree');slot.setAttribute('aria-multiselectable','true');slot.setAttribute('aria-label',group.querySelector('summary')?.textContent||kind);group.querySelector('summary')?.after(slot);tree.sectionTrees.set(kind,slot);
   }
   const collections=nav.querySelector             ('[data-notes-nav-section="collections"]');if(!collections)return;
   collections.querySelectorAll(':scope > .notes-nav-item').forEach(node=>node.remove());host=collections;
  }
  tree.mount(host);if(surface==='library')tree.tree.id='structureTree';pane.dataset.structurePaneComposition=surface;pane.closest('#leftPane')?.querySelector('.phead > .badge')?.remove();
  if(!tree.hasSavedView)tree.expanded.add(surface==='notes'?'collections':'unplaced');tree.refresh();
 };
 const observer=new MutationObserver(()=>{if(queued)return;queued=true;queueMicrotask(attach);});observer.observe(document.querySelector('#leftPane'),{subtree:true,childList:true});
 const refresh=()=>{clearTimeout(refreshQueued);refreshQueued=setTimeout(()=>tree.refresh(),180);};
 document.addEventListener('cep-note-change',refresh);
 const queryChanged=()=>{tree.cancelDrag();tree.selected.clear();tree.nodes=[];tree.queryLoading=true;tree.root?.setAttribute('aria-busy','true');tree.tree?.replaceChildren();tree.renderSelection();tree.projectContext();const status=tree.root?.querySelector('[data-organization-status]');if(status)status.textContent=T('جارٍ تحديث البنية المطابقة…','Updating matching structure…');void tree.refresh();};
 if(notes)document.addEventListener('cep-notes-query-change',queryChanged);
 document.addEventListener('pointerdown',event=>{
  const target=event.target               ;if(!tree.selected.size||!target.closest?.('#blockList,#bannerTitle,#documentTitle,.stickynote,[data-notes-row]'))return;
  tree.selected.clear();tree.render();tree.projectContext();
  const wave=foundation.wave3Assembly,providerId=wave?.contextInspector?.providerIds().find((id       )=>id.startsWith(surface)&&!id.startsWith('organization-'));
  foundation.workspace.releaseRegion('RIGHT');
  if(providerId){wave.contextInspector.activate(providerId,{});if(wave.contextPresentationMode==='donor-native')foundation.api.renderInspector?.();else{if(!wave.contextContainer?.isConnected)foundation.workspace.region('RIGHT',{node:wave.contextContainer});wave.contextInspector.open(providerId,{},{});wave.renderContext();}}
 },true);
 const previousPreferences=foundation.workspace.onPreferences;foundation.workspace.onPreferences=(preferences    )=>{previousPreferences?.(preferences);tree.render();refresh();};
 document.addEventListener('focusout',event=>{if((event.target               )?.matches('#bannerTitle,#documentTitle,[data-top-title],.doctitle,[data-document-title]'))refresh();});
 document.addEventListener('click',event=>{if((event.target               )?.closest('[data-action="save"],[data-foundation-command="document.commit"]'))refresh();});
 const saveStatus=document.querySelector('#saveStatus'),saveObserver=new MutationObserver(()=>{if(['saved','persisted','clean'].includes((saveStatus               )?.dataset.state))refresh();});
 if(saveStatus)saveObserver.observe(saveStatus,{attributes:true,attributeFilter:['data-state'],childList:true,subtree:true});
 attach();await tree.refresh();
 return {tree,adapter,dispose:()=>{observer.disconnect();saveObserver.disconnect();clearTimeout(refreshQueued);document.removeEventListener('cep-note-change',refresh);document.removeEventListener('cep-notes-query-change',queryChanged);}};
}
