import {renderStructuredImage,structuredImageUrl} from './image.js';
import {tableGrid} from './table.js';
import {renderStructuredTable} from './table-presentation.js';
import {captureStructuredTableScroll,restoreStructuredTableScroll} from './table-row-window.js';
import {activeStructuralViewportMutation} from '../global/viewport-intent.js';
import {STRUCTURED_TREE_KERNEL} from '../structured.js';
import type {StructuredBlock} from '../structured.js';
import {toggleTitleMarkup} from './rich-content.js';
import {bindStructuredMarquee} from './selection-dom-bridge.js';
import {productText as T,structuredBlockPlaceholder} from '../global/preferences/language-policy.js';
import {renderStructuredMath} from './math-presentation.js';
import {StructuredBlockRenderer} from './block-renderer.js';
import {renderEditableStructuredCode,resolveCodeLanguageState,renderStructuredCodeWithAnnotations,applyStructuredCodeViewPreferences,normalizeCodeLanguage,structuredCodeLanguages} from './code-block.js';
const escapeAttribute=value=>String(value??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

const measuredPaintSessions=new WeakMap();
const measuredPaintSelector='.block[data-structured-block-id]:not([data-type="table"],.structured-table-cell-scope *,:has(.structured-table-viewport),:has(.block[data-structured-block-id]))';
export function disposeStructuredMeasuredPaint(root){measuredPaintSessions.get(root)?.dispose();}
export function invalidateStructuredMeasuredPaint(row){
 if(!row)return;
 row.removeAttribute('data-structured-intrinsic-size');row.style.removeProperty('--structured-intrinsic-block-size');
}
/** Deferred paint is not a geometry estimator. The first layout of each new
 * node is real. Only a measured content-box may be used as an intrinsic size.
 * Dynamic nested objects/media retain ordinary layout ownership. */
export function bindStructuredMeasuredPaint(root){
 disposeStructuredMeasuredPaint(root);
 if(root.dataset.structuredViewportPaint!=='auto')return;
 const doc=root.ownerDocument,win=doc.defaultView;
 if(!win?.ResizeObserver)return;
 const rows=new Set(),dirty=new Set(),known=new WeakMap(),events=new win.AbortController();let width=null,frame=0,closed=false;
 const eligible=row=>row?.matches?.(measuredPaintSelector)&&root.contains(row)&&!row.closest('[hidden],[inert]')&&!row.querySelector('img,video,audio,canvas,iframe,object');
 const clear=row=>{invalidateStructuredMeasuredPaint(row);known.delete(row);if(rows.has(row))dirty.add(row);};
 const remember=(row,inline,block)=>{
   if(!Number.isFinite(inline)||!Number.isFinite(block)||inline<=0||block<=0)return;
   const prior=known.get(row);if(prior&&Math.abs(prior.inline-inline)<.01&&Math.abs(prior.block-block)<.01&&row.dataset.structuredIntrinsicSize==='measured')return;
   dirty.delete(row);known.set(row,{inline,block});row.style.setProperty('--structured-intrinsic-block-size',block+'px');row.dataset.structuredIntrinsicSize='measured';
 };
 const schedule=()=>{if(closed||frame)return;frame=win.requestAnimationFrame(()=>{
   frame=0;if(!root.isConnected){dispose();return;}
   // Re-enrollment requests a fresh browser measurement even when content
   // edits preserve the previous box dimensions. Avoid a synchronous layout
   // and style read for every leaf on the document-open path.
   for(const row of dirty){
     observer.unobserve(row);
     if(eligible(row))observer.observe(row);
     else rows.delete(row);
   }
   dirty.clear();
 });};
 const invalidateAll=()=>{for(const row of rows)clear(row);schedule();};
 const observer=new win.ResizeObserver(entries=>{
   if(!root.isConnected){dispose();return;}
   const owner=entries.find(e=>e.target===root),nextWidth=owner?.contentBoxSize?.[0]?.inlineSize??owner?.contentRect.width;
   if(nextWidth!==undefined){if(width!==null&&Math.abs(width-nextWidth)>.01){width=nextWidth;invalidateAll();return;}width=nextWidth;}
   for(const e of entries){const row=e.target;if(row===root)continue;
     if(!eligible(row)){clear(row);observer.unobserve(row);rows.delete(row);dirty.delete(row);continue;}
     const inline=e.contentBoxSize?.[0]?.inlineSize??e.contentRect.width,block=e.contentBoxSize?.[0]?.blockSize??e.contentRect.height,prior=known.get(row);
     if(prior&&Math.abs(prior.inline-inline)>.01){clear(row);schedule();continue;}
     // A skipped subtree's RO entry can be its fallback, never fresh proof.
     const content=row.firstElementChild;
     if(row.dataset.structuredIntrinsicSize!=='measured'||content?.checkVisibility?.({contentVisibilityAuto:true}))remember(row,inline,block);
   }
 });
 const enroll=row=>{if(!rows.has(row)&&eligible(row)){rows.add(row);observer.observe(row);}};
 const changes=new win.MutationObserver(records=>{
   if(!root.isConnected){dispose();return;}
   for(const record of records){const element=record.target.nodeType===1?record.target:record.target.parentElement,row=element?.closest?.('[data-structured-block-id]');if(row&&rows.has(row))clear(row);
     if(record.type==='attributes'&&record.attributeName==='hidden'&&!element.hidden){
       enroll(element);for(const descendant of element.querySelectorAll(measuredPaintSelector))enroll(descendant);
     }else if(record.type==='childList'){
       for(const node of record.removedNodes){if(node.nodeType!==1)continue;for(const removed of [node,...node.querySelectorAll('[data-structured-block-id]')])if(rows.has(removed)&&!root.contains(removed)){observer.unobserve(removed);rows.delete(removed);dirty.delete(removed);}}
       for(const node of record.addedNodes){if(node.nodeType!==1)continue;enroll(node);for(const child of node.querySelectorAll(measuredPaintSelector))enroll(child);}
     }
   }
   schedule();
 });
 const appearance=new win.MutationObserver(invalidateAll);
 const dispose=()=>{if(closed)return;closed=true;if(frame)win.cancelAnimationFrame(frame);observer.disconnect();changes.disconnect();appearance.disconnect();events.abort();measuredPaintSessions.delete(root);};
 measuredPaintSessions.set(root,{dispose});observer.observe(root);
 for(const row of root.querySelectorAll(measuredPaintSelector))enroll(row);
 changes.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['dir','hidden','data-resolved-direction']});
 appearance.observe(doc.documentElement,{attributes:true,attributeFilter:['dir','lang','style','data-theme','data-ui-scale']});
 doc.fonts?.addEventListener('loadingdone',invalidateAll,{signal:events.signal});
 win.addEventListener('resize',invalidateAll,{passive:true,signal:events.signal});
 // The first actual content-box measurement comes from the observer.
}

export const STRUCTURED_PRESENTATION_BRIDGE_CONTRACT=Object.freeze({
  id:'StructuredPresentationBridge',
  version:'1.2.0',
  compatibility:'SEMVER',
  owner:'Structured Surface Presentation',
  policyRevision:'structured-presentation-p03b-donor-interaction-r3',
  canonicalTruthOwnership:false,
  donorCompatibility:'W02_LIBRARY_EDITOR_v1.2.17'
});

export const STRUCTURED_INTERACTION_PRESENTATION_CONTRACT=Object.freeze({
  id:'StructuredInteractionPresentation',
  version:'1.1.0',
  compatibility:'SEMVER',
  owner:'StructuredPresentationBridge',
  donorAnchor:'W02_LIBRARY_EDITOR_v1.2.17::gapplus::primary+keyboard chooser / secondary direct Paragraph',
  canonicalTruthOwnership:false
});

