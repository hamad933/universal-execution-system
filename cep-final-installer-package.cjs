'use strict';
// Exact original-compatible cumulative offline installer; Windows qualification only.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const enginePath=path.resolve('cep-installer-engine.cjs'),raw=fs.readFileSync(enginePath),{run,sha,blob}=require(enginePath);
const base='6f0377aaac76782b4d59cf8ae8fe463db0c6493b',main='3bd852b21b8bf82c6c402b9b043fd64d7b33e40b',light='a3eb371431245152e2c69189605a3fa38ca6d4f4',mainTree='3c3979a87df14dbee7fbfd0f1a1360e3127875ce';
const root=path.resolve('D:\\projects\\Enterprise-Projects\\CEP-Codex-Serial\\repo'),parent=path.dirname(root),branch='writer/codex-serial';
const source=path.resolve('cep-qualification'),baseline=path.resolve('cep-installer-base');
const manifest=JSON.parse(fs.readFileSync('cep-final-light-manifest.json','utf8'));
const src=JSON.parse(fs.readFileSync(path.join(source,'source-manifest.json'),'utf8'));
const delta=JSON.parse(fs.readFileSync(path.join(baseline,'delta-manifest.json'),'utf8'));
assert.equal(process.env.GITHUB_REPOSITORY,'hamad933/universal-execution-system');assert.equal(process.platform,'win32');
assert.equal(src.commit,main);assert.equal(src.tree,mainTree);assert.equal(manifest.source_main,main);assert.equal(manifest.source_tree,mainTree);assert.equal(manifest.qualification,'WINDOWS_LIGHT_SETUP_PROVIDER_HTTP_PASS');
assert.equal(delta.baselineMain,base);assert.equal(delta.targetMain,main);assert.equal(delta.targetTree,mainTree);assert.equal(delta.files.length,118);
const sourceMap=new Map(src.files.map(f=>[f.path,f]));assert.equal(sourceMap.size,837);
for(const f of src.files){const b=fs.readFileSync(path.join(source,f.path));assert.equal(b.length,f.size,f.path);assert.equal(blob(b),f.blob,f.path);}
const read=(rev,p)=>fs.readFileSync(path.join(rev===base&&delta.files.some(f=>f.path===p)?baseline:source,p));
const changed=new Set(delta.files.map(x=>x.path));assert.equal(changed.size,118);
for(const p of changed)if(p.startsWith('stack/native-typescript/')){const q=p.replace('stack/native-typescript/','dist/').replace(/\.ts$/,'.js');if(!changed.has(q)){assert.equal(p,'stack/native-typescript/foundation/structured/content-pane.ts');assert.equal(sourceMap.get(q).blob,'df3f92491ea01bb2ad332180c36d2f86ab79f2d6');console.log('PASS_TYPE_ONLY_SOURCE_CHANGE_UNCHANGED_EMISSION '+q);}}
const variants=b=>{const s=b.toString('utf8');assert(Buffer.from(s).equals(b),'Non-UTF8 text');const lf=s.replace(/\r\n/g,'\n');return [...new Set([sha(b),sha(Buffer.from(lf)),sha(Buffer.from(lf.replace(/\n/g,'\r\n')))])];};
const beforeData=new Map(),afterData=new Map(),files=[],deps=new Set(),records=new Map();
const exact=p=>p.endsWith('.sql'),omitted=p=>p==='stack/local-runtime/backup/backup-restore-capability.mjs';
for(const f of delta.files){
 const p=f.path,before=read(base,p),after=read(main,p);beforeData.set(p,before);afterData.set(p,after);
 assert.match(p,/^(?:stack\/native-typescript\/.*\.(?:ts|css)|dist\/.*\.(?:js|css)|stack\/local-runtime\/(?:server\.mjs|persistence\/.*\.mjs))$/);
 assert(!before.equals(after));assert.equal(blob(before),f.beforeBlob,p);assert.equal(blob(after),f.afterBlob,p);assert.equal(after.length,f.afterBytes,p);assert.equal(sourceMap.get(p).blob,f.afterBlob,p);
 records.set(p,f.beforeBlob);
 files.push({path:p,beforeAllowed:[...new Set([...variants(before),...variants(after)])],beforeBlob:f.beforeBlob,afterBlob:f.afterBlob,afterSha256:sha(after),afterBytes:after.length,afterBase64:after.toString('base64')});
 for(const b of [before,after]){
  const text=b.toString('utf8');
  for(const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\bnew\s+URL\(\s*)['"]((?:\.{1,2}\/)[^'"\r\n]+)['"]/g)){
   const rel=path.posix.normalize(path.posix.join(path.posix.dirname(p),m[1]));
   const cand=p.endsWith('.ts')?[rel.replaceAll('.js','.ts'),rel]:[rel];
   const dest=cand.find(q=>sourceMap.has(q));
   if(dest&&/\.(?:ts|js|mjs|json|css|html|sql)$/.test(dest))deps.add(dest);
   else if(!dest&&/\.(?:ts|js|mjs|json|css|html|sql)$/.test(rel))throw Error('UNRESOLVED_DIRECT_DEPENDENCY '+p+' '+rel);
  }
 }
}
for(const p of changed)deps.delete(p);
const depPaths=[...deps].sort();assert.equal(depPaths.length,312);assert.equal(sha(depPaths.join('\n')),'c4931f98543d43b737f277c973d8b7e5fbda7bdcfca7021ca11b854378e5a9eb');
assert(deps.has('dist/foundation/structured/content-pane.js'),'Unchanged generated companion must remain guarded');
const guards=depPaths.map(p=>{const b=read(main,p),id=blob(b);assert.equal(id,sourceMap.get(p).blob,p);records.set(p,id);beforeData.set(p,b);return {path:p,blob:id,allowed:exact(p)?[sha(b)]:variants(b)};});
// Exact digest was independently reconstructed from the Owner-consumed 784-path guard manifest, including capture omission and exact SQL semantics.
const fingerprint=[...records.keys()].sort().map(p=>[p,records.get(p),String(exact(p)),String(omitted(p))].join('\t')).join('\n');
assert.equal(records.size,430);assert.equal(sha(fingerprint),'7d4d275b172aee90736bcf17bf74c5972eb117d32be8e718d27bede26413456b','Consumed base guard mismatch');
const pkg=JSON.parse(read(main,'package.json')),lock=JSON.parse(read(main,'package-lock.json')),runtimeDependencies={'@xterm/xterm':'6.0.0',marked:'18.4.0','node-pty':'1.1.0',prismjs:'1.30.0'},runtimeLockEntries={};
for(const [name,v] of Object.entries(runtimeDependencies))assert.equal(pkg.dependencies[name],v);
for(const name of [...Object.keys(runtimeDependencies),'node-addon-api']){runtimeLockEntries[name]=lock.packages['node_modules/'+name];assert(runtimeLockEntries[name]);}
const p={schema:'CEP_BOUNDED_FINAL_REPAIR_V1',id:'CEP_LOCAL_FINAL_REPAIR_'+main.slice(0,8),repo:'hamad933/CEP_PRIVATE_RELEASE',root,branch,baselineMain:base,releaseMain:main,releaseLight:light,mainTree,files,guards,runtimeDependencies,runtimeLockEntries};
console.log(JSON.stringify({status:'EXACT_CUMULATIVE_SOURCE_AND_CONSUMED_GUARDS_VERIFIED',sourceFiles:src.files.length,targets:files.length,dependencies:guards.length,base,main,light}));
const packed=zlib.gzipSync(Buffer.from(JSON.stringify(p))),name=p.id+'.ps1',outDir=path.resolve('cep-final-delivery'),wrapper=path.join(outDir,name);
const ps=[
 '[CmdletBinding()]','param([switch]$Apply)',"$ErrorActionPreference = 'Stop'",
 "$Repo = '"+root.replaceAll("'","''")+"'",
 'if (!(Test-Path -LiteralPath $Repo -PathType Container)) { throw "Original repository not found: $Repo" }',
 '$Node = (Get-Command node.exe -ErrorAction Stop).Source',
 "$Temp = Join-Path ([IO.Path]::GetTempPath()) ('CEP-final-repair-' + [Guid]::NewGuid().ToString('N'))",
 "$Node64 = @'",raw.toString('base64'),"'@","$Payload64 = @'",packed.toString('base64'),"'@",
 "$ExpectedPayload = '"+sha(packed)+"'","$ExpectedRunner = '"+sha(raw)+"'",
 'try {','    New-Item -ItemType Directory -Path $Temp -ErrorAction Stop | Out-Null',
 "    $Runner = Join-Path $Temp 'apply.cjs'","    $Payload = Join-Path $Temp 'payload.json.gz'",
 '    [IO.File]::WriteAllBytes($Runner, [Convert]::FromBase64String($Node64))',
 '    [IO.File]::WriteAllBytes($Payload, [Convert]::FromBase64String($Payload64))',
 '    $Hasher = [System.Security.Cryptography.SHA256]::Create()',
 "    try { $ActualRunner = [BitConverter]::ToString($Hasher.ComputeHash([IO.File]::ReadAllBytes($Runner))).Replace('-', '').ToLowerInvariant(); $ActualPayload = [BitConverter]::ToString($Hasher.ComputeHash([IO.File]::ReadAllBytes($Payload))).Replace('-', '').ToLowerInvariant() }",
 '    finally { $Hasher.Dispose() }',
 "    if ($ActualRunner -ne $ExpectedRunner -or $ActualPayload -ne $ExpectedPayload) { throw 'Embedded engine or payload SHA256 mismatch.' }",
 "    $Mode = if ($Apply) { '--apply' } else { '--plan' }",
 '    & $Node $Runner $Repo $Payload $ExpectedPayload $Mode',
 '    if ($LASTEXITCODE -ne 0) { throw "CEP update stopped: exit $LASTEXITCODE. Read the JSON receipt; do not force replacement." }',
 '} finally {','    if (Test-Path -LiteralPath $Temp) { Remove-Item -LiteralPath $Temp -Recurse -Force }','}'
].join('\r\n');
assert(!fs.existsSync(parent),'Isolated Windows target path unexpectedly exists');fs.mkdirSync(root,{recursive:true});
const write=(f,b)=>{const x=path.join(root,f);fs.mkdirSync(path.dirname(x),{recursive:true});fs.writeFileSync(x,b);};
const fixtureGit=(...a)=>cp.execFileSync('git',['-C',root,...a],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
const dbDir=path.join(parent,'data','operational'),dbs=['cep.sqlite','cep.sqlite-wal','cep.sqlite-shm'].map(f=>path.join(dbDir,f));
const fixed=['package.json','package-lock.json','local-development/keep.txt','local-development/dirty.txt'];
const snapshot=()=>Object.fromEntries([...beforeData.keys(),...fixed].map(f=>[f,sha(fs.readFileSync(path.join(root,f)))]));
const gitState=()=>({head:fixtureGit('rev-parse','HEAD'),branch:fixtureGit('branch','--show-current'),index:sha(fs.readFileSync(path.join(root,'.git','index'))),refs:fixtureGit('show-ref'),dirty:fs.readFileSync(path.join(root,'local-development/dirty.txt'),'utf8')});
const dbState=()=>dbs.map(f=>sha(fs.readFileSync(f)));
const reset=()=>{for(const [f,b] of beforeData)write(f,b);};
const verify=()=>{for(const f of files)assert.equal(sha(fs.readFileSync(path.join(root,f.path))),f.afterSha256,f.path);for(const g of guards)assert(g.allowed.includes(sha(fs.readFileSync(path.join(root,g.path)))),g.path);};
const shell=(apply=false)=>cp.spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',wrapper,...(apply?['-Apply']:[])],{encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});
const passed=(label)=>console.log('PASS '+label);
try{
 reset();write('package.json',read(base,'package.json'));write('package-lock.json',read(base,'package-lock.json'));write('local-development/keep.txt',Buffer.from('unrelated local-only development'));write('local-development/dirty.txt',Buffer.from('initial'));
 fs.mkdirSync(dbDir,{recursive:true});fs.copyFileSync('cep-light-prior/cep.sqlite',dbs[0]);for(const f of dbs.slice(1))fs.writeFileSync(f,Buffer.from('ISOLATED SIDECAR WITNESS '+path.basename(f)));
 fixtureGit('init','-b',branch);fixtureGit('add','-A');fixtureGit('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','Exact baseline scoped fixture, not original repo');
 write('local-development/keep.txt',Buffer.from('legitimate newer local commit'));fixtureGit('add','local-development/keep.txt');fixtureGit('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','Unrelated local development newer HEAD');write('local-development/dirty.txt',Buffer.from('preserve uncommitted development'));
 const originalGit=gitState(),originalDB=dbState(),originalFixed=fixed.map(f=>sha(fs.readFileSync(path.join(root,f))));
 fs.mkdirSync(outDir,{recursive:true});fs.writeFileSync(wrapper,ps,'ascii');
 const emitted=fs.readFileSync(wrapper,'ascii'),embeddedEngine=Buffer.from(emitted.match(/\$Node64 = @'\r?\n([^\r\n]+)\r?\n'@/)[1],'base64'),embeddedPayload=Buffer.from(emitted.match(/\$Payload64 = @'\r?\n([^\r\n]+)\r?\n'@/)[1],'base64');
 assert(embeddedEngine.equals(raw));assert(embeddedPayload.equals(packed));assert.equal(sha(embeddedPayload),sha(packed));assert.equal(sha(embeddedEngine),sha(raw));
 let before=snapshot(),r=shell();assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.match(r.stdout,/"status":"PLAN_PASS"/);assert.deepEqual(snapshot(),before);passed('PLAN_NO_WRITES');
 r=shell(true);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.match(r.stdout,/"status":"APPLIED_CONVERGENCE_READBACK_PASS"/);verify();passed('APPLY_SUCCESS_READBACK');
 before=snapshot();r=shell(true);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.match(r.stdout,/"changed":0/);assert.deepEqual(snapshot(),before);passed('ALREADY_CONVERGED_IDEMPOTENCE');
 reset();write(files[0].path,Buffer.from('actual newer conflicting edit'));before=snapshot();r=shell(true);assert.notEqual(r.status,0);assert.match(r.stdout,/"status":"CONFLICT_NO_WRITES"/);assert.deepEqual(snapshot(),before);passed('NEWER_LOCAL_CONFLICT_NO_WRITES');
 reset();write(guards[0].path,Buffer.from('changed affected dependency'));before=snapshot();r=shell(true);assert.notEqual(r.status,0);assert.match(r.stdout,/"status":"CONFLICT_NO_WRITES"/);assert.deepEqual(snapshot(),before);passed('DEPENDENCY_CONFLICT_NO_WRITES');
 reset();for(const f of files.slice(0,19))write(f.path,afterData.get(f.path));const eol=files[19].path,b=beforeData.get(eol).toString('utf8');write(eol,Buffer.from(b.includes('\r\n')?b.replace(/\r\n/g,'\n'):b.replace(/\n/g,'\r\n')));before=snapshot();r=shell();assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.match(r.stdout,/"alreadyConverged":19/);assert.deepEqual(snapshot(),before);r=shell(true);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);verify();passed('PARTIAL_RESUME_AND_EOL_BEFORE');
 reset();before=snapshot();const exactPayload=JSON.parse(zlib.gunzipSync(embeddedPayload));const tempEngine=path.join(process.env.RUNNER_TEMP,'cep-embedded-final-engine-'+process.pid+'.cjs');fs.writeFileSync(tempEngine,embeddedEngine);try{const exactRun=require(tempEngine).run;let last;assert.equal(exactRun(root,exactPayload,{apply:true,faultAfter:7,log:x=>last=x}),3);assert.equal(last.status,'FAILED_ROLLED_BACK');assert.deepEqual(snapshot(),before);passed('FAILURE_ROLLBACK');reset();before=snapshot();const unexpected=Buffer.from('concurrent local edit during rollback');assert.equal(exactRun(root,exactPayload,{apply:true,faultAfter:3,afterCommit:(e,n)=>{if(n===3)fs.writeFileSync(path.join(root,files[0].path),unexpected);},log:x=>last=x}),3);assert.equal(last.status,'ROLLBACK_INCOMPLETE_STOP');assert.equal(sha(fs.readFileSync(path.join(root,files[0].path))),sha(unexpected));const expected={...before,[files[0].path]:sha(unexpected)};assert.deepEqual(snapshot(),expected);passed('ROLLBACK_PRESERVES_CONCURRENT_EDIT');}finally{fs.rmSync(tempEngine,{force:true});}
 reset();before=snapshot();fixtureGit('branch','-m','wrong-branch');try{r=shell(true);assert.notEqual(r.status,0);assert.match(r.stdout,/UNEXPECTED_BRANCH/);assert.deepEqual(snapshot(),before);}finally{fixtureGit('branch','-m',branch);}passed('WRONG_BRANCH_STOP_NO_WRITES');
 reset();before=snapshot();const badWrapper=path.join(outDir,'tampered.ps1');fs.writeFileSync(badWrapper,emitted.replace("$ExpectedPayload = '"+sha(packed)+"'","$ExpectedPayload = '"+'0'.repeat(64)+"'"),'ascii');try{r=cp.spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',badWrapper,'-Apply'],{encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});assert.notEqual(r.status,0);assert.match(r.stderr,/Embedded engine or payload SHA256 mismatch/);assert.deepEqual(snapshot(),before);}finally{fs.rmSync(badWrapper,{force:true});}passed('INVALID_PAYLOAD_STOP_NO_WRITES');
 reset();const sql=guards.find(g=>g.path.endsWith('.sql'));assert(sql);const sqlBytes=beforeData.get(sql.path);write(sql.path,Buffer.concat([sqlBytes,Buffer.from('\n')]));before=snapshot();r=shell(true);assert.notEqual(r.status,0);assert.match(r.stdout,/"status":"CONFLICT_NO_WRITES"/);assert.deepEqual(snapshot(),before);passed('EXACT_MIGRATION_DEPENDENCY_FENCE');
 reset();const target=files.find(f=>variants(afterData.get(f.path)).length>1);assert(target);const finalText=afterData.get(target.path).toString('utf8');write(target.path,Buffer.from(finalText.includes('\r\n')?finalText.replace(/\r\n/g,'\n'):finalText.replace(/\n/g,'\r\n')));r=shell(true);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);verify();passed('FINAL_EOL_EQUIVALENCE_CANONICALIZED');
 assert.deepEqual(gitState(),originalGit);assert.deepEqual(dbState(),originalDB);assert.deepEqual(fixed.map(f=>sha(fs.readFileSync(path.join(root,f)))),originalFixed);passed('PRESERVE_ORIGINAL_DB_ISOLATED_WITNESS');passed('PRESERVE_GIT_STATE_AND_UNRELATED_DIRTY_WORK');

 console.log(JSON.stringify({status:'FINAL_INSTALLER_WINDOWS_QUALIFIED',file:name,bytes:fs.statSync(wrapper).size,sha256:sha(fs.readFileSync(wrapper)),engineSha256:sha(raw),payloadSha256:sha(packed),base,main,light,mainTree:p.mainTree,productPaths:files.length,dependencyGuards:guards.length,additions:0,deletions:0,fixture:'ISOLATED_WINDOWS_EXACT_BASELINE_AND_FINAL_PRODUCT_BYTES',originalProductAcceptance:'NOT_RUN'}));
}catch(e){fs.rmSync(outDir,{recursive:true,force:true});throw e;}
finally{fs.rmSync(parent,{recursive:true,force:true});}
