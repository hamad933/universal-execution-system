import { WorkspacePaneLayoutOwner, WORKSPACE_PANE_LAYOUT_OWNER } from './pane-layout.js';
import { TRANSIENT_FOCUS_OWNER } from './transient-focus.js';
import {
  WORKSPACE_REGION_CONTRACT,
  assertWorkspaceFamilyBinding,
  inspectWorkspaceRegions
} from './region-contract.js';

export const WORKSPACE_HOST_CONTRACT = Object.freeze({
  id: 'WorkspaceFoundationHost',
  version: '1.0.0',
  owner: 'WorkspaceHostKernel',
  familyNeutral: true,
  regionContract: WORKSPACE_REGION_CONTRACT,
  stateOwners: Object.freeze({
    panes: WORKSPACE_PANE_LAYOUT_OWNER,
    transients: TRANSIENT_FOCUS_OWNER,
    context: 'ContextDescriptorProvider'
  })
});

type WorkspaceHostState={
 surface:{preferredDensity:string;zoom:number;focusMode:boolean;bottomOpen:boolean;[key:string]:unknown};
 notes:Record<string,{id:string;[key:string]:unknown}>;
 transient:{open:boolean;kind:string|null;returnFocus:unknown};
 domain:{family:string;kind:string;bindingId:string;activeTarget:unknown};
 [key:string]:unknown;
};
export class WorkspaceHostKernel {
  declare commands:unknown;
  declare preferences:ConstructorParameters<typeof WorkspacePaneLayoutOwner>[0];
  declare binding:ReturnType<typeof assertWorkspaceFamilyBinding>;
  declare extension:Record<string,unknown>;
  declare panes:WorkspacePaneLayoutOwner;
  declare state:WorkspaceHostState;
  constructor({ commands, preferences, binding, extension = {}, viewportWidth = 1440 }) {
    this.commands = commands;
    this.preferences = preferences;
    this.binding = assertWorkspaceFamilyBinding(binding);
    this.extension = extension;
    this.panes = new WorkspacePaneLayoutOwner(preferences, { viewportWidth });
    const familyState = this.binding.createState({ extension });
    if (!familyState || typeof familyState !== 'object' || Array.isArray(familyState)) {
      throw new Error('WORKSPACE_FAMILY_STATE_INVALID');
    }
    const domainState = familyState.domain;
    const surfaceState = familyState.surface;
    if ((domainState != null && (typeof domainState !== 'object' || Array.isArray(domainState))) ||
        (surfaceState != null && (typeof surfaceState !== 'object' || Array.isArray(surfaceState)))) {
      throw new Error('WORKSPACE_FAMILY_STATE_INVALID');
    }
    this.state = {
      transient: { open: false, kind: null, returnFocus: null },
      ...familyState,
      // Compose nested family state without losing the shared region defaults.
      surface: { preferredDensity: 'comfortable', zoom: 1, focusMode: false, bottomOpen: false, ...surfaceState },
      domain: { family: this.binding.family, kind: this.binding.domainKind,
        bindingId: this.binding.id, activeTarget: null, ...domainState },
      notes: {}, // Note records are attached by NoteCatalogOwner, never from family overrides.
    };
  }

  commandContext(payload: Record<string, unknown> = {}) {
    if (payload == null || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('INVALID_WORKSPACE_COMMAND_PAYLOAD');
    return this.binding.commandContext({ state: this.state, payload, extension: this.extension }) || {};
  }

  inspect(root = document) {
    return {
      contract: WORKSPACE_HOST_CONTRACT,
      binding: this.binding.descriptor({ state: this.state }),
      domain: { ...this.state.domain },
      slots: inspectWorkspaceRegions(root),
      panes: this.panes.snapshot(typeof window !== 'undefined' ? window.innerWidth : 1440)
    };
  }
}
