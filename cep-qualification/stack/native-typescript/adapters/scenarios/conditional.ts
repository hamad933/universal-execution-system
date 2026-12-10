const OUTCOMES=['passed','failed','skipped'] as const;
export type ScenarioOutcome=typeof OUTCOMES[number];
type ScenarioBranch={target:string;priority:number;outcome?:ScenarioOutcome};
export type ScenarioDecision={branches:ScenarioBranch[];fanOut?:boolean};
export type ScenarioPlan={entry:string;steps:{id:string;title:string;next?:string;decision?:ScenarioDecision}[]};
type Progress={pending:string[];status:'ACTIVE'|'COMPLETE'|'NO_MATCH'|'STEP_LIMIT';sequence:number};
export type ScenarioStepReceipt={sequence:number;elementId:string;outcome:ScenarioOutcome;targets:string[];status:Progress['status']};
const STEP_LIMIT=4096;

/** Compile inert, typed transitions from the same definition pinned by Runs. */
export function compileScenarioPlan(elements:{id:string;title?:string;kind?:string;next?:string|null;decision?:ScenarioDecision|null}[]):ScenarioPlan|undefined{
  if(!elements.some(item=>item.decision!=null))return undefined;
  const ids=new Set(elements.map(item=>item.id));
  if(ids.size!==elements.length||elements.some(item=>typeof item.id!=='string'||!item.id.trim()))throw Error('SCENARIO_CONDITIONAL_STEP_INVALID');
  const steps=elements.map(({id,title,kind,decision,next})=>{
    if(next!=null&&(decision!=null||!ids.has(next)))throw Error('SCENARIO_NEXT_STEP_INVALID');
    if(decision==null)return {id,title:title||id,...(next?{next}:{})};
    if(kind!=='decision'||!Array.isArray(decision.branches)||!decision.branches.length||
       (decision.fanOut!==undefined&&typeof decision.fanOut!=='boolean')||
       Object.keys(decision).some(key=>!['branches','fanOut'].includes(key)))throw Error('SCENARIO_BRANCHES_INVALID');
    const priorities=new Set<number>(),targets=new Set<string>();let fallback=false;
    const branches=decision.branches.map(branch=>{
      if(!branch||!ids.has(branch.target)||!Number.isSafeInteger(branch.priority)||priorities.has(branch.priority)||
         Object.keys(branch).some(key=>!['target','priority','outcome'].includes(key))||
         (branch.outcome===undefined?fallback:!OUTCOMES.includes(branch.outcome)))throw Error('SCENARIO_TRANSITION_INVALID');
      const identity=JSON.stringify([branch.outcome,branch.target]);
      if(targets.has(identity))throw Error('SCENARIO_TRANSITION_DUPLICATE');
      priorities.add(branch.priority);targets.add(identity);if(branch.outcome===undefined)fallback=true;
      return {target:branch.target,priority:branch.priority,...(branch.outcome===undefined?{}:{outcome:branch.outcome})};
    }).sort((left,right)=>left.priority-right.priority);
    return {id,title:title||id,decision:{branches,...(decision.fanOut===true?{fanOut:true}:{})}};
  });
  return {entry:steps[0].id,steps};
}

export function runScenarioStep(plan:ScenarioPlan,state:Progress,elementId:string,outcome:ScenarioOutcome):{state:Progress;receipt:ScenarioStepReceipt}{
  if(state.status!=='ACTIVE'||state.pending[0]!==elementId||!OUTCOMES.includes(outcome))throw Error('SCENARIO_STEP_OUT_OF_SEQUENCE');
  const index=plan.steps.findIndex(step=>step.id===elementId);
  if(index<0)throw Error('SCENARIO_STEP_NOT_PINNED');
  const step=plan.steps[index],decision=step.decision;
  const matching=decision?.branches.filter(branch=>branch.outcome===outcome)??[];
  const fallback=decision?.branches.find(branch=>branch.outcome===undefined);
  const branchEntry=plan.steps.some(candidate=>candidate.decision?.branches.some(branch=>branch.target===step.id));
  const targets=decision?(matching.length?matching.slice(0,decision.fanOut?undefined:1).map(branch=>branch.target):fallback?[fallback.target]:[]):
    step.next?[step.next]:!branchEntry&&plan.steps[index+1]?[plan.steps[index+1].id]:[];
  const pending=[...new Set([...state.pending.slice(1),...targets])];
  const sequence=state.sequence+1;
  const status=decision&&!targets.length?'NO_MATCH':!pending.length?'COMPLETE':sequence>=STEP_LIMIT?'STEP_LIMIT':'ACTIVE';
  return {state:{pending:status==='ACTIVE'?pending:[],status,sequence},receipt:{sequence,elementId,outcome,targets,status}};
}

export function scenarioProgress(plan:ScenarioPlan,history:ScenarioStepReceipt[]=[]):Progress{
  let state:Progress={pending:[plan.entry],status:'ACTIVE',sequence:0};
  for(const recorded of history){
    const next=runScenarioStep(plan,state,recorded.elementId,recorded.outcome);
    if(recorded.sequence!==next.receipt.sequence||recorded.status!==next.receipt.status||
       JSON.stringify(recorded.targets)!==JSON.stringify(next.receipt.targets))throw Error('SCENARIO_TRANSITION_HISTORY_INVALID');
    state=next.state;
  }
  return state;
}
