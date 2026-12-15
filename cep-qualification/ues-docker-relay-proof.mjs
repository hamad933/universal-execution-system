import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {dockerTapReceipt} from './stack/local-runtime/terminal/docker-terminal-target.mjs';
const script=readFileSync('./stack/local-runtime/appliances/docker-tap-relay.py','utf8');
const epoch=randomUUID(),name='cep-tap-'+randomUUID(),ownerName='cep-test-'+randomUUID();
const token='a'.repeat(64),newToken='b'.repeat(64),address='192.0.2.10/24',fixtureId='c'.repeat(64),fixtureOwner='d'.repeat(64),fixtureImage='sha256:'+'e'.repeat(64);
const labels=(owner,token)=>({'com.cep.appliance.tap':owner,'com.cep.appliance.tap-epoch':epoch,'com.cep.appliance.tap-token':token});
const fixture={Id:fixtureId,Name:'/'+name,Image:fixtureImage,Config:{Labels:labels(fixtureOwner,token),Entrypoint:['python3'],Cmd:['-u','-c',script,address]},HostConfig:{AutoRemove:true,NetworkMode:'container:'+fixtureOwner},State:{Running:true}};
const policy={target:{daemonId:'fixture',containerId:fixtureOwner},imageId:fixtureImage,name,script,address,epoch,tokens:[token],expectedId:fixtureId};
assert.equal(dockerTapReceipt(fixture,policy).id,fixtureId);
for(const change of [
 r=>r.Id=fixtureOwner,r=>r.Id='f'.repeat(64),r=>r.Name='/wrong',r=>r.Image='wrong',
 r=>r.Config.Labels['com.cep.appliance.tap']='wrong',r=>r.Config.Labels['com.cep.appliance.tap-epoch']=randomUUID(),
 r=>r.Config.Labels['com.cep.appliance.tap-token']=newToken,r=>r.HostConfig.AutoRemove=false,
 r=>r.HostConfig.NetworkMode='bridge',r=>r.Config.Entrypoint=['sh'],r=>r.Config.Cmd[3]='192.0.2.20/24'
]){const bad=structuredClone(fixture);change(bad);assert.throws(()=>dockerTapReceipt(bad,policy),/CONTAINER_TAP_OWNERSHIP_CHANGED/)}
console.log('PASS_RELAY_IDENTITY_POSITIVE_NEGATIVE_FIXTURES',11);
if(process.argv.includes('--model'))process.exit(0);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const docker=(args)=>execFileSync('docker',args,{encoding:'utf8',timeout:30000}).trim();
const inspect=id=>JSON.parse(docker(['inspect',id]))[0];
const daemonId=docker(['info','--format','{{.ID}}']);
const imageId=docker(['image','inspect','python:3.12-alpine','--format','{{.Id}}']);
let ownerId,relayId,child;
const children=[];
async function until(fn,message,ms=15000){let last;const end=Date.now()+ms;while(Date.now()<end){try{const x=fn();if(x)return x}catch(e){last=e}await sleep(100)}throw Error(message+':'+String(last||''))}
async function openRelay(currentToken){
  child=spawn('docker',['run','--pull=never','--rm','-i','--name',name,'--network','container:'+ownerId,'--user','0:0','--read-only','--cap-drop','ALL','--cap-add','NET_ADMIN','--device','/dev/net/tun:/dev/net/tun:rwm','--security-opt','no-new-privileges',...Object.entries(labels(ownerId,currentToken)).flatMap(([k,v])=>['--label',k+'='+v]),'--entrypoint','python3',imageId,'-u','-c',script,address],{stdio:['pipe','pipe','pipe']});
  children.push(child);let pending=Buffer.alloc(0),stderr='';
  child.stdout.on('data',b=>{pending=Buffer.concat([pending,b])});
  child.stderr.on('data',b=>stderr+=b);
  await until(()=>{if(child.exitCode!==null)throw Error('RELAY_EXIT '+stderr);return pending.length>=8},'RELAY_MAGIC_TIMEOUT');
  assert.equal(pending.subarray(0,8).toString(),'CEPTAP1\n');pending=pending.subarray(8);
  const observed=inspect(name);
  const receipt=dockerTapReceipt(observed,{target:{daemonId,containerId:ownerId},imageId,name,script,address,epoch,tokens:[currentToken]});
  assert(observed.State.Running);relayId=receipt.id;
  const payload=Buffer.from('CEP_REATTACH_'+currentToken);
  const frame=Buffer.concat([Buffer.from('ffffffffffff02000000000188b5','hex'),payload]);
  // Read the injected frame on the original container's actual network interface.
  const rx=spawn('docker',['exec',ownerId,'python3','-u','-c',"import socket; s=socket.socket(socket.AF_PACKET,socket.SOCK_RAW,socket.htons(3)); s.bind(('ceptap0',0)); s.settimeout(8); print('READY',flush=True);\nwhile True:\n b=s.recv(9216)\n if b[12:14]==b'\\x88\\xb5': print(b.hex(),flush=True);break"],{stdio:['ignore','pipe','pipe']});
  children.push(rx);let rxText='',rxErr='';rx.stdout.on('data',b=>rxText+=b);rx.stderr.on('data',b=>rxErr+=b);
  await until(()=>rxText.includes('READY'),'PACKET_RECEIVER_NOT_READY');
  const header=Buffer.alloc(2);header.writeUInt16BE(frame.length);
  child.stdin.write(Buffer.concat([header,frame]));
  await until(()=>rxText.includes(frame.toString('hex')),'PACKET_INGRESS_TIMEOUT '+rxErr);
  // Transmit a separate frame back from the actual main container.
  const outbound=Buffer.concat([Buffer.from('ffffffffffff02000000000288b6','hex'),Buffer.from('CEP_EGRESS_'+currentToken)]);
  docker(['exec',ownerId,'python3','-c',"import socket; s=socket.socket(socket.AF_PACKET,socket.SOCK_RAW); s.bind(('ceptap0',0)); s.send(bytes.fromhex('"+outbound.toString('hex')+"'))"]);
  await until(()=>pending.includes(outbound),'PACKET_EGRESS_TIMEOUT');
  return receipt;
}
try{
  ownerId=docker(['run','--pull=never','-d','--name',ownerName,'--network','none','--entrypoint','python3',imageId,'-c','import time;time.sleep(600)']);
  const before=inspect(ownerId).State.StartedAt;
  docker(['exec',ownerId,'python3','-c',"open('/cep-persist','w').write('retained')"]);
  const old=await openRelay(token);
  assert.throws(()=>dockerTapReceipt(inspect(old.id),{target:{daemonId,containerId:ownerId},imageId,name,script,address,epoch,tokens:[newToken]}),/CONTAINER_TAP_OWNERSHIP_CHANGED/);
  docker(['stop','-t','3',old.id]);
  await until(()=>!docker(['ps','-aq','--filter','id='+old.id]),'OLD_RELAY_NOT_REMOVED');
  relayId=null;
  assert.equal(inspect(ownerId).State.StartedAt,before);
  const fresh=await openRelay(newToken);
  assert.notEqual(fresh.id,old.id);assert.equal(fresh.containerId,old.containerId);
  assert.equal(inspect(ownerId).State.StartedAt,before);
  assert.equal(docker(['exec',ownerId,'cat','/cep-persist']),'retained');
  console.log('PASS_REAL_LINUX_DOCKER_TAP_REPLACEMENT',JSON.stringify({source:'16995de8ec567bca3c9de56f37d0ac71c9f7d95d',daemonId,mainId:ownerId,oldRelay:old.id,newRelay:fresh.id,mainStartedAtUnchanged:true,mainFilesystemRetained:true,bidirectionalFramesBeforeAndAfter:true,negativeToken:true,scope:'real Linux Docker engine and exact receipt validator/Python relay; not Windows Desktop provider lifecycle'}));
}finally{
  for(const id of [relayId,ownerId])if(id)try{docker(['rm','-f',id])}catch{}
  for(const p of children)if(p.exitCode===null)p.kill();
}
