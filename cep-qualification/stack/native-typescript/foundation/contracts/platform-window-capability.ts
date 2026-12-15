import {losslessJson} from '../structured/json-text.js';

export const PLATFORM_WINDOW_CAPABILITY_CONTRACT=Object.freeze({id:'PlatformWindowCapability',version:'1.0.0',compatibility:'SEMVER',scope:'OS_NATIVE_PRESENTATION_CAPABILITY_ONLY',semanticOwner:false});
type NativeWindowClient = {
  openDetached:(presentationId:string,url:string)=>Promise<{providerEpoch?:number;[key:string]:unknown}>;
  focus:(presentationId:string)=>unknown;close:(presentationId:string)=>unknown;
  bounds:(presentationId:string)=>unknown;topmost:(presentationId:string,requested:boolean)=>unknown;
};
export class PlatformWindowCapabilityBridge{
  declare owner: string;
  declare contract: typeof PLATFORM_WINDOW_CAPABILITY_CONTRACT;
  declare client: NativeWindowClient|null;
  declare epoch: number|null;
  constructor(client:NativeWindowClient|null=null){this.owner='PlatformWindowCapability';this.contract=PLATFORM_WINDOW_CAPABILITY_CONTRACT;this.client=client;this.epoch=null;}
  capabilities(){return {alwaysOnTop:!!this.client,separateWindow:!!this.client};}
  async openDetached(presentationId,url){if(!this.client)return {ok:false,available:false,code:'PLATFORM_WINDOW_UNAVAILABLE'};const r=await this.client.openDetached(presentationId,url);this.epoch=r.providerEpoch??this.epoch;return r;}
  async focus(presentationId){return this.client?this.client.focus(presentationId):{ok:false,available:false,code:'PLATFORM_WINDOW_UNAVAILABLE'};}
  async close(presentationId){return this.client?this.client.close(presentationId):{ok:false,available:false,code:'PLATFORM_WINDOW_UNAVAILABLE'};}
  async bounds(presentationId){return this.client?this.client.bounds(presentationId):{ok:false,available:false,code:'PLATFORM_WINDOW_UNAVAILABLE'};}
  async setAlwaysOnTop(presentationId,requested){return this.client?this.client.topmost(presentationId,requested):{ok:false,available:false,code:'PLATFORM_WINDOW_UNAVAILABLE'};}
}
let cachedCapabilities: any = null;
let capabilitiesFetchPromise: Promise<any> | null = null;
// Provider availability is a short-lived observation, not an indefinite entitlement.
// An unresolved, expired or failed read must NEVER advertise native windows.
const CAPABILITY_OBSERVATION_TTL_MS = 1500;
const CAPABILITY_RETRY_MIN_MS = 750;
let capabilitiesObservedAt = 0;
let capabilitiesRequestedAt = 0;

async function refreshCapabilitiesAsync() {
  if (capabilitiesFetchPromise) return capabilitiesFetchPromise;
  const now = Date.now();
  if (now - capabilitiesRequestedAt < CAPABILITY_RETRY_MIN_MS) return null;
  capabilitiesRequestedAt = now;
  try {
    const url = (globalThis.CEP_LOCAL_RUNTIME_URL || 'http://127.0.0.1:4174') + '/v1/capabilities';
    capabilitiesFetchPromise = fetch(url)
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.ok === true) {
          cachedCapabilities = data;
          capabilitiesObservedAt = Date.now();
        } else {
          cachedCapabilities = null;
          capabilitiesObservedAt = 0;
        }
        capabilitiesFetchPromise = null;
        return data;
      })
      .catch(() => {
        cachedCapabilities = null;
        capabilitiesObservedAt = 0;
        capabilitiesFetchPromise = null;
        return null;
      });
    return capabilitiesFetchPromise;
  } catch {
    cachedCapabilities = null;
    capabilitiesObservedAt = 0;
    capabilitiesFetchPromise = null;
    return null;
  }
}
function observedCapabilities() {
  const now = Date.now();
  const fresh = cachedCapabilities && capabilitiesObservedAt > 0 &&
    now >= capabilitiesObservedAt && now - capabilitiesObservedAt <= CAPABILITY_OBSERVATION_TTL_MS;
  if (!fresh) void refreshCapabilitiesAsync();
  return fresh ? cachedCapabilities : null;
}

