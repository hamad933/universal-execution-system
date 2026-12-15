import {createHash, randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {constants as fsConstants,createReadStream} from 'node:fs';
import {access, copyFile, link, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, stat, statfs, unlink, writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {basename, dirname, extname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {legacyQemuPcProfile,runTool,tool} from './engine-tools.mjs';
import {selectedLocalPath} from './local-path-custody.mjs';

const formats = new Map(Object.entries({'.qcow2':'qcow2', '.vmdk':'vmdk', '.vdi':'vdi',
  '.vhd':'vpc', '.vhdx':'vhdx', '.raw':'raw', '.img':'raw', '.iso':'iso', '.image':'ios', '.bin':'iou'}));
const xmlHelper = fileURLToPath(new URL('./import-descriptor.py', import.meta.url));
const hash = value => createHash('sha256').update(value).digest('hex');
const nativeSpecs = ['qemu', 'dynamips', 'docker', 'iou'];
const maxDescriptor = 4 * 1024 * 1024;
const c7200Cards = new Map([
  ['C7200-IO-2FE',{prefix:'FastEthernet',count:2,medium:'ethernet'}],
  ['PA-8T',{prefix:'Serial',count:8,medium:'serial'}],
  ['PA-GE',{prefix:'GigabitEthernet',count:1,medium:'ethernet'}],
]);

async function sourceFile(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.startsWith('\\\\') || path.slice(2).includes(':')) {
    throw Error('APPLIANCE_LOCAL_SOURCE_PATH_REQUIRED');
  }
  const actual = await realpath(path);
  if (!(await stat(actual)).isFile()) throw Error('APPLIANCE_SOURCE_FILE_REQUIRED');
  return actual;
}

export async function relativeMedia(descriptor, locator) {
  if (typeof locator !== 'string' || isAbsolute(locator) || /[:]/.test(locator) || locator.split(/[\\/]/).includes('..')) {
    throw Error('APPLIANCE_RELATIVE_MEDIA_UNSAFE');
  }
  const root = dirname(descriptor);
  const actual = await sourceFile(resolve(root, locator));
  const rel = relative(root, actual);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('APPLIANCE_RELATIVE_MEDIA_UNSAFE');
  return actual;
}

async function textDescriptor(file) {
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (info.size > maxDescriptor) throw Error('APPLIANCE_DESCRIPTOR_TOO_LARGE');
    return (await handle.readFile('utf8')).replace(/^\uFEFF/, '');
  } finally {
    await handle.close();
  }
}

export function vmx(text) {
  const options = new Map();
  for (const line of text.split(/\r?\n/)) {
    const item = line.match(/^\s*([\w.:-]+)\s*=\s*"([^"]*)"\s*$/);
    if (item) options.set(item[1].toLowerCase(), item[2]);
  }
  const disks = [...options].filter(([key, value]) =>
    /^(scsi|ide|sata|nvme)\d+:\d+\.filename$/.test(key) && /\.vmdk$/i.test(value) &&
    options.get(key.replace(/filename$/, 'present'))?.toLowerCase() !== 'false');
  if (options.get('encryption.encryptedkey')) throw Error('VMX_ENCRYPTED_STATE_UNSUPPORTED');
  const network = [...options].filter(([key, value]) => /^ethernet\d+\.present$/.test(key) && /^true$/i.test(value));
  return {name: options.get('displayname'), disks: disks.map(([, value]) => value), nicCount: network.length,
    diskSlots: disks.map(([key, locator]) => {
      const [,bus,controller,target] = /^(scsi|ide|sata|nvme)(\d+):(\d+)\.filename$/.exec(key);
      return {slot:`${bus}${controller}:${target}`,locator,bus,controller:Number(controller),target:Number(target),
        model:options.get(bus + controller + '.virtualdev') || (bus==='scsi' ? 'lsilogic' : null)};
    }),
    savedStateReference:options.get('checkpoint.vmstate') || null,
    memMiB: Number(options.get('memsize') ?? 1024), cpus: Number(options.get('numvcpus') ?? 1),
    firmware: options.get('firmware')?.toLowerCase()==='efi'?'UEFI':options.get('firmware')??'BIOS'};
}

export async function inspectMachineState(file, spec, diskFiles, provider) {
  const reference = spec.savedStateReference;
  let savedState = 'NONE_REFERENCED',statePath=null;
  if (reference) {
    try {
      statePath=await relativeMedia(file, reference);
      savedState = 'REFERENCED_FILE_PRESENT';
    } catch (cause) {
      savedState = cause.code === 'ENOENT' ? 'REFERENCED_FILE_MISSING' : 'REFERENCE_UNRESOLVED';
    }
  }
  // Advisory lock markers are meaningful only next to the actual selected
  // resource (including nested media, chain members and saved-state files).
  // A marker alone neither establishes a live holder nor permits removal.
  const groups=new Map(),lockDetails=[];
  for(const resource of [...new Set([file,...diskFiles,...(statePath?[statePath]:[])])]){
    const folder=dirname(resource);
    if(!groups.has(folder))groups.set(folder,new Map());
    groups.get(folder).set(basename(resource).toLowerCase()+'.lck',resource);
  }
  for(const [folder,selected] of groups){
    const entries=await readdir(folder);
    for(const entry of entries){
      const resource=selected.get(entry.toLowerCase());
      if(resource)lockDetails.push({resource,marker:join(folder,entry),kind:resource===file?'DEFINITION':resource===statePath?'SAVED_STATE':'MEDIA',
        ownership:'UNOBSERVED',evidence:'SELECTED_ADVISORY_MARKER'});
    }
  }
  const markerName=lock=>relative(dirname(file),lock.marker);
  const locks=lockDetails.filter(lock=>lock.kind!=='SAVED_STATE').map(markerName);
  const savedStateLocks=lockDetails.filter(lock=>lock.kind==='SAVED_STATE').map(markerName);
  return {provider, runtime:'UNOBSERVED', savedState, reference, locks,savedStateLocks,lockDetails,
    route:locks.length ? 'RESOLVE_SELECTED_SOURCE_LOCK' : 'INDEPENDENT_DISK_COPY',
    executionStateTransfer:false};
}

async function projectDependency(descriptor, kind, locators, signal) {
  for (const locator of locators) {
    try {
      const path = await relativeMedia(descriptor, locator);
      const info = await stat(path);
      if (kind === 'startup' && info.size > maxDescriptor) throw Error('GNS3_STARTUP_CONFIG_TOO_LARGE');
      return {kind,locator,bytes:info.size,state:'AVAILABLE',
        ...(kind === 'startup' ? {digest:await fingerprint(path,signal)} : {})};
    } catch (cause) {
      if (cause.code !== 'ENOENT') return {kind,locator,state:'UNRESOLVED',reason:cause.message};
    }
  }
  return {kind,locator:locators[0],state:'MISSING'};
}

