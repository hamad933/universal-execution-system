import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {spawn} from 'node:child_process';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
const cwd=fileURLToPath(new URL('./',import.meta.url));
const manifest=JSON.parse(readFileSync(new URL('./source-manifest.json',import.meta.url),'utf8'));
for(const f of manifest.files){const b=readFileSync(new URL('./'+f.path,import.meta.url));assert.equal(b.length,f.size,f.path);assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),f.blob,f.path);}
const caseName=process.argv[2];assert.ok(['view-paste-parity','exact-spatial-paste','outside-camera-structural-actions','cut-camera','cut-camera-notes','cut-camera-quick','outside-camera-regression','spatial-ack-recovery','spatial-history-durability','writer-b-context','reference-move','large-transfer','qualified-reference','preferences-ui','inert-hosts','dirty-notes-ui','formula-ui','formula-model','cut-camera-boundary-fallback','cut-camera-sticky-parity','semantic-camera','semantic-camera-notes','semantic-camera-quick','cell-placement','html-transfer','cell-edit-camera','cell-placement-quick'].includes(caseName));
const root=join(realpathSync(tmpdir()),'CEP_RELEASE_CI_'+randomBytes(12).toString('hex'));mkdirSync(root);
const databasePath=join(root,'cep.sqlite'),fixture=new DatabaseSync(databasePath);fixture.close();
const port=4174,uiPort=4173;process.env.CEP_SQLITE_PATH=databasePath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;process.env.CEP_STAGING_ROOT=join(root,'staging');process.env.CEP_LOCAL_RUNTIME_HOST='127.0.0.1';process.env.CEP_LOCAL_RUNTIME_PORT=String(port);process.env.CEP_OWNER_NATIVE_INPUT_PROOF='1';process.env.CEP_OWNER_RESIDUAL_CASE=caseName;
const id='ues-isolated-qualification-library',db=new CepSqlitePersistenceProvider({databasePath});
const boot=db.bootstrap({id,revision:'r1',title:'Isolated UES qualification start',blocks:[{id:'ues-initial-paragraph',type:'paragraph',html:'Actual official provider fixture for mounted residual proofs',dir:'auto'}]},{domainKind:'library',surface:'library',sourceKind:'library',provenance:{kind:'ISOLATED_UES_QUALIFICATION',domainKind:'library'}});
assert.equal(boot.ok,true,JSON.stringify(boot));db.close();
const waitExit=p=>p.exitCode!==null?Promise.resolve(p.exitCode):new Promise((resolve,reject)=>{p.once('exit',resolve);p.once('error',reject)});
let api,ui;
try{
 api=spawn(process.execPath,['stack/local-runtime/server.mjs'],{cwd,env:process.env,stdio:'inherit',windowsHide:true});
 ui=spawn(process.execPath,['tools/serve.mjs','--port',String(uiPort),'--host','127.0.0.1'],{cwd,env:process.env,stdio:'inherit',windowsHide:true});
 let ready=false;for(let i=0;i<120;i++){if(api.exitCode!==null||ui.exitCode!==null)throw Error('ACTUAL_RUNTIME_EXITED');try{const a=await fetch('http://127.0.0.1:'+port+'/v1/capabilities'),u=await fetch('http://127.0.0.1:'+uiPort+'/');if(a.ok&&(await a.json()).ok&&u.ok&&(await u.text()).includes('<html')){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}
 assert.ok(ready,'ACTUAL_API_UI_NOT_READY');
 const url='http://127.0.0.1:'+uiPort+'/?surface=library&persistencePort='+port+'&sourceDocumentId='+id;
 console.log('UES_MOUNTED_PROOF_SOURCE',JSON.stringify({source:manifest.commit,sourceFiles:manifest.files.length,caseName,fixture:'ACTUAL_PROVIDER_CREATED_ISOLATED_SQLITE',headed:true}));
 const mode=['reference-move','large-transfer','qualified-reference'].includes(caseName)?'owner-reference-move-ui':'owner-residual-ui';
 const test=spawn(process.execPath,[['preferences-ui','inert-hosts','dirty-notes-ui'].includes(caseName)?'scripts/ues-r03-cdp.mjs':'scripts/ues-event222-diagnostic-cdp.mjs',url,mode],{cwd,env:process.env,stdio:'inherit',windowsHide:true});
 const code=await waitExit(test);assert.equal(code,0,'Actual mounted residual proof '+caseName);
 console.log('PASS_UES_MOUNTED_RESIDUAL',JSON.stringify({source:manifest.commit,caseName,fixture:'ACTUAL_PROVIDER_CREATED_ISOLATED_SQLITE',mode:'ACTUAL_WINDOWS_HEADED_CHROME_CDP'}));
}finally{for(const child of [ui,api])if(child&&child.exitCode===null){child.kill();await waitExit(child)}rmSync(root,{recursive:true,force:true});}
