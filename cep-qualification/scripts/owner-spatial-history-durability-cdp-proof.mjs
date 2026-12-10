// Durable placement history through the mounted Labs owner and official provider.
// Structural-removal history is intentionally a live-instance contract; this
// proof exercises the persisted spatial placement history, not a new contract.
export async function runSpatialHistoryDurability({run,navigate}){
 const seed=await run(async()=>{
  const {DomainWorkingStateClient}=await import('/adapters/persistence/domain-state-client.js'),{W03LabDomain}=await import('/adapters/labs/domain.js');
  const stateId='isolated-long-placement-'+crypto.randomUUID(),persistence=new DomainWorkingStateClient('labs'),count=128;
  const tasks=Array.from({length:count},(_,i)=>({id:'task-'+i,title:'History task '+i,nodeType:'action'}));
  const d=new W03LabDomain({definition:{id:stateId,revision:'local-r1',title:'Durable long placement history',tasks,dependencies:[],requiredTools:[],environment:{capabilities:[]}},persistence});
  d.workingStateId=stateId;d.setSpatialPlacement(stateId,{positions:Object.fromEntries(tasks.map((n,i)=>[n.id,{x:40+(i%12)*210,y:80+Math.floor(i/12)*150}])),camera:{x:0,y:0,zoom:1}});
  await persistence.read(stateId);const receipt=await d.saveDraft(stateId);if(receipt?.persisted!==true||receipt.readback!==true)throw Error('LONG_HISTORY_SEED:'+JSON.stringify(receipt));
  return {stateId,count};
 });
 await navigate('labs',seed.stateId);
 const saved=await run(async(seed)=>{
  const f=window.CEPFoundation,d=f.m0Composition.domain,scope=d.definition.id,provider=d.workingPersistenceBinding.client,history=()=>d.spatialPresentation[scope];
  const check=(ok,name,details)=>{if(!ok)throw Error('LONG_HISTORY:'+name+':'+JSON.stringify(details));};
  check(d.workingStateId===seed.stateId&&scope===seed.stateId&&d.definition.tasks.length===seed.count,'mounted-owner',scope);
  f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
  const {sameDomainWorkingSnapshots:equal}=await import('/adapters/persistence/domain-state-client.js');
  const base=structuredClone(history().positions),baseX=base['task-0'].x,n=160,t0=performance.now();
  for(let i=1;i<=n;i++){const frame=history();check(d.setSpatialPlacement(scope,{...frame,positions:{...frame.positions,'task-0':{...base['task-0'],x:baseX+i}}}), 'placement-change',i);}
  const movesMs=performance.now()-t0,frame=history();
  check(frame.history.length===n&&frame.future.length===0&&frame.history.every((v,i)=>v.positions['task-0'].x===baseX+i)&&Object.keys(frame.positions).every(id=>id==='task-0'||JSON.stringify(frame.positions[id])===JSON.stringify(base[id])),'exact-history',frame.history.length);
  const logicalBytes=new TextEncoder().encode(JSON.stringify(d.workingState())).length,t1=performance.now(),receipt=await d.saveDraft(seed.stateId),saveMs=performance.now()-t1;
  const stored=await provider.read(seed.stateId,null,'COMMITTED',true),persisted=stored.payload.spatialPresentation[scope];
  check(receipt?.persisted===true&&receipt.readback===true&&equal(persisted,frame),'committed-exact-history',{receipt:{ok:receipt?.ok,persisted:receipt?.persisted,readback:receipt?.readback,code:receipt?.code},equal:equal(persisted,frame),frames:persisted.history?.length});
  f.preferences.setMany({autosave:true,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
  d.setSpatialPlacement(scope,{...frame,positions:{...frame.positions,'task-0':{...base['task-0'],x:baseX+n+1}}});
  const t2=performance.now(),auto=await d.workingPersistenceBinding.flush(),autosaveMs=performance.now()-t2;
  const committed=await provider.read(seed.stateId,null,'COMMITTED',true),draft=await provider.read(seed.stateId,null,'DRAFT',true),expected=history();
  check(auto?.ok===true&&auto.persisted===true&&auto.readback===true&&equal(committed.payload.spatialPresentation[scope],expected)&&equal(draft.payload.payload.spatialPresentation[scope],expected),'autosave-exact',{auto:auto?.code,frames:expected.history.length,commitRevision:committed.revision,draftRevision:draft.revision});
  return {baseX,frames:n+1,count:seed.count,logicalBytes,movesMs,saveMs,autosaveMs,commitRevision:committed.revision,draftRevision:draft.revision,digest:committed.digest};
 },seed);
 await navigate('labs',seed.stateId);
 const reopened=await run(async(seed,saved)=>{
  const f=window.CEPFoundation,d=f.m0Composition.domain,scope=seed.stateId,frame=()=>d.spatialPresentation[scope],provider=d.workingPersistenceBinding.client;
  const check=(ok,name,details)=>{if(!ok)throw Error('LONG_HISTORY_REOPEN:'+name+':'+JSON.stringify(details));};
  f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
  const read=await provider.read(scope,null,'COMMITTED',true);
  check(d.workingStateId===scope&&frame().history.length===saved.frames&&frame().positions['task-0'].x===saved.baseX+saved.frames&&read.digest===saved.digest,'restored-durable-state',{frames:frame().history.length,x:frame().positions['task-0'].x,digest:read.digest});
  const {restoreSpatialPlacementHistory}=await import('/foundation/spatial/working-presentation.js'),{sameDomainWorkingSnapshots:equal}=await import('/adapters/persistence/domain-state-client.js'),t=performance.now();
  for(let i=saved.frames-1;i>=0;i--){check(restoreSpatialPlacementHistory(d,scope,false).ok&&frame().positions['task-0'].x===saved.baseX+i,'undo',i);}
  for(let i=1;i<=saved.frames;i++){check(restoreSpatialPlacementHistory(d,scope,true).ok&&frame().positions['task-0'].x===saved.baseX+i,'redo',i);}
  const travelMs=performance.now()-t;
  check(restoreSpatialPlacementHistory(d,scope,false).ok,'branch-undo',null);const last=frame();
  d.setSpatialPlacement(scope,{...last,positions:{...last.positions,'task-0':{...last.positions['task-0'],x:saved.baseX+1000}}});
  check(frame().history.length===saved.frames&&frame().future.length===0&&frame().positions['task-0'].x===saved.baseX+1000,'branch-prunes-future',frame().history.length);
  const receipt=await d.saveDraft(scope),stored=await provider.read(scope,null,'COMMITTED',true);
  check(receipt?.persisted===true&&receipt.readback===true&&equal(stored.payload.spatialPresentation[scope],frame()),'branch-committed',receipt?.code);
  return {frames:frame().history.length,undoRedoOperations:saved.frames*2,travelMs,branched:true,revision:stored.revision};
 },seed,saved);
 console.log('PASS_OWNER_SPATIAL_HISTORY_DURABILITY',JSON.stringify({surface:'labs',saved,reopened,provider:'ISOLATED_SQLITE',contextChange:'ACTUAL_BROWSER_NAVIGATION'}));
}
