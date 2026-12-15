import {mergeWorkingState} from './working-state-merge.js';
import {createLocalPersistenceClient} from './local-persistence-client.js';
import {visualWorkingTransport} from './visual-working-codec.js';
const clone=(value    )=>structuredClone(value);
import {admitDetachedWorkingSnapshot,canonicalDomainWorkingState,captureDomainWorkingSnapshot,captureDomainWorkingSnapshotAsync,captureSharedWorkingSnapshot,sameDomainWorkingSnapshots,domainWorkingSnapshotDigest,domainWorkingSnapshotFingerprint} from './working-snapshot.js';
export {canonicalDomainWorkingState,captureDomainWorkingSnapshot,captureDomainWorkingSnapshotAsync,captureSharedWorkingSnapshot,sameDomainWorkingSnapshots,domainWorkingSnapshotDigest};
const canonical=canonicalDomainWorkingState;
const publicWorkingReceipt=(value    )=>JSON.parse(canonical(value));
const exact=(receipt    )=>{if(receipt?.ok!==true)throw Object.assign(new Error(receipt?.code||'LOCAL_STORAGE_UNAVAILABLE'),{receipt});return receipt;};
// Only small, exact top-level changes over an admitted immutable baseline use
// this transport. Bound the candidate before materializing its wire; a large
// changed field uses the ordinary complete-payload route instead.
const boundedWorkingDelta=(base,target)=>{
 const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
 if(!object(base)||!object(target))return null;
 const keys=Object.keys(target).filter(key=>target[key]!==undefined),remove=Object.keys(base).filter(key=>base[key]!==undefined&&(!Object.hasOwn(target,key)||target[key]===undefined));
 const set=Object.fromEntries(keys.filter(key=>!Object.hasOwn(base,key)||base[key]!==target[key]).map(key=>[key,target[key]]));
 const delta={set,remove},overflow=Error('WORKING_DELTA_BUDGET');let budget=65536;
 try{
  const serialized=JSON.stringify(delta,(key,value)=>{budget-=key.length+4+(typeof value==='string'?value.length:typeof value==='number'?24:4);if(budget<0)throw overflow;return value;});
  return new TextEncoder().encode(serialized).byteLength<=65536?delta:null;
 }catch(error){if(error===overflow)return null;throw error;}
};
// For detached snapshots and small edits inside large fields, traverse exact
// JSON values rather than treating a different object identity as a mutation.
// All limits are admission limits, not truncation: exhaustion uses full save.
const boundedWorkingTreeDelta=async(base,target)=>{
 const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
 if(!object(base)||!object(target))return null;
 const pending=[[base,target,[]]],edits=[],overflow=Error('WORKING_TREE_DELTA_BUDGET');
 let budget=65536,visits=0,nextYield=32768;
 const count=()=>{if(++visits>12000000)throw overflow;};
 const add=edit=>{
  if(edits.length>=256||edit.path.length===0||edit.path.length>64)throw overflow;
  // Bound before retaining/serializing a potentially huge replacement.
  const bytes=JSON.stringify(edit,(key,value)=>{budget-=key.length+4+(typeof value==='string'?value.length:typeof value==='number'?24:4);if(budget<0)throw overflow;return value;});
  if(!bytes)throw overflow;edits.push(edit);
 };
 // Admit an exact unchanged prefix before encoding a bounded array tail.
 // Detached readback snapshots need structural comparison, not object identity.
 const equalPrefix=async(a,b,end)=>{
  const stack=[];
  const push=(x,y)=>{if(x===y)return;if(stack.length>=65536)throw overflow;stack.push([x,y]);};
  for(let i=0;i<end;i++){
   count();push(a[i],b[i]);
   while(stack.length){
    count();const [x,y]=stack.pop();
    if(visits>=nextYield){nextYield=visits+32768;if(typeof window!=='undefined')await new Promise(resolve=>setTimeout(resolve,0));}
    if(Array.isArray(x)&&Array.isArray(y)){
     if(x.length!==y.length)return false;
     for(let j=0;j<x.length;j++){count();push(x[j],y[j]);}
    }else if(object(x)&&object(y)){
     const keys=Object.keys(x);if(keys.length!==Object.keys(y).length)return false;
     for(const key of keys){count();if(!Object.hasOwn(y,key))return false;push(x[key],y[key]);}
    }else return false;
   }
   if(visits>=nextYield){nextYield=visits+32768;if(typeof window!=='undefined')await new Promise(resolve=>setTimeout(resolve,0));}
  }
  return true;
 };
 const queue=(a,b,key,path)=>{
  if(a===b)return;
  if(path.length>=64||pending.length>=65536)throw overflow;
  pending.push([a,b,path.concat([key])]);
 };
 try{
  while(pending.length){
   if(visits>=nextYield){nextYield=visits+32768;if(typeof window!=='undefined')await new Promise(resolve=>setTimeout(resolve,0));}
   const [a,b,path]=pending.pop();if(a===b)continue;
   if(Array.isArray(a)&&Array.isArray(b)&&a.length===b.length){
    if(a.length>12000000-visits)throw overflow;
    for(let i=a.length-1;i>=0;i--){count();queue(a[i]===undefined?null:a[i],b[i]===undefined?null:b[i],i,path);}
   }else if(Array.isArray(a)&&Array.isArray(b)){
    const start=Math.min(a.length,b.length);
    if(await equalPrefix(a,b,start)){
     if(b.length-start>16384)throw overflow; // Wire-budget optimization, not a logical limit.
     add({op:'tail',path,start,values:b.slice(start)});
    }else add({op:'set',path,value:b});
   }else if(object(a)&&object(b)){
    for(const key of Object.keys(a)){count();if(a[key]!==undefined&&(!Object.hasOwn(b,key)||b[key]===undefined))add({op:'remove',path:path.concat([key])});}
    for(const key of Object.keys(b)){count();if(b[key]===undefined)continue;if(!Object.hasOwn(a,key)||a[key]===undefined)add({op:'set',path:path.concat([key]),value:b[key]});else queue(a[key],b[key],key,path);}
   }else add({op:'set',path,value:b});
  }
  const delta={edits};return new TextEncoder().encode(JSON.stringify(delta)).byteLength<=65536?delta:null;
 }catch(error){if(error===overflow)return null;throw error;}
};
/** Shared storage transport. Domain owners retain semantic validation authority. */
export class DomainWorkingStateClient{
 client    ;domain       ;versions=new Map               ();slotVersions=new Map               ();pending             =Promise.resolve();
 baselines=new Map            ();
 readEpochs=new Map               ();operationIntents=new Map            ();
 constructor(domain       ,client=createLocalPersistenceClient()){
  // An atomic COMMITTED/DRAFT read may decode the same complete wire once.
  // Reuse only this owner's detached immutable capture; public reads still copy.
  const captures=new WeakMap            ();
  const capture=(value    ,detached=false)=>{if(!value||typeof value!=='object')return value;const known=captures.get(value);if(known)return known;const captured=detached?admitDetachedWorkingSnapshot(value):captureSharedWorkingSnapshot(value,{cacheCanonical:false});captures.set(value,captured);return captured;};
  this.client=domain==='visualize'?visualWorkingTransport(client,{captureReadback:capture,captureDetachedReadback:value=>capture(value,true)}):client;this.domain=domain;
  if(['visualize','scenarios','labs','enterprise'].includes(domain)&&typeof client.baseUrl==='string')this.spatialAcknowledgementStorageKey='cep.spatial.ack.v1:'+client.baseUrl+':'+domain;
 }
 // Recover the exact original acknowledgement across a browser-realm change.
 // Retain only small provider identity pointers, never a second content copy.
 spatialAcknowledgementStorageKey=null;
 spatialAcknowledgementRecords(){
  if(!this.spatialAcknowledgementStorageKey)return [];
  try{const value=JSON.parse(globalThis.sessionStorage.getItem(this.spatialAcknowledgementStorageKey)||'[]');return Array.isArray(value)?value:[];}catch{return [];}
 }
 writeSpatialAcknowledgementRecords(records){
  if(!this.spatialAcknowledgementStorageKey)return;
  try{if(records.length)globalThis.sessionStorage.setItem(this.spatialAcknowledgementStorageKey,JSON.stringify(records));else globalThis.sessionStorage.removeItem(this.spatialAcknowledgementStorageKey);}catch{/* Live owner and durable provider intent retain the operation. */}
 }
 retainSpatialAcknowledgement(stateId,intent){
  if(!this.spatialAcknowledgementStorageKey)return;
  const record={stateId,operationId:intent.operationId,expectedRevision:intent.expectedRevision,intentDigest:intent.intentDigest};
  this.writeSpatialAcknowledgementRecords([...this.spatialAcknowledgementRecords().filter(row=>row.stateId!==stateId||row.operationId!==intent.operationId),record]);
 }
 releaseSpatialAcknowledgement(stateId,operationId){
  if(!this.spatialAcknowledgementStorageKey)return;
  const records=this.spatialAcknowledgementRecords(),remaining=records.filter(row=>row.stateId!==stateId||row.operationId!==operationId);
  if(remaining.length!==records.length)this.writeSpatialAcknowledgementRecords(remaining);
 }
 async recoverOtherSpatialAcknowledgements(stateId){
  for(const record of this.spatialAcknowledgementRecords()){
   if(!record||record.stateId===stateId||typeof record.stateId!=='string'||typeof record.operationId!=='string'||!Number.isSafeInteger(record.expectedRevision)||!/^[a-f0-9]{64}$/.test(record.intentDigest||''))continue;
   const slot=this.identity(record.stateId),operationId=record.operationId;
   try{
    const op=await this.client.request('GET','/v1/domain-state/operation?'+new URLSearchParams({...slot,operationId}));
    // Never re-submit an inactive owner's possibly uncommitted payload.
    // Keep missing operations pending; dependent CAS remains authoritative.
    if(op?.ok!==true||op.found!==true||op.persisted!==true||canonical(op.slotIdentity)!==canonical(slot)||op.operationId!==operationId||op.intentDigest!==record.intentDigest||op.revision!==record.expectedRevision+1||typeof op.currentStateMatches!=='boolean')continue;
    const status=op.currentStateMatches?'COMMITTED_CURRENT':'COMMITTED_SUPERSEDED',settled=await this.client.request('POST','/v1/domain-state/settle',{...slot,operationId,status});
    if(settled?.ok===true&&settled.persisted===true&&settled.operationId===operationId&&settled.status===status&&canonical(settled.slotIdentity)===canonical(slot))this.releaseSpatialAcknowledgement(record.stateId,operationId);
   }catch{/* Independent valid work can proceed; retain the exact original pointer. */}
  }
 }

