import {serveDisplayCustody} from './appliances/display-custody.mjs';
import {Readable} from 'node:stream';
import {losslessJson} from '../../dist/foundation/structured/json-text.js';
import {pipeline} from 'node:stream/promises';
import {MasteryProvider} from './persistence/mastery-provider.mjs';
import {ReleaseCandidateProvider} from './persistence/release-candidate-provider.mjs';
import {readLocalTodayProjection} from './today-local-read-service.mjs';
import {DomainWorkingStateProvider,SealedResultsProvider} from './persistence/domain-state-provider.mjs';
import {NotesProvider} from './persistence/notes-provider.mjs';
import {StructureOrganizationProvider} from './persistence/structure-provider.mjs';
import {CanonicalRelationProvider} from './persistence/canonical-relation-provider.mjs';
import {EvidenceAdmissionProvider} from './persistence/evidence-admission-provider.mjs';
import {ReviewDecisionProvider} from './persistence/review-decision-provider.mjs';
import http from 'node:http';
import {StringDecoder} from 'node:string_decoder';
import {createReadStream,mkdirSync,writeFileSync,readFileSync,existsSync,lstatSync} from 'node:fs';
import {resolve,join,basename} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {CepSqlitePersistenceProvider,canonicalJson} from './persistence/sqlite-persistence-provider.mjs';
import {WindowsPlatformSidecar} from './platform/windows-sidecar.mjs';
import {ConptyTerminalManager} from './terminal/conpty-terminal-manager.mjs';
import {assertLocalProductClient} from './local-client-boundary.mjs';
import {assertSameDockerTarget,describeLocalDocker,discoverLocalDocker,provisionLocalDockerTarget,resolveDockerTarget,startLocalDockerTarget} from './terminal/docker-terminal-target.mjs';
import {nativeKnowledgeAdmission,nativeKnowledgeBatchAdmission} from './persistence/native-knowledge-admission.mjs';
import {knowledgeDomainAdmission} from './persistence/native-knowledge-domain-admission.mjs';
import {BackupRestoreCapability} from './backup/backup-restore-capability.mjs';
import {HealthCapability} from './health/health-capability.mjs';
import {ProcessingCapability} from './processing/processing-capability.mjs';
import {AuditEventProvider} from './audit/audit-event-provider.mjs';
import {ResearchQualityReadService} from './rq/research-quality-read-service.mjs';
import {NativeApplianceProvider} from './persistence/native-appliance-provider.mjs';
import {applianceStorageRoot} from './appliances/engine-tools.mjs';
const DEFAULT_RUNTIME_ROOT=fileURLToPath(new URL('./runtime-data/',import.meta.url));
const HOST=process.env.CEP_LOCAL_RUNTIME_HOST||'127.0.0.1',PORT=process.env.CEP_LOCAL_RUNTIME_PORT===undefined?4174:Number(process.env.CEP_LOCAL_RUNTIME_PORT),ROOT=resolve(process.env.CEP_LOCAL_RUNTIME_ROOT||DEFAULT_RUNTIME_ROOT),DB=resolve(process.env.CEP_SQLITE_PATH||join(ROOT,'cep.sqlite')),STAGING=resolve(process.env.CEP_STAGING_ROOT||join(ROOT,'staging'));
if(!existsSync(DB)||lstatSync(DB).isSymbolicLink())throw Object.assign(Error('CANONICAL_CEP_SQLITE_MISSING_OR_SYMLINK__NO_NEW_DB'),{code:'CANONICAL_CEP_SQLITE_MISSING_OR_SYMLINK__NO_NEW_DB'});
mkdirSync(ROOT,{recursive:true});mkdirSync(STAGING,{recursive:true});
const providerStarted=performance.now();
console.error('CEP_STARTUP_PROVIDER_BEGIN',new Date().toISOString());
const provider=new CepSqlitePersistenceProvider({databasePath:DB,faultMode:process.env.CEP_PERSISTENCE_FAULT_MODE||'none'});
console.error('CEP_STARTUP_PROVIDER_READY',new Date().toISOString(),JSON.stringify(provider.startupTiming));
const providerReady=performance.now();
const evidenceAdmissions=new EvidenceAdmissionProvider(provider);
const formalReviews=new ReviewDecisionProvider(provider,{basisOwner:evidenceAdmissions,actorResolver:()=>evidenceAdmissions.owner()});
const mastery=new MasteryProvider(provider,{evidenceOwner:evidenceAdmissions,reviewOwner:formalReviews});
const canonicalRelations=new CanonicalRelationProvider(provider,{evidenceOwner:evidenceAdmissions,reviewOwner:formalReviews});
const notes=new NotesProvider(provider),workingStates=new DomainWorkingStateProvider(provider),sealedResults=new SealedResultsProvider(provider),releaseCandidates=new ReleaseCandidateProvider(provider,{stagingRoot:STAGING});
console.error('CEP_STARTUP_DOMAINS_READY',new Date().toISOString());
const structures=new StructureOrganizationProvider(provider,notes);
const rqRead=new ResearchQualityReadService(provider.connection);
const platformSidecar=new WindowsPlatformSidecar();
const detachContexts=new Map(),detachedNativeViews=new Map(),DETACH_CONTEXT_TTL_MS=5*60*1000;
const terminalManager=new ConptyTerminalManager({archiveRoot:join(ROOT,'terminal-transcripts')});
function authorizeContainerSessionRequest(req,id){
  const session=terminalManager.sessions.get(id);
  if(session?.containerBinding||session?.deviceBinding)assertLocalProductClient(req);
  if(session?.deviceBinding)assertApplianceClient(req);
}
function assertAuthoredContainerBinding(context){
  if(!context||!['enterprise','labs','scenarios','runs'].includes(context.surface)||
    ['runId','runSlot','deviceId','definitionId','definitionRevision','environmentDigest'].some(key=>typeof context[key]!=='string'||!context[key].trim())){
    throw Object.assign(Error('AUTHORED_CONTAINER_BINDING_REQUIRED'),{status:422});
  }
  if(context.surface==='runs'?context.runSlot!=='current':!context.runSlot.startsWith('node:'+context.surface+':')){
    throw Object.assign(Error('AUTHORED_CONTAINER_RUN_SLOT_MISMATCH'),{status:422});
  }
  const run=workingStates.read({domain:'runs',stateId:context.runSlot}).payload;
  if(run?.runId!==context.runId||run?.run?.lifecycle!=='RUNNING'||run?.run?.pending||run.connected!==true||
    ['definitionId','definitionRevision','environmentDigest'].some(key=>run.sourceLatest?.[key]!==context[key])||
    !run.devices?.some(device=>device.id===context.deviceId&&device.capabilities?.includes('OPEN_TERMINAL'))){
    throw Object.assign(Error('AUTHORED_CONTAINER_RUN_MISMATCH'),{status:409});
  }
}
const nativeAppliances=new NativeApplianceProvider(provider,terminalManager,{
  root:applianceStorageRoot,
  assertRun:(context,profileId)=>{
    const run=readApplianceRun(context);
    if(run?.sourceLatest?.mode!=='NATIVE_DEVICE')return assertAuthoredContainerBinding(context);
    if(run.sourceLatest.nativeBindings?.[context.deviceId]!==profileId||
      !['RUNNING','PAUSED'].includes(run.run.lifecycle)&&run.run.pending?.action!=='start'){
      throw Object.assign(Error('NATIVE_APPLIANCE_RUN_PROFILE_MISMATCH'),{status:409});
    }
  },
  readRun:readApplianceRun
});
function readApplianceRun(context) {
  if(!context||!['enterprise','labs','scenarios','runs'].includes(context.surface)||typeof context.runSlot!=='string'||
      (context.surface==='runs'?context.runSlot!=='current':!context.runSlot.startsWith('node:'+context.surface+':'))){
    throw Object.assign(Error('NATIVE_APPLIANCE_RUN_BINDING_REQUIRED'),{status:422});
  }
  const run=workingStates.read({domain:'runs',stateId:context.runSlot}).payload;
  if(!run||run.runId!==context.runId||!run.connected||
      ['definitionId','definitionRevision','environmentDigest'].some(key=>run.sourceLatest?.[key]!==context[key])){
    throw Object.assign(Error('NATIVE_APPLIANCE_RUN_BINDING_MISMATCH'),{status:409});
  }
  return run;
}
function validateDetachedNativeView(context) {
  const {authored,binding,runtimeSessionId,providerId,presentationId}=context;
  const display=providerId==='NativeApplianceDisplayAdapter';
  const fail=(code,status)=>Object.assign(Error(code),{code,status});
  if(!presentationId||typeof presentationId!=='string'||!binding||!authored||binding.runId!==authored.runId||
      (!display&&providerId!=='NativeApplianceRuntimeAdapter')){
    throw fail('NATIVE_VIEW_CONTEXT_INVALID',422);
  }
  const run=readApplianceRun(authored);
  if(run.run.lifecycle!=='RUNNING'||run.sourceLatest.mode!=='NATIVE_DEVICE'||run.run.pending){
    throw fail('NATIVE_VIEW_RUN_NOT_CURRENT',409);
  }
  const live=nativeAppliances.channel(binding,{display});
  const row=nativeAppliances.instance(binding.instanceId);
  const expected=display?'display-'+binding.instanceId+'-'+binding.epoch:live.session.id;
  if(row.node_id!==authored.deviceId||live.container||runtimeSessionId!==expected||
      row.profile_id!==run.sourceLatest.nativeBindings?.[authored.deviceId]){
    throw fail('NATIVE_VIEW_CHANNEL_CHANGED',409);
  }
  return {presentationId,runtimeSessionId,providerId,instanceId:binding.instanceId,runId:binding.runId,epoch:binding.epoch};
}
function assertApplianceClient(req){
  assertLocalProductClient(req);
  const origin=req.headers.origin;
  const allowed=new Set([process.env.CEP_UI_ORIGIN||'http://127.0.0.1:4173','http://localhost:4173']);
  if((origin&&!allowed.has(origin))||(req.method==='POST'&&!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))){
    throw Object.assign(Error('APPLIANCE_PRODUCT_ORIGIN_REQUIRED'),{status:403});
  }
}
async function applianceRequest(req,path,url){
  assertApplianceClient(req);
  if(req.method==='GET'){
    if(path==='engines')return {ok:true,engines:await nativeAppliances.discover()};
    if(path==='catalog')return {ok:true,profiles:nativeAppliances.profiles()};
    if(path==='devices')return {ok:true,instances:nativeAppliances.devices(url.searchParams.get('runId'))};
    if(path==='links')return {ok:true,links:nativeAppliances.links(url.searchParams.get('runId'))};
    if(path==='snapshots')return {ok:true,snapshots:nativeAppliances.snapshots(url.searchParams.get('runId'),url.searchParams.get('instanceId'))};
    if(path==='captures')return {ok:true,captures:nativeAppliances.captures(url.searchParams.get('runId'))};
    if(path==='capture')return {ok:true,...await nativeAppliances.inspectCapture(url.searchParams.get('operationId'),url.searchParams.get('runId'))};
  }
  if(req.method==='POST'){
    const input=await body(req);
    if(path==='preview')return {ok:true,preview:await nativeAppliances.preview(input)};
    if(path==='source-inspect')return {ok:true,source:await nativeAppliances.inspectSource(input)};
    if(path==='source-access')return {ok:true,diagnosis:await nativeAppliances.diagnoseSourceAccess(input)};
    if(path==='preflight')return {ok:true,profiles:await nativeAppliances.profileReadiness(input.profileIds)};
    if(path==='cancel')return nativeAppliances.cancel(input.operationId);
    if(path==='console')return {ok:true,session:nativeAppliances.console(input)};
    if(path==='frame')return {ok:true,frame:await nativeAppliances.frame(input)};
    if(path==='display-input')return {ok:true,...await nativeAppliances.sendDisplay(input)};
    const match=/^action\/([a-z-]+)$/.exec(path);
    if(match)return nativeAppliances.operation(match[1],input);
  }
  throw Object.assign(Error('APPLIANCE_ROUTE_NOT_FOUND'),{status:404});
}
console.error('CEP_STARTUP_TERMINAL_READY',new Date().toISOString());
const audit=new AuditEventProvider({root:join(ROOT,'audit'),persistenceProvider:provider});
const backupRestore=new BackupRestoreCapability({persistenceProvider:provider,root:join(ROOT,'backup-restore'),auditProvider:audit,runtimeRoot:ROOT,productRoot:fileURLToPath(new URL('../../',import.meta.url))});
const processing=new ProcessingCapability({statePath:join(ROOT,'processing','state.json'),auditProvider:audit,persistenceProvider:provider});
const processingHealthFacts=()=>processing.healthFacts({freshnessMs:5000});
const observeSqliteRuntime=()=>provider.connection.runtimeHealth();
const health=new HealthCapability({root:join(ROOT,'health'),persistenceProvider:provider,sources:[
  {sourceId:'health.local-runtime',kind:'Observation',freshnessMs:10000,observe:()=>({status:'AVAILABLE',observedAt:new Date().toISOString(),freshnessMs:10000,sourceIdentity:'CEP_LOCAL_RUNTIME',value:{node:process.version,host:HOST,driverId:'node:sqlite'},providerEvidence:{actualProbe:true}})},
  {sourceId:'health.persistence.sqlite',kind:'Observation',freshnessMs:10000,observe:()=>{const runtime=observeSqliteRuntime();return {status:runtime.ok?'AVAILABLE':'ERROR',observedAt:new Date().toISOString(),freshnessMs:10000,sourceIdentity:'CepSqlitePersistenceProvider:node:sqlite',value:{...runtime,integrityOk:null,foreignKeysOk:null},error:runtime.ok?null:'PERSISTENCE_RUNTIME_NOT_READY',providerEvidence:{actualProbe:true,scope:'RUNTIME_LIVENESS_ONLY'}};}},
  {sourceId:'health.processing.worker',kind:'WorkerLiveness',freshnessMs:5000,observe:()=>{const facts=processingHealthFacts(),worker=facts.workers.sort((a,b)=>String(b.observedAt).localeCompare(String(a.observedAt)))[0];return worker?{status:worker.state==='ALIVE'?'AVAILABLE':'STALE',observedAt:worker.observedAt,freshnessMs:worker.freshnessMs,sourceIdentity:facts.sourceId,value:{workerId:worker.workerId,state:worker.state,ageMs:worker.ageMs,providerId:facts.provider.id},providerEvidence:{actualWorkerHeartbeat:true}}:{status:'UNAVAILABLE',observedAt:new Date().toISOString(),freshnessMs:5000,sourceIdentity:facts.sourceId,value:{state:'UNKNOWN',workerId:null},error:'NO_WORKER_HEARTBEAT',providerEvidence:{actualWorkerHeartbeat:false}}}},
  {sourceId:'health.processing.queue',kind:'QueueMetric',freshnessMs:5000,observe:()=>{const facts=processingHealthFacts();return {status:'AVAILABLE',observedAt:facts.queue.observedAt,freshnessMs:5000,sourceIdentity:facts.sourceId,value:{queueId:facts.queue.queueId,depth:facts.queue.depth},providerEvidence:{actualQueueRead:true}}}}
]});
const sha256=value=>createHash('sha256').update(value).digest('hex'),safeLabel=value=>basename(String(value||'artifact')).replace(/[^A-Za-z0-9._-]+/g,'_').slice(0,80)||'artifact';
function headers(req,extra={}){const origin=req.headers.origin;return {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...(origin?{'access-control-allow-origin':origin,'vary':'Origin'}:{}),...extra}}
function json(req,res,status,body){const payload=losslessJson(body);res.writeHead(status,{...headers(req),'content-length':Buffer.byteLength(payload)});res.end(payload)}
// Existing raw custody response remains the default. UI consumers may opt
// into a verified document representation after the provider has admitted
// the exact snapshot. Do not serialize a second full JSON body on that route.
function structuredSnapshotWire(row,url){
  if(!row||url.searchParams.get('representation')!=='verified-document-v1'||!row.document)return row;
  const {content_json:raw,...rest}=row;
  return {...rest,contentRepresentation:'VERIFIED_DOCUMENT_V1',rawContentIncluded:false};
}
async function body(req){
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 // Authoring content has no application byte ceiling. Decode incrementally so
 // split UTF-8 is lossless without retaining both a complete Buffer and text.
 // Small control/platform commands retain their independent transport guard.
 const content=/^\/v1\/(?:domain-state\/(?:intent|save|publish)|persistence\/(?:bootstrap|save|autosave|recovery|cross-document-move)|releases\/candidates|notes\/|structure\/mutate|import\/(?:validate|knowledge\/)|export\/stage)/.test(path),limit=['/v1/domain-state/intent-from-delta','/v1/domain-state/intent-from-tree-delta'].includes(path)?128*1024:content?Infinity:2*1024*1024;
 const decoder=new StringDecoder('utf8'),parts=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>limit)throw Object.assign(new Error('REQUEST_TOO_LARGE'),{status:413});parts.push(decoder.write(chunk));}
 parts.push(decoder.end());const text=parts.join('');return text?JSON.parse(text):{};
}
const capabilities=()=>Object.freeze({structuredAssets:provider.assets.descriptor(),persistence:{availability:'AVAILABLE',driverId:'node:sqlite',semanticOwner:'StructuredTransactionHistoryRecoveryOwner',runtimeIdentity:{...provider.connection.identity(),sourceRoot:fileURLToPath(new URL('../../',import.meta.url)),entryPoint:fileURLToPath(import.meta.url),startedAt:new Date(Date.now()-process.uptime()*1000).toISOString()}},backup:{availability:backupRestore.descriptor().availability,reasonCode:backupRestore.descriptor().reasonCode,boundedDestination:true},backupRestore:backupRestore.descriptor(),auditEventProvider:audit.descriptor(),healthDomain:health.descriptor(),processing:processing.descriptor(),importExport:{availability:'AVAILABLE',stagedOnly:true,canonicalPublication:false},platformWindow:{availability:platformSidecar.windowAvailable()?'AVAILABLE':'UNAVAILABLE',providerId:'cep-win32-sidecar',providerEpoch:platformSidecar.epoch,prerequisite:'EDGE_APP_RUNTIME'},activeKeyboardSource:{availability:platformSidecar.available()?'AVAILABLE':'UNAVAILABLE',providerId:'cep-win32-sidecar',providerEpoch:platformSidecar.epoch},terminalRuntime:{...terminalManager.descriptor()},shell:{availability:terminalManager.available()?'AVAILABLE_VIA_TERMINAL_RUNTIME':'UNAVAILABLE'},processExecution:{availability:terminalManager.available()?'AVAILABLE_VIA_TERMINAL_RUNTIME':'UNAVAILABLE'},ssh:{availability:terminalManager.available()?'AVAILABLE_VIA_OWNER_SELECTED_PROFILE':'UNAVAILABLE'},pty:{availability:terminalManager.available()?'AVAILABLE':'UNAVAILABLE'},powerShell:{availability:terminalManager.available()?'AVAILABLE_AS_PROFILE':'UNAVAILABLE'},docker:{availability:'TARGET_PROBE_REQUIRED',runtimeTruth:'CONTAINER',providerId:'cep-docker-exec',probePath:'/v1/terminal/container/describe'},vmWsl:{availability:'UNAVAILABLE'}});
export const serverHandler=async(req,res)=>{try{
  if(req.method==='OPTIONS'){res.writeHead(204,{...headers(req),'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type'});return res.end()}
  const url=new URL(req.url||'/','http://127.0.0.1');const p=url.pathname;
  if(p.startsWith('/v1/appliances/')){
    try{
      if(req.method==='POST'&&p==='/v1/appliances/display-custody'){
        assertApplianceClient(req);
        return await serveDisplayCustody(nativeAppliances,await body(req),res,headers(req));
      }
      if(req.method==='GET'&&['/v1/appliances/capture-file','/v1/appliances/disk-file'].includes(p)){
        assertApplianceClient(req);
        const packet=p.endsWith('/capture-file'),operationId=url.searchParams.get('operationId'),runId=url.searchParams.get('runId');
        const artifact=packet?await nativeAppliances.verifiedCapture(operationId,runId):await nativeAppliances.verifiedDiskExport(operationId,runId);
        const filename=`cep-${packet?'capture':'disk'}-${artifact.digest.slice(0,16)}.${packet?'pcap':'qcow2'}`;
        res.writeHead(200,headers(req,{'content-type':packet?'application/vnd.tcpdump.pcap':'application/octet-stream',
          'content-disposition':`attachment; filename="${filename}"`}));
        try{await pipeline(createReadStream(artifact.path),res);}catch(error){if(!res.destroyed)res.destroy(error);}
        return;
      }
      return json(req,res,200,await applianceRequest(req,p.slice('/v1/appliances/'.length),url));
    }
    catch(error){if(res.destroyed||res.writableEnded)return;if(res.headersSent)return res.destroy(error);return json(req,res,error?.status||422,{ok:false,code:String(error?.code||error?.message||'APPLIANCE_REQUEST_FAILED'),
      ...(error?.instances?{instances:error.instances}:{})});}
  }
  if(req.method==='POST'&&p.startsWith('/v1/import/knowledge/')){
    try{
      assertLocalProductClient(req);
      const mode=p.slice('/v1/import/knowledge/'.length);
      const input=await body(req);
      const result=mode==='plan-domains'||mode==='apply-domains'
        ?await knowledgeDomainAdmission(provider,workingStates,canonicalRelations,{...input,mode:mode==='plan-domains'?'plan':'apply'})
        :mode==='plan-set'||mode==='apply-set'
        ?nativeKnowledgeBatchAdmission(provider,{requests:input.requests,mode:mode==='plan-set'?'plan':'apply'})
        :nativeKnowledgeAdmission(provider,{...input,mode});
      return json(req,res,result.ok?200:422,result);
    }catch(error){
      const code=String(error?.code||error?.message||'KNOWLEDGE_ADMISSION_FAILED');
      return json(req,res,code.includes('CONFLICT')?409:422,{ok:false,code,documents:error?.documents,documentId:error?.documentId,issues:error?.issues});
    }
  }
  if(p.startsWith('/v1/terminal/container/')){
    try{
      assertLocalProductClient(req);
      if(req.method==='GET'&&p==='/v1/terminal/container/describe')return json(req,res,200,{ok:true,providerId:'cep-docker-exec',runtimeTruth:'CONTAINER',...await describeLocalDocker()});
      if(req.method==='GET'&&p==='/v1/terminal/container/discover'){
        const candidates=await discoverLocalDocker({kind:url.searchParams.get('kind')??'container',query:url.searchParams.get('q')??'',
          offset:Number(url.searchParams.get('offset')??0)});
        return json(req,res,200,{ok:true,...candidates});
      }
      if(req.method==='POST'&&p==='/v1/terminal/container/resolve')return json(req,res,200,{ok:true,target:await resolveDockerTarget(await body(req))});
      if(req.method==='POST'&&['/v1/terminal/container/start','/v1/terminal/container/provision','/v1/terminal/container/open'].includes(p)){
        const request=await body(req),authoredContext=request.authoredContext;
        assertAuthoredContainerBinding(authoredContext);
        if(!p.endsWith('/open')){
          const target=await (p.endsWith('/start')?startLocalDockerTarget(request.candidate):provisionLocalDockerTarget(request.image,authoredContext));
          assertAuthoredContainerBinding(authoredContext);
          return json(req,res,200,{ok:true,target});
        }
        const target=await resolveDockerTarget(request.target);
        assertSameDockerTarget(request.target,target);
        assertAuthoredContainerBinding(authoredContext);
        const session=await terminalManager.openContainer(target,authoredContext,request);
        return json(req,res,200,{ok:true,session});
      }
      return json(req,res,404,{ok:false,code:'CONTAINER_TERMINAL_ROUTE_NOT_FOUND'});
    }catch(error){return json(req,res,error.status??422,{ok:false,code:String(error?.message||error)});}
  }
  if(p==='/v1/releases/candidates'){try{if(req.method==='GET')return json(req,res,200,releaseCandidates.list());if(req.method==='POST'){const receipt=releaseCandidates.create(await body(req));return json(req,res,200,receipt)}}catch(error){return json(req,res,error.status||422,{ok:false,persisted:false,code:error.code||error.message})}}
  if(p.startsWith('/v1/structured-assets/')){
    const origin=req.headers.origin,allowed=new Set([process.env.CEP_UI_ORIGIN||'http://127.0.0.1:4173','http://localhost:4173']);
    if(origin&&!allowed.has(origin)||req.headers['sec-fetch-site']==='cross-site')return json(req,res,403,{ok:false,code:'IMAGE_ASSET_ORIGIN_FORBIDDEN'});
    const route=p.slice('/v1/structured-assets/'.length);
    if(req.method==='POST'&&['begin','chunk','finalize'].includes(route)){
      const method=route==='chunk'?'write':route;
      return json(req,res,200,await provider.assets[method](await body(req)));
    }
    if(req.method==='GET'&&route.startsWith('sha256')){
      const assetId=decodeURIComponent(route),asset=provider.assets.manifest(assetId);
      if(!asset?.ready)return json(req,res,404,{ok:false,code:'IMAGE_ASSET_NOT_READY'});
      if(url.searchParams.get('metadataOnly')==='true')return json(req,res,200,{ok:true,assetId,mime:asset.mime,width:asset.width,height:asset.height,byteLength:asset.byte_length});
      res.writeHead(200,headers(req,{'content-type':asset.mime,'content-length':asset.byte_length,'content-security-policy':"default-src 'none'; sandbox"}));
      try{await pipeline(Readable.from(provider.assets.bytes(assetId)),res);}catch(error){if(!res.destroyed)res.destroy(error);}
      return;
    }
    return json(req,res,404,{ok:false,code:'IMAGE_ASSET_ROUTE_NOT_FOUND'});
  }
  if(req.method==='GET'&&p==='/v1/capabilities')return json(req,res,200,{ok:true,node:process.version,host:HOST,capabilities:capabilities()});
  if(req.method==='GET'&&p==='/v1/rq/descriptor')return json(req,res,200,{ok:true,provider:rqRead.descriptor()});
  if(req.method==='GET'&&p==='/v1/rq/workbench')return json(req,res,200,rqRead.workbench());
  if(req.method==='GET'&&p==='/v1/rq/source-revisions')return json(req,res,200,{ok:true,provider:rqRead.descriptor(),sourceRevisions:rqRead.sourceRevisions()});
  if(req.method==='GET'&&p==='/v1/rq/claims')return json(req,res,200,{ok:true,provider:rqRead.descriptor(),claims:rqRead.claims()});
  if(req.method==='GET'&&p==='/v1/rq/relations')return json(req,res,200,{ok:true,provider:rqRead.descriptor(),relations:rqRead.relations()});
  if(req.method==='GET'&&p==='/v1/rq/search'){const q=String(url.searchParams.get('q')||'').trim().toLocaleLowerCase('en-US'),rows=rqRead.sourceRevisions(),trace=rows.filter(row=>!q||JSON.stringify(row).toLocaleLowerCase('en-US').includes(q)).map(row=>({sourceRevision:row,excluded:row.excluded===true,included:row.excluded!==true,reason:row.excluded===true?'EXCLUDED_SOURCE_TRACEABLE':'IN_SCOPE_SOURCE'}));return json(req,res,200,{ok:true,status:'PROVIDER_SEARCH',epistemicState:trace.some(row=>row.included)?'AVAILABLE':'EMPTY',query:q,provider:rqRead.descriptor(),items:trace.filter(row=>row.included).map(row=>row.sourceRevision),excluded:trace.filter(row=>row.excluded),trace});}
  if(req.method==='POST'&&p==='/v1/platform/detach-context'){
    const b=await body(req);
    if(typeof b.kind!=='string'||!b.kind||!b.payload||typeof b.payload!=='object')return json(req,res,400,{ok:false,code:'DETACH_CONTEXT_CORRUPT'});
    const token=randomUUID(),createdAt=Date.now(),expiresAt=createdAt+DETACH_CONTEXT_TTL_MS;
    if(b.kind==='NATIVE_DEVICE_VIEW'){
      validateDetachedNativeView(b.payload);
      for(const [id,row] of detachedNativeViews)if(row.expiresAt<createdAt)detachedNativeViews.delete(id);
      detachedNativeViews.set(token,{payload:b.payload,expiresAt,claimed:false,observation:null});
    }
    detachContexts.set(token,{token,kind:b.kind,payload:b.payload,createdAt,expiresAt});
    return json(req,res,200,{ok:true,token,ephemeral:true,canonicalPersistence:false,expiresAt});
  }
  if(req.method==='GET'&&p.startsWith('/v1/platform/detach-context/')){
    const token=decodeURIComponent(p.slice('/v1/platform/detach-context/'.length)),entry=detachContexts.get(token);
    if(!entry)return json(req,res,404,{ok:false,code:'DETACH_CONTEXT_NOT_FOUND'});
    detachContexts.delete(token);
    if(entry.expiresAt<Date.now())return json(req,res,410,{ok:false,code:'DETACH_CONTEXT_EXPIRED'});
    const native=detachedNativeViews.get(token);
    if(native)native.claimed=true;
    return json(req,res,200,{ok:true,...entry,ephemeral:true,consumed:true,canonicalPersistence:false});
  }
  if(p.startsWith('/v1/platform/native-device-view/')){
    const token=decodeURIComponent(p.slice('/v1/platform/native-device-view/'.length));
    const entry=detachedNativeViews.get(token);
    if(!entry||entry.expiresAt<Date.now())return json(req,res,404,{ok:false,code:'NATIVE_VIEW_CONTEXT_UNAVAILABLE'});
    if(req.method==='GET')return json(req,res,200,{ok:true,claimed:entry.claimed,observation:entry.observation});
    if(req.method==='POST'){
      const {presentationId}=await body(req);
      if(!entry.claimed||presentationId!==entry.payload.presentationId)return json(req,res,409,{ok:false,code:'NATIVE_VIEW_DESTINATION_IDENTITY_MISMATCH'});
      entry.observation=validateDetachedNativeView(entry.payload);
      return json(req,res,200,{ok:true,observation:entry.observation});
    }
  }

if(req.method==='GET'&&p==='/v1/platform/describe'){const result=await platformSidecar.describe();return json(req,res,result.ok===false?503:200,{...result,availability:result.ok===false?'UNAVAILABLE':'AVAILABLE'})}
if(req.method==='GET'&&p==='/v1/platform/input-direction'){const result=await platformSidecar.inputDirection();return json(req,res,result.ok===false?503:200,result)}
if(req.method==='POST'&&p==='/v1/platform/clipboard-no-source-url'){const b=await body(req);if(typeof b.witness!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b.witness))return json(req,res,422,{ok:false,code:'CLIPBOARD_WITNESS_INVALID'});const result=await platformSidecar.normalizeClipboardSource(b.witness);return json(req,res,result.ok===false?503:200,result)}
if(req.method==='POST'&&p==='/v1/platform/terminal-clipboard'){const b=await body(req);if(typeof b.plain!=='string'||typeof b.html!=='string'||b.plain.length>524288||b.html.length>1048576)return json(req,res,422,{ok:false,code:'TERMINAL_CLIPBOARD_PAYLOAD_INVALID'});const result=await platformSidecar.terminalClipboard(b.plain,b.html);return json(req,res,result.ok===false?503:200,result)}
if(req.method==='POST'&&p==='/v1/platform/window/open'){const b=await body(req);const result=await platformSidecar.openDetached(b.presentationId,b.url);return json(req,res,result.ok===false?503:200,result)}
if(req.method==='POST'&&p==='/v1/platform/window/focus'){const b=await body(req),result=await platformSidecar.focus(b.presentationId);return json(req,res,result.ok===false?503:200,result)}
if(req.method==='POST'&&p==='/v1/platform/window/close'){const b=await body(req),result=await platformSidecar.close(b.presentationId);return json(req,res,result.ok===false?503:200,result)}
if(req.method==='POST'&&p==='/v1/platform/window/bounds'){const b=await body(req),result=await platformSidecar.bounds(b.presentationId);return json(req,res,result.ok===false?503:200,result)}
if(req.method==='POST'&&p==='/v1/platform/window/topmost'){const b=await body(req),result=await platformSidecar.topmost(b.presentationId,b.requested===true);return json(req,res,result.ok===false?503:200,result)}
if(req.method==='POST'&&p==='/v1/terminal/open'){const b=await body(req);try{const session=terminalManager.open(b);return json(req,res,200,{ok:true,session})}catch(error){return json(req,res,503,{ok:false,code:String(error?.message||error)})}}
if(req.method==='GET'&&p.startsWith('/v1/terminal/session/')){const id=decodeURIComponent(p.slice('/v1/terminal/session/'.length)),cursor=Number(url.searchParams.get('cursor')||0),session=terminalManager.session(id);if(!session)return json(req,res,404,{ok:false,code:'TERMINAL_SESSION_NOT_FOUND'});authorizeContainerSessionRequest(req,id);return json(req,res,200,{ok:true,session,...terminalManager.output(id,cursor)})}
if(req.method==='POST'&&p==='/v1/terminal/input'){const b=await body(req);try{authorizeContainerSessionRequest(req,b.sessionId);const data=Buffer.from(String(b.dataBase64||''),'base64');return json(req,res,200,{ok:true,...await terminalManager.write(b.sessionId,data,{operationId:b.operationId??null})})}catch(error){return json(req,res,422,{ok:false,code:String(error?.message||error)})}}
if(req.method==='POST'&&p==='/v1/terminal/resize'){const b=await body(req);try{authorizeContainerSessionRequest(req,b.sessionId);return json(req,res,200,{ok:true,...await terminalManager.resize(b.sessionId,b.cols,b.rows)})}catch(error){return json(req,res,422,{ok:false,code:String(error?.message||error)})}}
if(req.method==='POST'&&p==='/v1/terminal/close'){const b=await body(req);try{authorizeContainerSessionRequest(req,b.sessionId);if(terminalManager.sessions.get(b.sessionId)?.deviceBinding)throw Error('DEVICE_LIFECYCLE_COMMAND_REQUIRED');return json(req,res,200,{ok:true,...await terminalManager.close(b.sessionId)})}catch(error){return json(req,res,422,{ok:false,code:String(error?.message||error)})}}
if(req.method==='POST'&&p==='/v1/terminal/restart'){const b=await body(req);try{authorizeContainerSessionRequest(req,b.sessionId);const session=await terminalManager.restart(b.sessionId);return json(req,res,200,{ok:true,session})}catch(error){return json(req,res,422,{ok:false,code:String(error?.message||error)})}}


  if(req.method==='POST'&&p==='/v1/backup/package'){const b=await body(req),result=await backupRestore.createPackage({label:b.label,correlationId:b.correlationId});return json(req,res,result.ok?200:422,result)}
  if(req.method==='POST'&&p==='/v1/backup/preview'){const b=await body(req),result=backupRestore.previewPackage(b.packageId);return json(req,res,result.ok?200:422,result)}
  if(req.method==='POST'&&p==='/v1/backup/drill'){const b=await body(req),result=backupRestore.drill({packageId:b.packageId,stageId:b.stageId,correlationId:b.correlationId});return json(req,res,result.ok?200:422,result)}
  if(req.method==='GET'&&p.startsWith('/v1/backup/drill/')){const id=decodeURIComponent(p.slice('/v1/backup/drill/'.length)),result=backupRestore.readDrill(id);return result?json(req,res,200,{ok:true,...result}):json(req,res,404,{ok:false,code:'DRILL_NOT_FOUND'})}
  if(req.method==='GET'&&p==='/v1/backup/attempts')return json(req,res,200,backupRestore.attemptJournalSnapshot({operation:url.searchParams.get('operation')||null,packageId:url.searchParams.get('packageId')||null}));
  if(req.method==='GET'&&p.startsWith('/v1/backup/attempt/')){const id=decodeURIComponent(p.slice('/v1/backup/attempt/'.length)),attempt=backupRestore.readAttempt(id);return attempt?json(req,res,200,{ok:true,attempt}):json(req,res,404,{ok:false,code:'BACKUP_ATTEMPT_NOT_FOUND'})}
  if(req.method==='POST'&&p==='/v1/backup/activation-request'){const b=await body(req),result=backupRestore.requestActivation({drillId:b.drillId,packageId:b.packageId,reason:b.reason,correlationId:b.correlationId});return json(req,res,result.ok?200:422,result)}
  if(req.method==='POST'&&p==='/v1/audit/events'){const b=await body(req),result=audit.append(b);return json(req,res,result.ok?201:422,result)}
  if(req.method==='GET'&&p==='/v1/audit/events'){const result=audit.search({actor:url.searchParams.get('actor')||undefined,action:url.searchParams.get('action')||undefined,target:url.searchParams.get('target')||undefined,outcome:url.searchParams.get('outcome')||undefined,correlationId:url.searchParams.get('correlationId')||undefined,from:url.searchParams.get('from')||undefined,to:url.searchParams.get('to')||undefined,limit:url.searchParams.get('limit')||undefined,cursor:url.searchParams.get('cursor')||undefined});return json(req,res,result.ok?200:422,result)}
  if(req.method==='GET'&&p==='/v1/audit/verify')return json(req,res,200,audit.verify());
  if(req.method==='GET'&&p==='/v1/audit/annotations'){const result=audit.searchAnnotations({limit:url.searchParams.get('limit')||200,cursor:url.searchParams.get('cursor')||null});return json(req,res,result.ok?200:422,result)}
  if(req.method==='POST'&&p==='/v1/audit/annotations'){const b=await body(req);if(b.expectedRevision!==undefined&&b.expectedRevision!==null&&(!Number.isSafeInteger(b.expectedRevision)||b.expectedRevision<0))return json(req,res,422,{ok:false,code:'AUDIT_EXPECTED_REVISION_INVALID'});const result=audit.annotate({eventId:b.eventId,actor:b.actor,note:b.note,expectedRevision:b.expectedRevision??null});return json(req,res,result.ok?201:result.code==='AUDIT_ANNOTATION_REVISION_CONFLICT'?409:422,result)}
  {const match=p.match(/^\/v1\/audit\/events\/([^/]+)\/annotations$/);if(req.method==='GET'&&match){const eventId=decodeURIComponent(match[1]);return json(req,res,200,{ok:true,eventId,annotations:audit.listAnnotations(eventId)})}}
  if(req.method==='POST'&&p==='/v1/health/refresh'){const result=await health.refresh();return json(req,res,result.ok?200:422,result)}
  if(req.method==='GET'&&p==='/v1/health/observations')return json(req,res,200,health.observations());
  if(req.method==='POST'&&p==='/v1/health/diagnostic'){const b=await body(req),result=await health.runDiagnostic({requestedBy:b.requestedBy||'health-surface'});return json(req,res,result.ok?200:422,result)}
  if(req.method==='POST'&&p==='/v1/processing/intents'){const result=processing.admitUserIntent(await body(req));return json(req,res,result.ok?200:422,result)}
  if(req.method==='GET'&&p==='/v1/processing/intents/current'){const result=processing.readUserIntent();return json(req,res,result.ok?200:422,result)}
  if(req.method==='GET'&&p.startsWith('/v1/processing/intents/')){const result=processing.readUserIntent(decodeURIComponent(p.slice('/v1/processing/intents/'.length)));return json(req,res,result.ok?200:422,result)}
  if(req.method==='POST'&&p==='/v1/processing/jobs'){const b=await body(req),result=processing.createJob({requestId:b.requestId,correlationId:b.correlationId,input:b.input,taskKind:b.taskKind||'SHA256_JSON',userIntentId:b.userIntentId});return json(req,res,result.ok?200:422,result)}
  if(req.method==='GET'&&p==='/v1/processing/jobs')return json(req,res,200,processing.catalogSnapshot());
  if(req.method==='GET'&&p.startsWith('/v1/processing/jobs/')){const id=decodeURIComponent(p.slice('/v1/processing/jobs/'.length)),job=processing.readJob(id);return job?json(req,res,200,{ok:true,job}):json(req,res,404,{ok:false,code:'JOB_NOT_FOUND'})}
  if(req.method==='POST'&&p==='/v1/processing/worker/run-once'){const b=await body(req),result=await processing.runOnce({workerId:b.workerId||'local-processing-worker',leaseMs:b.leaseMs});return json(req,res,result.ok?200:result.code==='TASK_KIND_NOT_SUPPORTED'?422:500,result)}
  {const match=p.match(/^\/v1\/processing\/jobs\/([^/]+)\/(retry|cancel-request|validation-handoff)$/);if(req.method==='POST'&&match){const id=decodeURIComponent(match[1]),action=match[2],b=await body(req);const result=action==='retry'?processing.retry(id,{idempotencyKey:b.idempotencyKey}):action==='cancel-request'?processing.requestCancel(id,{requestId:b.requestId}):processing.requestValidationHandoff(id,{consumerId:b.consumerId||'processing-safety-validator'});return json(req,res,result.ok?200:422,result)}}
  if(req.method==='POST'&&p==='/v1/processing/validation-ack'){const b=await body(req),result=processing.acknowledgeValidation({handoffId:b.handoffId,consumerId:b.consumerId||'processing-safety-validator'});return json(req,res,result.ok?200:422,result)}
  if(req.method==='GET'&&p==='/v1/today/projection')return json(req,res,200,readLocalTodayProjection(provider,workingStates));
  if(req.method==='GET'&&p==='/v1/persistence/health'){const runtime=observeSqliteRuntime();return json(req,res,runtime.ok?200:503,{...runtime,node:process.version,host:HOST,semanticOwner:'StructuredTransactionHistoryRecoveryOwner'});}
  if(p.startsWith('/v1/canonical-relations/')){const action=p.slice('/v1/canonical-relations/'.length);try{if(req.method==='GET'&&action==='projection')return json(req,res,200,{ok:true,objects:canonicalRelations.objects(),relations:canonicalRelations.catalog().filter(r=>!r.deleted)});if(req.method==='GET'&&action==='read')return json(req,res,200,{ok:true,relation:canonicalRelations.read(url.searchParams.get('relationId'))});if(req.method==='GET'&&action==='operation')return json(req,res,200,{ok:true,operation:canonicalRelations.operation(url.searchParams.get('operationId'))});if(req.method==='POST'&&action==='commit'){const r=canonicalRelations.commit(await body(req));return json(req,res,r.ok?200:422,r);}}catch(e){return json(req,res,422,{ok:false,code:e.code||e.message});}}
  if(p.startsWith('/v1/mastery/')){const action=p.slice('/v1/mastery/'.length);try{if(req.method==='GET'&&action==='catalog')return json(req,res,200,mastery.catalog());if(req.method==='POST'&&action==='policy')return json(req,res,200,mastery.definePolicy(await body(req)));if(req.method==='POST'&&action==='evaluate')return json(req,res,200,mastery.evaluate(await body(req)));return json(req,res,404,{ok:false,code:'MASTERY_ACTION_UNKNOWN'});}catch(error){return json(req,res,422,{ok:false,code:error.code||error.message});}}
  if(p.startsWith('/v1/evidence-owner/')){const action=p.slice('/v1/evidence-owner/'.length);try{if(req.method==='GET'&&action==='owner')return json(req,res,200,{ok:true,owner:evidenceAdmissions.owner(),authorities:formalReviews.authorities()});if(req.method==='GET'&&action==='catalog')return json(req,res,200,{ok:true,evidence:evidenceAdmissions.catalog()});if(req.method==='POST'&&action==='initialize'){const b=await body(req),result=evidenceAdmissions.initializeOwner(b.identity);formalReviews.enrollReviewer({identity:result.owner.identity,permissionProofRef:result.owner.proofRef});return json(req,res,200,{...result,authority:formalReviews.authority(result.owner.identity)});}if(req.method==='POST'&&action==='criterion')return json(req,res,200,evidenceAdmissions.defineCriterion(await body(req)));if(req.method==='POST'&&action==='admit')return json(req,res,200,evidenceAdmissions.admit(await body(req)));if(req.method==='POST'&&action==='withdraw')return json(req,res,200,evidenceAdmissions.withdraw(await body(req)));}catch(e){return json(req,res,422,{ok:false,code:e.code||e.message});}}
  if(p.startsWith('/v1/reviews/')){
    const action=p.slice('/v1/reviews/'.length);
    try {
      if(req.method==='GET'&&action==='catalog')return json(req,res,200,{ok:true,reviews:formalReviews.catalog()});
      if(req.method==='GET'&&action==='read')return json(req,res,200,{ok:true,review:formalReviews.readReview(url.searchParams.get('reviewId'))});
      if(req.method==='GET'&&action==='history')return json(req,res,200,{ok:true,history:formalReviews.readHistory(url.searchParams.get('reviewId'))});
      if(req.method==='GET'&&action==='operation')return json(req,res,200,{ok:true,operation:formalReviews.readOperation(url.searchParams.get('operationId'))});
      if(req.method==='GET'&&action==='authority')return json(req,res,200,{ok:true,authority:formalReviews.authority(url.searchParams.get('identity'))});
      if(req.method==='POST'&&action==='transition'){const receipt=formalReviews.commitReviewTransition(await body(req));return json(req,res,receipt.ok?200:receipt.code?.includes('CONFLICT')?409:422,receipt);}
    }catch(error){return json(req,res,422,{ok:false,code:String(error.code||error.message||error)});}
  }
  if(p.startsWith('/v1/domain-state/')){try{const action=p.slice('/v1/domain-state/'.length);if(req.method==='POST'&&action==='publish')return json(req,res,200,workingStates.publish(await body(req)));if(req.method==='GET'&&action==='published')return json(req,res,200,workingStates.readPublished(Object.fromEntries(url.searchParams)));if(req.method==='GET'&&action==='snapshot')return json(req,res,200,workingStates.readWorkingSnapshot(Object.fromEntries(url.searchParams)));if(req.method==='GET'&&action==='operation')return json(req,res,200,workingStates.operation(Object.fromEntries(url.searchParams)));if(req.method==='POST'&&action==='intent')return json(req,res,200,workingStates.intent(await body(req)));if(req.method==='POST'&&action==='intent-from-delta')return json(req,res,200,workingStates.intentFromDelta(await body(req)));if(req.method==='POST'&&action==='intent-from-tree-delta')return json(req,res,200,workingStates.intentFromDelta(await body(req),true));if(req.method==='POST'&&action==='intent-from-committed')return json(req,res,200,workingStates.intentFromCommitted(await body(req)));if(req.method==='POST'&&action==='confirm'){const result=workingStates.confirm(await body(req));return json(req,res,result.ok?200:409,result);}if(req.method==='POST'&&action==='settle')return json(req,res,200,workingStates.settle(await body(req)));if(req.method==='GET'&&action==='read')return json(req,res,200,workingStates.read(Object.fromEntries(url.searchParams)));if(req.method==='GET'&&action==='history')return json(req,res,200,workingStates.history(Object.fromEntries(url.searchParams)));if(req.method==='GET'&&action==='list')return json(req,res,200,workingStates.list(Object.fromEntries(url.searchParams)));if(req.method==='POST'&&action==='save')return json(req,res,200,workingStates.save(await body(req)));}catch(error){return json(req,res,/CONFLICT/.test(error.code)?409:422,{ok:false,persisted:false,code:error.code||error.message});}}
  if(p.startsWith('/v1/results/')){try{const action=p.slice('/v1/results/'.length);if(req.method==='GET'&&action==='catalog')return json(req,res,200,sealedResults.catalog());if(req.method==='GET'&&action==='read')return json(req,res,200,sealedResults.read(Object.fromEntries(url.searchParams)));if(req.method==='POST'&&action==='admit')return json(req,res,200,sealedResults.admit(await body(req)));if(req.method==='GET'&&action==='operation')return json(req,res,200,sealedResults.operation(Object.fromEntries(url.searchParams)));if(req.method==='POST'&&action==='aar')return json(req,res,200,sealedResults.saveAar(await body(req)));}catch(error){return json(req,res,/CONFLICT/.test(error.code)?409:422,{ok:false,persisted:false,code:error.code||error.message});}}
  if(p.startsWith('/v1/structure/')){
    try{
      if(req.method==='GET'&&p==='/v1/structure/read')return json(req,res,200,structures.read(url.searchParams.get('surface')));
      if(req.method==='GET'&&p==='/v1/structure/transfer-plan')return json(req,res,200,structures.transferPlan(Object.fromEntries(url.searchParams)));
      if(req.method==='GET'&&p==='/v1/structure/note-index')return json(req,res,200,notes.structureIndex(Object.fromEntries(url.searchParams)));
      if(req.method==='POST'&&p==='/v1/structure/mutate')return json(req,res,200,structures.mutate(await body(req)));
    }catch(error){return json(req,res,/CONFLICT/.test(error.code)?409:422,{ok:false,persisted:false,code:error.code||error.message});}
  }
  if(p.startsWith('/v1/notes/')){
    try {
    const action=p.slice('/v1/notes/'.length);
    if(req.method==='GET'&&action==='query')return json(req,res,200,notes.query(Object.fromEntries(url.searchParams)));
    if(req.method==='GET'&&action==='context-links')return json(req,res,200,notes.contextLinks(Object.fromEntries(url.searchParams)));
    if(req.method==='GET'&&action==='organization')return json(req,res,200,notes.organization());
    if(req.method==='GET'&&action==='read'){const exact=notes.exact(url.searchParams.get('noteId'));return json(req,res,200,{ok:true,...exact,workingDraft:structuredSnapshotWire(exact.workingDraft,url)});}
    if(req.method==='GET'&&action==='details')return json(req,res,200,notes.details(url.searchParams.get('noteId')));
    const actions={'context-link':'contextLink','restore-organization':'restoreOrganization',create:'create',bulk:'bulk',collection:'collection','delete-collection':'deleteCollection',tag:'tag','delete-smartView':'deleteSmartView',smartView:'smartView',relation:'relation',rebind:'rebind','merge-plan':'mergePlan',merge:'merge',duplicate:'duplicate','restore-merge':'restoreMerge','delete-permanently':'deletePermanently'};
    if(req.method==='POST'&&actions[action]){const b=await body(req);try{return json(req,res,200,notes[actions[action]](b))}catch(error){return json(req,res,/CONFLICT/.test(error.code)?409:422,{ok:false,persisted:false,code:error.code||error.message});}}
    } catch(error) {return json(req,res,/NOT_FOUND/.test(error.code)?404:/CONFLICT/.test(error.code)?409:422,{ok:false,persisted:false,code:error.code||error.message});}
  }
  if(req.method==='GET'&&p==='/v1/persistence/documents')return json(req,res,200,{ok:true,documents:provider.listDocuments(),integrity:{scope:'CATALOG_POINTERS_ONLY',fullAuditEndpoint:'/v1/persistence/integrity'}});
  if(req.method==='GET'&&p==='/v1/persistence/document-choices'){
    assertLocalProductClient(req);
    const params=url.searchParams;
    return json(req,res,200,provider.documentChoices({kind:params.get('kind'),query:params.get('q')??'',exclude:params.get('exclude')??'',limit:params.get('limit')??30}));
  }
  if(req.method==='GET'&&p==='/v1/persistence/integrity')return json(req,res,200,{ok:true,...provider.logicalIntegrityReport()});
  if(req.method==='GET'&&p==='/v1/persistence/search')return json(req,res,200,provider.searchCommittedPage(url.searchParams.get('q'),{limit:url.searchParams.get('limit'),offset:url.searchParams.get('offset'),epoch:url.searchParams.get('epoch'),includeSnippets:url.searchParams.get('includeSnippets')!=='false'}));
  if(req.method==='GET'&&p==='/v1/persistence/draft'){const documentId=url.searchParams.get('documentId');if(url.searchParams.get('metadataOnly')==='true')return json(req,res,200,{ok:true,draft:provider.readDraftMetadata(documentId),metadataOnly:true});return json(req,res,200,{ok:true,draft:structuredSnapshotWire(provider.readDraft(documentId),url)});}
  if(req.method==='GET'&&p==='/v1/backup/packages')return json(req,res,200,backupRestore.catalogSnapshot());
  if(req.method==='POST'&&p==='/v1/persistence/bootstrap'){const b=await body(req);if(!b.document?.id)return json(req,res,422,{ok:false,code:'DOCUMENT_REQUIRED'});try{return json(req,res,200,provider.bootstrap(b.document,{domainKind:b.domainKind,surface:b.surface,provenance:b.provenance||b.document?.provenance||{},sourceKind:b.sourceKind||b.domainKind}))}catch(error){return json(req,res,error?.code==='DOCUMENT_REVISION_INTEGRITY_FAILURE'?409:422,{ok:false,code:error?.code||error?.message})}}
  if(req.method==='GET'&&p.startsWith('/v1/persistence/revisions/')){const id=decodeURIComponent(p.slice('/v1/persistence/revisions/'.length));try{const found=provider.listRevisions(id,{metadataOnly:url.searchParams.get('metadataOnly')==='true'});return found?json(req,res,200,{ok:true,...found}):json(req,res,404,{ok:false,code:'DOCUMENT_NOT_FOUND'})}catch(error){return json(req,res,error?.code==='DOCUMENT_REVISION_INTEGRITY_FAILURE'?409:422,{ok:false,code:error?.code||error?.message})}}
  if(req.method==='GET'&&p==='/v1/persistence/revision'){const documentId=url.searchParams.get('documentId'),revisionId=url.searchParams.get('revisionId');if(!documentId||!revisionId||/^(latest|current|active|head)$/i.test(revisionId.trim()))return json(req,res,400,{ok:false,code:'EXACT_REVISION_ID_REQUIRED'});const found=provider.readExactRevision(documentId,revisionId);return found?json(req,res,200,{ok:true,...found}):json(req,res,404,{ok:false,code:'REVISION_NOT_FOUND'})}
  if(req.method==='GET'&&p.startsWith('/v1/persistence/document/')){const id=decodeURIComponent(p.slice('/v1/persistence/document/'.length));try{const found=provider.readCommitted(id,{metadataOnly:url.searchParams.get('metadataOnly')==='true'});return found?json(req,res,200,{ok:true,...found}):json(req,res,404,{ok:false,code:'DOCUMENT_NOT_FOUND'})}catch(error){return json(req,res,error?.code==='DOCUMENT_REVISION_INTEGRITY_FAILURE'?409:422,{ok:false,code:error?.code||error?.message})}}
  if(req.method==='GET'&&p==='/v1/persistence/reference-target'){const found=provider.resolveStructuredReferenceTarget({documentId:url.searchParams.get('documentId'),surface:url.searchParams.get('surface'),blockId:url.searchParams.get('blockId')});return json(req,res,found.ok?200:404,found);}
  if(req.method==='GET'&&p==='/v1/persistence/transfer-custody'){const id=url.searchParams.get('documentId');return id&&provider.currentRevision(id)?json(req,res,200,{ok:true,documentId:id,lockedIds:provider.lockedTransferIdentities(id),coordinatedHistory:provider.readCrossMoveHistory(id)}):json(req,res,404,{ok:false,code:'DOCUMENT_NOT_FOUND'});}
  if(req.method==='POST'&&p==='/v1/persistence/cross-document-history'){
    const input=await body(req),result=provider.travelCrossMoveHistory(input);
    if(result.ok){
      for(const side of [result.source,result.target])notes.reconcileDocument(side.documentId,{saveReceipt:{...side,ok:true,committed:true,persisted:true,committedRevision:side.revisionId}});
    }
    return json(req,res,result.ok?200:/STALE|CONFLICT|DIRTY/.test(result.code)?409:422,result);
  }
  if(req.method==='POST'&&p==='/v1/persistence/cross-document-move'){
    const input=await body(req),result=provider.transferCommittedCut(input);
    if(input.settledCopyOnly===true)return json(req,res,result.ok?200:422,result);
    if(result.ok){
      result.notesProjection=notes.reconcileDocument(result.documentId,{saveReceipt:result});
      Object.assign(result,await provider.confirmCurrentSavedRevisionForHttp(result.documentId,result.requestId,result));
    }
    return json(req,res,result.ok?200:/STALE|CONFLICT/.test(result.code)?409:422,result);
  }
  if(req.method==='GET'&&p==='/v1/persistence/save-operation')return json(req,res,200,{ok:true,operation:provider.readSaveOperation(url.searchParams.get('documentId'),url.searchParams.get('requestId'),{metadataOnly:url.searchParams.get('metadataOnly')==='true'})});
  if(req.method==='POST'&&['/v1/persistence/save','/v1/persistence/save-patch','/v1/persistence/save-edit'].includes(p)){
    const b=await body(req);
    if(b.operation!=='EXPLICIT_SAVE')return json(req,res,422,{ok:false,code:'EXPLICIT_SAVE_OPERATION_REQUIRED'});
    const context={...b.context,requestId:b.requestId};
    const writeStarted=performance.now();
    const result=await (p.endsWith('save-patch')||p.endsWith('save-edit')?provider.saveStructuredContentPatchForHttp(b.patch,context):provider.saveStructuredDocumentForHttp(b.document,context));
    const writeMs=performance.now()-writeStarted;
    if(result.ok){
      result.persisted=true;
      result.notesProjection=notes.reconcileDocument(result.documentId,{saveReceipt:result});
      const readbackStarted=performance.now();
      if(!result.historicalReplay)Object.assign(result,await provider.confirmCurrentSavedRevisionForHttp(result.documentId,b.requestId,result));
      result.providerTimingMs={write:writeMs,projection:readbackStarted-writeStarted-writeMs,readback:performance.now()-readbackStarted};
    }
    return json(req,res,result.ok?200:(/CONFLICT|STALE/.test(result.code)?409:422),result);
  }
  if(req.method==='POST'&&['/v1/persistence/autosave','/v1/persistence/autosave-patch','/v1/persistence/autosave-edit'].includes(p)){
    const b=await body(req),ctx=b.context;
    if(b.operation!=='AUTOSAVE_DRAFT_ONLY')return json(req,res,422,{ok:false,code:'AUTOSAVE_OPERATION_REQUIRED'});
    const compact=p.endsWith('-patch')||p.endsWith('-edit');
    if(compact&&!b.checkpoint)return json(req,res,422,{ok:false,code:'STRUCTURED_CHECKPOINT_INPUT_INVALID'});
    const result=provider.autosaveWorkingDraft({document:b.document,checkpoint:compact?b.checkpoint:undefined,
      documentId:compact?ctx?.documentId:b.document?.id,baseRevisionId:ctx?.baseRevisionId,workingRevision:ctx?.workingRevision,dirty:ctx?.dirty!==false});
    if(result.ok){
      result.persisted=true;
      if(compact)result.transport=b.checkpoint.kind==='tree-edit'?'STRUCTURED_TREE_EDIT_V2':b.checkpoint.kind==='block-patch'?'STRUCTURED_BLOCK_PATCH_V1':'STRUCTURED_EXACT_BASE_V1';
      result.notesProjection=notes.reconcileDocument(result.documentId);
    }
    return json(req,res,result.ok?200:422,result);
  }
  if(req.method==='POST'&&['/v1/persistence/recovery','/v1/persistence/recovery-patch','/v1/persistence/recovery-edit'].includes(p)){
    const b=await body(req),ctx=b.context;
    if(b.operation!=='RECOVERY_POINT_ONLY')return json(req,res,422,{ok:false,code:'RECOVERY_OPERATION_REQUIRED'});
    const source=p.endsWith('-patch')||p.endsWith('-edit')?provider.readStructuredCheckpoint(b.checkpoint,ctx):{ok:true,document:b.document};
    if(!source.ok)return json(req,res,422,source);
    const result=provider.captureRecovery({recoveryId:ctx?.recoveryId,document:source.document,baseRevisionId:ctx?.baseRevisionId,workingRevision:ctx?.workingRevision,reason:ctx?.reason});
    if(result.ok&&source.transport)result.transport=source.transport;
    return json(req,res,200,result);
  }
  if(req.method==='GET'&&p.startsWith('/v1/persistence/recovery-point/')){const id=decodeURIComponent(p.slice('/v1/persistence/recovery-point/'.length)),found=provider.readRecovery(id);return found?json(req,res,200,{ok:true,...structuredSnapshotWire(found,url)}):json(req,res,404,{ok:false,code:'RECOVERY_NOT_FOUND'})}
  if(req.method==='GET'&&p.startsWith('/v1/persistence/recovery/')){const id=decodeURIComponent(p.slice('/v1/persistence/recovery/'.length));return json(req,res,200,{ok:true,documentId:id,recovery:provider.listRecovery(id)})}
  if(req.method==='POST'&&p==='/v1/backup/stage'){const b=await body(req);if(!b.packageId)return json(req,res,422,{ok:false,code:'PACKAGE_ID_REQUIRED'});const result=backupRestore.stage({packageId:b.packageId,correlationId:b.correlationId});return json(req,res,result.ok?200:422,result)}
  if(req.method==='POST'&&p==='/v1/export/stage'){const b=await body(req),payload=canonicalJson({schema:'CEP_PSC_EXPORT_STAGE_V1',canonicalPublication:false,stagedOnly:true,provenance:b.provenance||null,payload:b.payload??null}),digest=sha256(payload),fileName=`${safeLabel(b.label)}-${digest.slice(0,12)}.json`;writeFileSync(join(STAGING,fileName),payload,'utf8');return json(req,res,200,{ok:true,fileName,artifactText:payload,sha256:digest,targetRootBounded:true,stagedOnly:true,canonicalPublication:false})}
  if(req.method==='POST'&&p==='/v1/import/validate'){const b=await body(req),payload=canonicalJson(b.payload??null),computed=sha256(payload),claimed=String(b.sourceSha256||''),identity=String(b.sourceIdentity||''),valid=/^[a-f0-9]{64}$/i.test(claimed)&&claimed===computed&&!!identity&&!/^\d+$/.test(identity),importId=String(b.importId||randomUUID()),result=provider.stageImport({importId,sourceIdentity:identity||'invalid',sourceSha256:claimed||'0'.repeat(64),targetKind:String(b.targetKind||'structured'),payload:b.payload,valid});return json(req,res,result.ok?200:/CONFLICT/.test(result.code)?409:422,{...result,computedSha256:computed,reason:valid?null:'IMPORT_VALIDATION_FAILED'})}
  return json(req,res,404,{ok:false,code:'NOT_FOUND'});
}catch(error){return json(req,res,error?.status||500,{ok:false,code:error?.code||'LOCAL_RUNTIME_ERROR',message:String(error?.message||error)})}};
export {provider,notes,workingStates,sealedResults,releaseCandidates,audit,backupRestore,processing,health};
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
const server=http.createServer(serverHandler);
server.listen(PORT,HOST,()=>{const address=server.address(),port=typeof address==='object'&&address?address.port:PORT;console.log(JSON.stringify({ok:true,host:HOST,port,baseUrl:`http://${HOST}:${port}`,node:process.version,driverId:'node:sqlite',databasePath:DB,stagingRoot:STAGING,startupTiming:{...provider.startupTiming,runtimeInitializationAndListenMs:performance.now()-providerReady,totalMs:performance.now()-providerStarted}}))});
let closing=false;
const requestShutdown=(restart=false)=>{
 if(closing)return;
 closing=true;
 nativeAppliances.beginShutdown();
 server.close(async()=>{
  let failed=false;
  try{platformSidecar.stop();}catch(error){failed=true;console.error('CEP_SIDECAR_SHUTDOWN_FAILED',error);}
  try{await nativeAppliances.shutdown({restart});}catch(error){failed=true;console.error('CEP_APPLIANCE_SHUTDOWN_FAILED',error);}
  try{await terminalManager.shutdown();}catch(error){failed=true;console.error('CEP_TERMINAL_SHUTDOWN_FAILED',error);}
  try{provider.close();}catch(error){failed=true;console.error('CEP_SHUTDOWN_FAILED',error);}
  process.exitCode=failed?1:0;
  // Both resources receive an independent close attempt; never mask failure.
 });
};
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>requestShutdown());
if(process.platform==='win32')process.on('SIGBREAK',()=>requestShutdown(true));

}
