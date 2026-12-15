import {spawn} from 'node:child_process';
import {randomUUID, createHash} from 'node:crypto';
import {constants as fsConstants} from 'node:fs';
import {access,copyFile,lstat,mkdir,mkdtemp,open,readFile,rename,realpath,rmdir,unlink,writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {join,relative} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {freemem, totalmem} from 'node:os';
import {legacyQemuPcProfile,ovmfFirmware,tool,runTool} from './engine-tools.mjs';
import {startDynamipsConsole} from './dynamips-console.mjs';
import {assertPortableFirmwarePair,firmwarePin} from './portable-native-lab.mjs';
import {ensureQemuOverlayBinding} from './catalog-import.mjs';
import {reserveQemuEndpoint,qemuServerArgument,observeQemuLaunch,connectQemuEndpoint,verifyQemuEndpoint,reattachedQemuProcess} from './qemu-process-custody.mjs';

function serialTransport(socket, child, stopped, qmp, ownedChild) {
  let output,exit,lastExit,detached=false;
  const notify=value=>{lastExit=value;exit?.(value);};
  socket.pause();
  socket.once('close',()=>{if(!lastExit)notify({error:'DEVICE_SERIAL_DISCONNECTED'});});
  void stopped.then(outcome=>{socket.destroy();notify({exitCode:outcome.code,error:outcome.error,signal:outcome.signal});});
  return {
    pid:child.pid,
    start:()=>{socket.on('data',bytes=>output?.(bytes));socket.resume();},
    onData:callback=>{output=callback;},
    onExit:callback=>{exit=callback;if(lastExit)callback(lastExit);},
    write:async bytes=>{
      if(detached||socket.destroyed)throw Error('DEVICE_SERIAL_UNAVAILABLE');
      await new Promise((resolve,reject)=>socket.write(bytes,error=>error?reject(Error('TERMINAL_INPUT_DELIVERY_UNCERTAIN')):resolve()));
    },
    resize:()=>{},
    kill:()=>{
      if(detached||child.exitCode!==null||child.signalCode!==null)return;
      void qmp.call('quit').catch(()=>{if(ownedChild&&child.exitCode===null&&child.signalCode===null)child.kill();});
    },
    detach:()=>{if(detached)return;detached=true;socket.destroy();if(!lastExit)notify({error:'DEVICE_SERIAL_DETACHED'});},
  };
}

class Qmp {
  next = 0;
  pending = new Map();
  eventSequence = 0;
  shutdownEvent = null;

  constructor(socket) {
    this.socket = socket;
    this.lines = createInterface({input:socket, crlfDelay:Infinity});
    this.lines.on('error', () => socket.destroy());
    this.ready = new Promise((resolve,reject) => {
      this.lines.once('line', line => {
        try {
          const greeting = JSON.parse(line);
          if (!greeting.QMP) throw Error('DEVICE_QMP_GREETING_INVALID');
          resolve(greeting.QMP);
        } catch (error) { reject(error); }
      });
      socket.once('close', () => reject(Error('DEVICE_QMP_CLOSED')));
    });
    this.lines.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if(message.event==='SHUTDOWN'){
        this.shutdownEvent={sequence:++this.eventSequence,data:message.data??{},timestamp:message.timestamp??null};
        return;
      }
      const request = this.pending.get(message.id);
      if (!request) return;
      this.pending.delete(message.id);
      clearTimeout(request.timeout);
      if (message.error) request.reject(Error('DEVICE_QMP_COMMAND_FAILED:' + message.error.desc));
      else request.resolve(message.return);
    });
    socket.on('close', () => {
      for (const {timeout,reject} of this.pending.values()) {
        clearTimeout(timeout);
        reject(Error('DEVICE_QMP_CLOSED'));
      }
      this.pending.clear();
    });
  }

  call(command, args = {}) {
    if (this.socket.destroyed) return Promise.reject(Error('DEVICE_QMP_CLOSED'));
    const id = String(++this.next);
    return new Promise((resolve,reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(Error('DEVICE_QMP_ACK_UNCERTAIN:' + command));
      }, 8000);
      this.pending.set(id, {timeout,resolve,reject});
      this.socket.write(JSON.stringify({execute:command, arguments:args, id}) + '\n');
    });
  }
}