async function projectDependencies(file, body, mapped, signal) {
  if (!mapped.nodes.length) return;
  const originals = new Map(body.topology.nodes.map(node => [node.node_id,node]));
  const projectsDirectory = dirname(dirname(file));
  const sharedImages = basename(projectsDirectory).toLowerCase() === 'projects' ? join(dirname(projectsDirectory),'images') : null;
  const resolvedImages = new Map();
  await Promise.all(mapped.nodes.map(async node => {
    signal?.throwIfAborted();
    const props = originals.get(node.sourceNodeId).properties ?? {};
    const files = [];
    const scoped = /^[a-f0-9-]{36}$/i.test(node.sourceNodeId);
    if (scoped && node.engine === 'dynamips' && Number.isSafeInteger(props.dynamips_id) && props.dynamips_id >= 0) {
      const config = 'i' + props.dynamips_id + '_startup-config.cfg';
      files.push(projectDependency(file,'startup',[`project-files/dynamips/${node.sourceNodeId}/configs/${config}`],signal));
    }
    if (scoped && node.engine === 'vpcs') {
      const config = typeof props.startup_script === 'string' && /^[^\\/:]+\.vpc$/i.test(props.startup_script) ? props.startup_script : 'startup.vpc';
      files.push(projectDependency(file,'startup',[`project-files/vpcs/${node.sourceNodeId}/${config}`],signal));
    }
    for (const name of [props.image,props.hda_disk_image,props.hdb_disk_image].filter(value => typeof value === 'string' && value)) {
      const locators = /[\\/:]/.test(name) ? [name] : ['project-files/images/' + name,'project-files/images/' + node.engine + '/' + name,name];
      files.push(projectDependency(file,'media',locators,signal).then(async dependency => {
        const expected = typeof props.image_md5sum === 'string' ? props.image_md5sum.toLowerCase() : '';
        if (node.engine !== 'dynamips' || name !== props.image || !/^[a-f0-9]{32}$/.test(expected)) return dependency;
        const useShared = dependency.state === 'MISSING' && sharedImages && /^[a-zA-Z0-9_.-]+\.image$/i.test(name);
        if (dependency.state !== 'AVAILABLE' && !useShared) return dependency;
        const anchor = useShared ? join(sharedImages, 'descriptor') : file;
        const locator = useShared ? 'IOS/' + name : dependency.locator;
        const key = JSON.stringify([anchor, locator, expected]);
        if (!resolvedImages.has(key)) resolvedImages.set(key,(async () => {
          const checked = useShared ? await projectDependency(anchor, 'media', [locator], signal) : dependency;
          if (checked.state !== 'AVAILABLE') return checked;
          const path = await relativeMedia(anchor,locator), md5=createHash('md5'), sha=createHash('sha256');
          await withReadCustody([path],async () => {
            for await (const bytes of createReadStream(path,{signal})) { md5.update(bytes); sha.update(bytes); }
          });
          if (md5.digest('hex') !== expected) return {...checked,state:'UNRESOLVED',reason:'GNS3_DECLARED_MEDIA_CHECKSUM_MISMATCH'};
          return {...checked,...(useShared ? {custody:'GNS3_LOCAL_IMAGE_ROOT'} : {}),digest:sha.digest('hex')};
        })());
        return resolvedImages.get(key);
      }));
    }
    if (files.length) node.dependencies = await Promise.all(files);
  }));
}

function project(body) {
  const {nodes, links} = body.topology ?? {};
  if (!Array.isArray(nodes) || !Array.isArray(links) || typeof body.project_id !== 'string') throw Error('GNS3_PROJECT_INVALID');
  const identities = new Set();
  const mapped = nodes.map(node => {
    if (typeof node.node_id !== 'string' || identities.has(node.node_id)) throw Error('GNS3_PROJECT_NODE_ID_INVALID');
    identities.add(node.node_id);
    const raw = node.properties ?? {};
    const technical = Object.fromEntries(['image','hda_disk_image','hdb_disk_image','ram','cpus','adapters','adapter_type',
      'platform','nvram','idlepc','linked_clone','usage','npe','midplane','disk0','disk1',
      'slot0','slot1','slot2','slot3','slot4','slot5','slot6'].filter(key => typeof raw[key] === 'number' ||
      typeof raw[key] === 'string' && raw[key].length <= 1200 || typeof raw[key] === 'boolean')
      .map(key => [key,raw[key]]));
    return {sourceNodeId: node.node_id, name: String(node.name ?? ''), engine: node.node_type,
      templateId: node.template_id ?? null, x: Number(node.x) || 0, y: Number(node.y) || 0,
      technical, ports: (node.ports ?? []).flatMap(port => {
        if (!Number.isSafeInteger(port.adapter_number) || !Number.isSafeInteger(port.port_number)) return [];
        return [{adapter:port.adapter_number,port:port.port_number,label:String(port.name ?? port.short_name ?? '')}];
      })};
  });
  return {projectId: body.project_id, name: body.name, nodes: mapped, links: links.map(link => {
    if (!Array.isArray(link.nodes) || link.nodes.length !== 2) throw Error('GNS3_PROJECT_LINK_INVALID');
    return {sourceLinkId: link.link_id, endpoints: link.nodes.map(end => {
      if (!identities.has(end.node_id) || !Number.isSafeInteger(end.adapter_number) || !Number.isSafeInteger(end.port_number)) {
        throw Error('GNS3_PROJECT_PORT_INVALID');
      }
      return {sourceNodeId: end.node_id, adapter: end.adapter_number, port: end.port_number, label: end.label?.text};
    })};
  })};
}

async function xmlInspection(file, stage, signal) {
  const args = [xmlHelper, file];
  if (stage) args.push(stage);
  return JSON.parse((await runTool(process.env.CEP_APPLIANCE_PYTHON || 'python', args, {
    timeout: stage ? 3600000 : 20000, signal,
  })).stdout);
}

function profileFor(options, engine) {
  const cpus = Number(options.cpus ?? 1);
  const memMiB = Number(options.memMiB ?? (engine === 'dynamips' ? 192 : 512));
  const nicCount = Number(options.nicCount ?? (engine === 'dynamips' ? 2 : 1));
  if (!Number.isSafeInteger(cpus) || cpus < 1 ||
      !Number.isSafeInteger(memMiB) || memMiB < 16 || memMiB > 1048576 ||
      !Number.isSafeInteger(nicCount) || nicCount < 0 || nicCount > 32) throw Error('APPLIANCE_PROFILE_RESOURCES_INVALID');
  const nic = options.nic ?? 'e1000';
  const firmware = String(options.firmware ?? 'BIOS').toLowerCase();
  const platform = String(options.platform ?? '2691').replace(/^c/, '');
  const nvram = Number(options.nvram ?? 256);
  const idlePc = options.idlePc ?? null;
  const ports = Array.from({length:nicCount}, (_, index) => ({
    id: engine === 'dynamips' ? '0/' + index : 'eth' + index,
    label: engine === 'dynamips' ? 'FastEthernet0/' + index : 'eth' + index,
    adapter: 0, port: index,
  }));
  const limitations = [];
  const diskWiring = engine==='qemu'&&Array.isArray(options.diskSlots)&&options.diskSlots.every(slot=>slot?.bus) ?
    options.diskSlots.map(({bus,controller,target,model})=>({bus,controller,target,model})) : null;
  if (diskWiring?.some(slot => !Number.isSafeInteger(slot.controller)||slot.controller<0||slot.controller>3||
      !Number.isSafeInteger(slot.target)||slot.target<0||slot.target>6||
      (slot.bus==='ide' ? slot.controller>1||slot.target>1 : !(slot.bus==='scsi'&&slot.model==='lsilogic')))) {
    limitations.push('APPLIANCE_QEMU_SOURCE_DISK_CONTROLLER_UNAVAILABLE');
  }
  if (engine === 'qemu' && (!['bios','uefi'].includes(firmware) || !['e1000','rtl8139','virtio-net-pci','ne2k_pci'].includes(nic))) {
    limitations.push('APPLIANCE_QEMU_HARDWARE_MAPPING_UNAVAILABLE');
  }
  if (engine === 'dynamips' && (platform !== '2691' || nicCount > 2 || !Number.isSafeInteger(nvram) ||
      nvram < 64 || nvram > 4096 || (idlePc && !/^0x[0-9a-f]{8}$/i.test(idlePc)))) {
    limitations.push('APPLIANCE_DYNAMIPS_HARDWARE_MAPPING_UNAVAILABLE');
  }
  if (engine === 'iou') limitations.push('APPLIANCE_IOU_RUNTIME_UNAVAILABLE');
  return {cpus, memMiB, nic, firmware, platform, nvram, idlePc, ports, limitations,
    ...(diskWiring ? {diskWiring} : {}),...(options.hardwarePreset?{hardwarePreset:options.hardwarePreset}:{})};
}

