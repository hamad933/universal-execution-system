/** One boot boundary for genuine destination hydration, including failed reads. */
import {CEP_PRODUCT_DESTINATION_REGISTRY} from './foundation/global/shell/cep-destinations.js';
const requested=new URL(location.href).searchParams.get('surface')||'library';
const destination=CEP_PRODUCT_DESTINATION_REGISTRY.get(requested);
const locale=document.documentElement.lang==='ar'?'ar':'en';
const label=destination?.labels[locale]||'CEP';
// Pending chrome describes the requested route. A full document navigation
// must never present the static scaffold as an intermediate Today visit.
const shell=document.querySelector('.foundation-shell');
shell?.querySelectorAll('[aria-current]').forEach(node=>node.removeAttribute('aria-current'));
for(const area of CEP_PRODUCT_DESTINATION_REGISTRY.globalAreas()){
  const item=shell?.querySelector                   (`[data-shell-area="${area.id}"]`);
  if(!item)continue;
  const url=new URL(location.href);
  for(const key of [...url.searchParams.keys()])if(!['surface','locale','persistencePort'].includes(key))url.searchParams.delete(key);
  url.searchParams.set('surface',area.defaultSurfaceId);
  item.href=url.href;item.dataset.shellDestination=area.defaultSurfaceId;
  if(area.id===destination?.area)item.setAttribute('aria-current','true');
}
const context=shell?.querySelector('.global-shell-context-title');
if(context){context.querySelector('bdi').textContent=destination?.area||'';context.querySelector('strong').textContent=label;context.querySelector('small').textContent=destination?.description[locale]||'';}
const local=shell?.querySelector('.global-shell-area-nav');
if(local){local.replaceChildren();for(const item of CEP_PRODUCT_DESTINATION_REGISTRY.surfacesInArea(destination?.area||'W02').filter(item=>item.id!=='shell')){const link=document.createElement('a'),url=new URL(location.href);if(item.id!==requested)for(const key of [...url.searchParams.keys()])if(!['surface','locale','persistencePort'].includes(key))url.searchParams.delete(key);url.searchParams.set('surface',item.id);link.className='global-shell-context-link';link.href=url.href;link.dataset.shellDestination=item.id;if(item.id===requested)link.setAttribute('aria-current','page');link.textContent=item.labels[locale];local.append(link);}}
const trace      =[];
(window       ).CEPRouteTrace=trace;
const record=(phase       ,extra={})=>trace.push({phase,time:performance.now(),url:location.href,requested,...extra});
const pending=document.createElement('section');pending.id='routePending';pending.setAttribute('role','status');pending.setAttribute('aria-live','polite');
const title=document.createElement('h1');title.textContent=label;
const message=document.createElement('p');message.textContent=document.documentElement.lang==='ar'?'جارٍ فتح مساحة العمل وقراءة المصدر…':'Opening workspace and reading its source…';
pending.append(title,message);
for(let i=0;i<3;i++){const line=document.createElement('div');line.className='route-pending-line';line.setAttribute('aria-hidden','true');pending.append(line);}
document.querySelector('#centerPane')?.append(pending);record('PENDING');
try{
  await import('./main.js');
  const foundation=(window       ).CEPFoundation,requestedDocument=new URL(location.href).searchParams.get('sourceDocumentId'),documentId=foundation?.structured?.identity?.().id;
  const sourceReady=!['library','learn'].includes(requested)||foundation?.persistence?.bootstrap?.ok===true&&(!requestedDocument||requestedDocument===documentId);
  document.body.dataset.cepSourceState=sourceReady?'ready':'unavailable';
  pending.remove();record(sourceReady?'READY':'SOURCE_UNAVAILABLE',{surface:foundation?.consumer,documentId,requestedDocument,sourceReady});
}catch(error){
  record('ERROR',{reason:String(error.message||error)});
  const center=document.querySelector('#centerPane');center?.replaceChildren(pending);pending.hidden=false;
  message.textContent=document.documentElement.lang==='ar'?'تعذر فتح مساحة العمل. بقي المصدر محفوظًا.':'The workspace could not be opened. Its source remains preserved.';
  const detail=document.createElement('p');detail.textContent=String(error.message||error);const retry=document.createElement('button');retry.className='btn';retry.textContent=document.documentElement.lang==='ar'?'إعادة المحاولة':'Retry';retry.onclick=()=>location.reload();pending.replaceChildren(title,message,detail,retry);
  document.body.dataset.cepHydrated='error';
}
export {};