function macFor(instanceId, portId) {
  return '02:' + createHash('sha256').update(instanceId + '/' + portId)
    .digest('hex').slice(0, 10).match(/../g).join(':');
}

function qemuFile(path) {
  return path.replaceAll(',', ',,');
}

async function prepareDisks(cwd, assets) {
  const img = await tool('image');
  const disks = [];
  for (const [slot, asset] of assets.entries()) {
    if (asset.format === 'iso') {
      disks.push({path:asset.path, cd:true});
      continue;
    }
    const path = join(cwd, 'drive-' + slot + '.qcow2');
    let exists = false;
    try { await access(path); exists = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!exists) {
      // A managed base and overlay share the same provider-verified storage root.
      const backing=asset.managed?relative(cwd,asset.path).replaceAll('\\','/'):asset.path;
      await runTool(img, ['create','-f','qcow2','-F',asset.format,'-b',backing,path]);
    }
    await ensureQemuOverlayBinding({overlay:path,asset,executable:img});
    disks.push({path, cd:false});
  }
  if (disks.length && disks.every(disk => disk.cd)) {
    const path = join(cwd, 'installer-target.qcow2');
    let exists = false;
    try { await access(path); exists = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!exists) await runTool(img, ['create','-f','qcow2',path,'24G']);
    await ensureQemuOverlayBinding({overlay:path,asset:null,executable:img});
    disks.unshift({path, cd:false});
  }
  return disks;
}

async function qemuFirmware(cwd,seed) {
  const pair=await ovmfFirmware(),{code,variables}=pair;
  if(seed){
    assertPortableFirmwarePair(seed,pair);
    if(!Buffer.isBuffer(seed.data)||seed.data.length!==seed.bytes||createHash('sha256').update(seed.data).digest('hex')!==seed.digest)
      throw Error('APPLIANCE_PORTABLE_LAB_FIRMWARE_STATE_CHANGED');
  }
  const file=join(cwd,'uefi-vars.fd'),identity=join(cwd,'uefi-firmware.json');
  const pin=firmwarePin(pair,seed);
  if(await realpath(cwd)!==cwd)throw Error('APPLIANCE_QEMU_UEFI_INSTANCE_PATH_CHANGED');
  const recorded=await realpath(identity).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
  if(recorded&&(recorded!==identity||!(await lstat(identity)).isFile()||await readFile(identity,'utf8')!==pin))throw Error('APPLIANCE_QEMU_UEFI_INSTANCE_FIRMWARE_CHANGED');
  if(!recorded){
    try{
      if(seed)await writeFile(file,seed.data,{flag:'wx',flush:true});
      else await copyFile(variables.path,file,fsConstants.COPYFILE_EXCL);
    }catch(cause){if(cause.code!=='EEXIST')throw cause;}
  }
  const state=await lstat(file).catch(cause=>{
    if(cause.code==='ENOENT')throw Error('APPLIANCE_QEMU_UEFI_VARIABLE_STORE_MISSING');
    throw cause;
  });
  if(!state.isFile()||state.size!==variables.bytes||await realpath(file)!==file)throw Error('APPLIANCE_QEMU_UEFI_VARIABLE_STORE_CHANGED');
  if(!recorded){
    if(createHash('sha256').update(await readFile(file)).digest('hex')!==(seed?.digest??variables.digest))throw Error('APPLIANCE_QEMU_UEFI_TEMPLATE_CHANGED');
    await writeFile(identity,pin,{flag:'wx',flush:true});
  }
  return {code:code.path,variableStore:file,codeDigest:code.digest,templateDigest:variables.digest};
}

