import type {SemanticCommandBus} from './commands.js';
import type {CommandRegistry} from '../models.js';
import type {TransientFocusOwner} from './transient-focus.js';
import { INPUT_INTENT, classifyInputIntent, isCompositionEvent, resolveInputOwnership } from './input-ownership-contract.js';
import { WorkspaceRegionCycle } from './region-cycle.js';

export const GLOBAL_INPUT_KEYMAP_OWNER = 'GlobalInputKeymapOwner';
export const GLOBAL_INPUT_KEYMAP_CONTRACT = Object.freeze({
  id: GLOBAL_INPUT_KEYMAP_OWNER,
  version: '1.0.0',
  owner: GLOBAL_INPUT_KEYMAP_OWNER,
  route: 'keyboard',
  listenerOwnership: 'ControllerIntegrationHost',
  policyTag: 'global-input-keymap-v1'
});

export const GLOBAL_INPUT_KEYMAP_POLICY = Object.freeze({
  requireExplicitShortcutAllow: true,
  allowGlobalShortcutsInOwnedInput: false,
  transientEscapeFirst: true,
  interceptComposition: false
});

export interface GlobalKeymapPolicy {requireExplicitShortcutAllow:boolean;allowGlobalShortcutsInOwnedInput:boolean;transientEscapeFirst:boolean;interceptComposition:boolean}
export interface GlobalKeyBinding {id?:string;chord:string;commandId:string;priority?:number;allow?:boolean|((context:unknown,binding:unknown)=>boolean);allowInOwnedInput?:boolean;when?:(context:unknown,binding:unknown)=>boolean;source?:string}
export interface GlobalInputContext extends Record<string,unknown> {familyKeymap?:{id:string;family:string;bindings:ReadonlyArray<GlobalKeyBinding>};regionContext?:Record<string,unknown>}
const MODIFIER_ORDER = Object.freeze(['Ctrl', 'Meta', 'Alt', 'Shift']);
const modifierState = event => ({ Ctrl: !!event.ctrlKey, Meta: !!event.metaKey, Alt: !!event.altKey, Shift: !!event.shiftKey });
const keyToken = event => String(event.code || event.key || '').trim();
export function validateConfiguredShortcut(value:unknown){
  if(typeof value!=='string')throw Error('INVALID_SHORTCUT_CHORD');
  const parts=value.trim().split('+'),key=parts.pop(),aliases={ctrl:'Ctrl',control:'Ctrl',meta:'Meta',cmd:'Meta',alt:'Alt',shift:'Shift'},mods=parts.map(part=>aliases[part.toLowerCase()]);
  if(!key||mods.some(mod=>!mod)||new Set(mods).size!==mods.length||!mods.some(mod=>['Ctrl','Meta','Alt'].includes(mod)))throw Error('INVALID_SHORTCUT_CHORD');
  const code=/^[a-z]$/i.test(key)?'Key'+key.toUpperCase():/^\d$/.test(key)?'Digit'+key:key;
  if(!/^(Key[A-Z]|Digit\d|Comma|Period|Semicolon|Quote|Slash|BracketLeft|BracketRight|Backslash|Minus|Equal|F[1-9]|F1[12])$/.test(code)||code==='F6')throw Error('RESERVED_OR_INVALID_SHORTCUT');
  return [...MODIFIER_ORDER.filter(mod=>mods.includes(mod)),code].join('+');
}

export function normalizeShortcutChord(event = {}) {
  const state = modifierState(event), base = keyToken(event);
  return [...MODIFIER_ORDER.filter(name => state[name]), base].filter(Boolean).join('+');
}

const allowed = (rule, context, binding) => rule === true || (typeof rule === 'function' && rule(context, binding) === true);

