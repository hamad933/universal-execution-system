import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,copyFile,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep,extname} from 'node:path';
import {createServer} from 'node:http';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
import {NativeApplianceProvider} from './stack/local-runtime/persistence/native-appliance-provider.mjs';
const source=JSON.parse(await readFile('source-manifest.json','utf8')).commit;
const root=await realpath(await mkdtemp(join(tmpdir(),'CEP238_MANAGED_QEMU_')));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const blob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const pass=(name,facts)=>console.log('PASS_EVENT238_'+name,JSON.stringify({source,...facts}));
const runId='RUN-event238-managed-fixture',definitionId='LAB-event238-managed-fixture';
const exact=(deviceId)=>({surface:'labs',runSlot:'current',runId,definitionId,definitionRevision:'1',environmentDigest:'sha256:'+'9'.repeat(64),deviceId});
const devices=['fixture-a','fixture-b'];
let db,terminal,native;
const op=(kind,body)=>native.operation(kind,{...body,operationId:body.operationId||randomUUID()});
const until=async(f,limit,label)=>{const end=Date.now()+limit;let last;while(Date.now()<end){try{const v=await f();if(v)return v;}catch(e){last=e.message;}await sleep(250);}throw Error(label+' '+(last||''));};
const watchdog=setTimeout(()=>{console.error('EVENT238_MANAGED_QEMU_HARD_TIMEOUT');process.exit(124)},230000);
try{
 const seed=resolve('../cep-light-prior/cep.sqlite'),iso=await realpath(resolve('cep-acpi-fixture.iso')),storage=join(root,'managed'),databasePath=join(root,'cep.sqlite');
 assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');const isoBefore=await sha(iso);await copyFile(seed,databasePath);await mkdir(storage);
 process.env.CEP_SQLITE_PATH=databasePath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;process.env.CEP_APPLIANCE_STORAGE_ROOT=storage;db=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
 let expectedProfile;
 native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:(binding,id)=>{assert(devices.includes(binding.deviceId));assert.deepEqual(binding,exact(binding.deviceId));assert.equal(id,expectedProfile);},readRun:()=>{throw Error('UNEXPECTED_FULL_RUN_ROUTE');}});
 const imported=await op('import',{path:iso,managed:true,options:{cpus:1,memMiB:512,nicCount:0,firmware:'bios'}});assert.equal(imported.profiles.length,1);expectedProfile=imported.profiles[0].id;
 const profile=native.profiles().find(x=>x.id===expectedProfile);assert.equal(profile.assets.length,1);assert.equal(profile.assets[0].custody,'MANAGED');
 const admitted=(await op('create',{instances:devices.map(deviceId=>({name:deviceId,profileId:expectedProfile,binding:exact(deviceId)}))})).instances;
 assert.equal(new Set(admitted.map(x=>x.id)).size,2);assert(admitted.every(x=>x.state==='STOPPED'));
 const started=await Promise.all(admitted.map(x=>op('start',{instanceId:x.id,expectedRevision:x.revision})));const [a,b]=started.map(x=>x.instance);
 assert.notEqual(a.runtime.epoch,b.runtime.epoch);assert.notEqual(a.runtime.sessionId,b.runtime.sessionId);
 assert.notEqual(a.runtime.processId,b.runtime.processId);assert(a.capabilities.display&&b.capabilities.display);
 const text=x=>Buffer.from(terminal.output(x.runtime.sessionId).dataBase64,'base64').toString('utf8');
 const ready=await Promise.all([a,b].map(x=>until(()=>/CEP_GUEST_ACPI_READY ([a-f0-9-]+) devices=([1-9][0-9]*)/.exec(text(x)),110000,'ACTUAL_GUEST_READY_MISSING:'+x.id)));
 assert.notEqual(ready[0][1],ready[1][1]);assert.notEqual(ready[0][1],'unknown');
 const frame=await native.frame({runId,instanceId:b.id,epoch:b.runtime.epoch,previous:''});assert(frame.width>0&&frame.height>0&&frame.rgb);
 const sameFrame=await native.frame({runId,instanceId:b.id,epoch:b.runtime.epoch,previous:frame.revision});assert.equal(sameFrame.revision,frame.revision);
 const stale={runId,instanceId:a.id,expectedRevision:a.revision,epoch:randomUUID(),operationId:'stale-'+randomUUID()};
 await assert.rejects(op('shutdown',stale),/APPLIANCE_GUEST_SHUTDOWN_REQUIRES_LIVE_QEMU/);assert.equal(native.instance(a.id).state,'RUNNING');
 const request={runId,instanceId:a.id,expectedRevision:a.revision,epoch:a.runtime.epoch,operationId:'shutdown-'+randomUUID()};
 const result=await op('shutdown',request);assert.equal(result.instance.state,'STOPPED');assert.equal(result.shutdown.providerGuestPowerOffObserved,true);assert.equal(result.shutdown.commandAcknowledged,true);assert.equal(result.shutdown.guestFilesystemConsistency,'NOT_ESTABLISHED');assert.equal(result.shutdown.event.data.guest,true);assert.equal(result.shutdown.event.data.reason,'guest-shutdown');
 assert(text(a).includes('CEP_GUEST_ACPI_BUTTON '+ready[0][1]));assert(text(a).includes('CEP_GUEST_CLEAN_SHUTDOWN '+ready[0][1]));assert(!text(a).includes('CEP_GUEST_POWEROFF_ERROR'));
 const replay=await op('shutdown',request);assert.equal(replay.idempotentReplay,true);assert.deepEqual(replay.shutdown,result.shutdown);assert.equal(native.instance(b.id).state,'RUNNING');await until(()=>text(b).includes('CEP_GUEST_HEARTBEAT '+ready[1][1]),15000,'SIBLING_HEARTBEAT_MISSING');assert(!text(b).includes('CEP_GUEST_ACPI_BUTTON'));
 assert.equal(db.connection.prepare('SELECT state FROM native_appliance_operations WHERE id=?').get(request.operationId).state,'COMMITTED');
 assert.equal(await sha(iso),isoBefore);assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);
 pass('ACTUAL_MANAGED_QEMU_ACPI_TWO_INDEPENDENT_GUESTS',{guestBootIds:ready.map(x=>x[1]),distinctProcess:true,distinctSession:true,exactEpoch:true,actualFrame:true,guestAcpiEvent:true,guestShutdownReceipt:true,staleEpochRejected:true,untouchedSibling:true,replay:true,sourceUnchanged:true,officialIsolatedSqlite:true,domainBinding:'isolated explicit fixture; not original Run domain'});
 // Real provider and QMP calls; deliberately lose only the response after the first release completed.
 const binding={runId,instanceId:b.id,epoch:b.runtime.epoch};const live=native.active.get(b.id);const call=live.qmp.call.bind(live.qmp);const sent=[];
 live.qmp.call=(name,args)=>{if(name==='input-send-event')sent.push(structuredClone(args));return call(name,args);};
 const old=randomUUID(),next=randomUUID();
 const input=(attachment,kind,fields={})=>native.sendDisplay({...binding,attachment,kind,...fields});
 assert.equal((await input(old,'claim')).claimed,true);
 assert.equal((await input(old,'key',{key:'shift',down:true})).accepted,true);assert(live.heldKeys.has('shift'));
 const lostResponse=await input(old,'release');assert.equal(lostResponse.released,true);assert.equal(live.attachment,null);assert.equal(live.heldKeys.size,0);
 const count=sent.length;
 // A retry must be a readback of *this attachment's* released custody, not a new mutation.
 let retried;try{retried=await input(old,'release');}catch(e){console.error('CONFIRMED_EVENT238_RELEASE_REPLAY_DEFECT',JSON.stringify({source,code:e.code||e.message,attachment:null,heldKeys:live.heldKeys.size,actualQmpCommands:sent.length,originalReleaseAcknowledged:lostResponse.released}));throw e;}
 assert.equal(retried.released,true);assert.equal(sent.length,count);
 assert.equal((await input(next,'claim')).claimed,true);await input(next,'key',{key:'ctrl',down:true});const newerCount=sent.length;
 assert.equal((await input(old,'release')).released,true);assert.equal(sent.length,newerCount);assert.equal(live.attachment,next);assert(live.heldKeys.has('ctrl'));
 await assert.rejects(input(old,'key',{key:'a',down:true}),/APPLIANCE_DISPLAY_INPUT_CUSTODY_MISMATCH/);assert.equal(sent.length,newerCount);
 await input(next,'release');assert.equal(live.heldKeys.size,0);assert.equal(live.attachment,null);
 pass('ACTUAL_QEMU_DISPLAY_RELEASE_READBACK',{actualQmp:true,lostResponseReadback:true,noDuplicateReleaseCommand:true,otherOwnerUnaffected:true,oldInputRejected:true});
 // Mount the actual GuestDisplay owner against the same real QMP provider.
 // Drop only the response after the real release completed, then prove UI
 // confirmation recovers using the same attachment, without a second QMP release.
 const browserProof={releaseRequests:[],errors:[],dropFirst:true};
 const server=createServer(async(req,res)=>{
   const reply=(status,obj)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
   try{
     const u=new URL(req.url,'http://127.0.0.1');
     if(u.pathname.startsWith('/v1/appliances/')){
       let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw||'{}');
       if(u.pathname.endsWith('/frame'))return reply(200,{ok:true,frame:await native.frame(body)});
       if(u.pathname.endsWith('/display-input')){
         const ack=await native.sendDisplay(body);
         if(body.kind==='release'){
           browserProof.releaseRequests.push({attachment:body.attachment,ack:structuredClone(ack),qmpCount:sent.length});
           if(browserProof.dropFirst){browserProof.dropFirst=false;return reply(503,{ok:false,code:'FIXTURE_LOST_RESPONSE_AFTER_ACTUAL_RELEASE'});}
         }
         return reply(200,{ok:true,...ack});
       }
       return reply(404,{ok:false,code:'UNEXPECTED_FIXTURE_ROUTE'});
     }
     if(u.pathname==='/'){
       res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
       return res.end('<!doctype html><html lang="en"><body><main id="fixture"></main><script type="module">import {GuestDisplay,guestDisplayMarkup} from "/dist/foundation/operational/guest-display.js";const root=document.querySelector("#fixture");root.innerHTML=guestDisplayMarkup();window.guest=new GuestDisplay(root,'+JSON.stringify(binding)+');guest.setActive(true);</script></body></html>');
     }
     const p=resolve(process.cwd(),'.'+u.pathname);if(!p.startsWith(resolve('dist')+sep))return res.writeHead(403).end();
     res.writeHead(200,{'content-type':extname(p)==='.js'?'application/javascript':extname(p)==='.css'?'text/css':'application/octet-stream'});res.end(await readFile(p));
   }catch(e){reply(e.status||409,{ok:false,code:e.code||e.message});}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
   const executablePath=[process.env.CHROME_PATH,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].find(p=>p&&existsSync(p));assert(executablePath,'ACTUAL_CHROME_REQUIRED');
   browser=await chromium.launch({executablePath,headless:true});const page=await browser.newPage({viewport:{width:1280,height:720}});page.on('pageerror',e=>browserProof.errors.push(String(e)));
   const port=server.address().port;await page.goto('http://127.0.0.1:'+port+'/?persistencePort='+port);
   await page.waitForFunction(()=>window.guest?.previous,{timeout:15000});await page.locator('[data-display-capture]').click();
   await until(()=>live.attachment,10000,'BROWSER_CLAIM_MISSING');const owner=live.attachment;
   await page.keyboard.down('Shift');await until(()=>live.heldKeys.has('shift'),10000,'BROWSER_HELD_KEY_MISSING');
   await page.evaluate(()=>guest.setInputAllowed(false));await until(()=>browserProof.releaseRequests.length===1,10000,'BROWSER_RELEASE_MISSING');
   assert.equal(live.attachment,null);assert.equal(live.heldKeys.size,0);assert.equal(browserProof.releaseRequests[0].ack.released,true);
   const before=sent.length;await page.evaluate(()=>guest.confirmReleased());assert.equal(browserProof.releaseRequests.length,2);
   assert(browserProof.releaseRequests.every(x=>x.attachment===owner));assert.equal(browserProof.releaseRequests[1].ack.alreadyReleased,true);
   assert.equal(sent.length,before);assert.equal(await page.locator('[data-display-capture]').isDisabled(),true);assert.equal(await page.locator('[data-display-capture]').getAttribute('aria-pressed'),'false');
   assert.deepEqual(browserProof.errors,[]);await page.keyboard.up('Shift');await page.evaluate(()=>guest.dispose());
   pass('ACTUAL_CHROME_GUEST_DISPLAY_RELEASE_RECOVERY',{headless:true,actualQmp:true,attachment:owner,realUiCapture:true,realHeldKey:true,lostResponse:true,releaseRequests:2,noSecondQmpRelease:true,disabledCapture:true,scope:'mounted GuestDisplay component; not original full Product window'});
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
 await op('stop',{instanceId:b.id,expectedRevision:b.revision,epoch:b.runtime.epoch});assert.equal(native.instance(b.id).state,'STOPPED');
 assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');assert.equal(await sha(iso),isoBefore);
 console.log('PASS_EVENT238_MANAGED_QEMU_ALL');
}finally{clearTimeout(watchdog);if(native)await native.shutdown().catch(e=>console.error('FIXTURE_NATIVE_CLEANUP',e.message));if(terminal)await terminal.shutdown().catch(e=>console.error('FIXTURE_TERMINAL_CLEANUP',e.message));if(db)db.close();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