// The engine owns its loopback listeners. CEP records their exact launch
// intent before spawn so a provider crash cannot turn an unacknowledged
// process into an unowned duplicate launch. Every reattach rechecks OS
// process birth, executable/argv and both accepted channel endpoints.
async function attachQemu({launch,identity,child,stopped,waitStopped,terminal,binding,ports,firmware,recordLaunch,initial,ownedChild}) {
  let qmp,serial,transport;
  try{
    qmp=new Qmp(await connectQemuEndpoint(identity,launch.qmpPort));
    const features=await Promise.race([qmp.ready,delay(8000,null,{ref:false}).then(()=>{throw Error('APPLIANCE_QMP_GREETING_TIMEOUT');})]);
    await qmp.call('qmp_capabilities');
    if((await qmp.call('query-uuid')).UUID!==binding.epoch)throw Error('APPLIANCE_QMP_PROCESS_IDENTITY_MISMATCH');
    let observed=await qmp.call('query-status');
    if(!observed.running&&!['prelaunch','paused'].includes(observed.status))throw Error('APPLIANCE_QEMU_RECOVERY_STATUS_UNSUPPORTED:'+observed.status);
    serial=await connectQemuEndpoint(identity,launch.serialPort);
    // No guest input, continuation or frame before both process/channel checks.
    if(!await observeQemuLaunch(launch,identity))throw Error('APPLIANCE_QEMU_PROCESS_EXIT_BEFORE_ATTACH');
    transport=serialTransport(serial,child,stopped,qmp,ownedChild);
    const session=terminal.openDevice({executable:launch.executable,label:launch.label,cwd:launch.cwd},binding,transport);
    if(initial||observed.status==='prelaunch'){
      recordLaunch?.({...launch,identity,phase:'BOOT_REQUESTED'});
      if(!observed.running)await qmp.call('cont');
      observed=await qmp.call('query-status');
      for(let probe=0;!observed.running&&['prelaunch','inmigrate'].includes(observed.status)&&probe<12;probe++){await delay(150);observed=await qmp.call('query-status');}
      if(!observed.running)throw Error('APPLIANCE_QEMU_BOOT_CONTINUATION_UNCONFIRMED');
    }
    if(waitStopped){
      const reconcileExit=()=>{void waitStopped(2000).catch(()=>{});};
      qmp.socket.once('close',reconcileExit);serial.once('close',reconcileExit);
    }
    const disposeChannels=()=>{transport.detach();qmp.socket.destroy();if(ownedChild)child.unref?.();};
    return {session,qmp,child,stopped,waitStopped,disposeChannels,toolPath:launch.executable,features,ports,cwd:launch.cwd,observed,
      args:launch.args,firmware,nativeLaunch:{...launch,identity,phase:'ATTACHED'}};
  }catch(error){transport?.detach();serial?.destroy();qmp?.socket.destroy();throw error;}
}

