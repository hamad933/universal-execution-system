import {WindowMotion,constrainWindowGeometry} from './window-motion.js';
import {productText as T} from './global/preferences/language-policy.js';
const positions=new WeakMap<object,Map<string,any>>();
/** Session-scoped presentation only. Uses the same motion owner as Sticky/terminals. */
export function mountMovablePicker(element:HTMLElement,workspace:object,title:string){
 const header=element.querySelector<HTMLElement>('.menutitle');if(!header)return ()=>{};
 const positionsForOwner=positions.get(workspace)||new Map();positions.set(workspace,positionsForOwner);const key=title;
 const initial=element.getBoundingClientRect(),anchor={x:initial.left,y:initial.top,width:initial.width,height:initial.height};
 let geometry={...anchor};const lifetime=new AbortController(),signal=lifetime.signal;
 const binding=()=>({geometry,element,keepFullyVisible:true,minWidth:Math.min(280,innerWidth-16),minHeight:Math.min(80,innerHeight-16),bounds:()=>({left:8,top:8,right:Math.max(9,innerWidth-8),bottom:Math.max(9,innerHeight-8)}),preview:()=>{element.dataset.pickerMoved='true';},commit:()=>{positionsForOwner.set(key,{...geometry});element.style.height='auto';},cancel:()=>{}});
 const paint=()=>{element.dataset.pickerMoved='true';Object.assign(geometry,constrainWindowGeometry(geometry,binding()));Object.assign(element.style,{position:'fixed',left:geometry.x+'px',top:geometry.y+'px',width:geometry.width+'px',maxWidth:'calc(100vw - 16px)',height:'auto'});};
 if(positionsForOwner.has(key)){geometry={...geometry,...positionsForOwner.get(key),width:anchor.width,height:anchor.height};element.dataset.pickerMoved='true';paint();}
 header.dataset.flyoutDrag='true';header.tabIndex=0;header.setAttribute('role','button');header.setAttribute('aria-label',T('تحريك اللوحة','Move panel')+': '+title);header.title=T('اسحب العنوان؛ Alt مع الأسهم للتحريك؛ Alt+Home لإعادة الموضع','Drag title; Alt+Arrow to move; Alt+Home to reset');header.style.cursor='move';header.style.touchAction='none';
 const motion=new WindowMotion(target=>{const node=target?.nodeType===1?target:target?.parentElement;if(!header.contains(node)||node.closest('button,input,textarea,select,a,[contenteditable=true]'))return null;const box=element.getBoundingClientRect();Object.assign(geometry,{x:box.left,y:box.top,width:box.width,height:box.height});return binding();});
 header.addEventListener('pointerdown',event=>{if(motion.down(event)){event.stopPropagation();}},{signal});
 document.addEventListener('pointermove',event=>motion.move(event),{signal});document.addEventListener('pointerup',event=>motion.up(event),{signal});
 element.addEventListener('lostpointercapture',()=>motion.cancel('lostpointercapture'),{signal});document.addEventListener('pointercancel',()=>motion.cancel('pointercancel'),{signal});
 header.addEventListener('keydown',event=>{if(!event.altKey||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(event.key))return;event.preventDefault();event.stopPropagation();const rect=element.getBoundingClientRect();Object.assign(geometry,{x:rect.left,y:rect.top,width:rect.width,height:rect.height});if(event.key==='Home'){positionsForOwner.delete(key);Object.assign(geometry,anchor);}else{geometry.x+=event.key==='ArrowLeft'?-20:event.key==='ArrowRight'?20:0;geometry.y+=event.key==='ArrowUp'?-20:event.key==='ArrowDown'?20:0;}paint();positionsForOwner.set(key,{...geometry});},{signal});
 element.addEventListener('keydown',event=>{if(event.key==='Escape'&&motion.cancel()){event.preventDefault();event.stopImmediatePropagation();}},{capture:true,signal});
 window.addEventListener('blur',()=>motion.cancel('window-blur'),{signal});window.addEventListener('resize',()=>{motion.cancel('viewport-resize');const r=element.getBoundingClientRect();Object.assign(geometry,{x:r.left,y:r.top,width:r.width,height:r.height});paint();},{signal});
 return ()=>{motion.cancel('dispose');lifetime.abort();delete element.dataset.pickerMoved;element.style.removeProperty('height');element.style.removeProperty('width');};
}
