import {DockerTerminalRuntimeAdapter} from '../../adapters/windows-terminal-runtime.js';

/** The owning surface resolves the committed Run before this shared attachment. */
export function containerSessionActions(owner,resolvedSource){
  const runtime=new DockerTerminalRuntimeAdapter();
  const sourceFor=id=>{
    const source=resolvedSource(id);
    if(!source)throw Error('NODE_TERMINAL_CAPABILITY_ABSENT');
    return source;
  };
  return {
    resolve:input=>runtime.resolveTarget(input),
    discover:input=>runtime.discoverTargets(input),
    start:(id,candidate)=>runtime.startTarget(candidate,sourceFor(id)),
    provision:(id,image)=>runtime.provisionTarget(image,sourceFor(id)),
    open:async options=>{
      const source=sourceFor(options.simulationPresentationId);
      const session    =options.sessionId?await runtime.attachSession(options.sessionId):
        await runtime.openProfile({target:options.target,authoredContext:source,cols:100,rows:24});
      const actual=session.containerBinding;
      const ended=['completed','error','unavailable'].includes(session.presentation?.state);
      const oldEpoch=options.expectedNativeEpoch&&session.epoch!==options.expectedNativeEpoch;
      const sourceChanged=Object.keys(source).some(key=>source[key]!==actual?.authoredContext?.[key]);
      const wrongTarget=['daemonId','containerId','imageId','name','startedAt','shell'].some(key=>options.target?.[key]!==actual?.target?.[key]);
      if(ended||oldEpoch||sourceChanged||wrongTarget||!resolvedSource(options.simulationPresentationId)){
        if(options.sessionId)runtime.releaseAttachment(session.id);
        else await runtime.close(session.id);
        throw Error('CONTAINER_SESSION_BINDING_CHANGED');
      }
      const before=owner.activePresentationId;
      const tab=owner.attachProviderSession(runtime,session.id,{
        classification:'REAL_RUNTIME_PROVIDER',evidenceRole:'explicit-in-place-local-container'
      });
      if(before&&owner.tab(before))owner.selectTab(before);
      return {ok:true,presentationId:tab.presentationId,sessionId:session.id};
    }
  };
}
