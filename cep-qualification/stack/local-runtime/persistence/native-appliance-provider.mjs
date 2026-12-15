import {createHash, randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, statfs, unlink, writeFile} from 'node:fs/promises';
import {dirname, extname, isAbsolute, join, resolve} from 'node:path';
import {isIP} from 'node:net';
import {freemem} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {EthernetFabric} from '../appliances/ethernet-fabric.mjs';
import {selectedLocalPath} from '../appliances/local-path-custody.mjs';
import {bindRelocatedExternalAsset, inspectImport, inspectQemuOverlay, readAssetLocation, resolveVariantMedia, selectGns3Device, stageImport, stageIndependentQemuCopy} from '../appliances/catalog-import.mjs';
import {engineStatus,ovmfFirmware,runTool,tool} from '../appliances/engine-tools.mjs';
import {dynamipsStartupPath,frameOf,startEngine,recoverQemuEngine} from '../appliances/native-engine.mjs';
import {openDockerFabric,retireDockerFabric} from '../appliances/docker-fabric.mjs';
import {inspectNativeSource,maintainNativeSource,sourceKinds as sourceMaintenanceKinds} from '../appliances/source-maintenance.mjs';
import {diagnoseNativeSourceAccess} from '../appliances/source-access.mjs';
import {portableDiskName,portableLabSchema,portableQemuProfile,readPortableLab,capturePortableFirmware,assertPortableFirmwarePair,stagePortableFirmwareSeed,readManagedFirmwareSeed} from '../appliances/portable-native-lab.mjs';
import {canonicalJson} from './sqlite-persistence-provider.mjs';
import {inspectLocalDockerImage,observeProvisionedDockerTarget,prepareNativeDockerLaunch,dispatchNativeDockerLaunch,observeNativeDockerLaunch,stopLocalDockerTarget} from '../terminal/docker-terminal-target.mjs';

const digest = value => createHash('sha256').update(canonicalJson(value)).digest('hex');
const now = () => new Date().toISOString();
const parse = text => text == null ? null : JSON.parse(text);
const error = (code, status = 422) => Object.assign(Error(code), {code,status});
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/.test(value);
const validName = value => typeof value === 'string' && Boolean(value.trim()) && value.length <= 180 && !/[\u0000-\u001f]/.test(value);
async function artifactDigest(path) {
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(path))hash.update(chunk);
  return hash.digest('hex');
}
const actionSet = new Set(['import','vpcs-profile','docker-profile','create','start','stop','pause','resume','restart','reconcile',
  'connect','disconnect','capture-start','capture-stop','capture-cancel','snapshot','restore-snapshot','clone-disk','clone-snapshot','export-disk',
  'export-lab','import-lab','stage-startup-config','run-lifecycle','shutdown','inspect-disks','relink-external-asset',...sourceMaintenanceKinds]);
const journalKinds=new Set(['shutdown','restore-snapshot',...sourceMaintenanceKinds]);
const retryableImportFailures = new Set(['APPLIANCE_STORAGE_CAPACITY_INSUFFICIENT',
  'APPLIANCE_SOURCE_NOT_AVAILABLE_READ_ONLY','APPLIANCE_SOURCE_LOCK_OWNERSHIP_UNRESOLVED']);
const qcodes = new Set([
  'esc','1','2','3','4','5','6','7','8','9','0','minus','equal','backspace','tab',
  ...'abcdefghijklmnopqrstuvwxyz','bracket_left','bracket_right','backslash','ret','caps_lock','semicolon',
  'apostrophe','grave','comma','dot','slash','spc','shift','shift_r','ctrl','ctrl_r','alt','alt_r','meta_l','meta_r',
  ...Array.from({length:12}, (_,i) => 'f' + (i + 1)), 'insert','delete','home','end','pgup','pgdn','up','down','left','right',
]);

export class NativeApplianceProvider {
  active = new Map();
  pendingMemoryBytes = 0;
  operations = new Map();
  lifecycle = new Map();
  fabric = new EthernetFabric();
  importQueue = Promise.resolve();
  originalSourceJobs = new Map();
  rootKey = null;
  stopping = false;

  constructor(provider, terminal, {root, assertRun,readRun}) {
    this.connection = provider.connection;
    this.terminal = terminal;
    this.configuredRoot = root;
    this.assertRun = assertRun;
    this.readRun = readRun;
    this.terminal.on('exit', event => this.terminalExited(event));
    for (const row of this.connection.prepare('SELECT id FROM native_appliance_links ORDER BY id').all()) this.projectLink(row.id);
  }

  storage() {
    this.rootKey ??= this.openStorage().catch(error => { this.rootKey = null; throw error; });
    return this.rootKey;
  }

