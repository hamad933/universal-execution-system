import {applianceAction,applianceEndpoint,applianceRequest,NativeApplianceDisplayAdapter,NativeApplianceRuntimeAdapter,
  type ApplianceProfile,type DeviceInstance} from '../../adapters/native-appliance-runtime.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {DockerTerminalRuntimeAdapter} from '../../adapters/windows-terminal-runtime.js';

type SourceProcess = {pid:number;creationIdentity?:string;application?:string;identity?:string;executable?:string};
type SourceObservation = {
  provider:string;runtime:string;rawProviderState?:string;providerStatus:string;reason?:string;sessionReason?:string;
  savedState?:{status:string;reference?:string};sourceActions?:string[];sourceToken:string;shutdownUnavailable?:string;
  pendingShutdown?:{operationId:string;sourceToken:string};
  providerSession?:{sessionState:string;sessionPID?:number;sessionName?:string;processObservation?:SourceProcess};
};
type SourceAccessDiagnosis = {
  dependencyScope:string;unresolved:{locator:string;reason:string}[];
  resources:{path:string;access:{state:string};advisoryMarker?:object;resourceUsers?:{processes:SourceProcess[]}}[];
};

export function applianceSessionActions(owner,resolvedSource:(id:string)=>any,present:(id:string)=>unknown) {
  const serial = new NativeApplianceRuntimeAdapter();
  const display = new NativeApplianceDisplayAdapter();
  const container = new DockerTerminalRuntimeAdapter();
  const shutdownOperations=new Map<string,string>();
  const sourceFor = id => {
    const source = resolvedSource(id);
    if (!source) throw Error('APPLIANCE_RUN_DEVICE_REQUIRED');
    return source;
  };
  const instanceFor = async source => {
    const result = await applianceRequest<{instances:DeviceInstance[]}>('devices?runId=' + encodeURIComponent(source.runId));
    return result.instances.find(instance => instance.nodeId === source.deviceId);
  };
  const attach = async (instance:DeviceInstance, view = 'serial') => {
    const useContainer=instance.capabilities.container===true;
    const containerRuntime=useContainer&&(owner.providerRuntime('DockerExecRuntimeAdapter')||container);
    const provider = useContainer ? containerRuntime : view === 'display' ? display : serial;
    const session = useContainer ? containerRuntime.session(instance.runtime.sessionId)||await containerRuntime.attachSession(instance.runtime.sessionId) :
      view === 'display' ? display.create(instance) : await serial.openDevice(instance);
    if(useContainer){
      const binding=(session as any).containerBinding;
      if(binding?.authoredContext?.runId!==instance.runId||binding.authoredContext.deviceId!==instance.nodeId||
          ['daemonId','containerId','imageId','startedAt'].some(key=>binding.target?.[key]!==instance.runtime.container?.[key])){
        throw Error('APPLIANCE_CONTAINER_CHANNEL_IDENTITY_MISMATCH');
      }
    }
    const before = owner.activePresentationId;
    const tab = owner.attachProviderSession(provider,session.id,{
      classification:'REAL_RUNTIME_PROVIDER',evidenceRole:view === 'display' ? 'device-display' : 'device-console',
    });
    if(view==='display'&&!useContainer){
      for(const previous of owner.tabsSnapshot()){
        if(previous.providerId!==tab.providerId||previous.presentationId===tab.presentationId)continue;
        const old=display.session(previous.runtimeSessionId)?.deviceBinding;
        if(old?.runId!==instance.runId||old.instanceId!==instance.id||old.epoch===instance.runtime?.epoch)continue;
        owner.terminalGroups.replacePresentation(previous.presentationId,tab.presentationId);
        owner.closeTab(previous.presentationId);
        display.sessions.delete(previous.runtimeSessionId);
      }
    }
    if (before && owner.tab(before)) owner.selectTab(before);
    return {tab,session};
  };
  return {
    attach,
    open:async rootId => {
      const source = sourceFor(rootId);
      const instance = await instanceFor(source);
      if (!instance?.capabilities.serial) throw Error('APPLIANCE_DEVICE_NOT_RUNNING');
      return {...await attach(instance),instance};
    },
    manage:async (rootId,workspace,invoker,activate) => {
      const source = sourceFor(rootId);
      const [catalog,existing] = await Promise.all([applianceRequest<{profiles:ApplianceProfile[]}>('catalog'),instanceFor(source)]);
      if (sourceFor(rootId).runId !== source.runId) throw Error('APPLIANCE_RUN_DEVICE_CHANGED');
      workspace.picker(T('جهاز التشغيل','Run device'),'<form data-appliance-binding><output role="status"></output></form>',{
        invoker:invoker||undefined,onMount:root => {
          const form:HTMLFormElement = root.querySelector('[data-appliance-binding]');
          const feedback = form.querySelector('output');
          const button = (text:string,job:()=>Promise<void>) => {
            const control = document.createElement('button');
            control.type = 'button';
            control.className = 'btn';
            control.textContent = text;
            control.onclick = async () => {
              const buttons = Array.from(form.querySelectorAll('button'));
              for (const button of buttons) button.disabled = true;
              try {
                const current = sourceFor(rootId);
                if (Object.keys(source).some(key => source[key] !== current[key])) throw Error('APPLIANCE_RUN_DEVICE_CHANGED');
                await job();
              } catch (error) { feedback.textContent = String(error.message || error); }
              finally { for (const button of buttons) button.disabled = false; }
            };
            form.insertBefore(control,feedback);
          };
          if (!existing) {
            const label = document.createElement('label');
            label.textContent = T('ملف الجهاز','Device profile');
            const select = document.createElement('select');
            select.append(new Option(T('اختر ملفًا','Choose a profile'),''));
            const eligible = catalog.profiles.filter(row => row.availability === 'COMPATIBILITY_PROBE_REQUIRED');
            for (const profile of eligible) select.append(new Option(profile.specification.name + ' · ' + profile.engine,profile.id));
            label.append(select);
            form.insertBefore(label,feedback);
            const addressLabel=document.createElement('label'),address=document.createElement('input');
            addressLabel.textContent=T('عنوان IPv4 للمثيل / البادئة','Instance IPv4 address / prefix');
            address.dir='ltr';address.placeholder='192.0.2.10/24';addressLabel.hidden=true;addressLabel.append(address);
            form.insertBefore(addressLabel,feedback);
            select.onchange=()=>{addressLabel.hidden=!eligible.find(row=>row.id===select.value)?.specification.dockerImage?.relayImageId;};
            button(T('ربط الملف','Bind profile'),async () => {
              const profile = eligible.find(row => row.id === select.value);
              if (!profile) throw Error('APPLIANCE_PROFILE_REQUIRED');
              await applianceAction('create',{instances:[{profileId:profile.id,name:profile.specification.name,binding:source,
                ...(!addressLabel.hidden&&address.value.trim()?{networkAddress:address.value.trim()}:{})}]});
              workspace.closeMenu();
            });
            return;
          }
          const state = document.createElement('p');
          state.textContent = existing.name + ' · ' + existing.state;
          form.prepend(state);
          const lifecycle = async action => {
            await applianceAction(action,{instanceId:existing.id,expectedRevision:existing.revision,epoch:existing.runtime?.epoch ?? null});
            workspace.closeMenu();
          };
          if (existing.state === 'STOPPED') button(T('تشغيل الجهاز','Start device'),() => lifecycle('start'));
          if (existing.capabilities.diskCopy||existing.capabilities.diskSetClone) button(existing.capabilities.diskSetClone
            ?T('نسخ مجموعة الأقراص','Clone disk set'):T('نسخ الأقراص وتصديرها','Clone and export disks'),async()=>{
            await openApplianceDisks(workspace,invoker,existing.runId,existing.id);
          });
          if(existing.capabilities.startupConfig)button(T('إعداد بدء تشغيل IOS','Stage IOS startup configuration'),async()=>{
            workspace.picker(T('إعداد بدء تشغيل IOS','IOS startup configuration'),`<form data-ios-startup>
              <textarea name="configuration" rows="7" dir="ltr" aria-label="${T('إعداد IOS','IOS configuration')}" required></textarea>
              <button type="submit" class="btn">${T('حفظ للتشغيل التالي','Save for next start')}</button><output role="status"></output></form>`,{
              invoker,onMount:holder=>{
                const editor:HTMLFormElement=holder.querySelector('[data-ios-startup]');
                editor.onsubmit=async event=>{
                  event.preventDefault();const submit=editor.querySelector('button'),status=editor.querySelector('output');submit.disabled=true;
                  try{
                    const current=await instanceFor(source);
                    if(!current||current.id!==existing.id||current.revision!==existing.revision)throw Error('APPLIANCE_RUN_DEVICE_CHANGED');
                    await applianceAction('stage-startup-config',{runId:source.runId,instanceId:existing.id,
                      expectedRevision:existing.revision,configuration:String(new FormData(editor).get('configuration'))});
                    editor.reset();status.textContent=T('حُفظ الإعداد للتشغيل التالي','Configuration staged for next start');
                  }catch(error){status.textContent=String(error.message||error);submit.disabled=false;}
                };
              },
            });
          });
          if (existing.state === 'UNRECONCILED') button(T('تحقق من العملية','Reconcile process'),() => lifecycle('reconcile'));
          if (existing.capabilities.serial||existing.capabilities.container) button(T('الطرفية','Console'),async () => {
            if(existing.capabilities.container||existing.capabilities.display){
              const {tab}=await attach(existing,'serial');workspace.closeMenu();await present(tab.presentationId);
            }else{workspace.closeMenu();await activate();}
          });
          if (existing.capabilities.display) button(T('الشاشة','Display'),async () => {
            const {tab} = await attach(existing,'display');
            workspace.closeMenu();
            await present(tab.presentationId);
          });
          if(existing.capabilities.pause&&existing.state==='RUNNING')button(T('إيقاف مؤقت','Pause device'),()=>lifecycle('pause'));
          if(existing.capabilities.pause&&existing.state==='PAUSED')button(T('متابعة التشغيل','Resume device'),()=>lifecycle('resume'));
          if(existing.capabilities.shutdown)button(existing.capabilities.pendingShutdown?
            T('تحقق من إغلاق الضيف','Check guest shutdown'):T('إغلاق نظام الضيف','Shut down guest'),async()=>{
            const key=JSON.stringify([existing.id,existing.runtime?.epoch,existing.revision]);
            const operationId=existing.capabilities.pendingShutdown||shutdownOperations.get(key)||crypto.randomUUID();
            shutdownOperations.set(key,operationId);
            feedback.textContent=T('بانتظار إغلاق نظام الضيف…','Waiting for the guest to shut down…');
            await applianceAction('shutdown',{runId:existing.runId,instanceId:existing.id,
              expectedRevision:existing.revision,epoch:existing.runtime?.epoch},operationId);
            shutdownOperations.delete(key);
            workspace.closeMenu();
          });
          if (existing.capabilities.serial||existing.capabilities.container) button(
            existing.engine==='qemu'?T('إيقاف الطاقة','Power off'):T('إيقاف الجهاز','Stop device'),() => lifecycle('stop'));
        },
      });
    },
  };
}

