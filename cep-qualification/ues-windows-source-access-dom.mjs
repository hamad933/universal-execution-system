import {createServer} from 'node:http';
import {existsSync} from 'node:fs';
import {sep,extname} from 'node:path';
import {chromium} from 'playwright-core';
import {inspectNativeSource} from './stack/local-runtime/appliances/source-maintenance.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,realpath,copyFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {diagnoseNativeSourceAccess} from './stack/local-runtime/appliances/source-access.mjs';
assert.equal(process.platform,'win32');
const python=process.env.CEP_APPLIANCE_PYTHON||'python';
const root=await realpath(await mkdtemp(join(tmpdir(),'CEP_NATIVE_SHARE_')));
const src=join(root,'source'),media=join(src,'media'),states=join(src,'states');
const cfg=join(src,'selected.vmx'),disk=join(media,'selected.vmdk'),extent=join(media,'selected-flat.vmdk');
const saved=join(states,'selected.vmss'),other=join(src,'unrelated.vmdk'),marker=extent+'.lck';
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const blob=async p=>{const b=await readFile(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const holders=[];let db,native,terminal;
const holderPath=join(root,'hold.py');
const holdCode='import ctypes as C,sys,os,json\nfrom ctypes import wintypes as W\nk=C.WinDLL("kernel32",use_last_error=True)\nk.CreateFileW.argtypes=[W.LPCWSTR,W.DWORD,W.DWORD,W.LPVOID,W.DWORD,W.DWORD,W.HANDLE]\nk.CreateFileW.restype=W.HANDLE\nk.CloseHandle.argtypes=[W.HANDLE]\nh=k.CreateFileW(sys.argv[1],0x40000000,1,None,3,0x80,None)\nif h==C.c_void_p(-1).value or h is None: raise OSError(C.get_last_error())\ntry:\n print(json.dumps({"pid":os.getpid()}),flush=True)\n sys.stdin.readline()\nfinally:\n k.CloseHandle(h)\n';
async function hold(path){
 const child=spawn(python,[holderPath,path],{stdio:['pipe','pipe','pipe']});holders.push(child);
 let err='';child.stderr.on('data',b=>err+=b.toString());
 const line=await Promise.race([once(child.stdout,'data').then(([b])=>b.toString()),once(child,'exit').then(()=>{throw Error('HOLDER_EXIT:'+err)})]);
 return {child,pid:JSON.parse(line).pid};
}
async function release(holder){const done=once(holder.child,'exit');holder.child.stdin.end();await done;}
try{
 for(const dir of [media,states])await mkdir(dir,{recursive:true});
 await writeFile(holderPath,holdCode);
 await writeFile(cfg,'displayName = "Windows source fixture"\nscsi0:0.fileName = "media\\selected.vmdk"\nscsi0:0.present = "TRUE"\ncheckpoint.vmState = "states\\selected.vmss"\n');
 // Real file-share handles; VMDK metadata fixture only, no conversion/boot claim.
 await writeFile(disk,'# Disk DescriptorFile\nversion=1\nCID=12345678\nparentCID=ffffffff\ncreateType="monolithicFlat"\nRW 16384 FLAT "selected-flat.vmdk" 0\n');
 await writeFile(extent,Buffer.alloc(8*1024*1024,0x5a));await writeFile(saved,'state reference fixture');await writeFile(other,'unrelated fixture');
 await mkdir(marker);
 const files=[cfg,disk,extent,saved,other],original=await Promise.all(files.map(sha));
 const a=await hold(extent),b=await hold(saved),c=await hold(other);
 const {CepSqlitePersistenceProvider}=await import('./stack/local-runtime/persistence/sqlite-persistence-provider.mjs');
 const {ConptyTerminalManager}=await import('./stack/local-runtime/terminal/conpty-terminal-manager.mjs');
 const {NativeApplianceProvider}=await import('./stack/local-runtime/persistence/native-appliance-provider.mjs');
 const seed=resolve('../cep-light-prior/cep.sqlite'),databasePath=join(root,'cep.sqlite'),storage=join(root,'managed');
 await mkdir(storage);assert.equal(await blob(seed),'95535136945c735593c446c2ec05d398018e3672');
 await copyFile(seed,databasePath);process.env.CEP_SQLITE_PATH=databasePath;
 db=new CepSqlitePersistenceProvider({databasePath});terminal=new ConptyTerminalManager({archiveRoot:join(root,'archive')});
 native=new NativeApplianceProvider(db,terminal,{root:storage,assertRun:()=>{throw Error('UNEXPECTED_RUN')},readRun:()=>{throw Error('UNEXPECTED_RUN')}});
 const before=db.connection.prepare('SELECT count(*) n FROM native_appliance_operations').get().n;

 const cwd=process.cwd();let browser,server,diagnostics=0,mutations=0;const errors=[];
 try{
  server=createServer(async(req,res)=>{
   try{
    const u=new URL(req.url,'http://localhost');
    const json=(status,obj)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
    if(u.pathname.startsWith('/v1/appliances/')){
     if(u.pathname.endsWith('/catalog'))return json(200,{ok:true,profiles:[]});
     let data='';for await(const b of req)data+=b;const body=JSON.parse(data||'{}');
     if(u.pathname.endsWith('/preview'))return json(409,{ok:false,code:'FIXTURE_IMPORT_PREVIEW_BLOCKED'});
     if(u.pathname.endsWith('/source-inspect'))return json(200,{ok:true,source:await inspectNativeSource(body)});
     if(u.pathname.endsWith('/source-access')){
      assert.equal(body.path,cfg);diagnostics++;
      const diagnosis=await native.diagnoseSourceAccess(body);
      if(diagnostics%2===0)await new Promise(r=>setTimeout(r,750));
      return json(200,{ok:true,diagnosis});
     }
     mutations++;return json(409,{ok:false,code:'UNEXPECTED_MUTATION'});
    }
    if(u.pathname==='/'){
     const lang=u.searchParams.get('lang')==='ar'?'ar':'en';
     res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
     return res.end('<!doctype html><html lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'"><body><main id="fixture"></main><script type="module">import {openApplianceCatalog} from "/dist/foundation/operational/appliance-actions.js";openApplianceCatalog({picker(title,html,options){const root=document.querySelector("#fixture");root.innerHTML=html;options.onMount(root);}},null);</script></body></html>');
    }
    const p=resolve(cwd,'.'+u.pathname);
    if(!p.startsWith(cwd+sep))return res.writeHead(403).end();
    const b=await readFile(p);res.writeHead(200,{'content-type':extname(p)==='.js'?'application/javascript':extname(p)==='.css'?'text/css':'application/octet-stream'});res.end(b);
   }catch(e){res.writeHead(500);res.end(String(e));}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
  const executablePath=[process.env.CHROME_PATH,join(process.env.ProgramFiles||'C:/Program Files','Google','Chrome','Application','chrome.exe'),join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Google','Chrome','Application','chrome.exe')].find(p=>p&&existsSync(p));
  assert(executablePath,'Chrome executable unavailable');
  browser=await chromium.launch({executablePath,headless:false});
  for(const lang of ['en','ar'])for(const width of [1280,640]){
   const page=await browser.newPage({viewport:{width,height:800}});page.on('pageerror',e=>errors.push(String(e)));
   await page.goto('http://127.0.0.1:'+port+'/?lang='+lang+'&persistencePort='+port);
   const path=page.locator('input[name=path]'),submit=page.locator('button[type=submit]'),panel=page.locator('[data-appliance-source]');
   await path.fill(cfg);await submit.click();
   const button=panel.getByRole('button',{name:lang==='ar'?'تشخيص الوصول إلى المصدر':'Diagnose source access',exact:true});
   await button.waitFor({state:'visible'});await button.click();
   await page.waitForFunction(p=>document.querySelector('[data-appliance-source]')?.textContent.includes('PID '+p),a.pid);
   const label=lang==='ar'?'تعارض مشاركة الملف':'File sharing conflict';
   const text=await panel.textContent();
   assert(text.includes(label));assert(text.includes(extent));assert(text.includes(saved));assert(text.includes('PID '+b.pid));assert(!text.includes('PID '+c.pid));
   assert(text.includes('PROCESS_CREATION_MATCHED'));
   assert(text.includes(lang==='ar'?'علامة قفل؛ المالك غير مثبت':'Advisory marker; owner unestablished'));
   assert.equal(await page.locator('[data-appliance-commit]').isVisible(),false);
   const next=diagnostics+1;await button.click();
   const deadline=Date.now()+4000;while(diagnostics<next&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));assert.equal(diagnostics,next);
   await path.fill('new-selection.iso');await page.waitForTimeout(2000);
   assert.equal(await panel.isVisible(),false);assert.equal(await panel.textContent(),'');
   await page.close();
  }
  assert.deepEqual(errors,[]);assert.equal(mutations,0);assert.equal(diagnostics,8);
  await release(a);await release(b);await release(c);
  assert.deepEqual(await Promise.all(files.map(sha)),original);
  assert.equal(db.connection.prepare('SELECT count(*) n FROM native_appliance_operations').get().n,before);
  console.log('PASS_HEADED_WINDOWS_CHROME_NATIVE_SOURCE_ACCESS_FIXTURE',JSON.stringify({source:'87343642026ad0114a3e1ca234cd9a3c049bf1b5',headless:false,locales:['en','ar'],viewports:[1280,640],actualWindowsShare:true,actualResourceProcessIdentity:true,actualProviderAndSQLite:true,markerOwnerNotInferred:true,staleResponseHidden:true,mutationRequests:mutations,sourceUnchanged:true,scope:'authored catalog in loopback fixture; not full Product shell'}));
 }finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));}
}finally{
 for(const child of holders)if(child.exitCode===null&&child.signalCode===null){child.stdin.end();await once(child,'exit').catch(()=>{});}
 if(native)await native.shutdown().catch(()=>{});if(terminal)await terminal.shutdown().catch(()=>{});if(db)db.close();
 await rm(root,{recursive:true,force:true,maxRetries:3});
}
