/** Presentation registry only. Icon choice never grants runtime or domain capability. */
export const SPATIAL_NODE_ICONS=Object.freeze([
 {id:'firewall',aliases:['firewall','security-control','security control'],category:'security',path:'M2 3h20v18H2zM2 9h20M2 15h20M8 3v6m8 0v6m-8 0v6M1 22h22'},
 {id:'switch',aliases:['switch'],category:'network',path:'M2 6h20v12H2zM4 9h3v3H4zm5 0h3v3H9zm5 0h3v3h-3zm5 0h1v3h-1M4 15h2m3 0h2m3 0h2m3 0h1M5 18v2m14-2v2'},
 {id:'router',aliases:['router','gateway'],category:'network',path:'M2 8c0-5 20-5 20 0v8c0 5-20 5-20 0V8c0 5 20 5 20 0M7 7h10m-3-3 3 3-3 3M17 15H7m3-3-3 3 3 3'},
 {id:'server',aliases:['server','host','device','network device'],category:'compute',path:'M5 2h14v20H5zM5 8h14M5 15h14M8 5h6m-6 7h6m-6 7h6M17 5h.1m-.1 7h.1m-.1 7h.1'},
 {id:'workstation',aliases:['workstation','desktop','endpoint'],category:'compute',path:'M2 3h20v14H2zM9 17v4m6-4v4M6 22h12M5 6h14'},
 {id:'laptop',aliases:['laptop','client'],category:'compute',path:'M4 3h16v14H4zM1 18h22l-2 3H3zM7 6h10'},
 {id:'database',aliases:['database','data-store'],category:'data',path:'M4 5c0-4 16-4 16 0v14c0 4-16 4-16 0V5c0 4 16 4 16 0M4 12c0 4 16 4 16 0'},
 {id:'storage',aliases:['storage','storage appliance','disk'],category:'data',path:'M3 3h18v18H3zM6 7h12M6 12h12M6 17h8'},
 {id:'sensor',aliases:['sensor','security sensor'],category:'security',path:'M3 10a12 12 0 0 1 18 0M6 13a8 8 0 0 1 12 0M9 16a4 4 0 0 1 6 0M12 19v3'},
 {id:'cloud',aliases:['cloud','internet'],category:'network',path:'M6 19a5 5 0 0 1-1-10 7 7 0 0 1 13-2 6 6 0 0 1 0 12z'},
 {id:'network',aliases:['network','subnet','segment'],category:'network',path:'M8 1h8v6H8zM12 7v5M3 12h18M3 12v5m18-5v5M1 17h5v5H1zm17 0h5v5h-5z'},
 {id:'application',aliases:['application','service','monitoring service'],category:'service',path:'M2 3h20v18H2zM2 8h20M5 5h.1M8 5h.1m-1 7-3 3 3 3m10-6 3 3-3 3m-3-7-3 9'},
 {id:'identity',aliases:['identity','user','identity service'],category:'identity',path:'M8 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0M3 22v-3a9 7 0 0 1 18 0v3M17 11l4 2v4l-4 2-4-2v-4z'},
 {id:'document',aliases:['ku','document','learning','note','task','action','objective','reference','knowledgeunit','knowledge unit','learningactivity','learning activity','article','material','library','learn','evidence'],category:'knowledge',path:'M5 2h10l4 4v16H5zM14 2v6h5M8 12h8M8 16h8'},
 {id:'check',aliases:['check','validation','completion','rule'],category:'knowledge',path:'M12 2 21 6v7c0 5-9 9-9 9s-9-4-9-9V6zM7 12l4 4 6-8'},
 {id:'event',aliases:['event','inject','observability'],category:'workflow',path:'M13 1 4 14h7l-1 9 10-14h-8z'},
 {id:'decision',aliases:['decision','branch','interpret'],category:'workflow',path:'m12 2 10 10-10 10L2 12zM12 6v8m0 3h.1'},
 {id:'phase',aliases:['phase','group','system'],category:'workflow',path:'M2 5h8l2 3h10v14H2zM5 2h6l3 3h6M6 12h12M6 16h9'},
 {id:'custom',aliases:['custom','work-item'],category:'custom',path:'m12 2 10 5v10l-10 5-10-5V7zM2 7l10 5 10-5M12 12v10'}
]);
const normalize=value=>String(value||'').trim().toLowerCase().replace(/[_-]+/g,' ');
export function spatialNodeIcon(node    ){
 const chosen=SPATIAL_NODE_ICONS.find(icon=>icon.id===(node?.iconKey||node?.presentationState?.iconKey));if(chosen)return chosen;
 const type=normalize(node?.presentationState?.displayType||node?.deviceType||node?.type||node?.kind||node?.canonicalRef?.sourceDomain);const domain=normalize(node?.canonicalRef?.sourceDomain);
 return SPATIAL_NODE_ICONS.find(icon=>icon.aliases.some(alias=>normalize(alias)===type))||SPATIAL_NODE_ICONS.find(icon=>icon.aliases.some(alias=>normalize(alias)===domain))||SPATIAL_NODE_ICONS.at(-1);
}
export function validSpatialIconKey(value){return value===undefined||value===null||value===''||SPATIAL_NODE_ICONS.some(icon=>icon.id===value);}
export function validSpatialAppearance(value){return validSpatialIconKey(value?.iconKey)&&(value?.deviceType===undefined||typeof value.deviceType==='string'&&value.deviceType.length<=80&&!/[\u0000-\u001f\u007f]/.test(value.deviceType))&&(value?.presentationState==null||typeof value.presentationState==='object'&&!Array.isArray(value.presentationState)&&(value.presentationState.displayType===undefined||typeof value.presentationState.displayType==='string'&&value.presentationState.displayType.length<=80&&!/[\u0000-\u001f\u007f]/.test(value.presentationState.displayType)));}