export async function selectGns3Device(plan,{sourceNodeId,projectRevision},signal) {
  signal?.throwIfAborted();
  if(!plan.project||plan.revision!==projectRevision)throw Error('GNS3_PROJECT_SOURCE_REVISION_CHANGED');
  const node=plan.project.nodes.find(item=>item.sourceNodeId===sourceNodeId);
  if(node?.engine!=='dynamips'||node.technical.platform!=='c7200')throw Error('GNS3_NATIVE_HARDWARE_MAPPING_UNAVAILABLE');
  const {technical}=node;
  const slots=Array.from({length:7},(_,adapter)=>({adapter,card:technical['slot'+adapter]})).filter(slot=>slot.card);
  if(technical.npe!=='npe-400'||technical.midplane!=='vxr'||slots[0]?.card!=='C7200-IO-2FE'||
      slots.some(slot=>!c7200Cards.has(slot.card))||!Number.isSafeInteger(technical.nvram)||technical.nvram<64||technical.nvram>4096||
      technical.idlepc&&!/^0x[0-9a-f]{8}$/i.test(technical.idlepc)||
      [technical.disk0,technical.disk1].some(size=>size!==undefined&&(!Number.isSafeInteger(size)||size<0||size>256))) {
    throw Error('GNS3_NATIVE_HARDWARE_MAPPING_UNAVAILABLE');
  }
  const ports=slots.flatMap(({adapter,card})=>{
    const {prefix,count,medium}=c7200Cards.get(card);
    return Array.from({length:count},(_,port)=>({id:adapter+'/'+port,adapter,port,medium,label:prefix+adapter+'/'+port}));
  });
  const connected=plan.project.links.flatMap(link=>link.endpoints).filter(endpoint=>endpoint.sourceNodeId===sourceNodeId);
  if(connected.some(endpoint=>!ports.some(port=>port.adapter===endpoint.adapter&&port.port===endpoint.port))) {
    throw Error('GNS3_NATIVE_PORT_MAPPING_UNAVAILABLE');
  }
  const media=node.dependencies?.find(dependency=>dependency.kind==='media');
  const startup=node.dependencies?.find(dependency=>dependency.kind==='startup');
  if(media?.state!=='AVAILABLE'||startup?.state!=='AVAILABLE'||!media.digest||!startup.digest)throw Error('GNS3_NATIVE_DEVICE_DEPENDENCIES_UNAVAILABLE');
  const imageAnchor=media.custody==='GNS3_LOCAL_IMAGE_ROOT'?join(dirname(dirname(dirname(plan.file))),'images','descriptor'):plan.file;
  const [image,config]=await Promise.all([relativeMedia(imageAnchor,media.locator),relativeMedia(plan.file,startup.locator)]);
  const profile=profileFor({memMiB:technical.ram,platform:'2691',nvram:technical.nvram,idlePc:technical.idlepc},'dynamips');
  return {file:plan.file,format:'gns3-device',engine:'dynamips',name:node.name,descriptorDigest:plan.descriptorDigest,
    sourceKey:'gns3-device:'+plan.project.projectId+':'+sourceNodeId,revision:plan.revision,diskFiles:[image,config],requiresManaged:true,
    expectedAssets:[media.digest,startup.digest],
    profile:{...profile,platform:'7200',ports,hardware:{slots,npe:technical.npe,midplane:technical.midplane,disk0:technical.disk0??0,disk1:technical.disk1??0}},
    native:{projectId:plan.project.projectId,sourceNodeId,sourceRevision:plan.revision}};
}

export async function inspectImport(path, options = {}, signal) {
  const file = await sourceFile(path);
  const ext = extname(file).toLowerCase();
  if(options.hardwarePreset!==undefined&&(options.hardwarePreset!==legacyQemuPcProfile||
      !['.qcow2','.raw','.img'].includes(ext)||options.diskSlots!=null||String(options.firmware??'bios').toLowerCase()!=='bios'))
    throw Error('APPLIANCE_QEMU_LEGACY_PC_REQUIRES_STANDALONE_BIOS_DISK');
  if (ext === '.gns3') {
    const text = await textDescriptor(file);
    const body = JSON.parse(text), mapped = project(body);
    await projectDependencies(file,body,mapped,signal);
    const available = mapped.nodes.flatMap(node => (node.dependencies ?? []).filter(item => item.digest)
      .map(item => [node.sourceNodeId,item.locator,item.digest]));
    return {file, format: 'gns3', descriptorDigest:hash(text),revision:hash(available.length ? JSON.stringify([text,available]) : text), project:mapped};
  }
  if (ext === '.gns3a') {
    const text = await textDescriptor(file);
    const descriptor = JSON.parse(text);
    const engine = nativeSpecs.find(kind => descriptor[kind] && typeof descriptor[kind] === 'object');
    if (!engine || typeof descriptor.appliance_id !== 'string' || typeof descriptor.name !== 'string') {
      throw Error('GNS3_APPLIANCE_DESCRIPTOR_INVALID');
    }
    const native = descriptor[engine];
    const variants = Array.isArray(descriptor.versions) && descriptor.versions.length ? descriptor.versions : [{name:'default', images:{}}];
    return {file, format: 'gns3a', engine, sourceKey: 'gns3a:' + descriptor.appliance_id,
      revision: hash(text), name: descriptor.name, descriptor,
      variants: variants.map(variant => ({
        name: String(variant.name), images: variant.images ?? {}, imageDefinitions: descriptor.images ?? [],
        profile: profileFor({cpus:native.cpus, memMiB:native.ram, nicCount:native.adapters ?? undefined,
          nic:native.adapter_type, platform:native.platform, nvram:native.nvram, idlePc:variant.idlepc}, engine),
      }))};
  }
  let profile = options;
  let diskFiles = [file];
  let archiveBytes = null;
  let sourceSpec = null;
  let sourceState = null;
  let descriptorDigest = null;
  if (['.vmx','.vbox','.ovf','.ova'].includes(ext)) {
    if (ext === '.vmx') {
      const text = await textDescriptor(file);
      descriptorDigest = hash(text);
      sourceSpec = vmx(text);
    } else {
      if (ext === '.vbox') descriptorDigest = hash(await textDescriptor(file));
      else if ((await readdir(dirname(file))).some(name => /\.lck$/i.test(name))) throw Error('APPLIANCE_SOURCE_LOCK_PRESENT');
      sourceSpec = await xmlInspection(file, null, signal);
    }
    if (!sourceSpec.disks.length) throw Error('APPLIANCE_SOURCE_DISK_REQUIRED');
    profile = {...sourceSpec, ...options, diskSlots:sourceSpec.diskSlots};
    if (ext === '.ova') {
      archiveBytes = sourceSpec.archiveBytes;
      diskFiles = sourceSpec.disks;
    } else {
      diskFiles = await Promise.all(sourceSpec.disks.map(locator => relativeMedia(file, locator)));
    }
    if (ext === '.vmx' || ext === '.vbox') sourceState = await inspectMachineState(file,sourceSpec,diskFiles,ext === '.vmx' ? 'vmware' : 'virtualbox');
  }
  const format = formats.get(ext) ?? ext.slice(1);
  const engine = format === 'ios' ? 'dynamips' : format === 'iou' ? 'iou' : 'qemu';
  if (!formats.has(ext) && !sourceSpec) throw Error('APPLIANCE_IMPORT_FORMAT_UNSUPPORTED');
  return {file, format, engine, diskFiles, archiveBytes, name: options.name || sourceSpec?.name || basename(file, ext),
    profile: profileFor(profile, engine), native: sourceSpec, requiresManaged: !!sourceSpec,
    ...(sourceState ? {sourceState,descriptorDigest} : {})};
}

