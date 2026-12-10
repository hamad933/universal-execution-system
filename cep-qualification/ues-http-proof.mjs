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
const root=join(realpathSync(tmpdir()),'CEP_RELEASE_CI_'+randomBytes(12).toString('hex'));mkdirSync(root);
const databasePath=join(root,'cep.sqlite'),fixture=new DatabaseSync(databasePath);fixture.close();
const port=4174;process.env.CEP_SQLITE_PATH=databasePath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;process.env.CEP_STAGING_ROOT=join(root,'staging');process.env.CEP_LOCAL_RUNTIME_HOST='127.0.0.1';process.env.CEP_LOCAL_RUNTIME_PORT=String(port);
const db=new CepSqlitePersistenceProvider({databasePath});db.close();
let server;
const waitExit=p=>p.exitCode!==null?Promise.resolve(p.exitCode):new Promise((resolve,reject)=>{p.once('exit',resolve);p.once('error',reject)});
try{
 server=spawn(process.execPath,['stack/local-runtime/server.mjs'],{cwd,env:process.env,stdio:'inherit',windowsHide:true});let ready=false;
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('ACTUAL_SERVER_EXITED '+server.exitCode);try{const r=await fetch('http://127.0.0.1:'+port+'/v1/persistence/health');const j=await r.json();if(r.ok&&j.ok&&j.driverId==='node:sqlite'){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,200))}
 assert.ok(ready,'ACTUAL_SERVER_NOT_READY');
 console.log('PASS_UES_EXACT_HTTP_PROVIDER_READY',JSON.stringify({source:manifest.commit,sourceFiles:manifest.files.length,isolated:true}));
 const test=spawn(process.execPath,['--expose-gc','scripts/shared-save-performance-proof.mjs',String(port),databasePath],{cwd,env:process.env,stdio:'inherit',windowsHide:true});
 const code=await waitExit(test);assert.equal(code,0,'Actual shared save performance proof');
 console.log('PASS_UES_SHARED_SAVE_EXACT_SOURCE',JSON.stringify({source:manifest.commit,provider:'ACTUAL_HTTP_SQLITE',scope:'SHARED_CLIENT_AND_DURABLE_HISTORY_NOT_MOUNTED_UI'}));
}finally{if(server&&server.exitCode===null){server.kill();await waitExit(server)}rmSync(root,{recursive:true,force:true});}