/** Device silhouettes share a viewport; taxonomy and runtime eligibility remain domain-owned. */
export function renderSpatialGlyph(icon,color){
 const base=`fill="color-mix(in srgb,${color} 18%,var(--bg2))" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"`;
 const light=`fill="color-mix(in srgb,${color} 36%,var(--bg2))"`,dark=`fill="color-mix(in srgb,${color} 10%,var(--bg2))"`;
 if(['switch','router','server','database','workstation','laptop','firewall'].includes(icon.id)){
  let body='';
  if(icon.id==='switch'||icon.id==='router'){
   body=`<path d="M4 22 24 9h64l20 13v30H4z" ${base}/><path d="M4 22h104L88 9H24z" ${light}/><path d="M4 22h104v30H4z" ${dark}/>`;
   if(icon.id==='switch')body+=Array.from({length:8},(_,i)=>`<rect x="${13+i*11}" y="30" width="8" height="10" rx="1" fill="var(--bg)" stroke="${color}"/><path d="M${15+i*11} 34h4" stroke="${color}"/><circle cx="${17+i*11}" cy="45" r="1.3" fill="${color}"/>`).join('');
   else body+=`<path d="M30 15h48m-6-4 6 4-6 4M78 27H30m6-4-6 4 6 4" fill="none" stroke="${color}" stroke-width="2"/><path d="M14 36h16m52 0h16" stroke="${color}" stroke-width="3"/><circle cx="57" cy="40" r="4" fill="${color}"/>`;
   body+=`<path d="M12 53v3h12v-3m64 0v3h12v-3" ${base}/>`;
  }else if(icon.id==='server')body=`<path d="M28 3h48l9 8v49H28z" ${base}/><path d="m76 3 9 8v49h-9z" ${dark}/>${[8,24,40].map(y=>`<rect x="34" y="${y}" width="36" height="14" rx="2" ${dark} stroke="${color}"/><path d="M39 ${y+5}h17m-17 4h17" stroke="${color}"/><circle cx="64" cy="${y+7}" r="2" fill="${color}"/>`).join('')}`;
  else if(icon.id==='database')body=`<path d="M27 12c0-12 58-12 58 0v40c0 12-58 12-58 0z" ${base}/>${[12,30,47].map(y=>`<path d="M27 ${y}c0 12 58 12 58 0" fill="none" stroke="${color}"/>`).join('')}<ellipse cx="56" cy="12" rx="29" ry="8" ${light}/><circle cx="74" cy="49" r="2" fill="${color}"/>`;
  else if(icon.id==='firewall')body=`<path d="M56 2 98 14v20c0 16-24 25-42 29C38 59 14 50 14 34V14z" ${base}/><path d="M56 7 92 17v17c0 12-19 21-36 25" ${light} stroke="none"/><path d="M24 22h64M22 34h68M29 46h54M43 15v7m24-7v7M34 22v12m22-12v12m22-12v12M44 34v12m24-12v12M56 46v10" stroke="${color}" stroke-width="2"/>`;
  else body=`<rect x="13" y="4" width="86" height="44" rx="4" ${base}/><rect x="19" y="10" width="74" height="31" rx="1" ${dark}/><path d="m25 33 16-13 15 8 18-12 13 10" fill="none" stroke="${color}" stroke-width="2"/>${icon.id==='laptop'?`<path d="M13 48h86l10 10H3z" ${base}/><path d="M40 53h32" stroke="${color}"/>`:`<path d="M49 48v10H35v4h42v-4H63V48" ${base}/>`}`;
  return `<g data-device-silhouette="${icon.id}" transform="translate(10 0)">${body}</g>`;
 }
 const strokes=`stroke="${color}" stroke-width="2" stroke-linecap="round" fill="none"`;
 let body='';
 if(icon.id==='document')body=`<path d="M31 2h37l16 16v43H31z" ${base}/><path d="M68 2v17h16" ${light} stroke="${color}"/><path d="M41 29h32M41 38h32M41 47h23" ${strokes}/><path d="M31 8h5v46h-5z" ${light} stroke="none"/>`;
 else if(icon.id==='check')body=`<path d="M56 2 91 13v20c0 15-17 25-35 30-18-5-35-15-35-30V13z" ${base}/><path d="M56 8 84 17v16c0 10-12 19-28 24" ${light}/><path d="m38 31 12 12 25-26" stroke="${color}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
 else if(icon.id==='event')body=`<path d="M63 1 30 35h22l-6 28 37-40H61z" ${base}/><path d="M61 8 40 30h20l-5 19 20-23H57z" ${light} stroke="none"/><path d="M19 16H9M22 28H5M91 38h14M87 50h11" ${strokes}/>`;
 else if(icon.id==='decision')body=`<path d="m56 1 39 31-39 31L17 32z" ${base}/><path d="m56 7 31 25-31 24" ${light}/><path d="M56 14v16m0 0-16 15m16-15 16 15" ${strokes}/><circle cx="56" cy="30" r="4" fill="${color}"/>`;
 else if(icon.id==='phase')body=`<path d="M10 12h35l8 9h49v39H10z" ${base}/><path d="M17 6h34l7 9h38v6H53l-8-9H17z" ${light}/><path d="M25 34h16m7 0h16m7 0h15M25 47h16m7 0h16m7 0h15" ${strokes}/><circle cx="25" cy="34" r="3" fill="${color}"/>`;
 else if(icon.id==='identity')body=`<circle cx="49" cy="16" r="13" ${base}/><path d="M18 60V49c0-23 62-23 62 0v11z" ${base}/><path d="M49 5a11 11 0 0 1 0 22M25 58v-8c0-9 10-15 24-15" ${light} stroke="none"/><path d="m81 27 17 7v14c0 8-17 15-17 15s-17-7-17-15V34z" ${base}/><path d="m73 44 6 6 12-13" ${strokes}/>`;
 else if(icon.id==='application')body=`<rect x="10" y="5" width="92" height="54" rx="5" ${base}/><path d="M10 18h92M43 27l-11 10 11 10m26-20 11 10-11 10m-10-23-6 27" ${strokes}/><circle cx="18" cy="12" r="2" fill="${color}"/><circle cx="26" cy="12" r="2" fill="${color}"/><circle cx="34" cy="12" r="2" fill="${color}"/>`;
 else if(icon.id==='network')body=`<path d="M56 19v17M18 36h76M18 36v13m76-13v13M56 36v13" ${strokes}/><rect x="40" y="2" width="32" height="20" rx="3" ${base}/>${[4,42,80].map(x=>`<rect x="${x}" y="46" width="28" height="16" rx="3" ${base}/><path d="M${x+5} 51h18" ${strokes}/>`).join('')}<path d="M46 8h20m-20 6h12" ${strokes}/>`;
 else if(icon.id==='cloud')body=`<path d="M24 48a17 17 0 0 1-2-34c8-19 39-17 46-1 25-4 44 30 17 37H24z" ${base}/><path d="M26 20c8-14 27-14 36-4M16 33c0 5 4 9 10 9" ${strokes}/><path d="M56 50v10M34 60h44" ${strokes}/><circle cx="56" cy="60" r="3" fill="${color}"/>`;
 else if(icon.id==='storage')body=`<path d="M19 6h74v52H19z" ${base}/>${[12,27,42].map(y=>`<rect x="25" y="${y}" width="62" height="11" rx="2" ${dark} stroke="${color}"/><path d="M31 ${y+5}h34" ${strokes}/><circle cx="79" cy="${y+5}" r="2" fill="${color}"/>`).join('')}<path d="M24 59h12m40 0h12" ${strokes}/>`;
 else if(icon.id==='sensor')body=`<path d="M14 17a58 58 0 0 1 84 0M27 28a40 40 0 0 1 58 0M40 39a20 20 0 0 1 32 0" ${strokes}/><circle cx="56" cy="47" r="6" ${base}/><path d="M52 53v8h8v-8" ${base}/>`;
 else body=`<rect x="23" y="4" width="66" height="54" rx="12" ${base}/><path d="M38 21h36M38 32h24M38 43h30" ${strokes}/><circle cx="84" cy="51" r="10" ${light} stroke="${color}"/><path d="M80 51h8m-4-4v8" ${strokes}/>`;
 return `<g data-device-silhouette="${icon.id}" transform="translate(10 0)">${body}</g>`;
}
