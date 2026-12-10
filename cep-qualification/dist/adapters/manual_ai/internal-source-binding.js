/** Every Product action refreshes its exact Structured-owner source before using a packet. */
export function bindManualInternalSource(adapter    ,client    ){
 const snapshots=new Map                                                                      ();
 adapter.bindSourceSnapshotOwner((id       )=>snapshots.get(id)||null);
 for(const method of ['prepare','export','import','review']){
  const original=adapter[method];if(typeof original!=='function')throw Error('MANUAL_SOURCE_ACTION_REQUIRED');
  adapter[method]=async function(...args      ){
   // Semantic UI invokers belong to Presentation, never to serializable domain input.
   const captured=args.map(arg=>{
    if(!arg||typeof arg!=='object'||Array.isArray(arg))return structuredClone(arg);
    const {invoker,...domainInput}=arg;return structuredClone(domainInput);
   }),input=captured[0],id=typeof input==='string'?input:input?.id??adapter.selected()?.proposalId,
   restoreEpoch=adapter.restorationEpoch();
   // Default selection is resolved at invocation, before the asynchronous read.
   // It must not be re-evaluated against a later selection or restored workspace.
   if(method==='export'&&input===undefined)captured[0]=id;
   if(method==='review'&&input&&input.id===undefined)captured[0]={...input,id};
   if(method==='import')captured[1]={expectedProposalId:id,...(captured[1]||{})};
   const row=adapter.rows().find((p    )=>p.proposalId===id);
   const sourceId=method==='prepare'?input?.sourceId:row?.provenance?.sourceId;
   const sourceRevisionId=method==='prepare'?input?.revision:row?.provenance?.sourceRevisionId;
   const sourceDigest=method==='prepare'?input?.sourceDigest:row?.provenance?.sourceDigest;
   if(!sourceId)return {ok:false,code:'MANUAL_CANONICAL_SOURCE_REQUIRED',workingStateRetained:true};
   let receipt    ;try{receipt=await client.readDocument(sourceId);}catch(error){snapshots.delete(sourceId);return {ok:false,code:'MANUAL_SOURCE_PROVIDER_UNAVAILABLE',workingStateRetained:true};}
   if(adapter.restorationEpoch()!==restoreEpoch)return {ok:false,code:'MANUAL_SOURCE_ACTION_SUPERSEDED_BY_RESTORE',workingStateRetained:true};
   if(receipt?.ok!==true||receipt.document?.id!==sourceId||receipt.revisionId!==receipt.document?.revision||typeof receipt.digest!=='string'||!/^[a-f0-9]{64}$/.test(receipt.digest)){snapshots.delete(sourceId);return {ok:false,code:'MANUAL_EXACT_SOURCE_READBACK_REQUIRED',workingStateRetained:true};}
   snapshots.set(sourceId,{sourceId,sourceRevisionId:receipt.revisionId,sourceDigest:receipt.digest});
   if(receipt.revisionId!==sourceRevisionId||receipt.digest!==sourceDigest)return {ok:false,code:'SOURCE_REVISION_STALE',workingStateRetained:true};
   return original.apply(this,captured);
  };
 }
 return {owner:'CepSqlitePersistenceProvider',cachedSnapshot:(id       )=>structuredClone(snapshots.get(id)||null)};
}
