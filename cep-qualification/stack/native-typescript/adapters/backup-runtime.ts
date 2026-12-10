import {createBoundedLocalRuntimeTransport} from './runtime/local-runtime-transport.js';
import {mountBackupSurface,BACKUP_COMMANDS} from '../surfaces/backup/index.js';
export {BACKUP_COMMANDS};

const clone=value=>value===undefined?undefined:structuredClone(value);
const now=()=>new Date().toISOString();
const nonempty=v=>typeof v==='string'&&v.trim().length>0;
const canonical=v=>JSON.stringify((function order(x){return Array.isArray(x)?x.map(order):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>[k,order(x[k])])):x;})(v));
const validVerifiedPackage=p=>p&&p.status==='PACKAGE_VERIFIED'&&['packageId','manifestSha256','snapshotSha256','schemaArtifactSha256'].every(k=>nonempty(p[k]));
const samePackageReceipt=(receipt,pkg)=>!!receipt&&receipt.ok===true&&receipt.packageIdentity?.packageId===pkg?.packageId&&receipt.packageIdentity?.manifestSha256===pkg?.manifestSha256;
export const BACKUP_DOMAIN_OWNER='BackupRuntimeAdapter';

export type BackupPackageIdentity = {packageId:string;manifestSha256:string;snapshotSha256?:string;schemaArtifactSha256?:string;status?:string;capturedAt?:string;correlationId?:string};
export type BackupChainValue = {packageId:string;state?:string;status?:string;stageId?:string;planId?:string;packageManifestSha256?:string;manifestSha256?:string;drillId?:string;liveRestored?:boolean;productionDatabaseMutated?:boolean;packageIdentity?:Partial<BackupPackageIdentity>;providerReceipt?:{ok?:boolean;packageIdentity?:Partial<BackupPackageIdentity>};schemaComparison?:{conflict?:boolean;status?:string;code?:string};[key:string]:unknown};
export type BackupAttempt = {attemptId:string;operation?:string;status?:string;scope?:string;at?:string;packageId?:string;[key:string]:unknown};
export type BackupFailureJournal = {status:string;owner:string;required?:string;code?:string;packageId?:string;manifestSha256?:string;attemptCount?:number;lastAttempt?:BackupAttempt;historicalStatus?:string};
export type BackupDomainState = {packages:BackupPackageIdentity[];selectedPackageId:string|null;plan:BackupChainValue|null;preview:BackupChainValue|null;stage:BackupChainValue|null;lastDrill:BackupChainValue|null;lastActivation:BackupChainValue|null;lastError:unknown;attemptHistory:BackupAttempt[];durableFailureJournal:BackupFailureJournal};
export class BackupRuntimeAdapter{
  owner:string;transport:ReturnType<typeof createBoundedLocalRuntimeTransport>;clock:()=>string;
  attemptSeq:number;selectionGeneration:number;userSelectionEpoch:number;packagesMutationEpoch:number;
  refreshGeneration:number;catalogRevision:number;hasFullCatalog:boolean;acceptedFullDigest:string|null;
  planEpoch:number;state:BackupDomainState;
  constructor({transport=createBoundedLocalRuntimeTransport(),clock=now}={}){this.owner=BACKUP_DOMAIN_OWNER;this.transport=transport;this.clock=clock;this.attemptSeq=0;this.selectionGeneration=0;this.userSelectionEpoch=0;this.packagesMutationEpoch=0;this.refreshGeneration=0;this.catalogRevision=0;this.hasFullCatalog=false;this.acceptedFullDigest=null;this.planEpoch=0;this.state={packages:[],selectedPackageId:null,plan:null,preview:null,stage:null,lastDrill:null,lastActivation:null,lastError:null,attemptHistory:[],durableFailureJournal:{status:'UNAVAILABLE_LOCKED_PROVIDER_SEAM',owner:'BackupRestoreCapability',required:'durable failed-attempt + original error + compensation-attempt/result journal'}};}
  descriptor(){return {owner:this.owner,capabilityOwner:'BackupRestoreCapability',transport:this.transport.descriptor(),activationAuthority:false,persistenceOwnerMutation:false,liveRestoreOwned:false};}
  snapshot(){return clone(this.state);}
  _attempt(operation,status,detail={}){const row={attemptId:`backup-ui-attempt-${globalThis.crypto.randomUUID()}-${++this.attemptSeq}`,operation,status,scope:'SESSION_LOCAL',at:this.clock(),...clone(detail)};this.state.attemptHistory.push(row);return row;}
  resolvePackageSelected(){const id=this.state.selectedPackageId;if(id==null)return {state:'NO_SELECTION',package:null};const pkg=this.state.packages.find(row=>row.packageId===id);return {state:pkg?'MATCHED_PACKAGE':'STALE_SELECTION',package:pkg||null,attemptedId:id};}
  _package(){return this.resolvePackageSelected().package;}
  invalidateChain(){this.state.plan=null;this.state.preview=null;this.state.stage=null;this.state.lastDrill=null;this.state.lastActivation=null;}
  async refreshPackages(){
    const generation=++this.refreshGeneration,mutationEpoch=this.packagesMutationEpoch;
    let r;
    try{r=await this.transport.request('GET','/v1/backup/packages');}
    catch(error){if(generation!==this.refreshGeneration||mutationEpoch!==this.packagesMutationEpoch)return {ok:false,applied:false,code:'BACKUP_CATALOG_STALE_FAILURE'};const failure={ok:false,code:'BACKUP_CATALOG_FETCH_FAILED',reason:String(error?.message||error)};this.state.lastError=failure;return failure;}
    if(generation!==this.refreshGeneration||mutationEpoch!==this.packagesMutationEpoch)return {...(r||{}),staleResponse:true,applied:false,code:'BACKUP_CATALOG_STALE_AFTER_COMMAND'};
    if(!r?.ok){this.state.lastError=clone(r||{ok:false,code:'BACKUP_CATALOG_FETCH_FAILED'});return this.state.lastError;}
    const packages=r.packages,rev=r.catalogRevision;
    if(!Array.isArray(packages)||packages.some(p=>!p||!nonempty(p.packageId)||!nonempty(p.manifestSha256))||new Set(packages.map(p=>p.packageId)).size!==packages.length)return {ok:false,code:'BACKUP_CATALOG_INVALID_SHAPE',applied:false};
    if(r.fullCatalog!==true)return {ok:false,code:'BACKUP_PARTIAL_CATALOG_UNSUPPORTED',applied:false};
    if(!Number.isSafeInteger(rev)||rev<0)return {ok:false,code:'BACKUP_CATALOG_REVISION_REQUIRED',applied:false};
    const digest=canonical([...packages].sort((a,b)=>a.packageId.localeCompare(b.packageId)));
    if(this.hasFullCatalog&&rev<this.catalogRevision)return {ok:false,code:'CATALOG_REVISION_ROLLBACK',applied:false};
    if(this.hasFullCatalog&&rev===this.catalogRevision)return digest===this.acceptedFullDigest?{...r,applied:false,idempotentReplay:true}:{ok:false,code:'BACKUP_CATALOG_EQUAL_REVISION_CONFLICT',applied:false};
    const old=new Map(this.state.packages.map(p=>[p.packageId,p]));
    for(const p of packages)if(old.has(p.packageId)&&old.get(p.packageId).manifestSha256!==p.manifestSha256)return {ok:false,code:'BACKUP_PACKAGE_DIGEST_CONFLICT',packageId:p.packageId,applied:false};
    const next=new Map(packages.map(p=>[p.packageId,clone(p)]));
    this.state.packages=[...next.values()];this.catalogRevision=rev;this.hasFullCatalog=true;this.acceptedFullDigest=digest;
    if(this.state.selectedPackageId&&!next.has(this.state.selectedPackageId)){this.selectionGeneration++;this.userSelectionEpoch++;this.planEpoch++;this.state.selectedPackageId=null;this.invalidateChain();}
    this.state.lastError=null;return r;
  }
  selectPackage(packageId){if(!this.state.packages.some(row=>row.packageId===packageId))return {ok:false,code:'PACKAGE_UNKNOWN'};this.userSelectionEpoch++;if(this.state.selectedPackageId!==packageId){this.selectionGeneration++;this.invalidateChain();}this.state.selectedPackageId=packageId;return {ok:true,packageId};}
  async createPackage(label='backup-surface'){
    const selectionAtDispatch=this.userSelectionEpoch;this._attempt('PACKAGE','STARTED',{label});
    try{
      const r=await this.transport.request('POST','/v1/backup/package',{label});
      if(r?.ok&&!validVerifiedPackage(r)){
        const failure={ok:false,code:'BACKUP_CREATE_RECEIPT_INCOMPLETE',outcome:'COMMIT_OUTCOME_UNKNOWN',applied:false};
        this.state.lastError=failure;this._attempt('PACKAGE','UNCONFIRMED',{reason:failure.code});return failure;
      }
      this.state.lastError=r?.ok?null:clone(r);
      if(r?.ok){
        const old=this.state.packages.find(p=>p.packageId===r.packageId);
        if(old&&old.manifestSha256!==r.manifestSha256){const failure={ok:false,code:'BACKUP_PACKAGE_DIGEST_CONFLICT',packageId:r.packageId};this.state.lastError=failure;return failure;}
        if(!old)this.state.packages.push(clone(r));this.packagesMutationEpoch++;
        if(this.userSelectionEpoch===selectionAtDispatch){this.selectionGeneration++;this.state.selectedPackageId=r.packageId;this.invalidateChain();}
        this._attempt('PACKAGE','VERIFIED',{packageId:r.packageId,manifestSha256:r.manifestSha256});
      }else this._attempt('PACKAGE','FAILED',{code:r?.code||'UNKNOWN'});
      return r;
    }catch(error){const r={ok:false,code:'COMMIT_OUTCOME_UNKNOWN',reason:String(error?.message||error)};this.state.lastError=r;this._attempt('PACKAGE','UNCONFIRMED',{code:r.code});return r;}
  }
  plan(){const pkg=this._package();if(!pkg)return {ok:false,code:'VERIFIED_PACKAGE_REQUIRED'};this.planEpoch++;const plan={planId:`restore-plan:${pkg.packageId}`,packageId:pkg.packageId,packageManifestSha256:pkg.manifestSha256,snapshotSha256:pkg.snapshotSha256,schemaArtifactSha256:pkg.schemaArtifactSha256,state:'PLANNED',target:{kind:'ISOLATED_RESTORE_DRILL',live:false,trueEmptyRequired:true},restoreWritesPerformed:false,activationState:'NOT_REQUESTED',createdAt:this.clock()};this.state.plan=plan;this.state.preview=null;this.state.stage=null;this._attempt('PLAN','PLANNED',{packageId:pkg.packageId,restoreWritesPerformed:false});return {ok:true,...clone(plan)};}
  preview(){const pkg=this._package(),plan=this.state.plan;if(!pkg||!plan||plan.packageId!==pkg.packageId)return {ok:false,code:'RESTORE_PLAN_REQUIRED'};const preview={packageId:pkg.packageId,state:'PREVIEWED',packageIdentity:{packageId:pkg.packageId,manifestSha256:pkg.manifestSha256,snapshotSha256:pkg.snapshotSha256,schemaArtifactSha256:pkg.schemaArtifactSha256},schemaComparison:{status:'DEFERRED_TO_RUNTIME_PREFLIGHT',reason:'BackupRestoreCapability validates package migrations/schema against the live provider immediately before isolated drill.'},packageCapturedAt:pkg.capturedAt,liveSchemaAtPreview:'NOT_READ_BY_SURFACE',restoreWritesPerformed:false,activationState:'NOT_REQUESTED',observedAt:this.clock()};this.state.preview=preview;this._attempt('PREVIEW','PREVIEWED',{packageId:pkg.packageId,restoreWritesPerformed:false});return {ok:true,...clone(preview)};}
  stage(){const pkg=this._package(),plan=this.state.plan,preview=this.state.preview;if(!pkg||!plan||!preview||plan.packageId!==pkg.packageId)return {ok:false,code:'PREVIEW_REQUIRED'};const stage={packageId:pkg.packageId,state:'STAGED',stagingKind:'SEMANTIC_HANDOFF_TO_ISOLATED_RUNTIME_PREFLIGHT',target:{kind:'ISOLATED_RESTORE_DRILL',live:false,trueEmptyRequired:true},runtimeArtifactWritesPerformed:false,productionDatabaseMutated:false,activationState:'NOT_REQUESTED',stagedAt:this.clock()};this.state.stage=stage;this._attempt('STAGE','STAGED',{packageId:pkg.packageId,productionDatabaseMutated:false});return {ok:true,...clone(stage)};}
  async drill(){const generation=this.selectionGeneration,planEpoch=this.planEpoch,pkg=this._package(),stage=this.state.stage,manifest=pkg?.manifestSha256;if(!pkg||!stage||!stage.stageId||stage.packageId!==pkg.packageId)return {ok:false,code:'STAGED_PLAN_REQUIRED'};this._attempt('DRILL','STARTED',{packageId:pkg.packageId});try{const r=await this.transport.request('POST','/v1/backup/drill',{packageId:pkg.packageId,stageId:stage.stageId});if(generation!==this.selectionGeneration||planEpoch!==this.planEpoch||this._package()?.packageId!==pkg.packageId||this._package()?.manifestSha256!==manifest)return {...r,staleSelectionResponse:true};this.state.lastError=r.ok?null:r;if(r.ok){this.state.lastDrill=clone(r);this._attempt('DRILL','VERIFIED',{packageId:pkg.packageId,drillId:r.drillId,liveRestored:r.liveRestored===true});}else this._attempt('DRILL','FAILED',{packageId:pkg.packageId,code:r.code||'UNKNOWN',compensationStatus:'NOT_DURABLY_JOURNALED_BY_CURRENT_PROVIDER'});return r;}catch(error){const r={ok:false,code:'BACKUP_PROVIDER_ERROR',message:String(error?.message||error),liveRestored:false};this.state.lastError=r;this._attempt('DRILL','FAILED',{packageId:pkg.packageId,code:r.code,compensationStatus:'NOT_DURABLY_JOURNALED_BY_CURRENT_PROVIDER'});return r;}}
  async requestActivation(){const generation=this.selectionGeneration,planEpoch=this.planEpoch,pkg=this._package(),drill=this.state.lastDrill,manifest=pkg?.manifestSha256;if(!pkg||drill?.packageId!==pkg.packageId)return {ok:false,code:'PACKAGE_DRILL_MISMATCH'};if(!drill||drill.status!=='STAGED_AND_VERIFIED'||drill.liveRestored===true)return {ok:false,code:'VERIFIED_ISOLATED_DRILL_REQUIRED'};this._attempt('ACTIVATION_REQUEST','STARTED',{drillId:drill.drillId});try{const r=await this.transport.request('POST','/v1/backup/activation-request',{drillId:drill.drillId,packageId:pkg.packageId,reason:'backup-surface-explicit-request'});if(generation!==this.selectionGeneration||planEpoch!==this.planEpoch||this._package()?.packageId!==pkg.packageId||this._package()?.manifestSha256!==manifest)return {...r,staleSelectionResponse:true};this.state.lastError=r.ok?null:r;if(r.ok){this.state.lastActivation=clone(r);this._attempt('ACTIVATION_REQUEST',r.status||'AUTHORITY_PENDING',{requestId:r.requestId,productionDatabaseMutated:r.productionDatabaseMutated===true,liveRestored:r.liveRestored===true});}else this._attempt('ACTIVATION_REQUEST','FAILED',{code:r.code||'UNKNOWN'});return r;}catch(error){const r={ok:false,code:'BACKUP_PROVIDER_ERROR',message:String(error?.message||error),liveRestored:false};this.state.lastError=r;this._attempt('ACTIVATION_REQUEST','FAILED',{code:r.code});return r;}}
  availability(id){const pkg=this._package();if(id==='backup.plan')return (pkg?.status==='PACKAGE_VERIFIED')||'Create/select a verified BackupPackage';if(id==='backup.preview')return (!!this.state.plan&&!!pkg&&this.state.plan.packageId===pkg.packageId)||'Create a RestorePlan first';if(id==='backup.stage')return (!!this.state.preview&&!!pkg&&this.state.preview.packageId===pkg.packageId)||'Preview the exact RestorePlan first';if(id==='backup.drill')return (!!this.state.stage&&!!pkg&&this.state.stage.packageId===pkg.packageId)||'Stage the exact isolated drill intent first';if(id==='backup.activationRequest')return (pkg&&this.state.lastDrill?.packageId===pkg.packageId&&this.state.lastDrill?.status==='STAGED_AND_VERIFIED'&&this.state.lastDrill?.liveRestored!==true)||'A verified isolated RestoreDrill is required';return true;}
  truth(){const state=this.snapshot();return {owner:this.owner,capabilityOwner:'BackupRestoreCapability',selectedPackageId:state.selectedPackageId,stagedVerifiedIsLiveRestored:false,persistenceOwnerMutated:false,drillLiveRestored:state.lastDrill?.liveRestored??false,activationAuthority:state.lastActivation?.status||'NOT_REQUESTED',productionDatabaseMutated:state.lastActivation?.productionDatabaseMutated??false,durableSuccessReceipts:'PROVIDER_OWNED_PACKAGE_DRILL_ACTIVATION',durableFailureCompensationHistory:state.durableFailureJournal.status};}
  rehydrate(snapshot: any){
    if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot)||!Array.isArray(snapshot.packages))throw Error('BACKUP_SNAPSHOT_REQUIRED');
    const pkgs=snapshot.packages,ids=new Set();
    for(const pkg of pkgs){if(!nonempty(pkg?.packageId)||!nonempty(pkg?.manifestSha256)||ids.has(pkg.packageId))throw Error('BACKUP_PACKAGE_IDENTITY_INVALID');ids.add(pkg.packageId);}
    const selected=snapshot.selectedPackageId==null?null:pkgs.find(p=>p.packageId===snapshot.selectedPackageId);
    if(snapshot.selectedPackageId!=null&&!selected)throw Error('BACKUP_SELECTED_PACKAGE_ORPHAN');
    const plan=snapshot.plan,preview=snapshot.preview,stage=snapshot.stage,drill=snapshot.lastDrill,activation=snapshot.lastActivation;
    if((plan||preview||stage||drill||activation)&&!selected)throw Error('BACKUP_CHAIN_ORPHAN');
    if(plan&&(plan.packageId!==selected.packageId||plan.packageManifestSha256!==selected.manifestSha256))throw Error('BACKUP_PLAN_PACKAGE_MISMATCH');
    for(const [name,value] of [['preview',preview],['stage',stage],['lastDrill',drill],['lastActivation',activation]]){
      if(value&&value.packageId!==selected.packageId)throw Error('BACKUP_CHAIN_FOREIGN_'+name.toUpperCase());
      if(value?.packageIdentity&&(value.packageIdentity.packageId!==selected.packageId||value.packageIdentity.manifestSha256!==selected.manifestSha256))throw Error('BACKUP_CHAIN_FOREIGN_IDENTITY');
      if(value?.providerReceipt?.packageIdentity&&(value.providerReceipt.packageIdentity.packageId!==selected.packageId||value.providerReceipt.packageIdentity.manifestSha256!==selected.manifestSha256))throw Error('BACKUP_PROVIDER_RECEIPT_FOREIGN');
    }
    const next=clone(this.state);
    for(const key of ['packages','plan','preview','stage','lastDrill','lastActivation'])next[key]=clone(key==='packages'?pkgs:(snapshot[key]??null));
    next.selectedPackageId=selected?.packageId||null;next.attemptHistory=Array.isArray(snapshot.attemptHistory)?clone(snapshot.attemptHistory):[];
    if(snapshot.durableFailureJournal)next.durableFailureJournal={...clone(snapshot.durableFailureJournal),status:'IMPORTED_HISTORICAL__REFRESH_REQUIRED',historicalStatus:snapshot.durableFailureJournal.status};
    this.state=next;this.attemptSeq=Math.max(this.attemptSeq,...next.attemptHistory.map(row=>Number(String(row.attemptId).split('-').at(-1))||0));
    this.selectionGeneration++;this.userSelectionEpoch++;this.packagesMutationEpoch++;this.planEpoch++;
    return Object.freeze({ok:true,rehydrated:true,packageCount:next.packages.length,selectedPackageId:next.selectedPackageId});
  }
  mount(args){const mounted=mountBackupSurface({...args,adapter:this});this.refreshPackages().then(()=>mounted?.render?.()).catch(()=>{});return mounted;}
}
export function createBackupRuntimeAdapter(options={}){return new BackupRuntimeAdapter(options);}


