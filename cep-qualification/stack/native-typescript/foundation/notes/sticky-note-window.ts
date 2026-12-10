import {WINDOW_RESIZE_EDGES} from '../window-motion.js';

type StickyGeometry = {x:number;y:number;width:number;height:number};
type StickyViewport = {width:number;height:number;topInset?:number;rightInset?:number;bottomInset?:number;leftInset?:number};
type StickySurfaceContext = {surfaceId?:string|null;domainKind?:string|null;route?:string|null;documentId?:string|null;objectId?:string|null;blockId?:string|null;sourceRange?:unknown;contextLens?:string|null;selectionFocus?:unknown;focusReturnId?:string|null};
type StickyBridgeRequestResult = {ok?:boolean;active?:boolean;contextHandoffValid?:boolean;code?:string};
type StickyCapabilityBridge = {
  id?:string;
  capabilities:()=>{alwaysOnTop?:boolean;separateWindow?:boolean};
  refreshCapabilities?:()=>Promise<unknown>;
  subscribe?:(handler:(event:StickyPlatformEvent)=>void)=>()=>void;
  requestAlwaysOnTop?:(request:{noteId:string;presentationId:string;requested:boolean})=>StickyBridgeRequestResult|Promise<StickyBridgeRequestResult>;
  requestSeparateWindow?:(request:{noteId:string;presentationId:string;detachScope:string;focusContext:object;surfaceIntent:object})=>StickyBridgeRequestResult|Promise<StickyBridgeRequestResult>;
  requestSeparateWindowAsync?:(request:{noteId:string;presentationId:string;detachScope:string;focusContext:object;surfaceIntent:object})=>Promise<StickyBridgeRequestResult>;
};
type StickyPlatformEvent={presentationId?:string;type?:string;code?:string};
type StickyCapabilityState={capabilityAdvertised:boolean;availability:string;requested:boolean;requestStatus:string;active:boolean;code:string};
type StickyWindowState={
  noteId:string;presentationId:string;geometry:StickyGeometry;lifecycle:'open'|'hidden';
  presentationMode?:'sticky'|'anchored'|'badges';stickyGeometry?:StickyGeometry;
  pinned:boolean;zOrder:number;
  focus:{invokerId:string|null;focusReturnId:string|null;lastFocusIntent:string};
  owningSurfaceContext:ReturnType<typeof owningSurfaceContext>;
  platform:{alwaysOnTop:StickyCapabilityState;separateWindow:StickyCapabilityState};
};
type StickyReceipt={sequence:number;owner:string;policyRevision:string;action:string} & Record<string,unknown>;
const clone=value=>structuredClone(value);
const finite=value=>Number.isFinite(Number(value));
const num=(value,fallback)=>finite(value)?Number(value):fallback;
const round=value=>Math.round(Number(value)*100)/100;
const clamp=(value,min,max)=>Math.min(Math.max(Number(value),min),max);
const EDGE_SET=new Set(WINDOW_RESIZE_EDGES);
const EDGE_ALIASES=Object.freeze({n:'top',s:'bottom',e:'right',w:'left',ne:'top-right',nw:'top-left',se:'bottom-right',sw:'bottom-left'});
const RESIZE_HANDLE_PRESENTATION=Object.freeze([
  {edge:'top',cursor:'ns-resize',style:'inset-inline:10px;top:-4px;height:9px;'},
  {edge:'bottom',cursor:'ns-resize',style:'inset-inline:10px;bottom:-4px;height:9px;'},
  {edge:'left',cursor:'ew-resize',style:'top:10px;bottom:10px;left:-4px;width:9px;'},
  {edge:'right',cursor:'ew-resize',style:'top:10px;bottom:10px;right:-4px;width:9px;'},
  {edge:'top-left',cursor:'nwse-resize',style:'top:-5px;left:-5px;width:14px;height:14px;'},
  {edge:'top-right',cursor:'nesw-resize',style:'top:0;right:0;width:20px;height:20px;'},
  {edge:'bottom-left',cursor:'nesw-resize',style:'bottom:0;left:0;width:20px;height:20px;'},
  {edge:'bottom-right',cursor:'nwse-resize',style:'bottom:-5px;right:-5px;width:16px;height:16px;',donorGrip:true}
]);
const normalizeResizeEdge=value=>{if(value===null||value===undefined||value==='')return null;const raw=String(value);const edge=EDGE_ALIASES[raw]||raw;if(!EDGE_SET.has(edge))throw Error('INVALID_STICKY_NOTE_RESIZE_EDGE:'+raw);return edge;};
const HOST_OWNERS=new WeakMap();
const OWNER_BRAND=Symbol('StickyNoteWindowOwner.brand');
const direction=value=>value==='rtl'||value==='ltr'?value:null;
const firstStrong=text=>{for(const ch of String(text||'')){const cp=ch.codePointAt(0);if((cp>=0x0590&&cp<=0x08ff)||(cp>=0xfb1d&&cp<=0xfdff)||(cp>=0xfe70&&cp<=0xfefc))return 'rtl';if(/[A-Za-zÀ-ɏ]/u.test(ch))return 'ltr'}return null};
const scalarOrNull=value=>value===undefined||value===null||value===''?null:String(value);

