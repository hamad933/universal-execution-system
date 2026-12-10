import type {SemanticCommandBus} from './global/commands.js';
import type {TransientFocusOwner} from './global/transient-focus.js';
import type {ScopedPreferencesOwner} from './global/preferences/store.js';
import type {Wave3GlobalAssembly} from './wave3-assembly.js';
import type {StructuredDocumentDomainAdapter,StructuredCommandContext} from './structured.js';
import type {InternalSimulationAdapter} from '../adapters/simulation.js';
import {SettingsCenterOwner} from './global/settings/center.js';
import {editorShortcutSectionFromKeymapDescriptor} from './global/settings/sections.js';
import {OperationalSessionOwner} from './operational/session-owner.js';
import {ConfirmationSafetyHost,ConfirmationSafetyProjector} from './global/confirmation-host.js';
import {validateEpistemicStateDescriptor,projectEpistemicState,toAccessibilityFeedbackInput} from './contracts/epistemic-state.js';

export const WAVE4_ASSEMBLY_CONTRACT=Object.freeze({
  id:'Wave4FamilyInteractionAssembly',version:'1.0.0',kind:'CONTROLLER_COMPOSITION_ONLY',
  semanticOwner:false,structuredHostOwner:false,
  owners:Object.freeze(['StructuredInputKeymapOwner','StructuredActionDescriptorOwner','InputDirectionResolver','StructuredRichContentOwner','StructuredDragDropOwner','SettingsCenterOwner','OperationalSessionOwner','EpistemicStateContract','ConfirmationSafetyHost'])
});

