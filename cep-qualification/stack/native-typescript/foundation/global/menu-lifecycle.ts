type MenuBinding={root:HTMLElement;options:any};const bindings=new WeakMap<HTMLElement,MenuBinding>();
const documents=new WeakMap<Document,Set<WeakRef<MenuBinding>>>();
function documentMenus(doc:Document){
 let entries=documents.get(doc);if(entries)return entries;
 entries=new Set();documents.set(doc,entries);
 doc.addEventListener('pointerdown',event=>{
  for(const ref of entries){const binding=ref.deref();if(!binding){entries.delete(ref);continue;}if(!binding.root.isConnected)continue;
   const {root,options}=binding;if(![...root.querySelectorAll<HTMLElement>(options.panel)].some(panel=>!panel.hidden))continue;
   if(event.target instanceof Element&&root.contains(event.target)&&event.target.closest(options.wrapper))continue;options.close();
  }
 },true);return entries;
}
/** Lifecycle for embedded transient More menus; persistent panes are outside its scope. */
export function bindTransientMenuLifecycle(root:HTMLElement,options:{wrapper:string;trigger:string;panel:string;close:()=>void}){
  const existing=bindings.get(root);if(existing){existing.options=options;return;}
  const binding={root,options};bindings.set(root,binding);documentMenus(root.ownerDocument).add(new WeakRef(binding));
  const visible=()=>[...root.querySelectorAll<HTMLElement>(binding.options.panel)].filter(panel=>!panel.hidden);
  root.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing||!visible().length)return;
    const target=event.target instanceof Element?event.target:null,wrapper=target?.closest(binding.options.wrapper);
    const panel=wrapper?.querySelector<HTMLElement>(binding.options.panel)||visible()[0];
    const trigger=panel?.closest(binding.options.wrapper)?.querySelector<HTMLElement>(binding.options.trigger);
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();binding.options.close();trigger?.focus({preventScroll:true});return;}
    if(!wrapper||!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
    const items=[...panel.querySelectorAll<HTMLElement>('button:not([disabled]),summary')].filter(item=>item.getClientRects().length);
    if(!items.length)return;event.preventDefault();event.stopPropagation();
    const at=items.indexOf(document.activeElement as HTMLElement),next=event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(at+1)%items.length:(at<0?items.length-1:(at+items.length-1)%items.length);
    items[next].focus({preventScroll:true});
  });
  root.addEventListener('focusout',event=>{
    if(!visible().length||!(event.target instanceof Element))return;
    const wrapper=event.target.closest(binding.options.wrapper);
    if(!wrapper||wrapper.contains(event.relatedTarget as Node))return;
    queueMicrotask(()=>{if(visible().length&&!wrapper.contains(document.activeElement))binding.options.close();});
  });
}