export function resolveStickyTitleDirection({title='',persistedDirection='auto',inputDirection=null,platformDirection=null,fallbackDirection='ltr'}={}){
  const explicit=direction(persistedDirection);
  if(explicit)return Object.freeze({direction:explicit,source:'EXPLICIT_PERSISTED_DIRECTION',persistedDirection:explicit,empty:String(title||'').trim().length===0,unicodeBidi:'plaintext',technicalTokenDirection:'ltr',physicalReorder:false});
  const value=String(title||''),strong=value.trim()?firstStrong(value):null;
  if(strong)return Object.freeze({direction:strong,source:'NON_EMPTY_AUTO_FIRST_STRONG',persistedDirection:'auto',empty:false,unicodeBidi:'plaintext',technicalTokenDirection:'ltr',physicalReorder:false});
  const active=direction(inputDirection)||direction(platformDirection);
  if(active)return Object.freeze({direction:active,source:'EMPTY_ACTIVE_INPUT_PLATFORM_HINT',persistedDirection:'auto',empty:true,unicodeBidi:'plaintext',technicalTokenDirection:'ltr',physicalReorder:false});
  const fallback=direction(fallbackDirection)||'ltr';
  return Object.freeze({direction:fallback,source:'TRUTHFUL_FALLBACK',persistedDirection:'auto',empty:true,unicodeBidi:'plaintext',technicalTokenDirection:'ltr',physicalReorder:false});
}

function owningSurfaceContext(value:StickySurfaceContext|null,noteId:string){
  const source=value&&typeof value==='object'?value:{};
  return {noteId:String(noteId),surfaceId:scalarOrNull(source.surfaceId),domainKind:scalarOrNull(source.domainKind),route:scalarOrNull(source.route),documentId:scalarOrNull(source.documentId),objectId:scalarOrNull(source.objectId),blockId:scalarOrNull(source.blockId),sourceRange:source.sourceRange===undefined?null:clone(source.sourceRange),contextLens:scalarOrNull(source.contextLens),selectionFocus:source.selectionFocus===undefined?null:clone(source.selectionFocus),focusReturnId:scalarOrNull(source.focusReturnId)};
}

export const STICKY_NOTE_WINDOW_OWNER='StickyNoteWindowOwner';
export const STICKY_NOTE_WINDOW_CONTRACT=Object.freeze({
  id:STICKY_NOTE_WINDOW_OWNER,
  version:'1.0.0',
  compatibility:'SEMVER',
  scope:'STICKY_NOTE_PRESENTATION_WINDOW_LIFECYCLE_ONLY',
  structuredContentTruth:false,
  sourceBindingTruth:false,
  persistenceTruth:false,
  platformNativeTruth:'CAPABILITY_BRIDGE_ONLY'
});
export const STICKY_NOTE_WINDOW_POLICY=Object.freeze({
  revision:'sticky-note-window-pw11-r3',
  minWidth:280,minHeight:180,defaultWidth:440,defaultHeight:440,
  defaultX:120,defaultY:120,viewportInset:8,titleReachabilityPx:48,
  keyboardMoveStep:12,keyboardResizeStep:16,baseZ:40,
  overflowStrategy:'WINDOW_INTERNAL_SCROLL_TO_BOTTOM_REGIONS'
});
export const STICKY_NOTE_PLATFORM_CAPABILITY=Object.freeze({UNAVAILABLE:'UNAVAILABLE',AVAILABLE:'AVAILABLE',ACTIVE:'ACTIVE',INACTIVE:'INACTIVE',DENIED:'DENIED'});
export const STICKY_NOTE_WINDOW_PRESENTATION=Object.freeze({
  owner:STICKY_NOTE_WINDOW_OWNER,
  revision:'sticky-note-donor-chrome-pw11-r1',
  donor:{id:'CEP_LIBRARY_EDITOR_EXECUTABLE_BLUEPRINT_v1.2.17_ACCEPTED_DESIGN_REFERENCE',sha256:'ea66b58ef122bf2f8ca23fd0aa9e461b07da11ea7390c451902e4b1592d396fd'},
  extraction:'ACTUAL_ACCEPTED_LIBRARY_NOTE_CHROME_WITH_OE_004_CORRECTION',
  classes:Object.freeze({window:'stickynote',header:'notehead',source:'sourcechip',titleRow:'note-title-row',body:'notebody',format:'noteformat',status:'notestatus',donorResizeGrip:'resizegrip'}),
  chrome:Object.freeze({internalScroll:true,toolbarReachable:true,statusReachable:true,closeEffect:'HIDE_PRESENTATION_ONLY',pinScope:'CEP_PRESENTATION_ONLY',platformAlwaysOnTop:'CAPABILITY_GATED'}),
  resizeHandles:RESIZE_HANDLE_PRESENTATION
});

const defaultViewport=()=>({width:num(globalThis.innerWidth,1280),height:num(globalThis.innerHeight,720),topInset:8,rightInset:8,bottomInset:8,leftInset:8});
const defaultCapabilityBridge=Object.freeze({
  id:'browser-default-no-native-sticky-window-capability',
  capabilities(){return {alwaysOnTop:false,separateWindow:false};}
});
const presentationId=noteId=>`sticky-note::${encodeURIComponent(String(noteId))}`;