export interface StructuredViewPreferences {codeWrap?:'scroll'|'wrap';codeShowCopyControls?:boolean;focusOnInput?:boolean;focusOnCommandRail?:boolean;focusOnBlockSelection?:boolean;density?:'compact'|'comfortable'|'relaxed';alignment?:string}

export const structuredInteractionGapKey=({parentId=null,index=0,depth=0}={})=>`${parentId??'ROOT'}::${Number(index)||0}::${Number(depth)||0}`;

const gripIcon='<svg class="icon structured-grip-icon" aria-hidden="true" viewBox="0 0 12 18" fill="currentColor"><circle cx="4" cy="4" r="1.1"/><circle cx="8" cy="4" r="1.1"/><circle cx="4" cy="9" r="1.1"/><circle cx="8" cy="9" r="1.1"/><circle cx="4" cy="14" r="1.1"/><circle cx="8" cy="14" r="1.1"/></svg>';
const plusIcon='<svg class="icon structured-plus-icon" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>';

export const STRUCTURED_INTERACTION_PRESENTATION_CSS=`
.structured-surface [contenteditable="true"]{unicode-bidi:plaintext;overflow-wrap:anywhere}
.structured-surface [contenteditable="true"] code{direction:ltr;unicode-bidi:isolate;white-space:pre-wrap}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"]{
  --structured-editor-gutter:46px;
  --structured-rail-line:rgba(91,147,173,.34);
  --structured-rail-line-active:rgba(104,171,201,.58);
  --structured-rail-dot:rgba(168,205,223,.78);
  --structured-accent:var(--accent,#38c7ff);
  --structured-focus:var(--focus,#78dcff);
  --structured-control-bg:#091a29;
  --structured-control-border:#28516a;
  --structured-control-fg:#8ba8b9;
  --structured-control-fg-active:#cbeeff;
  min-width:0;
}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockbody[data-code-line-numbers="true"]{padding-inline-start:46px}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockbody[data-code-line-numbers="true"]::before{content:attr(data-line-labels);position:absolute;inset-inline-start:10px;inset-block-start:0;width:24px;white-space:pre;color:var(--text3);text-align:end;pointer-events:none;user-select:none;font:inherit}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-blockarray{min-width:0;unicode-bidi:isolate}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block{position:relative;display:grid!important;grid-template-columns:var(--structured-editor-gutter) minmax(0,1fr)!important;align-items:start;min-width:0;width:100%!important;margin-inline-start:0!important;margin-inline-end:0!important;padding:0!important;gap:0!important;direction:inherit!important}
.structured-surface .structured-block-content[contenteditable="true"]:empty::before{content:attr(data-placeholder);color:var(--text3);pointer-events:none}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block-main{grid-column:2!important;grid-row:1!important;min-width:0;width:auto!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block-content[dir="ltr"]{direction:ltr!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block-content[dir="rtl"]{direction:rtl!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block-content{grid-column:auto!important;min-width:0!important;width:auto!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-children{min-width:0;unicode-bidi:isolate}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .handlecol{grid-column:1!important;grid-row:1!important;position:relative;width:var(--structured-editor-gutter)!important;min-width:var(--structured-editor-gutter)!important;margin:0!important;padding-inline:0!important;min-height:34px;align-self:stretch;opacity:0;transition:opacity .1s;direction:inherit!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block:hover>.handlecol,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block:focus-within>.handlecol{opacity:1}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .handlecol:focus-within{opacity:1}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockrailhit{position:absolute;inset-block:4px;left:50%;right:auto;transform:translateX(-50%);width:22px;border-radius:0;background:transparent;opacity:1;pointer-events:none}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockrailhit::before{content:"";position:absolute;inset-block:0;left:50%;right:auto;width:2px;border-radius:999px;background:var(--structured-rail-line);transform:translateX(-50%);opacity:.72;transition:background-color .11s ease,opacity .11s ease,box-shadow .11s ease}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockrailhit::after{content:"";position:absolute;inset-block-start:50%;left:50%;right:auto;width:2px;height:2px;border-radius:50%;background:var(--structured-rail-dot);box-shadow:0 -5px 0 var(--structured-rail-dot),0 5px 0 var(--structured-rail-dot);transform:translate(-50%,-50%);opacity:.42;transition:opacity .11s ease,background-color .11s ease}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block:hover>.handlecol .blockrailhit::before,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block:focus-within>.handlecol .blockrailhit::before,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block:focus-within>.handlecol .blockrailhit::before{background:var(--structured-rail-line-active);opacity:.9}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block:hover>.handlecol .blockrailhit::after,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block:focus-within>.handlecol .blockrailhit::after,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block:focus-within>.handlecol .blockrailhit::after{opacity:.72}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block:has(.blockhandle:hover)>.handlecol .blockrailhit::before,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block:has(.blockhandle:focus-visible)>.handlecol .blockrailhit::before{background:var(--structured-focus);opacity:1;box-shadow:0 0 0 1px rgba(56,199,255,.08)}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block:has(.blockhandle:hover)>.handlecol .blockrailhit::after,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block:has(.blockhandle:focus-visible)>.handlecol .blockrailhit::after{opacity:1}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockhandle{position:absolute;z-index:2;inset-block:4px;left:50%;right:auto;transform:translateX(-50%);width:22px;height:auto;margin:0;padding:0;border:0;border-radius:999px;background:transparent;box-shadow:none;display:flex;align-items:center;justify-content:center;color:#86a6b8;cursor:grab;touch-action:none;user-select:none}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockhandle:hover,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockhandle:focus-visible{color:#d8eef8;background:transparent;outline:0;box-shadow:none}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockhandle:active{cursor:grabbing}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockhandle .icon{width:8px;height:18px;opacity:0}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .structured-block[data-dragging="true"]>.handlecol .blockhandle{color:var(--structured-accent);cursor:grabbing}
/* UnifiedEditor owns interaction paint. Container shells never represent a text selection. */
.structured-surface[data-unified-editor="UnifiedEditor"] .toggle-shell{background:transparent!important;box-shadow:none!important;border:0!important;outline:0!important}
.structured-surface[data-unified-editor="UnifiedEditor"] .blockbody[contenteditable="true"]:focus,
.structured-surface[data-unified-editor="UnifiedEditor"] .toggle-title[contenteditable="true"]:focus{outline:0!important}
.structured-surface[data-unified-editor="UnifiedEditor"] .toggle-title:focus{background:transparent!important;box-shadow:none!important}
.structured-surface[data-unified-editor="UnifiedEditor"] .block[data-selected="true"]>.blockcontent>.blockbody:not(.toggle-shell),
.structured-surface[data-unified-editor="UnifiedEditor"] .block[data-block-selected="true"]>.blockcontent>.blockbody:not(.toggle-shell),
.structured-surface[data-unified-editor="UnifiedEditor"] .toggle-block[data-selected="true"]>.blockcontent>.toggle-shell>.toggle-head{box-shadow:inset 2px 0 0 rgba(56,199,255,.42)!important}
.structured-surface[data-unified-editor="UnifiedEditor"] .block[data-resolved-direction="rtl"][data-selected="true"]>.blockcontent>.blockbody:not(.toggle-shell),
.structured-surface[data-unified-editor="UnifiedEditor"] .toggle-block[data-resolved-direction="rtl"][data-selected="true"]>.blockcontent>.toggle-shell>.toggle-head{box-shadow:inset -2px 0 0 rgba(56,199,255,.42)!important}
.structured-surface[data-unified-editor="UnifiedEditor"] .blockhandle:focus-visible{outline:2px solid var(--structured-focus)!important;outline-offset:2px}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gap{position:relative;height:12px;display:grid!important;grid-template-columns:var(--structured-editor-gutter) minmax(0,1fr)!important;align-items:center;z-index:3;min-width:0;width:100%!important;margin-inline:0!important;padding-inline:0!important;direction:inherit!important;isolation:isolate;overflow:visible}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gaprail{position:relative!important;grid-column:2!important;grid-row:1!important;inset:auto!important;inset-inline-start:auto!important;inset-inline-end:auto!important;left:auto!important;right:auto!important;top:auto!important;bottom:auto!important;transform:none!important;min-width:0;width:auto!important;height:1px;background:transparent!important;transition:background .1s}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gap::after{pointer-events:none!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gapplus{position:relative!important;inset:auto!important;top:auto!important;left:auto!important;right:auto!important;pointer-events:auto!important;grid-column:1!important;grid-row:1!important;position:relative;width:28px;height:28px;min-width:28px;min-height:28px;justify-self:end;margin-inline-end:1px;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:transparent;color:var(--structured-control-fg);opacity:0;transform:scale(.82);cursor:pointer;transition:opacity .1s,transform .1s,color .1s;z-index:4}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gapplus::before{content:"";position:absolute;width:20px;height:20px;inset:50% auto auto 50%;transform:translate(-50%,-50%);border:1px solid rgba(93,172,210,.28);border-radius:50%;background:#0a2031;opacity:.82;transition:background-color .12s,border-color .12s,opacity .12s}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gap:hover .gaprail,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gap:focus-within .gaprail{background:linear-gradient(90deg,rgba(56,199,255,.03),rgba(56,199,255,.34),rgba(56,199,255,.03))!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gap:hover .gapplus,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gap:focus-within .gapplus{opacity:1;transform:scale(1);color:var(--structured-control-fg-active)}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gapplus:hover::before,
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gapplus:focus-visible::before{border-color:rgba(56,199,255,.72);background:#0d2b40;opacity:1}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gapplus:focus-visible{opacity:1;transform:scale(1);outline:0}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gapplus .icon{position:relative;z-index:1;width:13px;height:13px}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"][data-structured-mode="read"] .handlecol{opacity:0!important;pointer-events:none!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] [aria-disabled="true"]{cursor:not-allowed}
.structured-surface .structured-block-h2>.structured-block-main>.blockbody{font-size:16px;font-weight:650;line-height:1.4}
.structured-surface .structured-block-h3>.structured-block-main>.blockbody{font-size:14px;font-weight:650;line-height:1.4}
.structured-surface .structured-block-code>.structured-block-main>.blockbody{font-family:Consolas,Menlo,monospace;font-size:12px;line-height:1.65;unicode-bidi:plaintext;text-align:start}
.structured-surface .structured-block-bullet>.structured-block-main>.blockbody::before{content:'•';position:absolute;inset-inline-start:0;color:var(--text2)}
.structured-surface .structured-block-bullet>.structured-block-main>.blockbody{position:relative;padding-inline-start:15px}
.structured-surface .structured-block{margin-block-end:var(--structured-density-gap,var(--structured-block-gap,8px))!important}
.structured-surface[data-focus-input="false"] .blockbody:focus{background:transparent!important;box-shadow:none!important}
.structured-surface[data-focus-rail="false"] .blockrailhit::before,.structured-surface[data-focus-rail="false"] .blockrailhit::after{opacity:0!important}
.structured-surface[data-focus-selection="false"] .structured-block[data-selected="true"]>.structured-block-main>.blockbody{background:transparent!important;box-shadow:none!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block{display:grid!important;grid-template-columns:var(--structured-editor-gutter,46px) minmax(0,1fr)!important;direction:inherit!important;gap:0!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block>.blockcontent{grid-column:2!important;min-width:0!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockarray[data-depth]>.block{width:100%!important;max-width:100%!important;box-sizing:border-box;margin-inline:0!important;grid-template-columns:var(--structured-editor-gutter,46px) minmax(0,1fr)!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockarray[data-depth]>.block>.handlecol{grid-column:1!important;grid-row:1!important;width:var(--structured-editor-gutter,46px)!important;min-width:0!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockarray[data-depth]>.block>.blockcontent{grid-column:2!important;grid-row:1!important;width:auto!important;min-width:0!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockarray{width:100%;max-width:100%;box-sizing:border-box;margin-inline:0!important;padding-inline:0!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"][data-structured-mode="read"] .gap[aria-hidden="true"]{display:block!important;isolation:auto;z-index:auto}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gap::before,.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gap::after,.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .handlecol::before{content:none!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .toggle-children{min-width:0;padding-inline-start:min(12px,4%)}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .codebar{min-width:0;flex-wrap:wrap;gap:6px}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .codebar select{max-width:100%;min-width:0}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] [data-dir="rtl"],.structured-surface[data-presentation-owner="StructuredPresentationBridge"] [data-dir="ltr"]{unicode-bidi:isolate!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block[data-type="number"]>.blockcontent>.blockbody{position:relative;padding-inline-start:25px!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block[data-type="number"]>.blockcontent>.blockbody::before{left:auto!important;right:auto!important;inset-inline-start:3px!important;inset-inline-end:auto!important;width:18px;text-align:end;direction:ltr;unicode-bidi:isolate}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block[data-type="number"]>.blockcontent>.blockbody[dir="rtl"]::before{inset-inline-start:auto!important;inset-inline-end:auto!important;left:auto!important;right:3px!important}
.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .block[data-type="number"]>.blockcontent>.blockbody[dir="ltr"]::before{inset-inline-start:auto!important;inset-inline-end:auto!important;right:auto!important;left:3px!important}
/* Preserve canonical handle-column-1/content-column-2 ownership when older
   Library narrow-band donor rules invert the Grid columns. Keep the compact
   29px gutter without placing editable Arabic/English text in that rail. */
body[data-responsive-band="narrow"] #blockList.structured-surface[data-presentation-owner="StructuredPresentationBridge"]{--structured-editor-gutter:29px}
body[data-responsive-band="narrow"] #blockList.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockarray>.block{grid-template-columns:var(--structured-editor-gutter,29px) minmax(0,1fr)!important}
body[data-responsive-band="narrow"] #blockList.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockarray>.block>.handlecol{grid-column:1!important;grid-row:1!important}
body[data-responsive-band="narrow"] #blockList.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockarray>.block>.blockcontent{grid-column:2!important;grid-row:1!important;min-width:0!important}


.structured-surface[data-structured-mode="edit"]:has(.block:hover) .block:not(:hover)>.handlecol,.structured-surface[data-structured-mode="edit"] .block:has(.block:hover)>.handlecol,.structured-surface[data-structured-mode="edit"] .block:has(.block:focus-within)>.handlecol{opacity:0!important}
@media(prefers-reduced-motion:reduce){.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .handlecol,.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gaprail,.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .gapplus,.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockrailhit::before,.structured-surface[data-presentation-owner="StructuredPresentationBridge"] .blockrailhit::after{transition:none!important}}
`;

