/**
 * Serial local Validation Run ledger writes. Per-run technical validation is not
 * equivalent to a durable session-ledger commit. The queue reads the current
 * complete run set only when its turn is scheduled so late completion cannot
 * replace a newer committed catalog with an earlier partial snapshot.
 */
export function createValidationLedgerCoordinator(ledger:any,state:any){
  const normalize=(v:any):any=>v&&typeof v==='object'?Array.isArray(v)?v.map(normalize):Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,normalize(v[k])])):v;
  const canonical=(v:any)=>JSON.stringify(normalize(v));
  let pending:Promise<any>=Promise.resolve();
  let lastCommitted:{snapshot:any;receipt:any}|null=null;
  const commit=(result:any):Promise<any>=>{
    const task=pending.catch(()=>undefined).then(async()=>{
      const requestId=String(result?.requestId||''),resultId=String(result?.resultId||'');
      const matches=state.runs.filter((run:any)=>run.requestId===requestId&&run.resultId===resultId);
      if(matches.length!==1||matches[0].status==='RUNNING'||!matches[0].completedAt)
        return {...result,storageReceipt:null,storageError:'VALIDATION_RUN_NOT_COMPLETED_AT_COMMIT',durable:false};
      const complete=structuredClone(state.runs.filter((run:any)=>run.status!=='RUNNING'&&run.completedAt));
      const sequence=Math.max(0,...complete.map((run:any)=>Number.parseInt(String(run.requestId).replace(/^VR-/,''),10)||0));
      let receipt:any=null,storageError:any=null;
      try{
        const captured={
          schema:'cep.validation.local-ledger.v1',formalReviewAuthority:false,runs:complete,sequence
        };
        // Reuse only an exact admitted ledger snapshot. Still read the current provider
        // revision below before certifying any other run; no stale cached success.
        const reusedExactLedger=!!lastCommitted&&canonical(lastCommitted.snapshot)===canonical(captured);
        const stored=reusedExactLedger?lastCommitted!.receipt:await ledger.save('session-ledger',captured);
        if(stored?.ok!==true||stored.persisted!==true||stored.currentStateMatches!==true||stored.readback!==true||!Number.isSafeInteger(stored?.revision)||stored.revision<1||typeof stored.operationId!=='string'||!stored.operationId.trim()||!(/^[a-f0-9]{64}$/i).test(stored.digest||''))
          throw Error(String(stored?.code||'VALIDATION_LEDGER_SAVE_NOT_DURABLE'));
        const current=await ledger.read('session-ledger');
        if(current?.ok!==true||current.revision!==stored.revision||current.digest!==stored.digest||canonical(current.slotIdentity)!==canonical({domain:'validation',stateId:'session-ledger',slotKind:'COMMITTED'})||canonical(current.payload)!==canonical(captured))throw Error('VALIDATION_LEDGER_EXACT_READBACK_REQUIRED');
        lastCommitted={snapshot:captured,receipt:stored};
        const exact=complete.find((run:any)=>run.requestId===requestId&&run.resultId===resultId);
        receipt={...stored,requestId,resultId,committedRunStatus:exact.status,
          committedRunDigest:exact.inputDigest,receiptFor:'VALIDATION_SESSION_LEDGER',
          exactRunIncluded:true,committedRunCount:complete.length,reusedExactLedger};
      }catch(error){storageError=String((error as any)?.message||error);}
      // The UI's current status must not be replaced by an older run finishing late.
      if(state.last?.requestId===requestId){state.storageReceipt=receipt;state.storageError=storageError;}
      return {...result,storageReceipt:receipt,storageError,durable:!!receipt};
    });
    pending=task;
    return task;
  };
  return {commit,settled:()=>pending};
}
