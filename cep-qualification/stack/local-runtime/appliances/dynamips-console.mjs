import {execFile, spawn} from 'node:child_process';
import {once} from 'node:events';
import {stat} from 'node:fs/promises';
import {createConnection, createServer} from 'node:net';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';

const execute = promisify(execFile);
const loopback = '127.0.0.1';
// Dynamips names the backing files after the hypervisor VM. Preserve the prior standalone i0 files.
const vm = 'i0';
const active = child => child.exitCode === null && child.signalCode === null;
const quote = path => '"' + path.replaceAll('\\','/') + '"';
const nativeBindingProbes = new Map();

async function verifiedBindingOptions(executable) {
  const info=await stat(executable);
  const identity=[executable,info.size,info.mtimeMs,info.ctimeMs].join(':');
  const current=nativeBindingProbes.get(executable);
  if(current?.identity===identity)return current.probe;
  const probe=execute(executable,['--help'],{windowsHide:true,timeout:5000}).catch(error=>{
    if(error.code===1&&error.stdout)return error;
    throw error;
  }).then(({stdout,stderr})=>{
    const help=stdout+'\n'+stderr;
    // This release passes the loopback hypervisor address to its VTTY listeners.
    if(!/Cisco Router Simulation Platform \(version 0\.2\.17-x86\/Windows stable\)/.test(help)||
        !/-H\s+\[<ip_address>:]<tcp_port>/.test(help))throw Error('APPLIANCE_DYNAMIPS_LOCAL_VTTY_BINDING_UNVERIFIED');
    return ['--noctrl','--notelnetmsg'];
  }).catch(error=>{
    if(nativeBindingProbes.get(executable)?.probe===probe)nativeBindingProbes.delete(executable);
    throw error;
  });
  nativeBindingProbes.set(executable,{identity,probe});
  return probe;
}

async function reservePort() {
  const server = createServer(socket => socket.destroy());
  server.listen({host:loopback,port:0,exclusive:true});
  await once(server,'listening');
  return {port:server.address().port, release:() => new Promise(resolve => server.close(resolve))};
}

async function tcpRows(port) {
  const {stdout}=await execute('netstat.exe',['-a','-n','-o','-p','TCP'],{windowsHide:true,timeout:2500});
  return stdout.split(/\r?\n/).map(row=>row.trim().split(/\s+/))
    .filter(row=>row[0]==='TCP'&&row[1]?.endsWith(':'+port));
}

async function ownedConnection(child, port) {
  const endpoint=loopback+':'+port;
  for (let wait = 35, attempt = 0; attempt < 15 && active(child); attempt++, wait = Math.min(400, wait * 2)) {
    const listeners=(await tcpRows(port)).filter(row=>/^(?:0\.0\.0\.0|\[::\]):0$/.test(row[2]));
    if (listeners.length) {
      if (listeners.length !== 1 || listeners[0][1] !== endpoint || Number(listeners[0].at(-1)) !== child.pid) {
        throw Error('APPLIANCE_DYNAMIPS_ENDPOINT_IDENTITY_MISMATCH');
      }
      const socket = createConnection({host:loopback,port});
      socket.on('error', () => {});
      try {
        await once(socket,'connect',{signal:AbortSignal.timeout(1000)});
        const peer=loopback+':'+socket.localPort;
        const owned=(await tcpRows(port)).some(row=>row[1]===endpoint&&row[2]===peer&&Number(row.at(-1))===child.pid);
        if(!active(child)||!owned)throw Error('APPLIANCE_DYNAMIPS_ENDPOINT_IDENTITY_MISMATCH');
        socket.setNoDelay(true);
        return socket;
      } catch (cause) {
        socket.destroy();
        if(cause.code!=='ECONNREFUSED'||!active(child))throw cause;
      }
    }
    await delay(wait);
  }
  throw Error('APPLIANCE_DYNAMIPS_ENDPOINT_UNAVAILABLE');
}