  async openStorage() {
    if (!this.configuredRoot || !isAbsolute(this.configuredRoot)) throw error('APPLIANCE_STORAGE_NOT_CONFIGURED');
    const root = await selectedLocalPath(this.configuredRoot,'APPLIANCE_STORAGE_PATH_CHANGED');
    const marker = join(root,'.cep-appliance-storage');
    try { await writeFile(marker, randomUUID() + '\n', {flag:'wx'}); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    if(!(await lstat(marker)).isFile()||await realpath(marker)!==marker)throw error('APPLIANCE_STORAGE_MARKER_INVALID');
    const id = (await readFile(marker,'utf8')).trim();
    if (!/^[a-f0-9-]{36}$/.test(id)) throw error('APPLIANCE_STORAGE_MARKER_INVALID');
    return {root, rootId:id};
  }

  discover() {
    const expires = Date.now() + 15000;
    if (!this.engines || Date.now() >= this.engines.expires) this.engines = {expires,result:engineStatus()};
    return this.engines.result;
  }

  profiles() {
    const data = this.connection.prepare('SELECT * FROM native_appliance_profiles ORDER BY source_key,id').all();
    return data.map(row => {
      const specification = parse(row.specification_json);
      const assets = this.assets(row.id);
      return {id:row.id, engine:row.engine, revision:row.revision, specification, assets:assets.map(asset => ({
        id:asset.id, slot:asset.slot, format:asset.format, bytes:asset.byte_length, virtual:asset.virtual_length,
        custody:asset.root_id ? 'MANAGED' : 'EXTERNAL_READ_ONLY',
        ...(asset.root_id?{}:{externalPath:asset.locator}),
      })), availability:specification.limitations?.length ? 'INCOMPATIBLE_CONFIGURATION' :
        !assets.length && row.engine !== 'vpcs' && !specification.dockerImage ? 'MISSING_ASSET' : 'COMPATIBILITY_PROBE_REQUIRED'};
    });
  }

  async profileReadiness(profileIds) {
    if (!Array.isArray(profileIds) || !profileIds.length || profileIds.length > 256 || !profileIds.every(validId)) {
      throw error('APPLIANCE_READINESS_PROFILE_IDS_REQUIRED');
    }
    const selected = [...new Set(profileIds)];
    return Promise.all(selected.map(async profileId => {
      let profile;
      try {
        profile = this.profile(profileId);
        const {engine,specification} = profile;
        if (specification.limitations?.length) throw error(specification.limitations[0]);
        if (engine === 'docker') {
          const image = specification.dockerImage;
          if (!image) throw error('APPLIANCE_DOCKER_IMAGE_REQUIRED');
          const images = await Promise.all([image.imageId,image.relayImageId].filter(Boolean).map(inspectLocalDockerImage));
          if (images.some(item => item.daemonId !== image.daemonId)) throw error('CONTAINER_LOCAL_IMAGE_CHANGED');
        } else {
          const assets = this.assets(profileId);
          if (engine !== 'vpcs' && !assets.length) throw error('APPLIANCE_PROFILE_MEDIA_REQUIRED');
          const engines = await this.discover();
          const required = engine === 'qemu' ? ['qemu','image'] :
            engine === 'dynamips' && specification.platform === '2691' ? ['dynamips','nvram'] : [engine];
          for (const name of required) {
            const found = engines.find(item => item.name === name);
            if (!found?.installed) throw error(found?.reason || 'APPLIANCE_ENGINE_MISSING:' + name);
          }
          if(engine==='qemu'&&specification.firmware==='uefi')await ovmfFirmware();
          const {root,rootId} = await this.storage();
          await Promise.all(assets.map(asset => readAssetLocation(asset,root,rootId)));
          if(specification.portableFirmware)await readManagedFirmwareSeed(root,rootId,specification.portableFirmware);
        }
        return {profileId,revision:profile.revision,status:'READY'};
      } catch (failure) {
        const code = failure.code || failure.message;
        return {profileId,revision:profile?.revision ?? null,status:'UNAVAILABLE',reason:code};
      }
    }));
  }

  assets(id) {
    return this.connection.prepare('SELECT a.*,r.slot FROM native_appliance_profile_assets r JOIN native_appliance_assets a ON a.id=r.asset_id WHERE r.profile_id=? ORDER BY r.slot').all(id);
  }

  profile(id) {
    const row = this.connection.prepare('SELECT * FROM native_appliance_profiles WHERE id=?').get(id);
    if (!row) throw error('APPLIANCE_PROFILE_NOT_FOUND',404);
    return {...row, specification:parse(row.specification_json)};
  }

  instance(id) {
    const row = this.connection.prepare('SELECT * FROM native_appliance_instances WHERE id=?').get(id);
    if (!row) throw error('APPLIANCE_INSTANCE_NOT_FOUND',404);
    return row;
  }

  describe(row) {
    const live = this.active.get(row.id);
    const usable=live&&!this.dockerChannelBroken(live)&&!this.qemuChannelBroken(live);
    const recorded = parse(row.runtime_json);
    const profile = this.profile(row.profile_id);
    const disks=profile.engine==='qemu'&&row.state==='STOPPED'?this.assets(profile.id):[];
    const pendingShutdown=live?.qmp?this.pendingGuestShutdown(row.id,live.binding.epoch):null;
    return {id:row.id, profileId:row.profile_id, runId:row.run_id, definitionId:row.definition_id,
      definitionRevision:row.definition_revision, nodeId:row.node_id, name:row.name, revision:row.revision,
      engine:profile.engine, ports:profile.specification.ports,
      state:row.state !== 'STOPPED' && !usable ? 'UNRECONCILED' : row.state,
      runtime:recorded, capabilities:usable ? {serial:!live.container, container:!!live.container, display:!!live.qmp,
        pause:!!live.qmp, shutdown:!!live.qmp&&row.state==='RUNNING', ...(pendingShutdown?{pendingShutdown}:{}),
        resizeSerial:profile.engine !== 'qemu'} : {start:row.state === 'STOPPED',diskCopy:disks.length===1&&disks[0].format!=='iso',
        diskSetClone:disks.length>1&&disks.length<=8&&disks.every(disk=>disk.format!=='iso'),
        startupConfig:row.state==='STOPPED'&&profile.engine==='dynamips'&&profile.specification.platform==='2691'}};
  }

  devices(runId) {
    if (!validId(runId)) throw error('APPLIANCE_RUN_ID_REQUIRED');
    return this.connection.prepare('SELECT * FROM native_appliance_instances WHERE run_id=? ORDER BY name,id').all(runId)
      .map(row => this.describe(row));
  }

  projectLink(id) {
    const link = this.connection.prepare('SELECT * FROM native_appliance_links WHERE id=?').get(id);
    if (!link) return this.fabric.removeLink(id);
    const endpoints = this.connection.prepare(`SELECT p.*,a.specification_json FROM native_appliance_link_ports p
      JOIN native_appliance_instances i ON i.id=p.instance_id JOIN native_appliance_profiles a ON a.id=i.profile_id
      WHERE p.link_id=? ORDER BY p.instance_id,p.port_id`).all(id).map(row=>{
      const medium=parse(row.specification_json).ports.find(port=>port.id===row.port_id)?.medium??'ethernet';
      return {id:row.instance_id + '/' + row.port_id,vlanMode:row.vlan_mode,vlan:row.vlan,medium};
    });
    this.fabric.setLink({...link,endpoints,medium:endpoints[0]?.medium});
  }

  links(runId) {
    if (!validId(runId)) throw error('APPLIANCE_RUN_ID_REQUIRED');
    return this.connection.prepare('SELECT * FROM native_appliance_links WHERE run_id=? ORDER BY id').all(runId)
      .map(link => ({...this.fabric.descriptor(link.id), revision:link.revision, runId}));
  }

  snapshots(runId,instanceId) {
    if(!validId(runId)||!validId(instanceId)||this.instance(instanceId).run_id!==runId)throw error('APPLIANCE_DISK_COPY_RUN_MISMATCH',409);
    return this.connection.prepare(`SELECT id,changed_at,result_json FROM native_appliance_operations
      WHERE kind='snapshot' AND state='COMMITTED' AND json_extract(result_json,'$.instance.id')=?
      ORDER BY changed_at DESC`).all(instanceId).map(row=>({operationId:row.id,createdAt:row.changed_at,
      id:parse(row.result_json).snapshot.id}));
  }

  async inspectSource(input) {
    const source=await inspectNativeSource(input);
    if(source.machineId){
      const pending=this.pendingSourceShutdown(source.path,source.machineId);
      if(pending){
        source.pendingShutdown=pending;
        source.sourceActions=[];
      }
    }
    return source;
  }

  pendingSourceShutdown(path,machineId) {
    const row=this.connection.prepare(`SELECT id,json_extract(result_json,'$.sourceMaintenance.sourceToken') AS sourceToken
      FROM native_appliance_operations WHERE kind='source-resume-shutdown' AND state IN ('PENDING','UNCERTAIN')
      AND json_extract(result_json,'$.sourceMaintenance.path')=? AND json_extract(result_json,'$.sourceMaintenance.machineId')=?
      ORDER BY changed_at DESC LIMIT 1`).get(path,machineId);
    return row?{operationId:row.id,sourceToken:row.sourceToken}:null;
  }

  pendingGuestShutdown(id,epoch) {
    return this.connection.prepare(`SELECT id FROM native_appliance_operations
      WHERE kind='shutdown' AND state IN ('PENDING','UNCERTAIN')
      AND json_extract(result_json,'$.managedShutdown.instanceId')=? AND json_extract(result_json,'$.managedShutdown.epoch')=?
      ORDER BY changed_at DESC LIMIT 1`).get(id,epoch)?.id??null;
  }

  async diagnoseSourceAccess(input) { return diagnoseNativeSourceAccess(input); }

  async preview(input) {
    if (input?.folder) {
      if (!isAbsolute(input.folder) || input.folder.startsWith('\\\\')) throw error('APPLIANCE_LOCAL_SOURCE_PATH_REQUIRED');
      const root = await realpath(input.folder);
      const entries = await readdir(root,{withFileTypes:true});
      const descriptors = entries.filter(entry => entry.isFile() &&
        ['.gns3a','.gns3','.vmx','.vbox','.ovf','.ova'].includes(extname(entry.name).toLowerCase()));
      const plans = [];
      for (const entry of descriptors) {
        const path = join(root,entry.name);
        try { plans.push(await inspectImport(path)); }
        catch (e) { plans.push({file:path, reason:e.message}); }
      }
      return {folder:root,plans};
    }
    if(typeof input?.path==='string'&&/\.cep-lab\.json$/i.test(input.path))return readPortableLab(input.path);
    return inspectImport(input.path,input.options);
  }

  keepProfile(plan, assets) {
    const revision = digest({variant:plan.variant, specification:plan.profile, sourceRevision:plan.revision,
      assets:assets.map(asset => asset.id)});
    const source = plan.sourceKey || plan.engine + ':asset:' + assets.map(asset => asset.id).join(':');
    const id = 'appliance-' + digest([source,revision]);
    this.connection.prepare('INSERT INTO native_appliance_profiles(id,source_key,revision,engine,specification_json) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
      .run(id,source,revision,plan.engine,canonicalJson({...plan.profile,name:plan.name,source:plan.file,
        descriptor:plan.descriptor ?? plan.native ?? null,variant:plan.variant ?? null}));
    assets.forEach((asset, index) => {
      const recorded = this.connection.prepare('SELECT locator,root_id,format,byte_length,virtual_length,source_json FROM native_appliance_assets WHERE id=?').get(asset.id);
      if (recorded && (recorded.locator !== asset.locator || recorded.root_id !== asset.rootId)) {
        throw error('APPLIANCE_ASSET_CUSTODY_CONFLICT',409);
      }
      if(recorded&&(recorded.format!==asset.format||recorded.byte_length!==asset.bytes||recorded.virtual_length!==asset.virtual||
          parse(recorded.source_json).digest!==asset.source.digest))throw error('APPLIANCE_ASSET_CONTENT_CONFLICT',409);
      this.connection.prepare('INSERT INTO native_appliance_assets(id,format,byte_length,virtual_length,root_id,locator,source_json) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
        .run(asset.id,asset.format,asset.bytes,asset.virtual,asset.rootId,asset.locator,canonicalJson(asset.source));
      // Upgrade only this reused asset's legacy receipt after successful source comparison.
      // Preserve the existing provider identity and donor attribution; no corpus-wide audit.
      if(recorded&&asset.rootId&&asset.format==='qcow2'&&asset.source.managedEquivalence==='qcow2-source-content-v1'){
        const prior=parse(recorded.source_json);
        if(prior.sourceDigest!=null&&prior.sourceDigest!==asset.source.sourceDigest)throw error('APPLIANCE_ASSET_CONTENT_CONFLICT',409);
        if(prior.managedEquivalence!=='qcow2-source-content-v1'||prior.sourceDigest==null){
          this.connection.prepare('UPDATE native_appliance_assets SET source_json=? WHERE id=?')
            .run(canonicalJson({...prior,sourceDigest:asset.source.sourceDigest,managedEquivalence:'qcow2-source-content-v1'}),asset.id);
        }
      }
      this.connection.prepare('INSERT INTO native_appliance_profile_assets(profile_id,slot,asset_id) VALUES(?,?,?) ON CONFLICT(profile_id,slot) DO NOTHING')
        .run(id,index,asset.id);
    });
    return {id,revision,engine:plan.engine,assetIds:assets.map(asset => asset.id)};
  }

  assetIdentity(contentId,{rootId,externalPath,format}) {
    const locator=rootId?join('images',contentId,'base.'+format):externalPath;
    const previous=this.connection.prepare('SELECT root_id,locator FROM native_appliance_assets WHERE id=?').get(contentId);
    if(!previous||previous.root_id===rootId&&previous.locator===locator)return contentId;
    // Keep installed references and managed copies of the same bytes independently attributable.
    return digest([contentId,'custody',rootId,externalPath]);
  }

  admittedAssetReceipt(id) {
    const row=this.connection.prepare('SELECT root_id,locator,format,byte_length,virtual_length,source_json FROM native_appliance_assets WHERE id=?').get(id);
    if(!row)return null;
    const source=parse(row.source_json);
    return {rootId:row.root_id,locator:row.locator,format:row.format,bytes:row.byte_length,virtual:row.virtual_length,
      sourceDigest:source?.sourceDigest,digest:source?.digest,managedEquivalence:source?.managedEquivalence};
  }

  async relinkExternalAsset(input,signal){
    const asset=this.connection.prepare('SELECT * FROM native_appliance_assets WHERE id=?').get(input.assetId);
    if(!asset||asset.root_id||asset.locator!==input.expectedLocator)
      throw error('APPLIANCE_RELINK_STALE_ASSET',409);
    const hasInstances=()=>this.connection.prepare(`
      SELECT 1 FROM native_appliance_profile_assets AS pa JOIN native_appliance_instances AS i ON i.profile_id=pa.profile_id
      WHERE pa.asset_id=? LIMIT 1`).get(asset.id);
    const checkMissing=async()=>{
      try{await lstat(asset.locator);}
      catch(cause){if(cause.code==='ENOENT'||cause.code==='ENOTDIR')return;throw cause;}
      throw error('APPLIANCE_RELINK_OLD_PATH_STILL_PRESENT',409);
    };
    if(hasInstances())throw error('APPLIANCE_RELINK_INSTANCE_BACKING_DEPENDENCY',409);
    await checkMissing();
    return bindRelocatedExternalAsset(asset,input.path,signal,async(path,modified,custody)=>{
      await checkMissing();
      signal?.throwIfAborted();
      return this.connection.transaction(()=>{
        if(hasInstances())throw error('APPLIANCE_RELINK_INSTANCE_BACKING_DEPENDENCY',409);
        const existing=this.connection.prepare('SELECT id FROM native_appliance_assets WHERE locator=? AND root_id IS NULL AND id<>? LIMIT 1').get(path,asset.id);
        if(existing)throw error('APPLIANCE_RELINK_LOCATOR_ALREADY_ADMITTED',409);
        const changed=this.connection.prepare('UPDATE native_appliance_assets SET locator=?,source_json=? WHERE id=? AND locator=? AND source_json=? AND root_id IS NULL')
          .run(path,canonicalJson({...custody,modified,lastRelink:{operationId:input.operationId,priorLocator:asset.locator}}),asset.id,asset.locator,asset.source_json);
        if(changed.changes!==1)throw error('APPLIANCE_RELINK_STALE_ASSET',409);
        const result={assetId:asset.id,locator:path,previousLocator:asset.locator,digest:custody.digest};
        this.recordOperation(input.operationId,'COMMITTED',{ok:true,operationId:input.operationId,...result});
        return result;
      });
    });
  }

  async import(input, signal) {
    let plan = await inspectImport(input.path,input.options,signal);
    if (input.descriptorDigest && input.descriptorDigest !== plan.descriptorDigest) throw error('APPLIANCE_SOURCE_DESCRIPTOR_CHANGED',409);
    if (plan.variants && input.variant !== undefined) {
      const variant = plan.variants.find(item => item.name === input.variant);
      if (!variant) throw error('APPLIANCE_TEMPLATE_VARIANT_REQUIRED');
      plan = await resolveVariantMedia(plan,variant,input.media,input.customVariant,signal);
    }
    if (plan.project && !input.sourceNodeId) throw error('APPLIANCE_GNS3_PROJECT_REQUIRES_LABS_DOMAIN_COMMIT');
    if (plan.project)plan=await selectGns3Device(plan,input,signal);
    if (plan.variants) {
      return this.connection.transaction(() => ({profiles:plan.variants.map(variant => this.keepProfile({
        ...plan, profile:{...variant.profile, imageSlots:variant.images}, variant:variant.name,
      },[]))}));
    }
    const managed = input.managed !== false;
    const storage = managed ? await this.storage() : {};
    const assets = await stageImport(plan,{...storage,managed,signal,operationId:input.operationId,
      assetIdentity:(id,custody)=>this.assetIdentity(id,custody),assetReceipt:id=>this.admittedAssetReceipt(id)});
    signal.throwIfAborted();
    return this.connection.transaction(() => ({profiles:[this.keepProfile(plan,assets)]}));
  }

  operation(kind, input, {admittedRunStop=false}={}) {
    if (this.stopping&&!admittedRunStop) throw error('APPLIANCE_RUNTIME_SHUTTING_DOWN',503);
    if (!actionSet.has(kind) || !validId(input.operationId)) throw error('APPLIANCE_OPERATION_ID_OR_ACTION_INVALID');
    const requestDigest = digest([kind,input]);
    const id = input.operationId;
    const same = this.operations.get(id);
    if (same) {
      if (same.digest !== requestDigest) throw error('APPLIANCE_OPERATION_ID_COLLISION',409);
      return same.promise;
    }
    const prior = this.connection.prepare('SELECT * FROM native_appliance_operations WHERE id=?').get(id);
    let recovering = false;
    if (prior) {
      if (prior.request_digest !== requestDigest) throw error('APPLIANCE_OPERATION_ID_COLLISION',409);
      if (prior.state === 'COMMITTED') return {...parse(prior.result_json), idempotentReplay:true};
      if (prior.state === 'FAILED') {
        const failure=parse(prior.result_json).code;
        recovering=prior.kind==='import'&&retryableImportFailures.has(failure);
        if(!recovering)throw error(failure);
      }
      if(['import','clone-disk','snapshot','clone-snapshot','export-lab','import-lab'].includes(prior.kind)&&['PENDING','UNCERTAIN'].includes(prior.state))recovering=true;
      if(prior.kind==='reconcile'&&['PENDING','UNCERTAIN'].includes(prior.state)){
        const row=this.instance(input.instanceId), runtime=parse(row.runtime_json);
        recovering=row.run_id===input.runId&&row.revision===input.expectedRevision&&['docker','qemu'].includes(runtime?.engine)&&runtime.epoch===input.epoch;
      }
      if(prior.kind==='start'&&['PENDING','UNCERTAIN'].includes(prior.state)){
        const row=this.instance(input.instanceId),runtime=parse(row.runtime_json);
        recovering=((runtime?.engine==='qemu'&&runtime.launchProtocol==='CEP_QEMU_RECONNECT_V1')||
          (runtime?.engine==='docker'&&runtime.launchProtocol==='CEP_DOCKER_RECONNECT_V1'))&&
          runtime.startOperationId===id&&runtime.startExpectedRevision===input.expectedRevision;
      }
      if(journalKinds.has(prior.kind)&&['PENDING','UNCERTAIN'].includes(prior.state))recovering=true;
      if (prior.kind==='run-lifecycle'&&prior.state==='UNCERTAIN'){
        const current=this.readRun(input.binding);
        const instances=this.devices(current.runId);
        recovering=current.run.pending?.invocationId===input.invocationId&&current.run.pending.action===input.action&&
          instances.length===current.devices.length&&instances.every(instance=>['STOPPED','RUNNING','PAUSED'].includes(instance.state));
      }
      if(!recovering)throw error('APPLIANCE_OPERATION_RECONCILIATION_REQUIRED',409);
    }
    if(kind==='capture-stop'){
      const stopping=[...this.operations.values()].find(entry=>entry.runId===input.runId&&entry.captureLink===input.linkId);
      if(stopping){
        if(admittedRunStop)return stopping.promise;
        throw error('APPLIANCE_CAPTURE_STOP_IN_PROGRESS',409);
      }
    }
    if(recovering)this.recordOperation(id,'PENDING',journalKinds.has(kind)?parse(prior.result_json):null);
    else this.connection.prepare("INSERT INTO native_appliance_operations(id,request_digest,kind,state,changed_at) VALUES(?,?,?,'PENDING',?)")
      .run(id,requestDigest,kind,now());
    const controller = new AbortController();
    const promise = Promise.resolve().then(() => this.dispatch(kind,input,controller.signal)).then(result => {
      const receipt = {ok:true,operationId:id,...result};
      this.recordOperation(id,'COMMITTED',receipt);
      return receipt;
    },e => {
      const interrupted=controller.signal.reason?.code==='APPLIANCE_IMPORT_INTERRUPTED';
      if(interrupted)e=controller.signal.reason;
      const recovery=['reconcile','start'].includes(kind)?parse(this.connection.prepare('SELECT result_json FROM native_appliance_operations WHERE id=?').get(id)?.result_json)?.relayRecovery:null;
      const sourceMaintenance=sourceMaintenanceKinds.has(kind)?parse(this.connection.prepare('SELECT result_json FROM native_appliance_operations WHERE id=?').get(id)?.result_json)?.sourceMaintenance:null;
      const managedShutdown=kind==='shutdown'?parse(this.connection.prepare('SELECT result_json FROM native_appliance_operations WHERE id=?').get(id)?.result_json)?.managedShutdown:null;
      const checkpointRestore=kind==='restore-snapshot'?parse(this.connection.prepare('SELECT result_json FROM native_appliance_operations WHERE id=?').get(id)?.result_json)?.checkpointRestore:null;
      this.recordOperation(id,(interrupted||e.uncertain||sourceMaintenance||managedShutdown||checkpointRestore) ? 'UNCERTAIN' : 'FAILED',{code:e.code || e.message,...(recovery?{relayRecovery:recovery}:{}),...(sourceMaintenance?{sourceMaintenance}:{}),...(managedShutdown?{managedShutdown}:{}),...(checkpointRestore?{checkpointRestore}:{}),
        ...(e.instances?{instances:e.instances}:{}),...(e.recoverySnapshot?{recoverySnapshot:e.recoverySnapshot}:{})});
      throw e;
    }).finally(() => this.operations.delete(id));
    this.operations.set(id,{digest:requestDigest,kind,controller,promise,
      ...(kind==='capture-stop'?{captureLink:input.linkId,runId:input.runId}:{})});
    return promise;
  }

  recordOperation(id,state,receipt) {
    this.connection.prepare('UPDATE native_appliance_operations SET state=?,result_json=?,changed_at=? WHERE id=?')
      .run(state,canonicalJson(receipt),now(),id);
  }

  cancel(id) {
    const running = this.operations.get(id);
    if (running?.kind !== 'import'&&!sourceMaintenanceKinds.has(running?.kind)) throw error('APPLIANCE_IMPORT_NOT_CANCELLABLE',409);
    running.controller.abort();
    return {ok:true,cancellationRequested:true,operationId:id};
  }

  async withOriginalSource(path,work){
    const key=await selectedLocalPath(path,'APPLIANCE_SOURCE_DEFINITION_PATH_CHANGED');
    const prior=this.originalSourceJobs.get(key);
    const job=(prior?.catch(()=>{})??Promise.resolve()).then(work);
    this.originalSourceJobs.set(key,job);
    try{return await job;}
    finally{if(this.originalSourceJobs.get(key)===job)this.originalSourceJobs.delete(key);}
  }

  async dispatch(kind,input,signal) {
    switch (kind) {
      case 'source-discard-state':
      case 'source-resume-shutdown': {
        return this.withOriginalSource(input.path,()=>{
          signal.throwIfAborted();
          const stored=this.connection.prepare('SELECT result_json FROM native_appliance_operations WHERE id=?').get(input.operationId);
          const journal=parse(stored?.result_json)?.sourceMaintenance??null;
          return maintainNativeSource(kind,input,{journal,signal,
            inspectPending:(path,machineId)=>this.pendingSourceShutdown(path,machineId)?.operationId,
            save:sourceMaintenance=>this.recordOperation(input.operationId,'PENDING',{sourceMaintenance})});
        });
      }
      case 'import': {
        const importManaged=()=>{
          const job=this.importQueue.then(()=>{
            signal.throwIfAborted();
            return this.import(input,signal);
          });
          this.importQueue=job.catch(()=>{});
          return job;
        };
        return typeof input.path==='string'&&['.vmx','.vbox'].includes(extname(input.path).toLowerCase())
          ?this.withOriginalSource(input.path,importManaged):importManaged();
      }
      case 'export-lab': return this.exportPortableLab(input,signal);
      case 'import-lab': {
        const job=this.importQueue.then(()=>this.importPortableLab(input,signal));
        this.importQueue=job.catch(()=>{});
        return job;
      }
      case 'vpcs-profile':
        return {profiles:[this.keepProfile({engine:'vpcs', name:'VPCS', sourceKey:'cep:vpcs',profile:{
          ports:[{id:'eth0',label:'eth0',adapter:0,port:0}],limitations:[]}},[])]};
      case 'docker-profile': {
        const image = await inspectLocalDockerImage(input.imageId);
        const relay=input.relayImageId?await inspectLocalDockerImage(input.relayImageId):null;
        if(relay&&relay.daemonId!==image.daemonId)throw error('APPLIANCE_DOCKER_RELAY_DAEMON_MISMATCH');
        return {profiles:[this.keepProfile({engine:'docker',name:image.tags[0] ?? image.imageId,
          sourceKey:'docker:' + image.daemonId + ':' + image.imageId,
          profile:{ports:relay?[{id:'eth0',label:'ceptap0',adapter:0,port:0}]:[],limitations:[],
            dockerImage:{imageId:image.imageId,daemonId:image.daemonId,relayImageId:relay?.imageId??null}}},[])]};
      }
      case 'create': return this.create(input);
      case 'relink-external-asset': return this.relinkExternalAsset(input,signal);
      case 'run-lifecycle': return this.runLifecycle(input);
      case 'connect': return this.connect(input);
      case 'disconnect': return this.disconnect(input);
      case 'capture-start':
      case 'capture-cancel':
      case 'capture-stop': return this.capture(kind,input);
      default: return this.changeInstance(kind,input);
    }
  }

  create(input) {
    const candidates = input.instances;
    if (!Array.isArray(candidates) || !candidates.length) throw error('APPLIANCE_INSTANCE_BATCH_REQUIRED');
    return this.connection.transaction(() => ({instances:candidates.map(request => {
      if (!validName(request.name)) throw error('APPLIANCE_INSTANCE_NAME_INVALID');
      const profile = this.profile(request.profileId);
      this.assertRun(request.binding,profile.id);
      const {runId,deviceId,definitionId,definitionRevision} = request.binding;
      if (![runId,deviceId,definitionId].every(validId)) throw error('APPLIANCE_DEFINITION_IDENTITY_INVALID');
      const existing = this.connection.prepare('SELECT * FROM native_appliance_instances WHERE run_id=? AND node_id=?').get(runId,deviceId);
      const address=request.networkAddress??null;
      if(address!==null){
        if(typeof address!=='string'||!/^([0-9.]+)\/([1-9]|[12][0-9]|3[0-2])$/.test(address)||
          isIP(address.split('/')[0])!==4||!profile.specification.dockerImage?.relayImageId)throw error('APPLIANCE_DOCKER_IPV4_INTERFACE_INVALID');
      }
      const binding={...request.binding,...(address?{networkAddress:address}:{})};
      if (existing) {
        if (existing.profile_id !== profile.id || existing.binding_json !== canonicalJson(binding)) throw error('APPLIANCE_INSTANCE_BINDING_CONFLICT',409);
        return this.describe(existing);
      }
      const id = randomUUID();
      this.connection.prepare("INSERT INTO native_appliance_instances(id,profile_id,definition_id,definition_revision,node_id,run_id,binding_json,name,state) VALUES(?,?,?,?,?,?,?,?,'STOPPED')")
        .run(id,profile.id,definitionId,definitionRevision,deviceId,runId,canonicalJson(binding),request.name.trim());
      return this.describe(this.instance(id));
    })}));
  }

  async runLifecycle({binding,invocationId,action}) {
    const run=this.readRun(binding);
    if (run.sourceLatest.mode!=='NATIVE_DEVICE' || run.run.pending?.invocationId!==invocationId ||
        run.run.pending.action!==action || !['start','stop','pause','resume'].includes(action) ||
        !run.devices.length) throw error('NATIVE_RUN_PENDING_INVOCATION_MISMATCH',409);
    let devices=this.devices(run.runId);
    let importedLinks=[];
    if(action==='start'){
      const prepared=this.connection.transaction(()=>{
        const instances=this.create({instances:run.devices.map(device=>({profileId:run.sourceLatest.nativeBindings[device.id],
          name:device.name||device.id,binding:{...binding,deviceId:device.id}}))}).instances;
        const links=this.stageImportedRunCables(run.runId,run.sourceLatest.nativeLinks??[],instances);
        return {instances,links};
      });
      devices=prepared.instances;importedLinks=prepared.links;
      for(const id of importedLinks)this.projectLink(id);
    }
    if(devices.length!==run.devices.length)throw error('NATIVE_RUN_DEVICE_SET_MISMATCH',409);
    if(['pause','resume'].includes(action)&&devices.some(device=>!device.capabilities.pause))throw error('NATIVE_RUN_DEVICE_PAUSE_UNAVAILABLE');
    const settled=await Promise.allSettled(devices.map(async device=>{
      if(action==='stop'&&device.state==='STOPPED')return {instance:device,alreadyStopped:true};
      return this.changeInstance(action,{instanceId:device.id,expectedRevision:device.revision,epoch:device.runtime?.epoch});
    }));
    const instances=settled.map((result,index)=>result.status==='fulfilled'?result.value.instance:
      {...this.describe(this.instance(devices[index].id)),code:result.reason.code||result.reason.message});
    if(action==='stop'&&settled.every(result=>result.status==='fulfilled')){
      await Promise.allSettled([...this.operations.values()].filter(entry=>entry.captureLink&&entry.runId===run.runId).map(entry=>entry.promise));
      const activeCaptures=this.links(run.runId).filter(link=>link.capture);
      try{
        await Promise.all(activeCaptures.map(link=>this.operation('capture-stop',{
          operationId:'run-capture-'+digest([invocationId,link.id]),runId:run.runId,linkId:link.id,expectedRevision:link.revision,
        },{admittedRunStop:true})));
      }catch(failure){
        throw Object.assign(error('NATIVE_RUN_CAPTURE_FINALIZATION_UNRECONCILED',409),{uncertain:true,instances,cause:failure});
      }
    }
    const readback=this.readRun(binding);
    if(readback.run.pending?.invocationId!==invocationId)throw Object.assign(error('NATIVE_RUN_CHANGED_DURING_PROVIDER_OPERATION',409),{uncertain:true});
    if(settled.some(result=>result.status==='rejected')){
      throw Object.assign(error('NATIVE_RUN_DEVICE_OPERATIONS_UNRECONCILED',409),{uncertain:true,instances});
    }
    const captures=action==='stop'?this.captures(run.runId,{all:true}):[];
    return {runId:run.runId,invocationId,action,instances,observedAt:now(),...(captures.length?{captures}:{}),
      ...(importedLinks.length?{importedLinks}:{})};
  }

  stageImportedRunCables(runId,links,devices) {
    if(!Array.isArray(links))throw error('APPLIANCE_IMPORTED_LINKS_INVALID');
    const byNode=new Map(devices.map(device=>[device.nodeId,device]));
    const sourceIds=new Set();
    return links.map(link=>{
      if(!validId(link?.sourceLinkId)||sourceIds.has(link.sourceLinkId)||!Array.isArray(link.endpoints)||link.endpoints.length!==2)
        throw error('APPLIANCE_IMPORTED_LINKS_INVALID');
      sourceIds.add(link.sourceLinkId);
      const linkId='wire-'+digest([runId,link.sourceLinkId]).slice(0,48);
      const endpoints=link.endpoints.map(endpoint=>{
        const device=byNode.get(endpoint?.nodeId);
        if(!device?.ports.some(port=>port.id===endpoint?.portId))throw error('APPLIANCE_LINK_WRONG_PORT_OR_RUN');
        return {instanceId:device.id,portId:endpoint.portId};
      });
      const existing=this.connection.prepare('SELECT kind,run_id,revision FROM native_appliance_links WHERE id=?').get(linkId);
      if(existing){
        const actual=this.connection.prepare('SELECT instance_id,port_id,vlan_mode FROM native_appliance_link_ports WHERE link_id=?').all(linkId)
          .map(endpoint=>`${endpoint.instance_id}/${endpoint.port_id}/${endpoint.vlan_mode}`).sort();
        const expected=endpoints.map(endpoint=>`${endpoint.instanceId}/${endpoint.portId}/transparent`).sort();
        if(existing.kind!=='cable'||existing.run_id!==runId||existing.revision!==1||canonicalJson(actual)!==canonicalJson(expected))
          throw error('APPLIANCE_IMPORTED_LINK_CHANGED',409);
      }else this.connect({linkId,kind:'cable',runId,endpoints},{project:false});
      return linkId;
    });
  }

  changeInstance(action,input) {
    if (!validId(input.instanceId) || !Number.isSafeInteger(input.expectedRevision)) throw error('APPLIANCE_INSTANCE_CAS_REQUIRED');
    if (this.lifecycle.has(input.instanceId)) throw error('APPLIANCE_INSTANCE_OPERATION_IN_PROGRESS',409);
    const row = this.instance(input.instanceId);
    if(action==='shutdown'&&row.run_id!==input.runId)throw error('APPLIANCE_RECOVERY_RUN_MISMATCH',409);
    if(action==='reconcile'&&row.run_id!==input.runId)throw error('APPLIANCE_RECOVERY_RUN_MISMATCH',409);
    const runtime=parse(row.runtime_json);
    const startReplay=action==='start'&&((runtime?.engine==='qemu'&&runtime.launchProtocol==='CEP_QEMU_RECONNECT_V1')||
      (runtime?.engine==='docker'&&runtime.launchProtocol==='CEP_DOCKER_RECONNECT_V1'))&&
      !!input.operationId&&runtime.startOperationId===input.operationId&&runtime.startExpectedRevision===input.expectedRevision;
    if (row.revision !== input.expectedRevision&&action!=='shutdown'&&!startReplay) throw error('APPLIANCE_INSTANCE_REVISION_CONFLICT',409);
    const promise = this.applyLifecycle(action,row,input,{startReplay}).finally(() => this.lifecycle.delete(row.id));
    this.lifecycle.set(row.id,promise);
    return promise;
  }

  update(row,state,runtime) {
    this.connection.prepare('UPDATE native_appliance_instances SET state=?,runtime_json=?,revision=revision+1 WHERE id=?')
      .run(state,runtime ? canonicalJson(runtime) : null,row.id);
  }

  dockerChannelBroken(live){
    if(!live?.container)return false;
    const state=this.terminal.sessionState(live.session.id);
    return live.relay?.closed===true||!state||['completed','unavailable'].includes(state);
  }

  qemuChannelBroken(live){
    if(!live?.nativeLaunch)return false;
    const state=this.terminal.sessionState(live.session.id);
    return live.qmp.socket.destroyed||!state||['completed','unavailable'].includes(state);
  }

  // Persist the launch intent inside the same instance's existing runtime
  // record before the process exists; do not create a second authority or
  // alter the visible CAS revision for internal receipt phases.
  recordQemuLaunch(row,epoch,launch){
    const current=this.instance(row.id),runtime=parse(current.runtime_json);
    if(!runtime||runtime.epoch!==epoch||runtime.launchProtocol!=='CEP_QEMU_RECONNECT_V1')throw error('APPLIANCE_QEMU_LAUNCH_RECORD_CHANGED',409);
    this.connection.prepare('UPDATE native_appliance_instances SET runtime_json=? WHERE id=?')
      .run(canonicalJson({...runtime,nativeLaunch:launch,...(launch.identity?{processId:launch.identity.pid}:{})}),row.id);
  }

  async reconcileQemu(row,previous,operationId,{startReplay=false}={}){
    const profile=this.profile(row.profile_id),{root,rootId}=await this.storage();
    if(profile.engine!=='qemu'||previous.storageRootId!==rootId||previous.profileRevision!==profile.revision)
      throw error('APPLIANCE_QEMU_RECOVERY_PROFILE_OR_STORAGE_CHANGED',409);
    const finalize=(state,runtime,detail)=>this.connection.transaction(()=>{
      this.update(row,state,runtime);
      const result={instance:this.describe(this.instance(row.id)),...detail};
      if(operationId)this.recordOperation(operationId,'COMMITTED',{ok:true,operationId,...result});
      return result;
    });
    if(!previous.nativeLaunch){
      // This protocol records the complete intent before any spawn. A crash
      // before that boundary did not dispatch an engine creation.
      if(row.state!=='STARTING')throw error('APPLIANCE_QEMU_LAUNCH_RECORD_UNAVAILABLE',409);
      return finalize('STOPPED',null,{observed:'QEMU_LAUNCH_NOT_DISPATCHED',applied:false});
    }
    if(previous.nativeLaunch.epoch!==previous.epoch)throw error('APPLIANCE_INSTANCE_EPOCH_MISMATCH',409);
    this.assertRun(parse(row.binding_json),row.profile_id);
    const recovered=await recoverQemuEngine({instance:row,specification:profile.specification,root,terminal:this.terminal,fabric:this.fabric,
      launch:previous.nativeLaunch,recordLaunch:launch=>this.recordQemuLaunch(row,previous.epoch,launch)});
    if(recovered.absent)return finalize('STOPPED',null,{observed:'EXACT_QEMU_PROCESS_NO_LONGER_EXISTS',applied:false,guestFilesystemConsistency:'NOT_ESTABLISHED'});
    const {live}=recovered;
    try{
      live.binding=live.session.deviceBinding;
      live.displayQueue=Promise.resolve();live.heldKeys=new Set();live.heldButtons=new Set();
      const current=this.terminal.session(live.session.id);
      if(!current||['unavailable','completed'].includes(current.state))throw error('APPLIANCE_ENGINE_EXIT_BEFORE_ATTACH');
      this.active.set(row.id,live);
      const state=live.observed.running?'RUNNING':'PAUSED';
      return finalize(state,{...previous,epoch:previous.epoch,engine:'qemu',sessionId:current.id,processId:live.child.pid,
        executable:live.toolPath,startedAt:previous.startedAt??current.createdAt,qmp:live.features,nativeLaunch:live.nativeLaunch,
        ...(live.firmware?{firmware:live.firmware}:{})},
        {observed:'EXACT_QEMU_PROCESS_REATTACHED',sameEngineEpoch:true,priorSessionId:previous.sessionId??null,channelReattached:true,...(startReplay?{recoveredStart:true}:{})});
    }catch(e){if(this.active.get(row.id)===live)this.clearLive(row.id,live);else{live.disposeChannels();for(const port of live.ports)this.fabric.removePort(port);}throw e;}
  }

  relayRecoveryTokens(row,epoch){
    return this.connection.prepare(`SELECT id,result_json FROM native_appliance_operations
      WHERE kind IN ('reconcile','start') AND state IN ('PENDING','UNCERTAIN','FAILED')
      AND json_extract(result_json,'$.relayRecovery.instanceId')=?
      AND json_extract(result_json,'$.relayRecovery.epoch')=?`).all(row.id,epoch)
      .flatMap(operation=>{
        const receipt=parse(operation.result_json)?.relayRecovery;
        const token=digest([epoch,operation.id,'relay-reattach']);
        return receipt?.token===token?[token]:[];
      });
  }

  recordDockerLaunch(row,epoch,launch){
    const current=this.instance(row.id),runtime=parse(current.runtime_json);
    if(!runtime||runtime.epoch!==epoch||runtime.launchProtocol!=='CEP_DOCKER_RECONNECT_V1')
      throw error('APPLIANCE_DOCKER_LAUNCH_RECORD_CHANGED',409);
    this.connection.prepare('UPDATE native_appliance_instances SET runtime_json=? WHERE id=?')
      .run(canonicalJson({...runtime,dockerLaunch:launch}),row.id);
  }

  async reconcileDocker(row,previous,operationId,{startReplay=false}={}) {
    const profile=this.profile(row.profile_id), authored=parse(row.binding_json),image=profile.specification.dockerImage;
    if(previous.launchProtocol==='CEP_DOCKER_RECONNECT_V1'){
      if(profile.engine!=='docker'||!image||previous.profileRevision!==profile.revision)
        throw error('APPLIANCE_DOCKER_RECOVERY_PROFILE_CHANGED',409);
      const launch=previous.dockerLaunch;
      if(launch&&(launch.epoch!==previous.epoch||launch.name!=='cep-device-'+row.id||
          launch.imageId!==image.imageId||launch.daemonId!==image.daemonId))
        throw error('APPLIANCE_DOCKER_RECOVERY_LAUNCH_BINDING_CHANGED',409);
      if(!previous.container){
        this.assertRun(authored,row.profile_id);
        if(!launch&&row.state!=='STARTING')throw error('APPLIANCE_DOCKER_LAUNCH_RECORD_UNAVAILABLE',409);
        const observed=launch?await observeNativeDockerLaunch(launch,authored):{running:false,observed:'DOCKER_NATIVE_LAUNCH_NOT_DISPATCHED'};
        if(!observed.running)return this.connection.transaction(()=>{
          this.update(row,'STOPPED',null);
          const result={instance:this.describe(this.instance(row.id)),observed:observed.observed,applied:false};
          if(operationId)this.recordOperation(operationId,'COMMITTED',{ok:true,operationId,...result});
          return result;
        });
        // Persist the exact independently observed container before a relay
        // or exec is launched. Its workload is never restarted by recovery.
        previous={...previous,container:observed.target,relayToken:image.relayImageId?digest([previous.epoch,'relay-start']):null};
        this.connection.prepare('UPDATE native_appliance_instances SET runtime_json=? WHERE id=?')
          .run(canonicalJson(previous),row.id);
      }
    }
    const {target,running}=await observeProvisionedDockerTarget(previous.container,'cep-device-'+row.id,authored);
    const token=digest([previous.epoch,operationId,'relay-reattach']);
    const recoveryTokens=this.relayRecoveryTokens(row,previous.epoch);
    if(image?.relayImageId)this.recordOperation(operationId,'PENDING',{relayRecovery:{instanceId:row.id,epoch:previous.epoch,token}});
    if(!running){
      if(image?.relayImageId)await retireDockerFabric(target,image,row,authored.networkAddress,{epoch:previous.epoch,
        previous:previous.relay,token,initialToken:previous.relayToken,recoveryTokens});
      return this.connection.transaction(()=>{
        this.update(row,'STOPPED',null);
        const result={instance:this.describe(this.instance(row.id)),observed:'RECORDED_DOCKER_CONTAINER_STOPPED'};
        this.recordOperation(operationId,'COMMITTED',{ok:true,operationId,...result});
        return result;
      });
    }
    this.assertRun(authored,row.profile_id);
    let session,relay,ports=[];
    try{
      if(image?.relayImageId){
        await retireDockerFabric(target,image,row,authored.networkAddress,{epoch:previous.epoch,previous:previous.relay,token,initialToken:previous.relayToken,recoveryTokens});
        relay=await openDockerFabric(target,image,row,authored.networkAddress,{epoch:previous.epoch,token});
      }
      session=await this.terminal.openContainer(target,authored);
      const current=this.terminal.session(session.id);
      if(!current||current.state==='completed'||current.state==='unavailable'||relay?.closed)throw error('APPLIANCE_ENGINE_EXIT_BEFORE_ATTACH');
      if(relay)ports=[this.fabric.attachStream(row.id,'eth0',relay)];
      const live={session,container:target,ports,relay,binding:{instanceId:row.id,runId:row.run_id,epoch:previous.epoch},
        displayQueue:Promise.resolve(),heldKeys:new Set(),heldButtons:new Set()};
      this.active.set(row.id,live);
      return this.connection.transaction(()=>{
        this.update(row,'RUNNING',{...previous,container:target,sessionId:current.id,processId:current.processId,
          ...(relay?{relay:relay.receipt,relayToken:token}:{}),
          reattachment:{previousSessionId:previous.sessionId,attachedAt:now()}});
        const result={instance:this.describe(this.instance(row.id)),observed:'RECORDED_DOCKER_CONTAINER_REATTACHED',...(startReplay?{recoveredStart:true}:{})};
        this.recordOperation(operationId,'COMMITTED',{ok:true,operationId,...result});
        return result;
      });
    }catch(failure){
      this.active.delete(row.id);
      for(const port of ports)this.fabric.removePort(port);
      if(session)await this.terminal.close(session.id).then(({cleanup})=>{if(!cleanup.exited)failure.uncertain=true;}).catch(()=>{failure.uncertain=true;});
      if(relay)await relay.stop().catch(()=>{failure.uncertain=true;});
      throw failure;
    }
  }

  async applyLifecycle(action,row,input,{startReplay=false}={}) {
    let live = this.active.get(row.id);
    if(action==='shutdown')return this.managedGuestShutdown(row,live,input);
    if (action === 'snapshot' || action === 'restore-snapshot') return this.diskSnapshot(action,row,input);
    if (action === 'clone-disk' || action === 'clone-snapshot' || action === 'export-disk') return this.diskCopy(action,row,input);
    if (action === 'inspect-disks') return this.inspectStoppedDisks(row,input);
    if (action === 'stage-startup-config') return this.stageStartupConfig(row,input);
    if((action==='reconcile'||startReplay)&&this.dockerChannelBroken(live)){
      const epoch=startReplay?parse(row.runtime_json)?.epoch:input.epoch;
      if(epoch!==live.binding.epoch)throw error('APPLIANCE_INSTANCE_EPOCH_MISMATCH',409);
      if(live.relay)await live.relay.stop();
      const {cleanup}=await this.terminal.close(live.session.id);
      if(!cleanup.exited)throw Object.assign(error('APPLIANCE_DOCKER_CHANNEL_DETACH_UNCERTAIN',409),{uncertain:true});
      this.clearLive(row.id,live);live=null;
    }
    if((action==='reconcile'||startReplay)&&this.qemuChannelBroken(live)){
      const epoch=startReplay?parse(row.runtime_json)?.epoch:input.epoch;
      if(epoch!==live.binding.epoch)throw error('APPLIANCE_INSTANCE_EPOCH_MISMATCH',409);
      this.clearLive(row.id,live);live=null;
    }
    if(startReplay&&!live){
      const previous=parse(row.runtime_json);
      if(previous.engine==='docker'){
        try{return await this.reconcileDocker(row,previous,input.operationId,{startReplay:true});}
        catch(failure){failure.uncertain=true;throw failure;}
      }
      return this.reconcileQemu(row,previous,input.operationId,{startReplay:true});
    }
    if (action === 'reconcile' && !live) {
      const previous = parse(row.runtime_json);
      if(!previous||previous.epoch!==input.epoch)throw error('APPLIANCE_INSTANCE_EPOCH_MISMATCH',409);
      if(previous.engine==='docker')return this.reconcileDocker(row,previous,input.operationId);
      if(previous.engine==='qemu'&&previous.launchProtocol==='CEP_QEMU_RECONNECT_V1')return this.reconcileQemu(row,previous,input.operationId);
      if (!Number.isSafeInteger(previous.processId) ||
          previous.processId <= 0) throw error('APPLIANCE_RECOVERY_PROCESS_IDENTITY_UNAVAILABLE',409);
      try { process.kill(previous.processId,0); }
      catch (e) {
        if (e.code !== 'ESRCH') throw e;
        this.update(row,'STOPPED',null);
        return {instance:this.describe(this.instance(row.id)), observed:'RECORDED_PROCESS_NO_LONGER_EXISTS'};
      }
      throw error('APPLIANCE_RECOVERY_PROCESS_PRESENT',409);
    }
    if (action === 'reconcile') throw error('APPLIANCE_RECOVERY_LIVE_INSTANCE',409);
    if (action === 'start') {
      this.assertRun(parse(row.binding_json),row.profile_id);
      if (live&&!this.dockerChannelBroken(live)&&!this.qemuChannelBroken(live)&&['RUNNING','PAUSED'].includes(row.state)) return {instance:this.describe(row), alreadyActive:true};
      if (row.state !== 'STOPPED') throw error('APPLIANCE_INSTANCE_RECONCILIATION_REQUIRED',409);
      return this.start(row,input.operationId);
    }
    if (!live || input.epoch !== live.binding.epoch) throw error('APPLIANCE_INSTANCE_EPOCH_MISMATCH',409);
    if (action === 'stop' || action === 'restart') {
      await this.stop(row,live);
      if (action === 'restart') {
        this.assertRun(parse(row.binding_json),row.profile_id);
        return this.start(this.instance(row.id));
      }
      return {instance:this.describe(this.instance(row.id))};
    }
    if (!live.qmp) throw error('APPLIANCE_ENGINE_PAUSE_UNAVAILABLE');
    await this.releaseDisplay(live);
    await live.qmp.call(action === 'pause' ? 'stop' : 'cont');
    const status = await live.qmp.call('query-status');
    if (status.running !== (action === 'resume')) throw Object.assign(error('APPLIANCE_LIFECYCLE_READBACK_UNCERTAIN',409),{uncertain:true});
    this.update(row,status.running ? 'RUNNING' : 'PAUSED',parse(row.runtime_json));
    return {instance:this.describe(this.instance(row.id)), observed:status};
  }

  async managedGuestShutdown(row,live,input){
    const failed=code=>Object.assign(error(code,409),{uncertain:true});
    const stored=this.connection.prepare('SELECT result_json FROM native_appliance_operations WHERE id=?').get(input.operationId);
    let journal=parse(stored?.result_json)?.managedShutdown;
    const save=value=>{journal=value;this.recordOperation(input.operationId,'PENDING',{managedShutdown:value});};
    const result=()=>({instance:this.describe(this.instance(row.id)),shutdown:{event:journal.event,
      providerGuestPowerOffObserved:true,guestFilesystemConsistency:'NOT_ESTABLISHED',commandAcknowledged:journal.commandAcknowledged}});
    if(journal?.event&&row.state==='STOPPED'&&row.revision===input.expectedRevision+1&&!live)return result();
    if(row.revision!==input.expectedRevision)throw error('APPLIANCE_INSTANCE_REVISION_CONFLICT',409);
    if(!live?.qmp||input.epoch!==live.binding.epoch){
      if(journal)throw failed('APPLIANCE_GUEST_SHUTDOWN_CHANNEL_CHANGED');
      throw error('APPLIANCE_GUEST_SHUTDOWN_REQUIRES_LIVE_QEMU',409);
    }
    if(!journal){
      if(this.pendingGuestShutdown(row.id,input.epoch))throw error('APPLIANCE_GUEST_SHUTDOWN_ALREADY_ISSUED',409);
      const identity=await live.qmp.call('query-uuid');
      const status=await live.qmp.call('query-status');
      if(identity.UUID!==input.epoch||row.state!=='RUNNING'||!status.running)
        throw error('APPLIANCE_GUEST_SHUTDOWN_REQUIRES_RUNNING_QEMU',409);
      await this.releaseDisplay(live);
      save({instanceId:row.id,epoch:input.epoch,eventFence:live.qmp.eventSequence,commandAcknowledged:false});
      try{
        await live.qmp.call('system_powerdown');
        save({...journal,commandAcknowledged:true});
      }catch(cause){
        save({...journal,commandError:cause.code||cause.message});
      }
    }
    if(journal.instanceId!==row.id||journal.epoch!==input.epoch)throw failed('APPLIANCE_GUEST_SHUTDOWN_CHANNEL_CHANGED');
    const deadline=Date.now()+30000;
    while(!journal.event){
      const event=live.qmp.shutdownEvent;
      if(event?.sequence>journal.eventFence&&event.data.guest!==false&&
          (!event.data.reason||event.data.reason==='guest-shutdown')){
        const status=await live.qmp.call('query-status');
        if(status.status==='shutdown'&&!status.running)save({...journal,event});
      }
      if(journal.event)break;
      if(live.child.exitCode!==null||live.child.signalCode!==null)throw failed('APPLIANCE_GUEST_SHUTDOWN_EXIT_WITHOUT_RECEIPT');
      if(Date.now()>=deadline)throw failed('APPLIANCE_GUEST_SHUTDOWN_PENDING');
      await delay(200,null,{ref:false});
    }
    // QEMU uses -no-shutdown so the guest shutdown can be observed before CEP closes the stopped engine.
    void live.qmp.call('quit').catch(()=>{});
    const exited=live.waitStopped?await live.waitStopped(9000):await Promise.race([live.stopped,delay(9000,null,{ref:false})]);
    if(!exited||(!exited.observedExit&&exited.code!==0)||exited.signal)throw failed('APPLIANCE_GUEST_SHUTDOWN_ENGINE_EXIT_UNCERTAIN');
    if(this.active.get(row.id)===live)this.clearLive(row.id,live);
    if(this.instance(row.id).state!=='STOPPED')this.update(row,'STOPPED',null);
    return result();
  }

  async diskSnapshot(action,row,input) {
    if (row.state !== 'STOPPED' || this.active.has(row.id)) throw error('APPLIANCE_DISK_SNAPSHOT_REQUIRES_STOPPED_INSTANCE',409);
    const assets=this.assets(row.profile_id);
    if (this.profile(row.profile_id).engine !== 'qemu' || assets.length !== 1 ||
        assets[0].format === 'iso') throw error('APPLIANCE_SINGLE_DISK_SNAPSHOT_REQUIRED');
    const {root,rootId} = await this.storage();
    const path = await selectedLocalPath(join(root,'instances',row.id,'drive-0.qcow2'),'APPLIANCE_DISK_COPY_OVERLAY_PATH_CHANGED');
    const executable = await tool('image');
    const snapshots = async () => {
      const result = await runTool(executable,['info','--output=json','-f','qcow2',path]);
      return JSON.parse(result.stdout).snapshots ?? [];
    };
    const finalize=result=>this.connection.transaction(()=>{
      this.update(row,'STOPPED',null);
      const receipt={instance:this.describe(this.instance(row.id)),...result};
      // Persist the changed revision and final receipt at the same boundary.
      this.recordOperation(input.operationId,'COMMITTED',{ok:true,operationId:input.operationId,...receipt});
      return receipt;
    });
    const tag = name => 'cep-' + digest(name).slice(0,32);
    if (action === 'snapshot') {
      const snapshotId = tag(input.operationId);
      if (!(await snapshots()).some(item => item.name === snapshotId)) {
        await runTool(executable,['snapshot','-c',snapshotId,path],{timeout:120000});
      }
      const observed = (await snapshots()).find(item => item.name === snapshotId);
      if (!observed) throw Object.assign(error('APPLIANCE_DISK_SNAPSHOT_READBACK_UNCERTAIN',409),{uncertain:true});
      return finalize({snapshot:{id:snapshotId,scope:'DISK_ONLY',observed}});
    }
    const prior = this.connection.prepare("SELECT result_json FROM native_appliance_operations WHERE id=? AND kind='snapshot' AND state='COMMITTED'")
      .get(input.snapshotOperationId);
    const snapshot = parse(prior?.result_json);
    if (!snapshot || snapshot.instance.id !== row.id || !(await snapshots()).some(item => item.name === snapshot.snapshot.id)) {
      throw error('APPLIANCE_DISK_SNAPSHOT_SOURCE_MISMATCH',409);
    }
    const recoveryId = tag(input.operationId + ':before-restore');
    const rowIdentity={instanceId:row.id,revision:row.revision,profileId:row.profile_id,disk:path,
      snapshotId:snapshot.snapshot.id,recoveryId};
    const stored=this.connection.prepare('SELECT result_json FROM native_appliance_operations WHERE id=?').get(input.operationId);
    const previous=parse(stored?.result_json)?.checkpointRestore;
    const save=phase=>this.recordOperation(input.operationId,'PENDING',{checkpointRestore:{...rowIdentity,phase}});
    if(previous){
      const {phase,...identity}=previous;
      if(canonicalJson(identity)!==canonicalJson(rowIdentity)||!['ISSUED','APPLIED'].includes(phase)||
          !(await snapshots()).some(item=>item.name===recoveryId)){
        throw Object.assign(error('APPLIANCE_DISK_RESTORE_RECOVERY_CHANGED',409),{uncertain:true,recoverySnapshot:recoveryId});
      }
      if(phase==='ISSUED'){
        const base=await readAssetLocation(assets[0],root,rootId);
        const directory=join(root,'staging');
        await mkdir(directory,{recursive:true});
        const staging=await selectedLocalPath(directory,'APPLIANCE_IMPORT_STAGE_ROOT_CHANGED');
        const witness=join(staging,'restore-witness-'+randomUUID()+'.qcow2');
        try{
          await stageIndependentQemuCopy({overlay:path,base,destination:witness,virtual:assets[0].virtual_length,snapshot:snapshot.snapshot.id});
          await runTool(executable,['compare','-f','qcow2','-F','qcow2',path,witness],{timeout:3600000});
        }catch(cause){
          throw Object.assign(error('APPLIANCE_DISK_RESTORE_EFFECT_UNCONFIRMED',409),{cause,uncertain:true,recoverySnapshot:recoveryId});
        }finally{await unlink(witness).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});}
        save('APPLIED');
      }
    }else{
      if(!(await snapshots()).some(item=>item.name===recoveryId)){
        await runTool(executable,['snapshot','-c',recoveryId,path],{timeout:120000});
      }
      if(!(await snapshots()).some(item=>item.name===recoveryId))
        throw Object.assign(error('APPLIANCE_DISK_RESTORE_RECOVERY_UNCONFIRMED',409),{uncertain:true,recoverySnapshot:recoveryId});
      save('ISSUED');
      try{await runTool(executable,['snapshot','-a',snapshot.snapshot.id,path],{timeout:120000});}
      catch(cause){throw Object.assign(cause,{uncertain:true,recoverySnapshot:recoveryId});}
      save('APPLIED');
    }
    return finalize({restoredSnapshot:snapshot.snapshot.id,recoverySnapshot:recoveryId,scope:'DISK_ONLY'});
  }

  async diskCopy(action,row,input) {
    if(row.run_id!==input.runId)throw error('APPLIANCE_DISK_COPY_RUN_MISMATCH',409);
    if(row.state!=='STOPPED'||this.active.has(row.id))throw error('APPLIANCE_DISK_COPY_REQUIRES_STOPPED_INSTANCE',409);
    const profile=this.profile(row.profile_id),assets=this.assets(profile.id),base=assets[0];
    if(action==='clone-disk'&&profile.engine==='qemu'&&assets.length>1&&assets.length<=8&&assets.every(asset=>asset.format!=='iso')){
      return this.cloneStoppedDiskSet(row,profile,assets,input);
    }
    if(profile.engine!=='qemu'||assets.length!==1||base.format==='iso')throw error('APPLIANCE_DISK_COPY_SINGLE_QEMU_DISK_REQUIRED');
    const clone=action!=='export-disk';
    if(clone&&!validName(input.name))throw error('APPLIANCE_INSTANCE_NAME_INVALID');
    const snapshot=action==='clone-snapshot'?this.snapshots(input.runId,row.id).find(item=>item.operationId===input.snapshotOperationId):null;
    if(action==='clone-snapshot'&&!snapshot)throw error('APPLIANCE_DISK_SNAPSHOT_SOURCE_MISMATCH',409);
    const {root,rootId}=await this.storage(), basePath=await readAssetLocation(base,root,rootId);
    const cloneSource='qemu:clone:'+row.id+':'+input.operationId;
    if(snapshot){
      const existing=this.connection.prepare('SELECT * FROM native_appliance_profiles WHERE source_key=?').get(cloneSource);
      if(existing){
        const [asset]=this.assets(existing.id),specification=parse(existing.specification_json),provenance=specification.descriptor;
        if(!asset||provenance?.kind!=='LINKED_IMMUTABLE_CHECKPOINT'||provenance.snapshotId!==snapshot.id) {
          throw error('APPLIANCE_DISK_SNAPSHOT_SOURCE_MISMATCH',409);
        }
        const path=await readAssetLocation(asset,root,rootId),digest=parse(asset.source_json).digest;
        if(await artifactDigest(path)!==digest)throw error('APPLIANCE_CLONE_ASSET_CONTENT_MISMATCH',409);
        const {kind,...identity}=provenance;
        return {profile:{id:existing.id,revision:existing.revision,engine:existing.engine,assetIds:[asset.id]},
          clone:{...identity,assetId:asset.id,digest,scope:kind},recovered:true};
      }
    }
    const overlay=join(root,'instances',row.id,'drive-0.qcow2');
    const exactOverlay=await realpath(overlay).catch(cause=>{
      if(cause.code==='ENOENT')throw error('APPLIANCE_DISK_COPY_NOT_BOOTED',409);throw cause;
    });
    if(exactOverlay!==overlay)throw error('APPLIANCE_DISK_COPY_OVERLAY_PATH_CHANGED',409);
    const staging=join(root,'staging');await mkdir(staging,{recursive:true});
    const temporary=join(staging,'disk-copy-'+randomUUID()+'.qcow2');
    try{
      const copy=await stageIndependentQemuCopy({overlay,base:basePath,destination:temporary,virtual:base.virtual_length,snapshot:snapshot?.id});
      const provenance={runId:row.run_id,instanceId:row.id,revision:row.revision,baseAssetId:base.id,
        ...(snapshot?{snapshotOperationId:snapshot.operationId,snapshotId:snapshot.id}:{})};
      if(!clone){
        const target=join(root,'exports',randomUUID()+'.qcow2');await mkdir(dirname(target),{recursive:true});
        await rename(temporary,target);
        return {disk:{...copy,...provenance,path:target,scope:'STANDALONE_DISK_ONLY'}};
      }
      const publish=this.importQueue.then(async()=>{
        const id=this.assetIdentity(digest(['qcow2','qcow2',copy.digest]),{rootId,externalPath:null,format:'qcow2'});
        const locator=join('images',id,'base.qcow2'), target=join(root,locator);
        const existing=await stat(target).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
        if(existing){
          if(!existing.isFile()||await realpath(target)!==target||await artifactDigest(target)!==copy.digest)throw error('APPLIANCE_CLONE_ASSET_CONTENT_MISMATCH',409);
        }else{
          await mkdir(dirname(target),{recursive:true});await rename(temporary,target);
        }
        const stored=existing??await stat(target);
        const {name,source,descriptor,variant,portableFirmware,...specification}=profile.specification;
        const result=this.connection.transaction(()=>this.keepProfile({engine:'qemu',name:input.name.trim(),
          sourceKey:cloneSource,revision:row.revision,profile:specification,
          native:{kind:snapshot?'LINKED_IMMUTABLE_CHECKPOINT':'FULL_DISK_CLONE',...provenance}},[{...copy,id,rootId,locator,
            source:{...provenance,sourceDigest:copy.digest,digest:copy.digest,modified:stored.mtimeMs}}]));
        return {profile:result,id};
      });
      this.importQueue=publish.catch(()=>{});
      const {profile:cloned,id}=await publish;
      return {profile:cloned,clone:{...provenance,assetId:id,digest:copy.digest,
        scope:snapshot?'LINKED_IMMUTABLE_CHECKPOINT':'FULL_DISK_ONLY'}};
    }finally{
      await unlink(temporary).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});
    }
  }

  async cloneStoppedDiskSet(row,profile,assets,input){
    if(!validName(input.name))throw error('APPLIANCE_INSTANCE_NAME_INVALID');
    const {root,rootId}=await this.storage();
    const sourceKey='qemu:clone:'+row.id+':'+input.operationId;
    const provenance={kind:'STOPPED_DISK_SET_CLONE',runId:row.run_id,instanceId:row.id,revision:row.revision,
      baseAssetIds:assets.map(asset=>asset.id)};
    const existing=this.connection.prepare('SELECT * FROM native_appliance_profiles WHERE source_key=?').get(sourceKey);
    if(existing){
      const configuration=parse(existing.specification_json),copies=this.assets(existing.id);
      if(canonicalJson(configuration.descriptor)!==canonicalJson(provenance)||copies.length!==assets.length)
        throw error('APPLIANCE_CLONE_PROFILE_IDENTITY_CHANGED',409);
      if(configuration.portableFirmware)await readManagedFirmwareSeed(root,rootId,configuration.portableFirmware);
      for(const asset of copies){
        const path=await readAssetLocation(asset,root,rootId);
        if(await artifactDigest(path)!==parse(asset.source_json).digest)throw error('APPLIANCE_CLONE_ASSET_CONTENT_MISMATCH',409);
      }
      return {profile:{id:existing.id,revision:existing.revision,engine:existing.engine,assetIds:copies.map(asset=>asset.id)},
        clone:provenance,recovered:true};
    }
    const specification=portableQemuProfile(profile.specification,assets.length);
    const working=await selectedLocalPath(join(root,'instances',row.id),'APPLIANCE_DISK_COPY_OVERLAY_PATH_CHANGED');
    const stageRoot=join(root,'staging');
    await mkdir(stageRoot,{recursive:true});
    if(await realpath(stageRoot)!==stageRoot)throw error('APPLIANCE_IMPORT_STAGE_ROOT_CHANGED',409);
    const directory=await mkdtemp(join(stageRoot,'clone-set-'));
    try{
      const before=specification.firmware==='uefi'?await capturePortableFirmware(working,0,profile.specification.portableFirmware):null;
      const copies=[];
      for(const asset of assets){
        const base=await readAssetLocation(asset,root,rootId);
        const overlay=join(working,'drive-'+asset.slot+'.qcow2');
        if(await realpath(overlay)!==overlay)throw error('APPLIANCE_DISK_COPY_OVERLAY_PATH_CHANGED',409);
        const temporary=join(directory,'drive-'+asset.slot+'.qcow2');
        const copy=await stageIndependentQemuCopy({base,overlay,destination:temporary,virtual:asset.virtual_length});
        copies.push({temporary,copy,slot:asset.slot});
      }
      if(before){
        const after=await capturePortableFirmware(working,0,profile.specification.portableFirmware);
        if(after.state.digest!==before.state.digest)throw error('APPLIANCE_PORTABLE_LAB_FIRMWARE_STATE_CHANGED',409);
        await writeFile(join(directory,before.state.file),before.data,{flag:'wx',flush:true});
        specification.portableFirmware=await stagePortableFirmwareSeed(directory,before.state,root,rootId);
      }
      const publish=this.importQueue.then(async()=>{
        const admitted=[];
        for(const {temporary,copy,slot} of copies){
          const id=this.assetIdentity(digest(['qcow2','qcow2',copy.digest]),{rootId,externalPath:null,format:'qcow2'});
          const locator=join('images',id,'base.qcow2'),target=join(root,locator);
          await mkdir(dirname(target),{recursive:true});
          if(await realpath(dirname(target))!==dirname(target))throw error('APPLIANCE_ASSET_IDENTITY_CHANGED',409);
          let reused=false;
          try{await link(temporary,target);}catch(cause){if(cause.code!=='EEXIST')throw cause;reused=true;}
          const info=await lstat(target);
          if(!info.isFile()||await realpath(target)!==target||info.size!==copy.bytes||
              reused&&await artifactDigest(target)!==copy.digest)throw error('APPLIANCE_CLONE_ASSET_CONTENT_MISMATCH',409);
          admitted.push({...copy,id,rootId,locator,source:{baseAssetId:assets[slot].id,sourceDigest:copy.digest,
            digest:copy.digest,modified:info.mtimeMs}});
        }
        return this.connection.transaction(()=>this.keepProfile({engine:'qemu',name:input.name.trim(),sourceKey,
          revision:row.revision,profile:specification,native:provenance},admitted));
      });
      this.importQueue=publish.catch(()=>{});
      return {profile:await publish,clone:provenance};
    }finally{
      if(await realpath(directory)!==directory)throw error('APPLIANCE_IMPORT_STAGE_OWNER_CHANGED',409);
      await rm(directory,{recursive:true});
    }
  }

  async inspectStoppedDisks(row,input){
    if(row.run_id!==input.runId)throw error('APPLIANCE_DISK_COPY_RUN_MISMATCH',409);
    if(row.state!=='STOPPED'||this.active.has(row.id)||this.profile(row.profile_id).engine!=='qemu')
      throw error('APPLIANCE_DISK_COPY_REQUIRES_STOPPED_INSTANCE',409);
    const {root,rootId}=await this.storage();
    const assets=this.assets(row.profile_id).filter(asset=>asset.format!=='iso');
    if(!assets.length)throw error('APPLIANCE_QEMU_DISK_REQUIRED',409);
    const disks=await Promise.all(assets.map(async asset=>{
      const base=await readAssetLocation(asset,root,rootId);
      const overlay=await selectedLocalPath(join(root,'instances',row.id,'drive-'+asset.slot+'.qcow2'),'APPLIANCE_DISK_COPY_OVERLAY_PATH_CHANGED');
      const observed=await inspectQemuOverlay({base,overlay,virtual:asset.virtual_length});
      return {slot:asset.slot,assetId:asset.id,...observed};
    }));
    const capacity=await statfs(root,{bigint:true});
    return {instanceId:row.id,revision:row.revision,disks,storage:{rootId,availableBytes:String(capacity.bavail*capacity.bsize)}};
  }

  exportPortableLab(input,signal) {
    const run=this.readRun(input.binding);
    if(input.binding.surface!=='labs'||run.sourceLatest.mode!=='NATIVE_DEVICE'||run.run.lifecycle!=='STOPPED'||run.run.pending){
      throw error('APPLIANCE_PORTABLE_LAB_STOPPED_NATIVE_RUN_REQUIRED',409);
    }
    const devices=this.devices(run.runId);
    if(!devices.length||devices.length!==run.devices.length||devices.some(device=>device.state!=='STOPPED'||
        device.engine!=='qemu'||this.lifecycle.has(device.id)||device.revision!==input.deviceRevisions?.[device.id])){
      throw error('APPLIANCE_PORTABLE_LAB_STOPPED_QEMU_DEVICES_REQUIRED',409);
    }
    const job=Promise.resolve().then(()=>this.writePortableLab(run,devices,input,signal)).finally(()=>{
      for(const device of devices)this.lifecycle.delete(device.id);
    });
    for(const device of devices)this.lifecycle.set(device.id,job);
    return job;
  }

  portableLabLinks(runId,devices) {
    const byId=new Map(devices.map(device=>[device.id,device.nodeId]));
    return this.links(runId).map(link=>{
      if(link.kind!=='cable'||link.medium!=='ethernet'||link.ports.length!==2||
          link.ports.some(port=>port.vlanMode!=='transparent'))throw error('APPLIANCE_PORTABLE_LAB_ETHERNET_CABLE_REQUIRED');
      const endpoints=link.ports.map(port=>{
        const separator=port.id.indexOf('/'),nodeId=byId.get(port.id.slice(0,separator));
        if(!nodeId)throw error('APPLIANCE_PORTABLE_LAB_ENDPOINT_UNAVAILABLE');
        return {nodeId,portId:port.id.slice(separator+1)};
      });
      return {sourceLinkId:link.id,endpoints};
    });
  }

  async writePortableLab(run,devices,input,signal) {
    const {root,rootId}=await this.storage();
    const exports=join(root,'exports');
    await mkdir(exports,{recursive:true});
    if(await realpath(exports)!==exports)throw error('APPLIANCE_PORTABLE_LAB_PATH_CHANGED');
    const directory=join(exports,'lab-'+digest(input.operationId)), name='manifest.cep-lab.json';
    const file=join(directory,name),source={runId:run.runId,definitionId:run.sourceLatest.definitionId,
      definitionRevision:run.sourceLatest.definitionRevision,definitionDigest:run.sourceLatest.definitionDigest};
    const recovered=await stat(directory).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
    if(recovered){
      const result=await readPortableLab(file);
      if(canonicalJson(result.bundle.source)!==canonicalJson(source))throw error('APPLIANCE_PORTABLE_LAB_EXPORT_IDENTITY_CHANGED');
      for(const disk of result.bundle.devices.flatMap(device=>device.disks)){
        if(await artifactDigest(join(directory,disk.file))!==disk.digest)throw error('APPLIANCE_PORTABLE_LAB_DISK_CHANGED');
      }
      return {file,manifestDigest:result.manifestDigest,source,deviceCount:result.bundle.devices.length,recovered:true};
    }
    const links=this.portableLabLinks(run.runId,devices),staging=await mkdtemp(join(exports,'.lab-'));
    let published=false;
    try{
      const entries=[];
      for(const [deviceIndex,device] of devices.entries()){
        signal.throwIfAborted();
        const profile=this.profile(device.profileId),assets=this.assets(device.profileId),disks=[];
        const cwd=join(root,'instances',device.id);
        const firmware=profile.specification.firmware==='uefi'?await capturePortableFirmware(cwd,deviceIndex,profile.specification.portableFirmware):null;
        if(!assets.length||assets.length>8||assets.some(asset=>asset.format==='iso')){
          throw error('APPLIANCE_PORTABLE_LAB_WRITABLE_DISKS_REQUIRED');
        }
        const specification=portableQemuProfile(profile.specification,assets.length);
        for(const asset of assets){
          const base=await readAssetLocation(asset,root,rootId);
          const overlay=join(root,'instances',device.id,'drive-'+asset.slot+'.qcow2');
          if(await realpath(overlay)!==overlay)throw error('APPLIANCE_PORTABLE_LAB_OVERLAY_CHANGED');
          const file=portableDiskName(deviceIndex,asset.slot);
          const copy=await stageIndependentQemuCopy({base,overlay,destination:join(staging,file),virtual:asset.virtual_length,signal});
          disks.push({file,digest:copy.digest,bytes:copy.bytes,virtual:copy.virtual});
        }
        if(firmware){
          const final=await capturePortableFirmware(cwd,deviceIndex,profile.specification.portableFirmware);
          if(canonicalJson(final.state)!==canonicalJson(firmware.state))throw error('APPLIANCE_PORTABLE_LAB_FIRMWARE_STATE_CHANGED');
          await writeFile(join(staging,firmware.state.file),firmware.data,{flag:'wx',flush:true});
        }
        entries.push({id:device.nodeId,name:device.name,sourceProfileId:profile.id,sourceProfileRevision:profile.revision,specification,disks,
          ...(firmware?{firmwareState:firmware.state}:{})});
      }
      if(canonicalJson(this.portableLabLinks(run.runId,devices))!==canonicalJson(links))throw error('APPLIANCE_PORTABLE_LAB_TOPOLOGY_CHANGED',409);
      const title=validName(input.name)?input.name.trim():source.definitionId;
      const stagedFile=join(staging,name);
      await writeFile(stagedFile,canonicalJson({schema:portableLabSchema,source,title,devices:entries,links}),{flag:'wx',flush:true});
      const ready=await readPortableLab(stagedFile);
      await rename(staging,directory);
      published=true;
      return {file,manifestDigest:ready.manifestDigest,source,deviceCount:entries.length};
    }finally{
      if(!published){
        if(await realpath(staging)!==staging)throw error('APPLIANCE_PORTABLE_LAB_PATH_CHANGED');
        await rm(staging,{recursive:true});
      }
    }
  }

  async importPortableLab(input,signal) {
    const reviewed=await readPortableLab(input.path);
    if(reviewed.manifestDigest!==input.manifestDigest)throw error('APPLIANCE_PORTABLE_LAB_REVISION_CHANGED',409);
    const {root,rootId}=await this.storage(),records=[];
    for(const disk of reviewed.bundle.devices.flatMap(device=>device.disks)){
      signal.throwIfAborted();
      if(await artifactDigest(join(dirname(reviewed.file),disk.file))!==disk.digest)throw error('APPLIANCE_PORTABLE_LAB_DISK_CHANGED');
    }
    const firmwareDevices=reviewed.bundle.devices.filter(device=>device.firmwareState);
    if(firmwareDevices.length){
      const pair=await ovmfFirmware();
      for(const device of firmwareDevices)assertPortableFirmwarePair(device.firmwareState,pair);
    }
    for(const [index,device] of reviewed.bundle.devices.entries()){
      signal.throwIfAborted();
      const portableFirmware=device.firmwareState?await stagePortableFirmwareSeed(dirname(reviewed.file),device.firmwareState,root,rootId):null;
      const plan={file:reviewed.file,descriptorDigest:reviewed.manifestDigest,engine:'qemu',format:'cep-native-lab',
        portableStandalone:true,requiresManaged:true,name:device.name,sourceKey:'cep-native-lab:'+digest([input.operationId,device.id]),
        revision:reviewed.manifestDigest,profile:{...device.specification,...(portableFirmware?{portableFirmware}:{})},native:{kind:portableLabSchema,source:reviewed.bundle.source,nodeId:device.id},
        diskFiles:device.disks.map(disk=>join(dirname(reviewed.file),disk.file)),expectedAssets:device.disks.map(disk=>disk.digest)};
      const assets=await stageImport(plan,{root,rootId,managed:true,signal,operationId:digest([input.operationId,index]),
        assetIdentity:(id,custody)=>this.assetIdentity(id,custody),assetReceipt:id=>this.admittedAssetReceipt(id)});
      if(assets.some((asset,slot)=>asset.virtual!==device.disks[slot].virtual))throw error('APPLIANCE_PORTABLE_LAB_VIRTUAL_DISK_CHANGED');
      records.push({plan,assets,device});
    }
    signal.throwIfAborted();
    const devices=this.connection.transaction(()=>records.map(({plan,assets,device})=>({id:device.id,name:device.name,
      profileId:this.keepProfile(plan,assets).id,sourceProfileId:device.sourceProfileId,sourceProfileRevision:device.sourceProfileRevision})));
    return {title:reviewed.bundle.title,source:reviewed.bundle.source,manifestDigest:reviewed.manifestDigest,devices,links:reviewed.bundle.links};
  }

  async stageStartupConfig(row,input) {
    if(row.run_id!==input.runId||row.state!=='STOPPED'||this.active.has(row.id))throw error('APPLIANCE_DYNAMIPS_STARTUP_CONFIG_REQUIRES_STOPPED_INSTANCE',409);
    const profile=this.profile(row.profile_id);
    if(profile.engine!=='dynamips'||profile.specification.platform!=='2691')throw error('APPLIANCE_DYNAMIPS_STARTUP_CONFIG_UNAVAILABLE');
    const text=input.configuration;
    if(typeof text!=='string'||!text.trim()||text.includes('\0')||Buffer.byteLength(text)>profile.specification.nvram*1024)
      throw error('APPLIANCE_DYNAMIPS_STARTUP_CONFIG_INVALID');
    const contents=Buffer.from(text.endsWith('\n')?text:text+'\n');
    const {root}=await this.storage(),cwd=join(root,'instances',row.id);
    await mkdir(cwd,{recursive:true});
    if(await realpath(cwd)!==cwd)throw error('APPLIANCE_DYNAMIPS_STARTUP_CONFIG_PATH_CHANGED',409);
    const pending=dynamipsStartupPath(cwd),temporary=pending+'-'+randomUUID();
    await writeFile(temporary,contents,{mode:0o600,flag:'wx'});
    try{await rename(temporary,pending);}finally{await unlink(temporary).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});}
    this.update(row,'STOPPED',null);
    return {instance:this.describe(this.instance(row.id)),startup:{state:'STAGED_FOR_NEXT_START',digest:createHash('sha256').update(contents).digest('hex')}};
  }

  async verifiedDiskExport(operationId,runId) {
    if(!validId(operationId)||!validId(runId))throw error('APPLIANCE_DISK_COPY_RUN_MISMATCH',409);
    const receipt=this.connection.prepare("SELECT result_json FROM native_appliance_operations WHERE id=? AND kind='export-disk' AND state='COMMITTED'").get(operationId);
    const disk=parse(receipt?.result_json)?.disk;
    if(disk?.runId!==runId)throw error('APPLIANCE_DISK_EXPORT_NOT_FOUND',404);
    const {root}=await this.storage();
    if(dirname(disk.path)!==join(root,'exports')||await realpath(disk.path)!==disk.path||
        await artifactDigest(disk.path)!==disk.digest)throw error('APPLIANCE_DISK_EXPORT_IDENTITY_CHANGED',409);
    return disk;
  }

  async start(row,operationId=null) {
    const profile = this.profile(row.profile_id);
    const {root,rootId} = profile.engine === 'docker' ? {} : await this.storage();
    const assets = await Promise.all(this.assets(profile.id).map(async asset => ({
      format:asset.format,path:await readAssetLocation(asset,root,rootId),managed:asset.root_id!==null,
      virtual:asset.virtual_length,root,rootId:asset.root_id,locator:asset.locator,digest:parse(asset.source_json)?.digest,
    })));
    const firmwareSeed=profile.specification.portableFirmware?await readManagedFirmwareSeed(root,rootId,profile.specification.portableFirmware):null;
    const reservation = ['qemu','dynamips'].includes(profile.engine) ? profile.specification.memMiB * 1024 ** 2 : 0;
    if (reservation && reservation + this.pendingMemoryBytes > freemem() - 256 * 1024 ** 2) {
      throw error('APPLIANCE_HOST_MEMORY_UNAVAILABLE');
    }
    const epoch = randomUUID();
    this.update(row,'STARTING',profile.engine==='qemu'?{epoch,engine:'qemu',launchProtocol:'CEP_QEMU_RECONNECT_V1',
      storageRootId:rootId,profileRevision:profile.revision,startOperationId:operationId,startExpectedRevision:row.revision}:
      profile.engine==='docker'?{epoch,engine:'docker',launchProtocol:'CEP_DOCKER_RECONNECT_V1',profileRevision:profile.revision,
        startOperationId:operationId,startExpectedRevision:row.revision}:{epoch});
    this.pendingMemoryBytes += reservation;
    let live;
    try {
      if (profile.engine === 'docker') {
        const image = profile.specification.dockerImage;
        if (!image) throw error('APPLIANCE_DOCKER_IMAGE_REQUIRED');
        const authored=parse(row.binding_json);
        const launch=await prepareNativeDockerLaunch({...image,name:'cep-device-' + row.id},authored,epoch);
        this.recordDockerLaunch(row,epoch,launch);
        const container=await dispatchNativeDockerLaunch(launch,authored,receipt=>this.recordDockerLaunch(row,epoch,receipt));
        const relayToken=image.relayImageId?digest([epoch,'relay-start']):null;
        this.update(row,'STARTING',{...parse(this.instance(row.id).runtime_json),container,relayToken});
        let relay,session,ports=[];
        try{
          if(image.relayImageId)relay=await openDockerFabric(container,image,row,authored.networkAddress,{epoch,token:relayToken});
          session=await this.terminal.openContainer(container,authored);
          if(relay?.closed)throw error('APPLIANCE_DOCKER_TAP_CLOSED_BEFORE_ATTACH');
          ports=relay?[this.fabric.attachStream(row.id,'eth0',relay)]:[];
          live={session,container,ports,relay,relayToken,binding:{instanceId:row.id,runId:row.run_id,epoch}};
        }catch(error){
          for(const port of ports)this.fabric.removePort(port);
          if(session)await this.terminal.close(session.id).then(({cleanup})=>{if(!cleanup.exited)error.uncertain=true;}).catch(()=>{error.uncertain=true;});
          if(relay)await relay.stop().catch(()=>{error.uncertain=true;});
          // The actual container has been started and recorded. A failed
          // presentation/relay attach must not stop or recreate the workload.
          error.uncertain=true;
          throw error;
        }
      } else {
        let vpcsMacIndex;
        if(profile.engine==='vpcs'){
          vpcsMacIndex=this.connection.prepare("SELECT count(*) AS total FROM native_appliance_instances i JOIN native_appliance_profiles p ON p.id=i.profile_id WHERE i.run_id=? AND p.engine='vpcs' AND i.rowid<(SELECT rowid FROM native_appliance_instances WHERE id=?)")
            .get(row.run_id,row.id).total;
          if(vpcsMacIndex>255)throw error('APPLIANCE_VPCS_RUN_MAC_SPACE_EXHAUSTED',409);
        }
        live = await startEngine({instance:row,engine:profile.engine,specification:profile.specification,root,assets,
          terminal:this.terminal,fabric:this.fabric,epoch,vpcsMacIndex,firmwareSeed,
          ...(profile.engine==='qemu'?{recordLaunch:launch=>this.recordQemuLaunch(row,epoch,launch)}:{})});
        live.binding = live.session.deviceBinding;
      }
      live.displayQueue = Promise.resolve();
      live.heldKeys = new Set();
      live.heldButtons = new Set();
      this.active.set(row.id,live);
      const current = this.terminal.session(live.session.id);
      if (!current || ['unavailable','completed'].includes(current.state)) throw error('APPLIANCE_ENGINE_EXIT_BEFORE_ATTACH');
      const runtime={...(['qemu','docker'].includes(profile.engine)?parse(this.instance(row.id).runtime_json):{}),epoch,sessionId:current.id,processId:current.processId,
        executable:live.toolPath ?? null,startedAt:current.createdAt,engine:profile.engine,qmp:live.features ?? null,
        ...(live.container ? {container:live.container,relayToken:live.relayToken??null,...(live.relay?{relay:live.relay.receipt}:{})} : {}),...(live.startup?{startup:live.startup}:{}),
        ...(live.firmware?{firmware:live.firmware}:{}),
        ...(live.consoleEndpoint ? {consoleEndpoint:live.consoleEndpoint} : {}),...(live.nativeLaunch?{nativeLaunch:live.nativeLaunch}:{})};
      return this.connection.transaction(()=>{
        this.update(row,'RUNNING',runtime);
        const result={instance:this.describe(this.instance(row.id))};
        // Direct start acknowledgement is atomic with the new RUNNING revision.
        if(['qemu','docker'].includes(profile.engine)&&operationId)this.recordOperation(operationId,'COMMITTED',{ok:true,operationId,...result});
        return result;
      });
    } catch (e) {
      if(live?.container){
        if(live.relay)await live.relay.stop().catch(()=>{});
        await this.terminal.close(live.session.id).catch(()=>{});
        if(this.active.get(row.id)===live)this.clearLive(row.id,live);
        else for(const port of live.ports)this.fabric.removePort(port);
        e.uncertain=true;
        this.update(row,'UNRECONCILED',parse(this.instance(row.id).runtime_json));
      }else if (live) await this.stop(row,live);
      else if (!e.uncertain) this.update(row,'STOPPED',null);
      else if(profile.engine==='docker'&&parse(this.instance(row.id).runtime_json)?.launchProtocol==='CEP_DOCKER_RECONNECT_V1')this.update(row,'UNRECONCILED',parse(this.instance(row.id).runtime_json));
      else if(profile.engine==='qemu')this.update(row,'UNRECONCILED',parse(this.instance(row.id).runtime_json));
      else if(Number.isSafeInteger(e.processId))this.update(row,'UNRECONCILED',{epoch,engine:profile.engine,processId:e.processId});
      throw e;
    } finally {
      this.pendingMemoryBytes -= reservation;
    }
  }

  async stop(row,live) {
    this.update(row,'STOPPING',parse(this.instance(row.id).runtime_json));
    await this.releaseDisplay(live).catch(() => {});
    let exited;
    if (live.container) {
      if(live.relay)await live.relay.stop();
      await stopLocalDockerTarget(live.container);
      exited = true;
    } else if (live.qmp) {
      if (live.child.exitCode === null && live.child.signalCode === null) {
        void live.qmp.call('quit').catch(() => {});
      }
      exited = !!(live.waitStopped?await live.waitStopped(9000):await Promise.race([live.stopped,delay(9000,null,{ref:false})]));
    } else {
      exited = (await this.terminal.close(live.session.id)).cleanup.exited;
    }
    if (!exited) {
      this.update(row,'UNRECONCILED',parse(this.instance(row.id).runtime_json));
      throw Object.assign(error('APPLIANCE_STOP_ACK_UNCERTAIN',409),{uncertain:true});
    }
    if (this.active.get(row.id) === live) this.clearLive(row.id,live);
    if (this.instance(row.id).state !== 'STOPPED') this.update(row,'STOPPED',null);
  }

  terminalExited({sessionId}) {
    const live = [...this.active.values()].find(item => item.session.id === sessionId);
    if (!live) return;
    if (live.container) return;
    const id = live.binding.instanceId;
    if (live.child?.exitCode === null && live.child.signalCode === null) return;
    this.clearLive(id,live);
    this.update(this.instance(id),'STOPPED',null);
  }

  clearLive(id,live) {
    this.retireDisplayCustody(live);
    this.active.delete(id);
    live.disposeChannels?.();
    for (const port of live.ports) this.fabric.removePort(port);
  }

  connect(input,{project=true}={}) {
    const {linkId,kind,endpoints,runId} = input;
    if (!validId(linkId) || !validId(runId) || !['cable','switch','hub'].includes(kind) ||
        !Array.isArray(endpoints) || endpoints.length < 2 || (kind === 'cable' && endpoints.length !== 2)) {
      throw error('APPLIANCE_LINK_INTENT_INVALID');
    }
    const unique = new Set(),media = new Set();
    this.connection.transaction(() => {
      const current = this.connection.prepare('SELECT * FROM native_appliance_links WHERE id=?').get(linkId);
      if (current && (current.run_id !== runId || current.revision !== input.expectedRevision || this.fabric.descriptor(linkId)?.capture)) {
        throw error('APPLIANCE_LINK_REVISION_OR_CAPTURE_CONFLICT',409);
      }
      for (const endpoint of endpoints) {
        const row = this.instance(endpoint.instanceId);
        const spec = this.profile(row.profile_id).specification;
        const port=spec.ports.find(port=>port.id===endpoint.portId);
        if (row.run_id !== runId || !port) throw error('APPLIANCE_LINK_WRONG_PORT_OR_RUN');
        media.add(port.medium??'ethernet');
        const key = row.id + '/' + endpoint.portId;
        const mode = endpoint.vlanMode ?? 'transparent';
        if (unique.has(key) || !['transparent','access','trunk'].includes(mode) ||
            (mode === 'access' && (!Number.isSafeInteger(endpoint.vlan) || endpoint.vlan < 1 || endpoint.vlan > 4094)) ||
            (kind !== 'switch' && mode !== 'transparent') ||
            (kind === 'switch' && mode === 'transparent' && endpoints.some(port => (port.vlanMode ?? 'transparent') !== 'transparent'))) {
          throw error('APPLIANCE_LINK_PORT_OR_VLAN_INVALID');
        }
        const occupied = this.connection.prepare('SELECT link_id FROM native_appliance_link_ports WHERE instance_id=? AND port_id=?').get(row.id,endpoint.portId);
        if (occupied && occupied.link_id !== linkId) throw error('APPLIANCE_PORT_ALREADY_CONNECTED',409);
        unique.add(key);
      }
      if(media.size!==1||media.has('serial')&&kind!=='cable')throw error('APPLIANCE_LINK_MEDIA_MISMATCH');
      if (current) {
        this.connection.prepare('DELETE FROM native_appliance_link_ports WHERE link_id=?').run(linkId);
        this.connection.prepare('UPDATE native_appliance_links SET kind=?,revision=revision+1 WHERE id=?').run(kind,linkId);
      } else {
        this.connection.prepare('INSERT INTO native_appliance_links(id,run_id,kind) VALUES(?,?,?)').run(linkId,runId,kind);
      }
      for (const port of endpoints) {
        this.connection.prepare('INSERT INTO native_appliance_link_ports(instance_id,port_id,link_id,run_id,vlan_mode,vlan) VALUES(?,?,?,?,?,?)')
          .run(port.instanceId,port.portId,linkId,runId,port.vlanMode ?? 'transparent',port.vlan ?? null);
      }
    });
    if(project){
      this.projectLink(linkId);
      return {link:this.links(runId).find(link => link.id === linkId)};
    }
  }

  async disconnect(input) {
    const row = this.connection.prepare('SELECT * FROM native_appliance_links WHERE id=?').get(input.linkId);
    if (!row || row.run_id !== input.runId || row.revision !== input.expectedRevision) throw error('APPLIANCE_LINK_REVISION_CONFLICT',409);
    if (this.fabric.descriptor(row.id)?.capture) throw error('APPLIANCE_CAPTURE_ACTIVE',409);
    this.connection.prepare('DELETE FROM native_appliance_links WHERE id=? AND revision=?').run(row.id,row.revision);
    await this.projectLink(row.id);
    return {linkId:row.id, removed:true};
  }

  async capture(action,input) {
    const row = this.connection.prepare('SELECT * FROM native_appliance_links WHERE id=?').get(input.linkId);
    if (!row || row.run_id !== input.runId || row.revision !== input.expectedRevision) throw error('APPLIANCE_LINK_REVISION_CONFLICT',409);
    if (action === 'capture-cancel') {
      const capture = await this.fabric.stopCapture(row.id);
      await unlink(capture.path);
      return {cancelled:true,runId:row.run_id,linkId:row.id,linkRevision:row.revision};
    }
    if (action === 'capture-stop') {
      const capture = await this.fabric.stopCapture(row.id);
      return {capture:{...capture,digest:await artifactDigest(capture.path),runId:row.run_id,linkId:row.id,linkRevision:row.revision}};
    }
    if(!this.fabric.descriptor(row.id)?.ports.some(port=>port.attached))throw error('APPLIANCE_CAPTURE_LINK_INACTIVE',409);
    // Capture the exact projected link before storage/capacity awaits. The
    // same ID and revision may belong to a replacement after disconnect.
    const captureTarget=this.fabric.captureTarget(row.id);
    const limit = input.maxBytes ?? 64 * 1024 * 1024;
    if (!Number.isSafeInteger(limit) || limit < 4096) throw error('APPLIANCE_CAPTURE_BUDGET_INVALID');
    const {root} = await this.storage();
    const directory = join(root,'captures');
    await mkdir(directory,{recursive:true});
    const capacity=await statfs(directory,{bigint:true});
    if(capacity.bavail*capacity.bsize<BigInt(limit))throw error('APPLIANCE_CAPTURE_SPACE_INSUFFICIENT',507);
    const current=this.connection.prepare('SELECT * FROM native_appliance_links WHERE id=?').get(row.id);
    if(!current||current.run_id!==row.run_id||current.revision!==row.revision||
        this.fabric.captureTarget(row.id)!==captureTarget)
      throw error('APPLIANCE_CAPTURE_LINK_CHANGED',409);
    if(!this.fabric.descriptor(row.id)?.ports.some(port=>port.attached))throw error('APPLIANCE_CAPTURE_LINK_INACTIVE',409);
    const capture = await this.fabric.startCapture(row.id,join(directory,randomUUID() + '.pcap'),limit,captureTarget);
    return {capture};
  }

  captures(runId,{all=false}={}) {
    if(!validId(runId))throw error('APPLIANCE_CAPTURE_IDENTITY_REQUIRED');
    return this.connection.prepare(`SELECT id,result_json,changed_at FROM native_appliance_operations
      WHERE kind='capture-stop' AND state='COMMITTED' AND json_extract(result_json,'$.capture.runId')=?
      ORDER BY changed_at DESC,id DESC LIMIT ?`).all(runId,all?-1:64).map(row=>{
        const {linkId,linkRevision,packets,digest,error,limited,dropped}=parse(row.result_json).capture;
        const state=error?'WRITE_FAILED':limited?'LIMIT_REACHED':dropped?'DROPPED_FRAMES':'COMPLETE';
        return {id:row.id,linkId,linkRevision,packets,digest,finishedAt:row.changed_at,state};
      });
  }

  async verifiedCapture(operationId,runId) {
    if(!validId(operationId)||!validId(runId))throw error('APPLIANCE_CAPTURE_IDENTITY_REQUIRED');
    const receipt=this.connection.prepare("SELECT result_json FROM native_appliance_operations WHERE id=? AND kind='capture-stop' AND state='COMMITTED'")
      .get(operationId);
    const capture=parse(receipt?.result_json)?.capture;
    if(capture?.runId!==runId)throw error('APPLIANCE_CAPTURE_NOT_FOUND',404);
    const {root}=await this.storage();
    if(!capture.path.startsWith(join(root,'captures') + (process.platform==='win32'?'\\':'/')))throw error('APPLIANCE_CAPTURE_PATH_CHANGED');
    if(await artifactDigest(capture.path)!==capture.digest)throw error('APPLIANCE_CAPTURE_IDENTITY_CHANGED',409);
    return capture;
  }

  async inspectCapture(operationId,runId) {
    const capture=await this.verifiedCapture(operationId,runId);
    const executable=process.env.CEP_TSHARK || join(process.env.ProgramFiles || 'C:\\Program Files','Wireshark','tshark.exe');
    const fields=['frame.number','frame.time_relative','frame.len','eth.src','eth.dst','vlan.id','ip.src','ip.dst','_ws.col.Protocol'];
    const args=['-n','-r',capture.path,'-c','128','-T','fields',...fields.flatMap(field=>['-e',field])];
    const result=await runTool(executable,args);
    return {capture,fields,packets:result.stdout.trimEnd().split(/\r?\n/).filter(Boolean).map(line=>line.split('\t'))};
  }

  channel(input,{display = false} = {}) {
    const row = this.instance(input.instanceId);
    const live = this.active.get(row.id);
    if (!live || row.run_id !== input.runId || live.binding.epoch !== input.epoch ||this.qemuChannelBroken(live)||
        !['RUNNING','PAUSED'].includes(row.state)) throw error('APPLIANCE_CHANNEL_NOT_CURRENT',409);
    if (display && !live.qmp) throw error('APPLIANCE_DISPLAY_UNAVAILABLE');
    return live;
  }

  console(input) {
    const live = this.channel(input);
    if (live.container) throw error('APPLIANCE_CONTAINER_CONSOLE_ROUTE_REQUIRED');
    return this.terminal.session(live.session.id);
  }

  async frame(input) {
    const live = this.channel(input,{display:true});
    live.frame ??= frameOf(live,live.lastFrame?.revision).then(frame => {
      if (!frame.unchanged) live.lastFrame = frame;
      return live.lastFrame;
    }).finally(() => { live.frame = null; });
    const frame = await live.frame;
    this.channel(input,{display:true});
    return input.previous === frame.revision ? {width:frame.width,height:frame.height,revision:frame.revision,unchanged:true} : frame;
  }

  queueDisplay(live,work) {
    const task = live.displayQueue.then(work);
    live.displayQueue = task.catch(() => {});
    return task;
  }

  retireDisplayCustody(live) {
    const custody = live.displayCustody;
    live.displayCustody = null;
    custody?.retire();
  }

  openDisplayCustody(input,custody) {
    return this.sendDisplay({...input,kind:'claim'},custody);
  }

  sendDisplay(input,custody = null) {
    const live = this.channel(input,{display:true});
    if (!validId(input.attachment)) throw error('APPLIANCE_DISPLAY_ATTACHMENT_REQUIRED');
    return this.queueDisplay(live,async () => {
      this.channel(input,{display:true});
      if (input.kind === 'claim') {
        if (this.stopping || (custody && !custody.isOpen())) throw error('APPLIANCE_DISPLAY_CUSTODY_CLOSED',409);
        if (live.attachment === input.attachment) {
          if (custody) throw error('APPLIANCE_DISPLAY_ATTACHMENT_ALREADY_CLAIMED',409);
          return {claimed:true};
        }
        await this.releaseHeld(live);
        live.attachment = null;
        this.retireDisplayCustody(live);
        this.channel(input,{display:true});
        if (this.stopping || (custody && !custody.isOpen())) throw error('APPLIANCE_DISPLAY_CUSTODY_CLOSED',409);
        live.attachment = input.attachment;
        live.displayCustody = custody;
        return {claimed:true};
      }
      if (input.kind === 'release') {
        // Read back released custody for this exact channel and attachment.
        // An old owner may retry a lost response after another owner claims
        // the display; never release the newer owner's held inputs.
        if (live.attachment !== input.attachment) return {released:true,alreadyReleased:true};
        await this.releaseHeld(live);
        live.attachment = null;
        this.retireDisplayCustody(live);
        return {released:true};
      }
      if (live.attachment !== input.attachment) throw error('APPLIANCE_DISPLAY_INPUT_CUSTODY_MISMATCH',409);
      let events;
      if (input.kind === 'key' && qcodes.has(input.key) && typeof input.down === 'boolean') {
        if (input.down) live.heldKeys.add(input.key);
        events = [{type:'key',data:{down:input.down,key:{type:'qcode',data:input.key}}}];
      } else if (input.kind === 'button' && ['left','middle','right','wheel-up','wheel-down'].includes(input.button) && typeof input.down === 'boolean') {
        if (input.down) live.heldButtons.add(input.button);
        events = [{type:'btn',data:{button:input.button,down:input.down}}];
      } else if (input.kind === 'position' && [input.x,input.y].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 32767)) {
        events = [{type:'abs',data:{axis:'x',value:input.x}},{type:'abs',data:{axis:'y',value:input.y}}];
      } else {
        throw error('APPLIANCE_DISPLAY_EVENT_INVALID');
      }
      await live.qmp.call('input-send-event',{events});
      if (input.down === false) {
        if (input.kind === 'key') live.heldKeys.delete(input.key);
        if (input.kind === 'button') live.heldButtons.delete(input.button);
      }
      return {accepted:true};
    });
  }

  async releaseHeld(live) {
    const keys = [...live.heldKeys].map(key => ({type:'key',data:{down:false,key:{type:'qcode',data:key}}}));
    const buttons = [...live.heldButtons].map(button => ({type:'btn',data:{down:false,button}}));
    if (keys.length || buttons.length) await live.qmp.call('input-send-event',{events:[...keys,...buttons]});
    live.heldKeys.clear();
    live.heldButtons.clear();
  }

  releaseDisplay(live) {
    if (!live.qmp) return Promise.resolve();
    return this.queueDisplay(live,async () => {
      await this.releaseHeld(live);
      live.attachment = null;
      this.retireDisplayCustody(live);
    });
  }

  beginShutdown() {
    this.stopping = true;
    // End retained HTTP responses before server.close waits for connections.
    for (const live of this.active.values()) this.retireDisplayCustody(live);
    for (const operation of this.operations.values()) if (operation.kind === 'import') operation.controller.abort(error('APPLIANCE_IMPORT_INTERRUPTED',503));
  }

  async shutdown({restart=false}={}) {
    this.beginShutdown();
    await Promise.allSettled([...this.operations.values()].map(operation => operation.promise));
    const failures = await Promise.allSettled([...this.active].map(async ([id,live])=>{
      const row=this.instance(id);
      if(restart&&live.nativeLaunch&&['RUNNING','PAUSED'].includes(row.state)&&!this.qemuChannelBroken(live)){
        // Explicit provider restart detaches only presentation channels. The
        // exact running/paused engine and persisted epoch remain authoritative.
        await this.releaseDisplay(live);
        this.clearLive(id,live);return;
      }
      if(!restart||!live.container||row.state!=='RUNNING')return this.stop(row,live);
      if(live.relay)await live.relay.stop();
      const {cleanup}=await this.terminal.close(live.session.id);
      if(!cleanup.exited)throw error('APPLIANCE_DOCKER_CHANNEL_DETACH_UNCERTAIN',409);
      this.clearLive(id,live);
    }));
    await this.fabric.shutdown();
    if (failures.some(result => result.status === 'rejected')) throw error('APPLIANCE_SHUTDOWN_INCOMPLETE');
  }
}
