import {W03V34RunsAdapter} from '../w03-runs.js';
import {DomainWorkingStateClient} from '../persistence/domain-state-client.js';
import {W03RunDomain} from './domain.js';

/** Independent aggregates in the existing Runs provider, never a replacement current Run. */
export class AuthoredNodeRuns {
  entries=new Map            ();
  pending=new Map                     ();
  sessionOwner    =null;
  constructor(sessionOwner    ){this.sessionOwner=sessionOwner;}
  slot(surface       ,sourceId       ,revision       ,version              ,nodeId       ){
    return ['node',surface,sourceId,revision,String(version),nodeId].map(encodeURIComponent).join(':');
  }
  async read(slot       ){
    const existing=this.entries.get(slot);if(existing)return existing;
    if(this.pending.has(slot))return this.pending.get(slot);
    const load=(async()=>{
      const client=new DomainWorkingStateClient('runs');
      const scoped={read:(_id        ,storageRevision        )=>client.read(slot,storageRevision),save:(_id       ,payload    )=>client.save(slot,payload)};
      const runtime=new W03V34RunsAdapter({production:true});
      const loaded=await runtime.bindWorkingPersistence(scoped);if(loaded?.ok===false)throw Error(loaded.code);
      // Provider registration distinguishes aggregates while runtime receipts keep the actual engine identity.
      const descriptor=runtime.descriptor.bind(runtime);
      runtime.descriptor=()=>({...descriptor(),id:'InternalSimulationAdapter:'+runtime.runId});
      const native=runtime.manifest.mode==='NATIVE_DEVICE'||slot.includes(':native:');
      const domain=new W03RunDomain({runtime,sessionOwner:native?null:this.sessionOwner});
      const entry={slot,client,scoped,runtime,domain,inputPending:false};
      this.entries.set(slot,entry);return entry;
    })();this.pending.set(slot,load);
    try{return await load}finally{this.pending.delete(slot)}
  }
  byTab(tab    ){return [...this.entries.values()].find(entry=>entry.runtime.runId===tab?.runId&&entry.runtime.descriptor().id===tab?.providerId)||null;}
  async refresh(entry    ){
    if(entry.inputPending||entry.lifecyclePending)return entry.runtime.workingState();
    entry.refreshPending??=(async()=>{
      if(entry.runtime.pendingPersistence)await entry.runtime.flushWorkingPersistence();
      const read=await entry.scoped.read();
      if(read.payload){
        if(read.payload.runId!==entry.runtime.runId)throw Error('NODE_RUN_AGGREGATE_REPLACED');
        entry.runtime.restoreWorkingState(read.payload);
      }
      return entry.runtime.workingState();
    })().finally(()=>{entry.refreshPending=null;});
    return entry.refreshPending;
  }
}