 identity(stateId       ,slotKind='COMMITTED'){return {domain:this.domain,stateId,slotKind};}
         async intentIdentity(value    ){
  if(this.domain==='visualize')return {key:await this.client.intentIdentity(value),payloadDigest:undefined,logicalBytes:0};
  const {payload,...identity}=value,fingerprint=await domainWorkingSnapshotFingerprint(payload);
  // Payload digest is over canonical wire bytes, not UI identity. Keep base
  // and typed slot identity in the key; never retain the whole payload string.
  return {key:canonical({...identity,payloadDigest:fingerprint.digest}),payloadDigest:fingerprint.digest,logicalBytes:fingerprint.logicalBytes};
 }
 versionMap(slotKind       ){return slotKind==='COMMITTED'?this.versions:this.slotVersions;}
 versionKey(stateId       ,slotKind       ){return slotKind==='COMMITTED'?stateId:canonical([stateId,slotKind]);}
 async read(stateId       ,storageRevision            =null,slotKind='COMMITTED',ownedSnapshot=false,readPayload=true){
  if(!readPayload&&slotKind==='COMMITTED')throw Error('WORKING_COMMITTED_PAYLOAD_READ_REQUIRED');
  if(storageRevision!==null&&(!Number.isSafeInteger(storageRevision)||storageRevision<1))throw Error('WORKING_STATE_REVISION_INVALID');
  const key=canonical([stateId,slotKind]),epoch=(this.readEpochs.get(key)||0)+1;this.readEpochs.set(key,epoch);
  const receipt=exact(await this.client.request('GET','/v1/domain-state/read?'+new URLSearchParams({...this.identity(stateId,slotKind),...(storageRevision===null?{}:{storageRevision:String(storageRevision)}),...(readPayload?{}:{metadataOnly:'true'})}),undefined,{readPayload}));
  if(!Number.isSafeInteger(receipt.revision)||receipt.revision<0||canonical(receipt.slotIdentity)!==canonical(this.identity(stateId,slotKind)))throw Error('WORKING_STATE_READ_IDENTITY_INVALID');
  if(storageRevision!==null){
   if(receipt.state==='READY'?receipt.revision!==storageRevision:receipt.state!=='EMPTY'||receipt.revision!==0)throw Error('WORKING_STATE_READ_REVISION_INVALID');
   return ownedSnapshot?receipt:publicWorkingReceipt(receipt);
  }
  const versions=this.versionMap(slotKind),versionKey=this.versionKey(stateId,slotKind),previous=versions.get(versionKey);
  if(epoch!==this.readEpochs.get(key)||(previous!==undefined&&receipt.revision<previous))throw Object.assign(Error('WORKING_STATE_READ_STALE'),{receipt,previousRevision:previous});
  versions.set(versionKey,receipt.revision);if(slotKind==='COMMITTED')this.baselines.set(stateId,{...receipt,payload:captureDomainWorkingSnapshot(receipt.payload)});return ownedSnapshot?receipt:publicWorkingReceipt(receipt);
 }
 async history(stateId       ,slotKind='COMMITTED'){
  const identity=this.identity(stateId,slotKind),receipt=exact(await this.client.request('GET','/v1/domain-state/history?'+new URLSearchParams(identity)));
  if(canonical(receipt.slotIdentity)!==canonical(identity)||!Array.isArray(receipt.rows)||receipt.rows.some((row    ,index       )=>!Number.isSafeInteger(row.revision)||row.revision<1||index>0&&row.revision>=receipt.rows[index-1].revision))throw Error('WORKING_STATE_HISTORY_IDENTITY_INVALID');
  return receipt;
 }
 async save(stateId       ,payload    ,workingBase    =null,options    ={}){
  const captured=captureDomainWorkingSnapshot(payload),capturedBase=clone(workingBase),capturedOptions={...options};
  const operation=this.pending.catch(()=>undefined).then(()=>this.dispatchSave(stateId,captured,capturedBase,capturedOptions));this.pending=operation;return operation;
 }
         async dispatchSave(stateId       ,payload    ,workingBase    =null,{slotKind='COMMITTED',operationId=null,commitAction='save',sourceCommitted=null}    ={}){
  if(!['save','publish'].includes(commitAction)||commitAction==='publish'&&!['scenarios','labs','enterprise'].includes(this.domain))throw Error('WORKING_COMMIT_ACTION_REQUIRED');
  if(commitAction==='save'&&slotKind==='COMMITTED')await this.recoverOtherSpatialAcknowledgements(stateId);
  // Both private callers already captured detached payload/base before queueing.
  const captured=payload,capturedBase=workingBase,t=this.identity(stateId,slotKind),{key:intentKey,payloadDigest,logicalBytes}=await this.intentIdentity({...t,payload:captured,workingBase:capturedBase});
  return (async()=>{
   const versions=this.versionMap(slotKind),versionKey=this.versionKey(stateId,slotKind),cached=this.operationIntents.get(intentKey);
   if(versions.get(versionKey)===undefined)throw Error('WORKING_STATE_BASELINE_READ_REQUIRED');
   let intent=cached,independentDigest=payloadDigest;
   if(intent?.status==='CONFLICT'&&(this.readEpochs.get(canonical([stateId,slotKind]))||0)>(intent.baselineReadEpoch??Infinity)&&versions.get(versionKey) >=intent.expectedRevision){
    // Only an explicit fresh read can authorize rebasing a rejected CAS.
    // Never rotate the identity of an unknown or historically committed write.
    const prior=exact(await this.client.request('GET','/v1/domain-state/operation?'+new URLSearchParams({...t,operationId:intent.operationId})));
    if(prior.found!==false||prior.currentRevision!==versions.get(versionKey)||canonical(prior.slotIdentity)!==canonical(t))throw Error('WORKING_CONFLICT_REBASE_READBACK_REQUIRED');
    this.operationIntents.delete(intentKey);intent=null;
   }
   if(!intent){
    const requestId=operationId||globalThis.crypto.randomUUID(),expectedRevision=versions.get(versionKey);
    let admission;
    if(sourceCommitted){
     admission=await this.client.request('POST','/v1/domain-state/intent-from-committed',{...t,expectedRevision,operationId:requestId,sourceRevision:sourceCommitted.revision,sourceDigest:sourceCommitted.digest,sourceOperationId:sourceCommitted.operationId,sourceIntentDigest:sourceCommitted.intentDigest,operation:captured.operation,binding:captured.binding});
     // Only an explicitly missing route admits compatibility fallback; a
     // conflicting or ambiguous mutation must never be retried as a new write.
     if(admission.httpStatus===404&&admission.code==='NOT_FOUND')admission=null;
    }
    if(!admission&&commitAction==='save'&&slotKind==='COMMITTED'&&this.domain!=='visualize'&&capturedBase===null&&logicalBytes>=1048576){
     const baseline=this.baselines.get(stateId);
     const delta=baseline?.revision===expectedRevision&&expectedRevision>0&&/^[a-f0-9]{64}$/.test(baseline.digest||'')?(boundedWorkingDelta(baseline.payload,captured)??await boundedWorkingTreeDelta(baseline.payload,captured)):null;
     if(delta){
      admission=await this.client.request('POST','edits' in delta&&delta.edits?'/v1/domain-state/intent-from-tree-delta':'/v1/domain-state/intent-from-delta',{...t,expectedRevision,operationId:requestId,baseDigest:baseline.digest,targetDigest:independentDigest,...delta});
      // A missing route is the only automatic fallback. A rejected or
      // ambiguous delta cannot authorize a second mutation.
      if(admission.httpStatus===404&&admission.code==='NOT_FOUND')admission=null;
     }
    }
    const admitted=exact(admission??await this.client.request('POST','/v1/domain-state/intent',{...t,expectedRevision,payload:captured,workingBase:capturedBase,operationId:requestId}));
    if(admitted.persisted!==true||typeof admitted.operationId!=='string'||!Number.isSafeInteger(admitted.expectedRevision)||canonical(admitted.slotIdentity)!==canonical(t))throw Error('WORKING_INTENT_DURABLE_ADMISSION_REQUIRED');
    intent={...admitted,baselineReadEpoch:this.readEpochs.get(canonical([stateId,slotKind]))||0};this.operationIntents.set(intentKey,intent);
   }
   if(['OUTCOME_UNKNOWN','COMMITTED_CURRENT','COMMITTED_SUPERSEDED'].includes(intent.status))return this.reconcileSaveIntent(stateId,captured,t,intentKey,intent);
   const binding={...t,expectedRevision:intent.expectedRevision,operationId:intent.operationId};
   const request=commitAction==='save'&&intent.admittedPayloadCommit===true
    ?{...binding,intentDigest:intent.intentDigest,commitAdmittedPayload:true}
    :{...binding,payload:captured,workingBase:capturedBase};
   try{
    const receipt=exact(await this.client.request('POST','/v1/domain-state/'+commitAction,request));
    if(receipt.persisted!==true||receipt.operationId!==intent.operationId||receipt.intentDigest!==intent.intentDigest||canonical(receipt.slotIdentity)!==canonical(t)||receipt.revision!==intent.expectedRevision+1)throw Object.assign(Error('WORKING_STATE_SAVE_RECEIPT_INVALID'),{receipt});
    let current;
    if(receipt.confirmationProtocol==='cep.domain.confirm.v1'){
     const digest=independentDigest??(this.domain==='visualize'?await this.client.payloadDigest(captured):await domainWorkingSnapshotDigest(captured));
     if(digest!==receipt.digest)throw Object.assign(Error('WORKING_STATE_SAVE_PAYLOAD_DIGEST_MISMATCH'),{receipt});
     const confirmed=await this.client.request('POST','/v1/domain-state/confirm',{...t,operationId:intent.operationId,expectedRevision:intent.expectedRevision,revision:receipt.revision,intentDigest:intent.intentDigest,digest});
     if(confirmed?.settledStatus==='COMMITTED_SUPERSEDED'&&confirmed.currentStateMatches===false){intent.status='COMMITTED_SUPERSEDED';throw Object.assign(Error('WORKING_STATE_CURRENT_READBACK_REQUIRED'),{receipt:confirmed,dirtyPayloadRetained:true});}
     if(confirmed?.ok!==true||confirmed.confirmed!==true||confirmed.readback!==true||confirmed.persisted!==true||confirmed.found!==true||confirmed.settledStatus!=='COMMITTED_CURRENT'||confirmed.confirmationProtocol!=='cep.domain.confirm.v1'||canonical(confirmed.slotIdentity)!==canonical(t)||confirmed.operationId!==intent.operationId||confirmed.intentDigest!==intent.intentDigest||confirmed.revision!==receipt.revision||confirmed.currentRevision!==receipt.revision||confirmed.digest!==digest||confirmed.currentStateMatches!==true)throw Object.assign(Error(confirmed?.code||'WORKING_STATE_CURRENT_READBACK_REQUIRED'),{receipt:confirmed,dirtyPayloadRetained:true});
     // Independently hash-matched exact wire bytes. Keep the already detached
     // local payload; do not download, clone and decode the same body again.
     current={ok:true,state:'READY',revision:confirmed.revision,digest:confirmed.digest,slotIdentity:t,payload:captured};
    }else{
    const op=exact(await this.client.request('GET','/v1/domain-state/operation?'+new URLSearchParams({...t,operationId:intent.operationId})));current=exact(await this.client.request('GET','/v1/domain-state/read?'+new URLSearchParams(t)));
    if(canonical(op.slotIdentity)!==canonical(t)||op.found!==true||op.persisted!==true||op.operationId!==intent.operationId||op.intentDigest!==intent.intentDigest||op.revision!==receipt.revision||op.digest!==receipt.digest||current.revision!==receipt.revision||current.digest!==receipt.digest||!sameDomainWorkingSnapshots(current.payload,captured)||canonical(current.slotIdentity)!==canonical(t)||op.currentStateMatches!==true){
     if(op.found===true&&op.currentStateMatches===false){
      const settled=exact(await this.client.request('POST','/v1/domain-state/settle',{...t,operationId:intent.operationId,status:'COMMITTED_SUPERSEDED'}));
      if(settled.persisted!==true||settled.operationId!==intent.operationId||canonical(settled.slotIdentity)!==canonical(t)||settled.status!=='COMMITTED_SUPERSEDED')throw Error('WORKING_INTENT_SETTLEMENT_REQUIRED');
      intent.status='COMMITTED_SUPERSEDED';
     }
     throw Object.assign(Error('WORKING_STATE_CURRENT_READBACK_REQUIRED'),{receipt,operation:op,dirtyPayloadRetained:true});
    }
    const settled=exact(await this.client.request('POST','/v1/domain-state/settle',{...t,operationId:intent.operationId,status:'COMMITTED_CURRENT'}));if(settled.persisted!==true||settled.operationId!==intent.operationId||canonical(settled.slotIdentity)!==canonical(t)||settled.status!=='COMMITTED_CURRENT')throw Error('WORKING_INTENT_SETTLEMENT_REQUIRED');
    }
    if((versions.get(versionKey)||0)>receipt.revision)throw Error('WORKING_SAVE_LOCAL_GENERATION_STALE');versions.set(versionKey,receipt.revision);const key=canonical([stateId,slotKind]);this.readEpochs.set(key,(this.readEpochs.get(key)||0)+1);this.operationIntents.delete(intentKey);if(slotKind==='COMMITTED')this.baselines.set(stateId,{...current,payload:captureDomainWorkingSnapshot(current.payload)});
    if(commitAction==='save'&&slotKind==='COMMITTED')this.releaseSpatialAcknowledgement(stateId,intent.operationId);
    return {...receipt,currentRevision:receipt.revision,currentStateMatches:true,readback:true,historicalReplay:false};
   }catch(error){
    if(intent.status==='COMMITTED_SUPERSEDED')throw error;
    const details=(error       ).receipt||{},code=String(details.code||(error       ).message||'');
    // A fenced retry is a known rejected operation, just like the original CAS
    // conflict. Retain that knowledge so an explicit fresh read can authorize
    // rebasing; treating it as unknown would permanently trap this intent.
    const status=/REVISION_CONFLICT|OPERATION_CONFLICT|OPERATION_FENCED/.test(code)?'CONFLICT':'OUTCOME_UNKNOWN';
    intent.status=status;
    if(status==='OUTCOME_UNKNOWN'&&commitAction==='save'&&slotKind==='COMMITTED')this.retainSpatialAcknowledgement(stateId,intent);
    try{await this.client.request('POST','/v1/domain-state/settle',{...t,operationId:intent.operationId,status})}catch{}
    throw error;
   }
  })();
 }
 async reconcileMerge(stateId       ,local    ,{base=this.baselines.get(stateId),validate,binding=null,guard=()=>true,merge=mergeWorkingState}    ={}){
  if(!base||typeof validate!=='function')throw Error('WORKING_MERGE_OWNER_VALIDATOR_REQUIRED');
  const captured=clone(local),original=clone(base);await this.pending.catch(()=>undefined);const remote=await this.read(stateId),merged=merge(original.payload,captured,remote.payload);
  // Preserve the complete local side through the same official recovery owner.
  const recovery=await this.preserve(stateId,captured,{operation:'RECOVERY_POINT_ONLY',binding});
  if(!merged.ok)return {ok:false,code:'WORKING_MERGE_CONFLICT',base:original,remote,local:captured,conflicts:merged.conflicts,recoveryRevision:recovery.revision,mergePolicy:merged.policy||'STABLE_ID_THREE_WAY',draftRetained:true};
  try{validate(merged.payload);}catch(error){return {ok:false,code:'WORKING_MERGE_CONFLICT',base:original,remote,local:captured,requiresWholeVersionChoice:true,conflicts:[{path:'',kind:'OWNER_VALIDATION_CONFLICT',local:captured,remote:remote.payload,reason:String(error.message||error)}],recoveryRevision:recovery.revision,draftRetained:true};}if(!guard())return {ok:false,code:'WORKING_MERGE_LOCAL_CHANGED',draftRetained:true,recoveryRevision:recovery.revision};
  const receipt=await this.save(stateId,merged.payload);return {...receipt,merged:true,mergedPayload:clone(merged.payload),mergeBaseRevision:original.revision,mergeRemoteRevision:remote.revision,mergePolicy:merged.policy||'STABLE_ID_THREE_WAY',recoveryRevision:recovery.revision};
 }
 async readPublished(identity    ){return exact(await this.client.request('GET','/v1/domain-state/published?'+new URLSearchParams({domain:this.domain,objectId:identity.objectId,revisionId:identity.revisionId})));}
 async reconcileSave(stateId       ,payload    ,workingBase    =null,{slotKind='COMMITTED',allowHistoricalCapturedState=false}    ={}){
  const captured=captureDomainWorkingSnapshot(payload),base=clone(workingBase);
  await this.pending.catch(()=>undefined);const t=this.identity(stateId,slotKind),{key}=await this.intentIdentity({...t,payload:captured,workingBase:base}),intent=this.operationIntents.get(key);
  if(!intent)return {ok:false,knownNotCommitted:true,code:'WORKING_SAVE_NOT_DISPATCHED'};
  return this.reconcileSaveIntent(stateId,captured,t,key,intent,allowHistoricalCapturedState);
 }
         async reconcileSaveIntent(stateId       ,payload    ,t                                                 ,key       ,intent    ,allowHistoricalCapturedState=false){
  const op=exact(await this.client.request('GET','/v1/domain-state/operation?'+new URLSearchParams({...t,operationId:intent.operationId})));
  if(canonical(op.slotIdentity)!==canonical(t))throw Error('WORKING_RECONCILIATION_IDENTITY_REQUIRED');
  if(op.found===false){
   const status=intent.status==='CONFLICT'?'CONFLICT':'KNOWN_NOT_COMMITTED';
   const settled=exact(await this.client.request('POST','/v1/domain-state/settle',{...t,operationId:intent.operationId,status}));if(settled.persisted!==true||settled.operationId!==intent.operationId||canonical(settled.slotIdentity)!==canonical(t)||settled.status!==status)throw Error('WORKING_INTENT_SETTLEMENT_REQUIRED');
   // A negative operation receipt proves absence, not authority to rebase stale content.
   // Keep the original revision until a deliberate fresh read and semantic restore.
   if(status!=='CONFLICT')this.operationIntents.delete(key);return {ok:false,knownNotCommitted:true,status,code:status==='CONFLICT'?'WORKING_STATE_REVISION_CONFLICT':'WORKING_SAVE_KNOWN_NOT_COMMITTED',operationId:intent.operationId,currentRevision:op.currentRevision,revisionConflict:status==='CONFLICT'||op.currentRevision!==intent.expectedRevision};
  }
  const current=await this.read(stateId,null,t.slotKind,true);
  if(op.persisted===true&&op.currentStateMatches===false&&op.operationId===intent.operationId&&op.intentDigest===intent.intentDigest&&op.revision===intent.expectedRevision+1&&current.revision>op.revision){
   const status='COMMITTED_SUPERSEDED',settled=exact(await this.client.request('POST','/v1/domain-state/settle',{...t,operationId:intent.operationId,status}));
   if(settled.persisted!==true||settled.operationId!==intent.operationId||canonical(settled.slotIdentity)!==canonical(t)||settled.status!==status)throw Error('WORKING_INTENT_SETTLEMENT_REQUIRED');
   intent.status=status;
   if(allowHistoricalCapturedState){
    const historical=await this.read(stateId,op.revision,t.slotKind,true);
    if(historical.ok!==true||historical.digest!==op.digest||!sameDomainWorkingSnapshots(historical.payload,payload))throw Error('WORKING_RECONCILIATION_HISTORICAL_PAYLOAD_MISMATCH');
    this.operationIntents.delete(key);if(t.slotKind==='COMMITTED')this.releaseSpatialAcknowledgement(stateId,intent.operationId);
    return {...op,ok:true,persisted:false,persistedCapturedState:true,readback:true,reconciled:true,currentStateMatches:false,historicalReplay:true};
   }
   // The historical write is now known, while the newer current payload and
   // unsaved local input remain distinct. Do not report current-save success.
   throw Error('WORKING_RECONCILIATION_CURRENT_READBACK_REQUIRED');
  }
  if(op.persisted!==true||op.currentStateMatches!==true||op.operationId!==intent.operationId||op.intentDigest!==intent.intentDigest||op.revision!==intent.expectedRevision+1||current.revision!==op.revision||current.digest!==op.digest||!sameDomainWorkingSnapshots(current.payload,payload))throw Error('WORKING_RECONCILIATION_CURRENT_READBACK_REQUIRED');
  const settled=exact(await this.client.request('POST','/v1/domain-state/settle',{...t,operationId:intent.operationId,status:'COMMITTED_CURRENT'}));if(settled.persisted!==true||settled.operationId!==intent.operationId||canonical(settled.slotIdentity)!==canonical(t)||settled.status!=='COMMITTED_CURRENT')throw Error('WORKING_INTENT_SETTLEMENT_REQUIRED');
  this.operationIntents.delete(key);if(t.slotKind==='COMMITTED')this.releaseSpatialAcknowledgement(stateId,intent.operationId);return {...op,readback:true,reconciled:true};
 }
 async preserve(stateId       ,payload    ,{operation='AUTOSAVE_DRAFT_ONLY',binding=null,resolution=undefined,committedReceipt=null}    ={}){
  if(!['AUTOSAVE_DRAFT_ONLY','RECOVERY_POINT_ONLY'].includes(operation))throw Error('WORKING_DRAFT_OPERATION_REQUIRED');
  if(resolution!==undefined&&(resolution!=='DISCARDED'||operation!=='AUTOSAVE_DRAFT_ONLY'||payload!==null))throw Error('WORKING_DRAFT_RESOLUTION_INVALID');
  const captured=captureDomainWorkingSnapshot(payload),pins=clone(binding),slotKind=operation==='AUTOSAVE_DRAFT_ONLY'?'DRAFT':'RECOVERY';
  // The envelope and its COMMITTED base are captured at serialized dispatch,
  // after earlier writes from this client have settled. The provider still
  // fences an intervening external writer; no stale payload is blindly rebased.
  const work=this.pending.catch(()=>undefined).then(async()=>{
   if(!this.versions.has(stateId))await this.read(stateId);await this.read(stateId,null,slotKind,false,false);
   const baseRevision=this.versions.get(stateId),envelope={schema:'cep.domain.draft.v1',domain:this.domain,baseStateId:stateId,baseRevision,operation,binding:pins,payload:captured,...(resolution?{resolution}:{}),authorityMutation:false,formalTransition:false};
   const baseline=this.baselines.get(stateId),sourceCommitted=resolution===undefined&&committedReceipt?.confirmationProtocol==='cep.domain.confirm.v1'&&committedReceipt?.readback===true&&committedReceipt?.persisted===true&&committedReceipt.revision===baseRevision&&baseline?.revision===baseRevision&&baseline.digest===committedReceipt.digest&&sameDomainWorkingSnapshots(baseline.payload,captured)?committedReceipt:null;
   const receipt=await this.dispatchSave(stateId,captureSharedWorkingSnapshot(envelope,{cacheCanonical:false}),{stateId,revision:baseRevision},{slotKind,sourceCommitted});
   const result={...receipt,preserved:receipt.persisted===true&&receipt.currentStateMatches===true,operation,baseRevision,draftStored:slotKind==='DRAFT',recoveryRecorded:slotKind==='RECOVERY',explicitSave:false,authorityMutation:false,formalTransition:false};
   if(result.preserved&&result.readback===true&&typeof result.digest==='string'&&result.digest)this.verifiedPreservations.set(result,{stateId,slotKind,operation,captured,pins,revision:result.revision,digest:result.digest});
   return result;
  });this.pending=work;return work;
 }
 verifiedPreservations=new WeakMap();
 async confirmPreservedReadback(stateId,receipt,payload,{operation,binding}){
  const proof=this.verifiedPreservations.get(receipt),slotKind=operation==='AUTOSAVE_DRAFT_ONLY'?'DRAFT':'RECOVERY';
  // dispatchSave already performed a complete independent payload read and compared
  // its exact immutable value with the admitted envelope. Recheck the current slot
  // identity, revision and digest rather than downloading that same large value again.
  if(!proof||proof.stateId!==stateId||proof.slotKind!==slotKind||proof.operation!==operation||receipt.revision!==proof.revision||receipt.digest!==proof.digest||!sameDomainWorkingSnapshots(proof.captured,payload)||canonical(proof.pins)!==canonical(binding))return false;
  const current=await this.read(stateId,null,slotKind,true,false);
  if(typeof current.digest!=='string'||!current.digest)return false;
  if(current.state!=='READY'||current.revision!==proof.revision||current.digest!==proof.digest||canonical(current.slotIdentity)!==canonical(this.identity(stateId,slotKind)))throw Error('WORKING_PRESERVE_READBACK_REQUIRED');
  return true;
 }
          restoredDrafts=new Set        ();
          restoredEmptyBases=new Map            ();
 async readWorking(stateId       ,options    ={}){
  const receipt=await this.readWorkingSnapshot(stateId,options);
  if(options.recoveryRevision==null){
   if(receipt.restoredFrom==='AUTOSAVE_DRAFT_ONLY'){
    this.restoredDrafts.add(stateId);
    if(receipt.revision===0&&typeof options.emptySnapshot==='function'&&!this.restoredEmptyBases.has(stateId))
     this.restoredEmptyBases.set(stateId,captureDomainWorkingSnapshot(options.emptySnapshot()));
   }else{
    this.restoredDrafts.delete(stateId);
    this.restoredEmptyBases.delete(stateId);
   }
  }
  return options.ownedSnapshot?receipt:publicWorkingReceipt(receipt);
 }
         async readWorkingSnapshot(stateId       ,{binding=undefined,recoveryRevision=null}    ={}){
  if(recoveryRevision!==null&&(!Number.isSafeInteger(recoveryRevision)||recoveryRevision<1))throw Error('WORKING_STATE_REVISION_INVALID');
  const expectedSlot=recoveryRevision===null?'DRAFT':'RECOVERY',draftKey=canonical([stateId,expectedSlot]);
  // Only current-slot reads can advance its cache. Historical recovery is a
  // projection and must never rewind the baseline for the next live write.
  const draftEpoch=recoveryRevision===null?(this.readEpochs.get(draftKey)||0)+1:null;
  if(draftEpoch!==null)this.readEpochs.set(draftKey,draftEpoch);
  const key=canonical([stateId,'COMMITTED']),epoch=(this.readEpochs.get(key)||0)+1;this.readEpochs.set(key,epoch);
  const snapshot=exact(await this.client.request('GET','/v1/domain-state/snapshot?'+new URLSearchParams({domain:this.domain,stateId,recoveryMetadataOnly:'true',...(this.domain!=='visualize'&&recoveryRevision===null?{compactEqualDraft:'true'}:{}),...(recoveryRevision===null?{}:{recoveryRevision:String(recoveryRevision)})}))),baseline=snapshot.committed,draft=snapshot.draft;
  if(snapshot.atomicSnapshot!==true||!baseline?.ok||!draft?.ok||canonical(snapshot.slotIdentity)!==canonical(this.identity(stateId))||canonical(baseline.slotIdentity)!==canonical(this.identity(stateId))||canonical(draft.slotIdentity)!==canonical(this.identity(stateId,expectedSlot))||!Number.isSafeInteger(baseline.revision)||baseline.revision<0||!Number.isSafeInteger(draft.revision)||draft.revision<0)throw Error('WORKING_SNAPSHOT_IDENTITY_INVALID');
  if(recoveryRevision!==null&&(draft.state==='READY'?draft.revision!==recoveryRevision:draft.state!=='EMPTY'||draft.revision!==0))throw Error('WORKING_SNAPSHOT_REVISION_INVALID');
  const slotKey=this.versionKey(stateId,expectedSlot),previousDraft=this.slotVersions.get(slotKey);
  if(epoch!==this.readEpochs.get(key)||(this.versions.has(stateId)&&baseline.revision<this.versions.get(stateId) )||draftEpoch!==null&&(draftEpoch!==this.readEpochs.get(draftKey)||previousDraft!==undefined&&draft.revision<previousDraft))throw Error('WORKING_SNAPSHOT_STALE');
  // The provider may omit only a byte-proven equal nested draft payload
  // from the same atomic current COMMITTED snapshot. Restore its original
  // envelope before running the ordinary binding/conflict/recovery logic.
  if(draft.payloadReference!==undefined){
   const ref=draft.payloadReference,e=draft.payload;
   if(this.domain==='visualize'||recoveryRevision!==null||baseline.state!=='READY'||draft.state!=='READY'||!ref||ref.protocol!=='cep.domain.snapshot.equal-committed.v1'||ref.sourceRevision!==baseline.revision||ref.sourceDigest!==baseline.digest||ref.draftDigest!==draft.digest||!/^[a-f0-9]{64}$/.test(ref.sourceDigest||'')||!/^[a-f0-9]{64}$/.test(ref.draftDigest||'')||!e||e.baseRevision!==baseline.revision||Object.hasOwn(e,'payload'))throw Error('WORKING_SNAPSHOT_PAYLOAD_REFERENCE_INVALID');
   draft.payload={...e,payload:baseline.payload};delete draft.payloadReference;
  }
  this.versions.set(stateId,baseline.revision);this.baselines.set(stateId,{...baseline,payload:captureDomainWorkingSnapshot(baseline.payload)});if(draftEpoch!==null)this.slotVersions.set(slotKey,draft.revision);
  if(['enterprise','labs','scenarios'].includes(this.domain)&&baseline.payload?.schema==='cep.demo.working.v1')throw Error('ILLUSTRATIVE_WORKING_STATE_READ_ONLY');
  if(!draft.payload){if(recoveryRevision!==null)throw Error('WORKING_RECOVERY_POINT_NOT_FOUND');return {...baseline,restoredFrom:'EXPLICIT_WORKING_STATE',snapshotEpoch:snapshot.snapshotEpoch};}
  const e=draft.payload;
  if(e.schema!=='cep.domain.draft.v1'||e.domain!==this.domain||e.baseStateId!==stateId||e.authorityMutation!==false||e.formalTransition!==false||e.operation!==(recoveryRevision===null?'AUTOSAVE_DRAFT_ONLY':'RECOVERY_POINT_ONLY'))throw Error('WORKING_DRAFT_IDENTITY_MISMATCH');
  if(e.resolution==='DISCARDED'){if(recoveryRevision!==null||e.payload!==null)throw Error('WORKING_DRAFT_RESOLUTION_INVALID');return {...baseline,state:'WORKING_DRAFT_DISCARDED',restoredFrom:'EXPLICIT_WORKING_STATE',historicalDraftPreserved:true,snapshotEpoch:snapshot.snapshotEpoch};}
  if(e.resolution!==undefined)throw Error('WORKING_DRAFT_RESOLUTION_INVALID');
  // Autosave preserves the exact committed capture as a recoverable draft.
  // Reopening that identical generation is clean, rather than a new unsaved edit.
  if(recoveryRevision===null&&baseline.state==='READY'&&e.baseRevision===baseline.revision&&(binding===undefined||canonical(binding)===canonical(e.binding))&&sameDomainWorkingSnapshots(e.payload,baseline.payload))return {...baseline,restoredFrom:'EXPLICIT_WORKING_STATE',historicalDraftPreserved:true,snapshotEpoch:snapshot.snapshotEpoch};
  if(e.baseRevision!==baseline.revision&&sameDomainWorkingSnapshots(e.payload,baseline.payload))return {...baseline,restoredFrom:'EXPLICIT_WORKING_STATE',historicalDraftPreserved:true,snapshotEpoch:snapshot.snapshotEpoch};
  if(e.baseRevision!==baseline.revision)return {...baseline,state:'STALE_DRAFT_CONFLICT',committed:baseline,conflictingDraft:draft,rejectedDraft:'WORKING_DRAFT_STALE_BASE',restoredFrom:'EXPLICIT_WORKING_STATE',snapshotEpoch:snapshot.snapshotEpoch,choices:['COMPARE','RESTORE_AS_NEW_DRAFT','DISCARD'],requiresExplicitResolution:true};
  if(binding!==undefined&&canonical(e.binding)!==canonical(binding))throw Error('WORKING_DRAFT_SOURCE_BINDING_MISMATCH');
  const immutable=baseline.payload?.publishedRevisions;if(immutable&&canonical((e.payload?.publishedRevisions||[]).slice(0,immutable.length))!==canonical(immutable))throw Error('WORKING_DRAFT_PUBLISHED_LINEAGE_MISMATCH');
  return {...baseline,payload:e.payload,draftRevision:draft.revision,restoredFrom:e.operation,snapshotEpoch:snapshot.snapshotEpoch,explicitSave:false,authorityMutation:false,formalTransition:false};
 }
  /** Explicitly adjudicate a stale autosave without mutating the canonical COMMITTED slot.
   * The original stale revision stays in the append-only DRAFT history.
   */
  async resolveStaleDraft(stateId       ,{choice,binding=undefined,ownedSnapshot=false}    ={}){
   if(!['COMPARE','RESTORE_AS_NEW_DRAFT','DISCARD'].includes(choice))throw Error('WORKING_STALE_CHOICE_REQUIRED');
   const conflict=await this.readWorking(stateId,{binding,ownedSnapshot});
   if(conflict.state!=='STALE_DRAFT_CONFLICT'||!conflict.requiresExplicitResolution)throw Error('WORKING_STALE_CONFLICT_NOT_CURRENT');
   const previous=conflict.conflictingDraft,envelope=previous.payload;
   if(binding!==undefined&&canonical(binding)!==canonical(envelope.binding))throw Error('WORKING_DRAFT_SOURCE_BINDING_MISMATCH');
   if(choice==='COMPARE')return {ok:true,choice,mutated:false,committed:ownedSnapshot?conflict.committed:clone(conflict.committed),draft:ownedSnapshot?previous:clone(previous),baseRevision:envelope.baseRevision,currentRevision:conflict.committed.revision,snapshotEpoch:conflict.snapshotEpoch};
   const {payload:previousPayload,...metadata}=envelope,next={...clone(metadata),baseRevision:conflict.committed.revision,payload:choice==='DISCARD'?null:ownedSnapshot?previousPayload:clone(previousPayload)};
   delete next.resolution;
   if(choice==='DISCARD'){next.payload=null;next.resolution='DISCARDED';}
   // CAS on both the DRAFT slot and its COMMITTED base occurs inside the
   // existing provider transaction; an intervening writer cannot be hidden.
   const stored=await this.save(stateId,ownedSnapshot?captureSharedWorkingSnapshot(next,{cacheCanonical:false}):next,{stateId,revision:conflict.committed.revision},{slotKind:'DRAFT'});
   const latest=await this.readWorking(stateId,{binding,ownedSnapshot});
   if(latest.state==='STALE_DRAFT_CONFLICT'||latest.snapshotEpoch===conflict.snapshotEpoch||!stored.readback||stored.revision!==previous.revision+1)throw Error('WORKING_STALE_RESOLUTION_READBACK_REQUIRED');
   if(choice==='DISCARD'){
    if(latest.state!=='WORKING_DRAFT_DISCARDED'||!sameDomainWorkingSnapshots(latest.payload,conflict.committed.payload))throw Error('WORKING_DRAFT_DISCARD_READBACK_FAILED');
   }else if(latest.restoredFrom!=='AUTOSAVE_DRAFT_ONLY'||!sameDomainWorkingSnapshots(latest.payload,envelope.payload))throw Error('WORKING_STALE_RESTORE_READBACK_FAILED');
   return {ok:true,choice,persisted:true,workingOnly:true,formalTransition:false,authorityMutation:false,committedRevision:conflict.committed.revision,draftRevision:stored.revision,historicalDraftPreserved:true,workingState:latest};
  }
  recoveryHistory(stateId       ){return this.history(stateId,'RECOVERY');}
}

