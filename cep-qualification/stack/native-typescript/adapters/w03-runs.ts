import {InternalSimulationAdapter,SimulatedDeviceEngine} from './simulation.js';
import {fixture} from './w03-v34/runs-fixture.js';
import {nativeRunEvents} from './runs/native-run-events.js';
import {requestRun,acknowledgeRun,completeRun,preflight as projectPreflight,seal as sealRun} from './w03-v34/domain-kernel.js';
import {compileScenarioPlan,runScenarioStep,scenarioProgress,type ScenarioPlan,type ScenarioOutcome,type ScenarioStepReceipt} from './scenarios/conditional.js';


interface RunsPendingTransition { action: string; invocationId: string; providerEpoch: number; from: string; stage: string; }
interface RunsAggregate { id: string; lifecycle: string; version: number; pending: RunsPendingTransition | null; lastReceipt: string | null; }
interface RunInputSource { nativeBindings?:Record<string,string>; nativeLinks?:{sourceLinkId:string;endpoints:{nodeId:string;portId:string}[]}[];
  authoredNodeBindings?:Record<string,string>; sourceVersion?:number; definitionId: string; definitionRevision: string; definitionDigest: string; environmentDigest: string; baselineId: string; baselineDigest: string; twinRevision: string | null; seed: number | null; mode: string; runType: string; conditionalPlan?:ScenarioPlan; } // Source identity of an authored Run.
interface RunsManifest extends RunInputSource { id: string; version: number; createdAt: string; digest: string; inputDigest: string; isolationScope?: string; provenance: string | {kind: string; externalAuthority: boolean}; engine: string; }
interface RunsWorkingPersistence { read(slot: string): Promise<{ok: boolean; revision: number; payload: object | null}>; save(slot: string, state: object): Promise<{ok: boolean; persisted: boolean; revision: number; code?: string}>; }

const copy=value=>structuredClone(value);
const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(',')}]`:`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
const compactDigest=value=>{const text=canonical(value);let hash=2166136261;for(let index=0;index<text.length;index++){hash^=text.charCodeAt(index);hash=Math.imul(hash,16777619)}return `fixture-fnv1a32:${(hash>>>0).toString(16).padStart(8,'0')}`};
const fail=(code,message)=>{throw Object.assign(new Error(message),{code});};
const verifyScenarioPlan=(source:RunInputSource)=>{
  const plan=source.conditionalPlan;if(!plan)return;
  if(source.runType!=='SCENARIOS'||!Array.isArray(plan.steps)||canonical(plan)!==canonical(compileScenarioPlan(plan.steps.map(step=>({...step,kind:step.decision?'decision':'task'})))))
    fail('RUN_SCENARIO_PLAN_INVALID','Conditional transitions must match a validated Scenario plan');
};

/** Cryptographically strong v4 identity even for an authorized about:blank/in-memory harness.
 * The host may omit crypto.randomUUID outside secure origins while retaining getRandomValues. */