async function qemu({instance, specification, cwd, ports, assets, terminal, binding, storage,firmwareSeed,recordLaunch}) {
  const toolPath = await tool('qemu');
  if (!assets.length) throw Error('APPLIANCE_QEMU_DISK_REQUIRED');
  const legacyPc=specification.hardwarePreset===legacyQemuPcProfile;
  if(specification.hardwarePreset!==undefined&&(!legacyPc||specification.firmware!=='bios'||
     specification.diskWiring!=null||assets.length!==1||assets[0].format==='iso'))
    throw Error('APPLIANCE_QEMU_LEGACY_PC_REQUIRES_STANDALONE_BIOS_DISK');
  if (specification.memMiB * 1024 ** 2 > Math.min(totalmem(), freemem() - 256 * 1024 ** 2)) {
    throw Error('APPLIANCE_HOST_MEMORY_UNAVAILABLE');
  }
  const firmware=specification.firmware==='uefi'?await qemuFirmware(cwd,firmwareSeed):null;
  const disks = await prepareDisks(cwd, assets);
  const args = ['-machine',firmware?'q35,accel=tcg':'pc,accel=tcg','-cpu',legacyPc?'Nehalem':'max','-smp',String(specification.cpus),'-m',String(specification.memMiB),
    '-uuid',binding.epoch,'-nodefaults','-display','none','-vga','std',
    '-usb','-device','usb-tablet','-monitor','none','-no-user-config','-no-shutdown','-S'];
  if(legacyPc)args.push('-no-hpet');
  if(firmware)args.push('-drive','if=pflash,unit=0,format=raw,readonly=on,file='+qemuFile(firmware.code),
    '-drive','if=pflash,unit=1,format=raw,file='+qemuFile(firmware.variableStore));
  args.push('-boot',disks.some(disk => disk.cd) ? 'order=dc,strict=on' : 'order=c,strict=on');
  const controllers = new Set();
  disks.forEach(({path,cd},index) => {
    const slot = specification.diskWiring?.[index];
    const disk = 'file=' + qemuFile(path);
    if (!cd && slot?.bus === 'scsi') {
      const id = 'cep-scsi' + slot.controller;
      if (!controllers.has(id)) {
        args.push('-device','lsi53c895a,id=' + id);
        controllers.add(id);
      }
      args.push('-drive',disk+',if=none,format=qcow2,id=cep-drive'+index,
        '-device',`scsi-hd,drive=cep-drive${index},bus=${id}.0,scsi-id=${slot.target},lun=0,bootindex=${index+1}`);
    } else {
      const driveIndex = slot?.bus === 'ide' && !cd ? slot.controller * 2 + slot.target : index;
      args.push('-drive',disk+(legacyPc?',if=virtio':'')+',index='+driveIndex+',media='+(cd?'cdrom,format=raw,readonly=on':'disk,format=qcow2'));
    }
  });
  ports.forEach((port, index) => {
    args.push('-netdev','socket,id=net' + index + ',udp=127.0.0.1:' + port.fabricPort + ',localaddr=127.0.0.1:' + port.enginePort,
      '-device',specification.nic + ',netdev=net' + index + ',mac=' + macFor(instance.id, specification.ports[index].id) + ',romfile=');
  });
  const control=await reserveQemuEndpoint();
  let serial,child,stopped,log;
  try{
    serial=await reserveQemuEndpoint();
    args.push('-qmp',qemuServerArgument(control.port),'-serial',qemuServerArgument(serial.port));
    const launch={protocol:'CEP_QEMU_RECONNECT_V1',epoch:binding.epoch,instanceId:instance.id,runId:instance.run_id,nodeId:instance.node_id,
      label:instance.name,cwd,executable:toolPath,args,qmpPort:control.port,serialPort:serial.port,phase:'PREPARED',
      ports:ports.map(port=>({id:port.id,medium:port.medium,enginePort:port.enginePort,fabricPort:port.fabricPort})),
      firmware:firmware?{mode:'UEFI',machine:'q35',codeDigest:firmware.codeDigest,templateDigest:firmware.templateDigest}:null};
    // The durable callback returns before the process can be created.
    recordLaunch?.(launch);
    const logPath=join(cwd,'qemu-'+binding.epoch+'.log');log=await open(logPath,'wx',0o600);
    await Promise.all([control.release(),serial.release(),...ports.map(port=>storage.releaseReservation(port))]);
    // QEMU is an independently owned appliance, not a disposable child of
    // the runtime provider. On Windows libuv otherwise associates children
    // with its kill-on-close job; detached preserves the recorded engine
    // across a provider crash. Normal stop still uses exact live custody.
    child=spawn(toolPath,args,{cwd,detached:true,windowsHide:true,stdio:['ignore','ignore',log.fd]});
    stopped=new Promise(resolve=>{child.once('exit',(code,signal)=>resolve({code,signal}));child.once('error',error=>resolve({error:error.code||error.message}));});
    await log.close();log=null;
    let identity;
    for(let probe=0;probe<30;probe++){
      if(child.exitCode!==null||child.signalCode!==null)break;
      identity=await observeQemuLaunch(launch);
      if(identity)break;
      await delay(100);
    }
    if(!identity||identity.pid!==child.pid)throw Error('APPLIANCE_QEMU_PROCESS_IDENTITY_MISMATCH');
    recordLaunch?.({...launch,identity,phase:'SPAWNED'});
    for(const port of launch.ports){
      let attached=false;for(let probe=0;probe<20;probe++){if(await verifyQemuEndpoint(identity,'udp',port.enginePort)){attached=true;break;}await delay(100);}
      if(!attached)throw Error('APPLIANCE_QEMU_NETWORK_ENDPOINT_UNAVAILABLE');
    }
    return await attachQemu({launch,identity,child,stopped,terminal,binding,ports,firmware:launch.firmware,recordLaunch,initial:true,ownedChild:true});
  }catch(error){
    if(child?.pid&&child.exitCode===null&&child.signalCode===null){
      child.kill();
      if(!await Promise.race([stopped,delay(5000,null,{ref:false})]))throw Object.assign(Error('APPLIANCE_QEMU_START_CLEANUP_UNCERTAIN'),{uncertain:true,processId:child.pid});
    }
    if(child&&error.message?.startsWith('APPLIANCE_QEMU_PROCESS_IDENTITY_MISMATCH')){
      const diagnostic=await readFile(join(cwd,'qemu-'+binding.epoch+'.log'),'utf8').catch(()=>'');
      if(diagnostic)error.message+=':'+diagnostic.slice(-4096);
    }
    throw error;
  }finally{await log?.close();await Promise.all([control.release(),serial?.release()]);}
}

