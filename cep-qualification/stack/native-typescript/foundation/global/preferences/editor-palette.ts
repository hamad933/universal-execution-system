export const FACTORY_PALETTES={color:['','#77dcff','#8bbcff','#8fe3b0','#e8c46a','#ef9aa4'],highlight:['transparent','#59481f','#173f5e','#1c4b3d','#3e315e','#5b3038']};
const keyOf=kind=>kind==='highlight'?'highlightPalette':'textColorPalette';
export function normalizePaletteColor(value:string){
 const raw=String(value).trim().toLowerCase();
 if(raw==='transparent')return raw;
 if(/^#[\da-f]{3}$/.test(raw))return '#'+[...raw.slice(1)].map(c=>c+c).join('');
 if(/^#[\da-f]{6}$/.test(raw))return raw;
 const rgb=/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(raw);
 if(rgb&&rgb.slice(1).every(n=>Number(n)<=255))return '#'+rgb.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
 throw Error('PALETTE_OPAQUE_COLOR_REQUIRED');
}
export function sameAuthoredColor(left,right,doc=null){
 const normalize=value=>{const raw=String(value??'').trim().toLowerCase();try{return normalizePaletteColor(raw);}catch{}if(doc?.createElement){const style=doc.createElement('span').style;style.color=raw;return style.color||raw;}return raw;};
 return normalize(left)===normalize(right);
}
export function validateSelectionPalette(kind:string,raw:string){
 const defaults=FACTORY_PALETTES[kind];
 if(typeof raw!=='string')throw Error('PALETTE_PREFERENCE_INVALID');
 if(!defaults)throw Error('PALETTE_KIND_REQUIRED');
 if(!raw)return {colors:[...defaults],favorites:[...defaults],preferred:defaults[1]};
 const state=JSON.parse(raw);
 if(!Array.isArray(state.colors)||!state.colors.length||new Set(state.colors).size!==state.colors.length||typeof state.preferred!=='string'||!state.colors.includes(state.preferred))throw Error('PALETTE_PREFERENCE_INVALID');
 const colors=new Set(state.colors);
 for(const color of state.colors)if(!defaults.includes(color)&&normalizePaletteColor(color)!==color)throw Error('PALETTE_COLOR_INVALID');
 const favorites=state.favorites??state.colors;if(!Array.isArray(favorites)||new Set(favorites).size!==favorites.length||favorites.some(color=>!colors.has(color)))throw Error('PALETTE_FAVORITES_INVALID');
 return {colors:[...state.colors],favorites:[...favorites],preferred:state.preferred};
}
export function readSelectionPalette(kind:string,preferences:any=(globalThis as any).CEPFoundation?.preferences){return validateSelectionPalette(kind,preferences?.values?.()[keyOf(kind)]||'');}
