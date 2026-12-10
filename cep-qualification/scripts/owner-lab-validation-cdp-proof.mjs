// Scoped Windows browser + official isolated provider proof; no Owner data.
async function seedLabValidation(){
 const {W03LabDomain}=await import('/adapters/labs/domain.js');
 const {DomainWorkingStateClient}=await import('/adapters/persistence/domain-state-client.js');
 const id='isolated-lab-validation-'+crypto.randomUUID();
 const persistence=new DomainWorkingStateClient('labs');
 const tasks=Array.from({length:28},(_,i)=>({id:'task-'+i,title:'Task '+i,nodeType:'action',validation:'UNBOUND',expectedSignal:''}));
 const d=new W03LabDomain({definition:{id,revision:'r1',title:'Isolated validation proof',tasks,dependencies:[],requiredTools:[],environment:{capabilities:[]}},persistence});
 d.workingStateId=id;await persistence.read(id);
 const saved=await d.saveDraft(id);
 if(!saved.persisted||!saved.readback)throw Error('LAB_VALIDATION_SEED_SAVE');
 return {id};
}
async function draftCheck(locale){
 const f=window.CEPFoundation,d=f.m0Composition.domain;
 f.preferences.setMany({locale},f.workspace.scope||'global');f.workspace.applyPreferences();
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const status=document.querySelector('.w03l-status');
 const validation=d.validate(),pf=d.preflight();
 if(!status||status.dataset.tone==='error'||validation.errors.length!==56||pf.status!=='BLOCKED'||pf.runStartAllowed!==false)throw Error('DRAFT_TRUTH:'+JSON.stringify({locale,text:status?.textContent,tone:status?.dataset.tone,validation,pf}));
 globalThis.__labProofBefore={definition:JSON.stringify(d.definition),version:d.version,locale};
 const button=document.querySelector('[data-action="validate"]');if(!button||button.disabled)throw Error('VALIDATE_BUTTON');
 const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
 if(r.width&&r.height&&button.contains(hit))return {direct:{x:r.x+r.width/2,y:r.y+r.height/2}};
 const more=document.querySelector('[data-workbench-more="LabsWorkbenchCommands"]'),m=more?.getBoundingClientRect();
 if(!m?.width||!m.height||!more.contains(document.elementFromPoint(m.x+m.width/2,m.y+m.height/2)))throw Error('VALIDATE_ACTION_NOT_REACHABLE:'+JSON.stringify({r:r.toJSON(),hit:hit?.outerHTML.slice(0,200),overflow:button.dataset.workbenchOverflow,more:m?.toJSON()}));
 return {more:{x:m.x+m.width/2,y:m.y+m.height/2},command:button.dataset.semanticCommand,label:button.textContent.trim()};
}
async function overflowValidation(command,open=false){
 const menu=document.querySelector('#foundationMenu'),button=menu.querySelector('[data-foundation-command="'+CSS.escape(command)+'"]');
 if(!button||button.disabled)throw Error('VALIDATE_OVERFLOW_MISSING:'+JSON.stringify({command,commands:[...menu.querySelectorAll('[data-foundation-command]')].map(b=>b.dataset.foundationCommand)}));
 const group=button.closest('details'),target=open?button:group.querySelector('summary');
 target.scrollIntoView({block:'nearest'});const r=target.getBoundingClientRect();
 if(!target.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))throw Error('VALIDATE_OVERFLOW_OBSCURED:'+JSON.stringify({command,open,r:r.toJSON()}));
 return {x:r.x+r.width/2,y:r.y+r.height/2};
}
async function resultCheck(){
 const f=window.CEPFoundation,d=f.m0Composition.domain,before=globalThis.__labProofBefore;
 for(let i=0;i<50&&document.querySelector('.w03l-status')?.dataset.tone!=='error';i++)await new Promise(r=>setTimeout(r,40));
 const status=document.querySelector('.w03l-status'),ctx=document.querySelector('#domainContext');
 const errors=d.validate().errors,findings=[...ctx.querySelectorAll('[data-lab-finding-task]')].map(n=>n.textContent.trim());
 if(status?.dataset.tone!=='error'||errors.some(e=>!findings.includes(e))||findings.length!==errors.length||before.definition!==JSON.stringify(d.definition)||before.version!==d.version)throw Error('FULL_FINDINGS_OR_MUTATION:'+JSON.stringify({status:status?.textContent,tone:status?.dataset.tone,findings:findings.length,expected:errors.length}));
 const {pickText}=await import('/surfaces/labs/i18n.js'),t=pickText(before.locale),labels=[...ctx.querySelectorAll('.w03l-ctx-head h3,.w03l-rowlabel,.w03l-facts h4,.w03l-kv>span')].map(n=>n.textContent.trim());
 const findingsGroups=labels.filter(x=>x===t.findings||x.startsWith(t.findings+' (')),preflightGroups=labels.filter(x=>x===t.preflightResult||x.startsWith(t.preflightResult+' ·')),validationGroups=labels.filter(x=>x===t.validationResult),list=ctx.querySelector('[data-lab-findings]'),checks=[...ctx.querySelectorAll('[data-lab-preflight-checks]>li')];
 if(findingsGroups.length!==1||preflightGroups.length!==1||validationGroups.length!==1||list?.children.length!==errors.length||checks.length!==(d.preflight()?.checks||[]).length)throw Error('LAB_REDUNDANT_GROUPS:'+JSON.stringify({labels,checks:checks.length,expectedChecks:d.preflight()?.checks?.length}));
 const sampled=[];for(const node of [...list.querySelectorAll('li'),...checks]){
  node.scrollIntoView({block:'nearest',inline:'nearest'});await new Promise(r=>requestAnimationFrame(r));
  const r=node.getBoundingClientRect(),b=node.querySelector('button'),br=b?.getBoundingClientRect(),hit=br&&document.elementFromPoint(br.x+br.width/2,br.y+br.height/2);
  if(r.width<=0||r.height<=0||node.scrollWidth>node.clientWidth+2||b&&(!br.width||!br.height||!b.contains(hit)))throw Error('LAB_FINDING_CLIP_OR_HIT:'+JSON.stringify({label:node.textContent,rect:r.toJSON(),hit:hit?.outerHTML?.slice(0,140),scroll:node.scrollWidth,client:node.clientWidth}));
  sampled.push({height:r.height,width:r.width,hit:!b||b.contains(hit)});
 }
 const read=await d.persistence.read(d.workingStateId);
 if(!read.ok||JSON.stringify(read.payload.definition.tasks)!==JSON.stringify(d.definition.tasks))throw Error('VALIDATION_PROVIDER_READBACK');
 return {locale:before.locale,findings:findings.length,definitionUnchanged:true,providerRevision:read.revision,findingsGroups:findingsGroups.length,preflightGroups:preflightGroups.length,validationGroups:validationGroups.length,preflightChecks:checks.length,allItemsReachable:sampled.length,geometry:sampled.slice(0,2)};
}
async function domainTruth(){
 const {W03LabDomain}=await import('/adapters/labs/domain.js');
 const {DomainWorkingStateClient}=await import('/adapters/persistence/domain-state-client.js');
 const id='isolated-lab-ready-'+crypto.randomUUID(),persistence=new DomainWorkingStateClient('labs');
 const d=new W03LabDomain({definition:{id,revision:'r1',title:'Isolated ready Lab',tasks:[{id:'one',title:'One',nodeType:'action',validation:'expected',expectedSignal:'signal'}],dependencies:[],requiredTools:[{id:'fixture-tool',revision:'1'}],environment:{capabilities:['fixture-cap']}},persistence});
 d.workingStateId=id;await persistence.read(id);await d.saveDraft(id);
 const bound={tools:{'fixture-tool':{revision:'1'}},environmentBinding:{capabilities:['fixture-cap']}};
 const pre=d.preflight(bound),blocked=d.preflight({}),pubBlocked=await d.publish({}),handoffBlocked=d.handoff(bound);
 if(!d.validate().ok||pre.status!=='BLOCKED'||pre.runStartAllowed||blocked.status!=='BLOCKED'||pubBlocked.ok!==false||handoffBlocked.ok!==false)throw Error('LAB_GUARDS');
 const published=await d.publish(bound);
 if(!published.ok||!published.canonicalPublication)throw Error('LAB_PUBLICATION:'+JSON.stringify(published));
 const ready=d.preflight(bound),missing=d.preflight({}),handoff=d.handoff(bound);
 if(ready.status!=='READY'||ready.runStartAllowed!==true||missing.status!=='BLOCKED'||missing.runStartAllowed!==false||handoff.ok!==true||handoff.runCreated!==false)throw Error('LAB_PREFLIGHT_TRUTH');
 const {stringifyDeepJson}=await import('/foundation/structured/json-text.js');
 const freshPersistence=new DomainWorkingStateClient('labs'),reopened=new W03LabDomain({persistence:freshPersistence});reopened.workingStateId=id;const restored=await reopened.restoreDraft(id);
 const exact=(a,b)=>stringifyDeepJson(a,{canonical:true})===stringifyDeepJson(b,{canonical:true});
 const current=await freshPersistence.read(id,null,'COMMITTED',true),readiness=reopened.preflight(bound);
 if(readiness.runStartAllowed!==true||!reopened.publicationVerified||!exact(reopened.definition,d.definition)||!current.ok||current.revision!==restored.revision||!exact(current.payload.definition,d.definition)||current.payload.lifecycle!=='PUBLISHED')throw Error('LAB_PUBLICATION_REOPEN:'+JSON.stringify({restoredFrom:restored.restoredFrom,restoredRevision:restored.revision,currentRevision:current.revision,lifecycle:reopened.lifecycle,verified:reopened.publicationVerified,readiness:readiness.status,exactDefinition:exact(reopened.definition,d.definition),committedLifecycle:current.payload?.lifecycle}));
 return {draftBlocked:true,providerBlocked:true,published:true,ready:true,handoffNoRun:true,reopened:true};
}
export async function runLabValidation({run,navigate,click,call}){
 const seed=await run(seedLabValidation);
 for(const locale of ['en','ar']){
  await navigate('labs',seed.id);
  const button=await run(draftCheck,locale);if(button.direct)await click(button.direct);else{await click(button.more);await click(await run(overflowValidation,button.command,false));await click(await run(overflowValidation,button.command,true));}
  console.log('PASS_LAB_VALIDATION_PRESENTATION',JSON.stringify(await run(resultCheck)));
  await run(async()=>{document.querySelector('.w03l-ctx-head')?.scrollIntoView({block:'start'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
  if(call&&process.env.CEP_LAB_SCREENSHOTS){const fs=await import('node:fs/promises'),path=await import('node:path'),folder=process.env.CEP_LAB_SCREENSHOTS;await fs.mkdir(folder,{recursive:true});const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface:true});await fs.writeFile(path.join(folder,'labs-'+locale+'.png'),Buffer.from(shot.data,'base64'));}
 }
 console.log('PASS_LAB_PROVIDER_PREFLIGHT',JSON.stringify(await run(domainTruth)));
}
