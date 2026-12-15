import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,readFile,realpath,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,sep,extname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {inspectNativeSource,parseVBoxObservation} from './stack/local-runtime/appliances/source-maintenance.mjs';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
import {NativeApplianceProvider} from './stack/local-runtime/persistence/native-appliance-provider.mjs';
assert.equal(process.platform,'win32');
process.env.TZ='Asia/Aden';assert.equal(new Date('2026-01-01T00:00:00Z').getTimezoneOffset(),-180);
const root=await realpath(await mkdtemp(join(tmpdir(),'cep-vbox-guest-acpi-')));
const cli=process.env.CEP_VBOX_MANAGE,python=process.env.CEP_APPLIANCE_PYTHON||'python',iso=resolve('cep-acpi-fixture.iso');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const gitblob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const v=(...args)=>execFileSync(cli,args,{encoding:'utf8',timeout:50000,stdio:['ignore','pipe','pipe']});
let uuid,db,terminal,native,browser,server;
const until=async(check,timeout,code)=>{const end=Date.now()+timeout;let last;while(Date.now()<end){try{const r=await check();if(r)return r;}catch(e){last=e;}await wait(300);}throw Error(code+':'+String(last||''));};
try{
 assert(existsSync(iso));const isoBefore=await sha(iso);
 const home=join(root,'vbox-home');await mkdir(home);process.env.VBOX_USER_HOME=home;
 const output=v('createvm','--name','CEP-Guest-ACPI-Fixture','--basefolder',join(root,'vms'),'--register');
 uuid=output.match(/UUID:\s*([a-f0-9-]{36})/i)?.[1];assert(uuid,output);
 const cfg=await realpath(parseVBoxObservation(v('showvminfo',uuid,'--machinereadable')).configFile);
 const disk=join(dirname(cfg),'disk.vdi');v('createmedium','disk','--filename',disk,'--size','8','--format','VDI');
 v('modifyvm',uuid,'--memory','512','--cpus','1','--boot1','dvd','--boot2','none','--boot3','none','--boot4','none','--nic1','none','--acpi','on','--uart1','0x3F8','4');
 v('storagectl',uuid,'--name','SATA','--add','sata','--controller','IntelAhci');v('storageattach',uuid,'--storagectl','SATA','--port','0','--device','0','--type','hdd','--medium',disk);
 v('storagectl',uuid,'--name','IDE','--add','ide');v('storageattach',uuid,'--storagectl','IDE','--port','0','--device','0','--type','dvddrive','--medium',iso);
 const diskBefore=await sha(disk),seed=resolve('../cep-light-prior/cep.sqlite'),databasePath=join(root,'cep.sqlite'),storage=join(root,'managed');
 // The hypervisor may legitimately update VDI container metadata while the guest runs.
 // Read back the complete logical payload via the vendor itself before and after each case.
 // Keep the original graph/medium identity and ISO invariants, and record the raw-container change.
 const logicalDiskHash=async label=>{const raw=join(root,label+'.raw');v('clonemedium','disk',disk,raw,'--format','RAW');try{return await sha(raw);}finally{v('closemedium','disk',raw);await rm(raw,{force:true});}};
 const logicalBefore=await logicalDiskHash('baseline-logical');
 assert.equal(await gitblob(seed),'95535136945c735593c446c2ec05d398018e3672');await copyFile(seed,databasePath);await mkdir(storage);
 process.env.CEP_SQLITE_PATH=databasePath;db=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:()=>{throw Error('UNEXPECTED_RUN')},readRun:()=>{throw Error('UNEXPECTED_RUN')}});
 const cwd=process.cwd(),receipts=[],intents=[],errors=[];let unexpected=0;
 server=createServer(async(req,res)=>{
  const json=(status,obj)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
  try{
   const u=new URL(req.url,'http://localhost');
   if(u.pathname.startsWith('/v1/appliances/')){
    if(u.pathname.endsWith('/catalog'))return json(200,{ok:true,profiles:[]});
    let data='';for await(const b of req)data+=b;const body=JSON.parse(data||'{}');
    if(u.pathname.endsWith('/preview'))return json(409,{ok:false,code:'FIXTURE_PREVIEW_BLOCKED'});
    if(u.pathname.endsWith('/source-inspect'))return json(200,{ok:true,source:await native.inspectSource(body)});
    if(u.pathname.endsWith('/action/source-resume-shutdown')){
      assert.equal(body.path,cfg);intents.push(body);const receipt=await native.operation('source-resume-shutdown',body);receipts.push(receipt);return json(200,{ok:true,...receipt});
    }
    unexpected++;return json(409,{ok:false,code:'UNEXPECTED_ACTION'});
   }
   if(u.pathname==='/'){
    const lang=u.searchParams.get('lang')==='ar'?'ar':'en';res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
    return res.end('<!doctype html><html lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'"><body><main id="fixture"></main><script type="module">import {openApplianceCatalog} from "/dist/foundation/operational/appliance-actions.js";openApplianceCatalog({picker(title,html,options){const root=document.querySelector("#fixture");root.innerHTML=html;options.onMount(root);}},null);</script></body></html>');
   }
   const p=resolve(cwd,'.'+u.pathname);if(!p.startsWith(cwd+sep))return res.writeHead(403).end();const b=await readFile(p);res.writeHead(200,{'content-type':extname(p)==='.js'?'application/javascript':extname(p)==='.css'?'text/css':'application/octet-stream'});res.end(b);
  }catch(e){json(e.status||409,{ok:false,code:e.code||e.message});}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 const executablePath=[process.env.CHROME_PATH,join(process.env.ProgramFiles||'C:/Program Files','Google','Chrome','Application','chrome.exe'),join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Google','Chrome','Application','chrome.exe')].find(p=>p&&existsSync(p));assert(executablePath);
 browser=await chromium.launch({executablePath,headless:false});
 for(const [runtime,lang,width] of [['running','en',1280],['paused','ar',640]]){
  const serial=join(root,runtime+'-guest.log');v('modifyvm',uuid,'--uartmode1','file',serial);
  v('startvm',uuid,'--type','headless');
  console.log('EVENT238_GUEST_BOOT_STARTED',JSON.stringify({runtime,isoSha256:isoBefore,uuid,providerState:parseVBoxObservation(v('showvminfo',uuid,'--machinereadable')).state}));
  let ready;try{ready=await until(async()=>{const log=await readFile(serial,'utf8');return /CEP_GUEST_ACPI_READY ([a-f0-9-]+) devices=([1-9][0-9]*)/.exec(log);},120000,'GUEST_ACPI_READY_MISSING');}catch(error){console.error('GUEST_BOOT_DIAGNOSTIC',JSON.stringify({runtime,serialTail:(await readFile(serial,'utf8').catch(e=>String(e))).slice(-16000),providerState:await inspectNativeSource({path:cfg}).catch(e=>({error:e.message}))}));throw error;}
  const boot=ready[1];assert.notEqual(boot,'unknown');
  await until(async()=>{const log=await readFile(serial,'utf8');return log.includes('CEP_GUEST_HEARTBEAT '+boot);},10000,'GUEST_HEARTBEAT_MISSING');
  const before=await inspectNativeSource({path:cfg});assert.equal(before.runtime,'running');assert(before.sourceActions.includes('source-resume-shutdown'),JSON.stringify(before));
  if(runtime==='paused'){v('controlvm',uuid,'pause');}
  const observed=await until(async()=>{const s=await inspectNativeSource({path:cfg});return s.runtime===runtime&&s.sourceActions.includes('source-resume-shutdown')?s:null;},12000,'LIVE_SOURCE_OBSERVATION_MISSING');
  if(runtime==='paused'){await assert.rejects(native.operation('source-resume-shutdown',{path:cfg,sourceToken:before.sourceToken,operationId:'stale-'+randomUUID()}),/APPLIANCE_SOURCE_OBSERVATION_CHANGED/);}
  const request={mode:runtime==='paused'?'resume':'powerbutton',path:cfg,machineId:uuid.toLowerCase(),executable:cli,version:observed.version.match(/^\d+\.\d+\.\d+/)[0],state:observed.providerSession.state,lastStateChange:observed.providerSession.lastStateChange,descriptorDigest:observed.descriptorDigest,processObservation:{...observed.providerSession.processObservation,creationIdentity:'0'}};
  assert.throws(()=>execFileSync(python,[resolve('stack/local-runtime/appliances/vbox-source-control.py'),JSON.stringify(request)],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:25000}),/APPLIANCE_SOURCE_SESSION_IDENTITY_CHANGED/);
  assert.equal((await inspectNativeSource({path:cfg})).runtime,runtime);
  const page=await browser.newPage({viewport:{width,height:800}});page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('http://127.0.0.1:'+port+'/?lang='+lang+'&persistencePort='+port);
  await page.locator('input[name=path]').fill(cfg);await page.locator('button[type=submit]').click();
  const panel=page.locator('[data-appliance-source]'),button=panel.getByRole('button',{name:runtime==='paused'?(lang==='ar'?'استئناف المصدر الأصلي وإغلاقه':'Resume and shut down original source'):(lang==='ar'?'إغلاق المصدر الأصلي':'Shut down original source'),exact:true});
  await button.waitFor({state:'visible',timeout:20000});await button.click();
  const phrase=lang==='ar'?'أكد المزوّد توقف المصدر الأصلي':'The provider confirmed the original source powered off';
  await page.waitForFunction(t=>document.querySelector('output')?.textContent.includes(t),phrase,{timeout:40000});
  const receipt=receipts.at(-1);assert(receipt);assert.equal(receipt.source.runtime,'poweroff');assert.equal(receipt.maintenance.providerPoweredOffObserved,true);assert.equal(receipt.maintenance.providerAcknowledged,true);assert.equal(receipt.maintenance.previousState,runtime);assert.equal(receipt.maintenance.resumeAcknowledged,runtime==='paused');assert.equal(receipt.maintenance.guestShutdownConsistency,'NOT_ESTABLISHED');
  const transient=new Set(['APPLIANCE_SOURCE_DEFINITION_CHANGED_DURING_INSPECTION','APPLIANCE_SOURCE_PROVIDER_OBSERVATION_CHANGED']); const end=Date.now()+10000;let after;do{after=await inspectNativeSource({path:cfg});console.log('EVENT238_INDEPENDENT_POST_SHUTDOWN_OBSERVATION',JSON.stringify({runtime:after.runtime,reason:after.reason,sessionReason:after.sessionReason,session:after.providerSession?.sessionState,mediaDigest:after.mediaDigest}));assert.equal(after.machineId,observed.machineId);assert.equal(after.mediaDigest,observed.mediaDigest);if(after.runtime==='poweroff'&&after.providerSession?.sessionState==='Unlocked')break;assert(transient.has(after.reason||after.sessionReason),JSON.stringify(after));await wait(300);}while(Date.now()<end);assert.equal(after.runtime,'poweroff',JSON.stringify(after));assert.equal(after.providerSession?.sessionState,'Unlocked',JSON.stringify(after));assert.equal(after.mediaDigest,observed.mediaDigest);assert.equal(after.shutdownConsistency,'NOT_ESTABLISHED');
  const serialLog=await readFile(serial,'utf8');assert(serialLog.includes('CEP_GUEST_ACPI_BUTTON '+boot));assert(serialLog.includes('CEP_GUEST_CLEAN_SHUTDOWN '+boot));assert.equal([...serialLog.matchAll(/CEP_GUEST_BOOT ([a-f0-9-]+)/g)].length,1);assert(!serialLog.includes('CEP_GUEST_POWEROFF_ERROR'));
  const replay=await native.operation('source-resume-shutdown',intents.at(-1));assert(replay.idempotentReplay);assert.deepEqual(replay.maintenance,receipt.maintenance);
  const containerAfter=await sha(disk),logicalAfter=await logicalDiskHash(runtime+'-logical');
  console.log('VBOX_LIVE_DISK_READBACK',JSON.stringify({runtime,containerBefore:diskBefore,containerAfter,containerBytesEqual:containerAfter===diskBefore,logicalBefore,logicalAfter,logicalBytesEqual:logicalAfter===logicalBefore}));
  assert.equal(logicalAfter,logicalBefore,'GUEST_VISIBLE_DISK_PAYLOAD_CHANGED');assert.equal(await sha(iso),isoBefore);
  await page.close();
  console.log('PASS_ACTUAL_VBOX_LIVE_GUEST_ACPI_SHUTDOWN',JSON.stringify({source:'6e8ecf8b953ea583ceb4ab1a07ce1ed8fe0868dc',runtime,locale:lang,viewport:width,bootIdentity:boot,guestAcpiEvent:true,guestSyncAndPoweroffMarker:true,noColdBoot:true,actualProvider:true,actualIsolatedSqlite:true,actualHeadedChrome:true,wrongSessionRejected:true,replay:true,mediaGraphPreserved:true,logicalDiskPreserved:true,containerBytesEqual:containerAfter===diskBefore,guestScope:'minimal Linux initramfs; product receipt does not claim guest consistency'}));
 }
 assert.equal(intents.length,2);assert.equal(unexpected,0);assert.deepEqual(errors,[]);assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);
 console.log('PASS_ACTUAL_VBOX_RUNNING_AND_PAUSED_GUEST_SHUTDOWN',JSON.stringify({source:'6e8ecf8b953ea583ceb4ab1a07ce1ed8fe0868dc',cases:2,providerStateReadback:true,guestIndependentEvidence:true,noSavedStateResumeClaim:true}));
}catch(e){console.error('PRIMARY_GUEST_FAILURE',e.stack||String(e));throw e;}finally{
 if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));
 if(native)await native.shutdown().catch(()=>{});if(terminal)await terminal.shutdown().catch(()=>{});if(db)db.close();
 if(uuid){try{const state=parseVBoxObservation(v('showvminfo',uuid,'--machinereadable')).state;if(['running','paused'].includes(state)){console.log('FIXTURE_ONLY_CLEANUP_POWER_OFF');v('controlvm',uuid,'poweroff');}}catch(e){console.error('FIXTURE_CLEANUP_STATE',e.message);}try{v('unregistervm',uuid,'--delete');}catch(e){console.error('FIXTURE_UNREGISTER',e.message);}}
 await rm(root,{recursive:true,force:true,maxRetries:12,retryDelay:500}).catch(e=>console.error('FIXTURE_CLEANUP_PENDING',e.message));
}
