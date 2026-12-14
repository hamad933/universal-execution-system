/** Shared internal simulation vocabulary. No class claims an external OS shell. */
export const INTERNAL_DEVICE_CLASSES=Object.freeze([
 {id:'network-device',ar:'جهاز شبكة',en:'Network device'},
 {id:'router',ar:'موجّه',en:'Router'},{id:'switch',ar:'مبدّل',en:'Switch'},
 {id:'firewall',ar:'جدار حماية',en:'Firewall'},
 {id:'workstation',ar:'محطة عمل',en:'Workstation'},{id:'server',ar:'خادم',en:'Server'}
]);
export function authoredExecutionRole(surface       ,node    ){
 if(!node)return 'object';
 if(['object','task','device'].includes(node.runtimeRole))return node.runtimeRole==='device'?'device':'object';
 if(surface==='enterprise')return ['network device','network-device','firewall','switch','router','workstation','server'].includes(String(node.type).toLowerCase())||['network-device','workstation'].includes(node.deviceClass)?'device':'object';
 return surface==='labs'?node.nodeType==='device'?'device':'object':node.type==='device'?'device':'object';
}
export function supportedAuthoredDeviceClass(surface       ,node    ){
 const raw=String(node?.deviceType||'').trim().toLowerCase();
 if(raw)return INTERNAL_DEVICE_CLASSES.some(c=>c.id===raw)||raw==='network device';
 const legacy=String(node?.type||'').trim().toLowerCase();
 if(INTERNAL_DEVICE_CLASSES.some(c=>c.id===legacy)||legacy==='network device'||surface==='enterprise'&&['network-device','workstation'].includes(node?.deviceClass))return true;
 return node?.runtimeRole===undefined; // Documented pre-role legacy default: internal network device.
}
export function assertAuthoredExecutionRole(surface       ,node    ){
 if(node?.runtimeRole!==undefined&&!['object','task','device'].includes(node.runtimeRole))throw Error('AUTHORED_EXECUTION_ROLE_INVALID');
 if(authoredExecutionRole(surface,node)==='device'&&!supportedAuthoredDeviceClass(surface,node))throw Error('SUPPORTED_SIMULATION_DEVICE_CLASS_REQUIRED');
 return true;
}
/** Explicit role and a separately selected simulation class; visual type/icon are independent. */
export function authoredRolePatch(surface       ,node    ,role       ,deviceType        ){
 if(!['object','task','device'].includes(role))throw Error('AUTHORED_EXECUTION_ROLE_INVALID');
 const device=role==='device';if(device&&!INTERNAL_DEVICE_CLASSES.some(c=>c.id===deviceType))throw Error('SUPPORTED_SIMULATION_DEVICE_CLASS_REQUIRED');
 if(surface==='enterprise')return {runtimeRole:device?'device':'object',deviceClass:device?(deviceType==='workstation'?'workstation':'network-device'):'object',...(device?{deviceType}:{})};
 if(surface==='labs')return {runtimeRole:device?'device':'object',nodeType:device?'device':node.nodeType==='device'?'action':node.nodeType,...(device?{deviceType}:{})};
 if(surface==='scenarios')return {runtimeRole:device?'device':'object',...(node.kind==='task'?{type:device?'device':node.type==='device'?'task':node.type}:{}),...(device?{deviceType}:{})};
 throw Error('AUTHORED_EXECUTION_ROLE_OWNER_REQUIRED');
}
export function authoredDeviceClass(node    ){
 const raw=String(node?.deviceType||node?.type||'').trim().toLowerCase();
 return INTERNAL_DEVICE_CLASSES.some(c=>c.id===raw)?raw:raw==='network device'?'network-device':node?.deviceClass==='workstation'?'workstation':'network-device';
}
export function authoredNodeContract(surface       ,node    ){
 return JSON.stringify({schema:'cep.node-execution.v1',surface,id:node?.id,
  role:surface==='enterprise'?node?.deviceClass||'type-derived':surface==='labs'?node?.nodeType:node?.kind+':'+(node?.runtimeRole||node?.type),
  deviceClass:authoredDeviceClass(node),configuration:node?.runtimeConfiguration||null,
  ...(typeof node?.nativeApplianceProfileId==='string'?{nativeApplianceProfileId:node.nativeApplianceProfileId}:{})});
}
