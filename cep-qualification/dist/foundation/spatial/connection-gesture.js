import {spatialViewportAvailable} from './navigator.js';
/** Presentation-only pointer route. All relation admission, IDs, revision checks,
 * and provider effects remain with the existing contextual/domain owners. */
export function createSpatialConnectionGesture({document:doc,view,scope,eligible,onChange=()=>{},targetSelector=null,targetId=null,targetElement=null}    ){
 const win=doc.defaultView;
 let state    =null,overlay                   =null,line                    =null,head                    =null,highlight             =null,pointer    =null,frame=0,pressed            =null,suppressClick    =null,disposed=false;
 const clearHighlight=()=>{highlight?.removeAttribute('data-cep-connect-candidate');highlight=null;};
 const removePreview=()=>{if(frame)win.cancelAnimationFrame(frame);frame=0;clearHighlight();overlay?.remove();overlay=null;line=null;head=null;pointer=null;pressed=null;};
 const cancel=(notify=true)=>{const was=!!state;state=null;removePreview();if(was&&notify&&!disposed)onChange();return was;};
 const live=()=>{const v=view();return state&&scope()===state.scope&&spatialViewportAvailable(v)&&v.host===state.host&&v.svg===state.svg&&eligible(state.anchor)?v:null;};
 const selector=targetSelector||'[data-node],[data-visualize-select],[data-phase]';
 const idOf=targetId||(node=>node?.getAttribute('data-node')||node?.getAttribute('data-visualize-select')||(node?.hasAttribute('data-phase')?'phase:'+node.getAttribute('data-phase'):null));
 const nodeAt=(v,x,y)=>{const node=doc.elementFromPoint(x,y)?.closest(selector);return node&&v.svg.contains(node)?node:null;};
 const anchorFor=targetElement||((v,id)=>v.nodeElement?.(id)||v.svg.querySelector('[data-node="'+CSS.escape(id)+'"],[data-visualize-select="'+CSS.escape(id)+'"]')||(id.startsWith('phase:')?v.svg.querySelector('[data-phase="'+CSS.escape(id.slice(6))+'"]'):null));
 const sourcePoint=(v,id,r)=>{const from=anchorFor(v,id);if(from){const a=from.getBoundingClientRect();return {x:Math.max(2,Math.min(r.width-2,(a.left+a.right)/2-r.left)),y:Math.max(2,Math.min(r.height-2,(a.top+a.bottom)/2-r.top)),clipped:a.bottom<r.top||a.top>r.bottom||a.right<r.left||a.left>r.right};}const n=v.model.projectedNodes?.().find(n=>n.id===id),c=v.model.camera;if(n&&c&&v.svg.clientWidth){return {x:Math.max(2,Math.min(r.width-2,(c.x+(n.x+(n.width||132)/2)*c.zoom)*r.width/v.svg.clientWidth)),y:Math.max(2,Math.min(r.height-2,(c.y+(n.y+(n.height||62)/2)*c.zoom)*r.height/v.svg.clientHeight)),clipped:true};}return {x:2,y:Math.max(2,r.height/2),clipped:true};};
 const paint=()=>{
  frame=0;if(!state)return;const v=live();if(!v){cancel(false);return;}
  if(!overlay||!line||!head)return;
  const r=v.svg.getBoundingClientRect();if(r.width<=0||r.height<=0){overlay.style.display='none';return;}
  Object.assign(overlay.style,{display:'',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});overlay.setAttribute('viewBox',`0 0 ${r.width} ${r.height}`);
  const origin=sourcePoint(v,state.anchor,r);let x1=origin.x,y1=origin.y;overlay.dataset.clippedSource=String(origin.clipped);
  const p=pointer??{x:r.left+x1+35,y:r.top+y1};
  const over=nodeAt(v,p.x,p.y),id=idOf(over),valid=id&&id!==state.anchor&&eligible(id)&&state.targetEligible(id);
  if(highlight!==over||!valid){clearHighlight();if(valid){highlight=over;highlight.setAttribute('data-cep-connect-candidate','true');}}
  const target=valid?over.getBoundingClientRect():null;let x2=target?(target.left+target.right)/2-r.left:p.x-r.left,y2=target?(target.top+target.bottom)/2-r.top:p.y-r.top;if(state.reverse){[x1,x2]=[x2,x1];[y1,y2]=[y2,y1];}
  line.setAttribute('x1',String(x1));line.setAttribute('y1',String(y1));line.setAttribute('x2',String(x2));line.setAttribute('y2',String(y2));
  const theta=Math.atan2(y2-y1,x2-x1),length=11,spread=.55;
  head.setAttribute('d',`M ${x2-length*Math.cos(theta-spread)} ${y2-length*Math.sin(theta-spread)} L ${x2} ${y2} L ${x2-length*Math.cos(theta+spread)} ${y2-length*Math.sin(theta+spread)}`);
 };
 const refresh=()=>{if(!state)return;if(!live()){cancel(false);return;}if(!frame)frame=win.requestAnimationFrame(paint);};
 const move=event=>{if(!state)return;pointer={x:event.clientX,y:event.clientY};refresh();};
 const down=event=>{suppressClick=null;if(!state||event.button!==0||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;const v=live();if(!v)return;const target=event.target?.closest?.(selector);if(!target||!v.svg.contains(target))return;event.preventDefault();event.stopImmediatePropagation();pressed=event.pointerId;pointer={x:event.clientX,y:event.clientY};refresh();};
 const up=event=>{if(!state||pressed!==event.pointerId)return;pressed=null;event.preventDefault();event.stopImmediatePropagation();const v=live(),target=v&&nodeAt(v,event.clientX,event.clientY),id=idOf(target);suppressClick={x:event.clientX,y:event.clientY,at:win.performance.now()};if(!id||id===state.anchor||!eligible(id)||!state.targetEligible(id)){refresh();return;}const accept=state.accept;cancel();accept(id);};
 const click=event=>{const ticket=suppressClick;suppressClick=null;if(ticket&&event.detail>0&&win.performance.now()-ticket.at<500&&Math.abs(ticket.x-event.clientX)<3&&Math.abs(ticket.y-event.clientY)<3){event.preventDefault();event.stopImmediatePropagation();}};
 const key=event=>{if(!state||event.isComposing||event.defaultPrevented)return;if(event.key==='Escape'){if(doc.querySelector('[data-cep-spatial-navigator]')?.contains(event.target))return;event.preventDefault();event.stopImmediatePropagation();cancel();return;}if(!['Enter',' '].includes(event.key)||event.target?.closest?.('input,textarea,select,[contenteditable=true],.xterm'))return;const v=live(),node=event.target?.closest?.(selector),id=idOf(node);if(v&&node&&v.svg.contains(node)&&id&&id!==state.anchor&&eligible(id)&&state.targetEligible(id)){event.preventDefault();event.stopImmediatePropagation();const accept=state.accept;cancel();accept(id);}};
 const pointerCancel=event=>{if(pressed===event.pointerId)cancel();};
 const blur=()=>{if(state)cancel();};
 doc.addEventListener('click',click,true);doc.addEventListener('pointermove',move,true);doc.addEventListener('pointerdown',down,true);doc.addEventListener('pointerup',up,true);doc.addEventListener('pointercancel',pointerCancel,true);doc.addEventListener('keydown',key,true);doc.addEventListener('scroll',refresh,true);win.addEventListener('resize',refresh);win.addEventListener('blur',blur);
 const arm=(anchor,accept,targetEligible=id=>true,options    ={})=>{const v=view();if(disposed||!eligible(anchor)||!spatialViewportAvailable(v))return false;cancel(false);state={anchor,accept,targetEligible,scope:scope(),host:v.host,svg:v.svg,reverse:!!options.reverse};if(options.pointerStart){pressed=options.pointerStart.pointerId;pointer={x:options.pointerStart.clientX,y:options.pointerStart.clientY};}const ns='http://www.w3.org/2000/svg';overlay=doc.createElementNS(ns,'svg');overlay.dataset.cepConnectionPreview='true';overlay.setAttribute('aria-hidden','true');Object.assign(overlay.style,{position:'fixed',pointerEvents:'none',overflow:'hidden',zIndex:'10000',color:'var(--accent,#22a6c7)'});line=doc.createElementNS(ns,'line');head=doc.createElementNS(ns,'path');for(const element of [line,head]){element.setAttribute('stroke','currentColor');element.setAttribute('stroke-width','2');element.setAttribute('fill','none');}line.setAttribute('stroke-dasharray','6 4');overlay.append(line,head);doc.body.append(overlay);refresh();onChange();return true;};
 const dispose=()=>{disposed=true;cancel(false);doc.removeEventListener('click',click,true);doc.removeEventListener('pointermove',move,true);doc.removeEventListener('pointerdown',down,true);doc.removeEventListener('pointerup',up,true);doc.removeEventListener('pointercancel',pointerCancel,true);doc.removeEventListener('keydown',key,true);doc.removeEventListener('scroll',refresh,true);win.removeEventListener('resize',refresh);win.removeEventListener('blur',blur);};
 return {arm,cancel,refresh,dispose,active:()=>!!state};
}