async function withReadCustody(paths, work) {
  if (process.platform !== 'win32') return work();
  const script = [
    "$ErrorActionPreference='Stop'",
    '$handles=@()',
    'try {',
    '  $encoded=[Console]::ReadLine()',
    '  $json=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded))',
    '  $paths=ConvertFrom-Json -InputObject $json',
    '  foreach ($item in $paths) { $handles += [IO.File]::Open($item, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read) }',
    "  [Console]::WriteLine('LOCKED')",
    '  [Console]::Out.Flush()',
    '  [void][Console]::ReadLine()',
    '} finally { foreach ($handle in $handles) { $handle.Dispose() } }',
  ].join('\n');
  const lock = spawn('powershell.exe', ['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64')], {windowsHide:true, stdio:['pipe','pipe','pipe']});
  const exited = once(lock, 'close');
  lock.stdin.on('error', () => {});
  lock.stderr.resume();
  lock.stdin.write(Buffer.from(JSON.stringify([...new Set(paths)]),'utf8').toString('base64') + '\n');
  try {
    const response = await Promise.race([
      once(lock.stdout, 'data').then(([data]) => data.toString('utf8').trim()),
      exited.then(() => ''),
    ]);
    if (response !== 'LOCKED') throw Error('APPLIANCE_SOURCE_NOT_AVAILABLE_READ_ONLY');
    return await work();
  } finally {
    lock.stdin.end('\n');
    await exited;
  }
}

async function fingerprint(path, signal) {
  const digest = createHash('sha256');
  for await (const data of createReadStream(path, {signal})) digest.update(data);
  return digest.digest('hex');
}

export async function bindRelocatedExternalAsset(asset,requested,signal,admit){
  const custody=JSON.parse(asset.source_json);
  if(asset.root_id||!(/^[a-f0-9]{64}$/.test(custody.digest||''))||custody.chain)
    throw Error('APPLIANCE_RELINK_REQUIRES_STANDALONE_EXTERNAL_ASSET');
  const path=await selectedLocalPath(requested,'APPLIANCE_RELINK_PATH_CHANGED');
  const readStamp=async()=>{
    const info=await stat(path,{bigint:true});
    if(!info.isFile()||info.size!==BigInt(asset.byte_length))throw Error('APPLIANCE_RELINK_CONTENT_MISMATCH');
    return {device:info.dev,inode:info.ino,size:info.size,modified:info.mtimeNs,changed:info.ctimeNs};
  };
  return withReadCustody([path],async()=>{
    const original=await readStamp();
    if(await fingerprint(path,signal)!==custody.digest)throw Error('APPLIANCE_RELINK_CONTENT_MISMATCH');
    const current=await readStamp();
    if(Object.keys(original).some(key=>original[key]!==current[key])||
      await selectedLocalPath(path,'APPLIANCE_RELINK_PATH_CHANGED')!==path)throw Error('APPLIANCE_RELINK_PATH_CHANGED');
    signal?.throwIfAborted();
    // Use the same timestamp representation as the normal asset reader.
    return admit(path,(await stat(path)).mtimeMs,custody);
  });
}

export async function resolveVariantMedia(plan, variant, selected, customVariant, signal) {
  const slots = Object.entries(variant.images);
  if (!slots.length || !selected || Object.keys(selected).length !== slots.length) throw Error('APPLIANCE_EXACT_IMAGE_SLOTS_REQUIRED');
  if (customVariant !== undefined && (typeof customVariant !== 'string' || !customVariant.trim() || customVariant.length > 100)) {
    throw Error('APPLIANCE_CUSTOM_VARIANT_NAME_INVALID');
  }
  const ordered = slots.sort(([a],[b]) => a.localeCompare(b,'en',{numeric:true}));
  const files = [];
  for (const [slot,filename] of ordered) {
    const path = await sourceFile(selected[slot]);
    const info = variant.imageDefinitions.find(image => image.filename === filename);
    if (!customVariant && (basename(path).toLowerCase() !== String(filename).toLowerCase() ||
        (info?.filesize !== undefined && (await stat(path)).size !== info.filesize))) throw Error('APPLIANCE_IMAGE_SLOT_IDENTITY_MISMATCH:' + slot);
    if (!customVariant && info?.md5sum) {
      const hash = createHash('md5');
      await withReadCustody([path],async () => {
        for await (const data of createReadStream(path,{signal})) hash.update(data);
      });
      if (hash.digest('hex') !== info.md5sum.toLowerCase()) throw Error('APPLIANCE_IMAGE_SLOT_DIGEST_MISMATCH:' + slot);
    }
    files.push(path);
  }
  return {...plan,variants:null,variant:customVariant?.trim() || variant.name,
    profile:{...variant.profile,imageSlots:variant.images},diskFiles:files};
}

