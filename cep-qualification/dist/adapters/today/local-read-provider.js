import {createLocalPersistenceClient} from '../persistence/local-persistence-client.js';
import {TodayProjectionDomainAdapter} from './domain.js';
export async function createPersistedTodayProviders(client=createLocalPersistenceClient()){
 const ids=['today.local-recent-context','today.local-learning-progress'];
 const cache=new Map            (),validator    =new TodayProjectionDomainAdapter();let inFlight                   =null,generation=0;
 const refresh=()              =>{
  if(inFlight)return inFlight;const epoch=++generation;
  inFlight=(async()=>{
   try{
    const receipt=await client.request('GET','/v1/today/projection');
    if(receipt?.ok!==true||!Array.isArray(receipt.providers)||receipt.providers.length!==ids.length)throw Error(receipt?.code||'TODAY_FULL_SNAPSHOT_REQUIRED');
    const staged=new Map            ();
    for(const row of receipt.providers){
     if(!ids.includes(row?.id)||staged.has(row.id))throw Error('TODAY_PROVIDER_IDENTITY_INVALID');
     const observation=validator._normalizeObservation(row.id,row.observation);
     if(observation.state==='ERROR'&&row.observation?.state!=='ERROR')throw Error(observation.reason||'TODAY_OBSERVATION_INVALID');
     staged.set(row.id,structuredClone(row.observation));
    }
    if(epoch!==generation)return;for(const id of ids)cache.set(id,staged.get(id));
   }catch(error){
    if(epoch!==generation)return;
    for(const id of ids){
     const prior=cache.get(id);
     // Failed refresh is not a successful zero-items read. Retain prior rows visibly stale.
     cache.set(id,prior&&['AVAILABLE_DATA','AVAILABLE_EMPTY','PARTIAL','STALE'].includes(prior.state)
       ? {...structuredClone(prior),state:'STALE',stale:true,readOnly:true,reason:'TODAY_REFRESH_FAILED',errorRef:`today:${id}:refresh-failed`}
       : {state:'ERROR',reason:'TODAY_REFRESH_FAILED',errorRef:`today:${id}:read-failed`,items:[]});
    }
   }
  })().finally(()=>{if(epoch===generation)inFlight=null});return inFlight;
 };
 await refresh();return ids.map(id=>({id,descriptor:()=>({providerId:id,authority:'LOCAL_COMMITTED_READ_SIDE_ONLY',canonicalWrites:false,masteryWrites:false}),read:()=>structuredClone(cache.get(id)),refresh:async()=>{await refresh();return structuredClone(cache.get(id));}}));
}

/** Read-side eligibility only. Every attempted route still requires an immediate
 * canonical document readback before GlobalShellNavigationOwner dispatches it. */
export function createPersistedTodayContinuationResolver(providers){
 const recent=Array.isArray(providers)?providers.find(row=>row?.id==='today.local-recent-context'):null;
 return {
  descriptor:()=>({providerId:'today.local-library-resume-eligibility',authority:'LOCAL_COMMITTED_READ_SIDE_ONLY',canonicalWrites:false}),
  resolve:({itemId,providerId,destination,objectId,bookmark})=>{
   if(providerId!=='today.local-recent-context'||destination!=='library'||!objectId||itemId!=='resume:'+objectId||!bookmark?.sourceRevisionId)return null;
   let observation;try{observation=recent?.read?.({actorId:'local-user'});}catch{return null;}
   if(observation?.state!=='AVAILABLE_DATA'||!observation.observedAt)return null;
   const match=observation.items?.find(item=>item.id===itemId&&item.kind==='CONTINUE_SESSION'&&item.sourceClassification==='LOCAL_COMMITTED_LIBRARY_DOCUMENT'&&item.continuation?.destination===destination&&item.continuation?.objectId===objectId&&item.continuation?.bookmark?.sourceRevisionId===bookmark.sourceRevisionId&&item.sourceRef===objectId+'@'+bookmark.sourceRevisionId);
   return match?{state:'RESOLVABLE',destination,objectId,providerId:'today.local-library-resume-eligibility',observedAt:observation.observedAt,resolutionRef:match.sourceRef}:null;
  }
 };
}
