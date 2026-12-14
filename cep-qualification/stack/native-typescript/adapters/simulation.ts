import {RUNTIME_ADAPTER_CONTRACT} from '../foundation/operational.js';
/** Canonical simulated device state. It has no terminal or presentation knowledge. */
export interface SimulatedInterface {id:string; up:boolean; address:string|null;}
export interface SimulatedService {id:string; running:boolean;}
export interface SimulatedRoute {destination:string; interfaceId:string;}
export interface SimulatedLink {id:string; interfaceId:string; peerId:string; peerInterfaceId:string;}
export interface SimulatedDevice {
  id:string; name:string; up:boolean|null; capabilities:string[]; version?:number; deviceClass?:string;
  interfaces?:SimulatedInterface[]; services?:SimulatedService[]; routes?:SimulatedRoute[];
  names?:Record<string,string>; links?:SimulatedLink[]; observedOnly?:boolean;
}
type SimulationCommand={id:string;raw:string;args?:string[];capability?:string};
const deviceCommands=[
  {usage:'show interfaces',id:'interface.show',match:/^show interfaces$/i,capability:'SIM_INTERFACES'},
  {usage:'interface <id> up|down',id:'interface.power',match:/^interface (\S+) (up|down)$/i,capability:'SIM_INTERFACES'},
  {usage:'interface <id> address <IPv4/CIDR>',id:'interface.address',match:/^interface (\S+) address (\S+)$/i,capability:'SIM_INTERFACES'},
  {usage:'show routes',id:'route.show',match:/^show routes$/i,capability:'SIM_ROUTES'},
  {usage:'resolve <name>',id:'name.resolve',match:/^resolve (\S+)$/i,capability:'SIM_NAMES'},
  {usage:'show services',id:'service.show',match:/^show services$/i,capability:'SIM_SERVICES'},
  {usage:'service <id> start|stop',id:'service.power',match:/^service (\S+) (start|stop)$/i,capability:'SIM_SERVICES'},
  {usage:'probe <device-id>',id:'topology.probe',match:/^probe (\S+)$/i,capability:'SIM_LINKS'}
];
const baseHelp='show status | show topology | shutdown | no shutdown | help';
export function validSimulatedNetwork(address:string){
  const cidr=/^((?:\d{1,3}\.){3}\d{1,3})\/(\d{1,2})$/.exec(address);
  return !!cidr&&Number(cidr[2])<=32&&cidr[1].split('.').every(part=>String(Number(part))===part&&Number(part)<=255);
}
interface SimulationPresentationTransition { sequence: number; state: string; detail: string; }
export interface SimulationPresentation { state: string; detail: string; sequence: number; transitions: SimulationPresentationTransition[]; }
export interface SimulationSession { id: string; deviceId: string; runId: string; epoch: number; recorded: boolean; lines: Array<{command: string; semanticCommand: string; output: string}>; history: string[]; presentation: SimulationPresentation; }
export interface SimulationReceipt { sequence: number; sessionId: string; deviceId: string; command: string; semanticCommand: string; output: string; changed: boolean; provider: string; runtimeTruth: string; presentation: SimulationPresentation; observedAt?: string; runId?: string; providerEpoch?: number; }
export class SimulatedDeviceEngine {
  declare devices: SimulatedDevice[];
  constructor(devices){this.devices=structuredClone(devices);}
  device(id){const device=this.devices.find(d=>d.id===id);if(!device)throw Error('UNKNOWN_DEVICE');return device;}
  apply(id,semantic){const device=this.device(id);if(semantic==='device.shutdown'){const changed=device.up===true;device.up=false;return {changed,state:'DOWN'}}if(semantic==='device.enable'){const changed=device.up===false;device.up=true;return {changed,state:'UP'}}return {changed:false,state:device.up?'UP':'DOWN'};}
  linkUp(device:SimulatedDevice,link:SimulatedLink){
    const peer=this.devices.find(item=>item.id===link.peerId);
    return device.up===true&&peer?.up===true&&device.interfaces?.some(item=>item.id===link.interfaceId&&item.up)===true&&
      peer.interfaces?.some(item=>item.id===link.peerInterfaceId&&item.up)===true;
  }
  topology(){
    const devices=this.devices.filter(device=>device.capabilities.includes('OPEN_TERMINAL')||device.observedOnly===true);
    return [...devices.map(device=>device.id+'='+(device.up?'UP':'DOWN')),
      ...devices.flatMap(device=>(device.links||[]).map(link=>
        device.id+'/'+link.interfaceId+' → '+link.peerId+'/'+link.peerInterfaceId+' '+(this.linkUp(device,link)?'UP':'DOWN')))].join('\n');
  }
  execute(device:SimulatedDevice,command:SimulationCommand):{output:string;changed?:boolean;error?:boolean}|null{
    if(!command.capability)return null;
    if(!device.capabilities.includes(command.capability))return {output:'Unavailable for '+device.id+': '+command.capability,error:true};
    const [id,value]=command.args||[];
    const interfaces=device.interfaces||[],services=device.services||[];
    switch(command.id){
      case 'interface.show':return {output:interfaces.map(item=>item.id+' '+(item.up?'UP':'DOWN')+' '+(item.address??'UNASSIGNED')).join('\n')||'No interfaces configured.'};
      case 'interface.power':
      case 'interface.address':{
        const item=interfaces.find(candidate=>candidate.id===id);
        if(!item)return {output:'Unknown interface: '+id,error:true};
        if(command.id==='interface.address'){
          if(!validSimulatedNetwork(value))return {output:'Expected an IPv4 address with CIDR prefix.',error:true};
          const changed=item.address!==value;item.address=value;return {output:id+' '+item.address,changed};
        }
        const up=value.toLowerCase()==='up',changed=item.up!==up;item.up=up;
        return {output:id+' '+(up?'UP':'DOWN'),changed};
      }
      case 'route.show':
        return {output:(device.routes||[]).map(route=>route.destination+' via '+route.interfaceId+' '+(device.up&&interfaces.some(item=>item.id===route.interfaceId&&item.up)?'ACTIVE':'INACTIVE')).join('\n')||'No routes configured.'};
      case 'name.resolve':{
        const name=id.toLowerCase(),target=device.names&&Object.hasOwn(device.names,name)?device.names[name]:null;
        return target?{output:id+' → '+target}:{output:'Name is absent from the modeled namespace: '+id,error:true};
      }
      case 'service.show':return {output:services.map(item=>item.id+' '+(item.running&&device.up?'RUNNING':'STOPPED')).join('\n')||'No services configured.'};
      case 'service.power':{
        const item=services.find(candidate=>candidate.id===id);
        if(!item)return {output:'Unknown service: '+id,error:true};
        const running=value.toLowerCase()==='start';
        if(running&&!device.up)return {output:'Device is down: '+device.id,error:true};
        const changed=item.running!==running;item.running=running;
        return {output:id+' '+(running?'RUNNING':'STOPPED'),changed};
      }
      case 'topology.probe':{
        const links=(device.links||[]).filter(link=>link.peerId===id);
        if(!links.length)return {output:'No modeled direct link to '+id,error:true};
        const reachable=links.some(link=>this.linkUp(device,link));
        return {output:(reachable?'Modeled direct link up: ':'Modeled direct link down: ')+id,error:!reachable};
      }
      default:return null;
    }
  }
}
/** Deterministic in-browser adapter. Parser, simulation engine and receipts are explicit boundaries. */
export class InternalSimulationAdapter {
  declare kind: string;
  declare runId: string;
  declare engine: SimulatedDeviceEngine;
  declare devices: SimulatedDevice[];
  declare sessions: Map<string, SimulationSession>;
  declare events: SimulationReceipt[];
  declare invocations: Map<string, {digest: string; receipt: SimulationReceipt}>;
  declare authored: string;
  declare epoch: number;
  declare connected: boolean;
  declare nextSession: number;
  declare presentationSequence: number;
  constructor(){this.kind='InternalSimulationAdapter';this.runId='simulation-001';this.engine=new SimulatedDeviceEngine([{id:'device-a',name:'Router A',up:true,capabilities:['OPEN_TERMINAL']},{id:'device-b',name:'Switch B',up:true,capabilities:['OPEN_TERMINAL']},{id:'note-c',name:'Design note',up:null,capabilities:[]}]);this.devices=this.engine.devices;this.sessions=new Map();this.events=[];this.invocations=new Map();this.authored=JSON.stringify(this.devices);this.epoch=1;this.connected=true;this.nextSession=1;this.presentationSequence=0;}
  capable(id){return this.devices.find(d=>d.id===id)?.capabilities.includes('OPEN_TERMINAL')===true;}
  descriptor(){return {contract:RUNTIME_ADAPTER_CONTRACT,id:this.kind,label:'Internal simulation',inputLabel:'sim >',help:'Commands: help, show status, show topology, shutdown, no shutdown',commandOwner:this.kind,sessionOwner:this.kind,capabilities:['OPEN_TERMINAL','runtime.input','runtime.recorded'],connected:this.connected,runtimeTruth:'INTERNAL_SIMULATION',nativeTerminal:false,pty:false,powershell:false,ssh:false,persistence:false,prompt:session=>{const device=this.devices.find(item=>item.id===session.deviceId),name=String(device?.name||session.deviceId).trim(),short=name.length>28?name.slice(0,27)+'…':name;return `sim:${short} > `}};}
  session(id){return this.sessions.get(id)||null;}
  completionCandidates(sessionId:string,query:string){
    const session=this.sessions.get(sessionId);
    if(!session||!this.connected||session.epoch!==this.epoch||session.recorded)return [];
    const device=this.engine.device(session.deviceId),value=query.trimStart().toLowerCase();
    const commands=new Set(baseHelp.split(' | '));
    for(const command of deviceCommands){
      if(!device.capabilities.includes(command.capability))continue;
      if(!command.usage.includes('<')){commands.add(command.usage);continue;}
      switch(command.id){
        case 'interface.power':
          for(const iface of device.interfaces||[])for(const action of ['up','down'])commands.add('interface '+iface.id+' '+action);
          break;
        case 'interface.address':
          for(const iface of device.interfaces||[])commands.add('interface '+iface.id+' address ');
          break;
        case 'name.resolve':
          for(const name of Object.keys(device.names||{}))commands.add('resolve '+name);
          break;
        case 'service.power':
          for(const service of device.services||[])for(const action of ['start','stop'])commands.add('service '+service.id+' '+action);
          break;
        case 'topology.probe':
          for(const link of device.links||[])commands.add('probe '+link.peerId);
          break;
      }
    }
    return [...commands].filter(command=>command.toLowerCase().startsWith(value)).slice(0,60);
  }
  _transition(session,state,detail){const transition={sequence:++this.presentationSequence,state,detail:String(detail||'')};const prior=Array.isArray(session.presentation?.transitions)?session.presentation.transitions:[];session.presentation={state,detail:transition.detail,sequence:transition.sequence,transitions:[...prior,transition].slice(-12)};return transition;}
  open(id){if(!this.capable(id))throw Error('CAPABILITY_UNAVAILABLE');let s=[...this.sessions.values()].find(s=>s.deviceId===id);if(!s){s={id:`sim-session-${this.nextSession++}`,deviceId:id,runId:this.runId,epoch:this.epoch,recorded:false,lines:[],history:[],presentation:{state:'idle',detail:'Internal simulation ready.',sequence:0,transitions:[]}};this.sessions.set(s.id,s)}else if(this.connected&&s.epoch===this.epoch&&s.presentation?.state==='unavailable')this._transition(s,'idle','Internal simulation available.');return s;}
  parse(command):SimulationCommand{
    const value=command.trim(),known={'show status':'device.status','shutdown':'device.shutdown','no shutdown':'device.enable','show topology':'topology.show','help':'runtime.help'};
    const exact=value.toLowerCase();
    if(Object.hasOwn(known,exact))return {id:known[exact],raw:command};
    for(const registered of deviceCommands){
      const match=registered.match.exec(value);
      if(match)return {id:registered.id,raw:command,args:match.slice(1),capability:registered.capability};
    }
    if(/^(?:interface|service|resolve|probe|show (?:interfaces|routes|services))\b/i.test(value)){
      return {id:'runtime.invalid-arguments',raw:command};
    }
    return {id:'runtime.unsupported',raw:command};
  }
  input(sessionId: string,command: string,invocationId: string): SimulationReceipt {const digest=JSON.stringify([sessionId,command]);if(this.invocations.has(invocationId)){const r=this.invocations.get(invocationId);if(r.digest!==digest)throw Error('INVOCATION_COLLISION');return r.receipt}const s=this.sessions.get(sessionId);if(!s)throw Error('STALE_SESSION');if(!this.connected){this._transition(s,'unavailable','Internal simulation provider is disconnected.');throw Error('PROVIDER_DISCONNECTED')}if(s.epoch!==this.epoch){this._transition(s,'unavailable','Session epoch is stale. Reopen or reconnect the simulated session.');throw Error('STALE_SESSION')}if(s.recorded){this._transition(s,'read-only','Recorded simulation evidence is read only.');throw Error('RECORDED_READ_ONLY')}const d=this.engine.device(s.deviceId),semantic=this.parse(command);this._transition(s,'running',`Executing ${semantic.id} in InternalSimulationAdapter.`);let output,changed=false;
    try{
      const modeled=this.engine.execute(d,semantic);
      if(modeled){output=modeled.output;changed=modeled.changed===true;}
      else if(semantic.id==='device.status')output=`${d.name}: ${d.up?'UP':'DOWN'}; run=${this.runId}; epoch=${this.epoch}`;
      else if(semantic.id==='device.shutdown'||semantic.id==='device.enable'){const result=this.engine.apply(d.id,semantic.id);changed=result.changed;output=`${d.name}: interface ${result.state} (simulation)`;}
      else if(semantic.id==='topology.show')output=this.engine.topology();
      else if(semantic.id==='runtime.help')output=[baseHelp,...deviceCommands.filter(entry=>d.capabilities.includes(entry.capability)).map(entry=>entry.usage)].join(' | ');
      else if(semantic.id.startsWith('run.simulated-'))output=`Explicit ${semantic.id} outcome observation in isolated InternalSimulationAdapter only; not an external Lab or Scenario result.`;
      else if(semantic.id==='runtime.invalid-arguments')output='Invalid simulation command arguments. Type help.';
      else output=`Unsupported simulation command: ${command}. Type help.`;
      const terminalState=modeled?.error||['runtime.unsupported','runtime.invalid-arguments'].includes(semantic.id)?'error':'completed',detail=terminalState==='error'?output:`Completed ${semantic.id} in InternalSimulationAdapter.`;
      this._transition(s,terminalState,detail);
      const receipt={sequence:this.events.length+1,sessionId,deviceId:d.id,command,semanticCommand:semantic.id,output,changed,provider:this.kind,runtimeTruth:'INTERNAL_SIMULATION',presentation:structuredClone(s.presentation)};this.events.push(receipt);s.lines.push({command,semanticCommand:semantic.id,output});s.history.push(command);this.invocations.set(invocationId,{digest,receipt});return receipt;
    }catch(error){this._transition(s,'error',String(error?.message||error));throw error}
  }
  disconnect(){this.connected=false;this.epoch++;for(const session of this.sessions.values())this._transition(session,'unavailable','Internal simulation provider is disconnected.');}
  reconnect(id){const s=this.sessions.get(id);if(!s)throw Error('UNKNOWN_SESSION');this.connected=true;s.epoch=this.epoch;this._transition(s,'idle','Internal simulation reconnected.');return s;}
  recorded(){return {kind:'RecordedResult',readOnly:true,runId:this.runId,events:structuredClone(this.events),devices:structuredClone(this.devices),runtimeTruth:'INTERNAL_SIMULATION',nativeTerminal:false,pty:false,powershell:false,ssh:false,persistence:false}}
}
