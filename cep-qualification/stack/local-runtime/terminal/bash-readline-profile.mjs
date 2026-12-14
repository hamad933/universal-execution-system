// The per-exec rc is passed on a file descriptor. It does not edit container
// files, disable the native line editor, or evaluate any user text.
export const BASH_READLINE_INTEGRATION='CEP_BASH_READLINE_V1';

export function bashReadlineProfile(key){
  if(!/^[0-9a-f]{32}$/.test(key))throw Error('CONTAINER_READLINE_IDENTITY_INVALID');
  return String.raw`
__cep_mode_key='${key}'
__cep_mode_seq=0
[[ -r $HISTFILE ]] && history -r "$HISTFILE"
unset HISTFILE
PS1='\[\e]633;CEP;prompt\a\]container$ \[\e]633;CEP;input-origin;${key}\a\]'
PS2='\[\e]633;CEP;continuation\a\]> '
__cep_top_prompt() { printf '\033]633;CEP;new-prompt;%s\a' "$__cep_mode_key"; }
PROMPT_COMMAND=__cep_top_prompt
bind 'set enable-bracketed-paste on'
bind '"\e[3;5~": kill-word'
bind '"\C-i": menu-complete'
bind '"\e[Z": menu-complete-backward'
__cep_buffer() {
  local __cep_encoded
  __cep_encoded=$(printf '%s' "$READLINE_LINE" | base64 | tr -d '\n')
  printf '\033]633;CEP;readline;%s;%s;%s\a' "$__cep_mode_key" "$READLINE_POINT" "$__cep_encoded"
}
__cep_submit() {
  local __cep_text=$READLINE_LINE __cep_encoded __cep_nocase=0
  if [[ $__cep_text == *$'\n'* || $__cep_text == *$'\r'* ]]; then return; fi
  shopt -q nocasematch && __cep_nocase=1
  shopt -s nocasematch
  if [[ $__cep_text =~ ^[[:blank:]]*(:?sim|:ps|:?powershell|:real[[:blank:]]+powershell|:?container([[:blank:]]+[[:alnum:]][[:alnum:]_.-]{0,127})?)[[:blank:]]*$ ]]; then
    ((__cep_mode_seq+=1))
    __cep_encoded=$(printf '%s' "$__cep_text" | base64 | tr -d '\n')
    printf '\033]633;CEP;mode;%s;%s;%s\a' "$__cep_mode_key" "$__cep_mode_seq" "$__cep_encoded"
    READLINE_LINE= READLINE_POINT=0
  fi
  ((__cep_nocase)) || shopt -u nocasematch
}
__cep_move() {
  if [[ $READLINE_ARGUMENT =~ ^[0-9]+$ ]]; then READLINE_POINT=$READLINE_ARGUMENT; fi
  __cep_buffer
}
bind -x '"\e[79;91~": __cep_buffer'
bind -x '"\e[79;92~": __cep_submit'
bind -x '"\e[79;93~": __cep_move'
bind '"\e[79;94~": accept-line'
bind '"\e[79;95~": "\e[79;92~\e[79;94~"'
clear() { command clear "$@"; local status=$?; if (($# == 0 && status == 0)); then printf '\033]633;CEP;clear\a'; fi; return "$status"; }
`;
}
