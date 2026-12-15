import {createSocket} from 'node:dgram';
import {open,unlink} from 'node:fs/promises';
import {once} from 'node:events';

const maxFrame = 9216;
const address = '127.0.0.1';

function closeSocket(socket){
  if(!socket)return;
  try{socket.close();}catch(error){if(error.code!=='ERR_SOCKET_DGRAM_NOT_RUNNING')throw error;}
}

async function listen(port=0) {
  const socket = createSocket('udp4');
  const listening = once(socket, 'listening');
  socket.bind({address, port, exclusive: true});
  try {
    await listening;
    return socket;
  } catch (error) {
    closeSocket(socket);
    throw error;
  }
}

function packet(frame) {
  const timestamp = Date.now();
  const header = Buffer.alloc(16);
  header.writeUInt32LE(Math.floor(timestamp / 1000), 0);
  header.writeUInt32LE((timestamp % 1000) * 1000, 4);
  header.writeUInt32LE(frame.length, 8);
  header.writeUInt32LE(frame.length, 12);
  return Buffer.concat([header, frame]);
}

function vlanFrame(frame, vlan) {
  const tag = Buffer.alloc(4);
  tag.writeUInt16BE(0x8100);
  tag.writeUInt16BE(vlan, 2);
  return Buffer.concat([frame.subarray(0, 12), tag, frame.subarray(12)]);
}

function ingress(frame, endpoint) {
  const tagType = frame.readUInt16BE(12);
  if (tagType === 0x88a8 && endpoint.vlanMode !== 'transparent') return null;
  if (tagType !== 0x8100) {
    if (endpoint.vlanMode === 'trunk') return null;
    return {vlan: endpoint.vlan ?? 0, frame};
  }
  if (frame.length < 18 || endpoint.vlanMode === 'access') return null;
  const vlan = frame.readUInt16BE(14) & 0xfff;
  if (endpoint.vlanMode === 'transparent') return {vlan, frame};
  if (!vlan || vlan === 4095 || [0x8100, 0x88a8].includes(frame.readUInt16BE(16))) return null;
  return {vlan, frame: Buffer.concat([frame.subarray(0, 12), frame.subarray(16)])};
}

export class EthernetFabric {
  ports = new Map();
  links = new Map();
  pendingPorts = new Map();
  closing = false;
  shutdownPromise = null;

  // Acquire the exact logical port before any asynchronous socket bind.
  // A reservation, recovered endpoint and stream must share this admission.
  claimPort(id){
    if(this.closing)throw Error('APPLIANCE_FABRIC_CLOSING');
    if(this.ports.has(id)||this.pendingPorts.has(id))throw Error('APPLIANCE_PORT_ALREADY_BOUND');
    let finish;
    const settled=new Promise(resolve=>{finish=resolve;});
    this.pendingPorts.set(id,settled);
    return ()=>{if(this.pendingPorts.get(id)===settled)this.pendingPorts.delete(id);finish();};
  }

  async reserve(instanceId, portId, medium='ethernet') {
    const id = instanceId + '/' + portId;
    const release=this.claimPort(id);
    let socket,reservation;
    try {
      socket=await listen();
      reservation=await listen();
      if(this.closing)throw Error('APPLIANCE_FABRIC_CLOSING');
      const port = {
        id, medium, socket, reservation, enginePort: reservation.address().port,
        fabricPort: socket.address().port, received: 0, sent: 0, errors: 0, linkId: null,
      };
      socket.on('error', () => port.errors++);
      socket.on('message', (frame, sender) => {
        if (sender.address !== address || sender.port !== port.enginePort) return;
        this.receive(port,frame);
      });
      this.ports.set(id, port);
      return port;
    } catch (error) {
      closeSocket(reservation);closeSocket(socket);
      throw error;
    } finally {release();}
  }

  // Rebind only the previously owned exact fabric endpoint after the engine
  // process/UDP endpoint and Run binding have been independently observed.
  async reattach(instanceId,portId,{medium='ethernet',enginePort,fabricPort}){
    const id=instanceId+'/'+portId;
    if(![enginePort,fabricPort].every(p=>Number.isInteger(p)&&p>0&&p<=65535)||enginePort===fabricPort)
      throw Error('APPLIANCE_PORT_RECOVERY_BINDING_INVALID');
    const release=this.claimPort(id);
    let socket;
    try{
      socket=await listen(fabricPort);
      if(this.closing)throw Error('APPLIANCE_FABRIC_CLOSING');
      const port={id,medium,socket,reservation:null,enginePort,fabricPort,received:0,sent:0,errors:0,linkId:null};
      socket.on('error',()=>port.errors++);
      socket.on('message',(frame,sender)=>{
        if(sender.address===address&&sender.port===port.enginePort)this.receive(port,frame);
      });
      this.ports.set(id,port);this.attachToLinks(port);return port;
    }catch(error){closeSocket(socket);throw error;}finally{release();}
  }