const interactionMap=(interaction,key)=>interaction&&typeof interaction==='object'&&interaction[key]&&typeof interaction[key]==='object'?interaction[key]:Object.freeze({});

export class StructuredPresentationBridge{
 owner:string;contract:typeof STRUCTURED_PRESENTATION_BRIDGE_CONTRACT;renderer:StructuredBlockRenderer;
  private readonly toggleProjections=new WeakMap<HTMLElement,(block:StructuredBlock,open:boolean)=>boolean>();
  constructor({renderer}:{renderer?:StructuredBlockRenderer}={}){
    if(!(renderer instanceof StructuredBlockRenderer)||renderer.owner!=='StructuredBlockRenderer')throw Error('STRUCTURED_BLOCK_RENDERER_REQUIRED');
    this.owner='StructuredPresentationBridge';this.contract=STRUCTURED_PRESENTATION_BRIDGE_CONTRACT;this.renderer=renderer;
  }
  patchRichContent(body:HTMLElement,html:string){
    if(body.innerHTML===html)return;const projected=body.ownerDocument.createElement('div');projected.innerHTML=html;
    const sync=(current:Node,next:Node)=>{
      if(current.isEqualNode(next))return;
      if(current.nodeType===3){current.nodeValue=next.nodeValue;return;}
      if(current.nodeType===1){const element=current as Element,target=next as Element;for(const attribute of Array.from(element.attributes))if(!target.hasAttribute(attribute.name))element.removeAttribute(attribute.name);for(const attribute of Array.from(target.attributes))if(element.getAttribute(attribute.name)!==attribute.value)element.setAttribute(attribute.name,attribute.value);}
      for(let index=0;index<next.childNodes.length;index++){const incoming=next.childNodes[index],existing=current.childNodes[index];if(!existing)current.appendChild(incoming.cloneNode(true));else if(existing.nodeType!==incoming.nodeType||existing.nodeName!==incoming.nodeName||(existing as Element).namespaceURI!==(incoming as Element).namespaceURI)current.replaceChild(incoming.cloneNode(true),existing);else sync(existing,incoming);}
      while(current.childNodes.length>next.childNodes.length)current.removeChild(current.lastChild!);
    };
    // Preserve the editable's own presentation attributes and listeners.
    for(let index=0;index<projected.childNodes.length;index++){const incoming=projected.childNodes[index],existing=body.childNodes[index];if(!existing)body.appendChild(incoming.cloneNode(true));else if(existing.nodeType!==incoming.nodeType||existing.nodeName!==incoming.nodeName)body.replaceChild(incoming.cloneNode(true),existing);else sync(existing,incoming);}
    while(body.childNodes.length>projected.childNodes.length)body.removeChild(body.lastChild!);
  }
  descriptor(){return {owner:this.owner,contract:this.contract,interactionPresentation:STRUCTURED_INTERACTION_PRESENTATION_CONTRACT,rendererOwner:this.renderer.owner,canonicalTruthOwnership:false,donorCompatibility:this.contract.donorCompatibility};}
  revealToggle(root:HTMLElement,block:StructuredBlock,open=true){return this.toggleProjections.get(root)?.(block,open)??false;}
  blockIdFromTarget(target){return target?.closest?.('[data-structured-block-id],[data-block-id]')?.getAttribute?.('data-structured-block-id')||target?.closest?.('[data-block-id]')?.getAttribute?.('data-block-id')||null;}
  _gapDescriptor(nodes,parentId,depth,index){
    const before=nodes?.[index]?.canonicalBlockId||null,after=index>0?nodes?.[index-1]?.canonicalBlockId||null:null;
    return Object.freeze({kind:'gap',parentId:parentId||null,index,depth,beforeBlockId:before,afterBlockId:after,key:structuredInteractionGapKey({parentId,index,depth})});
  }
  gapHTML(nodes,parentId,depth,index,mode,interaction){
    const gap=this._gapDescriptor(nodes,parentId,depth,index),state=interactionMap(interaction?.gaps,gap.key),enabled=mode==='edit'&&state.enabled===true,relation=gap.afterBlockId&&gap.beforeBlockId?'between':gap.afterBlockId?'after':'before';
    const targetAttrs=`data-structured-target-kind="gap" data-structured-parent-id="${escapeAttribute(gap.parentId||'')}" data-structured-index="${gap.index}" data-structured-depth="${gap.depth}" data-structured-after-block-id="${escapeAttribute(gap.afterBlockId||'')}" data-structured-before-block-id="${escapeAttribute(gap.beforeBlockId||'')}" data-structured-gap-key="${escapeAttribute(gap.key)}"`;
    const button=enabled?`<button type="button" class="gapplus structured-gapplus" data-structured-insertion-trigger="true" data-structured-primary-action="chooser" data-structured-keyboard-action="chooser" data-structured-secondary-action="insert-paragraph" data-insert-gap="${gap.index}" ${targetAttrs} aria-label="${T('إدراج كتلة هنا؛ المستوى','Insert block here; level')} ${gap.depth}" title="${T('إدراج كتلة هنا','Insert block here')}">${plusIcon}</button>`:'';
    return `<div class="gap structured-insertion-gap" data-component="StructuredGapInserter" data-presentation-owner="StructuredPresentationBridge" data-interaction-owner="StructuredSurfaceHost" data-insertion-owner="${escapeAttribute(state.insertionOwner||'StructuredInsertionTargetOwner')}" data-action-owner="${escapeAttribute(state.actionOwner||'StructuredActionDescriptorOwner')}" data-availability-owner="${escapeAttribute(state.availabilityOwner||'StructuredCommandAvailabilityOwner')}" data-interactive="${enabled?'true':'false'}" data-availability-code="${escapeAttribute(state.code||'UNPROJECTED')}" ${targetAttrs} style="direction:inherit!important" role="presentation">${button}<span class="gaprail" aria-hidden="true"></span></div>`;
  }
  _levelHTML(nodes,parentId,depth,mode,interaction,{root=false}={}){
    const list=Array.isArray(nodes)?nodes:[],body=[];
    for(let index=0;index<=list.length;index++){
      body.push(this.gapHTML(list,parentId,depth,index,mode,interaction));
      if(index<list.length)body.push(this.nodeHTML(list[index],interaction));
    }
    const cls=root?'structured-blockarray blockarray':'structured-children structured-blockarray blockarray';
    const parentAttr=parentId?escapeAttribute(parentId):'';
    return `<div class="${cls}" data-parent-block-id="${parentAttr}" data-depth="${depth}" data-children-visible="true" data-presentation-owner="StructuredPresentationBridge">${body.join('')}</div>`;
  }
  _tableHTML(node,interaction){
    const block=node.tableBlock,children=new Map(node.children.map(cell=>[cell.canonicalBlockId,cell]));
    const body=tableGrid(block).map(row=>'<tr>'+row.map(cell=>{
      const contents=cell.contents.map(item=>{
        const scope:any=children.get(item.id);
        return scope?this._levelHTML(scope.children,scope.canonicalBlockId,scope.depth+1,scope.mode,interaction):'';
      }).join('');
      return '<td rowspan="'+cell.rowSpan+'" colspan="'+cell.columnSpan+'">'+contents+'</td>';
    }).join('')+'</tr>').join('');
    return '<div class="structured-table-viewport"><table>'+ (block.table.caption?'<caption>'+escapeAttribute(block.table.caption)+'</caption>':'')+'<tbody>'+body+'</tbody></table></div>';
  }
  nodeHTML(node,interaction=null){
    const blockState=interactionMap(interaction?.blocks,node.canonicalBlockId),childrenVisible=node.childrenVisible!==false;
    const children=(!node.tableBlock&&childrenVisible&&(node.children?.length||node.isToggle))?this._levelHTML(node.children||[],node.canonicalBlockId,node.depth+1,node.mode,interaction):'';
    const editable=node.editable?'true':'false',selected=node.selected?'true':'false';
    const toggle=node.isToggle?'true':'false',open=node.open?'true':'false',background=node.background==='soft'?'soft':'none',align=['start','center','end'].includes(node.align)?node.align:'start';
    const classes=['structured-block','block',`structured-block-${escapeAttribute(node.type)}`,node.isToggle?'toggle-block':'',node.selected?'is-selected':'',node.isToggle?(node.open?'is-open':'is-collapsed'):'',`is-align-${align}`,background==='soft'?'has-background-soft':''].filter(Boolean).join(' ');
    const toggleAria=node.isToggle?` aria-expanded="${open}"`:'';
    const handleEnabled=node.mode==='edit'&&blockState.handleEnabled===true,dragEnabled=handleEnabled&&blockState.dragEnabled!==false;
    const handleDisabled=handleEnabled?'':` disabled aria-disabled="true" tabindex="-1"`;
    const gutter=`<div class="handlecol structured-handle-column" aria-label="${T('أدوات الكتلة','Block controls')}"><span class="blockrailhit" data-block-rail="${escapeAttribute(node.canonicalBlockId)}" aria-hidden="true"></span><button type="button" class="blockhandle structured-block-handle" data-structured-block-handle="true" data-block-handle="${escapeAttribute(node.canonicalBlockId)}" data-structured-action-target="${escapeAttribute(node.canonicalBlockId)}" data-structured-drag-enabled="${dragEnabled?'true':'false'}" aria-label="${T('أوامر الكتلة؛ انقر أو اسحب لإعادة الترتيب','Block actions; activate or drag to reorder')}" aria-haspopup="menu" aria-keyshortcuts="Shift+F10"${handleDisabled}>${gripIcon}</button></div>`;
    return `<section class="${classes}" data-structured-block-id="${escapeAttribute(node.canonicalBlockId)}" data-block-id="${escapeAttribute(node.canonicalBlockId)}" data-type="${escapeAttribute(node.type)}" data-canonical-path="${escapeAttribute(node.canonicalPath.join('/'))}" data-parent-block-id="${escapeAttribute(node.parentBlockId||'')}" data-index="${node.index}" data-depth="${node.depth}" data-tree-depth="${node.depth}" data-mode="${escapeAttribute(node.mode)}" data-selected="${selected}" data-structured-toggle="${toggle}" data-toggle-open="${open}" data-children-visible="${childrenVisible?'true':'false'}" data-align="${align}" data-background="${background}" data-renderer-owner="${escapeAttribute(node.owner)}" data-rich-content-owner="${escapeAttribute(node.richContentOwner)}" data-direction-owner="${escapeAttribute(node.directionOwner)}" data-resolved-direction="${escapeAttribute(node.direction)}" data-presentation-owner="StructuredPresentationBridge" data-selection-owner="${escapeAttribute(blockState.selectionOwner||'StructuredSelectionKernel')}" data-action-owner="${escapeAttribute(blockState.actionOwner||'StructuredActionDescriptorOwner')}" data-drag-drop-owner="${escapeAttribute(blockState.dragDropOwner||'StructuredDragDropOwner')}"${toggleAria} style="--structured-block-direction:${node.direction};--structured-block-gap:${node.presentation.blockGapPx}px;--structured-indent:${node.presentation.indentPx}px;margin-inline-start:${node.presentation.indentPx}px;margin-block-end:${node.presentation.blockGapPx}px;text-align:${align};background-color:${background==='soft'?'#eef6fa':'transparent'}">${gutter}<div class="structured-block-main">${node.isToggle?`<button type="button" class="toggle-trigger" data-structured-toggle-trigger="${escapeAttribute(node.canonicalBlockId)}" aria-expanded="${open}" aria-label="${T('طي أو فتح القسم','Collapse or expand section')}">${open?'▾':'▸'}</button>`:''}${node.tableBlock?this._tableHTML(node,interaction):node.imageBlock?'<figure class="structured-image"><img loading="lazy" alt="'+escapeAttribute(node.imageBlock.image.alt)+'" src="'+escapeAttribute(structuredImageUrl(node.imageBlock.image.assetId))+'"></figure>':`<div class="structured-block-content blockcontent blockbody" dir="${escapeAttribute(node.direction)}" data-placeholder="${escapeAttribute(structuredBlockPlaceholder(node.type))}" data-editable-block data-structured-editable="${editable}" contenteditable="${editable}" aria-readonly="${node.editable?'false':'true'}">${node.html}</div>`}${children}</div></section>`;
  }
  toHTML(projection,{interaction=null}={}){
    if(projection?.owner!=='StructuredBlockRenderer')throw Error('STRUCTURED_RENDER_PROJECTION_REQUIRED');
    const root=`<div class="structured-surface" data-structured-document-id="${escapeAttribute(projection.documentId)}" data-structured-mode="${escapeAttribute(projection.mode)}" data-renderer-policy="${escapeAttribute(projection.policy.revision)}" data-renderer-owner="${escapeAttribute(projection.owner)}" data-presentation-owner="StructuredPresentationBridge" data-interaction-presentation="${escapeAttribute(STRUCTURED_INTERACTION_PRESENTATION_CONTRACT.id)}">${this._levelHTML(projection.blocks,null,0,projection.mode,interaction,{root:true})}</div>`;
    return `<style data-structured-interaction-presentation-style="${escapeAttribute(STRUCTURED_INTERACTION_PRESENTATION_CONTRACT.version)}">${STRUCTURED_INTERACTION_PRESENTATION_CSS}</style>${root}`;
  }
  localizeTextBlocks(root:HTMLElement){
    if(root.querySelector('.block:is([data-type="image"],[data-type="table"])'))return false;
    const doc=root.ownerDocument;
    const controls=T('أدوات الكتلة','Block controls',doc),actions=T('أوامر الكتلة؛ انقر للقائمة واسحب لنقل الفرع','Block actions; activate or drag to reorder',doc);
    const edit=T('تحرير الكتلة','Edit block',doc),insert=T('إدراج كتلة هنا','Insert block here',doc),insertAt=T('إدراج كتلة هنا؛ المستوى','Insert block here; level',doc);
    const toggleTitle=T('عنوان القسم القابل للطي','Collapsible section title',doc);
    for(const handle of root.querySelectorAll<HTMLElement>('[data-structured-block-handle]')){
      handle.setAttribute('aria-label',actions);handle.parentElement.setAttribute('aria-label',controls);
    }
    const placeholders=new Map<string,string>();
    for(const body of root.querySelectorAll<HTMLElement>(':is(.blockbody,.toggle-title)[data-structured-editable]')){
      const type=body.closest<HTMLElement>('[data-block-id]')?.dataset.type;
      if(!placeholders.has(type))placeholders.set(type,structuredBlockPlaceholder(type,doc));
      body.setAttribute('aria-label',type==='toggle'?toggleTitle:edit);body.dataset.placeholder=placeholders.get(type);
    }
    for(const gap of root.querySelectorAll<HTMLButtonElement>('[data-structured-insertion-trigger]')){
      gap.title=insert;gap.setAttribute('aria-label',`${insertAt} ${gap.dataset.structuredDepth}`);
    }
    for(const toggle of root.querySelectorAll<HTMLElement>('[data-structured-toggle-trigger]'))toggle.setAttribute('aria-label',toggle.getAttribute('aria-expanded')==='true'?T('طي القسم','Collapse section',doc):T('توسيع القسم','Expand section',doc));
    for(const count of root.querySelectorAll<HTMLElement>('.toggle-count'))count.setAttribute('aria-label',`${count.textContent} ${T('عناصر داخلية','child blocks',doc)}`);
    for(const empty of root.querySelectorAll<HTMLElement>('.toggle-empty'))empty.textContent=T('القسم فارغ · أدرج فقرة للبدء.','Empty section · insert a paragraph to begin.',doc);
    for(const button of root.querySelectorAll<HTMLButtonElement>('[data-structured-copy-code]')){
      button.setAttribute('aria-label',T('نسخ الكود حسب تفضيل الحافظة','Copy code using clipboard preference',doc));
      button.querySelector('span').textContent=T('نسخ','Copy',doc);
    }
    const codeLanguage=T('لغة الكود','Code language',doc);
    for(const language of root.querySelectorAll<HTMLSelectElement>('[data-structured-code-language]')){
      language.setAttribute('aria-label',codeLanguage);language.parentElement.querySelector('.sr-only').textContent=codeLanguage;
    }
    return true;
  }
  renderInto(root:HTMLElement,projection,{interaction=null,preferences={},resolveBlock=null,selection=null}:{interaction?:unknown;preferences?:StructuredViewPreferences;resolveBlock?:(id:string)=>StructuredBlock|undefined;selection?:unknown}={}){
    if(!root?.ownerDocument)throw Error('STRUCTURED_PRESENTATION_ROOT_REQUIRED');
    const doc=root.ownerDocument,flatNodes=this.renderer.flatten(projection),nodes=new Map(flatNodes.map(node=>[node.canonicalBlockId,node]));
    const blocks=projection.blocks.map(node=>resolveBlock?.(node.canonicalBlockId));
    if(blocks.some(block=>!block))throw Error('STRUCTURED_CANONICAL_BLOCK_REQUIRED');
    const raw=block=>String(block.codeText??block.html??'');
    const selectedId=[...nodes.values()].find(node=>node.selected)?.canonicalBlockId||null;
    const decorateRow=(row:HTMLElement,block:StructuredBlock)=>{
      const node=nodes.get(block.id);
      row.dataset.structuredBlockId=block.id;
      if(['h2','h3'].includes(block.type))row.dataset.headingLevel=String(block.headingLevel??Number(block.type[1]));
      row.dataset.canonicalPath=node.canonicalPath.join('/');row.dataset.parentBlockId=node.parentBlockId||'';row.dataset.index=String(node.index);
      const handle=row.querySelector<HTMLButtonElement>(':scope>.handlecol [data-block-handle]'),state=interactionMap((interaction as {blocks?:Record<string,unknown>})?.blocks,block.id);
      if(handle){handle.dataset.structuredBlockHandle='true';handle.dataset.structuredDragEnabled=String(state.dragEnabled!==false);handle.disabled=projection.mode!=='edit'||state.handleEnabled!==true;}
      const body=row.querySelector<HTMLElement>(':scope>.blockcontent>.toggle-shell>.toggle-head>.toggle-title,:scope>.blockcontent>.blockbody[data-editable-block]');
      if(body){
        body.dataset.structuredEditable=String(node.editable);body.dataset.resolvedDirection=node.direction;
        if(projection.mode==='read'&&row.dataset.headingLevel){body.setAttribute('role','heading');body.setAttribute('aria-level',row.dataset.headingLevel);}
      }
      const toggle=row.querySelector<HTMLElement>(':scope>.blockcontent>.toggle-shell>.toggle-head>.toggle-trigger');if(toggle)toggle.dataset.structuredToggleTrigger=block.id;
      const lang=row.querySelector<HTMLElement>(':scope>.blockcontent>.codebar [data-code-language]');if(lang)lang.dataset.structuredCodeLanguage=block.id;
      const copy=row.querySelector<HTMLElement>(':scope>.blockcontent>.codebar [data-code-copy]');if(copy)copy.dataset.structuredCopyCode='true';
    };
    const tableScroll=root.dataset.structuredPresentationDocument===projection.documentId?captureStructuredTableScroll(root):[];
    const structural=activeStructuralViewportMutation(root);
    const seeds=new Map(tableScroll.map(state=>[state.id,state]));
    const presenter=createAcceptedRuntimeStructuredPresentationOwner({
      tableProjectionState:id=>{
        if(!structural||activeStructuralViewportMutation(root)!==structural)return null;
        const state=seeds.get(id);return state?{...state,placement:structural.realizations?.get(id)}:null;
      },
      document:doc,escape:escapeAttribute,svg:id=>id==='i-grip'?gripIcon:`<svg class="icon" aria-hidden="true"><use href="#${id}"></use></svg>`,
      typeLabel:type=>type,selectedBlock:()=>selectedId,decorateRow,tableViewDocumentId:projection.documentId,
      editableForSurface:()=>projection.mode==='edit',resolvedDirection:block=>nodes.get(block.id)?.direction||'auto',
      localIndent:block=>Math.max(0,Math.min(8,Number(block.indent)||0)),blockText:block=>nodes.get(block.id)?.copyText||'',
      placeholder:type=>structuredBlockPlaceholder(type),
      renderGap:(_surface,parentId,depth,index)=>{
        if(projection.mode==='read'){
          const space=doc.createElement('div');space.className='gap structured-insertion-gap';
          space.setAttribute('aria-hidden','true');return space;
        }
        const list=parentId?nodes.get(parentId)?.children:projection.blocks,box=doc.createElement('div');
        box.innerHTML=this.gapHTML(list,parentId,depth,index,projection.mode,interaction);
        return box.firstElementChild;
      },
      renderCodeMarkup:block=>renderEditableStructuredCode(raw(block),resolveCodeLanguageState(block,raw(block)).resolved,preferences,block.annotations||[]),
      codeRaw:raw,inferCodeLanguage:block=>resolveCodeLanguageState(block,raw(block)).resolved,
      canOwnChildren:type=>STRUCTURED_TREE_KERNEL.canOwnChildren(type),preferences:()=>preferences,resolveBlockForRow:row=>resolveBlock?.(row.dataset.blockId)
    });
    root.querySelectorAll<HTMLElement & {__codeGutterDispose?:()=>void}>('[data-type=code] .blockbody').forEach(body=>body.__codeGutterDispose?.());
    root.classList.add('structured-surface');root.dataset.presentationOwner=presenter.owner;root.dataset.editorCore='UnifiedEditorCore';root.dataset.structuredMode=projection.mode;
    const flatDeepText=flatNodes.some(node=>node.depth>32)&&!flatNodes.some(node=>node.isToggle||node.tableBlock||node.imageBlock);
    const surfaceKey=root.dataset.editorSurface||'main';
    disposeStructuredMeasuredPaint(root);
    root.replaceChildren(flatDeepText?presenter.renderDeepTextOutline(blocks,surfaceKey):presenter.renderBlockArray(blocks,surfaceKey,null,0));
    this.toggleProjections.set(root,(block,open)=>{
      const node=nodes.get(block.id),row=root.querySelector<HTMLElement>(`[data-structured-block-id="${CSS.escape(block.id)}"]`);
      const children=row?.querySelector<HTMLElement>(':scope > .blockcontent > .toggle-shell > .toggle-children');
      const button=row?.querySelector<HTMLButtonElement>(':scope > .blockcontent > .toggle-shell > .toggle-head > .toggle-trigger');
      if(!node?.isToggle||!row||!children||!button)return false;
      if(open&&!children.firstChild&&block.children?.length){
        children.append(presenter.renderBlockArray(block.children,surfaceKey,block.id,node.depth+1));
        presenter.applyCodeViewPreferences(children);
        void renderStructuredMath(root);
      }
      row.dataset.open=String(open);
      children.hidden=!open;
      button.setAttribute('aria-expanded',String(open));
      button.setAttribute('aria-label',open?T('طي القسم','Collapse section',doc):T('توسيع القسم','Expand section',doc));
      return true;
    });
    root.dataset.structuredPresentationDocument=projection.documentId;
    restoreStructuredTableScroll(root,tableScroll);
    presenter.applyCodeViewPreferences(root);bindStructuredMeasuredPaint(root);bindStructuredMarquee(root,selection);
    void renderStructuredMath(root);
    return {owner:this.owner,rendered:true,documentId:projection.documentId,mode:projection.mode,blockCount:projection.blockCount,canonicalTruthOwnership:false,interactionPresentation:STRUCTURED_INTERACTION_PRESENTATION_CONTRACT.id,donorCompatibility:this.contract.donorCompatibility};
  }

}

