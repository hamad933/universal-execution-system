import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {realpath} from 'node:fs/promises';
import {dirname,basename,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {smartDynamicTextDiff} from './dist/foundation/analytical/text-diff.js';
import {AnalyticalCompareOwner} from './dist/foundation/analytical/compare.js';
import {RQDomainAdapter} from './dist/adapters/rq/domain.js';
import {DomainWorkingStateClient} from './dist/adapters/persistence/domain-state-client.js';
import {LocalPersistenceClient} from './dist/adapters/persistence/local-persistence-client.js';
import {createRqWorkingAnalysisBridge} from './dist/surfaces/rq/current-working.js';
import {inspectImport,stageImport} from './stack/local-runtime/appliances/catalog-import.mjs';
import {runTool} from './stack/local-runtime/appliances/engine-tools.mjs';
const phase=process.argv[2],source='4593f31658e143a6d18d85cc4f2fd8b34326b9f7',baseline='968d45b6aa90b223c625afcbb69ab72410d7f290';
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pass=(name,facts)=>console.log('PASS_CUMULATIVE_'+name,JSON.stringify({source,...facts}));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=await realpath(mkdtempSync(join(tmpdir(),'CEP_CUMULATIVE_')));
const dbPath=join(root,'cep.sqlite'),storage=join(root,'appliances'),seed=resolve('../cep-light-prior/cep.sqlite'),children=[];
const origin='http://127.0.0.1:4173',api='http://127.0.0.1:4174';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function child(cmd,args,options={}){const p=spawn(cmd,args,{stdio:'inherit',windowsHide:true,...options});children.push(p);p.on('error',e=>console.error('CHILD_START_ERROR',e.message));return p;}
async function until(fn,label,timeout=35000){const end=Date.now()+timeout;let failure;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){failure=e.message;}await sleep(100);}throw Error(label+(failure?':'+failure:''));}
async function stop(p){if(!p?.pid||p.exitCode!==null||p.signalCode!==null)return;const done=once(p,'exit');p.kill();await Promise.race([done,sleep(4000)]);}
async function oldModule(path){const temp=resolve(dirname(path),'.cep-prior-'+basename(path));writeFileSync(temp,execFileSync('git',['show',baseline+':cep-qualification/'+path]));try{return await import(pathToFileURL(temp).href);}finally{rmSync(temp,{force:true});}}
function env(){return {...process.env,CEP_SQLITE_PATH:dbPath,CEP_LOCAL_RUNTIME_ROOT:root,CEP_STAGING_ROOT:join(root,'staging'),CEP_APPLIANCE_STORAGE_ROOT:storage,CEP_LOCAL_RUNTIME_HOST:'127.0.0.1',CEP_LOCAL_RUNTIME_PORT:'4174'};}
async function request(path,body,expected=200){const r=await fetch(api+path,{headers:{Origin:origin,...(body?{'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});const j=await r.json();assert.equal(r.status,expected,JSON.stringify(j));assert.equal(j.ok,expected===200,JSON.stringify(j));return j;}
async function startApi(){assert.equal(blob(readFileSync(seed)),'95535136945c735593c446c2ec05d398018e3672');copyFileSync(seed,dbPath);mkdirSync(storage,{recursive:true});const p=child(process.execPath,['stack/local-runtime/server.mjs'],{env:env()});await until(async()=>{if(p.exitCode!==null)throw Error('API_EXIT '+p.exitCode);const h=await request('/v1/persistence/health');return h.driverId==='node:sqlite'&&h.schemaVersion===36&&h.foreignKeysEnabled&&h;},'API_READY');return p;}
function reconstructed(r,a,b){assert.equal(r.spans.map(s=>s.left).join(''),a);assert.equal(r.spans.map(s=>s.right).join(''),b);let l=0,q=0;for(const s of r.spans){assert.equal(s.leftStart,l);assert.equal(s.rightStart,q);l+=s.left.length;q+=s.right.length;}}
async function compareProof(){
 const old=await oldModule('dist/foundation/analytical/text-diff.js'),a='prefix '+ 'x'.repeat(3000)+' suffix',b='prefix '+'y'.repeat(3000)+' suffix';
 const before=old.smartDynamicTextDiff(a,b);assert.equal(before.boundedFallback,false);assert.equal(before.precision,'word+grapheme');
 const after=smartDynamicTextDiff(a,b);assert.equal(after.boundedFallback,true);assert.equal(after.precision,'bounded');reconstructed(after,a,b);
 for(const [x,y] of [['cafe\u0301 \u{1f469}\u200d\u{1f4bb} \u0645\u0631\u062d\u0628\u0627','caf\u00e9 \u{1f469}\u200d\u{1f4bb} \u0623\u0647\u0644\u0627'],['a b c','a c d'],['','\u0639\u0631\u0628\u064a'],['\u{1f600}',''],['same','same']]){
  for(const [l,r] of [[x,y],[y,x]]){const d=smartDynamicTextDiff(l,r);reconstructed(d,l,r);assert.equal(d.boundedFallback,false);}
 }
 const w=smartDynamicTextDiff('one','two',{refine:false});assert.equal(w.precision,'word');
 const x=Array.from({length:2000},(_,i)=>'L'+i).join(' '),y=Array.from({length:2000},(_,i)=>'R'+i).join(' ');const d=smartDynamicTextDiff(x,y);assert.equal(d.boundedFallback,true);assert.equal(d.precision,'bounded');reconstructed(d,x,y);
 pass('CMP001_PRECISION',{baselineFalsePrecision:before.precision,corrected:after.precision,largeWordBudget:d.precision,exactReconstruction:true,unicodeBidirectionalPairs:10});
}
async function rqProof(){
 await startApi();
 globalThis.location={search:''};globalThis.document={documentElement:{lang:'en'},querySelector:()=>null};
 globalThis.CEPFoundation={preferences:{values:()=>({autosaveEnabled:false,recoveryEnabled:false})}};
 const makeClient=()=>new DomainWorkingStateClient('rq',new LocalPersistenceClient({port:4174,fetchImpl:(url,opts)=>fetch(url,{...opts,headers:{...opts.headers,Origin:origin}})}));
 const old=await oldModule('dist/surfaces/rq/current-working.js');
 async function race(bridgeFactory,id,isOld){
  location.search='?analysis='+id;
  const client=makeClient(),adapter=new RQDomainAdapter([],{persistence:client,analyticalCompareOwner:new AnalyticalCompareOwner()}),errors=[],states=[];
  const bridge=bridgeFactory({adapter,registry:null,workspace:{status:(...args)=>errors.push(args)},onState:()=>states.push(bridge.state.persistenceState)});
  try{
   await bridge.initialize();assert.equal(bridge.state.persistenceState,'IDLE');
   bridge.update({notes:'first committed snapshot'});
   const observed=deferred(),gate=deferred(),nativeSave=client.save.bind(client);let held=true;
   client.save=async(...args)=>{const result=await nativeSave(...args);if(held){held=false;observed.resolve(result);await gate.promise;}return result;};
   const saving=bridge.save();const receipt=await Promise.race([observed.promise,sleep(15000).then(()=>{throw Error('REAL_PROVIDER_SAVE_NOT_OBSERVED')})]);
   assert(receipt.ok,JSON.stringify(receipt));
   const first=await makeClient().read(id);assert.equal(first.payload.metadata.notes,'first committed snapshot');
   bridge.update({notes:'newer uncommitted snapshot'});gate.resolve();
   const result=await saving;assert.equal(bridge.projection().metadata.notes,'newer uncommitted snapshot');
   assert.equal(adapter.ensureWorkingBinding(id).hasUncommittedChanges(),true);
   if(isOld){assert.equal(result.ok,false);assert.equal(bridge.state.persistenceState,'ERROR');return;}
   assert.equal(result.ok,true);assert.equal(result.persisted,false);assert.equal(result.persistedCapturedState,true);assert.equal(result.readback,true);assert.equal(result.saveState,'EARLIER_SNAPSHOT_SAVED_NEWER_EDITS_PENDING');assert.equal(bridge.state.persistenceState,'WORKING');assert.equal(bridge.state.dirty,true);
   const second=await bridge.save();assert(second.ok&&second.persisted&&second.readback,JSON.stringify(second));assert.equal(bridge.state.persistenceState,'SAVED');assert.equal(bridge.state.dirty,false);assert.equal((await makeClient().read(id)).payload.metadata.notes,'newer uncommitted snapshot');assert.equal(errors.length,0,JSON.stringify(errors));
   pass('RQ001_REAL_PROVIDER_GENERATIONS',{baselineFalsifier:true,firstRevision:first.revision,secondRevision:second.revision,firstSnapshotPreserved:true,newerEditRetained:true,status:bridge.state.persistenceState,errors:errors.length,states});
  }finally{for(const b of adapter.workingBindings.values())b.dispose();}
 }
 await race(old.createRqWorkingAnalysisBridge,'ues-rq-baseline',true);await race(createRqWorkingAnalysisBridge,'ues-rq-candidate',false);
 for(const [factory,expected] of [[old.createRqWorkingAnalysisBridge,'IDLE'],[createRqWorkingAnalysisBridge,'ERROR']]){
  const a={persistence:{},sessions:new Set(),restoreAnalysisSession:async()=>{throw Error('ANALYSIS_PROVIDER_UNAVAILABLE');}};
  const b=factory({adapter:a,registry:null,workspace:{status(){}}});await b.initialize();assert.equal(b.state.persistenceState,expected);
 }
 pass('RQ001_PROVIDER_FAILURE_TRUTH',{baselineMaskedError:true,candidate:'ERROR',realEmptyObserved:true});
}
async function qemuProof(){
 const tool=process.env.CEP_QEMU_IMG;assert(tool&&existsSync(tool),'QEMU_PREREQUISITE_MISSING');
 await startApi();
 const a=join(root,'a.raw'),b=join(root,'b.raw'),donor=join(root,'donor.qcow2');const bytes=Buffer.alloc(1048576,0);bytes.write('SOURCE_A');writeFileSync(a,bytes);bytes.write('SOURCE_B');writeFileSync(b,bytes);
 await runTool(tool,['convert','-f','raw','-O','qcow2',a,donor]);const donorHash=sha(readFileSync(donor)),id=sha(JSON.stringify(['qcow2','qcow2',donorHash])),target=join(storage,'images',id,'base.qcow2');mkdirSync(dirname(target),{recursive:true});await runTool(tool,['convert','-f','raw','-O','qcow2',b,target]);const wrongHash=sha(readFileSync(target)),plan=await inspectImport(donor),old=await oldModule('stack/local-runtime/appliances/catalog-import.mjs');
 const [bad]=await old.stageImport(plan,{root:storage,rootId:randomUUID(),managed:true,signal:new AbortController().signal,operationId:'baseline-wrong-orphan'});assert.equal(bad.source.digest,wrongHash);assert.notEqual(bad.source.digest,donorHash);
 await assert.rejects(stageImport(plan,{root:storage,rootId:randomUUID(),managed:true,signal:new AbortController().signal,operationId:'candidate-wrong-orphan'}),/APPLIANCE_ASSET_CONTENT_CHANGED/);assert.equal(sha(readFileSync(target)),wrongHash);
 const input=op=>({path:donor,managed:true,operationId:op});const refused=await request('/v1/appliances/action/import',input('provider-wrong-orphan'),422);assert.equal(refused.code,'APPLIANCE_ASSET_CONTENT_CHANGED');
 const count=()=>{const d=new DatabaseSync(dbPath,{readOnly:true});try{return d.prepare('SELECT count(*) AS n FROM native_appliance_assets').get().n;}finally{d.close();}};
 assert.equal(count(),0);assert.equal(sha(readFileSync(target)),wrongHash);
 const legacy={rootId:'legacy-fixture',locator:join('images',id,'base.qcow2'),format:'qcow2',bytes:readFileSync(target).length,virtual:1048576,digest:wrongHash,sourceDigest:donorHash};
 await assert.rejects(stageImport(plan,{root:storage,rootId:legacy.rootId,managed:true,signal:new AbortController().signal,operationId:'legacy-wrong-receipt',assetReceipt:()=>legacy}),/APPLIANCE_ASSET_CONTENT_CHANGED/);
 assert.equal(sha(readFileSync(target)),wrongHash);
 // Only the synthetic test fixture is replaced deliberately, never the donor or real user disk.
 rmSync(target);await runTool(tool,['convert','-f','qcow2','-O','qcow2',donor,target]);const goodHash=sha(readFileSync(target));
 const accepted=await request('/v1/appliances/action/import',input('provider-correct-orphan'));assert.equal(count(),1);
 // Simulate a pre-repair provider record in the isolated synthetic SQLite copy only.
 const fixtureDb=new DatabaseSync(dbPath);try{const row=fixtureDb.prepare('SELECT source_json FROM native_appliance_assets WHERE id=?').get(id);const legacy=JSON.parse(row.source_json);assert.equal(legacy.managedEquivalence,'qcow2-source-content-v1');delete legacy.managedEquivalence;fixtureDb.prepare('UPDATE native_appliance_assets SET source_json=? WHERE id=?').run(JSON.stringify(legacy),id);}finally{fixtureDb.close();}
 await request('/v1/appliances/action/import',input('provider-legacy-upgrade'));
 const upgradeDb=new DatabaseSync(dbPath,{readOnly:true});try{assert.equal(JSON.parse(upgradeDb.prepare('SELECT source_json FROM native_appliance_assets WHERE id=?').get(id).source_json).managedEquivalence,'qcow2-source-content-v1');}finally{upgradeDb.close();}
 const reused=await request('/v1/appliances/action/import',input('provider-admitted-reuse'));assert.equal(count(),1);assert.deepEqual(accepted.profiles,reused.profiles);assert.equal(sha(readFileSync(target)),goodHash);
 await runTool(tool,['compare','-f','qcow2','-F','qcow2',donor,target]);
 rmSync(target);await runTool(tool,['convert','-f','raw','-O','qcow2',b,target]);const tamperedHash=sha(readFileSync(target));const tampered=await request('/v1/appliances/action/import',input('provider-tampered-admitted'),422);assert.equal(tampered.code,'APPLIANCE_ASSET_CONTENT_CHANGED');assert.equal(count(),1);assert.equal(sha(readFileSync(target)),tamperedHash);assert.equal(sha(readFileSync(donor)),donorHash);
 const d=new DatabaseSync(dbPath,{readOnly:true});try{const row=d.prepare('SELECT source_json,virtual_length FROM native_appliance_assets WHERE id=?').get(id);assert.equal(JSON.parse(row.source_json).digest,goodHash);assert.equal(row.virtual_length,1048576);}finally{d.close();}
 pass('DATA001_QEMU_CUSTODY',{baselineAdmittedWrongContent:true,wrongOrphanRejected:true,noProfileAssetWriteOnFailure:true,correctOrphanCompared:true,admittedReuse:true,tamperedAdmittedRejected:true,donorUnchanged:true,legacyWrongReceiptRejected:true,legacyValidReceiptUpgraded:true,providerAssetCount:count()});
}
async function browser(){
 await startApi();const ui=child(process.execPath,['tools/serve.mjs','--port','4173','--host','127.0.0.1'],{env:env()});
 await until(async()=>ui.exitCode===null&&(await fetch(origin+'/')).ok,'UI_READY');
 const chrome=[process.env.CEP_CHROME_BINARY,join(process.env.ProgramFiles||'C:/Program Files','Google','Chrome','Application','chrome.exe'),join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Google','Chrome','Application','chrome.exe')].filter(Boolean).find(existsSync);assert(chrome,'CHROME_NOT_INSTALLED');
 const profile=join(root,'chrome');mkdirSync(profile);const proc=child(chrome,['--window-size=1440,1000','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--no-proxy-server','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 const port=await until(()=>{const f=join(profile,'DevToolsActivePort');if(existsSync(f))return Number(readFileSync(f,'utf8').split(/\r?\n/)[0])||null;},'CHROME_CDP_PORT');
 const page=await until(async()=>{const a=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();return a.find(x=>x.type==='page'&&x.webSocketDebuggerUrl);},'CHROME_PAGE');
 const ws=new WebSocket(page.webSocketDebuggerUrl);let i=0;const pending=new Map(),errors=[];
 await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const f=pending.get(m.id);pending.delete(m.id);m.error?f.reject(Error(m.error.message)):f.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);});
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++i;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.delete(id))reject(Error('CDP_TIMEOUT '+method));},10000).unref();});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
 const click=async selector=>{const xy=await until(()=>evaluate('(()=>{const e=[...document.querySelectorAll('+JSON.stringify(selector)+')].find(n=>!n.disabled&&n.getClientRects().length&&!n.closest(\"[hidden]\"));if(!e)return null;e.scrollIntoView({block:\"nearest\",inline:\"nearest\"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return hit&&(hit===e||e.contains(hit))?{x,y}:null;})()'),'VISIBLE_CONTROL '+selector,15000);await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...xy});await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...xy});};

 try{
  await call('Runtime.enable');await call('Page.enable');await call('Page.navigate',{url:origin+'/?surface=rq&persistencePort=4174&analysis=ues-rq-ui'});await call('Page.bringToFront');
  const panel=await until(()=>evaluate("(()=>{const p=document.querySelector('[data-rq-working-state]');return p?.dataset.rqWorkingState==='IDLE'&&!!p.querySelector('[data-rq-working-field=notes]')})()"),'RQ_IDLE_PANEL',45000);assert(panel);
  const selector='[data-rq-working-field="notes"]';await click(selector);await call('Input.insertText',{text:'Working note from actual Chrome'});
  const working=await until(()=>evaluate("(()=>{const p=document.querySelector('[data-rq-working-state]'),s=p?.querySelector('[data-rq-working-summary]');return p?.dataset.rqWorkingState==='WORKING'&&s?.textContent&&(/Unsaved working analysis|تحليل عمل غير محفوظ/.test(s.textContent))?s.textContent:null})()"),'RQ_WORKING_STATUS');
  await evaluate("window.__proofField=document.querySelector('[data-rq-working-field=notes]');true");
  await click('[data-rq-working-action="save"]');
  const saved=await until(()=>evaluate("(()=>{const p=document.querySelector('[data-rq-working-state]'),s=p?.querySelector('[data-rq-working-summary]');return p?.dataset.rqWorkingState==='SAVED'&&s?.textContent&&(/Analysis saved|تم حفظ التحليل/.test(s.textContent))?{summary:s.textContent,sameNode:window.__proofField===p.querySelector('[data-rq-working-field=notes]'),value:window.__proofField.value}:null})()"),'RQ_SAVED_STATUS');assert(saved.sameNode);assert.equal(saved.value,'Working note from actual Chrome');
  const real=await request('/v1/domain-state/read?domain=rq&stateId=ues-rq-ui');assert.equal(real.payload.metadata.notes,saved.value);
  pass('RQ001_HEADED_STATUS',{working,saved,providerRevision:real.revision});
  const fixture=await evaluate("(async()=>{const {AnalyticalCompareOwner}=await import('/foundation/analytical/compare.js'),{AnalyticalCompareHost}=await import('/foundation/analytical/compare-host.js'),{createRqCompareProvider}=await import('/adapters/analytical/rq-compare-provider.js');const a='prefix '+'x'.repeat(3000)+' suffix',b='prefix '+'y'.repeat(3000)+' suffix',l={sourceId:'synthetic-left',revision:'1',digest:'left-digest',locator:'synthetic-left',schemaVersion:'test/1',comparable:{body:{label:'Body',type:'string',value:a}}},r={sourceId:'synthetic-right',revision:'1',digest:'right-digest',locator:'synthetic-right',schemaVersion:'test/1',comparable:{body:{label:'Body',type:'string',value:b}}};const owner=new AnalyticalCompareOwner(),provider=createRqCompareProvider([l,r]);owner.registerProvider(provider);const pid=provider.descriptor().providerId,pair=owner.createPair({left:{providerId:pid,ref:l},right:{providerId:pid,ref:r}});owner.openSession('synthetic-compare',pair);const root=document.createElement('div');root.id='ues-compare-proof';root.style.cssText='position:fixed;inset:20px 20px auto;z-index:2147483000;max-height:90vh;overflow:auto;background:white;color:black';document.body.append(root);new AnalyticalCompareHost(owner,{locale:'en'}).mount(root,'synthetic-compare');const notice=root.querySelector('[data-compare-fallback]');return {visible:!!notice?.getClientRects().length,text:notice?.textContent,roots:root.querySelectorAll('[data-compare-fallback]').length};})()");
  assert(fixture.visible&&fixture.roots===1&&fixture.text.includes('complete source text retained'),JSON.stringify(fixture));
  pass('CMP001_HEADED_BOUNDED_NOTICE',{fixture,scope:'actual shared CompareHost on synthetic exact pair'});
 }finally{ws.close();await stop(proc);}
}
const watchdog=setTimeout(()=>{console.error('CUMULATIVE_HARD_TIMEOUT',phase);for(const p of children)try{p.kill()}catch{};process.exit(124);},phase==='browser'?150000:120000);
try{if(phase==='rq'){await compareProof();await rqProof();}else if(phase==='qemu')await qemuProof();else if(phase==='browser')await browser();else throw Error('UNKNOWN_PHASE');for(const p of children.reverse())await stop(p);if(existsSync(dbPath))assert.equal(blob(readFileSync(seed)),'95535136945c735593c446c2ec05d398018e3672');clearTimeout(watchdog);try{rmSync(root,{recursive:true,force:true,maxRetries:3});}catch(e){console.log('TEMP_CLEANUP',e.code);}process.exit(0);}catch(e){console.error('CUMULATIVE_FAILED',phase,e.stack);for(const p of children)try{p.kill()}catch{};clearTimeout(watchdog);process.exit(1);}
