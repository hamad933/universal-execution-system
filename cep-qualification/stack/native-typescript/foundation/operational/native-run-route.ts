import {applianceAction,applianceRequest,readApplianceReadiness,type ApplianceProfile,type DeviceInstance} from '../../adapters/native-appliance-runtime.js';
import {authoredNodeTerminalEligible,compileAuthoredRunInput} from '../../adapters/runs/authored-input.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {ResultsPersistenceClient} from '../../adapters/persistence/domain-state-client.js';
import type {GNS3LabSource,PortableNativeLabSource} from '../../adapters/labs/domain.js';

export const applianceInstanceList=async(runId:string)=>
  (await applianceRequest<{instances:DeviceInstance[]}>('devices?runId='+encodeURIComponent(runId))).instances;

export async function applyNativeLifecycle(entry,action,surface) {
  const inFlight=entry.lifecyclePending;
  if(inFlight){
    if(inFlight.action!==action)throw Error('NATIVE_RUN_PREVIOUS_OPERATION_UNRECONCILED');
    return inFlight.promise;
  }
  const promise=Promise.resolve().then(async()=>{
    await entry.refreshPending;
    return applyNativeLifecycleChange(entry,action,surface);
  }).finally(()=>{entry.lifecyclePending=null;});
  entry.lifecyclePending={action,promise};
  return promise;
}

async function applyNativeLifecycleChange(entry,action,surface) {
  const runtime=entry.runtime;
  if(['pause','resume'].includes(action)&&(await applianceInstanceList(runtime.runId)).some(row=>!row.capabilities.pause)){
    throw Error('NATIVE_RUN_DEVICE_PAUSE_UNAVAILABLE');
  }
  const pending=runtime.run.pending;
  if(pending&&pending.action!==action)throw Error('NATIVE_RUN_PREVIOUS_OPERATION_UNRECONCILED');
  const invocationId=pending?.invocationId||crypto.randomUUID();
  if(!pending){
    runtime.requestLifecycle(action,{invocationId});
    await runtime.flushWorkingPersistence();
  }
  const source=runtime.sourceLatest;
  const binding={surface,runSlot:entry.slot,runId:runtime.runId,definitionId:source.definitionId,
    definitionRevision:source.definitionRevision,environmentDigest:source.environmentDigest};
  const providerReceipt=await applianceAction('run-lifecycle',{binding,action,invocationId},'native-run-'+invocationId);
  const receipt=runtime.acknowledgeLifecycle(invocationId,{nativeReceipt:providerReceipt});
  await runtime.flushWorkingPersistence();
  if(action==='stop'){
    const result=await new ResultsPersistenceClient().admitRun(entry.domain,entry.slot);
    return {...receipt,resultRef:result.ref};
  }
  return receipt;
}

function declaredAppliances(surface:string,state:any) {
  const nodes=surface==='enterprise'?state.relationState?.nodes:state.definition?.tasks;
  return (Array.isArray(nodes)?nodes:[]).filter(node=>node.nativeApplianceProfileId&&authoredNodeTerminalEligible(surface,node));
}

function importedCableIntent(source:GNS3LabSource|undefined,bindings:Record<string,string>,profiles:Map<string,ApplianceProfile>) {
  return (source?.project.links??[]).flatMap(link=>{
    const nodes=link.endpoints.map(endpoint=>'gns3-node-'+endpoint.sourceNodeId);
    if(nodes.some(nodeId=>!Object.hasOwn(bindings,nodeId)))return [];
    const endpoints=link.endpoints.map((endpoint,index)=>{
      const nodeId=nodes[index];
      const ports=profiles.get(bindings[nodeId])?.specification.ports?.filter(port=>
        port.adapter===endpoint.adapter&&port.port===endpoint.port);
      if(ports?.length!==1)throw Error('GNS3_PORT_PROFILE_MAPPING_REQUIRED:'+link.sourceLinkId);
      return {nodeId,portId:ports[0].id};
    });
    return [{sourceLinkId:link.sourceLinkId,endpoints}];
  });
}

