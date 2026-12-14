/** Private cooperative PSReadLine caret keys over Windows ConPTY. Explicit
 * virtual keys avoid layout-dependent ESC+letter synthesis. Ordinary terminal
 * typing, paste and application/TUI protocols retain their own input routes.
 * Microsoft terminal spec #4999: CSI Vk;Sc;Uc;Kd;Cs;Rc _. */
const altKey=(character       )=>{const key=character.toUpperCase().charCodeAt(0),unicode=character.charCodeAt(0);return `\x1b[${key};0;${unicode};1;2;1_\x1b[${key};0;${unicode};0;2;1_`;};
export const powerShellModeSubmitInput=()=>altKey('e');
export function powerShellCaretInput(offset            =null)        {
 if(offset===null)return altKey('q');
 if(!Number.isSafeInteger(offset)||offset<0)throw Error('NATIVE_CARET_OFFSET_INVALID');
 return Array.from(String(offset),altKey).join('')+altKey('g');
}

/** Preserve actual Ctrl+letter identity through ConPTY's keyboard-layout
 * translation. Clipboard shortcuts are consumed by the presentation first. */
export function windowsControlKeyInput(character       )        {
 if(!/^[a-z]$/i.test(character))throw Error('NATIVE_CONTROL_KEY_INVALID');
 const key=character.toUpperCase().charCodeAt(0),unicode=key-64;
 return `\x1b[${key};0;${unicode};1;8;1_\x1b[${key};0;${unicode};0;8;1_`;
}
