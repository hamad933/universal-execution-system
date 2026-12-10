'use strict';
// Bounded offline successor of the qualified convergence engine.
// Product bytes only; no network, database, Git mutation, or broad baseline restoration.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib'),cp=require('node:child_process');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const blob=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const output=x=>console.log(JSON.stringify(x));
const hashFile=p=>sha(fs.readFileSync(p));
const safeText=p=>/^(?:stack\/native-typescript\/[A-Za-z0-9_. /-]+\.(?:ts|css)|dist\/[A-Za-z0-9_. /-]+\.(?:js|css)|stack\/local-runtime\/(?:server\.mjs|persistence\/[A-Za-z0-9_. /-]+\.mjs))$/.test(p);
function noRedirect(p){
 const st=fs.lstatSync(p);
 if(st.isSymbolicLink()||path.relative(p,fs.realpathSync(p))!=='')throw Error('REPARSE_OR_REDIRECT '+p);
 return st;
}
function safeFile(root,rel){
 if(!/^[A-Za-z0-9_. /-]+$/.test(rel)||rel.split('/').some(s=>!s||s==='.'||s==='..'||s.startsWith('.')||s.endsWith('.')||s.endsWith(' ')||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s)))throw Error('INVALID_PATH '+rel);
 if(!/^(stack\/(?:native-typescript|local-runtime)\/|dist\/)/.test(rel)||!/\.(?:ts|js|mjs|json|css|html|sql)$/.test(rel))throw Error('OUTSIDE_DEPENDENCY_SCOPE '+rel);
 let p=root;for(const part of rel.split('/')){p=path.join(p,part);noRedirect(p);}
 if(!fs.statSync(p).isFile())throw Error('NOT_FILE '+rel);return p;
}
function stable(o){return Array.isArray(o)?o.map(stable):o&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;}
function run(root,p,{apply=false,log=output,faultAfter=0,afterCommit=null}={}){
 root=path.resolve(root);
 if(p.schema!=='CEP_BOUNDED_FINAL_REPAIR_V1'||p.repo!=='hamad933/CEP_PRIVATE_RELEASE'||p.branch!=='writer/codex-serial'||p.files.length!==118||p.guards.length!==312||p.root!==root)throw Error('PAYLOAD_SCOPE_OR_ROOT_MISMATCH');
 for(let x=root;;x=path.dirname(x)){noRedirect(x);if(path.dirname(x)===x)break;}
 const git=(...a)=>cp.execFileSync('git',['-c','core.fsmonitor=false','-C',root,...a],{encoding:'utf8',env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:'none'},windowsHide:true}).trim();
 if(path.relative(root,fs.realpathSync(git('rev-parse','--show-toplevel')))!=='')throw Error('WRONG_REPOSITORY_ROOT');
 const branch=git('branch','--show-current'),head=git('rev-parse','HEAD');if(branch!==p.branch)throw Error('UNEXPECTED_BRANCH '+branch);
 const errors=[],entries=[],checks=[],seen=new Set(),addSeen=s=>{const k=s.toLowerCase();if(seen.has(k))throw Error('DUPLICATE_PATH '+s);seen.add(k);};
 for(const f of p.files){
  if(!safeText(f.path))throw Error('INVALID_WRITE_TARGET '+f.path);addSeen(f.path);
  const after=Buffer.from(f.afterBase64,'base64');if(after.length!==f.afterBytes||sha(after)!==f.afterSha256||blob(after)!==f.afterBlob)throw Error('INVALID_TARGET_PAYLOAD '+f.path);
  try{const target=safeFile(root,f.path),before=fs.readFileSync(target),current=sha(before),status=current===f.afterSha256?'ALREADY_CONVERGED':f.beforeAllowed.includes(current)?'READY':'CONFLICT';entries.push({f,target,before,after,current,status});if(status==='CONFLICT')errors.push({path:f.path,reason:'UNRECONCILED_LOCAL_CHANGE',currentSha256:current});}
  catch(e){errors.push({path:f.path,reason:String(e.message||e)});}
 }
 for(const g of p.guards){addSeen(g.path);try{const file=safeFile(root,g.path),current=hashFile(file);if(!g.allowed.includes(current))throw Error('AFFECTED_DEPENDENCY_DIFFERS');checks.push({path:g.path,file,hash:current});}catch(e){errors.push({path:g.path,reason:String(e.message||e)});}}
 // Guard external runtime dependencies only if actually imported by changed modules.
 if(Object.keys(p.runtimeDependencies).length)try{
  const pkgPath=path.join(root,'package.json'),lockPath=path.join(root,'package-lock.json');noRedirect(pkgPath);noRedirect(lockPath);
  const pkgBytes=fs.readFileSync(pkgPath),lockBytes=fs.readFileSync(lockPath),pkg=JSON.parse(pkgBytes),lock=JSON.parse(lockBytes);
  for(const [name,v] of Object.entries(p.runtimeDependencies))if(pkg.dependencies?.[name]!==v||JSON.stringify(stable(lock.packages?.['node_modules/'+name]))!==JSON.stringify(stable(p.runtimeLockEntries[name])))throw Error('RUNTIME_DEPENDENCY_DIFFERS '+name);
  for(const [name,v] of Object.entries(p.runtimeLockEntries))if(JSON.stringify(stable(lock.packages?.['node_modules/'+name]))!==JSON.stringify(stable(v)))throw Error('RUNTIME_LOCK_ENTRY_DIFFERS '+name);
  checks.push({path:'package.json',file:pkgPath,hash:sha(pkgBytes)},{path:'package-lock.json',file:lockPath,hash:sha(lockBytes)});
 }catch(e){errors.push({path:'package.json / package-lock.json',reason:String(e.message||e)});}
 const ready=entries.filter(e=>e.status==='READY'),already=entries.filter(e=>e.status==='ALREADY_CONVERGED');
 const identity={id:p.id,root,branch,head,baselineMain:p.baselineMain,releaseMain:p.releaseMain,releaseLight:p.releaseLight};
 log({...identity,status:errors.length?'CONFLICT_NO_WRITES':apply?'APPLY_PREFLIGHT_PASS':'PLAN_PASS',plannedWrites:ready.length,alreadyConverged:already.length,dependencyCount:p.guards.length,dependencyParity:!errors.some(e=>!entries.some(x=>x.f.path===e.path)),writes:0,dbWrites:0,gitWrites:0,targets:entries.map(e=>({path:e.f.path,status:e.status})),conflicts:errors});
 if(errors.length)return 2;if(!apply)return 0;
 const committed=[],temps=new Set();
 const current=()=>git('rev-parse','HEAD')===head&&git('branch','--show-current')===branch;
 const checkDeps=()=>{for(const g of checks){if(g.path.startsWith('package'))noRedirect(g.file);else safeFile(root,g.path);if(hashFile(g.file)!==g.hash)throw Error('CONCURRENT_DEPENDENCY_CHANGE '+g.path);}};
 const stage=(target,b,mode)=>{const tmp=target+'.cep-final-repair-'+crypto.randomBytes(8).toString('hex')+'.tmp';temps.add(tmp);const fd=fs.openSync(tmp,'wx',mode);try{fs.writeFileSync(fd,b);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}if(hashFile(tmp)!==sha(b))throw Error('STAGED_CONTENT_MISMATCH '+target);return tmp;};
 try{
  for(const e of ready){safeFile(root,e.f.path);e.mode=fs.statSync(e.target).mode;e.temp=stage(e.target,e.after,e.mode);}
  if(!current())throw Error('GIT_BINDING_CHANGED');checkDeps();
  for(const e of entries)if(hashFile(safeFile(root,e.f.path))!==e.current)throw Error('CONCURRENT_CHANGE '+e.f.path);
  for(const e of ready){if(hashFile(safeFile(root,e.f.path))!==e.current||hashFile(e.temp)!==e.f.afterSha256)throw Error('CONCURRENT_OR_STAGE_CHANGE '+e.f.path);fs.renameSync(e.temp,e.target);temps.delete(e.temp);committed.push(e);afterCommit?.(e,committed.length);if(faultAfter===committed.length)throw Error('TEST_INJECTED_FAILURE');}
  for(const e of entries)if(hashFile(safeFile(root,e.f.path))!==e.f.afterSha256)throw Error('READBACK_MISMATCH '+e.f.path);
  checkDeps();if(!current())throw Error('GIT_BINDING_CHANGED');
  log({...identity,status:'APPLIED_CONVERGENCE_READBACK_PASS',changed:committed.length,alreadyConverged:already.length,dependencyParity:true,dbWrites:0,gitWrites:0,originalProductAcceptance:'NOT_RUN'});return 0;
 }catch(e){const rollbackErrors=[];for(const r of committed.reverse())try{if(hashFile(safeFile(root,r.f.path))!==r.f.afterSha256)throw Error('CONCURRENT_CHANGE_NOT_OVERWRITTEN');const tmp=stage(r.target,r.before,r.mode);if(hashFile(safeFile(root,r.f.path))!==r.f.afterSha256)throw Error('CONCURRENT_CHANGE_NOT_OVERWRITTEN');fs.renameSync(tmp,r.target);temps.delete(tmp);if(hashFile(safeFile(root,r.f.path))!==r.current)throw Error('ROLLBACK_READBACK_MISMATCH');}catch(err){rollbackErrors.push({path:r.f.path,error:String(err.message||err)});}log({...identity,status:rollbackErrors.length?'ROLLBACK_INCOMPLETE_STOP':'FAILED_ROLLED_BACK',error:String(e.message||e),rollbackErrors,dbWrites:0,gitWrites:0});return 3;}
 finally{for(const tmp of temps)try{fs.unlinkSync(tmp);}catch{}}
}
module.exports={run,sha,blob};
if(require.main===module)try{const [root,payloadFile,expected,mode]=process.argv.slice(2);if(!root||!payloadFile||!['--plan','--apply'].includes(mode))throw Error('USAGE');const packed=fs.readFileSync(payloadFile);if(sha(packed)!==expected)throw Error('PAYLOAD_SHA256_MISMATCH');process.exitCode=run(root,JSON.parse(zlib.gunzipSync(packed)),{apply:mode==='--apply'});}catch(e){output({status:'STOP',error:String(e.message||e),dbWrites:0,gitWrites:0});process.exitCode=1;}
