import {mkdirSync,readFileSync,writeFileSync,unlinkSync,rmdirSync,renameSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {execFileSync} from 'node:child_process';
// SQLite serializes custody acquisition, including recovery of a proved dead PID.
// The persistent lease then excludes a second long-lived writer between transactions.
const held=new Map();
const fail=code=>{throw Object.assign(Error(code),{code});};
const alive=pid=>{if(!Number.isSafeInteger(pid)||pid<=0)return true;try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}};
export function sameCustodianProcess(record,startedAt){
 if(!Number.isFinite(startedAt))return true; // Unverifiable identity fails closed.
 const recorded=Date.parse(record.processStartedAt||record.startedAt);
 return !Number.isFinite(recorded)|| (record.processStartedAt?startedAt===recorded:startedAt<=recorded+1000);
}
function processStartedAt(pid){
 if(process.platform!=='win32')return NaN;
 try{return Number(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`[DateTimeOffset]::new((Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime.ToUniversalTime()).ToUnixTimeMilliseconds()`],{encoding:'utf8',timeout:5000,windowsHide:true}).trim());}catch{return NaN;}
}
export function acquireOriginalDatabaseWriterLock(databasePath){
 const actual=resolve(databasePath),directory=actual+'.writer-lease',recordPath=join(directory,'custodian.json');
 let lease=held.get(actual);
 if(lease){
  let recorded;try{recorded=JSON.parse(readFileSync(recordPath,'utf8'));}catch{fail('ORIGINAL_DB_WRITER_LEASE_LOST');}
  if(recorded.token!==lease.token)fail('ORIGINAL_DB_WRITER_LEASE_LOST');lease.references++;
 }else{
  if(!existsSync(actual))fail('ORIGINAL_DB_MISSING__NO_NEW_DB');
  const guard=new DatabaseSync(actual);let transaction=false;
  try{
   guard.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');transaction=true;
   if(existsSync(directory)){
    let prior;try{prior=JSON.parse(readFileSync(recordPath,'utf8'));}catch{fail('ORIGINAL_DB_WRITER_CUSTODY_UNVERIFIABLE');}
    if(prior.databasePath!==actual||typeof prior.token!=='string'||alive(prior.pid)&&sameCustodianProcess(prior,processStartedAt(prior.pid)))fail('ORIGINAL_DB_WRITER_CUSTODY_HELD__LIVE_OR_UNVERIFIABLE');
    // All new acquisitions hold this SQLite write lock: no check/rename contender race.
    renameSync(directory,directory+'.recovered-'+randomUUID());
   }
   mkdirSync(directory);lease={token:randomUUID(),references:1};
   const born=processStartedAt(process.pid);
   try{writeFileSync(recordPath,JSON.stringify({pid:process.pid,token:lease.token,databasePath:actual,startedAt:new Date().toISOString(),...(Number.isFinite(born)?{processStartedAt:new Date(born).toISOString()}:{})}),{flag:'wx',mode:0o600});}
   catch(error){try{rmdirSync(directory);}catch{}throw error;}
   guard.exec('COMMIT');transaction=false;
  }finally{if(transaction)try{guard.exec('ROLLBACK');}catch{}guard.close();}
  held.set(actual,lease);
 }
 let released=false;
 return {mechanism:'atomic-directory-process-custody+sqlite-native-transactions',release(){
  if(released)return;released=true;
  if(--lease.references>0)return;
  held.delete(actual);
  let record;try{record=JSON.parse(readFileSync(recordPath,'utf8'));}catch{fail('ORIGINAL_DB_WRITER_LEASE_LOST');}
  if(record.token!==lease.token)fail('ORIGINAL_DB_WRITER_LEASE_OWNERSHIP_CHANGED');
  unlinkSync(recordPath);rmdirSync(directory);
 }};
}
