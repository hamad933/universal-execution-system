import {SessionPresentation,clamp} from './models.js';
import {esc} from './workspace.js';
import {normalizeOperationalTerminalState,operationalInputAvailability,operationalStateData} from './operational/presentation.js';
export const RUNTIME_ADAPTER_CONTRACT=Object.freeze({id:'RuntimeAdapter',version:'1.0.0',compatibility:'SEMVER'});
/** Rendering adapter consumes session output; it never parses or executes input. */
export class DomTerminalRendererAdapter {
  id:string;kind:string;productReachable:boolean;
  constructor(){this.id='DomTerminalRendererAdapter';this.kind='TEST_ONLY_DOM';this.productReachable=false;}
  render(session,provider){const state=normalizeOperationalTerminalState(provider,session);return `<div class="terminal-state"><span class="state-token" data-state="${esc(operationalStateData(state.state))}" role="status" aria-live="polite">${esc(state.label)}</span>${state.detail?`<span class="runtime-detail">${esc(state.detail)}</span>`:''}</div><div class="terminal-output" role="log" aria-label="${esc(provider.label)} output ${esc(session.id)}" tabindex="0" dir="ltr" data-terminal-state="${esc(state.state)}">${session.lines.map(line=>`<div><span class="terminal-command">${esc(provider.prompt(session))} ${esc(line.command)}</span><pre>${esc(line.output)}</pre></div>`).join('')||`<p>${esc(provider.help)}</p>`}</div>`;}
}
/** Presentation never implements command interpretation. Provider input is adapter-owned. */
/** Legacy entrypoint is intentionally fail-closed; the live terminal is OperationalTerminalHost.
 * No former view lifecycle methods are usable after this constructor throws. */
export class OperationalView {
  constructor(_host:unknown,_provider:unknown,_workspace:unknown,_onChange:unknown,_renderer:unknown=null){
    throw Error('OPERATIONAL_VIEW_RETIRED_USE_OPERATIONAL_TERMINAL_HOST_XTERM');
  }
}