function normalizeBinding(binding:GlobalKeyBinding, source:string) {
  if (!binding?.chord || !binding?.commandId) throw Error('INVALID_GLOBAL_KEY_BINDING');
  return Object.freeze({
    id: String(binding.id || `${source}:${binding.commandId}:${binding.chord}`),
    chord: String(binding.chord),
    commandId: String(binding.commandId),
    priority: Number.isFinite(Number(binding.priority)) ? Number(binding.priority) : 0,
    allow: binding.allow,
    allowInOwnedInput: binding.allowInOwnedInput === true,
    when: typeof binding.when === 'function' ? binding.when : () => true,
    source
  });
}

export function createFamilyKeymapDescriptor(options:{id?:string;family?:string;semanticOwner?:string;bindings?:GlobalKeyBinding[]} = {}) {
  if (!options.id || !options.family) throw Error('FAMILY_KEYMAP_DESCRIPTOR_INVALID');
  const source = `family:${String(options.family)}:${String(options.id)}`;
  const bindings = Object.freeze((options.bindings || []).map(binding => normalizeBinding(binding, source)));
  return Object.freeze({
    id: String(options.id),
    family: String(options.family),
    semanticOwner: options.semanticOwner ? String(options.semanticOwner) : null,
    bindings
  });
}

const prevent = event => { event.preventDefault?.(); event.stopPropagation?.(); };