function portableCableIntent(source:PortableNativeLabSource|undefined,bindings:Record<string,string>,profiles:Map<string,ApplianceProfile>) {
  return (source?.links??[]).filter(link=>link.endpoints.every(endpoint=>Object.hasOwn(bindings,endpoint.nodeId))).map(link=>{
    if(link.endpoints.some(endpoint=>!profiles.get(bindings[endpoint.nodeId])?.specification.ports?.find(port=>port.id===endpoint.portId))){
      throw Error('APPLIANCE_PORTABLE_LAB_ENDPOINT_UNAVAILABLE');
    }
    return link;
  });
}

export async function exportNativeLab(entry,name:string,operationId:string) {
  const {runtime}=entry,source=runtime.sourceLatest;
  const binding={surface:'labs',runSlot:entry.slot,runId:runtime.runId,definitionId:source.definitionId,
    definitionRevision:source.definitionRevision,environmentDigest:source.environmentDigest};
  const instances=await applianceInstanceList(runtime.runId);
  const deviceRevisions=Object.fromEntries(instances.map(device=>[device.id,device.revision]));
  return applianceAction<{file:string;manifestDigest:string;deviceCount:number}>('export-lab',{binding,name,deviceRevisions},operationId);
}

export async function openNativeRunPicker({surface,workspace,domain,selected,slot,runs,open,invoker,environment=false}) {
  const node=selected(),targetId=node?.id;
  const versions=await applianceRequest<{profiles:ApplianceProfile[]}>('catalog');
  const available=versions.profiles.filter(item=>item.availability==='COMPATIBILITY_PROBE_REQUIRED');
  if(!targetId||selected()?.id!==targetId)throw Error('NODE_SELECTION_CHANGED');
  const profiles=available.filter(item=>!node.nativeApplianceProfileId||item.id===node.nativeApplianceProfileId);
  const group=environment?declaredAppliances(surface,domain.workingState?.()??domain):[];
  const groupProfiles=new Map(available.map(item=>[item.id,item]));
  if(environment&&!group.some(item=>item.id===targetId&&groupProfiles.has(item.nativeApplianceProfileId)))throw Error('NATIVE_RUN_PROFILE_OR_NODE_CHANGED');
  workspace.picker(environment?T('بدء تشغيل الأجهزة المحلية','Start native environment'):T('بدء جهاز محلي','Start native device'),
    '<form data-native-run-prepare><div data-native-run-devices></div><button class="btn" type="submit"></button><output role="status"></output></form>',{
      invoker,onMount:root=>{
        const form:HTMLFormElement=root.querySelector('form'),field=form.querySelector('[data-native-run-devices]'),button=form.querySelector('button');
        const select=document.createElement('select');
        if(environment){
          for(const item of group){
            const profile=groupProfiles.get(item.nativeApplianceProfileId),label=document.createElement('label'),check=document.createElement('input');
            check.type='checkbox';check.name='device';check.value=item.id;check.checked=Boolean(profile);check.disabled=!profile||item.id===targetId;
            label.append(check,document.createTextNode((item.title||item.label||item.id)+' · '+(profile?.engine||T('الملف غير جاهز','Profile unavailable'))));
            field.append(label);
          }
          if(surface==='labs'&&(domain.definition?.gns3Source?.project.links.length||domain.definition?.portableNative?.links.length)){
            const label=document.createElement('label'),include=document.createElement('input');
            include.type='checkbox';include.name='importedWires';include.checked=true;
            label.append(include,document.createTextNode(T('توصيل المنافذ المستوردة للأجهزة المحددة','Connect imported ports for selected devices')));
            field.append(label);
          }
        }else{
          const label=document.createElement('label');label.textContent=T('ملف الجهاز','Appliance profile');
          select.append(new Option(T('اختر ملفًا','Choose a profile'),''));
          for(const profile of profiles)select.append(new Option(profile.specification.name+' · '+profile.engine,profile.id));
          if(node.nativeApplianceProfileId&&profiles.length===1)select.value=profiles[0].id;
          label.append(select);field.append(label);
        }
        button.textContent=environment?T('بدء تشغيل الأجهزة المحددة','Start selected devices'):T('بدء تشغيل الجهاز','Start device Run');
        form.onsubmit=async event=>{
          event.preventDefault();
          button.disabled=true;
          try{
            const profile=profiles.find(row=>row.id===select.value);
            if((!environment&&!profile)||selected()?.id!==targetId)throw Error('NATIVE_RUN_PROFILE_OR_NODE_CHANGED');
            const options=new FormData(form),wanted=new Set([targetId,...options.getAll('device').map(String)]);
            if(domain.workingPersistenceBinding)await domain.workingPersistenceBinding.flush();
            const stateId=domain.workingStateId||'current';
            if((await domain.saveDraft(stateId)).persisted!==true)throw Error('AUTHORED_SOURCE_SAVE_REQUIRED');
            const persisted=await domain.persistence.read(stateId);
            if(persisted.state!=='READY')throw Error('AUTHORED_SOURCE_READBACK_REQUIRED');
            const compiled=await compileAuthoredRunInput(surface,persisted.payload,environment?{nativeProfileNodeIds:wanted}:{nativeProfileNodeId:targetId});
            const authoredGroup=environment?declaredAppliances(surface,persisted.payload).filter(item=>wanted.has(item.id)):[];
            const devices=compiled.devices.filter(device=>wanted.has(device.id));
            const bindings=environment?Object.fromEntries(authoredGroup.map(item=>[item.id,item.nativeApplianceProfileId])):{[targetId]:profile.id};
            if(devices.length!==wanted.size||Object.keys(bindings).length!==wanted.size||selected()?.id!==targetId||
              environment&&authoredGroup.some(item=>!groupProfiles.has(item.nativeApplianceProfileId)||
                group.find(previous=>previous.id===item.id)?.nativeApplianceProfileId!==item.nativeApplianceProfileId))throw Error('NATIVE_RUN_PROFILE_OR_NODE_CHANGED');
            const readiness=new Map((await readApplianceReadiness(Object.values(bindings))).map(fact=>[fact.profileId,fact]));
            const failed=devices.flatMap(device=>{
              const fact=readiness.get(bindings[device.id]);
              return fact?.status==='READY'?[]:[`${device.name||device.id} · ${fact?.reason||'APPLIANCE_READINESS_UNAVAILABLE'}`];
            });
            if(failed.length)throw Error(failed.join('\n'));
            if(selected()?.id!==targetId)throw Error('NODE_SELECTION_CHANGED');
            const base=await slot(node);
            const nativeLinks=environment&&options.has('importedWires')?[
              ...importedCableIntent(persisted.payload.definition?.gns3Source,bindings,groupProfiles),
              ...portableCableIntent(persisted.payload.definition?.portableNative,bindings,groupProfiles),
            ]:[];
            const members=devices.map(device=>[device.id,bindings[device.id]]).sort(([a],[b])=>a<b?-1:a>b?1:0);
            const groupKey=JSON.stringify(nativeLinks.length?{members,nativeLinks}:members);
            const scopeDigest=environment?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(groupKey))),
              value=>value.toString(16).padStart(2,'0')).join(''):null;
            let key=environment?runs.slot(surface,compiled.source.definitionId,compiled.source.definitionDigest,0,scopeDigest)+':native:group':
              base+':native:'+profile.revision+':'+compiled.source.definitionDigest.slice(7);
            let entry=await runs.read(key);
            for(let depth=0;['STOPPED','FAILED','COMPLETED'].includes(entry.runtime.run.lifecycle);depth++){
              if(depth>=16)throw Error('NATIVE_RUN_SUCCESSOR_CHAIN_INVALID');
              key=key.split(':successor:')[0]+':successor:'+entry.runtime.runId;
              entry=await runs.read(key);
            }
            const runtime=entry.runtime;
            if(runtime.run.lifecycle==='PREPARING'){
              const {conditionalPlan,...source}=compiled.source;
              runtime.bindAuthoredInput({source:{...source,mode:'NATIVE_DEVICE',nativeBindings:bindings,...(nativeLinks.length?{nativeLinks}:{})},devices});
              if(!(await entry.scoped.save('current',runtime.workingState())).persisted)throw Error('NATIVE_RUN_BINDING_SAVE_REQUIRED');
            }
            if(['PREPARING','READY','BLOCKED'].includes(runtime.run.lifecycle)&&!runtime.run.pending){
              const prepared=runtime.prepare({invocationId:crypto.randomUUID()});
              if(!prepared.ok)throw Error('NATIVE_RUN_PREPARE_UNAVAILABLE');
              await runtime.flushWorkingPersistence();
            }
            if(environment)for(const item of authoredGroup)sessionStorage.setItem('cep.operational.native-run:'+await slot(item),entry.slot);
            else sessionStorage.setItem('cep.operational.native-run:'+base,entry.slot);
            if(runtime.run.lifecycle!=='RUNNING')await applyNativeLifecycle(entry,'start',surface);
            const result=await open(targetId);
            if(!result.ok)throw Error(result.code);
            workspace.closeMenu();
          }catch(error){
            const failures=Array.isArray(error.instances)?error.instances.filter(item=>item.code)
              .map(item=>`${item.name||item.nodeId} · ${item.code}`):[];
            form.querySelector('output').textContent=failures.length?failures.join('\n'):String(error.message||error);
          }
          finally{button.disabled=false;}
        };
      },
  });
  return {ok:true,status:'NATIVE_RUN_PREPARATION_PICKER'};
}