export async function recoverQemuEngine({instance,specification,root,terminal,fabric,launch,recordLaunch}){
  const cwd=join(root,'instances',instance.id);
  if(!launch||launch.instanceId!==instance.id||launch.runId!==instance.run_id||launch.nodeId!==instance.node_id||launch.cwd!==cwd||await realpath(cwd)!==cwd||!Array.isArray(launch.ports)||launch.ports.length!==specification.ports.length)
    throw Error('APPLIANCE_QEMU_RECOVERY_LAUNCH_BINDING_CHANGED');
  for(const [index,port] of launch.ports.entries()){
    const declared=specification.ports[index];
    if(port.id!==instance.id+'/'+declared.id||port.medium!==(declared.medium??'ethernet')||!Number.isInteger(port.enginePort)||!Number.isInteger(port.fabricPort)||
      !launch.args.includes('socket,id=net'+index+',udp=127.0.0.1:'+port.fabricPort+',localaddr=127.0.0.1:'+port.enginePort))throw Error('APPLIANCE_QEMU_RECOVERY_NETWORK_BINDING_CHANGED');
  }
  let identity=await observeQemuLaunch(launch,launch.identity??null);
  // A just-dispatched spawn can still be settling when the previous provider
  // dies. Repeat only the bounded read-only observation, never the launch.
  if(!identity){await delay(300);identity=await observeQemuLaunch(launch,launch.identity??null);}
  if(!identity)return {absent:true};
  const ports=[];let live;
  try{
    for(const [index,port] of launch.ports.entries()){
      if(!await verifyQemuEndpoint(identity,'udp',port.enginePort))throw Error('APPLIANCE_QEMU_NETWORK_ENDPOINT_UNAVAILABLE');
      ports.push(await fabric.reattach(instance.id,specification.ports[index].id,port));
    }
    const binding={instanceId:instance.id,runId:instance.run_id,nodeId:instance.node_id,epoch:launch.epoch,sessionId:'device-'+launch.epoch+'-'+randomUUID(),channel:'serial',engine:'qemu'};
    const process=reattachedQemuProcess(launch,identity);
    live=await attachQemu({launch,identity,...process,terminal,binding,ports,firmware:launch.firmware??null,recordLaunch,initial:false,ownedChild:false});
    return {live};
  }catch(error){live?.disposeChannels();for(const port of ports)fabric.removePort(port);throw error;}
}

async function ownedRom(path) {
  const info=await lstat(path).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
  if(info&&(!info.isFile()||info.size!==2*1024**2))throw Error('APPLIANCE_DYNAMIPS_GENERATED_ROM_UNEXPECTED');
  return info;
}

