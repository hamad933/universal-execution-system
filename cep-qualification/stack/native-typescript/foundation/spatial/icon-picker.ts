import {SPATIAL_NODE_ICONS,spatialNodeIcon,renderSpatialGlyph} from './node-icons.js';
import {productText as T} from '../global/preferences/language-policy.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const categoryName=id=>({network:T('شبكات','Network'),security:T('أمن','Security'),compute:T('حوسبة','Compute'),data:T('بيانات','Data'),identity:T('هوية','Identity'),service:T('خدمات','Services'),knowledge:T('معرفة','Knowledge'),workflow:T('سير عمل','Workflow'),custom:T('مخصص','Custom')})[id]||id;
export function spatialIconPickerMarkup(value='',type=''){
 const categories=[...new Set(SPATIAL_NODE_ICONS.map(icon=>icon.category))];
 return `<fieldset data-spatial-icon-picker data-icon-type="${esc(type)}"><legend>${T('الأيقونة','Icon')}</legend><input type="search" data-icon-filter aria-label="${T('بحث الأيقونات','Search icons')}" placeholder="${T('بحث الأيقونات…','Search icons…')}"><div class="spatial-icon-choice"><svg viewBox="0 0 132 64" data-icon-preview role="img" aria-label="${T('معاينة الأيقونة','Icon preview')}"></svg><select name="iconKey" aria-label="${T('الأيقونة المختارة','Selected icon')}"><option value="" ${!value?'selected':''}>${T('تلقائي حسب النوع','Automatic by type')}</option>${categories.map(category=>`<optgroup label="${categoryName(category)}">${SPATIAL_NODE_ICONS.filter(icon=>icon.category===category).map(icon=>`<option value="${icon.id}" ${icon.id===value?'selected':''}>${icon.id}</option>`).join('')}</optgroup>`).join('')}</select></div></fieldset>`;
}
export function bindSpatialIconPicker(root){
 const picker=root.querySelector('[data-spatial-icon-picker]');if(!picker)return;
 const select=picker.querySelector('select'),preview=picker.querySelector('[data-icon-preview]'),filter=picker.querySelector('[data-icon-filter]');
 const update=()=>{const icon=spatialNodeIcon({iconKey:select.value,type:root.querySelector('[name="type"]')?.value||picker.dataset.iconType});preview.innerHTML=renderSpatialGlyph(icon,'var(--accent)');preview.setAttribute('aria-label',T('معاينة: ','Preview: ')+icon.id);};
 filter.addEventListener('keydown',event=>{if(event.key==='Enter')event.preventDefault();});
 select.addEventListener('change',update);root.querySelector('[name="type"]')?.addEventListener('input',update);
 filter.addEventListener('input',()=>{const q=filter.value.trim().toLowerCase();for(const option of select.options){const icon=SPATIAL_NODE_ICONS.find(icon=>icon.id===option.value);option.hidden=!!q&&option.value!==select.value&&icon&&!`${icon.id} ${icon.category} ${icon.aliases.join(' ')} ${categoryName(icon.category)}`.toLowerCase().includes(q);}});
 const style=document.createElement('style');style.textContent='[data-spatial-icon-picker]{border:1px solid var(--line);border-radius:8px;padding:10px;min-inline-size:0;display:grid;gap:8px}[data-spatial-icon-picker] legend{font-size:12px;color:var(--text2)}.spatial-icon-choice{display:flex;align-items:center;gap:12px;min-inline-size:0}.spatial-icon-choice svg{inline-size:92px;block-size:54px;flex:none}.spatial-icon-choice select{min-inline-size:0;flex:1}';picker.append(style);update();
}