/** Scheduling is shared; the adapter supplies its authoritative working projection and restore gate. */
const bindings=new Set     ();
export function bindDomainWorkingPersistence({adapter,client=adapter.persistence,stateId='current',initialCommitted=!client.restoredDrafts?.has(stateId),snapshot=()=>adapter.workingState(),captureSnapshot=()=>clone(snapshot()),captureSnapshotAsync=captureSnapshot,mutationToken=null,mutationTokenEqual=(a,b)=>a===b,binding=()=>null,mutations=[],preferences=()=>((globalThis       ).CEPFoundation?.preferences?.values?.()||{}),onReceipt=null,onCommitted=null,disposePrevious=true,hydrationAdmitted=true,restore=(payload    )=>adapter.restoreWorkingState(payload)}    ){
  if(!client)throw Error('WORKING_STATE_STORAGE_UNAVAILABLE');
  if(disposePrevious)adapter.workingPersistenceBinding?.dispose?.();
  let timer    =null,firstDirtyAt=0,dirty=false,version=0,preservedVersion=0,committedVersion=initialCommitted?0:-1,receipt    =null,pending             =Promise.resolve(),active=true;
  const initialWorkingSnapshot=initialCommitted?captureSnapshot():client.restoredEmptyBases?.get(stateId);
  const originals=new Map            ();
  let activeFlush                  =null,exclusiveSaveCount=0,departureProof    =null;
  const projectSave=(state       )=>{const f=(globalThis       ).CEPFoundation;if(f&&f.consumer===client.domain)f.workspace?.projectSaveLifecycle?.(state);};
  const publish=(r    )=>{if(active){if(r.ok!==false&&Number.isSafeInteger(r.workingStateVersion)&&r.workingStateVersion<committedVersion)return r;receipt=r;adapter.draftPersistence=clone(r);projectSave(r.code==='WORKING_DRAFT_PRESERVATION_DISABLED'?'autosaveOff':r.ok===false?(/CONFLICT/.test(r.code||'')?'conflict':'failed'):r.persisted===true&&r.readback===true?'saved':r.operation==='RECOVERY_POINT_ONLY'?'autosaveOff':'dirty');onReceipt?.(r);}return r;};
  let retryVersion=-1,retryCount=0;
  const flush=async()=>{
    if(!active)return {ok:false,code:'WORKING_BINDING_DISPOSED',preserved:false};
    if(!hydrationAdmitted)return publish({ok:false,preserved:false,code:'SOURCE_HYDRATION_REQUIRED',workingStateRetained:true});
    // Coalesce mutations behind one admitted capture/write. Capturing another
    // huge graph while an earlier ACK is pending only multiplies memory and
    // cannot improve durability. A successful earlier pass drains the latest
    // version; unresolved provider outcomes are retained without write replay.
    if(exclusiveSaveCount){const earlier=await pending;if(!active)return {ok:false,preserved:false,code:"WORKING_BINDING_DISPOSED"};if(!dirty&&preservedVersion>=version&&earlier?.ok===true)return {...earlier,preserved:true};return dirty&&(earlier?.ok===true||earlier?.persistedCapturedState===true)?flush():earlier;}
    if(activeFlush){const earlier=await activeFlush;return active&&dirty&&earlier?.ok===true?flush():earlier;}
    clearTimeout(timer);timer=null;firstDirtyAt=0;if(!dirty){
      // Historical preservation failure is not current authority once the same
      // working generation has been accepted as committed and preserved.
      if(preservedVersion>=version&&committedVersion>=version)return {ok:true,preserved:true,mutated:false,workingStateVersion:version,owner:adapter.owner};
      return {ok:true,...receipt,preserved:preservedVersion>=version,mutated:false};
    }
    const p=preferences(),ops=[];
    if(p.autosave===true)ops.push('AUTOSAVE_DRAFT_ONLY');if(p.recoveryEnabled===true)ops.push('RECOVERY_POINT_ONLY');
    if(!ops.length)return publish({ok:false,preserved:false,code:'WORKING_DRAFT_PRESERVATION_DISABLED',workingStateRetained:true});
    projectSave('saving');const v=version;let pins,snapshotPending;try{pins=clone(binding());snapshotPending=Promise.resolve(captureSnapshotAsync());}catch(error){return publish({ok:false,preserved:false,code:String(error?.message||error),workingStateRetained:true,owner:adapter.owner});}snapshotPending.catch(()=>undefined);
    const work=pending.catch(()=>undefined).then(async()=>{let captured    =null,committed    =null;try{
      captured=await snapshotPending;if(!active)return {ok:false,preserved:false,code:'WORKING_BINDING_DISPOSED'};
      const receipts=[];
      if(p.autosave===true){
        if(!active)return {ok:false,preserved:false,code:'WORKING_BINDING_DISPOSED'};
        if(v!==version)return {ok:true,preserved:false,code:'AUTOSAVE_SUPERSEDED',workingStateRetained:true};
        if(!client.versions.has(stateId))await client.read(stateId);
        committed=await client.save(stateId,captured);
        if(committed?.ok!==true||committed.persisted!==true||committed.readback!==true)throw Error('WORKING_AUTOSAVE_COMMIT_UNCONFIRMED');committedVersion=Math.max(committedVersion,v);
        if(active&&onCommitted){
          const readback=client.baselines?.get(stateId);
          if(readback?.ok!==true||readback.revision!==committed.revision||readback.digest!==committed.digest)throw Error('WORKING_AUTOSAVE_COMMIT_PROJECTION_UNCONFIRMED');
          onCommitted({...readback,readback:true},captured);
        }
      }
      for(const operation of ops){if(!active)return {ok:false,preserved:false,code:'WORKING_BINDING_DISPOSED'};{const admitted=await client.preserve(stateId,captured,{operation,binding:pins,committedReceipt:committed});if(admitted?.ok!==true||admitted?.preserved!==true||!Number.isSafeInteger(admitted.revision)||admitted.revision<0)throw Error('WORKING_PRESERVE_RECEIPT_RECONCILIATION_REQUIRED');if(!await client.confirmPreservedReadback?.(stateId,admitted,captured,{operation,binding:pins})){const stored=await client.read(stateId,null,operation==='AUTOSAVE_DRAFT_ONLY'?'DRAFT':'RECOVERY',true);if(stored?.ok!==true||stored.revision!==admitted.revision||stored.payload?.operation!==operation||!sameDomainWorkingSnapshots(stored.payload?.payload,captured)||canonical(stored.payload?.binding)!==canonical(pins))throw Error('WORKING_PRESERVE_READBACK_REQUIRED');}receipts.push(admitted);}}
      if(active){if(v===version&&!sameDomainWorkingSnapshots(snapshot(),captured))changed();preservedVersion=Math.max(preservedVersion,v);if(v===version)dirty=false;}
      return publish({ok:true,preserved:active&&v===version,owner:adapter.owner,workingStateVersion:v,receipts,committed,operation:p.autosave===true?'AUTOSAVE_COMMIT':'RECOVERY_POINT_ONLY',persisted:!!committed&&active&&v===version,readback:committed?.readback===true,explicitSave:false,formalTransition:false,authorityMutation:false});
    }catch(error){
      // A confirmed current commit is not undone by a failed auxiliary
      // recovery operation. Do not confuse canonical ACK with history.
      if(active&&v===version&&committed?.ok===true&&committed.persisted===true&&committed.readback===true&&committedVersion>=v&&sameDomainWorkingSnapshots(snapshot(),captured)&&canonical(binding())===canonical(pins)){
        dirty=false;preservedVersion=version;
        return publish({ok:true,preserved:true,persisted:true,readback:true,owner:adapter.owner,workingStateVersion:v,committed,operation:'AUTOSAVE_COMMIT',code:'COMMITTED_OPTIONAL_FOLLOWUP_FAILED',followupError:String(error?.message||error)});
      }
      const code=String(error?.message||error);
      if(active&&dirty){
        if(version!==v)schedulePreservation();
        else if(/RUNTIME_TIMEOUT|RUNTIME_UNAVAILABLE|SQLITE_BUSY|OUTCOME_UNKNOWN|TRANSPORT/.test(code)){
          if(retryVersion!==v){retryVersion=v;retryCount=0;}
          if(retryCount<3)schedulePreservation(180*2**retryCount++);
        }
      }
      return publish({ok:false,preserved:false,code,workingStateRetained:true,owner:adapter.owner});
    }});pending=work;activeFlush=work;return work.finally(()=>{if(activeFlush===work)activeFlush=null;});
  };
  const schedulePreservation=(retryDelay=0)=>{clearTimeout(timer);timer=null;if(!active||!dirty||exclusiveSaveCount)return;firstDirtyAt||=Date.now();timer=setTimeout(()=>void flush(),Math.max(retryDelay,Math.min(120,1000-(Date.now()-firstDirtyAt))));};
  const changed=()=>{if(!active)return;departureProof=null;projectSave('dirty');dirty=true;version++;schedulePreservation();};
  const captureDiscardIntent=()=>({editVersion:version,captured:captureSnapshot(),pins:clone(binding())});
  const discardIntentCurrent=intent=>active&&version===intent.editVersion&&sameDomainWorkingSnapshots(snapshot(),intent.captured)&&canonical(binding())===canonical(intent.pins);
  // A domain-specific explicit save and the shared autosave use the same admission queue.
  // Once reserved, new edits stay dirty without launching overlapping writes/readbacks.
  const runExclusiveSave=(task                 ,{resumeNewerEdit=false}={})=>{if(!active)return Promise.resolve({ok:false,code:'WORKING_BINDING_DISPOSED',workingStateRetained:true});if(!hydrationAdmitted)return Promise.resolve({ok:false,code:'SOURCE_HYDRATION_REQUIRED',workingStateRetained:true});exclusiveSaveCount++;clearTimeout(timer);timer=null;let observed    =null;const work=pending.catch(()=>undefined).then(()=>{if(!active)return {ok:false,code:'WORKING_BINDING_DISPOSED',workingStateRetained:true};return task();}).then(result=>{observed=result;return result;},error=>{if(resumeNewerEdit&&error?.message==='WORKING_CANCEL_NEWER_EDIT_RETAINED')observed={resumeDirty:true};throw error;}).finally(()=>{exclusiveSaveCount--;if(!exclusiveSaveCount&&active&&dirty){if(observed?.ok===true||observed?.persistedCapturedState===true||observed?.resumeDirty===true)firstDirtyAt=0;schedulePreservation();}});pending=work;return work;};
  for(const method of new Set        (mutations            )){
    const original=adapter[method];if(typeof original!=='function')throw Error('WORKING_STATE_MUTATION_METHOD_REQUIRED:'+method);
    originals.set(method,original);
    const wrapper=function(...args      ){const identity=()=>mutationToken?mutationToken(method):canonical(snapshot()),before=identity();const reconcile=()=>{if(active&&!mutationTokenEqual(identity(),before))changed();};let result;try{result=original.apply(this,args);}catch(error){reconcile();throw error;}if(result&&typeof result.then==='function')return Promise.resolve(result).then(value=>{reconcile();return value;},error=>{reconcile();throw error;});reconcile();return result;};
    adapter[method]=wrapper;
  }
  // Repeated Save of the same captured working generation joins the admitted write.
  // A different generation retains its own intent and follows the exclusive queue.
  const explicitSaves=new Map                                            ();
  const save=()=>{if(!hydrationAdmitted)return Promise.resolve(publish({ok:false,persisted:false,code:'SOURCE_HYDRATION_REQUIRED',workingStateRetained:true}));const capturedVersion=version;let captured;try{captured=captureSnapshot();}catch(error){return Promise.resolve(publish({ok:false,persisted:false,saveState:'SAVE_FAILED',code:String(error?.message||error),workingStateRetained:true,operation:'EXPLICIT_SAVE_CAPTURE_FAILED'}));}const existing=explicitSaves.get(capturedVersion);if(existing&&sameDomainWorkingSnapshots(existing.captured,captured))return existing.promise;const work=runExclusiveSave(async()=>{if(!active)return {ok:false,persisted:false,saveState:'SAVE_FAILED',code:'WORKING_BINDING_DISPOSED'};projectSave('saving');try{if(!client.versions.has(stateId))await client.read(stateId);const committed=await client.save(stateId,captured);if(committed?.ok!==true||committed.persisted!==true||!Number.isSafeInteger(committed.revision)||committed.revision<1)throw Error('WORKING_SAVE_RECEIPT_RECONCILIATION_REQUIRED');const known=client.baselines?.get(stateId),readback=committed.readback===true&&known?.ok===true&&known.revision===committed.revision&&known.digest===committed.digest&&client.versions.get(stateId)===committed.revision?known:await client.read(stateId);if(readback?.ok===true&&Number.isSafeInteger(readback.revision)&&readback.revision>committed.revision)throw Error('WORKING_SAVE_STALE_ACK');if(readback?.ok!==true||!active||committed.revision!==readback.revision||!sameDomainWorkingSnapshots(readback.payload,captured))throw Error('WORKING_SAVE_EXACT_READBACK_REQUIRED');committedVersion=Math.max(committedVersion,capturedVersion);if(version===capturedVersion&&!sameDomainWorkingSnapshots(snapshot(),captured))changed();if(version===capturedVersion){dirty=false;preservedVersion=version;}return publish({...committed,workingStateVersion:capturedVersion,persisted:version===capturedVersion,saveState:version===capturedVersion?'CURRENT_STATE_SAVED':'EARLIER_SNAPSHOT_SAVED_NEWER_EDITS_PENDING',persistedCapturedState:true,workingStateRetained:version!==capturedVersion,explicitSave:true,readback:true,formalTransition:false,authorityMutation:false});}catch(error){dirty=true;const code=error.message,saveState=/STALE_ACK/.test(code)?'STALE_ACK':/CONFLICT/.test(code)?'CONFLICT':/READBACK|RECONCILIATION|UNKNOWN/.test(code)?'SAVE_UNKNOWN':'SAVE_FAILED';return publish({ok:false,persisted:false,saveState,code,workingStateRetained:true,reconciliationRequired:true});}});const entry={captured,promise:work};explicitSaves.set(capturedVersion,entry);void work.finally(()=>{if(explicitSaves.get(capturedVersion)===entry)explicitSaves.delete(capturedVersion);}).catch(()=>undefined);return work;};
  const departureReady=()=>{
    if(!active)return true;
    if(exclusiveSaveCount||activeFlush)return false;
    if(!dirty&&committedVersion>=version)return true;
    if(!departureProof||departureProof.editVersion!==version||!hydrationAdmitted)return false;
    try{return discardIntentCurrent(departureProof);}catch{return false;}
  };
  const prepareDeparture=async()=>{
    if(!active)return {ok:false,code:'WORKING_BINDING_DISPOSED'};
    if(!dirty&&committedVersion>=version&&!exclusiveSaveCount&&!activeFlush)return {ok:true,preserved:true,mutated:false,committed:true};
    if(!hydrationAdmitted)return {ok:false,code:'SOURCE_HYDRATION_REQUIRED',workingStateRetained:true};
    let intent;try{intent=captureDiscardIntent();}catch(error){return {ok:false,code:String(error?.message||error),workingStateRetained:true};}
    return runExclusiveSave(async()=>{
      if(!discardIntentCurrent(intent))return {ok:false,code:'WORKING_DEPARTURE_NEWER_EDIT_RETAINED',workingStateRetained:true};
      if(!dirty&&committedVersion>=version)return {ok:true,preserved:true,mutated:false,committed:true};
      const p=preferences();
      if(p.autosave!==true&&p.recoveryEnabled!==true)return {ok:false,code:'WORKING_DRAFT_PRESERVATION_DISABLED',workingStateRetained:true};
      try{
        let stored    =null,reopened    =null;
        // An already-admitted draft may be reused only after its exact
        // resumable identity and current conflict base have been observed.
        if(departureProof&&discardIntentCurrent(departureProof)||!dirty&&preservedVersion>=version){
          const previousBase=client.versions?.get(stateId);
          reopened=await client.readWorking(stateId,{binding:intent.pins,ownedSnapshot:true});
          if(reopened.restoredFrom==='AUTOSAVE_DRAFT_ONLY'&&Number.isSafeInteger(reopened.draftRevision)&&sameDomainWorkingSnapshots(reopened.payload,intent.captured))stored={revision:reopened.draftRevision,preserved:true,readback:true};
          else throw Error(previousBase!==undefined&&reopened.revision!==previousBase?'WORKING_DEPARTURE_BASE_ADVANCED':'WORKING_DEPARTURE_DRAFT_CHANGED');
        }
        if(!discardIntentCurrent(intent))throw Error('WORKING_DEPARTURE_NEWER_EDIT_RETAINED');
        if(!stored){stored=await client.preserve(stateId,intent.captured,{operation:'AUTOSAVE_DRAFT_ONLY',binding:intent.pins});reopened=await client.readWorking(stateId,{binding:intent.pins,ownedSnapshot:true});}
        if(stored?.preserved!==true||!Number.isSafeInteger(stored.revision)||stored.revision<1)throw Error('WORKING_DEPARTURE_DRAFT_UNCONFIRMED');
        if(!discardIntentCurrent(intent))throw Error('WORKING_DEPARTURE_NEWER_EDIT_RETAINED');
        if(reopened?.restoredFrom!=='AUTOSAVE_DRAFT_ONLY'||reopened.draftRevision!==stored.revision||!sameDomainWorkingSnapshots(reopened.payload,intent.captured))throw Error('WORKING_DEPARTURE_REOPEN_UNCONFIRMED');
        departureProof={...intent,draftRevision:stored.revision};dirty=false;preservedVersion=version;
        return publish({ok:true,preserved:true,persisted:false,readback:true,recoverableOnReturn:true,owner:adapter.owner,workingStateVersion:version,draftRevision:stored.revision,operation:'AUTOSAVE_DRAFT_ONLY',code:'WORKING_DEPARTURE_DRAFT_PRESERVED'});
      }catch(error){departureProof=null;return {ok:false,code:String(error?.message||error),workingStateRetained:true};}
    });
  };
  const owner={client,stateId,binding,save,captureDiscardIntent,prepareDeparture,departureReady,cancelWorking:async(intent=captureDiscardIntent())=>{
   if(!active)throw Error('WORKING_BINDING_DISPOSED');
   // Cancel applies to the input visible when the user invokes it. A pending
   // autosave must not move that intent boundary past subsequently typed input.
   if(!discardIntentCurrent(intent))throw Error('WORKING_CANCEL_NEWER_EDIT_RETAINED');
   clearTimeout(timer);timer=null;const {captured,editVersion,pins}=intent;
   return runExclusiveSave(async()=>{
   if(!discardIntentCurrent(intent))throw Error('WORKING_CANCEL_NEWER_EDIT_RETAINED');
   if(!dirty&&committedVersion>=version)return {ok:true,state:'NO_UNCOMMITTED_WORKING_INTENT',mutated:false,readback:true};
   const committed=await client.read(stateId),target=clone(committed.payload??initialWorkingSnapshot);
   if(committed?.ok!==true||!Number.isSafeInteger(committed.revision)||target===undefined)throw Error('WORKING_CANCEL_SOURCE_BASE_REQUIRED');
   if(!discardIntentCurrent(intent))throw Error('WORKING_CANCEL_NEWER_EDIT_RETAINED');
   // Explicit discard does not require successful saving of the rejected
   // working content. The committed base and DRAFT retirement remain required.
   let recovery    =null,recoveryError=null;
   if(preferences().recoveryEnabled===true)try{
     const candidate=await client.preserve(stateId,captured,{operation:'RECOVERY_POINT_ONLY',binding:pins});
     const recovered=await client.read(stateId,null,'RECOVERY');
     if(candidate?.ok!==true||candidate.preserved!==true||recovered.revision!==candidate.revision||!sameDomainWorkingSnapshots(recovered.payload?.payload,captured))throw Error('WORKING_CANCEL_RECOVERY_UNCONFIRMED');
     recovery=candidate;
   }catch(error){recoveryError=String(error?.message||error);}
   if(!discardIntentCurrent(intent))throw Error('WORKING_CANCEL_NEWER_EDIT_RETAINED');
   const cancelled=await client.preserve(stateId,null,{operation:'AUTOSAVE_DRAFT_ONLY',binding:pins,resolution:'DISCARDED'});
   const observed=await client.read(stateId,null,'DRAFT');
   if(cancelled?.ok!==true||cancelled.preserved!==true||cancelled.baseRevision!==committed.revision||observed.revision!==cancelled.revision||observed.payload?.baseRevision!==committed.revision||canonical(observed.payload?.binding)!==canonical(pins)||observed.payload?.resolution!=='DISCARDED'||observed.payload?.payload!==null)throw Error('WORKING_CANCEL_READBACK_REQUIRED');
   if(!discardIntentCurrent(intent)){if(active)changed();throw Error('WORKING_CANCEL_NEWER_EDIT_RETAINED');}
   await restore(target);
   if(!active||version!==editVersion){if(active)changed();throw Error('WORKING_CANCEL_NEWER_EDIT_RETAINED');}
   version++;dirty=false;departureProof=null;preservedVersion=version;committedVersion=version;
   firstDirtyAt=0;return publish({ok:true,state:'WORKING_EDITS_CANCELLED',workingOnly:true,canonicalMutation:false,explicitSave:false,recoveryRevision:recovery?.revision??null,recoveryError,draftRevision:cancelled.revision,readback:true});
   },{resumeNewerEdit:true});
  },runExclusiveSave,settle:async()=>{clearTimeout(timer);timer=null;await pending.catch(()=>undefined);},acceptCommittedSnapshot:(captured    )=>{if(active&&sameDomainWorkingSnapshots(snapshot(),captured)){clearTimeout(timer);timer=null;dirty=false;preservedVersion=version;committedVersion=version;return true;}return false;},resolveStale:async(choice       )=>{
   if(!active)throw Error('WORKING_BINDING_DISPOSED');
   if(choice!=='COMPARE'&&(dirty||preservedVersion<version))throw Error('WORKING_LOCAL_EDIT_MUST_BE_PRESERVED_FIRST');
   const before=version,resolved=await client.resolveStaleDraft(stateId,{choice,binding:binding()});
   if(!active||version!==before)throw Error('WORKING_STALE_RESOLUTION_EDIT_RACE');
   if(choice==='RESTORE_AS_NEW_DRAFT'){
    await restore(resolved.workingState.payload);
    changed();
   }
   return resolved;
  },restoreRecovery:async(storageRevision       )=>{if(!active)throw Error('WORKING_BINDING_DISPOSED');const currentVersion=version,receipt=await client.readWorking(stateId,{binding:binding(),recoveryRevision:storageRevision});if(!active||currentVersion!==version)throw Error('WORKING_RECOVERY_EDIT_CONFLICT');if(receipt.restoredFrom!=='RECOVERY_POINT_ONLY')throw Error(receipt.rejectedDraft||'WORKING_RECOVERY_NOT_CURRENT');await restore(receipt.payload);changed();return {...receipt,workingOnly:true,explicitSave:false};},recoveryHistory:()=>client.recoveryHistory(stateId),owner:'DomainWorkingStateClient',adapterOwner:adapter.owner,changed,flush,needsPreservation:()=>active&&(dirty||preservedVersion<version),hasUncommittedChanges:()=>active&&hydrationAdmitted&&committedVersion<version,receipt:()=>clone(receipt),dispose:()=>{if(!active)return;active=false;clearTimeout(timer);timer=null;for(const [method,original] of originals){adapter[method]=original;}bindings.delete(owner);if(adapter.workingPersistenceBinding===owner)adapter.workingPersistenceBinding=null;}};
  bindings.add(owner);adapter.workingPersistenceBinding=owner;return owner;
}
export const domainWorkingStateDepartureReady=()=>[...bindings].every(b=>b.departureReady());
export async function prepareDomainWorkingDeparture(){const receipts=[];for(const b of [...bindings]){try{receipts.push(await b.prepareDeparture());}catch(error){receipts.push({ok:false,code:String(error?.message||error),workingStateRetained:true});}}const ok=domainWorkingStateDepartureReady();return {ok,preserved:ok,receipts};}
export const domainWorkingStateNeedsPreservation=()=>[...bindings].some(x=>x.needsPreservation());
export const domainWorkingStateHasUncommittedChanges=()=>[...bindings].some(x=>x.hasUncommittedChanges());
export function captureDomainDiscardIntents(){return [...bindings].filter(b=>b.hasUncommittedChanges()||b.needsPreservation()).map(b=>({binding:b,intent:b.captureDiscardIntent()}));}
export async function discardDomainWorkingState(targets=captureDomainDiscardIntents()){const receipts=[];for(const {binding:b,intent} of targets){if(!bindings.has(b)||!(b.hasUncommittedChanges()||b.needsPreservation()))continue;try{const receipt=await b.cancelWorking(intent);receipts.push(receipt);if(receipt?.ok!==true)break;}catch(error){receipts.push({ok:false,code:String(error?.message||error),workingStateRetained:true});break;}}const ok=receipts.every(r=>r?.ok===true)&&!domainWorkingStateHasUncommittedChanges()&&!domainWorkingStateNeedsPreservation();return {ok,receipts,...(!ok?{code:receipts.find(r=>r?.ok!==true)?.code||'WORKING_CANCEL_NEWER_EDIT_RETAINED',workingStateRetained:true}:{})};}
export async function flushDomainWorkingState({explicitSave=false}={}){const receipts=[];for(const b of bindings){try{receipts.push(explicitSave&&b.hasUncommittedChanges()?await b.save():await b.flush());}catch(error){receipts.push({ok:false,preserved:false,persisted:false,code:String(error?.message||error),workingStateRetained:true});}}const ok=receipts.every(r=>r?.ok&&(r?.preserved||explicitSave&&r?.persisted&&r?.readback))&&!domainWorkingStateNeedsPreservation()&&(!explicitSave||!domainWorkingStateHasUncommittedChanges());return {ok,preserved:ok,owner:'DomainWorkingStateClient',receipts};}
export class ResultsPersistenceClient{
  client    ;operationIntents=new Map               ();
  constructor(client=createLocalPersistenceClient()){this.client=client;}
  async catalog(){return exact(await this.client.request('GET','/v1/results/catalog'));}
  async admitRun(domain    ,stateId='current'){const flush=domain.runtime.pendingPersistence?await domain.runtime.flushWorkingPersistence?.():undefined;if(flush!==undefined&&(flush?.ok!==true||flush?.persisted!==true||!Number.isSafeInteger(flush?.revision)||flush.revision<1))throw Error('RUN_WORKING_PRESERVATION_REQUIRED');const seal=domain.sealPreview(),manifest=domain.runtime.manifest;if(domain.runtime.production!==true)throw Error('FIXTURE_RESULT_ADMISSION_FORBIDDEN');
   // Capture seal + terminal transition in the existing Runs COMMITTED version history.
   // No new history owner, no new migration, no fabricated historical Run backfill.
   const terminalState=clone(domain.runtime.workingState()),runPersistence=domain.runtime.persistence;
   if(!runPersistence)throw Error('RUN_SOURCE_PERSISTENCE_REQUIRED');
   // A sealed Result pins its original terminal storage revision. Later no-write
   // inspections may refresh transient preflight data without changing sealed facts.
   const priorRef={resultId:seal.id,revisionId:seal.revision,manifestDigest:manifest.digest};
   const existing=await this.client.request('GET','/v1/results/read?'+new URLSearchParams(priorRef));
   if(existing?.ok===true){
    const record=existing.record,source=record?.sourceRunInputRef;
    if(record?.manifestDigest!==manifest.digest||record?.sealed!==true||source?.runId!==seal.runId||source?.runVersion!==seal.runVersion||canonical(record.recordedEvents)!==canonical(seal.events)||record.outcome!==seal.outcome||record.completeness!==seal.completeness||canonical(record.recordedGaps)!==canonical(seal.gaps))throw Error('RUN_SEAL_EXISTING_IDENTITY_CONFLICT');
    const historical=await runPersistence.read('current',source.storageRevision);
    if(historical?.ok!==true||historical.revision!==source.storageRevision||historical.digest!==source.storageDigest||historical.payload?.runId!==seal.runId||canonical(historical.payload?.sealedReceipt)!==canonical(seal))throw Error('RUN_SEAL_ORIGINAL_SOURCE_READBACK_REQUIRED');
    return {ok:true,persisted:true,record:clone(record),ref:priorRef,digest:existing.digest,readback:true,currentResultIdentityMatches:true,idempotentReplay:true,originalSourceRevisionPreserved:true};
   }
   let current;
   try{current=await runPersistence.read('current');}
   catch(error){
    if(error?.message!=='WORKING_STATE_READ_STALE')throw error;
    current=await runPersistence.read('current');
   }
   const terminalCommit=canonical(current.payload)===canonical(terminalState)?{...current,persisted:true}:await runPersistence.save('current',terminalState);
   if(terminalCommit?.ok!==true||terminalCommit.persisted!==true||!Number.isSafeInteger(terminalCommit.revision)||terminalCommit.revision<1)
    throw Error('RUN_TERMINAL_SOURCE_READBACK_REQUIRED');
   // Results pin this exact terminal revision even when another presentation refreshes the current slot.
   const terminalRead=await runPersistence.read('current',terminalCommit.revision);
   if(terminalRead?.ok!==true||terminalRead.revision!==terminalCommit.revision||terminalRead.digest!==terminalCommit.digest||canonical(terminalRead.payload)!==canonical(terminalState)||canonical(domain.runtime.workingState())!==canonical(terminalState))throw Error('RUN_TERMINAL_SOURCE_READBACK_REQUIRED');
   const native=manifest.mode==='NATIVE_DEVICE';
   const record={resultId:seal.id,revisionId:seal.revision,manifestDigest:manifest.digest,sealed:true,recordedEvents:structuredClone(seal.events),outcome:seal.outcome,completeness:seal.completeness,recordedGaps:structuredClone(seal.gaps),schemaVersion:'cep.sealed-result.v1',comparatorVersion:'cep.result-compare.v1',comparable:{outcome:{label:'Outcome',type:'string',value:seal.outcome},completeness:{label:'Completeness',type:'string',value:seal.completeness},eventCount:{label:'Events',type:'number',value:seal.events.length}},sourceRunInputRef:{runId:seal.runId,runVersion:seal.runVersion,manifestId:manifest.id,manifestDigest:manifest.digest,storageRevision:terminalRead.revision,storageDigest:terminalRead.digest,...(native?{stateId}:{})},label:native?'Native device Run':'Internal simulation',provenanceRefs:[],limitations:native?['NATIVE_DEVICE_LIFECYCLE_OBSERVATIONS']:['INTERNAL_SIMULATION_ONLY'],provenance:{kind:native?'CURRENT_NATIVE_DEVICE':'CURRENT_INTERNAL_SIMULATION',externalAuthority:false}};const ref={resultId:record.resultId,revisionId:record.revisionId,manifestDigest:record.manifestDigest};
   const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(record))));
   const expectedDigest=[...bytes].map(v=>v.toString(16).padStart(2,'0')).join('');
   let receipt    ,reconciledFromUnknown=false;
   try{
    receipt=exact(await this.client.request('POST','/v1/results/admit',{record}));
    if(receipt.persisted!==true||receipt.digest!==expectedDigest)throw Object.assign(Error('RUN_SEAL_DURABLE_RECEIPT_INVALID'),{receipt});
   }catch(error){
    // Immutable Result identity is a durable idempotency key. A thrown response
    // may occur after commit; do not start the next run until exact readback.
    if((error       ).message==='RUN_SEAL_DURABLE_RECEIPT_INVALID')throw error;
    reconciledFromUnknown=true;
    receipt={ok:true,persisted:true,digest:expectedDigest};
   }
   let observed    ;
   try{observed=exact(await this.client.request('GET','/v1/results/read?'+new URLSearchParams(ref)));}
   catch(error){throw Object.assign(Error('RUN_SEAL_OUTCOME_UNCONFIRMED'),{ref,expectedDigest,commitError:String((error       ).message),workingStateRetained:true});}
   if(observed.digest!==expectedDigest||canonical(observed.record)!==canonical(record))throw Object.assign(Error('RUN_SEAL_EXACT_READBACK_MISMATCH'),{ref,expectedDigest,observed,workingStateRetained:true});
   return {...receipt,record,ref,readback:true,currentResultIdentityMatches:true,reconciledFromUnknown};}
  async saveAar({ref,expectedRevision,analysis}    ){
    const captured=clone(analysis),capturedRef=clone(ref);
    const identity=canonical({ref:capturedRef,expectedRevision,analysis:captured});
    // A transport failure can follow a durable commit. Retry the identical
    // operation identity rather than generating a second CAS revision.
    let operationId=this.operationIntents.get(identity);
    if(!operationId){operationId=globalThis.crypto.randomUUID();this.operationIntents.set(identity,operationId);}
    let receipt    ,recoveredAfterAckLoss=false,verifiedOperation    =null;
    try{receipt=exact(await this.client.request('POST','/v1/results/aar',{ref:capturedRef,expectedRevision,analysis:captured,operationId}));}
    catch(postError){
      // The server may have committed before the POST acknowledgement vanished.
      // Only the durable operation receipt for THIS exact operation can reconcile it.
      try{verifiedOperation=exact(await this.client.request('GET','/v1/results/operation?'+new URLSearchParams({...capturedRef,operationId})));}
      catch(readError){throw Object.assign(Error('AAR_OUTCOME_UNCONFIRMED'),{postError:String((postError       )?.message||postError),readError:String((readError       )?.message||readError),workingStateRetained:true});}
      if(verifiedOperation.found!==true||verifiedOperation.currentStateMatches!==true)throw Object.assign(Error('AAR_OUTCOME_UNCONFIRMED'),{postError:String((postError       )?.message||postError),operation:verifiedOperation,workingStateRetained:true});
      receipt=verifiedOperation;recoveredAfterAckLoss=true;
    }
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(captured)))),digest=[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
    if(receipt.persisted!==true||receipt.operationId!==operationId||receipt.revision!==expectedRevision+1||receipt.digest!==digest||canonical(receipt.resultRef)!==canonical(capturedRef)||receipt.analysisId!==captured.analysisId||receipt.factMutation!==false||!/^[a-f0-9]{64}$/.test(receipt.sealedFactsDigest||''))throw Error('AAR_EXACT_COMMIT_RECEIPT_INVALID');
    const op=verifiedOperation||exact(await this.client.request('GET','/v1/results/operation?'+new URLSearchParams({...capturedRef,operationId})));
    if(op.found!==true||op.operationId!==operationId||op.digest!==digest||op.revision!==receipt.revision||op.currentStateMatches!==true)throw Object.assign(Error('AAR_CURRENT_READBACK_REQUIRED'),{receipt,operation:op});
    this.operationIntents.delete(identity);
    return {...receipt,currentStateMatches:true,readback:true,recoveredAfterAckLoss};
  }
}

