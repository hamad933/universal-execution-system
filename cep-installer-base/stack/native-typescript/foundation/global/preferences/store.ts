import {validateSelectionPalette} from './editor-palette.js';
import {readWorkspaceView} from './workspace-view.js';
import {validateConfiguredShortcut} from '../input-keymap.js';
import {mergeWorkingState} from '../../../adapters/persistence/working-state-merge.js';
import {PREFERENCE_DEFINITIONS,PREFERENCE_APPLICABILITY,preferenceApplies} from './schema.js';
export {PREFERENCE_DEFINITIONS,PREFERENCE_APPLICABILITY,preferenceApplies};
export const SCOPED_PREFERENCES_OWNER='ScopedPreferencesOwner';
export const SCOPED_PREFERENCES_CONTRACT=Object.freeze({id:SCOPED_PREFERENCES_OWNER,version:'1.0.0',storageKey:'cep-foundation.preferences.v1',applicabilityPolicyTag:'family-filter-v1'});
const clone=value=>structuredClone(value);
const scopePattern=/^(global|workspace:[\w-]+|surface:[\w-]+|view:[\w-]+:[\w-]+|component:[\w-]+:[\w-]+)$/;

// Built-ins are presentation-only recipes. They are not user-saved profiles and
// never enter export/import, so they cannot consume the 16 custom profile slots.
export const BUILTIN_PRESENTATION_PROFILES:Record<string,{title:string;values:Record<string,PreferenceScalar>}> = Object.freeze({
  'preset-default':{title:'Default',values:{density:'comfortable',toolbar:'full',left:'open',right:'open',guidance:false}},
  'preset-focus':{title:'Focus',values:{density:'compact',toolbar:'compact',left:'collapsed',right:'collapsed',guidance:false}},
  'preset-editing':{title:'Editing',values:{density:'comfortable',toolbar:'full',left:'open',right:'open',guidance:true}},
  'preset-exploration':{title:'Exploration',values:{density:'compact',toolbar:'compact',left:'open',right:'open',minimap:true,grid:true}},
  'preset-presentation':{title:'Presentation',values:{density:'comfortable',toolbar:'compact',left:'collapsed',right:'collapsed',guidance:false}},
  'preset-custom':{title:'Custom',values:{}}
});


/** The preference owner exposes an explicit storage and scope contract to all consumers.
 * These are the same canonical fields used at runtime; no shadow state is added.
 */
type PreferenceScalar = string | number | boolean;
type PreferenceContext = { workspace:string; surface:string; view:string; component:string; family:string };
type PreferenceStorage = { getItem(key:string):string|null; setItem(key:string,value:string):void; removeItem?(key:string):void };
type PreferencePersistence = { available:boolean; durable:boolean; lastOperation:string; error:string|null };
type PreferencePort = {read():Promise<{payload:unknown;revision?:number}>;save(snapshot:unknown):Promise<{ok:boolean;persisted?:boolean;[key:string]:unknown}>};

