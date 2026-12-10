export async function runR03Preferences({run,call,navigate,seedStructuredPair}){
 const seed=await run(seedStructuredPair);
 await navigate('library',seed.library);
 const settings=await run(async()=>{
  const f=window.CEPFoundation,p=f.preferences,w=f.wave4Assembly,k=f.wave3Assembly.inputOwner,b=f.commandBus;
  const pause=ms=>new Promise(r=>setTimeout(r,ms)),wait=async(fn,name)=>{for(let i=0;i<200;i++){if(await fn())return;await pause(20);}throw Error(name)};
  const check=(n,v,d)=>{if(!v)throw Error(n+':'+JSON.stringify(d));};
  const select=()=>document.querySelector('[data-settings-shortcut-command]');
  const custom=()=>{const slot=document.querySelector('[data-settings-customization]');if(!slot)throw Error('CUSTOMIZATION_CONTROL_MISSING');const group=slot.closest('details[data-settings-group]');if(group)group.open=true;const section=slot.closest('[data-settings-section]'),button=section?.querySelector('[data-settings-disclosure]');if(section&&section.dataset.open!=='true'&&button)button.click();return document.querySelector('[data-settings-customization]');};
  const action=id=>document.querySelector('[data-settings-custom-action="'+id+'"]');
  const field=sel=>document.querySelector(sel);
  await b.execute('foundation.settings',{route:'r03-settings-ui'});await wait(()=>document.querySelector('[data-settings-customization]'),'SETTINGS_MOUNT');
  custom();
  const eligible=[...new Set(k.bindings().map(x=>x.commandId))].sort(),options=[...select().options].map(x=>x.value).sort();
  check('REAL_REGISTRY_EXACT',eligible.length>1&&JSON.stringify(options)===JSON.stringify(eligible)&&eligible.every(id=>b.commands.has(id)),{eligible,options});
  const used=new Set(k.bindings().map(x=>x.chord)),command='foundation.palette',chord=['Ctrl+Alt+Shift+KeyY','Ctrl+Alt+Shift+KeyU','Ctrl+Alt+Shift+KeyM'].find(c=>!used.has(c));check('FREE_REGISTERED_CHORD',Boolean(chord)&&eligible.includes(command),{eligible});
  const bind=async(id,value)=>{custom();const s=select();s.value=id;s.dispatchEvent(new Event('change',{bubbles:true}));field('[data-settings-shortcut-chord]').value=value;const old=action('settings.shortcuts.rebind');old.click();await wait(()=>!old.isConnected||!old.disabled,'REBIND_UI_SETTLEMENT');await p.flush();};
  await bind(command,chord);check('CUSTOM_BINDING_DURABLE',p.keybindings[command]===chord&&k.bindings().some(x=>x.commandId===command&&x.chord===chord),p.keybindings);
  const other=k.bindings().find(x=>x.commandId!==command).commandId,prior=JSON.stringify(p.keybindings);await bind(other,chord);check('COLLISION_REJECTED_WITHOUT_MUTATION',JSON.stringify(p.keybindings)===prior&&k.bindings().filter(x=>x.chord===chord).every(x=>x.commandId===command),p.keybindings);
  const initial=Object.keys(p.profiles).length;
  let lastId=null;
  for(let i=0;i<35;i++){custom();const title='UES actual profile '+i,old=action('settings.profiles.save');field('[data-settings-profile-title]').value=title;old.click();await wait(()=>Object.values(p.profiles).some(x=>x.title===title)&&!old.isConnected,'PROFILE_UI_SAVE_'+i);lastId=Object.entries(p.profiles).find(([,v])=>v.title===title)[0];}
  check('ALL_PROFILES_REAL',Object.keys(p.profiles).length===initial+35,{count:Object.keys(p.profiles).length,initial});
  await bind(command,'');check('RESET_BINDING',!p.keybindings[command],p.keybindings);
  custom();const profiles=field('[data-settings-profile]');check('PROFILE_ALL_OPTIONS',profiles.options.length===Object.keys(p.availableProfiles()).length&&[...profiles.options].some(o=>o.value===lastId),{options:profiles.options.length});profiles.value=lastId;profiles.dispatchEvent(new Event('change',{bubbles:true}));const apply=action('settings.profiles.apply');apply.click();await wait(()=>p.keybindings[command]===chord&&!apply.isConnected,'PROFILE_APPLY');
  const saved=await p.flush(),receipt=await p.persistencePort.read();check('PREFERENCES_PROVIDER_READBACK',saved.ok&&saved.durable&&receipt.payload.keybindings[command]===chord&&receipt.payload.profiles[lastId].title==='UES actual profile 34',{saved,revision:receipt.revision});
  const search=field('[data-settings-search]');search.focus();check('NATIVE_INPUT_FOCUSED',document.activeElement===search&&document.querySelector('#commandBackdrop')?.hidden===true,{active:document.activeElement?.outerHTML?.slice(0,200)});globalThis.__r03Pref={command,chord,lastId,initial,eligible,revision:receipt.revision,baseline:b.receipts.length};
  return {command,chord,lastId,initial,eligible,revision:receipt.revision,profiles:initial+35};
 });
 const key=settings.chord.split('+').at(-1),letter=key.slice(3),send=async()=>{const vk=letter.charCodeAt(0);await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:letter,code:key,modifiers:11,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await call('Input.dispatchKeyEvent',{type:'keyUp',key:letter,code:key,modifiers:11,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});};
 await send();
 const owned=await run(()=>{const f=window.CEPFoundation,s=globalThis.__r03Pref;const receipts=f.commandBus.receipts.slice(s.baseline).filter(r=>r.id===s.command),palette=document.querySelector('#commandBackdrop');if(receipts.length||!palette?.hidden||!document.activeElement?.matches('[data-settings-search]'))throw Error('NATIVE_INPUT_SHORTCUT_STOLEN:'+JSON.stringify({receipts,hidden:palette?.hidden,active:document.activeElement?.outerHTML?.slice(0,200)}));f.wave4Assembly.closeSettings('proof');const center=document.querySelector('#centerPane');center.tabIndex=-1;center.focus({preventScroll:true});return {nativeInputPrecedence:true,active:document.activeElement.id};});
 await send();
 const dispatch=await run(async(command)=>{for(let i=0;i<100;i++){const f=window.CEPFoundation,r=f.commandBus.lastReceipt();if(r?.id===command&&r.route==='keyboard'&&document.querySelector('#commandBackdrop')?.hidden===false){window.CEPBlueprint.closeBackdrop(document.querySelector('#commandBackdrop'),{restore:false,reason:'explicit'});return {id:r.id,route:r.route,owner:r.owner};}await new Promise(r=>setTimeout(r,30));}throw Error('REAL_KEYBOARD_DISPATCH_NOT_OBSERVED');},settings.command);
 await navigate('learn',seed.learn);
 const reopened=await run(async(s)=>{const f=window.CEPFoundation,p=f.preferences,k=f.wave3Assembly.inputOwner,receipt=await p.persistencePort.read();if(Object.keys(p.profiles).length!==s.profiles||p.keybindings[s.command]!==s.chord||receipt.payload.profiles[s.lastId].title!=='UES actual profile 34'||!k.bindings().some(x=>x.commandId===s.command&&x.chord===s.chord))throw Error('PROFILE_REOPEN_EXACT:'+JSON.stringify({profiles:Object.keys(p.profiles).length,bindings:p.keybindings,expected:s}));const before=f.commandBus.receipts.length,input=document.querySelector('#blockList');input.dispatchEvent(new KeyboardEvent('keydown',{key:'Process',code:s.chord.split('+').at(-1),ctrlKey:true,altKey:true,shiftKey:true,isComposing:true,bubbles:true,cancelable:true}));if(f.commandBus.receipts.slice(before).some(r=>r.id===s.command))throw Error('COMPOSITION_DISPATCHED_GLOBAL_COMMAND');return {profiles:Object.keys(p.profiles).length,revision:receipt.revision,composingEventSuppressed:true,imeScope:'COMPOSITION_EVENT_NOT_PHYSICAL_IME'};},settings);
 console.log('PASS_R03_REGISTERED_PREFERENCES',JSON.stringify({settings,owned,dispatch,reopened}));
}
