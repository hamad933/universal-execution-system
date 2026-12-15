import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,realpath,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {inspectNativeSource,parseVBoxObservation,parseVmrunList} from './stack/local-runtime/appliances/source-maintenance.mjs';
const root=await realpath(await mkdtemp(join(tmpdir(),'cep-source-observe-')));
const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const fake='01234567-89ab-cdef-0123-456789abcdef';
assert.equal(parseVBoxObservation('UUID="'+fake+'"\nCfgFile="/tmp/selected.vbox"\nVMState="saved"\nVMStateChangeTime="2026-01-01T00:00:00Z"\nacpi="on"').state,'saved');
assert.equal(parseVBoxObservation('UUID="'+fake+'"\nCfgFile="/tmp/selected.vbox"\nVMState="new-vendor-state"').state,'UNKNOWN');
assert.throws(()=>parseVBoxObservation('UUID="'+fake+'"\nCfgFile="/tmp/a"\nVMState="saved"\nVMState="running"'),/AMBIGUOUS/);
assert.throws(()=>parseVBoxObservation('VMState="saved"'),/INVALID/);
assert.deepEqual(parseVmrunList('Total running VMs: 2\n/a.vmx\n/b.vmx\n'),['/a.vmx','/b.vmx']);
assert.throws(()=>parseVmrunList('Total running VMs: 2\n/a.vmx\n'),/INVALID/);
try{
  const vmx=join(root,'fixture.vmx'),state=join(root,'fixture.vmss');
  await writeFile(vmx,'displayName = "Observation fixture"\nscsi0:0.fileName = "disk.vmdk"\ncheckpoint.vmState = "fixture.vmss"\n');
  const original=await hash(vmx);
  const first=await inspectNativeSource({path:vmx});
  assert.equal(first.savedState.status,'REFERENCED_FILE_MISSING');
  assert.equal(first.shutdownConsistency,'NOT_ESTABLISHED');
  assert.equal(first.lockOwnership,'NOT_ESTABLISHED');
  await writeFile(state,'fixture reference only');
  const second=await inspectNativeSource({path:vmx});
  assert.equal(second.savedState.status,'REFERENCED_FILE_PRESENT');
  assert.notEqual(first.sourceToken,second.sourceToken);
  assert.notEqual(second.runtime,'saved','file is not evidence of provider state');
  assert.equal(await hash(vmx),original);
  console.log('PASS_NATIVE_SOURCE_PARSER_AND_REFERENCE_FIXTURES',JSON.stringify({vmwareRuntime:second.runtime,providerStatus:second.providerStatus}));
  if(!process.env.CEP_TEST_ACTUAL_VBOX){console.log('NOT_RUN_ACTUAL_VBOX_PROVIDER_UNAVAILABLE');}else{
  const cli=process.env.CEP_VBOX_MANAGE;assert(cli);
  const home=join(root,'vbox-home');await mkdir(home);process.env.VBOX_USER_HOME=home;
  const v=(...args)=>execFileSync(cli,args,{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']});
  let uuid;
  try{
    const name='CEP-Isolated-Observation';
    const created=v('createvm','--name',name,'--basefolder',join(root,'vms'),'--register');
    uuid=created.match(/UUID:\s*([a-f0-9-]{36})/i)?.[1];assert(uuid,created);
    const cfg=await realpath(parseVBoxObservation(v('showvminfo',uuid,'--machinereadable')).configFile);
    const disk=join(dirname(cfg),'fixture.vdi');
    v('createmedium','disk','--filename',disk,'--size','8','--format','VDI');
    v('storagectl',uuid,'--name','SATA','--add','sata','--controller','IntelAhci');
    v('storageattach',uuid,'--storagectl','SATA','--port','0','--device','0','--type','hdd','--medium',disk);
    v('snapshot',uuid,'take','cep-observation-snapshot');
    const before=await hash(cfg),diskBefore=await hash(disk);
    const obs=await inspectNativeSource({path:cfg});
    assert.equal(obs.providerStatus,'OBSERVED',JSON.stringify(obs));
    assert.equal(obs.providerBinding,'SELECTED_REGISTERED_VM_IDENTITY_MATCHED');
    assert.equal(obs.machineId,uuid.toLowerCase());
    assert.equal(obs.runtime,'poweroff');assert.equal(obs.shutdownConsistency,'NOT_ESTABLISHED');
    assert.equal(obs.lockOwnership,'NOT_ESTABLISHED');assert(obs.mediaGraph.currentSnapshot);
    assert(obs.mediaGraph.media.some(m=>m.parent));assert(obs.mediaGraph.attachments.some(a=>a.owner==='current'&&a.image));
    assert.equal(await hash(cfg),before);assert.equal(await hash(disk),diskBefore);
    const copy=join(root,'different-path.vbox');await copyFile(cfg,copy);
    const wrong=await inspectNativeSource({path:copy});
    assert.equal(wrong.providerBinding,'NOT_ESTABLISHED');assert.equal(wrong.runtime,'UNOBSERVED');assert.equal(wrong.reason,'APPLIANCE_SOURCE_PROVIDER_IDENTITY_CHANGED');
    assert.equal(await hash(cfg),before);assert.equal(await hash(disk),diskBefore);
    console.log('PASS_ACTUAL_VBOX_SOURCE_OBSERVATION',JSON.stringify({providerVersion:obs.version,actualRegisteredIdentity:true,poweredOff:true,snapshotGraph:true,sourceDescriptorUnchanged:true,baseDiskUnchanged:true,wrongSelectedPathRejected:true,guestShutdownNotInferred:true,lockOwnershipNotInferred:true}));
  }finally{if(uuid)v('unregistervm',uuid,'--delete');}
  }
}finally{await rm(root,{recursive:true,force:true});}
