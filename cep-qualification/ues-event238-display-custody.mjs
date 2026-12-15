import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdtemp,mkdir,copyFile,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep,extname} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
import {NativeApplianceProvider} from './stack/local-runtime/persistence/native-appliance-provider.mjs';
const source=JSON.parse(await readFile('source-manifest.json','utf8')).commit;
const baseline=process.argv[2]==='baseline';
const serveDisplayCustody=baseline?null:(await import('./stack/local-runtime/appliances/display-custody.mjs')).serveDisplayCustody;
const root=await realpath(await mkdtemp(join(tmpdir(),'CEP238_DISPLAY_CUSTODY_')));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const blob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const pass=(name,facts)=>console.log('PASS_EVENT238_DISPLAY_CUSTODY_'+name,JSON.stringify({source,platform:process.platform,baseline,...facts}));
const runId='RUN-display-custody-fixture',definitionId='LAB-display-custody-fixture',devices=['display-a','display-b'];
const binding=deviceId=>({surface:'labs',runSlot:'current',runId,definitionId,definitionRevision:'1',environmentDigest:'sha256:'+'7'.repeat(64),deviceId});
let db,terminal,native,browser,server,profileId;
const op=(kind,input)=>native.operation(kind,{...input,operationId:input.operationId||randomUUID()});
const until=async(f,limit,label)=>{const end=Date.now()+limit;while(Date.now()<end){if(await f())return;await sleep(100);}throw Error(label);};
const timeout=setTimeout(()=>{console.error('DISPLAY_CUSTODY_HARD_TIMEOUT');process.exit(124);},240000);
try{
 const seed=resolve('../cep-light-prior/cep.sqlite'),databasePath=join(root,'cep.sqlite'),storage=join(root,'managed');assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');await copyFile(seed,databasePath);await mkdir(storage);
 process.env.CEP_SQLITE_PATH=databasePath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;process.env.CEP_APPLIANCE_STORAGE_ROOT=storage;
 db=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
 native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:(b,id)=>{assert(devices.includes(b.deviceId));assert.deepEqual(b,binding(b.deviceId));assert.equal(id,profileId);},readRun:()=>{throw Error('UNEXPECTED_FULL_RUN_ROUTE');}});
 // Reuse the actual BIOS serial boot witness pattern; no fake engine or QMP.
 const marker='CEP_DISPLAY_BOOT_OK\r\n',code=[0xfa,0x31,0xc0,0x8e,0xd8,0x8e,0xd0,0xbc,0,0x7c,0xfb];const out=(p,v)=>code.push(0xba,p&255,p>>8,0xb0,v,0xee);
 out(0x3f9,0);out(0x3fb,0x80);out(0x3f8,1);out(0x3f9,0);out(0x3fb,3);out(0x3fa,0xc7);out(0x3fc,0x0b);const begin=code.length;
 for(const byte of Buffer.from(marker)){code.push(0xba,0xfd,0x03,0xec,0xa8,0x20,0x74,0xfb);out(0x3f8,byte);}code.push(0xb4,0x86,0xb9,0x0f,0,0xba,0x40,0x42,0xcd,0x15);const rel=begin-(code.length+3);code.push(0xe9,rel&255,(rel>>8)&255);assert(code.length<510);
 const donor=join(root,'boot.raw'),bytes=Buffer.alloc(1048576);Buffer.from(code).copy(bytes);bytes[510]=0x55;bytes[511]=0xaa;await writeFile(donor,bytes);const donorHash=await sha(donor);
 profileId=(await op('import',{path:donor,managed:true,options:{cpus:1,memMiB:128,nicCount:0,firmware:'bios'}})).profiles[0].id;
 const rows=(await op('create',{instances:devices.map(deviceId=>({name:deviceId,profileId,binding:binding(deviceId)}))})).instances;
 const [a,b]=await Promise.all(rows.map(async row=>(await op('start',{instanceId:row.id,expectedRevision:row.revision})).instance));
 const boot=async x=>{let text='',cursor=0;await until(()=>{const r=terminal.output(x.runtime.sessionId,cursor);text+=Buffer.from(r.dataBase64,'base64').toString('utf8');cursor=r.nextCursor;return text.includes(marker.trim());},30000,'ACTUAL_GUEST_BOOT_MISSING');assert.equal((await native.active.get(x.id).qmp.call('query-uuid')).UUID,x.runtime.epoch);};await Promise.all([boot(a),boot(b)]);
 const channel=x=>({runId,instanceId:x.id,epoch:x.runtime.epoch}),ch=channel(a),sibling=channel(b),live=native.active.get(a.id),other=native.active.get(b.id);
 const sent=[],otherSent=[];for(const [device,log] of [[live,sent],[other,otherSent]]){const original=device.qmp.call.bind(device.qmp);device.qmp.call=(name,args)=>{if(name==='input-send-event')log.push(structuredClone(args));return original(name,args);};}
 const input=(c,attachment,kind,fields={})=>native.sendDisplay({...c,attachment,kind,...fields});
 const releases=[],errors=[],drop={value:false};let streamRequests=0;
 server=createServer(async(req,res)=>{const reply=(status,obj)=>{if(!res.destroyed&&!res.writableEnded){res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj));}};try{
   const u=new URL(req.url,'http://127.0.0.1');
   if(u.pathname.startsWith('/v1/appliances/')){let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw||'{}');
     if(u.pathname.endsWith('/frame'))return reply(200,{ok:true,frame:await native.frame(body)});
     if(u.pathname.endsWith('/display-custody')&&!baseline){streamRequests++;return await serveDisplayCustody(native,body,res,{'cache-control':'no-store'});}
     if(u.pathname.endsWith('/display-input')){const receipt=await native.sendDisplay(body);if(body.kind==='release'){releases.push({attachment:body.attachment,receipt,qmpCount:sent.length});if(drop.value){drop.value=false;return reply(503,{ok:false,code:'FIXTURE_LOST_HTTP_RESPONSE_AFTER_RELEASE'});}}return reply(200,{ok:true,...receipt});}
     return reply(404,{ok:false,code:'UNEXPECTED_FIXTURE_ROUTE'});
   }
   if(u.pathname==='/'){const lang=u.searchParams.get('lang')==='ar'?'ar':'en';res.writeHead(200,{'content-type':'text/html; charset=utf-8'});return res.end('<!doctype html><html lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'"><body><main id="fixture"></main><script type="module">import {GuestDisplay,guestDisplayMarkup} from "/dist/foundation/operational/guest-display.js";const root=document.querySelector("#fixture");root.innerHTML=guestDisplayMarkup();window.guest=new GuestDisplay(root,'+JSON.stringify(ch)+');guest.setActive(true);</script></body></html>');}
   const path=resolve(process.cwd(),'.'+u.pathname);if(!path.startsWith(resolve('dist')+sep))return res.writeHead(403).end();res.writeHead(200,{'content-type':extname(path)==='.js'?'application/javascript':extname(path)==='.css'?'text/css':'application/octet-stream'});res.end(await readFile(path));
 }catch(e){if(res.headersSent){if(!res.destroyed)res.destroy(e);}else reply(e.status||409,{ok:false,code:e.code||e.message});}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 const candidates=[process.env.CHROME_PATH,process.env.ProgramFiles&&join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&join(process.env['ProgramFiles(x86)'],'Google','Chrome','Application','chrome.exe'),'/usr/bin/google-chrome','/usr/bin/google-chrome-stable'];const executablePath=candidates.find(p=>p&&existsSync(p));assert(executablePath,'ACTUAL_CHROME_REQUIRED');
 browser=await chromium.launch({executablePath,headless:process.platform!=='win32'});
 async function pageAt(lang,width){const page=await browser.newPage({viewport:{width,height:720}});page.on('pageerror',e=>errors.push(String(e)));await page.goto('http://127.0.0.1:'+port+'/?persistencePort='+port+'&lang='+lang);await page.waitForFunction(()=>window.guest?.previous,{timeout:15000});return page;}
 const p=await pageAt('en',1280);await p.locator('[data-display-capture]').click();await until(()=>live.attachment,10000,'ACTUAL_CAPTURE_MISSING');const owner=live.attachment;await p.keyboard.down('Shift');await until(()=>live.heldKeys.has('shift'),10000,'ACTUAL_HELD_KEY_MISSING');
 const siblingOwner=randomUUID();await input(sibling,siblingOwner,'claim');await input(sibling,siblingOwner,'key',{key:'ctrl',down:true});const siblingBefore=otherSent.length;
 const cdp=await p.context().newCDPSession(p),releaseCount=releases.length,commandsBefore=sent.length;const crash=p.waitForEvent('crash',{timeout:15000});void cdp.send('Page.crash').catch(()=>{});await crash;
 if(baseline){await sleep(2000);assert.equal(releases.length,releaseCount);assert.equal(live.attachment,owner);assert(live.heldKeys.has('shift'));assert.equal(sent.length,commandsBefore);pass('BASELINE_FALSIFIER',{actualRendererCrash:true,explicitReleaseRequests:0,stuckAttachment:true,stuckKey:true});await input(ch,owner,'release');}
 else{await until(()=>live.attachment===null&&live.heldKeys.size===0,15000,'ABRUPT_CLOSE_HELD_INPUT_NOT_RELEASED');assert.equal(releases.length,releaseCount);assert.equal(sent.length,commandsBefore+1);assert(sent.at(-1).events.some(e=>e.type==='key'&&e.data.key.data==='shift'&&e.data.down===false));assert.equal(other.attachment,siblingOwner);assert(other.heldKeys.has('ctrl'));assert.equal(otherSent.length,siblingBefore);pass('ACTUAL_RENDERER_CRASH_RELEASE',{actualRendererCrash:true,explicitReleaseRequests:0,oneActualQmpRelease:true,siblingHeldKeyPreserved:true,headed:process.platform==='win32'});}
 await p.close().catch(()=>{});await input(sibling,siblingOwner,'release');
 if(!baseline){
   const p2=await pageAt('ar',640);await p2.locator('[data-display-capture]').click();await until(()=>live.attachment,10000,'SECOND_CAPTURE_MISSING');const oldOwner=live.attachment;assert.notEqual(oldOwner,owner);await p2.keyboard.down('Control');await until(()=>live.heldKeys.has('ctrl'),10000,'SECOND_HELD_KEY_MISSING');drop.value=true;
   await p2.evaluate(()=>guest.setInputAllowed(false));await until(()=>releases.some(x=>x.attachment===oldOwner),15000,'EXPLICIT_RELEASE_MISSING');await until(()=>live.attachment===null&&live.heldKeys.size===0,15000,'EXPLICIT_RELEASE_STATE_MISSING');const after=sent.length;await p2.evaluate(()=>guest.confirmReleased());assert.equal(sent.length,after);assert.equal(releases.filter(x=>x.attachment===oldOwner).length,2);assert.equal(await p2.locator('[data-display-capture]').getAttribute('aria-pressed'),'false');await p2.keyboard.up('Control');
   // A fresh capture may follow a previous one; its stale close/release must
   // never retire the new attachment or release its actual held key.
   await p2.evaluate(()=>guest.setInputAllowed(true));await p2.locator('[data-display-capture]').click();await until(()=>live.attachment&&live.attachment!==oldOwner,10000,'RECAPTURE_MISSING');const fresh=live.attachment;await p2.keyboard.down('Shift');await until(()=>live.heldKeys.has('shift'),10000,'FRESH_HELD_KEY_MISSING');const freshBefore=sent.length;assert.equal((await input(ch,oldOwner,'release')).alreadyReleased,true);assert.equal(sent.length,freshBefore);assert.equal(live.attachment,fresh);assert(live.heldKeys.has('shift'));
   // Duplicate lease using the current identity cannot steal or release it.
   const duplicate=await fetch('http://127.0.0.1:'+port+'/v1/appliances/display-custody',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...ch,attachment:fresh})});assert.equal(duplicate.status,409);assert.equal((await duplicate.json()).code,'APPLIANCE_DISPLAY_ATTACHMENT_ALREADY_CLAIMED');assert.equal(live.attachment,fresh);assert(live.heldKeys.has('shift'));
   // A new exact owner retires the old response; the old renderer's late
   // release cannot affect the new owner's held key.
   const next=randomUUID();const takeover=await fetch('http://127.0.0.1:'+port+'/v1/appliances/display-custody',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...ch,attachment:next})});assert.equal(takeover.status,200);const reader=takeover.body.getReader();const ack=JSON.parse(Buffer.from((await reader.read()).value).toString());assert.equal(ack.attachment,next);assert.equal(live.attachment,next);await input(ch,next,'key',{key:'alt',down:true});await until(async()=>await p2.locator('[data-display-capture]').getAttribute('aria-pressed')==='false',10000,'RETIRED_RENDERER_STILL_CAPTURED');await until(()=>releases.some(x=>x.attachment===fresh),10000,'RETIRED_RENDERER_RELEASE_MISSING');assert(live.heldKeys.has('alt'));assert.equal(live.attachment,next);
   await reader.cancel();await until(()=>live.attachment===null&&live.heldKeys.size===0,10000,'TAKEOVER_DISCONNECT_NOT_RELEASED');await p2.keyboard.up('Shift');await p2.close();assert.deepEqual(errors,[]);assert(streamRequests>=4);pass('RELEASE_REPLAY_RECAPTURE_AND_TAKEOVER',{actualQmp:true,lostExplicitReleaseAck:true,noDuplicateQmpRelease:true,uniqueCaptureIdentity:true,duplicateLeaseRejected:true,retiredRendererDisabled:true,newOwnerPreserved:true,actualStreamCancellation:true,headed:process.platform==='win32',locale:'ar',viewport:640});
   // Keep a real lease open at shutdown; provider must close the retained
   // response synchronously before the runtime server waits for connections.
   const end=randomUUID();const closing=await fetch('http://127.0.0.1:'+port+'/v1/appliances/display-custody',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...ch,attachment:end})});const last=closing.body.getReader();assert.equal(JSON.parse(Buffer.from((await last.read()).value).toString()).attachment,end);await input(ch,end,'key',{key:'shift',down:true});native.beginShutdown();assert.equal((await last.read()).done,true);await native.shutdown();native=null;pass('RUNTIME_SHUTDOWN_DRAINS_STREAMS',{actualEngineStop:true,retainedResponseEndedBeforeServerClose:true});
 }
 assert.equal(await sha(donor),donorHash);assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);console.log('PASS_EVENT238_DISPLAY_CUSTODY_ALL');
}finally{clearTimeout(timeout);if(browser)await browser.close().catch(()=>{});if(server)await new Promise(r=>{server.closeAllConnections();server.close(r);});if(native)await native.shutdown().catch(e=>console.error('FIXTURE_NATIVE_CLEANUP',e.message));if(terminal)await terminal.shutdown().catch(e=>console.error('FIXTURE_TERMINAL_CLEANUP',e.message));if(db)db.close();await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:300});}
