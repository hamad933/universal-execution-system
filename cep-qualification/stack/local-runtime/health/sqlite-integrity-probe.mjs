import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';

// Full validation reads the original database in a consistent read transaction.
// Keep the synchronous SQLite scan off the HTTP event loop; never acquire a writer lease.
if(!isMainThread){
  let db;
  try{
    db=new DatabaseSync(workerData.databasePath,{readOnly:true});db.exec('BEGIN');
    const integrity=db.prepare('PRAGMA integrity_check').all();
    const foreignKeys=db.prepare('PRAGMA foreign_key_check').all();
    db.exec('ROLLBACK');parentPort.postMessage({integrity,foreignKeys});
  }catch(error){parentPort.postMessage({error:String(error?.message||error)});}
  finally{db?.close();}
}

export function createOriginalSqliteIntegrityProbe(databasePath,{timeoutMs=60000}={}){
  let pending=null;
  return ()=>pending||(pending=new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{databasePath}});
    let settled=false;
    const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(result);};
    const timer=setTimeout(()=>{void worker.terminate();finish(Error('SQLITE_INTEGRITY_PROBE_TIMEOUT'));},timeoutMs);
    worker.once('message',result=>finish(result.error?Error(result.error):null,result));
    worker.once('error',error=>finish(error));
    worker.once('exit',code=>{if(!settled)finish(Error('SQLITE_INTEGRITY_PROBE_EXIT:'+code));});
  }).finally(()=>{pending=null;}));
}
