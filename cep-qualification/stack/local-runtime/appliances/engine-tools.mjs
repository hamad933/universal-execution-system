import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {access, lstat, readFile, realpath, stat} from 'node:fs/promises';
import {isAbsolute, join, resolve, sep} from 'node:path';
import {promisify} from 'node:util';
import {describeLocalDocker} from '../terminal/docker-terminal-target.mjs';
import {selectedLocalPath} from './local-path-custody.mjs';

const execute = promisify(execFile);
const installed = process.env.ProgramFiles || 'C:\\Program Files';
const gns3 = join(installed, 'GNS3');
const engines = {
  qemu: ['CEP_QEMU_SYSTEM', join(gns3, 'qemu-3.1.0', 'qemu-system-x86_64.exe'), ['--version']],
  image: ['CEP_QEMU_IMG', join(gns3, 'qemu-3.1.0', 'qemu-img.exe'), ['--version']],
  dynamips: ['CEP_DYNAMIPS', join(gns3, 'dynamips', 'dynamips.exe'), ['--help']],
  nvram: ['CEP_DYNAMIPS_NVRAM_EXPORT',join(gns3,'dynamips','nvram_export.exe'),['--help']],
  vpcs: ['CEP_VPCS', join(gns3, 'vpcs', 'vpcs.exe'), ['-v']],
};
const verifiedTools = new Map();
export const legacyQemuPcProfile = 'pc-nehalem-virtio-nohpet';

export const applianceStorageRoot = process.env.CEP_APPLIANCE_STORAGE_ROOT || (process.platform === 'win32' ? 'E:\\CEP_Runtime' : null);