function controlChannel(socket) {
  const reader = createInterface({input:socket,crlfDelay:Infinity});
  let pending = null;
  reader.on('line',line => {
    if (!pending || !/^\d{3}-/.test(line)) return;
    if (line.startsWith('100-')) pending.resolve();
    else pending.reject(Error('APPLIANCE_DYNAMIPS_CONTROL:' + line.slice(0,240)));
  });
  reader.on('error',error => pending?.reject(error));
  socket.on('close',() => pending?.reject(Error('APPLIANCE_DYNAMIPS_CONTROL_CLOSED')));
  return async command => {
    if (pending || socket.destroyed || /[\r\n]/.test(command)) throw Error('APPLIANCE_DYNAMIPS_CONTROL_UNAVAILABLE');
    let deadline;
    try {
      await new Promise((resolve,reject) => {
        pending = {resolve,reject};
        deadline = setTimeout(() => { socket.destroy(); reject(Error('APPLIANCE_DYNAMIPS_CONTROL_TIMEOUT')); },12000);
        socket.write(command + '\n',error => { if (error) reject(error); });
      });
    } finally {
      clearTimeout(deadline);
      pending = null;
    }
  };
}

function telnet(socket, output) {
  let state = 'data', verb;
  socket.on('data',bytes => {
    const data = [];
    for (const byte of bytes) {
      if (state === 'data') {
        if (byte === 255) state = 'command';
        else data.push(byte);
      } else if (state === 'command') {
        if (byte === 255) data.push(byte);
        if (byte >= 251 && byte <= 254) { verb = byte; state = 'option'; }
        else state = byte === 250 ? 'sub' : 'data';
      } else if (state === 'option') {
        // The VTTY handles its own echo. Reject unneeded negotiation and retain raw guest control bytes.
        if (verb === 251 || verb === 253) {
          const supported = byte === 0 || byte === 3 || (verb === 251 && byte === 1);
          socket.write(Buffer.from([255, verb === 251 ? (supported ? 253 : 254) : (supported ? 251 : 252),byte]));
        }
        state = 'data';
      } else if (state === 'sub') {
        if (byte === 255) state = 'sub-command';
      } else {
        state = byte === 240 ? 'data' : 'sub';
      }
    }
    if (data.length) output(Buffer.from(data));
  });
}

function consoleTransport(child, initial, port, control, exited) {
  let channel = initial, output, onExit, lastExit, started = false, stopping = false;
  let recovery, tail = Promise.resolve();
  const attach = socket => {
    channel = socket;
    telnet(socket,bytes => output(bytes));
    socket.once('close',() => {
      if (!stopping && active(child)) void reconnect().catch(() => {});
    });
    socket.resume();
  };
  const reconnect = () => recovery ??= ownedConnection(child,port).then(socket => {
    if (stopping || !active(child)) { socket.destroy(); throw Error('DEVICE_SERIAL_UNAVAILABLE'); }
    attach(socket);
    return socket;
  }).finally(() => { recovery = null; });
  void exited.then(result => {
    channel.destroy();
    lastExit = result;
    onExit?.(lastExit);
  });
  initial.pause();
  return {
    pid:child.pid,
    start:() => { if (!started) { started = true; attach(initial); } },
    onData:callback => { output = callback; },
    onExit:callback => { onExit = callback; if (lastExit) callback(lastExit); },
    write:bytes => {
      const packet = Buffer.from(bytes.toString('latin1').replaceAll('\xff','\xff\xff'),'latin1');
      const item = tail.then(async () => {
        if (!active(child) || stopping) throw Error('DEVICE_SERIAL_UNAVAILABLE');
        const socket = channel.destroyed ? await reconnect() : channel;
        if (stopping || socket.destroyed) throw Error('DEVICE_SERIAL_UNAVAILABLE');
        await new Promise((resolve,reject) => socket.write(packet,error =>
          error ? reject(Error('TERMINAL_INPUT_DELIVERY_UNCERTAIN')) : resolve()));
      });
      tail = item.catch(() => {});
      return item;
    },
    resize:() => {},
    kill:() => {
      if (!active(child) || stopping) return;
      stopping = true;
      void Promise.race([control(`vm stop ${vm}`),delay(1900)]).catch(() => {}).finally(() => {
        if (active(child)) child.kill();
      });
    },
  };
}

