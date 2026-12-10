import {DomainWorkingStateClient,bindDomainWorkingPersistence} from '../../adapters/persistence/domain-state-client.js';
const copy={en:{title:'Versioned policy and governed assessment',owner:'Workspace owner',policy:'Policy ref (id@version)',capability:'Capability',criteria:'Pinned criterion refs',rule:'Evaluation rule',choose:'Choose explicitly',all:'All pinned criteria satisfied by accepted Reviews',saveInput:'Save working input',cancelInput:'Cancel unsaved input',define:'Save immutable policy',id:'Assessment ID',subject:'Evidence subject',reviews:'Closed Review IDs',evaluate:'Evaluate exact governed basis',refresh:'Refresh canonical state',unavailable:'Enroll the workspace owner in Evidence before defining a policy.',refreshed:'Canonical state refreshed',inputSaved:'Working input saved and read back',cancelled:'Working input cancelled; recovery preserved',saved:'Committed and read back',error:'Not committed'},ar:{title:'السياسة ذات النسخة والتقييم المنضبط',owner:'مالك مساحة العمل',policy:'مرجع السياسة (المعرّف @ النسخة)',capability:'القدرة',criteria:'مراجع المعايير المثبتة',rule:'قاعدة التقييم',choose:'اختر صراحةً',all:'استيفاء جميع المعايير المثبتة بمراجعات مقبولة',saveInput:'حفظ مدخلات العمل',cancelInput:'إلغاء المدخلات غير المحفوظة',define:'حفظ سياسة ثابتة',id:'معرّف التقييم',subject:'صاحب الأدلة',reviews:'معرّفات المراجعات المغلقة',evaluate:'تقييم الأساس المنضبط الدقيق',refresh:'تحديث الحالة المعتمدة',unavailable:'سجّل مالك مساحة العمل في الأدلة قبل تعريف السياسة.',refreshed:'تم تحديث الحالة المعتمدة',inputSaved:'تم حفظ مدخلات العمل والتحقق من القراءة',cancelled:'تم إلغاء مدخلات العمل وحفظ نقطة استرداد',saved:'تم الحفظ والتحقق من القراءة',error:'لم يتم الحفظ'}};
export async function mountMasteryProviderControls(stage            ,binding    ,onRefresh         ){
 const box=document.createElement('details');box.className='m0-domain-nav';box.open=true;box.dataset.masteryProviderControls='true';
 box.innerHTML=`<summary data-master-copy="title"></summary><p data-master-owner-status role="status"></p><div class="m0-field-grid">${['owner','policy','capability','criteria','id','subject','reviews'].map(key=>`<label><span data-master-copy="${key}"></span><input data-master-field="${key}" dir="auto" ${key==='owner'?'readonly':''}></label>`).join('')}<label><span data-master-copy="rule"></span><select data-master-field="rule"><option value="" data-master-copy="choose"></option><option value="ALL_PINNED_CRITERIA_ACCEPTED" data-master-copy="all"></option></select></label></div><div class="m0-command-strip">${['saveInput','cancelInput','define','evaluate','refresh'].map(key=>`<button type="button" class="btn" data-master-action="${key}" data-master-copy="${key}"></button>`).join('')}</div><output data-master-result aria-live="polite" dir="auto"></output>`;
 stage.querySelector('[data-r6-workbench]')?.append(box);
 const field=(key       )=>box.querySelector                                    (`[data-master-field="${key}"]`) ,out=box.querySelector                   ('[data-master-result]') ;
 const keys=['policy','capability','criteria','id','subject','reviews','rule'];
 let inputState    =Object.fromEntries(keys.map(key=>[key,'']));
 const inputOwner={owner:'MasteryPolicyWorkingInput',workingState:()=>({schema:'cep.mastery.policy-input.v1',fields:structuredClone(inputState),canonicalMutation:false}),restoreWorkingState:(payload    )=>{if(payload?.schema!=='cep.mastery.policy-input.v1'||payload.canonicalMutation!==false||Object.keys(payload.fields||{}).length!==keys.length||keys.some(key=>typeof payload.fields[key]!=='string'))throw Error('MASTERY_WORKING_INPUT_INVALID');inputState=structuredClone(payload.fields);for(const key of keys)field(key).value=inputState[key];},edit:(key       ,value       )=>{inputState[key]=value;}};
 const client=new DomainWorkingStateClient('mastery');let inputStatus='';
 // Bind typing before asynchronous hydration; merge only untouched saved fields.
 const editedDuringHydration=new Set        ();let hydrating=true;
 for(const key of keys)field(key).addEventListener('input',()=>{if(hydrating)editedDuringHydration.add(key);inputOwner.edit(key,field(key).value);});
 const emptySnapshot=inputOwner.workingState();
 try{const restored=await client.readWorking('policy-input',{emptySnapshot:()=>emptySnapshot});if(restored.payload){
  const payload=structuredClone(restored.payload);
  for(const key of editedDuringHydration)if(payload.fields)payload.fields[key]=inputState[key];
  inputOwner.restoreWorkingState(payload);
 }}catch(error){inputStatus=String((error         ).message);}
 hydrating=false;
 const working=bindDomainWorkingPersistence({adapter:inputOwner,client,stateId:'policy-input',mutations:['edit']});
 if(editedDuringHydration.size)working.changed();
 let pending=false;
 const language=()=>document.documentElement.lang==='en'?'en':'ar';
 const render=()=>{const words=copy[language()];for(const node of box.querySelectorAll             ('[data-master-copy]'))node.textContent=words[node.dataset.masterCopy ];const owner=binding.catalog()?.owner?.identity;field('owner').value=owner||'';box.querySelector             ('[data-master-owner-status]') .textContent=owner?'':words.unavailable;for(const action of ['saveInput','cancelInput','define','evaluate','refresh'])box.querySelector                   (`[data-master-action="${action}"]`) .disabled=pending||(['define','evaluate'].includes(action)&&!owner);};
 const list=(key       )=>field(key).value.split(',').map(x=>x.trim()).filter(Boolean);
 const run=async(action       )=>{
  if(pending)return;pending=true;render();
  try{let receipt    ;const actorIdentity=field('owner').value;
   if(action==='define')receipt=await binding.policy({ref:field('policy').value.trim(),capability:field('capability').value.trim(),criteriaRefs:list('criteria'),rule:field('rule').value,actorIdentity});
   else if(action==='saveInput'){receipt=await working.save();if(receipt.ok!==true)throw Error(receipt.code);}else if(action==='cancelInput'){receipt=await working.cancelWorking();}else if(action==='evaluate'){const id=field('id').value.trim(),current=binding.catalog().records.find((r    )=>r.id===id);receipt=await binding.evaluate({id,subject:field('subject').value.trim(),policyRef:field('policy').value.trim(),reviewIds:list('reviews'),expectedRevision:current?.storageRevision||0,operationId:globalThis.crypto.randomUUID(),actorIdentity});}
   else{await binding.refresh();receipt={ok:true,readback:true};}
   out.textContent=(action==='refresh'?copy[language()].refreshed:action==='saveInput'?copy[language()].inputSaved:action==='cancelInput'?copy[language()].cancelled:copy[language()].saved)+(receipt.record?` · ${receipt.record.id}@${receipt.record.revisionId}`:receipt.policy?` · ${receipt.policy.ref}`:'');onRefresh();
  }catch(error){out.textContent=copy[language()].error+' · '+String((error         )?.message||error);}
  finally{pending=false;render();}
 };
 for(const action of ['saveInput','cancelInput','define','evaluate','refresh'])box.querySelector                   (`[data-master-action="${action}"]`) .onclick=()=>run(action);
 const observer=new MutationObserver(()=>render());observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});render();if(inputStatus)out.textContent=inputStatus;return {render,working,dispose:()=>{working.dispose();observer.disconnect();}};
}
