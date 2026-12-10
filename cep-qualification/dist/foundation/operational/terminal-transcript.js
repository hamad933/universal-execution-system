import {productText as T} from '../global/preferences/language-policy.js';

const chunkLines=256;
let database                               ;
function openArchive(){
  return database??=new Promise             ((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(Error('TRANSCRIPT_STORAGE_UNAVAILABLE'));return;}
    const request=indexedDB.open('cep-terminal-presentation',1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      db.createObjectStore('chunks',{keyPath:['id','page']});
      db.createObjectStore('sessions',{keyPath:'id'});
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('TRANSCRIPT_STORAGE_BLOCKED'));
  });
}

async function appendChunk(id       ,lines         ){
  const db=await openArchive();
  return new Promise        ((resolve,reject)=>{
    const transaction=db.transaction(['chunks','sessions'],'readwrite');
    const sessions=transaction.objectStore('sessions'),request=sessions.get(id);
    let pages=0;
    request.onsuccess=()=>{
      pages=(request.result?.pages||0)+1;
      transaction.objectStore('chunks').add({id,page:pages-1,lines});
      sessions.put({id,pages});
    };
    transaction.oncomplete=()=>resolve(pages);
    transaction.onabort=()=>reject(transaction.error);
  });
}

async function readArchive(id       ,page        ){
  const db=await openArchive();
  return new Promise     ((resolve,reject)=>{
    const table=page===undefined?'sessions':'chunks';
    const request=db.transaction(table).objectStore(table).get(page===undefined?id:[id,page]);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

async function clearArchive(id){
  const db=await openArchive();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(['chunks','sessions'],'readwrite');
    transaction.objectStore('chunks').delete(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]));
    transaction.objectStore('sessions').delete(id);
    transaction.oncomplete=()=>resolve(true);
    transaction.onabort=()=>reject(transaction.error||Error('TRANSCRIPT_CLEAR_ABORTED'));
  });
}

/** Archive complete visible rows as they enter scrollback, before xterm
 * recycles its bounded display buffer. SIM and projected ConPTY share the
 * same owner and ordering. Raw control bytes are never read back as HTML. */
export class TerminalTranscript {
          marker    =null;
          committedMarker    =null;
          cursor=0;
          started=false;
          subscription    ;
          pending              =Promise.resolve();
          pages=0;
          page=0;
          failure=false;
          details                        =null;
          refresh         =()=>{};
          term    ;
          id       ;
  clearing=false;
  clearEpoch=0;
  async clear(){
    this.clearing=true;this.clearEpoch++;
    await this.pending.catch(()=>{});
    try{await clearArchive(this.id);this.marker?.dispose();this.committedMarker?.dispose();this.marker=null;this.committedMarker=null;this.cursor=0;this.started=false;this.pages=0;this.page=0;this.failure=false;if(this.details){this.details.open=false;this.details.querySelector('pre').textContent='';}this.refresh();}
    catch(error){this.unavailable();throw error;}
  }
  resumeAfterClear(){this.clearing=false;this.refresh();}
  constructor(term    ,id       ){
    this.term=term;this.id=id;
    this.subscription=term.onScroll(()=>this.capture());
    const epoch=this.clearEpoch;void readArchive(id).then(row=>{if(epoch!==this.clearEpoch)return;this.pages=Math.max(this.pages,row?.pages||0);this.refresh();},()=>{if(epoch===this.clearEpoch)this.unavailable();});
  }
  get position(){return this.committedMarker&&!this.committedMarker.isDisposed?this.committedMarker.line:0;}
          unavailable(){this.failure=true;this.refresh();}
  capture(){
    if(this.clearing||this.failure||this.term.buffer.active.type!=='normal')return;
    // A marker that was cleared or disposed separates display generations.
    if(this.marker?.isDisposed){this.marker=null;this.cursor=0;if(this.started)this.unavailable();return;}
    const buffer=this.term.buffer.normal,start=this.marker&&!this.marker.isDisposed?this.marker.line:this.cursor;
    if(buffer.baseY-start<chunkLines)return;
    const lines=Array.from({length:chunkLines},(_,index)=>buffer.getLine(start+index)?.translateToString(true)||'');
    const previousMarker=this.marker;
    this.cursor=start+chunkLines;
    const marker=this.term.registerMarker(this.cursor-buffer.baseY-buffer.cursorY);
    this.marker=marker;
    this.started=true;
    this.pending=this.pending.then(async()=>{
      if(this.failure)return;
      this.pages=await appendChunk(this.id,lines);
      previousMarker?.dispose();
      this.committedMarker=marker;
      this.refresh();
    }).catch(()=>this.unavailable());
  }
  attach(host            ){
    if(!this.details){
      const doc=host.ownerDocument,details=doc.createElement('details'),summary=doc.createElement('summary'),controls=doc.createElement('div');
      const previous=doc.createElement('button'),next=doc.createElement('button'),status=doc.createElement('output'),view=doc.createElement('pre');
      details.className='terminal-transcript-history';
      details.dataset.terminalTranscriptHistory='';
      summary.textContent=T('السجل السابق','Earlier transcript');
      previous.type=next.type='button';previous.textContent=T('السابق','Previous');next.textContent=T('التالي','Next');
      status.setAttribute('role','status');view.dir='auto';view.tabIndex=0;
      controls.append(previous,next,status);details.append(summary,controls,view);
      const render=async()=>{
        details.hidden=this.pages===0&&!this.failure;
        previous.disabled=this.page<=0;next.disabled=this.page+1>=this.pages;
        status.textContent=this.failure?T('تعذر حفظ جزء من السجل.','Some transcript history could not be saved.'):this.pages?`${this.page+1} / ${this.pages}`:'';
        if(!details.open||!this.pages)return;
        const requested=this.page,epoch=this.clearEpoch,row=await readArchive(this.id,requested);
        if(epoch===this.clearEpoch&&requested===this.page)view.textContent=(row?.lines||[]).join('\n');
      };
      this.refresh=()=>void render().catch(()=>{this.failure=true;status.textContent=T('تعذرت قراءة السجل.','Transcript history could not be read.');});
      previous.onclick=()=>{this.page--;this.refresh();};
      next.onclick=()=>{this.page++;this.refresh();};
      details.ontoggle=this.refresh;
      this.details=details;
    }
    if(this.details.previousElementSibling!==host)host.after(this.details);
    this.refresh();
  }
  dispose(){this.subscription?.dispose();this.marker?.dispose();this.committedMarker?.dispose();this.details?.remove();}
}
