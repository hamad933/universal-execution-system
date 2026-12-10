import {admitSpatialCollections,type SpatialCollection} from './collections.js';
import {travelSpatialHistory} from './interaction-kernel.js';
/** Provider serialization adapter for SpatialInteractionKernel; never domain facts. */
export type SpatialPlacement={collections?:SpatialCollection[];positions:Record<string,{x:number;y:number}>;camera?:{x:number;y:number;zoom:number};history?:SpatialPlacement[];future?:SpatialPlacement[]}; // Provider-owned optional collection metadata is backward compatible.
export type SpatialWorkingPresentation=Record<string,SpatialPlacement>;
// History owns immutable graphs and shares unchanged subtrees; live working state is never frozen.
const retainedHistoryValues=new WeakSet(),admittedPlacementFrames=new WeakSet();
export function retainSpatialHistoryValue(value,prior=null){
  if(value===null||typeof value!=='object')return value;
  if(retainedHistoryValues.has(value))return value;
  if(Array.isArray(value)){
    const previous=Array.isArray(prior)?prior:[],byId=new Map(previous.filter(v=>v&&typeof v==='object'&&typeof v.id==='string').map(v=>[v.id,v]));
    const result=value.map((v,i)=>retainSpatialHistoryValue(v,v&&typeof v==='object'&&typeof v.id==='string'?byId.get(v.id):previous[i]));
    if(retainedHistoryValues.has(previous)&&result.length===previous.length&&result.every((v,i)=>v===previous[i]))return previous;
    Object.freeze(result);retainedHistoryValues.add(result);return result;
  }
  const proto=Object.getPrototypeOf(value);if(proto!==Object.prototype&&proto!==null)return structuredClone(value);
  const keys=Object.keys(value),old=prior&&typeof prior==='object'&&!Array.isArray(prior)?prior:{};
  const result=Object.fromEntries(keys.map(k=>[k,retainSpatialHistoryValue(value[k],Object.hasOwn(old,k)?old[k]:null)]));
  if(retainedHistoryValues.has(old)&&keys.length===Object.keys(old).length&&keys.every(k=>Object.hasOwn(old,k)&&result[k]===old[k]))return old;
  Object.freeze(result);retainedHistoryValues.add(result);return result;
}

