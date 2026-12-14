import {createSpatialConnectionGesture} from './connection-gesture.js';
import {applianceAction,applianceRequest,type DeviceInstance} from '../../adapters/native-appliance-runtime.js';
import {productText as T} from '../global/preferences/language-policy.js';

type Link={id:string;revision:number;ports:{id:string;attached:boolean}[]};
const namespace='http://www.w3.org/2000/svg';
const activeModes=new WeakMap<SVGSVGElement,()=>void>();

export async function wireAppliancePorts({workspace,view,runId,scope,invoker}) {
  const initial=view();
  if(!initial?.svg?.isConnected)throw Error('APPLIANCE_SPATIAL_VIEW_REQUIRED');
  if(activeModes.has(initial.svg)){
    activeModes.get(initial.svg)();
    return {ok:true,status:'APPLIANCE_PORT_GESTURE_CLOSED'};
  }
  const currentScope=scope();
  const query='?runId='+encodeURIComponent(runId);
  const [devices,initialLinks]=await Promise.all([
    applianceRequest<{instances:DeviceInstance[]}>('devices'+query),
    applianceRequest<{links:Link[]}>('links'+query),
  ]);
  if(view()!==initial||scope()!==currentScope)throw Error('APPLIANCE_SPATIAL_SCOPE_CHANGED');
  const ports=new Map(devices.instances.flatMap(instance=>instance.ports.map((port,ordinal)=>[
    instance.id+'/'+port.id,{instanceId:instance.id,portId:port.id,nodeId:instance.nodeId,name:instance.name+' · '+port.label,ordinal},
  ] as const)));
  if(ports.size<2)throw Error('APPLIANCE_TWO_AUTHORED_PORTS_REQUIRED');
  let links=initialLinks.links,disposed=false,working=false;
  const selector='[data-cep-native-port]';
  const nodes=new Map<string,SVGCircleElement>();
  const groupWrappers=new Set<SVGGElement>();
  const shape=document.createElementNS(namespace,'g');
  shape.setAttribute('data-cep-native-wire-layer','true');
  shape.setAttribute('pointer-events','none');
  const startView=()=>!disposed&&scope()===currentScope&&view()===initial?initial:null;
  const occupied=(id:string)=>links.some(link=>link.ports.some(port=>port.id===id));
  const gesture=createSpatialConnectionGesture({
    document,view:startView,scope,eligible:(id:string)=>nodes.has(id)&&!occupied(id),
    targetSelector:selector,targetId:(node:Element)=>node?.getAttribute('data-cep-native-port'),
    targetElement:(_view,id)=>nodes.get(id),
  });
  const draw=()=>{
    if(!startView())return;
    for(const wrapper of groupWrappers)wrapper.remove();
    groupWrappers.clear();nodes.clear();shape.replaceChildren();
    for(const [id,port] of ports){
      const node=initial.nodeElement?.(port.nodeId)||initial.svg.querySelector('[data-node="'+CSS.escape(port.nodeId)+'"]');
      if(!(node instanceof SVGGraphicsElement))continue;
      const face=node.querySelector('.node-surface,.node-icon-frame');
      const bounds=face instanceof SVGGraphicsElement?face.getBBox():node.getBBox();
      const wrapper=document.createElementNS(namespace,'g');
      const circle=document.createElementNS(namespace,'circle');
      const title=document.createElementNS(namespace,'title');title.textContent=port.name;
      circle.append(title);circle.setAttribute('data-cep-native-port',id);
      circle.setAttribute('cx',String(bounds.x+bounds.width));
      circle.setAttribute('cy',String(bounds.y+bounds.height/2+port.ordinal*12));
      circle.setAttribute('r','6');circle.setAttribute('role','button');circle.setAttribute('tabindex','0');
      circle.setAttribute('aria-label',port.name);circle.setAttribute('aria-disabled',String(occupied(id)));
      const arm=(event?:PointerEvent)=>{
        if(working||occupied(id)||gesture.active())return;
        event?.preventDefault();event?.stopPropagation();
        gesture.arm(id,(destination:string)=>void commit(id,destination),target=>!occupied(target),{pointerStart:event});
      };
      circle.addEventListener('pointerdown',event=>{if(event.button===0)arm(event);});
      circle.addEventListener('keydown',event=>{
        if(!gesture.active()&&['Enter',' '].includes(event.key)){event.preventDefault();event.stopPropagation();arm();}
      });
      wrapper.append(circle);node.append(wrapper);
      nodes.set(id,circle);groupWrappers.add(wrapper);
    }
    initial.svg.append(shape);
    const toLocal=initial.svg.getScreenCTM()?.inverse();
    if(!toLocal)return;
    for(const link of links){
      if(link.ports.length!==2)continue;
      const rectangles=link.ports.map(port=>nodes.get(port.id)?.getBoundingClientRect());
      if(rectangles.some(box=>!box))continue;
      const [a,b]=rectangles.map(box=>new DOMPoint(box.x+box.width/2,box.y+box.height/2).matrixTransform(toLocal));
      const wire=document.createElementNS(namespace,'line');
      for(const [key,val] of Object.entries({x1:a.x,y1:a.y,x2:b.x,y2:b.y}))wire.setAttribute(key,String(val));
      wire.setAttribute('data-cep-native-link',link.id);shape.append(wire);
    }
  };
  const commit=async(source:string,target:string)=>{
    if(!startView()||working||source===target||occupied(source)||occupied(target))return;
    working=true;
    try{
      const selected=[ports.get(source),ports.get(target)];
      if(selected.some(port=>!port))throw Error('APPLIANCE_EXACT_PORT_PAIR_REQUIRED');
      await applianceAction('connect',{runId,linkId:'wire-'+crypto.randomUUID(),kind:'cable',
        endpoints:selected.map(({instanceId,portId})=>({instanceId,portId}))});
      links=(await applianceRequest<{links:Link[]}>('links'+query)).links;
      draw();
    }catch(error){workspace.status(String(error.message||error),'error');}
    finally{working=false;}
  };
  const finish=document.createElement('button');
  finish.type='button';
  finish.className='btn';
  finish.dataset.nativePortFinish='true';
  finish.textContent=T('إنهاء التوصيل','Finish wiring');
  const cancellation=new AbortController();
  const cleanup=()=>{
    disposed=true;gesture.dispose();shape.remove();finish.remove();
    cancellation.abort();activeModes.delete(initial.svg);
    for(const wrapper of groupWrappers)wrapper.remove();
    if(invoker?.isConnected)invoker.focus({preventScroll:true});
  };
  activeModes.set(initial.svg,cleanup);
  finish.onclick=cleanup;
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!event.defaultPrevented&&!gesture.active())cleanup();
  },{signal:cancellation.signal});
  window.addEventListener('pagehide',cleanup,{once:true,signal:cancellation.signal});
  initial.host.append(finish);
  draw();
  return {ok:true,status:'APPLIANCE_PORT_GESTURE_READY'};
}