function assertHostGraph(hostGraph){if((typeof hostGraph!=='object'&&typeof hostGraph!=='function')||hostGraph===null)throw Error('STICKY_NOTE_HOST_GRAPH_OBJECT_REQUIRED');}
function assertOwner(owner){if(!owner||owner[OWNER_BRAND]!==true)throw Error('FAKE_STICKY_NOTE_WINDOW_OWNER_REJECTED');return owner;}
function attach(hostGraph,owner){assertHostGraph(hostGraph);assertOwner(owner);const existing=HOST_OWNERS.get(hostGraph);if(existing&&existing!==owner)throw Error('DUPLICATE_STICKY_NOTE_WINDOW_OWNER');HOST_OWNERS.set(hostGraph,owner);return owner;}
export function attachStickyNoteWindowOwner(hostGraph,owner){return attach(hostGraph,owner);}
export function validateStickyNoteWindowOwner(owner){return assertOwner(owner)===owner;}
export function stickyNoteWindowOwnerForHost(hostGraph){return HOST_OWNERS.get(hostGraph)||null;}

function capabilityShape(bridge:StickyCapabilityBridge){
  if(!bridge||typeof bridge.capabilities!=='function')return {bridge:defaultCapabilityBridge,alwaysOnTop:false,separateWindow:false};
  const raw=bridge.capabilities()||{};
  return {bridge,alwaysOnTop:raw.alwaysOnTop===true,separateWindow:raw.separateWindow===true};
}