export function admitSpatialWorkingPresentation(value:unknown):SpatialWorkingPresentation{
 if(value==null)return {};
 if(typeof value!=='object'||Array.isArray(value))throw Error('SPATIAL_WORKING_PRESENTATION_INVALID');
 for(const [scope,frame] of Object.entries(value as SpatialWorkingPresentation)){
  if(!scope||!frame||typeof frame.positions!=='object'||Array.isArray(frame.positions))throw Error('SPATIAL_WORKING_SCOPE_INVALID');
  admitSpatialCollections(frame.collections,new Set(Object.keys(frame.positions)));
  for(const [id,p] of Object.entries(frame.positions))if(!id||!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))throw Error('SPATIAL_WORKING_POSITION_INVALID');
  if(frame.camera&&(![frame.camera.x,frame.camera.y,frame.camera.zoom].every(Number.isFinite)||frame.camera.zoom<=0))throw Error('SPATIAL_WORKING_CAMERA_INVALID');
  for(const frames of [frame.history,frame.future])if(frames){if(!Array.isArray(frames)||frames.some(f=>!f||f.history||f.future))throw Error('SPATIAL_WORKING_HISTORY_INVALID');for(const prior of frames)if(!admittedPlacementFrames.has(prior))admitSpatialWorkingPresentation({prior});}
 }return Object.fromEntries(Object.entries(value).map(([scope,frame])=>{const {history,future,...current}=frame;const retain=frames=>{let prior=null;return frames.map(value=>{prior=retainSpatialHistoryValue(value,prior);admittedPlacementFrames.add(prior);return prior;});};return [scope,{...structuredClone(current),...(history?{history:retain(history)}:{}),...(future?{future:retain(future)}:{})}];}));
}
export function captureSpatialPlacement(view:any):SpatialPlacement{
 return {positions:Object.fromEntries(view.model.nodes.map((n:any)=>[n.id,{x:n.x,y:n.y}])),camera:structuredClone(view.model.camera),...(view.model.collections.length?{collections:structuredClone(view.model.collections)}:{})};
}
export function applySpatialPlacement(nodes:any[],frame:SpatialPlacement|undefined){
 return nodes.map(node=>frame?.positions?.[node.id]?{...node,...frame.positions[node.id]}:node);
}
export function recordSpatialCreation(owner:any,scope:string,id:string,point:any){
 if(!point)return false;
 if(!Number.isFinite(point.x)||!Number.isFinite(point.y))throw Error('SPATIAL_CREATION_POSITION_INVALID');
 const prior=owner.spatialPresentation?.[scope];return storeSpatialPlacement(owner,scope,{...prior,positions:{...prior?.positions,[id]:{x:point.x,y:point.y}},...(point.camera?{camera:structuredClone(point.camera)}:{})});
}
export function storeSpatialPlacement(owner:any,scope:string,frame:SpatialPlacement){
 const previous=owner.spatialPresentation?.[scope],current=plain(frame);if(previous&&JSON.stringify(plain(previous))===JSON.stringify(current))return false;
 const moved=previous&&JSON.stringify([plain(previous).positions,previous.collections||[]])!==JSON.stringify([current.positions,current.collections||[]]),history=moved?[...(previous.history||[]),retainSpatialHistoryValue(plain(previous),previous.history?.at(-1))]:previous?.history||[],future=moved?[]:previous?.future||[];
 owner.spatialPresentation=admitSpatialWorkingPresentation({...owner.spatialPresentation,[scope]:{...current,history,future}});refreshHistoryControls(owner,scope);owner.workingPersistenceBinding?.changed?.();return true;
}
export function restoreSpatialCollections(view:any,frame?:SpatialPlacement){view.model.collections=admitSpatialCollections(frame?.collections,new Set<string>([...Object.keys(frame?.positions||{}),...view.model.nodes.map(n=>n.id)]));}
const plain=(frame:SpatialPlacement):SpatialPlacement=>({...((frame.collections?.length)?{collections:admitSpatialCollections(frame.collections)}:{}),positions:Object.fromEntries(Object.entries(frame.positions).sort(([a],[b])=>a.localeCompare(b)).map(([id,p])=>[id,{x:p.x,y:p.y}])),...(frame.camera?{camera:{x:frame.camera.x,y:frame.camera.y,zoom:frame.camera.zoom}}:{})});
export function spatialPlacementHistoryAvailable(owner:any,scope:string,redo=false){return !['PUBLISHED'].includes(owner.lifecycle||owner.authoring)&&!owner.pendingPublication&&!!owner.spatialPresentation?.[scope]?.[redo?'future':'history']?.length;}
export function restoreSpatialPlacementHistory(owner:any,scope:string,redo=false){
 if(!spatialPlacementHistoryAvailable(owner,scope,redo))return {ok:false,code:'SPATIAL_PRESENTATION_HISTORY_UNAVAILABLE'};
 const current=owner.spatialPresentation[scope],history={history:[...(current.history||[])],future:[...(current.future||[])]};
 const next=travelSpatialHistory(redo?'redo':'undo',history,plain(current),{prepare:frame=>frame?plain(frame):false,retain:retainSpatialHistoryValue});if(next===false)return {ok:false,code:'SPATIAL_PRESENTATION_HISTORY_INVALID'};
 owner.spatialPresentation={...owner.spatialPresentation,[scope]:{...next,history:history.history,future:history.future}};owner.workingPersistenceBinding?.changed?.();return {ok:true,canonicalMutation:false,action:redo?'redo':'undo'};
}
export function mountSpatialPlacementHistory(root:HTMLElement,owner:any,scope:string,refresh:()=>void,arrange?:(()=>void)){
 const ar=document.documentElement.lang==='ar',bar=document.createElement('nav');bar.dataset.spatialHistoryControls='true';bar.setAttribute('aria-label',ar?'سجل المواضع البصرية':'Visual placement history');bar.style.cssText='display:flex;gap:6px;align-items:center;flex-wrap:wrap';
 for(const redo of [false,true]){const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=redo?(ar?'إعادة الموضع':'Redo placement'):(ar?'تراجع عن الموضع':'Undo placement');button.disabled=!spatialPlacementHistoryAvailable(owner,scope,redo);button.dataset.spatialHistoryAction=redo?'redo':'undo';button.onclick=()=>{if(restoreSpatialPlacementHistory(owner,scope,redo).ok)refresh();};bar.append(button);}
 if(arrange){const button=document.createElement('button');button.type='button';button.className='btn';button.dataset.spatialArrange='true';button.textContent=ar?'ترتيب بصري':'Arrange';button.title=ar?'ترتيب المواضع البصرية فقط؛ لا تتغير العلاقات':'Arrange visual positions only; relationships stay unchanged';button.disabled=['PUBLISHED'].includes(owner.lifecycle||owner.authoring)||!!owner.pendingPublication;button.onclick=()=>{arrange();refresh();};bar.append(button);}
 (bar as any).__spatialHistoryOwner=owner;bar.dataset.spatialHistoryScope=scope;root.querySelector('[data-spatial-history-controls]')?.remove();root.prepend(bar);
 if(!root.dataset.spatialHistoryKeyboard){root.dataset.spatialHistoryKeyboard='bound';root.addEventListener('keydown',event=>{if(event.isComposing||!event.ctrlKey&&!event.metaKey||event.altKey||!['z','y'].includes(event.key.toLowerCase())||!(event.target as Element)?.closest?.('.spatial-canvas'))return;event.preventDefault();event.stopPropagation();const redo=event.shiftKey||event.key.toLowerCase()==='y';if(restoreSpatialPlacementHistory(owner,scope,redo).ok)refresh();},true);}
 return bar;
}

function refreshHistoryControls(owner:any,scope:string){if(typeof document==='undefined')return;for(const bar of document.querySelectorAll<HTMLElement>('[data-spatial-history-controls]'))if((bar as any).__spatialHistoryOwner===owner&&bar.dataset.spatialHistoryScope===scope)for(const button of bar.querySelectorAll<HTMLButtonElement>('[data-spatial-history-action]'))button.disabled=!spatialPlacementHistoryAvailable(owner,scope,button.dataset.spatialHistoryAction==='redo');}