export function openApplianceCatalog(workspace,invoker) {
  workspace.picker(T('الأجهزة المحلية','Local appliances'),`<form data-appliance-catalog>
    <label>${T('مسار الملف المحلي','Local file path')} <input name="path" required dir="ltr" autocomplete="off"></label>
    <button type="submit" class="btn">${T('معاينة','Preview')}</button>
    <button type="button" class="btn" data-appliance-commit hidden>${T('استيراد','Import')}</button>
    <button type="button" class="btn" data-appliance-vpcs>${T('تسجيل VPCS','Register VPCS')}</button>
    <label><input name="managed" type="checkbox" checked> ${T('تخزين مُدار','Managed storage')}</label>
    <label data-appliance-firmware hidden>${T('برنامج الإقلاع','Firmware')} <select name="firmware">
      <option value="">${T('من المصدر','From source')}</option><option value="bios">BIOS</option><option value="uefi">UEFI</option>
    </select></label>
    <label data-appliance-hardware hidden>${T('توافق العتاد','Hardware compatibility')} <select name="hardwarePreset">
      <option value="">${T('العتاد الافتراضي','Default hardware')}</option>
      <option value="pc-nehalem-virtio-nohpet">${T('QEMU قديم: Nehalem وVirtIO بدون HPET','Legacy QEMU: Nehalem and VirtIO, HPET off')}</option>
    </select></label>
    <div data-appliance-variant></div>
    <details data-appliance-engines><summary>${T('محركات التشغيل المحلية','Local engines')}</summary><ul></ul></details>
    <details class="cep-appliance-docker"><summary>${T('صورة Docker محلية','Local Docker image')}</summary>
      <label>${T('بصمة الصورة','Image digest')} <input name="dockerImage" dir="ltr"></label>
      <label>${T('بصمة صورة المرحّل المحلي · Python 3','Local relay image digest · Python 3')} <input name="dockerRelay" dir="ltr"></label>
      <button type="button" class="btn" data-appliance-docker>${T('تسجيل صورة Docker','Register Docker image')}</button>
    </details>
    <output role="status" dir="auto"></output><div data-appliance-source hidden role="status" dir="auto"></div><ul data-appliance-profiles></ul></form>`,{
    invoker,onMount:root => {
      const form:HTMLFormElement = root.querySelector('[data-appliance-catalog]');
      const path = form.elements.namedItem('path') as HTMLInputElement;
      const firmware = form.elements.namedItem('firmware') as HTMLSelectElement;
      const firmwareLabel = form.querySelector<HTMLElement>('[data-appliance-firmware]');
      const hardware = form.elements.namedItem('hardwarePreset') as HTMLSelectElement;
      const hardwareLabel = form.querySelector<HTMLElement>('[data-appliance-hardware]');
      const selectedHardware=()=>({...(firmware.value?{firmware:firmware.value}:{}),
        ...(hardware.value?{hardwarePreset:hardware.value,cpus:2,memMiB:1536}:{})});
      const commit:HTMLButtonElement = form.querySelector('[data-appliance-commit]');
      const output = form.querySelector('output');
      const sourcePanel = form.querySelector<HTMLElement>('[data-appliance-source]');
      const list = form.querySelector('[data-appliance-profiles]');
      const variants = form.querySelector('[data-appliance-variant]');
      const engineDetails:HTMLDetailsElement=form.querySelector('[data-appliance-engines]');
      let previewPath:string|null = null;
      let descriptorDigest:string|undefined;
      let projectPreview:any = null;
      let portablePreview:any = null;
      let selectedVariant = '';
      const imageSlots = new Map<string,HTMLInputElement>();
      const projectProfiles = new Map<string,HTMLSelectElement>();
      const importOperations = new Map<string,string>();
      const renderVariants = (preview:any) => {
        variants.replaceChildren();
        imageSlots.clear();
        projectProfiles.clear();
        selectedVariant='';
        if(!preview.variants)return;
        const select=document.createElement('select');
        select.setAttribute('aria-label',T('إصدار الجهاز','Appliance version'));
        select.append(new Option(T('سجل الإصدارات فقط','Register versions only'),''));
        for(const variant of preview.variants)select.append(new Option(variant.name,variant.name));
        const slots=document.createElement('div');
        select.onchange=()=>{
          selectedVariant=select.value;slots.replaceChildren();imageSlots.clear();
          const selected=preview.variants.find(variant=>variant.name===select.value);
          if(!selected)return;
          for(const [slot,name] of Object.entries(selected.images)){
            const label=document.createElement('label');
            const field=document.createElement('input');
            field.dir='ltr';field.autocomplete='off';field.placeholder=String(name);
            label.textContent=slot+' · '+String(name);label.append(field);slots.append(label);imageSlots.set(slot,field);
          }
        };
        variants.append(select,slots);
      };
      const renderProject=async(preview:any,requested:string)=>{
        const [{profiles},{compatibleGns3Profile}]=await Promise.all([
          applianceRequest<{profiles:ApplianceProfile[]}>('catalog'),import('../../adapters/native-gns3-lab.js'),
        ]);
        if(requested!==path.value||!form.isConnected)return;
        const mode=document.createElement('select'),target=document.createElement('input'),targetLabel=document.createElement('label');
        mode.name='projectMode';mode.setAttribute('aria-label',T('طريقة استيراد المختبر','Lab import mode'));
        mode.append(new Option(T('استيراد أو إعادة فتح المراجعة','Import or reuse this revision'),'reuse'),
          new Option(T('إنشاء نسخة مختبر مستقلة','Create an independent Lab copy'),'copy'),
          new Option(T('تحديث مسودة مختبر مستورد','Update an imported Lab draft'),'update'));
        target.name='projectTarget';target.dir='ltr';targetLabel.hidden=true;
        targetLabel.append(document.createTextNode(T('معرّف المختبر المستورد','Imported Lab ID')),target);
        mode.onchange=()=>{targetLabel.hidden=mode.value!=='update';target.required=!targetLabel.hidden;};
        variants.append(mode,targetLabel);
        for(const node of preview.project.nodes){
          const options=profiles.filter(profile=>compatibleGns3Profile(preview.project,node,profile,preview.revision));
          for (const dependency of node.dependencies ?? []) {
            const detail = document.createElement('small');
            detail.dir='auto';
            detail.textContent = [node.name,dependency.locator,dependency.state==='AVAILABLE' ?
              T('متوفر','Available') : T('يلزم تحديد المصدر','Source selection required')].join(' · ');
            variants.append(detail);
          }
          const canPrepare=node.engine==='dynamips'&&node.technical?.platform==='c7200'&&
            ['startup','media'].every(kind=>node.dependencies?.some(item=>item.kind===kind&&item.state==='AVAILABLE'&&item.digest));
          if(!options.length&&!canPrepare){
            const status=document.createElement('small');
            status.textContent=(node.name||node.sourceNodeId)+' · '+T('لا يوجد ملف تشغيل متوافق مع المنافذ والأجهزة المحددة',
              'No profile matches the source hardware and ports');
            variants.append(status);continue;
          }
          const field=document.createElement('select'),label=document.createElement('label');
          field.append(new Option(T('بلا ملف تشغيل','Unresolved appliance profile'),''));
          for(const profile of options)field.append(new Option(profile.specification.name+' · '+(profile.specification.variant||profile.engine),profile.id));
          label.append(document.createTextNode(node.name||node.sourceNodeId),field);variants.append(label);
          projectProfiles.set(node.sourceNodeId,field);
          if(canPrepare){
            const prepare=document.createElement('button');
            prepare.type='button';prepare.className='btn';prepare.dataset.prepareGns3Device=node.sourceNodeId;
            prepare.textContent=T('تجهيز جهاز من ملفات المشروع','Prepare device from project files')+' · '+node.name;
            const operationId=crypto.randomUUID();
            prepare.onclick=async()=>{
              prepare.disabled=true;
              try{
                const {profiles:created}=await applianceAction<{profiles:{id:string}[]}>('import',
                  {path:requested,sourceNodeId:node.sourceNodeId,projectRevision:preview.revision},operationId);
                if(requested!==path.value||!field.isConnected)return;
                if(!field.querySelector(`[value="${CSS.escape(created[0].id)}"]`))field.append(new Option(node.name+' · c7200',created[0].id));
                field.value=created[0].id;
                output.textContent=T('ملف الجهاز جاهز لإضافته إلى المختبر','Device profile ready to attach to the Lab');
                await show();
              }catch(error){report(error);}
              finally{prepare.disabled=false;}
            };
            variants.append(prepare);
          }
        }
      };
      const show = async () => {
        const response = await applianceRequest<{profiles:ApplianceProfile[]}>('catalog');
        list.replaceChildren(...response.profiles.map(profile => {
          const item = document.createElement('li');
          item.textContent = [profile.specification.name,profile.specification.variant,profile.engine,profile.availability]
            .filter(Boolean).join(' · ');
          for(const asset of profile.assets.filter(item=>item.externalPath)){
            const recovery=document.createElement('details'),title=document.createElement('summary');
            title.textContent=T('إعادة ربط الوسيط المفقود','Relink missing media');
            const original=document.createElement('div');original.dir='ltr';original.textContent=asset.externalPath;
            const label=document.createElement('label'),replacement=document.createElement('input');
            label.textContent=T('مسار الملف المنقول','Relocated file path');
            replacement.dir='ltr';label.append(replacement);
            const relink=document.createElement('button');relink.type='button';relink.className='btn';
            relink.textContent=T('تحقق وأعد الربط','Verify and relink');
            relink.onclick=async()=>{
              const replacementPath=replacement.value.trim();
              if(!replacementPath){
                output.textContent=T('أدخل مسار الملف المنقول','Enter the relocated file path');
                replacement.focus();return;
              }
              relink.disabled=true;
              const intent={assetId:asset.id,expectedLocator:asset.externalPath,path:replacementPath};
              const key=JSON.stringify(intent),operationId=importOperations.get(key)||crypto.randomUUID();
              importOperations.set(key,operationId);
              try{
                await applianceAction('relink-external-asset',intent,operationId);
                output.textContent=T('تم ربط الوسيط بالمسار الجديد','Media relinked to the new path');
                await show();
              }catch(error){report(error);}
              finally{relink.disabled=false;}
            };
            recovery.append(title,original,label,relink);item.append(recovery);
          }
          return item;
        }));
      };
      const report = error => { output.textContent = String(error.message || error); };
      void show().catch(report);
      engineDetails.ontoggle=async()=>{
        if(!engineDetails.open)return;
        try {
          const {engines}=await applianceRequest<{engines:{name:string;custody?:string;details?:string;reason?:string;availability?:string;executable?:string}[]}>('engines');
          engineDetails.querySelector('ul').replaceChildren(...engines.map(engine=>{
            const item=document.createElement('li');item.dir='auto';
            const custody=engine.custody==='CEP_MANAGED_LOCAL_PACKAGE'?T('حزمة CEP مُدارة','CEP-managed package'):
              engine.custody==='REGISTERED_LOCAL_INSTALLATION'?T('تثبيت محلي مسجّل','Registered local installation'):engine.availability;
            item.textContent=[engine.name,custody,engine.reason||engine.details,engine.executable].filter(Boolean).join(' · ');
            return item;
          }));
        } catch(error){report(error);}
      };
      let sourceObservation=0,catalogPreviewEpoch=0;
      const clearSourceObservation=()=>{
        sourceObservation++;
        sourcePanel.hidden=true;
        sourcePanel.replaceChildren();
      };
      const observeSource=async requested=>{
        clearSourceObservation();
        if(!/\.(vbox|vmx)$/i.test(requested.trim()))return;
        const sequence=sourceObservation;
        sourcePanel.hidden=false;
        sourcePanel.textContent=T('جارٍ قراءة حالة المصدر الأصلي…','Reading original source state…');
        const current=()=>sequence===sourceObservation&&requested===path.value&&form.isConnected;
        const addAccessDiagnosis=()=>{
          const button=document.createElement('button');
          button.type='button';button.className='btn';
          button.textContent=T('تشخيص الوصول إلى المصدر','Diagnose source access');
          const details=document.createElement('div');
          details.dir='auto';
          button.onclick=async()=>{
            if(!current()||button.disabled)return;
            button.disabled=true;
            details.textContent=T('جارٍ فحص الموارد المحددة…','Checking selected resources…');
            try{
              const {diagnosis}=await applianceRequest<{diagnosis:SourceAccessDiagnosis}>('source-access',{path:requested});
              if(!current())return;
              const states={
                SHARING_CONFLICT:T('تعارض مشاركة الملف','File sharing conflict'),
                LOCK_CONFLICT:T('تعارض قفل الملف','File lock conflict'),
                ACCESS_DENIED:T('الوصول مرفوض','Access denied'),
                MISSING:T('مفقود','Missing'),
                READ_SHARE_AVAILABLE_AT_OBSERVATION:T('القراءة المشتركة متاحة وقت الفحص','Read share available at observation'),
                ACCESS_OBSERVATION_UNAVAILABLE:T('تعذر إثبات الوصول','Access observation unavailable'),
                WINDOWS_SHARE_PROVIDER_UNAVAILABLE:T('مزوّد Windows غير متاح','Windows share provider unavailable')
              };
              const rows=diagnosis.resources.map(resource=>{
                const line=document.createElement('li');
                line.textContent=[resource.path,states[resource.access.state]||resource.access.state,
                  resource.advisoryMarker?T('علامة قفل؛ المالك غير مثبت','Advisory marker; owner unestablished'):null,
                  ...(resource.resourceUsers?.processes||[]).map(p=>[T('عملية مرتبطة بالمورد','Resource-associated process'),
                    'PID '+p.pid,p.creationIdentity,p.application,p.identity,p.executable].filter(Boolean).join(' · '))].filter(Boolean).join(' · ');
                return line;
              });
              for(const missing of diagnosis.unresolved){
                const line=document.createElement('li');
                line.textContent=[missing.locator,missing.reason].filter(Boolean).join(' · ');rows.push(line);
              }
              const summary=document.createElement('small');
              summary.textContent=diagnosis.dependencyScope==='DECLARED_SELECTED_RESOURCE_GRAPH'
                ?T('الموارد المعلنة للمصدر المحدد؛ لا يوجد حجز قراءة دائم أو إثبات لقفل مهجور','Selected declared resources; no retained read custody or stale-lock proof')
                :T('بعض اعتماديات المصدر غير محسومة؛ النتائج جزئية','Some source dependencies remain unresolved; partial observation');
              const list=document.createElement('ul');list.append(...rows);
              details.replaceChildren(summary,list);
            }catch(error){if(current())details.textContent=String(error.message||error);}
            finally{if(current())button.disabled=false;}
          };
          sourcePanel.append(button,details);
        };
        try{
          const {source}=await applianceRequest<{source:SourceObservation}>('source-inspect',{path:requested});
          if(!current())return;
          const states={
            poweroff:T('متوقف','Powered off'),saved:T('حالة محفوظة','Saved execution state'),
            running:T('قيد التشغيل','Running'),paused:T('متوقف مؤقتًا','Live paused'),
            aborted:T('توقف غير سليم','Aborted'),'aborted-saved':T('حالة محفوظة بعد توقف غير سليم','Aborted with saved state'),
            RUNNING_OR_PAUSED:T('مدرج لدى المزوّد كجهاز قيد التشغيل أو الإيقاف المؤقت','Listed by provider as running or paused'),
            NOT_LISTED_AS_RUNNING:T('غير مدرج كجهاز قيد التشغيل · الحالة الدقيقة غير مثبتة','Not listed as running · exact state unestablished'),
            UNOBSERVED:T('حالة التشغيل غير مثبتة','Runtime state unobserved'),
            UNKNOWN:T('حالة غير معروفة','Unknown state')
          };
          const saved={
            NONE_REFERENCED:T('لا يوجد مرجع لحالة محفوظة','No saved-state reference'),
            REFERENCED_FILE_PRESENT:T('ملف الحالة المشار إليه موجود','Referenced state file present'),
            REFERENCED_FILE_MISSING:T('ملف الحالة المشار إليه مفقود','Referenced state file missing'),
            REFERENCE_UNRESOLVED:T('مسار الحالة غير محسوم','Saved-state reference unresolved')
          };
          const line=document.createElement('small');
          line.dir='auto';
          line.textContent=[source.provider==='virtualbox'?'VirtualBox':'VMware',states[source.runtime]||source.rawProviderState||source.runtime,
            saved[source.savedState?.status],source.savedState?.reference,
            T('اتساق إغلاق الضيف وملكية الأقفال غير مثبتين','Guest shutdown consistency and lock ownership not established'),
            source.providerStatus==='UNAVAILABLE'?source.reason:source.sessionReason,
            source.shutdownUnavailable==='APPLIANCE_SOURCE_ATOMIC_SAVED_RESUME_UNAVAILABLE'
              ?T('الاستئناف المضمون من الذاكرة المحفوظة غير متاح','Guaranteed resume from saved memory is unavailable')
              :source.shutdownUnavailable==='APPLIANCE_SOURCE_ACPI_UNAVAILABLE'
                ?T('إغلاق الضيف عبر ACPI غير متاح','Guest shutdown through ACPI is unavailable'):source.shutdownUnavailable
          ].filter(Boolean).join(' · ');
          sourcePanel.replaceChildren(line);
          if(source.providerSession){
            const sessionLine=document.createElement('small');
            sessionLine.dir='auto';
            const session=source.providerSession;
            sessionLine.textContent=[T('جلسة المزوّد','Provider session'),session.sessionState,
              session.sessionPID?('PID '+session.sessionPID):null,session.sessionName,
              session.processObservation?.executable,
              session.processObservation?.creationIdentity,
              T('ليست إثباتًا لمالك قفل ملف القرص','Not proof of a disk-file lock holder')].filter(Boolean).join(' · ');
            sourcePanel.append(document.createElement('br'),sessionLine);
          }
          const sourceActions=source.pendingShutdown?['source-resume-shutdown']:source.sourceActions||[];
          for(const kind of sourceActions){
            if(kind!=='source-discard-state'&&kind!=='source-resume-shutdown')continue;
            const discard=kind==='source-discard-state';
            const button=document.createElement('button');
            button.type='button';
            button.className='btn';
            button.textContent=source.pendingShutdown?T('تحقق من إغلاق المصدر','Check source shutdown'):
              discard?T('التخلص من الحالة المحفوظة','Discard Suspended State'):
              source.runtime==='paused'?T('استئناف المصدر الأصلي وإغلاقه','Resume and shut down original source'):
                T('إغلاق المصدر الأصلي','Shut down original source');
            button.title=discard
              ?T('يفصل الذاكرة المحفوظة عن الجهاز الأصلي ويُبقي الملف للاستعادة الممكنة','Detach saved memory from the original machine and retain the file for possible recovery')
              :T('يرسل طلب إغلاق إلى الضيف في الجهاز الأصلي','Request guest shutdown on the original machine');
            const intent={path:requested,sourceToken:source.pendingShutdown?.sourceToken||source.sourceToken};
            const key=JSON.stringify([kind,intent]);
            button.onclick=async()=>{
              if(!current()||button.disabled)return;
              const actionButtons=Array.from(sourcePanel.querySelectorAll('button'));
              actionButtons.forEach(control=>{control.disabled=true;});
              commit.hidden=true;catalogPreviewEpoch++;previewPath=null;descriptorDigest=undefined;
              const operationId=source.pendingShutdown?.operationId||importOperations.get(key)||crypto.randomUUID();
              importOperations.set(key,operationId);
              output.textContent=T('جارٍ تنفيذ إجراء المصدر الأصلي…','Original source operation in progress…');
              const cancel=document.createElement('button');
              cancel.type='button';cancel.className='btn';
              cancel.textContent=T('إلغاء الانتظار','Cancel wait');
              cancel.onclick=async()=>{
                if(!current())return;
                cancel.disabled=true;
                try{await applianceRequest('cancel',{operationId});}
                catch(error){if(current())output.textContent=String(error.message||error);}
              };
              sourcePanel.append(cancel);
              try{
                await applianceAction(kind,intent,operationId);
                if(!current())return;
                output.textContent=discard?T('أُزيل ارتباط الحالة المحفوظة وبقي ملفها','Saved state detached; its file was retained'):
                  T('أكد المزوّد توقف المصدر الأصلي','The provider confirmed the original source powered off');
                previewPath=null;descriptorDigest=undefined;
                await observeSource(requested);
              }catch(error){
                if(current()){output.textContent=String(error.message||error);actionButtons.forEach(control=>{control.disabled=false;});}
              }finally{cancel.remove();}
            };
            sourcePanel.append(button);
          }
          addAccessDiagnosis();
        }catch(error){if(current()){sourcePanel.textContent=String(error.message||error);addAccessDiagnosis();}}
      };
      const invalidatePreview=()=>{catalogPreviewEpoch++;previewPath=null;descriptorDigest=undefined;projectPreview=null;portablePreview=null;commit.hidden=true;renderVariants({});clearSourceObservation();};
      path.oninput=()=>{firmware.value='';firmwareLabel.hidden=true;hardware.value='';hardwareLabel.hidden=true;invalidatePreview();};
      const refreshHardwarePreview=()=>{invalidatePreview();form.requestSubmit();};
      firmware.onchange=()=>{if(firmware.value==='uefi')hardware.value='';refreshHardwarePreview();};
      hardware.onchange=refreshHardwarePreview;
      form.onsubmit = async event => {
        event.preventDefault();
        const requested = path.value;
        const options=selectedHardware(),previewEpoch=++catalogPreviewEpoch;
        const current=()=>previewEpoch===catalogPreviewEpoch&&requested===path.value&&form.isConnected;
        commit.hidden = true;
        void observeSource(requested);
        try {
          const {preview}=await applianceRequest<{preview:any}>('preview',{path:requested,options});
          if(!current())return;
          previewPath = requested;
          descriptorDigest = preview.descriptorDigest;
          projectPreview = preview.project ? preview : null;
          portablePreview = preview.format==='cep-native-lab' ? preview : null;
          renderVariants(preview);
          if(preview.project)await renderProject(preview,requested);
          if(!current())return;
          firmwareLabel.hidden=preview.engine!=='qemu'||Boolean(preview.variants);
          hardwareLabel.hidden=!['qcow2','raw'].includes(preview.format)||preview.engine!=='qemu'||preview.profile?.firmware==='uefi';
          (form.elements.namedItem('managed') as HTMLInputElement).disabled=preview.requiresManaged===true;
          output.textContent = portablePreview ? preview.bundle.title+' · '+preview.bundle.devices.map(device=>device.name).join(' · ') :
            preview.project ? preview.project.name + ' · ' + preview.project.nodes.length + ' nodes' :
            [preview.name,preview.engine,preview.profile?.memMiB && preview.profile.memMiB + ' MiB'].filter(Boolean).join(' · ');
          const state = preview.sourceState;
          const locked = state?.route === 'RESOLVE_SELECTED_SOURCE_LOCK';
          if (locked) output.textContent = T('قفل على المصدر المحدد يتطلب التحقق من مالكه','The selected source has a lock whose owner needs to be resolved') + ' · ' + state.locks.join(', ');
          else if (state?.reference) output.textContent = T('استيراد نسخة مستقلة من الأقراص · تبقى الجلسة المحفوظة في المصدر',
            'Import an independent disk copy · Saved session stays with the source') + ' · ' + state.reference;
          commit.hidden = locked;
        } catch (error) { if(current())report(error); }
      };
      commit.onclick = async () => {
        if (previewPath !== path.value) return;
        const chosen = previewPath;
        commit.disabled = true;
        try {
          output.textContent = T('جارٍ الاستيراد…','Importing…');
          if (portablePreview||projectPreview) {
            let imported:{id:string};
            if(portablePreview){
              const manifestDigest=portablePreview.manifestDigest;
              const intent={path:chosen,manifestDigest},key=JSON.stringify(intent);
              const operationId=importOperations.get(key)||crypto.randomUUID();
              importOperations.set(key,operationId);
              const {commitPortableNativeLab}=await import('../../adapters/portable-native-lab.js');
              const receipt=await applianceAction<import('../../adapters/portable-native-lab.js').PortableNativeLabImport>('import-lab',intent,operationId);
              imported=await commitPortableNativeLab(receipt,operationId);
            }else{
            const {preview} = await applianceRequest<{preview:any}>('preview',{path:chosen});
            if (preview.revision !== projectPreview.revision) throw Error('GNS3_PROJECT_CHANGED_REVIEW_AGAIN');
            const {commitGns3Lab} = await import('../../adapters/native-gns3-lab.js');
            const mode=(form.elements.namedItem('projectMode') as HTMLSelectElement).value as 'reuse'|'copy'|'update';
            const targetId=(form.elements.namedItem('projectTarget') as HTMLInputElement).value.trim();
            const profiles=Object.fromEntries([...projectProfiles].filter(([,choice])=>choice.value).map(([id,choice])=>[id,choice.value]));
            imported = await commitGns3Lab(preview,{mode,targetId,profiles});
            }
            const link = document.createElement('a');
            link.href = '?surface=labs&labStateId=' + encodeURIComponent(imported.id);
            link.textContent = T('فتح المختبر المستورد','Open imported Lab');
            output.replaceChildren(link);
          } else {
            const managedField=form.elements.namedItem('managed') as HTMLInputElement;
            const intent={path:chosen,managed:managedField.disabled||managedField.checked,
              ...(Object.keys(selectedHardware()).length?{options:selectedHardware()}:{}),
              ...(descriptorDigest ? {descriptorDigest} : {}),
              ...(selectedVariant?{variant:selectedVariant,media:Object.fromEntries([...imageSlots].map(([slot,field])=>[slot,field.value]))}:{})};
            const key=JSON.stringify(intent), operationId=importOperations.get(key)||crypto.randomUUID();
            importOperations.set(key,operationId);
            await applianceAction('import',intent,operationId);
            output.textContent = T('اكتمل الاستيراد','Import complete');
            await show();
          }
        } catch (error) { report(error); }
        finally { commit.disabled = false; }
      };
      form.querySelector('[data-appliance-vpcs]').addEventListener('click', () => {
        void applianceAction('vpcs-profile').then(show).catch(report);
      });
      form.querySelector('[data-appliance-docker]').addEventListener('click', () => {
        const fields=new FormData(form);
        void applianceAction('docker-profile',{imageId:String(fields.get('dockerImage')||'').trim(),
          relayImageId:String(fields.get('dockerRelay')||'').trim()||undefined}).then(show).catch(report);
      });
    },
  });
}

