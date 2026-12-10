import {DatabaseSync,backup} from 'node:sqlite';
import {admitOriginalDatabasePath,assertOriginalDatabaseSql} from './original-db-policy.mjs';
import {acquireOriginalDatabaseWriterLock} from './original-db-writer-lock.mjs';
import {existsSync} from 'node:fs';

const normalizeRun=value=>({changes:Number(value?.changes??0),lastInsertRowid:value?.lastInsertRowid==null?null:String(value.lastInsertRowid)});

export class SqliteConnectionAdapter{
  #db; #writerLock; #exitHandler;
  #statements=new Map();
  constructor(databasePath){
    // One original operational cep.sqlite. Immutable offline backups are allowed.
    const actual=admitOriginalDatabasePath(databasePath);this.#writerLock=acquireOriginalDatabaseWriterLock(actual);
    try{
      // Normal admission uses the original path/lease and SQLite's actual open.
      // Owner-authorized full diagnostics remain explicit maintenance only.
      this.driverId='node:sqlite';this.databasePath=actual;this.#db=new DatabaseSync(actual);this.#db.exec('PRAGMA busy_timeout=2000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
      // Only the still-owning process cleans up its own healthy connection.
      // A successor may recover only a valid, proven-dead lease under the SQLite write lock.
      this.#exitHandler=()=>{try{this.close()}catch(error){console.error('ORIGINAL_DB_EXIT_CLOSE_FAILED',error);process.exitCode=1;}};
      process.once('exit',this.#exitHandler);
    }
    catch(error){try{this.#db?.close()}finally{this.#db=null;this.#writerLock.release()}throw error;}}
  exec(sql){assertOriginalDatabaseSql(sql,{schema:true});this.#statements.clear();this.#db.exec(sql);}
  identity(){return {driverId:this.driverId,databasePath:this.databasePath,databases:this.#db.prepare('PRAGMA database_list').all(),journalMode:this.#db.prepare('PRAGMA journal_mode').get()?.journal_mode,processId:process.pid};}
  runtimeHealth(){
    const identity=this.identity();
    const live=this.#db.prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1').get();
    const foreignKeysEnabled=this.#db.prepare('PRAGMA foreign_keys').get()?.foreign_keys===1;
    const synchronous=this.#db.prepare('PRAGMA synchronous').get()?.synchronous;
    const connectionReady=Boolean(live&&identity.databases.some(row=>row.name==='main'&&row.file===this.databasePath));
    return {...identity,ok:connectionReady&&foreignKeysEnabled&&synchronous===2&&String(identity.journalMode).toLowerCase()==='wal',connectionReady,foreignKeysEnabled,synchronous,schemaVersion:live?.version??null,integrityStatus:'NOT_RUN',foreignKeyCheckStatus:'NOT_RUN',integrity:null,foreignKeys:null};
  }
  prepare(sql){
    let statement=this.#statements.get(sql);
    if(statement){this.#statements.delete(sql);this.#statements.set(sql,statement);}
    else{assertOriginalDatabaseSql(sql);statement=this.#db.prepare(sql);if(sql.length<=16384){this.#statements.set(sql,statement);if(this.#statements.size>256)this.#statements.delete(this.#statements.keys().next().value);}}
    // Do not retain a native statement with a huge bound text/BLOB merely
    // because its SQL is hot. SQLite's binding lifetime can outlive run().
    const releaseLargeBinding=params=>{if(params.some(value=>typeof value==='string'&&value.length>1048576||ArrayBuffer.isView(value)&&value.byteLength>1048576)){if(this.#statements.get(sql)===statement)this.#statements.delete(sql);}};
    return {run:(...params)=>{releaseLargeBinding(params);return normalizeRun(statement.run(...params));},get:(...params)=>{releaseLargeBinding(params);return statement.get(...params);},all:(...params)=>{releaseLargeBinding(params);return statement.all(...params);}};
  }
  transaction(work,timing=null){
    const start=timing?performance.now():0;
    const depth=this.transactionDepth||0,name=`cep_nested_${depth}`;
    this.#db.exec(depth?`SAVEPOINT ${name}`:'BEGIN IMMEDIATE');this.transactionDepth=depth+1;
    const acquired=timing?performance.now():0;
    if(timing)timing.acquireMs=acquired-start;
    try{
      const result=work();
      if(result&&typeof result.then==='function')throw Error('SQLITE_TRANSACTION_MUST_BE_SYNCHRONOUS');
      const beforeCommit=timing?performance.now():0;
      this.#db.exec(depth?`RELEASE ${name}`:'COMMIT');
      if(timing){timing.bodyMs=beforeCommit-acquired;timing.commitMs=performance.now()-beforeCommit;timing.nested=depth>0;}
      return result;
    }
    catch(error){try{this.#db.exec(depth?`ROLLBACK TO ${name}`:'ROLLBACK');if(depth)this.#db.exec(`RELEASE ${name}`)}catch{}throw error}
    finally{this.transactionDepth=depth}
  }
  async backupTo(targetPath){
    if(!this.#db)throw Error('ORIGINAL_DB_CONNECTION_CLOSED');
    if(this.transactionDepth)throw Error('BACKUP_REQUIRES_NO_ACTIVE_TRANSACTION');
    if(existsSync(targetPath))throw Error('BACKUP_DESTINATION_ALREADY_EXISTS');
    // Native SQLite online backup creates an OFFLINE custody image, never
    // a second active CEP Product provider/authority.
    return backup(this.#db,targetPath);
  }
  checkpoint(){
    if(!this.#db)throw Error('ORIGINAL_DB_CONNECTION_CLOSED');
    if(this.transactionDepth)throw Error('ORIGINAL_DB_WRITE_BARRIER_TRANSACTION_ACTIVE');
    const receipt=this.#db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get();
    if(receipt.busy!==0||receipt.log>receipt.checkpointed)throw Error('ORIGINAL_DB_WAL_CUSTODY_PENDING');
    return receipt;
  }
  close(){
    if(this.#exitHandler){process.removeListener('exit',this.#exitHandler);this.#exitHandler=null;}
    if(!this.#db){this.#writerLock?.release();return;}
    // sqlite3_close handles WAL cleanup. A failed close is surfaced to caller,
    // while the process guard is always released. Forensic-blocked DBs must
    // never enter this healthy connection lifecycle in the first place.
    try{this.#statements.clear();this.#db.close();this.#db=null;}
    finally{this.#writerLock?.release();}
  }

}

export const createSqliteConnectionAdapter=({databasePath})=>new SqliteConnectionAdapter(databasePath);
