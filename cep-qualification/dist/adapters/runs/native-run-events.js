/** Immutable outcome projection from the Run's observed native provider receipts. */
export function nativeRunEvents(runId       , transitions      ) {
  const completed=transitions.filter(transition=>transition.stage==='COMPLETED'&&transition.accepted===true&&
    transition.nativeReceipt?.runId===runId);
  const lifecycle=completed.flatMap(transition=>transition.nativeReceipt.instances.map(instance=>({
      runId,source:'NativeApplianceProvider',type:'native-device.'+transition.action,
      time:transition.nativeReceipt.observedAt??instance.runtime?.startedAt??null,
      detail:instance.name+' · '+instance.engine+' · '+instance.state,
      deviceId:instance.nodeId,instanceId:instance.id,instanceEpoch:instance.runtime?.epoch??null,
      operationId:transition.nativeReceipt.operationId,invocationId:transition.invocationId,
      runtimeTruth:'NATIVE_DEVICE',id:transition.nativeReceipt.operationId+':'+instance.id,
    })));
  const captures=completed.filter(transition=>transition.action==='stop').flatMap(transition=>
    (transition.nativeReceipt.captures??[]).map(capture=>({
      runId,source:'NativeApplianceProvider',type:'native-device.capture',time:capture.finishedAt,
      detail:`${capture.packets} · ${capture.state}`,operationId:capture.id,id:capture.id+':pcap',runtimeTruth:'NATIVE_DEVICE',
      evidenceRef:{kind:'NATIVE_PCAP',runId,operationId:capture.id,linkId:capture.linkId,linkRevision:capture.linkRevision,digest:capture.digest},
    })));
  const events=captures.length?[...lifecycle,...captures].sort((a,b)=>String(a.time??'').localeCompare(String(b.time??''))):lifecycle;
  return events.map((event,index)=>({...event,seq:index+1,sequence:index+1}));
}