async function managedTool(name) {
  if (!applianceStorageRoot || !isAbsolute(applianceStorageRoot)) return null;
  try { await lstat(join(applianceStorageRoot,'engines','installed.json')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  try {
    const root = await selectedLocalPath(applianceStorageRoot,'APPLIANCE_STORAGE_PATH_CHANGED');
    const manifestPath=join(root,'engines','installed.json'),marker=join(root,'.cep-appliance-storage');
    if(!(await lstat(manifestPath)).isFile()||await realpath(manifestPath)!==manifestPath||
        !(await lstat(marker)).isFile()||await realpath(marker)!==marker)throw Error();
    const manifest=JSON.parse(await readFile(manifestPath,'utf8')),entry=manifest.tools?.[name];
    const storageId=(await readFile(marker,'utf8')).trim();
    if (manifest.schema !== 'cep.native-engine-packages.v1' ||
        manifest.storageId !== storageId || !/^[a-f0-9-]{36}$/.test(storageId)) throw Error();
    if (!entry) return null;
    if (!/^engines\/[a-z0-9._-]+\/[a-z0-9._-]+\/[a-z0-9._-]+\.exe$/i.test(entry.relativePath) ||
        !/^[a-f0-9]{64}$/.test(entry.sha256)) throw Error();
    const selected = resolve(root,entry.relativePath), executable = await realpath(selected), info = await stat(executable);
    if (executable !== selected || !executable.startsWith(join(root,'engines')+sep) || !info.isFile() || info.size !== entry.bytes) throw Error();
    const key = `${executable}:${info.size}:${info.mtimeMs}:${entry.sha256}`;
    if (verifiedTools.get(name) !== key) {
      const sha = createHash('sha256');
      for await (const bytes of createReadStream(executable)) sha.update(bytes);
      if (sha.digest('hex') !== entry.sha256) throw Error();
      verifiedTools.set(name,key);
    }
    return executable;
  } catch {
    throw Error('APPLIANCE_MANAGED_ENGINE_IDENTITY_CHANGED:' + name);
  }
}

async function locateTool(name) {
  const [key,fallback] = engines[name];
  const managed = process.env[key] ? null : await managedTool(name);
  if (managed) return {executable:managed,custody:'CEP_MANAGED_LOCAL_PACKAGE'};
  try {
    const executable = await realpath(process.env[key] || fallback);
    await access(executable);
    if (!(await stat(executable)).isFile()) throw Error();
    return {executable,custody:'REGISTERED_LOCAL_INSTALLATION'};
  } catch {
    throw Error('APPLIANCE_ENGINE_MISSING:' + name);
  }
}

export async function tool(name) {
  return (await locateTool(name)).executable;
}

export async function ovmfFirmware() {
  const selected={code:process.env.CEP_QEMU_OVMF_CODE,variables:process.env.CEP_QEMU_OVMF_VARS};
  if(Boolean(selected.code)!==Boolean(selected.variables))throw Error('APPLIANCE_QEMU_UEFI_PAIR_REQUIRED');
  const read=async (kind,fallback)=>{
    const requested=selected[kind]||join(gns3,'disks',fallback);
    if(!isAbsolute(requested)||requested.startsWith('\\\\'))throw Error('APPLIANCE_QEMU_UEFI_LOCAL_PATH_REQUIRED');
    const path=await realpath(requested).catch(cause=>{
      if(cause.code==='ENOENT')throw Error('APPLIANCE_QEMU_UEFI_FIRMWARE_MISSING');
      throw cause;
    });
    const info=await stat(path);
    if(!info.isFile()||info.size<4096||info.size>4194304||info.size%4096)throw Error('APPLIANCE_QEMU_UEFI_FIRMWARE_INVALID');
    const bytes=await readFile(path);
    if(bytes.length!==info.size||bytes.subarray(40,44).toString()!=='_FVH')throw Error('APPLIANCE_QEMU_UEFI_FIRMWARE_INVALID');
    return {path,bytes:info.size,digest:createHash('sha256').update(bytes).digest('hex')};
  };
  const [code,variables]=await Promise.all([read('code','OVMF_CODE.fd'),read('variables','OVMF_VARS.fd')]);
  if(code.path===variables.path||![2097152,4194304].includes(code.bytes+variables.bytes))throw Error('APPLIANCE_QEMU_UEFI_PAIR_INVALID');
  return {code,variables};
}

export async function runTool(executable, args, {cwd, timeout = 30000, signal, maxBuffer = 2 ** 22} = {}) {
  try {
    return await execute(executable, args, {cwd, windowsHide: true, timeout, signal, maxBuffer});
  } catch (error) {
    if (signal?.aborted) throw Error('APPLIANCE_OPERATION_CANCELLED');
    const detail = String(error.stderr || error.stdout || error.code || error.message).trim().slice(0, 1600);
    throw Error('APPLIANCE_ENGINE_COMMAND_FAILED:' + detail);
  }
}

export async function engineStatus() {
  const result = await Promise.all(Object.entries(engines).map(async ([name, [, , args]]) => {
    try {
      const {executable,custody} = await locateTool(name);
      const output = await execute(executable,args,{windowsHide:true,timeout:5000}).catch(error => {
        if (error.code===1&&(name==='dynamips'&&/Cisco Router Simulation Platform \(version /.test(error.stdout||error.stderr)||
            name==='nvram'&&/Cisco NVRAM configuration export/.test(error.stdout||error.stderr))) {
          return {stdout:error.stdout,stderr:error.stderr};
        }
        throw error;
      });
      const details = (output.stdout || output.stderr).trim().split(/\r?\n/).slice(0, 3).join('\n');
      return {name, executable, installed: true, details, custody};
    } catch (error) {
      const missingDll=process.platform==='win32'&&typeof error.code==='number'&&(error.code>>>0)===0xc0000135;
      return {name, installed: false, reason:missingDll?'APPLIANCE_ENGINE_DEPENDENCY_MISSING:'+name:error.message};
    }
  }));
  const docker = await describeLocalDocker().catch(error=>({installed:false,reason:error.code||error.message}));
  return [...result, {name: 'docker', ...docker}];
}
