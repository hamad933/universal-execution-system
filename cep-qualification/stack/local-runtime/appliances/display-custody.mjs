// The response lifetime belongs to one exact display attachment, not to an
// entire device, socket pool, browser process or arbitrary inactivity timer.
// A new capture always uses a new attachment. A disconnect is not a claim.
export async function serveDisplayCustody(provider,input,res,headers) {
  let retired = false, admitted = false, releaseQueued = false;
  const binding = {runId:input.runId,instanceId:input.instanceId,epoch:input.epoch,attachment:input.attachment};
  const custody = {
    isOpen:() => !retired && !res.destroyed && !res.writableEnded,
    retire:() => {
      retired = true;
      if (!res.destroyed && !res.writableEnded) res.end();
    },
  };
  const release = () => {
    if (!admitted || releaseQueued) return;
    releaseQueued = true;
    // Claim and release share the provider queue. A close before the claim
    // is admitted cannot resurrect capture; a delayed old close is harmless.
    void Promise.resolve().then(() => provider.sendDisplay({...binding,kind:'release'})).catch(error => {
      if (error.code !== 'APPLIANCE_CHANNEL_NOT_CURRENT') {
        console.error('CEP_DISPLAY_CUSTODY_DISCONNECT_RELEASE_UNCONFIRMED',JSON.stringify({...binding,code:error.code||error.message}));
      }
    });
  };
  const disconnected = () => {
    if (retired) return;
    retired = true;
    release();
  };
  res.once('close',disconnected);
  try {
    await provider.openDisplayCustody(binding,custody);
    admitted = true;
    if (!custody.isOpen()) { release(); return; }
    res.writeHead(200,{...headers,'content-type':'application/x-ndjson; charset=utf-8'});
    res.write(JSON.stringify({ok:true,claimed:true,attachment:binding.attachment})+'\n');
  } catch (error) {
    res.off('close',disconnected);
    if (!res.destroyed && !res.writableEnded) throw error;
  }
}