  attachStream(instanceId,portId,stream) {
    const id=instanceId+'/'+portId;
    if(this.closing)throw Error('APPLIANCE_FABRIC_CLOSING');
    if(this.ports.has(id)||this.pendingPorts.has(id))throw Error('APPLIANCE_PORT_ALREADY_BOUND');
    const port={id,stream,medium:'ethernet',received:0,sent:0,errors:0,linkId:null};
    this.ports.set(id,port);
    this.attachToLinks(port);
    stream.onFrame=frame=>this.receive(port,frame);
    return port;
  }

  receive(port,frame) {
    if(this.ports.get(port.id)!==port||frame.length<(port.medium==='serial'?1:14)||frame.length>maxFrame)return;
    port.received++;
    this.forward(port,frame);
  }

  releaseReservation(port) {
    return new Promise(resolve => {
      const socket = port.reservation;
      port.reservation = null;
      if (socket) socket.close(resolve);
      else resolve();
    });
  }

  removePort(port) {
    // An old asynchronous cleanup must not remove a replacement attachment.
    if(this.ports.get(port.id)!==port)return false;
    this.ports.delete(port.id);
    closeSocket(port.reservation);port.reservation=null;
    closeSocket(port.socket);
    if(port.stream)port.stream.onFrame=null;
    return true;
  }

  setLink({id, kind, endpoints, medium='ethernet'}) {
    const prior = this.links.get(id);
    for (const endpoint of endpoints) {
      const port = this.ports.get(endpoint.id);
      if (port?.linkId && port.linkId !== id) throw Error('APPLIANCE_PORT_ALREADY_CONNECTED');
    }
    for (const endpoint of prior?.endpoints ?? []) {
      const port = this.ports.get(endpoint.id);
      if (port?.linkId === id) port.linkId = null;
    }
    this.links.set(id, {id, kind, medium, endpoints, learned: new Map(), capture: prior?.capture ?? null});
    for (const endpoint of endpoints) {
      const port = this.ports.get(endpoint.id);
      if (port) port.linkId = id;
    }
  }

  attachToLinks(port) {
    for (const link of this.links.values()) {
      if (link.endpoints.some(endpoint => endpoint.id === port.id)) port.linkId = link.id;
    }
  }

  async removeLink(id) {
    const link = this.links.get(id);
    if (!link) return;
    this.setLink({id, kind: link.kind, endpoints: []});
    this.links.delete(id);
    if (link.capture) await this.closeCapture(link.capture);
  }

  forward(port, frame) {
    const link = this.links.get(port.linkId);
    const origin = link?.endpoints.find(endpoint => endpoint.id === port.id);
    if (!origin||link.medium!==port.medium) return;
    if(link.medium==='serial'){
      const other=link.endpoints.find(endpoint=>endpoint.id!==port.id);
      const peer=this.ports.get(other?.id);
      if(peer?.medium==='serial'&&!peer.reservation)this.deliver(peer,frame);
      return;
    }
    const accepted = ingress(frame, origin);
    if (!accepted) return;
    this.record(link.capture, frame);
    const {vlan} = accepted;
    const source = frame.subarray(6, 12).toString('hex');
    const destination = frame.subarray(0, 6).toString('hex');
    if (link.kind === 'switch' && !(frame[6] & 1)) {
      if (link.learned.size >= 8192) link.learned.delete(link.learned.keys().next().value);
      link.learned.set(vlan + ':' + source, {id: port.id, at: Date.now()});
    }
    const known = !(frame[0] & 1) && link.learned.get(vlan + ':' + destination);
    const target = known && Date.now() - known.at < 300000 ? known.id : null;
    for (const endpoint of link.endpoints) {
      if (endpoint.id === port.id || (target && target !== endpoint.id)) continue;
      const peer = this.ports.get(endpoint.id);
      if (!peer || peer.reservation || peer.stream?.closed || (endpoint.vlanMode === 'access' && endpoint.vlan !== vlan)) continue;
      if (endpoint.vlanMode === 'trunk' && !vlan) continue;
      const outgoing = endpoint.vlanMode === 'trunk' ? vlanFrame(accepted.frame, vlan) : accepted.frame;
      this.deliver(peer,outgoing);
    }
  }

