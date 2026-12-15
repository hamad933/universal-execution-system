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
// Publication and retirement each have one same-volume directory rename.
// Pending/released names are not authoritative locks. A crash there cannot
// strand the canonical lease without its record, and cleanup never follows
// the canonical name after ownership has been detached.
function cleanupOwnedLeaseDirectory(directory){
 try{unlinkSync(join(directory,'custodian.json'));}catch(error){if(error.code!=='ENOENT')return error;}
 try{rmdirSync(directory);}catch(error){if(error.code!=='ENOENT')return error;}
 return null;
}
function retireOwnedLease(directory,recordPath,token){
 let recorded;try{recorded=JSON.parse(readFileSync(recordPath,'utf8'));}catch{fail('ORIGINAL_DB_WRITER_LEASE_LOST');}
 if(recorded.token!==token)fail('ORIGINAL_DB_WRITER_LEASE_OWNERSHIP_CHANGED');
 const retired=directory+'.released-'+randomUUID();
 renameSync(directory,retired);
 return retired;
}
export function acquireOriginalDatabaseWriterLock(databasePath){
 const actual=resolve(databasePath),directory=actual+'.writer-lease',recordPath=join(directory,'custodian.json');
 let lease=held.get(actual);
 if(lease){
  let recorded;try{recorded=JSON.parse(readFileSync(recordPath,'utf8'));}catch{fail('ORIGINAL_DB_WRITER_LEASE_LOST');}
  if(recorded.token!==lease.token)fail('ORIGINAL_DB_WRITER_LEASE_LOST');lease.references++;
 }else{
  if(!existsSync(actual))fail('ORIGINAL_DB_MISSING__NO_NEW_DB');
  const guard=new DatabaseSync(actual);let transaction=false,published=false,pending=null,ownsPending=false;
  try{
   guard.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');transaction=true;
   if(existsSync(directory)){
    let prior;try{prior=JSON.parse(readFileSync(recordPath,'utf8'));}catch{fail('ORIGINAL_DB_WRITER_CUSTODY_UNVERIFIABLE');}
    if(prior.databasePath!==actual||typeof prior.token!=='string'||alive(prior.pid)&&sameCustodianProcess(prior,processStartedAt(prior.pid)))fail('ORIGINAL_DB_WRITER_CUSTODY_HELD__LIVE_OR_UNVERIFIABLE');
    // All new acquisitions hold this SQLite write lock: no check/rename contender race.
    renameSync(directory,directory+'.recovered-'+randomUUID());
   }
   lease={token:randomUUID(),references:1};
   pending=directory+'.pending-'+lease.token;
   const born=processStartedAt(process.pid);
   const record={pid:process.pid,token:lease.token,databasePath:actual,startedAt:new Date().toISOString(),...(Number.isFinite(born)?{processStartedAt:new Date(born).toISOString()}:{})};
   mkdirSync(pending);ownsPending=true;
   writeFileSync(join(pending,'custodian.json'),JSON.stringify(record),{flag:'wx',mode:0o600,flush:true});
   if(existsSync(directory))fail('ORIGINAL_DB_WRITER_CUSTODY_CHANGED_DURING_PUBLICATION');
   renameSync(pending,directory);published=true;ownsPending=false;
   guard.exec('COMMIT');transaction=false;
  }catch(error){
   // A failed acquisition may retire only the record it actually published.
   // Do not remove recovered predecessor or unknown directories.
   if(published){
    try{const retired=retireOwnedLease(directory,recordPath,lease.token);const cleanupError=cleanupOwnedLeaseDirectory(retired);if(cleanupError)error.leaseCleanupPending=retired;}
    catch(failure){error.leaseRetirementFailure=failure.code||failure.message;}
   }else if(ownsPending){const cleanupError=cleanupOwnedLeaseDirectory(pending);if(cleanupError)error.leaseCleanupPending=pending;}
   throw error;
  }finally{if(transaction)try{guard.exec('ROLLBACK');}catch{}guard.close();}
  held.set(actual,lease);
 }
 let released=false;
 return {mechanism:'atomic-directory-process-custody+sqlite-native-transactions',release(){
  if(released)return;
  if(lease.references>1){lease.references--;released=true;return;}
  // Keep the reference live and retryable until atomic retirement succeeds.
  const retired=retireOwnedLease(directory,recordPath,lease.token);
  lease.references=0;released=true;held.delete(actual);
  const cleanupError=cleanupOwnedLeaseDirectory(retired);
  return {released:true,...(cleanupError?{cleanupPending:retired,cleanupError:cleanupError.code||cleanupError.message}:{})};
 }};
}
