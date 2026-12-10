/** HTTP transport only. The same official endpoint owns validation and commit.
 * Off-thread JSON/fetch avoids blocking typing behind large save/recovery IPC.
 * A lost reply stays ambiguous; this transport never replays a write. */
export class ContentHttpTransport {
          worker            =null;
          sequence=0;
          failed=false;
          lastStage                            =null;
  diagnostics(){return {available:this.available,pending:this.pending.size,lastStage:this.lastStage};}
  get available(){return !this.failed&&typeof Worker==='function';}
          pending=new Map                                                                                                           ();
  async prepareDocument(document        )                                          {
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
    try{return (await this.request('','PREPARE_CONTENT_KEY',document,controller.signal)).payload;}finally{clearTimeout(timer);}
  }
  releaseDocument(token       ){this.worker?.postMessage({releaseDocument:token});}
  async request(url       ,method       ,body        ,signal            ,preparedDocument        ,progress                   ,verifyStoredDigest=false)                                                                           {
    if(!this.worker){
      try{this.worker=new Worker(new URL('./content-transport-worker.js',import.meta.url),{type:'module'});}catch(error){this.failed=true;const failure=Error('CONTENT_TRANSPORT_START_FAILED')                                 ;failure.beforeSend=true;throw failure;}
      this.worker.onmessage=({data})=>{if(data.stage){this.lastStage={id:data.id,stage:data.stage,bytesUpperBound:data.bytesUpperBound,at:Date.now()};this.pending.get(data.id)?.progress?.(data);return;}const job=this.pending.get(data.id);if(!job){if(data.response?.payload?.token)this.releaseDocument(data.response.payload.token);return;}this.pending.delete(data.id);job.cleanup();if(data.ok)job.resolve(data.response);else job.reject(Error(data.code||'CONTENT_TRANSPORT_FAILED'));};
      this.worker.onerror=()=>{this.failed=true;for(const job of this.pending.values()){job.cleanup();job.reject(Error('CONTENT_TRANSPORT_UNAVAILABLE'));}this.pending.clear();this.worker?.terminate();this.worker=null;};
    }
    return new Promise((resolve,reject)=>{
      if(signal.aborted){reject(new DOMException('Request aborted','AbortError'));return;}
      const id=++this.sequence,abort=()=>{const job=this.pending.get(id);if(!job)return;this.pending.delete(id);job.cleanup();this.worker?.postMessage({id,cancel:true});reject(new DOMException('Request aborted','AbortError'));};
      this.pending.set(id,{resolve,reject,progress,cleanup:()=>signal.removeEventListener('abort',abort)});signal.addEventListener('abort',abort,{once:true});
      try{this.worker.postMessage({id,url,method,body:preparedDocument?Object.fromEntries(Object.entries(body          ).filter(([key])=>key!=='document')):body,preparedDocument,verifyStoredDigest});}
      catch(error){this.pending.delete(id);signal.removeEventListener('abort',abort);reject(Object.assign(Error('CONTENT_REQUEST_POST_FAILED',{cause:error}),{beforeSend:true}));}
    });
  }
}
