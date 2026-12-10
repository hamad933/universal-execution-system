// Actual isolated Windows HTTP/SQLite proof. No integrity scans or original DB.
import {createHash,randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {DatabaseSync} from 'node:sqlite';
import {decodeIndependentPayload} from '../stack/local-runtime/persistence/structured-revision-storage.mjs';
import {createLocalPersistenceClient} from '../dist/adapters/persistence/local-persistence-client.js';
import {DomainWorkingStateClient,bindDomainWorkingPersistence,captureSharedWorkingSnapshot,sameDomainWorkingSnapshots} from '../dist/adapters/persistence/domain-state-client.js';
import {canonicalDomainWorkingState,admitDetachedWorkingSnapshot} from '../dist/adapters/persistence/working-snapshot.js';
const port=Number(process.argv[2]||4174),prefix='cep-perf-'+randomUUID();
const check=(name,value)=>{if(!value)throw Error('PERFORMANCE_PROOF:'+name);};
const hash=value=>createHash('sha256').update(canonicalDomainWorkingState(value)).digest('hex');
const traceClient=({legacy=false}={})=>{
 const mode={legacy,legacyPreservation:false,fullAdmission:false,fullSnapshot:false};
 const records=[];
 const local=createLocalPersistenceClient({port,fetchImpl:async(url,opts)=>{
   const path=new URL(url).pathname,start=performance.now(),bytes=typeof opts.body==='string'?Buffer.byteLength(opts.body):0;
   // Match LocalPersistenceClient's native Node transport: never reuse an
   // idle socket after a multi-second large-snapshot preparation.
   let response;
   try{response=await fetch(url,{...opts,headers:{...opts.headers,connection:'close'}});}
   catch(error){console.log('PERF_TRANSPORT_FAILURE',JSON.stringify({path,method:opts.method,bytes,cause:error?.cause?.code||null,message:error?.cause?.message||error.message,clientRss:process.memoryUsage().rss}));throw error;}
   records.push({method:opts.method,path,requestBytes:bytes,responseBytes:Number(response.headers.get('content-length')||0),headersMs:performance.now()-start,status:response.status});
   return response;
 }});
 const raw=local.request.bind(local);
 local.request=async(method,path,body,options)=>{
   if(mode.fullAdmission&&['/v1/domain-state/intent-from-delta','/v1/domain-state/intent-from-tree-delta'].includes(path))return {ok:false,httpStatus:404,code:'NOT_FOUND'};
   if(mode.legacyPreservation&&path==='/v1/domain-state/intent-from-committed')return {ok:false,httpStatus:404,code:'NOT_FOUND'};
   if(mode.fullSnapshot&&method==='GET'&&path.startsWith('/v1/domain-state/snapshot?'))path=path.replace('&compactEqualDraft=true','');
   const result=await raw(method,path,body,options);
   if(mode.legacy&&method==='POST'&&path==='/v1/domain-state/save'&&result.ok){const {confirmationProtocol,...old}=result;return old;}
   return result;
 };
 return {local,records,mode};
};
const metric=(records,ms)=>({ms:Math.round(ms),requests:records.length,requestBytes:records.reduce((n,r)=>n+r.requestBytes,0),responseBytes:records.reduce((n,r)=>n+r.responseBytes,0),paths:records.map(r=>r.path.split('/').at(-1))});
const run=async(trace,work)=>{const start=trace.records.length,t=performance.now(),result=await work();return {result,metric:metric(trace.records.slice(start),performance.now()-t)};};
const quantiles=values=>{const sorted=[...values].sort((a,b)=>a-b);return {n:sorted.length,p50Ms:sorted[Math.floor((sorted.length-1)*.5)],p95Ms:sorted[Math.ceil(sorted.length*.95)-1],maxMs:sorted.at(-1)};};
const raw=traceClient(),request=(method,path,body)=>raw.local.request(method,path,body);
const saveRaw=async(t,payload,expectedRevision)=>{
 const operationId=randomUUID(),intent=await request('POST','/v1/domain-state/intent',{...t,payload,expectedRevision,workingBase:null,operationId});
 check('admitted-intent',intent.ok&&intent.persisted);
 const receipt=await request('POST','/v1/domain-state/save',{...t,expectedRevision,operationId,intentDigest:intent.intentDigest,commitAdmittedPayload:true});
 check('save-admitted',receipt.ok&&receipt.persisted&&receipt.digest===hash(payload));
 return {...t,operationId,expectedRevision,revision:receipt.revision,intentDigest:intent.intentDigest,digest:receipt.digest};
};
const confirm=input=>request('POST','/v1/domain-state/confirm',input);
const small={domain:'enterprise',stateId:prefix+'-fence',slotKind:'COMMITTED'};
const original={schema:'cep.enterprise.working.v1',domain:'enterprise',externalAuthority:false,version:1,revisionId:'local-proof',enterpriseId:'isolated-topology',twinId:null,authoring:'DRAFT',dirty:true,validationSeal:null,pendingPublication:null,publicationIdentity:null,baseline:{status:'UNAVAILABLE',id:null,revision:null,digest:null},baselines:[],twinBinding:'DETACHED',selection:{kind:'none',id:null},receipts:[],revisionLineage:[],publishedRevisions:[],relationState:{version:1,canonicalProductTruth:false,nodes:[],records:[]},spatialPresentation:{}};
const first=await saveRaw(small,original,0);
const wrong=await confirm({...first,digest:'0'.repeat(64)});check('wrong-independent-digest-denied',!wrong.ok);
const second=await saveRaw(small,{...original,version:2},1);
const obsolete=await confirm(first);check('superseded-not-saved',obsolete.ok===false&&obsolete.currentStateMatches===false&&obsolete.settledStatus==='COMMITTED_SUPERSEDED');
const good=await confirm(second);check('exact-current-confirmation',good.ok&&good.confirmed&&good.readback&&good.currentStateMatches&&good.settledStatus==='COMMITTED_CURRENT');
const replay=await confirm(second);check('idempotent-confirmation-no-extra-version',replay.ok&&replay.revision===2);
const derive={...small,slotKind:'DRAFT',expectedRevision:0,operationId:randomUUID(),sourceRevision:2,sourceDigest:second.digest,sourceOperationId:second.operationId,sourceIntentDigest:second.intentDigest,operation:'AUTOSAVE_DRAFT_ONLY',binding:{source:'proof'}};
const deriveBad=await request('POST','/v1/domain-state/intent-from-committed',{...derive,sourceDigest:'0'.repeat(64)});
check('derived-preservation-wrong-source-rejected',!deriveBad.ok);
const deriveOld=await request('POST','/v1/domain-state/intent-from-committed',{...derive,sourceRevision:1,sourceDigest:first.digest,sourceOperationId:first.operationId,sourceIntentDigest:first.intentDigest});
check('derived-preservation-superseded-source-rejected',!deriveOld.ok);
const derivedIntent=await request('POST','/v1/domain-state/intent-from-committed',derive);check('derived-preservation-intent-admitted',derivedIntent.ok&&derivedIntent.persisted);
const derivedSlot={...small,slotKind:'DRAFT'},derivedSave=await request('POST','/v1/domain-state/save',{...derivedSlot,expectedRevision:0,operationId:derive.operationId,intentDigest:derivedIntent.intentDigest,commitAdmittedPayload:true});
const expectedDerived={schema:'cep.domain.draft.v1',domain:small.domain,baseStateId:small.stateId,baseRevision:2,operation:'AUTOSAVE_DRAFT_ONLY',binding:derive.binding,payload:{...original,version:2},authorityMutation:false,formalTransition:false};
check('derived-preservation-exact-envelope',derivedSave.ok&&derivedSave.digest===hash(expectedDerived));
check('derived-preservation-confirmed',(await confirm({...derivedSlot,operationId:derive.operationId,expectedRevision:0,revision:1,intentDigest:derivedIntent.intentDigest,digest:derivedSave.digest})).confirmed===true);
// Opt-in equal-draft wire compaction retains the exact original envelope
// and does not change existing clients, binding checks or stale drafts.
const snapshotPath='/v1/domain-state/snapshot?'+new URLSearchParams({domain:small.domain,stateId:small.stateId,recoveryMetadataOnly:'true'});
const fullSnapshot=await request('GET',snapshotPath),compactSnapshot=await request('GET',snapshotPath+'&compactEqualDraft=true');
check('compact-reopen-exact-reference',compactSnapshot.draft.payloadReference?.protocol==='cep.domain.snapshot.equal-committed.v1'&&!Object.hasOwn(compactSnapshot.draft.payload,'payload')&&compactSnapshot.snapshotEpoch===fullSnapshot.snapshotEpoch);
check('compact-reopen-exact-envelope',sameDomainWorkingSnapshots({...compactSnapshot.draft.payload,payload:compactSnapshot.committed.payload},fullSnapshot.draft.payload)&&hash({...compactSnapshot.draft.payload,payload:compactSnapshot.committed.payload})===fullSnapshot.draft.digest&&fullSnapshot.draft.payloadReference===undefined);
const compactClient=new DomainWorkingStateClient('enterprise',raw.local);
const clean=await compactClient.readWorking(small.stateId,{ownedSnapshot:true,binding:{source:'proof'}});
check('compact-reopen-clean',clean.restoredFrom==='EXPLICIT_WORKING_STATE'&&sameDomainWorkingSnapshots(clean.payload,{...original,version:2}));
let badBinding=false;try{await compactClient.readWorking(small.stateId,{binding:{source:'wrong'}})}catch(error){badBinding=error.message==='WORKING_DRAFT_SOURCE_BINDING_MISMATCH'}check('compact-reopen-binding-rejected',badBinding);
const history=await request('GET','/v1/domain-state/history?'+new URLSearchParams(small));check('no-duplicate-revision',history.rows.length===2);
const stale=await request('POST','/v1/domain-state/save',{...small,expectedRevision:1,payload:original,operationId:randomUUID()});check('stale-cas-denied',!stale.ok&&stale.code==='WORKING_STATE_REVISION_CONFLICT');
// Exact compact admission: malformed, stale and mismatched reconstruction
// must not create a durable intent or advance the current slot.
const nextSmall={...original,version:3,selection:{kind:'object',id:'gateway'},proofField:{label:'new'},temporary:'exact'};
delete nextSmall.twinId;
const deltaInput={...small,expectedRevision:2,operationId:randomUUID(),baseDigest:second.digest,targetDigest:hash(nextSmall),set:{version:3,selection:nextSmall.selection,proofField:nextSmall.proofField,temporary:nextSmall.temporary},remove:['twinId']};
const deltaRequest=body=>request('POST','/v1/domain-state/intent-from-delta',body);
for(const [label,override] of [['stale',{expectedRevision:1}],['wrong-base',{baseDigest:'0'.repeat(64)}],['wrong-target',{targetDigest:'0'.repeat(64)}],['overlap',{remove:['version']}],['absent-remove',{remove:['does-not-exist']}],['duplicate-remove',{remove:['twinId','twinId']}],['oversize',{set:{text:'x'.repeat(65537)}}]]){
 const rejected=await deltaRequest({...deltaInput,...override,operationId:randomUUID()});
 check('delta-reject-'+label,!rejected.ok);
}
const beforeDelta=await request('GET','/v1/domain-state/history?'+new URLSearchParams(small));check('delta-negative-no-revision',beforeDelta.rows.length===2);
const deltaIntent=await deltaRequest(deltaInput);check('delta-exact-admission',deltaIntent.ok&&deltaIntent.persisted&&deltaIntent.expectedRevision===2);
const deltaReceipt=await request('POST','/v1/domain-state/save',{...small,expectedRevision:2,operationId:deltaInput.operationId,intentDigest:deltaIntent.intentDigest,commitAdmittedPayload:true});
check('delta-exact-commit',deltaReceipt.ok&&deltaReceipt.revision===3&&deltaReceipt.digest===hash(nextSmall));
check('delta-exact-confirm',(await confirm({...small,operationId:deltaInput.operationId,expectedRevision:2,revision:3,intentDigest:deltaIntent.intentDigest,digest:deltaReceipt.digest})).confirmed===true);
const deltaRead=await request('GET','/v1/domain-state/read?'+new URLSearchParams(small));check('delta-exact-full-readback',sameDomainWorkingSnapshots(deltaRead.payload,nextSmall)&&!Object.hasOwn(deltaRead.payload,'twinId'));
const staleSnapshot=await request('GET',snapshotPath+'&compactEqualDraft=true');
check('compact-reopen-stale-draft-kept-full',staleSnapshot.draft.payloadReference===undefined&&sameDomainWorkingSnapshots(staleSnapshot.draft.payload,expectedDerived));
const staleClient=await compactClient.readWorking(small.stateId,{ownedSnapshot:true,binding:{source:'proof'}});
check('compact-reopen-stale-conflict-retained',staleClient.state==='STALE_DRAFT_CONFLICT'&&sameDomainWorkingSnapshots(staleClient.conflictingDraft.payload,expectedDerived));
const raceTarget={...nextSmall,version:4};
const raceInput={...small,expectedRevision:3,operationId:randomUUID(),baseDigest:deltaReceipt.digest,targetDigest:hash(raceTarget),set:{version:4},remove:[]};
const raceIntent=await deltaRequest(raceInput);check('delta-race-admitted',raceIntent.ok&&raceIntent.persisted);
const winner=await saveRaw(small,{...nextSmall,version:5},3);
const lost=await request('POST','/v1/domain-state/save',{...small,expectedRevision:3,operationId:raceInput.operationId,intentDigest:raceIntent.intentDigest,commitAdmittedPayload:true});
check('delta-race-cas-retained',!lost.ok&&lost.code==='WORKING_STATE_REVISION_CONFLICT');
check('delta-winner-retained',(await request('GET','/v1/domain-state/read?'+new URLSearchParams(small))).digest===winner.digest);
// Nested admission: edits are typed, disjoint, bounded, exact and CAS fenced.
const nestedTarget={...nextSmall,version:6,proofField:{label:'nested-edit',list:[{id:'a',label:'A'},{id:'b',label:'B'}]},selection:{kind:'object',id:'gateway'}};
const nestedSeed=await saveRaw(small,nestedTarget,4);
const nestedNext=structuredClone(nestedTarget);nestedNext.proofField.list[1].label='changed';delete nestedNext.proofField.label;nestedNext.version=7;
const treeInput={...small,expectedRevision:5,operationId:randomUUID(),baseDigest:nestedSeed.digest,targetDigest:hash(nestedNext),edits:[{op:'set',path:['proofField','list',1,'label'],value:'changed'},{op:'remove',path:['proofField','label']},{op:'set',path:['version'],value:7}]};
const treeRequest=body=>request('POST','/v1/domain-state/intent-from-tree-delta',body);
for(const [label,override] of [
 ['wrong-target',{targetDigest:'0'.repeat(64)}],['stale',{expectedRevision:4}],['wrong-base',{baseDigest:'0'.repeat(64)}],
 ['duplicate',{edits:[treeInput.edits[0],treeInput.edits[0]]}],['overlap',{edits:[{op:'set',path:['proofField'],value:{}},treeInput.edits[0]]}],
 ['array-remove',{edits:[{op:'remove',path:['proofField','list',0]}]}],['array-overrun',{edits:[{op:'set',path:['proofField','list',2],value:'x'}]}],
 ['wrong-path-type',{edits:[{op:'set',path:['proofField','list','0','label'],value:'x'}]}],
 ['missing-owner',{edits:[{op:'set',path:['absent','x'],value:1}]}],['inherited-owner',{edits:[{op:'set',path:['constructor','prototype','bad'],value:1}]}],
 ['oversize',{edits:[{op:'set',path:['proofField','label'],value:'x'.repeat(65537)}]}]
]){
 const rejected=await treeRequest({...treeInput,...override,operationId:randomUUID()});check('tree-delta-reject-'+label,!rejected.ok);
}
check('tree-delta-negative-no-revision',(await request('GET','/v1/domain-state/read?'+new URLSearchParams(small))).revision===5);
const treeIntent=await treeRequest(treeInput);check('tree-delta-admitted',treeIntent.ok&&treeIntent.persisted);
const treeCommit=await request('POST','/v1/domain-state/save',{...small,expectedRevision:5,operationId:treeInput.operationId,intentDigest:treeIntent.intentDigest,commitAdmittedPayload:true});
check('tree-delta-exact-commit',treeCommit.ok&&treeCommit.digest===hash(nestedNext)&&treeCommit.revision===6);
check('tree-delta-confirm',(await confirm({...small,operationId:treeInput.operationId,expectedRevision:5,revision:6,intentDigest:treeIntent.intentDigest,digest:treeCommit.digest})).confirmed===true);
check('tree-delta-independent-reopen',sameDomainWorkingSnapshots((await request('GET','/v1/domain-state/read?'+new URLSearchParams(small))).payload,nestedNext));
// Exercise the actual shared client including the encoded Visualize wire,
// a real DRAFT/RECOVERY envelope and independent stored readback.
const vTrace=traceClient(),visual=new DomainWorkingStateClient('visualize',vTrace.local),vid=prefix+'-visual';
const visualPayload={schema:'cep.visualize.working.v1',domain:'visualize',externalAuthority:false,nodes:[{id:'n1',name:'Gateway',type:'Router',x:50,y:50,visualizeRepresentation:true},{id:'n2',name:'Monitoring',type:'Service',x:250,y:50,visualizeRepresentation:true}],edges:[{id:'e1',source:'n1',target:'n2',type:'canvas-only'}],camera:{x:0,y:0,zoom:1},selection:['n1'],history:[],future:[]};
await visual.read(vid);const vr=await run(vTrace,()=>visual.save(vid,visualPayload));
check('visual-real-codec-digest-confirm',vr.result.readback&&vr.result.confirmationProtocol==='cep.domain.confirm.v1'&&vr.metric.requests===3);
const reopened=await visual.read(vid,null,'COMMITTED',true);check('visual-exact-logical-roundtrip',sameDomainWorkingSnapshots(reopened.payload,visualPayload));
const pins={source:'isolated-map',revision:'local'};
for(const operation of ['AUTOSAVE_DRAFT_ONLY','RECOVERY_POINT_ONLY']){
 const preservation=await visual.preserve(vid,visualPayload,{operation,binding:pins,committedReceipt:vr.result});
 check('visual-'+operation+'-preserved',preservation.preserved&&preservation.readback&&await visual.confirmPreservedReadback(vid,preservation,visualPayload,{operation,binding:pins}));
}
// Meaningful, distinct authored topology objects, service endpoints, network
// interfaces and edges; no repeated filler string used to reach the workload.
const types=['Router','Switch','Firewall','Database','Workstation','Application','Service','Security Control','Identity Service','Monitoring Service'];
const nodes=[],records=[];
for(let i=0;i<32768;i++){
 const site=i%128,rack=(i>>>7)%32,unit=(i>>>12)%42,id='asset-'+i,kind=types[i%types.length],address='10.'+(site+1)+'.'+rack+'.'+(1+i%253);
 const interfaces=Array.from({length:4},(_,j)=>({id:id+'-nic-'+j,name:'eth'+j,address:'10.'+(site+1)+'.'+((rack+j)%255)+'.'+(1+(i+j)%253),network:'site-'+site+'-vlan-'+(100+(rack+j)*4),mtu:j?1500:9000,role:j===0?'management':j===1?'application':'replication',adminState:(i+j)%19===0?'down':'up',bandwidthMbps:j?1000:10000}));
 const services=Array.from({length:8},(_,j)=>({id:id+'-svc-'+j,name:['telemetry','dns','identity','configuration','backup','events','health','control'][j],protocol:j===1?'udp':'tcp',port:[443,53,636,8443,9443,6514,9100,830][j],endpoint:address,dependency:'service-'+((i+j*31)%2048),zone:'zone-'+(site%16),authPolicy:(i+j)%3?'mutual-tls':'managed-token',health:(i+j)%23===0?'degraded':'ready',observedAt:'2026-12-07T'+String((i+j)%24).padStart(2,'0')+':00:00Z'}));
 nodes.push({id,name:kind+' '+site+'-'+rack+'-'+unit+'-'+i,type:kind,classification:'SIMULATION_LOCAL',source:'isolated-performance-topology',x:(i%256)*160,y:Math.floor(i/256)*110,interfaces,services,environment:site%3?'development':'lab',assetTag:'LAB-'+site+'-'+i,networkZone:'zone-'+(site%16),lifecycle:'active',controls:{owner:'team-'+(i%64),patchGroup:'ring-'+(i%8),logging:'local',retentionDays:30+(i%12)*7}});
 if(i){records.push({id:'link-'+i,source:'asset-'+(i-1),target:id,type:'connects',direction:'directed',classification:'SIMULATION_LOCAL',status:'configured',label:'uplink '+i,metadata:{site,bandwidthMbps:1000+(i%4)*1000,zone:'zone-'+(site%16)}});}
}
const large=admitDetachedWorkingSnapshot({...original,relationState:{version:1,canonicalProductTruth:false,nodes,records}});
const logicalBytes=Buffer.byteLength(canonicalDomainWorkingState(large));
check('at-least-50-MiB-real-logical-payload',logicalBytes>=50*1024*1024);
console.log('PERF_WORKLOAD',JSON.stringify({domain:'enterprise',logicalBytes,nodes:nodes.length,relations:records.length,provider:'ISOLATED_WINDOWS_SQLITE',scope:'SHARED_DOMAIN_CLIENT_AND_PROVIDER_NOT_HEADFUL_GUI'}));
// A single real state/client avoids retaining two expanded 100 MB graphs
// simultaneously. Every generation has the same topology size and one changed
// selection; alternate protocol order so neither route owns all cold samples.
const newTrace=traceClient(),newClient=new DomainWorkingStateClient('enterprise',newTrace.local),newId=prefix+'-matched';
await newClient.read(newId);
const samples={full:[],incremental:[]};let last;
// Seed the same large state before measuring either three-request route.
const seed=await newClient.save(newId,large);check('delta-benchmark-seed',seed.readback&&seed.revision===1);
const order=['full','incremental','incremental','full','full','incremental'];
for(let generation=1;generation<=order.length;generation++){
 last=captureSharedWorkingSnapshot({...large,version:generation,selection:{kind:'object',id:'asset-'+generation},revisionId:'local-proof-'+generation},{cacheCanonical:false});
 const name=order[generation-1];newTrace.mode.fullAdmission=name==='full';
 globalThis.gc?.();
 const measured=await run(newTrace,()=>newClient.save(newId,last));
 check(name+'-exact-commit-'+generation,measured.result.persisted&&measured.result.readback&&measured.result.revision===generation+1&&measured.result.digest===hash(last));
 check(name+'-request-count-'+generation,measured.metric.requests===3);
 check(name+'-admission-route-'+generation,measured.metric.paths.includes(name==='full'?'intent':'intent-from-delta'));
 samples[name].push(measured.metric);console.log('PERF_SAVE',JSON.stringify({route:name,generation,...measured.metric,clientRss:process.memoryUsage().rss}));
}
newTrace.mode.legacy=false;newTrace.mode.fullAdmission=false;
{
 const end=await newClient.read(newId,null,'COMMITTED',true);
 check('independent-full-current-readback',end.revision===order.length+1&&sameDomainWorkingSnapshots(end.payload,last));
}
globalThis.gc?.();
const totals=Object.fromEntries(Object.entries(samples).map(([name,list])=>[name,{...quantiles(list.map(x=>x.ms)),requests:list.reduce((a,b)=>a+b.requests,0),responseBytes:list.reduce((a,b)=>a+b.responseBytes,0),requestBytes:list.reduce((a,b)=>a+b.requestBytes,0)}]));
check('incremental-upload-amplification-removed',totals.incremental.requestBytes<totals.full.requestBytes/100);
console.log('PERF_COMPARISON',JSON.stringify({sameRunner:true,sameProvider:true,baseline:'FULL_THREE_REQUEST_SAVE_PROTOCOL',optimized:'INCREMENTAL_THREE_REQUEST_SAVE_PROTOCOL',...totals}));
// Real shared autosave scheduler. Preserve DRAFT and COMMITTED, no disabled
// autosave, no shortened workload. Recovery remains separately exercised above.
let active=last,autoReceipt=null;
const adapter={owner:'IsolatedEnterprisePerformanceAdapter',persistence:newClient,workingState:()=>active};
const auto=bindDomainWorkingPersistence({adapter,client:newClient,stateId:newId,snapshot:()=>active,captureSnapshot:()=>active,captureSnapshotAsync:()=>Promise.resolve(active),preferences:()=>({autosave:true,recoveryEnabled:false}),binding:()=>({source:'isolated-performance-topology'}),onReceipt:r=>{autoReceipt=r;}});
try{
 const autosaveSamples=[],reopenSamples=[];
 for(const generation of [8,9]){
  const old=generation===8;newTrace.mode.legacyPreservation=old;newTrace.mode.fullAdmission=old;autoReceipt=null;
  // Change a real nested node and selection after independent readback. The
  // unchanged topology is value-equal, not reference-equal to the baseline.
  const changedNodes=last.relationState.nodes.slice();
  changedNodes[generation]={...changedNodes[generation],name:'Updated topology asset '+generation};
  active=captureSharedWorkingSnapshot({...last,relationState:{...last.relationState,nodes:changedNodes},version:generation,revisionId:'local-proof-'+generation,selection:{kind:'object',id:'asset-'+generation}},{cacheCanonical:false});
  const start=newTrace.records.length,t=performance.now();auto.changed();
  const deadline=Date.now()+120000;while(!autoReceipt&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
  check('scheduled-autosave-durable-'+generation,autoReceipt?.ok&&autoReceipt.persisted&&autoReceipt.readback&&autoReceipt.committed.revision===generation&&!auto.hasUncommittedChanges()&&autoReceipt.receipts.some(r=>r.draftStored&&r.preserved));
  const measured={logicalBytes,...metric(newTrace.records.slice(start),performance.now()-t),committed:generation,draftPreserved:true,route:old?'full-commit-and-draft':'nested-delta-and-derived-draft'};
  autosaveSamples.push(measured);console.log('PERF_AUTOSAVE',JSON.stringify(measured));
  newTrace.mode.fullSnapshot=old;
  const reopened=await run(newTrace,()=>newClient.readWorking(newId,{ownedSnapshot:true,binding:{source:'isolated-performance-topology'}}));
  const read=reopened.result;
  check('autosave-exact-clean-reopen-'+generation,read.revision===generation&&read.restoredFrom==='EXPLICIT_WORKING_STATE'&&sameDomainWorkingSnapshots(read.payload,active));
  reopenSamples.push({...reopened.metric,route:old?'full-snapshot':'exact-equal-draft-reference'});
  console.log('PERF_REOPEN',JSON.stringify(reopenSamples.at(-1)));
  globalThis.gc?.();
 }
 check('nested-autosave-eliminates-both-large-uploads',autosaveSamples[1].requestBytes<autosaveSamples[0].requestBytes*0.01&&autosaveSamples[1].paths.includes('intent-from-tree-delta')&&autosaveSamples[1].paths.includes('intent-from-committed'));
 check('compact-reopen-eliminates-duplicate-response',reopenSamples[0].responseBytes>logicalBytes&&reopenSamples[1].responseBytes<reopenSamples[0].responseBytes*0.55);
 console.log('PERF_AUTOSAVE_COMPARISON',JSON.stringify({baseline:autosaveSamples[0],optimized:autosaveSamples[1]}));
 console.log('PERF_REOPEN_COMPARISON',JSON.stringify({baseline:reopenSamples[0],optimized:reopenSamples[1]}));
}finally{auto.dispose();}
// A real provider commit with deliberately lost client ACK must retain a
// bounded intent key and reconcile an equal independently detached payload.
const lostId=prefix+'-fingerprint-lost-ack',lostTrace=traceClient(),lostClient=new DomainWorkingStateClient('enterprise',lostTrace.local);
await lostClient.read(lostId);
const transport=lostTrace.local.request.bind(lostTrace.local);
let lostAck=true;
lostTrace.local.request=async(method,path,body,options)=>{
 const r=await transport(method,path,body,options);
 if(lostAck&&method==='POST'&&path==='/v1/domain-state/save'&&r.ok){lostAck=false;return {ok:false,code:'RUNTIME_TIMEOUT'};}
 return r;
};
const lostPayload={...original,relationState:{...large.relationState,nodes:nodes.slice(0,768),records:records.slice(0,767)}};
let failed=false;try{await lostClient.save(lostId,lostPayload)}catch(error){failed=error.message==='RUNTIME_TIMEOUT';}
check('fingerprint-real-lost-ack-retained',failed&&!lostAck&&lostClient.operationIntents.size===1);
const keys=[...lostClient.operationIntents.keys()];
check('fingerprint-key-bounded',keys[0].length<1024);
const notDispatched=await lostClient.reconcileSave(lostId,{...lostPayload,version:999});
check('fingerprint-distinct-input-not-reconciled',notDispatched.code==='WORKING_SAVE_NOT_DISPATCHED');
const reordered=Object.fromEntries(Object.entries(structuredClone(lostPayload)).reverse());
const recovered=await lostClient.reconcileSave(lostId,reordered);
check('fingerprint-equal-detached-reconciles-exactly',recovered.ok&&recovered.reconciled&&recovered.digest===hash(lostPayload)&&lostClient.operationIntents.size===0);
const exactHistory=await lostClient.history(lostId);
check('fingerprint-no-duplicate-version',exactHistory.rows.length===1);
console.log('PASS_BOUNDED_WORKING_INTENT_LOST_ACK',JSON.stringify({keyCharacters:keys[0].length,logicalBytes:Buffer.byteLength(canonicalDomainWorkingState(lostPayload)),exactReconciliation:true}));
// A separate read-only connection inspects only the just-written isolated
// fixture rows; never scan, modify or open the Owner's operational database.
const fixturePath=process.argv[3];
check('isolated-fixture-path-required',typeof fixturePath==='string'&&/[\\/]CEP_RELEASE_CI_[0-9a-f]+[\\/]cep\.sqlite$/i.test(fixturePath));
const probeId='cep-demo-v1-'+prefix+'-preservation',probeClient=new DomainWorkingStateClient('enterprise',raw.local);
const probePayload={...original,relationState:{...large.relationState,nodes:nodes.slice(0,768),records:records.slice(0,767)}};
const probeBytes=Buffer.byteLength(canonicalDomainWorkingState(probePayload));
check('preservation-probe-compressible-size',probeBytes>=1048576);
await probeClient.read(probeId);
const probeSave=await probeClient.save(probeId,probePayload);
check('preservation-probe-committed',probeSave.readback===true);
for(const operation of ['AUTOSAVE_DRAFT_ONLY','RECOVERY_POINT_ONLY']){
 const binding={source:'preservation-byte-proof',operation,nested:{payload:'not the committed body'}},saved=await probeClient.preserve(probeId,probePayload,{operation,binding,committedReceipt:probeSave});
 check('compact-current-'+operation,saved.preserved&&saved.readback&&await probeClient.confirmPreservedReadback(probeId,saved,probePayload,{operation,binding}));
 const slotKind=operation==='AUTOSAVE_DRAFT_ONLY'?'DRAFT':'RECOVERY';
 const read=await request('GET','/v1/domain-state/read?'+new URLSearchParams({domain:'enterprise',stateId:probeId,slotKind}));
 const old=await request('GET','/v1/domain-state/read?'+new URLSearchParams({domain:'enterprise',stateId:probeId,slotKind,storageRevision:String(read.revision)}));
 check('compact-current-historical-'+slotKind,read.ok&&old.ok&&sameDomainWorkingSnapshots(read.payload,old.payload)&&sameDomainWorkingSnapshots(read.payload.payload,probePayload)&&hash(read.payload)===read.digest&&read.digest===old.digest);
 const list=await request('GET','/v1/domain-state/list?'+new URLSearchParams({domain:'enterprise',slotKind}));
 check('compact-demo-prefix-list-'+slotKind,list.ok&&list.rows.some(row=>row.state_id===probeId&&row.digest===read.digest&&row.editability==null));
}
// The large equal-envelope header contains a nested payload marker in its
// binding. Only the exact top-level committed body can qualify a reference.
const probeSnapshot='/v1/domain-state/snapshot?'+new URLSearchParams({domain:'enterprise',stateId:probeId,compactEqualDraft:'true',recoveryMetadataOnly:'true'});
const equalProbe=await request('GET',probeSnapshot);
check('large-equal-draft-header-exact',equalProbe.ok&&equalProbe.draft.payloadReference?.protocol==='cep.domain.snapshot.equal-committed.v1'&&equalProbe.draft.payload.binding.nested.payload==='not the committed body'&&hash({...equalProbe.draft.payload,payload:equalProbe.committed.payload})===equalProbe.draft.digest);
const modifiedProbe={...probePayload,version:12345};
const diverged=await probeClient.preserve(probeId,modifiedProbe,{operation:'AUTOSAVE_DRAFT_ONLY',binding:{source:'different-same-revision',nested:{payload:'not equal'}}});
check('large-different-draft-preserved',diverged.preserved&&diverged.readback);
const unequalProbe=await request('GET',probeSnapshot);
check('large-same-base-different-draft-full-fallback',unequalProbe.ok&&!unequalProbe.draft.payloadReference&&sameDomainWorkingSnapshots(unequalProbe.draft.payload.payload,modifiedProbe)&&hash(unequalProbe.draft.payload)===unequalProbe.draft.digest&&unequalProbe.draft.payload.baseRevision===unequalProbe.committed.revision);
console.log('PASS_EQUAL_DRAFT_SINGLE_DECODE',JSON.stringify({logicalBytes:probeBytes,exactNestedBinding:true,differentSameBaseFallback:true,route:'ACTUAL_WINDOWS_HTTP_SQLITE'}));
const db=new DatabaseSync(fixturePath,{readOnly:true});
try{
 const select=db.prepare('SELECT slot_kind,revision,payload_json,digest FROM domain_working_slots WHERE domain=? AND state_id=? ORDER BY slot_kind');
 const stored=select.all('enterprise',probeId),metrics=[];
 for(const row of stored){
  const decoded=decodeIndependentPayload(row.payload_json),logical=Buffer.byteLength(decoded),physical=Buffer.byteLength(row.payload_json);
  check('exact-stored-'+row.slot_kind,createHash('sha256').update(decoded).digest('hex')===row.digest);
  if(row.slot_kind==='COMMITTED')check('committed-inline-json-preserved',physical===logical&&JSON.parse(row.payload_json).enterpriseId===original.enterpriseId);
  else check('preservation-current-write-amplification-removed-'+row.slot_kind,physical<logical*.75&&row.payload_json.startsWith('cep.structured-payload.deflate.v1:'));
  metrics.push({slotKind:row.slot_kind,logicalBytes:logical,storedBytes:physical});
 }
 check('all-three-exact-slot-rows',stored.length===3);
 const largeDraft=db.prepare("SELECT length(CAST(payload_json AS BLOB)) AS storedBytes,digest FROM domain_working_slots WHERE domain='enterprise' AND state_id=? AND slot_kind='DRAFT'").get(newId);
 check('large-actual-autosave-current-row-compressed',largeDraft?.storedBytes<logicalBytes*.75);
 console.log('PASS_COMPACT_PRESERVATION_CURRENT_STORAGE',JSON.stringify({isolatedReadOnly:true,metrics,largeAutosave:{logicalPayloadBytes:logicalBytes,storedDraftBytes:largeDraft.storedBytes},storageReductionMeasured:true,latencyComparison:'NO_MATCHED_PREVIOUS_STORAGE_ROUTE'}));
}finally{db.close();}
// Long spatial placement histories grow and shrink by a tail, not by replacing
// the full array. Exercise the actual placement owner and durable HTTP/SQLite.
const {storeSpatialPlacement,restoreSpatialPlacementHistory,admitSpatialWorkingPresentation}=await import('../dist/foundation/spatial/working-presentation.js');
const tailId=prefix+'-placement-tail',tailTrace=traceClient(),tailClient=new DomainWorkingStateClient('enterprise',tailTrace.local),tailScope='placement-tail',tailOwner={spatialPresentation:{},authoring:'DRAFT'},tailNodes=nodes.slice(0,512);
const tailPositions=Object.fromEntries(tailNodes.map((n,i)=>[n.id,{x:100+i*3,y:150+i*7}])),tailNode=tailNodes[0].id;
const tailFrame=()=>tailOwner.spatialPresentation[tailScope];
const moveTail=x=>storeSpatialPlacement(tailOwner,tailScope,{positions:{...tailPositions,[tailNode]:{...tailPositions[tailNode],x}},camera:{x:0,y:0,zoom:1}});
moveTail(0);for(let i=1;i<=160;i++)check('tail-seed-placement-'+i,moveTail(i));
const tailPayload=()=>({...original,relationState:{version:1,canonicalProductTruth:false,nodes:tailNodes,records:[]},spatialPresentation:tailOwner.spatialPresentation});
await tailClient.read(tailId);const tailSeed=await tailClient.save(tailId,tailPayload());
check('tail-seed-exact',tailSeed.readback&&tailFrame().history.length===160&&Buffer.byteLength(canonicalDomainWorkingState(tailPayload()))>=1048576);
const tailMetrics=[];
for(const [label,action,x,historyCount,futureCount] of [
 ['append',()=>moveTail(161),161,161,0],
 ['undo',()=>restoreSpatialPlacementHistory(tailOwner,tailScope,false).ok,160,160,1],
 ['redo',()=>restoreSpatialPlacementHistory(tailOwner,tailScope,true).ok,161,161,0],
 ['branch-undo',()=>restoreSpatialPlacementHistory(tailOwner,tailScope,false).ok,160,160,1],
 ['branch',()=>moveTail(2000),2000,161,0]
]){
 check('tail-action-'+label,action());
 check('tail-history-state-'+label,tailFrame().positions[tailNode].x===x&&tailFrame().history.length===historyCount&&tailFrame().future.length===futureCount);
 const expected=tailPayload(),measured=await run(tailTrace,()=>tailClient.save(tailId,expected)),read=await tailClient.read(tailId);
 check('tail-compact-route-'+label,measured.metric.paths.includes('intent-from-tree-delta')&&measured.metric.requestBytes<65536);
 check('tail-exact-readback-'+label,measured.result.readback&&read.digest===hash(expected)&&sameDomainWorkingSnapshots(read.payload,expected));
 tailMetrics.push({label,logicalBytes:Buffer.byteLength(canonicalDomainWorkingState(expected)),...measured.metric});
}
const tailReopened=new DomainWorkingStateClient('enterprise',raw.local),tailRead=await tailReopened.read(tailId),tailRestored={spatialPresentation:admitSpatialWorkingPresentation(tailRead.payload.spatialPresentation),authoring:'DRAFT'};
for(let i=160;i>=0;i--)check('tail-reopened-undo-'+i,restoreSpatialPlacementHistory(tailRestored,tailScope,false).ok&&tailRestored.spatialPresentation[tailScope].positions[tailNode].x===i);
for(let i=1;i<=161;i++)check('tail-reopened-redo-'+i,restoreSpatialPlacementHistory(tailRestored,tailScope,true).ok&&tailRestored.spatialPresentation[tailScope].positions[tailNode].x===(i===161?2000:i));
const tailSlot={domain:'enterprise',stateId:tailId,slotKind:'COMMITTED'},tailHistoryBefore=await tailClient.history(tailId),tailPath=['spatialPresentation',tailScope,'history'];
for(const [label,edits] of [
 ['out-of-bounds',[{op:'tail',path:tailPath,start:162,values:[]}]],
 ['non-array',[{op:'tail',path:['spatialPresentation',tailScope,'camera'],start:0,values:[]}]],
 ['overlap',[{op:'tail',path:tailPath,start:161,values:[]},{op:'set',path:[...tailPath,0,'positions',tailNode,'x'],value:99}]],
 ['wrong-target-digest',[{op:'tail',path:tailPath,start:160,values:[]}]]
]){
 const rejected=await request('POST','/v1/domain-state/intent-from-tree-delta',{...tailSlot,expectedRevision:tailRead.revision,operationId:randomUUID(),baseDigest:tailRead.digest,targetDigest:'0'.repeat(64),edits});
 check('tail-negative-'+label,!rejected.ok);
}
const tailAfterNeg=await tailClient.read(tailId);check('tail-negative-preserves-current',tailAfterNeg.digest===tailRead.digest&&(await tailClient.history(tailId)).rows.length===tailHistoryBefore.rows.length);
console.log('PASS_SPATIAL_HISTORY_TAIL_DELTA',JSON.stringify({frames:161,nodes:tailNodes.length,metrics:tailMetrics,reopenedUndoRedo:322,negativeControls:4,route:'ACTUAL_HTTP_SQLITE'}));
console.log('PASS_SHARED_SAVE_PERFORMANCE',JSON.stringify({logicalBytes,semanticChecks:'wrong digest, stale CAS, supersession, exact compact and nested deltas, typed path rejection, exact equal-draft reopen and stale conflict, concurrent write fencing, idempotent confirmation, Visualize codec, draft and recovery, exact 50+ MiB save and scheduled autosave',fullIntegrityScans:'NOT_RUN',latencySamples:6,route:'ACTUAL_WINDOWS_HTTP_SQLITE_SHARED_CLIENT'}));