async function diskInfo(path, executable, signal, {allowBacking = false, declaredFormat, verifiedVmdk = null} = {}) {
  const format = declaredFormat ?? formats.get(extname(path).toLowerCase());
  if (!format) throw Error('APPLIANCE_DISK_FORMAT_UNKNOWN');
  const before = await stat(path);
  if(format==='ios'){
    const header=Buffer.alloc(16),source=await open(path,'r');
    try{
      const {bytesRead}=await source.read(header,0,header.length,0);
      if(bytesRead!==header.length||header.readUInt32BE(0)!==0x7f454c46||header[4]!==1||![1,2].includes(header[5]))
        throw Error('APPLIANCE_IOS_STANDALONE_ELF_REQUIRED');
    }finally{await source.close();}
  }
  if (['iso','ios','iou','ios-startup'].includes(format)) return {format, bytes:before.size, virtual:before.size};
  const report = JSON.parse((await runTool(executable, ['info','--output=json','-f',format,path], {signal})).stdout);
  const specific = report['format-specific']?.data;
  const backing = report['backing-filename'];
  if (report['dirty-flag'] || report.encrypted || specific?.['data-file'] ||
      (backing && !(allowBacking && format === 'qcow2') && !verifiedVmdk) ||
      (format === 'vmdk' && !verifiedVmdk && (specific?.['parent-cid'] !== 4294967295 ||
        specific?.extents?.some(extent => resolve(dirname(path), extent.filename) !== path)))) {
    throw Error('APPLIANCE_DISK_REQUIRES_COHERENT_STANDALONE_SOURCE');
  }
  if (verifiedVmdk && (!specific?.extents?.length || specific.cid !== verifiedVmdk.cid ||
      specific['parent-cid'] !== verifiedVmdk.parentCid ||
      specific.extents.some(extent => !verifiedVmdk.extentPaths.includes(resolve(dirname(path),extent.filename))))) {
    throw Error('APPLIANCE_VMDK_FORMAT_GRAPH_MISMATCH');
  }
  const virtual = report['virtual-size'];
  if (!Number.isSafeInteger(virtual) || virtual < 0) throw Error('APPLIANCE_DISK_GEOMETRY_INVALID');
  return {format, bytes: before.size, virtual,
    ...(backing ? {backing,backingFormat:report['backing-filename-format']} : {})};
}

export async function backingPath(scope, descriptor, locator) {
  if (!/^[^:]+$/.test(locator) || isAbsolute(locator) || locator.includes('\0')) {
    throw Error('APPLIANCE_DISK_CHAIN_BACKING_SELECTION_REQUIRED');
  }
  const candidate = resolve(dirname(descriptor),locator);
  const rel = relative(scope,candidate);
  if (rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)) throw Error('APPLIANCE_DISK_CHAIN_BACKING_SELECTION_REQUIRED');
  let actual;
  try { actual=await sourceFile(candidate); }
  catch (cause) {
    if (cause.code==='ENOENT') throw Error('APPLIANCE_DISK_CHAIN_BACKING_MISSING:' + basename(candidate));
    throw cause;
  }
  if (actual!==candidate) throw Error('APPLIANCE_DISK_CHAIN_BACKING_IDENTITY_CHANGED');
  return actual;
}

export async function readVmdkDescriptor(path) {
  const handle=await open(path,'r');
  let text;
  try {
    const header=Buffer.alloc(512);
    const first=await handle.read(header,0,header.length,0);
    const sparse=header.subarray(0,4).toString('ascii')==='KDMV';
    const offset=sparse?Number(header.readBigUInt64LE(28))*512:0;
    const limit=sparse?Number(header.readBigUInt64LE(36))*512:(await handle.stat()).size;
    if(first.bytesRead<48||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>1024**2||sparse&&!offset) {
      throw Error('APPLIANCE_VMDK_DESCRIPTOR_UNSUPPORTED');
    }
    const bytes=Buffer.alloc(limit);
    if((await handle.read(bytes,0,limit,offset)).bytesRead!==limit)throw Error('APPLIANCE_VMDK_DESCRIPTOR_TRUNCATED');
    text=bytes.toString('utf8').split('\0',1)[0];
  }finally{await handle.close();}
  const cid=/^CID\s*=\s*([a-f0-9]{8})\s*$/im.exec(text)?.[1];
  const parentCid=/^parentCID\s*=\s*([a-f0-9]{8})\s*$/im.exec(text)?.[1];
  const parent=/^parentFileNameHint\s*=\s*"([^"\r\n]+)"\s*$/im.exec(text)?.[1];
  if(!cid||!parentCid||(/^ffffffff$/i.test(parentCid)===Boolean(parent)))throw Error('APPLIANCE_VMDK_PARENT_DESCRIPTOR_INVALID');
  const extents=[];
  for(const line of text.split(/\r?\n/)){
    if(!/^\s*(RW|RDONLY|NOACCESS)\s/i.test(line))continue;
    const match=/^\s*(?:RW|RDONLY)\s+\d+\s+(SPARSE|FLAT)\s+"([^"\r\n]+)"(?:\s+\d+)?\s*$/i.exec(line);
    if(!match)throw Error('APPLIANCE_VMDK_EXTENT_UNSUPPORTED');
    extents.push(match[2]);
  }
  if(!extents.length||extents.length>512)throw Error('APPLIANCE_VMDK_EXTENT_COUNT_INVALID');
  return {cid:parseInt(cid,16),parentCid:parseInt(parentCid,16),parent,extents};
}

async function observedDisk(path,info) {
  const observed=await stat(path,{bigint:true});
  return {path,...info,stamp:[observed.dev,observed.ino,observed.size,observed.mtimeNs,observed.ctimeNs].join(':')};
}

async function vmdkChain(source,executable,signal) {
  const scope=dirname(source),chain=new Map(),descriptors=new Map();
  let path=source,child;
  while(path){
    signal?.throwIfAborted();
    if(descriptors.has(path)||descriptors.size>=32)throw Error('APPLIANCE_DISK_CHAIN_CYCLE_OR_DEPTH');
    const descriptor=await readVmdkDescriptor(path);
    if(child&&child.parentCid!==descriptor.cid)throw Error('APPLIANCE_VMDK_PARENT_CID_MISMATCH');
    const extentPaths=await Promise.all(descriptor.extents.map(locator=>backingPath(scope,path,locator)));
    const parent=descriptor.parent?await backingPath(scope,path,descriptor.parent):null;
    descriptors.set(path,{...descriptor,extentPaths});
    path=parent;
    child=descriptor;
  }
  for (const [file,descriptor] of descriptors) {
    const info=await diskInfo(file,executable,signal,{verifiedVmdk:descriptor});
    chain.set(file,await observedDisk(file,info));
    for(const extent of descriptor.extentPaths)if(!chain.has(extent)&&!descriptors.has(extent)){
      chain.set(extent,await observedDisk(extent,{format:'vmdk-extent',bytes:(await stat(extent)).size}));
    }
  }
  return [...chain.values()];
}

async function diskChain(source, executable, signal, allowBacking, sourceFormat) {
  if (allowBacking&&extname(source).toLowerCase()==='.vmdk') return vmdkChain(source,executable,signal);
  const chain = [];
  const visited = new Set();
  const scope = dirname(source);
  let path = source, declaredFormat=sourceFormat;
  while (path) {
    signal?.throwIfAborted();
    if (visited.has(path) || visited.size >= 32) throw Error('APPLIANCE_DISK_CHAIN_CYCLE_OR_DEPTH');
    visited.add(path);
    const info = await diskInfo(path, executable, signal, {allowBacking,declaredFormat});
    chain.push(await observedDisk(path,info));
    if (!info.backing) break;
    declaredFormat = info.backingFormat;
    if (!['qcow2','raw','vmdk','vdi','vpc','vhdx'].includes(declaredFormat)) {
      throw Error('APPLIANCE_DISK_CHAIN_BACKING_SELECTION_REQUIRED');
    }
    path=await backingPath(scope,path,info.backing);
  }
  return chain;
}