export async function startDynamipsConsole({executable,cwd,specification,ports,asset,mac,recovery,seedStartup,releasePorts}) {
  const bindingOptions=await verifiedBindingOptions(executable);
  const controlEndpoint = await reservePort();
  let serialEndpoint, child, exited, controlSocket;
  let diagnostic='';
  try {
    serialEndpoint = await reservePort();
    await releasePorts();
    await controlEndpoint.release();
    const args = ['-H', loopback + ':' + controlEndpoint.port,...bindingOptions];
    child = spawn(executable,args,{cwd,windowsHide:true,stdio:['ignore','pipe','pipe']});
    for (const stream of [child.stdout,child.stderr]) stream.on('data',chunk => { diagnostic = (diagnostic + chunk).slice(-2500); });
    exited = new Promise(resolve => {
      child.once('error',error => resolve({error:error.code || error.message}));
      child.once('exit',(exitCode,signal) => resolve({exitCode,signal}));
    });
    void exited.then(() => controlSocket?.destroy());
    controlSocket = await ownedConnection(child,controlEndpoint.port);
    const command = controlChannel(controlSocket);
    const platform = 'c' + specification.platform;
    const commands = [`vm create ${vm} 0 ${platform}`,
      `vm set_ram ${vm} ${specification.memMiB}`, `vm set_nvram ${vm} ${specification.nvram}`,
      `vm set_sparse_mem ${vm} 1`,`${platform} set_mac_addr ${vm} ${mac}`,
      `vm set_ios ${vm} ${quote(asset)}`, `vm set_con_tcp_port ${vm} ${serialEndpoint.port}`];
    if(platform==='c7200'){
      const {npe,midplane,slots,disk0,disk1}=specification.hardware;
      commands.push(`c7200 set_npe ${vm} ${npe}`,`c7200 set_midplane ${vm} ${midplane}`,
        `vm set_disk0 ${vm} ${disk0}`,`vm set_disk1 ${vm} ${disk1}`);
      for(const {adapter,card} of slots)commands.push(`vm slot_add_binding ${vm} ${adapter} 0 ${card}`);
      if(seedStartup)commands.push(`vm set_config ${vm} ${quote(seedStartup)}`);
    }
    if (specification.idlePc) commands.push(`vm set_idle_pc ${vm} ${specification.idlePc}`);
    if (recovery?.args.length) {
      const config = new Map(Array.from({length:recovery.args.length / 2},(_,index) => recovery.args.slice(index * 2,index * 2 + 2)));
      commands.push(`vm set_config ${vm} ` + quote(config.get('--startup-config') || '') +
        (config.has('--private-config') ? ' ' + quote(config.get('--private-config')) : ''));
    }
    for (const [index,port] of ports.entries()) {
      const nio = 'cep' + index;
      const slot=specification.ports[index];
      commands.push('nio create_udp ' + nio + ' ' + port.enginePort + ' ' + loopback + ' ' + port.fabricPort,
        `vm slot_add_nio_binding ${vm} ${slot.adapter} ${slot.port} ${nio}`);
    }
    for (const configure of commands) await command(configure);
    await serialEndpoint.release();
    await command(`vm start ${vm}`);
    const initial = await ownedConnection(child,serialEndpoint.port);
    return {args, transport:consoleTransport(child,initial,serialEndpoint.port,command,exited),
      endpoint:{transport:'dynamips-vtty-tcp',address:loopback,port:serialEndpoint.port}};
  } catch (cause) {
    if(diagnostic)cause.dynamipsDiagnostic=diagnostic;
    controlSocket?.destroy();
    if (child?.pid && active(child)) {
      child.kill();
      if (!await Promise.race([exited,delay(3700,null,{ref:false})])) {
        throw Object.assign(cause,{uncertain:true,processId:child.pid});
      }
    }
    throw cause;
  } finally {
    await Promise.all([controlEndpoint.release(),serialEndpoint?.release()]);
  }
}
