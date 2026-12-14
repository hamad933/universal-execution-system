import {placeAnchoredOverlay} from './anchored-overlay.js';

export interface CompletionCandidate<T=unknown> {
  id:string; label:string; value?:string; detail?:string; disabled?:boolean; record:T;
}

interface CompletionOptions<T> {
  candidates:(query:string,signal:AbortSignal)=>CompletionCandidate<T>[]|Promise<CompletionCandidate<T>[]>;
  select:(candidate:CompletionCandidate<T>)=>void|Promise<void>;
  error?:(error:unknown)=>void;
  inline?:boolean;
  tabCycle?:boolean;
  completeUnique?:boolean;
  delay?:number;
}

/** Candidate identity and commit stay with the caller. Highlighting and
 * navigation never invoke the caller's commit. */
export function mountContextualCompletion<T>(input:HTMLInputElement,options:CompletionOptions<T>){
  const doc=input.ownerDocument,win=doc.defaultView,events=new AbortController(),signal=events.signal;
  const list=doc.createElement('div');
  list.id='completion-'+crypto.randomUUID();list.className='contextual-completion';
  list.setAttribute('role','listbox');list.dir='auto';list.hidden=true;
  if(options.inline)(input.closest('label')??input).after(list);
  else{list.classList.add('contextual-completion-anchored');doc.body.append(list);}
  const attributes=['role','aria-autocomplete','aria-controls','aria-expanded','aria-activedescendant'];
  const oldAttributes=attributes.map(name=>[name,input.getAttribute(name)] as const);
  input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls',list.id);input.setAttribute('aria-expanded','false');
  let current:CompletionCandidate<T>[]=[],active=-1,composing=false,committing=false,refreshRequested=false,timer=0,search:AbortController|null=null;
  const position=()=>{
    if(list.hidden||options.inline)return;
    if(!input.isConnected||!input.getClientRects().length){hide();return;}
    const rect=input.getBoundingClientRect();
    list.style.minInlineSize=Math.min(rect.width,win.innerWidth-20)+'px';
    placeAnchoredOverlay(list,rect);
  };
  const paint=()=>{
    input.setAttribute('aria-expanded',String(!list.hidden));
    const selected=list.children[active];
    if(selected)input.setAttribute('aria-activedescendant',selected.id);
    else input.removeAttribute('aria-activedescendant');
    for(const [index,row] of Array.from(list.children).entries())row.setAttribute('aria-selected',String(index===active));
  };
  const cancelSearch=()=>{if(timer)win.clearTimeout(timer);timer=0;search?.abort();search=null;};
  function hide(){cancelSearch();refreshRequested=false;list.hidden=true;active=-1;current=[];list.replaceChildren();paint();}
  function dispose(){
    if(signal.aborted)return;
    hide();events.abort();list.remove();
    for(const [name,value] of oldAttributes)value===null?input.removeAttribute(name):input.setAttribute(name,value);
  }
  const choose=async(index:number)=>{
    const row=current[index];
    if(!row||row.disabled||composing||committing)return false;
    committing=true;hide();
    try{await options.select(row);return true;}
    catch(error){if(!signal.aborted)options.error?.(error);return false;}
    finally{committing=false;if(refreshRequested&&doc.activeElement===input)refresh();}
  };
  const refresh=()=>{
    if(composing||signal.aborted||!input.isConnected)return;
    if(committing){refreshRequested=true;return;}
    refreshRequested=false;
    cancelSearch();
    const query=input.value,id=current[active]?.id;
    current=[];active=-1;list.hidden=true;list.replaceChildren();paint();
    search=new AbortController();
    const request=search;
    timer=win.setTimeout(async()=>{
      timer=0;
      try{
        const rows=await options.candidates(query,request.signal);
        if(request.signal.aborted||signal.aborted||query!==input.value||!input.isConnected)return;
        current=[...new Map(rows.map(row=>[row.id,row])).values()];
        active=current.findIndex(row=>row.id===id&&!row.disabled);
        list.replaceChildren(...current.map((row,index)=>{
          const item=doc.createElement('div'),label=doc.createElement('bdi');
          item.id=list.id+'-'+index;item.dataset.completionIndex=String(index);item.setAttribute('role','option');
          if(row.disabled)item.setAttribute('aria-disabled','true');
          label.textContent=row.label;item.append(label);
          if(row.detail){const detail=doc.createElement('small');detail.dir='auto';detail.textContent=row.detail;item.append(detail);}
          return item;
        }));
        list.hidden=current.length===0;paint();position();
      }catch(error){if(!request.signal.aborted&&!signal.aborted)options.error?.(error);}
    },options.delay??0);
  };
  const enabled=()=>current.flatMap((row,index)=>row.disabled?[]:[index]);
  const selectCurrent=()=>{
    const available=enabled(),exact=available.filter(index=>{
      const item=current[index];return (item.value??item.label).toLowerCase()===input.value.trim().toLowerCase();
    });
    const index=active>=0?active:exact.length===1?exact[0]:options.completeUnique&&available.length===1?available[0]:-1;
    return index<0?null:choose(index);
  };
  input.addEventListener('compositionstart',()=>{composing=true;hide();},{signal});
  input.addEventListener('compositionend',()=>{composing=false;refresh();},{signal});
  input.addEventListener('input',refresh,{signal});
  input.addEventListener('focus',refresh,{signal});
  input.addEventListener('blur',()=>hide(),{signal});
  input.addEventListener('keydown',event=>{
    if(composing||event.isComposing||event.keyCode===229)return;
    if(event.key==='Escape'&&(!list.hidden||search)){event.preventDefault();event.stopPropagation();hide();return;}
    if(list.hidden||event.altKey||event.metaKey||event.ctrlKey)return;
    if(event.key==='Enter'){
      if(selectCurrent()){event.preventDefault();event.stopPropagation();}
      return;
    }
    const step=event.key==='ArrowDown'||event.key==='Tab'&&options.tabCycle&&!event.shiftKey?1:
      event.key==='ArrowUp'||event.key==='Tab'&&options.tabCycle&&event.shiftKey?-1:0;
    const available=enabled();
    if(!step||!available.length)return;
    event.preventDefault();event.stopPropagation();
    const at=available.indexOf(active),next=at<0?(step>0?0:available.length-1):(at+step+available.length)%available.length;
    active=available[next];paint();list.children[active]?.scrollIntoView({block:'nearest'});
  },{signal});
  list.addEventListener('pointerdown',event=>event.preventDefault(),{signal});
  list.addEventListener('click',event=>{
    const row=(event.target as Element)?.closest<HTMLElement>('[data-completion-index]');
    if(row)void choose(Number(row.dataset.completionIndex));
  },{signal});
  win.addEventListener('resize',position,{signal});
  doc.addEventListener('scroll',position,{capture:true,passive:true,signal});
  win.addEventListener('pagehide',dispose,{once:true,signal});
  if(doc.activeElement===input)refresh();
  return {refresh,hide,dispose,selectCurrent};
}