export async function openNativeApplianceBatchPicker({surface,domain,workspace,invoker,refresh}) {
  const enterprise=surface==='enterprise';
  const currentSource=()=>enterprise ? domain.enterpriseId : domain.definition.id;
  const sourceId=currentSource(), version=domain.version;
  const {profiles}=await applianceRequest<{profiles:ApplianceProfile[]}>('catalog');
  const available=profiles.filter(item=>item.availability==='COMPATIBILITY_PROBE_REQUIRED');
  const sourceChanged=()=>currentSource()!==sourceId||domain.version!==version;
  if(sourceChanged())throw Error('APPLIANCE_AUTHORING_SOURCE_CHANGED');
  workspace.picker(T('إضافة أجهزة','Add devices'),`<form data-appliance-batch>
    <label>${T('ملف الجهاز','Appliance profile')} <select name="profile" required></select></label>
    <label>${T('اسم جهاز في كل سطر','One device name per line')} <textarea name="names" required rows="4"></textarea></label>
    <button class="btn" type="submit">${enterprise?T('إضافة إلى النموذج','Add to model'):T('إضافة إلى المختبر','Add to Lab')}</button><output role="status"></output></form>`,{
    invoker,onMount:root=>{
      const form:HTMLFormElement=root.querySelector('form');
      const select=form.elements.namedItem('profile') as HTMLSelectElement;
      select.append(new Option(T('اختر ملفًا','Choose a profile'),''));
      for(const profile of available)select.append(new Option(profile.specification.name+' · '+profile.engine,profile.id));
      select.onchange=()=>{const selected=available.find(row=>row.id===select.value);
        if(selected)(form.elements.namedItem('names') as HTMLTextAreaElement).value=selected.specification.name.slice(0,100);};
      form.onsubmit=async event=>{
        event.preventDefault();
        const action=form.querySelector('button');
        action.disabled=true;
        try{
          if(sourceChanged())throw Error('APPLIANCE_AUTHORING_SOURCE_CHANGED');
          const raw=new FormData(form), profile=available.find(row=>row.id===raw.get('profile'));
          const names=String(raw.get('names')??'').split(/\r?\n/).map(name=>name.trim()).filter(Boolean);
          if(!profile||!names.length||names.some(name=>name.length>100))throw Error('APPLIANCE_BATCH_SELECTION_INVALID');
          const devices=names.map(name=>({id:'device-'+crypto.randomUUID(),name,runtimeRole:'device',
            deviceType:'network-device',nativeApplianceProfileId:profile.id}));
          if(enterprise){
            const items=devices.map(({name,...device})=>({...device,label:name,type:'Network device',deviceClass:'network-device'}));
            const receipt=domain.addObjects({items,expectedVersion:version,initializeDraft:true});
            if(!receipt.ok)throw Error(receipt.code);
          }else{
            const tasks=devices.map(({name,...device})=>({...device,title:name,nodeType:'device',validation:'UNBOUND',expectedSignal:'',toolRefs:[]}));
            domain.author({tasks:[...domain.definition.tasks,...tasks],expectedVersion:version});
          }
          const saved=await domain.saveDraft();
          if(saved.persisted!==true||saved.readback!==true)throw Error('APPLIANCE_BATCH_SAVE_UNCONFIRMED');
          workspace.closeMenu();
          refresh();
        }catch(error){form.querySelector('output').textContent=String(error.message||error);}
        finally{action.disabled=false;}
      };
    },
  });
}
