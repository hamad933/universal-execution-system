import type {TransientFocusOwner} from './transient-focus.js';
import {TRANSIENT_FOCUS_OWNER} from './transient-focus.js';
import {SEMANTIC_COMMAND_BUS_OWNER} from './commands.js';

export const TRANSIENT_HOST_OWNER='TransientHostOwner';
export const TRANSIENT_HOST_CONTRACT=Object.freeze({id:TRANSIENT_HOST_OWNER,version:'1.0.0',layer:'GLOBAL_FOUNDATION',focusOwner:TRANSIENT_FOCUS_OWNER,commandOwner:SEMANTIC_COMMAND_BUS_OWNER,semanticBoundary:'PRESENTATION_INTERACTION_ONLY'});

/** Generic executable host for menu/popover/modal/palette presentation. Command semantics remain in SemanticCommandBus/domain owners. */
interface TransientHostOptions {
  transientFocus:TransientFocusOwner;
  commands?:{queryItems?:(query:string,payload:object)=>unknown}|null;
  document?:Document;
}
interface TransientHostOpenOptions {
  id:string;
  element:HTMLElement;
  invoker?:HTMLElement|null;
  kind?:string;
  modal?:boolean;
  outsideDismiss?:boolean;
  escapeDismiss?:boolean;
  fallbackFocus?:(()=>HTMLElement|null)|HTMLElement|null;
  onClose?:((receipt:unknown)=>void)|null;
  contextualWindow?:{moveHandle?:string;resize?:boolean;minWidth?:number;minHeight?:number;label?:string}|null;
}
export class TransientHostOwner {
  transients:TransientFocusOwner;
  commands:TransientHostOptions['commands'];
  document:Document;
  owner:string;
  constructor({transientFocus,commands=null,document:doc=globalThis.document}:TransientHostOptions){if(!transientFocus)throw Error('TRANSIENT_FOCUS_OWNER_REQUIRED');this.transients=transientFocus;this.commands=commands;this.document=doc||null;this.owner=TRANSIENT_HOST_OWNER;}
  open({id,element,invoker=null,kind='transient',modal=false,outsideDismiss=true,escapeDismiss=true,fallbackFocus=null,onClose=null,contextualWindow=null}:TransientHostOpenOptions){
    if(!id||!element)throw Error('TRANSIENT_HOST_ID_ELEMENT_REQUIRED');
    if(this.transients.record(id))this.transients.close(id,{restore:false,reason:'replace',force:true});
    const geometry=contextualWindow?this.mountContextualWindow(element,contextualWindow):null;
    return this.transients.open(id,{invoker:invoker||this.document?.activeElement||null,element,kind,modal,outsideDismiss,escapeDismiss,fallbackFocus,onClose:receipt=>{geometry?.dispose();onClose?.(receipt);}});
  }
  mountContextualWindow(element:HTMLElement,{moveHandle,resize=true,minWidth=260,minHeight=220,label='Resize window'}:{moveHandle?:string;resize?:boolean;minWidth?:number;minHeight?:number;label?:string}={}){
    const doc=this.document,win=doc?.defaultView||globalThis;doc?.body?.append(element);element.dataset.contextualWindowOwner=TRANSIENT_HOST_OWNER;
    const bounds=()=>({width:win.innerWidth||1440,height:win.innerHeight||900});
    let rect=element.getBoundingClientRect(),box={x:rect.left,y:rect.top,width:rect.width,height:rect.height};
    const project=()=>{const b=bounds();box.width=Math.min(Math.max(minWidth,box.width),b.width-16);box.height=Math.min(Math.max(minHeight,box.height),b.height-16);box.x=Math.max(8,Math.min(box.x,b.width-box.width-8));box.y=Math.max(8,Math.min(box.y,b.height-box.height-8));Object.assign(element.style,{position:'fixed',left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px',right:'auto',bottom:'auto',insetInlineEnd:'auto',maxWidth:'none'});};
    const handles=[];let gesture=null;
    const start=(event,edge)=>{if(event.button!==0||event.target?.closest?.('button,input,select,textarea,a,[contenteditable="true"]')&&!event.target?.dataset?.contextualResize)return;event.preventDefault();gesture={pointer:event.pointerId,edge,x:event.clientX,y:event.clientY,box:{...box}};event.currentTarget.setPointerCapture?.(event.pointerId);};
    const update=event=>{if(!gesture||event.pointerId!==gesture.pointer)return;const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y,g=gesture;box={...g.box};if(g.edge==='move'){box.x+=dx;box.y+=dy;}else{if(g.edge.includes('e'))box.width+=dx;if(g.edge.includes('s'))box.height+=dy;if(g.edge.includes('w')){box.width-=dx;box.x+=dx;}if(g.edge.includes('n')){box.height-=dy;box.y+=dy;}}project();};
    const finish=()=>{gesture=null;};const down=event=>{const move=element.querySelector(moveHandle||':scope>header');if(move?.contains(event.target))start(event,'move');};element.addEventListener('pointerdown',down);
    if(resize)for(const edge of ['n','ne','e','se','s','sw','w','nw']){const h=doc.createElement('button');h.type='button';h.dataset.contextualResize=edge;h.setAttribute('aria-label',label+' '+edge.toUpperCase());h.style.cssText='position:absolute;padding:0;border:0;background:transparent;z-index:4;';const horizontal=edge==='n'||edge==='s',vertical=edge==='e'||edge==='w';Object.assign(h.style,{width:horizontal?'calc(100% - 20px)':'10px',height:vertical?'calc(100% - 20px)':'10px',cursor:edge+'-resize'});if(edge.includes('n'))h.style.top='0';if(edge.includes('s'))h.style.bottom='0';if(edge.includes('w'))h.style.left='0';if(edge.includes('e'))h.style.right='0';if(horizontal)h.style.left='10px';if(vertical)h.style.top='10px';h.addEventListener('pointerdown',event=>start(event,edge));h.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();const d=event.shiftKey?20:8,dx=event.key==='ArrowRight'?d:event.key==='ArrowLeft'?-d:0,dy=event.key==='ArrowDown'?d:event.key==='ArrowUp'?-d:0;if(edge.includes('e')&&dx)box.width+=dx;if(edge.includes('w')&&dx){box.width-=dx;box.x+=dx;}if(edge.includes('s')&&dy)box.height+=dy;if(edge.includes('n')&&dy){box.height-=dy;box.y+=dy;}project();});element.append(h);handles.push(h);}
    const escape=event=>{if(event.key==='Escape'&&this.transients.top()?.element===element&&this.canDismiss(element.id,'escape')){event.preventDefault();event.stopPropagation();this.close(element.id,{reason:'escape'});}};
    const outside=event=>{if(this.transients.top()?.element===element&&!element.contains(event.target)&&this.canDismiss(element.id,'outside'))this.close(element.id,{reason:'outside'});};
    win.addEventListener?.('pointermove',update);win.addEventListener?.('pointerup',finish);win.addEventListener?.('pointercancel',finish);win.addEventListener?.('resize',project);doc.addEventListener('keydown',escape,true);doc.addEventListener('pointerdown',outside,true);project();
    return {dispose:()=>{gesture=null;element.removeEventListener('pointerdown',down);win.removeEventListener?.('pointermove',update);win.removeEventListener?.('pointerup',finish);win.removeEventListener?.('pointercancel',finish);win.removeEventListener?.('resize',project);doc.removeEventListener('keydown',escape,true);doc.removeEventListener('pointerdown',outside,true);handles.forEach(h=>h.remove());}};
  }
  close(id,{restore=true,reason='explicit',force=false}={}){return this.transients.close(id,{restore,reason,force});}
  dismissTop(reason='escape',{restore=true}={}){return this.transients.dismiss(reason,{restore});}
  canDismiss(id,reason){return this.transients.canDismiss(id,reason);}
  queryCommands(query='',payload={}){return this.commands?.queryItems?.(query,payload)||[];}
  snapshot(){return {owner:TRANSIENT_HOST_OWNER,focus:this.transients.snapshot(),commands:this.commands?SEMANTIC_COMMAND_BUS_OWNER:null,semanticBoundary:TRANSIENT_HOST_CONTRACT.semanticBoundary};}
}