async function readC2691Nvram(executable,rom,cwd) {
  const directory=await mkdtemp(join(cwd,'read-nvram-'));
  const startup=join(directory,'startup'),privateConfig=join(directory,'private');
  try{
    try{
      await runTool(executable,[rom,startup,privateConfig],{cwd,timeout:6000});
    }catch(cause){
      // A cold router stopped before IOS initialized has an untouched NVRAM region.
      const emptyReported=/\bNVRAM not found$/.test(cause.message);
      const bytes=emptyReported?await readFile(rom):null;
      if(bytes?.length===2*1024**2&&bytes.subarray(0xe0000).every(byte=>byte===0)){
        return {startup:Buffer.alloc(0),privateConfig:Buffer.alloc(0)};
      }
      throw cause;
    }
    return {startup:await readFile(startup),privateConfig:await readFile(privateConfig)};
  }finally{
    for(const file of [startup,privateConfig])await unlink(file).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});
    await rmdir(directory);
  }
}

export const dynamipsStartupPath=cwd=>join(cwd,'cep-next-startup-config');

async function c2691RomRecovery(cwd) {
  const current=join(cwd,'c2691_i0_rom'),prior=join(cwd,'c2691_i0_rom.cep-recovery');
  const archived=join(cwd,'c2691_i0_rom.before-reopen-repair'),requested=dynamipsStartupPath(cwd);
  const staged=await lstat(requested).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
  if(staged&&!staged.isFile())throw Error('APPLIANCE_DYNAMIPS_STARTUP_CONFIG_PATH_CHANGED');
  const [saved,currentInfo]=await Promise.all([ownedRom(prior),ownedRom(current)]);
  if(!saved&&!currentInfo&&!staged)return null;
  const exporter=await tool('nvram');
  const original=saved?prior:currentInfo?current:null;
  const config=original?await readC2691Nvram(exporter,original,cwd):{startup:Buffer.alloc(0),privateConfig:Buffer.alloc(0)};
  const intended={...config,startup:staged?await readFile(requested):config.startup};
  if(currentInfo&&!saved){
    // Reinitialize the boot mapping only after extracting its persistent NVRAM.
    await copyFile(current,archived,fsConstants.COPYFILE_EXCL).catch(async cause=>{
      if(cause.code!=='EEXIST'||!await ownedRom(archived))throw cause;
    });
    await rename(current,prior);
  }else if(currentInfo){
    await unlink(current);
  }
  const staging=await mkdtemp(join(cwd,'apply-nvram-'));
  const startup=join(staging,'startup'),privateConfig=join(staging,'private');
  const dispose=async()=>{
    for(const file of [startup,privateConfig])await unlink(file).catch(cause=>{if(cause.code!=='ENOENT')throw cause;});
    await rmdir(staging);
  };
  try{
    const args=[];
    if(intended.startup.length){await writeFile(startup,intended.startup,{mode:0o600,flag:'wx'});args.push('--startup-config',startup);}
    if(intended.privateConfig.length){await writeFile(privateConfig,intended.privateConfig,{mode:0o600,flag:'wx'});args.push('--private-config',privateConfig);}
    return {args,dispose,async confirm(){
      for(let attempt=0;attempt<15;attempt++){
        try{
          if(await ownedRom(current)){
            const observed=await readC2691Nvram(exporter,current,cwd);
            if(observed.startup.equals(intended.startup)&&observed.privateConfig.equals(intended.privateConfig)){
              if(original)await unlink(prior);
              if(staged)await unlink(requested);
              return {digest:createHash('sha256').update(observed.startup).digest('hex'),bytes:observed.startup.length};
            }
          }
        }catch(cause){if(attempt===14)throw cause;}
        await delay(120);
      }
      throw Error('APPLIANCE_DYNAMIPS_NVRAM_READBACK_MISMATCH');
    }};
  }catch(cause){await dispose();throw cause;}
}