async function qemuOverlayInfo(overlay,base,virtual,executable,signal){
  const report=JSON.parse((await runTool(executable,['info','--output=json','-f','qcow2',overlay],{signal})).stdout);
  const backing=report['full-backing-filename']??report['backing-filename'];
  if(report.encrypted||report['virtual-size']!==virtual||
      !backing||await realpath(resolve(dirname(overlay),backing))!==base)throw Error('APPLIANCE_CLONE_BACKING_IDENTITY_CHANGED');
  return report;
}

// A retained instance overlay is not authority for selecting another base image.
// Ordinary starts use metadata-only identity checks. Legacy managed absolute
// paths are normalized only with exact provider asset and old-root custody.
// All metadata mutation is performed on a same-directory staged copy, so an
// interrupted repair cannot publish a partly rebased original overlay.
export async function ensureQemuOverlayBinding({overlay,asset,executable,signal}) {
  const fail=code=>Object.assign(Error(code),{code});
  const stamp=async path=>{
    const x=await lstat(path,{bigint:true});
    if(!x.isFile()||await realpath(path)!==path)throw fail('APPLIANCE_QEMU_OVERLAY_PATH_CHANGED');
    return [x.dev,x.ino,x.size,x.mtimeNs,x.ctimeNs];
  };
  const equal=(a,b)=>a.every((value,index)=>value===b[index]);
  const info=async path=>JSON.parse((await runTool(executable,['info','--output=json','-f','qcow2',path],{signal})).stdout);
  const valid=(report)=>report.format==='qcow2'&&!report.encrypted&&!report['format-specific']?.data?.['data-file']&&
    report['format-specific']?.data?.corrupt!==true&&
    (asset?.virtual==null||report['virtual-size']===asset.virtual);
  const original=await stamp(overlay),report=await info(overlay);
  if(!valid(report))throw fail('APPLIANCE_QEMU_OVERLAY_GEOMETRY_OR_FORMAT_CHANGED');
  const locator=report['backing-filename'];
  if(!asset){
    if(locator)throw fail('APPLIANCE_QEMU_INSTALLER_TARGET_BACKING_CHANGED');
    return {validated:true,standalone:true};
  }
  if(typeof locator!=='string'||!locator||report['backing-filename-format']!==asset.format)
    throw fail('APPLIANCE_QEMU_OVERLAY_BACKING_FORMAT_CHANGED');
  const previousPath=resolve(dirname(overlay),locator);
  const observed=await realpath(previousPath).catch(cause=>{
    if(['ENOENT','ENOTDIR'].includes(cause.code))return null;throw cause;
  });
  const sameBase=observed===asset.path;
  if(sameBase&&(!asset.managed||!isAbsolute(locator)))return {validated:true};
  // A legacy managed absolute reference may be repaired from an old location
  // that is still available and bears the SAME storage marker. An unavailable
  // old base has no byte proof: never guess a replacement from the filename.
  if(!asset.managed||!isAbsolute(locator))throw fail('APPLIANCE_QEMU_OVERLAY_BACKING_IDENTITY_CHANGED');
  if(!asset.rootId||typeof asset.root!=='string'||typeof asset.locator!=='string'||isAbsolute(asset.locator)||
      !/^[a-f0-9]{64}$/.test(asset.digest||'')||join(asset.root,asset.locator)!==asset.path){
    if(sameBase)return {validated:true,legacyAbsolute:true};
    throw fail('APPLIANCE_QEMU_LEGACY_BACKING_RELOCATION_PROOF_REQUIRED');
  }
  if(!observed||observed!==previousPath)throw fail('APPLIANCE_QEMU_LEGACY_BACKING_RELOCATION_PROOF_REQUIRED');
  let previousRoot=observed;
  for(const part of asset.locator.split(sep))previousRoot=dirname(previousRoot);
  if(join(previousRoot,asset.locator)!==observed)throw fail('APPLIANCE_QEMU_OVERLAY_BACKING_IDENTITY_CHANGED');
  const marker=join(previousRoot,'.cep-appliance-storage');
  const markerPath=await realpath(marker).catch(cause=>{if(['ENOENT','ENOTDIR'].includes(cause.code))return null;throw cause;});
  if(markerPath!==marker||!(await lstat(marker)).isFile()||(await readFile(marker,'utf8')).trim()!==asset.rootId)
    throw fail('APPLIANCE_QEMU_LEGACY_BACKING_ROOT_IDENTITY_CHANGED');
  if(report['dirty-flag'])throw fail('APPLIANCE_QEMU_LEGACY_BACKING_DIRTY');
  const nextLocator=relative(dirname(overlay),asset.path).replaceAll('\\','/');
  if(isAbsolute(nextLocator)||!nextLocator)throw fail('APPLIANCE_QEMU_LEGACY_BACKING_RELOCATION_PROOF_REQUIRED');
  const staged=join(dirname(overlay),'.cep-backing-'+randomUUID()+'.qcow2');
  let owned=false;
  try{
    const proof=await withReadCustody([overlay,observed,asset.path],async()=>{
      const originalNow=await stamp(overlay),oldBase=await stamp(observed),newBase=await stamp(asset.path);
      if(!equal(original,originalNow))throw fail('APPLIANCE_QEMU_OVERLAY_CHANGED_DURING_RELOCATION');
      if(await fingerprint(asset.path,signal)!==asset.digest||
          (!sameBase&&await fingerprint(observed,signal)!==asset.digest))
        throw fail('APPLIANCE_QEMU_LEGACY_BACKING_CONTENT_CHANGED');
      const file=await open(staged,'wx');owned=true;await file.close();
      // COPYFILE_FICLONE uses cheap copy-on-write on supporting filesystems;
      // otherwise this bounded one-time repair copies the stopped overlay.
      await copyFile(overlay,staged,fsConstants.COPYFILE_FICLONE);
      await runTool(executable,['rebase','-u','-f','qcow2','-F',asset.format,'-b',nextLocator,staged],{signal,timeout:120000});
      const next=await info(staged);
      if(!valid(next)||next['backing-filename']!==nextLocator||next['backing-filename-format']!==asset.format||
          JSON.stringify(next.snapshots??[])!==JSON.stringify(report.snapshots??[]))
        throw fail('APPLIANCE_QEMU_LEGACY_BACKING_REPAIR_READBACK_CHANGED');
      await runTool(executable,['check','-f','qcow2',staged],{signal,timeout:3600000});
      await runTool(executable,['compare','-f','qcow2','-F','qcow2',overlay,staged],{signal,timeout:3600000});
      const handle=await open(staged,'r+');try{await handle.sync();}finally{await handle.close();}
      return {originalNow,oldBase,newBase};
    });
    signal?.throwIfAborted();
    if(!equal(proof.originalNow,await stamp(overlay))||!equal(proof.oldBase,await stamp(observed))||
        !equal(proof.newBase,await stamp(asset.path)))throw fail('APPLIANCE_QEMU_OVERLAY_CHANGED_DURING_RELOCATION');
    await rename(staged,overlay);owned=false;
    return {validated:true,legacyAbsoluteNormalized:true};
  }finally{if(owned)await unlink(staged).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});}
}

export async function inspectQemuOverlay({overlay,base,virtual,signal}){
  const executable=await tool('image');
  return withReadCustody([overlay,base],async()=>{
    const report=await qemuOverlayInfo(overlay,base,virtual,executable,signal);
    const check=JSON.parse((await runTool(executable,['check','--output=json','-f','qcow2',overlay],{signal,timeout:120000})).stdout);
    return {format:report.format,virtualBytes:report['virtual-size'],allocatedBytes:report['actual-size'],
      dirty:report['dirty-flag']===true,checkpointCount:report.snapshots?.length??0,formatCheck:check};
  });
}

