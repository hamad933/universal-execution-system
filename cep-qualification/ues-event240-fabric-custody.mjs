import assert from 'node:assert/strict';
import {createSocket} from 'node:dgram';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {EthernetFabric} from './stack/local-runtime/appliances/ethernet-fabric.mjs';
const source=JSON.parse(await readFile('source-manifest.json','utf8')).commit;
const baseline=process.argv.includes('baseline');
const host='127.0.0.1';
const report=(name,facts)=>console.log('PASS_EVENT240_'+name,JSON.stringify({source,platform:process.platform,...facts}));
async function udp(port=0){
 const s=createSocket('udp4');const ready=once(s,'listening');s.bind({address:host,port,exclusive:true});await ready;return s;
}
async function close(s){if(!s)return;try{await new Promise((resolve,reject)=>{try{s.close(resolve)}catch(e){reject(e)}})}catch(e){if(e.code!=='ERR_SOCKET_DGRAM_NOT_RUNNING')throw e;}}
async function send(socket,frame,port){await new Promise((resolve,reject)=>socket.send(frame,port,host,e=>e?reject(e):resolve()));}
async function received(socket,fn,ms=3000){let timer;return new Promise((resolve,reject)=>{const on=(frame)=>{if(fn(frame)){cleanup();resolve(frame)}};const cleanup=()=>{clearTimeout(timer);socket.off('message',on)};socket.on('message',on);timer=setTimeout(()=>{cleanup();reject(Error('ACTUAL_UDP_FRAME_MISSING'))},ms);});}
const f=new EthernetFabric();const resources=[];
const keep=s=>(resources.push(s),s);
const ports=[];
const hold=p=>(ports.push(p),p);
try{
 // Both native calls enter before either async bind completes.
 const results=await Promise.allSettled([f.reserve('fixture-a','eth0'),f.reserve('fixture-a','eth0')]);
 const admitted=results.filter(r=>r.status==='fulfilled').map(r=>hold(r.value));
 if(baseline){
  assert.equal(admitted.length,2);assert.notEqual(admitted[0].fabricPort,admitted[1].fabricPort);assert.notEqual(admitted[0].enginePort,admitted[1].enginePort);
  assert.equal(f.ports.size,1);assert(f.ports.get('fixture-a/eth0')===admitted[1]||f.ports.get('fixture-a/eth0')===admitted[0]);
  // Both fabric sockets really own different UDP endpoints even though only one is tracked.
  for(const p of admitted)assert.equal(p.socket.address().port,p.fabricPort);
  report('FABRIC_BASELINE_FALSIFIER',{twoConcurrentReservationsAdmitted:true,oneLogicalPortTracked:true,twoRealSocketPairs:true});
 }else{
  assert.equal(admitted.length,1);assert.match(results.find(r=>r.status==='rejected').reason.message,/APPLIANCE_PORT_ALREADY_BOUND/);
  const old=admitted[0];await f.releaseReservation(old);const peerA=keep(await udp(old.enginePort));
  const b=hold(await f.reserve('fixture-b','eth0'));await f.releaseReservation(b);const peerB=keep(await udp(b.enginePort));
  f.setLink({id:'wire',kind:'cable',endpoints:[{id:old.id,vlanMode:'transparent'},{id:b.id,vlanMode:'transparent'}]});
  const frame=Buffer.from('ffffffffffff02000000000188b5000102030405060708090a0b0c0d0e0f','hex');
  const first=received(peerB,x=>x.equals(frame));await send(peerA,frame,old.fabricPort);await first;
  // Actual recovered endpoint with the same logical ID and exact port pair.
  f.removePort(old);await new Promise(r=>old.socket.once('close',r));
  const fresh=hold(await f.reattach('fixture-a','eth0',{enginePort:old.enginePort,fabricPort:old.fabricPort}));
  assert.equal(f.removePort(old),false);assert.equal(f.ports.get(old.id),fresh);assert.equal(fresh.socket.address().port,old.fabricPort);
  const second=received(peerB,x=>x.equals(frame));await send(peerA,frame,fresh.fabricPort);await second;
  const reverse=received(peerA,x=>x.equals(frame));await send(peerB,frame,b.fabricPort);await reverse;
  assert(f.descriptor('wire').ports.every(p=>p.attached&&p.received>0&&p.sent>0));
  // Real bind conflict fails without retaining the logical claim or closing its owner.
  const occupied=keep(await udp());const engine=keep(await udp());const args={enginePort:engine.address().port,fabricPort:occupied.address().port};
  await assert.rejects(f.reattach('fixture-c','eth0',args),e=>e.code==='EADDRINUSE');assert.equal(f.ports.has('fixture-c/eth0'),false);assert.equal(f.pendingPorts.size,0);
  const occupiedPort=occupied.address().port;await close(occupied);const recovered=hold(await f.reattach('fixture-c','eth0',args));assert.equal(recovered.socket.address().port,occupiedPort);
  // Shutdown is concurrent with an actual in-progress UDP bind. No port or claim survives.
  const pending=f.reserve('fixture-d','eth0');const settled=Promise.allSettled([pending,f.shutdown(),f.shutdown()]);const outcomes=await settled;
  assert.equal(outcomes[0].status,'rejected');assert.match(outcomes[0].reason.message,/APPLIANCE_FABRIC_CLOSING/);assert(outcomes.slice(1).every(x=>x.status==='fulfilled'));
  assert.equal(f.pendingPorts.size,0);assert.equal(f.ports.size,0);assert.equal(f.links.size,0);await assert.rejects(f.reserve('fixture-e','eth0'),/APPLIANCE_FABRIC_CLOSING/);
  // All actual ports previously owned by the fabric can be bound by a new socket.
  for(const p of [fresh,b,recovered]){const probe=await udp(p.fabricPort);await close(probe);}
  report('FABRIC_EXACT_PORT_CUSTODY',{oneConcurrentAdmission:true,actualBidirectionalUdpFrames:true,reattachedSamePort:true,staleCleanupPreservedNewPort:true,bindConflictPreservedOwner:true,conflictRetry:true,shutdownDrainedPendingBinds:true,rebindAfterShutdown:true});
 }
}finally{
 await f.shutdown().catch(()=>{});for(const p of ports){await close(p.reservation);await close(p.socket);}for(const s of resources)await close(s);
}