async function consoleEngine({engine, instance, specification, cwd, ports, assets, terminal, binding, storage,vpcsMacIndex}) {
  const executable = await tool(engine);
  let args,recovery,session,device,seedStartup;
  if (engine === 'vpcs') {
    const [port] = ports;
    if (!port) throw Error('APPLIANCE_VPCS_PORT_REQUIRED');
    args = ['-i','1','-u','-s',String(port.enginePort),'-c',String(port.fabricPort),'-t','127.0.0.1',
      '-m',String(vpcsMacIndex)];
  } else {
    if (assets[0]?.format !== 'ios') throw Error('APPLIANCE_DYNAMIPS_IOS_REQUIRED');
    if(specification.platform==='2691'&&assets.length===1)recovery=await c2691RomRecovery(cwd);
    else if(specification.platform==='7200'&&assets.length===2&&assets[1].format==='ios-startup'){
      const nvram=await lstat(join(cwd,'c7200_i0_nvram')).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
      if(nvram&&!nvram.isFile())throw Error('APPLIANCE_DYNAMIPS_NVRAM_PATH_CHANGED');
      if(!nvram)seedStartup=assets[1].path;
    }else throw Error('APPLIANCE_DYNAMIPS_STARTUP_MEDIA_UNAVAILABLE');
  }
  let cleanupStarted=false;
  try{
    const releasePorts = () => Promise.all(ports.map(port => storage.releaseReservation(port)));
    if (engine === 'dynamips') {
      device = await startDynamipsConsole({executable,cwd,specification,ports,asset:assets[0].path,
        mac:macFor(instance.id,'chassis'),recovery,seedStartup,releasePorts});
      args = device.args;
    } else await releasePorts();
    session=terminal.openDevice({executable,args,label:instance.name,cwd},binding,device?.transport);
    const startup=recovery?await recovery.confirm():null;
    cleanupStarted=true;await recovery?.dispose();
    return {session,args,toolPath:executable,ports,cwd,startup,consoleEndpoint:device?.endpoint};
  }catch(cause){
    if(session&&!(await terminal.close(session.id)).ok)throw Object.assign(cause,{uncertain:true,processId:session.processId});
    if (!session && device) device.transport.kill();
    throw cause;
  }finally{if(!cleanupStarted)await recovery?.dispose();}
}

export async function startEngine({instance, engine, specification, root, assets, terminal, fabric, epoch,vpcsMacIndex,firmwareSeed,recordLaunch}) {
  if (!['qemu','dynamips','vpcs'].includes(engine)) throw Error('APPLIANCE_ENGINE_LIFECYCLE_UNAVAILABLE:' + engine);
  if (specification.limitations?.length) throw Error(specification.limitations[0]);
  const cwd = join(root, 'instances', instance.id);
  await mkdir(cwd, {recursive:true});
  if(await realpath(cwd)!==cwd)throw Error('APPLIANCE_INSTANCE_STORAGE_PATH_CHANGED');
  const binding = {instanceId:instance.id, runId:instance.run_id, nodeId:instance.node_id, epoch,
    sessionId:'device-' + epoch, channel:'serial', engine};
  const ports = [];
  try {
    for (const port of specification.ports) {
      const endpoint = await fabric.reserve(instance.id, port.id,port.medium);
      ports.push(endpoint);
      fabric.attachToLinks(endpoint);
    }
    const input = {engine, instance, specification, cwd, ports, assets, terminal, binding, storage:fabric,vpcsMacIndex,firmwareSeed,recordLaunch};
    return engine === 'qemu' ? await qemu(input) : await consoleEngine(input);
  } catch (error) {
    for (const port of ports) fabric.removePort(port);
    throw error;
  }
}

export async function frameOf(live, previous) {
  const file = join(live.cwd, 'screen-' + randomUUID() + '.ppm');
  try {
    await live.qmp.call('screendump', {filename:file});
    const bytes = await readFile(file);
    const header = /^P6\s+(\d+)\s+(\d+)\s+255[\r\n ]/.exec(bytes.subarray(0,128).toString('latin1'));
    if (!header) throw Error('APPLIANCE_FRAME_FORMAT_UNKNOWN');
    const width = Number(header[1]), height = Number(header[2]);
    const rgb = bytes.subarray(header[0].length);
    if (rgb.length !== width * height * 3) throw Error('APPLIANCE_FRAME_SIZE_INVALID');
    const revision = createHash('sha256').update(bytes).digest('hex');
    return {width,height,revision,unchanged:revision === previous,
      ...(revision === previous ? {} : {rgb:rgb.toString('base64')})};
  } finally {
    await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