const requiredFunction=(env,name)=>{if(typeof env?.[name]!=='function')throw Error(`STRUCTURED_DONOR_PRESENTATION_ENV_REQUIRED:${name}`);return env[name];};

function applyBlockAlignment(body:HTMLElement|null,block:StructuredBlock|undefined,preferences:StructuredViewPreferences){
  if(!body||!block||block.type==='code')return;
  const align=block.align&&block.align!=='start'?block.align:preferences.alignment||'start';
  body.style.setProperty('text-align',align,'important');
}

/**
 * Compatibility projector for the accepted Library runtime. It is deliberately
 * presentation-only: callers retain canonical Structured document, command,
 * mutation, history, selection, and provider truth. The DOM shape is extracted
 * from the accepted W02 Library donor rather than recreated as a lookalike.
 */
export function createAcceptedRuntimeStructuredPresentationOwner(environment:{document?:Document;[key:string]:unknown}={}){
  const presentationDoc=environment?.document;if(presentationDoc?.head&&!presentationDoc.querySelector('[data-shared-structured-interaction-style]')){const style=presentationDoc.createElement('style');style.dataset.sharedStructuredInteractionStyle='true';style.textContent=STRUCTURED_INTERACTION_PRESENTATION_CSS;presentationDoc.head.append(style);}
  const doc=environment.document||globalThis.document;
  if(!doc?.createElement)throw Error('STRUCTURED_DONOR_PRESENTATION_DOCUMENT_REQUIRED');
  const esc=requiredFunction(environment,'escape');
  const svg=requiredFunction(environment,'svg');
  const typeLabel=requiredFunction(environment,'typeLabel');
  const selectedBlock=requiredFunction(environment,'selectedBlock');
  const editableForSurface=requiredFunction(environment,'editableForSurface');
  const resolvedDirection=requiredFunction(environment,'resolvedDirection');
  const localIndent=requiredFunction(environment,'localIndent');
  const blockText=requiredFunction(environment,'blockText');
  const placeholder=requiredFunction(environment,'placeholder');
  const renderGap=requiredFunction(environment,'renderGap');
  const renderCodeMarkup=requiredFunction(environment,'renderCodeMarkup');
  const codeRaw=requiredFunction(environment,'codeRaw');
  const inferCodeLanguage=requiredFunction(environment,'inferCodeLanguage');
  const canOwnChildren=requiredFunction(environment,'canOwnChildren');
  const preferences=requiredFunction(environment,'preferences');
  const resolveBlockForRow=requiredFunction(environment,'resolveBlockForRow');
  const decorateRow=typeof environment.decorateRow==='function'?environment.decorateRow:null;
  const tableViewDocumentId=typeof environment.tableViewDocumentId==='string'?environment.tableViewDocumentId:undefined;

  const owner={
    owner:'StructuredPresentationBridge',
    contract:STRUCTURED_PRESENTATION_BRIDGE_CONTRACT,
    canonicalTruthOwnership:false,
    donorCompatibility:STRUCTURED_PRESENTATION_BRIDGE_CONTRACT.donorCompatibility,
    renderDeepTextOutline(blocks,surfaceKey){
      const list=doc.createElement('div');list.className='blockarray';list.dataset.depth='0';list.dataset.presentationOwner=this.owner;list.setAttribute('role','list');
      const frames=[{blocks,parentId:null,depth:0,index:0}];
      while(frames.length){
        const frame=frames.at(-1)!,{blocks,parentId,depth}=frame,index=frame.index++;
        list.append(renderGap(surfaceKey,parentId,depth,index,blocks));
        if(index===blocks.length){frames.pop();continue;}
        const block=blocks[index];
        const row=this.renderBlock(block,surfaceKey,parentId,depth,index,()=>doc.createDocumentFragment());
        row.setAttribute('aria-level',String(depth+1));
        if(depth)row.style.setProperty('padding-inline-start',`min(${Math.min(depth,6)*8}px, 15%)`);
        list.append(row);
        if(block.children?.length)frames.push({blocks:block.children,parentId:block.id,depth:depth+1,index:0});
      }
      return list;
    },
    renderBlockArray(blocks,surfaceKey,parentId,depth){
      const pending=[];
      let building=true;
      const addLevel=(branch,parent,level)=>{
        if(!building)return this.renderBlockArray(branch,surfaceKey,parent,level);
        const wrap=doc.createElement('div');
        wrap.className='blockarray';wrap.dataset.depth=String(level);wrap.dataset.parentId=parent||'';
        wrap.dataset.presentationOwner=this.owner;wrap.setAttribute('role','list');
        pending.push({wrap,list:Array.isArray(branch)?branch:[],parent,level});
        return wrap;
      };
      const result=addLevel(blocks,parentId,depth);
      while(pending.length){
        const {wrap,list,parent,level}=pending.pop();
        for(let index=0;index<=list.length;index++){
          const gap=renderGap(surfaceKey,parent,level,index,list),adjacent=list[index]||list[index-1];
          if(adjacent)gap.style.setProperty('direction','inherit','important');
          wrap.append(gap);
          if(index<list.length)wrap.append(this.renderBlock(list[index],surfaceKey,parent,level,index,addLevel));
        }
      }
      building=false;
      return result;
    },
    renderBlock(block,surfaceKey,parentId,depth,index,renderChildren=(branch,parent,level)=>this.renderBlockArray(branch,surfaceKey,parent,level)){
      const row=doc.createElement('div');
      row.className=`block ${block.type==='toggle'?'toggle-block':''}`;
      row.dataset.blockId=block.id;
      row.dataset.type=block.type;
      row.dataset.depth=String(depth);
      row.dataset.treeDepth=String(depth);
      row.dataset.parentId=parentId||'';
      row.dataset.surface=surfaceKey;
      row.dataset.selected=String(selectedBlock(surfaceKey)===block.id);
      row.dataset.presentationOwner=this.owner;
      row.setAttribute('role','listitem');
      if(block.type==='toggle')row.dataset.open=String(block.open!==false);
      const editable=editableForSurface(surfaceKey),resolved=resolvedDirection(block),direction=resolved;
      row.style.setProperty('direction','inherit','important');row.style.setProperty('--structured-block-direction',direction);row.dataset.resolvedDirection=direction;
      const gutter=`<div class="handlecol" aria-label="${T('أدوات الكتلة','Block controls',doc)}"><span class="blockrailhit" data-block-rail="${esc(block.id)}"></span><button class="blockhandle" data-block-handle="${esc(block.id)}" aria-label="${T('أوامر الكتلة؛ انقر للقائمة واسحب لنقل الفرع','Block actions; activate or drag to reorder',doc)}" aria-haspopup="dialog" aria-keyshortcuts="Shift+F10">${svg('i-grip')}</button></div>`;
      const content=doc.createElement('div');content.className='blockcontent';
      const indent=localIndent(block);row.dataset.indent=String(indent);
      if(indent){const px=`${indent*24}px`;content.style.paddingInlineStart=`min(${px}, 25%)`;}
      if(editable)row.innerHTML=gutter;
      else{const blank=doc.createElement('div');blank.className='handlecol';blank.setAttribute('aria-hidden','true');row.append(blank);}
      row.append(content);
      if(block.type==='image'){
        content.append(renderStructuredImage(doc,block,editable));
      }else if(block.type==='table'){
        content.append(renderStructuredTable(doc,block,editable,cell=>renderChildren(cell.children||[],cell.id,depth+2),tableViewDocumentId,typeof environment.tableProjectionState==='function'?environment.tableProjectionState(block.id):null));
      }else if(block.type==='toggle'){
        const childCount=block.children?.length||0;
        content.innerHTML=`<div class="blockbody toggle-shell" data-align="${esc(block.align||'start')}" data-dir="${esc(block.dir||'auto')}" data-resolved-dir="${direction}" style="direction:${direction}"><div class="toggle-head"><button class="toggle-trigger" data-toggle-block="${esc(block.id)}" aria-expanded="${block.open!==false}" aria-controls="toggle-children-${esc(block.id)}" aria-label="${block.open!==false?T('طي القسم','Collapse section',doc):T('توسيع القسم','Expand section',doc)}">${svg('i-chev')}</button><div class="toggle-title" role="textbox" aria-multiline="true" data-structured-editable="true" aria-label="${T('عنوان القسم القابل للطي','Collapsible section title',doc)}" data-editable-block="${esc(block.id)}" data-editability="${editable?'editable':'read-only'}" data-authority="user-content" data-align="${esc(block.align||'start')}" data-dir="${esc(block.dir||'auto')}" data-resolved-dir="${direction}" data-empty="${String(!blockText(block).trim())}" data-placeholder="${esc(placeholder('toggle'))}" dir="${direction}" style="direction:${direction}" contenteditable="${editable}" spellcheck="false">${toggleTitleMarkup(block)}</div>${childCount?`<span class="toggle-count" aria-label="${childCount} ${T('عناصر داخلية','child blocks',doc)}">${childCount}</span>`:''}</div><div class="toggle-children" id="toggle-children-${esc(block.id)}" data-toggle-children="${esc(block.id)}"></div></div>`;
        const children=content.querySelector('.toggle-children');
        if(block.open!==false){if(childCount)children.append(renderChildren(block.children||[],block.id,depth+1));else children.innerHTML=`<div class="toggle-empty">${T('القسم فارغ · أدرج فقرة للبدء.','Empty section · insert a paragraph to begin.',doc)}</div>`;}
      }else{
        const contentHTML=block.type==='code'?renderCodeMarkup(block):(block.html||'');
        content.innerHTML=`<div class="blockbody" role="textbox" aria-multiline="true" aria-label="${T('تحرير الكتلة','Edit block',doc)}" data-editable-block="${esc(block.id)}" data-editability="${editable?'editable':'read-only'}" data-authority="user-content" data-align="${esc(block.align||'start')}" data-dir="${esc(block.dir||'auto')}" data-resolved-dir="${direction}" data-bg="${esc(block.bg||'none')}" data-empty="${String(!blockText(block).trim())}" data-placeholder="${esc(placeholder(block.type))}" ${block.type==='number'?`data-list-number="${Number.isSafeInteger(block.listOrdinal)?block.listOrdinal:index+1}"`:''} dir="${direction}" style="direction:${direction}" contenteditable="${editable}" spellcheck="false">${contentHTML}</div>`;
        if(block.type==='code'){
          const language=resolveCodeLanguageState(block,codeRaw(block)).resolved,english=doc.documentElement.lang==='en',copyLabel=english?'Copy':'نسخ',copyAria=english?'Copy code using clipboard preference':'نسخ الكود حسب تفضيل الحافظة';
          content.insertAdjacentHTML('afterbegin',`<div class="codebar" contenteditable="false"><span class="codelang"><bdi dir="ltr">${esc(language)}</bdi></span><button type="button" class="codecopy" data-code-copy="${esc(block.id)}" data-surface="${esc(surfaceKey)}" aria-label="${copyAria}">${svg('i-copy')}<span>${copyLabel}</span></button><label class="codelanguage"><span class="sr-only">${english?'Code language':'لغة الكود'}</span><select data-code-language="${esc(block.id)}" data-surface="${esc(surfaceKey)}" aria-label="${english?'Code language':'لغة الكود'}">${structuredCodeLanguages(block.language).map(value=>`<option value="${esc(value)}" ${(block.languageMode==='AUTO'||!block.language)?(value==='auto'?'selected':''):(value===language?'selected':'')}>${value==='auto'?'AUTO':esc(value)}</option>`).join('')}</select></label></div>`);
          applyStructuredCodeViewPreferences(content.querySelector('.blockbody'),block,{preferences:preferences(),rawCode:codeRaw});
        }
        if(canOwnChildren(block.type)){
          const children=doc.createElement('div');children.className='block-children';children.dataset.childrenOf=block.id;
          if(block.children?.length)children.append(renderChildren(block.children,block.id,depth+1));
          content.append(children);
        }
      }
      const body=content.firstElementChild as HTMLElement|null;
      if(body?.classList.contains('blockbody'))applyBlockAlignment(body,block,preferences());
      decorateRow?.(row,block);return row;
    },
    applyCodeViewPreferences(root:Document|Element=doc){
      root.querySelectorAll?.('.block[data-type="code"] > .blockcontent > .blockbody').forEach(element=>{
        const row=element.closest('.block'),block=row?resolveBlockForRow(row):null;
        if(block)applyStructuredCodeViewPreferences(element,block,{preferences:preferences(),rawCode:codeRaw});
      });
      applyStructuredPresentationPreferences(root,preferences(),{resolveBlock:(_id,row)=>resolveBlockForRow(row)});
      root.querySelectorAll?.<HTMLElement>('.codebar').forEach(bar=>{bar.dataset.copyControls=String(preferences().codeShowCopyControls!==false);});
      return true;
    }
  };
  return Object.freeze(owner);
}

export function applyStructuredPresentationPreferences(root,preferences:StructuredViewPreferences={}, {resolveBlock=null}={}){
 if(!root?.querySelectorAll)return;
 const owner=root.closest?.('.structured-surface');
 const surfaces=owner?[owner]:root.querySelectorAll('.structured-surface');
 for(const surface of surfaces){
  surface.dataset.focusInput=String(preferences.focusOnInput!==false);surface.dataset.focusRail=String(preferences.focusOnCommandRail!==false);surface.dataset.focusSelection=String(preferences.focusOnBlockSelection!==false);surface.style.setProperty('--structured-density-gap',({compact:2,comfortable:8,relaxed:12})[preferences.density||'comfortable']+'px');
 }
 const rows:Iterable<HTMLElement>=root.matches?.('.block')?[root]:root.querySelectorAll('.block');
 for(const row of rows){
  const content=Array.from(row.children).find(child=>child.classList.contains('structured-block-main')||child.classList.contains('blockcontent'));
  const body=content&&Array.from(content.children).find(child=>child.classList.contains('blockbody')) as HTMLElement|undefined;
  if(body)applyBlockAlignment(body,resolveBlock?.(row.dataset.structuredBlockId||row.dataset.blockId,row),preferences);
 }
}
