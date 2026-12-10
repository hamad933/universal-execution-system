import {openSync,closeSync,readFileSync,writeFileSync,fsyncSync,renameSync,unlinkSync,statSync} from 'node:fs';
import {dirname} from 'node:path';import {randomUUID} from 'node:crypto';
/** Commit coordination for existing file owners; busy writers never acknowledge an uncommitted operation. */
export function withFileLock(path,work){
  const lock=path+'.lock';let fd;
  for(let attempt=0;attempt<2;attempt++){
    try{fd=openSync(lock,'wx');writeFileSync(fd,JSON.stringify({pid:process.pid,token:randomUUID(),createdAt:Date.now()}));fsyncSync(fd);break;}
    catch(error){if(error.code!=='EEXIST')throw error;
      if(attempt>0)throw Object.assign(Error('STORE_BUSY'),{code:'STORE_BUSY',path});
      const recovery=lock+'.recovery';let guard;
      try{guard=openSync(recovery,'wx');const st=(awaitFileStat(lock));if(Date.now()-st.mtimeMs<30000)throw Error('LOCK_OWNER_SETTLING');
        const bytes=readFileSync(lock,'utf8');let holder=null;try{holder=JSON.parse(bytes)}catch{}
        if(holder?.pid&&Number.isSafeInteger(holder.pid)&&holder.pid>0){try{process.kill(holder.pid,0);throw Error('LOCK_OWNER_ALIVE')}catch(e){if(e.code!=='ESRCH')throw e;}}
        const same=awaitFileStat(lock);if(st.ino!==same.ino||st.mtimeMs!==same.mtimeMs||bytes!==readFileSync(lock,'utf8'))throw Error('LOCK_CHANGED');
        unlinkSync(lock);
      }catch(e){throw Object.assign(Error('STORE_BUSY'),{code:'STORE_BUSY',path,reason:e.code||e.message});}
      finally{if(guard!==undefined){closeSync(guard);try{unlinkSync(recovery)}catch{}}}
    }
  }
  if(fd===undefined)throw Object.assign(Error('STORE_BUSY'),{code:'STORE_BUSY',path});
  try{return work()}finally{closeSync(fd);unlinkSync(lock)}
}
function awaitFileStat(path){return statSync(path)}
export function atomicFile(path,bytes){const tmp=path+'.tmp-'+randomUUID();let fd;try{fd=openSync(tmp,'wx');writeFileSync(fd,bytes);fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(tmp,path);const dir=openSync(dirname(path),'r');try{fsyncSync(dir)}finally{closeSync(dir)}}catch(error){if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp)}catch{}throw error}}
export function durableAppend(path,bytes){const fd=openSync(path,'a');try{writeFileSync(fd,bytes);fsyncSync(fd)}finally{closeSync(fd)}}