/* CG6 provider-aware integration seam. Keeps W05 lifecycle semantics in the adapter while
   binding preview/stage/failure-journal truth to the already-approved BackupRestoreCapability. */
export class ProviderAwareBackupIntegrationAdapter{
  owner:string;transport:ReturnType<typeof createBoundedLocalRuntimeTransport>;semantic:BackupRuntimeAdapter;
  durableAttempts:BackupAttempt[];attemptsByPackage:Map<string,{rows:BackupAttempt[];journalRevision:number|null;digest:string}>;
  attemptsReadEpoch:number;attemptsScopeValidated:string|null;
  lastProviderPreview:BackupChainValue|null;lastProviderPreviewPackageId:string|null;
  lastProviderStage:BackupChainValue|null;lastProviderStagePackageId:string|null;
  constructor({transport=createBoundedLocalRuntimeTransport(),clock=now}={}){
    this.owner='W05BackupProviderAwareIntegrationAdapter';
    this.transport=transport;
    this.semantic=new BackupRuntimeAdapter({transport,clock});
    this.durableAttempts=[];this.attemptsByPackage=new Map();this.attemptsReadEpoch=0;this.attemptsScopeValidated=null;
    this.lastProviderPreview=null;
    this.lastProviderPreviewPackageId=null;
    this.lastProviderStage=null;
    this.lastProviderStagePackageId=null;
  }
  descriptor(){return {...this.semantic.descriptor(),owner:this.owner,semanticOwner:BACKUP_DOMAIN_OWNER,providerBinding:'BackupRestoreCapability',providerAwarePreview:true,providerAwareStage:true,durableAttemptJournal:true,surfaceSemanticsMovedIntoProvider:false};}
  currentPackageKey(){const pkg=this.semantic._package?.();return pkg?JSON.stringify([pkg.packageId,pkg.manifestSha256]):null;}
  snapshot(){
    const semantic=this.semantic.snapshot(),key=this.currentPackageKey(),cache=key?this.attemptsByPackage.get(key):null;
    const exact=Boolean(cache&&this.attemptsScopeValidated===key);
    const durableAttempts=exact?clone(cache.rows):[];
    return {...semantic,sessionAttemptHistory:clone(semantic.attemptHistory),attemptHistory:durableAttempts,durableAttempts,attemptHistorySource:exact?(cache.journalRevision==null?'UNVERSIONED_PROVIDER_JOURNAL__LAST_FETCH_ONLY':'PROVIDER_VERSIONED_ATTEMPT_JOURNAL'):'REFRESH_REQUIRED',providerAttemptJournalRevision:exact?cache.journalRevision:null,providerPreview:clone(this.lastProviderPreview),providerStage:clone(this.lastProviderStage)};
  }
  selectPackage(id){
    const before=this.currentPackageKey(),r=this.semantic.selectPackage(id);
    if(r.ok&&before!==this.currentPackageKey()){
      this.attemptsReadEpoch++;this.attemptsScopeValidated=null;
      this.lastProviderPreview=null;this.lastProviderStage=null;this.lastProviderPreviewPackageId=null;this.lastProviderStagePackageId=null;
    }return r;
  }
  async refreshPackages(){
    const before=this.currentPackageKey(),result=await this.semantic.refreshPackages();
    if(before!==this.currentPackageKey()){this.attemptsReadEpoch++;this.attemptsScopeValidated=null;this.lastProviderPreview=null;this.lastProviderStage=null;this.lastProviderPreviewPackageId=null;this.lastProviderStagePackageId=null;}
    return result;
  }
  async #syncAttempts(){
    const pkg=this.semantic._package?.(),key=this.currentPackageKey(),selection=this.semantic.selectionGeneration,epoch=++this.attemptsReadEpoch;
    if(!pkg||!key)return {ok:false,code:'BACKUP_PACKAGE_REQUIRED',journalState:'REFRESH_REQUIRED'};
    let result;
    try{result=await this.transport.request('GET',`/v1/backup/attempts?packageId=${encodeURIComponent(pkg.packageId)}`);}
    catch(error){if(epoch===this.attemptsReadEpoch){this.attemptsScopeValidated=null;this.semantic.state.durableFailureJournal={...this.semantic.state.durableFailureJournal,status:'STALE_NOT_REFRESHED'};}return {ok:false,code:'BACKUP_ATTEMPTS_FETCH_FAILED',reason:String(error?.message||error)};}
    if(epoch!==this.attemptsReadEpoch||selection!==this.semantic.selectionGeneration||key!==this.currentPackageKey())return {...(result||{}),staleSelectionResponse:true,applied:false};
    const attempts=result?.attempts;
    if(!result?.ok||!Array.isArray(attempts)||new Set(attempts.map(row=>row?.attemptId)).size!==attempts.length||attempts.some(row=>!row||typeof row!=='object'||typeof row.attemptId!=='string'||!row.attemptId||row.packageId!==pkg.packageId)){
      this.attemptsScopeValidated=null;return {ok:false,code:'BACKUP_ATTEMPTS_INVALID',journalState:'REFRESH_REQUIRED'};
    }
    const old=this.attemptsByPackage.get(key),revision=result.journalRevision??null;
    if(revision!==null&&(!Number.isSafeInteger(revision)||revision<0||old?.journalRevision!=null&&revision<old.journalRevision)){this.attemptsScopeValidated=null;this.semantic.state.durableFailureJournal={...this.semantic.state.durableFailureJournal,status:'STALE_NOT_REFRESHED'};return {ok:false,code:'BACKUP_ATTEMPTS_JOURNAL_REVISION_ROLLBACK',applied:false};}
    const digest=canonical(attempts);
    if(revision!==null&&old?.journalRevision===revision){if(old.digest!==digest){this.attemptsScopeValidated=null;this.semantic.state.durableFailureJournal={...this.semantic.state.durableFailureJournal,status:'STALE_NOT_REFRESHED'};return {ok:false,code:'BACKUP_ATTEMPTS_JOURNAL_REVISION_CONFLICT',applied:false};}this.attemptsScopeValidated=key;this.durableAttempts=old.rows.map(clone);this.semantic.state.durableFailureJournal={status:'PROVIDER_VERSIONED_ATTEMPT_JOURNAL',owner:'BackupRestoreCapability',packageId:pkg.packageId,manifestSha256:pkg.manifestSha256,attemptCount:old.rows.length,lastAttempt:old.rows.at(-1)||null};return {...result,applied:false,idempotentReplay:true};}
    this.attemptsByPackage.set(key,{rows:attempts.map(clone),journalRevision:revision,digest});
    this.attemptsScopeValidated=key;this.durableAttempts=attempts.map(clone);
    this.semantic.state.durableFailureJournal={status:revision===null?'UNVERSIONED_PROVIDER_JOURNAL__LAST_FETCH_ONLY':'PROVIDER_VERSIONED_ATTEMPT_JOURNAL',owner:'BackupRestoreCapability',packageId:pkg.packageId,manifestSha256:pkg.manifestSha256,attemptCount:attempts.length,lastAttempt:attempts.at(-1)||null};
    return result;
  }
  async createPackage(label='backup-surface'){const r=await this.semantic.createPackage(label);if(r?.ok&&r?.status==='PACKAGE_VERIFIED'){this.lastProviderPreview=null;this.lastProviderPreviewPackageId=null;this.lastProviderStage=null;this.lastProviderStagePackageId=null;}await this.#syncAttempts();return r;}
  plan(){return this.semantic.plan();}
  async preview(){const generation=this.semantic.selectionGeneration;const local=this.semantic.preview();if(!local.ok)return local;const pkg=this.semantic._package?.();const planEpoch=this.semantic.planEpoch,planIdentity=this.semantic.state.plan?.planId,manifest=pkg.manifestSha256;const provider=await this.transport.request('POST','/v1/backup/preview',{packageId:pkg.packageId});if(generation!==this.semantic.selectionGeneration||planEpoch!==this.semantic.planEpoch||planIdentity!==this.semantic.state.plan?.planId||this.semantic._package?.()?.manifestSha256!==manifest)return {...provider,staleSelectionResponse:true};
    // Preview is a read-only operation. A success receipt reporting live writes is not usable proof.
    if(provider?.productionDatabaseMutated===true||provider?.liveRestored===true){const failure={ok:false,code:'BACKUP_NON_DESTRUCTIVE_BOUNDARY_VIOLATED',providerOutcome:'LIVE_MUTATION_REPORTED',applied:false};this.semantic.state.preview=null;this.semantic.state.stage=null;this.lastProviderPreview=null;this.lastProviderPreviewPackageId=null;this.semantic.state.lastError=failure;return failure;}
    this.lastProviderPreview=clone(provider);this.lastProviderPreviewPackageId=pkg.packageId;this.lastProviderStage=null;this.lastProviderStagePackageId=null;this.semantic.state.preview={...this.semantic.state.preview,providerReceipt:clone(provider),schemaComparison:{status:provider.status||provider.code||'PREVIEW_FAILED',conflict:provider.status==='SCHEMA_CONFLICT'||provider.code==='PACKAGE_TARGET_SCHEMA_CONFLICT',code:provider.code||null},restoreWritesPerformed:false};if(!provider.ok){this.semantic.state.lastError=clone(provider);return provider;}return {...provider,semanticPlanId:this.semantic.state.plan?.planId,restoreWritesPerformed:false,liveRestored:false};}
  async stage(){
    const generation=this.semantic.selectionGeneration,planEpoch=this.semantic.planEpoch;
    const pkg=this.semantic._package?.(),preview=this.semantic.state.preview;
    if(!pkg||preview?.packageId!==pkg.packageId||this.lastProviderPreviewPackageId!==pkg.packageId||!preview?.providerReceipt?.ok||!samePackageReceipt(preview.providerReceipt,pkg)||preview?.schemaComparison?.conflict===true)return {ok:false,code:'PROVIDER_PREVIEW_REQUIRED'};
    const expectedPackage={packageId:pkg.packageId,manifestSha256:pkg.manifestSha256};
    const sameContext=()=>generation===this.semantic.selectionGeneration&&planEpoch===this.semantic.planEpoch&&this.semantic._package?.()?.packageId===expectedPackage.packageId&&this.semantic._package?.()?.manifestSha256===expectedPackage.manifestSha256&&this.lastProviderPreviewPackageId===expectedPackage.packageId;
    const provider=await this.transport.request('POST','/v1/backup/stage',{packageId:pkg.packageId,correlationId:pkg.correlationId||null});
    if(!sameContext())return {...provider,staleSelectionResponse:true};
    // Fetch the durable attempt journal before changing the selected package's stage.
    // A selection/plan switch during this await must not leak A's stage to B.
    const sync=await this.#syncAttempts();
    if(!sameContext())return {...provider,staleSelectionResponse:true};
    if(!provider?.ok){this.semantic.state.lastError=clone(provider);return provider;}
    if(provider.productionDatabaseMutated===true||provider.liveRestored===true){const failure={ok:false,code:'BACKUP_NON_DESTRUCTIVE_BOUNDARY_VIOLATED',providerOutcome:'LIVE_MUTATION_REPORTED',applied:false};this.semantic.state.lastError=failure;this.semantic.state.stage=null;this.lastProviderStage=null;this.lastProviderStagePackageId=null;return failure;}
    if(!nonempty(provider.stageId)||!samePackageReceipt(provider,pkg))return {ok:false,code:'BACKUP_PROVIDER_STAGE_IDENTITY_INVALID',applied:false};
    this.lastProviderStage=clone(provider);
    this.lastProviderStagePackageId=pkg.packageId;
    const semanticStage=this.semantic.stage();
    if(!semanticStage.ok)return {ok:false,code:semanticStage.code||'SEMANTIC_STAGE_FAILED'};
    this.semantic.state.stage={...semanticStage,providerReceipt:clone(provider),...clone(provider),state:provider.status||'STAGED',target:{kind:'ISOLATED_RESTORE_DRILL',live:false,trueEmptyRequired:true},productionDatabaseMutated:provider.productionDatabaseMutated===true,liveRestored:provider.liveRestored===true};
    if(!sync?.ok)this.semantic.state.durableFailureJournal={status:'JOURNAL_REFRESH_ERROR',owner:'BackupRestoreCapability',code:sync?.code||'BACKUP_ATTEMPTS_FETCH_FAILED'};
    return clone(this.semantic.state.stage);
  }
  async drill(){
    const pkg=this.semantic._package?.(),stage=this.semantic.state.stage;
    if(!pkg||stage?.packageId!==pkg.packageId||this.lastProviderStagePackageId!==pkg.packageId||!this.lastProviderStage?.ok||!stage?.providerReceipt?.ok||!samePackageReceipt(stage.providerReceipt,pkg)||!nonempty(stage.stageId))return {ok:false,code:'PROVIDER_STAGE_REQUIRED'};
    const generation=this.semantic.selectionGeneration,planEpoch=this.semantic.planEpoch,manifest=pkg.manifestSha256;
    const r=await this.semantic.drill();
    const synced=await this.#syncAttempts();
    if(generation!==this.semantic.selectionGeneration||planEpoch!==this.semantic.planEpoch||this.semantic._package?.()?.packageId!==pkg.packageId||this.semantic._package?.()?.manifestSha256!==manifest)return {...r,staleSelectionResponse:true};
    if(!synced?.ok)this.semantic.state.durableFailureJournal={status:'JOURNAL_REFRESH_ERROR',owner:'BackupRestoreCapability',code:synced?.code||'BACKUP_ATTEMPTS_FETCH_FAILED'};
    return r;
  }
  async requestActivation(){
    const pkg=this.semantic._package?.(),generation=this.semantic.selectionGeneration,planEpoch=this.semantic.planEpoch,manifest=pkg?.manifestSha256;
    const r=await this.semantic.requestActivation();
    const synced=await this.#syncAttempts();
    if(generation!==this.semantic.selectionGeneration||planEpoch!==this.semantic.planEpoch||this.semantic._package?.()?.packageId!==(pkg?.packageId||null)||this.semantic._package?.()?.manifestSha256!==manifest)return {...r,staleSelectionResponse:true};
    if(!synced?.ok)this.semantic.state.durableFailureJournal={status:'JOURNAL_REFRESH_ERROR',owner:'BackupRestoreCapability',code:synced?.code||'BACKUP_ATTEMPTS_FETCH_FAILED'};
    return r;
  }
  rehydrate(snapshot: any){
    const selected=snapshot?.packages?.find?.(p=>p.packageId===snapshot.selectedPackageId);
    if(snapshot?.providerPreview?.packageIdentity&&(!selected||!samePackageReceipt(snapshot.providerPreview,selected)))throw Error('BACKUP_PROVIDER_PREVIEW_FOREIGN');
    if(snapshot?.providerStage?.packageIdentity&&(!selected||!samePackageReceipt(snapshot.providerStage,selected)))throw Error('BACKUP_PROVIDER_STAGE_FOREIGN');
    const res=this.semantic.rehydrate(snapshot);
    // Imported journal is historical evidence, never proof of a fresh matching provider read.
    if(Array.isArray(snapshot.durableAttempts))this.durableAttempts=snapshot.durableAttempts.map(clone);
    this.attemptsReadEpoch++;this.attemptsScopeValidated=null;
    this.lastProviderPreview=clone(snapshot.providerPreview??null);
    this.lastProviderPreviewPackageId=snapshot.providerPreview?.packageIdentity?.packageId??snapshot.providerPreviewPackageId??null;
    this.lastProviderStage=clone(snapshot.providerStage??null);
    this.lastProviderStagePackageId=snapshot.providerStage?.packageIdentity?.packageId??snapshot.providerStagePackageId??null;
    return Object.freeze({...res,durableAttemptCount:this.durableAttempts.length});
  }
  availability(id){if(id==='backup.stage'){const pkg=this.semantic._package?.(),preview=this.semantic.state.preview;if(!pkg||preview?.packageId!==pkg.packageId||this.lastProviderPreviewPackageId!==pkg.packageId||!preview?.providerReceipt?.ok||!samePackageReceipt(preview.providerReceipt,pkg)||preview?.schemaComparison?.conflict===true)return 'A successful provider preview for the exact selected BackupPackage is required';return true;}if(id==='backup.drill'){const pkg=this.semantic._package?.(),stage=this.semantic.state.stage;if(!pkg||stage?.packageId!==pkg.packageId||this.lastProviderStagePackageId!==pkg.packageId||!this.lastProviderStage?.ok||!stage?.providerReceipt?.ok)return 'A successful provider stage for the exact selected BackupPackage is required';return true;}return this.semantic.availability(id)}
  truth(){const base=this.semantic.truth();return {...base,owner:this.owner,semanticOwner:BACKUP_DOMAIN_OWNER,durableFailureCompensationHistory:this.semantic.state.durableFailureJournal.status,providerPreviewStatus:this.lastProviderPreview?.status||'NOT_OBSERVED',providerStageStatus:this.lastProviderStage?.status||'NOT_OBSERVED',liveRestored:false,providerOwnsSurfaceSemantics:false};}
  mount(args){const mounted=mountBackupSurface({...args,adapter:this});this.refreshPackages().then(()=>mounted?.render?.()).catch(()=>{});return mounted;}
}
export function createProviderAwareBackupIntegrationAdapter(options={}){return new ProviderAwareBackupIntegrationAdapter(options);}
