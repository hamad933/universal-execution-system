import {request} from 'node:http';
import {bashReadlineProfile} from './bash-readline-profile.mjs';

const socketPath='\\\\.\\pipe\\dockerDesktopLinuxEngine';
const execPath=id=>'/exec/'+encodeURIComponent(id);
export const POSIX_PROMPT_INTEGRATION='CEP_POSIX_PROMPT_V1';

export function daemonRequest(path,method='GET',body=null,{upgrade=false}={}){
  return new Promise((resolve,reject)=>{
    const payload=body===null?null:Buffer.from(JSON.stringify(body));
    const headers=payload?{'content-type':'application/json','content-length':payload.length}:{};
    if(upgrade)Object.assign(headers,{Connection:'Upgrade',Upgrade:'tcp'});
    const req=request({socketPath,path,method,headers},res=>{
      const chunks=[];
      res.on('data',chunk=>chunks.push(chunk));
      res.on('error',reject);
      res.on('end',()=>{
        if(res.statusCode>=300||upgrade){reject(Error('DOCKER_ENGINE_HTTP_'+res.statusCode));return;}
        try{resolve(chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):null);}
        catch(error){reject(error);}
      });
    });
    req.on('upgrade',(res,socket,head)=>{
      if(res.statusCode!==101){socket.destroy();reject(Error('DOCKER_EXEC_UPGRADE_REFUSED'));return;}
      socket.pause();
      resolve({socket,head});
    });
    req.setTimeout(10000,()=>req.destroy(Error('DOCKER_ENGINE_TIMEOUT')));
    req.on('error',reject);
    req.end(payload);
  });
}

/** Windows talks to the exact local Linux daemon. The Docker process owns
 * the Unix PTY and supplies the raw terminal stream without a host console. */
export async function openDockerExecTransport(target,{cols=100,rows=24,modeKey=null}={}){
  const cmd=target.shell==='/bin/bash'&&modeKey
    ?['/bin/bash','--noprofile','--norc','-c','exec /bin/bash --noprofile --rcfile /dev/fd/3 -i 3<<<"$1"','cep-readline',bashReadlineProfile(modeKey)]
    :[target.shell,...(target.shell==='/bin/bash'?['--noprofile','--norc']:[]),'-i'];
  // These are emitted by the actual interactive shell when it displays PS1
  // and PS2. A continuation never enables CEP's idle-prompt editor.
  const posix=target.shell==='/bin/sh'&&/^[a-f0-9]{32}$/.test(modeKey||'');
  const osc=payload=>'\x1b]633;CEP;'+payload+'\x07';
  const prompt=target.shell==='/bin/bash'?'\\[\\e]633;CEP;prompt\\a\\]container$ ':posix
    ?osc('new-prompt;'+modeKey)+osc('prompt')+'container$ '+osc('input-origin;'+modeKey)
    :osc('prompt')+'container$ ';
  const created=await daemonRequest('/containers/'+target.containerId+'/exec','POST',{
    AttachStdin:true,AttachStdout:true,AttachStderr:true,Tty:true,
    Env:['TERM=xterm-256color','PS1='+prompt,...(posix?['PS2='+osc('continuation')+'> ']:[]),...(modeKey?['LC_ALL=C.UTF-8']:[])],Cmd:cmd,ConsoleSize:[rows,cols]
  });
  const execId=created?.Id;
  if(!/^[a-f0-9]{64}$/.test(execId||''))throw Error('DOCKER_EXEC_IDENTITY_INVALID');
  const {socket,head}=await daemonRequest(execPath(execId)+'/start','POST',{
    Detach:false,Tty:true,ConsoleSize:[rows,cols]
  },{upgrade:true});
  socket.setTimeout(0);
  let error=null,closed=false,closing=false;
  const output=new Set(),exits=new Set();
  socket.on('error',failure=>{error=failure;});
  socket.on('data',data=>{for(const listener of output)listener(data);});
  socket.once('close',async()=>{
    closed=true;
    let state;
    try{state=await daemonRequest(execPath(execId)+'/json');}catch(failure){error??=failure;}
    const message=error?.message||(state?.Running?'DOCKER_EXEC_ATTACH_LOST':null);
    for(const listener of exits)listener({exitCode:state?.ExitCode??null,error:message});
  });
  return {
    execId,pid:null,
    onData(listener){output.add(listener);return {dispose:()=>output.delete(listener)};},
    onExit(listener){exits.add(listener);return {dispose:()=>exits.delete(listener)};},
    start(){if(head.length)for(const listener of output)listener(head);socket.resume();},
    async write(data){
      if(closed||closing)throw Error('DOCKER_EXEC_INPUT_CLOSED');
      await new Promise((resolve,reject)=>socket.write(data,error=>error?reject(error):resolve()));
    },
    resize(cols,rows){return daemonRequest(execPath(execId)+'/resize?w='+cols+'&h='+rows,'POST');},
    kill(){
      if(closed||closing)return;
      closing=true;
      // Request cancellation and then EOF on this exec's terminal.
      socket.write(Buffer.from([3,4]),error=>{if(error)socket.destroy(error);});
    }
  };
}
