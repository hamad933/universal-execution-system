import type {W04MasteryDomain} from './domain.js';
type Catalog={ok:boolean;providerId:string;authority:string;generation:number;durable:boolean;records:any[];policies:any[];evidence:any[];decisions:any[];owner?:{identity:string}};
/** Typed read-side binding to CEP's existing internal provider transport. */
export async function bindInternalMastery(domain:W04MasteryDomain,transport:any){
 let catalog:Catalog|null=null;
 const refresh=async()=>{
  const receipt=await transport.request('GET','/v1/mastery/catalog');
  if(receipt?.ok!==true||receipt.providerId!=='cep.mastery.internal'||receipt.authority!=='AUTHORIZED_MASTERY_STATE_SOURCE'||receipt.durable!==true||!Number.isSafeInteger(receipt.generation)||!Array.isArray(receipt.records)||!Array.isArray(receipt.policies)||!Array.isArray(receipt.evidence)||!Array.isArray(receipt.decisions))throw Error('INTERNAL_MASTERY_CATALOG_INVALID');
  const bound=domain.bindCanonicalSnapshot({descriptor:()=>({authority:receipt.authority,providerId:receipt.providerId,generation:receipt.generation}),readRecords:()=>receipt.records});
  if(bound.ok!==true)throw Error(bound.code);
  catalog=structuredClone(receipt);domain.persistence={mode:'CANONICAL_PROVIDER_READ_PROJECTION',durable:true,status:'INTERNAL_SQLITE_READBACK',reason:'Assessment bytes are owned by the internal Mastery provider; this surface projects them.'};return catalog;
 };
 const resolution=(rows:any[],ref:string)=>rows.find(row=>row.ref===ref)||{ref,state:'MISSING'};
 domain.basisResolver={readEvidence:ref=>resolution(catalog?.evidence||[],ref),readDecision:ref=>resolution(catalog?.decisions||[],ref),readPolicy:ref=>({state:catalog?.policies.some(row=>row.ref===ref)?'RESOLVED':'MISSING'})};
 domain.evaluator={descriptor:()=>({authority:'AUTHORIZED_MASTERY_EVALUATOR',providerId:'cep.mastery.internal',revision:'policy-owner-v1'}),requestEvaluation:async(request:any)=>{
  const record=catalog?.records.find(row=>`${row.id}@${row.revisionId}`===request.currentStateRef);
  if(!record||!catalog?.owner?.identity)return {accepted:false,code:'MASTERY_CURRENT_SOURCE_OR_OWNER_UNAVAILABLE'};
  const receipt=await transport.request('POST','/v1/mastery/evaluate',{id:record.id,subject:record.subject,policyRef:record.policyRef,reviewIds:record.reviewPins.map(row=>row.reviewId),expectedRevision:record.storageRevision,operationId:request.requestId,actorIdentity:catalog.owner.identity});
  if(receipt?.ok!==true||receipt.persisted!==true||receipt.readback!==true||receipt.record?.id!==record.id)throw Error(receipt?.code||'MASTERY_COMMIT_UNCONFIRMED');
  const current=await refresh();if(!current.records.some(row=>row.id===receipt.record.id&&row.revisionId===receipt.record.revisionId&&row.basis.digest===receipt.record.basis.digest))throw Error('MASTERY_CURRENT_READBACK_MISMATCH');
  return {...receipt,accepted:true,requestId:request.requestId,currentStateMatches:true};
 }};
 domain.evaluatorDescriptor=domain.evaluator.descriptor();
 await refresh();return {refresh,catalog:()=>structuredClone(catalog),async policy(input:any){const receipt=await transport.request('POST','/v1/mastery/policy',input);if(receipt?.ok!==true||receipt.persisted!==true)throw Error(receipt?.code||'MASTERY_POLICY_SAVE_UNCONFIRMED');const current=await refresh();if(!current.policies.some(p=>p.ref===receipt.policy?.ref))throw Error('MASTERY_POLICY_READBACK_REQUIRED');return receipt;},async evaluate(input:any){const receipt=await transport.request('POST','/v1/mastery/evaluate',input);if(receipt?.ok!==true||receipt.readback!==true)throw Error(receipt?.code||'MASTERY_COMMIT_UNCONFIRMED');await refresh();return receipt;}};
}
