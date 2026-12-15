import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const manifest=JSON.parse(readFileSync('source-manifest.json','utf8'));
const mode=process.argv[2];
const report=(name,facts)=>console.log('PASS_EVENT243_'+name,JSON.stringify({source:manifest.commit,platform:process.platform,...facts}));
const leasePath=db=>db+'.writer-lease';
const record=path=>JSON.parse(readFileSync(join(path,'custodian.json'),'utf8'));
if(mode==='worker'){
 const [db,point,witness]=process.argv.slice(3);
 process.env.CEP_SQLITE_PATH=db;
 const hooks={
  'legacy-acquire':'mkdirSync(directory);lease=',
  'legacy-release':'unlinkSync(recordPath);rmdirSync(directory);',
  'stage-mkdir':'mkdirSync(pending);',
  'stage-record':'writeFileSync(join(pending,\'custodian.json\'),JSON.stringify(record),{flag:\'wx\',mode:0o600,flush:true});',
  'published':'renameSync(pending,directory);',
  'retired':'renameSync(directory,retired);',
 };
 if(point!=='contender'&&point!=='healthy'){
  const anchor=hooks[point];assert(anchor);
  registerHooks({load(url,context,nextLoad){
    const result=nextLoad(url,context);
    if(!url.endsWith('/original-db-writer-lock.mjs'))return result;
    const source=result.source.toString();
    // The only test seam is killing this real child after the actual selected
    // filesystem operation. No storage, lock, SQLite or process is mocked.
    const base=point==='legacy-acquire'?'mkdirSync(directory);':point==='legacy-release'?'unlinkSync(recordPath);':anchor;
    assert.equal(source.split(anchor).length,2,'exact crash seam');
    const kill='writeFileSync('+JSON.stringify(witness)+','+JSON.stringify(point)+',{flag:"wx",flush:true});process.kill(process.pid,"SIGKILL");';
    return {...result,source:source.replace(anchor,base+kill+anchor.slice(base.length))};
  }});
 }
 const {createSqliteConnectionAdapter}=await import('./stack/local-runtime/persistence/sqlite-connection-adapter.mjs');
 if(point==='contender'){
   try{const a=createSqliteConnectionAdapter({databasePath:db});a.close();console.log('CONTENDER_ACQUIRED');}
   catch(e){console.log('CONTENDER_REJECTED '+e.code);}
 }else{
   const a=createSqliteConnectionAdapter({databasePath:db});
   a.transaction(()=>a.prepare('INSERT INTO fixture_values(value) VALUES(?)').run(point));
   a.close();
 }
 process.exit(0);
}
assert(['baseline','candidate'].includes(mode));
const {createSqliteConnectionAdapter}=await import('./stack/local-runtime/persistence/sqlite-connection-adapter.mjs');
const root=realpathSync(mkdtempSync(join(tmpdir(),'CEP243_WRITER_CUSTODY_')));
function fixture(name){
 const dir=join(root,name);mkdirSync(dir);const db=join(dir,'cep.sqlite');
 const d=new DatabaseSync(db);d.exec('PRAGMA journal_mode=WAL;CREATE TABLE fixture_values(id INTEGER PRIMARY KEY,value TEXT NOT NULL);INSERT INTO fixture_values(value) VALUES(\'original\');');d.close();
 return db;
}
function values(db){const d=new DatabaseSync(db,{readOnly:true});try{return d.prepare('SELECT value FROM fixture_values ORDER BY id').all().map(x=>x.value)}finally{d.close()}}
function open(db){process.env.CEP_SQLITE_PATH=db;return createSqliteConnectionAdapter({databasePath:db});}
function dirs(db,suffix){return readdirSync(resolve(db,'..')).filter(x=>x.startsWith('cep.sqlite.writer-lease.'+suffix+'-')).map(x=>join(resolve(db,'..'),x));}
async function run(db,point,crash=false){
 const witness=join(resolve(db,'..'),randomUUID()+'.witness');
 const child=spawn(process.execPath,[resolve('ues-event243-writer-custody.mjs'),'worker',db,point,witness],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 let out='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>out=(out+b).slice(-12000));
 const watchdog=setTimeout(()=>child.kill('SIGKILL'),30000);let outcome;
 try{outcome=await once(child,'exit');}finally{clearTimeout(watchdog);}
 if(crash){assert(existsSync(witness),'crash seam not reached: '+out);assert.equal(readFileSync(witness,'utf8'),point);assert(outcome[0]!==0||outcome[1]);}
 else assert.equal(outcome[0],0,out);
 return {pid:child.pid,out};
}
function assertHealthy(db,expected){
 const a=open(db);try{
   assert.equal(a.identity().journalMode,'wal');
   assert.deepEqual(a.prepare('SELECT value FROM fixture_values ORDER BY id').all().map(x=>x.value),expected);
   a.transaction(()=>a.prepare('INSERT INTO fixture_values(value) VALUES(?)').run('recovered'));
   assert.deepEqual(a.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{a.close();}
 assert(!existsSync(leasePath(db)));
}
try{
 if(mode==='baseline'){
  for(const point of ['legacy-acquire','legacy-release']){
   const db=fixture(point);await run(db,point,true);
   assert(existsSync(leasePath(db)));assert.deepEqual(readdirSync(leasePath(db)),[]);
   assert.throws(()=>open(db),/ORIGINAL_DB_WRITER_CUSTODY_UNVERIFIABLE/);
   assert.deepEqual(values(db),point==='legacy-release'?['original',point]:['original']);
  }
  report('WRITER_BASELINE_FALSIFIER',{actualChildDeaths:true,actualEmptyCanonicalLeaseAfterAcquireAndRelease:true,officialAdapterBlocked:true,sqliteDataRetained:true});
 }else{
  for(const point of ['stage-mkdir','stage-record']){
   const db=fixture(point);await run(db,point,true);assert(!existsSync(leasePath(db)));
   const pending=dirs(db,'pending');assert.equal(pending.length,1);
   if(point==='stage-record')assert.equal(record(pending[0]).databasePath,db);else assert.deepEqual(readdirSync(pending[0]),[]);
   assertHealthy(db,['original']);assert.deepEqual(values(db),['original','recovered']);
   // The orphan is outside the authoritative name; its unknown contents are
   // never swept or used as another live lease.
   assert(existsSync(pending[0]));
  }
  const db=fixture('published');const crash=await run(db,'published',true);
  const old=record(leasePath(db));assert.equal(old.pid,crash.pid);assert.equal(old.databasePath,db);
  const a=open(db);try{assert.notEqual(record(leasePath(db)).token,old.token);assert.equal(dirs(db,'recovered').length,1);assert.deepEqual(record(dirs(db,'recovered')[0]),old);assert.deepEqual(a.prepare('SELECT value FROM fixture_values').all().map(x=>x.value),['original']);}finally{a.close();}
  assert(!existsSync(leasePath(db)));
  const releaseDb=fixture('retired');await run(releaseDb,'retired',true);
  assert(!existsSync(leasePath(releaseDb)));const retired=dirs(releaseDb,'released');assert.equal(retired.length,1);const prior=record(retired[0]);
  assertHealthy(releaseDb,['original','retired']);assert.deepEqual(record(retired[0]),prior);
  report('WRITER_ACTUAL_CRASH_BOUNDARIES',{stageMkdirCrashNonBlocking:true,stagedRecordCrashNonBlocking:true,publishedDeadLeaseRecovered:true,atomicRetirementCrashNonBlocking:true,actualSqliteReadWrite:true,oldEvidencePreserved:true});
  const cont=fixture('contention');const first=open(cont),second=open(cont);const token=record(leasePath(cont)).token;
  try{
   assert.match((await run(cont,'contender')).out,/CONTENDER_REJECTED ORIGINAL_DB_WRITER_CUSTODY_HELD__LIVE_OR_UNVERIFIABLE/);
   first.close();assert.equal(record(leasePath(cont)).token,token);
   assert.match((await run(cont,'contender')).out,/CONTENDER_REJECTED ORIGINAL_DB_WRITER_CUSTODY_HELD__LIVE_OR_UNVERIFIABLE/);
   second.transaction(()=>second.prepare('INSERT INTO fixture_values(value) VALUES(?)').run('retained-owner'));
  }finally{first.close();second.close();}
  assert(!existsSync(leasePath(cont)));assert.match((await run(cont,'contender')).out,/CONTENDER_ACQUIRED/);
  assert(!existsSync(leasePath(cont)));assert.deepEqual(dirs(cont,'pending'),[]);assert.deepEqual(dirs(cont,'released'),[]);
  assert.deepEqual(values(cont),['original','retained-owner']);
  const unknown=fixture('unknown');mkdirSync(leasePath(unknown));
  assert.throws(()=>open(unknown),/ORIGINAL_DB_WRITER_CUSTODY_UNVERIFIABLE/);assert.deepEqual(readdirSync(leasePath(unknown)),[]);
  report('WRITER_LIVE_CONTENTION_AND_UNKNOWN_CUSTODY',{sameProcessReferencesRetained:true,actualSecondProcessRejectedUntilFinalClose:true,actualNewOwnerAdmitted:true,noHealthyStagingLeak:true,unprovedLegacyEmptyLeaseUntouched:true,sqliteDataRetained:true});
 }
 console.log('PASS_EVENT243_WRITER_CUSTODY_ALL');
}finally{rmSync(root,{recursive:true,force:true,maxRetries:8,retryDelay:300});}
