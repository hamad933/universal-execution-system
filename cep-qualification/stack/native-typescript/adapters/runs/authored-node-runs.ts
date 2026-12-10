import {W03V34RunsAdapter} from '../w03-runs.js';
import {DomainWorkingStateClient} from '../persistence/domain-state-client.js';
import {W03RunDomain} from './domain.js';

/** Independent aggregates in the existing Runs provider, never a replacement current Run. */
export class AuthoredNodeRuns {
  entries=new Map<string,any>();
  pending=new Map<string,Promise<any>>();
  sessionOwner:any=null;
  constructor(sessionOwner:any){this.sessionOwner=sessionOwner;}
  slot(surface:string,sourceId:string,revision:string,version:number|string,nodeId:string){
    return ['node',surface,sourceId,revision,String(version),nodeId].map(encodeURIComponent).join(':');
  }
  async read(slot:string){
    const existing=this.entries.get(slot);if(existing)return existing;
    if(this.pending.has(slot))return this.pending.get(slot);
    const load=(async()=>{
      const client=new DomainWorkingStateClient('runs');
      const scoped={read:()=>client.read(slot),save:(_id:string,payload:any)=>client.save(slot,payload)};
      const runtime=new W03V34RunsAdapter({production:true});
      const loaded=await runtime.bindWorkingPersistence(scoped);if(loaded?.ok===false)throw Error(loaded.code);
      // Provider registration distinguishes aggregates while runtime receipts keep the actual engine identity.
      const descriptor=runtime.descriptor.bind(runtime);
      runtime.descriptor=()=>({...descriptor(),id:'InternalSimulationAdapter:'+runtime.runId});
      const entry={slot,client,scoped,runtime,domain:new W03RunDomain({runtime,sessionOwner:this.sessionOwner}),inputPending:false};
      this.entries.set(slot,entry);return entry;
    })();this.pending.set(slot,load);
    try{return await load}finally{this.pending.delete(slot)}
  }
  byTab(tab:any){return [...this.entries.values()].find(entry=>entry.runtime.runId===tab?.runId&&entry.runtime.descriptor().id===tab?.providerId)||null;}
  async refresh(entry:any){
    if(entry.inputPending)return entry.runtime.workingState();
    if(entry.runtime.pendingPersistence)await entry.runtime.flushWorkingPersistence();
    const read=await entry.scoped.read();if(read.payload){if(read.payload.runId!==entry.runtime.runId)throw Error('NODE_RUN_AGGREGATE_REPLACED');entry.runtime.restoreWorkingState(read.payload);}
    return entry.runtime.workingState();
  }
}