/** Canonical Global owner for preference scope, applicability, precedence and truthful persistence. */
export class ScopedPreferencesOwner {
  storage:PreferenceStorage|null;
  context:PreferenceContext;
  overrides:Record<string,Record<string,PreferenceScalar>>;
  error:string|null;
  persistence:PreferencePersistence;
  profiles:Record<string,{title:string;overrides:Record<string,Record<string,PreferenceScalar>>;keybindings:Record<string,string>}>={};
  keybindings:Record<string,string>={};
  dirty=false;
  private editEpoch=0;
  private retainedNavigationEpoch=-1;
  private persistenceBase:any=null;
  private localCommittedBase:any=null;
  private draining=false;
  private recoveryKey='cep-foundation.preferences.pending.v1';
  private recovery:any=null;
  private intentPaths=new Map<string,number>();
  private markIntent(path:string[]){this.intentPaths.set(JSON.stringify(path),this.editEpoch+1);}
  private applyIntent(merged:any,snapshot:any,paths:Map<string,number>){for(const key of paths.keys()){const path=JSON.parse(key);let from=snapshot,to=merged;for(const part of path.slice(0,-1)){from=from?.[part];to=to[part]??={};}const leaf=path.at(-1);if(from&&Object.hasOwn(from,leaf))to[leaf]=clone(from[leaf]);else delete to[leaf];}return merged;}
  private legacySnapshot:unknown|null=null;
  private hydrationGeneration=0;
  private customPrePreset:{overrides:Record<string,Record<string,PreferenceScalar>>;keybindings:Record<string,string>}|null=null;
  private activeBuiltIn:string|null=null;
  persistencePort:PreferencePort|null=null;
  pendingPersistence:Promise<any>=Promise.resolve({ok:false,durable:false,code:'NOT_SAVED'});
  private paletteChannel:BroadcastChannel|null=null;
  private paletteListeners=new Set<()=>void>();
  private paletteSignature='';
  private sharedListeners=new Set<()=>void>();
  private workspaceSignature='';
  subscribe(listener:()=>void){this.workspaceSignature=this.workspacePreferenceSignature();this.sharedListeners.add(listener);return ()=>this.sharedListeners.delete(listener);}
  subscribePalette(listener:()=>void){this.paletteListeners.add(listener);return ()=>this.paletteListeners.delete(listener);}
  private workspacePreferenceSignature(){return JSON.stringify(['workspaceViewGlobal','workspaceViewSurface','localNavigationHeight','localNavigationCollapsed'].map(key=>this.resolve(key).preferredValue));}
  private notifyPalette(){for(const listener of this.paletteListeners)listener();const signature=this.workspacePreferenceSignature();if(signature!==this.workspaceSignature){this.workspaceSignature=signature;for(const listener of this.sharedListeners)listener();}}
  private sharedPaletteSignature(){const keys=['textColorPalette','highlightPalette','workspaceViewGlobal','workspaceViewSurface','localNavigationHeight','localNavigationCollapsed'];return JSON.stringify(Object.entries(this.overrides).filter(([scope])=>scope!=='session').sort(([a],[b])=>a.localeCompare(b)).map(([scope,values])=>[scope,keys.filter(key=>values[key]!==undefined).map(key=>[key,values[key]])]).filter(([,values])=>values.length));}
  private paletteCommitted(){const signature=this.sharedPaletteSignature();if(signature===this.paletteSignature)return;this.paletteSignature=signature;this.notifyPalette();this.paletteChannel?.postMessage({kind:'AUTHORITATIVE_PALETTE_CHANGED'});}
  async refreshSharedPalettes(){
    await this.pendingPersistence.catch(()=>undefined);if(this.dirty||!this.persistencePort)return {ok:false,code:'LOCAL_PREFERENCES_PENDING'};
    const epoch=this.editEpoch,port=this.persistencePort,receipt=await port.read();if(epoch!==this.editEpoch||port!==this.persistencePort||this.dirty)return {ok:false,code:'PALETTE_REFRESH_SUPERSEDED'};
    const payload:any=receipt.payload;if(payload?.kind!=='cep-foundation-preferences'||payload.schemaVersion!==1)return {ok:false,code:'PALETTE_READ_INVALID'};
    const keys=['textColorPalette','highlightPalette','workspaceViewGlobal','workspaceViewSurface','localNavigationHeight','localNavigationCollapsed'];
    const scopes=new Set([...Object.keys(this.overrides),...Object.keys(payload.overrides||{})]);scopes.delete('session');
    for(const scope of scopes)for(const key of keys)if(payload.overrides?.[scope]?.[key]!==undefined)this.validate(key,payload.overrides[scope][key]);
    for(const scope of scopes)for(const key of keys){const value=payload.overrides?.[scope]?.[key];if(value===undefined)delete (this.overrides[scope]??={})[key];else (this.overrides[scope]??={})[key]=value;}
    const signature=this.sharedPaletteSignature();if(signature!==this.paletteSignature){this.paletteSignature=signature;this.notifyPalette();}return {ok:true,revision:receipt.revision,readback:true};
  }
  constructor(storage:PreferenceStorage|null=null,context:Partial<PreferenceContext>={workspace:'W02',surface:'library',view:'main',component:'workspace',family:'structured'}){this.storage=storage;this.context={workspace:'W02',surface:'library',view:'main',component:'workspace',family:'structured',...context};this.overrides={};this.error=null;this.persistence={available:!!storage&&typeof storage.getItem==='function'&&typeof storage.setItem==='function',durable:false,lastOperation:'init',error:null};this.load();
    // A tab retains its own pending intent across document navigation. Other tabs
    // must not overwrite or replay this tab's recovery snapshot.
    try{if(typeof window!=='undefined'){let id=sessionStorage.getItem('cep:preference-tab');if(!id){id=crypto.randomUUID();sessionStorage.setItem('cep:preference-tab',id);}this.recoveryKey+=':'+id;}const raw=this.storage?.getItem(this.recoveryKey);if(raw)this.recovery=JSON.parse(raw);if(this.recovery?.snapshot){this.import(this.recovery.snapshot);this.persistenceBase=clone(this.recovery.base);for(const path of this.recovery.intentPaths||[]){const parts=JSON.parse(path);if(Array.isArray(parts)&&(parts.length===1&&['overrides','keybindings','profiles'].includes(parts[0])||parts.length===2&&(parts[0]==='keybindings'&&/^[a-zA-Z][\w.-]{0,149}$/.test(parts[1])||parts[0]==='profiles'&&/^profile-[a-zA-Z0-9-]{1,100}$/.test(parts[1]))||parts.length===3&&parts[0]==='overrides'&&scopePattern.test(parts[1])&&Object.hasOwn(PREFERENCE_DEFINITIONS,parts[2])))this.intentPaths.set(path,0);}this.dirty=true;this.persistence={available:true,durable:false,lastOperation:'local-recovery',error:null};}}catch{}
  }
  updateContext(patch:Partial<Pick<PreferenceContext,'view'|'component'>>){
    for(const [field,value] of Object.entries(patch)){if(!['view','component'].includes(field)||typeof value!=='string'||!/[a-zA-Z0-9_-]{1,64}/.test(value))throw Error('INVALID_PREFERENCE_CONTEXT');}
    this.context={...this.context,...patch};return {...this.context};
  }
  scopes(){const c=this.context;return ['global',`workspace:${c.workspace}`,`surface:${c.surface}`,`view:${c.surface}:${c.view}`,`component:${c.surface}:${c.component}`,'session'];}
  isApplicable(key,context=this.context){if(!PREFERENCE_DEFINITIONS[key])throw Error('UNKNOWN_PREFERENCE:'+key);return preferenceApplies(key,context.family||'global');}
  applicability(key,context=this.context){return {key,family:context.family||'global',applicable:this.isApplicable(key,context),families:[...(PREFERENCE_APPLICABILITY[key]||[])],policyTag:SCOPED_PREFERENCES_CONTRACT.applicabilityPolicyTag};}
  validate(key,value){if(key==='spatialNavigatorGeometry'){if(typeof value!=='string'||value.length>256)throw Error('NAVIGATOR_GEOMETRY_INVALID');if(value!==''){const g=JSON.parse(value);if(!g||Object.keys(g).length!==4||!['x','y','width','height'].every(k=>Number.isFinite(g[k]))||g.width<=0||g.height<=0)throw Error('NAVIGATOR_GEOMETRY_INVALID');}}if(key==='workspaceViewGlobal'||key==='workspaceViewSurface')readWorkspaceView(value);if(key==='textColorPalette'||key==='highlightPalette')validateSelectionPalette(key==='textColorPalette'?'color':'highlight',value);const d=PREFERENCE_DEFINITIONS[key];if(!d)throw Error('UNKNOWN_PREFERENCE:'+key);if(d.values&&!d.values.includes(value))throw Error('INVALID_PREFERENCE:'+key);if(typeof d.safeDefault==='boolean'&&typeof value!=='boolean')throw Error('INVALID_BOOLEAN:'+key);if(typeof d.safeDefault==='number'&&(!Number.isFinite(value)||value<d.min||value>d.max))throw Error('OUT_OF_RANGE:'+key);return value;}
  set(key,value,scope='global'){if(!this.scopes().includes(scope))throw Error('INVALID_SCOPE');if(!this.isApplicable(key))throw Error('PREFERENCE_NOT_APPLICABLE:'+key+':'+this.context.family);this.validate(key,value);if(scope!=='session')this.markIntent(['overrides',scope,key]);(this.overrides[scope]??={})[key]=value;if(scope==='session')return {ok:true,durable:false,code:'SESSION_ONLY',presentationOnly:true};return this.save();}
  setMany(values:Record<string,PreferenceScalar>,scope='global'){if(!this.scopes().includes(scope))throw Error('INVALID_SCOPE');for(const [key,value] of Object.entries(values)){if(!this.isApplicable(key))throw Error('PREFERENCE_NOT_APPLICABLE:'+key+':'+this.context.family);this.validate(key,value);}if(scope!=='session')for(const key of Object.keys(values))this.markIntent(['overrides',scope,key]);Object.assign(this.overrides[scope]??={},values);if(scope==='session')return {ok:true,durable:false,code:'SESSION_ONLY',presentationOnly:true};return this.save();}
  resetAll(){this.markIntent(['overrides']);this.markIntent(['keybindings']);const session=this.overrides.session;this.overrides=session?{session}:{};this.keybindings={};return this.save();}
  async initializePersistence(port:PreferencePort){
    const generation=++this.hydrationGeneration,startedAtEpoch=this.editEpoch;
    this.persistencePort=port;if(typeof window!=='undefined'&&typeof BroadcastChannel==='function'&&!this.paletteChannel){this.paletteChannel=new BroadcastChannel('cep.shared-editor-palettes.v1');this.paletteChannel.onmessage=event=>{if(event.data?.kind==='AUTHORITATIVE_PALETTE_CHANGED')void this.refreshSharedPalettes().catch(()=>undefined);};window.addEventListener('focus',()=>void this.refreshSharedPalettes().catch(()=>undefined));}
    try{
      const receipt=await port.read();
      if(generation!==this.hydrationGeneration||port!==this.persistencePort)return {ok:false,durable:false,code:'SUPERSEDED_SQLITE_LOAD'};
      // A stale asynchronous hydration must never replace a newer in-memory edit,
      // even when that edit's SQLite acknowledgement is still in flight.
      if(this.editEpoch!==startedAtEpoch){
        this.persistence={...this.persistence,available:true};
        return {ok:true,durable:this.persistence.durable,code:'STALE_SQLITE_LOAD_SKIPPED',workingStateRetained:true};
      }
      if(receipt.payload!==null&&receipt.payload!==undefined){
        this.import(receipt.payload);
        this.persistenceBase=clone(receipt.payload);
        this.legacySnapshot=null;
        this.dirty=false;
        this.error=null;
        this.persistence={available:true,durable:true,lastOperation:'sqlite-load',error:null};
        if(this.recovery?.snapshot){const recovered=this.applyIntent(mergeWorkingState(this.recovery.base||receipt.payload,this.recovery.snapshot,receipt.payload).payload,this.recovery.snapshot,this.intentPaths);this.import(recovered);this.recovery=null;this.save();return {ok:true,durable:false,code:'PENDING_PREFERENCES_RECOVERED',workingStateRetained:true};}
        return {ok:true,durable:true,code:'SQLITE_LOADED'};
      }
      if(this.legacySnapshot!==null){
        // Revision zero must be witnessed by the owning SQLite read, not inferred.
        if(receipt.revision!==0){
          this.dirty=true;
          this.error='PREFERENCE_MIGRATION_BASE_REVISION_UNVERIFIED';
          this.persistence={available:true,durable:false,lastOperation:'legacy-migration-blocked',error:this.error};
          return {ok:false,durable:false,code:this.error,workingStateRetained:true};
        }
        const candidate=clone(this.legacySnapshot),atMigrationEpoch=this.editEpoch;
        this.dirty=true;
        this.persistence={available:true,durable:false,lastOperation:'legacy-migration-pending',error:null};
        const migration=this.pendingPersistence.catch(()=>undefined).then(()=>port.save(candidate));
        this.pendingPersistence=migration;
        try{
          const committed=await migration;
          if(committed?.ok!==true||committed.persisted!==true||committed.readback!==true)throw Error(String(committed?.code||'PREFERENCE_MIGRATION_READBACK_REQUIRED'));
          if(generation!==this.hydrationGeneration||port!==this.persistencePort)return {ok:false,durable:false,code:'SUPERSEDED_SQLITE_MIGRATION'};
          this.legacySnapshot=null;
          this.persistenceBase=clone(candidate);
          const newerEdits=this.editEpoch!==atMigrationEpoch;
          this.dirty=newerEdits;
          this.error=null;
          this.persistence={available:true,durable:!newerEdits,lastOperation:'legacy-sqlite-migration',error:null};
          return {ok:true,durable:!newerEdits,code:newerEdits?'LEGACY_MIGRATED_NEWER_EDIT_PENDING':'LEGACY_SQLITE_MIGRATED',workingStateRetained:newerEdits};
        }catch(error){
          if(generation!==this.hydrationGeneration||port!==this.persistencePort)return {ok:false,durable:false,code:'SUPERSEDED_SQLITE_MIGRATION'};
          this.dirty=true;
          this.error=String(error);
          this.persistence={available:true,durable:false,lastOperation:'legacy-migration-failed',error:this.error};
          return {ok:false,durable:false,code:'LEGACY_SQLITE_MIGRATION_FAILED',error:this.error,workingStateRetained:true};
        }
      }
      this.error=null;
      this.persistence={available:true,durable:false,lastOperation:'sqlite-empty',error:null};
      return {ok:true,durable:false,code:'SQLITE_LOADED'};
    }catch(error){
      if(generation!==this.hydrationGeneration||port!==this.persistencePort)return {ok:false,durable:false,code:'SUPERSEDED_SQLITE_LOAD'};
      if(this.editEpoch!==startedAtEpoch)return {ok:false,durable:this.persistence.durable,code:'STALE_SQLITE_LOAD_FAILED_WORKING_RETAINED',error:String(error),workingStateRetained:true};
      this.error=String(error);this.persistence={available:false,durable:false,lastOperation:'sqlite-load',error:this.error};
      return {ok:false,durable:false,code:'SQLITE_LOAD_FAILED',error:this.error};
    }
  }
  flush(){
    if(!this.dirty&&!this.draining)return Promise.resolve({ok:true,durable:this.persistence.durable,code:'NO_PENDING_PREFERENCE_INTENT',mutated:false});
    if(this.dirty&&!this.draining){const receipt=this.save();return receipt.pending||Promise.resolve(receipt);}
    return this.pendingPersistence;
  }
  needsPreservation(){return this.dirty;}
  captureDepartureIntent(){return this.editEpoch;}
  hasMaterialPendingIntent(){if(!this.dirty)return false;if(!this.intentPaths.size)return true;return [...this.intentPaths.keys()].some(key=>{try{const path=JSON.parse(key);return path[0]!=='overrides'||path.length<3||['textColorPalette','highlightPalette'].includes(path[2]);}catch{return true;}});}
  hasUnsafeMaterialIntent(){return this.hasMaterialPendingIntent()&&this.retainedNavigationEpoch!==this.editEpoch;}
  retainForNavigation(){
    if(!this.dirty)return {ok:true,preserved:true,durable:this.persistence.durable};
    try{if(!this.storage)throw Error('PREFERENCE_RECOVERY_STORAGE_UNAVAILABLE');const raw=JSON.stringify({base:this.persistenceBase,snapshot:this.export(),intentPaths:[...this.intentPaths.keys()]});this.storage.setItem(this.recoveryKey,raw);if(this.storage.getItem(this.recoveryKey)!==raw)throw Error('PREFERENCE_RECOVERY_READBACK_REQUIRED');this.retainedNavigationEpoch=this.editEpoch;return {ok:true,preserved:true,durable:false,code:'PREFERENCE_INTENT_RECOVERABLE'};}
    catch(error){this.retainedNavigationEpoch=-1;return {ok:false,preserved:false,durable:false,code:String(error.message||error)};}
  }
  async discardPending(expectedEpoch=this.editEpoch){
    if(expectedEpoch!==this.editEpoch)return {ok:false,code:'PREFERENCE_DISCARD_NEWER_EDIT_RETAINED',workingStateRetained:true};
    const epoch=this.editEpoch,port=this.persistencePort,generation=this.hydrationGeneration;
    const current=()=>epoch===this.editEpoch&&port===this.persistencePort&&generation===this.hydrationGeneration;
    const retained=(code:string)=>({ok:false,code,workingStateRetained:true,uncommittedOnly:true});
    await this.pendingPersistence.catch(()=>undefined);
    if(!current())return retained('PREFERENCE_DISCARD_NEWER_EDIT_RETAINED');
    // A successfully committed operation is not an uncommitted preference edit.
    if(!this.dirty)return {ok:true,uncommittedOnly:true,mutated:false,code:'NO_PENDING_PREFERENCE_INTENT'};
    let base=port?this.persistenceBase:this.localCommittedBase;
    if(!base&&port){
      try{const receipt=await port.read();if(!current())return retained('PREFERENCE_DISCARD_NEWER_EDIT_RETAINED');
        if(receipt.payload!=null)base=receipt.payload;
        else if(receipt.revision===0)base={schemaVersion:1,kind:'cep-foundation-preferences',overrides:{}};
      }catch(error){return retained('PREFERENCE_DISCARD_BASE_UNAVAILABLE:'+String(error?.message||error));}
    }
    if(!current())return retained('PREFERENCE_DISCARD_NEWER_EDIT_RETAINED');
    if(!base)return retained('PREFERENCE_DISCARD_BASE_REQUIRED');
    const working=this.export();
    try{this.import(base);}catch(error){return retained('PREFERENCE_DISCARD_BASE_INVALID:'+String(error?.message||error));}
    try{
      // An absent recovery record needs no write. If one does exist, clear only
      // this tab's preference intent and prove it cannot be replayed on arrival.
      if(this.storage){const raw=this.storage.getItem(this.recoveryKey);if(raw!==null&&raw!=='null'){
        if(this.storage.removeItem)this.storage.removeItem(this.recoveryKey);else this.storage.setItem(this.recoveryKey,'null');
        const observed=this.storage.getItem(this.recoveryKey);if(observed!==null&&observed!=='null')throw Error('PREFERENCE_RECOVERY_DISCARD_UNCONFIRMED');
      }}else if(this.recovery?.snapshot)throw Error('PREFERENCE_RECOVERY_STORAGE_UNAVAILABLE');
    }catch(error){this.import(working);return retained('PREFERENCE_RECOVERY_DISCARD_FAILED:'+String(error?.message||error));}
    if(port)this.persistenceBase=clone(base);
    this.dirty=false;this.intentPaths.clear();this.recovery=null;this.error=null;
    this.persistence={...this.persistence,lastOperation:'discard-pending',error:null};
    return {ok:true,uncommittedOnly:true,mutated:true,code:'PREFERENCE_PENDING_DISCARDED'};
  }
  resetMany(keys:string[],scope='global'){
    if(!this.scopes().includes(scope))throw Error('INVALID_SCOPE');for(const key of keys)if(!PREFERENCE_DEFINITIONS[key])throw Error('UNKNOWN_PREFERENCE:'+key);
    for(const key of keys){if(scope!=='session')this.markIntent(['overrides',scope,key]);if(this.overrides[scope])delete this.overrides[scope][key];}
    return scope==='session'?{ok:true,durable:false,code:'SESSION_ONLY',presentationOnly:true}:this.save();
  }
  reset(key,scope='global'){if(!this.scopes().includes(scope))throw Error('INVALID_SCOPE');if(scope!=='session')this.markIntent(['overrides',scope,key]);if(this.overrides[scope])delete this.overrides[scope][key];if(scope==='session')return {ok:true,durable:false,code:'SESSION_ONLY',presentationOnly:true};return this.save();}
  resolve(key,effective=undefined,context=this.context){const d=PREFERENCE_DEFINITIONS[key];if(!d)throw Error('UNKNOWN_PREFERENCE:'+key);const applicable=this.isApplicable(key,context);let preferredValue=d.safeDefault,sourceScope='default';if(applicable)for(const scope of this.scopes())if(Object.hasOwn(this.overrides[scope]||{},key)){preferredValue=this.overrides[scope][key];sourceScope=scope}return {key,safeDefault:d.safeDefault,preferredValue,effectiveValue:effective??preferredValue,sourceScope,isOverridden:sourceScope!=='default',applicable,applicability:applicable?'presentation':'not-applicable',applicabilityOwner:SCOPED_PREFERENCES_OWNER,persistenceOwner:SCOPED_PREFERENCES_OWNER,resetTarget:sourceScope};}
  values({applicableOnly=false,family=this.context.family}:{applicableOnly?:boolean;family?:string}={}){if(!['global','structured','spatial','operational','global-proof'].includes(family))throw Error('INVALID_PREFERENCE_FAMILY');const context={...this.context,family};const keys=Object.keys(PREFERENCE_DEFINITIONS).filter(key=>!applicableOnly||this.isApplicable(key,context));return Object.fromEntries(keys.map(key=>[key,this.resolve(key,undefined,context).preferredValue]));}
  export(){return {schemaVersion:1,kind:'cep-foundation-preferences',overrides:clone(Object.fromEntries(Object.entries(this.overrides).filter(([scope])=>scope!=='session'))),...(Object.keys(this.keybindings).length?{keybindings:clone(this.keybindings)}:{}),...(Object.keys(this.profiles).length?{profiles:clone(this.profiles)}:{})};}
  validateKeybindings(input:any={}){if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length>100)throw Error('INVALID_KEYBINDINGS');const result:Record<string,string>={};for(const [id,chord]of Object.entries(input)){if(!/^[a-zA-Z][\w.-]{0,149}$/.test(id)||typeof chord!=='string')throw Error('INVALID_KEYBINDING');result[id]=validateConfiguredShortcut(chord);}return result;}
  availableProfiles(){return {...Object.fromEntries(Object.entries(BUILTIN_PRESENTATION_PROFILES).map(([id,definition])=>[id,{title:definition.title,keybindings:{},builtin:true}])),...this.profiles};}
  isBuiltInProfile(id:string){return Object.hasOwn(BUILTIN_PRESENTATION_PROFILES,id);}
  saveProfile(title:string){if(typeof title!=='string'||!title.trim()||title.length>200||Object.keys(this.profiles).length>=16)throw Error('INVALID_PROFILE_TITLE_OR_LIMIT');const id='profile-'+globalThis.crypto.randomUUID(),data=this.export();this.profiles[id]={title:title.trim(),overrides:data.overrides,keybindings:clone(this.keybindings)};return {profileId:id,...this.save()};}
  applyProfile(id:string){
    const builtIn=BUILTIN_PRESENTATION_PROFILES[id];
    if(builtIn){
      if(id==='preset-custom'){
        if(this.customPrePreset){this.markIntent(['overrides']);this.markIntent(['keybindings']);this.overrides=clone(this.customPrePreset.overrides);this.keybindings=clone(this.customPrePreset.keybindings);this.customPrePreset=null;this.activeBuiltIn=null;return this.save();}
        return {ok:true,durable:!this.dirty,code:'CUSTOM_CURRENT_SETTINGS_UNCHANGED'};
      }
      if(!this.activeBuiltIn)this.customPrePreset={overrides:clone(this.overrides),keybindings:clone(this.keybindings)};
      const scope=`view:${this.context.surface}:${this.context.view}`;
      // Switching a preset first removes only the previous built-in's view keys;
      // explicit unrelated user overrides and canonical domain data remain intact.
      const existing=this.overrides[scope]??={};
      if(this.activeBuiltIn)for(const key of Object.keys(BUILTIN_PRESENTATION_PROFILES[this.activeBuiltIn]?.values||{})){this.markIntent(['overrides',scope,key]);delete existing[key];}
      for(const [key,value] of Object.entries(builtIn.values))if(this.isApplicable(key)){this.validate(key,value);this.markIntent(['overrides',scope,key]);existing[key]=value;}
      this.activeBuiltIn=id;
      return this.save();
    }
    const profile=this.profiles[id];if(!profile)throw Error('PROFILE_NOT_FOUND');
    this.markIntent(['overrides']);this.markIntent(['keybindings']);const session=this.overrides.session;this.overrides=clone(profile.overrides);if(session)this.overrides.session=session;
    this.keybindings=clone(profile.keybindings);this.activeBuiltIn=null;this.customPrePreset=null;return this.save();
  }
  deleteProfile(id:string){if(!Object.hasOwn(this.profiles,id))throw Error('PROFILE_NOT_FOUND');delete this.profiles[id];return this.save();}
  setKeybinding(id:string,chord:string){const next={...this.keybindings};if(chord==='')delete next[id];else next[id]=chord;this.keybindings=this.validateKeybindings(next);this.markIntent(['keybindings',id]);return this.save();}
  import(data,{intent=false}={}){if(data?.schemaVersion!==1||data.kind!=='cep-foundation-preferences'||!data.overrides||typeof data.overrides!=='object')throw Error('UNSUPPORTED_PREFERENCE_SCHEMA');const next={};for(const [scope,values]of Object.entries(data.overrides)){if(!scopePattern.test(scope))throw Error('INVALID_SCOPE');if(!values||typeof values!=='object'||Array.isArray(values))throw Error('INVALID_SCOPE_VALUES:'+scope);next[scope]={};for(const [key,value]of Object.entries(values)){this.validate(key,value);next[scope][key]=value}}
    // SC-011 transfer authority boundary: `export()` structurally excludes the context-free
    // `session` scope, so a transfer payload can never carry it. Import therefore replaces only
    // the scopes the payload actually carries and must not clobber unscoped (session) state.
    const keybindings=this.validateKeybindings(data.keybindings||{}),profiles={};
    if(data.profiles!==undefined&&(!data.profiles||typeof data.profiles!=='object'||Array.isArray(data.profiles)||Object.keys(data.profiles).length>16))throw Error('INVALID_PROFILE_CATALOG');
    for(const [id,profile]of Object.entries(data.profiles||{}) as [string,any][]){if(!/^profile-[a-zA-Z0-9-]{1,100}$/.test(id)||typeof profile?.title!=='string'||!profile.title.trim()||profile.title.length>200)throw Error('INVALID_PROFILE');const values=profile.overrides;if(!values||typeof values!=='object'||Array.isArray(values))throw Error('INVALID_PROFILE');for(const [scope,settings] of Object.entries(values) as [string,any][]){if(!scopePattern.test(scope)||!settings||typeof settings!=='object'||Array.isArray(settings))throw Error('INVALID_PROFILE_SCOPE');for(const [key,value]of Object.entries(settings))this.validate(key,value);}profiles[id]={title:profile.title,overrides:clone(values),keybindings:this.validateKeybindings(profile.keybindings||{})};}
    const unscoped=this.overrides.session,carriedSession=Object.hasOwn(next,'session');
    this.overrides=next;this.keybindings=keybindings;this.profiles=profiles;if(intent)for(const root of ['overrides','keybindings','profiles'])this.markIntent([root]);
    if(unscoped&&!carriedSession)this.overrides.session=unscoped;
    return true;}
  load(){if(!this.persistence.available){this.persistence={available:false,durable:false,lastOperation:'load',error:'STORAGE_UNAVAILABLE'};return {ok:false,durable:false,code:'STORAGE_UNAVAILABLE'};}try{const raw=this.storage.getItem(SCOPED_PREFERENCES_CONTRACT.storageKey);if(raw){const before=this.overrides;try{this.import(JSON.parse(raw));this.legacySnapshot=this.export();}catch(error){this.overrides=before;this.legacySnapshot=null;throw error;}}this.localCommittedBase=clone(this.export());this.error=null;this.persistence={available:true,durable:true,lastOperation:'load',error:null};return {ok:true,durable:true,code:'LOADED'};}catch(error){this.error=String(error);this.persistence={available:true,durable:false,lastOperation:'load',error:this.error};return {ok:false,durable:false,code:'STORAGE_READ_FAILED',error:this.error};}}
  save(){
    this.editEpoch++;
    if(this.persistencePort){
      this.dirty=true;
      this.retainForNavigation();
      this.persistence={available:this.persistence.available,durable:false,lastOperation:'sqlite-pending',error:null};
      if(!this.draining){
        this.draining=true;
        this.pendingPersistence=this.pendingPersistence.catch(()=>undefined).then(async()=>{
          let result:any;
          try{while(this.dirty){
            const epoch=this.editEpoch,original=this.export(),port=this.persistencePort,paths=new Map(this.intentPaths);let captured=original,base=this.persistenceBase||{schemaVersion:1,kind:'cep-foundation-preferences',overrides:{}};
            // Shared palette refresh may have advanced the port's CAS revision
            // without hydrating unrelated settings. Reconcile against a fresh
            // snapshot before every write, not only after rejected CAS.
            const latest=await port.read();if(latest.payload){captured=this.applyIntent(mergeWorkingState(base,captured,latest.payload).payload,original,paths);base=latest.payload;this.persistenceBase=clone(base);}
            for(let attempt=0;;attempt++){
              try{result=await port.save(captured);if(result.ok!==true||result.persisted!==true||result.readback!==true)throw Object.assign(Error(String(result.code||'SQLITE_READBACK_REQUIRED')),{receipt:result});break;}
              catch(error){const code=String(error.receipt?.code||error.message||error);if(attempt>=3||!/REVISION_CONFLICT|OPERATION_FENCED|CURRENT_READBACK_REQUIRED/.test(code))throw error;
                const remote=await port.read();if(!remote.payload)throw error;
                // Presentation preferences are explicit user intents: a changed
                // key wins on retry, while unrelated concurrent keys survive.
                captured=this.applyIntent(mergeWorkingState(base,captured,remote.payload).payload,original,paths);base=remote.payload;this.persistenceBase=clone(base);
              }
            }
            this.persistenceBase=clone(captured);
            for(const [path,epoch] of paths)if(this.intentPaths.get(path)===epoch)this.intentPaths.delete(path);
            if(epoch===this.editEpoch){this.import(captured);this.dirty=false;this.storage?.setItem(this.recoveryKey,'null');}
            else{
              const newer=this.export();
              // A newer explicit choice may equal the older local baseline.
              // Reapply its still-unacknowledged intent after the remote merge.
              this.import(this.applyIntent(mergeWorkingState(original,newer,captured).payload,newer,this.intentPaths));this.retainForNavigation();
            }
            this.error=null;this.persistence={available:true,durable:!this.dirty,lastOperation:'sqlite-save',error:null};
          }this.paletteCommitted();return {...result,ok:true,durable:true,workingStateRetained:false,code:'PERSISTED'};}
          catch(error){this.error=String(error);this.retainForNavigation();this.persistence={available:true,durable:false,lastOperation:'sqlite-save',error:this.error};return {ok:false,durable:false,code:'SQLITE_WRITE_FAILED',error:this.error,workingStateRetained:true};}
          finally{this.draining=false;}
        });
      }
      return {ok:false,durable:false,code:'SQLITE_SAVE_PENDING',pending:this.pendingPersistence};
    }
    // The local fallback is also a persistence boundary. A failed write must
    // retain the in-memory edit as dirty so Shell cannot silently navigate away.
    this.dirty=true;
    if(!this.persistence.available){this.error='STORAGE_UNAVAILABLE';this.persistence={available:false,durable:false,lastOperation:'save',error:this.error};return {ok:false,durable:false,code:'STORAGE_UNAVAILABLE',error:this.error};}
    try{const snapshot=this.export();this.storage.setItem(SCOPED_PREFERENCES_CONTRACT.storageKey,JSON.stringify(snapshot));this.localCommittedBase=clone(snapshot);this.dirty=false;this.error=null;this.persistence={available:true,durable:true,lastOperation:'save',error:null};return {ok:true,durable:true,code:'PERSISTED'};}
    catch(error){this.error=String(error);this.persistence={available:true,durable:false,lastOperation:'save',error:this.error};return {ok:false,durable:false,code:'STORAGE_WRITE_FAILED',error:this.error};}
  }
  storageStatus(){return {...this.persistence};}
}
