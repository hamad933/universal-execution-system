import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,writeFile,readFile,realpath,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve,sep,extname} from 'node:path';
import {chromium} from 'playwright-core';
import {inspectNativeSource} from './stack/local-runtime/appliances/source-maintenance.mjs';
const root=await realpath(await mkdtemp(join(tmpdir(),'cep-source-dom-')));
const vmx=join(root,'fixture.vmx');
const late=join(root,'delayed.vmx');
const descriptor='displayName = "Independent source observation"\nscsi0:0.fileName = "disk.vmdk"\ncheckpoint.vmState = "fixture.vmss"\n';
await writeFile(vmx,descriptor);await writeFile(late,descriptor);await writeFile(join(root,'fixture.vmss'),'reference fixture');
const cwd=process.cwd();let browser,server,mutations=0,inspections=0;
const errors=[];
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const before=await sha(vmx);
try{
  server=createServer(async(req,res)=>{
    try{
      const u=new URL(req.url,'http://localhost');
      const json=(status,obj)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
      if(u.pathname.startsWith('/v1/appliances/')){
        if(u.pathname.endsWith('/catalog'))return json(200,{ok:true,profiles:[]});
        let data='';for await(const b of req)data+=b;const body=JSON.parse(data||'{}');
        if(u.pathname.endsWith('/preview'))return json(409,{ok:false,code:'FIXTURE_IMPORT_PREVIEW_BLOCKED'});
        if(u.pathname.endsWith('/source-inspect')){
          inspections++;if(![vmx,late].includes(body.path))return json(400,{ok:false,code:'UNEXPECTED_TEST_SOURCE'});
          if(body.path===late)await new Promise(r=>setTimeout(r,400));
          return json(200,{ok:true,source:await inspectNativeSource(body)});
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
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
  for(const lang of ['en','ar'])for(const width of [1280,640]){
    const page=await browser.newPage({viewport:{width,height:800}});page.on('pageerror',e=>errors.push(String(e)));
    await page.goto('http://127.0.0.1:'+port+'/?lang='+lang+'&persistencePort='+port);
    const path=page.locator('input[name=path]'),submit=page.locator('button[type=submit]'),panel=page.locator('[data-appliance-source]');
    await path.fill(vmx);await submit.click();
    const phrase=lang==='en'?'Referenced state file present':'ملف الحالة المشار إليه موجود';
    await page.waitForFunction(t=>document.querySelector('[data-appliance-source]')?.textContent.includes(t),phrase);
    assert.equal(await panel.isVisible(),true);
    assert.match(await panel.textContent(),/VMware/);
    assert.equal(await page.locator('output').textContent(),'FIXTURE_IMPORT_PREVIEW_BLOCKED');
    assert.equal(await page.locator('[data-appliance-commit]').isVisible(),false);
    await path.fill(late);await submit.click();await path.fill('new-selection.iso');
    await page.waitForTimeout(650);
    assert.equal(await panel.isVisible(),false);assert.equal(await panel.textContent(),'');
    await page.close();
  }
  assert.deepEqual(errors,[]);assert.equal(mutations,0);assert.equal(await sha(vmx),before);assert(inspections>=4);
  console.log('PASS_ACTUAL_CHROME_SOURCE_STATUS_FIXTURE',JSON.stringify({locales:['en','ar'],viewports:[1280,640],independentOfBlockedPreview:true,staleResponseHidden:true,mutationRequests:mutations,sourceUnchanged:true,transport:'loopback fixture with real inspectNativeSource; not Product shell or native Windows UI'}));
}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});}
