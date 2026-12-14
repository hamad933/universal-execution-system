import {W03ScenarioDomain} from '../../adapters/scenarios/domain.js';
import {productText as T} from '../../foundation/global/preferences/language-policy.js';
import {esc} from '../../foundation/workspace.js';
import {mountContextualCompletion} from '../../foundation/global/contextual-completion.js';

const catalogs=new WeakMap<object,{rows:any[];illustrative:number;loading:boolean;error:string|null;root?:HTMLElement;update?:()=>void;dispose?:()=>void}>();
/** A view of existing provider state identities, never a second scenario registry. */
export function mountScenarioCatalog(root:HTMLElement,domain:any,refresh:()=>void){
 if(!root||!domain.persistence)return;
 let catalog=catalogs.get(domain);
 if(!catalog){catalog={rows:[],illustrative:0,loading:true,error:null};catalogs.set(domain,catalog);const current=catalog;
  void domain.persistence.client.request('GET','/v1/domain-state/list?domain=scenarios&slotKind=COMMITTED').then(async receipt=>{
   if(receipt?.ok!==true)throw Error('SCENARIO_CATALOG_UNAVAILABLE');
   const illustrative=row=>row.editability==='ILLUSTRATIVE_ONLY'||(!row.object_id&&/^cep-demo-v1-scenarios-\d+$/.test(row.state_id));
   current.illustrative=receipt.rows.filter(illustrative).length;
   const rows=receipt.rows.filter(row=>!illustrative(row)).map(row=>({stateId:row.state_id,id:row.object_id||row.state_id,title:row.title||row.object_id||row.state_id,revision:row.revision}));
   current.rows=rows.filter(Boolean);current.loading=false;current.update?.();
  }).catch(error=>{current.error=String(error.message);current.loading=false;current.update?.();});
 }
 if(catalog.root===root&&root.querySelector('[data-scenario-catalog]')){catalog.update?.();return;}
 catalog.dispose?.();catalog.root=root;root.querySelector('[data-scenario-catalog]')?.remove();
 const section=root.ownerDocument.createElement('section');section.dataset.scenarioCatalog='true';section.style.cssText='display:grid;gap:8px;padding:10px;border-bottom:1px solid var(--line)';
 section.innerHTML=`<label>${esc(T('السيناريوهات المخزنة','Stored scenarios'))}<input type="search" data-scenario-open dir="auto" autocomplete="off" style="width:100%;min-width:0" placeholder="${esc(catalog.loading?T('جارٍ التحميل…','Loading…'):T('ابحث باسم السيناريو','Search by scenario name'))}"></label><details><summary>${esc(T('سيناريو جديد','New scenario'))}</summary><form data-scenario-create><input name="title" required dir="auto" aria-label="${esc(T('العنوان','Title'))}" placeholder="${esc(T('العنوان','Title'))}" style="width:100%;box-sizing:border-box"><button type="submit" class="btn">${esc(T('إنشاء مسودة','Create draft'))}</button></form></details><output role="status">${esc(catalog.error||(catalog.illustrative?T('بعض الأمثلة التوضيحية متاحة للقراءة فقط.','Illustrative examples are read-only.'):''))}</output>`;
 root.prepend(section);
 const navigate=stateId=>{const target=new URL(location.href);target.searchParams.set('surface','scenarios');target.searchParams.set('scenarioStateId',stateId);location.assign(target.href);};
 const foundation=()=>(globalThis as any).CEPFoundation;
 const search=section.querySelector<HTMLInputElement>('[data-scenario-open]');
 const completion=mountContextualCompletion(search,{inline:true,tabCycle:true,completeUnique:true,
  candidates:query=>{
   const q=query.trim().toLocaleLowerCase();
   return catalog.rows.filter(row=>[row.title,row.id,row.stateId].some(value=>String(value).toLocaleLowerCase().includes(q))).slice(0,80)
    .map(row=>({id:row.stateId,label:row.title,detail:row.id,record:row}));
  },
  select:choice=>{
   if(section.isConnected&&catalog.rows.some(row=>row.stateId===choice.id&&row.revision===choice.record.revision)){
    return foundation()?.api.resolveUnsavedDeparture(()=>navigate(choice.id));
   }
  }
 });
 catalog.dispose=completion.dispose;
 catalog.update=()=>{
  if(!section.isConnected)return;
  search.placeholder=catalog.loading?T('جارٍ التحميل…','Loading…'):T('ابحث باسم السيناريو','Search by scenario name');
  section.querySelector('output').textContent=catalog.error||(catalog.illustrative?T('بعض الأمثلة التوضيحية متاحة للقراءة فقط.','Illustrative examples are read-only.'):'');
  if(section.ownerDocument.activeElement===search)completion.refresh();
 };
 section.querySelector<HTMLFormElement>('form').onsubmit=event=>{event.preventDefault();const form=event.currentTarget as HTMLFormElement,title=String(new FormData(form).get('title')||'').trim();if(!title)return;
  void foundation()?.api.resolveUnsavedDeparture(async()=>{
   const button=form.querySelector('button');button.disabled=true;
   try{const id='scenario-'+crypto.randomUUID(),draft=new W03ScenarioDomain({definition:{id,revision:'local-r1',title,phases:[],roles:[],environment:{capabilities:[]},rules:[],observability:[],completion:[],references:[]},persistence:domain.persistence});await domain.persistence.read(id);const receipt=await domain.persistence.save(id,draft.workingState());if(receipt?.ok!==true||receipt.persisted!==true||receipt.readback!==true)throw Error('SCENARIO_CREATE_READBACK_REQUIRED');navigate(id);}
   catch(error){section.querySelector('output').textContent=String(error.message);button.disabled=false;}
  });
 };
}