type Wave4ActionContext=StructuredCommandContext & {surface?:string;confirmed?:boolean};
type Wave4ConfirmationCallbacks={onExecuted?:(result:unknown,receipt:unknown)=>void;onReceipt?:(receipt:unknown,result:unknown)=>void};
type Wave4AssemblyOptions=Partial<{commandBus:SemanticCommandBus;transientOwner:TransientFocusOwner;preferences:ScopedPreferencesOwner;wave3Assembly:Wave3GlobalAssembly;structured:StructuredDocumentDomainAdapter|null;consumer:string;family:string;simulation:InternalSimulationAdapter|null;document:Document}>;
const PROFILE=({family,structured})=>Object.freeze({family,capabilities:{structuredEditor:!!structured}});
export class Wave4FamilyInteractionAssembly{
  declare owner: string;
  declare contract: typeof WAVE4_ASSEMBLY_CONTRACT;
  declare commandBus: SemanticCommandBus;
  declare transientOwner: TransientFocusOwner;
  declare preferences: ScopedPreferencesOwner;
  declare wave3: Wave3GlobalAssembly;
  declare structured: StructuredDocumentDomainAdapter | null;
  declare consumer: string;
  declare family: string;
  declare simulation: InternalSimulationAdapter | null;
  declare document: Document;
  declare structuredInput: ReturnType<StructuredDocumentDomainAdapter['attachInputKeymap']> | null;
  declare settings: SettingsCenterOwner | null;
  declare operationalSession: OperationalSessionOwner | null;
  declare confirmationHost: ConfirmationSafetyHost;
  declare confirmationProjector: ConfirmationSafetyProjector | null;
  declare settingsBackdrop: HTMLElement | null;
  declare settingsEscapeListener: ((event: KeyboardEvent) => void) | null;
  declare profile: ReturnType<typeof PROFILE>;
  declare familySettings: Array<ReturnType<typeof editorShortcutSectionFromKeymapDescriptor>>;
  constructor({commandBus,transientOwner,preferences,wave3Assembly,structured=null,consumer='library',family='structured',simulation=null,document:doc=globalThis.document}:Wave4AssemblyOptions={}){
    if(!commandBus||!transientOwner||!preferences||!wave3Assembly)throw Error('WAVE4_ACCEPTED_GLOBAL_PREREQUISITES_REQUIRED');
    this.owner='ControllerComposition';this.contract=WAVE4_ASSEMBLY_CONTRACT;this.commandBus=commandBus;this.transientOwner=transientOwner;this.preferences=preferences;this.wave3=wave3Assembly;this.structured=structured;this.consumer=consumer;this.family=family;this.simulation=simulation;this.document=doc;
    this.structuredInput=null;this.settings=null;this.operationalSession=null;this.confirmationHost=new ConfirmationSafetyHost();this.confirmationProjector=null;this.settingsBackdrop=null;this.settingsEscapeListener=null;this.profile=PROFILE({family,structured});this.familySettings=[];
  }
  mount(){
    if(this.structured){
      this.structuredInput=this.structured.attachInputKeymap({commands:this.commandBus,globalInputKeymapOwner:this.wave3.inputOwner});
      this.structured.assertCanonicalInputKeymapOwner();
      this.familySettings=[editorShortcutSectionFromKeymapDescriptor({keymapDescriptor:this.structuredInput.descriptor(),sourceOwner:'StructuredInputKeymapOwner'})];
    }
    this.settings=new SettingsCenterOwner({preferences:this.preferences,commands:this.commandBus,keymap:this.wave3.inputOwner,transientFocus:this.transientOwner,onClose:()=>{this.settingsBackdrop?.remove?.();this.settingsBackdrop=null;}});
    this.commandBus.register('settings.preferences.export','SettingsCenterOwner','Export preferences / تصدير التفضيلات',()=>this.settings.exportPreferences());
    this.commandBus.register('settings.preferences.import','SettingsCenterOwner','Import preferences / استيراد التفضيلات',async(payload:any)=>{const result=await this.settings.importPreferences(payload.snapshot);if(result.ok){this.wave3.syncKeybindings();this.wave3.workspace.applyPreferences();}return result;},(payload:any)=>Boolean(payload.snapshot)||'Open Settings to enter preferences');
    this.commandBus.register('settings.preferences.reset','SettingsCenterOwner','Reset preferences / إعادة التفضيلات',async()=>{const result=await this.settings.resetPreferences();this.wave3.syncKeybindings();this.wave3.workspace.applyPreferences();return result;});
    const settle=(result:any)=>result.pending?result.pending.then(receipt=>({...receipt,...(result.profileId?{profileId:result.profileId}:{})})):result;
    this.commandBus.register('settings.profiles.save','ScopedPreferencesOwner','Save preference profile / حفظ ملف التفضيلات',(payload:any)=>settle(this.preferences.saveProfile(payload.title)),(payload:any)=>Boolean(typeof payload.title==='string'&&payload.title.trim())||'Open Settings to name a profile');
    this.commandBus.register('settings.profiles.apply','ScopedPreferencesOwner','Apply preference profile / تطبيق ملف التفضيلات',async(payload:any)=>{const profile=this.preferences.availableProfiles()[payload.profileId];if(!profile)throw Error('PROFILE_NOT_FOUND');const result=await settle(this.preferences.applyProfile(payload.profileId));this.wave3.inputOwner.configureBindings(this.preferences.keybindings);this.wave3.workspace.applyPreferences();return result;},(payload:any)=>Boolean(this.preferences.availableProfiles()[payload.profileId])||'Select a saved profile in Settings');
    this.commandBus.register('settings.profiles.delete','ScopedPreferencesOwner','Delete preference profile / حذف ملف التفضيلات',(payload:any)=>settle(this.preferences.deleteProfile(payload.profileId)),(payload:any)=>Boolean(this.preferences.profiles[payload.profileId])||'Only saved Custom profiles can be deleted');
    this.commandBus.register('settings.shortcuts.rebind','GlobalInputKeymapOwner','Change keyboard shortcut / تغيير الاختصار',(payload:any)=>{const input=this.wave3.inputOwner;if(!input.bindings().some(binding=>binding.commandId===payload.commandId))throw Error('UNKNOWN_SHORTCUT_COMMAND');const previous={...input.bindingOverrides},next={...this.preferences.keybindings};if(payload.chord==='')delete next[payload.commandId];else next[payload.commandId]=payload.chord;try{input.configureBindings(next);return settle(this.preferences.setKeybinding(payload.commandId,payload.chord));}catch(error){input.configureBindings(previous);throw error;}});
    this.settings.configurePresentation({profile:this.profile,familySections:this.familySettings});
    const view=this.document?.defaultView||globalThis;this.settingsEscapeListener=event=>{if(event.key==='Escape'&&this.settings?.presentation?.open)this.closeSettings('escape')};view?.addEventListener?.('keydown',this.settingsEscapeListener,true);
    if(this.simulation){
      this.operationalSession=new OperationalSessionOwner();
      this.operationalSession.registerProvider(this.simulation,{classification:'REAL_RUNTIME_PROVIDER',evidenceRole:'Runs canonical runtime provider'});
      const bottom=this.wave3.bottomOwner;
      if(bottom&&!bottom.providerDescriptors().some(p=>p.id==='operational.session-presentation'))bottom.registerProvider(this.operationalSession.asBottomDeepWorkProvider());
    }
    if(this.document?.body)this.confirmationProjector=new ConfirmationSafetyProjector(this.confirmationHost,{document:this.document,root:this.document.body});
    return this;
  }
  structuredInputOwnership(){return this.structuredInput?.inputOwnershipDescriptor?.()||null;}
  handleStructuredKeydown(event,context={}){return this.structuredInput?this.structuredInput.handleKeydown(event,context):{handled:false,code:'STRUCTURED_INPUT_OWNER_UNAVAILABLE'};}
  handleCompositionStart(event,context={}){return this.structuredInput?.handleCompositionStart(event,context)||null;}
  handleCompositionEnd(event,context={}){return this.structuredInput?.handleCompositionEnd(event,context)||null;}
  actionDescriptors(surface,context={}){return this.structured?.actionDescriptorOwner?.project(surface,context)||null;}
  describeStructuredAction(actionId,context={}){return this.structured?.actionDescriptorOwner?.describe(actionId,context)||null;}
  executeStructuredAction(actionId,context={}){return this.structured?.actionDescriptorOwner?.execute(actionId,context)||null;}
  confirmStructuredAction(actionId:string,context:Wave4ActionContext={},options:Wave4ConfirmationCallbacks={}){
    const descriptor=this.describeStructuredAction(actionId,context);if(!descriptor)return null;
    if(!descriptor.enabled)return {ok:false,status:'UNAVAILABLE',descriptor};
    if(!descriptor.confirmation?.required)return this.executeStructuredAction(actionId,{...context,confirmed:true});
    const subtreeCount=descriptor.confirmation.subtreeCount||1;
    const risk={actionId,sourceOwner:descriptor.owner,destructive:true,confirmationRequired:true,riskCode:descriptor.confirmation.kind||'STRUCTURED_DESTRUCTIVE_ACTION',copy:{title:'Confirm destructive action',message:`This action affects ${subtreeCount} Structured block(s).`,confirmLabel:'Confirm',cancelLabel:'Cancel'},canonicalTruth:{owner:descriptor.availabilityOwner,enabled:descriptor.enabled,code:descriptor.code,subtreeCount,threshold:descriptor.confirmation.threshold},scope:{family:'structured',blockId:context.blockId||null,surface:context.surface||null}};
    return this.requestConfirmation({actionId,risk},{onReceipt:receipt=>{let result=null;if(receipt?.accepted&&receipt.code==='CONFIRMED')result=this.executeStructuredAction(actionId,{...context,confirmed:true});options.onExecuted?.(result,receipt);options.onReceipt?.(receipt,result);}});
  }
  validateDrop(sourceBlockId,target,context={}){return this.structured?.dropTargetOwner?.validate(sourceBlockId,target,context)||null;}
  beginDrag(input){return this.structured?.dragDropOwner?.beginPointer(input)||null;}
  updateDrag(input){return this.structured?.dragDropOwner?.updatePointer(input)||null;}
  cancelDrag(reason){return this.structured?.dragDropOwner?.cancelPointer(reason)||null;}
  commitDrag(input){return this.structured?.dragDropOwner?.commitPointer(input)||null;}
  resolveDirection(input){return this.structured?.inputDirectionResolver?.resolve(input)||null;}
  projectRichBlock(block,options={}){return this.structured?.richContentOwner?.projectBlock(block,options)||null;}
  sanitizeRichInline(html){return this.structured?.richContentOwner?.sanitizeInline(html)||null;}
  attachRuntimeSession(session){const sessionId=typeof session==='string'?session:session?.id;if(!this.operationalSession||!sessionId)return null;return this.operationalSession.attachProviderSession(this.simulation,sessionId,{classification:'REAL_RUNTIME_PROVIDER',evidenceRole:'Runs canonical runtime provider'});}
  operationalSnapshot(){return this.operationalSession?.snapshot()||null;}
  validateEpistemic(input){return validateEpistemicStateDescriptor(input);}
  projectEpistemic(input){return projectEpistemicState(input);}
  feedbackFromEpistemic(input,options={}){return toAccessibilityFeedbackInput(input,options);}
  requestConfirmation(input,{onReceipt=null}={}){if(!this.confirmationProjector)return this.confirmationHost.request(input);this.confirmationProjector.onReceipt=onReceipt;return this.confirmationProjector.present(input);}
  closeSettings(reason='explicit'){if(!this.settings)return false;const r=this.settings.close(reason);this.settingsBackdrop?.remove?.();this.settingsBackdrop=null;return r;}
  mountCustomizationControls(host:HTMLElement){
    const slot=host.querySelector<HTMLElement>('[data-settings-customization]');if(!slot)return;
    const ar=this.preferences.values().locale==='ar',doc=this.document;
    const group=doc.createElement('div');group.style.cssText='display:grid;gap:10px;width:100%;min-width:0';slot.append(group);
    const add=(tag,text='')=>{const element=doc.createElement(tag);element.textContent=text;group.append(element);return element;};
    const label=(text,control)=>{const item=doc.createElement('label');item.textContent=text;item.style.cssText='display:grid;gap:4px';item.append(control);group.append(item);return control;};
    const button=(action,text)=>{const item=add('button',text) as HTMLButtonElement;item.type='button';item.className='btn';item.dataset.settingsCustomAction=action;return item;};
    add('strong',ar?'ملفات التفضيلات':'Preference profiles');
    const name=doc.createElement('input');name.dataset.settingsProfileTitle='true';name.maxLength=200;label(ar?'اسم الملف':'Profile name',name);
    button('settings.profiles.save',ar?'حفظ الإعدادات الحالية':'Save current settings');
    const profiles=doc.createElement('select');profiles.dataset.settingsProfile='true';for(const [id,profile]of Object.entries(this.preferences.availableProfiles())){const option=doc.createElement('option');option.value=id;option.textContent=profile.title;profiles.append(option);}label(ar?'ملفات العرض والمخصصة':'Presentation and custom profiles',profiles);
    button('settings.profiles.apply',ar?'تطبيق الملف':'Apply profile').disabled=!profiles.options.length;
    const deleteProfile=button('settings.profiles.delete',ar?'حذف الملف المخصص':'Delete custom profile');deleteProfile.disabled=!profiles.options.length||this.preferences.isBuiltInProfile(profiles.value);profiles.addEventListener('change',()=>{deleteProfile.disabled=this.preferences.isBuiltInProfile(profiles.value)});
    add('strong',ar?'اختصارات لوحة المفاتيح':'Keyboard shortcuts');
    const commands=doc.createElement('select');commands.dataset.settingsShortcutCommand='true';const unique=new Map(this.wave3.inputOwner.bindings().map(binding=>[binding.commandId,binding]));for(const [id,binding]of unique){const option=doc.createElement('option');option.value=id;option.textContent=this.wave3.workspace.commandLabel(this.commandBus.commands.get(id)?.label||id);option.dataset.chord=binding.chord;commands.append(option);}label(ar?'الإجراء':'Action',commands);
    const chord=doc.createElement('input');chord.dataset.settingsShortcutChord='true';chord.dir='ltr';chord.placeholder='Ctrl+Shift+D';label(ar?'الاختصار (فارغ لاستعادة الافتراضي)':'Shortcut (empty restores default)',chord);
    const project=()=>{chord.value=commands.selectedOptions[0]?.dataset.chord?.replace(/Key(?=[A-Z])/g,'').replace(/Digit(?=\d)/g,'')||'';};commands.onchange=project;project();
    button('settings.shortcuts.rebind',ar?'حفظ الاختصار':'Save shortcut');
  }
  openSettings(invoker=null){
    if(!this.settings||!this.document?.body)return false;
    if(this.settings.presentation.open)return this.closeSettings('second-activation');
    this.settingsBackdrop?.remove?.();const backdrop=this.document.createElement('div');backdrop.className='backdrop';backdrop.dataset.wave4Settings='SettingsCenterOwner';backdrop.innerHTML=`<section class="dialog" data-settings-host></section>`;this.document.body.append(backdrop);this.settingsBackdrop=backdrop;
    const host=backdrop.querySelector<HTMLElement>('[data-settings-host]');
    this.settings.open(invoker,{profile:this.profile,familySections:this.familySettings,element:backdrop,modal:true,outsideDismiss:true});
    const focusPreference=(key,value=null,range=false)=>{const selector=range?'[data-settings-preference-range]':'[data-settings-preference]',controls=[...host.querySelectorAll<HTMLElement>(selector)],matches=controls.filter(control=>(range?control.dataset.settingsPreferenceRange:control.dataset.settingsPreference)===key),target=value===null?matches[0]:matches.find(control=>control.dataset.settingsValue===String(value))||matches[0];target?.focus?.();};
    const applyPreference=(key,value)=>{this.settings.setPreference(key,value);this.wave3.workspace.applyPreferences();const applied=this.preferences.values();this.document.body.dataset.density=applied.density;this.document.body.dataset.motion=applied.motion;this.document.body.dataset.contrast=applied.highContrast?'high':'normal';this.document.body.dataset.focusIndicators=String(applied.focusIndicators);return this.preferences.resolve(key).preferredValue;};
    const render=({focusSearch=false,focusSectionId=null,focusPreferenceKey=null,focusPreferenceValue=null,focusRange=false}={})=>{host.innerHTML=this.settings.render(this.profile,this.familySettings);this.mountCustomizationControls(host);this.wave3?.applyScale?.();if(focusSearch){const search=host.querySelector<HTMLInputElement>('[data-settings-search]');search?.focus?.();const end=search?.value?.length??0;search?.setSelectionRange?.(end,end);}else if(focusSectionId){[...host.querySelectorAll<HTMLElement>('[data-settings-disclosure]')].find(button=>button.dataset.settingsDisclosure===focusSectionId)?.focus?.();}else if(focusPreferenceKey)focusPreference(focusPreferenceKey,focusPreferenceValue,focusRange);};
    backdrop.addEventListener('click',async event=>{
      const target=event.target instanceof Element?event.target.closest<HTMLButtonElement>('[data-settings-custom-action]'):null;if(!target||!host.contains(target))return;event.preventDefault();event.stopPropagation();target.disabled=true;
      const ar=this.preferences.values().locale==='ar';
      try{const receipt=await this.commandBus.execute(target.dataset.settingsCustomAction,{title:host.querySelector<HTMLInputElement>('[data-settings-profile-title]')?.value,profileId:host.querySelector<HTMLSelectElement>('[data-settings-profile]')?.value,commandId:host.querySelector<HTMLSelectElement>('[data-settings-shortcut-command]')?.value,chord:host.querySelector<HTMLInputElement>('[data-settings-shortcut-chord]')?.value,route:'settings'});this.wave3.syncKeybindings();this.wave3.workspace.applyPreferences();this.wave3.workspace.status(receipt.durable?(ar?'حُفظت الإعدادات.':'Settings saved.'):(ar?'لم تُحفظ الإعدادات؛ التغييرات باقية.':'Settings were not saved; changes remain.'),receipt.durable?'success':'error');render();}
      catch(error){this.wave3.workspace.status(ar?'تعذّر تطبيق الإعداد. تحقّق من الاسم والاختصار والتعارضات.':'Could not apply this setting. Check the name, shortcut, and conflicts.','error');}finally{target.disabled=false;}
    });
    backdrop.addEventListener('click',async event=>{
      const target=event.target instanceof Element?event.target.closest<HTMLElement>('[data-settings-action],[data-settings-import-apply]'):null;
      if(!target||!backdrop.contains(target))return;event.preventDefault();event.stopPropagation();
      const ar=this.preferences.values().locale==='ar',action=target.dataset.settingsAction;
      if(action==='settings.preferences.export'||action==='settings.preferences.import'){
        host.querySelector('[data-settings-transfer]')?.remove();
        const panel=this.document.createElement('section');panel.dataset.settingsTransfer='true';
        const label=this.document.createElement('label');label.textContent=ar?'التفضيلات بصيغة JSON':'Preferences JSON';
        const area=this.document.createElement('textarea');area.dataset.settingsTransferJson='true';area.dir='ltr';area.rows=8;area.style.width='100%';label.append(area);panel.append(label);
        if(action.endsWith('.export')){const receipt=this.commandBus.execute(action,{route:'settings'});area.value=JSON.stringify(receipt.data,null,2);area.readOnly=true;}
        else{const button=this.document.createElement('button');button.type='button';button.className='btn';button.dataset.settingsImportApply='true';button.textContent=ar?'استيراد':'Import';panel.append(button);}
        host.append(panel);area.focus();return;
      }
      target.setAttribute('disabled','');
      try{
        const id=action||'settings.preferences.import',snapshot=id.endsWith('.import')?JSON.parse(host.querySelector<HTMLTextAreaElement>('[data-settings-transfer-json]').value):undefined;
        const receipt=await this.commandBus.execute(id,{snapshot,route:'settings'});
        this.wave3.syncKeybindings();this.wave3.workspace.applyPreferences();
        this.wave3.workspace.status(receipt.durable?(ar?'حُفظت التفضيلات.':'Preferences saved.'):(ar?'لم تُحفظ التفضيلات؛ التغييرات باقية في هذه الجلسة.':'Preferences were not saved; changes remain in this session.'),receipt.durable?'success':'error');
        if(receipt.ok)render();
      }catch(error){this.wave3.workspace.status(ar?'صيغة التفضيلات غير صالحة.':'Invalid preferences format.','error');}
      finally{target.removeAttribute('disabled');}
    });
    backdrop.addEventListener('click',event=>{const target=event.target instanceof HTMLElement?event.target.closest<HTMLElement>('[data-action="close-settings-panel"],[data-settings-preference],[data-settings-disclosure]'):null;if(!target||!backdrop.contains(target))return;event.stopPropagation();if(target.matches('[data-action="close-settings-panel"]')){event.preventDefault();this.closeSettings('explicit');return}if(target.matches('[data-settings-preference]')){event.preventDefault();const key=target.dataset.settingsPreference,value=applyPreference(key,target.dataset.settingsValue);render({focusPreferenceKey:key,focusPreferenceValue:value});return}const sectionId=target.dataset.settingsDisclosure;this.settings.toggleSection(sectionId,this.profile,this.familySettings);render({focusSectionId:sectionId});});
    // The native <details> parent is independently controlled; don't derive it from openSectionId.
    backdrop.addEventListener('toggle',event=>{
      const group=event.target instanceof HTMLDetailsElement&&event.target.matches('[data-settings-group]')?event.target:null;
      if(!group||!host.contains(group))return;
      const visible=host.querySelector<HTMLDetailsElement>('[data-settings-group][open]');
      this.settings.setGroupDisclosure(group.dataset.settingsGroup,group.open,this.profile,this.familySettings);
      if(!group.open&&visible)this.settings.setGroupDisclosure(visible.dataset.settingsGroup,true,this.profile,this.familySettings);
    },true);
    backdrop.addEventListener('input',event=>{const target=event.target instanceof HTMLInputElement?event.target:null;if(target?.matches?.('[data-settings-search]')){this.settings.setQuery(target.value);render({focusSearch:true});return}if(!target?.matches?.('[data-settings-preference-range]'))return;const key=target.dataset.settingsPreferenceRange,value=applyPreference(key,target.value);target.value=String(value);const output=target.closest('.settings-range')?.querySelector('output');if(output)output.textContent=String(value);});
    backdrop.addEventListener('change',event=>{const target=event.target instanceof HTMLInputElement?event.target:null;if(!target?.matches?.('[data-settings-preference-range]'))return;const key=target.dataset.settingsPreferenceRange,current=this.preferences.resolve(key).preferredValue;if(Number(target.value)!==Number(current))applyPreference(key,target.value);render({focusPreferenceKey:key,focusRange:true});});
    backdrop.addEventListener('keydown',event=>{const disclosure=event.target instanceof HTMLElement?event.target.closest<HTMLElement>('[data-settings-disclosure]'):null;if(!disclosure||!backdrop.contains(disclosure))return;const result=this.settings.handleDisclosureKey(event,this.profile,this.familySettings);if(result.handled)render({focusSectionId:result.focusSectionId});});
    backdrop.addEventListener('pointerdown',event=>{if(event.target===backdrop)this.closeSettings('outside-pointer')});render();host.querySelector<HTMLInputElement>('[data-settings-search]')?.focus();return this.settings.snapshot(this.profile,this.familySettings);
  }
  snapshot(){return {contract:this.contract,structuredInput:this.structuredInput?.descriptor?.()||null,structuredOwners:this.structured?{action:this.structured.actionDescriptorOwner?.owner||null,direction:this.structured.inputDirectionResolver?.owner||null,rich:this.structured.richContentOwner?.owner||null,dropTarget:this.structured.dropTargetOwner?.owner||null,dragDrop:this.structured.dragDropOwner?.owner||null}:null,settings:this.settings?.snapshot(this.profile,this.familySettings)||null,operational:this.operationalSnapshot(),confirmation:this.confirmationHost.snapshot(),operationalMaturity:this.operationalSession?'BOUNDED_BELOW_M6_SECOND_REAL_PROVIDER_NOT_PROVEN':null};}
}

export function mountWave4FamilyInteractionAssembly(options){return new Wave4FamilyInteractionAssembly(options).mount();}