type Wire = {id:string;revision:number;kind:string;ports:Array<{id:string;attached:boolean}>;capture?:{path:string;packets:number}};
type CaptureSummary = {id:string;linkId:string;packets:number;digest:string;finishedAt:string;state:string};

async function showApplianceCapture(viewer:HTMLElement,query:string,id:string) {
  const receiptQuery=query+'&operationId='+encodeURIComponent(id);
  const {packets,capture}=await applianceRequest<{packets:string[][];capture:{digest:string}}>('capture'+receiptQuery);
  if(!viewer.isConnected)return;
  const filter=document.createElement('input'),table=document.createElement('table'),header=table.createTHead().insertRow();
  const detail=document.createElement('dl'),download=document.createElement('a');
  filter.type='search';filter.setAttribute('aria-label',T('تصفية الحزم المعروضة','Filter displayed packets'));
  download.href=applianceEndpoint('capture-file'+receiptQuery);download.download='cep-capture-'+capture.digest.slice(0,16)+'.pcap';
  download.textContent=T('تنزيل PCAP','Download PCAP');
  const names=[T('الإطار','Frame'),T('الوقت','Time'),T('الحجم','Bytes'),T('المصدر','Source MAC'),
    T('الوجهة','Destination MAC'),'VLAN',T('عنوان المصدر','Source IP'),T('عنوان الوجهة','Destination IP'),T('البروتوكول','Protocol')];
  for(const name of names){const cell=document.createElement('th');cell.scope='col';cell.textContent=name;header.append(cell);}
  const body=table.createTBody(),scroll=document.createElement('div');
  scroll.className='cep-appliance-packet-table';scroll.tabIndex=0;scroll.append(table);
  detail.className='cep-appliance-packet-detail';
  detail.tabIndex=-1;detail.setAttribute('aria-label',T('الحزمة المحددة','Selected packet'));
  const selectPacket=(packet:string[])=>{
    detail.replaceChildren();
    names.forEach((name,index)=>{
      const label=document.createElement('dt'),value=document.createElement('dd');
      label.textContent=name;value.textContent=packet[index]||'—';detail.append(label,value);
    });
    detail.focus({preventScroll:true});
  };
  const draw=()=>{
    const search=filter.value.trim().toLowerCase();
    body.replaceChildren();detail.replaceChildren();
    for(const packet of packets){
      if(search&&!packet.some(value=>value.toLowerCase().includes(search)))continue;
      const row=body.insertRow(),button=document.createElement('button');
      button.type='button';button.className='btn';button.textContent=packet[0];
      button.setAttribute('aria-label',T('عرض الإطار','Inspect frame')+' '+packet[0]);
      button.onclick=()=>selectPacket(packet);row.insertCell().append(button);
      for(let index=1;index<names.length;index++)row.insertCell().textContent=packet[index]||'—';
    }
  };
  filter.oninput=draw;draw();viewer.replaceChildren(filter,download,detail,scroll);
}

