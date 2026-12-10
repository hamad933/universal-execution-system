export const POINTER_DROP_INDICATOR_CONTRACT=Object.freeze({id:'PointerDropIndicatorPresentation',version:'1.0.0',semanticOwner:false,layoutAllocation:false,oneActivePerDocument:true});
const active=new WeakMap<Document,{hide:()=>void}>();
/** Shared presentation only. The caller supplies a domain-validated slot and its actual geometry. */
export function createPointerDropIndicator(doc:Document=document){
 let node:HTMLElement|null=null,last:any=null;let life:AbortController|null=null,resize:ResizeObserver|null=null;
 const owner={
  show({element=null,edgeElement=null,rect=null,placement='gap',orientation='horizontal',label='',valid=true,indent=0}:{element?:Element|null;edgeElement?:Element|null;rect?:{left:number;top:number;width:number;height?:number;bottom?:number}|null;placement?:string;orientation?:'horizontal'|'vertical';label?:string;valid?:boolean;indent?:number}={}){
   if(!valid||!element&&!rect){owner.hide();return false;}
   const box=rect||element.getBoundingClientRect(),edge=edgeElement?.getBoundingClientRect()||box,bottom=edge.bottom??edge.top+(edge.height||0),y=placement==='before'?box.top:placement==='gap'?box.top+(box.height||0)/2:bottom;
   if(![box.left,box.width,y,indent].every(Number.isFinite)||box.width<=0){owner.hide();return false;}
   const view=doc.defaultView,rtl=doc.documentElement.dir==='rtl';let left=box.left+(rtl?0:indent),right=box.left+box.width-(rtl?indent:0),top=0,end=view?.innerHeight??Infinity;
   if(element&&!element.isConnected||edgeElement&&!edgeElement.isConnected){owner.hide();return false;}
   for(let parent=element?.parentElement;parent;parent=parent.parentElement){const style=view.getComputedStyle(parent),bounds=parent.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(style.overflowY)){top=Math.max(top,bounds.top);end=Math.min(end,bounds.bottom);}if(/auto|scroll|hidden|clip/.test(style.overflowX)){left=Math.max(left,bounds.left);right=Math.min(right,bounds.right);}}
   left=Math.max(0,left);right=Math.min(view?.innerWidth??Infinity,right);
   const vertical=orientation==='vertical',startY=vertical?Math.max(top,box.top):y-1,endY=vertical?Math.min(end,bottom):y+1;
   if(vertical?endY<=startY: y<top-1||y>end+1||right<=left){owner.hide();return false;}
   if(right<=left){owner.hide();return false;}
   last={element,edgeElement,rect,placement,orientation,label,valid,indent};const width=right-left,previous=active.get(doc);if(previous&&previous!==owner)previous.hide();active.set(doc,owner);
   if(!node){node=doc.createElement('div');node.className='shared-drop-indicator structured-drop-feedback';node.setAttribute('role','status');node.setAttribute('aria-live','polite');const text=doc.createElement('span');text.className='shared-drop-announcement';node.append(text);doc.body.append(node);if(typeof ResizeObserver!=='undefined'){resize=new ResizeObserver(()=>owner.refresh());for(let current=element;current;current=current.parentElement)resize.observe(current);}life=new AbortController();view?.addEventListener('resize',()=>owner.refresh(),{signal:life.signal});doc.addEventListener('scroll',()=>owner.refresh(),{capture:true,signal:life.signal});}
   node.dataset.dropPlacement=placement;node.dataset.dropOrientation=orientation;node.firstElementChild.textContent=label;
   Object.assign(node.style,{left:left+'px',top:startY+'px',width:width+'px'});
   node.style.setProperty('--drop-line-height',(endY-startY)+'px');return true;
  },
  refresh(){return active.get(doc)===owner&&last?owner.show(last):false;},
  hide(){resize?.disconnect();resize=null;life?.abort();life=null;last=null;node?.remove();node=null;if(active.get(doc)===owner)active.delete(doc);},
  dispose(){owner.hide();}
 };
 return owner;
}