export async function stageIndependentQemuCopy({overlay,base,destination,virtual,signal,snapshot=null}) {
  const executable=await tool('image');
  return withReadCustody([overlay,base],async()=>{
    const report=await qemuOverlayInfo(overlay,base,virtual,executable,signal);
    if(report['dirty-flag'])throw Error('APPLIANCE_CLONE_BACKING_IDENTITY_CHANGED');
    if(snapshot&&(!/^cep-[a-f0-9]{32}$/.test(snapshot)||!report.snapshots?.some(item=>item.name===snapshot))) {
      throw Error('APPLIANCE_DISK_SNAPSHOT_SOURCE_MISMATCH');
    }
    const [sourceSize,baseSize,capacity]=await Promise.all([stat(overlay),stat(base),statfs(dirname(destination),{bigint:true})]);
    if(capacity.bavail*capacity.bsize<BigInt(sourceSize.size+baseSize.size+16*1024*1024))throw Error('APPLIANCE_STORAGE_CAPACITY_INSUFFICIENT');
    const selected=snapshot?['-l','snapshot.name='+snapshot]:[];
    await runTool(executable,['convert','-f','qcow2','-O','qcow2',...selected,overlay,destination],{signal,timeout:3600000});
    const copied=await diskInfo(destination,executable,signal);
    if(copied.virtual!==virtual)throw Error('APPLIANCE_CONVERSION_READBACK_MISMATCH');
    if(snapshot)await runTool(executable,['check','-f','qcow2',destination],{signal,timeout:3600000});
    else await runTool(executable,['compare','-f','qcow2','-F','qcow2',overlay,destination],{signal,timeout:3600000});
    const handle=await open(destination,'r+');
    try{await handle.sync();}finally{await handle.close();}
    return {...copied,digest:await fingerprint(destination,signal)};
  });
}

async function prepareImportStage(root,operationId) {
  const stagingRoot=join(root,'staging');await mkdir(stagingRoot,{recursive:true});
  if(await realpath(stagingRoot)!==stagingRoot)throw Error('APPLIANCE_IMPORT_STAGE_ROOT_CHANGED');
  const stage=join(stagingRoot,'import-'+hash(operationId)),claim=join(stage,'.cep-import-operation');
  try{await mkdir(stage);}catch(cause){if(cause.code!=='EEXIST')throw cause;}
  if(await realpath(stage)!==stage)throw Error('APPLIANCE_IMPORT_STAGE_PATH_CHANGED');
  const exactClaim=await realpath(claim).catch(cause=>{if(cause.code==='ENOENT')return null;throw cause;});
  if(exactClaim&&exactClaim!==claim)throw Error('APPLIANCE_IMPORT_STAGE_OWNER_CHANGED');
  const prior=exactClaim?await readFile(exactClaim,'utf8'):null;
  if(prior!==null){
    if(prior!==operationId||await realpath(claim)!==claim)throw Error('APPLIANCE_IMPORT_STAGE_OWNER_CHANGED');
  } else {
    if ((await readdir(stage)).length) throw Error('APPLIANCE_IMPORT_STAGE_OWNER_REQUIRED');
    await writeFile(claim,operationId,{flag:'wx'});
  }
  return {stage,claim};
}

async function removeStageFile(path) {
  await unlink(path).catch(cause => { if (cause.code !== 'ENOENT') throw cause; });
}

async function importStageReceipt(stage, slot, identity, signal) {
  const file = join(stage,'verified-' + slot + '.json');
  const temporary = join(stage,'admitted-' + slot + '.' + identity.targetFormat);
  const actual = await realpath(file).catch(cause => { if (cause.code === 'ENOENT') return null; throw cause; });
  if (actual && actual !== file) throw Error('APPLIANCE_IMPORT_STAGE_PATH_CHANGED');
  const saved = actual ? JSON.parse(await readFile(file,'utf8')) : null;
  const staged = await realpath(temporary).catch(cause => { if (cause.code === 'ENOENT') return null; throw cause; });
  if (staged && staged !== temporary) throw Error('APPLIANCE_IMPORT_STAGE_PATH_CHANGED');
  const valid = saved && staged && JSON.stringify(saved.identity) === JSON.stringify(identity) &&
    /^[a-f0-9]{64}$/.test(saved.digest) && await fingerprint(staged,signal) === saved.digest;
  if (!valid) await Promise.all([removeStageFile(file),removeStageFile(temporary),removeStageFile(file + '.tmp')]);
  return {temporary, file, digest:valid ? saved.digest : null};
}