export function openApplianceCapture(workspace,invoker,runId:string,operationId:string) {
  workspace.picker(T('التقاط الشبكة','Network capture'),'<section data-appliance-capture-viewer aria-live="polite"></section>',{
    invoker,onMount:root=>{
      const viewer=root.querySelector('[data-appliance-capture-viewer]');
      const query='?'+new URLSearchParams({runId});
      void showApplianceCapture(viewer,query,operationId).catch(error=>{
        if(viewer.isConnected)viewer.textContent=String(error.message||error);
      });
    },
  });
}

export async function openApplianceDisks(workspace,invoker,runId:string,instanceId?:string) {
  const query='?'+new URLSearchParams({runId});
  const {instances}=await applianceRequest<{instances:DeviceInstance[]}>('devices'+query);
  const eligible=instances.filter(item=>(item.capabilities.diskCopy||item.capabilities.diskSetClone)&&(!instanceId||instanceId===item.id));
  workspace.picker(T('أقراص الأجهزة المتوقفة','Stopped device disks'),
    '<div data-appliance-disks><output role="status"></output><div data-disk-details></div></div>',{
    invoker,onMount:root=>{
      const panel=root.querySelector('[data-appliance-disks]'),output=panel.querySelector('output');
      const diskDetails=panel.querySelector('[data-disk-details]');
      if(!eligible.length){output.textContent=T('لا يوجد قرص متوقف مدعوم في هذا التشغيل.','This Run has no supported stopped disk.');return;}
      for(const device of eligible){
        const row=document.createElement('section'),label=document.createElement('label'),name=document.createElement('input');
        row.style.cssText='display:grid;gap:.4rem;min-inline-size:0;padding-block:.35rem';
        label.style.cssText='display:grid;gap:.25rem;min-inline-size:0';
        label.textContent=device.name;name.type='text';name.maxLength=180;name.value=device.name+T(' نسخة',' copy');
        name.setAttribute('aria-label',T('اسم ملف الجهاز الجديد','New appliance profile name'));label.append(name);row.append(label);
        const actions=document.createElement('div');
        actions.style.cssText='display:flex;flex-wrap:wrap;gap:.25rem';
        row.append(actions);
        const command={runId,instanceId:device.id,expectedRevision:device.revision};
        const add=(label:string,work:()=>Promise<void>)=>{
          const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=label;
          button.onclick=async()=>{
            const controls=[...row.querySelectorAll('button')];controls.forEach(item=>{item.disabled=true;});
            try{await work();}catch(error){output.textContent=String(error.message||error);}
            finally{controls.forEach(item=>{item.disabled=false;});}
          };actions.append(button);
        };
        const cloneOperations=new Map<string,string>();
        add(T('فحص الأقراص','Inspect disks'),async()=>{
          const receipt=await applianceAction<{disks:{slot:number;format:string;virtualBytes:number;allocatedBytes:number;dirty:boolean}[];
            storage:{availableBytes:string}}>('inspect-disks',command);
          const details=document.createElement('ul');
          const size=(bytes:number)=>new Intl.NumberFormat(undefined,{maximumFractionDigits:1,style:'unit',unit:'megabyte'}).format(bytes/1e6);
          for(const disk of receipt.disks){
            const item=document.createElement('li');
            item.textContent=T('القرص ','Disk ')+(disk.slot+1)+' · '+disk.format+' · '+size(disk.virtualBytes)+' · '+
              T('المساحة المخصصة ','Allocated ')+size(disk.allocatedBytes)+(disk.dirty?' · '+T('يتطلب مراجعة','Needs review'):'');
            details.append(item);
          }
          const free=document.createElement('p');
          free.textContent=T('المساحة المتاحة ','Available storage ')+size(Number(receipt.storage.availableBytes));
          diskDetails.replaceChildren(details,free);
          output.textContent=T('اكتمل فحص الأقراص','Disk inspection completed');
        });
        add(device.capabilities.diskSetClone?T('إنشاء ملف من نسخة مستقلة لمجموعة الأقراص','Create profile from an independent disk set'):
          T('إنشاء ملف من نسخة قرص مستقلة','Create profile from full disk copy'),async()=>{
          const intent=name.value.trim(),operationId=cloneOperations.get(intent)||crypto.randomUUID();
          cloneOperations.set(intent,operationId);
          const receipt=await applianceAction<{profile:{id:string}}>('clone-disk',{...command,name:intent},operationId);
          output.textContent=T('أُنشئ ملف الجهاز','Appliance profile created')+' · '+receipt.profile.id;
        });
        if(device.capabilities.diskCopy)add(T('تجهيز تنزيل QCOW2','Prepare QCOW2 download'),async()=>{
          const receipt=await applianceAction<{operationId:string;disk:{digest:string}}>('export-disk',command);
          const download=document.createElement('a');
          download.href=applianceEndpoint('disk-file?'+new URLSearchParams({runId,operationId:receipt.operationId}));
          download.textContent=T('تنزيل القرص','Download disk')+' · '+receipt.disk.digest.slice(0,8);
          output.replaceChildren(download);
        });
        panel.insertBefore(row,output);
        if(!device.capabilities.diskCopy)continue;
        const checkpointQuery=new URLSearchParams({runId,instanceId:device.id});
        const select=document.createElement('select'),checkpointLabel=document.createElement('label');
        checkpointLabel.style.cssText='display:grid;gap:.25rem;min-inline-size:0';
        select.style.maxInlineSize='100%';
        checkpointLabel.textContent=T('نقطة حفظ القرص','Disk checkpoint');
        checkpointLabel.append(select);row.insertBefore(checkpointLabel,actions);
        const refreshCheckpoints=async(preferred=select.value)=>{
          const {snapshots}=await applianceRequest<{snapshots:{id:string;operationId:string;createdAt:string}[]}>('snapshots?'+checkpointQuery);
          select.replaceChildren(new Option(T('اختر نقطة حفظ','Choose checkpoint'),''));
          for(const snapshot of snapshots)select.append(new Option(snapshot.createdAt+' · '+snapshot.id.slice(-8),snapshot.operationId));
          if(snapshots.some(snapshot=>snapshot.operationId===preferred))select.value=preferred;
        };
        const operations=new Map<string,string>();
        const operationFor=(kind:string,...intent:unknown[])=>{
          const key=JSON.stringify([kind,command.expectedRevision,...intent]);
          const id=operations.get(key)||crypto.randomUUID();
          operations.set(key,id);
          return id;
        };
        add(T('إنشاء نقطة حفظ للقرص','Create disk checkpoint'),async()=>{
          const id=operationFor('snapshot');
          const receipt=await applianceAction<{instance:DeviceInstance;snapshot:{id:string}}>('snapshot',command,id);
          command.expectedRevision=receipt.instance.revision;
          await refreshCheckpoints(id);
          output.textContent=T('حُفظت نقطة القرص','Disk checkpoint saved')+' · '+receipt.snapshot.id;
        });
        add(T('استعادة نقطة القرص','Restore disk checkpoint'),async()=>{
          if(!select.value)throw Error('APPLIANCE_DISK_SNAPSHOT_REQUIRED');
          const id=operationFor('restore-snapshot',select.value);
          const receipt=await applianceAction<{instance:DeviceInstance;recoverySnapshot:string}>('restore-snapshot',
            {...command,snapshotOperationId:select.value},id);
          command.expectedRevision=receipt.instance.revision;
          output.textContent=T('استُعيد القرص. نقطة الاسترداد السابقة','Disk restored. Previous state recovery point')+' · '+receipt.recoverySnapshot;
        });
        add(T('نسخة مرتبطة بنقطة الحفظ','Create linked checkpoint clone'),async()=>{
          if(!select.value)throw Error('APPLIANCE_DISK_SNAPSHOT_REQUIRED');
          const id=operationFor('clone-snapshot',select.value,name.value.trim());
          const receipt=await applianceAction<{profile:{id:string}}>('clone-snapshot',
            {...command,name:name.value.trim(),snapshotOperationId:select.value},id);
          output.textContent=T('أُنشئ ملف الجهاز','Appliance profile created')+' · '+receipt.profile.id;
        });
        void refreshCheckpoints().catch(error=>{
          if(row.isConnected&&error.status!==404)output.textContent=String(error.message||error);
        });
      }
    },
  });
}