/** Completion for an existing visible tree or windowed list. It only owns
 * the highlighted candidate. The caller keeps its original result layout
 * and executes the same typed target used by pointer selection. */
export function bindExistingChoiceList<T>(input:HTMLInputElement,{items,key,show,accept,signal}:{
  items:()=>T[];key:(item:T)=>string;show:(item:T|null)=>void;accept:(item:T)=>void;signal?:AbortSignal
}){
  let active:string|null=null,composing=false;
  const clear=()=>{active=null;show(null);};
  input.addEventListener('compositionstart',()=>{composing=true;clear();},{signal});
  input.addEventListener('compositionend',()=>{composing=false;},{signal});
  input.addEventListener('input',clear,{signal});
  input.addEventListener('blur',clear,{signal});
  input.addEventListener('keydown',event=>{
    if(composing||event.isComposing||event.keyCode===229||event.altKey||event.ctrlKey||event.metaKey)return;
    if(event.key==='Escape'&&active){event.preventDefault();event.stopPropagation();clear();return;}
    const records=items(),index=records.findIndex(row=>key(row)===active);
    if(event.key==='Enter'&&index>=0){
      event.preventDefault();event.stopPropagation();const item=records[index];clear();accept(item);return;
    }
    if(!records.length)return;
    const step=event.key==='ArrowDown'||event.key==='Tab'&&index>=0&&!event.shiftKey?1:
      event.key==='ArrowUp'||event.key==='Tab'&&index>=0&&event.shiftKey?-1:0;
    if(!step)return;
    const next=index<0?step<0?records.length-1:0:(index+step+records.length)%records.length;
    event.preventDefault();event.stopPropagation();
    active=key(records[next]);show(records[next]);
  },{signal});
  return {clear};
}
