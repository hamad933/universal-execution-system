// Actual mounted domain consumers, native Clipboard commands, and isolated
// SQLite receipts. A's real commit is made before its transport reply is lost.
export async function runSpatialAckRecovery({run,navigate,seedOwnerSpatialUI,seedOwnerScenarioUI,seedOwnerStructuralRemovalUI,surfaceFilter='all'}){
 const seed=surface=>surface==='visualize'?run(seedOwnerSpatialUI):surface==='scenarios'?run(seedOwnerScenarioUI,true):run(seedOwnerStructuralRemovalUI,surface);
 const surfaces=['visualize','scenarios','labs','enterprise'];
 if(surfaceFilter!=='all'&&!surfaces.includes(surfaceFilter))throw Error('INVALID_ACK_SURFACE_FILTER');
 for(const surface of surfaces.filter(s=>surfaceFilter==='all'||s===surfaceFilter)){
  const a=await seed(surface),b=await seed(surface);
  await navigate(surface,a.stateId);
  const first=await run(async(surface,stateId)=>{
   const f=window.CEPFoundation,d=f.m0Composition.adapter||f.m0Composition.domain,{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js'),session=spatialClipboardSession(d,surface),provider=d.workingPersistenceBinding?.client||d.persistence;
   const check=(name,ok,details)=>{if(!ok)throw Error('SPATIAL_ACK_A:'+surface+':'+name+':'+JSON.stringify(details));};
   f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
   if(surface==='visualize')f.m0Composition.binding.setView('CANVAS');
   if(surface==='scenarios')document.querySelector('[data-view="topology"]').click();
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   const ids=p=>surface==='visualize'?p.nodes.map(n=>n.id):surface==='scenarios'?p.definition.phases.flatMap(ph=>ph.elements.map(n=>n.id)):surface==='labs'?p.definition.tasks.map(n=>n.id):p.relationState.nodes.map(n=>n.id);
   const source=surface==='visualize'?'owner-ui-a':'a',target=surface==='visualize'?'owner-ui-c':'c';
   const view=()=>f.spatialTools.view(),select=async id=>{const v=view();check('mounted-target',v?.svg?.isConnected&&!!v.svg.querySelector('[data-node="'+CSS.escape(id)+'"]'),id);v.selectTyped({kind:'node',id},{source:'ack-recovery-proof'});v.svg.focus({preventScroll:true});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));check('selected',view().model.selectionKernel.selectedRefs().some(r=>r.kind==='node'&&r.id===id),id);};
   const before=await provider.read(stateId,null,'COMMITTED',true),historyBefore=await provider.history(stateId),storedIds=ids(before.payload),beforeIds=surface==='visualize'?ids(d.workingState()):storedIds;
   // Canonical document representations are hydrated on mount and committed
   // together with the authored map. Check every live ID and every seed ID.
   check('mounted-baseline-preserves-provider-identities',storedIds.every(id=>beforeIds.includes(id))&&new Set(beforeIds).size===beforeIds.length,{storedCount:storedIds.length,mountedCount:beforeIds.length});
   const transport={writes:0,blockedReads:0,operation:null},original=provider.client.request.bind(provider.client);
   await select(source);const cut=await f.registry.execute(surface+'.cutSelection',{route:'ack-recovery-native-command'});check('native-cut',cut?.ok===true&&!!session.capture,{cut,wire:!!session.capture?.wire});
   await select(target);
   provider.client.request=async(method,path,input,...rest)=>{
    if(transport.operation&&method==='GET'&&path.startsWith('/v1/domain-state/operation?')&&new URLSearchParams(path.split('?')[1]).get('operationId')===transport.operation.operationId){transport.blockedReads++;return {ok:false,code:'RUNTIME_UNAVAILABLE'};}
    const reply=await original(method,path,input,...rest);
    if(method==='POST'&&path==='/v1/domain-state/save'&&input?.stateId===stateId&&input.slotKind==='COMMITTED'){
     transport.writes++;if(reply?.ok===true){transport.operation={operationId:reply.operationId,intentDigest:reply.intentDigest,revision:reply.revision,digest:reply.digest};return {ok:false,code:'RUNTIME_UNAVAILABLE'};}
    }
    return reply;
   };
   let first,dependent;try{
    first=await f.registry.execute(surface+'.pasteSelection',{route:'ack-recovery-native-command'});
    check('actual-unknown-ack',!!transport.operation&&transport.writes===1&&first?.ok===false&&session.capture.pending,{first,transport,pending:!!session.capture.pending});
    const afterFirst=await provider.read(stateId,null,'COMMITTED',true),afterIds=ids(afterFirst.payload),selected=view().model.selectionKernel.selectedRefs();
    check('exact-one-durable-move',afterFirst.revision===before.revision+1&&afterFirst.digest===transport.operation.digest&&afterIds.length===beforeIds.length&&new Set(afterIds).size===afterIds.length&&beforeIds.every(id=>afterIds.includes(id))&&selected.some(r=>r.id===source),{beforeCount:beforeIds.length,afterCount:afterIds.length,added:afterIds.filter(id=>!beforeIds.includes(id)).slice(0,8),removed:beforeIds.filter(id=>!afterIds.includes(id)).slice(0,8),selected,beforeRevision:before.revision,revision:afterFirst.revision,digestMatches:afterFirst.digest===transport.operation.digest,operation:transport.operation});
    const pendingResult=session.capture.pending.result;
    // The same unresolved cut may not mutate a second time.
    dependent=await f.registry.execute(surface+'.pasteSelection',{route:'ack-recovery-dependent-replay'});
    const afterDependent=await provider.read(stateId,null,'COMMITTED',true),historyAfter=await provider.history(stateId);
    check('dependent-nonmutation',dependent?.ok===false&&transport.writes===1&&afterDependent.digest===afterFirst.digest&&historyAfter.rows.length===historyBefore.rows.length+1,{dependent,transport,historyBefore:historyBefore.rows.length,historyAfter:historyAfter.rows.length});
    const pending=provider.spatialAcknowledgementRecords();
    check('durable-original-identity-pointer',pending.some(row=>row.stateId===stateId&&row.operationId===transport.operation.operationId&&row.intentDigest===transport.operation.intentDigest),pending);
    return {stateId,source,target,beforeRevision:before.revision,afterRevision:afterFirst.revision,digest:afterFirst.digest,ids:afterIds,operation:transport.operation,blockedReads:transport.blockedReads,selected,pendingResultRefs:pendingResult?.refs||[]};
   }finally{provider.client.request=original;}
  },surface,a.stateId);
  // A normal browser context navigation destroys its JS realm. B must settle
  // the original provider identity without reloading A or replaying its move.
  await navigate(surface,b.stateId);
  const second=await run(async(surface,stateId,first)=>{
   const f=window.CEPFoundation,d=f.m0Composition.adapter||f.m0Composition.domain,{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js'),session=spatialClipboardSession(d,surface),provider=d.workingPersistenceBinding?.client||d.persistence;
   const check=(name,ok,detail)=>{if(!ok)throw Error('SPATIAL_ACK_B:'+surface+':'+name+':'+JSON.stringify(detail));};
   f.preferences.setMany({autosave:false,recoveryEnabled:false},f.workspace.scope||'global');f.workspace.applyPreferences();
   if(surface==='visualize')f.m0Composition.binding.setView('CANVAS');
   if(surface==='scenarios')document.querySelector('[data-view="topology"]').click();
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   const ids=p=>surface==='visualize'?p.nodes.map(n=>n.id):surface==='scenarios'?p.definition.phases.flatMap(ph=>ph.elements.map(n=>n.id)):surface==='labs'?p.definition.tasks.map(n=>n.id):p.relationState.nodes.map(n=>n.id);
   const view=()=>f.spatialTools.view(),select=async id=>{const v=view();check('mounted-target',v?.svg?.isConnected&&!!v.svg.querySelector('[data-node="'+CSS.escape(id)+'"]'),id);v.selectTyped({kind:'node',id},{source:'ack-recovery-proof'});v.svg.focus({preventScroll:true});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));};
   const before=await provider.read(stateId,null,'COMMITTED',true),storedIds=ids(before.payload),beforeIds=surface==='visualize'?ids(d.workingState()):storedIds,historyBefore=await provider.history(stateId);
   // Canonical document representations are hydrated on mount and committed
   // together with the authored map. Check every live ID and every seed ID.
   check('mounted-baseline-preserves-provider-identities',storedIds.every(id=>beforeIds.includes(id))&&new Set(beforeIds).size===beforeIds.length,{storedCount:storedIds.length,mountedCount:beforeIds.length});
   check('independent-scope',stateId!==first.stateId&&provider.spatialAcknowledgementRecords().some(row=>row.operationId===first.operation.operationId),provider.spatialAcknowledgementRecords());
   const original=provider.client.request.bind(provider.client),transport={recovered:[],oldWrites:0,newWrites:0};
   provider.client.request=async(method,path,input,...rest)=>{
    const reply=await original(method,path,input,...rest);
    if(method==='POST'&&path==='/v1/domain-state/settle'&&input?.operationId===first.operation.operationId)transport.recovered.push(reply);
    if(method==='POST'&&path==='/v1/domain-state/save'&&input?.slotKind==='COMMITTED'){if(input.stateId===first.stateId)transport.oldWrites++;if(input.stateId===stateId)transport.newWrites++;}
    return reply;
   };
   let paste;try{
    await select(first.source);const copy=await f.registry.execute(surface+'.copySelection',{route:'ack-recovery-native-command'});check('native-copy',copy?.ok===true,copy);
    await select(first.target);paste=await f.registry.execute(surface+'.pasteSelection',{route:'ack-recovery-independent-paste'});
   }finally{provider.client.request=original;}
   const after=await provider.read(stateId,null,'COMMITTED',true),old=await provider.read(first.stateId,null,'COMMITTED',true),historyAfter=await provider.history(stateId),afterIds=ids(after.payload),fresh=afterIds.filter(id=>!beforeIds.includes(id)),selected=view().model.selectionKernel.selectedRefs();
   check('original-ack-recovered',transport.recovered.some(r=>r.ok===true&&r.persisted===true&&r.operationId===first.operation.operationId&&r.status==='COMMITTED_CURRENT')&&!provider.spatialAcknowledgementRecords().some(r=>r.operationId===first.operation.operationId)&&transport.oldWrites===0,{transport,records:provider.spatialAcknowledgementRecords()});
   check('original-exact-durable-state',old.revision===first.afterRevision&&old.digest===first.digest&&JSON.stringify(ids(old.payload))===JSON.stringify(first.ids),{oldRevision:old.revision,oldDigest:old.digest});
   check('independent-new-operation',paste?.ok===true&&transport.newWrites===1&&after.revision===before.revision+1&&historyAfter.rows.length===historyBefore.rows.length+1&&fresh.length===1&&beforeIds.every(id=>afterIds.includes(id))&&new Set(afterIds).size===afterIds.length&&selected.some(r=>r.id===fresh[0])&&!session.capture.pending,{paste,transport,fresh,selected,afterRevision:after.revision,beforeRevision:before.revision});
   return {stateId,revision:after.revision,digest:after.digest,selected,fresh,transport,originalUnchanged:true};
  },surface,b.stateId,first);
  console.log('PASS_OWNER_SPATIAL_ACK_RECOVERY',JSON.stringify({surface,first,second,input:'MOUNTED_NATIVE_CLIPBOARD_COMMANDS',provider:'ISOLATED_SQLITE',contextChange:'ACTUAL_BROWSER_NAVIGATION'}));
 }
}