export function registerDomainRecoveryCommand({registry,workspace,currentBinding,refresh=()=>{}}    ){
  const id='working.recovery';if(registry.commands.has(id))return id;
  registry.register(id,'DomainWorkingStateClient','Recover working draft / استرداد مسودة العمل',async()=>{
   const owner=currentBinding();if(!owner)throw Error('WORKING_RECOVERY_SCOPE_REQUIRED');
   const ar=document.documentElement.lang==='ar',escape=(v    )=>String(v).replace(/[&<>"']/g,(c       )=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const latest=await owner.client.readWorking(owner.stateId,{binding:owner.binding()});
   if(latest.state==='STALE_DRAFT_CONFLICT'){
    const message=ar?'تختلف المسودة القديمة عن النسخة المحفوظة. لن تتغير النسخة المحفوظة إلا بأمر حفظ مستقل.':'The older draft differs from committed content. Neither recovery choice performs a committed Save.';
    const body=`<p>${message}</p><p><bdi dir="ltr">${latest.conflictingDraft.payload.baseRevision} → ${latest.committed.revision}</bdi></p><div class="btn-row"><button class="btn" data-stale-choice="COMPARE">${ar?'مقارنة':'Compare'}</button><button class="btn" data-stale-choice="RESTORE_AS_NEW_DRAFT">${ar?'استعادة كمسودة جديدة':'Restore as new draft'}</button><button class="btn" data-stale-choice="DISCARD">${ar?'تجاهل المسودة القديمة':'Discard old draft'}</button></div><pre data-stale-comparison hidden dir="auto"></pre>`;
    workspace.dialog(ar?'تعارض مسودة سابقة':'Stale draft conflict',body,{safeOutside:true,onMount:(root    )=>root.querySelectorAll('[data-stale-choice]').forEach((button    )=>button.onclick=async()=>{
     const choice=button.dataset.staleChoice;
     try{
      const outcome=await owner.resolveStale(choice);
      if(choice==='COMPARE'){
       const compare=root.querySelector('[data-stale-comparison]');compare.hidden=false;
       compare.textContent=JSON.stringify({committed:outcome.committed.payload,draft:outcome.draft.payload.payload},null,2);
       return;
      }
      workspace.closeDialog();refresh();workspace.status(ar?'تم حسم المسودة دون تغيير النسخة المحفوظة':'Draft conflict resolved without changing committed content','info');
     }catch(error){workspace.status((error       ).message,'error');}
    })});
    return {ok:true,state:'STALE_DRAFT_CONFLICT',requiresExplicitResolution:true,choices:latest.choices};
   }
   const history=await owner.recoveryHistory();
   workspace.dialog(ar?'نقاط استرداد العمل':'Working recovery points',history.rows.length?history.rows.map((r    )=>`<p><bdi dir="ltr">${escape(r.updated_at)} · ${r.revision}</bdi><button class="btn" data-working-recovery="${r.revision}">${ar?'استعادة كمسودة':'Restore as draft'}</button></p>`).join(''):`<p>${ar?'لا توجد نقاط استرداد.':'No recovery points.'}</p>`,{safeOutside:true,onMount:(root    )=>root.querySelectorAll('[data-working-recovery]').forEach((node    )=>node.onclick=async()=>{try{await owner.restoreRecovery(Number(node.dataset.workingRecovery));workspace.closeDialog();refresh();workspace.status(ar?'استعيدت مسودة العمل':'Working draft restored','info');}catch(error){workspace.status((error       ).message,'error');}})});return history;
  },()=>!!currentBinding()||'WORKING_RECOVERY_SCOPE_REQUIRED');return id;
}