export async function stageImport(plan, {root, rootId, managed, signal,operationId=randomUUID(),assetIdentity=id=>id,assetReceipt=id=>null}) {
  if (plan.project || plan.variants) throw Error('APPLIANCE_DISK_IMPORT_REQUIRED');
  if (plan.requiresManaged && !managed) throw Error('APPLIANCE_IMPORT_MANAGED_CONVERSION_REQUIRED');
  if(managed)root=await selectedLocalPath(root,'APPLIANCE_IMPORT_STAGE_ROOT_CHANGED');
  const imageTool = plan.engine === 'qemu' ? await tool('image') : null;
  if (plan.sourceState?.locks.length) throw Error('APPLIANCE_SOURCE_LOCK_OWNERSHIP_UNRESOLVED');
  const formatAt=slot=>plan.format==='gns3-device'&&slot===1?'ios-startup':undefined;
  const observed = plan.archiveBytes ? [] : await withReadCustody([plan.file,...plan.diskFiles],()=>
    Promise.all(plan.diskFiles.map((source,slot) => diskChain(source, imageTool, signal, managed,formatAt(slot)))));
  if(plan.portableStandalone&&observed.some(chain=>chain.length!==1||chain[0].format!=='qcow2')){
    throw Error('APPLIANCE_PORTABLE_LAB_STANDALONE_QCOW_REQUIRED');
  }
  return withReadCustody([plan.file, ...observed.flatMap(chain => chain.map(entry => entry.path))], async () => {
    if(plan.descriptorDigest&&hash(await textDescriptor(plan.file))!==plan.descriptorDigest)throw Error('APPLIANCE_SOURCE_DESCRIPTOR_CHANGED');
    if (plan.sourceState) {
      if ((await inspectMachineState(plan.file,plan.native,[...plan.diskFiles,...observed.flatMap(chain=>chain.map(member=>member.path))],plan.sourceState.provider)).locks.length) {
        throw Error('APPLIANCE_SOURCE_LOCK_OWNERSHIP_UNRESOLVED');
      }
    }
    let custody;
    try {
      if (managed) custody=await prepareImportStage(root,operationId);
      const stage=custody?.stage;
      // A process crash can leave an incomplete archive extraction. The archive
      // reader writes its declared members exclusively, so clear only those
      // operation-owned extraction names before opening the source again.
      if (plan.archiveBytes) await Promise.all(plan.diskFiles.map(file=>removeStageFile(join(stage,file))));
      const diskFiles = plan.archiveBytes ? (await xmlInspection(plan.file, stage, signal)).disks.map(file => join(stage, file)) : plan.diskFiles;
      const results = [];
      const fingerprints = new Map();
      for (const [slot, source] of diskFiles.entries()) {
        const chain = await diskChain(source, imageTool, signal, managed && !plan.archiveBytes,formatAt(slot));
        if (observed[slot] && JSON.stringify(observed[slot]) !== JSON.stringify(chain)) throw Error('APPLIANCE_DISK_CHAIN_CHANGED');
        const [info] = chain;
        const members = await Promise.all(chain.map(entry => {
          if (!fingerprints.has(entry.path)) fingerprints.set(entry.path, fingerprint(entry.path, signal));
          return fingerprints.get(entry.path);
        }));
        const sourceDigest = members.length === 1 ? members[0] : hash(JSON.stringify(members));
        if(plan.expectedAssets&&plan.expectedAssets[slot]!==sourceDigest){
          throw Error(plan.portableStandalone?'APPLIANCE_PORTABLE_LAB_DISK_CHANGED':'GNS3_NATIVE_DEVICE_DEPENDENCY_CHANGED');
        }
        const targetFormat = managed && !['ios','iou','iso','ios-startup'].includes(info.format) ? 'qcow2' : info.format;
        const contentId = hash(JSON.stringify([targetFormat, info.format, sourceDigest]));
        const id = assetIdentity(contentId,{rootId:managed?rootId:null,externalPath:managed?null:source,format:targetFormat});
        if (managed) {
          const locator = join('images', id, 'base.' + targetFormat);
          const target = join(root, locator);
          const stageIdentity = {sourceDigest,targetFormat,virtual:info.virtual};
          const prepared = await importStageReceipt(stage,slot,stageIdentity,signal);
          let status, published = false;
          try { status = await stat(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
          if (status && await realpath(target) !== target) throw Error('APPLIANCE_ASSET_IDENTITY_CHANGED');
          if (!status) {
            if (!prepared.digest) {
              const capacity = await statfs(stage);
              if (capacity.bavail * capacity.bsize < chain.reduce((bytes,entry) => bytes + entry.bytes, 16 * 1024 * 1024)) {
                throw Error('APPLIANCE_STORAGE_CAPACITY_INSUFFICIENT');
              }
              if (targetFormat === 'qcow2') {
                await runTool(imageTool, ['convert','-f',info.format,'-O','qcow2',source,prepared.temporary], {signal,timeout:3600000});
                if ((await diskInfo(prepared.temporary,imageTool,signal)).virtual !== info.virtual) throw Error('APPLIANCE_CONVERSION_READBACK_MISMATCH');
                if (chain.length > 1) await runTool(imageTool,['compare','-f',info.format,'-F','qcow2',source,prepared.temporary],{signal,timeout:3600000});
              } else {
                await (await import('node:fs/promises')).copyFile(source,prepared.temporary);
              }
              const handle = await open(prepared.temporary,'r+');
              try { await handle.sync(); } finally { await handle.close(); }
              prepared.digest = await fingerprint(prepared.temporary,signal);
              if (targetFormat !== 'qcow2' && prepared.digest !== sourceDigest) throw Error('APPLIANCE_COPY_READBACK_MISMATCH');
              const receipt = await open(prepared.file + '.tmp','wx');
              try { await receipt.writeFile(JSON.stringify({identity:stageIdentity,digest:prepared.digest})); await receipt.sync(); }
              finally { await receipt.close(); }
              await rename(prepared.file + '.tmp',prepared.file);
            }
            signal.throwIfAborted();
            await mkdir(dirname(target), {recursive:true});
            if (await realpath(dirname(target)) !== dirname(target)) throw Error('APPLIANCE_ASSET_IDENTITY_CHANGED');
            try { await link(prepared.temporary,target); published = true; }
            catch (cause) { if (cause.code !== 'EEXIST') throw cause; }
            status = await stat(target);
          }
          if (!status.isFile() || await realpath(target) !== target) throw Error('APPLIANCE_ASSET_IDENTITY_CHANGED');
          const digest = published ? prepared.digest : await fingerprint(target,signal);
          if ((prepared.digest && prepared.digest !== digest) || (targetFormat !== 'qcow2' && digest !== sourceDigest)) {
            throw Error('APPLIANCE_ASSET_CONTENT_CHANGED');
          }
          // An existing destination named by the source digest is not itself
          // evidence that its logical disk contents equal that source. A valid
          // operation receipt or exact previously admitted provider record can
          // discharge this check; an unrecorded orphan must be compared once.
          if(targetFormat==='qcow2'&&!published&&!prepared.digest){
            const prior=assetReceipt(id);
            if(prior&&(prior.rootId!==rootId||prior.locator!==locator||prior.format!==targetFormat||
                prior.bytes!==status.size||prior.virtual!==info.virtual||prior.digest!==digest||
                prior.sourceDigest!=null&&prior.sourceDigest!==sourceDigest))throw Error('APPLIANCE_ASSET_CONTENT_CHANGED');
            if(!prior||prior.sourceDigest==null||prior.managedEquivalence!=='qcow2-source-content-v1'){
              const existing=await diskInfo(target,imageTool,signal);
              if(existing.virtual!==info.virtual)throw Error('APPLIANCE_ASSET_CONTENT_CHANGED');
              try{await runTool(imageTool,['compare','-f',info.format,'-F','qcow2',source,target],{signal,timeout:3600000});}
              catch(cause){if(signal?.aborted)throw cause;throw Error('APPLIANCE_ASSET_CONTENT_CHANGED',{cause});}
            }
          }
          results.push({id, format:targetFormat, bytes:status.size, virtual:info.virtual, rootId, locator,
            source:{path:plan.file, sourceDigest, digest, modified:status.mtimeMs,
              ...(targetFormat==='qcow2'?{managedEquivalence:'qcow2-source-content-v1'}:{}),
              ...(chain.length > 1 ? {chain:chain.map((entry,index) => ({path:entry.path,format:entry.format,digest:members[index]}))} : {})}});
        } else {
          const status = await stat(source);
          results.push({...info, id, rootId:null, locator:source,
            source:{path:source, sourceDigest, digest:sourceDigest, modified:status.mtimeMs}});
        }
      }
      return results;
    } finally {
      if (custody) {
        const {stage,claim}=custody;
        if(await realpath(stage)!==stage||await realpath(claim)!==claim||await readFile(claim,'utf8')!==operationId)
          throw Error('APPLIANCE_IMPORT_STAGE_OWNER_CHANGED');
        if (plan.archiveBytes || signal.reason?.code !== 'APPLIANCE_IMPORT_INTERRUPTED') await rm(stage,{recursive:true});
      }
    }
  });
}

export async function readAssetLocation(asset, root, rootId) {
  if (asset.root_id && asset.root_id !== rootId) throw Error('APPLIANCE_STORAGE_ID_MISMATCH');
  const path = asset.root_id ? join(root, asset.locator) : asset.locator;
  const actual = await sourceFile(path);
  const info = await stat(actual);
  const source = JSON.parse(asset.source_json);
  if (actual !== path || info.size !== asset.byte_length || info.mtimeMs !== source.modified) {
    throw Error('APPLIANCE_ASSET_IDENTITY_CHANGED');
  }
  await access(actual);
  return actual;
}
