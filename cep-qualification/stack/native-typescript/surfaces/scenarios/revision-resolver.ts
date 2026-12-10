/**
 * Scenario-only read-side adapter to the canonical internal W03 publication owner.
 * It never creates, publishes, or modifies a Lab / Enterprise object.
 * Cached decisions are scoped by exact immutable (domain,id,revision) references.
 */
import {DomainWorkingStateClient} from '../../adapters/persistence/domain-state-client.js';
import type {ScenarioDefinition} from '../../adapters/scenarios/domain.js';

const key=(ref:{id:string;revision:string})=>JSON.stringify([ref.id,ref.revision]);
const validRef=(ref:any)=>ref&&typeof ref.id==='string'&&ref.id.trim()&&typeof ref.revision==='string'&&ref.revision.trim();

export function createScenarioRevisionResolver(client:Pick<DomainWorkingStateClient,'readPublished'>=new DomainWorkingStateClient('labs')){
  let verified=new Map<string,any>();
  let currentFingerprint='';
  let generation=0;
  let status='EMPTY';
  const fingerprint=(definition:ScenarioDefinition)=>JSON.stringify((definition?.phases||[]).flatMap(p=>(p.elements||[]).filter(e=>e.kind==='lab').map(e=>e.labRef||null)));
  const snapshot=()=>({
    sourceKind:'CEP_INTERNAL_DOMAIN_PROVIDER',current:true,
    binding:{provider:'CEP_INTERNAL_W03_PUBLISHED_LAB_REVISIONS',classification:status,capabilities:[]},
    resolveLab:(ref:any)=>validRef(ref)?verified.get(key(ref))||false:false,
    // Enterprise is owned by its own provider. Never turn a local working record into a published Enterprise fact.
    resolveEnterprise:(_ref:any)=>false
  });
  async function refresh(definition:ScenarioDefinition){
    const request=++generation;
    const before=fingerprint(definition);
    const refs=(definition?.phases||[]).flatMap(p=>(p.elements||[]).filter(e=>e.kind==='lab').map(e=>e.labRef)).filter(validRef);
    const unique=[...new Map(refs.map(ref=>[key(ref),ref])).values()];
    const candidates=new Map<string,any>();
    let missing=0;
    for(const ref of unique){
      try{
        const receipt=await client.readPublished({domain:'labs',objectId:ref.id,revisionId:ref.revision});
        if(receipt?.ok===true&&receipt.found===true&&receipt.immutable===true&&receipt.domain==='labs'&&receipt.objectId===ref.id&&receipt.revisionId===ref.revision&&receipt.definition?.id===ref.id&&receipt.definition?.revision===ref.revision&&typeof receipt.definitionDigest==='string'&&receipt.definitionDigest.length){
          candidates.set(key(ref),{id:ref.id,revision:ref.revision,status:'PUBLISHED',immutable:true,definitionDigest:receipt.definitionDigest});
        }else missing++;
      }catch{missing++}
    }
    // Async replies from older edits must never authorize a newer definition.
    if(request!==generation||before!==fingerprint(definition))return {ok:false,code:'SCENARIO_REVISION_LOOKUP_STALE',mutated:false};
    verified=candidates;
    currentFingerprint=before;
    status=missing?'PARTIALLY_UNAVAILABLE':unique.length?'AVAILABLE':'EMPTY';
    return {ok:missing===0,code:missing?'SCENARIO_LAB_REVISION_UNAVAILABLE':'SCENARIO_LAB_LOOKUP_COMPLETE',checked:unique.length,unavailable:missing,mutated:false};
  }
  function forget(){generation++;verified.clear();currentFingerprint='';status='UNAVAILABLE'}
  function forDefinition(definition:ScenarioDefinition){
    if(currentFingerprint!==fingerprint(definition)){verified.clear();status='UNVERIFIED'}
    return snapshot();
  }
  return {refresh,forget,forDefinition,snapshot};
}