function asyncPost(path: string, body: any = null) {
  try {
    const url = (globalThis.CEP_LOCAL_RUNTIME_URL || 'http://127.0.0.1:4174') + path;
    fetch(url, {
      method: 'POST',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : null
    }).catch(() => {});
  } catch {}
}

function detachedContextHandoffIsValid(targetUrl,{noteId=null,runtimeSessionId=null,providerId=null}={}){
  try{
    const parsed=new URL(targetUrl,globalThis.location?.href||'http://127.0.0.1:4173/');
    if(noteId)return parsed.searchParams.get('detachedNoteId')===noteId&&Boolean(parsed.searchParams.get('detachedContextToken'));
    if(runtimeSessionId&&providerId)return parsed.searchParams.get('terminalSessionId')===runtimeSessionId&&
      parsed.searchParams.get('terminalProviderId')===providerId&&
      (!['DockerExecRuntimeAdapter','NativeApplianceRuntimeAdapter','NativeApplianceDisplayAdapter'].includes(providerId)||
        Boolean(parsed.searchParams.get('detachedContextToken')));
  }catch{}
  return false;
}

type PresentationContext = {presentationId:string;noteId:string|null;runtimeSessionId:string|null;providerId:string|null;nativeId:null;url:string;contextHandoffValid:true;providerEpoch:number};
type PresentationEvent = {type:string;presentationId:string;prior?:PresentationContext;presentation?:PresentationContext;[key:string]:unknown};
type PlatformDescriptor = {owner:string;providerId:string;providerEpoch:number;availability:string;available:boolean;alwaysOnTop:boolean;separateWindow:boolean;topmostAvailable:boolean;truthSource:string;presentations:PresentationContext[]};
export class LocalRuntimePlatformWindowBridge{
  declare id: string;
  declare contract: typeof PLATFORM_WINDOW_CAPABILITY_CONTRACT;
  declare urlForPresentation: (args:{presentationId:string;noteId?:string|null;runtimeSessionId?:string|null;providerId?:string|null})=>string|null|Promise<string|null>;
  declare presentations: Map<string,PresentationContext>;
  declare lastDescriptor: PlatformDescriptor | null;
  declare listeners: Set<(event:PresentationEvent)=>void>;
  declare reconcileIntervalMs: number;
  pendingOpens=new Map<string,{key:string;promise:Promise<any>}>();
  windowGenerations=new Map<string,number>();
  declare reconcileTimer: ReturnType<typeof setInterval> | null;
  constructor({urlForPresentation=null,reconcileIntervalMs=750}:{urlForPresentation?:((args:{presentationId:string;noteId?:string|null;runtimeSessionId?:string|null;providerId?:string|null})=>string|null|Promise<string|null>)|null;reconcileIntervalMs?:number}={}){this.id='LocalRuntimePlatformWindowBridge';this.contract=PLATFORM_WINDOW_CAPABILITY_CONTRACT;this.urlForPresentation=typeof urlForPresentation==='function'?urlForPresentation:(({presentationId})=>{const u=new URL(globalThis.location?.href||'http://127.0.0.1:4173/');u.searchParams.set('detachedPresentationId',presentationId);return u.href});this.presentations=new Map();this.lastDescriptor=null;this.listeners=new Set();this.reconcileIntervalMs=Math.max(250,Number(reconcileIntervalMs)||750);this.reconcileTimer=null;void refreshCapabilitiesAsync();}
  subscribe(handler){if(typeof handler!=='function')throw Error('PLATFORM_WINDOW_LISTENER_REQUIRED');this.listeners.add(handler);return ()=>this.listeners.delete(handler);}
  _emit(event){const frozen=Object.freeze({...event,owner:'PlatformWindowCapability'});for(const handler of [...this.listeners]){try{handler(frozen)}catch{}}return frozen;}
  _stopReconcile(){if(this.reconcileTimer!=null&&typeof clearInterval==='function')clearInterval(this.reconcileTimer);this.reconcileTimer=null;}
  _ensureReconcile(){if(this.reconcileTimer!=null||!this.presentations.size||typeof setInterval!=='function')return;this.reconcileTimer=setInterval(()=>{void this.reconcile().catch(()=>{})},this.reconcileIntervalMs);if(this.reconcileTimer&&typeof (this.reconcileTimer as unknown as {unref?:()=>void}).unref==='function')(this.reconcileTimer as unknown as {unref:()=>void}).unref();}
  _dropPresentation(presentationId,detail={}){const prior=this.presentations.get(presentationId)||null;if(!prior)return false;this.presentations.delete(presentationId);this._emit({type:'presentation-closed',presentationId,prior,...detail});if(!this.presentations.size)this._stopReconcile();return true;}
  _invalidateProvider(detail={}){const prior=[...this.presentations.values()];this.presentations.clear();this._stopReconcile();for(const presentation of prior)this._emit({type:'provider-invalidated',presentationId:presentation.presentationId,prior:presentation,...detail});}
  descriptor(){const c=observedCapabilities(),p=c?.capabilities?.platformWindow||c?.platformWindow||{},availability=p.availability||(c?'UNAVAILABLE':'UNVERIFIED'),available=availability==='AVAILABLE',previous=this.lastDescriptor,providerId=p.providerId||previous?.providerId||'cep-win32-sidecar',providerEpoch=p.providerEpoch??previous?.providerEpoch??1;if(c&&previous&&this.presentations.size&&(previous.available&&!available||previous.providerId!==providerId||previous.providerEpoch!==providerEpoch))this._invalidateProvider({code:!available?'PLATFORM_WINDOW_PROVIDER_LOST':'PLATFORM_WINDOW_PROVIDER_CHANGED',previousProviderId:previous.providerId,providerId,previousProviderEpoch:previous.providerEpoch,providerEpoch});const d={owner:'PlatformWindowCapability',providerId,providerEpoch,availability,available,alwaysOnTop:available,separateWindow:available,topmostAvailable:available,truthSource:'local-runtime-capability',presentations:[...this.presentations.values()]};if(c)this.lastDescriptor=d;return d;}
  capabilities(){const d=this.descriptor();return {alwaysOnTop:d.alwaysOnTop,separateWindow:d.separateWindow,availability:d.availability,providerId:d.providerId,providerEpoch:d.providerEpoch};}
  async refreshCapabilities(){if(!observedCapabilities())await refreshCapabilitiesAsync();return this.descriptor();}
  requestAlwaysOnTop({presentationId,requested}){return this.nativeAction('topmost',presentationId,{requested:!!requested});}
  requestSeparateWindow(args){return this.requestSeparateWindowAsync(args);}
  requestSeparateWindowAsync(args){
    const key=JSON.stringify(args),prior=this.pendingOpens.get(args.presentationId);
    if(prior)return prior.key===key?prior.promise:Promise.resolve({ok:false,active:false,code:'PLATFORM_WINDOW_OPEN_PENDING'});
    const task=this.nativeOpen(args);this.pendingOpens.set(args.presentationId,{key,promise:task});task.finally(()=>{if(this.pendingOpens.get(args.presentationId)?.promise===task)this.pendingOpens.delete(args.presentationId);}).catch(()=>{});return task;
  }
  /** Await the ephemeral context token AND a real native sidecar response.
   * No OPEN status or presentation mutation occurs for an unknown outcome. */
  async nativeOpen({presentationId,noteId=null,runtimeSessionId=null,providerId=null,url=null}){
    if(!(await this.refreshCapabilities()).available)return {ok:false,active:false,code:'PLATFORM_WINDOW_UNAVAILABLE'};
    const expectedEpoch=this.lastDescriptor?.providerEpoch??1,expectedProvider=this.lastDescriptor?.providerId,generation=this.windowGenerations.get(presentationId)||0;
    let targetUrl;
    try{targetUrl=url||await this.urlForPresentation({presentationId,noteId,runtimeSessionId,providerId});}
    catch{return {ok:false,active:false,code:'DETACH_CONTEXT_HANDOFF_REQUIRED'};}
    if(typeof targetUrl!=='string'||!detachedContextHandoffIsValid(targetUrl,{noteId,runtimeSessionId,providerId}))
      return {ok:false,active:false,code:'DETACH_CONTEXT_HANDOFF_REQUIRED'};
    if(!(await this.refreshCapabilities()).available||this.lastDescriptor?.providerEpoch!==expectedEpoch||this.lastDescriptor?.providerId!==expectedProvider||generation!==(this.windowGenerations.get(presentationId)||0))
      return {ok:false,active:false,code:'PLATFORM_WINDOW_PROVIDER_CHANGED'};
    let receipt;
    try{
      const response=await fetch((globalThis.CEP_LOCAL_RUNTIME_URL||'http://127.0.0.1:4174')+'/v1/platform/window/open',{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({presentationId,url:targetUrl})
      });
      receipt=await response.json();
      if(!response.ok||receipt?.ok!==true)throw Error(receipt?.code||'PLATFORM_WINDOW_OPEN_UNCONFIRMED');
    }catch{return {ok:false,active:false,code:'PLATFORM_WINDOW_OPEN_UNCONFIRMED'};}
    if(receipt.presentationId!==undefined&&receipt.presentationId!==presentationId)return {ok:false,active:false,code:'PLATFORM_WINDOW_RECEIPT_IDENTITY_MISMATCH'};
    const confirmed=await this.refreshCapabilities();
    if(generation!==(this.windowGenerations.get(presentationId)||0)){await this.nativeAction('close',presentationId,{},false);return {ok:false,active:false,code:'PLATFORM_WINDOW_OPEN_CANCELED'};}
    if(!confirmed.available||confirmed.providerId!==expectedProvider||confirmed.providerEpoch!==expectedEpoch||receipt.providerEpoch!==undefined&&receipt.providerEpoch!==expectedEpoch)
      return {ok:false,active:false,code:'PLATFORM_WINDOW_PROVIDER_CHANGED'};
    const value:PresentationContext={presentationId,noteId,runtimeSessionId,providerId,nativeId:null,url:targetUrl,contextHandoffValid:true,providerEpoch:expectedEpoch};
    this.presentations.set(presentationId,value);this._emit({type:'presentation-opened',presentationId,presentation:value,code:'OPEN_ACKNOWLEDGED'});this._ensureReconcile();
    return {ok:true,active:true,contextHandoffValid:true,code:'OPEN_ACKNOWLEDGED',presentationId,providerEpoch:expectedEpoch,providerReceipt:receipt};
  }
  async nativeAction(action:string,presentationId:string,extra:any={},fenceClose=true){
    if(action==='close'&&fenceClose)this.windowGenerations.set(presentationId,(this.windowGenerations.get(presentationId)||0)+1);
    if(!(await this.refreshCapabilities()).available)return {ok:false,active:false,available:false,code:'PLATFORM_WINDOW_UNAVAILABLE'};
    const epoch=this.lastDescriptor.providerEpoch,provider=this.lastDescriptor.providerId,generation=this.windowGenerations.get(presentationId)||0;
    try{
      const response=await fetch((globalThis.CEP_LOCAL_RUNTIME_URL||'http://127.0.0.1:4174')+'/v1/platform/window/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({presentationId,...extra})}),receipt=await response.json();
      if(!(await this.refreshCapabilities()).available||this.lastDescriptor.providerEpoch!==epoch||this.lastDescriptor.providerId!==provider||generation!==(this.windowGenerations.get(presentationId)||0)||receipt.providerEpoch!==undefined&&receipt.providerEpoch!==epoch)return {ok:false,code:'PLATFORM_WINDOW_PROVIDER_CHANGED'};
      if(receipt.presentationId!==undefined&&receipt.presentationId!==presentationId)return {ok:false,code:'PLATFORM_WINDOW_RECEIPT_IDENTITY_MISMATCH'};
      if(receipt.closedExternally===true&&receipt.lifecycle==='closed')this._dropPresentation(presentationId,{code:'WINDOW_CLOSED_EXTERNALLY',source:action});
      const bounds=receipt.bounds,finiteBounds=bounds&&['x','y','width','height'].every(key=>typeof bounds[key]==='number'&&Number.isFinite(bounds[key]))&&bounds.width>0&&bounds.height>0;
      const observed=action==='close'?receipt.closed===true:action==='focus'?receipt.focused===true:action==='bounds'?finiteBounds:action==='topmost'?receipt.requested===extra.requested&&receipt.observed===extra.requested&&receipt.active===extra.requested:false;
      if(!response.ok||receipt.ok!==true||!observed)return {ok:false,code:receipt.code||'PLATFORM_WINDOW_ACTION_UNCONFIRMED',providerReceipt:receipt};
      if(action==='close')this._dropPresentation(presentationId,{code:'WINDOW_CLOSE_CONFIRMED',source:action,providerEpoch:epoch});
      return {...receipt,ok:true,available:true,providerReceipt:receipt};
    }catch(error){return {ok:false,code:'PLATFORM_WINDOW_ACTION_UNCONFIRMED',reason:String(error?.message||error)};}
  }
  close(presentationId){return this.nativeAction('close',presentationId);}
  focus(presentationId){return this.nativeAction('focus',presentationId);}
  bounds(presentationId){return this.nativeAction('bounds',presentationId);}
  async reconcile(){const descriptor=await this.refreshCapabilities();if(descriptor.available)await Promise.all([...this.presentations.keys()].map(id=>this.bounds(id)));return descriptor;}

}

export const DETACH_CONTEXT_TTL_MS = 60000;

export function stageGovernedDetachedContext(payload: any, {storage = globalThis.sessionStorage, ttlMs = DETACH_CONTEXT_TTL_MS}: any = {}) {
  if (!payload) return null;
  const token = 'ctx-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  const now = Date.now();
  const envelope = {
    kind: payload.kind || 'STICKY_WHOLE_SURFACE_CONTEXT',
    payload: structuredClone(payload),
    createdAt: new Date(now).toISOString(),
    expiresAt: now + ttlMs,
    token
  };
  try {
    storage?.setItem?.('cep:detached:' + token, JSON.stringify(envelope));
  } catch {}
  return token;
}

export function validateAndConsumeGovernedDetachedContext(token: string | null, {storage = globalThis.sessionStorage, expectedKind = null}: any = {}) {
  if (!token || typeof token !== 'string') return { ok: false, code: 'TOKEN_REQUIRED', payload: null };
  const key = 'cep:detached:' + token;
  try {
    const raw = storage?.getItem?.(key);
    if (!raw) return { ok: false, code: 'DETACH_CONTEXT_NOT_FOUND', payload: null };
    storage?.removeItem?.(key);
    return validateDetachedEnvelope(JSON.parse(raw),token,expectedKind);
  } catch (error) {
    return { ok: false, code: 'DETACH_CONTEXT_CORRUPT', payload: null, error: String(error?.message || error) };
  }
}

function validateDetachedEnvelope(envelope,token,expectedKind){
  if(envelope?.token!==token||!Number.isFinite(envelope.expiresAt)||!envelope.payload||typeof envelope.kind!=='string')return {ok:false,code:'DETACH_CONTEXT_CORRUPT',payload:null};
  if(Date.now()>envelope.expiresAt)return {ok:false,code:'DETACH_CONTEXT_EXPIRED',payload:null};
  if(expectedKind&&envelope.kind!==expectedKind)return {ok:false,code:'DETACH_CONTEXT_KIND_MISMATCH',payload:null};
  return {ok:true,code:'DETACH_CONTEXT_VALIDATED',payload:envelope.payload,kind:envelope.kind};
}

const DETACH_PART_KIND='CEP_DETACHED_CONTEXT_PART';
// The provider's small-control endpoint has a 2 MiB per-request budget. Keep
// individual envelopes inside it without putting a ceiling on the document.
const DETACH_PART_CHARS=256*1024;

/** Broker transport is required across isolated native profiles; storage is an optional cache only. */
export async function stageBrokerDetachedContext(payload,{runtimeURL=globalThis.CEP_LOCAL_RUNTIME_URL||'http://127.0.0.1:4174',exchange=null,fetcher=globalThis.fetch}={}){
  const parts:string[]=[];
  try{
    const kind=payload?.kind;
    if(typeof kind!=='string'||!kind||!payload||typeof payload!=='object')return {ok:false,code:'DETACH_CONTEXT_PAYLOAD_REQUIRED'};
    const url=runtimeURL+'/v1/platform/detach-context';
    const stage=async(raw:string)=>{
      const response=await fetcher(url,{method:'POST',headers:{'content-type':'application/json'},body:raw});
      if(!response.ok)throw Error('DETACH_BROKER_UNAVAILABLE');
      const receipt=await response.json();
      if(!receipt?.ok||typeof receipt.token!=='string'||!receipt.token||receipt.ephemeral!==true||receipt.canonicalPersistence!==false)throw Error('DETACH_BROKER_INVALID_RECEIPT');
      return receipt;
    };
    let receipt;
    if(exchange){
      receipt=await exchange(url,structuredClone({kind,payload}));
      if(!receipt?.ok||typeof receipt.token!=='string'||!receipt.token||receipt.ephemeral!==true||receipt.canonicalPersistence!==false)return {ok:false,code:'DETACH_BROKER_INVALID_RECEIPT'};
    }else{
      const raw=losslessJson({kind,payload});
      if(raw.length<DETACH_PART_CHARS*2)receipt=await stage(raw);
      else{
        for(let offset=0;offset<raw.length;offset+=DETACH_PART_CHARS){
          const part={kind:DETACH_PART_KIND,payload:{index:parts.length,content:raw.slice(offset,offset+DETACH_PART_CHARS)}};
          parts.push((await stage(JSON.stringify(part))).token);
        }
        receipt=await stage(JSON.stringify({kind,payload:{detachedContextParts:parts}}));
      }
    }
    return {...receipt,owner:'PlatformWindowCapability',transport:'local-runtime-ephemeral-broker'};
  }catch(error){
    for(const token of parts)try{await fetcher(runtimeURL+'/v1/platform/detach-context/'+encodeURIComponent(token));}catch{}
    return {ok:false,code:error?.message==='DETACH_BROKER_INVALID_RECEIPT'?'DETACH_BROKER_INVALID_RECEIPT':'DETACH_BROKER_UNAVAILABLE'};
  }
}
export async function consumeBrokerDetachedContext(token,{expectedKind,runtimeURL=globalThis.CEP_LOCAL_RUNTIME_URL||'http://127.0.0.1:4174',fetcher=globalThis.fetch}:{expectedKind?:string;runtimeURL?:string;fetcher?:typeof globalThis.fetch}={}){
  if(!token||typeof token!=='string'||!expectedKind)return {ok:false,code:'TOKEN_REQUIRED',payload:null};
  try{
    const read=async(id:string,kind:string)=>{
      const response=await fetcher(runtimeURL+'/v1/platform/detach-context/'+encodeURIComponent(id)),receipt=await response.json();
      if(!response.ok||!receipt.ok)return {ok:false,code:receipt.code||'DETACH_BROKER_UNAVAILABLE',payload:null};
      if(receipt.token!==id||receipt.kind!==kind||receipt.ephemeral!==true||receipt.canonicalPersistence!==false||receipt.consumed!==true)return {ok:false,code:'DETACH_CONTEXT_KIND_MISMATCH',payload:null};
      return validateDetachedEnvelope(receipt,id,kind);
    };
    const root=await read(token,expectedKind),parts=root.payload?.detachedContextParts;
    if(!root.ok||parts===undefined)return root;
    if(!Array.isArray(parts)||!parts.length||new Set(parts).size!==parts.length||parts.some(id=>typeof id!=='string'||!id||id===token))return {ok:false,code:'DETACH_CONTEXT_CORRUPT',payload:null};
    const contents:string[]=[];
    for(const [index,id] of parts.entries()){
      const part=await read(id,DETACH_PART_KIND);
      if(!part.ok||part.payload?.index!==index||typeof part.payload?.content!=='string')return {ok:false,code:'DETACH_CONTEXT_CORRUPT',payload:null};
      contents.push(part.payload.content);
    }
    const envelope=JSON.parse(contents.join(''));
    return envelope?.kind===expectedKind&&envelope.payload?{...root,payload:envelope.payload}:{ok:false,code:'DETACH_CONTEXT_CORRUPT',payload:null};
  }catch{return {ok:false,code:'DETACH_BROKER_UNAVAILABLE',payload:null};}
}
