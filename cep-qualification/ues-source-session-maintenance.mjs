import {createServer} from 'node:http';
import {existsSync} from 'node:fs';
import {sep,extname} from 'node:path';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,realpath,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {inspectNativeSource,parseVBoxObservation} from './stack/local-runtime/appliances/source-maintenance.mjs';
const root=await realpath(await mkdtemp(join(tmpdir(),'cep-source-session-')));
const cli=process.env.CEP_VBOX_MANAGE,python=process.env.CEP_APPLIANCE_PYTHON||'python';
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const gitblob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let uuid,holder,db,terminal,native;
async function run(){
try{
 const home=join(root,'vbox-home');await mkdir(home);process.env.VBOX_USER_HOME=home;
 const v=(...args)=>execFileSync(cli,args,{encoding:'utf8',timeout:35000,stdio:['ignore','pipe','pipe']});
 const output=v('createvm','--name','CEP-Source-Session-Fixture','--basefolder',join(root,'vms'),'--register');
 uuid=output.match(/UUID:\s*([a-f0-9-]{36})/i)?.[1];assert(uuid,output);
 const cfg=await realpath(parseVBoxObservation(v('showvminfo',uuid,'--machinereadable')).configFile);
 const disk=join(dirname(cfg),'disk.vdi');v('createmedium','disk','--filename',disk,'--size','8','--format','VDI');
 v('storagectl',uuid,'--name','SATA','--add','sata','--controller','IntelAhci');
 v('storageattach',uuid,'--storagectl','SATA','--port','0','--device','0','--type','hdd','--medium',disk);
 const original=await sha(cfg),diskBefore=await sha(disk);
 process.env.TZ='Asia/Aden';
 assert.equal(new Date('2026-01-01T00:00:00Z').getTimezoneOffset(),-180);
 const first=await inspectNativeSource({path:cfg});
 assert.equal(Date.parse(first.stateEpoch),Number(first.providerSession?.lastStateChange),JSON.stringify(first));
 process.env.TZ='America/Los_Angeles';
 assert.notEqual(new Date('2026-01-01T00:00:00Z').getTimezoneOffset(),0);
 const west=await inspectNativeSource({path:cfg});
 assert.equal(west.sourceToken,first.sourceToken);assert.equal(west.providerSession.lastStateChange,first.providerSession.lastStateChange);
 process.env.TZ='Asia/Aden';
 console.log('PASS_ACTUAL_VBOX_STATE_EPOCH_TIMEZONE_INDEPENDENT',JSON.stringify({source:'b9a4596268b063884cf975b14d2b4ee4b37edcad',zones:['Asia/Aden','America/Los_Angeles'],sameToken:true,actualSdkEpoch:true}));
 console.log('VBOX_FIRST_ACTUAL_OBSERVATION',JSON.stringify(first));
 assert.equal(first.providerStatus,'OBSERVED',JSON.stringify(first));
 assert(first.providerSession,JSON.stringify(first));
 assert.equal(first.providerSession.state,'PoweredOff');
 assert.equal(first.providerSession.sessionState,'Unlocked');
 assert.deepEqual(first.sourceActions,[]);
 assert.equal(first.lockOwnership,'NOT_ESTABLISHED');
 const holderScript=join(root,'hold.py');
 await writeFile(holderScript,'import sys,os,json,importlib.util\nspec=importlib.util.spec_from_file_location("cep_vbox",sys.argv[2])\nmod=importlib.util.module_from_spec(spec)\nspec.loader.exec_module(mod)\nsys.path.insert(0,os.path.dirname(sys.argv[2]))\nm=mod.sdk(sys.argv[3])\nv=m.vbox\ns=m.getSessionObject(v)\nvm=v.findMachine(sys.argv[1])\nvm.lockMachine(s,m.constants.LockType_Write)\ntry:\n print(json.dumps({"pid":os.getpid()}),flush=True)\n sys.stdin.readline()\nfinally:\n s.unlockMachine()\n m.deinit()\n');
 holder=spawn(python,[holderScript,uuid,resolve('stack/local-runtime/appliances/vbox-source-control.py'),cli],{stdio:['pipe','pipe','pipe']});
 let stderr='';holder.stderr.on('data',b=>stderr+=b.toString());
 const line=await Promise.race([once(holder.stdout,'data').then(([b])=>b.toString()),once(holder,'exit').then(()=>{throw Error('SDK_HOLDER_EXIT:'+stderr)}),wait(15000).then(()=>{throw Error('SDK_HOLDER_TIMEOUT')})]);
 const pid=JSON.parse(line).pid;
 const locked=await inspectNativeSource({path:cfg});
 console.log('VBOX_LOCKED_ACTUAL_OBSERVATION',JSON.stringify(locked));
 assert(locked.providerSession,JSON.stringify(locked));
 assert.equal(locked.providerSession.sessionState,'Locked');assert.equal(locked.providerSession.sessionPID,pid);
 assert.equal(locked.providerSession.processObservation?.pid,pid);
 assert(locked.providerSession.processObservation?.creationIdentity);
 assert.equal(locked.lockOwnership,'NOT_ESTABLISHED');
 assert.deepEqual(locked.sourceActions,[]);
 assert.notEqual(locked.sourceToken,first.sourceToken);
 holder.stdin.end();await once(holder,'exit');holder=null;
 const again=await inspectNativeSource({path:cfg});
 assert.equal(again.providerSession.sessionState,'Unlocked');
 assert.equal(await sha(cfg),original);assert.equal(await sha(disk),diskBefore);
 const wrongPath=join(root,'same-id.vbox');await copyFile(cfg,wrongPath);
 const wrong=await inspectNativeSource({path:wrongPath});
 assert.equal(wrong.providerBinding,'NOT_ESTABLISHED');assert(!wrong.providerSession);
 console.log('PASS_ACTUAL_VBOX_SDK_SESSION_CUSTODY',JSON.stringify({version:first.providerSession.version,actualProviderWriteLock:true,exactHolderPid:pid,processBirthIdentity:true,released:true,wrongPathRejected:true,descriptorAndDiskUnchanged:true,fileLockOwnershipNotInferred:true}));
 // This is an intentionally opaque provider-adopted state reference fixture.
 // It proves the real SDK state-detachment operation and retained file,
 // not valid saved guest RAM, resume, bootability or clean guest shutdown.
 const saved=join(dirname(cfg),'opaque-state-fixture.sav');
 await writeFile(saved,Buffer.from('CEP provider-adoption metadata fixture; not executable RAM'));
 const savedBefore=await sha(saved);
 try{v('adoptstate',uuid,saved);}
 catch(e){console.log('BLOCKED_PROVIDER_ADOPTSTATE_FIXTURE',String(e.stderr||e.message));return;}
 const suspended=await inspectNativeSource({path:cfg});
 console.log('VBOX_SAVED_ACTUAL_OBSERVATION',JSON.stringify(suspended));
 assert.equal(suspended.runtime,'saved',JSON.stringify(suspended));
 assert(suspended.providerSession,JSON.stringify(suspended));
 assert(suspended.sourceActions.includes('source-discard-state'),JSON.stringify(suspended));
 assert(!suspended.sourceActions.includes('source-resume-shutdown'));
 const helper=resolve('stack/local-runtime/appliances/vbox-source-control.py');
 const request={mode:'discard',path:cfg,machineId:uuid.toLowerCase(),executable:cli,version:suspended.version.match(/^\d+\.\d+\.\d+/)[0],state:'Saved',lastStateChange:suspended.providerSession.lastStateChange,
   descriptorDigest:suspended.descriptorDigest,savedPath:suspended.savedState.path,savedIdentity:{...suspended.providerSession.savedIdentity,bytes:'1'}};
 assert.throws(()=>execFileSync(python,[helper,JSON.stringify(request)],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:25000}),/APPLIANCE_SOURCE_SAVED_STATE_IDENTITY_CHANGED/);
 const afterWrong=await inspectNativeSource({path:cfg});assert.equal(afterWrong.runtime,'saved');assert.equal(await sha(saved),savedBefore);
 const {CepSqlitePersistenceProvider}=await import('./stack/local-runtime/persistence/sqlite-persistence-provider.mjs');
 const {ConptyTerminalManager}=await import('./stack/local-runtime/terminal/conpty-terminal-manager.mjs');
 const {NativeApplianceProvider}=await import('./stack/local-runtime/persistence/native-appliance-provider.mjs');
 const seed=resolve('../cep-light-prior/cep.sqlite'),databasePath=join(root,'cep.sqlite');
 assert.equal(await gitblob(seed),'95535136945c735593c446c2ec05d398018e3672');
 await copyFile(seed,databasePath);process.env.CEP_SQLITE_PATH=databasePath;
 const storage=join(root,'appliances');await mkdir(storage);
 db=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
 native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:()=>{throw Error('UNEXPECTED_RUN_BINDING')},readRun:()=>{throw Error('UNEXPECTED_RUN_BINDING')}});
 const token=afterWrong.sourceToken,kind='source-discard-state',id='source-'+randomUUID();
 await assert.rejects(native.operation(kind,{path:cfg,sourceToken:'0'.repeat(64),operationId:'stale-'+randomUUID()}),/APPLIANCE_SOURCE_OBSERVATION_CHANGED/);
 assert.equal((await inspectNativeSource({path:cfg})).runtime,'saved');
 const intent={path:cfg,sourceToken:token,operationId:id};
 let issued;
 const record=native.recordOperation.bind(native);
 native.recordOperation=(op,state,result)=>{if(op===id&&result?.sourceMaintenance?.phase==='ISSUED'&&!issued)issued=structuredClone(result.sourceMaintenance);return record(op,state,result);};
 const receipt=await native.operation(kind,intent);
 assert.equal(receipt.source.runtime,'poweroff');assert.equal(receipt.maintenance.providerAcknowledged,true);
 assert.equal(receipt.maintenance.retainedSavedState,await realpath(saved));
 assert.equal(receipt.maintenance.guestShutdownConsistency,'NOT_ESTABLISHED');
 assert.equal(receipt.source.mediaDigest,suspended.mediaDigest);assert.equal(await sha(disk),diskBefore);assert.equal(await sha(saved),savedBefore);
 const replay=await native.operation(kind,intent);assert(replay.idempotentReplay);assert.deepEqual(replay.maintenance,receipt.maintenance);
 assert.throws(()=>native.operation(kind,{...intent,sourceToken:'1'.repeat(64)}),/APPLIANCE_OPERATION_ID_COLLISION/);
 assert(issued);
 // Fixture reconstructs the exact pre-ACK journal after native success.
 // The Product reconciles actual provider state; it must not dispatch again.
 db.connection.prepare("UPDATE native_appliance_operations SET state='UNCERTAIN',result_json=? WHERE id=?").run(JSON.stringify({sourceMaintenance:issued}),id);
 const recovered=await native.operation(kind,intent);
 assert.equal(recovered.maintenance.observedAfterInterruptedCommand,true);
 assert.equal(recovered.maintenance.providerAcknowledged,false);
 assert.equal(recovered.source.runtime,'poweroff');
 assert.equal(await sha(saved),savedBefore);assert.equal(await sha(disk),diskBefore);
 assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(await gitblob(seed),'95535136945c735593c446c2ec05d398018e3672');
 console.log('PASS_ACTUAL_VBOX_DISCARD_PROVIDER_AND_SQLITE',JSON.stringify({source:'b9a4596268b063884cf975b14d2b4ee4b37edcad',actualVendorMethod:true,providerWriteLock:true,opaqueAdoptedReferenceOnly:true,staleTokenRejected:true,wrongStateIdentityRejected:true,providerPoweredOff:true,detachedReference:true,retainedStateBytes:true,diskBytesPreserved:true,mediaGraphPreserved:true,actualSqlite:true,replay:true,lostAckReadback:true,validGuestRAM:false,liveResumeShutdownNotRun:true}));

 const cwd=process.cwd();let browser,server,actions=0,otherActions=0;const errors=[],intents=[];
 try{
  server=createServer(async(req,res)=>{
   try{
    const u=new URL(req.url,'http://localhost');
    const json=(status,obj)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
    if(u.pathname.startsWith('/v1/appliances/')){
     if(u.pathname.endsWith('/catalog'))return json(200,{ok:true,profiles:[]});
     let data='';for await(const b of req)data+=b;const body=JSON.parse(data||'{}');
     if(u.pathname.endsWith('/preview')){await wait(4000);return json(409,{ok:false,code:'STALE_PREVIEW_MUST_NOT_OVERWRITE'});}
     if(u.pathname.endsWith('/source-inspect'))return json(200,{ok:true,source:await inspectNativeSource(body)});
     if(u.pathname.endsWith('/action/source-discard-state')){
      assert.equal(body.path,cfg);actions++;intents.push(body);
      const receipt=await native.operation('source-discard-state',body);
      return json(200,{ok:true,...receipt});
     }
     otherActions++;return json(409,{ok:false,code:'UNEXPECTED_ACTION'});
    }
    if(u.pathname==='/'){
     const lang=u.searchParams.get('lang')==='ar'?'ar':'en';
     res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
     return res.end('<!doctype html><html lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'"><body><main id="fixture"></main><script type="module">import {openApplianceCatalog} from "/dist/foundation/operational/appliance-actions.js";openApplianceCatalog({picker(title,html,options){const root=document.querySelector("#fixture");root.innerHTML=html;options.onMount(root);}},null);</script></body></html>');
    }
    const p=resolve(cwd,'.'+u.pathname);if(!p.startsWith(cwd+sep))return res.writeHead(403).end();
    const b=await readFile(p);res.writeHead(200,{'content-type':extname(p)==='.js'?'application/javascript':extname(p)==='.css'?'text/css':'application/octet-stream'});res.end(b);
   }catch(e){res.writeHead(500);res.end(String(e));}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
  const executablePath=[process.env.CHROME_PATH,join(process.env.ProgramFiles||'C:/Program Files','Google','Chrome','Application','chrome.exe'),join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Google','Chrome','Application','chrome.exe')].find(p=>p&&existsSync(p));assert(executablePath,'Chrome executable unavailable');
  browser=await chromium.launch({executablePath,headless:false});
  for(const [lang,width] of [['en',1280],['ar',640]]){
   v('adoptstate',uuid,saved);
   const page=await browser.newPage({viewport:{width,height:800}});page.on('pageerror',e=>errors.push(String(e)));
   await page.goto('http://127.0.0.1:'+port+'/?lang='+lang+'&persistencePort='+port);
   await page.locator('input[name=path]').fill(cfg);await page.locator('button[type=submit]').click();
   const panel=page.locator('[data-appliance-source]'),button=panel.getByRole('button',{name:lang==='ar'?'التخلص من الحالة المحفوظة':'Discard Suspended State',exact:true});
   await button.waitFor({state:'visible'});await button.click();
   const phrase=lang==='ar'?'أُزيل ارتباط الحالة المحفوظة وبقي ملفها':'Saved state detached; its file was retained';
   await page.waitForFunction(t=>document.querySelector('output')?.textContent.includes(t),phrase);
   await page.waitForTimeout(4500);
   assert((await page.locator('output').textContent()).includes(phrase));
   assert.equal(await button.count(),0);assert.equal(await page.locator('[data-appliance-commit]').isVisible(),false);
   assert(await panel.getByRole('button',{name:lang==='ar'?'تشخيص الوصول إلى المصدر':'Diagnose source access',exact:true}).isVisible());
   assert.equal((await inspectNativeSource({path:cfg})).runtime,'poweroff');
   assert.equal(await sha(saved),savedBefore);assert.equal(await sha(disk),diskBefore);
   await page.close();
  }
  assert.deepEqual(errors,[]);assert.equal(actions,2);assert.equal(otherActions,0);assert.equal(new Set(intents.map(x=>x.operationId)).size,2);
  console.log('PASS_HEADED_WINDOWS_CHROME_DIRECT_DISCARD_AND_STALE_PREVIEW',JSON.stringify({source:'b9a4596268b063884cf975b14d2b4ee4b37edcad',locales:['en','ar'],viewports:[1280,640],headless:false,actualVendorAndOfficialIsolatedSqlite:true,explicitActionRequests:actions,unrelatedActionRequests:otherActions,retainedBytes:true,stalePreviewSuppressed:true,accessDiagnosisPreserved:true,scope:'catalog loopback fixture with provider-adopted opaque state reference'}));
 }finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));}
 // Probe actual guest execution, not a simulated saved-state file.
 const floppy=join(dirname(cfg),'test-boot.img'),image=Buffer.alloc(1440*1024);
 Buffer.from([0xfa,0xf4,0xeb,0xfd]).copy(image);image[510]=0x55;image[511]=0xaa;await writeFile(floppy,image);
 v('modifyvm',uuid,'--memory','64','--cpus','1','--boot1','floppy','--boot2','none','--boot3','none','--boot4','none','--nic1','none');
 v('storagectl',uuid,'--name','Floppy','--add','floppy');v('storageattach',uuid,'--storagectl','Floppy','--port','0','--device','0','--type','fdd','--medium',floppy);
 try{v('startvm',uuid,'--type','headless');}
 catch(e){console.log('BLOCKED_ACTUAL_VBOX_GUEST_START',JSON.stringify({reason:String(e.stderr||e.message).slice(0,1800)}));return;}
 await wait(1500);v('controlvm',uuid,'savestate');
 const actualSaved=await inspectNativeSource({path:cfg});assert.equal(actualSaved.runtime,'saved');assert(actualSaved.sourceActions.includes('source-discard-state'));
 const memoryFile=actualSaved.savedState.path,memoryBefore=await sha(memoryFile);assert(Number(actualSaved.savedState.bytes)>1024);
 const nativeReceipt=await native.operation('source-discard-state',{path:cfg,sourceToken:actualSaved.sourceToken,operationId:'actual-saved-'+randomUUID()});
 assert.equal(nativeReceipt.source.runtime,'poweroff');assert.equal(nativeReceipt.maintenance.providerAcknowledged,true);assert.equal(await sha(memoryFile),memoryBefore);
 console.log('PASS_ACTUAL_VBOX_SAVED_MEMORY_DETACH',JSON.stringify({source:'b9a4596268b063884cf975b14d2b4ee4b37edcad',realGuestExecution:true,vendorSavedMemory:true,retainedMemoryBytes:true,actualProviderAndSqlite:true,guest:'minimal boot fixture; no OS shutdown proof'}));
}catch(error){console.error('PRIMARY_SOURCE_SESSION_FAILURE',error.stack||String(error));throw error;}finally{
 if(holder){holder.stdin.end();await once(holder,'exit').catch(()=>{});}
 if(native)await native.shutdown().catch(()=>{});if(terminal)await terminal.shutdown().catch(()=>{});if(db)db.close();
 if(uuid){try{execFileSync(cli,['unregistervm',uuid,'--delete'],{timeout:30000,stdio:'ignore'});}catch(e){console.error('FIXTURE_UNREGISTER_FAILURE',e.message);}}
 await rm(root,{recursive:true,force:true,maxRetries:12,retryDelay:500}).catch(e=>console.error('FIXTURE_CLEANUP_PENDING',e.message));
}

}
await run();