export class StickyNoteWindowOwner {
  declare owner:typeof STICKY_NOTE_WINDOW_OWNER;
  declare contract:typeof STICKY_NOTE_WINDOW_CONTRACT;
  declare hostGraph:object;
  declare viewport:()=>StickyViewport;
  declare policy:typeof STICKY_NOTE_WINDOW_POLICY;
  declare capability:{bridge:StickyCapabilityBridge;alwaysOnTop:boolean;separateWindow:boolean};
  declare windows:Map<string,StickyWindowState>;
  declare activePresentationId:string|null;
  declare zSequence:number;
  declare sequence:number;
  declare receipts:StickyReceipt[];
  autoPlacementIds=new Set<string>();
  // Keep intentional size/position distinct from the viewport-clamped projection.
  desiredGeometry=new Map<string,StickyGeometry>();
  separateWindowPending=new Map<string,Promise<any>>();
  separateWindowGenerations=new Map<string,number>();
  declare platformUnsubscribe:(()=>void)|null;
  constructor({hostGraph=null,viewport=defaultViewport,policy={},capabilityBridge=defaultCapabilityBridge}: {hostGraph?:object|null;viewport?:()=>StickyViewport;policy?:Partial<typeof STICKY_NOTE_WINDOW_POLICY>;capabilityBridge?:StickyCapabilityBridge}={}){
    this.owner=STICKY_NOTE_WINDOW_OWNER;this.contract=STICKY_NOTE_WINDOW_CONTRACT;this[OWNER_BRAND]=true;
    this.hostGraph=hostGraph||{};
    this.viewport=typeof viewport==='function'?viewport:defaultViewport;
    this.policy=Object.freeze({...STICKY_NOTE_WINDOW_POLICY,...policy});
    this.capability=capabilityShape(capabilityBridge);
    this.windows=new Map();this.activePresentationId=null;this.zSequence=this.policy.baseZ;this.sequence=0;this.receipts=[];
    // Publish ownership only after every fallible constructor initialization step has succeeded.
    // A throwing capability bridge therefore cannot leave phantom canonical ownership behind.
    attach(this.hostGraph,this);
    this.platformUnsubscribe=typeof this.capability.bridge?.subscribe==='function'?this.capability.bridge.subscribe(event=>this._onPlatformWindowEvent(event)):null;
  }
  _record(action,detail={}){const receipt={sequence:++this.sequence,owner:this.owner,policyRevision:this.policy.revision,action,...clone(detail)};this.receipts.push(receipt);return clone(receipt);}
  _onPlatformWindowEvent(event:StickyPlatformEvent={}){const state=[...this.windows.values()].find(item=>item.presentationId===event.presentationId);if(!state)return;if(event.type==='presentation-closed'||event.type==='provider-invalidated'){this._invalidateSeparateWindow(state.noteId,'PLATFORM_LIFECYCLE_CHANGED');const separate=state.platform.separateWindow;separate.active=false;separate.requested=false;separate.requestStatus=event.type==='provider-invalidated'?'PROVIDER_LOST':'CLOSED_OBSERVED';separate.availability=event.type==='provider-invalidated'?STICKY_NOTE_PLATFORM_CAPABILITY.UNAVAILABLE:(separate.capabilityAdvertised?STICKY_NOTE_PLATFORM_CAPABILITY.AVAILABLE:STICKY_NOTE_PLATFORM_CAPABILITY.UNAVAILABLE);separate.code=event.code||separate.requestStatus;state.platform.alwaysOnTop.active=false;if(event.type==='provider-invalidated'){state.platform.alwaysOnTop.availability=STICKY_NOTE_PLATFORM_CAPABILITY.UNAVAILABLE;state.platform.alwaysOnTop.requestStatus='PROVIDER_LOST';state.platform.alwaysOnTop.code=event.code||'PLATFORM_WINDOW_PROVIDER_LOST';}this._record('platform.window.lifecycle',{noteId:state.noteId,presentationId:state.presentationId,eventType:event.type,code:event.code||null,contentDeleted:false,bindingDeleted:false,lifecycle:state.lifecycle});}}
  _viewportBounds(){
    const raw=this.viewport(),width=Math.max(1,num(raw.width,1280)),height=Math.max(1,num(raw.height,720)),fallback=this.policy.viewportInset;
    const left=Math.max(0,num(raw.leftInset,fallback)),top=Math.max(0,num(raw.topInset,fallback));
    const right=Math.max(left+1,width-Math.max(0,num(raw.rightInset,fallback))),bottom=Math.max(top+1,height-Math.max(0,num(raw.bottomInset,fallback)));
    return {width:round(width),height:round(height),left:round(left),top:round(top),right:round(right),bottom:round(bottom),availableWidth:round(right-left),availableHeight:round(bottom-top)};
  }
  _geometry(value:Partial<StickyGeometry>={}){
    for(const key of ['x','y','width','height'])if(value[key]!==undefined&&!finite(value[key]))throw Error('INVALID_STICKY_NOTE_WINDOW_GEOMETRY_NONFINITE:'+key);
    if(value.width!==undefined&&Number(value.width)<=0)throw Error('INVALID_STICKY_NOTE_WINDOW_GEOMETRY_NONPOSITIVE:width');
    if(value.height!==undefined&&Number(value.height)<=0)throw Error('INVALID_STICKY_NOTE_WINDOW_GEOMETRY_NONPOSITIVE:height');
    const bounds=this._viewportBounds(),minWidth=Math.min(bounds.availableWidth,Math.max(1,num(this.policy.minWidth,280))),minHeight=Math.min(bounds.availableHeight,Math.max(1,num(this.policy.minHeight,180)));
    const width=clamp(num(value.width,this.policy.defaultWidth),minWidth,bounds.availableWidth),height=clamp(num(value.height,this.policy.defaultHeight),minHeight,bounds.availableHeight);
    const x=clamp(num(value.x,this.policy.defaultX),bounds.left,Math.max(bounds.left,bounds.right-width)),y=clamp(num(value.y,this.policy.defaultY),bounds.top,Math.max(bounds.top,bounds.bottom-height));
    return {x:round(x),y:round(y),width:round(width),height:round(height)};
  }
  // Only notes without user-supplied coordinates may move for discoverability.
  // Preserve exact custom or previously saved geometry, including deliberate overlap.
  _cascadeAutoPlacement(state:StickyWindowState){
    if(!this.autoPlacementIds.delete(state.noteId))return;
    const peers=[...this.windows.values()].filter(item=>item!==state&&item.lifecycle==='open'&&item.presentationMode!=='badges');
    const base=state.geometry,titleReachability=Math.min(48,this.policy.titleReachabilityPx);
    const collides=(candidate:StickyGeometry,peer:StickyWindowState)=>{
      const other=peer.geometry;
      const horizontal=Math.min(candidate.x+candidate.width,other.x+other.width)-Math.max(candidate.x,other.x);
      return horizontal>0&&Math.abs(candidate.y-other.y)<titleReachability+8;
    };
    if(!peers.some(peer=>collides(base,peer)))return;
    for(const offset of [56,112,168,224,-56,-112,-168,-224]){
      const candidate=this._geometry({...base,y:base.y+offset});
      if(candidate.y===base.y||peers.some(peer=>collides(candidate,peer)))continue;
      Object.assign(state.geometry,candidate);
      this.desiredGeometry.set(state.noteId,clone(state.geometry));
      this._record('window.auto-cascade',{noteId:state.noteId,offset:round(candidate.y-base.y),reason:'ENSURE_VISIBLE_SECOND_NOTE_HEADER',explicitGeometryProtected:true,domainDataChanged:false});
      return;
    }
    // A tiny viewport may admit no nonoverlapping heading: do not lie about reachability.
    this._record('window.auto-cascade-unavailable',{noteId:state.noteId,reason:'NO_NON_OVERLAPPING_HEADER_POSITION',domainDataChanged:false});
  }
  _capabilityProjection(){return {
    alwaysOnTop:{capabilityAdvertised:this.capability.alwaysOnTop,availability:this.capability.alwaysOnTop?STICKY_NOTE_PLATFORM_CAPABILITY.AVAILABLE:STICKY_NOTE_PLATFORM_CAPABILITY.UNAVAILABLE,requested:false,requestStatus:'NOT_REQUESTED',active:false,code:this.capability.alwaysOnTop?'SUPPORTED_BY_BRIDGE':'NO_PLATFORM_BRIDGE_SUPPORT'},
    separateWindow:{capabilityAdvertised:this.capability.separateWindow,availability:this.capability.separateWindow?STICKY_NOTE_PLATFORM_CAPABILITY.AVAILABLE:STICKY_NOTE_PLATFORM_CAPABILITY.UNAVAILABLE,requested:false,requestStatus:'NOT_REQUESTED',active:false,code:this.capability.separateWindow?'SUPPORTED_BY_BRIDGE':'NO_PLATFORM_BRIDGE_SUPPORT'}
  };}
  register(noteId,{geometry={},open=true,pinned=false,invokerId=null,focusReturnId=null,surfaceContext=null}: {geometry?:Partial<StickyGeometry>;open?:boolean;pinned?:boolean;invokerId?:string|null;focusReturnId?:string|null;surfaceContext?:StickySurfaceContext|null}={}){
    const id=String(noteId||'').trim();if(!id)throw Error('STICKY_NOTE_ID_REQUIRED');
    const existing=this.windows.get(id);if(existing)return this.window(id);
    const state:StickyWindowState={noteId:id,presentationId:presentationId(id),geometry:this._geometry(geometry),lifecycle:open?'open':'hidden',pinned:!!pinned,zOrder:++this.zSequence,focus:{invokerId:invokerId?String(invokerId):null,focusReturnId:focusReturnId?String(focusReturnId):invokerId?String(invokerId):null,lastFocusIntent:open?'WINDOW':'INVOKER'},owningSurfaceContext:owningSurfaceContext({...surfaceContext,focusReturnId:focusReturnId??surfaceContext?.focusReturnId},id),platform:this._capabilityProjection()};
    this.windows.set(id,state);
    this.desiredGeometry.set(id,{x:num(geometry.x,this.policy.defaultX),y:num(geometry.y,this.policy.defaultY),width:num(geometry.width,this.policy.defaultWidth),height:num(geometry.height,this.policy.defaultHeight)});
    if(geometry.x===undefined&&geometry.y===undefined)this.autoPlacementIds.add(id);
    if(open){this._cascadeAutoPlacement(state);this.activePresentationId=state.presentationId;}
    this._record('window.register',{noteId:id,presentationId:state.presentationId,lifecycle:state.lifecycle});return this.window(id);
  }
  _state(noteId){const state=this.windows.get(String(noteId));if(!state)throw Error('UNKNOWN_STICKY_NOTE_WINDOW:'+String(noteId));return state;}
  window(noteId){const state=this._state(noteId),active=state.presentationId===this.activePresentationId&&state.lifecycle==='open';return {...clone(state),active,minimized:{supported:false,status:'UNSUPPORTED'},viewport:this._viewportBounds(),owner:this.owner,policyRevision:this.policy.revision};}
  snapshot(){return {owner:this.owner,contract:this.contract,policyRevision:this.policy.revision,activePresentationId:this.activePresentationId,windows:[...this.windows.keys()].map(id=>this.window(id)),lastReceipt:this.receipts.length?clone(this.receipts.at(-1)):null};}
  activate(noteId){const state=this._state(noteId);if(state.lifecycle!=='open')return {ok:false,code:'WINDOW_HIDDEN',window:this.window(noteId)};this.activePresentationId=state.presentationId;state.zOrder=++this.zSequence;this._record('window.activate',{noteId:state.noteId,presentationId:state.presentationId,zOrder:state.zOrder,presentationOnly:true});return {ok:true,code:'ACTIVE',window:this.window(noteId)};}
  setPinned(noteId,pinned){const state=this._state(noteId);state.pinned=!!pinned;this._record('window.pin',{noteId:state.noteId,pinned:state.pinned,scope:'CEP_PRESENTATION_ONLY',osAlwaysOnTop:state.platform.alwaysOnTop.active});return this.window(noteId);}
  hide(noteId,{focusReturnId=null}={}){const state=this._state(noteId);this._invalidateSeparateWindow(noteId,'STICKY_HIDDEN');state.lifecycle='hidden';if(this.activePresentationId===state.presentationId)this.activePresentationId=null;const target=focusReturnId?String(focusReturnId):state.focus.focusReturnId;state.focus.lastFocusIntent='INVOKER';this._record('window.hide',{noteId:state.noteId,presentationId:state.presentationId,contentDeleted:false,sourceDeleted:false,bindingDeleted:false,persistenceChanged:false,focusReturnId:target});return {window:this.window(noteId),focusReturnId:target};}
  open(noteId,{focus='window'}={}){const state=this._state(noteId);if(state.lifecycle!=='open')this._invalidateSeparateWindow(noteId,'STICKY_REOPENED');if(state.presentationMode==='badges')state.presentationMode='anchored';state.lifecycle='open';Object.assign(state.geometry,this._geometry(state.presentationMode!=='anchored'?(this.desiredGeometry.get(state.noteId)||state.geometry):state.geometry));this._cascadeAutoPlacement(state);state.focus.lastFocusIntent=focus==='invoker'?'INVOKER':'WINDOW';this.activate(noteId);this._record('window.open',{noteId:state.noteId,presentationId:state.presentationId,reopenedIdentityPreserved:true,focusIntent:state.focus.lastFocusIntent});return this.window(noteId);}
  setOwningSurfaceContext(noteId,context:StickySurfaceContext={}){const state=this._state(noteId);this._invalidateSeparateWindow(noteId,'STICKY_CONTEXT_CHANGED');state.owningSurfaceContext=owningSurfaceContext({...context,focusReturnId:context.focusReturnId??state.focus.focusReturnId},state.noteId);this._record('window.owning-surface-context',{noteId:state.noteId,surfaceId:state.owningSurfaceContext.surfaceId,domainKind:state.owningSurfaceContext.domainKind,route:state.owningSurfaceContext.route,sourceBindingOwned:false,contextOwned:false});return this.window(noteId);}
  setGeometry(noteId,geometry,{reason='set'}={}){const state=this._state(noteId),before=clone(state.geometry),intent={...(this.desiredGeometry.get(state.noteId)||state.geometry),...geometry},next=this._geometry(intent);this.desiredGeometry.set(state.noteId,clone(intent));Object.assign(state.geometry,next);this._record('window.geometry',{noteId:state.noteId,reason,before,after:next});return this.window(noteId);}
  setPresentationMode(noteId,mode,anchor=null){
    const state=this._state(noteId);
    if(!['sticky','anchored','badges'].includes(mode))throw Error('STICKY_PRESENTATION_MODE_INVALID');
    if(mode==='badges'&&(state.owningSurfaceContext.surfaceId!=='visualize'||!state.owningSurfaceContext.objectId||state.owningSurfaceContext.objectId==='visualize'))throw Error('STICKY_EXACT_OBJECT_ANCHOR_REQUIRED');
    if(mode==='anchored'){
      if(!anchor||anchor.objectId!==state.owningSurfaceContext.objectId||!anchor.objectId||![anchor.left,anchor.right,anchor.top,anchor.bottom].every(Number.isFinite)||anchor.right<anchor.left||anchor.bottom<anchor.top)throw Error('STICKY_EXACT_OBJECT_ANCHOR_REQUIRED');
      const bounds=this._viewportBounds(),width=Math.min(360,bounds.availableWidth),height=Math.min(300,bounds.availableHeight);
      const x=anchor.right+width+12<=bounds.right?anchor.right+12:anchor.left-width-12;
      const geometry=this._geometry({x,y:anchor.top,width,height});
      if(state.presentationMode==='anchored'&&JSON.stringify(state.geometry)===JSON.stringify(geometry))return this.window(noteId);
      if(state.presentationMode!=='anchored'&&!state.stickyGeometry)state.stickyGeometry=clone(this.desiredGeometry.get(state.noteId)||state.geometry);
      Object.assign(state.geometry,geometry);
    }else if(mode==='sticky'&&state.stickyGeometry){Object.assign(state.geometry,this._geometry(state.stickyGeometry));this.desiredGeometry.set(state.noteId,clone(state.stickyGeometry));delete state.stickyGeometry;}
    state.presentationMode=mode;
    this._record('window.presentation-mode',{noteId:state.noteId,mode,presentationId:state.presentationId,sameContentOwner:true,sameBindingOwner:true});
    return this.window(noteId);
  }
  reclamp(noteId,{reason='viewport'}={}){const state=this._state(noteId),before=clone(state.geometry),intent=state.presentationMode!=='anchored'?(this.desiredGeometry.get(state.noteId)||state.geometry):state.geometry,next=this._geometry(intent);Object.assign(state.geometry,next);this._record('window.reclamp',{noteId:state.noteId,reason,before,after:next,reachable:true,titleReachabilityPx:Math.min(this.policy.titleReachabilityPx,next.height)});return this.window(noteId);}
  reclampAll({reason='viewport'}={}){return [...this.windows.keys()].map(id=>this.reclamp(id,{reason}));}
  overflowProjection(noteId,{contentHeight=0,toolbarHeight=42,statusHeight=34,titleHeight=44}={}){const state=this._state(noteId),windowHeight=state.geometry.height,total=Math.max(0,num(contentHeight,0))+Math.max(0,num(toolbarHeight,0))+Math.max(0,num(statusHeight,0))+Math.max(0,num(titleHeight,0)),maxScroll=Math.max(0,total-windowHeight);return {owner:this.owner,noteId:state.noteId,strategy:this.policy.overflowStrategy,overflowY:'auto',internalScrollRequired:maxScroll>0,maxScroll:round(maxScroll),bottomToolbarReachable:true,statusRegionReachable:true};}
  presentation(noteId){const state=this._state(noteId),window=this.window(noteId);return {owner:this.owner,contract:this.contract,presentation:STICKY_NOTE_WINDOW_PRESENTATION,noteId:state.noteId,presentationId:state.presentationId,lifecycle:state.lifecycle,pinned:state.pinned,zOrder:state.zOrder,geometry:clone(state.geometry),owningSurfaceContext:clone(state.owningSurfaceContext),platform:clone(state.platform),actions:{pin:{scope:'CEP_PRESENTATION_ONLY',pressed:state.pinned,label:state.pinned?'إلغاء تثبيت الملاحظة داخل CEP':'تثبيت الملاحظة داخل CEP'},separateWindow:{capability:state.platform.separateWindow.availability,scope:'OWNING_SURFACE',focusContext:'STICKY_NOTE',label:'فتح السطح المالك كاملًا في نافذة منفصلة مع إبقاء الملاحظة الحالية مركّزة'},close:{effect:'HIDE_PRESENTATION_ONLY',label:'إخفاء الملاحظة دون حذف محتواها'}},resizeHandles:RESIZE_HANDLE_PRESENTATION.map(handle=>({...handle})),keyboard:this.accessibleActions(noteId),viewport:window.viewport};}
  motionBinding(noteId,element,{edge=null}={}){const state=this._state(noteId);if(state.lifecycle!=='open')return null;const fallbackEdge=normalizeResizeEdge(edge),bounds=this._viewportBounds(),before=clone(state.geometry);return {id:state.presentationId,element,geometry:state.geometry,resizeEdge:fallbackEdge,resolveResizeEdge:target=>{const raw=target?.closest?.('[data-note-resize]')?.dataset?.noteResize;return raw?normalizeResizeEdge(raw):fallbackEdge},bounds:()=>{const b=this._viewportBounds();return {left:b.left,top:b.top,right:b.right,bottom:b.bottom}},minWidth:this.policy.minWidth,minHeight:this.policy.minHeight,maxWidth:bounds.availableWidth,maxHeight:bounds.availableHeight,minimumVisibleTitle:this.policy.titleReachabilityPx,keepFullyVisible:true,commit:receipt=>{Object.assign(state.geometry,this._geometry(state.geometry));this.desiredGeometry.set(state.noteId,receipt.action==='resize'?clone(state.geometry):{...(this.desiredGeometry.get(state.noteId)||state.geometry),x:state.geometry.x,y:state.geometry.y});this.activate(noteId);this._record(receipt.action==='resize'?'window.pointer.resize':'window.pointer.move',{noteId:state.noteId,edge:receipt.edge,before,after:state.geometry,cancelled:false})},cancel:receipt=>{this._record('window.pointer.cancel',{noteId:state.noteId,edge:receipt.edge,before,after:state.geometry,cancelled:true,rollbackExact:JSON.stringify(before)===JSON.stringify(state.geometry)})}};}
  keyboardGeometry(noteId,event:{key?:string;altKey?:boolean;shiftKey?:boolean;preventDefault?:()=>void}={},options:{moveStep?:number;resizeStep?:number}={}){
    const key=String(event.key||'');if(event.altKey!==true||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key))return {handled:false,code:'WINDOW_KEY_PASSTHROUGH',owner:this.owner};
    const state=this._state(noteId);if(state.lifecycle!=='open')return {handled:false,code:'WINDOW_HIDDEN',owner:this.owner};event.preventDefault?.();
    const resize=event.shiftKey===true,moveStep=Math.max(1,num(options.moveStep,this.policy.keyboardMoveStep)),resizeStep=Math.max(1,num(options.resizeStep,this.policy.keyboardResizeStep)),before=clone(state.geometry),next={...state.geometry};
    if(resize){if(key==='ArrowRight')next.width+=resizeStep;if(key==='ArrowLeft')next.width-=resizeStep;if(key==='ArrowDown')next.height+=resizeStep;if(key==='ArrowUp')next.height-=resizeStep;}else{if(key==='ArrowRight')next.x+=moveStep;if(key==='ArrowLeft')next.x-=moveStep;if(key==='ArrowDown')next.y+=moveStep;if(key==='ArrowUp')next.y-=moveStep;}
    Object.assign(state.geometry,this._geometry(next));this.desiredGeometry.set(state.noteId,resize?clone(state.geometry):{...(this.desiredGeometry.get(state.noteId)||state.geometry),x:state.geometry.x,y:state.geometry.y});this.activate(noteId);this._record(resize?'window.keyboard.resize':'window.keyboard.move',{noteId:state.noteId,key,before,after:state.geometry,globalKeymapShadowed:false});return {handled:true,code:resize?'KEYBOARD_RESIZE':'KEYBOARD_MOVE',window:this.window(noteId)};
  }
  accessibleActions(noteId){const state=this._state(noteId);return {owner:this.owner,noteId:state.noteId,move:{keys:'Alt+Arrow',label:'Move sticky note window',available:state.lifecycle==='open'},resize:{keys:'Alt+Shift+Arrow',label:'Resize sticky note window',available:state.lifecycle==='open',edges:[...WINDOW_RESIZE_EDGES]},close:{label:'Hide sticky note window without deleting note content',effect:'PRESENTATION_ONLY'}};}
  requestAlwaysOnTop(noteId,requested=true){
    this.capability=capabilityShape(this.capability.bridge);
    const state=this._state(noteId),projection=state.platform.alwaysOnTop,previous=projection.active,bridge=this.capability.bridge,generation=this.separateWindowGenerations.get(String(noteId))||0;
    if(projection.requestStatus==='PENDING')return {ok:false,code:'PLATFORM_WINDOW_ACTION_PENDING',projection:clone(projection)};
    if(!this.capability.alwaysOnTop||typeof this.capability.bridge.requestAlwaysOnTop!=='function'){projection.requestStatus='UNAVAILABLE';projection.code='UNAVAILABLE';return {ok:false,code:'UNAVAILABLE',projection:clone(projection)};}
    projection.requested=!!requested;
    const finish=(result:any)=>{if(this.windows.get(String(noteId))!==state||this.capability.bridge!==bridge||(this.separateWindowGenerations.get(String(noteId))||0)!==generation||state.lifecycle!=='open'){const receipt=this._record('platform.always-on-top.request',{noteId:state.noteId,requested:!!requested,attempted:true,ok:false,code:'STICKY_PLATFORM_ACTION_STALE',staleAcknowledgment:true});return {ok:false,code:'STICKY_PLATFORM_ACTION_STALE',projection:clone(projection),receipt};}const confirmed=result?.ok===true&&result.active===!!requested;projection.capabilityAdvertised=true;projection.active=confirmed?!!requested:previous;projection.availability=confirmed?(requested?STICKY_NOTE_PLATFORM_CAPABILITY.ACTIVE:STICKY_NOTE_PLATFORM_CAPABILITY.INACTIVE):STICKY_NOTE_PLATFORM_CAPABILITY.DENIED;projection.requestStatus=confirmed?'SUCCEEDED':'DENIED';projection.code=confirmed?'BRIDGE_CONFIRMED':result?.code||'BRIDGE_NOT_CONFIRMED';const receipt=this._record('platform.always-on-top.request',{noteId:state.noteId,requested:!!requested,attempted:true,ok:confirmed,code:projection.code,active:projection.active});return {ok:confirmed,code:projection.code,projection:clone(projection),receipt};};
    try{const result=this.capability.bridge.requestAlwaysOnTop({noteId:state.noteId,presentationId:state.presentationId,requested:!!requested});if(result&&typeof (result as any).then==='function'){projection.requestStatus='PENDING';return Promise.resolve(result).then(finish,error=>finish({ok:false,code:'BRIDGE_ERROR',reason:String(error)}));}return finish(result);}catch(error){return finish({ok:false,code:'BRIDGE_ERROR'});}
  }
  _invalidateSeparateWindow(noteId,code){
    const key=String(noteId);this.separateWindowGenerations.set(key,(this.separateWindowGenerations.get(key)||0)+1);
    if(this.separateWindowPending.has(key)){const projection=this._state(key).platform.separateWindow;projection.active=false;projection.requested=false;projection.requestStatus='CANCELED';projection.code=code;}
  }
  async requestSeparateWindowAsync(noteId){await this.capability.bridge.refreshCapabilities?.();return this.requestSeparateWindow(noteId);}
  requestSeparateWindow(noteId):any{
    const key=String(noteId),pending=this.separateWindowPending.get(key);if(pending)return pending;
    this.capability=capabilityShape(this.capability.bridge);
    const state=this._state(key),projection=state.platform.separateWindow,bridge=this.capability.bridge;
    const request=bridge.requestSeparateWindowAsync||bridge.requestSeparateWindow,detachScope='OWNING_SURFACE',context=clone(state.owningSurfaceContext),generation=this.separateWindowGenerations.get(key)||0;
    const focusContext={kind:'STICKY_NOTE',noteId:state.noteId,presentationId:state.presentationId,surfaceId:context.surfaceId,objectId:context.objectId,contextLens:context.contextLens,selectionFocus:context.selectionFocus};
    const surfaceIntent={scope:detachScope,preserveRoute:true,preserveObject:true,preserveContext:true,preserveSelection:true,preserveFocus:true,owningSurfaceContext:context,focusedContext:clone(focusContext)};
    const finish=(result:StickyBridgeRequestResult,attempted=true)=>{
      const current=this.windows.get(key),stale=current!==state||this.capability.bridge!==bridge||(this.separateWindowGenerations.get(key)||0)!==generation||state.lifecycle!=='open'||JSON.stringify(state.owningSurfaceContext)!==JSON.stringify(context);
      const confirmed=!stale&&attempted&&result?.ok===true&&result.active===true&&result.contextHandoffValid===true;
      const code=stale?'STICKY_DETACH_STALE':confirmed?'BRIDGE_CONFIRMED':result?.ok===true&&result.active===true?'DETACH_CONTEXT_HANDOFF_REQUIRED':result?.code||'BRIDGE_NOT_CONFIRMED';
      if(!stale){projection.capabilityAdvertised=this.capability.separateWindow;projection.active=confirmed;projection.availability=confirmed?STICKY_NOTE_PLATFORM_CAPABILITY.ACTIVE:attempted?STICKY_NOTE_PLATFORM_CAPABILITY.DENIED:STICKY_NOTE_PLATFORM_CAPABILITY.UNAVAILABLE;projection.requestStatus=confirmed?'SUCCEEDED':attempted?'DENIED':'UNAVAILABLE';projection.code=code;}
      const receipt=this._record('platform.separate-window.request',{noteId:state.noteId,detachScope,focusContext,surfaceIntent,attempted,ok:confirmed,code,requestStatus:projection.requestStatus,active:projection.active,capabilityAdvertised:projection.capabilityAdvertised,bridgeId:bridge.id||null,staleAcknowledgment:stale});
      return {ok:confirmed,code,detachScope,focusContext,surfaceIntent,projection:clone(projection),receipt};
    };
    if(!this.capability.separateWindow||typeof request!=='function')return finish({ok:false,code:'UNAVAILABLE'},false);
    if(state.lifecycle!=='open')return finish({ok:false,code:'STICKY_WINDOW_HIDDEN'},false);
    projection.requested=true;
    let result;try{result=request.call(bridge,{noteId:state.noteId,presentationId:state.presentationId,detachScope,focusContext,surfaceIntent});}catch{return finish({ok:false,code:'BRIDGE_ERROR'});}
    if(!result||typeof result.then!=='function')return finish(result||{});
    projection.requestStatus='PENDING';projection.code='NATIVE_ACK_PENDING';
    const task=Promise.resolve(result).then(value=>finish(value),()=>finish({ok:false,code:'BRIDGE_ERROR'}));
    this.separateWindowPending.set(key,task);const clear=()=>{if(this.separateWindowPending.get(key)===task)this.separateWindowPending.delete(key);};task.then(clear,clear);return task;
  }
}
