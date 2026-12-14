import {createHash, randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {access, mkdir, open, readFile, readdir, realpath, rename, rm, stat, statfs, writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {basename, dirname, extname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runTool, tool} from './engine-tools.mjs';

const formats = new Map(Object.entries({'.qcow2':'qcow2', '.vmdk':'vmdk', '.vdi':'vdi',
  '.vhd':'vpc', '.vhdx':'vhdx', '.raw':'raw', '.img':'raw', '.iso':'iso', '.image':'ios', '.bin':'iou'}));
const xmlHelper = fileURLToPath(new URL('./import-descriptor.py', import.meta.url));
const hash = value => createHash('sha256').update(value).digest('hex');
const nativeSpecs = ['qemu', 'dynamips', 'docker', 'iou'];
const maxDescriptor = 4 * 1024 * 1024;

async function sourceFile(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.startsWith('\\\\') || path.slice(2).includes(':')) {
    throw Error('APPLIANCE_LOCAL_SOURCE_PATH_REQUIRED');
  }
  const actual = await realpath(path);
  if (!(await stat(actual)).isFile()) throw Error('APPLIANCE_SOURCE_FILE_REQUIRED');
  return actual;
}

async function relativeMedia(descriptor, locator) {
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

function vmx(text) {
  const options = new Map();
  for (const line of text.split(/\r?\n/)) {
    const item = line.match(/^\s*([\w.:-]+)\s*=\s*"([^"]*)"\s*$/);
    if (item) options.set(item[1].toLowerCase(), item[2]);
  }
  const disks = [...options].filter(([key, value]) =>
    /^(scsi|ide|sata|nvme)\d+:\d+\.filename$/.test(key) && /\.vmdk$/i.test(value) &&
    options.get(key.replace(/filename$/, 'present'))?.toLowerCase() !== 'false');
  if (options.get('checkpoint.vmstate')) throw Error('VMX_SUSPENDED_STATE_REQUIRES_COLD_SOURCE');
  if (options.get('encryption.encryptedkey')) throw Error('VMX_ENCRYPTED_STATE_UNSUPPORTED');
  const network = [...options].filter(([key, value]) => /^ethernet\d+\.present$/.test(key) && /^true$/i.test(value));
  return {name: options.get('displayname'), disks: disks.map(([, value]) => value), nicCount: network.length,
    memMiB: Number(options.get('memsize') ?? 1024), cpus: Number(options.get('numvcpus') ?? 1),
    firmware: options.get('firmware') ?? 'BIOS'};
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
      'platform','nvram','idlepc','linked_clone','usage'].filter(key => typeof raw[key] === 'number' ||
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
  if (engine === 'qemu' && (firmware !== 'bios' || !['e1000','rtl8139','virtio-net-pci','ne2k_pci'].includes(nic))) {
    limitations.push('APPLIANCE_QEMU_HARDWARE_MAPPING_UNAVAILABLE');
  }
  if (engine === 'dynamips' && (platform !== '2691' || nicCount > 2 || !Number.isSafeInteger(nvram) ||
      nvram < 64 || nvram > 4096 || (idlePc && !/^0x[0-9a-f]{8}$/i.test(idlePc)))) {
    limitations.push('APPLIANCE_DYNAMIPS_HARDWARE_MAPPING_UNAVAILABLE');
  }
  if (engine === 'iou') limitations.push('APPLIANCE_IOU_RUNTIME_UNAVAILABLE');
  return {cpus, memMiB, nic, firmware, platform, nvram, idlePc, ports, limitations};
}

export async function inspectImport(path, options = {}, signal) {
  const file = await sourceFile(path);
  const ext = extname(file).toLowerCase();
  if (ext === '.gns3') {
    const text = await textDescriptor(file);
    return {file, format: 'gns3', revision: hash(text), project: project(JSON.parse(text))};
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
  if (['.vmx','.vbox','.ovf','.ova'].includes(ext)) {
    if ((await readdir(dirname(file))).some(name => /\.lck$/i.test(name))) throw Error('APPLIANCE_SOURCE_LOCK_PRESENT');
    sourceSpec = ext === '.vmx' ? vmx(await textDescriptor(file)) : await xmlInspection(file, null, signal);
    if (!sourceSpec.disks.length) throw Error('APPLIANCE_SOURCE_DISK_REQUIRED');
    profile = {...sourceSpec, ...options};
    if (ext === '.ova') {
      archiveBytes = sourceSpec.archiveBytes;
      diskFiles = sourceSpec.disks;
    } else {
      diskFiles = await Promise.all(sourceSpec.disks.map(locator => relativeMedia(file, locator)));
    }
  }
  const format = formats.get(ext) ?? ext.slice(1);
  const engine = format === 'ios' ? 'dynamips' : format === 'iou' ? 'iou' : 'qemu';
  if (!formats.has(ext) && !sourceSpec) throw Error('APPLIANCE_IMPORT_FORMAT_UNSUPPORTED');
  return {file, format, engine, diskFiles, archiveBytes, name: options.name || sourceSpec?.name || basename(file, ext),
    profile: profileFor(profile, engine), native: sourceSpec, requiresManaged: !!sourceSpec};
}

async function withReadCustody(paths, work) {
  if (process.platform !== 'win32') return work();
  const script = [
    "$ErrorActionPreference='Stop'",
    '$handles=@()',
    'try {',
    '  $paths=ConvertFrom-Json -InputObject ([Console]::ReadLine())',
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
  lock.stdin.write(JSON.stringify([...new Set(paths)]) + '\n');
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

async function diskInfo(path, executable, signal) {
  const format = formats.get(extname(path).toLowerCase());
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
  if (['iso','ios','iou'].includes(format)) return {format, bytes:before.size, virtual:before.size};
  const report = JSON.parse((await runTool(executable, ['info','--output=json','-f',format,path], {signal})).stdout);
  const specific = report['format-specific']?.data;
  if (report['dirty-flag'] || report.encrypted || report['backing-filename'] ||
      (format === 'vmdk' && (specific?.['parent-cid'] !== 4294967295 ||
        specific?.extents?.some(extent => resolve(dirname(path), extent.filename) !== path)))) {
    throw Error('APPLIANCE_DISK_REQUIRES_COHERENT_STANDALONE_SOURCE');
  }
  return {format, bytes: before.size, virtual: report['virtual-size']};
}

export async function stageIndependentQemuCopy({overlay,base,destination,virtual,signal}) {
  const executable=await tool('image');
  return withReadCustody([overlay,base],async()=>{
    const report=JSON.parse((await runTool(executable,['info','--output=json','-f','qcow2',overlay],{signal})).stdout);
    const backing=report['full-backing-filename']??report['backing-filename'];
    if(report['dirty-flag']||report.encrypted||report['virtual-size']!==virtual||
        !backing||await realpath(resolve(dirname(overlay),backing))!==base)throw Error('APPLIANCE_CLONE_BACKING_IDENTITY_CHANGED');
    const [sourceSize,baseSize,capacity]=await Promise.all([stat(overlay),stat(base),statfs(dirname(destination),{bigint:true})]);
    if(capacity.bavail*capacity.bsize<BigInt(sourceSize.size+baseSize.size+16*1024*1024))throw Error('APPLIANCE_STORAGE_CAPACITY_INSUFFICIENT');
    await runTool(executable,['convert','-f','qcow2','-O','qcow2',overlay,destination],{signal,timeout:3600000});
    const copied=await diskInfo(destination,executable,signal);
    if(copied.virtual!==virtual)throw Error('APPLIANCE_CONVERSION_READBACK_MISMATCH');
    await runTool(executable,['compare','-f','qcow2','-F','qcow2',overlay,destination],{signal,timeout:3600000});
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
    await rm(stage,{recursive:true});await mkdir(stage);
  }else if((await readdir(stage)).length)throw Error('APPLIANCE_IMPORT_STAGE_OWNER_REQUIRED');
  await writeFile(claim,operationId,{flag:'wx'});
  return {stage,claim};
}

export async function stageImport(plan, {root, rootId, managed, signal,operationId=randomUUID()}) {
  if (plan.project || plan.variants) throw Error('APPLIANCE_DISK_IMPORT_REQUIRED');
  if (plan.requiresManaged && !managed) throw Error('APPLIANCE_IMPORT_MANAGED_CONVERSION_REQUIRED');
  const imageTool = plan.engine === 'qemu' ? await tool('image') : null;
  return withReadCustody([plan.file, ...(plan.archiveBytes ? [] : plan.diskFiles)], async () => {
    let custody;
    try {
      if (managed) custody=await prepareImportStage(root,operationId);
      const stage=custody?.stage;
      const diskFiles = plan.archiveBytes ? (await xmlInspection(plan.file, stage, signal)).disks.map(file => join(stage, file)) : plan.diskFiles;
      const results = [];
      for (const [slot, source] of diskFiles.entries()) {
        const info = await diskInfo(source, imageTool, signal);
        const sourceDigest = await fingerprint(source, signal);
        const targetFormat = managed && !['ios','iou','iso'].includes(info.format) ? 'qcow2' : info.format;
        const id = hash(JSON.stringify([targetFormat, info.format, sourceDigest]));
        if (managed) {
          const capacity = await statfs(stage);
          if (capacity.bavail * capacity.bsize < info.bytes + 16 * 1024 * 1024) throw Error('APPLIANCE_STORAGE_CAPACITY_INSUFFICIENT');
          const locator = join('images', id, 'base.' + targetFormat);
          const target = join(root, locator);
          let status;
          try { status = await stat(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
          if (!status) {
            const temporary = join(stage, 'admitted-' + slot + '.' + targetFormat);
            if (targetFormat === 'qcow2') {
              await runTool(imageTool, ['convert','-f',info.format,'-O','qcow2',source,temporary], {signal, timeout:3600000});
              if ((await diskInfo(temporary, imageTool, signal)).virtual !== info.virtual) throw Error('APPLIANCE_CONVERSION_READBACK_MISMATCH');
            } else {
              await (await import('node:fs/promises')).copyFile(source, temporary);
              if (await fingerprint(temporary, signal) !== sourceDigest) throw Error('APPLIANCE_COPY_READBACK_MISMATCH');
            }
            const handle = await open(temporary, 'r+');
            try { await handle.sync(); } finally { await handle.close(); }
            await mkdir(dirname(target), {recursive:true});
            await rename(temporary, target);
            status = await stat(target);
          }
          const digest = await fingerprint(target, signal);
          results.push({id, format:targetFormat, bytes:status.size, virtual:info.virtual, rootId, locator,
            source:{path:plan.file, sourceDigest, digest, modified:status.mtimeMs}});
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
        await rm(stage,{recursive:true});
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