const secureUUID=()=>{if(typeof globalThis.crypto?.randomUUID==='function')return globalThis.crypto.randomUUID();if(typeof globalThis.crypto?.getRandomValues!=='function')fail('RUN_SECURE_RANDOM_UNAVAILABLE','Cannot create a Run without cryptographic randomness');const bytes=new Uint8Array(16);globalThis.crypto.getRandomValues(bytes);bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const h=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`};

const immutable=value=>{const visit=item=>{if(item&&typeof item==='object'&&!Object.isFrozen(item)){for(const child of Object.values(item))visit(child);Object.freeze(item)}return item};return visit(copy(value))};

/**
 * Bounded W03 Runs adapter over the exact v3.4 fixture.
 * It owns Runs lifecycle/input truth only. xterm/window/Windows providers remain shared/external owners.
 */
export class W03V34RunsAdapter extends InternalSimulationAdapter {
  declare lineage: string;
  declare clock: () => number;
  declare preflightTtl: number;
  declare sourceFixture: typeof fixture | null;
  declare run: RunsAggregate;
  declare sourceLatest: RunInputSource;
  declare manifest: Readonly<RunsManifest>;
  declare sourceEvents: typeof fixture.events;
  declare lifecycleReceipts: Array<{action: string; after: string; version: number; invocationId: string}>;
  declare lifecycleTransitions: Array<{stage: string; action: string; before: RunsAggregate; after: RunsAggregate; invocationId: string; providerEpoch: number; runtimeTruth: string; accepted?: boolean; observedSequence?: number; evidenceClass?: string}>;
  declare prepareInvocations: Map<string, {digest: string; receipt: {invocationId: string; status: string}}>;
  declare lifecycleInvocations: Map<string, {digest: string; receipt: {invocationId: string; before: RunsAggregate; after: RunsAggregate}}>;
  declare sealedReceipt: (ReturnType<typeof sealRun> & {kind: string; resultAuthority: string; runtimeTruth: string}) | null;
  declare history: Array<{runId: string; manifest: RunsManifest; run: RunsAggregate; seal: {runId: string}; events: unknown[]; lifecycleTransitions: unknown[]}>;
  declare production: boolean;
  declare storageState: string;
  declare storageError: string | null;
  declare persistence: RunsWorkingPersistence | null;
  declare pendingPersistence: Promise<{ok: boolean; persisted: boolean; revision?: number; code?: string; reconciliationRequired?: boolean}> | null;

 constructor({production=false,initialLifecycle=production?'PREPARING':fixture.lifecycle,clock=()=>Date.now(),preflightTtl=60000}={}){
  super();
  this.runId=fixture.runId;
  this.lineage='W03_v3.4';
  this.clock=clock;
  this.preflightTtl=preflightTtl;
  this.sourceFixture=copy(fixture);
  this.engine=new SimulatedDeviceEngine(fixture.devices.map(device=>({...device,up:true,capabilities:['OPEN_TERMINAL'],version:1})));
  this.devices=this.engine.devices;
  this.authored=JSON.stringify(this.devices);
  this.run={id:this.runId,lifecycle:initialLifecycle,version:1,pending:null,lastReceipt:null};
  this.sourceLatest={definitionId:fixture.definitionId,definitionRevision:fixture.definitionRevision,definitionDigest:fixture.definitionDigest,environmentDigest:fixture.environmentDigest,baselineId:fixture.baselineId,baselineDigest:fixture.baselineDigest,twinRevision:fixture.twinRevision,seed:fixture.seed,mode:fixture.mode,runType:fixture.runType};
  this.manifest=immutable({id:fixture.manifestId,version:fixture.manifestVersion,createdAt:fixture.manifestCreatedAt,digest:fixture.manifestDigest,inputDigest:fixture.inputDigest,isolationScope:fixture.isolationScope,definitionId:fixture.definitionId,definitionRevision:fixture.definitionRevision,definitionDigest:fixture.definitionDigest,environmentDigest:fixture.environmentDigest,baselineId:fixture.baselineId,baselineDigest:fixture.baselineDigest,twinRevision:fixture.twinRevision,seed:fixture.seed,mode:fixture.mode,runType:fixture.runType,provenance:fixture.provenance,engine:'InternalSimulationAdapter'});
  this.sourceEvents=copy(fixture.events);
  this.lifecycleReceipts=[];
  this.lifecycleTransitions=[];
  this.prepareInvocations=new Map();
  this.lifecycleInvocations=new Map();
  this.sealedReceipt=null;
  this.history=[];
  this.pendingPersistence=null;
  this.storageState='unsaved';
  this.storageError=null;
  this.persistence=null;
  this.production=production===true;
  if(this.production){const key=secureUUID();this.runId='RUN-'+key;this.lineage='CURRENT_INTERNAL_SIMULATION';this.sourceFixture=null;this.engine=new SimulatedDeviceEngine([{id:'DEV-WEB-01',name:'Web simulation',up:true,capabilities:['OPEN_TERMINAL']},{id:'DEV-DB-01',name:'Database simulation',up:true,capabilities:['OPEN_TERMINAL']},{id:'DEV-SIEM-01',name:'Monitoring simulation',up:true,capabilities:['OPEN_TERMINAL']}]);this.devices=this.engine.devices;this.events=[];this.authored=JSON.stringify(this.devices);this.sourceEvents=[];this.run={id:this.runId,lifecycle:initialLifecycle,version:1,pending:null,lastReceipt:null};this.sourceLatest={definitionId:'local-definition-'+key,definitionRevision:'local-r1',definitionDigest:compactDigest({devices:this.devices}).replace('fixture-','local-'),environmentDigest:compactDigest({kind:'INTERNAL_SIMULATION'}).replace('fixture-','local-'),baselineId:'local-baseline-'+key,baselineDigest:compactDigest({devices:this.devices}).replace('fixture-','local-'),twinRevision:null,seed:null,mode:'INTERNAL_SIMULATION',runType:'LOCAL'};this.manifest=immutable({id:'local-manifest-'+key,version:1,createdAt:new Date(this.clock()).toISOString(),...this.sourceLatest,inputDigest:compactDigest(this.sourceLatest).replace('fixture-','local-'),digest:compactDigest(this.sourceLatest).replace('fixture-','local-'),engine:'InternalSimulationAdapter',provenance:{kind:'CURRENT_INTERNAL_SIMULATION',externalAuthority:false}});}

 }
 scenarioSteps:ScenarioStepReceipt[]=[];
 workingState(){if(!this.production)throw Error('FIXTURE_WORKING_STATE_FORBIDDEN');return copy({schema:'cep.runs.working.v1',production:true,runId:this.runId,lineage:this.lineage,run:this.run,manifest:this.manifest,sourceLatest:this.sourceLatest,...(this.manifest.conditionalPlan?{scenarioSteps:this.scenarioSteps}:{}),devices:this.devices,events:this.events,lifecycleReceipts:this.lifecycleReceipts,lifecycleTransitions:this.lifecycleTransitions,prepareInvocations:[...this.prepareInvocations],lifecycleInvocations:[...this.lifecycleInvocations],sealedReceipt:this.sealedReceipt,history:this.history,sessions:[...this.sessions],invocations:[...this.invocations],epoch:this.epoch,connected:this.connected,nextSession:this.nextSession,presentationSequence:this.presentationSequence,authored:this.authored});}
 restoreWorkingState(state){
  if(!this.production||state?.schema!=='cep.runs.working.v1'||state.production!==true||typeof state.runId!=='string'||!state.runId.startsWith('RUN-')||state.runId!==state.run?.id||!Array.isArray(state.devices)||!Array.isArray(state.events)||!Number.isSafeInteger(state.run.version)||state.run.version<1||state.manifest?.provenance?.externalAuthority!==false||!state.manifest?.id||!state.manifest?.inputDigest||!Number.isSafeInteger(state.manifest.version)||state.manifest.version<1||!state.sourceLatest||!Array.isArray(state.lifecycleReceipts)||!Array.isArray(state.lifecycleTransitions)||!Array.isArray(state.sessions)||!Array.isArray(state.invocations)||!Array.isArray(state.prepareInvocations)||!Array.isArray(state.lifecycleInvocations)||!Number.isSafeInteger(state.epoch)||state.epoch<1||typeof state.connected!=='boolean')fail('RUN_WORKING_STATE_INVALID','Invalid or incomplete persisted Run state');
  if(state.run.pending){const p=state.run.pending;if(!['REQUESTED','ACKNOWLEDGED'].includes(p.stage)||!['start','pause','resume','stop'].includes(p.action)||!p.invocationId||!Number.isSafeInteger(p.providerEpoch)||p.providerEpoch<1||!['STARTING','PAUSE_REQUESTED','RESUME_REQUESTED','STOP_REQUESTED'].includes(state.run.lifecycle))fail('RUN_PENDING_INVALID','Persisted provider transition is not a valid pending request');}
  verifyScenarioPlan(state.manifest);
  if(canonical(state.manifest.conditionalPlan)!==canonical(state.sourceLatest.conditionalPlan)||
     (state.scenarioSteps!==undefined&&(!state.manifest.conditionalPlan||!Array.isArray(state.scenarioSteps))))fail('RUN_SCENARIO_STATE_INVALID','Conditional history requires the exact pinned plan');
  if(state.manifest.conditionalPlan)scenarioProgress(state.manifest.conditionalPlan,state.scenarioSteps||[]);
  const seq=new Set();let last=0;const persistedSessions=new Map<string, {runId:string;deviceId:string}>(state.sessions);
  for(const event of state.events){
   if(!Number.isSafeInteger(event?.sequence)||event.sequence!==last+1||seq.has(event.sequence)||event.runId!==state.runId||event.runtimeTruth!=='INTERNAL_SIMULATION'||event.provider!=='InternalSimulationAdapter'||!Number.isSafeInteger(event.providerEpoch)||event.providerEpoch<1||event.providerEpoch>state.epoch||!event.observedAt||!event.sessionId||!event.deviceId)fail('RUN_EVENT_HISTORY_INVALID','Persisted observation chronology or provenance is invalid');
   const session=persistedSessions.get(event.sessionId);if(!session||session.runId!==state.runId||session.deviceId!==event.deviceId)fail('RUN_EVENT_SESSION_MISMATCH','Persisted observation session is forged or missing');
   seq.add(event.sequence);last=event.sequence;
  }
  for(const key of ['sessions','invocations','prepareInvocations','lifecycleInvocations']){const entries=state[key];if(entries.some(x=>!Array.isArray(x)||x.length!==2)||new Set(entries.map(x=>x[0])).size!==entries.length)fail('RUN_IDEMPOTENCY_HISTORY_INVALID',`Persisted ${key} contains duplicate keys`);}
  if(state.sessions.some(([,session])=>session.runId!==state.runId||!state.devices.some(d=>d.id===session.deviceId)))fail('RUN_SESSION_PROVENANCE_INVALID','Persisted session belongs to a different Run or device');
  const history=state.history??[];
  const validHistory=entry=>{
   if(!entry||typeof entry.runId!=='string'||entry.run?.id!==entry.runId||!Array.isArray(entry.events))return false;
   if(entry.preparationDisposition==='SUPERSEDED_UNSTARTED')return ['PREPARING','BLOCKED','READY'].includes(entry.run.lifecycle)&&!entry.run.pending&&!entry.events.length&&entry.seal===null&&entry.source?.definitionId===entry.manifest?.definitionId&&entry.source?.definitionRevision===entry.manifest?.definitionRevision;
   return !!entry.seal&&entry.seal.runId===entry.runId&&entry.seal.runVersion===entry.run.version&&['STOPPED','COMPLETED','FAILED'].includes(entry.run.lifecycle)&&Array.isArray(entry.seal.events)&&entry.seal.events.length===entry.events.length&&!entry.seal.events.some((e,i)=>e.seq!==entry.events[i].sequence||e.output!==entry.events[i].output||e.runId!==entry.runId);
  };
  if(!Array.isArray(history)||history.some(x=>!validHistory(x))||new Set(history.map(x=>x.runId)).size!==history.length||history.some(x=>x.runId===state.runId))fail('RUN_HISTORY_INVALID','Historical Run or superseded unstarted preparation identity or custody is invalid');
  if(state.sealedReceipt){
   const actualEvents=state.sourceLatest.mode==='NATIVE_DEVICE'?nativeRunEvents(state.runId,state.lifecycleTransitions):state.events.map(event=>({...event,runId:state.runId,seq:event.sequence,time:event.observedAt||null,source:event.provider,type:event.semanticCommand,detail:event.output}));
   if(state.sealedReceipt.runId!==state.runId||state.sealedReceipt.runVersion!==state.run.version||!['STOPPED','COMPLETED','FAILED'].includes(state.run.lifecycle)||!Array.isArray(state.sealedReceipt.events)||canonical(state.sealedReceipt.events)!==canonical(actualEvents)||state.sealedReceipt.outcome!==state.run.lifecycle||state.sealedReceipt.runtimeTruth!==state.sourceLatest.mode)fail('RUN_SEAL_INVALID','Persisted sealed evidence does not match the actual terminal Run events');
  }
  // Validate every persisted identity before touching the live aggregate; a bad read cannot partially restore.
  const restored=copy(state);
  for(const key of ['runId','lineage','run','sourceLatest','events','lifecycleReceipts','lifecycleTransitions','sealedReceipt','epoch','connected','nextSession','presentationSequence','authored'])this[key]=restored[key];
  this.scenarioSteps=restored.scenarioSteps||[];this.history=history.map(copy);this.manifest=immutable(restored.manifest);this.engine=new SimulatedDeviceEngine(restored.devices);this.devices=this.engine.devices;
  for(const key of ['sessions','invocations','prepareInvocations','lifecycleInvocations'])this[key]=new Map(restored[key]);
  this.storageState='saved';return this.recorded();
 }
 async bindWorkingPersistence(persistence){this.persistence=persistence;try{const receipt=await persistence.read('current');if(receipt.payload)this.restoreWorkingState(receipt.payload);this.storageState=receipt.payload?'saved':'unsaved';}catch(error){this.storageState='unavailable';this.storageError=error.message;return {ok:false,code:error.message};}
   for(const name of ['prepare','requestLifecycle','acknowledgeLifecycle','input','disconnect','reconnect','open','setSourceLatest','sealPreview','reportOutcome','advanceScenario']){const original=this[name].bind(this);this[name]=(...args)=>{const before=canonical(this.workingState()),result=original(...args),state=this.workingState();if(canonical(state)===before)return result;this.storageState='saving';const prior=this.pendingPersistence;
      this.pendingPersistence=(async()=>{
        try{
          if(prior){const previous=await prior;if(previous?.ok!==true||previous?.persisted!==true)throw Error('RUN_PRIOR_WRITE_RECONCILIATION_REQUIRED');}
          const receipt=await persistence.save('current',state);
          if(receipt?.ok!==true||receipt?.persisted!==true||!Number.isSafeInteger(receipt.revision)||receipt.revision<1)throw Error(receipt?.code||'RUN_SAVE_RECEIPT_RECONCILIATION_REQUIRED');
          const observed=await persistence.read('current');
          if(observed?.ok!==true||observed.revision!==receipt.revision||canonical(observed.payload)!==canonical(state))throw Error('RUN_SAVE_READBACK_RECONCILIATION_REQUIRED');
          this.storageState=canonical(this.workingState())===canonical(state)?'saved':'unsaved';
          this.storageError=null;return receipt;
        }catch(error){this.storageState='unsaved';this.storageError=String(error?.message||error);return {ok:false,code:this.storageError,persisted:false,reconciliationRequired:true};}
      })();return result;};}return {ok:true};
 }
 async beginNewRun({supersedeUnstarted=false}={}){
  const unstarted=supersedeUnstarted&&['PREPARING','BLOCKED','READY'].includes(this.run.lifecycle)&&!this.run.pending&&!this.events.length&&!this.sessions.size;
  if(!this.production||!unstarted&&(!['STOPPED','COMPLETED','FAILED'].includes(this.run.lifecycle)||!this.sealedReceipt))throw Error('SEALED_TERMINAL_RUN_REQUIRED');
  if(!this.persistence)throw Error('RUN_PERSISTENCE_REQUIRED');
  if(this.pendingPersistence)await this.flushWorkingPersistence();
  const priorRunId=this.runId,priorSeal=copy(this.sealedReceipt);
  const staged=new W03V34RunsAdapter({production:true,clock:this.clock,preflightTtl:this.preflightTtl}).workingState();
  staged.history=[...copy(this.history),{runId:priorRunId,manifest:copy(this.manifest),run:copy(this.run),seal:copy(priorSeal),events:copy(this.events),lifecycleTransitions:copy(this.lifecycleTransitions),...(unstarted?{preparationDisposition:'SUPERSEDED_UNSTARTED',source:copy(this.sourceLatest)}:{})}];
  this.storageState='saving';
  try{
   const receipt=await this.persistence.save('current',staged);
   if(receipt?.ok!==true||receipt.persisted!==true||!Number.isSafeInteger(receipt.revision)||receipt.revision<1)throw Error('RUN_NEW_RUN_COMMIT_UNVERIFIED');
   const observed=await this.persistence.read('current');
   if(observed?.ok!==true||observed.revision!==receipt.revision||canonical(observed.payload)!==canonical(staged))throw Error('RUN_NEW_RUN_READBACK_MISMATCH');
   if(this.runId!==priorRunId||canonical(this.sealedReceipt)!==canonical(priorSeal))throw Error('RUN_CURRENT_CHANGED_DURING_STAGING');
   this.restoreWorkingState(staged);this.storageState='saved';this.storageError=null;return receipt;
  }catch(error){this.storageState='unsaved';this.storageError=String(error?.message||error);throw error;}
 }
 async flushWorkingPersistence(){const receipt=await this.pendingPersistence;if(receipt?.ok!==true||receipt?.persisted!==true||!Number.isSafeInteger(receipt.revision)||receipt.revision<1)throw Error(receipt?.code||'RUN_PERSISTENCE_RECONCILIATION_REQUIRED');return receipt;}
 currentInput(){const current=copy(this.sourceLatest);if(this.production)return {...current,inputDigest:compactDigest(current).replace('fixture-','local-')};const exactFixture=current.definitionRevision===fixture.definitionRevision&&current.definitionDigest===fixture.definitionDigest&&current.environmentDigest===fixture.environmentDigest&&current.baselineDigest===fixture.baselineDigest&&current.twinRevision===fixture.twinRevision&&current.seed===fixture.seed&&current.mode===fixture.mode&&current.runType===fixture.runType;return {...current,inputDigest:exactFixture?fixture.inputDigest:compactDigest(current)}}
 bindAuthoredInput({source,devices}:{source:RunInputSource;devices:any[]}){
  if(!this.production||this.run.lifecycle!=='PREPARING'||this.run.pending||this.events.length||this.sessions.size)fail('RUN_AUTHORED_BINDING_FROZEN','Bind authored devices only to a fresh unstarted Run');
  const native=source?.mode==='NATIVE_DEVICE';
  if((source?.mode!=='INTERNAL_SIMULATION'&&!native)||native&&(!source.nativeBindings||!Array.isArray(devices)||!devices.every(device=>
    typeof source.nativeBindings[device.id]==='string'&&/^appliance-[a-f0-9]{64}$/.test(source.nativeBindings[device.id])))||!source.definitionId||!source.definitionRevision||!source.definitionDigest||!Array.isArray(devices)||
    !devices.some(device=>device.capabilities?.includes('OPEN_TERMINAL'))&&!source.conditionalPlan||
    new Set(devices.map(device=>device.id)).size!==devices.length||
    devices.some(device=>!device.id||!Array.isArray(device.capabilities)||
      (device.observedOnly===true?device.capabilities.includes('OPEN_TERMINAL'):!device.capabilities.includes('OPEN_TERMINAL')))){
    fail('RUN_AUTHORED_INPUT_INVALID','An exact authored source and typed simulated devices are required');
  }
  verifyScenarioPlan(source);
  this.sourceLatest=copy(source);this.engine=new SimulatedDeviceEngine(devices);this.devices=this.engine.devices;this.authored=JSON.stringify(this.devices);
  const input=this.currentInput();this.manifest=immutable({...this.manifest,...input,version:this.manifest.version+1,digest:input.inputDigest,engine:native?'NativeApplianceProvider':'InternalSimulationAdapter',provenance:{kind:native?'AUTHORED_NATIVE_DEVICE':'AUTHORED_INTERNAL_SIMULATION',externalAuthority:false}});return {ok:true,source:copy(source),devices:copy(this.devices),manifest:this.manifest};
 }
 setSourceLatest(patch={}){if(!['PREPARING','BLOCKED','READY'].includes(this.run.lifecycle)||this.sealedReceipt)fail('RUN_INPUT_FROZEN','A started or sealed Run cannot rebind source inputs');const allowed=new Set(['definitionId','definitionRevision','definitionDigest','environmentDigest','baselineId','baselineDigest','twinRevision','seed','mode','runType']);if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(k=>!allowed.has(k)||k==='__proto__'))fail('RUN_INPUT_INVALID','Unsupported Run input field');this.sourceLatest={...this.sourceLatest,...copy(patch)};return copy(this.sourceLatest)}
 preflight({now=this.clock(),ttl=this.preflightTtl}={}){const current=this.currentInput(),native=current.mode==='NATIVE_DEVICE',checks=[
  {id:'source.definition',label:'Source definition revision',status:current.definitionId===this.manifest.definitionId&&current.definitionRevision===this.manifest.definitionRevision&&current.definitionDigest===this.manifest.definitionDigest?'PASS':'BLOCKED',detail:`${current.definitionId}@${current.definitionRevision}`},
  {id:'environment.binding',label:'Environment / baseline binding',status:current.environmentDigest===this.manifest.environmentDigest&&current.baselineId===this.manifest.baselineId&&current.baselineDigest===this.manifest.baselineDigest?'PASS':'BLOCKED',detail:`${current.baselineId} · ${current.twinRevision}`},
  {id:'runtime.provider',label:native?'Native appliance Run binding':'Internal simulation provider',status:this.connected?'PASS':'BLOCKED',detail:this.connected?`CONNECTED · epoch ${this.epoch}`:`DISCONNECTED · epoch ${this.epoch}`},
  {id:'manifest.integrity',label:'Frozen run manifest',status:Object.isFrozen(this.manifest)&&this.manifest.inputDigest?'PASS':'BLOCKED',detail:`${this.manifest.id} · v${this.manifest.version}`},
  {id:'terminal.platform',label:native?'Device channels':'Real Windows terminal capability',status:'ADVISORY',detail:native?'The appliance provider verifies engine, media and channel when acknowledged.':'Separate platform gate; InternalSimulationAdapter remains valid runtime truth.'}
 ];return immutable({...projectPreflight(checks,current.inputDigest,this.epoch,now,ttl),kind:'NO_WRITE_PREFLIGHT',source:current,runId:this.runId,manifestId:this.manifest.id,runtimeTruth:current.mode})}
 prepare({invocationId='prepare-1',expectedVersion=this.run.version,now=this.clock()}={}){const payload={invocationId,expectedVersion,source:this.currentInput(),providerEpoch:this.epoch},digest=canonical(payload);if(this.prepareInvocations.has(invocationId)){const prior=this.prepareInvocations.get(invocationId);if(prior.digest!==digest)fail('INVOCATION_COLLISION','Prepare invocation payload changed');return prior.receipt}if(expectedVersion!==this.run.version)fail('409','Expected Run aggregate version does not match current version');if(!['PREPARING','BLOCKED','READY'].includes(this.run.lifecycle))fail('409','Prepare is only available before an active Run starts');const projected=this.preflight({now});const status=projected.status==='READY'?'READY':'BLOCKED';const current=this.currentInput();if(status==='READY')this.manifest=immutable({...this.manifest,version:this.manifest.version+1,createdAt:new Date(now).toISOString(),inputDigest:current.inputDigest,definitionId:current.definitionId,definitionRevision:current.definitionRevision,definitionDigest:current.definitionDigest,environmentDigest:current.environmentDigest,baselineId:current.baselineId,baselineDigest:current.baselineDigest,twinRevision:current.twinRevision,seed:current.seed,mode:current.mode,runType:current.runType,digest:compactDigest(current).replace(this.production?'fixture-':'__unused__',this.production?'local-':'__unused__')});this.run={...this.run,lifecycle:status,pending:null,version:this.run.version+1,lastReceipt:status==='READY'?'PREPARED':'PREPARE_BLOCKED'};const receipt=immutable({ok:status==='READY',status,run:copy(this.run),manifest:this.manifest,preflight:projected,invocationId,expectedVersion,runtimeTruth:current.mode});this.prepareInvocations.set(invocationId,{digest,receipt});return receipt}
 requestLifecycle(action,{invocationId=null,expectedVersion=undefined,now=this.clock()}={}){if(!invocationId)invocationId=this.production?`lifecycle-${secureUUID()}`:`lifecycle-${this.lifecycleTransitions.length+1}`;const prior=this.lifecycleInvocations.get(invocationId);if(expectedVersion===undefined)expectedVersion=prior?.receipt?.before?.version??this.run.version;const payload={action,invocationId,expectedVersion},digest=canonical(payload);if(this.lifecycleInvocations.has(invocationId)){const prior=this.lifecycleInvocations.get(invocationId);if(prior.digest!==digest)fail('INVOCATION_COLLISION','Lifecycle invocation payload changed');return prior.receipt}if(expectedVersion!==this.run.version)fail('409','Expected Run aggregate version does not match current version');const before=copy(this.run),ctx={invocationId,providerEpoch:this.epoch,connection:this.connected?'CONNECTED':'DISCONNECTED',supported:true,now,preflight:action==='start'?this.preflight({now}):undefined,inputDigest:this.manifest.inputDigest};this.run=requestRun(this.run,action,ctx);const receipt=immutable({stage:'REQUESTED',action,before,after:copy(this.run),invocationId,providerEpoch:this.epoch,runtimeTruth:this.sourceLatest.mode});this.lifecycleInvocations.set(invocationId,{digest,receipt});this.lifecycleTransitions.push(receipt);return receipt}
 acknowledgeLifecycle(invocationId,{accepted=true,complete=true,providerEpoch=this.epoch,nativeReceipt=null}={}){
  if(this.sourceLatest.mode==='NATIVE_DEVICE'&&accepted&&(!nativeReceipt?.ok||nativeReceipt.runId!==this.runId||
    nativeReceipt.invocationId!==invocationId||nativeReceipt.action!==this.run.pending?.action||!nativeReceipt.instances?.length))
   fail('NATIVE_RUN_PROVIDER_RECEIPT_REQUIRED','Native device lifecycle requires matching provider readback');
  const existing=[...this.lifecycleTransitions].reverse().find(x=>x.invocationId===invocationId&&x.stage!=='REQUESTED'&&x.stage!=='ACKNOWLEDGED');
  if(existing&&!this.run.pending){if(existing.accepted===accepted&&existing.stage===(accepted?(complete?'COMPLETED':'ACKNOWLEDGED'):'REJECTED')&&existing.providerEpoch===providerEpoch)return existing;fail('INVOCATION_COLLISION','Conflicting repeated provider acknowledgment');}
  if(!this.run.pending||this.run.pending.invocationId!==invocationId)fail('409','No matching pending Run lifecycle request');
  if(providerEpoch!==this.run.pending.providerEpoch||providerEpoch!==this.epoch)fail('409','Stale provider epoch requires reconciliation');
  const before=copy(this.run),providerReceipt={invocationId,providerEpoch,accepted};
  let acknowledged;
  if(this.run.pending.stage==='ACKNOWLEDGED'){if(!accepted)fail('INVOCATION_COLLISION','Cannot reject an acknowledged request');if(!complete){const ack=[...this.lifecycleTransitions].reverse().find(x=>x.invocationId===invocationId&&x.stage==='ACKNOWLEDGED');if(ack)return ack;}acknowledged=copy(this.run);this.run=completeRun(this.run,providerReceipt);}else{this.run=acknowledgeRun(this.run,providerReceipt);acknowledged=copy(this.run);if(accepted&&complete)this.run=completeRun(this.run,providerReceipt);}const receipt=immutable({stage:accepted?(complete?'COMPLETED':'ACKNOWLEDGED'):'REJECTED',action:before.pending.action,before,acknowledged,after:copy(this.run),invocationId,providerEpoch:this.epoch,accepted,runtimeTruth:this.sourceLatest.mode,...(nativeReceipt?{nativeReceipt}:{} )});this.lifecycleTransitions.push(receipt);if(receipt.stage==='COMPLETED'||receipt.stage==='REJECTED')this.lifecycleReceipts.push({action:receipt.action,after:receipt.after.lifecycle,version:receipt.after.version,invocationId:receipt.invocationId});return receipt}
 lifecycle(action,options={}){if(this.sourceLatest.mode==='NATIVE_DEVICE')fail('NATIVE_RUN_PROVIDER_RECEIPT_REQUIRED','Use the native appliance lifecycle');const requested=this.requestLifecycle(action,options);return this.acknowledgeLifecycle(requested.invocationId,{accepted:true,complete:true}).after}
 scenarioState(){
  const plan=this.manifest.conditionalPlan;if(!plan)return null;
  const progress=scenarioProgress(plan,this.scenarioSteps),next=plan.steps.find(step=>step.id===progress.pending[0]);
  return immutable({...progress,next:copy(next),definitionId:this.manifest.definitionId,revision:this.manifest.definitionRevision});
 }
 advanceScenario({elementId,outcome,sequence}:{elementId:string;outcome:ScenarioOutcome;sequence:number}){
  const plan=this.manifest.conditionalPlan;
  if(!plan||this.run.lifecycle!=='RUNNING'||this.run.pending||this.sealedReceipt||!this.connected)
    fail('SCENARIO_RUN_UNAVAILABLE','A connected active Scenario Run is required');
  const prior=this.scenarioSteps[sequence];
  if(prior&&prior.elementId===elementId&&prior.outcome===outcome)return immutable({ok:true,step:copy(prior),status:prior.status,replay:true});
  if(sequence!==this.scenarioSteps.length)fail('SCENARIO_RUN_STALE','Reopen the current Scenario step');
  const {receipt}=runScenarioStep(plan,scenarioProgress(plan,this.scenarioSteps),elementId,outcome);
  this.scenarioSteps.push(receipt);
  return immutable({ok:true,step:copy(receipt),status:receipt.status});
 }
 /** Terminal outcomes other than explicit stop require matching observed InternalSimulation evidence.
  * This is a local provider report, not proof that a Lab/Scenario/real system executed. */
 reportOutcome({outcome,runId,providerEpoch,observedSequence,invocationId,evidenceClass}: {outcome?: string;runId?: string;providerEpoch?: number;observedSequence?: number;invocationId?: string;evidenceClass?: string}={}){
  if(runId!==this.runId||providerEpoch!==this.epoch||!['COMPLETED','FAILED','INTERRUPTED'].includes(outcome)||!invocationId)fail('RUN_OUTCOME_REPORT_INVALID','Outcome needs an exact Run, provider epoch, and invocation');
  const existing=this.lifecycleTransitions.find(r=>r.stage==='OUTCOME_REPORTED'&&r.invocationId===invocationId);
  if(existing){if(existing.after.lifecycle===outcome&&existing.providerEpoch===providerEpoch&&existing.observedSequence===observedSequence&&existing.evidenceClass===evidenceClass)return existing;fail('INVOCATION_COLLISION','Outcome invocation was reused with different evidence');}
  if(this.run.pending||!['RUNNING','PAUSED'].includes(this.run.lifecycle))fail('409','Confirmed outcomes require an active Run with no unresolved request');
  if(outcome==='INTERRUPTED'&&this.connected)fail('RUN_INTERRUPTION_NOT_OBSERVED','Provider is still connected');
  const event=this.events.find(e=>e.sequence===observedSequence&&e.runId===this.runId&&e.runtimeTruth==='INTERNAL_SIMULATION');
  if(!event||evidenceClass!=='LOCAL_PROVIDER_OBSERVATION'||event.provider!=='InternalSimulationAdapter')fail('RUN_OUTCOME_EVIDENCE_REQUIRED','Confirmed outcome needs matching local provider observation');
  const expected={COMPLETED:'run.simulated-completed',FAILED:'run.simulated-failed',INTERRUPTED:'run.simulated-interrupted'}[outcome];
  if(event.semanticCommand!==expected)fail('RUN_OUTCOME_EVIDENCE_MISMATCH','Command completion or command error does not establish a Run-level outcome');
  if(event.providerEpoch!==(outcome==='INTERRUPTED'?providerEpoch-1:providerEpoch))fail('RUN_OUTCOME_STALE_OBSERVATION','Run outcome observation is stale for this provider epoch');
  const before=copy(this.run);this.run={...this.run,lifecycle:outcome,version:this.run.version+1,lastReceipt:'LOCAL_PROVIDER_OUTCOME_CONFIRMED'};
  const receipt=immutable({stage:'OUTCOME_REPORTED',action:'outcome',before,after:copy(this.run),invocationId,providerEpoch,observedSequence,evidenceClass,externalExecutionClaim:false,runtimeTruth:'INTERNAL_SIMULATION'});
  this.lifecycleTransitions.push(receipt);this.lifecycleReceipts.push({action:'outcome',after:outcome,version:this.run.version,invocationId});return receipt;
 }

 /** Run-scoped session IDs cannot be reused by OperationalSessionOwner after new Run.
  * Preserve previous persisted session IDs on restore; scope only newly opened sessions. */
 open(id){
  if(this.sourceLatest.mode==='NATIVE_DEVICE')fail('NATIVE_APPLIANCE_CONSOLE_REQUIRED','Attach the actual native console');
  if(!this.production)return super.open(id);
  const existing=[...this.sessions.values()].find(s=>s.deviceId===id);
  if(existing)return super.open(id);
  const session=super.open(id),original=session.id;
  this.sessions.delete(original);
  session.id=`${original}::${this.runId}`;
  this.sessions.set(session.id,session);
  return session;
 }
 /** Only explicit local-simulator commands can produce a Run-level outcome observation.
  * Device help, command success, and unsupported input are NOT Run success/failure. */
 parse(command){
  if(this.production){const value=String(command).trim().toLowerCase();
   if(value==='simulate run completion')return {id:'run.simulated-completed',raw:command};
   if(value==='simulate run failure')return {id:'run.simulated-failed',raw:command};
   if(value==='simulate run interruption')return {id:'run.simulated-interrupted',raw:command};
  }
  return super.parse(command);
 }
 input(id,command,invocation){if(this.sealedReceipt)fail('RUN_SEALED_IMMUTABLE','Sealed evidence cannot be mutated');if(this.run.lifecycle!=='RUNNING')throw Error('RUN_NOT_RUNNING');const receipt=super.input(id,command,invocation);if(!this.production)return receipt;const immutableReceipt=immutable({...receipt,observedAt:receipt.observedAt||new Date(this.clock()).toISOString(),runId:this.runId,providerEpoch:this.epoch});const index=this.events.findIndex(e=>e.sequence===receipt.sequence&&e.sessionId===receipt.sessionId);if(index<0)fail('RUN_OBSERVATION_LOST','Simulation event was not appended');this.events[index]=immutableReceipt;const invocationEntry=this.invocations.get(invocation);if(invocationEntry)invocationEntry.receipt=immutableReceipt;return immutableReceipt}
 inspect(){if(this.sourceLatest.mode==='NATIVE_DEVICE')return immutable({runId:this.runId,observedOrder:nativeRunEvents(this.runId,this.lifecycleTransitions),gaps:[],integrityIssues:[],ordering:'OBSERVED_NOT_RECONSTRUCTED',runtimeTruth:'NATIVE_DEVICE'});const observed=copy(this.production?this.events.map(event=>({...event,seq:event.sequence,time:event.observedAt||null,source:event.provider,type:event.semanticCommand,detail:event.output})):this.sourceEvents),gaps=[],integrityIssues=[];const seen=new Set();let previous=0;for(const e of observed){if(!Number.isSafeInteger(e.seq)||e.seq<1||seen.has(e.seq)||e.seq!==previous+1)integrityIssues.push({kind:'DUPLICATE_OR_OUT_OF_ORDER_SEQUENCE',sequence:e.seq});if(this.production&&e.runId!==this.runId)integrityIssues.push({kind:'WRONG_RUN_PROVENANCE',sequence:e.seq});seen.add(e.seq);previous=e.seq;}for(let index=1;index<observed.length;index++){const a=Number(observed[index-1]?.seq),b=Number(observed[index]?.seq);if(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)>1)gaps.push({observedIndex:index,from:a,to:b,missingFrom:Math.min(a,b)+1,missingTo:Math.max(a,b)-1})}return immutable({runId:this.runId,observedOrder:observed,gaps,integrityIssues,ordering:'OBSERVED_NOT_RECONSTRUCTED',runtimeTruth:'INTERNAL_SIMULATION'})}
 sealPreview({allowPartial=false}={}){if(this.sealedReceipt)return this.sealedReceipt;const inspection=this.inspect();if(this.run.lifecycle==='INTERRUPTED'&&!this.run.pending)return immutable({kind:'RUN_INTERRUPTED_UNSEALED_PREVIEW',sealed:false,runId:this.runId,runVersion:this.run.version,manifestId:this.manifest.id,outcome:'INTERRUPTED',completeness:'INTERRUPTED_PARTIAL',events:inspection.observedOrder,gaps:inspection.gaps,integrityIssues:inspection.integrityIssues,resultAuthority:'W03ResultsDomain',runtimeTruth:'INTERNAL_SIMULATION',externalExecutionClaim:false});if(allowPartial&&(inspection.gaps.length||inspection.integrityIssues.length)){return immutable({kind:'RUN_PARTIAL_HANDOFF_PREVIEW',sealed:false,runId:this.runId,runVersion:this.run.version,manifestId:this.manifest.id,completeness:'PARTIAL_UNRECONCILED',events:inspection.observedOrder,gaps:inspection.gaps,integrityIssues:inspection.integrityIssues,resultAuthority:'W03ResultsDomain',runtimeTruth:'INTERNAL_SIMULATION',externalExecutionClaim:false});}const reconciled=inspection.gaps.length===0&&inspection.integrityIssues.length===0;if(this.sourceLatest.mode==='NATIVE_DEVICE'&&!inspection.observedOrder.length)fail('NATIVE_RUN_PROVIDER_RECEIPT_REQUIRED','No observed device transitions are available');const sealed=sealRun(this.run,inspection.observedOrder,reconciled,inspection.gaps,null);this.sealedReceipt=immutable({...sealed,kind:'RUN_SEAL_HANDOFF_PREVIEW',resultAuthority:'W03ResultsDomain',runtimeTruth:this.sourceLatest.mode,externalExecutionClaim:false,...(this.manifest.conditionalPlan?{scenarioSteps:copy(this.scenarioSteps)}:{}),observationCoverage:inspection.observedOrder.length?'OBSERVATIONS_PRESENT':'NO_OBSERVATIONS'});return this.sealedReceipt}
 recorded(){return immutable({...super.recorded(),manifest:this.manifest,...(this.manifest.conditionalPlan?{scenarioSteps:copy(this.scenarioSteps)}:{}),sourceEvents:copy(this.sourceEvents),inspection:this.inspect(),lifecycle:copy(this.run),lineage:this.lineage,recordedPlayback:'INERT',timelineReplayOwner:'SHARED_BINDING_REQUIRED'})}
}
