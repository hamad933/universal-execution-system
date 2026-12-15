import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
import {TerminalGroups} from './dist/foundation/operational/terminal-groups.js';
import {shellInputForeground,colorTerminalInput} from './dist/foundation/operational/terminal-clipboard.js';
import {portableFixture,vmxFixture} from './ues-event234-components.mjs';
const phase=process.argv[2],sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sha=b=>createHash('sha256').update(b).digest('hex'),blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const source='3dade32edafa8ac7986c88c6804a616aac43b7ec';
const pass=(name,data={})=>console.log('PASS_EVENT234_'+name,JSON.stringify({source,...data}));
const root=await (await import('node:fs/promises')).realpath(mkdtempSync(join(realpathSync(tmpdir()),'CEP_EVENT234_')));
const children=[];
function child(cmd,args,options={}){const p=spawn(cmd,args,{stdio:'inherit',windowsHide:true,...options});children.push(p);p.on('error',e=>console.error('CHILD_START_ERROR',e.message));return p;}
async function until(fn,label,timeout=45000){const deadline=Date.now()+timeout;let last;while(Date.now()<deadline){try{const r=await fn();if(r)return r;}catch(e){last=e.message;}await sleep(200);}throw Error(label+(last?' '+last:''));}
async function stop(p){if(!p||p.exitCode!==null||p.signalCode!==null||!p.pid)return;await new Promise(r=>{const timer=setTimeout(r,4000);p.once('exit',()=>{clearTimeout(timer);r()});p.kill();});}
const tables=['native_appliance_profiles','native_appliance_assets','native_appliance_profile_assets','native_appliance_instances','native_appliance_links','native_appliance_link_ports','native_appliance_operations'];
const dbPath=join(root,'cep.sqlite');
function readFacts(path){const d=new DatabaseSync(path,{readOnly:true});try{
  const ledger=d.prepare('SELECT version,name,checksum FROM schema_migrations ORDER BY version').all();
  const counts=d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'native_appliance_%' AND name<>'schema_migrations' ORDER BY name").all().map(({name})=>[name,d.prepare('SELECT count(*) AS n FROM "'+name.replaceAll('"','""')+'"').get().n]);
  const native=tables.map(n=>[n,!!d.prepare('SELECT 1 FROM sqlite_master WHERE type=? AND name=?').get('table',n)]);
  return {ledger,counts,native};
}finally{d.close()}}
function env(){return {...process.env,CEP_SQLITE_PATH:dbPath,CEP_LOCAL_RUNTIME_ROOT:root,CEP_STAGING_ROOT:join(root,'staging'),CEP_APPLIANCE_STORAGE_ROOT:join(root,'appliances'),CEP_LOCAL_RUNTIME_HOST:'127.0.0.1',CEP_LOCAL_RUNTIME_PORT:'4174'};}
function provider(){return new CepSqlitePersistenceProvider({databasePath:dbPath});}
function setup(){Object.assign(process.env,env());mkdirSync(process.env.CEP_APPLIANCE_STORAGE_ROOT,{recursive:true});}
const origin='http://127.0.0.1:4173',api='http://127.0.0.1:4174';
async function request(path,body,expected=200,headers={}){
 const res=await fetch(api+path,{headers:{Origin:origin,...(body?{'content-type':'application/json'}:{}),...headers},...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
 const j=await res.json();assert.equal(res.status,expected,JSON.stringify(j));assert.equal(j.ok,expected===200,JSON.stringify(j));return j;
}
async function startApi(){const p=child(process.execPath,['stack/local-runtime/server.mjs'],{env:env()});await until(async()=>{if(p.exitCode!==null)throw Error('API_EXIT '+p.exitCode);const h=await request('/v1/persistence/health');return h.driverId==='node:sqlite'&&h.schemaVersion===36&&h.foreignKeysEnabled&&h;},'API_READY');return p;}
function group(){
 const g=new TerminalGroups();g.sync(['a','b','c'],'a');const first=g.current;
 assert(g.move('b',{group:first,edge:'right'}));const second=g.current;
 assert(g.move('c',{group:second,edge:'bottom'}));const third=g.current;
 assert.equal(g.groups.size,3);assert(!g.move('c',{group:third,edge:'left'}));
 const h=new TerminalGroups();assert(h.restore(g.toPreference()));assert.equal(h.toPreference(),g.toPreference());
 assert(h.moveGroup(third,{group:second}));assert.equal(h.groups.size,2);assert.equal(h.groupOf('b').id,h.groupOf('c').id);
 assert(h.move('c',{geometry:{x:30,y:40,width:300,height:250}}));assert(h.dock(h.current));
 assert.deepEqual([...h.groups.values()].flatMap(x=>x.tabs).sort(),['a','b','c']);assert(!h.restore('{"version":0}'));
 const k=new TerminalGroups();k.sync(['one','two','three'],'one');assert(k.move('two',{group:k.current,edge:'right'}));const two=k.current;assert(k.move('three',{group:two,edge:'bottom'}));assert(k.replacePresentation('two','two-new'));assert(!k.replacePresentation('one','two-new'));assert.equal(k.groupOf('two'),null);assert(k.groupOf('two-new'));const projected=k.visibleTree(new Set(['one','three']));assert(projected&&'ratio'in projected);projected.ratio=.67;assert.equal(k.root.ratio,.67);assert(k.resetAttached(['one','two-new'],'two-new'));assert.deepEqual([...k.groups.values()].flatMap(x=>x.tabs).sort(),['one','three','two-new']);const saved=k.toPreference(),reopened=new TerminalGroups();assert(reopened.restore(saved));assert.equal(reopened.toPreference(),saved);
 const ios='show ip route 10.0.0.0';const color=shellInputForeground(ios,'ios');assert.equal(color.get(0),'1;94');assert.equal(color.get(14),'93');assert(!color.has(4));assert(colorTerminalInput(ios,'ios').includes('\x1b['));
 pass('TERMINAL_GROUP_MODEL',{scope:'split move restore merge float dock, identity replacement, projected ratio persistence, resetAttached, IOS foreground tokens; not native windows'});
}
async function conpty(){
 const m=new ConptyTerminalManager({archiveRoot:join(root,'archive')});assert(m.available(),JSON.stringify(m.descriptor()));
 try{
  const s=m.open({executable:'powershell.exe',args:['-NoLogo','-NoProfile','-Command','[Console]::WriteLine("CEP_229_WINDOWS_TRANSPORT"); exit 0']});
  let output='',cursor=0;await until(()=>{const r=m.output(s.id,cursor);output+=Buffer.from(r.dataBase64,'base64').toString('utf8');cursor=r.nextCursor;if(r.state==='completed'&&!r.hasMore){assert.equal(r.exitCode,0);assert(output.includes('CEP_229_WINDOWS_TRANSPORT'));return true;}},'CONPTY_OUTPUT',30000);
  pass('WINDOWS_CONPTY_OUTPUT',{bytes:cursor,provider:m.descriptor().providerId,scope:'native PowerShell process output; not IOS input'});
 }finally{await m.shutdown();}
}
async function migrateAndApi(){
 const prior=resolve('../cep-light-prior/cep.sqlite');const original=readFileSync(prior);assert.equal(blob(original),'95535136945c735593c446c2ec05d398018e3672');copyFileSync(prior,dbPath);setup();
 const before=readFacts(dbPath);assert.equal(before.ledger.at(-1).version,35);assert.equal(before.ledger.length,35);assert(before.native.every(x=>!x[1]));
 // Prior exact schema/migration rollback receipt is preserved; this fresh copy only initializes the affected provider.
 let p=provider();try{assert.equal(p.connection.runtimeHealth().schemaVersion,36);assert(p.connection.runtimeHealth().ok);}finally{p.close();}
 const migrated=readFacts(dbPath);assert.deepEqual(migrated.ledger.slice(0,35),before.ledger);assert.deepEqual(migrated.counts,before.counts);assert(migrated.native.every(x=>x[1]));assert.deepEqual({...migrated.ledger.at(-1)},{version:36,name:'native-appliance-runtime',checksum:sha(readFileSync('stack/local-runtime/persistence/schema-native-appliances-v36.sql'))});
 p=provider();p.close();assert.deepEqual(readFacts(dbPath),migrated);assert.equal(blob(readFileSync(prior)),blob(original));
 pass('V35_TO_V36_OFFICIAL_PROVIDER',{seedBlob:blob(original),newTables:7,ledgerPreserved:true,existingTableCountsPreserved:true,reopen:true,seedUntouched:true});
 let apiChild=await startApi();
 const engines=await request('/v1/appliances/engines');for(const name of ['qemu','image','dynamips','nvram','vpcs','docker'])assert(engines.engines.some(x=>x.name===name));
 console.log('EVENT234_ENGINE_AVAILABILITY',JSON.stringify(engines.engines.map(x=>({name:x.name,installed:!!x.installed,reason:x.reason||null}))));
 const initial=await request('/v1/appliances/catalog');assert.equal(initial.profiles.length,0);
 const vmx=vmxFixture(join(root,'vm-fixture'));
 const vmPreview=(await request('/v1/appliances/preview',{path:vmx})).preview;
 assert.equal(vmPreview.sourceState.savedState,'REFERENCED_FILE_PRESENT');assert.equal(vmPreview.sourceState.executionStateTransfer,false);
 assert.equal(vmPreview.sourceState.route,'INDEPENDENT_DISK_COPY');assert.equal(vmPreview.profile.diskWiring[0].bus,'scsi');
 const override=(await request('/v1/appliances/preview',{path:vmx,options:{firmware:'uefi'}})).preview;assert.equal(override.profile.firmware,'uefi');
 const portable=portableFixture(join(root,'portable-fixture'));console.log('EVENT234_PATH_IDENTITY',JSON.stringify({requested:portable.requestedPath,canonical:portable.path,actual:await (await import('node:fs/promises')).realpath(portable.path)}));if(resolve(portable.requestedPath)!==portable.path){const alias=await request('/v1/appliances/preview',{path:portable.requestedPath},422);assert.equal(alias.code,'APPLIANCE_PORTABLE_LAB_PATH_CHANGED');pass('PATH_ALIAS_REJECTED',{requested:portable.requestedPath,canonical:portable.path,scope:'strict existing identity check, not missing file'});}const bundle=(await request('/v1/appliances/preview',{path:portable.path})).preview;
 assert.equal(bundle.manifestDigest,portable.manifestDigest);assert.equal(bundle.bundle.devices.length,2);
 const wrong=await request('/v1/appliances/action/import-lab',{path:portable.path,manifestDigest:'0'.repeat(64),operationId:'ues-portable-wrong-revision'},409);assert.equal(wrong.code,'APPLIANCE_PORTABLE_LAB_REVISION_CHANGED');
 writeFileSync(portable.diskPaths[0],Buffer.alloc(4096,66));
 const changed=await request('/v1/appliances/action/import-lab',{path:portable.path,manifestDigest:portable.manifestDigest,operationId:'ues-portable-changed-disk'},422);assert.equal(changed.code,'APPLIANCE_PORTABLE_LAB_DISK_CHANGED');
 assert.equal((await request('/v1/appliances/catalog')).profiles.length,0);
 pass('PROVIDER_NATIVE_PREVIEW_AND_PORTABLE_NEGATIVES',{savedState:vmPreview.sourceState.savedState,firmwareOverride:override.profile.firmware,revisionMismatch:true,changedDiskDigest:true,noProfileWrite:true});
 const command={operationId:'ues-event234-vpcs-profile'};
 const first=await request('/v1/appliances/action/vpcs-profile',command);assert.equal(first.profiles.length,1);const profileId=first.profiles[0].id;
 const again=await request('/v1/appliances/action/vpcs-profile',command);assert.equal(again.idempotentReplay,true);assert.equal(again.profiles[0].id,profileId);
 const collision=await request('/v1/appliances/action/vpcs-profile',{...command,other:1},409);assert.equal(collision.code,'APPLIANCE_OPERATION_ID_COLLISION');
 const catalog=await request('/v1/appliances/catalog');assert.equal(catalog.profiles.length,1);assert.equal(catalog.profiles[0].id,profileId);assert.equal(catalog.profiles[0].engine,'vpcs');
 const readiness=await request('/v1/appliances/preflight',{profileIds:[profileId]});assert.equal(readiness.profiles[0].profileId,profileId);assert(['READY','UNAVAILABLE'].includes(readiness.profiles[0].status));
 await request('/v1/appliances/preflight',{profileIds:[]},422);
 const denied=await request('/v1/appliances/catalog',null,403,{Origin:'http://127.0.0.1:4189'});assert.equal(denied.code,'APPLIANCE_PRODUCT_ORIGIN_REQUIRED');
 const remoteOrigin=await request('/v1/appliances/catalog',null,422,{Origin:'https://invalid.example'});assert.equal(remoteOrigin.code,'LOCAL_PRODUCT_CLIENT_REQUIRED');
 const invalid=await request('/v1/appliances/action/create',{operationId:'ues-invalid-run',instances:[{profileId,name:'Invalid run',binding:{}}]},422);assert.equal(invalid.code,'NATIVE_APPLIANCE_RUN_BINDING_REQUIRED');
 await stop(apiChild);
 apiChild=await startApi();
 const reopened=await request('/v1/appliances/catalog');assert.deepEqual(reopened.profiles,catalog.profiles);
 const replay=await request('/v1/appliances/action/vpcs-profile',command);assert.equal(replay.idempotentReplay,true);
 await stop(apiChild);
 const d=new DatabaseSync(dbPath,{readOnly:true});try{assert.equal(d.prepare('SELECT count(*) n FROM native_appliance_profiles').get().n,1);assert.equal(d.prepare('SELECT count(*) n FROM native_appliance_instances').get().n,0);assert.deepEqual(d.prepare('PRAGMA foreign_key_check(native_appliance_profiles)').all(),[]);assert.equal(d.prepare('SELECT state FROM native_appliance_operations WHERE id=?').get(command.operationId).state,'COMMITTED');}finally{d.close();}
 pass('ACTUAL_NATIVE_HTTP_PROVIDER',{profileId,readiness:readiness.profiles[0],replay:true,restartReadback:true,invalidRunRejected:true,originNegative:true,scope:'no actual guest launch'});
}
async function portablePositive(){
 const prior=resolve('../cep-light-prior/cep.sqlite');assert.equal(blob(readFileSync(prior)),'95535136945c735593c446c2ec05d398018e3672');copyFileSync(prior,dbPath);setup();provider().close();
 const {runTool}=await import('./stack/local-runtime/appliances/engine-tools.mjs');
 const img=process.env.CEP_QEMU_IMG;assert(img&&existsSync(img),'QEMU_IMG_PREREQUISITE_MISSING');
 const donor=join(root,'donor');mkdirSync(donor);const contents=[];
 for(let i=0;i<2;i++){const path=join(donor,'disk-'+i+'.qcow2');await runTool(img,['create','-f','qcow2',path,'1M']);contents.push(readFileSync(path));}
 const fixture=portableFixture(join(root,'portable'),contents,1048576),digests=fixture.diskPaths.map(p=>sha(readFileSync(p)));
 const apiChild=await startApi();
 const input={path:fixture.path,manifestDigest:fixture.manifestDigest,operationId:'ues-real-portable-lab'};
 const imported=await request('/v1/appliances/action/import-lab',input);
 assert.equal(imported.devices.length,2);assert.equal(imported.links.length,1);assert(imported.devices.every(d=>d.profileId.startsWith('appliance-')));assert.notEqual(imported.devices[0].profileId,imported.devices[1].profileId);
 const replay=await request('/v1/appliances/action/import-lab',input);assert.equal(replay.idempotentReplay,true);assert.deepEqual(replay.devices,imported.devices);
 const catalog=await request('/v1/appliances/catalog');assert.equal(catalog.profiles.length,2);assert(catalog.profiles.every(p=>p.engine==='qemu'&&p.assets.length===1&&p.assets[0].custody==='MANAGED'));
 const {commitPortableNativeLab}=await import('./dist/adapters/portable-native-lab.js');
 const {DomainWorkingStateClient}=await import('./dist/adapters/persistence/domain-state-client.js');
 const authored=await commitPortableNativeLab(imported,input.operationId);assert.equal(authored.reused,false);
 const reread=await new DomainWorkingStateClient('labs').read(authored.id);assert.equal(reread.payload.definition.portableNative.manifestDigest,fixture.manifestDigest);assert.deepEqual(reread.payload.definition.portableNative.links,imported.links);assert.equal(reread.payload.definition.tasks.length,2);
 for(const device of imported.devices)assert(reread.payload.definition.tasks.some(t=>t.id===device.id&&t.nativeApplianceProfileId===device.profileId));
 const again=await commitPortableNativeLab(imported,input.operationId);assert.equal(again.reused,true);assert.equal(again.id,authored.id);assert.deepEqual(fixture.diskPaths.map(p=>sha(readFileSync(p))),digests);
 await stop(apiChild);const p=new DatabaseSync(dbPath,{readOnly:true});try{assert.equal(p.prepare('SELECT count(*) n FROM native_appliance_profiles').get().n,2);assert.deepEqual(p.prepare('PRAGMA foreign_key_check(native_appliance_profile_assets)').all(),[]);}finally{p.close();}
 pass('REAL_QEMU_PORTABLE_PROVIDER_AUTHORED_LAB',{profiles:2,authoredId:authored.id,links:1,managed:true,providerReplay:true,authoredReplay:true,donorsUnchanged:true,scope:'synthetic QEMU images imported through actual HTTP and authored Lab adapter; no original guest'});
}
async function browser(){
 setup();new DatabaseSync(dbPath).close();const p=provider();p.close();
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
  await call('Runtime.enable');await call('Page.enable');await call('Page.navigate',{url:origin+'/?surface=configuration&persistencePort=4174'});await call('Page.bringToFront');
  await until(()=>evaluate("window.CEPFoundation?.consumer==='configuration'&&!!document.querySelector('.foundation-shell')"),'CONFIGURATION_HYDRATION');
  const command='[data-foundation-command="configuration.appliances"]';
  const isVisible=await evaluate('(()=>{const e=document.querySelector('+JSON.stringify(command)+');return !!e&&!e.disabled&&!!e.getClientRects().length;})()');
  if(!isVisible){
   await click('[data-foundation-toolbar-more]');
   await until(()=>evaluate("!!document.querySelector('#foundationMenu:not([hidden]) [data-context-menu-search]')"),'OVERFLOW_SEARCH_MOUNTED');
   await click('#foundationMenu [data-context-menu-search]');
   await call('Input.insertText',{text:'configuration.appliances'});
   await until(()=>evaluate("(()=>{const e=document.querySelector('#foundationMenu [data-foundation-command=\"configuration.appliances\"]');return !!e&&!e.hidden&&e.closest('details')?.open===true})()"),'APPLIANCE_COMMAND_SEARCH_RESULT');
  }
  console.log('EVENT234_CATALOG_COMMAND_ROUTE',JSON.stringify(await evaluate("(()=>{const a=[...document.querySelectorAll('[data-foundation-command=\"configuration.appliances\"]')];return a.map(e=>({label:e.innerText,visible:!!e.getClientRects().length,disabled:e.disabled,open:e.closest('details')?.open??null}))})()")));
  await click(command);
  await until(()=>evaluate("!!document.querySelector('form[data-appliance-catalog]')&&document.querySelector('form[data-appliance-catalog]').getClientRects().length>0"),'CATALOG_MOUNTED');
  await click('[data-appliance-vpcs]');
  await until(async()=>{const c=await request('/v1/appliances/catalog');return c.profiles.length===1&&c.profiles[0].engine==='vpcs';},'VPCS_PROVIDER_WRITE_FROM_MOUNTED_UI');
  const visible=await until(()=>evaluate("(()=>{const f=document.querySelector('form[data-appliance-catalog]'),l=f?.querySelector('[data-appliance-profiles]');return l?.innerText.includes('VPCS')&&{text:l.innerText,rect:!!l.getClientRects().length};})()"),'CATALOG_VISIBLE_PROFILE');
  assert(visible.rect);
  const vmx=vmxFixture(join(root,'browser-vm-fixture'));
  const fillPath=async path=>{await click('form[data-appliance-catalog] input[name="path"]');await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});await call('Input.insertText',{text:path});await click('form[data-appliance-catalog] button[type="submit"]');};
  await fillPath(vmx);
  const vmFacts=await until(()=>evaluate("(()=>{const f=document.querySelector('form[data-appliance-catalog]'),o=f?.querySelector('output');return o?.innerText.includes('fixture.vmss')&&{text:o.innerText,commit:!f.querySelector('[data-appliance-commit]').hidden,managed:f.elements.namedItem('managed').disabled,firmware:!f.querySelector('[data-appliance-firmware]').hidden}})()"),'VMX_SAVED_STATE_PRESENTATION');
  assert(vmFacts.commit&&vmFacts.managed&&vmFacts.firmware);
  mkdirSync(vmx+'.lck');
  await click('form[data-appliance-catalog] button[type="submit"]');
  const lockFacts=await until(()=>evaluate("(()=>{const f=document.querySelector('form[data-appliance-catalog]'),o=f?.querySelector('output');return o?.innerText.includes('.lck')&&{text:o.innerText,commitHidden:f.querySelector('[data-appliance-commit]').hidden}})()"),'VMX_LOCK_PRESENTATION');assert(lockFacts.commitHidden);
  const portable=portableFixture(join(root,'browser-portable-fixture'));await fillPath(portable.path);
  const portableFacts=await until(()=>evaluate("(()=>{const f=document.querySelector('form[data-appliance-catalog]'),o=f?.querySelector('output');return o?.innerText.includes('UES Portable Lab')&&{text:o.innerText,commit:!f.querySelector('[data-appliance-commit]').hidden,managed:f.elements.namedItem('managed').disabled}})()"),'PORTABLE_LAB_PRESENTATION');
  assert(portableFacts.commit&&portableFacts.managed&&portableFacts.text.includes('Test device 1')&&portableFacts.text.includes('Test device 2'));
  assert.equal(errors.length,0,JSON.stringify(errors));pass('HEADED_CHROME_CATALOG',{visible,vmFacts,lockFacts,portableFacts,exceptions:errors,scope:'actual configuration menu, register VPCS, VMX saved session and selected lock, portable preview'});
 }finally{ws.close();await stop(proc);}
}
const watchdog=setTimeout(()=>{console.error('EVENT234_PHASE_HARD_TIMEOUT',phase);for(const c of children)try{c.kill()}catch{};process.exit(124)},phase==='browser'?150000:['provider','portable'].includes(phase)?120000:50000);
try{
  if(phase==='model')group();else if(phase==='conpty')await conpty();else if(phase==='provider')await migrateAndApi();else if(phase==='portable')await portablePositive();else if(phase==='browser')await browser();else throw Error('UNKNOWN_PHASE');
  for(const c of children.reverse())await stop(c);
  try{rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:300});}catch(e){console.log('ISOLATED_TEMP_CLEANUP',e.code);}
  clearTimeout(watchdog);process.exit(0);
}catch(e){console.error('EVENT234_PHASE_FAILED',phase,e.stack||String(e));for(const c of children)try{c.kill()}catch{};clearTimeout(watchdog);process.exit(1);}