export async function openApplianceNetwork(workspace,invoker,source) {
  const anchor=invoker||document.activeElement;
  const query = '?runId=' + encodeURIComponent(source.runId);
  const {instances} = await applianceRequest<{instances:DeviceInstance[]}>('devices' + query);
  const ports = instances.flatMap(instance => instance.ports.map(port => ({
    key:instance.id + '/' + port.id, instanceId:instance.id,portId:port.id,label:instance.name + ' · ' + port.label,
  })));
  workspace.picker(T('منافذ التشغيل','Run ports'),'<form data-appliance-network><div data-appliance-wire></div><output role="status"></output></form>',{
    invoker:anchor,onMount:root => {
      const form:HTMLFormElement = root.querySelector('form[data-appliance-network]');
      const tools = form.querySelector('[data-appliance-wire]');
      const output = form.querySelector('output');
      const viewer = document.createElement('section');
      viewer.dataset.applianceCaptureViewer='true';
      form.append(viewer);
      let busy = false;
      const keepReachable=()=>{
        if(root.isConnected&&!root.hidden&&!root.dataset.pickerMoved&&anchor?.isConnected){
          workspace.actionPresentation.placeAnchored(root,anchor.getBoundingClientRect());
        }
      };
      let selectedCaptureId='';
      const viewCapture=async(id:string)=>{
        await showApplianceCapture(viewer,query,id);
        selectedCaptureId=id;
        keepReachable();
      };
      const render = async () => {
        const [{links},{captures}]=await Promise.all([
          applianceRequest<{links:Wire[]}>('links'+query),
          applianceRequest<{captures:CaptureSummary[]}>('captures'+query),
        ]);
        if (!form.isConnected) return;
        tools.replaceChildren();
        const makeButton = (container:Element,text:string,work:()=>Promise<void>) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'btn';
          button.textContent = text;
          button.onclick = async () => {
            if(busy)return;
            busy=true;button.disabled=true;
            try{await work();await render();}
            catch(error){output.textContent=String(error.message||error);}
            finally{busy=false;button.disabled=false;}
          };
          container.append(button);
        };
        const busyPorts = new Set(links.flatMap(link => link.ports.map(port => port.id)));
        const select = (name:string) => {
          const dropdown = document.createElement('select');
          dropdown.setAttribute('aria-label',name);
          dropdown.append(new Option(name,''));
          for (const port of ports) {
            const option = new Option(port.label,port.key);
            option.disabled = busyPorts.has(port.key);
            dropdown.append(option);
          }
          tools.append(dropdown);
          return dropdown;
        };
        const left = select(T('المنفذ الأول','First port')), right = select(T('المنفذ الثاني','Second port'));
        makeButton(tools,T('توصيل المنفذين','Connect ports'),async () => {
          const endpoints = [left.value,right.value].map(value=>ports.find(port=>port.key===value));
          if (!endpoints[0] || !endpoints[1] || endpoints[0] === endpoints[1]) throw Error('APPLIANCE_EXACT_PORT_PAIR_REQUIRED');
          await applianceAction('connect',{runId:source.runId,kind:'cable',linkId:'wire-'+crypto.randomUUID(),
            endpoints:endpoints.map(({instanceId,portId})=>({instanceId,portId}))});
        });
        for(const link of links){
          const row = document.createElement('section');
          const name = document.createElement('p');
          name.textContent = link.ports.map(port=>ports.find(candidate=>candidate.key===port.id)?.label||port.id).join(' ↔ ');
          row.append(name);
          const command = {runId:source.runId,linkId:link.id,expectedRevision:link.revision};
          makeButton(row,link.capture?T('إنهاء الالتقاط','Finish capture'):T('التقاط الحزم','Capture packets'),async()=>{
            const receipt=await applianceAction<{operationId:string;capture:{path:string;packets:number}}>(link.capture?'capture-stop':'capture-start',command);
            output.textContent=receipt.capture.path+(link.capture?' · '+receipt.capture.packets:'');
            if(link.capture)await viewCapture(receipt.operationId);
          });
          if(link.capture)makeButton(row,T('إلغاء الالتقاط','Cancel capture'),async()=>{
            await applianceAction('capture-cancel',command);
            output.textContent=T('أُلغي الالتقاط','Capture cancelled');
          });
          if(!link.capture)makeButton(row,T('فصل الكابل','Disconnect cable'),async()=>{await applianceAction('disconnect',command);});
          tools.append(row);
        }
        if(captures.length){
          const history=document.createElement('select');
          history.setAttribute('aria-label',T('التقاطات التشغيل','Run captures'));
          history.append(new Option(T('اختر التقاطًا','Choose a capture'),''));
          for(const capture of captures){
            history.append(new Option([new Date(capture.finishedAt).toLocaleString(),capture.packets,capture.digest.slice(0,8),
              capture.state==='COMPLETE'?null:capture.state].filter(value=>value!==null).join(' · '),capture.id));
          }
          history.value=selectedCaptureId;
          tools.append(history);
          makeButton(tools,T('عرض الالتقاط','View capture'),async()=>{
            if(!history.value)throw Error('APPLIANCE_CAPTURE_IDENTITY_REQUIRED');
            await viewCapture(history.value);
          });
        }
        keepReachable();
      };
      void render().catch(error=>{output.textContent=String(error.message||error);});
    }
  });
}
