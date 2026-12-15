import {readFile} from 'node:fs/promises';
import {launchLocalDockerTap,retireLocalDockerTap} from '../terminal/docker-terminal-target.mjs';

const magic=Buffer.from('CEPTAP1\n');

export async function retireDockerFabric(target,profile,instance,address,ownership) {
  const script=await readFile(new URL('./docker-tap-relay.py',import.meta.url),'utf8');
  return retireLocalDockerTap({target,imageId:profile.relayImageId,name:'cep-tap-'+instance.id,script,address,...ownership});
}

export async function openDockerFabric(target,profile,instance,address,ownership) {
  const script=await readFile(new URL('./docker-tap-relay.py',import.meta.url),'utf8');
  const {child,stop,verify}=await launchLocalDockerTap({target,imageId:profile.relayImageId,name:'cep-tap-'+instance.id,script,address,...ownership});
  let stopping;
  const relay={
    closed:false,onFrame:null,
    stop(){
      relay.closed=true;
      if(!stopping){
        child.stdin.end();
        stopping=Promise.resolve().then(stop).catch(error=>{stopping=null;throw error;});
      }
      return stopping;
    },
    send(frame,done){
      if(relay.closed||child.stdin.writableLength>256*1024)return done(Error('APPLIANCE_DOCKER_TAP_UNAVAILABLE'));
      const prefix=Buffer.alloc(2);
      prefix.writeUInt16BE(frame.length);
      child.stdin.write(Buffer.concat([prefix,frame]),done);
    },
  };
  let pending=Buffer.alloc(0),started=false,stderr='';
  child.stdin.on('error',()=>{relay.closed=true;});
  child.stderr.on('data',data=>{stderr=(stderr+data.toString()).slice(-2048);});
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('APPLIANCE_DOCKER_TAP_START_TIMEOUT:'+stderr)),15000);
      child.once('error',error=>{relay.closed=true;clearTimeout(timer);reject(error);});
      child.once('close',code=>{relay.closed=true;clearTimeout(timer);reject(Error('APPLIANCE_DOCKER_TAP_EXIT:'+code+':'+stderr));});
      child.stdout.on('data',data=>{
        if(relay.closed)return;
        pending=Buffer.concat([pending,data]);
        if(!started){
          if(pending.length<magic.length)return;
          if(!pending.subarray(0,magic.length).equals(magic)){
            relay.closed=true;clearTimeout(timer);reject(Error('APPLIANCE_DOCKER_TAP_HANDSHAKE_INVALID'));return;
          }
          started=true;clearTimeout(timer);pending=pending.subarray(magic.length);resolve();
        }
        while(pending.length>=2){
          const size=pending.readUInt16BE(0);
          if(size<14||size>9216){relay.closed=true;child.stdin.end();return;}
          if(pending.length<size+2)return;
          relay.onFrame?.(pending.subarray(2,size+2));
          pending=pending.subarray(size+2);
        }
      });
    });
    relay.receipt=await verify();
    if(relay.closed)throw Error('APPLIANCE_DOCKER_TAP_CLOSED_BEFORE_ATTACH');
    return relay;
  }catch(error){
    await relay.stop().catch(()=>{error.uncertain=true;});
    throw error;
  }
}
