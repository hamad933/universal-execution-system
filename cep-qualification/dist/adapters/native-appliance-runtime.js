import {WindowsTerminalRuntimeAdapter} from './windows-terminal-runtime.js';
import {RUNTIME_ADAPTER_CONTRACT} from '../foundation/operational.js';














export function applianceEndpoint(route       )        {
  const query = new URLSearchParams(globalThis.location?.search || '');
  const requestedPort = Number(query.get('persistencePort'));
  const port = Number.isSafeInteger(requestedPort) && requestedPort >= 1024 && requestedPort <= 65535 ? requestedPort : 4174;
  return 'http://127.0.0.1:' + port + '/v1/appliances/' + route;
}








export async function readApplianceReadiness(profileIds         )                               {
  if (!profileIds.length) return [];
  return (await applianceRequest                                 ('preflight',{profileIds:[...new Set(profileIds)]})).profiles;
}

export async function applianceRequest   (route       , body        )            {
  const response = await fetch(applianceEndpoint(route), body ? {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body),
  } : {cache:'no-store'});
  const value = await response.json();
  if (!response.ok || value.ok !== true) {
    throw Object.assign(Error(value.code || 'APPLIANCE_REQUEST_FAILED'),{status:response.status,instances:value.instances});
  }
  return value;
}

export function applianceAction   (action       , input        = {}, operationId        = crypto.randomUUID()) {
  return applianceRequest   ('action/' + action, {...input,operationId});
}

export function deviceChannel(instance               )               {
  if (!instance.runtime?.epoch) throw Error('APPLIANCE_CHANNEL_NOT_CURRENT');
  return {runId:instance.runId,instanceId:instance.id,epoch:instance.runtime.epoch};
}

export class NativeApplianceRuntimeAdapter extends WindowsTerminalRuntimeAdapter {
  constructor() {
    super();
    this.kind = 'NativeApplianceRuntimeAdapter';
  }

  descriptor() {
    return {...super.descriptor(), label:'Device', help:'Raw device console', runtimeTruth:'DEVICE',
      pty:false,conpty:false,powershell:false,ssh:false,
      capabilities:['OPEN_TERMINAL','runtime.raw-input','runtime.reattach']};
  }

  acceptsRemote(remote) {
    return remote?.runtimeTruth === 'DEVICE' && Boolean(remote.deviceBinding?.instanceId);
  }

  _shape(remote,profile,label=null) {
    return Object.assign(super._shape(remote,profile,label),{deviceBinding:remote.deviceBinding});
  }

  async openDevice(instance               ) {
    const request = deviceChannel(instance);
    const {session} = await applianceRequest               ('console',request);
    if (session?.id !== instance.runtime.sessionId || session.deviceBinding?.epoch !== request.epoch ||
        session.deviceBinding?.instanceId !== instance.id || session.runId !== instance.runId) {
      throw Error('APPLIANCE_CONSOLE_IDENTITY_MISMATCH');
    }
    const local = this.session(session.id) ?? await this.attachSession(session.id,{label:instance.name});
    if (local.epoch !== session.epoch || local.runId !== request.runId) throw Error('APPLIANCE_CONSOLE_IDENTITY_MISMATCH');
    return local;
  }
}

export class NativeApplianceDisplayAdapter {
  connected = true;
  sessions = new Map                                                            ();

  descriptor() {
    return {id:'NativeApplianceDisplayAdapter',contract:RUNTIME_ADAPTER_CONTRACT,label:'Device',
      sessionOwner:'NativeApplianceProvider',capabilities:['runtime.framebuffer','runtime.display-input','runtime.reattach'],
      runtimeTruth:'DEVICE',display:true,connected:this.connected};
  }

  session(id       ) {
    return this.sessions.get(id);
  }

  create(instance               ) {
    if (!instance.capabilities.display) throw Error('APPLIANCE_DISPLAY_UNAVAILABLE');
    const binding = deviceChannel(instance);
    const id = 'display-' + instance.id + '-' + binding.epoch;
    const existing = this.sessions.get(id);
    if (existing) return existing;
    const session = {id,deviceId:instance.nodeId,runId:instance.runId,epoch:binding.epoch,
      deviceBinding:binding,profile:{label:instance.name + ' · Display'},
      presentation:{state:'running',sequence:0,detail:'Guest display',transitions:[]},
      lines:[],history:[]};
    this.sessions.set(id,session);
    return session;
  }
}