  deliver(peer,frame) {
    const sent=error=>{
      if(error)peer.errors++;
      else peer.sent++;
    };
    if(peer.stream)peer.stream.send(frame,sent);
    else peer.socket.send(frame,peer.enginePort,address,sent);
  }

  descriptor(id) {
    const link = this.links.get(id);
    if (!link) return null;
    return {
      id, kind: link.kind, medium:link.medium,
      ports: link.endpoints.map(endpoint => {
        const port = this.ports.get(endpoint.id);
        return {...endpoint, attached: !!port && !port.reservation && !port.stream?.closed, received: port?.received ?? 0,
          sent: port?.sent ?? 0, errors: port?.errors ?? 0};
      }),
      capture: link.capture && this.captureReceipt(link.capture),
    };
  }

  // Object identity is an admission token, not a persisted link identifier.
  // A delete/recreate may reuse both the logical ID and numeric revision.
  captureTarget(id){return this.links.get(id);}

  async startCapture(id, path, limit, expectedLink=this.captureTarget(id)) {
    if(this.closing)throw Error('APPLIANCE_FABRIC_CLOSING');
    const link = this.links.get(id);
    if(link!==expectedLink)throw Error('APPLIANCE_CAPTURE_LINK_CHANGED');
    if (!link || link.capture) throw Error('APPLIANCE_CAPTURE_ALREADY_ACTIVE_OR_LINK_MISSING');
    if(link.medium!=='ethernet')throw Error('APPLIANCE_CAPTURE_SERIAL_FORMAT_UNAVAILABLE');
    const fd = await open(path, 'wx');
    try {
      // PCAP, little-endian microseconds, Ethernet link-layer type.
      const header = Buffer.from('d4c3b2a10200040000000000000000000024000001000000', 'hex');
      await fd.writeFile(header);
      if (this.closing || this.links.get(id) !== link || link.capture) throw Error('APPLIANCE_CAPTURE_LINK_CHANGED');
      link.capture = {fd, path, limit, count: 0, bytes: header.length, chain: Promise.resolve(),
        pending: 0, dropped: 0, error: null, limited: false};
      return this.captureReceipt(link.capture);
    } catch (error) {
      try { await fd.close(); } finally { await unlink(path); }
      throw error;
    }
  }

  record(capture, frame) {
    if (!capture || capture.error || capture.limited) return;
    const bytes = packet(frame);
    if (capture.bytes + bytes.length > capture.limit) {
      capture.limited = true;
      return;
    }
    if (capture.pending + bytes.length > 2 * 1024 * 1024) {
      capture.dropped++;
      return;
    }
    capture.bytes += bytes.length;
    capture.pending += bytes.length;
    capture.chain = capture.chain.then(async () => {
      if (capture.error) return;
      await capture.fd.writeFile(bytes);
      capture.count++;
    }).catch(error => {
      capture.error = error.code ?? 'APPLIANCE_CAPTURE_WRITE_FAILED';
    }).finally(() => { capture.pending -= bytes.length; });
  }

  captureReceipt(capture) {
    return {path: capture.path, packets: capture.count, dropped: capture.dropped, bytes: capture.bytes,
      limited: capture.limited, error: capture.error};
  }

  async closeCapture(capture) {
    try {
      await capture.chain;
      await capture.fd.sync();
    } finally {
      await capture.fd.close();
    }
    return this.captureReceipt(capture);
  }

  async stopCapture(id) {
    const link = this.links.get(id);
    if (!link?.capture) throw Error('APPLIANCE_CAPTURE_NOT_ACTIVE');
    const capture = link.capture;
    link.capture = null;
    return this.closeCapture(capture);
  }

  async shutdown() {
    if(this.shutdownPromise)return this.shutdownPromise;
    this.closing=true;
    this.shutdownPromise=(async()=>{
      // In-flight binds either finish before close or release owned sockets
      // without publishing. Never leave an admitted port after shutdown.
      await Promise.all([...this.pendingPorts.values()]);
      try{await Promise.all([...this.links.keys()].map(id=>this.removeLink(id)));}
      finally{for(const port of [...this.ports.values()])this.removePort(port);}
    })();
    return this.shutdownPromise;
  }
}