export class GlobalInputKeymapOwner {
  bindingOverrides:Record<string,string>={};
  configurationContext:GlobalInputContext={};
  owner:string;contract:typeof GLOBAL_INPUT_KEYMAP_CONTRACT;commands:SemanticCommandBus|CommandRegistry;transientFocus:Pick<TransientFocusOwner,'dismiss'>|null;regionCycle:WorkspaceRegionCycle;globalBindings:ReadonlyArray<GlobalKeyBinding>;policy:Readonly<GlobalKeymapPolicy>;sequence:number;receipts:Array<{sequence:number;owner:string;policyTag:string}>;
  constructor({ commands, transientFocus = null, regions = [], globalBindings = [], policy = GLOBAL_INPUT_KEYMAP_POLICY }:{commands?:SemanticCommandBus|CommandRegistry;transientFocus?:Pick<TransientFocusOwner,'dismiss'>|null;regions?:ConstructorParameters<typeof WorkspaceRegionCycle>[0]|WorkspaceRegionCycle;globalBindings?:GlobalKeyBinding[];policy?:GlobalKeymapPolicy} = {}) {
    if (!commands || typeof commands.execute !== 'function' || typeof commands.availability !== 'function') throw Error('SEMANTIC_COMMAND_BUS_REQUIRED');
    this.owner = GLOBAL_INPUT_KEYMAP_OWNER;
    this.contract = GLOBAL_INPUT_KEYMAP_CONTRACT;
    this.commands = commands;
    this.transientFocus = transientFocus;
    this.regionCycle = regions instanceof WorkspaceRegionCycle ? regions : new WorkspaceRegionCycle(regions);
    this.globalBindings = Object.freeze(globalBindings.map(binding => normalizeBinding(binding, 'global')));
    this.policy = Object.freeze({ ...GLOBAL_INPUT_KEYMAP_POLICY, ...policy });
    this.sequence = 0;
    this.receipts = [];
  }
  bindings(context:GlobalInputContext = {}) {
    const family = context.familyKeymap||this.configurationContext.familyKeymap;
    if (family && (!family.id || !family.family || !Array.isArray(family.bindings))) throw Error('FAMILY_KEYMAP_DESCRIPTOR_INVALID');
    const bindings=family ? [...this.globalBindings, ...family.bindings] : [...this.globalBindings];
    return bindings.map(binding=>this.bindingOverrides[binding.commandId]?{...binding,chord:this.bindingOverrides[binding.commandId]}:binding);
  }
  configureBindings(overrides:Record<string,string>,context:GlobalInputContext={}){
    const before=this.bindingOverrides;this.bindingOverrides={};
    const base=this.bindings(context),known=new Set(base.map(binding=>binding.commandId)),next:Record<string,string>={};
    try{
      for(const [id,chord] of Object.entries(overrides)){
        // Other surface bindings remain dormant and are validated when that
        // family mounts. They are never registered as foreign commands here.
        if(!known.has(id))continue;
        next[id]=validateConfiguredShortcut(chord);
      }
      const used=new Map<string,string>();
      for(const binding of base){const chord=next[binding.commandId]||binding.chord,existing=used.get(chord);if(existing&&existing!==binding.commandId)throw Error('SHORTCUT_CONFLICT:'+chord);used.set(chord,binding.commandId);}
      this.bindingOverrides=next;return {ok:true,bindings:this.bindings(context).map(binding=>({commandId:binding.commandId,chord:binding.chord}))};
    }catch(error){this.bindingOverrides=before;throw error;}
  }
  resolveShortcut(event, context:GlobalInputContext = {}) {
    const chord = normalizeShortcutChord(event);
    const matches = this.bindings(context).filter(binding => binding.chord === chord && binding.when(context, binding) === true).sort((a,b) => b.priority - a.priority || a.id.localeCompare(b.id));
    if (!matches.length) return { code: 'NO_MATCH', chord, binding: null, candidates: [] };
    const topPriority = matches[0].priority, top = matches.filter(binding => binding.priority === topPriority);
    const commands = new Set(top.map(binding => binding.commandId));
    if (commands.size > 1) return { code: 'AMBIGUOUS_SHORTCUT', chord, binding: null, candidates: top.map(binding => binding.id) };
    return { code: 'RESOLVED', chord, binding: top[0], candidates: matches.map(binding => binding.id) };
  }
  record(detail) {
    const receipt = { sequence: ++this.sequence, owner: this.owner, policyTag: this.contract.policyTag, ...detail };
    this.receipts.push(receipt);
    return receipt;
  }
  effectiveShortcutHints(commandId:string,context:GlobalInputContext={}) {
    // Resolve the same precedence, predicates and collisions as actual dispatch.
    // Palette focus is transient; callers supply the context captured before it opened.
    return [...new Set(this.bindings(context).filter(b=>b.commandId===commandId).filter(b=>{
      const parts=b.chord.split('+'),code=parts.pop();
      const event={code,ctrlKey:parts.includes('Ctrl'),metaKey:parts.includes('Meta'),altKey:parts.includes('Alt'),shiftKey:parts.includes('Shift')};
      const resolved=this.resolveShortcut(event,context);
      if(resolved.binding?.commandId!==commandId||!allowed(resolved.binding.allow,context,resolved.binding))return false;
      const ownership=resolveInputOwnership(event,context);
      if(ownership.active&&ownership.claimsIntent)return false;
      if(ownership.active&&!(resolved.binding.allowInOwnedInput&&ownership.allowedGlobalCommands.includes(commandId)&&this.policy.allowGlobalShortcutsInOwnedInput))return false;
      return true;
    }).map(b=>b.chord.replace(/Key(?=[A-Z])/g,'').replace(/Digit(?=\d)/g,'')))];
  }
  handleKeydown(event:Partial<KeyboardEvent> = {}, context:GlobalInputContext = {}) {
    if (isCompositionEvent(event)) return { handled: false, suppressed: true, code: 'IME_COMPOSITION_PASSTHROUGH', owner: this.owner, intent: INPUT_INTENT.COMPOSITION };
    const intent = classifyInputIntent(event);

    if (intent === INPUT_INTENT.REGION_CYCLE) {
      const result = this.regionCycle.cycle(context.regionContext || context, event.shiftKey === true);
      if (result.handled) prevent(event);
      return { ...result, owner: this.owner, intent };
    }

    // A live pointer gesture owns its cancellation before an unrelated menu's
    // focus-return lifecycle. The registered host handles Escape on its target.
    if(intent===INPUT_INTENT.ESCAPE&&(event.target as Element|null)?.closest?.('[data-active-pointer-gesture="true"]'))return {handled:false,suppressed:true,code:'ACTIVE_POINTER_GESTURE_ESCAPE_PASSTHROUGH',owner:this.owner,intent};

    if (intent === INPUT_INTENT.ESCAPE && this.policy.transientEscapeFirst) {
      const dismissed = this.transientFocus?.dismiss?.('escape', { restore: true }) === true;
      if (dismissed) {
        prevent(event);
        return { handled: true, suppressed: false, code: 'TRANSIENT_ESCAPE_DELEGATED', owner: this.owner, intent, receipt: this.record({ kind: 'escape', delegatedOwner: 'TransientFocusOwner' }) };
      }
      return { handled: false, suppressed: false, code: 'ESCAPE_DELEGATED_NO_TRANSIENT', owner: this.owner, intent };
    }

    const ownership = resolveInputOwnership(event, context);
    if (ownership.active && ownership.claimsIntent) {
      return { handled: false, suppressed: true, code: 'INPUT_OWNER_CLAIMS_INTENT', owner: this.owner, inputOwner: ownership.owner, intent };
    }

    if (intent !== INPUT_INTENT.SHORTCUT) return { handled: false, suppressed: false, code: 'NO_GLOBAL_ROUTE', owner: this.owner, intent };
    const resolution = this.resolveShortcut(event, context);
    if (!resolution.binding) return { handled: false, suppressed: resolution.code === 'AMBIGUOUS_SHORTCUT', owner: this.owner, intent, ...resolution };
    const binding = resolution.binding;
    if (this.policy.requireExplicitShortcutAllow && !allowed(binding.allow, context, binding)) {
      return { handled: false, suppressed: true, code: 'EXPLICIT_SHORTCUT_ALLOW_REQUIRED', owner: this.owner, intent, chord: resolution.chord, commandId: binding.commandId };
    }
    if (ownership.active) {
      const ownerAllows = ownership.allowedGlobalCommands.includes(binding.commandId);
      const centralAllows = this.policy.allowGlobalShortcutsInOwnedInput === true;
      if (!(binding.allowInOwnedInput && ownerAllows && centralAllows)) {
        return { handled: false, suppressed: true, code: 'OWNED_INPUT_SHORTCUT_SUPPRESSED', owner: this.owner, inputOwner: ownership.owner, intent, commandId: binding.commandId };
      }
    }
    const payload = { ...(context.commandPayload && typeof context.commandPayload==='object' && !Array.isArray(context.commandPayload)?context.commandPayload:{}), route: 'keyboard', chord: resolution.chord, family: context.familyKeymap?.family || context.family || null, inputOwner: ownership.owner };
    const availability = this.commands.availability(binding.commandId, payload);
    if (!availability.enabled) return { handled: false, suppressed: true, code: availability.code || 'COMMAND_UNAVAILABLE', owner: this.owner, intent, commandId: binding.commandId, availability };
    const result = this.commands.execute(binding.commandId, payload);
    prevent(event);
    return { handled: true, suppressed: false, code: 'SHORTCUT_DISPATCHED', owner: this.owner, intent, commandId: binding.commandId, result, receipt: this.record({ kind: 'shortcut', commandId: binding.commandId, chord: resolution.chord, family: payload.family }) };
  }
  descriptor() {
    return { contract: this.contract, owner: this.owner, listenerOwnership: this.contract.listenerOwnership, activeBindings:this.bindings().map(binding=>({id:binding.id,chord:binding.chord,commandId:binding.commandId,source:binding.source})), globalBindings: this.globalBindings.map(binding => ({ id: binding.id, chord: this.bindingOverrides[binding.commandId]||binding.chord, commandId: binding.commandId, priority: binding.priority })), regionContract: this.regionCycle.contract, policy: { ...this.policy } };
  }
}
